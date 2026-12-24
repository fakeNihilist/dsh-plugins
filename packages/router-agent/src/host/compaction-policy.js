/**
 * Defaults and pure guards for the project-local policy that stops handing new
 * tasks to heavily compacted sessions. Such sessions stay indexed and visible
 * on the canvas, but are no longer valid route targets.
 *
 * The thresholds are inclusive: a session qualifies once its successful
 * compactions reach `compactionBlockCount` AND its current context occupancy
 * reaches `compactionBlockPercent`.
 */
export const COMPACTION_BLOCK_DEFAULTS = Object.freeze({
  autoBlockDispatchOnCompaction: true,
  compactionBlockCount: 3,
  compactionBlockPercent: 40,
});

export const COMPACTION_BLOCK_COUNT_MAX = 1000;

/** Parse a positive integer compaction count; null when the value is invalid. */
export function parseCompactionBlockCount(value) {
  const count = Number(value);
  return Number.isInteger(count) && count >= 1 && count <= COMPACTION_BLOCK_COUNT_MAX
    ? count
    : null;
}

/** Parse an integer context occupancy percentage in 1..100; null when invalid. */
export function parseCompactionBlockPercent(value) {
  const percent = Number(value);
  return Number.isInteger(percent) && percent >= 1 && percent <= 100 ? percent : null;
}

/**
 * Whether a tracked session should stop receiving new tasks. Unknown occupancy
 * (null/undefined/non-finite) never triggers the policy.
 */
export function shouldBlockDispatch(settings, { compactions, percent } = {}) {
  if (settings?.autoBlockDispatchOnCompaction !== true) return false;
  const count = Number(settings?.compactionBlockCount ?? COMPACTION_BLOCK_DEFAULTS.compactionBlockCount);
  const threshold = Number(
    settings?.compactionBlockPercent ?? COMPACTION_BLOCK_DEFAULTS.compactionBlockPercent,
  );
  const seen = Number(compactions);
  return (
    Number.isFinite(seen) &&
    seen >= count &&
    typeof percent === 'number' &&
    Number.isFinite(percent) &&
    percent >= threshold
  );
}
