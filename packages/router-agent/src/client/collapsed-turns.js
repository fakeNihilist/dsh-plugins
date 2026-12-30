/**
 * Per-workspace collapsed turn chains. This is view state, so it stays in
 * browser storage instead of the project sidecar and survives leaving the
 * Router panel or switching workspaces.
 */
export const COLLAPSED_TURNS_KEY = 'dsh-router-agent:collapsed-turns:v1';
export const MAX_COLLAPSED_SESSIONS = 2000;

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function defaultStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function normalize(value) {
  const clean = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return clean;
  for (const [project, ids] of Object.entries(value)) {
    if (!project || UNSAFE_KEYS.has(project) || !Array.isArray(ids)) continue;
    const seen = new Set();
    const list = [];
    for (const id of ids) {
      if (typeof id !== 'string' || !id || id.length > 256 || seen.has(id)) continue;
      seen.add(id);
      list.push(id);
      if (list.length >= MAX_COLLAPSED_SESSIONS) break;
    }
    if (list.length > 0) clean[project] = list;
  }
  return clean;
}

/** Load the collapsed Session ids for every workspace. */
export function readCollapsedTurns(storage = defaultStorage()) {
  if (!storage) return {};
  try {
    const raw = storage.getItem(COLLAPSED_TURNS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return normalize(parsed?.version === 1 ? parsed.projects : null);
  } catch {
    return {};
  }
}

/** Replace the map; empty maps remove the storage key entirely. */
export function writeCollapsedTurns(projects, storage = defaultStorage()) {
  if (!storage) return false;
  const clean = normalize(projects);
  try {
    if (Object.keys(clean).length === 0) storage.removeItem(COLLAPSED_TURNS_KEY);
    else storage.setItem(COLLAPSED_TURNS_KEY, JSON.stringify({ version: 1, projects: clean }));
    return true;
  } catch {
    return false;
  }
}
