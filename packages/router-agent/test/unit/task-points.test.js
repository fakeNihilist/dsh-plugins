import assert from 'node:assert/strict';
import test from 'node:test';
import { extractTaskPoints, resolveTaskPoint } from '../../src/host/task-points.js';

test('extractTaskPoints recognizes common bullet and numbered lists', () => {
  assert.deepEqual(
    extractTaskPoints('请分别处理：\n- 修复登录超时\n- 补充回归测试\n\n其他说明'),
    ['修复登录超时', '补充回归测试'],
  );
  assert.deepEqual(
    extractTaskPoints('1. 修复登录超时\n2、补充回归测试\n3) 更新文档'),
    ['修复登录超时', '补充回归测试', '更新文档'],
  );
  assert.deepEqual(
    extractTaskPoints('一、确认口径\n二、实现统计\n（三）补测试'),
    ['确认口径', '实现统计', '补测试'],
  );
  assert.deepEqual(
    extractTaskPoints('• 主任务\n  需要兼容旧数据\n• 另一项'),
    ['主任务 需要兼容旧数据', '另一项'],
  );
});

test('extractTaskPoints rejects prose and single-item lists', () => {
  assert.deepEqual(extractTaskPoints('只做一件事'), []);
  assert.deepEqual(extractTaskPoints('- 只有一个分点'), []);
  assert.deepEqual(extractTaskPoints('1. 只有一项'), []);
  assert.deepEqual(extractTaskPoints('普通段落\n继续普通段落'), []);
  assert.deepEqual(extractTaskPoints(''), []);
  assert.deepEqual(extractTaskPoints(null), []);
});

test('resolveTaskPoint only accepts verbatim existing points', () => {
  const original = '请分别处理：\n1. 修复登录超时\n2. 补充回归测试';
  assert.equal(resolveTaskPoint(original, '修复登录超时'), '修复登录超时');
  assert.equal(resolveTaskPoint(original, '1. 修复登录超时'), '修复登录超时', 'a copied list marker is tolerated');
  assert.equal(resolveTaskPoint(original, '  补充回归测试  '), '补充回归测试');
  assert.equal(resolveTaskPoint(original, '重写整个登录模块'), null, 'the RA cannot invent a point');
  assert.equal(resolveTaskPoint(original, '修复登录超时和补充回归测试'), null, 'a point cannot be rewritten or merged');
  assert.equal(resolveTaskPoint('单一任务', '单一任务'), null, 'non-list tasks do not split');
  assert.equal(resolveTaskPoint(original, ''), null);
});
