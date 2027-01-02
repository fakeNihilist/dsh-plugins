/**
 * Host contract tests: wall validation, durable user-scoped storage, atomic
 * multi-note layout saves, legacy migration, and the authenticated Fetch route.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { apply } from '../index.js';
import {
  DEFAULT_NOTE_COLOR,
  GRID_COLUMNS,
  GRID_ROWS,
  handleNotesRequest,
  isWithinGrid,
  layoutIsValid,
  MAX_BODY_BYTES,
  MAX_BODY_LENGTH,
  MAX_NOTES,
  MAX_TILT,
  MAX_TITLE_LENGTH,
  NotesRequestError,
  NotesStore,
  notesFilePath,
  notesOverlap,
  ROUTE_PATH,
  STORE_VERSION,
  validateNote,
} from '../lib/store.js';

const quietLogger = { warn() {}, error() {} };

function makeNote(id = 'n-a', overrides = {}) {
  return {
    id,
    title: '产品灵感',
    body: '给每个想法，一个落脚的地方。',
    color: '#FFE6A3',
    col: 0,
    row: 0,
    w: 1,
    h: 1,
    tilt: 1.5,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function makeLegacyNote(id, html, index = 0) {
  return {
    id,
    html,
    color: index % 2 === 0 ? '#FFF6BF' : '#DDEEFF',
    x: 100 + index,
    y: 200 + index,
    width: 300,
    height: 330,
    z: index,
    version: 2,
    createdAt: 1000 + index,
    updatedAt: 2000 + index,
  };
}

async function makeStore(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sticky-notes-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const filePath = join(dir, 'notes.json');
  const store = new NotesStore({ filePath, logger: quietLogger, ...options });
  return { dir, filePath, store };
}

function request(method, body) {
  const init = { method, headers: { 'content-type': 'application/json' } };
  if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request(`http://127.0.0.1${ROUTE_PATH}`, init);
}

test('notesFilePath uses DSH_HOME and otherwise defaults under the user home', () => {
  assert.equal(
    notesFilePath({ DSH_HOME: join('/tmp', 'custom-dsh') }, '/unused'),
    join('/tmp', 'custom-dsh', 'storages', 'sticky-wall', 'wall.json'),
  );
  assert.equal(
    notesFilePath({ USERPROFILE: join('/tmp', 'user-home') }, '/unused'),
    join('/tmp', 'user-home', '.dsh', 'storages', 'sticky-wall', 'wall.json'),
  );
  assert.equal(
    notesFilePath({}, join('/tmp', 'fallback-home')),
    join('/tmp', 'fallback-home', '.dsh', 'storages', 'sticky-wall', 'wall.json'),
  );
});

test('validateNote normalizes fields and rejects invalid content, tilt, and footprints', () => {
  const clean = validateNote({
    ...makeNote(),
    color: '#ABCDEF',
    title: '  标题  ',
    body: '第一行\r\n第二行',
    tilt: 2.34,
    extra: 'ignored',
  });
  assert.deepEqual(Object.keys(clean).sort(), [
    'body', 'col', 'color', 'createdAt', 'h', 'id', 'row', 'tilt', 'title', 'updatedAt', 'w',
  ]);
  assert.equal(clean.title, '标题');
  assert.equal(clean.body, '第一行\n第二行');
  assert.equal(clean.color, '#abcdef');
  assert.equal(clean.tilt, 2.3);
  assert.equal('extra' in clean, false);

  const invalid = [
    null,
    [],
    makeNote('bad id'),
    makeNote('n-a', { title: 4 }),
    makeNote('n-a', { body: null }),
    makeNote('n-a', { title: 'x'.repeat(MAX_TITLE_LENGTH + 1) }),
    makeNote('n-a', { body: 'x'.repeat(MAX_BODY_LENGTH + 1) }),
    makeNote('n-a', { color: 'pink' }),
    makeNote('n-a', { tilt: Number.NaN }),
    makeNote('n-a', { tilt: MAX_TILT + 0.1 }),
    makeNote('n-a', { col: -1 }),
    makeNote('n-a', { row: 4 }),
    makeNote('n-a', { w: 0 }),
    makeNote('n-a', { w: 3 }),
    makeNote('n-a', { h: 4 }),
    makeNote('n-a', { col: 3, w: 2 }),
    makeNote('n-a', { row: 3, h: 2 }),
    makeNote('n-a', { col: 0.5 }),
  ];
  for (const input of invalid) {
    assert.throws(
      () => validateNote(input),
      (error) => error instanceof NotesRequestError && error.status === 400,
      `expected rejection for ${JSON.stringify(input)}`,
    );
  }
});

test('layout helpers enforce a strict 4 by 4 wall', () => {
  assert.equal(GRID_COLUMNS * GRID_ROWS, 16);
  assert.equal(MAX_NOTES, 16);
  assert.equal(isWithinGrid(makeNote('n-a', { col: 2, row: 2, w: 2, h: 2 })), true);
  assert.equal(isWithinGrid(makeNote('n-a', { col: 3, row: 0, w: 2, h: 1 })), false);
  assert.equal(isWithinGrid(makeNote('n-a', { col: 0, row: 3, w: 1, h: 2 })), false);
  assert.equal(notesOverlap(makeNote('n-a', { col: 0, row: 0, w: 2, h: 2 }), makeNote('n-b', { col: 1, row: 1 })), true);
  assert.equal(notesOverlap(makeNote('n-a', { col: 0, row: 0, w: 2, h: 1 }), makeNote('n-b', { col: 2, row: 0 })), false);
  assert.equal(layoutIsValid([makeNote('n-a'), makeNote('n-b', { col: 0, row: 0 })]), false);
  assert.equal(layoutIsValid([makeNote('n-a', { w: 2, h: 2 }), makeNote('n-b', { col: 2, row: 0 })]), true);
});

test('notes persist atomically, enforce layout and versions, and reload from disk', async (t) => {
  let tick = 100;
  const { filePath, store } = await makeStore(t, { now: () => ++tick });
  assert.deepEqual(await store.snapshot(), { revision: 0, notes: [] });
  assert.equal(existsSync(filePath), false);

  const first = await store.saveNote(makeNote('n-a'), 0);
  assert.equal(first.revision, 1);
  assert.equal(first.note.version, 1);
  assert.equal(first.note.createdAt, 1000);
  assert.equal(first.note.updatedAt, 101);

  await assert.rejects(
    store.saveNote(makeNote('n-b'), 0),
    (error) => error instanceof NotesRequestError && error.code === 'cell_occupied' && error.status === 409,
  );
  const snapshotAfterReject = await store.snapshot();
  assert.equal(snapshotAfterReject.revision, 1);
  assert.equal(snapshotAfterReject.notes.length, 1);

  const second = await store.saveNote(makeNote('n-b', { col: 1 }), 0);
  assert.equal(second.revision, 2);

  await assert.rejects(
    store.saveNote(makeNote('n-a', { title: '旧版本提交' }), 0),
    (error) => error.code === 'conflict' && error.status === 409 && error.details.note.version === 1,
  );
  const updated = await store.saveNote(makeNote('n-a', { title: '新标题', tilt: -2 }), 1);
  assert.equal(updated.note.version, 2);
  assert.equal(updated.note.createdAt, 1000);
  assert.equal(updated.revision, 3);

  const onDisk = JSON.parse(await readFile(filePath, 'utf8'));
  assert.equal(onDisk.version, STORE_VERSION);
  assert.equal(onDisk.revision, 3);
  assert.equal(onDisk.notes.length, 2);
  assert.equal(onDisk.notes[0].title, '新标题');

  const reloaded = new NotesStore({ filePath, logger: quietLogger });
  assert.deepEqual(await reloaded.snapshot(), await store.snapshot());

  const deleted = await reloaded.deleteNote('n-b', 1);
  assert.deepEqual(deleted, { revision: 4, id: 'n-b', deleted: true });
  assert.equal((await reloaded.deleteNote('n-b', 1)).deleted, false);
  await assert.rejects(
    reloaded.deleteNote('n-a', 1),
    (error) => error.code === 'conflict' && error.details.note.id === 'n-a',
  );
  const fresh = new NotesStore({ filePath, logger: quietLogger });
  assert.equal((await fresh.snapshot()).notes.length, 1);
});

test('saveNotes swaps and resizes cards in one revision and rejects invalid batches atomically', async (t) => {
  let tick = 500;
  const { filePath, store } = await makeStore(t, { now: () => ++tick });
  await store.saveNote(makeNote('n-a', { col: 0, row: 0 }), 0);
  await store.saveNote(makeNote('n-b', { col: 1, row: 0 }), 0);
  const before = await store.snapshot();

  const swapped = await store.saveNotes([
    { note: makeNote('n-a', { col: 1, row: 0 }), baseVersion: 1 },
    { note: makeNote('n-b', { col: 0, row: 0, title: 'B' }), baseVersion: 1 },
  ]);
  assert.equal(swapped.revision, 3);
  assert.equal(swapped.notes.length, 2);
  assert.equal(swapped.notes.every((note) => note.version === 2), true);
  assert.equal(swapped.notes[0].col, 1);
  assert.equal(swapped.notes[1].col, 0);

  const snapshot = await store.snapshot();
  const onDiskBefore = await readFile(filePath, 'utf8');
  await assert.rejects(
    store.saveNotes([
      { note: makeNote('n-a', { col: 0, row: 0 }), baseVersion: 2 },
      { note: makeNote('n-b', { col: 0, row: 0 }), baseVersion: 2 },
    ]),
    (error) => error.code === 'cell_occupied' && error.status === 409,
  );
  assert.deepEqual(await store.snapshot(), snapshot, 'a failed batch leaves memory untouched');
  assert.equal(await readFile(filePath, 'utf8'), onDiskBefore, 'a failed batch leaves disk untouched');

  await assert.rejects(
    store.saveNotes([
      { note: makeNote('n-a', { col: 0, row: 0 }), baseVersion: 2 },
      { note: makeNote('n-b', { col: 1, row: 0 }), baseVersion: 1 },
    ]),
    (error) => error.code === 'conflict' && error.status === 409,
  );
  assert.deepEqual(await store.snapshot(), snapshot);

  await assert.rejects(store.saveNotes([]), (error) => error.code === 'invalid_changes');
  await assert.rejects(
    store.saveNotes([
      { note: makeNote('n-a', { col: 2, row: 0 }), baseVersion: 2 },
      { note: makeNote('n-a', { col: 3, row: 0 }), baseVersion: 2 },
    ]),
    (error) => error.code === 'duplicate_note',
  );
  await assert.rejects(
    store.saveNotes([{ note: makeNote('n-a', { col: 2, row: 0 }), baseVersion: 1 }]),
    (error) => error.code === 'conflict',
  );
  assert.equal(before.notes.length, 2);
});

test('legacy rich-text notes migrate to 1 by 1 wall cards with a byte-for-byte backup', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sticky-notes-legacy-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const filePath = join(dir, 'notes.json');
  const legacy = {
    version: 1,
    revision: 9,
    notes: [
      makeLegacyNote('legacy-a', '<b>第一行</b><p>正文 &amp; 更多</p>', 0),
      makeLegacyNote('legacy-b', '没有换行的内容', 1),
      { ...makeLegacyNote('bad id', 'skip', 2) },
      ...Array.from({ length: 16 }, (_, index) =>
        makeLegacyNote(`legacy-${index + 3}`, `第 ${index + 3} 张`, index + 2),
      ),
    ],
  };
  const original = `${JSON.stringify(legacy, null, 2)}\n`;
  await writeFile(filePath, original, 'utf8');

  const store = new NotesStore({ filePath, logger: quietLogger });
  const snapshot = await store.snapshot();
  assert.equal(snapshot.revision, 9);
  assert.equal(snapshot.notes.length, MAX_NOTES);
  assert.equal(snapshot.notes[0].title, '第一行');
  assert.equal(snapshot.notes[0].body, '正文 & 更多');
  assert.equal(snapshot.notes[0].col, 0);
  assert.equal(snapshot.notes[0].row, 0);
  assert.equal(snapshot.notes[1].title, '没有换行的内容');
  assert.equal(snapshot.notes[1].w, 1);
  assert.equal(snapshot.notes[1].h, 1);
  assert.equal(snapshot.notes[15].col, 3);
  assert.equal(snapshot.notes[15].row, 3);
  assert.equal(snapshot.notes[1].version, 2);
  assert.equal(await readFile(`${filePath}.v1.bak`, 'utf8'), original);
  assert.equal(JSON.parse(await readFile(filePath, 'utf8')).version, 1, 'migration waits for the first write');

  await store.saveNote(makeNote('legacy-a', { title: '第一行', body: '正文 & 更多', col: 0, row: 0 }), 2);
  const migrated = JSON.parse(await readFile(filePath, 'utf8'));
  assert.equal(migrated.version, STORE_VERSION);
  assert.equal(await readFile(`${filePath}.v1.bak`, 'utf8'), original);
  assert.equal((await new NotesStore({ filePath, logger: quietLogger }).snapshot()).notes.length, MAX_NOTES);
});

test('unreadable documents are set aside and malformed v2 records are skipped safely', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sticky-notes-corrupt-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const filePath = join(dir, 'notes.json');
  let now = 777;
  const store = new NotesStore({ filePath, logger: quietLogger, now: () => now++ });
  await writeFile(filePath, '{ not json', 'utf8');
  assert.deepEqual(await store.snapshot(), { revision: 0, notes: [] });
  const names = await readdir(dir);
  assert.equal(names.some((name) => name.startsWith('notes.json.corrupt-')), true);

  await writeFile(
    filePath,
    JSON.stringify({
      version: STORE_VERSION,
      revision: 4,
      notes: [
        makeNote('n-a', { version: 3, title: '保留' }),
        makeNote('n-a', { col: 1, version: 1 }),
        makeNote('n-b', { col: 0, version: 2 }),
        makeNote('n-c', { col: 3, w: 2, version: 1 }),
        { ...makeNote('n-d', { col: 2 }), color: 'not-a-color' },
      ],
    }),
    'utf8',
  );
  const snapshot = await new NotesStore({ filePath, logger: quietLogger }).snapshot();
  assert.equal(snapshot.revision, 4);
  assert.deepEqual(snapshot.notes.map((note) => note.id), ['n-a', 'n-d']);
  assert.equal(snapshot.notes[1].color, DEFAULT_NOTE_COLOR);
});

test('a failed legacy backup or a newer store version stops loading without replacing the file', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sticky-wall-guard-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const longPath = join(dir, `${'w'.repeat(250)}.json`);
  const legacy = JSON.stringify({
    version: 1,
    revision: 2,
    notes: [makeLegacyNote('legacy-a', '<p>第一行</p><p>正文</p>', 0)],
  });
  await writeFile(longPath, legacy, 'utf8');
  const legacyStore = new NotesStore({ filePath: longPath, logger: quietLogger });
  await assert.rejects(legacyStore.snapshot(), 'an unwritable backup must fail the load');
  assert.equal(await readFile(longPath, 'utf8'), legacy);
  await assert.rejects(legacyStore.saveNote(makeNote('n-a'), 0), 'writes stay blocked after a failed backup');
  assert.equal(await readFile(longPath, 'utf8'), legacy);

  const futurePath = join(dir, 'future.json');
  const future = JSON.stringify({ version: 99, revision: 3, notes: [] });
  await writeFile(futurePath, future, 'utf8');
  const futureStore = new NotesStore({ filePath: futurePath, logger: quietLogger });
  await assert.rejects(
    futureStore.snapshot(),
    (error) => error?.code === 'unsupported_store_version',
  );
  assert.equal(await readFile(futurePath, 'utf8'), future);
  assert.equal((await readdir(dir)).some((name) => name.startsWith('future.json.corrupt-')), false);
});

test('the HTTP handler exposes snapshot, single save, batch layout save, delete, and validation errors', async (t) => {
  const { store } = await makeStore(t);
  let response = await handleNotesRequest(store, request('GET'), quietLogger);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { revision: 0, notes: [] });

  response = await handleNotesRequest(
    store,
    request('POST', { op: 'save', note: makeNote('n-a'), baseVersion: 0 }),
    quietLogger,
  );
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.note.version, 1);

  response = await handleNotesRequest(
    store,
    request('POST', {
      op: 'saveMany',
      changes: [
        { note: makeNote('n-a', { col: 1, row: 1, w: 2, h: 2 }), baseVersion: 1 },
        { note: makeNote('n-b', { col: 0, row: 0 }), baseVersion: 0 },
      ],
    }),
    quietLogger,
  );
  assert.equal(response.status, 200);
  const batch = await response.json();
  assert.equal(batch.revision, 2);
  assert.equal(batch.notes.length, 2);
  assert.equal(batch.notes[0].w, 2);

  response = await handleNotesRequest(
    store,
    request('POST', { op: 'saveMany', changes: [{ note: makeNote('n-a', { col: 0 }), baseVersion: 1 }] }),
    quietLogger,
  );
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, 'conflict');

  response = await handleNotesRequest(store, request('POST', { op: 'delete', id: 'n-b', baseVersion: 1 }), quietLogger);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).deleted, true);

  for (const [method, body, status, code] of [
    ['PUT', undefined, 405, 'method_not_allowed'],
    ['POST', '{ broken', 400, 'invalid_json'],
    ['POST', '[]', 400, 'invalid_request'],
    ['POST', { op: 'nope' }, 400, 'invalid_operation'],
    ['POST', { op: 'save', note: makeNote('n-c'), baseVersion: -1 }, 400, 'invalid_base_version'],
    ['POST', { op: 'saveMany', changes: [] }, 400, 'invalid_changes'],
    ['POST', { op: 'delete', id: 'nope' }, 400, 'invalid_base_version'],
    ['POST', 'x'.repeat(MAX_BODY_BYTES + 1), 413, 'payload_too_large'],
  ]) {
    response = await handleNotesRequest(store, request(method, body), quietLogger);
    assert.equal(response.status, status, `${method} ${JSON.stringify(body)?.slice(0, 40)}`);
    assert.equal((await response.json()).error, code);
  }
});

test('the Host apply registers one authenticated route and disposes it with the plugin', async (t) => {
  const { dir } = await makeStore(t);
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = dir;
  t.after(() => {
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
  });
  const registrations = [];
  let cleanup = null;
  const ctx = {
    connection: {
      fetch: {
        register(route) {
          registrations.push(route);
          return () => {};
        },
      },
    },
    effect(fn) {
      cleanup = fn();
    },
  };
  apply(ctx);
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].path, ROUTE_PATH);
  assert.deepEqual(registrations[0].methods, ['GET', 'POST']);
  assert.equal(typeof registrations[0].fetch, 'function');
  const response = await registrations[0].fetch(request('GET'));
  assert.deepEqual(await response.json(), { revision: 0, notes: [] });
  assert.equal(typeof cleanup, 'function');
  cleanup();
});
