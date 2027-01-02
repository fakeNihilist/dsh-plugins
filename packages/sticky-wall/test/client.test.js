/**
 * Client unit tests: pure wall helpers, state/controller behavior against the
 * real Host handler, and slot registration through the shipped browser bundle.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadBundle } from './load-bundle.js';
import { handleNotesRequest, NotesStore } from '../lib/store.js';

const quietLogger = { warn() {}, error() {} };
const bundle = loadBundle();
const x = bundle.exports.__internals;

function makeNote(id, col = 0, row = 0, w = 1, h = 1) {
  return {
    id,
    title: `标题 ${id}`,
    body: `正文 ${id}`,
    color: '#ffe6a3',
    col,
    row,
    w,
    h,
    tilt: 0,
    version: 1,
    createdAt: 10,
    updatedAt: 20,
  };
}

function makeDraft(id = 'n-new', overrides = {}) {
  return {
    id,
    title: '新便签',
    body: '正文',
    color: '#ffe6a3',
    col: 0,
    row: 0,
    w: 1,
    h: 1,
    tilt: 1.5,
    createdAt: 1,
    updatedAt: 1,
    version: 0,
    ...overrides,
  };
}

function assertValidWall(notes) {
  const cells = new Set();
  for (const note of notes) {
    assert.ok(note.col >= 0 && note.row >= 0, `${note.id} starts inside the wall`);
    assert.ok(note.col + note.w <= 4 && note.row + note.h <= 4, `${note.id} fits inside the wall`);
    for (let row = note.row; row < note.row + note.h; row += 1) {
      for (let col = note.col; col < note.col + note.w; col += 1) {
        const key = `${col},${row}`;
        assert.equal(cells.has(key), false, `cell ${key} is used twice`);
        cells.add(key);
      }
    }
  }
}

function storeFetch(store) {
  return async (input, init = {}) =>
    handleNotesRequest(store, new Request(`http://127.0.0.1${input}`, init), quietLogger);
}

async function withStore(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sticky-controller-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const filePath = join(dir, 'notes.json');
  const store = new NotesStore({ filePath, logger: quietLogger });
  return { dir, filePath, store };
}

test('palettes keep text readable and normalization helpers reject malformed notes', () => {
  assert.equal(x.normalizeHexColor('#ABC'), '#aabbcc');
  assert.equal(x.normalizeHexColor('ffe6a3'), '#ffe6a3');
  assert.equal(x.normalizeHexColor('#12345'), null);
  assert.equal(x.normalizeHexColor('pink'), null);

  for (const preset of x.PRESETS) {
    const theme = x.themeForColor(preset.bg);
    assert.equal(theme.bg, preset.bg);
    assert.ok(x.contrastRatio(theme.ink, theme.bg) >= 7, `${preset.id} ink contrast`);
    assert.ok(x.contrastRatio(theme.inkFaint, theme.bg) >= 4.5, `${preset.id} faint ink contrast`);
    assert.ok(x.contrastRatio(theme.danger, theme.bg) >= 4.5, `${preset.id} danger contrast`);
    assert.equal(x.themeForColor(preset.bg), theme, 'themes are cached by lower-case hex');
  }
  for (const color of ['#000000', '#ffffff', '#777777', '#9b7653', '#ff00ff', 'bad']) {
    const theme = x.themeForColor(color);
    assert.ok(x.contrastRatio(theme.ink, theme.bg) >= 4.5, `${color} custom ink contrast`);
    assert.ok(x.contrastRatio(theme.inkFaint, theme.bg) >= 4.5, `${color} custom faint ink contrast`);
    assert.ok(x.contrastRatio(theme.danger, theme.bg) >= 4.5, `${color} custom danger contrast`);
  }

  const clean = x.normalizeClientNote({
    ...makeNote('n-a'),
    color: '#ABCDEF',
    title: '  标题  ',
    tilt: 2.34,
    version: 5,
    extra: true,
  });
  assert.equal(clean.color, '#abcdef');
  assert.equal(clean.title, '标题');
  assert.equal(clean.tilt, 2.3);
  assert.equal(clean.version, 5);
  assert.equal('extra' in clean, false);
  assert.equal(x.normalizeClientNote(makeNote('n-a', 3, 3, 2, 1)), null);
  assert.equal(x.normalizeClientNote({ ...makeNote('n-a'), id: 'bad id' }), null);

  const snapshot = x.normalizeSnapshot({
    revision: 7,
    notes: [
      makeNote('n-a', 0, 0),
      makeNote('n-a', 1, 0),
      makeNote('n-b', 0, 0),
      makeNote('n-c', 1, 0, 2, 2),
      makeNote('bad id'),
    ],
  });
  assert.equal(snapshot.revision, 7);
  assert.deepEqual(snapshot.notes.map((note) => note.id), ['n-a', 'n-c']);
  assert.equal(x.normalizeSnapshot({ revision: -1, notes: [] }), null);
  assert.equal(x.normalizeSnapshot(null), null);
  assert.equal(x.findFreeCell([makeNote('n-a', 0, 0)]).col, 1);
  assert.equal(x.findFreeCell([makeNote('n-a', 0, 0, 2, 2)]).col, 2);
});

test('dictionaries, tilt helpers, and relative time cover the same keys in both languages', () => {
  assert.deepEqual(Object.keys(x.zh).sort(), Object.keys(x.en).sort());
  assert.equal(x.zh.launcherLabel, '便签墙');
  assert.equal(x.en.launcherLabel, 'Sticky wall');
  assert.equal(x.translatorFor(undefined)('delete'), 'Delete');
  assert.equal(x.interpolate('{n} of {total}: {missing}', { n: 2, total: 16 }), '2 of 16: {missing}');
  assert.equal(x.formatTilt(0), '0°');
  assert.equal(x.formatTilt(1.5), '+1.5°');
  assert.equal(x.formatTilt(-2), '-2°');
  assert.equal(x.defaultTiltForIndex(0), -1.5);
  assert.equal(x.defaultTiltForIndex(8), -1.5);
  assert.equal(x.defaultTiltForIndex(4), -0.5);
  const translate = (key) => x.zh[key];
  assert.equal(x.formatRelativeTime(100_000, 110_000, translate), '刚刚');
  assert.equal(x.formatRelativeTime(100_000, 100_000 + 5 * 60_000, translate), '5 分钟前');
  assert.equal(x.formatRelativeTime(100_000, 100_000 + 3 * 3_600_000, translate), '3 小时前');
  assert.equal(x.formatRelativeTime(100_000, 100_000 + 2 * 86_400_000, translate), '2 天前');
});

test('placement solver swaps cards, relocates overlaps, and rejects impossible moves', () => {
  const two = [makeNote('a', 0, 0), makeNote('b', 1, 0)];
  const swapped = x.solvePlacement(two, 'a', 1, 0);
  assert.deepEqual(swapped.map((note) => [note.id, note.col, note.row]), [['a', 1, 0], ['b', 0, 0]]);
  assert.equal(swapped[0].title, '标题 a');
  assert.equal(swapped[0].version, 1);
  assert.equal(two[0].col, 0, 'solver does not mutate its input');

  const crops = [makeNote('a', 0, 0, 2, 1), makeNote('b', 2, 0, 2, 1)];
  const cropSwap = x.solvePlacement(crops, 'a', 2, 0);
  assert.deepEqual(cropSwap.map((note) => [note.id, note.col, note.row]), [['a', 2, 0], ['b', 0, 0]]);
  assertValidWall(cropSwap);

  const cluster = [
    makeNote('a', 0, 0, 2, 2),
    makeNote('b', 2, 0),
    makeNote('c', 3, 0),
    makeNote('d', 2, 1),
    makeNote('e', 3, 1),
  ];
  const moved = x.solvePlacement(cluster, 'a', 1, 0);
  assert.ok(moved);
  assertValidWall(moved);
  assert.deepEqual(moved.find((note) => note.id === 'a'), { ...cluster[0], col: 1 });
  assert.equal(moved.length, 5);

  const fullQuads = [
    makeNote('a', 0, 0, 2, 2),
    makeNote('b', 2, 0, 2, 2),
    makeNote('c', 0, 2, 2, 2),
    makeNote('d', 2, 2, 2, 2),
  ];
  assertValidWall(fullQuads);
  assert.equal(
    x.solvePlacement(fullQuads, 'a', 1, 1),
    null,
    'moving a 2×2 note across three other 2×2 notes leaves no room for all three displaced cards',
  );
  const swappedQuads = x.solvePlacement(fullQuads, 'a', 2, 0);
  assert.ok(swappedQuads);
  assertValidWall(swappedQuads);
  assert.equal(swappedQuads.find((note) => note.id === 'a').col, 2);
  assert.equal(swappedQuads.find((note) => note.id === 'b').col, 0);
  assert.equal(x.solvePlacement(fullQuads, 'missing', 0, 0), null);
});

test('resize solver grows up to 2×2, shifts into bounds, and reports blocked sizes', () => {
  const corner = [makeNote('a', 3, 3)];
  const grown = x.solveResize(corner, 'a', 2, 2);
  assert.deepEqual(grown.map((note) => [note.id, note.col, note.row, note.w, note.h]), [['a', 2, 2, 2, 2]]);
  assertValidWall(grown);

  const crowded = [makeNote('a', 0, 0), makeNote('b', 1, 0)];
  const crowdedGrown = x.solveResize(crowded, 'a', 2, 2);
  assert.ok(crowdedGrown);
  assertValidWall(crowdedGrown);
  assert.equal(crowdedGrown.find((note) => note.id === 'a').w, 2);
  assert.equal(crowdedGrown.find((note) => note.id === 'a').h, 2);
  assert.equal(crowdedGrown.find((note) => note.id === 'b').version, 1);

  const wide = x.solveResize([makeNote('a', 1, 1, 2, 2)], 'a', 1, 2);
  assert.deepEqual(wide.map((note) => [note.id, note.col, note.row, note.w, note.h]), [['a', 1, 1, 1, 2]]);
  assert.equal(x.solveResize([makeNote('a')], 'a', 3, 1), null);
  assert.equal(x.solveResize([makeNote('a')], 'missing', 2, 2), null);

  const full = [];
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 4; col += 1) full.push(makeNote(`c-${col}-${row}`, col, row));
  }
  assert.equal(x.solveResize(full, 'c-0-0', 2, 2), null, '16 occupied cells cannot become 19');

  const before = [makeNote('a', 0, 0), makeNote('b', 1, 0)];
  const after = x.solvePlacement(before, 'a', 1, 0);
  const changed = x.changedNotes(before, after);
  assert.deepEqual(changed.map((note) => note.id).sort(), ['a', 'b']);
  assert.equal(x.solvePlacement(before, 'b', 1, 0).every((note, index) => note.col === before[index].col), true);
});

test('slot registration exposes only the wall panel and sidebar entry', async () => {
  const fakeWindow = {
    innerWidth: 1440,
    innerHeight: 900,
    fetch: async () =>
      new Response(JSON.stringify({ revision: 0, notes: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    addEventListener() {},
    removeEventListener() {},
    setInterval,
    clearInterval,
    document: {
      visibilityState: 'visible',
      addEventListener() {},
      removeEventListener() {},
    },
  };
  const localBundle = loadBundle({ windowObject: fakeWindow });
  const internals = localBundle.exports.__internals;
  const registrations = [];
  const disposers = [];
  let registeredLocale = null;
  const ctx = {
    locale: {
      register(ns, dictionaries) {
        registeredLocale = { ns, dictionaries };
        return () => {};
      },
      bind(ns) {
        return (key) => internals.zh[key];
      },
    },
    effect(fn) {
      const cleanup = fn();
      if (typeof cleanup === 'function') disposers.push(cleanup);
    },
    slots: {
      inject(owner, callback) {
        return callback();
      },
      register(options, component) {
        registrations.push({ options, component });
        return () => {};
      },
    },
  };

  assert.deepEqual(localBundle.exports.inject, ['slots', 'locale']);
  localBundle.exports.apply(ctx);
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(registeredLocale.ns, 'sticky-wall');
  assert.deepEqual(Object.keys(registeredLocale.dictionaries.zh), Object.keys(registeredLocale.dictionaries.en));
  assert.deepEqual(registrations.map((entry) => entry.options.name), ['main', 'sidebar.panellist']);
  assert.equal(registrations[0].options.key, 'sticky-wall');
  assert.equal(registrations[0].component, internals.StickyWallPanel);
  assert.equal(registrations[1].options.id, 'sticky-wall');
  assert.equal(registrations[1].options.label(), '便签墙');
  assert.equal(registrations[1].component, internals.StickyNotesPanelIcon);
  assert.equal(typeof registrations[0].component, 'function');
  for (const dispose of disposers) dispose();
});

test('controller persists create, swap, resize, content edits, and delete through the Host', async (t) => {
  const { filePath, store } = await withStore(t);
  let tick = 1000;
  let emissions = 0;
  const controller = x.createController({
    fetchImpl: storeFetch(store),
    refreshIntervalMs: 0,
    now: () => ++tick,
    windowObject: null,
  });
  const unsubscribe = controller.subscribe(() => {
    emissions += 1;
  });
  t.after(() => {
    unsubscribe();
    controller.dispose();
  });

  assert.equal(controller.getSnapshot().status, 'idle');
  await controller.start();
  assert.equal(controller.getSnapshot().status, 'ready');
  assert.equal(controller.getSnapshot().notes.length, 0);

  const first = await controller.saveDraft(makeDraft('n-a', { title: '第一张' }), { baseVersion: 0 });
  assert.equal(first.ok, true);
  assert.equal(first.note.version, 1);
  assert.equal(first.note.col, 0);
  assert.equal(first.note.tilt, 1.5);
  const second = await controller.saveDraft(makeDraft('n-b', { title: '第二张' }), { baseVersion: 0 });
  assert.equal(second.ok, true);
  assert.equal(second.note.col, 1);
  assert.equal(controller.getSnapshot().notes.length, 2);

  assert.equal(await controller.moveNote('n-a', 1, 0), true);
  let snapshot = controller.getSnapshot();
  assert.deepEqual(
    snapshot.notes.map((note) => [note.id, note.col, note.row, note.version]),
    [['n-a', 1, 0, 2], ['n-b', 0, 0, 2]],
  );

  assert.equal(await controller.resizeNote('n-b', 2, 2), true);
  snapshot = controller.getSnapshot();
  const resized = snapshot.notes.find((note) => note.id === 'n-b');
  const displaced = snapshot.notes.find((note) => note.id === 'n-a');
  assert.equal(resized.w, 2);
  assert.equal(resized.h, 2);
  assert.equal(resized.version, 3);
  assert.equal(displaced.version, 3);
  assertValidWall(snapshot.notes);

  const positionBefore = { col: displaced.col, row: displaced.row };
  const edited = await controller.saveDraft(
    { ...displaced, title: '标题已更新', col: 0, row: 0 },
    { baseVersion: displaced.version },
  );
  assert.equal(edited.ok, true);
  assert.equal(edited.note.title, '标题已更新');
  assert.equal(edited.note.col, positionBefore.col, 'content edits keep the current wall footprint');
  assert.equal(edited.note.row, positionBefore.row);

  assert.equal(await controller.deleteNote('n-a', edited.note.version), true);
  snapshot = controller.getSnapshot();
  assert.deepEqual(snapshot.notes.map((note) => note.id), ['n-b']);
  assert.equal(snapshot.pending, 0);
  assert.ok(emissions > 0);

  const persisted = await store.snapshot();
  assert.equal(persisted.revision, snapshot.revision);
  assert.deepEqual(persisted.notes, snapshot.notes);
  const onDisk = await import('node:fs/promises').then(({ readFile }) => readFile(filePath, 'utf8'));
  assert.equal(JSON.parse(onDisk).notes.length, 1);
});

test('controller refreshes on conflict, exposes the latest version, and can retry explicitly', async (t) => {
  const { store } = await withStore(t);
  const fetchImpl = storeFetch(store);
  const options = { fetchImpl, refreshIntervalMs: 0, windowObject: null };
  const writer = x.createController(options);
  const reader = x.createController(options);
  t.after(() => {
    writer.dispose();
    reader.dispose();
  });
  await Promise.all([writer.start(), reader.start()]);
  const created = await writer.saveDraft(makeDraft('n-a', { title: 'A1' }), { baseVersion: 0 });
  assert.equal(created.ok, true);
  await reader.load();
  assert.equal(reader.getSnapshot().notes[0].version, 1);

  const second = await writer.saveDraft(
    { ...created.note, title: 'A2' },
    { baseVersion: 1 },
  );
  assert.equal(second.ok, true);
  assert.equal(second.note.version, 2);

  const conflicted = await reader.saveDraft(
    { ...created.note, title: 'B 的修改' },
    { baseVersion: 1 },
  );
  assert.deepEqual(conflicted, { ok: false, reason: 'conflict', version: 2 });
  assert.equal(reader.getSnapshot().notice.key, 'conflict');
  assert.equal(reader.getSnapshot().notes[0].title, 'A2');
  assert.equal(reader.getSnapshot().notes[0].version, 2);

  const retried = await reader.saveDraft(
    { ...created.note, title: 'B 的修改' },
    { baseVersion: conflicted.version },
  );
  assert.equal(retried.ok, true);
  assert.equal(retried.note.version, 3);
  assert.equal(retried.note.title, 'B 的修改');
  assert.equal(reader.getSnapshot().notice, null);
});

test('controller adopts a committed create when the response was lost and the same draft is retried', async (t) => {
  const { store } = await withStore(t);
  const workingFetch = storeFetch(store);
  let dropResponse = true;
  const flakyFetch = async (input, init = {}) => {
    const response = await workingFetch(input, init);
    if ((init.method ?? 'GET') === 'POST' && dropResponse) {
      dropResponse = false;
      throw new Error('connection lost after commit');
    }
    return response;
  };
  const controller = x.createController({
    fetchImpl: flakyFetch,
    refreshIntervalMs: 0,
    windowObject: null,
  });
  t.after(() => controller.dispose());
  await controller.start();

  const draft = makeDraft('n-once', { title: '只应保存一次', body: '响应丢失后重试' });
  const first = await controller.saveDraft(draft, { baseVersion: 0 });
  assert.deepEqual(first, { ok: false, reason: 'error' });
  assert.equal(controller.getSnapshot().notes.length, 0);
  assert.equal(controller.getSnapshot().notice.key, 'createError');
  assert.equal((await store.snapshot()).notes.length, 1, 'the Host committed the first request');

  const retried = await controller.saveDraft(draft, { baseVersion: 0 });
  assert.equal(retried.ok, true);
  assert.equal(retried.note.id, 'n-once');
  assert.equal(controller.getSnapshot().notes.length, 1);
  assert.equal(controller.getSnapshot().notice, null);
  assert.equal((await store.snapshot()).notes.length, 1, 'the retry did not create a duplicate');
});

test('controller keeps drafts safe on network errors, retries loading, and blocks a full wall', async (t) => {
  const { store } = await withStore(t);
  const workingFetch = storeFetch(store);
  let failGet = true;
  let failPost = true;
  let calls = 0;
  const flakyFetch = async (input, init = {}) => {
    calls += 1;
    const method = init.method ?? 'GET';
    if (method === 'GET' && failGet) throw new Error('offline');
    if (method === 'POST' && failPost) throw new Error('offline');
    return workingFetch(input, init);
  };
  const controller = x.createController({
    fetchImpl: flakyFetch,
    refreshIntervalMs: 0,
    windowObject: null,
  });
  t.after(() => controller.dispose());

  await controller.start();
  assert.equal(controller.getSnapshot().status, 'error');
  failGet = false;
  await controller.retryLoad();
  assert.equal(controller.getSnapshot().status, 'ready');

  const failed = await controller.saveDraft(makeDraft('n-a'), { baseVersion: 0 });
  assert.deepEqual(failed, { ok: false, reason: 'error' });
  assert.equal(controller.getSnapshot().notes.length, 0);
  assert.equal(controller.getSnapshot().notice.key, 'createError');
  assert.equal(controller.getSnapshot().pending, 0);
  controller.dismissNotice();
  assert.equal(controller.getSnapshot().notice, null);

  failPost = false;
  const created = await controller.saveDraft(makeDraft('n-a'), { baseVersion: 0 });
  assert.equal(created.ok, true);
  assert.equal(await controller.deleteNote('n-a', created.note.version), true);

  for (const [col, row] of [[0, 0], [2, 0], [0, 2], [2, 2]]) {
    const result = await store.saveNote(
      makeDraft(`n-${col}-${row}`, { col, row, w: 2, h: 2, title: '大卡片' }),
      0,
    );
    assert.equal(result.note.w, 2);
  }
  await controller.load();
  const noteCount = controller.getSnapshot().notes.length;
  assert.equal(noteCount, 4);
  const callsBefore = calls;
  const full = await controller.saveDraft(makeDraft('n-rejected'), { baseVersion: 0 });
  assert.deepEqual(full, { ok: false, reason: 'atLimit' });
  assert.equal(controller.getSnapshot().notice.key, 'atLimit');
  assert.equal(controller.getSnapshot().notes.length, noteCount);
  assert.equal(calls, callsBefore, 'a full wall is rejected before calling the Host');
});
