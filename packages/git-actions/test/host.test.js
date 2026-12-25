import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  API_PATH,
  DEFAULT_TIMEOUTS,
  GitActionsHost,
  MAX_GENERATED_TOKENS,
  STEP_TIMEOUTS,
} from '../lib/host.js';
import {
  buildBatchSystemPrompt,
  buildCommitSystemPrompt,
} from '../lib/prompt.js';
import { apply, inject, name } from '../index.js';

function git(cwd, args) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GCM_INTERACTIVE: 'never',
      LC_ALL: 'C',
      LANG: 'C',
    },
    windowsHide: true,
  });
  if (result.status !== 0) {
    assert.fail(`git ${args.join(' ')} failed (${result.status}): ${result.stderr || result.stdout}`);
  }
  return result;
}

async function makeRepo(t, options = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-git-actions-host-'));
  t.after(async () => {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const repo = path.join(root, 'repo');
  await mkdir(repo, { recursive: true });
  git(repo, ['init', '-q', '-b', 'main']);
  git(repo, ['config', 'user.name', 'Host Test']);
  git(repo, ['config', 'user.email', 'host-test@example.invalid']);
  git(repo, ['config', 'commit.gpgsign', 'false']);
  git(repo, ['config', 'core.autocrlf', 'false']);
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha\n');
  await writeFile(path.join(repo, 'beta.txt'), 'beta\n');
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', 'chore: initial commit']);
  if (options.dirty !== false) {
    await writeFile(path.join(repo, 'alpha.txt'), 'alpha changed\n');
    await writeFile(path.join(repo, 'notes.txt'), 'new notes\n');
  }
  let remote = null;
  if (options.remote === true) {
    remote = path.join(root, 'remote.git');
    git(root, ['init', '--bare', '-q', remote]);
    git(repo, ['remote', 'add', 'origin', remote]);
  }
  return { root, repo, remote };
}

function makeFakeHarness(repo, selectionRef, initialReplies = []) {
  const calls = { prepare: [], stream: [], current: 0 };
  const replies = [...initialReplies];
  const session = {
    header: { cwd: repo },
    appended: 0,
    append() {
      this.appended += 1;
      throw new Error('the Git generation path must not append Session events');
    },
  };
  const agent = {
    id: 's1',
    session,
    model: {
      current() {
        calls.current += 1;
        return selectionRef.value;
      },
    },
  };
  const ctx = {
    agents: { get: (id) => (id === 's1' ? agent : undefined) },
    workingDirectory: {
      get: () => repo,
      host: () => undefined,
    },
    llm: {
      async prepareCall(config, signal) {
        calls.prepare.push({ config, signal });
        return {
          config: { ...config },
          stream(options) {
            calls.stream.push(options);
            const reply = replies.shift();
            return (async function* chunks() {
              if (reply !== null && typeof reply === 'object' && 'finish' in reply) {
                yield { type: 'finish', reason: reply.finish };
                return;
              }
              const text = reply === undefined ? 'feat: 默认提交文案' : String(reply);
              yield { type: 'block-start', index: 0, blockType: 'text' };
              yield { type: 'text-delta', index: 0, text };
              yield { type: 'block-end', index: 0, block: { type: 'text', text } };
              yield { type: 'finish', reason: { kind: 'stop' } };
            })();
          },
        };
      },
    },
  };
  return { ctx, calls, replies, session, agent };
}

function post(host, body) {
  return host.handleRequest(new Request(`http://localhost${API_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }));
}

async function plan(host, params = {}) {
  const response = await post(host, {
    action: 'generate',
    sessionId: 's1',
    mode: 'commit',
    grouping: 'single',
    language: 'zh',
    ...params,
  });
  return { response, body: await response.json() };
}

test('status returns branch, head, change count, and upstream facts for the panel', async (t) => {
  const { repo, remote } = await makeRepo(t, { remote: true });
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const harness = makeFakeHarness(repo, selectionRef);
  const host = new GitActionsHost(harness.ctx);

  let response = await post(host, { action: 'status', sessionId: 's1' });
  assert.equal(response.status, 200);
  let body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.status.branch, 'main');
  assert.equal(body.status.fileCount, 2);
  assert.match(body.status.head, /^[0-9a-f]{4,}$/u);
  assert.equal(body.status.upstream, null);
  assert.equal(body.status.ahead, null);
  assert.equal(harness.calls.prepare.length, 0);

  const review = await plan(host, { mode: 'upload' });
  const outcome = (await (await post(host, {
    action: 'execute', sessionId: 's1', mode: 'upload', branch: 'main', fingerprints: review.body.plan.fingerprints, batches: review.body.plan.batches,
  })).json()).outcome;
  assert.equal(outcome.commits.length, 1);
  assert.equal(outcome.push.remote, 'origin');
  assert.equal(git(remote, ['rev-parse', 'refs/heads/main']).stdout.trim(), git(repo, ['rev-parse', 'HEAD']).stdout.trim());

  response = await post(host, { action: 'status', sessionId: 's1' });
  body = await response.json();
  assert.equal(body.status.fileCount, 0);
  assert.equal(body.status.upstream, 'origin/main');
  assert.equal(body.status.ahead, 0);
});

test('persisted Sessions resolve their lazy Agent through sessionController for status and generation', async (t) => {
  const { repo } = await makeRepo(t);
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const harness = makeFakeHarness(repo, selectionRef);
  let liveAgent;
  let resolveCalls = 0;
  harness.ctx.agents.get = () => liveAgent;
  harness.ctx.get = (name) => name === 'sessionController'
    ? {
      async resolveAgent(sessionId) {
        resolveCalls += 1;
        assert.equal(sessionId, 's1');
        // DSH lazily restores persisted Sessions when their Agent is needed.
        liveAgent = harness.agent;
        return { agent: harness.agent };
      },
    }
    : undefined;
  const host = new GitActionsHost(harness.ctx);

  let response = await post(host, { action: 'status', sessionId: 's1' });
  assert.equal(response.status, 200);
  let body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.status.branch, 'main');
  assert.equal(body.status.fileCount, 2);
  assert.equal(resolveCalls, 1, 'a cold persisted Session is joined through the Session controller instead of failing as not live');
  assert.equal(liveAgent, harness.agent);

  response = await post(host, { action: 'status', sessionId: 's1' });
  assert.equal(response.status, 200);
  assert.equal(resolveCalls, 1, 'later panel refreshes use the now-live Agent directly');

  const generated = await plan(host);
  assert.equal(generated.response.status, 200);
  assert.equal(generated.body.plan.model, 'deepseek-v4.1-flash');
  assert.equal(resolveCalls, 1);
  assert.equal(harness.session.appended, 0, 'lazy resolution and generation append no Session events');
});

test('lazy Agent resolution reports busy sessions and obeys the status deadline', async (t) => {
  const { repo } = await makeRepo(t);
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const harness = makeFakeHarness(repo, selectionRef);
  harness.ctx.agents.get = () => undefined;
  let mode = 'missing';
  harness.ctx.get = (name) => name === 'sessionController'
    ? {
      async resolveAgent() {
        if (mode === 'missing') return { error: { code: 'session/not-found', message: 'session is gone' } };
        if (mode === 'busy') return { error: { code: 'session/agent-busy', message: 'owned by subagent routing' } };
        if (mode === 'broken') throw Object.assign(new Error('resume failed'), { code: 'gateway/internal' });
        return new Promise(() => {});
      },
    }
    : undefined;
  const host = new GitActionsHost(harness.ctx, { timeouts: { status: 30 } });

  let response = await post(host, { action: 'status', sessionId: 's1' });
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, 'session_not_found');

  mode = 'busy';
  response = await post(host, { action: 'status', sessionId: 's1' });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'session_busy');

  mode = 'broken';
  response = await post(host, { action: 'status', sessionId: 's1' });
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error.code, 'internal');

  mode = 'hang';
  const started = Date.now();
  response = await post(host, { action: 'status', sessionId: 's1' });
  assert.equal(response.status, 504);
  assert.equal((await response.json()).error.code, 'status_timeout');
  assert.ok(Date.now() - started < 1000, 'a hanging lazy resume is bounded by the status budget');
});

test('single generation returns a reviewable plan using the current Session model and requested language', async (t) => {
  const { repo } = await makeRepo(t);
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash', reasoningEffort: 'max' } };
  const harness = makeFakeHarness(repo, selectionRef, ['feat: 更新示例\n\n- 修改 alpha.txt']);
  const host = new GitActionsHost(harness.ctx);

  const { response, body } = await plan(host, { language: 'zh', grouping: 'single', mode: 'commit' });
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.deepEqual(body.plan, {
    mode: 'commit',
    grouping: 'single',
    language: 'zh',
    branch: 'main',
    fileCount: 2,
    model: 'deepseek-v4.1-flash',
    provider: 'deepseek',
    noChanges: false,
    truncated: false,
    fingerprints: body.plan.fingerprints,
    batches: [{
      id: 'b1',
      files: body.plan.batches[0].files,
      fileCount: 2,
      message: 'feat: 更新示例\n\n- 修改 alpha.txt',
    }],
  });
  assert.deepEqual([...body.plan.batches[0].files].sort(), ['alpha.txt', 'notes.txt']);
  assert.deepEqual(Object.keys(body.plan.fingerprints).sort(), ['alpha.txt', 'notes.txt']);
  assert.match(body.plan.fingerprints['alpha.txt'], /^git:/u);
  assert.match(body.plan.fingerprints['notes.txt'], /^untracked:file:[-x]:[0-9a-f]{64}$/u);

  assert.equal(harness.calls.prepare.length, 1);
  assert.deepEqual(harness.calls.prepare[0].config, {
    provider: 'deepseek',
    model: 'deepseek-v4.1-flash',
    reasoningEffort: 'max',
    maxTokens: MAX_GENERATED_TOKENS,
  });
  const options = harness.calls.stream[0];
  assert.equal(options.system, buildCommitSystemPrompt('zh'));
  assert.equal(options.sessionId, 's1');
  assert.equal(options.purpose, 'git-commit-message');
  assert.match(options.messages[0].content[0].text, /alpha changed/u);
  assert.equal(harness.session.appended, 0);
  assert.equal(harness.calls.current, 1);
  // Planning is read-only: both changes are still uncommitted.
  assert.equal(git(repo, ['status', '--porcelain']).stdout.trim().split(/\r?\n/u).length, 2);
});

test('English parameter selects English system/data copy and a later model selection is inherited', async (t) => {
  const { repo } = await makeRepo(t);
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash', reasoningEffort: 'max' } };
  const harness = makeFakeHarness(repo, selectionRef, [
    'feat: update sample files',
    'fix: update again',
  ]);
  const host = new GitActionsHost(harness.ctx);
  const first = await plan(host, { language: 'en', mode: 'upload' });
  assert.equal(first.response.status, 200);
  assert.equal(first.body.plan.language, 'en');
  assert.equal(first.body.plan.mode, 'upload');
  assert.equal(first.body.plan.batches[0].message, 'feat: update sample files');
  assert.equal(harness.calls.stream[0].system, buildCommitSystemPrompt('en'));
  assert.match(harness.calls.stream[0].messages[0].content[0].text, /"language": "en"/u);
  assert.match(harness.calls.stream[0].messages[0].content[0].text, /Write every commit message/u);

  selectionRef.value = { provider: 'other-provider', model: 'other-model' };
  const second = await plan(host, { language: 'zh' });
  assert.equal(second.response.status, 200);
  assert.equal(second.body.plan.provider, 'other-provider');
  assert.equal(second.body.plan.model, 'other-model');
  assert.equal(harness.calls.prepare[1].config.provider, 'other-provider');
  assert.equal(harness.calls.prepare[1].config.model, 'other-model');
  assert.equal(Object.hasOwn(harness.calls.prepare[1].config, 'reasoningEffort'), false);
  assert.equal(Object.hasOwn(harness.calls.stream[1], 'reasoningEffort'), false);
  assert.equal(harness.calls.stream[1].system, buildCommitSystemPrompt('zh'));
});

test('batch grouping returns multiple ordered commit batches covering every changed file exactly once', async (t) => {
  const { repo } = await makeRepo(t);
  await writeFile(path.join(repo, 'gamma.test.js'), 'test("gamma", () => {});\n');
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const batchReply = JSON.stringify({
    batches: [
      { files: [0], message: 'test: add gamma coverage' },
      { files: [1, 2], message: 'feat: update alpha and notes' },
    ],
  });
  const harness = makeFakeHarness(repo, selectionRef, [batchReply]);
  const host = new GitActionsHost(harness.ctx);

  const { response, body } = await plan(host, { grouping: 'batch', language: 'en' });
  assert.equal(response.status, 200);
  assert.equal(body.plan.grouping, 'batch');
  assert.equal(body.plan.fileCount, 3);
  assert.equal(body.plan.batches.length, 2);
  assert.deepEqual(body.plan.batches.map((batch) => [batch.id, batch.fileCount, batch.message]), [
    ['b1', 1, 'test: add gamma coverage'],
    ['b2', 2, 'feat: update alpha and notes'],
  ]);
  const allFiles = body.plan.batches.flatMap((batch) => batch.files).sort();
  assert.deepEqual(allFiles, ['alpha.txt', 'gamma.test.js', 'notes.txt']);
  assert.equal(harness.calls.stream[0].system, buildBatchSystemPrompt('en'));
  assert.match(harness.calls.stream[0].messages[0].content[0].text, /"id": 0/u);
  assert.match(harness.calls.stream[0].messages[0].content[0].text, /"path": "gamma\.test\.js"/u);
  assert.equal(harness.session.appended, 0);
});

test('batch grouping accepts fenced JSON, retries once after an invalid reply, and rejects malformed plans', async (t) => {
  const { repo } = await makeRepo(t);
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const good = '```json\n{"batches":[{"files":[1],"message":"feat: add notes"},{"files":[0],"message":"fix: update alpha"}]}\n```';
  const harness = makeFakeHarness(repo, selectionRef, ['not json at all', good]);
  const host = new GitActionsHost(harness.ctx);
  const retried = await plan(host, { grouping: 'batch' });
  assert.equal(retried.response.status, 200);
  assert.deepEqual(retried.body.plan.batches.map((batch) => batch.files), [['notes.txt'], ['alpha.txt']]);
  assert.equal(harness.calls.prepare.length, 2, 'one repair attempt stays outside the Session');

  harness.replies.push('{"batches":[{"files":[0],"message":"feat: only one"}]}', '{"batches":[{"files":[0],"message":"feat: only one"}]}');
  const missing = await plan(host, { grouping: 'batch' });
  assert.equal(missing.response.status, 502);
  assert.equal(missing.body.error.code, 'plan_invalid');
  assert.equal(harness.session.appended, 0);
});

test('clean repository behavior: commit needs changes, upload returns an empty plan without calling the model', async (t) => {
  const { repo } = await makeRepo(t, { dirty: false });
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const harness = makeFakeHarness(repo, selectionRef);
  const host = new GitActionsHost(harness.ctx);

  const commitAttempt = await plan(host, { mode: 'commit' });
  assert.equal(commitAttempt.response.status, 409);
  assert.equal(commitAttempt.body.error.code, 'no_changes');
  assert.equal(harness.calls.prepare.length, 0);

  const upload = await plan(host, { mode: 'upload', grouping: 'batch', language: 'en' });
  assert.equal(upload.response.status, 200);
  assert.deepEqual(upload.body.plan, {
    mode: 'upload',
    grouping: 'batch',
    language: 'en',
    branch: 'main',
    fileCount: 0,
    model: null,
    provider: null,
    noChanges: true,
    truncated: false,
    fingerprints: {},
    batches: [],
  });
  assert.equal(harness.calls.prepare.length, 0);
  assert.equal(harness.calls.current, 0);
});

test('generation rejects missing models, emits stable LLM error codes, and enforces its whole deadline', async (t) => {
  const dirty = await makeRepo(t);
  const selectionRef = { value: null };
  const noModelHarness = makeFakeHarness(dirty.repo, selectionRef);
  const noModelHost = new GitActionsHost(noModelHarness.ctx);
  let result = await plan(noModelHost);
  assert.equal(result.response.status, 409);
  assert.equal(result.body.error.code, 'no_model');

  selectionRef.value = { provider: 'deepseek', model: 'deepseek-v4.1-flash' };
  const errorHarness = makeFakeHarness(dirty.repo, selectionRef, [{
    finish: { kind: 'error', failure: { code: 'RATE_LIMIT', message: 'rate limited at https://user:secret@example.com/api' } },
  }]);
  result = await plan(new GitActionsHost(errorHarness.ctx));
  assert.equal(result.response.status, 502);
  assert.equal(result.body.error.code, 'llm_failed');
  assert.match(result.body.error.message, /rate limited/u);
  assert.doesNotMatch(result.body.error.message, /secret/u);

  const emptyHarness = makeFakeHarness(dirty.repo, selectionRef, ['```\n```']);
  result = await plan(new GitActionsHost(emptyHarness.ctx));
  assert.equal(result.response.status, 502);
  assert.equal(result.body.error.code, 'empty_generation');

  const hangingHarness = makeFakeHarness(dirty.repo, selectionRef);
  hangingHarness.ctx.llm.prepareCall = async (config, signal) => ({
    config: { ...config },
    stream() {
      return (async function* hanging() {
        await new Promise((_, reject) => {
          if (signal.aborted) {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
            return;
          }
          signal.addEventListener('abort', () => {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          }, { once: true });
        });
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    },
  });
  const timeoutHost = new GitActionsHost(hangingHarness.ctx, {
    timeouts: { generate: 40, commit: 1000, upload: 1000 },
  });
  const started = Date.now();
  const timedOut = await plan(timeoutHost);
  assert.equal(timedOut.response.status, 504);
  assert.deepEqual(timedOut.body, { ok: false, error: { code: 'llm_timeout', message: '' } });
  assert.ok(Date.now() - started < 2000);
});

test('execute commits a single reviewed batch with the edited message and reports branch/commit info', async (t) => {
  const { repo } = await makeRepo(t);
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const harness = makeFakeHarness(repo, selectionRef, ['feat: 生成文案']);
  const host = new GitActionsHost(harness.ctx);
  const review = await plan(host);
  const [batch] = review.body.plan.batches;

  const response = await post(host, {
    action: 'execute',
    sessionId: 's1',
    mode: 'commit',
    branch: review.body.plan.branch,
    fingerprints: review.body.plan.fingerprints,
    batches: [{ id: batch.id, files: batch.files, message: 'feat: 人工编辑后的提交文案\n\n- 保留两处改动' }],
  });
  assert.equal(response.status, 200);
  const { outcome } = await response.json();
  assert.equal(outcome.mode, 'commit');
  assert.equal(outcome.branch, 'main');
  assert.equal(outcome.push, null);
  assert.equal(outcome.error, null);
  assert.equal(outcome.commits.length, 1);
  assert.equal(outcome.commits[0].id, 'b1');
  assert.equal(outcome.commits[0].files, 2);
  assert.equal(outcome.commits[0].branch, 'main');
  assert.equal(outcome.commits[0].message, 'feat: 人工编辑后的提交文案\n\n- 保留两处改动');
  assert.match(outcome.commits[0].hash, /^[0-9a-f]{4,}$/u);
  assert.equal(git(repo, ['log', '-1', '--format=%B']).stdout.trim(), 'feat: 人工编辑后的提交文案\n\n- 保留两处改动');
  assert.equal(git(repo, ['status', '--porcelain']).stdout.trim(), '');
  assert.equal(harness.session.appended, 0);
  assert.equal(harness.calls.prepare.length, 1, 'execute does not call the model again');
});

test('execute commits multiple batches in order, then pushes them for upload mode', async (t) => {
  const { repo, remote } = await makeRepo(t, { remote: true });
  await writeFile(path.join(repo, 'gamma.test.js'), 'test("gamma", () => {});\n');
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const reply = JSON.stringify({
    batches: [
      { files: [0], message: 'feat: update alpha' },
      { files: [1], message: 'feat: add notes' },
      { files: [2], message: 'test: add gamma test' },
    ],
  });
  const harness = makeFakeHarness(repo, selectionRef, [reply]);
  const host = new GitActionsHost(harness.ctx);
  const review = await plan(host, { mode: 'upload', grouping: 'batch', language: 'en' });
  assert.equal(review.response.status, 200);
  assert.equal(review.body.plan.batches.length, 3);

  const response = await post(host, {
    action: 'execute',
    sessionId: 's1',
    mode: 'upload',
    branch: review.body.plan.branch,
    fingerprints: review.body.plan.fingerprints,
    batches: review.body.plan.batches.map((batch) => ({ id: batch.id, files: batch.files, message: batch.message })),
  });
  assert.equal(response.status, 200);
  const { outcome } = await response.json();
  assert.equal(outcome.error, null);
  assert.equal(outcome.commits.length, 3);
  assert.deepEqual(outcome.commits.map((commit) => commit.message), [
    'feat: update alpha', 'feat: add notes', 'test: add gamma test',
  ]);
  assert.equal(outcome.push.pushed, true);
  assert.equal(outcome.push.newUpstream, true);
  assert.equal(outcome.push.remote, 'origin');
  assert.equal(outcome.push.branch, 'main');
  assert.equal(outcome.push.upstream, 'origin/main');
  assert.equal(outcome.push.commits, 4, 'initial commit plus three new batches are published');

  const subjects = git(repo, ['log', '-3', '--format=%s']).stdout.trim().split(/\r?\n/u);
  assert.deepEqual(subjects, ['test: add gamma test', 'feat: add notes', 'feat: update alpha']);
  assert.equal(git(repo, ['status', '--porcelain']).stdout.trim(), '');
  assert.equal(git(repo, ['rev-parse', '--abbrev-ref', '@{upstream}']).stdout.trim(), 'origin/main');
  assert.equal(git(remote, ['rev-parse', 'refs/heads/main']).stdout.trim(), git(repo, ['rev-parse', 'HEAD']).stdout.trim());
  assert.equal(harness.calls.prepare.length, 1);
});

test('upload with a clean tree pushes existing commits without any model call', async (t) => {
  const { repo, remote } = await makeRepo(t, { remote: true, dirty: false });
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const harness = makeFakeHarness(repo, selectionRef);
  const host = new GitActionsHost(harness.ctx);
  const review = await plan(host, { mode: 'upload' });
  assert.equal(review.body.plan.noChanges, true);

  let outcome = (await (await post(host, {
    action: 'execute', sessionId: 's1', mode: 'upload', branch: 'main', fingerprints: {}, batches: [],
  })).json()).outcome;
  assert.equal(outcome.error, null);
  assert.deepEqual(outcome.commits, []);
  assert.equal(outcome.push.pushed, true);
  assert.equal(outcome.push.newUpstream, true);
  assert.equal(git(remote, ['rev-parse', 'refs/heads/main']).stdout.trim(), git(repo, ['rev-parse', 'HEAD']).stdout.trim());

  outcome = (await (await post(host, {
    action: 'execute', sessionId: 's1', mode: 'upload', branch: 'main', fingerprints: {}, batches: [],
  })).json()).outcome;
  assert.equal(outcome.error, null);
  assert.equal(outcome.push.pushed, false);
  assert.equal(outcome.push.newUpstream, false);
  assert.equal(outcome.push.commits, 0);
  assert.equal(harness.calls.prepare.length, 0);
  assert.equal(harness.calls.current, 0);
});

test('execute rejects stale plans and invalid requests before mutating Git state', async (t) => {
  const { repo } = await makeRepo(t);
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const harness = makeFakeHarness(repo, selectionRef, ['feat: plan']);
  const host = new GitActionsHost(harness.ctx);
  const review = await plan(host);
  const batches = review.body.plan.batches.map((batch) => ({ id: batch.id, files: batch.files, message: batch.message }));
  const headBefore = git(repo, ['rev-parse', 'HEAD']).stdout.trim();

  // A new file appears after planning: executing the old plan must not leave it behind.
  await writeFile(path.join(repo, 'late.txt'), 'late change\n');
  let response = await post(host, { action: 'execute', sessionId: 's1', mode: 'commit', branch: 'main', fingerprints: review.body.plan.fingerprints, batches });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'plan_stale');
  assert.equal(git(repo, ['rev-parse', 'HEAD']).stdout.trim(), headBefore);
  await rm(path.join(repo, 'late.txt'));

  response = await post(host, {
    action: 'execute', sessionId: 's1', mode: 'commit', branch: 'other-branch', fingerprints: review.body.plan.fingerprints, batches,
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'plan_stale');

  response = await post(host, { action: 'execute', sessionId: 's1', mode: 'commit', branch: 'main', fingerprints: review.body.plan.fingerprints, batches: [] });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'invalid_request');

  response = await post(host, {
    action: 'execute', sessionId: 's1', mode: 'commit', branch: 'main',
    fingerprints: review.body.plan.fingerprints,
    batches: [batches[0], { id: batches[0].id, files: ['alpha.txt'], message: 'feat: duplicate id' }],
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'invalid_request');

  response = await post(host, {
    action: 'execute', sessionId: 's1', mode: 'commit', branch: 'main',
    fingerprints: review.body.plan.fingerprints,
    batches: [{ id: 'b1', files: ['alpha.txt'], message: '  ' }],
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'invalid_message');

  response = await post(host, { action: 'generate', sessionId: 's1', mode: 'reset', grouping: 'single', language: 'zh' });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'invalid_request');
  assert.equal(git(repo, ['rev-parse', 'HEAD']).stdout.trim(), headBefore);
});

test('execute rejects a plan when content changes on the same paths, for tracked and untracked files', async (t) => {
  const { repo } = await makeRepo(t);
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const harness = makeFakeHarness(repo, selectionRef, ['feat: first plan', 'feat: second plan']);
  const host = new GitActionsHost(harness.ctx);
  const headBefore = git(repo, ['rev-parse', 'HEAD']).stdout.trim();

  // Same changed paths, but an untracked file's content changes after preview.
  const firstReview = await plan(host);
  await writeFile(path.join(repo, 'notes.txt'), 'edited after preview\n');
  let response = await post(host, {
    action: 'execute', sessionId: 's1', mode: 'commit', branch: 'main',
    fingerprints: firstReview.body.plan.fingerprints,
    batches: firstReview.body.plan.batches.map(({ id, files, message }) => ({ id, files, message })),
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'plan_stale');
  assert.equal(git(repo, ['rev-parse', 'HEAD']).stdout.trim(), headBefore);

  // A tracked file changing to different content with the same path is stale too.
  const secondReview = await plan(host);
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha changed again after second preview\n');
  response = await post(host, {
    action: 'execute', sessionId: 's1', mode: 'commit', branch: 'main',
    fingerprints: secondReview.body.plan.fingerprints,
    batches: secondReview.body.plan.batches.map(({ id, files, message }) => ({ id, files, message })),
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'plan_stale');
  assert.equal(git(repo, ['rev-parse', 'HEAD']).stdout.trim(), headBefore);
  assert.equal(git(repo, ['status', '--porcelain']).stdout.trim().split(/\r?\n/u).length, 2);
});

test('staged-only changes (worktree reverted to HEAD) are rejected before generation and preserve the index on execute', async (t) => {
  const { repo } = await makeRepo(t);
  // Stage alpha v2, then restore its working-tree content to HEAD: status becomes MM.
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha staged version\n');
  git(repo, ['add', 'alpha.txt']);
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha\n');
  assert.equal(git(repo, ['status', '--porcelain']).stdout.split(/\r?\n/u).find((line) => line.endsWith('alpha.txt')), 'MM alpha.txt');

  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const harness = makeFakeHarness(repo, selectionRef, ['feat: must not be generated while staged-only content exists']);
  const host = new GitActionsHost(harness.ctx);
  let response = await post(host, {
    action: 'generate', sessionId: 's1', mode: 'commit', grouping: 'single', language: 'zh',
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'staged_only_changes');
  assert.equal(harness.calls.prepare.length, 0, 'the model is not called for an unsafe staged-only state');
  assert.match(git(repo, ['diff', '--cached', '--name-only']).stdout.trim(), /alpha\.txt/u);

  // Also refuse an older plan whose path/state check might otherwise pass after the worktree changes.
  git(repo, ['reset', '-q', '--', 'alpha.txt']);
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha changed for preview\n');
  const review = await plan(host);
  assert.equal(review.response.status, 200);
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha staged only version\n');
  git(repo, ['add', 'alpha.txt']);
  await writeFile(path.join(repo, 'alpha.txt'), 'alpha\n');
  const headBefore = git(repo, ['rev-parse', 'HEAD']).stdout.trim();
  response = await post(host, {
    action: 'execute', sessionId: 's1', mode: 'commit', branch: 'main',
    fingerprints: review.body.plan.fingerprints,
    batches: review.body.plan.batches.map(({ id, files, message }) => ({ id, files, message })),
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'staged_only_changes');
  assert.equal(git(repo, ['rev-parse', 'HEAD']).stdout.trim(), headBefore);
  assert.deepEqual(git(repo, ['diff', '--cached', '--name-only']).stdout.trim().split(/\r?\n/u), ['alpha.txt']);
  assert.equal(git(repo, ['show', ':alpha.txt']).stdout, 'alpha staged only version\n', 'the staged blob is not overwritten');
});

test('execute never sweeps pre-staged unrelated content into the first batch commit', async (t) => {
  const { repo } = await makeRepo(t);
  await writeFile(path.join(repo, 'beta.txt'), 'beta was already staged\n');
  git(repo, ['add', 'beta.txt']);
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const harness = makeFakeHarness(repo, selectionRef, [JSON.stringify({
    batches: [
      { files: [0, 2], message: 'feat: commit alpha and notes first' },
      { files: [1], message: 'feat: commit staged beta second' },
    ],
  })]);
  const host = new GitActionsHost(harness.ctx);
  const review = await plan(host, { grouping: 'batch' });
  assert.deepEqual(review.body.plan.batches.map((batch) => batch.files), [['alpha.txt', 'notes.txt'], ['beta.txt']]);
  const outcome = (await (await post(host, {
    action: 'execute', sessionId: 's1', mode: 'commit', branch: 'main',
    fingerprints: review.body.plan.fingerprints,
    batches: review.body.plan.batches.map(({ id, files, message }) => ({ id, files, message })),
  })).json()).outcome;
  assert.equal(outcome.error, null);
  assert.equal(outcome.commits.length, 2);
  const firstFiles = git(repo, ['show', '--name-only', '--format=', outcome.commits[0].hash]).stdout.replace(/\r\n/gu, '\n').trim().split('\n').sort();
  assert.deepEqual(firstFiles, ['alpha.txt', 'notes.txt'], 'pre-staged beta stayed out of the first commit');
  const secondFiles = git(repo, ['show', '--name-only', '--format=', outcome.commits[1].hash]).stdout.replace(/\r\n/gu, '\n').trim().split('\n');
  assert.deepEqual(secondFiles, ['beta.txt']);
  assert.equal(git(repo, ['status', '--porcelain']).stdout.trim(), '');
});

test('a failed middle batch returns partial commit info and the remaining batches can be retried', async (t) => {
  const { repo } = await makeRepo(t);
  await writeFile(path.join(repo, 'fail.txt'), 'will fail once\n');
  await writeFile(path.join(repo, 'last.txt'), 'last change\n');
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const reply = JSON.stringify({
    batches: [
      { files: [0], message: 'feat: first batch' },
      { files: [1], message: 'feat: failing batch' },
      { files: [2, 3], message: 'feat: final batch' },
    ],
  });
  const harness = makeFakeHarness(repo, selectionRef, [reply]);
  const host = new GitActionsHost(harness.ctx);
  const review = await plan(host, { grouping: 'batch' });
  assert.deepEqual(
    review.body.plan.batches.map((batch) => batch.files),
    [['alpha.txt'], ['fail.txt'], ['last.txt', 'notes.txt']],
  );

  const hook = path.join(repo, '.git', 'hooks', 'pre-commit');
  const hookScript = [
    '#!/bin/sh',
    'if git diff --cached --name-only | grep -qx "fail.txt"; then',
    '  echo "pre-commit rejected fail.txt" >&2',
    '  exit 1',
    'fi',
    'exit 0',
    '',
  ].join('\n');
  await writeFile(hook, hookScript, 'utf8');
  await chmod(hook, 0o755);

  const payload = {
    action: 'execute', sessionId: 's1', mode: 'commit', branch: 'main',
    fingerprints: review.body.plan.fingerprints,
    batches: review.body.plan.batches,
  };
  const first = await (await post(host, payload)).json();
  assert.equal(first.ok, true);
  assert.equal(first.outcome.error.stage, 'commit');
  assert.equal(first.outcome.error.batchId, 'b2');
  assert.equal(first.outcome.error.code, 'commit_failed');
  assert.equal(first.outcome.commits.length, 1);
  assert.equal(first.outcome.commits[0].id, 'b1');
  assert.equal(first.outcome.push, null);
  const remainingPaths = git(repo, ['status', '--porcelain']).stdout.trim().split(/\r?\n/u).map((line) => line.slice(3)).sort();
  assert.deepEqual(remainingPaths, ['fail.txt', 'last.txt', 'notes.txt']);

  await rm(hook);
  const retryBatch = review.body.plan.batches[1];
  const lastBatch = review.body.plan.batches[2];
  const retry = await (await post(host, {
    action: 'execute', sessionId: 's1', mode: 'commit', branch: 'main',
    fingerprints: review.body.plan.fingerprints,
    batches: [retryBatch, lastBatch],
  })).json();
  assert.equal(retry.outcome.error, null);
  assert.deepEqual(retry.outcome.commits.map((commit) => commit.id), ['b2', 'b3']);
  assert.equal(git(repo, ['status', '--porcelain']).stdout.trim(), '');
  assert.deepEqual(git(repo, ['log', '-3', '--format=%s']).stdout.trim().split(/\r?\n/u), [
    'feat: final batch', 'feat: failing batch', 'feat: first batch',
  ]);
});

test('upload commit success followed by push failure returns both commit info and the push error', async (t) => {
  const { repo } = await makeRepo(t, { remote: false });
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const harness = makeFakeHarness(repo, selectionRef, ['feat: ready to upload']);
  const host = new GitActionsHost(harness.ctx);
  const review = await plan(host, { mode: 'upload' });
  const first = await (await post(host, {
    action: 'execute', sessionId: 's1', mode: 'upload', branch: 'main', fingerprints: review.body.plan.fingerprints, batches: review.body.plan.batches,
  })).json();
  assert.equal(first.ok, true);
  assert.equal(first.outcome.commits.length, 1);
  assert.equal(first.outcome.push, null);
  assert.equal(first.outcome.error.stage, 'push');
  assert.equal(first.outcome.error.code, 'no_remote');
  assert.equal(git(repo, ['status', '--porcelain']).stdout.trim(), '', 'local commit still completed');
});

test('route validation returns JSON errors for bad method, JSON, action, and missing Session', async (t) => {
  const { repo } = await makeRepo(t);
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const { ctx } = makeFakeHarness(repo, selectionRef);
  const host = new GitActionsHost(ctx);

  let response = await host.handleRequest(new Request(`http://localhost${API_PATH}`));
  assert.equal(response.status, 405);
  assert.equal((await response.json()).error.code, 'method_not_allowed');

  response = await post(host, '{not json');
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'invalid_request');

  response = await post(host, { action: 'reset', sessionId: 's1' });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'invalid_request');

  response = await post(host, { action: 'generate', sessionId: 's1', mode: 'commit', grouping: 'all', language: 'zh' });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'invalid_request');

  response = await post(host, { action: 'status', sessionId: 'missing-session' });
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, 'session_not_found');
});

test('a non-Git directory and a remote execution host are rejected before any model call', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-git-actions-nogit-'));
  t.after(async () => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const harness = makeFakeHarness(root, selectionRef);
  const host = new GitActionsHost(harness.ctx);
  let response = await post(host, {
    action: 'generate', sessionId: 's1', mode: 'commit', grouping: 'single', language: 'zh',
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'not_git_repo');
  assert.equal(harness.calls.prepare.length, 0);

  const repoData = await makeRepo(t);
  const remoteHarness = makeFakeHarness(repoData.repo, selectionRef);
  remoteHarness.ctx.workingDirectory.host = () => ({ id: 'ssh-host', cwd: repoData.repo });
  const remoteHost = new GitActionsHost(remoteHarness.ctx);
  response = await post(remoteHost, { action: 'status', sessionId: 's1' });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'remote_session_unsupported');
});

test('dispose aborts in-flight work and refuses new operations', async (t) => {
  const { repo } = await makeRepo(t);
  const selectionRef = { value: { provider: 'deepseek', model: 'deepseek-v4.1-flash' } };
  const { ctx } = makeFakeHarness(repo, selectionRef);
  let started;
  const startedPromise = new Promise((resolve) => { started = resolve; });
  ctx.llm.prepareCall = async (config, signal) => ({
    config: { ...config },
    stream() {
      return (async function* hanging() {
        started();
        await new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
        });
      })();
    },
  });
  const host = new GitActionsHost(ctx);
  const pending = host.generatePlan('s1', { mode: 'commit', grouping: 'single', language: 'zh' });
  await startedPromise;
  host.dispose();
  await assert.rejects(pending, (error) => error.code === 'unavailable');
  await assert.rejects(
    () => host.generatePlan('s1', { mode: 'commit', grouping: 'single', language: 'zh' }),
    (error) => error.code === 'unavailable',
  );
});

test('deadlines map to stable timeout codes and an aborted lock waiter does not block later work', async () => {
  const host = new GitActionsHost({});
  const caller = new AbortController().signal;
  const started = Date.now();
  await assert.rejects(
    () => host.withDeadline(caller, 25, 'commit_timeout', (signal) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    })),
    (error) => error.code === 'commit_timeout' && error.status === 504,
  );
  assert.ok(Date.now() - started < 1000);

  await assert.rejects(
    () => host.withDeadline(caller, 25, 'upload_timeout', (signal) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    })),
    (error) => error.code === 'upload_timeout' && error.status === 504,
  );

  let releaseFirst;
  let firstStarted;
  const firstStartedPromise = new Promise((resolve) => { firstStarted = resolve; });
  const first = host.withRepoLock('/tmp/example-repo', caller, () => {
    firstStarted();
    return new Promise((resolve) => { releaseFirst = resolve; });
  });
  await firstStartedPromise;
  const waiterAbort = new AbortController();
  const second = host.withRepoLock('/tmp/example-repo', waiterAbort.signal, async () => 'must-not-run');
  waiterAbort.abort();
  await assert.rejects(second, (error) => error.code === 'cancelled');

  releaseFirst('first');
  assert.equal(await first, 'first');
  assert.equal(await host.withRepoLock('/tmp/example-repo', caller, async () => 'third'), 'third');
});

test('Host entry claims one owner-only POST route and declares safe defaults', async () => {
  assert.equal(name, 'git-actions');
  assert.deepEqual(inject, ['connection', 'agents', 'llm', 'workingDirectory']);
  assert.deepEqual(DEFAULT_TIMEOUTS, { status: 10_000, generate: 120_000, commit: 120_000, upload: 180_000 });
  assert.deepEqual(STEP_TIMEOUTS, { commit: 60_000, push: 120_000 });
  const routes = [];
  const effects = [];
  const ctx = {
    connection: {
      fetch: {
        register(route) {
          routes.push(route);
          return async () => {};
        },
      },
    },
    effect(callback, label) {
      const disposer = callback();
      effects.push({ label, disposer });
      return disposer;
    },
  };
  apply(ctx);
  assert.equal(routes.length, 1);
  assert.equal(routes[0].path, API_PATH);
  assert.equal(routes[0].path, '/api/git-actions');
  assert.deepEqual(routes[0].methods, ['POST']);
  assert.equal(routes[0].requestBody, 'buffered');
  assert.equal(typeof routes[0].fetch, 'function');
  assert.deepEqual(effects.map(({ label }) => label), [
    'git-actions: abort in-flight work',
    'git-actions: POST /api/git-actions',
  ]);
  const response = await routes[0].fetch(new Request(`http://localhost${API_PATH}`, { method: 'GET' }));
  assert.equal(response.status, 405);
  const disposers = effects.map(({ disposer }) => disposer).reverse();
  for (const disposer of disposers) {
    if (typeof disposer === 'function') await disposer();
  }
});
