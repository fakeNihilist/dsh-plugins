/**
 * Load the shipped browser artifact exactly as the browser module loader does.
 *
 * The client is a `window.__ModuleLoader__.load({ id, factory })` script, not
 * an ES module. Tests evaluate that exact file, feed it a real React module
 * (or a stub when only registration is exercised), and return the factory's
 * exports.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const BUNDLE_PATH = join(HERE, '..', 'client.js');

function createReactStub() {
  const refused = (hook) => () => {
    throw new Error(`the registration stub does not render; React.${hook} was called`);
  };
  return {
    createElement: (type, props, ...children) => ({ type, props, children }),
    Fragment: Symbol('Fragment'),
    useState: refused('useState'),
    useEffect: refused('useEffect'),
    useRef: refused('useRef'),
    useSyncExternalStore: refused('useSyncExternalStore'),
  };
}

export function loadBundle(overrides = {}) {
  const source = readFileSync(BUNDLE_PATH, 'utf8');
  const window =
    overrides.windowObject ?? {
      innerWidth: 1440,
      innerHeight: 900,
      ...overrides.window,
    };
  let registration = null;
  window.__ModuleLoader__ = {
    load(entry) {
      registration = entry;
    },
  };

  const evaluate = new Function(
    'window',
    'document',
    'DOMParser',
    'setTimeout',
    'clearTimeout',
    'setInterval',
    'clearInterval',
    'console',
    source,
  );
  evaluate(
    window,
    overrides.document,
    overrides.DOMParser,
    overrides.setTimeout ?? setTimeout,
    overrides.clearTimeout ?? clearTimeout,
    overrides.setInterval ?? setInterval,
    overrides.clearInterval ?? clearInterval,
    overrides.console ?? console,
  );

  if (registration === null) throw new Error('the bundle never registered with the module loader');
  const modules = {
    react: overrides.modules?.react ?? createReactStub(),
    ...overrides.modules,
  };
  const exports = registration.factory((specifier) => {
    if (!(specifier in modules)) {
      throw new Error(`the bundle required an unexpected module: ${specifier}`);
    }
    return modules[specifier];
  });
  return { id: registration.id, exports, window };
}
