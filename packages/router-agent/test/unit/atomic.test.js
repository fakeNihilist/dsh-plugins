import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withFileLock } from '../../src/host/util/atomic.js';

test('withFileLock reclaims a stale lock and replaces its owner token', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-ra-lock-'));
  try {
    const lockDir = join(root, '.lock');
    await mkdir(lockDir);
    await writeFile(join(lockDir, 'owner.json'), JSON.stringify({ token: 'dead', pid: 1, at: Date.now() - 60_000 }));
    let owner;
    await withFileLock(root, async () => {
      owner = JSON.parse(await readFile(join(lockDir, 'owner.json'), 'utf8'));
    });
    assert.notEqual(owner.token, 'dead');
    assert.equal(typeof owner.token, 'string');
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
      await writeFile(join(lockDir, 'owner.json'), JSON.stringify({ token: 'other-owner', pid: 2, at: Date.now() }));
    });
    const remaining = JSON.parse(await readFile(join(lockDir, 'owner.json'), 'utf8'));
    assert.equal(remaining.token, 'other-owner');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
