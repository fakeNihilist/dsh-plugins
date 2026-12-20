/**
 * Loader for the shipped browser bundle.
 *
 * The browser artifact registers a lazy factory with
 * `window.__ModuleLoader__.load({ id, factory })` and is not an ES module.
 * Tests evaluate that exact file with a minimal React stub, then call the
 * factory the same way the real loader does.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const BUNDLE_PATH = join(HERE, "..", "client.js");

function createReactStub() {
  const refused = (hook) => () => {
    throw new Error(`the Node stub does not render; React.${hook} was called`);
  };
  return {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useSyncExternalStore: refused("useSyncExternalStore"),
    useEffect: refused("useEffect"),
    useRef: refused("useRef"),
  };
}

/** Evaluate client.js and return its registration id, exports, and window. */
export function loadBundle(overrides = {}) {
  const source = readFileSync(BUNDLE_PATH, "utf8");
  let registration = null;
  const window = { ...overrides.window };
  window.__ModuleLoader__ = {
    load(entry) {
      registration = entry;
    },
  };
  const evaluate = new Function("window", "console", source);
  evaluate(window, overrides.console ?? console);
  if (registration === null) {
    throw new Error("the bundle never registered with window.__ModuleLoader__");
  }
  const modules = {
    react: createReactStub(),
    "react-dom": {
      createPortal: (node, container) => ({ type: "portal", node, container }),
    },
    ...overrides.modules,
  };
  const exports = registration.factory((specifier) => {
    if (!(specifier in modules)) {
      throw new Error(`the bundle required an unexpected module: "${specifier}"`);
    }
    return modules[specifier];
  });
  return { id: registration.id, exports, window };
}
