/**
 * Tracks dispatch history rows already known to the panel, scoped to one
 * project. The first observation of a project — and every later switch to a
 * different project — seeds the seen ids from that project's existing history,
 * so old auto-executed rows never surface as fresh events.
 */
export function createHistoryWatcher() {
  let project = null;
  let seen = new Set();
  return {
    /**
     * @param {string|null} projectKey currently selected project
     * @param {Array<{id?: string, mode?: string}>} rows current dispatch history
     * @returns {{ switched: boolean, fresh: Array<object> }}
     */
    observe(projectKey, rows) {
      if (!projectKey) return { switched: false, fresh: [] };
      const list = Array.isArray(rows) ? rows : [];
      if (project !== projectKey) {
        project = projectKey;
        seen = new Set();
        for (const row of list) {
          if (row?.id !== undefined && row?.id !== null && row.id !== '') seen.add(row.id);
        }
        return { switched: true, fresh: [] };
      }
      const fresh = [];
      for (const row of list) {
        const id = row?.id;
        if (id === undefined || id === null || id === '' || seen.has(id)) continue;
        seen.add(id);
        fresh.push(row);
      }
      return { switched: false, fresh };
    },
  };
}

/** Toast copy for an auto-executed dispatch row. */
export function autoDispatchNotice(row) {
  return `自动执行：${row?.targetTitle ?? row?.targetSessionId ?? '新会话'} · 已发送`;
}
