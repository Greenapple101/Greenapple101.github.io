'use strict';

/** Lightweight health check: never returns the token or any secret. */
exports.handler = async (event) => {
  const method = String((event && event.httpMethod) || 'GET').toUpperCase();
  const headers = (event && event.headers) || {};
  let origin = '';
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === 'origin') origin = headers[key] || '';
  }
  const allowed = origin === 'https://greenapple101.github.io' || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || '');
  const cors = { 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Accept' };
  if (origin && allowed) {
    cors['Access-Control-Allow-Origin'] = origin;
    cors['Vary'] = 'Origin';
  }
  if (method === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (method !== 'GET') return { statusCode: 405, headers: { ...cors, Allow: 'GET, OPTIONS' }, body: '' };
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors },
    body: JSON.stringify({
      ok: true,
      service: 'shicang-links-api',
      repository: (process.env.GITHUB_OWNER || 'Greenapple101') + '/' + (process.env.GITHUB_REPO || 'Greenapple101.github.io'),
      branch: process.env.GITHUB_BRANCH || 'main',
      file: process.env.GITHUB_PATH || 'data/links.json',
      configured: Boolean(process.env.GITHUB_TOKEN),
      maxLinks: Number(process.env.MAX_LINKS || 500),
      rateLimitPerMinute: Number(process.env.RATE_LIMIT_PER_MINUTE || 30)
    })
  };
};
