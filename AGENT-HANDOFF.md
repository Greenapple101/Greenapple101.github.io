# 网址收藏站 · Agent 接手交接文档

> 更新时间：2026-12-21 09:35（Asia/Shanghai）
> 用途：交给另一个 Agent，让它不用重新摸索就能接手修改这个网站。
> 适用范围：当前这个项目（线上 <https://greenapple101.github.io/>）。本文不含任何密钥；不要向任何人索要或泄露令牌。

---

## 0. 可直接复制给接手 Agent 的开场白

```text
你接手一个已经在线上运行的“网址收藏”小站。请先完整阅读项目根目录的 AGENT-HANDOFF.md，再开始改。

项目现状（2026-12-21）：
- 线上首页：https://greenapple101.github.io/
- 后端 API：https://shicang-links.netlify.app/api
- GitHub 仓库：https://github.com/Greenapple101/Greenapple101.github.io （main 分支）
- 本地项目（当前 Windows 机器）：E:\网址收藏
- 前端是纯 HTML/CSS/JS（无构建步骤），后端是 server/netlify/functions 下的 Netlify Functions
- 页面目前不显示站名，浏览器标题为空，保留这个设定除非我明确要求改
- 线上数据目前 25 条网址、7 个分类：系统6 / 玩3 / VPN3 / AI5 / 学习1 / 工具6 / 搜索1

硬性规则：
1. 不要输出、写入代码或提交任何 token / 密钥；GITHUB_TOKEN 只在 Netlify 服务端环境变量里，不要尝试读取或打印。
2. 先 `git status`、`git pull --rebase` 并检查线上健康；任何网页上的增删改都会直接提交到 main，本地可能落后，绝不能覆盖我已有的 25 条数据。
3. 改前端/数据：commit 并 push 到 main，GitHub Pages 会自动重建；改后端：还要在 server 目录执行 `npx netlify-cli deploy --prod`（缺权限就先停下来要我授权，不要假装已上线）。
4. 改完必须做线上验收（桌面 + 手机）；测试用的临时网址/分类必须删掉，并与验收前的数据逐条比对。
5. 如果要新增字段或改变数据结构，先保证旧数据仍能正常显示，并同步更新 README.md / server/README.md。

本次我想让你改的内容：
<在这里写你的新需求>

交付时请告诉我：改了哪些文件、commit、是否部署了后端、你发现了什么坑、线上验证结果、还有哪些没做。
```

> 给用户：把这段连同 `AGENT-HANDOFF.md` 一起发给对方 Agent 即可；如果对方能直接访问本机，直接让它打开 `E:\网址收藏`；否则需要给它这个 GitHub 仓库的读写权限（推代码用）和 Netlify 站点权限（改后端用）。

---

## 1. 当前状态快照（2026-12-21 09:35 +08:00）

| 项目 | 当前值 |
| --- | --- |
| 线上首页 | <https://greenapple101.github.io/> （GitHub Pages，已强制 HTTPS） |
| 后端根地址 | <https://shicang-links.netlify.app> （根路径是 API 提示页，不是收藏首页） |
| API 基础地址 | `https://shicang-links.netlify.app/api` |
| 健康检查 | <https://shicang-links.netlify.app/api/health> → HTTP 200，`ok:true`、`configured:true`、`maxLinks:500`、`rateLimitPerMinute:30` |
| GitHub 仓库 | `Greenapple101/Greenapple101.github.io`，分支 `main`，remote `origin` 即仓库地址 |
| 本地项目路径 | `E:\网址收藏`（Windows；目录名是中文，命令里建议用引号） |
| 最近一次功能改版 commit | `d8eb486`（深色卡片布局 + 左侧竖排分类栏，2026-12-21） |
| 接手时工作区 | 干净，`main...origin/main` 同步（本文档提交后以 `git log -1` 为准） |
| 线上网址数据 | 25 条 |
| 分类与数量 | 系统 6、玩 3、VPN 3、AI 5、学习 1、工具 6、搜索 1 |
| 分类数据字段 | `data/links.json` 每条已有 `category`；旧数据缺字段时前端显示“未分类” |
| 页面名称状态 | 无站名：`<title></title>`，无 Logo / 品牌字，无“拾藏”“网址收藏”作为页面标题；内容区标题为“全部网址”或当前分类名 |
| 设计状态 | 固定深色主题：背景 `#111317`，主色橙 `#ff7a45`；左侧 sticky 分类栏（220px）；右侧三列卡片墙；1040px 以下两列、600px 以下单列；820px 以下分类栏变为顶部横向滑动 |
| 公开写入 | 是。任何知道首页地址的人都能在首页增 / 删 / 改 / 查，无登录、无口令、无编辑令牌 |
| 最近验收 | 2026-12-21 线上回归 22/22 通过（改版后：无站名、深色主题、左侧竖排分类及计数、三列卡片、分类筛选、搜索、弹窗打开/取消、手机端、404）；此前的分类功能版本做过完整线上增→改→删 E2E（26 项通过）。**本次改版后尚未重新跑完整写入 E2E，接手后改写入相关逻辑时务必补跑并清理测试数据。** |

核对当前线上状态的只读命令（Windows PowerShell）：

```powershell
Invoke-RestMethod 'https://shicang-links.netlify.app/api/health' | ConvertTo-Json -Depth 4
(Invoke-RestMethod 'https://shicang-links.netlify.app/api/links').links | Group-Object category | Select-Object Name, Count
git -C "E:\网址收藏" status -sb
```

---

## 2. 产品定义与当前页面行为

### 2.1 一句话定位

一个公开的、极简的网址收藏站：只收集网址，按“一个网址一个分类”归类；访问者无需登录就能查看、搜索、添加、编辑、删除。

### 2.2 页面结构（当前设计）

- **顶栏**（`header.site-header`，sticky，半透明深色 + 模糊）：左侧是简介文案（来自 `data/site.json` 的 `description`），右侧是橙色“添加网址”按钮。**没有品牌名 / 站名。**
- **左侧分类栏**（`aside.sidebar`）：
  - 宽 220px、sticky 跟随、深色面板、圆角边框；桌面端 `>820px` 为竖排。
  - 标题“分类 / CATEGORIES”；下面是“全部”+ 所有当前在用的分类，每个按钮带数量。
  - 选中项有橙色文字、橙色淡背景和边框；侧栏底部提示“点一个分类，只看这一类网址。”
  - `≤820px` 时变为内容顶部横向可滑动的胶囊按钮，`分类` 标题仍在，隐藏英文小标和底部提示。
- **右侧内容区**：
  - 标题（`h1#contentTitle`）：当前为“全部网址”或当前分类名；下面 `#count` 显示“共 N 个网址”或筛选时的“找到 N 个”。
  - 搜索框（`#searchInput`，占位“搜索网址、简介或分类”）：检索标题、描述、URL、域名、分类（不区分大小写）；与当前分类筛选叠加。
  - 卡片墙（`ol#linkList.card-grid`）：`>1040px` 三列；`601–1040px` 两列；`≤600px` 单列。
- **卡片**（`li.link-card`）：
  - 顶部 92px 彩色渐变封面（由域名的哈希从 8 组调色板中选出）+ 域名首字母大写字 + 右上角分类小胶囊。
  - 正文：标题（`h3.link-title`）、等宽字体域名（`.link-domain`）、最多 2 行描述（`.card-desc`，可无）。
  - 底部：左侧“打开网址 ↗”，右侧“编辑”“删除”按钮。
  - 整张卡片被透明的 `a.link-anchor::after` 覆盖，点击卡片任意正文区域都会在新窗口打开链接；编辑/删除按钮位于覆盖层之上，可独立点击。
- **页脚**：左侧 `© 年份 owner`，右侧 `footer` 文案（均来自 `data/site.json`）。
- **对话框**：添加/编辑网址的 `dialog#addDialog`、删除确认的 `dialog#confirmDialog`，均为深色样式。
- **404 页**（`404.html`）：深色背景，标题“页面没找到”，页面内文案“这一页走丢了”，没有页头品牌。

### 2.3 关键交互规则

- **分类是单选**：每个网址只有一个 `category`；添加/编辑表单里是原生 `<select>` 单选，选项 = 当前在用的分类 + `未分类` + `＋ 新建分类…`。
- **新建分类**：选择“＋ 新建分类…”后出现文本框（`#newCategoryInput`，最多 16 字，必填）；保存成功后新分类自动出现在左侧分类栏末尾。
- **点分类按钮**：设置当前分类，清空搜索词，重新渲染；标题变为分类名，只显示该分类的卡片。
- **添加/编辑成功**：清空搜索词，并把分类重置为“全部”，这样刚保存的卡片一定能看到。
- **删除**：确认后移除；如果删掉的是某分类最后一条，该分类按钮自动消失；若当前正筛这个分类，会自动回到“全部”。
- **分类顺序**：本次页面会话内按“已有顺序保留、新分类追加到末尾”显示；刷新后按 `data/links.json` 链接数组中的首次出现顺序重新推导。
- **搜索**：搜索词变化即实时过滤；无结果时显示“没有找到匹配的网址 / 换个关键词或分类试试看。”；无任何网址时显示“还没有网址 / 点右上角‘添加网址’，放进第一个吧。”
- **点卡片**：在新窗口打开（`target="_blank" rel="noopener noreferrer"`）。
- **添加弹窗默认分类**：从“全部”打开时默认 `未分类`；如果在某个分类下点“添加网址”，默认选中当前分类。
- **数据回退**：首屏通过 `GET /api/links` 读线上最新数据；API 不可用或报错时，回退到 GitHub Pages 上的静态 `data/links.json`（只读显示）。静态副本落后于 API 时以 API 为准。

### 2.4 当前明确的产品约束

- **不要给站点加回名字**：用户明确要求“暂时先不要名字”，因此浏览器标题为空、没有页头品牌；只有内容区标题会显示“全部网址”或分类名。除非用户在后续需求里明确要求，否则不要恢复“拾藏 / 网址收藏”这类站名或页头品牌。
- **公开可写是当前有意保留的行为**：没有登录/口令；不要把“来源校验”当成访问控制（见 §6.3）。
- 页面没有第三方脚本、字体、图片或统计；继续保持轻量（只有本地 CSS/JS/favicon）。

---

## 3. 系统架构与数据流

```text
浏览器（GitHub Pages 静态前端）
  │  只调用 Netlify API，不带任何密钥
  ▼
Netlify Functions（server/ 目录）
  GET/POST/PUT/DELETE /api/links     GET /api/health
  │  服务端持有 GITHUB_TOKEN（Netlify production secret）
  ▼
GitHub Contents API → 仓库 main 分支 data/links.json（每次写操作一次 commit）
```

- **前端**：纯静态 `index.html` + `assets/css/style.css` + `assets/js/app.js`，无打包、无依赖、无构建步骤。GitHub Pages 发布 `main` 分支根目录。
- **后端**：Netlify Functions（`server/netlify/functions/links.js`、`health.js`），Node 20；`server/netlify.toml` 把 `/api/*` 重写到 `/.netlify/functions/:splat`，发布目录 `server/public`。
- **数据**：`data/links.json` 是唯一数据源；后端通过 GitHub Contents API 读取 / 写回（同一数组整体提交）；GitHub 仓库历史就是修改历史，可回滚。
- **并发写**：后端遇到 GitHub 409 冲突会重新读取并重试，最多 3 次；仍冲突返回 409。
- **提交信息**：后端写入时自动生成 commit message，例如 `添加网址：Yandex`、`编辑网址：GitHub`、`删除网址：kraken`。这些提交直接出现在 `main` 上。
- **静态副本**：`data/links.json` 同时被 GitHub Pages 提供，用于 API 失败时只读降级；页面通过同目录 `data/site.json` 读取简介/页脚/署名。
- **已废弃方案**：曾尝试 Vercel，`*.vercel.app` 在当前网络 DNS 被污染，已弃用；不要迁回 Vercel。
- **无其他服务/数据库/消息队列**；没有 GitHub Actions、没有 CI 配置。

---

## 4. 仓库与文件地图

仓库根 = 本地 `E:\网址收藏`。截至交接共有 17 个被跟踪文件（加上本文档为 18 个）：

```text
E:\网址收藏\
├── index.html                      首页结构：顶栏、左侧分类栏、内容头/搜索、卡片墙、页脚、添加/编辑弹窗、删除确认弹窗
├── 404.html                        404 页（深色、无品牌）
├── assets/
│   ├── css/style.css               全部样式：CSS 变量、深色主题、布局、卡片、侧栏、弹窗、响应式
│   ├── js/app.js                   全部前端逻辑（IIFE，无依赖）：数据规范化、分类、渲染、搜索、弹窗、API 调用
│   └── favicon.svg                 站点图标（黑色圆角方块 + 白色星芒）
├── data/
│   ├── links.json                  网址数据（数组；线上写入目标 + Pages 静态副本）
│   └── site.json                   页面文案：description / footer / owner
├── server/
│   ├── netlify.toml                Netlify 构建与 /api/* 重写配置
│   ├── package.json                后端包信息（声明 engines Node >=18；无依赖、无构建脚本）
│   ├── public/index.html           Netlify 根路径的 API 提示页（标题 API）
│   ├── netlify/functions/
│   │   ├── links.js                链接 CRUD + 校验 + GitHub Contents API + 限流/来源校验
│   │   └── health.js               健康检查（不返回密钥）
│   └── README.md                   后端接口、环境变量、部署说明
├── README.md                       项目总说明（用法、数据、架构、本地预览、部署）
├── AGENT-HANDOFF.md                本文档
├── .gitignore                      忽略 .netlify/、node_modules/、.netlify-tools/ 等
├── .nojekyll                       让 GitHub Pages 不做 Jekyll 处理
└── robots.txt                      搜索引擎抓取规则
```

- 未跟踪但本地存在的 `server/.netlify/state.json` 保存了该站点关联的 `siteId`（`.gitignore` 已忽略）；新环境需要重新 `netlify link`（见 §8）。
- **前端 `app.js` 关键函数 / 状态**（改动时按这个导航）：
  - 常量：`API_BASE`（默认 `https://shicang-links.netlify.app/api`，可被加载前的 `window.SHICANG_API_BASE` 覆盖）、`DEFAULT_CATEGORY = '未分类'`、`NEW_CATEGORY` 哨兵值、`PALETTES`（卡片封面 8 组颜色）。
  - `state`：`site`、`links`、`q`（搜索词）、`category`（`null` = 全部）、`categoryOrder`（会话内分类顺序）、`editingId`、`busy`、`pendingDelete`。
  - `normalizeLinks(raw)`：校验 http/https、补默认标题、清洗 `category`（缺省/空白 → `未分类`，截到 16 字）。
  - `categoriesInUse()`：从 `state.links` 收集分类，并按 `state.categoryOrder` 保持顺序、追加新分类。
  - `filteredLinks()`：先按 `state.category` 再按 `state.q` 过滤（匹配 title/description/url/host/category）。
  - `renderCategoryTabs()`：渲染左侧 `.category-item` 按钮 + 数量。
  - `cardMarkup(link)`：渲染 `.link-card`（封面色、首字母、分类角标、标题/域名/描述、按钮、`data-edit`/`data-delete`）。
  - `render()`：更新 `#contentTitle`、`#count`、卡片墙、空状态。
  - `fetchLinks()` → `apiRequest('GET','/links')`，失败回退 `fetchJSON('data/links.json')`。
  - `fillCategoryOptions(selected)` / `openAddDialog()` / `openEditDialog(link)` / `saveLink()`：表单与保存。
  - `askDelete(link)` / `deleteLink()`：删除确认与请求。
  - `bindEvents()`：按钮事件委托在 `#linkList` 上（找 `button[data-edit]` / `button[data-delete]`）；分类点击委托在 `#categoryTabs` 上（找 `button[data-category]`）。
  - `init()`：`applySite()` → `bindEvents()` → `load()`。
- **不要随便改的 DOM/CSS/JS 契约**：
  - `#linkList` 内必须是 `li` 子元素；`button[data-edit]`、`button[data-delete]` 的 `data-*` 属性不能丢。
  - 分类按钮必须有 `data-category`（全部为空字符串）、`.is-active` 表示选中。
  - 卡片里的 `.link-anchor::after` 覆盖层依赖 `.link-card { position: relative }`；`.card-foot` 必须在覆盖层之上（目前 `z-index:2`），否则“编辑/删除”点不到。
  - 添加/编辑弹窗依赖 `#categoryInput`，新建分类输入框是 `#newCategoryInput`（`hidden` 切换）。
  - 文本必须继续走 `escapeHtml()` 再拼 HTML；URL 必须走 `safeHttpUrl()` / `normalizeUserUrl()`；不要引入 `innerHTML` 直接拼用户输入。

---

## 5. 数据结构

### 5.1 `data/links.json`

文件是 JSON 数组，数组顺序 = 页面展示顺序；通过 API 新增的条目会放在数组最前面。示例：

```json
[
  {
    "id": "l-mxsr1tlw-6b881a",
    "title": "Yandex",
    "url": "https://yandex.com/",
    "description": "浏览器",
    "category": "搜索",
    "date": "2026-12-18"
  }
]
```

| 字段 | 类型 | 说明 / 限制 |
| --- | --- | --- |
| `id` | string | 唯一标识。后端新增时生成 `l-<base36 时间戳>-<6位hex>`；旧数据有 `github`、`photopea` 这类短 id。手动编辑必须保证唯一（前端遇到重复 id 会自动加 `-index` 后缀，但后端编辑/删除仍按 id 查找，容易产生歧义）。 |
| `title` | string | 显示名称。后端可省略：留空/空白时用规范化后的域名（去 `www.`）作为标题；后端 `cleanText` 截到 80 字；前端输入框 `maxlength=60`。 |
| `url` | string | 必须是 `http://` 或 `https://`；后端允许省略协议的 `example.com/path`（自动补 `https://`）；规范化后最长 2048 字符；同一规范化 URL 不允许重复添加（409 `duplicate`）。 |
| `description` | string | 可选；后端截到 200 字；前端输入 `maxlength=160`；页面最多显示 2 行（CSS `line-clamp`）。 |
| `category` | string | 单个分类名；后端 trim 后截到 16 字，空值/缺省保存为 `未分类`；前端缺省也回退为 `未分类`。 |
| `date` | string | `YYYY-MM-DD`（按 Asia/Shanghai 计算）；只记录、不显示。 |

### 5.2 `data/site.json`

```json
{
  "description": "一些常用的网址，随手存在这里，也分享给你。",
  "footer": "收藏是给未来的自己留的线索。",
  "owner": "Greenapple101"
}
```

- `description` → 顶栏左侧 `[data-site="description"]` 的简介；`footer` → 页脚右侧；`owner` → 页脚版权署名；`#year` 由 JS 填当前年份。
- **没有 `title` / `heading` 字段**：`app.js` 的 `DEFAULT_SITE` 只含 `description/footer/owner`；`applySite()` 只填充 `[data-site]` 节点，刻意不设置 `document.title`。想恢复站名需要同时改 `index.html`（`<title>` / 品牌节点）、`app.js`、`data/site.json`、`404.html` 和文档，不要只改 `site.json`。
- 修改 `site.json` 后需要 commit + push 到 `main`，Pages 重建后生效。

### 5.3 手动改数据

- 推荐直接在首页操作（自动校验、自动提交，立即生效）。
- 也可以本地编辑 `data/links.json` 后提交推送；必须保持合法 JSON、字段符合上表、id 唯一，并且**先 `git pull --rebase`**（网页上的任何改动都会在 `main` 上产生新提交，本地文件随时可能落后）。
- 首页当前数据（25 条）是用户 2026-12-18 至 12-21 陆续通过页面添加/编辑的，**任何改动不得丢数据**；接手后先核对一次数量和分类。

---

## 6. 后端 API 契约

### 6.1 接口

基地址：`https://shicang-links.netlify.app/api`（本地 `netlify dev` 时为 `http://localhost:8888/api`）。

| 方法 | 路径 | 请求 | 成功响应 |
| --- | --- | --- | --- |
| GET | `/api/links` | 无 | `200 { "links": [ ... ] }` |
| POST | `/api/links` | JSON `{ "url": "...", "title": "可选", "description": "可选", "category": "可选，默认 未分类" }` | `201 { "links": [...], "item": {...} }`（新条目在 `links[0]`） |
| PUT | `/api/links` | JSON `{ "id": "...", "url": "...", "title": "可选", "description": "可选", "category": "可选" }` | `200 { "links": [...], "item": {...} }` |
| DELETE | `/api/links?id=<id>` | URL 查询参数 `id`（也兼容 JSON body `{id}`） | `200 { "links": [...] }` |
| GET | `/api/health` | 无 | `200 { "ok": true, "service": "shicang-links-api", "repository": "...", "branch": "main", "file": "data/links.json", "configured": true, "maxLinks": 500, "rateLimitPerMinute": 30 }` |
| OPTIONS | 任意 | 预检 | `204` + CORS 头 |

- 错误响应统一为 `{ "error": "<code>", "message": "<中文提示>" }`；前端 `apiRequest()` 会取 `message` 给用户看。
- 常见错误码：`invalid_url`(400)、`invalid_id`(400)、`invalid_body`(400)、`not_found`(404)、`duplicate`(409)、`conflict`(409)、`too_many_links`(413)、`rate_limited`(429)、`forbidden_origin`(403)、`not_configured`(500)、`upstream_error` / `upstream_unreachable` / `bad_repo_data`(502)、`server_error`(500)。
- 返回的 `item` 字段：`{ id, title, url, description, category, date }`；`GET /api/links` 直接返回文件里的原始数组内容（可能包含字段顺序差异，但字段语义一致）。
- `links` 数据的写入是整文件提交（GitHub Contents API），所以每次 POST/PUT/DELETE 都是 `main` 上一次 commit；Git 历史即数据历史。

### 6.2 服务端校验 / 限制（`links.js`）

| 项 | 规则 |
| --- | --- |
| URL | 仅 http/https；去空白；可补 `https://`；最大 2048；格式非法 → 400 `invalid_url`；同库规范化 URL 重复 → 409 `duplicate` |
| title | `cleanText(…, 80)` 或域名或 `新网址` |
| description | `cleanText(…, 200)` |
| category | `cleanText(…, 16) || '未分类'` |
| 最大条数 | `MAX_LINKS`（默认 500）→ 超出 413 `too_many_links` |
| 写限流 | `RATE_LIMIT_PER_MINUTE`（默认 30）/ IP / 分钟；内存 Map，按实例计；只对非 GET 生效；超限 429 |
| 来源校验 | 仅当请求带 `Origin` 头时检查：允许 `ALLOWED_ORIGINS`（默认 `https://greenapple101.github.io`）以及 `http(s)://localhost` / `127.0.0.1`（任意端口）。**不带 Origin 的请求（curl、脚本）不会被拦**。这只是浏览器跨域保护，不是身份认证。 |
| CORS | 允许的 origin 回显 `Access-Control-Allow-Origin` + `Vary: Origin`；允许方法 GET/POST/PUT/DELETE/OPTIONS；`Cache-Control: no-store` |
| 写入冲突 | 读 GitHub sha → 写回；冲突最多重试 3 次，最后 409 `conflict` |

### 6.3 安全现状（必须如实转告用户）

- **任何人都能增删改查**：首页没有登录/口令；任何人拿到首页地址就能点“编辑/删除/添加”。来源校验只限制浏览器从其他网页发 AJAX，不阻止直接调用 API 或从本页面操作。
- 唯一的防护是：字段长度、http/https、最多 500 条、每 IP 每分钟 30 次写、来源校验；这些只能防误操作和小骚扰，**挡不住故意破坏**。数据被改可在 GitHub 提交历史恢复。
- `GITHUB_TOKEN` 只存在于 Netlify 服务端环境变量（production secret），不返回给浏览器、不写日志；仓库里没有令牌。**不要把它写进任何文件、聊天消息或文档。**
- 如果用户以后要“只有自己/朋友能改”，需要真正加访问控制（例如编辑口令 / 管理员 token / 私有鉴权），这是产品改动，不是改个 CORS 就行。

---

## 7. 环境变量与凭据 / 权限

### 7.1 Netlify 环境变量（在 Netlify 项目 → Site configuration → Environment variables 配置）

| 变量 | 必填 | 默认值 | 作用 |
| --- | --- | --- | --- |
| `GITHUB_TOKEN` | 是 | — | 仅服务端使用；需要仓库 `Greenapple101/Greenapple101.github.io` 的 Contents 读写权限。已设为 production secret。 |
| `ALLOWED_ORIGINS` | 否 | `https://greenapple101.github.io` | 允许跨域写的前端来源，逗号分隔 |
| `GITHUB_OWNER` | 否 | `Greenapple101` | 数据仓库 owner |
| `GITHUB_REPO` | 否 | `Greenapple101.github.io` | 数据仓库名 |
| `GITHUB_BRANCH` | 否 | `main` | 数据分支 |
| `GITHUB_PATH` | 否 | `data/links.json` | 数据文件路径 |
| `MAX_LINKS` | 否 | `500` | 最大条数 |
| `RATE_LIMIT_PER_MINUTE` | 否 | `30` | 每 IP 每分钟写操作上限（单实例内存计数） |

> 注意：`health.js` 里 CORS 的允许来源是**硬编码**的 `https://greenapple101.github.io` + localhost；如果以后换正式域名，除了在 `links.js` 用的 `ALLOWED_ORIGINS` 环境变量里加，还要同步改 `health.js` 的 `allowed` 判断。

### 7.2 需要什么权限 / 凭据

| 操作 | 需要的权限 | 说明 |
| --- | --- | --- |
| 浏览线上页面、GET API、读仓库、clone | 不需要凭据（仓库公开、站点公开） | 只读检查随便做 |
| push 到 GitHub `main` | GitHub 仓库写权限（`Greenapple101` 账号或协作者/相应 token） | 当前 Windows 机器已有可用的 Git 凭据；其他 Agent/机器需要自己的 GitHub 授权。**不要打印或复制凭据内容。** |
| 部署后端 | Netlify 站点访问权限（团队 `Greenapple101’s team`，站点 `shicang-links`，siteId `4deaea9a-86ed-432b-a0bc-ef1921374785`） | 当前 Windows 机器 `%APPDATA%\netlify\Config\config.json` 已有 Netlify CLI 登录态（敏感文件，禁止读取/复制/提交/贴出内容）；其他环境需要自己在浏览器里 `netlify login` 或让站长授权。 |
| 修改 Netlify 环境变量 / 站点设置 | Netlify 项目管理员权限 | 一般不需要；不要无理由动 `GITHUB_TOKEN` |

- Netlify CLI 在本机当前**没有全局安装**（2026-12-21 核对）；可用 `npx netlify-cli ...`（首次会下载，耗时约 1 分钟），或 `npm install -g netlify-cli`。
- Netlify 新建站点默认有 Team login protection（`sso_login:true`），会让 API 返回 401 登录重定向；本项目已改为 `sso_login:false`。**如果重建站点或迁移，必须在 Netlify 关闭访问保护**，否则公开 API 不可用。恢复方法见 `server/README.md` 的“登录保护”一节。
- 如果 GitHub token 过期或被撤销：在 Netlify 更新 `GITHUB_TOKEN` 后重新部署后端即可，前端不用改。不要在聊天里向用户索要令牌明文；由站长通过 Netlify 后台或安全方式处理。

---

## 8. 本地开发与预览

### 8.1 环境

- 当前 Windows 机器：项目 `E:\网址收藏`；Node.js 20+、npm、Python 3（`python -m http.server`）；VS Code 可用 `code "E:\网址收藏"` 打开。
- 其他机器：clone `https://github.com/Greenapple101/Greenapple101.github.io.git` 即可；仓库根目录没有构建依赖，也不需要 `npm install` 就能改前端。
- 源码是 UTF-8（中文为主）。Windows PowerShell 默认控制台若用 `Get-Content` 看到乱码，是终端编码问题，文件本身没坏；用支持 UTF-8 的读取方式或编辑器。Git 可能提示 LF 将变 CRLF（`warning: LF will be replaced by CRLF`），属 Windows 正常提示，不影响功能。
- 用户对 E 盘位置敏感：项目固定在 `E:\网址收藏`（用户指定过）；临时工具、Playwright 缓存、临时截图放在 C 盘工作区并清理，不要往 E 盘根目录乱丢新文件/文件夹。

### 8.2 本地静态预览

```powershell
cd "E:\网址收藏"
git pull --rebase
python -m http.server 8080
# 打开 http://localhost:8080/
```

- 页面用 `fetch()`，不能直接双击 `index.html` 打开。
- **默认使用线上 API！** 本地预览里的添加/编辑/删除会真实写线上数据并提交 GitHub（因为 `API_BASE` 默认还是 `https://shicang-links.netlify.app/api`）。只做只读预览/截图没关系；要试写操作，要么接受写入真实数据并随后清理，要么临时把 API 指到本地后端。
- 想跑本地后端（不改线上数据）：在 `server` 目录执行 `npx netlify-cli dev`（需要 Netlify 登录/站点关联；默认本地地址一般 `http://localhost:8888`；首次可能较慢）；然后**临时**在 `index.html` 的 `app.js` 之前加 `<script>window.SHICANG_API_BASE='http://localhost:8888/api'</script>`，测试完还原、不要提交这个临时改动。更简单的做法：只读预览 + 线上接口测试。

### 8.3 快速自检命令

```powershell
# JS 语法
node --check "E:\网址收藏\assets\js\app.js"
node --check "E:\网址收藏\server\netlify\functions\links.js"
node --check "E:\网址收藏\server\netlify\functions\health.js"

# JSON 合法性
python -m json.tool "E:\网址收藏\data\links.json" > $null
python -m json.tool "E:\网址收藏\data\site.json" > $null

# 线上健康 + 数据
Invoke-RestMethod 'https://shicang-links.netlify.app/api/health' | ConvertTo-Json -Depth 4
Invoke-RestMethod 'https://shicang-links.netlify.app/api/links' | Select-Object -ExpandProperty links |
  Group-Object category | Select-Object Name, Count
```

### 8.4 可选的浏览器自动化验收

- 当前机器有 Microsoft Edge：`C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`；可用 `playwright-core`（临时安装在 C 盘工作区，如 `npm install --prefix <临时目录> playwright-core`），`chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })`。
- 也可用 Playwright 自带 Chromium（若网络允许）或手工在 Chrome/Edge 开发者工具手机模式下检查。
- **测试写操作时**：先 `GET /api/links` 保存完整 JSON 快照到内存/临时文件；新增测试网址（标题用明显的“分类测试/临时测试”前缀），编辑测试分类，再删除；最后再次 `GET` 与快照逐条深比较；同时到本地 `git pull --rebase`，确认本地与线上一致。绝不要把测试数据留在线上。

---

## 9. 部署与发布流程

### 9.1 前端 / 数据改动（GitHub Pages）

1. `cd "E:\网址收藏"`，`git status` 确认工作区；`git pull --rebase origin main`（若本地有未提交改动先处理；别覆盖别人的提交）。
2. 修改文件 → 本地预览/自检（§8）→ 浏览器验收（§10）。
3. `git add` 相关文件 → `git commit -m "..."`。
4. `git push origin main`（需要 GitHub 写权限；当前机器有可用凭据，其他环境先完成 GitHub 授权）。
5. GitHub Pages 自动构建，通常几十秒到 2 分钟。验收线上：
   - 首页 <https://greenapple101.github.io/> 返回 200；
   - `assets/js/app.js`、`assets/css/style.css`、`index.html` 里能搜到这次改动的新标记（缓存用 `?cb=<时间戳>` 绕过）；
   - 用 `GET https://api.github.com/repos/Greenapple101/Greenapple101.github.io/pages/builds/latest` 查看最近构建状态（需要带有效 GitHub token/或网页看，返回 `status: built`、`commit` 是刚推的 sha）；
   - 浏览器（桌面 + 手机视口）实际操作验证；必要时强制刷新（Ctrl+F5）或加缓存参数。

### 9.2 后端改动（Netlify Functions）— 不会随 git push 自动上线！

只有改动 `server/` 下的后端文件（`netlify/functions/*.js`、`server/netlify.toml`、`server/public/*`、`server/package.json`）才需要这一步：

```powershell
cd "E:\网址收藏\server"
npx netlify-cli status                 # 确认已登录，能看到团队/用户
npx netlify-cli deploy --prod --message "说明这次后端改了什么"
```

- 首次在新机器：`npx netlify-cli login`（浏览器授权）→ 在 `server` 目录 `npx netlify-cli link` 选择站点 `shicang-links`（或按 CLI 提示操作，siteId `4deaea9a-86ed-432b-a0bc-ef1921374785` 可辅助确认）→ 再部署。
- 本机已经有 `.netlify/state.json`（siteId）和 CLI 登录态，登录有效时通常不用重新授权。**不要提交 `.netlify/` 或凭据文件。**
- 部署成功后输出 `Deploy is live!`、`Production URL: <https://shicang-links.netlify.app>`；随后验证健康接口和 API 行为。
- 后端与前端在**两个平台**：如果这次同时改了前后端，顺序建议：先部署后端（新 API 兼容旧前端）→ 推送前端 → 等 Pages 构建 → 线上验收。若只改前端，不需要碰 Netlify。
- Netlify CLI 下载/部署可能需要几十秒到一两分钟；不要把等待超时当作失败，先查 Netlify 后台 deploy 状态或重试只读健康检查。

### 9.3 回滚

- 前端/数据：`git revert <commit>` 或恢复某个历史 `data/links.json` 版本后 push；或 GitHub 网页上恢复文件提交。数据回滚也走 Pages 重建，但 API 是直接读 `main` 上的 `data/links.json`，**push 后 API 立即读到回滚后的数据**（静态副本要等 Pages 构建）。
- 后端：重新部署上一版代码（Netlify 后台 Deploys 里可回滚/重新发布，或本地 `git checkout` 到旧版后 `netlify deploy --prod`）。
- 不要用“删库重建”当回滚；Git 历史可恢复。

---

## 10. 常见修改指南（该改哪里）

| 想改什么 | 改哪里 | 注意点 |
| --- | --- | --- |
| 简介 / 页脚 / 署名 | `data/site.json` | 改完 push 等 Pages；`description` 在顶栏左侧（手机端会截断），`footer` 在页脚，`owner` 在版权 |
| 深色主题颜色 / 字体 / 圆角 | `assets/css/style.css` 的 `:root` 变量和对应规则 | 关键变量：`--bg` `#111317`、`--panel`、`--ink`、`--muted`、`--line`、`--accent` `#ff7a45`、`--danger`；卡片封面 8 组颜色在 `app.js` 的 `PALETTES` |
| 左栏宽度 / 布局断点 | `style.css`：`.app-layout`、`.sidebar`、`.category-list`、`@media (max-width: 1040px / 820px / 600px)` | 桌面左栏竖排在 `>820px`；`≤820px` 变顶部横滑；`≤1040px` 两列卡片；`≤600px` 单列；改后必须手机 + 桌面验收 |
| 卡片显示内容 / 卡片封面样式 | `assets/js/app.js` 的 `cardMarkup()`、`paletteFor()`、`monogramFor()`；CSS `.link-card` 等 | 保持 `button[data-edit]` / `button[data-delete]`；保持 `.link-anchor::after` 覆盖层与按钮 z-index 关系 |
| 分类筛选 / 计数 / 顺序 | `categoriesInUse()`、`renderCategoryTabs()`、`filteredLinks()`、`render()`；CSS `.category-item` 等 | 分类是单选；不要退回旧版 `.category-tab` 类名；当前验收脚本用 `.category-item` |
| 添加 / 编辑表单字段 | `index.html` 的表单 + `openAddDialog()` / `openEditDialog()` / `saveLink()` / `setAddBusy()` + 后端 `normalize*` / `createLink` / `updateLink` | 新字段需前后端一起改 + 部署后端；保持旧数据兼容；更新 README |
| 搜索范围 | `filteredLinks()` 的匹配数组（当前：title、description、url、host、category） | 搜索词立即触发 `render()` |
| 401/403 访问保护相关 | Netlify 后台站点设置；`health.js` 的 CORS 判断；`links.js` 的 `ALLOWED_ORIGINS` | 不要把 `sso_login` 打开；改域名需同步允许的来源；公开可写是当前产品现状，不是 bug |
| 404 页 | `404.html` | 保持无站名；标题“页面没找到”；若改主题变量需与 `style.css` 一致 |
| 新增/修改 URL 数据 | 最好直接在网页操作；手动则 `data/links.json` | 先 pull；JSON 合法、id 唯一、url 是 http/https、category ≤16 字；新增会排最前；变更后 push |
| 加回站名 / 标题 | `index.html` `<title>` 与顶栏、`assets/js/app.js` 的 `DEFAULT_SITE` / `applySite()`、`data/site.json`、`404.html`、README | 当前用户明确要求先不要名字；没有明确要求不要做；做也要前后一致，别只改 `site.json` |

---

## 11. 测试与验收清单

### 11.1 每次改动后的最小验收

**A. 只读检查**

- [ ] `git status` 干净（或只有本次预期文件），`git log -1` 是本次提交；`git pull --rebase` 无冲突。
- [ ] `GET /api/health` → 200，`ok:true`、`configured:true`。
- [ ] `GET /api/links` → 200，条数/分类与改动前一致（除非本次需求就是要改数据）。
- [ ] 首页、`assets/js/app.js`、`assets/css/style.css` 的线上版本已更新（带 `?cb=` 防缓存），GitHub Pages 最新构建为 `built` 且 commit 正确。

**B. 浏览器交互（建议桌面 1440×1000 + 手机 390×844；可用 devtools 或 Playwright）**

- [ ] 首屏：无“拾藏”字样；浏览器标签为空；顶栏有简介 + 橙色“添加网址”；左侧分类栏在左且竖排（桌面），数量与线上数据一致；右侧标题“全部网址”、统计正确、搜索框可见；卡片数 = 线上条数。
- [ ] 点一个分类（例如“系统”）：标题变为分类名，左侧对应项橙色高亮，只显示该分类的卡片，数量匹配；再点“全部”恢复全部。
- [ ] 搜索：在“全部”搜一个描述关键词能过滤；在某分类内搜索会同时受分类限制；无结果显示空提示；清空搜索恢复。
- [ ] 点卡片正文区域 → 新窗口打开正确 URL；卡片右下“编辑”“删除”可点且不触发打开链接（若用自动化：检查 `elementFromPoint` 命中按钮/链接覆盖层）。
- [ ] 添加弹窗：字段完整；选择“＋ 新建分类…”会显示新分类输入框；空的新分类名提交会拦截并提示；取消/关闭不写数据。
- [ ] 编辑弹窗：打开时 URL/名称/分类/描述正确回填；取消不写数据。
- [ ] 删除确认：显示正确名称；取消不写数据；确认才删除。
- [ ] 若本次实际测了写入：新增 → 列表/API/左侧分类都更新；编辑（含改分类）→ 旧分类为空时自动消失；删除 → 恢复验收前数据，逐条深比较一致；测试数据已清空。
- [ ] 手机 390px：分类栏变为顶部横向滑动、卡片单列、无横向溢出；分类点击/搜索/弹窗可用；删除/编辑按钮可见可点。
- [ ] 404 页：标题“页面没找到”，无页头品牌，深色正常。

**C. 提交前**

- [ ] 更新 `README.md` 和（如涉及）`server/README.md`，不残留旧描述（例如旧版说“首页顶部分类按钮”，现在是左侧竖排分类栏）。
- [ ] 没有提交临时脚本、Playwright 目录、`.netlify-tools`、测试截图或凭据。
- [ ] 最终清理临时文件/后台进程（本地预览服务器、测试工具）。

### 11.2 交接时的基线（可用来对比数据是否被误改）

```text
links = 25
categories: 系统=6, 玩=3, VPN=3, AI=5, 学习=1, 工具=6, 搜索=1
```

验收前最好再 `GET /api/links` 保存一份完整快照；改完写操作后逐字段对比。

---

## 12. 已知坑与注意事项

1. **网页上的每次增删改都会在 GitHub `main` 上新增 commit**。如果你本地改了 `data/links.json` 或任何文件，push 前先 `git pull --rebase`；否则会被远端拒绝或覆盖冲突。之前出现过多轮线上编辑导致本地落后 28 个提交的情况。
2. **本地静态预览默认连线上 API**：`python -m http.server` 打开后点保存会真的写入线上数据，务必注意；不要拿本地预览去“试试删除”真实数据。
3. **推送不会部署后端**：`server/` 的改动必须手动 `netlify deploy --prod`；GitHub Pages 只发布静态前端。
4. **Netlify CLI 不是全局安装的**：需要 `npx netlify-cli` 或安装；新机器可能还需要 `netlify login` / `netlify link`；缺少权限就停下向用户确认，不要尝试抓 token 文件或绕过认证。
5. **不要输出或写入令牌**：GitHub 凭据、Netlify 登录态文件、`GITHUB_TOKEN` 都是敏感信息；`health` 返回的 `configured` 只是布尔值，不包含令牌。
6. **`sso_login` 必须保持关闭**：当前 `shicang-links` 已关闭 Team login protection；如果重建或复制站点，默认会打开，导致 API 401，要按 `server/README.md` 关闭。
7. **Vercel 已弃用**：当前网络 `*.vercel.app` DNS 被污染；不要迁回。
8. **改站点域名/前端来源**：`links.js` 的允许来源来自 `ALLOWED_ORIGINS` 环境变量（默认 GitHub Pages 地址）；`health.js` 的允许来源硬编码了 `https://greenapple101.github.io`，需要同步改；本地 localhost 任意端口自动允许。
9. **旧版选择器不要再用**：改版前是 `.link-row` / `.category-tab` / `.link-domain` 在标题行内；现在是 `.link-card` / `.category-item` / `.card-banner` / `.card-cat` / `.card-desc` / `.card-foot` 等。写自动化测试或 CSS 覆盖时以当前 `app.js` + `style.css` 为准。
10. **卡片覆盖层**：`.link-anchor::after` 覆盖整张卡片，`.card-foot` 设了 `z-index:2`，`.card-banner` 设了 `pointer-events:none`。改卡片结构/层级时注意别让编辑/删除按钮被覆盖层吃掉点击，也别让分类角标拦截点击。
11. **无障碍/语义**：`h1#contentTitle` 会随分类变化；分类按钮有 `aria-pressed`；卡片链接有 `aria-label`；弹窗有 `aria-labelledby`。改交互时保留这些语义；`escapeHtml` 必须继续用于所有用户文本（标题/描述/分类/URL 片段）再拼入 HTML。
12. **不要改坏数据**：`id` 重复、URL 非 http(s)、JSON 非法、漏 `category` 都会导致页面异常或分类显示“未分类”；手动编辑后先用本地浏览器预览确认渲染正常。
13. **日期/时区**：`date` 按 Asia/Shanghai 计算；前端只存档不显示；不影响展示。
14. **测试数据一定要清**：用线上 UI/API 写入测试会留 Git 提交记录（这是预期，数据可回滚），但最终 `data/links.json` 必须回到用户的数据，不能留下“分类测试”之类条目。
15. **不要动用户的数据分类习惯**：当前 7 个分类名（系统/玩/VPN/AI/学习/工具/搜索）是用户自己建/编辑的；除非需求明确要求，不要重命名、合并或删除这些分类。

---

## 13. 接手第一轮建议步骤

1. 读本文档 + `README.md` + `server/README.md`，确认当前需求（用户会补在 §0 的“本次我想让你改的内容”）。
2. 确认工作区：`git status` → `git pull --rebase`；只读检查线上 `health`、`GET /api/links`、首页 200；记录 25 条数据的快照。
3. 找到改动落点（§10），小步修改；先本地静态预览做视觉/DOM 检查，不随意点写操作。
4. 如果涉及写入逻辑或后端：先确认自己有 GitHub/Netlify 权限；没有就先把能做的代码/说明做好，并向用户说明缺哪项权限，不要谎报上线。
5. 自检（语法、JSON、桌面 + 手机浏览器）→ commit → push（→ 如涉及后端再 `netlify deploy --prod`）→ 线上验收（§11）→ 清理临时文件/测试数据 → 汇报改动、commit、部署状态和验证结果。

---

## 14. 联系 / 授权说明

- 站点所有者：`Greenapple101`（GitHub）；Netlify 团队 `Greenapple101’s team`，站点 `shicang-links`。
- 接手 Agent 若需要写权限，请让用户提供：GitHub 仓库写入权限 和/或 Netlify 站点部署权限。**不要在聊天或文档里粘贴任何 token 明文。**
- 本文档所有事实均来自交接时仓库与线上只读检查；线上数据会继续变化（用户在网页上操作就会变），执行任何写入或数据修改前先重新读取一次最新状态。
