/**
 * Per-workspace composer drafts. They stay in the browser (not in the project
 * sidecar) so unsent text survives panel unmounts, navigation and page reloads
 * without generating Host writes on every keystroke.
 */
export const TASK_DRAFT_KEY = 'dsh-router-agent:task-drafts:v1';
export const ATTACHMENT_DRAFT_KEY = 'dsh-router-agent:attachment-drafts:v1';
export const MAX_DRAFT_ATTACHMENTS = 8;

const ATTACHMENT_ID = /^[A-Za-z0-9_-]{1,80}$/;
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
  for (const [project, draft] of Object.entries(value)) {
    if (!project || UNSAFE_KEYS.has(project)) continue;
    if (typeof draft !== 'string' || draft.length === 0) continue;
    clean[project] = draft;
  }
  return clean;
}

function cleanAttachment(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const id = typeof value.id === 'string' ? value.id : '';
  if (!ATTACHMENT_ID.test(id)) return null;
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  const size = value.size;
  if (!name || typeof size !== 'number' || !Number.isFinite(size) || size < 0) return null;
  return {
    id,
    name: name.slice(0, 255),
    size,
    type: typeof value.type === 'string' ? value.type.slice(0, 120) : '',
  };
}

function normalizeAttachmentList(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const entry of value) {
    const item = cleanAttachment(entry);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
    if (out.length >= MAX_DRAFT_ATTACHMENTS) break;
  }
  return out;
}

function normalizeAttachments(value) {
  const clean = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return clean;
  for (const [project, list] of Object.entries(value)) {
    if (!project || UNSAFE_KEYS.has(project)) continue;
    const items = normalizeAttachmentList(list);
    if (items.length > 0) clean[project] = items;
  }
  return clean;
}

/** Load all drafts; malformed or unavailable browser storage degrades to none. */
export function readTaskDrafts(storage = defaultStorage()) {
  if (!storage) return {};
  try {
    const raw = storage.getItem(TASK_DRAFT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return normalize(parsed?.version === 1 ? parsed.drafts : null);
  } catch {
    return {};
  }
}

/** Replace the draft map. Empty maps remove the storage key entirely. */
export function writeTaskDrafts(drafts, storage = defaultStorage()) {
  if (!storage) return false;
  const clean = normalize(drafts);
  try {
    if (Object.keys(clean).length === 0) storage.removeItem(TASK_DRAFT_KEY);
    else storage.setItem(TASK_DRAFT_KEY, JSON.stringify({ version: 1, drafts: clean }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Load already-uploaded composer attachments per workspace. Only references
 * and display metadata are stored; file bytes remain in the Host sidecar.
 */
export function readAttachmentDrafts(storage = defaultStorage()) {
  if (!storage) return {};
  try {
    const raw = storage.getItem(ATTACHMENT_DRAFT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return normalizeAttachments(parsed?.version === 1 ? parsed.drafts : null);
  } catch {
    return {};
  }
}

/** Replace the attachment draft map. Empty maps remove the storage key. */
export function writeAttachmentDrafts(drafts, storage = defaultStorage()) {
  if (!storage) return false;
  const clean = normalizeAttachments(drafts);
  try {
    if (Object.keys(clean).length === 0) storage.removeItem(ATTACHMENT_DRAFT_KEY);
    else storage.setItem(ATTACHMENT_DRAFT_KEY, JSON.stringify({ version: 1, drafts: clean }));
    return true;
  } catch {
    return false;
  }
}
