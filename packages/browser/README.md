# 浏览器工具（browser）

让 DeepSeek Harness 的模型在主机上操作真实的 Chromium，适合需要 JavaScript、登录态、表单交互或视觉确认的网页任务。

这是纯 Host 插件，不提供客户端界面；浏览器进程由插件自己管理，不依赖也不接管 DSH 侧栏浏览器。

## 功能

- 打开页面并默认复用同站标签；列出、选择、关闭标签；可显示独立的 Chrome 窗口。
- 用 ARIA 快照观察主页面与全部 iframe（含 Shadow DOM），或按目标读取文本、HTML、属性、输入值与位置。
- 基于最新快照定位元素，执行点击、输入、按键、勾选、选择、悬停、滚动、拖拽等操作，支持等待导航；页面脚本求值默认允许，可用配置关闭。
- 截图（整页或元素）、列出并保存下载、处理 JavaScript 对话框、录制 WebM（可附带操作 DSL）。
- 目的地策略：`allowPrivateNetwork` 默认 `loopback`（只允许 localhost/127.0.0.1/::1）；`all` 放行私有地址但仍拒绝云元数据；`none` 拒绝所有非公网目的地。所有 HTTP(S)/WebSocket 请求经请求层检查和本地策略代理解析并固定到已校验 IP，覆盖重定向、子资源、fetch、iframe、下载、弹窗；文件 URL 另由 `allowFileUrls` 控制。
- 截图、下载、录制与可选的 Cookie 状态保存在会话工作区的 `.dsh-browser/`。

注册十个模型工具：`browser_open`、`browser_tabs`、`browser_snapshot`、`browser_read`、`browser_act`、`browser_capture`、`browser_dialog`、`browser_download`、`browser_record`、`browser_view`。

## 配置

可在 profile 的 `cordis.patch.yml` 中用 `id: browser-tools` 覆盖配置。常用项：`browserPath` / `channel`（不填则自动寻找本机 Chrome、Edge 或 Chromium）、`headed`、`viewport`、`allowPrivateNetwork`、`allowFileUrls`、`allowEvaluate`、`outputDir`、各阶段超时、空闲关闭、下载上限与 `recording.enabled`。

## 要求与限制

- 需要本机已安装的 Chrome、Edge 或 Chromium；插件不下载浏览器。`file:` URL 默认禁止。
- 录制 WebM 额外需要 Playwright 的 ffmpeg（`node node_modules/playwright-core/cli.js install ffmpeg`）；缺少它只影响录制。
- 不能列出或接管 DSH 侧栏浏览器的标签，`browser_view` 显示的是独立 Chrome 窗口；也不提供侧栏内嵌界面。
- 截图返回工作区文件路径，不产生内联图片附件；原生 `<select>` 弹层用 `select` 动作选择；暂不提供文件上传。
- 录制会在新上下文中重新打开当前标签 URL，页面内存中的表单状态不会带入录制。页面内容对模型而言是不可信数据。

## 安装

在包目录执行 `npm install` 安装唯一的运行时依赖 `playwright-core`，再用 DSH 插件管理器添加本目录（或按[仓库 README](../../README.md) 安装）。Windows 上也可运行 `pwsh -File install.ps1 -Profile desktop`。重启 Host 后会出现 `browser_*` 工具。
