import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { loadBundle } from "./load-bundle.js";

const bundle = loadBundle();
const I = bundle.exports.__internals;

const BASE_NOW = 1_800_000_000_000;
const PAIR_URL =
  "http://192.168.1.50:3443/mobile-access/pair#token=one-time-secret-token-value";
const QR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';

/** Deterministic scheduler for controller-owned countdown/copy timers. */
function createFakeClock(initial = BASE_NOW) {
  let now = initial;
  let nextId = 1;
  const timeouts = new Map();
  const intervals = new Map();
  return {
    now: () => now,
    setTimeout(callback, delay) {
      const id = nextId++;
      timeouts.set(id, { callback, at: now + delay });
      return id;
    },
    clearTimeout(id) {
      timeouts.delete(id);
    },
    setInterval(callback, delay) {
      const id = nextId++;
      intervals.set(id, { callback, delay });
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    advance(milliseconds) {
      now += milliseconds;
      for (const [id, entry] of [...timeouts]) {
        if (entry.at <= now) {
          timeouts.delete(id);
          entry.callback();
        }
      }
      for (const entry of [...intervals.values()]) entry.callback();
    },
    jump(milliseconds) {
      now += milliseconds;
    },
    counts() {
      return { timeouts: timeouts.size, intervals: intervals.size };
    },
  };
}

function jsonResponse(status, body) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return text;
    },
  };
}

function pairingPayload(overrides = {}) {
  return {
    token: "must-not-be-used-by-the-view",
    pairUrl: PAIR_URL,
    qrSvg: QR_SVG,
    expiresAt: BASE_NOW + 120_000,
    ...overrides,
  };
}

function readyHandlers(payload = pairingPayload(), now = BASE_NOW) {
  return [jsonResponse(201, pairingPayload({ expiresAt: now + 120_000, ...payload }))];
}

function createRig(handlers, options = {}) {
  const clock = createFakeClock(options.now ?? BASE_NOW);
  const calls = [];
  const fetch = async (path, init) => {
    calls.push({ path, init });
    const handler = handlers.shift();
    if (handler === undefined) throw new Error(`unexpected request: ${init?.method} ${path}`);
    return typeof handler === "function" ? handler(path, init) : handler;
  };
  const controller = I.createController({
    fetch,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    requestTimeoutMs: options.requestTimeoutMs ?? 2000,
    writeClipboard: options.writeClipboard ?? (async () => {}),
    cancelPairing: options.cancelPairing ?? (async () => {}),
  });
  return { controller, calls, clock };
}

test("bundle registers the plugin client and has no dsh-mobile API dependency", () => {
  assert.equal(bundle.id, "dsh-plugin-mobile-quick");
  assert.deepEqual(bundle.exports.inject, ["slots", "locale"]);
  assert.equal(typeof bundle.exports.apply, "function");
  assert.equal("dsh-mobile" in bundle.exports, false);
  const source = readFileSync(new URL("../client.js", import.meta.url), "utf8");
  assert.equal(source.includes("/api/mobile-access"), false);
  assert.equal(source.includes("dsh-mobile"), false);
  assert.deepEqual(I.API, {
    open: "/api/mobile-quick.open",
    cancel: "/api/mobile-quick.cancel",
  });
});

test("one click asks the plugin Host to generate link, QR, and expiry together", async () => {
  const { controller, calls } = createRig(readyHandlers());
  assert.equal(controller.getSnapshot().open, false);
  const pending = controller.trigger();
  const loading = controller.getSnapshot();
  assert.equal(loading.open, true);
  assert.equal(loading.status, "loading");
  assert.equal(loading.stage, "generating");
  assert.equal(loading.link, "");
  await pending;

  const state = controller.getSnapshot();
  assert.equal(state.status, "ready");
  assert.equal(state.link, PAIR_URL);
  assert.equal(state.qrSvg, QR_SVG);
  assert.equal(state.expiresAt, BASE_NOW + 120_000);
  assert.equal(state.open, true);
  assert.equal("token" in state, false);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/api/mobile-quick.open");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.body, "{}");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.equal(calls[0].init.headers.accept, "application/json");
  assert.equal(calls[0].init.headers["content-type"], "application/json");
  assert.equal(Object.keys(calls[0].init.headers).some((name) => name.startsWith("x-dsh")), false);
  controller.dispose();
});

test("clicking while the modal is open does not generate another code", async () => {
  const { controller, calls } = createRig(readyHandlers());
  await controller.trigger();
  assert.equal(controller.trigger(), undefined);
  assert.equal(calls.length, 1);
  controller.dispose();
});

test("Host errors map to actionable categories without exposing a partial code", async () => {
  const cases = [
    [jsonResponse(404, { error: "not_found" }), "dependency_missing"],
    [jsonResponse(401, { error: "unauthorized" }), "forbidden"],
    [jsonResponse(403, { error: "forbidden" }), "forbidden"],
    [jsonResponse(429, { error: "rate_limited" }), "rate_limited"],
    [jsonResponse(409, { error: "no_lan_network" }), "no_lan_network"],
    [jsonResponse(502, { error: "upstream_unavailable" }), "upstream_unavailable"],
    [jsonResponse(502, { error: "upstream_auth_unavailable" }), "upstream_unavailable"],
    [jsonResponse(500, { error: "gateway_failed" }), "gateway_failed"],
    [jsonResponse(500, { error: "qr_failed" }), "qr_failed"],
    [jsonResponse(500, { error: "internal_error" }), "unknown"],
    [jsonResponse(200, "{not json"), "invalid_response"],
    [jsonResponse(200, []), "invalid_response"],
    [jsonResponse(200, {}), "invalid_response"],
  ];
  for (const [response, expected] of cases) {
    const { controller, calls } = createRig([response]);
    await controller.trigger();
    assert.equal(controller.getSnapshot().status, "error", expected);
    assert.equal(controller.getSnapshot().errorCode, expected);
    assert.equal(controller.getSnapshot().link, "");
    assert.equal(controller.getSnapshot().qrSvg, "");
    assert.equal(calls.length, 1, expected);
    controller.dispose();
  }
});

test("malformed pairing results never expose a link or QR image", async () => {
  const invalidPayloads = [
    pairingPayload({ pairUrl: "" }),
    pairingPayload({ pairUrl: "not a url" }),
    pairingPayload({ pairUrl: "javascript:alert(1)" }),
    pairingPayload({ pairUrl: "file:///tmp/pair" }),
    pairingPayload({ pairUrl: PAIR_URL.replace("http:", "ftp:") }),
    pairingPayload({ qrSvg: "" }),
    pairingPayload({ qrSvg: "<div>not svg</div>" }),
    pairingPayload({ expiresAt: BASE_NOW }),
    pairingPayload({ expiresAt: "soon" }),
    pairingPayload({ expiresAt: Number.NaN }),
  ];
  for (const payload of invalidPayloads) {
    const { controller } = createRig([jsonResponse(201, payload)]);
    await controller.trigger();
    assert.equal(controller.getSnapshot().status, "error");
    assert.equal(controller.getSnapshot().errorCode, "invalid_response");
    assert.equal(controller.getSnapshot().link, "");
    assert.equal(controller.getSnapshot().qrSvg, "");
    controller.dispose();
  }
  // SVG markup is accepted only as data and is percent-encoded into an image URL.
  const accepted = I.validatePairing(
    { pairUrl: PAIR_URL, qrSvg: "<svg onload=alert(1)>", expiresAt: BASE_NOW + 1 },
    BASE_NOW,
  );
  assert.equal(accepted.qrSvg, "<svg onload=alert(1)>");
  assert.equal(I.qrDataUri(accepted.qrSvg).includes("<svg"), false);
});

test("network rejection maps to network", async () => {
  const controller = I.createController({
    fetch: async () => {
      throw new TypeError("fetch failed");
    },
    now: () => BASE_NOW,
  });
  await controller.trigger();
  assert.equal(controller.getSnapshot().status, "error");
  assert.equal(controller.getSnapshot().errorCode, "network");
  controller.dispose();
});

test("a stalled request times out", async () => {
  const { controller } = createRig(
    [
      (_path, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        }),
    ],
    { requestTimeoutMs: 10 },
  );
  await controller.trigger();
  assert.equal(controller.getSnapshot().status, "error");
  assert.equal(controller.getSnapshot().errorCode, "timeout");
  controller.dispose();
});

test("closing aborts an in-flight request and ignores its late response", async () => {
  let release;
  let seenSignal;
  const first = new Promise((resolve) => {
    release = resolve;
  });
  const { controller, clock } = createRig([
    (_path, init) => {
      seenSignal = init.signal;
      return first;
    },
  ]);
  const pending = controller.trigger();
  await Promise.resolve();
  assert.equal(controller.getSnapshot().status, "loading");
  controller.close();
  assert.equal(seenSignal.aborted, true);
  assert.equal(controller.getSnapshot().open, false);
  assert.equal(controller.getSnapshot().status, "closed");
  release(jsonResponse(201, pairingPayload()));
  await pending;
  assert.equal(controller.getSnapshot().status, "closed");
  assert.equal(controller.getSnapshot().link, "");
  assert.deepEqual(clock.counts(), { timeouts: 0, intervals: 0 });
  controller.dispose();
});

test("regenerating aborts the previous run and replaces the result", async () => {
  let releaseOld;
  const oldFirst = new Promise((resolve) => {
    releaseOld = resolve;
  });
  const secondUrl = "http://192.168.1.50:3443/mobile-access/pair#token=second";
  const { controller, calls } = createRig([
    () => oldFirst,
    jsonResponse(201, pairingPayload({ pairUrl: secondUrl, expiresAt: BASE_NOW + 60_000 })),
  ]);
  const oldRun = controller.trigger();
  await Promise.resolve();
  const newRun = controller.regenerate();
  await newRun;
  assert.equal(controller.getSnapshot().status, "ready");
  assert.equal(controller.getSnapshot().link, secondUrl);
  releaseOld(jsonResponse(201, pairingPayload()));
  await oldRun;
  assert.equal(controller.getSnapshot().status, "ready");
  assert.equal(controller.getSnapshot().link, secondUrl);
  assert.equal(calls.length, 2);
  controller.dispose();
});

test("countdown updates now and expiry removes link, QR, and copy ability", async () => {
  const { controller, clock } = createRig(readyHandlers());
  await controller.trigger();
  assert.equal(controller.getSnapshot().status, "ready");
  clock.advance(1500);
  assert.equal(controller.getSnapshot().now, BASE_NOW + 1500);
  assert.equal(controller.getSnapshot().link, PAIR_URL);
  assert.equal(clock.counts().intervals, 1);

  clock.advance(118_500);
  const expired = controller.getSnapshot();
  assert.equal(expired.status, "expired");
  assert.equal(expired.open, true);
  assert.equal(expired.link, "");
  assert.equal(expired.qrSvg, "");
  assert.equal(expired.expiresAt, 0);
  assert.deepEqual(clock.counts(), { timeouts: 0, intervals: 0 });
  assert.equal(controller.copyLink(), undefined);
  controller.close();
  assert.equal(controller.getSnapshot().open, false);
  controller.dispose();
});

test("closing the ready modal clears the secret and stops the timer", async () => {
  const { controller, clock } = createRig(readyHandlers());
  await controller.trigger();
  controller.close();
  const closed = controller.getSnapshot();
  assert.equal(closed.open, false);
  assert.equal(closed.status, "closed");
  assert.equal(closed.link, "");
  assert.equal(closed.qrSvg, "");
  assert.equal(closed.expiresAt, 0);
  assert.deepEqual(clock.counts(), { timeouts: 0, intervals: 0 });
  controller.dispose();
});

test("closing an open modal asks Host to revoke the unexchanged pairing token once", async () => {
  let cancelled = 0;
  const { controller } = createRig(readyHandlers(), {
    cancelPairing: async () => {
      cancelled += 1;
    },
  });
  await controller.trigger();
  controller.close();
  controller.close();
  await Promise.resolve();
  assert.equal(cancelled, 1);
  controller.dispose();

  let inFlightCancelled = 0;
  const pending = createRig([
    (_path, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      }),
  ], {
    cancelPairing: async () => {
      inFlightCancelled += 1;
    },
  });
  pending.controller.trigger();
  pending.controller.close();
  await Promise.resolve();
  assert.equal(inFlightCancelled, 1);
  pending.controller.dispose();
});

test("copying after the deadline but before the next timer tick expires immediately", async () => {
  const written = [];
  const { controller, clock } = createRig(readyHandlers(), {
    writeClipboard: async (text) => {
      written.push(text);
    },
  });
  await controller.trigger();
  clock.jump(120_000);
  assert.equal(controller.getSnapshot().status, "ready");
  assert.equal(controller.copyLink(), undefined);
  assert.deepEqual(written, []);
  assert.equal(controller.getSnapshot().status, "expired");
  assert.equal(controller.getSnapshot().link, "");
  assert.equal(controller.getSnapshot().qrSvg, "");
  assert.deepEqual(clock.counts(), { timeouts: 0, intervals: 0 });
  controller.dispose();
});

test("copy uses the exact displayed link and reports success or failure", async () => {
  const written = [];
  const { controller, clock } = createRig(readyHandlers(), {
    writeClipboard: async (text) => {
      written.push(text);
    },
  });
  await controller.trigger();
  await controller.copyLink();
  assert.deepEqual(written, [PAIR_URL]);
  assert.equal(controller.getSnapshot().copy, "copied");
  assert.equal(controller.getSnapshot().link, PAIR_URL);
  clock.advance(1800);
  assert.equal(controller.getSnapshot().copy, "idle");
  controller.dispose();

  const failing = createRig(readyHandlers(), {
    writeClipboard: async () => {
      throw new Error("clipboard unavailable");
    },
  });
  await failing.controller.trigger();
  await failing.controller.copyLink();
  assert.equal(failing.controller.getSnapshot().copy, "failed");
  assert.equal(failing.controller.getSnapshot().link, PAIR_URL);
  failing.controller.close();
  assert.equal(failing.controller.getSnapshot().copy, "idle");
  failing.controller.dispose();
});

test("a late clipboard rejection cannot mark a regenerated code as failed", async () => {
  let rejectCopy;
  const copyResult = new Promise((_resolve, reject) => {
    rejectCopy = reject;
  });
  const { controller } = createRig(readyHandlers(), { writeClipboard: () => copyResult });
  await controller.trigger();
  const copying = controller.copyLink();
  controller.close();
  rejectCopy(new Error("late failure"));
  await copying;
  assert.equal(controller.getSnapshot().copy, "idle");
  assert.equal(controller.getSnapshot().link, "");
  controller.dispose();
});

test("dispose aborts work, drops listeners, and prevents late triggers", async () => {
  const clock = createFakeClock();
  let signal;
  const controller = I.createController({
    fetch: (_path, init) => {
      signal = init.signal;
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    },
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
  });
  let notified = 0;
  controller.subscribe(() => {
    notified += 1;
  });
  controller.trigger();
  await Promise.resolve();
  controller.dispose();
  assert.equal(signal.aborted, true);
  assert.equal(notified, 1);
  assert.equal(controller.trigger(), undefined);
  controller.subscribe(() => {
    notified += 1;
  });
  assert.equal(notified, 1);
});

test("helpers format countdown/clock and encode SVG as an image URL", () => {
  assert.equal(I.formatDuration(120_000), "2:00");
  assert.equal(I.formatDuration(119_001), "2:00");
  assert.equal(I.formatDuration(61_000), "1:01");
  assert.equal(I.formatDuration(0), "0:00");
  const stamp = new Date(2026, 11, 20, 9, 5, 7).getTime();
  assert.equal(I.formatClock(stamp), "09:05:07");
  const uri = I.qrDataUri(QR_SVG);
  assert.equal(uri.startsWith("data:image/svg+xml;charset=utf-8,"), true);
  assert.equal(decodeURIComponent(uri.slice(uri.indexOf(",") + 1)), QR_SVG);
  assert.equal(I.stageKeyFor(), "stageGenerating");
});

test("Chinese and English dictionaries have identical complete key sets", () => {
  assert.deepEqual(Object.keys(I.zh).sort(), Object.keys(I.en).sort());
  for (const key of Object.keys(I.zh)) {
    assert.equal(typeof I.zh[key], "string", key);
    assert.equal(I.zh[key].length > 0, true, key);
    assert.equal(typeof I.en[key], "string", key);
    assert.equal(I.en[key].length > 0, true, key);
  }
  for (const errorKey of Object.values(I.ERROR_KEYS)) {
    assert.equal(errorKey in I.zh, true, errorKey);
    assert.equal(errorKey in I.en, true, errorKey);
  }
  for (const dictionary of [I.zh, I.en]) {
    assert.equal(dictionary.buttonAriaLabel.includes(dictionary.buttonLabel), true);
    assert.equal(dictionary.buttonAriaLabel.includes(dictionary.buttonTitle), true);
  }
});

test("footer accessible names include the visible label when expanded", () => {
  const reactStub = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  };
  const custom = loadBundle({ modules: { react: reactStub } }).exports.__internals;
  const controller = {
    subscribe: () => () => {},
    getSnapshot: () => ({ open: false, status: "closed" }),
    trigger: () => undefined,
  };
  for (const dictionary of [custom.zh, custom.en]) {
    const translate = (key) => dictionary[key];
    const expanded = custom.QuickTrigger({ wide: true, t: translate, controller });
    assert.equal(expanded.type, "button");
    assert.equal(expanded.props["aria-label"], dictionary.buttonAriaLabel);
    assert.equal(expanded.props["aria-label"].includes(dictionary.buttonLabel), true);
    const visibleLabel = expanded.children.find((child) => child && child.type === "span");
    assert.equal(visibleLabel.children[0], dictionary.buttonLabel);

    const rail = custom.QuickTrigger({ wide: false, t: translate, controller });
    assert.equal(rail.props["aria-label"], dictionary.buttonTitle);
    assert.equal(rail.children.some((child) => child && child.type === "span"), false);
  }
});

test("footer trigger reserves room for its longer label and primary buttons use theme-safe foreground tokens", () => {
  const css = I.STYLES;
  assert.match(css, /\.dmq-trigger\{[^}]*flex:1\.5 1 0;[^}]*margin:0;/u);
  assert.doesNotMatch(css, /\.dmq-trigger\{[^}]*flex:1 1 auto/u);
  assert.match(css, /\.dmq-trigger\.is-icon\{[^}]*flex:none/u);
  assert.match(css, /\.dmq-btn-primary\{[^}]*background:var\(--dsw-alias-button-primary-fill/u);
  assert.match(css, /\.dmq-btn-primary\{[^}]*color:var\(--dsw-alias-label-primary-foreground/u);
  assert.doesNotMatch(css, /\.dmq-btn-primary\{[^}]*label-primary-bluish/u);
  assert.match(css, /\.dmq-btn-primary:hover:not\(:disabled\)\{[^}]*button-primary-hover/u);
});

test("status announcements describe progress and completion without exposing the link", () => {
  const translate = (key) => I.zh[key];
  assert.equal(
    I.statusAnnouncement({ status: "loading", stage: "generating" }, translate),
    I.zh.stageGenerating,
  );
  assert.equal(I.statusAnnouncement({ status: "ready", link: PAIR_URL }, translate), I.zh.readyAnnouncement);
  assert.equal(I.statusAnnouncement({ status: "expired" }, translate), I.zh.expiredAnnouncement);
  assert.equal(I.statusAnnouncement({ status: "error", errorCode: "unknown" }, translate), "");
  for (const status of ["loading", "ready", "expired"]) {
    const message = I.statusAnnouncement({ status, stage: "generating", link: PAIR_URL }, translate);
    assert.equal(message.includes("https://"), false);
    assert.equal(message.includes("http://"), false);
    assert.equal(message.includes("one-time-secret"), false);
  }
});

test("modal renders through a body portal with a persistent polite live region", () => {
  const reactStub = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
    useRef: (initial) => ({ current: initial ?? null }),
    useEffect: () => undefined,
  };
  const reactDomStub = {
    createPortal: (node, container) => ({ type: "portal", node, container }),
  };
  const custom = loadBundle({
    modules: { react: reactStub, "react-dom": reactDomStub },
  }).exports.__internals;
  const translate = (key) => custom.zh[key];
  const body = { marker: "document.body" };
  const previousDocument = globalThis.document;
  globalThis.document = { body };
  const find = (node, predicate) => {
    if (!node || typeof node !== "object") return null;
    if (predicate(node)) return node;
    for (const child of node.children ?? []) {
      const found = find(child, predicate);
      if (found) return found;
    }
    return node.node ? find(node.node, predicate) : null;
  };
  try {
    const readyState = {
      open: true,
      status: "ready",
      stage: "",
      link: PAIR_URL,
      qrSvg: QR_SVG,
      expiresAt: BASE_NOW + 120_000,
      now: BASE_NOW,
      copy: "idle",
      errorCode: "",
    };
    const controller = {
      subscribe: () => () => {},
      getSnapshot: () => readyState,
      close: () => {},
      regenerate: () => {},
      copyLink: () => {},
      trigger: () => {},
    };
    const portal = custom.QuickOverlay({ t: translate, controller });
    assert.equal(portal.type, "portal");
    assert.equal(portal.container, body);
    const layer = portal.node;
    assert.equal(layer.props.className, "dmq-layer");
    const panel = find(layer, (node) => node.props?.role === "dialog");
    assert.ok(panel);
    const live = find(layer, (node) => node.props?.["data-dmq-announcer"] !== undefined);
    assert.equal(live.props.role, "status");
    assert.equal(live.props["aria-live"], "polite");
    assert.equal(live.children[0], custom.zh.readyAnnouncement);
    assert.equal(String(live.children[0]).includes("http://"), false);
    assert.equal(String(live.children[0]).includes("https://"), false);
    const linkField = find(layer, (node) => node.type === "textarea");
    assert.equal(linkField.props.value, PAIR_URL);
    assert.equal(linkField.props.readOnly, true);
    const qrImage = find(layer, (node) => node.type === "img");
    assert.equal(qrImage.props.src.startsWith("data:image/svg+xml;charset=utf-8,"), true);

    const loadingState = { ...readyState, status: "loading", stage: "generating", link: "", qrSvg: "", expiresAt: 0 };
    controller.getSnapshot = () => loadingState;
    const loadingLayer = custom.QuickOverlay({ t: translate, controller }).node;
    const loadingLive = find(loadingLayer, (node) => node.props?.["data-dmq-announcer"] !== undefined);
    assert.equal(loadingLive.children[0], custom.zh.stageGenerating);
    const loadingVisual = find(loadingLayer, (node) => node.props?.className === "dmq-loading");
    assert.equal(loadingVisual.props.role, undefined);

    const expiredState = { ...readyState, status: "expired", link: "", qrSvg: "", expiresAt: 0, now: BASE_NOW + 120_000 };
    controller.getSnapshot = () => expiredState;
    const expiredLayer = custom.QuickOverlay({ t: translate, controller }).node;
    const expiredLive = find(expiredLayer, (node) => node.props?.["data-dmq-announcer"] !== undefined);
    assert.equal(expiredLive.children[0], custom.zh.expiredAnnouncement);
    assert.equal(find(expiredLayer, (node) => node.type === "textarea"), null);
    assert.equal(find(expiredLayer, (node) => node.type === "img"), null);
    const expiredVisual = find(expiredLayer, (node) => node.props?.className === "dmq-state");
    assert.equal(expiredVisual.props.role, undefined);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test("apply registers both slots and controller cleanup without eager generation", () => {
  const effects = [];
  const disposers = [];
  const injected = [];
  const registrations = [];
  let dictionaries;
  const ctx = {
    effect(factory) {
      effects.push(factory);
      const dispose = factory();
      if (typeof dispose === "function") disposers.push(dispose);
      return () => {};
    },
    locale: {
      register(ns, values) {
        dictionaries = { ns, values };
        return () => {};
      },
    },
    slots: {
      inject(key, callback) {
        injected.push({ key, callback });
        return () => {};
      },
      register(options, component) {
        registrations.push({ options, component });
        return () => {};
      },
    },
  };
  bundle.exports.apply(ctx);
  assert.deepEqual(dictionaries, { ns: I.NS, values: { zh: I.zh, en: I.en } });
  for (const entry of injected) entry.callback();
  assert.deepEqual(
    injected.map((entry) => entry.key),
    ["sidebar.footer.action", "shell.overlay"],
  );
  assert.equal(registrations.length, 2);
  assert.equal(registrations[0].options.name, "sidebar.footer.action");
  assert.equal(registrations[0].options.id, "mobile-quick");
  assert.equal(registrations[0].component, I.QuickTrigger);
  assert.equal(registrations[1].options.name, "shell.overlay");
  assert.equal(registrations[1].options.id, "mobile-quick.overlay");
  assert.equal(registrations[1].component, I.QuickOverlay);
  const shared = registrations[0].options.inject();
  assert.equal(shared.controller, registrations[1].options.inject().controller);
  assert.equal(shared.controller.getSnapshot().open, false);
  assert.equal(effects.length, 3);
  for (const dispose of disposers) dispose();
});
