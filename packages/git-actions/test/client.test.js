import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const React = require('react');
const ReactDOM = require('react-dom');
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');

function loadClient() {
  let definition;
  const windowStub = {
    __ModuleLoader__: {
      load(loaded) {
        definition = loaded;
      },
    },
  };
  new Function('window', source)(windowStub);
  assert.equal(definition.id, 'dsh-plugin-git-actions');
  const module = definition.factory((id) => {
    if (id === 'react') return React;
    if (id === 'react-dom') return ReactDOM;
    throw new Error(`unexpected client dependency: ${id}`);
  });
  return { definition, module, api: module.__internals };
}

function makeDeferredFetch() {
  const calls = [];
  const fetchImpl = (url, init) => {
    let resolveFetch;
    let rejectFetch;
    const promise = new Promise((resolve, reject) => {
      resolveFetch = resolve;
      rejectFetch = reject;
    });
    const call = {
      url,
      init,
      body: JSON.parse(init.body),
      signal: init.signal,
      settled: false,
      resolve(payload, status = 200) {
        call.settled = true;
        resolveFetch(new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } }));
      },
      reject(error) {
        call.settled = true;
        rejectFetch(error);
      },
    };
    if (init.signal) {
      const onAbort = () => {
        call.settled = true;
        rejectFetch(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      };
      if (init.signal.aborted) onAbort();
      else init.signal.addEventListener('abort', onAbort, { once: true });
    }
    calls.push(call);
    return promise;
  };
  return { calls, fetchImpl };
}

const STATUS = {
  ok: true,
  status: { branch: 'main', fileCount: 2, head: 'abc1234', upstream: 'origin/main', ahead: 1 },
};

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
    grouping: 'batch',
    language: 'en',
    mode: 'upload',
    fileCount: 3,
    batches: [
      { id: 'b1', files: ['alpha.txt'], fileCount: 1, message: 'feat: first batch' },
      { id: 'b2', files: ['beta.txt', 'notes.txt'], fileCount: 2, message: 'feat: second batch' },
    ],
    ...overrides,
  });
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const stateOf = (controller, id = 's1') => controller.getSnapshot().states[id];

async function openController() {
  const deferred = makeDeferredFetch();
  const controller = loadClient().api.createController({ fetchImpl: deferred.fetchImpl });
  controller.mountSession('s1');
  controller.togglePanel('s1');
  assert.equal(deferred.calls.length, 1);
  deferred.calls[0].resolve(STATUS);
  await settle();
  return { controller, ...deferred, api: loadClient().api };
}

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

test('dictionaries cover every key in both languages and name the three required parameter pairs', () => {
  const { api, definition } = loadClient();
  assert.equal(definition.id, 'dsh-plugin-git-actions');
  assert.deepEqual(Object.keys(api.en).sort(), Object.keys(api.zh).sort());
  for (const [code, key] of Object.entries(api.ERROR_KEYS)) {
    assert.ok(key in api.zh && key in api.en, `missing locale key ${key} for ${code}`);
  }
  for (const [key, value] of Object.entries(api.en)) {
    assert.doesNotMatch(value, /[\u3400-\u9fff]/u, `English copy for ${key} contains Chinese`);
  }
  assert.equal(api.zh.modeCommit, '提交');
  assert.equal(api.zh.modeUpload, '上传');
  assert.equal(api.zh.groupingBatch, '分批');
  assert.equal(api.zh.groupingSingle, '一批');
  assert.equal(api.zh.languageZh, '中文');
  assert.equal(api.zh.languageEn, '英文');
  assert.equal(api.zh.confirmButton, '确认');
  assert.equal(api.zh.cancelButton, '取消');
  assert.equal(api.zh.regenerateButton, '重新生成');
  assert.deepEqual(api.DEFAULT_PARAMS, { mode: 'commit', grouping: 'single', language: 'zh' });
  assert.equal(api.zh.panelTitle.includes('Git'), true);
});

test('errorMessage localizes new planning/upload errors and keeps technical details scoped', () => {
  const { api } = loadClient();
  const zhT = api.translatorFor(undefined);
  assert.equal(api.errorMessage(zhT, { code: 'commit_failed', detail: 'hook failed' }), '提交失败：hook failed');
  assert.equal(api.errorMessage(zhT, { code: 'push_failed', detail: 'rejected' }), '上传失败：rejected');
  assert.equal(api.errorMessage(zhT, { code: 'no_changes', detail: 'ignored' }), '当前没有可提交的更改');
  assert.equal(api.errorMessage(zhT, { code: 'plan_invalid', detail: 'missing file id' }), '模型没有返回有效的分批方案，请重新生成');
  assert.equal(api.errorMessage(zhT, { code: 'plan_stale', detail: 'ignored' }), '仓库的更改或分支已发生变化，请重新生成提交信息');
  assert.equal(api.errorMessage(zhT, { code: 'too_many_files', detail: 'ignored' }), '变更文件过多，无法分批生成，请改用「一批」');
  assert.equal(api.errorMessage(zhT, { code: 'session_busy', detail: 'ignored' }), '当前会话正忙，请稍后重试');
  assert.equal(api.errorMessage(zhT, { code: 'upload_timeout' }), '操作超时，请稍后重试');
  assert.equal(api.errorMessage(zhT, { code: 'something_new', detail: 'x' }), '操作失败，请稍后重试');
  const enT = api.translatorFor((key, params) => api.fill(api.en[key] ?? key, params));
  assert.equal(api.errorMessage(enT, { code: 'llm_failed', detail: 'rate limited' }), 'Could not generate commit information: rate limited');
  assert.equal(api.errorMessage(enT, { code: 'session_busy', detail: 'ignored' }), 'The current session is busy; try again shortly');
  assert.equal(api.errorMessage(enT, { code: 'timeout' }), 'The operation timed out; try again shortly');
});

test('parameter choices persist to storage, seed new Sessions, and survive controller recreation', async () => {
  const { api } = loadClient();
  const storage = memoryStorage();
  const first = makeDeferredFetch();
  const controller = api.createController({ fetchImpl: first.fetchImpl, storage });
  controller.mountSession('s1');
  controller.togglePanel('s1');
  first.calls[0].resolve(STATUS);
  await settle();

  controller.setParams('s1', { mode: 'upload', grouping: 'batch', language: 'en' });
  const expected = { mode: 'upload', grouping: 'batch', language: 'en' };
  assert.deepEqual(stateOf(controller).params, expected);
  assert.deepEqual(JSON.parse(storage.getItem(api.PARAMS_STORAGE_KEY)), expected, 'all three choices are stored using valid enum values');

  controller.mountSession('s2');
  controller.togglePanel('s2');
  assert.deepEqual(stateOf(controller, 's2').params, expected, 'another Session started by the same controller inherits the remembered choices');
  first.calls[1].resolve(STATUS);
  await settle();
  controller.dispose();

  const second = makeDeferredFetch();
  const recreated = api.createController({ fetchImpl: second.fetchImpl, storage });
  recreated.mountSession('s1');
  recreated.togglePanel('s1');
  assert.deepEqual(stateOf(recreated).params, expected, 'a recreated controller restores the choices after reload');
  second.calls[0].resolve(STATUS);
  await settle();
  recreated.dispose();
});

test('stored parameters validate field by field and storage failures never block the current choice', async () => {
  const { api } = loadClient();
  const storage = memoryStorage({
    [api.PARAMS_STORAGE_KEY]: JSON.stringify({ mode: 'upload', grouping: 'rerun', language: 'en' }),
  });
  const deferred = makeDeferredFetch();
  const controller = api.createController({ fetchImpl: deferred.fetchImpl, storage });
  controller.mountSession('s1');
  controller.togglePanel('s1');
  deferred.calls[0].resolve(STATUS);
  await settle();
  assert.deepEqual(stateOf(controller).params, { mode: 'upload', grouping: 'single', language: 'en' }, 'valid remembered fields survive while an invalid field falls back');

  controller.setParams('s1', { grouping: 'single', mode: 'commit', language: 'zh' });
  assert.deepEqual(JSON.parse(storage.getItem(api.PARAMS_STORAGE_KEY)), { mode: 'commit', grouping: 'single', language: 'zh' });
  controller.dispose();

  const broken = {
    getItem() { throw new Error('storage unavailable'); },
    setItem() { throw new Error('storage full'); },
  };
  const fallbackFetch = makeDeferredFetch();
  const fallback = api.createController({ fetchImpl: fallbackFetch.fetchImpl, storage: broken });
  fallback.mountSession('s1');
  fallback.togglePanel('s1');
  fallbackFetch.calls[0].resolve(STATUS);
  await settle();
  assert.deepEqual(stateOf(fallback).params, api.DEFAULT_PARAMS);
  assert.doesNotThrow(() => fallback.setParams('s1', { mode: 'upload', grouping: 'batch', language: 'en' }));
  assert.deepEqual(stateOf(fallback).params, { mode: 'upload', grouping: 'batch', language: 'en' }, 'the in-memory preference still changes when storage is unavailable');
  fallback.dispose();
});

test('entry toggles one panel at a time, refreshes branch status, and keeps mounted sessions alive', async () => {
  const { controller, calls, api } = await openController();
  let snapshot = controller.getSnapshot();
  assert.equal(snapshot.openSessionId, 's1');
  assert.equal(snapshot.states.s1.open, true);
  assert.equal(snapshot.states.s1.phase, 'idle');
  assert.deepEqual(snapshot.states.s1.params, api.DEFAULT_PARAMS);
  assert.deepEqual(calls[0].body, { action: 'status', sessionId: 's1' });
  assert.equal(calls[0].url, '/api/git-actions');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.deepEqual(snapshot.states.s1.status.data, STATUS.status);
  assert.equal(snapshot.states.s1.status.loading, false);

  controller.mountSession('s2');
  controller.togglePanel('s2');
  snapshot = controller.getSnapshot();
  assert.equal(snapshot.openSessionId, 's2');
  assert.equal(snapshot.states.s1.open, false);
  assert.equal(snapshot.states.s2.open, true);
  assert.equal(calls[1].body.sessionId, 's2');
  calls[1].resolve({ ok: true, status: { branch: 'feature/x', fileCount: 0, head: 'def5678', upstream: null, ahead: null } });
  await settle();
  assert.equal(stateOf(controller, 's2').status.data.branch, 'feature/x');

  controller.closePanel('s2');
  assert.equal(controller.getSnapshot().openSessionId, null);
  assert.equal(stateOf(controller, 's2').open, false);
  controller.togglePanel('s2');
  assert.equal(controller.getSnapshot().openSessionId, 's2');
  assert.equal(calls.length, 3, 'reopening refreshes branch information');
  calls[2].resolve(STATUS);
  await settle();

  controller.unmountSession('s2');
  assert.equal(stateOf(controller, 's2'), undefined, 'closed idle sessions are discarded after leaving');
  assert.equal(stateOf(controller, 's1')?.open, false);
});

test('status failures are localized in state and can be retried without blocking the rest of the panel', async () => {
  const deferred = makeDeferredFetch();
  const { api } = loadClient();
  const controller = api.createController({ fetchImpl: deferred.fetchImpl });
  controller.mountSession('s1');
  controller.togglePanel('s1');
  deferred.calls[0].resolve({ ok: false, error: { code: 'not_git_repo', message: 'fatal: not a git repository' } }, 409);
  await settle();
  const state = stateOf(controller);
  assert.equal(state.status.loading, false);
  assert.equal(state.status.data, null);
  assert.deepEqual(state.status.error, { code: 'not_git_repo', detail: 'fatal: not a git repository' });
  assert.equal(api.errorMessage(api.translatorFor(undefined), state.status.error), '当前会话目录不在 Git 仓库中');

  void controller.refreshStatus('s1');
  assert.equal(deferred.calls.length, 2);
  assert.equal(stateOf(controller).status.loading, true);
  deferred.calls[1].resolve(STATUS);
  await settle();
  assert.equal(stateOf(controller).status.data.branch, 'main');
  assert.equal(stateOf(controller).status.error, null);
});

test('parameters change only while idle (or from a result), then lock through preview and execution', async () => {
  const { controller, calls } = await openController();
  controller.setParams('s1', { mode: 'invalid', grouping: 'batch', language: 'en' });
  assert.deepEqual(stateOf(controller).params, { mode: 'commit', grouping: 'batch', language: 'en' });

  const pending = controller.startGenerate('s1');
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].body, { action: 'generate', sessionId: 's1', mode: 'commit', grouping: 'batch', language: 'en' });
  assert.equal(stateOf(controller).phase, 'generating');
  assert.equal(stateOf(controller).busy, 'generate');
  await controller.startGenerate('s1');
  await controller.confirm('s1');
  assert.equal(calls.length, 2, 'overlapping actions are ignored while generating');
  controller.setParams('s1', { language: 'zh' });
  assert.equal(stateOf(controller).params.language, 'en', 'parameters cannot change while generating');

  calls[1].resolve(makeBatchPlan({ mode: 'commit', grouping: 'batch', language: 'en' }));
  await pending;
  assert.equal(stateOf(controller).phase, 'preview');
  assert.equal(stateOf(controller).busy, null);
  assert.equal(stateOf(controller).plan.batches[0].generatedMessage, 'feat: first batch');
  assert.equal(calls[2].body.action, 'status', 'entering preview refreshes branch/change facts');
  calls[2].resolve(STATUS);
  await settle();
  assert.equal(stateOf(controller).status.data.fileCount, 2);

  controller.setParams('s1', { mode: 'upload' });
  assert.equal(stateOf(controller).params.mode, 'commit', 'parameters are locked while preview is open');
  controller.cancelPreview('s1');
  assert.equal(stateOf(controller).phase, 'idle');
  assert.equal(stateOf(controller).plan, null);
  controller.setParams('s1', { mode: 'upload' });
  assert.equal(stateOf(controller).params.mode, 'upload');
});

test('generation loading → editable batch preview → dirty regenerate guard → replacement', async () => {
  const { controller, calls } = await openController();
  controller.setParams('s1', { grouping: 'batch', language: 'en', mode: 'upload' });
  const generating = controller.startGenerate('s1');
  assert.equal(stateOf(controller).phase, 'generating');
  assert.equal(stateOf(controller).params.grouping, 'batch');
  calls[1].resolve(makeBatchPlan());
  await generating;
  calls[2].resolve(STATUS);
  await settle();

  let state = stateOf(controller);
  assert.equal(state.phase, 'preview');
  assert.equal(state.plan.batches.length, 2);
  assert.equal(state.plan.fileCount, 3);
  assert.equal(state.plan.branch, 'main');
  assert.equal(state.plan.language, 'en');
  assert.equal(state.plan.mode, 'upload');

  // Clean draft: one click regenerates immediately.
  const regenerate = controller.regenerate('s1');
  assert.equal(stateOf(controller).busy, 'regenerate');
  assert.equal(stateOf(controller).phase, 'preview');
  assert.equal(calls.length, 4);
  assert.deepEqual(calls[3].body, { action: 'generate', sessionId: 's1', mode: 'upload', grouping: 'batch', language: 'en' });
  const replacement = makeBatchPlan({
    batches: [
      { id: 'b1', files: ['alpha.txt', 'beta.txt'], fileCount: 2, message: 'refactor: combined first' },
      { id: 'b2', files: ['notes.txt'], fileCount: 1, message: 'docs: update notes' },
    ],
  });
  calls[3].resolve(replacement);
  await regenerate;
  state = stateOf(controller);
  assert.equal(state.busy, null);
  assert.equal(state.plan.batches[0].message, 'refactor: combined first');
  assert.equal(state.plan.batches[1].message, 'docs: update notes');
  assert.equal(state.error, null);

  // Dirty draft requires a second click and resets its armed flag on edits.
  controller.setMessage('s1', 'b1', 'feat: 我手动改过的文案');
  assert.equal(stateOf(controller).plan.batches[0].message, 'feat: 我手动改过的文案');
  const countBefore = calls.length;
  await controller.regenerate('s1');
  assert.equal(stateOf(controller).confirmRegenerate, true);
  assert.equal(calls.length, countBefore, 'first dirty regenerate click only arms the warning');
  controller.setMessage('s1', 'b1', 'feat: 又编辑了一次');
  assert.equal(stateOf(controller).confirmRegenerate, false);
  await controller.regenerate('s1');
  assert.equal(stateOf(controller).confirmRegenerate, true);
  const pending = controller.regenerate('s1');
  assert.equal(stateOf(controller).busy, 'regenerate');
  assert.equal(calls.length, countBefore + 1);
  // A failed regeneration restores the same editable plan and shows the error.
  calls.at(-1).resolve({ ok: false, error: { code: 'llm_failed', message: 'upstream unavailable' } }, 502);
  await pending;
  state = stateOf(controller);
  assert.equal(state.busy, null);
  assert.equal(state.phase, 'preview');
  assert.equal(state.plan.batches[0].message, 'feat: 又编辑了一次');
  assert.deepEqual(state.error, { code: 'llm_failed', detail: 'upstream unavailable' });
  assert.equal(state.confirmRegenerate, false);
});

test('confirm sends the reviewed batch and edited message; execution loading transitions to result info', async () => {
  const { controller, calls } = await openController();
  const generating = controller.startGenerate('s1');
  calls[1].resolve(makePlan());
  await generating;
  calls[2].resolve(STATUS);
  await settle();
  controller.setMessage('s1', 'b1', 'feat: 人工确认后的文案');
  const confirming = controller.confirm('s1');
  assert.equal(stateOf(controller).phase, 'preview');
  assert.equal(stateOf(controller).busy, 'execute');
  assert.equal(calls.length, 4);
  assert.deepEqual(calls[3].body, {
    action: 'execute',
    sessionId: 's1',
    mode: 'commit',
    branch: 'main',
    fingerprints: {},
    batches: [{ id: 'b1', files: ['alpha.txt', 'notes.txt'], message: 'feat: 人工确认后的文案' }],
  });
  const outcome = {
    mode: 'commit', branch: 'main', push: null, error: null,
    commits: [{ id: 'b1', hash: 'abc1234', branch: 'main', files: 2, message: 'feat: 人工确认后的文案' }],
  };
  calls[3].resolve({ ok: true, outcome });
  await confirming;
  let state = stateOf(controller);
  assert.equal(state.phase, 'result');
  assert.equal(state.busy, null);
  assert.deepEqual(state.execution, outcome);
  assert.deepEqual(state.plan.batches, []);
  assert.equal(calls[4].body.action, 'status', 'execution refreshes branch/change facts');
  calls[4].resolve({ ok: true, status: { ...STATUS.status, fileCount: 0, ahead: 2 } });
  await settle();
  assert.equal(stateOf(controller).status.data.fileCount, 0);
  assert.equal(stateOf(controller).status.data.ahead, 2);

  controller.finishResult('s1');
  state = stateOf(controller);
  assert.equal(state.phase, 'idle');
  assert.equal(state.plan, null);
  assert.equal(state.execution, null);
  assert.equal(calls[5].body.action, 'status', 'finishing refreshes branch facts');
  calls[5].resolve(STATUS);
  await settle();
});

test('upload mode clean plan skips model preview, allows push-only confirmation, and renders up-to-date outcome state', async () => {
  const { controller, calls } = await openController();
  controller.setParams('s1', { mode: 'upload', grouping: 'batch', language: 'zh' });
  const generating = controller.startGenerate('s1');
  calls[1].resolve(makePlan({
    mode: 'upload', grouping: 'batch', language: 'zh', fileCount: 0, model: null, provider: null, noChanges: true, batches: [],
  }));
  await generating;
  calls[2].resolve({ ok: true, status: { ...STATUS.status, fileCount: 0, ahead: 0 } });
  await settle();
  let state = stateOf(controller);
  assert.equal(state.plan.noChanges, true);
  assert.equal(state.phase, 'preview');
  await controller.regenerate('s1');
  assert.equal(calls.length, 3, 'nothing to regenerate when upload has no pending changes');
  assert.equal(stateOf(controller).busy, null);

  const confirming = controller.confirm('s1');
  assert.deepEqual(calls[3].body, { action: 'execute', sessionId: 's1', mode: 'upload', branch: 'main', fingerprints: {}, batches: [] });
  const outcome = {
    mode: 'upload', branch: 'main', commits: [], error: null,
    push: { pushed: false, newUpstream: false, remote: 'origin', branch: 'main', upstream: 'origin/main', commits: 0 },
  };
  calls[3].resolve({ ok: true, outcome });
  await confirming;
  state = stateOf(controller);
  assert.equal(state.phase, 'result');
  assert.deepEqual(state.execution, outcome);
  assert.equal(calls[4].body.action, 'status');
  calls[4].resolve({ ok: true, status: { ...STATUS.status, fileCount: 0, ahead: 0 } });
  await settle();
});

test('a confirmed plan that becomes stale shows an inline error while keeping the draft editable', async () => {
  const { controller, calls } = await openController();
  const generating = controller.startGenerate('s1');
  calls[1].resolve(makePlan());
  await generating;
  calls[2].resolve(STATUS);
  await settle();
  controller.setMessage('s1', 'b1', 'feat: keep my edit');
  const confirming = controller.confirm('s1');
  calls[3].resolve({ ok: false, error: { code: 'plan_stale', message: 'branch or changes changed' } }, 409);
  await confirming;
  const state = stateOf(controller);
  assert.equal(state.phase, 'preview');
  assert.equal(state.busy, null);
  assert.deepEqual(state.error, { code: 'plan_stale', detail: 'branch or changes changed' });
  assert.equal(state.plan.batches[0].message, 'feat: keep my edit');
  assert.equal(state.execution, null);
});

test('a partial batch commit keeps completed commits, retries only remaining batches, and merges final result info', async () => {
  const { controller, calls } = await openController();
  controller.setParams('s1', { grouping: 'batch', language: 'en', mode: 'upload' });
  const generating = controller.startGenerate('s1');
  calls[1].resolve(makeBatchPlan());
  await generating;
  calls[2].resolve(STATUS);
  await settle();
  controller.setMessage('s1', 'b2', 'feat: second edited');

  let confirming = controller.confirm('s1');
  let sent = calls[3].body;
  assert.deepEqual(sent.batches.map((batch) => batch.id), ['b1', 'b2']);
  const firstCommit = { id: 'b1', hash: 'aaa1111', branch: 'main', files: 1, message: 'feat: first batch' };
  calls[3].resolve({
    ok: true,
    outcome: {
      mode: 'upload', branch: 'main', commits: [firstCommit], push: null,
      error: { stage: 'commit', batchId: 'b2', code: 'commit_failed', message: 'pre-commit hook rejected' },
    },
  });
  await confirming;
  calls[4].resolve(STATUS);
  await settle();
  let state = stateOf(controller);
  assert.equal(state.phase, 'preview');
  assert.equal(state.busy, null);
  assert.deepEqual(state.plan.batches.map((batch) => batch.id), ['b2']);
  assert.deepEqual(state.execution.commits, [firstCommit]);
  assert.equal(state.execution.error.batchId, 'b2');

  await controller.regenerate('s1');
  assert.equal(stateOf(controller).busy, null, 'regeneration is refused once batches were committed');

  controller.setMessage('s1', 'b2', 'feat: second retry message');
  confirming = controller.confirm('s1');
  sent = calls[5].body;
  assert.deepEqual(sent.batches.map((batch) => batch.id), ['b2'], 'only uncommitted batches are retried');
  const secondCommit = { id: 'b2', hash: 'bbb2222', branch: 'main', files: 2, message: 'feat: second retry message' };
  calls[5].resolve({
    ok: true,
    outcome: {
      mode: 'upload', branch: 'main', commits: [secondCommit], error: null,
      push: { pushed: true, newUpstream: true, remote: 'origin', branch: 'main', upstream: 'origin/main', commits: 4 },
    },
  });
  await confirming;
  calls[6].resolve(STATUS);
  await settle();
  state = stateOf(controller);
  assert.equal(state.phase, 'result');
  assert.equal(state.execution.error, null);
  assert.deepEqual(state.execution.commits, [firstCommit, secondCommit], 'previously committed batches stay visible');
  assert.equal(state.execution.push.upstream, 'origin/main');
  assert.equal(calls[6].body.action, 'status');
});

test('an upload push failure after commits is shown as a result state and parameter changes reset to idle', async () => {
  const { controller, calls } = await openController();
  controller.setParams('s1', { mode: 'upload' });
  const generating = controller.startGenerate('s1');
  calls[1].resolve(makePlan({ mode: 'upload' }));
  await generating;
  calls[2].resolve(STATUS);
  await settle();
  const confirming = controller.confirm('s1');
  assert.equal(calls[3].body.mode, 'upload');
  const outcome = {
    mode: 'upload', branch: 'main', error: { stage: 'push', code: 'no_remote', message: '' }, push: null,
    commits: [{ id: 'b1', hash: 'abc1234', branch: 'main', files: 2, message: 'feat: 原始提交文案' }],
  };
  calls[3].resolve({ ok: true, outcome });
  await confirming;
  calls[4].resolve(STATUS);
  await settle();
  let state = stateOf(controller);
  assert.equal(state.phase, 'result');
  assert.equal(state.execution.error.stage, 'push');
  assert.equal(state.execution.commits.length, 1);

  controller.setParams('s1', { language: 'en' });
  state = stateOf(controller);
  assert.equal(state.phase, 'idle');
  assert.equal(state.plan, null);
  assert.equal(state.execution, null);
  assert.equal(state.params.language, 'en');
});

test('slow requests time out into structured errors and reset the loading phase', async () => {
  const { api } = loadClient();
  const calls = [];
  const fetchImpl = (url, init) => {
    calls.push({ url, init });
    if (calls.length === 1) {
      return Promise.resolve(new Response(JSON.stringify(STATUS), { status: 200, headers: { 'content-type': 'application/json' } }));
    }
    return new Promise((resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    });
  };
  const controller = api.createController({ fetchImpl, timeouts: { status: 1000, generate: 12 } });
  controller.mountSession('s1');
  controller.togglePanel('s1');
  await settle();
  const generating = controller.startGenerate('s1');
  assert.equal(calls.length, 2);
  await generating;
  const state = stateOf(controller);
  assert.equal(state.phase, 'idle');
  assert.equal(state.busy, null);
  assert.deepEqual(state.error, { code: 'timeout', detail: '' });
});

test('unmounting a session while work is in flight keeps the request alive, then discards hidden state when it finishes', async () => {
  const { controller, calls } = await openController();
  const generating = controller.startGenerate('s1');
  assert.equal(stateOf(controller).phase, 'generating');
  controller.unmountSession('s1');
  let state = stateOf(controller);
  assert.ok(state, 'in-flight state survives unmount');
  assert.equal(state.open, false);
  assert.equal(controller.getSnapshot().openSessionId, null);

  calls[1].resolve(makePlan());
  await generating;
  assert.equal(stateOf(controller), undefined, 'the hidden finished state is cleaned up without reopening the panel');
  calls[2].resolve(STATUS);
  await settle();
  assert.equal(stateOf(controller), undefined, 'finished hidden state is discarded after its background refresh');
  assert.equal(calls[1].body.action, 'generate');
  assert.equal(calls[2].body.action, 'status');
});

test('dispose aborts every active request and ignores later snapshots', async () => {
  const deferred = makeDeferredFetch();
  const { api } = loadClient();
  const controller = api.createController({ fetchImpl: deferred.fetchImpl });
  controller.mountSession('s1');
  controller.togglePanel('s1');
  const pending = controller.startGenerate('s1');
  assert.equal(deferred.calls.length, 2);
  controller.dispose();
  await pending;
  assert.equal(deferred.calls[0].signal.aborted, true);
  assert.equal(deferred.calls[1].signal.aborted, true);
  assert.equal(stateOf(controller).busy, 'generate', 'abort during unload does not fabricate a user-visible error');
});
