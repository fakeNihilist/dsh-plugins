import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readOwner(ownerPath) {
  try {
    const parsed = JSON.parse(await readFile(ownerPath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/** Replace owner.json atomically so waiters never observe a half-written record. */
async function writeOwner(ownerPath, token) {
  const temporary = `${ownerPath}.${token}.tmp`;
  await writeFile(
    temporary,
    `${JSON.stringify({ token, pid: process.pid, at: Date.now() })}\n`,
    'utf8',
  );
  await rename(temporary, ownerPath);
}

/** Whether the lock directory represented by owner is stale. */
async function lockIsStale(lockDir, ownerPath, owner) {
  if (owner) return Date.now() - Number(owner.at) > STALE_MS;
  const info = await stat(lockDir).catch(() => null);
  return !info || Date.now() - info.mtimeMs > STALE_MS;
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
 * @returns {Promise<unknown>} the critical section's result.
 */
export async function withFileLock(root, work) {
  const lockDir = join(root, LOCK_DIR);
  const ownerPath = join(lockDir, 'owner.json');
  const reclaimDir = `${lockDir}.reclaim`;
  const token = randomUUID();
  const started = Date.now();
  let acquired = false;
  while (!acquired) {
    try {
      await mkdir(lockDir);
      try {
        await writeOwner(ownerPath, token);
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
    const stale = await lockIsStale(lockDir, ownerPath, owner);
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
          if (await lockIsStale(lockDir, ownerPath, current)) {
            await rm(lockDir, { recursive: true, force: true }).catch(() => {});
          }
        } finally {
          await rm(reclaimDir, { recursive: true, force: true }).catch(() => {});
        }
      }
    }

    if (Date.now() - started > WAIT_MS) {
      throw new Error('Timed out waiting for the project sidecar lock');
    }
    await sleep(RETRY_MS);
  }

  const heartbeat = setInterval(() => {
    writeOwner(ownerPath, token).catch(() => {});
  }, HEARTBEAT_MS);
  heartbeat.unref?.();
  try {
    return await work();
  } finally {
    clearInterval(heartbeat);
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
