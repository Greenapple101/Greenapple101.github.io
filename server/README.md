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
| POST | `/api/links/batch` | 批量：`{ "action": "delete"\|"favorite"\|"unfavorite", "ids": ["..."] }`，一次写库、一次提交 |
| GET | `/api/health` | 健康检查（不返回任何密钥） |

`netlify.toml` 把 `/api/*` 重写到 `/.netlify/functions/*`。写操作会直接提交到仓库的 `data/links.json`（GitHub Contents API），因此有版本记录，也能随时回滚。`data/links.json` 同时作为 GitHub Pages 上的静态备份：API 暂时不可用时首页仍能显示最近一次同步的内容。

`category` 为单个分类名称（最多 16 个字符，留空存为“未分类”）；`title` 仍可省略（自动用域名）。`needVpn` 是布尔字段，标记该网址是否需要开 VPN 才能访问，旧数据没有该字段时按 `false` 处理。`favorite` 是布尔字段，标记是否收藏，旧数据没有该字段时按 `false` 处理。

批量接口的 `action` 取值为 `delete`（删除）、`favorite`（收藏）、`unfavorite`（取消收藏）；`ids` 为网址 id 数组。服务端会去重、校验存在性，并把所有改动合并成一次 GitHub 提交；commit message 形如 `批量收藏 5 条网址`。它和单条写操作共用同一套来源校验、限流和冲突重试。

## 文件

```
server/
├── netlify.toml
├── package.json
├── public/index.html           站点根路径的提示页（不是网站首页）
└── netlify/functions/
    ├── links.js                网址增删改查 + 批量删除（收藏能力保留但前端未启用）
    └── health.js               健康检查
```

## 环境变量

在 Netlify 项目 → Site configuration → Environment variables 里配置：

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `GITHUB_TOKEN` | 是 | — | 只需这个仓库 Contents 读写权限的 GitHub 令牌；只在服务端使用，已设为 production secret |
| `ALLOWED_ORIGINS` | 否 | `https://greenapple101.github.io` | 允许跨域写的前端来源，多个用逗号分隔 |
| `GITHUB_OWNER` / `GITHUB_REPO` / `GITHUB_BRANCH` / `GITHUB_PATH` | 否 | `Greenapple101` / `Greenapple101.github.io` / `main` / `data/links.json` | 数据所在仓库与文件 |
| `MAX_LINKS` | 否 | `500` | 最多允许的网址数量 |
| `RATE_LIMIT_PER_MINUTE` | 否 | `30` | 每个 IP 每分钟写操作上限（单实例内存计数） |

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
