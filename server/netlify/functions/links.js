'use strict';

/**
 * 网址收藏 API (Netlify Function, also reachable at /api/links via netlify.toml)
 *
 * GET    /api/links           读取全部网址
 * POST   /api/links           新增 { url, title?, description?, category?, needVpn? }
 * PUT    /api/links           编辑 { id, url, title?, description?, category?, needVpn? }
 * DELETE /api/links?id=...    删除
 * POST   /api/links/batch     批量 { action: delete|favorite|unfavorite, ids: [...] }
 *
 * The GitHub token lives only in the server environment (GITHUB_TOKEN).
 * It is never returned to the browser or logged.
 */

const crypto = require('crypto');

const OWNER = process.env.GITHUB_OWNER || 'Greenapple101';
const REPO = process.env.GITHUB_REPO || 'Greenapple101.github.io';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const FILE_PATH = process.env.GITHUB_PATH || 'data/links.json';
const TOKEN = process.env.GITHUB_TOKEN || '';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://greenapple101.github.io')
  .split(',').map((value) => value.trim()).filter(Boolean);
const MAX_LINKS = Number(process.env.MAX_LINKS || 500);
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = Number(process.env.RATE_LIMIT_PER_MINUTE || 30);
const ASIA_SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const GITHUB_API = 'https://api.github.com';
const rateBuckets = new Map();

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
    this.isApiError = true;
  }
}

/* ---------- HTTP helpers ---------- */

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function corsHeaders(origin) {
  const headers = {
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Access-Control-Max-Age': '600'
  };
  if (origin && isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  return headers;
}

function respond(statusCode, payload, extraHeaders) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(extraHeaders || {})
    },
    body: JSON.stringify(payload)
  };
}

function getHeader(event, name) {
  const headers = (event && event.headers) || {};
  const target = String(name).toLowerCase();
  const keys = Object.keys(headers);
  for (let i = 0; i < keys.length; i += 1) {
    if (keys[i].toLowerCase() === target) return headers[keys[i]] || '';
  }
  return '';
}

function readBody(event) {
  let raw = event ? event.body : null;
  if (raw === null || raw === undefined || raw === '') return {};
  if (typeof raw !== 'string') return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : null;
  if (event.isBase64Encoded) raw = Buffer.from(raw, 'base64').toString('utf8');
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (error) {
    return null;
  }
}

function isBatchPath(event) {
  const path = String((event && event.path) || '');
  return /\/batch\/?$/.test(path);
}

function clientIp(event) {
  const forwarded = getHeader(event, 'x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return getHeader(event, 'x-nf-client-connection-ip') || getHeader(event, 'client-ip') || 'unknown';
}

function isRateLimited(ip) {
  const now = Date.now();
  const bucket = (rateBuckets.get(ip) || []).filter((time) => now - time < RATE_WINDOW_MS);
  const limited = bucket.length >= RATE_MAX;
  if (!limited) bucket.push(now);
  rateBuckets.set(ip, bucket);
  // 定期清理过期桶并设上限，避免 Map 随 IP 增长无限膨胀
  if (rateBuckets.size > 5000) {
    rateBuckets.forEach((times, key) => {
      if (!times.some((time) => now - time < RATE_WINDOW_MS)) rateBuckets.delete(key);
    });
    if (rateBuckets.size > 5000) {
      const excess = rateBuckets.size - 4000;
      let removed = 0;
      for (const key of rateBuckets.keys()) {
        rateBuckets.delete(key);
        removed += 1;
        if (removed >= excess) break;
      }
    }
  }
  return limited;
}

/* ---------- validation ---------- */

function normalizeUrl(value) {
  if (typeof value !== 'string') return '';
  let raw = value.trim();
  if (!raw || raw.length > 2048) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw) && /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#].*)?$/.test(raw)) {
    raw = 'https://' + raw;
  }
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.href;
  } catch (error) {
    return '';
  }
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./i, ''); } catch (error) { return ''; }
}

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function normalizeTitle(value, url) {
  return cleanText(value, 80) || hostOf(url) || '新网址';
}

function normalizeDescription(value) {
  return cleanText(value, 200);
}

function normalizeCategory(value) {
  return cleanText(value, 16) || '未分类';
}

function normalizeNeedVpn(value) {
  return value === true || value === 'true' || value === 'yes' || value === '1';
}

function todayISO() {
  return new Date(Date.now() + ASIA_SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

function makeId() {
  return 'l-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
}

/* ---------- GitHub contents API ---------- */

const CONTENTS_PATH = '/repos/' + encodeURIComponent(OWNER) + '/' + encodeURIComponent(REPO) +
  '/contents/' + FILE_PATH.split('/').map(encodeURIComponent).join('/');

async function githubRequest(method, apiPath, body) {
  if (!TOKEN) throw new ApiError(500, 'not_configured', '保存服务还没配置好，请稍后再试。');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  let response;
  try {
    response = await fetch(GITHUB_API + apiPath, {
      method,
      headers: {
        Authorization: 'Bearer ' + TOKEN,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'shicang-links-api',
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
  } catch (error) {
    console.error('[links-api] GitHub request failed:', error && error.name ? error.name : 'network');
    throw new ApiError(502, 'upstream_unreachable', '保存服务暂时连不上数据仓库，请稍后再试。');
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (error) { data = null; }

  if (!response.ok) {
    if (response.status === 409) {
      const conflict = new Error('GitHub contents conflict');
      conflict.status = 409;
      throw conflict;
    }
    // Never include request headers/tokens in logs or responses.
    console.error('[links-api] GitHub request rejected:', response.status, data && data.message ? data.message : '');
    throw new ApiError(502, 'upstream_error', '保存服务暂时不可用，请稍后再试。');
  }
  return data;
}

async function readLinks() {
  const file = await githubRequest('GET', CONTENTS_PATH + '?ref=' + encodeURIComponent(BRANCH) + '&t=' + Date.now());
  if (!file || typeof file.content !== 'string' || !file.sha) {
    throw new ApiError(502, 'bad_repo_data', '数据文件格式异常，请稍后再试。');
  }
  let list;
  try {
    list = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
  } catch (error) {
    throw new ApiError(502, 'bad_repo_data', '数据文件格式异常，请稍后再试。');
  }
  if (!Array.isArray(list)) throw new ApiError(502, 'bad_repo_data', '数据文件格式异常，请稍后再试。');
  return { list, sha: file.sha };
}

async function writeLinks(list, sha, message) {
  const content = Buffer.from(JSON.stringify(list, null, 2) + '\n', 'utf8').toString('base64');
  try {
    await githubRequest('PUT', CONTENTS_PATH, { message, content, branch: BRANCH, sha });
  } catch (error) {
    if (error && !error.isApiError && error.status === 409) {
      throw new ApiError(409, 'conflict', '内容刚刚被更新过，请再试一次。');
    }
    throw error;
  }
}

async function mutateWithRetry(mutator) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 80 * attempt));
    const { list, sha } = await readLinks();
    const result = await mutator(list); // may throw ApiError
    try {
      await writeLinks(result.links, sha, result.message);
      return result;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'conflict' && attempt < 2) continue;
      if (error instanceof ApiError && error.code === 'conflict') {
        throw new ApiError(409, 'conflict', '内容刚刚被更新过，请再试一次。');
      }
      throw error;
    }
  }
  throw new ApiError(409, 'conflict', '内容刚刚被更新过，请再试一次。');
}

/* ---------- operations ---------- */

async function createLink(payload) {
  const url = normalizeUrl(payload.url);
  if (!url) throw new ApiError(400, 'invalid_url', '请填写有效的网址，例如 https://example.com。');
  const title = normalizeTitle(payload.title, url);
  const description = normalizeDescription(payload.description);
  const category = normalizeCategory(payload.category);
  const needVpn = normalizeNeedVpn(payload.needVpn);

  return mutateWithRetry((list) => {
    if (list.length >= MAX_LINKS) throw new ApiError(413, 'too_many_links', '收藏数量已达上限，无法继续添加。');
    if (list.some((item) => item && normalizeUrl(item.url) === url)) {
      throw new ApiError(409, 'duplicate', '这个网址已经收藏过了。');
    }
    const item = { id: makeId(), title, url, description, category, needVpn, favorite: false, date: todayISO() };
    return { links: [item, ...list], item, message: '添加网址：' + title };
  });
}

async function updateLink(payload) {
  const id = typeof payload.id === 'string' ? payload.id.trim() : '';
  if (!id) throw new ApiError(400, 'invalid_id', '缺少要编辑的网址。');
  const url = normalizeUrl(payload.url);
  if (!url) throw new ApiError(400, 'invalid_url', '请填写有效的网址，例如 https://example.com。');
  const title = normalizeTitle(payload.title, url);
  const description = normalizeDescription(payload.description);
  const category = normalizeCategory(payload.category);
  const needVpn = normalizeNeedVpn(payload.needVpn);

  return mutateWithRetry((list) => {
    const index = list.findIndex((item) => item && String(item.id) === id);
    if (index === -1) throw new ApiError(404, 'not_found', '这个网址已经不存在了，请刷新后再试。');
    if (list.some((item, i) => i !== index && item && normalizeUrl(item.url) === url)) {
      throw new ApiError(409, 'duplicate', '这个网址已经收藏过了。');
    }
    const updated = { ...list[index], title, url, description, category, needVpn, favorite: list[index].favorite === true };
    const next = list.slice();
    next[index] = updated;
    return { links: next, item: updated, message: '编辑网址：' + title };
  });
}

async function deleteLink(id) {
  const targetId = typeof id === 'string' ? id.trim() : '';
  if (!targetId) throw new ApiError(400, 'invalid_id', '缺少要删除的网址。');

  return mutateWithRetry((list) => {
    const index = list.findIndex((item) => item && String(item.id) === targetId);
    if (index === -1) throw new ApiError(404, 'not_found', '这个网址已经不存在了，请刷新后再试。');
    const removed = list[index];
    const next = list.filter((item, i) => i !== index);
    return { links: next, item: removed, message: '删除网址：' + (removed.title || '未命名网址') };
  });
}

async function batchOperation(payload) {
  const action = typeof payload.action === 'string' ? payload.action.trim() : '';

  // 分类管理：重命名 / 合并 / 删除（删除时条目归入「未分类」）
  const categoryActions = ['rename_category', 'merge_category', 'delete_category'];
  if (categoryActions.includes(action)) {
    const from = normalizeCategory(payload.from);
    if (action !== 'delete_category' && typeof payload.to !== 'string') {
      throw new ApiError(400, 'invalid_category', '请填写目标分类名称。');
    }
    const to = action === 'delete_category' ? '未分类' : normalizeCategory(payload.to);
    if (from === '未分类') throw new ApiError(400, 'invalid_category', '「未分类」不能重命名、合并或删除。');
    if (action !== 'delete_category' && from === to) {
      throw new ApiError(400, 'invalid_category', '新分类名称不能与原分类相同。');
    }
    return mutateWithRetry((list) => {
      if (action === 'rename_category' && list.some((item) => item && item.category === to)) {
        throw new ApiError(409, 'duplicate_category', '目标分类已存在，请改用「合并到」。');
      }
      const matched = list.filter((item) => item && item.category === from);
      if (!matched.length) throw new ApiError(404, 'not_found', '这个分类下已经没有网址了，请刷新后再试。');
      const links = list.map((item) => (item && item.category === from ? { ...item, category: to } : item));
      const label = action === 'delete_category'
        ? '删除分类「' + from + '」，' + matched.length + ' 条网址移入「未分类」'
        : action === 'merge_category'
          ? '合并分类「' + from + '」到「' + to + '」，共 ' + matched.length + ' 条网址'
          : '重命名分类「' + from + '」为「' + to + '」，共 ' + matched.length + ' 条网址';
      return { links, message: label };
    });
  }

  const ids = Array.isArray(payload.ids)
    ? payload.ids.filter((value) => typeof value === 'string' && value.trim()).map((value) => value.trim())
    : [];
  const uniqueIds = Array.from(new Set(ids));
  if (action !== 'delete' && action !== 'favorite' && action !== 'unfavorite') {
    throw new ApiError(400, 'invalid_action', '不支持的批量操作。');
  }
  if (!uniqueIds.length) throw new ApiError(400, 'invalid_ids', '请先选择要操作的网址。');
  if (uniqueIds.length > MAX_LINKS) throw new ApiError(413, 'too_many_links', '一次操作数量太多。');

  const labels = { delete: '批量删除', favorite: '批量收藏', unfavorite: '批量取消收藏' };
  return mutateWithRetry((list) => {
    const idSet = new Set(uniqueIds);
    const matched = list.filter((item) => item && idSet.has(String(item.id)));
    if (!matched.length) throw new ApiError(404, 'not_found', '选中的网址已经不存在了，请刷新后再试。');

    let next;
    if (action === 'delete') {
      next = list.filter((item) => !(item && idSet.has(String(item.id))));
    } else {
      const favorite = action === 'favorite';
      next = list.map((item) => (item && idSet.has(String(item.id)) ? { ...item, favorite } : item));
    }
    return { links: next, message: labels[action] + ' ' + matched.length + ' 条网址' };
  });
}

/* ---------- Netlify handler ---------- */

exports.handler = async (event) => {
  const method = String((event && event.httpMethod) || 'GET').toUpperCase();
  const origin = getHeader(event, 'origin');
  const cors = corsHeaders(origin);

  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: cors, body: '' };
  }

  try {
    if (method !== 'GET') {
      if (origin && !isAllowedOrigin(origin)) {
        return respond(403, { error: 'forbidden_origin', message: '这个来源不被允许修改收藏。' }, cors);
      }
      if (isRateLimited(clientIp(event))) {
        return respond(429, { error: 'rate_limited', message: '操作太频繁了，请等一分钟再试。' }, cors);
      }
    }

    if (method === 'GET') {
      const { list } = await readLinks();
      return respond(200, { links: list }, cors);
    }

    if (method === 'POST') {
      const body = readBody(event);
      if (!body) throw new ApiError(400, 'invalid_body', '请求格式不正确。');
      if (isBatchPath(event)) {
        const result = await batchOperation(body);
        return respond(200, { links: result.links, message: result.message }, cors);
      }
      const result = await createLink(body);
      return respond(201, { links: result.links, item: result.item }, cors);
    }

    if (method === 'PUT') {
      const body = readBody(event);
      if (!body) throw new ApiError(400, 'invalid_body', '请求格式不正确。');
      const result = await updateLink(body);
      return respond(200, { links: result.links, item: result.item }, cors);
    }

    if (method === 'DELETE') {
      let id = (event.queryStringParameters && event.queryStringParameters.id) || '';
      if (!id) {
        const body = readBody(event);
        if (body && typeof body.id === 'string') id = body.id;
      }
      const result = await deleteLink(id);
      return respond(200, { links: result.links }, cors);
    }

    return respond(405, { error: 'method_not_allowed', message: '不支持这个操作。' }, { ...cors, Allow: 'GET, POST, PUT, DELETE, OPTIONS' });
  } catch (error) {
    if (error && error.isApiError) {
      return respond(error.status, { error: error.code, message: error.message }, cors);
    }
    console.error('[links-api] unexpected error:', error && error.message ? error.message : 'unknown');
    return respond(500, { error: 'server_error', message: '保存服务开小差了，请稍后再试。' }, cors);
  }
};
