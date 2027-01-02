import assert from 'node:assert/strict';
import test from 'node:test';
import { SAFE_COMPOSER_DEFAULTS, safeComposerDefaults } from '../../src/client/safe-defaults.js';

test('saved auto execution and full access are never restored on project entry', () => {
  const saved = { mode: 'standard', permissions: 'danger-full-access', auto: true };
  assert.deepEqual(safeComposerDefaults(saved), {
    mode: 'standard',
    permissions: 'workspace-write',
    auto: false,
  });
  assert.deepEqual(saved, { mode: 'standard', permissions: 'danger-full-access', auto: true }, 'input is not mutated');
});

test('safe defaults keep plan mode while dropping elevated permissions', () => {
  assert.deepEqual(safeComposerDefaults({ mode: 'plan', permissions: 'danger-full-access', auto: true }), {
    mode: 'plan',
    permissions: 'workspace-write',
    auto: false,
  });
});

test('missing or malformed composer settings fall back to the safe defaults', () => {
  for (const value of [undefined, null, {}, { mode: 'danger', permissions: 'read-only', auto: 'yes' }]) {
    assert.deepEqual(safeComposerDefaults(value), {
      mode: 'standard',
      permissions: 'workspace-write',
      auto: false,
    });
  }
  assert.deepEqual({ ...SAFE_COMPOSER_DEFAULTS }, {
    mode: 'standard',
    permissions: 'workspace-write',
    auto: false,
  });
});

test('safe defaults return a fresh object each time', () => {
  const first = safeComposerDefaults();
  first.auto = true;
  first.permissions = 'danger-full-access';
  assert.equal(safeComposerDefaults().auto, false);
  assert.equal(safeComposerDefaults().permissions, 'workspace-write');
  assert.notEqual(safeComposerDefaults(), safeComposerDefaults());
});
