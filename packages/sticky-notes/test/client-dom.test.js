/**
 * Render the actual overlay through the real React module table in jsdom.
 * This exercises hook order, layer -> card -> dock composition, palette
 * controls, text editing events, delete confirmation, and persistence calls.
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

function createFetchHarness() {
  let revision = 0;
  let notes = [];
  const posts = [];
  const fetchImpl = async (_url, init = {}) => {
    const method = init.method ?? 'GET';
    if (method === 'GET') return jsonResponse({ revision, notes });
    const op = JSON.parse(init.body);
    posts.push(op);
    revision += 1;
    if (op.op === 'save') {
      const index = notes.findIndex((note) => note.id === op.note.id);
      const version = (index === -1 ? 0 : notes[index].version) + 1;
      const stored = { ...op.note, version, updatedAt: op.note.updatedAt + 1 };
      if (index === -1) notes.push(stored);
      else notes[index] = stored;
      return jsonResponse({ revision, note: stored });
    }
    const existing = notes.find((note) => note.id === op.id);
    if (existing !== undefined && existing.version !== op.baseVersion) {
      return jsonResponse({ error: 'conflict', note: existing, revision }, 409);
    }
    notes = notes.filter((note) => note.id !== op.id);
    return jsonResponse({ revision, id: op.id, deleted: true });
  };
  return { fetchImpl, posts, notes: () => notes };
}

function setNativeValue(input, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, value);
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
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

test('the overlay creates, edits, recolors with validation, confirms deletion, and persists each step', async (t) => {
  const bundle = loadBundle({
    windowObject: window,
    document,
    DOMParser: window.DOMParser,
    modules: { react: React },
  });
  const internals = bundle.exports.__internals;
  const harness = createFetchHarness();
  const controller = internals.createController({
    fetchImpl: harness.fetchImpl,
    saveDelayMs: 60_000,
    refreshIntervalMs: 0,
  });
  await controller.start();
  const commands = [];
  const originalExecCommand = document.execCommand;
  document.execCommand = (command, _showUi, value) => {
    commands.push({ command, value });
    if (command === "insertText") {
      const activeEditor = document.querySelector(".dsn-editor");
      activeEditor.appendChild(document.createTextNode(value));
      activeEditor.dispatchEvent(new window.Event("input", { bubbles: true }));
    }
    return true;
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const translate = (key) => internals.zh[key];

  t.after(async () => {
    document.execCommand = originalExecCommand;
    await act(async () => root.unmount());
    container.remove();
    controller.dispose();
  });

  await act(async () => {
    root.render(React.createElement(internals.StickyNotesLayer, { controller, t: translate }));
  });

  assert.equal(container.querySelectorAll('.dsn-card').length, 0);
  const dockAdd = container.querySelector('.dsn-dock-add');
  assert.equal(dockAdd.getAttribute('aria-label'), '新建便签');

  await act(async () => {
    dockAdd.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });

  const card = container.querySelector('.dsn-card');
  assert.ok(card, 'clicking + renders a card');
  assert.equal(card.style.getPropertyValue('--sn-bg'), '#fff6bf');
  assert.equal(card.style.left, '1116px');
  assert.equal(card.style.top, '498px');
  assert.equal(card.getAttribute('role'), 'group');
  assert.equal(card.getAttribute('aria-label'), '便签: 空白便签');
  assert.equal(container.querySelectorAll('.dsn-card').length, 1);
  const editor = container.querySelector('.dsn-editor');
  assert.equal(editor.getAttribute('contenteditable'), 'true');
  assert.equal(editor.getAttribute('data-placeholder'), '记笔记…');
  assert.equal(document.activeElement, editor, 'a newly created note focuses its editor');
  assert.equal(container.querySelector('.dsn-toolbar').children.length, 7);
  assert.equal(container.querySelector('.dsn-dock-count').textContent, '1');

  await act(async () => {
    editor.innerHTML = '<b>买牛奶</b>';
    editor.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  assert.equal(controller.getSnapshot().notes[0].html, '<b>买牛奶</b>');
  assert.equal(container.querySelector('.dsn-dock-count').textContent, '1');

  for (const tool of ["bold", "italic", "underline", "strike", "bullets", "numbers", "clear"]) {
    const button = container.querySelector(`[data-dsn-tool="${tool}"]`);
    await act(async () => {
      button.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      button.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
  }
  for (const command of [
    "bold", "italic", "underline", "strikeThrough",
    "insertUnorderedList", "insertOrderedList", "removeFormat",
  ]) {
    assert.ok(commands.some((entry) => entry.command === command), `${command} should be issued by the toolbar`);
  }

  const pasteEvent = new window.Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(pasteEvent, "clipboardData", {
    value: { getData: (type) => (type === "text/plain" ? " 粘贴" : "") },
  });
  await act(async () => {
    editor.dispatchEvent(pasteEvent);
  });
  assert.equal(controller.getSnapshot().notes[0].html, "<b>买牛奶</b> 粘贴");
  assert.ok(commands.some((entry) => entry.command === "insertText" && entry.value === " 粘贴"));
  assert.equal(card.getAttribute('aria-label'), '便签: 买牛奶 粘贴');
  assert.equal(card.querySelector('.dsn-header').getAttribute('aria-label'), '便签顶部栏，按方向键移动便签 (买牛奶 粘贴)');

  await act(async () => {
    await controller.flushNow();
  });
  assert.equal(harness.posts.length, 1);
  assert.equal(harness.posts[0].note.html, "<b>买牛奶</b> 粘贴");

  const colorTrigger = container.querySelector('.dsn-color-btn');
  await act(async () => {
    colorTrigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  const palette = container.querySelector('[data-dsn-popover="color"]');
  assert.ok(palette);
  assert.equal(palette.querySelectorAll('[data-dsn-swatch]').length, 7);
  assert.equal(palette.querySelector('[data-dsn-swatch="yellow"]').getAttribute('aria-pressed'), 'true');

  const pink = palette.querySelector('[data-dsn-swatch="pink"]');
  await act(async () => {
    pink.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  assert.equal(container.querySelector('[data-dsn-popover="color"]'), null);
  assert.equal(card.style.getPropertyValue('--sn-bg'), '#fce2ea');
  assert.equal(controller.getSnapshot().notes[0].color, '#fce2ea');
  assert.equal(document.activeElement, colorTrigger, 'choosing a color returns focus to its trigger');
  await act(async () => {
    await controller.flushNow();
  });
  assert.equal(harness.posts.at(-1).note.color, '#fce2ea');

  await act(async () => {
    colorTrigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  const hexInput = container.querySelector('.dsn-hex-input');
  await act(async () => {
    setNativeValue(hexInput, '#12');
  });
  await act(async () => {
    container
      .querySelector('.dsn-hex-form')
      .dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  assert.equal(container.querySelector('.dsn-hint').textContent, '请输入 #RRGGBB 格式的颜色');
  assert.equal(controller.getSnapshot().notes[0].color, '#fce2ea');
  assert.equal(hexInput.getAttribute('aria-invalid'), 'true');

  await act(async () => {
    setNativeValue(hexInput, 'abc');
  });
  await act(async () => {
    container
      .querySelector('.dsn-hex-form')
      .dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  assert.equal(container.querySelector('.dsn-hint'), null);
  assert.equal(controller.getSnapshot().notes[0].color, '#aabbcc');
  assert.equal(card.style.getPropertyValue('--sn-bg'), '#aabbcc');

  await act(async () => {
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  assert.equal(container.querySelector('[data-dsn-popover="color"]'), null);
  assert.equal(document.activeElement, colorTrigger, 'Escape returns focus to the palette trigger');
  await act(async () => {
    await controller.flushNow();
  });
  assert.equal(harness.posts.at(-1).note.color, '#aabbcc');

  const resizeHandle = container.querySelector('.dsn-resize-handle');
  assert.ok(resizeHandle, 'the card exposes a resize handle');
  assert.equal(resizeHandle.getAttribute('aria-label'), '拖动调整便签大小，聚焦后可用方向键 (300 × 330 px)');
  const liveRegion = card.querySelector('.dsn-sr-only');
  assert.equal(liveRegion.getAttribute('role'), 'status');
  assert.equal(liveRegion.getAttribute('aria-live'), 'polite');
  assert.equal(liveRegion.textContent, '');
  assert.equal(card.style.width, '300px');
  assert.equal(card.style.height, '330px');

  const postsBeforeResize = harness.posts.length;
  await act(async () => {
    resizeHandle.dispatchEvent(pointerLike('pointerdown', 600, 600));
  });
  await act(async () => {
    resizeHandle.dispatchEvent(pointerLike('pointermove', 560, 550));
  });
  assert.equal(controller.getSnapshot().notes[0].width, 260);
  assert.equal(controller.getSnapshot().notes[0].height, 280);
  assert.equal(card.style.width, '260px');
  assert.equal(card.style.height, '280px');
  assert.equal(harness.posts.length, postsBeforeResize, 'resize previews do not hit the network');
  await act(async () => {
    resizeHandle.dispatchEvent(pointerLike('pointerup', 560, 550));
    await controller.flushNow();
  });
  assert.equal(harness.posts.at(-1).note.width, 260);
  assert.equal(harness.posts.at(-1).note.height, 280);
  assert.equal(liveRegion.textContent, '便签大小: 260 × 280 px');
  assert.equal(resizeHandle.getAttribute('aria-label'), '拖动调整便签大小，聚焦后可用方向键 (260 × 280 px)');

  await act(async () => {
    resizeHandle.focus();
    resizeHandle.dispatchEvent(new window.KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    }));
  });
  assert.equal(controller.getSnapshot().notes[0].width, 272);
  await act(async () => {
    resizeHandle.dispatchEvent(new window.KeyboardEvent('keydown', {
      key: 'ArrowUp',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    }));
    await controller.flushNow();
  });
  assert.equal(controller.getSnapshot().notes[0].height, 232);
  assert.equal(harness.posts.at(-1).note.width, 272);
  assert.equal(harness.posts.at(-1).note.height, 232);

  await act(async () => {
    resizeHandle.dispatchEvent(pointerLike('pointerdown', 600, 600));
  });
  await act(async () => {
    resizeHandle.dispatchEvent(pointerLike('pointermove', 3000, 3000));
  });
  assert.equal(controller.getSnapshot().notes[0].width, 316);
  assert.equal(controller.getSnapshot().notes[0].height, 394);
  assert.equal(controller.getSnapshot().notes[0].x, 1116, 'resizing never slides the card');
  assert.equal(controller.getSnapshot().notes[0].y, 498, 'resizing never slides the card');
  assert.equal(card.style.left, '1116px');
  assert.equal(card.style.top, '498px');
  assert.equal(card.style.width, '316px');
  assert.equal(card.style.height, '394px');
  await act(async () => {
    resizeHandle.dispatchEvent(pointerLike('pointerup', 3000, 3000));
    await controller.flushNow();
  });
  assert.equal(liveRegion.textContent, '便签大小: 316 × 394 px');

  const deleteTrigger = container.querySelector('.dsn-close-btn');
  await act(async () => {
    deleteTrigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  const confirm = container.querySelector('[data-dsn-popover="delete"]');
  assert.ok(confirm, 'a non-empty note asks for confirmation');
  assert.equal(controller.getSnapshot().notes.length, 1);
  assert.equal(document.activeElement, confirm.querySelector('.dsn-button'), 'cancel starts focused');

  const dangerButton = confirm.querySelector(".dsn-button-danger");
  dangerButton.focus();
  await act(async () => {
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
  });
  assert.equal(document.activeElement, confirm.querySelector(".dsn-button"), "Tab wraps inside the delete dialog");

  await act(async () => {
    confirm.querySelector(".dsn-button").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  });
  assert.equal(container.querySelector('[data-dsn-popover="delete"]'), null);
  assert.equal(controller.getSnapshot().notes.length, 1);
  assert.equal(document.activeElement, deleteTrigger);

  await act(async () => {
    deleteTrigger.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  });
  const confirmAgain = container.querySelector('[data-dsn-popover="delete"]');
  assert.ok(confirmAgain);
  await act(async () => {
    confirmAgain.querySelector('.dsn-button-danger').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
  });
  assert.equal(container.querySelector('.dsn-card'), null);
  assert.equal(container.querySelector('[data-dsn-popover="delete"]'), null);
  assert.equal(container.querySelector('.dsn-dock-count'), null);
  assert.equal(document.activeElement, dockAdd, 'deleting returns focus to the dock add button');
  await act(async () => {
    await controller.flushNow();
  });
  assert.equal(harness.posts.at(-1).op, 'delete');
  assert.equal(harness.posts.at(-1).id, harness.posts.at(-2).note.id);
  assert.equal(harness.posts.at(-1).baseVersion, harness.posts.at(-2).baseVersion + 1);
  assert.deepEqual(harness.notes(), []);
  assert.equal(controller.getSnapshot().sync, 'idle');
});

test('the main panel lists shared notes, creates and edits them, and resizes from its cards', async (t) => {
  const bundle = loadBundle({
    windowObject: window,
    document,
    DOMParser: window.DOMParser,
    modules: { react: React },
  });
  const internals = bundle.exports.__internals;
  const harness = createFetchHarness();
  const controller = internals.createController({
    fetchImpl: harness.fetchImpl,
    saveDelayMs: 60_000,
    refreshIntervalMs: 0,
  });
  await controller.start();

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const translate = (key) => internals.zh[key];

  t.after(async () => {
    await act(async () => root.unmount());
    container.remove();
    controller.dispose();
  });

  await act(async () => {
    root.render(React.createElement(internals.StickyNotesPanel, { controller, t: translate }));
  });

  assert.ok(container.querySelector('[data-dsh-sticky-notes-panel]'));
  assert.ok(container.querySelector('.dsn-panel-empty'), 'an empty account shows the empty state');
  const addButton = container.querySelector('.dsn-panel-add');
  assert.ok(addButton.textContent.includes('新建便签'));
  assert.equal(container.querySelector('.dsn-panel-count').textContent, '0 / 50');

  await act(async () => {
    addButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });

  assert.equal(controller.getSnapshot().notes.length, 1);
  assert.equal(container.querySelector('.dsn-panel-empty'), null);
  const card = container.querySelector('.dsn-card--panel');
  assert.ok(card, 'the new note appears as a panel card');
  assert.equal(card.getAttribute('role'), 'group');
  assert.equal(card.getAttribute('aria-label'), '便签: 空白便签');
  assert.equal(container.querySelector('.dsn-panel-count').textContent, '1 / 50');
  const editor = card.querySelector('.dsn-editor');
  assert.equal(document.activeElement, editor, 'creating from the panel focuses the new note');

  const header = card.querySelector('.dsn-header');
  assert.equal(header.getAttribute('aria-label'), null, 'panel cards do not advertise dragging');
  assert.equal(header.getAttribute('tabindex'), null);

  await act(async () => {
    editor.innerHTML = '<b>面板便签</b>';
    editor.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  assert.equal(controller.getSnapshot().notes[0].html, '<b>面板便签</b>');
  assert.equal(card.getAttribute('aria-label'), '便签: 面板便签');

  const resizeHandle = card.querySelector('.dsn-resize-handle');
  assert.ok(resizeHandle, 'panel cards resize through the same handle');
  await act(async () => {
    resizeHandle.dispatchEvent(pointerLike('pointerdown', 500, 500));
  });
  await act(async () => {
    resizeHandle.dispatchEvent(pointerLike('pointermove', 530, 470));
  });
  assert.equal(controller.getSnapshot().notes[0].width, 330);
  assert.equal(controller.getSnapshot().notes[0].height, 300);
  await act(async () => {
    resizeHandle.dispatchEvent(pointerLike('pointerup', 530, 470));
    await controller.flushNow();
  });
  assert.equal(harness.posts.at(-1).note.width, 330);
  assert.equal(harness.posts.at(-1).note.height, 300);
  assert.equal(harness.posts.at(-1).note.html, '<b>面板便签</b>');

  await act(async () => {
    header.querySelector('.dsn-add-btn').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  assert.equal(controller.getSnapshot().notes.length, 2);
  assert.equal(container.querySelectorAll('.dsn-card--panel').length, 2);
  assert.equal(container.querySelector('.dsn-panel-count').textContent, '2 / 50');
  assert.equal(document.activeElement, container.querySelectorAll('.dsn-editor')[1]);
});

test('opening the notes panel hides the floating layer; notes and sizes stay in sync after navigating back', async (t) => {
  const bundle = loadBundle({
    windowObject: window,
    document,
    DOMParser: window.DOMParser,
    modules: { react: React },
  });
  const internals = bundle.exports.__internals;
  const harness = createFetchHarness();
  const controller = internals.createController({
    fetchImpl: harness.fetchImpl,
    saveDelayMs: 60_000,
    refreshIntervalMs: 0,
  });
  await controller.start();

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const translate = (key) => internals.zh[key];

  t.after(async () => {
    await act(async () => root.unmount());
    container.remove();
    controller.dispose();
  });

  let activePanelId = 'sticky-notes';
  const usePanelInfo = (selector) => selector({ activePanelId });
  function renderSurface() {
    const children = [
      React.createElement(internals.StickyNotesLayer, {
        key: 'layer',
        controller,
        t: translate,
        usePanelInfo,
      }),
    ];
    if (activePanelId === 'sticky-notes') {
      children.push(
        React.createElement(internals.StickyNotesPanel, {
          key: 'panel',
          controller,
          t: translate,
        }),
      );
    }
    return React.createElement(React.Fragment, null, children);
  }

  await act(async () => {
    root.render(renderSurface());
  });

  assert.equal(container.querySelector('.dsn-layer'), null, 'the floating layer is hidden on the notes panel');
  assert.equal(container.querySelector('.dsn-dock'), null, 'the floating launcher is hidden too');
  assert.ok(container.querySelector('.dsn-panel'), 'the notes panel itself is shown');
  assert.equal(container.querySelectorAll('.dsn-card').length, 0);
  await act(async () => {
    container.querySelector('.dsn-panel-add').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  assert.equal(controller.getSnapshot().notes.length, 1);
  const panelCard = container.querySelector('.dsn-panel .dsn-card--panel');
  assert.ok(panelCard, 'the panel shows the new note');
  assert.equal(container.querySelectorAll('.dsn-card').length, 1, 'only the panel renders the note');
  assert.equal(container.querySelector('.dsn-layer'), null);
  assert.equal(container.querySelector('.dsn-dock'), null);
  assert.equal(container.querySelector('.dsn-panel-count').textContent, '1 / 50');

  await act(async () => {
    const panelEditor = panelCard.querySelector('.dsn-editor');
    panelEditor.innerHTML = '<i>共享</i>';
    panelEditor.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  assert.equal(controller.getSnapshot().notes[0].html, '<i>共享</i>');
  assert.equal(panelCard.getAttribute('aria-label'), '便签: 共享');

  // Navigate to an unrelated panel: the floating layer returns, showing the
  // note that was edited in the main panel.
  activePanelId = 'plugins';
  await act(async () => {
    root.render(renderSurface());
  });
  assert.equal(container.querySelector('.dsn-panel'), null);
  const overlayCard = container.querySelector('.dsn-layer .dsn-card');
  assert.ok(overlayCard, 'the floating layer shows the note again on another panel');
  assert.equal(overlayCard.querySelector('.dsn-editor').innerHTML, '<i>共享</i>');
  assert.equal(container.querySelector('.dsn-dock-count').textContent, '1');

  const overlayHandle = overlayCard.querySelector('.dsn-resize-handle');
  await act(async () => {
    overlayHandle.dispatchEvent(pointerLike('pointerdown', 600, 600));
  });
  await act(async () => {
    overlayHandle.dispatchEvent(pointerLike('pointermove', 610, 620));
  });
  assert.equal(controller.getSnapshot().notes[0].width, 310);
  assert.equal(controller.getSnapshot().notes[0].height, 350);
  assert.equal(overlayCard.style.width, '310px');
  assert.equal(overlayCard.style.height, '350px');
  await act(async () => {
    overlayHandle.dispatchEvent(pointerLike('pointerup', 610, 620));
  });

  // Reopen the notes panel: its card shows the size and content saved while
  // the floating layer was visible, and the floating layer hides again.
  activePanelId = 'sticky-notes';
  await act(async () => {
    root.render(renderSurface());
    await controller.flushNow();
  });
  assert.equal(container.querySelector('.dsn-layer'), null);
  assert.equal(container.querySelector('.dsn-dock'), null);
  const reopenedCard = container.querySelector('.dsn-panel .dsn-card--panel');
  assert.ok(reopenedCard);
  assert.equal(reopenedCard.querySelector('.dsn-editor').innerHTML, '<i>共享</i>');
  assert.equal(reopenedCard.style.width, '310px');
  assert.equal(reopenedCard.style.height, '350px');
  assert.equal(reopenedCard.querySelector('.dsn-header').getAttribute('aria-label'), null);
  assert.equal(container.querySelectorAll('.dsn-card').length, 1);
  assert.equal(harness.posts.at(-1).note.html, '<i>共享</i>');
  assert.equal(harness.posts.at(-1).note.width, 310);
  assert.equal(harness.posts.at(-1).note.height, 350);
});

test('the main panel explains load failures and the note limit in visible text', async (t) => {
  const bundle = loadBundle({
    windowObject: window,
    document,
    DOMParser: window.DOMParser,
    modules: { react: React },
  });
  const internals = bundle.exports.__internals;
  let snapshot = {
    status: 'error',
    notes: [],
    revision: 0,
    sync: 'idle',
    error: 'load',
    overLimit: 0,
    notice: null,
  };
  const controller = {
    subscribe: () => () => {},
    getSnapshot: () => snapshot,
    createNote: () => null,
    updateNote: () => false,
    raiseNote: () => false,
    commitNote: () => false,
    deleteNote: () => false,
    dismissNotice: () => {},
    flushNow: async () => {},
    retryLoad: async () => {},
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const translate = (key) => internals.zh[key];

  t.after(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  await act(async () => {
    root.render(React.createElement(internals.StickyNotesPanel, { controller, t: translate }));
  });
  const add = container.querySelector('.dsn-panel-add');
  assert.equal(add.disabled, true);
  assert.equal(add.title, '便签加载失败');
  assert.equal(container.querySelector('.dsn-notice-text').textContent, '便签加载失败');
  assert.equal(container.querySelector('.dsn-notice-action').textContent, '重试');

  snapshot = {
    status: 'ready',
    notes: Array.from({ length: internals.MAX_NOTES }, (_, index) => ({
      id: `n-${index}`,
      html: '',
      color: '#fff6bf',
      x: 24,
      y: 24,
      width: internals.DEFAULT_WIDTH,
      height: internals.DEFAULT_HEIGHT,
      z: index,
      version: 1,
      createdAt: 1,
      updatedAt: 1,
    })),
    revision: 5,
    sync: 'idle',
    error: null,
    overLimit: 0,
    notice: null,
  };
  await act(async () => {
    root.render(React.createElement(internals.StickyNotesPanel, { controller, t: translate }));
  });
  const limitHint = container.querySelector('.dsn-panel-limit');
  assert.ok(limitHint, 'the limit is explained in visible text');
  assert.equal(limitHint.textContent, internals.zh.atLimitHint);
  assert.equal(container.querySelector('.dsn-panel-count').textContent, '50 / 50');
  assert.equal(add.disabled, true);
  assert.equal(add.getAttribute('aria-describedby'), 'dsn-panel-limit');
  assert.equal(container.querySelectorAll('.dsn-card--panel').length, 50);
});
