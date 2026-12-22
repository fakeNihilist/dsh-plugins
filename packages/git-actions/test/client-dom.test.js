import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');

function setupDom() {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost:62607/',
    pretendToBeVisual: true,
  });
  const previous = new Map();
  const keys = [
    'window', 'document', 'navigator', 'HTMLElement', 'HTMLButtonElement', 'HTMLTextAreaElement',
    'Node', 'Element', 'Event', 'MouseEvent', 'KeyboardEvent', 'getComputedStyle',
    'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT',
  ];
  for (const key of keys) previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  const set = (key, value) => Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  set('window', dom.window);
  set('document', dom.window.document);
  set('navigator', dom.window.navigator);
  set('HTMLElement', dom.window.HTMLElement);
  set('HTMLButtonElement', dom.window.HTMLButtonElement);
  set('HTMLTextAreaElement', dom.window.HTMLTextAreaElement);
  set('Node', dom.window.Node);
  set('Element', dom.window.Element);
  set('Event', dom.window.Event);
  set('MouseEvent', dom.window.MouseEvent);
  set('KeyboardEvent', dom.window.KeyboardEvent);
  set('getComputedStyle', dom.window.getComputedStyle.bind(dom.window));
  set('requestAnimationFrame', (callback) => setTimeout(callback, 0));
  set('cancelAnimationFrame', (id) => clearTimeout(id));
  set('IS_REACT_ACT_ENVIRONMENT', true);

  const React = require('react');
  const ReactDOM = require('react-dom');
  let definition;
  const windowStub = {
    __ModuleLoader__: {
      load(loaded) {
        definition = loaded;
      },
    },
  };
  new Function('window', source)(windowStub);
  const module = definition.factory((id) => {
    if (id === 'react') return React;
    if (id === 'react-dom') return ReactDOM;
    throw new Error(`unexpected client dependency: ${id}`);
  });
  return {
    dom,
    React,
    ReactDOMClient: require('react-dom/client'),
    api: module.__internals,
    teardown() {
      dom.window.close();
      for (const [key, descriptor] of previous) {
        if (descriptor === undefined) delete globalThis[key];
        else Object.defineProperty(globalThis, key, descriptor);
      }
    },
  };
}

function makeDeferredFetch() {
  const calls = [];
  const fetchImpl = (url, init) => new Promise((resolve, reject) => {
    const call = {
      url,
      init,
      body: JSON.parse(init.body),
      resolve(payload, status = 200) {
        resolve(new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } }));
      },
      reject(error) {
        reject(error);
      },
    };
    if (init.signal) {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    }
    calls.push(call);
  });
  return { calls, fetchImpl };
}

const STATUS_BODY = (overrides = {}) => ({
  ok: true,
  status: { branch: 'main', fileCount: 2, head: 'abc1234', upstream: 'origin/main', ahead: 1, ...overrides },
});

function makePlan(overrides = {}) {
  return {
    ok: true,
    plan: {
      mode: 'commit',
      grouping: 'single',
      language: 'zh',
      branch: 'main',
      fileCount: 2,
      model: 'deepseek-v4.1-flash',
      provider: 'deepseek',
      noChanges: false,
      truncated: false,
      fingerprints: {},
      batches: [{
        id: 'b1',
        files: ['alpha.txt', 'notes.txt'],
        fileCount: 2,
        message: 'feat: 原始提交文案',
      }],
      ...overrides,
    },
  };
}

function makeBatchPlan(overrides = {}) {
  return makePlan({
    mode: 'upload',
    grouping: 'batch',
    language: 'en',
    fileCount: 3,
    batches: [
      { id: 'b1', files: ['alpha.txt'], fileCount: 1, message: 'feat: first batch' },
      { id: 'b2', files: ['beta.txt', 'notes.txt'], fileCount: 2, message: 'feat: second batch' },
    ],
    ...overrides,
  });
}

async function setup(t, options = {}) {
  const harness = setupDom();
  const { api, React, dom } = harness;
  const deferred = options.deferred ?? makeDeferredFetch();
  const controller = api.createController({ fetchImpl: deferred.fetchImpl });
  const root = harness.ReactDOMClient.createRoot(dom.window.document.getElementById('root'));
  t.after(async () => {
    await React.act(async () => root.unmount());
    controller.dispose();
    harness.teardown();
  });
  await React.act(async () => {
    root.render(React.createElement(function Harness() {
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(api.GitActionsEntry, { controller, sessionId: 's1' }),
        React.createElement(api.GitActionsOverlay, { controller }),
      );
    }));
  });
  const doc = dom.window.document;
  const panel = () => doc.getElementById(api.PANEL_ID);
  const buttons = (rootNode = doc) => [...rootNode.querySelectorAll('button')];
  const namedButton = (label, rootNode = doc) => buttons(rootNode).find((button) => button.textContent.trim() === label);
  const click = async (element) => {
    assert.ok(element, 'expected element to click');
    await React.act(async () => {
      element.focus();
      element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  const resolve = async (call, payload, status = 200) => {
    assert.ok(call, 'expected a pending fetch call');
    await React.act(async () => {
      call.resolve(payload, status);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  const edit = async (textarea, value) => {
    await React.act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(textarea, value);
      textarea.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
  };
  return { ...harness, ...deferred, controller, root, doc, panel, buttons, namedButton, click, resolve, edit };
}

test('DOM flow: top-right entry → right panel just below Session panel → parameters, loading, batch preview, regenerate guard, confirm, result and focus', async (t) => {
  const ui = await setup(t);
  const { doc, panel, buttons, namedButton, click, resolve, edit, calls, controller, dom, React } = ui;
  const entry = doc.querySelector('.dga-entry');
  assert.ok(entry, 'header entry exists');
  assert.equal(buttons().length, 1, 'only one top-right entry is contributed; no composer buttons remain');
  assert.equal(entry.getAttribute('aria-label'), '打开 Git 提交与上传面板');
  assert.equal(entry.getAttribute('aria-expanded'), 'false');
  assert.equal(panel(), null);

  const css = ui.api.STYLES;
  assert.match(css, /\.dga-entry\{/u);
  assert.match(css, /\.dga-float\{[^}]*position:fixed;top:var\(--dga-float-top\);right:8px;z-index:900/u);
  assert.match(css, /--dga-float-top:clamp\(264px,38vh,440px\)/u);
  assert.match(css, /@media\(pointer:coarse\)\{[^}]*\.dga-entry\{width:44px;height:44px\}/u);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/u);

  await click(entry);
  assert.equal(entry.getAttribute('aria-expanded'), 'true');
  assert.equal(entry.getAttribute('aria-controls'), 'dga-panel');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, { action: 'status', sessionId: 's1' });
  let currentPanel = panel();
  assert.ok(currentPanel);
  assert.equal(currentPanel.getAttribute('role'), 'region');
  assert.equal(currentPanel.getAttribute('aria-label'), 'Git 提交与上传');
  assert.equal(doc.activeElement, currentPanel, 'opening focuses the panel itself');
  assert.match(currentPanel.textContent, /正在读取分支信息…/u);
  assert.equal(namedButton('生成提交文案', currentPanel).disabled, true, 'action waits for initial status');
  assert.deepEqual([...currentPanel.querySelectorAll('.dga-seg')].map((button) => button.textContent.trim()), ['提交', '上传', '分批', '一批', '中文', '英文']);
  assert.deepEqual([...currentPanel.querySelectorAll('.dga-seg')].map((button) => button.getAttribute('aria-pressed')), ['true', 'false', 'false', 'true', 'true', 'false']);

  await resolve(calls[0], STATUS_BODY());
  assert.match(currentPanel.querySelector('.dga-branchbar').textContent, /main/u);
  assert.match(currentPanel.querySelector('.dga-branchbar').textContent, /2 个文件改动/u);
  assert.match(currentPanel.querySelector('.dga-branchbar').textContent, /上游 origin\/main/u);
  assert.match(currentPanel.querySelector('.dga-branchbar').textContent, /领先 1 个提交/u);
  assert.match(currentPanel.querySelector('.dga-branchbar').textContent, /HEAD abc1234/u);
  assert.equal(namedButton('生成提交文案', currentPanel).disabled, false);

  for (const label of ['上传', '分批', '英文']) await click(namedButton(label, currentPanel));
  assert.deepEqual([...currentPanel.querySelectorAll('.dga-seg')].map((button) => button.getAttribute('aria-pressed')), ['false', 'true', 'true', 'false', 'false', 'true']);
  const generate = namedButton('生成提交并上传', currentPanel);
  assert.ok(generate);
  await click(generate);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].body, { action: 'generate', sessionId: 's1', mode: 'upload', grouping: 'batch', language: 'en' });
  assert.ok(currentPanel.querySelector('[role="status"]'));
  assert.match(currentPanel.querySelector('[role="status"]').textContent, /正在规划分批提交…/u);
  assert.match(currentPanel.querySelector('[role="status"]').textContent, /使用当前会话模型分析改动，不会写入会话记录/u);
  assert.ok([...currentPanel.querySelectorAll('.dga-seg')].every((button) => button.disabled));
  assert.equal(currentPanel.querySelector('footer'), null);

  await resolve(calls[1], makeBatchPlan());
  assert.equal(calls.length, 3);
  assert.equal(calls[2].body.action, 'status');
  await resolve(calls[2], STATUS_BODY({ fileCount: 3 }));
  assert.equal(currentPanel.querySelectorAll('.dga-batch').length, 2);
  assert.deepEqual([...currentPanel.querySelectorAll('.dga-batch-title')].map((node) => node.textContent), ['第 1 批', '第 2 批']);
  assert.deepEqual([...currentPanel.querySelectorAll('.dga-files-toggle')].map((node) => node.textContent.trim()), ['涉及 1 个文件', '涉及 2 个文件']);
  assert.deepEqual([...currentPanel.querySelectorAll('.dga-filelist')].map((node) => [...node.children].map((item) => item.textContent)), [['alpha.txt'], ['beta.txt', 'notes.txt']]);
  assert.equal(doc.activeElement === currentPanel.querySelector('textarea'), true, 'ready preview focuses the first editable message');
  const firstFilesToggle = currentPanel.querySelector('.dga-files-toggle');
  assert.equal(firstFilesToggle.getAttribute('aria-expanded'), 'true');
  await click(firstFilesToggle);
  assert.equal(firstFilesToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(currentPanel.querySelectorAll('.dga-filelist').length, 1);
  await click(firstFilesToggle);
  assert.equal(firstFilesToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(currentPanel.querySelectorAll('.dga-filelist').length, 2);
  let textareas = [...currentPanel.querySelectorAll('textarea')];
  assert.deepEqual(textareas.map((textarea) => textarea.value), ['feat: first batch', 'feat: second batch']);
  assert.match(textareas[0].getAttribute('aria-label'), /第 1 批 · 提交信息/u);
  assert.deepEqual(buttons(currentPanel.querySelector('footer')).map((button) => button.textContent.trim()), ['重新生成', '取消', '确认']);
  assert.deepEqual(buttons(currentPanel.querySelector('footer')).map((button) => button.disabled), [false, false, false]);

  await edit(textareas[0], 'feat: manually edited first batch\n\n- keep my details');
  assert.equal(currentPanel.querySelector('.dga-batch textarea').value, 'feat: manually edited first batch\n\n- keep my details');
  const callsBeforeRegenerate = calls.length;
  await click(namedButton('重新生成', currentPanel));
  assert.equal(calls.length, callsBeforeRegenerate, 'first dirty regenerate click warns instead of requesting');
  assert.match(currentPanel.textContent, /再次点击「重新生成」将覆盖你的修改。/u);
  await click(namedButton('重新生成', currentPanel));
  assert.equal(calls.length, callsBeforeRegenerate + 1);
  assert.deepEqual(calls.at(-1).body, { action: 'generate', sessionId: 's1', mode: 'upload', grouping: 'batch', language: 'en' });
  assert.match(currentPanel.querySelector('[role="status"]').textContent, /正在重新生成提交信息…/u);
  assert.ok(buttons(currentPanel.querySelector('footer')).every((button) => button.disabled));
  await resolve(calls.at(-1), makeBatchPlan({
    batches: [
      { id: 'b1', files: ['alpha.txt'], fileCount: 1, message: 'refactor: regenerated first' },
      { id: 'b2', files: ['beta.txt', 'notes.txt'], fileCount: 2, message: 'docs: regenerated second' },
    ],
  }));
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 3 }));
  textareas = [...currentPanel.querySelectorAll('textarea')];
  assert.deepEqual(textareas.map((textarea) => textarea.value), ['refactor: regenerated first', 'docs: regenerated second']);
  assert.doesNotMatch(currentPanel.textContent, /再次点击「重新生成」/u);
  await edit(textareas[1], 'docs: edited second batch');

  await click(namedButton('确认', currentPanel));
  const executeCall = calls.at(-1);
  assert.deepEqual(executeCall.body, {
    action: 'execute',
    sessionId: 's1',
    mode: 'upload',
    branch: 'main',
    fingerprints: {},
    batches: [
      { id: 'b1', files: ['alpha.txt'], message: 'refactor: regenerated first' },
      { id: 'b2', files: ['beta.txt', 'notes.txt'], message: 'docs: edited second batch' },
    ],
  });
  assert.equal(currentPanel.querySelector('[role="status"]').textContent.includes('正在提交并上传当前分支…'), true);
  const confirmBusy = namedButton('确认', currentPanel);
  assert.equal(confirmBusy.disabled, true);
  assert.equal(confirmBusy.getAttribute('aria-busy'), 'true');
  assert.ok(buttons(currentPanel.querySelector('footer')).every((button) => button.disabled));

  const outcome = {
    mode: 'upload', branch: 'main', error: null,
    push: { pushed: true, newUpstream: false, remote: 'origin', branch: 'main', upstream: 'origin/main', commits: 2 },
    commits: [
      { id: 'b1', hash: 'aaa1111', branch: 'main', files: 1, message: 'refactor: regenerated first' },
      { id: 'b2', hash: 'bbb2222', branch: 'main', files: 2, message: 'docs: edited second batch' },
    ],
  };
  await resolve(executeCall, { ok: true, outcome });
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 0, ahead: 0 }));
  assert.equal(currentPanel.querySelectorAll('textarea').length, 0);
  assert.equal(currentPanel.querySelector('.dga-result-title').textContent, '提交并上传完成');
  assert.match(currentPanel.querySelector('.dga-result-desc').textContent, /已上传至 origin\/main/u);
  assert.equal(currentPanel.querySelectorAll('.dga-commit-card').length, 2);
  assert.match(currentPanel.querySelector('.dga-commit-list').textContent, /aaa1111/u);
  assert.match(currentPanel.querySelector('.dga-commit-list').textContent, /bbb2222/u);
  assert.match(currentPanel.querySelector('.dga-commit-list').textContent, /docs: edited second batch/u);
  assert.equal(doc.activeElement === currentPanel.querySelector('.dga-result-title'), true, 'result focuses its heading for keyboard and screen readers');
  assert.deepEqual(buttons(currentPanel.querySelector('footer')).map((button) => button.textContent.trim()), ['完成']);
  assert.match(currentPanel.querySelector('.dga-branchbar').textContent, /0 个文件改动/u);
  assert.match(currentPanel.querySelector('.dga-branchbar').textContent, /已同步/u);

  await click(namedButton('完成', currentPanel));
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 0, ahead: 0 }));
  assert.equal(namedButton('上传当前分支', currentPanel).disabled, false, 'parameters persist and the clean tree now offers direct push');

  await click(entry);
  assert.equal(panel(), null);
  assert.equal(entry.getAttribute('aria-expanded'), 'false');
  assert.equal(doc.activeElement, entry);
  await click(entry);
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 0, ahead: 0 }));
  currentPanel = panel();
  const close = currentPanel.querySelector('button[aria-label="关闭面板"]');
  await click(close);
  assert.equal(panel(), null);
  assert.equal(doc.activeElement, entry, 'closing inside the panel returns focus to the top-right entry');
});

test('DOM flow: clean upload shows direct-push info without textareas or regenerate; a push failure renders upload-only error and keeps result visible', async (t) => {
  const ui = await setup(t);
  const { panel, namedButton, click, resolve, calls, controller } = ui;
  const entry = ui.doc.querySelector('.dga-entry');
  await click(entry);
  await resolve(calls[0], STATUS_BODY({ fileCount: 0, upstream: null, ahead: null, head: 'abc1234' }));
  let currentPanel = panel();
  assert.match(currentPanel.querySelector('.dga-branchbar').textContent, /未设置上游/u);
  await click(namedButton('上传', currentPanel));
  const primary = namedButton('上传当前分支', currentPanel);
  assert.ok(primary);
  assert.match(currentPanel.textContent, /当前没有待提交的更改，将直接上传当前分支。/u);
  assert.match(currentPanel.textContent, /使用当前会话模型生成，过程不会写入会话记录。/u);

  await click(primary);
  assert.deepEqual(calls.at(-1).body, { action: 'generate', sessionId: 's1', mode: 'upload', grouping: 'single', language: 'zh' });
  await resolve(calls.at(-1), makePlan({ mode: 'upload', fileCount: 0, model: null, provider: null, noChanges: true, batches: [] }));
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 0, upstream: null, ahead: null, head: 'abc1234' }));
  currentPanel = panel();
  assert.match(currentPanel.textContent, /当前没有待提交的更改；确认后将直接上传当前分支。/u);
  assert.equal(currentPanel.querySelectorAll('textarea').length, 0);
  assert.deepEqual([...currentPanel.querySelectorAll('footer button')].map((button) => button.textContent.trim()), ['取消', '确认']);

  await click(namedButton('确认', currentPanel));
  assert.deepEqual(calls.at(-1).body, { action: 'execute', sessionId: 's1', mode: 'upload', branch: 'main', fingerprints: {}, batches: [] });
  assert.match(currentPanel.querySelector('[role="status"]').textContent, /正在上传当前分支…/u);
  await resolve(calls.at(-1), {
    ok: true,
    outcome: { mode: 'upload', branch: 'main', commits: [], push: null, error: { stage: 'push', code: 'no_remote', message: '' } },
  });
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 0, upstream: null, ahead: null }));
  currentPanel = panel();
  assert.equal(currentPanel.querySelector('.dga-result-title').textContent, '上传失败');
  assert.match(currentPanel.querySelector('.dga-banner.is-error').textContent, /当前仓库没有配置远程仓库/u);
  assert.match(currentPanel.querySelector('.dga-result-desc').textContent, /点击「完成」后可重新选择上传重试/u);
  assert.equal(currentPanel.querySelectorAll('.dga-commit-card').length, 0);
  assert.deepEqual([...currentPanel.querySelectorAll('footer button')].map((button) => button.textContent.trim()), ['完成']);
  assert.ok(controller.getSnapshot().states.s1);
});

test('DOM flow: commit failure is reported inline with the batch number, keeps the edited message, and retry succeeds', async (t) => {
  const ui = await setup(t);
  const { panel, namedButton, click, resolve, calls, edit, controller } = ui;
  await click(ui.doc.querySelector('.dga-entry'));
  await resolve(calls[0], STATUS_BODY());
  let currentPanel = panel();
  await click(namedButton('生成提交文案', currentPanel));
  await resolve(calls.at(-1), makePlan());
  await resolve(calls.at(-1), STATUS_BODY());
  currentPanel = panel();

  const textarea = currentPanel.querySelector('textarea');
  await edit(textarea, 'fix: keep this edited message\n\n- after hook rejection');
  await click(namedButton('确认', currentPanel));
  const failed = {
    mode: 'commit', branch: 'main', commits: [], push: null,
    error: { stage: 'commit', batchId: 'b1', code: 'commit_failed', message: 'pre-commit rejected fail.txt' },
  };
  await resolve(calls.at(-1), { ok: true, outcome: failed });
  await resolve(calls.at(-1), STATUS_BODY());
  currentPanel = panel();
  assert.equal(currentPanel.querySelector('.dga-banner.is-error').textContent, '第 1 批提交失败：提交失败：pre-commit rejected fail.txt');
  assert.equal(currentPanel.querySelector('textarea').value, 'fix: keep this edited message\n\n- after hook rejection');
  assert.deepEqual([...currentPanel.querySelectorAll('footer button')].map((button) => [button.textContent.trim(), button.disabled]), [['重新生成', false], ['取消', false], ['确认', false]]);
  assert.equal(currentPanel.querySelectorAll('.dga-commit-card').length, 0);

  await click(namedButton('确认', currentPanel));
  const retry = calls.at(-1);
  assert.equal(retry.body.batches[0].message, 'fix: keep this edited message\n\n- after hook rejection');
  await resolve(retry, {
    ok: true,
    outcome: {
      mode: 'commit', branch: 'main', push: null, error: null,
      commits: [{ id: 'b1', hash: 'ccc3333', branch: 'main', files: 2, message: 'fix: keep this edited message\n\n- after hook rejection' }],
    },
  });
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 0 }));
  currentPanel = panel();
  assert.equal(currentPanel.querySelector('.dga-result-title').textContent, '已完成本地提交');
  assert.match(currentPanel.querySelector('.dga-result-desc').textContent, /共 1 个提交只保存在本地，尚未上传/u);
  assert.match(currentPanel.querySelector('.dga-commit-list').textContent, /ccc3333/u);
  assert.equal(currentPanel.querySelector('.dga-banner.is-error'), null);
  assert.equal(controller.getSnapshot().states.s1.phase, 'result');
  await click(namedButton('完成', currentPanel));
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 0 }));
});

test('DOM flow: upload push failure after local commits still shows every commit info; Escape closes unless composing in a textarea', async (t) => {
  const ui = await setup(t);
  const { panel, namedButton, click, resolve, calls, edit, controller, dom, React, doc } = ui;
  const entry = doc.querySelector('.dga-entry');
  await click(entry);
  await resolve(calls[0], STATUS_BODY());
  let currentPanel = panel();
  await click(namedButton('上传', currentPanel));
  await click(namedButton('上传', currentPanel)); // no-op while same, but clicking a different param below changes mode
  await click(namedButton('分批', currentPanel));
  await click(namedButton('生成提交并上传', currentPanel));
  await resolve(calls.at(-1), makeBatchPlan());
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 3 }));
  currentPanel = panel();

  // Escape inside a textarea is left to the editor and does not close the panel.
  const textarea = currentPanel.querySelector('textarea');
  textarea.focus();
  await React.act(async () => {
    textarea.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  });
  assert.ok(panel(), 'textarea Escape must not close the panel');
  assert.equal(doc.activeElement, textarea);

  await click(namedButton('确认', currentPanel));
  const commits = [
    { id: 'b1', hash: 'ddd4444', branch: 'main', files: 1, message: 'feat: first batch' },
    { id: 'b2', hash: 'eee5555', branch: 'main', files: 2, message: 'feat: second batch' },
  ];
  await resolve(calls.at(-1), {
    ok: true,
    outcome: { mode: 'upload', branch: 'main', commits, push: null, error: { stage: 'push', code: 'no_remote', message: '' } },
  });
  await resolve(calls.at(-1), STATUS_BODY({ fileCount: 0, upstream: null, ahead: null }));
  currentPanel = panel();
  assert.equal(currentPanel.querySelector('.dga-result-title').textContent, '提交完成，上传失败');
  assert.match(currentPanel.querySelector('.dga-banner.is-error').textContent, /当前仓库没有配置远程仓库/u);
  assert.equal(currentPanel.querySelectorAll('.dga-commit-card').length, 2);
  assert.match(currentPanel.querySelector('.dga-commit-list').textContent, /ddd4444/u);
  assert.match(currentPanel.querySelector('.dga-commit-list').textContent, /eee5555/u);
  assert.match(currentPanel.querySelector('.dga-result-desc').textContent, /本地提交已完成；点击「完成」后可重新选择上传重试/u);
  assert.equal(controller.getSnapshot().states.s1.phase, 'result');

  // Escape on the non-textarea panel closes it and returns focus to the header entry.
  currentPanel.focus();
  await React.act(async () => {
    currentPanel.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(panel(), null);
  assert.equal(doc.activeElement, entry);
  assert.equal(entry.getAttribute('aria-expanded'), 'false');
});
