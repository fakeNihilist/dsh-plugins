import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectStore } from '../../src/host/project-store.js';

async function withStore(work) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-ra-store-'));
  try {
    const store = new ProjectStore(dir);
    await store.ensure();
    await work(store, dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('ensure creates the sidecar, gitignore and default settings', async () => {
  await withStore(async (store, dir) => {
    const state = await store.read();
    assert.equal(state.settings.layout, 'vertical');
    assert.equal(state.settings.composer.permissions, 'workspace-write');
    assert.equal(state.settings.autoAsk, 'keep');
    assert.equal(state.settings.trackingDays, 7);
    assert.equal(state.settings.showTurns, false);
    assert.equal(state.settings.autoBlockDispatchOnCompaction, true);
    assert.equal(state.settings.compactionBlockCount, 3);
    assert.equal(state.settings.compactionBlockPercent, 40);
    assert.deepEqual(state.dispatchBlocked, {});
    assert.deepEqual(state.positions, {});
    assert.equal(state.settings.routerPrompt, '');
    assert.equal(state.settings.raSystemPrompt, '');
    assert.equal(state.onboarding.status, 'awaiting');
    assert.match(await readFile(join(dir, '.dsh_RA', '.gitignore'), 'utf8'), /^\*/);
  });
});

test('stop/restore and explicit pinning survive a reload', async () => {
  await withStore(async (store) => {
    await store.stopSession('s1', { reason: 'manual', parentSessionId: 'p' });
    let state = await store.read();
    assert.equal(state.stopped.s1.reason, 'manual');
    await store.restoreSession('s1');
    await store.update((next) => {
      next.pinned = { s1: true };
    });
    state = await store.read();
    assert.equal(state.stopped.s1, undefined);
    assert.equal(state.pinned.s1, true);
    const reloaded = new ProjectStore(store.project);
    assert.equal((await reloaded.read()).pinned.s1, true);
  });
});

test('older auto-stop settings and stops migrate to handoff blocking while staying indexed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-ra-store-'));
  try {
    await mkdir(join(dir, '.dsh_RA'), { recursive: true });
    await writeFile(
      join(dir, '.dsh_RA', 'state.json'),
      JSON.stringify({
        version: 1,
        settings: {
          autoStopIndexOnCompaction: false,
          compactionStopCount: 5,
          compactionStopPercent: 55,
        },
        stopped: {
          auto: { at: '2026-12-23T03:00:00.000Z', reason: 'compaction', compactions: 3, percent: 41 },
          manual: { at: '2026-12-23T03:01:00.000Z', reason: 'manual' },
        },
        autoStopOverrides: { old: '2026-01-01T00:00:00.000Z' },
        positions: { p: { x: 12.5, y: -4 }, bad: { x: 'nope', y: 3 } },
      }),
      'utf8',
    );
    const store = new ProjectStore(dir);
    let state = await store.read();
    assert.equal(state.settings.autoBlockDispatchOnCompaction, false);
    assert.equal(state.settings.compactionBlockCount, 5);
    assert.equal(state.settings.compactionBlockPercent, 55);
    assert.equal(state.settings.autoStopIndexOnCompaction, undefined);
    assert.equal(state.settings.compactionStopCount, undefined);
    assert.equal(state.autoStopOverrides, undefined);
    assert.equal(state.stopped.auto, undefined, 'an old automatic stop becomes indexed again');
    assert.equal(state.stopped.manual.reason, 'manual');
    assert.deepEqual(state.dispatchBlocked.auto, {
      at: '2026-12-23T03:00:00.000Z',
      reason: 'compaction',
      compactions: 3,
      percent: 41,
    });
    assert.deepEqual(state.positions, { p: { x: 12.5, y: -4 } });

    await store.clearDispatchBlocks();
    state = await store.read();
    assert.deepEqual(state.dispatchBlocked, {});
    assert.equal(state.stopped.manual.reason, 'manual');
    assert.equal(state.stopped.auto, undefined);

    await store.setPosition('p', -300, 820);
    await store.setPosition('c', 40, 0);
    const reloaded = new ProjectStore(dir);
    state = await store.read();
    assert.deepEqual((await reloaded.read()).positions, {
      p: { x: -300, y: 820 },
      c: { x: 40, y: 0 },
    });
    await store.pruneStateKeep(new Set(['p']));
    assert.deepEqual((await store.read()).positions, { p: { x: -300, y: 820 } });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('invalid handoff-block settings fall back to defaults', async () => {
  await withStore(async (store) => {
    await store.setSettings({
      autoBlockDispatchOnCompaction: 'yes',
      compactionBlockCount: 0,
      compactionBlockPercent: 101,
    });
    const state = await new ProjectStore(store.project).read();
    assert.equal(state.settings.autoBlockDispatchOnCompaction, true);
    assert.equal(state.settings.compactionBlockCount, 3);
    assert.equal(state.settings.compactionBlockPercent, 40);
  });
});

test('titles and lineage are whole-value sidecar facts', async () => {
  await withStore(async (store) => {
    await store.setTitle('c', '新名称', 'manual');
    await store.recordLineage('c', 'p');
    const state = await store.read();
    assert.equal(state.titles.c.title, '新名称');
    assert.equal(state.titles.c.source, 'manual');
    assert.equal(state.lineage.c, 'p');
  });
});

test('briefs, proposals and history round-trip', async () => {
  await withStore(async (store) => {
    await store.saveBrief({
      sessionId: 's1',
      title: 'T',
      summaryStatus: 'fallback',
      summarizedThroughSeq: 9,
      lastActiveAt: 1,
    });
    assert.equal((await store.getBrief('s1')).title, 'T');
    await store.saveProposal({ token: 'tok', status: 'pending' });
    assert.equal((await store.getProposal('tok')).status, 'pending');
    assert.equal((await store.listProposals()).length, 1);
    await store.appendHistory({ id: 'h1', result: 'sent' });
    await store.appendHistory({ id: 'h2', result: 'forked' });
    assert.deepEqual((await store.history(10)).map((row) => row.id), ['h1', 'h2']);
  });
});

test('concurrent updates serialize without losing rows', async () => {
  await withStore(async (store) => {
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        store.update((state) => {
          state.stopped[`s${index}`] = { at: index };
        }),
      ),
    );
    const state = await store.read();
    assert.equal(Object.keys(state.stopped).length, 20);
    assert.equal(state.stopped.s19.at, 19);
  });
});

test('two stores on one directory merge updates instead of overwriting', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-ra-store-'));
  try {
    const left = new ProjectStore(dir);
    const right = new ProjectStore(dir);
    await Promise.all([
      ...Array.from({ length: 10 }, (_, index) =>
        left.update((state) => {
          state.stopped[`l${index}`] = { at: index };
        }),
      ),
      ...Array.from({ length: 10 }, (_, index) =>
        right.update((state) => {
          state.stopped[`r${index}`] = { at: index };
        }),
      ),
    ]);
    const state = await left.read();
    assert.equal(Object.keys(state.stopped).length, 20);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an older sidecar drops lastSeen and folds tracking.days into settings', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-ra-store-'));
  try {
    await mkdir(join(dir, '.dsh_RA'), { recursive: true });
    await writeFile(
      join(dir, '.dsh_RA', 'state.json'),
      JSON.stringify({
        version: 1,
        tracking: { days: 30 },
        settings: { layout: 'vertical' },
        onboarding: { status: 'idle' },
        lastSeen: { s1: 1 },
      }),
      'utf8',
    );
    const store = new ProjectStore(dir);
    const state = await store.read();
    assert.equal(state.lastSeen, undefined);
    assert.equal(state.settings.trackingDays, 30);
    assert.equal(state.onboarding.status, 'awaiting');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a corrupt state file is archived and the defaults are written', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-ra-store-'));
  try {
    await mkdir(join(dir, '.dsh_RA'), { recursive: true });
    await writeFile(join(dir, '.dsh_RA', 'state.json'), '{not json', 'utf8');
    const store = new ProjectStore(dir);
    const state = await store.read();
    assert.equal(state.version, 1);
    const files = await readdir(join(dir, '.dsh_RA'));
    assert.ok(files.some((file) => file.startsWith('state.json.corrupt-')));
    assert.equal(await readFile(join(dir, '.dsh_RA', '.gitignore'), 'utf8'), '*\n');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an older self-unignoring gitignore is upgraded so git status stays clean', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-ra-store-'));
  try {
    await mkdir(join(dir, '.dsh_RA'), { recursive: true });
    await writeFile(join(dir, '.dsh_RA', '.gitignore'), '*\n!.gitignore\n', 'utf8');
    const store = new ProjectStore(dir);
    await store.read();
    assert.equal(await readFile(join(dir, '.dsh_RA', '.gitignore'), 'utf8'), '*\n');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('brief paths reject traversal and accept normal session ids', async () => {
  await withStore(async (store) => {
    await assert.rejects(() => store.getBrief('../escape'), /invalid session id/);
    await assert.rejects(() => store.getBrief('a/b'), /invalid session id/);
    assert.equal(await store.getBrief('session-1'), null);
  });
});

test('history trims to the configured row bound', async () => {
  await withStore(async (store) => {
    const bounded = new ProjectStore(store.project, { maxHistory: 20 });
    for (let index = 0; index < 64; index += 1) {
      await bounded.appendHistory({ id: `h${index}`, result: 'sent' });
    }
    const rows = await bounded.history(1000);
    assert.equal(rows.length, 20);
    assert.equal(rows.at(-1).id, 'h63');
  });
});

test('proposal mutation is compare-and-set and pruning keeps fresh proposals', async () => {
  await withStore(async (store) => {
    await store.saveProposal({ token: 'tok', status: 'pending', createdAt: Date.now(), expiresAt: Date.now() + 60_000 });
    const first = await store.mutateProposal('tok', (proposal) =>
      proposal.status === 'pending' ? { ...proposal, status: 'executing' } : null,
    );
    const second = await store.mutateProposal('tok', (proposal) =>
      proposal.status === 'pending' ? { ...proposal, status: 'executing' } : null,
    );
    assert.equal(first.status, 'executing');
    assert.equal(second, null);

    const old = Date.now() - 8 * 24 * 3600 * 1000;
    await store.saveProposal({ token: 'old', status: 'confirmed', createdAt: old, executedAt: old });
    await store.saveProposal({ token: 'new', status: 'confirmed', createdAt: Date.now(), executedAt: Date.now() });
    const removed = await store.pruneProposals(7 * 24 * 3600 * 1000);
    assert.equal(removed, 1);
    assert.equal(await store.getProposal('old'), null);
    assert.ok(await store.getProposal('new'));
  });
});
test('claimProposals claims every pending token or none', async () => {
  await withStore(async (store) => {
    const now = Date.now();
    await store.saveProposal({ token: 'a', status: 'pending', createdAt: now, expiresAt: now + 60_000 });
    await store.saveProposal({ token: 'b', status: 'pending', createdAt: now, expiresAt: now + 60_000 });
    await store.saveProposal({ token: 'c', status: 'abandoned', createdAt: now, expiresAt: now + 60_000 });
    const claimed = await store.claimProposals(['a', 'b'], now);
    assert.equal(claimed.length, 2);
    assert.equal((await store.getProposal('a')).status, 'executing');
    assert.equal((await store.getProposal('b')).status, 'executing');
    assert.equal(await store.claimProposals(['a', 'b'], now), null, 'a claimed group cannot be claimed twice');
    await store.saveProposal({ token: 'd', status: 'pending', createdAt: now, expiresAt: now + 60_000 });
    assert.equal(await store.claimProposals(['d', 'c'], now), null);
    assert.equal((await store.getProposal('d')).status, 'pending', 'a failed claim leaves every member untouched');
  });
});
test('pruneUploads keeps an old upload referenced by a live pending proposal', async () => {
  await withStore(async (store) => {
    await store.saveUpload({ id: 'kept-old', name: 'kept.bin', data: Buffer.from('keep') });
    const metaPath = store.uploadMetaPath('kept-old');
    const meta = JSON.parse(await readFile(metaPath, 'utf8'));
    meta.createdAt = Date.now() - 8 * 24 * 3600 * 1000;
    await writeFile(metaPath, JSON.stringify(meta));
    await store.saveProposal({
      token: 'pending-old-upload',
      project: store.project,
      action: 'new',
      task: 'kept task',
      attachments: [{ id: 'kept-old', name: 'kept.bin', size: 4 }],
      status: 'pending',
      createdAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });
    assert.equal(await store.pruneUploads(7 * 24 * 3600 * 1000), 0);
    assert.notEqual(await store.readUpload('kept-old'), null);
  });
});

test('uploads round-trip as binary metadata and prune by age', async () => {
  await withStore(async (store, dir) => {
    const saved = await store.saveUpload({
      id: 'upload-1',
      name: '需求说明.txt',
      type: 'text/plain',
      data: Buffer.from('附件内容', 'utf8'),
    });
    assert.equal(saved.name, '需求说明.txt');
    assert.equal(saved.size, Buffer.byteLength('附件内容', 'utf8'));
    const read = await store.readUpload('upload-1');
    assert.equal(read.meta.id, 'upload-1');
    assert.equal(read.data.toString('utf8'), '附件内容');
    assert.ok((await readdir(join(dir, '.dsh_RA', 'uploads'))).includes('upload-1.bin'));

    assert.throws(() => store.uploadPath('../escape'), /invalid upload id/);
    assert.throws(() => store.uploadPath('a/b'), /invalid upload id/);
    await store.removeUploads(['upload-1']);
    assert.equal(await store.getUploadMeta('upload-1'), null);

    // A stale upload is pruned while a fresh one survives.
    await store.saveUpload({ id: 'stale', name: 'old.bin', data: Buffer.from([1]) });
    await store.saveUpload({ id: 'fresh', name: 'new.bin', data: Buffer.from([2]) });
    const staleMetaPath = join(dir, '.dsh_RA', 'uploads', 'stale.json');
    const meta = JSON.parse(await readFile(staleMetaPath, 'utf8'));
    meta.createdAt = Date.now() - 8 * 24 * 3600 * 1000;
    await writeFile(staleMetaPath, JSON.stringify(meta), 'utf8');
    assert.equal(await store.pruneUploads(7 * 24 * 3600 * 1000), 1);
    assert.equal(await store.getUploadMeta('stale'), null);
    assert.ok(await store.getUploadMeta('fresh'));
  });
});

test('out-of-band task contexts match exact prompts and survive a store reload', async () => {
  await withStore(async (store, dir) => {
    const prompt = 'project: demo\nuser task: Fix login flow\nsettings: workspace-write';
    const composer = { mode: 'plan', permissions: 'read-only', auto: true };
    await store.rememberTaskContext({
      sessionId: 'ra-1',
      prompt,
      task: 'Fix login flow',
      composer,
      attachmentIds: ['upload-1'],
    });
    const expected = { task: 'Fix login flow', composer, attachmentIds: ['upload-1'] };
    assert.deepEqual(await store.taskContextFor('ra-1', prompt), expected);
    assert.equal(await store.taskContextFor('ra-1', `${prompt}\ntampered`), null);
    assert.equal(await store.taskContextFor('ra-2', prompt), null);

    const reloaded = new ProjectStore(dir);
    assert.deepEqual(await reloaded.taskContextFor('ra-1', prompt), expected);
  });
});
