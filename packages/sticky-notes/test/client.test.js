/**
 * Client bundle tests: locale completeness, pure helpers, sanitizer, and the
 * optimistic persistence controller. The real React rendering path is covered
 * by `client-dom.test.js`.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { loadBundle } from './load-bundle.js';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
const loaded = loadBundle({
  windowObject: dom.window,
  document: dom.window.document,
  DOMParser: dom.window.DOMParser,
});
const internals = loaded.exports.__internals;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function createFetchHarness() {
  const calls = [];
  let revision = 0;
  let notes = [];
  let failNextGet = 0;
  let failNextPost = 0;
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const recorded = {
      url,
      method,
      body: init.body ? JSON.parse(init.body) : null,
      keepalive: Boolean(init.keepalive),
    };
    calls.push(recorded);
    if (method === 'GET') {
      if (failNextGet > 0) {
        failNextGet -= 1;
        throw new Error('offline');
      }
      return jsonResponse({ revision, notes });
    }
    if (method === 'POST') {
      if (failNextPost > 0) {
        failNextPost -= 1;
        throw new Error('offline');
      }
      const op = recorded.body;
      if (op?.op === 'save') {
        const index = notes.findIndex((note) => note.id === op.note.id);
        const existing = index === -1 ? undefined : notes[index];
        if (op.baseVersion !== (existing?.version ?? 0)) {
          return jsonResponse({ error: 'conflict', note: existing ?? null, revision }, 409);
        }
        revision += 1;
        const stored = {
          ...op.note,
          version: (existing?.version ?? 0) + 1,
          updatedAt: op.note.updatedAt,
        };
        if (index === -1) notes.push(stored);
        else notes[index] = stored;
        return jsonResponse({ revision, note: stored });
      }
      if (op?.op === 'delete') {
        const existing = notes.find((note) => note.id === op.id);
        if (existing === undefined) {
          return jsonResponse({ revision, id: op.id, deleted: false });
        }
        if (op.baseVersion !== existing.version) {
          return jsonResponse({ error: 'conflict', note: existing, revision }, 409);
        }
        revision += 1;
        notes = notes.filter((note) => note.id !== op.id);
        return jsonResponse({ revision, id: op.id, deleted: true });
      }
      return jsonResponse({ error: 'invalid_operation' }, 400);
    }
    return jsonResponse({ error: 'method_not_allowed' }, 405);
  };
  return {
    fetchImpl,
    calls,
    posts: () => calls.filter((call) => call.method === 'POST'),
    setNotes(next, nextRevision) {
      notes = next.map((note) => ({ ...note }));
      revision = nextRevision;
    },
    getNotes() {
      return notes.map((note) => ({ ...note }));
    },
    failNextGet() {
      failNextGet += 1;
    },
    failNextPost() {
      failNextPost += 1;
    },
  };
}

async function waitFor(predicate, timeoutMs = 1000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

test('bundle id, dictionaries, and locale keys are complete', () => {
  assert.equal(loaded.id, 'dsh-plugin-sticky-notes');
  assert.deepEqual(Object.keys(internals.en).sort(), Object.keys(internals.zh).sort());
  for (const dictionary of [internals.zh, internals.en]) {
    for (const [key, value] of Object.entries(dictionary)) {
      assert.equal(typeof value, 'string', key);
      assert.ok(value.trim().length > 0, key);
    }
  }
  for (const preset of internals.PRESETS) {
    assert.ok(internals.zh[preset.nameKey], preset.nameKey);
    assert.ok(internals.en[preset.nameKey], preset.nameKey);
  }
});

test('hex normalization and theme derivation produce readable custom palettes', () => {
  const { normalizeHexColor, themeForColor, contrastRatio, PRESETS } = internals;
  assert.equal(normalizeHexColor('#ABC'), '#aabbcc');
  assert.equal(normalizeHexColor('fff'), '#ffffff');
  assert.equal(normalizeHexColor('  #12aBcD '), '#12abcd');
  for (const invalid of [null, undefined, '', '#12', '#12345', '#gggggg', 'red', 42]) {
    assert.equal(normalizeHexColor(invalid), null);
  }

  const yellow = themeForColor('#fff6bf');
  const preset = PRESETS.find((entry) => entry.id === 'yellow');
  assert.equal(yellow.bg, preset.bg);
  assert.equal(yellow.header, preset.header);
  assert.equal(yellow.ink, preset.ink);
  assert.equal(themeForColor('#FFF6BF'), yellow, 'preset themes are cached');

  for (const preset of PRESETS) {
    const theme = themeForColor(preset.bg);
    assert.ok(contrastRatio(theme.ink, theme.bg) >= 4.5, `${preset.id} body contrast`);
    assert.ok(contrastRatio(theme.inkFaint, theme.bg) >= 4.5, `${preset.id} placeholder contrast`);
    assert.ok(contrastRatio(theme.ink, theme.header) >= 3, `${preset.id} header icon contrast`);
    assert.ok(contrastRatio(theme.ink, theme.footer) >= 3, `${preset.id} toolbar icon contrast`);
  }

  for (const bg of ['#1c2333', '#427a4f', '#808080', '#777777', '#f6b2cf', '#000000']) {
    const theme = themeForColor(bg);
    assert.equal(theme.bg, bg);
    const dark = contrastRatio('#2f2b24', bg);
    const light = contrastRatio('#fffaf0', bg);
    let expected = dark >= light ? '#2f2b24' : '#fffaf0';
    if (contrastRatio(expected, bg) < 4.5) {
      expected = contrastRatio('#000000', bg) >= contrastRatio('#ffffff', bg) ? '#000000' : '#ffffff';
    }
    assert.equal(theme.ink, expected);
    assert.ok(contrastRatio(theme.ink, theme.bg) >= 4.5, `${bg} body contrast`);
    assert.ok(contrastRatio(theme.inkFaint, theme.bg) >= 4.5, `${bg} placeholder contrast`);
    assert.ok(contrastRatio(theme.inkFaint, theme.bg) <= contrastRatio(theme.ink, theme.bg));
    assert.match(theme.header, /^#[0-9a-f]{6}$/);
    assert.match(theme.footer, /^#[0-9a-f]{6}$/);
    assert.match(theme.inkFaint, /^#[0-9a-f]{6}$/);
    assert.ok(contrastRatio(theme.ink, theme.header) >= 3, `${bg} header icon contrast`);
    assert.ok(contrastRatio(theme.ink, theme.footer) >= 3, `${bg} toolbar icon contrast`);
    assert.match(theme.hover, /^rgba\(/);
  }
});

test('sanitizeHtml keeps only allowlisted formatting and drops active content and attributes', () => {
  const { sanitizeHtml, isNoteBlank, noteTextPreview } = internals;
  assert.equal(
    sanitizeHtml(
      '<div style="color:red" onclick="x()"><b>bold</b> <i>it</i> <u>u</u> <strike>s</strike><script>alert(1)</script><img src=x onerror=alert(2)></div>',
    ),
    '<div><b>bold</b> <i>it</i> <u>u</u> <s>s</s></div>',
  );
  assert.equal(
    sanitizeHtml('<a href="javascript:alert(1)">link</a><svg onload=alert(1)><circle/></svg><p>ok</p>'),
    'link<p>ok</p>',
  );
  assert.equal(
    sanitizeHtml('<ul><li>one</li><li><strong>two</strong></li></ul><ol><li>three</li></ol><br><em>four</em>'),
    '<ul><li>one</li><li><b>two</b></li></ul><ol><li>three</li></ol><br><i>four</i>',
  );
  assert.equal(sanitizeHtml(null), '');
  assert.equal(sanitizeHtml('<iframe src="https://example.invalid">frame</iframe>text'), 'text');
  assert.equal(sanitizeHtml('<div data-x="1">&lt;b&gt;safe&lt;/b&gt;</div>'), '<div>&lt;b&gt;safe&lt;/b&gt;</div>');

  assert.equal(isNoteBlank(''), true);
  assert.equal(isNoteBlank('<div><br></div>'), true);
  assert.equal(isNoteBlank('<b>&nbsp;</b>'), true);
  assert.equal(isNoteBlank('<ul><li><br></li></ul>'), true);
  assert.equal(isNoteBlank('<div>memo</div>'), false);
  assert.equal(isNoteBlank('<div>&amp;</div>'), false);

  assert.equal(noteTextPreview('<div><b>买</b>牛奶 &amp; 面包</div>'), '买牛奶 & 面包');
  assert.equal(noteTextPreview('<div>第一行</div><div>第二行</div>'), '第一行 第二行');
  assert.equal(noteTextPreview('<div><br></div>'), null);
  assert.equal(noteTextPreview(null), null);
  assert.equal(noteTextPreview(`<div>${'长'.repeat(30)}</div>`, 10), `${'长'.repeat(10)}…`);
});

test('new notes cascade above the dock and all 50 placements stay distinct even on narrow viewports', () => {
  const { findNotePosition, displayCardSize } = internals;
  const viewport = { width: 1280, height: 800 };
  const size = displayCardSize({ width: 300, height: 330 }, viewport);
  assert.deepEqual(size, { width: 300, height: 330 });

  function placeAll(testViewport, count) {
    const card = displayCardSize({ width: 300, height: 330 }, testViewport);
    const placed = [];
    const coordinates = new Set();
    for (let index = 0; index < count; index += 1) {
      const position = findNotePosition(placed, testViewport, card);
      assert.ok(position.x >= 8 && position.x + card.width <= testViewport.width - 8);
      assert.ok(position.y >= 8 && position.y + card.height <= testViewport.height - 8);
      const key = `${position.x},${position.y}`;
      assert.equal(coordinates.has(key), false, `duplicate position ${key} at ${testViewport.width}x${testViewport.height}`);
      coordinates.add(key);
      placed.push({ x: position.x, y: position.y });
    }
    return { placed, card };
  }

  const wide = placeAll(viewport, internals.MAX_NOTES);
  assert.deepEqual(wide.placed.slice(0, 4), [
    { x: 956, y: 398 },
    { x: 928, y: 370 },
    { x: 900, y: 342 },
    { x: 872, y: 314 },
  ]);
  assert.ok(wide.placed[0].y + wide.card.height <= viewport.height - 72, 'spawn clears the dock');

  const small = placeAll({ width: 320, height: 480 }, internals.MAX_NOTES);
  assert.ok(small.placed[0].y + small.card.height <= 480 - 72);
  assert.ok(new Set(small.placed.slice(0, 5).map((item) => item.y)).size >= 4);

  const short = { width: 320, height: 360 };
  const shortCard = displayCardSize({ width: 300, height: 330 }, short);
  assert.deepEqual(shortCard, { width: 300, height: 280 });
  const shortPlacement = placeAll(short, internals.MAX_NOTES);
  assert.ok(shortPlacement.placed[0].y + shortCard.height <= short.height - 52);
  assert.equal(new Set(shortPlacement.placed.slice(0, 3).map((item) => `${item.x},${item.y}`)).size, 3);
});

test('resize bounds combine the stored limits with the visible viewport', () => {
  const { sizeBoundsForViewport, overlayResizeBounds } = internals;
  assert.deepEqual(sizeBoundsForViewport({ width: 1280, height: 800 }), {
    minWidth: internals.MIN_NOTE_WIDTH,
    maxWidth: internals.MAX_NOTE_WIDTH,
    minHeight: internals.MIN_NOTE_HEIGHT,
    maxHeight: internals.MAX_NOTE_HEIGHT,
  });
  assert.deepEqual(sizeBoundsForViewport({ width: 320, height: 480 }), {
    minWidth: 240,
    maxWidth: 304,
    minHeight: 220,
    maxHeight: 400,
  });
  assert.deepEqual(sizeBoundsForViewport({ width: 120, height: 200 }), {
    minWidth: 240,
    maxWidth: 240,
    minHeight: 220,
    maxHeight: 220,
  });
  assert.deepEqual(overlayResizeBounds({ width: 1280, height: 800 }, 956, 398), {
    minWidth: 240,
    maxWidth: 316,
    minHeight: 220,
    maxHeight: 394,
  });
  assert.deepEqual(overlayResizeBounds({ width: 1280, height: 800 }, 8, 8), {
    minWidth: 240,
    maxWidth: 480,
    minHeight: 220,
    maxHeight: 640,
  });
});

test('controller loads, creates, edits, coalesces saves, and persists coordinates and size only on commit', async () => {
  const harness = createFetchHarness();
  let tick = 1000;
  const controller = internals.createController({
    fetchImpl: harness.fetchImpl,
    now: () => {
      tick += 17;
      return tick;
    },
    saveDelayMs: 60_000,
    refreshIntervalMs: 0,
  });
  await controller.start();
  assert.equal(controller.getSnapshot().status, 'ready');
  assert.equal(controller.getSnapshot().revision, 0);

  const id = controller.createNote({ viewport: { width: 1280, height: 800 }, color: '#DDF3E3' });
  assert.ok(id);
  let snapshot = controller.getSnapshot();
  assert.equal(snapshot.notes.length, 1);
  assert.equal(snapshot.notes[0].color, '#ddf3e3');
  assert.equal(snapshot.notes[0].html, '');
  assert.equal(snapshot.notes[0].z, 0);
  assert.equal(snapshot.notes[0].version, 0);
  assert.equal(snapshot.sync, 'saving');
  assert.equal(controller.hasPendingOps(), true);
  const createdX = snapshot.notes[0].x;
  const createdY = snapshot.notes[0].y;

  assert.equal(controller.updateNote(id, { html: '<b>Hi</b>' }), true);
  assert.equal(controller.updateNote(id, { html: '<b>Hi</b>' }), false, 'no-op edits do not queue');
  await controller.flushNow();
  assert.equal(harness.posts().length, 1, 'create and edit coalesce into one save');
  const firstBody = harness.posts()[0].body;
  assert.equal(firstBody.op, 'save');
  assert.equal(firstBody.baseVersion, 0);
  assert.equal(firstBody.note.id, id);
  assert.equal(firstBody.note.html, '<b>Hi</b>');
  assert.equal(firstBody.note.version, 0);
  assert.equal(controller.getSnapshot().notes[0].version, 1);
  assert.equal(controller.getSnapshot().sync, 'idle');
  assert.equal(controller.getSnapshot().revision, 1);

  const postsBeforeMove = harness.posts().length;
  assert.equal(
    controller.updateNote(id, { x: createdX + 37, y: createdY - 21 }, { persist: false, raise: false }),
    true,
  );
  assert.equal(harness.posts().length, postsBeforeMove, 'drag updates do not hit the network');
  assert.equal(controller.hasPendingOps(), false, 'drag updates stay local until commit');
  assert.equal(controller.getSnapshot().notes[0].x, createdX + 37);
  controller.commitNote(id);
  await controller.flushNow();
  assert.equal(harness.posts().length, postsBeforeMove + 1);
  assert.equal(harness.posts().at(-1).body.note.x, createdX + 37);
  assert.equal(harness.posts().at(-1).body.note.y, createdY - 21);
  assert.equal(harness.posts().at(-1).body.baseVersion, 1);

  const postsBeforeResize = harness.posts().length;
  assert.equal(
    controller.updateNote(id, { width: 360, height: 380 }, { persist: false, raise: false }),
    true,
  );
  assert.equal(controller.getSnapshot().notes[0].width, 360);
  assert.equal(controller.getSnapshot().notes[0].height, 380);
  assert.equal(harness.posts().length, postsBeforeResize, 'resize previews do not hit the network');
  assert.equal(controller.hasPendingOps(), false, 'resize previews stay local until commit');
  controller.commitNote(id);
  await controller.flushNow();
  assert.equal(harness.posts().at(-1).body.note.width, 360);
  assert.equal(harness.posts().at(-1).body.note.height, 380);
  assert.equal(harness.posts().at(-1).body.baseVersion, 2);

  assert.equal(controller.updateNote(id, { width: 9999, height: 1 }), true);
  assert.equal(controller.getSnapshot().notes[0].width, internals.MAX_NOTE_WIDTH);
  assert.equal(controller.getSnapshot().notes[0].height, internals.MIN_NOTE_HEIGHT);
  await controller.flushNow();
  assert.equal(harness.posts().at(-1).body.note.width, internals.MAX_NOTE_WIDTH);
  assert.equal(harness.posts().at(-1).body.note.height, internals.MIN_NOTE_HEIGHT);

  controller.deleteNote(id);
  assert.equal(controller.getSnapshot().notes.length, 0);
  await controller.flushNow();
  assert.deepEqual(harness.posts().at(-1).body, { op: 'delete', id, baseVersion: 4 });
  controller.dispose();
});

test('transient save failures retain the latest edit, expose status, and retry automatically', async () => {
  const harness = createFetchHarness();
  const controller = internals.createController({
    fetchImpl: harness.fetchImpl,
    saveDelayMs: 3,
    retryDelayMs: 3,
    refreshIntervalMs: 0,
  });
  await controller.start();
  harness.failNextPost();
  const id = controller.createNote({ viewport: { width: 1000, height: 700 } });
  await waitFor(() => controller.getSnapshot().sync === 'error');
  assert.equal(controller.getSnapshot().error, 'save');
  assert.equal(controller.getSnapshot().status, 'ready');
  controller.updateNote(id, { html: 'latest text' });
  assert.equal(controller.getSnapshot().sync, 'error', 'the retry notice stays visible while pending');
  await waitFor(() => controller.getSnapshot().sync === 'idle');
  assert.equal(controller.getSnapshot().error, null);
  const successfulSaves = harness.posts().filter((call) => call.body?.op === 'save');
  assert.equal(successfulSaves.at(-1).body.note.html, 'latest text');
  assert.ok(harness.posts().length >= 2);
  controller.dispose();
});

test('load failures are recoverable and pending local edits survive an external refresh', async () => {
  const harness = createFetchHarness();
  const controller = internals.createController({
    fetchImpl: harness.fetchImpl,
    saveDelayMs: 60_000,
    refreshIntervalMs: 0,
  });
  harness.failNextGet();
  await controller.start();
  assert.equal(controller.getSnapshot().status, 'error');
  assert.equal(controller.getSnapshot().error, 'load');
  await controller.retryLoad();
  assert.equal(controller.getSnapshot().status, 'ready');
  assert.equal(controller.getSnapshot().error, null);

  const external = {
    id: 'n-external', html: 'external', color: '#dff0ff', x: 50, y: 60,
    width: 300, height: 330, z: 0, version: 3, createdAt: 1, updatedAt: 2,
  };
  harness.setNotes([external], 5);
  await controller.refresh();
  assert.equal(controller.getSnapshot().revision, 5);
  assert.deepEqual(controller.getSnapshot().notes, [external]);

  const localId = controller.createNote({ viewport: { width: 1000, height: 700 }, color: '#fce2ea' });
  harness.setNotes([external, { ...external, id: 'n-other' }], 9);
  await controller.refresh();
  assert.equal(controller.getSnapshot().notes.some((note) => note.id === localId), true);
  assert.equal(controller.getSnapshot().notes.some((note) => note.id === 'n-other'), false);
  await controller.flushNow();
  assert.equal(controller.getSnapshot().sync, 'idle');

  // A permanent 4xx keeps the local operation (so refresh cannot lose it),
  // shows an error, stops automatic retries, and remains manually retryable.
  const before = harness.calls.length;
  let calls = 0;
  const rejecting = internals.createController({
    fetchImpl: async (url, init = {}) => {
      if (init.method !== 'POST') return harness.fetchImpl(url, init);
      calls += 1;
      return jsonResponse({ error: 'bad' }, 400);
    },
    saveDelayMs: 60_000,
    refreshIntervalMs: 0,
  });
  await rejecting.start();
  rejecting.createNote({ viewport: { width: 1000, height: 700 } });
  await rejecting.flushNow();
  assert.equal(calls, 1);
  assert.equal(rejecting.getSnapshot().sync, 'error');
  assert.equal(rejecting.hasPendingOps(), true);
  await rejecting.flushNow();
  assert.equal(calls, 2);
  assert.equal(rejecting.getSnapshot().sync, 'error');
  assert.ok(harness.calls.length >= before);
  rejecting.dispose();
  controller.dispose();
});

test('raise and edits only change z, keeping stable list/DOM order, and a queued refresh runs after the flush', async () => {
  const harness = createFetchHarness();
  const channel = { onmessage: null, postMessage() {}, close() {} };
  const controller = internals.createController({
    fetchImpl: harness.fetchImpl,
    channel,
    saveDelayMs: 60_000,
    refreshIntervalMs: 0,
  });
  await controller.start();
  const viewport = { width: 1280, height: 800 };
  const a = controller.createNote({ viewport, color: '#fff6bf' });
  const b = controller.createNote({ viewport, color: '#ddf3e3' });
  const c = controller.createNote({ viewport, color: '#fce2ea' });
  assert.deepEqual(controller.getSnapshot().notes.map((note) => note.id), [a, b, c]);
  assert.deepEqual(controller.getSnapshot().notes.map((note) => note.z), [0, 1, 2]);
  await controller.flushNow();

  assert.equal(controller.raiseNote(a), true);
  assert.deepEqual(controller.getSnapshot().notes.map((note) => note.id), [a, b, c], 'raise keeps DOM order');
  assert.equal(controller.getSnapshot().notes.find((note) => note.id === a).z, 3);
  assert.equal(controller.raiseNote(a), false, 'the unique top note is already raised');

  assert.equal(controller.updateNote(b, { html: 'b edit' }), true);
  assert.deepEqual(controller.getSnapshot().notes.map((note) => note.id), [a, b, c]);
  assert.equal(controller.getSnapshot().notes.find((note) => note.id === b).z, 4);
  assert.equal(controller.getSnapshot().notes.find((note) => note.id === c).z, 2);

  // A cross-window notification arrives while saves are pending. It must not
  // clobber local work, and must be replayed after the queue drains.
  channel.onmessage({ data: { type: 'changed', source: 'other-window' } });
  const external = {
    id: 'n-external', html: 'from elsewhere', color: '#dff0ff', x: 10, y: 20,
    width: 300, height: 330, z: 9, version: 1, createdAt: 1, updatedAt: 2,
  };
  harness.setNotes([...harness.getNotes(), external], 50);
  await controller.flushNow();
  await waitFor(() => controller.getSnapshot().notes.some((note) => note.id === 'n-external'));
  const refreshed = controller.getSnapshot();
  assert.equal(refreshed.sync, 'idle');
  assert.equal(refreshed.notes.find((note) => note.id === b).html, 'b edit');
  assert.ok(harness.posts().some((call) => call.body.op === 'save' && call.body.note.id === a && call.body.note.z === 3));
  controller.dispose();
});

test('an over-limit draft is preserved in full, blocks refresh, and saves once trimmed', async () => {
  const harness = createFetchHarness();
  const controller = internals.createController({
    fetchImpl: harness.fetchImpl,
    saveDelayMs: 60_000,
    refreshIntervalMs: 0,
  });
  await controller.start();
  const id = controller.createNote({ viewport: { width: 1280, height: 800 } });
  await controller.flushNow();
  const postsBefore = harness.posts().length;
  const oversized = `<b>${'x'.repeat(internals.MAX_HTML_LENGTH)}</b>`;
  assert.ok(oversized.length > internals.MAX_HTML_LENGTH);

  assert.equal(controller.updateNote(id, { html: oversized }), true);
  let snapshot = controller.getSnapshot();
  assert.equal(snapshot.notes[0].html, oversized, 'the draft is never truncated');
  assert.equal(snapshot.overLimit, 1);
  assert.equal(controller.hasPendingOps(), true);
  assert.equal(snapshot.sync, 'idle');
  await controller.flushNow();
  assert.equal(harness.posts().length, postsBefore, 'over-limit content is not sent to the Host');

  assert.equal(controller.updateNote(id, { color: '#fce2ea' }), true);
  assert.equal(controller.getSnapshot().notes[0].color, '#fce2ea');
  assert.equal(controller.getSnapshot().overLimit, 1);
  await controller.flushNow();
  assert.equal(harness.posts().length, postsBefore, 'other edits stay local while over limit');

  harness.setNotes(harness.getNotes(), 99);
  await controller.refresh();
  snapshot = controller.getSnapshot();
  assert.equal(snapshot.revision, 1, 'refresh cannot overwrite an over-limit draft');
  assert.equal(snapshot.notes[0].html, oversized);

  assert.equal(controller.updateNote(id, { html: '<b>trimmed</b>' }), true);
  snapshot = controller.getSnapshot();
  assert.equal(snapshot.overLimit, 0);
  assert.equal(snapshot.sync, 'saving');
  await controller.flushNow();
  const saved = harness.posts().at(-1).body;
  assert.equal(saved.op, 'save');
  assert.equal(saved.note.html, '<b>trimmed</b>');
  assert.equal(saved.note.color, '#fce2ea');
  assert.equal(controller.getSnapshot().sync, 'idle');
  assert.equal(controller.getSnapshot().overLimit, 0);
  controller.dispose();
});

test('a concurrent edit conflict keeps the remote note and saves the local draft as a new note', async () => {
  const harness = createFetchHarness();
  const first = internals.createController({
    fetchImpl: harness.fetchImpl,
    saveDelayMs: 60_000,
    refreshIntervalMs: 0,
  });
  const second = internals.createController({
    fetchImpl: harness.fetchImpl,
    saveDelayMs: 60_000,
    refreshIntervalMs: 0,
  });
  await first.start();
  await second.start();
  const id = first.createNote({ viewport: { width: 1280, height: 800 } });
  await first.flushNow();
  await second.refresh();
  assert.equal(second.getSnapshot().notes[0].version, 1);

  first.updateNote(id, { html: 'from A' });
  await first.flushNow();
  second.updateNote(id, { html: 'from B' });
  await second.flushNow();

  const snapshot = second.getSnapshot();
  assert.equal(snapshot.sync, 'idle');
  assert.equal(snapshot.error, null);
  assert.equal(snapshot.notice, 'conflict-copy');
  assert.equal(snapshot.notes.length, 2);
  const remote = snapshot.notes.find((note) => note.id === id);
  const copy = snapshot.notes.find((note) => note.id !== id);
  assert.equal(remote.html, 'from A');
  assert.equal(remote.version, 2);
  assert.equal(copy.html, 'from B');
  assert.equal(copy.version, 1);
  assert.ok(copy.z > remote.z);

  const server = harness.getNotes();
  assert.equal(server.length, 2);
  assert.equal(server.find((note) => note.id === id).html, 'from A');
  assert.equal(server.find((note) => note.id === id).version, 2);
  assert.equal(server.find((note) => note.id === copy.id).html, 'from B');
  assert.equal(server.find((note) => note.id === copy.id).version, 1);

  second.dismissNotice();
  assert.equal(second.getSnapshot().notice, null);
  await first.refresh();
  assert.equal(first.getSnapshot().notes.length, 2, 'the other window sees both versions after refresh');
  first.dispose();
  second.dispose();
});

test('a stale delete restores the remote edit instead of discarding it', async () => {
  const harness = createFetchHarness();
  const first = internals.createController({
    fetchImpl: harness.fetchImpl,
    saveDelayMs: 60_000,
    refreshIntervalMs: 0,
  });
  const second = internals.createController({
    fetchImpl: harness.fetchImpl,
    saveDelayMs: 60_000,
    refreshIntervalMs: 0,
  });
  await first.start();
  await second.start();
  const id = first.createNote({ viewport: { width: 1280, height: 800 } });
  await first.flushNow();
  await second.refresh();

  first.updateNote(id, { html: 'edited in A' });
  await first.flushNow();
  second.deleteNote(id);
  assert.equal(second.getSnapshot().notes.length, 0);
  await second.flushNow();

  const snapshot = second.getSnapshot();
  assert.equal(snapshot.notes.length, 1);
  assert.equal(snapshot.notes[0].id, id);
  assert.equal(snapshot.notes[0].html, 'edited in A');
  assert.equal(snapshot.notes[0].version, 2);
  assert.equal(snapshot.notice, 'conflict-refreshed');
  assert.equal(snapshot.sync, 'idle');
  assert.equal(harness.getNotes().length, 1);
  first.dispose();
  second.dispose();
});

test('apply registers dictionaries, the controller lifecycle, the overlay, the main panel, and its sidebar entry', async () => {
  const harness = createFetchHarness();
  const windowObject = {
    innerWidth: 1440,
    innerHeight: 900,
    fetch: harness.fetchImpl,
  };
  const bundle = loadBundle({ windowObject });
  const effects = [];
  const dictionaries = [];
  const injections = [];
  const registrations = [];
  const ctx = {
    effect(factory, label) {
      const cleanup = factory();
      effects.push({ label, cleanup });
      return cleanup;
    },
    locale: {
      register(ns, dicts) {
        dictionaries.push({ ns, dicts });
        return () => {};
      },
      bind() {
        return (key) => key;
      },
    },
    slots: {
      inject(name, callback) {
        injections.push(name);
        callback();
        return () => {};
      },
      register(options, component) {
        registrations.push({ options, component });
        return () => {};
      },
    },
  };
  bundle.exports.apply(ctx);
  await waitFor(() => registrations[0]?.options.inject().controller.getSnapshot().status === 'ready');

  assert.deepEqual(bundle.exports.inject, ['slots', 'locale']);
  assert.deepEqual(effects.map((effect) => effect.label), ['sticky-notes: dictionaries', 'sticky-notes: controller']);
  assert.equal(dictionaries.length, 1);
  assert.equal(dictionaries[0].ns, 'sticky-notes');
  assert.deepEqual(Object.keys(dictionaries[0].dicts).sort(), ['en', 'zh']);
  assert.deepEqual(injections, ['shell.overlay', 'main', 'sidebar.panellist']);
  assert.equal(registrations.length, 3);
  const overlay = registrations.find((entry) => entry.options.name === 'shell.overlay');
  const { options, component } = overlay;
  assert.equal(options.name, 'shell.overlay');
  assert.equal(options.id, 'sticky-notes.overlay');
  assert.equal(options.order, 40);
  assert.equal(options.locale, 'sticky-notes');
  assert.equal(typeof component, 'function');
  const face = options.inject();
  assert.deepEqual(Object.keys(face), ['controller']);
  assert.equal(typeof face.controller.getSnapshot, 'function');

  const panel = registrations.find((entry) => entry.options.name === 'main');
  assert.equal(panel.options.key, 'sticky-notes');
  assert.equal(panel.options.locale, 'sticky-notes');
  assert.equal(typeof panel.component, 'function');
  assert.equal(panel.options.inject().controller, face.controller);

  const sidebar = registrations.find((entry) => entry.options.name === 'sidebar.panellist');
  assert.equal(sidebar.options.id, panel.options.key, 'the sidebar entry addresses the main panel');
  assert.equal(sidebar.options.order, 40);
  assert.equal(sidebar.options.locale, 'sticky-notes');
  assert.equal(typeof sidebar.options.label, 'function');
  assert.equal(sidebar.options.label(), 'launcherLabel');
  const icon = sidebar.component({ size: 22, active: true });
  assert.equal(typeof icon.type, 'function');
  assert.equal(icon.props.size, 22);

  for (const effect of effects.reverse()) {
    if (typeof effect.cleanup === 'function') effect.cleanup();
  }
});
