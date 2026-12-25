/**
 * Regression for the startup race between a restored checkpoint cursor and
 * live settlements: a live event must not advance the cursor past backlog the
 * initial pass has not folded yet.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import './support/isolated-state.js';
import { DATA_PATH, apply } from '../index.js';

const payload = (label, seq, tokens) => ({
  type: 'assistant/message',
  seq,
  time: Date.now(),
  data: {
    turn: 1,
    step: seq,
    message: { role: 'assistant', content: [] },
    stream: [],
    usage: { inputTokens: tokens, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
  },
});

const header = (seq) => ({
  type: 'request/header',
  seq,
  time: Date.now(),
  data: { header: { config: { provider: 'prov-race', model: 'model-race' } }, reason: 'initial' },
});

function activate(sessions) {
  let live = null;
  let route = null;
  const ctx = {
    effect: (fn) => { fn(); },
    on: (name, fn) => {
      if (name === 'session/event') live = fn;
      return () => true;
    },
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
        if (!entry) throw new Error(`no session ${id}`);
        return { session: { cwd: '/work', isSeeded: false }, events: entry.events, inheritedEventCount: 0 };
      },
    },
  };
  apply(ctx);
  return {
    emit: (session, event) => live(session, event),
    get: async () => {
      const response = await route(new Request(`http://localhost${DATA_PATH}?days=371`));
      assert.equal(response.status, 200);
      return response.json();
    },
  };
}

const raceHeader = { id: 'race-session', cwd: '/work' };
const keepHeader = { id: 'keep-session', cwd: '/work' };
const raceSession = { id: 'race-session', header: { cwd: '/work' } };

test('a checkpoint cursor does not skip backlog when a live event arrives before backfill', async () => {
  const first = activate([
    { header: raceHeader, events: [header(1), payload('seed', 2, 100)] },
    { header: keepHeader, events: [header(1), payload('keep', 2, 10)] },
  ]);
  const before = await first.get();

  // Host restarts with a checkpoint cursor at seq 2, while the log has grown to
  // seq 4 and a live settlement at seq 5 arrives before the first stats request.
  const second = activate([
    {
      header: raceHeader,
      events: [header(1), payload('seed', 2, 100), payload('backlog-a', 3, 300), payload('backlog-b', 4, 400)],
    },
    { header: keepHeader, events: [header(1), payload('keep', 2, 10)] },
  ]);
  second.emit(raceSession, payload('live', 5, 500));

  const after = await second.get();
  assert.equal(after.today.calls - before.today.calls, 3, 'both backlog events and the live event are counted');
  assert.equal(after.today.inputTokens - before.today.inputTokens, 1200, 'no backlog is stranded behind the live cursor');
});
