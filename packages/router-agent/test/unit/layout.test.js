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
  zoomViewAt,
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

test('timeline fork edges attach to the matching boundary turn and fall back to the Session when turns collapse', () => {
  const rows = turnRows.map((row) => (
    row.sessionId === 'a1' ? { ...row, forkTurn: 2, forkAtSeq: 20 } : row
  ));
  const vertical = buildLayout(rows, 'vertical', { showTurns: true });
  const turn = vertical.nodes.find((node) => node.id === 'turn:a:2');
  const child = vertical.nodes.find((node) => node.id === 'a1');
  const edge = vertical.edges.find((item) => item.to === 'a1' && item.kind === 'session');
  assert.ok(edge);
  assert.equal(edge.from, 'turn:a:2', 'the fork leaves the corresponding boundary turn, not only the parent card');
  assert.equal(edge.kind, 'session');
  assert.equal(edge.forkFromTurn, true);
  assert.equal(vertical.edges.some((item) => item.from === 'a' && item.to === 'a1'), false);
  const path = edgePath(edge, 'vertical');
  assert.equal(path.includes(' C '), false);
  assert.equal(path.includes(' Q '), true);
  const numbers = path.match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(numbers[0], turn.x + TURN_W, 'vertical turn forks leave from the turn side');
  assert.equal(numbers[1], turn.y + TURN_H / 2);
  const maxBottom = Math.max(...vertical.nodes.filter((node) => node.kind === 'session').map((node) => node.y + NODE_H));
  assert.ok(Math.max(...numbers) > maxBottom, 'the route drops through the clear gutter below the frontier');
  assert.equal(numbers.at(-1), child.y + NODE_H, 'the child edge enters from below like other routed forks');

  const collapsed = buildLayout(rows, 'vertical', { showTurns: true, collapsedTurns: ['a'] });
  const fallback = collapsed.edges.find((item) => item.to === 'a1' && item.kind === 'session');
  assert.equal(fallback.from, 'a', 'when the boundary turn is hidden the edge falls back to the parent Session');
  assert.equal(fallback.forkFromTurn, undefined);

  const horizontal = buildLayout(rows, 'horizontal', { showTurns: true });
  const hTurn = horizontal.nodes.find((node) => node.id === 'turn:a:2');
  const hChild = horizontal.nodes.find((node) => node.id === 'a1');
  const hEdge = horizontal.edges.find((item) => item.to === 'a1' && item.kind === 'session');
  assert.equal(hEdge.from, 'turn:a:2');
  assert.equal(hEdge.forkFromTurn, true);
  const hPath = edgePath(hEdge, 'horizontal');
  const hNumbers = hPath.match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(hNumbers[0], hTurn.x + TURN_W / 2);
  assert.equal(hNumbers[1], hTurn.y + TURN_H, 'a lower-row child routes out through the turn bottom');
  assert.equal(hNumbers.at(-1), hChild.y + NODE_H / 2, 'the child edge enters on its right side');
  assert.ok(hNumbers.includes(hChild.x + NODE_W), 'the route uses the outer right gutter');
  const hCollapsed = buildLayout(rows, 'horizontal', { showTurns: true, collapsedTurns: ['a'] });
  assert.equal(hCollapsed.edges.find((item) => item.to === 'a1' && item.kind === 'session').from, 'a');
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

test('manual Session positions override automatic layout and re-anchor tree edges', () => {
  const auto = buildLayout(rows, 'vertical');
  const positions = { b: { x: -180, y: 640 }, ghost: { x: 10, y: 20 } };
  const moved = buildLayout(rows, 'vertical', { positions });
  const movedB = moved.nodes.find((node) => node.id === 'b');
  assert.equal(movedB.x, -180);
  assert.equal(movedB.y, 640);
  assert.equal(movedB.manual, true);
  const autoA = auto.nodes.find((node) => node.id === 'a');
  const movedA = moved.nodes.find((node) => node.id === 'a');
  assert.deepEqual({ x: movedA.x, y: movedA.y }, { x: autoA.x, y: autoA.y }, 'other cards stay auto-laid out');
  assert.equal(moved.nodes.some((node) => node.id === 'ghost'), false, 'stale ids are ignored');

  const edge = moved.edges.find((item) => item.from === 'b' && item.to === 'b1');
  assert.equal(edge.fromPos.x, -180);
  assert.equal(edge.fromPos.y, 640);
  const path = edgePath(edge, 'vertical');
  assert.ok(path.startsWith(`M ${-180 + NODE_W / 2} ${640 + NODE_H} `), 'the curve follows the dropped card');
  assert.ok(moved.height >= 640 + NODE_H, 'world bounds grow to include freely placed cards');
  const horizontal = buildLayout(rows, 'horizontal', { positions });
  assert.equal(horizontal.nodes.find((node) => node.id === 'b').x, -180);
  assert.equal(horizontal.nodes.find((node) => node.id === 'b').y, 640);
});

test('manual positions in timeline mode move each Session together with its turn chain', () => {
  const forkedRows = turnRows.map((row) =>
    row.sessionId === 'a1' ? { ...row, forkTurn: 3, forkAtSeq: 30 } : row,
  );
  const auto = buildLayout(forkedRows, 'vertical', { showTurns: true });
  const parentTurn = auto.nodes.find((node) => node.kind === 'turn' && node.id === 'turn:a:3');
  assert.ok(parentTurn);
  const beforeFork = auto.edges.find((edge) => edge.from === parentTurn.id && edge.to === 'a1');
  assert.ok(beforeFork?.path, 'timeline fork routes normally carry a baked orthogonal path');
  const placed = { x: 820, y: 940 };
  const moved = buildLayout(forkedRows, 'vertical', { showTurns: true, positions: { a1: placed } });
  const child = moved.nodes.find((node) => node.id === 'a1');
  assert.equal(child.x, placed.x);
  assert.equal(child.y, placed.y);
  assert.equal(child.manual, true);

  const autoChild = auto.nodes.find((node) => node.id === 'a1');
  const deltaX = placed.x - autoChild.x;
  const deltaY = placed.y - autoChild.y;
  const autoTurns = turnsOf(auto, 'a1');
  const movedTurns = turnsOf(moved, 'a1');
  assert.deepEqual(
    movedTurns.map(({ x, y }) => ({ x, y })),
    autoTurns.map(({ x, y }) => ({ x: x + deltaX, y: y + deltaY })),
    'the Session turn chain travels with the dragged card by the same offset',
  );

  const fork = moved.edges.find((edge) => edge.to === 'a1' && edge.routed);
  assert.equal(fork.path, undefined, 'moving the child drops the stale baked route');
  assert.equal(fork.toPos.x, placed.x);
  assert.equal(fork.toPos.y, placed.y);
  const forkPath = edgePath(fork, 'vertical');
  const numbers = forkPath.match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(numbers.at(-2), placed.x + NODE_W / 2);
  assert.equal(numbers.at(-1), placed.y + NODE_H);

  const tail = moved.edges.find((edge) => edge.kind === 'turn' && edge.to === 'a1');
  const tailPath = edgePath(tail, 'vertical');
  const tailNumbers = tailPath.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const lastTurn = movedTurns.at(-1);
  assert.equal(tailNumbers[1], lastTurn.y + TURN_H);
  assert.equal(tailNumbers[2], placed.x + NODE_W / 2);
  assert.equal(tailNumbers[3], placed.y);

  // Dragging a parent also carries all of its turns; a fork edge anchored to
  // one of those moved turns drops its stale baked gutter route.
  const parentPlacement = { x: 110, y: 40 };
  const movedParent = buildLayout(forkedRows, 'vertical', {
    showTurns: true,
    positions: { a: parentPlacement },
  });
  const autoParent = auto.nodes.find((node) => node.id === 'a');
  const parentDx = parentPlacement.x - autoParent.x;
  const parentDy = parentPlacement.y - autoParent.y;
  assert.deepEqual(
    turnsOf(movedParent, 'a').map(({ x, y }) => ({ x, y })),
    turnsOf(auto, 'a').map(({ x, y }) => ({ x: x + parentDx, y: y + parentDy })),
    'all turns of the dragged parent shift together',
  );
  assert.deepEqual(
    turnsOf(movedParent, 'a1').map(({ x, y }) => ({ x, y })),
    turnsOf(auto, 'a1').map(({ x, y }) => ({ x, y })),
    'another Session keeps its own turn positions',
  );
  const movedFork = movedParent.edges.find((edge) => edge.kind === 'session' && edge.routed);
  assert.equal(movedFork.path, undefined, 'a moved fork anchor invalidates the baked route');
  assert.equal(movedFork.fromPos.x, parentTurn.x + parentDx);
  assert.equal(movedFork.fromPos.y, parentTurn.y + parentDy);
  const reforked = edgePath(movedFork, 'vertical');
  assert.ok(
    reforked.startsWith(`M ${parentTurn.x + parentDx + TURN_W / 2} ${parentTurn.y + parentDy + TURN_H} C`),
    'the fork curve starts at the shifted turn anchor',
  );
});

test('zoomViewAt keeps the anchor fixed, steps monotonically and respects limits', () => {
  const view = { x: 140, y: -60, z: 0.8 };
  const pointer = { x: 420, y: 260 };
  const worldBefore = {
    x: (pointer.x - view.x) / view.z,
    y: (pointer.y - view.y) / view.z,
  };
  const zoomedIn = zoomViewAt(view, 1.15, pointer.x, pointer.y);
  assert.ok(Math.abs(zoomedIn.z - 0.92) < 1e-9);
  assert.ok(Math.abs((pointer.x - zoomedIn.x) / zoomedIn.z - worldBefore.x) < 1e-9);
  assert.ok(Math.abs((pointer.y - zoomedIn.y) / zoomedIn.z - worldBefore.y) < 1e-9);
  const zoomedOut = zoomViewAt(zoomedIn, 1 / 1.15, pointer.x, pointer.y);
  assert.ok(Math.abs(zoomedOut.z - view.z) < 1e-9);
  assert.ok(Math.abs(zoomedOut.x - view.x) < 1e-9);
  assert.ok(Math.abs(zoomedOut.y - view.y) < 1e-9);
  assert.equal(zoomViewAt(view, 1, 100, 100), view, 'a no-op zoom keeps the same view object');

  let upper = view;
  let previous = upper.z;
  for (let index = 0; index < 40; index += 1) {
    upper = zoomViewAt(upper, 1.15, pointer.x, pointer.y);
    assert.ok(upper.z >= previous, 'zooming in never decreases the scale');
    assert.ok(upper.z <= 2.5);
    previous = upper.z;
  }
  assert.equal(upper.z, 2.5);
  assert.equal(zoomViewAt(upper, 1.15, 0, 0), upper, 'the upper limit is stable');

  let lower = view;
  for (let index = 0; index < 40; index += 1) lower = zoomViewAt(lower, 0.9, 100, 80);
  assert.equal(lower.z, 0.25);
  assert.equal(zoomViewAt(lower, 0.9, 0, 0), lower, 'the lower limit is stable');
});
