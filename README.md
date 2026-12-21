# 网址收藏

一个公开网址收藏页：只收网址，打开就能看；**添加、编辑、删除、收藏、批量操作、分类筛选、搜索都在首页直接完成，不需要任何账号或令牌**。界面为暖白底、深色字的简洁列表布局：左侧是竖排分类栏（含“★ 收藏”栏，手机端变成顶部横向滑动），右侧是搜索框和一条一条的网址列表（每条前面有勾选框）。页面暂时不显示站点名称和页头品牌，浏览器标签也不写站名，只在内容区显示当前分类标题（“全部网址”“我的收藏”或具体分类名）。

> 给接手 Agent 的完整交接说明（现状、架构、接口、部署、权限、验收清单、踩坑）见 [AGENT-HANDOFF.md](AGENT-HANDOFF.md)。

- 线上首页：<https://greenapple101.github.io/>（GitHub Pages，静态前端）
- 小后端：<https://shicang-links.netlify.app>（Netlify Functions，负责保管写入权限）
- 数据文件：仓库里的 `data/links.json`（每次修改都会自动提交到 GitHub，有版本记录）
- 健康检查：<https://shicang-links.netlify.app/api/health>

> 浏览器只跟 `shicang-links.netlify.app` 通信；**GitHub 令牌只存在服务端环境变量中**，不会出现在网页、浏览器或代码仓库里。

---

## 一、怎么用

打开首页 <https://greenapple101.github.io/>：

- **查看**：点任意一条网址的标题，在新窗口打开
- **分类筛选**：点击左侧竖排分类栏里的分类（全部 / 系统 / 工具 … / ★ 收藏，每个后面带数量）就只列出这一类；“★ 收藏”只显示被收藏的网址，和原分类互不冲突。手机端点顶部横滑的分类按钮。可以同时配合搜索使用
- **搜索**：右上角搜索框，匹配名称、描述、分类和网址
- **收藏 / 取消收藏**：点每条右侧的星标（★）；或勾选多条后点批量栏的“收藏 / 取消收藏”
- **批量操作**：勾选每条前面的方框（或用“全选本页”），批量栏会显示“已选 N 项”，可一键收藏、取消收藏或删除（删除需确认）
- **添加**：点右上角“添加网址”，填网址（必填）、选择分类（一个网址一个分类，可选已有分类或“新建分类…”）、选择“需要开 VPN 才能访问”（是 / 否，默认否）、名称和描述（可选），点“添加”
- **VPN 标记**：需要开 VPN 才能访问的网址，会在分类标签旁显示一个橙色的“需VPN”小标记；在添加 / 编辑弹窗里可以改这个选项
- **编辑**：点该条右侧的“编辑”，改完保存
- **删除**：点该条右侧的“删除”，确认后移除

保存后**立即生效**（数据先写到后端，所有人刷新页面就能看到）。修改也会同时成为 GitHub 仓库的一次提交。

### 说明

- 这是**公开增删改**：按需求没有登录/口令，任何拿到网址的人都能修改列表。适合“自己和朋友共用的小收藏夹”；请**不要把它当作受保护的后台**，也不要放怕被改的内容。
- 服务端有基础防护：只允许 `https://greenapple101.github.io` 来源修改（以及本地预览的 localhost）、仅接受 http/https 网址、标题最多 80 字、描述最多 200 字、分类最多 16 字、最多 500 条、每个 IP 每分钟最多 30 次写操作（单实例内存计数，仅降低误操作/骚扰）。
- 分类保存在每条网址的 `category` 字段里，一条网址只有一个分类；没有分类的旧数据会显示为“未分类”。
- 收藏状态保存在独立的 `favorite` 布尔字段里（旧数据没有这个字段，按未收藏处理）；一条网址可以既属于原分类、又被收藏。“★ 收藏”栏按这个字段筛选。
- 是否需要 VPN 保存在 `needVpn` 布尔字段里（旧数据没有这个字段，按不需要处理）；为 `true` 时列表在分类标签旁显示“需VPN”标记。
- 批量操作一次请求完成，只产生一次 GitHub 提交，不会逐条提交。
- 如果误删或需要回滚：到仓库的提交历史里把 `data/links.json` 恢复即可。
- 如果你以后想限制只有自己或朋友能改，可以再加一个简单的“编辑口令”。

---

## 二、它是怎么工作的

```
浏览器（极简首页，GitHub Pages）
        │  只调用 Netlify API，不带任何密钥
        ▼
Netlify Functions（server/ 目录）
  GET/POST/PUT/DELETE /api/links
  POST /api/links/batch（批量删除 / 收藏 / 取消收藏）
        │  服务端持有 GITHUB_TOKEN（Netlify 环境变量，不公开）
        ▼
GitHub 仓库 data/links.json（每次增删改一次提交）
```

- 首页首次加载时通过 `GET /api/links` 读最新列表；如果 Netlify 暂时不可用，会自动回退到 GitHub Pages 上的静态副本 `data/links.json`（只读显示）。
- 写入统一走 Netlify Functions，保证令牌不离开服务器；并发修改冲突时服务端会自动重读重试（最多 3 次）。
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
    "favorite": true,
    "date": "2026-12-17"
  }
]
```

- `title` 是显示名称，可留空（留空时自动用域名）；`url` 必须是 `http://` 或 `https://` 开头；`description` 可留空；`category` 是分类（最多 16 字，可留空，留空显示为“未分类”）；`needVpn` 是是否需要 VPN 的标记（`true` 显示“需VPN”，可留空，默认不需要）；`favorite` 是收藏标记（`true` 显示在“★ 收藏”栏，可留空，默认是未收藏）；`id` 建议唯一；`date` 只是记录，不显示。
- 首页的分类列表由当前所有网址的 `category` 自动汇总生成；在首页添加或编辑时输入的新分类，保存后就会出现在左侧分类栏里。
- 数组顺序就是首页展示顺序；首页新加的会排在最前。
- 可以通过 GitHub 网页或本地修改后推送；首页读取的是后端的最新数据，所以推送后刷新即可看到。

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
├── index.html                 暖白浅色列表首页（左侧分类栏 + 收藏栏 + 列表 + 批量操作栏 + 弹窗）
├── 404.html
├── data/
│   ├── links.json             网址数据（静态副本 + 后端数据源）
│   └── site.json              页面文字
├── assets/
│   ├── css/style.css          全部样式（暖白浅色主题 + 列表布局 + 响应式）
│   ├── js/app.js              分类/收藏筛选、列表渲染、多选批量、搜索、调用 Netlify API
│   └── favicon.svg
├── server/                    小后端（Netlify Functions，部署到 shicang-links.netlify.app）
│   ├── netlify.toml
│   ├── package.json
│   ├── public/index.html
│   ├── netlify/functions/links.js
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
- 配额：GitHub Pages 免费；Netlify Functions 免费额度对个人收藏站足够。站点很轻（没有图片、字体或第三方脚本）。
- 当前是公开可写，请留意这一点；如需访问口令或更严格的保护，可以再加。
