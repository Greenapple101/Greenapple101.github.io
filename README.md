# 拾藏 · 网址收藏

一个很简洁的公开网址收藏页：只收网址，打开就能看；站长可以直接在首页点“添加网址”。

- 线上地址：<https://greenapple101.github.io/>
- 托管方式：GitHub Pages（免费、自动 HTTPS，不需要电脑一直开着）
- 数据文件：`data/links.json`（公开）；页面文字在 `data/site.json`

> 当前版本根据需求做了精简：只保留网址，移除了图片、管理页、标签和装饰性内容。旧版仍可在仓库的 Git 历史里找到。

---

## 一、怎么添加网址

1. 打开首页 <https://greenapple101.github.io/>，点右上角 **“添加网址”**。
2. 填网址（必填）、名称和描述（可选），点“添加”。
3. **第一次**会要求填一个 GitHub 令牌（以后这个浏览器会记住）：
   - 用账号 `Greenapple101` 打开 <https://github.com/settings/personal-access-tokens/new>
   - Token name 随便填，比如 `shicang-add-link`，选个有效期
   - Repository access → **Only select repositories** → 只勾 `Greenapple101.github.io`
   - Repository permissions → **Contents** 设为 `Read and write`（Metadata 会自动只读）
   - 生成后复制 `github_pat_…` 开头的令牌，粘贴到首页弹窗里
4. 保存后通常 **30–60 秒**全站生效（页面会先立刻显示，稍等一下别人也能看到）。

关于令牌：

- 只保存在当前浏览器的 `localStorage`，不会写进网站或仓库；请求只发往 `api.github.com`。
- 建议用 fine-grained 令牌、只给这一个仓库的 Contents 读写权限，并设置有效期。
- 在浏览器里保存过令牌时，每条网址右侧会出现“删除”按钮（鼠标移上去可见，手机上直接显示）；页脚也会出现“退出添加模式”用来清除本机令牌。
- 公共电脑用完请点“退出添加模式”。令牌泄露时，立刻到 GitHub 撤销并重新生成。
- 网站是公开的，**不要收藏不想公开的网址**（包括带私人参数的链接）。

### 普通访客

任何人都能打开首页浏览和搜索网址。没有填写令牌的访客看不到删除按钮；点击“添加网址”也会被要求先填令牌，所以只有持有令牌的人能修改内容。

### 常见问题

- **提示“连不上 GitHub”**：检查网络或广告拦截插件；如果这台设备的 `hosts` 把 `api.github.com` 指向了 `127.0.0.1`（某些本地代理/开发环境会这样做），浏览器会拦截该请求。换用手机流量或其他设备访问首页再添加即可，网站浏览本身不受影响。
- **提示“令牌权限不够 / 找不到仓库”**：确认令牌属于 `Greenapple101`，且只授权了 `Greenapple101.github.io` 的 Contents 读写。
- **提示“内容刚刚被更新过”**：在别的设备上同时改过，刷新页面后重试即可。
- **想改顺序**：数组顺序就是展示顺序，编辑 `data/links.json` 即可；新加的网址会放在最前面。

---

## 二、手动修改（可选）

### `data/links.json`

```json
[
  {
    "id": "github",
    "title": "GitHub",
    "url": "https://github.com",
    "description": "全世界最大的代码仓库，我的小站也住在这里。",
    "date": "2026-12-17"
  }
]
```

- `title` 必填；`url` 必须是 `http://` 或 `https://` 开头；`description` 可留空。
- `id` 用于删除时定位，建议唯一；`date` 只是记录，不显示。
- 顺序即首页展示顺序。

### `data/site.json`

```json
{
  "title": "拾藏",
  "heading": "网址收藏",
  "description": "一些常用的网址，随手存在这里，也分享给你。",
  "footer": "收藏是给未来的自己留的线索。",
  "owner": "Greenapple101"
}
```

`title` 是页头品牌名，`heading` 是首页大标题，`description` 是标题下那句话，`footer` 在页脚，`owner` 是署名。

仓库名、分支等配置在 `assets/js/app.js` 顶部的 `CONFIG` 里（公开信息，没有密钥）。

---

## 三、本地预览

页面用 `fetch()` 读取 JSON，不能直接双击 `index.html`，需要起一个本地静态服务器：

```powershell
cd shicang-site
python -m http.server 8080
```

打开 <http://localhost:8080/>。本地预览时点“添加网址”同样会写入真实仓库。

---

## 四、部署与文件结构

```
├── index.html              首页（列表 + 搜索 + 添加/删除）
├── 404.html
├── data/
│   ├── links.json          网址列表
│   └── site.json           页面文字
├── assets/
│   ├── css/style.css       全部样式（自动跟随系统深浅色）
│   ├── js/app.js           列表、搜索、添加/删除、GitHub API
│   └── favicon.svg
├── README.md
└── .nojekyll / robots.txt
```

- 仓库：`Greenapple101/Greenapple101.github.io`（公开）
- 发布：`main` 分支根目录，GitHub Pages（已强制 HTTPS）；每次推送到 `main` 会自动重新构建。
- 样式只有一份 `style.css`，跟随系统浅色/深色；没有图片、字体文件或第三方脚本，加载很快。
- 免费额度：GitHub Pages 对公开仓库免费；个人网址收藏的体积和流量几乎不可能碰到限制（建议仓库 <1 GB、月流量 <100 GB）。
- 国内部分网络访问 `github.io` 可能较慢或不稳定；网站是纯静态的，以后想绑自定义域名或换 Cloudflare Pages 都很容易。
