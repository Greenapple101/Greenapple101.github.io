/* 分类 / 分组编辑（重命名、合并、删除）——网址与图片共用 */
(function () {
  'use strict';

  const API_BASE = (window.SHICANG_API_BASE || 'https://shicang-links.netlify.app/api').replace(/\/+$/, '');
  const $ = (id) => document.getElementById(id);

  const ui = {
    dialog: $('categoryEditDialog'),
    form: $('categoryEditForm'),
    title: $('categoryEditTitle'),
    origin: $('categoryEditOrigin'),
    modes: $('categoryEditModes'),
    nameField: $('categoryEditNameField'),
    nameInput: $('categoryEditNameInput'),
    targetField: $('categoryEditTargetField'),
    targetSelect: $('categoryEditTargetSelect'),
    hint: $('categoryEditHint'),
    error: $('categoryEditError'),
    save: $('categoryEditSave'),
    cancel: $('categoryEditCancel'),
    close: $('categoryEditClose')
  };

  let config = null;
  let busy = false;

  function openDialog() {
    if (typeof ui.dialog.showModal === 'function') ui.dialog.showModal();
    else ui.dialog.setAttribute('open', '');
  }

  function closeDialog() {
    if (typeof ui.dialog.close === 'function') ui.dialog.close();
    else ui.dialog.removeAttribute('open');
  }

  function showError(message) {
    ui.error.textContent = message;
    ui.error.hidden = false;
  }

  function hideError() {
    ui.error.textContent = '';
    ui.error.hidden = true;
    ui.nameInput.classList.remove('is-invalid');
  }

  function mode() {
    const checked = ui.modes.querySelector('input[name="categoryEditMode"]:checked');
    return checked ? checked.value : 'rename';
  }

  function syncFields() {
    const current = mode();
    hideError();
    ui.nameField.hidden = current !== 'rename';
    ui.targetField.hidden = current !== 'merge';
    if (current === 'rename') {
      ui.nameInput.value = config.from;
      ui.hint.textContent = '重命名后，原' + config.unit + '里的所有' + config.itemUnit + '自动归属新名称。';
      ui.hint.hidden = false;
      ui.save.textContent = '保存';
    } else if (current === 'merge') {
      ui.hint.textContent = '把「' + config.from + '」的所有' + config.itemUnit + '移到选中的' + config.unit + '，原' + config.unit + '随之消失。';
      ui.hint.hidden = false;
      ui.save.textContent = '合并';
    } else {
      ui.hint.textContent = '删除「' + config.from + '」，其中的' + config.itemUnit + '会移入「' + config.defaultName + '」，' + config.itemUnit + '本身不会丢失。';
      ui.hint.hidden = false;
      ui.save.textContent = '删除';
    }
    if (current === 'rename') ui.nameInput.focus();
    if (current === 'merge') ui.targetSelect.focus();
  }

  function setBusy(value) {
    busy = value;
    ui.save.disabled = value;
    ui.cancel.disabled = value;
    ui.close.disabled = value;
    ui.save.textContent = value ? '处理中…' : (mode() === 'merge' ? '合并' : mode() === 'delete' ? '删除' : '保存');
  }

  // 全站共用的 toast：所有模块共用同一个计时器，避免互相提前隐藏提示。
  function showToast(message, isError) {
    const el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('error', !!isError);
    el.classList.add('show');
    if (el._timer) window.clearTimeout(el._timer);
    el._timer = window.setTimeout(() => el.classList.remove('show'), isError ? 4200 : 2800);
  }

  function toast(message, isError) {
    showToast(message, isError);
  }

  window.showToast = showToast;

  // 类 Windows 文件资源管理器的自然排序：数字按数值、英文按字母、中文按拼音；
  // 与资源管理器一致，数字/字母开头的名称排在汉字开头之前。
  const nameCollator = new Intl.Collator('zh-u-co-pinyin', { numeric: true, sensitivity: 'base' });
  function compareNames(a, b) {
    const sa = String(a == null ? '' : a);
    const sb = String(b == null ? '' : b);
    const han = /[\u3400-\u9fff\uf900-\ufaff]/;
    const ta = han.test(sa.charAt(0)) ? 1 : 0;
    const tb = han.test(sb.charAt(0)) ? 1 : 0;
    if (ta !== tb) return ta - tb;
    return nameCollator.compare(sa, sb);
  }
  function sortNames(list, keyFn) {
    const key = typeof keyFn === 'function' ? keyFn : (item) => item;
    return list.slice().sort((a, b) => compareNames(key(a), key(b)));
  }
  window.compareNames = compareNames;
  window.sortNames = sortNames;

  function open(options) {
    if (busy) return;
    config = options;
    ui.title.textContent = '编辑' + config.unit;
    ui.origin.textContent = '当前' + config.unit + '：' + config.from;
    const targets = (config.targets || []).filter((name) => name !== config.from);
    ui.targetSelect.innerHTML = targets.length
      ? targets.map((name) => '<option value="' + escapeHtml(name) + '">' + escapeHtml(name) + '</option>').join('')
      : '';
    const renameRadio = ui.modes.querySelector('input[value="rename"]');
    const mergeRadio = ui.modes.querySelector('input[value="merge"]');
    if (renameRadio) renameRadio.checked = true;
    if (mergeRadio) mergeRadio.disabled = targets.length === 0;
    hideError();
    syncFields();
    openDialog();
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || !config) return;
    hideError();
    const current = mode();
    let body = { action: current + '_' + config.kind, from: config.from };
    if (current === 'rename') {
      const raw = ui.nameInput.value.trim();
      if (raw.length > 16) {
        showError('名称最多 16 个字，请缩短后再保存。');
        ui.nameInput.classList.add('is-invalid');
        ui.nameInput.focus();
        return;
      }
      const to = raw;
      if (!to) {
        showError('请填写新名称。');
        ui.nameInput.classList.add('is-invalid');
        ui.nameInput.focus();
        return;
      }
      if (to === config.from) {
        showError('新名称不能与原名称相同。');
        ui.nameInput.focus();
        return;
      }
      body.to = to;
    } else if (current === 'merge') {
      const to = ui.targetSelect.value;
      if (!to || to === config.from) {
        showError('请选择要合并到的目标' + config.unit + '。');
        return;
      }
      body.to = to;
    }
    if (config.zone) body.zone = config.zone;

    setBusy(true);
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 20000);
      let response;
      try {
        response = await fetch(API_BASE + config.endpoint + '/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(body),
          cache: 'no-store',
          signal: controller.signal
        });
      } finally {
        window.clearTimeout(timer);
      }
      let data = null;
      try { data = await response.json(); } catch (error) { data = null; }
      if (!response.ok) {
        throw new Error((data && data.message) || '操作失败，请稍后再试。');
      }
      if (ui.dialog.open) closeDialog();
      if (typeof config.onDone === 'function') config.onDone(data, body);
    } catch (error) {
      showError(error && error.message ? error.message : '操作失败，请稍后再试。');
    } finally {
      setBusy(false);
    }
  }

  function bind() {
    if (!ui.dialog) return;
    ui.form.addEventListener('submit', submit);
    ui.modes.addEventListener('change', syncFields);
    ui.cancel.addEventListener('click', () => { if (!busy && ui.dialog.open) closeDialog(); });
    ui.close.addEventListener('click', () => { if (!busy && ui.dialog.open) closeDialog(); });
    ui.dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
    ui.dialog.addEventListener('close', () => { if (!busy) { config = null; hideError(); } });
    ui.dialog.addEventListener('click', (event) => {
      if (event.target === ui.dialog && !busy && ui.dialog.open) closeDialog();
    });
  }

  bind();
  window.CategoryEditor = { open, toast };
})();
