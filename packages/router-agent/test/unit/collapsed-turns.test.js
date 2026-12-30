import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COLLAPSED_TURNS_KEY,
  MAX_COLLAPSED_SESSIONS,
  readCollapsedTurns,
  writeCollapsedTurns,
} from '../../src/client/collapsed-turns.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
  };
}

test('collapsed turns round-trip per workspace and survive other workspaces', () => {
  const storage = memoryStorage();
  const projects = {
    'D:\\work\\a': ['session-a1', 'session-a2'],
    'D:\\work\\b': ['session-b1'],
  };
  assert.equal(writeCollapsedTurns(projects, storage), true);
  assert.deepEqual(readCollapsedTurns(storage), projects);
  assert.match(storage.getItem(COLLAPSED_TURNS_KEY), /"version":1/);

  writeCollapsedTurns({ ...readCollapsedTurns(storage), 'D:\\work\\a': ['session-a2'] }, storage);
  assert.deepEqual(readCollapsedTurns(storage), {
    'D:\\work\\a': ['session-a2'],
    'D:\\work\\b': ['session-b1'],
  });
  writeCollapsedTurns({ 'D:\\work\\a': [] }, storage);
  assert.equal(storage.getItem(COLLAPSED_TURNS_KEY), null);
  assert.deepEqual(readCollapsedTurns(storage), {});
});

test('invalid collapsed entries and unsafe workspace keys are dropped', () => {
  const storage = memoryStorage();
  const many = Array.from({ length: MAX_COLLAPSED_SESSIONS + 4 }, (_, index) => `session-${index}`);
  writeCollapsedTurns(
    Object.fromEntries([
      ['ok', ['a', 'a', '', 42, null, 'x'.repeat(257), 'b']],
      ['bad-shape', 'not-an-array'],
      ['__proto__', ['bad']],
      ['constructor', ['bad']],
      ['long', many],
    ]),
    storage,
  );
  const restored = readCollapsedTurns(storage);
  assert.deepEqual(restored.ok, ['a', 'b']);
  assert.equal(restored['bad-shape'], undefined);
  assert.equal(Object.hasOwn(restored, '__proto__'), false);
  assert.equal(Object.hasOwn(restored, 'constructor'), false);
  assert.equal(restored.long.length, MAX_COLLAPSED_SESSIONS);
});

test('collapsed-turn storage degrades cleanly when unavailable or corrupted', () => {
  assert.deepEqual(readCollapsedTurns(null), {});
  assert.equal(writeCollapsedTurns({ a: ['s1'] }, null), false);
  const throwing = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('quota'); },
    removeItem() { throw new Error('denied'); },
  };
  assert.deepEqual(readCollapsedTurns(throwing), {});
  assert.equal(writeCollapsedTurns({ a: ['s1'] }, throwing), false);

  const storage = memoryStorage();
  storage.setItem(COLLAPSED_TURNS_KEY, '{broken json');
  assert.deepEqual(readCollapsedTurns(storage), {});
  storage.setItem(COLLAPSED_TURNS_KEY, JSON.stringify({ version: 2, projects: { a: ['s1'] } }));
  assert.deepEqual(readCollapsedTurns(storage), {});
});
