/**
 * One-time LAN pairing and in-memory browser sessions.
 *
 * The raw pairing token exists only in the URL fragment and in memory for its
 * short lifetime. Sessions store only SHA-256 digests of random cookie tokens.
 * Everything is lost when the plugin unloads or DSH restarts, so no durable
 * secret is written to disk.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { QuickHttpError } from "./errors.js";

export const SESSION_COOKIE = "__Host-dsh_quick_session";
export const PAIRING_TTL_MS = 120_000;
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const MAX_PAIRING_ATTEMPTS = 10;
export const PAIR_RATE_WINDOW_MS = 60_000;

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

function newToken() {
  return randomBytes(32).toString("base64url");
}

function digest(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function sameDigest(left, right) {
  if (left.length !== right.length) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

/** Parse a Cookie header into name -> values, rejecting malformed pairs. */
export function parseCookies(header) {
  const cookies = new Map();
  if (typeof header !== "string" || header.length === 0 || header.length > 16384) return cookies;
  for (const part of header.split(";")) {
    const equals = part.indexOf("=");
    if (equals <= 0) continue;
    const name = part.slice(0, equals).trim();
    const value = part.slice(equals + 1).trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/u.test(name) || !/^[A-Za-z0-9_-]{1,512}$/u.test(value)) continue;
    const values = cookies.get(name);
    if (values === undefined) cookies.set(name, [value]);
    else if (!values.includes(value)) values.push(value);
  }
  return cookies;
}

/** Read exactly one session cookie; duplicate names are rejected. */
export function sessionFromCookieHeader(header) {
  const values = parseCookies(header).get(SESSION_COOKIE);
  if (values === undefined || values.length !== 1 || !TOKEN_PATTERN.test(values[0])) return undefined;
  return values[0];
}

/** Cookie for the phone's gateway session (HTTPS only, host-locked name). */
export function sessionCookie(token, maxAgeSeconds) {
  const maxAge = Math.max(0, Math.floor(maxAgeSeconds));
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${String(maxAge)}; HttpOnly; Secure; SameSite=Strict`;
}

/**
 * Build the small in-memory pairing/session state machine.
 *
 * @param {object} [options] - clock and lifetime overrides for tests.
 */
export function createAuth(options = {}) {
  const now = options.now ?? Date.now;
  const pairingTtlMs = options.pairingTtlMs ?? PAIRING_TTL_MS;
  const sessionTtlMs = options.sessionTtlMs ?? SESSION_TTL_MS;
  const maxSessions = options.maxSessions ?? 32;
  const maxPairingAttempts = options.maxPairingAttempts ?? MAX_PAIRING_ATTEMPTS;
  const pairRateWindowMs = options.pairRateWindowMs ?? PAIR_RATE_WINDOW_MS;

  let pairing = null;
  const sessions = new Map();
  const failures = new Map();
  const sessionEndListeners = new Set();

  function notifySessionEnd(keys) {
    if (keys.length === 0) return;
    for (const listener of [...sessionEndListeners]) {
      for (const key of keys) {
        try {
          listener(key);
        } catch {
          // A connection cleanup listener must not break pairing state.
        }
      }
    }
  }

  function prune() {
    const current = now();
    if (pairing !== null && pairing.expiresAt <= current) pairing = null;
    const expired = [];
    for (const [key, session] of sessions) {
      if (session.expiresAt <= current) {
        sessions.delete(key);
        expired.push(key);
      }
    }
    notifySessionEnd(expired);
    for (const [key, failure] of failures) {
      if (failure.expiresAt <= current) failures.delete(key);
    }
  }

  function createPairing() {
    prune();
    const token = newToken();
    const expiresAt = now() + pairingTtlMs;
    pairing = { digest: digest(token), expiresAt };
    return { token, expiresAt };
  }

  function clearPairing() {
    pairing = null;
  }

  function failureRecord(ip) {
    const current = now();
    const existing = failures.get(ip);
    if (existing !== undefined && existing.expiresAt > current) return existing;
    const fresh = { count: 0, expiresAt: current + pairRateWindowMs };
    failures.set(ip, fresh);
    return fresh;
  }

  function checkFailure(ip) {
    const existing = failures.get(ip);
    if (existing === undefined || existing.expiresAt <= now()) return;
    if (existing.count >= maxPairingAttempts) throw new QuickHttpError(429, "rate_limited");
  }

  function recordFailure(ip) {
    const failure = failureRecord(ip);
    failure.count += 1;
  }

  function pair(token, context = {}) {
    prune();
    const ip = String(context.ip ?? "unknown");
    checkFailure(ip);

    const validShape = typeof token === "string" && TOKEN_PATTERN.test(token);
    const valid =
      validShape &&
      pairing !== null &&
      pairing.expiresAt > now() &&
      sameDigest(digest(token), pairing.digest);
    if (!valid) {
      recordFailure(ip);
      throw new QuickHttpError(401, "pairing_invalid");
    }

    pairing = null;
    const evicted = [];
    while (sessions.size >= maxSessions) {
      const oldest = sessions.keys().next().value;
      if (oldest === undefined) break;
      sessions.delete(oldest);
      evicted.push(oldest);
    }
    const sessionToken = newToken();
    const createdAt = now();
    const expiresAt = createdAt + sessionTtlMs;
    sessions.set(digest(sessionToken), { createdAt, expiresAt });
    notifySessionEnd(evicted);
    return { sessionToken, expiresAt, evicted };
  }

  function authenticate(token) {
    prune();
    if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return undefined;
    const key = digest(token);
    const session = sessions.get(key);
    if (session === undefined) return undefined;
    if (session.expiresAt <= now()) {
      sessions.delete(key);
      return undefined;
    }
    return { key, createdAt: session.createdAt, expiresAt: session.expiresAt };
  }

  function revokeAll() {
    pairing = null;
    const keys = [...sessions.keys()];
    sessions.clear();
    failures.clear();
    notifySessionEnd(keys);
  }

  function onSessionEnd(listener) {
    if (typeof listener !== "function") return () => {};
    sessionEndListeners.add(listener);
    return () => sessionEndListeners.delete(listener);
  }

  return {
    createPairing,
    clearPairing,
    pair,
    authenticate,
    revokeAll,
    onSessionEnd,
    prune,
    get pairingActive() {
      prune();
      return pairing !== null;
    },
    get sessionCount() {
      prune();
      return sessions.size;
    },
  };
}
