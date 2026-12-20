/**
 * Normalize a Session's completed-turn boundaries for the canvas turn chain:
 * positive integer turns only, de-duplicated (the last boundary for a turn
 * wins) and ordered chronologically. Labels and times get display fallbacks.
 */
export function normalizeTurns(boundaries) {
  const byTurn = new Map();
  for (const boundary of Array.isArray(boundaries) ? boundaries : []) {
    const turn = Number(boundary?.turn);
    if (!Number.isInteger(turn) || turn < 1) continue;
    byTurn.set(turn, boundary);
  }
  return [...byTurn.entries()]
    .sort(([left], [right]) => left - right)
    .map(([turn, boundary]) => ({
      turn,
      atSeq: boundary?.atSeq,
      label: String(boundary?.label ?? '').trim() || `第 ${turn} 轮`,
      timeLabel: typeof boundary?.timeLabel === 'string' ? boundary.timeLabel.trim() : '',
    }));
}
