# 拾藏 · 图片与网址的小小收藏柜

一个公开的、静态的个人收藏站：把喜欢的图片和舍不得删的网址放在一起，随时可以打开看看。

- 线上地址：<https://greenapple101.github.io/>
- 管理入口：<https://greenapple101.github.io/edit.html>
- 托管方式：GitHub Pages（免费、自动 HTTPS，**不需要电脑一直开着**）

---

## 一、日常怎么添加图片或网址（推荐）

打开管理入口 <https://greenapple101.github.io/edit.html>，第一次使用需要粘贴一个 GitHub 访问令牌（之后这个浏览器会记住）：

1. 登录 GitHub 账号 `Greenapple101`，打开新建 Fine-grained personal access token 页面：  
   <https://github.com/settings/personal-access-tokens/new>
2. Token name 随便填（比如 `shicang-editor`），Expiration 选一个期限。
3. Resource owner 选 `Greenapple101`；Repository access 选 **Only select repositories**，只勾 `Greenapple101.github.io`。
4. Repository permissions → **Contents** 设为 `Read and write`（Metadata 会自动变成 Read-only）；其余权限保持 No access。
5. 点 Generate token，复制 `github_pat_` 开头的令牌，粘贴到管理页，点“连接 GitHub”。

连上之后：

- **添加收藏**：点右上角“添加收藏”，选“图片”或“网址”，填标题/描述/标签，保存即可。
  - 图片会在浏览器里自动压缩后再上传（长边最大 1600px，优先转成 WebP），原图不会被改动；GIF 保留原图（上限 4 MB）。
  - 新收藏会放在列表最前面；没有排序功能，想调整顺序可以直接改 `data/items.json` 里条目的先后。
- **编辑 / 删除**：每一条收藏右侧都有“编辑”“删除”按钮。删除图片时，如果图片文件已不被其他收藏使用，会顺手清理掉。
- **站点设置**：可以改站名、大标题、描述、页脚寄语和署名。
- **刷新**：如果你在别的设备或 GitHub 网页上改过内容，点“刷新”重新读取。
- **退出**：清除当前浏览器里保存的令牌。

保存后是直接提交到 GitHub 仓库，通常 **30–60 秒**后网站自动更新；偶尔会慢一些。

### 关于令牌的安全

- 令牌只保存在**当前浏览器**的 `localStorage` 里，不会写进网站、仓库或任何其他服务器；所有请求只发往 `api.github.com`。
- 建议使用 fine-grained 令牌，只授权这一个仓库的 Contents 读写，并设置有效期。
- 不要在公共电脑上勾选记住登录；用完点“退出”。如果令牌泄露，立刻到 GitHub 撤销并重新生成。
- 网站是公开的，**不要上传隐私图片或不想公开的内容**。

### 管理页连不上 GitHub 怎么办

如果连接时提示“连不上 GitHub API”或“登录已失效”，按下面顺序排查：

1. 检查网络是否正常；广告拦截器、隐私插件或企业网络策略可能会拦截对 `api.github.com` 的请求，可以临时关闭后重试。
2. 如果这台电脑的 `hosts` 文件把 `api.github.com` 指向了 `127.0.0.1`（部分本地代理、加速工具或开发环境会这样做），浏览器会把它当成“本地网络请求”而拦截。**换用手机流量或其他电脑打开管理页通常就能解决**，网站本身的访问不受影响。
3. 令牌过期或权限不足时，到 GitHub 重新生成一个 fine-grained 令牌（只需本仓库 Contents 读写），再粘贴进来。
4. 刷新页面会重新读取仓库里的最新内容；如果刚好在别处改过文件，先点“刷新”再操作。

> 图片上传和保存都是浏览器直接请求 `api.github.com`，不经过本站或任何第三方中转服务器。

---

## 二、站点结构与手动修改

```
├── index.html                 首页（公开）
├── edit.html                  管理页（入口公开，但没有令牌不能修改任何东西）
├── 404.html                   404 页面
├── data/
│   ├── site.json              站点文字：站名、标题、描述、寄语、署名
│   └── items.json             收藏列表（图片 + 网址）
├── assets/
│   ├── css/                   base.css（共用）、site.css（首页）、edit.css（管理页）
│   ├── js/                    shared.js、site.js、edit.js、config.js
│   ├── images/                图片文件（示例插画 + 你以后上传的图片）
│   ├── favicon.svg / apple-touch-icon.png / og.png
└── README.md
```

### `data/items.json`

一个数组，**数组顺序就是首页展示顺序**。两种条目：

```json
{
  "id": "morning-hills",
  "type": "image",
  "title": "晨雾山谷",
  "description": "雾还没散，山已经醒了。",
  "image": "assets/images/morning-hills.svg",
  "width": 1200,
  "height": 1500,
  "tags": ["风景", "插画"],
  "date": "2026-12-18",
  "url": "https://example.com/source"
}
```

```json
{
  "id": "github",
  "type": "link",
  "title": "GitHub",
  "url": "https://github.com",
  "description": "全世界最大的代码仓库。",
  "tags": ["工具", "代码"],
  "date": "2026-12-17"
}
```

- `id` 必须唯一；`type` 只能是 `image` 或 `link`。
- 图片：`image` 填站内相对路径（如 `assets/images/xxx.webp`）或 https 图片地址；`width`/`height` 用于排版时预留比例，可省略；`url` 可选，填了会在灯箱显示“查看来源”。
- 网址：`url` 必须以 `https://` 或 `http://` 开头。
- `tags` 是字符串数组；首页会自动汇总所有标签用于筛选。
- `date` 格式 `YYYY-MM-DD`，只用于展示。
- 手工新增图片时，把图片文件放进 `assets/images/`，再在 `items.json` 里加一条即可。

### `data/site.json`

```json
{
  "title": "拾藏",
  "latin": "SHICANG",
  "kicker": "我的小小收藏柜",
  "heroLead": "把喜欢的，",
  "heroAccent": "收进来。",
  "description": "显示在名字下方和搜索引擎里的介绍。",
  "footer": "收藏是给未来的自己留的线索。",
  "owner": "Greenapple101"
}
```

也可以直接在管理页“站点设置”里改。

### `assets/js/config.js`

只有仓库名、分支和文件路径等公开配置；**没有任何密钥**。以后如果改仓库名或默认分支，改这里即可。

---

## 三、本地预览

因为首页通过 `fetch()` 读取 JSON，不能直接双击 `index.html`（`file://` 会被浏览器拦截），需要起一个本地静态服务器：

```powershell
cd shicang-site
python -m http.server 8080
```

然后打开 <http://localhost:8080/>。管理页：<http://localhost:8080/edit.html>。

> 管理页操作的是 GitHub 上的真实仓库数据，本地预览时同样会提交到线上仓库。

---

## 四、部署说明（GitHub Pages）

- 仓库：`Greenapple101/Greenapple101.github.io`（公开）
- 发布分支：`main` 分支根目录
- 已包含 `.nojekyll`，避免 Jekyll 处理静态文件
- 每次推送到 `main` 会自动触发 Pages 重新构建；也可以在仓库 Actions / Settings → Pages 里查看构建状态

如果以后想换成自己的域名：仓库 Settings → Pages → Custom domain，然后按提示配置 DNS 即可；不换就一直使用免费子域名。

### 免费额度与注意事项

- GitHub Pages 对公开仓库免费；建议仓库体积保持在 1 GB 以内、月流量 100 GB 以内（个人收藏站通常远远用不到）。
- 国内部分网络访问 `github.io` 可能较慢或偶尔不稳定；如遇到，可以换用自定义域名或 Cloudflare Pages 等静态托管，站点文件本身就是纯静态的，迁移很容易。
- 仓库是公开的，图片也公开可访问；不想要的图片请及时从仓库删除（管理页删除会连同未被引用的图片一起清理）。
- 示例收藏（6 张 SVG 插画、7 个网址）只是演示，可以随时在管理页里删掉换成你自己的内容。
