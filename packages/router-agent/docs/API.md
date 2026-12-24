# Host API

浏览器端只调用认证的 `/api/router/*`。所有路由通过
`ctx.connection.fetch.register({ path, methods, requestBody, fetch })`；除附件上传使用 `requestBody: 'streaming'` 外，其余 JSON 路由为 `buffered`
注册；Host/Origin 与浏览器认证由 Connection 负责。

## 读取

### `GET /api/router/state?project=<cwd>`

返回面板的唯一读模型。`project` 决定画布和 `state.allSessions` 读取哪个项目；省略时选择最近活跃的项目。Router 设置里的“会话索引”另用 `allSessions({all:true})` 获取所有工作区的分组（见下）。

```json
{
  "ok": true,
  "probe": { "...": "capability flags" },
  "blockers": [],
  "projects": [{ "project": "D:/code/example-project", "name": "example-project", "sessions": 22, "tracked": 18, "lastActiveAt": 1795 }],
  "selectedProject": { "project": "D:/code/example-project", "name": "example-project", "sessions": 22, "tracked": 18, "lastActiveAt": 1795 },
  "tree": {
    "project": "D:/code/example-project",
    "generatedAt": "2026-11-19T...",
    "sessions": [{
      "sessionId": "session-...",
      "title": "登录页表单校验",
      "parentSessionId": null,
      "lastActiveAt": 1795,
      "lastActiveLabel": "14:39",
      "turns": 2,
      "compactions": 0,
      "running": false,
      "live": false,
      "context": { "usedTokens": 62000, "limitTokens": 200000, "percent": 31, "source": "projection" },
      "boundaries": [{ "turn": 1, "atSeq": 9, "label": "登录页表单校验总是误报", "timeLabel": "14:39" }],
      "boundaryCount": 1,
      "forkTurn": 2,
      "forkAtSeq": 20,
      "plan": { "active": false, "pending": false },
      "permissions": "workspace-write",
      "pending": false,
      "dispatchBlocked": false,
      "titleSource": "native"
    }],
    "roots": ["session-..."],
    "edges": [{ "from": "session-parent", "to": "session-child" }],
    "trackedCount": 13,
    "untrackedCount": 3
  },
  "untracked": [{ "sessionId": "session-...", "title": "旧会话", "reason": "older", "lastActiveLabel": "11/8" }],
  "allSessions": [
    { "sessionId": "session-...", "title": "登录页表单校验", "tracked": true, "reason": null, "turns": 2, "lastActiveLabel": "14:39" },
    { "sessionId": "session-old", "title": "旧会话", "tracked": false, "reason": "older", "lastActiveLabel": "11/8" }
  ],
  "settings": {
    "layout": "vertical",
    "raModel": null,
    "indexModel": null,
    "defaultSessionModel": null,
    "autoAsk": "keep",
    "trackingDays": 7,
    "showTurns": false,
    "autoBlockDispatchOnCompaction": true,
    "compactionBlockCount": 3,
    "compactionBlockPercent": 40,
    "routerPrompt": "",
    "raSystemPrompt": "",
    "composer": { "mode": "standard", "permissions": "workspace-write", "auto": false }
  },
  "positions": { "session-...": { "x": 124, "y": -56 } },
  "models": {
    "default": { "provider": "deepseek-official", "model": "deepseek-flash", "reasoningEffort": "max" },
    "groups": [{ "id": "deepseek-official", "name": "DeepSeek API", "models": [
      { "id": "deepseek-flash", "name": "DeepSeek-V41-Flash",
        "reasoning": { "efforts": [{ "id": "low", "name": "Low" }, { "id": "max", "name": "Max" }], "defaultEffort": "high" } }
    ] }]
  },
  "onboarding": { "status": "complete", "total": 13, "done": 13, "current": null, "failed": [] },
  "ra": { "sessionId": "session-...", "running": false, "task": null },
  "pending": [],
  "history": []
}
```

- 树和 `state.allSessions` 始终只读取 `selectedProject` 的 cwd；`state()` 传入的全局摘要会先按项目过滤，不会跨项目泄漏。切换 `project` 会重建树、未跟踪列表与当前项目会话列表；设置里的“会话索引”通过 `allSessions({all:true})` 按工作区列出全部项目。
- `allSessions` 是当前项目的全部真实会话（排除 Router 会话、subagent 与空白 starter 会话）；`tracked` 表示当前是否纳入索引，`reason` 为未纳入时的原因：`stopped | older`；纳入索引的项同时带 `compactions` 与 `dispatchBlocked`。`untracked` 是它的兼容子集。
- 树行的 `compactions` 是该会话自身的成功压缩次数：只统计 `inheritedEventCount` 之后、不带 `error` 的 `compaction/end`（手动与自动压缩都算；失败的尝试、仅修剪工具输出的 `compaction/prune` 与从父会话继承的前缀不算）。`autoBlockDispatchOnCompaction` 为 `true` 且 `compactions >= compactionBlockCount`、`context.percent >= compactionBlockPercent` 时，Host 在 `collect()` 中把该会话写入 `state.dispatchBlocked[id]` 并在树行标记 `dispatchBlocked: true`；会话**保留索引、画布节点与 brief 刷新**，只是不再接收新任务。`context.percent` 未知（`null`）时不触发；两个比较均含等于。状态一旦写入会保留（即使之后压缩让占用下降）；关闭开关清除自动标记，重新开启按当前指标重新判断。
- `dispatchBlocked` 的强制语义：RA `ra_tree` 的会话项与 `ra_brief` 返回同一布尔值；RA 的 `ra_propose(action="route")`、`retarget`、用户手动 `route` 以及确认时 `executeProposal` 的最终目标校验，只要目标是 `dispatchBlocked` 就拒绝（RA 工具报错，API 返回 `409 dispatch-blocked`）；`fork` 不向源会话派发，仍允许从被标记会话创建新分支，`new` 不受影响。画布节点以虚线边框和 `data-blocked="true"` 标识。
- `positions` 是项目内用户拖动过的 Session 卡片世界坐标 `{ [sessionId]: { x, y } }`，保存在 `.dsh_RA/state.json`，由 `position` 操作写入、`resetPositions` 清空。客户端 `buildLayout(rows, mode, { positions })` 覆盖这些 Session 节点，并把同一 `sessionId` 的全部 `turn` 节点按 Session 的位移一起平移（时间轴开启、收起或重新展开时都保持相对位置），未拖动节点继续自动布局；节点移动后边端点、分叉曲线与世界边界随实际位置重算。
- `models.groups[].models[].reasoning` 是 DSH 模型目录透传的可选思考强度元数据：`efforts[{id,name,description?}]`、`defaultEffort`；不支持 reasoning 的模型没有该字段。`models.default.reasoningEffort` 是部署默认强度，缺省时回退到所选模型的 `defaultEffort`。
- 根/兄弟顺序由客户端用 `lastActiveAt` 计算；`edges` 是 sidecar 解析后的父子关系。
- `context` 与 DSH 对话区的上下文指针同一口径：只读取 `contextPressure`，`usedTokens = projectedTokens ?? pressureTokens`，`limitTokens = contextWindow`，`percent = min(100, round(used / window × 100))`。`context.source` 正常为 `projection`；投影或任一字段缺失时为 `unknown`（`usedTokens` / `limitTokens` / `percent` 均为 `null`），不再用日志里的 `assistant/message.usage` 或 `request/context` 另算一个可能不一致的数字。
- `lastActiveAt` 优先取日志末尾事件时间（不是最后一次用户提问时间）。
- `boundaries` 最多下发最近 100 条；`boundaryCount` 是完整边界数（分叉选择/校验仍可在服务端使用完整列表）。每项含 `turn / atSeq / label / timeLabel`：`turn` 来自 `turn/end`，空 label 回退为 `第 N 轮`；`timeLabel` 用 Host 本地时间（今天 `HH:mm`、昨天 `昨天`、更早 `M/D`），时间缺失或为 0 时为空字符串。
- 分叉会话的 `forkTurn` / `forkAtSeq` 只在能从继承前缀定位时出现：`inheritedEventCount > 0` 且父会话在该 `inheritedEventCount - 1`（包含端点）有已完成轮次时，Host 下发对应轮次与序号；原生 DSH fork 和 RA 创建的分叉都适用。`tree.edges` 仍是父/子会话 id 的树关系；客户端在 `showTurns` 开启且该边界轮次可见时，把 fork 边从父会话卡片改接到该轮次节点；轮次关闭/折叠、边界不在最近 100 条或无元数据时回退父会话卡片。
- `showTurns` 开启且存在有效轮次时，客户端切换为时间轴泳道布局：按 `lastActiveAt` 旧→新排列会话泳道，泳道内按时间 `T1 → … → Tn → Session`，所有会话卡片与最新轮次对齐到同一右/下前沿；纵向每个会话一列（旧→新从左到右、列内从上到下），横向每个会话一行（旧→新从上到下、行内从左到右）；fork 边从对应边界轮次引出，经空闲走廊进入外 gutter 绕到子会话，不穿过其它轮次或卡片。收起只隐藏轮次节点/边，不移动会话卡片；无有效轮次时回退普通会话树。
- 树行**不包含** brief 的 `overview`，详情里也不渲染概览。
- `projects[].sessions` 是项目全部可跟踪会话数，`tracked` 是当前跟踪窗口内（或已固定）的数量；API 字段继续保留，但 Router 面板输入区底栏的工作区下拉只显示工作区名称，不显示这两个计数。`tracked` 只从各项目 sidecar 的 `trackingDays/stopped/pinned` 计算，不会为了计数读取全部项目树。
- `onboarding.status` 为 `awaiting | running | complete | skipped | failed`。`awaiting` 表示等待用户确认索引；Host 不会自动调用模型。`skipped` 表示用户选择稍后，此时仍可路由。
- `ra.task` 是当前等待 RA 判断的任务（`task/composer/attachments/at`）；`running` 为 true 时可以取消。panel 不再拉取 RA 对话文本。
- 显式 `project` 不存在时返回空 `selectedProject`（只读空态）；写操作返回 `404 project-not-found`。

### `GET /api/router/probe`

`{ ok, probe, blockers }`。probe 是当前进程实际存在的能力，不缓存旧版本结果。

0.3.0-rc.3+ 起 `probe` 的关键字段：`sessionController.{list,create,fork,prompt,projections,selectModel,rename,resolveAgent}`、`models.catalog`（`ctx.modelController.catalog()`）、`fileUploads`（`fileUploads.upload` 与 `attachments.admitEncodedFile` 都存在时为 true）、`sessionQuery.{listSessions,filterSessions,readSession,observeSession}`、`tools.{register,getAll,restrict,guard}`、`toolGuard`、`projections`（`getProjections` 或兼容的 `snapshot`）、`compaction`/`compact`/`commands`/`planMode`/`permissionPresets`/`approval`/`llmStream`/`fetch`/`webServer`/`systemPrompt`/`agentPresets`/`sessionTitle`/`workspaceRegistry`。已移除的 `sessionController.modelCatalog`、`sessionQuery.inspectSession` 与 `agents.resolveAgent` 不再出现；`sandboxPolicy` 只是信息项，不参与 blockers。

历史通过 `POST /api/router/api { op:'history' }` 读取。

## 写入

统一入口：

```http
POST /api/router/api
content-type: application/json

{ "op": "ask", "...": "payload" }
```

成功：`{ "ok": true, ... }`。失败：

```json
{ "ok": false, "error": { "code": "target-changed", "message": "目标会话在提议后又有新消息，请重新判断。", "details": { "expected": 19, "actual": 24 } } }
```

### `POST /api/router/upload?project=<cwd>&name=<filename>`

输入区附件的二进制上传端点（注册为 `requestBody: 'streaming'`）。请求体是原始文件字节，`content-type` 头作为附件类型记录；`name` 会做叶子化与非法字符清洗。单个文件上限 25 MB（`config.maxUploadBytes`），超过返回 `413 file-too-large`；项目不存在返回 `404 project-not-found`。成功：

```json
{
  "ok": true,
  "attachment": { "id": "uuid", "name": "验收清单.txt", "type": "text/plain", "size": 2048, "createdAt": 1795 }
}
```

字节写入 `.dsh_RA/uploads/<id>.bin`，元数据写入 `<id>.json`。附件不通过 `POST /api/router/api`；`ask` 和 `manual` 只接收最多 8 个 `attachmentIds`（`config.maxUploadsPerTask`），Host 会重新校验 id 存在。派发成功后清理对应上传；取消/失败保留；`collect()` 周期清理超过 7 天的孤儿上传。

### `ask`

```json
{ "op": "ask", "project": "D:/code/example-project", "task": "补一个验证码刷新后的用例", "attachmentIds": ["<upload-id>"], "composer": { "mode": "plan", "permissions": "workspace-write", "auto": false } }
```

- 首次调用创建/恢复该项目的 Router 会话（`agentPreset: 'router'`）。
- `task` 可为空，但 `task` 与 `attachmentIds` 不能同时为空；有附件无文本时 Host 用 `查看附件：a、b` 作为任务回退文本。
- 任务会包装成 `项目/用户任务/派发设置`，并在有附件时附带 `附件：<JSON>` 元数据行、项目级 `routerPrompt`（若已保存）以及发给 RA 的 DSH file receipt blocks；RA 自己调工具。RA 不能读取附件内容，只能按文件名、用户描述和会话上下文判断。
- 每个附件在发给 RA 与最终目标 Agent 时分别调用 `fileUploads.upload(agent, { data: base64, name }, signal)`，因为 DSH 的 receipt 按 Agent 隔离；Host 在确认/自动/手动派发成功后清理 sidecar 上传，失败则保留。
- 只有索引正在建立时返回 `409 onboarding-running`；`awaiting` / `skipped` 仍允许先路由，RA 先用标题、`ra_brief` 按需构建候选会话的索引。
- 自动模式的追问策略由 `settings.autoAsk` 决定：`keep`（默认，仍生成待回答的 `ask` 提议）、`suggest`（RA 必须给 `options`，Host 自动取第一个回答并继续判断）、`decide`（禁止 `ask`，要求直接 route/fork/new）。

### `manual`

```json
{ "op": "manual", "project": "...", "task": "手动发到父会话", "attachmentIds": ["<upload-id>"], "action": "route", "targetSessionId": "session-p", "atSeq": 16, "composer": { "mode": "standard", "permissions": "workspace-write" } }
```

用户选中画布节点后的手动派发。`action` 只接受 `route | fork | new`；`fork` 省略 `atSeq` 时取目标最后一个 `turn/end`；`task` 与 `attachmentIds` 不能同时为空。用户在手动模式已经明确目标和动作，因此 Host 直接执行（`manual: true`、`auto: false`），不再生成待确认提议；提议文件仍以 `executing → confirmed/failed` 写入，用于审计、附件展示与 `resultSessionId` 失败恢复。

返回：

```json
{ "ok": true, "token": "<uuid>", "summary": "继续「父会话」", "result": { "result": "sent", "targetSessionId": "session-p", "dispatch": { "plan": { "before": false, "after": false }, "permissions": { "before": "workspace-write", "after": "workspace-write" } } } }
```

`fork` / `new` 的 `result` 额外带新建或分叉出的 `sessionId`；失败时直接返回错误，不会留下 pending 提议。

### `raMode`

```json
{ "op": "raMode", "project": "..." }
```

只读读取该项目 Router Agent 会话的 `plan` 投影，返回 `{ ok, sessionId, plan }`。面板进入项目时用它对齐“操作权限”下拉，避免保存过“计划模式”而 Router 会话实际不是；不会创建或恢复 RA，读不到时按 `plan: false` 处理。若用户在请求期间已手动改过操作权限，客户端保留用户选择、不回写。

### `retry`

```json
{ "op": "retry", "project": "...", "token": "<uuid>", "note": "应该分叉，不要改父会话" }
```

把原提议标为 `abandoned`（历史结果 `revised`），把 `任务原文 + 设置 + 用户要求重新判断：...` 发回 RA。`note` 最长 500 字，可为空。prompt 发送失败会把提议恢复为 pending。只适用于 RA 生成的 pending 提议；`manual: true` 的提议返回 `400 manual-proposal`。

### `retarget`

```json
{ "op": "retarget", "project": "...", "token": "<uuid>", "sessionId": "session-c" }
```

只对 pending 的 `route | fork` 提议有效。重写目标标题、`targetLastSeq`、目标当前计划/权限；`fork` 会改用新目标的最后一个边界。仍需 `confirm`。

### `cancelTask`

```json
{ "op": "cancelTask", "project": "..." }
```

清除该项目的 active task；如果 RA 正在运行，调用 `agent.cancel({ kind: 'user' })` 中止当前轮并清空排队输入。返回 `{ ok, canceled, hadTask }`。

### `confirm`

```json
{ "op": "confirm", "project": "D:/code/example-project", "token": "<uuid>" }
```

校验 token、项目、expiry、目标 `lastSeq`，然后：

- 以 compare-and-set 把提议从 `pending` 认领为 `executing`；并发/重复确认只允许一个执行，其余返回 `409 proposal-executing` 或 `proposal-not-pending`。
- `route`：`sessionController.prompt({ mode:'queue', sessionId, content:[{type:'text',text:task}, ...fileBlocks] }, signal)`；有附件时先通过 `fileUploads.upload` 为目标 Agent 取得 receipt block
- `fork`：`sessionController.fork({ sessionId, atSeq, allowMigration:true })`，写 sidecar lineage；若项目目录属于某个 DSH Workspace，再把子会话 `attachSession` 进去，最后 prompt 子会话
- `new`：项目目录属于某个 DSH Workspace 时用 `sessionController.create({ workspaceId })`，否则退回 `create({ cwd })`；应用默认模型，再 prompt
- 新建/分叉/ensureRA 都通过 Workspace 成员关系归属项目，不会落到 DSH 侧栏「未分组」；旧版遗留的 Router 会话在 `ensureRA` 时幂等补挂。首次读取项目时还会一次性迁移：cwd 属于该项目、非 subagent、未归档且不在成员表里的会话会被 `attachSession`。
- 目标 lastSeq 读不到时返回 `409 target-unreadable`，不会盲发。
- fork/new 已创建会话后失败：提议标为 `failed` 并记录 `resultSessionId`，不会在重试时创建第二个子会话；route 在 prompt 前失败会退回 `pending` 供重试。

返回：

```json
{ "ok": true, "result": { "result": "forked", "targetSessionId": "session-parent", "sessionId": "session-child", "atSeq": 16, "turn": 2, "dispatch": { "plan": { "before": false, "after": false }, "permissions": { "before": "workspace-write", "after": "workspace-write" } } } }
```

目标在提议后变化：`409 target-changed`，不会发送。

### `choose`

```json
{ "op": "choose", "project": "...", "token": "<uuid>", "atSeq": 12 }
```

只对 `fork` 提议有效；必须是目标会话已完成的 `turn/end` seq。更新后仍需 `confirm`。与确认一样用 compare-and-set，提议已进入执行时返回 `409 proposal-not-pending`。手动派发已直接执行，不会产生可换目标的 pending 提议。

### `abandon`

```json
{ "op": "abandon", "project": "...", "token": "<uuid>" }
```

标记为 `abandoned`，写一条 `未执行` 历史。

### `answer`

```json
{ "op": "answer", "project": "...", "token": "<uuid>", "answer": "继续" }
```

只对 `ask` 提议有效；把 `任务原文 + 设置 + 用户回答：...` 发回 RA，提议标记 `answered`，不直接派发。回答会认领 `executing`，避免重复回答；RA 的下一个 `ra_propose` 以最新用户消息里的任务信封为准，因此回答旧追问不会误用新任务。

### `detail`

```json
{ "op": "detail", "project": "...", "sessionId": "session-..." }
```

返回 `session`（同树行）、`brief`（overview/topics/decisions/files）和 `boundaries`。UI 只渲染名称、meta、分叉点、上下文、压缩、停止；**不渲染 brief.overview**。

### `compress`

```json
{ "op": "compress", "project": "...", "sessionId": "session-..." }
```

- 只允许跟踪中的会话。
- 需要 live idle Agent；无 live → `409 session-not-live`；running → `409 session-busy`。
- 优先 `ctx.compaction.compactNow(agent, signal)`，否则 `commands.execute(agent, '/compact', [], signal)`。
- 返回新的 `context`；失败 `409 compact-failed`，不伪造成功。

### `stop` / `restore`

```json
{ "op": "stop", "project": "...", "sessionId": "session-..." }
{ "op": "restore", "project": "...", "sessionId": "session-..." }
```

`stop` 只写 `state.stopped[id]`；不删除会话。父会话停止后，跟踪中的子会话在树里自然成为根。
`restore` 删除 stopped 并写 `state.pinned[id] = true`，因此更早的会话恢复后也会重新跟踪；新的批量勾选走 `tracking`。`stopped` 只表示用户手动停止并移出索引，与压缩规则的 `dispatchBlocked` 相互独立。

### `position`

```json
{ "op": "position", "project": "...", "sessionId": "session-...", "x": 124, "y": -56 }
```

用户拖动 Session 卡片松手后调用；`x` / `y` 是画布世界坐标（客户端已按缩放换算），Host 四舍五入为整数并限制绝对值不超过 `1,000,000`，无效值返回 `400 bad-position`。会话必须仍在当前项目的跟踪树中，否则返回 `404 session-not-tracked`。成功返回 `{ ok: true, sessionId, position: { x, y } }` 并写入 `.dsh_RA/state.json` 的 `positions[sessionId]`（跨 Host 原子合并，后一次拖动覆盖同一会话旧位置）；拖动被压缩规则标记的会话也允许。保存时只记录 Session 坐标；读取布局时同一 Session 的所有轮次节点按相同位移随卡片移动。会话被清理时其位置一并清理。

### `resetPositions`

```json
{ "op": "resetPositions", "project": "..." }
```

画布缩放条的「重置布局」按钮调用：清空 `.dsh_RA/state.json` 的 `positions`，前端立即丢弃手动坐标并重新按自动布局计算所有 Session 及轮次节点，随后 `refresh` 并适配画布视角。返回 `{ ok: true, positions: {} }`；不修改索引、`stopped`、`dispatchBlocked`、设置或会话历史。保存位置与重置在客户端串行排队，重置后不会被更早的保存覆盖，也不会被重置前开始的轮询把坐标弹回。

### `settings`

```json
{
  "op": "settings",
  "project": "...",
  "settings": {
    "layout": "horizontal",
    "raModel": { "provider": "deepseek-official", "model": "deepseek-flash" },
    "indexModel": { "provider": "deepseek-official", "model": "deepseek-chat" },
    "defaultSessionModel": { "provider": "deepseek-official", "model": "deepseek-chat" },
    "autoAsk": "keep",
    "trackingDays": 14,
    "showTurns": true,
    "autoBlockDispatchOnCompaction": true,
    "compactionBlockCount": 3,
    "compactionBlockPercent": 40,
    "routerPrompt": "优先继续父会话。",
    "raSystemPrompt": "你是 {{projectName}} 的 Router；必须调用 ra_propose 提交提议。"
  }
}
```

布局只接受 `vertical | horizontal`；模型只接受 `{provider, model, reasoningEffort?}`；`autoAsk` 只接受 `keep | suggest | decide`；`trackingDays` 接受 1–365 的整数；`showTurns` 只接受布尔值（默认 `false`，按项目持久化），开启且存在有效轮次时切换为时间轴泳道布局（按活动时间旧→新排列；会话与最新轮次共享右/下前沿；竖向列内/横向行内按 `T1 → … → Tn → Session`；分叉边绕外 gutter；可从缩放条或会话节点收起/展开，收起不移动卡片）。`routerPrompt` 接受字符串（去 NUL、trim、最多 8000 字），会追加到后续 `ask` / `answer` / `retry` / 自动追问等所有 RA prompt；空串表示使用内置默认提示词。模板支持 `{{project}}` / `{{projectName}}` / `{{task}}` / `{{trackingDays}}` / `{{date}}`，Host 在构建每条 RA prompt 时替换为实时值。`raSystemPrompt` 接受字符串（去 NUL、trim、最多 8000 字），空串表示使用内置 `DEFAULT_RA_SYSTEM_PROMPT`；它按项目替换 `router-agent:policy` 系统提示词段（`interpolate:false`，由 Host 填充变量），支持 `{{project}}` / `{{projectName}}` / `{{trackingDays}}` / `{{date}}`（不含 `{{task}}`）。字段缺省表示「保持不变」，显式 `null` 表示清空并跟随部署默认；只改 `raModel` 不会重置 `layout`。`raModel` 只作用于 Router 对话；`indexModel` 只作用于 brief 构建/刷新（为空时跟随模型目录默认）。`reasoningEffort` 会传递到 RA 的 `agent.model.select`、新建/分叉与索引摘要。保存 `trackingDays` 会同步旧 `state.tracking.days` 并清空项目列表缓存。`autoBlockDispatchOnCompaction` 只接受布尔值（默认 `true`，Router 设置「行为」卡片中的「不再交给该会话」）；`compactionBlockCount` 接受 1–1000 的整数（默认 3）；`compactionBlockPercent` 接受 1–100 的整数（默认 40），无效值忽略。显式保存 `autoBlockDispatchOnCompaction: false` 会清空 `state.dispatchBlocked`（手动 `stopped` 不受影响），该开关从关闭切到开启时也会先清空旧标记，随后 `collect()` 根据当前压缩次数与占用重新判断。旧版 `autoStopIndexOnCompaction` / `compactionStopCount` / `compactionStopPercent` 与 `stopped.reason="compaction"` 会在读取侧车时自动迁移到新键与新 `dispatchBlocked`，旧自动停止的会话重新纳入索引但保持不再接收任务。

### `rename`

```json
{ "op": "rename", "project": "...", "sessionId": "session-...", "title": "新的名称" }
```

先写 sidecar `titles[id]`，再尽力 `sessionController.rename`。侧车标题优先展示；不会覆盖用户自己的原生标题。

### `allSessions` / `tracking` / `untracked` / `history` / `onboarding` / `refresh`

```json
{ "op": "allSessions", "project": "..." }
{ "op": "allSessions", "project": "...", "all": true }
{ "op": "tracking", "project": "...", "track": ["session-old"], "untrack": ["session-x"] }
{ "op": "untracked", "project": "..." }
{ "op": "history", "project": "...", "limit": 50 }
{ "op": "onboarding", "project": "...", "action": "start|skip|retry" }
{ "op": "refresh", "project": "..." }
```

- `allSessions`：不带 `all` 时返回 `{ ok, items }`，列出当前项目全部真实会话及其 `tracked` 状态（兼容旧调用）；跟踪中的项带 `compactions` 与 `dispatchBlocked`。`all: true` 时返回 `{ ok, groups }`：每个工作区一组 `{ project, name, tracked, total, lastActiveAt, sessions }`，`sessions` 项含 `sessionId / title / tracked / reason / lastActiveAt / lastActiveLabel / running / parentSessionId`。分组按最近活跃排序，供 Router 设置 → 会话索引使用。`project` 仍须是当前有效项目（用于鉴权/解析），聚合本身不局限于它；不加载各项目 brief，也不触发后台索引。旧 Host 未识别 `all` 时仍返回 `{ items }`（仅当前项目）；客户端用 `collectWorkspaceGroups` 逐个调用旧接口并合成同样的 `groups`，避免空列表。
- `tracking`：批量应用勾选结果。`project` 指定要操作的工作区；设置页可对多个工作区分别提交。`track` 清除手动 `stopped` 并写 `pinned`；`untrack` 删除 `pinned` 并写 `stopped`（`reason: "manual"`，来自树行的 `parentSessionId` 一并记录）。压缩规则的 `dispatchBlocked` 独立于勾选：取消再勾选不会清除不再交给状态，要恢复派发请关闭对应设置。未知 id 返回 `404 session-not-found`；取消一个不在跟踪范围内的会话返回 `400 session-not-tracked`。成功后返回完整 state。
- `untracked`：`{ ok, items }`，reason 为 `stopped | older`（兼容旧调用方；UI 使用 `allSessions({all:true})`）。
- `history`：`{ ok, items }`，最新在前；每条记录包含脱敏后的 `attachments: [{ name, bytes }]`（不保存字节或绝对路径），供派发记录显示附件数量。
- `onboarding`：`start` 启动或续跑首次索引（已完成的 brief 会跳过）；`skip` 写 `status: skipped`，仍允许路由；`retry` 重新启动 dirty/failed 项。`reset` 仅在 `config.dev` 下可用，把状态置回 `awaiting` 供验收测试使用。
- `refresh`：返回完整 state。

## 数据 schema

### state.json

```json
{
  "version": 1,
  "project": "D:/code/example-project",
  "createdAt": "...",
  "updatedAt": "...",
  "raSessionId": "session-...",
  "tracking": { "days": 7 },
  "stopped": { "session-x": { "at": "...", "reason": "manual" } },
  "pinned": { "session-old": true },
  "dispatchBlocked": {
    "session-compacted": {
      "at": "...",
      "reason": "compaction",
      "compactions": 3,
      "percent": 41
    }
  },
  "positions": { "session-old": { "x": 124, "y": -56 } },
  "lineage": { "session-child": "session-parent" },
  "titles": { "session-x": { "title": "...", "source": "manual", "updatedAt": "..." } },
  "settings": {
    "layout": "vertical",
    "raModel": null,
    "indexModel": null,
    "defaultSessionModel": null,
    "autoAsk": "keep",
    "trackingDays": 7,
    "showTurns": false,
    "autoBlockDispatchOnCompaction": true,
    "compactionBlockCount": 3,
    "compactionBlockPercent": 40,
    "routerPrompt": "",
    "raSystemPrompt": "",
    "composer": { "mode": "standard", "permissions": "workspace-write", "auto": false }
  },
  "onboarding": { "status": "awaiting|running|complete|skipped|failed", "total": 13, "done": 13, "current": null, "failed": [] },
  "summary": { "session-x": { "status": "ready|fallback|pending", "summarizedThroughSeq": 19, "title": "...", "lastActiveAt": 1795 } }
}
```

`tracking.days` 是旧字段，仍与新 `settings.trackingDays` 同步写入；读取以 `settings.trackingDays` 为准。`lastSeen` 已移除。

`stopped[id]` 只记录用户手动停止（`reason: "manual"`），会让会话移出索引。`dispatchBlocked[id]` 是压缩策略的持久标记：`{ at, reason: "compaction", compactions, percent }`，会话仍被索引并显示，只是不再接收 `route` 任务；它不修改 `stopped` / `pinned`。`positions[id] = { x, y }` 是用户拖动后的世界坐标；没有条目的 Session 继续自动布局。关闭 `autoBlockDispatchOnCompaction` 清空 `dispatchBlocked`，手动 `stopped` 与 `positions` 保留。旧侧车中的 `stopped[id].reason === "compaction"` 读取时迁入 `dispatchBlocked`，`autoStopOverrides` 不再使用。

### brief

```json
{
  "sessionId": "session-...",
  "title": "登录页表单校验",
  "titleSource": "native|sidecar|manual|generated",
  "nativeTitle": "登录页表单校验",
  "overview": "任务：...；后续：...；最近进展：...",
  "topics": ["form.ts"],
  "decisions": ["已补充用例。"],
  "files": ["src/login/form.ts"],
  "turns": 2,
  "lastActiveAt": 1795,
  "boundaries": [{ "turn": 1, "atSeq": 9, "messageId": "u-1", "label": "登录页校验误报" }],
  "manual": { "title": null, "overview": null },
  "summarizedThroughSeq": 19,
  "summaryStatus": "ready|fallback",
  "updatedAt": "..."
}
```

`atSeq`/`messageId` 永远来自真实 `turn/end`/`user/message` 事件，不接受模型输出里的值。

### proposal

```json
{
  "token": "uuid",
  "project": "D:/code/example-project",
  "action": "route|fork|new|ask",
  "task": "用户任务原文",
  "attachments": [{ "id": "upload-id", "name": "验收清单.txt", "size": 2048, "type": "text/plain" }],
  "targetSessionId": "session-...",
  "targetTitle": "登录页：验证码刷新",
  "targetLastSeq": 19,
  "targetPlan": false,
  "targetPermissions": "workspace-write",
  "atSeq": 16,
  "turn": 2,
  "title": null,
  "question": null,
  "options": [],
  "reason": "为什么这样选",
  "composer": { "mode": "standard", "permissions": "workspace-write", "auto": false },
  "auto": false,
  "manual": false,
  "answer": null,
  "status": "pending|executing|confirmed|auto|abandoned|answered|expired|target-changed|failed",
  "claimedAt": 1795,
  "resultSessionId": "session-...",
  "createdAt": 1795,
  "expiresAt": 1795,
  "raSessionId": "session-..."
}
```

`status=executing` 是确认/自动执行/手动直发的认领态，只有持锁的调用会推进；15 分钟仍为 executing 会被视为中断失败。fork/new 失败时 `resultSessionId` 记录已创建的会话，避免重试重复创建。`attachments` 是已保存的 sidecar 元数据快照（`id/name/size/type`）；`status` 变更、执行成功或取消后清理上传。`manual: true` 表示由画布手动派发（已直接执行，状态为 confirmed/failed）；`answer` 记录追问/自动建议项的回答。

### dispatch.jsonl

```json
{
  "id": "uuid",
  "at": "2026-11-19T...",
  "task": "...（已脱敏）",
  "action": "route|fork|new|ask",
  "targetSessionId": "session-...",
  "targetTitle": "...",
  "atSeq": 16,
  "turn": 2,
  "reason": "...（已脱敏）",
  "attachments": [{ "name": "验收清单.txt", "bytes": 2048 }],
  "result": "sent|created|forked|auto|abandoned|revised|asked|failed",
  "mode": "confirm|auto|manual",
  "composer": { "...": "..." },
  "error": null
}
```

文件只保留最近 `maxHistory`（默认 100）条；读取走有界尾部。`task`/`reason` 会按 `sk-…`、`Bearer …`、key-value 模式脱敏。

## RA 工具

工具定义在 `src/router-tools.js`，preset `router` 挂 native executor + 该插件；继承的全局工具用 deny 列表隐藏，`tools/change` 时增量刷新，`tools.guard` 只允许四个 `ra_*` 工具执行。

### `ra_tree`

参数：`{ includeStopped?: boolean }`。返回项目、跟踪会话（id/title/lastActive/turns/running/contextPercent/boundaries/boundaryCount）；`includeStopped` 只额外返回 `stoppedCount`，停止的会话不可路由，需先在 Router 设置的“会话索引”里重新勾选。每个会话最多返回最近 30 个边界，`boundaryCount` 是完整数量。

### `ra_brief`

参数：`{ sessionId }`。返回内部 brief、上下文、计划/权限、分叉边界（最多 200 条 + `boundaryCount`）。

### `ra_history`

参数：`{ limit?: number }`（1–50，默认 12）。返回最近派发记录。

### `ra_propose`

参数：

```json
{
  "action": "route|fork|new|ask",
  "task": "route/fork/new 必填",
  "targetSessionId": "route/fork 必填",
  "atSeq": "fork 可选；省略取最后一个边界",
  "title": "new/fork 可选",
  "question": "ask 必填",
  "options": ["ask 可选"],
  "reason": "必填，一句话"
}
```

返回 `{ token, action, summary, confirmRequired, executed? }`。附件由 Host 从最新任务信封或 active task 继承，不通过工具参数传入；RA 只看到文件名/大小摘要，不能读取文件内容。自动模式下 `executed: true`，否则等待用户确认。`task` 以 Host 写在 RA 最新用户消息里的任务信封为准（回答了旧追问也保持旧任务），模型参数里的 `task` 只在没有信封时兜底；`composer` 同源。

## 错误码

| HTTP | code | 含义 |
|---|---|---|
| 400 | `bad-request` / `bad-json` / `unknown-op` / `bad-project` / `bad-token` | 请求格式错误 |
| 400 | `empty-task` / `bad-boundary` / `not-a-fork` / `not-an-ask` / `not-retargetable` / `empty-answer` | 业务参数错误 |
| 400 | `too-many-files` / `bad-attachment` | 一次超过 8 个附件 / 附件 id 格式不合法 |
| 404 | `project-not-found` / `session-not-tracked` / `proposal-not-found` / `attachment-missing` | 目标或附件不存在 |
| 413 | `file-too-large` | 单个附件超过 25 MB |
| 409 | `files-unsupported` | 当前 DSH 不同时支持 `fileUploads.upload` 与附件存储 |
| 409 | `onboarding-running` | 首次索引正在建立（稍后可路由） |
| 409 | `proposal-not-pending` / `proposal-executing` / `proposal-expired` | 提议已处理/执行中/过期 |
| 409 | `target-changed` / `target-unreadable` | 目标 lastSeq 变了 / 读不到目标进度 |
| 409 | `ra-busy` / `ra-unavailable` | RA 会话被占用/暂时不可用 |
| 409 | `session-not-live` / `session-busy` | 压缩需要 live idle Agent |
| 409 | `plan-unavailable` / `permission-unavailable` | 目标会话不支持该设置（已回滚） |
| 409 | `compact-failed` | DSH 压缩失败（原文返回） |
| 500 | `internal` | 未预期错误 |
