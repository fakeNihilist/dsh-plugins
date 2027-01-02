import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * Serialize work per filesystem key. The plugin writes several sidecar files
 * for one project; a per-project chain keeps read-modify-write sequences from
 * interleaving without inventing a global lock.
 */
const chains = new Map();

export function withLock(key, work) {
  const previous = chains.get(key) ?? Promise.resolve();
  const next = previous.then(work, work);
  const settled = next.then(
    () => undefined,
    () => undefined,
  );
  chains.set(key, settled);
  settled.then(() => {
    if (chains.get(key) === settled) chains.delete(key);
  });
  return next;
}

const LOCK_DIR = '.lock';
const STALE_MS = 10_000;
const WAIT_MS = 12_000;
const HEARTBEAT_MS = 3_000;
const RETRY_MS = 25;
const LOCAL_HOST = hostname();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function positive(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

async function readOwner(ownerPath) {
  try {
    const parsed = JSON.parse(await readFile(ownerPath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Whether a PID is still running on this machine.
 *
 * `EPERM` means the process exists but belongs to another user, so it counts
 * as alive. Only `ESRCH` (or an invalid PID) proves the process is gone.
 */
export function isProcessAlive(pid) {
  const id = Number(pid);
  if (!Number.isInteger(id) || id <= 0) return false;
  try {
    process.kill(id, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

/**
 * Whether an owner record claims a live process on this host.
 *
 * Records from another host, or from an older plugin version that did not
 * write a hostname, cannot be probed and are treated as unverifiable rather
 * than alive. The caller keeps the original timeout reclaim for those.
 */
export function ownerProcessIsAlive(owner, { hostname: localHost = LOCAL_HOST, pidAlive = isProcessAlive } = {}) {
  if (!owner || typeof owner !== 'object') return false;
  if (typeof owner.hostname !== 'string' || owner.hostname !== localHost) return false;
  return pidAlive(owner.pid);
}

/**
 * Whether an owner record may be reclaimed.
 *
 * A fresh lease is never stale. An expired lease from this host whose PID is
 * still alive belongs to a paused or slow holder and is left alone. Expired
 * leases from another host (or with a missing/unverifiable PID) keep the
 * original timeout reclaim because liveness cannot be checked.
 */
export function ownerRecordIsStale(
  owner,
  { now = Date.now(), staleMs = STALE_MS, hostname: localHost = LOCAL_HOST, pidAlive = isProcessAlive } = {},
) {
  if (!owner || typeof owner !== 'object') return true;
  const at = Number(owner.at);
  if (Number.isFinite(at) && now - at <= staleMs) return false;
  return !ownerProcessIsAlive(owner, { hostname: localHost, pidAlive });
}

/** Replace owner.json atomically so waiters never observe a half-written record. */
async function writeOwner(ownerPath, token, localHost = LOCAL_HOST) {
  const temporary = `${ownerPath}.${token}.tmp`;
  await writeFile(
    temporary,
    `${JSON.stringify({ token, pid: process.pid, hostname: localHost, at: Date.now() })}\n`,
    'utf8',
  );
  await rename(temporary, ownerPath);
}

/**
 * Refresh owner.json only while it still carries our token.
 *
 * Returns false when another owner took over, so the heartbeat stops instead
 * of overwriting the new record.
 *
 * Fencing limit: this read-check-write is not atomic with reclamation. A
 * heartbeat that passed the check just before another host reclaimed the lock
 * may still rename its record over the new owner's, and a holder that lost the
 * lock is not prevented from writing sidecar files until it notices.
 */
export async function refreshOwnerIfOwned(ownerPath, token, { hostname: localHost = LOCAL_HOST } = {}) {
  const owner = await readOwner(ownerPath);
  if (owner?.token !== token) return false;
  await writeOwner(ownerPath, token, localHost);
  return true;
}

/** Whether the lock directory represented by owner is stale. */
async function lockIsStale(lockDir, owner, { staleMs, now, hostname: localHost, pidAlive }) {
  const info = await stat(lockDir).catch(() => null);
  if (owner && Number.isFinite(Number(owner.at))) {
    return ownerRecordIsStale(owner, { now: now(), staleMs, hostname: localHost, pidAlive });
  }
  // An owner record without a usable timestamp still blocks a waiter while its
  // same-host process is alive; otherwise fall back to the directory age.
  if (ownerProcessIsAlive(owner, { hostname: localHost, pidAlive })) return false;
  return !info || now() - info.mtimeMs > staleMs;
}

/**
 * Keep the lease fresh while the critical section runs. The heartbeat stops as
 * soon as owner.json no longer belongs to us.
 */
function startHeartbeat(ownerPath, token, { heartbeatMs, hostname: localHost }) {
  let stopped = false;
  let inFlight = null;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
  };
  const tick = () => {
    if (stopped || inFlight) return inFlight ?? Promise.resolve();
    inFlight = (async () => {
      const owned = await refreshOwnerIfOwned(ownerPath, token, { hostname: localHost });
      if (!owned) stop();
    })()
      .catch(() => {})
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
  const timer = setInterval(() => {
    tick().catch(() => {});
  }, heartbeatMs);
  timer.unref?.();
  return {
    async settle() {
      stop();
      await inFlight;
    },
  };
}

/**
 * Best-effort cross-process lock for one project sidecar.
 *
 * More than one DSH Host can serve the same project (Desktop plus `dsh web`).
 * `withLock` only serializes within one process, so every sidecar
 * read-modify-write also takes an exclusive directory lock. An owner refreshes
 * its owner record while working. A crashed owner becomes reclaimable after
 * STALE_MS; a waiter never steals a lock merely because it waited too long.
 *
 * @param {string} root Project sidecar root.
 * @param {() => Promise<unknown>} work Critical section.
 * @param {object} [options] Timing/host overrides used by tests.
 * @returns {Promise<unknown>} the critical section's result.
 */
export async function withFileLock(root, work, options = {}) {
  const staleMs = positive(options.staleMs, STALE_MS);
  const waitMs = positive(options.waitMs, WAIT_MS);
  const heartbeatMs = positive(options.heartbeatMs, HEARTBEAT_MS);
  const retryMs = positive(options.retryMs, RETRY_MS);
  const localHost = typeof options.hostname === 'string' && options.hostname ? options.hostname : LOCAL_HOST;
  const pidAlive = typeof options.pidAlive === 'function' ? options.pidAlive : isProcessAlive;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const lockDir = join(root, LOCK_DIR);
  const ownerPath = join(lockDir, 'owner.json');
  const reclaimDir = `${lockDir}.reclaim`;
  const token = randomUUID();
  const started = now();
  let acquired = false;
  while (!acquired) {
    try {
      await mkdir(lockDir);
      try {
        await writeOwner(ownerPath, token, localHost);
      } catch (error) {
        await rm(lockDir, { recursive: true, force: true }).catch(() => {});
        throw error;
      }
      acquired = true;
      break;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
    }

    const owner = await readOwner(ownerPath);
    const lockOptions = { staleMs, now, hostname: localHost, pidAlive };
    const stale = await lockIsStale(lockDir, owner, lockOptions);
    if (stale) {
      // Serialize stale reclamation so two waiters cannot delete a lock that
      // the other waiter just acquired.
      let reclaimer = false;
      try {
        await mkdir(reclaimDir);
        reclaimer = true;
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error;
        const info = await stat(reclaimDir).catch(() => null);
        if (!info || Date.now() - info.mtimeMs > STALE_MS) {
          await rm(reclaimDir, { recursive: true, force: true }).catch(() => {});
        }
      }
      if (reclaimer) {
        try {
          const current = await readOwner(ownerPath);
          if (await lockIsStale(lockDir, current, lockOptions)) {
            await rm(lockDir, { recursive: true, force: true }).catch(() => {});
          }
        } finally {
          await rm(reclaimDir, { recursive: true, force: true }).catch(() => {});
        }
      }
    }

    if (now() - started > waitMs) {
      throw new Error('Timed out waiting for the project sidecar lock');
    }
    await sleep(retryMs);
  }

  const heartbeat = startHeartbeat(ownerPath, token, { heartbeatMs, hostname: localHost });
  try {
    return await work();
  } finally {
    // Let an in-flight heartbeat finish before checking ownership so it cannot
    // write the owner record after release.
    await heartbeat.settle();
    const owner = await readOwner(ownerPath);
    if (owner?.token === token) {
      await rm(lockDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export async function ensureDir(path) {
  await mkdir(path, { recursive: true });
}

export function dirOf(file) {
  return dirname(file);
}
