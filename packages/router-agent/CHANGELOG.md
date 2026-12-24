# Changelog

## 未发布

- **直接对话的会话及时进入 Router 画布**：运行中的直接会话即使 `sessionController.list` 的 `blank` 投影仍为 `true` 或 `updatedAt` 尚未推进，也按运行态视为非空、纳入跟踪与项目计数（仅运行态豁免空白投影，真正空闲的空白会话继续隐藏）。`onSessionEvent` 除 `turn/end` 外也响应真实用户的 `user/message` 并防抖刷新，Host 不必等首轮结束才写入索引/摘要；Router 面板增加窗口聚焦与可见性恢复时立即刷新。新增 Host 回归测试覆盖首轮尚未结束的直接对话、运行态旧时间戳及空白空闲会话不出现。
- **设置下拉收窄与阈值分组标题**：React 设置弹窗（显示 / 模型 / 行为 / 会话索引）内的下拉控件由 210–220px 统一收窄为 168px（模型与思考强度、追问策略、跟踪范围、工作区筛选），右侧控件列同步改为 168px。行为页三行压缩派发设置合并为带可见标题「会话阈值处理」的独立卡片：标题独占一行并在下方分隔，与上方「跟踪范围」的间距由 4px 拉开到 14px，分组语义由 `aria-labelledby` 关联标题；原有开关与两个数值控件保持不变。
- **压缩过多后不再交给该会话**：用 `autoBlockDispatchOnCompaction`（默认 `true`）、`compactionBlockCount`（1–1000，默认 3）、`compactionBlockPercent`（1–100，默认 40）替换上一版“自动停索引”设置，并兼容迁移旧键与旧 `stopped.reason="compaction"` 记录。`SessionReader` 只累计会话自身日志里不带 `error` 的 `compaction/end`（失败、`compaction/prune` 与 fork 继承前缀不计）；`RouterService.collect()` 在成功压缩次数与当前 `contextPressure` 占用同时达到阈值（含等于，占用未知不触发）时写入 `state.dispatchBlocked[id]`（记录次数与占用），**保留索引、跟踪勾选、画布节点和 brief 刷新**。画布节点改虚线边框并带 `data-blocked="true"`，详情与 `aria-label` 说明“不再交给该会话”；`ra_tree` / `ra_brief` / 树行 / `allSessions` 返回 `dispatchBlocked`，内置 RA 提示词禁止再把该会话作为 `route` 目标。Host 对 RA 与手动的 `route`、`retarget` 及确认时的最终 `executeProposal` 强制校验并返回 `dispatch-blocked` / `409`；从该会话 `fork` 到新会话或 `new` 仍允许。Router 设置 → 行为将开关「不再交给该会话」、压缩次数阈值、占用阈值合并到一张卡片；关闭开关清除自动标记（手动停止保留），重新开启按当前指标重新判断。
- **会话节点自由拖动并持久化**：Session 卡片支持指针拖拽（4px 阈值区分点击与拖动；不触发选中、双击打开或按钮点击；按当前缩放换算世界坐标）；拖动中通过本地 draft 立即重绘节点与连线且不被轮询回弹，松手后按会话串行调用 `position` API（`{ op:"position", project, sessionId, x, y }`）保存到项目 `.dsh_RA/state.json` 的 `positions[sessionId] = {x, y}`；`state` 返回 `positions`。`buildLayout(..., { positions })` 覆盖 Session 的自动坐标并让该会话的全部轮次节点按相同偏移一起移动（时间轴开启或收起时也不掉队），未拖动卡片继续自动布局，普通树边/时间轴直链随端点重算，移动过的分叉边回退端点驱动曲线，世界边界随自由位置扩展。
- **画布重置、缩放与提示定位修复**：缩放条新增「重置布局」按钮（`ResetIcon`，tooltip 与 `aria-label`），调用 `resetPositions` 清空项目全部手动 `positions`，客户端丢弃 draft、立即重排全部 Session 与轮次节点并重新适配视图；重置与位置保存共用串行队列，不会被旧保存或旧轮询覆盖，索引与 `dispatchBlocked` 不变。所有位置保存改为全局串行，避免快速拖动或重置竞态。`Tip` 改用实际气泡宽度夹取，箭头通过 `--dra-tip-arrow` 独立偏移并始终指向锚点，修正右上「设置」与右下「回到最近」等边缘控件的偏移；测量同时处理面板缩放。缩放按钮改为围绕视口中心、滚轮围绕指针的 `zoomViewAt` 变换，按钮与滚轮都使用函数式状态更新，快速连点/滚轮逐次累积、锚点世界坐标不漂移，25% / 250% 边界稳定。
- **工作区切换与中文 RA 默认提示词**：工作区下拉从顶栏移到输入区底栏；触发器与选项只显示工作区名称，不再显示会话数/跟踪数（Host `projects[]` 字段不变），窄容器下独占一行，靠近底部时菜单自动向上展开。内置 `DEFAULT_RA_SYSTEM_PROMPT` 重写为中文，保留 `route` / `fork` / `new` / `ask`、四个工具与 `dispatchBlocked: true` 的全部约束；自定义 `raSystemPrompt` 覆盖行为不变，设置页仍展示默认内容。
- **分支会话连到对应分支轮次**：`SessionReader` 透传 `inheritedEventCount`，Host 用 `inheritedEventCount - 1` 匹配父会话的已完成边界，树行新增可选 `forkTurn` / `forkAtSeq`；开启「展示会话轮次」时，fork 边从该边界轮次节点经空闲走廊进入外侧 gutter 再连到子会话，收起轮次、边界不在最近 100 条或无元数据时回退父会话卡片。覆盖 RA 分叉与已有 DSH fork。新增轮次布局、Host 与公开字段测试；`npm test` 122 项通过。
- **提示词页双类型 tab**：「提示词」设置拆为 **Router 提示词**（随每次任务追加的项目级路由偏好，5 个变量）与 **RA 系统提示词**（Router Agent 的系统提示词，覆盖内置 `DEFAULT_RA_SYSTEM_PROMPT`，变量为 `{{project}}` `{{projectName}}` `{{trackingDays}}` `{{date}}`，不含 `{{task}}`）；每个 tab 有一句作用/使用场景说明，各自展示默认内容、变量标签与恢复默认。`settings.raSystemPrompt` 按项目持久化（去 NUL/trim/8000 字），由 `RouterService.raSystemPromptForSession()` 填变量；`systemPrompt.section('router-agent:policy')` 改为按 Session 动态求值并 `interpolate: false`（变量由 Host 填，DSH 不再二次插值）。删除原“当前使用默认提示词……”与“插入变量”提示文案；编辑区高度随 tab 说明略减。
- **输入框粘贴附件**：Composer 的 textarea 监听 `paste`，从 `clipboardData.items` 读取文件（截图/复制的文件）并交给现有 `onAddFiles` 上传队列；纯文本粘贴不拦截；上传中、busy、Host 不支持时保持原行为。
- **测试**：`npm test` 135 项（新增压缩次数/继承前缀统计、阈值与迁移、派发守卫与 fork 放行、位置持久化/重置与校验、整组轮次随动布局、直接对话运行态收录、缩放锚点与边界稳定性及连线重算测试）；UI 新增设置卡片结构、阈值标题与紧凑下拉宽度、提示词中文默认值、工作区下拉位置/无计数、边缘 tooltip 箭头精度、缩放中心/快速累积/滚轮锚定、真实浏览器拖动节点后的坐标/连线/轮次随动/侧车落盘/轮询保持及重置布局断言。
- **文件拖拽上传**：文件可直接拖到面板任意位置，`dragenter` / `dragover` 悬停时显示「松开以添加文件」虚线覆盖层，松手后进入与回形针按钮相同的上传队列（仍受 8 个 / 25 MB 限制）；纯文本拖拽不会触发；上传中、RA 运行中或 Host 不支持时不会接收。回形针图标改用紧致 `viewBox` 使其在按钮中视觉居中。
- **样式回退与减负**：删除整套无边框表面覆盖（`--dra-rim` / `--dra-shadow-sm` / `--dra-sheen` 组合），恢复 1px 弱边框输入与原本的表面层次；去除全部 `inset` box-shadow；外阴影只保留给弹窗、浮层、抽屉与确认卡并整体减轻；按钮、节点、轮次、列表、设置菜单和图标按钮减少悬停背景切换；所有交互控件补充过渡；弹窗（Router 设置 / 派发记录 / 压缩 / 停止）使用轻量外阴影。
- **Router 待确认界面去色块**：任务 / 附件 / 目标 / 设置 / 依据改为透明背景 + 顶部/纵向分割线；操作徽标只保留文字颜色；深色与浅色下正文对照度保持 ≥ 4.5。
- **会话索引布局重构**：工作区从带底色/边框/阴影的卡片改为扁平分组，行与工作区标题去掉色块，用分割线（组间）与复选框表达状态；工作区标题改为按钮，可独立展开/收起（箭头旋转、`aria-expanded`、`hidden` 行），其余工作区不受影响。
- **Router 提示词默认值与变量**：设置「提示词」页签默认展示内置提示词（`{{projectName}}` / `{{trackingDays}}` / `{{date}}`），编辑区不再为空；下方提供 `{{project}}` `{{projectName}}` `{{task}}` `{{trackingDays}}` `{{date}}` 变量标签，点击插入到光标处并恢复焦点；`恢复默认` 恢复内置提示词；保存与默认一致时写空串跟随后续默认。Host 在 `ask` / 追问 / 回答 / 重试等 RA prompt 中注入默认或自定义提示词并替换变量。
- **派发记录弹窗**：与「Router 设置」同尺寸（宽 760、高 560，窄面板 620），列表内部滚动；“打开 RA 会话”移到弹窗底部操作区（左侧），并新增“关闭”；派发原因超过 3 行显示省略号并隐藏溢出。
- **测试**：`npm test` 118 项（新增默认提示词、变量替换与模板单测）；`npm run test:ui` 新增拖拽上传与覆盖层、提示词默认展示/变量光标插入/重置、工作区折叠与扁平样式、派发记录同尺寸/底部按钮/3 行截断、无 inset 阴影与过渡审计等断言。
- **轮次时间轴泳道布局 + 收起**：`showTurns` 开启且存在有效轮次时，画布从会话树切换为时间轴泳道：纵向模式下每个会话一列、旧→新从左到右、列内从上到下 `T1 → … → Tn → Session`；横向模式下每个会话一行、旧→新从上到下、行内从左到右；所有会话卡片及最新轮次分别对齐到同一右/下前沿，分叉边从外侧 gutter 绕行。无有效轮次时回退原布局。缩放条新增全局收起/展开按钮，每个会话节点新增本地收起按钮（图标 + 自定义 tooltip）；收起只隐藏该会话轮次及轮次边，不移动任何会话卡片。`fitSelection` 在时间轴模式下优先保留可读缩放的最近泳道，并为 Detail 覆盖区预留空间；选中位于 Detail 后的会话时仅平移视图避免遮挡。
- **提案面板深色对比度与信息重排**：任务/依据/附件/目标/设置/变更改为文字或状态色混入底层的实色色块，不再依赖深色下过暗的透明叠层；标签与正文使用主文本色，浅色与深色模式均满足 WCAG AA 对比度；精简摘要为继续/分叉/新建/确认与紧凑摘要，显示附件 chips、排队状态与设置变更 delta。
- **自定义 Router 提示词**：设置新增「提示词」页签（`settings.routerPrompt`，最多 8000 字，去 NUL/trim），支持一键恢复默认；Host 在 `ask` / `answer` / `retry` / 自动追问等 RA prompt 中注入项目级自定义指令。
- **附件发送**：新增 `POST /api/router/upload`（streaming body，25 MB）、`ProjectStore` uploads sidecar 读写/清理/7 天回收；`ask` / `manual` 支持最多 8 个 `attachmentIds` 与「仅附件」发送。Host 将 sidecar 附件分别上传给 RA 与最终目标 Agent，生成 DSH file receipt blocks 并转发任务；成功后清理、失败保留，历史只记录脱敏后的文件名/大小。输入区增加回形针、隐藏 file input、上传中状态、附件 chips 与移除按钮；`probe.fileUploads` 驱动旧 Host 禁用。
- **统一视觉与精简文案**：移除面板内陆生 `title`，`Tip` 重做并支持 `asChild`、上下翻转、横向夹取与 `.dra` 内 portal；界面表面、按钮、输入框、下拉、节点、轮次、提案、弹层、列表与 workspace 全部去掉边框，改用 inset 轮廓/高光 + 外部阴影和 accent 聚焦环；设置行说明改为信息图标 tooltip；清理输入区、弹层、历史、空态与失败卡冗余说明。
- **测试**：`npm test` 115 项（新增时间轴排序/前沿对齐/折叠稳定/可读适配、routerPrompt 注入与截断、附件上传/双重 receipt/信封恢复/仅附件手动派发/清理/限制、probe.fileUploads、uploads 存储与 prune）；`npm run test:ui` 在真实 DSH 0.3.0-rc.4 Web 上通过，新增 `03-settings-prompt`、`12-attachment`、`16-turns`、`17-turns-collapsed` 与深色套图（`DSH_RA_UI_FORCE_DARK=1`），并断言无原生 title、自定义 tooltip、时间轴 DOM 对齐/收起稳定性、附件上传与 chips、提示词持久化、提案浅/深色对比度 ≥ 4.5。
## 0.3.0 — 2026-12-18

- **所有会话的轮次直接画在画布上（直线链）**：`showTurns` 开启后不再需要选中会话，也不再显示独立时间轴面板；画布立即为每个有已完成轮次的会话绘制 `TurnNode` 只读卡片（`Tn` + 提问截断 + 时间，按轮次升序，最多最近 100 轮）。纵向布局排在会话下方、横向排在右侧，形成 `会话 → T1 → T2 → …` 的一条直线链，链内连接全部是 `straight:true` 直线段、不换行不分叉；分叉子会话排在父会话链之后，父子树边保持曲线。`normalizeTurns` 负责空 label、非法或重复 turn 的回退/去重/排序。开启/关闭开关会重新适配视图；点击轮次仅高亮（跨状态轮询保留，再点或 Escape 取消），不改变选中会话、不打开详情；搜索命中轮次时所属会话与其整条链保持亮起，Enter 选中所属会话、高亮该轮并居中该轮；进行中无 `turn/end` 的轮次不显示。
- **点击画布空白取消选中**：空白处 `pointerup` 且按下后移动不超过 4px 才清除选中并关闭详情（轮次链仍按 `showTurns` 显示）；在空白处拖动平移不会误清；节点、轮次节点、详情和控件上的点击不受影响。
- **去除会话节点呼吸动画**：删除运行中节点的 `dra-breathe` 循环效果与 keyframes；保留静态运行状态圆点；新节点一次性 `dra-flash` 不受影响。
- **Router 设置菜单左右布局 + 固定高度**：弹窗 760×560（屏幕不足时按 `calc(100% - 40px)` 收缩），切换“显示 / 模型 / 行为 / 会话索引”不再改变高度；显示 = 排列方式 + 展示会话轮次，模型 = Router / 索引 / 新会话模型，行为 = 自动执行追问 + 跟踪范围，会话索引 = 工作区分组管理；窄面板菜单折叠到顶部；设置行左标签 + 短说明、右控件；右侧控件列收窄为 210px，模型双下拉与思考强度、筛选工作区下拉（220px）保持单行高度；文案精简。
- **模型可选思考强度**：DSH 模型目录的 `reasoning`（`efforts` / `defaultEffort`）与默认 `reasoningEffort` 透传到 `state.models`；三个模型行在模型下拉下方增加“思考强度”下拉（默认/Off/Low/High/Max，无 reasoning 的模型不显示）；保存时若用户改了强度会连同 `reasoningEffort` 写入 `raModel/indexModel/defaultSessionModel`，未改动默认仍保存 `null`。Host 的 RA 应用/新建与分叉默认模型/清空回默认/索引摘要 `llm.stream` 均传递该强度。
- **会话索引整合进设置并支持跨工作区**：移除顶栏入口按钮、旧 `AllSessionsModal` 与旧两列弹窗；设置页签与面板标题改名为“会话索引”（原“全部会话”）；Host 新增 `allSessionGroups()` 与 `allSessions({ all: true })`，按工作区分组返回全部真实会话（不加载各项目 brief，不触发后台索引）；旧 Host 忽略 `all` 时客户端用 `collectWorkspaceGroups` 逐个调用旧 `allSessions` 并合成同样分组，避免空列表。设置内按工作区显示“已索引 x / y”，可在一次草稿中跨多个工作区勾选，点击“应用更改”逐项目调用 `tracking` 并刷新，菜单徽标与底部显示全局计数，支持全选/取消全选。列表上方新增“筛选工作区”下拉（选项只有各工作区，默认“全部工作区”）；选中后只显示该工作区的全部会话，全选/底部计数按该工作区作用，菜单徽标仍统计全局；刷新后保留仍存在的工作区筛选。只有右侧内容区滚动，底部操作区固定。
- **测试**：`npm test` 107 项（`turns.js`、全量轮次直线链布局、每轮一条直线边、无轮次时与纯会话布局一致、`fitSelection` 包含轮次链、`collectWorkspaceGroups` 旧 Host 回退、`allSessions(all)` 分组、模型目录 reasoning 元数据与各路径 effort 传递；移除旧画布轮次网格/适配测试）。UI 验收 `16-turns` 为全量轮次直线链截图，新增 `05-all-sessions-filter`，更新 `03-settings*` / `05-all-sessions*`；覆盖固定高度、下拉宽度约 210px、思考强度选择与保存、工作区筛选与工作区范围全选、跨工作区勾选与恢复、未选中会话就显示全部轮次链、链内顺序/直线边/跨轮询高亮/Escape/搜索定位/空白取消/分叉子会话排在父链后、无呼吸动画、空白单击取消与拖动不误触。

## 0.2.0 — 2026-12-17

DSH 0.3.0-rc.3 适配、“画布展示会话轮次”审查修复、上下文占用对齐与设置左右布局，以及此前的界面/路由兜底/索引确认功能。

- **DSH 0.3.0-rc.3 适配**：`engines.dsh` 改为 `>=0.3.0-rc.3 <0.4.0-0`，`engines.node` 对齐 DSH 的 `^24.22.3 || >=26.13.1`，版本升到 `0.2.0`；Router preset 的 native executor 从已移除的 `@deepseek-ai/dsh-tool-executor-native` 改为 `@deepseek-ai/dsh-tool-registry-native`，并用 `allow` 白名单固定四个 `ra_*` 工具（同时挡住 0.3.0 默认开启的 Computer Use `cua_run_code` 等按 Agent 注入的工具）；`tools.schemas()` → `tools.getAll()`、`ctx.root.on('tools/change')` → `ctx.on('tools/change')`、`debugAgent` 改用 `tools.getAll(agent)`；模型目录从已移除的 `sessionController.modelCatalog()` 迁到可选的 `ctx.modelController.catalog()`（`state().models` 与 `BriefPipeline.model()` 均可用）；probe 去掉 `sessionController.modelCatalog` / `sessionQuery.inspectSession` / `agents.resolveAgent`，新增 `models.catalog` 与 `sessionController.resolveAgent`，`projections` 探测 `getProjections`；测试假宿主同步 `modelController`。
- **轮次展示审查修复**：轮次节点改为有界网格带（纵向在会话下方、横向在右侧；最多 8 列 / 12 行，100 轮也能在 900×700 内完整适配），fork 子节点排在轮次带之后；`fitSelection` 在开启轮次时最低缩放到 28%，并按可用宽度自动减少纳入首屏的根子树；状态轮询重建 layout 不再清掉轮次高亮；Escape 不再把未激活的轮次反向点亮；`time` 为 0/缺失时 `timeLabel` 为空、空 label 回退 `第 N 轮`；非正整数/重复 turn 被处理并排序，轮次 ID 与 Session ID 隔离；轮次边的 dim 不再被 CSS 覆盖；搜索可匹配轮次提问，Enter 定位到对应轮次；配套补了 100 轮、横向/纵向网格、去重与冲突 ID、搜索、轮询高亮、Escape、关闭后重新适配的测试。
- **上下文占用对齐 DSH**：节点与详情的 `context` 改为与 DSH `ContextMeter` 的 `contextOccupancy` 完全同口径：只读 `contextPressure`，`projectedTokens ?? pressureTokens` 除以 `contextWindow` 后四舍五入并封顶 100%；投影缺失或不完整时显示未知（`usedTokens` / `limitTokens` / `percent` 均为 `null`），不再回落日志里的 `analysis.pressure`（缺少表面增量与压缩变化，会与 DSH 相差 1% 或更多）。新增 `SessionReader` 口径单测与 Host `state()` 的投影/封顶/缺投影不猜值测试。
- **设置界面左右布局与精简文案**：设置弹窗加宽至 620px，7 个设置项改为左侧“名称 + 一行说明”、右侧控件；文案压缩为排列方式（纵向 / 横向）、Router 模型、索引模型、新会话模型、自动执行追问（保留追问 / 采用首个建议 / 交给 RA 判断）、跟踪范围（3–90 天）、展示会话轮次；错误提示改为“模型目录不可用，暂时无法切换模型。”；窄面板（<680px）自动退回上下排列。UI 测试断言弹窗宽度、左右位置、短说明与旧长文案消失。
- **画布展示会话轮次**：设置新增“画布展示会话轮次”（`settings.showTurns`，默认 `false`，按项目持久化）；开启后每个会话节点下方（横向排列时右侧）展示其已完成轮次为只读小节点（`Tn` + 用户提问截断 + 该轮时间 `timeLabel`），按轮次升序排列，点击仅高亮该轮、不改变选中会话/不触发打开或分叉；`layout.js` 支持轮次异构尺寸节点、`edgePath`/`boundsOf`/`centerOn` 按节点自身宽高计算、`fitSelection` 仅以会话为根并防环；`publicRow().boundaries` 增加 `timeLabel` 与空值回退。
- **审查修复**：`BriefPipeline` 按会话串行化构建并合并防抖队列（轮询不再并发重复摘要）；`ask` 仅在 composer 值变化时写 `settings`；`raMode` 对齐不再覆盖用户手动选择；`ProposalCard` 仅对 `route`/`fork` 显示“换目标”；`refresh` 丢弃过期项目的慢响应；`repairWorkspaceMembers` 在 Workspace 未就绪时不提前标记；移除未用 `low`、`markSummary`、`listBriefs`、`deleteBrief`；文档按代码同步（回填口径、测试计数、API 示例）。`npm test` 90 项。
- **手动派发**：选中画布节点后，输入区顶部显示会话名和“指定 / 分叉 / 新会话”；分叉可选轮次。用户在手动模式已明确目标和动作，因此直接执行并只记录审计，不再生成待确认提议；`auto` 仍强制关闭。Host 的 `manual` 操作保留 `manual:true` 记录与 `resultSessionId` 失败恢复。
- **全部会话两列**：弹窗改为两列网格，宽度上限 760px；窄面板（<620px）自动退回单列，滚动与底部固定不变。
- **操作权限联动**：进入 Router 时读取 RA 会话的 `plan` 投影并对齐模式下拉（新增只读 `raMode`），不再因保存过“计划模式”而显示与 Router 会话不一致的状态；计划模式仍作为目标会话的派发设置。
- **提议可纠正**：卡片显示任务原文；新增“换目标”“重新判断（可带一句纠正）”；多张待确认提议显示 `1/2` 队列序号。派发/取消/失效后任务不再回填输入框。
- **工作区归属修复**：Router 新建会话与 Router 会话改为传 `workspaceId` 创建，分叉子会话在 fork 后幂等 `attachSession`，旧版遗留的 Router 会话在 `ensureRA` 时补挂；首次读取项目时还会一次性把 cwd 属于该项目但不在成员表里的非 subagent 会话补挂到工作区，不再落到 DSH 侧栏「未分组」。
- **全部会话**：原“未跟踪会话”改为“全部会话”，列出当前项目全部会话；复选框表示是否纳入索引，勾选/取消后点“应用更改”批量生效，并显示原因（超出跟踪范围 / 已手动取消索引）。Host 新增 `allSessions` / `tracking` 操作与 `state.allSessions`。
- **RA 失败可见**：判断结束但没有提议时显示“Router 未完成”，提供重新判断、换模型、取消任务；运行中可取消，超过 60 秒提示可能卡住；目标运行中提示任务会排队。
- **索引确认**：首次打开不再自动调用模型，先显示索引确认卡（跟踪窗口、会话数、开始/稍后）；稍后仍可路由，画布上方保留提示条；已确认的索引在 Host 重启后续跑，失败可重试。
- **跟踪范围设置**：设置中可选最近 3/7/14/30/90 天；项目下拉同时显示“会话数 · 跟踪数”。
- **操作权限合并**：模式与权限合并为一个“操作权限”下拉（工作区内修改 / 完全访问 / 计划模式），去掉只读选项；提议卡只在会改变目标时显示 before → after，目标未知不再显示成“工作区”。
- **自动执行的追问策略**：新增 `settings.autoAsk`；默认 `keep`（自动执行下仍可追问、由用户回答），可选 `suggest`（自动采用 RA 的第一个建议项继续判断）或 `decide`（禁止追问，要求直接选择）。
- **双模型拆分**：新增“索引模型”，只用于首次索引和后台摘要刷新；Router 模型只用于对话/路由判断；新会话模型文案改为“新建和分叉”。
- **节点上下文**：压缩按钮从节点移除，改为环形进度 + 百分比；压缩只保留在详情。
- **历史**：移除“与 RA 的对话”tab 和手动刷新，改为“打开 RA 会话”入口 + 派发记录；Host 不再轮询 RA 消息文本。
- **清理**：删除 `state.lastSeen` 及其写入/prune 逻辑；项目下拉计数改为“16 会话 · 13 跟踪”。
- **测试**：`npm test` 104 项单元/Host（上下文投影口径/封顶/未知态、索引确认/跳过、自动追问三策略、手动派发直发、换目标、重新判断、取消任务、设置持久化、会话索引勾选、工作区归属与一次性迁移、RA 模式读取、轮次网格/搜索定位/去重与冲突 ID、空 label/time、模型目录迁移与工具边界）；UI 验收更新手动派发条、环形进度、索引确认卡、两列会话索引弹窗、模式联动、历史入口、设置左右布局/精简文案，并新增轮次展示、轮询高亮、Escape、轮次搜索、关闭后重新适配断言，以及 0.3.0 的工具白名单/模型目录验证；并修复失败后残留 DSH Web 进程。

界面与设置修正。

- **设置**：移除 RA 模型/新会话默认模型里的“跟随部署默认”选项；未保存过选择时预选部署默认模型，下拉直接列出部署模型。
- **未跟踪会话**：去掉顶部提示语；只有列表区域滚动，底部操作区固定；弹窗最大高度限制为 `min(560px, 100% - 40px)`，长列表不再撑满面板；“恢复所选”按钮不再拼接勾选数量。
- **输入区**：输入框加高（3 行，最小 88px）；恢复 switch 旁的“自动执行”文字；tooltip 改为面板内自绘气泡（悬停/聚焦显示，不再用系统 title）。
- **控件**：下拉箭头改为 SVG chevron，展开时绕自身中心旋转 180°；节点与详情的压缩图标改用提供的 `压缩.svg`（1024×1024 填充图形）。
- **会话详情**：移除“分叉点”区块；分叉点只在提议卡上调整。节点时间/上下文行改为底部对齐，利用为两行标题预留的高度。
- **项目切换**：项目下拉恢复为全部项目；切换项目后按该项目重建画布与未跟踪列表并重新适配视图。顺带修复 `state()` 把全局摘要直接传给 `collect()` 导致树/未跟踪跨项目泄漏的问题；新增 Host 回归测试。
- **下拉框**：用自绘 listbox 替换原生 `<select>`，闭合态与展开态共用字号/主题 token；支持分组、勾选态、键盘导航、点击外部关闭、对话框内浮层不被滚动容器裁切。项目/模式/权限/分叉点/设置项全部切换。
- **字号**：整体上调一档（节点标题 13.5、正文/下拉 13、辅助 11.5–12），原生弹层在 Windows 上放大字体的问题随之消失。
- **输入区标签**：去掉底部“默认需要确认…”提示行和发送按钮左侧的“标准 · 工作区”标签；switch 保留“自动执行”文字。
- **未跟踪会话**：每行改为复选框（勾选即同意恢复），底部显示“已勾选 n / 总数”与“恢复所选”；未勾选时按钮禁用，可全选/取消全选后批量恢复。
- **窄窗口**：实测输入区（含提议卡）高度并写入 `--dra-composer-top`；容器宽度不足 1100px 时缩放控件移到输入区上方，不再被遮挡；适应画布的底部预留也改用实测值。
- **测试**：74 项单元/Host；UI 验收新增下拉字体一致、弹层不裁切、勾选恢复、项目切换数据隔离、缩放控件无重叠断言。

## 0.1.1 — 2026-11-20

审查修复版。

- **新鲜度**：`SessionReader` 的 live 会话按日志 revision 缓存，修复“turn 进行中轮询后，turn/end 仍读旧快照”导致 brief/边界不刷新、route 反复 `409 target-changed` 的问题；补回归测试。
- **导航**：`uiWorkspace.openSession` 懒解析并改传 `SessionId` 字符串（原来传 `{ sessionId }`，`resolveTarget` 取到 undefined，点击“打开会话”无反应）；UI 验收新增该路径。
- **工具边界**：RA preset 对继承的全局工具建 deny 名单，并在 `tools/change` 时增量刷新（覆盖 MCP 等动态注册工具）；`tools.guard` 只允许四个 `ra_*` 工具作为执行兜底；preset 显式挂 native executor，PTC 部署也不会暴露 `run_code`。
- **派发幂等**：proposal 增加 `executing` 认领与 compare-and-set；并发 confirm/answer 只执行一次；fork/new 产生会话后失败会标记 failed 并保留 `resultSessionId`，不再重试产生重复子会话。
- **校验 fail-closed**：目标 `lastSeq` 读不到时拒绝执行，不再跳过目标变化校验。
- **任务归属**：answer 的回复信封携带原任务与设置；`ra_propose` 以 RA 最新用户消息里的信封为准；手动对话则优先使用工具参数，修复“回答旧追问却派发新任务”。
- **设置**：模型可显式清空（跟随部署默认），局部设置不再重置布局；RA 会话 busy/writer-held 时不再重建并孤立原对话。
- **设置/投影**：修正 `summary.projections.values.*` 层级；`ra_tree` 的 `includeStopped` 明确为计数；计划/权限切换失败会回滚。
- **性能与清理**：state 轮询只列一次会话、批量写 summary、索引进度节流；dispatch 历史尾部读取并裁剪到 `maxHistory`；过期 proposal/brief/state 行定期清理；边界列表按上限下发（树 100、ra_tree 30、ra_brief 200，附 `boundaryCount`）。
- **可靠性**：跨进程 sidecar 文件锁 + 写入前重读合并；损坏 state 归档为 `state.json.corrupt-*`；`ensure()` 失败可重试；brief 路径校验；写操作校验项目路径；probe 每次 state 刷新；`connection` 通过 `ctx.inject` 等待挂载。
- **隐私**：brief、dispatch 历史按 `sk-…` / `Bearer …` / key-value 模式脱敏；`.dsh_RA/.gitignore` 改为只含 `*`，不再出现在 `git status`。
- **测试**：73 项单元/Host 集成；UI 验收新增“打开会话”导航与真实 Router preset 工具边界断言。
- **兼容性**：`engines.dsh` 改为 `>=0.2.2-0 <0.3.0-0`，允许 0.2.2 预发布版并拒绝缺少 `tools.guard` 的旧版本。

## 0.1.0 — 2026-11-19

首个可运行版本。

- Host 插件 + `router` Agent preset（4 个只读/提议工具）。
- 项目级 `.dsh_RA` sidecar：跟踪、brief、提议、派发历史、设置、probe。
- 真实 DSH 0.2.2 适配：`connection.fetch` 认证 `/api/router/*`、`atSeq` fork、session projections、会话级 plan/permission、`/compact`。
- 画布：纵向/横向、无限平移缩放、适应/最近、搜索定位、节点上下文/压缩。
- 提议：继续/分叉/新建/追问；token + lastSeq + 项目 + 过期校验；目标变化 409。
- 自动执行：显式开关；auto 下禁止 ask；历史留痕。
- 停止/恢复父会话语义；未跟踪列表；首次接入进度与断点续跑。
- 深浅色 token、窄屏容器查询。
- 测试：40 项单元/Host + 真实 DSH Web/Edge UI 验收。
- 文档：README / API / ACCEPTANCE / TROUBLESHOOTING。
