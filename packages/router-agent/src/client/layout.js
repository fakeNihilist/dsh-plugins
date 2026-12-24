/**
 * Pure tidy-tree layouts for the infinite canvas.
 *
 * vertical:   roots run left → right by their own last activity; forks grow
 *             downward; siblings run left → right; a parent is centered over
 *             its children and never moves because a child was active.
 * horizontal: roots run top → bottom; forks grow right; siblings top → bottom;
 *             a parent is centered vertically over its children.
 *
 * When `showTurns` is on (and at least one completed turn exists), the canvas
 * switches to a timeline lane layout:
 * - horizontal: one row per Session, rows oldest -> newest top -> bottom, and
 *   each row reads left -> right as T1 ... Tn -> current Session.
 * - vertical: one column per Session, columns oldest -> newest left -> right,
 *   and each column reads top -> bottom as T1 ... Tn -> current Session.
 * Every Session card (and its newest turn) shares one right/bottom frontier so
 * recent state lines up across lanes. Fork links bow through an outer gutter.
 * Collapsing a chain hides its turns without moving any Session card.
 */
import { normalizeTurns } from './turns.js';

export const NODE_W = 248;
export const NODE_H = 88;
export const TURN_W = 248;
export const TURN_H = 52;
/** Gap from the Session to its first turn and between consecutive turns. */
export const TURN_CHAIN_GAP = 32;
export const TURN_GAP_X = 28;
export const TURN_GAP_Y = 20;
export const FORK_GUTTER = 44;
export const FORK_GUTTER_STEP = 16;
const FIT_MIN_ZOOM = 0.42;
const TURN_FIT_MIN_ZOOM = 0.28;

const byActivity = (left, right) =>
  Number(left.lastActiveAt || 0) - Number(right.lastActiveAt || 0) ||
  String(left.sessionId).localeCompare(String(right.sessionId));

function sizeOf(node, fallbackW, fallbackH) {
  return {
    w: Number(node?.w) || fallbackW,
    h: Number(node?.h) || fallbackH,
  };
}

/** Expand sessions into flat nodes for the default session-only layout. */
function buildNodes(sessions) {
  return sessions.map((row) => ({
    ...row,
    kind: 'session',
    id: row.sessionId,
    parentId: row.parentSessionId ?? null,
    w: NODE_W,
    h: NODE_H,
  }));
}

/**
 * One straight chain per Session. Turn IDs use their own `turn:` namespace
 * (a crafted Session ID must not alias one); labels/turn order come from the
 * same normalizeTurns used by the canvas turn chain and tests.
 */
function turnNodesFor(session, usedIds, turnW, turnH) {
  let previous = session.id;
  return normalizeTurns(session.boundaries).map((boundary) => {
    let id = `turn:${session.id}:${boundary.turn}`;
    while (usedIds.has(id)) id += '#';
    usedIds.add(id);
    const node = {
      kind: 'turn',
      id,
      sessionId: session.id,
      turn: boundary.turn,
      atSeq: boundary.atSeq,
      label: boundary.label,
      timeLabel: boundary.timeLabel,
      title: boundary.label,
      lastActiveAt: 0,
      parentId: previous,
      w: turnW,
      h: turnH,
    };
    previous = id;
    return node;
  });
}

/** Orthogonal polyline with rounded corners, returned as SVG path data. */
function roundedOrthogonalPath(points, radius) {
  if (points.length < 2) return '';
  const output = [`M ${points[0].x} ${points[0].y}`];
  for (let index = 1; index < points.length - 1; index += 1) {
    const previous = points[index - 1];
    const corner = points[index];
    const next = points[index + 1];
    const inX = corner.x - previous.x;
    const inY = corner.y - previous.y;
    const outX = next.x - corner.x;
    const outY = next.y - corner.y;
    const inLength = Math.hypot(inX, inY);
    const outLength = Math.hypot(outX, outY);
    if (inLength === 0 || outLength === 0) {
      output.push(`L ${corner.x} ${corner.y}`);
      continue;
    }
    const r = Math.min(radius, inLength / 2, outLength / 2);
    const inDirX = inX / inLength;
    const inDirY = inY / inLength;
    const outDirX = outX / outLength;
    const outDirY = outY / outLength;
    const before = { x: corner.x - inDirX * r, y: corner.y - inDirY * r };
    const after = { x: corner.x + outDirX * r, y: corner.y + outDirY * r };
    output.push(`L ${before.x} ${before.y}`);
    output.push(`Q ${corner.x} ${corner.y} ${after.x} ${after.y}`);
  }
  const last = points[points.length - 1];
  output.push(`L ${last.x} ${last.y}`);
  return output.join(' ');
}

/**
 * Route a fork from its boundary turn to the forked Session. In a vertical
 * timeline the branch exits sideways into the free gutter between Session
 * columns, drops below the frontier and enters the child from below. In a
 * horizontal timeline it exits the turn through the free corridor between
 * rows, reaches the outer right gutter and enters the child's right edge.
 * This keeps the fork line out of later turns and Session cards.
 */
function turnForkPath(mode, edge, geometry) {
  const { fromPos, toPos, fromW, fromH, toW, toH } = edge;
  const { nodeW, nodeH, gapX, gapY, frontier, gutter } = geometry;
  if (mode === 'horizontal') {
    const direction = toPos.lane > fromPos.lane ? 1 : -1;
    const parentRowY = fromPos.lane * (nodeH + gapY);
    const corridorY = direction > 0
      ? parentRowY + nodeH + gapY / 2
      : parentRowY - gapY / 2;
    const startX = fromPos.x + fromW / 2;
    const startY = direction > 0 ? fromPos.y + fromH : fromPos.y;
    const outerX = frontier + gutter;
    const targetY = toPos.y + toH / 2;
    const targetX = toPos.x + toW;
    return roundedOrthogonalPath([
      { x: startX, y: startY },
      { x: startX, y: corridorY },
      { x: outerX, y: corridorY },
      { x: outerX, y: targetY },
      { x: targetX, y: targetY },
    ], Math.min(10, gapY / 2, gutter / 2));
  }
  const direction = toPos.lane > fromPos.lane ? 1 : -1;
  const parentLaneX = fromPos.lane * (nodeW + gapX);
  const sideX = direction > 0
    ? parentLaneX + nodeW + gapX / 2
    : parentLaneX - gapX / 2;
  const startX = fromPos.x + (direction > 0 ? fromW : 0);
  const startY = fromPos.y + fromH / 2;
  const gutterY = frontier + gutter;
  const targetX = toPos.x + toW / 2;
  const targetY = toPos.y + toH;
  return roundedOrthogonalPath([
    { x: startX, y: startY },
    { x: sideX, y: startY },
    { x: sideX, y: gutterY },
    { x: targetX, y: gutterY },
    { x: targetX, y: targetY },
  ], Math.min(10, gapX / 2, gutter / 2));
}

/**
 * Session tree plus one straight chronological turn chain per Session. In
 * vertical mode the chain runs down from the Session; in horizontal mode it
 * runs right. Fork children and later roots start after the chain, so no two
 * nodes overlap. Every chain link (Session -> T1 -> T2 ...) is a straight edge;
 * only Session -> fork-child links keep the normal curved tree edge.
 */
function layoutWithTurns(rows, mode, options) {
  const { gapX, gapY, nodeW, nodeH, turnW, turnH } = options;
  const collapsed = new Set(
    Array.isArray(options.collapsedTurns)
      ? options.collapsedTurns
      : options.collapsedTurns instanceof Set
        ? [...options.collapsedTurns]
        : [],
  );
  const sessions = buildNodes(rows).map((node) => ({ ...node, w: nodeW, h: nodeH }));
  const turnsBySession = new Map();
  let hasTurns = false;
  for (const session of sessions) {
    const turns = normalizeTurns(session.boundaries);
    turnsBySession.set(session.id, turns);
    if (turns.length) hasTurns = true;
  }
  // Without any completed turns there is nothing to align; keep the compact
  // session tree rather than turning the canvas into a one-dimensional list.
  if (!hasTurns) {
    return buildLayout(rows, mode, { ...options, showTurns: false, collapsedTurns: undefined });
  }

  const horizontal = mode === 'horizontal';
  const usedIds = new Set(sessions.map((session) => session.id));
  const lanes = [...sessions].sort(byActivity);
  const rawChainSize = (session) => {
    const count = turnsBySession.get(session.id)?.length ?? 0;
    return horizontal
      ? nodeW + count * (turnW + TURN_GAP_X)
      : nodeH + count * (turnH + TURN_GAP_Y);
  };
  // The newest node of every Session ends on this shared frontier. Collapsing
  // a chain hides its nodes but keeps session positions stable.
  const frontier = lanes.reduce(
    (max, session) => Math.max(max, rawChainSize(session)),
    horizontal ? nodeW : nodeH,
  );

  const turnNodesBySession = new Map();
  const turnNodes = [];
  for (const session of lanes) {
    if (collapsed.has(session.id)) continue;
    const source = turnsBySession.get(session.id) ?? [];
    const nodes = source.map((boundary, index) => {
      let id = `turn:${session.id}:${boundary.turn}`;
      while (usedIds.has(id)) id += '#';
      usedIds.add(id);
      return {
        kind: 'turn',
        id,
        sessionId: session.id,
        turn: boundary.turn,
        atSeq: boundary.atSeq,
        label: boundary.label,
        timeLabel: boundary.timeLabel,
        title: boundary.label,
        lastActiveAt: 0,
        parentId: session.id,
        chainIndex: index,
        w: turnW,
        h: turnH,
      };
    });
    turnNodesBySession.set(session.id, nodes);
    turnNodes.push(...nodes);
  }

  const allNodes = [...sessions, ...turnNodes];
  const allById = new Map(allNodes.map((node) => [node.id, node]));
  const positions = new Map();

  lanes.forEach((session, laneIndex) => {
    const visible = turnNodesBySession.get(session.id) ?? [];
    if (horizontal) {
      // Time runs left -> right inside each row (oldest turn ... newest turn,
      // then the current Session card). Every Session card and every newest
      // turn ends on the right-hand frontier; rows run oldest -> newest
      // top -> bottom.
      const laneY = laneIndex * (nodeH + gapY);
      const sessionX = frontier - nodeW;
      positions.set(session.id, { x: sessionX, y: laneY, depth: 0, lane: laneIndex });
      let cursor = sessionX;
      for (let index = visible.length - 1; index >= 0; index -= 1) {
        const turn = visible[index];
        cursor -= TURN_GAP_X + turnW;
        positions.set(turn.id, {
          x: cursor,
          y: laneY + (nodeH - turnH) / 2,
          depth: 1,
          lane: laneIndex,
        });
      }
    } else {
      // Time runs top -> bottom inside each column (oldest turn ... newest
      // turn, then the current Session card). Every Session card and every
      // newest turn ends on the bottom frontier; columns run oldest -> newest
      // left -> right.
      const laneX = laneIndex * (nodeW + gapX);
      const sessionY = frontier - nodeH;
      positions.set(session.id, {
        x: laneX + (nodeW - nodeW) / 2,
        y: sessionY,
        depth: 0,
        lane: laneIndex,
      });
      let cursor = sessionY;
      for (let index = visible.length - 1; index >= 0; index -= 1) {
        const turn = visible[index];
        cursor -= TURN_GAP_Y + turnH;
        positions.set(turn.id, {
          x: laneX + (nodeW - turnW) / 2,
          y: cursor,
          depth: 1,
          lane: laneIndex,
        });
      }
    }
  });

  const edgeOf = (from, to, kind, straight, extra = {}) => {
    const fromPos = positions.get(from.id);
    const toPos = positions.get(to.id);
    if (!fromPos || !toPos) return null;
    return {
      from: from.id,
      to: to.id,
      kind,
      straight,
      fromPos,
      toPos,
      fromW: from.w,
      fromH: from.h,
      toW: to.w,
      toH: to.h,
      toKind: to.kind,
      ...extra,
    };
  };

  const edges = [];
  // Chronological turn chain: T1 -> T2 -> ... -> Tn -> current Session.
  for (const session of lanes) {
    const visible = turnNodesBySession.get(session.id) ?? [];
    let previous = null;
    for (const turn of visible) {
      if (previous) {
        const edge = edgeOf(previous, turn, 'turn', true);
        if (edge) edges.push(edge);
      }
      previous = turn;
    }
    if (previous) {
      const edge = edgeOf(previous, session, 'turn', true);
      if (edge) edges.push(edge);
    }
  }

  // Fork edges attach to the parent's boundary turn when it is visible (and
  // fall back to the parent Session card when turns are hidden/collapsed).
  let forkIndex = 0;
  for (const session of lanes) {
    if (!session.parentId || !allById.has(session.parentId)) continue;
    const parent = allById.get(session.parentId);
    if (parent?.kind !== 'session') continue;
    const gutter = FORK_GUTTER + (forkIndex % 3) * FORK_GUTTER_STEP;
    forkIndex += 1;
    const visibleTurns = turnNodesBySession.get(parent.id) ?? [];
    const boundaryBySeq = session.forkAtSeq != null
      ? visibleTurns.find((turn) => Number(turn.atSeq) === Number(session.forkAtSeq))
      : undefined;
    const boundaryByTurn = session.forkTurn != null
      ? visibleTurns.find((turn) => Number(turn.turn) === Number(session.forkTurn))
      : undefined;
    const forkTurn = boundaryBySeq ?? boundaryByTurn ?? null;
    const edge = edgeOf(forkTurn ?? parent, session, 'session', false, {
      routed: true,
      gutter,
    });
    if (edge) {
      if (forkTurn !== null) {
        edge.path = turnForkPath(horizontal ? 'horizontal' : 'vertical', edge, {
          nodeW,
          nodeH,
          gapX,
          gapY,
          frontier,
          gutter,
        });
        edge.forkFromTurn = true;
      }
      edges.push(edge);
    }
  }

  const nodes = allNodes.map((node) => ({
    ...node,
    ...(positions.get(node.id) ?? { x: 0, y: 0, depth: 0, lane: 0 }),
  }));
  const maxGutter = forkIndex > 0 ? FORK_GUTTER + (Math.min(forkIndex, 3) - 1) * FORK_GUTTER_STEP : 0;
  const width = horizontal
    ? frontier + (maxGutter ? maxGutter + 12 : 12)
    : (lanes.length > 0 ? lanes.length * nodeW + (lanes.length - 1) * gapX : 0);
  const height = horizontal
    ? (lanes.length > 0 ? lanes.length * nodeH + (lanes.length - 1) * gapY : 0)
    : frontier + (maxGutter ? maxGutter + 12 : 12);
  const roots = lanes
    .filter((session) => !session.parentId || !allById.has(session.parentId))
    .map((session) => session.sessionId);
  return {
    nodes,
    edges,
    roots,
    lanes: lanes.map((session) => session.sessionId),
    width,
    height,
    nodeW,
    nodeH,
    gapX,
    gapY,
    mode,
    showTurns: true,
    timeline: true,
  };
}

/**
 * Apply user-arranged Session positions on top of an automatic layout.
 * Only Session cards are draggable; turn nodes stay on their computed chains.
 * Edge endpoints follow the moved cards and world bounds grow to include them.
 */
function applyManualPositions(layout, positions) {
  if (!positions || typeof positions !== 'object' || Array.isArray(positions)) return layout;
  const manualSessions = new Map();
  for (const node of layout.nodes) {
    if ((node.kind ?? 'session') !== 'session') continue;
    const point = positions[node.id];
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    manualSessions.set(node.sessionId, {
      x: point.x,
      y: point.y,
      dx: point.x - node.x,
      dy: point.y - node.y,
    });
  }
  if (manualSessions.size === 0) return layout;
  const moved = new Set();
  let manual = false;
  const nodes = layout.nodes.map((node) => {
    if ((node.kind ?? 'session') === 'session') {
      const point = manualSessions.get(node.sessionId);
      if (!point) return node;
      manual = true;
      // A Session and its completed-turn chain are one draggable unit. Even a
      // saved position matching the auto slot still marks it manual so later
      // turns appended to the chain stay relative to the chosen position.
      if (point.dx !== 0 || point.dy !== 0) moved.add(node.id);
      return { ...node, x: point.x, y: point.y, manual: true };
    }
    if (node.kind === 'turn') {
      const point = manualSessions.get(node.sessionId);
      if (!point) return node;
      if (point.dx !== 0 || point.dy !== 0) moved.add(node.id);
      return { ...node, x: node.x + point.dx, y: node.y + point.dy };
    }
    return node;
  });
  if (!manual) return layout;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const edges = layout.edges.map((edge) => {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to) return edge;
    const next = {
      ...edge,
      fromPos: { ...edge.fromPos, x: from.x, y: from.y },
      toPos: { ...edge.toPos, x: to.x, y: to.y },
    };
    // Timeline fork routes bake an orthogonal path at layout time. Once either
    // endpoint card is moved by hand, fall back to the endpoint-driven curve.
    if (next.path && (moved.has(edge.from) || moved.has(edge.to))) delete next.path;
    return next;
  });
  let maxX = layout.width || 0;
  let maxY = layout.height || 0;
  for (const node of nodes) {
    const { w, h } = sizeOf(node, NODE_W, NODE_H);
    maxX = Math.max(maxX, node.x + w);
    maxY = Math.max(maxY, node.y + h);
  }
  return { ...layout, nodes, edges, width: Math.max(1, maxX), height: Math.max(1, maxY) };
}

export function buildLayout(sessions, mode = 'vertical', opts = {}) {
  const rows = Array.isArray(sessions) ? sessions : [];
  const gapX = opts.gapX ?? (mode === 'horizontal' ? 96 : 44);
  const gapY = opts.gapY ?? (mode === 'horizontal' ? 46 : 78);
  const nodeW = opts.nodeW ?? NODE_W;
  const nodeH = opts.nodeH ?? NODE_H;
  if (opts.showTurns) {
    return applyManualPositions(
      layoutWithTurns(rows, mode, {
        gapX,
        gapY,
        nodeW,
        nodeH,
        turnW: opts.turnW ?? TURN_W,
        turnH: opts.turnH ?? TURN_H,
        collapsedTurns: opts.collapsedTurns,
      }),
      opts.positions,
    );
  }

  const allNodes = buildNodes(rows).map((node) => ({
    ...node,
    w: node.w === NODE_W ? nodeW : node.w,
    h: node.h === NODE_H ? nodeH : node.h,
  }));
  const byId = new Map(allNodes.map((node) => [node.id, node]));
  const children = new Map();
  for (const node of allNodes) {
    if (!node.parentId || !byId.has(node.parentId)) continue;
    const list = children.get(node.parentId) ?? [];
    list.push(node);
    children.set(node.parentId, list);
  }
  for (const list of children.values()) list.sort(byActivity);
  const roots = allNodes
    .filter((node) => !node.parentId || !byId.has(node.parentId))
    .sort(byActivity);

  const positions = new Map();

  if (mode === 'horizontal') {
    // Subtree height drives the vertical cursor; depth drives x.
    const heights = new Map();
    const measure = (node) => {
      const kids = children.get(node.id) ?? [];
      const { h } = sizeOf(node, nodeW, nodeH);
      const own = kids.length === 0
        ? h
        : kids.reduce((sum, kid) => sum + measure(kid), 0) + gapY * (kids.length - 1);
      const value = Math.max(h, own);
      heights.set(node.id, value);
      return value;
    };
    const place = (node, depth, top) => {
      const kids = children.get(node.id) ?? [];
      const { h } = sizeOf(node, nodeW, nodeH);
      const span = heights.get(node.id) ?? h;
      const center = top + span / 2;
      positions.set(node.id, {
        x: depth * (nodeW + gapX),
        y: center - h / 2,
        depth,
      });
      let cursor = top;
      for (const kid of kids) {
        const kidSpan = heights.get(kid.id) ?? sizeOf(kid, nodeW, nodeH).h;
        place(kid, depth + 1, cursor);
        cursor += kidSpan + gapY;
      }
    };
    let cursor = 0;
    for (const root of roots) {
      const span = measure(root);
      place(root, 0, cursor);
      cursor += span + gapY;
    }
  } else {
    // Subtree width drives the horizontal cursor; depth drives y.
    const widths = new Map();
    const measure = (node) => {
      const kids = children.get(node.id) ?? [];
      const { w } = sizeOf(node, nodeW, nodeH);
      const own = kids.length === 0
        ? w
        : kids.reduce((sum, kid) => sum + measure(kid), 0) + gapX * (kids.length - 1);
      const value = Math.max(w, own);
      widths.set(node.id, value);
      return value;
    };
    const place = (node, depth, left) => {
      const kids = children.get(node.id) ?? [];
      const { w, h } = sizeOf(node, nodeW, nodeH);
      const span = widths.get(node.id) ?? w;
      const center = left + span / 2;
      positions.set(node.id, {
        x: center - w / 2,
        y: depth * (nodeH + gapY),
        depth,
      });
      let cursor = left;
      for (const kid of kids) {
        const kidSpan = widths.get(kid.id) ?? sizeOf(kid, nodeW, nodeH).w;
        place(kid, depth + 1, cursor);
        cursor += kidSpan + gapX;
      }
    };
    let cursor = 0;
    for (const root of roots) {
      const span = measure(root);
      place(root, 0, cursor);
      cursor += span + gapX;
    }
  }

  const edges = [];
  for (const node of allNodes) {
    if (!node.parentId || !byId.has(node.parentId)) continue;
    const from = positions.get(node.parentId);
    const to = positions.get(node.id);
    if (!from || !to) continue;
    const fromNode = byId.get(node.parentId);
    edges.push({
      from: node.parentId,
      to: node.id,
      fromPos: from,
      toPos: to,
      fromW: fromNode?.w ?? nodeW,
      fromH: fromNode?.h ?? nodeH,
      toW: node.w,
      toH: node.h,
      toKind: node.kind,
    });
  }

  const nodes = allNodes.map((node) => ({
    ...node,
    ...(positions.get(node.id) ?? { x: 0, y: 0, depth: 0 }),
  }));
  let maxX = 0;
  let maxY = 0;
  for (const node of nodes) {
    const { w, h } = sizeOf(node, nodeW, nodeH);
    maxX = Math.max(maxX, node.x + w);
    maxY = Math.max(maxY, node.y + h);
  }
  return applyManualPositions(
    {
      nodes,
      edges,
      roots: roots.map((row) => row.sessionId),
      width: maxX,
      height: maxY,
      nodeW,
      nodeH,
      mode,
    },
    opts.positions,
  );
}

export function edgePath(edge, mode = 'vertical') {
  if (typeof edge.path === 'string' && edge.path.length > 0) return edge.path;
  const { fromPos, toPos } = edge;
  const fromW = Number(edge.fromW) || NODE_W;
  const fromH = Number(edge.fromH) || NODE_H;
  const toW = Number(edge.toW) || NODE_W;
  const toH = Number(edge.toH) || NODE_H;
  if (edge.routed) {
    const gutter = Number(edge.gutter) || FORK_GUTTER;
    if (mode === 'horizontal') {
      const x1 = fromPos.x + fromW;
      const y1 = fromPos.y + fromH / 2;
      const x2 = toPos.x + toW;
      const y2 = toPos.y + toH / 2;
      return `M ${x1} ${y1} C ${x1 + gutter} ${y1}, ${x2 + gutter} ${y2}, ${x2} ${y2}`;
    }
    const x1 = fromPos.x + fromW / 2;
    const y1 = fromPos.y + fromH;
    const x2 = toPos.x + toW / 2;
    const y2 = toPos.y + toH;
    return `M ${x1} ${y1} C ${x1} ${y1 + gutter}, ${x2} ${y2 + gutter}, ${x2} ${y2}`;
  }
  if (edge.straight) {
    if (mode === 'horizontal') {
      return `M ${fromPos.x + fromW} ${fromPos.y + fromH / 2} L ${toPos.x} ${toPos.y + toH / 2}`;
    }
    return `M ${fromPos.x + fromW / 2} ${fromPos.y + fromH} L ${toPos.x + toW / 2} ${toPos.y}`;
  }
  if (mode === 'horizontal') {
    const x1 = fromPos.x + fromW;
    const y1 = fromPos.y + fromH / 2;
    const x2 = toPos.x;
    const y2 = toPos.y + toH / 2;
    const mid = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
  }
  const x1 = fromPos.x + fromW / 2;
  const y1 = fromPos.y + fromH;
  const x2 = toPos.x + toW / 2;
  const y2 = toPos.y;
  const mid = (y1 + y2) / 2;
  return `M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}`;
}

/** Bounds of a node subset, used by fit and “latest”. */
export function boundsOf(nodes, nodeW = NODE_W, nodeH = NODE_H) {
  if (!Array.isArray(nodes) || nodes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    const { w, h } = sizeOf(node, nodeW, nodeH);
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + w);
    maxY = Math.max(maxY, node.y + h);
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/**
 * Choose the initial viewport. Narrow panels show only the most recent root
 * subtree; wide panels show more. This is what keeps a 57% zoom from making
 * every title unreadable on first paint.
 */
export function fitSelection(layout, viewport, mode = 'vertical', opts = {}) {
  if (!layout.nodes.length) return { x: 0, y: 0, z: 1 };
  const width = Math.max(320, viewport.width || 900);
  const narrow = width < 700;
  const medium = width < 980;
  if (layout.timeline) {
    const keepCount = narrow ? 2 : medium ? 4 : 6;
    const sessions = layout.nodes
      .filter((node) => (node.kind ?? 'session') === 'session')
      .sort((a, b) => Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0));
    const padding = narrow ? 18 : 40;
    const gutter = FORK_GUTTER + FORK_GUTTER_STEP * 2 + 12;
    const top = mode === 'horizontal' ? 28 : narrow ? 18 : 56;
    const bottomReserve = opts.bottomReserve ?? (narrow ? 250 : 230);
    const rightReserve = Math.max(0, Number(opts.rightReserve) || 0);
    const availableW = Math.max(120, width - padding * 2 - gutter - rightReserve);
    const availableH = Math.max(120, (viewport.height || 800) - top - bottomReserve - gutter);
    // With a tall proposal/composer stack the free canvas band can be short.
    // Fit fewer newest lanes at a readable scale instead of shrinking six rows
    // into an unreadable strip; panning still reaches the older lanes.
    const readable = 0.62;
    const fitCount = mode === 'horizontal'
      ? Math.floor(availableH / Math.max(1, (layout.nodeH + (layout.gapY ?? TURN_GAP_Y)) * readable))
      : Math.floor(availableW / Math.max(1, (layout.nodeW + (layout.gapX ?? 60)) * readable));
    const laneCount = Math.max(1, Math.min(keepCount, fitCount || 1));
    const keep = new Set(sessions.slice(0, laneCount).map((node) => node.sessionId));
    const nodes = layout.nodes.filter((node) => keep.has(node.sessionId));
    const selected = nodes.length > 0 ? nodes : layout.nodes;
    const bounds = boundsOf(selected, layout.nodeW, layout.nodeH);
    const z = clamp(
      Math.min(availableW / Math.max(1, bounds.width), availableH / Math.max(1, bounds.height)),
      TURN_FIT_MIN_ZOOM,
      1.18,
    );
    return {
      x: padding - bounds.minX * z,
      y: top - bounds.minY * z,
      z,
    };
  }
  const rootIds = new Set(layout.roots);
  const roots = layout.nodes
    .filter((node) => (node.kind ?? 'session') === 'session' && rootIds.has(node.id))
    .sort((a, b) => Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0));
  const keep = narrow ? 1 : medium ? 3 : 4;
  const byId = new Map(layout.nodes.map((node) => [node.id, node]));
  const children = new Map();
  for (const node of layout.nodes) {
    const parent = node.parentId ?? node.parentSessionId ?? null;
    if (!parent || !byId.has(parent)) continue;
    const list = children.get(parent) ?? [];
    list.push(node);
    children.set(parent, list);
  }
  const keepIds = new Set();
  const walk = (node) => {
    if (!node || keepIds.has(node.id)) return;
    keepIds.add(node.id);
    for (const child of children.get(node.id) ?? []) walk(child);
  };
  for (const root of roots.slice(0, keep)) walk(root);
  let nodes = layout.nodes.filter((node) => keepIds.has(node.id));
  if (nodes.length === 0) nodes = layout.nodes;
  const padding = narrow ? 18 : 48;
  const availableW = Math.max(120, width - padding * 2);
  const bounds = boundsOf(nodes, layout.nodeW, layout.nodeH);
  const top = mode === 'horizontal' ? 28 : narrow ? 18 : 72;
  const bottomReserve = opts.bottomReserve ?? (narrow ? 250 : 230);
  const availableH = Math.max(120, (viewport.height || 800) - top - bottomReserve);
  const z = clamp(
    Math.min(availableW / Math.max(1, bounds.width), availableH / Math.max(1, bounds.height)),
    layout.showTurns ? TURN_FIT_MIN_ZOOM : FIT_MIN_ZOOM,
    1.18,
  );
  const x = -bounds.minX * z + (width - bounds.width * z) / 2;
  const y = top - bounds.minY * z;
  return { x, y, z };
}

/** Center one node in the viewport without changing zoom. */
export function centerOn(node, viewport, z, nodeW = NODE_W, nodeH = NODE_H) {
  const { w, h } = sizeOf(node, nodeW, nodeH);
  return {
    x: (viewport.width || 900) / 2 - (node.x + w / 2) * z,
    y: (viewport.height || 700) / 2 - (node.y + h / 2) * z,
    z,
  };
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Zoom a view around a fixed screen-space point. Keeping the world point under
 * the cursor or viewport center stationary prevents both wheel zoom and the
 * +/- controls from making the canvas appear to jump when the zoom changes.
 */
export function zoomViewAt(view, factor, screenX, screenY) {
  const currentZ = Number(view?.z) || 1;
  const nextZ = clamp(currentZ * (Number(factor) || 1), 0.25, 2.5);
  if (nextZ === currentZ) return view;
  const worldX = (screenX - view.x) / currentZ;
  const worldY = (screenY - view.y) / currentZ;
  return {
    x: screenX - worldX * nextZ,
    y: screenY - worldY * nextZ,
    z: nextZ,
  };
}
