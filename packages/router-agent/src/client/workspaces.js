/**
 * Normalize the all-sessions response into workspace groups.
 *
 * A current Host returns `{ groups }` for `allSessions({ all: true })`. A Host
 * still running an older plugin build ignores `all` and returns only the
 * selected project's `{ items }`; synthesize the groups from one legacy
 * per-project read so the settings pane can always manage every workspace.
 */
export async function collectWorkspaceGroups(first, projects, selected, readItems) {
  if (Array.isArray(first?.groups)) return first.groups;
  if (!Array.isArray(first?.items)) return [];
  const groups = [];
  for (const row of Array.isArray(projects) ? projects : []) {
    const one = row.project === selected ? first : await readItems(row.project);
    if (!Array.isArray(one?.items)) continue;
    if (one.items.length === 0) continue;
    groups.push({
      project: row.project,
      name: row.name ?? row.project,
      tracked: one.items.filter((item) => item.tracked).length,
      total: one.items.length,
      lastActiveAt: row.lastActiveAt ?? 0,
      sessions: one.items,
    });
  }
  return groups;
}
