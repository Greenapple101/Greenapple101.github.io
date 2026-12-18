/* ==========================================================================
   拾藏 · shared helpers (theme, escaping, URL safety, toasts)
   ========================================================================== */

(function () {
  'use strict';

  var THEME_KEY = 'shicang:theme';
  var META_COLORS = { light: '#f3eee4', dark: '#14120f' };

  function storedTheme() {
    try {
      var value = localStorage.getItem(THEME_KEY);
      return value === 'light' || value === 'dark' ? value : null;
    } catch (error) {
      return null;
    }
  }

  function preferredTheme() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function syncThemeControls(theme) {
    var buttons = document.querySelectorAll('.theme-toggle');
    for (var i = 0; i < buttons.length; i += 1) {
      var label = theme === 'dark' ? '切换到浅色模式' : '切换到深色模式';
      buttons[i].setAttribute('aria-label', label);
      buttons[i].setAttribute('title', label);
    }
  }

  function applyTheme(theme, persist) {
    var next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', META_COLORS[next]);
    syncThemeControls(next);
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch (error) {
        /* private mode / storage disabled: theme still applies for this visit */
      }
    }
  }

  function toggleTheme() {
    var current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    applyTheme(current === 'dark' ? 'light' : 'dark', true);
  }

  function setupTheme() {
    var initial = storedTheme() || document.documentElement.getAttribute('data-theme') || preferredTheme();
    applyTheme(initial, false);

    var buttons = document.querySelectorAll('.theme-toggle');
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].addEventListener('click', toggleTheme);
    }

    if (window.matchMedia) {
      var media = window.matchMedia('(prefers-color-scheme: dark)');
      var followSystem = function (event) {
        if (!storedTheme()) applyTheme(event.matches ? 'dark' : 'light', false);
      };
      if (media.addEventListener) media.addEventListener('change', followSystem);
      else if (media.addListener) media.addListener(followSystem);
    }
  }

  /* ---------- text & URL helpers ---------- */

  var ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (character) {
      return ESCAPES[character];
    });
  }

  function safeHttpUrl(value) {
    if (typeof value !== 'string') return '';
    var raw = value.trim();
    if (!raw) return '';
    try {
      var parsed = new URL(raw);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
    } catch (error) {
      /* not a valid absolute URL */
    }
    return '';
  }

  function safeAssetUrl(value) {
    if (typeof value !== 'string') return '';
    var raw = value.trim();
    if (!raw) return '';
    if (/^https?:\/\//i.test(raw)) return raw;
    if (/^\/\//.test(raw) || /^[a-z][a-z0-9+.-]*:/i.test(raw)) return '';
    return raw;
  }

  function hostOf(value) {
    try {
      return new URL(value).hostname.replace(/^www\./i, '');
    } catch (error) {
      return '';
    }
  }

  function formatDate(value) {
    var raw = String(value || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw.replace(/-/g, '.') : raw;
  }

  function todayISO() {
    var now = new Date();
    var local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }

  /* ---------- monogram palette ---------- */

  var PALETTES = [
    ['#c55532', '#e69a6e'],
    ['#2f5a4b', '#7ba58b'],
    ['#324f7a', '#7b9dc9'],
    ['#6d4d85', '#b193c9'],
    ['#9b6b2f', '#e0b36b'],
    ['#a04747', '#e08e7d'],
    ['#2e6074', '#7bb1c2']
  ];

  function hashString(text) {
    var hash = 0;
    var value = String(text || '');
    for (var i = 0; i < value.length; i += 1) {
      hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
    }
    return hash;
  }

  function paletteFor(seed) {
    return PALETTES[hashString(seed) % PALETTES.length];
  }

  function monogramFor(host) {
    var clean = String(host || '').replace(/^www\./i, '');
    var match = clean.match(/[a-z0-9\u4e00-\u9fff]/i);
    return match ? match[0].toUpperCase() : '#';
  }

  /* ---------- copy to clipboard (with legacy fallback) ---------- */

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, legacyCopy);
    }
    return Promise.resolve(legacyCopy());

    function legacyCopy() {
      try {
        var area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0';
        document.body.appendChild(area);
        area.select();
        area.setSelectionRange(0, area.value.length);
        var ok = document.execCommand('copy');
        area.remove();
        return !!ok;
      } catch (error) {
        return false;
      }
    }
  }

  /* ---------- toast ---------- */

  var toastElement = null;
  var toastTimer = null;

  function toast(message, options) {
    if (!document.body) return;
    if (!toastElement) {
      toastElement = document.createElement('div');
      toastElement.className = 'toast';
      toastElement.setAttribute('role', 'status');
      toastElement.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastElement);
    }
    var config = options || {};
    toastElement.textContent = message;
    toastElement.classList.toggle('is-error', config.type === 'error');
    toastElement.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastElement.classList.remove('is-visible');
    }, config.duration || 2800);
  }

  /* ---------- fetch JSON (never serve stale content) ---------- */

  function fetchJSON(url, options) {
    var config = Object.assign({ cache: 'no-store' }, options || {});
    return fetch(url, config).then(function (response) {
      if (!response.ok) throw new Error('Request failed with HTTP ' + response.status);
      return response.json();
    });
  }

  window.Shicang = {
    applyTheme: applyTheme,
    toggleTheme: toggleTheme,
    escapeHtml: escapeHtml,
    safeHttpUrl: safeHttpUrl,
    safeAssetUrl: safeAssetUrl,
    hostOf: hostOf,
    formatDate: formatDate,
    todayISO: todayISO,
    paletteFor: paletteFor,
    monogramFor: monogramFor,
    copyText: copyText,
    toast: toast,
    fetchJSON: fetchJSON
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupTheme);
  else setupTheme();
})();
