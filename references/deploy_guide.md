# 公网免费 HTTPS 部署与常见故障备忘（Deploy Guide）

## 1. 推荐方案：GitHub Pages（免费、永久、个人可控、HTTPS）

适合长期反复使用和后续持续迭代，iPad / 手机开流量可直连，且访问者数据各自保存在自己设备本地（天然支持多人各自刷题互不干扰）。

### 标准部署步骤
1. 在个人 GitHub 账号下为该科目创建公开仓库（如 `<username>/<subject>-quiz`）。
2. 将 `web_app/` 内全部文件（含 `index.html`、`style.css`、`app.js`、`site.config.js`、`questions.js`、`knowledge.js`、`manifest.json`、`icon.svg`）推到 `main` 分支根目录，并放入空文件 `.nojekyll` 避免 Jekyll 处理报错。
3. 开启 GitHub Pages（Source = `main` / `/`）：
   ```bash
   gh api -X POST repos/<owner>/<repo>/pages -f source[branch]=main -f source[path]=/
   ```
4. 轮询等待构建完成：
   ```bash
   gh api repos/<owner>/<repo>/pages/builds/latest --jq '{commit, status}'
   ```
5. 访问地址：`https://<owner>.github.io/<repo>/`。
   > **无本地 `git` 客户端时的免 `git` 推送方案**：如果环境已连接 GitHub 插件（`gh` CLI）但本机未安装 `git.exe`，可直接用 `gh repo create <owner>/<repo> --public --add-readme` 建库，再将每个文件 Base64 写入临时 JSON 并调用 `gh api -X PUT repos/<owner>/<repo>/contents/<relPath> --input payload.json` 上传全部文件（避免大文件触发 Windows 命令行长度限制），最后调用 `gh api -X POST repos/<owner>/<repo>/pages` 开启 Pages。
6. 生成终端二维码与高清 PNG：
   ```bash
   python3 scripts/generate_qr.py "https://<owner>.github.io/<repo>/" --png web_app_qrcode.png
   ```

> **关键防串台提醒**：同一 GitHub 账号下部署的所有项目页面共享同一个源（`https://<owner>.github.io`），它们的 `localStorage` 与 `IndexedDB` 位于同一域下！因此每个科目的 `site.config.js` **必须配置互不重复的 `storagePrefix`**（例如 `chem_b_v1`、`linear_algebra_v1`），否则不同科目的刷题记录会互相覆盖。

---

## 2. 备选方案：零登录 / 极速静态托管

- **腾讯云 EdgeOne Pages**：国内 4G/5G 移动流量直连极快；可将 `web_app/` 打成 zip 包（`python3 scripts/bundle_single_file.py web_app --zip web_app.zip`）后在控制台上传绑定个人账号长期托管（临时公开分享链接长期可能失效，建议绑定账号）。
- **Netlify Drop**：访问 https://app.netlify.com/drop 直接拖入 `web_app` 文件夹即可获得免费 HTTPS 链接。
- **离线单文件模式**：运行 `python3 scripts/bundle_single_file.py web_app --single-html quiz_offline.html` 可合并为单个 HTML 备用；但**不建议**在 iPad「文件 App」直接点开长期刷题（`file://` 预览沙盒可能不保留本地数据，优先使用固定 HTTPS 网址 + Safari 添加到主屏幕）。

---

## 3. 常见故障与排查清单

| 现象 | 原因 | 解决方法 |
| --- | --- | --- |
| iPad 退出后做题记录消失 | 在无痕浏览、微信/QQ 内置浏览器或「文件 App」预览中打开 | 改用 **Safari 正常模式**打开固定 HTTPS 链接，点分享 →「添加到主屏幕」，并在右上角 `⚙️ → 本地存储状态诊断` 确认 IndexedDB 与 localStorage 均为绿色可用 |
| 手机/平板刚更新完看不到新功能 | 浏览器缓存了旧版 `index.html` / `app.js` | 在网址末尾加临时参数刷新（如 `?v=2`），或下拉强刷 |
| 数学/化学公式渲染变纯文本 | 离线或 CDN 超时 | 内置纯前端兜底渲染器会自动接管常见分式、根式、上下标与希腊字母，联网后 KaTeX 会自动增强 |
| 换设备想同步进度 | 数据保存在本机浏览器中 | 旧设备点 `⚙️ → 📤 导出进度 JSON` 或 `📋 一键复制进度备份`；新设备点 `📥 导入进度 JSON` 或 `📝 粘贴备份码恢复` |
| 两门不同科目进网站后记录混在一起 | 同域部署但未改 `storagePrefix` | 修改 `site.config.js` 中 `storagePrefix` 为该科目专属前缀并重新发布 |
