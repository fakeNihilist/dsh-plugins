/**
 * Independent LAN HTTP gateway for DSH.
 *
 * The listener binds one selected private IPv4 address, authenticates the
 * phone with a gateway-owned session cookie, and reverse-proxies HTTP and
 * WebSocket traffic to DSH's loopback web server. Only the loopback request
 * carries the upstream cookie obtained from DSH's launch-token exchange.
 */

import http, { STATUS_CODES } from "node:http";
import https from "node:https";

import { sessionCookie, sessionFromCookieHeader } from "./auth.js";
import { QuickHttpError } from "./errors.js";
import { isAllowedPeer, normalizePeerAddress } from "./lan.js";
import { PAIR_PAGE_CSP, PAIR_PAGE_HTML, PAIR_PAGE_JS } from "./pair-page.js";

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

const BLOCKED_RESPONSE_HEADERS = new Set([
  "alt-svc",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "set-cookie",
  "strict-transport-security",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

const MAX_PAIR_BODY_BYTES = 4096;

function stripIpv6Brackets(hostname) {
  return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
}

function upstreamPort(origin) {
  return Number(origin.port) || (origin.protocol === "https:" ? 443 : 80);
}

function upstreamTransport(origin) {
  return origin.protocol === "https:" ? https : http;
}

function upstreamRequestOptions(origin, extra) {
  return {
    protocol: origin.protocol,
    hostname: stripIpv6Brackets(origin.hostname),
    port: upstreamPort(origin),
    agent: false,
    ...(origin.protocol === "https:" ? { rejectUnauthorized: false } : {}),
    ...extra,
  };
}

function responseBaseHeaders() {
  return {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  };
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = Buffer.from(`${JSON.stringify(payload)}\n`, "utf8");
  res.writeHead(status, {
    ...responseBaseHeaders(),
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(body.length),
    ...extraHeaders,
  });
  res.end(body);
}

function rawJson(socket, status, payload) {
  const body = Buffer.from(`${JSON.stringify(payload)}\n`, "utf8");
  const reason = STATUS_CODES[status] ?? "Error";
  return [
    `HTTP/1.1 ${String(status)} ${reason}`,
    "Connection: close",
    "Cache-Control: no-store",
    "Content-Type: application/json; charset=utf-8",
    "Referrer-Policy: no-referrer",
    "X-Content-Type-Options: nosniff",
    `Content-Length: ${String(body.length)}`,
    "",
    body.toString("utf8"),
  ].join("\r\n");
}

function rejectRaw(socket, status, code) {
  if (socket.destroyed) return;
  socket.end(rawJson(socket, status, { error: code }));
}

function statusLine(response) {
  return `HTTP/1.1 ${String(response.statusCode ?? 502)} ${
    response.statusMessage || STATUS_CODES[response.statusCode ?? 502] || "Error"
  }`;
}

/** Build an HTTP/1.1 response head from an upstream 101 or ordinary response. */
function rawResponseHead(response, headers) {
  const lines = [statusLine(response)];
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) lines.push(`${name}: ${item}`);
    } else {
      lines.push(`${name}: ${value}`);
    }
  }
  return `${lines.join("\r\n")}\r\n\r\n`;
}

function rawUpgradeHead(response) {
  const lines = [statusLine(response)];
  const raw = response.rawHeaders ?? [];
  for (let index = 0; index < raw.length; index += 2) {
    const name = raw[index];
    const value = raw[index + 1];
    if (name === undefined || value === undefined) continue;
    const lower = name.toLowerCase();
    if (
      lower === "set-cookie" ||
      lower === "strict-transport-security" ||
      lower === "alt-svc"
    ) {
      continue;
    }
    lines.push(`${name}: ${value}`);
  }
  return `${lines.join("\r\n")}\r\n\r\n`;
}

/**
 * Keep only end-to-end request headers, rewiring authority, origin, and cookie
 * for DSH's loopback listener. Phone cookies never cross this boundary.
 */
export function sanitizeRequestHeaders(req, upstreamOrigin, upstreamCookie) {
  const source = req.headers ?? {};
  const target = upstreamOrigin instanceof URL ? upstreamOrigin : new URL(upstreamOrigin);
  const headers = {};
  for (const [rawName, value] of Object.entries(source)) {
    if (value === undefined) continue;
    const name = rawName.toLowerCase();
    if (
      HOP_BY_HOP.has(name) ||
      name === "host" ||
      name === "origin" ||
      name === "referer" ||
      name === "cookie" ||
      name === "sec-fetch-site" ||
      name === "forwarded" ||
      name.startsWith("x-forwarded-") ||
      name.startsWith("x-dsh-quick")
    ) {
      continue;
    }
    headers[name] = value;
  }
  headers.host = target.host;
  if (source.origin !== undefined) headers.origin = target.origin;
  if (source["sec-fetch-site"] !== undefined) headers["sec-fetch-site"] = "same-origin";
  if (upstreamCookie !== undefined) headers.cookie = upstreamCookie;
  return headers;
}

/**
 * Sanitize upstream response headers while keeping DSH's own security policy.
 * Upstream cookies are never delivered to the phone, and redirects stay on the
 * LAN gateway instead of exposing the loopback origin.
 */
export function sanitizeResponseHeaders(headers, upstreamOrigin) {
  const target = upstreamOrigin instanceof URL ? upstreamOrigin : new URL(upstreamOrigin);
  const clean = {};
  for (const [rawName, value] of Object.entries(headers ?? {})) {
    if (value === undefined) continue;
    const name = rawName.toLowerCase();
    if (BLOCKED_RESPONSE_HEADERS.has(name)) continue;
    if (name === "location" && typeof value === "string") {
      try {
        const location = new URL(value, target);
        clean.location =
          location.origin === target.origin
            ? `${location.pathname}${location.search}${location.hash}`
            : value;
      } catch {
        // Drop an unparsable redirect target.
      }
      continue;
    }
    clean[name] = value;
  }
  return clean;
}

async function readJsonBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) throw new QuickHttpError(413, "payload_too_large");
    chunks.push(buffer);
  }
  if (size === 0) throw new QuickHttpError(400, "bad_request");
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("not object");
    }
    return parsed;
  } catch {
    throw new QuickHttpError(400, "bad_request");
  }
}

/** One HTTP listener bound to a selected LAN address. */
export class QuickGateway {
  /**
   * @param {object} options
   * @param {string} options.address - private IPv4 literal to bind.
   * @param {string} options.cidr - selected interface subnet.
   * @param {number} [options.port]
   * @param {string|URL} options.upstreamOrigin
   * @param {import("./upstream.js").UpstreamAuth} options.upstreamAuth
   * @param {ReturnType<import("./auth.js").createAuth>} options.auth
   */
  constructor(options) {
    this.address = options.address;
    this.cidr = options.cidr;
    this.requestedPort = options.port ?? 3443;
    this.upstreamOrigin =
      options.upstreamOrigin instanceof URL ? options.upstreamOrigin : new URL(options.upstreamOrigin);
    this.upstreamAuth = options.upstreamAuth;
    this.auth = options.auth;
    this.port = undefined;
    this.server = undefined;
    this.closing = false;
    this.sockets = new Set();
    this.tunnels = new Set();
    this.activeRequests = new Set();
    this.removeSessionListener = this.auth.onSessionEnd((key) => {
      for (const tunnel of [...this.tunnels]) {
        if (tunnel.sessionKey === key) tunnel.close();
      }
      for (const active of [...this.activeRequests]) {
        if (active.sessionKey === key) active.abort();
      }
    });
  }

  origin() {
    if (this.port === undefined) throw new Error("gateway is not listening");
    return `http://${this.address}:${String(this.port)}`;
  }

  expectedHost() {
    if (this.port === undefined) throw new Error("gateway is not listening");
    return `${this.address}:${String(this.port)}`;
  }

  /** Validate upstream credential exchange before exposing a pairing code. */
  async warmUpstream() {
    await this.upstreamAuth.cookieHeader();
  }

  async start() {
    if (this.server !== undefined) throw new Error("gateway is already started");
    const server = http.createServer(
      (req, res) => {
        this.handleRequest(req, res).catch((error) => {
          const mapped =
            error instanceof QuickHttpError ? error : new QuickHttpError(500, "internal_error");
          if (res.headersSent) {
            res.destroy();
          } else if (!res.destroyed) {
            sendJson(res, mapped.status, { error: mapped.code });
          }
        });
      },
    );
    this.server = server;
    server.maxHeadersCount = 64;
    server.headersTimeout = 15000;
    server.requestTimeout = 120000;
    server.keepAliveTimeout = 5000;
    server.on("connection", (socket) => {
      this.sockets.add(socket);
      socket.once("close", () => this.sockets.delete(socket));
    });
    server.on("clientError", (_error, socket) => {
      if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      else socket.destroy();
    });
    server.on("connect", (_request, socket) => socket.destroy());
    server.on("upgrade", (req, socket, head) => {
      this.handleUpgrade(req, socket, head).catch(() => {
        rejectRaw(socket, 500, "internal_error");
      });
    });

    await new Promise((resolve, reject) => {
      const onError = (error) => {
        server.off("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        server.off("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(this.requestedPort, this.address);
    });
    const address = server.address();
    if (address === null || typeof address === "string") {
      server.close();
      throw new Error("gateway did not obtain a TCP address");
    }
    this.port = address.port;
    server.on("error", () => {
      // Runtime listener errors are reflected through failed requests/upgrades.
    });
    return this;
  }

  async close() {
    this.closing = true;
    const server = this.server;
    this.server = undefined;
    const closed =
      server === undefined
        ? Promise.resolve()
        : new Promise((resolve) => {
            server.close(() => resolve());
          });
    this.auth.revokeAll();
    for (const tunnel of [...this.tunnels]) tunnel.close();
    for (const active of [...this.activeRequests]) active.abort();
    for (const socket of [...this.sockets]) socket.destroy();
    this.removeSessionListener?.();
    this.removeSessionListener = undefined;
    server?.closeAllConnections?.();
    await closed;
  }

  assertPeerAndHost(req) {
    const peer = normalizePeerAddress(req.socket.remoteAddress);
    if (!isAllowedPeer(peer, this.cidr)) throw new QuickHttpError(403, "source_not_allowed");
    const host = String(req.headers.host ?? "").toLowerCase();
    if (host !== this.expectedHost().toLowerCase()) throw new QuickHttpError(403, "forbidden");
  }

  assertBrowserOrigin(req, method) {
    const expected = this.origin();
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== expected) throw new QuickHttpError(403, "forbidden");
    if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && origin === undefined) {
      throw new QuickHttpError(403, "forbidden");
    }
    const site = req.headers["sec-fetch-site"];
    if (site !== undefined && site !== "same-origin" && site !== "none") {
      throw new QuickHttpError(403, "forbidden");
    }
  }

  async handleRequest(req, res) {
    if (this.closing || this.server === undefined) throw new QuickHttpError(503, "unavailable");
    this.assertPeerAndHost(req);
    const method = req.method ?? "GET";
    if (
      typeof req.url !== "string" ||
      !req.url.startsWith("/") ||
      req.url.startsWith("//")
    ) {
      throw new QuickHttpError(400, "bad_request");
    }
    const url = new URL(req.url, "http://gateway.invalid");
    const path = url.pathname;

    if (path === "/mobile-access/health" && (method === "GET" || method === "HEAD")) {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (path === "/mobile-access/pair" && (method === "GET" || method === "HEAD")) {
      this.sendStatic(req, res, "text/html; charset=utf-8", PAIR_PAGE_HTML, { "Content-Security-Policy": PAIR_PAGE_CSP });
      return;
    }
    if (path === "/mobile-access/pair.js" && (method === "GET" || method === "HEAD")) {
      this.sendStatic(req, res, "text/javascript; charset=utf-8", PAIR_PAGE_JS, { "Content-Security-Policy": "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" });
      return;
    }
    if (path === "/mobile-access/auth/pair") {
      if (method !== "POST") throw new QuickHttpError(405, "method_not_allowed");
      await this.handlePair(req, res);
      return;
    }
    if (path.startsWith("/mobile-access/")) throw new QuickHttpError(404, "not_found");

    const sessionToken = sessionFromCookieHeader(req.headers.cookie);
    const session = this.auth.authenticate(sessionToken);
    if (session === undefined) {
      const acceptsHtml = String(req.headers.accept ?? "").split(",").some((part) => part.trim().toLowerCase().startsWith("text/html"));
      if ((method === "GET" || method === "HEAD") && !path.startsWith("/api/") && acceptsHtml) {
        res.writeHead(302, { ...responseBaseHeaders(), Location: "/mobile-access/pair", "Content-Length": "0" });
        res.end();
        return;
      }
      throw new QuickHttpError(401, "authentication_required");
    }

    this.assertBrowserOrigin(req, method);
    await this.proxyHttp(req, res, session);
  }

  sendStatic(req, res, contentType, body, extraHeaders) {
    const payload = Buffer.from(body, "utf8");
    res.writeHead(200, {
      ...responseBaseHeaders(),
      "Content-Type": contentType,
      "Content-Length": String(payload.length),
      ...extraHeaders,
    });
    if (req.method === "HEAD") res.end();
    else res.end(payload);
  }

  async handlePair(req, res) {
    this.assertBrowserOrigin(req, "POST");
    const mediaType = String(req.headers["content-type"] ?? "")
      .split(";", 1)[0]
      .trim()
      .toLowerCase();
    if (mediaType !== "application/json") throw new QuickHttpError(415, "unsupported_media_type");
    const body = await readJsonBody(req, MAX_PAIR_BODY_BYTES);
    if (typeof body.token !== "string" || Object.keys(body).some((key) => key !== "token")) {
      throw new QuickHttpError(400, "bad_request");
    }
    const result = this.auth.pair(body.token, {
      ip: normalizePeerAddress(req.socket.remoteAddress),
    });
    const maxAge = Math.max(1, Math.ceil((result.expiresAt - Date.now()) / 1000));
    sendJson(
      res,
      201,
      { paired: true, expiresAt: result.expiresAt },
      { "Set-Cookie": sessionCookie(result.sessionToken, maxAge) },
    );
  }

  async proxyHttp(req, res, session) {
    let upstreamCookie;
    try {
      upstreamCookie = await this.upstreamAuth.cookieHeader();
    } catch {
      throw new QuickHttpError(502, "upstream_unavailable");
    }
    const headers = sanitizeRequestHeaders(req, this.upstreamOrigin, upstreamCookie);
    await new Promise((resolve, reject) => {
      let settled = false;
      let expiryTimer;
      let activeRequest;
      const clearExpiry = () => {
        if (expiryTimer !== undefined) {
          clearTimeout(expiryTimer);
          expiryTimer = undefined;
        }
        if (activeRequest !== undefined) {
          this.activeRequests.delete(activeRequest);
          activeRequest = undefined;
        }
      };
      const fail = (error) => {
        clearExpiry();
        if (!settled) {
          settled = true;
          reject(error);
        } else if (!res.writableEnded) {
          res.destroy();
        }
      };
      const upstreamRequest = upstreamTransport(this.upstreamOrigin).request(
        upstreamRequestOptions(this.upstreamOrigin, {
          method: req.method,
          path: req.url,
          headers,
        }),
        (upstreamResponse) => {
          const responseHeaders = sanitizeResponseHeaders(
            upstreamResponse.headers,
            this.upstreamOrigin,
          );
          res.writeHead(upstreamResponse.statusCode ?? 502, responseHeaders);
          upstreamResponse.once("error", fail);
          upstreamResponse.once("end", () => {
            clearExpiry();
            if (!settled) {
              settled = true;
              resolve();
            }
          });
          upstreamResponse.pipe(res);
        },
      );
      expiryTimer = setTimeout(() => {
        upstreamRequest.destroy(new QuickHttpError(401, "session_expired"));
        if (!res.writableEnded) res.destroy();
      }, Math.max(0, session.expiresAt - Date.now()));
      expiryTimer.unref?.();
      activeRequest = {
        sessionKey: session.key,
        abort: () => {
          upstreamRequest.destroy(new QuickHttpError(401, "session_revoked"));
          if (!res.writableEnded) res.destroy();
        },
      };
      this.activeRequests.add(activeRequest);
      upstreamRequest.once("error", fail);
      upstreamRequest.setTimeout(120000, () => {
        upstreamRequest.destroy(new QuickHttpError(504, "upstream_timeout"));
      });
      req.once("aborted", () => upstreamRequest.destroy());
      res.once("close", () => {
        clearExpiry();
        if (!res.writableEnded) upstreamRequest.destroy();
      });
      req.pipe(upstreamRequest);
    });
  }

  async handleUpgrade(req, socket, head) {
    socket.on("error", () => socket.destroy());
    try {
      if (this.closing || this.server === undefined) throw new QuickHttpError(503, "unavailable");
      this.assertPeerAndHost(req);
      if (
        typeof req.url !== "string" ||
        !req.url.startsWith("/") ||
        req.url.startsWith("//")
      ) {
        throw new QuickHttpError(400, "bad_request");
      }
      const session = this.auth.authenticate(sessionFromCookieHeader(req.headers.cookie));
      if (session === undefined) throw new QuickHttpError(401, "authentication_required");
      this.assertBrowserOrigin(req, "POST");
      if (!/^websocket$/iu.test(String(req.headers.upgrade ?? ""))) {
        throw new QuickHttpError(400, "bad_request");
      }

      let upstreamCookie;
      try {
        upstreamCookie = await this.upstreamAuth.cookieHeader();
      } catch {
        throw new QuickHttpError(502, "upstream_unavailable");
      }
      const headers = sanitizeRequestHeaders(req, this.upstreamOrigin, upstreamCookie);
      headers.connection = "Upgrade";
      headers.upgrade = req.headers.upgrade;

      const upstreamRequest = upstreamTransport(this.upstreamOrigin).request(upstreamRequestOptions(this.upstreamOrigin, {
        method: "GET",
        path: req.url,
        headers,
      }));
      let answered = false;
      let handshakeTimer;
      const cleanupHandshake = () => {
        if (handshakeTimer !== undefined) {
          clearTimeout(handshakeTimer);
          handshakeTimer = undefined;
        }
        socket.removeListener("close", onClientClose);
      };
      const onClientClose = () => {
        cleanupHandshake();
        if (answered) return;
        answered = true;
        upstreamRequest.destroy();
      };
      socket.once("close", onClientClose);
      handshakeTimer = setTimeout(() => {
        if (answered) return;
        answered = true;
        cleanupHandshake();
        upstreamRequest.destroy();
        rejectRaw(socket, 504, "upstream_timeout");
      }, 30_000);
      handshakeTimer.unref?.();
      upstreamRequest.once("error", () => {
        cleanupHandshake();
        if (answered) return;
        answered = true;
        rejectRaw(socket, 502, "upstream_unavailable");
      });
      upstreamRequest.once("response", (upstreamResponse) => {
        cleanupHandshake();
        if (answered) {
          upstreamResponse.destroy();
          return;
        }
        answered = true;
        const responseHeaders = sanitizeResponseHeaders(
          upstreamResponse.headers,
          this.upstreamOrigin,
        );
        responseHeaders.connection = "close";
        socket.write(rawResponseHead(upstreamResponse, responseHeaders));
        upstreamResponse.once("error", () => socket.destroy());
        upstreamResponse.pipe(socket);
      });
      upstreamRequest.once("upgrade", (upstreamResponse, upstreamSocket, upstreamHead) => {
        cleanupHandshake();
        if (answered) {
          upstreamSocket.destroy();
          return;
        }
        answered = true;
        socket.write(rawUpgradeHead(upstreamResponse));
        if (upstreamHead.length > 0) socket.write(upstreamHead);
        if (head.length > 0) upstreamSocket.write(head);
        this.trackTunnel(socket, upstreamSocket, session);
      });
      upstreamRequest.end();
    } catch (error) {
      const mapped =
        error instanceof QuickHttpError ? error : new QuickHttpError(500, "internal_error");
      rejectRaw(socket, mapped.status, mapped.code);
    }
  }

  trackTunnel(client, upstream, session) {
    const record = {
      client,
      upstream,
      sessionKey: session.key,
      timer: undefined,
      closed: false,
      close: undefined,
    };
    record.close = () => {
      if (record.closed) return;
      record.closed = true;
      if (record.timer !== undefined) clearTimeout(record.timer);
      this.tunnels.delete(record);
      if (!client.destroyed) client.destroy();
      if (!upstream.destroyed) upstream.destroy();
    };
    for (const socket of [client, upstream]) {
      socket.once("close", record.close);
      socket.once("error", record.close);
    }
    const remaining = session.expiresAt - Date.now();
    record.timer = setTimeout(record.close, Math.max(0, remaining));
    record.timer.unref?.();
    this.tunnels.add(record);
    client.pipe(upstream);
    upstream.pipe(client);
  }
}
