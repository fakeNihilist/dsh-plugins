import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLayout,
  edgePath,
  fitSelection,
  NODE_H,
  NODE_W,
  TURN_CHAIN_GAP,
  TURN_GAP_X,
  TURN_GAP_Y,
  TURN_H,
  TURN_W,
} from '../../src/client/layout.js';

const rows = [
  { sessionId: 'a', title: 'A', lastActiveAt: 10, parentSessionId: null, boundaries: [] },
  { sessionId: 'a1', title: 'A1', lastActiveAt: 30, parentSessionId: 'a', boundaries: [] },
  { sessionId: 'b', title: 'B', lastActiveAt: 20, parentSessionId: null, boundaries: [] },
  { sessionId: 'b1', title: 'B1', lastActiveAt: 40, parentSessionId: 'b', boundaries: [] },
  { sessionId: 'b2', title: 'B2', lastActiveAt: 50, parentSessionId: 'b', boundaries: [] },
];

test('vertical: roots run left to right by their own activity', () => {
  const layout = buildLayout(rows, 'vertical');
  const byId = Object.fromEntries(layout.nodes.map((node) => [node.sessionId, node]));
  assert.ok(byId.a.x < byId.b.x);
  assert.equal(byId.a.y, 0);
  assert.equal(byId.b.y, 0);
  assert.equal(layout.roots[0], 'a');
});

test('vertical: forks grow downward and parent centers over children', () => {
  const layout = buildLayout(rows, 'vertical');
  const byId = Object.fromEntries(layout.nodes.map((node) => [node.sessionId, node]));
  assert.equal(byId.a1.y, NODE_H + 78);
  const childSpan = Math.max(byId.b1.x + NODE_W, byId.b2.x + NODE_W) - Math.min(byId.b1.x, byId.b2.x);
  const parentCenter = byId.b.x + NODE_W / 2;
  const childrenCenter = (Math.min(byId.b1.x, byId.b2.x) + Math.max(byId.b1.x + NODE_W, byId.b2.x + NODE_W)) / 2;
  assert.ok(Math.abs(parentCenter - childrenCenter) < 0.01);
  assert.ok(childSpan >= NODE_W * 2);
});

test('vertical: siblings run left to right by activity and do not overlap', () => {
  const layout = buildLayout(rows, 'vertical');
  const byId = Object.fromEntries(layout.nodes.map((node) => [node.sessionId, node]));
  assert.ok(byId.b1.x + NODE_W <= byId.b2.x);
  assert.ok(byId.b1.y === byId.b2.y);
});

test('horizontal: roots run top to bottom, forks grow right', () => {
  const layout = buildLayout(rows, 'horizontal');
  const byId = Object.fromEntries(layout.nodes.map((node) => [node.sessionId, node]));
  assert.ok(byId.a.y < byId.b.y);
  assert.equal(byId.a.x, 0);
  assert.equal(byId.a1.x, NODE_W + 96);
  assert.ok(byId.b1.y < byId.b2.y);
  assert.ok(byId.b1.y + NODE_H <= byId.b2.y);
  assert.equal(byId.b1.x, byId.b2.x);
  const parentCenter = byId.b.y + NODE_H / 2;
  const childCenter = (byId.b1.y + byId.b2.y + NODE_H) / 2;
  assert.ok(Math.abs(parentCenter - childCenter) < 0.01);
});

test('edges connect parent bottom to child top in vertical mode', () => {
  const layout = buildLayout(rows, 'vertical');
  const edge = layout.edges.find((item) => item.from === 'b' && item.to === 'b1');
  const path = edgePath(edge, 'vertical');
  assert.match(path, /^M /);
  assert.match(path, / C /);
});

test('fitSelection narrows to the most recent roots on small viewports', () => {
  const layout = buildLayout(rows, 'vertical');
  const narrow = fitSelection(layout, { width: 500, height: 700 }, 'vertical');
  const wide = fitSelection(layout, { width: 1200, height: 800 }, 'vertical');
  assert.ok(narrow.z >= 0.42);
  assert.ok(wide.z >= 0.42);
  assert.ok(narrow.x !== wide.x || narrow.z !== wide.z);
});

test('a 60-node forest lays out with finite, separated positions', () => {
  const many = [];
  for (let index = 0; index < 60; index += 1) {
    many.push({
      sessionId: `s${index}`,
      title: `Session ${index}`,
      lastActiveAt: index,
      parentSessionId: index > 0 && index % 7 !== 0 ? `s${index - 1}` : null,
      boundaries: [],
    });
  }
  const vertical = buildLayout(many, 'vertical');
  assert.equal(vertical.nodes.length, 60);
  assert.ok(vertical.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y)));
  assert.ok(vertical.width > 0 && vertical.height > 0);
  const horizontal = buildLayout(many, 'horizontal');
  assert.equal(horizontal.nodes.length, 60);
  assert.ok(horizontal.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y)));
});

test('empty layout is safe', () => {
  const layout = buildLayout([], 'vertical');
  assert.equal(layout.nodes.length, 0);
  assert.equal(layout.width, 0);
  assert.deepEqual(fitSelection(layout, { width: 800, height: 600 }), { x: 0, y: 0, z: 1 });
});

const turnRows = [
  {
    sessionId: 'a',
    title: 'A',
    lastActiveAt: 10,
    parentSessionId: null,
    boundaries: [
      { turn: 3, atSeq: 30, label: '第三', timeLabel: '10:03' },
      { turn: 1, atSeq: 10, label: '第一', timeLabel: '10:01' },
      { turn: 1, atSeq: 11, label: '新一', timeLabel: '10:11' },
      { turn: 2, atSeq: 20, label: '  ', timeLabel: '' },
      { turn: 'bad' },
    ],
  },
  {
    sessionId: 'a1',
    title: 'A1',
    lastActiveAt: 30,
    parentSessionId: 'a',
    boundaries: [{ turn: 1, atSeq: 31, label: '子会话一轮', timeLabel: '11:00' }],
  },
  {
    sessionId: 'b',
    title: 'B',
    lastActiveAt: 20,
    parentSessionId: null,
    boundaries: [
      { turn: 1, atSeq: 40, label: 'B1', timeLabel: '11:10' },
      { turn: 2, atSeq: 50, label: 'B2', timeLabel: '11:20' },
    ],
  },
];

const turnsOf = (layout, sessionId) =>
  layout.nodes
    .filter((node) => node.kind === 'turn' && node.sessionId === sessionId)
    .sort((left, right) => left.turn - right.turn);

test('vertical timeline orders lanes by activity, chains turns downward and bottom-aligns every newest node', () => {
  const layout = buildLayout(turnRows, 'vertical', { showTurns: true });
  assert.equal(layout.timeline, true);
  assert.equal(layout.nodes.some((node) => node.kind === 'timeline'), false, 'the old selected-only timeline panel is gone');
  assert.deepEqual(layout.lanes, ['a', 'b', 'a1'], 'older lanes sit left, newer lanes sit right');

  const sessions = layout.nodes.filter((node) => node.kind === 'session');
  assert.equal(sessions.length, 3);
  assert.equal(layout.nodes.filter((node) => node.kind === 'turn').length, 6, 'every Session gets its own turn chain');
  const maxBottom = Math.max(...sessions.map((node) => node.y + NODE_H));
  for (const session of sessions) {
    assert.equal(session.y + NODE_H, maxBottom, 'Session cards share the bottom frontier');
  }

  const a = layout.nodes.find((node) => node.id === 'a');
  const b = layout.nodes.find((node) => node.id === 'b');
  const child = layout.nodes.find((node) => node.id === 'a1');
  assert.ok(a.x < b.x && b.x < child.x, 'columns follow lastActiveAt ascending');

  const turns = turnsOf(layout, 'a');
  assert.deepEqual(turns.map((turn) => turn.turn), [1, 2, 3]);
  assert.deepEqual(turns.map((turn) => turn.id), ['turn:a:1', 'turn:a:2', 'turn:a:3']);
  assert.equal(turns[0].label, '新一', 'the later duplicate boundary wins');
  assert.equal(turns[1].label, '第 2 轮', 'empty labels fall back');
  assert.equal(turns[1].timeLabel, '');
  assert.equal(turns[2].timeLabel, '10:03');
  turns.forEach((turn, index) => {
    assert.equal(turn.w, TURN_W);
    assert.equal(turn.h, TURN_H);
    assert.equal(turn.x, a.x + (NODE_W - TURN_W) / 2);
    if (index > 0) {
      assert.equal(turn.y, turns[index - 1].y + TURN_H + TURN_GAP_Y, 'turns run top to bottom');
    }
    assert.equal(turn.title, turn.label);
  });
  assert.equal(turns[0].y, a.y - TURN_GAP_Y - 3 * TURN_H - 2 * TURN_GAP_Y);
  for (const sessionId of ['a', 'b', 'a1']) {
    const session = layout.nodes.find((node) => node.id === sessionId);
    const latest = turnsOf(layout, sessionId).at(-1);
    assert.equal(latest.y + TURN_H, session.y - TURN_GAP_Y, 'latest turn bottoms align on the shared frontier');
  }

  const turnEdges = layout.edges.filter((edge) => edge.kind === 'turn');
  assert.equal(turnEdges.length, 6, 'three sibling pairs plus one incoming link per Session');
  assert.ok(turnEdges.every((edge) => edge.straight === true));
  const firstEdge = layout.edges.find((edge) => edge.from === 'turn:a:1' && edge.to === 'turn:a:2');
  assert.ok(firstEdge, 'turns chain in chronological order');
  const firstPath = edgePath(firstEdge, 'vertical');
  assert.equal(firstPath.includes('C'), false, 'turn links are straight lines');
  const [fx1, fy1, fx2, fy2] = firstPath.match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(fx1, fx2);
  assert.equal(fy1, turns[0].y + TURN_H);
  assert.equal(fy2, turns[1].y);
  const toSession = layout.edges.find((edge) => edge.from === 'turn:a:3' && edge.to === 'a');
  assert.ok(toSession, 'the last turn links straight into the current Session');
  const [sx1, sy1, sx2, sy2] = edgePath(toSession, 'vertical').match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(sx1, sx2);
  assert.equal(sy1, turns[2].y + TURN_H);
  assert.equal(sy2, a.y);

  const forkEdge = layout.edges.find((edge) => edge.from === 'a' && edge.to === 'a1');
  assert.ok(forkEdge);
  assert.equal(forkEdge.kind, 'session');
  assert.equal(forkEdge.routed, true);
  assert.equal(forkEdge.straight, false);
  const forkPath = edgePath(forkEdge, 'vertical');
  assert.match(forkPath, / C /, 'Session forks stay curved');
  const numbers = forkPath.match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.ok(numbers[4] > maxBottom && numbers[6] > maxBottom, 'fork links bow below the frontier gutter');
  assert.ok(layout.height > maxBottom, 'layout reserves room for the bottom gutter');
});

test('horizontal timeline orders rows by activity, chains turns rightward and right-aligns every newest node', () => {
  const layout = buildLayout(turnRows, 'horizontal', { showTurns: true });
  assert.deepEqual(layout.lanes, ['a', 'b', 'a1'], 'older rows sit above newer rows');
  const sessions = layout.nodes.filter((node) => node.kind === 'session');
  const maxRight = Math.max(...sessions.map((node) => node.x + NODE_W));
  for (const session of sessions) {
    assert.equal(session.x + NODE_W, maxRight, 'Session cards share the right frontier');
  }
  const a = layout.nodes.find((node) => node.id === 'a');
  const b = layout.nodes.find((node) => node.id === 'b');
  const child = layout.nodes.find((node) => node.id === 'a1');
  assert.ok(a.y < b.y && b.y < child.y, 'rows run top to bottom by lastActiveAt');

  const turns = turnsOf(layout, 'a');
  assert.deepEqual(turns.map((turn) => turn.turn), [1, 2, 3]);
  turns.forEach((turn, index) => {
    assert.equal(turn.y, a.y + (NODE_H - TURN_H) / 2, 'turns are vertically centered in the lane');
    if (index > 0) {
      assert.equal(turn.x, turns[index - 1].x + TURN_W + TURN_GAP_X, 'turns run left to right');
    }
  });
  for (const sessionId of ['a', 'b', 'a1']) {
    const session = layout.nodes.find((node) => node.id === sessionId);
    const latest = turnsOf(layout, sessionId).at(-1);
    assert.equal(latest.x + TURN_W, session.x - TURN_GAP_X, 'latest turns align on the shared frontier');
  }

  const edge = layout.edges.find((item) => item.from === 'turn:a:2' && item.to === 'turn:a:3');
  assert.ok(edge);
  const path = edgePath(edge, 'horizontal');
  assert.equal(path.includes('C'), false);
  const [x1, y1, x2, y2] = path.match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(y1, y2);
  assert.equal(x1, turns[1].x + TURN_W);
  assert.equal(x2, turns[2].x);
  const toSession = layout.edges.find((item) => item.from === 'turn:a:3' && item.to === 'a');
  assert.ok(toSession);
  const [sx1, sy1, sx2, sy2] = edgePath(toSession, 'horizontal').match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(sy1, sy2);
  assert.equal(sx1, turns[2].x + TURN_W);
  assert.equal(sx2, a.x);

  const forkEdge = layout.edges.find((item) => item.from === 'a' && item.to === 'a1');
  assert.ok(forkEdge);
  assert.equal(forkEdge.routed, true);
  const forkPath = edgePath(forkEdge, 'horizontal');
  const numbers = forkPath.match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.ok(numbers[2] > maxRight && numbers[4] > maxRight, 'fork links bow through the right gutter');
  assert.ok(layout.width > maxRight, 'layout reserves room for the gutter');
});

test('collapsing turn chains keeps Session positions and the shared frontier stable', () => {
  const expanded = buildLayout(turnRows, 'vertical', { showTurns: true });
  const partially = buildLayout(turnRows, 'vertical', { showTurns: true, collapsedTurns: ['a'] });
  const collapsed = buildLayout(turnRows, 'vertical', { showTurns: true, collapsedTurns: ['a', 'b', 'a1'] });
  const sessionPosition = (layout, id) => {
    const node = layout.nodes.find((item) => item.id === id);
    return { x: node.x, y: node.y };
  };
  for (const id of ['a', 'b', 'a1']) {
    assert.deepEqual(sessionPosition(partially, id), sessionPosition(expanded, id));
    assert.deepEqual(sessionPosition(collapsed, id), sessionPosition(expanded, id));
  }
  assert.equal(turnsOf(partially, 'a').length, 0);
  assert.equal(turnsOf(partially, 'b').length, 2);
  assert.equal(partially.nodes.filter((node) => node.kind === 'turn').length, 3);
  assert.equal(collapsed.nodes.filter((node) => node.kind === 'turn').length, 0);
  assert.equal(collapsed.height, expanded.height, 'the frontier budget stays stable while collapsed');
  assert.equal(collapsed.edges.filter((edge) => edge.kind === 'turn').length, 0);
  assert.equal(collapsed.edges.filter((edge) => edge.kind === 'session').length, 1, 'fork links stay visible');
});
test('showTurns has no effect on Sessions without valid turns and matches the plain layout', () => {
  const plainRows = turnRows.map((row) => ({ ...row, boundaries: [] }));
  const plain = buildLayout(plainRows, 'vertical');
  const withoutTurns = buildLayout(plainRows, 'vertical', { showTurns: true });
  assert.equal(plain.nodes.some((node) => node.kind === 'turn'), false);
  assert.equal(withoutTurns.nodes.some((node) => node.kind === 'turn'), false);
  const shape = (layout) => layout.nodes.map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));
  assert.deepEqual(shape(withoutTurns), shape(plain));
  const noShowTurns = buildLayout(turnRows, 'vertical');
  assert.equal(noShowTurns.nodes.some((node) => node.kind === 'turn'), false, 'turns stay hidden while showTurns is off');
  const invalidOnly = buildLayout(
    [{ sessionId: 'x', title: 'X', lastActiveAt: 1, parentSessionId: null, boundaries: [{ turn: 0 }, { turn: 'bad' }] }],
    'vertical',
    { showTurns: true },
  );
  assert.equal(invalidOnly.nodes.some((node) => node.kind === 'turn'), false);
});

test('fitSelection includes the turn chains of kept roots and can zoom out to fit them', () => {
  const long = {
    sessionId: 'long',
    title: 'Long',
    lastActiveAt: 1,
    parentSessionId: null,
    boundaries: Array.from({ length: 24 }, (_, index) => ({
      turn: index + 1,
      atSeq: index + 1,
      label: `第 ${index + 1} 轮`,
      timeLabel: '10:00',
    })),
  };
  const withTurns = buildLayout([long], 'vertical', { showTurns: true });
  const fitted = fitSelection(withTurns, { width: 500, height: 700 }, 'vertical');
  assert.ok(fitted.z >= 0.28 && fitted.z < 0.42, `fit includes the long chain instead of ignoring it (${fitted.z})`);
  const plain = buildLayout([long], 'vertical');
  assert.ok(fitSelection(plain, { width: 500, height: 700 }, 'vertical').z >= 0.42);
});
test('timeline fit keeps the newest lane readable when the composer stack leaves little height', () => {
  const rows = Array.from({ length: 8 }, (_, index) => ({
    sessionId: `s${index + 1}`,
    title: `S${index + 1}`,
    lastActiveAt: index + 1,
    parentSessionId: null,
    boundaries: [
      { turn: 1, atSeq: 1, label: '一', timeLabel: '10:00' },
      { turn: 2, atSeq: 2, label: '二', timeLabel: '10:01' },
    ],
  }));
  const layout = buildLayout(rows, 'horizontal', { showTurns: true });
  const fitted = fitSelection(layout, { width: 1100, height: 520 }, 'horizontal', { bottomReserve: 250 });
  assert.ok(fitted.z > 0.9, `newest lanes stay readable instead of shrinking every row (${fitted.z})`);
});