import { basename, resolve } from 'node:path';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { HttpError } from './http.js';
import { probeBlockers, probeHost } from './probe.js';
import { ProjectStore, readSidecarJson, sidecarFileExists } from './project-store.js';
import { SessionReader, projectKey, sameProject } from './session-reader.js';
import {
  COMPACTION_BLOCK_DEFAULTS,
  parseCompactionBlockCount,
  parseCompactionBlockPercent,
  shouldBlockDispatch,
} from './compaction-policy.js';
import { BriefPipeline } from './brief/summarize.js';
import { buildForest } from './lineage.js';
import {
  fallbackHandoff,
  formatNewSessionTask,
  resolveNewSessionHandoff,
} from './handoff.js';
import { extractTaskPoints, MAX_TASK_POINTS, resolveTaskPoint } from './task-points.js';
import { redactSecrets } from './util/redact.js';
import {
  DEFAULT_RA_SYSTEM_PROMPT,
  fillRouterPrompt,
  raSystemPromptTemplate,
  routerPromptTemplate,
} from '../shared/router-prompt.js';
import {
  groupPendingProposals,
  mergePointTasks,
  proposalMergeKey,
} from '../shared/proposal-groups.js';

const DAY = 24 * 3600 * 1000;
const TERMINAL = new Set(['confirmed', 'auto', 'abandoned', 'answered', 'target-changed', 'expired', 'failed']);
const TREE_BOUNDARY_LIMIT = 100;
const RA_TREE_BOUNDARY_LIMIT = 30;
const RA_BRIEF_BOUNDARY_LIMIT = 200;
const PROPOSAL_PRUNE_AGE = 7 * DAY;
const PROJECT_PRUNE_INTERVAL = 10 * 60 * 1000;
const POSITION_LIMIT = 1_000_000;
const DISPATCH_BLOCKED_MESSAGE = '该会话已不再接收新任务；可从它分叉或新建会话。';
const PROJECT_OPS = new Set([
  'ask',
  'confirm',
  'dispatch',
  'choose',
  'abandon',
  'answer',
  'detail',
  'compress',
  'stop',
  'restore',
  'settings',
  'position',
  'resetPositions',
  'rename',
  'untracked',
  'allSessions',
  'tracking',
  'raMode',
  'history',
  'onboarding',
  'manual',
  'retry',
  'retarget',
  'cancelTask',
]);

const AUTO_ASK_VALUES = new Set(['keep', 'suggest', 'decide']);

/**
 * Read a Workspace's main directory across DSH releases.
 *
 * DSH 0.4 moved directories into an environment owned by the Workspace:
 * `Workspace.path` is gone and the directory is read from the registry's
 * environment store. Older releases still expose `path` directly.
 * @param registry - the `workspaceRegistry` service.
 * @param workspace - one Workspace entity from the registry.
 * @returns the main directory, or undefined when the shape is not recognized.
 */
function workspaceDirectory(registry, workspace) {
  if (typeof workspace?.path === 'string' && workspace.path !== '') return workspace.path;
  const environmentId = workspace?.defaultEnvironmentId;
  if (environmentId === undefined || environmentId === null) return undefined;
  const environments = registry?.environments;
  if (typeof environments?.mainDirectory !== 'function') return undefined;
  const directory = environments.mainDirectory(environmentId);
  return typeof directory === 'string' && directory !== '' ? directory : undefined;
}

/** This Host's auto-mode policy for an RA `ask` proposal. */
function autoAskPolicy(settings) {
  const value = settings?.autoAsk;
  return AUTO_ASK_VALUES.has(value) ? value : 'keep';
}

/** Normalized compaction handoff policy used to detect real threshold changes. */
function compactionPolicy(settings) {
  return {
    enabled: settings?.autoBlockDispatchOnCompaction === true,
    count: Number(settings?.compactionBlockCount ?? COMPACTION_BLOCK_DEFAULTS.compactionBlockCount),
    percent: Number(
      settings?.compactionBlockPercent ?? COMPACTION_BLOCK_DEFAULTS.compactionBlockPercent,
    ),
  };
}

/**
 * Host-side Router owner.
 *
 * One service instance serves every project in the process. Per-project state
 * lives in `ProjectStore` instances keyed by cwd; this class owns the shared
 * session reader, RA lookup, proposal validation/execution, and probe reporting.
 */
export class RouterService {
  constructor(ctx, config = {}) {
    this.ctx = ctx;
    this.config = {
      firstRunDays: 7,
      summaryConcurrency: 2,
      summaryDebounceMs: 1200,
      summaryTimeoutMs: 45000,
      summaryUseLlm: true,
      summaryDelayMs: 0,
      maxHistory: 100,
      autoSummaryMaxInputTokens: 8000,
      proposalTtlMs: 600000,
      maxUploadBytes: 25 * 1024 * 1024,
      maxUploadsPerTask: 8,
      routerPromptMax: 8000,
      raSystemPromptMax: 8000,
      dev: false,
      ...config,
    };
    this.probe = probeHost(ctx);
    this.reader = new SessionReader(ctx, this.config);
    this.stores = new Map();
    this.pipelines = new Map();
    this.activeTasks = new Map();
    this.modelCache = { at: 0, catalog: null };
    this.raIdCache = new Map();
    this.blankCache = new Map();
    this.turnTimers = new Map();
    this.indexing = new Set();
    this.workspaceRepaired = new Set();
    this.workspaceRepairs = new Map();
    this.raPending = new Map();
    this.lastPrunedAt = 0;
    this.disposed = false;
  }

  dispose() {
    this.disposed = true;
    for (const pipeline of this.pipelines.values()) pipeline.dispose();
    for (const store of this.stores.values()) store.dispose?.();
    this.pipelines.clear();
    this.stores.clear();
    for (const timer of this.turnTimers.values()) clearTimeout(timer);
    this.turnTimers.clear();
    this.workspaceRepaired.clear();
    this.workspaceRepairs.clear();
    this.raPending.clear();
  }

  refreshProbe() {
    this.probe = probeHost(this.ctx);
    return this.probe;
  }

  async probeReport() {
    const probe = this.refreshProbe();
    return { ok: true, probe, blockers: probeBlockers(probe) };
  }

  taskKey(project) {
    return projectKey(project);
  }

  activeTask(project) {
    return this.activeTasks.get(this.taskKey(project)) ?? null;
  }

  /** Persist one composer attachment (bytes stay in the project sidecar until dispatch). */
  async uploadFile({ project, name, data, type }) {
    const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data ?? []);
    if (bytes.byteLength > (this.config.maxUploadBytes || 25 * 1024 * 1024)) {
      throw new HttpError(413, 'file-too-large', '附件超过大小限制。');
    }
    const resolved = await this.requireProject(project);
    const store = this.storeFor(resolved);
    const id = randomUUID();
    const attachment = await store.saveUpload({
      id,
      name: cleanAttachmentName(name),
      type: String(type ?? '').slice(0, 120),
      data: bytes,
    });
    return { ok: true, attachment };
  }

  /** Resolve composer attachment ids against this project's upload area. */
  async resolveAttachments(store, value) {
    const ids = Array.isArray(value)
      ? [...new Set(value.filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim()))]
      : [];
    if (ids.length > (this.config.maxUploadsPerTask || 8)) {
      throw new HttpError(400, 'too-many-files', '一次最多发送 8 个附件。');
    }
    const out = [];
    for (const id of ids) {
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) {
        throw new HttpError(400, 'bad-attachment', '附件标识格式不正确。');
      }
      const stored = await store.readUpload(id).catch(() => null);
      if (!stored) throw new HttpError(404, 'attachment-missing', '附件不存在或已失效，请重新添加。');
      out.push({
        id,
        name: stored.meta.name,
        size: stored.meta.size,
        type: stored.meta.type ?? '',
      });
    }
    return out;
  }

  /**
   * Upload sidecar attachments to one live Agent and return DSH prompt file
   * blocks. DSH stages a receipt per receiving Agent, so the same durable file
   * can be delivered to the Router session now and to the target on dispatch.
   */
  async attachmentBlocks(store, agent, attachments) {
    if (!Array.isArray(attachments) || attachments.length === 0) return [];
    let uploader;
    try {
      uploader = this.ctx.get?.('fileUploads');
    } catch {
      uploader = null;
    }
    if (!uploader || typeof uploader.upload !== 'function') {
      throw new HttpError(409, 'files-unsupported', '当前 DSH 不支持文件附件。');
    }
    const blocks = [];
    for (const attachment of attachments) {
      if (!attachment?.id) continue;
      const stored = await store.readUpload(attachment.id).catch(() => null);
      if (!stored) throw new HttpError(404, 'attachment-missing', '附件不存在或已失效，请重新添加。');
      const uploaded = await uploader.upload(
        agent,
        { data: stored.data.toString('base64'), name: stored.meta.name },
        new AbortController().signal,
      );
      if (!uploaded?.receiptId) {
        throw new HttpError(502, 'file-upload-failed', '附件上传失败。');
      }
      blocks.push({ type: 'file', receiptId: uploaded.receiptId });
    }
    return blocks;
  }

  /** Clear the active slot only when it still names this exact task. */
  clearActiveTask(project, task, raSessionId = null) {
    const key = this.taskKey(project);
    const active = this.activeTasks.get(key);
    if (!active) return;
    if (active.task !== task) return;
    if (raSessionId && active.raSessionId && active.raSessionId !== raSessionId) return;
    this.activeTasks.delete(key);
  }

  /**
   * Validate the project a write operation may touch.
   *
   * A listed project (has visible sessions) or an existing sidecar (a project
   * whose sessions disappeared but whose proposals/history remain) is valid.
   * An arbitrary path is rejected so an API caller cannot create `.dsh_RA` or
   * a DSH Session in any writable directory.
   */
  async requireProject(project) {
    if (typeof project !== 'string' || !project.trim()) {
      throw new HttpError(400, 'bad-project', 'project is required.');
    }
    const resolved = resolve(project);
    const projects = await this.listProjects();
    if (projects.some((row) => sameProject(row.project, resolved))) return resolved;
    // Never follow a linked sidecar state file: an arbitrary project path
    // must not become writable just because it contains a link elsewhere.
    const sidecar = await sidecarFileExists(resolved, ['state.json']);
    if (sidecar) return resolved;
    throw new HttpError(404, 'project-not-found', `Unknown project "${resolved}".`);
  }

  storeFor(project) {
    const key = resolve(project);
    let store = this.stores.get(key);
    if (!store) {
      store = new ProjectStore(key, { maxHistory: this.config.maxHistory });
      this.stores.set(key, store);
      this.pipelines.set(key, new BriefPipeline(store, this.reader, this.config));
      store
        .writeProbe(this.probe)
        .catch(() => {});
    }
    return store;
  }

  pipelineFor(project) {
    this.storeFor(project);
    return this.pipelines.get(resolve(project));
  }

  /**
   * The registered Workspace that owns this project directory.
   *
   * DSH's sidebar groups Sessions by Workspace membership, not by cwd, so a
   * Session created with a bare `cwd` lands in「未分组」. Resolving the
   * Workspace lets create/attach use the native membership path.
   */
  async workspaceFor(project) {
    const registry = this.ctx.get?.('workspaceRegistry');
    if (!registry) return null;
    try {
      if (typeof registry.resolveByPath === 'function') {
        const found = await registry.resolveByPath(project);
        if (found) return found;
      }
      if (typeof registry.list === 'function') {
        const key = projectKey(project);
        return (
          registry
            .list()
            .find((workspace) => {
              const directory = workspaceDirectory(registry, workspace);
              return directory !== undefined && projectKey(directory) === key;
            }) ?? null
        );
      }
    } catch (error) {
      this.ctx.logger?.warn?.('[dsh-router-agent] workspace lookup failed: %o', error);
    }
    return null;
  }

  /** Create a Session through its Workspace when one owns the project. */
  async createSession(project, options = {}) {
    const workspace = await this.workspaceFor(project);
    if (workspace?.id) {
      return this.ctx.sessionController.create({ ...options, workspaceId: String(workspace.id) });
    }
    return this.ctx.sessionController.create({ ...options, cwd: project });
  }

  /**
   * Best-effort idempotent Workspace attach for a Session created by fork or
   * an older Router version. A grouping failure must not fail a dispatch that
   * already happened, so it is logged and ignored.
   */
  async attachWorkspace(project, sessionId) {
    const workspace = await this.workspaceFor(project);
    if (!workspace) return null;
    try {
      if (!workspace.sessionIds?.includes(sessionId)) await workspace.attachSession(sessionId);
      return workspace;
    } catch (error) {
      this.ctx.logger?.warn?.(
        '[dsh-router-agent] workspace attach failed for %s: %o',
        sessionId,
        error,
      );
      return null;
    }
  }

  /**
   * One-time migration for Sessions created before the workspaceId fix.
   *
   * Older Router versions created Router, `new`, and forked Sessions with a
   * bare cwd, so DSH's sidebar put them in「未分组」even though their cwd is
   * the Workspace path. Native DSH Sessions in the same directory are already
   * members; attaching the rest on the first panel read repairs them without
   * touching subagent/archived logs.
   */
  async repairWorkspaceMembers(project, summaries) {
    const key = this.taskKey(project);
    if (this.workspaceRepaired.has(key)) return;
    // Concurrent collects (panel read + tool call) share one in-flight repair;
    // otherwise both pass the membership check above and attach the same
    // Sessions twice. A missing Workspace leaves the project unmarked so a
    // later collect retries once the registry is ready.
    const inFlight = this.workspaceRepairs.get(key);
    if (inFlight) return inFlight;
    const task = (async () => {
      const workspace = await this.workspaceFor(project);
      if (!workspace) return;
      this.workspaceRepaired.add(key);
      const registry = this.ctx.get?.('workspaceRegistry');
      const archived = new Set((registry?.archivedSessionIds ?? []).map(String));
      const members = new Set((workspace.sessionIds ?? []).map(String));
      for (const summary of summaries) {
        if (!summary.cwd || !sameProject(summary.cwd, project)) continue;
        if (summary.origin === 'subagent') continue;
        if (archived.has(String(summary.sessionId))) continue;
        if (members.has(String(summary.sessionId))) continue;
        try {
          await workspace.attachSession(summary.sessionId);
          members.add(String(summary.sessionId));
        } catch (error) {
          this.ctx.logger?.warn?.(
            '[dsh-router-agent] workspace repair failed for %s: %o',
            summary.sessionId,
            error,
          );
        }
      }
    })().finally(() => this.workspaceRepairs.delete(key));
    this.workspaceRepairs.set(key, task);
    return task;
  }

  async modelCatalog() {
    if (this.modelCache.catalog && Date.now() - this.modelCache.at < 60000) return this.modelCache.catalog;
    try {
      // DSH 0.3.0-rc.3 moved the catalog off the Session controller into the
      // `models` Remote namespace's Host service (`ctx.modelController`). It
      // is optional: extractive briefs and the panel still work without it.
      const controller = this.ctx.get?.('modelController');
      if (typeof controller?.catalog !== 'function') return null;
      const catalog = await controller.catalog();
      this.modelCache = { at: Date.now(), catalog };
      return catalog;
    } catch {
      return null;
    }
  }

  /**
   * A cold summary can omit `blank` and its metadata projection. Reading the
   * (cached) log is the only reliable way to keep a workspace's empty starter
   * session out of project counts and the untracked list.
   */
  async isBlank(summary) {
    const running = this.isSummaryRunning(summary);
    if (summary.blank === true && !running) return true;
    if (summary.blank === false) return false;
    if (summary.projections && !running) return false;
    const key = `${summary.sessionId}:${summary.updatedAt}`;
    if (this.blankCache.has(key)) return this.blankCache.get(key);
    let blank = false;
    try {
      const record = await this.reader.read(summary.sessionId, summary.updatedAt);
      blank = record.analysis.turns === 0;
    } catch {
      blank = false;
    }
    this.blankCache.set(key, blank);
    return blank;
  }

  async listProjects(summaries = null) {
    if (!this.probe.sessionController.list) return [];
    const rows = summaries ?? (await this.reader.summaries());
    const metas = await this.projectSidecars(rows);
    const routerIds = new Set(
      [...metas.values()].map((meta) => meta.raSessionId).filter(Boolean),
    );
    const byCwd = new Map();
    for (const summary of rows) {
      if (!summary.cwd) continue;
      if (summary.origin === 'subagent') continue;
      if (summary.projections?.values?.agentPreset === 'router') continue;
      if (routerIds.has(summary.sessionId)) continue;
      if (await this.isBlank(summary)) continue;
      // Cold and warm summaries can spell the same directory with `/` or `\`;
      // grouping by the raw string would produce two project rows with
      // different counts and split one project across two selector entries.
      const key = projectKey(summary.cwd);
      const project = resolve(summary.cwd);
      const meta = metas.get(key);
      const row = byCwd.get(key) ?? {
        project,
        name: basename(project) || project,
        sessions: 0,
        tracked: 0,
        lastActiveAt: 0,
      };
      const updatedAt = Number(summary.updatedAt) || 0;
      const cutoff = Date.now() - (Number(meta?.trackingDays) || this.config.firstRunDays) * DAY;
      const stopped = !!meta?.stopped?.[summary.sessionId];
      const pinned = !!meta?.pinned?.[summary.sessionId];
      row.sessions += 1;
    if (!stopped && (updatedAt >= cutoff || pinned || this.isSummaryRunning(summary))) row.tracked += 1;
      row.lastActiveAt = Math.max(row.lastActiveAt, updatedAt);
      byCwd.set(key, row);
    }
    return [...byCwd.values()].sort((a, b) => b.lastActiveAt - a.lastActiveAt);
  }

  /**
   * Every real Session grouped by its workspace (represented by the Session
   * cwd), with the same tracked/untracked semantics as `collect()` but
   * without loading every project's briefs or scheduling background work.
   * Settings uses this to manage tracking across all workspaces at once.
   */
  async allSessionGroups() {
    if (!this.probe.sessionController.list) return [];
    const summaries = await this.reader.summaries();
    const projects = await this.listProjects(summaries);
    // Tracking, restore and settings can change these files immediately; the
    // cross-workspace view must not show a stale checkbox after an apply.
    const metas = await this.projectSidecars(summaries, true);
    const groups = [];
    for (const projectRow of projects) {
      const project = projectRow.project;
      const meta = metas.get(projectKey(project)) ?? {
        raSessionId: null,
        trackingDays: this.config.firstRunDays,
        stopped: {},
        pinned: {},
        titles: {},
      };
      const cutoff = Date.now() - (Number(meta.trackingDays) || this.config.firstRunDays) * DAY;
      const sessions = [];
      for (const summary of summaries) {
        if (!sameProject(summary.cwd, project)) continue;
        if (summary.origin === 'subagent') continue;
        if (this.isRouterSummary(summary, meta)) continue;
        if (await this.isBlank(summary)) continue;
        const stopped = !!meta.stopped?.[summary.sessionId];
        const pinned = !!meta.pinned?.[summary.sessionId];
    const fresh = Number(summary.updatedAt) >= cutoff || this.isSummaryRunning(summary);
        const tracked = !stopped && (fresh || pinned);
        let title = meta.titles?.[summary.sessionId]?.title
          ?? summary.projections?.values?.title
          ?? null;
        if (!title) {
          try {
            const record = await this.reader.read(summary.sessionId, summary.updatedAt);
            title = record.analysis.title;
          } catch {
            // Keep the fallback title for an unreadable log.
          }
        }
        const updatedAt = Number(summary.updatedAt) || 0;
        sessions.push({
          sessionId: summary.sessionId,
          title: title ?? '未命名会话',
          tracked,
          reason: tracked ? null : stopped ? 'stopped' : 'older',
          lastActiveAt: updatedAt,
          lastActiveLabel: SessionReader.label(updatedAt),
          running: !!summary.running,
          parentSessionId: summary.parentSessionId ?? null,
        });
      }
      if (sessions.length === 0) continue;
      sessions.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
      groups.push({
        project,
        name: projectRow.name,
        tracked: sessions.filter((item) => item.tracked).length,
        total: sessions.length,
        lastActiveAt: projectRow.lastActiveAt,
        sessions,
      });
    }
    return groups;
  }

  /**
   * Read the per-project sidecar facts the project list needs.
   *
   * Cold summaries may omit `agentPreset`, so the sidecar is the reliable way
   * to keep the Router session out of project counts and to know each
   * project's tracking window without collecting every project's full tree.
   */
  async projectSidecars(summaries, fresh = false) {
    const out = new Map();
    const cwds = [...new Set(summaries.map((summary) => summary.cwd).filter(Boolean))];
    for (const cwd of cwds) {
      const key = projectKey(cwd);
      const cached = this.raIdCache.get(key);
      if (!fresh && cached && Date.now() - cached.at < 5000) {
        out.set(key, cached.meta);
        continue;
      }
      const state = await readSidecarJson(cwd, ['state.json'], null);
      const days = Number(state?.settings?.trackingDays ?? state?.tracking?.days);
      const meta = {
        raSessionId: state?.raSessionId ?? null,
        trackingDays: Number.isFinite(days) && days > 0 ? days : this.config.firstRunDays,
        stopped: state?.stopped ?? {},
        pinned: state?.pinned ?? {},
        titles: state?.titles ?? {},
      };
      this.raIdCache.set(key, { at: Date.now(), meta });
      out.set(key, meta);
    }
    return out;
  }

  /** Whether a summary belongs to the Router itself rather than the project tree. */
  isRouterSummary(summary, state) {
    return summary.projections?.values?.agentPreset === 'router' || summary.sessionId === state?.raSessionId;
  }

  /** A running direct conversation is active even before its first turn closes. */
  isSummaryRunning(summary) {
    if (!summary) return false;
    if (summary.running === true) return true;
    try {
      return this.ctx.agents?.get?.(summary.sessionId)?.status === 'running';
    } catch {
      return false;
    }
  }

  /**
   * Direct conversations also advance the Router index. `state` polling alone
   * would eventually notice, but a turn/end subscription refreshes the brief
   * within the configured debounce window even when the panel is closed.
   */
  onSessionEvent(session, event) {
    if (event?.type !== 'turn/end' && event?.type !== 'user/message') return;
    if (event.type === 'user/message' && event.data?.source?.kind !== 'user') return;
    const project = session?.header?.cwd;
    if (!project) return;
    if (session.header.agentPreset === 'router') return;
    if (session.header.origin === 'subagent') return;
    // The active read is keyed by the live sequence; dropping it here also
    // covers sessions whose live sequence is briefly unavailable.
    if (session.id) this.reader.invalidate(session.id);
    const key = resolve(project);
    clearTimeout(this.turnTimers.get(key));
    this.turnTimers.set(
      key,
      setTimeout(() => {
        this.turnTimers.delete(key);
        this.collect(key).catch(() => {});
      }, Math.max(200, Number(this.config.summaryDebounceMs) || 1200)),
    );
  }

  /** Collect the tracked and untracked rows for one project. */
  async collect(project, options = {}) {
    const store = this.storeFor(project);
    let state = await store.read();
    // `state()` lists every Session once and shares the snapshot. Filter it
    // here: the tree and the untracked list are per-project, and passing the
    // global list straight through leaked other workspaces' sessions.
    const summaries = options.summaries
      ? options.summaries.filter((summary) => sameProject(summary.cwd, project))
      : await this.reader.listProject(project);
    await this.repairWorkspaceMembers(project, summaries).catch(() => {});
    const cutoff = Date.now() - (Number(state.settings.trackingDays) || this.config.firstRunDays) * DAY;
    const candidates = summaries
      .filter((summary) => !this.isRouterSummary(summary, state))
      .filter((summary) => summary.origin !== 'subagent');
    const trackedSummaries = [];
    const untracked = [];
    for (const summary of candidates) {
      const stopped = !!state.stopped[summary.sessionId];
      const pinned = !!state.pinned?.[summary.sessionId];
    const fresh = Number(summary.updatedAt) >= cutoff || this.isSummaryRunning(summary);
      const blank = await this.isBlank(summary);
      if (!stopped && !blank && (fresh || pinned)) {
        trackedSummaries.push(summary);
      } else if (!blank) {
        // A cold summary may omit the title projection; read the log once so
        // the untracked list is not a wall of "未命名会话".
        let title = summary.projections?.values?.title ?? state.titles[summary.sessionId]?.title ?? null;
        if (!title) {
          try {
            const record = await this.reader.read(summary.sessionId, summary.updatedAt);
            title = record.analysis.title;
          } catch {
            // keep the fallback
          }
        }
        untracked.push({
          sessionId: summary.sessionId,
          title: title ?? '未命名会话',
          lastActiveAt: Number(summary.updatedAt) || 0,
          lastActiveLabel: SessionReader.label(Number(summary.updatedAt) || 0),
          reason: stopped ? 'stopped' : 'older',
          parentSessionId: summary.parentSessionId ?? null,
          running: !!summary.running,
        });
      }
    }

    let rows = [];
    const readErrors = [];
    for (const summary of trackedSummaries) {
      let record;
      let row;
      try {
        record = await this.reader.read(summary.sessionId, summary.updatedAt);
        row = await this.reader.derive(summary.sessionId, summary, record);
      } catch (error) {
        // One unreadable log must not take down the whole project panel. The
        // session stays out of the RA context until it can be read again.
        readErrors.push({ sessionId: summary.sessionId, message: String(error?.message ?? error) });
        continue;
      }
      const sidecar = state.titles[summary.sessionId];
      if (sidecar?.title) {
        row.title = sidecar.title;
        row.titleSource = sidecar.source ?? 'sidecar';
      } else {
        row.titleSource = 'native';
      }
      row.stopped = false;
      // The brief pipeline needs the extracted turns/files/boundaries, while
      // publicRow must not leak them into the canvas payload.
      row.analysis = record.analysis;
      rows.push(row);
    }

    // High-frequency compaction means older turns were already summarized
    // away repeatedly, so handing another task to the session gets diminishing
    // returns. Keep it indexed and visible, but mark it as closed for new task
    // handoffs once both configured thresholds are met.
    if (state.settings.autoBlockDispatchOnCompaction) {
      const triggered = rows.filter(
        (row) =>
          !state.dispatchBlocked[row.sessionId] &&
          shouldBlockDispatch(state.settings, {
            compactions: row.compactions,
            percent: row.context?.percent,
          }),
      );
      if (triggered.length > 0) {
        const at = new Date().toISOString();
        state = await store.update((draft) => {
          for (const row of triggered) {
            // Another Host may have blocked the same row between our read and
            // this serialized write. Keep the first decision and its metadata.
            if (draft.dispatchBlocked[row.sessionId]) continue;
            draft.dispatchBlocked[row.sessionId] = {
              at,
              reason: 'compaction',
              compactions: Number(row.compactions) || 0,
              percent: row.context.percent,
            };
          }
        });
        for (const row of triggered) {
          if (state.dispatchBlocked[row.sessionId]?.at !== at) continue;
          this.ctx.logger?.info?.(
            '[dsh-router-agent] no longer handing tasks to %s after %d compactions at %d%% context occupancy',
            row.sessionId,
            Number(row.compactions) || 0,
            Number(row.context?.percent) || 0,
          );
        }
      }
    }
    for (const row of rows) {
      row.dispatchBlocked =
        state.settings.autoBlockDispatchOnCompaction === true
        && !!state.dispatchBlocked[row.sessionId];
    }

    // Sort by each session's own activity; a child's activity never moves its
    // parent's root position.
    rows.sort((a, b) => a.lastActiveAt - b.lastActiveAt);
    untracked.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
    const forest = buildForest(rows, state);
    // 0.2.2 ordinary forks omit header.parentSession; `buildForest` resolves
    // the parent from the sidecar. Write the resolved edge back onto the public
    // row so the client renders the child under its real parent.
    for (const row of rows) row.parentSessionId = forest.parentOf.get(row.sessionId) ?? null;
    // A DSH fork inherits the source log prefix up to its cut; the child's
    // inheritedEventCount is therefore cut+1. Map that inclusive boundary back
    // to the parent's completed turn so the canvas can attach the fork edge to
    // the actual branch turn instead of only the parent Session card.
    const rowsById = new Map(rows.map((row) => [row.sessionId, row]));
    for (const row of rows) {
      if (!row.parentSessionId) continue;
      const inherited = Number(row.inheritedEventCount) || 0;
      if (inherited <= 0) continue;
      const parentRow = rowsById.get(row.parentSessionId);
      if (!parentRow) continue;
      const cutSeq = inherited - 1;
      const boundary = parentRow.boundaries.find((item) => Number(item.atSeq) === cutSeq);
      if (!boundary) continue;
      row.forkAtSeq = cutSeq;
      row.forkTurn = Number(boundary.turn);
    }
    const parentOf = Object.fromEntries(forest.parentOf);
    const edges = rows
      .filter((row) => parentOf[row.sessionId])
      .map((row) => ({ from: parentOf[row.sessionId], to: row.sessionId }));

    // The tracking dialog lists every real Session in the project, tracked or
    // not, with `tracked` driving the checkbox. Inferred cutoff membership and
    // a manual pin both count as tracked; `reason` explains an unchecked row.
    const allSessions = [
      ...rows.map((row) => ({
        sessionId: row.sessionId,
        title: row.title,
        lastActiveAt: row.lastActiveAt,
        lastActiveLabel: SessionReader.label(row.lastActiveAt),
        tracked: true,
        reason: null,
        parentSessionId: row.parentSessionId,
        running: row.running,
        turns: row.turns,
        compactions: row.compactions ?? 0,
        dispatchBlocked: !!row.dispatchBlocked,
      })),
      ...untracked.map((item) => ({ ...item, tracked: false })),
    ].sort((a, b) => b.lastActiveAt - a.lastActiveAt);

    const dirty = [];
    const summaryPatch = {};
    for (const row of rows) {
      const brief = await store.getBrief(row.sessionId);
      if (!brief || brief.summarizedThroughSeq < row.lastSeq) dirty.push(row);
      const nextSummary = {
        status: brief?.summaryStatus ?? 'pending',
        summarizedThroughSeq: brief?.summarizedThroughSeq ?? -1,
        title: row.title,
        lastActiveAt: row.lastActiveAt,
      };
      const previous = state.summary[row.sessionId];
      if (
        !previous ||
        previous.status !== nextSummary.status ||
        previous.summarizedThroughSeq !== nextSummary.summarizedThroughSeq ||
        previous.title !== nextSummary.title ||
        previous.lastActiveAt !== nextSummary.lastActiveAt
      ) {
        summaryPatch[row.sessionId] = nextSummary;
      }
    }
    if (Object.keys(summaryPatch).length > 0) {
      await store.mergeSummaries(summaryPatch);
      for (const [sessionId, summary] of Object.entries(summaryPatch)) {
        state.summary[sessionId] = { ...summary, updatedAt: new Date().toISOString() };
      }
    }

    if (state.onboarding.status === 'complete') {
      // A partial first index leaves failed rows behind. Once the incremental
      // refresh has written a current brief for a row (or the row was stopped
      // or removed), that failure is no longer actionable. Keep only failures
      // for rows that are still dirty or unreadable this round.
      const failedEntries = Array.isArray(state.onboarding.failed) ? state.onboarding.failed : [];
      const dirtyIds = new Set(dirty.map((row) => row.sessionId));
      const readErrorIds = new Set(readErrors.map((item) => item.sessionId));
      const failed = failedEntries.filter((entry) => {
        const sessionId = entry?.sessionId;
        if (typeof sessionId !== 'string' || !sessionId) return true;
        if (readErrorIds.has(sessionId)) return true;
        return dirtyIds.has(sessionId);
      });
      const done = Math.max(0, rows.length - dirty.length);
      if (
        failed.length !== failedEntries.length ||
        state.onboarding.done !== done ||
        !Array.isArray(state.onboarding.failed)
      ) {
        await store.onboarding({ failed, done });
        state.onboarding.failed = failed;
        state.onboarding.done = done;
      }
    }

    const pipeline = this.pipelineFor(project);
    if (state.onboarding.status === 'complete' && dirty.length > 0) {
      // Incremental maintenance after the user has confirmed the first index.
      pipeline.schedule(dirty);
    } else if (state.onboarding.status === 'running') {
      // The user already confirmed this index; a Host restart resumes it.
      this.startIndexing(project, rows);
    } else if (state.onboarding.status !== 'complete') {
      // Awaiting confirmation / skipped / failed: keep the confirmation card's
      // counts current, but never start model calls on the user's behalf.
      const done = Math.max(0, rows.length - dirty.length);
      if (state.onboarding.total !== rows.length || state.onboarding.done !== done) {
        await store.onboarding({ total: rows.length, done });
        state.onboarding.total = rows.length;
        state.onboarding.done = done;
      }
    }

    if (Date.now() - this.lastPrunedAt > PROJECT_PRUNE_INTERVAL) {
      this.lastPrunedAt = Date.now();
      const keep = new Set(summaries.map((summary) => summary.sessionId));
      if (state.raSessionId) keep.add(state.raSessionId);
      store.pruneBriefs(keep).catch(() => {});
      store.pruneProposals(PROPOSAL_PRUNE_AGE).catch(() => {});
      store.pruneUploads(PROPOSAL_PRUNE_AGE).catch(() => {});
      store.pruneStateKeep(keep).catch(() => {});
    }

    const latest = store.state ?? state;
    return { store, state: latest, rows, untracked, allSessions, roots: forest.roots.map((row) => row.sessionId), edges, dirty, readErrors };
  }

  /**
   * The Host-owned task context of the RA session's latest user message.
   *
   * New prompts are stored out of band in the project sidecar keyed by their
   * exact text, so the visible conversation contains no marker. Signed
   * envelopes are still parsed as a compatibility path for prompts emitted by
   * older versions. `found` distinguishes "no user message yet" (fall back to
   * the panel's active slot) from a manual RA message without Host context
   * (its tool-argument task is more authoritative than a stale active slot).
   */
  async latestTaskContext(agent, store) {
    const sessionId = agent?.id ?? agent?.session?.header?.id;
    if (!sessionId) return { found: false, context: null };
    let live = null;
    try {
      live = this.ctx.sessions.get(sessionId);
    } catch {
      live = null;
    }
    let record;
    try {
      record = await this.reader.read(sessionId, Number(live?.seq) || 0);
    } catch {
      return { found: false, context: null };
    }
    for (let index = record.events.length - 1; index >= 0; index -= 1) {
      const event = record.events[index];
      if (event.type !== 'user/message' || event.data?.source?.kind !== 'user') continue;
      const text = messageText(event.data);
      let context = null;
      try {
        context = await store?.taskContextFor?.(sessionId, text);
      } catch {
        context = null;
      }
      if (context) return { found: true, context };
      if (text.includes(ENVELOPE_PREFIX)) {
        let secret = null;
        try {
          secret = await store?.envelopeSecret?.();
        } catch {
          secret = null;
        }
        const legacy = secret
          ? parseTaskEnvelope(text, { secret, requireSignature: true })
          : null;
        if (legacy) return { found: true, context: legacy };
      }
      return { found: true, context: null };
    }
    return { found: false, context: null };
  }

  async pendingFor(store) {
    const now = Date.now();
    const proposals = await store.listProposals();
    const pending = [];
    for (const proposal of proposals) {
      if (proposal.status === 'executing') {
        // A crashed Host can leave an executing proposal behind. It is not
        // automatically retried (that could duplicate a fork/send); surface it
        // as failed instead once the claim is clearly stale.
        if (now - Number(proposal.claimedAt ?? proposal.createdAt ?? 0) > 15 * 60 * 1000) {
          await store
            .mutateProposal(proposal.token, (current) =>
              current.status === 'executing'
                ? { ...current, status: 'failed', error: 'execution interrupted' }
                : null,
            )
            .catch(() => {});
        }
        continue;
      }
      if (proposal.status !== 'pending') continue;
      if (Number(proposal.expiresAt) <= now) {
        await store
          .mutateProposal(proposal.token, (current) =>
            current.status === 'pending' && Number(current.expiresAt) <= Date.now()
              ? { ...current, status: 'expired' }
              : null,
          )
          .catch(() => {});
        continue;
      }
      pending.push(proposal);
    }
    return pending.sort((a, b) => a.createdAt - b.createdAt);
  }

  async raRunning(state) {
    if (!state.raSessionId) return false;
    return this.ctx.agents.get(state.raSessionId)?.status === 'running' || false;
  }

  /** The panel's single read. */
  async state({ project } = {}) {
    const probe = this.refreshProbe();
    const summaries = await this.reader.summaries();
    const projects = await this.listProjects(summaries);
    const selected = project
      ? projects.find((row) => sameProject(row.project, project)) ?? null
      : projects[0] ?? null;
    if (!selected) {
      return {
        ok: true,
        probe,
        blockers: probeBlockers(probe),
        projects,
        selectedProject: null,
        tree: { project: null, sessions: [], roots: [], edges: [], trackedCount: 0, untrackedCount: 0, readErrors: [] },
        untracked: [],
        allSessions: [],
        settings: null,
        models: null,
        onboarding: null,
        ra: null,
        positions: {},
        pending: [],
        history: [],
      };
    }
    const { store, state, rows, untracked, allSessions, roots, edges, readErrors } = await this.collect(selected.project, { summaries });
    const settings = state.settings;
    const models = await this.modelCatalog();
    const pending = await this.pendingFor(store);
    const history = await store.history(30);
    return {
      ok: true,
      probe,
      blockers: probeBlockers(probe),
      projects,
      selectedProject: selected,
      tree: {
        project: selected.project,
        generatedAt: new Date().toISOString(),
        sessions: rows.map((row) => this.publicRow(row, pending)),
        roots,
        edges,
        trackedCount: rows.length,
        untrackedCount: untracked.length,
        readErrors,
      },
      untracked,
      allSessions,
      settings,
      models: models
        ? {
            default: models.default,
            groups: models.groups.map((group) => ({
              id: group.id,
              name: group.name,
              models: group.models.map((model) => ({
                id: model.id,
                name: model.name,
                ...(model.reasoning
                  ? {
                      reasoning: {
                        efforts: (model.reasoning.efforts ?? []).map((effort) => ({
                          id: effort.id,
                          name: effort.name,
                          ...(effort.description ? { description: effort.description } : {}),
                        })),
                        ...(model.reasoning.defaultEffort !== undefined
                          ? { defaultEffort: model.reasoning.defaultEffort }
                          : {}),
                      },
                    }
                  : {}),
              })),
            })),
          }
        : null,
      onboarding: state.onboarding,
      positions: state.positions ?? {},
      ra: {
        sessionId: state.raSessionId,
        running: await this.raRunning(state),
        task: this.activeTask(selected.project),
      },
      pending,
      history: history.reverse(),
    };
  }

  publicRow(row, pending) {
    const target = pending.some((proposal) => proposal.targetSessionId === row.sessionId);
    return {
      sessionId: row.sessionId,
      title: row.title,
      parentSessionId: row.parentSessionId,
      lastActiveAt: row.lastActiveAt,
      lastActiveLabel: SessionReader.label(row.lastActiveAt),
      turns: row.turns,
      compactions: row.compactions ?? 0,
      running: row.running,
      live: row.live,
      context: row.context,
      boundaries: row.boundaries.slice(-TREE_BOUNDARY_LIMIT).map((boundary) => ({
        turn: boundary.turn,
        atSeq: boundary.atSeq,
        label: String(boundary.label ?? '').trim() || `第 ${boundary.turn} 轮`,
        // Missing/zero time must not render a placeholder “—” as if it were
        // the turn's timestamp; the client hides an empty time label.
        timeLabel: Number(boundary.time) > 0 ? SessionReader.label(Number(boundary.time)) : '',
      })),
      boundaryCount: row.boundaries.length,
      plan: row.plan,
      permissions: row.permissions,
      pending: target,
      titleSource: row.titleSource,
      dispatchBlocked: !!row.dispatchBlocked,
      ...(row.forkTurn === undefined
        ? {}
        : { forkTurn: row.forkTurn, forkAtSeq: row.forkAtSeq ?? null }),
    };
  }

  /** Resolve one tracked row (used by detail, fork points, and tools). */
  async findRow(project, sessionId) {
    const collected = await this.collect(project);
    const row = collected.rows.find((item) => item.sessionId === sessionId);
    if (!row) throw new HttpError(404, 'session-not-tracked', '该会话不在当前项目的跟踪范围内。');
    return { ...collected, row };
  }

  /**
   * Ensure the per-project Router Agent session exists and is live.
   *
   * Concurrent callers share one in-flight creation; otherwise each could
   * create a Router Session and all but the last would be orphaned in the
   * sidebar. The entry is removed on both success and failure so a later call
   * can retry.
   */
  async ensureRA(project) {
    const key = projectKey(project);
    const inflight = this.raPending.get(key);
    if (inflight) return inflight;
    const pending = this.ensureRAOnce(project).finally(() => {
      if (this.raPending.get(key) === pending) this.raPending.delete(key);
    });
    this.raPending.set(key, pending);
    return pending;
  }

  async ensureRAOnce(project) {
    const store = this.storeFor(project);
    const state = await store.read();
    const existing = state.raSessionId;
    if (existing) {
      const live = this.ctx.agents.get(existing);
      if (live) {
        // Older Router sessions were created with a bare cwd and sit in
        //「未分组」; attach is idempotent, so repairing it here is safe.
        await this.attachWorkspace(project, existing);
        return { agent: live, sessionId: existing, created: false };
      }
      let found;
      try {
        found = await this.ctx.sessionController.resolveAgent(existing);
      } catch (error) {
        throw new HttpError(
          503,
          'ra-unavailable',
          `Router 会话暂时无法恢复：${String(error?.message ?? error)}。请稍后重试。`,
        );
      }
      if (found && !('error' in found)) {
        await this.applyRAModel(found.agent, state);
        await this.attachWorkspace(project, existing);
        return { agent: found.agent, sessionId: existing, created: false };
      }
      const code = found?.error?.code;
      if (code !== 'session/not-found') {
        // `agent-busy` and `writer-held` are transient; recreating the Router
        // session here would orphan its conversation. `gateway/internal` is a
        // transport failure. Only a missing Session is recreated.
        if (code === 'session/agent-busy' || code === 'session/writer-held') {
          throw new HttpError(409, 'ra-busy', 'Router 会话正在被另一个操作占用，请稍后重试。');
        }
        throw new HttpError(503, 'ra-unavailable', `Router 会话暂时不可用：${found?.error?.message ?? code ?? 'unknown'}`);
      }
    }
    const created = await this.createSession(project, {
      agentPreset: 'router',
    });
    const sessionId = created.sessionId;
    await store.setRASession(sessionId);
    for (const key of [project, resolve(project), projectKey(project)]) this.raIdCache.delete(key);
    const found = await this.ctx.sessionController.resolveAgent(sessionId);
    if ('error' in found) throw new Error(`Router session was created but no Agent is available: ${sessionId}`);
    await this.applyRAModel(found.agent, state);
    try {
      await this.ctx.sessionController.rename({
        sessionId,
        title: `Router · ${basename(project) || project}`,
      });
    } catch {
      await store.setTitle(sessionId, `Router · ${basename(project) || project}`, 'generated').catch(() => {});
    }
    return { agent: found.agent, sessionId, created: true };
  }

  async applyRAModel(agent, state) {
    const selection = state.settings?.raModel;
    if (selection?.provider && selection?.model) {
      try {
        agent.model.select(selectionOf(selection));
      } catch {
        // The RA keeps the deployment default; the settings modal shows the
        // selected value and the next request reports an unavailable model.
      }
    }
  }

  /**
   * Synchronous system-prompt text for one Router Agent Session.
   *
   * The `systemPrompt.section` provider runs during model assembly and cannot
   * await ProjectStore.read(), so it reads the in-memory sidecar snapshot
   * loaded by state()/collect()/ensureRA()/saveSettings(). Before any of those
   * reads the built-in default applies — the same prompt a fresh Router
   * Session starts with.
   */
  raSystemPromptForSession(session) {
    const project = session?.header?.cwd;
    if (typeof project !== 'string' || !project) return DEFAULT_RA_SYSTEM_PROMPT;
    let store = this.stores.get(resolve(project));
    if (!store) {
      for (const candidate of this.stores.values()) {
        if (sameProject(candidate.project, project)) {
          store = candidate;
          break;
        }
      }
    }
    // The prompt provider runs synchronously during model assembly and may be
    // reached after a Host restart, before any panel/API call loaded the store.
    // Peek the small sidecar file so saved custom prompts work immediately and
    // cross-process setting changes are visible without waiting for a poll.
    let settings = store?.peekSettingsSync?.() ?? null;
    if (!settings) settings = store?.state?.settings ?? null;
    if (!settings) {
      const ephemeral = new ProjectStore(resolve(project), { maxHistory: this.config.maxHistory });
      settings = ephemeral.peekSettingsSync();
    }
    const template = raSystemPromptTemplate(settings);
    const text = fillRouterPrompt(template, {
      project,
      projectName: projectNameOf(project),
      trackingDays: settings?.trackingDays ?? this.config.firstRunDays ?? 7,
      date: localDateLabel(),
    }).trim();
    return text || DEFAULT_RA_SYSTEM_PROMPT;
  }

  /** Send one user task to the Router Agent. */
  async ask({ project, task, composer, attachmentIds }) {
    if (!this.ctx.get?.('agentPresets')) {
      throw new HttpError(503, 'preset-missing', 'Router preset 未加载，无法创建 RA 会话。');
    }
    const store = this.storeFor(project);
    const attachments = await this.resolveAttachments(store, attachmentIds);
    const rawText = String(task ?? '').trim();
    if (!rawText && attachments.length === 0) {
      throw new HttpError(400, 'empty-task', '任务不能为空。');
    }
    const text = rawText || `查看附件：${attachments.map((attachment) => attachment.name).join('、')}`;
    const collected = await this.collect(project);
    const state = collected.state;
    if (collected.rows.length > 0 && state.onboarding.status === 'running') {
      throw new HttpError(409, 'onboarding-running', '首次接入的会话索引正在建立，完成后才能继续路由。');
    }
    const ra = await this.ensureRA(store.project);
    const nextComposer = {
      mode: composer?.mode === 'plan' ? 'plan' : 'standard',
      permissions: ['read-only', 'workspace-write', 'danger-full-access'].includes(composer?.permissions)
        ? composer.permissions
        : state.settings.composer.permissions,
      auto: !!composer?.auto,
    };
    const fileBlocks = await this.attachmentBlocks(store, ra.agent, attachments);
    // Ask is the only path that persists composer preferences (the settings
    // dialog does not own them), but a state write is only needed when the
    // user actually changed something; rewriting identical values would add
    // sidecar I/O and lock contention on every task.
    const savedComposer = state.settings.composer;
    if (
      !savedComposer ||
      savedComposer.mode !== nextComposer.mode ||
      savedComposer.permissions !== nextComposer.permissions ||
      !!savedComposer.auto !== nextComposer.auto
    ) {
      await store.setSettings({ composer: nextComposer });
    }
    const previous = this.activeTask(store.project);
    const nextIds = new Set(attachments.map((attachment) => attachment.id));
    const staleUploads = (previous?.attachments ?? []).filter((attachment) => !nextIds.has(attachment.id));
    if (staleUploads.length > 0) {
      await this.releaseUploads(store, staleUploads.map((attachment) => attachment.id));
    }
    const policy = autoAskPolicy(state.settings);
    const handoffLine = state.settings.newSessionHandoff === false
      ? '新会话交接包已关闭：如果选择 new，不要填写 handoff，新会话只接收任务原文。'
      : '新会话交接包已开启：如果选择 new，请结合已读 brief 在 handoff 中提供简短交接包（目标、相关事实与决定、涉及文件、未决问题或下一步）；不要编造未读内容，没有可交接背景时可省略。';
    const pointLine = state.settings.pointDispatch === false
      ? '分点派发已关闭：整个用户任务只能调用一次 ra_propose，不要传 point，也不要拆分。'
      : '分点派发已开启：如果用户任务明确分成多个独立分点（项目符号或编号列表），逐点判断并分别为每个分点调用一次 ra_propose，传 point 为该分点原文；不要改写、合并或新增分点。单一任务仍只调用一次。';
    const autoLines =
      nextComposer.auto && policy === 'decide'
        ? ['自动执行已开启：不要使用 ask，请直接在 route / fork / new 中选择一个。']
        : nextComposer.auto && policy === 'suggest'
          ? [
              '自动执行已开启：如确实需要追问，必须提供 options；Host 会自动采用第一个建议项继续判断，其余动作直接执行。',
            ]
          : nextComposer.auto
            ? ['自动执行已开启：可以追问（ask），但追问仍需要用户回答；其余动作会直接执行。']
            : [];
    const wrapper = [
      `项目：${store.project}`,
      `用户任务：${text}`,
      composerLine(nextComposer),
      attachmentLine(attachments),
      ...customPromptLines(state.settings, { project: store.project, task: text }),
      handoffLine,
      pointLine,
      ...autoLines,
      '',
      '请先用 ra_tree 查看会话；需要时用 ra_brief 看候选会话的分叉边界；然后用 ra_propose 提交提议（分点派发开启且任务确为多点时，每个分点各调用一次）。不要直接回答任务内容。',
    ].filter((line) => line !== null).join('\n');
    await store.rememberTaskContext({
      sessionId: ra.sessionId,
      prompt: wrapper,
      task: text,
      composer: nextComposer,
      attachmentIds: attachments,
    });
    this.activeTasks.set(this.taskKey(store.project), {
      task: text,
      composer: nextComposer,
      attachments,
      at: Date.now(),
      raSessionId: ra.sessionId,
    });
    await this.ctx.sessionController.prompt(
      {
        requestId: randomUUID(),
        sessionId: ra.sessionId,
        mode: 'queue',
        content: [{ type: 'text', text: wrapper }, ...fileBlocks],
        clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
      new AbortController().signal,
    );
    return { ok: true, raSessionId: ra.sessionId, accepted: true };
  }

  /**
   * RA tool: compact project tree.
   */
  async raTree(agent, args = {}) {
    const project = agent?.session?.header?.cwd;
    if (!project) throw new Error('Router Agent has no project cwd.');
    const { state, rows } = await this.collect(project);
    const result = {
      project,
      sessions: rows.map((row) => ({
        sessionId: row.sessionId,
        title: row.title,
        lastActive: row.lastActiveLabel,
        turns: row.turns,
        running: row.running,
        contextPercent: row.context.percent,
        dispatchBlocked: !!row.dispatchBlocked,
        boundaryCount: row.boundaries.length,
        boundaries: row.boundaries.slice(-RA_TREE_BOUNDARY_LIMIT).map((boundary) => ({
          turn: boundary.turn,
          atSeq: boundary.atSeq,
          label: boundary.label,
        })),
      })),
    };
    // Tool results are validated as lossless JSON; an `undefined` field would
    // reject the whole call, so optional facts are added only when present.
    if (args?.includeStopped === true) {
      result.stoppedCount = Object.keys(state.stopped ?? {}).length;
    }
    return result;
  }

  /** RA tool: one session brief. */
  async raBrief(agent, sessionId) {
    const project = agent?.session?.header?.cwd;
    const { row } = await this.findRow(project, sessionId);
    const brief = await this.pipelineFor(project).ensure(row);
    return {
      sessionId,
      title: brief.title,
      overview: brief.overview,
      topics: brief.topics,
      files: brief.files,
      decisions: brief.decisions,
      boundaryCount: brief.boundaries.length,
      boundaries: brief.boundaries.slice(-RA_BRIEF_BOUNDARY_LIMIT),
      context: row.context,
      turns: row.turns,
      lastActive: row.lastActiveLabel,
      plan: row.plan,
      permissions: row.permissions,
      dispatchBlocked: !!row.dispatchBlocked,
    };
  }

  /** RA tool: recent routing decisions. */
  async raHistory(agent, limit) {
    const project = agent?.session?.header?.cwd;
    const store = this.storeFor(project);
    const rows = await store.history(Math.max(1, Math.min(50, Number(limit) || 12)));
    return { items: rows.reverse() };
  }

  /**
   * RA tool: write exactly one proposal. Nothing is sent here; the Host sends
   * only after confirmation or an explicit auto-mode opt-in.
   */
  async raPropose(agent, args) {
    const project = agent?.session?.header?.cwd;
    if (!project) throw new Error('Router Agent has no project cwd.');
    const store = this.storeFor(project);
    const state = await store.read();
    const policy = autoAskPolicy(state.settings);
    const active = this.activeTask(project);
    const latest = await this.latestTaskContext(agent, store);
    const hostContext = latest.context;
    const action = args?.action;
    if (!['route', 'fork', 'new', 'ask'].includes(action)) {
      throw new Error('ra_propose.action must be route, fork, new, or ask.');
    }
    // The delivered message is the user's original task. Host context matched
    // to the latest user message wins (it survives queued answers and newer
    // tasks); a manual RA chat has no Host context, so its tool argument is
    // more authoritative than a stale panel slot.
    if (latest.found && !hostContext) this.activeTasks.delete(this.taskKey(project));
    const originalTask = String(
      hostContext?.task ?? (latest.found ? args?.task : active?.task) ?? args?.task ?? '',
    ).trim();
    if (action !== 'ask' && !originalTask) throw new Error('ra_propose.task is required for route, fork, and new.');
    let task = originalTask;
    let splitPoint = false;
    const requestedPoint = String(args?.point ?? '').trim();
    if (action !== 'ask' && requestedPoint) {
      if (state.settings.pointDispatch === false) {
        throw new Error('分点派发已关闭：不要传 point，请用一次 ra_propose 提交整个任务。');
      }
      const resolvedPoint = resolveTaskPoint(originalTask, requestedPoint);
      if (!resolvedPoint) {
        throw new Error('ra_propose.point 必须是用户任务中明确列出的一个分点原文，不能改写或新增分点。');
      }
      const cutoff = Date.now() - (Number(this.config.proposalTtlMs) || 600000);
      const recent = (await store.listProposals()).filter((item) =>
        item.sourceTask === originalTask &&
        Number(item.createdAt) >= cutoff &&
        ['pending', 'executing', 'confirmed', 'auto'].includes(item.status),
      );
      const duplicate = recent.find((item) => item.task === resolvedPoint);
      if (duplicate) {
        // Tool retries happen; return the original proposal instead of
        // creating a second one or making the RA retry with a shorter point.
        return {
          token: duplicate.token,
          action: duplicate.action,
          summary: duplicate.summary,
          confirmRequired: duplicate.status === 'pending',
          alreadySubmitted: true,
        };
      }
      if (recent.length >= MAX_TASK_POINTS) {
        throw new Error(`同一原始任务最多拆分为 ${MAX_TASK_POINTS} 个分点。`);
      }
      task = resolvedPoint;
      splitPoint = true;
    }
    const composer =
      hostContext?.composer ??
      (latest.found ? state.settings.composer : active?.composer) ??
      state.settings.composer;
    // The latest Host-sent context is durable and wins over a newer/older
    // active slot; a manual RA chat has no Host context, so only pre-message
    // races fall back to the active task's attachments.
    const attachments = hostContext
      ? await this.resolveAttachments(store, hostContext.attachmentIds ?? [])
      : latest.found
        ? []
        : active?.attachments ?? [];
    if (action === 'ask' && composer.auto && policy === 'decide') {
      throw new Error('自动执行已开启且设置为“交给 RA 判断”：不能追问，请直接在 route / fork / new 中选择一个并提交提议。');
    }
    const token = randomUUID();
    const now = Date.now();
    let target = null;
    let atSeq = null;
    let turn = null;
    let targetLastSeq = null;
    if (action === 'route' || action === 'fork') {
      const found = await this.findRow(project, args?.targetSessionId);
      target = found.row;
      if (action === 'route' && target.dispatchBlocked) {
        throw new Error(
          `会话 ${target.sessionId} 已标记为不再交给该会话。请选择其他 route 目标，或改用 fork / new。`,
        );
      }
      targetLastSeq = target.lastSeq;
      if (action === 'fork') {
        const boundary = args?.atSeq
          ? target.boundaries.find((item) => Number(item.atSeq) === Number(args.atSeq))
          : target.boundaries.at(-1);
        if (!boundary) {
          throw new Error(
            `atSeq ${String(args?.atSeq)} is not a completed turn boundary of ${target.sessionId}.`,
          );
        }
        atSeq = boundary.atSeq;
        turn = boundary.turn;
      }
    }
    if (action === 'ask' && !String(args?.question ?? '').trim()) {
      throw new Error('ra_propose.question is required for ask.');
    }
    const reason = String(args?.reason ?? '').slice(0, 400);
    const handoff = action === 'new'
      ? resolveNewSessionHandoff({
          enabled: state.settings.newSessionHandoff !== false,
          handoff: args?.handoff,
          task,
          reason,
        }) || null
      : null;
    const proposal = {
      token,
      project,
      action,
      task,
      sourceTask: originalTask,
      splitPoint,
      attachments,
      targetSessionId: target?.sessionId ?? null,
      targetTitle: target?.title ?? null,
      targetLastSeq,
      targetPlan: target?.plan?.active ?? null,
      targetPermissions: target?.permissions ?? null,
      atSeq,
      turn,
      title: typeof args?.title === 'string' ? args.title.slice(0, 80) : null,
      question: typeof args?.question === 'string' ? args.question.slice(0, 300) : null,
      options: Array.isArray(args?.options)
        ? args.options.filter((value) => typeof value === 'string').slice(0, 6)
        : [],
      reason,
      handoff,
      composer,
      auto: !!composer.auto && action !== 'ask',
      status: 'pending',
      createdAt: now,
      expiresAt: now + (Number(this.config.proposalTtlMs) || 600000),
      raSessionId: agent?.id ?? active?.raSessionId ?? state.raSessionId,
      summary: this.proposalSummary({ action, target, atSeq, turn, title: args?.title, question: args?.question }),
    };

    // Auto mode + “use the suggestion”: answer the RA's question with its own
    // first option and let the next turn produce the real routing proposal.
    if (action === 'ask' && composer.auto && policy === 'suggest' && proposal.options.length > 0) {
      const answer = proposal.options[0];
      await store.saveProposal({
        ...proposal,
        status: 'answered',
        auto: true,
        answer,
        answeredAt: now,
      });
      try {
        await this.sendFollowUp(project, {
          task: proposal.task,
          composer,
          raSessionId: proposal.raSessionId,
          attachments: proposal.attachments,
          line: `Host 按“自动使用建议项”采用：${answer}`,
        });
      } catch (error) {
        await store
          .saveProposal({
            ...proposal,
            status: 'failed',
            auto: true,
            answer,
            error: String(error?.message ?? error),
          })
          .catch(() => {});
        await this.recordHistory(store, proposal, { result: 'failed' }, 'auto', error);
        throw error;
      }
      await this.recordHistory(store, proposal, { result: 'asked' }, 'auto');
      return {
        token,
        action,
        summary: proposal.summary,
        confirmRequired: false,
        executed: true,
        autoAnswered: true,
        answer,
      };
    }

    if (!proposal.auto) {
      await store.saveProposal(proposal);
      return { token, action, summary: proposal.summary, confirmRequired: action !== 'ask' };
    }

    // Auto mode executes without a user click, but it still records the claim
    // before doing anything and uses the same target/lastSeq guard as confirm.
    proposal.status = 'executing';
    proposal.claimedAt = now;
    await store.saveProposal(proposal);
    if (proposal.targetSessionId) {
      const current = await this.currentLastSeq(proposal.targetSessionId);
      if (current === null) {
        await store.saveProposal({ ...proposal, status: 'failed', error: 'target-unreadable' });
        await this.recordHistory(store, proposal, { result: 'failed' }, 'auto', new Error('target-unreadable'));
        throw new Error('无法读取目标会话的最新进度；自动执行已取消，请重新判断。');
      }
      if (proposal.targetLastSeq !== null && current !== proposal.targetLastSeq) {
        await store.saveProposal({ ...proposal, status: 'target-changed' });
        throw new Error('目标会话在提议后又有新消息；自动执行已取消，请重新判断。');
      }
    }
    const progress = {};
    let result;
    try {
      result = await this.executeProposal(proposal, progress);
    } catch (error) {
      await store.saveProposal({
        ...proposal,
        status: 'failed',
        error: String(error?.message ?? error),
        ...(progress.createdSessionId ? { resultSessionId: progress.createdSessionId } : {}),
      });
      await this.recordHistory(store, proposal, { result: 'failed', targetSessionId: progress.createdSessionId }, 'auto', error);
      throw error;
    }
    await store.saveProposal({ ...proposal, status: 'auto', result, executedAt: Date.now() });
    await this.recordHistory(store, proposal, result, 'auto');
    if (proposal.attachments?.length) {
      await this.releaseUploads(store, proposal.attachments.map((attachment) => attachment.id));
    }
    this.clearActiveTask(proposal.project, proposal.sourceTask ?? proposal.task, proposal.raSessionId);
    return {
      token,
      action,
      summary: proposal.summary,
      confirmRequired: false,
      executed: true,
      result,
    };
  }

  proposalSummary({ action, target, turn, title, question }) {
    if (action === 'ask') return `确认：${String(question ?? '').slice(0, 60)}`;
    if (action === 'new') return title ? `新建「${title}」` : '新建会话';
    if (action === 'fork') return `T${turn ?? '?'} · 从「${target?.title ?? target?.sessionId}」分叉`;
    return `继续「${target?.title ?? target?.sessionId}」`;
  }

  async recordHistory(store, proposal, result, mode, error = null) {
    try {
      await store.appendHistory({
        id: randomUUID(),
        at: new Date().toISOString(),
        task: redactSecrets(proposal.task),
        action: proposal.action,
        targetSessionId: result?.targetSessionId ?? proposal.targetSessionId,
        targetTitle: proposal.targetTitle ? redactSecrets(proposal.targetTitle) : null,
        atSeq: proposal.atSeq,
        turn: proposal.turn,
        reason: redactSecrets(proposal.reason),
        result:
          result?.result === 'failed'
            ? 'failed'
            : result?.result === 'asked'
              ? 'asked'
              : mode === 'auto'
                ? 'auto'
                : result?.result ?? 'sent',
        mode,
        composer: proposal.composer,
        attachments: (proposal.attachments ?? []).map((attachment) => ({
          name: redactSecrets(attachment.name),
          bytes: Number(attachment.size) || 0,
        })),
        error: error ? redactSecrets(String(error?.message ?? error)).slice(0, 2000) : null,
      });
    } catch (historyError) {
      // Dispatch already happened (or has its own error); a history write
      // failure must not turn a successful send into an HTTP 500.
      this.ctx.logger?.warn?.('[dsh-router-agent] history write failed: %o', historyError);
    }
  }

  async api(op, body = {}) {
    const tokenOp = ['confirm', 'choose', 'abandon', 'answer', 'retry', 'retarget'].includes(op);
    const tokenValue = String(body.token ?? '');
    if ((tokenOp || body.token !== undefined) && !/^[A-Za-z0-9_-]{1,80}$/.test(tokenValue)) {
      throw new HttpError(400, 'bad-token', '提议 token 格式不正确。');
    }
    if (
      body.tokens !== undefined &&
      (!Array.isArray(body.tokens) ||
        body.tokens.length === 0 ||
        body.tokens.length > 100 ||
        body.tokens.some(
          (token) => typeof token !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(token),
        ))
    ) {
      throw new HttpError(400, 'bad-token', '提议 token 格式不正确。');
    }
    if (PROJECT_OPS.has(op)) {
      body = { ...body, project: await this.requireProject(body.project) };
    }
    switch (op) {
      case 'refresh':
        return this.state({ project: body.project });
      case 'probe':
        return this.probeReport();
      case 'ping':
        return { ok: true, at: new Date().toISOString() };
      case 'ask':
        return this.ask(body);
      case 'manual':
        return this.manual(body);
      case 'confirm':
        return this.confirm(body);
      case 'dispatch':
        return this.dispatchMany(body);
      case 'choose':
        return this.choose(body);
      case 'abandon':
        return this.abandon(body);
      case 'answer':
        return this.answerAsk(body);
      case 'retry':
        return this.retry(body);
      case 'retarget':
        return this.retarget(body);
      case 'cancelTask':
        return this.cancelTask(body);
      case 'detail':
        return this.detail(body);
      case 'compress':
        return this.compress(body);
      case 'stop':
        return this.stop(body);
      case 'restore':
        return this.restore(body);
      case 'settings':
        return this.saveSettings(body);
      case 'position':
        return this.setPosition(body);
      case 'resetPositions':
        return this.resetPositions(body);
      case 'rename':
        return this.rename(body);
      case 'untracked':
        return this.untracked(body);
      case 'allSessions':
        return this.allSessions(body);
      case 'tracking':
        return this.tracking(body);
      case 'raMode':
        return this.raMode(body);
      case 'history':
        return this.history(body);
      case 'onboarding':
        return this.onboardingOp(body);
      case 'debug':
        if (!this.config.dev) throw new HttpError(404, 'unknown-op', 'Unknown Router operation.');
        return this.debug();
      case 'createTestSession':
        if (!this.config.dev) throw new HttpError(404, 'unknown-op', 'Unknown Router operation.');
        return this.createSession(body.cwd ?? 'D:/tmp/dsh-ra-test', {
          ...(body.agentPreset ? { agentPreset: body.agentPreset } : {}),
        });
      case 'debugAgent':
        if (!this.config.dev) throw new HttpError(404, 'unknown-op', 'Unknown Router operation.');
        return this.debugAgent(body.sessionId);
      case 'applySettings':
        if (!this.config.dev) throw new HttpError(404, 'unknown-op', 'Unknown Router operation.');
        return this.applyDispatchSettings(body.sessionId, body.composer ?? {});
      default:
        throw new HttpError(400, 'unknown-op', `Unknown Router operation "${op}".`);
    }
  }

  async detail({ project, sessionId }) {
    const { row, store } = await this.findRow(project, sessionId);
    const brief = await this.pipelineFor(project).ensure(row);
    return {
      ok: true,
      session: this.publicRow(row, []),
      brief: {
        overview: brief.overview,
        topics: brief.topics,
        decisions: brief.decisions,
        files: brief.files,
      },
      boundaries: row.boundaries,
    };
  }

  /**
   * Validate requested tokens and expand split points that will be delivered
   * as one task to the same Session. Sibling points are added even when the
   * click names only one of them, so a merged delivery cannot leave a second
   * point behind to be rejected later by the target-changed guard.
   */
  async prepareDispatch(project, requestedTokens) {
    const store = this.storeFor(project);
    const now = Date.now();
    const tokens = [...new Set((requestedTokens ?? []).map((token) => String(token)))];
    if (tokens.length === 0) throw new HttpError(400, 'bad-token', '没有可派发的提议。');
    const proposals = await store.listProposals();
    const byToken = new Map(proposals.map((proposal) => [proposal.token, proposal]));
    const selected = new Map();
    for (const token of tokens) {
      const proposal = selected.get(token) ?? byToken.get(token) ?? await store.getProposal(token);
      if (!proposal) throw new HttpError(404, 'proposal-not-found', '提议不存在或已过期。');
      if (!sameProject(proposal.project, store.project)) {
        throw new HttpError(409, 'proposal-project-mismatch', '提议不属于该项目。');
      }
      if (proposal.action === 'ask') {
        throw new HttpError(400, 'ask-not-dispatchable', '追问需要先回答，不能直接派发。');
      }
      if (proposal.status === 'executing') {
        throw new HttpError(409, 'proposal-executing', '该提议正在执行，请勿重复确认。');
      }
      if (proposal.status !== 'pending') throw new HttpError(409, 'proposal-not-pending', '该提议已处理。');
      if (Number(proposal.expiresAt) <= now) {
        await store
          .mutateProposal(token, (current) =>
            current.status === 'pending' ? { ...current, status: 'expired' } : null,
          )
          .catch(() => {});
        throw new HttpError(409, 'proposal-expired', '提议已过期，请重新判断。');
      }
      selected.set(token, proposal);
    }
    for (const proposal of [...selected.values()]) {
      if (proposal.action !== 'route' || proposal.splitPoint !== true) continue;
      const key = proposalMergeKey(proposal);
      if (!key) continue;
      for (const candidate of proposals) {
        if (selected.has(candidate.token)) continue;
        if (candidate.status !== 'pending' || Number(candidate.expiresAt) <= now) continue;
        if (proposalMergeKey(candidate) !== key) continue;
        selected.set(candidate.token, candidate);
      }
    }
    const ordered = [...selected.values()].sort(
      (left, right) =>
        (Number(left.createdAt) || 0) - (Number(right.createdAt) || 0) ||
        String(left.token).localeCompare(String(right.token)),
    );
    return { store, groups: groupPendingProposals(ordered) };
  }

  /** Update every claimed proposal only while it is still executing. */
  async settleGroup(store, claimed, mutate) {
    for (const entry of claimed) {
      await store
        .mutateProposal(entry.token, (current) =>
          current.status === 'executing' ? mutate(current) : null,
        )
        .catch(() => {});
    }
  }

  /** Release composer uploads no pending or executing proposal still needs. */
  async releaseUploads(store, ids) {
    const unique = [...new Set((ids ?? []).filter(Boolean))];
    if (unique.length === 0) return;
    const now = Date.now();
    const keep = new Set();
    for (const proposal of await store.listProposals()) {
      if (proposal.status !== 'pending' && proposal.status !== 'executing') continue;
      if (proposal.status === 'pending' && Number(proposal.expiresAt) <= now) continue;
      for (const attachment of proposal.attachments ?? []) {
        if (attachment?.id) keep.add(attachment.id);
      }
    }
    const removable = unique.filter((id) => !keep.has(id));
    if (removable.length > 0) await store.removeUploads(removable).catch(() => {});
  }

  /**
   * Claim and execute one dispatch group. Split points already merged by the
   * caller become a single prompt; a failure is recorded on every member.
   */
  async executeDispatchGroup(store, group) {
    const claimed = await store.claimProposals(group.tokens, Date.now());
    if (!claimed) throw new HttpError(409, 'proposal-not-pending', '该提议已处理。');
    const sourceOrder = new Map(
      extractTaskPoints(claimed[0].sourceTask ?? '').map((point, index) => [point, index]),
    );
    claimed.sort(
      (left, right) => {
        const leftIndex = sourceOrder.get(left.task);
        const rightIndex = sourceOrder.get(right.task);
        if (leftIndex !== undefined && rightIndex !== undefined && leftIndex !== rightIndex) {
          return leftIndex - rightIndex;
        }
        return (
          (Number(left.createdAt) || 0) - (Number(right.createdAt) || 0) ||
          String(left.token).localeCompare(String(right.token))
        );
      },
    );
    // Every merged point was judged against the target snapshot it recorded.
    // The group is only fresh when all members agree on that snapshot: taking
    // the max let an earlier point ride on a later point's newer snapshot
    // after the target had already changed, bypassing the stale guard.
    const expectedLastSeqs = [];
    for (const proposal of claimed) {
      if (proposal.targetLastSeq === null || proposal.targetLastSeq === undefined) continue;
      const value = Number(proposal.targetLastSeq);
      if (!Number.isFinite(value)) continue;
      if (!expectedLastSeqs.includes(value)) expectedLastSeqs.push(value);
    }
    const targetLastSeq = expectedLastSeqs.length > 0 ? Math.min(...expectedLastSeqs) : null;
    const first = claimed[0];
    const merged = claimed.length > 1;
    const attachmentIds = [
      ...new Set(
        claimed.flatMap((entry) =>
          (entry.attachments ?? []).map((attachment) => attachment?.id).filter(Boolean),
        ),
      ),
    ];
    const dispatch = {
      ...first,
      task: merged ? mergePointTasks(claimed.map((proposal) => proposal.task)) : first.task,
      targetLastSeq,
      attachments: first.attachments ?? [],
    };
    if (dispatch.targetSessionId) {
      const current = await this.currentLastSeq(dispatch.targetSessionId);
      if (current === null) {
        await this.settleGroup(store, claimed, (entry) => ({
          ...entry,
          status: 'failed',
          error: 'target-unreadable',
        }));
        await this.releaseUploads(store, attachmentIds);
        await this.recordHistory(
          store,
          dispatch,
          { result: 'failed' },
          'confirm',
          new Error('target-unreadable'),
        );
        throw new HttpError(409, 'target-unreadable', '无法读取目标会话的最新进度，请重新判断。');
      }
      const stale =
        expectedLastSeqs.length > 0 && expectedLastSeqs.some((value) => value !== current);
      if (stale) {
        await this.settleGroup(store, claimed, (entry) => ({ ...entry, status: 'target-changed' }));
        await this.releaseUploads(store, attachmentIds);
        throw new HttpError(409, 'target-changed', '目标会话在提议后又有新消息，请重新判断。', {
          expected: dispatch.targetLastSeq,
          actual: current,
        });
      }
    }
    const progress = {};
    let result;
    try {
      result = await this.executeProposal(dispatch, progress);
    } catch (error) {
      const sideEffects = !!(progress.createdSessionId || progress.sent || progress.rollbackFailed);
      await this.settleGroup(store, claimed, (entry) =>
        sideEffects
          ? {
              ...entry,
              status: 'failed',
              error: String(error?.message ?? error),
              resultSessionId: progress.createdSessionId ?? null,
            }
          : { ...entry, status: 'pending', claimedAt: undefined },
      );
      await this.recordHistory(
        store,
        dispatch,
        { result: 'failed', targetSessionId: progress.createdSessionId ?? dispatch.targetSessionId },
        'confirm',
        error,
      );
      throw error;
    }
    await this.settleGroup(store, claimed, (entry) => ({
      ...entry,
      status: 'confirmed',
      result,
      executedAt: Date.now(),
    }));
    await this.recordHistory(store, dispatch, result, 'confirm');
    if (attachmentIds.length > 0) await this.releaseUploads(store, attachmentIds);
    if (!claimed.some((entry) => entry.manual)) {
      this.clearActiveTask(dispatch.project, dispatch.sourceTask ?? dispatch.task, dispatch.raSessionId);
    }
    return { result, tokens: claimed.map((entry) => entry.token) };
  }

  async confirm({ project, token }) {
    const { store, groups } = await this.prepareDispatch(project, [token]);
    const { result } = await this.executeDispatchGroup(store, groups[0]);
    return { ok: true, result };
  }

  /**
   * One-click dispatch: execute the named pending proposals, merging split
   * points that target the same Session. Each group is claimed and settled on
   * its own, so one stale target does not block the other groups.
   */
  async dispatchMany({ project, tokens }) {
    if (!Array.isArray(tokens) || tokens.length === 0 || tokens.length > 100) {
      throw new HttpError(400, 'bad-token', '没有可派发的提议。');
    }
    const { store, groups } = await this.prepareDispatch(project, tokens);
    const results = [];
    for (const group of groups) {
      try {
        const outcome = await this.executeDispatchGroup(store, group);
        results.push({
          ok: true,
          tokens: outcome.tokens,
          action: group.primary.action,
          result: outcome.result,
        });
      } catch (error) {
        results.push({
          ok: false,
          tokens: group.tokens,
          action: group.primary.action,
          code: error?.code ?? 'dispatch-failed',
          message: error?.message ?? String(error),
        });
      }
    }
    return { ok: true, results };
  }

  async choose({ project, token, atSeq }) {
    const store = this.storeFor(project);
    const proposal = await store.getProposal(token);
    if (!proposal) throw new HttpError(404, 'proposal-not-found', '提议不存在或已过期。');
    if (!sameProject(proposal.project, store.project)) throw new HttpError(409, 'proposal-project-mismatch', '提议不属于该项目。');
    if (proposal.status !== 'pending') throw new HttpError(409, 'proposal-not-pending', '该提议已处理。');
    if (proposal.action !== 'fork') throw new HttpError(400, 'not-a-fork', '只有分叉提议可以更换分叉点。');
    const { row } = await this.findRow(project, proposal.targetSessionId);
    const boundary = row.boundaries.find((item) => Number(item.atSeq) === Number(atSeq));
    if (!boundary) throw new HttpError(400, 'bad-boundary', '该 atSeq 不是已完成轮次的边界。');
    const updated = await store.mutateProposal(token, (current) => {
      if (current.status !== 'pending') return null;
      return {
        ...current,
        atSeq: boundary.atSeq,
        turn: boundary.turn,
        targetTitle: row.title,
        targetLastSeq: row.lastSeq,
        targetPlan: row.plan?.active ?? null,
        targetPermissions: row.permissions ?? null,
        summary: this.proposalSummary({
          action: 'fork',
          target: row,
          atSeq: boundary.atSeq,
          turn: boundary.turn,
        }),
      };
    });
    if (!updated) throw new HttpError(409, 'proposal-not-pending', '该提议已处理。');
    return { ok: true, proposal: updated };
  }

  async abandon({ project, token }) {
    const store = this.storeFor(project);
    const proposal = await store.getProposal(token);
    if (!proposal) return { ok: true };
    if (!sameProject(proposal.project, store.project)) throw new HttpError(409, 'proposal-project-mismatch', '提议不属于该项目。');
    if (proposal.status === 'executing') {
      throw new HttpError(409, 'proposal-executing', '该提议正在执行，不能取消。');
    }
    const updated = await store.mutateProposal(token, (current) =>
      TERMINAL.has(current.status) ? null : { ...current, status: 'abandoned', executedAt: Date.now() },
    );
    if (updated) {
      await store
        .appendHistory({
          id: randomUUID(),
          at: new Date().toISOString(),
          task: redactSecrets(updated.task),
          action: updated.action,
          targetSessionId: updated.targetSessionId,
          targetTitle: updated.targetTitle ? redactSecrets(updated.targetTitle) : null,
          reason: redactSecrets(updated.reason),
          result: 'abandoned',
          mode: 'manual',
          composer: updated.composer,
        })
        .catch(() => {});
      if (updated.attachments?.length) {
        await this.releaseUploads(store, updated.attachments.map((attachment) => attachment.id));
      }
    if (!updated.manual) this.clearActiveTask(updated.project, updated.sourceTask ?? updated.task, updated.raSessionId);
    }
    return { ok: true };
  }

  /**
   * Queue one follow-up turn on the RA session (an answer, an auto-selected
   * suggestion, or a “judge again” request) while keeping the original task in
   * the envelope so a newer queued task cannot silently replace it.
   */
  async sendFollowUp(project, { task, composer, line, attachments }) {
    const store = this.storeFor(project);
    const state = await store.read();
    const ra = await this.ensureRA(store.project);
    const current = this.activeTask(store.project);
    const effectiveTask = String(task ?? current?.task ?? '').trim() || '（沿用当前任务）';
    const effectiveComposer = composer ?? current?.composer ?? state.settings.composer;
    const effectiveAttachments = Array.isArray(attachments) ? attachments : current?.attachments ?? [];
    const prompt = [
      `项目：${store.project}`,
      `用户任务：${effectiveTask}`,
      composerLine(effectiveComposer),
      attachmentLine(effectiveAttachments),
      ...customPromptLines(state.settings, { project: store.project, task: effectiveTask }),
      line,
      '',
      '请据此继续判断，并用 ra_propose 提交恰好一个提议。',
    ].filter((entry) => entry !== null).join('\n');
    await store.rememberTaskContext({
      sessionId: ra.sessionId,
      prompt,
      task: effectiveTask,
      composer: effectiveComposer,
      attachmentIds: effectiveAttachments,
    });
    await this.ctx.sessionController.prompt(
      {
        requestId: randomUUID(),
        sessionId: ra.sessionId,
        mode: 'queue',
        content: [{ type: 'text', text: prompt }],
        clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
      new AbortController().signal,
    );
    this.activeTasks.set(this.taskKey(store.project), {
      task: effectiveTask,
      composer: effectiveComposer,
      attachments: effectiveAttachments,
      at: Date.now(),
      raSessionId: ra.sessionId,
    });
    return ra;
  }

  /** Answer an `ask` proposal by feeding the answer back to the RA. */
  async answerAsk({ project, token, answer }) {
    const store = this.storeFor(project);
    const state = await store.read();
    const proposal = await store.getProposal(token);
    if (!proposal) throw new HttpError(404, 'proposal-not-found', '提议不存在或已过期。');
    if (!sameProject(proposal.project, store.project)) throw new HttpError(409, 'proposal-project-mismatch', '提议不属于该项目。');
    if (proposal.status !== 'pending') throw new HttpError(409, 'proposal-not-pending', '该提议已处理。');
    if (proposal.action !== 'ask') throw new HttpError(400, 'not-an-ask', '只有追问提议可以回答。');
    const value = String(answer ?? '').trim();
    if (!value) throw new HttpError(400, 'empty-answer', '回答不能为空。');
    const composer = proposal.composer ?? state.settings.composer;
    const ra = await this.ensureRA(store.project);
    const claimed = await store.mutateProposal(token, (current) =>
      current.status === 'pending' ? { ...current, status: 'executing', claimedAt: Date.now() } : null,
    );
    if (!claimed) throw new HttpError(409, 'proposal-not-pending', '该提议已处理。');
    // Keep the task the user is answering in Host-side turn context. The RA's
    // latest user message is the durable source `ra_propose` uses, so answering
    // an older question cannot silently pick up a newer queued task.
    const prompt = [
      `项目：${store.project}`,
      `用户任务：${claimed.task}`,
      composerLine(composer),
      attachmentLine(claimed.attachments ?? []),
      ...customPromptLines(state.settings, { project: store.project, task: claimed.task }),
      `用户回答：${value}`,
      '',
      '请据此继续判断，并用 ra_propose 提交恰好一个提议。',
    ].filter((entry) => entry !== null).join('\n');
    try {
      await store.rememberTaskContext({
        sessionId: ra.sessionId,
        prompt,
        task: claimed.task,
        composer,
        attachmentIds: claimed.attachments ?? [],
      });
      await this.ctx.sessionController.prompt(
        {
          requestId: randomUUID(),
          sessionId: ra.sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: prompt }],
          clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        new AbortController().signal,
      );
    } catch (error) {
      await store
        .mutateProposal(token, (current) =>
          current.status === 'executing' ? { ...current, status: 'pending', claimedAt: undefined } : null,
        )
        .catch(() => {});
      throw error;
    }
    // The answer proposal is done; the RA will write a new one. Keep the task
    // active for the Router session's next proposal.
    this.activeTasks.set(this.taskKey(store.project), {
      task: claimed.task,
      composer,
      attachments: claimed.attachments ?? [],
      at: Date.now(),
      raSessionId: ra.sessionId,
    });
    await store
      .mutateProposal(token, (current) =>
        current.status === 'executing'
          ? { ...current, status: 'answered', answer: redactSecrets(value), answeredAt: Date.now() }
          : null,
      )
      .catch(() => {});
    await store
      .appendHistory({
        id: randomUUID(),
        at: new Date().toISOString(),
        task: redactSecrets(claimed.task),
        action: claimed.action,
        targetSessionId: null,
        targetTitle: null,
        reason: redactSecrets(claimed.reason),
        result: 'asked',
        mode: 'manual',
        composer,
        answer: redactSecrets(value),
      })
      .catch(() => {});
    return { ok: true, raSessionId: ra.sessionId };
  }

  /**
   * Manual dispatch: the user picked the target and action on the canvas,
   * bypassing the RA. It executes immediately because a second confirmation
   * would only repeat the choice the user just made. The proposal record is
   * still written (executing → confirmed/failed) for audit and failure
   * recovery, and it never auto-executes on its own.
   */
  async manual({ project, task, action, targetSessionId, atSeq, composer, attachmentIds }) {
    if (!['route', 'fork', 'new'].includes(action)) {
      throw new HttpError(400, 'bad-action', '手动派发只支持 route、fork 或 new。');
    }
    const store = this.storeFor(project);
    const attachments = await this.resolveAttachments(store, attachmentIds);
    const rawText = String(task ?? '').trim();
    if (!rawText && attachments.length === 0) {
      throw new HttpError(400, 'empty-task', '任务不能为空。');
    }
    const text = rawText || `查看附件：${attachments.map((attachment) => attachment.name).join('、')}`;
    const state = await store.read();
    const nextComposer = {
      mode: composer?.mode === 'plan' ? 'plan' : 'standard',
      permissions: ['read-only', 'workspace-write', 'danger-full-access'].includes(composer?.permissions)
        ? composer.permissions
        : state.settings.composer.permissions,
      auto: false,
    };
    const token = randomUUID();
    const now = Date.now();
    let target = null;
    let boundary = null;
    if (action === 'route' || action === 'fork') {
      const found = await this.findRow(project, targetSessionId);
      target = found.row;
      if (action === 'route' && target.dispatchBlocked) {
        throw new HttpError(409, 'dispatch-blocked', DISPATCH_BLOCKED_MESSAGE);
      }
      if (action === 'fork') {
        boundary = atSeq
          ? target.boundaries.find((item) => Number(item.atSeq) === Number(atSeq))
          : target.boundaries.at(-1);
        if (!boundary) {
          throw new HttpError(400, 'no-boundary', '该会话还没有可作为分叉点的已完成轮次。');
        }
      }
    }
    const proposal = {
      token,
      project,
      action,
      task: text,
      attachments,
      targetSessionId: target?.sessionId ?? null,
      targetTitle: target?.title ?? null,
      targetLastSeq: target?.lastSeq ?? null,
      targetPlan: target?.plan?.active ?? null,
      targetPermissions: target?.permissions ?? null,
      atSeq: boundary?.atSeq ?? null,
      turn: boundary?.turn ?? null,
      title: null,
      question: null,
      options: [],
      reason: '手动派发：由用户在画布上指定目标。',
      composer: nextComposer,
      auto: false,
      manual: true,
      status: 'pending',
      createdAt: now,
      expiresAt: now + (Number(this.config.proposalTtlMs) || 600000),
      raSessionId: state.raSessionId,
      summary: this.proposalSummary({
        action,
        target,
        atSeq: boundary?.atSeq,
        turn: boundary?.turn,
      }),
    };
    await store.saveProposal({ ...proposal, status: 'executing', claimedAt: now });
    const progress = {};
    let result;
    try {
      result = await this.executeProposal(proposal, progress);
    } catch (error) {
      await store
        .saveProposal({
          ...proposal,
          status: 'failed',
          error: String(error?.message ?? error),
          ...(progress.createdSessionId ? { resultSessionId: progress.createdSessionId } : {}),
        })
        .catch(() => {});
      await this.recordHistory(
        store,
        proposal,
        { result: 'failed', targetSessionId: progress.createdSessionId ?? proposal.targetSessionId },
        'manual',
        error,
      );
      throw error;
    }
    await store.saveProposal({ ...proposal, status: 'confirmed', result, executedAt: Date.now() });
    await this.recordHistory(store, proposal, result, 'manual');
    if (attachments.length) {
      await this.releaseUploads(store, attachments.map((attachment) => attachment.id));
    }
    return { ok: true, token, summary: proposal.summary, result };
  }

  /** Abandon a pending proposal and ask the RA to judge the same task again. */
  async retry({ project, token, note }) {
    const store = this.storeFor(project);
    const proposal = await store.getProposal(token);
    if (!proposal) throw new HttpError(404, 'proposal-not-found', '提议不存在或已过期。');
    if (!sameProject(proposal.project, store.project)) {
      throw new HttpError(409, 'proposal-project-mismatch', '提议不属于该项目。');
    }
    if (proposal.status !== 'pending') throw new HttpError(409, 'proposal-not-pending', '该提议已处理。');
    if (proposal.manual) {
      throw new HttpError(400, 'manual-proposal', '手动派发的提议不能交给 Router 重新判断；请取消后重新选择目标。');
    }
    const updated = await store.mutateProposal(token, (current) =>
      current.status === 'pending'
        ? { ...current, status: 'abandoned', executedAt: Date.now(), revisedAt: Date.now() }
        : null,
    );
    if (!updated) throw new HttpError(409, 'proposal-not-pending', '该提议已处理。');
    const correction = String(note ?? '').trim().slice(0, 500);
    const split = updated.splitPoint === true && typeof updated.sourceTask === 'string' && updated.sourceTask.trim() !== '';
    const baseLine = correction
      ? `用户要求重新判断：${correction}`
      : '用户要求重新判断，请重新考虑目标或动作。';
    try {
      await this.sendFollowUp(project, {
        // A split point retry must keep the full original task as Host
        // context: ra_propose matches `point` against that task and stores it
        // as sourceTask. Sending only the point would lose both.
        task: split ? updated.sourceTask : updated.task,
        composer: updated.composer,
        attachments: updated.attachments ?? [],
        line: split
          ? `${baseLine}\n只重新判断该分点，仍用 ra_propose 的 point 传入该分点原文，其他分点保留。分点原文：${updated.task}`
          : baseLine,
      });
    } catch (error) {
      await store
        .mutateProposal(token, (current) =>
          current.status === 'abandoned'
            ? { ...current, status: 'pending', executedAt: undefined, revisedAt: undefined }
            : null,
        )
        .catch(() => {});
      throw error;
    }
    await this.recordHistory(store, updated, { result: 'revised' }, 'manual');
    return { ok: true };
  }

  /** Change a pending route/fork/new proposal's target without re-asking the RA. */
  async retarget({ project, token, sessionId }) {
    const store = this.storeFor(project);
    const proposal = await store.getProposal(token);
    if (!proposal) throw new HttpError(404, 'proposal-not-found', '提议不存在或已过期。');
    if (!sameProject(proposal.project, store.project)) {
      throw new HttpError(409, 'proposal-project-mismatch', '提议不属于该项目。');
    }
    if (proposal.status !== 'pending') throw new HttpError(409, 'proposal-not-pending', '该提议已处理。');
    if (proposal.manual || !['route', 'fork', 'new'].includes(proposal.action)) {
      throw new HttpError(400, 'not-retargetable', '只有继续、分叉或新建提议可以更换目标。');
    }
    const toNew = sessionId === null || sessionId === undefined || sessionId === '';
    const state = await store.read();
    let row = null;
    let action = 'new';
    let boundary = null;
    if (!toNew) {
      ({ row } = await this.findRow(project, sessionId));
      action = proposal.action === 'fork' ? 'fork' : 'route';
      if (action === 'route' && row.dispatchBlocked) {
        throw new HttpError(409, 'dispatch-blocked', DISPATCH_BLOCKED_MESSAGE);
      }
      boundary = action === 'fork' ? row.boundaries.at(-1) : null;
      if (action === 'fork' && !boundary) {
        throw new HttpError(400, 'no-boundary', '该会话还没有可作为分叉点的已完成轮次。');
      }
    }
    const updated = await store.mutateProposal(token, (current) => {
      if (current.status !== 'pending') return null;
      if (toNew) {
        const handoff = current.action === 'new' && current.handoff
          ? current.handoff
          : resolveNewSessionHandoff({
              enabled: state.settings.newSessionHandoff !== false,
              handoff: '',
              task: current.task,
              reason: current.reason,
            }) || null;
        return {
          ...current,
          action: 'new',
          targetSessionId: null,
          targetTitle: null,
          targetLastSeq: null,
          targetPlan: null,
          targetPermissions: null,
          atSeq: null,
          turn: null,
          handoff,
          summary: this.proposalSummary({ action: 'new', title: current.title }),
        };
      }
      return {
        ...current,
        action,
        targetSessionId: row.sessionId,
        targetTitle: row.title,
        targetLastSeq: row.lastSeq,
        targetPlan: row.plan?.active ?? null,
        targetPermissions: row.permissions ?? null,
        atSeq: boundary?.atSeq ?? null,
        turn: boundary?.turn ?? null,
        handoff: null,
        summary: this.proposalSummary({
          action,
          target: row,
          atSeq: boundary?.atSeq,
          turn: boundary?.turn,
        }),
      };
    });
    if (!updated) throw new HttpError(409, 'proposal-not-pending', '该提议已处理。');
    return { ok: true, proposal: updated };
  }

  /** Stop waiting for the RA and drop queued prompts for the active task. */
  async cancelTask({ project }) {
    const store = this.storeFor(project);
    const state = await store.read();
    const active = this.activeTask(project);
    this.activeTasks.delete(this.taskKey(project));
    if (active?.attachments?.length) {
      await this.releaseUploads(store, active.attachments.map((attachment) => attachment.id));
    }
    let canceled = false;
    if (state.raSessionId) {
      const agent = this.ctx.agents.get(state.raSessionId);
      if (agent && agent.status === 'running' && typeof agent.cancel === 'function') {
        try {
          agent.cancel({ kind: 'user' });
          canceled = true;
        } catch (error) {
          this.ctx.logger?.warn?.('[dsh-router-agent] RA cancel failed: %o', error);
        }
      }
    }
    return { ok: true, canceled, hadTask: !!active };
  }

  async currentLastSeq(sessionId) {
    const found = this.ctx.sessions.get(sessionId);
    if (found) {
      const events = found.snapshotEvents?.() ?? [];
      return events.at(-1)?.seq ?? -1;
    }
    try {
      const snapshot = await this.ctx.sessionQuery.readSession(sessionId);
      return snapshot.events.at(-1)?.seq ?? -1;
    } catch {
      return null;
    }
  }

  async resolveAgent(sessionId) {
    const found = await this.ctx.sessionController.resolveAgent(sessionId);
    if ('error' in found) throw new HttpError(409, 'session-unavailable', found.error.message ?? '会话不可用。');
    return found.agent;
  }

  /**
   * Apply the composer's session-level dispatch settings to the target. Plan
   * mode and permissions are not per-prompt knobs; the card shows the before →
   * after values so the user knows the target itself changes.
   */
  async applyDispatchSettings(sessionId, composer) {
    const agent = await this.resolveAgent(sessionId);
    const projection = await this.ctx.sessionController
      .projections({ sessionId }, new AbortController().signal)
      .catch(() => null);
    const beforePlan = !!projection?.values?.plan?.active;
    const beforePermissions = projection?.values?.permissions?.currentValue ?? null;
    const planRequested = composer?.mode === 'plan';
    const planChange = planRequested !== beforePlan;
    const permissionRequested = composer?.permissions ?? null;
    const permissionChange = !!permissionRequested && permissionRequested !== beforePermissions;
    const commands = this.ctx.get?.('commands');
    const permissions = this.ctx.get?.('permissionPresets');
    // Check capabilities before mutating anything; a half-applied dispatch
    // would otherwise leave the target in the new plan mode after a 409.
    if (planChange && !commands?.execute) {
      throw new HttpError(409, 'plan-unavailable', '计划模式切换失败：命令服务不可用');
    }
    if (permissionChange && !permissions?.set) {
      throw new HttpError(409, 'permission-unavailable', '权限切换失败：权限服务不可用');
    }
    const signal = new AbortController().signal;
    let planApplied = beforePlan;
    let permissionApplied = beforePermissions;
    let stage = 'plan';
    try {
      if (planChange) {
        const execution = await commands.execute(
          agent,
          planRequested ? '/plan' : '/plan off',
          [],
          signal,
        );
        if (!execution) throw new Error('计划模式命令不可用');
        if (execution.result?.kind === 'error') throw new Error(execution.result.text);
        planApplied = planRequested;
      }
      stage = 'permission';
      if (permissionChange) {
        permissions.set(agent.session, permissionRequested);
        permissionApplied = permissionRequested;
      }
    } catch (error) {
      // Best-effort rollback to the observed before-state.
      if (permissionApplied !== beforePermissions && permissions?.set && beforePermissions) {
        try {
          permissions.set(agent.session, beforePermissions);
        } catch {
          // The target keeps the new permission; the error below still tells
          // the user the dispatch did not happen.
        }
      }
      if (planApplied !== beforePlan && commands?.execute) {
        try {
          await commands.execute(agent, beforePlan ? '/plan' : '/plan off', [], signal);
        } catch {
          // Best effort only.
        }
      }
      const code = stage === 'plan' ? 'plan-unavailable' : 'permission-unavailable';
      const label = stage === 'plan' ? '计划模式' : '权限';
      throw new HttpError(409, code, `${label}切换失败：${String(error?.message ?? error)}`);
    }
    return {
      plan: { before: beforePlan, after: planApplied, requested: planRequested },
      permissions: { before: beforePermissions, after: permissionApplied, requested: permissionRequested },
    };
  }

  /** Best-effort restoration of the observed plan/permission state after a failed dispatch. */
  async rollbackDispatchSettings(sessionId, dispatch) {
    if (!dispatch) return true;
    const agent = await this.resolveAgent(sessionId).catch(() => null);
    if (!agent) return false;
    let ok = true;
    const permissions = this.ctx.get?.('permissionPresets');
    if (dispatch.permissions?.after !== dispatch.permissions?.before) {
      const before = dispatch.permissions?.before;
      if (permissions?.set && before) {
        try {
          permissions.set(agent.session, before);
        } catch {
          ok = false;
        }
      } else {
        ok = false;
      }
    }
    const commands = this.ctx.get?.('commands');
    if (dispatch.plan?.after !== dispatch.plan?.before) {
      if (!commands?.execute) {
        ok = false;
      } else {
        try {
          const execution = await commands.execute(
            agent,
            dispatch.plan?.before ? '/plan' : '/plan off',
            [],
            new AbortController().signal,
          );
          if (!execution || execution.result?.kind === 'error') ok = false;
        } catch {
          ok = false;
        }
      }
    }
    return ok;
  }

  /** Deliver the prompt after settings were applied, rolling those settings back on failure. */
  async sendAfterDispatch(store, sessionId, task, attachments, dispatch, progress) {
    try {
      await this.promptWithAttachments(store, sessionId, task, attachments);
      progress.sent = true;
    } catch (error) {
      const rolledBack = await this.rollbackDispatchSettings(sessionId, dispatch).catch(() => false);
      progress.rollbackFailed = !rolledBack;
      throw error;
    }
  }

  /** Deliver one task plus its sidecar attachments to a live target Agent. */
  async promptWithAttachments(store, sessionId, task, attachments = []) {
    const agent = await this.resolveAgent(sessionId);
    const blocks = await this.attachmentBlocks(store, agent, attachments);
    await this.prompt(sessionId, task, blocks);
  }

  async prompt(sessionId, task, extraBlocks = []) {
    await this.ctx.sessionController.prompt(
      {
        requestId: randomUUID(),
        sessionId,
        mode: 'queue',
        content: [{ type: 'text', text: task }, ...extraBlocks],
        clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
      new AbortController().signal,
    );
  }

  async executeProposal(proposal, progress = {}) {
    const store = this.storeFor(proposal.project);
    const settings = await store.read();
    if (proposal.action === 'ask') {
      return { result: 'asked', targetSessionId: null };
    }
    if (proposal.action === 'route') {
      if (!proposal.targetSessionId) throw new HttpError(400, 'no-target', '继续动作缺少目标会话。');
      const { row } = await this.findRow(proposal.project, proposal.targetSessionId);
      if (row.dispatchBlocked) {
        throw new HttpError(409, 'dispatch-blocked', DISPATCH_BLOCKED_MESSAGE);
      }
      const dispatch = await this.applyDispatchSettings(proposal.targetSessionId, proposal.composer);
      progress.settingsApplied = true;
      await this.sendAfterDispatch(
        store,
        proposal.targetSessionId,
        proposal.task,
        proposal.attachments ?? [],
        dispatch,
        progress,
      );
      return { result: 'sent', targetSessionId: proposal.targetSessionId, dispatch };
    }
    if (proposal.action === 'fork') {
      if (!proposal.targetSessionId || proposal.atSeq == null) {
        throw new HttpError(400, 'no-boundary', '分叉缺少目标或边界。');
      }
      await this.findRow(proposal.project, proposal.targetSessionId);
      const forked = await this.ctx.sessionController.fork({
        sessionId: proposal.targetSessionId,
        atSeq: proposal.atSeq,
        allowMigration: true,
      });
      progress.createdSessionId = forked.sessionId;
      // The fork controller only inherits a Workspace from its source Session;
      // an ungrouped source would otherwise put the child in「未分组」too.
      await this.attachWorkspace(proposal.project, forked.sessionId);
      await store.recordLineage(forked.sessionId, proposal.targetSessionId, { pin: true });
      if (proposal.title) await this.renameSession(store, forked.sessionId, proposal.title);
      if (settings.settings.defaultSessionModel) await this.selectSessionModel(forked.sessionId, settings.settings.defaultSessionModel);
      const dispatch = await this.applyDispatchSettings(forked.sessionId, proposal.composer);
      progress.settingsApplied = true;
      await this.sendAfterDispatch(
        store,
        forked.sessionId,
        proposal.task,
        proposal.attachments ?? [],
        dispatch,
        progress,
      );
      return {
        result: 'forked',
        targetSessionId: proposal.targetSessionId,
        sessionId: forked.sessionId,
        atSeq: proposal.atSeq,
        turn: proposal.turn,
        dispatch,
      };
    }
    if (proposal.action === 'new') {
      const created = await this.createSession(proposal.project);
      progress.createdSessionId = created.sessionId;
      if (proposal.title) await this.renameSession(store, created.sessionId, proposal.title);
      if (settings.settings.defaultSessionModel) await this.selectSessionModel(created.sessionId, settings.settings.defaultSessionModel);
      const dispatch = await this.applyDispatchSettings(created.sessionId, proposal.composer);
      progress.settingsApplied = true;
      // A pre-upgrade pending proposal may have no stored handoff. When the
      // project setting is still on, give it the same concise fallback as a
      // fresh RA proposal; manual new dispatches never attach one.
      const handoffPack = proposal.handoff
        || (!proposal.manual && settings.settings.newSessionHandoff !== false
          ? fallbackHandoff({ task: proposal.task, reason: proposal.reason })
          : '');
      const handoff = handoffPack ? formatNewSessionTask(proposal.task, handoffPack) : proposal.task;
      await this.sendAfterDispatch(
        store,
        created.sessionId,
        handoff,
        proposal.attachments ?? [],
        dispatch,
        progress,
      );
      return {
        result: 'created',
        sessionId: created.sessionId,
        dispatch,
        handoff: !!handoffPack,
      };
    }
    throw new HttpError(400, 'bad-action', `Unknown proposal action "${proposal.action}".`);
  }

  async selectSessionModel(sessionId, selection) {
    if (!selection?.provider || !selection?.model) return;
    const agent = await this.resolveAgent(sessionId);
    agent.model.select(selectionOf(selection));
  }

  async renameSession(store, sessionId, title) {
    const clean = String(title).trim().slice(0, 120);
    if (!clean) return;
    await store.setTitle(sessionId, clean, 'manual');
    try {
      await this.ctx.sessionController.rename({ sessionId, title: clean });
    } catch {
      // sidecar title still renders; native rename is best effort
    }
  }

  async compress({ project, sessionId }) {
    await this.findRow(project, sessionId);
    const agent = this.ctx.agents.get(sessionId);
    if (!agent) {
      throw new HttpError(409, 'session-not-live', '压缩需要会话已在运行中的 Agent；请先在 DSH 中打开该会话。');
    }
    if (agent.status === 'running') {
      throw new HttpError(409, 'session-busy', '会话正在运行，压缩需要空闲的 Agent；请等本轮结束后再试。');
    }
    const controller = new AbortController();
    try {
      if (this.ctx.get?.('compaction')?.compactNow) {
        await this.ctx.get('compaction').compactNow(agent, controller.signal);
      } else {
        const commands = this.ctx.get?.('commands');
        if (!commands?.execute) throw new Error('命令服务不可用');
        const execution = await commands.execute(agent, '/compact', [], controller.signal);
        if (!execution) throw new Error('压缩命令不可用');
        if (execution.result?.kind === 'error') throw new Error(execution.result.text);
      }
    } catch (error) {
      throw new HttpError(409, 'compact-failed', `压缩失败：${String(error?.message ?? error)}`);
    }
    const { row } = await this.findRow(project, sessionId);
    return { ok: true, context: row.context };
  }

  async stop({ project, sessionId }) {
    const { store } = await this.findRow(project, sessionId);
    const state = await store.read();
    await store.stopSession(sessionId, {
      parentSessionId: state.lineage?.[sessionId],
    });
    await store.update((next) => {
      delete next.pinned?.[sessionId];
    });
    return this.state({ project });
  }

  async restore({ project, sessionId }) {
    const id = typeof sessionId === 'string' ? sessionId.trim() : '';
    if (!id) throw new HttpError(400, 'bad-session', '会话标识无效。');
    const collected = await this.collect(project);
    if (!collected.allSessions.some((item) => item.sessionId === id)) {
      throw new HttpError(404, 'session-not-found', '该会话不在当前项目中。');
    }
    const store = collected.store;
    await store.restoreSession(id);
    await store.update((state) => {
      state.pinned = { ...(state.pinned ?? {}), [id]: true };
    });
    return this.state({ project });
  }

  async untracked({ project }) {
    const { untracked, store } = await this.collect(project);
    return { ok: true, items: untracked, history: await store.history(20) };
  }

  /**
   * Every real Session in the project, with its current tracking state.
   * Passing `all: true` returns workspace groups for every project instead;
   * the settings dialog uses that view to manage tracking across workspaces.
   */
  async allSessions({ project, all } = {}) {
    if (all === true) {
      return { ok: true, groups: await this.allSessionGroups() };
    }
    const { allSessions } = await this.collect(project);
    return { ok: true, items: allSessions };
  }

  /**
   * The plan state of the project's Router Agent session.
   *
   * The composer's mode is a dispatch setting for the target Session, but the
   * panel can otherwise open in a saved "plan" state while the Router session
   * itself is not in plan mode. The client reads this on project entry so the
   * two never disagree. It never creates or resumes the RA.
   */
  async raMode({ project }) {
    const store = this.storeFor(project);
    const state = await store.read();
    if (!state.raSessionId) return { ok: true, sessionId: null, plan: false };
    let projection = null;
    try {
      projection = await this.ctx.sessionController.projections(
        { sessionId: state.raSessionId },
        new AbortController().signal,
      );
    } catch {
      // The router preset does not mount plan mode; an unreadable projection
      // is treated as standard rather than resurrecting a saved "plan".
    }
    return {
      ok: true,
      sessionId: state.raSessionId,
      plan: !!projection?.values?.plan?.active,
    };
  }

  /**
   * Apply one batch of checkbox changes from the all-sessions dialog.
   *
   * Checking means "include in the index": clear a manual stop and pin the
   * Session so the tracking window cannot drop it. Unchecking means "stop
   * tracking": remove the pin and record the manual stop. Unknown ids are
   * rejected so the API cannot write arbitrary rows into the sidecar.
   */
  async tracking({ project, track, untrack }) {
    const ids = (value) =>
      Array.isArray(value)
        ? [...new Set(value.filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim()))]
        : [];
    const add = ids(track);
    const remove = ids(untrack);
    if (add.length === 0 && remove.length === 0) return { ok: true, changed: 0 };
    const collected = await this.collect(project);
    const known = new Set(collected.allSessions.map((item) => item.sessionId));
    const tracked = new Set(collected.rows.map((row) => row.sessionId));
    for (const sessionId of add) {
      if (!known.has(sessionId)) {
        throw new HttpError(404, 'session-not-found', '该会话不在当前项目中。');
      }
    }
    for (const sessionId of remove) {
      if (!tracked.has(sessionId)) {
        throw new HttpError(400, 'session-not-tracked', '该会话不在跟踪范围内。');
      }
    }
    const parentOf = Object.fromEntries(
      collected.rows.map((row) => [row.sessionId, row.parentSessionId]),
    );
    await collected.store.setTracking({ track: add, untrack: remove, parentOf });
    return this.state({ project });
  }

  async history({ project, limit }) {
    const store = this.storeFor(project);
    return { ok: true, items: (await store.history(limit ?? 100)).reverse() };
  }

  /**
   * Persist one Session card's free-form world position under `.dsh_RA/state.json`.
   * The session must still be indexed in this project; coordinates are rounded
   * to whole world pixels and bounded to keep the sidecar and SVG view sane.
   */
  async setPosition({ project, sessionId, x, y }) {
    if (typeof sessionId !== 'string' || !sessionId.trim()) {
      throw new HttpError(400, 'bad-session', '会话标识无效。');
    }
    const nextX = Number(x);
    const nextY = Number(y);
    if (
      !Number.isFinite(nextX) ||
      !Number.isFinite(nextY) ||
      Math.abs(nextX) > POSITION_LIMIT ||
      Math.abs(nextY) > POSITION_LIMIT
    ) {
      throw new HttpError(400, 'bad-position', '节点位置无效。');
    }
    await this.findRow(project, sessionId);
    const store = this.storeFor(project);
    const state = await store.setPosition(sessionId, Math.round(nextX), Math.round(nextY));
    return { ok: true, sessionId, position: state.positions[sessionId] };
  }

  /** Clear all manual Session positions in this project (reflow the canvas). */
  async resetPositions({ project }) {
    const store = this.storeFor(project);
    await store.clearPositions();
    return { ok: true, positions: {} };
  }

  async saveSettings({ project, settings }) {
    const store = this.storeFor(project);
    const state = await store.read();
    const previousPolicy = compactionPolicy(state.settings);
    const has = (key) => !!settings && Object.hasOwn(settings, key);
    const patch = {};
    // Only touch fields the caller actually sent: a partial update must not
    // reset the layout, and an explicit null must be able to clear a model.
    if (has('layout')) patch.layout = settings.layout === 'horizontal' ? 'horizontal' : 'vertical';
    if (has('raModel')) patch.raModel = validModel(settings.raModel);
    if (has('indexModel')) patch.indexModel = validModel(settings.indexModel);
    if (has('defaultSessionModel')) patch.defaultSessionModel = validModel(settings.defaultSessionModel);
    if (has('autoAsk') && AUTO_ASK_VALUES.has(settings.autoAsk)) patch.autoAsk = settings.autoAsk;
    if (has('showTurns') && typeof settings.showTurns === 'boolean') patch.showTurns = settings.showTurns;
    if (has('newSessionHandoff') && typeof settings.newSessionHandoff === 'boolean') {
      patch.newSessionHandoff = settings.newSessionHandoff;
    }
    if (has('pointDispatch') && typeof settings.pointDispatch === 'boolean') {
      patch.pointDispatch = settings.pointDispatch;
    }
    if (has('autoBlockDispatchOnCompaction') && typeof settings.autoBlockDispatchOnCompaction === 'boolean') {
      patch.autoBlockDispatchOnCompaction = settings.autoBlockDispatchOnCompaction;
    }
    if (has('compactionBlockCount')) {
      const count = parseCompactionBlockCount(settings.compactionBlockCount);
      if (count !== null) patch.compactionBlockCount = count;
    }
    if (has('compactionBlockPercent')) {
      const percent = parseCompactionBlockPercent(settings.compactionBlockPercent);
      if (percent !== null) patch.compactionBlockPercent = percent;
    }
    if (has('routerPrompt')) {
      patch.routerPrompt = typeof settings.routerPrompt === 'string'
        ? settings.routerPrompt.replace(/\u0000/g, '').trim().slice(0, this.config.routerPromptMax || 8000)
        : '';
    }
    if (has('raSystemPrompt')) {
      patch.raSystemPrompt = typeof settings.raSystemPrompt === 'string'
        ? settings.raSystemPrompt.replace(/\u0000/g, '').trim().slice(0, this.config.raSystemPromptMax || 8000)
        : '';
    }
    if (has('trackingDays')) {
      const days = Number(settings.trackingDays);
      if (Number.isFinite(days) && days >= 1 && days <= 365) patch.trackingDays = Math.round(days);
    }
    if (settings?.composer) {
      patch.composer = {
        ...state.settings.composer,
        ...(settings.composer.mode === 'plan' || settings.composer.mode === 'standard'
          ? { mode: settings.composer.mode }
          : {}),
        ...(typeof settings.composer.permissions === 'string' &&
        ['read-only', 'workspace-write', 'danger-full-access'].includes(settings.composer.permissions)
          ? { permissions: settings.composer.permissions }
          : {}),
        ...(typeof settings.composer.auto === 'boolean' ? { auto: settings.composer.auto } : {}),
      };
    }
    const saved = await store.setSettings(patch);
    const nextPolicy = compactionPolicy(saved.settings);
    const policyChanged =
      previousPolicy.enabled !== nextPolicy.enabled ||
      (nextPolicy.enabled &&
        (previousPolicy.count !== nextPolicy.count ||
          previousPolicy.percent !== nextPolicy.percent));
    if (policyChanged) {
      // A switch change or a changed effective threshold invalidates earlier
      // auto blocks; the next collect re-evaluates every session against the
      // current metrics and thresholds. Unrelated settings never clear them.
      await store.clearDispatchBlocks();
    }
    if (has('trackingDays') && saved.settings.trackingDays) {
      // Keep the legacy field in sync for older readers, and drop the project
      // list cache so the new window is visible on the next poll.
      await store.update((state) => {
        state.tracking.days = saved.settings.trackingDays;
      });
      this.raIdCache.delete(projectKey(project));
    }
    if (has('raModel') && state.raSessionId) {
      const agent = this.ctx.agents.get(state.raSessionId);
      if (agent) {
        if (saved.settings.raModel) {
          await this.applyRAModel(agent, saved);
        } else {
          // Clearing the override means "follow the deployment default". A
          // resumed Agent keeps its recorded route unless the catalog's
          // default is selected explicitly.
          const catalog = await this.modelCatalog();
          if (catalog?.default?.provider && catalog?.default?.model) {
            try {
              agent.model.select(selectionOf(catalog.default));
            } catch {
              // The catalog default is advisory; the next request reports an
              // unavailable route.
            }
          }
        }
      }
    }
    return { ok: true, settings: saved.settings };
  }

  async rename({ project, sessionId, title }) {
    await this.findRow(project, sessionId);
    const store = this.storeFor(project);
    const clean = String(title ?? '').trim().slice(0, 120);
    if (!clean) throw new HttpError(400, 'empty-title', '名称不能为空。');
    await store.setTitle(sessionId, clean, 'manual');
    try {
      await this.ctx.sessionController.rename({ sessionId, title: clean });
    } catch {
      // sidecar is authoritative for display
    }
    return { ok: true, title: clean };
  }

  /**
   * Start the onboarding queue once per project. The caller has already
   * decided that indexing is allowed (user confirmation, or a persisted
   * `running` state that is being resumed after a Host restart).
   */
  startIndexing(project, rows) {
    const indexKey = projectKey(project);
    if (this.indexing.has(indexKey) || rows.length === 0) return false;
    this.indexing.add(indexKey);
    const store = this.storeFor(project);
    this.pipelineFor(project)
      .indexRows(rows, { onboarding: true })
      .catch(async (error) => {
        // A failure outside one row's build (progress/state write, queue
        // failure) must not leave the overlay spinning forever.
        await store
          .onboarding({
            status: 'failed',
            current: null,
            completedAt: new Date().toISOString(),
            failed: [{ sessionId: null, message: String(error?.message ?? error) }],
          })
          .catch(() => {});
      })
      .finally(() => this.indexing.delete(indexKey));
    return true;
  }

  /**
   * User-confirmed first index.
   *
   * `collect()` deliberately never starts model calls on an untouched project.
   * The panel shows the confirmation card, and this operation is the place
   * that flips the onboarding state to `running`. `action: 'skip'` remembers
   * “later”; the project stays browsable and routable with titles/extractive
   * briefs.
   */
  async onboardingOp({ project, action }) {
    const store = this.storeFor(project);
    const state = await store.read();
    if (action === 'reset') {
      // Dev-only: let the acceptance suite put a project back into the
      // pre-confirmation state without re-seeding the whole profile.
      if (!this.config.dev) throw new HttpError(404, 'unknown-action', 'Unknown onboarding action.');
      await store.onboarding({
        status: 'awaiting',
        current: null,
        startedAt: null,
        completedAt: null,
        failed: [],
      });
      return this.state({ project });
    }
    if (action === 'skip') {
      const { rows } = await this.collect(project);
      await store.onboarding({
        status: 'skipped',
        total: rows.length,
        done: state.onboarding.done ?? 0,
        current: null,
        completedAt: null,
      });
      return this.state({ project });
    }
    const { rows } = await this.collect(project);
    if (rows.length === 0) {
      await store.onboarding({
        status: 'complete',
        total: 0,
        done: 0,
        current: null,
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        failed: [],
      });
      return { ok: true, total: 0 };
    }
    await store.onboarding({
      status: 'running',
      total: rows.length,
      done: state.onboarding.done ?? 0,
      startedAt:
        action === 'retry' || !state.onboarding.startedAt
          ? new Date().toISOString()
          : state.onboarding.startedAt,
      completedAt: null,
      current: null,
      failed: [],
    });
    this.startIndexing(project, rows);
    return { ok: true, total: rows.length };
  }

  async debug() {
    const out = { query: null, controller: null, workspaces: null };
    try {
      const registry = this.ctx.get?.('workspaceRegistry');
      out.workspaces = registry?.list?.().map((workspace) => ({
        workspaceId: String(workspace.id),
        path: workspaceDirectory(registry, workspace) ?? null,
        defaultEnvironmentId: workspace.defaultEnvironmentId ?? null,
        sessionIds: [...workspace.sessionIds],
      })) ?? null;
    } catch (error) {
      out.workspaces = { error: String(error?.stack ?? error) };
    }
    try {
      const records = await this.ctx.sessionQuery.listSessions();
      out.query = {
        count: records.length,
        items: records.map((record) => ({
          id: record.header.id,
          cwd: record.header.cwd,
          live: record.live,
          persisted: record.persisted,
          formatStatus: record.formatStatus,
        })),
      };
    } catch (error) {
      out.query = { error: String(error?.stack ?? error) };
    }
    try {
      const items = await this.reader.summaries();
      out.controller = {
        count: items.length,
        items: items.map((item) => ({ id: item.sessionId, cwd: item.cwd, updatedAt: item.updatedAt })),
      };
    } catch (error) {
      out.controller = { error: String(error?.stack ?? error) };
    }
    return out;
  }

  async debugAgent(sessionId) {
    const agent = this.ctx.agents.get(sessionId);
    if (!agent) return { ok: false, error: 'agent-not-live' };
    const tools = this.ctx.get('tools');
    let names = [];
    let toolError = null;
    try {
      // `tools.schemas()` was removed in DSH 0.3.0-rc.3; `getAll(agent)` lists
      // the definitions the selected root offers that Agent.
      names = (tools.getAll(agent) ?? []).map((definition) => definition.name);
    } catch (error) {
      // getAll() takes the Agent (a ScopeKey), not a Context; there is no
      // unscoped fallback that would answer for this Agent's preset root.
      toolError = String(error?.message ?? error);
    }
    let systemPrompt = null;
    try {
      const assembler = this.ctx.get?.('systemPrompt');
      if (typeof assembler?.assemble === 'function') {
        // Mirror the agent loop's assembly context: the Agent scope is needed
        // for its prompt variables and sections (e.g. `{{model}}`).
        const modelSelection = agent.model?.current?.();
        const assembly = await assembler.assemble({
          agent,
          session: agent.session,
          scope: agent,
          ...(modelSelection ? { modelSelection } : {}),
        });
        systemPrompt =
          (assembly?.sections ?? []).find((section) => section.name === 'router-agent:policy')?.text ??
          null;
      }
    } catch (error) {
      systemPrompt = `error: ${String(error?.message ?? error)}`;
    }
    return {
      ok: true,
      preset: agent.session.header.agentPreset,
      status: agent.status,
      tools: names,
      toolError,
      systemPrompt,
    };
  }
}

function validModel(value) {
  if (!value || typeof value !== 'object') return null;
  if (typeof value.provider !== 'string' || typeof value.model !== 'string') return null;
  return {
    provider: value.provider,
    model: value.model,
    ...(typeof value.reasoningEffort === 'string' && value.reasoningEffort
      ? { reasoningEffort: value.reasoningEffort }
      : {}),
  };
}

/** The Agent model-selection payload: route plus optional explicit effort. */
function selectionOf(selection) {
  return {
    provider: selection.provider,
    model: selection.model,
    ...(typeof selection.reasoningEffort === 'string' && selection.reasoningEffort
      ? { reasoningEffort: selection.reasoningEffort }
      : {}),
  };
}

/** Flatten the text blocks of one DSH message. */
function messageText(message) {
  const content = message?.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n');
}

const ENVELOPE_PREFIX = '__DSH_RA_ENVELOPE_V1__:';
const ENVELOPE_MODES = new Set(['plan', 'standard']);
const ENVELOPE_PERMISSIONS = new Set(['read-only', 'workspace-write', 'danger-full-access']);

/**
 * Encode one legacy Host-owned task envelope as a single final-looking line.
 *
 * New prompts no longer emit this marker; task context is stored out of band.
 * This encoder remains for compatibility tests of old signed envelopes.
 *
 * JSON.stringify escapes newlines, so untrusted task text placed elsewhere in
 * the message cannot create or split this line. Parsing scans from the bottom,
 * which guarantees the Host-appended line wins over lookalike text pasted in
 * the user task.
 *
 * @param {{ task?: string, composer?: object | null, attachments?: unknown[] }} input
 * @returns {string}
 */
export function formatTaskEnvelope({ task, composer, attachments, secret } = {}) {
  const payload = {
    task: String(task ?? ''),
    composer: {
      mode: composer?.mode === 'plan' ? 'plan' : 'standard',
      permissions: ENVELOPE_PERMISSIONS.has(composer?.permissions)
        ? composer.permissions
        : 'workspace-write',
      auto: composer?.auto === true,
    },
    attachmentIds: Array.isArray(attachments)
      ? attachments
          .map((entry) => (typeof entry === 'string' ? entry : entry?.id))
          .filter((id) => typeof id === 'string' && id)
          .slice(0, 32)
      : [],
  };
  const payloadJson = JSON.stringify(payload);
  if (typeof secret === 'string' && secret.length > 0) {
    const encoded = Buffer.from(payloadJson, 'utf8').toString('base64url');
    const signature = createHmac('sha256', secret).update(payloadJson).digest('hex');
    return `${ENVELOPE_PREFIX}${encoded}.${signature}`;
  }
  return `${ENVELOPE_PREFIX}${payloadJson}`;
}

/**
 * Parse and optionally authenticate the last legacy Host-owned task envelope
 * in one RA user message. Only used to read prompts queued by older versions;
 * new prompts are matched through the Host sidecar. Callers pass the project's
 * HMAC secret and `requireSignature`, so pasted text or a manual RA chat
 * message cannot forge auto-execution or permission settings.
 *
 * @param {string} text Full user message text.
 * @param {{ secret?: string | null, requireSignature?: boolean }} [options]
 * @returns {{ task: string, composer: object | null, attachmentIds: string[] } | null}
 */
export function parseTaskEnvelope(text, options = {}) {
  const secret = typeof options.secret === 'string' && options.secret.length > 0 ? options.secret : null;
  const requireSignature = options.requireSignature === true || secret !== null;
  const lines = String(text ?? '').split('\n');
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (!line.startsWith(ENVELOPE_PREFIX)) continue;
    const body = line.slice(ENVELOPE_PREFIX.length);
    let payloadJson = body;
    let signature = null;
    const dot = body.lastIndexOf('.');
    if (dot > 0 && /^[0-9a-f]{64}$/i.test(body.slice(dot + 1))) {
      try {
        payloadJson = Buffer.from(body.slice(0, dot), 'base64url').toString('utf8');
        signature = body.slice(dot + 1).toLowerCase();
      } catch {
        continue;
      }
    } else if (requireSignature) {
      continue;
    }
    if (secret !== null) {
      if (signature === null) continue;
      const expected = createHmac('sha256', secret).update(payloadJson).digest();
      const actual = Buffer.from(signature, 'hex');
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) continue;
    }
    try {
      const data = JSON.parse(payloadJson);
      if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
      const task = typeof data.task === 'string' ? data.task.trim() : '';
      if (!task) continue;
      const rawComposer = data.composer && typeof data.composer === 'object' ? data.composer : null;
      const composer = rawComposer
        ? {
            mode: ENVELOPE_MODES.has(rawComposer.mode) ? rawComposer.mode : 'standard',
            permissions: ENVELOPE_PERMISSIONS.has(rawComposer.permissions)
              ? rawComposer.permissions
              : 'workspace-write',
            auto: rawComposer.auto === true,
          }
        : null;
      const attachmentIds = Array.isArray(data.attachmentIds)
        ? data.attachmentIds.filter((id) => typeof id === 'string' && id).slice(0, 32)
        : [];
      return { task, composer, attachmentIds };
    } catch {
      // Torn payload: continue looking for an earlier valid envelope.
    }
  }
  return null;
}

/** One envelope line carrying attachment ids through RA follow-up turns. */
function attachmentLine(attachments) {
  if (!Array.isArray(attachments) || attachments.length === 0) return null;
  return `附件：${JSON.stringify(attachments.map(({ id, name, size }) => ({ id, name, size })))}`;
}

/** Keep local display names leaf-only and safe across Host platforms. */
function cleanAttachmentName(value) {
  let name = String(value ?? '').split(/[\\/]/).pop() ?? '';
  name = name
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_')
    .replace(/[. ]+$/u, '')
    .trim();
  if (!name || name === '.' || name === '..') name = 'file';
  return name.slice(0, 180);
}

/** Local calendar date used by the `{{date}}` prompt variable. */
function localDateLabel(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Folder leaf of a project path; the `{{projectName}}` prompt variable. */
function projectNameOf(project) {
  const normalized = String(project ?? '').trim().replace(/[\\/]+$/, '');
  const leaf = normalized.split(/[\\/]/).pop();
  return leaf || normalized || '当前项目';
}

/**
 * Project-local Router instructions appended to every RA prompt. A blank
 * `routerPrompt` uses the built-in default; `{{variable}}` placeholders are
 * filled from the live task, project and settings.
 */
function customPromptLines(settings, context = {}) {
  const template = routerPromptTemplate(settings);
  const prompt = fillRouterPrompt(template, {
    project: context.project ?? '',
    projectName: projectNameOf(context.project),
    task: context.task ?? '',
    trackingDays: settings?.trackingDays ?? 7,
    date: localDateLabel(),
  }).trim();
  if (!prompt) return [];
  return [
    '项目自定义 Router 指令（与通用路由偏好冲突时以这里为准；仍必须遵守工具协议并调用 ra_propose）：',
    prompt,
  ];
}

/** The one-line dispatch-settings envelope appended to an RA prompt. */
function composerLine(composer) {
  return `派发设置：模式=${composer.mode === 'plan' ? '计划模式' : '标准'}；工作区权限=${composer.permissions}；自动执行=${composer.auto ? '开启' : '关闭'}。`;
}
