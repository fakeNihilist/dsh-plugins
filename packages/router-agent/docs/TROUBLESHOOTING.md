# 排障

## 侧栏没有 Router

1. 确认插件在 profile 中：
   ```bash
   dsh plugin --profile desktop why dsh-router-agent
   ```
2. `dsh --profile desktop --dump-config | grep -A5 dsh-router-agent` 应看到 Host 行和 `preset-router`。
3. 重启 Host；客户端改动刷新页面。桌面端只清 `Cache` / `Code Cache`，不要清整个用户目录。
4. 检查 Host 日志是否 `connection.fetch` 不可用；该部署下 `/api/router/*` 不会注册。

## 面板一直“正在读取项目”

- `GET /api/router/probe` 是否 401：说明 token/cookie 失效，重新打开带 token 的 URL。
- `blockers` 是否包含 `connection.fetch` / `sessionController.list`。
- 项目没有会话时 `selectedProject` 为 null，这是正常空态。

## 首次接入一直运行 / 中断

- 首次打开不会自动索引，`onboarding.status` 先为 `awaiting`；点“开始索引”才进入 `running`。点“稍后”会变成 `skipped`，仍可路由。
- `running` 时重启 Host 会从已完成的 brief 继续。
- 队列/写入失败会把状态置为 `failed`，面板显示提示条和重试；`onboarding` op（`action: retry`）也会重试（已完成的 brief 跳过）。
- 若 `summaryUseLlm` 打开但模型不可用，会走抽取式 fallback，不应阻塞。

## RA 一直没有提议

- 如果判断结束但没有待确认提议，面板显示“Router 未完成”，可重新判断、换 Router 模型或取消任务；也可以选中节点手动派发。
- 自动执行开启时，追问策略默认仍是“保留追问”，不会强行替用户选择；可在设置中改为“采用首个建议”或“交给 RA 判断”。

## RA 说没有会话 / 工具返回 lossless JSON 错误

- 检查 RA preset 是否真的加载了 `router-tools`：
  开发配置下调用 `debugAgent`，工具应只有 4 个。
- 工具输出会经过 `JSON.parse(JSON.stringify(...))` 清洗；仍失败时看 Host 日志中的 `tools.register`/`router-tools` 激活错误。`tools.restrict` 失败会**阻止 preset 激活**，不会再静默暴露全局工具。
- 模型如果不支持原生 tool calling，可能把调用写成文本；换支持 tool calling 的 RA 模型。

## 确认时报 `target-changed`

这是保护：目标会话在提议后又有新事件。让 RA 重新判断即可；任务不会发送到变了的上下文。

## 压缩按钮提示不可用

- 冷会话：需要先在 DSH 中打开，产生 live Agent。
- 运行中：等 `turn/end` 后再点。
- 部署没有 `/compact` command 与 `ctx.compaction.compactNow` 时，压缩不可用；UI 会显示错误而不是假成功。

## 模型设置不可用

模型目录来自 DSH 0.3.0-rc.3 的可选 `ctx.modelController.catalog()`（`models` Remote 的 Host 服务）。隔离 profile 没有可用模型凭据时目录为空，三个模型下拉会禁用并提示“模型目录不可用，暂时无法切换模型。”；真实 desktop profile 登录/配置 API Key 后会出现模型组，未保存过选择时下拉会预选部署默认模型。只有未挂载 `@deepseek-ai/dsh-api-settings-controller` 的自定义组合才会完全拿不到 `modelController`，此时仍可使用抽取式索引。

模型目录带 `reasoning` 元数据时，模型下拉下方会出现“思考强度”下拉（默认、Off、Low、High、Max 等，取决于模型）；它只在所选模型声明了强度选项时显示。保存后 `reasoningEffort` 会随对应模型写入并用于 RA、索引摘要和新建/分叉会话。

## 会话索引为空或只显示当前工作区

- 设置里的“会话索引”走 `allSessions({ all: true })`。如果 Host 仍在运行旧插件模块，它会忽略 `all` 只返回当前工作区的 `items`。客户端 `collectWorkspaceGroups` 会自动逐个工作区调用旧接口并合成同样的分组，所以无需重启也能看到全部工作区（旧 Host 下读取次数会多一些，Host 重载后自动回到单次请求）。
- 如果仍然为空或只有报错，确认当前 profile 加载的是本仓库最新构建产物（`npm run build` 更新 `lib/client.js` / `lib/index.js`）。只刷新页面会更新客户端模块，不会重新加载已在运行中的 Host 模块；需要重载/重启插件 Host 才能让服务端的新 `allSessions` 单次聚合立即生效。

## 上下文占用显示“未知”或与 DSH 不一致

- 卡片与详情的百分比现在与 DSH 对话区 `ContextMeter` 完全同口径：只读 `contextPressure`，`projectedTokens ?? pressureTokens` 除以 `contextWindow` 后四舍五入并封顶 100%。投影缺失或不完整时显示 `—` / 未知，不再用日志里的 `analysis.pressure` 另行估算。
- 若 DSH 显示百分比而 Router 长时间显示未知，检查 DSH 的 `tokenMeter` / `sessionProjections` 是否正常挂载，以及 `sessionController.projections()` 是否返回 `values.contextPressure`；这是投影读取问题，不会用另一个数掩盖。

## DSH 升级后插件显示不兼容或消失

- 本插件 `package.json` 的 `engines.dsh` 是 `>=0.3.0-rc.3 <0.4.0-0`；`engines.node` 对齐 DSH 的 `^24.22.3 || >=26.13.1`。DSH 0.3.0-rc.3 的 `plugin_manager` 会拒绝范围外的版本（`incompatible-version`），不会带病加载。
- 兼容范围修正后，若 bundle 仍显示未启用，用 `plugin_manager` 的 `set_bundle` 把 `dsh-router-agent` 设为 `enabled: true`（或 `dsh plugin --profile desktop enable dsh-router-agent`）并按返回的 `nextStep` 处理；不要用版本豁免代替真正的兼容修复。
- 旧版 Router preset 引用了已移除的 `@deepseek-ai/dsh-tool-executor-native`；0.3.0-rc.3 必须挂 `@deepseek-ai/dsh-tool-registry-native` 并把四个 `ra_*` 写进 `config.allow`，否则 `createTestSession(agentPreset: 'router')` 会失败或暴露 `cua_run_code`。
- 0.3.0-rc.3 的 CUA 默认开启，会给每个 Agent 动态加 `cua_run_code`。Router 的后端边界是 native registry 的 `allow` 白名单（不是只靠 deny 列表或 guard）；UI 验收会断言 `debugAgent` 恰好返回 4 个工具。

## 关系不对

- DSH 普通 fork（0.3.0-rc.3 仍只给 `side` 子会话写）不写 `parentSession`；插件用 `.dsh_RA/lineage` 记录自己创建的分叉。
- 已有 fork 依次尝试 `parentSession`、唯一的 `Fork of X` 标题、否则当根。不会伪造边。
- 停止父会话后子会话本来就是根；恢复父会话后重新出现边。

## 测试相关

- `npm run test:ui` 使用 `D:/tmp/dsh-ra-ui-home` 隔离 profile（可用 `DSH_RA_UI_HOME` 覆盖）；不碰真实项目（路径已脱敏）。从 0.3.0 迁移后首次验证建议换一个全新的隔离 HOME，避免旧模板 profile 没重装 link 插件。
- 如果 Edge/CDP 端口被占用，脚本会按端口清理测试进程；不要手动把测试 profile 指向真实 DSH_HOME。
- 截图在 `test/ui/shots`；深色参考在 `test/ui/shots-dark`。
