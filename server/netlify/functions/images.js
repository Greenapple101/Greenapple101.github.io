'use strict';

/**
 * 图片收藏 API (Netlify Function, reachable at /api/images via netlify.toml)
 *
 * GET    /api/images                读取全部图片元数据
 * POST   /api/images/sign           批量签发 R2 预签名上传链接 { files, group, zone }
 * POST   /api/images/confirm        上传完成后批量写入元数据并去重 { items }（一次 commit）
 * POST   /api/images/cleanup        按元数据清理未入库的孤儿 R2 对象 { items:[{id,key}] }
 * POST   /api/images/backfill-hash  为历史图片分批补算 SHA-256 指纹 { batchSize }
 * POST   /api/images/audit          R2 对象与元数据对账，可分批清理孤儿 { clean?, limit? }
 * PUT    /api/images                编辑 { id, name?, group?, zone? }
 * POST   /api/images/batch          批量 { action: delete|move|rename_group|merge_group|delete_group, ... }
 * DELETE /api/images?id=...         删除单张（先提交元数据，再删 R2 对象）
 *
 * 设计：图片本体存 Cloudflare R2（S3 协议），元数据存 GitHub data/images.json。
 * 浏览器拿预签名 URL 直传 R2，原图不压缩、不经过 Netlify（避开函数 body 限制）。
 * zone 区分「外面 outer / 小清新里 inner」，hash 用于内容去重（旧图回退 name+size）。
 * 所有凭证只在服务端环境变量；R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_ENDPOINT /
 * R2_PUBLIC_BASE 绝不下发浏览器、不写日志、不进仓库。
 */

const crypto = require('crypto');

const OWNER = process.env.GITHUB_OWNER || 'Greenapple101';
const REPO = process.env.GITHUB_REPO || 'Greenapple101.github.io';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const FILE_PATH = process.env.GITHUB_IMAGES_PATH || 'data/images.json';
const TOKEN = process.env.GITHUB_TOKEN || '';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://greenapple101.github.io')
  .split(',').map((value) => value.trim()).filter(Boolean);
const MAX_IMAGES = Number(process.env.MAX_IMAGES || 500);
const MAX_FILE_SIZE = Number(process.env.MAX_IMAGE_SIZE || 104857600); // 100 MB
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = Number(process.env.RATE_LIMIT_PER_MINUTE || 30);
const ASIA_SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const GITHUB_API = 'https://api.github.com';
const rateBuckets = new Map();

const R2_ACCOUNT = process.env.R2_ACCESS_KEY_ID || '';
const R2_SECRET = process.env.R2_SECRET_ACCESS_KEY || '';
const R2_ENDPOINT = (process.env.R2_ENDPOINT || '').replace(/\/+$/, '');
const R2_BUCKET = process.env.R2_BUCKET || 'image';
const R2_PUBLIC_BASE = (process.env.R2_PUBLIC_BASE || '').replace(/\/+$/, '');
const R2_REGION = process.env.R2_REGION || 'auto';
const SIGN_EXPIRES = Number(process.env.R2_SIGN_EXPIRES || 900); // 15 min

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

function isPath(event, suffix) {
  const path = String((event && event.path) || '');
  return new RegExp('/' + suffix + '/?$').test(path);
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

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function normalizeGroup(value) {
  return cleanText(value, 16) || '默认';
}

// SHA-256 内容哈希（64 位十六进制）。旧图片没有该字段，去重时回退到 name+size。
function normalizeHash(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value.trim())
    ? value.trim().toLowerCase()
    : '';
}

// 判断两条图片记录是否为同一张：双方都有哈希时用哈希（最可靠）；
// 否则回退到「文件名 + 大小」，以兼容没有哈希的旧图片。
function isSameImage(a, b) {
  if (a.hash && b.hash) return a.hash === b.hash;
  return a.name === b.name && a.size === b.size;
}

// 图片所在区域：inner =「绿色健康小清新」隐藏区，outer = 外面。
// 旧数据没有 zone 字段，统一按 inner 处理（这些是用户想隐藏的图）。
function normalizeZone(value) {
  return value === 'outer' ? 'outer' : 'inner';
}

function normalizeName(value) {
  return cleanText(value, 120) || 'image';
}

function safeFilePart(value) {
  return String(value || '').replace(/[\\/\x00-\x1f]/g, '_').trim().slice(0, 80) || 'image';
}

function isImageType(value) {
  return typeof value === 'string' && /^image\//i.test(value.trim()) && value.trim().length <= 64;
}

function todayStamp() {
  return new Date(Date.now() + ASIA_SHANGHAI_OFFSET_MS).toISOString().slice(0, 7).replace('-', '');
}

function todayISO() {
  return new Date(Date.now() + ASIA_SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

function makeId() {
  return 'img-' + Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex');
}

/* ---------- AWS SigV4 (R2 S3 compatible) ---------- */

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function encodeRfc3986(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function objectPath(key) {
  return '/' + R2_BUCKET + '/' + String(key).split('/').map(encodeRfc3986).join('/');
}

function signingKey(secret, dateStamp) {
  const kDate = hmac('AWS4' + secret, dateStamp);
  const kRegion = hmac(kDate, R2_REGION);
  const kService = hmac(kRegion, 's3');
  return hmac(kService, 'aws4_request');
}

function amzNow() {
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate, dateStamp: amzDate.slice(0, 8) };
}

function assertR2Configured() {
  if (!R2_ACCOUNT || !R2_SECRET || !R2_ENDPOINT || !R2_PUBLIC_BASE) {
    throw new ApiError(500, 'r2_not_configured', '图片存储服务还没配置好，请稍后再试。');
  }
}

function presignPut(key) {
  assertR2Configured();
  const host = new URL(R2_ENDPOINT).host;
  const path = objectPath(key);
  const { amzDate, dateStamp } = amzNow();
  const scope = dateStamp + '/' + R2_REGION + '/s3/aws4_request';
  const query = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': R2_ACCOUNT + '/' + scope,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(SIGN_EXPIRES),
    'X-Amz-SignedHeaders': 'host'
  };
  const canonicalQuery = Object.keys(query).sort()
    .map((k) => encodeRfc3986(k) + '=' + encodeRfc3986(query[k])).join('&');
  const canonicalHeaders = 'host:' + host + '\n';
  const canonicalRequest = ['PUT', path, canonicalQuery, canonicalHeaders, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const signature = crypto.createHmac('sha256', signingKey(R2_SECRET, dateStamp)).update(stringToSign).digest('hex');
  return 'https://' + host + path + '?' + canonicalQuery + '&X-Amz-Signature=' + signature;
}

function publicUrlOf(key) {
  return R2_PUBLIC_BASE + '/' + String(key).split('/').map(encodeRfc3986).join('/');
}

async function r2Delete(key) {
  assertR2Configured();
  const host = new URL(R2_ENDPOINT).host;
  const path = objectPath(key);
  const { amzDate, dateStamp } = amzNow();
  const scope = dateStamp + '/' + R2_REGION + '/s3/aws4_request';
  const payloadHash = sha256Hex('');
  const canonicalHeaders = 'host:' + host + '\n' +
    'x-amz-content-sha256:' + payloadHash + '\n' +
    'x-amz-date:' + amzDate + '\n';
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = ['DELETE', path, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const signature = crypto.createHmac('sha256', signingKey(R2_SECRET, dateStamp)).update(stringToSign).digest('hex');
  const authorization = 'AWS4-HMAC-SHA256 Credential=' + R2_ACCOUNT + '/' + scope +
    ', SignedHeaders=' + signedHeaders + ', Signature=' + signature;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch('https://' + host + path, {
      method: 'DELETE',
      headers: {
        Host: host,
        'X-Amz-Content-Sha256': payloadHash,
        'X-Amz-Date': amzDate,
        Authorization: authorization
      },
      signal: controller.signal
    });
    if (!response.ok && response.status !== 404) {
      throw new Error('R2 delete status ' + response.status);
    }
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new ApiError(502, 'r2_timeout', '删除图片时连接存储服务超时，请重试。');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// 列出 R2 中 images/ 前缀下的对象 key（S3 ListObjectsV2，SigV4 签名）
async function r2ListObjects(maxPages = 5) {
  assertR2Configured();
  const host = new URL(R2_ENDPOINT).host;
  const path = '/' + R2_BUCKET + '/';
  const payloadHash = sha256Hex('');
  const allKeys = [];
  let continuation = '';
  let truncated = false;

  for (let page = 0; page < maxPages; page += 1) {
    const query = {
      'list-type': '2',
      'max-keys': '1000',
      prefix: 'images/'
    };
    if (continuation) query['continuation-token'] = continuation;
    const canonicalQuery = Object.keys(query).sort()
      .map((k) => encodeRfc3986(k) + '=' + encodeRfc3986(query[k])).join('&');
    const { amzDate, dateStamp } = amzNow();
    const scope = dateStamp + '/' + R2_REGION + '/s3/aws4_request';
    const canonicalHeaders = 'host:' + host + '\n' +
      'x-amz-content-sha256:' + payloadHash + '\n' +
      'x-amz-date:' + amzDate + '\n';
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
    const canonicalRequest = ['GET', path, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
    const signature = crypto.createHmac('sha256', signingKey(R2_SECRET, dateStamp)).update(stringToSign).digest('hex');
    const authorization = 'AWS4-HMAC-SHA256 Credential=' + R2_ACCOUNT + '/' + scope +
      ', SignedHeaders=' + signedHeaders + ', Signature=' + signature;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    let response;
    try {
      response = await fetch('https://' + host + path + '?' + canonicalQuery, {
        method: 'GET',
        headers: {
          Host: host,
          'X-Amz-Content-Sha256': payloadHash,
          'X-Amz-Date': amzDate,
          Authorization: authorization
        },
        signal: controller.signal
      });
      if (!response.ok) throw new Error('R2 list status ' + response.status);
      const xml = await response.text();
      const keys = Array.from(xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g))
        .map((m) => m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
      allKeys.push(...keys);
      truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
      const match = xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/);
      continuation = match ? match[1] : '';
      if (!truncated || !continuation) break;
    } catch (error) {
      if (error && error.name === 'AbortError') {
        throw new ApiError(502, 'r2_timeout', '列出图片存储对象时超时，请重试。');
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  return { keys: allKeys, truncated: truncated && !!continuation };
}

// 对账：R2 对象 ↔ data/images.json 元数据；可按需分批清理孤儿对象
async function auditR2(payload) {
  const clean = payload && payload.clean === true;
  const limit = Math.min(Math.max(Number(payload && payload.limit) || 30, 1), 100);
  const { list } = await readImages();
  const savedKeys = new Set(list.filter((item) => item && item.key).map((item) => String(item.key)));
  const { keys, truncated } = await r2ListObjects();
  const r2Keys = new Set(keys);
  const orphans = keys.filter((key) => key.startsWith('images/') && !savedKeys.has(key));
  const missing = truncated ? [] : Array.from(savedKeys).filter((key) => !r2Keys.has(key));

  let cleaned = 0;
  let failed = 0;
  const cleanedKeys = [];
  if (clean && orphans.length) {
    const batch = orphans.slice(0, limit);
    await Promise.all(batch.map(async (key) => {
      try {
        await r2Delete(key);
        cleaned += 1;
        cleanedKeys.push(key);
      } catch (error) {
        failed += 1;
        console.error('[images-api] audit cleanup failed for', key, error && error.message ? error.message : 'unknown');
      }
    }));
  }
  return {
    r2Count: keys.length,
    metadataCount: savedKeys.size,
    orphanCount: orphans.length,
    orphans: orphans.slice(0, 50),
    missingCount: missing.length,
    missing: missing.slice(0, 50),
    truncated,
    cleaned,
    failed,
    cleanedKeys
  };
}

/* ---------- GitHub contents API (metadata) ---------- */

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
        'User-Agent': 'shicang-images-api',
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
  } catch (error) {
    console.error('[images-api] GitHub request failed:', error && error.name ? error.name : 'network');
    throw new ApiError(502, 'upstream_unreachable', '保存服务暂时连不上数据仓库，请稍后再试。');
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (error) { data = null; }

  if (!response.ok) {
    if (response.status === 404 && method === 'GET') return null; // file not created yet
    if (response.status === 409) {
      const conflict = new Error('GitHub contents conflict');
      conflict.status = 409;
      throw conflict;
    }
    console.error('[images-api] GitHub request rejected:', response.status, data && data.message ? data.message : '');
    throw new ApiError(502, 'upstream_error', '保存服务暂时不可用，请稍后再试。');
  }
  return data;
}

async function readImages() {
  const file = await githubRequest('GET', CONTENTS_PATH + '?ref=' + encodeURIComponent(BRANCH) + '&t=' + Date.now());
  if (file === null) return { list: [], sha: null };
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

async function writeImages(list, sha, message) {
  const content = Buffer.from(JSON.stringify(list, null, 2) + '\n', 'utf8').toString('base64');
  const body = { message, content, branch: BRANCH };
  if (sha) body.sha = sha;
  try {
    await githubRequest('PUT', CONTENTS_PATH, body);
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
    const { list, sha } = await readImages();
    const result = await mutator(list); // may throw ApiError
    try {
      await writeImages(result.images, sha, result.message);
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

async function signUpload(payload) {
  assertR2Configured();
  const files = Array.isArray(payload.files) ? payload.files : [];
  const group = normalizeGroup(payload.group);
  const zone = normalizeZone(payload.zone);
  if (!files.length) throw new ApiError(400, 'invalid_files', '请先选择要上传的图片。');
  if (files.length > MAX_IMAGES) throw new ApiError(413, 'too_many_images', '一次上传数量太多。');

  const uploads = files.map((file) => {
    if (!file || typeof file !== 'object') throw new ApiError(400, 'invalid_files', '文件信息不正确。');
    const type = typeof file.type === 'string' ? file.type.trim() : '';
    const size = Number(file.size);
    if (!isImageType(type)) throw new ApiError(400, 'invalid_type', '只能上传图片文件。');
    if (!Number.isFinite(size) || size <= 0 || size > MAX_FILE_SIZE) {
      throw new ApiError(413, 'too_large', '单张图片不能超过 100 MB。');
    }
    const id = makeId();
    const name = normalizeName(file.name);
    const key = 'images/' + todayStamp() + '/' + id + '-' + safeFilePart(name);
    return {
      id,
      name,
      key,
      type,
      size,
      group,
      zone,
      hash: normalizeHash(file.hash),
      uploadUrl: presignPut(key),
      publicUrl: publicUrlOf(key)
    };
  });
  return { uploads };
}

async function confirmUpload(payload) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) throw new ApiError(400, 'invalid_items', '没有需要保存的图片。');
  if (items.length > MAX_IMAGES) throw new ApiError(413, 'too_many_images', '一次保存数量太多。');

  const incoming = items.map((item) => {
    if (!item || typeof item !== 'object') throw new ApiError(400, 'invalid_items', '图片信息不正确。');
    const id = cleanText(item.id, 120);
    const key = cleanText(item.key, 600);
    if (!id || !id.startsWith('img-') || !key || !key.startsWith('images/')) {
      throw new ApiError(400, 'invalid_items', '图片信息不正确，请重新上传。');
    }
    const type = isImageType(item.type) ? item.type.trim() : 'image/jpeg';
    const size = Number(item.size);
    return {
      id,
      name: normalizeName(item.name),
      key,
      url: publicUrlOf(key),
      type,
      size: Number.isFinite(size) && size > 0 ? size : 0,
      group: normalizeGroup(item.group),
      zone: normalizeZone(item.zone),
      hash: normalizeHash(item.hash),
      date: todayISO()
    };
  });

  if (new Set(incoming.map((item) => item.id)).size !== incoming.length) {
    throw new ApiError(400, 'invalid_items', '图片信息重复，请重新上传。');
  }

  return mutateWithRetry((list) => {
    const existing = new Set(list.filter((item) => item && item.id).map((item) => String(item.id)));
    // 去重：与已上传图片内容相同的跳过；同一批上传内部相同的也只留一张。
    // 超出上限的也跳过，返回 skippedKeys 供前端清理 R2 孤儿对象，避免已上传文件悬空。
    const seen = [];
    let skipped = 0;
    let overflow = 0;
    const fresh = [];
    const skippedKeys = [];
    incoming.forEach((item) => {
      if (existing.has(item.id)) return; // 同一 id 已存在（重试场景）
      if (list.some((old) => isSameImage(item, old)) || seen.some((prev) => isSameImage(item, prev))) {
        skipped += 1;
        skippedKeys.push(item.key);
        return;
      }
      if (list.length + fresh.length >= MAX_IMAGES) {
        overflow += 1;
        skippedKeys.push(item.key);
        return;
      }
      seen.push(item);
      fresh.push(item);
    });
    if (!fresh.length) {
      const reason = overflow ? '图片数量已达上限，跳过 ' + overflow + ' 张' : '';
      const dup = skipped ? '有 ' + skipped + ' 张重复图片，已跳过' : '';
      return { images: list, message: [reason, dup].filter(Boolean).join('；') || '没有需要保存的图片', skippedKeys };
    }
    const images = fresh.concat(list);
    const parts = ['上传图片 ' + fresh.length + ' 张'];
    if (skipped) parts.push('跳过重复 ' + skipped + ' 张');
    if (overflow) parts.push('超出上限 ' + overflow + ' 张');
    return { images, message: parts.join('，'), skippedKeys };
  });
}

// 清理孤儿 R2 对象：只删除元数据中不存在对应 id 的 key。
// 前端上传后无论成功、去重跳过还是 confirm 失败都可调用，避免误删已入库的图片。
async function cleanupOrphanObjects(payload) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) return { cleaned: 0 };
  if (items.length > MAX_IMAGES) throw new ApiError(413, 'too_many_items', '一次清理数量太多。');
  const { list } = await readImages();
  const savedIds = new Set(list.filter((item) => item && item.id).map((item) => String(item.id)));
  const targets = [];
  const seenKeys = new Set();
  items.forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const id = cleanText(item.id, 120);
    const key = cleanText(item.key, 600);
    if (!id || savedIds.has(id) || !key || !key.startsWith('images/') || key.includes('..')) return;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    targets.push(key);
  });
  let cleaned = 0;
  await Promise.all(targets.map(async (key) => {
    try {
      await r2Delete(key);
      cleaned += 1;
    } catch (error) {
      console.error('[images-api] orphan cleanup failed for', key, error && error.message ? error.message : 'unknown');
    }
  }));
  return { cleaned };
}

async function updateImage(payload) {
  const id = typeof payload.id === 'string' ? payload.id.trim() : '';
  if (!id) throw new ApiError(400, 'invalid_id', '缺少要编辑的图片。');
  const hasName = Object.prototype.hasOwnProperty.call(payload, 'name');
  const hasGroup = Object.prototype.hasOwnProperty.call(payload, 'group');
  const hasZone = Object.prototype.hasOwnProperty.call(payload, 'zone');
  if (!hasName && !hasGroup && !hasZone) throw new ApiError(400, 'invalid_body', '没有需要修改的内容。');

  return mutateWithRetry((list) => {
    const index = list.findIndex((item) => item && String(item.id) === id);
    if (index === -1) throw new ApiError(404, 'not_found', '这张图片已经不存在了，请刷新后再试。');
    const updated = { ...list[index] };
    if (hasName) updated.name = normalizeName(payload.name);
    if (hasGroup) updated.group = normalizeGroup(payload.group);
    if (hasZone) updated.zone = normalizeZone(payload.zone);
    const next = list.slice();
    next[index] = updated;
    return { images: next, message: '编辑图片：' + updated.name };
  });
}

async function deleteImages(ids) {
  const uniqueIds = Array.from(new Set(ids));
  if (!uniqueIds.length) throw new ApiError(400, 'invalid_ids', '请先选择要删除的图片。');
  if (uniqueIds.length > MAX_IMAGES) throw new ApiError(413, 'too_many_images', '一次操作数量太多。');

  const idSet = new Set(uniqueIds);
  // 先提交元数据，成功后再删 R2 对象：即使并发冲突，也不会出现元数据还在、图片已失效的死链。
  const result = await mutateWithRetry((list) => {
    const matched = list.filter((item) => item && idSet.has(String(item.id)));
    if (!matched.length) throw new ApiError(404, 'not_found', '选中的图片已经不存在了，请刷新后再试。');
    const images = list.filter((item) => !(item && idSet.has(String(item.id))));
    return {
      images,
      message: '删除图片 ' + matched.length + ' 张',
      keys: matched.map((item) => item.key).filter(Boolean)
    };
  });

  await Promise.all(result.keys.map(async (key) => {
    try {
      await r2Delete(key);
    } catch (error) {
      console.error('[images-api] r2 delete failed for', key, error && error.message ? error.message : 'unknown');
    }
  }));
  return result;
}

async function moveImages(ids, group) {
  const uniqueIds = Array.from(new Set(ids));
  const targetGroup = normalizeGroup(group);
  if (!uniqueIds.length) throw new ApiError(400, 'invalid_ids', '请先选择要移动的图片。');

  const idSet = new Set(uniqueIds);
  return mutateWithRetry((list) => {
    const matched = list.filter((item) => item && idSet.has(String(item.id)));
    if (!matched.length) throw new ApiError(404, 'not_found', '选中的图片已经不存在了，请刷新后再试。');
    const images = list.map((item) => (item && idSet.has(String(item.id)) ? { ...item, group: targetGroup } : item));
    return { images, message: '移动 ' + matched.length + ' 张到：' + targetGroup };
  });
}

// 分组管理：重命名 / 合并 / 删除（删除时归入「默认」）。仅作用于指定区域，保持双区隔离。
async function groupOperation(payload) {
  const action = typeof payload.action === 'string' ? payload.action.trim() : '';
  const zone = normalizeZone(payload.zone);
  const from = normalizeGroup(payload.from);
  if (action !== 'delete_group' && typeof payload.to !== 'string') {
    throw new ApiError(400, 'invalid_group', '请填写目标分组名称。');
  }
  const to = action === 'delete_group' ? '默认' : normalizeGroup(payload.to);
  if (from === '默认') throw new ApiError(400, 'invalid_group', '「默认」分组不能重命名、合并或删除。');
  if (action !== 'delete_group' && from === to) {
    throw new ApiError(400, 'invalid_group', '新分组名称不能与原分组相同。');
  }

  return mutateWithRetry((list) => {
    if (action === 'rename_group' && list.some((item) =>
      item && (item.zone || 'inner') === zone && item.group === to)) {
      throw new ApiError(409, 'duplicate_group', '目标分组已存在，请改用「合并到」。');
    }
    const matched = list.filter((item) => item && (item.zone || 'inner') === zone && item.group === from);
    if (!matched.length) throw new ApiError(404, 'not_found', '这个分组下已经没有图片了，请刷新后再试。');
    const images = list.map((item) =>
      (item && (item.zone || 'inner') === zone && item.group === from ? { ...item, group: to } : item)
    );
    const zoneName = zone === 'inner' ? '小清新里' : '外面';
    const label = action === 'delete_group'
      ? '删除「' + zoneName + '」分组「' + from + '」，' + matched.length + ' 张图片移入「默认」'
      : action === 'merge_group'
        ? '合并「' + zoneName + '」分组「' + from + '」到「' + to + '」，共 ' + matched.length + ' 张'
        : '重命名「' + zoneName + '」分组「' + from + '」为「' + to + '」，共 ' + matched.length + ' 张';
    return { images, message: label };
  });
}

// 为历史图片补算 SHA-256 指纹：每批最多 20 张，失败跳过，供维护脚本循环调用。
async function backfillHashes(batchSize = 20) {
  const size = Math.min(Math.max(Number(batchSize) || 20, 1), 20);
  const { list } = await readImages();
  const pending = list.filter((item) => item && item.url && !normalizeHash(item.hash));
  if (!pending.length) return { updated: 0, remaining: 0, failed: 0 };
  const batch = pending.slice(0, size);
  const resolved = await Promise.all(batch.map(async (item) => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      let response;
      try {
        response = await fetch(item.url, { signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
      if (!response.ok) return null;
      const buffer = Buffer.from(await response.arrayBuffer());
      return { id: item.id, hash: crypto.createHash('sha256').update(buffer).digest('hex') };
    } catch (error) {
      console.error('[images-api] hash backfill failed for', item.id, error && error.message ? error.message : 'unknown');
      return null;
    }
  }));
  const byId = new Map();
  resolved.forEach((entry) => { if (entry) byId.set(entry.id, entry.hash); });
  if (!byId.size) return { updated: 0, remaining: pending.length - batch.length, failed: batch.length };
  await mutateWithRetry((current) => ({
    images: current.map((item) => (item && byId.has(item.id) ? { ...item, hash: byId.get(item.id) } : item)),
    message: '补算图片指纹 ' + byId.size + ' 张'
  }));
  return { updated: byId.size, remaining: pending.length - batch.length, failed: batch.length - byId.size };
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
        return respond(403, { error: 'forbidden_origin', message: '这个来源不被允许修改图片。' }, cors);
      }
      if (isRateLimited(clientIp(event))) {
        return respond(429, { error: 'rate_limited', message: '操作太频繁了，请等一分钟再试。' }, cors);
      }
    }

    if (method === 'GET') {
      const { list } = await readImages();
      return respond(200, { images: list }, cors);
    }

    if (method === 'POST') {
      const body = readBody(event);
      if (!body) throw new ApiError(400, 'invalid_body', '请求格式不正确。');
      if (isPath(event, 'sign')) {
        const result = await signUpload(body);
        return respond(200, result, cors);
      }
      if (isPath(event, 'confirm')) {
        const result = await confirmUpload(body);
        return respond(201, { images: result.images, message: result.message, skippedKeys: result.skippedKeys }, cors);
      }
      if (isPath(event, 'cleanup')) {
        const result = await cleanupOrphanObjects(body);
        return respond(200, result, cors);
      }
      if (isPath(event, 'backfill-hash')) {
        const result = await backfillHashes(body && body.batchSize);
        return respond(200, result, cors);
      }
      if (isPath(event, 'audit')) {
        const result = await auditR2(body || {});
        return respond(200, result, cors);
      }
      if (isPath(event, 'batch')) {
        const action = typeof body.action === 'string' ? body.action.trim() : '';
        const ids = Array.isArray(body.ids)
          ? body.ids.filter((value) => typeof value === 'string' && value.trim()).map((value) => value.trim())
          : [];
        if (action === 'delete') {
          const result = await deleteImages(ids);
          return respond(200, { images: result.images, message: result.message }, cors);
        }
        if (action === 'move') {
          const result = await moveImages(ids, body.group);
          return respond(200, { images: result.images, message: result.message }, cors);
        }
        if (action === 'rename_group' || action === 'merge_group' || action === 'delete_group') {
          const result = await groupOperation(body);
          return respond(200, { images: result.images, message: result.message }, cors);
        }
        throw new ApiError(400, 'invalid_action', '不支持的批量操作。');
      }
      throw new ApiError(404, 'not_found', '接口不存在。');
    }

    if (method === 'PUT') {
      const body = readBody(event);
      if (!body) throw new ApiError(400, 'invalid_body', '请求格式不正确。');
      const result = await updateImage(body);
      return respond(200, { images: result.images }, cors);
    }

    if (method === 'DELETE') {
      let id = (event.queryStringParameters && event.queryStringParameters.id) || '';
      if (!id) {
        const body = readBody(event);
        if (body && typeof body.id === 'string') id = body.id;
      }
      const result = await deleteImages([id]);
      return respond(200, { images: result.images }, cors);
    }

    return respond(405, { error: 'method_not_allowed', message: '不支持这个操作。' }, { ...cors, Allow: 'GET, POST, PUT, DELETE, OPTIONS' });
  } catch (error) {
    if (error && error.isApiError) {
      return respond(error.status, { error: error.code, message: error.message }, cors);
    }
    console.error('[images-api] unexpected error:', error && error.message ? error.message : 'unknown');
    return respond(500, { error: 'server_error', message: '保存服务开小差了，请稍后再试。' }, cors);
  }
};
