# dsh-plugins

一组面向 **[DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness)** 的开源插件：让模型自己操作浏览器、在会话内查找、统计 Token 用量、给 Web 界面换上护眼配色并一键切换明暗、点击一次生成局域网手机配对链接与二维码，把任务路由到更合适的会话，在任务完成或等待确认时弹出桌面通知，以及在顶部右侧入口打开浮动面板来查看分支信息、分批提交并上传 Git。

*Plugins for DeepSeek Harness (DSH) — [English below](#english).*

---

## 中文

*[English](#english) · 本仓库以中文为主，英文版见文末。*

每个插件都是一个独立的 DSH profile bundle，可以单独安装，彼此之间不共享代码或运行时状态。

### 插件列表

| 包 | 形态 | 说明 |
| --- | --- | --- |
| [`browser`](packages/browser) | Host，`browser_*` 工具 | 通过 Playwright 驱动真实 Chromium：打开页面、读取 ARIA 树、点击/输入、截图、处理对话框与下载、录制 WebM。纯 Host 插件，没有客户端 UI。 |
| [`chat-search`](packages/chat-search) | Host + Web 客户端 | 会话内查找：在会话头部打开查找栏，边输入边高亮已渲染对话中的匹配并逐个跳转，不修改对话 DOM。 |
| [`theme`](packages/theme) | 纯 Web 客户端 | 护眼配色与深浅色快捷切换合二为一：一个插件提供两个独立按钮——护眼主题开关启停墨绿灰/暖米白两套低蓝光配色，深浅切换按钮翻转已保存的明暗偏好；禁用插件即同时移除配色层与两个按钮。 |
| [`router-agent`](packages/router-agent) | Host + Web 客户端 + Agent preset | 项目级路由代理：把任务路由到已有会话、在轮次边界分叉，或开启全新会话。画布展示会话与轮次，Router 只读索引并提交提议，确认后由 Host 派发。 |
| [`notification`](packages/notification) | Host + Web 客户端 | Windows 桌面消息通知：任务完成、等待确认或等待回答时弹出系统通知，两种场景提示音不同；点击通知经本机协议回传并打开对应会话（窗口隐藏时同时唤回）。 |
| [`usage-stats`](packages/usage-stats) | Host + Web 客户端 | 跨全部会话的 Token 用量统计：当日/累计 Token、缓存命中率、一年活动热力图、每日趋势、按模型明细。只读本地会话日志，数据不出本机。 |
| [`mobile-quick`](packages/mobile-quick) | Host + Web 客户端 | 独立局域网一键手机访问：点击侧栏「手机扫码」，由插件自带 HTTPS 网关生成一次性配对链接与二维码，手机兑换独立会话后访问 DSH；不依赖 `dsh-mobile`，不开放远程通道。 |
| [`git-actions`](packages/git-actions) | Host + Web 客户端 | Git 提交与上传面板：会话顶部右侧一个 Git 入口，在会话面板下方打开独立浮动面板。展示分支、上游与 HEAD；提供「提交/上传、分批/一批、中文/英文」三组参数，显示 loading、可编辑提交信息与提交结果。「分批」按文件/模块拆成多次提交；上传在确认后逐批提交并推送当前分支，工作区干净时直接推送现有提交。生成沿用当前会话模型、不写入会话记录；推送不强制、不覆盖远程。 |

### 环境要求

- 已安装并可用的 DeepSeek Harness，至少有一个 profile。
- Node.js 22 或更新版本（browser 插件基于 Node 24 开发；router-agent 要求 `^24.22.3 || >=26.13.1`，对应 DSH `0.3.0-rc.3` 及以上）。
- 仅 **browser** 需要：本机已安装 Chrome、Edge 或 Chromium（插件不会下载浏览器）；需要 WebM 录制时还要 Playwright 的 ffmpeg。
- 仅 **chat-search** / **theme** / **router-agent** / **usage-stats** / **notification** / **mobile-quick** / **git-actions** 需要：Web 客户端（桌面版或 `dsh web`）。
- 仅 **router-agent** 需要：DSH `>=0.3.0-rc.3 <0.4.0-0`（它还会注册 `router` Agent preset）。
- 仅 **mobile-quick** 需要：可用的私有 IPv4 局域网且手机与电脑处于同一网段；不依赖 `dsh-mobile`，首次监听时可能需要允许系统防火墙的专用网络访问。
- 仅 **git-actions** 需要：DSH `^0.3.0-rc.4`，本机已安装 Git（在 `PATH` 中），会话使用本地工作目录；上传前需已有非交互可用的 Git 凭据（凭据助手或 SSH key）。

### 安装

每个包都是一个 DSH profile bundle。安装一个插件要做四件事：

1. 让 profile 能解析到这个包；
2. 把它加入 `dsh.profile.bundles`；
3. 让它自带的 `cordis.patch.yml` 插入对应的 Cordis 组件；
4. 重启 Host（带客户端的插件还需要刷新一次 Web 页面）。

#### 1. 克隆仓库

```powershell
git clone https://github.com/fakeNihilist/dsh-plugins.git
```

#### 2. 把包加进 profile

编辑 `<DSH_HOME>/profiles/<profile>/package.json` —— 默认 profile 是 `desktop`，`DSH_HOME` 通常是 `~/.dsh`：

```jsonc
{
  "dependencies": {
    "@local/dsh-plugin-browser": "link:D:/code/dsh-plugins/packages/browser",
    "dsh-plugin-chat-search": "link:D:/code/dsh-plugins/packages/chat-search",
    "dsh-plugin-usage-stats": "link:D:/code/dsh-plugins/packages/usage-stats",
    "dsh-plugin-theme": "link:D:/code/dsh-plugins/packages/theme",
    "dsh-router-agent": "link:D:/code/dsh-plugins/packages/router-agent",
    "dsh-plugin-notification": "link:D:/code/dsh-plugins/packages/notification",
    "dsh-plugin-mobile-quick": "link:D:/code/dsh-plugins/packages/mobile-quick",
    "dsh-plugin-git-actions": "link:D:/code/dsh-plugins/packages/git-actions"
  },
  "dsh": {
    "profile": {
      "bundles": [
        "@deepseek-ai/dsh-base",
        "@deepseek-ai/dsh-web-app",
        "@local/dsh-plugin-browser",
        "dsh-plugin-chat-search",
        "dsh-plugin-usage-stats",
        "dsh-plugin-theme",
        "dsh-router-agent",
        "dsh-plugin-notification",
        "dsh-plugin-mobile-quick",
        "dsh-plugin-git-actions"
      ],
      "patchReload": "live"
    }
  }
}
```

路径按你的实际情况调整；不需要的插件删掉即可。browser 插件保留历史包名 `@local/dsh-plugin-browser`，router 插件沿用 `dsh-router-agent`，其余使用普通的 `dsh-plugin-*` 名字。所有包都设置了 `"private": true` —— 它们从 checkout 安装，不发布到 npm。

#### 3. 让 profile 能解析到这个包

`link:` 只记录路径，包仍然要出现在 profile 的 `node_modules` 里。通过 DSH 插件管理器安装时它会自动处理；如果是手动 checkout，就自己创建链接：

```powershell
$profileRoot = Join-Path $env:USERPROFILE '.dsh\profiles\desktop'
$nodeModules = Join-Path $profileRoot 'node_modules'
New-Item -ItemType Directory -Force $nodeModules | Out-Null

New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-plugin-chat-search') `
  -Target 'D:\code\dsh-plugins\packages\chat-search'
New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-plugin-usage-stats') `
  -Target 'D:\code\dsh-plugins\packages\usage-stats'
New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-plugin-notification') `
  -Target 'D:\code\dsh-plugins\packages\notification'
New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-plugin-theme') `
  -Target 'D:\code\dsh-plugins\packages\theme'
New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-router-agent') `
  -Target 'D:\code\dsh-plugins\packages\router-agent'
New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-plugin-mobile-quick') `
  -Target 'D:\code\dsh-plugins\packages\mobile-quick'
New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-plugin-git-actions') `
  -Target 'D:\code\dsh-plugins\packages\git-actions'
```

```bash
# macOS / Linux
ln -s /path/to/dsh-plugins/packages/chat-search "$HOME/.dsh/profiles/desktop/node_modules/dsh-plugin-chat-search"
ln -s /path/to/dsh-plugins/packages/usage-stats "$HOME/.dsh/profiles/desktop/node_modules/dsh-plugin-usage-stats"
ln -s /path/to/dsh-plugins/packages/notification "$HOME/.dsh/profiles/desktop/node_modules/dsh-plugin-notification"
ln -s /path/to/dsh-plugins/packages/theme "$HOME/.dsh/profiles/desktop/node_modules/dsh-plugin-theme"
ln -s /path/to/dsh-plugins/packages/router-agent "$HOME/.dsh/profiles/desktop/node_modules/dsh-router-agent"
ln -s /path/to/dsh-plugins/packages/mobile-quick "$HOME/.dsh/profiles/desktop/node_modules/dsh-plugin-mobile-quick"
ln -s /path/to/dsh-plugins/packages/git-actions "$HOME/.dsh/profiles/desktop/node_modules/dsh-plugin-git-actions"
```

browser 插件自带安装脚本，会完成它自己那一步（包括创建 `node_modules/@local` junction 和跑契约测试）：

```powershell
pwsh -File packages/browser/install.ps1 -Profile desktop
```

#### 4. 重启

重启 Host（或新开一个会话），`browser_*` 工具才会出现。`chat-search`、`theme`、`router-agent`、`usage-stats`、`notification`、`mobile-quick` 与 `git-actions` 还带有 Web 客户端 bundle：重启后再刷新一次浏览器窗口。

各包的配置项、用法和排错见它们自己的 README：

- [`packages/browser/README.md`](packages/browser/README.md)
- [`packages/chat-search/README.md`](packages/chat-search/README.md)
- [`packages/theme/README.md`](packages/theme/README.md)
- [`packages/router-agent/README.md`](packages/router-agent/README.md)
- [`packages/notification/README.md`](packages/notification/README.md)
- [`packages/usage-stats/README.md`](packages/usage-stats/README.md)
- [`packages/mobile-quick/README.md`](packages/mobile-quick/README.md)
- [`packages/git-actions/README.md`](packages/git-actions/README.md)

### 开发

仓库根目录没有依赖：每个包都是自成一体的。在包目录里开发，只有要跑测试时才需要安装该包的开发依赖。

```powershell
# 依次跑每个包的测试（Node.js 测试运行器）
node scripts/test-all.mjs

# 只跑单个包
cd packages/chat-search
npm test
```

有些沙箱禁止 `node:test` fork 子进程所需的管道。这种情况下改用 in-process 方式跑：

```powershell
$env:NODE_TEST_FLAGS = '--experimental-test-isolation=none'
node scripts/test-all.mjs
```

browser 插件的契约测试与 smoke 测试还需要真实的 DSH 环境（提供 `@deepseek-ai/dsh-tools`、`@deepseek-ai/cordis`）以及启动 Chromium 的权限；受限沙箱里会报 `browser_unavailable` 或 `ERR_MODULE_NOT_FOUND`。具体命令见该包的 README。

### 仓库结构

```
dsh-plugins/
├─ packages/
│  ├─ browser/          # browser_* 工具（纯 Host）
│  ├─ chat-search/      # 会话内查找（Host + Web 客户端）
│  ├─ theme/            # 护眼配色与深浅色切换（纯 Web 客户端）
│  ├─ router-agent/     # 项目级路由代理（Host + Web 客户端 + preset）
│  ├─ notification/     # 桌面消息通知（Host + Web 客户端）
│  ├─ usage-stats/      # Token 用量仪表盘（Host + Web 客户端）
│  ├─ mobile-quick/     # 独立局域网一次性配对与一键手机扫码（Host + Web 客户端）
│  └─ git-actions/      # 顶部右侧入口 + 右侧独立 Git 面板：分支信息、分批提交、可选中英文文案与上传（Host + Web 客户端）
├─ scripts/
│  └─ test-all.mjs      # 依次跑每个包的测试
├─ LICENSE
└─ package.json         # workspace 根，无依赖
```

### 隐私

- `usage-stats` 在本机读取 DSH 会话日志并渲染，不发起网络请求，数据不出本机。
- `browser` 驱动本机浏览器；它会发出什么网络请求，取决于被打开的页面。页面内容对模型而言是不可信数据。
- `chat-search` 只读取当前 Web 客户端里已经渲染的对话。
- `theme` 的护眼色层只在页面内写入 CSS 变量、开关状态存于浏览器 localStorage，不修改已保存的明暗偏好；深浅切换按钮只在点击时经主题服务写入深浅色偏好。两者都不发网络请求、不读取会话内容。
- `router-agent` 读取本机工作区与会话日志，把脱敏后的索引/任务摘要交给所选模型生成摘要或路由判断，并在项目根目录写入 `.dsh_RA` 侧车（索引、提议、派发历史）；不向其他服务发送内容。
- `notification` 只读取本机 Session 列表并生成本机系统通知，不向任何服务发送通知内容。
- `mobile-quick` 自带仅绑定私有 IPv4 的 HTTPS 网关和一次性配对认证：配对令牌、会话与上游 Cookie 只在内存中，手机仅获得独立的网关会话 Cookie；关闭或到期后界面清除链接和二维码，不开放公网或远程通道，不依赖 `dsh-mobile`。仅当前局域网 IP 的 HTTPS 证书与私钥保存在 `<DSH_HOME>/mobile-quick/tls/`。
- `git-actions` 只读取当前会话本地仓库的变更摘要、改动文件路径/状态与差异片段，生成提交文案（分批时还包括文件编号与分组所需的路径）时将这些内容发送给当前会话使用的模型提供方；不把绝对仓库路径、二进制文件、符号链接或仓库外文件发给模型。模型调用不写入会话日志，不读取对话正文。提交前核验改动路径与各路径内容指纹，只提交当前批次路径（`git commit --only`），不夹带或撤销其它已暂存内容；Git 子进程禁用终端交互提示，不保存任何 Git 凭据；上传只推送当前分支并使用本机已有凭据，永不强制推送。错误详情在显示前会移除 URL 凭据、常见 token 形态和终端控制序列。

### 许可证

[MIT](./LICENSE) © 2026 fakeNihilist

其中 `router-agent` 保留其自身的 MIT 版权声明（见 [`packages/router-agent/LICENSE`](packages/router-agent/LICENSE)）。

---

## English

*[返回中文](#中文)*

Each plugin is an independent DSH profile bundle. They can be installed separately, and they share no code or runtime state with each other. The collection drives a browser for the model, searches inside a conversation, tracks token usage, applies an eye-care palette and light/dark quick switch, generates a LAN phone pairing link and QR code in one click, routes tasks to a more suitable session, raises desktop notifications when work finishes or waits for confirmation, and adds a top-right Git entry that opens a floating panel for branch information, batched commits, optional Chinese/English commit messages, and uploads.

### Plugins

| Package | Surface | What it does |
| --- | --- | --- |
| [`browser`](packages/browser) | Host, `browser_*` tools | Drives a real Chromium through Playwright: open pages, read the ARIA tree, click/type, capture screenshots, handle dialogs and downloads, record WebM. Host-only, no client UI. |
| [`chat-search`](packages/chat-search) | Host + Web client | Find-in-conversation: a find bar in the Session header highlights matches in the rendered transcript and steps through them in place, without mutating the conversation DOM. |
| [`theme`](packages/theme) | Web client only | Eye-care palette and light/dark quick switch in one bundle with two independent buttons: an eye-care switch turns the warm low-blue palettes for both schemes on or off, and a light/dark switch flips the saved preference. Disabling the plugin removes the palette layer and both buttons. |
| [`router-agent`](packages/router-agent) | Host + Web client + agent preset | Project-level routing agent: send a task to an existing session, fork at a turn boundary, or start a clean session. A canvas shows sessions and turns; the Router only reads the index and proposes, and the Host dispatches after confirmation. |
| [`notification`](packages/notification) | Host + Web client | Windows desktop notifications: native toasts when a task finishes or a Session waits for approval or an answer, with distinct sounds; clicking a toast sends that Session back through a local protocol and opens it (restoring a hidden window as well). |
| [`usage-stats`](packages/usage-stats) | Host + Web client | Whole-corpus token usage: today/cumulative tokens, cache hit rate, a year-long activity heatmap, daily trend, and a per-model breakdown. Read-only from local session logs — nothing leaves the machine. |
| [`mobile-quick`](packages/mobile-quick) | Host + Web client | Independent one-click LAN phone access: click Mobile QR to generate a one-time pairing link and QR code from its own HTTPS gateway; the phone exchanges them for an isolated session and uses DSH without depending on `dsh-mobile` or exposing remote channels. |
| [`git-actions`](packages/git-actions) | Host + Web client | Git commit & upload panel: a Git entry at the top right of the session header opens an independent floating panel below the Session panel. It shows branch, upstream, and HEAD information and offers Commit/Upload, Batch/Single, and Chinese/English parameters, along with loading states, editable commit messages, and commit results. Batch splits changed files into multiple commits by file or module; Upload confirms those commits and pushes the current branch, or pushes existing commits directly when the tree is clean. Generation uses the current session model and never enters the session log; push never force-pushes or overwrites the remote. |

### Requirements

- A DeepSeek Harness installation with at least one profile.
- Node.js 22 or newer (the browser plugin is developed against Node 24; router-agent requires `^24.22.3 || >=26.13.1` and DSH `0.3.0-rc.3` or newer).
- **browser** only: a locally installed Chrome, Edge, or Chromium (the plugin never downloads a browser), plus Playwright's ffmpeg if you want WebM recording.
- **chat-search** / **theme** / **router-agent** / **usage-stats** / **notification** / **mobile-quick** / **git-actions** only: the Web client (desktop app or `dsh web`).
- **router-agent** only: DSH `>=0.3.0-rc.3 <0.4.0-0` (it also registers the `router` agent preset).
- **mobile-quick** only: a working private-IPv4 LAN with the phone on the same subnet. It does not depend on `dsh-mobile`; the first listen may require allowing private-network access through the system firewall.
- **git-actions** only: DSH `^0.3.0-rc.4`, a local Git installation on `PATH`, and a session using a local working directory; pushing needs non-interactive Git credentials already configured (credential helper or SSH key).

### Install

Every package is a DSH profile bundle. Installing one means four things:

1. make the package resolvable from the profile,
2. add it to `dsh.profile.bundles`,
3. let its bundled `cordis.patch.yml` insert its Cordis component,
4. restart the Host (and reload the Web client for the client-side plugins).

#### 1. Clone the repository

```powershell
git clone https://github.com/fakeNihilist/dsh-plugins.git
```

#### 2. Add the package to the profile

Edit `<DSH_HOME>/profiles/<profile>/package.json` — the default profile is `desktop`, and `DSH_HOME` is usually `~/.dsh`:

```jsonc
{
  "dependencies": {
    "@local/dsh-plugin-browser": "link:D:/code/dsh-plugins/packages/browser",
    "dsh-plugin-chat-search": "link:D:/code/dsh-plugins/packages/chat-search",
    "dsh-plugin-usage-stats": "link:D:/code/dsh-plugins/packages/usage-stats",
    "dsh-plugin-theme": "link:D:/code/dsh-plugins/packages/theme",
    "dsh-router-agent": "link:D:/code/dsh-plugins/packages/router-agent",
    "dsh-plugin-notification": "link:D:/code/dsh-plugins/packages/notification",
    "dsh-plugin-mobile-quick": "link:D:/code/dsh-plugins/packages/mobile-quick",
    "dsh-plugin-git-actions": "link:D:/code/dsh-plugins/packages/git-actions"
  },
  "dsh": {
    "profile": {
      "bundles": [
        "@deepseek-ai/dsh-base",
        "@deepseek-ai/dsh-web-app",
        "@local/dsh-plugin-browser",
        "dsh-plugin-chat-search",
        "dsh-plugin-usage-stats",
        "dsh-plugin-theme",
        "dsh-router-agent",
        "dsh-plugin-notification",
        "dsh-plugin-mobile-quick",
        "dsh-plugin-git-actions"
      ],
      "patchReload": "live"
    }
  }
}
```

Adjust the paths and remove the plugins you do not want. The browser plugin keeps its historical package name `@local/dsh-plugin-browser`, the router keeps `dsh-router-agent`, and the others use plain `dsh-plugin-*` names. All of them set `"private": true` — they are installed from a checkout, not published to npm.

#### 3. Make the package resolvable from the profile

A `link:` spec only records the path; the package still has to appear in the profile's `node_modules`. When you install through the DSH plugin manager it takes care of this. For a manual checkout, create the link yourself:

```powershell
$profileRoot = Join-Path $env:USERPROFILE '.dsh\profiles\desktop'
$nodeModules = Join-Path $profileRoot 'node_modules'
New-Item -ItemType Directory -Force $nodeModules | Out-Null

New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-plugin-chat-search') `
  -Target 'D:\code\dsh-plugins\packages\chat-search'
New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-plugin-usage-stats') `
  -Target 'D:\code\dsh-plugins\packages\usage-stats'
New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-plugin-notification') `
  -Target 'D:\code\dsh-plugins\packages\notification'
New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-plugin-theme') `
  -Target 'D:\code\dsh-plugins\packages\theme'
New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-router-agent') `
  -Target 'D:\code\dsh-plugins\packages\router-agent'
New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-plugin-mobile-quick') `
  -Target 'D:\code\dsh-plugins\packages\mobile-quick'
New-Item -ItemType Junction -Path (Join-Path $nodeModules 'dsh-plugin-git-actions') `
  -Target 'D:\code\dsh-plugins\packages\git-actions'
```

```bash
# macOS / Linux
ln -s /path/to/dsh-plugins/packages/chat-search "$HOME/.dsh/profiles/desktop/node_modules/dsh-plugin-chat-search"
ln -s /path/to/dsh-plugins/packages/usage-stats "$HOME/.dsh/profiles/desktop/node_modules/dsh-plugin-usage-stats"
ln -s /path/to/dsh-plugins/packages/notification "$HOME/.dsh/profiles/desktop/node_modules/dsh-plugin-notification"
ln -s /path/to/dsh-plugins/packages/theme "$HOME/.dsh/profiles/desktop/node_modules/dsh-plugin-theme"
ln -s /path/to/dsh-plugins/packages/router-agent "$HOME/.dsh/profiles/desktop/node_modules/dsh-router-agent"
ln -s /path/to/dsh-plugins/packages/mobile-quick "$HOME/.dsh/profiles/desktop/node_modules/dsh-plugin-mobile-quick"
ln -s /path/to/dsh-plugins/packages/git-actions "$HOME/.dsh/profiles/desktop/node_modules/dsh-plugin-git-actions"
```

The browser plugin has an installer that does its step — including the `node_modules/@local` junction and its contract tests — for you:

```powershell
pwsh -File packages/browser/install.ps1 -Profile desktop
```

#### 4. Restart

Restart the Host (or open a new session) so `browser_*` tools appear. `chat-search`, `theme`, `router-agent`, `usage-stats`, `notification`, `mobile-quick`, and `git-actions` also add a Web client bundle: reload the browser window once after the restart.

Each package README documents its own configuration keys, usage, and troubleshooting:

- [`packages/browser/README.md`](packages/browser/README.md)
- [`packages/chat-search/README.md`](packages/chat-search/README.md)
- [`packages/theme/README.md`](packages/theme/README.md)
- [`packages/router-agent/README.md`](packages/router-agent/README.md)
- [`packages/notification/README.md`](packages/notification/README.md)
- [`packages/usage-stats/README.md`](packages/usage-stats/README.md)
- [`packages/mobile-quick/README.md`](packages/mobile-quick/README.md)
- [`packages/git-actions/README.md`](packages/git-actions/README.md)

### Development

There are no root dependencies: every package is self-contained. Work inside a package directory, and install its dev dependencies only if you run its tests.

```powershell
# Every package, one after another (Node.js test runner)
node scripts/test-all.mjs

# A single package
cd packages/chat-search
npm test
```

Some sandboxes deny the child-process pipes that `node:test` uses to fork one process per test file. In that case run the runner in-process:

```powershell
$env:NODE_TEST_FLAGS = '--experimental-test-isolation=none'
node scripts/test-all.mjs
```

The browser plugin's contract tests and smoke test additionally need a real DSH environment (for `@deepseek-ai/dsh-tools`, `@deepseek-ai/cordis`) and permission to start Chromium; a restricted sandbox reports `browser_unavailable` or `ERR_MODULE_NOT_FOUND` instead. See its README for the exact commands.

### Repository layout

```
dsh-plugins/
├─ packages/
│  ├─ browser/          # browser_* tools (Host-only)
│  ├─ chat-search/      # in-conversation search (Host + Web client)
│  ├─ theme/            # eye-care palette + light/dark switch (Web client only)
│  ├─ router-agent/     # project-level routing agent (Host + Web client + preset)
│  ├─ notification/     # desktop notifications (Host + Web client)
│  ├─ usage-stats/      # token usage dashboard (Host + Web client)
│  ├─ mobile-quick/     # standalone LAN pairing gateway and one-click QR (Host + Web client)
│  └─ git-actions/      # top-right entry + independent right-side Git panel: branch info, batched commits, Chinese/English messages, upload (Host + Web client)
├─ scripts/
│  └─ test-all.mjs      # run every package's tests
├─ LICENSE
└─ package.json         # workspace root, no dependencies
```

### Privacy

- `usage-stats` reads DSH session logs on the local machine and renders them; it makes no network requests and nothing leaves the machine.
- `browser` drives a local browser; what it sends over the network is whatever the pages it is pointed at request. Page content is treated as untrusted data by the agent.
- `chat-search` only reads the rendered conversation in the current Web client.
- `theme`'s palette layer only writes CSS variables in the page and keeps its on/off choice in browser localStorage without changing the saved preference; the light/dark switch writes the preference through the theme service only when clicked. Neither makes network requests or reads session data.
- `router-agent` reads local workspaces and session logs, sends redacted summaries/tasks to the selected model for indexing or routing, and writes a `.dsh_RA` sidecar at the project root (index, proposals, dispatch history). Nothing is sent anywhere else.
- `notification` reads the local Session list and raises local operating-system notifications; notification content is never sent anywhere.
- `mobile-quick` ships its own HTTPS gateway bound to one private IPv4 address with one-time pairing and isolated sessions. Pairing tokens, sessions, and upstream cookies stay in memory; the link and QR code are cleared from the UI on close or expiry, and no public or remote channel is exposed. It does not depend on `dsh-mobile`. Only the current LAN IP's HTTPS certificate and key persist under `<DSH_HOME>/mobile-quick/tls/`.
- `git-actions` reads change summaries, changed-file paths/statuses, and diff excerpts from the current session's local repository and sends them to the model provider used by that session when generating commit messages (batch mode also sends file ids and paths for grouping); absolute repository paths, binary files, symlinks, and files outside the repository are not sent to the model. Model calls never write to the session log and do not read conversation text. Before committing, it verifies changed paths and per-path content fingerprints, then commits only the current batch (`git commit --only`) without sweeping in or unstaging other pre-staged content; Git subprocesses disable terminal prompts and store no credentials; uploading pushes only the current branch with existing local credentials and never force-pushes. Error details have URL credentials, common token shapes, and terminal control sequences removed before display.

### License

[MIT](./LICENSE) © 2026 fakeNihilist

`router-agent` retains its own MIT copyright notice (see [`packages/router-agent/LICENSE`](packages/router-agent/LICENSE)).
