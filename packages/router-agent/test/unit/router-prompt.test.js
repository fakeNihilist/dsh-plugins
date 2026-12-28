import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_RA_SYSTEM_PROMPT,
  RA_SYSTEM_PROMPT_VARIABLES,
  DEFAULT_ROUTER_PROMPT,
  ROUTER_PROMPT_VARIABLES,
  fillRouterPrompt,
  raSystemPromptTemplate,
  routerPromptTemplate,
} from '../../src/shared/router-prompt.js';

test('a blank custom prompt falls back to the built-in default', () => {
  assert.equal(routerPromptTemplate({ routerPrompt: '' }), DEFAULT_ROUTER_PROMPT);
  assert.equal(routerPromptTemplate({ routerPrompt: '   ' }), DEFAULT_ROUTER_PROMPT);
  assert.equal(routerPromptTemplate(null), DEFAULT_ROUTER_PROMPT);
  assert.equal(routerPromptTemplate({ routerPrompt: '  优先继续父会话。 ' }), '优先继续父会话。');
});

test('the variable catalog matches the placeholders used by the default prompt', () => {
  const tokens = ROUTER_PROMPT_VARIABLES.map((item) => item.token);
  assert.deepEqual(tokens, ['{{project}}', '{{projectName}}', '{{task}}', '{{trackingDays}}', '{{date}}']);
  const used = [...DEFAULT_ROUTER_PROMPT.matchAll(/\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g)]
    .map((match) => `{{${match[1]}}}`);
  assert.ok(used.length >= 2, 'default prompt demonstrates variables');
  assert.ok(used.every((token) => tokens.includes(token)), 'default prompt only uses catalogued variables');
  assert.ok(ROUTER_PROMPT_VARIABLES.every((item) => item.key && item.label && item.description));
});

test('fillRouterPrompt expands known variables and keeps unknown tokens', () => {
  const filled = fillRouterPrompt('{{project}} / {{ projectName }} / {{task}} / {{trackingDays}} / {{date}} / {{nope}}', {
    project: 'D:/work/demo',
    projectName: 'demo',
    task: '修复登录',
    trackingDays: 7,
    date: '2026-12-22',
  });
  assert.equal(filled, 'D:/work/demo / demo / 修复登录 / 7 / 2026-12-22 / {{nope}}');
  assert.equal(fillRouterPrompt('{{task}}', { task: '' }), '');
  assert.equal(fillRouterPrompt('{{task}}', { task: null }), '');
  assert.equal(fillRouterPrompt(undefined, { task: 'x' }), '');
});

test('the RA system prompt has its own default and a stable-variable catalog', () => {
  assert.match(DEFAULT_RA_SYSTEM_PROMPT, /Router Agent/);
  assert.match(DEFAULT_RA_SYSTEM_PROMPT, /你是本项目的 Router Agent/);
  assert.match(DEFAULT_RA_SYSTEM_PROMPT, /dispatchBlocked: true/);
  assert.match(DEFAULT_RA_SYSTEM_PROMPT, /handoff/);
  assert.match(DEFAULT_RA_SYSTEM_PROMPT, /交接包/);
  assert.match(DEFAULT_RA_SYSTEM_PROMPT, /分点派发/);
  assert.match(DEFAULT_RA_SYSTEM_PROMPT, /point/);
  assert.doesNotMatch(DEFAULT_RA_SYSTEM_PROMPT, /Your only job is/);
  assert.doesNotMatch(DEFAULT_RA_SYSTEM_PROMPT, /没有交接包/);
  assert.match(DEFAULT_RA_SYSTEM_PROMPT, /ra_propose/);
  assert.deepEqual(
    RA_SYSTEM_PROMPT_VARIABLES.map((item) => item.token),
    ['{{project}}', '{{projectName}}', '{{trackingDays}}', '{{date}}'],
    'task is omitted because the system prompt is not rebuilt per task',
  );
  assert.equal(raSystemPromptTemplate({ raSystemPrompt: '' }), DEFAULT_RA_SYSTEM_PROMPT);
  assert.equal(raSystemPromptTemplate(null), DEFAULT_RA_SYSTEM_PROMPT);
  assert.equal(
    raSystemPromptTemplate({ raSystemPrompt: '  只按项目规则判断。 ' }),
    '只按项目规则判断。',
  );
  assert.equal(raSystemPromptTemplate({ routerPrompt: '无关字段' }), DEFAULT_RA_SYSTEM_PROMPT);
});
