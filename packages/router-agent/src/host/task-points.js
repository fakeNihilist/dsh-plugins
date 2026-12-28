/** Maximum number of split-point proposals accepted for one original task. */
export const MAX_TASK_POINTS = 12;

const POINT_PREFIX = /^(?:[-*+•·]\s+|\d+\s*[.)、．:：]\s*|[（(]\s*(?:\d+|[一二三四五六七八九十百]+)\s*[)）]\s*|[一二三四五六七八九十百]+[、.．]\s*)/;

const flat = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

/**
 * Extract explicit bullet / numbered points from a task. Only multi-line lists
 * with at least two items qualify; indented non-bullet lines continue the
 * previous item. Returns item text without the leading list marker.
 */
export function extractTaskPoints(value) {
  const lines = String(value ?? '').replace(/\r\n?/g, '\n').split('\n');
  const points = [];
  let current = null;
  const flush = () => {
    const text = flat(current);
    if (text) points.push(text);
    current = null;
  };
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flush();
      continue;
    }
    const match = trimmed.match(POINT_PREFIX);
    if (match) {
      flush();
      current = trimmed.slice(match[0].length);
    } else if (current && /^\s+/.test(line)) {
      current = `${current} ${trimmed}`;
    } else {
      flush();
    }
  }
  flush();
  return points.length >= 2 ? points : [];
}

/**
 * Match the RA's proposed point to an explicit item of the user's task.
 * Leading list markers on the candidate are tolerated, but invented splits
 * are rejected. Returns the canonical point text, or null.
 */
export function resolveTaskPoint(original, candidate) {
  const wanted = String(candidate ?? '').trim();
  if (!wanted) return null;
  const points = extractTaskPoints(original);
  if (points.length === 0) return null;
  const candidateText = flat(wanted.replace(POINT_PREFIX, ''));
  const available = new Set(points.map(flat));
  return available.has(candidateText) ? candidateText : null;
}
