/**
 * Host half of the Git actions plugin.
 *
 * Claims the owner-only `POST /api/git-actions` Fetch route and delegates to
 * `GitActionsHost`: read branch facts, generate one commit message or a
 * multi-batch plan with the current Session's model, then execute the
 * reviewed plan as local commits and (for upload mode) push the current
 * branch. No agent tool, prompt section, or Session event is registered.
 *
 * @module dsh-plugin-git-actions
 */

import { API_PATH, DEFAULT_TIMEOUTS, GitActionsHost, MAX_GENERATED_TOKENS, MAX_MESSAGE_LENGTH } from './lib/host.js';

/** Cordis plugin name; must differ from the package name only by convention. */
export const name = 'git-actions';

/** Host services required: owner-only Fetch channel, live models, and local directories. */
export const inject = ['connection', 'agents', 'llm', 'workingDirectory'];

/** Register the route and own its lifetime through Cordis effects. */
export function apply(ctx) {
  const host = new GitActionsHost(ctx);
  ctx.effect(() => () => host.dispose(), 'git-actions: abort in-flight work');
  const fetchRegistry = ctx.connection?.fetch;
  if (fetchRegistry === undefined || fetchRegistry === null) return;
  ctx.effect(
    () => fetchRegistry.register({
      path: API_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: host.createHandler(),
    }),
    `git-actions: POST ${API_PATH}`,
  );
}

export {
  API_PATH,
  DEFAULT_TIMEOUTS,
  GitActionsHost,
  MAX_GENERATED_TOKENS,
  MAX_MESSAGE_LENGTH,
};
