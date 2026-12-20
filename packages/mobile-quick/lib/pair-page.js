/**
 * Static browser pairing page served over the gateway's HTTPS listener.
 *
 * The pairing token arrives only in the URL fragment, is removed from the
 * address bar before the request, and is sent once as JSON. The page has no
 * third-party assets and is served under a restrictive CSP.
 */

export const PAIR_PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export const PAIR_PAGE_JS = `(() => {
  "use strict";
  const status = document.getElementById("status");
  const setStatus = (text, state) => {
    status.textContent = text;
    status.dataset.state = state;
  };
  let token = "";
  try {
    const params = new URLSearchParams(location.hash.slice(1));
    token = params.get("token") || "";
  } catch {}
  try {
    history.replaceState(null, "", location.pathname + location.search);
  } catch {}
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    setStatus("配对链接不完整。请在电脑上点击「手机扫码」获取新的链接或二维码。", "error");
    return;
  }
  (async () => {
    setStatus("正在完成配对…", "pending");
    try {
      const response = await fetch("/mobile-access/auth/pair", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token })
      });
      token = "";
      if (response.status === 201) {
        setStatus("配对成功，正在进入…", "ok");
        location.replace("/");
        return;
      }
      if (response.status === 429) {
        setStatus("尝试次数过多，请稍后再试，并在电脑上重新生成二维码。", "error");
        return;
      }
      if (response.status === 401) {
        setStatus("配对链接已失效或已被使用。请在电脑上重新生成二维码。", "error");
        return;
      }
      setStatus("配对失败。请确认手机与电脑在同一局域网，然后重试。", "error");
    } catch {
      setStatus("无法连接电脑。请确认手机与电脑在同一局域网，然后重试。", "error");
    }
  })();
})();`;

export const PAIR_PAGE_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="referrer" content="no-referrer">
<title>配对 DSH 手机访问</title>
<style>
:root{color-scheme:light dark;--bg:#eef2f4;--card:#fff;--text:#17201d;--muted:#5d6b66;--line:#dce4e1;--accent:#2f6f5e;--ok:#1c7a58;--err:#b52f3d}
@media (prefers-color-scheme:dark){:root{--bg:#0b1110;--card:#151d1b;--text:#ecf3ef;--muted:#9caca5;--line:#273431;--accent:#7fc2ae;--ok:#70d0a9;--err:#ff8e9b}}
*,*::before,*::after{box-sizing:border-box}
html,body{min-height:100%}
body{margin:0;min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:calc(20px + env(safe-area-inset-top,0px)) calc(16px + env(safe-area-inset-right,0px)) calc(20px + env(safe-area-inset-bottom,0px)) calc(16px + env(safe-area-inset-left,0px));background:var(--bg);color:var(--text);font:16px/1.6 system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;-webkit-text-size-adjust:100%}
main{width:min(420px,100%);padding:30px 24px 28px;border:1px solid var(--line);border-radius:22px;background:var(--card);box-shadow:0 20px 50px -32px #0f1a1680;text-align:center}
.mark{display:inline-flex;align-items:center;justify-content:center;width:52px;height:52px;margin-bottom:14px;border-radius:16px;background:var(--accent);color:var(--card);font-weight:750;letter-spacing:-.03em}
h1{margin:0 0 12px;font-size:22px;line-height:1.3;letter-spacing:-.01em}
#status{min-height:52px;margin:0;color:var(--muted);font-size:15px;overflow-wrap:anywhere}
#status[data-state="ok"]{color:var(--ok)}
#status[data-state="error"]{color:var(--err)}
.note{margin:18px 0 0;padding-top:15px;border-top:1px solid var(--line);color:var(--muted);font-size:13px;line-height:1.65}
</style>
</head>
<body>
<main>
<div class="mark" aria-hidden="true">DSH</div>
<h1>连接这台电脑</h1>
<p id="status" role="status" aria-live="polite">正在完成配对…</p>
<p class="note">配对后，这台手机可在当前局域网内使用电脑上的 DeepSeek Harness。关掉这个页面不会断开连接。</p>
</main>
<script src="/mobile-access/pair.js" defer></script>
</body>
</html>`;
