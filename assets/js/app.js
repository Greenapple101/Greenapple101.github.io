/* ==========================================================================
   网址收藏
   - Reads/writes links through the tiny Netlify API (API_BASE).
   - No token or account is handled in the browser.
   - If the API is temporarily unreachable, the list falls back to the
     read-only data/links.json copy on GitHub Pages.
   ========================================================================== */

(() => {
  'use strict';

  const CONFIG = {
    siteFile: 'data/site.json',
    linksFile: 'data/links.json'
  };
  const API_BASE = (window.SHICANG_API_BASE || 'https://shicang-links.netlify.app/api').replace(/\/+$/, '');
  const DEFAULT_CATEGORY = '未分类';
  const NEW_CATEGORY = '__create_new_category__';
  const DEFAULT_SITE = {
    description: '一些常用的网址，随手存在这里，也分享给你。',
    footer: '收藏是给未来的自己留的线索。',
    owner: 'Greenapple101'
  };

  const state = {
    site: { ...DEFAULT_SITE },
    links: [],
    q: '',
    category: null,
    editingId: null,
    busy: false,
    pendingDelete: null,
    selectedIds: new Set(),
    toastTimer: null
  };

  const $ = (id) => document.getElementById(id);
  const ui = {
    year: $('year'),
    addBtn: $('addBtn'),
    contentTitle: $('contentTitle'),
    count: $('count'),
    categoryTabs: $('categoryTabs'),
    searchInput: $('searchInput'),
    linkList: $('linkList'),
    empty: $('empty'),
    loadError: $('loadError'),
    retryBtn: $('retryBtn'),
    addDialog: $('addDialog'),
    addForm: $('addForm'),
    dialogTitle: $('dialogTitle'),
    closeDialog: $('closeDialog'),
    cancelDialog: $('cancelDialog'),
    saveBtn: $('saveBtn'),
    urlInput: $('urlInput'),
    categoryInput: $('categoryInput'),
    newCategoryInput: $('newCategoryInput'),
    vpnInput: $('vpnInput'),
    titleInput: $('titleInput'),
    descInput: $('descInput'),
    formError: $('formError'),
    confirmDialog: $('confirmDialog'),
    confirmText: $('confirmText'),
    confirmError: $('confirmError'),
    confirmCancel: $('confirmCancel'),
    confirmDelete: $('confirmDelete'),
    nsfwToggle: $('nsfwToggle'),
    nsfwGateDialog: $('nsfwGateDialog'),
    nsfwEnter: $('nsfwEnter'),
    nsfwDialog: $('nsfwDialog'),
    nsfwDismiss: $('nsfwDismiss'),
    bulkBar: $('bulkBar'),
    bulkCount: $('bulkCount'),
    selectAll: $('selectAll'),
    bulkDelete: $('bulkDelete'),
    bulkClear: $('bulkClear'),
    toast: $('toast')
  };

  /* ---------- small helpers ---------- */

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

  function normalizeUserUrl(value) {
    let raw = String(value || '').trim();
    if (!raw) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(raw) && /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#].*)?$/.test(raw)) raw = 'https://' + raw;
    return safeHttpUrl(raw);
  }

  function hostOf(value) {
    try {
      return new URL(value).hostname.replace(/^www\./i, '');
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

  function toast(message, isError = false) {
    if (typeof window.showToast === 'function') {
      window.showToast(message, isError);
      return;
    }
    ui.toast.textContent = message;
    ui.toast.classList.toggle('error', !!isError);
    ui.toast.classList.add('show');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => ui.toast.classList.remove('show'), isError ? 4200 : 2600);
  }

  /* ---------- local data & rendering ---------- */

  function normalizeSite(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const site = {};
    Object.keys(DEFAULT_SITE).forEach((key) => {
      const value = source[key];
      site[key] = typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_SITE[key];
    });
    return site;
  }

  function normalizeLinks(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = Object.create(null);
    const list = [];
    raw.forEach((entry, index) => {
      if (!entry || typeof entry !== 'object') return;
      const url = safeHttpUrl(entry.url);
      if (!url) return;
      let id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : 'l-' + index;
      while (seen[id]) id = id + '-' + index;
      seen[id] = true;
      const title = typeof entry.title === 'string' && entry.title.trim() ? entry.title.trim() : (hostOf(url) || '未命名网址');
      const description = typeof entry.description === 'string' ? entry.description.trim() : '';
      const category = typeof entry.category === 'string' && entry.category.trim() ? entry.category.trim().slice(0, 16) : DEFAULT_CATEGORY;
      const needVpn = entry.needVpn === true || entry.needVpn === 'true' || entry.needVpn === 'yes' || entry.needVpn === 1;
      list.push({ id, title, url, description, category, needVpn, favorite: entry.favorite === true });
    });
    return list;
  }

  function fetchJSON(url) {
    return fetch(url, { cache: 'no-store' }).then((response) => {
      if (!response.ok) throw new Error('HTTP ' + response.status + ' for ' + url);
      return response.json();
    });
  }

  function applySite() {
    Object.keys(state.site).forEach((key) => {
      document.querySelectorAll('[data-site="' + key + '"]').forEach((node) => {
        node.textContent = state.site[key];
      });
    });
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', state.site.description);
    ui.year.textContent = String(new Date().getFullYear());
  }

  function categoriesInUse() {
    const present = [];
    state.links.forEach((link) => {
      if (!present.includes(link.category)) present.push(link.category);
    });
    return typeof window.sortNames === 'function'
      ? window.sortNames(present)
      : present.slice().sort((a, b) => String(a).localeCompare(String(b), 'zh-Hans-CN', { numeric: true }));
  }

  function filteredLinks() {
    const q = state.q.trim().toLowerCase();
    const matched = state.links.filter((link) => {
      if (state.category && link.category !== state.category) return false;
      if (!q) return true;
      return [link.title, link.description, link.url, hostOf(link.url), link.category].join(' ').toLowerCase().includes(q);
    });
    return typeof window.sortNames === 'function'
      ? window.sortNames(matched, (link) => link.title)
      : matched;
  }

  function renderCategoryTabs() {
    const categories = categoriesInUse();
    if (state.category && !categories.includes(state.category)) state.category = null;

    const counts = {};
    state.links.forEach((link) => { counts[link.category] = (counts[link.category] || 0) + 1; });

    let html = '<button class="category-item' + (state.category === null ? ' is-active' : '') + '" type="button" data-category="" aria-pressed="' + (state.category === null) + '">' +
      '<span class="category-name">全部</span><span class="category-count">' + state.links.length + '</span></button>';
    categories.forEach((category) => {
      const active = state.category === category;
      const editable = category !== DEFAULT_CATEGORY;
      const editBtn = editable
        ? '<button class="category-edit-btn" type="button" data-edit-category="' + escapeHtml(category) + '" aria-label="' + escapeHtml('编辑分类：' + category) + '" title="编辑分类">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>'
        : '';
      html += '<div class="category-row">' +
        '<button class="category-item' + (active ? ' is-active' : '') + '" type="button" data-category="' + escapeHtml(category) + '" aria-pressed="' + active + '">' +
        '<span class="category-name">' + escapeHtml(category) + '</span><span class="category-count">' + (counts[category] || 0) + '</span></button>' +
        editBtn + '</div>';
    });
    ui.categoryTabs.innerHTML = html;
  }

  function rowMarkup(link) {
    const host = hostOf(link.url) || link.url;
    const id = escapeHtml(link.id);
    const title = escapeHtml(link.title);
    const selected = state.selectedIds.has(link.id);
    return [
      '<li class="link-row' + (selected ? ' is-selected' : '') + '" data-id="' + id + '">',
      '<label class="row-check"><input type="checkbox" class="select-box" data-select="' + id + '" aria-label="' + escapeHtml('选择：' + link.title) + '"' + (selected ? ' checked' : '') + '></label>',
      '<a class="row-main" href="' + escapeHtml(link.url) + '" target="_blank" rel="noopener noreferrer" aria-label="' + escapeHtml(link.title + '，在新窗口打开 ' + host) + '">',
      '<span class="row-title">' + title + ' <span class="row-cat">' + escapeHtml(link.category) + '</span>' + (link.needVpn ? ' <span class="row-vpn" title="需要开 VPN 才能访问">需VPN</span>' : '') + '</span>',
      '<span class="row-domain">' + escapeHtml(host) + '</span>',
      link.description ? '<span class="row-desc">' + escapeHtml(link.description) + '</span>' : '',
      '</a>',
      '<div class="row-actions">',
      '<button class="row-btn" type="button" data-edit="' + id + '" aria-label="' + escapeHtml('编辑：' + link.title) + '">编辑</button>',
      '<button class="row-btn row-btn-danger" type="button" data-delete="' + id + '" aria-label="' + escapeHtml('删除：' + link.title) + '">删除</button>',
      '</div>',
      '</li>'
    ].join('');
  }

  function updateBulkBar() {
    const count = state.selectedIds.size;
    ui.bulkBar.hidden = count === 0;
    ui.bulkCount.textContent = '已选 ' + count + ' 项';
    ui.linkList.querySelectorAll('.link-row').forEach((row) => {
      row.classList.toggle('is-selected', state.selectedIds.has(row.getAttribute('data-id')));
    });
    const boxes = Array.from(ui.linkList.querySelectorAll('input[data-select]'));
    ui.selectAll.checked = boxes.length > 0 && boxes.every((box) => box.checked);
    ui.selectAll.indeterminate = boxes.some((box) => box.checked) && !ui.selectAll.checked;
  }

  function setBulkBusy(busy) {
    [ui.selectAll, ui.bulkDelete, ui.bulkClear].forEach((node) => { node.disabled = busy; });
    ui.linkList.querySelectorAll('.select-box, .row-btn').forEach((node) => { node.disabled = busy; });
  }

  function render() {
    renderCategoryTabs();
    const validIds = new Set(state.links.map((link) => link.id));
    Array.from(state.selectedIds).forEach((id) => { if (!validIds.has(id)) state.selectedIds.delete(id); });
    const list = filteredLinks();
    const searching = state.q.trim().length > 0;
    const filtering = searching || state.category !== null;

    ui.contentTitle.textContent = state.category || '全部网址';
    ui.count.textContent = filtering ? '找到 ' + list.length + ' 个' : '共 ' + state.links.length + ' 个网址';
    ui.linkList.innerHTML = list.map(rowMarkup).join('');
    ui.linkList.hidden = list.length === 0;
    ui.loadError.hidden = true;
    updateBulkBar();
    setBulkBusy(state.busy);

    if (list.length === 0) {
      ui.empty.innerHTML = state.links.length === 0
        ? '<strong>还没有网址</strong><span>点右上角“添加网址”，放进第一个吧。</span>'
        : '<strong>没有找到匹配的网址</strong><span>换个关键词或分类试试看。</span>';
      ui.empty.hidden = false;
    } else {
      ui.empty.hidden = true;
    }
  }

  function showLoadError(error) {
    if (window.console && console.error) console.error('[links] 收藏数据加载失败', error);
    ui.linkList.hidden = true;
    ui.empty.hidden = true;
    ui.loadError.hidden = false;
    ui.count.textContent = '加载失败';
  }

  /* ---------- API client ---------- */

  async function apiRequest(method, path, payload) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20000);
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

  async function fetchLinks() {
    try {
      const data = await apiRequest('GET', '/links');
      if (data && Array.isArray(data.links)) return data.links;
    } catch (error) { /* API unreachable: fall back to the read-only copy below */ }
    return fetchJSON(CONFIG.linksFile);
  }

  async function load() {
    try {
      const [siteFile, links] = await Promise.all([
        fetchJSON(CONFIG.siteFile).catch(() => null),
        fetchLinks()
      ]);
      if (siteFile) {
        state.site = normalizeSite(siteFile);
        applySite();
      }
      state.links = normalizeLinks(links);
      render();
    } catch (error) {
      showLoadError(error);
    }
  }

  /* ---------- add / edit dialog ---------- */

  function showFormError(message) {
    ui.formError.textContent = message;
    ui.formError.hidden = false;
  }

  function hideFormError() {
    ui.formError.hidden = true;
    ui.formError.textContent = '';
  }

  function setAddBusy(busy, label) {
    state.busy = busy;
    ui.saveBtn.disabled = busy;
    ui.closeDialog.disabled = busy;
    ui.cancelDialog.disabled = busy;
    ui.addForm.querySelectorAll('input, textarea, select').forEach((node) => { node.disabled = busy; });
    ui.saveBtn.textContent = busy ? (label || '正在保存…') : (state.editingId ? '保存修改' : '添加');
    ui.addDialog.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function fillCategoryOptions(selected) {
    const categories = categoriesInUse();
    if (!categories.includes(DEFAULT_CATEGORY)) categories.push(DEFAULT_CATEGORY);
    let html = '';
    categories.forEach((category) => {
      html += '<option value="' + escapeHtml(category) + '">' + escapeHtml(category) + '</option>';
    });
    html += '<option value="' + NEW_CATEGORY + '">＋ 新建分类…</option>';
    ui.categoryInput.innerHTML = html;
    ui.categoryInput.value = categories.includes(selected) ? selected : DEFAULT_CATEGORY;
    ui.newCategoryInput.value = '';
    ui.newCategoryInput.hidden = true;
  }

  function openAddDialog() {
    if (state.busy) return;
    state.editingId = null;
    setAddBusy(false);
    ui.addForm.reset();
    hideFormError();
    ui.dialogTitle.textContent = '添加网址';
    fillCategoryOptions(state.category || DEFAULT_CATEGORY);
    ui.vpnInput.value = 'no';
    openDialog(ui.addDialog);
    window.setTimeout(() => { if (!state.busy) ui.urlInput.focus(); }, 40);
  }

  function openEditDialog(link) {
    if (state.busy || !link) return;
    state.editingId = link.id;
    setAddBusy(false);
    ui.addForm.reset();
    hideFormError();
    ui.urlInput.value = link.url;
    fillCategoryOptions(link.category);
    ui.vpnInput.value = link.needVpn ? 'yes' : 'no';
    ui.titleInput.value = link.title;
    ui.descInput.value = link.description || '';
    ui.dialogTitle.textContent = '编辑网址';
    openDialog(ui.addDialog);
    window.setTimeout(() => { if (!state.busy) ui.urlInput.focus(); }, 40);
  }

  async function saveLink() {
    if (state.busy) return;
    hideFormError();

    const url = normalizeUserUrl(ui.urlInput.value);
    if (!url) {
      showFormError('请填写有效的网址，例如 https://example.com');
      ui.urlInput.focus();
      return;
    }
    const title = ui.titleInput.value.trim() || hostOf(url) || '新网址';
    const description = ui.descInput.value.trim();
    let category = ui.categoryInput.value;
    if (category === NEW_CATEGORY) {
      const rawCategory = ui.newCategoryInput.value.trim();
      if (rawCategory.length > 16) {
        showFormError('新分类名称最多 16 个字，请缩短后再保存。');
        ui.newCategoryInput.focus();
        return;
      }
      category = rawCategory;
      if (!category) {
        showFormError('请填写新分类名称，或者选择一个已有分类。');
        ui.newCategoryInput.focus();
        return;
      }
    }
    if (!category) category = DEFAULT_CATEGORY;
    const isEdit = !!state.editingId;

    setAddBusy(true, '正在保存…');
    try {
      const payload = { url, title, description, category, needVpn: ui.vpnInput.value === 'yes' };
      if (isEdit) payload.id = state.editingId;
      const data = await apiRequest(isEdit ? 'PUT' : 'POST', '/links', payload);
      if (!data || !Array.isArray(data.links)) {
        throw createError('bad_response', { friendly: '保存服务返回了意外的结果，请刷新后再试。' });
      }
      state.links = normalizeLinks(data.links);
      state.q = '';
      state.category = null;
      state.editingId = null;
      ui.searchInput.value = '';
      if (ui.addDialog.open) closeDialog(ui.addDialog);
      render();
      toast(isEdit ? '已保存修改' : '已添加');
    } catch (error) {
      showFormError(error && error.friendly ? error.friendly : '保存失败，请稍后再试。');
    } finally {
      setAddBusy(false);
      setBulkBusy(false);
    }
  }

  /* ---------- delete dialog ---------- */

  function showConfirmError(message) {
    ui.confirmError.textContent = message;
    ui.confirmError.hidden = false;
  }

  function hideConfirmError() {
    ui.confirmError.hidden = true;
    ui.confirmError.textContent = '';
  }

  function setConfirmBusy(busy, label) {
    ui.confirmDelete.disabled = busy;
    ui.confirmCancel.disabled = busy;
    ui.confirmDelete.textContent = busy ? (label || '正在删除…') : '删除';
    ui.confirmDialog.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function askDelete(ids, label) {
    if (state.busy || !ids || !ids.length) return;
    state.pendingDelete = ids.slice();
    hideConfirmError();
    setConfirmBusy(false);
    ui.confirmText.textContent = ids.length === 1
      ? '“' + label + '”将被删除，确定吗？'
      : '这 ' + ids.length + ' 条网址将被删除，确定吗？';
    openDialog(ui.confirmDialog);
  }

  async function deleteLink() {
    const ids = state.pendingDelete;
    if (!ids || !ids.length || state.busy) return;

    hideConfirmError();
    state.busy = true;
    setConfirmBusy(true, '正在删除…');
    setBulkBusy(true);
    try {
      const data = await apiRequest('POST', '/links/batch', { action: 'delete', ids });
      if (!data || !Array.isArray(data.links)) {
        throw createError('bad_response', { friendly: '保存服务返回了意外的结果，请刷新后再试。' });
      }
      state.links = normalizeLinks(data.links);
      state.pendingDelete = null;
      if (ui.confirmDialog.open) closeDialog(ui.confirmDialog);
      render();
      toast('已删除 ' + ids.length + ' 条网址');
    } catch (error) {
      showConfirmError(error && error.friendly ? error.friendly : '删除失败，请稍后再试。');
    } finally {
      state.busy = false;
      setConfirmBusy(false);
      setBulkBusy(false);
    }
  }

  /* ---------- events & boot ---------- */

  function bindEvents() {
    ui.addBtn.addEventListener('click', openAddDialog);

    ui.addForm.addEventListener('submit', (event) => {
      event.preventDefault();
      saveLink();
    });
    ui.closeDialog.addEventListener('click', () => { if (!state.busy && ui.addDialog.open) closeDialog(ui.addDialog); });
    ui.cancelDialog.addEventListener('click', () => { if (!state.busy && ui.addDialog.open) closeDialog(ui.addDialog); });
    ['urlInput', 'titleInput', 'descInput', 'newCategoryInput'].forEach((key) => ui[key].addEventListener('input', hideFormError));

    ui.categoryInput.addEventListener('change', () => {
      const isNew = ui.categoryInput.value === NEW_CATEGORY;
      ui.newCategoryInput.hidden = !isNew;
      if (isNew) ui.newCategoryInput.focus();
      else ui.newCategoryInput.value = '';
      hideFormError();
    });

    ui.addDialog.addEventListener('cancel', (event) => { if (state.busy) event.preventDefault(); });
    ui.addDialog.addEventListener('close', () => {
      ui.addForm.reset();
      hideFormError();
      state.editingId = null;
      ui.dialogTitle.textContent = '添加网址';
      ui.newCategoryInput.value = '';
      ui.newCategoryInput.hidden = true;
      if (!state.busy) ui.saveBtn.textContent = '添加';
    });
    ui.addDialog.addEventListener('click', (event) => {
      if (event.target === ui.addDialog && !state.busy && ui.addDialog.open) closeDialog(ui.addDialog);
    });

    ui.searchInput.addEventListener('input', () => {
      state.q = ui.searchInput.value;
      render();
    });

    ui.categoryTabs.addEventListener('click', (event) => {
      const editBtn = event.target.closest('button[data-edit-category]');
      if (editBtn) {
        const from = editBtn.getAttribute('data-edit-category');
        const categories = categoriesInUse();
        if (window.CategoryEditor && from) {
          window.CategoryEditor.open({
            kind: 'category',
            unit: '分类',
            itemUnit: '网址',
            endpoint: '/links',
            defaultName: DEFAULT_CATEGORY,
            from,
            targets: categories,
            onDone: (data, body) => {
              if (data && Array.isArray(data.links)) state.links = normalizeLinks(data.links);
              if (state.category === from) {
                state.category = body.action === 'rename_category' || body.action === 'merge_category' ? body.to : null;
              }
              state.selectedIds.clear();
              state.q = '';
              ui.searchInput.value = '';
              render();
              if (window.CategoryEditor.toast) window.CategoryEditor.toast(data && data.message ? data.message : '分类已更新');
            }
          });
        }
        return;
      }
      const button = event.target.closest('button[data-category]');
      if (!button) return;
      state.category = button.getAttribute('data-category') || null;
      state.q = '';
      ui.searchInput.value = '';
      render();
    });

    ui.linkList.addEventListener('click', (event) => {
      const editButton = event.target.closest('button[data-edit]');
      if (editButton) {
        const editId = editButton.getAttribute('data-edit');
        const link = state.links.find((entry) => entry.id === editId);
        if (link) openEditDialog(link);
        return;
      }
      const deleteButton = event.target.closest('button[data-delete]');
      if (!deleteButton) return;
      const deleteId = deleteButton.getAttribute('data-delete');
      const target = state.links.find((entry) => entry.id === deleteId);
      if (target) askDelete([deleteId], target.title);
    });

    ui.linkList.addEventListener('change', (event) => {
      const box = event.target.closest('input[data-select]');
      if (!box) return;
      const id = box.getAttribute('data-select');
      if (box.checked) state.selectedIds.add(id);
      else state.selectedIds.delete(id);
      updateBulkBar();
    });

    ui.selectAll.addEventListener('change', () => {
      ui.linkList.querySelectorAll('input[data-select]').forEach((box) => {
        box.checked = ui.selectAll.checked;
        const id = box.getAttribute('data-select');
        if (box.checked) state.selectedIds.add(id);
        else state.selectedIds.delete(id);
      });
      updateBulkBar();
    });

    ui.bulkDelete.addEventListener('click', () => {
      const ids = Array.from(state.selectedIds);
      if (ids.length) askDelete(ids, ids.length + ' 条网址');
    });
    ui.bulkClear.addEventListener('click', () => {
      state.selectedIds.clear();
      ui.linkList.querySelectorAll('input[data-select]').forEach((box) => { box.checked = false; });
      updateBulkBar();
    });

    ui.confirmCancel.addEventListener('click', () => { if (!state.busy && ui.confirmDialog.open) closeDialog(ui.confirmDialog); });
    ui.confirmDelete.addEventListener('click', deleteLink);
    ui.confirmDialog.addEventListener('cancel', (event) => { if (state.busy) event.preventDefault(); });
    ui.confirmDialog.addEventListener('close', () => {
      state.pendingDelete = null;
      hideConfirmError();
      if (!state.busy) setConfirmBusy(false);
    });
    ui.confirmDialog.addEventListener('click', (event) => {
      if (event.target === ui.confirmDialog && !state.busy && ui.confirmDialog.open) closeDialog(ui.confirmDialog);
    });

    // 18+ 彩蛋小开关：开关 -> 确认页 -> 扎啤弹窗，全程不跳转、不改页面状态；关闭后开关归位
    function resetNsfwSwitch() {
      ui.nsfwToggle.classList.remove('is-on');
      ui.nsfwToggle.setAttribute('aria-checked', 'false');
    }
    ui.nsfwToggle.addEventListener('click', () => {
      if (ui.nsfwGateDialog.open || ui.nsfwDialog.open) return;
      ui.nsfwToggle.classList.add('is-on');
      ui.nsfwToggle.setAttribute('aria-checked', 'true');
      openDialog(ui.nsfwGateDialog);
    });
    ui.nsfwEnter.addEventListener('click', () => {
      closeDialog(ui.nsfwGateDialog);
      openDialog(ui.nsfwDialog);
    });
    ui.nsfwGateDialog.querySelectorAll('[data-ng-chip]').forEach((chip) => {
      chip.addEventListener('click', () => toast('先点上面橙色的按钮哦'));
    });
    ui.nsfwGateDialog.addEventListener('close', () => {
      if (!ui.nsfwDialog.open) resetNsfwSwitch();
    });
    ui.nsfwGateDialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      resetNsfwSwitch();
      closeDialog(ui.nsfwGateDialog);
    });
    ui.nsfwGateDialog.addEventListener('click', (event) => {
      if (event.target === ui.nsfwGateDialog && ui.nsfwGateDialog.open) {
        resetNsfwSwitch();
        closeDialog(ui.nsfwGateDialog);
      }
    });
    ui.nsfwDismiss.addEventListener('click', () => { resetNsfwSwitch(); closeDialog(ui.nsfwDialog); });
    ui.nsfwDialog.addEventListener('close', resetNsfwSwitch);
    ui.nsfwDialog.addEventListener('cancel', (event) => {
      // 允许 Esc 关闭，同步归位避免 close 事件异步带来的状态延迟
      event.preventDefault();
      resetNsfwSwitch();
      closeDialog(ui.nsfwDialog);
    });
    ui.nsfwDialog.addEventListener('click', (event) => {
      if (event.target === ui.nsfwDialog && ui.nsfwDialog.open) {
        resetNsfwSwitch();
        closeDialog(ui.nsfwDialog);
      }
    });

    ui.retryBtn.addEventListener('click', () => window.location.reload());
  }

  function init() {
    applySite();
    bindEvents();
    load();
  }

  init();
})();
