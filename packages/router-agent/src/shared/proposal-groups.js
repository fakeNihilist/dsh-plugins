/**
 * Merge the split points of one task that target the same Session into a
 * single delivery unit. Shared by the Host (actual dispatch) and the panel
 * (display hints, one-click dispatch) so both agree on what will be merged.
 */

/** Stable key for proposals whose split points share one route target. */
export function proposalMergeKey(proposal) {
  if (!proposal || proposal.action !== 'route' || proposal.splitPoint !== true) return null;
  if (!proposal.targetSessionId || !proposal.sourceTask) return null;
  const composer = proposal.composer ?? {};
  const attachments = (proposal.attachments ?? [])
    .map((attachment) => attachment?.id ?? attachment?.name ?? '')
    .join(',');
  return JSON.stringify([
    proposal.project ?? '',
    proposal.sourceTask,
    proposal.targetSessionId,
    composer.mode ?? '',
    composer.permissions ?? '',
    composer.auto === true,
    attachments,
  ]);
}

/** Render several split points as one bullet list, preserving inner line breaks. */
export function mergePointTasks(tasks) {
  return tasks
    .map((task) => String(task ?? '').trim())
    .filter(Boolean)
    .map((task) => {
      const lines = task.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      return lines
        .map((line, index) => (index === 0 ? `- ${line}` : `  ${line}`))
        .join('\n');
    })
    .join('\n');
}

/**
 * Group pending proposals in display order. Only split route points from the
 * same original task, delivered to the same Session with the same settings
 * and attachments, merge; every other proposal stays on its own.
 */
export function groupPendingProposals(proposals) {
  const groups = [];
  const byKey = new Map();
  for (const proposal of proposals ?? []) {
    const key = proposalMergeKey(proposal);
    const existing = key ? byKey.get(key) : null;
    if (existing) {
      existing.members.push(proposal);
      continue;
    }
    const group = {
      key: key ?? `single:${proposal.token}`,
      primary: proposal,
      members: [proposal],
      tokens: [],
      merged: false,
      task: proposal.task,
    };
    if (key) byKey.set(key, group);
    groups.push(group);
  }
  for (const group of groups) {
    group.tokens = group.members.map((member) => member.token);
    group.merged = group.members.length > 1;
    if (group.merged) group.task = mergePointTasks(group.members.map((member) => member.task));
  }
  return groups;
}
