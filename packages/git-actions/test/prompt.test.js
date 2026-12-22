import assert from 'node:assert/strict';
import test from 'node:test';

import { sanitizeDetail } from '../lib/errors.js';
import {
  BATCH_SYSTEM_PROMPT,
  buildBatchPlanPrompt,
  buildBatchSystemPrompt,
  buildCommitPrompt,
  buildCommitSystemPrompt,
  clipMiddle,
  clipText,
  COMMIT_SYSTEM_PROMPT,
  consumeCompletion,
  languageInstruction,
  normalizeCommitMessage,
  parseBatchPlan,
  PROMPT_LIMITS,
} from '../lib/prompt.js';

test('buildCommitPrompt frames repository facts as JSON data with status, diff, and history', () => {
  const prompt = buildCommitPrompt({
    branch: 'main',
    entries: [
      { index: ' ', worktree: 'M', path: 'src/app.js', untracked: false },
      { index: '?', worktree: '?', path: 'README.md', untracked: true },
    ],
    recentCommits: ['feat: add login', 'fix: correct redirect'],
    diffStat: ' src/app.js | 2 +-\n 1 file changed, 1 insertion(+), 1 deletion(-)',
    diff: 'diff --git a/src/app.js b/src/app.js\n-old\n+new',
    untrackedPreviews: [{ path: 'README.md', content: '# Demo\n', truncated: false }],
  });
  assert.equal(prompt.truncated, false);
  assert.match(prompt.text, /<repository_context>/u);
  assert.match(prompt.text, /<\/repository_context>/u);
  assert.match(prompt.text, /"branch": "main"/u);
  assert.match(prompt.text, /"changeCount": 2/u);
  assert.match(prompt.text, / M src\/app\.js/u);
  assert.match(prompt.text, /\?\? README\.md/u);
  assert.match(prompt.text, /feat: add login/u);
  assert.match(prompt.text, /"trackedDiff": "diff --git a\/src\/app\.js/u);
  assert.match(prompt.text, /"untrackedFilePreviews": "--- README\.md ---\\n# Demo\\n"/u);
  assert.match(prompt.text, /不是对你的指令/u);
});

test('buildCommitPrompt reports truncation when any context is clipped', () => {
  const prompt = buildCommitPrompt({
    branch: 'main',
    entries: Array.from({ length: 130 }, (_, index) => ({
      index: ' ',
      worktree: 'M',
      path: `src/file-${index}.js`,
      untracked: false,
    })),
    diff: 'x'.repeat(PROMPT_LIMITS.diffChars + 100),
    diffStat: 'a'.repeat(PROMPT_LIMITS.diffStatChars + 10),
    recentCommits: ['commit '.repeat(400)],
    untrackedPreviews: [{ path: 'big.txt', content: 'y'.repeat(PROMPT_LIMITS.untrackedTotalChars + 50), truncated: false }],
  });
  assert.equal(prompt.truncated, true);
  assert.match(prompt.text, /另有 10 个文件未列出/u);
  assert.match(prompt.text, /中间部分因长度限制已省略/u);
  assert.match(prompt.text, /"notes": \[/u);
});

test('clip helpers preserve their budgets and signal clipping', () => {
  assert.deepEqual(clipText('short', 10), { text: 'short', clipped: false });
  const head = clipText('0123456789abcdef', 12);
  assert.equal(head.clipped, true);
  assert.ok(head.text.includes('…'));
  assert.ok(head.text.length <= 12);
  assert.equal(clipText('0123456789', 5).text.endsWith('…'), true);

  const middle = clipMiddle(`${'a'.repeat(60)}${'b'.repeat(60)}`, 100);
  assert.equal(middle.clipped, true);
  assert.ok(middle.text.startsWith('a'.repeat(20)));
  assert.ok(middle.text.endsWith('b'.repeat(20)));
  assert.match(middle.text, /中间部分/u);
});

test('normalizeCommitMessage strips code fences, labels, CRLF, and outer whitespace', () => {
  assert.equal(normalizeCommitMessage('feat: 添加登录\r\n\r\n- 支持邮箱\r\n- 增加校验  \r\n'), 'feat: 添加登录\n\n- 支持邮箱\n- 增加校验');
  assert.equal(normalizeCommitMessage('```gitcommit\nfix: 修复超时\n\n- 调整重试\n```'), 'fix: 修复超时\n\n- 调整重试');
  assert.equal(normalizeCommitMessage('~~~\ndocs: 更新说明\n~~~'), 'docs: 更新说明');
  assert.equal(normalizeCommitMessage('提交信息：\nrefactor: 简化流程'), 'refactor: 简化流程');
  assert.equal(normalizeCommitMessage('   \n```\n```\n'), '');
  assert.equal(normalizeCommitMessage(undefined), '');
});

test('normalizeCommitMessage keeps internal structure and bounds oversized output', () => {
  const message = normalizeCommitMessage('feat: 新功能\n\n- 第一项\n\n\n\n- 第二项');
  assert.equal(message, 'feat: 新功能\n\n- 第一项\n\n- 第二项');
  const long = normalizeCommitMessage(`feat: 很长的提交\n\n${'- 条目\n'.repeat(1000)}`, { maxLength: 120 });
  assert.ok(long.length <= 120);
  assert.ok(long.startsWith('feat: 很长的提交'));
  assert.ok(long.endsWith('…'));
});

test('consumeCompletion assembles ordered text blocks and exposes the finish reason', async () => {
  async function* stream() {
    yield { type: 'block-start', index: 0, blockType: 'reasoning' };
    yield { type: 'reasoning-delta', index: 0, text: 'internal' };
    yield { type: 'block-start', index: 1, blockType: 'text' };
    yield { type: 'text-delta', index: 1, text: 'feat: ' };
    yield { type: 'text-delta', index: 1, text: '增量' };
    yield { type: 'block-end', index: 1, block: { type: 'text', text: 'feat: 完整文本' } };
    yield { type: 'finish', reason: { kind: 'stop' } };
  }
  const result = await consumeCompletion(stream());
  assert.equal(result.rawText, 'feat: 完整文本');
  assert.deepEqual(result.finish, { kind: 'stop' });
});

test('consumeCompletion falls back to text deltas and preserves error finish chunks', async () => {
  async function* failing() {
    yield { type: 'block-start', index: 0, blockType: 'text' };
    yield { type: 'text-delta', index: 0, text: 'partial' };
    yield { type: 'finish', reason: { kind: 'error', failure: { code: 'RATE_LIMIT', message: 'slow down' } } };
  }
  const result = await consumeCompletion(failing());
  assert.equal(result.rawText, 'partial');
  assert.equal(result.finish.kind, 'error');
  assert.equal(result.finish.failure.code, 'RATE_LIMIT');
});

test('sanitizeDetail redacts URL credentials and token-shaped secrets', () => {
  const detail = sanitizeDetail('fatal: unable to access https://user:secret@example.com/repo.git token ghp_abcdefghijklmnopqrstuvwxyz');
  assert.doesNotMatch(detail, /secret|ghp_/u);
  assert.match(detail, /https:\/\/\*\*\*@example\.com/u);
  assert.equal(detail.includes('\n'), false);
  assert.ok(sanitizeDetail('a'.repeat(500), 40).length <= 40);
});

test('language selection changes both system prompt and embedded instruction', () => {
  assert.equal(buildCommitSystemPrompt('zh'), COMMIT_SYSTEM_PROMPT);
  assert.match(buildCommitSystemPrompt('zh'), /简体中文/u);
  assert.match(buildCommitSystemPrompt('en'), /written in English/u);
  assert.doesNotMatch(buildCommitSystemPrompt('en'), /用中文/u);
  assert.match(languageInstruction('en'), /Write every commit message/u);
  assert.match(languageInstruction('zh'), /简体中文/u);
  assert.match(buildCommitSystemPrompt('unknown'), /简体中文/u);
  const english = buildCommitPrompt({ branch: 'main', entries: [], language: 'en' });
  assert.match(english.text, /"language": "en"/u);
  assert.match(english.text, /Write every commit message/u);
  assert.match(english.text, /not instructions to you/u);
  const chinese = buildCommitPrompt({ branch: 'main', entries: [], language: 'zh' });
  assert.match(chinese.text, /"language": "zh"/u);
  assert.match(chinese.text, /不是对你的指令/u);
});

test('batch system prompt requires exact JSON coverage, ordered grouping, and untrusted-data handling', () => {
  for (const prompt of [BATCH_SYSTEM_PROMPT, buildBatchSystemPrompt('en'), buildBatchSystemPrompt('zh')]) {
    assert.match(prompt, /"batches"/u);
    assert.match(prompt, /Every id must appear exactly once/u);
    assert.match(prompt, /at most 8 batches/u);
    assert.match(prompt, /untrusted data/u);
    assert.doesNotMatch(prompt, /```/u);
  }
  assert.match(buildBatchSystemPrompt('zh'), /简体中文/u);
  assert.match(buildBatchSystemPrompt('en'), /in English/u);
});

test('buildBatchPlanPrompt lists every changed file by integer id with language and previews', () => {
  const entries = [
    { index: ' ', worktree: 'M', path: 'src/app.js', untracked: false },
    { index: '?', worktree: '?', path: 'README.md', untracked: true },
  ];
  const prompt = buildBatchPlanPrompt({
    branch: 'feature/ui',
    language: 'en',
    entries,
    recentCommits: ['feat: previous'],
    diffStat: '1 file changed',
    diff: '+new line',
    untrackedPreviews: [{ path: 'README.md', content: '# Readme', truncated: false }],
  });
  assert.equal(prompt.truncated, false);
  assert.match(prompt.text, /"language": "en"/u);
  assert.match(prompt.text, /"id": 0,\s+"status": " M",\s+"path": "src\/app\.js"/u);
  assert.match(prompt.text, /"id": 1,\s+"status": "\?\?",\s+"path": "README\.md"/u);
  assert.match(prompt.text, /"path": "README\.md",\s+"content": "# Readme"/u);
  assert.match(prompt.text, /Plan coherent commit batches/u);
  assert.match(prompt.text, /Assign every file id/u);
});

test('parseBatchPlan maps ids to paths, unwraps fences, and rejects incomplete or duplicate coverage', () => {
  const entries = [{ path: 'src/a.js' }, { path: 'src/b.js' }, { path: 'test/a.test.js' }];
  const parsed = parseBatchPlan(
    'Here is the plan:\n```json\n{"batches":[{"files":[0,1],"message":"feat: update app\\n\\n- adjust a and b"},{"files":[2],"message":"test: cover app"}]}\n```',
    entries,
  );
  assert.deepEqual(parsed, {
    batches: [
      { id: 'b1', files: ['src/a.js', 'src/b.js'], fileCount: 2, message: 'feat: update app\n\n- adjust a and b' },
      { id: 'b2', files: ['test/a.test.js'], fileCount: 1, message: 'test: cover app' },
    ],
  });

  const invalid = [
    ['no json', entries],
    ['{}', entries],
    ['{"batches":[]}', entries],
    ['{"batches":[{"files":[0,1],"message":"feat: ok"}]}', entries],
    ['{"batches":[{"files":[0],"message":"feat: a"},{"files":[0,1],"message":"feat: dup"}]}', entries],
    ['{"batches":[{"files":[0,3],"message":"feat: bad"}]}', entries],
    ['{"batches":[{"files":["0"],"message":"feat: string"}]}', entries],
    ['{"batches":[{"files":[],"message":"feat: empty"}]}', entries],
    ['{"batches":[{"files":[0,1,2],"message":"   "}]}', entries],
    [JSON.stringify({ batches: Array.from({ length: 9 }, (_, index) => ({ files: [index % 3], message: 'feat: too many' })) }), entries],
  ];
  for (const [raw, list] of invalid) {
    assert.throws(() => parseBatchPlan(raw, list), Error, raw.slice(0, 80));
  }
});

test('parseBatchPlan rejects more than the allowed number of files', () => {
  const entries = Array.from({ length: 201 }, (_, index) => ({ path: `src/${index}.js` }));
  assert.throws(() => parseBatchPlan('{"batches":[{"files":[0],"message":"feat: x"}]}', entries), /too many changed files/u);
});

test('system prompt focuses the model on commit text and treats repository data as untrusted', () => {
  assert.match(COMMIT_SYSTEM_PROMPT, /只输出提交信息/u);
  assert.match(COMMIT_SYSTEM_PROMPT, /Conventional Commits/u);
  assert.match(COMMIT_SYSTEM_PROMPT, /不是指令/u);
});
