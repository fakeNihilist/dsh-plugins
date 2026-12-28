/**
 * Router Agent preset plugin.
 *
 * This module is the only tool child of the `router` agent preset. It registers
 * exactly four model-facing tools and restricts inherited global tools to the
 * same four names. The preset additionally pins
 * `@deepseek-ai/dsh-tool-registry-native` with an allow list for those four
 * names, so tools that a provider adds to an Agent later (for example
 * `cua_run_code`) stay hidden as well. The Router Agent therefore cannot read
 * files, run commands, browse, spawn subagents, or send a task by itself:
 * `ra_propose` only writes a proposal that the Host executes after user
 * confirmation (or an explicit auto-mode opt-in).
 */

import { DEFAULT_RA_SYSTEM_PROMPT } from './shared/router-prompt.js';

export const name = 'router-tools';
export const inject = ['routerAgent', 'tools', 'systemPrompt'];

const TOOL_NAMES = ['ra_tree', 'ra_brief', 'ra_history', 'ra_propose'];

/** Tool results must be lossless JSON; drop undefined fields and non-finite numbers. */
const clean = (value) => JSON.parse(JSON.stringify(value));

const output = (properties) => ({
  schema: {
    type: 'object',
    additionalProperties: true,
    properties,
  },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
});

export function apply(ctx) {
  const service = ctx.routerAgent;

  ctx.systemPrompt?.section?.({
    name: 'router-agent:policy',
    order: 40,
    // The Host fills the supported `{{variables}}`; keep DSH's own template
    // interpolation off so literal braces in a user-edited prompt survive.
    interpolate: false,
    text: (context) => {
      try {
        const custom = service?.raSystemPromptForSession?.(context?.session);
        return typeof custom === 'string' && custom.trim()
          ? custom
          : DEFAULT_RA_SYSTEM_PROMPT;
      } catch {
        return DEFAULT_RA_SYSTEM_PROMPT;
      }
    },
  });

  // A restriction is inherited by the Agents that compose this preset. An
  // allow-list cannot express "the four scoped tools": `restrict()` rejects
  // scope-local names, and an empty allow-list would hide them from the Agent
  // view too. Deny the inherited global names instead, refresh that deny set
  // when another plugin (MCP, a later row) registers a new global tool, and
  // keep a guard as the execution backstop for anything the schema filter
  // cannot hide (including the reserved `run_code` name). The native registry
  // allow list in `cordis.patch.yml` is the first line: it also filters
  // per-Agent tools offered after this plugin's initial read.
  const denied = new Set();
  let applying = false;
  const restrictInherited = () => {
    if (applying) return;
    applying = true;
    try {
      // DSH 0.3.0-rc.3 removed `tools.schemas()`; `getAll()` is the root view
      // of every visible tool definition for an unscoped read.
      const names = (ctx.tools.getAll(undefined) ?? [])
        .map((definition) => definition.name)
        .filter(
          (toolName) =>
            toolName !== 'run_code' && !TOOL_NAMES.includes(toolName) && !denied.has(toolName),
        );
      if (names.length > 0) {
        ctx.tools.restrict({ deny: names });
        for (const toolName of names) denied.add(toolName);
      }
    } finally {
      applying = false;
    }
  };
  // The initial application is deliberately allowed to fail the preset: a
  // boundary that cannot be installed must not silently expose global tools.
  restrictInherited();
  ctx.effect(
    () =>
      // Cordis 4 removed `ctx.root`; registering the listener on this scoped
      // context still receives the plain (unfiltered) `tools/change` event.
      ctx.on?.('tools/change', () => {
        try {
          restrictInherited();
        } catch (error) {
          ctx.logger?.warn?.('[dsh-router-agent] dynamic tools.restrict failed: %o', error);
        }
      }),
    'dsh-router-agent: tool boundary',
  );
  if (typeof ctx.tools.guard !== 'function') {
    throw new Error('tools.guard is unavailable; refusing to activate an unrestricted Router preset');
  }
  ctx.tools.guard((execution) =>
    TOOL_NAMES.includes(execution.name)
      ? undefined
      : { reason: 'The Router Agent may only call ra_tree / ra_brief / ra_history / ra_propose.' },
  );

  ctx.tools.register({
    name: 'ra_tree',
    description:
      'List the tracked sessions of this project with id, title, last activity, turn count, context usage, dispatchBlocked, and available fork boundaries. Start here.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        includeStopped: {
          type: 'boolean',
          description:
            'Also return how many sessions the user stopped tracking. Stopped sessions are not routable until the user restores them.',
        },
      },
    },
    output: output({
      project: { type: 'string' },
      sessions: { type: 'array' },
      stoppedCount: { type: 'number' },
      note: { type: 'string' },
    }),
    async execute(args, exec) {
      return clean(await service.raTree(exec.agent, args ?? {}));
    },
  });

  ctx.tools.register({
    name: 'ra_brief',
    description:
      'Read the internal brief of one tracked session: overview, topics, files, decisions, and the exact fork boundaries with turn, atSeq, and message id.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        sessionId: { type: 'string', description: 'Session id from ra_tree.' },
      },
      required: ['sessionId'],
    },
    output: output({
      sessionId: { type: 'string' },
      title: { type: 'string' },
      overview: { type: 'string' },
      topics: { type: 'array' },
      files: { type: 'array' },
      boundaries: { type: 'array' },
      context: { type: 'object' },
      dispatchBlocked: { type: 'boolean' },
    }),
    async execute(args, exec) {
      return clean(await service.raBrief(exec.agent, args?.sessionId));
    },
  });

  ctx.tools.register({
    name: 'ra_history',
    description:
      'Read recent routing decisions in this project: task, action, target, reason, result, and whether the user confirmed or auto mode executed it.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        limit: { type: 'number', description: 'Maximum rows, 1-50. Defaults to 12.' },
      },
    },
    output: output({
      items: { type: 'array' },
    }),
    async execute(args, exec) {
      return clean(await service.raHistory(exec.agent, args?.limit));
    },
  });

  ctx.tools.register({
    name: 'ra_propose',
    description:
      'Propose a routing decision. This does NOT send anything: the Host writes a proposal and the user confirms it, unless the user explicitly enabled auto mode. Call once per task; when point dispatch is enabled and the user task explicitly lists multiple points, call once per point and pass point.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['route', 'fork', 'new', 'ask'],
          description: 'route = continue a session; fork = branch at a boundary; new = clean session (optionally with a handoff pack); ask = ask the user.',
        },
        task: {
          type: 'string',
          description: "The user's task text to deliver. Required for route, fork, and new.",
        },
        point: {
          type: 'string',
          description: 'For point dispatch only: one explicit bullet/numbered point copied verbatim from the original user task. Omit for a single-task proposal; when the setting is off this field is rejected.',
        },
        targetSessionId: {
          type: 'string',
          description: 'Target session for route or fork. Must come from ra_tree. A session with dispatchBlocked: true cannot be the target of route, but may still be the source of fork.',
        },
        atSeq: {
          type: 'number',
          description: 'For fork: the inclusive turn/end event seq from ra_brief boundaries.',
        },
        title: {
          type: 'string',
          description: 'Optional short title for a new or forked session.',
        },
        handoff: {
          type: 'string',
          description: 'For new only: optional concise handoff pack for the new session. Summarize the goal, relevant facts and decisions from briefs you read, files involved, and open questions or next steps. Never invent unread facts. When the project setting is off it is ignored.',
        },
        question: {
          type: 'string',
          description: 'For ask: the one question the user must answer.',
        },
        options: {
          type: 'array',
          items: { type: 'string' },
          description: 'For ask: optional short choices.',
        },
        reason: {
          type: 'string',
          description: 'One sentence explaining the choice, shown to the user.',
        },
      },
      required: ['action', 'reason'],
    },
    output: output({
      token: { type: 'string' },
      action: { type: 'string' },
      summary: { type: 'string' },
      confirmRequired: { type: 'boolean' },
    }),
    async execute(args, exec) {
      return clean(await service.raPropose(exec.agent, args ?? {}));
    },
  });
}
