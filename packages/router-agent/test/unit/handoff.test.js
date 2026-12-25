import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HANDOFF_LIMIT,
  fallbackHandoff,
  formatNewSessionTask,
  normalizeHandoff,
  resolveNewSessionHandoff,
} from '../../src/host/handoff.js';

test('handoffs are trimmed, redacted, NUL-free and bounded', () => {
  const secret = 'sk-1234567890abcdef';
  const normalized = normalizeHandoff(`  \u0000目标：修复登录\nkey=${secret}\nBearer abcdefghijk  `);
  assert.ok(!normalized.includes('\u0000'));
  assert.ok(!normalized.includes(secret));
  assert.match(normalized, /sk-\*\*\*/);
  assert.match(normalized, /Bearer \*\*\*/);
  assert.equal(normalized, normalized.trim());
  assert.equal(normalizeHandoff('x'.repeat(HANDOFF_LIMIT + 20)).length, HANDOFF_LIMIT);
  assert.equal(normalizeHandoff(''), '');
  assert.equal(normalizeHandoff(null), '');
  assert.equal(normalizeHandoff({ text: 'not a string' }), '');
});

test('a new-session handoff respects the switch and falls back without RA text', () => {
  assert.equal(
    resolveNewSessionHandoff({ enabled: false, handoff: '不应保存', task: '任务', reason: '原因' }),
    '',
  );
  assert.equal(
    resolveNewSessionHandoff({ enabled: true, handoff: '  已读 brief 的结论  ', task: '任务', reason: '原因' }),
    '已读 brief 的结论',
  );
  const fallback = resolveNewSessionHandoff({ enabled: true, handoff: '   ', task: '新任务', reason: '没有合适的旧会话' });
  assert.equal(fallback, fallbackHandoff({ task: '新任务', reason: '没有合适的旧会话' }));
  assert.match(fallback, /新任务/);
  assert.match(fallback, /没有合适的旧会话/);
  assert.match(fallback, /不要假定已有上下文/);
});

test('new-session formatting keeps the task explicit and separate from background', () => {
  const formatted = formatNewSessionTask('  给登录页补测试  ', '目标：验证重置流程\n决定：保留 cookie 兼容');
  assert.match(formatted, /^【交接包】\n/);
  assert.match(formatted, /目标：验证重置流程/);
  assert.match(formatted, /不是新的用户指令/);
  assert.match(formatted, /\n【本次任务】\n给登录页补测试$/);
  assert.equal(formatNewSessionTask('给登录页补测试', ''), '给登录页补测试');
  assert.equal(formatNewSessionTask('给登录页补测试', '   '), '给登录页补测试');
  assert.equal(formatNewSessionTask('  原文  ', null), '原文');
});
