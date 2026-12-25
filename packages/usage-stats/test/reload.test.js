/**
 * Re-activating the plugin in one Host process (HMR / disable-enable) must run
 * a fresh corpus pass instead of inheriting the previous activation's `seeded`
 * flag and silently ignoring sessions added while disabled.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import './support/isolated-state.js';
import { DATA_PATH, apply } from '../index.js';

const header = (id) => ({ id, cwd: '/work' });
const settlement = (seq, tokens) => ({
  type: 'assistant/message',
  seq,
  time: Date.now(),
  data: {
    turn: 1,
    step: 1,
    message: { role: 'assistant', content: [] },
    stream: [],
    usage: { inputTokens: tokens, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
  },
});

function activate(sessions) {
  let route = null;
  const ctx = {
    effect: (fn) => { fn(); },
    on: () => () => true,
    connection: {
      fetch: {
        register: (entry) => {
          route = entry.fetch;
          return () => true;
        },
      },
    },
    sessionQuery: {
      listSessions: async () => sessions.map((entry) => ({ header: entry.header })),
      readSession: async (id) => {
        const entry = sessions.find((candidate) => candidate.header.id === id);
        if (!entry) throw new Error(`missing ${id}`);
        return { session: { cwd: '/work', isSeeded: false }, events: entry.events, inheritedEventCount: 0 };
      },
    },
  };
  apply(ctx);
  return async () => {
    const response = await route(new Request(`http://localhost${DATA_PATH}?days=371`));
    assert.equal(response.status, 200);
    return response.json();
  };
}

test('re-activation rescans sessions added while the plugin was inactive', async () => {
  const first = activate([{ header: header('a'), events: [settlement(1, 100)] }]);
  const before = await first();
  assert.equal(before.today.inputTokens, 100);

  const second = activate([
    { header: header('a'), events: [settlement(1, 100)] },
    { header: header('b'), events: [settlement(1, 250)] },
  ]);
  const after = await second();
  assert.equal(after.today.calls, 2, 'the new session is folded after re-activation');
  assert.equal(after.today.inputTokens, 350);
});
