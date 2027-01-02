# dsh-plugins

一组面向 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 的开源插件。每个插件都是独立的 DSH profile bundle，可单独安装。

![Router Agent 主面板：项目会话画布与待确认的分叉提议](packages/router-agent/docs/screenshots/router-canvas.png)

## 插件

| 插件 | 解决的问题 | 提供的能力 |
| --- | --- | --- |
| [browser](packages/browser) | 模型需要自己查看并操作真实网页，而不只是读取文本 | 在 Host 用 Playwright 驱动本机 Chromium：导航与标签管理、跨 iframe 的 ARIA 快照、点击输入、截图、对话框与下载、WebM 录制。纯 Host，无界面。 |
| [chat-search](packages/chat-search) | 长会话里找一段内容要反复滚动 | 在当前会话已渲染的对话中即时查找、高亮和跳转；支持大小写与正则、折叠内容和流式追加；不修改对话 DOM，不进入模型上下文。 |
| [git-actions](packages/git-actions) | 写提交文案、把大量改动拆成多次提交很费事 | 用当前会话模型生成可编辑提交文案，按文件或模块分批提交，并推送当前分支；不写入会话记录，不强制推送。 |
| [mobile-quick](packages/mobile-quick) | 想用手机打开电脑上的 DSH，又不想把服务暴露到公网 | 插件自带仅限局域网的 HTTP 网关：一次性配对链接与二维码、手机独立会话，转发页面、API 与 WebSocket；不依赖 `dsh-mobile`。HTTP 明文，仅限可信局域网。 |
| [notification](packages/notification) | 后台任务完成或等待确认、回答时容易错过 | Windows 系统通知，以不同提示音区分完成与待处理，点击通知回到对应会话。 |
| [router-agent](packages/router-agent) | 项目上下文散落在多个会话，长会话继续接任务会变慢、易退化 | 项目级 Router：索引会话与上下文占用，把任务继续到已有会话、在轮次边界分叉或新建会话；压缩过多且占用仍高的会话自动停止派发新任务。 |
| [sticky-notes](packages/sticky-notes) | 临时想法和待办散落在对话里，切换会话或项目就找不到 | 全局随手便签：任意项目与会话上方显示多张彩色卡片，也可从左侧「便签」入口打开独立主面板集中管理；可拖拽或用方向键移动，拖动缩放柄或用方向键调整大小并保存，支持主题色、自定义颜色与简易富文本；内容按用户保存在本机 DSH 数据目录，不进入模型上下文。 |
| [sticky-wall](packages/sticky-wall) | 想把想法摊在一面固定网格上看，又不想挡住对话区 | 独立「便签墙」面板：4×4 网格，卡片默认 1×1、最大 2×2，可编辑标题、正文、预设/自定义颜色与倾角，点击进入编辑并带反馈动效，拖拽重排并自动挪开被挡卡片；数据单独保存在用户目录，不进入模型上下文。 |
| [theme](packages/theme) | 长时间看界面刺眼，明暗切换麻烦 | 明暗两套低蓝光护眼配色，加独立的深浅色快捷切换；护眼不改已保存的明暗偏好。 |
| [token-speed](packages/token-speed) | 生成变慢时不知道是哪一轮、哪一步慢 | 贯穿整个会话的输出速度趋势，按轮给出加权均速、输出 token、解码时长与峰值，并过滤时间戳异常造成的假峰值。 |
| [usage-stats](packages/usage-stats) | 不知道 token 花在哪里、缓存命中如何 | 跨全部会话的用量统计：今日与累计 token、缓存命中率、年度热力图、每日趋势、按模型明细；只读本地日志。 |

其中 [router-agent](packages/router-agent) 提供项目级路由：RA 是只挂载四个 `ra_*` 工具的受限预设，只读索引并提交提议；Host 在用户确认后把任务续发到已有会话、在轮次边界分叉或新建会话，并可用原生上下文压力与压缩记录阻止向退化会话继续派发。更多界面截图、设计边界与同仓库插件分工见 [router-agent README](packages/router-agent/README.md)。

## 安装

要求已安装 DSH 和 Node.js 22+；`browser` 是纯 Host 插件，其余插件需要 Web 客户端（桌面版或 `dsh web`）。个别插件的版本与平台要求见各自 README。

每个包都可以用 DSH 插件管理器以本地目录安装：

1. 在包目录执行 `npm install`（有运行时依赖的包需要）。
2. 用插件管理器添加该目录，它会完成 profile 的依赖、bundle 登记和模块链接。
3. 重启 Host；带客户端界面的插件再刷新一次 Web 页面。

手工安装时，在 profile 的 `package.json` 中以 `link:` 声明依赖并加入 `dsh.profile.bundles`，同时保证 profile 的 `node_modules` 能解析到包名。包名以各包的 `package.json` 为准：`browser` 是 `@local/dsh-plugin-browser`，`router-agent` 是 `dsh-router-agent`，其余是 `dsh-plugin-*`。Windows 上 `browser` 也可以运行 `pwsh -File packages/browser/install.ps1 -Profile desktop`。

## 开发与测试

改动界面、交互或文案前先读 [AGENTS.md](AGENTS.md)（项目规范）。

运行测试前先在对应包目录执行 `npm install`。单包测试用 `npm test`；全部插件用根目录的 `node scripts/test-all.mjs`。修改 `router-agent` 的客户端源码后需要 `npm run build`。

若沙箱禁止 `node:test` 启动子进程，可设置 `NODE_TEST_FLAGS=--experimental-test-isolation=none` 再运行测试脚本。

`browser` 的部分契约测试依赖 DSH 提供的 `@deepseek-ai/cordis`、`@deepseek-ai/dsh-tools`，录制相关用例还需要 Playwright ffmpeg；缺少这些环境依赖时这些用例无法运行，其余单元测试不受影响。

## 数据与隐私

`sticky-notes`、`sticky-wall`、`usage-stats`、`theme`、`notification`、`chat-search` 和 `token-speed` 不发起外部请求，也不影响模型上下文。`sticky-notes` 只把便签保存在本机用户目录的 `~/.dsh/storages/sticky-notes/notes.json`，`sticky-wall` 保存在 `~/.dsh/storages/sticky-wall/wall.json`，都不随项目或会话变化；`router-agent` 会把脱敏后的本地会话摘要交给所选模型，并把索引、提议、派发记录写到项目根目录的 `.dsh_RA/`；`git-actions` 只把仓库变更摘要与差异片段发给当前模型提供方；`browser` 打开的页面可以发起网络请求；`mobile-quick` 只监听局域网 IPv4。具体说明见各插件 README。

## 许可证

[MIT](LICENSE) © 2026 fakeNihilist。`router-agent` 保留自身的 MIT 版权声明：[packages/router-agent/LICENSE](packages/router-agent/LICENSE)。
