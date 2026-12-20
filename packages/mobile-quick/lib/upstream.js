/**
 * Local DSH upstream authentication.
 *
 * The gateway never forwards the phone's cookies to DSH. It exchanges DSH's
 * process-local launch URL for the upstream browser cookie once, caches only
 * that cookie in memory, and injects it into its own loopback proxy requests.
 * The launch URL itself is never logged or returned.
 */

import { request as httpRequest } from "node:http";
import https from "node:https";

import { QuickHttpError } from "./errors.js";

const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost", "[::1]"]);
const COOKIE_PAIR = /^[\w!#$%&'*+\-.^_`|~]+=[^\s;]+$/u;

function normalizeOrigin(value) {
  const origin = new URL(value);
  if (origin.protocol !== "http:" && origin.protocol !== "https:") throw new Error("upstream must be HTTP(S)");
  return origin;
}

/**
 * Find DSH's launch-token URL for the loopback web server.
 *
 * Newer Hosts expose `connection.authenticatedUrl(origin)`. Other Hosts
 * publish token-bearing roots through `webserver/entry-url`; the token can be
 * rebuilt on the upstream loopback origin when the published root names a LAN
 * address instead.
 */
export function resolveUpstreamAuthenticatedUrl(ctx, upstreamOrigin) {
  const origin = normalizeOrigin(upstreamOrigin);
  const connection =
    typeof ctx.reflect?.get === "function" ? ctx.reflect.get("connection") : ctx.connection;
  if (typeof connection?.authenticatedUrl === "function") {
    try {
      const candidate = new URL(connection.authenticatedUrl(origin.origin));
      if (candidate.search !== "") return candidate.href;
    } catch {
      // Fall through to the public entry-url event.
    }
  }

  const entries = [];
  if (ctx.webServer !== undefined && typeof ctx.emit === "function") {
    try {
      ctx.emit.call(ctx, ctx.webServer, "webserver/entry-url", origin.origin, entries);
    } catch {
      return undefined;
    }
  }

  let remoteToken;
  let remoteTokenUrl;
  for (const entry of entries) {
    if (typeof entry?.url !== "string") continue;
    let candidate;
    try {
      candidate = new URL(entry.url);
    } catch {
      continue;
    }
    if (
      candidate.pathname !== "/" ||
      candidate.username !== "" ||
      candidate.password !== "" ||
      candidate.hash !== ""
    ) {
      continue;
    }
    const token = candidate.searchParams.get("token");
    if (token === null || token.length === 0) continue;
    if (candidate.origin === origin.origin) return candidate.href;
    if (remoteToken === undefined && LOOPBACK_HOSTNAMES.has(origin.hostname)) {
      remoteToken = token;
      remoteTokenUrl = candidate;
    }
  }
  if (remoteToken !== undefined) {
    const rebuilt = new URL(origin.origin);
    rebuilt.searchParams.set("token", remoteToken);
    return rebuilt.href;
  }
  return undefined;
}

function stripIpv6Brackets(hostname) {
  return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
}

function parseMaxAge(setCookie) {
  const match = /(?:^|;\s*)Max-Age=(\d+)(?:;|$)/iu.exec(setCookie);
  if (match !== null) return Number(match[1]);
  const expires = /(?:^|;\s*)Expires=([^;]+)(?:;|$)/iu.exec(setCookie);
  if (expires === null) return 3600;
  const at = Date.parse(expires[1]);
  if (!Number.isFinite(at)) return 3600;
  return Math.floor((at - Date.now()) / 1000);
}

/** In-memory upstream cookie cache with one shared refresh task. */
export class UpstreamAuth {
  /**
   * @param {object} options
   * @param {string|URL} options.upstreamOrigin - DSH loopback origin.
   * @param {() => string|Promise<string|undefined>} options.resolveAuthenticatedUrl
   * @param {Function} [options.requestImpl] - Node http.request seam.
   * @param {() => number} [options.now]
   * @param {number} [options.timeoutMs]
   */
  constructor(options) {
    this.upstreamOrigin = normalizeOrigin(options.upstreamOrigin);
    this.resolveAuthenticatedUrl = options.resolveAuthenticatedUrl;
    this.requestImpl =
      options.requestImpl ??
      (this.upstreamOrigin.protocol === "https:" ? https.request : httpRequest);
    this.now = options.now ?? Date.now;
    this.timeoutMs = options.timeoutMs ?? 10000;
    this.refreshMarginMs = options.refreshMarginMs ?? 60000;
    this.cookie = undefined;
    this.expiresAt = 0;
    this.pending = undefined;
  }

  async cookieHeader() {
    if (this.cookie !== undefined && this.expiresAt - this.refreshMarginMs > this.now()) {
      return this.cookie;
    }
    if (this.pending !== undefined) return this.pending;
    const task = this.exchange().finally(() => {
      if (this.pending === task) this.pending = undefined;
    });
    this.pending = task;
    return task;
  }

  async exchange() {
    let raw;
    try {
      raw = await this.resolveAuthenticatedUrl();
    } catch {
      throw new QuickHttpError(502, "upstream_unavailable");
    }
    if (typeof raw !== "string" || raw.length === 0) {
      throw new QuickHttpError(502, "upstream_auth_unavailable");
    }

    let target;
    try {
      target = new URL(raw);
    } catch {
      throw new QuickHttpError(502, "upstream_auth_unavailable");
    }
    if (
      target.origin !== this.upstreamOrigin.origin ||
      target.pathname !== "/" ||
      target.hash !== "" ||
      target.search === ""
    ) {
      throw new QuickHttpError(502, "upstream_auth_unavailable");
    }

    let response;
    try {
      response = await new Promise((resolve, reject) => {
        const request = this.requestImpl(
          {
            protocol: this.upstreamOrigin.protocol,
            hostname: stripIpv6Brackets(this.upstreamOrigin.hostname),
            port: Number(this.upstreamOrigin.port) || (this.upstreamOrigin.protocol === "https:" ? 443 : 80),
            method: "GET",
            path: `${target.pathname}${target.search}`,
            headers: {
              host: this.upstreamOrigin.host,
              accept: "text/html",
              "accept-encoding": "identity",
              "sec-fetch-mode": "same-origin",
            },
            agent: false,
            ...(this.upstreamOrigin.protocol === "https:" ? { rejectUnauthorized: false } : {}),
          },
          (incoming) => {
            incoming.once("end", () => resolve(incoming));
            incoming.once("error", reject);
            incoming.resume();
          },
        );
        request.once("error", reject);
        request.setTimeout(this.timeoutMs, () => {
          request.destroy(new Error("upstream auth timeout"));
        });
        request.end();
      });
    } catch {
      throw new QuickHttpError(502, "upstream_unavailable");
    }

    if (response.statusCode !== 303) throw new QuickHttpError(502, "upstream_unavailable");
    const setCookie = response.headers["set-cookie"]?.[0];
    const pair = typeof setCookie === "string" ? setCookie.split(";", 1)[0] : undefined;
    if (pair === undefined || pair.length > 4096 || !COOKIE_PAIR.test(pair)) {
      throw new QuickHttpError(502, "upstream_unavailable");
    }
    const maxAge = parseMaxAge(setCookie);
    if (!Number.isFinite(maxAge) || maxAge <= 0) throw new QuickHttpError(502, "upstream_unavailable");

    this.cookie = pair;
    this.expiresAt = this.now() + maxAge * 1000;
    return pair;
  }
}
