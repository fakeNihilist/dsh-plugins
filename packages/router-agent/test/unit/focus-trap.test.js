import assert from 'node:assert/strict';
import test from 'node:test';
import { cycleFocusIndex } from '../../src/client/focus-trap.js';

test('Tab cycles forward and backward inside the dialog, wrapping at both ends', () => {
  assert.equal(cycleFocusIndex(-1, 3, false), 0);
  assert.equal(cycleFocusIndex(-1, 3, true), 2);
  assert.equal(cycleFocusIndex(0, 3, false), 1);
  assert.equal(cycleFocusIndex(1, 3, false), 2);
  assert.equal(cycleFocusIndex(2, 3, false), 0);
  assert.equal(cycleFocusIndex(0, 3, true), 2);
  assert.equal(cycleFocusIndex(2, 3, true), 1);
});

test('empty dialogs and stale indexes fall back safely', () => {
  assert.equal(cycleFocusIndex(-1, 0, false), -1);
  assert.equal(cycleFocusIndex(5, 3, false), 0);
  assert.equal(cycleFocusIndex(5, 3, true), 2);
});
