/**
 * Render the real panel in jsdom through the actual browser bundle and React.
 * Covers adding, previewing edits, colour/tilt, click feedback, resizing,
 * keyboard movement, pointer dragging, auto-save on switch, and deletion.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { window, document } from './browser-env.js';

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');
const { loadBundle } = await import('./load-bundle.js');

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** Small in-memory Host double; the Host itself is covered by host.test.js. */
function createFetchHarness() {
  let revision = 0;
  let notes = [];
  const fetchImpl = async (_url, init = {}) => {
    const method = init.method ?? 'GET';
    if (method === 'GET') return jsonResponse({ revision, notes });
    const op = JSON.parse(init.body);
    if (op.op === 'save') {
      const index = notes.findIndex((note) => note.id === op.note.id);
      const existing = index === -1 ? undefined : notes[index];
      if (op.baseVersion !== (existing?.version ?? 0)) {
        return jsonResponse({ error: 'conflict', note: existing ?? null, revision }, 409);
      }
      revision += 1;
      const stored = {
        ...op.note,
        version: (existing?.version ?? 0) + 1,
        createdAt: existing?.createdAt ?? op.note.createdAt,
        updatedAt: Date.now(),
      };
      if (index === -1) notes.push(stored);
      else notes[index] = stored;
      return jsonResponse({ revision, note: stored });
    }
    if (op.op === 'saveMany') {
      const updated = [];
      for (const change of op.changes) {
        const index = notes.findIndex((note) => note.id === change.note.id);
        const existing = index === -1 ? undefined : notes[index];
        if (change.baseVersion !== (existing?.version ?? 0)) {
          return jsonResponse({ error: 'conflict', note: existing ?? null, revision }, 409);
        }
        const stored = {
          ...change.note,
          version: (existing?.version ?? 0) + 1,
          createdAt: existing?.createdAt ?? change.note.createdAt,
          updatedAt: Date.now(),
        };
        if (index === -1) notes.push(stored);
        else notes[index] = stored;
        updated.push(stored);
      }
      revision += 1;
      return jsonResponse({ revision, notes: updated });
    }
    if (op.op === 'delete') {
      const existing = notes.find((note) => note.id === op.id);
      if (existing && existing.version !== op.baseVersion) {
        return jsonResponse({ error: 'conflict', note: existing, revision }, 409);
      }
      notes = notes.filter((note) => note.id !== op.id);
      revision += 1;
      return jsonResponse({ revision, id: op.id, deleted: true });
    }
    return jsonResponse({ error: 'invalid_operation' }, 400);
  };
  return { fetchImpl, notes: () => notes, postCount: () => revision };
}

function setNativeValue(element, value) {
  const prototype =
    element instanceof window.HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value').set;
  setter.call(element, value);
  element.dispatchEvent(new window.Event('input', { bubbles: true }));
  if (element.type === 'range') {
    element.dispatchEvent(new window.Event('change', { bubbles: true }));
  }
}

function click(element) {
  element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
}

function keydown(element, key, options = {}) {
  element.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...options }));
}

function pointerLike(type, clientX, clientY, pointerId = 1) {
  const event = new window.MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    button: 0,
  });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  return event;
}

async function flush(ms = 0) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

function noteByTitle(container, title) {
  return [...container.querySelectorAll('.stw-card')].find(
    (card) => card.querySelector('.stw-card-title')?.textContent === title,
  );
}

function mainByTitle(container, title) {
  return noteByTitle(container, title)?.querySelector('.stw-card-main');
}

function rect(left, top, width, height) {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON() {
      return this;
    },
  };
}

function mountPanel(t, internals, harness, extraOptions = {}) {
  const controller = internals.createController({
    fetchImpl: harness.fetchImpl,
    refreshIntervalMs: 0,
    windowObject: window,
    ...extraOptions,
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  t.after(async () => {
    await act(async () => root.unmount());
    container.remove();
    controller.dispose();
  });
  return { controller, container, root };
}

test('the wall adds, previews, recolours, tilts, resizes, moves, drags, and deletes notes', async (t) => {
  const bundle = loadBundle({
    windowObject: window,
    document,
    DOMParser: window.DOMParser,
    modules: { react: React },
  });
  const x = bundle.exports.__internals;
  const harness = createFetchHarness();
  const { controller, container, root } = mountPanel(t, x, harness);
  await controller.start();
  const translate = (key) => x.zh[key];

  const originalAnimate = window.Element.prototype.animate;
  const animateCalls = [];
  window.Element.prototype.animate = function animate(keyframes, options) {
    animateCalls.push({ element: this, keyframes, options });
    return { cancel() {} };
  };
  t.after(() => {
    window.Element.prototype.animate = originalAnimate;
  });

  await act(async () => {
    root.render(React.createElement(x.StickyWallPanel, { controller, t: translate }));
  });

  assert.equal(container.querySelectorAll('.stw-slot').length, 16);
  assert.equal(container.querySelectorAll('.stw-card').length, 0);
  assert.equal(container.querySelector('.stw-title').textContent, '便签墙');
  assert.equal(container.querySelector('.stw-count').textContent, '0 / 16 张');
  assert.equal(container.querySelectorAll('.stw-swatch').length, 6);
  assert.equal(container.querySelector('.stw-custom input').type, 'color');
  assert.equal(container.querySelector('.stw-tilt input').value, '-1.5');
  assert.equal(container.querySelector('.stw-tilt output').textContent, '-1.5°');

  const titleInput = container.querySelector('.stw-title-input');
  const bodyInput = container.querySelector('.stw-body-input');
  const primary = container.querySelector('.stw-primary');
  assert.equal(primary.textContent, '添加到墙上');
  assert.equal(primary.disabled, true);

  await act(async () => {
    setNativeValue(titleInput, '产品灵感');
  });
  await act(async () => {
    setNativeValue(bodyInput, '给每个想法，一个落脚的地方。');
  });
  await act(async () => {
    click(container.querySelector('[data-stw-color="mint"]'));
  });
  await act(async () => {
    setNativeValue(container.querySelector('.stw-tilt input'), '2');
  });
  assert.equal(container.querySelector('.stw-composer').style.getPropertyValue('--stw-bg'), '#bce8d9');
  assert.equal(container.querySelector('.stw-tilt output').textContent, '+2°');
  assert.equal(container.querySelector('[data-stw-color="mint"]').getAttribute('aria-pressed'), 'true');
  assert.equal(container.querySelector('.stw-primary').disabled, false);

  await act(async () => {
    click(container.querySelector('.stw-primary'));
  });
  await flush();

  let cards = container.querySelectorAll('.stw-card');
  assert.equal(cards.length, 1);
  let card = cards[0];
  assert.equal(card.querySelector('.stw-card-title').textContent, '产品灵感');
  assert.equal(card.querySelector('.stw-card-body').textContent, '给每个想法，一个落脚的地方。');
  assert.equal(card.style.getPropertyValue('--stw-bg'), '#bce8d9');
  assert.equal(card.getAttribute('data-stw-tilt'), '2');
  assert.equal(card.getAttribute('data-stw-size'), '1x1');
  assert.equal(card.parentElement.style.gridColumn, '1 / span 1');
  assert.equal(card.parentElement.style.gridRow, '1 / span 1');
  assert.equal(card.querySelector('.stw-card-time').textContent, '刚刚');
  assert.equal(harness.notes()[0].title, '产品灵感');
  assert.equal(container.querySelector('.stw-title-input').value, '');
  assert.equal(container.querySelector('.stw-body-input').value, '');
  assert.equal(container.querySelector('.stw-primary').disabled, true);
  assert.equal(container.querySelector('[data-stw-color="butter"]').getAttribute('aria-pressed'), 'true');
  assert.equal(container.querySelector('.stw-tilt output').textContent, '+1°');
  assert.equal(container.querySelector('.stw-count').textContent, '1 / 16 张');

  await act(async () => {
    click(card.querySelector('.stw-card-main'));
  });
  assert.equal(animateCalls.length, 1, 'clicking a card kicks off the tap animation');
  assert.equal(animateCalls[0].options.duration, 340);
  assert.equal(animateCalls[0].keyframes.length, 4);
  assert.ok(card.querySelector('.stw-ripple'), 'the click ripple is rendered');
  card = container.querySelector('.stw-card');
  assert.equal(card.classList.contains('is-editing'), true);
  assert.equal(card.querySelector('.stw-card-main').getAttribute('aria-pressed'), 'true');
  assert.equal(container.querySelector('.stw-title-input').value, '产品灵感');
  assert.equal(container.querySelector('.stw-body-input').value, '给每个想法，一个落脚的地方。');
  assert.equal(container.querySelector('[data-stw-color="mint"]').getAttribute('aria-pressed'), 'true');
  assert.equal(container.querySelector('.stw-tilt input').value, '2');
  assert.equal(container.querySelector('.stw-primary').textContent, '保存修改');
  assert.equal(container.querySelector('.stw-primary').disabled, true);
  assert.ok(container.querySelector('.stw-danger-text'));
  assert.equal(document.activeElement, container.querySelector('.stw-title-input'));
  const writesBeforeShortcut = harness.postCount();
  await act(async () => {
    keydown(container.querySelector('.stw-title-input'), 'Enter', { ctrlKey: true });
  });
  await flush();
  assert.equal(harness.postCount(), writesBeforeShortcut, 'Ctrl+Enter respects the disabled save button');

  await act(async () => {
    setNativeValue(container.querySelector('.stw-title-input'), '更新后的想法');
  });
  await act(async () => {
    setNativeValue(container.querySelector('.stw-body-input'), '新的正文');
  });
  await act(async () => {
    setNativeValue(container.querySelector('.stw-custom input'), '#336699');
  });
  assert.equal(container.querySelector('.stw-custom').classList.contains('is-selected'), true);
  assert.equal(container.querySelector('.stw-custom-visual').style.background, 'rgb(51, 102, 153)');
  card = container.querySelector('.stw-card');
  assert.equal(card.style.getPropertyValue('--stw-bg'), '#336699');
  assert.equal(card.querySelector('.stw-card-title').textContent, '更新后的想法');
  await act(async () => {
    click(container.querySelector('[data-stw-color="lilac"]'));
  });
  assert.equal(container.querySelector('.stw-custom').classList.contains('is-selected'), false);
  await act(async () => {
    setNativeValue(container.querySelector('.stw-tilt input'), '-2.5');
  });
  card = container.querySelector('.stw-card');
  assert.equal(card.querySelector('.stw-card-title').textContent, '更新后的想法', 'the selected card previews live draft text');
  assert.equal(card.querySelector('.stw-card-body').textContent, '新的正文');
  assert.equal(card.style.getPropertyValue('--stw-bg'), '#d9c8f2');
  assert.equal(card.getAttribute('data-stw-tilt'), '-2.5');
  assert.equal(container.querySelector('.stw-tilt output').textContent, '-2.5°');
  assert.equal(container.querySelector('.stw-primary').disabled, false);

  await act(async () => {
    click(container.querySelector('.stw-primary'));
  });
  await flush();
  card = container.querySelector('.stw-card');
  assert.equal(card.classList.contains('is-editing'), false);
  assert.equal(card.querySelector('.stw-card-title').textContent, '更新后的想法');
  assert.equal(card.querySelector('.stw-card-body').textContent, '新的正文');
  assert.equal(card.style.getPropertyValue('--stw-bg'), '#d9c8f2');
  assert.equal(card.getAttribute('data-stw-tilt'), '-2.5');
  assert.equal(harness.notes()[0].body, '新的正文');
  assert.equal(harness.notes()[0].tilt, -2.5);
  assert.equal(container.querySelector('.stw-primary').textContent, '添加到墙上');

  await act(async () => {
    click(card.querySelector('.stw-card-resize'));
  });
  const sizeOptions = [...container.querySelectorAll('.stw-size-option')];
  assert.equal(sizeOptions.length, 4);
  assert.equal(sizeOptions.find((button) => button.dataset.stwSize === '1x1').getAttribute('aria-pressed'), 'true');
  assert.equal(sizeOptions.find((button) => button.dataset.stwSize === '2x2').disabled, false);
  await act(async () => {
    click(sizeOptions.find((button) => button.dataset.stwSize === '2x2'));
  });
  await flush();
  card = container.querySelector('.stw-card');
  assert.equal(card.getAttribute('data-stw-size'), '2x2');
  assert.equal(card.parentElement.style.gridColumn, '1 / span 2');
  assert.equal(card.parentElement.style.gridRow, '1 / span 2');
  assert.equal(container.querySelector('.stw-size-menu'), null);
  assert.equal(harness.notes()[0].w, 2);
  assert.equal(harness.notes()[0].h, 2);
  assert.equal(document.activeElement, card.querySelector('.stw-card-resize'), 'focus returns to the resize trigger');

  await act(async () => {
    keydown(card.querySelector('.stw-card-main'), 'ArrowRight', { altKey: true });
  });
  await flush();
  card = container.querySelector('.stw-card');
  assert.equal(card.parentElement.style.gridColumn, '2 / span 2');
  assert.equal(card.parentElement.style.gridRow, '1 / span 2');
  assert.equal(harness.notes()[0].col, 1);
  assert.match(container.querySelector('[aria-live="polite"]').textContent, /第 1 行第 2 列/);

  await act(async () => {
    setNativeValue(container.querySelector('.stw-title-input'), '第二张');
  });
  await act(async () => {
    setNativeValue(container.querySelector('.stw-body-input'), '拖我');
  });
  await act(async () => {
    click(container.querySelector('.stw-primary'));
  });
  await flush();
  cards = container.querySelectorAll('.stw-card');
  assert.equal(cards.length, 2);
  const second = noteByTitle(container, '第二张');
  assert.equal(second.parentElement.style.gridColumn, '1 / span 1');
  assert.equal(second.parentElement.style.gridRow, '1 / span 1');

  const board = container.querySelector('[data-stw-board]');
  board.getBoundingClientRect = () => rect(100, 200, 1000, 800);
  second.getBoundingClientRect = () => rect(100, 200, 235, 185);
  const secondMain = second.querySelector('.stw-card-main');
  await act(async () => {
    secondMain.dispatchEvent(pointerLike('pointerdown', 217, 292));
  });
  await act(async () => {
    secondMain.dispatchEvent(pointerLike('pointermove', 965, 905));
  });
  const dropTarget = container.querySelector('.stw-drop');
  assert.ok(dropTarget, 'dragging shows the drop target');
  assert.equal(dropTarget.classList.contains('is-blocked'), false);
  assert.equal(dropTarget.style.gridColumn, '4 / span 1');
  assert.equal(dropTarget.style.gridRow, '4 / span 1');
  await act(async () => {
    secondMain.dispatchEvent(pointerLike('pointerup', 965, 905));
  });
  await flush(5);
  const movedSecond = noteByTitle(container, '第二张');
  assert.equal(movedSecond.parentElement.style.gridColumn, '4 / span 1');
  assert.equal(movedSecond.parentElement.style.gridRow, '4 / span 1');
  assert.equal(harness.notes().find((note) => note.title === '第二张').col, 3);
  assert.equal(harness.notes().find((note) => note.title === '第二张').row, 3);

  await act(async () => {
    click(mainByTitle(container, '第二张'));
  });
  assert.equal(container.querySelector('.stw-title-input').value, '第二张');
  assert.equal(container.querySelector('.stw-body-input').value, '拖我');
  await act(async () => {
    click(container.querySelector('.stw-danger-text'));
  });
  const alert = container.querySelector('.stw-confirm[role="alertdialog"]');
  assert.ok(alert);
  assert.equal(alert.getAttribute('aria-labelledby'), 'stw-confirm-text');
  assert.equal(document.activeElement, container.querySelector('.stw-confirm .stw-text-btn'));
  await act(async () => {
    document.body.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' }));
  });
  assert.equal(container.querySelector('.stw-confirm'), null);
  assert.equal(document.activeElement, container.querySelector('.stw-danger-text'), 'Escape returns focus to Delete');
  await act(async () => {
    click(container.querySelector('.stw-danger-text'));
  });
  await act(async () => {
    click(container.querySelector('.stw-confirm .stw-text-btn'));
  });
  assert.equal(container.querySelector('.stw-confirm'), null);
  await act(async () => {
    click(container.querySelector('.stw-danger-text'));
  });
  await act(async () => {
    click(container.querySelector('.stw-danger-btn'));
  });
  await flush();
  assert.equal(container.querySelectorAll('.stw-card').length, 1);
  assert.equal(noteByTitle(container, '第二张'), undefined);
  assert.equal(container.querySelector('.stw-title-input').value, '');
  assert.equal(container.querySelector('.stw-count').textContent, '1 / 16 张');
  assert.equal(harness.notes().length, 1);
  assert.match(container.querySelector('[aria-live="polite"]').textContent, /便签已删除/);
});

test('clicking another card saves the dirty editor before switching', async (t) => {
  const bundle = loadBundle({
    windowObject: window,
    document,
    DOMParser: window.DOMParser,
    modules: { react: React },
  });
  const x = bundle.exports.__internals;
  const harness = createFetchHarness();
  const { controller, container, root } = mountPanel(t, x, harness);
  await controller.start();
  await controller.saveDraft(
    { id: 'n-a', title: 'A', body: '第一张', color: '#ffe6a3', tilt: -1.5, col: 0, row: 0, w: 1, h: 1, createdAt: 1, updatedAt: 1, version: 0 },
    { baseVersion: 0 },
  );
  await controller.saveDraft(
    { id: 'n-b', title: 'B', body: '第二张', color: '#c7e5fc', tilt: 1, col: 1, row: 0, w: 1, h: 1, createdAt: 1, updatedAt: 1, version: 0 },
    { baseVersion: 0 },
  );
  await act(async () => {
    root.render(React.createElement(x.StickyWallPanel, { controller, t: (key) => x.zh[key] }));
  });
  assert.equal(container.querySelectorAll('.stw-card').length, 2);

  await act(async () => {
    click(mainByTitle(container, 'A'));
  });
  await act(async () => {
    setNativeValue(container.querySelector('.stw-title-input'), 'A 已修改');
  });
  await act(async () => {
    click(mainByTitle(container, 'B'));
  });
  await flush(20);

  assert.equal(harness.notes().find((note) => note.id === 'n-a').title, 'A 已修改');
  assert.equal(container.querySelector('.stw-title-input').value, 'B');
  assert.equal(container.querySelector('.stw-body-input').value, '第二张');
  assert.equal(noteByTitle(container, 'A 已修改').classList.contains('is-editing'), false);
  assert.equal(noteByTitle(container, 'B').classList.contains('is-editing'), true);
});

test('a local move cannot advance the draft token past a remote content change', async (t) => {
  const bundle = loadBundle({
    windowObject: window,
    document,
    DOMParser: window.DOMParser,
    modules: { react: React },
  });
  const x = bundle.exports.__internals;
  const harness = createFetchHarness();
  const { controller, container, root } = mountPanel(t, x, harness);
  const remote = x.createController({
    fetchImpl: harness.fetchImpl,
    refreshIntervalMs: 0,
    windowObject: window,
  });
  t.after(() => remote.dispose());
  await Promise.all([controller.start(), remote.start()]);
  const createdX = await remote.saveDraft(
    { id: 'n-x', title: 'X', body: '本地正文', color: '#ffe6a3', tilt: 0, col: 0, row: 0, w: 1, h: 1, createdAt: 1, updatedAt: 1, version: 0 },
    { baseVersion: 0 },
  );
  await remote.saveDraft(
    { id: 'n-y', title: 'Y', body: '邻居', color: '#bce8d9', tilt: 1, col: 0, row: 0, w: 1, h: 1, createdAt: 1, updatedAt: 1, version: 0 },
    { baseVersion: 0 },
  );
  await controller.load();
  await act(async () => {
    root.render(React.createElement(x.StickyWallPanel, { controller, t: (key) => x.zh[key] }));
  });

  await act(async () => {
    click(mainByTitle(container, 'X'));
  });
  await act(async () => {
    setNativeValue(container.querySelector('.stw-title-input'), '本地草稿');
  });
  await remote.saveDraft(
    { ...createdX.note, title: '远端已保存' },
    { baseVersion: createdX.note.version },
  );
  await act(async () => {
    await controller.load();
  });

  await act(async () => {
    keydown(mainByTitle(container, 'Y'), 'ArrowLeft', { altKey: true });
  });
  await flush(20);
  const movedX = controller.getSnapshot().notes.find((note) => note.id === 'n-x');
  assert.equal(movedX.title, '远端已保存');
  assert.equal(movedX.col, 1);
  assert.equal(movedX.version, 3, 'the swap touched the remote note after the refresh');
  assert.deepEqual(
    [...container.querySelectorAll('.stw-card-title')].map((node) => node.textContent),
    ['Y', '本地草稿'],
    'DOM and Tab order follow the visual row-major grid after a swap',
  );

  await act(async () => {
    click(container.querySelector('.stw-primary'));
  });
  await flush(20);
  const storedX = harness.notes().find((note) => note.id === 'n-x');
  assert.equal(storedX.title, '远端已保存');
  assert.equal(storedX.version, 3, 'saving the stale draft raises a conflict instead of overwriting');
  assert.match(container.querySelector('.stw-notice').textContent, /其他窗口/);
  assert.equal(container.querySelector('.stw-title-input').value, '本地草稿');
});

test('a delete conflict refreshes the draft version and the second confirmation succeeds', async (t) => {
  const bundle = loadBundle({
    windowObject: window,
    document,
    DOMParser: window.DOMParser,
    modules: { react: React },
  });
  const x = bundle.exports.__internals;
  const harness = createFetchHarness();
  const { controller, container, root } = mountPanel(t, x, harness);
  const remote = x.createController({
    fetchImpl: harness.fetchImpl,
    refreshIntervalMs: 0,
    windowObject: window,
  });
  t.after(() => remote.dispose());
  await Promise.all([controller.start(), remote.start()]);
  const created = await remote.saveDraft(
    { id: 'n-del', title: '待删除', body: '旧内容', color: '#ffe6a3', tilt: 0, col: 0, row: 0, w: 1, h: 1, createdAt: 1, updatedAt: 1, version: 0 },
    { baseVersion: 0 },
  );
  await controller.load();
  await act(async () => {
    root.render(React.createElement(x.StickyWallPanel, { controller, t: (key) => x.zh[key] }));
  });
  await act(async () => {
    click(mainByTitle(container, '待删除'));
  });
  await remote.saveDraft(
    { ...created.note, title: '远端修改' },
    { baseVersion: created.note.version },
  );
  await act(async () => {
    await controller.load();
  });

  await act(async () => {
    click(container.querySelector('.stw-danger-text'));
  });
  await act(async () => {
    click(container.querySelector('.stw-danger-btn'));
  });
  await flush(20);
  assert.match(container.querySelector('.stw-notice').textContent, /其他窗口/);
  assert.equal(noteByTitle(container, '待删除').classList.contains('is-editing'), true);
  assert.equal(harness.notes().length, 1);
  assert.equal(document.activeElement, container.querySelector('.stw-danger-text'), 'a failed delete returns focus to Delete');

  await act(async () => {
    click(container.querySelector('.stw-danger-text'));
  });
  await act(async () => {
    click(container.querySelector('.stw-danger-btn'));
  });
  await flush(20);
  assert.equal(container.querySelectorAll('.stw-card').length, 0);
  assert.equal(harness.notes().length, 0);
  assert.equal(controller.getSnapshot().notes.length, 0);
  assert.equal(container.querySelector('.stw-title-input').value, '');
});

test('a lost create response retries with the same draft id and does not duplicate the note', async (t) => {
  const bundle = loadBundle({
    windowObject: window,
    document,
    DOMParser: window.DOMParser,
    modules: { react: React },
  });
  const x = bundle.exports.__internals;
  const harness = createFetchHarness();
  let dropFirstSave = true;
  const flaky = {
    fetchImpl: async (url, init = {}) => {
      const response = await harness.fetchImpl(url, init);
      if (dropFirstSave && init.method === 'POST' && JSON.parse(init.body).op === 'save') {
        dropFirstSave = false;
        throw new Error('response lost after commit');
      }
      return response;
    },
  };
  const { controller, container, root } = mountPanel(t, x, flaky);
  await controller.start();
  await act(async () => {
    root.render(React.createElement(x.StickyWallPanel, { controller, t: (key) => x.zh[key] }));
  });
  await act(async () => {
    setNativeValue(container.querySelector('.stw-title-input'), '只应保存一次');
  });
  await act(async () => {
    setNativeValue(container.querySelector('.stw-body-input'), '响应丢失后重试');
  });
  await act(async () => {
    click(container.querySelector('.stw-primary'));
  });
  await flush(20);
  assert.equal(container.querySelectorAll('.stw-card').length, 0);
  assert.equal(container.querySelector('.stw-notice').textContent.includes('添加失败'), true);
  assert.equal(container.querySelector('.stw-title-input').value, '只应保存一次');
  assert.equal(harness.notes().length, 1);

  await act(async () => {
    click(container.querySelector('.stw-primary'));
  });
  await flush(20);
  assert.equal(container.querySelectorAll('.stw-card').length, 1);
  assert.equal(harness.notes().length, 1);
  assert.equal(container.querySelector('.stw-title-input').value, '');
  assert.equal(container.querySelector('.stw-notice'), null);
});

test('a full wall blocks new drafts with a visible reason, keeps cards reachable, and can discard the draft', async (t) => {
  const bundle = loadBundle({
    windowObject: window,
    document,
    DOMParser: window.DOMParser,
    modules: { react: React },
  });
  const x = bundle.exports.__internals;
  const harness = createFetchHarness();
  const { controller, container, root } = mountPanel(t, x, harness);
  const remote = x.createController({
    fetchImpl: harness.fetchImpl,
    refreshIntervalMs: 0,
    windowObject: window,
  });
  t.after(() => remote.dispose());
  await Promise.all([controller.start(), remote.start()]);
  for (let index = 0; index < 15; index += 1) {
    const saved = await controller.saveDraft(
      {
        id: `n-${index}`,
        title: `便签 ${index + 1}`,
        body: '',
        color: '#ffe6a3',
        tilt: 0,
        col: 0,
        row: 0,
        w: 1,
        h: 1,
        createdAt: 1,
        updatedAt: 1,
        version: 0,
      },
      { baseVersion: 0 },
    );
    assert.equal(saved.ok, true);
  }
  await act(async () => {
    root.render(React.createElement(x.StickyWallPanel, { controller, t: (key) => x.zh[key] }));
  });
  assert.equal(container.querySelectorAll('.stw-card').length, 15);
  assert.equal(container.querySelector('.stw-blocked-note'), null);
  const titleInput = container.querySelector('.stw-title-input');
  assert.equal(titleInput.readOnly, false);
  await act(async () => {
    setNativeValue(titleInput, '挤不进去的草稿');
  });
  await remote.load();
  await remote.saveDraft(
    { id: 'n-last', title: '最后一张', body: '', color: '#c7e5fc', tilt: 1, col: 0, row: 0, w: 1, h: 1, createdAt: 1, updatedAt: 1, version: 0 },
    { baseVersion: 0 },
  );
  await act(async () => {
    await controller.load();
  });
  await flush(20);

  assert.equal(container.querySelectorAll('.stw-card').length, 16);
  assert.equal(container.querySelector('.stw-count').textContent, '16 / 16 张');
  const blocked = container.querySelector('.stw-blocked-note');
  assert.ok(blocked);
  assert.equal(blocked.getAttribute('role'), 'status');
  assert.match(blocked.textContent, /1×1 空位/);
  assert.equal(container.querySelector('.stw-primary').disabled, true);
  assert.equal(container.querySelector('.stw-title-input').readOnly, true);
  assert.equal(container.querySelector('.stw-title-input').value, '挤不进去的草稿');
  const discard = [...container.querySelectorAll('.stw-text-btn')].find((button) => button.textContent === '丢弃草稿');
  assert.ok(discard, 'a blocked draft can be discarded');
  const writesBefore = harness.postCount();
  await act(async () => {
    keydown(container.querySelector('.stw-title-input'), 'Enter', { ctrlKey: true });
  });
  await flush();
  assert.equal(harness.postCount(), writesBefore, 'Ctrl+Enter cannot bypass the blocked add button');

  await act(async () => {
    click(discard);
  });
  assert.equal(container.querySelector('.stw-title-input').value, '');
  assert.equal([...container.querySelectorAll('.stw-text-btn')].some((button) => button.textContent === '丢弃草稿'), false);
  assert.ok(container.querySelector('.stw-blocked-note'));
  await act(async () => {
    click(mainByTitle(container, '便签 1'));
  });
  assert.equal(container.querySelector('.stw-title-input').value, '便签 1');
  assert.equal(container.querySelector('.stw-title-input').readOnly, false, 'existing cards stay editable when the wall is full');
  assert.equal(container.querySelector('.stw-blocked-note'), null);
});
