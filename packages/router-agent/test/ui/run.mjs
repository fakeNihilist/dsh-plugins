/**
 * Real-browser UI acceptance for the Router panel.
 *
 * Boots an isolated DSH Web profile, seeds synthetic V4 sessions, opens Edge
 * headless over CDP, and drives the actual plugin panel. No real project session
 * is read or written. Screenshots land in test/ui/shots.
 */
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { cp, copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_RA_SYSTEM_PROMPT,
  DEFAULT_ROUTER_PROMPT,
  RA_SYSTEM_PROMPT_VARIABLES,
  ROUTER_PROMPT_VARIABLES,
} from '../../src/shared/router-prompt.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const HOME = process.env.DSH_RA_UI_HOME ?? 'D:/tmp/dsh-ra-ui-home';
const PROJECT = 'D:/tmp/dsh-ra-ui-test';
const OTHER = 'D:/tmp/dsh-ra-ui-other';
const projectDirName = (project) => `--${project.replace(':', '').replaceAll('/', '-')}--`;
const CLI = process.env.DSH_CLI ?? 'D:/deepseek harness/resources/runtime/cli/bin/dsh.cmd';
const CLI_WIN = CLI.replaceAll('/', '\\');
const EDGE = process.env.EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const SHOTS = process.env.DSH_RA_UI_SHOTS_SUBDIR
  ? join(HERE, 'shots', process.env.DSH_RA_UI_SHOTS_SUBDIR)
  : join(HERE, 'shots');
const FORCE_DARK = process.env.DSH_RA_UI_FORCE_DARK === '1';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function runCli(args) {
  execFileSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `""${CLI_WIN}" ${args.join(' ')}"`], {
    env: { ...process.env, DSH_HOME: HOME },
    stdio: 'pipe',
    windowsHide: true,
    windowsVerbatimArguments: true,
  });
}

async function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

async function ensureProfile() {
  await mkdir(join(HOME, 'profiles', 'ui'), { recursive: true });
  let initialized = true;
  try {
    await readFile(join(HOME, 'profiles', 'ui', 'package.json'));
  } catch {
    initialized = false;
  }
  if (!initialized) runCli(['--profile', 'ui', '--from-default-profile', 'web', '--dump-config']);
  let installed = true;
  try {
    await readFile(join(HOME, 'profiles', 'ui', 'node_modules', 'dsh-router-agent', 'package.json'));
  } catch {
    installed = false;
  }
  if (!installed) runCli(['plugin', '--profile', 'ui', 'add', `link:${REPO}`]);
  // The model catalog and account chrome need the same credentials the real
  // profile uses. This copies only local credential/model metadata into the
  // isolated test home; sessions are never copied from the real project.
  // Set DSH_RA_UI_NO_CREDENTIALS=1 to keep the test fully credential-free.
  if (process.env.DSH_RA_UI_NO_CREDENTIALS !== '1') try {
    const userHome = process.env.USERPROFILE ?? process.env.HOME ?? '';
    await copyFile(join(userHome, '.dsh', '.credentials.yaml'), join(HOME, '.credentials.yaml'));
    await cp(join(userHome, '.dsh', 'llm-deepseek'), join(HOME, 'llm-deepseek'), { recursive: true, force: true });
    try {
      await copyFile(join(userHome, '.dsh', 'settings.yaml.imported'), join(HOME, 'settings.yaml'));
    } catch {}
    try {
      await copyFile(join(userHome, '.dsh', 'settings.yaml'), join(HOME, 'settings.yaml'));
    } catch {}
    try {
      // Deterministic light screenshots by default; DSH_RA_UI_THEME=dark keeps
      // the source preference so the same suite can refresh the dark set.
      const settingsPath = join(HOME, 'settings.yaml');
      let text = await readFile(settingsPath, 'utf8');
      if (FORCE_DARK) {
        // The emulated `prefers-color-scheme` only drives the panel when the
        // profile's theme preference is not pinned to light. Pin the isolated
        // profile to dark so the dark suite is reproducible.
        text = text.replace(/preference:\s*(?:light|dark|system)/g, 'preference: dark');
      } else if (process.env.DSH_RA_UI_THEME !== 'dark') {
        text = text.replace(/preference:\s*dark/g, 'preference: light');
      }
      await writeFile(settingsPath, text);
    } catch {}
  } catch {
    // A credential-free profile still exercises extractive briefs and all UI.
  }
  await writeFile(
    join(HOME, 'profiles', 'ui', 'cordis.patch.yml'),
    ['# UI test overrides: deterministic extractive briefs.', '- id: dsh-router-agent', '  config:', '    dev: true', '    summaryUseLlm: false', '    summaryDelayMs: 800', ''].join('\n'),
  );
}

async function seed() {
  // A failed acceptance run can leave its DSH Web child alive; it would race
  // this seed's sidecar cleanup with the next run's server.
  killStrayUiServers();
  await rm(join(HOME, 'sessions'), { recursive: true, force: true });
  await rm(join(OTHER, '.dsh_RA'), { recursive: true, force: true });
  // Build a one-session second project first, then the main corpus. The main
  // corpus is therefore the most recent project and the default selection;
  // switching to this one must rebuild the canvas and the untracked list.
  const otherRoot = join(HOME, '.seed-other');
  await rm(otherRoot, { recursive: true, force: true });
  execFileSync(process.execPath, [join(REPO, 'tools', 'make-fixtures.mjs'), otherRoot], {
    stdio: 'pipe',
    env: { ...process.env, DSH_RA_PROJECT: OTHER },
  });
  const otherFixtures = JSON.parse(
    await readFile(join(otherRoot, projectDirName(OTHER), 'fixtures.json'), 'utf8'),
  );
  const otherSession = otherFixtures.find((row) => row.title === '路由插件设计');
  assert.ok(otherSession, 'second-project fixture missing');
  const otherTarget = join(HOME, 'sessions', projectDirName(OTHER), otherSession.id);
  await mkdir(dirname(otherTarget), { recursive: true });
  await cp(join(otherRoot, projectDirName(OTHER), otherSession.id), otherTarget, { recursive: true });
  await rm(otherRoot, { recursive: true, force: true });
  execFileSync(process.execPath, [join(REPO, 'tools', 'make-fixtures.mjs'), join(HOME, 'sessions')], {
    stdio: 'pipe',
    env: { ...process.env, DSH_RA_PROJECT: PROJECT },
  });
  const fixtures = JSON.parse(await readFile(join(HOME, 'sessions', projectDirName(PROJECT), 'fixtures.json'), 'utf8'));
  const child = fixtures.find((row) => row.title === '登录页：验证码刷新');
  assert.ok(child, 'fixture child missing');
  const boundary = child.boundaries[1] ?? child.boundaries.at(-1);
  await rm(join(PROJECT, '.dsh_RA'), { recursive: true, force: true });
  await mkdir(join(PROJECT, '.dsh_RA', 'proposals'), { recursive: true });
  const now = Date.now();
  // Register the fixture directory as a real Workspace so the DSH sidebar and
  // startup Session are deterministic. The Router panel itself lists every
  // project and scopes the tree to the selected one.
  await mkdir(join(HOME, 'storages'), { recursive: true });
  await writeFile(
    join(HOME, 'storages', 'workspace.json'),
    `${JSON.stringify(
      {
        unit: { name: 'workspace', version: 2 },
        global: {
          initialized: true,
          workspaceIds: ['ui-fixture-workspace'],
          archivedSessionIds: [],
          pinnedSessionIds: [],
        },
        tables: {
          workspaces: {
            'ui-fixture-workspace': {
              // Canonical path: attachSession validates a realpath-normalized
              // Session cwd against this exact string.
              path: resolve(PROJECT),
              title: 'dsh-ra-test',
              sessionIds: fixtures.map((row) => row.id),
              createdAt: new Date(now - 30 * 24 * 3600_000).toISOString(),
              updatedAt: new Date(now).toISOString(),
            },
          },
        },
      },
      null,
      2,
    )}\n`,
  );
  const proposal = {
    token: 'ui-pending',
    project: PROJECT,
    action: 'fork',
    task: '给验证码刷新补一个端到端用例。',
    attachments: [{ id: 'ui-seed-attachment', name: '验证码刷新清单.txt', size: 2048, type: 'text/plain' }],
    targetSessionId: child.id,
    targetTitle: child.title,
    targetLastSeq: child.lastSeq,
    atSeq: boundary.atSeq,
    turn: boundary.turn,
    title: null,
    question: null,
    options: [],
    reason: '「验证码刷新」已经包含 reset 接线；第 3 轮转向焦点顺序，所以从第 2 轮之后分叉，保留刷新上下文。',
    composer: { mode: 'standard', permissions: 'workspace-write', auto: false },
    auto: false,
    status: 'pending',
    createdAt: now,
    expiresAt: now + 3600_000,
    raSessionId: null,
    summary: `从「${child.title}」T${boundary.turn} 分叉（atSeq ${boundary.atSeq}）`,
  };
  await writeFile(join(PROJECT, '.dsh_RA', 'proposals', 'ui-pending.json'), `${JSON.stringify(proposal, null, 2)}\n`);
  const parent = fixtures.find((row) => row.title === '登录页表单校验');
  const autoTarget = fixtures.find((row) => row.title === '用量统计口径');
  const history = [
    {
      id: 'ui-history-1',
      at: new Date(now - 3 * 3600_000).toISOString(),
      task: '登录页表单校验总是误报，帮我定位。',
      attachments: [{ name: '登录页截图.png', bytes: 2048 }],
      action: 'route',
      targetSessionId: parent.id,
      targetTitle: parent.title,
      atSeq: null,
      turn: null,
      reason: '同一功能的延续，直接接回原会话。',
      result: 'sent',
      mode: 'confirm',
      composer: { mode: 'standard', permissions: 'workspace-write', auto: false },
      error: null,
    },
    {
      id: 'ui-history-2',
      at: new Date(now - 2 * 3600_000).toISOString(),
      task: '给验证码刷新补一个端到端用例。',
      action: 'fork',
      targetSessionId: child.id,
      targetTitle: child.title,
      atSeq: boundary.atSeq,
      turn: boundary.turn,
      reason:
        '后续方向不同，从第 2 轮之后分叉。' +
        '这段很长的理由用于验证派发记录中的原因超过三行时会被截断，不再把卡片和弹窗撑高。'.repeat(12),
      result: 'forked',
      mode: 'confirm',
      composer: { mode: 'standard', permissions: 'workspace-write', auto: false },
      error: null,
    },
    {
      id: 'ui-history-3',
      at: new Date(now - 3600_000).toISOString(),
      task: '统计口径里缓存命中算不算输入？',
      action: 'route',
      targetSessionId: autoTarget.id,
      targetTitle: autoTarget.title,
      atSeq: null,
      turn: null,
      reason: '已有会话正好讨论用量统计。',
      result: 'auto',
      mode: 'auto',
      composer: { mode: 'standard', permissions: 'workspace-write', auto: true },
      error: null,
    },
  ];
  await writeFile(
    join(PROJECT, '.dsh_RA', 'dispatch.jsonl'),
    `${history.map((row) => JSON.stringify(row)).join('\n')}\n`,
  );
  return { fixtures, child, proposal };
}

async function startServer() {
  const port = await freePort();
  const logPath = join(HOME, 'ui-run.log');
  await mkdir(HOME, { recursive: true });
  const proc = spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `""${CLI_WIN}" --profile ui --no-open --port ${port} > "${logPath}" 2>&1"`], {
    env: { ...process.env, DSH_HOME: HOME },
    windowsHide: true,
    stdio: 'ignore',
    windowsVerbatimArguments: true,
  });
  let url = null;
  for (let i = 0; i < 100; i += 1) {
    await sleep(300);
    try {
      const log = await readFile(logPath, 'utf8');
      const match = /http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/.exec(log);
      if (match) {
        url = match[0];
        break;
      }
    } catch {
      // server still starting
    }
  }
  if (!url) {
    proc.kill();
    throw new Error(`DSH Web did not start; see ${logPath}`);
  }
  const response = await fetch(url, { redirect: 'manual' });
  const cookies = response.headers.getSetCookie?.() ?? [];
  const cookie = cookies.map((value) => value.split(';')[0]).join('; ');
  const base = new URL(url).origin;
  // First indexing is user-confirmed now; the acceptance profile opts in once
  // the project appears in the Host's session list.
  let started = false;
  let last = null;
  for (let i = 0; i < 120; i += 1) {
    await sleep(250);
    try {
      const state = await fetchJson(`${base}/api/router/state`, cookie);
      last = state;
      if (state.ok && state.onboarding?.status === 'awaiting' && !started) {
        await postJson(`${base}/api/router/api`, cookie, { op: 'onboarding', project: PROJECT, action: 'start' });
        started = true;
      }
      if (state.ok && state.onboarding?.status === 'complete') return { proc, port, base, url, cookie };
    } catch (error) {
      last = String(error?.message ?? error);
    }
  }
  console.error('last state:', JSON.stringify(last)?.slice(0, 800));
  killPort(port);
  killTree(proc);
  throw new Error('Router onboarding did not complete');
}

async function fetchJson(url, cookie) {
  const response = await fetch(url, { headers: { accept: 'application/json', ...(cookie ? { cookie } : {}) } });
  return response.json();
}

async function postJson(url, cookie, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
  return response.json();
}

/**
 * Create a Router-preset session in the isolated Host, resolve its Agent, and
 * verify the scoped tool surface. This is the only automated check that the
 * preset's native executor + allow-list actually compose in a real DSH.
 */
async function assertRouterBoundary(server) {
  const created = await postJson(`${server.base}/api/router/api`, server.cookie, {
    op: 'createTestSession',
    cwd: PROJECT,
    agentPreset: 'router',
  });
  assert.ok(created.sessionId, 'Router test session was not created');
  await postJson(`${server.base}/api/router/api`, server.cookie, {
    op: 'applySettings',
    sessionId: created.sessionId,
    composer: { mode: 'standard', permissions: 'workspace-write' },
  });
  // Plan mode and permission presets are target-session settings; the Router
  // preset itself does not mount plan-mode. Exercise them on a normal session.
  const target = await postJson(`${server.base}/api/router/api`, server.cookie, {
    op: 'createTestSession',
    cwd: PROJECT,
  });
  assert.ok(target.sessionId, 'normal target session was not created');
  const dispatch = await postJson(`${server.base}/api/router/api`, server.cookie, {
    op: 'applySettings',
    sessionId: target.sessionId,
    composer: { mode: 'plan', permissions: 'read-only' },
  });
  assert.equal(dispatch.plan?.after, true, 'plan mode did not apply');
  assert.equal(dispatch.permissions?.after, 'read-only', 'permission preset did not apply');
  const debug = await postJson(`${server.base}/api/router/api`, server.cookie, {
    op: 'debugAgent',
    sessionId: created.sessionId,
  });
  const tools = [...(debug.tools ?? [])].sort();
  assert.deepEqual(tools, ['ra_brief', 'ra_history', 'ra_propose', 'ra_tree']);
  // Both dev-created Sessions went through createSession({workspaceId}); they
  // must be Workspace members, not sidebar「未分组」entries.
  const hostDebug = await postJson(`${server.base}/api/router/api`, server.cookie, { op: 'debug' });
  const workspace = hostDebug.workspaces?.find((item) =>
    String(item.path).replaceAll('\\', '/').toLowerCase() === PROJECT.toLowerCase(),
  );
  assert.ok(workspace, 'fixture Workspace missing from the Host registry');
  for (const sessionId of [created.sessionId, target.sessionId]) {
    assert.ok(
      workspace.sessionIds.includes(sessionId),
      `created Session ${sessionId} did not join the Workspace`,
    );
  }
  console.log('router boundary', JSON.stringify({ preset: debug.preset, tools, dispatch }));
}

async function launchEdge(url) {
  const port = await freePort();
  const profile = join(HOME, `edge-profile-${Date.now()}`);
  const initialUrl = FORCE_DARK ? 'about:blank' : url;
  const proc = spawn(EDGE, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--window-size=1440,1000',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    initialUrl,
  ], { stdio: 'ignore', windowsHide: true });
  let target = null;
  for (let i = 0; i < 100; i += 1) {
    await sleep(300);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((item) => item.type === 'page' && (FORCE_DARK ? item.url === 'about:blank' : item.url.startsWith('http://127.0.0.1:')));
      if (target) break;
    } catch {
      // not up yet
    }
  }
  if (!target) {
    killPort(port);
    killTree(proc);
    throw new Error('Edge CDP target not found');
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolveOpen, rejectOpen) => {
    ws.onopen = resolveOpen;
    ws.onerror = rejectOpen;
  });
  let nextId = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve: resolveCall, reject: rejectCall } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) rejectCall(new Error(JSON.stringify(message.error)));
      else resolveCall(message.result);
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      errors.push(`${message.params.exceptionDetails.text} ${message.params.exceptionDetails.exception?.description ?? ''}`);
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map((arg) => arg.value || arg.description).join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((resolveCall, rejectCall) => {
    const id = ++nextId;
    pending.set(id, { resolve: resolveCall, reject: rejectCall });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) {
      throw new Error(`evaluate failed: ${expression} :: ${JSON.stringify(result.exceptionDetails)}`);
    }
    return result.result?.value;
  };
  const screenshot = async (name) => {
    const result = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(SHOTS, `${name}.png`), Buffer.from(result.data, 'base64'));
  };
  await send('Runtime.enable');
  await send('Page.enable');
  if (FORCE_DARK) {
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: 'dark' }],
    });
    await send('Page.navigate', { url });
    for (let i = 0; i < 80; i += 1) {
      await sleep(250);
      const ready = await evaluate("document.readyState === 'complete' && location.href.startsWith('http://127.0.0.1:')").catch(() => false);
      if (ready) break;
    }
  }
  return { proc, ws, send, evaluate, screenshot, errors, debugPort: port };
}

async function main() {
  await rm(SHOTS, { recursive: true, force: true });
  await mkdir(SHOTS, { recursive: true });
  await ensureProfile();
  const { child, fixtures } = await seed();
  const server = await startServer();
  // A saved dispatch preference of plan must not make the panel claim the
  // Router session is in plan mode; the Router preset has no plan mode.
  await postJson(`${server.base}/api/router/api`, server.cookie, {
    op: 'settings',
    project: PROJECT,
    settings: { composer: { mode: 'plan' } },
  });
  await assertRouterBoundary(server);
  // Prebuild the second project's brief so switching projects in the UI does
  // not pause on the onboarding overlay. The session list scan can lag the
  // server becoming ready, so wait until the project is actually listed
  // before the first user-confirmed index starts.
  const norm = (value) => String(value ?? '').replaceAll('\\', '/').toLowerCase();
  let otherListed = null;
  for (let i = 0; i < 80; i += 1) {
    otherListed = await fetchJson(
      `${server.base}/api/router/state?project=${encodeURIComponent(OTHER)}`,
      server.cookie,
    );
    if (norm(otherListed?.selectedProject?.project) === norm(OTHER)) break;
    await sleep(250);
  }
  assert.equal(
    norm(otherListed?.selectedProject?.project),
    norm(OTHER),
    `second project was not listed: ${JSON.stringify(otherListed)?.slice(0, 500)}`,
  );
  await postJson(`${server.base}/api/router/api`, server.cookie, {
    op: 'onboarding',
    project: OTHER,
    action: 'start',
  });
  let otherState = null;
  for (let i = 0; i < 120; i += 1) {
    otherState = await fetchJson(
      `${server.base}/api/router/state?project=${encodeURIComponent(OTHER)}`,
      server.cookie,
    );
    if (otherState.onboarding?.status === 'complete') break;
    await sleep(250);
  }
  assert.equal(otherState?.onboarding?.status, 'complete', 'second project onboarding did not complete');
  const browser = await launchEdge(server.url);
  let failed = false;
  try {
    const { evaluate, screenshot, errors } = browser;
    const openSettingsSessions = async () => {
      await evaluate("document.querySelector('button[aria-label=\\\"设置\\\"]')?.click()");
      await waitFor(evaluate, "!!document.querySelector('.dra-modal-settings')", 4000);
      await evaluate("document.querySelector('[data-settings-tab=\\\"sessions\\\"]')?.click()");
      await waitFor(evaluate, "document.querySelectorAll('.dra-workspace').length >= 2", 8000);
    };
    const closeSettings = async () => {
      await evaluate("document.querySelector('.dra-modal-head button[aria-label=\\\"关闭\\\"]')?.click()");
      await waitFor(evaluate, "!document.querySelector('.dra-modal')", 4000);
    };
    const blankPoint = async () => evaluate(`(() => {
      const canvas = document.querySelector('.dra-canvas');
      const rect = canvas.getBoundingClientRect();
      const blocked = [...document.querySelectorAll('.dra-node, .dra-detail, .dra-composer-wrap, .dra-zoom')]
        .map((node) => node.getBoundingClientRect());
      for (let y = rect.top + 90; y < rect.bottom - 80; y += 24) {
        for (let x = rect.left + 30; x < rect.right - 30; x += 24) {
          if (blocked.some((r) => x >= r.left - 10 && x <= r.right + 10 && y >= r.top - 10 && y <= r.bottom + 10)) continue;
          const el = document.elementFromPoint(x, y);
          if (el && (el.classList.contains('dra-canvas') || el.classList.contains('dra-world') || el.classList.contains('dra-edges'))) return { x, y };
        }
      }
      return null;
    })()`);
    for (let i = 0; i < 80; i += 1) {
      if (await evaluate("document.readyState === 'complete' && document.body?.innerText.includes('Router')")) break;
      await sleep(300);
    }
    await sleep(1200);
    await evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === '继续');
      if (button) button.click();
    })()`);
    await sleep(500);
    // The empty-account profile may show a second first-run panel. Escape and
    // any explicit close affordance dismiss it; the test then owns the screen.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const open = await evaluate("document.querySelectorAll('[role=\"dialog\"]').length");
      if (!open) break;
      await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await evaluate(`(() => {
        for (const dialog of document.querySelectorAll('[role="dialog"]')) {
          const close = [...dialog.querySelectorAll('button')].find((item) => /关闭|close|×/i.test(item.getAttribute('aria-label') || item.title || item.textContent));
          if (close) close.click();
        }
      })()`);
      await sleep(300);
    }
    const clicked = await evaluate(`(() => {
      const all = [...document.querySelectorAll('button, [role="button"], [role="tab"], a')];
      const hit = all.find((el) => (el.getAttribute('aria-label') || el.textContent || '').trim() === 'Router')
        || all.find((el) => (el.getAttribute('title') || '') === 'Router');
      if (hit) { hit.click(); return true; }
      return false;
    })()`);
    assert.equal(clicked, true, 'Router sidebar entry not clickable');
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length >= 13", 15000);
    await waitFor(evaluate, "document.querySelector('.dra-project .dra-select-value')?.textContent === 'dsh-ra-ui-test'", 10000);
    // With a credential-free profile DSH may show its own sign-in sheet after
    // the panel paints. Close only that sheet so plugin screenshots stay clean.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await sleep(300);
      const closed = await evaluate(`(() => {
        const title = [...document.querySelectorAll('*')].find((el) => !el.closest('.dra') && el.children.length === 0 && el.textContent.trim() === '开始使用');
        if (!title) return false;
        let node = title;
        for (let depth = 0; depth < 7 && node; depth += 1, node = node.parentElement) {
          const buttons = [...(node.querySelectorAll?.('button') ?? [])];
          const close = buttons.find((button) => /关闭|close|×/i.test(button.getAttribute('aria-label') || button.getAttribute('title') || '') || button.textContent.trim() === '');
          if (close) { close.click(); return true; }
        }
        return false;
      })()`);
      if (!closed) break;
    }
    if (FORCE_DARK) {
      const theme = await evaluate(`(() => {
        const style = getComputedStyle(document.querySelector('.dra'));
        return { background: style.backgroundColor, color: style.color };
      })()`);
      console.log('forced dark theme', JSON.stringify(theme));
      const channels = String(theme.background).match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [];
      const scaled = String(theme.background).startsWith('color(srgb')
        ? channels.map((value) => value * 255)
        : channels;
      assert.ok(
        scaled.length === 3 && scaled.reduce((sum, value) => sum + value, 0) / 3 < 128,
        `forced dark theme must produce a dark panel surface: ${JSON.stringify(theme)}`,
      );
    }

    const summary = await evaluate(`(() => ({
      nodes: document.querySelectorAll('.dra-node').length,
      edges: document.querySelectorAll('.dra-edge').length,
      proposal: document.querySelector('.dra-proposal[data-proposal]')?.innerText ?? '',
      project: document.querySelector('.dra-project [aria-haspopup="listbox"]')?.dataset.value,
      countText: document.querySelector('.dra-project')?.innerText ?? '',
      projectInComposer: Boolean(document.querySelector('.dra-composer-bar .dra-project')),
      projectInHeader: Boolean(document.querySelector('.dra-header .dra-project')),
      composer: !!document.querySelector('.dra-composer'),
      search: !!document.querySelector('.dra-search input'),
      onboarding: document.body.innerText.includes('建立会话索引'),
      pill: document.querySelector('.dra-project')?.innerText ?? '',
      projectLabel: document.querySelector('.dra-project .dra-select-value')?.textContent ?? '',
      mode: document.querySelector('.dra-operation-select .dra-select-value')?.textContent ?? '',
    }))()`);
    console.log('summary', JSON.stringify(summary));
    assert.equal(summary.nodes, 13, 'expected 13 tracked nodes');
    assert.equal(summary.edges, 5, 'expected 5 parent→child edges');
    assert.equal(summary.mode, '工作区内修改', 'the composer follows the RA session, not a stale plan setting');
    assert.equal(String(summary.project).split(String.fromCharCode(92)).join('/'), PROJECT);
    assert.equal(summary.countText.trim(), 'dsh-ra-ui-test', 'the workspace trigger shows only its name');
    assert.doesNotMatch(summary.countText, /会话|跟踪|\d/, 'workspace trigger hides session and tracking counts');
    assert.equal(summary.projectInComposer, true, 'workspace switcher lives beside the composer');
    assert.equal(summary.projectInHeader, false, 'the header no longer carries the workspace dropdown');
    assert.equal(summary.onboarding, false, 'onboarding overlay should be gone');
    assert.match(summary.proposal, /T2/);
    assert.match(summary.proposal, /确认发送/);
    assert.match(summary.proposal, /给验证码刷新补一个端到端用例/, 'proposal card shows the original task');
    // Proposal blocks use tonal fills rather than low-contrast overlays, and
    // attachments are visible before dispatch.
    const proposalView = await evaluate(`(() => {
      const root = document.querySelector('.dra-proposal[data-proposal]');
      if (!root) return null;
      const parse = (value) => {
        const text = String(value);
        const srgb = text.match(/color\\(srgb\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)(?:\\s*\\/\\s*([\\d.]+))?\\)/);
        if (srgb) return { r: Number(srgb[1]) * 255, g: Number(srgb[2]) * 255, b: Number(srgb[3]) * 255, a: srgb[4] === undefined ? 1 : Number(srgb[4]) };
        const rgb = text.match(/rgba?\\(([^)]+)\\)/);
        if (!rgb) return null;
        const parts = rgb[1].split(/[ ,/]+/).filter(Boolean).map(Number);
        return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
      };
      const blend = (fg, bg) => ({
        r: fg.r * fg.a + bg.r * (1 - fg.a),
        g: fg.g * fg.a + bg.g * (1 - fg.a),
        b: fg.b * fg.a + bg.b * (1 - fg.a),
        a: 1,
      });
      const background = (el) => {
        const chain = [];
        for (let node = el; node && node !== document.documentElement; node = node.parentElement) chain.push(node);
        let color = { r: 255, g: 255, b: 255, a: 1 };
        for (const node of chain.reverse()) {
          const bg = parse(getComputedStyle(node).backgroundColor);
          if (bg && bg.a > 0) color = blend(bg, color);
        }
        return color;
      };
      const luminance = (color) => {
        const channel = (value) => {
          const c = value / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
      };
      const contrast = (one, two) => {
        const a = luminance(one);
        const b = luminance(two);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      };
      const blocks = [...root.querySelectorAll('[data-block], [data-fact]')].map((el) => {
        const style = getComputedStyle(el);
        return {
          kind: el.dataset.block ?? el.dataset.fact,
          background: style.backgroundColor,
          border: style.borderTopWidth,
          shadow: style.boxShadow,
        };
      });
      const texts = [...root.querySelectorAll('.dra-proposal-block p, .dra-fact-value, .dra-block-label, .dra-fact-label')].map((el) => {
        const style = getComputedStyle(el);
        return {
          text: el.textContent.trim().slice(0, 24),
          color: style.color,
          ratio: contrast(parse(style.color) ?? { r: 0, g: 0, b: 0 }, background(el)),
        };
      });
      return {
        blocks,
        texts,
        fileCount: root.querySelectorAll('.dra-proposal-files .dra-file-chip').length,
        fileText: root.querySelector('.dra-proposal-files .dra-file-chip')?.innerText ?? '',
        taskFont: getComputedStyle(root.querySelector('.dra-proposal-task p')).fontSize,
      };
    })()`);
    assert.ok(proposalView, 'proposal card renders');
    assert.equal(proposalView.fileCount, 1, 'proposal attachments render as chips');
    assert.match(proposalView.fileText, /验证码刷新清单\.txt/);
    assert.ok(proposalView.blocks.length >= 4, `proposal renders its information blocks, got ${proposalView.blocks.length}`);
    assert.ok(
      proposalView.blocks.every((block) => block.shadow === 'none'),
      'proposal blocks have no shadows (no inset rings or colour-block elevation)',
    );
    assert.ok(
      proposalView.blocks.every((block) => block.background === 'rgba(0, 0, 0, 0)'),
      'proposal sections are dividers, not colour blocks',
    );
    assert.ok(
      proposalView.blocks.some((block) => Number.parseFloat(block.border) > 0),
      'proposal sections are separated by hairline dividers',
    );
    const surfaceAudit = await evaluate(`(() => {
      const panel = document.querySelector('.dra');
      const all = [...panel.querySelectorAll('*')];
      const inset = all.filter((el) => getComputedStyle(el).boxShadow.includes('inset')).map((el) => el.className);
      const unstyled = [...panel.querySelectorAll('button')]
        .filter((el) => getComputedStyle(el).transitionDuration === '0s')
        .map((el) => el.className || el.textContent.trim().slice(0, 20));
      const style = getComputedStyle(panel);
      return {
        inset,
        unstyled,
        rim: style.getPropertyValue('--dra-rim'),
        shadowSm: style.getPropertyValue('--dra-shadow-sm'),
        nodeShadow: getComputedStyle(document.querySelector('.dra-node')).boxShadow,
      };
    })()`);
    assert.deepEqual(surfaceAudit.inset, [], 'no element in the panel uses an inset box-shadow');
    assert.deepEqual(surfaceAudit.unstyled, [], 'every panel button has a transition for its state changes');
    assert.equal(surfaceAudit.rim, '', 'the old --dra-rim surface token is gone');
    assert.equal(surfaceAudit.shadowSm, '', 'the old --dra-shadow-sm token is gone');
    assert.doesNotMatch(surfaceAudit.nodeShadow, /inset/);
    const minProposalContrast = Math.min(...proposalView.texts.map((item) => item.ratio));
    assert.ok(
      minProposalContrast >= 4.5,
      `proposal text meets WCAG AA contrast, got ${minProposalContrast.toFixed(2)}: ${JSON.stringify(proposalView.texts)}`,
    );
    const composerBox = await evaluate(`(() => {
      const input = document.querySelector('.dra-composer textarea');
      const rect = input?.getBoundingClientRect();
      return rect ? { height: rect.height, rows: input.rows } : null;
    })()`);
    assert.ok(composerBox?.height >= 84, `composer should be taller, got ${composerBox?.height}`);
    assert.equal(composerBox.rows, 3);
    const composerSizing = await evaluate(`(async () => {
      const input = document.querySelector('.dra-composer textarea');
      const style = getComputedStyle(input);
      const original = input.value;
      const initial = input.getBoundingClientRect().height;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      const afterFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      setter.call(input, Array.from({ length: 24 }, (_, index) => '第' + (index + 1) + '行任务').join('\\n'));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await afterFrame();
      const grown = input.getBoundingClientRect().height;
      const scrollable = input.scrollHeight > input.clientHeight;
      setter.call(input, original);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await afterFrame();
      return {
        initial: Math.round(initial),
        grown: Math.round(grown),
        restored: Math.round(input.getBoundingClientRect().height),
        min: parseFloat(style.minHeight),
        max: parseFloat(style.maxHeight),
        overflowY: style.overflowY,
        scrollable,
      };
    })()`);
    assert.equal(composerSizing.initial, Math.round(composerBox.height), 'the composer starts at its default height');
    assert.ok(
      Math.abs(composerSizing.max - composerSizing.min * 2) <= 1,
      `max composer height is twice the default height: ${JSON.stringify(composerSizing)}`,
    );
    assert.ok(
      composerSizing.grown > composerSizing.initial && composerSizing.grown <= composerSizing.max + 0.5,
      `multi-line input grows up to the doubled maximum: ${JSON.stringify(composerSizing)}`,
    );
    assert.equal(composerSizing.scrollable, true, 'content beyond the maximum scrolls inside the composer');
    assert.equal(composerSizing.overflowY, 'auto');
    assert.equal(composerSizing.restored, composerSizing.initial, 'clearing the task restores the default height');
    const nodeGauge = await evaluate(`(() => {
      const ring = document.querySelector('.dra-node .dra-ring');
      const svg = ring?.querySelector('svg');
      return {
        ring: !!ring,
        percent: ring?.closest('.dra-ctx')?.querySelector('.dra-ctx-text')?.textContent ?? '',
        fills: svg?.querySelectorAll('.dra-ring-fill').length ?? 0,
        nodeCompress: !!document.querySelector('.dra-node .dra-compress'),
      };
    })()`);
    assert.ok(nodeGauge.ring, 'node context is a ring gauge');
    assert.match(nodeGauge.percent, /%|—/);
    assert.equal(nodeGauge.nodeCompress, false, 'compression lives in the detail panel only');
    await screenshot('01-default');

    // Selecting a node turns the composer into a manual dispatch control with
    // the session name and exactly three actions. Auto mode is disabled here.
    await evaluate(`(() => {
      const node = [...document.querySelectorAll('.dra-node')].find((item) => item.querySelector('.dra-node-title')?.textContent === '登录页表单校验');
      node?.click();
    })()`);
    await waitFor(evaluate, "!!document.querySelector('.dra-manual')", 4000);
    const manual = await evaluate(`(() => ({
      title: document.querySelector('.dra-manual-title')?.textContent ?? '',
      options: [...document.querySelectorAll('.dra-seg-btn')].map((item) => item.textContent.trim()),
      forkDisabled: [...document.querySelectorAll('.dra-seg-btn')].find((item) => item.textContent.trim() === '分叉')?.disabled ?? null,
      autoDisabled: document.querySelector('.dra-auto input')?.disabled ?? null,
      autoManual: document.querySelector('.dra-auto')?.dataset.manual ?? null,
    }))()`);
    assert.match(manual.title, /登录页表单校验/);
    assert.deepEqual(manual.options, ['指定', '分叉', '新会话']);
    assert.equal(manual.forkDisabled, false, 'the seeded session has fork boundaries');
    assert.equal(manual.autoDisabled, true, 'manual dispatch never auto-executes');
    assert.equal(manual.autoManual, 'true');
    await screenshot('15-manual');
    await evaluate("document.querySelector('.dra-manual-clear')?.click()");
    await waitFor(evaluate, "!document.querySelector('.dra-manual')", 3000);
    // Attachments: the paperclip uploads bytes to the Host, renders a chip and
    // enables attachment-only dispatch; removing the chip restores the empty
    // state. No task is sent here, so fixtures stay untouched.
    assert.equal(await evaluate("document.querySelector('[data-send]')?.disabled"), true, 'empty composer starts disabled');
    const attachInfo = await evaluate(`(() => {
      const button = document.querySelector('[data-attach]');
      const input = document.querySelector('[data-file-input]');
      return {
        button: !!button,
        aria: button?.getAttribute('aria-label') ?? '',
        title: button?.getAttribute('title'),
        inputHidden: input ? getComputedStyle(input).display : '',
      };
    })()`);
    assert.equal(attachInfo.button, true, 'paperclip button exists');
    assert.equal(attachInfo.aria, '添加文件');
    assert.equal(attachInfo.title, null, 'paperclip has no native title attribute');
    assert.equal(attachInfo.inputHidden, 'none', 'native file input is hidden');
    await evaluate(`(() => {
      const input = document.querySelector('[data-file-input]');
      const file = new File(['hello attachment'], '验收清单.txt', { type: 'text/plain' });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitFor(evaluate, "document.querySelectorAll('.dra-composer-files .dra-file-chip[data-file-id]').length === 1", 6000);
    const uploadedChip = await evaluate(`(() => {
      const chip = document.querySelector('.dra-composer-files .dra-file-chip[data-file-id]');
      return {
        text: chip?.innerText ?? '',
        id: chip?.dataset.fileId ?? '',
        sendDisabled: document.querySelector('[data-send]')?.disabled,
        removeLabel: chip?.querySelector('button')?.getAttribute('aria-label') ?? '',
        chipTitle: chip?.getAttribute('title'),
      };
    })()`);
    assert.match(uploadedChip.text, /验收清单\.txt/);
    assert.match(uploadedChip.text, /16 B/);
    assert.equal(uploadedChip.sendDisabled, false, 'attachment-only composer can send');
    assert.equal(uploadedChip.removeLabel, '移除 验收清单.txt');
    assert.equal(uploadedChip.chipTitle, null, 'attachment chip has no native title');
    await screenshot('12-attachment');
    const uploadFiles = await readdir(join(PROJECT, '.dsh_RA', 'uploads'));
    assert.ok(uploadFiles.includes(`${uploadedChip.id}.bin`), 'raw bytes land in the sidecar uploads directory');
    assert.ok(uploadFiles.includes(`${uploadedChip.id}.json`), 'attachment metadata lands beside the bytes');
    const uploadMeta = JSON.parse(await readFile(join(PROJECT, '.dsh_RA', 'uploads', `${uploadedChip.id}.json`), 'utf8'));
    assert.equal(uploadMeta.name, '验收清单.txt');
    assert.equal(uploadMeta.size, Buffer.byteLength('hello attachment'));
    await evaluate("document.querySelector('.dra-composer-files .dra-file-remove')?.click()");
    await waitFor(evaluate, "document.querySelectorAll('.dra-composer-files .dra-file-chip').length === 0", 3000);
    assert.equal(await evaluate("document.querySelector('[data-send]')?.disabled"), true, 'removing the file returns the empty composer to disabled');

    // Dragging files onto the panel is the second upload entry: the overlay
    // highlights during the drag, the same upload pipeline runs on drop, and
    // plain text drags (without a Files payload) never activate the target.
    const dropHover = await evaluate(`(() => {
      const panel = document.querySelector('.dra');
      const transfer = new DataTransfer();
      transfer.items.add(new File(['dropped bytes'], '拖拽附件.txt', { type: 'text/plain' }));
      const enter = new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: transfer });
      panel.dispatchEvent(enter);
      const over = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer });
      panel.dispatchEvent(over);
      return {
        prevented: enter.defaultPrevented && over.defaultPrevented,
        types: [...transfer.types],
      };
    })()`);
    assert.equal(dropHover.prevented, true, 'file drags over the panel call preventDefault');
    assert.ok(dropHover.types.includes('Files'));
    await sleep(100);
    const dropOverlay = await evaluate(`(() => {
      const overlay = document.querySelector('[data-drop-overlay]');
      return {
        active: overlay?.dataset.dropActive ?? null,
        title: overlay?.querySelector('.dra-drop-title')?.textContent ?? '',
        visibility: overlay ? getComputedStyle(overlay).visibility : '',
      };
    })()`);
    assert.equal(dropOverlay.active, 'true', 'drop overlay highlights while files hover the panel');
    assert.match(dropOverlay.title, /松开以添加文件/);
    await sleep(240);
    assert.equal(
      await evaluate("getComputedStyle(document.querySelector('[data-drop-overlay]')).visibility"),
      'visible',
      'drop overlay fades in for file drags',
    );
    await screenshot('12-drop-overlay');
    await evaluate(`(() => {
      const panel = document.querySelector('.dra');
      const transfer = new DataTransfer();
      transfer.items.add(new File(['dropped bytes'], '拖拽附件.txt', { type: 'text/plain' }));
      panel.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    })()`);
    await waitFor(evaluate, "document.querySelectorAll('.dra-composer-files .dra-file-chip[data-file-id]').length === 1", 6000);
    const droppedChip = await evaluate("document.querySelector('.dra-composer-files .dra-file-chip[data-file-id]')?.innerText ?? ''");
    assert.match(droppedChip, /拖拽附件\.txt/, 'dropped file reaches the attachment list');
    assert.equal(await evaluate("document.querySelector('[data-drop-overlay]')?.dataset.dropActive"), 'false', 'drop overlay hides after drop');
    await evaluate("document.querySelector('.dra-composer-files .dra-file-remove')?.click()");
    await waitFor(evaluate, "document.querySelectorAll('.dra-composer-files .dra-file-chip').length === 0", 3000);
    const textDrag = await evaluate(`(() => {
      const panel = document.querySelector('.dra');
      const transfer = new DataTransfer();
      transfer.setData('text/plain', 'not a file');
      panel.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: transfer }));
      panel.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }));
      return {
        active: document.querySelector('[data-drop-overlay]')?.dataset.dropActive ?? null,
        types: [...transfer.types],
      };
    })()`);
    assert.equal(textDrag.active, 'false', 'plain text drags never activate the file drop target');

    // Pasting a file (e.g. a screenshot) into the task field queues the same
    // upload; a text-only clipboard stays untouched for the browser default.
    const pasteFile = await evaluate(`(() => {
      const area = document.querySelector('[data-composer-input]');
      area.focus();
      const transfer = new DataTransfer();
      transfer.items.add(new File(['pasted bytes'], '粘贴附件.txt', { type: 'text/plain' }));
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer });
      area.dispatchEvent(event);
      return { prevented: event.defaultPrevented };
    })()`);
    assert.equal(pasteFile.prevented, true, 'pasting a file is intercepted for upload');
    await waitFor(evaluate, "document.querySelectorAll('.dra-composer-files .dra-file-chip[data-file-id]').length === 1", 6000);
    const pastedChip = await evaluate(`(() => {
      const chip = document.querySelector('.dra-composer-files .dra-file-chip[data-file-id]');
      return { text: chip?.innerText ?? '', sendDisabled: document.querySelector('[data-send]')?.disabled ?? null };
    })()`);
    assert.match(pastedChip.text, /粘贴附件\.txt/, 'the pasted file becomes an attachment chip');
    assert.equal(pastedChip.sendDisabled, false, 'a pasted attachment enables attachment-only send');
    await screenshot('12-paste-attachment');
    await evaluate("document.querySelector('.dra-composer-files .dra-file-remove')?.click()");
    await waitFor(evaluate, "document.querySelectorAll('.dra-composer-files .dra-file-chip').length === 0", 3000);
    const textPaste = await evaluate(`(() => {
      const area = document.querySelector('[data-composer-input]');
      const transfer = new DataTransfer();
      transfer.setData('text/plain', 'just text');
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer });
      area.dispatchEvent(event);
      return { prevented: event.defaultPrevented, types: [...transfer.types] };
    })()`);
    assert.equal(textPaste.prevented, false, 'a text-only paste is not intercepted');

    const caretBefore = await evaluate(`(() => {
      const caret = document.querySelector('.dra-project .dra-caret');
      const rect = caret?.getBoundingClientRect();
      return rect ? { cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2, tag: caret.tagName.toLowerCase() } : null;
    })()`);
    assert.equal(caretBefore?.tag, 'svg', 'dropdown caret should be an SVG chevron');

    // The project menu is a themed listbox: same type scale as its trigger and
    // rendered inside the panel, not by the OS (the native popup used a larger
    // system font and a blue highlight).
    await evaluate("document.querySelector('.dra-project .dra-select-trigger')?.click()");
    await waitFor(evaluate, "!!document.querySelector('.dra-select-pop')", 4000);
    await sleep(220);
    const projectMenu = await evaluate(`(() => {
      const pop = document.querySelector('.dra-select-pop');
      const options = [...pop.querySelectorAll('[role="option"]')];
      const trigger = document.querySelector('.dra-project .dra-select-trigger');
      return {
        count: options.length,
        selected: pop.querySelectorAll('[data-selected="true"]').length,
        optionFont: options[0] ? getComputedStyle(options[0]).fontSize : null,
        triggerFont: getComputedStyle(trigger).fontSize,
        width: pop.getBoundingClientRect().width,
        triggerWidth: trigger.getBoundingClientRect().width,
        inPanel: Boolean(pop.closest('.dra')),
        opensUp: pop.style.top === 'auto' && pop.style.bottom !== '',
        labels: options.map((option) => option.querySelector('.dra-select-option-label')?.textContent?.trim() ?? ''),
      };
    })()`);
    console.log('project menu', JSON.stringify(projectMenu));
    assert.equal(projectMenu.count, 2, 'the menu lists every project');
    assert.equal(projectMenu.selected, 1, 'project menu marks the current project');
    assert.equal(projectMenu.optionFont, projectMenu.triggerFont, 'project menu font must match the trigger');
    assert.ok(projectMenu.width >= projectMenu.triggerWidth, 'project menu is at least as wide as its trigger');
    assert.equal(projectMenu.inPanel, true, 'project menu stays inside the panel');
    assert.equal(projectMenu.opensUp, true, 'the composer-anchored workspace menu opens upward');
    assert.deepEqual(projectMenu.labels.slice().sort(), ['dsh-ra-ui-other', 'dsh-ra-ui-test'], 'workspace options show names without counts');
    const caretAfter = await evaluate(`(() => {
      const caret = document.querySelector('.dra-project .dra-caret');
      const rect = caret?.getBoundingClientRect();
      return rect ? { cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2 } : null;
    })()`);
    assert.ok(
      caretAfter && Math.abs(caretAfter.cx - caretBefore.cx) < 1 && Math.abs(caretAfter.cy - caretBefore.cy) < 1,
      `caret must rotate around its center: ${JSON.stringify({ caretBefore, caretAfter })}`,
    );
    await screenshot('01-project-menu');

    // Selecting another project rebuilds both the canvas and the session list,
    // instead of only changing the header label.
    await evaluate(`(() => {
      const option = [...document.querySelectorAll('.dra-select-pop [role="option"]')]
        .find((item) => item.textContent.includes('dsh-ra-ui-other'));
      option?.click();
    })()`);
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length === 1", 8000);
    assert.match(
      await evaluate("document.querySelector('.dra-project .dra-select-value')?.textContent ?? ''"),
      /dsh-ra-ui-other/,
    );
    assert.equal(
      await evaluate("document.querySelector('.dra-node-title')?.textContent ?? ''"),
      '路由插件设计',
    );
    await openSettingsSessions();
    const otherWorkspaces = await evaluate(`(() => [...document.querySelectorAll('.dra-workspace')].map((group) => ({
      name: group.querySelector('.dra-workspace-name')?.textContent ?? '',
      text: group.innerText,
    })))()`);
    assert.match(
      otherWorkspaces.find((group) => group.name === 'dsh-ra-ui-other')?.text ?? '',
      /路由插件设计/,
      'settings lists the other workspace while it is selected',
    );
    assert.match(
      otherWorkspaces.find((group) => group.name === 'dsh-ra-ui-test')?.text ?? '',
      /登录页表单校验/,
      'all-sessions settings can operate workspaces other than the selected project',
    );
    await closeSettings();

    // Back to the fixture project: 13 nodes and its full session list return.
    await evaluate("document.querySelector('.dra-project .dra-select-trigger')?.click()");
    await waitFor(evaluate, "!!document.querySelector('.dra-select-pop')", 4000);
    await evaluate(`(() => {
      const option = [...document.querySelectorAll('.dra-select-pop [role="option"]')]
        .find((item) => item.textContent.includes('dsh-ra-ui-test'));
      option?.click();
    })()`);
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length >= 13", 8000);
    assert.match(
      await evaluate("document.querySelector('.dra-project .dra-select-value')?.textContent ?? ''"),
      /dsh-ra-ui-test/,
    );
    await sleep(400);

    // Child is below its parent in the default vertical layout.
    const geometry = await evaluate(`(() => {
      const find = (title) => [...document.querySelectorAll('.dra-node')].find((node) => node.querySelector('.dra-node-title')?.textContent === title);
      const parent = find('登录页表单校验').getBoundingClientRect();
      const child = find('登录页：验证码刷新').getBoundingClientRect();
      return { parent: parent.toJSON(), child: child.toJSON() };
    })()`);
    assert.ok(geometry.child.top > geometry.parent.bottom, 'vertical fork must grow downward');
    assert.ok(geometry.child.left < geometry.parent.right && geometry.child.right > geometry.parent.left, 'child stays under the parent column');

    // Detail has no overview/lineage/one-liner.
    await evaluate(`(() => {
      const node = [...document.querySelectorAll('.dra-node')].find((item) => item.querySelector('.dra-node-title')?.textContent === '登录页表单校验');
      node.click();
    })()`);
    await sleep(400);
    const detail = await evaluate("document.querySelector('.dra-detail')?.innerText ?? ''");
    assert.match(detail, /上下文/);
    assert.match(detail, /不再跟踪/);
    assert.doesNotMatch(detail, /概览|血缘|一句话|分叉点/);
    await screenshot('02-detail');

    // "Open session" must navigate through uiWorkspace with a SessionId, not
    // an object wrapper (which resolves to an unknown target and does nothing).
    const opened = await evaluate(`(() => {
      const button = [...document.querySelectorAll('.dra-detail button')].find((item) => item.textContent.includes('打开会话'));
      if (!button) return false;
      button.click();
      return true;
    })()`);
    assert.equal(opened, true, 'detail open-session button missing');
    await sleep(1200);
    const navigation = await evaluate(`(() => {
      const panel = document.querySelector('.dra');
      return {
        present: Boolean(panel),
        visible: panel ? Boolean(panel.offsetParent) && panel.getBoundingClientRect().width > 0 : false,
        text: document.body.innerText.slice(0, 160),
      };
    })()`);
    console.log('navigation', JSON.stringify(navigation));
    await waitFor(
      evaluate,
      "(() => { const panel = document.querySelector('.dra'); return !panel || !panel.offsetParent || panel.getBoundingClientRect().width === 0; })()",
      10000,
    );
    await sleep(600);
    const reopened = await evaluate(`(() => {
      const all = [...document.querySelectorAll('button, [role="button"], [role="tab"], a')];
      const hit = all.find((el) => (el.getAttribute('aria-label') || el.textContent || '').trim() === 'Router')
        || all.find((el) => (el.getAttribute('title') || '') === 'Router');
      if (hit) { hit.click(); return true; }
      return false;
    })()`);
    assert.equal(reopened, true, 'Router sidebar entry missing after navigation');
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length >= 13", 15000);
    await sleep(500);

    await evaluate("document.querySelector('.dra-detail button[aria-label=\"关闭详情\"]')?.click()");
    await sleep(300);

    // Search dims non-matches and Enter selects a hit.
    await evaluate(`(() => {
      const input = document.querySelector('.dra-search input');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, '验证码');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(350);
    const dimmed = await evaluate("document.querySelectorAll('.dra-node[data-dim=\\\"true\\\"]').length");
    assert.ok(dimmed > 0, 'search should dim non-matching nodes');
    await evaluate(`(() => {
      const input = document.querySelector('.dra-search input');
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    })()`);
    await sleep(250);
    assert.match(await evaluate("document.querySelector('.dra-detail-title')?.textContent ?? ''"), /验证码/);
    await evaluate(`(() => { const input=document.querySelector('.dra-search input'); const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; setter.call(input,''); input.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await evaluate("document.querySelector('.dra-detail button[aria-label=\"关闭详情\"]')?.click()");
    await sleep(250);

    // Settings is a left category menu + right pane. Display holds layout and
    // turn display; Models and Behavior keep their own groups.
    await evaluate("document.querySelector('button[aria-label=\\\"设置\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('.dra-modal-settings')", 4000);
    const settingsMenu = await evaluate(`(() => {
      const modal = document.querySelector('.dra-modal-settings');
      const menu = modal?.querySelector('.dra-settings-menu');
      const pane = modal?.querySelector('.dra-settings-pane');
      const menuRect = menu?.getBoundingClientRect();
      const paneRect = pane?.getBoundingClientRect();
      return {
        width: modal?.getBoundingClientRect().width ?? 0,
        height: modal?.getBoundingClientRect().height ?? 0,
        tabs: [...(menu?.querySelectorAll('.dra-settings-menu-item') ?? [])].map((tab) => ({
          id: tab.dataset.settingsTab,
          label: tab.textContent.trim(),
          selected: tab.getAttribute('aria-selected') === 'true',
        })),
        sideBySide: Boolean(menuRect && paneRect && paneRect.left >= menuRect.right - 0.5),
        paneOverflow: pane ? getComputedStyle(pane).overflowY : '',
        rows: pane?.querySelectorAll('.dra-setting-row').length ?? 0,
        descriptions: [...(pane?.querySelectorAll('.dra-setting-desc') ?? [])].map((item) => item.textContent?.trim() ?? ''),
        infoTips: pane?.querySelectorAll('.dra-setting-info').length ?? 0,
        layoutLabel: document.querySelector('#dra-layout')?.querySelector('.dra-select-value')?.textContent ?? '',
        selectWidths: [...(pane?.querySelectorAll('.dra-setting-control .dra-select') ?? [])].map((el) => Math.round(el.getBoundingClientRect().width)),
        selectHeights: [...(pane?.querySelectorAll('.dra-setting-control .dra-select') ?? [])].map((el) => Math.round(el.getBoundingClientRect().height)),
        text: pane?.innerText ?? '',
      };
    })()`);
    assert.deepEqual(settingsMenu.tabs.map((tab) => tab.id), ['display', 'models', 'behavior', 'prompt', 'sessions']);
    assert.deepEqual(settingsMenu.tabs.map((tab) => tab.label), ['显示', '模型', '行为', '提示词', '会话索引']);
    assert.equal(settingsMenu.tabs[0].selected, true, 'settings opens on the display group');
    assert.ok(settingsMenu.width >= 740, `settings dialog should be wide enough for a left menu and a right pane, got ${settingsMenu.width}`);
    assert.ok(settingsMenu.height >= 520, `settings dialog should use its fixed height, got ${settingsMenu.height}`);
    assert.equal(settingsMenu.sideBySide, true, 'category menu sits left of the settings pane');
    assert.equal(settingsMenu.paneOverflow, 'auto', 'only the right pane scrolls');
    assert.equal(settingsMenu.rows, 2, 'display group has layout and turn display');
    assert.equal(settingsMenu.descriptions.length, 0, 'description paragraphs are replaced by info tooltips');
    assert.equal(settingsMenu.infoTips, 2, 'display rows expose concise info tooltips');
    assert.equal(settingsMenu.layoutLabel, '纵向', 'layout option copy is compact');
    assert.equal(settingsMenu.selectWidths.length, 1);
    assert.ok(settingsMenu.selectWidths.every((width) => width >= 160 && width <= 172), `settings dropdowns are reduced to the compact column, got ${settingsMenu.selectWidths}`);
    assert.ok(settingsMenu.selectHeights.every((height) => height >= 24 && height <= 40), `settings dropdowns stay one-line tall, got ${settingsMenu.selectHeights}`);
    assert.doesNotMatch(settingsMenu.text, /只用于 Router 的对话与路由判断|用于首次建立索引和后台摘要刷新|在会话下方只读显示已完成轮次/);
    await screenshot('03-settings');

    // Models group: three model selects; other groups' controls are hidden.
    await evaluate("document.querySelector('[data-settings-tab=\\\"models\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('#dra-ra-model')", 4000);
    const settingsModels = await evaluate(`(() => {
      const trigger = document.querySelector('#dra-ra-model');
      const pane = document.querySelector('.dra-settings-pane');
      return {
        text: pane?.innerText ?? '',
        raLabel: trigger?.querySelector('.dra-select-value')?.textContent ?? '',
        raDisabled: Boolean(trigger?.disabled),
        hasIndexModel: !!document.querySelector('#dra-index-model'),
        hasNewModel: !!document.querySelector('#dra-new-model'),
        hasAutoAsk: !!document.querySelector('#dra-auto-ask'),
        hasTracking: !!document.querySelector('#dra-tracking-days'),
        hasShowTurns: !!document.querySelector('#dra-show-turns'),
        height: pane?.closest('.dra-modal')?.getBoundingClientRect().height ?? 0,
        effort: {
          ra: !!document.querySelector('#dra-ra-effort'),
          index: !!document.querySelector('#dra-index-effort'),
          new: !!document.querySelector('#dra-new-effort'),
          raLabel: document.querySelector('#dra-ra-effort .dra-select-value')?.textContent ?? '',
        },
        rows: pane?.querySelectorAll('.dra-setting-row').length ?? 0,
        descriptions: [...(pane?.querySelectorAll('.dra-setting-desc') ?? [])].map((item) => item.textContent?.trim() ?? ''),
        infoTips: pane?.querySelectorAll('.dra-setting-info').length ?? 0,
        selectWidths: [...(pane?.querySelectorAll('.dra-setting-control .dra-select') ?? [])].map((el) => Math.round(el.getBoundingClientRect().width)),
        selectHeights: [...(pane?.querySelectorAll('.dra-setting-control .dra-select') ?? [])].map((el) => Math.round(el.getBoundingClientRect().height)),
      };
    })()`);
    assert.equal(settingsModels.hasIndexModel, true, 'settings expose a separate index model');
    assert.equal(settingsModels.hasNewModel, true, 'settings expose the new-session model');
    assert.equal(settingsModels.hasAutoAsk, false, 'behavior controls belong to another group');
    assert.equal(settingsModels.hasTracking, false);
    assert.equal(settingsModels.hasShowTurns, false);
    assert.equal(settingsModels.rows, 3);
    assert.equal(settingsModels.height, settingsMenu.height, 'the dialog height stays fixed on the model group');
    assert.ok(settingsModels.selectWidths.length >= 3);
    assert.ok(settingsModels.selectWidths.every((width) => width >= 160 && width <= 172), `model dropdowns are reduced to the compact column, got ${settingsModels.selectWidths}`);
    assert.ok(settingsModels.selectHeights.every((height) => height >= 24 && height <= 40), `model dropdowns stay one-line tall, got ${settingsModels.selectHeights}`);
    assert.equal(settingsModels.descriptions.length, 0, 'model rows use short labels only');
    assert.match(settingsModels.text, /新会话模型/);
    assert.match(settingsModels.text, /索引模型/);
    if (!settingsModels.raDisabled) {
      assert.ok(
        settingsModels.raLabel && settingsModels.raLabel !== '选择模型',
        `RA model should fall back to a catalog model, got "${settingsModels.raLabel}"`,
      );
      assert.equal(settingsModels.effort.ra, true, 'reasoning-capable models expose a thinking effort selector');
      assert.equal(settingsModels.effort.index, true);
      assert.equal(settingsModels.effort.new, true);
      assert.match(settingsModels.effort.raLabel, /思考强度：Max/, 'the deployment default effort is preselected');
    }
    await screenshot('03-settings-models');

    // Pick a different thinking effort for the Router model; the choice must
    // survive tab switches and be included when the settings are saved.
    if (!settingsModels.raDisabled && settingsModels.effort.ra) {
      await evaluate("document.querySelector('#dra-ra-effort')?.click()");
      await waitFor(evaluate, "!!document.querySelector('.dra-select-pop')", 4000);
      const effortOptions = await evaluate(`(() => [...document.querySelectorAll('.dra-select-pop [role="option"]')].map((option) => ({
        value: option.dataset.value,
        label: option.textContent.trim(),
      })))()`);
      assert.ok(effortOptions.some((option) => option.value === 'low'), 'the model catalog exposes the low effort');
      assert.ok(effortOptions.some((option) => option.value === 'max'), 'the model catalog exposes the max effort');
      assert.ok(effortOptions.every((option) => option.label.startsWith('思考强度：')), 'effort options name the setting');
      await evaluate(`(() => {
        const option = [...document.querySelectorAll('.dra-select-pop [role="option"]')].find((item) => item.dataset.value === 'low');
        option?.click();
      })()`);
      await waitFor(evaluate, "!document.querySelector('.dra-select-pop')", 3000);
      assert.match(
        await evaluate("document.querySelector('#dra-ra-effort .dra-select-value')?.textContent ?? ''"),
        /low/i,
        'the selected effort is reflected in the trigger',
      );
    }

    // Behavior group: auto-ask policy and tracking window.
    await evaluate("document.querySelector('[data-settings-tab=\\\"behavior\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('#dra-auto-ask')", 4000);
    const settingsBehavior = await evaluate(`(() => {
      const pane = document.querySelector('.dra-settings-pane');
      return {
        hasAutoAsk: !!document.querySelector('#dra-auto-ask'),
        hasTracking: !!document.querySelector('#dra-tracking-days'),
        hasNewSessionHandoff: !!document.querySelector('#dra-new-session-handoff'),
        newSessionHandoffChecked: Boolean(document.querySelector('#dra-new-session-handoff')?.checked),
        newSessionHandoffLabel: document.querySelector('#dra-new-session-handoff')?.closest('.dra-setting-toggle')?.innerText?.trim() ?? '',
        hasPointDispatch: !!document.querySelector('#dra-point-dispatch'),
        pointDispatchChecked: Boolean(document.querySelector('#dra-point-dispatch')?.checked),
        pointDispatchLabel: document.querySelector('#dra-point-dispatch')?.closest('.dra-setting-toggle')?.innerText?.trim() ?? '',
        hasBlockDispatch: !!document.querySelector('#dra-block-dispatch-compaction'),
        hasCompactionBlockCount: !!document.querySelector('#dra-compaction-block-count'),
        hasCompactionBlockPercent: !!document.querySelector('#dra-compaction-block-percent'),
        blockDispatchChecked: Boolean(document.querySelector('#dra-block-dispatch-compaction')?.checked),
        compactionBlockCount: document.querySelector('#dra-compaction-block-count')?.value ?? '',
        compactionBlockPercent: document.querySelector('#dra-compaction-block-percent')?.value ?? '',
        cardRows: document.querySelector('[data-settings-card="compaction-dispatch"]')?.querySelectorAll('.dra-setting-row').length ?? 0,
        cardContainsAll: ['dra-block-dispatch-compaction', 'dra-compaction-block-count', 'dra-compaction-block-percent'].every((id) => Boolean(document.querySelector('[data-settings-card="compaction-dispatch"] #' + id))),
        cardBorder: document.querySelector('[data-settings-card="compaction-dispatch"]') ? getComputedStyle(document.querySelector('[data-settings-card="compaction-dispatch"]')).borderTopStyle : '',
        cardTitle: document.querySelector('[data-settings-card="compaction-dispatch"] .dra-settings-card-title')?.textContent ?? '',
        cardLabelledBy: document.querySelector('[data-settings-card="compaction-dispatch"]')?.getAttribute('aria-labelledby') ?? '',
        cardHeadHeight: document.querySelector('[data-settings-card="compaction-dispatch"] .dra-settings-card-head')?.getBoundingClientRect().height ?? 0,
        cardGap: (() => {
          const card = document.querySelector('[data-settings-card="compaction-dispatch"]');
          const tracking = document.querySelector('#dra-point-dispatch')?.closest('.dra-setting-row');
          return card && tracking ? card.getBoundingClientRect().top - tracking.getBoundingClientRect().bottom : 0;
        })(),
        cardTitleAboveRows: (() => {
          const title = document.querySelector('[data-settings-card="compaction-dispatch"] .dra-settings-card-title');
          const row = document.querySelector('[data-settings-card="compaction-dispatch"] .dra-setting-row');
          return Boolean(title && row && title.getBoundingClientRect().bottom < row.getBoundingClientRect().top);
        })(),
        hasRaModel: !!document.querySelector('#dra-ra-model'),
        height: pane?.closest('.dra-modal')?.getBoundingClientRect().height ?? 0,
        rows: pane?.querySelectorAll('.dra-setting-row').length ?? 0,
        descriptions: [...(pane?.querySelectorAll('.dra-setting-desc') ?? [])].map((item) => item.textContent?.trim() ?? ''),
        infoTips: pane?.querySelectorAll('.dra-setting-info').length ?? 0,
        selectWidths: [...(pane?.querySelectorAll('.dra-setting-control .dra-select') ?? [])].map((el) => Math.round(el.getBoundingClientRect().width)),
        text: pane?.innerText ?? '',
      };
    })()`);
    assert.equal(settingsBehavior.hasAutoAsk, true, 'settings expose the auto-ask policy');
    assert.equal(settingsBehavior.hasTracking, true, 'settings expose the tracking window');
    assert.equal(settingsBehavior.hasNewSessionHandoff, true, 'settings expose the new-session handoff switch');
    assert.equal(settingsBehavior.newSessionHandoffChecked, true, 'new-session handoff defaults on');
    assert.match(settingsBehavior.newSessionHandoffLabel, /已开启/);
    assert.equal(settingsBehavior.hasPointDispatch, true, 'settings expose the point-dispatch switch');
    assert.equal(settingsBehavior.pointDispatchChecked, true, 'point dispatch defaults on');
    assert.match(settingsBehavior.pointDispatchLabel, /已开启/);
    assert.equal(settingsBehavior.hasBlockDispatch, true, 'settings expose compaction handoff blocking');
    assert.equal(settingsBehavior.hasCompactionBlockCount, true, 'settings expose the compaction count threshold');
    assert.equal(settingsBehavior.hasCompactionBlockPercent, true, 'settings expose the occupancy threshold');
    assert.equal(settingsBehavior.blockDispatchChecked, true, 'compaction handoff blocking defaults on');
    assert.equal(settingsBehavior.compactionBlockCount, '3', 'default compaction count threshold is 3');
    assert.equal(settingsBehavior.compactionBlockPercent, '40', 'default occupancy threshold is 40%');
    assert.equal(settingsBehavior.cardRows, 3, 'the three compaction controls share one card');
    assert.equal(settingsBehavior.cardContainsAll, true);
    assert.equal(settingsBehavior.cardBorder, 'solid');
    assert.equal(settingsBehavior.cardTitle, '会话阈值处理', 'one heading names all three threshold settings');
    assert.equal(settingsBehavior.cardLabelledBy, 'dra-session-threshold-title', 'the grouped card is labelled by its heading');
    assert.ok(settingsBehavior.cardHeadHeight >= 28, 'the grouped title gets its own header row');
    assert.equal(settingsBehavior.cardTitleAboveRows, true, 'the title sits above all grouped controls');
    assert.ok(settingsBehavior.cardGap >= 10, `the threshold card is separated from the preceding row, got ${settingsBehavior.cardGap}px`);
    assert.equal(settingsBehavior.hasRaModel, false, 'model controls belong to the model group');
    assert.equal(settingsBehavior.rows, 7);
    assert.equal(settingsBehavior.height, settingsMenu.height, 'the dialog height stays fixed on the behavior group');
    assert.equal(settingsBehavior.selectWidths.length, 2);
    assert.ok(settingsBehavior.selectWidths.every((width) => width >= 160 && width <= 172), `behavior dropdowns are reduced to the compact column, got ${settingsBehavior.selectWidths}`);
    assert.equal(settingsBehavior.descriptions.length, 0);
    assert.equal(settingsBehavior.infoTips, 7, 'behavior rows explain details through info tooltips');
    assert.match(settingsBehavior.text, /自动执行追问/);
    assert.match(settingsBehavior.text, /跟踪范围/);
    assert.match(settingsBehavior.text, /新建会话交接包/);
    assert.match(settingsBehavior.text, /分点派发/);
    assert.match(settingsBehavior.text, /不再交给该会话/);
    assert.match(settingsBehavior.text, /压缩次数阈值/);
    assert.match(settingsBehavior.text, /占用阈值/);
    await screenshot('03-settings-behavior');
    await evaluate("document.querySelector('#dra-new-session-handoff')?.click()");
    await sleep(80);
    const handoffOff = await evaluate(`(() => ({
      checked: Boolean(document.querySelector('#dra-new-session-handoff')?.checked),
      text: document.querySelector('#dra-new-session-handoff')?.closest('.dra-setting-toggle')?.innerText?.trim() ?? '',
      on: document.querySelector('#dra-new-session-handoff')?.closest('.dra-setting-toggle')?.dataset.on ?? '',
    }))()`);
    assert.deepEqual(handoffOff, { checked: false, text: '已关闭', on: 'false' });
    await evaluate("document.querySelector('#dra-new-session-handoff')?.click()");
    await sleep(80);
    assert.equal(await evaluate("document.querySelector('#dra-new-session-handoff')?.checked"), true);
    await evaluate("document.querySelector('#dra-point-dispatch')?.click()");
    await sleep(80);
    assert.deepEqual(
      await evaluate(`(() => ({
        checked: Boolean(document.querySelector('#dra-point-dispatch')?.checked),
        text: document.querySelector('#dra-point-dispatch')?.closest('.dra-setting-toggle')?.innerText?.trim() ?? '',
        on: document.querySelector('#dra-point-dispatch')?.closest('.dra-setting-toggle')?.dataset.on ?? '',
      }))()`),
      { checked: false, text: '已关闭', on: 'false' },
    );
    await evaluate("document.querySelector('#dra-point-dispatch')?.click()");
    await sleep(80);
    assert.equal(await evaluate("document.querySelector('#dra-point-dispatch')?.checked"), true);
    // Prompt group: two tabs (Router prompt / RA system prompt), each with its
    // own default, variable tags, reset button and concise explanation.
    await evaluate("document.querySelector('[data-settings-tab=\\\"prompt\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('#dra-router-prompt')", 4000);
    const promptTabs = await evaluate(`(() => {
      const tabs = [...document.querySelectorAll('[data-prompt-tab]')];
      const pane = document.querySelector('[data-settings-panel="prompt"]');
      return {
        labels: tabs.map((tab) => tab.textContent.trim()),
        roles: tabs.map((tab) => tab.getAttribute('role')),
        selected: tabs.map((tab) => tab.getAttribute('aria-selected')),
        panel: document.querySelector('[data-prompt-panel]')?.dataset.promptPanel ?? '',
        help: document.querySelector('.dra-prompt-help')?.textContent ?? '',
        hasOldHint: pane?.innerText.includes('当前使用默认提示词') ?? false,
        hasInsertLabel: pane?.innerText.includes('插入变量') ?? false,
        varLabels: document.querySelectorAll('.dra-prompt-vars-label').length,
      };
    })()`);
    assert.deepEqual(promptTabs.labels, ['Router 提示词', 'RA 系统提示词']);
    assert.deepEqual(promptTabs.roles, ['tab', 'tab']);
    assert.deepEqual(promptTabs.selected, ['true', 'false']);
    assert.equal(promptTabs.panel, 'router');
    assert.match(promptTabs.help, /路由偏好/);
    assert.equal(promptTabs.hasOldHint, false, 'the old default-prompt helper text is removed');
    assert.equal(promptTabs.hasInsertLabel, false, 'the 插入变量 label is removed');
    assert.equal(promptTabs.varLabels, 0);
    const promptTab = await evaluate(`(() => {
      const area = document.querySelector('#dra-router-prompt');
      const reset = document.querySelector('[aria-label="恢复默认提示词"]');
      return {
        value: area?.value ?? '',
        placeholder: area?.placeholder ?? '',
        resetLabel: reset?.getAttribute('aria-label') ?? '',
        resetDisabled: Boolean(reset?.disabled),
        isDefault: area?.dataset.promptDefault ?? '',
        borderWidth: area ? getComputedStyle(area).borderTopWidth : '',
        boxShadow: area ? getComputedStyle(area).boxShadow : '',
        vars: [...document.querySelectorAll('.dra-var-tag')].map((tag) => tag.dataset.var ?? ''),
        transition: area ? getComputedStyle(area).transitionDuration : '',
      };
    })()`);
    assert.equal(promptTab.value, DEFAULT_ROUTER_PROMPT, 'the prompt editor displays the built-in default prompt');
    assert.equal(promptTab.isDefault, 'true');
    assert.match(promptTab.placeholder, /输入 Router 提示词/);
    assert.ok(promptTab.resetLabel.length > 0, 'prompt reset exposes an accessible label');
    assert.equal(promptTab.resetDisabled, true, 'reset is disabled while the default prompt is untouched');
    assert.equal(promptTab.borderWidth, '1px', 'prompt textarea is a bordered input, not a shadowed block');
    assert.equal(promptTab.boxShadow, 'none', 'prompt textarea has no idle shadow');
    assert.deepEqual(
      promptTab.vars,
      ROUTER_PROMPT_VARIABLES.map((item) => item.token),
      'the variable tags list every supported prompt variable',
    );
    assert.notEqual(promptTab.transition, '0s', 'prompt textarea style changes are transitioned');
    assert.ok(DEFAULT_ROUTER_PROMPT.includes('{{projectName}}'), 'the default prompt demonstrates variables');

    // Clicking a variable tag inserts it at the caret (not at the end).
    await evaluate(`(() => {
      const area = document.querySelector('#dra-router-prompt');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(area, '前缀后缀');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(100);
    await evaluate(`(() => {
      const area = document.querySelector('#dra-router-prompt');
      area.focus();
      area.setSelectionRange(2, 2);
      const tag = [...document.querySelectorAll('.dra-var-tag')].find((item) => item.dataset.var === '{{task}}');
      tag?.click();
    })()`);
    await sleep(150);
    const insertedPrompt = await evaluate(`(() => {
      const area = document.querySelector('#dra-router-prompt');
      return {
        value: area.value,
        start: area.selectionStart,
        end: area.selectionEnd,
        focused: document.activeElement === area,
        resetDisabled: Boolean(document.querySelector('[aria-label="恢复默认提示词"]')?.disabled),
      };
    })()`);
    assert.equal(insertedPrompt.value, '前缀{{task}}后缀', 'a variable tag is inserted at the caret');
    assert.equal(insertedPrompt.start, 2 + '{{task}}'.length, 'the caret sits after the inserted variable');
    assert.equal(insertedPrompt.focused, true, 'the prompt editor regains focus after insertion');
    assert.equal(insertedPrompt.resetDisabled, false, 'editing the default prompt enables reset');
    await evaluate(`(() => {
      const area = document.querySelector('#dra-router-prompt');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(area, '优先继续父会话。\\n回答保持简洁。');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(120);
    assert.equal(await evaluate("document.querySelector('[aria-label=\\\"恢复默认提示词\\\"]')?.disabled"), false);
    await evaluate("document.querySelector('[data-settings-tab=\\\"display\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('#dra-layout')", 4000);
    await evaluate("document.querySelector('[data-settings-tab=\\\"prompt\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('#dra-router-prompt')", 4000);
    assert.match(
      await evaluate("document.querySelector('#dra-router-prompt')?.value ?? ''"),
      /优先继续父会话/,
      'switching settings tabs keeps the prompt draft',
    );
    await screenshot('03-settings-prompt');
    await evaluate("document.querySelector('[aria-label=\\\"恢复默认提示词\\\"]')?.click()");
    await sleep(120);
    assert.equal(
      await evaluate("document.querySelector('#dra-router-prompt')?.value ?? ''"),
      DEFAULT_ROUTER_PROMPT,
      'reset restores the displayed default prompt',
    );
    assert.equal(
      await evaluate("document.querySelector('#dra-router-prompt')?.dataset.promptDefault ?? ''"),
      'true',
      'the restored prompt is treated as the default again',
    );
    assert.equal(
      await evaluate("document.querySelector('[aria-label=\\\"恢复默认提示词\\\"]')?.disabled"),
      true,
      'reset is disabled again after restoring the default',
    );
    await screenshot('03-settings-prompt-default');
    await evaluate(`(() => {
      const area = document.querySelector('#dra-router-prompt');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(area, '优先继续父会话。');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);

    // RA system prompt tab: its own default, variables and reset/draft states.
    const customRaSystemPrompt =
      '你是 {{projectName}} 的 Router。\n必须先用 ra_tree 查看会话，再用 ra_propose 提交提议。';
    await evaluate("document.querySelector('[data-prompt-tab=\\\"system\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('#dra-ra-system-prompt')", 4000);
    const systemPromptTab = await evaluate(`(() => {
      const area = document.querySelector('#dra-ra-system-prompt');
      const reset = document.querySelector('[aria-label="恢复默认系统提示词"]');
      return {
        value: area?.value ?? '',
        placeholder: area?.placeholder ?? '',
        isDefault: area?.dataset.promptDefault ?? '',
        resetDisabled: Boolean(reset?.disabled),
        vars: [...document.querySelectorAll('.dra-var-tag')].map((tag) => tag.dataset.var ?? ''),
        help: document.querySelector('.dra-prompt-help')?.textContent ?? '',
        selected: [...document.querySelectorAll('[data-prompt-tab]')].map((tab) => tab.getAttribute('aria-selected')),
        panel: document.querySelector('[data-prompt-panel]')?.dataset.promptPanel ?? '',
      };
    })()`);
    assert.equal(systemPromptTab.value, DEFAULT_RA_SYSTEM_PROMPT, 'RA system prompt tab shows its default');
    assert.match(systemPromptTab.placeholder, /RA 系统提示词/);
    assert.equal(systemPromptTab.isDefault, 'true');
    assert.equal(systemPromptTab.resetDisabled, true);
    assert.deepEqual(systemPromptTab.vars, RA_SYSTEM_PROMPT_VARIABLES.map((item) => item.token));
    assert.equal(systemPromptTab.vars.includes('{{task}}'), false, 'task is not a system-prompt variable');
    assert.match(systemPromptTab.help, /系统提示词/);
    assert.deepEqual(systemPromptTab.selected, ['false', 'true']);
    assert.equal(systemPromptTab.panel, 'system');

    // A variable in the RA system prompt inserts at the caret too.
    await evaluate(`(() => {
      const area = document.querySelector('#dra-ra-system-prompt');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(area, '前后');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(100);
    await evaluate(`(() => {
      const area = document.querySelector('#dra-ra-system-prompt');
      area.focus();
      area.setSelectionRange(1, 1);
      [...document.querySelectorAll('.dra-var-tag')].find((item) => item.dataset.var === '{{projectName}}')?.click();
    })()`);
    await sleep(150);
    const insertedSystemPrompt = await evaluate(`(() => {
      const area = document.querySelector('#dra-ra-system-prompt');
      return { value: area.value, start: area.selectionStart, focused: document.activeElement === area };
    })()`);
    assert.equal(insertedSystemPrompt.value, '前{{projectName}}后');
    assert.equal(insertedSystemPrompt.start, 1 + '{{projectName}}'.length);
    assert.equal(insertedSystemPrompt.focused, true);
    assert.equal(await evaluate("document.querySelector('[aria-label=\\\"恢复默认系统提示词\\\"]')?.disabled"), false);

    await evaluate("document.querySelector('[aria-label=\\\"恢复默认系统提示词\\\"]')?.click()");
    await sleep(120);
    assert.equal(
      await evaluate("document.querySelector('#dra-ra-system-prompt')?.value ?? ''"),
      DEFAULT_RA_SYSTEM_PROMPT,
      'reset restores the RA system prompt default',
    );
    await evaluate(`(() => {
      const area = document.querySelector('#dra-ra-system-prompt');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(area, ${JSON.stringify(customRaSystemPrompt)});
      area.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(120);
    await screenshot('03-settings-prompt-system');

    // Switching prompt tabs preserves both drafts.
    await evaluate("document.querySelector('[data-prompt-tab=\\\"router\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('#dra-router-prompt')", 4000);
    assert.equal(
      await evaluate("document.querySelector('#dra-router-prompt')?.value ?? ''"),
      '优先继续父会话。',
      'the Router prompt draft survives switching prompt tabs',
    );
    await evaluate("document.querySelector('[data-prompt-tab=\\\"system\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('#dra-ra-system-prompt')", 4000);
    assert.equal(
      await evaluate("document.querySelector('#dra-ra-system-prompt')?.value ?? ''"),
      customRaSystemPrompt,
      'the RA system prompt draft survives switching prompt tabs',
    );
    await evaluate("document.querySelector('[data-prompt-tab=\\\"router\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('#dra-router-prompt')", 4000);

    // All sessions lives in settings, grouped by workspace (both fixture projects).
    await evaluate("document.querySelector('[data-settings-tab=\\\"sessions\\\"]')?.click()");
    await waitFor(evaluate, "document.querySelectorAll('.dra-workspace').length >= 2", 8000);
    const settingsSessions = await evaluate(`(() => {
      const modal = document.querySelector('.dra-modal-settings');
      const pane = modal?.querySelector('.dra-settings-pane');
      const foot = modal?.querySelector('.dra-modal-foot');
      const apply = [...(foot?.querySelectorAll('button') ?? [])].find((item) => item.textContent.trim().startsWith('应用'));
      return {
        width: modal?.getBoundingClientRect().width ?? 0,
        height: modal?.getBoundingClientRect().height ?? 0,
        groups: [...(pane?.querySelectorAll('.dra-workspace') ?? [])].map((group) => ({
          name: group.querySelector('.dra-workspace-name')?.textContent ?? '',
          path: group.dataset.workspace ?? '',
          count: group.querySelector('.dra-workspace-count')?.textContent ?? '',
          checks: group.querySelectorAll('.dra-check').length,
          checked: group.querySelectorAll('.dra-check:checked').length,
          titles: [...group.querySelectorAll('.dra-list-title')].map((node) => node.textContent ?? ''),
          reasons: [...group.querySelectorAll('.dra-list-sub')].map((node) => node.textContent ?? ''),
        })),
        checks: pane?.querySelectorAll('.dra-check').length ?? 0,
        checked: pane?.querySelectorAll('.dra-check:checked').length ?? 0,
        applyDisabled: apply?.disabled,
        applyLabel: apply?.textContent.trim() ?? '',
        count: modal?.querySelector('.dra-modal-count')?.textContent ?? '',
        paneOverflow: pane ? getComputedStyle(pane).overflowY : '',
        modalOverflow: modal ? getComputedStyle(modal).overflow : '',
        footOutsidePane: Boolean(pane && foot && !pane.contains(foot)),
        text: pane?.innerText ?? '',
        tabCount: modal?.querySelector('[data-settings-tab="sessions"] .dra-settings-menu-count')?.textContent ?? '',
        hasLegacyHeaderButton: [...document.querySelectorAll('button[aria-label="全部会话"]')].some((button) => !button.closest('.dra-modal-settings')),
        filter: {
          exists: !!document.querySelector('#dra-workspace-filter'),
          label: modal?.querySelector('.dra-workspace-filter-label')?.textContent ?? '',
          value: document.querySelector('#dra-workspace-filter .dra-select-value')?.textContent ?? '',
          width: Math.round(document.querySelector('#dra-workspace-filter')?.getBoundingClientRect().width ?? 0),
        },
      };
    })()`);
    assert.ok(settingsSessions.width >= 740);
    assert.equal(settingsSessions.height, settingsMenu.height, 'the dialog height stays fixed on the all-sessions group');
    assert.equal(settingsSessions.groups.length, 2, 'all fixture workspaces are listed');
    const mainGroup = settingsSessions.groups.find((group) => group.name === 'dsh-ra-ui-test');
    const otherGroup = settingsSessions.groups.find((group) => group.name === 'dsh-ra-ui-other');
    assert.ok(mainGroup && otherGroup, 'both the main and second workspace groups are present');
    assert.equal(mainGroup.checks, 16, 'every main-project session gets a checkbox');
    assert.equal(mainGroup.checked, 13, 'the 13 tracked main fixtures start checked');
    assert.equal(mainGroup.count, '已索引 13 / 16');
    assert.equal(otherGroup.checks, 1, 'the second workspace session is listed too');
    assert.equal(otherGroup.checked, 1);
    assert.deepEqual(otherGroup.titles, ['路由插件设计']);
    assert.equal(otherGroup.count, '已索引 1 / 1');
    assert.equal(settingsSessions.checks, 17);
    assert.equal(settingsSessions.checked, 14);
    assert.equal(settingsSessions.applyDisabled, true, 'apply stays disabled without a change');
    assert.equal(settingsSessions.applyLabel, '应用', 'apply label carries no count');
    assert.match(settingsSessions.count, /14 \/ 17/);
    assert.equal(settingsSessions.tabCount, '14/17', 'the menu badge reflects all workspaces');
    assert.equal(settingsSessions.hasLegacyHeaderButton, false, 'the top-bar all-sessions button is gone');
    assert.equal(settingsSessions.filter.exists, true, 'the session index has a workspace filter dropdown above the list');
    assert.equal(settingsSessions.filter.label, '工作区');
    assert.equal(settingsSessions.filter.value, '全部工作区');
    assert.ok(settingsSessions.filter.width >= 160 && settingsSessions.filter.width <= 172, `the session filter uses the same compact dropdown width, got ${settingsSessions.filter.width}`);
    assert.match(settingsSessions.text, /旧版：导出修复/);
    assert.match(settingsSessions.text, /旧版：CSV 转义/);
    assert.match(settingsSessions.text, /旧版：登录态过期/);
    assert.doesNotMatch(settingsSessions.text, /取消勾选不会删除会话/);
    assert.equal(
      await evaluate("!!document.querySelector('.dra-settings-pane [aria-label=\\\"取消勾选不会删除会话\\\"]')"),
      true,
      'session index explanation lives in an info tooltip',
    );
    assert.equal(settingsSessions.paneOverflow, 'auto', 'the right pane scrolls');
    assert.equal(settingsSessions.modalOverflow, 'hidden', 'the dialog itself does not scroll');
    assert.equal(settingsSessions.footOutsidePane, true, 'the action row sits outside the scrolling pane');
    await screenshot('05-all-sessions');

    // The reworked session index is a flat list: workspaces and rows have no
    // card fills or shadows; dividers and the checkbox carry the hierarchy.
    const sessionIndexStyle = await evaluate(`(() => {
      const modal = document.querySelector('.dra-modal-settings');
      const workspace = modal?.querySelector('.dra-workspace');
      const head = modal?.querySelector('.dra-workspace-head');
      const row = modal?.querySelector('.dra-workspace-rows .dra-list-row');
      const checkedRow = modal?.querySelector('.dra-workspace-rows .dra-check-row[data-checked="true"]');
      const style = (el) => {
        if (!el) return null;
        const computed = getComputedStyle(el);
        return {
          background: computed.backgroundColor,
          shadow: computed.boxShadow,
          border: computed.borderTopWidth,
        };
      };
      const main = [...(modal?.querySelectorAll('.dra-workspace') ?? [])]
        .find((group) => group.querySelector('.dra-workspace-name')?.textContent === 'dsh-ra-ui-test');
      const nested = main?.querySelector('.dra-workspace-rows .dra-list-row');
      return {
        workspace: style(workspace),
        head: style(head),
        row: style(nested ?? row),
        checkedRow: style(checkedRow),
        headTag: head?.tagName ?? '',
        headControls: head?.getAttribute('aria-controls') ?? '',
      };
    })()`);
    assert.ok(sessionIndexStyle.workspace, 'workspace group missing');
    assert.equal(sessionIndexStyle.workspace.shadow, 'none', 'workspace groups are not raised cards');
    assert.equal(sessionIndexStyle.workspace.border, '0px', 'workspace groups drop the card border');
    assert.equal(sessionIndexStyle.workspace.background, 'rgba(0, 0, 0, 0)', 'workspace groups have no colour block');
    assert.equal(sessionIndexStyle.head.background, 'rgba(0, 0, 0, 0)', 'workspace headers have no fill');
    assert.equal(sessionIndexStyle.row.background, 'rgba(0, 0, 0, 0)', 'session rows have no colour block');
    assert.equal(sessionIndexStyle.row.shadow, 'none', 'session rows carry no shadow');
    assert.equal(sessionIndexStyle.checkedRow.background, 'rgba(0, 0, 0, 0)', 'checked rows are marked by the checkbox');
    assert.equal(sessionIndexStyle.headTag, 'BUTTON', 'workspace headers are buttons');
    assert.ok(sessionIndexStyle.headControls.length > 0, 'workspace headers reference their rows');

    // Each workspace folds from its header without touching the others.
    await evaluate(`(() => {
      const group = [...document.querySelectorAll('.dra-workspace')]
        .find((item) => item.querySelector('.dra-workspace-name')?.textContent === 'dsh-ra-ui-other');
      group?.querySelector('.dra-workspace-head')?.click();
      group?.scrollIntoView({ block: 'nearest' });
    })()`);
    await sleep(150);
    const folded = await evaluate(`(() => {
      const group = [...document.querySelectorAll('.dra-workspace')]
        .find((item) => item.querySelector('.dra-workspace-name')?.textContent === 'dsh-ra-ui-other');
      const head = group?.querySelector('.dra-workspace-head');
      const rows = group?.querySelector('.dra-workspace-rows');
      const other = [...document.querySelectorAll('.dra-workspace')]
        .find((item) => item.querySelector('.dra-workspace-name')?.textContent === 'dsh-ra-ui-test');
      return {
        expanded: head?.getAttribute('aria-expanded'),
        hidden: rows?.hasAttribute('hidden'),
        display: rows ? getComputedStyle(rows).display : '',
        controls: head?.getAttribute('aria-controls') ?? '',
        rowsId: rows?.id ?? '',
        otherExpanded: other?.querySelector('.dra-workspace-head')?.getAttribute('aria-expanded'),
        otherDisplay: other ? getComputedStyle(other.querySelector('.dra-workspace-rows')).display : '',
        chevron: group ? getComputedStyle(group.querySelector('.dra-workspace-chevron')).transform : '',
      };
    })()`);
    assert.equal(folded.expanded, 'false', 'the folded workspace reports aria-expanded=false');
    assert.equal(folded.hidden, true, 'folding hides the workspace rows');
    assert.equal(folded.display, 'none');
    assert.equal(folded.controls, folded.rowsId, 'aria-controls points at the rows container');
    assert.equal(folded.otherExpanded, 'true', 'folding one workspace leaves the other open');
    assert.notEqual(folded.otherDisplay, 'none');
    assert.notEqual(folded.chevron, 'none', 'the chevron rotates to show the folded state');
    await screenshot('05-all-sessions-folded');
    assert.equal(
      await evaluate(`(() => {
        const group = [...document.querySelectorAll('.dra-workspace')]
          .find((item) => item.querySelector('.dra-workspace-name')?.textContent === 'dsh-ra-ui-other');
        const check = group?.querySelector('.dra-check');
        return Boolean(check) && check.getBoundingClientRect().height === 0;
      })()`),
      true,
      'the folded workspace contributes no layout height',
    );
    await evaluate(`(() => {
      const group = [...document.querySelectorAll('.dra-workspace')]
        .find((item) => item.querySelector('.dra-workspace-name')?.textContent === 'dsh-ra-ui-other');
      group?.querySelector('.dra-workspace-head')?.click();
    })()`);
    await sleep(150);
    assert.equal(
      await evaluate(`(() => {
        const group = [...document.querySelectorAll('.dra-workspace')]
          .find((item) => item.querySelector('.dra-workspace-name')?.textContent === 'dsh-ra-ui-other');
        return group?.querySelector('.dra-workspace-head')?.getAttribute('aria-expanded') ?? '';
      })()`),
      'true',
      'expanding the workspace restores its rows',
    );
    assert.equal(await evaluate("document.querySelectorAll('.dra-workspace .dra-check').length"), 17, 'expanding restores every workspace session');

    // The dropdown above the workspace list filters by workspace; choosing one
    // shows all of its Sessions, not a single Session.
    await evaluate("document.querySelector('#dra-workspace-filter')?.click()");
    await waitFor(evaluate, "!!document.querySelector('.dra-select-pop')", 3000);
    const workspaceFilterOptions = await evaluate(`(() => [...document.querySelectorAll('.dra-select-pop [role="option"]')].map((option) => ({
      value: option.dataset.value ?? '',
      label: option.textContent.trim(),
    })))()`);
    assert.equal(workspaceFilterOptions.length, 3, 'the filter offers both workspaces plus all workspaces');
    assert.ok(workspaceFilterOptions.some((option) => option.value === '' && option.label.startsWith('全部工作区')), 'the filter can return to all workspaces');
    assert.deepEqual(
      workspaceFilterOptions.filter((option) => option.value !== '').map((option) => option.label.replace(/✓$/, '')).sort(),
      ['dsh-ra-ui-other', 'dsh-ra-ui-test'],
      'the filter options are workspaces, not individual Sessions',
    );
    const workspaceTarget = workspaceFilterOptions.find((option) => option.value && option.label === 'dsh-ra-ui-test');
    assert.ok(workspaceTarget, 'the main workspace is offered by the filter');
    await evaluate(`(() => {
      const option = [...document.querySelectorAll('.dra-select-pop [role="option"]')].find((item) => item.dataset.value === ${JSON.stringify(workspaceTarget.value)});
      option?.click();
    })()`);
    await waitFor(evaluate, "document.querySelectorAll('.dra-workspace').length === 1 && document.querySelectorAll('.dra-workspace .dra-check').length === 16", 3000);
    const filteredWorkspace = await evaluate(`(() => {
      const modal = document.querySelector('.dra-modal-settings');
      return {
        groups: document.querySelectorAll('.dra-workspace').length,
        rows: document.querySelectorAll('.dra-workspace .dra-check-row').length,
        checked: document.querySelectorAll('.dra-workspace .dra-check:checked').length,
        workspace: document.querySelector('.dra-workspace-name')?.textContent ?? '',
        filterLabel: document.querySelector('#dra-workspace-filter .dra-select-value')?.textContent ?? '',
        filterCount: modal?.querySelector('.dra-workspace-filter-count')?.textContent ?? '',
        footCount: modal?.querySelector('.dra-modal-count')?.textContent ?? '',
        tabCount: modal?.querySelector('[data-settings-tab="sessions"] .dra-settings-menu-count')?.textContent ?? '',
        firstChecked: !!document.querySelector('.dra-workspace .dra-check')?.checked,
      };
    })()`);
    assert.equal(filteredWorkspace.groups, 1);
    assert.equal(filteredWorkspace.rows, 16, 'choosing a workspace keeps every Session in that workspace');
    assert.equal(filteredWorkspace.checked, 13);
    assert.equal(filteredWorkspace.workspace, 'dsh-ra-ui-test');
    assert.equal(filteredWorkspace.filterLabel, 'dsh-ra-ui-test');
    assert.match(filteredWorkspace.filterCount, /显示 16 \/ 17/);
    assert.match(filteredWorkspace.footCount, /13 \/ 16/);
    assert.equal(filteredWorkspace.tabCount, '14/17', 'the category badge still summarizes all workspaces');
    await screenshot('05-all-sessions-filter');

    // Toggling under the filter stays inside the visible workspace; reverting
    // leaves no pending change and clearing brings every workspace back.
    await evaluate("document.querySelector('.dra-workspace .dra-check')?.click()");
    await sleep(140);
    const filteredToggle = await evaluate(`(() => ({
      rows: document.querySelectorAll('.dra-workspace .dra-check-row').length,
      checked: document.querySelectorAll('.dra-workspace .dra-check:checked').length,
      footCount: document.querySelector('.dra-modal-settings .dra-modal-count')?.textContent ?? '',
      applyDisabled: [...document.querySelectorAll('.dra-modal-foot button')].find((item) => item.textContent.trim().startsWith('应用'))?.disabled,
    }))()`);
    assert.equal(filteredToggle.rows, 16, 'toggling a checkbox does not narrow the workspace list');
    assert.equal(
      filteredToggle.checked,
      filteredWorkspace.checked + (filteredWorkspace.firstChecked ? -1 : 1),
      'the filtered checkbox toggles one visible Session',
    );
    assert.equal(filteredToggle.applyDisabled, false);
    assert.match(filteredToggle.footCount, / \/ 16$/);
    await evaluate("document.querySelector('.dra-workspace .dra-check')?.click()");
    await waitFor(evaluate, "[...document.querySelectorAll('.dra-modal-foot button')].find((item) => item.textContent.trim().startsWith('应用'))?.disabled === true", 2000);
    await evaluate("document.querySelector('#dra-workspace-filter')?.click()");
    await waitFor(evaluate, "!!document.querySelector('.dra-select-pop')", 3000);
    await evaluate(`(() => {
      const option = [...document.querySelectorAll('.dra-select-pop [role="option"]')].find((item) => item.textContent.trim().startsWith('全部工作区'));
      option?.click();
    })()`);
    await waitFor(evaluate, "document.querySelectorAll('.dra-workspace').length === 2 && document.querySelectorAll('.dra-workspace .dra-check').length === 17", 3000);
    const unfilteredSessions = await evaluate(`(() => ({
      label: document.querySelector('#dra-workspace-filter .dra-select-value')?.textContent ?? '',
      count: document.querySelector('.dra-modal-settings .dra-modal-count')?.textContent ?? '',
      filterCount: document.querySelector('.dra-workspace-filter-count')?.textContent ?? '',
    }))()`);
    assert.equal(unfilteredSessions.label, '全部工作区');
    assert.match(unfilteredSessions.count, /14 \/ 17/);
    assert.equal(unfilteredSessions.filterCount, '', 'the filtered count badge disappears without a filter');
    // Return to Display and verify the themed layout menu still escapes the dialog.
    await evaluate("document.querySelector('[data-settings-tab=\\\"display\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('#dra-layout')", 4000);
    await evaluate("document.querySelector('#dra-layout')?.click()");
    await waitFor(evaluate, "!!document.querySelector('.dra-select-pop')", 4000);
    await sleep(220);
    const layoutMenu = await evaluate(`(() => {
      const trigger = document.querySelector('#dra-layout');
      const options = [...document.querySelectorAll('.dra-select-pop [role="option"]')];
      return {
        count: options.length,
        optionFont: options[0] ? getComputedStyle(options[0]).fontSize : null,
        triggerFont: getComputedStyle(trigger).fontSize,
        escapedDialog: !options[0]?.closest('.dra-modal'),
      };
    })()`);
    console.log('layout menu', JSON.stringify(layoutMenu));
    assert.equal(layoutMenu.count, 2, 'layout menu should list both orientations');
    assert.equal(layoutMenu.optionFont, layoutMenu.triggerFont, 'layout menu font must match the trigger');
    assert.equal(layoutMenu.escapedDialog, true, 'dropdown must escape the dialog scroll container');
    await screenshot('03-settings-menu');
    await evaluate(`(() => {
      const option = [...document.querySelectorAll('.dra-select-pop [role="option"]')].find((item) => item.dataset.value === 'horizontal');
      option?.click();
    })()`);
    await waitFor(evaluate, "!document.querySelector('.dra-select-pop')", 3000);
    await evaluate(`(() => { const button = [...document.querySelectorAll('.dra-modal button')].find((item) => item.textContent.trim() === '保存'); button.click(); })()`);
    await waitFor(evaluate, "!document.querySelector('.dra-modal')", 5000);
    const savedSettings = await fetchJson(
      `${server.base}/api/router/state?project=${encodeURIComponent(PROJECT)}`,
      server.cookie,
    );
    if (!settingsModels.raDisabled && settingsModels.effort.ra) {
      assert.equal(savedSettings.settings.raModel?.reasoningEffort, 'low', 'the chosen Router model effort is persisted');
    }
    assert.equal(savedSettings.settings.indexModel, null, 'untouched model defaults stay unset');
    assert.equal(savedSettings.settings.defaultSessionModel, null, 'untouched model defaults stay unset');
    assert.equal(savedSettings.settings.routerPrompt, '优先继续父会话。', 'custom Router prompt is persisted');
    assert.equal(
      savedSettings.settings.raSystemPrompt,
      customRaSystemPrompt,
      'custom RA system prompt is persisted',
    );
    // The Router Agent system prompt section picks the saved prompt and fills
    // its variables the next time DSH assembles the session prompt.
    const promptProbe = await postJson(`${server.base}/api/router/api`, server.cookie, {
      op: 'createTestSession',
      cwd: PROJECT,
      agentPreset: 'router',
    });
    const promptDebug = await postJson(`${server.base}/api/router/api`, server.cookie, {
      op: 'debugAgent',
      sessionId: promptProbe.sessionId,
    });
    assert.match(promptDebug.systemPrompt ?? '', /你是 dsh-ra-ui-test 的 Router/);
    assert.match(promptDebug.systemPrompt ?? '', /ra_propose/);
    assert.doesNotMatch(
      promptDebug.systemPrompt ?? '',
      /\{\{projectName\}\}/,
      'system prompt variables are filled',
    );
    assert.doesNotMatch(
      promptDebug.systemPrompt ?? '',
      /你是本项目的 Router Agent/,
      'custom RA system prompt replaces the built-in default',
    );
    await sleep(3400);
    const horizontal = await evaluate(`(() => {
      const find = (title) => [...document.querySelectorAll('.dra-node')].find((node) => node.querySelector('.dra-node-title')?.textContent === title);
      const parent = find('登录页表单校验').getBoundingClientRect();
      const child = find('登录页：验证码刷新').getBoundingClientRect();
      return { parent: parent.toJSON(), child: child.toJSON() };
    })()`);
    assert.ok(horizontal.child.left > horizontal.parent.right, 'horizontal fork must grow right');
    await screenshot('04-horizontal');
    // Show-turns draws every Session's completed turns directly on the canvas
    // as a straight chronological chain; no Session has to be selected first.
    assert.equal(await evaluate("document.querySelectorAll('.dra-turn, .dra-timeline-panel, .dra-timeline').length"), 0, 'turns are hidden by default');
    const treeBeforeTurns = await evaluate(`(() => ({
      nodes: document.querySelectorAll('.dra-node').length,
      edges: document.querySelectorAll('.dra-edge').length,
      transform: document.querySelector('.dra-world')?.style.transform ?? '',
    }))()`);
    await evaluate("document.querySelector('button[aria-label=\\\"设置\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('.dra-modal-settings')", 4000);
    await evaluate("document.querySelector('#dra-show-turns')?.click()");
    await sleep(120);
    await evaluate(`(() => { const button = [...document.querySelectorAll('.dra-modal button')].find((item) => item.textContent.trim() === '保存'); button.click(); })()`);
    await waitFor(evaluate, "!document.querySelector('.dra-modal')", 5000);
    await sleep(600);
    const stateAfterTurns = await fetchJson(`${server.base}/api/router/state?project=${encodeURIComponent(PROJECT)}`, server.cookie);
    const expectedTurns = stateAfterTurns.tree.sessions.reduce((sum, row) => sum + (row.boundaries?.length ?? 0), 0);
    assert.ok(expectedTurns >= 20, `fixture carries enough turns for the chain layout, got ${expectedTurns}`);
    await waitFor(evaluate, `document.querySelectorAll('.dra-turn').length === ${expectedTurns}`, 5000);
    const treeAfterTurns = await evaluate(`(() => ({
      sessionNodes: document.querySelectorAll('.dra-node').length,
      edges: document.querySelectorAll('.dra-edge').length,
      turnNodes: document.querySelectorAll('.dra-turn').length,
      turnEdges: document.querySelectorAll('.dra-edge[data-kind="turn"]').length,
      timelinePanels: document.querySelectorAll('.dra-timeline-panel, .dra-timeline').length,
      selected: document.querySelectorAll('.dra-node[data-selected="true"]').length,
      detail: !!document.querySelector('.dra-detail'),
      turnDimFlags: [...document.querySelectorAll('.dra-turn')].map((node) => node.dataset.dim),
    }))()`);
    assert.equal(treeAfterTurns.sessionNodes, treeBeforeTurns.nodes, 'turning on turns adds no extra Session cards');
    assert.equal(treeAfterTurns.turnNodes, expectedTurns, 'every completed turn of every Session is drawn immediately');
    assert.equal(treeAfterTurns.turnEdges, expectedTurns, 'one incoming straight link per turn');
    assert.equal(treeAfterTurns.edges, treeBeforeTurns.edges + expectedTurns, 'turn chains add start and continuation links');
    assert.equal(treeAfterTurns.timelinePanels, 0, 'the old selected-only timeline panel is gone');
    assert.equal(treeAfterTurns.selected, 0, 'turns render with no selected Session');
    assert.equal(treeAfterTurns.detail, false);
    assert.ok(treeAfterTurns.turnDimFlags.every((flag) => flag === 'false'), 'every turn renders bright before any search');

    const chains = await evaluate(`(() => {
      const byTitle = (title) => [...document.querySelectorAll('.dra-node')].find((node) => node.querySelector('.dra-node-title')?.textContent === title);
      const sessionEl = byTitle('登录页：验证码刷新');
      const rootEl = byTitle('登录页表单校验');
      const childId = sessionEl?.dataset.sessionId ?? '';
      const rootId = rootEl?.dataset.sessionId ?? '';
      const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
      const turnsFor = (id) => [...document.querySelectorAll('.dra-turn')]
        .filter((node) => node.dataset.sessionId === id)
        .sort((left, right) => Number(left.dataset.turn) - Number(right.dataset.turn));
      const describe = (node) => ({ turn: Number(node.dataset.turn), text: node.innerText, aria: node.getAttribute('aria-label') ?? '', role: node.getAttribute('role') ?? '', pressed: node.getAttribute('aria-pressed') ?? '', rect: rect(node) });
      return {
        sessionId: childId,
        turns: turnsFor(childId).map(describe),
        sessionRect: rect(sessionEl),
        rootTurns: turnsFor(rootId).map(describe),
        rootRect: rect(rootEl),
        allTurnEdges: [...document.querySelectorAll('.dra-edge[data-kind="turn"]')].map((edge) => ({ straight: edge.dataset.straight ?? '', d: edge.getAttribute('d') ?? '', kind: edge.dataset.kind ?? '' })),
        sessionEdges: [...document.querySelectorAll('.dra-edge[data-kind="session"]')].length,
      };
    })()`);
    assert.ok(chains.sessionId.length > 0, 'the selected fixture Session exists');
    assert.deepEqual(chains.turns.map((turn) => turn.turn), [1, 2, 3], 'turns run in chronological order');
    assert.deepEqual(chains.rootTurns.map((turn) => turn.turn), [1, 2], 'the root Session has its own turn chain too');
    assert.equal(chains.turns[0].role, 'button');
    assert.equal(chains.turns[0].pressed, 'false');
    assert.match(chains.turns[0].text, /T1/, 'each turn shows its Tn badge');
    assert.ok(chains.turns.every((turn) => turn.aria.length > 0 && turn.text.length > 0), 'each turn exposes its label/time text and aria label');
    const childStateRow = stateAfterTurns.tree.sessions.find((row) => row.title === '登录页：验证码刷新');
    for (const [index, boundary] of childStateRow.boundaries.entries()) {
      assert.ok(chains.turns[index].text.includes(boundary.label), `turn ${index + 1} shows its prompt label`);
      assert.ok(chains.turns[index].aria.includes(boundary.label));
      if (boundary.timeLabel) assert.ok(chains.turns[index].text.includes(boundary.timeLabel), `turn ${index + 1} shows its time`);
    }
    const [firstTurn, secondTurn, thirdTurn] = chains.turns.map((turn) => turn.rect);
    assert.ok(firstTurn.left < secondTurn.left && secondTurn.left < thirdTurn.left, 'turns run left to right in chronological order');
    assert.ok(firstTurn.right <= secondTurn.left + 1 && secondTurn.right <= thirdTurn.left + 1, 'turns form one straight row, not a wrapped grid');
    assert.ok(thirdTurn.right <= chains.sessionRect.left + 1, 'the current Session sits after its latest turn on the right frontier');
    assert.ok(Math.abs((firstTurn.top + firstTurn.height / 2) - (chains.sessionRect.top + chains.sessionRect.height / 2)) < 2, 'turn boxes share the Session center line');
    assert.ok(Math.abs(secondTurn.top - firstTurn.top) < 1 && Math.abs(thirdTurn.top - firstTurn.top) < 1);
    assert.equal(chains.allTurnEdges.length, expectedTurns, 'the DOM has one straight link per completed turn');
    assert.ok(chains.allTurnEdges.every((edge) => edge.kind === 'turn' && edge.straight === 'true'), 'all turn links are marked straight');
    assert.ok(chains.allTurnEdges.every((edge) => edge.d.includes('L') && !edge.d.includes('C')), 'turn links use straight segments, not tree curves');
    assert.equal(chains.sessionEdges, treeBeforeTurns.edges, 'the original Session tree edges remain');

    // Timeline alignment: every lane follows lastActiveAt ascending, every
    // Session card ends on the shared right frontier, and every newest turn
    // ends immediately before it on that same frontier.
    const timelineRows = await evaluate(`(() => [...document.querySelectorAll('.dra-node')].map((el) => {
      const r = el.getBoundingClientRect();
      const id = el.dataset.sessionId;
      const turns = [...document.querySelectorAll('.dra-turn')]
        .filter((turn) => turn.dataset.sessionId === id)
        .sort((left, right) => Number(left.dataset.turn) - Number(right.dataset.turn))
        .map((turn) => turn.getBoundingClientRect());
      return {
        id,
        title: el.querySelector('.dra-node-title')?.textContent ?? '',
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        turnCount: turns.length,
        firstLeft: turns.length ? turns[0].left : null,
        latestRight: turns.length ? turns[turns.length - 1].right : null,
      };
    }))()`);
    const expectedLaneOrder = [...stateAfterTurns.tree.sessions]
      .sort((left, right) => Number(left.lastActiveAt) - Number(right.lastActiveAt) || String(left.sessionId).localeCompare(String(right.sessionId)))
      .map((row) => row.sessionId);
    const domLaneOrder = [...timelineRows].sort((left, right) => left.top - right.top).map((row) => row.id);
    assert.deepEqual(domLaneOrder, expectedLaneOrder, 'lanes run from oldest at the top to newest at the bottom');
    const sessionRights = timelineRows.map((row) => row.right);
    assert.ok(Math.max(...sessionRights) - Math.min(...sessionRights) < 1.5, 'all Session cards share the right frontier');
    const latestTurnRights = timelineRows.filter((row) => row.turnCount > 0).map((row) => row.latestRight);
    assert.ok(latestTurnRights.length >= 10, 'fixture exposes multiple turn chains for alignment');
    assert.ok(Math.max(...latestTurnRights) - Math.min(...latestTurnRights) < 1.5, 'all latest turn nodes align on the shared frontier');
    for (const row of timelineRows) {
      if (!row.turnCount) continue;
      assert.ok(row.latestRight <= row.left, 'turns stay left of their Session');
      assert.ok(row.firstLeft < row.latestRight, 'newer turns are positioned farther right');
    }

    // Clicking a turn only highlights it; it does not select or open its Session.
    await evaluate(`(() => {
      const node = [...document.querySelectorAll('.dra-turn')].find((item) => item.dataset.sessionId === ${JSON.stringify(chains.sessionId)} && item.dataset.turn === '1');
      node?.click();
    })()`);
    await sleep(3200);
    const activeAfterPoll = await evaluate(`(() => ({
      active: document.querySelectorAll('.dra-turn[data-active="true"]').length,
      activeTurn: document.querySelector('.dra-turn[data-active="true"]')?.dataset.turn ?? '',
      activeAria: document.querySelector('.dra-turn[data-active="true"]')?.getAttribute('aria-pressed') ?? '',
      turnNodes: document.querySelectorAll('.dra-turn').length,
      selected: document.querySelectorAll('.dra-node[data-selected="true"]').length,
      detail: !!document.querySelector('.dra-detail'),
    }))()`);
    assert.equal(activeAfterPoll.active, 1, 'turn highlight survives a state poll');
    assert.equal(activeAfterPoll.activeTurn, '1');
    assert.equal(activeAfterPoll.activeAria, 'true');
    assert.equal(activeAfterPoll.turnNodes, expectedTurns, 'turn chains survive a state poll');
    assert.equal(activeAfterPoll.selected, 0, 'clicking a turn does not select the owning Session');
    assert.equal(activeAfterPoll.detail, false, 'clicking a turn does not open the Detail by itself');

    // Escape clears the highlight; Escape on a focused inactive turn must not activate it.
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await sleep(160);
    assert.equal(await evaluate("document.querySelectorAll('.dra-turn[data-active=\"true\"]').length"), 0, 'Escape clears the turn highlight');
    const escapeInactive = await evaluate(`(() => {
      const item = document.querySelector('.dra-turn[data-active="false"]');
      item?.focus();
      item?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return document.querySelectorAll('.dra-turn[data-active="true"]').length;
    })()`);
    assert.equal(escapeInactive, 0, 'Escape on an inactive turn must not activate it');

    // With its owning Session selected, clicking T2 highlights it and keeps the
    // existing selection and Detail open.
    await evaluate(`(() => {
      const node = [...document.querySelectorAll('.dra-node')].find((item) => item.querySelector('.dra-node-title')?.textContent === '登录页：验证码刷新');
      node?.click();
    })()`);
    await waitFor(evaluate, "!!document.querySelector('.dra-detail')", 4000);
    await sleep(200);
    await evaluate(`(() => {
      const node = [...document.querySelectorAll('.dra-turn')].find((item) => item.dataset.sessionId === ${JSON.stringify(chains.sessionId)} && item.dataset.turn === '2');
      node?.click();
    })()`);
    await sleep(180);
    const selectedTurn = await evaluate(`(() => ({
      active: document.querySelectorAll('.dra-turn[data-active="true"]').length,
      activeTurn: document.querySelector('.dra-turn[data-active="true"]')?.dataset.turn ?? '',
      selected: document.querySelectorAll('.dra-node[data-selected="true"]').length,
      selectedTitle: document.querySelector('.dra-node[data-selected="true"] .dra-node-title')?.textContent ?? '',
      detailTitle: document.querySelector('.dra-detail-title')?.textContent ?? '',
    }))()`);
    assert.equal(selectedTurn.active, 1);
    assert.equal(selectedTurn.activeTurn, '2');
    assert.equal(selectedTurn.selected, 1);
    assert.equal(selectedTurn.selectedTitle, '登录页：验证码刷新', 'clicking a turn keeps the existing selection');
    assert.equal(selectedTurn.detailTitle, '登录页：验证码刷新', 'clicking a turn keeps the Detail open');
    await screenshot('16-turns');
    // Collapse controls: one global toggle in the zoom bar and one per Session.
    const collapseControls = await evaluate(`(() => {
      const global = document.querySelector('[data-collapse-turns]');
      const nodes = [...document.querySelectorAll('.dra-node')];
      return {
        globalExists: !!global,
        globalLabel: global?.getAttribute('aria-label') ?? '',
        toggles: nodes.filter((node) => node.querySelector('[data-node-turn-toggle]')).length,
        sessions: Object.fromEntries(nodes.map((node) => [node.dataset.sessionId, node.getBoundingClientRect().toJSON()])),
      };
    })()`);
    assert.equal(collapseControls.globalExists, true, 'zoom bar exposes collapse-all while turns are shown');
    assert.equal(collapseControls.globalLabel, '收起全部轮次');
    assert.ok(collapseControls.toggles >= 10, 'each Session with turns has a local collapse button');

    await evaluate("document.querySelector('[data-collapse-turns]')?.click()");
    await waitFor(evaluate, "document.querySelectorAll('.dra-turn').length === 0", 3000);
    await sleep(120);
    const allCollapsed = await evaluate(`(() => ({
      globalLabel: document.querySelector('[data-collapse-turns]')?.getAttribute('aria-label') ?? '',
      globalState: document.querySelector('[data-collapse-turns]')?.dataset.collapseTurns ?? '',
      turnEdges: document.querySelectorAll('.dra-edge[data-kind="turn"]').length,
      sessionEdges: document.querySelectorAll('.dra-edge[data-kind="session"]').length,
      sessions: Object.fromEntries([...document.querySelectorAll('.dra-node')].map((node) => [node.dataset.sessionId, node.getBoundingClientRect().toJSON()])),
      toggles: [...document.querySelectorAll('[data-node-turn-toggle]')].map((button) => button.getAttribute('aria-label')),
    }))()`);
    assert.equal(allCollapsed.globalLabel, '展开全部轮次');
    assert.equal(allCollapsed.globalState, 'true');
    assert.equal(allCollapsed.turnEdges, 0, 'collapsed chains remove turn links');
    assert.equal(allCollapsed.sessionEdges, treeBeforeTurns.edges, 'fork edges stay visible while collapsed');
    for (const [id, rect] of Object.entries(collapseControls.sessions)) {
      const next = allCollapsed.sessions[id];
      assert.ok(next && Math.abs(next.left - rect.left) < 1 && Math.abs(next.top - rect.top) < 1, `collapse keeps Session ${id} fixed`);
    }
    assert.ok(allCollapsed.toggles.every((label) => label === '展开轮次'));
    await screenshot('17-turns-collapsed');

    // Expanding one Session reveals only its chain; the global button then
    // collapses all and expands all again without moving any Session card.
    await evaluate(`(() => {
      const node = [...document.querySelectorAll('.dra-node')].find((item) => item.querySelector('.dra-node-title')?.textContent === '登录页：验证码刷新');
      node?.querySelector('[data-node-turn-toggle]')?.click();
    })()`);
    await waitFor(evaluate, "document.querySelectorAll('.dra-turn').length === 3", 3000);
    assert.equal(await evaluate("document.querySelector('[data-collapse-turns]')?.getAttribute('aria-label')"), '收起全部轮次');
    await evaluate("document.querySelector('[data-collapse-turns]')?.click()");
    await waitFor(evaluate, "document.querySelectorAll('.dra-turn').length === 0", 3000);
    await evaluate("document.querySelector('[data-collapse-turns]')?.click()");
    await waitFor(evaluate, `document.querySelectorAll('.dra-turn').length === ${expectedTurns}`, 3000);
    assert.equal(await evaluate("document.querySelector('[data-collapse-turns]')?.getAttribute('aria-label')"), '收起全部轮次');
    assert.equal(await evaluate("document.querySelectorAll('.dra-node[data-selected=\"true\"]').length"), 1, 'expanding turns keeps the Session selected');
    assert.equal(await evaluate("document.querySelector('.dra-turn[data-active=\"true\"]')?.dataset.turn ?? ''"), '2', 'expanding restores the active turn highlight');
    const afterExpand = await evaluate("Object.fromEntries([...document.querySelectorAll('.dra-node')].map((node) => [node.dataset.sessionId, node.getBoundingClientRect().toJSON()]))");
    for (const [id, rect] of Object.entries(collapseControls.sessions)) {
      const next = afterExpand[id];
      assert.ok(next && Math.abs(next.left - rect.left) < 1 && Math.abs(next.top - rect.top) < 1, `expanding keeps Session ${id} fixed`);
    }

    // Turn search keeps the owning Session and all of its turns bright; Enter
    // selects the owner and highlights the matched turn.
    await evaluate(`(() => {
      const input = document.querySelector('.dra-search input');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, '再补一个刷新后的校验用例');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(300);
    const turnSearch = await evaluate(`(() => {
      const owner = document.querySelector('.dra-node[data-selected="true"]')?.dataset.sessionId ?? '';
      const allTurns = [...document.querySelectorAll('.dra-turn')];
      return {
        bright: [...document.querySelectorAll('.dra-node')].filter((node) => node.dataset.dim !== 'true').map((node) => node.querySelector('.dra-node-title')?.textContent ?? ''),
        dimmedSessions: document.querySelectorAll('.dra-node[data-dim="true"]').length,
        brightTurns: allTurns.filter((node) => node.dataset.dim !== 'true').length,
        ownerTurns: allTurns.filter((node) => node.dataset.sessionId === owner).length,
        dimmedTurns: allTurns.filter((node) => node.dataset.dim === 'true').length,
      };
    })()`);
    assert.deepEqual(turnSearch.bright, ['登录页：验证码刷新'], 'a turn-label search keeps only the owning Session bright');
    assert.ok(turnSearch.dimmedSessions > 0, 'a turn-label search dims non-matching Sessions');
    assert.equal(turnSearch.brightTurns, turnSearch.ownerTurns, 'all turns of the matched Session stay bright');
    assert.ok(turnSearch.ownerTurns >= 3);
    assert.ok(turnSearch.dimmedTurns > 0, 'turn chains of non-matching Sessions dim');
    await evaluate(`(() => {
      const input = document.querySelector('.dra-search input');
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    })()`);
    await waitFor(evaluate, "document.querySelector('.dra-turn[data-active=\"true\"]')?.dataset.turn === '2'", 4000);
    assert.match(await evaluate("document.querySelector('.dra-detail-title')?.textContent ?? ''"), /验证码刷新/, 'Enter selects the Session owning the matched turn');
    assert.equal(await evaluate("document.querySelectorAll('.dra-turn').length"), expectedTurns, 'searching does not remove any turn chain');
    await evaluate(`(() => {
      const input = document.querySelector('.dra-search input');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(220);

    // A blank-canvas click clears the selection and detail but the turn chains
    // stay on the canvas; a pan drag starting on blank canvas keeps selection.
    const blank = await blankPoint();
    assert.ok(blank, 'a blank canvas point was found');
    const clickPoint = async (point) => {
      await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 });
      await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1 });
    };
    await clickPoint(blank);
    await waitFor(evaluate, "!document.querySelector('.dra-detail') && document.querySelectorAll('.dra-node[data-selected=\"true\"]').length === 0", 4000);
    assert.equal(await evaluate("document.querySelectorAll('.dra-turn').length"), expectedTurns, 'deselecting keeps the always-on turn chains');
    assert.equal(await evaluate("document.querySelectorAll('.dra-turn[data-active=\"true\"]').length"), 0, 'deselecting clears the turn highlight');
    assert.equal(await evaluate("document.querySelectorAll('.dra-edge').length"), treeBeforeTurns.edges + expectedTurns, 'deselecting leaves every turn link in place');
    assert.equal(await evaluate("document.querySelector('.dra-node[data-selected=\"true\"]')?.dataset.sessionId ?? ''"), '', 'blank click clears the node selection');

    await evaluate(`(() => {
      const node = [...document.querySelectorAll('.dra-node')].find((item) => item.querySelector('.dra-node-title')?.textContent === '登录页表单校验');
      node?.click();
    })()`);
    await waitFor(evaluate, "!!document.querySelector('.dra-detail')", 4000);
    await sleep(200);
    assert.equal(await evaluate("document.querySelectorAll('.dra-turn').length"), expectedTurns, 'selecting another Session keeps every turn chain visible');
    const dragBlank = await blankPoint();
    assert.ok(dragBlank, 'a blank canvas point was found for dragging');
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragBlank.x, y: dragBlank.y, button: 'left', buttons: 1, clickCount: 1 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragBlank.x + 42, y: dragBlank.y + 24, button: 'left', buttons: 1 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragBlank.x + 42, y: dragBlank.y + 24, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(260);
    assert.equal(await evaluate("document.querySelectorAll('.dra-node[data-selected=\"true\"]').length"), 1, 'blank-canvas panning keeps the selection');
    assert.equal(await evaluate("!!document.querySelector('.dra-detail')"), true, 'blank-canvas panning keeps the detail open');
    assert.equal(await evaluate("document.querySelectorAll('.dra-turn').length"), expectedTurns, 'blank-canvas panning keeps the turn chains');

    // Turning turns off removes all always-on turn nodes and links while the
    // Session stays selected and its Detail remains open.
    await evaluate("document.querySelector('button[aria-label=\\\"设置\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('.dra-modal-settings')", 4000);
    await evaluate("document.querySelector('#dra-show-turns')?.click()");
    await sleep(120);
    await evaluate(`(() => { const button = [...document.querySelectorAll('.dra-modal button')].find((item) => item.textContent.trim() === '保存'); button.click(); })()`);
    await waitFor(evaluate, "!document.querySelector('.dra-modal')", 5000);
    await waitFor(evaluate, "document.querySelectorAll('.dra-turn').length === 0", 4000);
    await sleep(260);
    assert.equal(await evaluate("document.querySelectorAll('.dra-turn').length"), 0, 'disabling turns removes all canvas turn nodes');
    assert.equal(await evaluate("document.querySelectorAll('.dra-edge[data-kind=\"turn\"]').length"), 0, 'disabling turns removes every turn link');
    assert.equal(await evaluate("document.querySelectorAll('.dra-edge').length"), treeBeforeTurns.edges, 'the remaining tree edges match the pre-turns canvas');
    assert.equal(await evaluate("document.querySelectorAll('.dra-node[data-selected=\"true\"]').length"), 1, 'disabling turns keeps the Session selected');
    assert.equal(await evaluate("!!document.querySelector('.dra-detail')"), true, 'disabling turns keeps the Detail open');
    await evaluate("document.querySelector('.dra-detail button[aria-label=\\\"关闭详情\\\"]')?.click()");
    await sleep(200);    // Settings → 会话索引 lists sessions in every workspace and applies tracking changes across them.
    await openSettingsSessions();
    const workspaceDialog = await evaluate(`(() => {
      const modal = document.querySelector('.dra-modal-settings');
      const pane = modal?.querySelector('.dra-settings-pane');
      const foot = modal?.querySelector('.dra-modal-foot');
      return {
        groups: [...(pane?.querySelectorAll('.dra-workspace') ?? [])].map((group) => ({
          name: group.querySelector('.dra-workspace-name')?.textContent ?? '',
          count: group.querySelector('.dra-workspace-count')?.textContent ?? '',
          checks: group.querySelectorAll('.dra-check').length,
          checked: group.querySelectorAll('.dra-check:checked').length,
        })),
        checks: pane?.querySelectorAll('.dra-check').length ?? 0,
        checked: pane?.querySelectorAll('.dra-check:checked').length ?? 0,
        applyDisabled: foot?.querySelector('.dra-btn-primary')?.disabled,
        count: modal?.querySelector('.dra-modal-count')?.textContent ?? '',
      };
    })()`);
    assert.deepEqual(workspaceDialog.groups.map((group) => group.name).sort(), ['dsh-ra-ui-other', 'dsh-ra-ui-test']);
    assert.equal(workspaceDialog.groups.find((group) => group.name === 'dsh-ra-ui-test')?.count, '已索引 13 / 16');
    assert.equal(workspaceDialog.groups.find((group) => group.name === 'dsh-ra-ui-other')?.count, '已索引 1 / 1');
    assert.equal(workspaceDialog.checks, 17);
    assert.equal(workspaceDialog.checked, 14);
    assert.equal(workspaceDialog.applyDisabled, true);
    assert.match(workspaceDialog.count, /14 \/ 17/);

    // Check an older main-project Session and uncheck the other workspace's only
    // Session in the same draft, then apply both changes at once.
    await evaluate(`(() => {
      const groups = [...document.querySelectorAll('.dra-workspace')];
      const main = groups.find((group) => group.querySelector('.dra-workspace-name')?.textContent === 'dsh-ra-ui-test');
      const other = groups.find((group) => group.querySelector('.dra-workspace-name')?.textContent === 'dsh-ra-ui-other');
      const oldRow = [...main.querySelectorAll('.dra-check-row')].find((row) => row.innerText.includes('旧版：导出修复'));
      oldRow?.querySelector('input[type="checkbox"]')?.click();
      other?.querySelector('input[type="checkbox"]')?.click();
    })()`);
    await sleep(220);
    assert.equal(await evaluate("document.querySelector('.dra-modal-foot .dra-btn-primary')?.disabled"), false, 'changing checkboxes enables apply');
    assert.match(await evaluate("document.querySelector('.dra-modal-count')?.textContent ?? ''"), /14 \/ 17/);
    await evaluate("document.querySelector('.dra-modal-foot .dra-btn-primary')?.click()");
    await waitFor(evaluate, `(() => {
      const groups = [...document.querySelectorAll('.dra-workspace')];
      const count = (name) => groups.find((group) => group.querySelector('.dra-workspace-name')?.textContent === name)?.querySelector('.dra-workspace-count')?.textContent ?? '';
      return count('dsh-ra-ui-test') === '已索引 14 / 16' && count('dsh-ra-ui-other') === '已索引 0 / 1' && document.querySelector('.dra-modal-foot .dra-btn-primary')?.disabled === true;
    })()`, 12000);
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length === 14", 8000);
    const workspaceAfterFirst = await evaluate(`(() => ({
      sub: [...document.querySelectorAll('.dra-workspace')].find((group) => group.querySelector('.dra-workspace-name')?.textContent === 'dsh-ra-ui-other')?.innerText ?? '',
      disabled: document.querySelector('.dra-modal-foot .dra-btn-primary')?.disabled,
    }))()`);
    assert.match(workspaceAfterFirst.sub, /已取消/, 'unchecking in another workspace records the stop');
    assert.equal(workspaceAfterFirst.disabled, true, 'apply disables again after a successful batch');

    // Reverse both cross-workspace changes.
    await evaluate(`(() => {
      const groups = [...document.querySelectorAll('.dra-workspace')];
      const main = groups.find((group) => group.querySelector('.dra-workspace-name')?.textContent === 'dsh-ra-ui-test');
      const other = groups.find((group) => group.querySelector('.dra-workspace-name')?.textContent === 'dsh-ra-ui-other');
      const oldRow = [...main.querySelectorAll('.dra-check-row')].find((row) => row.innerText.includes('旧版：导出修复'));
      oldRow?.querySelector('input[type="checkbox"]')?.click();
      other?.querySelector('input[type="checkbox"]')?.click();
    })()`);
    await sleep(220);
    await evaluate("document.querySelector('.dra-modal-foot .dra-btn-primary')?.click()");
    await waitFor(evaluate, `(() => {
      const groups = [...document.querySelectorAll('.dra-workspace')];
      const count = (name) => groups.find((group) => group.querySelector('.dra-workspace-name')?.textContent === name)?.querySelector('.dra-workspace-count')?.textContent ?? '';
      return count('dsh-ra-ui-test') === '已索引 13 / 16' && count('dsh-ra-ui-other') === '已索引 1 / 1' && document.querySelector('.dra-modal-foot .dra-btn-primary')?.disabled === true;
    })()`, 12000);
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length === 13", 8000);
    const workspaceAfterSecond = await evaluate(`(() => [...document.querySelectorAll('.dra-workspace')].map((group) => ({
      name: group.querySelector('.dra-workspace-name')?.textContent ?? '',
      sub: group.innerText,
    })))()`);
    const otherAfter = workspaceAfterSecond.find((group) => group.name === 'dsh-ra-ui-other')?.sub ?? '';
    const mainAfter = workspaceAfterSecond.find((group) => group.name === 'dsh-ra-ui-test')?.sub ?? '';
    assert.match(otherAfter, /已索引/, 'the other workspace is checked again');
    assert.match(mainAfter, /旧版：导出修复/);
    assert.match(mainAfter, /已取消/, 'the older Session explains why it was unchecked');
    await closeSettings();

    // The long all-sessions list stays capped inside settings; only the right
    // pane scrolls and the action row remains pinned to the dialog bottom.
    await openSettingsSessions();
    const capped = await evaluate(`(() => {
      const modal = document.querySelector('.dra-modal-settings');
      const pane = modal?.querySelector('.dra-settings-pane');
      const rows = pane?.querySelector('.dra-workspace-rows');
      const row = rows?.firstElementChild;
      if (!modal || !pane || !rows || !row) return null;
      for (let i = 0; i < 24; i += 1) rows.appendChild(row.cloneNode(true));
      const modalRect = modal.getBoundingClientRect();
      const footRect = modal.querySelector('.dra-modal-foot')?.getBoundingClientRect();
      return {
        modalHeight: modalRect.height,
        viewportHeight: innerHeight,
        paneScrolls: pane.scrollHeight > pane.clientHeight,
        footerInside: Boolean(footRect) && Math.abs(footRect.bottom - modalRect.bottom) < 2,
        maxHeight: getComputedStyle(modal).maxHeight,
      };
    })()`);
    assert.ok(capped, 'workspace sessions pane missing');
    assert.ok(capped.modalHeight <= 561, `dialog height must stay capped, got ${capped.modalHeight}`);
    assert.ok(capped.modalHeight < capped.viewportHeight - 80, 'dialog keeps breathing room around the panel');
    assert.equal(capped.paneScrolls, true, 'long workspace lists scroll inside the right pane');
    assert.equal(capped.footerInside, true, 'footer stays at the dialog bottom');
    assert.match(capped.maxHeight, /560px/);
    await screenshot('05-all-sessions-long');
    await closeSettings();
    // History is the dispatch audit view plus a direct RA-session entry; the
    // duplicate conversation tab and manual refresh are gone.
    await evaluate("document.querySelector('button[aria-label=\\\"派发记录\\\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('.dra-modal')", 4000);
    const history = await evaluate("document.querySelector('.dra-modal')?.innerText ?? ''");
    assert.match(history, /派发记录/);
    assert.match(history, /打开 RA 会话/);
    const historyView = await evaluate(`(() => {
      const modal = document.querySelector('.dra-modal');
      const foot = modal?.querySelector('.dra-modal-foot');
      const ra = [...(foot?.querySelectorAll('button') ?? [])].find((item) => item.textContent.trim() === '打开 RA 会话');
      const reasons = [...(modal?.querySelectorAll('.dra-history-reason') ?? [])];
      const reason = reasons.reduce(
        (best, item) => (!best || item.scrollHeight > best.scrollHeight ? item : best),
        null,
      );
      const computed = reason ? getComputedStyle(reason) : null;
      const modalRect = modal?.getBoundingClientRect();
      const footRect = foot?.getBoundingClientRect();
      return {
        width: modalRect?.width ?? 0,
        height: modalRect?.height ?? 0,
        bodyHasRa: [...(modal?.querySelectorAll('.dra-modal-body button') ?? [])].some((item) => item.textContent.includes('打开 RA 会话')),
        raInFoot: Boolean(ra),
        raFirst: foot?.firstElementChild === ra || foot?.firstElementChild?.contains(ra) === true,
        footAtBottom: Boolean(modalRect && footRect) && Math.abs(footRect.bottom - modalRect.bottom) < 2,
        reasonClamp: computed?.webkitLineClamp ?? '',
        reasonOverflow: computed?.overflow ?? '',
        reasonHeight: reason?.clientHeight ?? 0,
        reasonScroll: reason?.scrollHeight ?? 0,
        reasonCount: reasons.length,
        reasonLineHeight: computed ? Number.parseFloat(computed.lineHeight) : 0,
        shadow: modal ? getComputedStyle(modal).boxShadow : '',
        bodyOverflow: modal?.querySelector('.dra-modal-body') ? getComputedStyle(modal.querySelector('.dra-modal-body')).overflowY : '',
      };
    })()`);
    assert.equal(historyView.width, settingsMenu.width, '派发记录 dialog width matches Router settings');
    assert.equal(historyView.height, settingsMenu.height, '派发记录 dialog height matches Router settings');
    assert.equal(historyView.raInFoot, true, '打开 RA 会话 button lives in the dialog footer');
    assert.equal(historyView.raFirst, true, '打开 RA 会话 is the leading footer action');
    assert.equal(historyView.bodyHasRa, false, 'the old top-of-body RA button is removed');
    assert.equal(historyView.footAtBottom, true, 'the footer sits at the dialog bottom');
    assert.equal(historyView.reasonCount, 3, 'every dispatch row keeps its reason');
    assert.equal(historyView.reasonClamp, '3', 'dispatch reasons clamp to three lines');
    assert.equal(historyView.reasonOverflow, 'hidden', 'overflow beyond three lines is hidden');
    assert.ok(
      historyView.reasonHeight <= historyView.reasonLineHeight * 3 + 2,
      `dispatch reason stays within three lines: ${JSON.stringify(historyView)}`,
    );
    assert.ok(historyView.reasonScroll > historyView.reasonHeight, 'the long fixture reason really overflows the clamp');
    assert.equal(historyView.bodyOverflow, 'auto', 'the history list scrolls inside a fixed-size dialog');
    assert.doesNotMatch(historyView.shadow, /inset/, 'the history modal shadow is not an inset ring');
    assert.notEqual(historyView.shadow, 'none', 'the modal keeps a light elevation shadow');
    assert.equal(await evaluate("document.querySelectorAll('.dra-modal .dra-file-count').length"), 1, 'history shows an attachment count badge');
    assert.match(await evaluate("document.querySelector('.dra-modal .dra-file-count')?.getAttribute('aria-label') ?? ''"), /1 个附件/);
    assert.doesNotMatch(history, /与 RA 的对话/);
    assert.equal(
      await evaluate(`[...document.querySelectorAll('.dra-modal button')].some((item) => item.textContent.trim() === '刷新')`),
      false,
      'history has no manual refresh button',
    );
    await screenshot('06-history');
    await evaluate("document.querySelector('.dra-modal-head button[aria-label=\\\"关闭\\\"]')?.click()");

    // Stop parent: the child becomes a root; restore reattaches.
    await evaluate(`(() => {
      const node = [...document.querySelectorAll('.dra-node')].find((item) => item.querySelector('.dra-node-title')?.textContent === '登录页表单校验');
      node.click();
    })()`);
    await sleep(300);
    await evaluate(`(() => { const button = [...document.querySelectorAll('.dra-detail button')].find((item) => item.textContent.includes('不再跟踪')); button.click(); })()`);
    await waitFor(evaluate, "!!document.querySelector('.dra-modal')", 4000);
    await evaluate(`(() => { const button = [...document.querySelectorAll('.dra-modal button')].find((item) => item.textContent.trim() === '停止跟踪'); button.click(); })()`);
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length === 12", 8000);
    const childAfterStop = await evaluate(`(() => {
      const node = [...document.querySelectorAll('.dra-node')].find((item) => item.querySelector('.dra-node-title')?.textContent === '登录页：验证码刷新');
      return node?.getBoundingClientRect().toJSON();
    })()`);
    assert.ok(childAfterStop, 'child remains tracked after the parent stops');
    await screenshot('07-stop-parent');

    await openSettingsSessions();
    await evaluate(`(() => {
      const row = [...document.querySelectorAll('.dra-modal .dra-check-row')].find((item) => item.innerText.includes('登录页表单校验'));
      row?.querySelector('input[type="checkbox"]')?.click();
    })()`);
    await sleep(200);
    const consent = await evaluate(`(() => {
      const button = [...document.querySelectorAll('.dra-modal-foot button')].find((item) => item.textContent.trim().startsWith('应用'));
      return {
        disabled: button?.disabled,
        counted: document.querySelector('.dra-modal-count')?.textContent ?? '',
        checks: document.querySelectorAll('.dra-modal .dra-check').length,
        checked: document.querySelectorAll('.dra-modal .dra-check:checked').length,
      };
    })()`);
    console.log('sessions consent', JSON.stringify(consent));
    assert.equal(consent.checks, 17, 'the stopped parent stays in the all-sessions list');
    assert.equal(consent.checked, 14, 're-checking the parent raises the indexed count');
    assert.equal(consent.disabled, false, 'checking a session enables apply');
    assert.match(consent.counted, /14 \/ 17/);
    await evaluate(`(() => { const button = [...document.querySelectorAll('.dra-modal-foot button')].find((item) => item.textContent.trim().startsWith('应用')); button?.click(); })()`);
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length === 13", 8000);
    assert.equal(await evaluate("document.querySelectorAll('.dra-edge').length"), 5);
    await closeSettings();
    await sleep(3400);

    // Compress lives in the detail panel; the button still uses the supplied
    // 1024×1024 glyph and the dialog shows exact usage.
    const compressed = await evaluate(`(() => {
      const node = [...document.querySelectorAll('.dra-node')].find((item) => item.querySelector('.dra-node-title')?.textContent === '登录页表单校验');
      node.click();
      return true;
    })()`);
    assert.equal(compressed, true);
    await sleep(300);
    const detailCompressGlyph = await evaluate(`(() => {
      const button = [...document.querySelectorAll('.dra-detail button')].find((item) => item.textContent.includes('压缩'));
      const svg = button?.querySelector('svg');
      return button ? { viewBox: svg?.getAttribute('viewBox'), paths: svg?.querySelectorAll('path').length } : null;
    })()`);
    assert.deepEqual(
      detailCompressGlyph,
      { viewBox: '0 0 1024 1024', paths: 2 },
      'detail compress icon comes from the supplied SVG',
    );
    const compressNodeId = await evaluate(`(() => [...document.querySelectorAll('.dra-node')]
      .find((item) => item.querySelector('.dra-node-title')?.textContent === '登录页表单校验')?.dataset.sessionId ?? '')()`);
    assert.ok(compressNodeId, 'the selected Session for compression is addressable');
    await evaluate(`(() => {
      const button = [...document.querySelectorAll('.dra-detail button')].find((item) => item.textContent.includes('压缩'));
      button?.click();
    })()`);
    await waitFor(evaluate, "!!document.querySelector('.dra-modal')", 4000);
    const compressText = await evaluate("document.querySelector('.dra-modal')?.innerText ?? ''");
    assert.match(compressText, /200k/);
    assert.match(compressText, /压缩上下文/);
    await screenshot('08-compress');
    // Confirming closes the dialog immediately. The host request is held open
    // here so the node must already show its loading lock before completion.
    await evaluate(`(() => {
      const nativeFetch = window.fetch.bind(window);
      window.__raCompressCalls = 0;
      window.__raRestoreFetch = () => { window.fetch = nativeFetch; };
      window.fetch = (...args) => {
        const [url, init] = args;
        let op = '';
        if (String(url).includes('/api/router/api') && typeof init?.body === 'string') {
          try { op = JSON.parse(init.body).op; } catch {}
        }
        if (op === 'compress') {
          window.__raCompressHeld = true;
          window.__raCompressCalls += 1;
          return new Promise((resolve) => {
            window.__raReleaseCompress = () => resolve(new Response(JSON.stringify({ ok: true, context: null }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            }));
          });
        }
        return nativeFetch(...args);
      };
    })()`);
    await evaluate(`(() => {
      const button = [...document.querySelectorAll('.dra-modal-foot button')]
        .find((item) => item.textContent.trim() === '压缩');
      button?.click();
    })()`);
    await waitFor(evaluate, "!document.querySelector('.dra-modal') && window.__raCompressHeld === true", 1500);
    const compactingState = await evaluate(`(() => {
      const node = document.querySelector('.dra-node[data-session-id=${JSON.stringify(compressNodeId)}]');
      const detail = document.querySelector('.dra-detail');
      const buttons = [...(detail?.querySelectorAll('button') ?? [])];
      return {
        calls: window.__raCompressCalls,
        compacting: node?.dataset.compacting,
        busy: node?.getAttribute('aria-busy'),
        disabled: node?.getAttribute('aria-disabled'),
        tabIndex: node?.tabIndex,
        loadingText: node?.querySelector('.dra-node-loading')?.textContent ?? '',
        spinner: !!node?.querySelector('.dra-node-loading .dra-spin'),
        detailText: detail?.innerText ?? '',
        compressDisabled: buttons.find((item) => item.textContent.includes('压缩'))?.disabled,
        openDisabled: buttons.find((item) => item.textContent.trim() === '打开会话')?.disabled,
        renameDisabled: buttons.find((item) => item.textContent.trim() === '重命名')?.disabled,
        stopDisabled: buttons.find((item) => item.textContent.trim() === '不再跟踪')?.disabled,
        sendLabel: document.querySelector('[data-send]')?.textContent.trim() ?? '',
        attachDisabled: document.querySelector('[data-attach]')?.disabled,
        left: node?.style.left ?? '',
        top: node?.style.top ?? '',
      };
    })()`);
    assert.equal(compactingState.calls, 1, 'confirming requests compression once');
    assert.equal(compactingState.compacting, 'true', 'the node enters loading before compression completes');
    assert.equal(compactingState.busy, 'true');
    assert.equal(compactingState.disabled, 'true');
    assert.equal(compactingState.tabIndex, -1);
    assert.match(compactingState.loadingText, /压缩中/);
    assert.equal(compactingState.spinner, true, 'the node shows a loading spinner');
    assert.match(compactingState.detailText, /压缩中/);
    assert.equal(compactingState.compressDisabled, true, 'compression cannot be requested again while pending');
    assert.equal(compactingState.openDisabled, true);
    assert.equal(compactingState.renameDisabled, true);
    assert.equal(compactingState.stopDisabled, true);
    assert.equal(compactingState.sendLabel, '发送', 'compression does not hold the global busy state');
    assert.equal(compactingState.attachDisabled, false, 'the composer stays usable while one node is compacting');
    await screenshot('08-compress-pending');

    const compactNodeBox = await evaluate(`(() => {
      const rect = document.querySelector('.dra-node[data-session-id=${JSON.stringify(compressNodeId)}]')?.getBoundingClientRect();
      return rect ? { x: rect.x + rect.width / 2, y: rect.y + 24 } : null;
    })()`);
    assert.ok(compactNodeBox, 'the compacting node is visible');
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: compactNodeBox.x, y: compactNodeBox.y, button: 'left', buttons: 1, clickCount: 1 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: compactNodeBox.x + 56, y: compactNodeBox.y + 42, button: 'left', buttons: 1 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: compactNodeBox.x + 56, y: compactNodeBox.y + 42, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(160);
    const afterLockedDrag = await evaluate(`(() => {
      const node = document.querySelector('.dra-node[data-session-id=${JSON.stringify(compressNodeId)}]');
      return {
        left: node?.style.left ?? '',
        top: node?.style.top ?? '',
        loading: node?.dataset.compacting,
      };
    })()`);
    assert.equal(afterLockedDrag.loading, 'true', 'the node stays loading after an attempted drag');
    assert.equal(afterLockedDrag.left, compactingState.left, 'a compacting node cannot be dragged horizontally');
    assert.equal(afterLockedDrag.top, compactingState.top, 'a compacting node cannot be dragged vertically');
    const otherCompressCandidate = await evaluate(`(() => [...document.querySelectorAll('.dra-node')]
      .find((item) => item.dataset.sessionId !== ${JSON.stringify(compressNodeId)} && item.dataset.compacting !== 'true')
      ?.dataset.sessionId ?? '')()`);
    assert.ok(otherCompressCandidate, 'another node stays operable during compression');
    await evaluate(`document.querySelector('.dra-node[data-session-id=${JSON.stringify(otherCompressCandidate)}]')?.click()`);
    await waitFor(evaluate, `document.querySelector('.dra-node[data-selected="true"]')?.dataset.sessionId === ${JSON.stringify(otherCompressCandidate)}`, 2000);
    await evaluate(`(() => {
      const node = document.querySelector('.dra-node[data-session-id=${JSON.stringify(compressNodeId)}]');
      node?.click();
      node?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    })()`);
    await sleep(100);
    assert.equal(
      await evaluate("document.querySelector('.dra-node[data-selected=\"true\"]')?.dataset.sessionId ?? ''"),
      otherCompressCandidate,
      'a compacting node ignores click and keyboard selection',
    );
    await evaluate("window.__raReleaseCompress?.(); window.__raRestoreFetch?.();");
    await waitFor(evaluate, "!document.querySelector('.dra-node[data-compacting=\"true\"]')", 5000);
    assert.equal(
      await evaluate(`document.querySelector('.dra-node[data-session-id=${JSON.stringify(compressNodeId)}]')?.dataset.compacting`),
      'false',
      'the node unlocks after the compression request settles',
    );
    // Compressing selected the node; clear the manual target so auto mode is
    // enabled again for the next check.
    await evaluate("document.querySelector('.dra-manual-clear')?.click()");
    await waitFor(evaluate, "!document.querySelector('.dra-manual')", 3000);
    // Auto toggle keeps its label and uses the panel's custom tooltip.
    await evaluate(`(() => {
      const input = document.querySelector('.dra-auto input');
      input.click();
    })()`);
    await sleep(250);
    const autoSwitch = await evaluate(`(() => {
      const label = document.querySelector('.dra-auto');
      return {
        on: label?.dataset.on,
        checked: label?.querySelector('input')?.checked,
        title: label?.getAttribute('title'),
        text: label?.innerText ?? '',
      };
    })()`);
    assert.equal(autoSwitch.on, 'true');
    assert.equal(autoSwitch.checked, true);
    assert.equal(autoSwitch.title, null, 'the native title tooltip is gone');
    assert.equal(autoSwitch.text.trim(), '自动执行');
    await screenshot('09-auto');
    const tipPoint = await evaluate(`(() => {
      const rect = document.querySelector('.dra-auto')?.getBoundingClientRect();
      return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
    })()`);
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: tipPoint.x, y: tipPoint.y });
    await sleep(280);
    const tip = await evaluate(`(() => {
      const node = document.querySelector('.dra-tip');
      const panel = document.querySelector('.dra')?.getBoundingClientRect();
      const rect = node?.getBoundingClientRect();
      const style = node ? getComputedStyle(node) : null;
      const anchorRect = document.querySelector('.dra-auto')?.getBoundingClientRect();
      const arrowLeft = style ? Number.parseFloat(getComputedStyle(node, '::after').left) : NaN;
      const scale = rect && node ? rect.width / node.offsetWidth : 1;
      return {
        text: node?.textContent ?? '',
        role: node?.getAttribute('role'),
        background: style?.backgroundColor ?? null,
        border: style?.borderTopWidth ?? '',
        position: style?.position ?? '',
        side: node?.dataset.side ?? '',
        inPanel: Boolean(node?.closest('.dra')),
        insideX: Boolean(panel && rect && rect.left >= panel.left - 1 && rect.right <= panel.right + 1),
        arrowError: rect && anchorRect
          ? Math.abs(rect.left + arrowLeft * scale - (anchorRect.left + anchorRect.width / 2))
          : null,
      };
    })()`);
    assert.match(tip.text, /直接执行/);
    assert.equal(tip.role, 'tooltip');
    assert.equal(tip.border, '0px', 'custom tooltip is borderless');
    assert.equal(tip.position, 'absolute', 'custom tooltip positions inside the panel');
    assert.equal(tip.inPanel, true, 'custom tooltip stays inside the Router panel');
    assert.equal(tip.insideX, true, 'custom tooltip clamps horizontally inside the panel');
    assert.ok(tip.side === 'top' || tip.side === 'bottom', 'tooltip declares its flipped side');
    assert.ok(tip.arrowError !== null && tip.arrowError <= 1.5, `tooltip arrow points at its anchor (${tip.arrowError}px)`);
    await screenshot('09-auto-tooltip');
    // Edge-aligned controls used to clamp the bubble with a fixed worst-case
    // half-width, leaving the arrow pointing far to the left of the control.
    for (const target of [
      { selector: '.dra-header button[aria-label="设置"]', text: '设置' },
      { selector: '.dra-zoom button[aria-label="回到最近"]', text: '回到最近' },
    ]) {
      const point = await evaluate(`(() => {
        const element = document.querySelector(${JSON.stringify(target.selector)});
        const rect = element?.getBoundingClientRect();
        return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
      })()`);
      assert.ok(point, `tooltip anchor ${target.text} is visible`);
      await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
      await sleep(300);
      const geometry = await evaluate(`(() => {
        const anchor = document.querySelector(${JSON.stringify(target.selector)});
        const tip = document.querySelector('.dra-tip');
        const panel = document.querySelector('.dra')?.getBoundingClientRect();
        if (!anchor || !tip) return null;
        const anchorRect = anchor.getBoundingClientRect();
        const tipRect = tip.getBoundingClientRect();
        const arrowLeft = Number.parseFloat(getComputedStyle(tip, '::after').left);
        const scale = tipRect.width / tip.offsetWidth;
        return {
          text: tip.textContent.trim(),
          arrowError: Math.abs(tipRect.left + arrowLeft * scale - (anchorRect.left + anchorRect.width / 2)),
          centerError: Math.abs(tipRect.left + tipRect.width / 2 - (anchorRect.left + anchorRect.width / 2)),
          tipWidth: tipRect.width,
          insideX: Boolean(panel && tipRect.left >= panel.left + 7 && tipRect.right <= panel.right - 7),
          arrowVar: tip.style.getPropertyValue('--dra-tip-arrow'),
        };
      })()`);
      assert.ok(geometry, `tooltip for ${target.text} is rendered`);
      assert.equal(geometry.text, target.text);
      assert.ok(geometry.arrowVar.endsWith('px'), `arrow offset is measured in panel pixels: ${geometry.arrowVar}`);
      assert.ok(geometry.arrowError <= 1.5, `${target.text} arrow stays on its anchor: ${geometry.arrowError}px`);
      assert.ok(
        geometry.centerError <= geometry.tipWidth / 2 + 2,
        `${target.text} bubble stays beside its anchor instead of using a fixed max-width clamp: ${geometry.centerError}px`,
      );
      assert.equal(geometry.insideX, true, `${target.text} bubble stays inside the panel`);
    }
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    await sleep(150);
    assert.equal(await evaluate("!!document.querySelector('.dra-tip')"), false, 'tooltip hides on leave');    assert.equal(await evaluate("document.querySelectorAll('.dra [title]').length"), 0, 'plugin UI uses no native title attributes');
    await evaluate(`(() => { const input=document.querySelector('.dra-auto input'); input.click(); })()`);

    // Zoom is center-anchored and accumulates rapid clicks / wheel ticks without
    // stale-view jumps or drifting world content.
    const readZoom = () => evaluate(`(() => {
      const world = document.querySelector('.dra-world');
      const canvas = document.querySelector('.dra-canvas').getBoundingClientRect();
      const matrix = new DOMMatrixReadOnly(getComputedStyle(world).transform);
      return {
        a: matrix.a,
        e: matrix.e,
        f: matrix.f,
        label: document.querySelector('.dra-zoom-label')?.textContent ?? '',
        width: canvas.width,
        height: canvas.height,
        left: canvas.left,
        top: canvas.top,
      };
    })()`);
    const zoomBefore = await readZoom();
    const beforeWorldX = (zoomBefore.width / 2 - zoomBefore.e) / zoomBefore.a;
    const beforeWorldY = (zoomBefore.height / 2 - zoomBefore.f) / zoomBefore.a;
    await evaluate("(() => { const button = document.querySelector('button[aria-label=\\\"放大\\\"]'); button.click(); button.click(); button.click(); })()");
    await sleep(320);
    const zoomIn = await readZoom();
    assert.ok(Math.abs(zoomIn.a / zoomBefore.a - 1.15 ** 3) < 1e-5, 'three rapid zoom-in clicks accumulate');
    assert.ok(Math.abs(zoomIn.e + beforeWorldX * zoomIn.a - zoomBefore.width / 2) < 0.05, 'zoom keeps the viewport-centre world point fixed horizontally');
    assert.ok(Math.abs(zoomIn.f + beforeWorldY * zoomIn.a - zoomBefore.height / 2) < 0.05, 'zoom keeps the viewport-centre world point fixed vertically');
    assert.equal(zoomIn.label, `${Math.round(zoomIn.a * 100)}%`, 'zoom label stays in step with the transform');
    await evaluate("(() => { const button = document.querySelector('button[aria-label=\\\"缩小\\\"]'); button.click(); button.click(); button.click(); })()");
    await sleep(320);
    const zoomBack = await readZoom();
    assert.ok(Math.abs(zoomBack.a - zoomBefore.a) < 1e-6);
    assert.ok(Math.abs(zoomBack.e - zoomBefore.e) < 0.05 && Math.abs(zoomBack.f - zoomBefore.f) < 0.05, 'inverse zoom buttons return to the same view');

    const wheelPoint = {
      x: Math.round(zoomBefore.left + zoomBefore.width * 0.32),
      y: Math.round(zoomBefore.top + zoomBefore.height * 0.3),
    };
    const wheelLocalX = wheelPoint.x - zoomBefore.left;
    const wheelLocalY = wheelPoint.y - zoomBefore.top;
    const wheelWorldX = (wheelLocalX - zoomBefore.e) / zoomBefore.a;
    const wheelWorldY = (wheelLocalY - zoomBefore.f) / zoomBefore.a;
    for (let index = 0; index < 4; index += 1) {
      await browser.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: wheelPoint.x, y: wheelPoint.y, deltaX: 0, deltaY: -120 });
    }
    await sleep(320);
    const wheelZoom = await readZoom();
    assert.ok(Math.abs(wheelZoom.a / zoomBefore.a - 1.1 ** 4) < 1e-4, `rapid wheel ticks accumulate smoothly: ${wheelZoom.a / zoomBefore.a}`);
    assert.ok(Math.abs(wheelZoom.e + wheelWorldX * wheelZoom.a - wheelLocalX) < 0.75, `wheel zoom keeps the world point under the pointer fixed horizontally (${wheelZoom.e + wheelWorldX * wheelZoom.a} vs ${wheelLocalX})`);
    assert.ok(Math.abs(wheelZoom.f + wheelWorldY * wheelZoom.a - wheelLocalY) < 0.75, `wheel zoom keeps the world point under the pointer fixed vertically (${wheelZoom.f + wheelWorldY * wheelZoom.a} vs ${wheelLocalY})`);
    await evaluate("document.querySelector('button[aria-label=\\\"适应画布\\\"]')?.click()");
    await sleep(250);
    const fittedAfterWheel = await readZoom();
    assert.ok(fittedAfterWheel.a >= 0.25 && fittedAfterWheel.a <= 1.4, 'fit returns the zoom to a usable range');
    assert.equal(fittedAfterWheel.label, `${Math.round(fittedAfterWheel.a * 100)}%`, 'fit updates the zoom label');

    // First edit is user-confirmed: reset to the pre-confirmation state, assert
    // the explanation card, then start the real Host queue.
    await rm(join(PROJECT, '.dsh_RA', 'sessions'), { recursive: true, force: true });
    await fetch(`${server.base}/api/router/api`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: server.cookie },
      body: JSON.stringify({ op: 'onboarding', project: PROJECT, action: 'reset' }),
    });
    await waitFor(evaluate, "document.body.innerText.includes('建立会话索引')", 8000);
    const onboardingPrompt = await evaluate("document.querySelector('.dra-modal')?.innerText ?? ''");
    assert.match(onboardingPrompt, /开始索引/);
    assert.match(onboardingPrompt, /稍后/);
    await screenshot('10-onboarding');
    await fetch(`${server.base}/api/router/api`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: server.cookie },
      body: JSON.stringify({ op: 'onboarding', project: PROJECT, action: 'start' }),
    });
    await waitFor(evaluate, "!document.body.innerText.includes('建立会话索引')", 15000);

    // Narrow viewport: detail overlays the canvas and nothing overflows.
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 780, height: 860, deviceScaleFactor: 1, mobile: false });
    await sleep(700);
    const narrow = await evaluate(`(() => ({
      width: document.querySelector('.dra')?.getBoundingClientRect().width,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      composer: document.querySelector('.dra-composer')?.getBoundingClientRect().toJSON(),
    }))()`);
    assert.ok(narrow.width <= 780);
    assert.ok(narrow.overflow <= 1, 'panel must not overflow horizontally');
    assert.ok(narrow.composer.width > 0);
    // In a narrow panel the composer spans the width; the zoom controls must
    // sit above the measured composer stack instead of underneath it.
    const zoomClear = await evaluate(`(() => {
      const composer = document.querySelector('.dra-composer-wrap').getBoundingClientRect();
      const zoom = document.querySelector('.dra-zoom').getBoundingClientRect();
      return {
        composer: composer.toJSON(),
        zoom: zoom.toJSON(),
        overlap: !(zoom.bottom <= composer.top || zoom.top >= composer.bottom || zoom.right <= composer.left || zoom.left >= composer.right),
      };
    })()`);
    assert.equal(zoomClear.overlap, false, `composer must not cover the zoom controls: ${JSON.stringify(zoomClear)}`);
    assert.ok(zoomClear.zoom.right <= 780, 'zoom controls stay inside the narrow viewport');
    await evaluate(`(() => { const node = document.querySelector('.dra-node'); node?.click(); })()`);
    await sleep(400);
    const narrowDetail = await evaluate(`(() => { const d=document.querySelector('.dra-detail'); if(!d) return null; const r=d.getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, width:r.width, viewport:innerWidth }; })()`);
    assert.ok(narrowDetail, 'narrow detail should open');
    assert.ok(narrowDetail.left >= 0 && narrowDetail.right <= narrowDetail.viewport, 'narrow detail must stay inside the viewport');
    await screenshot('11-narrow');

    // Session cards can be freely dragged in world space at any zoom. The drop
    // position is persisted in the project's .dsh_RA sidecar, not just in DOM.
    await waitFor(evaluate, "![...document.querySelectorAll('.dra-modal')].some((modal) => modal.textContent.includes('正在建立索引'))", 20000);
    await browser.send('Emulation.clearDeviceMetricsOverride');
    await sleep(700);
    await evaluate("document.querySelector('.dra-detail button[aria-label=\\\"关闭详情\\\"]')?.click()");
    await sleep(200);
    const beforeDrag = await fetchJson(`${server.base}/api/router/state?project=${encodeURIComponent(PROJECT)}`, server.cookie);
    const connectedIds = new Set(beforeDrag.tree.edges.flatMap((edge) => [edge.from, edge.to]));
    const dragCandidates = await evaluate(`(() => {
      const canvas = document.querySelector('.dra-canvas')?.getBoundingClientRect();
      const composer = document.querySelector('.dra-composer-wrap')?.getBoundingClientRect();
      if (!canvas) return [];
      const found = [];
      for (const node of document.querySelectorAll('.dra-node')) {
        const rect = node.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height * 0.72;
        if (rect.width < 40 || rect.height < 30) continue;
        if (x < canvas.left + 5 || x > canvas.right - 5 || y < canvas.top + 5 || y > canvas.bottom - 5) continue;
        if (composer && y > composer.top - 12) continue;
        const hit = document.elementFromPoint(x, y);
        if (!hit || hit.closest('.dra-node') !== node || hit.closest('button')) continue;
        found.push({
          sessionId: node.dataset.sessionId,
          x,
          y,
          scale: rect.width / node.offsetWidth,
          beforeLeft: parseFloat(node.style.left),
          beforeTop: parseFloat(node.style.top),
        });
      }
      return found;
    })()`);
    const dragNode = dragCandidates.find((item) => connectedIds.has(item.sessionId)) ?? dragCandidates[0];
    assert.ok(dragNode, 'a visible Session card is available for dragging');
    const beforePaths = await evaluate("[...document.querySelectorAll('.dra-edge')].map((edge) => edge.getAttribute('d'))");
    const dragDx = 108;
    const dragDy = 66;
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragNode.x, y: dragNode.y, button: 'left', buttons: 1, clickCount: 1 });
    for (let step = 1; step <= 6; step += 1) {
      await browser.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: dragNode.x + (dragDx * step) / 6,
        y: dragNode.y + (dragDy * step) / 6,
        button: 'left',
        buttons: 1,
      });
      await sleep(25);
    }
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragNode.x + dragDx, y: dragNode.y + dragDy, button: 'left', buttons: 0, clickCount: 1 });
    const expectedX = Math.round(dragNode.beforeLeft + dragDx / dragNode.scale);
    const expectedY = Math.round(dragNode.beforeTop + dragDy / dragNode.scale);
    let savedPosition = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await sleep(150);
      const state = await fetchJson(`${server.base}/api/router/state?project=${encodeURIComponent(PROJECT)}`, server.cookie);
      savedPosition = state.positions?.[dragNode.sessionId] ?? null;
      if (savedPosition) break;
    }
    assert.ok(savedPosition, 'drag end saves the Session position through the Host API');
    assert.ok(Math.abs(savedPosition.x - expectedX) <= 1, `dragged x ${savedPosition.x} follows pointer delta ${expectedX}`);
    assert.ok(Math.abs(savedPosition.y - expectedY) <= 1, `dragged y ${savedPosition.y} follows pointer delta ${expectedY}`);
    await waitFor(evaluate, `Math.abs(parseFloat(document.querySelector('.dra-node[data-session-id="${dragNode.sessionId}"]').style.left) - ${savedPosition.x}) < 0.01`, 4000);
    const dragResult = await evaluate(`(() => {
      const node = document.querySelector('.dra-node[data-session-id="${dragNode.sessionId}"]');
      return {
        left: parseFloat(node.style.left),
        top: parseFloat(node.style.top),
        dragging: node.dataset.dragging,
        selected: document.querySelectorAll('.dra-node[data-selected="true"]').length,
        detail: !!document.querySelector('.dra-detail'),
      };
    })()`);
    assert.equal(dragResult.left, savedPosition.x);
    assert.equal(dragResult.top, savedPosition.y);
    assert.equal(dragResult.dragging, 'false');
    assert.equal(dragResult.selected, 0, 'finishing a drag does not click-select the card');
    assert.equal(dragResult.detail, false);
    const afterPaths = await evaluate("[...document.querySelectorAll('.dra-edge')].map((edge) => edge.getAttribute('d'))");
    if (connectedIds.has(dragNode.sessionId)) {
      assert.notDeepEqual(afterPaths, beforePaths, 'edges re-anchor to the moved Session card');
    }
    const onDisk = JSON.parse(await readFile(join(PROJECT, '.dsh_RA', 'state.json'), 'utf8'));
    assert.deepEqual(onDisk.positions[dragNode.sessionId], savedPosition, 'the position is stored in the project .dsh_RA sidecar');
    await sleep(2500);
    assert.deepEqual(
      (await fetchJson(`${server.base}/api/router/state?project=${encodeURIComponent(PROJECT)}`, server.cookie)).positions[dragNode.sessionId],
      savedPosition,
      'later polls keep the manual position instead of snapping back to auto layout',
    );

    // A blocked handoff keeps the indexed card (and its manual position) but
    // switches it to a dashed border; selecting it closes the manual route
    // action while fork/new stay available. Seed the durable sidecar flag and
    // let the real Host poll pick it up, just as a compaction trigger would.
    const sidecarPath = join(PROJECT, '.dsh_RA', 'state.json');
    const sidecar = JSON.parse(await readFile(sidecarPath, 'utf8'));
    sidecar.dispatchBlocked = {
      ...(sidecar.dispatchBlocked ?? {}),
      [dragNode.sessionId]: {
        at: new Date().toISOString(),
        reason: 'compaction',
        compactions: 3,
        percent: 45,
      },
    };
    await writeFile(sidecarPath, `${JSON.stringify(sidecar, null, 2)}\n`, 'utf8');
    await waitFor(evaluate, `document.querySelector('.dra-node[data-session-id="${dragNode.sessionId}"]')?.dataset.blocked === 'true'`, 10000);
    const blockedCard = await evaluate(`(() => {
      const node = document.querySelector('.dra-node[data-session-id="${dragNode.sessionId}"]');
      const style = getComputedStyle(node);
      const result = {
        borderStyle: style.borderTopStyle,
        borderWidth: style.borderTopWidth,
        left: parseFloat(node.style.left),
        top: parseFloat(node.style.top),
        aria: node.getAttribute('aria-label') ?? '',
        count: document.querySelectorAll('.dra-node').length,
      };
      node.click();
      return result;
    })()`);
    assert.equal(blockedCard.borderStyle, 'dashed', 'blocked Session cards use a dashed border');
    assert.equal(blockedCard.borderWidth, '1px');
    assert.equal(blockedCard.left, savedPosition.x, 'blocking does not reset the manual position');
    assert.equal(blockedCard.top, savedPosition.y);
    assert.match(blockedCard.aria, /不再交给该会话/);
    assert.equal(blockedCard.count, 13, 'the blocked Session stays on the canvas');
    await waitFor(evaluate, "!!document.querySelector('.dra-detail [data-dispatch-blocked]')", 4000);
    await sleep(220);
    const blockedDetail = await evaluate(`(() => ({
      badge: document.querySelector('.dra-detail [data-dispatch-blocked]')?.textContent?.trim() ?? '',
      actions: [...document.querySelectorAll('.dra-seg-btn')].map((button) => ({
        text: button.textContent.trim(),
        disabled: button.disabled,
        active: button.dataset.active,
      })),
    }))()`);
    assert.equal(blockedDetail.badge, '不再交给该会话');
    assert.equal(blockedDetail.actions.find((item) => item.text === '指定')?.disabled, true);
    assert.notEqual(blockedDetail.actions.find((item) => item.active === 'true')?.text, '指定');
    assert.equal(blockedDetail.actions.find((item) => item.text === '新会话')?.disabled, false);

    // The reset control belongs to the canvas zoom toolbar. It clears the
    // project's manual positions, reflows every Session into auto layout and
    // frames that layout, without changing the blocked-handoff state.
    assert.equal(
      await evaluate("Boolean(document.querySelector('.dra-zoom [data-reset-layout]'))"),
      true,
      'reset layout lives in the canvas controls',
    );
    assert.equal(await evaluate("document.querySelector('[data-reset-layout]')?.getAttribute('aria-label')"), '重置布局');
    await evaluate("document.querySelector('[data-reset-layout]')?.click()");
    await waitFor(
      evaluate,
      `Math.abs(parseFloat(document.querySelector('.dra-node[data-session-id="${dragNode.sessionId}"]')?.style.left ?? 'NaN') - ${dragNode.beforeLeft}) < 1 && document.querySelector('[data-reset-layout]')?.disabled === false`,
      8000,
    );
    const afterReset = await fetchJson(`${server.base}/api/router/state?project=${encodeURIComponent(PROJECT)}`, server.cookie);
    assert.deepEqual(afterReset.positions, {}, 'reset clears every manual Session position');
    assert.deepEqual(
      JSON.parse(await readFile(sidecarPath, 'utf8')).positions,
      {},
      'reset also clears positions in the project sidecar',
    );
    const resetNode = await evaluate(`(() => {
      const node = document.querySelector('.dra-node[data-session-id="${dragNode.sessionId}"]');
      return {
        left: parseFloat(node.style.left),
        top: parseFloat(node.style.top),
        border: getComputedStyle(node).borderTopStyle,
        disabled: document.querySelector('[data-reset-layout]')?.disabled,
      };
    })()`);
    assert.ok(Math.abs(resetNode.left - dragNode.beforeLeft) < 1 && Math.abs(resetNode.top - dragNode.beforeTop) < 1, 'the reset card returns to its auto-layout slot');
    assert.equal(resetNode.border, 'dashed', 'resetting positions leaves handoff blocking untouched');
    assert.equal(resetNode.disabled, false);

    // With turn display on, dragging a Session carries its whole turn chain by
    // the same world offset (the chain is not left behind on the reset grid).
    await evaluate("document.querySelector('.dra-detail button[aria-label=\\\"关闭详情\\\"]')?.click()");
    const shownTurns = await postJson(`${server.base}/api/router/api`, server.cookie, {
      op: 'settings',
      project: PROJECT,
      settings: { showTurns: true },
    });
    assert.equal(shownTurns.settings?.showTurns, true);
    await waitFor(evaluate, "document.querySelectorAll('.dra-turn').length > 0", 10000);
    await sleep(700);
    const groupCandidates = await evaluate(`(() => {
      const canvas = document.querySelector('.dra-canvas')?.getBoundingClientRect();
      const composer = document.querySelector('.dra-composer-wrap')?.getBoundingClientRect();
      if (!canvas) return [];
      const found = [];
      for (const node of document.querySelectorAll('.dra-node')) {
        const turns = [...document.querySelectorAll('.dra-turn')].filter((turn) => turn.dataset.sessionId === node.dataset.sessionId);
        if (turns.length === 0) continue;
        const rect = node.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height * 0.72;
        if (x < canvas.left + 5 || x > canvas.right - 5 || y < canvas.top + 5 || y > canvas.bottom - 5) continue;
        if (composer && y > composer.top - 12) continue;
        const hit = document.elementFromPoint(x, y);
        if (!hit || hit.closest('.dra-node') !== node || hit.closest('button')) continue;
        found.push({
          sessionId: node.dataset.sessionId,
          x,
          y,
          scale: rect.width / node.offsetWidth,
          left: parseFloat(node.style.left),
          top: parseFloat(node.style.top),
          turns: turns.map((turn) => ({
            id: turn.dataset.turnId,
            left: parseFloat(turn.style.left),
            top: parseFloat(turn.style.top),
          })),
        });
      }
      return found.sort((left, right) => right.turns.length - left.turns.length);
    })()`);
    const groupNode = groupCandidates[0];
    assert.ok(groupNode, 'a visible Session with turn nodes is available in timeline mode');
    const groupDx = 84;
    const groupDy = 42;
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: groupNode.x, y: groupNode.y, button: 'left', buttons: 1, clickCount: 1 });
    for (let step = 1; step <= 5; step += 1) {
      await browser.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: groupNode.x + (groupDx * step) / 5,
        y: groupNode.y + (groupDy * step) / 5,
        button: 'left',
        buttons: 1,
      });
      await sleep(25);
    }
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: groupNode.x + groupDx, y: groupNode.y + groupDy, button: 'left', buttons: 0, clickCount: 1 });
    let groupSaved = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await sleep(150);
      const state = await fetchJson(`${server.base}/api/router/state?project=${encodeURIComponent(PROJECT)}`, server.cookie);
      groupSaved = state.positions?.[groupNode.sessionId] ?? null;
      if (groupSaved) break;
    }
    assert.ok(groupSaved, 'dragging a timeline Session persists its offset');
    const worldDx = groupSaved.x - groupNode.left;
    const worldDy = groupSaved.y - groupNode.top;
    await waitFor(evaluate, `Math.abs(parseFloat(document.querySelector('.dra-node[data-session-id="${groupNode.sessionId}"]').style.left) - ${groupSaved.x}) < 0.01`, 4000);
    const carriedTurns = await evaluate(`(() => [...document.querySelectorAll('.dra-turn')]
      .filter((turn) => turn.dataset.sessionId === ${JSON.stringify(groupNode.sessionId)})
      .map((turn) => ({ id: turn.dataset.turnId, left: parseFloat(turn.style.left), top: parseFloat(turn.style.top) })))()`);
    assert.equal(carriedTurns.length, groupNode.turns.length, 'every turn node of the dragged Session remains visible');
    for (const before of groupNode.turns) {
      const after = carriedTurns.find((turn) => turn.id === before.id);
      assert.ok(after, `turn ${before.id} survived the drag`);
      assert.ok(Math.abs(after.left - (before.left + worldDx)) < 0.01, `turn ${before.id} follows the Session horizontally`);
      assert.ok(Math.abs(after.top - (before.top + worldDy)) < 0.01, `turn ${before.id} follows the Session vertically`);
    }

    // "换目标" includes a new-session choice. Retargeting keeps the original
    // task, synthesizes a handoff when needed, and can switch back to an
    // existing session; cancelling returns the original text to the composer.
    const pendingCardBefore = await evaluate(`(() => {
      const card = document.querySelector('.dra-proposal[data-proposal]');
      if (!card) return null;
      const button = [...card.querySelectorAll('button')].find((item) => item.textContent.trim() === '换目标');
      return { action: card.dataset.action, task: card.querySelector('.dra-proposal-task p')?.textContent ?? '', hasRetarget: !!button };
    })()`);
    assert.ok(pendingCardBefore?.hasRetarget, 'the pending proposal exposes 换目标');
    const seedTask = pendingCardBefore.task;
    await evaluate(`(() => {
      const card = document.querySelector('.dra-proposal[data-proposal]');
      [...card.querySelectorAll('button')].find((item) => item.textContent.trim() === '换目标')?.click();
    })()`);
    await waitFor(evaluate, "!!document.querySelector('.dra-proposal [aria-label=\"新的目标会话\"]')", 3000);
    await evaluate("document.querySelector('.dra-proposal [aria-label=\"新的目标会话\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('.dra-select-pop [role=\"option\"]')", 3000);
    const retargetOptions = await evaluate("[...document.querySelectorAll('.dra-select-pop [role=\"option\"]')].map((item) => ({ value: item.dataset.value, label: item.querySelector('.dra-select-option-label')?.textContent ?? '' }))");
    assert.ok(retargetOptions.some((item) => item.value === '__new__' && item.label === '新会话'), '换目标 的选项包含新会话');
    await evaluate("[...document.querySelectorAll('.dra-select-pop [role=\"option\"]')].find((item) => item.dataset.value === '__new__')?.click()");
    await waitFor(evaluate, "!!document.querySelector('.dra-proposal[data-proposal][data-action=\"new\"]')", 5000);
    const retargetedNew = await evaluate(`(() => {
      const card = document.querySelector('.dra-proposal[data-proposal]');
      return {
        action: card?.dataset.action,
        task: card?.querySelector('.dra-proposal-task p')?.textContent ?? '',
        handoff: card?.querySelector('.dra-proposal-handoff p')?.textContent ?? '',
        facts: [...(card?.querySelectorAll('.dra-fact-value') ?? [])].map((item) => item.textContent),
        hasRetargetAgain: [...(card?.querySelectorAll('button') ?? [])].some((item) => item.textContent.trim() === '换目标'),
      };
    })()`);
    assert.equal(retargetedNew.action, 'new');
    assert.equal(retargetedNew.task, seedTask, 'retargeting to new keeps the original task');
    assert.match(retargetedNew.handoff, /任务目标：给验证码刷新补一个端到端用例/);
    assert.ok(retargetedNew.facts.includes('新会话'));
    assert.equal(retargetedNew.hasRetargetAgain, true, 'a new-session proposal can still be retargeted');
    await screenshot('18-retarget-new');

    await evaluate(`(() => {
      const card = document.querySelector('.dra-proposal[data-proposal]');
      [...card.querySelectorAll('button')].find((item) => item.textContent.trim() === '换目标')?.click();
    })()`);
    await waitFor(evaluate, "!!document.querySelector('.dra-proposal [aria-label=\"新的目标会话\"]')", 3000);
    await evaluate("document.querySelector('.dra-proposal [aria-label=\"新的目标会话\"]')?.click()");
    await waitFor(evaluate, "!!document.querySelector('.dra-select-pop [role=\"option\"]')", 3000);
    await evaluate(`(() => {
      const option = [...document.querySelectorAll('.dra-select-pop [role="option"]')]
        .find((item) => item.dataset.value === ${JSON.stringify(chains.sessionId)});
      option?.click();
    })()`);
    await waitFor(evaluate, "!!document.querySelector('.dra-proposal[data-proposal][data-action=\"route\"]')", 5000);
    const retargetedExisting = await evaluate(`(() => {
      const card = document.querySelector('.dra-proposal[data-proposal]');
      return {
        task: card?.querySelector('.dra-proposal-task p')?.textContent ?? '',
        hasHandoff: !!card?.querySelector('.dra-proposal-handoff'),
        target: card?.querySelector('[data-fact="target"] .dra-fact-value')?.textContent ?? '',
      };
    })()`);
    assert.equal(retargetedExisting.task, seedTask);
    assert.equal(retargetedExisting.hasHandoff, false, 'switching back to an existing session drops the new-session handoff');
    assert.match(retargetedExisting.target, /验证码刷新/);

    // A new draft is replaced by the original proposal content on cancel.
    await evaluate(`(() => {
      const input = document.querySelector('[data-composer-input]');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(input, '尚未提交的新草稿');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(100);
    await evaluate(`(() => {
      const card = document.querySelector('.dra-proposal[data-proposal]');
      [...card.querySelectorAll('button')].find((item) => item.textContent.trim() === '取消')?.click();
    })()`);
    await waitFor(evaluate, "!document.querySelector('.dra-proposal[data-proposal]')", 5000);
    await sleep(150);
    assert.equal(
      await evaluate("document.querySelector('[data-composer-input]')?.value ?? ''"),
      seedTask,
      'cancelling a proposal restores its original task to the composer',
    );

    // Composer text is a per-workspace draft. Switching workspaces swaps the
    // restored text; leaving and reopening the Router panel keeps both drafts.
    const pickWorkspace = async (label) => {
      await evaluate("document.querySelector('.dra-project .dra-select-trigger')?.click()");
      await waitFor(evaluate, "!!document.querySelector('.dra-select-pop [role=\"option\"]')", 4000);
      await evaluate(`(() => {
        const option = [...document.querySelectorAll('.dra-select-pop [role="option"]')]
          .find((item) => item.querySelector('.dra-select-option-label')?.textContent === ${JSON.stringify(label)});
        option?.click();
      })()`);
    };
    const otherDraft = '   另一个工作区的草稿\n第二行保持原样 ';
    await pickWorkspace('dsh-ra-ui-other');
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length === 1", 8000);
    assert.equal(await evaluate("document.querySelector('[data-composer-input]')?.value ?? ''"), '', 'a workspace without a draft starts empty');
    await evaluate(`(() => {
      const input = document.querySelector('[data-composer-input]');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(otherDraft)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(180);
    const storedDrafts = await evaluate(`(() => {
      const raw = localStorage.getItem('dsh-router-agent:task-drafts:v1');
      if (!raw) return null;
      try { return JSON.parse(raw); } catch { return null; }
    })()`);
    assert.equal(storedDrafts?.version, 1);
    const storedByProject = Object.fromEntries(
      Object.entries(storedDrafts?.drafts ?? {}).map(([key, value]) => [String(key).replaceAll('\\', '/').toLowerCase(), value]),
    );
    assert.equal(storedByProject[PROJECT.toLowerCase()], seedTask, 'first workspace draft is stored');
    assert.equal(storedByProject[OTHER.toLowerCase()], otherDraft, 'other workspace draft is stored separately');

    await pickWorkspace('dsh-ra-ui-test');
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length >= 13", 8000);
    await sleep(180);
    assert.equal(await evaluate("document.querySelector('[data-composer-input]')?.value ?? ''"), seedTask, 'switching back restores the first workspace draft');
    await pickWorkspace('dsh-ra-ui-other');
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length === 1", 8000);
    await sleep(180);
    assert.equal(await evaluate("document.querySelector('[data-composer-input]')?.value ?? ''"), otherDraft, 'switching to the other workspace restores its own draft');

    // Uploaded attachments are draft state too: each workspace keeps its own
    // chips and both restore after switching or leaving the panel.
    const uploadDraftFile = async (name, content) => {
      const started = await evaluate(`(() => {
        const input = document.querySelector('[data-file-input]');
        if (!input) return false;
        const file = new File([${JSON.stringify(content)}], ${JSON.stringify(name)}, { type: 'text/plain' });
        const transfer = new DataTransfer();
        transfer.items.add(file);
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      assert.equal(started, true, 'the attachment input is available');
      await waitFor(
        evaluate,
        "document.querySelectorAll('.dra-composer-files .dra-file-chip[data-file-id]').length === 1 && !document.querySelector('.dra-composer-files [data-uploading=\"true\"]')",
        8000,
      );
    };
    const visibleAttachmentDrafts = async () => evaluate(`(() => [...document.querySelectorAll('.dra-composer-files .dra-file-chip[data-file-id]')]
      .map((chip) => ({
        id: chip.dataset.fileId ?? '',
        name: chip.querySelector('.dra-file-name')?.textContent ?? '',
      })))()`);
    assert.deepEqual(await visibleAttachmentDrafts(), [], 'the other workspace starts without attachments');
    await uploadDraftFile('另一个附件.txt', 'other attachment');
    const otherFiles = await visibleAttachmentDrafts();
    assert.equal(otherFiles.length, 1);
    assert.equal(otherFiles[0].name, '另一个附件.txt');

    await pickWorkspace('dsh-ra-ui-test');
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length >= 13", 8000);
    await sleep(180);
    assert.equal(await evaluate("document.querySelector('[data-composer-input]')?.value ?? ''"), seedTask, 'the first workspace text is unchanged by the attachment draft');
    assert.deepEqual(await visibleAttachmentDrafts(), [], 'the first workspace does not show the other workspace attachment');
    await uploadDraftFile('草稿附件.txt', 'first attachment');
    const firstFiles = await visibleAttachmentDrafts();
    assert.equal(firstFiles.length, 1);
    assert.equal(firstFiles[0].name, '草稿附件.txt');
    const storedAttachmentDrafts = await evaluate(`(() => {
      const raw = localStorage.getItem('dsh-router-agent:attachment-drafts:v1');
      if (!raw) return null;
      try { return JSON.parse(raw); } catch { return null; }
    })()`);
    assert.equal(storedAttachmentDrafts?.version, 1);
    const attachmentsByProject = Object.fromEntries(
      Object.entries(storedAttachmentDrafts?.drafts ?? {}).map(([key, value]) => [String(key).replaceAll('\\', '/').toLowerCase(), value]),
    );
    assert.deepEqual(attachmentsByProject[PROJECT.toLowerCase()]?.map((item) => item.name), ['草稿附件.txt']);
    assert.deepEqual(attachmentsByProject[OTHER.toLowerCase()]?.map((item) => item.name), ['另一个附件.txt']);
    assert.equal(attachmentsByProject[PROJECT.toLowerCase()]?.[0]?.id, firstFiles[0].id);
    assert.deepEqual(
      Object.keys(attachmentsByProject[PROJECT.toLowerCase()]?.[0] ?? {}).sort(),
      ['id', 'name', 'size', 'type'],
      'only attachment references and display metadata are stored',
    );

    await pickWorkspace('dsh-ra-ui-other');
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length === 1", 8000);
    await sleep(180);
    assert.deepEqual(
      (await visibleAttachmentDrafts()).map((item) => item.id),
      [otherFiles[0].id],
      'switching workspaces restores the other workspace attachment',
    );
    await pickWorkspace('dsh-ra-ui-test');
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length >= 13", 8000);
    await sleep(180);
    assert.deepEqual(
      (await visibleAttachmentDrafts()).map((item) => item.id),
      [firstFiles[0].id],
      'switching back restores the first workspace attachment',
    );
    await pickWorkspace('dsh-ra-ui-other');
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length === 1", 8000);
    await sleep(180);

    // Workspace switching shows immediate feedback while the Host request is
    // pending: target label/draft appear, the old canvas fades and locks, then
    // the new canvas fades in after the response.
    await evaluate(`(() => {
      const nativeFetch = window.fetch.bind(window);
      window.__raWorkspaceFetch = nativeFetch;
      window.__raWorkspaceHeld = false;
      window.fetch = (...args) => {
        const [url] = args;
        if (String(url).includes('/api/router/state?')) {
          window.__raWorkspaceHeld = true;
          return new Promise((resolve) => {
            const held = window.__raHeldWorkspaceFetches ?? [];
            held.push(() => resolve(nativeFetch(...args)));
            window.__raHeldWorkspaceFetches = held;
            window.__raReleaseWorkspace = () => {
              window.fetch = window.__raWorkspaceFetch;
              for (const release of window.__raHeldWorkspaceFetches ?? []) release();
              window.__raHeldWorkspaceFetches = [];
            };
          });
        }
        return nativeFetch(...args);
      };
    })()`);
    await pickWorkspace('dsh-ra-ui-test');
    await waitFor(
      evaluate,
      "!!document.querySelector('[data-project-transition]') && window.__raWorkspaceHeld === true",
      2500,
    );
    await sleep(320);
    const transitioning = await evaluate(`(() => {
      const overlay = document.querySelector('[data-project-transition]');
      const stage = document.querySelector('.dra-stage');
      const input = document.querySelector('[data-composer-input]');
      const style = stage ? getComputedStyle(stage) : null;
      const spinner = overlay?.querySelector('.dra-spin');
      const track = overlay?.querySelector('.dra-project-transition-track i');
      const card = overlay?.querySelector('.dra-project-transition-card');
      return {
        text: overlay?.innerText ?? '',
        selectValue: document.querySelector('.dra-project .dra-select-value')?.textContent ?? '',
        draft: input?.value ?? '',
        inputDisabled: Boolean(input?.disabled),
        stageSwitching: stage?.dataset.switching ?? '',
        inert: Boolean(stage?.hasAttribute('inert')),
        pointerEvents: style?.pointerEvents ?? '',
        opacity: Number(style?.opacity ?? 1),
        spinnerAnimation: spinner ? getComputedStyle(spinner).animationName : '',
        trackAnimation: track ? getComputedStyle(track).animationName : '',
        cardAnimation: card ? getComputedStyle(card).animationName : '',
        proposals: document.querySelectorAll('.dra-proposal').length,
        selected: Boolean(document.querySelector('.dra-node[data-selected="true"]')),
        detail: Boolean(document.querySelector('.dra-detail')),
        files: [...document.querySelectorAll('.dra-composer-files .dra-file-chip[data-file-id]')].map((chip) => chip.dataset.fileId),
      };
    })()`);
    assert.match(transitioning.text, /正在切换到/);
    assert.match(transitioning.text, /dsh-ra-ui-test/);
    assert.equal(transitioning.selectValue, 'dsh-ra-ui-test', 'the workspace label updates immediately');
    assert.equal(transitioning.draft, seedTask, 'the target workspace draft appears immediately');
    assert.deepEqual(transitioning.files, [firstFiles[0].id], 'the target workspace attachments appear immediately');
    assert.equal(transitioning.inputDisabled, true, 'the composer is locked while the workspace loads');
    assert.equal(transitioning.stageSwitching, 'true');
    assert.equal(transitioning.inert, true, 'the old canvas cannot receive keyboard focus');
    assert.equal(transitioning.pointerEvents, 'none');
    assert.ok(transitioning.opacity < 0.3, `the old canvas fades during load, got ${transitioning.opacity}`);
    assert.match(transitioning.spinnerAnimation, /dra-spin/);
    assert.match(transitioning.trackAnimation, /dra-project-sweep/);
    assert.match(transitioning.cardAnimation, /dra-transition-card-in/);
    assert.equal(transitioning.proposals, 0, 'old workspace proposals are hidden while switching');
    assert.equal(transitioning.selected, false);
    assert.equal(transitioning.detail, false);
    await screenshot('19-workspace-switching');
    const staleNodePoint = await evaluate(`(() => {
      const rect = document.querySelector('.dra-node')?.getBoundingClientRect();
      return rect ? { x: rect.x + Math.min(24, rect.width / 2), y: rect.y + Math.min(20, rect.height / 2) } : null;
    })()`);
    assert.ok(staleNodePoint, 'the previous canvas is still visible behind the loading state');
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: staleNodePoint.x, y: staleNodePoint.y, button: 'left', buttons: 1, clickCount: 1 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: staleNodePoint.x, y: staleNodePoint.y, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(120);
    assert.equal(
      await evaluate("Boolean(document.querySelector('.dra-detail'))"),
      false,
      'the previous canvas cannot be operated while the workspace loads',
    );
    await evaluate("window.__raReleaseWorkspace?.()");
    await waitFor(evaluate, "!document.querySelector('[data-project-transition]')", 6000);
    await waitFor(evaluate, "document.querySelectorAll('.dra-node').length >= 13", 8000);
    await sleep(350);
    const switched = await evaluate(`(() => {
      const stage = document.querySelector('.dra-stage');
      const input = document.querySelector('[data-composer-input]');
      const style = stage ? getComputedStyle(stage) : null;
      return {
        overlay: Boolean(document.querySelector('[data-project-transition]')),
        selectValue: document.querySelector('.dra-project .dra-select-value')?.textContent ?? '',
        draft: input?.value ?? '',
        inputDisabled: Boolean(input?.disabled),
        stageSwitching: stage?.dataset.switching ?? '',
        inert: Boolean(stage?.hasAttribute('inert')),
        opacity: Number(style?.opacity ?? 1),
        animation: style?.animationName ?? '',
        animationDuration: style?.animationDuration ?? '',
        pointerEvents: style?.pointerEvents ?? '',
        files: [...document.querySelectorAll('.dra-composer-files .dra-file-chip[data-file-id]')].map((chip) => chip.dataset.fileId),
      };
    })()`);
    assert.equal(switched.overlay, false);
    assert.equal(switched.selectValue, 'dsh-ra-ui-test');
    assert.equal(switched.draft, seedTask);
    assert.deepEqual(switched.files, [firstFiles[0].id]);
    assert.equal(switched.inputDisabled, false);
    assert.equal(switched.stageSwitching, 'false');
    assert.equal(switched.inert, false);
    assert.ok(switched.opacity > 0.95);
    assert.match(switched.animation, /dra-stage-in/, 'the new canvas fades in after loading');
    assert.notEqual(switched.animationDuration, '0s');
    assert.equal(switched.pointerEvents, 'auto');

    // Turn collapse state is remembered per workspace when the panel unmounts.
    await waitFor(evaluate, "document.querySelectorAll('.dra-turn').length > 0", 5000);
    const collapseTarget = await evaluate(`(() => {
      const nodes = [...document.querySelectorAll('.dra-node')];
      const node = nodes.find((item) => {
        const id = item.dataset.sessionId;
        return id && [...document.querySelectorAll('.dra-turn')].some((turn) => turn.dataset.sessionId === id);
      });
      const id = node?.dataset.sessionId ?? '';
      return {
        id,
        title: node?.querySelector('.dra-node-title')?.textContent ?? '',
        sessionTurns: [...document.querySelectorAll('.dra-turn')].filter((turn) => turn.dataset.sessionId === id).length,
        totalTurns: document.querySelectorAll('.dra-turn').length,
      };
    })()`);
    assert.ok(collapseTarget.id && collapseTarget.sessionTurns > 0, 'a turn-bearing Session is available');
    assert.ok(collapseTarget.totalTurns > collapseTarget.sessionTurns, 'other Sessions stay expanded for comparison');
    await evaluate(`(() => {
      const node = [...document.querySelectorAll('.dra-node')]
        .find((item) => item.dataset.sessionId === ${JSON.stringify(collapseTarget.id)});
      node?.querySelector('[data-node-turn-toggle]')?.click();
    })()`);
    await waitFor(
      evaluate,
      `document.querySelectorAll('.dra-turn').length === ${collapseTarget.totalTurns - collapseTarget.sessionTurns}`,
      3000,
    );
    const singleCollapsed = await evaluate(`(() => {
      const stored = JSON.parse(localStorage.getItem('dsh-router-agent:collapsed-turns:v1') || 'null');
      const node = [...document.querySelectorAll('.dra-node')]
        .find((item) => item.dataset.sessionId === ${JSON.stringify(collapseTarget.id)});
      return {
        storedLists: Object.values(stored?.projects ?? {}),
        toggleLabel: node?.querySelector('[data-node-turn-toggle]')?.getAttribute('aria-label') ?? '',
        collapsedState: node?.dataset.turnsCollapsed ?? '',
        globalLabel: document.querySelector('[data-collapse-turns]')?.getAttribute('aria-label') ?? '',
      };
    })()`);
    assert.ok(
      singleCollapsed.storedLists.some((ids) => Array.isArray(ids) && ids.includes(collapseTarget.id)),
      'collapsing one Session stores its id under the workspace',
    );
    assert.equal(singleCollapsed.toggleLabel, '展开轮次');
    assert.equal(singleCollapsed.collapsedState, 'true');
    assert.equal(singleCollapsed.globalLabel, '收起全部轮次', 'the all-turns toggle reflects a partial collapse');

    const leftPanel = await evaluate(`(() => {
      const target = [...document.querySelectorAll('button, [role="button"], [role="tab"], a')]
        .find((item) => (item.getAttribute('aria-label') || item.textContent || '').trim() === '插件');
      if (!target) return false;
      target.click();
      return true;
    })()`);
    assert.equal(leftPanel, true, 'can navigate away from the Router panel');
    await waitFor(evaluate, "!document.querySelector('.dra')", 5000);
    const returned = await evaluate(`(() => {
      const target = [...document.querySelectorAll('button, [role="button"], [role="tab"], a')]
        .find((item) => (item.getAttribute('aria-label') || item.textContent || '').trim() === 'Router');
      if (!target) return false;
      target.click();
      return true;
    })()`);
    assert.equal(returned, true, 'can return to the Router panel');
    await waitFor(evaluate, "!!document.querySelector('[data-composer-input]')", 10000);
    await waitFor(evaluate, "(document.querySelector('.dra-project .dra-select-value')?.textContent ?? '').startsWith('dsh-ra-ui-')", 10000);
    await sleep(200);
    const reopenedDraftState = await evaluate(`(() => ({
      workspace: document.querySelector('.dra-project .dra-select-value')?.textContent ?? '',
      text: document.querySelector('[data-composer-input]')?.value ?? '',
    }))()`);
    assert.ok(['dsh-ra-ui-test', 'dsh-ra-ui-other'].includes(reopenedDraftState.workspace));
    assert.equal(
      reopenedDraftState.text,
      reopenedDraftState.workspace === 'dsh-ra-ui-other' ? otherDraft : seedTask,
      'reopening the panel restores the draft of its selected workspace',
    );
    const reopenedFiles = await visibleAttachmentDrafts();
    const expectedReopenedFiles = reopenedDraftState.workspace === 'dsh-ra-ui-other' ? otherFiles : firstFiles;
    assert.deepEqual(
      reopenedFiles.map((item) => item.id),
      expectedReopenedFiles.map((item) => item.id),
      'reopening the panel restores the attachments of its selected workspace',
    );

    if (reopenedDraftState.workspace !== 'dsh-ra-ui-test') {
      await pickWorkspace('dsh-ra-ui-test');
      await waitFor(
        evaluate,
        "!document.querySelector('[data-project-transition]') && (document.querySelector('.dra-project .dra-select-value')?.textContent ?? '') === 'dsh-ra-ui-test'",
        8000,
      );
      await waitFor(evaluate, "document.querySelectorAll('.dra-node').length >= 13", 8000);
    }
    await waitFor(evaluate, `(() => {
      const node = [...document.querySelectorAll('.dra-node')]
        .find((item) => item.dataset.sessionId === ${JSON.stringify(collapseTarget.id)});
      return !!node?.querySelector('[data-node-turn-toggle]');
    })()`, 6000);
    const restoredCollapse = await evaluate(`(() => {
      const node = [...document.querySelectorAll('.dra-node')]
        .find((item) => item.dataset.sessionId === ${JSON.stringify(collapseTarget.id)});
      return {
        toggleLabel: node?.querySelector('[data-node-turn-toggle]')?.getAttribute('aria-label') ?? '',
        collapsedState: node?.dataset.turnsCollapsed ?? '',
        sessionTurns: [...document.querySelectorAll('.dra-turn')].filter((turn) => turn.dataset.sessionId === ${JSON.stringify(collapseTarget.id)}).length,
        totalTurns: document.querySelectorAll('.dra-turn').length,
        globalLabel: document.querySelector('[data-collapse-turns]')?.getAttribute('aria-label') ?? '',
      };
    })()`);
    assert.equal(restoredCollapse.toggleLabel, '展开轮次', 'reopening restores a manually collapsed Session');
    assert.equal(restoredCollapse.collapsedState, 'true');
    assert.equal(restoredCollapse.sessionTurns, 0);
    assert.equal(restoredCollapse.totalTurns, collapseTarget.totalTurns - collapseTarget.sessionTurns);
    assert.equal(restoredCollapse.globalLabel, '收起全部轮次');

    const expectedTurnSessions = await evaluate(`[...document.querySelectorAll('.dra-node')]
      .filter((node) => node.querySelector('[data-node-turn-toggle]'))
      .map((node) => node.dataset.sessionId)`);
    await evaluate("document.querySelector('[data-collapse-turns]')?.click()");
    await waitFor(evaluate, "document.querySelectorAll('.dra-turn').length === 0", 3000);
    const allCollapsedState = await evaluate(`(() => {
      const stored = JSON.parse(localStorage.getItem('dsh-router-agent:collapsed-turns:v1') || 'null');
      return {
        globalLabel: document.querySelector('[data-collapse-turns]')?.getAttribute('aria-label') ?? '',
        storedLists: Object.values(stored?.projects ?? {}),
      };
    })()`);
    assert.equal(allCollapsedState.globalLabel, '展开全部轮次');
    assert.ok(
      allCollapsedState.storedLists.some((ids) => Array.isArray(ids) && expectedTurnSessions.every((id) => ids.includes(id))),
      'collapse-all stores every Session with turns',
    );

    const leftAgain = await evaluate(`(() => {
      const target = [...document.querySelectorAll('button, [role="button"], [role="tab"], a')]
        .find((item) => (item.getAttribute('aria-label') || item.textContent || '').trim() === '插件');
      if (!target) return false;
      target.click();
      return true;
    })()`);
    assert.equal(leftAgain, true, 'can leave the Router panel again');
    await waitFor(evaluate, "!document.querySelector('.dra')", 5000);
    const returnedAgain = await evaluate(`(() => {
      const target = [...document.querySelectorAll('button, [role="button"], [role="tab"], a')]
        .find((item) => (item.getAttribute('aria-label') || item.textContent || '').trim() === 'Router');
      if (!target) return false;
      target.click();
      return true;
    })()`);
    assert.equal(returnedAgain, true, 'can return to the Router panel again');
    await waitFor(evaluate, "!!document.querySelector('[data-composer-input]')", 10000);
    await waitFor(evaluate, "(document.querySelector('.dra-project .dra-select-value')?.textContent ?? '').startsWith('dsh-ra-ui-')", 10000);
    await sleep(200);
    const reopenedAgain = await evaluate("document.querySelector('.dra-project .dra-select-value')?.textContent ?? ''");
    assert.ok(['dsh-ra-ui-test', 'dsh-ra-ui-other'].includes(reopenedAgain));
    if (reopenedAgain !== 'dsh-ra-ui-test') {
      await pickWorkspace('dsh-ra-ui-test');
      await waitFor(
        evaluate,
        "!document.querySelector('[data-project-transition]') && (document.querySelector('.dra-project .dra-select-value')?.textContent ?? '') === 'dsh-ra-ui-test'",
        8000,
      );
      await waitFor(evaluate, "document.querySelectorAll('.dra-node').length >= 13", 8000);
    }
    await waitFor(evaluate, "!!document.querySelector('[data-collapse-turns]')", 6000);
    const restoredAll = await evaluate(`(() => ({
      turns: document.querySelectorAll('.dra-turn').length,
      globalLabel: document.querySelector('[data-collapse-turns]')?.getAttribute('aria-label') ?? '',
      workspace: document.querySelector('.dra-project .dra-select-value')?.textContent ?? '',
    }))()`);
    assert.equal(restoredAll.workspace, 'dsh-ra-ui-test');
    assert.equal(restoredAll.turns, 0, 'reopening restores the all-collapsed state');
    assert.equal(restoredAll.globalLabel, '展开全部轮次');
    await evaluate("document.querySelector('[data-collapse-turns]')?.click()");
    await waitFor(evaluate, "document.querySelectorAll('.dra-turn').length > 0", 4000);
    assert.equal(await evaluate("document.querySelector('[data-collapse-turns]')?.getAttribute('aria-label')"), '收起全部轮次');
    const collapsedAfterExpand = await evaluate(`(() => {
      const raw = localStorage.getItem('dsh-router-agent:collapsed-turns:v1');
      if (!raw) return null;
      try {
        const lists = Object.values(JSON.parse(raw)?.projects ?? {});
        return lists.some((ids) => Array.isArray(ids) && ids.includes(${JSON.stringify(collapseTarget.id)}));
      } catch { return null; }
    })()`);
    assert.notEqual(collapsedAfterExpand, true, 'expanding all clears the stored collapsed state');

    assert.deepEqual(errors, [], `console errors: ${JSON.stringify(errors)}`);
    console.log('UI acceptance passed');
    console.log(`screenshots: ${SHOTS}`);
  } catch (error) {
    failed = true;
    console.error(error);
    if (browser?.errors?.length) console.error('browser console errors:', browser.errors);
    process.exitCode = 1;
  } finally {
    try {
      browser.ws.close();
    } catch {}
    killPort(browser.debugPort);
    killPort(server.port);
    killTree(browser.proc);
    killTree(server.proc);
    if (!failed) await sleep(200);
  }
}

function killPort(port) {
  try {
    const out = execFileSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique`,
    ], { encoding: 'utf8', windowsHide: true });
    for (const pid of out.split(/\s+/).filter(Boolean)) {
      try {
        execFileSync('taskkill.exe', ['/PID', pid, '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } catch {}
    }
  } catch {}
}

function killStrayUiServers() {
  try {
    execFileSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*--profile ui --no-open*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
    ], { stdio: 'ignore', windowsHide: true });
  } catch {}
}

function killTree(proc) {
  if (!proc?.pid) return;
  try {
    execFileSync('taskkill.exe', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } catch {
    try {
      proc.kill();
    } catch {}
  }
}

async function waitFor(evaluate, expression, timeout) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await sleep(200);
  }
  throw new Error(`timed out waiting for: ${expression}`);
}

await main();
