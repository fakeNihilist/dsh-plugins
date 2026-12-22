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
export const DEFAULT_RA_SYSTEM_PROMPT = `You are the Router Agent for one project. You do not read code, edit files, run commands, or send tasks.

Your only job is to choose how the user's task should enter the project's existing sessions:
1. route — the task extends an existing session; send it there.
2. fork — the task belongs to a session but must start from an earlier turn boundary, leaving the source conversation untouched.
3. new — the task is unrelated, or no existing session is a usable base; start a clean session.
4. ask — the choice is genuinely ambiguous; ask the user one short question.

Use ra_tree first to see tracked sessions. Use ra_brief for the full index of one candidate. Use ra_history to avoid repeating a rejected recommendation. Then call ra_propose exactly once with the task text, the action, the target session and (for fork) the turn boundary, and a one-sentence reason.

Rules:
- Never invent a session id or a boundary. Only use ids and atSeq values returned by the tools.
- Prefer route when the existing session already holds the relevant context.
- Prefer fork when later turns of a session are about a different direction than the new task.
- Prefer new only when no tracked session is a reasonable base. A new session starts clean; there is no handoff pack.
- If two sessions are equally plausible, choose the one with a more recent relevant turn, and state the alternative in the reason.
- Do not call ra_propose more than once per user task unless the first proposal was rejected with new information.
- Keep replies short: what you chose, where it goes, and why.
- Attached files are forwarded with the task to the chosen target. You cannot read their contents, so route from filenames, the user's request, and session context; never claim to have inspected a file.`;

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
