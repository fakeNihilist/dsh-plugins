/** Maximum number of split-point proposals accepted for one original task. */
export const MAX_TASK_POINTS = 12;

const POINT_PREFIX = /^(?:[-*+•·]\s+|\d+\s*[.)、．:：]\s*|[（(]\s*(?:\d+|[一二三四五六七八九十百]+)\s*[)）]\s*|[一二三四五六七八九十百]+[、.．]\s*)/;

const flat = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

/**
 * Extract explicit bullet / numbered points from a task. Only multi-line lists
 * with at least two items qualify; following non-bullet lines continue the
 * previous item until a blank line or the next marker (users often omit
 * indentation, e.g. "- 要求：\n#1 ...\n#2 ..."). Returns item text without the
 * leading list marker, keeping continuation lines so no task text is lost.
 */
export function extractTaskPoints(value) {
  const lines = String(value ?? '').replace(/\r\n?/g, '\n').split('\n');
  const points = [];
  let current = null;
  const flush = () => {
    const text = (current ?? [])
      .map((line) => flat(line))
      .filter(Boolean)
      .join('\n');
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
      current = [trimmed.slice(match[0].length)];
    } else if (current !== null) {
      current.push(trimmed);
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
  return points.find((point) => flat(point) === candidateText) ?? null;
}
