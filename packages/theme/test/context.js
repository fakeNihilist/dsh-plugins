/**
 * Shared fake browser Cordis context for the merged theme bundle tests.
 *
 * It records every resource the browser half registers so the three contracts
 * (the palette layer, the eye-care switch, and the light/dark switch) can be
 * checked against one apply.
 */

/** Theme snapshot stub with one resolved scheme. */
export function snapshotOf(colorScheme) {
  return {
    preference: colorScheme,
    fontSizes: { text: 14, code: 11, terminal: 13 },
    fontFamilies: { text: '', code: '', terminal: '' },
    active: { id: colorScheme, colorScheme, tokens: {} },
    themes: [],
    revision: 1,
  };
}

/** Fake browser Cordis context recording registrations, layers, and writes. */
export function createContext(initialScheme = 'dark') {
  const record = {
    effects: [],
    locales: [],
    injections: [],
    registrations: [],
    writes: [],
    layers: [],
    subscriptions: [],
  };
  let snapshot = snapshotOf(initialScheme);
  const ctx = {
    effect(factory, label) {
      record.effects.push({ label, dispose: factory() });
      return () => {};
    },
    locale: {
      register(ns, dicts) {
        record.locales.push({ ns, dicts });
        return () => {};
      },
    },
    slots: {
      inject(key, callback) {
        record.injections.push(key);
        record.registrations.push(callback());
        return () => {};
      },
      register(options, component) {
        return { options, component };
      },
    },
    on(event, listener) {
      record.subscriptions.push({ event, listener });
      return () => {};
    },
    theme: {
      getTheme: () => snapshot,
      setTheme: (id) => {
        record.writes.push(id);
        snapshot = snapshotOf(id);
      },
      overrideTokens(source, tokens) {
        const layer = { source, tokens, active: true };
        record.layers.push(layer);
        return () => {
          layer.active = false;
        };
      },
    },
  };
  return { ctx, record };
}
