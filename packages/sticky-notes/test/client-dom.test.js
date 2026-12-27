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
