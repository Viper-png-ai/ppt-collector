# PPT Collector — 浏览器扩展

一个 Chrome/Edge 扩展：检测当前网页中的 PPT / PDF 资源，一键下载，并可直接上传到你的 GitHub 仓库。

适用场景：泛微 E-Cology、学习通、WPS 在线预览、各类对象存储直链，以及任何把 PPT 以文件/直链形式加载的网页。

---

## 一、安装扩展到浏览器

1. 打开 Chrome，地址栏输入 `chrome://extensions/` 回车
2. 右上角打开 **「开发者模式」**
3. 点左上角 **「加载已解压的扩展程序」**
4. 选择本文件夹 `ppt-collector-extension`（就是包含 `manifest.json` 的这个目录）
5. 浏览器工具栏会出现 📄 图标，点它即可打开

> Edge 浏览器同理，地址是 `edge://extensions/`。

---

## 二、配置 GitHub（只需一次）

1. 在 GitHub 网页上先**新建一个仓库**（建议私有），例如叫 `ppt-collector`
2. 获取 Personal Access Token：
   - 头像 → Settings → Developer settings → Personal access tokens → Tokens (classic)
   - Generate new token → 勾选 **`repo`** 权限 → 生成并复制
3. 点扩展图标 → 切到 **「配置」** 页：
   - **Token**：粘贴 `ghp_...`
   - **用户名/Owner**：你的 GitHub 用户名（如 `Viper-png-ai`）
   - **仓库名**：刚建的仓库名（如 `ppt-collector`）
   - **分支**：留空默认 `main`
   - **保存路径前缀**：如 `ppts/`，留空存根目录
4. 点 **「保存配置」**

> 如果只想下载到本地、不上传 GitHub，可以跳过这一步。

---

## 三、抓取 PPT

1. 打开目标 PPT 页面，**登录好**，并把 PPT **翻几页**（让资源加载出来）
2. 点扩展图标 → **「抓取」** 页 → **「扫描当前页面资源」**
3. 列表会按置信度从高到低显示发现的资源：
   - 🟢 **高置信度**：签名直链、直接文件链接（成功率最高）
   - 🟡 **中**：下载接口、WPS 预览（通常可用）
   - ⚪ **低**：canvas 画布（无法直接取文件，建议用「打印 → 另存为 PDF」）
4. 选中一条，然后：
   - **「下载选中文件」** → 保存到本地
   - **「下载并上传 GitHub」** → 一步到位，成功后显示文件链接

---

## 四、工作原理（为什么能抓到）

| 通道 | 说明 |
|------|------|
| 页面扫描 | 从 `performance` 资源列表 + DOM 的 a/iframe/embed 中提取文件 URL |
| 网络捕获 | 后台用 `webRequest` 被动监听所有请求，能抓到 iframe 里加载的资源 |
| 页面内下载 | 用 `fetch(GET, credentials:'include')` 在页面上下文抓取，自带登录态 Cookie，绕过跨域和签名方法问题 |
| GitHub 上传 | 后台调用 GitHub Contents API（PUT），自动处理文件已存在时的 sha 更新 |

检测引擎采用**从具体到通用**的匹配顺序：签名直链 → 文件扩展名 → 下载接口 → WPS/Office 预览 → blob/data。这样对泛微这种"PDF 藏在下载接口后面"的场景，也能命中。

---

## 五、常见问题

**Q：扫描结果为空？**
先确认 PPT 已加载并翻过几页；再点扫描。如果是 canvas 渲染（列表会提示），本工具无法直接取源文件，请用浏览器「打印 → 另存为 PDF」。

**Q：下载报 `SignatureDoesNotMatch`（403）？**
签名 URL 绑定了请求方法。本工具统一用 GET 抓取，通常可避免；若个别站点仍失败，说明签名还绑定了自定义 Header，需在开发者工具里查看该请求的 Headers 手动补抓。

**Q：上传 GitHub 报 401 / 403？**
Token 无效或权限不足。确认 token 勾选了 `repo` 权限，且仓库名、用户名填写正确。

**Q：隐私提示？**
Token 只保存在你浏览器的扩展存储里（`chrome.storage.sync`），不会发送到任何第三方，仅用于调用 GitHub API。

---

## 六、文件结构

```
ppt-collector-extension/
├── manifest.json      # 扩展配置
├── detector.js        # 通用检测引擎（规则表）
├── content.js         # 页面注入：扫描 + 页面内下载
├── background.js      # Service Worker：网络捕获 + GitHub 上传
├── icons/icon.png     # 图标
└── popup/
    ├── popup.html     # 界面
    ├── popup.css
    └── popup.js       # 交互逻辑
```
