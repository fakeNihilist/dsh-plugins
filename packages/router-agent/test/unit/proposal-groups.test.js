import assert from 'node:assert/strict';
import test from 'node:test';
import {
  groupPendingProposals,
  mergePointTasks,
  proposalMergeKey,
} from '../../src/shared/proposal-groups.js';

const base = {
  project: 'D:/project',
  action: 'route',
  splitPoint: true,
  sourceTask: '- 点一\n- 点二\n- 点三',
  targetSessionId: 'session-a',
  composer: { mode: 'standard', permissions: 'workspace-write', auto: false },
  attachments: [],
  status: 'pending',
};

test('mergePointTasks keeps continuation lines under their bullet', () => {
  assert.equal(
    mergePointTasks(['第一点', '第二点：\n#1 甲\n#2 乙']),
    '- 第一点\n- 第二点：\n  #1 甲\n  #2 乙',
  );
});

test('groupPendingProposals merges only same-task same-target split route points', () => {
  const first = { ...base, token: 'one', task: '点一', createdAt: 1 };
  const second = { ...base, token: 'two', task: '点二', createdAt: 2 };
  const otherTarget = { ...base, token: 'three', task: '点三', targetSessionId: 'session-b', createdAt: 3 };
  const otherTask = { ...base, token: 'four', task: '点四', sourceTask: '- 点四\n- 点五', createdAt: 4 };
  const fork = { ...base, token: 'five', action: 'fork', task: '点三', createdAt: 5 };
  const ask = { token: 'six', action: 'ask', task: '问题？', sourceTask: '点一', createdAt: 6 };
  const groups = groupPendingProposals([first, second, otherTarget, otherTask, fork, ask]);
  assert.deepEqual(groups.map((group) => group.tokens), [
    ['one', 'two'],
    ['three'],
    ['four'],
    ['five'],
    ['six'],
  ]);
  assert.equal(groups[0].merged, true);
  assert.equal(groups[0].task, '- 点一\n- 点二');
  assert.equal(groups[1].merged, false);
  assert.equal(groups[1].task, '点三');

  assert.equal(proposalMergeKey(first), proposalMergeKey(second));
  assert.notEqual(proposalMergeKey(first), proposalMergeKey(otherTarget));
  assert.notEqual(proposalMergeKey(first), proposalMergeKey(otherTask));
  assert.notEqual(proposalMergeKey(first), proposalMergeKey(fork));
  assert.equal(proposalMergeKey(ask), null);
});

test('groupPendingProposals separates differing settings or attachments', () => {
  const first = { ...base, token: 'one', task: '点一', attachments: [{ id: 'upload-1' }] };
  const otherComposer = {
    ...base,
    token: 'two',
    task: '点二',
    composer: { ...base.composer, permissions: 'read-only' },
  };
  const otherFiles = { ...base, token: 'three', task: '点三', attachments: [{ id: 'upload-2' }] };
  const groups = groupPendingProposals([first, otherComposer, otherFiles]);
  assert.equal(groups.length, 3);
});
