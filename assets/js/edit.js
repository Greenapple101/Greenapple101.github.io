/* ==========================================================================
   拾藏 · owner's desk behaviour
   Reads/writes the site's own files through the GitHub Contents API using a
   token that the owner pastes in. The token stays in this browser only.
   ========================================================================== */

(function () {
  'use strict';

  var SC = window.Shicang;
  var CONFIG = window.SHICANG_CONFIG;
  if (!SC || !CONFIG) return;

  var esc = SC.escapeHtml;
  var TOKEN_KEY = 'shicang:gh-token';
  var IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
  var MAX_IMAGE_INPUT = 20 * 1024 * 1024;
  var MAX_GIF_SIZE = 4 * 1024 * 1024;
  var MAX_SIDE = 1600;

  var DEFAULT_SITE = {
    title: '拾藏',
    latin: 'SHICANG',
    kicker: '我的小小收藏柜',
    heroLead: '把喜欢的，',
    heroAccent: '收进来。',
    description: '这里放着一些打动我的图片，和一些舍不得删的网址。不追热点，只留真心喜欢的；慢慢攒，随时来看看。',
    footer: '收藏是给未来的自己留的线索。',
    owner: 'Greenapple101'
  };

  var state = {
    token: '',
    resumeToken: '',
    items: [],
    itemsSha: null,
    site: {},
    siteSha: null,
    adminFilter: 'all',
    kind: 'image',
    editingId: null,
    existingImage: null,
    prepared: null,
    previewUrl: null,
    imagePreparing: false,
    busy: false,
    authBusy: false,
    pendingDelete: null
  };

  function el(id) { return document.getElementById(id); }

  var ui = {
    authGate: el('authGate'), authForm: el('authForm'), tokenInput: el('tokenInput'), toggleToken: el('toggleToken'),
    eyeOpen: el('eyeOpen'), eyeClosed: el('eyeClosed'), authError: el('authError'), authBtn: el('authBtn'), tokenHelp: el('tokenHelp'),
    dashboard: el('dashboard'), dashSub: el('dashSub'), addBtn: el('addBtn'), repoLabel: el('repoLabel'),
    settingsBtn: el('settingsBtn'), reloadBtn: el('reloadBtn'), logoutBtn: el('logoutBtn'), adminList: el('adminList'), adminEmpty: el('adminEmpty'),
    itemDialog: el('itemDialog'), itemForm: el('itemForm'), itemDialogTitle: el('itemDialogTitle'), itemClose: el('itemClose'),
    itemSave: el('itemSave'), itemCancel: el('itemCancel'), itemError: el('itemError'), imageField: el('imageField'), linkField: el('linkField'),
    imageLinkField: el('imageLinkField'), dropZone: el('dropZone'), imageFile: el('imageFile'), dropHint: el('dropHint'), imagePreview: el('imagePreview'),
    imageInfo: el('imageInfo'), linkUrl: el('linkUrl'), itemTitle: el('itemTitle'), itemDesc: el('itemDesc'), itemTags: el('itemTags'), imageSourceUrl: el('imageSourceUrl'),
    confirmDialog: el('confirmDialog'), confirmText: el('confirmText'), confirmError: el('confirmError'), confirmCancel: el('confirmCancel'), confirmDelete: el('confirmDelete'),
    settingsDialog: el('settingsDialog'), settingsForm: el('settingsForm'), settingsClose: el('settingsClose'), settingsSave: el('settingsSave'), settingsCancel: el('settingsCancel'), settingsError: el('settingsError'),
    siteTitle: el('siteTitle'), siteLatin: el('siteLatin'), siteKicker: el('siteKicker'), siteLead: el('siteLead'), siteAccent: el('siteAccent'), siteDesc: el('siteDesc'), siteFooter: el('siteFooter'), siteOwner: el('siteOwner')
  };

  /* ======================================================================
     Small helpers
     ====================================================================== */

  function createError(message, extra) {
    var error = new Error(message || 'Unknown error');
    if (extra) Object.keys(extra).forEach(function (key) { error[key] = extra[key]; });
    return error;
  }

  function describeError(error) {
    if (!error) return '出了点问题，请稍后再试。';
    if (error.friendly) return error.friendly;
    if (error.isNetwork) return '网络连接失败，连不上 GitHub。请检查网络后再试一次。';
    if (error.status === 401) return '登录已失效或令牌不正确，请重新粘贴令牌连接。';
    if (error.isRateLimit) return 'GitHub 提示请求太频繁，请等几分钟再试。';
    if (error.status === 403) return '这个令牌没有足够的权限。请确认它可以读写 ' + CONFIG.owner + '/' + CONFIG.repo + ' 的 Contents。';
    if (error.status === 404) return '没找到仓库或文件。请确认令牌可以访问 ' + CONFIG.owner + '/' + CONFIG.repo + '，并且仓库已经创建。';
    if (error.status === 409) return '仓库里的内容刚刚被改动过（可能你在另一个窗口编辑过）。请点“取消”，再点“刷新”重新读取最新内容，然后重试。';
    if (error.status === 422) return 'GitHub 没有接受这次保存：' + (error.message || '请检查填写内容。');
    return '操作失败：' + (error.message || '未知错误');
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
    return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  }

  function normalizeSite(raw) {
    var source = raw && typeof raw === 'object' ? raw : {};
    var site = {};
    Object.keys(DEFAULT_SITE).forEach(function (key) {
      var value = source[key];
      site[key] = typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_SITE[key];
    });
    return site;
  }

  function applyChrome() {
    document.querySelectorAll('[data-site]').forEach(function (node) {
      var key = node.getAttribute('data-site');
      if (Object.prototype.hasOwnProperty.call(state.site, key)) node.textContent = state.site[key];
    });
    document.title = '管理收藏 · ' + state.site.title;
  }

  function openDialog(dialog) {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  function closeDialog(dialog) {
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  /* ======================================================================
     GitHub API
     ====================================================================== */

  async function gh(method, path, body, tokenOverride) {
    var token = tokenOverride || state.token;
    var headers = {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    var init = { method: method, headers: headers, cache: 'no-store' };
    if (body !== undefined && body !== null) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    var response;
    try {
      response = await fetch('https://api.github.com' + path, init);
    } catch (networkError) {
      throw createError('network', {
        isNetwork: true,
        friendly: '连不上 GitHub API。请检查网络后再试；如果还是不行，可能是当前网络或浏览器拦截了这个跨域请求（例如本机 hosts 把 api.github.com 指向了 127.0.0.1）。换用手机流量或其他设备打开管理页通常可以解决，网站本身不受影响。'
      });
    }

    if (response.status === 204) return null;
    var text = await response.text();
    var data = null;
    if (text) {
      try { data = JSON.parse(text); } catch (parseError) { data = null; }
    }
    if (!response.ok) {
      var message = data && data.message ? data.message : ('HTTP ' + response.status);
      throw createError(message, {
        status: response.status,
        details: data,
        isRateLimit: response.status === 403 && /rate limit/i.test(message)
      });
    }
    return data;
  }

  function contentsUrl(filePath) {
    return '/repos/' + encodeURIComponent(CONFIG.owner) + '/' + encodeURIComponent(CONFIG.repo) + '/contents/' +
      filePath.split('/').map(encodeURIComponent).join('/');
  }

  async function getFile(filePath) {
    try {
      return await gh('GET', contentsUrl(filePath) + '?ref=' + encodeURIComponent(CONFIG.branch));
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  function putFile(filePath, sha, base64, message) {
    var payload = { message: message, content: base64, branch: CONFIG.branch };
    if (sha) payload.sha = sha;
    return gh('PUT', contentsUrl(filePath), payload);
  }

  function decodeUtf8Base64(base64) {
    var binary = atob(String(base64 || '').replace(/\s/g, ''));
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function bytesToBase64(bytes) {
    var binary = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function textToBase64(text) {
    return bytesToBase64(new TextEncoder().encode(text));
  }

  /* ======================================================================
     Connection / auth
     ====================================================================== */

  function setAuthBusy(busy, label) {
    state.authBusy = busy;
    ui.authBtn.disabled = busy;
    ui.tokenInput.disabled = busy;
    ui.toggleToken.disabled = busy;
    ui.authBtn.textContent = busy ? (label || '正在连接 GitHub…') : '连接 GitHub';
  }

  function showAuthError(message) {
    ui.authError.textContent = message;
    ui.authError.hidden = false;
  }

  function clearAuthError() {
    ui.authError.hidden = true;
    ui.authError.textContent = '';
  }

  function setTokenVisibility(visible) {
    ui.tokenInput.type = visible ? 'text' : 'password';
    ui.eyeOpen.hidden = visible;
    ui.eyeClosed.hidden = !visible;
    var label = visible ? '隐藏令牌' : '显示令牌';
    ui.toggleToken.setAttribute('aria-label', label);
    ui.toggleToken.setAttribute('title', label);
  }

  function showGate() {
    ui.authGate.hidden = false;
    ui.dashboard.hidden = true;
  }

  function showDashboard() {
    ui.authGate.hidden = true;
    ui.dashboard.hidden = false;
    window.scrollTo(0, 0);
  }

  async function loadRemoteData() {
    var results = await Promise.all([getFile(CONFIG.itemsFile), getFile(CONFIG.siteFile)]);
    var itemsFile = results[0];
    var siteFile = results[1];

    var items = [];
    if (itemsFile) {
      var parsed;
      try {
        parsed = JSON.parse(decodeUtf8Base64(itemsFile.content));
      } catch (error) {
        throw createError('items parse error', { friendly: 'data/items.json 不是有效的 JSON，请先在 GitHub 里修复这个文件，再回来连接。' });
      }
      if (!Array.isArray(parsed)) throw createError('items shape error', { friendly: 'data/items.json 的内容不是一个列表，请先在 GitHub 里检查这个文件。' });
      items = parsed;
    }

    var siteRaw = {};
    if (siteFile) {
      try { siteRaw = JSON.parse(decodeUtf8Base64(siteFile.content)); } catch (error) { siteRaw = {}; }
    }

    state.items = items;
    state.itemsSha = itemsFile ? itemsFile.sha : null;
    state.site = normalizeSite(siteRaw);
    state.siteSha = siteFile ? siteFile.sha : null;
    state.adminFilter = 'all';

    applyChrome();
    renderAdmin();
  }

  async function connectGitHub(token, options) {
    if (state.authBusy) return;
    var opts = options || {};
    clearAuthError();
    setAuthBusy(true, opts.auto ? '正在验证登录…' : '正在连接 GitHub…');

    try {
      var user = await gh('GET', '/user', null, token);
      if (!user || String(user.login).toLowerCase() !== String(CONFIG.owner).toLowerCase()) {
        throw createError('wrong account', {
          friendly: '这个令牌属于账号 ' + (user && user.login ? user.login : '（未知）') + '，而站点在 ' + CONFIG.owner + ' 名下。请换成站点所属账号的令牌。'
        });
      }

      var repo = await gh('GET', '/repos/' + encodeURIComponent(CONFIG.owner) + '/' + encodeURIComponent(CONFIG.repo), null, token);
      if (repo && repo.default_branch) CONFIG.branch = repo.default_branch;
      if (!repo || !repo.permissions || !(repo.permissions.push || repo.permissions.admin)) {
        throw createError('no push permission', {
          friendly: '这个令牌没有修改仓库的权限。请在令牌设置里把 Contents 设为 Read and write，然后再试。'
        });
      }

      state.token = token;
      state.resumeToken = token;
      ui.repoLabel.textContent = CONFIG.owner + '/' + CONFIG.repo;

      await loadRemoteData();

      try { localStorage.setItem(TOKEN_KEY, token); } catch (error) { /* storage disabled: session-only login */ }

      ui.tokenInput.value = '';
      setTokenVisibility(false);
      showDashboard();
    } catch (error) {
      if (error && error.status === 401) {
        try { localStorage.removeItem(TOKEN_KEY); } catch (storageError) { /* ignore */ }
        state.token = '';
        state.resumeToken = '';
      }
      showAuthError(describeError(error));
    } finally {
      setAuthBusy(false);
    }
  }

  /* ======================================================================
     Image preparation
     ====================================================================== */

  function loadImageElement(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        resolve({ img: img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, url: url });
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(createError('image decode failed', { friendly: '这张图片浏览器打不开，换一张 JPG、PNG 或 WebP 试试。' }));
      };
      img.src = url;
    });
  }

  function extensionForMime(type) {
    if (type === 'image/png') return 'png';
    if (type === 'image/webp') return 'webp';
    if (type === 'image/gif') return 'gif';
    if (type === 'image/avif') return 'avif';
    return 'jpg';
  }

  function makeImageFilename(originalName, ext) {
    var base = String(originalName || '').replace(/\.[^.]+$/, '');
    var slug = base.replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 32) || 'image';
    var stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    return slug + '-' + stamp + '.' + ext;
  }

  async function prepareImage(file) {
    if (!file) throw createError('missing file', { friendly: '请选择一张图片。' });
    if (IMAGE_TYPES.indexOf(file.type) === -1) {
      throw createError('unsupported image type', { friendly: '这个格式暂时不支持，请用 JPG、PNG、WebP、GIF 或 AVIF。' });
    }
    if (file.size > MAX_IMAGE_INPUT) throw createError('image too large', { friendly: '图片超过 20 MB 了，请先压缩一下再选。' });

    var loaded = await loadImageElement(file);
    try {
      var width = loaded.width;
      var height = loaded.height;
      if (!width || !height) throw createError('no dimensions', { friendly: '读不出这张图片的尺寸，换一张试试。' });

      var animated = file.type === 'image/gif';
      if (animated && file.size > MAX_GIF_SIZE) throw createError('gif too large', { friendly: 'GIF 超过 4 MB 了，请压缩后再上传。' });

      var smallEnough = Math.max(width, height) <= 1700 && file.size <= 420 * 1024;
      var keepOriginal = animated || smallEnough || (file.type === 'image/webp' && file.size <= 1.2 * 1024 * 1024);

      if (keepOriginal) {
        var ext = extensionForMime(file.type);
        return {
          blob: file, ext: ext, width: width, height: height,
          originalSize: file.size, size: file.size, compressed: false,
          filename: makeImageFilename(file.name, ext)
        };
      }

      var scale = Math.min(1, MAX_SIDE / Math.max(width, height));
      var targetWidth = Math.max(1, Math.round(width * scale));
      var targetHeight = Math.max(1, Math.round(height * scale));
      var canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      var context = canvas.getContext('2d');
      if (!context) throw createError('canvas unavailable', { friendly: '这个浏览器不支持图片压缩，请换用 Chrome、Edge、Safari 或 Firefox。' });
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(loaded.img, 0, 0, targetWidth, targetHeight);

      var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/webp', 0.86); });
      if (!blob) throw createError('compression failed', { friendly: '压缩图片失败，请换一张试试。' });
      var useWebp = blob.type === 'image/webp';
      var outputExt = useWebp ? 'webp' : 'jpg';

      return {
        blob: blob, ext: outputExt, width: targetWidth, height: targetHeight,
        originalSize: file.size, size: blob.size, compressed: true,
        filename: makeImageFilename(file.name, outputExt)
      };
    } finally {
      URL.revokeObjectURL(loaded.url);
    }
  }

  function describePrepared(prep) {
    var details = prep.width + ' × ' + prep.height + ' · ' + prep.ext.toUpperCase();
    if (prep.compressed) return '已压缩 ' + formatBytes(prep.originalSize) + ' → ' + formatBytes(prep.size) + ' · ' + details + ' · 点击可更换';
    return '保留原图 ' + formatBytes(prep.size) + ' · ' + details + ' · 点击可更换';
  }

  function releasePreviewUrl() {
    if (state.previewUrl) {
      try { URL.revokeObjectURL(state.previewUrl); } catch (error) { /* ignore */ }
      state.previewUrl = null;
    }
  }

  function clearImagePreview() {
    releasePreviewUrl();
    ui.imagePreview.removeAttribute('src');
    ui.imagePreview.hidden = true;
    ui.dropHint.hidden = false;
    ui.dropZone.classList.remove('has-image');
    ui.imageInfo.textContent = '还没有选择图片';
  }

  function showImagePreview(src, infoText, objectUrl) {
    if (state.previewUrl && state.previewUrl !== objectUrl) releasePreviewUrl();
    state.previewUrl = objectUrl || null;
    ui.imagePreview.src = src;
    ui.imagePreview.hidden = false;
    ui.dropHint.hidden = true;
    ui.dropZone.classList.add('has-image');
    ui.imageInfo.textContent = infoText;
  }

  async function handleImageFile(file) {
    if (!file || state.imagePreparing || state.busy) return;
    state.imagePreparing = true;
    ui.dropZone.classList.add('is-busy');
    ui.imageInfo.textContent = '正在处理图片…';
    hideItemError();

    try {
      var prep = await prepareImage(file);
      state.prepared = prep;
      if (prep.uploaded === undefined) prep.uploaded = false;
      var previewUrl = URL.createObjectURL(prep.blob);
      showImagePreview(previewUrl, describePrepared(prep), previewUrl);
    } catch (error) {
      showItemError(error && error.friendly ? error.friendly : '处理图片时出了点问题，请换一张试试。');
      if (state.prepared) ui.imageInfo.textContent = describePrepared(state.prepared);
      else if (state.existingImage) ui.imageInfo.textContent = '当前图片 · 点击可以更换';
      else ui.imageInfo.textContent = '还没有选择图片';
    } finally {
      state.imagePreparing = false;
      ui.dropZone.classList.remove('is-busy');
      ui.imageFile.value = '';
    }
  }

  async function uploadImage(filename, base64, title) {
    var filePath = CONFIG.imagesDir + '/' + filename;
    var existing = null;
    try { existing = await getFile(filePath); } catch (error) { existing = null; }
    await putFile(filePath, existing && existing.sha ? existing.sha : null, base64, '上传图片：' + title);
  }

  // Best-effort cleanup of an image file that no other item references any more.
  function deleteImageFile(imagePath, label) {
    if (!imagePath || imagePath.indexOf(CONFIG.imagesDir + '/') !== 0 || imagePath.indexOf('..') !== -1) return;
    getFile(imagePath).then(function (file) {
      if (file && file.sha) {
        return gh('DELETE', contentsUrl(imagePath), {
          message: '清理不再使用的图片：' + label,
          sha: file.sha,
          branch: CONFIG.branch
        });
      }
      return null;
    }).catch(function () { /* orphan cleanup is optional */ });
  }

  /* ======================================================================
     Admin list
     ====================================================================== */

  function renderAdminLoading() {
    ui.adminEmpty.hidden = true;
    var markup = '';
    for (var i = 0; i < 4; i += 1) markup += '<div class="admin-skeleton" aria-hidden="true"></div>';
    ui.adminList.innerHTML = markup;
    ui.dashSub.textContent = '正在读取仓库…';
  }

  function adminRow(item) {
    var isImage = item.type === 'image';
    var title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : (isImage ? '未命名图片' : '未命名网址');
    var linkUrl = isImage ? '' : SC.safeHttpUrl(item.url);
    var imageSrc = isImage ? SC.safeAssetUrl(item.image) : '';
    var host = linkUrl ? SC.hostOf(linkUrl) : '';
    var palette = SC.paletteFor(host || title);
    var glyph = SC.monogramFor(host || title);

    var thumb;
    if (isImage && imageSrc) {
      thumb = '<div class="admin-thumb"><img src="' + esc(imageSrc) + '" alt="" loading="lazy" decoding="async"></div>';
    } else {
      thumb = '<div class="admin-thumb admin-thumb--link" style="--g1:' + palette[0] + '; --g2:' + palette[1] + ';" aria-hidden="true"><span class="monogram">' + esc(isImage ? '图' : glyph) + '</span></div>';
    }

    var desc = typeof item.description === 'string' ? item.description.trim() : '';
    var tags = Array.isArray(item.tags) ? item.tags.filter(function (tag) { return typeof tag === 'string' && tag.trim(); }) : [];
    var meta = [];
    if (host) meta.push('<span class="meta-domain">' + esc(host) + '</span>');
    if (tags.length) meta.push('<span class="meta-tag">' + esc(tags.slice(0, 3).map(function (tag) { return '#' + tag; }).join(' ')) + (tags.length > 3 ? ' …' : '') + '</span>');
    if (item.date) meta.push('<span class="meta-date">' + esc(SC.formatDate(item.date)) + '</span>');

    return [
      '<article class="admin-item" data-id="' + esc(String(item.id === undefined ? '' : item.id)) + '">',
      thumb,
      '<div class="admin-info">',
      '<div class="admin-title-row"><span class="kind-badge kind-badge--' + (isImage ? 'image' : 'link') + '">' + (isImage ? '图片' : '网址') + '</span><h3 class="admin-title">' + esc(title) + '</h3></div>',
      desc ? '<p class="admin-desc">' + esc(desc) + '</p>' : '',
      meta.length ? '<div class="admin-meta">' + meta.join('') + '</div>' : '',
      '</div>',
      '<div class="admin-actions">',
      '<button class="row-btn" type="button" data-action="edit" aria-label="' + esc('编辑：' + title) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3Z"/><path d="m14.5 7.5 2 2"/></svg>编辑</button>',
      '<button class="row-btn row-btn-danger" type="button" data-action="delete" aria-label="' + esc('删除：' + title) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/></svg>删除</button>',
      '</div>',
      '</article>'
    ].join('');
  }

  function renderAdmin() {
    var items = state.items.filter(function (item) { return item && typeof item === 'object' && (item.type === 'image' || item.type === 'link'); });
    var counts = { all: items.length, image: 0, link: 0 };
    items.forEach(function (item) { if (item.type === 'image') counts.image += 1; else if (item.type === 'link') counts.link += 1; });

    document.querySelectorAll('.dash-tab').forEach(function (button) {
      var type = button.getAttribute('data-admin-type');
      var active = type === state.adminFilter;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      var counter = button.querySelector('.tab-count');
      if (counter) counter.textContent = String(counts[type] || 0);
    });

    ui.dashSub.textContent = '共 ' + counts.all + ' 件收藏 · ' + counts.image + ' 张图片 · ' + counts.link + ' 个网址';

    var visible = state.adminFilter === 'all' ? items : items.filter(function (item) { return item.type === state.adminFilter; });
    if (!visible.length) {
      ui.adminList.innerHTML = '';
      ui.adminEmpty.hidden = false;
      if (!items.length) {
        ui.adminEmpty.innerHTML = '<strong>这里还没有收藏</strong>点右上角的“添加收藏”，放进第一张图片或第一个网址吧。';
      } else {
        ui.adminEmpty.innerHTML = '<strong>这个分类里还没有内容</strong>切换到“全部”看看，或者添加一件新的收藏。';
      }
      return;
    }

    ui.adminEmpty.hidden = true;
    ui.adminList.innerHTML = visible.map(adminRow).join('');
  }

  async function refreshData() {
    if (state.busy || state.authBusy) return;
    ui.reloadBtn.disabled = true;
    renderAdminLoading();
    try {
      await loadRemoteData();
      SC.toast('已读取仓库里的最新内容');
    } catch (error) {
      renderAdmin();
      SC.toast(describeError(error), { type: 'error', duration: 4800 });
    } finally {
      ui.reloadBtn.disabled = false;
    }
  }

  /* ======================================================================
     Item dialog
     ====================================================================== */

  function showItemError(message) {
    ui.itemError.textContent = message;
    ui.itemError.hidden = false;
    if (typeof ui.itemError.scrollIntoView === 'function') ui.itemError.scrollIntoView({ block: 'nearest' });
  }

  function hideItemError() {
    ui.itemError.hidden = true;
    ui.itemError.textContent = '';
  }

  function setItemBusy(busy, label) {
    state.busy = busy;
    ui.itemSave.disabled = busy;
    ui.itemCancel.disabled = busy;
    ui.itemClose.disabled = busy;
    ui.itemForm.querySelectorAll('input, textarea, .seg-btn').forEach(function (node) { node.disabled = busy; });
    ui.itemSave.textContent = busy ? (label || '正在保存…') : (state.editingId ? '保存修改' : '保存并发布');
    ui.itemDialog.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function setKind(kind) {
    state.kind = kind === 'link' ? 'link' : 'image';
    document.querySelectorAll('.seg-btn').forEach(function (button) {
      var active = button.getAttribute('data-kind') === state.kind;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    ui.imageField.hidden = state.kind !== 'image';
    ui.linkField.hidden = state.kind !== 'link';
    ui.imageLinkField.hidden = state.kind !== 'image';
    hideItemError();
  }

  function resetItemForm() {
    ui.itemForm.reset();
    ui.dropZone.classList.remove('is-dragover', 'is-busy');
    state.prepared = null;
    state.existingImage = null;
    state.editingId = null;
    hideItemError();
    clearImagePreview();
  }

  function openItemDialog(item) {
    if (state.busy || state.authBusy) return;

    resetItemForm();
    state.editingId = item ? item.id : null;
    state.existingImage = item && item.type === 'image' ? SC.safeAssetUrl(item.image) || null : null;
    setKind(item ? item.type : 'image');

    if (item) {
      ui.itemTitle.value = typeof item.title === 'string' ? item.title : '';
      ui.itemDesc.value = typeof item.description === 'string' ? item.description : '';
      ui.itemTags.value = Array.isArray(item.tags) ? item.tags.join(', ') : '';
      if (item.type === 'image') {
        ui.imageSourceUrl.value = SC.safeHttpUrl(item.url) || '';
        if (state.existingImage) showImagePreview(state.existingImage, '当前图片 · 点击可以更换', null);
      } else {
        ui.linkUrl.value = SC.safeHttpUrl(item.url) || '';
      }
    }

    ui.itemDialogTitle.textContent = item ? '编辑收藏' : '添加收藏';
    ui.itemSave.textContent = item ? '保存修改' : '保存并发布';
    openDialog(ui.itemDialog);
    window.setTimeout(function () { if (!state.busy) ui.itemTitle.focus(); }, 70);
  }

  function closeItemDialog(force) {
    if (state.busy && !force) return;
    if (ui.itemDialog.open) closeDialog(ui.itemDialog);
    ui.dropZone.classList.remove('is-dragover', 'is-busy');
    releasePreviewUrl();
    state.prepared = null;
    state.existingImage = null;
    state.editingId = null;
    hideItemError();
    clearImagePreview();
    ui.itemForm.reset();
  }

  function normalizeUserUrl(value) {
    var raw = String(value || '').trim();
    if (!raw) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(raw) && /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#].*)?$/.test(raw)) raw = 'https://' + raw;
    return SC.safeHttpUrl(raw);
  }

  function parseTags(value) {
    var parts = String(value || '').split(/[,，、\n]+/).map(function (part) { return part.trim(); }).filter(Boolean);
    var seen = Object.create(null);
    var tags = [];
    parts.forEach(function (part) {
      var clean = part.replace(/^#+/, '').trim().slice(0, 16);
      var key = clean.toLowerCase();
      if (clean && !seen[key]) {
        seen[key] = true;
        tags.push(clean);
      }
    });
    return tags.slice(0, 8);
  }

  function orderItem(item) {
    var ordered = { id: item.id, type: item.type, title: item.title };
    if (item.type === 'link') {
      ordered.url = item.url;
    } else {
      ordered.image = item.image;
      if (item.width) ordered.width = item.width;
      if (item.height) ordered.height = item.height;
      if (item.url) ordered.url = item.url;
    }
    ordered.description = item.description || '';
    ordered.tags = Array.isArray(item.tags) ? item.tags : [];
    ordered.date = item.date || SC.todayISO();
    Object.keys(item).forEach(function (key) { if (!(key in ordered)) ordered[key] = item[key]; });
    return ordered;
  }

  async function saveItem() {
    if (state.busy || state.imagePreparing) return;
    hideItemError();

    var existing = state.editingId ? state.items.find(function (entry) { return entry && entry.id === state.editingId; }) : null;
    var isEdit = !!existing;
    var kind = state.kind;
    var title = ui.itemTitle.value.trim();
    var description = ui.itemDesc.value.trim();
    var tags = parseTags(ui.itemTags.value);

    if (!title) {
      showItemError('给这件收藏起个标题吧。');
      ui.itemTitle.focus();
      return;
    }

    var linkHref = '';
    if (kind === 'image') {
      var hasImage = !!state.prepared || !!(existing && existing.type === 'image' && state.existingImage);
      if (!hasImage) {
        showItemError('请先选择一张图片。');
        return;
      }
    } else {
      linkHref = normalizeUserUrl(ui.linkUrl.value);
      if (!linkHref) {
        showItemError('请填写有效的网址，例如 https://example.com。');
        ui.linkUrl.focus();
        return;
      }
    }

    var sourceHref = '';
    if (kind === 'image' && ui.imageSourceUrl.value.trim()) {
      sourceHref = normalizeUserUrl(ui.imageSourceUrl.value);
      if (!sourceHref) {
        showItemError('“来源 / 原图链接”格式不太对，请填以 https:// 开头的网址，或者留空。');
        ui.imageSourceUrl.focus();
        return;
      }
    }

    try {
      var imagePath = '';
      var imageWidth = 0;
      var imageHeight = 0;

      if (kind === 'image') {
        if (state.prepared) {
          var prep = state.prepared;
          if (!prep.uploaded) {
            setItemBusy(true, '正在上传图片…');
            var buffer = await prep.blob.arrayBuffer();
            await uploadImage(prep.filename, bytesToBase64(new Uint8Array(buffer)), title);
            prep.uploaded = true;
          }
          imagePath = CONFIG.imagesDir + '/' + prep.filename;
          imageWidth = prep.width;
          imageHeight = prep.height;
        } else if (existing && existing.type === 'image' && state.existingImage) {
          imagePath = state.existingImage;
          imageWidth = Number(existing.width) || 0;
          imageHeight = Number(existing.height) || 0;
        }
      }

      setItemBusy(true, '正在保存到 GitHub…');

      var base = isEdit
        ? { id: existing.id, date: existing.date || SC.todayISO() }
        : { id: 'i-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6), date: SC.todayISO() };

      var nextItem = Object.assign({}, isEdit ? existing : {}, base, {
        type: kind, title: title, description: description, tags: tags
      });

      if (kind === 'link') {
        delete nextItem.image;
        delete nextItem.width;
        delete nextItem.height;
        nextItem.url = linkHref;
      } else {
        delete nextItem.url;
        nextItem.image = imagePath;
        if (imageWidth > 0 && imageHeight > 0) {
          nextItem.width = imageWidth;
          nextItem.height = imageHeight;
        } else {
          delete nextItem.width;
          delete nextItem.height;
        }
        if (sourceHref) nextItem.url = sourceHref;
      }
      nextItem = orderItem(nextItem);

      var nextItems;
      if (isEdit) {
        nextItems = state.items.map(function (entry) { return entry && entry.id === existing.id ? nextItem : entry; });
      } else {
        nextItems = [nextItem].concat(state.items);
      }

      var payload = JSON.stringify(nextItems, null, 2) + '\n';
      var message = (isEdit ? '更新收藏：' : '添加收藏：') + title;
      var response;
      try {
        response = await putFile(CONFIG.itemsFile, state.itemsSha, textToBase64(payload), message);
      } catch (error) {
        if (error.status === 409) {
          throw createError('conflict', {
            friendly: '仓库里的内容刚刚被改动过（可能你在另一个窗口编辑过）。请先点“取消”，再点“刷新”重新读取最新内容，然后重试。'
          });
        }
        throw error;
      }

      state.items = nextItems;
      state.itemsSha = response && response.content ? response.content.sha : state.itemsSha;

      closeItemDialog(true);
      renderAdmin();
      SC.toast(isEdit ? '修改已保存到 GitHub，稍等约 1 分钟网站就会更新' : '已添加到 GitHub，稍等约 1 分钟网站就会更新', { duration: 3600 });
    } catch (error) {
      showItemError(describeError(error));
    } finally {
      setItemBusy(false);
    }
  }

  /* ======================================================================
     Delete flow
     ====================================================================== */

  function showConfirmError(message) {
    ui.confirmError.textContent = message;
    ui.confirmError.hidden = false;
  }

  function hideConfirmError() {
    ui.confirmError.hidden = true;
    ui.confirmError.textContent = '';
  }

  function setConfirmBusy(busy) {
    ui.confirmDelete.disabled = busy;
    ui.confirmCancel.disabled = busy;
    ui.confirmDelete.textContent = busy ? '正在删除…' : '确认删除';
  }

  function openConfirmDialog(item) {
    if (state.busy) return;
    state.pendingDelete = item;
    var title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : '未命名收藏';
    ui.confirmText.textContent = '“' + title + '”会从网站上移除' +
      (item.type === 'image' ? '，它的图片文件如果不被其他收藏使用，也会一起删掉。' : '。') +
      '删除会提交到 GitHub，并留下一次记录。';
    hideConfirmError();
    setConfirmBusy(false);
    openDialog(ui.confirmDialog);
  }

  async function deletePendingItem() {
    var item = state.pendingDelete;
    if (!item || state.busy) return;
    hideConfirmError();
    state.busy = true;
    setConfirmBusy(true);

    try {
      var nextItems = state.items.filter(function (entry) { return !(entry && entry.id === item.id); });
      var payload = JSON.stringify(nextItems, null, 2) + '\n';
      var response;
      try {
        response = await putFile(CONFIG.itemsFile, state.itemsSha, textToBase64(payload), '删除收藏：' + (item.title || '未命名收藏'));
      } catch (error) {
        if (error.status === 409) {
          throw createError('conflict', {
            friendly: '仓库里的内容刚刚被改动过（可能你在另一个窗口编辑过）。请先关闭本窗口，点“刷新”重新读取最新内容，然后再试一次。'
          });
        }
        throw error;
      }

      state.items = nextItems;
      state.itemsSha = response && response.content ? response.content.sha : state.itemsSha;
      state.pendingDelete = null;
      if (ui.confirmDialog.open) closeDialog(ui.confirmDialog);
      renderAdmin();
      SC.toast('已删除并保存到 GitHub，稍等约 1 分钟网站就会更新', { duration: 3600 });

      if (item.type === 'image') {
        var stillUsed = nextItems.some(function (entry) { return entry && entry.type === 'image' && entry.image === item.image; });
        if (!stillUsed) deleteImageFile(item.image, item.title || '收藏图片');
      }
    } catch (error) {
      showConfirmError(describeError(error));
    } finally {
      state.busy = false;
      setConfirmBusy(false);
    }
  }

  /* ======================================================================
     Site settings
     ====================================================================== */

  function showSettingsError(message, field) {
    ui.settingsError.textContent = message;
    ui.settingsError.hidden = false;
    if (field && typeof field.focus === 'function') field.focus();
    if (typeof ui.settingsError.scrollIntoView === 'function') ui.settingsError.scrollIntoView({ block: 'nearest' });
  }

  function hideSettingsError() {
    ui.settingsError.hidden = true;
    ui.settingsError.textContent = '';
  }

  function setSettingsBusy(busy) {
    ui.settingsSave.disabled = busy;
    ui.settingsCancel.disabled = busy;
    ui.settingsClose.disabled = busy;
    ui.settingsForm.querySelectorAll('input, textarea').forEach(function (node) { node.disabled = busy; });
    ui.settingsSave.textContent = busy ? '正在保存…' : '保存设置';
  }

  function openSettingsDialog() {
    if (state.busy || state.authBusy) return;
    hideSettingsError();
    ui.siteTitle.value = state.site.title || '';
    ui.siteLatin.value = state.site.latin || '';
    ui.siteKicker.value = state.site.kicker || '';
    ui.siteLead.value = state.site.heroLead || '';
    ui.siteAccent.value = state.site.heroAccent || '';
    ui.siteDesc.value = state.site.description || '';
    ui.siteFooter.value = state.site.footer || '';
    ui.siteOwner.value = state.site.owner || '';
    setSettingsBusy(false);
    openDialog(ui.settingsDialog);
    window.setTimeout(function () { if (!state.busy) ui.siteTitle.focus(); }, 70);
  }

  function closeSettingsDialog() {
    if (state.busy) return;
    if (ui.settingsDialog.open) closeDialog(ui.settingsDialog);
    hideSettingsError();
  }

  async function saveSettings() {
    if (state.busy) return;
    hideSettingsError();

    var next = {
      title: ui.siteTitle.value.trim(),
      latin: ui.siteLatin.value.trim(),
      kicker: ui.siteKicker.value.trim(),
      heroLead: ui.siteLead.value.trim(),
      heroAccent: ui.siteAccent.value.trim(),
      description: ui.siteDesc.value.trim(),
      footer: ui.siteFooter.value.trim(),
      owner: ui.siteOwner.value.trim()
    };

    if (!next.title) return showSettingsError('站点名称不能为空。', ui.siteTitle);
    if (!next.heroLead) return showSettingsError('大标题前半句不能为空。', ui.siteLead);
    if (!next.footer) return showSettingsError('页脚寄语不能为空。', ui.siteFooter);
    if (!next.owner) return showSettingsError('维护者署名不能为空。', ui.siteOwner);

    ['latin', 'kicker', 'heroAccent', 'description'].forEach(function (key) {
      if (!next[key]) next[key] = DEFAULT_SITE[key];
    });

    state.busy = true;
    setSettingsBusy(true);
    try {
      var payload = JSON.stringify(next, null, 2) + '\n';
      var response;
      try {
        response = await putFile(CONFIG.siteFile, state.siteSha, textToBase64(payload), '更新站点设置');
      } catch (error) {
        if (error.status === 409) {
          throw createError('conflict', {
            friendly: '仓库里的内容刚刚被改动过（可能你在另一个窗口编辑过）。请先关闭本窗口，点“刷新”重新读取最新内容，然后再试一次。'
          });
        }
        throw error;
      }

      state.site = normalizeSite(next);
      state.siteSha = response && response.content ? response.content.sha : state.siteSha;
      applyChrome();
      if (ui.settingsDialog.open) closeDialog(ui.settingsDialog);
      renderAdmin();
      SC.toast('站点设置已保存，稍等约 1 分钟生效', { duration: 3400 });
    } catch (error) {
      showSettingsError(describeError(error));
    } finally {
      state.busy = false;
      setSettingsBusy(false);
    }
  }

  /* ======================================================================
     Logout
     ====================================================================== */

  function logout() {
    if (state.busy || state.authBusy) return;
    try { localStorage.removeItem(TOKEN_KEY); } catch (error) { /* ignore */ }
    state.token = '';
    state.resumeToken = '';
    state.items = [];
    state.itemsSha = null;
    state.site = normalizeSite(null);
    state.siteSha = null;
    state.adminFilter = 'all';
    state.pendingDelete = null;
    ui.tokenInput.value = '';
    ui.tokenInput.type = 'password';
    setTokenVisibility(false);
    clearAuthError();
    setAuthBusy(false);
    ui.adminList.innerHTML = '';
    ui.adminEmpty.hidden = true;
    ui.dashSub.textContent = '正在读取仓库…';
    applyChrome();
    showGate();
    window.scrollTo(0, 0);
    SC.toast('已退出管理，令牌已从这个浏览器移除');
  }

  /* ======================================================================
     Events
     ====================================================================== */

  function bindEvents() {
    /* ----- auth ----- */
    ui.authForm.addEventListener('submit', function (event) {
      event.preventDefault();
      if (state.authBusy) return;
      clearAuthError();
      var token = ui.tokenInput.value.trim() || state.resumeToken || '';
      token = token.replace(/^Bearer\s+/i, '').trim();
      if (!token) {
        showAuthError('请先把 GitHub 访问令牌粘贴到这里。');
        ui.tokenInput.focus();
        return;
      }
      if (!/^(github_pat_|gh[pousr]_)/i.test(token)) {
        showAuthError('这看起来不像 GitHub 令牌，应该以 github_pat_ 或 ghp_ 开头。请检查一下有没有复制完整。');
        ui.tokenInput.focus();
        return;
      }
      connectGitHub(token, { auto: false });
    });

    ui.tokenInput.addEventListener('input', clearAuthError);
    ui.toggleToken.addEventListener('click', function () {
      var show = ui.tokenInput.type === 'password';
      setTokenVisibility(show);
      if (show) ui.tokenInput.focus();
    });

    /* ----- dashboard toolbar ----- */
    document.querySelectorAll('.dash-tab').forEach(function (button) {
      button.addEventListener('click', function () {
        state.adminFilter = button.getAttribute('data-admin-type') || 'all';
        renderAdmin();
      });
    });

    ui.addBtn.addEventListener('click', function () { openItemDialog(null); });
    ui.settingsBtn.addEventListener('click', openSettingsDialog);
    ui.reloadBtn.addEventListener('click', refreshData);
    ui.logoutBtn.addEventListener('click', logout);

    ui.adminList.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) return;
      var row = button.closest('.admin-item');
      var id = row ? row.getAttribute('data-id') : '';
      var item = state.items.find(function (entry) { return entry && String(entry.id) === id; });
      if (!item) return;
      var action = button.getAttribute('data-action');
      if (action === 'edit') openItemDialog(item);
      else if (action === 'delete') openConfirmDialog(item);
    });

    /* ----- item dialog basics ----- */
    document.querySelectorAll('.seg-btn').forEach(function (button) {
      button.addEventListener('click', function () {
        if (state.busy || state.imagePreparing) return;
        setKind(button.getAttribute('data-kind'));
      });
    });

    ui.itemForm.addEventListener('submit', function (event) {
      event.preventDefault();
      saveItem();
    });
    ui.itemClose.addEventListener('click', function () { closeItemDialog(false); });
    ui.itemCancel.addEventListener('click', function () { closeItemDialog(false); });

    ['itemTitle', 'itemDesc', 'itemTags', 'linkUrl', 'imageSourceUrl'].forEach(function (key) {
      ui[key].addEventListener('input', hideItemError);
    });

    ui.itemDialog.addEventListener('cancel', function (event) {
      if (state.busy) event.preventDefault();
    });
    ui.itemDialog.addEventListener('close', function () {
      if (state.busy) return;
      releasePreviewUrl();
      state.prepared = null;
      state.existingImage = null;
      state.editingId = null;
      hideItemError();
      clearImagePreview();
      ui.itemForm.reset();
    });
    ui.itemDialog.addEventListener('click', function (event) {
      if (event.target === ui.itemDialog && !state.busy) closeItemDialog(false);
    });

    /* ----- image picker ----- */
    ui.dropZone.addEventListener('click', function (event) {
      if (state.busy || state.imagePreparing) return;
      if (event.target === ui.imageFile) return;
      ui.imageFile.click();
    });
    ui.dropZone.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      if (state.busy || state.imagePreparing) return;
      ui.imageFile.click();
    });
    ui.imageFile.addEventListener('change', function () {
      var file = ui.imageFile.files && ui.imageFile.files[0];
      if (file) handleImageFile(file);
    });
    ['dragenter', 'dragover'].forEach(function (name) {
      ui.dropZone.addEventListener(name, function (event) {
        event.preventDefault();
        if (state.busy || state.imagePreparing) return;
        ui.dropZone.classList.add('is-dragover');
      });
    });
    ui.dropZone.addEventListener('dragleave', function (event) {
      if (!ui.dropZone.contains(event.relatedTarget)) ui.dropZone.classList.remove('is-dragover');
    });
    ui.dropZone.addEventListener('drop', function (event) {
      event.preventDefault();
      ui.dropZone.classList.remove('is-dragover');
      if (state.busy || state.imagePreparing) return;
      var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) handleImageFile(file);
    });
    window.addEventListener('dragover', function (event) {
      if (event.dataTransfer && Array.prototype.indexOf.call(event.dataTransfer.types || [], 'Files') !== -1) event.preventDefault();
    });
    window.addEventListener('drop', function (event) {
      if (event.target && event.target.closest && event.target.closest('#dropZone')) return;
      if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) event.preventDefault();
    });

    /* ----- confirm delete ----- */
    ui.confirmCancel.addEventListener('click', function () {
      if (!state.busy && ui.confirmDialog.open) closeDialog(ui.confirmDialog);
    });
    ui.confirmDelete.addEventListener('click', deletePendingItem);
    ui.confirmDialog.addEventListener('cancel', function (event) {
      if (state.busy) event.preventDefault();
    });
    ui.confirmDialog.addEventListener('close', function () {
      if (state.busy) return;
      state.pendingDelete = null;
      hideConfirmError();
      setConfirmBusy(false);
    });
    ui.confirmDialog.addEventListener('click', function (event) {
      if (event.target === ui.confirmDialog && !state.busy && ui.confirmDialog.open) closeDialog(ui.confirmDialog);
    });

    /* ----- settings ----- */
    ui.settingsClose.addEventListener('click', closeSettingsDialog);
    ui.settingsCancel.addEventListener('click', closeSettingsDialog);
    ui.settingsForm.addEventListener('submit', function (event) {
      event.preventDefault();
      saveSettings();
    });
    ui.settingsForm.querySelectorAll('input, textarea').forEach(function (node) {
      node.addEventListener('input', hideSettingsError);
    });
    ui.settingsDialog.addEventListener('cancel', function (event) {
      if (state.busy) event.preventDefault();
    });
    ui.settingsDialog.addEventListener('close', function () {
      hideSettingsError();
    });
    ui.settingsDialog.addEventListener('click', function (event) {
      if (event.target === ui.settingsDialog && !state.busy && ui.settingsDialog.open) closeDialog(ui.settingsDialog);
    });
  }

  /* ======================================================================
     Boot
     ====================================================================== */

  function init() {
    state.site = normalizeSite(null);
    applyChrome();
    bindEvents();
    setTokenVisibility(false);
    setItemBusy(false);

    try { state.resumeToken = localStorage.getItem(TOKEN_KEY) || ''; } catch (error) { state.resumeToken = ''; }

    if (state.resumeToken) {
      connectGitHub(state.resumeToken, { auto: true });
    } else {
      showGate();
    }
  }

  init();
})();
