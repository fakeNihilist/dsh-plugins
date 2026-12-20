# 升级记录：DSH 0.2.2 → 0.3.0-rc.3

- 起点：DSH 0.2.2（插件 0.1.1，`engines.dsh: ">=0.2.2-0 <0.3.0-0"`）。
- 目标与实测：DSH Desktop `0.3.0-rc.3`（`Runtime.getVersion()` 返回 `0.3.0-rc.3`），升级后插件 `0.2.0`。
- 升级后要求：`engines.dsh: ">=0.3.0-rc.3 <0.4.0-0"`，`engines.node: "^24.22.3 || >=26.13.1"`。
- 升级前 profile 报告 `incompatible-version`；升级后在真实 profile 用 `plugin_manager set_bundle` 重新启用，返回 `application: "applied"`。

## 采用的升级指南

以下指南来自安装副本 `docs/upgrade-guide/`（`@deepseek-ai/dsh@0.3.0-rc.3`）。

| 指南 | 对本插件的结论 |
|---|---|
| `v0.2.3-alpha.1/node-24-22-3` | `engines.node` 对齐 DSH 的 `^24.22.3 \|\| >=26.13.1`（Desktop 自带 Node 24.22.3）。 |
| `v0.2.3-alpha.2/tool-registry-roots` | `@deepseek-ai/dsh-tool-executor-native` 已不存在，Router preset 改挂 `@deepseek-ai/dsh-tool-registry-native`；`tools.schemas()` 移除，改用 `tools.getAll()`；预设仍可 `restrict({deny})` 与 `guard()`；native registry 的 `config.allow` 成为四工具白名单。 |
| `v0.2.3-alpha.3/models-remote` | `sessionController.modelCatalog()` 移除，改走 `ctx.get('modelController').catalog()`（`models` Remote 的 Host 服务；官方 Web/Desktop 已挂 `@deepseek-ai/dsh-api-settings-controller`）。 |
| `v0.2.2-rc.2/cordis-root-and-intercept-metadata` | `ctx.root` 移除，`router-tools` 的 `tools/change` 监听改为 `ctx.on('tools/change')`（普通事件，无 scope filter）。 |
| `v0.2.2-rc.5/session-query-inspect-session-removed` | probe 删除 `inspectSession` 项；插件从未调用它。 |
| `v0.2.3-alpha.2/react-19-client-runtime` | 客户端已跑 React 19.3；插件只用 hooks、`createPortal` 与普通 ref，`esbuild.mjs` 保持 `react`/`react-dom` external，`lib/client.js` 重新构建即可。 |
| `v0.2.2-rc.2/client-module-metadata` | 手写 `window.__ModuleLoader__.load({ id, factory })` 仍是合法格式；插件自注入样式并随 effect 清理。 |
| `v0.2.2-rc.2/connection-page-peer` | `connection.fetch.register({ path, methods, requestBody, fetch })` 未变，现有 `/api/router/*` 认证路由无需改。 |
| `v0.2.2-rc.5/system-prompt-integrations` | `systemPrompt.section({ name, order, text })` 仍兼容。 |
| `v0.2.3-alpha.3/session-data-package`、`session-store-package`、`session-construction-data` | 插件只经 `ctx.sessionController`、`ctx.sessions`、`ctx.sessionQuery` 公共接口访问会话；官方 Web 组合已挂新包，无需改插件代码。 |
| `v0.2.3-alpha.4/session-state-map`、`session-projection-*`、`tool-call-parent` | 插件不直接用 `sessionProjections`、`evaluateState`、checkpoint 或 `exec.parent`；只读 `sessionController.projections()` 的 `values`，兼容。 |
| `v0.2.3-alpha.2/factory-content-roots`、`hoc-slot-children-outlet`、`list-item-roots`、`responsive-standard-props`、`theme-standard-prop`、`slot-class-name-props` | 仅影响内置槽位 DOM / 手写完整 Slot props / 主题来源；插件 CSS 全为 `.dra*` 自有类、组件由自己渲染、不手写 Slot props，无影响。 |
| `v0.2.2-alpha.2/projection-snapshot-scope` | list 行不再带 `contextPressure/contextBreakdown`；插件从 `sessionController.projections()` 读取，并与 DSH `ContextMeter` 的 `contextOccupancy` 对齐：只信 `contextPressure`（`projectedTokens ?? pressureTokens`，100% 封顶），不再用日志 usage 兜底。 |
| `v0.2.3-alpha.4/agent-creation-registry`、`declarative-agent-config` | 插件只用 `ctx.agents.get()`，未调用已改名的 `ctx.agentLoop.createAgent/resume`。 |
| `v0.2.3-alpha.2/bundle-row-package-selection` | `link:` 安装的 bundle 行与 `dsh-router-agent/router-tools` 在真实 0.3.0-rc.3 Web 组合解析正常。 |
| `v0.2.3-alpha.2/apply-patch-default-on`、`cordis-inspect-providers-host-runner`、`v0.2.3-alpha.3/directory-picker-composition`、`desktop-files-remote` 等 | 未触及本插件使用的表面，跳过。 |

跳过的其他大类：CUA/桌面/语音/Office/Forge/Web 搜索/pi-ai 模型目录/终端/Schedule/Team/Goal/Subagent/PTC 主体，以及 `session-panel-*`、`client-ui-rewind-removed`、`action-card-*`、`sqlite-event-rows` 等本插件未使用的扩展点。未单独逐条改动的 GPT/第三方模型目录条目与本插件无关。

## 代码与配置变更

- `package.json`：版本 `0.1.1 → 0.2.0`；`engines.dsh`、`engines.node` 如上。
- `cordis.patch.yml`：`router-executor` 改挂 `@deepseek-ai/dsh-tool-registry-native`，并配置 `allow: [ra_tree, ra_brief, ra_history, ra_propose]`。该白名单同时过滤全局继承工具和按 Agent 注入的工具——0.3.0-rc.3 默认开启 Computer Use 后会注入 `cua_run_code`，仅靠旧 deny 列表会漏。
- `src/router-tools.js`：`tools.schemas(undefined)` → `tools.getAll(undefined)`；`ctx.root.on('tools/change')` → `ctx.on('tools/change')`。仍保留动态 deny 与 `tools.guard` 作纵深防御。
- `src/host/router-service.js`：`modelCatalog()` 改调可选 `ctx.get('modelController').catalog()`；`debugAgent` 改用 `tools.getAll(agent)`（不传 `agent.ctx`，`getAll` 接收 Agent/ScopeKey）；无 Workspace 时的成员修复并发合并。
- `src/host/brief/summarize.js`：`BriefPipeline.model()` 走 `ctx.get('modelController').catalog()`。
- `src/host/probe.js`：删除 `sessionController.modelCatalog`、`sessionQuery.inspectSession`、`agents.resolveAgent`；新增 `models.catalog`、`sessionController.resolveAgent`；`projections` 探测 `getProjections` 或 `snapshot`。
- `test/host/*`、`test/unit/*`：假宿主改用 `modelController.catalog()`，工具假 ctx 改用 `getAll`/顶层 `on`，补 `agentAvailable`；新增上下文口径单测与 Host `state()` 投影/封顶/缺投影不猜值测试。
- `lib/client.js`：重新构建（React 19 运行时；包格式不变）。
- `test/ui/run.mjs`：0.3.0-rc.3 CLI/URL/DOM 与旧版兼容；新增轮次网格、轮询高亮、Escape、轮次搜索、模型目录与工具白名单验证，以及设置左右布局/精简文案断言。首次升级验收使用全新隔离 `DSH_RA_UI_HOME`，避免旧模板 profile 跳过 link 安装。

## 验证结果

- `npm test`：104 pass（本机 Node v24.15.0；DSH 自带 Node 24.22.3）。
- `npm run test:ui`：真实 DSH `0.3.0-rc.3` Web + Edge headless，`UI acceptance passed`。
  - Router preset `debugAgent` 恰好返回 `ra_brief/ra_history/ra_propose/ra_tree`，`cua_run_code` 被过滤；
  - `applySettings` 计划模式与权限切换成功；
  - 模型设置下拉使用 `modelController.catalog()` 的模型组/默认模型；
  - 轮次展示、轮询高亮、Escape、搜索定位、关闭后重新适配、设置左右布局与精简文案全部通过。
- 真实 Desktop profile：`list_bundles` 中 `dsh-router-agent` 从 `error: incompatible-version` 变为可启用，`plugin_manager set_bundle(enabled: true)` 返回 `application: "applied"`；随后 `list_bundles` 显示 `enabled: true`、无 `error`。

## 剩余风险

- 预设作用域上的 `ctx.on('tools/change')` 动态刷新未单独在真实环境做“运行中再挂 MCP”的注入测试；主边界是 native registry 的 `allow` 白名单（本身不依赖该事件），动态 deny 与 guard 是纵深防御。
- 若部署把 unscoped 默认根设为 PTC registry，`tools.getAll(undefined)` 只能看到 `run_code`，deny 枚举不到全局工具；此时仍由 `allow` 白名单和 `guard` 保证 Router 只见/只调四个 `ra_*`。
- `sessionController.projections()` 对需要迁移的旧会话可能返回 `kind: 'migration-required'` 的部分缓存值；`raMode`/权限读取可能滞后，开启会话迁移后恢复。
- `modelController` 是可选服务；缺 `@deepseek-ai/dsh-api-settings-controller` 的自定义组合会得到空模型目录，但抽取式索引仍可用。
- 本机 PATH 的 Node 是 v24.15.0，低于 DSH 0.3.0 要求的 24.22.3；实际 DSH Desktop/CLI 使用随附的 Node 24.22.3。
