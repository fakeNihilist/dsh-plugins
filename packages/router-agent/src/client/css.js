/** Theme-aware styles. The panel uses the app's --dsw-* aliases with safe fallbacks. */
export const CSS = `
.dra {
  --dra-bg: var(--dsw-alias-bg-module-platform, #f5f6f7);
  --dra-layer: var(--dsw-alias-bg-layer-2, #ffffff);
  --dra-layer-3: var(--dsw-alias-bg-layer-1, #ffffff);
  --dra-border: var(--dsw-alias-border-l2, rgba(15,17,21,.10));
  --dra-border-strong: var(--dsw-alias-border-l3, rgba(15,17,21,.16));
  --dra-text: var(--dsw-alias-label-primary, #0f1115);
  --dra-text-2: var(--dsw-alias-label-secondary, #61666b);
  --dra-text-3: var(--dsw-alias-label-tertiary, #81858c);
  --dra-accent: var(--dsw-alias-state-business-primary, #4176e6);
  --dra-accent-soft: color-mix(in srgb, var(--dra-accent) 16%, transparent);
  --dra-warn: var(--dsw-alias-state-warn-primary, #f59e0b);
  --dra-error: var(--dsw-alias-state-error-primary, #ec1313);
  --dra-ok: var(--dsw-alias-state-success-primary, #22c55e);
  --dra-shadow: 0 10px 30px rgba(0,0,0,.14), 0 2px 6px rgba(0,0,0,.06);
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  color: var(--dra-text);
  background: var(--dra-bg);
  font-family: var(--dsw-font-family, ui-sans-serif, system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
  font-size: 13px;
  container-type: inline-size;
  color-scheme: inherit;
  --dra-node-w: 248px;
  --dra-node-h: 88px;
  --dra-composer-input-height: 88px;
}

.dra *, .dra *::before, .dra *::after { box-sizing: border-box; }
.dra button, .dra input, .dra textarea, .dra select { font: inherit; }
.dra button { cursor: pointer; }
.dra button:disabled { cursor: not-allowed; opacity: .45; }

/* Base motion for every interactive control. Later class rules may extend the
   property list; :where() keeps this fallback below their specificity. */
.dra :where(button, a, label, input, textarea, select) {
  transition: background-color .15s ease, border-color .15s ease, color .15s ease,
    box-shadow .15s ease, opacity .15s ease;
}
.dra-check, .dra-check-row, .dra-list-row, .dra-workspace-head, .dra-var-tag,
.dra-select-option {
  transition: background-color .15s ease, border-color .15s ease, color .15s ease,
    box-shadow .15s ease, opacity .15s ease;
}

.dra-header {
  position: relative;
  z-index: 6;
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
  min-height: 50px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--dra-border);
  background: color-mix(in srgb, var(--dra-bg) 88%, transparent);
  backdrop-filter: blur(10px);
}
.dra-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 650;
  font-size: 15px;
  letter-spacing: .1px;
  white-space: nowrap;
}
.dra-brand svg { color: var(--dra-accent); }
.dra-header .dra-project {
  display: flex;
  align-items: center;
  min-width: 0;
  max-width: 320px;
  flex: 0 0 auto;
}
.dra-project .dra-select-trigger {
  height: 30px;
  padding: 0 27px 0 10px;
  border-radius: 9px;
  background: var(--dra-layer);
  font-size: 13px;
  font-weight: 550;
}
.dra-project .dra-select-value { max-width: 250px; }
.dra-search {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 1 1 auto;
  max-width: 360px;
  min-width: 120px;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--dra-border);
  border-radius: 9px;
  background: var(--dra-layer);
  color: var(--dra-text-3);
  transition: border-color .15s, box-shadow .15s;
}
.dra-search:focus-within {
  border-color: color-mix(in srgb, var(--dra-accent) 55%, var(--dra-border));
  box-shadow: 0 0 0 3px var(--dra-accent-soft);
}
.dra-search input {
  flex: 1 1 auto;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--dra-text);
  font-size: 13px;
}
.dra-search input::placeholder { color: var(--dra-text-3); }
.dra-head-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
}
.dra-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dra-text-2);
  transition: background-color .15s ease, color .15s ease, box-shadow .15s ease;
}
.dra-icon-btn:hover { background: color-mix(in srgb, var(--dra-text) 7%, transparent); color: var(--dra-text); }
.dra-icon-btn[data-active="true"] { color: var(--dra-accent); background: var(--dra-accent-soft); }

.dra-body {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}
.dra-stage {
  position: absolute;
  inset: 0;
  z-index: 0;
  transform-origin: center;
  animation: dra-stage-in .28s cubic-bezier(.22,.8,.3,1);
  transition: opacity .2s ease, transform .24s ease, filter .2s ease;
}
.dra-stage[data-switching="true"] {
  opacity: .16;
  filter: blur(1.5px);
  transform: scale(.985);
  pointer-events: none;
}
.dra-project-transition {
  position: absolute;
  z-index: 3;
  top: 0;
  right: 0;
  left: 0;
  bottom: calc(var(--dra-composer-top, 0px) + 8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  animation: dra-transition-fade-in .16s ease-out;
}
.dra-project-transition-card {
  display: flex;
  flex-direction: column;
  gap: 11px;
  width: min(330px, calc(100% - 8px));
  padding: 16px 18px 15px;
  border: 1px solid var(--dra-border);
  border-radius: 14px;
  background: color-mix(in srgb, var(--dra-layer) 94%, var(--dra-bg));
  box-shadow: 0 8px 26px rgba(0,0,0,.10);
  animation: dra-transition-card-in .22s cubic-bezier(.22,.8,.3,1);
}
.dra-project-transition-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  color: var(--dra-text-2);
  font-size: 12.5px;
  line-height: 1.4;
}
.dra-project-transition-line .dra-spin { flex: 0 0 auto; margin-right: 3px; }
.dra-project-transition-line strong {
  min-width: 0;
  overflow: hidden;
  color: var(--dra-text);
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dra-project-transition-track {
  display: block;
  height: 3px;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dra-accent) 16%, var(--dra-border));
}
.dra-project-transition-track i {
  display: block;
  width: 42%;
  height: 100%;
  border-radius: inherit;
  background: var(--dra-accent);
  animation: dra-project-sweep 1.1s ease-in-out infinite alternate;
}
@keyframes dra-stage-in {
  from { opacity: 0; transform: translateY(6px) scale(.992); }
  to { opacity: 1; transform: none; }
}
@keyframes dra-transition-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes dra-transition-card-in {
  from { opacity: 0; transform: translateY(5px) scale(.98); }
  to { opacity: 1; transform: none; }
}
@keyframes dra-project-sweep {
  from { transform: translateX(0); }
  to { transform: translateX(140%); }
}
.dra-canvas {
  position: absolute;
  inset: 0;
  overflow: hidden;
  cursor: grab;
  background-color: var(--dra-bg);
  background-image: radial-gradient(circle at center, color-mix(in srgb, var(--dra-text-3) 20%, transparent) 0.8px, transparent 0.9px);
  background-size: 22px 22px;
  touch-action: none;
}
.dra-canvas[data-panning="true"] { cursor: grabbing; }
.dra-world {
  position: absolute;
  left: 0;
  top: 0;
  width: 0;
  height: 0;
  transform-origin: 0 0;
  will-change: transform;
}
.dra-edges {
  position: absolute;
  left: 0;
  top: 0;
  overflow: visible;
  pointer-events: none;
}
.dra-edge {
  fill: none;
  stroke: color-mix(in srgb, var(--dra-accent) 62%, var(--dra-border-strong));
  stroke-width: 1.6;
  opacity: .78;
}
.dra-edge.dim { opacity: .18; }
.dra-edge[data-dim="true"] { opacity: .18; }
.dra-edge[data-kind="turn"] {
  stroke: color-mix(in srgb, var(--dra-accent) 42%, var(--dra-border));
  stroke-width: 1.4;
  opacity: .72;
}
.dra-edge[data-kind="turn"][data-dim="true"] { opacity: .18; }
.dra-node {
  position: absolute;
  width: var(--dra-node-w);
  min-height: var(--dra-node-h);
  padding: 11px 12px 10px;
  border: 1px solid var(--dra-border);
  border-radius: 12px;
  background: var(--dra-layer);
  box-shadow: 0 1px 3px rgba(0,0,0,.05);
  cursor: grab;
  touch-action: none;
  transition: border-color .15s, box-shadow .15s, opacity .18s, transform .18s;
  user-select: none;
  display: flex;
  flex-direction: column;
}
.dra-node[data-blocked="true"] {
  border-style: dashed;
  border-color: color-mix(in srgb, var(--dra-text-3) 58%, var(--dra-border));
}
.dra-node:hover {
  border-color: var(--dra-border-strong);
  box-shadow: 0 3px 10px rgba(0,0,0,.09);
}
.dra-node[data-selected="true"] {
  border-color: color-mix(in srgb, var(--dra-accent) 70%, var(--dra-border));
  box-shadow: 0 0 0 2px var(--dra-accent-soft);
}
.dra-node[data-pending="true"] {
  border-style: dashed;
  border-color: color-mix(in srgb, var(--dra-warn) 75%, var(--dra-border));
}
.dra-node[data-new="true"] { animation: dra-flash 1.2s ease-out 2; }
.dra-node[data-dim="true"] { opacity: .32; }
.dra-node[data-stopped="true"] { opacity: .68; }
.dra-node[data-dragging="true"] {
  z-index: 3;
  cursor: grabbing;
  border-color: color-mix(in srgb, var(--dra-accent) 58%, var(--dra-border));
  box-shadow: 0 8px 20px rgba(0,0,0,.14);
  transition: none;
}
.dra-node[data-compacting="true"],
.dra-node[data-compacting="true"]:hover {
  cursor: progress;
  border-color: color-mix(in srgb, var(--dra-accent) 45%, var(--dra-border));
  box-shadow: 0 1px 3px rgba(0,0,0,.05);
}
.dra-node[data-compacting="true"][data-selected="true"],
.dra-node[data-compacting="true"][data-selected="true"]:hover {
  border-color: color-mix(in srgb, var(--dra-accent) 55%, var(--dra-border));
  box-shadow: 0 0 0 2px var(--dra-accent-soft);
}
@keyframes dra-flash {
  0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--dra-ok) 55%, transparent); }
  70% { box-shadow: 0 0 0 7px color-mix(in srgb, var(--dra-ok) 0%, transparent); }
  100% { box-shadow: 0 1px 3px rgba(0,0,0,.05); }
}
.dra-node-top { display: flex; align-items: flex-start; gap: 8px; }
.dra-node-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.35;
  letter-spacing: .1px;
}
.dra-node-loading {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 1px;
  color: var(--dra-accent);
  font-size: 11.5px;
  font-weight: 550;
  white-space: nowrap;
}
.dra-node-dot {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--dra-ok);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dra-ok) 14%, transparent);
}
.dra-node[data-running="true"] .dra-node-dot { background: var(--dra-accent); box-shadow: 0 0 0 3px var(--dra-accent-soft); }
.dra-node-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: auto;
  padding-top: 7px;
  color: var(--dra-text-3);
  font-size: 12px;
  white-space: nowrap;
}
.dra-node-meta .dra-spacer { flex: 1 1 auto; }
.dra-ctx {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.dra-ctx-bar {
  position: relative;
  width: 42px;
  height: 2px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--dra-text-3) 24%, transparent);
  overflow: hidden;
}
.dra-ctx-bar > i {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: 2px;
  background: var(--dra-ok);
}
.dra-ctx[data-level="warn"] .dra-ctx-bar > i,
.dra-ctx-bar[data-level="warn"] > i { background: var(--dra-warn); }
.dra-ctx[data-level="high"] .dra-ctx-bar > i,
.dra-ctx-bar[data-level="high"] > i { background: var(--dra-error); }
.dra-ctx-text { font-size: 11.5px; color: var(--dra-text-2); font-variant-numeric: tabular-nums; }
.dra-ring {
  display: inline-flex;
  width: 18px;
  height: 18px;
  align-items: center;
  justify-content: center;
}
.dra-ring svg { display: block; }
.dra-ring-track {
  fill: none;
  stroke: color-mix(in srgb, var(--dra-text-3) 30%, transparent);
  stroke-width: 2.6;
}
.dra-ring-fill {
  fill: none;
  stroke: var(--dra-ok);
  stroke-width: 2.6;
  stroke-linecap: round;
  transition: stroke-dashoffset .3s ease;
}
.dra-ring[data-level="warn"] .dra-ring-fill { stroke: var(--dra-warn); }
.dra-ring[data-level="high"] .dra-ring-fill { stroke: var(--dra-error); }
.dra-ring[data-known="false"] { opacity: .48; }

.dra-detail {
  position: absolute;
  z-index: 4;
  top: 12px;
  right: 12px;
  width: 302px;
  max-height: calc(100% - 24px);
  overflow: auto;
  padding: 14px;
  border: 1px solid var(--dra-border-strong);
  border-radius: 14px;
  background: color-mix(in srgb, var(--dra-layer) 94%, var(--dra-bg));
  box-shadow: var(--dra-shadow);
  backdrop-filter: blur(12px);
}
.dra-detail-head { display: flex; align-items: flex-start; gap: 8px; }
.dra-detail-title { flex: 1 1 auto; font-size: 14.5px; font-weight: 650; line-height: 1.35; }
.dra-detail-meta { margin-top: 5px; color: var(--dra-text-3); font-size: 12px; }
.dra-detail-blocked {
  display: inline-flex;
  align-items: center;
  margin-top: 8px;
  padding: 3px 8px;
  border: 1px dashed color-mix(in srgb, var(--dra-warn) 62%, var(--dra-border));
  border-radius: 6px;
  background: color-mix(in srgb, var(--dra-warn) 8%, transparent);
  color: color-mix(in srgb, var(--dra-warn) 78%, var(--dra-text));
  font-size: 11.5px;
  font-weight: 600;
}
.dra-detail-section { margin-top: 13px; padding-top: 12px; border-top: 1px solid var(--dra-border); }
.dra-detail-label { color: var(--dra-text-3); font-size: 11.5px; font-weight: 600; letter-spacing: .4px; text-transform: uppercase; }
.dra-detail-row { display: flex; align-items: center; gap: 8px; margin-top: 7px; }
.dra-detail-row .dra-grow { flex: 1 1 auto; min-width: 0; }

/* Canvas turn chain nodes: compact read-only boxes with a badge, label and time. */
.dra-turn {
  position: absolute;
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  padding: 7px 10px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: var(--dra-layer);
  box-shadow: 0 1px 2px rgba(0,0,0,.05);
  cursor: pointer;
  transition: border-color .15s ease, box-shadow .15s ease, background-color .15s ease, opacity .18s ease;
  user-select: none;
}
.dra-turn:hover {
  border-color: var(--dra-border);
  box-shadow: 0 2px 6px rgba(0,0,0,.07);
}
.dra-turn:focus-visible {
  outline: none;
  border-color: var(--dra-accent);
  box-shadow: 0 0 0 2px var(--dra-accent-soft);
}
.dra-turn[data-active="true"] {
  border-color: color-mix(in srgb, var(--dra-accent) 72%, var(--dra-border));
  background: color-mix(in srgb, var(--dra-accent) 8%, var(--dra-layer));
  box-shadow: 0 0 0 2px var(--dra-accent-soft);
}
.dra-turn[data-dim="true"] { opacity: .32; }
.dra-turn[data-locked="true"],
.dra-turn[data-locked="true"]:hover {
  cursor: progress;
  opacity: .55;
  border-color: var(--dra-border);
  box-shadow: none;
}
.dra-turn-badge {
  flex: 0 0 auto;
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--dra-layer-3);
  color: var(--dra-text-2);
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.dra-turn[data-active="true"] .dra-turn-badge {
  background: var(--dra-accent-soft);
  color: var(--dra-accent);
}
.dra-turn-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dra-text);
  font-size: 12px;
  font-weight: 500;
}
.dra-turn-time {
  flex: 0 0 auto;
  color: var(--dra-text-3);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dra-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--dra-border);
  border-radius: 8px;
  background: var(--dra-layer-3);
  color: var(--dra-text);
  font-size: 12.5px;
  font-weight: 550;
  white-space: nowrap;
  transition: background-color .15s ease, border-color .15s ease, color .15s ease,
    box-shadow .15s ease, filter .15s ease, opacity .15s ease;
}
.dra-btn:hover { border-color: var(--dra-border-strong); }
.dra-btn-primary {
  border-color: color-mix(in srgb, var(--dra-accent) 70%, var(--dra-border));
  background: var(--dra-accent);
  color: var(--dsw-alias-label-primary-foreground, #fff);
}
.dra-btn-primary:hover { filter: brightness(1.06); }
.dra-btn-danger { color: var(--dra-error); border-color: color-mix(in srgb, var(--dra-error) 40%, var(--dra-border)); background: transparent; }
.dra-btn-ghost { border-color: transparent; background: transparent; color: var(--dra-text-2); }
.dra-btn-ghost:hover { border-color: transparent; background: transparent; color: var(--dra-text); }
.dra-btn-sm { height: 26px; padding: 0 9px; font-size: 12px; border-radius: 7px; }

/* Custom dropdown: the closed trigger and the open list share one type scale
   and theme, unlike the OS-drawn native <select> popup. */
.dra-select {
  position: relative;
  display: inline-flex;
  min-width: 0;
  max-width: 100%;
  vertical-align: middle;
}
.dra-select-trigger {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 100%;
  min-width: 0;
  height: 30px;
  padding: 0 27px 0 10px;
  border: 1px solid var(--dra-border);
  border-radius: 8px;
  background: var(--dra-layer-3);
  color: var(--dra-text);
  font-size: 13px;
  line-height: 1;
  text-align: left;
  white-space: nowrap;
  transition: border-color .15s, box-shadow .15s, background .15s;
}
.dra-select-trigger:hover { border-color: var(--dra-border-strong); }
.dra-select-trigger:focus-visible {
  outline: 0;
  border-color: color-mix(in srgb, var(--dra-accent) 55%, var(--dra-border));
  box-shadow: 0 0 0 3px var(--dra-accent-soft);
}
.dra-select-trigger[aria-expanded="true"] {
  border-color: color-mix(in srgb, var(--dra-accent) 55%, var(--dra-border));
  box-shadow: 0 0 0 3px var(--dra-accent-soft);
}
.dra-select-trigger:disabled { opacity: .5; cursor: not-allowed; }
.dra-select-value {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dra-caret {
  position: absolute;
  right: 9px;
  top: 50%;
  width: 10px;
  height: 10px;
  color: var(--dra-text-3);
  transform: translateY(-50%);
  transition: transform .15s, color .15s;
  pointer-events: none;
}
.dra-select-trigger[aria-expanded="true"] .dra-caret {
  color: var(--dra-text-2);
  transform: translateY(-50%) rotate(180deg);
}
.dra-select-pop {
  position: absolute;
  z-index: 45;
  padding: 4px;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--dra-border-strong);
  border-radius: 10px;
  background: var(--dra-layer);
  box-shadow: var(--dra-shadow);
  animation: dra-pop-in .12s ease-out;
}
@keyframes dra-pop-in {
  from { opacity: 0; transform: translateY(-3px); }
  to { opacity: 1; transform: none; }
}
.dra-select-group {
  padding: 6px 8px 3px;
  color: var(--dra-text-3);
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: .2px;
}
.dra-select-option {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  padding: 5px 8px;
  border-radius: 6px;
  color: var(--dra-text);
  font-size: 13px;
  line-height: 1.35;
  cursor: pointer;
  user-select: none;
}
.dra-select-option-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dra-select-option[data-active="true"] { background: color-mix(in srgb, var(--dra-text) 7%, transparent); }
.dra-select-option[data-selected="true"] {
  background: var(--dra-accent-soft);
  color: var(--dra-accent);
  font-weight: 600;
}
.dra-select-option[data-selected="true"][data-active="true"] {
  background: color-mix(in srgb, var(--dra-accent) 22%, transparent);
}
.dra-select-option[data-disabled="true"] { opacity: .42; cursor: not-allowed; }
.dra-select-check { flex: 0 0 auto; color: var(--dra-accent); font-size: 12px; }

.dra-tip-anchor { display: inline-flex; min-width: 0; }
.dra-tip {
  position: absolute;
  z-index: 46;
  width: max-content;
  max-width: min(280px, calc(100% - 16px));
  padding: 6px 9px;
  border: 1px solid var(--dra-border-strong);
  border-radius: 7px;
  background: var(--dra-layer);
  box-shadow: 0 6px 18px rgba(0,0,0,.2);
  color: var(--dra-text);
  font-size: 11.5px;
  line-height: 1.45;
  text-align: center;
  transform: translate(-50%, -100%);
  pointer-events: none;
  animation: dra-tip-in .12s ease-out;
}
.dra-tip::after {
  content: "";
  position: absolute;
  left: var(--dra-tip-arrow, 50%);
  bottom: -4px;
  width: 7px;
  height: 7px;
  margin-left: -3.5px;
  background: var(--dra-layer);
  border-right: 1px solid var(--dra-border-strong);
  border-bottom: 1px solid var(--dra-border-strong);
  transform: rotate(45deg);
}
@keyframes dra-tip-in {
  from { opacity: 0; transform: translate(-50%, calc(-100% + 4px)); }
  to { opacity: 1; transform: translate(-50%, -100%); }
}

.dra-input {
  height: 30px;
  min-width: 0;
  padding: 0 9px;
  border: 1px solid var(--dra-border);
  border-radius: 8px;
  outline: 0;
  background: var(--dra-layer-3);
  color: var(--dra-text);
  font-size: 13px;
}
.dra-input:focus {
  border-color: color-mix(in srgb, var(--dra-accent) 55%, var(--dra-border));
  box-shadow: 0 0 0 3px var(--dra-accent-soft);
}
.dra-proposal-actions .dra-input { width: 150px; }

.dra-empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 30px;
  text-align: center;
  color: var(--dra-text-2);
}
.dra-empty h3 { margin: 0; font-size: 16px; font-weight: 650; color: var(--dra-text); }
.dra-empty p { margin: 0; max-width: 380px; font-size: 13px; line-height: 1.6; color: var(--dra-text-3); }
.dra-probe {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
  margin-top: 8px;
  max-width: 520px;
}
.dra-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 8px;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dra-text) 5%, var(--dra-layer));
  color: var(--dra-text-3);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.dra-chip::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: var(--dra-ok); }
.dra-chip[data-ok="false"]::before { background: var(--dra-error); }

.dra-composer-wrap {
  position: absolute;
  z-index: 5;
  left: 50%;
  bottom: 14px;
  width: min(760px, calc(100% - 28px));
  transform: translateX(-50%);
}
.dra-proposals {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: min(46vh, 460px);
  overflow-y: auto;
  padding: 2px;
  margin-bottom: 8px;
}
.dra-proposals-bar { display: flex; justify-content: flex-end; margin-bottom: 6px; }
.dra-proposals .dra-proposal { margin-bottom: 0; }
.dra-composer {
  border: 1px solid var(--dra-border-strong);
  border-radius: 13px;
  background: color-mix(in srgb, var(--dra-layer) 96%, var(--dra-bg));
  box-shadow: 0 6px 22px rgba(0,0,0,.12);
  overflow: hidden;
  transition: border-color .15s ease, box-shadow .15s ease;
}
.dra-manual {
  padding: 8px 10px 7px;
  border-bottom: 1px solid var(--dra-border);
  background: color-mix(in srgb, var(--dra-accent) 5%, transparent);
}
.dra-manual-head {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.dra-manual-head .dra-spacer { flex: 1 1 auto; }
.dra-manual-label {
  color: var(--dra-accent);
  font-size: 10.5px;
  font-weight: 650;
  letter-spacing: .3px;
  white-space: nowrap;
}
.dra-manual-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dra-text);
  font-size: 12.5px;
  font-weight: 600;
}
.dra-manual-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dra-text-3);
  font-size: 15px;
  line-height: 1;
}
.dra-manual-clear:hover { background: var(--dra-layer-3); color: var(--dra-text); }
.dra-manual-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 7px;
  min-width: 0;
}
.dra-seg {
  display: inline-flex;
  padding: 2px;
  border: 1px solid var(--dra-border);
  border-radius: 8px;
  background: var(--dra-layer);
}
.dra-seg-btn {
  height: 24px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dra-text-3);
  font-size: 12px;
  transition: background-color .15s ease, color .15s ease, box-shadow .15s ease;
}
.dra-seg-btn:hover:not(:disabled) { color: var(--dra-text); }
.dra-seg-btn[data-active="true"] {
  background: var(--dra-layer-3);
  color: var(--dra-text);
  box-shadow: 0 1px 2px rgba(0,0,0,.06);
}
.dra-seg-btn:disabled { opacity: .4; }
.dra-fork-select { flex: 1 1 auto; min-width: 0; }
.dra-fork-select .dra-select-trigger { height: 28px; }
.dra-manual-hint { color: var(--dra-text-3); font-size: 11.5px; white-space: nowrap; }
.dra-composer textarea {
  display: block;
  width: 100%;
  min-height: var(--dra-composer-input-height);
  max-height: calc(var(--dra-composer-input-height) * 2);
  overflow-y: auto;
  padding: 12px 13px 8px;
  border: 0;
  outline: 0;
  resize: none;
  background: transparent;
  color: var(--dra-text);
  font-size: 13.5px;
  line-height: 1.55;
}
.dra-composer textarea::placeholder { color: var(--dra-text-3); }
.dra-composer-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  row-gap: 6px;
  padding: 7px 9px 8px 10px;
  border-top: 1px solid var(--dra-border);
}
.dra-composer-bar .dra-spacer { flex: 1 1 auto; }
.dra-composer-bar .dra-select { flex: 0 0 auto; }
.dra-composer-bar .dra-composer-project {
  flex: 0 1 172px;
  width: 172px;
  min-width: 104px;
}
.dra-composer-project .dra-select-value { max-width: none; }
.dra-composer-bar .dra-select-trigger {
  height: 28px;
  background: var(--dra-layer);
}
.dra-operation-select .dra-select-trigger { min-width: 124px; }
.dra-auto {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  padding: 0 7px;
  border-radius: 7px;
  color: var(--dra-text-2);
  font-size: 12px;
  user-select: none;
  cursor: pointer;
}
.dra-auto input { position: absolute; opacity: 0; pointer-events: none; }
.dra-auto input:focus-visible + .dra-switch {
  box-shadow: 0 0 0 3px var(--dra-accent-soft);
}
.dra-switch {
  position: relative;
  width: 28px;
  height: 16px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dra-text-3) 34%, transparent);
  transition: background .16s;
}
.dra-switch::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fff;
  transition: transform .16s;
  box-shadow: 0 1px 2px rgba(0,0,0,.3);
}
.dra-auto input:checked + .dra-switch { background: var(--dra-warn); }
.dra-auto input:checked + .dra-switch::after { transform: translateX(12px); }
.dra-auto[data-on="true"] { color: var(--dra-warn); }
.dra-auto[data-manual="true"] { opacity: .45; cursor: not-allowed; }
.dra-auto[data-manual="true"] .dra-switch { background: color-mix(in srgb, var(--dra-text-3) 24%, transparent); }
.dra-setting-control .dra-setting-toggle {
  display: inline-flex;
  margin: 0;
  padding: 0 2px;
  font-size: 12.5px;
  font-weight: 550;
}
.dra-number-control {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  flex: 0 1 210px;
  width: 210px;
  max-width: 100%;
  color: var(--dra-text-2);
  font-size: 12.5px;
}
.dra-number-control .dra-number-input {
  width: 96px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.dra-number-control .dra-number-input:disabled { opacity: .5; cursor: not-allowed; }
.dra-number-unit { min-width: 14px; }

.dra-proposal {
  margin-bottom: 8px;
  padding: 11px 12px;
  border: 1px solid color-mix(in srgb, var(--dra-accent) 36%, var(--dra-border));
  border-radius: 12px;
  background: color-mix(in srgb, var(--dra-layer) 96%, var(--dra-accent) 3%);
  box-shadow: 0 4px 14px rgba(0,0,0,.10);
}
.dra-proposal[data-auto="true"] { border-color: color-mix(in srgb, var(--dra-warn) 42%, var(--dra-border)); }
.dra-proposal[data-issue="true"] { border-color: color-mix(in srgb, var(--dra-warn) 48%, var(--dra-border)); }
.dra-proposal-head { display: flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 650; }
.dra-proposal-head .dra-spacer { flex: 1 1 auto; }
.dra-badge {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 6px;
  border-radius: 5px;
  background: var(--dra-accent-soft);
  color: var(--dra-accent);
  font-size: 10.5px;
  font-weight: 600;
}
.dra-badge[data-tone="warn"] { background: color-mix(in srgb, var(--dra-warn) 16%, transparent); color: var(--dra-warn); }
.dra-queue-badge { background: var(--dra-layer-3); color: var(--dra-text-3); font-variant-numeric: tabular-nums; }
.dra-proposal-task {
  margin: 7px 0 0;
  padding: 7px 9px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--dra-layer-3) 72%, transparent);
  color: var(--dra-text-2);
  font-size: 12.5px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.dra-proposal-reason { margin: 7px 0 0; color: var(--dra-text-2); font-size: 12.5px; line-height: 1.55; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.dra-proposal-target { margin-top: 7px; color: var(--dra-text-3); font-size: 12px; }
.dra-proposal-row { display: flex; align-items: center; gap: 7px; margin-top: 8px; }
.dra-proposal-row .dra-input { flex: 1 1 auto; min-width: 0; }
.dra-proposal-actions { display: flex; align-items: center; gap: 7px; margin-top: 10px;flex-wrap: wrap; }
.dra-proposal-actions .dra-spacer { flex: 1 1 auto; }

.dra-index-banner {
  position: absolute;
  z-index: 6;
  top: 10px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 10px;
  width: min(560px, calc(100% - 24px));
  padding: 8px 9px 8px 12px;
  border: 1px solid var(--dra-border-strong);
  border-radius: 10px;
  background: color-mix(in srgb, var(--dra-layer) 96%, var(--dra-bg));
  box-shadow: 0 4px 14px rgba(0,0,0,.08);
  color: var(--dra-text-2);
  font-size: 12.5px;
  line-height: 1.45;
}

.dra-modal-mask {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: color-mix(in srgb, #000 38%, transparent);
  backdrop-filter: blur(2px);
}
.dra-modal {
  width: min(460px, 100%);
  max-height: calc(100% - 40px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--dra-border-strong);
  border-radius: 14px;
  background: var(--dra-layer);
  box-shadow: var(--dra-shadow);
}
/* The dialog container only takes focus programmatically to anchor the
   keyboard scope; controls inside keep their own focus-visible styling. */
.dra-modal:focus { outline: none; }
.dra-modal-head {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 8px;
  padding: 13px 14px;
  border-bottom: 1px solid var(--dra-border);
  font-size: 14px;
  font-weight: 650;
}
.dra-modal-head .dra-spacer { flex: 1 1 auto; }
.dra-modal-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 13px 14px;
}
.dra-modal-foot {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 8px;
  padding: 11px 14px;
  border-top: 1px solid var(--dra-border);
}
.dra-modal-foot .dra-spacer { flex: 1 1 auto; }
.dra-modal-count { color: var(--dra-text-3); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dra-field { margin-bottom: 13px; }
.dra-field:last-child { margin-bottom: 0; }
.dra-field label { display: block; margin-bottom: 6px; color: var(--dra-text-2); font-size: 12px; font-weight: 600; }
.dra-field .dra-select { width: 100%; display: flex; }
.dra-field-help { margin-top: 5px; color: var(--dra-text-3); font-size: 12px; line-height: 1.5; }

/* Settings: left category menu + right pane; rows keep label/hint left, control right. */
.dra-modal-settings {
  width: min(760px, 100%);
  height: min(560px, calc(100% - 40px));
  max-height: min(560px, calc(100% - 40px));
}
.dra-settings-body {
  display: flex;
  padding: 0;
  overflow: hidden;
}
.dra-settings-menu {
  flex: 0 0 156px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 8px;
  overflow-y: auto;
  border-right: 1px solid var(--dra-border);
  background: transparent;
}
.dra-settings-menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dra-text-2);
  font: inherit;
  font-size: 12.5px;
  font-weight: 550;
  text-align: left;
  cursor: pointer;
  transition: background .15s, color .15s;
}
.dra-settings-menu-item:hover { background: transparent; color: var(--dra-text); }
.dra-settings-menu-item:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--dra-accent-soft); }
.dra-settings-menu-item[aria-selected="true"] {
  background: var(--dra-accent-soft);
  color: var(--dra-accent);
  font-weight: 650;
}
.dra-settings-menu-count { color: var(--dra-text-3); font-size: 11px; font-weight: 500; font-variant-numeric: tabular-nums; }
.dra-settings-pane {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 12px 18px 14px;
}
.dra-settings-title { margin-bottom: 4px; color: var(--dra-text); font-size: 13px; font-weight: 650; }
.dra-settings-desc { margin-bottom: 6px; color: var(--dra-text-3); font-size: 11.5px; line-height: 1.45; }
.dra-settings-empty { padding: 12px 0; color: var(--dra-text-3); font-size: 12px; }
.dra-settings-list { display: flex; flex-direction: column; }
.dra-settings-card {
  margin-top: 14px;
  padding: 0 12px;
  border: 1px solid var(--dra-border);
  border-radius: 10px;
  background: color-mix(in srgb, var(--dra-layer-3) 52%, transparent);
}
.dra-settings-card-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 9px 0 8px;
  border-bottom: 1px solid var(--dra-border);
}
.dra-settings-card-title {
  color: var(--dra-text);
  font-size: 12.5px;
  font-weight: 650;
  line-height: 1.35;
}
.dra-settings-card .dra-setting-row { padding: 10px 0; }
.dra-settings-card .dra-setting-row:last-child { border-bottom: 0; }
.dra-setting-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 168px;
  align-items: center;
  gap: 18px;
  padding: 10px 0;
  border-bottom: 1px solid var(--dra-border);
}
.dra-setting-row:last-child { border-bottom: 0; }
.dra-setting-copy { min-width: 0; }
.dra-setting-copy label {
  display: block;
  margin: 0;
  color: var(--dra-text);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.35;
}
.dra-setting-desc { margin-top: 2px; color: var(--dra-text-3); font-size: 11.5px; line-height: 1.45; }
.dra-setting-control { display: flex; align-items: center; justify-content: flex-end; min-width: 0; }
.dra-setting-control > .dra-select { flex: 0 1 168px; width: 168px; max-width: 100%; min-width: 0; display: flex; }
.dra-model-control { display: flex; flex-direction: column; gap: 6px; flex: 0 1 168px; width: 168px; max-width: 100%; min-width: 0; }
.dra-model-control .dra-select { flex: 0 0 auto; width: 100%; min-width: 0; display: flex; }
.dra-model-control .dra-effort-select .dra-select-trigger { background: color-mix(in srgb, var(--dra-layer-3) 55%, var(--dra-layer)); }
.dra-settings-group .dra-error { margin: 8px 0 0; padding: 7px 9px; font-size: 12px; }
.dra-workspace-filter { display: flex; align-items: center; gap: 8px; margin: 8px 0 2px; }
.dra-workspace-filter-label { flex: 0 0 auto; color: var(--dra-text-2); font-size: 11.5px; }
.dra-workspace-filter .dra-select { flex: 0 1 168px; width: 168px; max-width: 100%; min-width: 0; display: flex; }
.dra-workspace-filter-count { margin-left: auto; color: var(--dra-text-3); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dra-workspace-groups { display: flex; flex-direction: column; gap: 10px; margin-top: 8px; }
.dra-workspace {
  flex: 0 0 auto;
  overflow: hidden;
  border: 1px solid var(--dra-border);
  border-radius: 10px;
  background: color-mix(in srgb, var(--dra-layer-3) 48%, transparent);
}
.dra-workspace-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--dra-border);
  background: color-mix(in srgb, var(--dra-layer-3) 72%, transparent);
}
.dra-workspace-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dra-text); font-size: 12px; font-weight: 650; }
.dra-workspace-count { flex: 0 0 auto; color: var(--dra-text-3); font-size: 11px; font-variant-numeric: tabular-nums; }
.dra-workspace-rows { display: flex; flex-direction: column; gap: 5px; padding: 6px; }
.dra-workspace-rows .dra-list-row { padding: 6px 8px; background: var(--dra-layer); }
@container (max-width: 680px) {
  .dra-modal-settings { width: min(620px, 100%); }
  .dra-settings-body { flex-direction: column; }
  .dra-settings-menu {
    flex: 0 0 auto;
    flex-direction: row;
    padding: 7px 8px;
    overflow-x: auto;
    overflow-y: hidden;
    border-right: 0;
    border-bottom: 1px solid var(--dra-border);
  }
  .dra-settings-menu-item { flex: 0 0 auto; width: auto; padding: 6px 9px; }
  .dra-settings-menu-count { display: none; }
  .dra-modal-settings .dra-setting-row { grid-template-columns: minmax(0, 1fr); gap: 6px; align-items: start; }
  .dra-modal-settings .dra-setting-control { justify-content: flex-start; }
}

.dra-list { display: flex; flex-direction: column; gap: 6px; }
.dra-list-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 9px;
  border: 1px solid var(--dra-border);
  border-radius: 9px;
  background: var(--dra-layer-3);
}
.dra-list-row .dra-grow { flex: 1; min-width: 0; }
.dra-list-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 550; }
.dra-list-sub { margin-top: 2px; color: var(--dra-text-3); font-size: 11.5px; }

.dra-check-row {
  cursor: pointer;
  user-select: none;
  transition: border-color .15s, background .15s;
}
.dra-check-row:hover { border-color: var(--dra-border-strong); }
.dra-check-row[data-checked="true"] {
  border-color: color-mix(in srgb, var(--dra-accent) 52%, var(--dra-border));
  background: color-mix(in srgb, var(--dra-accent) 7%, var(--dra-layer-3));
}
.dra-check {
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  margin: 0;
  border: 1px solid var(--dra-border-strong);
  border-radius: 5px;
  outline: 0;
  background: var(--dra-layer);
  appearance: none;
  display: inline-grid;
  place-content: center;
  cursor: pointer;
  transition: background .15s, border-color .15s, box-shadow .15s;
}
.dra-check::after {
  content: "";
  width: 8px;
  height: 4.5px;
  margin-top: -2px;
  border-left: 2px solid var(--dsw-alias-label-primary-foreground, #fff);
  border-bottom: 2px solid var(--dsw-alias-label-primary-foreground, #fff);
  transform: rotate(-45deg) scale(0);
  transition: transform .12s;
}
.dra-check:checked {
  border-color: var(--dra-accent);
  background: var(--dra-accent);
}
.dra-check:checked::after { transform: rotate(-45deg) scale(1); }
.dra-check:focus-visible { box-shadow: 0 0 0 3px var(--dra-accent-soft); }
.dra-check:disabled { cursor: not-allowed; opacity: .5; }

.dra-progress { height: 4px; border-radius: 4px; background: color-mix(in srgb, var(--dra-text-3) 22%, transparent); overflow: hidden; }
.dra-progress > i { display: block; height: 100%; border-radius: 4px; background: var(--dra-accent); transition: width .25s; }

.dra-zoom {
  position: absolute;
  z-index: 4;
  right: 12px;
  bottom: 12px;
  display: flex;
  align-items: center;
  gap: 1px;
  padding: 3px;
  border: 1px solid var(--dra-border);
  border-radius: 9px;
  background: color-mix(in srgb, var(--dra-layer) 92%, transparent);
  box-shadow: 0 2px 8px rgba(0,0,0,.08);
  transition: border-color .15s ease, box-shadow .15s ease;
}
.dra-zoom .dra-icon-btn { width: 26px; height: 26px; border-radius: 6px; font-size: 13px; }
.dra-zoom-label { min-width: 38px; text-align: center; color: var(--dra-text-3); font-size: 11px; font-variant-numeric: tabular-nums; }

.dra-error {
  display: flex; align-items: center; gap: 9px;
  margin: 10px; padding: 9px 11px;
  border: 1px solid color-mix(in srgb, var(--dra-error) 42%, var(--dra-border));
  border-radius: 9px;
  background: color-mix(in srgb, var(--dra-error) 9%, transparent);
  color: var(--dra-error);
  font-size: 12.5px;
}
.dra-spin {
  width: 13px; height: 13px; border-radius: 50%;
  border: 2px solid color-mix(in srgb, var(--dra-accent) 30%, transparent);
  border-top-color: var(--dra-accent);
  animation: dra-spin .8s linear infinite;
}
@keyframes dra-spin { to { transform: rotate(360deg); } }

@container (max-width: 1100px) {
  /* The composer spans nearly the whole panel here and would cover the
     bottom-right zoom controls; lift them above the measured composer stack. */
  .dra-zoom { bottom: calc(var(--dra-composer-top, 0px) + 12px); }
}
@container (max-width: 720px) {
  .dra-header { flex-wrap: wrap; gap: 6px; padding: 7px 10px; }
  .dra-search { order: 3; flex-basis: 100%; max-width: none; }
  .dra-header .dra-project { max-width: 200px; }
  .dra-project .dra-select-value { max-width: 154px; }
  .dra-detail { top: 8px; right: 8px; left: 8px; width: auto; max-height: 46%; }
  .dra-composer-wrap { width: calc(100% - 16px); bottom: 8px; }
  .dra-zoom { bottom: calc(var(--dra-composer-top, 0px) + 10px); right: 8px; }
}
@container (max-width: 480px) {
  .dra-brand span { display: none; }
  .dra-composer-bar { flex-wrap: wrap; }
  .dra-manual-actions { flex-wrap: wrap; }
  .dra-manual-hint { display: none; }
  .dra-operation-select .dra-select-trigger { min-width: 0; }
}

@media (prefers-color-scheme: light) {
  .dra { --dra-shadow: 0 8px 26px rgba(28,36,52,.12), 0 1px 4px rgba(28,36,52,.05); }
}

@media (prefers-reduced-motion: reduce) {
  .dra-stage { animation: none; transition: opacity .12s linear; }
  .dra-stage[data-switching="true"] { transform: none; filter: none; }
  .dra-project-transition, .dra-project-transition-card { animation: none; }
  .dra-project-transition .dra-spin { animation: none; }
  .dra-project-transition-track i {
    width: 55%;
    margin-left: 22%;
    animation: none;
    transform: none;
  }
}

/* ---- Quiet surfaces: no inset shadows, light elevation, fewer borders ---- */
.dra {
  --dra-hover: color-mix(in srgb, var(--dra-text) 6%, transparent);
  --dra-block-neutral: color-mix(in srgb, var(--dra-text) 7%, var(--dra-layer));
  --dra-block-strong: color-mix(in srgb, var(--dra-text) 11%, var(--dra-layer));
  --dra-fork-color: color-mix(in srgb, var(--dra-accent) 58%, #8b6cf6);
}

.dra-tip-anchor { align-items: center; }
.dra-attach-btn { line-height: 0; }

.dra-edge[data-routed="true"] {
  stroke: var(--dra-fork-color);
  stroke-dasharray: 5 4;
  opacity: .7;
  transition: opacity .15s ease;
}

.dra-node-turn-toggle {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin: -3px -4px 0 0;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dra-text-3);
  transition: background-color .15s ease, color .15s ease;
}
.dra-node-turn-toggle:hover { background: var(--dra-hover); color: var(--dra-text); }
.dra-node[data-turns-collapsed="true"] .dra-node-turn-toggle {
  color: var(--dra-accent);
  background: color-mix(in srgb, var(--dra-accent) 12%, transparent);
}

/* ---- Pending proposal: divider-led sections, no colour blocks ---- */
.dra-proposal {
  --dra-action-color: var(--dra-accent);
  border-color: var(--dra-border);
  background: var(--dra-layer);
}
.dra-proposal[data-auto="true"], .dra-proposal[data-issue="true"] { border-color: var(--dra-border); }
.dra-proposal[data-action="fork"] { --dra-action-color: var(--dra-fork-color); }
.dra-proposal[data-action="new"] { --dra-action-color: var(--dra-ok); }
.dra-proposal[data-action="ask"], .dra-proposal[data-auto="true"], .dra-proposal[data-issue="true"] {
  --dra-action-color: var(--dra-warn);
}
.dra-proposal-head { align-items: center; min-width: 0; gap: 7px; }
.dra-proposal .dra-badge { background: transparent; }
.dra-action-badge {
  height: auto;
  padding: 0;
  color: var(--dra-action-color);
  font-weight: 700;
}
.dra-queue-badge { background: transparent; color: var(--dra-text-3); padding: 0 2px; }
.dra-proposal-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dra-text);
  font-size: 12.5px;
  font-weight: 650;
}
.dra-proposal-blocks { display: flex; flex-direction: column; gap: 9px; margin-top: 9px; }
.dra-proposal-block {
  padding: 9px 0 0;
  border-top: 1px solid var(--dra-border);
  border-radius: 0;
  background: transparent;
}
.dra-proposal .dra-proposal-task, .dra-proposal .dra-proposal-reason {
  display: block;
  margin: 0;
  overflow: visible;
  white-space: normal;
  -webkit-line-clamp: unset;
  color: inherit;
  font-size: inherit;
  line-height: inherit;
}
.dra-proposal-block p {
  margin: 4px 0 0;
  color: var(--dra-text);
  font-size: 12.5px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}
.dra-block-label, .dra-fact-label {
  display: block;
  color: var(--dra-text-2);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: .35px;
}
.dra-proposal-files .dra-file-size { color: var(--dra-text); }
.dra-proposal-facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0;
  margin-top: 9px;
  padding-top: 9px;
  border-top: 1px solid var(--dra-border);
}
.dra-proposal-fact {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 0;
  padding: 0 12px 0 0;
  border-radius: 0;
  background: transparent;
}
.dra-proposal-fact + .dra-proposal-fact {
  border-left: 1px solid var(--dra-border);
  padding-left: 12px;
}
.dra-proposal-fact.dra-proposal-delta {
  grid-column: 1 / -1;
  margin-top: 9px;
  padding: 9px 0 0;
  border-left: 0;
  border-top: 1px solid var(--dra-border);
  background: transparent;
}
.dra-fact-value {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dra-text);
  font-size: 12.5px;
  font-weight: 600;
}
.dra-proposal-queue {
  flex: 0 0 auto;
  padding: 0;
  border-radius: 0;
  background: transparent;
  color: color-mix(in srgb, var(--dra-warn) 72%, var(--dra-text));
  font-size: 10.5px;
  font-weight: 700;
}
.dra-proposal-merge {
  flex: 0 0 auto;
  color: var(--dra-text-3);
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
}
.dra-proposal-actions {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--dra-border);
}
.dra-proposal-row { margin-top: 2px; }

/* ---- Attachments ---- */
.dra-file-input { display: none; }
.dra-composer-files {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 94px;
  overflow-y: auto;
  padding: 8px 10px 1px;
}
.dra-file-list { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 5px; }
.dra-file-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 230px;
  height: 24px;
  padding: 0 6px;
  border-radius: 6px;
  background: var(--dra-hover);
  color: var(--dra-text);
  font-size: 11.5px;
}
.dra-file-chip > svg { flex: 0 0 auto; color: var(--dra-action-color, var(--dra-accent)); }
.dra-file-name {
  min-width: 0;
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dra-file-size {
  flex: 0 0 auto;
  color: var(--dra-text-2);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dra-file-remove {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--dra-text-2);
  transition: background-color .15s ease, color .15s ease;
}
.dra-file-remove:hover { background: color-mix(in srgb, var(--dra-text) 10%, transparent); color: var(--dra-text); }
.dra-spin-sm { width: 11px; height: 11px; border-width: 1.5px; }
.dra-list-badges { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
.dra-file-count { gap: 3px; }

/* ---- Settings, modals and lists ---- */
.dra-modal {
  box-shadow: 0 10px 30px rgba(0,0,0,.14), 0 2px 6px rgba(0,0,0,.06);
}
.dra-modal-history {
  width: min(760px, 100%);
  height: min(560px, calc(100% - 40px));
  max-height: min(560px, calc(100% - 40px));
}
.dra-history-list { gap: 0; margin-top: 0; }
.dra-history-list .dra-list-row {
  padding: 10px 4px;
  border: 0;
  border-bottom: 1px solid var(--dra-border);
  border-radius: 0;
  background: transparent;
}
.dra-history-list .dra-list-row:last-child { border-bottom: 0; }
.dra-history-reason {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
  margin-top: 3px;
  line-height: 1.5;
  white-space: normal;
  word-break: break-word;
}
.dra-settings-title-row { display: flex; align-items: center; gap: 6px; }
.dra-settings-reset { width: 26px; height: 26px; margin-left: auto; }
.dra-setting-label { display: flex; align-items: center; gap: 5px; }
.dra-setting-info {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  color: var(--dra-text-2);
  cursor: help;
}
.dra-prompt-tabs {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 4px 0 8px;
  border-bottom: 1px solid var(--dra-border);
}
.dra-prompt-tab {
  margin-bottom: -1px;
  padding: 5px 2px 7px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--dra-text-3);
  font: inherit;
  font-size: 12.5px;
  font-weight: 550;
  cursor: pointer;
  transition: color .15s ease, border-color .15s ease;
}
.dra-prompt-tab:hover { color: var(--dra-text); }
.dra-prompt-tab[aria-selected="true"] {
  border-bottom-color: var(--dra-accent);
  color: var(--dra-accent);
  font-weight: 650;
}
.dra-prompt-panel { min-height: 0; }
.dra-prompt-help {
  margin: 0 0 9px;
  color: var(--dra-text-2);
  font-size: 11.5px;
  line-height: 1.55;
}
.dra-prompt-input {
  width: 100%;
  min-height: 170px;
  height: 230px;
  resize: vertical;
  padding: 10px 11px;
  border: 1px solid var(--dra-border);
  border-radius: 10px;
  outline: 0;
  background: var(--dra-layer);
  color: var(--dra-text);
  font-family: var(--dsw-font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 12.5px;
  line-height: 1.55;
  transition: border-color .15s ease, box-shadow .15s ease;
}
.dra-prompt-input::placeholder { color: var(--dra-text-3); }
.dra-prompt-input:focus {
  border-color: color-mix(in srgb, var(--dra-accent) 55%, var(--dra-border));
  box-shadow: 0 0 0 3px var(--dra-accent-soft);
}
.dra-prompt-vars { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 9px; }
.dra-var-tag {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--dra-border);
  border-radius: 6px;
  background: transparent;
  color: var(--dra-text-2);
  font-family: var(--dsw-font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
}
.dra-var-tag:hover {
  border-color: color-mix(in srgb, var(--dra-accent) 40%, var(--dra-border));
  background: var(--dra-accent-soft);
  color: var(--dra-accent);
}

/* ---- Session index: flat rows, dividers and collapsible workspaces ---- */
.dra-workspace {
  flex: 0 0 auto;
  overflow: hidden;
  border: 0;
  border-radius: 0;
  background: transparent;
}
.dra-workspace + .dra-workspace { border-top: 1px solid var(--dra-border); }
.dra-workspace-head {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 7px 4px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dra-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dra-workspace-head:hover .dra-workspace-name { color: var(--dra-accent); }
.dra-workspace-chevron {
  display: inline-flex;
  flex: 0 0 auto;
  color: var(--dra-text-3);
  transition: transform .16s ease, color .15s ease;
}
.dra-workspace-head[aria-expanded="false"] .dra-workspace-chevron { transform: rotate(-90deg); }
.dra-workspace-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 650;
  transition: color .15s ease;
}
.dra-workspace-count {
  flex: 0 0 auto;
  margin-left: auto;
  color: var(--dra-text-3);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.dra-workspace-rows { display: flex; flex-direction: column; gap: 0; padding: 0 0 6px 18px; }
.dra-workspace-rows[hidden] { display: none; }
.dra-workspace-rows .dra-list-row { padding: 6px 6px; border: 0; border-radius: 7px; background: transparent; }
.dra-workspace-rows .dra-list-row:hover { background: var(--dra-hover); }
.dra-workspace-rows .dra-list-title { font-size: 12.5px; font-weight: 500; }
.dra-workspace-rows .dra-list-sub { margin-top: 1px; font-size: 11px; }
.dra-check-row { cursor: pointer; user-select: none; }
.dra-check-row:hover { border-color: transparent; }
.dra-workspace-rows .dra-check-row[data-checked="true"] { background: transparent; }
.dra-workspace-rows .dra-check-row[data-checked="true"]:hover { background: var(--dra-hover); }

/* ---- File drop target ---- */
.dra-drop {
  position: absolute;
  inset: 10px;
  z-index: 8;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 1px dashed color-mix(in srgb, var(--dra-accent) 55%, var(--dra-border));
  border-radius: 14px;
  background: color-mix(in srgb, var(--dra-layer) 88%, transparent);
  color: var(--dra-text);
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition: opacity .18s ease, visibility .18s ease;
}
.dra-drop[data-drop-active="true"] { opacity: 1; visibility: visible; }
.dra-drop > svg { color: var(--dra-accent); }
.dra-drop-title { font-size: 13px; font-weight: 650; }
.dra-drop-hint { color: var(--dra-text-3); font-size: 11.5px; }

.dra-toast {
  position: absolute;
  z-index: 30;
  left: 50%;
  top: 62px;
  transform: translateX(-50%);
  width: max-content;
  max-width: min(520px, calc(100% - 24px));
  padding: 9px 13px;
  border-radius: 10px;
  background: var(--dra-layer);
  color: var(--dra-text);
  font-size: 12.5px;
  font-weight: 600;
  text-align: center;
  box-shadow: 0 4px 16px rgba(0,0,0,.12);
}

/* ---- Custom tooltip, flipped above or below the anchor ---- */
.dra-tip-anchor {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
  vertical-align: middle;
}
.dra-tip {
  position: absolute;
  animation: dra-tip-fade .1s ease-out;
  z-index: 48;
  width: max-content;
  max-width: min(290px, calc(100% - 16px));
  padding: 6px 9px;
  border: 0;
  border-radius: 7px;
  background: color-mix(in srgb, var(--dra-text) 92%, var(--dra-layer));
  color: var(--dra-bg);
  font-size: 11.5px;
  font-weight: 550;
  line-height: 1.45;
  white-space: pre-line;
  text-align: left;
  pointer-events: none;
  transform: translate(-50%, -100%);
  box-shadow: 0 2px 8px rgba(0,0,0,.14);
}
.dra-tip[data-side="bottom"] { transform: translate(-50%, 0); }
@keyframes dra-tip-fade { from { opacity: 0; } to { opacity: 1; } }
.dra-tip::after {
  content: '';
  position: absolute;
  left: var(--dra-tip-arrow, 50%);
  bottom: -3px;
  width: 7px;
  height: 7px;
  border: 0;
  background: inherit;
  transform: translateX(-50%) rotate(45deg);
}
.dra-tip[data-side="bottom"]::after { bottom: auto; top: -3px; }

@container (max-width: 680px) {
  .dra-modal-settings, .dra-modal-history { width: min(620px, 100%); }
}
@container (max-width: 520px) {
  .dra-composer-project { flex: 1 1 100%; width: 100%; max-width: none; }
  .dra-proposal-facts { grid-template-columns: 1fr; }
  .dra-proposal-fact + .dra-proposal-fact {
    margin-top: 8px;
    padding-top: 8px;
    padding-left: 0;
    border-left: 0;
    border-top: 1px solid var(--dra-border);
  }
  .dra-proposal-fact.dra-proposal-delta { margin-top: 8px; padding-top: 8px; }
  .dra-file-name { max-width: 110px; }
  .dra-composer-files { max-height: 72px; }
}
`;
