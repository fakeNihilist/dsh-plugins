/**
 * Host orchestration for the Git panel plugin.
 *
 * One owner-only Fetch route serves three operations:
 *  - status: branch/upstream/change counts for the panel's branch strip;
 *  - generate: use the Session's current model (outside its transcript) to
 *    produce one commit message or a multi-batch commit plan in the requested
 *    language, without staging anything;
 *  - execute: validate a reviewed plan against the current repository, then
 *    stage/commit its batches in order and, for upload mode, push the branch.
 *
 * Preview/planning never appends Session events. Mutating work is serialized
 * per repository and bounded by one whole-operation deadline.
 */

import { GitActionsError, isAbortError, sanitizeDetail, toErrorEnvelope } from './errors.js';
import {
  collectRepositoryContext,
  currentBranch,
  pushCurrentBranch,
  readChangeFingerprints,
  readRepositoryStatus,
  readStatus,
  resolveRepository,
  stageFilesAndCommit,
} from './git.js';
import {
  buildBatchPlanPrompt,
  buildBatchSystemPrompt,
  buildCommitPrompt,
  buildCommitSystemPrompt,
  COMMIT_LANGUAGES,
  consumeCompletion,
  MAX_BATCHES,
  MAX_BATCH_FILES,
  normalizeCommitMessage,
  parseBatchPlan,
} from './prompt.js';

/** Exact owner-only Fetch route claimed by this plugin. */
export const API_PATH = '/api/git-actions';

/** Whole-operation deadlines (milliseconds), including every sub-step and lock wait. */
export const DEFAULT_TIMEOUTS = Object.freeze({
  status: 10_000,
  generate: 120_000,
  commit: 120_000,
  upload: 180_000,
});

/** Per-command ceilings inside an execution lease. */
export const STEP_TIMEOUTS = Object.freeze({
  commit: 60_000,
  push: 120_000,
});

/** Maximum commit message accepted from the editor. */
export const MAX_MESSAGE_LENGTH = 8_000;

/** Output-token cap for auxiliary commit-generation completions. */
export const MAX_GENERATED_TOKENS = 4_096;

const ACTIONS = new Set(['status', 'generate', 'execute']);
const MODES = new Set(['commit', 'upload']);
const GROUPINGS = new Set(['single', 'batch']);
const LANGUAGES = new Set(COMMIT_LANGUAGES);
const JSON_HEADERS = Object.freeze({
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
});

/**
 * Build one JSON response with no-store caching.
 * @param {unknown} body - JSON-serializable body.
 * @param {number} [status] - HTTP status.
 * @returns {Response} Fetch response.
 */
function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

/**
 * Validate a commit message before it is handed to Git.
 * @param {unknown} message - value from the request body.
 * @returns {string} normalized message.
 */
export function validateCommitMessage(message) {
  if (typeof message !== 'string') {
    throw new GitActionsError('invalid_message', 'message must be a string');
  }
  const normalized = message.replace(/\r\n?/gu, '\n').trim();
  if (normalized.length === 0 || normalized.length > MAX_MESSAGE_LENGTH || normalized.includes('\0')) {
    throw new GitActionsError('invalid_message', 'message must be non-empty and within the size limit');
  }
  return normalized;
}

/**
 * Validate the three panel parameters for generation/execution.
 * @param {object} raw - request payload fields.
 * @param {string} raw.mode - commit or upload.
 * @param {string} raw.grouping - single or batch.
 * @param {string} raw.language - zh or en.
 * @returns {{ mode: 'commit' | 'upload', grouping: 'single' | 'batch', language: 'zh' | 'en' }} validated parameters.
 */
export function validateGenerateParams(raw) {
  if (raw === null || typeof raw !== 'object') throw new GitActionsError('invalid_request', 'missing parameters');
  const { mode, grouping, language } = raw;
  if (!MODES.has(mode)) throw new GitActionsError('invalid_request', 'mode must be commit or upload');
  if (!GROUPINGS.has(grouping)) throw new GitActionsError('invalid_request', 'grouping must be single or batch');
  if (!LANGUAGES.has(language)) throw new GitActionsError('invalid_request', 'language must be zh or en');
  return { mode, grouping, language };
}

/**
 * Validate one execute request and normalize its batches.
 * @param {object} raw - request payload.
 * @returns {{ mode: 'commit' | 'upload', branch: string | null, batches: Array<{ id: string, files: string[], message: string }>, fingerprints: Record<string, string> }} normalized request.
 */
export function validateExecuteRequest(raw) {
  if (raw === null || typeof raw !== 'object') throw new GitActionsError('invalid_request', 'missing request');
  const { mode } = raw;
  if (!MODES.has(mode)) throw new GitActionsError('invalid_request', 'mode must be commit or upload');
  const branch = raw.branch;
  if (branch !== null && (typeof branch !== 'string' || branch.length === 0 || branch.length > 512)) {
    throw new GitActionsError('invalid_request', 'branch must be null or a non-empty string');
  }
  if (!Array.isArray(raw.batches) || raw.batches.length > MAX_BATCHES) {
    throw new GitActionsError('invalid_request', `batches must be an array of at most ${MAX_BATCHES} items`);
  }
  if (mode === 'commit' && raw.batches.length === 0) {
    throw new GitActionsError('invalid_request', 'commit requires at least one batch');
  }
  if (raw.fingerprints === null || typeof raw.fingerprints !== 'object' || Array.isArray(raw.fingerprints)) {
    throw new GitActionsError('invalid_request', 'fingerprints must be an object');
  }
  const seenIds = new Set();
  const seenFiles = new Set();
  const batches = [];
  for (const [index, item] of raw.batches.entries()) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new GitActionsError('invalid_request', `batch ${index + 1} must be an object`);
    }
    const id = item.id;
    if (typeof id !== 'string' || id.length === 0 || id.length > 100 || seenIds.has(id)) {
      throw new GitActionsError('invalid_request', `batch ${index + 1} has an invalid or duplicate id`);
    }
    seenIds.add(id);
    if (!Array.isArray(item.files) || item.files.length === 0) {
      throw new GitActionsError('invalid_request', `batch ${index + 1} must list files`);
    }
    const files = [];
    for (const file of item.files) {
      if (typeof file !== 'string' || file.length === 0 || file.length > 4_096 || file.includes('\0') || seenFiles.has(file)) {
        throw new GitActionsError('invalid_request', `batch ${index + 1} has an invalid or duplicate file path`);
      }
      seenFiles.add(file);
      files.push(file);
    }
    batches.push({ id, files, message: validateCommitMessage(item.message) });
  }
  const fingerprints = Object.create(null);
  for (const file of seenFiles) {
    const value = raw.fingerprints[file];
    if (typeof value !== 'string' || value.length === 0 || value.length > 1_024) {
      throw new GitActionsError('invalid_request', 'fingerprints must cover every batch file');
    }
    fingerprints[file] = value;
  }
  return { mode, branch, batches, fingerprints };
}

/**
 * Host-side operations and HTTP handler for one plugin activation.
 */
export class GitActionsHost {
  /**
   * @param {object} ctx - Host plugin context exposing agents, llm, and workingDirectory.
   * @param {{ timeouts?: Partial<typeof DEFAULT_TIMEOUTS> }} [options] - test/tuning overrides.
   */
  constructor(ctx, options = {}) {
    this.ctx = ctx;
    this.timeouts = { ...DEFAULT_TIMEOUTS, ...(options.timeouts ?? {}) };
    this.disposed = false;
    /** @type {Set<AbortController>} */
    this.active = new Set();
    /** @type {Map<string, Promise<void>>} */
    this.locks = new Map();
  }

  /** Abort every in-flight operation and refuse new work (plugin unload/HMR). */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const controller of this.active) controller.abort(new Error('git-actions plugin disposed'));
    this.active.clear();
  }

  /**
   * Create the Fetch route callback. The route registry has already enforced
   * owner authentication and buffered the request body.
   * @returns {(request: Request) => Promise<Response>} route handler.
   */
  createHandler() {
    return (request) => this.handleRequest(request);
  }

  /**
   * Dispatch one owner-only action request.
   * @param {Request} request - Fetch request.
   * @returns {Promise<Response>} JSON response.
   */
  async handleRequest(request) {
    try {
      if (request.method !== 'POST') {
        throw new GitActionsError('method_not_allowed', '', { status: 405 });
      }
      let payload;
      try {
        payload = JSON.parse(await request.text());
      } catch {
        throw new GitActionsError('invalid_request', 'request body must be valid JSON');
      }
      if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new GitActionsError('invalid_request', 'request body must be a JSON object');
      }
      const action = payload.action;
      if (typeof action !== 'string' || !ACTIONS.has(action)) {
        throw new GitActionsError('invalid_request', 'unknown action');
      }

      if (action === 'status') {
        return jsonResponse({ ok: true, status: await this.getStatus(payload.sessionId, request.signal) });
      }
      if (action === 'generate') {
        return jsonResponse({ ok: true, plan: await this.generatePlan(payload.sessionId, payload, request.signal) });
      }
      return jsonResponse({ ok: true, outcome: await this.executePlan(payload.sessionId, payload, request.signal) });
    } catch (error) {
      if (error instanceof GitActionsError) {
        const envelope = toErrorEnvelope(error);
        return jsonResponse(envelope.body, envelope.status);
      }
      if (isAbortError(error) || request.signal?.aborted === true) {
        return jsonResponse({ ok: false, error: { code: 'cancelled', message: '' } }, 499);
      }
      console.error('[git-actions] unexpected Host failure:', error);
      return jsonResponse({ ok: false, error: { code: 'internal', message: '' } }, 500);
    }
  }

  /**
   * Track one operation for plugin disposal and caller cancellation.
   * @template T
   * @param {AbortSignal | undefined} signal - caller signal.
   * @param {(signal: AbortSignal) => Promise<T>} operation - operation body.
   * @returns {Promise<T>} operation result.
   */
  async runTracked(signal, operation) {
    if (this.disposed) throw new GitActionsError('unavailable', '');
    const controller = new AbortController();
    const relay = () => controller.abort(signal?.reason);
    if (signal?.aborted === true) controller.abort(signal.reason);
    else signal?.addEventListener('abort', relay, { once: true });
    this.active.add(controller);
    try {
      return await operation(controller.signal);
    } catch (error) {
      if (controller.signal.aborted) {
        if (this.disposed) throw new GitActionsError('unavailable', '', { cause: error });
        if (error instanceof GitActionsError) throw error;
        throw new GitActionsError('cancelled', '', { cause: error });
      }
      throw error;
    } finally {
      signal?.removeEventListener('abort', relay);
      this.active.delete(controller);
    }
  }

  /**
   * Run one complete operation under a single total deadline. The operation
   * receives both the combined signal and a `timedOut()` probe so execution
   * can report partial progress with the right timeout code.
   * @template T
   * @param {AbortSignal} signal - caller/plugin signal.
   * @param {number} timeoutMs - total budget in milliseconds.
   * @param {string} timeoutCode - stable code reported on expiry.
   * @param {(deadlineSignal: AbortSignal, deadline: { timedOut: () => boolean }) => Promise<T>} operation - bounded work.
   * @returns {Promise<T>} operation result.
   */
  async withDeadline(signal, timeoutMs, timeoutCode, operation) {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), timeoutMs);
    const combined = AbortSignal.any([signal, timeout.signal]);
    try {
      return await operation(combined, { timedOut: () => timeout.signal.aborted });
    } catch (error) {
      if (timeout.signal.aborted) throw new GitActionsError(timeoutCode, '', { cause: error });
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Wait for the previous holder of a repository lock, or reject promptly if
   * this waiter is cancelled/timed out while queued.
   * @param {Promise<void>} previous - predecessor gate.
   * @param {AbortSignal} signal - waiting cancellation.
   * @returns {Promise<void>} resolves when the lock is handed over.
   */
  waitForLock(previous, signal) {
    if (signal?.aborted === true) return Promise.reject(new GitActionsError('cancelled', ''));
    return new Promise((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        reject(new GitActionsError('cancelled', ''));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      previous.then(() => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, () => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        resolve();
      });
    });
  }

  /**
   * Serialize mutating Git work per repository so two rapid executes cannot
   * interleave index locks or commits.
   * @template T
   * @param {string} repoPath - repository key.
   * @param {AbortSignal} signal - cancellation.
   * @param {() => Promise<T>} operation - critical section.
   * @returns {Promise<T>} operation result.
   */
  async withRepoLock(repoPath, signal, operation) {
    const previous = this.locks.get(repoPath) ?? Promise.resolve();
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => gate);
    this.locks.set(repoPath, tail);
    try {
      await this.waitForLock(previous, signal);
      if (signal?.aborted === true) throw new GitActionsError('cancelled', '');
      if (this.disposed) throw new GitActionsError('unavailable', '');
      return await operation();
    } finally {
      release();
      tail.then(() => {
        if (this.locks.get(repoPath) === tail) this.locks.delete(repoPath);
      });
    }
  }

  /**
   * Read branch/upstream/change facts for the panel's branch strip.
   * @param {unknown} sessionId - Session whose repository is inspected.
   * @param {AbortSignal} [signal] - cancellation.
   * @returns {Promise<object>} branch, fileCount, head, upstream, ahead.
   */
  async getStatus(sessionId, signal) {
    return this.runTracked(signal, (opSignal) => this.withDeadline(
      opSignal,
      this.timeouts.status,
      'status_timeout',
      async (deadlineSignal) => {
        const { repoPath } = await resolveRepository(this.ctx, sessionId, deadlineSignal);
        return readRepositoryStatus(repoPath, deadlineSignal);
      },
    ));
  }

  /**
   * Generate one commit message (single grouping) or a complete multi-batch
   * commit plan (batch grouping) using the Session's currently selected model.
   * Upload mode with a clean tree returns an empty plan that only needs push.
   * @param {unknown} sessionId - clicking Session id.
   * @param {object} rawParams - mode, grouping, language.
   * @param {AbortSignal} [signal] - cancellation.
   * @returns {Promise<object>} reviewable plan without mutating Git state.
   */
  async generatePlan(sessionId, rawParams, signal) {
    const params = validateGenerateParams(rawParams);
    return this.runTracked(signal, (opSignal) => this.withDeadline(
      opSignal,
      this.timeouts.generate,
      'llm_timeout',
      async (deadlineSignal) => {
        const { agent, repoPath } = await resolveRepository(this.ctx, sessionId, deadlineSignal);
        const entries = await readStatus(repoPath, deadlineSignal);
        const branch = await currentBranch(repoPath, deadlineSignal);
        if (entries.length === 0) {
          if (params.mode === 'commit') throw new GitActionsError('no_changes', '');
          return {
            mode: params.mode,
            grouping: params.grouping,
            language: params.language,
            branch,
            fileCount: 0,
            model: null,
            provider: null,
            noChanges: true,
            truncated: false,
            fingerprints: {},
            batches: [],
          };
        }
        if (params.grouping === 'batch' && entries.length > MAX_BATCH_FILES) {
          throw new GitActionsError('too_many_files', '');
        }
        // Bind the reviewable preview to the exact content and state of every
        // changed file at generation time; execute re-computes and compares it.
        const { fingerprints, stagedOnlyPaths } = await readChangeFingerprints(repoPath, entries, deadlineSignal);
        if (stagedOnlyPaths.length > 0) throw new GitActionsError('staged_only_changes', '');

        let selection;
        try {
          selection = agent.model?.current?.();
        } catch (error) {
          throw new GitActionsError('no_model', '', { cause: error });
        }
        if (
          selection === null
          || typeof selection !== 'object'
          || typeof selection.provider !== 'string'
          || selection.provider.length === 0
          || typeof selection.model !== 'string'
          || selection.model.length === 0
        ) {
          throw new GitActionsError('no_model', '');
        }

        const context = await collectRepositoryContext(repoPath, entries, deadlineSignal);
        const base = {
          mode: params.mode,
          grouping: params.grouping,
          language: params.language,
          branch: context.branch ?? null,
          fileCount: entries.length,
          model: selection.model,
          provider: selection.provider,
          noChanges: false,
          fingerprints,
        };

        if (params.grouping === 'single') {
          const prompt = buildCommitPrompt({ ...context, entries, language: params.language });
          const rawText = await this.completeCommitText({
            sessionId,
            selection,
            userText: prompt.text,
            systemPrompt: buildCommitSystemPrompt(params.language),
            signal: deadlineSignal,
          });
          const message = normalizeCommitMessage(rawText);
          if (message.length === 0) throw new GitActionsError('empty_generation', '');
          return {
            ...base,
            truncated: prompt.truncated === true,
            batches: [{
              id: 'b1',
              files: entries.map((entry) => entry.path),
              fileCount: entries.length,
              message,
            }],
          };
        }

        const prompt = buildBatchPlanPrompt({ ...context, entries, language: params.language });
        let parsed = null;
        let lastFailure = '';
        // One repair attempt handles a model that answers with malformed JSON
        // or leaves file ids unassigned; both attempts stay outside the Session.
        for (let attempt = 0; attempt < 2 && parsed === null; attempt++) {
          const rawText = await this.completeCommitText({
            sessionId,
            selection,
            userText: prompt.text,
            systemPrompt: buildBatchSystemPrompt(params.language),
            signal: deadlineSignal,
          });
          try {
            parsed = parseBatchPlan(rawText, entries, { maxBatches: MAX_BATCHES });
          } catch (error) {
            lastFailure = error instanceof Error ? error.message : String(error);
          }
        }
        if (parsed === null) {
          throw new GitActionsError('plan_invalid', sanitizeDetail(lastFailure, 160));
        }
        return { ...base, truncated: prompt.truncated === true, batches: parsed.batches };
      },
    ));
  }

  /**
   * Execute one prepared direct completion using the captured Session model.
   * @param {{ sessionId: string, selection: { provider: string, model: string, reasoningEffort?: string }, userText: string, systemPrompt: string, signal: AbortSignal }} request - call data.
   * @returns {Promise<string>} raw model text.
   */
  async completeCommitText({ sessionId, selection, userText, systemPrompt, signal }) {
    const llm = this.ctx.llm;
    if (llm === undefined || llm === null || typeof llm.prepareCall !== 'function') {
      throw new GitActionsError('no_model', '');
    }
    const controls = {
      provider: selection.provider,
      model: selection.model,
      maxTokens: MAX_GENERATED_TOKENS,
    };
    if (typeof selection.reasoningEffort === 'string' && selection.reasoningEffort.length > 0) {
      controls.reasoningEffort = selection.reasoningEffort;
    }

    const modelFailure = (error) => {
      if (signal.aborted) return new GitActionsError('cancelled', '', { cause: error });
      if (error instanceof GitActionsError) return error;
      return new GitActionsError('llm_failed', sanitizeDetail(error instanceof Error ? error.message : error), {
        cause: error,
      });
    };

    let call;
    try {
      call = await llm.prepareCall(controls, signal);
    } catch (error) {
      throw modelFailure(error);
    }

    let completion;
    try {
      completion = await consumeCompletion(call.stream({
        ...call.config,
        messages: [{ role: 'user', content: [{ type: 'text', text: userText }] }],
        system: systemPrompt,
        sessionId,
        purpose: 'git-commit-message',
        signal,
      }));
    } catch (error) {
      throw modelFailure(error);
    }

    if (signal.aborted) throw new GitActionsError('cancelled', '');

    const finish = completion.finish ?? (completion.rawText.length > 0 ? { kind: 'stop' } : null);
    if (finish === null) throw new GitActionsError('llm_failed', 'the model stream ended without a result');
    if (finish.kind === 'error') {
      throw new GitActionsError('llm_failed', sanitizeDetail(finish.failure?.message ?? 'model request failed'));
    }
    if (finish.kind === 'aborted') {
      throw new GitActionsError('cancelled', '');
    }
    if (finish.kind === 'tool-calls') {
      throw new GitActionsError('llm_failed', 'the model attempted an unexpected tool call');
    }
    return completion.rawText;
  }

  /**
   * Execute a reviewed plan: validate that the current branch and changed
   * paths still match, commit each remaining batch in order, then push for
   * upload mode. Commit/push failures come back as a successful response with
   * an `outcome.error` plus any commits already completed, so the panel can
   * show partial progress and retry safely. Contract/plan errors still throw.
   * @param {unknown} sessionId - clicking Session id.
   * @param {object} rawRequest - mode, branch, batches.
   * @param {AbortSignal} [signal] - cancellation.
   * @returns {Promise<{ mode: string, branch: string | null, commits: object[], push: object | null, error: object | null }>} execution outcome.
   */
  async executePlan(sessionId, rawRequest, signal) {
    const request = validateExecuteRequest(rawRequest);
    const { mode } = request;
    return this.runTracked(signal, async (opSignal) => {
      const outcome = { mode, branch: null, commits: [], push: null, error: null };
      const timeoutCode = mode === 'upload' ? 'upload_timeout' : 'commit_timeout';
      let stage = 'validate';
      let currentBatch = null;
      try {
        await this.withDeadline(
          opSignal,
          this.timeouts[mode],
          timeoutCode,
          async (deadlineSignal, deadline) => {
            const recordFailure = (error, fallbackCode) => {
              if (opSignal.aborted) throw error;
              let normalized;
              if (deadline.timedOut()) normalized = new GitActionsError(timeoutCode, '', { cause: error });
              else if (error instanceof GitActionsError) normalized = error;
              else {
                normalized = new GitActionsError(
                  fallbackCode,
                  sanitizeDetail(error instanceof Error ? error.message : error),
                  { cause: error },
                );
              }
              outcome.error = {
                stage,
                ...(currentBatch === null ? {} : { batchId: currentBatch }),
                code: normalized.code,
                message: normalized.message,
              };
            };

            const { repoPath } = await resolveRepository(this.ctx, sessionId, deadlineSignal);
            return this.withRepoLock(repoPath, deadlineSignal, async () => {
              const entries = await readStatus(repoPath, deadlineSignal);
              const branch = await currentBranch(repoPath, deadlineSignal);
              if (branch !== request.branch) throw new GitActionsError('plan_stale', '');
              const currentPaths = new Set(entries.map((entry) => entry.path));
              const plannedPaths = new Set();
              for (const batch of request.batches) {
                for (const file of batch.files) plannedPaths.add(file);
              }
              if (currentPaths.size !== plannedPaths.size) throw new GitActionsError('plan_stale', '');
              for (const path of currentPaths) {
                if (!plannedPaths.has(path)) throw new GitActionsError('plan_stale', '');
              }
              if (plannedPaths.size > 0) {
                const { fingerprints, stagedOnlyPaths } = await readChangeFingerprints(repoPath, entries, deadlineSignal);
                if (stagedOnlyPaths.some((path) => plannedPaths.has(path))) {
                  throw new GitActionsError('staged_only_changes', '');
                }
                for (const path of plannedPaths) {
                  if (fingerprints[path] !== request.fingerprints[path]) {
                    throw new GitActionsError('plan_stale', '');
                  }
                }
              }
              outcome.branch = branch;
              const untrackedFiles = entries.filter((entry) => entry.untracked).map((entry) => entry.path);

              stage = 'commit';
              for (const batch of request.batches) {
                currentBatch = batch.id;
                let committed;
                try {
                  committed = await stageFilesAndCommit(repoPath, batch.files, batch.message, {
                    timeoutMs: STEP_TIMEOUTS.commit,
                    signal: deadlineSignal,
                    untrackedFiles,
                  });
                } catch (error) {
                  recordFailure(error, 'commit_failed');
                  return;
                }
                outcome.commits.push({
                  id: batch.id,
                  hash: committed.hash,
                  branch: committed.branch,
                  files: batch.files.length,
                  message: batch.message,
                });
              }
              currentBatch = null;

              if (mode === 'upload') {
                stage = 'push';
                try {
                  outcome.push = await pushCurrentBranch(repoPath, {
                    timeoutMs: STEP_TIMEOUTS.push,
                    signal: deadlineSignal,
                  });
                } catch (error) {
                  recordFailure(error, 'push_failed');
                }
              }
            });
          },
        );
      } catch (error) {
        if (error instanceof GitActionsError && error.code === timeoutCode) {
          outcome.error = {
            stage,
            ...(currentBatch === null ? {} : { batchId: currentBatch }),
            code: timeoutCode,
            message: '',
          };
          return outcome;
        }
        throw error;
      }
      return outcome;
    });
  }
}
