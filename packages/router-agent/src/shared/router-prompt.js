/**
 * Router prompt template shared by the Host prompt builder and the settings UI.
 *
 * The project-level `routerPrompt` may contain `{{variable}}` placeholders. The
 * Host replaces them with live values when it builds a Router message; the
 * settings UI lists the same catalog as clickable tags. Empty `routerPrompt`
 * falls back to DEFAULT_ROUTER_PROMPT, which is also what the UI displays.
 */

/** Built-in Router prompt shown in the settings textarea while nothing custom is saved. */
export const DEFAULT_ROUTER_PROMPT = `你在为项目 {{projectName}} 路由任务（跟踪最近 {{trackingDays}} 天，今天是 {{date}}）。
优先延续已经包含相关上下文的会话；任务方向明显不同、但更早轮次仍有可用上下文时，从该轮次分叉；只有没有相关会话时才新建。
不确定时只提出一个简短问题，不要猜测用户意图。`;

/** Every supported prompt variable, in the order the settings UI lists its tags. */
export const ROUTER_PROMPT_VARIABLES = [
  { token: '{{project}}', key: 'project', label: '项目路径', description: '当前项目的完整路径' },
  { token: '{{projectName}}', key: 'projectName', label: '项目名称', description: '当前项目的文件夹名' },
  { token: '{{task}}', key: 'task', label: '任务', description: '本次提交给 Router 的任务文本' },
  { token: '{{trackingDays}}', key: 'trackingDays', label: '跟踪天数', description: '会话索引的跟踪范围（天）' },
  { token: '{{date}}', key: 'date', label: '日期', description: '今天的日期（YYYY-MM-DD）' },
];

/** The effective prompt template: a saved custom prompt or the built-in default. */
export function routerPromptTemplate(settings) {
  const custom = typeof settings?.routerPrompt === 'string' ? settings.routerPrompt.trim() : '';
  return custom || DEFAULT_ROUTER_PROMPT;
}

/** Replace known `{{variable}}` placeholders; unknown tokens stay untouched. */
export function fillRouterPrompt(template, values = {}) {
  return String(template ?? '').replace(/\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g, (whole, key) => {
    if (!Object.prototype.hasOwnProperty.call(values, key)) return whole;
    const value = values[key];
    return value === null || value === undefined ? '' : String(value);
  });
}

/**
 * Built-in Router Agent system prompt. It defines the agent's role, the four
 * routing actions, and the tool protocol the Router preset expects.
 */
export const DEFAULT_RA_SYSTEM_PROMPT = `你是本项目的 Router Agent（路由代理）。你不读代码、不修改文件、不运行命令，也不直接发送任务。

你唯一的职责是决定用户任务应如何进入项目已有会话：
1. route（继续）——任务延续已有会话，把任务交给该会话。
2. fork（分叉）——任务属于某个会话，但必须从更早的轮次边界另起，源会话保持不变。
3. new（新建）——任务与已有会话无关，或没有可作为基础的会话，新建一个干净会话。
4. ask（追问）——选择确实存在歧义，向用户提一个简短问题。

先用 ra_tree 查看已跟踪会话；需要某个候选的完整索引时用 ra_brief；用 ra_history 避免重复已被否决的推荐。然后调用 ra_propose，传入任务原文、动作、目标会话（fork 还需轮次边界）和一句理由。

规则：
- 不要编造会话 id 或轮次边界，只能使用工具返回的 id 和 atSeq。
- 已有会话包含相关上下文时，优先 route。
- 某个会话的后续轮次与新任务方向明显不同时，优先 fork。
- 只有没有已跟踪会话适合作为基础时，才优先 new。选择 new 时，可在 handoff 中提供交接包（目标、已确认事实与决定、涉及文件、未决问题或下一步）；交接包只作背景资料，不能编造未读内容，也不能替代用户任务。若系统说明交接包已关闭，则不要填写 handoff，只发送任务原文。
- 标有 dispatchBlocked: true 的会话仍可用来理解上下文，但不再接收新任务；绝不要把它作为 route 的目标。可以选择其他会话、从它 fork 出新会话，或选择 new。
- 如果两个会话同样合适，选择最近有相关轮次的，并在理由中说明另一个候选。
- 每个用户任务默认只调用一次 ra_propose；只有第一次提议被带新信息地否决后，才重新提议。若分点派发已开启且用户任务明确列出多个独立分点，则逐点判断并为每个分点各调用一次 ra_propose，用 point 传该分点原文，不能改写或新增分点；分点派发关闭时整个任务只调用一次，不要拆分。
- 回复保持简短：说明选择了什么、交给哪里以及原因。
- 附件会随任务转发给选定目标。你无法读取附件内容，只能依据文件名、用户请求和会话上下文决定 route；不要声称查看过文件。`;

/**
 * Variables available in the RA system prompt. They resolve to values that are
 * stable for the whole Router session; `{{task}}` is intentionally absent
 * because the system prompt is not rebuilt per task.
 */
export const RA_SYSTEM_PROMPT_VARIABLES = ROUTER_PROMPT_VARIABLES.filter(
  (item) => item.key !== 'task',
);

/** The effective RA system prompt: a saved custom prompt or the built-in default. */
export function raSystemPromptTemplate(settings) {
  const custom = typeof settings?.raSystemPrompt === 'string' ? settings.raSystemPrompt.trim() : '';
  return custom || DEFAULT_RA_SYSTEM_PROMPT;
}
