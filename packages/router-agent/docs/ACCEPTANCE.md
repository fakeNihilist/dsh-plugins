# 验收矩阵

环境：DSH Desktop `0.3.0-rc.3+`（当前 `0.3.0-rc.4`）（web carrier，Edge headless）+ 隔离 profile。
数据：16 个合成 V4 会话（13 跟踪、3 未跟踪）+ 1 个导入的真实会话（仅压缩验证）。
一个真实项目的会话没有被读取或修改（路径与名称已脱敏）。

状态：✅ 已实现并验证；⚠️ 已实现，结果取决于部署能力（probe/DSH 服务）。

| # | 功能 | 状态 | 证据 |
|---|---|---|---|
| 1 | 项目级 RA，每项目一个 | ✅ | `state.json.raSessionId`；`test/host` ask 测试；UI 项目下拉 |
| 2 | RA 真实会话 + router preset | ✅ | 真实会话 `agentPreset: router`；`debugAgent` 返回 preset |
| 3 | RA 只有 4 个工具 | ✅ | 真实 `debugAgent` 返回 `ra_tree/ra_brief/ra_history/ra_propose`；preset 挂 `@deepseek-ai/dsh-tool-registry-native` + `allow` 四个 `ra_*` + 动态 deny + guard；0.3.0 默认开启的 `cua_run_code` 被白名单过滤 |
| 4 | RA 不读/写代码 | ✅ | 白名单 + 全局工具 deny + `ra_*` guard；无 fs/bash/web/subagent/workflow；PTC `run_code` 也被 native registry 排除 |
| 5 | 继续提议 | ✅ | `route proposal confirms token and sends the task`；真实 RA 路由 |
| 6 | 分叉提议 | ✅ | `fork proposal records atSeq...`；真实 RA T2 fork 确认 |
| 7 | 分叉点可改 | ✅ | `a fork proposal can change its boundary...`；提议卡 select（详情不再提供分叉点） |
| 8 | 新建干净会话 | ✅ | `new proposal creates a clean session...`；首条 prompt=task |
| 9 | 新会话默认模型 | ✅ | `new proposal... applies the model`；fork 同样应用 |
| 10 | 追问 | ✅ | `answering an ask proposal...`；回答信封携带原任务；UI 选项/回答输入 |
| 11 | 自动执行 | ✅ | `auto mode executes...`；真实 RA route 自动发送；`mode: auto` 历史 |
| 12 | 最近 7 天默认跟踪 | ✅ | `state indexes only the last 7 days...`；UI 13 tracked/3 untracked |
| 13 | 首次全量预生成 | ✅ | `onboarding 13/13`；`onboarding resumes...`；失败进入可重试的 failed 状态 |
| 14 | 增量更新 | ✅ | `a turn/end event refreshes the brief...`；live 会话按日志 revision 失效缓存 |
| 15 | 旁路观察 | ✅ | 同一 turn/end 订阅；直接对话后树/上下文刷新 |
| 16 | 无限画布 | ✅ | UI 缩放/平移/适应/最近；`08-narrow` 截图 |
| 17 | 纵向排列 | ✅ | `vertical: roots...` / `forks...`；`01-default` 截图 |
| 18 | 横向排列 | ✅ | `horizontal: roots...`；`04-horizontal` 截图 |
| 19 | 最后活跃排序 | ✅ | layout 单测；根/兄弟按 `lastActiveAt` |
| 20 | 分叉不移动父 | ✅ | layout 父节点位置只由子树跨度决定，不被子活跃推动 |
| 21 | 首屏适配 | ✅ | `fitSelection` 4/3/1；1440/900/780 截图 |
| 22 | 节点上下文 | ✅ | 环形进度 + 百分比；与 DSH 的 `contextPressure` 同口径（`projectedTokens ?? pressureTokens`，按 `contextWindow` 四舍五入并封顶 100%；投影缺失为未知，不用日志 usage 兜底）；阈值 60/85；`01-default` / `15-manual` 截图 |
| 23 | 详情压缩 | ✅ | 压缩只在详情；点击弹确认；使用提供的压缩 SVG；Host `/compact`；真实会话 36.6k→24.3k |
| 24 | 详情上下文 | ✅ | 精确 used/limit/%（同 DSH 口径）；`02-detail` 截图 |
| 25 | 节点无一句话/概览/血缘/T9/分支数 | ✅ | NodeCard 只渲染 title/time/context |
| 26 | 详情无概览/血缘 | ✅ | UI 测试断言 `doesNotMatch(/概览|血缘|一句话/)` |
| 27 | 停止跟踪 | ✅ | `stop parent...`；确认弹层；在 Router 设置 → 会话索引里重新勾选恢复 |
| 28 | 父子停止语义 | ✅ | `stop parent makes child root; restore reattaches`；真实 UI 截图 |
| 29 | 会话索引（设置内） | ✅ | `05-all-sessions` / `05-all-sessions-filter`；整合进 Router 设置左侧“会话索引”，不再有顶栏入口；按工作区分组列出所有项目真实会话（组头显示工作区名与“已索引 x / y”），复选框表示是否纳入索引并显示 `older/stopped` 原因。列表上方“工作区”下拉的选项只有各工作区（“全部工作区” + 工作区名，共 3 项），不含具体会话；选中一个后只显示该工作区的全部会话（16 条），不缩小到单个会话；全选/底部计数按该工作区范围（菜单徽标保持 14/17 全局）；取消或恢复勾选不会改动其他工作区，切回“全部工作区”恢复 17 条。同一次“应用”跨工作区提交；只有右侧面板滚动、底部固定，弹窗固定高度 560px；单测覆盖两工作区分组及各自 tracking；旧 Host 忽略 `all` 时 `collectWorkspaceGroups` 逐个旧接口回退并合成全部工作区分组（单测覆盖），不再出现空列表 |
| 30 | 设置界面 | ✅ | 760×560 左右菜单布局：显示 / 模型 / 行为 / 提示词 / 会话索引；设置行只保留名称 + 信息图标 tooltip + 控件，不再渲染 `.dra-setting-desc` 说明段落；显示 = 排列方式 + 展示会话轮次，模型三项 + 思考强度，行为两项，提示词为 `#dra-router-prompt`（含恢复默认图标按钮），会话索引支持工作区筛选与跨工作区勾选。UI 断言菜单/分组互斥、固定高度、控件宽 180–212px 且高 24–40px、模型强度选中与持久化、提示词跨页签保留/重置/保存、应用按钮文案「应用」；设置行、输入框等 `border=0` 且 `box-shadow` 非空 |
| 31 | 设置持久化 | ✅ | `settings persist...`；`.dsh_RA/state.json`；显式清空/局部更新已单测 |
| 32 | 输入区计划模式 | ✅ | 合并进“操作权限”下拉；真实 `applySettings`：`/plan` → `plan.active=true` |
| 33 | 工作区权限 | ✅ | 合并进“操作权限”下拉，去掉只读；真实 `permissionPresets.set` 仍支持 read-only 的 Host 路径 |
| 34 | 自动执行开关 | ✅ | 默认 false；UI 开关；手动派发时禁用；真实 auto |
| 35 | 提议配置行 | ✅ | 只在会改变目标时显示 before→after；目标未知显示“未知”；fork/new 显示将使用的设置 |
| 36 | 派发记录 | ✅ | `06-history`；任务/动作/目标/理由/结果 + 附件数量 badge（tooltip 列文件名与大小）；打开 RA 会话入口；无重复对话 tab / 手动刷新 |
| 37 | 顶部精简 | ✅ | 无排序/跟踪数/右侧最近活跃；搜索占位“搜索会话” |
| 38 | 搜索 | ✅ | UI 测试：输入变淡、Enter 选中；轮次开启后可用提问搜到会话并定位/选中该轮所属会话；placeholder 正确 |
| 39 | 底部无平移提示 | ✅ | 只有缩放控件；无 hint |
| 40 | 标题编辑 | ✅ | 详情双击/重命名；sidecar + 原生 rename |
| 41 | 主题 | ✅ | light `01-default`；dark `shots-dark/01-default`；`--dsw-*` token |
| 42 | 窄屏 | ✅ | `11-narrow`；780×860 无横向溢出；缩放控件在输入区上方（UI 断言无重叠） |
| 43 | `.dsh_RA` | ✅ | `ProjectStore` 单测；原子写/跨实例合并/损坏归档/`.gitignore`；`lastSeen` 已移除 |
| 44 | 安全边界 | ✅ | token/lastSeq/项目/过期；并发 confirm 只执行一次；target 不可读 fail-closed；自动执行下 `autoAsk=decide` 才拒绝 ask |
| 45 | 安装/构建 | ✅ | `npm run build`；真实 profile `dsh plugin add link:` |
| 46 | 能力探测 | ✅ | `probeHost` 每次 state 刷新；`connection` 通过 `ctx.inject` 等待；UI disabled 由 probe 驱动 |
| 47 | 打开会话导航 | ✅ | UI 测试点击详情“打开会话”，断言 Router 面板退出并重新进入 |
| 48 | 设置清空/局部更新 | ✅ | `settings can clear a model and a partial patch keeps the layout` |
| 49 | 计划/权限回滚 | ✅ | `a permission failure rolls the plan change back` |
| 50 | 工具边界封闭性 | ✅ | native registry `allow` 白名单（含按 Agent 注入的工具）+ 动态 `tools/change` 刷新 + guard 拒绝非 `ra_*`；restrict 失败即失败；真实 DSH 只返回 4 工具 |
| 51 | 脱敏 | ✅ | `redactSecrets`/`redactBrief` 单测；`buildSummaryInput` 脱敏断言 |
| 52 | 派发幂等 | ✅ | `two concurrent confirms execute a route proposal once`；fork/new 失败保留 `resultSessionId` |
| 53 | 项目切换 | ✅ | 项目下拉列出全部项目并显示“会话 · 跟踪”；`switching projects reads only that project...` |
| 54 | 控件观感 | ✅ | 全界面统一自定义 `Tip`（支持 `asChild`、上下翻转、横向夹取、`.dra` 内 absolute 定位、无边框 + 阴影、`role=tooltip`）；UI 断言 `.dra [title]` 数量为 0；下拉箭头 SVG 绕中心旋转、压缩图标来自提供的 SVG；表面去边框改 inset 轮廓/高光 + 外阴影 |
| 55 | 手动派发 | ✅ | `manual route executes immediately...` / `manual fork and new execute immediately...`；UI `15-manual`：会话名 + 指定/分叉/新会话；直接发送，不产生 pending 提议；强制 `auto:false` |
| 56 | 提议纠正 | ✅ | `retry abandons...` / `retarget moves a pending RA fork...`；任务原文显示；派发/取消/失效后任务不再回填输入框 |
| 57 | RA 失败兜底 | ✅ | 无提议时显示“Router 未完成”；`cancel task clears...`；60 秒提示 |
| 58 | 索引确认 | ✅ | 默认 `awaiting` 不建索引；`first index waits for confirmation...`；跳过仍可 ask；`onboarding reset/start` UI 截图 |
| 59 | 跟踪范围 | ✅ | `settings persist auto-ask, index model...`；项目下拉 tracked 计数断言 |
| 60 | 自动追问三策略 | ✅ | `auto mode keeps asking...` / `can forbid asking...` / `can answer an ask with its first suggestion` |
| 61 | 双模型拆分 | ✅ | 索引模型用于 `BriefPipeline.model()`；Router 模型只作用于 RA 会话；设置文案“新建和分叉” |
| 62 | 索引续跑 | ✅ | `onboarding resumes and skips briefs already built`；running 状态在新 Host 自动续跑 |
| 63 | 工作区归属 | ✅ | `new proposal...` / `fork proposal...` / `the Router session is created inside...` / `opening a project repairs...`；真实 API 以 `workspaceId` 创建并 attach，旧 RA 会话在 `ensureRA` 补挂，首次读取做一次性迁移 |
| 64 | 会话索引勾选 | ✅ | `allSessions lists tracked and untracked rows; tracking applies both directions`、`allSessions(all) groups sessions by workspace and tracking works across workspaces`；真实 UI 在主工作区勾选旧会话、同时取消另一工作区会话，应用后节点 13→14→13，组头计数 13/16 ↔ 14/16 与 1/1 ↔ 0/1 双向验证 |
| 65 | 模式联动 | ✅ | `raMode reads the Router session plan state without creating one`；UI 预置 `composer.mode=plan`，进入面板后模式下拉显示“工作区内修改” |
| 66 | 会话索引按工作区 | ✅ | UI 断言两个工作区 `dsh-ra-ui-test`（16 会话 / 13 索引）与 `dsh-ra-ui-other`（1 会话 / 1 索引）同时列出；跨工作区勾选后一次应用、刷新后勾选状态与组头计数更新；`05-all-sessions` / `05-all-sessions-long` 截图 |
| 67 | 时间轴泳道与收起 | ✅ | 单测：纵向按 `lastActiveAt` 旧→新从左到右、列内 T1→…→Tn→Session、所有 Session 与最新轮次底对齐；横向旧→新从上到下、行内从左到右、全部右对齐；分叉边经右/下 gutter 曲线；折叠任一/全部会话不移动任何 Session 且边数/前沿预算稳定；无有效轮次回退普通树；`fitSelection` 在有限高度优先保留可读缩放的最新泳道。UI `16-turns`：showTurns 保存后 13 会话节点/全部轮次节点/等量 turn 直线边，泳道顺序与 state.lastActiveAt 一致，所有 Session 右边缘与最新轮次右边缘分别对齐；`17-turns-collapsed`：缩放条全局收起按钮与每个有轮次会话的本地按钮存在，全部收起后 turn 节点/边归零、fork 边保留且 Session 坐标不变，单会话展开再全局收起/展开恢复原状态与激活轮次 |
| 68 | DSH 0.3.0-rc.3 升级 | ✅ | `engines.dsh` `>=0.3.0-rc.3 <0.4.0-0`、`engines.node` `^24.22.3 \|\| >=26.13.1`；真实 profile `plugin_manager set_bundle` 重新启用 `application: applied`；`debugAgent` 4 工具；`state.models` 经 `modelController.catalog()` 返回；probe 单测覆盖 `models.catalog`/`resolveAgent` 与已移除键；`npm test` 107 + `npm run test:ui` 通过 |
| 69 | 上下文占用对齐 | ✅ | `SessionReader.context` 只读 `contextPressure`：`projectedTokens ?? pressureTokens`，100% 封顶；投影缺失/不完整返回 `unknown`（不回落日志 `analysis.pressure`）；单测覆盖 `projectedTokens` 优先、`pressureTokens` 回退、0 值、封顶、缺投影/缺字段；Host `state()` 测试覆盖投影、超 100 封顶、缺投影不猜值 |
| 70 | 空白取消选中 | ✅ | Canvas 空白单击（未拖动）清除选中并关闭详情；在空白处拖动平移不取消选中/不关闭详情；UI 真实鼠标事件覆盖点击与拖动 |
| 71 | 去除呼吸动画 | ✅ | 删除 `.dra-node[data-running=true]` 的 `dra-breathe` 循环动画与 keyframes；保留静态运行色点；UI 临时设置 `data-running=true` 后断言 `animationName === none` |
| 72 | 模型思考强度 | ✅ | Host `state.models` 保留 `reasoning.efforts/defaultEffort` 与默认 `reasoningEffort`；`validModel` 非空保留；RA 应用/新会话与分叉默认模型/清空回默认（含默认强度）/索引摘要 `llm.stream` 均传递 `reasoningEffort`；Host 单测断言创建 RA、显式选择默认模型、清空回默认均带强度以及 `pipelineFor().model()` 的 `low`；UI 验证三模型均显示强度下拉并持久化 Low |

| 73 | 提案面板对比度 | ✅ | `ProposalCard` 分区改为透明背景 + 分割线（任务/附件/目标/设置/依据），操作徽标仅保留文字颜色；标签用次级文本色、正文主文本色；UI 用 computed style 叠合祖先背景计算 WCAG 对比度，浅色与深色模式所有正文/标签均 ≥ 4.5；断言分区无 `box-shadow`、背景透明且有分割线 |
| 74 | 自定义 Router 提示词 | ✅ | `saveSettings` 持久化 `routerPrompt`（去 NUL、trim、8000 字截断，空串回退内置默认）；编辑区默认展示 `DEFAULT_ROUTER_PROMPT`，下方变量标签 `{{project}}` / `{{projectName}}` / `{{task}}` / `{{trackingDays}}` / `{{date}}` 点击插入光标处；Host 单测断言默认提示词注入、变量替换与未知变量保留、长文本截断、空白清除；UI 验证默认展示、光标插入、跨 tab 草稿保留、恢复默认、保存后持久化 |
| 75 | 文件附件发送 | ✅ | 新增 `POST /api/router/upload` streaming 路由 + `ProjectStore` uploads（25 MB 上限、8 个/任务、7 天 prune）；Host 单测覆盖超限 413、缺失 404、附件仅发送回退、RA 与目标 Agent 各自 `fileUploads.upload` receipt（`receipt-1`/`receipt-2`）、成功后清理上传、历史脱敏附件元数据、信封恢复附件；UI `12-attachment`：隐藏 file input、回形针/无原生 title、上传后 chip 显示文件名/16 B、仅附件启用发送、sidecar `.bin/.json` 实际落盘、移除 chip 后发送回禁用；提案卡与派发记录展示附件 |
| 76 | 轻量表面样式 | ✅ | 删除 `--dra-rim` / `--dra-shadow-sm` / `--dra-sheen` 等无边框覆盖，恢复 1px 弱边框输入框与原来的表面层次；去除全部 `inset` box-shadow；浮层/弹窗使用减轻后的外阴影；减少悬停背景切换与边框；按钮、节点、轮次、输入与列表都有过渡；UI 断言无 inset 阴影、无旧 token、所有按钮有 transition、提案分区无底色，弹窗/历史弹窗同尺寸且阴影非 inset |
| 77 | 文案精简 | ✅ | Composer 移除 `.dra-manual-hint`，placeholder 统一「输入任务…」；设置行说明段落移除改 Info tooltip；提案摘要缩短为「继续/分叉/新建/确认」+ 紧凑标题；运行中/失败/空态/历史/压缩/停止/索引确认/引导条只保留动作必要文本；UI 断言无 `.dra-setting-desc`、无 `按工作区管理索引` / `取消勾选不会删除会话` 长段落 |
| 78 | DSH 0.3.0-rc.4 实测 | ✅ | 使用真实安装的 DSH `0.3.0-rc.4` CLI 运行 `npm run test:ui`（隔离 profile + 合成 V4 数据），浅色与 `DSH_RA_UI_FORCE_DARK=1` 深色两套均 `UI acceptance passed`；深色面板背景 `rgb(53,54,56)`、文字 `rgb(249,250,251)`，提案对比度断言在深色下同样通过 |
| 79 | 文件拖拽上传 | ✅ | UI 用 `DataTransfer` 派发 `dragenter` / `dragover` / `drop`：文件悬停时显示「松开以添加文件」覆盖层（虚线框），松手后走同一上传队列并渲染附件 chip；纯文本拖拽不会激活；`12-drop-overlay` 截图 |
| 80 | 回形针图标居中 | ✅ | `PaperclipIcon` 原字形在 24×24 网格中偏左上（中心约 9.1, 10.3），改为以墨迹中心为中心的紧致 `viewBox`；`dra-tip-anchor` 居中对齐，上传图标的视觉尺寸与相邻控件一致 |
| 81 | 会话索引扁平化与工作区折叠 | ✅ | 工作区去掉边框/底色/阴影，行去掉色块（勾选只由复选框表达）；工作区标题是按钮（`aria-expanded` / `aria-controls` + 箭头旋转），点击独立折叠/展开，其余工作区不受影响；`05-all-sessions-folded` 截图 |
| 82 | 派发记录弹窗 | ✅ | 与 Router 设置同尺寸 760×560（窄面板 620）；「打开 RA 会话」在底部操作区左侧并新增「关闭」；原因超 3 行 `-webkit-line-clamp: 3` + `overflow: hidden`；UI 断言宽高一致、底部按钮、三行截断与内部滚动；`06-history` 截图 |
| 83 | 提示词双类型 tab | ✅ | 「提示词」设置用 `role=tablist` 的两个 tab 切换 **Router 提示词**（5 个变量，追加到每次 RA 任务）与 **RA 系统提示词**（4 个稳定变量，不含 `{{task}}`，替换系统提示词段）；每个 tab 有一句作用/场景说明，默认展示内置 prompt、变量标签点击插入光标、恢复默认仅重置当前 tab，跨 tab 草稿保留。删除“当前使用默认提示词……”与“插入变量”文案（UI 断言不存在）。`settings.raSystemPrompt` 持久化（去 NUL/trim/8000），`raSystemPromptForSession()` 填变量；真实 DSH `debugAgent` 组装出的 `router-agent:policy` 文本断言自定义内容替换内置 prompt 且变量已替换 |
| 84 | 输入框粘贴附件 | ✅ | Composer textarea 的 `paste` 从 `clipboardData.items` / `files` 读取文件并走 `onAddFiles` 上传队列；UI 用 `ClipboardEvent` + `DataTransfer` 验证粘贴文件生成 chip、可仅附件发送；纯文本剪贴板 `defaultPrevented=false`（不拦截默认粘贴） |
## 真实环境额外验证

- **RA 工具调用**：真实 DeepSeek 模型调用 `ra_tree`/`ra_brief`，给出 T2 分叉提议；确认后 fork atSeq 16。
- **自动执行**：同一 RA 在 auto 模式下直接 route 到「西数硬盘颜色含义」，无确认；历史 `mode: auto`。
- **压缩**：导入真实 4 轮会话，`/compact` 成功，上下文 36,589 → 24,343。
- **计划/权限**：目标会话投影从 `plan.active=false / workspace-write` 变为 `true / workspace-write`，再回退成功（UI 已不暴露只读；Host `permissionPresets.set` 仍支持 `read-only`）。
- **停止/恢复**：父会话停止后子节点变根；恢复后 sidecar lineage 重新挂回。
- **0.3.0-rc.3 升级**：真实 Desktop Web profile 从 `incompatible-version` 恢复（`engines.dsh` `>=0.2.2-0 <0.3.0-0` → `>=0.3.0-rc.3 <0.4.0-0`），重新启用后 bundle `enabled=true`；Router preset 仅下发 4 个 `ra_*` 工具，模型目录可用。

## 未覆盖/环境限制

- 压缩成功依赖 DSH compaction 与 live idle agent；冷会话/运行中会明确拒绝。
- 计划模式/权限依赖目标 preset 是否挂载 `plan-mode`/`permission-presets`；缺失时返回错误；切换失败会尝试回滚。
- 模型目录依赖部署凭据；测试隔离 profile 中模型组可能为空，但设置写入/应用路径已单测。
- DSH 普通 fork（0.3.0-rc.3 仍只给 `side` 子会话写）不写 `parentSession`；跨版本已有 fork 的父子关系只能靠 `Fork of` 标题或当根。
- RA 原生 tool calling 取决于所选模型；不支持时模型可能把调用写成文本（这是模型行为，Host 不伪造）。
- 多 Host 同时写同一项目为 best-effort 文件锁；界面状态最终一致。
- 归档会话的恢复行为取决于 Host 列表；插件未专门处理归档。

## 自动化验证

```text
npm test        121 pass
npm run test:ui UI acceptance passed（浅色 + DSH_RA_UI_FORCE_DARK=1 深色；含提示词双 tab / RA 系统提示词组装、输入框粘贴附件、时间轴对齐/收起、无原生 title/自定义 tooltip、附件上传/拖拽与 chips、提案对比度与分割线、固定高度/思考强度/跨工作区会话索引与工作区折叠、派发记录弹窗、无 inset 阴影/过渡审计、打开会话导航与 Router preset 工具边界）
npm run check   build + test
```
