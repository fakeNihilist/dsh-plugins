/**
 * Host half of the one-click LAN mobile pairing plugin.
 *
 * The plugin owns its own HTTPS listener on a private LAN IPv4 address. It
 * creates one-time pairing links and QR codes for the logged-in Desktop owner,
 * exchanges each link for an independent gateway session on the phone, and
 * reverse-proxies HTTP and WebSocket traffic to DSH using a loopback-only
 * upstream credential. It has no runtime dependency on dsh-mobile.
 *
 * @module dsh-plugin-mobile-quick
 */

import { homedir, networkInterfaces as osNetworkInterfaces } from "node:os";
import { join } from "node:path";

import QRCode from "qrcode";

import { createAuth } from "./lib/auth.js";
import { ensureCertificate } from "./lib/certificate.js";
import { QuickHttpError } from "./lib/errors.js";
import { QuickGateway } from "./lib/gateway.js";
import { pickLanAddress, probeDefaultAddress } from "./lib/lan.js";
import { resolveUpstreamAuthenticatedUrl, UpstreamAuth } from "./lib/upstream.js";

/** Cordis plugin name. */
export const name = "mobile-quick";

/** Host services required before the pairing route is offered. */
export const inject = ["webServer", "connection"];

const DEFAULT_PORTS = [3443, 3444, 3445, 3446, 3447, 3448, 0];
const NO_STORE = { "Cache-Control": "no-store" };

/** Private state directory under DSH_HOME. */
export function mobileQuickDirectory() {
  const home =
    process.env.DSH_HOME !== undefined && process.env.DSH_HOME !== ""
      ? process.env.DSH_HOME
      : join(homedir(), ".dsh");
  return join(home, "mobile-quick");
}

/**
 * Owns the optional gateway runtime and the owner-only pairing route.
 *
 * Dependencies are constructor seams so tests can exercise the full flow with
 * a synthetic interface list, temporary state directory, and ephemeral port.
 */
export class QuickManager {
  constructor(ctx, options = {}) {
    this.ctx = ctx;
    this.deps = {
      networkInterfaces: options.networkInterfaces ?? (() => osNetworkInterfaces()),
      probeDefaultAddress: options.probeDefaultAddress ?? probeDefaultAddress,
      pickLanAddress: options.pickLanAddress ?? pickLanAddress,
      ensureCertificate: options.ensureCertificate ?? ensureCertificate,
      createAuth: options.createAuth ?? createAuth,
      UpstreamAuth: options.UpstreamAuth ?? UpstreamAuth,
      resolveUpstreamAuthenticatedUrl:
        options.resolveUpstreamAuthenticatedUrl ?? resolveUpstreamAuthenticatedUrl,
      Gateway: options.Gateway ?? QuickGateway,
      qrToString: options.qrToString ?? ((text, qrOptions) => QRCode.toString(text, qrOptions)),
      stateDirectory: options.stateDirectory ?? mobileQuickDirectory(),
      ports: options.ports ?? DEFAULT_PORTS,
    };
    this.runtime = undefined;
    this.starting = undefined;
    this.openQueue = Promise.resolve();
    this.disposed = false;
  }

  enqueue(task) {
    const previous = this.openQueue;
    let release;
    this.openQueue = new Promise((resolve) => {
      release = resolve;
    });
    return (async () => {
      await previous.catch(() => {});
      try {
        return await task();
      } finally {
        release();
      }
    })();
  }

  upstreamOrigin() {
    try {
      const origin = new URL(this.ctx.webServer.getOrigin());
      if (origin.protocol !== "http:" && origin.protocol !== "https:") throw new Error("bad protocol");
      return origin;
    } catch {
      throw new QuickHttpError(503, "upstream_unavailable");
    }
  }

  async selectAddress() {
    const preferred = await this.deps.probeDefaultAddress();
    const selected = this.deps.pickLanAddress(this.deps.networkInterfaces(), {
      preferredAddress: preferred,
    });
    if (selected === undefined) throw new QuickHttpError(409, "no_lan_network");
    return selected;
  }

  async closeRuntime() {
    const runtime = this.runtime;
    this.runtime = undefined;
    if (runtime === undefined) return;
    runtime.auth.revokeAll();
    try {
      await runtime.gateway.close();
    } catch {
      // A listener already torn down during a failed start has nothing left to close.
    }
  }

  async ensureRuntime() {
    if (this.disposed) throw new QuickHttpError(503, "unavailable");
    const upstreamOrigin = this.upstreamOrigin();
    const selected = await this.selectAddress();
    if (
      this.runtime !== undefined &&
      this.runtime.name === selected.name &&
      this.runtime.address === selected.address &&
      this.runtime.cidr === selected.cidr &&
      this.runtime.gateway.server !== undefined
    ) {
      return this.runtime;
    }
    if (this.starting !== undefined) {
      const runtime = await this.starting;
      if (this.disposed) throw new QuickHttpError(503, "unavailable");
      if (runtime.address === selected.address) return runtime;
      return this.ensureRuntime();
    }

    const task = this.startRuntime(selected, upstreamOrigin);
    this.starting = task;
    try {
      const runtime = await task;
      if (this.disposed) {
        await runtime.gateway.close().catch(() => {});
        throw new QuickHttpError(503, "unavailable");
      }
      this.runtime = runtime;
      return runtime;
    } finally {
      if (this.starting === task) this.starting = undefined;
    }
  }

  async startRuntime(selected, upstreamOrigin) {
    await this.closeRuntime();
    let material;
    try {
      material = await this.deps.ensureCertificate({
        directory: join(this.deps.stateDirectory, "tls"),
        address: selected.address,
      });
    } catch {
      throw new QuickHttpError(500, "tls_failed");
    }

    for (const port of this.deps.ports) {
      if (this.disposed) throw new QuickHttpError(503, "unavailable");
      const auth = this.deps.createAuth();
      const upstreamAuth = new this.deps.UpstreamAuth({
        upstreamOrigin,
        resolveAuthenticatedUrl: () =>
          this.deps.resolveUpstreamAuthenticatedUrl(this.ctx, upstreamOrigin),
      });
      const gateway = new this.deps.Gateway({
        address: selected.address,
        cidr: selected.cidr,
        port,
        cert: material.cert,
        key: material.key,
        upstreamOrigin,
        upstreamAuth,
        auth,
      });
      try {
        await gateway.start();
        await gateway.warmUpstream();
        return {
          name: selected.name,
          address: selected.address,
          cidr: selected.cidr,
          gateway,
          auth,
          upstreamOrigin,
        };
      } catch (error) {
        await gateway.close().catch(() => {});
        if (error?.code === "EADDRINUSE") continue;
        if (error instanceof QuickHttpError) throw error;
        throw new QuickHttpError(502, "gateway_failed");
      }
    }
    throw new QuickHttpError(502, "gateway_failed");
  }

  async openPairing() {
    return this.enqueue(async () => {
      if (this.disposed) throw new QuickHttpError(503, "unavailable");
      const runtime = await this.ensureRuntime();
      if (this.disposed) throw new QuickHttpError(503, "unavailable");
      const pairing = runtime.auth.createPairing();
      const pairUrl = `${runtime.gateway.origin()}/mobile-access/pair#token=${pairing.token}`;
      let qrSvg;
      try {
        qrSvg = await this.deps.qrToString(pairUrl, {
          type: "svg",
          margin: 1,
          errorCorrectionLevel: "M",
        });
      } catch {
        runtime.auth.clearPairing();
        throw new QuickHttpError(500, "qr_failed");
      }
      return { pairUrl, qrSvg, expiresAt: pairing.expiresAt };
    });
  }

  async cancelPairing() {
    return this.enqueue(async () => {
      this.runtime?.auth.clearPairing();
      return true;
    });
  }

  async handleOpen(request) {
    try {
      const text = await request.text();
      if (text.trim() !== "") {
        let body;
        try {
          body = JSON.parse(text);
        } catch {
          throw new QuickHttpError(400, "bad_request");
        }
        if (body === null || typeof body !== "object" || Array.isArray(body)) {
          throw new QuickHttpError(400, "bad_request");
        }
      }
      const result = await this.openPairing();
      return Response.json(result, { status: 201, headers: NO_STORE });
    } catch (error) {
      const mapped =
        error instanceof QuickHttpError ? error : new QuickHttpError(500, "internal_error");
      return Response.json({ error: mapped.code }, { status: mapped.status, headers: NO_STORE });
    }
  }

  async handleCancel(request) {
    try {
      await request.text();
      await this.cancelPairing();
      return Response.json({ cancelled: true }, { status: 200, headers: NO_STORE });
    } catch (error) {
      const mapped =
        error instanceof QuickHttpError ? error : new QuickHttpError(500, "internal_error");
      return Response.json({ error: mapped.code }, { status: mapped.status, headers: NO_STORE });
    }
  }

  async dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.starting !== undefined) {
      await this.starting.catch(() => {});
    }
    await this.closeRuntime();
  }
}

/**
 * Register the owner-only pairing route and a lazily started LAN gateway.
 * @param {import("@deepseek-ai/cordis").Context} ctx
 */
export function apply(ctx) {
  const manager = new QuickManager(ctx);
  ctx.effect(() => () => manager.dispose(), "mobile-quick: LAN gateway");
  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: "/api/mobile-quick.open",
        methods: ["POST"],
        requestBody: "buffered",
        fetch: (request) => manager.handleOpen(request),
      }),
    "mobile-quick: pairing route",
  );
  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: "/api/mobile-quick.cancel",
        methods: ["POST"],
        requestBody: "buffered",
        fetch: (request) => manager.handleCancel(request),
      }),
    "mobile-quick: cancel route",
  );
}
