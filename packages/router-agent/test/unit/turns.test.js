import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeTurns } from '../../src/client/turns.js';

test('normalizeTurns keeps valid turns, dedupes the last boundary, sorts and fills fallbacks', () => {
  const turns = normalizeTurns([
    { turn: 3, atSeq: 30, label: '第三', timeLabel: '10:03' },
    { turn: 1, atSeq: 10, label: '旧一', timeLabel: '10:01' },
    { turn: 'bad' },
    { turn: 0 },
    { turn: 1.5 },
    { turn: -2 },
    { turn: 1, atSeq: 11, label: '新一', timeLabel: ' 10:11 ' },
    { turn: 2, atSeq: 20, label: '   ', timeLabel: '' },
    { turn: 4, atSeq: 40, label: '第四', timeLabel: 123 },
  ]);
  assert.deepEqual(turns.map((turn) => turn.turn), [1, 2, 3, 4]);
  assert.equal(turns[0].label, '新一', 'the later boundary for a duplicate turn wins');
  assert.equal(turns[0].atSeq, 11);
  assert.equal(turns[0].timeLabel, '10:11');
  assert.equal(turns[1].label, '第 2 轮', 'an empty label falls back to the turn number');
  assert.equal(turns[1].timeLabel, '', 'a missing time stays empty so the UI hides it');
  assert.equal(turns[2].timeLabel, '10:03');
  assert.equal(turns[3].timeLabel, '', 'a non-string time is ignored');
});

test('normalizeTurns tolerates missing or non-array boundaries', () => {
  assert.deepEqual(normalizeTurns(null), []);
  assert.deepEqual(normalizeTurns(undefined), []);
  assert.deepEqual(normalizeTurns([null, {}, { turn: 2, label: '只有标题' }]), [
    { turn: 2, atSeq: undefined, label: '只有标题', timeLabel: '' },
  ]);
});
