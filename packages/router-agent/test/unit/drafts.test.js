import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ATTACHMENT_DRAFT_KEY,
  MAX_DRAFT_ATTACHMENTS,
  readAttachmentDrafts,
  readTaskDrafts,
  TASK_DRAFT_KEY,
  writeAttachmentDrafts,
  writeTaskDrafts,
} from '../../src/client/drafts.js';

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

test('task drafts round-trip per workspace and preserve exact text', () => {
  const storage = memoryStorage();
  const drafts = {
    'D:\\work\\a': '第一行\n  第二行\n',
    'D:\\work\\b': '另一个工作区',
  };
  assert.equal(writeTaskDrafts(drafts, storage), true);
  assert.deepEqual(readTaskDrafts(storage), drafts);
  assert.match(storage.getItem(TASK_DRAFT_KEY), /"version":1/);

  const next = { ...readTaskDrafts(storage), 'D:\\work\\a': '修改后的草稿' };
  assert.equal(writeTaskDrafts(next, storage), true);
  assert.deepEqual(readTaskDrafts(storage), {
    'D:\\work\\a': '修改后的草稿',
    'D:\\work\\b': '另一个工作区',
  });
});

test('clearing the last draft removes storage and invalid values are ignored', () => {
  const storage = memoryStorage();
  writeTaskDrafts({ a: '草稿', b: '', c: 123, constructor: 'bad' }, storage);
  assert.deepEqual(readTaskDrafts(storage), { a: '草稿' });
  writeTaskDrafts({ a: '' }, storage);
  assert.equal(storage.getItem(TASK_DRAFT_KEY), null);
  assert.deepEqual(readTaskDrafts(storage), {});

  storage.setItem(TASK_DRAFT_KEY, '{broken json');
  assert.deepEqual(readTaskDrafts(storage), {});
  storage.setItem(TASK_DRAFT_KEY, JSON.stringify({ version: 99, drafts: { a: '老格式' } }));
  assert.deepEqual(readTaskDrafts(storage), {});
});

test('unavailable browser storage degrades cleanly', () => {
  assert.deepEqual(readTaskDrafts(null), {});
  assert.equal(writeTaskDrafts({ a: 'draft' }, null), false);
  const throwing = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('quota'); },
    removeItem() { throw new Error('denied'); },
  };
  assert.deepEqual(readTaskDrafts(throwing), {});
  assert.equal(writeTaskDrafts({ a: 'draft' }, throwing), false);
  assert.deepEqual(readAttachmentDrafts(throwing), {});
  assert.equal(writeAttachmentDrafts({ a: [{ id: 'file-1', name: 'a.txt', size: 1 }] }, throwing), false);
});

test('attachment drafts round-trip per workspace with display metadata only', () => {
  const storage = memoryStorage();
  const drafts = {
    'D:\\work\\a': [
      { id: 'file-a1', name: '说明.txt', size: 16, type: 'text/plain' },
      { id: 'file-a2', name: '数据.csv', size: 2048, type: '' },
    ],
    'D:\\work\\b': [{ id: 'file-b1', name: '图片.png', size: 32, type: 'image/png' }],
  };
  assert.equal(writeAttachmentDrafts(drafts, storage), true);
  assert.deepEqual(readAttachmentDrafts(storage), drafts);
  assert.match(storage.getItem(ATTACHMENT_DRAFT_KEY), /"version":1/);
  assert.doesNotMatch(storage.getItem(ATTACHMENT_DRAFT_KEY), /createdAt|content|bytes/);

  const next = { ...readAttachmentDrafts(storage), 'D:\\work\\a': [] };
  assert.equal(writeAttachmentDrafts(next, storage), true);
  assert.deepEqual(readAttachmentDrafts(storage), { 'D:\\work\\b': drafts['D:\\work\\b'] });
  writeAttachmentDrafts({ 'D:\\work\\b': [] }, storage);
  assert.equal(storage.getItem(ATTACHMENT_DRAFT_KEY), null);
});

test('attachment drafts reject malformed entries and enforce the per-workspace limit', () => {
  const storage = memoryStorage();
  const many = Array.from({ length: MAX_DRAFT_ATTACHMENTS + 3 }, (_, index) => ({
    id: `file-${index}`,
    name: `文件${index}.txt`,
    size: index,
    type: 'text/plain',
  }));
  writeAttachmentDrafts(
    {
      a: [
        { id: 'bad/id', name: 'bad', size: 1 },
        { id: 'missing-name', name: '  ', size: 1 },
        { id: 'bad-size', name: 'bad', size: -1 },
        { id: 'file-0', name: 'first.txt', size: 10 },
        { id: 'file-0', name: 'duplicate.txt', size: 10 },
        { id: 'file-0', name: 'duplicate-again.txt', size: 10 },
        ...many,
      ],
      b: 'not-an-array',
      c: [{ id: 'file-c', name: 'c.txt', size: 2, type: 42 }],
      constructor: [{ id: 'x', name: 'x', size: 1 }],
    },
    storage,
  );
  const drafts = readAttachmentDrafts(storage);
  assert.equal(drafts.a.length, MAX_DRAFT_ATTACHMENTS);
  assert.equal(drafts.a[0].name, 'first.txt');
  assert.equal(drafts.b, undefined);
  assert.deepEqual(drafts.c, [{ id: 'file-c', name: 'c.txt', size: 2, type: '' }]);
  assert.equal(Object.hasOwn(drafts, 'constructor'), false);

  storage.setItem(ATTACHMENT_DRAFT_KEY, '{broken json');
  assert.deepEqual(readAttachmentDrafts(storage), {});
  storage.setItem(ATTACHMENT_DRAFT_KEY, JSON.stringify({ version: 2, drafts: { a: many } }));
  assert.deepEqual(readAttachmentDrafts(storage), {});
  assert.deepEqual(readAttachmentDrafts(null), {});
  assert.equal(writeAttachmentDrafts({ a: many }, null), false);
});
