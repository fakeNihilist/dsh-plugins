import assert from 'node:assert/strict';
import test from 'node:test';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ProjectStore,
  SidecarSecurityError,
  readSidecarJson,
  sidecarFileExists,
} from '../../src/host/project-store.js';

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

const DAY_MS = 24 * 3600 * 1000;

function isSecurityError(error) {
  return error instanceof SidecarSecurityError && error.code === 'ESIDECARUNSAFE';
}

/** Create a directory junction (Windows) or directory symlink (POSIX). */
async function makeJunction(target, linkPath) {
  await symlink(target, linkPath, process.platform === 'win32' ? 'junction' : undefined);
}

/**
 * Replace `linkPath` with a link to a victim. A real file symlink is preferred
 * because writing through it would corrupt the target; on Windows without
 * Developer Mode file symlinks fail with EPERM, so a directory junction to
 * `victimDir` still exercises the reparse-point rejection path.
 */
async function linkToVictim({ victimFile, victimDir }, linkPath) {
  if (victimFile) {
    try {
      await symlink(victimFile, linkPath, process.platform === 'win32' ? 'file' : undefined);
      return 'symlink';
    } catch (error) {
      if (process.platform !== 'win32') throw error;
    }
  }
  await makeJunction(victimDir, linkPath);
  return 'junction';
}

test('a linked .dsh_RA root is rejected and its target is never read or modified', async () => {
  const project = await mkdtemp(join(tmpdir(), 'dsh-ra-root-'));
  const victim = await mkdtemp(join(tmpdir(), 'dsh-ra-victim-'));
  try {
    const victimState = JSON.stringify({ raSessionId: 'victim-ra', settings: { trackingDays: 99 } });
    await writeFile(join(victim, 'state.json'), victimState, 'utf8');
    await writeFile(join(victim, 'marker.txt'), 'untouched', 'utf8');
    await makeJunction(victim, join(project, '.dsh_RA'));
    const store = new ProjectStore(project);
    await assert.rejects(() => store.ensure(), isSecurityError);
    await assert.rejects(() => store.read(), isSecurityError);
    await assert.rejects(
      () => store.update((state) => { state.raSessionId = 'mine'; }),
      isSecurityError,
    );
    // Router-service sidecar reads use these exported helpers and never follow.
    assert.equal(await readSidecarJson(project, ['state.json'], 'fallback'), 'fallback');
    assert.equal(await sidecarFileExists(project, ['state.json']), false);
    assert.equal(await readFile(join(victim, 'state.json'), 'utf8'), victimState);
    assert.equal(await readFile(join(victim, 'marker.txt'), 'utf8'), 'untouched');
    assert.equal(await lstat(join(victim, '.gitignore')).then(() => true, () => false), false);
    assert.equal(await lstat(join(victim, 'sessions')).then(() => true, () => false), false);
  } finally {
    await rm(project, { recursive: true, force: true });
    await rm(victim, { recursive: true, force: true });
  }
});

test('every managed sidecar directory refuses to be replaced by a link', async () => {
  for (const name of ['sessions', 'proposals', 'uploads', 'diagnostics']) {
    const project = await mkdtemp(join(tmpdir(), 'dsh-ra-dir-'));
    const victim = await mkdtemp(join(tmpdir(), 'dsh-ra-victim-'));
    try {
      const store = new ProjectStore(project);
      await store.ensure();
      await writeFile(join(victim, 'marker.txt'), 'keep', 'utf8');
      await rm(join(store.root, name), { recursive: true, force: true });
      await makeJunction(victim, join(store.root, name));

      // A fresh store refuses initialization through the link...
      await assert.rejects(() => new ProjectStore(project).ensure(), isSecurityError);
      // ...and the already-initialized store refuses its operations too.
      if (name === 'sessions') {
        await assert.rejects(() => store.pruneBriefs(new Set()), isSecurityError);
      } else if (name === 'proposals') {
        await assert.rejects(() => store.listProposals(), isSecurityError);
      } else if (name === 'uploads') {
        await assert.rejects(() => store.pruneUploads(0), isSecurityError);
      } else {
        await assert.rejects(() => store.writeProbe({ ok: true }), isSecurityError);
      }
      assert.equal(await readFile(join(victim, 'marker.txt'), 'utf8'), 'keep');
      assert.equal(await lstat(join(victim, 'marker.txt')).then(() => true, () => false), true);
    } finally {
      await rm(project, { recursive: true, force: true });
      await rm(victim, { recursive: true, force: true });
    }
  }
});

test('a linked sessions directory never reads or prunes victim briefs', async () => {
  const project = await mkdtemp(join(tmpdir(), 'dsh-ra-sessions-'));
  const victim = await mkdtemp(join(tmpdir(), 'dsh-ra-victim-'));
  try {
    const store = new ProjectStore(project);
    await store.ensure();
    const victimBrief = join(victim, 'victim-session.json');
    const briefText = JSON.stringify({ sessionId: 'victim-session', title: 'victim-brief' });
    await writeFile(victimBrief, briefText, 'utf8');
    const old = new Date(Date.now() - 2 * 3600_000);
    await utimes(victimBrief, old, old);
    await rm(store.sessionsDir, { recursive: true, force: true });
    await makeJunction(victim, store.sessionsDir);

    await assert.rejects(() => store.pruneBriefs(new Set()), isSecurityError);
    await assert.rejects(() => store.getBrief('victim-session'), isSecurityError);
    assert.equal(await readFile(victimBrief, 'utf8'), briefText);
  } finally {
    await rm(project, { recursive: true, force: true });
    await rm(victim, { recursive: true, force: true });
  }
});

test('linked entries inside sessions, proposals and uploads are skipped or rejected', async () => {
  const project = await mkdtemp(join(tmpdir(), 'dsh-ra-entries-'));
  const victim = await mkdtemp(join(tmpdir(), 'dsh-ra-victim-'));
  try {
    const store = new ProjectStore(project);
    await store.ensure();
    const victimBrief = join(victim, 'victim-brief.json');
    const victimProposal = join(victim, 'victim-proposal.json');
    const victimUpload = join(victim, 'victim-upload.json');
    const briefText = JSON.stringify({ title: 'victim-brief' });
    const proposalText = JSON.stringify({
      token: 'victim-proposal',
      status: 'confirmed',
      createdAt: 1,
      executedAt: 1,
    });
    const uploadText = JSON.stringify({ id: 'victim-upload', name: 'victim.txt', createdAt: 1 });
    await writeFile(victimBrief, briefText, 'utf8');
    await writeFile(victimProposal, proposalText, 'utf8');
    await writeFile(victimUpload, uploadText, 'utf8');
    const old = new Date(Date.now() - 2 * 3600_000);
    await utimes(victimBrief, old, old);
    await makeJunction(victim, join(store.sessionsDir, 'victim-session.json'));
    await makeJunction(victim, join(store.proposalsDir, 'victim-proposal.json'));
    await makeJunction(victim, join(store.uploadsDir, 'victim-upload.json'));

    // Prune scans skip linked entries instead of following or deleting them.
    await store.pruneBriefs(new Set());
    await store.pruneProposals(0);
    assert.equal(await store.pruneUploads(0), 0);
    // Direct reads refuse the linked entry.
    await assert.rejects(() => store.getBrief('victim-session'), isSecurityError);
    await assert.rejects(() => store.getProposal('victim-proposal'), isSecurityError);
    await assert.rejects(() => store.getUploadMeta('victim-upload'), isSecurityError);
    await assert.rejects(() => store.readUpload('victim-upload'), isSecurityError);
    assert.deepEqual(await store.listProposals(), []);
    assert.equal(await readFile(victimBrief, 'utf8'), briefText);
    assert.equal(await readFile(victimProposal, 'utf8'), proposalText);
    assert.equal(await readFile(victimUpload, 'utf8'), uploadText);
  } finally {
    await rm(project, { recursive: true, force: true });
    await rm(victim, { recursive: true, force: true });
  }
});

test('linked uploads and proposals directories never read or prune victim files', async () => {
  const project = await mkdtemp(join(tmpdir(), 'dsh-ra-upload-dir-'));
  const victim = await mkdtemp(join(tmpdir(), 'dsh-ra-victim-'));
  try {
    const store = new ProjectStore(project);
    await store.ensure();
    const uploadMeta = join(victim, 'victim-upload.json');
    const uploadData = join(victim, 'victim-upload.bin');
    const proposal = join(victim, 'victim-proposal.json');
    const metaText = JSON.stringify({
      id: 'victim-upload',
      name: 'victim.txt',
      size: 12,
      createdAt: 1,
    });
    const proposalText = JSON.stringify({
      token: 'victim-proposal',
      status: 'confirmed',
      createdAt: 1,
      executedAt: 1,
    });
    await writeFile(uploadMeta, metaText, 'utf8');
    await writeFile(uploadData, 'victim-bytes', 'utf8');
    await writeFile(proposal, proposalText, 'utf8');
    await rm(store.uploadsDir, { recursive: true, force: true });
    await rm(store.proposalsDir, { recursive: true, force: true });
    await makeJunction(victim, store.uploadsDir);
    await makeJunction(victim, store.proposalsDir);

    await assert.rejects(() => store.pruneUploads(0), isSecurityError);
    await assert.rejects(() => store.readUpload('victim-upload'), isSecurityError);
    await assert.rejects(() => store.getUploadMeta('victim-upload'), isSecurityError);
    await assert.rejects(() => store.pruneProposals(0), isSecurityError);
    await assert.rejects(() => store.listProposals(), isSecurityError);
    await assert.rejects(() => store.getProposal('victim-proposal'), isSecurityError);
    // Best-effort cleanup must skip linked targets as well.
    await store.removeUploads(['victim-upload']);
    assert.equal(await readFile(uploadMeta, 'utf8'), metaText);
    assert.equal(await readFile(uploadData, 'utf8'), 'victim-bytes');
    assert.equal(await readFile(proposal, 'utf8'), proposalText);
  } finally {
    await rm(project, { recursive: true, force: true });
    await rm(victim, { recursive: true, force: true });
  }
});

test('a linked .gitignore is rejected instead of overwriting its target', async () => {
  const project = await mkdtemp(join(tmpdir(), 'dsh-ra-gitignore-'));
  const victim = await mkdtemp(join(tmpdir(), 'dsh-ra-victim-'));
  try {
    await mkdir(join(project, '.dsh_RA'), { recursive: true });
    const target = join(victim, 'gitignore-target.txt');
    await writeFile(target, 'do-not-overwrite\n', 'utf8');
    await writeFile(join(victim, 'marker.txt'), 'keep', 'utf8');
    const before = (await readdir(victim)).sort();
    await linkToVictim(
      { victimFile: target, victimDir: victim },
      join(project, '.dsh_RA', '.gitignore'),
    );
    const store = new ProjectStore(project);
    await assert.rejects(() => store.ensure(), isSecurityError);
    assert.equal(await readFile(target, 'utf8'), 'do-not-overwrite\n');
    assert.deepEqual((await readdir(victim)).sort(), before);
  } finally {
    await rm(project, { recursive: true, force: true });
    await rm(victim, { recursive: true, force: true });
  }
});

test('a linked state.json is rejected and never read or overwritten', async () => {
  const project = await mkdtemp(join(tmpdir(), 'dsh-ra-state-link-'));
  const victim = await mkdtemp(join(tmpdir(), 'dsh-ra-victim-'));
  try {
    await mkdir(join(project, '.dsh_RA'), { recursive: true });
    const target = join(victim, 'state.json');
    const stateText = JSON.stringify({ raSessionId: 'victim-ra', settings: { trackingDays: 99 } });
    await writeFile(target, stateText, 'utf8');
    await linkToVictim(
      { victimFile: target, victimDir: victim },
      join(project, '.dsh_RA', 'state.json'),
    );
    const store = new ProjectStore(project);
    await assert.rejects(() => store.ensure(), isSecurityError);
    await assert.rejects(
      () => store.update((state) => { state.raSessionId = 'mine'; }),
      isSecurityError,
    );
    assert.equal(store.peekSettingsSync(), null);
    assert.equal(await readSidecarJson(project, ['state.json'], 'fallback'), 'fallback');
    assert.equal(await sidecarFileExists(project, ['state.json']), false);
    assert.equal(await readFile(target, 'utf8'), stateText);
  } finally {
    await rm(project, { recursive: true, force: true });
    await rm(victim, { recursive: true, force: true });
  }
});

test('linked turns, history, envelope key and probe files are refused on read and write', async () => {
  const project = await mkdtemp(join(tmpdir(), 'dsh-ra-runtime-links-'));
  const victim = await mkdtemp(join(tmpdir(), 'dsh-ra-victim-'));
  try {
    const store = new ProjectStore(project);
    await store.ensure();
    const targets = {
      turns: join(victim, 'turns.json'),
      history: join(victim, 'dispatch.jsonl'),
      key: join(victim, '.envelope-key'),
      probe: join(victim, 'probe.json'),
    };
    const marker = 'victim-marker-content\n';
    for (const target of Object.values(targets)) await writeFile(target, marker, 'utf8');
    await linkToVictim({ victimFile: targets.turns, victimDir: victim }, store.turnsPath);
    await linkToVictim({ victimFile: targets.history, victimDir: victim }, store.historyPath);
    await linkToVictim({ victimFile: targets.key, victimDir: victim }, store.envelopeSecretPath);
    await linkToVictim(
      { victimFile: targets.probe, victimDir: victim },
      join(store.diagnosticsDir, 'probe.json'),
    );

    await assert.rejects(
      () => store.rememberTaskContext({ sessionId: 'ra', prompt: 'p', task: 't' }),
      isSecurityError,
    );
    await assert.rejects(() => store.taskContextFor('ra', 'p'), isSecurityError);
    await assert.rejects(() => store.appendHistory({ id: 'h1', result: 'sent' }), isSecurityError);
    await assert.rejects(() => store.history(10), isSecurityError);
    await assert.rejects(() => store.envelopeSecret(), isSecurityError);
    await assert.rejects(() => store.writeProbe({ ok: true }), isSecurityError);
    for (const target of Object.values(targets)) {
      assert.equal(await readFile(target, 'utf8'), marker);
    }
  } finally {
    await rm(project, { recursive: true, force: true });
    await rm(victim, { recursive: true, force: true });
  }
});

test('linked lock directories are rejected before any lock file is written', async () => {
  for (const lockName of ['.lock', '.lock.reclaim']) {
    const project = await mkdtemp(join(tmpdir(), 'dsh-ra-lock-'));
    const victim = await mkdtemp(join(tmpdir(), 'dsh-ra-victim-'));
    try {
      await mkdir(join(project, '.dsh_RA'), { recursive: true });
      await writeFile(join(victim, 'marker.txt'), 'keep', 'utf8');
      await makeJunction(victim, join(project, '.dsh_RA', lockName));
      const store = new ProjectStore(project);
      await assert.rejects(() => store.ensure(), isSecurityError);
      await assert.rejects(
        () => store.update((state) => { state.raSessionId = 'mine'; }),
        isSecurityError,
      );
      assert.equal(await readFile(join(victim, 'marker.txt'), 'utf8'), 'keep');
      assert.equal(await lstat(join(victim, 'owner.json')).then(() => true, () => false), false);
    } finally {
      await rm(project, { recursive: true, force: true });
      await rm(victim, { recursive: true, force: true });
    }
  }

  // A linked owner record inside an otherwise real lock directory is refused
  // before withFileLock can read it.
  const project = await mkdtemp(join(tmpdir(), 'dsh-ra-lock-owner-'));
  const victim = await mkdtemp(join(tmpdir(), 'dsh-ra-victim-'));
  try {
    await mkdir(join(project, '.dsh_RA', '.lock'), { recursive: true });
    await writeFile(join(victim, 'owner-target.json'), '{"token":"victim","at":1}', 'utf8');
    await writeFile(join(victim, 'marker.txt'), 'keep', 'utf8');
    await makeJunction(victim, join(project, '.dsh_RA', '.lock', 'owner.json'));
    await assert.rejects(() => new ProjectStore(project).ensure(), isSecurityError);
    assert.equal(await readFile(join(victim, 'marker.txt'), 'utf8'), 'keep');
  } finally {
    await rm(project, { recursive: true, force: true });
    await rm(victim, { recursive: true, force: true });
  }
});

test('settings are whitelisted and type-checked while legal values are preserved', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-ra-settings-'));
  try {
    await mkdir(join(dir, '.dsh_RA'), { recursive: true });
    await writeFile(
      join(dir, '.dsh_RA', 'state.json'),
      JSON.stringify({
        version: 1,
        settings: {
          layout: 'grid',
          raModel: { provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'high', extra: 'drop' },
          indexModel: { provider: 'deepseek', model: '' },
          defaultSessionModel: { provider: 'p', model: 'm' },
          autoAsk: 'always',
          trackingDays: 400,
          showTurns: 'yes',
          newSessionHandoff: 0,
          pointDispatch: 'false',
          autoBlockDispatchOnCompaction: 'yes',
          compactionBlockCount: 2,
          compactionBlockPercent: 85,
          routerPrompt: 'keep this prompt',
          raSystemPrompt: 42,
          composer: { mode: 'yolo', permissions: 'root', auto: 'yes' },
          unknownSetting: 'ignored',
        },
      }),
      'utf8',
    );
    const store = new ProjectStore(dir);
    const state = await store.read();
    assert.equal(state.settings.layout, 'vertical');
    assert.deepEqual(state.settings.raModel, {
      provider: 'deepseek',
      model: 'deepseek-chat',
      reasoningEffort: 'high',
    });
    assert.equal(state.settings.indexModel, null);
    assert.deepEqual(state.settings.defaultSessionModel, { provider: 'p', model: 'm' });
    assert.equal(state.settings.autoAsk, 'keep');
    assert.equal(state.settings.trackingDays, 7);
    assert.equal(state.settings.showTurns, false);
    assert.equal(state.settings.newSessionHandoff, true);
    assert.equal(state.settings.pointDispatch, true);
    assert.equal(state.settings.autoBlockDispatchOnCompaction, true);
    assert.equal(state.settings.compactionBlockCount, 2);
    assert.equal(state.settings.compactionBlockPercent, 85);
    assert.equal(state.settings.routerPrompt, 'keep this prompt');
    assert.equal(state.settings.raSystemPrompt, '');
    assert.deepEqual(state.settings.composer, {
      mode: 'standard',
      permissions: 'workspace-write',
      auto: false,
    });
    assert.equal(Object.hasOwn(state.settings, 'unknownSetting'), false);
    assert.equal(Object.hasOwn(state.settings, 'autoStopIndexOnCompaction'), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('legal composer and model values survive in-process saves and reloads', async () => {
  await withStore(async (store) => {
    await store.setSettings({
      layout: 'horizontal',
      trackingDays: 30,
      showTurns: true,
      newSessionHandoff: false,
      pointDispatch: false,
      autoBlockDispatchOnCompaction: false,
      compactionBlockCount: 5,
      compactionBlockPercent: 55,
      routerPrompt: 'custom prompt',
      raSystemPrompt: 'custom system',
      raModel: { provider: 'p', model: 'm', reasoningEffort: 'high' },
      indexModel: { provider: 'p2', model: 'm2' },
      defaultSessionModel: { provider: 'p3', model: 'm3', reasoningEffort: 'low' },
      autoAsk: 'decide',
      composer: { mode: 'plan', permissions: 'danger-full-access', auto: true },
    });
    const state = await store.read();
    assert.equal(state.settings.layout, 'horizontal');
    assert.equal(state.settings.trackingDays, 30);
    assert.equal(state.settings.showTurns, true);
    assert.equal(state.settings.newSessionHandoff, false);
    assert.equal(state.settings.pointDispatch, false);
    assert.equal(state.settings.autoBlockDispatchOnCompaction, false);
    assert.equal(state.settings.compactionBlockCount, 5);
    assert.equal(state.settings.compactionBlockPercent, 55);
    assert.equal(state.settings.routerPrompt, 'custom prompt');
    assert.equal(state.settings.raSystemPrompt, 'custom system');
    assert.equal(state.settings.autoAsk, 'decide');
    assert.deepEqual(state.settings.raModel, {
      provider: 'p',
      model: 'm',
      reasoningEffort: 'high',
    });
    assert.deepEqual(state.settings.composer, {
      mode: 'plan',
      permissions: 'danger-full-access',
      auto: true,
    });
    // Reloading must not reset legal saved power/auto values to safe defaults.
    const reloaded = await new ProjectStore(store.project).read();
    assert.deepEqual(reloaded.settings, state.settings);
    assert.deepEqual(new ProjectStore(store.project).peekSettingsSync(), state.settings);
  });
});

test('invalid settings fall back to defaults and are never persisted', async () => {
  await withStore(async (store) => {
    await store.setSettings({
      layout: 'grid',
      autoAsk: 'always',
      trackingDays: 3.5,
      showTurns: 'yes',
      newSessionHandoff: 'no',
      pointDispatch: 0,
      autoBlockDispatchOnCompaction: 1,
      compactionBlockCount: 0,
      compactionBlockPercent: 101,
      routerPrompt: 123,
      raSystemPrompt: ['x'],
      raModel: { provider: '', model: 'm' },
      indexModel: { provider: 'p' },
      defaultSessionModel: 'p/m',
      composer: { mode: 'yolo', permissions: 'admin', auto: 'true' },
      unexpected: 'x',
    });
    const state = await store.read();
    assert.equal(state.settings.layout, 'vertical');
    assert.equal(state.settings.autoAsk, 'keep');
    assert.equal(state.settings.trackingDays, 7);
    assert.equal(state.settings.showTurns, false);
    assert.equal(state.settings.newSessionHandoff, true);
    assert.equal(state.settings.pointDispatch, true);
    assert.equal(state.settings.autoBlockDispatchOnCompaction, true);
    assert.equal(state.settings.compactionBlockCount, 3);
    assert.equal(state.settings.compactionBlockPercent, 40);
    assert.equal(state.settings.routerPrompt, '');
    assert.equal(state.settings.raSystemPrompt, '');
    assert.equal(state.settings.raModel, null);
    assert.equal(state.settings.indexModel, null);
    assert.equal(state.settings.defaultSessionModel, null);
    assert.deepEqual(state.settings.composer, {
      mode: 'standard',
      permissions: 'workspace-write',
      auto: false,
    });
    assert.equal(Object.hasOwn(state.settings, 'unexpected'), false);
    const onDisk = JSON.parse(
      await readFile(join(store.project, '.dsh_RA', 'state.json'), 'utf8'),
    );
    assert.deepEqual(onDisk.settings, state.settings);

    // Boundary checks for trackingDays: only integers in 1..365 are accepted.
    for (const bad of [0, 366, 1.5, '30', null]) {
      await store.setSettings({ trackingDays: bad });
      assert.equal((await store.read()).settings.trackingDays, 7);
    }
    for (const good of [1, 365]) {
      await store.setSettings({ trackingDays: good });
      assert.equal((await store.read()).settings.trackingDays, good);
    }
  });
});

test('safe sidecar helpers refuse traversal and read normal files', async () => {
  await withStore(async (store) => {
    await store.setRASession('ra-normal');
    assert.equal(await sidecarFileExists(store.project, ['state.json']), true);
    assert.equal((await readSidecarJson(store.project, ['state.json'], null)).raSessionId, 'ra-normal');
    assert.equal(await readSidecarJson(store.project, ['missing.json'], 'fallback'), 'fallback');
    assert.equal(await sidecarFileExists(store.project, ['missing.json']), false);
    assert.equal(await readSidecarJson(store.project, ['../state.json'], 'fallback'), 'fallback');
    assert.equal(await sidecarFileExists(store.project, ['../state.json']), false);
  });
});

test('long dispatch history rows are bounded and still read back intact', async () => {
  await withStore(async (store, dir) => {
    const task = 'x'.repeat(2_500_000);
    const answer = 'y'.repeat(1_500_000);
    const error = 'e'.repeat(50_000);
    const reason = 'r'.repeat(10_000);
    const targetTitle = 't'.repeat(1_000);
    const attachmentName = 'a'.repeat(1_000);
    await store.appendHistory({
      id: 'h-long',
      at: '2026-12-01T00:00:00.000Z',
      task,
      answer,
      error,
      reason,
      targetTitle,
      attachments: [{ name: attachmentName, bytes: 42 }],
      targetSessionId: 'session-1',
      action: 'route',
      result: 'sent',
      mode: 'manual',
      composer: { mode: 'plan', permissions: 'read-only', auto: false },
    });
    // Every byte is escaped by JSON.stringify, stressing the serialized cap.
    await store.appendHistory({
      id: 'h-control',
      task: '\u0001'.repeat(30_000),
      answer: '\u0002'.repeat(20_000),
      attachments: Array.from({ length: 40 }, (_, index) => ({
        name: '\u0003'.repeat(500) + index,
        bytes: index,
      })),
    });

    const rows = await store.history(10);
    assert.equal(rows.length, 2);
    const longRow = rows.find((row) => row.id === 'h-long');
    assert.ok(longRow, 'the oversized row is still returned by history()');
    assert.equal(longRow.task.length, 20000);
    assert.equal(longRow.answer.length, 8000);
    assert.equal(longRow.error.length, 2000);
    assert.equal(longRow.reason.length, 1000);
    assert.equal(longRow.targetTitle.length, 200);
    assert.equal(longRow.attachments.length, 1);
    assert.equal(longRow.attachments[0].name.length, 200);
    assert.equal(longRow.attachments[0].bytes, 42);
    assert.equal(longRow.targetSessionId, 'session-1');
    assert.equal(longRow.action, 'route');
    assert.equal(longRow.result, 'sent');
    assert.equal(longRow.mode, 'manual');
    assert.equal(longRow.at, '2026-12-01T00:00:00.000Z');
    assert.deepEqual(longRow.composer, { mode: 'plan', permissions: 'read-only', auto: false });
    assert.equal(longRow.task, 'x'.repeat(20000));
    assert.equal(longRow.answer, 'y'.repeat(8000));

    const controlRow = rows.find((row) => row.id === 'h-control');
    assert.ok(controlRow, 'a control-character row is bounded too');
    assert.ok(controlRow.attachments.length <= 32);
    assert.ok(Buffer.byteLength(JSON.stringify(controlRow)) < 256 * 1024);

    // The persisted lines are far below the 2MB tail read budget.
    const lines = (await readFile(join(dir, '.dsh_RA', 'dispatch.jsonl'), 'utf8')).trim().split('\n');
    assert.equal(lines.length, 2);
    for (const line of lines) {
      assert.ok(Buffer.byteLength(line) < 256 * 1024, 'each history row stays far below 256KB');
    }
  });
});
