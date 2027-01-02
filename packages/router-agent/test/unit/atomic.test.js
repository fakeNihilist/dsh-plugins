import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  isProcessAlive,
  ownerProcessIsAlive,
  ownerRecordIsStale,
  refreshOwnerIfOwned,
  withFileLock,
} from '../../src/host/util/atomic.js';

/** Spawn a child that exits immediately so its PID is guaranteed dead. */
async function exitedPid() {
  const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore', windowsHide: true });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  return child.pid;
}

async function writeOwnerFile(root, owner) {
  const lockDir = join(root, '.lock');
  await mkdir(lockDir, { recursive: true });
  const ownerPath = join(lockDir, 'owner.json');
  await writeFile(ownerPath, JSON.stringify(owner), 'utf8');
  return { lockDir, ownerPath };
}

async function readOwnerFile(ownerPath) {
  return JSON.parse(await readFile(ownerPath, 'utf8'));
}

test('withFileLock reclaims a stale lock whose owner process exited', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-ra-lock-'));
  try {
    const lockDir = join(root, '.lock');
    const ownerPath = join(lockDir, 'owner.json');
    await writeOwnerFile(root, {
      token: 'dead',
      pid: await exitedPid(),
      hostname: hostname(),
      at: Date.now() - 60_000,
    });
    let owner;
    await withFileLock(
      root,
      async () => {
        owner = await readOwnerFile(ownerPath);
      },
      { staleMs: 1000, waitMs: 5000, retryMs: 10, heartbeatMs: 1000 },
    );
    assert.notEqual(owner.token, 'dead');
    assert.equal(typeof owner.token, 'string');
    assert.equal(owner.pid, process.pid);
    assert.equal(owner.hostname, hostname());
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('withFileLock keeps timeout reclaim for owners from another host or without a hostname', async () => {
  const cases = [
    { token: 'remote', pid: process.pid, hostname: 'some-other-host', at: Date.now() - 60_000 },
    // Older plugin versions wrote no hostname; liveness cannot be verified.
    { token: 'legacy', pid: process.pid, at: Date.now() - 60_000 },
  ];
  for (const staleOwner of cases) {
    const root = await mkdtemp(join(tmpdir(), 'dsh-ra-lock-'));
    try {
      const { ownerPath } = await writeOwnerFile(root, staleOwner);
      let owner;
      await withFileLock(
        root,
        async () => {
          owner = await readOwnerFile(ownerPath);
        },
        { staleMs: 1000, waitMs: 5000, retryMs: 10, heartbeatMs: 1000 },
      );
      assert.notEqual(owner.token, staleOwner.token);
      assert.equal(owner.pid, process.pid);
      assert.equal(owner.hostname, hostname());
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test('withFileLock does not reclaim an expired lease whose same-host owner is still alive', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-ra-lock-'));
  try {
    const staleOwner = {
      token: 'paused-owner',
      pid: process.pid,
      hostname: hostname(),
      at: Date.now() - 60_000,
    };
    const { ownerPath } = await writeOwnerFile(root, staleOwner);
    let ran = false;
    await assert.rejects(
      () =>
        withFileLock(
          root,
          async () => {
            ran = true;
          },
          { staleMs: 20, waitMs: 150, retryMs: 10, heartbeatMs: 1000 },
        ),
      /Timed out waiting for the project sidecar lock/,
    );
    assert.equal(ran, false, 'a live owner keeps its lock');
    const remaining = await readOwnerFile(ownerPath);
    assert.equal(remaining.token, 'paused-owner');
    assert.equal(remaining.at, staleOwner.at);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('owner liveness helpers distinguish live, dead, and unverifiable records', async () => {
  const deadPid = await exitedPid();
  const now = 1_000_000;
  assert.equal(isProcessAlive(process.pid), true);
  assert.equal(isProcessAlive(deadPid), false);
  assert.equal(isProcessAlive(0), false);
  assert.equal(isProcessAlive('not-a-pid'), false);

  assert.equal(ownerProcessIsAlive({ pid: process.pid, hostname: 'local' }, { hostname: 'local' }), true);
  assert.equal(ownerProcessIsAlive({ pid: process.pid, hostname: 'other' }, { hostname: 'local' }), false);
  assert.equal(ownerProcessIsAlive({ pid: process.pid }, { hostname: 'local' }), false);

  const live = { pid: process.pid, hostname: 'local', at: now - 20_000 };
  const dead = { pid: deadPid, hostname: 'local', at: now - 20_000 };
  const remote = { pid: process.pid, hostname: 'other', at: now - 20_000 };
  const options = { now, staleMs: 10_000, hostname: 'local' };
  assert.equal(ownerRecordIsStale(live, options), false, 'live same-host owner is only paused');
  assert.equal(ownerRecordIsStale(dead, options), true, 'dead owner is reclaimable');
  assert.equal(ownerRecordIsStale(remote, options), true, 'remote owner keeps timeout reclaim');
  assert.equal(ownerRecordIsStale({ ...dead, at: now - 100 }, options), false, 'fresh lease is never stale');
  assert.equal(ownerRecordIsStale(null, options), true);
});

test('refreshOwnerIfOwned never overwrites another owner and renews our own lease', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-ra-lock-'));
  try {
    const other = { token: 'other', pid: 123, hostname: hostname(), at: 111 };
    const { ownerPath } = await writeOwnerFile(root, other);
    assert.equal(await refreshOwnerIfOwned(ownerPath, 'mine'), false);
    assert.deepEqual(await readOwnerFile(ownerPath), other);

    await writeFile(ownerPath, JSON.stringify({ token: 'mine', pid: process.pid, hostname: hostname(), at: 1 }));
    const before = Date.now();
    assert.equal(await refreshOwnerIfOwned(ownerPath, 'mine'), true);
    const renewed = await readOwnerFile(ownerPath);
    assert.equal(renewed.token, 'mine');
    assert.equal(renewed.pid, process.pid);
    assert.equal(renewed.hostname, hostname());
    assert.ok(renewed.at >= before);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('withFileLock heartbeat stops after another owner takes over and release leaves that lock alone', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-ra-lock-'));
  try {
    const lockDir = join(root, '.lock');
    const ownerPath = join(lockDir, 'owner.json');
    let otherAt;
    await withFileLock(
      root,
      async () => {
        otherAt = Date.now();
        await writeFile(
          ownerPath,
          JSON.stringify({ token: 'other-owner', pid: 999999, hostname: hostname(), at: otherAt }),
          'utf8',
        );
        await new Promise((resolve) => setTimeout(resolve, 180));
        const during = await readOwnerFile(ownerPath);
        assert.equal(during.token, 'other-owner', 'heartbeat must not take the lock back');
        assert.equal(during.at, otherAt);
      },
      { staleMs: 2000, heartbeatMs: 60, waitMs: 1000, retryMs: 10 },
    );
    const after = await readOwnerFile(ownerPath);
    assert.equal(after.token, 'other-owner', 'release only deletes its own lock');
    assert.equal(after.at, otherAt);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('withFileLock never removes a lock whose owner token changed underneath it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-ra-lock-'));
  try {
    const lockDir = join(root, '.lock');
    await withFileLock(root, async () => {
      // Simulate a reclaimed lock belonging to another process while this
      // critical section was paused.
      await writeFile(
        join(lockDir, 'owner.json'),
        JSON.stringify({ token: 'other-owner', pid: 2, hostname: hostname(), at: Date.now() }),
      );
    });
    const remaining = JSON.parse(await readFile(join(lockDir, 'owner.json'), 'utf8'));
    assert.equal(remaining.token, 'other-owner');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
