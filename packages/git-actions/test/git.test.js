import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  collectRepositoryContext,
  currentBranch,
  pushCurrentBranch,
  readChangeFingerprints,
  readRepositoryStatus,
  readStatus,
  readUntrackedPreviews,
  stageAllAndCommit,
  stageFilesAndCommit,
} from '../lib/git.js';
import { GitActionsError } from '../lib/errors.js';

function git(cwd, args, options = {}) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    input: options.input,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GCM_INTERACTIVE: 'never',
      LC_ALL: 'C',
      LANG: 'C',
    },
    windowsHide: true,
  });
  if (result.status !== 0 && options.allowFailure !== true) {
    assert.fail(`git ${args.join(' ')} failed (${result.status}): ${result.stderr || result.stdout}`);
  }
  return result;
}

async function makeTempRepo(t, options = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-git-actions-'));
  t.after(async () => {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const repo = path.join(root, 'repo');
  await mkdir(repo, { recursive: true });
  git(repo, ['init', '-q', '-b', 'main']);
  git(repo, ['config', 'user.name', 'Plugin Test']);
  git(repo, ['config', 'user.email', 'plugin-test@example.invalid']);
  git(repo, ['config', 'commit.gpgsign', 'false']);
  git(repo, ['config', 'core.autocrlf', 'false']);
  git(repo, ['config', 'core.safecrlf', 'false']);
  if (options.initialCommit !== false) {
    await writeFile(path.join(repo, 'alpha.txt'), 'alpha\n');
    await writeFile(path.join(repo, 'beta.txt'), 'beta\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-q', '-m', 'chore: initial commit']);
  }
  let remote = null;
  if (options.remote === true) {
    remote = path.join(root, 'remote.git');
    git(root, ['init', '--bare', '-q', remote]);
    git(repo, ['remote', 'add', 'origin', remote]);
  }
  return { root, repo, remote };
}

function assertCode(code) {
  return (error) => {
    assert.ok(error instanceof GitActionsError, `expected GitActionsError, got ${error}`);
    assert.equal(error.code, code);
    return true;
  };
}

test('readStatus parses modified, deleted, staged, and untracked paths', async (t) => {
  const { repo } = await makeTempRepo(t);
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha changed\n');
  await rm(path.join(repo, 'beta.txt'));
  await writeFile(path.join(repo, 'staged.txt'), 'staged\n');
  git(repo, ['add', 'staged.txt']);
  await writeFile(path.join(repo, 'untracked.txt'), 'untracked\n');

  const entries = await readStatus(repo);
  const byPath = Object.fromEntries(entries.map((entry) => [entry.path, `${entry.index}${entry.worktree}`]));
  assert.equal(byPath['alpha.txt'], ' M');
  assert.equal(byPath['beta.txt'], ' D');
  assert.equal(byPath['staged.txt'], 'A ');
  assert.equal(byPath['untracked.txt'], '??');
  assert.equal(entries.find((entry) => entry.path === 'untracked.txt').untracked, true);
  assert.equal((await readStatus(repo)).length, 4);
});

test('collectRepositoryContext returns branch, history, tracked diff, and untracked previews', async (t) => {
  const { repo } = await makeTempRepo(t);
  git(repo, ['commit', '-q', '--allow-empty', '-m', 'feat: previous feature']);
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha changed\n');
  await writeFile(path.join(repo, 'new-file.txt'), 'hello from untracked\n');
  const entries = await readStatus(repo);
  const context = await collectRepositoryContext(repo, entries);

  assert.equal(context.branch, 'main');
  assert.equal(context.recentCommits[0], 'feat: previous feature');
  assert.match(context.diff, /-alpha\b/u);
  assert.match(context.diff, /\+alpha changed/u);
  assert.match(context.diffStat, /alpha\.txt/u);
  assert.equal(context.diffTruncated, false);
  assert.deepEqual(context.untrackedPreviews, [
    { path: 'new-file.txt', content: 'hello from untracked\n', truncated: false },
  ]);
});

test('readUntrackedPreviews skips binary, oversized, and symlinked files and caps output', async (t) => {
  const { root, repo } = await makeTempRepo(t);
  await writeFile(path.join(repo, 'binary.bin'), Buffer.from([0, 1, 2, 3]));
  await writeFile(path.join(repo, 'large.txt'), 'x'.repeat(300 * 1024));
  await writeFile(path.join(repo, 'text.txt'), 'line one\r\nline two\r\n');
  const outside = path.join(root, 'outside.txt');
  await writeFile(outside, 'outside secret');
  let linked = false;
  try {
    const { symlink } = await import('node:fs/promises');
    await symlink(outside, path.join(repo, 'link.txt'));
    linked = true;
  } catch {
    // Creating symlinks can require privileges on Windows; the test still covers
    // binary/large skipping and text preview normalization when that happens.
  }
  const entries = [
    { index: '?', worktree: '?', path: 'binary.bin', untracked: true },
    { index: '?', worktree: '?', path: 'large.txt', untracked: true },
    { index: '?', worktree: '?', path: 'text.txt', untracked: true },
    ...(linked ? [{ index: '?', worktree: '?', path: 'link.txt', untracked: true }] : []),
    { index: '?', worktree: '?', path: '../outside.txt', untracked: true },
  ];
  const previews = await readUntrackedPreviews(repo, entries);
  assert.equal(previews.length, 1);
  assert.equal(previews[0].path, 'text.txt');
  assert.equal(previews[0].content, 'line one\nline two\n');
});

test('stageAllAndCommit stages every change, commits the exact multi-line message, and leaves a clean tree', async (t) => {
  const { repo } = await makeTempRepo(t);
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha v2\n');
  await rm(path.join(repo, 'beta.txt'));
  await writeFile(path.join(repo, 'untracked.txt'), 'new file\n');
  const message = 'feat: 更新示例工程\n\n- 调整 alpha 内容\n- 删除 beta 并加入新文件\n#keep-this-line';
  const result = await stageAllAndCommit(repo, message);

  assert.match(result.hash, /^[0-9a-f]{4,}$/u);
  assert.equal(result.branch, 'main');
  assert.equal(git(repo, ['log', '-1', '--format=%B']).stdout.trim(), message);
  assert.equal(git(repo, ['status', '--porcelain']).stdout.trim(), '');
  assert.equal(await readFile(path.join(repo, 'untracked.txt'), 'utf8'), 'new file\n');
  assert.equal(git(repo, ['ls-tree', '-r', '--name-only', 'HEAD']).stdout.includes('untracked.txt'), true);
});

test('stageAllAndCommit refuses a clean repository with no_changes', async (t) => {
  const { repo } = await makeTempRepo(t);
  await assert.rejects(() => stageAllAndCommit(repo, 'feat: nothing'), assertCode('no_changes'));
});

test('pushCurrentBranch publishes a branch without upstream, then reports new commits and up-to-date pushes', async (t) => {
  const { repo, remote } = await makeTempRepo(t, { remote: true });
  const first = await pushCurrentBranch(repo);
  assert.equal(first.pushed, true);
  assert.equal(first.newUpstream, true);
  assert.equal(first.remote, 'origin');
  assert.equal(first.branch, 'main');
  assert.equal(first.upstream, 'origin/main');
  assert.equal(first.commits, 1);
  assert.equal(git(repo, ['rev-parse', '--abbrev-ref', '@{upstream}']).stdout.trim(), 'origin/main');
  assert.equal(git(remote, ['rev-parse', 'refs/heads/main']).stdout.trim(), git(repo, ['rev-parse', 'HEAD']).stdout.trim());

  await writeFile(path.join(repo, 'alpha.txt'), 'alpha v2\n');
  await stageAllAndCommit(repo, 'feat: 第二次改动');
  const second = await pushCurrentBranch(repo);
  assert.equal(second.pushed, true);
  assert.equal(second.newUpstream, false);
  assert.equal(second.commits, 1);
  assert.equal(second.upstream, 'origin/main');
  assert.equal(git(remote, ['rev-parse', 'refs/heads/main']).stdout.trim(), git(repo, ['rev-parse', 'HEAD']).stdout.trim());

  const third = await pushCurrentBranch(repo);
  assert.equal(third.pushed, false);
  assert.equal(third.commits, 0);
  assert.equal(third.newUpstream, false);
});

test('pushCurrentBranch reports missing remotes, detached HEAD, and missing commits without forcing', async (t) => {
  const noRemote = await makeTempRepo(t);
  await assert.rejects(() => pushCurrentBranch(noRemote.repo), assertCode('no_remote'));

  const detached = await makeTempRepo(t, { remote: true });
  git(detached.repo, ['checkout', '-q', '--detach']);
  await assert.rejects(() => pushCurrentBranch(detached.repo), assertCode('detached_head'));

  const unborn = await makeTempRepo(t, { remote: true, initialCommit: false });
  await assert.rejects(() => pushCurrentBranch(unborn.repo), assertCode('no_commits'));
});

test('pushCurrentBranch refuses to guess between multiple remotes without an upstream', async (t) => {
  const { repo, root } = await makeTempRepo(t);
  for (const name of ['upstream-a', 'upstream-b']) {
    const bare = path.join(root, `${name}.git`);
    git(root, ['init', '--bare', '-q', bare]);
    git(repo, ['remote', 'add', name, bare]);
  }
  await assert.rejects(() => pushCurrentBranch(repo), assertCode('no_upstream'));
});

test('pushCurrentBranch surfaces a non-fast-forward rejection without overwriting the remote', async (t) => {
  const { root, repo, remote } = await makeTempRepo(t, { remote: true });
  await pushCurrentBranch(repo);
  const other = path.join(root, 'other');
  git(root, ['clone', '-q', '--branch', 'main', remote, other]);
  git(other, ['config', 'user.name', 'Other User']);
  git(other, ['config', 'user.email', 'other@example.invalid']);
  await writeFile(path.join(other, 'alpha.txt'), 'from other clone\n');
  git(other, ['add', '-A']);
  git(other, ['commit', '-q', '-m', 'chore: remote change']);
  git(other, ['push', '-q']);
  const remoteBefore = git(remote, ['rev-parse', 'refs/heads/main']).stdout.trim();

  await writeFile(path.join(repo, 'alpha.txt'), 'from local clone\n');
  await stageAllAndCommit(repo, 'feat: local divergent change');
  await assert.rejects(
    () => pushCurrentBranch(repo),
    (error) => {
      assert.ok(error instanceof GitActionsError);
      assert.equal(error.code, 'push_failed');
      assert.ok(error.message.length > 0);
      return true;
    },
  );
  assert.equal(git(remote, ['rev-parse', 'refs/heads/main']).stdout.trim(), remoteBefore);
});

test('currentBranch returns null for detached HEAD and the branch name otherwise', async (t) => {
  const { repo } = await makeTempRepo(t);
  assert.equal(await currentBranch(repo), 'main');
  git(repo, ['checkout', '-q', '--detach']);
  assert.equal(await currentBranch(repo), null);
});

test('readRepositoryStatus reports branch, head, changed count, upstream, and ahead count', async (t) => {
  const { repo } = await makeTempRepo(t, { remote: true });
  let status = await readRepositoryStatus(repo);
  assert.equal(status.branch, 'main');
  assert.equal(status.fileCount, 0);
  assert.match(status.head, /^[0-9a-f]{4,}$/u);
  assert.equal(status.upstream, null);
  assert.equal(status.ahead, null);

  await writeFile(path.join(repo, 'alpha.txt'), 'alpha v2\n');
  await writeFile(path.join(repo, 'new.txt'), 'new\n');
  status = await readRepositoryStatus(repo);
  assert.equal(status.fileCount, 2);

  await stageFilesAndCommit(repo, ['alpha.txt', 'new.txt'], 'feat: add new file', { untrackedFiles: ['new.txt'] });
  await pushCurrentBranch(repo);
  status = await readRepositoryStatus(repo);
  assert.equal(status.fileCount, 0);
  assert.equal(status.upstream, 'origin/main');
  assert.equal(status.ahead, 0);

  await writeFile(path.join(repo, 'alpha.txt'), 'alpha v3\n');
  await stageFilesAndCommit(repo, ['alpha.txt'], 'fix: update alpha again');
  status = await readRepositoryStatus(repo);
  assert.equal(status.fileCount, 0);
  assert.equal(status.upstream, 'origin/main');
  assert.equal(status.ahead, 1);

  git(repo, ['checkout', '-q', '--detach']);
  status = await readRepositoryStatus(repo);
  assert.equal(status.branch, null);
  assert.equal(status.upstream, null);
});

test('stageFilesAndCommit commits only the listed literal paths and handles spaces, Unicode, and pathspec metacharacters', async (t) => {
  const { repo } = await makeTempRepo(t);
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha staged\n');
  await writeFile(path.join(repo, 'beta.txt'), 'beta stays dirty\n');
  const tricky = 'notes [demo] 空格.txt';
  await writeFile(path.join(repo, 'new.txt'), 'new staged\n');
  await writeFile(path.join(repo, tricky), 'tricky\n');
  const status = await readStatus(repo);
  const paths = status.map((entry) => entry.path);
  assert.ok(paths.includes(tricky));

  const committed = await stageFilesAndCommit(repo, ['alpha.txt', 'new.txt', tricky], 'feat: add selected files', {
    untrackedFiles: ['new.txt', tricky],
  });
  assert.match(committed.hash, /^[0-9a-f]{4,}$/u);
  assert.equal(committed.branch, 'main');
  assert.equal(git(repo, ['log', '-1', '--format=%s']).stdout.trim(), 'feat: add selected files');

  const remaining = (await readStatus(repo)).map((entry) => entry.path);
  assert.deepEqual(remaining, ['beta.txt']);
  assert.equal(git(repo, ['-c', 'core.quotepath=false', 'show', '--name-only', '--format=', 'HEAD']).stdout.replace(/\r\n/gu, '\n').trim().split('\n').sort().join(','),
    ['alpha.txt', tricky, 'new.txt'].sort().join(','));
});

test('stageFilesAndCommit never includes or unstages content pre-staged for another path', async (t) => {
  const { repo } = await makeTempRepo(t);
  const initial = git(repo, ['rev-parse', 'HEAD']).stdout.trim();
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha for this batch\n');
  await writeFile(path.join(repo, 'beta.txt'), 'beta was staged by the user\n');
  git(repo, ['add', 'beta.txt']);
  await writeFile(path.join(repo, 'new.txt'), 'new file for this batch\n');

  const committed = await stageFilesAndCommit(repo, ['alpha.txt', 'new.txt'], 'feat: commit only alpha and new', {
    untrackedFiles: ['new.txt'],
  });
  assert.match(committed.hash, /^[0-9a-f]{4,}$/u);
  const committedFiles = git(repo, ['show', '--name-only', '--format=', 'HEAD']).stdout.replace(/\r\n/gu, '\n').trim().split('\n').sort();
  assert.deepEqual(committedFiles, ['alpha.txt', 'new.txt']);
  assert.notEqual(git(repo, ['rev-parse', 'HEAD']).stdout.trim(), initial);
  assert.equal(git(repo, ['diff', '--cached', '--name-only']).stdout.trim(), 'beta.txt', 'the unrelated staged change stays staged');
  assert.equal((await readStatus(repo)).map((entry) => `${entry.index}${entry.worktree} ${entry.path}`).join('\n'), 'M  beta.txt');
});

test('stageFilesAndCommit removes intent-to-add entries for new files when the commit fails', async (t) => {
  const { repo } = await makeTempRepo(t);
  const initial = git(repo, ['rev-parse', 'HEAD']).stdout.trim();
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha blocked\n');
  await writeFile(path.join(repo, 'beta.txt'), 'beta staged before failure\n');
  git(repo, ['add', 'beta.txt']);
  await writeFile(path.join(repo, 'fail.txt'), 'new file rejected by hook\n');
  const hook = path.join(repo, '.git', 'hooks', 'pre-commit');
  await writeFile(hook, [
    '#!/bin/sh',
    'if git diff --cached --name-only | grep -qx "fail.txt"; then',
    '  echo "hook refused fail.txt" >&2',
    '  exit 1',
    'fi',
    'exit 0',
    '',
  ].join('\n'), 'utf8');
  await chmod(hook, 0o755);

  await assert.rejects(
    () => stageFilesAndCommit(repo, ['alpha.txt', 'fail.txt'], 'feat: will be refused', { untrackedFiles: ['fail.txt'] }),
    (error) => error.code === 'commit_failed',
  );
  assert.equal(git(repo, ['rev-parse', 'HEAD']).stdout.trim(), initial);
  const lines = (await readStatus(repo)).map((entry) => `${entry.index}${entry.worktree} ${entry.path}`).sort();
  assert.deepEqual(lines, [' M alpha.txt', '?? fail.txt', 'M  beta.txt'], 'batch work is untouched and fail.txt is plain untracked again');
});

test('pushCurrentBranch pushes only the current branch even when remote push configuration would push others', async (t) => {
  const { repo, remote } = await makeTempRepo(t, { remote: true });
  await pushCurrentBranch(repo);
  git(repo, ['checkout', '-q', '-b', 'other']);
  await writeFile(path.join(repo, 'other.txt'), 'unrelated branch\n');
  git(repo, ['add', 'other.txt']);
  git(repo, ['commit', '-q', '-m', 'feat: unrelated branch']);
  git(repo, ['checkout', '-q', 'main']);
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha on main only\n');
  git(repo, ['add', 'alpha.txt']);
  git(repo, ['commit', '-q', '-m', 'feat: main update']);
  git(repo, ['config', 'remote.origin.push', 'refs/heads/*:refs/heads/*']);

  const result = await pushCurrentBranch(repo);
  assert.equal(result.pushed, true);
  assert.equal(result.remote, 'origin');
  assert.equal(result.branch, 'main');
  assert.equal(git(remote, ['branch', '--list', 'other']).stdout.trim(), '', 'unrelated local branch was not uploaded');
  assert.equal(git(remote, ['rev-parse', 'refs/heads/main']).stdout.trim(), git(repo, ['rev-parse', 'HEAD']).stdout.trim());
});

test('pushCurrentBranch ignores push.followTags and never publishes tags', async (t) => {
  const { repo, remote } = await makeTempRepo(t, { remote: true });
  git(repo, ['tag', 'v-local-only']);
  git(repo, ['config', 'push.followTags', 'true']);
  const result = await pushCurrentBranch(repo);
  assert.equal(result.pushed, true);
  assert.equal(git(remote, ['tag', '--list', 'v-local-only']).stdout.trim(), '');
  assert.equal(git(remote, ['rev-parse', 'refs/heads/main']).stdout.trim(), git(repo, ['rev-parse', 'HEAD']).stdout.trim());
});

test('pushCurrentBranch trusts porcelain output when the remote already has HEAD but the tracking ref is stale', async (t) => {
  const { repo } = await makeTempRepo(t, { remote: true });
  await pushCurrentBranch(repo);
  const initial = git(repo, ['rev-parse', 'HEAD']).stdout.trim();
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha v2\n');
  await stageAllAndCommit(repo, 'feat: second commit');
  const first = await pushCurrentBranch(repo);
  assert.equal(first.pushed, true);

  // Simulate a stale local remote-tracking ref while the remote already has HEAD.
  git(repo, ['update-ref', 'refs/remotes/origin/main', initial]);
  const status = await readRepositoryStatus(repo);
  assert.equal(status.ahead, 1, 'the local tracking ref still claims one unpushed commit');
  const second = await pushCurrentBranch(repo);
  assert.equal(second.pushed, false, 'porcelain up-to-date output decides the result');
  assert.equal(second.commits, 0);
  assert.equal(second.newUpstream, false);
});

test('readChangeFingerprints handles a file literally named __proto__', async (t) => {
  const { repo } = await makeTempRepo(t);
  await writeFile(path.join(repo, '__proto__'), 'prototype-looking filename\n');
  const entries = await readStatus(repo);
  const { fingerprints } = await readChangeFingerprints(repo, entries);
  assert.equal(Object.getPrototypeOf(fingerprints), null);
  assert.match(fingerprints['__proto__'], /^untracked:file:[-x]:[0-9a-f]{64}$/u);
});

test('readChangeFingerprints treats dotdot-prefixed repository filenames as normal paths', async (t) => {
  const { repo } = await makeTempRepo(t);
  await writeFile(path.join(repo, '..notes.txt'), 'not parent traversal\n');
  const entries = await readStatus(repo);
  const { fingerprints, stagedOnlyPaths } = await readChangeFingerprints(repo, entries);
  assert.deepEqual(Object.keys(fingerprints), ['..notes.txt']);
  assert.match(fingerprints['..notes.txt'], /^untracked:file:[-x]:[0-9a-f]{64}$/u);
  assert.deepEqual(stagedOnlyPaths, []);
});
