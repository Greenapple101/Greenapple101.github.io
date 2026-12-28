# 网址收藏

一个公开的收藏页，收**网址**和**图片**两类内容，打开就能看；**添加、编辑、删除、批量操作、分类/分组筛选、搜索都在首页直接完成，不需要任何账号或令牌**。顶部有「网址 / 图片」切换。界面为暖白底、深色字的简洁布局：左侧是竖排分类栏（手机端变成顶部横向滑动），网址以一条一条的列表展示，图片以网格展示（缩略图 + 勾选框）。页面暂时不显示站点名称和页头品牌，浏览器标签也不写站名，只在内容区显示当前标题（如“全部网址”“全部图片”或具体分类/分组名）。

> 说明：站点是公开可写的，收藏状态全站共享、对每个人都是同一份，因此“收藏”功能已从界面移除（数据与后端能力仍保留，日后需要可恢复）。

> 给接手 Agent 的完整交接说明（现状、架构、接口、部署、权限、验收清单、踩坑）见 [AGENT-HANDOFF.md](AGENT-HANDOFF.md)。

- 线上首页：<https://greenapple101.github.io/>（GitHub Pages，静态前端）
- 小后端：<https://shicang-links.netlify.app>（Netlify Functions，负责保管写入权限）
- 数据文件：仓库里的 `data/links.json`、`data/images.json`（每次修改都会自动提交到 GitHub，有版本记录）
- 图片本体：Cloudflare R2 bucket `image`，通过公开域名访问；原图上传、不压缩
- 健康检查：<https://shicang-links.netlify.app/api/health>

> 浏览器只跟 `shicang-links.netlify.app` 通信；**GitHub 令牌只存在服务端环境变量中**，不会出现在网页、浏览器或代码仓库里。

---

## 一、怎么用

打开首页 <https://greenapple101.github.io/>，用顶部的「网址 / 图片」切换两类内容。

**网址视图：**

- **查看**：点任意一条网址的标题，在新窗口打开
- **分类筛选**：点击左侧竖排分类栏里的分类（全部 / 系统 / 工具 …，每个后面带数量）就只列出这一类。手机端点顶部横滑的分类按钮。可以同时配合搜索使用
- **编辑分类**：鼠标悬停在左侧某个分类上，点右侧出现的小铅笔图标，可选择「重命名」「合并到」「删除」：重命名会把该分类下所有网址改归新名；合并会把该分类并入另一个分类；删除会把其中的网址移入「未分类」，网址本身不丢。「未分类」不可编辑。手机端铅笔按钮常显
- **搜索**：右上角搜索框，匹配名称、描述、分类和网址
- **批量操作**：勾选每条前面的方框（或用“全选本页”），批量栏会显示“已选 N 项”，可一键删除（需确认）
- **添加**：点右上角“添加网址”，填网址（必填）、选择分类（一个网址一个分类，可选已有分类或“新建分类…”）、选择“需要开 VPN 才能访问”（是 / 否，默认否）、名称和描述（可选），点“添加”
- **VPN 标记**：需要开 VPN 才能访问的网址，会在分类标签旁显示一个橙色的“需VPN”小标记；在添加 / 编辑弹窗里可以改这个选项
- **编辑**：点该条右侧的“编辑”，改完保存
- **删除**：点该条右侧的“删除”，确认后移除

**图片视图：**

- **双区隔离**：图片分「外面」和「绿色健康小清新里」两个互不可见的区域。默认在**外面**，只看到/操作外面的图；点左侧分组栏顶部的「绿色健康小清新 🔒」开关进入**小清新里**，需先通过密码验证（输对才进，输错提示重试），进入后只看得到/操作小清新里的图（🔓）；从小清新里退出来**免密码**，再点一次即可。刷新后默认回到外面并重新上锁
  - 密码是前端简单门（防误点/防随手翻看），明文写在 `assets/js/images.js` 的 `GATE_PASSWORD` 常量里；本站源码与图片 API 公开，懂技术的人仍可绕过，不适合保护真正敏感的内容。要改密码直接改这个常量并重新部署前端
  - 两个区完全隔离：查看、搜索、编辑、删除、批量移动、灯箱切换都只作用于当前区，碰不到另一个区的图
  - **上传归当前区**：在两个区里上传的图分别进入各自区域；已有历史图片（无区域标记）默认归入「小清新里」
- **查看**：点缩略图会在**本页弹出大图灯箱**（不跳新标签页），灯箱展示的就是**未压缩的原图**；用左右箭头按钮或键盘 ← → 在当前筛选结果（当前分组/搜索）里切换上一张/下一张，顶部显示第几张/共几张；按 Esc、点右上角 ×、点图片外空白处都能关闭；灯箱底部可“打开原图 ↗”在新标签页看原图
- **预加载**：悬停卡片、打开灯箱时后台预取原图与相邻上一张/下一张，切换时命中缓存；加载中保留上一张并给加载提示，失败可一键重试
- **下载原图**：图片卡片下方“下载”按钮，或灯箱底部“下载原图 ↓”，把原图保存到本地（按图片名命名）
- **分组筛选**：点左侧分组栏（全部 / 默认 / 自建分组 …）只看该组
- **编辑分组**：悬停分组项点右侧小铅笔，可「重命名」「合并到」「删除」；删除时图片移入「默认」分组，图片本身不丢。「默认」不可编辑。操作**只作用于当前区**（外面 / 小清新里），不会碰到另一个区的分组
- **搜索**：右上角搜索框，匹配图片名称和分组
- **上传**：点右上角“上传图片”，选择分组（可新建），点“选择图片”或直接把多张图片拖进虚线框，可逐张移除；点“开始上传”后**原图直传 R2、不压缩**（单张 ≤100 MB，可一次多选），进度实时显示
- **自动去重**：选图时自动跳过重复图片——包括本次选中的重复项（同一张图选了多次）和**与已上传图片内容相同**的（即使改了文件名也能按内容 SHA-256 识别）；早期没有哈希的旧图按“文件名+大小”比对。前端选图时就过滤并提示跳过数量，后端保存时再校验一次，双保险避免重复上传
- **编辑**：点图片卡片下方“编辑”，改名称或分组
- **批量操作**：勾选图片（或“全选本页”），可一键“移动”到某个分组，或“删除”（需确认，会同时删除 R2 上的原图）

保存后**立即生效**（数据先写到后端，所有人刷新页面就能看到）。修改也会同时成为 GitHub 仓库的一次提交。图片原图存 R2、元数据存 GitHub，两者分开；删除图片会同时清理 R2 对象。

### 说明

- 这是**公开增删改**：按需求没有登录/口令，任何拿到网址的人都能修改列表。适合“自己和朋友共用的小收藏夹”；请**不要把它当作受保护的后台**，也不要放怕被改的内容。
- 服务端有基础防护：只允许 `https://greenapple101.github.io` 来源修改（以及本地预览的 localhost）、仅接受 http/https 网址、标题最多 80 字、描述最多 200 字、分类最多 16 字、最多 500 条、每个 IP 每分钟最多 30 次写操作（单实例内存计数，仅降低误操作/骚扰）。
- 分类保存在每条网址的 `category` 字段里，一条网址只有一个分类；没有分类的旧数据会显示为“未分类”。
- 是否需要 VPN 保存在 `needVpn` 布尔字段里（旧数据没有这个字段，按不需要处理）；为 `true` 时列表在分类标签旁显示“需VPN”标记。
- 批量操作一次请求完成，只产生一次 GitHub 提交，不会逐条提交。
- 图片的元数据在 `data/images.json`，结构见下文；原图在 R2，公开访问地址为 `R2_PUBLIC_BASE/<key>`。上传使用后端签发的临时预签名链接直传，浏览器不持有任何 R2 密钥。
- 图片有数量上限（当前 5000 张，由 Netlify 环境变量 `MAX_IMAGES` 控制）和单张大小上限（默认 100 MB）；R2 bucket 需配置 CORS（见 `server/README.md`）才能浏览器直传。
- 如果误删或需要回滚网址：到仓库的提交历史里把 `data/links.json` 恢复即可。图片元数据同理恢复 `data/images.json`；若 R2 原图也被删，需重新上传（R2 本身无版本历史）。
- 如果你以后想限制只有自己或朋友能改，可以再加一个简单的“编辑口令”。

---

## 二、它是怎么工作的

```
浏览器（极简首页，GitHub Pages）
        │  只调用 Netlify API，不带任何密钥
        ▼
Netlify Functions（server/ 目录）
  GET/POST/PUT/DELETE /api/links   +  /api/links/batch
  GET/POST/PUT/DELETE /api/images  +  /api/images/sign, /confirm, /cleanup, /backfill-hash, /audit, /batch
        │  服务端持有 GITHUB_TOKEN 与 R2 凭证（Netlify 环境变量，不公开）
        ├──────────────────────────────► GitHub 仓库 data/links.json / data/images.json
        │                                 （元数据，每次增删改一次提交）
        └──── 预签名 PUT 链接 ──────────► Cloudflare R2 bucket `image`
              （浏览器直传原图，不经过 Netlify；公开域名读图）
```

- 首页首次加载时通过 `GET /api/links` 读最新列表；如果 Netlify 暂时不可用，会自动回退到 GitHub Pages 上的静态副本 `data/links.json`（只读显示）。
- 写入统一走 Netlify Functions，保证令牌不离开服务器；并发修改冲突时服务端会自动重读重试（最多 3 次）。
- 图片上传两步走：先向后端申请预签名链接，浏览器直传 R2 原图（不经 Netlify、不压缩），全部成功后再由后端把元数据写回 GitHub（一次提交）。R2 用 S3 兼容接口 + AWS SigV4 签名，凭证只留在服务端。确认接口会返回 `skippedKeys`，前端无论成功、去重跳过还是失败都会调用 `/api/images/cleanup` 让后端按元数据清理未入库的孤儿 R2 对象；删除图片则先提交元数据、成功后再删 R2，避免并发冲突产生死链。
- 历史图片补指纹：`POST /api/images/backfill-hash` 每次最多补算 20 张无 `hash` 旧图的 SHA-256，循环调用即可完成迁移。
- 孤儿对象巡检：`POST /api/images/audit` 列出 R2 对象并与 `data/images.json` 对账，返回孤儿（R2 有、元数据无）和缺失（元数据有、R2 无）；传 `{ "clean": true, "limit": 30 }` 可分批清理孤儿。
- 静态资源缓存：GitHub Pages 的 CSS/JS 缓存最长 10 分钟，改完前端资源后运行 `node scripts/version.js` 按内容 hash 自动更新 `index.html` 里的 `?v=`；`node scripts/version.js --check` 可在发布前校验是否忘记更新。
- 网络可达性：`*.netlify.app` 在本网络下 DNS 正常、直连很快；此前试过的 `*.vercel.app` 在当前网络被 DNS 污染，已弃用。

---

## 三、手动修改（可选）

### `data/links.json`

```json
[
  {
    "id": "github",
    "title": "GitHub",
    "url": "https://github.com",
    "description": "全世界最大的代码仓库，我的小站也住在这里。",
    "category": "工具",
    "needVpn": true,
    "date": "2026-12-17"
  }
]
```

- `title` 是显示名称，可留空（留空时自动用域名）；`url` 必须是 `http://` 或 `https://` 开头；`description` 可留空；`category` 是分类（最多 16 字，可留空，留空显示为“未分类”）；`needVpn` 是是否需要 VPN 的标记（`true` 显示“需VPN”，可留空，默认不需要）；`favorite` 是历史收藏标记，界面已不显示，可忽略；`id` 建议唯一；`date` 只是记录，不显示。
- 首页的分类列表由当前所有网址的 `category` 自动汇总生成；在首页添加或编辑时输入的新分类，保存后就会出现在左侧分类栏里。
- 数组顺序就是首页展示顺序；首页新加的会排在最前。
- 可以通过 GitHub 网页或本地修改后推送；首页读取的是后端的最新数据，所以推送后刷新即可看到。

### `data/images.json`

```json
[
  {
    "id": "img-mxsr1tlw-a1b2c3d4",
    "name": "壁纸.jpg",
    "url": "https://pub-xxxx.r2.dev/images/202612/img-xxx-%E5%A3%81%E7%BA%B8.jpg",
    "group": "壁纸",
    "type": "image/jpeg",
    "size": 524288,
    "date": "2026-12-22"
  }
]
```

- `id` 唯一；`name` 是显示名称（≤120 字）；`url` 是 R2 公开访问地址；`group` 是分组（≤16 字，缺省为“默认”）；`type` 是 MIME 类型；`size` 是字节数；`date` 只记录不显示；`zone` 是所在区域（`inner`=绿色健康小清新里，`outer`=外面，旧数据无此字段按 `inner` 处理）；`hash` 是原图内容的 SHA-256（用于去重，旧数据无此字段时按“文件名+大小”比对）。
- 图片本体不在 JSON 里，而在 R2 bucket 对应 `key` 下；`url` 由 `R2_PUBLIC_BASE` 和 `key` 拼出。手动改这个文件时**不要改 `key`/`url` 字段的对应关系**，否则页面显示的图和 R2 实际对象会对不上。
- 通过首页上传/编辑/删除即可，一般无需手动编辑。

### `data/site.json`

```json
{
  "description": "一些常用的网址，随手存在这里，也分享给你。",
  "footer": "收藏是给未来的自己留的线索。",
  "owner": "Greenapple101"
}
```

`description` 是首页那句简介，`footer` 在页脚，`owner` 是署名。站点目前没有名字（页头和浏览器标签都不写站名）；以后想加名字，可以再加回 `title` 并在 `index.html` / `app.js` 里显示。

---

## 四、项目结构

```
网址收藏/
├── index.html                 暖白浅色首页（网址/图片切换 + 左侧分类栏 + 列表/网格 + 批量栏 + 弹窗）
├── 404.html
├── data/
│   ├── links.json             网址数据（静态副本 + 后端数据源）
│   ├── images.json            图片元数据（静态副本 + 后端数据源；原图在 R2）
│   └── site.json              页面文字
├── assets/
│   ├── css/style.css          全部样式（暖白浅色主题 + 列表/网格 + 弹窗 + 响应式）
│   ├── js/app.js              网址视图：分类、列表、多选批量删除、搜索、调用 Netlify API
│   ├── js/images.js           图片视图：分组、网格、批量上传/移动/删除、直传 R2
│   └── favicon.svg
├── server/                    小后端（Netlify Functions，部署到 shicang-links.netlify.app）
│   ├── netlify.toml
│   ├── package.json
│   ├── public/index.html
│   ├── netlify/functions/links.js
│   ├── netlify/functions/images.js   图片元数据 + R2 预签名/SigV4
│   ├── netlify/functions/health.js
│   └── README.md              后端接口、环境变量、重新部署说明
├── AGENT-HANDOFF.md            给接手 Agent 的交接文档
├── README.md
├── .gitignore
└── .nojekyll / robots.txt
```

- 前端 API 地址写在 `assets/js/app.js` 顶部的 `API_BASE`（当前为 `https://shicang-links.netlify.app/api`）；也可以用 `window.SHICANG_API_BASE` 覆盖（本地开发用）。
- 后端部署信息、环境变量和重新部署命令见 [server/README.md](server/README.md)。

---

## 五、本地预览

页面用 `fetch()` 读取数据，不能直接双击 `index.html`，需要起一个本地静态服务器：

```powershell
cd "E:\网址收藏"
python -m http.server 8080
```

打开 <http://localhost:8080/>。本地预览时点“添加网址”同样会调用线上的 Netlify API 并写入真实仓库。

> 只在本地想试后端：在 `server` 目录运行 `netlify dev`；前端用 `window.SHICANG_API_BASE` 指向本地地址即可。

---

## 六、部署与维护

- **前端**：仓库 `Greenapple101/Greenapple101.github.io`，`main` 分支根目录由 GitHub Pages 发布，已强制 HTTPS。推送到 `main` 自动重新构建（通常 1 分钟内）。
- **后端**：Netlify 项目 `shicang-links`（团队 Greenapple101’s team），发布地址 <https://shicang-links.netlify.app>。在 `server` 目录执行 `netlify deploy --prod` 重新部署。`GITHUB_TOKEN` 已设为 production secret（只存在 Netlify 服务端）。
- **健康检查**：打开 <https://shicang-links.netlify.app/api/health>，应返回 `"ok":true`、`"configured":true`。
- 配额：GitHub Pages 免费；Netlify Functions 免费额度对个人收藏站足够。Cloudflare R2 免费额度 10 GB/月存储、出口流量免费；图片直传不消耗 Netlify 带宽。
- 图片功能依赖 `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_ENDPOINT` / `R2_PUBLIC_BASE` 四个环境变量（在 Netlify 后台配置为 secret）和 R2 bucket 的 CORS 规则；详见 [server/README.md](server/README.md)。`health` 接口的 `images.configured` 可确认是否已配好。
- 当前是公开可写，请留意这一点；如需访问口令或更严格的保护，可以再加。
