/* ==========================================================================
   图片收藏
   - 独立模块：只负责「图片」视图，不改动网址视图（app.js）
   - 上传走 R2 预签名 URL，浏览器直传原图，不经过 Netlify、不压缩
   - 元数据读写走 Netlify API (/api/images)，浏览器里没有任何密钥
   ========================================================================== */

(() => {
  'use strict';

  const API_BASE = (window.SHICANG_API_BASE || 'https://shicang-links.netlify.app/api').replace(/\/+$/, '');
  const IMAGES_FILE = 'data/images.json';
  const DEFAULT_GROUP = '默认';
  const NEW_GROUP = '__create_new_group__';
  const GATE_LABEL = '绿色健康小清新';   // 隐藏开关：点它才显示图片
  const GATE_VALUE = '__gate__';          // sentinel value for the gate button
  const GATE_PASSWORD = 'zxcvbnm123';     // 进入小清新的密码（简单门，防误点）
  const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MB, mirrors backend

  const state = {
    images: [],
    q: '',
    group: null,
    selectedIds: new Set(),
    pendingFiles: [],
    editingId: null,
    pendingDelete: null,
    busy: false,
    uploading: false,
    hashing: false,
    activeView: 'links',
    gateOpen: false,     // 图片隐藏开关：默认关闭，刷新后重新上锁
    lightboxIndex: -1,   // index within the currently filtered list
    lightboxLoadId: 0,   // 防止快速切换时旧图回写覆盖新图
    preloaded: new Map(), // url -> { img, status }，供相邻预取与灯箱共用
    hoverTimer: null,
    hoverPrefetchId: null,
    toastTimer: null
  };

  const $ = (id) => document.getElementById(id);
  const ui = {
    tabLinks: $('tabLinks'),
    tabImages: $('tabImages'),
    addBtn: $('addBtn'),
    uploadBtn: $('uploadBtn'),
    viewLinks: $('viewLinks'),
    viewImages: $('viewImages'),
    imageGroupTabs: $('imageGroupTabs'),
    imageContentTitle: $('imageContentTitle'),
    imageCount: $('imageCount'),
    imageSearchInput: $('imageSearchInput'),
    imageGrid: $('imageGrid'),
    imageEmpty: $('imageEmpty'),
    imageLoadError: $('imageLoadError'),
    imageRetryBtn: $('imageRetryBtn'),
    imageBulkBar: $('imageBulkBar'),
    imageBulkCount: $('imageBulkCount'),
    imageSelectAll: $('imageSelectAll'),
    imageMoveGroup: $('imageMoveGroup'),
    imageBulkMove: $('imageBulkMove'),
    imageBulkDelete: $('imageBulkDelete'),
    imageBulkClear: $('imageBulkClear'),
    uploadDialog: $('uploadDialog'),
    uploadGroupInput: $('uploadGroupInput'),
    uploadNewGroupInput: $('uploadNewGroupInput'),
    dropzone: $('dropzone'),
    fileInput: $('fileInput'),
    uploadList: $('uploadList'),
    uploadError: $('uploadError'),
    uploadProgress: $('uploadProgress'),
    uploadProgressBar: $('uploadProgressBar'),
    uploadProgressText: $('uploadProgressText'),
    closeUpload: $('closeUpload'),
    cancelUpload: $('cancelUpload'),
    startUpload: $('startUpload'),
    imageEditDialog: $('imageEditDialog'),
    imageEditForm: $('imageEditForm'),
    imageNameInput: $('imageNameInput'),
    imageGroupEditInput: $('imageGroupEditInput'),
    imageNewGroupInput: $('imageNewGroupInput'),
    imageEditError: $('imageEditError'),
    closeImageEdit: $('closeImageEdit'),
    cancelImageEdit: $('cancelImageEdit'),
    saveImageEdit: $('saveImageEdit'),
    imageConfirmDialog: $('imageConfirmDialog'),
    imageConfirmText: $('imageConfirmText'),
    imageConfirmError: $('imageConfirmError'),
    imageConfirmCancel: $('imageConfirmCancel'),
    imageConfirmDelete: $('imageConfirmDelete'),
    lightbox: $('lightbox'),
    lightboxImg: $('lightboxImg'),
    lightboxLoading: $('lightboxLoading'),
    lightboxLoadingText: $('lightboxLoadingText'),
    lightboxRetry: $('lightboxRetry'),
    lightboxName: $('lightboxName'),
    lightboxMeta: $('lightboxMeta'),
    lightboxCounter: $('lightboxCounter'),
    lightboxPrev: $('lightboxPrev'),
    lightboxNext: $('lightboxNext'),
    lightboxClose: $('lightboxClose'),
    lightboxOpenNew: $('lightboxOpenNew'),
    lightboxDownload: $('lightboxDownload'),
    gateDialog: $('gateDialog'),
    gateForm: $('gateForm'),
    gatePasswordInput: $('gatePasswordInput'),
    gateError: $('gateError'),
    gateConfirm: $('gateConfirm'),
    gateCancel: $('gateCancel'),
    gateClose: $('gateClose'),
    toast: $('toast')
  };

  /* ---------- helpers ---------- */

  const createError = (message, extra = {}) => Object.assign(new Error(message), extra);

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
  }

  function safeHttpUrl(value) {
    if (typeof value !== 'string') return '';
    const raw = value.trim();
    if (!raw) return '';
    try {
      const url = new URL(raw);
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
    } catch (error) {
      return '';
    }
  }

  function openDialog(dialog) {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  function closeDialog(dialog) {
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  function hideGateError() {
    ui.gateError.hidden = true;
    ui.gateError.textContent = '';
  }

  function openGateDialog() {
    hideGateError();
    ui.gatePasswordInput.value = '';
    openDialog(ui.gateDialog);
    ui.gatePasswordInput.focus();
  }

  // 实际切换区域（进入 inner 前须通过密码验证；退出 inner 免密）
  function toggleZone() {
    state.gateOpen = !state.gateOpen;
    state.group = null;
    state.q = '';
    ui.imageSearchInput.value = '';
    state.selectedIds.clear();
    if (state.lightboxIndex >= 0) closeLightbox();
    render();
  }

  function requestZoneToggle() {
    if (state.gateOpen) {
      // 从小清新里退出，免密
      toggleZone();
      return;
    }
    // 进入小清新，先验证密码
    openGateDialog();
  }

  function toast(message, isError = false) {
    if (typeof window.showToast === 'function') {
      window.showToast(message, isError);
      return;
    }
    ui.toast.textContent = message;
    ui.toast.classList.toggle('error', !!isError);
    ui.toast.classList.add('show');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => ui.toast.classList.remove('show'), isError ? 4200 : 2800);
  }

  function formatSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }

  /* ---------- data ---------- */

  function normalizeImages(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = Object.create(null);
    const list = [];
    raw.forEach((entry, index) => {
      if (!entry || typeof entry !== 'object') return;
      const url = safeHttpUrl(entry.url);
      if (!url) return;
      let id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : 'img-' + index;
      while (seen[id]) id = id + '-' + index;
      seen[id] = true;
      const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : '图片';
      const group = typeof entry.group === 'string' && entry.group.trim() ? entry.group.trim().slice(0, 16) : DEFAULT_GROUP;
      const type = typeof entry.type === 'string' ? entry.type : '';
      const size = Number(entry.size) || 0;
      const date = typeof entry.date === 'string' ? entry.date : '';
      const zone = entry.zone === 'outer' ? 'outer' : 'inner'; // 旧数据默认 inner（隐藏区）
      const hash = /^[a-f0-9]{64}$/i.test(entry.hash || '') ? String(entry.hash).toLowerCase() : '';
      list.push({ id, name, url, group, type, size, date, zone, hash });
    });
    return list;
  }

  // 当前区域：开关关闭 = 外面(outer)，打开 = 小清新里(inner)
  function currentZone() {
    return state.gateOpen ? 'inner' : 'outer';
  }

  function imagesInZone() {
    const zone = currentZone();
    return state.images.filter((image) => image.zone === zone);
  }

  function groupsInUse() {
    const present = [];
    imagesInZone().forEach((image) => {
      if (!present.includes(image.group)) present.push(image.group);
    });
    return typeof window.sortNames === 'function'
      ? window.sortNames(present)
      : present.slice().sort((a, b) => String(a).localeCompare(String(b), 'zh-Hans-CN', { numeric: true }));
  }

  function allGroups() {
    const groups = groupsInUse();
    if (!groups.includes(DEFAULT_GROUP)) groups.push(DEFAULT_GROUP);
    return groups;
  }

  function filteredImages() {
    const q = state.q.trim().toLowerCase();
    return imagesInZone().filter((image) => {
      if (state.group && image.group !== state.group) return false;
      if (!q) return true;
      return [image.name, image.group, image.type].join(' ').toLowerCase().includes(q);
    });
  }

  /* ---------- API ---------- */

  async function apiRequest(method, path, payload, timeoutMs = 20000) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      const options = {
        method,
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal: controller.signal
      };
      if (payload !== undefined) {
        options.headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(payload);
      }
      response = await fetch(API_BASE + path, options);
    } catch (error) {
      throw createError('network', { friendly: '连不上保存服务，请检查网络后再试。' });
    } finally {
      window.clearTimeout(timer);
    }
    let data = null;
    try { data = await response.json(); } catch (error) { data = null; }
    if (!response.ok) {
      throw createError((data && data.error) || 'request_failed', {
        status: response.status,
        friendly: (data && data.message) || '操作失败，请稍后再试。'
      });
    }
    return data;
  }

  async function fetchImages() {
    try {
      const data = await apiRequest('GET', '/images');
      if (data && Array.isArray(data.images)) return data.images;
    } catch (error) { /* fall back to static copy */ }
    try {
      const response = await fetch(IMAGES_FILE, { cache: 'no-store' });
      if (response.ok) {
        const data = await response.json();
        if (Array.isArray(data)) return data;
      }
    } catch (error) { /* ignore */ }
    return [];
  }

  /* ---------- rendering ---------- */

  /* ---------- lightbox ---------- */

  function lightboxList() {
    return filteredImages();
  }

  // 后台预加载原图（保持完整清晰度），供灯箱与相邻切换复用浏览器缓存
  const PRELOAD_LIMIT = 40;
  function preloadImage(url) {
    if (!url) return null;
    let entry = state.preloaded.get(url);
    if (!entry) {
      const img = new Image();
      img.decoding = 'async';
      entry = { img, status: 'loading' };
      img.onload = () => { entry.status = 'loaded'; };
      img.onerror = () => {
        entry.status = 'error';
        state.preloaded.delete(url);
      };
      img.src = url;
      state.preloaded.set(url, entry);
      if (state.preloaded.size > PRELOAD_LIMIT) {
        const oldest = state.preloaded.keys().next().value;
        if (oldest !== url) state.preloaded.delete(oldest);
      }
    }
    return entry;
  }

  function prefetchNeighbors() {
    const list = lightboxList();
    if (list.length < 2) return;
    const index = state.lightboxIndex;
    [index - 1, index + 1].forEach((offset) => {
      const target = list[(offset + list.length) % list.length];
      if (target) preloadImage(target.url);
    });
  }

  function renderLightbox() {
    const list = lightboxList();
    if (state.lightboxIndex < 0 || state.lightboxIndex >= list.length) {
      closeLightbox();
      return;
    }
    const image = list[state.lightboxIndex];
    const loadId = ++state.lightboxLoadId;
    ui.lightboxImg.alt = image.name;
    ui.lightboxName.textContent = image.name;
    ui.lightboxMeta.textContent = image.group + ' · ' + formatSize(image.size);
    ui.lightboxCounter.textContent = (state.lightboxIndex + 1) + ' / ' + list.length;
    const multiple = list.length > 1;
    ui.lightboxPrev.hidden = !multiple;
    ui.lightboxNext.hidden = !multiple;
    ui.lightboxOpenNew.href = image.url;

    const entry = preloadImage(image.url);
    const show = () => {
      if (loadId !== state.lightboxLoadId) return;
      ui.lightboxImg.src = image.url;
      ui.lightboxImg.classList.remove('is-loading');
      ui.lightboxLoading.hidden = true;
      ui.lightboxRetry.hidden = true;
      prefetchNeighbors();
    };
    if (entry.status === 'loaded') {
      show();
      return;
    }
    // 保留上一张（半透明）避免切换白屏，原图就绪后无缝替换
    ui.lightboxImg.classList.add('is-loading');
    ui.lightboxLoading.hidden = false;
    ui.lightboxLoadingText.textContent = '正在加载原图…';
    ui.lightboxRetry.hidden = true;
    entry.img.addEventListener('load', show, { once: true });
    entry.img.addEventListener('error', () => {
      if (loadId !== state.lightboxLoadId) return;
      ui.lightboxLoadingText.textContent = '原图加载失败';
      ui.lightboxRetry.hidden = false;
    }, { once: true });
  }

  function openLightbox(id) {
    const list = lightboxList();
    const index = list.findIndex((image) => image.id === id);
    if (index === -1) return;
    state.lightboxIndex = index;
    ui.lightbox.hidden = false;
    document.body.classList.add('lightbox-open');
    renderLightbox();
    if (typeof ui.lightbox.focus === 'function') ui.lightbox.focus();
  }

  function closeLightbox() {
    state.lightboxIndex = -1;
    state.lightboxLoadId += 1;
    ui.lightbox.hidden = true;
    ui.lightboxImg.removeAttribute('src');
    ui.lightboxImg.classList.remove('is-loading');
    ui.lightboxLoading.hidden = true;
    ui.lightboxRetry.hidden = true;
    document.body.classList.remove('lightbox-open');
  }

  function stepLightbox(delta) {
    const list = lightboxList();
    if (!list.length) return;
    state.lightboxIndex = (state.lightboxIndex + delta + list.length) % list.length;
    renderLightbox();
  }

  function downloadName(image) {
    let name = (image.name || 'image').replace(/[\\/:*?"<>|]/g, '_').trim() || 'image';
    // ensure an extension from the URL/type when missing
    if (!/\.[a-z0-9]{2,5}$/i.test(name)) {
      let ext = '';
      try { ext = (new URL(image.url).pathname.match(/\.[a-z0-9]{2,5}$/i) || [''])[0]; } catch (error) { ext = ''; }
      if (!ext && image.type) ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' }[image.type] || '';
      name += ext || '.png';
    }
    return name;
  }

  async function downloadImage(image, btn) {
    if (!image) return;
    const original = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '下载中…'; }
    try {
      const response = await fetch(image.url, { mode: 'cors', cache: 'force-cache' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = downloadName(image);
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 3000);
      toast('已开始下载原图');
    } catch (error) {
      toast('下载失败，请点“打开原图”后用浏览器另存', true);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = original; }
    }
  }

  function downloadCurrentImage() {
    const list = lightboxList();
    downloadImage(list[state.lightboxIndex], ui.lightboxDownload);
  }

  function renderGroupTabs() {
    // 区域切换开关：始终在分组栏最上方；🔒=在外面，🔓=在小清新里
    const zoneHtml = '<button class="category-item gate-toggle' + (state.gateOpen ? ' is-open' : '') + '" type="button" data-gate="1" aria-pressed="' + state.gateOpen + '">' +
      '<span class="category-name">' + escapeHtml(GATE_LABEL) + '</span>' +
      '<span class="gate-mark" aria-hidden="true">' + (state.gateOpen ? '🔓' : '🔒') + '</span></button>';

    const zoneImages = imagesInZone();
    const groups = groupsInUse();
    if (state.group && !groups.includes(state.group)) state.group = null;
    const counts = {};
    zoneImages.forEach((image) => { counts[image.group] = (counts[image.group] || 0) + 1; });

    let html = zoneHtml + '<button class="category-item' + (state.group === null ? ' is-active' : '') + '" type="button" data-group="" aria-pressed="' + (state.group === null) + '">' +
      '<span class="category-name">全部</span><span class="category-count">' + zoneImages.length + '</span></button>';
    groups.forEach((group) => {
      const active = state.group === group;
      const editable = group !== DEFAULT_GROUP;
      const editBtn = editable
        ? '<button class="category-edit-btn" type="button" data-edit-group="' + escapeHtml(group) + '" aria-label="' + escapeHtml('编辑分组：' + group) + '" title="编辑分组">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>'
        : '';
      html += '<div class="category-row">' +
        '<button class="category-item' + (active ? ' is-active' : '') + '" type="button" data-group="' + escapeHtml(group) + '" aria-pressed="' + active + '">' +
        '<span class="category-name">' + escapeHtml(group) + '</span><span class="category-count">' + (counts[group] || 0) + '</span></button>' +
        editBtn + '</div>';
    });
    ui.imageGroupTabs.innerHTML = html;
  }

  function imageCardMarkup(image) {
    const id = escapeHtml(image.id);
    const name = escapeHtml(image.name);
    const url = escapeHtml(image.url);
    const selected = state.selectedIds.has(image.id);
    const isImage = /^image\//i.test(image.type);
    return [
      '<li class="image-card' + (selected ? ' is-selected' : '') + '" data-id="' + id + '">',
      '<label class="image-check"><input type="checkbox" class="select-box" data-select="' + id + '" aria-label="' + escapeHtml('选择：' + image.name) + '"' + (selected ? ' checked' : '') + '></label>',
      '<a class="image-thumb" href="' + url + '" data-view="' + id + '" aria-label="' + escapeHtml('查看大图：' + image.name) + '">',
      isImage
        ? '<img src="' + url + '" alt="' + name + '" loading="lazy" decoding="async" fetchpriority="low">'
        : '<span class="image-file">' + name + '</span>',
      '</a>',
      '<div class="image-meta">',
      '<span class="image-name" title="' + name + '">' + name + '</span>',
      '<span class="image-sub"><span class="image-group">' + escapeHtml(image.group) + '</span> · ' + escapeHtml(formatSize(image.size)) + '</span>',
      '</div>',
      '<div class="image-actions">',
      '<button class="row-btn" type="button" data-download="' + id + '" aria-label="' + escapeHtml('下载：' + image.name) + '">下载</button>',
      '<button class="row-btn" type="button" data-edit="' + id + '" aria-label="' + escapeHtml('编辑：' + image.name) + '">编辑</button>',
      '<button class="row-btn row-btn-danger" type="button" data-delete="' + id + '" aria-label="' + escapeHtml('删除：' + image.name) + '">删除</button>',
      '</div>',
      '</li>'
    ].join('');
  }

  function updateBulkBar() {
    const count = state.selectedIds.size;
    ui.imageBulkBar.hidden = count === 0;
    ui.imageBulkCount.textContent = '已选 ' + count + ' 项';
    ui.imageGrid.querySelectorAll('.image-card').forEach((card) => {
      card.classList.toggle('is-selected', state.selectedIds.has(card.getAttribute('data-id')));
    });
    const boxes = Array.from(ui.imageGrid.querySelectorAll('input[data-select]'));
    ui.imageSelectAll.checked = boxes.length > 0 && boxes.every((box) => box.checked);
    ui.imageSelectAll.indeterminate = boxes.some((box) => box.checked) && !ui.imageSelectAll.checked;
  }

  function setBulkBusy(busy) {
    [ui.imageSelectAll, ui.imageBulkMove, ui.imageBulkDelete, ui.imageBulkClear].forEach((node) => { node.disabled = busy; });
    ui.imageGrid.querySelectorAll('.select-box, .row-btn').forEach((node) => { node.disabled = busy; });
  }

  function fillMoveGroupOptions() {
    const groups = allGroups();
    ui.imageMoveGroup.innerHTML = groups.map((group) =>
      '<option value="' + escapeHtml(group) + '">' + escapeHtml(group) + '</option>'
    ).join('');
  }

  function render() {
    renderGroupTabs();
    const zoneImages = imagesInZone();
    const validIds = new Set(zoneImages.map((image) => image.id));
    Array.from(state.selectedIds).forEach((id) => { if (!validIds.has(id)) state.selectedIds.delete(id); });
    const list = filteredImages();
    const searching = state.q.trim().length > 0;
    const filtering = searching || state.group !== null;

    const zoneName = state.gateOpen ? GATE_LABEL : '外面';
    ui.imageContentTitle.textContent = state.group || (state.gateOpen ? GATE_LABEL : '全部图片');
    ui.imageCount.textContent = filtering ? '找到 ' + list.length + ' 张' : '共 ' + zoneImages.length + ' 张图片';
    ui.imageGrid.innerHTML = list.map(imageCardMarkup).join('');
    ui.imageGrid.hidden = list.length === 0;
    ui.imageLoadError.hidden = true;
    ui.imageSearchInput.disabled = false;
    fillMoveGroupOptions();
    updateBulkBar();
    setBulkBusy(state.busy);

    if (list.length === 0) {
      ui.imageEmpty.innerHTML = zoneImages.length === 0
        ? '<strong>' + escapeHtml(zoneName) + '还没有图片</strong><span>点右上角“上传图片”，把图片放进「' + escapeHtml(zoneName) + '」吧。</span>'
        : '<strong>没有找到匹配的图片</strong><span>换个关键词或分组试试看。</span>';
      ui.imageEmpty.hidden = false;
    } else {
      ui.imageEmpty.hidden = true;
    }

    // Keep an open lightbox in sync with the current filter.
    if (state.lightboxIndex >= 0) renderLightbox();
  }

  function showLoadError(error) {
    if (window.console && console.error) console.error('[images] 图片加载失败', error);
    ui.imageGrid.hidden = true;
    ui.imageEmpty.hidden = true;
    ui.imageLoadError.hidden = false;
    ui.imageCount.textContent = '加载失败';
  }

  async function load() {
    try {
      state.images = normalizeImages(await fetchImages());
      render();
    } catch (error) {
      showLoadError(error);
    }
  }

  /* ---------- view switching ---------- */

  function setView(view) {
    state.activeView = view === 'images' ? 'images' : 'links';
    const isImages = state.activeView === 'images';
    ui.viewLinks.hidden = isImages;
    ui.viewImages.hidden = !isImages;
    ui.addBtn.hidden = isImages;
    ui.uploadBtn.hidden = !isImages;
    ui.tabLinks.classList.toggle('is-active', !isImages);
    ui.tabImages.classList.toggle('is-active', isImages);
    ui.tabLinks.setAttribute('aria-selected', String(!isImages));
    ui.tabImages.setAttribute('aria-selected', String(isImages));
    if (isImages) load();
  }

  /* ---------- upload ---------- */

  function fillUploadGroups() {
    const groups = allGroups();
    let html = '';
    groups.forEach((group) => {
      html += '<option value="' + escapeHtml(group) + '">' + escapeHtml(group) + '</option>';
    });
    html += '<option value="' + NEW_GROUP + '">＋ 新建分组…</option>';
    ui.uploadGroupInput.innerHTML = html;
    const preferred = state.group && groups.includes(state.group) ? state.group : DEFAULT_GROUP;
    ui.uploadGroupInput.value = preferred;
    ui.uploadNewGroupInput.value = '';
    ui.uploadNewGroupInput.hidden = true;
  }

  function renderUploadList() {
    if (!state.pendingFiles.length) {
      ui.uploadList.innerHTML = '';
      return;
    }
    ui.uploadList.innerHTML = state.pendingFiles.map((file, index) =>
      '<li class="upload-item"><span class="upload-item-name">' + escapeHtml(file.name) + '</span>' +
      '<span class="upload-item-size">' + escapeHtml(formatSize(file.size)) + '</span>' +
      '<button class="upload-item-remove" type="button" data-remove="' + index + '" aria-label="' + escapeHtml('移除 ' + file.name) + '">×</button></li>'
    ).join('');
  }

  function showUploadError(message) {
    ui.uploadError.textContent = message;
    ui.uploadError.hidden = false;
  }

  function hideUploadError() {
    ui.uploadError.hidden = true;
    ui.uploadError.textContent = '';
  }

  function openUploadDialog() {
    if (state.uploading) return;
    state.pendingFiles = [];
    ui.fileInput.value = '';
    hideUploadError();
    ui.uploadProgress.hidden = true;
    ui.uploadProgressBar.style.width = '0%';
    fillUploadGroups();
    renderUploadList();
    openDialog(ui.uploadDialog);
  }

  // 计算文件内容的 SHA-256（Web Crypto）。不可用时返回空串，去重回退到 name+size。
  function hashFile(file) {
    try {
      if (!window.crypto || !window.crypto.subtle || typeof file.arrayBuffer !== 'function') {
        return Promise.resolve('');
      }
      return file.arrayBuffer().then((buffer) => window.crypto.subtle.digest('SHA-256', buffer))
        .then((digest) => Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join(''))
        .catch(() => '');
    } catch (error) {
      return Promise.resolve('');
    }
  }

  // 同一张图片判定：双方都有哈希时用哈希（最可靠），否则回退到 name+size。
  function isSameImage(a, b) {
    if (a.hash && b.hash) return a.hash === b.hash;
    return a.name === b.name && a.size === b.size;
  }

  async function addFiles(fileList) {
    if (state.hashing || state.uploading) return;
    const files = Array.from(fileList || []);
    if (!files.length) return;
    state.hashing = true;
    ui.startUpload.disabled = true;
    ui.startUpload.textContent = '检查重复中…';
    ui.fileInput.disabled = true;
    ui.dropzone.setAttribute('aria-busy', 'true');
    let rejected = 0;
    let duplicate = 0;
    try {
      const existing = state.images.slice();
      for (const file of files) {
        if (!/^image\//i.test(file.type) || file.size > MAX_FILE_SIZE || file.size === 0) {
          rejected += 1;
          continue;
        }
        const hash = await hashFile(file);
        const candidate = { name: file.name || '图片', type: file.type, size: file.size, hash };
        // 与待上传列表内部、以及已上传图片比对，重复则跳过
        if (state.pendingFiles.some((entry) => isSameImage(entry, candidate)) ||
            existing.some((image) => isSameImage(image, candidate))) {
          duplicate += 1;
          continue;
        }
        state.pendingFiles.push({ name: candidate.name, type: candidate.type, size: candidate.size, hash, file });
      }
      renderUploadList();
      const notes = [];
      if (duplicate) notes.push('跳过 ' + duplicate + ' 张重复图片（含已上传的）');
      if (rejected) notes.push(rejected + ' 张无效（仅图片，单张 ≤100 MB）');
      if (notes.length) toast(notes.join('；'), rejected > 0);
    } finally {
      state.hashing = false;
      ui.fileInput.disabled = state.uploading;
      ui.dropzone.removeAttribute('aria-busy');
      ui.startUpload.disabled = state.uploading;
      ui.startUpload.textContent = state.uploading ? '正在上传…' : '开始上传';
    }
  }

  function setUploadBusy(busy) {
    state.uploading = busy;
    ui.startUpload.disabled = busy;
    ui.closeUpload.disabled = busy;
    ui.cancelUpload.disabled = busy;
    ui.fileInput.disabled = busy;
    ui.uploadGroupInput.disabled = busy;
    ui.uploadNewGroupInput.disabled = busy;
    ui.startUpload.textContent = busy ? '正在上传…' : '开始上传';
    ui.uploadDialog.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function uploadOne(url, file) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url, true);
      // No Authorization header: the signature is in the URL query string.
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(new Error('上传失败（' + xhr.status + '）'));
      };
      xhr.onerror = () => reject(new Error('网络错误，上传失败'));
      xhr.onabort = () => reject(new Error('上传已取消'));
      xhr.send(file);
    });
  }

  // 上传后兜底清理孤儿 R2 对象；后端只删元数据中不存在对应 id 的 key，可安全重复调用。
  function cleanupOrphans(items) {
    if (!items || !items.length || typeof apiRequest !== 'function') return;
    apiRequest('POST', '/images/cleanup', { items }, 15000).catch(() => {});
  }

  async function startUpload() {
    if (state.uploading || state.hashing) return;
    hideUploadError();
    if (!state.pendingFiles.length) {
      showUploadError('请先选择要上传的图片。');
      return;
    }
    let group = ui.uploadGroupInput.value;
    if (group === NEW_GROUP) {
      const rawGroup = ui.uploadNewGroupInput.value.trim();
      if (rawGroup.length > 16) {
        showUploadError('新分组名称最多 16 个字，请缩短后再上传。');
        ui.uploadNewGroupInput.focus();
        return;
      }
      group = rawGroup;
      if (!group) {
        showUploadError('请填写新分组名称，或者选择一个已有分组。');
        ui.uploadNewGroupInput.focus();
        return;
      }
    }
    if (!group) group = DEFAULT_GROUP;

    setUploadBusy(true);
    ui.uploadProgress.hidden = false;
    ui.uploadProgressBar.style.width = '0%';
    ui.uploadProgressText.textContent = '正在准备上传…';

    try {
      const zone = currentZone();
      const files = state.pendingFiles.map((entry) => ({ name: entry.name, type: entry.type, size: entry.size, hash: entry.hash || '' }));
      const signed = await apiRequest('POST', '/images/sign', { files, group, zone }, 30000);
      if (!signed || !Array.isArray(signed.uploads) || signed.uploads.length !== files.length) {
        throw createError('bad_response', { friendly: '上传服务返回了意外的结果，请重试。' });
      }

      let done = 0;
      const total = signed.uploads.length;
      const uploaded = [];
      try {
        for (let i = 0; i < total; i += 1) {
          const upload = signed.uploads[i];
          const fileEntry = state.pendingFiles[i];
          ui.uploadProgressText.textContent = '正在上传 ' + (i + 1) + ' / ' + total + '：' + fileEntry.name;
          await uploadOne(upload.uploadUrl, fileEntry.file);
          uploaded.push({ id: upload.id, key: upload.key });
          done += 1;
          ui.uploadProgressBar.style.width = Math.round((done / total) * 70) + '%';
        }

        ui.uploadProgressText.textContent = '正在保存…';
        const items = signed.uploads.map((upload) => ({
          id: upload.id, key: upload.key, name: upload.name,
          type: upload.type, size: upload.size, group: upload.group, zone: upload.zone || zone,
          hash: upload.hash || ''
        }));
        const saved = await apiRequest('POST', '/images/confirm', { items }, 30000);
        if (!saved || !Array.isArray(saved.images)) {
          throw createError('bad_response', { friendly: '保存失败，请刷新后再试。' });
        }

        state.images = normalizeImages(saved.images);
        state.group = null;
        state.q = '';
        ui.imageSearchInput.value = '';
        ui.uploadProgressBar.style.width = '100%';
        if (ui.uploadDialog.open) closeDialog(ui.uploadDialog);
        render();
        toast(saved && saved.message ? saved.message : '已上传 ' + total + ' 张图片');
      } finally {
        // 无论成功、去重跳过还是失败，都让后端按元数据清理未入库的 R2 对象
        cleanupOrphans(uploaded);
      }
    } catch (error) {
      showUploadError(error && error.friendly ? error.friendly : '上传失败，请稍后再试。');
    } finally {
      setUploadBusy(false);
    }
  }

  /* ---------- edit image ---------- */

  function fillEditGroups(selected) {
    const groups = allGroups();
    let html = '';
    groups.forEach((group) => {
      html += '<option value="' + escapeHtml(group) + '">' + escapeHtml(group) + '</option>';
    });
    html += '<option value="' + NEW_GROUP + '">＋ 新建分组…</option>';
    ui.imageGroupEditInput.innerHTML = html;
    ui.imageGroupEditInput.value = groups.includes(selected) ? selected : DEFAULT_GROUP;
    ui.imageNewGroupInput.value = '';
    ui.imageNewGroupInput.hidden = true;
  }

  function showEditError(message) {
    ui.imageEditError.textContent = message;
    ui.imageEditError.hidden = false;
  }

  function hideEditError() {
    ui.imageEditError.hidden = true;
    ui.imageEditError.textContent = '';
  }

  function openEditDialog(image) {
    if (state.busy || !image) return;
    state.editingId = image.id;
    hideEditError();
    ui.imageNameInput.value = image.name;
    fillEditGroups(image.group);
    openDialog(ui.imageEditDialog);
    window.setTimeout(() => { if (!state.busy) ui.imageNameInput.focus(); }, 40);
  }

  async function saveEdit() {
    if (state.busy) return;
    hideEditError();
    const name = ui.imageNameInput.value.trim();
    if (!name) {
      showEditError('请填写图片名称。');
      ui.imageNameInput.focus();
      return;
    }
    let group = ui.imageGroupEditInput.value;
    if (group === NEW_GROUP) {
      const rawGroup = ui.imageNewGroupInput.value.trim();
      if (rawGroup.length > 16) {
        showEditError('新分组名称最多 16 个字，请缩短后再保存。');
        ui.imageNewGroupInput.focus();
        return;
      }
      group = rawGroup;
      if (!group) {
        showEditError('请填写新分组名称，或者选择一个已有分组。');
        ui.imageNewGroupInput.focus();
        return;
      }
    }
    if (!group) group = DEFAULT_GROUP;

    state.busy = true;
    ui.saveImageEdit.disabled = true;
    ui.saveImageEdit.textContent = '正在保存…';
    try {
      const data = await apiRequest('PUT', '/images', { id: state.editingId, name, group });
      if (!data || !Array.isArray(data.images)) {
        throw createError('bad_response', { friendly: '保存服务返回了意外的结果，请刷新后再试。' });
      }
      state.images = normalizeImages(data.images);
      state.selectedIds.clear();
      if (ui.imageEditDialog.open) closeDialog(ui.imageEditDialog);
      render();
      toast('已保存修改');
    } catch (error) {
      showEditError(error && error.friendly ? error.friendly : '保存失败，请稍后再试。');
    } finally {
      state.busy = false;
      ui.saveImageEdit.disabled = false;
      ui.saveImageEdit.textContent = '保存';
      setBulkBusy(false);
    }
  }

  /* ---------- delete ---------- */

  function showConfirmError(message) {
    ui.imageConfirmError.textContent = message;
    ui.imageConfirmError.hidden = false;
  }

  function hideConfirmError() {
    ui.imageConfirmError.hidden = true;
    ui.imageConfirmError.textContent = '';
  }

  function askDelete(ids, label) {
    if (state.busy || !ids || !ids.length) return;
    state.pendingDelete = ids.slice();
    hideConfirmError();
    ui.imageConfirmDelete.disabled = false;
    ui.imageConfirmDelete.textContent = '删除';
    ui.imageConfirmText.textContent = ids.length === 1
      ? '“' + label + '”将被永久删除，确定吗？'
      : '这 ' + ids.length + ' 张图片将被永久删除，确定吗？';
    openDialog(ui.imageConfirmDialog);
  }

  async function deleteImages() {
    const ids = state.pendingDelete;
    if (!ids || !ids.length || state.busy) return;
    hideConfirmError();
    state.busy = true;
    ui.imageConfirmDelete.disabled = true;
    ui.imageConfirmDelete.textContent = '正在删除…';
    setBulkBusy(true);
    try {
      const data = await apiRequest('POST', '/images/batch', { action: 'delete', ids });
      if (!data || !Array.isArray(data.images)) {
        throw createError('bad_response', { friendly: '保存服务返回了意外的结果，请刷新后再试。' });
      }
      state.images = normalizeImages(data.images);
      state.pendingDelete = null;
      if (ui.imageConfirmDialog.open) closeDialog(ui.imageConfirmDialog);
      render();
      toast('已删除 ' + ids.length + ' 张图片');
    } catch (error) {
      showConfirmError(error && error.friendly ? error.friendly : '删除失败，请稍后再试。');
    } finally {
      state.busy = false;
      ui.imageConfirmDelete.disabled = false;
      ui.imageConfirmDelete.textContent = '删除';
      setBulkBusy(false);
    }
  }

  async function moveImages() {
    const ids = Array.from(state.selectedIds);
    const group = ui.imageMoveGroup.value;
    if (!ids.length || state.busy) return;
    setBulkBusy(true);
    state.busy = true;
    try {
      const data = await apiRequest('POST', '/images/batch', { action: 'move', ids, group });
      if (!data || !Array.isArray(data.images)) {
        throw createError('bad_response', { friendly: '保存服务返回了意外的结果，请刷新后再试。' });
      }
      state.images = normalizeImages(data.images);
      toast('已移动 ' + ids.length + ' 张到「' + group + '」');
      render();
    } catch (error) {
      toast(error && error.friendly ? error.friendly : '移动失败，请稍后再试。', true);
    } finally {
      state.busy = false;
      setBulkBusy(false);
    }
  }

  /* ---------- events ---------- */

  function bindEvents() {
    // View switching
    ui.tabLinks.addEventListener('click', () => setView('links'));
    ui.tabImages.addEventListener('click', () => setView('images'));

    // Zone toggle + group filter + search
    ui.imageGroupTabs.addEventListener('click', (event) => {
      const gateBtn = event.target.closest('button[data-gate]');
      if (gateBtn) {
        requestZoneToggle();
        return;
      }
      const editBtn = event.target.closest('button[data-edit-group]');
      if (editBtn) {
        const from = editBtn.getAttribute('data-edit-group');
        const groups = groupsInUse();
        if (window.CategoryEditor && from) {
          window.CategoryEditor.open({
            kind: 'group',
            unit: '分组',
            itemUnit: '图片',
            endpoint: '/images',
            defaultName: DEFAULT_GROUP,
            zone: currentZone(),
            from,
            targets: groups,
            onDone: (data, body) => {
              if (data && Array.isArray(data.images)) state.images = normalizeImages(data.images);
              if (state.group === from) {
                state.group = body.action === 'rename_group' || body.action === 'merge_group' ? body.to : null;
              }
              state.selectedIds.clear();
              state.q = '';
              ui.imageSearchInput.value = '';
              if (state.lightboxIndex >= 0) closeLightbox();
              render();
              if (window.CategoryEditor.toast) window.CategoryEditor.toast(data && data.message ? data.message : '分组已更新');
            }
          });
        }
        return;
      }
      const button = event.target.closest('button[data-group]');
      if (!button) return;
      state.group = button.getAttribute('data-group') || null;
      state.q = '';
      ui.imageSearchInput.value = '';
      render();
    });
    ui.imageSearchInput.addEventListener('input', () => {
      state.q = ui.imageSearchInput.value;
      render();
    });
    ui.imageRetryBtn.addEventListener('click', () => load());

    // Upload button + dialog
    ui.uploadBtn.addEventListener('click', openUploadDialog);
    ui.fileInput.addEventListener('change', () => { addFiles(ui.fileInput.files); ui.fileInput.value = ''; });
    ['dragenter', 'dragover'].forEach((type) => ui.dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      ui.dropzone.classList.add('is-dragging');
    }));
    ['dragleave', 'drop'].forEach((type) => ui.dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      ui.dropzone.classList.remove('is-dragging');
    }));
    ui.dropzone.addEventListener('drop', (event) => { if (event.dataTransfer) addFiles(event.dataTransfer.files); });
    ui.uploadList.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-remove]');
      if (!button || state.uploading) return;
      const index = Number(button.getAttribute('data-remove'));
      if (Number.isInteger(index) && index >= 0 && index < state.pendingFiles.length) {
        state.pendingFiles.splice(index, 1);
        renderUploadList();
      }
    });
    ui.uploadGroupInput.addEventListener('change', () => {
      const isNew = ui.uploadGroupInput.value === NEW_GROUP;
      ui.uploadNewGroupInput.hidden = !isNew;
      if (isNew) ui.uploadNewGroupInput.focus();
      else ui.uploadNewGroupInput.value = '';
      hideUploadError();
    });
    ui.startUpload.addEventListener('click', startUpload);
    ui.closeUpload.addEventListener('click', () => { if (!state.uploading && ui.uploadDialog.open) closeDialog(ui.uploadDialog); });
    ui.cancelUpload.addEventListener('click', () => { if (!state.uploading && ui.uploadDialog.open) closeDialog(ui.uploadDialog); });
    ui.uploadDialog.addEventListener('cancel', (event) => { if (state.uploading) event.preventDefault(); });
    ui.uploadDialog.addEventListener('click', (event) => {
      if (event.target === ui.uploadDialog && !state.uploading && ui.uploadDialog.open) closeDialog(ui.uploadDialog);
    });
    ui.uploadDialog.addEventListener('close', () => {
      if (!state.uploading) { state.pendingFiles = []; renderUploadList(); hideUploadError(); }
    });

    // Grid: edit / delete / select
    ui.imageGrid.addEventListener('click', (event) => {
      // Thumbnail click -> open lightbox in-page instead of navigating away.
      const thumb = event.target.closest('a.image-thumb[data-view]');
      if (thumb) {
        event.preventDefault();
        openLightbox(thumb.getAttribute('data-view'));
        return;
      }
      const editButton = event.target.closest('button[data-edit]');
      if (editButton) {
        const image = state.images.find((entry) => entry.id === editButton.getAttribute('data-edit'));
        if (image) openEditDialog(image);
        return;
      }
      const downloadButton = event.target.closest('button[data-download]');
      if (downloadButton) {
        const image = state.images.find((entry) => entry.id === downloadButton.getAttribute('data-download'));
        if (image) downloadImage(image, downloadButton);
        return;
      }
      const deleteButton = event.target.closest('button[data-delete]');
      if (deleteButton) {
        const image = state.images.find((entry) => entry.id === deleteButton.getAttribute('data-delete'));
        if (image) askDelete([image.id], image.name);
      }
    });
    // 悬停卡片时后台预取原图，点开灯箱即可命中缓存
    ui.imageGrid.addEventListener('pointerover', (event) => {
      const thumb = event.target.closest('a.image-thumb[data-view]');
      if (!thumb) return;
      const id = thumb.getAttribute('data-view');
      if (state.hoverPrefetchId === id) return;
      state.hoverPrefetchId = id;
      window.clearTimeout(state.hoverTimer);
      state.hoverTimer = window.setTimeout(() => {
        const image = state.images.find((entry) => entry.id === id);
        if (image) preloadImage(image.url);
      }, 120);
    });
    ui.imageGrid.addEventListener('pointerleave', () => {
      window.clearTimeout(state.hoverTimer);
      state.hoverPrefetchId = null;
    });

    ui.imageGrid.addEventListener('change', (event) => {
      const box = event.target.closest('input[data-select]');
      if (!box) return;
      const id = box.getAttribute('data-select');
      if (box.checked) state.selectedIds.add(id);
      else state.selectedIds.delete(id);
      updateBulkBar();
    });
    ui.imageSelectAll.addEventListener('change', () => {
      ui.imageGrid.querySelectorAll('input[data-select]').forEach((box) => {
        box.checked = ui.imageSelectAll.checked;
        const id = box.getAttribute('data-select');
        if (box.checked) state.selectedIds.add(id);
        else state.selectedIds.delete(id);
      });
      updateBulkBar();
    });
    ui.imageBulkClear.addEventListener('click', () => {
      state.selectedIds.clear();
      ui.imageGrid.querySelectorAll('input[data-select]').forEach((box) => { box.checked = false; });
      updateBulkBar();
    });
    ui.imageBulkDelete.addEventListener('click', () => {
      const ids = Array.from(state.selectedIds);
      if (ids.length) askDelete(ids, ids.length + ' 张图片');
    });
    ui.imageBulkMove.addEventListener('click', moveImages);

    // Edit dialog
    ui.imageGroupEditInput.addEventListener('change', () => {
      const isNew = ui.imageGroupEditInput.value === NEW_GROUP;
      ui.imageNewGroupInput.hidden = !isNew;
      if (isNew) ui.imageNewGroupInput.focus();
      else ui.imageNewGroupInput.value = '';
      hideEditError();
    });
    ui.imageEditForm.addEventListener('submit', (event) => { event.preventDefault(); saveEdit(); });
    ui.closeImageEdit.addEventListener('click', () => { if (!state.busy && ui.imageEditDialog.open) closeDialog(ui.imageEditDialog); });
    ui.cancelImageEdit.addEventListener('click', () => { if (!state.busy && ui.imageEditDialog.open) closeDialog(ui.imageEditDialog); });
    ui.imageEditDialog.addEventListener('cancel', (event) => { if (state.busy) event.preventDefault(); });
    ui.imageEditDialog.addEventListener('close', () => { state.editingId = null; hideEditError(); });

    // Delete dialog
    ui.imageConfirmCancel.addEventListener('click', () => { if (!state.busy && ui.imageConfirmDialog.open) closeDialog(ui.imageConfirmDialog); });
    ui.imageConfirmDelete.addEventListener('click', deleteImages);
    ui.imageConfirmDialog.addEventListener('cancel', (event) => { if (state.busy) event.preventDefault(); });
    ui.imageConfirmDialog.addEventListener('close', () => { state.pendingDelete = null; hideConfirmError(); });
    ui.imageConfirmDialog.addEventListener('click', (event) => {
      if (event.target === ui.imageConfirmDialog && !state.busy && ui.imageConfirmDialog.open) closeDialog(ui.imageConfirmDialog);
    });

    // Zone password dialog
    ui.gateForm.addEventListener('submit', (event) => {
      event.preventDefault();
      if (ui.gatePasswordInput.value === GATE_PASSWORD) {
        hideGateError();
        if (ui.gateDialog.open) closeDialog(ui.gateDialog);
        toggleZone();
      } else {
        ui.gateError.textContent = '密码不正确，请重试。';
        ui.gateError.hidden = false;
        ui.gatePasswordInput.value = '';
        ui.gatePasswordInput.focus();
      }
    });
    ui.gateCancel.addEventListener('click', () => { if (ui.gateDialog.open) closeDialog(ui.gateDialog); });
    ui.gateClose.addEventListener('click', () => { if (ui.gateDialog.open) closeDialog(ui.gateDialog); });
    ui.gateDialog.addEventListener('close', hideGateError);
    ui.gateDialog.addEventListener('click', (event) => {
      if (event.target === ui.gateDialog && ui.gateDialog.open) closeDialog(ui.gateDialog);
    });

    // Lightbox
    ui.lightboxClose.addEventListener('click', closeLightbox);
    ui.lightboxPrev.addEventListener('click', () => stepLightbox(-1));
    ui.lightboxNext.addEventListener('click', () => stepLightbox(1));
    ui.lightboxDownload.addEventListener('click', downloadCurrentImage);
    ui.lightboxRetry.addEventListener('click', () => {
      const list = lightboxList();
      const image = list[state.lightboxIndex];
      if (!image) return;
      state.preloaded.delete(image.url);
      renderLightbox();
    });
    // Clicking the backdrop (but not the image/controls) closes the lightbox.
    ui.lightbox.addEventListener('click', (event) => {
      if (event.target === ui.lightbox || event.target.classList.contains('lightbox-stage')) closeLightbox();
    });
    document.addEventListener('keydown', (event) => {
      if (state.lightboxIndex < 0) return;
      if (event.key === 'Escape') { event.preventDefault(); closeLightbox(); }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); stepLightbox(-1); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); stepLightbox(1); }
    });
  }

  function init() {
    bindEvents();
    // Expose for coordination/debugging without leaking anything.
    window.ShicangImages = { setView, load, getState: () => ({ activeView: state.activeView, count: state.images.length }) };
  }

  init();
})();
