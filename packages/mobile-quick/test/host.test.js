import assert from "node:assert/strict";
import { X509Certificate, createPrivateKey } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { apply, QuickManager } from "../index.js";
import {
  MAX_PAIRING_ATTEMPTS,
  SESSION_COOKIE,
  createAuth,
  parseCookies,
  sessionCookie,
  sessionFromCookieHeader,
} from "../lib/auth.js";
import { ensureCertificate } from "../lib/certificate.js";
import { QuickHttpError } from "../lib/errors.js";
import {
  QuickGateway,
  sanitizeRequestHeaders,
  sanitizeResponseHeaders,
} from "../lib/gateway.js";
import {
  ipv4InCidr,
  isAllowedPeer,
  isPrivateIpv4,
  normalizePeerAddress,
  pickLanAddress,
} from "../lib/lan.js";
import {
  UpstreamAuth,
  resolveUpstreamAuthenticatedUrl,
} from "../lib/upstream.js";

async function temporaryDirectory(t, prefix) {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

function httpsRequest(options) {
  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        host: "127.0.0.1",
        rejectUnauthorized: false,
        agent: false,
        method: "GET",
        ...options,
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        response.once("end", () => {
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
        response.once("error", reject);
      },
    );
    request.once("error", reject);
    if (options.body !== undefined) request.write(options.body);
    request.end();
  });
}

function httpsUpgrade(options) {
  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        host: "127.0.0.1",
        rejectUnauthorized: false,
        agent: false,
        method: "GET",
        ...options,
        headers: {
          Connection: "Upgrade",
          Upgrade: "websocket",
          ...(options.headers ?? {}),
        },
      },
    );
    request.once("upgrade", (response, socket, head) => {
      resolve({ status: response.statusCode, headers: response.headers, socket, head });
    });
    request.once("response", (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      response.once("end", () => {
        resolve({
          status: response.statusCode,
          headers: response.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });
    request.once("error", reject);
    request.end();
  });
}

async function startUpstream(t) {
  const state = {
    hits: [],
    exchangeHits: 0,
    upgradeHeaders: undefined,
  };
  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    request.once("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const entry = {
        method: request.method,
        url: request.url,
        headers: request.headers,
        body,
      };
      state.hits.push(entry);
      if (request.method === "GET" && request.url === "/?token=launch-test-token") {
        state.exchangeHits += 1;
        response.writeHead(303, {
          Location: "/",
          "Set-Cookie": "dsh_upstream=upstream-secret; Path=/; HttpOnly; Max-Age=3600",
        });
        response.end();
        return;
      }
      if (request.headers.cookie !== "dsh_upstream=upstream-secret") {
        response.writeHead(401, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: "unauthorized" }));
        return;
      }
      if (request.url === "/redirect") {
        response.writeHead(302, {
          Location: `http://${request.headers.host}/after-redirect?ok=1`,
        });
        response.end();
        return;
      }
      if (request.url === "/api/ping") {
        response.writeHead(200, {
          "Content-Type": "application/json",
          "Set-Cookie": "must_not_leak=1; Path=/",
        });
        response.end(JSON.stringify({ ok: true }));
        return;
      }
      if (request.url === "/stream") {
        response.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
        });
        response.write("data: first\n\n");
        const timer = setInterval(() => response.write(": ping\n\n"), 30);
        response.once("close", () => clearInterval(timer));
        return;
      }
      response.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "default-src 'self'",
        "Strict-Transport-Security": "max-age=63072000",
        "X-Upstream": "kept",
      });
      response.end("<html><body>upstream dsh</body></html>");
    });
  });
  const sockets = new Set();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  server.on("upgrade", (request, socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    state.upgradeHeaders = request.headers;
    if (
      request.url !== "/api/remote.mux" ||
      request.headers.cookie !== "dsh_upstream=upstream-secret" ||
      request.headers.origin !== `http://${request.headers.host}`
    ) {
      socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      return;
    }
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
    );
    socket.on("data", (chunk) => {
      for (const byte of chunk) socket.write(Buffer.from([(byte + 1) & 0xff]));
    });
    socket.on("error", () => socket.destroy());
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(
    () =>
      new Promise((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  );
  const address = server.address();
  const origin = `http://127.0.0.1:${String(address.port)}`;
  return { server, state, origin };
}

async function startGateway(t, options = {}) {
  const upstream = await startUpstream(t);
  const directory = await temporaryDirectory(t, "mq-gateway-");
  const material = await ensureCertificate({
    directory: join(directory, "tls"),
    address: "127.0.0.1",
  });
  const now = options.now;
  const auth = createAuth({
    now,
    pairingTtlMs: options.pairingTtlMs,
    sessionTtlMs: options.sessionTtlMs,
    maxSessions: options.maxSessions,
    maxPairingAttempts: options.maxPairingAttempts,
  });
  let exchangeCount = 0;
  const upstreamAuth = new UpstreamAuth({
    upstreamOrigin: upstream.origin,
    now,
    resolveAuthenticatedUrl: () => {
      exchangeCount += 1;
      return `${upstream.origin}/?token=launch-test-token`;
    },
  });
  const gateway = new QuickGateway({
    address: "127.0.0.1",
    cidr: "127.0.0.0/8",
    port: 0,
    cert: material.cert,
    key: material.key,
    upstreamOrigin: upstream.origin,
    upstreamAuth,
    auth,
  });
  await gateway.start();
  t.after(() => gateway.close());
  return { gateway, auth, upstream, origin: gateway.origin(), exchangeCount: () => exchangeCount };
}

async function pairPhone(origin, auth, overrides = {}) {
  const pairing = auth.createPairing();
  const result = await httpsRequest({
    port: Number(new URL(origin).port),
    path: "/mobile-access/auth/pair",
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "Sec-Fetch-Site": "same-origin",
      ...overrides,
    },
    body: JSON.stringify({ token: pairing.token }),
  });
  assert.equal(result.status, 201);
  const setCookie = result.headers["set-cookie"];
  assert.ok(Array.isArray(setCookie));
  const cookie = setCookie[0].split(";", 1)[0];
  assert.equal(cookie.startsWith(`${SESSION_COOKIE}=`), true);
  return { result, cookie, token: pairing.token };
}

test("auth creates a single-use pairing token and an opaque session cookie", () => {
  let now = 1_000_000;
  const auth = createAuth({ now: () => now, pairingTtlMs: 120_000, sessionTtlMs: 60_000 });
  const first = auth.createPairing();
  assert.match(first.token, /^[A-Za-z0-9_-]{43}$/u);
  assert.equal(first.expiresAt, 1_120_000);
  const second = auth.createPairing();
  assert.notEqual(second.token, first.token);
  assert.throws(
    () => auth.pair(first.token, { ip: "192.168.1.8" }),
    (error) => error instanceof QuickHttpError && error.status === 401,
  );

  const paired = auth.pair(second.token, { ip: "192.168.1.8" });
  assert.match(paired.sessionToken, /^[A-Za-z0-9_-]{43}$/u);
  assert.equal(auth.authenticate(paired.sessionToken)?.expiresAt, 1_060_000);
  assert.equal(auth.sessionCount, 1);
  assert.throws(
    () => auth.pair(second.token, { ip: "192.168.1.8" }),
    (error) => error instanceof QuickHttpError && error.status === 401,
  );
  assert.equal(auth.authenticate("x".repeat(43)), undefined);
  assert.equal(auth.authenticate(paired.sessionToken)?.expiresAt, 1_060_000);

  const header = sessionCookie(paired.sessionToken, 120);
  assert.match(header, /^__Host-dsh_quick_session=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=120; HttpOnly; Secure; SameSite=Strict$/u);
  assert.equal(sessionFromCookieHeader(`other=1; ${SESSION_COOKIE}=${paired.sessionToken}`), paired.sessionToken);
  assert.equal(sessionFromCookieHeader(`${SESSION_COOKIE}=a; ${SESSION_COOKIE}=b`), undefined);
  assert.equal(sessionFromCookieHeader("malformed"), undefined);
  const parsed = parseCookies("a=1; b=two; a=1; c=not valid");
  assert.deepEqual(parsed.get("a"), ["1"]);
  assert.deepEqual(parsed.get("b"), ["two"]);
  assert.equal(parsed.has("c"), false);

  now = 1_060_001;
  assert.equal(auth.authenticate(paired.sessionToken), undefined);
  assert.equal(auth.sessionCount, 0);
});

test("pairing expiry, rate limiting, oldest-session eviction, and revocation", () => {
  let now = 500_000;
  const limited = createAuth({ now: () => now, pairingTtlMs: 10_000, maxPairingAttempts: 2, pairRateWindowMs: 60_000 });
  const expired = limited.createPairing();
  now += 10_001;
  assert.throws(
    () => limited.pair(expired.token, { ip: "192.168.1.9" }),
    (error) => error instanceof QuickHttpError && error.status === 401,
  );
  const fresh = limited.createPairing();
  assert.throws(
    () => limited.pair("a".repeat(43), { ip: "192.168.1.9" }),
    (error) => error instanceof QuickHttpError && error.status === 401,
  );
  assert.throws(
    () => limited.pair(fresh.token, { ip: "192.168.1.9" }),
    (error) => error instanceof QuickHttpError && error.status === 429,
  );
  const otherIp = limited.pair(fresh.token, { ip: "192.168.1.10" });
  assert.equal(limited.authenticate(otherIp.sessionToken)?.expiresAt, now + 12 * 60 * 60 * 1000);

  const capped = createAuth({ maxSessions: 1 });
  const sessionOne = capped.pair(capped.createPairing().token, { ip: "a" }).sessionToken;
  const sessionTwo = capped.pair(capped.createPairing().token, { ip: "b" }).sessionToken;
  assert.equal(capped.authenticate(sessionOne), undefined);
  assert.notEqual(capped.authenticate(sessionTwo), undefined);
  capped.revokeAll();
  assert.equal(capped.sessionCount, 0);
  assert.equal(capped.pairingActive, false);
  assert.equal(MAX_PAIRING_ATTEMPTS, 10);
});

test("LAN selection prefers the default-route physical interface and excludes virtual-only tie breaks", () => {
  const interfaces = {
    "vEthernet (WSL)": [
      { address: "172.23.0.1", family: "IPv4", internal: false, cidr: "172.23.0.1/24" },
    ],
    "Tailscale": [
      { address: "100.100.1.2", family: "IPv4", internal: false, cidr: "100.100.1.2/10" },
    ],
    "Wi-Fi": [
      { address: "fe80::1", family: "IPv6", internal: false, cidr: "fe80::/64" },
      { address: "169.254.4.5", family: "IPv4", internal: false, cidr: "169.254.4.5/16" },
      { address: "192.168.1.50", family: "IPv4", internal: false, cidr: "192.168.1.50/24" },
    ],
    Ethernet: [
      { address: "10.0.0.20", family: "IPv4", internal: false, cidr: "10.0.0.20/8" },
    ],
    Loopback: [{ address: "127.0.0.1", family: "IPv4", internal: true, cidr: "127.0.0.1/8" }],
  };
  assert.deepEqual(
    pickLanAddress(interfaces, { preferredAddress: "10.0.0.20" }),
    { name: "Ethernet", address: "10.0.0.20", cidr: "10.0.0.20/8" },
  );
  assert.deepEqual(
    pickLanAddress(interfaces, { preferredAddress: "192.168.1.50" }),
    { name: "Wi-Fi", address: "192.168.1.50", cidr: "192.168.1.50/24" },
  );
  assert.equal(pickLanAddress({ WSL: interfaces["vEthernet (WSL)"] }), undefined);
  assert.equal(isPrivateIpv4("192.168.1.1"), true);
  assert.equal(isPrivateIpv4("172.31.255.255"), true);
  assert.equal(isPrivateIpv4("172.32.0.1"), false);
  assert.equal(isPrivateIpv4("100.64.0.1"), false);
  assert.equal(isPrivateIpv4("8.8.8.8"), false);
  assert.equal(normalizePeerAddress("::ffff:192.168.1.50"), "192.168.1.50");
  assert.equal(ipv4InCidr("192.168.1.200", "192.168.1.50/24"), true);
  assert.equal(ipv4InCidr("192.168.2.1", "192.168.1.50/24"), false);
  assert.equal(ipv4InCidr("10.0.0.2", "10.0.0.0/0"), true);
  assert.equal(isAllowedPeer("127.0.0.1", "192.168.1.0/24"), true);
  assert.equal(isAllowedPeer("::ffff:192.168.1.77", "192.168.1.1/24"), true);
  assert.equal(isAllowedPeer("192.168.2.77", "192.168.1.1/24"), false);
  assert.equal(isAllowedPeer("8.8.8.8", "192.168.1.1/24"), false);
});

test("certificate is generated for the LAN IP, reused, and rotated when address or key changes", async (t) => {
  const directory = join(await temporaryDirectory(t, "mq-cert-"), "tls");
  const now = Date.UTC(2026, 0, 1);
  const first = await ensureCertificate({ directory, address: "192.168.1.50", now: () => now });
  assert.equal(first.reused, false);
  const cert = new X509Certificate(first.cert);
  assert.notEqual(cert.checkIP("192.168.1.50"), undefined);
  assert.equal(cert.checkPrivateKey(createPrivateKey(first.key)), true);
  assert.equal(Date.parse(cert.validTo) > now + 300 * 24 * 60 * 60 * 1000, true);

  const second = await ensureCertificate({ directory, address: "192.168.1.50", now: () => now + 1000 });
  assert.equal(second.reused, true);
  assert.equal(second.cert, first.cert);
  assert.equal(await readFile(join(directory, "server-key.pem"), "utf8"), first.key);

  const moved = await ensureCertificate({ directory, address: "10.0.0.8", now: () => now + 2000 });
  assert.equal(moved.reused, false);
  assert.notEqual(new X509Certificate(moved.cert).checkIP("10.0.0.8"), undefined);
  assert.equal(new X509Certificate(moved.cert).checkIP("192.168.1.50"), undefined);

  await writeFile(join(directory, "server-key.pem"), "not a key", "utf8");
  const repaired = await ensureCertificate({ directory, address: "10.0.0.8", now: () => now + 3000 });
  assert.equal(repaired.reused, false);
  assert.equal(new X509Certificate(repaired.cert).checkPrivateKey(createPrivateKey(repaired.key)), true);
});

test("upstream auth URL resolution uses connection.authenticatedUrl and public entry-url fallback", () => {
  const origin = "http://127.0.0.1:62251";
  const direct = resolveUpstreamAuthenticatedUrl(
    { connection: { authenticatedUrl: () => `${origin}/?token=direct-token` } },
    origin,
  );
  assert.equal(direct, `${origin}/?token=direct-token`);
  assert.equal(
    resolveUpstreamAuthenticatedUrl({ connection: { authenticatedUrl: () => origin } }, origin),
    undefined,
  );

  const entries = [];
  const ctx = {
    webServer: {},
    emit(_subject, name, _origin, output) {
      assert.equal(name, "webserver/entry-url");
      output.push({ url: "http://192.168.1.50:62251/?token=lan-token" });
    },
  };
  assert.equal(resolveUpstreamAuthenticatedUrl(ctx, origin), `${origin}/?token=lan-token`);
  assert.equal(entries.length, 0);
});

test("upstream auth exchanges the launch URL once, caches the cookie, and refreshes before expiry", async (t) => {
  let hits = 0;
  let mode = "ok";
  const server = http.createServer((request, response) => {
    hits += 1;
    if (mode === "bad-status") {
      response.writeHead(303, { "Set-Cookie": "dsh_upstream=cookie; Path=/; Max-Age=3600" });
      response.end();
      return;
    }
    if (mode === "bad-cookie") {
      response.writeHead(303, { "Set-Cookie": "not-a-cookie" });
      response.end();
      return;
    }
    assert.equal(request.url, "/?token=launch-token");
    assert.equal(request.headers.host, `127.0.0.1:${String(server.address().port)}`);
    response.writeHead(303, { "Set-Cookie": "dsh_upstream=upstream-secret; Path=/; HttpOnly; Max-Age=3600" });
    response.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${String(server.address().port)}`;
  let now = 1_000_000;
  let refresh = 0;
  const auth = new UpstreamAuth({
    upstreamOrigin: origin,
    resolveAuthenticatedUrl: () => `${origin}/?token=launch-token`,
    now: () => now,
  });
  assert.equal(await auth.cookieHeader(), "dsh_upstream=upstream-secret");
  assert.equal(hits, 1);
  now += 3_500_000;
  assert.equal(await auth.cookieHeader(), "dsh_upstream=upstream-secret");
  assert.equal(hits, 1);
  now += 100_000;
  await Promise.all([auth.cookieHeader(), auth.cookieHeader()]);
  assert.equal(hits, 2);

  mode = "bad-cookie";
  await assert.rejects(
    () => new UpstreamAuth({ upstreamOrigin: origin, resolveAuthenticatedUrl: () => `${origin}/?token=x` }).cookieHeader(),
    (error) => error instanceof QuickHttpError && error.code === "upstream_unavailable",
  );
  mode = "bad-status";
  await assert.rejects(
    () =>
      new UpstreamAuth({
        upstreamOrigin: origin,
        resolveAuthenticatedUrl: () => `${origin}/?token=x`,
        requestImpl: (_options, callback) => {
          refresh += 1;
          const response = new (class {
            statusCode = 200;
            headers = {};
            resume() {}
            once(event, listener) {
              if (event === "end") queueMicrotask(listener);
            }
          })();
          queueMicrotask(() => callback(response));
          return { once() {}, setTimeout() {}, end() {}, destroy() {} };
        },
      }).cookieHeader(),
    (error) => error instanceof QuickHttpError && error.code === "upstream_unavailable",
  );
  assert.equal(refresh, 1);
});

test("request and response sanitizers rewrite loopback authority and isolate cookies", () => {
  const upstream = new URL("http://127.0.0.1:62251");
  const headers = sanitizeRequestHeaders(
    {
      headers: {
        host: "192.168.1.50:3443",
        origin: "https://192.168.1.50:3443",
        referer: "https://192.168.1.50:3443/",
        cookie: "phone=session",
        "sec-fetch-site": "same-origin",
        connection: "keep-alive",
        "x-forwarded-for": "192.168.1.50",
        "x-dsh-quick-internal": "no",
        "x-dsh-trace": "kept",
        accept: "application/json",
        "content-type": "application/json",
      },
    },
    upstream,
    "dsh_upstream=upstream-secret",
  );
  assert.equal(headers.host, "127.0.0.1:62251");
  assert.equal(headers.origin, "http://127.0.0.1:62251");
  assert.equal(headers.cookie, "dsh_upstream=upstream-secret");
  assert.equal(headers["x-dsh-trace"], "kept");
  assert.equal(headers["x-dsh-quick-internal"], undefined);
  assert.equal(headers["x-forwarded-for"], undefined);
  assert.equal(headers.referer, undefined);
  assert.equal(headers.connection, undefined);
  assert.equal(headers["content-type"], "application/json");

  const response = sanitizeResponseHeaders(
    {
      "content-type": "text/html",
      "content-security-policy": "default-src 'self'",
      "set-cookie": ["upstream=secret"],
      "strict-transport-security": "max-age=1",
      location: "http://127.0.0.1:62251/next?x=1",
      "x-upstream": "kept",
    },
    upstream,
  );
  assert.equal(response.location, "/next?x=1");
  assert.equal(response["set-cookie"], undefined);
  assert.equal(response["strict-transport-security"], undefined);
  assert.equal(response["content-security-policy"], "default-src 'self'");
  assert.equal(response["x-upstream"], "kept");
  assert.equal(
    sanitizeResponseHeaders({ location: "https://example.com/out" }, upstream).location,
    "https://example.com/out",
  );
});

test("gateway serves health and pairing pages, then authenticates and proxies HTTP", async (t) => {
  const harness = await startGateway(t);
  const { gateway, auth, upstream, origin } = harness;
  const port = Number(new URL(origin).port);

  const health = await httpsRequest({ port, path: "/mobile-access/health" });
  assert.equal(health.status, 200);
  assert.deepEqual(JSON.parse(health.body), { ok: true });
  assert.equal(health.headers["cache-control"], "no-store");
  const pairPage = await httpsRequest({ port, path: "/mobile-access/pair" });
  assert.equal(pairPage.status, 200);
  assert.match(pairPage.headers["content-security-policy"], /default-src 'none'/u);
  assert.match(pairPage.body, /连接这台电脑/u);
  assert.match(pairPage.body, /\/mobile-access\/pair\.js/u);
  const pairScript = await httpsRequest({ port, path: "/mobile-access/pair.js" });
  assert.equal(pairScript.status, 200);
  assert.match(pairScript.headers["content-type"], /javascript/u);
  assert.match(pairScript.body, /location\.hash/u);

  const htmlGate = await httpsRequest({ port, path: "/", headers: { Accept: "text/html" } });
  assert.equal(htmlGate.status, 302);
  assert.equal(htmlGate.headers.location, "/mobile-access/pair");
  const apiGate = await httpsRequest({ port, path: "/api/ping" });
  assert.equal(apiGate.status, 401);
  assert.deepEqual(JSON.parse(apiGate.body), { error: "authentication_required" });
  const badHost = await httpsRequest({ port, path: "/mobile-access/health", headers: { Host: "evil.example" } });
  assert.equal(badHost.status, 403);
  assert.equal(upstream.state.hits.length, 0);

  const { cookie, token } = await pairPhone(origin, auth);
  const reused = await httpsRequest({
    port,
    path: "/mobile-access/auth/pair",
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  assert.equal(reused.status, 401);
  const wrongOrigin = await httpsRequest({
    port,
    path: "/mobile-access/auth/pair",
    method: "POST",
    headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  assert.equal(wrongOrigin.status, 403);
  const wrongType = await httpsRequest({
    port,
    path: "/mobile-access/auth/pair",
    method: "POST",
    headers: { Origin: origin, "Content-Type": "text/plain" },
    body: "{}",
  });
  assert.equal(wrongType.status, 415);

  const home = await httpsRequest({ port, path: "/", headers: { Cookie: cookie, "Accept-Encoding": "identity" } });
  assert.equal(home.status, 200);
  assert.match(home.body, /upstream dsh/u);
  assert.equal(home.headers["content-security-policy"], "default-src 'self'");
  assert.equal(home.headers["strict-transport-security"], undefined);
  assert.equal(home.headers["set-cookie"], undefined);
  const homeHit = upstream.state.hits.at(-1);
  assert.equal(homeHit.headers.host, new URL(upstream.origin).host);
  assert.equal(homeHit.headers.cookie, "dsh_upstream=upstream-secret");
  assert.equal(String(homeHit.headers.cookie).includes("dsh_quick_session"), false);
  assert.equal(harness.exchangeCount(), 1);

  const ping = await httpsRequest({
    port,
    path: "/api/ping",
    method: "POST",
    headers: {
      Cookie: cookie,
      Origin: origin,
      "Content-Type": "application/json",
      "Sec-Fetch-Site": "same-origin",
    },
    body: JSON.stringify({ hello: "phone" }),
  });
  assert.equal(ping.status, 200);
  assert.deepEqual(JSON.parse(ping.body), { ok: true });
  assert.equal(ping.headers["set-cookie"], undefined);
  const pingHit = upstream.state.hits.at(-1);
  assert.equal(pingHit.headers.origin, upstream.origin);
  assert.equal(pingHit.headers["sec-fetch-site"], "same-origin");
  assert.equal(pingHit.headers.cookie, "dsh_upstream=upstream-secret");
  assert.equal(pingHit.body, JSON.stringify({ hello: "phone" }));

  for (const headers of [
    { Cookie: cookie, Origin: "https://evil.example" },
    { Cookie: cookie },
    { Cookie: cookie, Origin: origin, "Sec-Fetch-Site": "cross-site" },
  ]) {
    const before = upstream.state.hits.length;
    const rejected = await httpsRequest({ port, path: "/api/ping", method: "POST", headers, body: "{}" });
    assert.equal(rejected.status, 403);
    assert.equal(upstream.state.hits.length, before);
  }
  const evilGet = await httpsRequest({
    port,
    path: "/",
    headers: { Cookie: cookie, Origin: "https://evil.example" },
  });
  assert.equal(evilGet.status, 403);

  const redirect = await httpsRequest({ port, path: "/redirect", headers: { Cookie: cookie } });
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.location, "/after-redirect?ok=1");
  assert.equal(harness.exchangeCount(), 1);

  await gateway.close();
  assert.equal(auth.sessionCount, 0);
});

test("gateway proxies authenticated WebSocket upgrades and closes them on revoke", async (t) => {
  const harness = await startGateway(t);
  const { gateway, auth, upstream, origin } = harness;
  const port = Number(new URL(origin).port);
  const { cookie } = await pairPhone(origin, auth);

  const unauthorized = await httpsUpgrade({
    port,
    path: "/api/remote.mux",
    headers: { Origin: "https://evil.example" },
  });
  assert.equal(unauthorized.status, 401);

  const wrongOrigin = await httpsUpgrade({
    port,
    path: "/api/remote.mux",
    headers: { Origin: "https://evil.example", Cookie: cookie },
  });
  assert.equal(wrongOrigin.status, 403);

  const upgraded = await httpsUpgrade({
    port,
    path: "/api/remote.mux",
    headers: {
      Origin: origin,
      Cookie: cookie,
      "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
      "Sec-WebSocket-Version": "13",
    },
  });
  assert.equal(upgraded.status, 101);
  assert.equal(upgraded.headers.upgrade.toLowerCase(), "websocket");
  assert.equal(upstream.state.upgradeHeaders.origin, upstream.origin);
  assert.equal(upstream.state.upgradeHeaders.cookie, "dsh_upstream=upstream-secret");
  assert.equal(upstream.state.upgradeHeaders.host, new URL(upstream.origin).host);
  assert.equal(upgraded.socket.destroyed, false);

  const echoed = new Promise((resolve) => upgraded.socket.once("data", (chunk) => resolve(chunk)));
  upgraded.socket.write(Buffer.from([1, 2, 3]));
  assert.deepEqual([...new Uint8Array(await echoed)], [2, 3, 4]);
  const closed = new Promise((resolve) => upgraded.socket.once("close", resolve));
  await gateway.close();
  await closed;
});

test("gateway session expiry terminates an active WebSocket tunnel", async (t) => {
  const harness = await startGateway(t, { sessionTtlMs: 250 });
  const { auth, origin } = harness;
  const port = Number(new URL(origin).port);
  const { cookie } = await pairPhone(origin, auth);
  const upgraded = await httpsUpgrade({
    port,
    path: "/api/remote.mux",
    headers: {
      Origin: origin,
      Cookie: cookie,
      "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
      "Sec-WebSocket-Version": "13",
    },
  });
  assert.equal(upgraded.status, 101);
  const closed = new Promise((resolve) => upgraded.socket.once("close", resolve));
  await closed;
  assert.equal(auth.sessionCount, 0);
});

test("gateway session expiry aborts a long-lived HTTP streaming response", async (t) => {
  const harness = await startGateway(t, { sessionTtlMs: 250 });
  const { auth, origin } = harness;
  const port = Number(new URL(origin).port);
  const { cookie } = await pairPhone(origin, auth);
  const startedAt = Date.now();
  const result = await new Promise((resolve, reject) => {
    const request = https.request(
      {
        host: "127.0.0.1",
        port,
        path: "/stream",
        headers: { Cookie: cookie },
        rejectUnauthorized: false,
        agent: false,
      },
      (response) => {
        let received = false;
        response.once("data", () => {
          received = true;
        });
        response.once("close", () => {
          resolve({ status: response.statusCode, received, complete: response.complete });
        });
      },
    );
    request.once("error", reject);
    request.end();
  });
  assert.equal(result.status, 200);
  assert.equal(result.received, true);
  assert.equal(result.complete, false);
  assert.equal(Date.now() - startedAt < 2000, true);
  assert.equal(auth.sessionCount, 0);
});

test("QuickManager issues a QR link, survives a busy port, and revokes sessions on dispose", async (t) => {
  const upstream = await startUpstream(t);
  const stateDirectory = await temporaryDirectory(t, "mq-manager-");
  const blocker = http.createServer((_request, response) => response.end("busy"));
  await new Promise((resolve) => blocker.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => blocker.close(resolve)));
  const busyPort = blocker.address().port;
  const ctx = {
    webServer: { getOrigin: () => upstream.origin },
    connection: {
      authenticatedUrl: () => `${upstream.origin}/?token=launch-test-token`,
    },
  };
  const manager = new QuickManager(ctx, {
    networkInterfaces: () => ({}),
    probeDefaultAddress: async () => "127.0.0.1",
    pickLanAddress: () => ({ name: "Test LAN", address: "127.0.0.1", cidr: "127.0.0.0/8" }),
    stateDirectory,
    ports: [busyPort, 0],
  });
  t.after(() => manager.dispose());

  const result = await manager.openPairing();
  assert.match(result.pairUrl, /^https:\/\/127\.0\.0\.1:\d+\/mobile-access\/pair#token=[A-Za-z0-9_-]{43}$/u);
  assert.match(result.qrSvg, /^<svg[\s>]/u);
  assert.equal(result.expiresAt > Date.now(), true);
  const parsed = new URL(result.pairUrl);
  assert.notEqual(Number(parsed.port), busyPort);
  const token = new URLSearchParams(parsed.hash.slice(1)).get("token");
  const port = Number(parsed.port);

  const pairResponse = await httpsRequest({
    port,
    path: "/mobile-access/auth/pair",
    method: "POST",
    headers: { Origin: `https://127.0.0.1:${String(port)}`, "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  assert.equal(pairResponse.status, 201);
  const cookie = pairResponse.headers["set-cookie"][0].split(";", 1)[0];
  const protectedPage = await httpsRequest({ port, path: "/", headers: { Cookie: cookie } });
  assert.equal(protectedPage.status, 200);
  assert.match(protectedPage.body, /upstream dsh/u);

  const second = await manager.handleOpen(
    new Request("http://localhost/api/mobile-quick.open", { method: "POST", body: "{}" }),
  );
  assert.equal(second.status, 201);
  assert.equal(second.headers.get("cache-control"), "no-store");
  const secondBody = await second.json();
  assert.equal(secondBody.pairUrl.startsWith(`https://127.0.0.1:${String(port)}/mobile-access/pair#token=`), true);
  assert.notEqual(secondBody.pairUrl, result.pairUrl);
  const badBody = await manager.handleOpen(
    new Request("http://localhost/api/mobile-quick.open", { method: "POST", body: "{bad" }),
  );
  assert.equal(badBody.status, 400);
  assert.deepEqual(await badBody.json(), { error: "bad_request" });

  await manager.dispose();
  await assert.rejects(
    () => httpsRequest({ port, path: "/", headers: { Cookie: cookie } }),
    (error) => error.code === "ECONNREFUSED" || error.code === "ECONNRESET",
  );
  const afterDispose = await manager.handleOpen(
    new Request("http://localhost/api/mobile-quick.open", { method: "POST", body: "{}" }),
  );
  assert.equal(afterDispose.status, 503);
  assert.deepEqual(await afterDispose.json(), { error: "unavailable" });
});

test("QuickManager reports missing LAN and upstream auth failures as stable error codes", async (t) => {
  const stateDirectory = await temporaryDirectory(t, "mq-manager-errors-");
  const upstream = await startUpstream(t);
  const noLan = new QuickManager(
    { webServer: { getOrigin: () => upstream.origin }, connection: {} },
    {
      networkInterfaces: () => ({ Loopback: [{ address: "127.0.0.1", family: "IPv4", internal: true }] }),
      probeDefaultAddress: async () => undefined,
      stateDirectory,
      ports: [0],
    },
  );
  const noLanResponse = await noLan.handleOpen(
    new Request("http://localhost/api/mobile-quick.open", { method: "POST", body: "{}" }),
  );
  assert.equal(noLanResponse.status, 409);
  assert.deepEqual(await noLanResponse.json(), { error: "no_lan_network" });
  await noLan.dispose();

  const noAuth = new QuickManager(
    {
      webServer: { getOrigin: () => upstream.origin },
      connection: { authenticatedUrl: () => upstream.origin },
    },
    {
      networkInterfaces: () => ({}),
      probeDefaultAddress: async () => "127.0.0.1",
      pickLanAddress: () => ({ name: "Test LAN", address: "127.0.0.1", cidr: "127.0.0.0/8" }),
      stateDirectory: join(stateDirectory, "no-auth"),
      ports: [0],
    },
  );
  const noAuthResponse = await noAuth.handleOpen(
    new Request("http://localhost/api/mobile-quick.open", { method: "POST", body: "{}" }),
  );
  assert.equal(noAuthResponse.status, 502);
  assert.deepEqual(await noAuthResponse.json(), { error: "upstream_auth_unavailable" });
  await noAuth.dispose();
});

test("Host apply registers the owner-only POST pairing route", () => {
  const effects = [];
  const disposers = [];
  const routes = [];
  const ctx = {
    effect(factory, label) {
      effects.push({ factory, label });
      const dispose = factory();
      if (typeof dispose === "function") disposers.push(dispose);
      return () => {};
    },
    connection: {
      fetch: {
        register(route) {
          routes.push(route);
          return async () => {};
        },
      },
    },
  };
  apply(ctx);
  assert.equal(effects.length, 2);
  const route = routes[0];
  assert.equal(route.path, "/api/mobile-quick.open");
  assert.deepEqual(route.methods, ["POST"]);
  assert.equal(route.requestBody, "buffered");
  assert.equal(typeof route.fetch, "function");
  for (const dispose of disposers) void dispose();
});
