/**
 * Browser half of the one-click LAN mobile pairing plugin.
 *
 * The plugin's Host half owns the LAN gateway and pairing state. This browser
 * half only asks that Host to open a pairing window and renders the result:
 *
 * 1. The sidebar action opens a modal immediately and POSTs to the owner-only
 *    `/api/mobile-quick.open` Fetch route. The Host starts its own HTTPS
 *    gateway on demand and returns the complete link, QR SVG, and expiry.
 * 2. The modal renders them as-is and never constructs, decodes, logs, or
 *    persists a token.
 * 3. Closing, expiring, regenerating, or unloading clears the secret from
 *    component state, aborts pending work, and cancels timers.
 *
 * Nothing is generated on load: a pairing window exists only after the user
 * clicks the action or asks to regenerate/retry.
 */

window.__ModuleLoader__.load({
  id: "dsh-plugin-mobile-quick",
  factory(require) {
    const React = require("react");
    const { createPortal } = require("react-dom");
    const h = React.createElement;

    /** Locale namespace owned by this plugin. */
    const NS = "mobile-quick";

    /** Owner-only Fetch route registered by this plugin's Host half. */
    const API = Object.freeze({
      open: "/api/mobile-quick.open",
      cancel: "/api/mobile-quick.cancel",
    });

    const REQUEST_TIMEOUT_MS = 15000;
    const TICK_MS = 500;
    const COPY_FEEDBACK_MS = 1800;

    //#region locale

    /** Simplified Chinese is the source dictionary for this plugin's copy. */
    const zh = {
      buttonLabel: "手机扫码",
      buttonTitle: "生成手机配对链接和二维码",
      buttonAriaLabel: "手机扫码：生成手机配对链接和二维码",
      dialogTitle: "手机访问这台电脑",
      dialogIntro: "同一局域网内，用手机扫码或复制链接；每个链接只能配对一台手机。",
      stageGenerating: "正在准备局域网网关并生成配对码…",
      qrAlt: "手机配对二维码",
      linkLabel: "配对链接",
      copyLink: "复制链接",
      copied: "已复制",
      copyFailed: "复制失败，请手动选择链接。",
      regenerate: "重新生成",
      retry: "重试",
      close: "关闭",
      readyAnnouncement: "配对链接和二维码已生成，可扫描二维码或复制链接。",
      expiredAnnouncement: "二维码已过期，旧链接和二维码已清除。需要时请重新生成。",
      remainingLabel: "剩余",
      validUntilLabel: "有效期至",
      validityNote: "重新生成会立即替换上一个配对码；过期后链接和二维码会自动清除。",
      networkNote: "手机需与电脑连接同一可信局域网；首次打开 HTTPS 地址时需信任本机证书。",
      expiredTitle: "二维码已过期",
      expiredBody: "为安全起见，旧链接和二维码已清除。需要时请重新生成。",
      errorDependency: "插件的 Host 半边尚未加载。请确认 dsh-plugin-mobile-quick 已启用，然后重试。",
      errorForbidden: "当前页面没有生成配对码的权限。请在已登录的 DSH 桌面界面中操作。",
      errorNoNetwork: "未找到可用的局域网 IPv4 地址。请先把电脑连接到 Wi-Fi 或以太网，再重试。",
      errorTls: "无法创建本机 HTTPS 证书。请检查 DSH 数据目录的写入权限后重试。",
      errorUpstream: "无法连接本机 DSH 服务。请确认 DSH 运行正常后重试。",
      errorGateway: "局域网网关启动失败。请检查端口占用或防火墙设置后重试。",
      errorQr: "二维码生成失败，请重试。",
      errorRateLimit: "生成操作过于频繁，请稍后再试。",
      errorTimeout: "请求超时，请确认 DSH 运行正常后重试。",
      errorInvalid: "配对结果无效或已过期，请重新生成。",
      errorNetwork: "无法连接插件 Host 接口，请确认插件已启用并刷新页面后重试。",
      errorUnknown: "生成失败，请稍后重试。",
    };

    /** English dictionary, checked complete against the Chinese key set. */
    const en = {
      buttonLabel: "Mobile QR",
      buttonTitle: "Generate a phone pairing link and QR code",
      buttonAriaLabel: "Mobile QR: Generate a phone pairing link and QR code",
      dialogTitle: "Use this computer from your phone",
      dialogIntro: "On the same local network, scan the code or copy the link. Each link pairs only one phone.",
      stageGenerating: "Preparing the local network gateway and pairing code…",
      qrAlt: "Phone pairing QR code",
      linkLabel: "Pairing link",
      copyLink: "Copy link",
      copied: "Copied",
      copyFailed: "Copy failed. Select the link and copy it manually.",
      regenerate: "Regenerate",
      retry: "Retry",
      close: "Close",
      readyAnnouncement: "Pairing link and QR code are ready. Scan the code or copy the link.",
      expiredAnnouncement: "QR code expired. The old link and QR code were cleared. Regenerate when you are ready.",
      remainingLabel: "Remaining",
      validUntilLabel: "Valid until",
      validityNote: "Regenerating immediately replaces the previous pairing code. The link and QR code are cleared on expiry.",
      networkNote: "The phone must be on the same trusted local network. Trust this computer's certificate the first time the HTTPS address opens.",
      expiredTitle: "QR code expired",
      expiredBody: "The old link and QR code were cleared for safety. Regenerate when you are ready.",
      errorDependency: "The plugin's Host half is not loaded. Make sure dsh-plugin-mobile-quick is enabled, then retry.",
      errorForbidden: "This page is not allowed to generate a pairing code. Use the signed-in DSH Desktop window.",
      errorNoNetwork: "No private LAN IPv4 address was found. Connect this computer to Wi-Fi or Ethernet, then retry.",
      errorTls: "A local HTTPS certificate could not be created. Check write access to the DSH data directory, then retry.",
      errorUpstream: "The local DSH service could not be reached. Make sure DSH is running, then retry.",
      errorGateway: "The LAN gateway could not start. Check port conflicts or firewall settings, then retry.",
      errorQr: "The QR code could not be generated. Try again.",
      errorRateLimit: "Too many requests. Wait a moment before generating another code.",
      errorTimeout: "The request timed out. Make sure DSH is running, then retry.",
      errorInvalid: "The pairing result was invalid or already expired. Generate a new one.",
      errorNetwork: "Could not reach the plugin's Host API. Make sure the plugin is enabled and reload the page, then retry.",
      errorUnknown: "Generation failed. Try again shortly.",
    };

    /** Error codes produced by the controller mapped to locale keys. */
    const ERROR_KEYS = Object.freeze({
      dependency_missing: "errorDependency",
      forbidden: "errorForbidden",
      no_lan_network: "errorNoNetwork",
      tls_failed: "errorTls",
      upstream_unavailable: "errorUpstream",
      upstream_auth_unavailable: "errorUpstream",
      gateway_failed: "errorGateway",
      qr_failed: "errorQr",
      rate_limited: "errorRateLimit",
      timeout: "errorTimeout",
      invalid_response: "errorInvalid",
      network: "errorNetwork",
      unknown: "errorUnknown",
    });

    /** Translate through the slot-supplied function with a local fallback. */
    function translatorFor(t) {
      if (typeof t === "function") {
        return (key) => {
          const value = t(key);
          return typeof value === "string" && value !== key ? value : zh[key] ?? en[key] ?? key;
        };
      }
      return (key) => zh[key] ?? en[key] ?? key;
    }

    //#endregion

    //#region pairing API adapter

    /** Expected, user-actionable failure categories. */
    class QuickError extends Error {
      constructor(code) {
        super(code);
        this.name = "QuickError";
        this.code = code;
      }
    }

    /** Convert an HTTP failure into a terse category the modal can explain. */
    function mapHttpError(status, detail) {
      if (status === 404) return new QuickError("dependency_missing");
      if (status === 401 || status === 403) return new QuickError("forbidden");
      if (status === 429) return new QuickError("rate_limited");
      if (detail === "no_lan_network") return new QuickError("no_lan_network");
      if (detail === "tls_failed") return new QuickError("tls_failed");
      if (detail === "upstream_unavailable" || detail === "upstream_auth_unavailable") {
        return new QuickError("upstream_unavailable");
      }
      if (detail === "gateway_failed") return new QuickError("gateway_failed");
      if (detail === "qr_failed") return new QuickError("qr_failed");
      return new QuickError("unknown");
    }

    /** Validate a JSON object response body, then map its HTTP error. */
    async function requestJson(runtime, path, init, timeoutMs = REQUEST_TIMEOUT_MS) {
      const upstream = init?.signal;
      if (upstream?.aborted) throw new QuickError("aborted");

      const controller = new AbortController();
      const abortFromUpstream = () => controller.abort();
      upstream?.addEventListener("abort", abortFromUpstream, { once: true });

      let timedOut = false;
      const timer = globalThis.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);

      try {
        const method = String(init?.method ?? "GET").toUpperCase();
        const response = await runtime.fetchImpl(path, {
          method,
          headers: {
            accept: "application/json",
            "content-type": "application/json",
          },
          credentials: "same-origin",
          signal: controller.signal,
          ...(init?.body === undefined ? {} : { body: init.body }),
        });

        const text = await response.text();
        let data = null;
        if (text.trim() !== "") {
          try {
            data = JSON.parse(text);
          } catch {
            if (response.ok) throw new QuickError("invalid_response");
          }
        }

        if (!response.ok) {
          const detail =
            data !== null && typeof data === "object" && typeof data.error === "string"
              ? data.error
              : `http_${String(response.status)}`;
          throw mapHttpError(response.status, detail);
        }
        if (data === null || typeof data !== "object" || Array.isArray(data)) {
          throw new QuickError("invalid_response");
        }
        return data;
      } catch (error) {
        if (error instanceof QuickError) throw error;
        if (upstream?.aborted) throw new QuickError("aborted");
        if (timedOut) throw new QuickError("timeout");
        throw new QuickError("network");
      } finally {
        globalThis.clearTimeout(timer);
        upstream?.removeEventListener("abort", abortFromUpstream);
      }
    }

    /** Validate the one response whose link, QR, and expiry are rendered. */
    function validatePairing(data, now) {
      if (data === null || typeof data !== "object") throw new QuickError("invalid_response");
      const { pairUrl, qrSvg, expiresAt } = data;
      if (
        typeof pairUrl !== "string" ||
        pairUrl.length === 0 ||
        pairUrl.length > 16384 ||
        typeof qrSvg !== "string" ||
        qrSvg.length > 1000000 ||
        !/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/iu.test(qrSvg) ||
        typeof expiresAt !== "number" ||
        !Number.isFinite(expiresAt) ||
        expiresAt <= now
      ) {
        throw new QuickError("invalid_response");
      }
      let parsed;
      try {
        parsed = new URL(pairUrl);
      } catch {
        throw new QuickError("invalid_response");
      }
      if (parsed.protocol !== "https:") {
        throw new QuickError("invalid_response");
      }
      return { pairUrl, qrSvg, expiresAt };
    }

    //#endregion

    //#region controller

    /** Closed snapshot contains no link, QR, or expiry material. */
    const CLOSED_STATE = Object.freeze({
      open: false,
      status: "closed",
      stage: "",
      link: "",
      qrSvg: "",
      expiresAt: 0,
      now: 0,
      copy: "idle",
      errorCode: "",
    });

    /**
     * Own all pairing material and side effects outside React.
     *
     * @param {object} [options] - test seams for fetch, clock, timers, and
     *   clipboard; omitted fields use browser globals.
     */
    function createController(options = {}) {
      const runtime = {
        fetchImpl: options.fetch ?? ((input, init) => globalThis.fetch(input, init)),
        now: options.now ?? (() => Date.now()),
        requestTimeoutMs: options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS,
        tickMs: options.tickMs ?? TICK_MS,
        copyFeedbackMs: options.copyFeedbackMs ?? COPY_FEEDBACK_MS,
        setTimeout: options.setTimeout ?? ((callback, delay) => globalThis.setTimeout(callback, delay)),
        clearTimeout: options.clearTimeout ?? ((id) => globalThis.clearTimeout(id)),
        setInterval: options.setInterval ?? ((callback, delay) => globalThis.setInterval(callback, delay)),
        clearInterval: options.clearInterval ?? ((id) => globalThis.clearInterval(id)),
        cancelPairing: options.cancelPairing ?? (async () => {}),
        writeClipboard:
          options.writeClipboard ??
          (async (text) => {
            if (typeof globalThis.navigator?.clipboard?.writeText !== "function") {
              throw new Error("clipboard_unavailable");
            }
            await globalThis.navigator.clipboard.writeText(text);
          }),
      };

      const listeners = new Set();
      let state = CLOSED_STATE;
      let disposed = false;
      let generation = 0;
      let pendingAbort = null;
      let expiryTimer = null;
      let copyTimer = null;

      function publish(next) {
        state = Object.freeze(next);
        for (const listener of [...listeners]) listener();
      }

      function subscribe(listener) {
        if (typeof listener !== "function" || disposed) return () => {};
        listeners.add(listener);
        return () => listeners.delete(listener);
      }

      function getSnapshot() {
        return state;
      }

      function stopExpiryTimer() {
        if (expiryTimer !== null) {
          runtime.clearInterval(expiryTimer);
          expiryTimer = null;
        }
      }

      function stopCopyTimer() {
        if (copyTimer !== null) {
          runtime.clearTimeout(copyTimer);
          copyTimer = null;
        }
      }

      function abortPending() {
        if (pendingAbort !== null) {
          const abort = pendingAbort;
          pendingAbort = null;
          abort.abort();
        }
      }

      function expire(current = runtime.now()) {
        stopExpiryTimer();
        stopCopyTimer();
        publish({
          ...CLOSED_STATE,
          open: true,
          status: "expired",
          now: current,
        });
      }

      function scheduleExpiryCheck(runId) {
        stopExpiryTimer();
        const tick = () => {
          if (disposed || runId !== generation || state.status !== "ready") {
            stopExpiryTimer();
            return;
          }
          const current = runtime.now();
          if (current >= state.expiresAt) {
            expire(current);
            return;
          }
          if (current !== state.now) publish({ ...state, now: current });
        };
        expiryTimer = runtime.setInterval(tick, runtime.tickMs);
      }

      function generate() {
        if (disposed) return undefined;
        generation += 1;
        const runId = generation;
        abortPending();
        stopExpiryTimer();
        stopCopyTimer();

        const abort = new AbortController();
        pendingAbort = abort;
        publish({
          ...CLOSED_STATE,
          open: true,
          status: "loading",
          stage: "generating",
          now: runtime.now(),
        });

        const current = () => !disposed && runId === generation;
        const run = (async () => {
          try {
            const pairing = await requestJson(
              runtime,
              API.open,
              { method: "POST", body: "{}", signal: abort.signal },
              runtime.requestTimeoutMs,
            );
            if (!current()) return;

            const checked = validatePairing(pairing, runtime.now());
            publish({
              open: true,
              status: "ready",
              stage: "",
              link: checked.pairUrl,
              qrSvg: checked.qrSvg,
              expiresAt: checked.expiresAt,
              now: runtime.now(),
              copy: "idle",
              errorCode: "",
            });
            scheduleExpiryCheck(runId);
          } catch (error) {
            if (!current()) return;
            if (error instanceof QuickError && error.code === "aborted") return;
            const code = error instanceof QuickError ? error.code : "unknown";
            publish({
              ...CLOSED_STATE,
              open: true,
              status: "error",
              now: runtime.now(),
              errorCode: code,
            });
          }
        })();
        return run.finally(() => {
          if (pendingAbort === abort) pendingAbort = null;
        });
      }

      function trigger() {
        if (disposed || state.open) return undefined;
        return generate();
      }

      function regenerate() {
        if (disposed) return undefined;
        return generate();
      }

      function close() {
        if (disposed) return;
        const wasOpen = state.open;
        generation += 1;
        abortPending();
        stopExpiryTimer();
        stopCopyTimer();
        if (state !== CLOSED_STATE) publish(CLOSED_STATE);
        if (wasOpen) {
          try {
            Promise.resolve(runtime.cancelPairing()).catch(() => {});
          } catch {
            // Cancellation is best-effort; server-side TTL still expires the code.
          }
        }
      }

      function copyLink() {
        if (disposed || state.status !== "ready" || state.link === "") return undefined;
        if (runtime.now() >= state.expiresAt) {
          expire(runtime.now());
          return undefined;
        }
        const runId = generation;
        const link = state.link;
        stopCopyTimer();
        if (state.copy !== "idle") publish({ ...state, copy: "idle" });

        let operation;
        try {
          operation = Promise.resolve(runtime.writeClipboard(link));
        } catch (error) {
          operation = Promise.reject(error);
        }
        return operation.then(
          () => {
            if (disposed || runId !== generation || state.status !== "ready" || state.link !== link) return;
            publish({ ...state, copy: "copied" });
            copyTimer = runtime.setTimeout(() => {
              copyTimer = null;
              if (disposed || runId !== generation || state.status !== "ready" || state.link !== link) return;
              if (state.copy === "copied") publish({ ...state, copy: "idle" });
            }, runtime.copyFeedbackMs);
          },
          () => {
            if (disposed || runId !== generation || state.status !== "ready" || state.link !== link) return;
            publish({ ...state, copy: "failed" });
          },
        );
      }

      function dispose() {
        if (disposed) return;
        generation += 1;
        disposed = true;
        abortPending();
        stopExpiryTimer();
        stopCopyTimer();
        state = CLOSED_STATE;
        listeners.clear();
      }

      return {
        subscribe,
        getSnapshot,
        trigger,
        regenerate,
        close,
        copyLink,
        dispose,
      };
    }

    //#endregion

    //#region formatting

    /** Countdown in m:ss, rounded up so 1 ms still reads as one second. */
    function formatDuration(milliseconds) {
      const total = Math.max(0, Math.ceil(milliseconds / 1000));
      const minutes = Math.floor(total / 60);
      const seconds = total % 60;
      return `${minutes}:${String(seconds).padStart(2, "0")}`;
    }

    /** Local clock label for the server-provided expiry timestamp. */
    function formatClock(timestamp) {
      const date = new Date(timestamp);
      const pad = (value) => String(value).padStart(2, "0");
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    }

    /** Render the server's SVG as an image without injecting markup. */
    function qrDataUri(svg) {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    }

    /** Locale key for the visible loading message and its live-region copy. */
    function stageKeyFor() {
      return "stageGenerating";
    }

    /**
     * Polite status copy for the persistent live region. It deliberately never
     * includes the link, token, or changing countdown.
     */
    function statusAnnouncement(state, translate) {
      if (state.status === "loading") return translate(stageKeyFor(state.stage));
      if (state.status === "ready") return translate("readyAnnouncement");
      if (state.status === "expired") return translate("expiredAnnouncement");
      return "";
    }

    //#endregion

    //#region styles

    const STYLES = `
.dmq-trigger{box-sizing:border-box;display:flex;align-items:center;justify-content:flex-start;gap:8px;flex:1.5 1 0;min-width:0;height:28px;margin:0;padding:0 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#606873);font-family:inherit;font-size:13px;font-weight:400;line-height:20px;cursor:pointer;overflow:hidden;white-space:nowrap;transition:background-color .12s ease,color .12s ease}
.dmq-trigger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,#16181d)}
.dmq-trigger:active:not(:disabled),.dmq-trigger[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-active,rgba(127,127,127,.18))}
.dmq-trigger:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#2563eb);outline-offset:-2px}
.dmq-trigger:disabled{cursor:wait;opacity:.58}
.dmq-trigger.is-icon{flex:none;justify-content:center;width:28px;min-width:28px;height:28px;margin:0;padding:0;gap:0;border-radius:8px}
.dmq-trigger-icon{display:block;flex:none;width:16px;height:16px}
.dmq-trigger-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dmq-layer{position:fixed;inset:0;z-index:1100;box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--dsw-alias-bg-mask-1,rgba(15,23,42,.48));pointer-events:auto}
.dmq-sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.dmq-panel{box-sizing:border-box;width:min(480px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;padding:22px 24px 24px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));border-radius:20px;background:var(--dsw-alias-bg-layer-2,#fff);color:var(--dsw-alias-label-primary,#16181d);box-shadow:0 24px 64px rgba(15,23,42,.28);font-family:system-ui,-apple-system,"Segoe UI",sans-serif;outline:none}
.dmq-header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
.dmq-title{margin:0;font-size:18px;font-weight:650;line-height:1.35;letter-spacing:-.01em}
.dmq-intro{margin:6px 0 0;color:var(--dsw-alias-label-secondary,#606873);font-size:13px;line-height:1.6}
.dmq-close{flex:none;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;margin:-4px -6px 0 0;padding:0;border:0;border-radius:9px;background:transparent;color:var(--dsw-alias-label-secondary,#606873);font:24px/1 system-ui;cursor:pointer}
.dmq-close:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,#16181d)}
.dmq-close:focus-visible,.dmq-btn:focus-visible,.dmq-link:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#2563eb);outline-offset:2px}
.dmq-body{margin-top:18px}
.dmq-loading{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;min-height:240px;padding:18px 8px;text-align:center}
.dmq-spinner{box-sizing:border-box;width:34px;height:34px;border:3px solid var(--dsw-alias-border-l2,rgba(127,127,127,.28));border-top-color:var(--dsw-alias-state-business-primary,#2563eb);border-radius:50%;animation:dmq-spin .8s linear infinite}
.dmq-loading-text{margin:0;color:var(--dsw-alias-label-secondary,#606873);font-size:13px;line-height:1.6}
@keyframes dmq-spin{to{transform:rotate(360deg)}}
.dmq-result{display:flex;flex-direction:column;gap:16px}
.dmq-qr-card{display:flex;flex-direction:column;align-items:center;gap:10px;padding:14px 14px 12px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.2));border-radius:16px;background:var(--dsw-alias-bg-layer-1,#f6f7f9)}
.dmq-qr-image{display:block;box-sizing:border-box;width:224px;max-width:100%;height:auto;aspect-ratio:1/1;padding:10px;border-radius:12px;background:#fff;image-rendering:auto}
.dmq-validity{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 12px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,#606873)}
.dmq-countdown{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;background:var(--dsw-alias-state-success-tertiary,rgba(37,99,235,.1));color:var(--dsw-alias-label-primary,#16181d);font-weight:600;font-variant-numeric:tabular-nums}
.dmq-field{display:flex;flex-direction:column;gap:7px}
.dmq-label{font-size:12px;font-weight:600;line-height:1.4;color:var(--dsw-alias-label-secondary,#606873)}
.dmq-link{box-sizing:border-box;display:block;width:100%;min-height:72px;margin:0;padding:10px 11px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));border-radius:10px;background:var(--dsw-alias-bg-layer-1,#f6f7f9);color:var(--dsw-alias-label-primary,#16181d);font:12px/1.55 ui-monospace,SFMono-Regular,Consolas,Menlo,monospace;word-break:break-all;resize:none;overflow:auto}
.dmq-link-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px}
.dmq-copy-status{flex:1 1 150px;min-width:0;min-height:18px;color:var(--dsw-alias-label-secondary,#606873);font-size:12px;line-height:1.5}
.dmq-copy-status.is-copied{color:var(--dsw-alias-state-success-primary,#18864b)}
.dmq-copy-status.is-failed{color:var(--dsw-alias-state-error-primary,#c53030)}
.dmq-link-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-left:auto}
.dmq-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-height:38px;padding:0 15px;border:1px solid transparent;border-radius:10px;font:600 13px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer;white-space:nowrap;touch-action:manipulation;transition:background-color .12s ease,border-color .12s ease,opacity .12s ease}
.dmq-btn:disabled{cursor:wait;opacity:.56}
.dmq-btn-primary{border-color:var(--dsw-alias-button-primary-fill,#2563eb);background:var(--dsw-alias-button-primary-fill,#2563eb);color:var(--dsw-alias-label-primary-foreground,#fff)}
.dmq-btn-primary:hover:not(:disabled){border-color:var(--dsw-alias-button-primary-hover,#1d4ed8);background:var(--dsw-alias-button-primary-hover,#1d4ed8)}
.dmq-btn-secondary{border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.32));background:transparent;color:var(--dsw-alias-label-primary,#16181d)}
.dmq-btn-secondary:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
.dmq-notes{margin:0;padding-left:18px;color:var(--dsw-alias-label-secondary,#606873);font-size:12px;line-height:1.65}
.dmq-notes li + li{margin-top:3px}
.dmq-state{display:flex;flex-direction:column;align-items:center;gap:8px;min-height:210px;justify-content:center;padding:16px 6px;text-align:center}
.dmq-state-mark{display:flex;align-items:center;justify-content:center;width:46px;height:46px;margin-bottom:4px;border-radius:50%;font:700 20px/1 system-ui;background:var(--dsw-alias-state-warn-tertiary,rgba(180,120,20,.14));color:var(--dsw-alias-state-warn-primary,#9a6500)}
.dmq-state-mark.is-error{background:var(--dsw-alias-state-error-tertiary,rgba(197,48,48,.12));color:var(--dsw-alias-state-error-primary,#c53030)}
.dmq-state-title{margin:0;font-size:16px;font-weight:650;line-height:1.4}
.dmq-state-body{margin:0;max-width:340px;color:var(--dsw-alias-label-secondary,#606873);font-size:13px;line-height:1.65}
.dmq-actions{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:12px}
@media (max-width:420px){.dmq-layer{padding:12px}.dmq-panel{padding:18px 16px 18px;border-radius:16px}.dmq-qr-image{width:204px}.dmq-link-actions{width:100%;margin-left:0}.dmq-link-actions .dmq-btn{flex:1 1 130px}}
@media (prefers-reduced-motion:reduce){.dmq-spinner{animation:none}.dmq-trigger,.dmq-btn{transition:none}}
`;

    //#endregion

    //#region components

    /** Compact phone-with-QR glyph used by the sidebar action. */
    function MobileQrIcon() {
      return h(
        "svg",
        {
          className: "dmq-trigger-icon",
          viewBox: "0 0 18 18",
          width: 16,
          height: 16,
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.25,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": true,
          focusable: "false",
        },
        h("rect", { x: 4, y: 1.75, width: 10, height: 14.5, rx: 2.2 }),
        h("path", { d: "M7 13.25h4" }),
        h("path", { d: "M6.75 4.5h1.5v1.5h-1.5zM9.75 4.5h1.5v1.5h-1.5zM6.75 7.5h1.5v1.5h-1.5z" }),
        h("path", { d: "M9.75 7.5h1.5v1.5h-1.5zM9.75 10.25h1.5v1h-1.5z" }),
      );
    }

    /** Sidebar footer action: the only way to open a pairing window. */
    function QuickTrigger(props) {
      const { wide, t, controller } = props;
      const translate = translatorFor(t);
      const summary = React.useSyncExternalStore(
        controller.subscribe,
        () => {
          const snapshot = controller.getSnapshot();
          if (!snapshot.open) return "closed";
          return snapshot.status === "loading" ? "open-loading" : "open";
        },
        () => "closed",
      );
      const open = summary !== "closed";
      const loading = summary === "open-loading";
      return h(
        "button",
        {
          type: "button",
          className: `dmq-trigger${wide === false ? " is-icon" : ""}`,
          "data-mobile-quick-trigger": "",
          "aria-label": translate(wide === false ? "buttonTitle" : "buttonAriaLabel"),
          "aria-haspopup": "dialog",
          "aria-expanded": open,
          title: translate("buttonTitle"),
          disabled: loading,
          onClick: () => controller.trigger(),
        },
        h(MobileQrIcon),
        wide === false ? null : h("span", { className: "dmq-trigger-label" }, translate("buttonLabel")),
      );
    }

    /** Focusable controls inside the modal, in document order. */
    function modalFocusables(dialog) {
      if (!dialog) return [];
      return Array.from(
        dialog.querySelectorAll(
          'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getAttribute("aria-hidden") !== "true");
    }

    /** Result modal, rendered through the frame-wide `shell.overlay` slot. */
    function QuickOverlay(props) {
      const { t, controller } = props;
      const translate = translatorFor(t);
      const state = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
      const dialogRef = React.useRef(null);
      const open = state.open;

      React.useEffect(() => {
        if (!open) return undefined;
        const dialog = dialogRef.current;
        const previous = document.activeElement;
        if (dialog && typeof dialog.focus === "function") dialog.focus();

        const onKeyDown = (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            controller.close();
            return;
          }
          if (event.key !== "Tab") return;
          const focusables = modalFocusables(dialog);
          if (focusables.length === 0) {
            event.preventDefault();
            dialog?.focus();
            return;
          }
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          const active = document.activeElement;
          if (!dialog?.contains(active)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
          } else if (event.shiftKey && (active === first || active === dialog)) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && active === last) {
            event.preventDefault();
            first.focus();
          }
        };
        document.addEventListener("keydown", onKeyDown);
        return () => {
          document.removeEventListener("keydown", onKeyDown);
          if (previous && typeof previous.focus === "function" && previous.isConnected) previous.focus();
        };
      }, [open, controller]);

      React.useEffect(() => {
        if (!open) return;
        const dialog = dialogRef.current;
        if (dialog && !dialog.contains(document.activeElement)) dialog.focus();
      }, [open, state.status]);

      if (!open) return null;

      const closeButton = h(
        "button",
        {
          type: "button",
          className: "dmq-close",
          "data-dmq-close": "",
          "aria-label": translate("close"),
          title: translate("close"),
          onClick: () => controller.close(),
        },
        "×",
      );

      let body;
      if (state.status === "loading") {
        body = h(
          "div",
          { className: "dmq-loading" },
          h("span", { className: "dmq-spinner", "aria-hidden": true }),
          h("p", { className: "dmq-loading-text" }, translate(stageKeyFor(state.stage))),
        );
      } else if (state.status === "error") {
        const errorKey = ERROR_KEYS[state.errorCode] ?? "errorUnknown";
        body = h(
          "div",
          { className: "dmq-state", role: "alert" },
          h("span", { className: "dmq-state-mark is-error", "aria-hidden": true }, "!"),
          h("p", { className: "dmq-state-body" }, translate(errorKey)),
          h(
            "div",
            { className: "dmq-actions" },
            h(
              "button",
              { type: "button", className: "dmq-btn dmq-btn-secondary", onClick: () => controller.close() },
              translate("close"),
            ),
            h(
              "button",
              { type: "button", className: "dmq-btn dmq-btn-primary", onClick: () => controller.regenerate() },
              translate("retry"),
            ),
          ),
        );
      } else if (state.status === "expired") {
        body = h(
          "div",
          { className: "dmq-state" },
          h("span", { className: "dmq-state-mark", "aria-hidden": true }, "⌛"),
          h("h3", { className: "dmq-state-title" }, translate("expiredTitle")),
          h("p", { className: "dmq-state-body" }, translate("expiredBody")),
          h(
            "div",
            { className: "dmq-actions" },
            h(
              "button",
              { type: "button", className: "dmq-btn dmq-btn-secondary", onClick: () => controller.close() },
              translate("close"),
            ),
            h(
              "button",
              { type: "button", className: "dmq-btn dmq-btn-primary", onClick: () => controller.regenerate() },
              translate("regenerate"),
            ),
          ),
        );
      } else if (state.status === "ready") {
        const remainingMs = Math.max(0, state.expiresAt - state.now);
        const copyNotice =
          state.copy === "copied"
            ? translate("copied")
            : state.copy === "failed"
              ? translate("copyFailed")
              : "\u00A0";
        body = h(
          "div",
          { className: "dmq-result" },
          h(
            "div",
            { className: "dmq-qr-card" },
            h("img", {
              className: "dmq-qr-image",
              src: qrDataUri(state.qrSvg),
              alt: translate("qrAlt"),
              width: 224,
              height: 224,
              decoding: "sync",
            }),
            h(
              "div",
              { className: "dmq-validity" },
              h(
                "span",
                { className: "dmq-countdown" },
                `${translate("remainingLabel")} ${formatDuration(remainingMs)}`,
              ),
              h("span", null, `${translate("validUntilLabel")} ${formatClock(state.expiresAt)}`),
            ),
          ),
          h(
            "div",
            { className: "dmq-field" },
            h("label", { className: "dmq-label", htmlFor: "dmq-pair-link" }, translate("linkLabel")),
            h("textarea", {
              id: "dmq-pair-link",
              className: "dmq-link",
              "data-dmq-link": "",
              readOnly: true,
              rows: 3,
              value: state.link,
              "aria-label": translate("linkLabel"),
              onFocus: (event) => event.currentTarget.select(),
            }),
            h(
              "div",
              { className: "dmq-link-row" },
              h(
                "span",
                {
                  className: `dmq-copy-status${state.copy === "copied" ? " is-copied" : state.copy === "failed" ? " is-failed" : ""}`,
                  role: "status",
                  "aria-live": "polite",
                },
                copyNotice,
              ),
              h(
                "div",
                { className: "dmq-link-actions" },
                h(
                  "button",
                  {
                    type: "button",
                    className: "dmq-btn dmq-btn-secondary",
                    "data-dmq-regenerate": "",
                    onClick: () => controller.regenerate(),
                  },
                  translate("regenerate"),
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "dmq-btn dmq-btn-primary",
                    "data-dmq-copy": "",
                    onClick: () => controller.copyLink(),
                  },
                  translate(state.copy === "copied" ? "copied" : "copyLink"),
                ),
              ),
            ),
          ),
          h(
            "ul",
            { className: "dmq-notes" },
            h("li", null, translate("validityNote")),
            h("li", null, translate("networkNote")),
          ),
        );
      }

      return createPortal(
        h(
          "div",
          {
            className: "dmq-layer",
            onMouseDown: (event) => {
              if (event.target === event.currentTarget) controller.close();
            },
          },
          h(
            "section",
            {
              ref: dialogRef,
              className: "dmq-panel",
              role: "dialog",
              "aria-modal": "true",
              "aria-labelledby": "dmq-title",
              "aria-describedby": "dmq-intro",
              tabIndex: -1,
            },
            h(
              "header",
              { className: "dmq-header" },
              h(
                "div",
                null,
                h("h2", { id: "dmq-title", className: "dmq-title" }, translate("dialogTitle")),
                h("p", { id: "dmq-intro", className: "dmq-intro" }, translate("dialogIntro")),
              ),
              closeButton,
            ),
            h("div", { className: "dmq-body" }, body),
            h(
              "div",
              {
                className: "dmq-sr-only",
                role: "status",
                "aria-live": "polite",
                "aria-atomic": "true",
                "data-dmq-announcer": "",
              },
              statusAnnouncement(state, translate),
            ),
          ),
        ),
        document.body,
      );
    }

    //#endregion

    //#region plugin

    /** Client services used by this browser half. */
    const inject = ["slots", "locale"];

    /** Register locale copy, owned styles, the controller, and both slots. */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "mobile-quick: dictionaries");

      ctx.effect(() => {
        if (typeof document === "undefined" || !document.head) return () => {};
        const style = document.createElement("style");
        style.setAttribute("data-mobile-quick-style", "");
        style.textContent = STYLES;
        document.head.appendChild(style);
        return () => style.remove();
      }, "mobile-quick: styles");

      const controller = createController({
        fetch: (input, init) => window.fetch(input, init),
        cancelPairing: async () => {
          await window.fetch(API.cancel, {
            method: "POST",
            headers: {
              accept: "application/json",
              "content-type": "application/json",
            },
            credentials: "same-origin",
            body: "{}",
          });
        },
        writeClipboard: async (text) => {
          if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
            throw new Error("clipboard_unavailable");
          }
          await navigator.clipboard.writeText(text);
        },
      });
      ctx.effect(() => () => controller.dispose(), "mobile-quick: controller");

      ctx.slots.inject("sidebar.footer.action", () =>
        ctx.slots.register(
          {
            name: "sidebar.footer.action",
            id: "mobile-quick",
            order: 30,
            locale: NS,
            inject: () => ({ controller }),
          },
          QuickTrigger,
        ),
      );

      ctx.slots.inject("shell.overlay", () =>
        ctx.slots.register(
          {
            name: "shell.overlay",
            id: "mobile-quick.overlay",
            order: 30,
            locale: NS,
            inject: () => ({ controller }),
          },
          QuickOverlay,
        ),
      );
    }

    //#endregion

    return {
      inject,
      apply,
      __internals: {
        NS,
        API,
        STYLES,
        zh,
        en,
        ERROR_KEYS,
        QuickError,
        mapHttpError,
        requestJson,
        validatePairing,
        CLOSED_STATE,
        createController,
        formatDuration,
        formatClock,
        qrDataUri,
        stageKeyFor,
        statusAnnouncement,
        QuickTrigger,
        QuickOverlay,
      },
    };
  },
});
