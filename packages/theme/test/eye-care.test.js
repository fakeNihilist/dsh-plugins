/**
 * Contract tests for the eye-care layer's own button.
 *
 * Eye-care is independent from the light/dark preference: its footer action
 * switches one override layer on and off, the state persists in localStorage,
 * and toggling it never writes the theme preference through the theme service.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { loadBundle } from './load-bundle.js';
import { createContext, snapshotOf } from './context.js';

const STORAGE_KEY = 'dsh-plugin-theme:eye-care';

/** Minimal localStorage stub shared by the tests. */
function createStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => {
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

/** Apply the bundle to a context whose window owns the given storage stub. */
function contextWithStorage(initial) {
  const storage = createStorage(initial);
  const { exports } = loadBundle({ window: { localStorage: storage } });
  const { ctx, record } = createContext();
  exports.apply(ctx);
  const registration = record.registrations.find(({ options }) => options.id === 'theme-eye-care');
  assert.ok(registration, 'the eye-care footer action is missing');
  return { exports, ctx, record, storage, face: registration.options.inject() };
}

const activeLayers = (record) => record.layers.filter((layer) => layer.active);

test('the eye-care action is a separate footer button above the light/dark switch', () => {
  const { record, face } = contextWithStorage();
  assert.deepEqual(record.injections, ['sidebar.footer.action', 'sidebar.footer.action']);
  assert.deepEqual(
    record.registrations.map(({ options }) => options.id),
    ['theme-eye-care', 'theme-toggle'],
  );
  const eyeCare = record.registrations.find(({ options }) => options.id === 'theme-eye-care');
  const toggle = record.registrations.find(({ options }) => options.id === 'theme-toggle');
  assert.equal(eyeCare.options.name, 'sidebar.footer.action');
  assert.equal(eyeCare.options.locale, 'theme');
  assert.equal(typeof eyeCare.component, 'function');
  assert.ok(eyeCare.options.order < toggle.options.order);

  assert.deepEqual(Object.keys(face).sort(), ['getEyeCare', 'setEyeCare', 'subscribeEyeCare']);
  assert.equal(face.getEyeCare(), true);
  assert.equal(activeLayers(record).length, 1);
  assert.equal(activeLayers(record)[0].source, 'dsh-plugin-theme');
});

test('turning eye-care off removes the layer and restoring it does not touch the theme preference', () => {
  const { record, storage, face } = contextWithStorage();
  const changes = [];
  const unsubscribe = face.subscribeEyeCare((enabled) => changes.push(enabled));
  assert.equal(typeof unsubscribe, 'function');

  face.setEyeCare(false);
  assert.equal(face.getEyeCare(), false);
  assert.equal(activeLayers(record).length, 0);
  assert.equal(storage.getItem(STORAGE_KEY), 'off');
  assert.deepEqual(record.writes, [], 'eye-care must not call setTheme');
  assert.deepEqual(changes, [false]);

  face.setEyeCare(true);
  assert.equal(face.getEyeCare(), true);
  assert.equal(activeLayers(record).length, 1);
  assert.equal(storage.getItem(STORAGE_KEY), 'on');
  assert.deepEqual(record.writes, []);
  assert.deepEqual(changes, [false, true]);

  unsubscribe();
  face.setEyeCare(false);
  assert.deepEqual(changes, [false, true], 'unsubscribed listeners are not called');
  assert.equal(activeLayers(record).length, 0);
});

test('a stored off preference starts with the palette layer absent', () => {
  const { record, storage, face } = contextWithStorage({ [STORAGE_KEY]: 'off' });
  assert.equal(face.getEyeCare(), false);
  assert.equal(activeLayers(record).length, 0);
  assert.deepEqual(record.writes, []);
  assert.equal(record.registrations.length, 2, 'both buttons stay available without the layer');

  face.setEyeCare(true);
  assert.equal(activeLayers(record).length, 1);
  assert.equal(storage.getItem(STORAGE_KEY), 'on');
});

test('plugin teardown disposes the active eye-care palette layer', () => {
  const { record } = contextWithStorage();
  assert.equal(activeLayers(record).length, 1);
  const effect = record.effects.find(({ label }) => /eye-care token layer/.test(label));
  assert.ok(effect, 'the palette layer must be owned by a Cordis effect');
  effect.dispose();
  assert.equal(activeLayers(record).length, 0);
});

test('a storage failure does not prevent the in-page eye-care switch', () => {
  const storage = {
    getItem() {
      throw new Error('storage blocked');
    },
    setItem() {
      throw new Error('storage blocked');
    },
  };
  const { exports } = loadBundle({ window: { localStorage: storage } });
  const { ctx, record } = createContext();
  exports.apply(ctx);
  const registration = record.registrations.find(({ options }) => options.id === 'theme-eye-care');
  const face = registration.options.inject();

  assert.equal(face.getEyeCare(), true);
  assert.equal(activeLayers(record).length, 1);
  assert.doesNotThrow(() => face.setEyeCare(false));
  assert.equal(face.getEyeCare(), false);
  assert.equal(activeLayers(record).length, 0);
});

test('both footer actions share the row instead of each taking its whole width', () => {
  const staticReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    Fragment: Symbol('Fragment'),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
  };
  const { exports } = loadBundle({ modules: { react: staticReact } });
  const { EyeCareToggle, ThemeToggle } = exports.__internals;
  const noop = () => {};
  const eyeCare = (wide) =>
    EyeCareToggle({
      wide,
      getEyeCare: () => true,
      setEyeCare: noop,
      subscribeEyeCare: () => noop,
    });
  const toggle = (wide) =>
    ThemeToggle({
      wide,
      getTheme: () => snapshotOf('dark'),
      setTheme: noop,
      subscribeTheme: () => noop,
    });

  for (const tree of [eyeCare(true), toggle(true)]) {
    assert.equal(tree.props.style.width, 'auto');
    assert.equal(tree.props.style.flex, '1 1 0');
  }
  for (const tree of [eyeCare(false), toggle(false)]) {
    assert.equal(tree.props.style.width, 28);
    assert.equal(tree.props.style.flex, 'none');
  }
  assert.equal(eyeCare(true).props['aria-pressed'], true);
  assert.equal(exports.__internals.zh.eyeCare, '护眼');
  // Both footer actions must share the same button chrome and label layout;
  // only the icon (slashed eye off) changes with the eye-care state.
  assert.deepEqual(eyeCare(true).props.style, toggle(true).props.style);
  assert.deepEqual(eyeCare(false).props.style, toggle(false).props.style);
  assert.deepEqual(eyeCare(true).children[1].props.style, toggle(true).children[1].props.style);
  // The eye icon is the only state cue: icon + label in the wide row, icon alone in the rail.
  assert.deepEqual(
    eyeCare(true).children.filter(Boolean).map((child) => child.type),
    [exports.__internals.EyeIcon, 'span'],
  );
  assert.deepEqual(
    eyeCare(false).children.filter(Boolean).map((child) => child.type),
    [exports.__internals.EyeIcon],
  );
});
