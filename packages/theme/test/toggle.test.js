/**
 * Contract tests for the quick-switch half of the merged theme bundle.
 *
 * A quick switch is three promises: it renders into the additive sidebar footer
 * seat (not over the account menu's own occupant), it computes the opposite
 * preference from the *resolved* scheme, and it writes only through the theme
 * service's preference entry instead of touching storage itself.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadBundle } from './load-bundle.js';
import { createContext, snapshotOf } from './context.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = join(HERE, '..');
const readJson = (path) => JSON.parse(readFileSync(join(PACKAGE_ROOT, path), 'utf8'));

test('the bundle registers under the package name the Host serves', () => {
  const { id } = loadBundle();
  assert.equal(id, 'dsh-plugin-theme');
});

test('the client half injects exactly the services it uses', () => {
  const { exports } = loadBundle();
  assert.deepEqual(exports.inject, ['slots', 'locale', 'theme']);
  assert.equal(typeof exports.apply, 'function');
});

test('apply registers dictionaries, the palette layer, and two independent footer actions', () => {
  const { exports } = loadBundle();
  const { ctx, record } = createContext();
  exports.apply(ctx);

  assert.equal(record.locales.length, 1);
  assert.equal(record.locales[0].ns, 'theme');
  assert.ok(record.effects.some((effect) => /dictionaries/.test(effect.label)));
  assert.equal(record.layers.length, 1);
  assert.equal(record.layers[0].source, 'dsh-plugin-theme');
  assert.ok(record.effects.some((effect) => /token layer/.test(effect.label)));

  assert.deepEqual(record.injections, ['sidebar.footer.action', 'sidebar.footer.action']);
  assert.deepEqual(record.registrations.map(({ options }) => options.id), [
    'theme-eye-care',
    'theme-toggle',
  ]);
  const { options, component } = record.registrations.find(
    ({ options }) => options.id === 'theme-toggle',
  );
  assert.equal(options.name, 'sidebar.footer.action');
  assert.equal(options.id, 'theme-toggle');
  assert.equal(options.order, 20);
  assert.equal(options.locale, 'theme');
  assert.equal(typeof component, 'function');
  assert.equal(typeof options.inject, 'function');
  assert.ok(record.registrations[0].options.order < options.order);
});

test('the inject face exposes the theme read, write, and subscription', () => {
  const { exports } = loadBundle();
  const writes = [];
  const subscriptions = [];
  let capturedOptions = null;
  const ctx = {
    effect: () => () => {},
    locale: { register: () => () => {} },
    slots: {
      inject(key, callback) {
        callback();
      },
      register(options) {
        if (options.id === 'theme-toggle') capturedOptions = options;
        return () => {};
      },
    },
    on(event, listener) {
      subscriptions.push({ event, listener });
      return () => {};
    },
    theme: {
      getTheme: () => snapshotOf('dark'),
      setTheme: (id) => writes.push(id),
      overrideTokens: () => () => {},
    },
  };
  exports.apply(ctx);

  const face = capturedOptions.inject();
  assert.equal(typeof face.getTheme, 'function');
  assert.equal(typeof face.setTheme, 'function');
  assert.equal(typeof face.subscribeTheme, 'function');
  assert.equal(face.getTheme().active.colorScheme, 'dark');
  face.setTheme('light');
  assert.deepEqual(writes, ['light']);
  // The subscription targets the documented event and returns a disposer.
  const dispose = face.subscribeTheme(() => {});
  assert.equal(typeof dispose, 'function');
  assert.deepEqual(subscriptions.map(({ event }) => event), ['theme/change']);
});

test('a click always asks for the opposite fixed preference', () => {
  const { exports } = loadBundle();
  const { nextPreference } = exports.__internals;
  assert.equal(nextPreference('dark'), 'light');
  assert.equal(nextPreference('light'), 'dark');
  assert.equal(nextPreference(undefined), 'dark');
});

test('both locale dictionaries carry the same complete key set', () => {
  const { exports } = loadBundle();
  const { zh, en } = exports.__internals;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  for (const [key, value] of Object.entries(zh)) {
    assert.ok(value.length > 0, `zh.${key} is empty`);
    assert.ok(en[key].length > 0, `en.${key} is empty`);
  }
  assert.equal(zh.switchToLight, '切换到浅色');
  assert.equal(zh.switchToDark, '切换到深色');
});

test('the plugin manifest wires the bundle the Host expects', () => {
  const manifest = readJson('package.json');
  assert.equal(manifest.name, 'dsh-plugin-theme');
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.equal(manifest.dsh.client.immediately, true);
  assert.deepEqual(manifest.dsh.client.inject, [
    '@deepseek-ai/dsh-client-ui-theme',
    '@deepseek-ai/dsh-client-ui-sidebar',
    '@deepseek-ai/dsh-client-locale',
  ]);
  assert.match(readFileSync(join(PACKAGE_ROOT, 'cordis.patch.yml'), 'utf8'), /id: theme\b/);
});

test('the bundle ships display metadata and an original icon', () => {
  for (const locale of ['zh', 'en']) {
    const dict = readJson(`locale/${locale}.json`);
    assert.ok(dict.meta.title.trim().length > 0, `${locale} title is empty`);
    assert.ok(dict.meta.description.trim().length > 0, `${locale} description is empty`);
  }
  const icon = readFileSync(join(PACKAGE_ROOT, 'icon.svg'), 'utf8');
  assert.match(icon, /^<svg[\s>]/);
  assert.match(icon, /viewBox="0 0 64 64"/);
  assert.equal(readJson('package.json').icon, './icon.svg');
});
