/* ==========================================================================
   拾藏 · public site behaviour
   ========================================================================== */

(function () {
  'use strict';

  var SC = window.Shicang;
  if (!SC) return;

  var esc = SC.escapeHtml;
  var root = document.getElementById('collection');
  if (!root) return;

  var els = {
    grid: document.getElementById('grid'),
    emptyState: document.getElementById('emptyState'),
    gridError: document.getElementById('gridError'),
    errorText: document.querySelector('#gridError p'),
    resultCount: document.getElementById('resultCount'),
    tagFilter: document.getElementById('tagFilter'),
    searchInput: document.getElementById('searchInput'),
    searchClear: document.getElementById('searchClear'),
    heroStats: document.getElementById('heroStats'),
    lightbox: document.getElementById('lightbox'),
    lightboxStage: document.getElementById('lightboxStage'),
    lightboxImg: document.getElementById('lightboxImg'),
    lightboxTitle: document.getElementById('lightboxTitle'),
    lightboxDesc: document.getElementById('lightboxDesc'),
    lightboxTags: document.getElementById('lightboxTags'),
    lightboxCounter: document.getElementById('lightboxCounter'),
    lightboxDate: document.getElementById('lightboxDate'),
    lightboxLink: document.getElementById('lightboxLink'),
    lightboxPrev: document.getElementById('lightboxPrev'),
    lightboxNext: document.getElementById('lightboxNext'),
    lightboxClose: document.getElementById('lightboxClose'),
    lightboxShare: document.getElementById('lightboxShare')
  };

  var DEFAULT_SITE = {
    title: '拾藏',
    latin: 'SHICANG',
    kicker: '我的小小收藏柜',
    heroLead: '把喜欢的，',
    heroAccent: '收进来。',
    description: '这里放着一些打动我的图片，和一些舍不得删的网址。不追潮流，只留真心喜欢的。',
    footer: '收藏是给未来的自己留的线索。',
    owner: 'Greenapple101'
  };

  var state = {
    site: {},
    items: [],
    filtered: [],
    images: [],
    type: 'all',
    tag: '',
    q: '',
    viewId: null,
    lastFocus: null,
    closeTimer: null,
    searchTimer: null,
    revealObserver: null
  };

  var ICON_IMAGE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15.5-4.5-4.5L7 20"/></svg>';
  var ICON_ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>';

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- normalisation ---------- */

  function normalizeSite(raw) {
    var source = raw && typeof raw === 'object' ? raw : {};
    var site = {};
    Object.keys(DEFAULT_SITE).forEach(function (key) {
      var value = source[key];
      site[key] = typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_SITE[key];
    });
    return site;
  }

  function normalizeItems(raw) {
    if (!Array.isArray(raw)) return [];
    var list = [];
    var seen = Object.create(null);

    raw.forEach(function (entry, index) {
      if (!entry || typeof entry !== 'object') return;
      var type = entry.type === 'link' ? 'link' : entry.type === 'image' ? 'image' : '';
      if (!type) return;

      var title = typeof entry.title === 'string' && entry.title.trim() ? entry.title.trim() : '';
      var description = typeof entry.description === 'string' ? entry.description.trim() : '';
      var tags = Array.isArray(entry.tags)
        ? entry.tags.filter(function (tag) { return typeof tag === 'string' && tag.trim(); }).map(function (tag) { return tag.trim(); })
        : [];
      var date = typeof entry.date === 'string' ? entry.date.trim() : '';
      var id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : type + '-' + index;
      while (seen[id]) id = id + '-' + index;
      seen[id] = true;

      var item = { id: id, type: type, title: title, description: description, tags: tags, date: date };

      if (type === 'link') {
        var url = SC.safeHttpUrl(entry.url);
        if (!url) return;
        item.url = url;
        if (!item.title) item.title = SC.hostOf(url) || '未命名网址';
      } else {
        var image = SC.safeAssetUrl(entry.image);
        if (!image) return;
        item.image = image;
        var width = Number(entry.width);
        var height = Number(entry.height);
        if (width > 0 && height > 0) {
          item.width = width;
          item.height = height;
        }
        var source = SC.safeHttpUrl(entry.url);
        if (source) item.url = source;
        if (!item.title) item.title = '未命名图片';
      }

      list.push(item);
    });

    return list;
  }

  /* ---------- rendering: site chrome ---------- */

  function applySite() {
    var site = state.site;

    document.querySelectorAll('[data-site]').forEach(function (node) {
      var key = node.getAttribute('data-site');
      if (Object.prototype.hasOwnProperty.call(site, key)) node.textContent = site[key];
    });

    document.title = site.title + ' · ' + site.heroLead + site.heroAccent;
    var description = document.querySelector('meta[name="description"]');
    if (description) description.setAttribute('content', site.description);
    var ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', site.title + ' · ' + site.heroLead + site.heroAccent);
    var ogDescription = document.querySelector('meta[property="og:description"]');
    if (ogDescription) ogDescription.setAttribute('content', site.description);

    var year = document.getElementById('year');
    if (year) year.textContent = String(new Date().getFullYear());

    var counts = countByType(state.items);
    els.heroStats.innerHTML =
      '<span class="stat"><strong>' + counts.all + '</strong><small>件收藏</small></span>' +
      '<span class="stat"><strong>' + counts.image + '</strong><small>张图片</small></span>' +
      '<span class="stat"><strong>' + counts.link + '</strong><small>个网址</small></span>';
  }

  function countByType(items) {
    var counts = { all: items.length, image: 0, link: 0 };
    items.forEach(function (item) { counts[item.type] += 1; });
    return counts;
  }

  /* ---------- rendering: cards ---------- */

  function ratioStyle(item) {
    if (item.width && item.height) {
      var ratio = item.width / item.height;
      ratio = Math.min(1.85, Math.max(0.78, ratio));
      return 'aspect-ratio: ' + ratio.toFixed(4) + ';';
    }
    return 'aspect-ratio: 4 / 3;';
  }

  function tagsMarkup(tags) {
    return tags.map(function (tag) { return '<li class="tag">' + esc(tag) + '</li>'; }).join('');
  }

  function dateMarkup(item) {
    if (!item.date) return '';
    return '<time datetime="' + esc(item.date) + '">' + esc(SC.formatDate(item.date)) + '</time>';
  }

  function imageCard(item, index) {
    var title = esc(item.title);
    var desc = item.description ? '<p class="card-desc">' + esc(item.description) + '</p>' : '';
    var tags = item.tags.length ? '<ul class="tag-list">' + tagsMarkup(item.tags) + '</ul>' : '<span></span>';
    return [
      '<article class="card image-card reveal" tabindex="0" role="button" data-id="' + esc(item.id) + '" data-action="open-image"',
      ' aria-label="' + esc('查看大图：' + item.title) + '" style="--i:' + (index % 6) + ';">',
      '<div class="image-wrap" style="' + ratioStyle(item) + '">',
      '<img src="' + esc(item.image) + '" alt="' + title + '" loading="' + (index < 4 ? 'eager' : 'lazy') + '" decoding="async">',
      '<span class="image-hint">查看大图 <span aria-hidden="true">↗</span></span>',
      '</div>',
      '<div class="card-body">',
      '<div class="card-title-row"><h3 class="card-title">' + title + '</h3><span class="card-kind" title="图片" aria-hidden="true">' + ICON_IMAGE + '</span></div>',
      desc,
      '<div class="card-foot">' + tags + dateMarkup(item) + '</div>',
      '</div>',
      '</article>'
    ].join('');
  }

  function linkCard(item, index) {
    var host = SC.hostOf(item.url) || item.url;
    var palette = SC.paletteFor(host);
    var glyph = SC.monogramFor(host);
    var desc = item.description ? '<p class="link-desc">' + esc(item.description) + '</p>' : '';
    var tags = item.tags.length ? '<ul class="tag-list">' + tagsMarkup(item.tags) + '</ul>' : '<span></span>';
    return [
      '<a class="card link-card reveal" href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer" data-id="' + esc(item.id) + '"',
      ' style="--i:' + (index % 6) + '; --g1:' + palette[0] + '; --g2:' + palette[1] + ';" aria-label="' + esc(item.title + '，在新窗口打开 ' + host) + '">',
      '<div class="link-top">',
      '<span class="monogram" aria-hidden="true">' + esc(glyph) + '</span>',
      '<span class="link-domain-wrap"><span class="link-label">WEBSITE</span><span class="link-domain">' + esc(host) + '</span></span>',
      '<span class="link-arrow" aria-hidden="true">' + ICON_ARROW + '</span>',
      '</div>',
      '<h3 class="link-title">' + esc(item.title) + '</h3>',
      desc,
      '<div class="card-foot">' + tags + dateMarkup(item) + '</div>',
      '</a>'
    ].join('');
  }

  function skeletonMarkup() {
    var markup = '';
    for (var i = 0; i < 6; i += 1) {
      markup += '<div class="skeleton-card" aria-hidden="true"><div class="skeleton-img" style="height:' + (190 + (i % 3) * 52) + 'px"></div><div class="skeleton-line"></div><div class="skeleton-line short"></div></div>';
    }
    return markup;
  }

  function observeReveals() {
    var cards = els.grid.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window) || reduceMotion) {
      Array.prototype.forEach.call(cards, function (card) { card.classList.add('is-visible'); });
      return;
    }
    if (!state.revealObserver) {
      state.revealObserver = new IntersectionObserver(function (entries, observer) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      }, { rootMargin: '0px 0px -5% 0px', threshold: 0.04 });
    }
    Array.prototype.forEach.call(cards, function (card) { state.revealObserver.observe(card); });
  }

  /* ---------- filtering & rendering ---------- */

  function haystack(item) {
    return [
      item.title,
      item.description,
      item.tags.join(' '),
      item.type === 'link' ? SC.hostOf(item.url) : '',
      item.url || ''
    ].join(' ').toLowerCase();
  }

  function tagEntries(items) {
    var counts = Object.create(null);
    items.forEach(function (item) {
      item.tags.forEach(function (tag) { counts[tag] = (counts[tag] || 0) + 1; });
    });
    return Object.keys(counts).map(function (tag) { return [tag, counts[tag]]; }).sort(function (a, b) {
      return b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hans-CN');
    });
  }

  function renderTagChips(typeItems) {
    var entries = tagEntries(typeItems);
    if (state.tag && !entries.some(function (entry) { return entry[0] === state.tag; })) state.tag = '';

    var html = '<button type="button" class="tag-chip' + (state.tag === '' ? ' is-active' : '') + '" data-tag="" aria-pressed="' + (state.tag === '') + '">全部<span class="chip-count">' + typeItems.length + '</span></button>';
    entries.forEach(function (entry) {
      var active = state.tag === entry[0];
      html += '<button type="button" class="tag-chip' + (active ? ' is-active' : '') + '" data-tag="' + esc(entry[0]) + '" aria-pressed="' + active + '">' + esc(entry[0]) + '<span class="chip-count">' + entry[1] + '</span></button>';
    });
    els.tagFilter.innerHTML = html;
  }

  function render() {
    var items = state.items;
    var typeItems = state.type === 'all' ? items : items.filter(function (item) { return item.type === state.type; });

    renderTagChips(typeItems);

    var query = state.q.trim().toLowerCase();
    var filtered = typeItems.filter(function (item) {
      if (state.tag && item.tags.indexOf(state.tag) === -1) return false;
      if (query && haystack(item).indexOf(query) === -1) return false;
      return true;
    });

    state.filtered = filtered;
    state.images = filtered.filter(function (item) { return item.type === 'image'; });

    var counts = countByType(items);
    document.querySelectorAll('.type-tab').forEach(function (button) {
      var active = button.getAttribute('data-type') === state.type;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      var counter = button.querySelector('.tab-count');
      if (counter) counter.textContent = String(counts[button.getAttribute('data-type')] || 0);
    });

    els.searchClear.hidden = state.q.length === 0;
    if (els.searchInput.value !== state.q) els.searchInput.value = state.q;
    els.grid.setAttribute('aria-busy', 'false');

    if (state.revealObserver) state.revealObserver.disconnect();

    if (!filtered.length) {
      els.grid.innerHTML = '';
      els.emptyState.hidden = false;
      els.gridError.hidden = true;
    } else {
      els.emptyState.hidden = true;
      els.gridError.hidden = true;
      els.grid.innerHTML = filtered.map(function (item, index) {
        return item.type === 'image' ? imageCard(item, index) : linkCard(item, index);
      }).join('');
      observeReveals();
    }

    if (state.type !== 'all' || state.tag || query) {
      els.resultCount.textContent = '找到 ' + filtered.length + ' 件';
    } else {
      els.resultCount.textContent = '共 ' + items.length + ' 件收藏';
    }

    updateURL();
  }

  /* ---------- URL state ---------- */

  function updateURL() {
    try {
      var url = new URL(window.location.href);
      var params = url.searchParams;

      if (state.type !== 'all') params.set('type', state.type); else params.delete('type');
      if (state.tag) params.set('tag', state.tag); else params.delete('tag');
      if (state.q.trim()) params.set('q', state.q.trim()); else params.delete('q');
      if (state.viewId) params.set('view', state.viewId); else params.delete('view');

      var query = params.toString();
      window.history.replaceState(null, '', url.pathname + (query ? '?' + query : '') + url.hash);
    } catch (error) {
      /* history API unavailable (e.g. some file:// previews) */
    }
  }

  function readURLState() {
    var params = new URLSearchParams(window.location.search);
    var type = params.get('type');
    state.type = type === 'image' || type === 'link' || type === 'all' ? type : 'all';
    state.tag = params.get('tag') || '';
    state.q = params.get('q') || '';
    return params.get('view') || '';
  }

  /* ---------- lightbox ---------- */

  function isLightboxOpen() {
    return !els.lightbox.hidden;
  }

  function openLightbox(id) {
    var index = state.images.findIndex(function (item) { return item.id === id; });
    if (index === -1) return;

    window.clearTimeout(state.closeTimer);
    state.viewId = id;
    if (!isLightboxOpen()) {
      var active = document.activeElement;
      state.lastFocus = active && active !== document.body ? active : null;
    }

    var wasHidden = els.lightbox.hidden;
    els.lightbox.hidden = false;
    fillLightbox();
    if (wasHidden) void els.lightbox.offsetWidth;
    els.lightbox.classList.add('is-open');
    document.body.classList.add('lightbox-open');
    els.lightboxClose.focus({ preventScroll: true });
    updateURL();
  }

  function fillLightbox() {
    var index = state.images.findIndex(function (item) { return item.id === state.viewId; });
    if (index === -1) return;
    var item = state.images[index];
    var total = state.images.length;

    els.lightboxImg.src = item.image;
    els.lightboxImg.alt = item.title;
    els.lightboxTitle.textContent = item.title;
    els.lightboxDesc.textContent = item.description || '';
    els.lightboxDesc.hidden = !item.description;
    els.lightboxCounter.textContent = '图片收藏 · ' + String(index + 1).padStart(2, '0') + ' / ' + String(total).padStart(2, '0');

    els.lightboxTags.innerHTML = item.tags.map(function (tag) { return '<li class="tag">' + esc(tag) + '</li>'; }).join('');
    els.lightboxTags.hidden = item.tags.length === 0;

    if (item.date) {
      els.lightboxDate.hidden = false;
      els.lightboxDate.setAttribute('datetime', item.date);
      els.lightboxDate.textContent = '收藏于 ' + SC.formatDate(item.date);
    } else {
      els.lightboxDate.hidden = true;
      els.lightboxDate.textContent = '';
      els.lightboxDate.removeAttribute('datetime');
    }

    var source = SC.safeHttpUrl(item.url);
    if (source) {
      els.lightboxLink.href = source;
      els.lightboxLink.hidden = false;
    } else {
      els.lightboxLink.removeAttribute('href');
      els.lightboxLink.hidden = true;
    }

    var many = total > 1;
    els.lightboxPrev.hidden = !many;
    els.lightboxNext.hidden = !many;
  }

  function stepLightbox(delta) {
    if (state.images.length < 2) return;
    var index = state.images.findIndex(function (item) { return item.id === state.viewId; });
    if (index === -1) return;
    var next = (index + delta + state.images.length) % state.images.length;
    state.viewId = state.images[next].id;
    fillLightbox();
    updateURL();
  }

  function closeLightbox() {
    if (!isLightboxOpen()) return;
    els.lightbox.classList.remove('is-open');
    document.body.classList.remove('lightbox-open');
    state.viewId = null;
    updateURL();

    var lastFocus = state.lastFocus;
    state.lastFocus = null;
    window.clearTimeout(state.closeTimer);
    state.closeTimer = window.setTimeout(function () {
      els.lightbox.hidden = true;
      els.lightboxImg.removeAttribute('src');
    }, 240);

    if (lastFocus && document.contains(lastFocus) && typeof lastFocus.focus === 'function') {
      lastFocus.focus({ preventScroll: true });
    }
  }

  function shareLightbox() {
    SC.copyText(window.location.href).then(function (ok) {
      if (ok) SC.toast('图片链接已复制，可以发给朋友了');
      else SC.toast('复制失败，请手动复制浏览器地址栏', { type: 'error' });
    });
  }

  function onDocumentKeydown(event) {
    if (!isLightboxOpen()) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      closeLightbox();
      return;
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stepLightbox(-1);
      return;
    }

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      stepLightbox(1);
      return;
    }

    if (event.key === 'Tab') {
      var focusables = Array.prototype.filter.call(
        els.lightbox.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])'),
        function (element) { return !element.hidden && element.offsetParent !== null; }
      );
      if (!focusables.length) return;
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      var active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !els.lightbox.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !els.lightbox.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  /* ---------- events ---------- */

  function setType(type) {
    if (type !== 'all' && type !== 'image' && type !== 'link') return;
    if (state.type === type) return;
    state.type = type;
    state.tag = '';
    if (isLightboxOpen()) closeLightbox();
    render();
  }

  function clearSearch() {
    state.q = '';
    els.searchInput.value = '';
    els.searchClear.hidden = true;
    if (isLightboxOpen()) closeLightbox();
    render();
    els.searchInput.focus();
  }

  function resetFilters() {
    state.type = 'all';
    state.tag = '';
    state.q = '';
    els.searchInput.value = '';
    els.searchClear.hidden = true;
    if (isLightboxOpen()) closeLightbox();
    render();
  }

  function bindEvents() {
    document.querySelectorAll('.type-tab').forEach(function (button) {
      button.addEventListener('click', function () { setType(button.getAttribute('data-type')); });
    });

    els.tagFilter.addEventListener('click', function (event) {
      var chip = event.target.closest('.tag-chip');
      if (!chip) return;
      state.tag = chip.getAttribute('data-tag') || '';
      if (isLightboxOpen()) closeLightbox();
      render();
    });

    els.searchInput.addEventListener('input', function () {
      state.q = els.searchInput.value;
      els.searchClear.hidden = state.q.length === 0;
      window.clearTimeout(state.searchTimer);
      state.searchTimer = window.setTimeout(function () {
        if (isLightboxOpen()) closeLightbox();
        render();
      }, 100);
    });

    els.searchInput.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && els.searchInput.value) {
        event.preventDefault();
        clearSearch();
      }
    });

    els.searchClear.addEventListener('click', clearSearch);
    document.getElementById('resetFilters').addEventListener('click', resetFilters);
    document.getElementById('retryLoad').addEventListener('click', function () { window.location.reload(); });

    document.querySelectorAll('[data-jump]').forEach(function (link) {
      link.addEventListener('click', function (event) {
        event.preventDefault();
        state.type = link.getAttribute('data-jump') || 'all';
        state.tag = '';
        state.q = '';
        els.searchInput.value = '';
        els.searchClear.hidden = true;
        if (isLightboxOpen()) closeLightbox();
        render();
        document.getElementById('collection').scrollIntoView({
          behavior: reduceMotion ? 'auto' : 'smooth',
          block: 'start'
        });
      });
    });

    els.grid.addEventListener('click', function (event) {
      var card = event.target.closest('.image-card');
      if (card) openLightbox(card.getAttribute('data-id'));
    });

    els.grid.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      var card = event.target.closest('.image-card');
      if (!card) return;
      event.preventDefault();
      openLightbox(card.getAttribute('data-id'));
    });

    els.lightboxClose.addEventListener('click', closeLightbox);
    els.lightbox.addEventListener('click', function (event) {
      if (event.target === els.lightbox || event.target.hasAttribute('data-lb-close') || event.target === els.lightboxStage) closeLightbox();
    });
    els.lightboxPrev.addEventListener('click', function () { stepLightbox(-1); });
    els.lightboxNext.addEventListener('click', function () { stepLightbox(1); });
    els.lightboxShare.addEventListener('click', shareLightbox);

    document.addEventListener('keydown', onDocumentKeydown);

    var touchX = null;
    var touchY = null;
    els.lightboxStage.addEventListener('touchstart', function (event) {
      if (event.touches.length !== 1) return;
      touchX = event.touches[0].clientX;
      touchY = event.touches[0].clientY;
    }, { passive: true });
    els.lightboxStage.addEventListener('touchend', function (event) {
      if (touchX === null || !event.changedTouches.length) return;
      var dx = event.changedTouches[0].clientX - touchX;
      var dy = event.changedTouches[0].clientY - touchY;
      touchX = null;
      touchY = null;
      if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.6) stepLightbox(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  /* ---------- loading ---------- */

  function showLoadError(error) {
    if (window.console && console.error) console.error('[拾藏] 收藏数据加载失败', error);
    els.grid.setAttribute('aria-busy', 'false');
    els.grid.innerHTML = '';
    els.emptyState.hidden = true;
    els.gridError.hidden = false;
    els.resultCount.textContent = '加载失败';
    var hint = els.errorText;
    if (hint && window.location.protocol === 'file:') {
      hint.textContent = '看起来你是直接双击打开的网页。请通过本地服务器或线上网址访问，例如运行 python -m http.server 8080。';
    }
  }

  function handleDeepLink(requestedView) {
    if (!requestedView) return;
    var exists = state.items.some(function (item) { return item.id === requestedView && item.type === 'image'; });
    if (!exists) {
      updateURL();
      return;
    }
    var visible = state.images.some(function (item) { return item.id === requestedView; });
    if (!visible) {
      state.type = 'all';
      state.tag = '';
      state.q = '';
      render();
    }
    openLightbox(requestedView);
  }

  function init() {
    state.site = normalizeSite(null);
    applySite();
    bindEvents();
    els.grid.innerHTML = skeletonMarkup();
    els.grid.setAttribute('aria-busy', 'true');

    var requestedView = readURLState();

    Promise.all([
      SC.fetchJSON('data/site.json'),
      SC.fetchJSON('data/items.json')
    ]).then(function (results) {
      state.site = normalizeSite(results[0]);
      state.items = normalizeItems(results[1]);
      applySite();
      render();
      handleDeepLink(requestedView);
    }).catch(showLoadError);
  }

  init();
})();
