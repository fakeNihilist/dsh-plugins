import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { join, basename, resolve } from 'node:path';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { readJson, readJsonLines, readJsonLinesTail, writeBuffer, writeJson, writeJsonLines, appendJsonLine } from './util/json.js';
import { withFileLock, withLock } from './util/atomic.js';
import {
  COMPACTION_BLOCK_DEFAULTS,
  parseCompactionBlockCount,
  parseCompactionBlockPercent,
} from './compaction-policy.js';

const SIDECAR = '.dsh_RA';
const DAY = 24 * 3600 * 1000;
/** How long a Host-sent Router prompt can be matched to its task context. */
const TASK_CONTEXT_TTL = 7 * DAY;
/** Bound on retained Host task contexts so the sidecar cannot grow forever. */
const TASK_CONTEXT_LIMIT = 200;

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

const AUTO_ASK_VALUES = new Set(['keep', 'suggest', 'decide']);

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

  async initialize() {
    await mkdir(this.root, { recursive: true });
    await mkdir(this.sessionsDir, { recursive: true });
    await mkdir(this.proposalsDir, { recursive: true });
    await mkdir(this.uploadsDir, { recursive: true });
    await mkdir(this.diagnosticsDir, { recursive: true });
    const ignore = join(this.root, '.gitignore');
    const ignoreText = '*\n';
    try {
      // The directory ignores itself, so `git status` stays clean even before
      // the user adds `.dsh_RA/` to the repository's root ignore file.
      await writeFile(ignore, ignoreText, { flag: 'wx' });
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      // Older plugin versions kept `!.gitignore`, which made git report the
      // directory as untracked. Upgrade that one file in place.
      const current = await readFile(ignore, 'utf8').catch(() => '');
      if (current !== ignoreText) await writeFile(ignore, ignoreText).catch(() => {});
    }

    let stored = null;
    let corrupt = false;
    try {
      const text = await readFile(this.statePath, 'utf8');
      stored = JSON.parse(text);
    } catch (error) {
      if (error?.code !== 'ENOENT') corrupt = true;
    }
    if (corrupt) {
      // Keep the broken file for diagnosis instead of silently replacing it.
      await rename(this.statePath, `${this.statePath}.corrupt-${Date.now()}`).catch(() => {});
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
    const savedSettings =
      stored.settings && typeof stored.settings === 'object' && !Array.isArray(stored.settings)
        ? stored.settings
        : {};
    const settings = {
      ...base.settings,
      ...savedSettings,
      composer: { ...base.settings.composer, ...(savedSettings.composer ?? {}) },
    };
    // Migrate the short-lived "auto-stop indexing" keys from the previous
    // build. The policy now keeps indexing and only blocks new task handoffs.
    if (!Object.hasOwn(savedSettings, 'autoBlockDispatchOnCompaction')
      && typeof savedSettings.autoStopIndexOnCompaction === 'boolean') {
      settings.autoBlockDispatchOnCompaction = savedSettings.autoStopIndexOnCompaction;
    }
    if (!Object.hasOwn(savedSettings, 'compactionBlockCount')
      && Object.hasOwn(savedSettings, 'compactionStopCount')) {
      settings.compactionBlockCount = savedSettings.compactionStopCount;
    }
    if (!Object.hasOwn(savedSettings, 'compactionBlockPercent')
      && Object.hasOwn(savedSettings, 'compactionStopPercent')) {
      settings.compactionBlockPercent = savedSettings.compactionStopPercent;
    }
    delete settings.autoStopIndexOnCompaction;
    delete settings.compactionStopCount;
    delete settings.compactionStopPercent;
    // Older sidecars kept the tracking window under `state.tracking.days`.
    // Keep following it until the user saves the new setting.
    if (!stored.settings || !Object.hasOwn(stored.settings, 'trackingDays')) {
      settings.trackingDays = Number(stored.tracking?.days) || base.settings.trackingDays;
    }
    if (!AUTO_ASK_VALUES.has(settings.autoAsk)) settings.autoAsk = 'keep';
    if (typeof settings.showTurns !== 'boolean') settings.showTurns = false;
    if (typeof settings.newSessionHandoff !== 'boolean') {
      settings.newSessionHandoff = base.settings.newSessionHandoff;
    }
    if (typeof settings.pointDispatch !== 'boolean') settings.pointDispatch = base.settings.pointDispatch;
    if (typeof settings.autoBlockDispatchOnCompaction !== 'boolean') {
      settings.autoBlockDispatchOnCompaction = base.settings.autoBlockDispatchOnCompaction;
    }
    settings.compactionBlockCount =
      parseCompactionBlockCount(settings.compactionBlockCount) ?? base.settings.compactionBlockCount;
    settings.compactionBlockPercent =
      parseCompactionBlockPercent(settings.compactionBlockPercent) ?? base.settings.compactionBlockPercent;
    settings.routerPrompt = typeof settings.routerPrompt === 'string'
      ? settings.routerPrompt.replace(/\u0000/g, '').slice(0, 8000)
      : '';
    settings.raSystemPrompt = typeof settings.raSystemPrompt === 'string'
      ? settings.raSystemPrompt.replace(/\u0000/g, '').slice(0, 8000)
      : '';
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
    const info = await stat(this.statePath).catch(() => null);
    return info ? info.mtimeMs : null;
  }

  async writeState() {
    this.state.updatedAt = new Date().toISOString();
    await writeJson(this.statePath, this.state);
    this.stateMtime = await this.mtimeOf();
  }

  /** Reload the cached state when another Host has written it. */
  async refreshIfChanged() {
    const mtime = await this.mtimeOf();
    if (mtime === null || mtime === this.stateMtime) return;
    try {
      this.state = this.normalize(JSON.parse(await readFile(this.statePath, 'utf8')));
      this.stateMtime = mtime;
    } catch {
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
      try {
        const stored = (await readFile(this.envelopeSecretPath, 'utf8')).trim();
        if (/^[0-9a-f]{64}$/.test(stored)) {
          this.envelopeSecretValue = stored;
          return stored;
        }
      } catch {
        // Missing/invalid key is replaced below.
      }
      const secret = randomBytes(32).toString('hex');
      try {
        await writeFile(this.envelopeSecretPath, `${secret}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
        this.envelopeSecretValue = secret;
        return secret;
      } catch (error) {
        if (error?.code === 'EEXIST') {
          const existing = (await readFile(this.envelopeSecretPath, 'utf8')).trim();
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
      withFileLock(this.root, async () => {
        const stored = await readJson(this.turnsPath, null);
        const current = Array.isArray(stored?.entries) ? stored.entries : [];
        const entries = current.filter((item) =>
          item &&
          typeof item.promptHash === 'string' &&
          Number(item.expiresAt) > createdAt &&
          !(item.sessionId === entry.sessionId && item.promptHash === entry.promptHash),
        );
        entries.push(entry);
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
    const stored = await readJson(this.turnsPath, null);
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
      return this.normalize(JSON.parse(readFileSync(this.statePath, 'utf8'))).settings;
    } catch {
      return null;
    }
  }

  async update(mutator) {
    await this.ensure();
    return withLock(this.root, () =>
      withFileLock(this.root, async () => {
        let stored = null;
        try {
          stored = JSON.parse(await readFile(this.statePath, 'utf8'));
        } catch {
          // Keep the current in-memory state when the file is missing or torn.
        }
        if (stored && typeof stored === 'object' && !Array.isArray(stored)) this.state = this.normalize(stored);
        const next = await mutator(this.state);
        if (next !== undefined) this.state = next;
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
    return readJson(this.briefPath(sessionId), null);
  }

  async saveBrief(brief) {
    await this.ensure();
    await writeJson(this.briefPath(brief.sessionId), brief);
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
    const files = await readdir(this.sessionsDir).catch(() => []);
    const cutoff = Date.now() - 3600_000;
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const id = file.slice(0, -'.json'.length);
      if (keepIds.has(id)) continue;
      const full = join(this.sessionsDir, file);
      const info = await stat(full).catch(() => null);
      if (!info || info.mtimeMs > cutoff) continue;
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
    await writeBuffer(this.uploadDataPath(id), bytes);
    await writeJson(this.uploadMetaPath(id), meta);
    return meta;
  }

  async getUploadMeta(id) {
    return readJson(this.uploadMetaPath(id), null);
  }

  async readUpload(id) {
    const meta = await this.getUploadMeta(id);
    if (!meta) return null;
    const data = await readFile(this.uploadDataPath(id));
    return { meta, data };
  }

  async removeUploads(ids = []) {
    await this.ensure();
    for (const id of ids) {
      try {
        const base = this.uploadPath(id);
        await Promise.all([rm(`${base}.bin`, { force: true }), rm(`${base}.json`, { force: true })]);
      } catch {
        // Unknown or malformed ids are ignored during best-effort cleanup.
      }
    }
  }

  /** Remove stale composer uploads. Referenced pending proposals keep their files until executed or expired. */
  async pruneUploads(maxAgeMs = 7 * DAY) {
    await this.ensure();
    const now = Date.now();
    const protectedIds = new Set();
    const proposals = await readdir(this.proposalsDir).catch(() => []);
    for (const file of proposals) {
      if (!file.endsWith('.json')) continue;
      const proposal = await readJson(join(this.proposalsDir, file), null).catch(() => null);
      if (!proposal || (proposal.status !== 'pending' && proposal.status !== 'executing')) continue;
      if (proposal.status === 'pending' && Number(proposal.expiresAt) <= now) continue;
      for (const attachment of proposal.attachments ?? []) {
        if (typeof attachment?.id === 'string' && attachment.id) protectedIds.add(attachment.id);
      }
    }
    const files = await readdir(this.uploadsDir).catch(() => []);
    const ids = new Set();
    for (const file of files) {
      if (file.endsWith('.json')) ids.add(file.slice(0, -'.json'.length));
    }
    let removed = 0;
    for (const id of ids) {
      if (protectedIds.has(id)) continue;
      const meta = await this.getUploadMeta(id).catch(() => null);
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
    return readJson(this.proposalPath(token), null);
  }

  async saveProposal(proposal) {
    await this.ensure();
    return writeJson(this.proposalPath(proposal.token), proposal);
  }

  async listProposals() {
    await this.ensure();
    const files = await readdir(this.proposalsDir).catch(() => []);
    const out = [];
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const proposal = await readJson(join(this.proposalsDir, file), null);
      if (proposal) out.push(proposal);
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
    return withLock(this.root, () =>
      withFileLock(this.root, async () => {
        const current = await readJson(this.proposalPath(token), null);
        if (!current) return null;
        const next = await mutate(current);
        if (!next) return null;
        await writeJson(this.proposalPath(token), next);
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
      withFileLock(this.root, async () => {
        const current = [];
        for (const token of tokens) {
          const proposal = await readJson(this.proposalPath(token), null);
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
          await writeJson(this.proposalPath(proposal.token), proposal);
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
      withFileLock(this.root, async () => {
        const proposals = await this.listProposals();
        let removed = 0;
        for (const proposal of proposals) {
          if (!TERMINAL_PROPOSAL_STATUSES.has(proposal.status)) continue;
          const at = Number(proposal.executedAt ?? proposal.createdAt ?? 0);
          if (!at || Date.now() - at <= maxAgeMs) continue;
          await rm(this.proposalPath(proposal.token), { force: true }).catch(() => {});
          removed += 1;
        }
        return removed;
      }),
    );
  }

  async appendHistory(row) {
    await this.ensure();
    await withLock(this.root, () =>
      withFileLock(this.root, async () => {
        await appendJsonLine(this.historyPath, row);
        this.historyAppends += 1;
        if (this.historyAppends % 32 === 0) await this.compactHistory();
      }),
    );
  }

  async compactHistory() {
    const rows = await readJsonLines(this.historyPath).catch(() => []);
    if (rows.length <= this.maxHistory) return;
    await writeJsonLines(this.historyPath, rows.slice(-this.maxHistory));
  }

  async history(limit = 100) {
    const capped = Math.max(1, Math.min(1000, Number(limit) || 100));
    const rows = await readJsonLinesTail(this.historyPath, 2 * 1024 * 1024);
    return rows.slice(-capped);
  }

  async writeProbe(probe) {
    await this.ensure();
    await writeJson(join(this.diagnosticsDir, 'probe.json'), probe);
  }

  dispose() {}
}
