/**
 * Local Git runner and repository operations used by the Host half.
 *
 * Git is always started with an explicit argument vector (never a shell),
 * bounded by a timeout and an output cap, with terminal prompts disabled.
 * Preview reads are read-only and request optional locks stay off so opening
 * the commit dialog does not refresh the index. Only the explicit commit and
 * push operations mutate repository state.
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdtemp, readFile, readlink, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { GitActionsError, sanitizeDetail } from './errors.js';

/** Environment shared by every Git run. */
const GIT_ENV = Object.freeze({
  GIT_TERMINAL_PROMPT: '0',
  GCM_INTERACTIVE: 'never',
  LC_ALL: 'C',
  LANG: 'C',
});

/** Default cap for captured stdout (characters). */
const DEFAULT_MAX_OUTPUT_CHARS = 4 * 1024 * 1024;

/** Caps applied when collecting context for one commit-message request. */
export const CONTEXT_LIMITS = Object.freeze({
  maxOutputChars: 1_200_000,
  maxUntrackedFiles: 8,
  maxUntrackedBytesPerFile: 256 * 1024,
  maxUntrackedCharsPerFile: 4_000,
  maxUntrackedTotalChars: 8_000,
});

/** Failure raised by the low-level Git process runner. */
export class GitRunError extends Error {
  /**
   * @param {'missing' | 'spawn' | 'timeout' | 'aborted' | 'exit'} kind - failure category.
   * @param {string} message - diagnostic text.
   * @param {{ cause?: unknown, exitCode?: number | null, stdout?: string, stderr?: string, truncated?: boolean }} [options] - captured output.
   */
  constructor(kind, message, options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'GitRunError';
    this.kind = kind;
    this.exitCode = options.exitCode ?? null;
    this.stdout = options.stdout ?? '';
    this.stderr = options.stderr ?? '';
    this.truncated = options.truncated === true;
  }
}

/**
 * Extract a short user-facing detail from a failed Git run.
 * @param {unknown} error - runner failure.
 * @returns {string} sanitized detail, possibly empty.
 */
export function gitFailureDetail(error) {
  const parts = [];
  if (typeof error?.stderr === 'string' && error.stderr.trim() !== '') parts.push(error.stderr);
  if (typeof error?.stdout === 'string' && error.stdout.trim() !== '') parts.push(error.stdout);
  if (parts.length === 0) parts.push(error?.message ?? '');
  const cleaned = parts
    .join('\n')
    .replace(/^\s*(?:fatal|error):\s*/gimu, '')
    .trim();
  return sanitizeDetail(cleaned, 320);
}

/**
 * Run one Git command with an argument vector, bounded capture, timeout, and
 * cooperative cancellation. Never invokes a shell.
 * @param {string[]} args - exact Git arguments.
 * @param {object} [options] - execution options.
 * @param {string} [options.cwd] - working directory.
 * @param {string} [options.input] - stdin text (for example a commit message).
 * @param {number} [options.timeoutMs] - deadline in milliseconds.
 * @param {AbortSignal} [options.signal] - caller/plugin cancellation.
 * @param {boolean} [options.readOnly] - disable optional index locks.
 * @param {number} [options.maxOutputChars] - captured stdout cap.
 * @param {NodeJS.ProcessEnv} [options.env] - extra environment variables.
 * @returns {Promise<{ stdout: string, stderr: string, truncated: boolean }>} captured output.
 */
export function runGit(args, options = {}) {
  const {
    cwd,
    input,
    timeoutMs = 30_000,
    signal,
    readOnly = false,
    maxOutputChars = DEFAULT_MAX_OUTPUT_CHARS,
    env = {},
  } = options;

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new GitRunError('aborted', 'Git operation aborted'));
      return;
    }

    let child;
    try {
      child = spawn('git', args, {
        cwd,
        env: {
          ...process.env,
          ...GIT_ENV,
          ...(readOnly ? { GIT_OPTIONAL_LOCKS: '0' } : {}),
          ...env,
        },
        windowsHide: true,
        // A separate session lets a timeout kill the whole Git process group on
        // POSIX, including hooks/ssh/credential helpers that inherit pipes.
        detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      reject(new GitRunError(
        error?.code === 'ENOENT' ? 'missing' : 'spawn',
        error instanceof Error ? error.message : String(error),
        { cause: error },
      ));
      return;
    }

    let settled = false;
    let timedOut = false;
    let aborted = false;
    let stdout = '';
    let stderr = '';
    let truncated = false;

    const killTree = () => {
      if (!child?.pid) return;
      if (process.platform === 'win32') {
        try {
          const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
            windowsHide: true,
            stdio: 'ignore',
          });
          killer.on('error', () => {
            try { child.kill(); } catch { /* already gone */ }
          });
          killer.unref?.();
        } catch {
          try { child.kill(); } catch { /* already gone */ }
        }
      } else {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          try { child.kill('SIGKILL'); } catch { /* already gone */ }
        }
      }
      try { child.stdout?.destroy(); } catch { /* already closed */ }
      try { child.stderr?.destroy(); } catch { /* already closed */ }
      try { child.stdin?.destroy(); } catch { /* already closed */ }
    };
    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const settle = (callback, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback(value);
    };
    const onAbort = () => {
      aborted = true;
      killTree();
      settle(reject, new GitRunError('aborted', 'Git operation aborted'));
    };
    const timer = timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          killTree();
          // Settle without waiting for 'close': a surviving grandchild that
          // inherited a pipe must not extend the operation past its deadline.
          settle(reject, new GitRunError('timeout', `Git timed out after ${timeoutMs} ms`, {
            stdout,
            stderr,
            truncated,
          }));
        }, timeoutMs)
      : undefined;
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      if (stdout.length >= maxOutputChars) {
        truncated = true;
        return;
      }
      const room = maxOutputChars - stdout.length;
      if (chunk.length > room) {
        stdout += chunk.slice(0, room);
        truncated = true;
      } else {
        stdout += chunk;
      }
    });
    child.stderr.on('data', (chunk) => {
      // Error diagnostics are already capped when they reach the Client; keep
      // the tail bounded in memory as well so a misbehaving process cannot grow it forever.
      if (stderr.length < 262_144) stderr += chunk.slice(0, 262_144 - stderr.length);
    });
    // A short-lived command (for example `git diff --quiet`) may close stdin
    // before Node finishes writing; EPIPE is expected and not an operation failure.
    child.stdin.on('error', () => {});

    child.on('error', (error) => {
      const kind = error?.code === 'ENOENT' ? 'missing' : 'spawn';
      settle(reject, new GitRunError(
        kind,
        kind === 'missing' ? 'Git executable was not found' : (error instanceof Error ? error.message : String(error)),
        { cause: error },
      ));
    });
    child.on('close', (code, exitSignal) => {
      if (aborted) {
        settle(reject, new GitRunError('aborted', 'Git operation aborted'));
        return;
      }
      if (timedOut) {
        settle(reject, new GitRunError('timeout', `Git timed out after ${timeoutMs} ms`, {
          stdout,
          stderr,
          truncated,
        }));
        return;
      }
      if (code === 0) {
        settle(resolve, { stdout, stderr, truncated });
        return;
      }
      settle(reject, new GitRunError('exit', `Git exited with ${code ?? exitSignal ?? 'an unknown status'}`, {
        exitCode: code,
        stdout,
        stderr,
        truncated,
      }));
    });

    if (input !== undefined) child.stdin.end(input, 'utf8');
    else child.stdin.end();
  });
}

/**
 * Map a low-level Git runner failure to the stable Host error vocabulary.
 * @param {unknown} error - caught failure.
 * @param {{ timeoutCode?: string, exitCode?: string }} [map] - code overrides.
 * @returns {GitActionsError} translated failure.
 */
function translateRunFailure(error, map = {}) {
  if (error instanceof GitActionsError) return error;
  if (error instanceof GitRunError) {
    if (error.kind === 'missing') return new GitActionsError('git_missing', error.message, { cause: error });
    if (error.kind === 'aborted') return new GitActionsError('cancelled', '', { cause: error });
    if (error.kind === 'timeout') {
      return new GitActionsError(map.timeoutCode ?? 'git_unavailable', '', { cause: error });
    }
    if (error.kind === 'exit') {
      return new GitActionsError(map.exitCode ?? 'git_unavailable', gitFailureDetail(error), { cause: error });
    }
    return new GitActionsError('git_unavailable', sanitizeDetail(error.message), { cause: error });
  }
  return new GitActionsError('git_unavailable', sanitizeDetail(error instanceof Error ? error.message : error), {
    cause: error,
  });
}

/**
 * Wait for an asynchronous operation while observing a cancellation signal.
 * The underlying promise keeps its own rejection handler when the caller
 * cancels first, so an abandoned resume can never become an unhandled rejection.
 * @template T
 * @param {() => Promise<T> | T} start - operation to begin immediately.
 * @param {AbortSignal} [signal] - operation cancellation/deadline.
 * @returns {Promise<T>} operation result unless cancelled first.
 */
function waitAbortable(start, signal) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(new GitActionsError('cancelled', ''));
    };
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      callback(value);
    };
    if (signal?.aborted === true) {
      finish(reject, new GitActionsError('cancelled', ''));
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      Promise.resolve(start()).then(
        (value) => finish(resolve, value),
        (error) => finish(reject, error),
      );
    } catch (error) {
      finish(reject, error);
    }
  });
}

/**
 * Map a Session-controller resolution failure onto the plugin's stable codes.
 * @param {unknown} failure - RemoteError or thrown error from the resolver.
 * @returns {GitActionsError} localized-client failure.
 */
function sessionResolutionError(failure) {
  const code = typeof failure?.code === 'string' ? failure.code : '';
  const detail = sanitizeDetail(failure instanceof Error ? failure.message : failure?.message ?? failure?.detail ?? '', 160);
  if (code === 'session/not-found') return new GitActionsError('session_not_found', detail, { cause: failure });
  if (code === 'session/agent-busy' || code === 'session/writer-held') {
    return new GitActionsError('session_busy', detail, { cause: failure });
  }
  return new GitActionsError('internal', detail, { cause: failure });
}

/**
 * Resolve the live Agent for a Session, joining or starting the same lazy
 * resume the Host Session controller uses when a persisted conversation is
 * opened. `agents.get` alone only covers Sessions whose Agent is already live,
 * so restored Sessions would otherwise fail with `session_not_found` until
 * another operation happened to resume them.
 * @param {object} ctx - Host plugin context.
 * @param {unknown} sessionId - Session id supplied by the owner-only Client.
 * @param {AbortSignal} [signal] - operation cancellation/deadline.
 * @returns {Promise<object | undefined>} live Agent, or undefined without a Session controller.
 */
async function resolveSessionAgent(ctx, sessionId, signal) {
  const live = ctx.agents?.get?.(sessionId);
  if (live !== undefined && live !== null) return live;
  const controller = typeof ctx.get === 'function' ? ctx.get('sessionController') : undefined;
  if (controller === undefined || controller === null || typeof controller.resolveAgent !== 'function') {
    return undefined;
  }
  let result;
  try {
    result = await waitAbortable(() => controller.resolveAgent(sessionId), signal);
  } catch (error) {
    if (signal?.aborted === true) throw new GitActionsError('cancelled', '', { cause: error });
    throw sessionResolutionError(error);
  }
  if (result === null || typeof result !== 'object') return undefined;
  if (result.agent !== undefined && result.agent !== null) return result.agent;
  if (result.error !== undefined && result.error !== null) throw sessionResolutionError(result.error);
  return undefined;
}

/**
 * Resolve the live Agent and local Git top-level directory for one Session.
 * @param {object} ctx - Host plugin context.
 * @param {unknown} sessionId - Session id supplied by the owner-only Client.
 * @param {AbortSignal} [signal] - operation cancellation/deadline.
 * @returns {Promise<{ agent: object, sessionId: string, repoPath: string }>} resolved repository.
 */
export async function resolveRepository(ctx, sessionId, signal) {
  if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId.length > 512) {
    throw new GitActionsError('invalid_request', 'sessionId must be a non-empty string');
  }
  const agent = await resolveSessionAgent(ctx, sessionId, signal);
  if (agent === undefined || agent === null) {
    throw new GitActionsError('session_not_found', 'the Session is not live and could not be resolved');
  }
  const session = agent.session;
  if (ctx.workingDirectory?.host?.(session) !== undefined && ctx.workingDirectory.host(session) !== null) {
    throw new GitActionsError('remote_session_unsupported', 'only local Session directories are supported');
  }
  let cwd;
  try {
    cwd = ctx.workingDirectory?.get?.(session);
  } catch {
    cwd = undefined;
  }
  if (typeof cwd !== 'string' || cwd.length === 0) cwd = session?.header?.cwd;
  if (typeof cwd !== 'string' || cwd.length === 0) {
    throw new GitActionsError('not_git_repo', '');
  }
  try {
    const info = await stat(cwd);
    if (!info.isDirectory()) throw new Error('not a directory');
  } catch {
    throw new GitActionsError('not_git_repo', 'the Session directory does not exist');
  }

  let top;
  try {
    const result = await runGit(['rev-parse', '--show-toplevel'], {
      cwd,
      readOnly: true,
      timeoutMs: 10_000,
      signal,
    });
    top = result.stdout.trim();
  } catch (error) {
    if (error instanceof GitRunError && error.kind === 'exit') {
      if (/not a git repository/iu.test(`${error.stderr}\n${error.stdout}`)) {
        throw new GitActionsError('not_git_repo', '', { cause: error });
      }
      throw new GitActionsError('git_unavailable', gitFailureDetail(error), { cause: error });
    }
    throw translateRunFailure(error);
  }
  if (top.length === 0) throw new GitActionsError('not_git_repo', '');
  return { agent, sessionId, repoPath: path.resolve(top) };
}

/**
 * Parse porcelain v1 status into changed paths. Rename pairing is disabled so
 * every NUL-terminated record has exactly one path.
 * @param {string} repoPath - repository top-level directory.
 * @param {AbortSignal} [signal] - cancellation.
 * @returns {Promise<Array<{ index: string, worktree: string, path: string, untracked: boolean }>>} changed entries.
 */
export async function readStatus(repoPath, signal) {
  let result;
  try {
    result = await runGit(
      ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames'],
      {
        cwd: repoPath,
        readOnly: true,
        timeoutMs: 15_000,
        maxOutputChars: 2_000_000,
        signal,
      },
    );
  } catch (error) {
    throw translateRunFailure(error);
  }
  if (result.truncated) {
    throw new GitActionsError('repo_too_large', 'too many changed entries to read safely');
  }
  const entries = [];
  for (const record of result.stdout.split('\0')) {
    if (record.length < 4) continue;
    entries.push({
      index: record[0],
      worktree: record[1],
      path: record.slice(3),
      untracked: record[0] === '?' && record[1] === '?',
    });
  }
  return entries;
}

/**
 * Read the checked-out branch short name; returns null for detached HEAD.
 * @param {string} repoPath - repository top-level directory.
 * @param {AbortSignal} [signal] - cancellation.
 * @returns {Promise<string | null>} branch name or null.
 */
export async function currentBranch(repoPath, signal) {
  try {
    const result = await runGit(['symbolic-ref', '--short', '-q', 'HEAD'], {
      cwd: repoPath,
      readOnly: true,
      timeoutMs: 10_000,
      signal,
    });
    const branch = result.stdout.trim();
    return branch.length > 0 ? branch : null;
  } catch (error) {
    if (error instanceof GitRunError && error.kind === 'exit') return null;
    throw translateRunFailure(error);
  }
}

/**
 * Read the lightweight branch/status facts shown in the Git panel.
 * @param {string} repoPath - repository top-level directory.
 * @param {AbortSignal} [signal] - cancellation.
 * @returns {Promise<{ branch: string | null, fileCount: number, head: string | null, upstream: string | null, ahead: number | null }>} status facts.
 */
export async function readRepositoryStatus(repoPath, signal) {
  const branch = await currentBranch(repoPath, signal);
  const entries = await readStatus(repoPath, signal);

  let head = null;
  try {
    const result = await runGit(['rev-parse', '--short', 'HEAD'], {
      cwd: repoPath,
      readOnly: true,
      timeoutMs: 10_000,
      signal,
    });
    head = result.stdout.trim() || null;
  } catch (error) {
    if (!(error instanceof GitRunError && error.kind === 'exit')) throw translateRunFailure(error);
  }

  let upstream = null;
  try {
    const result = await runGit(
      ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'],
      { cwd: repoPath, readOnly: true, timeoutMs: 10_000, signal },
    );
    upstream = result.stdout.trim() || null;
  } catch (error) {
    if (!(error instanceof GitRunError && error.kind === 'exit')) throw translateRunFailure(error);
  }

  let ahead = null;
  if (upstream !== null) {
    try {
      const result = await runGit(['rev-list', '--count', `${upstream}..HEAD`], {
        cwd: repoPath,
        readOnly: true,
        timeoutMs: 15_000,
        signal,
      });
      ahead = Number.parseInt(result.stdout.trim(), 10) || 0;
    } catch (error) {
      if (!(error instanceof GitRunError && error.kind === 'exit')) throw translateRunFailure(error);
    }
  }
  return { branch, fileCount: entries.length, head, upstream, ahead };
}

/** Hash one untracked path (content, symlink target, or a safe fallback) without loading it into memory. */
async function hashUntrackedPath(repoPath, relativePath, signal) {
  if (signal?.aborted) throw new GitActionsError('cancelled', '');
  const full = path.resolve(repoPath, relativePath);
  const relative = path.relative(repoPath, full);
  if (relative.length === 0 || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return 'invalid-path';
  let info;
  try {
    info = await lstat(full);
  } catch {
    return 'absent';
  }
  if (info.isSymbolicLink()) {
    try {
      return `symlink:${createHash('sha256').update(await readlink(full)).digest('hex')}`;
    } catch {
      return 'unreadable-symlink';
    }
  }
  if (!info.isFile()) return `other:${info.isDirectory() ? 'dir' : 'special'}`;
  const executable = (info.mode & 0o111) !== 0 ? 'x' : '-';
  const hash = createHash('sha256');
  try {
    const stream = createReadStream(full, signal === undefined ? {} : { signal });
    for await (const chunk of stream) hash.update(chunk);
    return `file:${executable}:${hash.digest('hex')}`;
  } catch (error) {
    if (signal?.aborted) throw new GitActionsError('cancelled', '', { cause: error });
    return 'unreadable-file';
  }
}

/**
 * Content-sensitive fingerprints for every currently changed path. Tracked
 * paths use Git's raw worktree-vs-HEAD record (full new blob id, modes, status);
 * untracked files use a SHA-256 stream of their content. Preview plans carry
 * these per path so execution can reject edits made after generation, while a
 * partial retry can still validate only its remaining paths.
 * @param {string} repoPath - repository top-level directory.
 * @param {readonly { path: string, index?: string, worktree?: string, untracked?: boolean }[]} entries - current status entries.
 * @param {AbortSignal} [signal] - cancellation.
 * @returns {Promise<{ fingerprints: Record<string, string>, stagedOnlyPaths: string[] }>} fingerprints plus paths whose only changes live in the index while the worktree matches HEAD.
 */
export async function readChangeFingerprints(repoPath, entries, signal) {
  const fingerprints = Object.create(null);
  const stagedOnlyPaths = [];
  if (!Array.isArray(entries) || entries.length === 0) return { fingerprints, stagedOnlyPaths };
  let rawText;
  try {
    const headExists = await hasHead(repoPath, signal);
    const base = headExists ? 'HEAD' : '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
    const raw = await runGit(
      ['diff', '--raw', '-z', '--full-index', '--no-renames', '--no-ext-diff', base, '--'],
      {
        cwd: repoPath,
        readOnly: true,
        timeoutMs: 30_000,
        maxOutputChars: 2_000_000,
        signal,
      },
    );
    if (raw.truncated) throw new GitActionsError('repo_too_large', 'too many changed entries to fingerprint safely');
    rawText = raw.stdout;
  } catch (error) {
    if (error instanceof GitActionsError) throw error;
    throw translateRunFailure(error);
  }
  const rawByPath = new Map();
  const records = rawText.split('\0');
  for (let index = 0; index + 1 < records.length; index += 2) {
    const header = records[index];
    const recordPath = records[index + 1];
    if (header.startsWith(':')) rawByPath.set(recordPath, header);
  }
  const computed = await Promise.all(entries.map(async (entry) => {
    const pathState = await hashUntrackedPath(repoPath, entry.path, signal);
    if (entry.untracked === true) {
      return [entry.path, `untracked:${pathState}`];
    }
    const rawHeader = rawByPath.get(entry.path);
    // Raw diff headers do not include a worktree blob id (the new object name
    // is zeroed), so combine the header with the streamed path state above.
    if (rawHeader !== undefined) return [entry.path, `git:${rawHeader}:${pathState}`];
    stagedOnlyPaths.push(entry.path);
    return [entry.path, `staged:${entry.index ?? ' '}${entry.worktree ?? ' '}:${pathState}`];
  }));
  for (const [entryPath, fingerprint] of computed) fingerprints[entryPath] = fingerprint;
  return { fingerprints, stagedOnlyPaths };
}

/**
 * Whether HEAD resolves to a commit (false for an unborn branch).
 * @param {string} repoPath - repository top-level directory.
 * @param {AbortSignal} [signal] - cancellation.
 * @returns {Promise<boolean>} true when HEAD exists.
 */
async function hasHead(repoPath, signal) {
  try {
    await runGit(['rev-parse', '--verify', '--quiet', 'HEAD'], {
      cwd: repoPath,
      readOnly: true,
      timeoutMs: 10_000,
      signal,
    });
    return true;
  } catch (error) {
    if (error instanceof GitRunError && error.kind === 'exit') return false;
    throw translateRunFailure(error);
  }
}

/**
 * Read recent commit subjects to let the generator follow repository style.
 * @param {string} repoPath - repository top-level directory.
 * @param {AbortSignal} [signal] - cancellation.
 * @returns {Promise<string[]>} up to eight recent subjects.
 */
async function readRecentCommits(repoPath, signal) {
  try {
    const result = await runGit(['log', '-n', '8', '--pretty=format:%s'], {
      cwd: repoPath,
      readOnly: true,
      timeoutMs: 10_000,
      signal,
    });
    return result.stdout
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  } catch (error) {
    if (error instanceof GitRunError && error.kind === 'exit') return [];
    throw translateRunFailure(error);
  }
}

/**
 * Read tracked differences relative to HEAD (or the index/worktree on an
 * unborn branch). Output capture is capped; truncation is reported rather
 * than failing generation.
 * @param {string} repoPath - repository top-level directory.
 * @param {boolean} headExists - whether to diff against HEAD.
 * @param {AbortSignal} [signal] - cancellation.
 * @returns {Promise<{ diff: string, diffStat: string, truncated: boolean }>} diff text and stat.
 */
async function readDiff(repoPath, headExists, signal) {
  const read = async (args) => {
    try {
      return await runGit(args, {
        cwd: repoPath,
        readOnly: true,
        timeoutMs: 20_000,
        maxOutputChars: CONTEXT_LIMITS.maxOutputChars,
        signal,
      });
    } catch (error) {
      throw translateRunFailure(error);
    }
  };
  const options = ['--no-color', '--no-ext-diff', '--no-textconv', '--unified=3'];
  if (headExists) {
    const [full, statResult] = await Promise.all([
      read(['diff', ...options, 'HEAD', '--']),
      read(['diff', ...options, '--stat', 'HEAD', '--']),
    ]);
    return {
      diff: full.stdout,
      diffStat: statResult.stdout.trimEnd(),
      truncated: full.truncated || statResult.truncated,
    };
  }
  const [cached, unstaged, cachedStat, unstagedStat] = await Promise.all([
    read(['diff', ...options, '--cached', '--']),
    read(['diff', ...options, '--']),
    read(['diff', ...options, '--stat', '--cached', '--']),
    read(['diff', ...options, '--stat', '--']),
  ]);
  const diff = [cached.stdout, unstaged.stdout].filter((part) => part.trim().length > 0).join('\n');
  const diffStat = [cachedStat.stdout, unstagedStat.stdout]
    .map((part) => part.trimEnd())
    .filter((part) => part.length > 0)
    .join('\n');
  return {
    diff,
    diffStat,
    truncated: cached.truncated || unstaged.truncated || cachedStat.truncated || unstagedStat.truncated,
  };
}

/**
 * Read short previews of regular untracked text files, never following
 * symlinks or leaving the repository root.
 * @param {string} repoPath - repository top-level directory.
 * @param {readonly { path: string, untracked: boolean }[]} entries - changed entries.
 * @param {AbortSignal} [signal] - cancellation.
 * @returns {Promise<Array<{ path: string, content: string, truncated: boolean }>>} bounded previews.
 */
export async function readUntrackedPreviews(repoPath, entries, signal) {
  const previews = [];
  let total = 0;
  for (const entry of entries) {
    if (signal?.aborted) throw new GitActionsError('cancelled', '');
    if (!entry.untracked) continue;
    if (previews.length >= CONTEXT_LIMITS.maxUntrackedFiles) break;
    if (total >= CONTEXT_LIMITS.maxUntrackedTotalChars) break;
    const full = path.resolve(repoPath, entry.path);
    const relative = path.relative(repoPath, full);
    if (relative === '' || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      continue;
    }
    let info;
    try {
      info = await lstat(full);
    } catch {
      continue;
    }
    if (!info.isFile() || info.size > CONTEXT_LIMITS.maxUntrackedBytesPerFile) continue;
    let data;
    try {
      data = await readFile(full);
    } catch {
      continue;
    }
    if (data.includes(0)) continue;
    let text = data.toString('utf8');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    text = text.replace(/\r\n?/gu, '\n');
    const allowance = Math.min(
      CONTEXT_LIMITS.maxUntrackedCharsPerFile,
      CONTEXT_LIMITS.maxUntrackedTotalChars - total,
    );
    if (allowance <= 0) break;
    const truncated = text.length > allowance;
    const content = truncated ? text.slice(0, allowance) : text;
    previews.push({ path: entry.path, content, truncated });
    total += content.length;
  }
  return previews;
}

/**
 * Collect repository facts for one commit-message generation request.
 * @param {string} repoPath - repository top-level directory.
 * @param {readonly { path: string, untracked: boolean }[]} entries - changed entries.
 * @param {AbortSignal} [signal] - cancellation.
 * @returns {Promise<object>} branch, recent subjects, diff, stat, and untracked previews.
 */
export async function collectRepositoryContext(repoPath, entries, signal) {
  const headExists = await hasHead(repoPath, signal);
  const [branch, recentCommits, changes, untrackedPreviews] = await Promise.all([
    currentBranch(repoPath, signal),
    readRecentCommits(repoPath, signal),
    readDiff(repoPath, headExists, signal),
    readUntrackedPreviews(repoPath, entries, signal),
  ]);
  return {
    branch,
    recentCommits,
    diff: changes.diff,
    diffStat: changes.diffStat,
    diffTruncated: changes.truncated,
    untrackedPreviews,
  };
}

/**
 * Stage all working-tree changes and commit them with the supplied message.
 * Callers serialize this operation per repository. A failed commit may leave
 * changes staged, which is Git's normal behavior.
 * @param {string} repoPath - repository top-level directory.
 * @param {string} message - validated commit message.
 * @param {{ timeoutMs?: number, signal?: AbortSignal }} [options] - execution options.
 * @returns {Promise<{ hash: string, branch: string | null }>} short hash and branch.
 */
export async function stageAllAndCommit(repoPath, message, options = {}) {
  const { timeoutMs = 60_000, signal } = options;
  const fail = (error) => translateRunFailure(error, {
    timeoutCode: 'commit_timeout',
    exitCode: 'commit_failed',
  });
  try {
    await runGit(['add', '-A'], { cwd: repoPath, timeoutMs: 30_000, signal });
  } catch (error) {
    throw fail(error);
  }

  // Exit 1 from diff --quiet means staged differences exist; exit 0 means none.
  let staged = false;
  try {
    await runGit(['diff', '--cached', '--quiet', '--no-ext-diff', '--no-textconv'], {
      cwd: repoPath,
      timeoutMs: 15_000,
      signal,
    });
  } catch (error) {
    if (error instanceof GitRunError && error.kind === 'exit' && error.exitCode === 1) staged = true;
    else throw fail(error);
  }
  if (!staged) throw new GitActionsError('no_changes', '');

  try {
    await runGit(['commit', '--cleanup=whitespace', '--file', '-'], {
      cwd: repoPath,
      input: message,
      timeoutMs,
      signal,
    });
  } catch (error) {
    throw fail(error);
  }

  let hash = '';
  try {
    const head = await runGit(['rev-parse', '--short', 'HEAD'], {
      cwd: repoPath,
      readOnly: true,
      timeoutMs: 10_000,
      signal,
    });
    hash = head.stdout.trim();
  } catch (error) {
    throw fail(error);
  }
  const branch = await currentBranch(repoPath, signal);
  return { hash, branch };
}

/**
 * Undo only the intent-to-add entries this batch created for formerly
 * untracked files; worktree files and any pre-existing staged entries stay.
 */
async function cleanupIntentToAdd(repoPath, files) {
  if (files.length === 0) return;
  try {
    await runGit(['update-index', '--force-remove', '-z', '--stdin'], {
      cwd: repoPath,
      input: files.join('\0'),
      timeoutMs: 10_000,
    });
  } catch {
    // Best effort: a leftover intent-to-add entry still leaves the content
    // untracked, and the next retry's add -N is idempotent.
  }
}

/**
 * Commit exactly the listed working-tree paths. `git commit --only` builds a
 * temporary index from those paths, so content staged earlier for other files
 * is neither committed nor unstaged. Formerly untracked files first receive an
 * intent-to-add entry (needed for `--only` to know them); a failed commit
 * removes those entries again. Paths and messages go through temporary files
 * so long lists, spaces, Unicode, and pathspec metacharacters remain safe.
 * @param {string} repoPath - repository top-level directory.
 * @param {readonly string[]} files - literal paths belonging to one batch.
 * @param {string} message - validated commit message.
 * @param {{ timeoutMs?: number, signal?: AbortSignal, untrackedFiles?: readonly string[] }} [options] - execution options.
 * @returns {Promise<{ hash: string, branch: string | null }>} short hash and branch.
 */
export async function stageFilesAndCommit(repoPath, files, message, options = {}) {
  const { timeoutMs = 60_000, signal, untrackedFiles = [] } = options;
  const fail = (error) => translateRunFailure(error, {
    timeoutCode: 'commit_timeout',
    exitCode: 'commit_failed',
  });
  const wanted = new Set(files);
  const intentFiles = [...new Set(untrackedFiles)].filter((file) => wanted.has(file));
  let tempDir = null;
  let intentAdded = false;
  let commitDone = false;
  try {
    if (intentFiles.length > 0) {
      try {
        await runGit(
          ['add', '-N', '--pathspec-from-file=-', '--pathspec-file-nul'],
          {
            cwd: repoPath,
            input: intentFiles.join('\0'),
            timeoutMs: 30_000,
            signal,
            env: { GIT_LITERAL_PATHSPECS: '1' },
          },
        );
        intentAdded = true;
      } catch (error) {
        throw fail(error);
      }
    }

    tempDir = await mkdtemp(path.join(tmpdir(), 'dsh-git-actions-'));
    const pathspecFile = path.join(tempDir, 'pathspec.nul');
    const messageFile = path.join(tempDir, 'message.txt');
    await writeFile(pathspecFile, files.join('\0'), 'utf8');
    await writeFile(messageFile, message, 'utf8');

    try {
      await runGit(
        [
          'commit',
          '--only',
          '--cleanup=whitespace',
          '--file',
          messageFile,
          `--pathspec-from-file=${pathspecFile}`,
          '--pathspec-file-nul',
        ],
        {
          cwd: repoPath,
          timeoutMs,
          signal,
          env: { GIT_LITERAL_PATHSPECS: '1' },
        },
      );
      commitDone = true;
    } catch (error) {
      if (!commitDone && intentAdded) {
        await cleanupIntentToAdd(repoPath, intentFiles);
        intentAdded = false;
      }
      throw fail(error);
    }

    let hash = '';
    try {
      const head = await runGit(['rev-parse', '--short', 'HEAD'], {
        cwd: repoPath,
        readOnly: true,
        timeoutMs: 10_000,
        signal,
      });
      hash = head.stdout.trim();
    } catch (error) {
      throw fail(error);
    }
    const branch = await currentBranch(repoPath, signal);
    return { hash, branch };
  } catch (error) {
    if (!commitDone && intentAdded) await cleanupIntentToAdd(repoPath, intentFiles);
    throw error;
  } finally {
    if (tempDir !== null) {
      try {
        await rm(tempDir, { recursive: true, force: true });
      } catch {
        // Temporary pathspec/message files contain no secrets beyond the
        // message the user is already committing; cleanup is best effort.
      }
    }
  }
}

/**
 * Push the current branch. An existing upstream is pushed with its configured
 * refspec; a branch without an upstream uses `origin` (or the only remote)
 * and records that remote as its upstream. No force options are ever used.
 * @param {string} repoPath - repository top-level directory.
 * @param {{ timeoutMs?: number, signal?: AbortSignal }} [options] - execution options.
 * @returns {Promise<{ pushed: boolean, commits: number, newUpstream: boolean, remote: string, branch: string, upstream: string }>} push outcome.
 */
export async function pushCurrentBranch(repoPath, options = {}) {
  const { timeoutMs = 120_000, signal } = options;
  const fail = (error) => translateRunFailure(error, {
    timeoutCode: 'push_timeout',
    exitCode: 'push_failed',
  });

  let branch;
  try {
    branch = await currentBranch(repoPath, signal);
  } catch (error) {
    throw fail(error);
  }
  if (branch === null) throw new GitActionsError('detached_head', '');

  let remotes;
  try {
    const result = await runGit(['remote'], { cwd: repoPath, readOnly: true, timeoutMs: 10_000, signal });
    remotes = result.stdout.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line.length > 0);
  } catch (error) {
    throw fail(error);
  }
  if (remotes.length === 0) throw new GitActionsError('no_remote', '');

  let upstream = null;
  try {
    const result = await runGit(
      ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'],
      { cwd: repoPath, readOnly: true, timeoutMs: 10_000, signal },
    );
    const value = result.stdout.trim();
    if (value.length > 0) upstream = value;
  } catch (error) {
    if (!(error instanceof GitRunError && error.kind === 'exit')) throw fail(error);
  }

  /**
   * Whether porcelain output reports that every pushed ref was already up to
   * date. Git prints `=` (or an `[up to date]` summary) for such refs; any
   * successful update marker means the remote actually moved.
   */
  const pushWasUpToDate = (output) => {
    const refLines = String(output)
      .split(/\r?\n/u)
      .filter((line) => /^[ +*!=-]\t/u.test(line));
    if (refLines.length === 0) return false;
    return refLines.every((line) => line[0] === '=' || /\[up to date\]/iu.test(line));
  };

  if (upstream === null) {
    const remote = remotes.includes('origin') ? 'origin' : remotes.length === 1 ? remotes[0] : null;
    if (remote === null) throw new GitActionsError('no_upstream', '');
    let commits = 0;
    try {
      const result = await runGit(['rev-list', '--count', 'HEAD', '--not', '--remotes'], {
        cwd: repoPath,
        readOnly: true,
        timeoutMs: 15_000,
        signal,
      });
      commits = Number.parseInt(result.stdout.trim(), 10) || 0;
    } catch (error) {
      if (!(error instanceof GitRunError && error.kind === 'exit')) throw fail(error);
    }
    if (commits === 0) throw new GitActionsError('no_commits', '');
    let output = '';
    try {
      const result = await runGit(
        ['push', '--porcelain', '--no-follow-tags', '--set-upstream', '--', remote, `HEAD:refs/heads/${branch}`],
        { cwd: repoPath, timeoutMs, signal },
      );
      output = result.stdout;
    } catch (error) {
      throw fail(error);
    }
    const pushed = !pushWasUpToDate(output);
    return {
      pushed,
      commits: pushed ? commits : 0,
      newUpstream: true,
      remote,
      branch,
      upstream: `${remote}/${branch}`,
    };
  }

  // Push only this branch to its configured remote branch with an explicit
  // refspec. A bare `git push` would honor push.default (for example matching)
  // and could publish unrelated branches.
  let remote = upstream.split('/')[0] ?? 'origin';
  let mergeRef = `refs/heads/${upstream.slice(remote.length + 1) || branch}`;
  try {
    const configured = await runGit(['config', '--get', `branch.${branch}.remote`], {
      cwd: repoPath,
      readOnly: true,
      timeoutMs: 10_000,
      signal,
    });
    const value = configured.stdout.trim();
    if (value.length > 0) {
      if (value === '.') throw new GitActionsError('no_remote', '');
      remote = value;
    }
  } catch (error) {
    if (error instanceof GitActionsError) throw error;
    if (!(error instanceof GitRunError && error.kind === 'exit')) throw fail(error);
  }
  try {
    const configured = await runGit(['config', '--get', `branch.${branch}.merge`], {
      cwd: repoPath,
      readOnly: true,
      timeoutMs: 10_000,
      signal,
    });
    const value = configured.stdout.trim();
    if (value.length > 0) mergeRef = value;
  } catch (error) {
    if (!(error instanceof GitRunError && error.kind === 'exit')) throw fail(error);
  }

  let ahead = 0;
  try {
    const result = await runGit(['rev-list', '--count', `${upstream}..HEAD`], {
      cwd: repoPath,
      readOnly: true,
      timeoutMs: 15_000,
      signal,
    });
    ahead = Number.parseInt(result.stdout.trim(), 10) || 0;
  } catch (error) {
    if (!(error instanceof GitRunError && error.kind === 'exit')) throw fail(error);
  }

  let output = '';
  try {
    const result = await runGit(
      ['push', '--porcelain', '--no-follow-tags', '--', remote, `HEAD:${mergeRef}`],
      { cwd: repoPath, timeoutMs, signal },
    );
    output = result.stdout;
  } catch (error) {
    throw fail(error);
  }
  const pushed = !pushWasUpToDate(output);
  return {
    pushed,
    commits: pushed ? (ahead > 0 ? ahead : null) : 0,
    newUpstream: false,
    remote,
    branch,
    upstream,
  };
}
