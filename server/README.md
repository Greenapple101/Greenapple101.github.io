# 网址收藏 · 小后端（Netlify Functions）

首页的**添加、编辑、删除、批量删除、分类筛选、搜索**都通过这个很小的 API 完成。它负责保管 GitHub 写入令牌，浏览器里**不出现任何令牌或登录**。后端仍保留收藏相关能力（`favorite` 字段与 batch 的 favorite/unfavorite action），但前端界面已移除收藏功能，数据字段保留以便日后恢复。

- 线上地址：<https://shicang-links.netlify.app>
- 健康检查：<https://shicang-links.netlify.app/api/health>
- Netlify 项目：`shicang-links`（团队 Greenapple101’s team）

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/links` | 读取全部网址 |
| POST | `/api/links` | 新增：`{ "url": "...", "title": "可选", "description": "可选", "category": "可选，默认 未分类", "needVpn": "可选，布尔" }` |
| PUT | `/api/links` | 编辑：`{ "id": "...", "url": "...", "title": "...", "description": "...", "category": "...", "needVpn": true }` |
| DELETE | `/api/links?id=...` | 删除（前端批量也已改用下面的批量接口） |
| POST | `/api/links/batch` | 批量：`{ "action": "delete"\|"favorite"\|"unfavorite", "ids": ["..."] }`；分类管理：`{ "action": "rename_category"\|"merge_category", "from", "to" }` 或 `{ "action": "delete_category", "from" }`（条目归入「未分类」），一次写库、一次提交；重命名撞到已有分类返回 409 提示改用合并；响应带 `message` |
| GET | `/api/images` | 读取全部图片元数据 |
| POST | `/api/images/sign` | 批量签发 R2 预签名上传链接：`{ "files": [{ "name", "type", "size", "hash" }], "group", "zone" }` → `{ "uploads": [{ "id", "key", "uploadUrl", "publicUrl", "hash", ... }] }`；`zone` 为 `inner`（小清新里）/ `outer`（外面），`hash` 为原图 SHA-256（可选） |
| POST | `/api/images/confirm` | 上传完成后批量写元数据：`{ "items": [{ "id", "key", "name", "type", "size", "group", "zone", "hash" }] }`，一次提交；后端按 hash（无 hash 时按文件名+大小）与已上传及本批次去重，超出上限的也跳过；返回 `{ images, message, skippedKeys }` |
| POST | `/api/images/cleanup` | 按元数据清理孤儿 R2 对象：`{ "items": [{ "id", "key" }] }`，只删元数据中不存在对应 id 的 key，返回 `{ cleaned }` |
| POST | `/api/images/backfill-hash` | 为历史无 `hash` 图片分批补算 SHA-256：`{ "batchSize": 20 }`（每批最多 20 张），返回 `{ updated, remaining, failed }` |
| POST | `/api/images/audit` | R2 对象 ↔ 元数据对账：`{ "clean": false, "limit": 30 }`；返回 `r2Count`、`metadataCount`、`orphanCount`、`orphans`、`missingCount`、`missing`、`cleaned`、`failed`；`clean: true` 时每批最多删 `limit` 个孤儿（上限 100） |
| PUT | `/api/images` | 编辑：`{ "id", "name": "可选", "group": "可选", "zone": "可选" }` |
| POST | `/api/images/batch` | 批量：`{ "action": "delete"\|"move", "ids": ["..."], "group": "move 时必填" }`；分组管理：`{ "action": "rename_group"\|"merge_group", "from", "to", "zone" }` 或 `{ "action": "delete_group", "from", "zone" }`（图片归入「默认」），`zone` 必填以保证双区隔离；重命名撞到已有名称会返回 409 提示改用合并；响应均带 `message` |
| DELETE | `/api/images?id=...` | 删除单张（先提交元数据，成功后再删 R2 对象） |
| GET | `/api/health` | 健康检查（不返回任何密钥） |

`netlify.toml` 把 `/api/*` 重写到 `/.netlify/functions/*`。写操作会直接提交到仓库的 `data/links.json`（GitHub Contents API），因此有版本记录，也能随时回滚。`data/links.json` 同时作为 GitHub Pages 上的静态备份：API 暂时不可用时首页仍能显示最近一次同步的内容。

`category` 为单个分类名称（最多 16 个字符，留空存为“未分类”）；`title` 仍可省略（自动用域名）。`needVpn` 是布尔字段，标记该网址是否需要开 VPN 才能访问，旧数据没有该字段时按 `false` 处理。`favorite` 是布尔字段，标记是否收藏，旧数据没有该字段时按 `false` 处理。

批量接口的 `action` 取值为 `delete`（删除）、`favorite`（收藏）、`unfavorite`（取消收藏）；`ids` 为网址 id 数组。服务端会去重、校验存在性，并把所有改动合并成一次 GitHub 提交；commit message 形如 `批量收藏 5 条网址`。它和单条写操作共用同一套来源校验、限流和冲突重试。

## 图片存储（Cloudflare R2）

图片功能的**图片本体存 Cloudflare R2**，**元数据存 GitHub `data/images.json`**（与网址同样由 Contents API 整文件提交，保留版本历史）。上传流程刻意设计成两步，以避开 Netlify Functions 的请求体大小限制、且不压缩原图：

1. 浏览器 `POST /api/images/sign` 提交待传文件的名称/类型/大小 → 后端用 **AWS SigV4** 为每张图签一个 15 分钟有效的 R2 预签名 PUT 链接。
2. 浏览器拿链接**直传 R2 原图**（不经过 Netlify、不压缩），进度由前端显示。
3. 全部成功后 `POST /api/images/confirm` 一次性把元数据写回 GitHub（一次提交）。
4. 删除时后端先删 R2 对象、再删元数据；批量删除/移动同样合并成一次提交。

R2 凭证**只在 Netlify 服务端环境变量**里，`sign` 接口只返回预签名 URL，绝不返回 Access Key / Secret。图片公开访问走 R2 的 `r2.dev` 公共域名（或日后绑定的自定义域名），前端不持有任何写凭证。

**前置条件**：R2 bucket 需要允许浏览器跨域直传（CORS）。在 Cloudflare R2 → 该 bucket → Settings → CORS 添加一条规则：

```json
[
  {
    "AllowedOrigins": ["https://greenapple101.github.io", "http://localhost:8080"],
    "AllowedMethods": ["PUT", "GET"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": [],
    "MaxAgeSeconds": 3600
  }
]
```

未配置 CORS 时，浏览器直传会被拦（表现为上传失败但签名无误）。

## 文件

```
server/
├── netlify.toml
├── package.json
├── public/index.html           站点根路径的提示页（不是网站首页）
└── netlify/functions/
    ├── links.js                网址增删改查 + 批量删除（收藏能力保留但前端未启用）
    ├── images.js               图片元数据 CRUD + R2 预签名上传/删除 + SigV4 签名
    └── health.js               健康检查
```

## 环境变量

在 Netlify 项目 → Site configuration → Environment variables 里配置：

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `GITHUB_TOKEN` | 是 | — | 只需这个仓库 Contents 读写权限的 GitHub 令牌；只在服务端使用，已设为 production secret |
| `ALLOWED_ORIGINS` | 否 | `https://greenapple101.github.io` | 允许跨域写的前端来源，多个用逗号分隔 |
| `GITHUB_OWNER` / `GITHUB_REPO` / `GITHUB_BRANCH` / `GITHUB_PATH` | 否 | `Greenapple101` / `Greenapple101.github.io` / `main` / `data/links.json` | 数据所在仓库与文件 |
| `GITHUB_IMAGES_PATH` | 否 | `data/images.json` | 图片元数据文件路径 |
| `MAX_LINKS` | 否 | `500` | 最多允许的网址数量 |
| `MAX_IMAGES` | 否 | `500` | 最多允许的图片数量（当前已设为 `5000`） |
| `MAX_IMAGE_SIZE` | 否 | `104857600` | 单张图片字节上限（默认 100 MB） |
| `RATE_LIMIT_PER_MINUTE` | 否 | `30` | 每个 IP 每分钟写操作上限（单实例内存计数） |
| `R2_ACCESS_KEY_ID` | 图片必填 | — | R2 API 令牌的 Access Key ID（**secret**，只在服务端） |
| `R2_SECRET_ACCESS_KEY` | 图片必填 | — | R2 API 令牌的 Secret Access Key（**secret**，只在服务端） |
| `R2_ENDPOINT` | 图片必填 | — | R2 S3 端点，**不含 bucket 路径**，如 `https://<accountid>.r2.cloudflarestorage.com` |
| `R2_BUCKET` | 否 | `image` | bucket 名称 |
| `R2_PUBLIC_BASE` | 图片必填 | — | 图片公开访问前缀，如 `https://pub-xxxx.r2.dev` |
| `R2_REGION` | 否 | `auto` | R2 签名区域，保持 `auto` |
| `R2_SIGN_EXPIRES` | 否 | `900` | 预签名链接有效秒数（默认 15 分钟） |

> 安全提示：R2 的 Access Key / Secret 一旦在聊天、截图或代码里出现，就应视为已泄露。正确做法是在 Cloudflare 重新生成 API 令牌，把新值通过 Netlify 后台（Site configuration → Environment variables）以 secret 形式配置，不要把明文写进任何文件、聊天或命令行历史。`health` 接口只返回 `images.configured` 布尔值，不会返回任何密钥。

命令行设置示例（已配置好，一般不用再动）：

```powershell
cd "E:\网址收藏\server"
netlify env:set GITHUB_TOKEN <你的令牌> --secret --context production --force
netlify deploy --prod
```

## 重要说明

- **公开增删改**：按需求，首页不需要登录即可添加/编辑/删除/收藏/批量操作。任何知道站点地址的人都可以修改列表；请把它当作“公开共享的收藏夹”，不要当作受保护后台。API 有来源校验、字段长度、最多 500 条、每 IP 每分钟 30 次写操作等基础限制，但不能阻止恶意访客删除内容（Git 历史可回滚）。如果以后想限制，可以加访问口令。
- **登录保护**：新建 Netlify 站点默认开启 Team login protection（`sso_login: true`），会让 API 返回 401 Login Redirect。本项目已通过 Netlify API 将其关闭；如果以后重建站点，需要在 Netlify 后台关闭访问保护，或执行 `PATCH /api/v1/sites/{siteId}` 传入 `{"sso_login":false,"sso_login_context":"all"}`。
- **令牌安全**：`GITHUB_TOKEN` 只存在于 Netlify 的服务端环境变量中；API 不会返回令牌，日志也不会记录请求头。
- 若更换或撤销 GitHub 令牌：在 Netlify 更新 `GITHUB_TOKEN` 后重新部署即可；前端不需要改。
