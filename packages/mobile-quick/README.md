# dsh-plugin-mobile-quick

DeepSeek Harness（DSH）的独立局域网一键手机访问插件：点击侧栏底部的「手机扫码」，生成一次性配对链接、二维码和有效期；手机在同一局域网内打开链接后，经**插件自带的 HTTPS 网关**访问电脑上的 DSH。

本插件不依赖 `dsh-mobile`，也不需要先安装或启用它。运行依赖只有通用的 `qrcode` 与 `selfsigned`。

## 能做什么

- **独立 LAN 网关**：Host 半边在选定的私有 IPv4 地址和端口（默认 `3443`）上启动 HTTPS 服务，不监听公网或 `0.0.0.0`。
- **一键生成**：点击侧栏「手机扫码」即生成 2 分钟有效的一次性配对链接和 SVG 二维码，同时显示在结果面板中。
- **一次性配对**：令牌只放在链接的 `#token=…` 片段中，不发送到服务器、不进入日志；手机兑换一次后立即失效。
- **独立手机会话**：配对成功写入 `__Host-dsh_quick_session` Cookie（`HttpOnly; Secure; SameSite=Strict; Path=/`），不把 DSH 桌面凭据交给手机。
- **HTTP 与 WebSocket 代理**：已配对手机的 DSH 页面、API 和 `/api/remote.mux` 实时连接都转发到 DSH 回环监听。
- **自动清理**：关闭、过期、重新生成或卸载插件都会清除界面中的旧链接和二维码；关闭面板还会调用取消路由撤销尚未兑换的一次性令牌，网关卸载时关闭所有手机会话与隧道。
- **局域网自动选卡**：优先默认路由所在的实体 Wi-Fi／以太网私有 IPv4 网卡，跳过 WSL、Hyper-V、Docker、Tailscale 等常见虚拟网卡。

## 不包含什么

- 不提供公网入口、反向代理、FRP、cpolar、Cloudflare、Tailscale 或其他远程通道。
- 不提供 `dsh-mobile` 的移动端专属布局、原生 App 配对、推送、mDNS 发现或设备管理页面。
- 不持久化配对设备或会话：DSH 重启或插件重新加载后，手机需要重新扫码配对。
- 不修改 Windows 防火墙、网卡或系统代理。第一次启动监听时若系统弹出防火墙提示，需要允许专用网络访问；否则二维码能生成，但手机可能连不上。

手机打开的是 DSH 当前的 Web 界面，在窄屏上可用但不等同于专门的移动端皮肤。

## 环境要求

- DSH Web 客户端（Desktop 或 `dsh web`），本版按 DSH `0.3.0-rc.4` 验证。
- Node.js 22 或更新版本。
- 电脑已连接到带私有 IPv4 地址的局域网（`10.0.0.0/8`、`172.16.0.0/12` 或 `192.168.0.0/16`）。
- 手机与电脑处于同一网段。网关只接受回环和所选网卡子网内的来源，不读取 `X-Forwarded-For`。
- 不需要 `dsh-mobile`。

## 使用

1. 点击侧栏底部的「手机扫码」。入口与护眼／深浅切换按钮同高，在同一行按文字长度分配宽度，较长的标签不会被其它入口挤压；展开时文字为「手机扫码」，收起时显示二维码手机图标。
2. 首次点击会启动本插件自己的 HTTPS 网关、为本机局域网 IP 生成自签名证书（ECDSA P-256）并预热 DSH 上游认证。面板加载后同时显示：
   - 有效期为 2 分钟的二维码；
   - 完整、可选取、可复制的配对链接；
   - 到期时间和剩余倒计时。
3. 手机扫描二维码或打开链接。首次访问局域网 HTTPS 地址时，浏览器会提示自签名证书不受信任；核对地址后选择继续访问。
4. 配对页读取链接片段中的一次性令牌，立即从地址栏清除，然后向网关兑换会话 Cookie 并跳转到 `/`。
5. 之后手机可以正常使用 DSH Web 界面。关掉配对页不会立即撤销会话；会话固定有效 12 小时，DSH 重启或插件卸载会提前失效。

点击「重新生成」会立即生成新的一次性令牌，并让上一个未使用的链接／二维码失效。直接关闭结果面板（关闭按钮、遮罩或 `Esc`）会请求 Host 取消尚未兑换的令牌；已经成功配对的手机不受影响。配对码在 2 分钟后过期；界面会移除旧链接和二维码。

## 网络与端口

- 自动选择规则在 [`lib/lan.js`](lib/lan.js)：只考虑非内部、非虚拟网卡的私有 IPv4 地址；若系统默认路由地址在其中则优先选择，其次偏好实体 Wi-Fi／以太网名称。
- 默认依次尝试 `3443`–`3448`，都占用时使用系统临时端口。二维码和链接始终包含实际端口。
- 监听地址是选中的局域网 IP，不是 `0.0.0.0`。
- 配对页和 API 的 `Host` 必须精确等于本次网关地址；跨站 `Origin`、`Sec-Fetch-Site: cross-site` 和缺少 `Origin` 的状态变更请求都会被拒绝。
- 网关只允许来自回环或所选网卡 CIDR 的连接。
- 切换 Wi-Fi 或地址变化后，下次点击「手机扫码」会关闭旧监听并为新地址启动网关；旧会话和 WebSocket 会失效。

## 配对与认证细节

### 管理入口

Host 半边通过 `connection.fetch.register` 注册仅 owner 可用的精确 Fetch 路由：

```text
POST /api/mobile-quick.open
body: {}
201: { pairUrl, qrSvg, expiresAt }

POST /api/mobile-quick.cancel
body: {}
200: { cancelled: true }
```

桌面浏览器只能在已登录的 owner 页面调用它。路由按需启动网关并返回配对结果；普通 HTTP / 手机网关无法直接调用这个内部 Fetch 路由。

### 一次性令牌与会话

- 配对令牌为 32 字节随机值的 base64url（43 个字符），服务端只保存其 SHA-256 摘要；默认 2 分钟过期、只能成功兑换一次，新令牌会覆盖旧令牌。
- 每个来源 IP 每分钟最多 10 次失败配对尝试，超过返回 `429 rate_limited`。
- 成功配对后生成独立的 32 字节随机会话令牌；服务端同样只保存摘要。最多保留 32 个会话，超过时淘汰最早创建的会话并立即关闭其活动流与 WebSocket；会话固定 12 小时过期。
- 会话 Cookie 名为 `__Host-dsh_quick_session`。网关每次请求校验 Cookie、`Host`、`Origin`、`Sec-Fetch-Site` 与来源网段。
- 所有配对令牌、会话、上游 Cookie 都在内存中；卸载或重启即清空。`<DSH_HOME>/mobile-quick/tls/` 只持久化当前 IP 的 HTTPS 证书和私钥（私钥在支持 POSIX 权限的平台上限制为 `0600`），不保存配对秘密。

### 代理与上游凭据

- 手机只与自己信任的网关 Cookie 交互。网关向 DSH 回环服务转发前，会丢弃手机 Cookie，换入由本机启动 URL 兑换得到的 DSH 上游 Cookie。
- 启动 URL 先尝试 `connection.authenticatedUrl(origin)`，否则读取公开的 `webserver/entry-url` 事件；URL 本身及其令牌不会写入日志或响应。上游为回环 HTTPS 时使用 TLS 请求并仅接受回环自签名证书；本版在 DSH Desktop 的默认 HTTP 回环和 HTTPS 上游上均有测试。
- 每次请求重写 `Host` 为上游回环地址、`Origin` 为上游 origin、`Sec-Fetch-Site` 为 `same-origin`，并移除 `Referer`、`Forwarded`、`X-Forwarded-*` 和 `x-dsh-quick*`。
- 上游响应中的 `Set-Cookie`、`Strict-Transport-Security` 等不会透传给手机；上游同源跳转位置会改写为相对路径，避免暴露回环 origin。
- WebSocket 升级只在有效手机会话、同源 `Origin` 和合法 `Host` 下代理；会话到期还会中止进行中的流式 HTTP 响应，并销毁对应 WebSocket 隧道。插件卸载或网关关闭会终止所有相关连接。

### 证书

第一次启动时为选中的 IP 生成自签名证书并写入 `<DSH_HOME>/mobile-quick/tls/server-cert.pem` 与 `server-key.pem`。后续启动仅当证书仍覆盖当前 IP、与私钥匹配且不在续期窗口内才复用；换 IP 或损坏时自动重新生成。该证书不会加入系统信任库，因此手机首次访问需要手动信任。

## 错误与排错

| 面板提示 | 含义与处理 |
| --- | --- |
| 插件的 Host 半边尚未加载 | 插件未启用成功或 Host 未重载。确认插件管理器中 `dsh-plugin-mobile-quick` 已启用，刷新页面后重试。 |
| 找不到可用的局域网 IPv4 地址 | 电脑没有连接到可识别的私有 IPv4 Wi-Fi／以太网，或仅剩虚拟网卡。连接局域网后重试。 |
| 无法创建本机 HTTPS 证书 | `<DSH_HOME>/mobile-quick/tls` 不可写，或证书生成失败。检查目录权限。 |
| 无法连接本机 DSH 服务 | DSH 启动 URL／上游 Cookie 交换失败。确认 DSH Web 服务正常，查看 DSH 日志。 |
| 局域网网关启动失败 | 端口均不可用或监听失败。检查端口占用和防火墙。 |
| 当前页面没有生成配对码的权限 | 操作页面不是已登录的 owner 页面，或请求被拒绝。回到已登录的 DSH 界面。 |
| 生成操作过于频繁 / 请求超时 / 配对结果无效 | 稍后重试；持续失败时检查 DSH 日志。 |
| 复制失败，请手动选择链接 | 浏览器未授予剪贴板权限；直接选中文本框里的完整链接复制。 |

手机扫码后若提示证书错误，请确认链接里的 IP 与电脑当前局域网地址一致；若一直超时，检查两台设备是否在同一网段，以及 Windows 防火墙是否允许 DSH 的专用网络入站。手机提示配对失效时，在电脑上重新点击「手机扫码」或「重新生成」。

## 安装

将 `packages/mobile-quick` 作为本地插件目录加入当前 DSH profile（插件管理器的「添加插件」/ `install_bundle`），或按仓库根目录 README 的 `link:` 方式安装。`qrcode` 与 `selfsigned` 会由包管理器随包安装。

安装或更新后若 DSH 要求重启，请先重启 Host 再刷新 Web 页面。插件不需要 `dsh-mobile` 或它的状态目录。

## 开发与测试

Host 模块位于 `lib/`：

- `auth.js`：一次性配对、限流、会话 Cookie 和摘要存储。
- `lan.js`：私有 IPv4 选择、CIDR 与来源校验、默认路由探测。
- `certificate.js`：自签名证书生成、复用与轮换。
- `upstream.js`：DSH 启动 URL 解析与上游 Cookie 交换缓存。
- `gateway.js`：HTTPS 监听、HTTP / WebSocket 反向代理、来源与头部净化。
- `pair-page.js`：手机配对静态页面与脚本。
- `errors.js`：稳定的 HTTP 错误分类。

浏览器半边 `client.js` 是无需构建的模块加载器 bundle；测试同时覆盖纯控制器、React 组件树、Host 网关真实 TLS 监听、代理 HTTP / WebSocket 以及临时端口回退。

```powershell
cd packages/mobile-quick
npm test
```

仓库根目录的 `node scripts/test-all.mjs` 也会运行本包测试。

## 隐私

- 插件不包含遥测或第三方网络请求；唯一对外监听是所选局域网 IPv4 上的 HTTPS 端口。
- 配对令牌与会话只在内存中，关闭或到期后界面清除链接和二维码；剪贴板中由用户主动复制的文本不由插件管理。
- 手机获得的是该 DSH Host 的完整受信访问，不是只读权限。只在自己可信的局域网中配对，不要把端口转发到公网。
