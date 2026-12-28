#!/usr/bin/env node
'use strict';

// 按 index.html 引用的本地 CSS/JS/图片内容生成统一版本号，写回 ?v=<hash>。
// 用法：
//   node scripts/version.js          更新 index.html 中的版本号
//   node scripts/version.js --check   只校验，不一致时退出码 1（适合发布前检查）

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.resolve(__dirname, '..');
const indexFile = path.join(root, 'index.html');
const html = fs.readFileSync(indexFile, 'utf8');
const checkOnly = process.argv.includes('--check');

// 找出 index.html 中所有本地 CSS/JS/图片引用
const assetPattern = /(?:href|src)="((?:assets\/[^"?]+\.(?:css|js|png|jpe?g|gif|webp|svg)))(?:\?v=([^"]*))?"/g;
const assets = [];
let match;
while ((match = assetPattern.exec(html)) !== null) {
  if (!assets.includes(match[1])) assets.push(match[1]);
}

if (!assets.length) {
  console.error('未在 index.html 中找到本地 CSS/JS 引用。');
  process.exit(1);
}

const hash = crypto.createHash('sha256');
for (const rel of assets) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) {
    console.error('缺少资源文件：' + rel);
    process.exit(1);
  }
  hash.update(rel + '\0');
  hash.update(fs.readFileSync(file));
  hash.update('\0');
}
const version = hash.digest('hex').slice(0, 8);

const mismatched = assets.filter((rel) => !html.includes(rel + '?v=' + version));

if (checkOnly) {
  if (mismatched.length) {
    console.error('版本号过期，请运行 node scripts/version.js。期望 ?v=' + version);
    mismatched.forEach((rel) => console.error('  - ' + rel));
    process.exit(1);
  }
  console.log('版本号校验通过：?v=' + version + '（' + assets.length + ' 个资源）');
  process.exit(0);
}

const next = html.replace(/(href|src)="(assets\/[^"?]+\.(?:css|js|png|jpe?g|gif|webp|svg))(?:\?v=[^"]*)?"/g,
  (_, attr, rel) => assets.includes(rel) ? `${attr}="${rel}?v=${version}"` : `${attr}="${rel}"`);

if (next === html) {
  console.log('版本号已是最新：?v=' + version);
} else {
  fs.writeFileSync(indexFile, next, 'utf8');
  console.log('已更新版本号：?v=' + version + '（' + assets.length + ' 个资源）');
}
