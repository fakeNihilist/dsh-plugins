import { constants as fsConstants, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { lstat, mkdir, open, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { writeBuffer, writeJson, writeJsonLines, writeText } from './util/json.js';
import { withFileLock, withLock } from './util/atomic.js';
import {
  COMPACTION_BLOCK_DEFAULTS,
  parseCompactionBlockCount,
  parseCompactionBlockPercent,
} from './compaction-policy.js';

const SIDECAR = '.dsh_RA';
const SIDECAR_DIRS = Object.freeze(['sessions', 'proposals', 'uploads', 'diagnostics']);
const LOCK_DIRS = Object.freeze(['.lock', '.lock.reclaim']);
/** `O_NOFOLLOW` is POSIX-only; Windows relies on the lstat guard instead. */
const NOFOLLOW = typeof fsConstants.O_NOFOLLOW === 'number' ? fsConstants.O_NOFOLLOW : 0;
const DAY = 24 * 3600 * 1000;
/** How long a Host-sent Router prompt can be matched to its task context. */
const TASK_CONTEXT_TTL = 7 * DAY;
/** Bound on retained Host task contexts so the sidecar cannot grow forever. */
const TASK_CONTEXT_LIMIT = 200;
/** Serialized byte budget for one dispatch history row. */
const HISTORY_MAX_BYTES = 200 * 1024;
/** Per-field character bounds for dispatch history rows. */
const HISTORY_STRING_LIMITS = Object.freeze({
  id: 120,
  at: 40,
  task: 20000,
  answer: 8000,
  error: 2000,
  reason: 1000,
  targetTitle: 200,
  title: 200,
  targetSessionId: 120,
  result: 40,
  action: 20,
  mode: 20,
  name: 200,
});

/**
 * Error thrown when a `.dsh_RA` path is a symbolic link, junction, reparse
 * point, or resolves outside the project directory. Every sidecar read,
 * write and cleanup refuses such paths instead of following them.
 */
export class SidecarSecurityError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SidecarSecurityError';
    this.code = 'ESIDECARUNSAFE';
  }
}

function unsafeSidecar(segments) {
  return new SidecarSecurityError(
    `refusing to follow unsafe sidecar path: ${segments.map(String).join('/')}`,
  );
}

function isInside(parent, child) {
  const rel = relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Validate path components relative to `.dsh_RA` and prepend the sidecar name. */
function sidecarSegments(parts) {
  const list = Array.isArray(parts) ? parts : [parts];
  if (list.length === 0) throw new SidecarSecurityError('invalid sidecar path');
  for (const part of list) {
    if (
      typeof part !== 'string' ||
      part.length === 0 ||
      part === '.' ||
      part === '..' ||
      part.includes('/') ||
      part.includes('\\') ||
      part.includes('\0')
    ) {
      throw new SidecarSecurityError('invalid sidecar path segment');
    }
  }
  return [SIDECAR, ...list];
}

async function lstatIfExists(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return null;
    throw error;
  }
}

function lstatIfExistsSync(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return null;
    throw error;
  }
}

/**
 * Walk every component below the project with lstat, rejecting links and
 * verifying the resolved real path stays inside the project directory.
 * Returns null when the target or one of its ancestors is missing.
 */
async function inspectSidecarPath(project, segments) {
  const root = resolve(project);
  let projectReal;
  try {
    projectReal = await realpath(root);
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return null;
    throw error;
  }
  let current = root;
  let info = null;
  for (let index = 0; index < segments.length; index += 1) {
    current = join(current, segments[index]);
    info = await lstatIfExists(current);
    if (!info) return null;
    if (info.isSymbolicLink()) throw unsafeSidecar(segments.slice(0, index + 1));
    if (index < segments.length - 1 && !info.isDirectory()) return null;
  }
  let resolved;
  try {
    resolved = await realpath(current);
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return null;
    throw error;
  }
  if (!isInside(projectReal, resolved)) throw unsafeSidecar(segments);
  return info;
}

/** Synchronous twin used by `peekSettingsSync()` during prompt assembly. */
function inspectSidecarPathSync(project, segments) {
  const root = resolve(project);
  let projectReal;
  try {
    projectReal = realpathSync(root);
  } catch {
    return null;
  }
  let current = root;
  let info = null;
  for (let index = 0; index < segments.length; index += 1) {
    current = join(current, segments[index]);
    info = lstatIfExistsSync(current);
    if (!info) return null;
    if (info.isSymbolicLink()) throw unsafeSidecar(segments.slice(0, index + 1));
    if (index < segments.length - 1 && !info.isDirectory()) return null;
  }
  let resolved;
  try {
    resolved = realpathSync(current);
  } catch {
    return null;
  }
  if (!isInside(projectReal, resolved)) throw unsafeSidecar(segments);
  return info;
}

async function guardSidecarDir(project, subdir = null) {
  const segments = subdir ? [SIDECAR, subdir] : [SIDECAR];
  const info = await inspectSidecarPath(project, segments);
  if (!info) return null;
  if (!info.isDirectory()) throw unsafeSidecar(segments);
  return info;
}

/** Return lstat info for a safe regular sidecar file, null when missing. */
async function guardSidecarFile(project, parts) {
  const segments = sidecarSegments(parts);
  const info = await inspectSidecarPath(project, segments);
  if (!info) return null;
  if (!info.isFile()) throw unsafeSidecar(segments);
  return info;
}

/**
 * Create the sidecar (or one managed directory) one component at a time,
 * rejecting links before mkdir so creation can never traverse a link target.
 */
async function ensureSidecarDirectory(project, segments) {
  const root = resolve(project);
  let projectReal;
  try {
    projectReal = await realpath(root);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
    await mkdir(root, { recursive: true });
    projectReal = await realpath(root);
  }
  let current = root;
  for (let index = 0; index < segments.length; index += 1) {
    current = join(current, segments[index]);
    let info = await lstatIfExists(current);
    if (!info) {
      try {
        await mkdir(current);
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error;
      }
      info = await lstat(current);
    }
    if (info.isSymbolicLink()) throw unsafeSidecar(segments.slice(0, index + 1));
    if (!info.isDirectory()) throw unsafeSidecar(segments.slice(0, index + 1));
    const resolved = await realpath(current);
    if (!isInside(projectReal, resolved)) throw unsafeSidecar(segments.slice(0, index + 1));
  }
}

/**
 * Open a sidecar file for reading without following links: lstat guard for
 * Windows, `O_NOFOLLOW` and a post-open fstat for POSIX.
 */
async function openSidecarRead(project, parts) {
  const segments = sidecarSegments(parts);
  const info = await inspectSidecarPath(project, segments);
  if (!info) return null;
  if (!info.isFile()) throw unsafeSidecar(segments);
  const full = join(resolve(project), ...segments);
  let handle;
  try {
    handle = await open(full, fsConstants.O_RDONLY | NOFOLLOW);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    if (error?.code === 'ELOOP') throw unsafeSidecar(segments);
    throw error;
  }
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) throw unsafeSidecar(segments);
    return { handle, stats };
  } catch (error) {
    await handle.close().catch(() => {});
    throw error;
  }
}

async function readSidecarFile(project, parts, encoding = 'utf8') {
  const opened = await openSidecarRead(project, parts);
  if (!opened) return null;
  try {
    const data =
      encoding === null
        ? await opened.handle.readFile()
        : await opened.handle.readFile({ encoding });
    return { stats: opened.stats, data };
  } finally {
    await opened.handle.close().catch(() => {});
  }
}

function parseJsonOrNull(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function parseJsonLines(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      // A torn line is expected after a crash; complete lines stay.
    }
  }
  return rows;
}

async function readSidecarJsonLines(project, parts) {
  const read = await readSidecarFile(project, parts, 'utf8');
  return read ? parseJsonLines(read.data) : [];
}

/** Append one JSON line without following a symlinked history file. */
async function appendSidecarLine(project, parts, value) {
  const segments = sidecarSegments(parts);
  const info = await inspectSidecarPath(project, segments);
  if (info && !info.isFile()) throw unsafeSidecar(segments);
  const full = join(resolve(project), ...segments);
  let handle;
  try {
    handle = await open(
      full,
      fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_APPEND | NOFOLLOW,
      0o600,
    );
  } catch (error) {
    if (error?.code === 'ELOOP') throw unsafeSidecar(segments);
    throw error;
  }
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) throw unsafeSidecar(segments);
    await handle.appendFile(`${JSON.stringify(value)}\n`, 'utf8');
  } finally {
    await handle.close().catch(() => {});
  }
}

async function readSidecarJsonLinesTail(project, parts, maxBytes = 2 * 1024 * 1024) {
  const opened = await openSidecarRead(project, parts);
  if (!opened) return [];
  try {
    const { handle, stats } = opened;
    const size = stats.size;
    const length = Math.min(size, Math.max(1, maxBytes));
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    let text = buffer.toString('utf8');
    if (length < size) {
      const first = text.indexOf('\n');
      text = first >= 0 ? text.slice(first + 1) : '';
    }
    return parseJsonLines(text);
  } finally {
    await opened.handle.close().catch(() => {});
  }
}

/**
 * Read one JSON file under `.dsh_RA` without following links. Returns
 * `fallback` when the file is missing, corrupt, or reaches outside the project.
 *
 * @param {string} project Project directory.
 * @param {string[]} parts Path segments relative to `.dsh_RA`.
 * @param {unknown} [fallback] Value returned for any unsafe/unreadable file.
 */
export async function readSidecarJson(project, parts, fallback = null) {
  try {
    const read = await readSidecarFile(project, parts, 'utf8');
    if (!read) return fallback;
    return JSON.parse(read.data);
  } catch {
    return fallback;
  }
}

/**
 * Whether `parts` names a safe regular file inside the project's sidecar.
 * Links, directories, and paths escaping the project all return false.
 */
export async function sidecarFileExists(project, parts) {
  try {
    return (await guardSidecarFile(project, parts)) !== null;
  } catch {
    return false;
  }
}

function boundHistoryValue(value, depth, scale, key) {
  if (typeof value === 'string') {
    const base = HISTORY_STRING_LIMITS[key] ?? 2000;
    const limit = Math.max(1, Math.floor(base * scale));
    return value.length > limit ? value.slice(0, limit) : value;
  }
  if (Array.isArray(value)) {
    const max = key === 'attachments' ? 32 : 100;
    return value.slice(0, max).map((item) => boundHistoryValue(item, depth + 1, scale, key));
  }
  if (value && typeof value === 'object') {
    if (depth >= 8) return null;
    const out = {};
    let keys = 0;
    for (const [name, item] of Object.entries(value)) {
      if (keys >= 200) break;
      if (name === '__proto__' || name === 'constructor' || name === 'prototype') continue;
      out[name] = boundHistoryValue(item, depth + 1, scale, name);
      keys += 1;
    }
    return out;
  }
  return value;
}

/**
 * Bound every string in one dispatch history row so a serialized line stays
 * far below the tail read budget and can never be dropped as one huge row.
 * Field limits follow the documented shape; the serialized size cap trims
 * further only for pathological rows.
 */
function boundHistoryRow(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
  let scale = 1;
  let bounded = row;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    bounded = boundHistoryValue(row, 0, scale, '');
    let serialized;
    try {
      serialized = JSON.stringify(bounded);
    } catch {
      return row;
    }
    if (Buffer.byteLength(serialized) <= HISTORY_MAX_BYTES) break;
    scale /= 2;
  }
  return bounded;
}

const AUTO_ASK_VALUES = new Set(['keep', 'suggest', 'decide']);
const LAYOUT_VALUES = new Set(['vertical', 'horizontal']);
const COMPOSER_MODES = new Set(['plan', 'standard']);
const COMPOSER_PERMISSIONS = new Set(['read-only', 'workspace-write', 'danger-full-access']);

function normalizeTrackingDays(value, fallback) {
  return Number.isInteger(value) && value >= 1 && value <= 365 ? value : fallback;
}

function normalizeModelSelection(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const provider = typeof value.provider === 'string' ? value.provider : '';
  const model = typeof value.model === 'string' ? value.model : '';
  if (!provider.trim() || !model.trim()) return null;
  const effort =
    typeof value.reasoningEffort === 'string' && value.reasoningEffort.trim() !== ''
      ? value.reasoningEffort
      : null;
  return effort === null ? { provider, model } : { provider, model, reasoningEffort: effort };
}

function normalizeComposer(value, fallback) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    mode: COMPOSER_MODES.has(source.mode) ? source.mode : fallback.mode,
    permissions: COMPOSER_PERMISSIONS.has(source.permissions)
      ? source.permissions
      : fallback.permissions,
    auto: typeof source.auto === 'boolean' ? source.auto : fallback.auto,
  };
}

function cleanPrompt(value, fallback) {
  return typeof value === 'string' ? value.replace(/\u0000/g, '').slice(0, 8000) : fallback;
}

/** Stable lookup key for one exact Host-sent RA prompt. */
function promptHash(text) {
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n').trimEnd();
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

const TERMINAL_PROPOSAL_STATUSES = new Set([
  'confirmed',
  'auto',
  'abandoned',
  'answered',
  'target-changed',
  'expired',
  'failed',
]);

const DEFAULT_SETTINGS = {
  layout: 'vertical',
  raModel: null,
  indexModel: null,
  defaultSessionModel: null,
  // How the Host treats an `ask` proposal while auto mode is on:
  // keep = still ask the user, suggest = auto-answer with the first option,
  // decide = forbid asking and force the RA to pick route/fork/new.
  autoAsk: 'keep',
  trackingDays: 7,
  // Whether the canvas renders one node per completed turn under each
  // Session. Off by default; only the explicit Settings toggle turns it on.
  showTurns: false,
  // Project-local Router instructions sent with each routing task. Empty
  // keeps the built-in router policy only.
  routerPrompt: '',
  // Project-local Router Agent system prompt. Empty keeps the built-in policy.
  raSystemPrompt: '',
  // When the Router Agent chooses `new`, generate a handoff pack with the
  // target task by default. The switch is snapshotted onto each new proposal.
  newSessionHandoff: true,
  // Allow the RA to submit one proposal per explicit bullet/numbered point in
  // the user's task. Off keeps the whole task as a single dispatch.
  pointDispatch: true,
  // Stop handing new tasks to a session once it has been successfully
  // compacted at least `compactionBlockCount` times and its current context
  // occupancy is at least `compactionBlockPercent`%. The session stays indexed
  // and visible; unknown occupancy never triggers. Both thresholds are inclusive.
  ...COMPACTION_BLOCK_DEFAULTS,
  composer: { mode: 'standard', permissions: 'workspace-write', auto: false },
};

const DEFAULT_STATE = (project) => ({
  version: 1,
  project,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  raSessionId: null,
  tracking: { days: 7 },
  stopped: {},
  pinned: {},
  // Sessions the compaction policy marked as no longer receiving new tasks.
  dispatchBlocked: {},
  // User-arranged Session positions in world coordinates.
  positions: {},
  lineage: {},
  titles: {},
  settings: structuredClone(DEFAULT_SETTINGS),
  onboarding: {
    status: 'awaiting',
    total: 0,
    done: 0,
    startedAt: null,
    completedAt: null,
    current: null,
    failed: [],
  },
  summary: {},
});

/**
 * One project's `.dsh_RA` sidecar.
 *
 * Everything the Router knows that is not already in DSH's session logs lives
 * here: tracking decisions, generated briefs, proposals, dispatch history,
 * settings, and probe diagnostics. Writes are atomic and serialized per
 * project both in-process and across DSH Hosts (Desktop plus `dsh web`) that
 * serve the same directory. The directory is intentionally project-local, not
 * a DSH storage domain, and ships a `.gitignore` so it does not pollute the
 * repository.
 */
export class ProjectStore {
  constructor(cwd, options = {}) {
    this.project = resolve(cwd);
    this.root = join(this.project, SIDECAR);
    this.statePath = join(this.root, 'state.json');
    this.turnsPath = join(this.root, 'turns.json');
    this.envelopeSecretPath = join(this.root, '.envelope-key');
    this.envelopeSecretValue = null;
    this.envelopeSecretPromise = null;
    this.sessionsDir = join(this.root, 'sessions');
    this.proposalsDir = join(this.root, 'proposals');
    this.uploadsDir = join(this.root, 'uploads');
    this.diagnosticsDir = join(this.root, 'diagnostics');
    this.historyPath = join(this.root, 'dispatch.jsonl');
    this.maxHistory = Math.max(10, Math.min(1000, Number(options.maxHistory) || 100));
    this.state = null;
    this.stateMtime = null;
    this.ready = null;
    this.historyAppends = 0;
    this.lastPrunedProposals = 0;
  }

  async ensure() {
    if (!this.ready) {
      this.ready = this.initialize().catch((error) => {
        this.ready = null;
        this.state = null;
        throw error;
      });
    }
    return this.ready;
  }

  /** Reject a pre-planted link in the lock directories used by withFileLock. */
  async assertLockDirsSafe() {
    for (const name of LOCK_DIRS) {
      const info = await inspectSidecarPath(this.project, [SIDECAR, name]);
      if (!info) continue;
      if (!info.isDirectory()) throw unsafeSidecar([SIDECAR, name]);
      // withFileLock reads its owner record; never let that follow a link.
      const owner = await inspectSidecarPath(this.project, [SIDECAR, name, 'owner.json']);
      if (owner && !owner.isFile()) throw unsafeSidecar([SIDECAR, name, 'owner.json']);
    }
  }

  /** Cross-process sidecar lock that refuses linked lock directories first. */
  async withFileLockSafe(work) {
    await this.assertLockDirsSafe();
    return withFileLock(this.root, work);
  }

  async initialize() {
    // Validate (or create) the sidecar and its managed directories one level
    // at a time. Any symlink/junction/reparse point in the chain is rejected
    // before anything is written, so creation and cleanup never reach a link
    // target.
    await ensureSidecarDirectory(this.project, [SIDECAR]);
    for (const directory of SIDECAR_DIRS) {
      await ensureSidecarDirectory(this.project, [SIDECAR, directory]);
    }
    await this.assertLockDirsSafe();
    const ignore = join(this.root, '.gitignore');
    const ignoreText = '*\n';
    const existingIgnore = await guardSidecarFile(this.project, ['.gitignore']);
    if (!existingIgnore) {
      try {
        // The directory ignores itself, so `git status` stays clean even before
        // the user adds `.dsh_RA/` to the repository's root ignore file.
        await writeFile(ignore, ignoreText, { flag: 'wx' });
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error;
      }
    }
    // Re-check after creation: a link raced in by another process is still
    // rejected instead of being read or overwritten through.
    if (await guardSidecarFile(this.project, ['.gitignore'])) {
      // Older plugin versions kept `!.gitignore`, which made git report the
      // directory as untracked. Upgrade that one file in place.
      let current = '';
      try {
        const read = await readSidecarFile(this.project, ['.gitignore'], 'utf8');
        current = read ? read.data : '';
      } catch (error) {
        if (error instanceof SidecarSecurityError) throw error;
      }
      if (current !== ignoreText) await writeText(ignore, ignoreText).catch(() => {});
    }

    let stored = null;
    let corrupt = false;
    try {
      const read = await readSidecarFile(this.project, ['state.json'], 'utf8');
      if (read) stored = JSON.parse(read.data);
    } catch (error) {
      if (error instanceof SidecarSecurityError) throw error;
      corrupt = true;
    }
    if (corrupt) {
      // Keep the broken file for diagnosis instead of silently replacing it.
      const info = await guardSidecarFile(this.project, ['state.json']);
      if (info) {
        await rename(this.statePath, `${this.statePath}.corrupt-${Date.now()}`).catch(() => {});
      }
    }
    this.state = this.normalize(stored);
    if (stored !== null && typeof stored === 'object' && !Array.isArray(stored)) {
      this.stateMtime = await this.mtimeOf();
    } else {
      // Do not write defaults here. Two Hosts can initialize the same project
      // concurrently; a blind default write would race a first real update.
      // The first update (under both locks) creates the file from the merged
      // state.
      this.stateMtime = null;
    }
  }

  normalize(stored) {
    const base = DEFAULT_STATE(this.project);
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return base;
    const defaultSettings = base.settings;
    const savedSettings =
      stored.settings && typeof stored.settings === 'object' && !Array.isArray(stored.settings)
        ? stored.settings
        : {};
    // Build settings from the known defaults only: unknown keys are dropped
    // and every field is type-checked. Legal saved values (including
    // auto-execution and danger-full-access) are preserved as-is; the client
    // owns the trust decision for restoring elevated composer power.
    const settings = structuredClone(defaultSettings);
    settings.layout = LAYOUT_VALUES.has(savedSettings.layout)
      ? savedSettings.layout
      : defaultSettings.layout;
    settings.raModel = normalizeModelSelection(savedSettings.raModel);
    settings.indexModel = normalizeModelSelection(savedSettings.indexModel);
    settings.defaultSessionModel = normalizeModelSelection(savedSettings.defaultSessionModel);
    settings.autoAsk = AUTO_ASK_VALUES.has(savedSettings.autoAsk)
      ? savedSettings.autoAsk
      : defaultSettings.autoAsk;
    // Older sidecars kept the tracking window under `state.tracking.days`.
    // Keep following it until the user saves the new setting.
    settings.trackingDays = Object.hasOwn(savedSettings, 'trackingDays')
      ? normalizeTrackingDays(savedSettings.trackingDays, defaultSettings.trackingDays)
      : normalizeTrackingDays(stored.tracking?.days, defaultSettings.trackingDays);
    settings.showTurns =
      typeof savedSettings.showTurns === 'boolean'
        ? savedSettings.showTurns
        : defaultSettings.showTurns;
    settings.newSessionHandoff =
      typeof savedSettings.newSessionHandoff === 'boolean'
        ? savedSettings.newSessionHandoff
        : defaultSettings.newSessionHandoff;
    settings.pointDispatch =
      typeof savedSettings.pointDispatch === 'boolean'
        ? savedSettings.pointDispatch
        : defaultSettings.pointDispatch;
    // Migrate the short-lived "auto-stop indexing" keys from the previous
    // build. The policy now keeps indexing and only blocks new task handoffs.
    let autoBlock = savedSettings.autoBlockDispatchOnCompaction;
    if (!Object.hasOwn(savedSettings, 'autoBlockDispatchOnCompaction')
      && typeof savedSettings.autoStopIndexOnCompaction === 'boolean') {
      autoBlock = savedSettings.autoStopIndexOnCompaction;
    }
    settings.autoBlockDispatchOnCompaction =
      typeof autoBlock === 'boolean' ? autoBlock : defaultSettings.autoBlockDispatchOnCompaction;
    const rawCount =
      !Object.hasOwn(savedSettings, 'compactionBlockCount')
      && Object.hasOwn(savedSettings, 'compactionStopCount')
        ? savedSettings.compactionStopCount
        : savedSettings.compactionBlockCount;
    const rawPercent =
      !Object.hasOwn(savedSettings, 'compactionBlockPercent')
      && Object.hasOwn(savedSettings, 'compactionStopPercent')
        ? savedSettings.compactionStopPercent
        : savedSettings.compactionBlockPercent;
    settings.compactionBlockCount =
      parseCompactionBlockCount(rawCount) ?? defaultSettings.compactionBlockCount;
    settings.compactionBlockPercent =
      parseCompactionBlockPercent(rawPercent) ?? defaultSettings.compactionBlockPercent;
    settings.routerPrompt = cleanPrompt(savedSettings.routerPrompt, defaultSettings.routerPrompt);
    settings.raSystemPrompt = cleanPrompt(savedSettings.raSystemPrompt, defaultSettings.raSystemPrompt);
    settings.composer = normalizeComposer(savedSettings.composer, defaultSettings.composer);
    const onboarding = { ...base.onboarding, ...(stored.onboarding ?? {}) };
    // `idle` was the old name for “first run not started yet”. It used to start
    // indexing automatically; now the user has to confirm it explicitly.
    if (onboarding.status === 'idle') onboarding.status = 'awaiting';
    // `lastSeen` was written on every collect but never read. Drop it from
    // upgraded sidecars instead of carrying dead state forward.
    const rest = { ...stored };
    delete rest.lastSeen;
    delete rest.autoStopOverrides;
    const stopped = { ...(stored.stopped ?? {}) };
    const dispatchBlocked = {};
    if (stored.dispatchBlocked && typeof stored.dispatchBlocked === 'object'
      && !Array.isArray(stored.dispatchBlocked)) {
      for (const [sessionId, info] of Object.entries(stored.dispatchBlocked)) {
        if (!info || typeof info !== 'object') continue;
        dispatchBlocked[sessionId] = {
          ...info,
          reason: 'compaction',
          compactions: Number(info.compactions) || 0,
          percent: Number(info.percent) || 0,
        };
      }
    }
    // Older sidecars represented the compaction policy as an automatic stop.
    // Restore indexing for those rows and carry the decision into the new
    // "do not hand more tasks to this session" map instead.
    for (const [sessionId, info] of Object.entries(stopped)) {
      if (info?.reason !== 'compaction') continue;
      if (!dispatchBlocked[sessionId]) {
        dispatchBlocked[sessionId] = {
          at: typeof info.at === 'string' ? info.at : new Date().toISOString(),
          reason: 'compaction',
          compactions: Number(info.compactions) || 0,
          percent: Number(info.percent) || 0,
        };
      }
      delete stopped[sessionId];
    }
    const positions = {};
    if (stored.positions && typeof stored.positions === 'object' && !Array.isArray(stored.positions)) {
      for (const [sessionId, point] of Object.entries(stored.positions)) {
        if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) continue;
        positions[sessionId] = { x: point.x, y: point.y };
      }
    }
    return {
      ...base,
      ...rest,
      project: this.project,
      tracking: { ...base.tracking, ...(stored.tracking ?? {}) },
      stopped,
      pinned: { ...(stored.pinned ?? {}) },
      dispatchBlocked,
      positions,
      lineage: { ...(stored.lineage ?? {}) },
      titles: { ...(stored.titles ?? {}) },
      settings,
      onboarding,
      summary: { ...(stored.summary ?? {}) },
    };
  }

  async mtimeOf() {
    const info = await guardSidecarFile(this.project, ['state.json']);
    return info ? info.mtimeMs : null;
  }

  async writeState() {
    this.state.updatedAt = new Date().toISOString();
    await guardSidecarDir(this.project);
    await guardSidecarFile(this.project, ['state.json']);
    await writeJson(this.statePath, this.state);
    this.stateMtime = await this.mtimeOf();
  }

  /** Reload the cached state when another Host has written it. */
  async refreshIfChanged() {
    const mtime = await this.mtimeOf();
    if (mtime === null || mtime === this.stateMtime) return;
    try {
      const read = await readSidecarFile(this.project, ['state.json'], 'utf8');
      if (!read) return;
      this.state = this.normalize(JSON.parse(read.data));
      this.stateMtime = read.stats.mtimeMs;
    } catch (error) {
      if (error instanceof SidecarSecurityError) throw error;
      // A concurrent writer is mid-rename or the file is corrupt; keep the
      // last known state and let the next write repair it.
    }
  }

  async read() {
    await this.ensure();
    await this.refreshIfChanged();
    return this.state;
  }

  /**
   * Legacy per-project HMAC key for signed task envelopes emitted by older
   * versions. Retained so queued prompts written before the out-of-band
   * context store still verify after a Host restart.
   */
  async envelopeSecret() {
    if (this.envelopeSecretValue !== null) return this.envelopeSecretValue;
    if (this.envelopeSecretPromise !== null) return this.envelopeSecretPromise;
    const pending = (async () => {
      await this.ensure();
      let stored = null;
      try {
        const read = await readSidecarFile(this.project, ['.envelope-key'], 'utf8');
        stored = read ? read.data.trim() : null;
      } catch (error) {
        if (error instanceof SidecarSecurityError) throw error;
        // Missing/invalid key is replaced below.
      }
      if (stored && /^[0-9a-f]{64}$/.test(stored)) {
        this.envelopeSecretValue = stored;
        return stored;
      }
      const secret = randomBytes(32).toString('hex');
      try {
        // Reject a linked key file before the exclusive create; `wx` never
        // overwrites an existing link either.
        await guardSidecarFile(this.project, ['.envelope-key']);
        await writeFile(this.envelopeSecretPath, `${secret}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
        this.envelopeSecretValue = secret;
        return secret;
      } catch (error) {
        if (error?.code === 'EEXIST') {
          const read = await readSidecarFile(this.project, ['.envelope-key'], 'utf8');
          const existing = read ? read.data.trim() : '';
          if (/^[0-9a-f]{64}$/.test(existing)) {
            this.envelopeSecretValue = existing;
            return existing;
          }
        }
        throw error;
      }
    })();
    this.envelopeSecretPromise = pending;
    try {
      return await pending;
    } finally {
      if (this.envelopeSecretPromise === pending) this.envelopeSecretPromise = null;
    }
  }

  /**
   * Remember the Host-owned metadata behind one outgoing RA prompt, keyed by
   * the exact prompt text. The visible user message stays free of internal
   * markers; `ra_propose` looks this record up by the RA session's latest
   * message instead of parsing anything from the conversation.
   *
   * @param {{ sessionId: string, prompt: string, task: string, composer?: object, attachmentIds?: string[] }} input
   * @returns {Promise<object | null>} the stored record.
   */
  async rememberTaskContext({ sessionId, prompt, task, composer, attachmentIds = [] } = {}) {
    await this.ensure();
    const session = String(sessionId ?? '');
    const text = String(prompt ?? '');
    if (!session || !text) return null;
    const createdAt = Date.now();
    const entry = {
      sessionId: session,
      promptHash: promptHash(text),
      task: String(task ?? ''),
      composer: {
        mode: composer?.mode === 'plan' ? 'plan' : 'standard',
        permissions: ['read-only', 'workspace-write', 'danger-full-access'].includes(composer?.permissions)
          ? composer.permissions
          : 'workspace-write',
        auto: composer?.auto === true,
      },
      attachmentIds: Array.isArray(attachmentIds)
        ? attachmentIds
            .map((id) => (typeof id === 'string' ? id : id?.id))
            .filter((id) => typeof id === 'string' && id)
            .slice(0, 32)
        : [],
      createdAt,
      expiresAt: createdAt + TASK_CONTEXT_TTL,
    };
    return withLock(this.root, () =>
      this.withFileLockSafe(async () => {
        const read = await readSidecarFile(this.project, ['turns.json'], 'utf8');
        const stored = read ? parseJsonOrNull(read.data) : null;
        const current = Array.isArray(stored?.entries) ? stored.entries : [];
        const entries = current.filter((item) =>
          item &&
          typeof item.promptHash === 'string' &&
          Number(item.expiresAt) > createdAt &&
          !(item.sessionId === entry.sessionId && item.promptHash === entry.promptHash),
        );
        entries.push(entry);
        await guardSidecarFile(this.project, ['turns.json']);
        await writeJson(this.turnsPath, { version: 1, entries: entries.slice(-TASK_CONTEXT_LIMIT) });
        return entry;
      }),
    );
  }

  /**
   * Recover the Host-owned context for one exact user message in an RA
   * session. Returns null for manual messages and expired entries.
   *
   * @param {string} sessionId RA session id.
   * @param {string} prompt Visible user message text.
   * @returns {Promise<{ task: string, composer: object, attachmentIds: string[] } | null>}
   */
  async taskContextFor(sessionId, prompt) {
    await this.ensure();
    const session = String(sessionId ?? '');
    const text = String(prompt ?? '');
    if (!session || !text) return null;
    const hash = promptHash(text);
    const read = await readSidecarFile(this.project, ['turns.json'], 'utf8');
    const stored = read ? parseJsonOrNull(read.data) : null;
    const entries = Array.isArray(stored?.entries) ? stored.entries : [];
    const now = Date.now();
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const item = entries[index];
      if (!item || item.sessionId !== session || item.promptHash !== hash) continue;
      if (!(Number(item.expiresAt) > now)) return null;
      const task = typeof item.task === 'string' ? item.task : '';
      if (!task) return null;
      return {
        task,
        composer: {
          mode: item.composer?.mode === 'plan' ? 'plan' : 'standard',
          permissions: ['read-only', 'workspace-write', 'danger-full-access'].includes(item.composer?.permissions)
            ? item.composer.permissions
            : 'workspace-write',
          auto: item.composer?.auto === true,
        },
        attachmentIds: Array.isArray(item.attachmentIds)
          ? item.attachmentIds.filter((id) => typeof id === 'string' && id).slice(0, 32)
          : [],
      };
    }
    return null;
  }

  /**
   * Synchronous settings peek for callbacks that cannot await (notably the
   * Router Agent system-prompt provider during model assembly). Never creates
   * directories or mutates the sidecar; returns null when no readable state
   * exists yet.
   */
  peekSettingsSync() {
    try {
      const info = inspectSidecarPathSync(this.project, [SIDECAR, 'state.json']);
      if (!info || !info.isFile()) return null;
      return this.normalize(JSON.parse(readFileSync(this.statePath, 'utf8'))).settings;
    } catch {
      return null;
    }
  }

  async update(mutator) {
    await this.ensure();
    return withLock(this.root, () =>
      this.withFileLockSafe(async () => {
        let stored = null;
        try {
          const read = await readSidecarFile(this.project, ['state.json'], 'utf8');
          if (read) stored = JSON.parse(read.data);
        } catch (error) {
          if (error instanceof SidecarSecurityError) throw error;
          // Keep the current in-memory state when the file is missing or torn.
        }
        if (stored && typeof stored === 'object' && !Array.isArray(stored)) this.state = this.normalize(stored);
        const next = await mutator(this.state);
        if (next !== undefined) this.state = next;
        // Validate before writing so invalid patches are never persisted and a
        // legal composer saved here is not lost to a later in-memory update.
        this.state = this.normalize(this.state);
        await this.writeState();
        return this.state;
      }),
    );
  }

  async setSettings(patch) {
    return this.update((state) => {
      state.settings = {
        ...state.settings,
        ...patch,
        composer: { ...state.settings.composer, ...(patch.composer ?? {}) },
      };
    });
  }

  async setRASession(sessionId) {
    return this.update((state) => {
      state.raSessionId = sessionId;
    });
  }

  async stopSession(sessionId, extra = {}) {
    return this.update((state) => {
      state.stopped[sessionId] = {
        at: new Date().toISOString(),
        reason: extra.reason ?? 'manual',
        ...(extra.parentSessionId ? { parentSessionId: extra.parentSessionId } : {}),
      };
    });
  }

  async restoreSession(sessionId) {
    return this.update((state) => {
      delete state.stopped[sessionId];
    });
  }

  /** Clear every compaction-policy dispatch block (manual stops are separate). */
  async clearDispatchBlocks() {
    return this.update((state) => {
      state.dispatchBlocked = {};
    });
  }

  /** Persist one Session node's user-arranged world position. */
  async setPosition(sessionId, x, y) {
    return this.update((state) => {
      state.positions[sessionId] = { x, y };
    });
  }

  /** Drop every manual Session position so the next layout is fully automatic. */
  async clearPositions() {
    return this.update((state) => {
      state.positions = {};
    });
  }

  /**
   * Apply a batch of tracking decisions atomically.
   *
   * A checked Session is un-stopped and pinned, so both the tracking window
   * and an earlier manual stop cannot drop it. An unchecked Session loses its
   * pin and records a manual stop for the untracked list.
   */
  async setTracking({ track = [], untrack = [], parentOf = {} } = {}) {
    return this.update((state) => {
      const at = new Date().toISOString();
      for (const sessionId of track) {
        delete state.stopped[sessionId];
        state.pinned[sessionId] = true;
      }
      for (const sessionId of untrack) {
        delete state.pinned[sessionId];
        state.stopped[sessionId] = {
          at,
          reason: 'manual',
          ...(parentOf[sessionId] ? { parentSessionId: parentOf[sessionId] } : {}),
        };
      }
    });
  }

  async recordLineage(childId, parentId, { pin = false } = {}) {
    if (!parentId && !pin) return;
    return this.update((state) => {
      if (parentId) state.lineage[childId] = parentId;
      // A fork created by the Router is current activity even when its
      // inherited log ends days ago; pin it so the 7-day window cannot hide
      // the child the user just asked for.
      if (pin) state.pinned[childId] = true;
    });
  }

  async setTitle(sessionId, title, source = 'manual') {
    return this.update((state) => {
      state.titles[sessionId] = { title, source, updatedAt: new Date().toISOString() };
    });
  }

  async onboarding(patch) {
    return this.update((state) => {
      state.onboarding = { ...state.onboarding, ...patch };
    });
  }

  async mergeSummaries(entries) {
    if (!entries || Object.keys(entries).length === 0) return;
    const now = new Date().toISOString();
    return this.update((state) => {
      for (const [sessionId, summary] of Object.entries(entries)) {
        state.summary[sessionId] = { ...summary, updatedAt: now };
      }
    });
  }

  /** Prune derived state for sessions the project no longer has. */
  async pruneStateKeep(keepIds) {
    return this.update((state) => {
      for (const id of Object.keys(state.summary)) {
        if (!keepIds.has(id)) delete state.summary[id];
      }
      for (const id of Object.keys(state.positions)) {
        if (!keepIds.has(id)) delete state.positions[id];
      }
      for (const id of Object.keys(state.dispatchBlocked)) {
        if (!keepIds.has(id)) delete state.dispatchBlocked[id];
      }
    });
  }

  briefPath(sessionId) {
    const safe = String(sessionId ?? '');
    // Session ids come from the Host, but a single separator would escape the
    // same-project directory this store owns.
    if (!safe || safe === '.' || safe === '..' || safe !== basename(safe)) {
      throw new Error('invalid session id');
    }
    return join(this.sessionsDir, `${safe}.json`);
  }

  async getBrief(sessionId) {
    const path = this.briefPath(sessionId);
    const read = await readSidecarFile(this.project, ['sessions', basename(path)], 'utf8');
    return read ? parseJsonOrNull(read.data) : null;
  }

  async saveBrief(brief) {
    await this.ensure();
    const path = this.briefPath(brief.sessionId);
    // Refuse a linked brief instead of writing through it.
    await guardSidecarFile(this.project, ['sessions', basename(path)]);
    await writeJson(path, brief);
    // The derived state.summary row is written in one batch by collect();
    // writing the whole state for every brief would multiply poll I/O.
    return brief;
  }

  /**
   * Delete briefs for sessions the project no longer has. Recent files are
   * kept so a brief built just before a list refresh is not dropped.
   */
  async pruneBriefs(keepIds) {
    await this.ensure();
    if (!(await guardSidecarDir(this.project, 'sessions'))) return;
    // `withFileTypes` lets a symlink/junction entry be skipped before any
    // read, stat, or delete touches its target.
    const files = await readdir(this.sessionsDir, { withFileTypes: true }).catch(() => []);
    const cutoff = Date.now() - 3600_000;
    for (const entry of files) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const id = entry.name.slice(0, -'.json'.length);
      if (keepIds.has(id)) continue;
      let info;
      try {
        info = await guardSidecarFile(this.project, ['sessions', entry.name]);
      } catch {
        // A link that appeared after readdir is skipped, never followed.
        continue;
      }
      if (!info || info.mtimeMs > cutoff) continue;
      const full = join(this.sessionsDir, entry.name);
      await rm(full, { force: true }).catch(() => {});
    }
  }

  uploadPath(id) {
    const safe = String(id ?? '');
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(safe)) throw new Error('invalid upload id');
    return join(this.uploadsDir, safe);
  }

  uploadMetaPath(id) {
    return `${this.uploadPath(id)}.json`;
  }

  uploadDataPath(id) {
    return `${this.uploadPath(id)}.bin`;
  }

  /** Persist one Router composer attachment under this project's sidecar. */
  async saveUpload({ id, name, type = '', data }) {
    await this.ensure();
    const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data ?? []);
    const meta = {
      id,
      name,
      type,
      size: bytes.byteLength,
      createdAt: Date.now(),
    };
    const dataFile = basename(this.uploadDataPath(id));
    const metaFile = basename(this.uploadMetaPath(id));
    // Validate both targets before either file is written.
    await guardSidecarFile(this.project, ['uploads', dataFile]);
    await guardSidecarFile(this.project, ['uploads', metaFile]);
    await writeBuffer(this.uploadDataPath(id), bytes);
    await writeJson(this.uploadMetaPath(id), meta);
    return meta;
  }

  async getUploadMeta(id) {
    const file = basename(this.uploadMetaPath(id));
    const read = await readSidecarFile(this.project, ['uploads', file], 'utf8');
    return read ? parseJsonOrNull(read.data) : null;
  }

  async readUpload(id) {
    const meta = await this.getUploadMeta(id);
    if (!meta) return null;
    const dataFile = basename(this.uploadDataPath(id));
    const read = await readSidecarFile(this.project, ['uploads', dataFile], null);
    if (!read) return null;
    return { meta, data: read.data };
  }

  async removeUploads(ids = []) {
    await this.ensure();
    for (const id of ids) {
      try {
        const base = this.uploadPath(id);
        const dataFile = basename(`${base}.bin`);
        const metaFile = basename(`${base}.json`);
        // Refuse linked entries; rm on a link would at best remove the link,
        // but cleanup must never touch a link at all.
        await guardSidecarFile(this.project, ['uploads', dataFile]);
        await guardSidecarFile(this.project, ['uploads', metaFile]);
        await Promise.all([rm(`${base}.bin`, { force: true }), rm(`${base}.json`, { force: true })]);
      } catch {
        // Unknown, malformed, or linked ids are skipped during best-effort cleanup.
      }
    }
  }

  /** Remove stale composer uploads. Referenced pending proposals keep their files until executed or expired. */
  async pruneUploads(maxAgeMs = 7 * DAY) {
    await this.ensure();
    const now = Date.now();
    const protectedIds = new Set();
    const proposalsDir = await guardSidecarDir(this.project, 'proposals');
    const proposals = proposalsDir
      ? await readdir(this.proposalsDir, { withFileTypes: true }).catch(() => [])
      : [];
    for (const entry of proposals) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      let proposal = null;
      try {
        const read = await readSidecarFile(this.project, ['proposals', entry.name], 'utf8');
        proposal = read ? parseJsonOrNull(read.data) : null;
      } catch {
        // Linked or unreadable entries cannot protect or delete any upload.
        continue;
      }
      if (!proposal || (proposal.status !== 'pending' && proposal.status !== 'executing')) continue;
      if (proposal.status === 'pending' && Number(proposal.expiresAt) <= now) continue;
      for (const attachment of proposal.attachments ?? []) {
        if (typeof attachment?.id === 'string' && attachment.id) protectedIds.add(attachment.id);
      }
    }
    if (!(await guardSidecarDir(this.project, 'uploads'))) return 0;
    const files = await readdir(this.uploadsDir, { withFileTypes: true }).catch(() => []);
    const ids = new Set();
    for (const entry of files) {
      if (entry.isFile() && entry.name.endsWith('.json')) {
        ids.add(entry.name.slice(0, -'.json'.length));
      }
    }
    let removed = 0;
    for (const id of ids) {
      if (protectedIds.has(id)) continue;
      let meta = null;
      try {
        meta = await this.getUploadMeta(id);
      } catch {
        continue;
      }
      const at = Number(meta?.createdAt ?? 0);
      if (!at || now - at <= maxAgeMs) continue;
      await this.removeUploads([id]).catch(() => {});
      removed += 1;
    }
    return removed;
  }

  proposalPath(token) {
    const safe = String(token ?? '');
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(safe)) throw new Error('invalid proposal token');
    return join(this.proposalsDir, `${safe}.json`);
  }

  async getProposal(token) {
    const file = basename(this.proposalPath(token));
    const read = await readSidecarFile(this.project, ['proposals', file], 'utf8');
    return read ? parseJsonOrNull(read.data) : null;
  }

  async saveProposal(proposal) {
    await this.ensure();
    const path = this.proposalPath(proposal.token);
    await guardSidecarFile(this.project, ['proposals', basename(path)]);
    return writeJson(path, proposal);
  }

  async listProposals() {
    await this.ensure();
    if (!(await guardSidecarDir(this.project, 'proposals'))) return [];
    const files = await readdir(this.proposalsDir, { withFileTypes: true }).catch(() => []);
    const out = [];
    for (const entry of files) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      try {
        const read = await readSidecarFile(this.project, ['proposals', entry.name], 'utf8');
        const proposal = read ? parseJsonOrNull(read.data) : null;
        if (proposal) out.push(proposal);
      } catch {
        // Symlinked or escaping entries are skipped, never followed.
      }
    }
    return out;
  }

  /**
   * Compare-and-set one proposal under both locks.
   *
   * Confirmation, boundary changes, answers, and abandonment all mutate a
   * proposal after reading it; two HTTP requests must not both observe
   * `pending` and both execute. The mutator returns the next proposal, or
   * `null` to leave it untouched.
   *
   * @param {string} token Proposal token.
   * @param {(proposal: object) => object | null | Promise<object | null>} mutate
   * @returns {Promise<object | null>} the written proposal, or null.
   */
  async mutateProposal(token, mutate) {
    await this.ensure();
    const path = this.proposalPath(token);
    const file = basename(path);
    return withLock(this.root, () =>
      this.withFileLockSafe(async () => {
        const read = await readSidecarFile(this.project, ['proposals', file], 'utf8');
        const current = read ? parseJsonOrNull(read.data) : null;
        if (!current) return null;
        const next = await mutate(current);
        if (!next) return null;
        await guardSidecarFile(this.project, ['proposals', file]);
        await writeJson(path, next);
        return next;
      }),
    );
  }

  /**
   * Atomically claim a set of pending proposals as executing. Used when split
   * points targeting one Session are delivered as a single task: either every
   * token is still pending (and becomes executing), or none is touched.
   *
   * @param {string[]} tokens Proposal tokens.
   * @param {number} now Claim timestamp, also compared with each expiry.
   * @returns {Promise<object[] | null>} Claimed proposals, or null when any
   *   token is missing, no longer pending, or expired.
   */
  async claimProposals(tokens, now = Date.now()) {
    await this.ensure();
    return withLock(this.root, () =>
      this.withFileLockSafe(async () => {
        const current = [];
        for (const token of tokens) {
          const file = basename(this.proposalPath(token));
          const read = await readSidecarFile(this.project, ['proposals', file], 'utf8');
          const proposal = read ? parseJsonOrNull(read.data) : null;
          if (
            !proposal ||
            proposal.status !== 'pending' ||
            Number(proposal.expiresAt) <= now
          ) {
            return null;
          }
          current.push(proposal);
        }
        const claimed = current.map((proposal) => ({
          ...proposal,
          status: 'executing',
          claimedAt: now,
        }));
        for (const proposal of claimed) {
          const path = this.proposalPath(proposal.token);
          await guardSidecarFile(this.project, ['proposals', basename(path)]);
          await writeJson(path, proposal);
        }
        return claimed;
      }),
    );
  }

  /**
   * Remove terminal proposals older than the given age. Called periodically
   * so a long-lived project does not accumulate one file per routing decision.
   *
   * @param {number} maxAgeMs Maximum retained age for terminal proposals.
   * @returns {Promise<number>} number of removed files.
   */
  async pruneProposals(maxAgeMs = 7 * DAY) {
    await this.ensure();
    return withLock(this.root, () =>
      this.withFileLockSafe(async () => {
        const proposals = await this.listProposals();
        let removed = 0;
        for (const proposal of proposals) {
          if (!TERMINAL_PROPOSAL_STATUSES.has(proposal.status)) continue;
          const at = Number(proposal.executedAt ?? proposal.createdAt ?? 0);
          if (!at || Date.now() - at <= maxAgeMs) continue;
          let path;
          try {
            path = this.proposalPath(proposal.token);
          } catch {
            // An invalid token in file content cannot name a removable path.
            continue;
          }
          try {
            if (!(await guardSidecarFile(this.project, ['proposals', basename(path)]))) continue;
          } catch {
            continue; // never remove or follow a link
          }
          await rm(path, { force: true }).catch(() => {});
          removed += 1;
        }
        return removed;
      }),
    );
  }

  async appendHistory(row) {
    await this.ensure();
    const bounded = boundHistoryRow(row);
    await withLock(this.root, () =>
      this.withFileLockSafe(async () => {
        await appendSidecarLine(this.project, ['dispatch.jsonl'], bounded);
        this.historyAppends += 1;
        if (this.historyAppends % 32 === 0) await this.compactHistory();
      }),
    );
  }

  async compactHistory() {
    const rows = await readSidecarJsonLines(this.project, ['dispatch.jsonl']);
    if (rows.length <= this.maxHistory) return;
    await guardSidecarFile(this.project, ['dispatch.jsonl']);
    await writeJsonLines(this.historyPath, rows.slice(-this.maxHistory));
  }

  async history(limit = 100) {
    const capped = Math.max(1, Math.min(1000, Number(limit) || 100));
    const rows = await readSidecarJsonLinesTail(this.project, ['dispatch.jsonl'], 2 * 1024 * 1024);
    return rows.slice(-capped);
  }

  async writeProbe(probe) {
    await this.ensure();
    await guardSidecarFile(this.project, ['diagnostics', 'probe.json']);
    await writeJson(join(this.diagnosticsDir, 'probe.json'), probe);
  }

  dispose() {}
}
