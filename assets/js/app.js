/* ==========================================================================
   拾藏 · 网址收藏
   - Reads data/links.json and data/site.json for display.
   - The "添加网址" form commits directly to data/links.json through the
     GitHub Contents API, using a token that stays in this browser only.
   ========================================================================== */

(() => {
  'use strict';

  const CONFIG = {
    owner: 'Greenapple101',
    repo: 'Greenapple101.github.io',
    branch: 'main',
    siteFile: 'data/site.json',
    linksFile: 'data/links.json'
  };
  const TOKEN_KEY = 'shicang:gh-token';
  const DEFAULT_SITE = {
    title: '拾藏',
    heading: '网址收藏',
    description: '一些常用的网址，随手存在这里，也分享给你。',
    footer: '收藏是给未来的自己留的线索。',
    owner: 'Greenapple101'
  };

  const state = {
    site: { ...DEFAULT_SITE },
    links: [],
    q: '',
    token: '',
    busy: false,
    pendingDelete: null,
    toastTimer: null
  };

  const $ = (id) => document.getElementById(id);
  const ui = {
    year: $('year'),
    addBtn: $('addBtn'),
    count: $('count'),
    searchInput: $('searchInput'),
    linkList: $('linkList'),
    empty: $('empty'),
    loadError: $('loadError'),
    retryBtn: $('retryBtn'),
    clearToken: $('clearToken'),
    addDialog: $('addDialog'),
    addForm: $('addForm'),
    closeDialog: $('closeDialog'),
    cancelDialog: $('cancelDialog'),
    saveBtn: $('saveBtn'),
    urlInput: $('urlInput'),
    titleInput: $('titleInput'),
    descInput: $('descInput'),
    tokenField: $('tokenField'),
    tokenInput: $('tokenInput'),
    formError: $('formError'),
    confirmDialog: $('confirmDialog'),
    confirmText: $('confirmText'),
    confirmError: $('confirmError'),
    confirmCancel: $('confirmCancel'),
    confirmDelete: $('confirmDelete'),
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

  function todayISO() {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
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
    ui.toast.textContent = message;
    ui.toast.classList.toggle('error', !!isError);
    ui.toast.classList.add('show');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => ui.toast.classList.remove('show'), isError ? 4400 : 2800);
  }

  /* ---------- local data ---------- */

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
      list.push({ id, title, url, description });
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
    document.title = state.site.title + ' · ' + state.site.heading;
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', state.site.description);
    ui.year.textContent = String(new Date().getFullYear());
  }

  /* ---------- rendering the list ---------- */

  function filteredLinks() {
    const q = state.q.trim().toLowerCase();
    if (!q) return state.links;
    return state.links.filter((link) => {
      return [link.title, link.description, link.url, hostOf(link.url)].join(' ').toLowerCase().includes(q);
    });
  }

  function rowMarkup(link, index) {
    const host = hostOf(link.url) || link.url;
    const showDomain = host.toLowerCase() !== link.title.toLowerCase();
    const deleteButton = state.token
      ? '<button class="delete-btn" type="button" data-delete="' + escapeHtml(link.id) + '" aria-label="' + escapeHtml('删除：' + link.title) + '">删除</button>'
      : '';
    return [
      '<li class="link-row">',
      '<span class="idx" aria-hidden="true">' + String(index + 1).padStart(2, '0') + '</span>',
      '<div class="link-body">',
      '<a class="link-anchor" href="' + escapeHtml(link.url) + '" target="_blank" rel="noopener noreferrer" aria-label="' + escapeHtml(link.title + '，在新窗口打开 ' + host) + '">',
      '<span class="link-title">' + escapeHtml(link.title) + '</span>',
      showDomain ? '<span class="link-domain">' + escapeHtml(host) + '</span>' : '',
      '<span class="link-arrow" aria-hidden="true">↗</span>',
      '</a>',
      link.description ? '<p class="link-desc">' + escapeHtml(link.description) + '</p>' : '',
      '</div>',
      deleteButton,
      '</li>'
    ].join('');
  }

  function render() {
    const list = filteredLinks();
    const searching = state.q.trim().length > 0;

    ui.count.textContent = searching ? '找到 ' + list.length + ' 个' : '共 ' + state.links.length + ' 个网址';
    ui.linkList.innerHTML = list.map(rowMarkup).join('');
    ui.linkList.hidden = list.length === 0;
    ui.loadError.hidden = true;

    if (list.length === 0) {
      ui.empty.innerHTML = state.links.length === 0
        ? '<strong>还没有网址</strong><span>点右上角“添加网址”，放进第一个吧。</span>'
        : '<strong>没有找到匹配的网址</strong><span>换个关键词试试看。</span>';
      ui.empty.hidden = false;
    } else {
      ui.empty.hidden = true;
    }
  }

  function showLoadError(error) {
    if (window.console && console.error) console.error('[拾藏] 收藏数据加载失败', error);
    ui.linkList.hidden = true;
    ui.empty.hidden = true;
    ui.loadError.hidden = false;
    ui.count.textContent = '加载失败';
  }

  async function load() {
    try {
      const [siteFile, linksFile] = await Promise.all([fetchJSON(CONFIG.siteFile), fetchJSON(CONFIG.linksFile)]);
      state.site = normalizeSite(siteFile);
      applySite();
      state.links = normalizeLinks(linksFile);
      render();
    } catch (error) {
      showLoadError(error);
    }
  }

  /* ---------- owner session (token in this browser only) ---------- */

  function syncTokenField() {
    ui.tokenField.hidden = !!state.token;
  }

  function updateOwnerUI() {
    ui.clearToken.hidden = !state.token;
  }

  function setToken(token) {
    state.token = token || '';
    try {
      if (state.token) localStorage.setItem(TOKEN_KEY, state.token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (error) { /* storage disabled: session-only */ }
    syncTokenField();
    updateOwnerUI();
  }

  /* ---------- GitHub Contents API ---------- */

  async function ghFetch(method, path, token, body) {
    const headers = {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    const init = { method, headers, cache: 'no-store' };
    if (body !== undefined && body !== null) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetch('https://api.github.com' + path, init);
    } catch (error) {
      throw createError('network', {
        isNetwork: true,
        friendly: '连不上 GitHub。请检查网络后再试；如果这台设备的网络或浏览器拦截了 api.github.com（例如 hosts 把它指向了 127.0.0.1），换用手机流量或其他设备即可。'
      });
    }

    if (response.status === 204) return null;
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (error) { data = null; }
    if (!response.ok) {
      const message = data && data.message ? data.message : 'HTTP ' + response.status;
      throw createError(message, {
        status: response.status,
        isRateLimit: response.status === 403 && /rate limit/i.test(message)
      });
    }
    return data;
  }

  function linksApiPath() {
    return '/repos/' + encodeURIComponent(CONFIG.owner) + '/' + encodeURIComponent(CONFIG.repo) + '/contents/' +
      CONFIG.linksFile.split('/').map(encodeURIComponent).join('/');
  }

  function decodeUtf8Base64(base64) {
    const binary = atob(String(base64 || '').replace(/\s/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function textToBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  async function verifyIdentity(token) {
    const user = await ghFetch('GET', '/user', token);
    if (!user || String(user.login).toLowerCase() !== CONFIG.owner.toLowerCase()) {
      throw createError('wrong account', { wrongAccount: true, actualLogin: user && user.login ? user.login : '' });
    }
  }

  async function readRemoteLinks(token) {
    const file = await ghFetch('GET', linksApiPath() + '?ref=' + encodeURIComponent(CONFIG.branch) + '&t=' + Date.now(), token);
    let list;
    try {
      list = JSON.parse(decodeUtf8Base64(file.content));
    } catch (error) {
      throw createError('bad json', { friendly: 'data/links.json 格式不对，请先在 GitHub 里检查这个文件。' });
    }
    if (!Array.isArray(list)) throw createError('bad shape', { friendly: 'data/links.json 不是一个列表，请先在 GitHub 里检查这个文件。' });
    return { list, sha: file.sha };
  }

  function writeRemoteLinks(list, sha, message, token) {
    const payload = JSON.stringify(list, null, 2) + '\n';
    return ghFetch('PUT', linksApiPath(), token, {
      message,
      content: textToBase64(payload),
      branch: CONFIG.branch,
      sha
    });
  }

  function errorText(error) {
    if (!error) return '出了点问题，请重试。';
    if (error.friendly) return error.friendly;
    if (error.isNetwork) return '连不上 GitHub。请检查网络后再试；如果这台设备的网络或浏览器拦截了 api.github.com（例如 hosts 把它指向了 127.0.0.1），换用手机流量或其他设备即可。';
    if (error.wrongAccount) return '这个令牌属于账号 ' + (error.actualLogin || '其他账号') + '，请换成账号 ' + CONFIG.owner + ' 的令牌。';
    if (error.status === 401) return 'GitHub 令牌无效或已过期，请重新填写。';
    if (error.status === 403) return error.isRateLimit ? '请求太频繁，请过几分钟再试。' : '令牌权限不够：请确认 Contents 权限是 Read and write。';
    if (error.status === 404) return '找不到仓库或文件，请确认令牌能访问 ' + CONFIG.owner + '/' + CONFIG.repo + '。';
    if (error.status === 409) return '内容刚刚被更新过，请关闭后刷新页面再试。';
    if (error.status === 422) return 'GitHub 没有接受这次保存：' + (error.message || '请稍后再试。');
    return '操作失败：' + (error.message || '未知错误');
  }

  /* ---------- add dialog ---------- */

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
    ui.addForm.querySelectorAll('input, textarea').forEach((node) => { node.disabled = busy; });
    ui.saveBtn.textContent = busy ? (label || '正在保存…') : '添加';
    ui.addDialog.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function openAddDialog() {
    if (state.busy) return;
    setAddBusy(false);
    ui.addForm.reset();
    hideFormError();
    syncTokenField();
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
    const token = (state.token || ui.tokenInput.value.trim().replace(/^Bearer\s+/i, '')).trim();

    if (!token) {
      showFormError('请先填写 GitHub 令牌，只需要第一次填写。');
      ui.tokenInput.focus();
      return;
    }
    if (!/^(github_pat_|gh[pousr]_)/i.test(token)) {
      showFormError('这看起来不像 GitHub 令牌，应该以 github_pat_ 或 ghp_ 开头。');
      ui.tokenInput.focus();
      return;
    }

    setAddBusy(true, '正在保存…');
    try {
      await verifyIdentity(token);
      const remote = await readRemoteLinks(token);
      if (remote.list.some((item) => item && safeHttpUrl(item.url) === url)) {
        showFormError('这个网址已经收藏过了。');
        return;
      }

      const item = {
        id: 'l-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
        title,
        url,
        description,
        date: todayISO()
      };
      const next = [item, ...remote.list];
      await writeRemoteLinks(next, remote.sha, '添加网址：' + title, token);

      setToken(token);
      state.links = normalizeLinks(next);
      state.q = '';
      ui.searchInput.value = '';
      if (ui.addDialog.open) closeDialog(ui.addDialog);
      render();
      toast('已添加，约 1 分钟后全站可见');
    } catch (error) {
      if (error.status === 401 || error.wrongAccount) {
        setToken('');
        render();
      }
      showFormError(errorText(error));
    } finally {
      setAddBusy(false);
    }
  }

  /* ---------- delete dialog (only shown when this browser has a token) ---------- */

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

  function askDelete(link) {
    if (state.busy || !link) return;
    state.pendingDelete = link;
    hideConfirmError();
    setConfirmBusy(false);
    ui.confirmText.textContent = '“' + link.title + '”将从收藏里移除，确定吗？';
    openDialog(ui.confirmDialog);
  }

  async function deleteLink() {
    const link = state.pendingDelete;
    if (!link || state.busy) return;
    if (!state.token) {
      showConfirmError('请先重新添加一个网址并填写 GitHub 令牌，然后再删除。');
      return;
    }

    hideConfirmError();
    state.busy = true;
    setConfirmBusy(true, '正在删除…');
    try {
      const token = state.token;
      await verifyIdentity(token);
      const remote = await readRemoteLinks(token);
      const hasMatchingId = remote.list.some((item) => item && String(item.id) === String(link.id));
      const next = remote.list.filter((item) => {
        if (!item || typeof item !== 'object') return false;
        if (hasMatchingId) return String(item.id) !== String(link.id);
        return safeHttpUrl(item.url) !== link.url;
      });
      await writeRemoteLinks(next, remote.sha, '删除网址：' + link.title, token);

      state.links = normalizeLinks(next);
      state.pendingDelete = null;
      if (ui.confirmDialog.open) closeDialog(ui.confirmDialog);
      render();
      toast('已删除，约 1 分钟后全站生效');
    } catch (error) {
      if (error.status === 401 || error.wrongAccount) {
        setToken('');
        render();
      }
      showConfirmError(errorText(error));
    } finally {
      state.busy = false;
      setConfirmBusy(false);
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
    ['urlInput', 'titleInput', 'descInput', 'tokenInput'].forEach((key) => ui[key].addEventListener('input', hideFormError));

    ui.addDialog.addEventListener('cancel', (event) => { if (state.busy) event.preventDefault(); });
    ui.addDialog.addEventListener('close', () => {
      if (state.busy) return;
      ui.addForm.reset();
      hideFormError();
      syncTokenField();
    });
    ui.addDialog.addEventListener('click', (event) => {
      if (event.target === ui.addDialog && !state.busy && ui.addDialog.open) closeDialog(ui.addDialog);
    });

    ui.searchInput.addEventListener('input', () => {
      state.q = ui.searchInput.value;
      render();
    });

    ui.linkList.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-delete]');
      if (!button) return;
      const id = button.getAttribute('data-delete');
      const link = state.links.find((entry) => entry.id === id);
      if (link) askDelete(link);
    });

    ui.confirmCancel.addEventListener('click', () => { if (!state.busy && ui.confirmDialog.open) closeDialog(ui.confirmDialog); });
    ui.confirmDelete.addEventListener('click', deleteLink);
    ui.confirmDialog.addEventListener('cancel', (event) => { if (state.busy) event.preventDefault(); });
    ui.confirmDialog.addEventListener('close', () => {
      if (state.busy) return;
      state.pendingDelete = null;
      hideConfirmError();
      setConfirmBusy(false);
    });
    ui.confirmDialog.addEventListener('click', (event) => {
      if (event.target === ui.confirmDialog && !state.busy && ui.confirmDialog.open) closeDialog(ui.confirmDialog);
    });

    ui.clearToken.addEventListener('click', () => {
      if (state.busy) return;
      setToken('');
      render();
      toast('已退出添加模式，令牌已从浏览器移除');
    });

    ui.retryBtn.addEventListener('click', () => window.location.reload());
  }

  function init() {
    applySite();
    bindEvents();

    try { state.token = localStorage.getItem(TOKEN_KEY) || ''; } catch (error) { state.token = ''; }
    syncTokenField();
    updateOwnerUI();

    load();
  }

  init();
})();
