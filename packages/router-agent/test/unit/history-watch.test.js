import assert from 'node:assert/strict';
import test from 'node:test';
import { autoDispatchNotice, createHistoryWatcher } from '../../src/client/history-watch.js';

const row = (id, extra = {}) => ({ id, mode: 'confirm', targetTitle: `T-${id}`, ...extra });

test('history watcher seeds the seen set on first project load without announcing old rows', () => {
  const watcher = createHistoryWatcher();
  const initial = watcher.observe('A', [row('h1', { mode: 'auto' }), row('h2')]);
  assert.deepEqual(initial, { switched: true, fresh: [] });

  const next = watcher.observe('A', [
    row('h1', { mode: 'auto' }),
    row('h2'),
    row('h3', { mode: 'auto', targetTitle: '用量统计口径' }),
    row('h4'),
  ]);
  assert.equal(next.switched, false);
  assert.deepEqual(next.fresh.map((item) => item.id), ['h3', 'h4']);
  assert.deepEqual(
    next.fresh.filter((item) => item.mode === 'auto').map(autoDispatchNotice),
    ['自动执行：用量统计口径 · 已发送'],
  );

  const repeat = watcher.observe('A', [row('h1'), row('h2'), row('h3'), row('h4')]);
  assert.deepEqual(repeat, { switched: false, fresh: [] });
});

test('switching projects re-seeds history so old auto rows are not reported as new', () => {
  const watcher = createHistoryWatcher();
  watcher.observe('A', [row('a1', { mode: 'auto' }), row('a2')]);

  // Entering B: B already has an auto-executed row from before this visit.
  const entered = watcher.observe('B', [row('b1', { mode: 'auto' })]);
  assert.deepEqual(entered, { switched: true, fresh: [] });

  // Only rows created after entering B raise a fresh auto notice.
  const live = watcher.observe('B', [
    row('b1', { mode: 'auto' }),
    row('b2', { mode: 'auto', targetTitle: null, targetSessionId: 'session-b2' }),
  ]);
  assert.equal(live.switched, false);
  assert.deepEqual(live.fresh.map(autoDispatchNotice), ['自动执行：session-b2 · 已发送']);

  // Switching back to A re-seeds from A's whole history instead of comparing
  // against what A looked like before the switch.
  const back = watcher.observe('A', [row('a1', { mode: 'auto' }), row('a2')]);
  assert.deepEqual(back, { switched: true, fresh: [] });
});

test('history watcher tolerates missing project or rows and skips id-less rows', () => {
  const watcher = createHistoryWatcher();
  assert.deepEqual(watcher.observe(null, [row('x', { mode: 'auto' })]), { switched: false, fresh: [] });
  assert.deepEqual(watcher.observe('A', undefined), { switched: true, fresh: [] });
  const live = watcher.observe('A', [{ mode: 'auto' }, row('a1', { mode: 'auto' })]);
  assert.deepEqual(live.fresh.map((item) => item.id), ['a1']);
  assert.equal(autoDispatchNotice(null), '自动执行：新会话 · 已发送');
});
