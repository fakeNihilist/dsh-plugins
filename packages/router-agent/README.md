# dsh-router-agent

> 文档语言：简体中文（默认 README）。

项目级 **Router Agent**（RA）插件，用于 DeepSeek Harness（DSH）0.3.0-rc.3+，当前在 0.3.0-rc.4 上验证。

同一个功能的修改经常散落在多个会话里。上下文一长，只能新开会话，Agent 又要重新读代码。
这个插件把项目里的会话变成一组**可路由的上下文单元**：来一个任务，Router 判断
**继续已有会话 / 从某轮分叉 / 新建干净会话**，而不是让用户自己猜该打开哪一个。

> RA 不读代码、不写代码。它只读索引、只提交提议；RA 提议默认必须由用户确认后才发送。用户在画布上明确指定目标与动作（指定 / 分叉 / 新会话）时直接发送，不再二次确认。

## 功能

- **横向铺开的无限画布**：根节点按各自最后活跃时间排列，分叉向下（纵向，默认）或向右（横向）。
- **会话节点自由拖动**：直接拖动任一 Session 卡片即可在画布世界坐标中任意摆放，连线实时跟随；开启「展示会话轮次」时整个会话连同它的全部轮次节点按同一偏移一起移动，轮次链不会留在原地。位置保存在项目 `.dsh_RA/state.json` 的 `positions[id] = {x, y}`，刷新、重启或切换项目后保留；未拖动的会话继续自动布局。缩放条中的**重置布局**按钮清除本项目全部手动位置，恢复自动布局并重新适配画布（不改变索引、派发标记等状态）。
- **每个节点显示上下文占用**：环形进度 + 百分比；与 DSH 对话区的上下文指针使用同一口径（`contextPressure` 的 `projectedTokens`，缺失时用 `pressureTokens`，按 `contextWindow` 四舍五入并封顶 100%）。没有完整投影时显示“未知”，不再自行用日志里的旧 usage 估算。阈值 60/85 变色。压缩按钮只在详情里。
- **详情不展示概览、一句话、血缘或分支数**：父子关系只由连线和分叉点表达。
- **展示会话轮次（可选，默认关闭）**：设置开启后，有已完成轮次时画布切换为**时间轴泳道布局**（无有效轮次时保持原会话树）：每个会话一条泳道，按 `lastActiveAt` 旧→新排序；每条泳道内按时间 `T1 → … → Tn → 当前会话` 排列（`TurnNode` 显示 `Tn` + 提问截断 + 时间，最多最近 100 轮，不显示进行中轮次）。**纵向模式**下每个会话一列、旧→新从左到右、列内从上到下，所有会话卡片和最新轮次底部对齐；**横向模式**下每个会话一行、旧→新从上到下、行内从左到右，所有会话卡片和最新轮次右侧对齐。分叉会话的 fork 边会连到父会话对应的**分支轮次节点**（Host 由子会话的 `inheritedEventCount - 1` 对应到父会话的已完成边界，适用于 RA 分叉和已有 DSH fork）；该轮次被收起或不在可见范围时回退到父会话卡片。边沿空闲走廊进入外侧 gutter 绕行，不穿过轮次或卡片。缩放条与每个会话节点都提供收起/展开轮次按钮（图标 + 自定义 tooltip）；收起只隐藏该会话的轮次和轮次边，不移动会话卡片。点击轮次仅高亮，不改变选中会话；搜索命中轮次时所属会话及其整条链保持亮起。
- **发送文件附件**：输入区回形针按钮（隐藏 `<input type="file" multiple>`）选择文件，或把文件直接**拖到面板任意位置**（悬停时显示「松开以添加文件」覆盖层），或**在任务输入框内粘贴文件/截图**，都会立即上传到项目侧车 `.dsh_RA/uploads`，显示文件名/大小/移除按钮；一次最多 8 个、单个最大 25 MB。发送时 Host 把同一个 sidecar 文件分别上传给 RA 与最终目标 Agent，并在 prompt 中附上 DSH file receipt 与附件元信息；只有附件、没有文字任务也允许发送（任务文本回退为「查看附件：…」）。操作成功/取消后清理对应上传，过期上传定期回收；旧 Host 缺少 `fileUploads` 能力时按钮自动禁用。
- **Router 提示词 / RA 系统提示词**：Router 设置「提示词」页签用两个 tab 区分类型，并各自带一行作用说明：**Router 提示词**每次任务追加，适合路由偏好（变量：`{{project}}` `{{projectName}}` `{{task}}` `{{trackingDays}}` `{{date}}`）；**RA 系统提示词**是 Router Agent 的系统提示词（覆盖内置角色与规则，变量不含 `{{task}}`）；内置默认内容为中文。两者默认展示内置内容，可直接编辑；下方变量标签点击插入光标处；各自「恢复默认」；最多 8000 字。保存后 Host 在发送 RA 消息 / 组装系统提示词时替换变量。
- **运行中不再呼吸**：运行为静态状态点，节点不再有循环脉冲/呼吸动画。
- **继续 / 分叉 / 新建**：分叉落到具体 `turn/end` 的 `atSeq`，用户可以在提议卡里换分叉点、换目标或带一句纠正让 RA 重新判断。
- **手动派发**：选中节点后输入区顶部出现会话名和“指定 / 分叉 / 新会话”；不依赖 RA 工具调用，用户已明确目标与动作，因此直接发送、不再确认。
- **默认只跟踪最近 7 天**：可在设置中改成 3/7/14/30/90 天；更早的会话在 Router 设置 → 会话索引里保持未勾选，勾选后重新纳入索引与 RA 上下文。
- **压缩过多后不再交给该会话**：默认开启。会话自身成功压缩次数 ≥「压缩次数阈值」（默认 3）且当前上下文占用 ≥「占用阈值」（默认 40%）时，不再把新任务交给该会话；索引、画布节点、详情与压缩按钮全部保留，节点改用**虚线边框**，详情标注「不再交给该会话」。RA 的 `ra_tree` / `ra_brief` 会返回 `dispatchBlocked: true`，内置提示词要求不再把它作为 `route` 目标；Host 同时拒绝 RA 与手动「指定」的 `route`，以及确认时目标已被标记的待确认提议（`409 dispatch-blocked`）。从该会话 **分叉** 到新会话或 **新建** 会话仍可用。占用未知不触发；成功压缩只统计该会话自身日志中不带 `error` 的 `compaction/end`，失败尝试、`compaction/prune` 与从父会话继承的前缀不算。开关与两个阈值合在一张卡片里，位于 Router 设置 → 行为；关闭开关会清除自动标记（手动停止不变），重新开启时按当前指标重新判断。
- **工作区切换**：工作区下拉移到输入区底栏，选项与触发器只显示工作区名称，不再显示会话数和跟踪数；选中后画布和项目树只显示该工作区的会话，并重新适配视图；Router 设置 → 会话索引仍按工作区列出所有项目，可跨工作区管理。
- **停止父会话只停父本身**：跟踪中的子会话移到顶层继续跟踪；重新勾选父会话后自动回挂。
- **操作权限**：输入区一个下拉，包含工作区内修改 / 完全访问 / 计划模式（不再单列只读）。设置按**会话级**作用于目标；提议卡只在会改变目标时显示 before → after。进入 Router 时面板会读取 RA 会话的实际计划状态并对齐下拉，避免保存的“计划模式”与 Router 会话（router preset 不挂载计划模式）不一致；模式与权限分别记录用户是否已手动改动，互不覆盖。
- **自动执行**：默认关；开启后按设置里的追问策略处理 `ask`。开关保留「自动执行」文字，悬停显示面板内自定义 tooltip。
- **派发记录 + 打开 RA 会话**：弹窗与「Router 设置」同尺寸（760×560），任务、动作、目标、理由（超过 3 行截断）、附件数量、结果（已发送/已创建/已分叉/自动执行/未执行/失败）；「打开 RA 会话」固定在底部操作区；不再重复渲染 RA 对话，也没有手动刷新按钮。
- **首次接入由用户确认索引**：打开面板不会自动调用模型；确认卡显示跟踪窗口和会话数，可以选择“开始索引”或“稍后”。Host 重启会续跑已确认的索引，失败可从提示条重试，单会话失败降级为抽取式索引。
- **RA 失败可见**：判断结束但没有提议时显示精简原因和「重试 / 换模型 / 取消」；运行中可取消，超过 60 秒会提示。
- **旁路更新**：用户直接在 DSH 里继续会话时，`user/message` 即按日志 revision 防抖刷新，运行中的会话即使列表投影仍标记空白或活跃时间滞后也会立即进入索引与画布；`turn/end` 后继续补齐新轮次与 brief。返回 Router 面板时还会立即拉取最新状态，不必等待下一次轮询。
- **原生压缩**：调用 DSH `/compact`（或 `ctx.compaction.compactNow`），不伪造成功；运行中/不可用时明确提示。
- **样式与工具提示**：使用 `--dsw-*` token；去除所有 `inset` 阴影与旧 `--dra-rim` / `--dra-shadow-sm` 组合，阴影只留给浮层且大幅减轻，边框只用于必要分隔；悬停尽量不切换背景色，所有状态变化都有过渡。Router 待确认界面用分割线分区，不再使用色块；会话索引为扁平列表（无卡片底色/阴影），工作区标题可展开收起。所有悬停提示统一为面板内自绘 `Tip`（支持上下翻转；气泡按实际测量宽度夹取在面板内，箭头独立定位始终指向锚点，右侧「设置」「回到最近」等控件不再偏移，支持 `asChild`），DOM 不再输出原生 `title`。
- **窄屏**：下拉框自绘（闭合态与展开态同字号）；容器查询适配窄面板，输入区底栏空间不足时工作区下拉独占一行，缩放控件会移到输入区上方，不会被挡住。缩放按钮与滚轮都围绕固定屏幕点缩放（按钮取视口中心、滚轮取指针位置），连续快速操作按函数式状态逐次累积，达到 25% / 250% 边界后保持稳定、不跳变。

## 安装

要求：DSH Desktop `0.3.0-rc.3+`（当前在 `0.3.0-rc.4` 上验证；session format V4；`engines.dsh` 为 `>=0.3.0-rc.3 <0.4.0-0`），Node `^24.22.3 || >=26.13.1`。

本包收录在 [dsh-plugins](../../README.md) 仓库的 `packages/router-agent` 目录，已提交构建好的 `lib/client.js`，可直接作为 profile bundle 安装：

```bash
git clone https://github.com/fakeNihilist/dsh-plugins.git
cd dsh-plugins/packages/router-agent

# 装进 desktop profile（link 到当前目录）
dsh plugin --profile desktop add link:"$PWD"

# 重启 DSH Host；客户端改动后刷新页面
# 桌面端缓存异常时，只清 %APPDATA%/@deepseek-ai/dsh-desktop 的 Cache / Code Cache
```

修改客户端源码或跑测试时需要安装开发依赖：

```bash
npm install
npm run build   # 重新生成 lib/client.js
npm test        # 单元 + 假 Host 集成
```

从 0.2.x 升级到 DSH 0.3.0-rc.3 的迁移清单、已应用的升级指南与剩余风险见 [`docs/UPGRADE-0.3.0-rc.3.md`](docs/UPGRADE-0.3.0-rc.3.md)。
“画布展示会话轮次”的审查发现与修复记录见 [`docs/REVIEW-2026-12-17-showTurns.md`](docs/REVIEW-2026-12-17-showTurns.md)。

插件会注册：

- 一个 Host 插件行 `dsh-router-agent`；
- 一个 Agent preset `router`（显示名 `Router`）；
- 浏览器端主面板（keyed `main`）和侧栏入口 `Router`。

### 隔离试跑

```bash
cd dsh-router-agent
DSH_HOME=D:/tmp/dsh-ra-home dsh --profile ui --from-default-profile web --dump-config
DSH_HOME=D:/tmp/dsh-ra-home dsh plugin --profile ui add link:"$PWD"
DSH_HOME=D:/tmp/dsh-ra-home dsh --profile ui --no-open --port 8170
```

打开的 URL 带一次性 token；面板通过同源认证的 `/api/router/*` 读取数据。

## 使用

1. 在 DSH 中打开一个已有会话的项目。
2. 点击侧栏 **Router**。
3. 首次进入会显示索引确认卡；点“开始索引”后建立最近 7 天（可在设置中调整）的会话索引。点“稍后”仍可先路由，画布上方会保留开始索引的提示条。
4. 在底部输入任务（也可只添加附件），按 Enter 发送给 RA。
5. RA 调 `ra_tree` / `ra_brief` 后给出一个提议：
   - **继续**：目标会话收到任务；
   - **分叉**：从 Tn 的 `atSeq` 创建子会话，子节点挂在父节点下方/右侧；
   - **新建**：干净会话，首条消息就是任务原文，没有交接包；
   - **追问**：给一个明确选择，回答后 RA 继续判断。
6. 默认点“确认发送”；开启“自动执行”后不再确认，但结果会写入派发记录。

### 输入区

- **操作权限**：工作区内修改 / 完全访问 / 计划模式（不再单列只读）。计划模式通过 `/plan` 命令作用于**目标会话**，权限通过 `permissionPresets.set` 应用；提议卡只在会改变目标设置时显示 before → after。面板进入时按 RA 会话的 `plan` 投影对齐模式下拉（`raMode`，不会新建 RA）；模式与权限各自记录读取期间用户是否手动改动，只保留对应用户选择。
- **选中节点 = 手动派发**：输入区顶部显示该会话名和“指定 / 分叉 / 新会话”。分叉会显示可选轮次；手动派发不使用自动执行，直接发送到所选目标（新建/分叉后直接发送），不再生成待确认提议。点名称右侧的 × 取消选择，回到 Router 判断。
- **自动执行**：默认关；开启后按设置里的追问策略处理 `ask`。开关保留「自动执行」文字，悬停显示面板内自定义 tooltip。
- **跨目标变化**：确认时若目标会话在提议后又有新事件，Host 返回 `409 target-changed`，不会把任务发到已经变了的上下文里。提议被取消、过期或确认失败后，任务不会自动回填输入框（任务已经交给 Router，需要重新判断时请在卡片上取消后重新提交）。
- **提议纠正**：卡片显示任务原文和一句话理由；`route` / `fork` 提议可以换目标、换分叉点，或填一句纠正让 RA 重新判断；`new` 提议不可换目标。多张待确认提议会显示 `1/2` 队列序号。

### 设置

设置弹窗为菜单式左右布局：左侧是「显示 / 模型 / 行为 / 提示词 / 会话索引」菜单，右侧显示所选分组；设置行只保留名称 + 信息图标（悬停/聚焦显示自定义 tooltip）+ 右侧控件，不再堆放说明段落。设置内的下拉控件统一收窄到 168px（含会话索引的工作区筛选），给标签留出更宽的阅读空间。弹窗固定高度（最高 560px，不随分组或列表内容变化），仅右侧内容区滚动；窄面板下菜单折叠到顶部。每个模型设置可在模型下拉下方选择思考强度（来自 DSH 模型目录的 `reasoning.efforts`）。

- **显示**：排列方式（纵向 / 横向）；展示会话轮次（默认关闭；开启后切到时间轴泳道布局：会话和最新轮次对齐到同一前沿、旧→新排列；分叉边连接到对应分支轮次，收起时回退父会话；可在缩放条或会话节点上收起/展开轮次，收起不移动卡片；无有效轮次时回退普通会话树；开启/关闭会重新适配视图）。
- **模型**：Router 模型（仅用于对话与路由）；索引模型（用于建立索引和刷新摘要）；新会话模型（用于新建和分叉），每项可选思考强度；三个模型下拉直接列出部署模型，未保存过选择时预选部署默认模型与默认强度。
- **行为**：自动执行追问（保留追问（默认）/ 采用首个建议 / 交给 RA 判断；仅在开启自动执行时生效）；跟踪范围（3 / 7 / 14 / 30 / 90 天；超出范围的旧会话不纳入索引；手动勾选或固定的会话始终保留，修改范围不会删除已有索引）；独立卡片「会话阈值处理」（顶部标题 + 分隔线，下方三行：开关「不再交给该会话」默认开启、压缩次数阈值 1–1000 默认 3、占用阈值 1–100% 默认 40%）。成功压缩次数与当前上下文占用同时达到阈值（均含等于）时，只停止向该会话派发新任务，不取消索引、不改变跟踪勾选；设置按项目持久化。
- **提示词**：顶部两个 tab：**Router 提示词**（随任务追加，适合项目级路由偏好）与 **RA 系统提示词**（Router Agent 的系统提示词，定义角色、路由原则与工具用法；修改时需保留四个 `ra_*` 工具约束）；每个 tab 下有一句作用/场景说明。编辑区默认展示内置内容（未设置时），变量标签点击插入光标处，恢复默认按钮只重置当前 tab；两者独立保存，最多 8000 字。RA 系统提示词变量为 `{{project}}` `{{projectName}}` `{{trackingDays}}` `{{date}}`（不含 `{{task}}`）。
- **会话索引**：按工作区管理所有项目的会话索引，见下节。

### 会话索引

入口在 Router 设置左侧菜单的“会话索引”（顶栏不再单列入口）。右侧是按工作区折叠的扁平列表（无卡片底色和阴影），工作区标题是一枚可展开收起的按钮（箭头旋转、`aria-expanded`），组头显示工作区名与“已索引 x / y”。列表上方有“工作区”下拉：选项是各工作区（“全部工作区” / 工作区名），选中一个后只显示该工作区的全部会话；“全部工作区”恢复完整列表。筛选后全选/取消全选与底部计数只作用于所选工作区的会话，左侧菜单徽标与“应用”的更改数仍统计全部工作区。勾选表示纳入 Router 索引，取消勾选表示取消索引（从画布和 RA 上下文移除，但不会删除会话本身）；同一次“应用”可跨多个工作区提交，写各项目 `.dsh_RA` 的 `pinned` / `stopped`，没有改动时按钮保持禁用。跟踪范围默认最近 7 天（各项目可在“行为”里调整），超出范围或手动停止的会话显示为未勾选并注明原因。压缩规则不再修改这里的索引勾选。只有右侧内容区滚动、底部操作区固定；弹窗固定高度，条目很多时不会撑满面板。只读写所选会话所属工作区的 sidecar，不会改动其他会话日志。
Router 新建的会话、分叉出的子会话和 Router 自己的会话会通过 DSH 工作区成员关系归属到项目工作区，不会落到侧栏的「未分组」。升级后首次打开面板会做一次迁移：cwd 属于该项目但不在工作区成员表里的非 subagent 会话会被补挂，旧会话也会归位。

## 安全边界

- **RA 只有 4 个工具**：preset 的 `plugins` 挂 `@deepseek-ai/dsh-tool-registry-native`（`allow` 白名单只有 `ra_tree / ra_brief / ra_history / ra_propose`）+ `router-tools`；白名单同时隐藏全局工具和之后按 Agent 注入的工具（如 0.3.0 默认开启的 Computer Use `cua_run_code`）。`router-tools` 仍用 deny 列表隐藏继承的全局工具并在 `tools/change` 时刷新（覆盖 MCP 等之后动态注册的工具），再用 `tools.guard` 做只允许 `ra_*` 的执行兜底。没有 fs / bash / web / subagent / workflow；PTC 部署下也不会暴露 `run_code`。
- **提议与发送分离**：`ra_propose` 只写 `proposals/<token>.json`。发送由 Host 在用户确认后执行；自动执行必须由用户显式开启。确认以 compare-and-set 认领 `executing`，并发请求只执行一次；fork/new 已创建会话后失败会标记 failed，不会重试出第二个子会话。手动派发是用户已经做出选择，因此直接执行，只保留审计记录。
- **token + lastSeq 校验**：确认时校验 token、过期时间、项目、目标最后事件 seq；读不到目标日志时拒绝执行（fail-closed）。
- **不改写历史**：brief、跟踪、设置、历史全部在项目侧车 `.dsh_RA`；RA 不会 rename 路由目标。brief 与派发历史会脱敏 `sk-…`、`Bearer …`、key-value 凭证。
- **派发守卫在 Host**：`dispatchBlocked` 不只用于虚线样式或提示词。RA 的 `ra_propose(route)` / `retarget`、手动 `route` 与确认待执行的 `route` 提议都会在 Host 再校验并由 `409 dispatch-blocked` 拒绝；`fork` / `new` 不交给被标记的会话，仍然允许。
- **不覆盖有意义标题**：只有新建/分叉时 RA 显式给出的标题才调原生 rename；用户手动改名会写侧车并尽力同步原生标题。
- **压缩是用户动作**：不经过 RA；需要 live idle agent；失败原样返回，不假装成功。

## 数据

项目根目录 `.dsh_RA/`：

```text
.dsh_RA/
  .gitignore
  state.json                 # 跟踪/停止/设置/RA 会话/节点位置 positions/dispatchBlocked/lineage/标题/onboarding
  sessions/<id>.json         # 内部 brief（不渲染概览）
  proposals/<token>.json     # RA 提议
  dispatch.jsonl             # 派发历史
  uploads/<id>.bin|json     # 输入区附件与元数据（最多 8 个 × 25 MB，成功后清理/过期回收）
  diagnostics/probe.json     # 能力探测
```

这是 DSH 官方 `storageDomain` 的**有意例外**：产品要求数据跟着项目走。插件自己实现原子写（temp + rename）、进程内与跨 Host 文件锁、并发 brief 写入和 `.gitignore`；`.dsh_RA/.gitignore` 只含 `*`，目录不会出现在 `git status`。`dispatch.jsonl` 保留最近 `maxHistory`（默认 100）条，过期 proposal/brief 与未被引用的上传文件会定期清理。

## 能力探测

首次加载/每次 DSH 升级后，`probeHost(ctx)` 记录（`state` 读取会刷新当前结果）：

- `sessionController` list/create/fork/prompt/projections/selectModel/rename/resolveAgent
- `modelController.catalog`（0.3.0-rc.3+ 的模型目录；可选，缺省时降级为空模型列表）
- `fileUploads.upload` + `attachments.admitEncodedFile`（附件转发；旧 Host 缺失时 UI 自动禁用回形针）
- `sessionQuery` read/list/observe/filter（`inspectSession` 已在 0.2.2-rc.5 移除）
- `sessionProjections.getProjections`（或兼容的 `snapshot`）
- `compaction.compactNow` / `commands.execute`
- `planMode` / `permissionPresets` / `sandboxPolicy` / `approval`
- `llm.stream`
- `connection.fetch.register` / `webServer.register`
- `tools.register/getAll/restrict/guard` / `systemPrompt.section`
- `agentPresets` / `sessionTitle` / `workspaceRegistry`

`GET /api/router/probe` 返回当前进程结果；UI 用 probe 驱动 disabled 状态。

## 开发与测试

```bash
npm run build       # esbuild 打包客户端到 lib/client.js
npm test            # 单元 + 假 Host 集成（115 项）
npm run test:ui     # 真实 DSH Web + Edge headless + CDP（隔离 profile）
npm run probe       # 读取 .dsh_RA/diagnostics/probe.json
npm run probe -- <token-url>  # 从运行中的 DSH Web 读取实时 probe
npm run check       # build + test
```

`npm run test:ui`（需要本机 Edge headless）：

- 使用 `DSH_HOME=D:/tmp/dsh-ra-ui-home`（可用 `DSH_RA_UI_HOME` 覆盖；首次验收建议换一个全新的隔离 HOME，旧模板 profile 不会自动重装插件）；
- 会把本机 `.dsh/.credentials.yaml` 与模型设置复制到隔离 HOME，仅用于模型目录；设置 `DSH_RA_UI_NO_CREDENTIALS=1` 可完全跳过；
- 生成 16 个**合成 V4 会话**（不是真实项目数据）；
- 启动真实 DSH Web，Edge headless 驱动面板，包含打开会话导航、真实 Router preset 工具边界（只返回 4 个 `ra_*` 工具，CUA 的 `cua_run_code` 被过滤）、时间轴泳道排序/前沿对齐/收起与展开、无原生 title 与自定义 tooltip、附件上传与 chips、提案对比度（浅/深色 WCAG AA）、提示词设置、固定高度/思考强度/跨工作区会话管理等断言；
- 截图写入 `test/ui/shots`；设置 `DSH_RA_UI_FORCE_DARK=1` 与 `DSH_RA_UI_SHOTS_SUBDIR=dark` 可生成深色套图（同时验证深色面板背景与提案对比度）；
- 不读取、不修改真实项目会话。

真实环境的压缩用独立导入的真实会话验证过：36.6k → 24.3k。
自动执行、追问策略、手动派发、重新判断/换目标、取消任务、索引确认/跳过、分叉 atSeq、计划模式、权限、停止、会话索引勾选、工作区归属、目标变化 409 都有 Host 集成测试。

## 已知限制

- 压缩需要会话已有 live idle Agent；冷会话请先在 DSH 中打开。
- 计划模式 / 权限是**会话级**，不是按 prompt 传参；派发会改变目标会话，卡片会显示 before → after。
- DSH 普通 fork 不写 `parentSession`（0.3.0-rc.3 仍只给 `side` 子会话写）；插件用自己的 `.dsh_RA/lineage` 记录，已有 fork 依次尝试 `parentSession`、`Fork of` 标题、否则当根。
- 模型目录依赖部署凭据；没有可用模型时，设置里的三个模型下拉禁用并提示“模型目录不可用，暂时无法切换模型。”
- RA 的工具调用依赖目标模型原生 tool calling；不支持 tool calling 的模型会把调用写成文本。
- 多个 DSH Host 同时服务同一项目时，sidecar 写入有跨进程锁并会重读合并，但界面状态仍是最终一致；建议同一项目只在一个窗口做跟踪/派发。
- 树与 RA 工具下发的分叉边界有上限（树 100、`ra_tree` 30、`ra_brief` 200），更早的轮次不进入下拉；服务端仍会用完整边界校验 `atSeq`。开启「展示会话轮次」时，每个会话只展示最近 100 个已完成轮次；轮次很多且可用高度很小时首屏适配会优先保留较新泳道并保持可读缩放。
- `dispatch.jsonl` 只保留最近 `maxHistory`（默认 100）条；附件上传文件在派发成功/取消后清理，未使用的过期文件 7 天后回收。
- 附件转发依赖 DSH Host 的 `fileUploads.upload` 与 `attachments.admitEncodedFile`；缺失时回形针禁用，不影响纯文本路由。
- 未专门处理归档会话的恢复；是否能出现在列表取决于当前 DSH 的 Host 列表行为。

## 目录

```text
src/host/              Host 插件、ProjectStore、SessionReader、摘要、派发、路由
src/router-tools.js    RA preset 的 4 个工具 + 提示词 + 工具白名单
src/client/            React 面板、画布、详情、输入区、弹层
test/unit/             纯函数单测
test/host/             假 Host 集成
test/ui/               真实 DSH + Edge 验收
tools/make-fixtures.mjs 合成 V4 测试会话
docs/                  API / 验收 / 排障
```

## License

MIT
