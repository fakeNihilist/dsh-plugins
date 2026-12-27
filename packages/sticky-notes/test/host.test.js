/**
 * Host contract tests: validation, durable user-scoped storage, and the
 * owner-authenticated Fetch handler registered behind `ctx.connection.fetch`.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { apply } from '../index.js';
import {
  handleNotesRequest,
  MAX_BODY_BYTES,
  MAX_HTML_LENGTH,
  MAX_NOTES,
  NotesRequestError,
  NotesStore,
  notesFilePath,
  ROUTE_PATH,
  STORE_VERSION,
  validateNote,
} from '../lib/store.js';

function makeNote(id = 'n-a', overrides = {}) {
  return {
    id,
    html: '<b>hello</b>',
    color: '#FFF6BF',
    x: 120,
    y: 140,
    width: 300,
    height: 330,
    z: 0,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

async function makeStore(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sticky-notes-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const filePath = join(dir, 'notes.json');
  const store = new NotesStore({ filePath, ...options });
  return { dir, filePath, store };
}

function request(method, body) {
  const init = { method, headers: { "content-type": "application/json" } };
  if (body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
  return new Request(`http://127.0.0.1${ROUTE_PATH}`, init);
}

test('notesFilePath uses DSH_HOME and otherwise defaults under the user home', () => {
  assert.equal(
    notesFilePath({ DSH_HOME: join('/tmp', 'custom-dsh') }, '/unused'),
    join('/tmp', 'custom-dsh', 'storages', 'sticky-notes', 'notes.json'),
  );
  assert.equal(
    notesFilePath({ USERPROFILE: join('/tmp', 'user-home') }, '/unused'),
    join('/tmp', 'user-home', '.dsh', 'storages', 'sticky-notes', 'notes.json'),
  );
  assert.equal(
    notesFilePath({}, join('/tmp', 'fallback-home')),
    join('/tmp', 'fallback-home', '.dsh', 'storages', 'sticky-notes', 'notes.json'),
  );
});

test('validateNote strips unknown fields, lowercases colors, rounds coordinates, and rejects invalid shapes', () => {
  const clean = validateNote({
    ...makeNote(),
    color: '#ABCDEF',
    x: 12.6,
    y: 40.2,
    extra: 'ignored',
  });
  assert.deepEqual(Object.keys(clean).sort(), [
    'color', 'createdAt', 'height', 'html', 'id', 'updatedAt', 'width', 'x', 'y', 'z',
  ]);
  assert.equal(clean.color, '#abcdef');
  assert.equal(clean.x, 13);
  assert.equal(clean.y, 40);
  assert.equal('extra' in clean, false);

  const invalid = [
    null,
    [],
    makeNote('bad id'),
    makeNote('n-a', { html: 4 }),
    makeNote('n-a', { html: 'x'.repeat(MAX_HTML_LENGTH + 1) }),
    makeNote('n-a', { color: 'pink' }),
    makeNote('n-a', { x: Number.NaN }),
    makeNote('n-a', { y: Infinity }),
    makeNote('n-a', { width: 239 }),
    makeNote('n-a', { height: 641 }),
    makeNote('n-a', { z: -1 }),
    makeNote('n-a', { z: 1.5 }),
  ];
  for (const input of invalid) {
    assert.throws(() => validateNote(input), (error) => error instanceof NotesRequestError && error.status === 400);
  }
});

test('notes persist atomically, reload in another store instance, and keep stable creation order with explicit z', async (t) => {
  let tick = 100;
  const { dir, filePath, store } = await makeStore(t, { now: () => ++tick });
  assert.deepEqual(await store.snapshot(), { revision: 0, notes: [] });
  assert.equal(existsSync(filePath), false);

  const first = await store.saveNote(makeNote('n-a'), 0);
  assert.equal(first.revision, 1);
  assert.equal(first.note.createdAt, 1000);
  assert.equal(first.note.updatedAt, 101);
  assert.equal(first.note.version, 1);
  const second = await store.saveNote(makeNote('n-b', { html: 'second', z: 1 }), 0);
  assert.equal(second.revision, 2);
  assert.equal(second.note.version, 1);
  const updated = await store.saveNote(makeNote('n-a', { html: '<i>edited</i>', z: 2 }), 1);
  assert.equal(updated.revision, 3);
  assert.equal(updated.note.createdAt, 1000);
  assert.equal(updated.note.updatedAt, 103);
  assert.equal(updated.note.version, 2);

  const onDisk = JSON.parse(await readFile(filePath, 'utf8'));
  assert.equal(onDisk.version, STORE_VERSION);
  assert.equal(onDisk.revision, 3);
  assert.deepEqual(onDisk.notes.map((note) => note.id), ['n-a', 'n-b']);
  assert.equal(onDisk.notes[0].html, '<i>edited</i>');
  assert.equal(onDisk.notes[0].z, 2);
  assert.equal(onDisk.notes[0].version, 2);
  assert.deepEqual(await readdir(dir), ['notes.json'], 'temporary files are renamed away');

  const reopened = new NotesStore({ filePath });
  assert.deepEqual(await reopened.snapshot(), {
    revision: 3,
    notes: [
      {
        id: 'n-a', html: '<i>edited</i>', color: '#fff6bf', x: 120, y: 140,
        width: 300, height: 330, z: 2, version: 2, createdAt: 1000, updatedAt: 103,
      },
      {
        id: 'n-b', html: 'second', color: '#fff6bf', x: 120, y: 140,
        width: 300, height: 330, z: 1, version: 1, createdAt: 1000, updatedAt: 102,
      },
    ],
  });

  // Mutating a returned snapshot must not mutate the store's own state.
  const snapshot = await reopened.snapshot();
  snapshot.notes[0].html = 'changed outside';
  assert.equal((await reopened.snapshot()).notes[0].html, '<i>edited</i>');
});

test('updates replace in place, z controls stacking, and delete is version-checked, durable, and idempotent', async (t) => {
  const { store } = await makeStore(t);
  await store.saveNote(makeNote('n-a'), 0);
  await store.saveNote(makeNote('n-b', { z: 1 }), 0);
  await store.saveNote(makeNote('n-a', { color: '#DDF3E3', z: 2 }), 1);
  let snapshot = await store.snapshot();
  assert.deepEqual(snapshot.notes.map((note) => note.id), ['n-a', 'n-b']);
  assert.equal(snapshot.notes[0].color, '#ddf3e3');
  assert.equal(snapshot.notes[0].z, 2);
  assert.equal(snapshot.notes[0].version, 2);

  await assert.rejects(
    () => store.deleteNote('n-b', 0),
    (error) =>
      error instanceof NotesRequestError &&
      error.status === 409 &&
      error.code === 'conflict' &&
      error.details.note.version === 1,
  );
  const removed = await store.deleteNote('n-b', 1);
  assert.deepEqual(removed, { revision: 4, id: 'n-b', deleted: true });
  snapshot = await store.snapshot();
  assert.deepEqual(snapshot.notes.map((note) => note.id), ['n-a']);
  assert.equal(snapshot.revision, 4);

  const again = await store.deleteNote('n-b', 1);
  assert.deepEqual(again, { revision: 4, id: 'n-b', deleted: false });
  await assert.rejects(() => store.deleteNote('bad id'), (error) => error.status === 400);
  await assert.rejects(() => store.deleteNote('n-a', -1), (error) => error.code === 'invalid_base_version');
});

test('the store enforces its note limit and keeps memory unchanged when persistence fails', async (t) => {
  const { store } = await makeStore(t);
  for (let index = 0; index < MAX_NOTES; index += 1) {
    await store.saveNote(makeNote(`n-${index}`), 0);
  }
  await assert.rejects(
    () => store.saveNote(makeNote('n-overflow'), 0),
    (error) => error instanceof NotesRequestError && error.status === 409 && error.code === 'too_many_notes',
  );
  assert.equal((await store.snapshot()).notes.length, MAX_NOTES);

  const failing = await makeStore(t);
  failing.store.persist = async () => {
    throw new Error('disk full');
  };
  await assert.rejects(() => failing.store.saveNote(makeNote('n-a'), 0), /disk full/);
  assert.deepEqual(await failing.store.snapshot(), { revision: 0, notes: [] });
});

test('corrupt or unsupported files are set aside, never silently overwritten', async (t) => {
  const first = await makeStore(t, { now: () => 5000 });
  await writeFile(first.filePath, '{not json', 'utf8');
  assert.deepEqual(await first.store.snapshot(), { revision: 0, notes: [] });
  assert.equal(existsSync(first.filePath), false);
  assert.equal(await readFile(`${first.filePath}.corrupt-5000`, 'utf8'), '{not json');

  const second = await makeStore(t, { now: () => 6000 });
  await writeFile(second.filePath, JSON.stringify({ version: 99, revision: 4, notes: [] }), 'utf8');
  assert.deepEqual(await second.store.snapshot(), { revision: 0, notes: [] });
  assert.equal(existsSync(`${second.filePath}.corrupt-6000`), true);

  const third = await makeStore(t);
  await writeFile(third.filePath, JSON.stringify({
    version: 1,
    revision: 7,
    notes: [makeNote('n-a'), makeNote('bad id'), makeNote('n-a', { html: 'duplicate' }), null],
  }), 'utf8');
  const loaded = await third.store.snapshot();
  assert.equal(loaded.revision, 7);
  assert.equal(loaded.notes.length, 1);
  assert.equal(loaded.notes[0].id, 'n-a');
});

test('handleNotesRequest validates versions, returns conflicts with the remote note, and maps failures', async (t) => {
  const { store } = await makeStore(t);
  const get = await handleNotesRequest(store, request('GET'));
  assert.equal(get.status, 200);
  assert.equal(get.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await get.json(), { revision: 0, notes: [] });

  const save = await handleNotesRequest(store, request('POST', {
    op: 'save',
    note: makeNote('n-a'),
    baseVersion: 0,
  }));
  assert.equal(save.status, 200);
  const savedBody = await save.json();
  assert.equal(savedBody.revision, 1);
  assert.equal(savedBody.note.version, 1);

  const missingVersion = await handleNotesRequest(store, request('POST', {
    op: 'save',
    note: makeNote('n-a'),
  }));
  assert.equal(missingVersion.status, 400);
  assert.deepEqual(await missingVersion.json(), { error: 'invalid_base_version' });

  const conflictSave = await handleNotesRequest(store, request('POST', {
    op: 'save',
    note: makeNote('n-a', { html: 'stale local draft', color: '#fce2ea', z: 4 }),
    baseVersion: 0,
  }));
  assert.equal(conflictSave.status, 409);
  const conflictSaveBody = await conflictSave.json();
  assert.equal(conflictSaveBody.error, 'conflict');
  assert.equal(conflictSaveBody.revision, 1);
  assert.equal(conflictSaveBody.note.version, 1);
  assert.equal(conflictSaveBody.note.html, '<b>hello</b>');

  const updated = await handleNotesRequest(store, request('POST', {
    op: 'save',
    note: makeNote('n-a', { html: 'newer text', color: '#ddf3e3', z: 4 }),
    baseVersion: 1,
  }));
  assert.equal(updated.status, 200);
  const updatedBody = await updated.json();
  assert.equal(updatedBody.revision, 2);
  assert.equal(updatedBody.note.version, 2);
  assert.equal(updatedBody.note.html, 'newer text');
  assert.equal(updatedBody.note.color, '#ddf3e3');

  const invalidJson = await handleNotesRequest(store, request('POST', '{bad'));
  assert.equal(invalidJson.status, 400);
  assert.deepEqual(await invalidJson.json(), { error: 'invalid_json' });

  const invalidOp = await handleNotesRequest(store, request('POST', { op: 'rename' }));
  assert.equal(invalidOp.status, 400);
  assert.deepEqual(await invalidOp.json(), { error: 'invalid_operation' });

  const invalidNote = await handleNotesRequest(store, request('POST', {
    op: 'save',
    note: makeNote('n-a', { color: 'yellow' }),
    baseVersion: 2,
  }));
  assert.equal(invalidNote.status, 400);
  assert.deepEqual(await invalidNote.json(), { error: 'invalid_note_color' });

  const tooLong = await handleNotesRequest(store, request('POST', {
    op: 'save',
    note: makeNote('n-long', { html: 'x'.repeat(MAX_HTML_LENGTH + 1) }),
    baseVersion: 0,
  }));
  assert.equal(tooLong.status, 400);
  assert.deepEqual(await tooLong.json(), { error: 'note_too_long' });

  const oversized = await handleNotesRequest(store, request('POST', 'x'.repeat(MAX_BODY_BYTES + 1)));
  assert.equal(oversized.status, 413);
  assert.deepEqual(await oversized.json(), { error: 'payload_too_large' });

  const method = await handleNotesRequest(store, request('PUT', {}));
  assert.equal(method.status, 405);
  assert.deepEqual(await method.json(), { error: 'method_not_allowed' });

  const staleDelete = await handleNotesRequest(store, request('POST', {
    op: 'delete',
    id: 'n-a',
    baseVersion: 0,
  }));
  assert.equal(staleDelete.status, 409);
  const staleDeleteBody = await staleDelete.json();
  assert.equal(staleDeleteBody.error, 'conflict');
  assert.equal(staleDeleteBody.note.version, 2);
  assert.equal(staleDeleteBody.note.html, 'newer text');

  const remove = await handleNotesRequest(store, request('POST', {
    op: 'delete',
    id: 'n-a',
    baseVersion: 2,
  }));
  assert.equal(remove.status, 200);
  const removedBody = await remove.json();
  assert.equal(removedBody.deleted, true);
  assert.equal(removedBody.revision, 3);

  const broken = {
    snapshot: async () => {
      throw new Error('storage offline');
    },
  };
  const errors = [];
  const failed = await handleNotesRequest(broken, request('GET'), { error: (...args) => errors.push(args) });
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), { error: 'internal_error' });
  assert.equal(errors.length, 1);
});

test('apply registers one owner-authenticated buffered route with a disposer', () => {
  const effects = [];
  let route = null;
  let disposed = 0;
  const ctx = {
    effect(factory, label) {
      const cleanup = factory();
      effects.push({ label, cleanup });
      return cleanup;
    },
    connection: {
      fetch: {
        register(candidate) {
          route = candidate;
          return () => {
            disposed += 1;
          };
        },
      },
    },
  };
  apply(ctx);
  assert.equal(route.path, ROUTE_PATH);
  assert.deepEqual(route.methods, ['GET', 'POST']);
  assert.equal(route.requestBody, 'buffered');
  assert.equal(typeof route.fetch, 'function');
  assert.equal(effects.length, 1);
  assert.equal(effects[0].label, 'sticky-notes: storage route');
  effects[0].cleanup();
  assert.equal(disposed, 1);
});
