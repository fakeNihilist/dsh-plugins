import assert from 'node:assert/strict';
import test from 'node:test';
import { collectWorkspaceGroups } from '../../src/client/workspaces.js';

test('collectWorkspaceGroups passes through new Host groups without legacy reads', async () => {
  const groups = [{ project: 'P', name: 'p', tracked: 1, total: 2, sessions: [{ sessionId: 'a' }] }];
  let reads = 0;
  const result = await collectWorkspaceGroups(
    { ok: true, groups },
    [{ project: 'P', name: 'p' }, { project: 'Q', name: 'q' }],
    'P',
    async () => {
      reads += 1;
      return { ok: true, items: [] };
    },
  );
  assert.deepEqual(result, groups);
  assert.equal(reads, 0);
});

test('collectWorkspaceGroups expands a legacy single-project items response across workspaces', async () => {
  const first = {
    ok: true,
    items: [
      { sessionId: 'a', title: 'A', tracked: true },
      { sessionId: 'b', title: 'B', tracked: false, reason: 'older' },
    ],
  };
  const projects = [
    { project: 'P', name: 'p', lastActiveAt: 10 },
    { project: 'Q', name: 'q', lastActiveAt: 20 },
    { project: 'R', name: 'r', lastActiveAt: 0 },
  ];
  const reads = [];
  const groups = await collectWorkspaceGroups(first, projects, 'P', async (project) => {
    reads.push(project);
    if (project === 'Q') {
      return { ok: true, items: [{ sessionId: 'c', title: 'C', tracked: false, reason: 'stopped' }] };
    }
    return { ok: true, items: [] };
  });
  assert.deepEqual(reads, ['Q', 'R'], 'the selected project reuses the first response; empty workspaces are skipped');
  assert.deepEqual(groups, [
    {
      project: 'P',
      name: 'p',
      tracked: 1,
      total: 2,
      lastActiveAt: 10,
      sessions: first.items,
    },
    {
      project: 'Q',
      name: 'q',
      tracked: 0,
      total: 1,
      lastActiveAt: 20,
      sessions: [{ sessionId: 'c', title: 'C', tracked: false, reason: 'stopped' }],
    },
  ]);
});

test('collectWorkspaceGroups returns no groups for malformed responses', async () => {
  assert.deepEqual(await collectWorkspaceGroups(null, [{ project: 'P' }], 'P', async () => ({ items: [] })), []);
  assert.deepEqual(await collectWorkspaceGroups({ ok: true }, [], 'P', async () => ({ items: [] })), []);
});
