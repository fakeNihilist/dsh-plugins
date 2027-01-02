/* dsh-router-agent — generated client bundle. Do not edit. */
window.__ModuleLoader__.load({
  id: 'dsh-router-agent',
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;
    (function (require, module, exports) {
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.jsx
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);
var import_react12 = __toESM(require("react"), 1);

// src/client/RouterPanel.jsx
var import_react11 = __toESM(require("react"), 1);

// src/client/api.js
async function apiState(project) {
  const query = project ? `?project=${encodeURIComponent(project)}` : "";
  const response = await fetch(`/api/router/state${query}`, {
    headers: { accept: "application/json" }
  });
  return readResponse(response);
}
async function apiUpload(project, file) {
  const query = new URLSearchParams({
    project: String(project ?? ""),
    name: String(file?.name ?? "file")
  });
  const response = await fetch(`/api/router/upload?${query.toString()}`, {
    method: "POST",
    headers: {
      "content-type": file?.type || "application/octet-stream",
      accept: "application/json"
    },
    body: file
  });
  return readResponse(response);
}
async function apiOp(op, payload = {}) {
  const response = await fetch("/api/router/api", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ ...payload, op })
  });
  return readResponse(response);
}
async function readResponse(response) {
  let body = null;
  try {
    body = await response.json();
  } catch {
  }
  if (!response.ok || body?.ok === false) {
    const error = new Error(body?.error?.message ?? `\u8BF7\u6C42\u5931\u8D25\uFF08HTTP ${response.status}\uFF09`);
    error.code = body?.error?.code ?? `http-${response.status}`;
    error.status = response.status;
    error.details = body?.error?.details;
    throw error;
  }
  return body;
}

// src/client/Canvas.jsx
var import_react5 = __toESM(require("react"), 1);

// src/client/NodeCard.jsx
var import_react3 = __toESM(require("react"), 1);

// src/client/Tooltip.jsx
var import_react = __toESM(require("react"), 1);
var import_react_dom = require("react-dom");
function assignRef(ref, node) {
  if (typeof ref === "function") ref(node);
  else if (ref && typeof ref === "object") ref.current = node;
}
function Tip({ label, children, asChild = false, className = "" }) {
  const [open, setOpen] = (0, import_react.useState)(false);
  const [placement, setPlacement] = (0, import_react.useState)(null);
  const anchorRef = (0, import_react.useRef)(null);
  const tipRef = (0, import_react.useRef)(null);
  const timerRef = (0, import_react.useRef)(0);
  const tipId = `dra-tip-${(0, import_react.useId)().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const text = label === null || label === void 0 ? "" : String(label);
  const show = (0, import_react.useCallback)(() => {
    if (!text) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      const anchor2 = anchorRef.current;
      const panel2 = anchor2?.closest?.(".dra");
      if (!anchor2 || !panel2) return;
      const rect = anchor2.getBoundingClientRect();
      const panelRect = panel2.getBoundingClientRect();
      const scaleX = panelRect.width / Math.max(1, panel2.offsetWidth);
      const scaleY = panelRect.height / Math.max(1, panel2.offsetHeight);
      const center = (rect.left + rect.width / 2 - panelRect.left) / scaleX;
      const above = (rect.top - panelRect.top) / scaleY;
      const below = (panelRect.bottom - rect.bottom) / scaleY;
      const side = above < 42 && below > above ? "bottom" : "top";
      setPlacement({
        anchorCenter: center,
        panelWidth: panel2.offsetWidth || panelRect.width,
        left: center,
        arrow: null,
        top: side === "top" ? above - 8 : (rect.bottom - panelRect.top) / scaleY + 8,
        side
      });
      setOpen(true);
    }, 140);
  }, [text]);
  (0, import_react.useLayoutEffect)(() => {
    if (!open || !placement) return;
    const tip = tipRef.current;
    const width = tip?.offsetWidth ?? 0;
    if (!width) return;
    const half = width / 2;
    const minCenter = half + 8;
    const maxCenter = Math.max(minCenter, placement.panelWidth - half - 8);
    const left = Math.min(Math.max(placement.anchorCenter, minCenter), maxCenter);
    const arrow = Math.min(
      Math.max(placement.anchorCenter - (left - half), 10),
      Math.max(10, width - 10)
    );
    if (Math.abs(placement.left - left) > 0.01 || Math.abs(Number(placement.arrow) - arrow) > 0.01) {
      setPlacement((current) => current ? { ...current, left, arrow } : current);
    }
  }, [open, placement?.anchorCenter, placement?.panelWidth, text]);
  const hide = (0, import_react.useCallback)(() => {
    window.clearTimeout(timerRef.current);
    setOpen(false);
  }, []);
  (0, import_react.useEffect)(() => () => window.clearTimeout(timerRef.current), []);
  (0, import_react.useEffect)(() => {
    if (!open) return void 0;
    const close = () => setOpen(false);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);
  if (!text) return children;
  let anchor = children;
  if (asChild && (0, import_react.isValidElement)(children)) {
    const child = import_react.Children.only(children);
    const childProps = child.props ?? {};
    const childRef = childProps.ref ?? child.ref;
    anchor = (0, import_react.cloneElement)(child, {
      ref: (node) => {
        anchorRef.current = node;
        assignRef(childRef, node);
      },
      onMouseEnter: (event) => {
        childProps.onMouseEnter?.(event);
        show();
      },
      onMouseLeave: (event) => {
        childProps.onMouseLeave?.(event);
        hide();
      },
      onFocus: (event) => {
        childProps.onFocus?.(event);
        show();
      },
      onBlur: (event) => {
        childProps.onBlur?.(event);
        hide();
      },
      "aria-describedby": open ? tipId : childProps["aria-describedby"]
    });
  } else {
    anchor = /* @__PURE__ */ import_react.default.createElement(
      "span",
      {
        ref: anchorRef,
        className: `dra-tip-anchor ${className}`.trim(),
        onMouseEnter: show,
        onMouseLeave: hide,
        onFocus: show,
        onBlur: hide
      },
      children
    );
  }
  const panel = open && placement ? anchorRef.current?.closest?.(".dra") : null;
  return /* @__PURE__ */ import_react.default.createElement(import_react.default.Fragment, null, anchor, panel && placement ? (0, import_react_dom.createPortal)(
    /* @__PURE__ */ import_react.default.createElement(
      "span",
      {
        ref: tipRef,
        id: tipId,
        className: "dra-tip",
        role: "tooltip",
        "data-side": placement.side,
        style: {
          left: placement.left,
          top: placement.top,
          "--dra-tip-arrow": typeof placement.arrow === "number" ? `${placement.arrow}px` : "50%"
        }
      },
      text
    ),
    panel
  ) : null);
}

// src/client/icons.jsx
var import_react2 = __toESM(require("react"), 1);
var base = {
  width: 16,
  height: 16,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true
};
function RouterIcon({ size = 20 }) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, width: size, height: size, viewBox: "0 0 24 24" }, /* @__PURE__ */ import_react2.default.createElement("circle", { cx: "6", cy: "6", r: "2.2" }), /* @__PURE__ */ import_react2.default.createElement("circle", { cx: "18", cy: "6", r: "2.2" }), /* @__PURE__ */ import_react2.default.createElement("circle", { cx: "12", cy: "18", r: "2.2" }), /* @__PURE__ */ import_react2.default.createElement("path", { d: "M8.2 6h7.6M7.2 8l4 8M16.8 8l-4 8" }));
}
function SearchIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("circle", { cx: "11", cy: "11", r: "6.5" }), /* @__PURE__ */ import_react2.default.createElement("path", { d: "m16 16 4 4" }));
}
function HistoryIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("path", { d: "M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5" }), /* @__PURE__ */ import_react2.default.createElement("path", { d: "M3.5 4.5v4h4M12 7.5V12l3 2" }));
}
function SettingsIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("circle", { cx: "12", cy: "12", r: "3" }), /* @__PURE__ */ import_react2.default.createElement("path", { d: "M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z" }));
}
function CompressIcon({ size = 14, ...props }) {
  return /* @__PURE__ */ import_react2.default.createElement(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 1024 1024",
      fill: "currentColor",
      xmlns: "http://www.w3.org/2000/svg",
      "aria-hidden": "true",
      ...props
    },
    /* @__PURE__ */ import_react2.default.createElement("path", { d: "M743.253333 515.413333c0-8.533333-3.413333-17.066667-10.24-23.893333-6.826667-6.826667-15.36-10.24-23.893333-10.24H296.277333c-8.533333 0-17.066667 3.413333-23.893333 10.24-6.826667 6.826667-10.24 15.36-10.24 23.893333 0 8.533333 3.413333 17.066667 10.24 23.893334 6.826667 6.826667 15.36 10.24 23.893333 10.24h412.842667c8.533333 0 17.066667-3.413333 23.893333-10.24 6.826667-6.826667 10.24-15.36 10.24-23.893334z" }),
    /* @__PURE__ */ import_react2.default.createElement("path", { d: "M987.204267 187.869867c0-69.9392-34.133333-105.7792-104.072534-105.7792h-174.011733c-8.533333 0-17.066667 3.413333-23.893333 10.24s-10.24 15.36-10.24 23.893333 3.413333 17.066667 10.24 23.893333 15.36 10.24 23.893333 10.24h174.011733c23.893333 0 35.84 11.946667 35.84 37.546667v661.9136c0 23.893333-11.946667 35.84-35.84 37.546667h-174.011733c-8.533333 0-17.066667 3.413333-23.893333 10.24s-10.24 15.36-10.24 23.893333 3.413333 17.066667 10.24 23.893333 15.36 10.24 23.893333 10.24h175.7184c68.232533-1.706667 102.365867-35.84 102.365867-105.7792V187.869867zM634.0608 223.675733c-6.826667-6.826667-15.36-10.24-23.893333-8.533333-10.24 1.706667-18.773333 5.12-23.893334 11.946667l-47.752533 57.992533V65.024c0-8.533333-3.413333-17.066667-10.24-23.893333s-15.36-10.24-23.893333-10.24c-8.533333 0-17.066667 3.413333-23.893334 10.24s-10.24 15.36-10.24 23.893333v218.350933l-46.045866-47.752533c-6.826667-6.826667-15.36-10.24-23.893334-10.24-10.24 0-18.773333 3.413333-25.6 10.24-6.826667 5.12-10.24 13.653333-10.24 23.893333 0 8.533333 3.413333 17.066667 10.24 23.893334l104.072534 107.485866c0 1.706667 0 1.706667 1.706666 3.413334l1.706667 1.706666c5.12 5.12 10.24 8.533333 17.066667 10.24 5.12 1.706667 11.946667 0 17.066666-1.706666s10.24-5.12 15.36-10.24l105.7792-122.845867c6.826667-6.826667 10.24-15.36 8.533334-23.893333-1.706667-10.24-5.12-18.773333-11.946667-23.893334zM325.290667 92.330667c-6.826667-6.826667-15.36-10.24-23.893334-10.24H141.038933c-35.84 0-61.405867 10.24-76.765866 29.013333-18.773333 15.36-29.013333 40.96-27.306667 76.765867v661.9136c-1.706667 34.133333 8.533333 59.6992 27.306667 76.765866 15.36 18.773333 40.96 27.306667 76.765866 29.013334H301.397333c8.533333 0 17.066667-3.413333 23.893334-10.24s10.24-15.36 10.24-23.893334c0-8.533333-3.413333-17.066667-10.24-23.893333s-15.36-10.24-23.893334-10.24H141.038933c-11.946667 0-22.186667-3.413333-29.013333-8.533333-5.12-6.826667-6.826667-15.36-6.826667-27.306667V187.869867c0-13.653333 1.706667-23.893333 6.826667-29.013334 6.826667-5.12 17.066667-8.533333 29.013333-8.533333H301.397333c8.533333 0 17.066667-3.413333 23.893334-10.24s10.24-15.36 10.24-23.893333c0-8.4992-3.413333-17.032533-10.24-23.8592zM364.509867 776.430933c1.706667 8.533333 5.12 17.066667 11.946666 22.186667 6.826667 6.826667 15.36 10.24 25.6 8.533333 8.533333-1.706667 17.066667-5.12 22.186667-11.946666l49.4592-56.285867-1.706667 220.0576c0 8.533333 3.413333 17.066667 10.24 23.893333s15.36 10.24 23.893334 10.24 17.066667-3.413333 23.893333-8.533333c6.826667-8.533333 10.24-17.066667 10.24-25.6l1.706667-220.0576 46.045866 47.752533c5.12 6.826667 13.653333 10.24 23.893334 10.24 8.533333 0 17.066667-3.413333 23.893333-8.533333 6.826667-6.826667 10.24-15.36 10.24-23.893333 0-10.24-3.413333-18.773333-8.533333-25.6l-102.365867-105.7792c-5.12-5.12-10.24-10.24-15.36-13.653334-6.826667-3.413333-13.653333-3.413333-22.186667-1.706666s-13.653333 5.12-18.773333 10.24l-105.7792 122.845866c-6.826667 6.826667-10.24 15.36-8.533333 25.6z" })
  );
}
function CloseIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("path", { d: "m6 6 12 12M18 6 6 18" }));
}
function StopIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("circle", { cx: "12", cy: "12", r: "8.5" }), /* @__PURE__ */ import_react2.default.createElement("path", { d: "M9 9h6v6H9z" }));
}
function PaperclipIcon(props) {
  return (
    // The glyph's own bounds are off-centre in the 24×24 grid (its ink centre is
    // about 9.1, 10.3). A tight viewBox centred on that ink keeps the upload
    // entry visually centred inside its button at every size.
    /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, viewBox: "0.14 1.27 18 18", ...props }, /* @__PURE__ */ import_react2.default.createElement("path", { d: "m9.5 7.2-4.7 4.7a2.7 2.7 0 0 0 3.8 3.8l6.1-6.1a4.1 4.1 0 0 0-5.8-5.8L3.6 9.1a5.4 5.4 0 0 0 7.6 7.6l4.3-4.3" }))
  );
}
function FileIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("path", { d: "M6 3.5h7l4 4v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" }), /* @__PURE__ */ import_react2.default.createElement("path", { d: "M13 3.5v4h4" }));
}
function InfoIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("circle", { cx: "12", cy: "12", r: "8.5" }), /* @__PURE__ */ import_react2.default.createElement("path", { d: "M12 10.6v5.1M12 7.5h.01" }));
}
function MinusIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("path", { d: "M6 12h12" }));
}
function PlusIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("path", { d: "M12 6v12M6 12h12" }));
}
function FitIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("path", { d: "M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" }));
}
function RecentIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("circle", { cx: "12", cy: "12", r: "3" }), /* @__PURE__ */ import_react2.default.createElement("path", { d: "M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3" }), /* @__PURE__ */ import_react2.default.createElement("circle", { cx: "12", cy: "12", r: "7.2" }));
}
function ChevronDownIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("path", { d: "m6 9 6 6 6-6" }));
}
function ChevronUpIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("path", { d: "m6 15 6-6 6 6" }));
}
function CollapseTurnsIcon({ collapsed = false, ...props }) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, collapsed ? /* @__PURE__ */ import_react2.default.createElement(import_react2.default.Fragment, null, /* @__PURE__ */ import_react2.default.createElement("path", { d: "m7 5 5 5 5-5M7 19l5-5 5 5" }), /* @__PURE__ */ import_react2.default.createElement("path", { d: "M4 12h16" })) : /* @__PURE__ */ import_react2.default.createElement(import_react2.default.Fragment, null, /* @__PURE__ */ import_react2.default.createElement("path", { d: "m7 9 5-5 5 5M7 15l5 5 5-5" }), /* @__PURE__ */ import_react2.default.createElement("path", { d: "M4 12h16" })));
}
function ResetIcon(props) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { ...base, ...props }, /* @__PURE__ */ import_react2.default.createElement("path", { d: "M4 5v5h5" }), /* @__PURE__ */ import_react2.default.createElement("path", { d: "M5.2 10A7.5 7.5 0 1 1 7 17.8" }));
}

// src/client/NodeCard.jsx
function level(percent) {
  if (percent === null || percent === void 0) return "ok";
  if (percent >= 85) return "high";
  if (percent >= 60) return "warn";
  return "ok";
}
function ContextRing({ percent }) {
  const known = percent !== null && percent !== void 0;
  const value = Math.min(100, Math.max(0, known ? percent : 0));
  const radius = 6.5;
  const circumference = 2 * Math.PI * radius;
  return /* @__PURE__ */ import_react3.default.createElement(Tip, { asChild: true, label: known ? `\u4E0A\u4E0B\u6587 ${percent}%` : "\u4E0A\u4E0B\u6587\u672A\u77E5" }, /* @__PURE__ */ import_react3.default.createElement(
    "span",
    {
      className: "dra-ring",
      "data-level": level(percent),
      "data-known": known ? "true" : "false"
    },
    /* @__PURE__ */ import_react3.default.createElement("svg", { width: 18, height: 18, viewBox: "0 0 18 18", "aria-hidden": "true" }, /* @__PURE__ */ import_react3.default.createElement("circle", { className: "dra-ring-track", cx: "9", cy: "9", r: radius }), known ? /* @__PURE__ */ import_react3.default.createElement(
      "circle",
      {
        className: "dra-ring-fill",
        cx: "9",
        cy: "9",
        r: radius,
        strokeDasharray: `${circumference} ${circumference}`,
        strokeDashoffset: circumference * (1 - value / 100),
        transform: "rotate(-90 9 9)"
      }
    ) : null)
  ));
}
function NodeCard({
  node,
  x,
  y,
  selected,
  pending,
  compacting = false,
  isNew,
  dim,
  turnToggle,
  zoom = 1,
  onSelect,
  onOpen,
  onDragStart,
  onDragMove,
  onDragEnd,
  onDragCancel
}) {
  const percent = node.context?.percent;
  const status = compacting ? "\u6B63\u5728\u538B\u7F29\u4E0A\u4E0B\u6587" : node.running ? "\u6B63\u5728\u8FD0\u884C" : "\u7A7A\u95F2";
  const dragRef = (0, import_react3.useRef)(null);
  const suppressClickRef = (0, import_react3.useRef)(false);
  const [dragging, setDragging] = (0, import_react3.useState)(false);
  const finishDrag = (event, cancelled) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
    }
    if (!drag.moved) return;
    setDragging(false);
    if (cancelled) {
      suppressClickRef.current = false;
      onDragCancel?.(node.sessionId);
      return;
    }
    suppressClickRef.current = true;
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
    onDragEnd?.(
      node.sessionId,
      drag.originX + (event.clientX - drag.startX) / drag.zoom,
      drag.originY + (event.clientY - drag.startY) / drag.zoom
    );
  };
  return /* @__PURE__ */ import_react3.default.createElement(
    "div",
    {
      className: "dra-node",
      "data-session-id": node.sessionId,
      "data-selected": selected ? "true" : "false",
      "data-pending": pending ? "true" : "false",
      "data-compacting": compacting ? "true" : "false",
      "data-running": node.running ? "true" : "false",
      "data-new": isNew ? "true" : "false",
      "data-dim": dim ? "true" : "false",
      "data-blocked": node.dispatchBlocked ? "true" : "false",
      "data-dragging": dragging ? "true" : "false",
      "data-turns-collapsed": turnToggle?.collapsed ? "true" : void 0,
      style: { left: `${x}px`, top: `${y}px` },
      role: "button",
      tabIndex: compacting ? -1 : 0,
      "aria-busy": compacting || void 0,
      "aria-disabled": compacting || void 0,
      "aria-label": compacting ? `${node.title}\uFF0C\u6B63\u5728\u538B\u7F29\u4E0A\u4E0B\u6587` : node.dispatchBlocked ? `${node.title}\uFF0C\u4E0D\u518D\u4EA4\u7ED9\u8BE5\u4F1A\u8BDD` : node.title,
      onPointerDown: (event) => {
        if (compacting) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (event.button !== 0) return;
        if (event.target.closest?.("button, a, input, textarea, select")) return;
        event.stopPropagation();
        suppressClickRef.current = false;
        dragRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          originX: x,
          originY: y,
          zoom: Number(zoom) || 1,
          moved: false
        };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      },
      onPointerMove: (event) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.moved) {
          if (Math.hypot(dx, dy) < 4) return;
          drag.moved = true;
          setDragging(true);
          onDragStart?.(node.sessionId);
        }
        event.preventDefault();
        onDragMove?.(node.sessionId, drag.originX + dx / drag.zoom, drag.originY + dy / drag.zoom);
      },
      onPointerUp: (event) => finishDrag(event, false),
      onPointerCancel: (event) => finishDrag(event, true),
      onLostPointerCapture: (event) => {
        if (dragRef.current?.pointerId === event.pointerId) finishDrag(event, true);
      },
      onClick: (event) => {
        event.stopPropagation();
        if (compacting) return;
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        if (dragRef.current) return;
        onSelect?.(node.sessionId);
      },
      onDoubleClick: (event) => {
        event.stopPropagation();
        if (compacting) return;
        onOpen?.(node.sessionId);
      },
      onKeyDown: (event) => {
        if (compacting || event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect?.(node.sessionId);
        }
      }
    },
    /* @__PURE__ */ import_react3.default.createElement("div", { className: "dra-node-top" }, /* @__PURE__ */ import_react3.default.createElement("div", { className: "dra-node-title" }, node.title), turnToggle ? /* @__PURE__ */ import_react3.default.createElement(Tip, { asChild: true, label: turnToggle.collapsed ? "\u5C55\u5F00\u8F6E\u6B21" : "\u6536\u8D77\u8F6E\u6B21" }, /* @__PURE__ */ import_react3.default.createElement(
      "button",
      {
        className: "dra-node-turn-toggle",
        type: "button",
        "aria-label": turnToggle.collapsed ? "\u5C55\u5F00\u8F6E\u6B21" : "\u6536\u8D77\u8F6E\u6B21",
        "aria-expanded": !turnToggle.collapsed,
        disabled: compacting,
        "data-node-turn-toggle": true,
        onClick: (event) => {
          event.stopPropagation();
          if (compacting) return;
          turnToggle.onToggle?.();
        },
        onDoubleClick: (event) => event.stopPropagation(),
        onKeyDown: (event) => event.stopPropagation()
      },
      turnToggle.collapsed ? /* @__PURE__ */ import_react3.default.createElement(ChevronUpIcon, { width: 13, height: 13 }) : /* @__PURE__ */ import_react3.default.createElement(ChevronDownIcon, { width: 13, height: 13 })
    )) : null, compacting ? /* @__PURE__ */ import_react3.default.createElement("span", { className: "dra-node-loading", role: "status", "aria-label": status }, /* @__PURE__ */ import_react3.default.createElement("span", { className: "dra-spin dra-spin-sm", "aria-hidden": "true" }), /* @__PURE__ */ import_react3.default.createElement("span", null, "\u538B\u7F29\u4E2D\u2026")) : /* @__PURE__ */ import_react3.default.createElement(Tip, { asChild: true, label: status }, /* @__PURE__ */ import_react3.default.createElement(
      "span",
      {
        className: "dra-node-dot",
        role: "img",
        "aria-label": status
      }
    ))),
    /* @__PURE__ */ import_react3.default.createElement("div", { className: "dra-node-meta" }, /* @__PURE__ */ import_react3.default.createElement("span", null, node.lastActiveLabel), /* @__PURE__ */ import_react3.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react3.default.createElement("span", { className: "dra-ctx" }, /* @__PURE__ */ import_react3.default.createElement(ContextRing, { percent }), /* @__PURE__ */ import_react3.default.createElement("span", { className: "dra-ctx-text" }, percent === null || percent === void 0 ? "\u2014" : `${percent}%`)))
  );
}

// src/client/TurnNode.jsx
var import_react4 = __toESM(require("react"), 1);
function TurnNode({ node, active, dim, locked = false, onActivate }) {
  const label = String(node.label ?? "").trim() || `\u7B2C ${node.turn} \u8F6E`;
  const time = String(node.timeLabel ?? "").trim();
  const meta = [`T${node.turn}`, label, time].filter(Boolean).join(" \xB7 ");
  return /* @__PURE__ */ import_react4.default.createElement(Tip, { asChild: true, label: meta }, /* @__PURE__ */ import_react4.default.createElement(
    "div",
    {
      className: "dra-turn",
      "data-turn-id": node.id,
      "data-session-id": node.sessionId,
      "data-turn": node.turn,
      "data-active": active ? "true" : "false",
      "data-dim": dim ? "true" : "false",
      "data-locked": locked ? "true" : void 0,
      style: { left: `${node.x}px`, top: `${node.y}px`, width: `${node.w}px`, height: `${node.h}px` },
      role: "button",
      tabIndex: locked ? -1 : 0,
      "aria-disabled": locked || void 0,
      "aria-pressed": active,
      "aria-label": meta,
      onClick: (event) => {
        event.stopPropagation();
        if (locked) return;
        onActivate?.();
      },
      onKeyDown: (event) => {
        if (locked) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onActivate?.();
        }
      }
    },
    /* @__PURE__ */ import_react4.default.createElement("span", { className: "dra-turn-badge" }, "T", node.turn),
    /* @__PURE__ */ import_react4.default.createElement("span", { className: "dra-turn-label" }, label),
    time ? /* @__PURE__ */ import_react4.default.createElement("span", { className: "dra-turn-time" }, time) : null
  ));
}

// src/client/turns.js
function normalizeTurns(boundaries) {
  const byTurn = /* @__PURE__ */ new Map();
  for (const boundary of Array.isArray(boundaries) ? boundaries : []) {
    const turn = Number(boundary?.turn);
    if (!Number.isInteger(turn) || turn < 1) continue;
    byTurn.set(turn, boundary);
  }
  return [...byTurn.entries()].sort(([left], [right]) => left - right).map(([turn, boundary]) => ({
    turn,
    atSeq: boundary?.atSeq,
    label: String(boundary?.label ?? "").trim() || `\u7B2C ${turn} \u8F6E`,
    timeLabel: typeof boundary?.timeLabel === "string" ? boundary.timeLabel.trim() : ""
  }));
}

// src/client/layout.js
var NODE_W = 248;
var NODE_H = 88;
var TURN_W = 248;
var TURN_H = 52;
var TURN_GAP_X = 28;
var TURN_GAP_Y = 20;
var FORK_GUTTER = 44;
var FORK_GUTTER_STEP = 16;
var FIT_MIN_ZOOM = 0.42;
var TURN_FIT_MIN_ZOOM = 0.28;
var byActivity = (left, right) => Number(left.lastActiveAt || 0) - Number(right.lastActiveAt || 0) || String(left.sessionId).localeCompare(String(right.sessionId));
function sizeOf(node, fallbackW, fallbackH) {
  return {
    w: Number(node?.w) || fallbackW,
    h: Number(node?.h) || fallbackH
  };
}
function buildNodes(sessions) {
  return sessions.map((row) => ({
    ...row,
    kind: "session",
    id: row.sessionId,
    parentId: row.parentSessionId ?? null,
    w: NODE_W,
    h: NODE_H
  }));
}
function roundedOrthogonalPath(points, radius) {
  if (points.length < 2) return "";
  const output = [`M ${points[0].x} ${points[0].y}`];
  for (let index = 1; index < points.length - 1; index += 1) {
    const previous = points[index - 1];
    const corner = points[index];
    const next = points[index + 1];
    const inX = corner.x - previous.x;
    const inY = corner.y - previous.y;
    const outX = next.x - corner.x;
    const outY = next.y - corner.y;
    const inLength = Math.hypot(inX, inY);
    const outLength = Math.hypot(outX, outY);
    if (inLength === 0 || outLength === 0) {
      output.push(`L ${corner.x} ${corner.y}`);
      continue;
    }
    const r = Math.min(radius, inLength / 2, outLength / 2);
    const inDirX = inX / inLength;
    const inDirY = inY / inLength;
    const outDirX = outX / outLength;
    const outDirY = outY / outLength;
    const before = { x: corner.x - inDirX * r, y: corner.y - inDirY * r };
    const after = { x: corner.x + outDirX * r, y: corner.y + outDirY * r };
    output.push(`L ${before.x} ${before.y}`);
    output.push(`Q ${corner.x} ${corner.y} ${after.x} ${after.y}`);
  }
  const last = points[points.length - 1];
  output.push(`L ${last.x} ${last.y}`);
  return output.join(" ");
}
function turnForkPath(mode, edge, geometry) {
  const { fromPos, toPos, fromW, fromH, toW, toH } = edge;
  const { nodeW, nodeH, gapX, gapY, frontier, gutter } = geometry;
  if (mode === "horizontal") {
    const direction2 = toPos.lane > fromPos.lane ? 1 : -1;
    const parentRowY = fromPos.lane * (nodeH + gapY);
    const corridorY = direction2 > 0 ? parentRowY + nodeH + gapY / 2 : parentRowY - gapY / 2;
    const startX2 = fromPos.x + fromW / 2;
    const startY2 = direction2 > 0 ? fromPos.y + fromH : fromPos.y;
    const outerX = frontier + gutter;
    const targetY2 = toPos.y + toH / 2;
    const targetX2 = toPos.x + toW;
    return roundedOrthogonalPath([
      { x: startX2, y: startY2 },
      { x: startX2, y: corridorY },
      { x: outerX, y: corridorY },
      { x: outerX, y: targetY2 },
      { x: targetX2, y: targetY2 }
    ], Math.min(10, gapY / 2, gutter / 2));
  }
  const direction = toPos.lane > fromPos.lane ? 1 : -1;
  const parentLaneX = fromPos.lane * (nodeW + gapX);
  const sideX = direction > 0 ? parentLaneX + nodeW + gapX / 2 : parentLaneX - gapX / 2;
  const startX = fromPos.x + (direction > 0 ? fromW : 0);
  const startY = fromPos.y + fromH / 2;
  const gutterY = frontier + gutter;
  const targetX = toPos.x + toW / 2;
  const targetY = toPos.y + toH;
  return roundedOrthogonalPath([
    { x: startX, y: startY },
    { x: sideX, y: startY },
    { x: sideX, y: gutterY },
    { x: targetX, y: gutterY },
    { x: targetX, y: targetY }
  ], Math.min(10, gapX / 2, gutter / 2));
}
function layoutWithTurns(rows, mode, options) {
  const { gapX, gapY, nodeW, nodeH, turnW, turnH } = options;
  const collapsed = new Set(
    Array.isArray(options.collapsedTurns) ? options.collapsedTurns : options.collapsedTurns instanceof Set ? [...options.collapsedTurns] : []
  );
  const sessions = buildNodes(rows).map((node) => ({ ...node, w: nodeW, h: nodeH }));
  const turnsBySession = /* @__PURE__ */ new Map();
  let hasTurns = false;
  for (const session of sessions) {
    const turns = normalizeTurns(session.boundaries);
    turnsBySession.set(session.id, turns);
    if (turns.length) hasTurns = true;
  }
  if (!hasTurns) {
    return buildLayout(rows, mode, { ...options, showTurns: false, collapsedTurns: void 0 });
  }
  const horizontal = mode === "horizontal";
  const usedIds = new Set(sessions.map((session) => session.id));
  const lanes = [...sessions].sort(byActivity);
  const rawChainSize = (session) => {
    const count = turnsBySession.get(session.id)?.length ?? 0;
    return horizontal ? nodeW + count * (turnW + TURN_GAP_X) : nodeH + count * (turnH + TURN_GAP_Y);
  };
  const frontier = lanes.reduce(
    (max, session) => Math.max(max, rawChainSize(session)),
    horizontal ? nodeW : nodeH
  );
  const turnNodesBySession = /* @__PURE__ */ new Map();
  const turnNodes = [];
  for (const session of lanes) {
    if (collapsed.has(session.id)) continue;
    const source = turnsBySession.get(session.id) ?? [];
    const nodes2 = source.map((boundary, index) => {
      let id = `turn:${session.id}:${boundary.turn}`;
      while (usedIds.has(id)) id += "#";
      usedIds.add(id);
      return {
        kind: "turn",
        id,
        sessionId: session.id,
        turn: boundary.turn,
        atSeq: boundary.atSeq,
        label: boundary.label,
        timeLabel: boundary.timeLabel,
        title: boundary.label,
        lastActiveAt: 0,
        parentId: session.id,
        chainIndex: index,
        w: turnW,
        h: turnH
      };
    });
    turnNodesBySession.set(session.id, nodes2);
    turnNodes.push(...nodes2);
  }
  const allNodes = [...sessions, ...turnNodes];
  const allById = new Map(allNodes.map((node) => [node.id, node]));
  const positions = /* @__PURE__ */ new Map();
  lanes.forEach((session, laneIndex) => {
    const visible = turnNodesBySession.get(session.id) ?? [];
    if (horizontal) {
      const laneY = laneIndex * (nodeH + gapY);
      const sessionX = frontier - nodeW;
      positions.set(session.id, { x: sessionX, y: laneY, depth: 0, lane: laneIndex });
      let cursor = sessionX;
      for (let index = visible.length - 1; index >= 0; index -= 1) {
        const turn = visible[index];
        cursor -= TURN_GAP_X + turnW;
        positions.set(turn.id, {
          x: cursor,
          y: laneY + (nodeH - turnH) / 2,
          depth: 1,
          lane: laneIndex
        });
      }
    } else {
      const laneX = laneIndex * (nodeW + gapX);
      const sessionY = frontier - nodeH;
      positions.set(session.id, {
        x: laneX + (nodeW - nodeW) / 2,
        y: sessionY,
        depth: 0,
        lane: laneIndex
      });
      let cursor = sessionY;
      for (let index = visible.length - 1; index >= 0; index -= 1) {
        const turn = visible[index];
        cursor -= TURN_GAP_Y + turnH;
        positions.set(turn.id, {
          x: laneX + (nodeW - turnW) / 2,
          y: cursor,
          depth: 1,
          lane: laneIndex
        });
      }
    }
  });
  const edgeOf = (from, to, kind, straight, extra = {}) => {
    const fromPos = positions.get(from.id);
    const toPos = positions.get(to.id);
    if (!fromPos || !toPos) return null;
    return {
      from: from.id,
      to: to.id,
      kind,
      straight,
      fromPos,
      toPos,
      fromW: from.w,
      fromH: from.h,
      toW: to.w,
      toH: to.h,
      toKind: to.kind,
      ...extra
    };
  };
  const edges = [];
  for (const session of lanes) {
    const visible = turnNodesBySession.get(session.id) ?? [];
    let previous = null;
    for (const turn of visible) {
      if (previous) {
        const edge = edgeOf(previous, turn, "turn", true);
        if (edge) edges.push(edge);
      }
      previous = turn;
    }
    if (previous) {
      const edge = edgeOf(previous, session, "turn", true);
      if (edge) edges.push(edge);
    }
  }
  let forkIndex = 0;
  for (const session of lanes) {
    if (!session.parentId || !allById.has(session.parentId)) continue;
    const parent = allById.get(session.parentId);
    if (parent?.kind !== "session") continue;
    const gutter = FORK_GUTTER + forkIndex % 3 * FORK_GUTTER_STEP;
    forkIndex += 1;
    const visibleTurns = turnNodesBySession.get(parent.id) ?? [];
    const boundaryBySeq = session.forkAtSeq != null ? visibleTurns.find((turn) => Number(turn.atSeq) === Number(session.forkAtSeq)) : void 0;
    const boundaryByTurn = session.forkTurn != null ? visibleTurns.find((turn) => Number(turn.turn) === Number(session.forkTurn)) : void 0;
    const forkTurn = boundaryBySeq ?? boundaryByTurn ?? null;
    const edge = edgeOf(forkTurn ?? parent, session, "session", false, {
      routed: true,
      gutter
    });
    if (edge) {
      if (forkTurn !== null) {
        edge.path = turnForkPath(horizontal ? "horizontal" : "vertical", edge, {
          nodeW,
          nodeH,
          gapX,
          gapY,
          frontier,
          gutter
        });
        edge.forkFromTurn = true;
      }
      edges.push(edge);
    }
  }
  const nodes = allNodes.map((node) => ({
    ...node,
    ...positions.get(node.id) ?? { x: 0, y: 0, depth: 0, lane: 0 }
  }));
  const maxGutter = forkIndex > 0 ? FORK_GUTTER + (Math.min(forkIndex, 3) - 1) * FORK_GUTTER_STEP : 0;
  const width = horizontal ? frontier + (maxGutter ? maxGutter + 12 : 12) : lanes.length > 0 ? lanes.length * nodeW + (lanes.length - 1) * gapX : 0;
  const height = horizontal ? lanes.length > 0 ? lanes.length * nodeH + (lanes.length - 1) * gapY : 0 : frontier + (maxGutter ? maxGutter + 12 : 12);
  const roots = lanes.filter((session) => !session.parentId || !allById.has(session.parentId)).map((session) => session.sessionId);
  return {
    nodes,
    edges,
    roots,
    lanes: lanes.map((session) => session.sessionId),
    width,
    height,
    nodeW,
    nodeH,
    gapX,
    gapY,
    mode,
    showTurns: true,
    timeline: true
  };
}
function applyManualPositions(layout, positions) {
  if (!positions || typeof positions !== "object" || Array.isArray(positions)) return layout;
  const manualSessions = /* @__PURE__ */ new Map();
  for (const node of layout.nodes) {
    if ((node.kind ?? "session") !== "session") continue;
    const point = positions[node.id];
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    manualSessions.set(node.sessionId, {
      x: point.x,
      y: point.y,
      dx: point.x - node.x,
      dy: point.y - node.y
    });
  }
  if (manualSessions.size === 0) return layout;
  const moved = /* @__PURE__ */ new Set();
  let manual = false;
  const nodes = layout.nodes.map((node) => {
    if ((node.kind ?? "session") === "session") {
      const point = manualSessions.get(node.sessionId);
      if (!point) return node;
      manual = true;
      if (point.dx !== 0 || point.dy !== 0) moved.add(node.id);
      return { ...node, x: point.x, y: point.y, manual: true };
    }
    if (node.kind === "turn") {
      const point = manualSessions.get(node.sessionId);
      if (!point) return node;
      if (point.dx !== 0 || point.dy !== 0) moved.add(node.id);
      return { ...node, x: node.x + point.dx, y: node.y + point.dy };
    }
    return node;
  });
  if (!manual) return layout;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const edges = layout.edges.map((edge) => {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to) return edge;
    const next = {
      ...edge,
      fromPos: { ...edge.fromPos, x: from.x, y: from.y },
      toPos: { ...edge.toPos, x: to.x, y: to.y }
    };
    if (next.path && (moved.has(edge.from) || moved.has(edge.to))) delete next.path;
    return next;
  });
  let maxX = layout.width || 0;
  let maxY = layout.height || 0;
  for (const node of nodes) {
    const { w, h } = sizeOf(node, NODE_W, NODE_H);
    maxX = Math.max(maxX, node.x + w);
    maxY = Math.max(maxY, node.y + h);
  }
  return { ...layout, nodes, edges, width: Math.max(1, maxX), height: Math.max(1, maxY) };
}
function buildLayout(sessions, mode = "vertical", opts = {}) {
  const rows = Array.isArray(sessions) ? sessions : [];
  const gapX = opts.gapX ?? (mode === "horizontal" ? 96 : 44);
  const gapY = opts.gapY ?? (mode === "horizontal" ? 46 : 78);
  const nodeW = opts.nodeW ?? NODE_W;
  const nodeH = opts.nodeH ?? NODE_H;
  if (opts.showTurns) {
    return applyManualPositions(
      layoutWithTurns(rows, mode, {
        gapX,
        gapY,
        nodeW,
        nodeH,
        turnW: opts.turnW ?? TURN_W,
        turnH: opts.turnH ?? TURN_H,
        collapsedTurns: opts.collapsedTurns
      }),
      opts.positions
    );
  }
  const allNodes = buildNodes(rows).map((node) => ({
    ...node,
    w: node.w === NODE_W ? nodeW : node.w,
    h: node.h === NODE_H ? nodeH : node.h
  }));
  const byId = new Map(allNodes.map((node) => [node.id, node]));
  const children = /* @__PURE__ */ new Map();
  for (const node of allNodes) {
    if (!node.parentId || !byId.has(node.parentId)) continue;
    const list = children.get(node.parentId) ?? [];
    list.push(node);
    children.set(node.parentId, list);
  }
  for (const list of children.values()) list.sort(byActivity);
  const roots = allNodes.filter((node) => !node.parentId || !byId.has(node.parentId)).sort(byActivity);
  const positions = /* @__PURE__ */ new Map();
  if (mode === "horizontal") {
    const heights = /* @__PURE__ */ new Map();
    const measure = (node) => {
      const kids = children.get(node.id) ?? [];
      const { h } = sizeOf(node, nodeW, nodeH);
      const own = kids.length === 0 ? h : kids.reduce((sum, kid) => sum + measure(kid), 0) + gapY * (kids.length - 1);
      const value = Math.max(h, own);
      heights.set(node.id, value);
      return value;
    };
    const place = (node, depth, top) => {
      const kids = children.get(node.id) ?? [];
      const { h } = sizeOf(node, nodeW, nodeH);
      const span = heights.get(node.id) ?? h;
      const center = top + span / 2;
      positions.set(node.id, {
        x: depth * (nodeW + gapX),
        y: center - h / 2,
        depth
      });
      let cursor2 = top;
      for (const kid of kids) {
        const kidSpan = heights.get(kid.id) ?? sizeOf(kid, nodeW, nodeH).h;
        place(kid, depth + 1, cursor2);
        cursor2 += kidSpan + gapY;
      }
    };
    let cursor = 0;
    for (const root of roots) {
      const span = measure(root);
      place(root, 0, cursor);
      cursor += span + gapY;
    }
  } else {
    const widths = /* @__PURE__ */ new Map();
    const measure = (node) => {
      const kids = children.get(node.id) ?? [];
      const { w } = sizeOf(node, nodeW, nodeH);
      const own = kids.length === 0 ? w : kids.reduce((sum, kid) => sum + measure(kid), 0) + gapX * (kids.length - 1);
      const value = Math.max(w, own);
      widths.set(node.id, value);
      return value;
    };
    const place = (node, depth, left) => {
      const kids = children.get(node.id) ?? [];
      const { w, h } = sizeOf(node, nodeW, nodeH);
      const span = widths.get(node.id) ?? w;
      const center = left + span / 2;
      positions.set(node.id, {
        x: center - w / 2,
        y: depth * (nodeH + gapY),
        depth
      });
      let cursor2 = left;
      for (const kid of kids) {
        const kidSpan = widths.get(kid.id) ?? sizeOf(kid, nodeW, nodeH).w;
        place(kid, depth + 1, cursor2);
        cursor2 += kidSpan + gapX;
      }
    };
    let cursor = 0;
    for (const root of roots) {
      const span = measure(root);
      place(root, 0, cursor);
      cursor += span + gapX;
    }
  }
  const edges = [];
  for (const node of allNodes) {
    if (!node.parentId || !byId.has(node.parentId)) continue;
    const from = positions.get(node.parentId);
    const to = positions.get(node.id);
    if (!from || !to) continue;
    const fromNode = byId.get(node.parentId);
    edges.push({
      from: node.parentId,
      to: node.id,
      fromPos: from,
      toPos: to,
      fromW: fromNode?.w ?? nodeW,
      fromH: fromNode?.h ?? nodeH,
      toW: node.w,
      toH: node.h,
      toKind: node.kind
    });
  }
  const nodes = allNodes.map((node) => ({
    ...node,
    ...positions.get(node.id) ?? { x: 0, y: 0, depth: 0 }
  }));
  let maxX = 0;
  let maxY = 0;
  for (const node of nodes) {
    const { w, h } = sizeOf(node, nodeW, nodeH);
    maxX = Math.max(maxX, node.x + w);
    maxY = Math.max(maxY, node.y + h);
  }
  return applyManualPositions(
    {
      nodes,
      edges,
      roots: roots.map((row) => row.sessionId),
      width: maxX,
      height: maxY,
      nodeW,
      nodeH,
      mode
    },
    opts.positions
  );
}
function edgePath(edge, mode = "vertical") {
  if (typeof edge.path === "string" && edge.path.length > 0) return edge.path;
  const { fromPos, toPos } = edge;
  const fromW = Number(edge.fromW) || NODE_W;
  const fromH = Number(edge.fromH) || NODE_H;
  const toW = Number(edge.toW) || NODE_W;
  const toH = Number(edge.toH) || NODE_H;
  if (edge.routed) {
    const gutter = Number(edge.gutter) || FORK_GUTTER;
    if (mode === "horizontal") {
      const x13 = fromPos.x + fromW;
      const y13 = fromPos.y + fromH / 2;
      const x23 = toPos.x + toW;
      const y23 = toPos.y + toH / 2;
      return `M ${x13} ${y13} C ${x13 + gutter} ${y13}, ${x23 + gutter} ${y23}, ${x23} ${y23}`;
    }
    const x12 = fromPos.x + fromW / 2;
    const y12 = fromPos.y + fromH;
    const x22 = toPos.x + toW / 2;
    const y22 = toPos.y + toH;
    return `M ${x12} ${y12} C ${x12} ${y12 + gutter}, ${x22} ${y22 + gutter}, ${x22} ${y22}`;
  }
  if (edge.straight) {
    if (mode === "horizontal") {
      return `M ${fromPos.x + fromW} ${fromPos.y + fromH / 2} L ${toPos.x} ${toPos.y + toH / 2}`;
    }
    return `M ${fromPos.x + fromW / 2} ${fromPos.y + fromH} L ${toPos.x + toW / 2} ${toPos.y}`;
  }
  if (mode === "horizontal") {
    const x12 = fromPos.x + fromW;
    const y12 = fromPos.y + fromH / 2;
    const x22 = toPos.x;
    const y22 = toPos.y + toH / 2;
    const mid2 = (x12 + x22) / 2;
    return `M ${x12} ${y12} C ${mid2} ${y12}, ${mid2} ${y22}, ${x22} ${y22}`;
  }
  const x1 = fromPos.x + fromW / 2;
  const y1 = fromPos.y + fromH;
  const x2 = toPos.x + toW / 2;
  const y2 = toPos.y;
  const mid = (y1 + y2) / 2;
  return `M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}`;
}
function boundsOf(nodes, nodeW = NODE_W, nodeH = NODE_H) {
  if (!Array.isArray(nodes) || nodes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    const { w, h } = sizeOf(node, nodeW, nodeH);
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + w);
    maxY = Math.max(maxY, node.y + h);
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}
function fitSelection(layout, viewport, mode = "vertical", opts = {}) {
  if (!layout.nodes.length) return { x: 0, y: 0, z: 1 };
  const width = Math.max(320, viewport.width || 900);
  const narrow = width < 700;
  const medium = width < 980;
  if (layout.timeline) {
    const keepCount = narrow ? 2 : medium ? 4 : 6;
    const sessions = layout.nodes.filter((node) => (node.kind ?? "session") === "session").sort((a, b) => Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0));
    const padding2 = narrow ? 18 : 40;
    const gutter = FORK_GUTTER + FORK_GUTTER_STEP * 2 + 12;
    const top2 = mode === "horizontal" ? 28 : narrow ? 18 : 56;
    const bottomReserve2 = opts.bottomReserve ?? (narrow ? 250 : 230);
    const rightReserve = Math.max(0, Number(opts.rightReserve) || 0);
    const availableW2 = Math.max(120, width - padding2 * 2 - gutter - rightReserve);
    const availableH2 = Math.max(120, (viewport.height || 800) - top2 - bottomReserve2 - gutter);
    const readable = 0.62;
    const fitCount = mode === "horizontal" ? Math.floor(availableH2 / Math.max(1, (layout.nodeH + (layout.gapY ?? TURN_GAP_Y)) * readable)) : Math.floor(availableW2 / Math.max(1, (layout.nodeW + (layout.gapX ?? 60)) * readable));
    const laneCount = Math.max(1, Math.min(keepCount, fitCount || 1));
    const keep2 = new Set(sessions.slice(0, laneCount).map((node) => node.sessionId));
    const nodes2 = layout.nodes.filter((node) => keep2.has(node.sessionId));
    const selected = nodes2.length > 0 ? nodes2 : layout.nodes;
    const bounds2 = boundsOf(selected, layout.nodeW, layout.nodeH);
    const z2 = clamp(
      Math.min(availableW2 / Math.max(1, bounds2.width), availableH2 / Math.max(1, bounds2.height)),
      TURN_FIT_MIN_ZOOM,
      1.18
    );
    return {
      x: padding2 - bounds2.minX * z2,
      y: top2 - bounds2.minY * z2,
      z: z2
    };
  }
  const rootIds = new Set(layout.roots);
  const roots = layout.nodes.filter((node) => (node.kind ?? "session") === "session" && rootIds.has(node.id)).sort((a, b) => Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0));
  const keep = narrow ? 1 : medium ? 3 : 4;
  const byId = new Map(layout.nodes.map((node) => [node.id, node]));
  const children = /* @__PURE__ */ new Map();
  for (const node of layout.nodes) {
    const parent = node.parentId ?? node.parentSessionId ?? null;
    if (!parent || !byId.has(parent)) continue;
    const list = children.get(parent) ?? [];
    list.push(node);
    children.set(parent, list);
  }
  const keepIds = /* @__PURE__ */ new Set();
  const walk = (node) => {
    if (!node || keepIds.has(node.id)) return;
    keepIds.add(node.id);
    for (const child of children.get(node.id) ?? []) walk(child);
  };
  for (const root of roots.slice(0, keep)) walk(root);
  let nodes = layout.nodes.filter((node) => keepIds.has(node.id));
  if (nodes.length === 0) nodes = layout.nodes;
  const padding = narrow ? 18 : 48;
  const availableW = Math.max(120, width - padding * 2);
  const bounds = boundsOf(nodes, layout.nodeW, layout.nodeH);
  const top = mode === "horizontal" ? 28 : narrow ? 18 : 72;
  const bottomReserve = opts.bottomReserve ?? (narrow ? 250 : 230);
  const availableH = Math.max(120, (viewport.height || 800) - top - bottomReserve);
  const z = clamp(
    Math.min(availableW / Math.max(1, bounds.width), availableH / Math.max(1, bounds.height)),
    layout.showTurns ? TURN_FIT_MIN_ZOOM : FIT_MIN_ZOOM,
    1.18
  );
  const x = -bounds.minX * z + (width - bounds.width * z) / 2;
  const y = top - bounds.minY * z;
  return { x, y, z };
}
function centerOn(node, viewport, z, nodeW = NODE_W, nodeH = NODE_H) {
  const { w, h } = sizeOf(node, nodeW, nodeH);
  return {
    x: (viewport.width || 900) / 2 - (node.x + w / 2) * z,
    y: (viewport.height || 700) / 2 - (node.y + h / 2) * z,
    z
  };
}
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function zoomViewAt(view, factor, screenX, screenY) {
  const currentZ = Number(view?.z) || 1;
  const nextZ = clamp(currentZ * (Number(factor) || 1), 0.25, 2.5);
  if (nextZ === currentZ) return view;
  const worldX = (screenX - view.x) / currentZ;
  const worldY = (screenY - view.y) / currentZ;
  return {
    x: screenX - worldX * nextZ,
    y: screenY - worldY * nextZ,
    z: nextZ
  };
}

// src/client/Canvas.jsx
var EMPTY_SET = /* @__PURE__ */ new Set();
function Canvas({
  layout,
  view,
  setView,
  selectedId,
  pendingIds,
  compactingIds = EMPTY_SET,
  newIds,
  search,
  showTurns = false,
  activeTurn = null,
  collapsedTurns = EMPTY_SET,
  allTurnsCollapsed = false,
  onToggleAllTurns,
  onToggleSessionTurns,
  onActivateTurn,
  onSelect,
  onOpen,
  onDragStart,
  onDragMove,
  onDragEnd,
  onDragCancel,
  onViewportChange,
  onFit,
  onLatest,
  onResetLayout,
  resettingLayout = false
}) {
  const canvasRef = (0, import_react5.useRef)(null);
  const [viewport, setViewport] = (0, import_react5.useState)({ width: 900, height: 700 });
  const [panning, setPanning] = (0, import_react5.useState)(false);
  const viewRef = (0, import_react5.useRef)(view);
  viewRef.current = view;
  const panRef = (0, import_react5.useRef)(null);
  (0, import_react5.useEffect)(() => {
    const element = canvasRef.current;
    if (!element) return void 0;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const next = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
      setViewport(next);
      onViewportChange?.(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [onViewportChange]);
  (0, import_react5.useEffect)(() => {
    const element = canvasRef.current;
    if (!element) return void 0;
    const onWheel = (event) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const factor = event.deltaY > 0 ? 0.9 : 1.1;
      setView((current) => zoomViewAt(current, factor, px, py));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [setView]);
  const onPointerDown = (0, import_react5.useCallback)(
    (event) => {
      if (event.button !== 0) return;
      const target = event.target;
      if (target.closest?.(".dra-node, .dra-turn, .dra-detail, .dra-zoom, .dra-proposal, .dra-modal, button, select, input, textarea")) {
        return;
      }
      panRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        viewX: viewRef.current.x,
        viewY: viewRef.current.y,
        z: viewRef.current.z,
        moved: false
      };
      setPanning(true);
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    []
  );
  const onPointerMove = (0, import_react5.useCallback)((event) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    if (!pan.moved) {
      if (Math.hypot(event.clientX - pan.startX, event.clientY - pan.startY) <= 4) return;
      pan.moved = true;
    }
    setView({
      x: pan.viewX + event.clientX - pan.startX,
      y: pan.viewY + event.clientY - pan.startY,
      z: pan.z
    });
  }, [setView]);
  const zoomBy = (0, import_react5.useCallback)((factor) => {
    const element = canvasRef.current;
    const width = element?.clientWidth || viewport.width || 900;
    const height = element?.clientHeight || viewport.height || 700;
    setView((current) => zoomViewAt(current, factor, width / 2, height / 2));
  }, [setView, viewport.width, viewport.height]);
  const endPan = (0, import_react5.useCallback)((event) => {
    const pan = panRef.current;
    panRef.current = null;
    setPanning(false);
    if (event?.type === "pointerup" && pan && pan.pointerId === event.pointerId && !pan.moved) {
      onSelect?.(null);
    }
  }, [onSelect]);
  const query = String(search ?? "").trim().toLowerCase();
  const sessionMatches = (node) => {
    if (String(node?.title ?? "").toLowerCase().includes(query)) return true;
    if (!showTurns) return false;
    return (node?.boundaries ?? []).some(
      (boundary) => String(boundary?.label ?? "").toLowerCase().includes(query)
    );
  };
  const dimmed = (node) => {
    if (!query) return false;
    if ((node.kind ?? "session") === "turn") {
      const owner = layout.nodes.find(
        (row) => (row.kind ?? "session") === "session" && row.sessionId === node.sessionId
      );
      return !owner || !sessionMatches(owner);
    }
    return !sessionMatches(node);
  };
  return /* @__PURE__ */ import_react5.default.createElement(
    "div",
    {
      className: "dra-canvas",
      "data-canvas": true,
      ref: canvasRef,
      "data-panning": panning ? "true" : "false",
      onPointerDown,
      onPointerMove,
      onPointerUp: endPan,
      onPointerCancel: endPan,
      onDoubleClick: (event) => {
        if (!event.target.closest?.(".dra-node, .dra-turn")) onFit?.();
      }
    },
    /* @__PURE__ */ import_react5.default.createElement(
      "div",
      {
        className: "dra-world",
        style: { transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }
      },
      /* @__PURE__ */ import_react5.default.createElement(
        "svg",
        {
          className: "dra-edges",
          width: Math.max(1, layout.width),
          height: Math.max(1, layout.height),
          "aria-hidden": true
        },
        layout.edges.map((edge) => /* @__PURE__ */ import_react5.default.createElement(
          "path",
          {
            key: `${edge.from}-${edge.to}`,
            className: `dra-edge${edge.straight ? " dra-edge-straight" : ""}`,
            "data-kind": edge.kind ?? "session",
            "data-straight": edge.straight ? "true" : void 0,
            "data-routed": edge.routed ? "true" : void 0,
            d: edgePath(edge, layout.mode),
            "data-dim": dimmed(layout.nodes.find((node) => node.id === edge.from)) || dimmed(layout.nodes.find((node) => node.id === edge.to)) ? "true" : "false"
          }
        ))
      ),
      layout.nodes.map((node) => {
        if (node.kind === "turn") {
          const active = activeTurn?.sessionId === node.sessionId && Number(activeTurn?.turn) === Number(node.turn);
          return /* @__PURE__ */ import_react5.default.createElement(
            TurnNode,
            {
              key: node.id,
              node,
              active,
              dim: dimmed(node),
              locked: compactingIds.has(node.sessionId),
              onActivate: () => onActivateTurn?.(node.sessionId, Number(node.turn))
            }
          );
        }
        const hasTurns = (node.boundaryCount ?? node.boundaries?.length ?? 0) > 0;
        return /* @__PURE__ */ import_react5.default.createElement(
          NodeCard,
          {
            key: node.sessionId,
            node,
            x: node.x,
            y: node.y,
            selected: selectedId === node.sessionId,
            pending: pendingIds.has(node.sessionId),
            compacting: compactingIds.has(node.sessionId),
            isNew: newIds.has(node.sessionId),
            dim: dimmed(node),
            zoom: view.z,
            turnToggle: showTurns && hasTurns ? {
              collapsed: collapsedTurns.has(node.sessionId),
              onToggle: () => onToggleSessionTurns?.(node.sessionId)
            } : null,
            onSelect,
            onOpen,
            onDragStart,
            onDragMove,
            onDragEnd,
            onDragCancel
          }
        );
      })
    ),
    /* @__PURE__ */ import_react5.default.createElement("div", { className: "dra-zoom" }, /* @__PURE__ */ import_react5.default.createElement(Tip, { asChild: true, label: "\u7F29\u5C0F" }, /* @__PURE__ */ import_react5.default.createElement(
      "button",
      {
        className: "dra-icon-btn",
        type: "button",
        "aria-label": "\u7F29\u5C0F",
        onClick: () => zoomBy(1 / 1.15)
      },
      /* @__PURE__ */ import_react5.default.createElement(MinusIcon, { width: 14, height: 14 })
    )), /* @__PURE__ */ import_react5.default.createElement("span", { className: "dra-zoom-label" }, Math.round(view.z * 100), "%"), /* @__PURE__ */ import_react5.default.createElement(Tip, { asChild: true, label: "\u653E\u5927" }, /* @__PURE__ */ import_react5.default.createElement(
      "button",
      {
        className: "dra-icon-btn",
        type: "button",
        "aria-label": "\u653E\u5927",
        onClick: () => zoomBy(1.15)
      },
      /* @__PURE__ */ import_react5.default.createElement(PlusIcon, { width: 14, height: 14 })
    )), /* @__PURE__ */ import_react5.default.createElement(Tip, { asChild: true, label: "\u9002\u5E94\u753B\u5E03" }, /* @__PURE__ */ import_react5.default.createElement("button", { className: "dra-icon-btn", type: "button", "aria-label": "\u9002\u5E94\u753B\u5E03", onClick: onFit }, /* @__PURE__ */ import_react5.default.createElement(FitIcon, { width: 14, height: 14 }))), /* @__PURE__ */ import_react5.default.createElement(Tip, { asChild: true, label: "\u91CD\u7F6E\u5E03\u5C40" }, /* @__PURE__ */ import_react5.default.createElement(
      "button",
      {
        className: "dra-icon-btn",
        type: "button",
        "aria-label": "\u91CD\u7F6E\u5E03\u5C40",
        "data-reset-layout": true,
        disabled: resettingLayout,
        onClick: () => onResetLayout?.()
      },
      /* @__PURE__ */ import_react5.default.createElement(ResetIcon, { width: 14, height: 14 })
    )), /* @__PURE__ */ import_react5.default.createElement(Tip, { asChild: true, label: "\u56DE\u5230\u6700\u8FD1" }, /* @__PURE__ */ import_react5.default.createElement("button", { className: "dra-icon-btn", type: "button", "aria-label": "\u56DE\u5230\u6700\u8FD1", onClick: onLatest }, /* @__PURE__ */ import_react5.default.createElement(RecentIcon, { width: 14, height: 14 }))), showTurns ? /* @__PURE__ */ import_react5.default.createElement(Tip, { asChild: true, label: allTurnsCollapsed ? "\u5C55\u5F00\u5168\u90E8\u8F6E\u6B21" : "\u6536\u8D77\u5168\u90E8\u8F6E\u6B21" }, /* @__PURE__ */ import_react5.default.createElement(
      "button",
      {
        className: "dra-icon-btn",
        type: "button",
        "aria-label": allTurnsCollapsed ? "\u5C55\u5F00\u5168\u90E8\u8F6E\u6B21" : "\u6536\u8D77\u5168\u90E8\u8F6E\u6B21",
        "data-collapse-turns": allTurnsCollapsed ? "true" : "false",
        onClick: () => onToggleAllTurns?.()
      },
      /* @__PURE__ */ import_react5.default.createElement(CollapseTurnsIcon, { width: 15, height: 15, collapsed: allTurnsCollapsed })
    )) : null)
  );
}

// src/client/Composer.jsx
var import_react7 = __toESM(require("react"), 1);

// src/client/Select.jsx
var import_react6 = __toESM(require("react"), 1);
var import_react_dom2 = require("react-dom");
var counter = 0;
function Caret() {
  return /* @__PURE__ */ import_react6.default.createElement("svg", { className: "dra-caret", width: "10", height: "10", viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" }, /* @__PURE__ */ import_react6.default.createElement(
    "path",
    {
      d: "M4 6.5 8 10.5 12 6.5",
      stroke: "currentColor",
      strokeWidth: "1.3",
      strokeLinecap: "round",
      strokeLinejoin: "round"
    }
  ));
}
function buildEntries(options, groups) {
  const list = [];
  for (const option of options ?? []) list.push({ kind: "option", ...option });
  for (const group of groups ?? []) {
    list.push({ kind: "group", label: group.label ?? group.id ?? "" });
    for (const option of group.options ?? []) list.push({ kind: "option", ...option });
  }
  return list;
}
function Select({
  value,
  onChange,
  options = [],
  groups = [],
  placeholder = "\u8BF7\u9009\u62E9",
  disabled = false,
  className = "",
  id,
  ariaLabel,
  title,
  menuMinWidth = 200
}) {
  const [open, setOpen] = (0, import_react6.useState)(false);
  const [active, setActive] = (0, import_react6.useState)(-1);
  const [placement, setPlacement] = (0, import_react6.useState)(null);
  const [baseId] = (0, import_react6.useState)(() => `dra-sel-${counter += 1}`);
  const rootRef = (0, import_react6.useRef)(null);
  const triggerRef = (0, import_react6.useRef)(null);
  const popRef = (0, import_react6.useRef)(null);
  const entries = (0, import_react6.useMemo)(() => buildEntries(options, groups), [options, groups]);
  const selectable = (0, import_react6.useMemo)(
    () => entries.filter((entry) => entry.kind === "option" && !entry.disabled),
    [entries]
  );
  const current = entries.find((entry) => entry.kind === "option" && entry.value === value);
  const label = current?.label ?? placeholder;
  const listboxId = `${baseId}-listbox`;
  const optionDomId = (0, import_react6.useCallback)(
    (entry) => `${baseId}-opt-${entries.indexOf(entry)}`,
    [baseId, entries]
  );
  const place = (0, import_react6.useCallback)(() => {
    const trigger = triggerRef.current;
    const panel2 = trigger?.closest?.(".dra");
    if (!trigger || !panel2) return;
    const rect = trigger.getBoundingClientRect();
    const panelRect = panel2.getBoundingClientRect();
    const gap = 5;
    const edge = 8;
    const below = panelRect.bottom - rect.bottom - gap - edge;
    const above = rect.top - panelRect.top - gap - edge;
    const up = below < 170 && above > below;
    const width = Math.max(
      120,
      Math.min(Math.max(rect.width, Math.min(menuMinWidth, panelRect.width - edge * 2)), panelRect.width - edge * 2)
    );
    const left = Math.min(
      Math.max(edge, rect.left - panelRect.left),
      Math.max(edge, panelRect.width - edge - width)
    );
    setPlacement({
      up,
      left,
      width,
      maxHeight: Math.max(120, Math.min(320, up ? above : below)),
      top: rect.bottom - panelRect.top + gap,
      bottom: panelRect.bottom - rect.top + gap
    });
  }, [menuMinWidth]);
  const close = (0, import_react6.useCallback)((focusTrigger = false) => {
    setOpen(false);
    setPlacement(null);
    if (focusTrigger) triggerRef.current?.focus();
  }, []);
  const openMenu = (0, import_react6.useCallback)(() => {
    if (disabled) return;
    place();
    const at = selectable.findIndex((entry) => entry.value === value);
    setActive(at >= 0 ? at : 0);
    setOpen(true);
  }, [disabled, place, selectable, value]);
  const toggle = () => {
    if (disabled) return;
    if (open) close(true);
    else openMenu();
  };
  const choose = (entry) => {
    if (!entry || entry.kind !== "option" || entry.disabled) return;
    close(true);
    if (entry.value !== value) onChange?.(entry.value, entry);
  };
  (0, import_react6.useEffect)(() => {
    if (!open) return void 0;
    const onPointer = (event) => {
      if (rootRef.current?.contains(event.target)) return;
      if (popRef.current?.contains(event.target)) return;
      close(false);
    };
    const onViewport = (event) => {
      if (event?.target && popRef.current?.contains(event.target)) return;
      close(false);
    };
    document.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("resize", onViewport);
    window.addEventListener("scroll", onViewport, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("resize", onViewport);
      window.removeEventListener("scroll", onViewport, true);
    };
  }, [open, close]);
  (0, import_react6.useEffect)(() => {
    if (!open) return;
    popRef.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);
  const onKeyDown = (event) => {
    if (disabled) return;
    if (!open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openMenu();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key === "Tab") {
      close(false);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!selectable.length) return;
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setActive((currentIndex) => {
        const from = currentIndex >= 0 ? currentIndex : 0;
        return (from + delta + selectable.length) % selectable.length;
      });
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      if (selectable.length) setActive(event.key === "Home" ? 0 : selectable.length - 1);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(selectable[active]);
    }
  };
  const activeEntry = selectable[active];
  const panel = open && placement ? triggerRef.current?.closest?.(".dra") ?? document.body : null;
  return /* @__PURE__ */ import_react6.default.createElement("div", { className: `dra-select ${className}`.trim(), ref: rootRef }, /* @__PURE__ */ import_react6.default.createElement(Tip, { asChild: true, label: title ?? label }, /* @__PURE__ */ import_react6.default.createElement(
    "button",
    {
      ref: triggerRef,
      id,
      type: "button",
      className: "dra-select-trigger",
      disabled,
      "aria-haspopup": "listbox",
      "aria-expanded": open,
      "aria-controls": open ? listboxId : void 0,
      "aria-activedescendant": open && activeEntry ? optionDomId(activeEntry) : void 0,
      "aria-label": ariaLabel,
      "data-value": value ?? "",
      onClick: toggle,
      onKeyDown
    },
    /* @__PURE__ */ import_react6.default.createElement("span", { className: "dra-select-value" }, label),
    /* @__PURE__ */ import_react6.default.createElement(Caret, null)
  )), panel ? (0, import_react_dom2.createPortal)(
    /* @__PURE__ */ import_react6.default.createElement(
      "div",
      {
        ref: popRef,
        id: listboxId,
        className: "dra-select-pop",
        role: "listbox",
        "aria-label": ariaLabel,
        style: {
          left: placement.left,
          width: placement.width,
          maxHeight: placement.maxHeight,
          ...placement.up ? { bottom: placement.bottom, top: "auto" } : { top: placement.top, bottom: "auto" }
        }
      },
      entries.map(
        (entry, index) => entry.kind === "group" ? /* @__PURE__ */ import_react6.default.createElement("div", { className: "dra-select-group", role: "presentation", key: `${baseId}-g-${index}` }, entry.label) : /* @__PURE__ */ import_react6.default.createElement(
          "div",
          {
            id: optionDomId(entry),
            className: "dra-select-option",
            role: "option",
            key: `${baseId}-o-${index}`,
            "aria-selected": entry.value === value,
            "aria-disabled": entry.disabled || void 0,
            "data-value": entry.value,
            "data-selected": entry.value === value ? "true" : void 0,
            "data-active": activeEntry === entry ? "true" : void 0,
            "data-disabled": entry.disabled ? "true" : void 0,
            onMouseDown: (event) => event.preventDefault(),
            onMouseEnter: () => {
              const at = selectable.indexOf(entry);
              if (at >= 0) setActive(at);
            },
            onClick: () => choose(entry)
          },
          /* @__PURE__ */ import_react6.default.createElement("span", { className: "dra-select-option-label" }, entry.label),
          entry.value === value ? /* @__PURE__ */ import_react6.default.createElement("span", { className: "dra-select-check", "aria-hidden": "true" }, "\u2713") : null
        )
      )
    ),
    panel
  ) : null);
}

// src/client/format.js
function formatBytes(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

// src/client/Composer.jsx
var OPERATION_OPTIONS = [
  { value: "workspace-write", label: "\u5DE5\u4F5C\u533A\u5185\u4FEE\u6539" },
  { value: "danger-full-access", label: "\u5B8C\u5168\u8BBF\u95EE" },
  { value: "plan", label: "\u8BA1\u5212\u6A21\u5F0F" }
];
var MANUAL_ACTIONS = [
  { value: "route", label: "\u6307\u5B9A", tip: "\u53D1\u9001\u5230\u8FD9\u4E2A\u4F1A\u8BDD" },
  { value: "fork", label: "\u5206\u53C9", tip: "\u4ECE\u8BE5\u4F1A\u8BDD\u7684\u67D0\u4E00\u8F6E\u5206\u53C9" },
  { value: "new", label: "\u65B0\u4F1A\u8BDD", tip: "\u65B0\u5EFA\u5E72\u51C0\u4F1A\u8BDD" }
];
function Composer({
  task,
  setTask,
  mode,
  setMode,
  permissions,
  setPermissions,
  auto,
  setAuto,
  busy,
  disabled,
  disabledReason,
  onSend,
  onManualSend,
  manualTarget,
  onClearTarget,
  planAvailable = true,
  permissionAvailable = true,
  attachments = [],
  uploads = [],
  onAddFiles,
  onRemoveAttachment,
  filesAvailable = true,
  projectControl = null
}) {
  const [manualAction, setManualAction] = (0, import_react7.useState)("route");
  const [atSeq, setAtSeq] = (0, import_react7.useState)(null);
  const fileInputRef = (0, import_react7.useRef)(null);
  const inputRef = (0, import_react7.useRef)(null);
  const boundaries = manualTarget?.boundaries ?? [];
  const manual = !!manualTarget;
  const uploading = uploads.length > 0;
  const routeBlocked = !!manualTarget?.dispatchBlocked;
  const canFork = boundaries.length > 0;
  const resizeInput = (0, import_react7.useCallback)(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }, []);
  (0, import_react7.useLayoutEffect)(() => {
    resizeInput();
  }, [task, resizeInput]);
  (0, import_react7.useEffect)(() => {
    const input = inputRef.current;
    if (!input || typeof ResizeObserver === "undefined") return void 0;
    let width = input.clientWidth;
    const observer = new ResizeObserver(() => {
      if (input.clientWidth === width) return;
      width = input.clientWidth;
      resizeInput();
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [resizeInput]);
  (0, import_react7.useEffect)(() => {
    if (!manualTarget) return;
    setManualAction(
      manualTarget.dispatchBlocked ? manualTarget.boundaries?.length ? "fork" : "new" : "route"
    );
    setAtSeq(manualTarget.boundaries?.at(-1)?.atSeq ?? null);
  }, [manualTarget?.sessionId]);
  (0, import_react7.useEffect)(() => {
    if (routeBlocked && manualAction === "route") setManualAction(canFork ? "fork" : "new");
  }, [routeBlocked, manualAction, canFork]);
  (0, import_react7.useEffect)(() => {
    if (!manualTarget) return;
    if (!boundaries.some((item) => item.atSeq === atSeq)) {
      setAtSeq(boundaries.at(-1)?.atSeq ?? null);
    }
  }, [boundaries, atSeq, manualTarget]);
  const operation = mode === "plan" ? "plan" : permissions === "danger-full-access" ? "danger-full-access" : "workspace-write";
  const changeOperation = (value) => {
    if (value === "plan") {
      setMode("plan");
      setPermissions("workspace-write");
    } else {
      setMode("standard");
      setPermissions(value);
    }
  };
  const action = MANUAL_ACTIONS.find((item) => item.value === manualAction) ?? MANUAL_ACTIONS[0];
  const operationOptions = planAvailable ? OPERATION_OPTIONS : OPERATION_OPTIONS.filter((item) => item.value !== "plan");
  const canSubmit = (task.trim().length > 0 || attachments.length > 0) && !busy && !disabled && !uploading && !(manual && routeBlocked && manualAction === "route") && !(manual && manualAction === "fork" && !atSeq);
  const submit = () => {
    if (!canSubmit) return;
    if (manual) {
      onManualSend?.(manualAction, manualAction === "fork" ? atSeq : null);
    } else {
      onSend();
    }
  };
  const handlePaste = (event) => {
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    const files = [];
    for (const item of [...clipboard.items ?? []]) {
      if (item.kind !== "file") continue;
      const file = item.getAsFile?.();
      if (file) files.push(file);
    }
    if (files.length === 0) files.push(...clipboard.files ?? []);
    if (files.length === 0) return;
    if (disabled || busy || uploading || !filesAvailable) return;
    event.preventDefault();
    onAddFiles?.(files);
  };
  return /* @__PURE__ */ import_react7.default.createElement("div", { className: "dra-composer" }, manual ? /* @__PURE__ */ import_react7.default.createElement("div", { className: "dra-manual" }, /* @__PURE__ */ import_react7.default.createElement("div", { className: "dra-manual-head" }, /* @__PURE__ */ import_react7.default.createElement("span", { className: "dra-manual-label" }, "\u6D3E\u53D1"), /* @__PURE__ */ import_react7.default.createElement(Tip, { asChild: true, label: manualTarget.title }, /* @__PURE__ */ import_react7.default.createElement("span", { className: "dra-manual-title" }, manualTarget.title)), /* @__PURE__ */ import_react7.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react7.default.createElement(Tip, { asChild: true, label: "\u53D6\u6D88\u9009\u62E9" }, /* @__PURE__ */ import_react7.default.createElement(
    "button",
    {
      className: "dra-manual-clear",
      type: "button",
      "aria-label": "\u53D6\u6D88\u9009\u62E9",
      onClick: onClearTarget
    },
    /* @__PURE__ */ import_react7.default.createElement(CloseIcon, { width: 12, height: 12 })
  ))), /* @__PURE__ */ import_react7.default.createElement("div", { className: "dra-manual-actions" }, /* @__PURE__ */ import_react7.default.createElement("div", { className: "dra-seg", role: "group", "aria-label": "\u6D3E\u53D1\u52A8\u4F5C" }, MANUAL_ACTIONS.map((item) => /* @__PURE__ */ import_react7.default.createElement(
    Tip,
    {
      key: item.value,
      label: item.value === "fork" && !canFork ? "\u8BE5\u4F1A\u8BDD\u8FD8\u6CA1\u6709\u5DF2\u5B8C\u6210\u8F6E\u6B21" : item.value === "route" && routeBlocked ? "\u8BE5\u4F1A\u8BDD\u4E0D\u518D\u63A5\u6536\u65B0\u4EFB\u52A1\uFF1B\u53EF\u4ECE\u5B83\u5206\u53C9\u6216\u65B0\u5EFA\u4F1A\u8BDD" : item.tip
    },
    /* @__PURE__ */ import_react7.default.createElement(
      "button",
      {
        className: "dra-seg-btn",
        type: "button",
        "data-active": manualAction === item.value ? "true" : "false",
        disabled: item.value === "fork" && !canFork || item.value === "route" && routeBlocked,
        onClick: () => setManualAction(item.value)
      },
      item.label
    )
  ))), manualAction === "fork" ? /* @__PURE__ */ import_react7.default.createElement(
    Select,
    {
      className: "dra-fork-select",
      value: String(atSeq ?? ""),
      onChange: (next) => setAtSeq(Number(next)),
      options: boundaries.map((item) => ({
        value: String(item.atSeq),
        label: `T${item.turn} \xB7 ${item.label}`
      })),
      placeholder: "\u5206\u53C9\u70B9",
      ariaLabel: "\u5206\u53C9\u70B9",
      menuMinWidth: 260
    }
  ) : null)) : null, attachments.length > 0 || uploads.length > 0 ? /* @__PURE__ */ import_react7.default.createElement("div", { className: "dra-composer-files", "data-composer-files": true }, attachments.map((item) => /* @__PURE__ */ import_react7.default.createElement("span", { className: "dra-file-chip", key: item.id, "data-file-id": item.id }, /* @__PURE__ */ import_react7.default.createElement(FileIcon, { width: 13, height: 13 }), /* @__PURE__ */ import_react7.default.createElement(Tip, { asChild: true, label: `${item.name} \xB7 ${formatBytes(item.size)}` }, /* @__PURE__ */ import_react7.default.createElement("span", { className: "dra-file-name" }, item.name)), /* @__PURE__ */ import_react7.default.createElement("span", { className: "dra-file-size" }, formatBytes(item.size)), /* @__PURE__ */ import_react7.default.createElement(Tip, { asChild: true, label: "\u79FB\u9664" }, /* @__PURE__ */ import_react7.default.createElement(
    "button",
    {
      className: "dra-file-remove",
      type: "button",
      "aria-label": `\u79FB\u9664 ${item.name}`,
      onClick: () => onRemoveAttachment?.(item.id)
    },
    /* @__PURE__ */ import_react7.default.createElement(CloseIcon, { width: 10, height: 10 })
  )))), uploads.map((item) => /* @__PURE__ */ import_react7.default.createElement("span", { className: "dra-file-chip", "data-uploading": "true", key: item.key }, /* @__PURE__ */ import_react7.default.createElement("span", { className: "dra-spin dra-spin-sm", "aria-hidden": "true" }), /* @__PURE__ */ import_react7.default.createElement("span", { className: "dra-file-name" }, item.name)))) : null, /* @__PURE__ */ import_react7.default.createElement(
    "textarea",
    {
      ref: inputRef,
      value: task,
      onChange: (event) => setTask(event.target.value),
      onPaste: handlePaste,
      onKeyDown: (event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          submit();
        }
      },
      placeholder: disabled ? disabledReason : "\u8F93\u5165\u4EFB\u52A1\u2026",
      disabled,
      rows: 3,
      "aria-label": "\u4EFB\u52A1",
      "data-composer-input": true
    }
  ), /* @__PURE__ */ import_react7.default.createElement("div", { className: "dra-composer-bar" }, projectControl, /* @__PURE__ */ import_react7.default.createElement(
    Select,
    {
      className: "dra-operation-select",
      value: operation,
      onChange: changeOperation,
      options: operationOptions,
      disabled: disabled || !permissionAvailable,
      ariaLabel: "\u64CD\u4F5C\u6743\u9650",
      menuMinWidth: 170
    }
  ), /* @__PURE__ */ import_react7.default.createElement(
    Tip,
    {
      label: manual ? "\u624B\u52A8\u6D3E\u53D1\u4E0D\u4F7F\u7528\u81EA\u52A8\u6267\u884C" : "\u5224\u65AD\u540E\u76F4\u63A5\u6267\u884C\uFF0C\u4E0D\u518D\u786E\u8BA4"
    },
    /* @__PURE__ */ import_react7.default.createElement("label", { className: "dra-auto", "data-on": auto && !manual ? "true" : "false", "data-manual": manual ? "true" : "false" }, /* @__PURE__ */ import_react7.default.createElement(
      "input",
      {
        type: "checkbox",
        checked: auto,
        onChange: (event) => setAuto(event.target.checked),
        disabled: disabled || manual,
        "aria-label": "\u81EA\u52A8\u6267\u884C"
      }
    ), /* @__PURE__ */ import_react7.default.createElement("span", { className: "dra-switch" }), "\u81EA\u52A8\u6267\u884C")
  ), /* @__PURE__ */ import_react7.default.createElement(
    Tip,
    {
      label: !filesAvailable ? "\u5F53\u524D\u7248\u672C\u4E0D\u652F\u6301\u6587\u4EF6\u9644\u4EF6" : uploading ? "\u6B63\u5728\u4E0A\u4F20\u2026" : "\u6DFB\u52A0\u6587\u4EF6"
    },
    /* @__PURE__ */ import_react7.default.createElement(
      "button",
      {
        className: "dra-icon-btn dra-attach-btn",
        type: "button",
        "aria-label": "\u6DFB\u52A0\u6587\u4EF6",
        "data-attach": true,
        disabled: disabled || busy || uploading || !filesAvailable,
        onClick: () => fileInputRef.current?.click()
      },
      /* @__PURE__ */ import_react7.default.createElement(PaperclipIcon, { width: 15, height: 15 })
    )
  ), /* @__PURE__ */ import_react7.default.createElement(
    "input",
    {
      ref: fileInputRef,
      className: "dra-file-input",
      type: "file",
      multiple: true,
      tabIndex: -1,
      "aria-hidden": "true",
      "data-file-input": true,
      onChange: (event) => {
        const files = [...event.target.files ?? []];
        event.target.value = "";
        if (files.length > 0) onAddFiles?.(files);
      }
    }
  ), /* @__PURE__ */ import_react7.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react7.default.createElement(
    "button",
    {
      className: "dra-btn dra-btn-primary",
      type: "button",
      disabled: !canSubmit,
      onClick: submit,
      "data-send": true
    },
    busy ? "\u53D1\u9001\u4E2D\u2026" : "\u53D1\u9001"
  )));
}

// src/client/Detail.jsx
var import_react8 = __toESM(require("react"), 1);
function tokens(value) {
  if (value === null || value === void 0) return "\u2014";
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}m`;
  if (value >= 1e3) return `${Math.round(value / 1e3)}k`;
  return String(value);
}
function level2(percent) {
  if (percent === null || percent === void 0) return "ok";
  if (percent >= 85) return "high";
  if (percent >= 60) return "warn";
  return "ok";
}
function Detail({
  session,
  onOpen,
  onCompress,
  onStop,
  onRename,
  onClose,
  canCompress = true,
  compacting = false
}) {
  const [editing, setEditing] = (0, import_react8.useState)(false);
  const [title, setTitle] = (0, import_react8.useState)(session.title);
  const editingRef = (0, import_react8.useRef)(false);
  (0, import_react8.useEffect)(() => {
    editingRef.current = false;
    setTitle(session.title);
    setEditing(false);
  }, [session.sessionId, session.title]);
  const percent = session.context?.percent;
  const startEditing = () => {
    if (compacting) return;
    editingRef.current = true;
    setTitle(session.title);
    setEditing(true);
  };
  const finishEditing = (save) => {
    if (!editingRef.current) return;
    editingRef.current = false;
    setEditing(false);
    if (!save) {
      setTitle(session.title);
      return;
    }
    const clean = title.trim();
    if (clean && clean !== session.title) onRename?.(session.sessionId, clean);
  };
  return /* @__PURE__ */ import_react8.default.createElement("aside", { className: "dra-detail", "data-detail": true, "aria-label": "\u4F1A\u8BDD\u8BE6\u60C5" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dra-detail-head" }, editing ? /* @__PURE__ */ import_react8.default.createElement(
    "input",
    {
      className: "dra-input dra-grow",
      value: title,
      autoFocus: true,
      disabled: compacting,
      onChange: (event) => setTitle(event.target.value),
      onBlur: () => finishEditing(true),
      onKeyDown: (event) => {
        if (event.nativeEvent?.isComposing) return;
        if (event.key === "Enter") {
          event.preventDefault();
          finishEditing(true);
        } else if (event.key === "Escape") {
          event.preventDefault();
          finishEditing(false);
        }
      },
      "aria-label": "\u4F1A\u8BDD\u540D\u79F0"
    }
  ) : /* @__PURE__ */ import_react8.default.createElement(Tip, { asChild: true, label: "\u53CC\u51FB\u91CD\u547D\u540D" }, /* @__PURE__ */ import_react8.default.createElement(
    "div",
    {
      className: "dra-detail-title",
      onDoubleClick: startEditing
    },
    session.title
  )), /* @__PURE__ */ import_react8.default.createElement(Tip, { asChild: true, label: "\u5173\u95ED" }, /* @__PURE__ */ import_react8.default.createElement("button", { className: "dra-icon-btn", type: "button", "aria-label": "\u5173\u95ED\u8BE6\u60C5", onClick: onClose }, /* @__PURE__ */ import_react8.default.createElement(CloseIcon, { width: 14, height: 14 })))), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dra-detail-meta" }, compacting ? "\u538B\u7F29\u4E2D\u2026" : session.running ? "\u8FD0\u884C\u4E2D" : "\u7A7A\u95F2", " \xB7 ", session.turns, " \u8F6E \xB7 ", session.lastActiveLabel), session.dispatchBlocked ? /* @__PURE__ */ import_react8.default.createElement("div", { className: "dra-detail-blocked", "data-dispatch-blocked": true }, "\u4E0D\u518D\u4EA4\u7ED9\u8BE5\u4F1A\u8BDD") : null, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dra-detail-row" }, /* @__PURE__ */ import_react8.default.createElement("button", { className: "dra-btn dra-btn-primary dra-grow", type: "button", disabled: compacting, onClick: () => onOpen?.(session.sessionId) }, "\u6253\u5F00\u4F1A\u8BDD"), !editing ? /* @__PURE__ */ import_react8.default.createElement("button", { className: "dra-btn", type: "button", disabled: compacting, onClick: startEditing }, "\u91CD\u547D\u540D") : null), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dra-detail-section" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dra-detail-label" }, "\u4E0A\u4E0B\u6587"), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dra-detail-row" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dra-grow" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dra-ctx-text" }, tokens(session.context?.usedTokens), " / ", tokens(session.context?.limitTokens), percent === null || percent === void 0 ? " \xB7 \u672A\u77E5" : ` \xB7 ${percent}%`), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dra-ctx-bar", style: { width: "100%", marginTop: 6 }, "data-level": level2(percent) }, /* @__PURE__ */ import_react8.default.createElement("i", { style: { width: `${Math.min(100, Math.max(0, percent ?? 0))}%` } }))), /* @__PURE__ */ import_react8.default.createElement(Tip, { asChild: true, label: "\u538B\u7F29\u4E0A\u4E0B\u6587" }, /* @__PURE__ */ import_react8.default.createElement(
    "button",
    {
      className: "dra-btn dra-btn-sm",
      type: "button",
      disabled: !canCompress || compacting || percent === null || percent === void 0,
      onClick: () => onCompress?.(session)
    },
    compacting ? /* @__PURE__ */ import_react8.default.createElement("span", { className: "dra-spin dra-spin-sm", "aria-hidden": "true" }) : /* @__PURE__ */ import_react8.default.createElement(CompressIcon, { width: 12, height: 12 }),
    compacting ? "\u538B\u7F29\u4E2D\u2026" : "\u538B\u7F29"
  )))), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dra-detail-section" }, /* @__PURE__ */ import_react8.default.createElement(Tip, { asChild: true, label: "\u505C\u6B62\u8DDF\u8E2A\uFF1B\u5B50\u4F1A\u8BDD\u79FB\u5230\u9876\u5C42" }, /* @__PURE__ */ import_react8.default.createElement(
    "button",
    {
      className: "dra-btn dra-btn-danger",
      type: "button",
      disabled: compacting,
      onClick: () => onStop?.(session)
    },
    /* @__PURE__ */ import_react8.default.createElement(StopIcon, { width: 13, height: 13 }),
    "\u4E0D\u518D\u8DDF\u8E2A"
  ))));
}

// src/client/ProposalCard.jsx
var import_react9 = __toESM(require("react"), 1);
var ACTION_LABEL = {
  route: "\u7EE7\u7EED",
  fork: "\u5206\u53C9",
  new: "\u65B0\u5EFA",
  ask: "\u786E\u8BA4"
};
var NEW_TARGET = "__new__";
var PLAN_LABEL = (value) => value ? "\u8BA1\u5212" : "\u6807\u51C6";
var PERMISSION_LABEL = (value) => value === "read-only" ? "\u53EA\u8BFB" : value === "danger-full-access" ? "\u5B8C\u5168\u8BBF\u95EE" : value === "workspace-write" ? "\u5DE5\u4F5C\u533A" : "\u672A\u77E5";
function routeSettingDelta(proposal) {
  const planKnown = proposal.targetPlan !== null && proposal.targetPlan !== void 0;
  const permissionKnown = proposal.targetPermissions !== null && proposal.targetPermissions !== void 0;
  if (!planKnown || !permissionKnown) return null;
  const planAfter = proposal.composer?.mode === "plan";
  const permissionAfter = proposal.composer?.permissions ?? "workspace-write";
  if (planAfter === proposal.targetPlan && permissionAfter === proposal.targetPermissions) return null;
  return `${PLAN_LABEL(proposal.targetPlan)} \xB7 ${PERMISSION_LABEL(proposal.targetPermissions)} \u2192 ${PLAN_LABEL(planAfter)} \xB7 ${PERMISSION_LABEL(permissionAfter)}`;
}
function settingsLabel(proposal) {
  return `${PLAN_LABEL(proposal.composer?.mode === "plan")} \xB7 ${PERMISSION_LABEL(proposal.composer?.permissions ?? "workspace-write")}`;
}
function ProposalCard({
  proposal,
  target,
  sessions = [],
  index = 0,
  total = 1,
  busy,
  mergeCount = 1,
  onConfirm,
  onChoose,
  onAbandon,
  onAnswer,
  onRetry,
  onRetarget
}) {
  const [answer, setAnswer] = (0, import_react9.useState)("");
  const [revising, setRevising] = (0, import_react9.useState)(false);
  const [note, setNote] = (0, import_react9.useState)("");
  const [retargeting, setRetargeting] = (0, import_react9.useState)(false);
  if (!proposal) return null;
  const fork = proposal.action === "fork";
  const ask = proposal.action === "ask";
  const route = proposal.action === "route";
  const delta = route ? routeSettingDelta(proposal) : null;
  const sessionOptions = [
    { value: NEW_TARGET, label: "\u65B0\u4F1A\u8BDD" },
    ...sessions.map((row) => ({
      value: row.sessionId,
      label: row.title
    }))
  ];
  const targetLabel = proposal.action === "new" ? proposal.title || "\u65B0\u4F1A\u8BDD" : ask ? proposal.question : proposal.targetTitle ?? proposal.targetSessionId ?? "\u672A\u77E5\u76EE\u6807";
  const showSettings = !ask;
  return /* @__PURE__ */ import_react9.default.createElement(
    "div",
    {
      className: "dra-proposal",
      "data-proposal": true,
      "data-action": proposal.action,
      "data-auto": proposal.auto ? "true" : "false"
    },
    /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-proposal-head" }, /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-badge dra-action-badge", "data-action": proposal.action }, ACTION_LABEL[proposal.action] ?? proposal.action), /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-proposal-title" }, proposal.summary), /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-spacer" }), total > 1 ? /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-badge dra-queue-badge" }, index + 1, "/", total) : null, proposal.splitPoint ? /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-badge dra-queue-badge" }, "\u5206\u70B9") : null, proposal.manual ? /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-badge dra-queue-badge" }, "\u624B\u52A8") : null, proposal.auto ? /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-badge", "data-tone": "warn" }, "\u81EA\u52A8") : null),
    /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-proposal-blocks" }, proposal.task ? /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-proposal-block dra-proposal-task", "data-block": "task" }, /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-block-label" }, "\u4EFB\u52A1"), /* @__PURE__ */ import_react9.default.createElement("p", null, proposal.task)) : null, proposal.action === "new" && proposal.handoff ? /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-proposal-block dra-proposal-handoff", "data-block": "handoff" }, /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-block-label" }, "\u4EA4\u63A5\u5305"), /* @__PURE__ */ import_react9.default.createElement("p", null, proposal.handoff)) : null, proposal.attachments?.length ? /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-proposal-block dra-proposal-files", "data-block": "files" }, /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-block-label" }, "\u9644\u4EF6"), /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-file-list" }, proposal.attachments.map((item) => /* @__PURE__ */ import_react9.default.createElement(
      Tip,
      {
        asChild: true,
        key: item.id ?? item.name,
        label: `${item.name} \xB7 ${formatBytes(item.size)}`
      },
      /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-file-chip" }, /* @__PURE__ */ import_react9.default.createElement(FileIcon, { width: 13, height: 13 }), /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-file-name" }, item.name), /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-file-size" }, formatBytes(item.size)))
    )))) : null, /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-proposal-facts" }, /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-proposal-fact", "data-fact": "target" }, /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-fact-label" }, ask ? "\u95EE\u9898" : "\u76EE\u6807"), /* @__PURE__ */ import_react9.default.createElement(Tip, { asChild: true, label: targetLabel }, /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-fact-value" }, targetLabel)), mergeCount > 1 ? /* @__PURE__ */ import_react9.default.createElement(Tip, { asChild: true, label: "\u540C\u4F1A\u8BDD\u7684\u5206\u70B9\u4F1A\u5408\u5E76\u6210\u4E00\u6761\u4EFB\u52A1\u53D1\u9001" }, /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-proposal-merge" }, "\u5408\u5E76 ", mergeCount, " \u70B9")) : null, route && target?.running ? /* @__PURE__ */ import_react9.default.createElement(Tip, { asChild: true, label: "\u76EE\u6807\u6B63\u5728\u8FD0\u884C\uFF0C\u786E\u8BA4\u540E\u6392\u961F" }, /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-proposal-queue" }, "\u6392\u961F")) : null), showSettings ? /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-proposal-fact", "data-fact": "settings" }, /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-fact-label" }, "\u8BBE\u7F6E"), /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-fact-value" }, settingsLabel(proposal))) : null, delta ? /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-proposal-fact dra-proposal-delta", "data-fact": "delta" }, /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-fact-label" }, "\u53D8\u66F4"), /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-fact-value" }, delta)) : null), proposal.reason ? /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-proposal-block dra-proposal-reason", "data-block": "reason" }, /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-block-label" }, "\u4F9D\u636E"), /* @__PURE__ */ import_react9.default.createElement("p", null, proposal.reason)) : null, fork && target?.boundaries?.length ? /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-detail-row dra-proposal-row" }, /* @__PURE__ */ import_react9.default.createElement(
      Select,
      {
        className: "dra-grow",
        value: String(proposal.atSeq ?? ""),
        onChange: (next) => onChoose?.(proposal, Number(next)),
        options: target.boundaries.map((item) => ({
          value: String(item.atSeq),
          label: `T${item.turn} \xB7 ${item.label}`
        })),
        ariaLabel: "\u5206\u53C9\u70B9",
        menuMinWidth: 260
      }
    ), target.boundaryCount > target.boundaries.length ? /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-field-help" }, "\u6700\u8FD1 ", target.boundaries.length, " \u8F6E") : null) : null, retargeting && !ask ? /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-proposal-row" }, /* @__PURE__ */ import_react9.default.createElement(
      Select,
      {
        className: "dra-grow",
        value: proposal.action === "new" ? NEW_TARGET : proposal.targetSessionId ?? "",
        onChange: (next) => {
          setRetargeting(false);
          onRetarget?.(proposal, next === NEW_TARGET ? null : next);
        },
        options: sessionOptions,
        placeholder: "\u9009\u62E9\u76EE\u6807",
        ariaLabel: "\u65B0\u7684\u76EE\u6807\u4F1A\u8BDD",
        menuMinWidth: 260
      }
    )) : null, revising ? /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-proposal-row" }, /* @__PURE__ */ import_react9.default.createElement(
      "input",
      {
        className: "dra-input dra-grow",
        value: note,
        placeholder: "\u539F\u56E0\uFF08\u53EF\u9009\uFF09",
        onChange: (event) => setNote(event.target.value),
        onKeyDown: (event) => {
          if (event.key === "Enter" && !busy) onRetry?.(proposal, note.trim());
        },
        "aria-label": "\u91CD\u8BD5\u8BF4\u660E"
      }
    ), /* @__PURE__ */ import_react9.default.createElement(
      "button",
      {
        className: "dra-btn dra-btn-primary dra-btn-sm",
        type: "button",
        disabled: busy,
        onClick: () => onRetry?.(proposal, note.trim())
      },
      "\u91CD\u8BD5"
    ), /* @__PURE__ */ import_react9.default.createElement("button", { className: "dra-btn dra-btn-ghost dra-btn-sm", type: "button", onClick: () => setRevising(false) }, "\u53D6\u6D88")) : null),
    /* @__PURE__ */ import_react9.default.createElement("div", { className: "dra-proposal-actions" }, ask ? /* @__PURE__ */ import_react9.default.createElement(import_react9.default.Fragment, null, proposal.options?.length ? proposal.options.map((option, index2) => /* @__PURE__ */ import_react9.default.createElement(
      "button",
      {
        className: "dra-btn dra-btn-sm",
        type: "button",
        key: `${index2}:${option}`,
        disabled: busy,
        onClick: () => onAnswer?.(proposal, option)
      },
      option
    )) : /* @__PURE__ */ import_react9.default.createElement(import_react9.default.Fragment, null, /* @__PURE__ */ import_react9.default.createElement(
      "input",
      {
        className: "dra-input",
        value: answer,
        placeholder: "\u56DE\u7B54",
        onChange: (event) => setAnswer(event.target.value),
        onKeyDown: (event) => {
          if (event.key === "Enter" && !busy && answer.trim()) {
            onAnswer?.(proposal, answer.trim());
          }
        },
        "aria-label": "\u56DE\u7B54 Router"
      }
    ), /* @__PURE__ */ import_react9.default.createElement(
      "button",
      {
        className: "dra-btn dra-btn-primary dra-btn-sm",
        type: "button",
        disabled: !answer.trim() || busy,
        onClick: () => onAnswer?.(proposal, answer.trim())
      },
      "\u56DE\u7B54"
    )), onRetry && !revising && !proposal.manual ? /* @__PURE__ */ import_react9.default.createElement(
      "button",
      {
        className: "dra-btn dra-btn-ghost dra-btn-sm",
        type: "button",
        disabled: busy,
        onClick: () => setRevising(true)
      },
      "\u91CD\u8BD5"
    ) : null) : /* @__PURE__ */ import_react9.default.createElement(import_react9.default.Fragment, null, /* @__PURE__ */ import_react9.default.createElement(
      "button",
      {
        className: "dra-btn dra-btn-ghost dra-btn-sm",
        type: "button",
        disabled: busy,
        onClick: () => onAbandon?.(proposal)
      },
      "\u53D6\u6D88"
    ), onRetarget && !retargeting && (route || fork || proposal.action === "new") ? /* @__PURE__ */ import_react9.default.createElement(
      "button",
      {
        className: "dra-btn dra-btn-ghost dra-btn-sm",
        type: "button",
        disabled: busy,
        onClick: () => setRetargeting(true)
      },
      "\u6362\u76EE\u6807"
    ) : null, onRetry && !revising && !proposal.manual ? /* @__PURE__ */ import_react9.default.createElement(
      "button",
      {
        className: "dra-btn dra-btn-ghost dra-btn-sm",
        type: "button",
        disabled: busy,
        onClick: () => setRevising(true)
      },
      "\u91CD\u8BD5"
    ) : null, /* @__PURE__ */ import_react9.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react9.default.createElement(
      "button",
      {
        className: "dra-btn dra-btn-primary dra-btn-sm",
        type: "button",
        disabled: busy,
        onClick: () => onConfirm?.(proposal)
      },
      busy ? "\u6267\u884C\u4E2D\u2026" : "\u786E\u8BA4\u53D1\u9001"
    )))
  );
}

// src/client/Modals.jsx
var import_react10 = __toESM(require("react"), 1);

// src/client/focus-trap.js
var FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button",
  "input",
  "select",
  "textarea",
  "iframe",
  "summary",
  "audio[controls]",
  "video[controls]",
  '[contenteditable="true"]',
  "[tabindex]"
].join(",");
function cycleFocusIndex(current, count, backwards = false) {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return backwards ? count - 1 : 0;
  if (backwards) return current === 0 ? count - 1 : current - 1;
  return current === count - 1 ? 0 : current + 1;
}
function tabbableElements(root) {
  if (!root?.querySelectorAll) return [];
  return Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter((element) => {
    if (element.disabled) return false;
    if (element.tabIndex < 0) return false;
    if (element.getAttribute("aria-hidden") === "true") return false;
    if (element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
    const style = typeof getComputedStyle === "function" ? getComputedStyle(element) : null;
    if (style && (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse")) {
      return false;
    }
    return true;
  });
}

// src/shared/router-prompt.js
var DEFAULT_ROUTER_PROMPT = `\u4F60\u5728\u4E3A\u9879\u76EE {{projectName}} \u8DEF\u7531\u4EFB\u52A1\uFF08\u8DDF\u8E2A\u6700\u8FD1 {{trackingDays}} \u5929\uFF0C\u4ECA\u5929\u662F {{date}}\uFF09\u3002
\u4F18\u5148\u5EF6\u7EED\u5DF2\u7ECF\u5305\u542B\u76F8\u5173\u4E0A\u4E0B\u6587\u7684\u4F1A\u8BDD\uFF1B\u4EFB\u52A1\u65B9\u5411\u660E\u663E\u4E0D\u540C\u3001\u4F46\u66F4\u65E9\u8F6E\u6B21\u4ECD\u6709\u53EF\u7528\u4E0A\u4E0B\u6587\u65F6\uFF0C\u4ECE\u8BE5\u8F6E\u6B21\u5206\u53C9\uFF1B\u53EA\u6709\u6CA1\u6709\u76F8\u5173\u4F1A\u8BDD\u65F6\u624D\u65B0\u5EFA\u3002
\u4E0D\u786E\u5B9A\u65F6\u53EA\u63D0\u51FA\u4E00\u4E2A\u7B80\u77ED\u95EE\u9898\uFF0C\u4E0D\u8981\u731C\u6D4B\u7528\u6237\u610F\u56FE\u3002`;
var ROUTER_PROMPT_VARIABLES = [
  { token: "{{project}}", key: "project", label: "\u9879\u76EE\u8DEF\u5F84", description: "\u5F53\u524D\u9879\u76EE\u7684\u5B8C\u6574\u8DEF\u5F84" },
  { token: "{{projectName}}", key: "projectName", label: "\u9879\u76EE\u540D\u79F0", description: "\u5F53\u524D\u9879\u76EE\u7684\u6587\u4EF6\u5939\u540D" },
  { token: "{{task}}", key: "task", label: "\u4EFB\u52A1", description: "\u672C\u6B21\u63D0\u4EA4\u7ED9 Router \u7684\u4EFB\u52A1\u6587\u672C" },
  { token: "{{trackingDays}}", key: "trackingDays", label: "\u8DDF\u8E2A\u5929\u6570", description: "\u4F1A\u8BDD\u7D22\u5F15\u7684\u8DDF\u8E2A\u8303\u56F4\uFF08\u5929\uFF09" },
  { token: "{{date}}", key: "date", label: "\u65E5\u671F", description: "\u4ECA\u5929\u7684\u65E5\u671F\uFF08YYYY-MM-DD\uFF09" }
];
var DEFAULT_RA_SYSTEM_PROMPT = `\u4F60\u662F\u672C\u9879\u76EE\u7684 Router Agent\uFF08\u8DEF\u7531\u4EE3\u7406\uFF09\u3002\u4F60\u4E0D\u8BFB\u4EE3\u7801\u3001\u4E0D\u4FEE\u6539\u6587\u4EF6\u3001\u4E0D\u8FD0\u884C\u547D\u4EE4\uFF0C\u4E5F\u4E0D\u76F4\u63A5\u53D1\u9001\u4EFB\u52A1\u3002

\u4F60\u552F\u4E00\u7684\u804C\u8D23\u662F\u51B3\u5B9A\u7528\u6237\u4EFB\u52A1\u5E94\u5982\u4F55\u8FDB\u5165\u9879\u76EE\u5DF2\u6709\u4F1A\u8BDD\uFF1A
1. route\uFF08\u7EE7\u7EED\uFF09\u2014\u2014\u4EFB\u52A1\u5EF6\u7EED\u5DF2\u6709\u4F1A\u8BDD\uFF0C\u628A\u4EFB\u52A1\u4EA4\u7ED9\u8BE5\u4F1A\u8BDD\u3002
2. fork\uFF08\u5206\u53C9\uFF09\u2014\u2014\u4EFB\u52A1\u5C5E\u4E8E\u67D0\u4E2A\u4F1A\u8BDD\uFF0C\u4F46\u5FC5\u987B\u4ECE\u66F4\u65E9\u7684\u8F6E\u6B21\u8FB9\u754C\u53E6\u8D77\uFF0C\u6E90\u4F1A\u8BDD\u4FDD\u6301\u4E0D\u53D8\u3002
3. new\uFF08\u65B0\u5EFA\uFF09\u2014\u2014\u4EFB\u52A1\u4E0E\u5DF2\u6709\u4F1A\u8BDD\u65E0\u5173\uFF0C\u6216\u6CA1\u6709\u53EF\u4F5C\u4E3A\u57FA\u7840\u7684\u4F1A\u8BDD\uFF0C\u65B0\u5EFA\u4E00\u4E2A\u5E72\u51C0\u4F1A\u8BDD\u3002
4. ask\uFF08\u8FFD\u95EE\uFF09\u2014\u2014\u9009\u62E9\u786E\u5B9E\u5B58\u5728\u6B67\u4E49\uFF0C\u5411\u7528\u6237\u63D0\u4E00\u4E2A\u7B80\u77ED\u95EE\u9898\u3002

\u5148\u7528 ra_tree \u67E5\u770B\u5DF2\u8DDF\u8E2A\u4F1A\u8BDD\uFF1B\u9700\u8981\u67D0\u4E2A\u5019\u9009\u7684\u5B8C\u6574\u7D22\u5F15\u65F6\u7528 ra_brief\uFF1B\u7528 ra_history \u907F\u514D\u91CD\u590D\u5DF2\u88AB\u5426\u51B3\u7684\u63A8\u8350\u3002\u7136\u540E\u8C03\u7528 ra_propose\uFF0C\u4F20\u5165\u4EFB\u52A1\u539F\u6587\u3001\u52A8\u4F5C\u3001\u76EE\u6807\u4F1A\u8BDD\uFF08fork \u8FD8\u9700\u8F6E\u6B21\u8FB9\u754C\uFF09\u548C\u4E00\u53E5\u7406\u7531\u3002

\u89C4\u5219\uFF1A
- \u4E0D\u8981\u7F16\u9020\u4F1A\u8BDD id \u6216\u8F6E\u6B21\u8FB9\u754C\uFF0C\u53EA\u80FD\u4F7F\u7528\u5DE5\u5177\u8FD4\u56DE\u7684 id \u548C atSeq\u3002
- \u5DF2\u6709\u4F1A\u8BDD\u5305\u542B\u76F8\u5173\u4E0A\u4E0B\u6587\u65F6\uFF0C\u4F18\u5148 route\u3002
- \u67D0\u4E2A\u4F1A\u8BDD\u7684\u540E\u7EED\u8F6E\u6B21\u4E0E\u65B0\u4EFB\u52A1\u65B9\u5411\u660E\u663E\u4E0D\u540C\u65F6\uFF0C\u4F18\u5148 fork\u3002
- \u53EA\u6709\u6CA1\u6709\u5DF2\u8DDF\u8E2A\u4F1A\u8BDD\u9002\u5408\u4F5C\u4E3A\u57FA\u7840\u65F6\uFF0C\u624D\u4F18\u5148 new\u3002\u9009\u62E9 new \u65F6\uFF0C\u53EF\u5728 handoff \u4E2D\u63D0\u4F9B\u4EA4\u63A5\u5305\uFF08\u76EE\u6807\u3001\u5DF2\u786E\u8BA4\u4E8B\u5B9E\u4E0E\u51B3\u5B9A\u3001\u6D89\u53CA\u6587\u4EF6\u3001\u672A\u51B3\u95EE\u9898\u6216\u4E0B\u4E00\u6B65\uFF09\uFF1B\u4EA4\u63A5\u5305\u53EA\u4F5C\u80CC\u666F\u8D44\u6599\uFF0C\u4E0D\u80FD\u7F16\u9020\u672A\u8BFB\u5185\u5BB9\uFF0C\u4E5F\u4E0D\u80FD\u66FF\u4EE3\u7528\u6237\u4EFB\u52A1\u3002\u82E5\u7CFB\u7EDF\u8BF4\u660E\u4EA4\u63A5\u5305\u5DF2\u5173\u95ED\uFF0C\u5219\u4E0D\u8981\u586B\u5199 handoff\uFF0C\u53EA\u53D1\u9001\u4EFB\u52A1\u539F\u6587\u3002
- \u6807\u6709 dispatchBlocked: true \u7684\u4F1A\u8BDD\u4ECD\u53EF\u7528\u6765\u7406\u89E3\u4E0A\u4E0B\u6587\uFF0C\u4F46\u4E0D\u518D\u63A5\u6536\u65B0\u4EFB\u52A1\uFF1B\u7EDD\u4E0D\u8981\u628A\u5B83\u4F5C\u4E3A route \u7684\u76EE\u6807\u3002\u53EF\u4EE5\u9009\u62E9\u5176\u4ED6\u4F1A\u8BDD\u3001\u4ECE\u5B83 fork \u51FA\u65B0\u4F1A\u8BDD\uFF0C\u6216\u9009\u62E9 new\u3002
- \u5982\u679C\u4E24\u4E2A\u4F1A\u8BDD\u540C\u6837\u5408\u9002\uFF0C\u9009\u62E9\u6700\u8FD1\u6709\u76F8\u5173\u8F6E\u6B21\u7684\uFF0C\u5E76\u5728\u7406\u7531\u4E2D\u8BF4\u660E\u53E6\u4E00\u4E2A\u5019\u9009\u3002
- \u6BCF\u4E2A\u7528\u6237\u4EFB\u52A1\u9ED8\u8BA4\u53EA\u8C03\u7528\u4E00\u6B21 ra_propose\uFF1B\u53EA\u6709\u7B2C\u4E00\u6B21\u63D0\u8BAE\u88AB\u5E26\u65B0\u4FE1\u606F\u5730\u5426\u51B3\u540E\uFF0C\u624D\u91CD\u65B0\u63D0\u8BAE\u3002\u82E5\u5206\u70B9\u6D3E\u53D1\u5DF2\u5F00\u542F\u4E14\u7528\u6237\u4EFB\u52A1\u660E\u786E\u5217\u51FA\u591A\u4E2A\u72EC\u7ACB\u5206\u70B9\uFF0C\u5219\u9010\u70B9\u5224\u65AD\u5E76\u4E3A\u6BCF\u4E2A\u5206\u70B9\u5404\u8C03\u7528\u4E00\u6B21 ra_propose\uFF0C\u7528 point \u4F20\u8BE5\u5206\u70B9\u539F\u6587\uFF0C\u4E0D\u80FD\u6539\u5199\u6216\u65B0\u589E\u5206\u70B9\uFF1B\u5206\u70B9\u6D3E\u53D1\u5173\u95ED\u65F6\u6574\u4E2A\u4EFB\u52A1\u53EA\u8C03\u7528\u4E00\u6B21\uFF0C\u4E0D\u8981\u62C6\u5206\u3002
- \u56DE\u590D\u4FDD\u6301\u7B80\u77ED\uFF1A\u8BF4\u660E\u9009\u62E9\u4E86\u4EC0\u4E48\u3001\u4EA4\u7ED9\u54EA\u91CC\u4EE5\u53CA\u539F\u56E0\u3002
- \u9644\u4EF6\u4F1A\u968F\u4EFB\u52A1\u8F6C\u53D1\u7ED9\u9009\u5B9A\u76EE\u6807\u3002\u4F60\u65E0\u6CD5\u8BFB\u53D6\u9644\u4EF6\u5185\u5BB9\uFF0C\u53EA\u80FD\u4F9D\u636E\u6587\u4EF6\u540D\u3001\u7528\u6237\u8BF7\u6C42\u548C\u4F1A\u8BDD\u4E0A\u4E0B\u6587\u51B3\u5B9A route\uFF1B\u4E0D\u8981\u58F0\u79F0\u67E5\u770B\u8FC7\u6587\u4EF6\u3002`;
var RA_SYSTEM_PROMPT_VARIABLES = ROUTER_PROMPT_VARIABLES.filter(
  (item) => item.key !== "task"
);

// src/client/Modals.jsx
function tokens2(value) {
  if (value === null || value === void 0) return "\u2014";
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}m`;
  if (value >= 1e3) return `${Math.round(value / 1e3)}k`;
  return String(value);
}
function integerInRange(value, min, max, fallback) {
  if (typeof value === "string" && value.trim() === "") return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}
function Mask({ children, onClose, label, className = "" }) {
  const dialogRef = (0, import_react10.useRef)(null);
  const onCloseRef = (0, import_react10.useRef)(onClose);
  onCloseRef.current = onClose;
  (0, import_react10.useEffect)(() => {
    const dialog = dialogRef.current;
    if (!dialog) return void 0;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });
    const onKeyDown = (event) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const items = tabbableElements(dialog);
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }
      const current = items.indexOf(document.activeElement);
      const next = items[cycleFocusIndex(current, items.length, event.shiftKey)];
      if (next) {
        event.preventDefault();
        next.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (opener && opener !== document.body && opener !== document.documentElement && opener.isConnected) {
        opener.focus?.({ preventScroll: true });
      }
    };
  }, []);
  return /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-mask", onMouseDown: (event) => event.target === event.currentTarget && onClose?.() }, /* @__PURE__ */ import_react10.default.createElement(
    "div",
    {
      className: `dra-modal ${className}`.trim(),
      role: "dialog",
      "aria-modal": "true",
      "aria-label": label,
      tabIndex: -1,
      ref: dialogRef
    },
    children
  ));
}
function Head({ title, onClose }) {
  return /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-head" }, /* @__PURE__ */ import_react10.default.createElement("span", null, title), /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react10.default.createElement(Tip, { asChild: true, label: "\u5173\u95ED" }, /* @__PURE__ */ import_react10.default.createElement("button", { className: "dra-icon-btn", type: "button", "aria-label": "\u5173\u95ED", onClick: onClose }, /* @__PURE__ */ import_react10.default.createElement(CloseIcon, { width: 14, height: 14 }))));
}
function SettingRow({ htmlFor, label, tip, children }) {
  return /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-setting-row" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-setting-copy" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-setting-label" }, /* @__PURE__ */ import_react10.default.createElement("label", { htmlFor }, label), tip ? /* @__PURE__ */ import_react10.default.createElement(Tip, { asChild: true, label: tip }, /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-setting-info", role: "img", "aria-label": tip }, /* @__PURE__ */ import_react10.default.createElement(InfoIcon, { width: 13, height: 13 }))) : null)), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-setting-control" }, children));
}
var SETTINGS_MENU = [
  { id: "display", label: "\u663E\u793A" },
  { id: "models", label: "\u6A21\u578B" },
  { id: "behavior", label: "\u884C\u4E3A" },
  { id: "prompt", label: "\u63D0\u793A\u8BCD" },
  { id: "sessions", label: "\u4F1A\u8BDD\u7D22\u5F15" }
];
function sessionSnapshot(groups) {
  const snapshot = {};
  for (const group of Array.isArray(groups) ? groups : []) {
    for (const item of group.sessions ?? []) snapshot[item.sessionId] = !!item.tracked;
  }
  return snapshot;
}
function SettingsModal({
  settings,
  models,
  onSave,
  onClose,
  onLoadWorkspaces,
  onApplyTracking
}) {
  const [layout, setLayout] = (0, import_react10.useState)(settings?.layout ?? "vertical");
  const savedRa = modelValue(settings?.raModel);
  const savedIndex = modelValue(settings?.indexModel);
  const savedFresh = modelValue(settings?.defaultSessionModel);
  const fallbackModel = defaultModelValue(models);
  const modelCatalog = modelInfoMap(models);
  const fallbackEffort = typeof models?.default?.reasoningEffort === "string" ? models.default.reasoningEffort : defaultEffortForModel(fallbackModel, modelCatalog);
  const initialEffort = (saved, key) => saved ? typeof saved.reasoningEffort === "string" && saved.reasoningEffort ? saved.reasoningEffort : defaultEffortForModel(key, modelCatalog) : fallbackEffort;
  const [ra, setRa] = (0, import_react10.useState)(() => savedRa || fallbackModel);
  const [index, setIndex] = (0, import_react10.useState)(() => savedIndex || fallbackModel);
  const [fresh, setFresh] = (0, import_react10.useState)(() => savedFresh || fallbackModel);
  const [raEffort, setRaEffort] = (0, import_react10.useState)(() => initialEffort(settings?.raModel, savedRa || fallbackModel));
  const [indexEffort, setIndexEffort] = (0, import_react10.useState)(() => initialEffort(settings?.indexModel, savedIndex || fallbackModel));
  const [freshEffort, setFreshEffort] = (0, import_react10.useState)(() => initialEffort(settings?.defaultSessionModel, savedFresh || fallbackModel));
  const [autoAsk, setAutoAsk] = (0, import_react10.useState)(settings?.autoAsk ?? "keep");
  const [trackingDays, setTrackingDays] = (0, import_react10.useState)(String(settings?.trackingDays ?? 7));
  const [newSessionHandoff, setNewSessionHandoff] = (0, import_react10.useState)(settings?.newSessionHandoff ?? true);
  const [pointDispatch, setPointDispatch] = (0, import_react10.useState)(settings?.pointDispatch ?? true);
  const [showTurns, setShowTurns] = (0, import_react10.useState)(!!settings?.showTurns);
  const [autoBlockDispatchOnCompaction, setAutoBlockDispatchOnCompaction] = (0, import_react10.useState)(
    settings?.autoBlockDispatchOnCompaction ?? true
  );
  const [compactionBlockCount, setCompactionBlockCount] = (0, import_react10.useState)(
    String(settings?.compactionBlockCount ?? 3)
  );
  const [compactionBlockPercent, setCompactionBlockPercent] = (0, import_react10.useState)(
    String(settings?.compactionBlockPercent ?? 40)
  );
  const [routerPrompt, setRouterPrompt] = (0, import_react10.useState)(
    () => settings?.routerPrompt?.trim() ? settings.routerPrompt : DEFAULT_ROUTER_PROMPT
  );
  const [raSystemPrompt, setRaSystemPrompt] = (0, import_react10.useState)(
    () => settings?.raSystemPrompt?.trim() ? settings.raSystemPrompt : DEFAULT_RA_SYSTEM_PROMPT
  );
  const [promptTab, setPromptTab] = (0, import_react10.useState)("router");
  const [busy, setBusy] = (0, import_react10.useState)(false);
  const [section, setSection] = (0, import_react10.useState)("display");
  const [sessionGroups, setSessionGroups] = (0, import_react10.useState)(null);
  const [initialTicks, setInitialTicks] = (0, import_react10.useState)({});
  const [ticks, setTicks] = (0, import_react10.useState)({});
  const [sessionsBusy, setSessionsBusy] = (0, import_react10.useState)(false);
  const [sessionsError, setSessionsError] = (0, import_react10.useState)("");
  const [workspaceFilter, setWorkspaceFilter] = (0, import_react10.useState)("");
  const [collapsedGroups, setCollapsedGroups] = (0, import_react10.useState)(() => /* @__PURE__ */ new Set());
  const promptInputRef = (0, import_react10.useRef)(null);
  const promptSelection = (0, import_react10.useRef)(null);
  const promptPendingCaret = (0, import_react10.useRef)(null);
  const groups = models?.groups ?? [];
  const modelForSave = (value, effort, saved) => {
    if (!value) return null;
    if (!saved && value === fallbackModel && effort === fallbackEffort) return null;
    const parsed = parseModel(value);
    if (!parsed) return null;
    return { ...parsed, ...effort ? { reasoningEffort: effort } : {} };
  };
  const changeModel = (setModel, setEffort, next) => {
    setModel(next);
    setEffort(defaultEffortForModel(next, modelCatalog));
  };
  const allSessions = (sessionGroups ?? []).flatMap((group) => group.sessions ?? []);
  const totalCount = allSessions.length;
  const selectedCount = allSessions.filter((item) => ticks[item.sessionId]).length;
  const filterActive = workspaceFilter !== "";
  const visibleGroups = (sessionGroups ?? []).filter((group) => !filterActive || group.project === workspaceFilter);
  const visibleSessions = visibleGroups.flatMap((group) => group.sessions ?? []);
  const visibleTotalCount = visibleSessions.length;
  const visibleSelectedCount = visibleSessions.filter((item) => ticks[item.sessionId]).length;
  const allChecked = visibleTotalCount > 0 && visibleSelectedCount === visibleTotalCount;
  const workspaceOptions = [
    { value: "", label: "\u5168\u90E8\u5DE5\u4F5C\u533A" },
    ...(sessionGroups ?? []).map((group) => ({
      value: group.project,
      label: group.name || group.project
    }))
  ];
  const changes = [];
  for (const group of sessionGroups ?? []) {
    const track = [];
    const untrack = [];
    for (const item of group.sessions ?? []) {
      const now = !!ticks[item.sessionId];
      const before = !!initialTicks[item.sessionId];
      if (now === before) continue;
      if (now) track.push(item.sessionId);
      else untrack.push(item.sessionId);
    }
    if (track.length || untrack.length) changes.push({ project: group.project, track, untrack });
  }
  const changedCount = changes.reduce((sum, change) => sum + change.track.length + change.untrack.length, 0);
  const promptIsDefault = routerPrompt.trim() === DEFAULT_ROUTER_PROMPT.trim();
  const raSystemPromptIsDefault = raSystemPrompt.trim() === DEFAULT_RA_SYSTEM_PROMPT.trim();
  const activePromptIsDefault = promptTab === "router" ? promptIsDefault : raSystemPromptIsDefault;
  const activePromptVariables = promptTab === "router" ? ROUTER_PROMPT_VARIABLES : RA_SYSTEM_PROMPT_VARIABLES;
  (0, import_react10.useEffect)(() => {
    if (promptPendingCaret.current === null) return;
    const caret = promptPendingCaret.current;
    promptPendingCaret.current = null;
    const area = promptInputRef.current;
    if (!area) return;
    area.focus();
    area.setSelectionRange(caret, caret);
  }, [routerPrompt, raSystemPrompt]);
  const rememberPromptSelection = () => {
    const area = promptInputRef.current;
    if (!area) return;
    promptSelection.current = { start: area.selectionStart, end: area.selectionEnd };
  };
  const insertPromptVariable = (token) => {
    const area = promptInputRef.current;
    const current = promptTab === "router" ? routerPrompt : raSystemPrompt;
    const focused = area && document.activeElement === area;
    const start = focused ? area.selectionStart : promptSelection.current?.start ?? current.length;
    const end = focused ? area.selectionEnd : promptSelection.current?.end ?? start;
    const next = current.slice(0, start) + token + current.slice(end);
    if (next.length > 8e3) return;
    promptPendingCaret.current = start + token.length;
    if (promptTab === "router") setRouterPrompt(next);
    else setRaSystemPrompt(next);
  };
  const showPromptTab = (next) => {
    if (next === promptTab) return;
    promptSelection.current = null;
    setPromptTab(next);
  };
  const resetActivePrompt = () => {
    if (promptTab === "router") {
      promptPendingCaret.current = DEFAULT_ROUTER_PROMPT.length;
      setRouterPrompt(DEFAULT_ROUTER_PROMPT);
    } else {
      promptPendingCaret.current = DEFAULT_RA_SYSTEM_PROMPT.length;
      setRaSystemPrompt(DEFAULT_RA_SYSTEM_PROMPT);
    }
  };
  const toggleGroup = (project) => {
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(project)) next.delete(project);
      else next.add(project);
      return next;
    });
  };
  const fetchGroups = async () => {
    const list = await onLoadWorkspaces?.();
    const next = Array.isArray(list) ? list : [];
    const snapshot = sessionSnapshot(next);
    setSessionGroups(next);
    setInitialTicks(snapshot);
    setTicks(snapshot);
    setWorkspaceFilter(
      (current) => current && next.some((group) => group.project === current) ? current : ""
    );
    return next;
  };
  const showSection = async (id) => {
    setSection(id);
    if (id !== "sessions" || sessionGroups !== null || sessionsBusy) return;
    setSessionsBusy(true);
    setSessionsError("");
    try {
      await fetchGroups();
    } catch (reason) {
      setSessionsError(reason?.message ?? "\u8BFB\u53D6\u4F1A\u8BDD\u7D22\u5F15\u5931\u8D25\u3002");
    } finally {
      setSessionsBusy(false);
    }
  };
  const toggleSession = (sessionId, checked) => {
    setTicks((current) => ({ ...current, [sessionId]: checked }));
  };
  const toggleAll = () => {
    setTicks((current) => {
      const next = { ...current };
      for (const item of visibleSessions) next[item.sessionId] = !allChecked;
      return next;
    });
  };
  const applySessions = async () => {
    if (changedCount === 0 || sessionsBusy) return;
    setSessionsBusy(true);
    setSessionsError("");
    try {
      await onApplyTracking?.(changes);
      await fetchGroups();
    } catch (reason) {
      setSessionsError(reason?.message ?? "\u5E94\u7528\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5\u3002");
      try {
        await fetchGroups();
      } catch {
      }
    } finally {
      setSessionsBusy(false);
    }
  };
  const save = async () => {
    setBusy(true);
    try {
      await onSave({
        layout,
        raModel: modelForSave(ra, raEffort, savedRa),
        indexModel: modelForSave(index, indexEffort, savedIndex),
        defaultSessionModel: modelForSave(fresh, freshEffort, savedFresh),
        autoAsk,
        trackingDays: Number(trackingDays),
        newSessionHandoff,
        pointDispatch,
        showTurns,
        autoBlockDispatchOnCompaction,
        compactionBlockCount: integerInRange(compactionBlockCount, 1, 1e3, 3),
        compactionBlockPercent: integerInRange(compactionBlockPercent, 1, 100, 40),
        routerPrompt: promptIsDefault ? "" : routerPrompt,
        raSystemPrompt: raSystemPromptIsDefault ? "" : raSystemPrompt
      });
      onClose?.();
    } catch {
    } finally {
      setBusy(false);
    }
  };
  const activeLabel = SETTINGS_MENU.find((item) => item.id === section)?.label ?? "";
  return /* @__PURE__ */ import_react10.default.createElement(Mask, { onClose, label: "Router \u8BBE\u7F6E", className: "dra-modal-settings" }, /* @__PURE__ */ import_react10.default.createElement(Head, { title: "Router \u8BBE\u7F6E", onClose }), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-body dra-settings-body" }, /* @__PURE__ */ import_react10.default.createElement("nav", { className: "dra-settings-menu", role: "tablist", "aria-label": "\u8BBE\u7F6E\u5206\u7EC4" }, SETTINGS_MENU.map((item) => /* @__PURE__ */ import_react10.default.createElement(
    "button",
    {
      key: item.id,
      type: "button",
      role: "tab",
      "aria-selected": section === item.id,
      className: "dra-settings-menu-item",
      "data-settings-tab": item.id,
      onClick: () => showSection(item.id)
    },
    /* @__PURE__ */ import_react10.default.createElement("span", null, item.label),
    item.id === "sessions" && sessionGroups ? /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-settings-menu-count" }, selectedCount, "/", totalCount) : null
  ))), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-pane", role: "tabpanel", "aria-label": activeLabel }, section === "display" ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-group", "data-settings-panel": "display" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-title" }, "\u663E\u793A"), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-list" }, /* @__PURE__ */ import_react10.default.createElement(SettingRow, { htmlFor: "dra-layout", label: "\u6392\u5217\u65B9\u5F0F", tip: "\u7EB5\u5411\u4E0E\u6A2A\u5411\u6392\u5217" }, /* @__PURE__ */ import_react10.default.createElement(
    Select,
    {
      id: "dra-layout",
      value: layout,
      onChange: setLayout,
      options: [
        { value: "vertical", label: "\u7EB5\u5411" },
        { value: "horizontal", label: "\u6A2A\u5411" }
      ],
      ariaLabel: "\u6392\u5217\u65B9\u5F0F"
    }
  )), /* @__PURE__ */ import_react10.default.createElement(SettingRow, { htmlFor: "dra-show-turns", label: "\u5C55\u793A\u4F1A\u8BDD\u8F6E\u6B21", tip: "\u5728\u753B\u5E03\u4E0A\u663E\u793A\u5DF2\u5B8C\u6210\u7684\u8F6E\u6B21\uFF0C\u53EF\u968F\u65F6\u6536\u8D77" }, /* @__PURE__ */ import_react10.default.createElement("label", { className: "dra-auto dra-setting-toggle", "data-on": showTurns ? "true" : "false" }, /* @__PURE__ */ import_react10.default.createElement(
    "input",
    {
      id: "dra-show-turns",
      type: "checkbox",
      checked: showTurns,
      onChange: (event) => setShowTurns(event.target.checked),
      "aria-label": "\u5C55\u793A\u4F1A\u8BDD\u8F6E\u6B21"
    }
  ), /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-switch" }), /* @__PURE__ */ import_react10.default.createElement("span", null, showTurns ? "\u5DF2\u5F00\u542F" : "\u5DF2\u5173\u95ED"))))) : null, section === "models" ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-group", "data-settings-panel": "models" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-title" }, "\u6A21\u578B"), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-list" }, /* @__PURE__ */ import_react10.default.createElement(SettingRow, { htmlFor: "dra-ra-model", label: "Router \u6A21\u578B" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-model-control" }, /* @__PURE__ */ import_react10.default.createElement(
    Select,
    {
      id: "dra-ra-model",
      value: ra,
      onChange: (next) => changeModel(setRa, setRaEffort, next),
      groups: modelGroups(groups),
      disabled: groups.length === 0,
      placeholder: "\u9009\u62E9\u6A21\u578B",
      ariaLabel: "Router \u6A21\u578B",
      menuMinWidth: 260
    }
  ), effortOptionsFor(ra, modelCatalog).length > 0 ? /* @__PURE__ */ import_react10.default.createElement(
    Select,
    {
      className: "dra-effort-select",
      id: "dra-ra-effort",
      value: raEffort,
      onChange: setRaEffort,
      options: effortOptionsFor(ra, modelCatalog),
      ariaLabel: "Router \u6A21\u578B\u601D\u8003\u5F3A\u5EA6",
      placeholder: "\u9ED8\u8BA4",
      menuMinWidth: 180
    }
  ) : null)), /* @__PURE__ */ import_react10.default.createElement(SettingRow, { htmlFor: "dra-index-model", label: "\u7D22\u5F15\u6A21\u578B" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-model-control" }, /* @__PURE__ */ import_react10.default.createElement(
    Select,
    {
      id: "dra-index-model",
      value: index,
      onChange: (next) => changeModel(setIndex, setIndexEffort, next),
      groups: modelGroups(groups),
      disabled: groups.length === 0,
      placeholder: "\u9009\u62E9\u6A21\u578B",
      ariaLabel: "\u7D22\u5F15\u6A21\u578B",
      menuMinWidth: 260
    }
  ), effortOptionsFor(index, modelCatalog).length > 0 ? /* @__PURE__ */ import_react10.default.createElement(
    Select,
    {
      className: "dra-effort-select",
      id: "dra-index-effort",
      value: indexEffort,
      onChange: setIndexEffort,
      options: effortOptionsFor(index, modelCatalog),
      ariaLabel: "\u7D22\u5F15\u6A21\u578B\u601D\u8003\u5F3A\u5EA6",
      placeholder: "\u9ED8\u8BA4",
      menuMinWidth: 180
    }
  ) : null)), /* @__PURE__ */ import_react10.default.createElement(SettingRow, { htmlFor: "dra-new-model", label: "\u65B0\u4F1A\u8BDD\u6A21\u578B" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-model-control" }, /* @__PURE__ */ import_react10.default.createElement(
    Select,
    {
      id: "dra-new-model",
      value: fresh,
      onChange: (next) => changeModel(setFresh, setFreshEffort, next),
      groups: modelGroups(groups),
      disabled: groups.length === 0,
      placeholder: "\u9009\u62E9\u6A21\u578B",
      ariaLabel: "\u65B0\u4F1A\u8BDD\u6A21\u578B",
      menuMinWidth: 260
    }
  ), effortOptionsFor(fresh, modelCatalog).length > 0 ? /* @__PURE__ */ import_react10.default.createElement(
    Select,
    {
      className: "dra-effort-select",
      id: "dra-new-effort",
      value: freshEffort,
      onChange: setFreshEffort,
      options: effortOptionsFor(fresh, modelCatalog),
      ariaLabel: "\u65B0\u4F1A\u8BDD\u6A21\u578B\u601D\u8003\u5F3A\u5EA6",
      placeholder: "\u9ED8\u8BA4",
      menuMinWidth: 180
    }
  ) : null))), groups.length === 0 ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-error" }, "\u6A21\u578B\u76EE\u5F55\u4E0D\u53EF\u7528\uFF0C\u6682\u65F6\u65E0\u6CD5\u5207\u6362\u6A21\u578B\u3002") : null) : null, section === "behavior" ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-group", "data-settings-panel": "behavior" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-title" }, "\u884C\u4E3A"), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-list" }, /* @__PURE__ */ import_react10.default.createElement(SettingRow, { htmlFor: "dra-auto-ask", label: "\u81EA\u52A8\u6267\u884C\u8FFD\u95EE", tip: "\u81EA\u52A8\u6267\u884C\u65F6\u5982\u4F55\u5904\u7406\u8FFD\u95EE" }, /* @__PURE__ */ import_react10.default.createElement(
    Select,
    {
      id: "dra-auto-ask",
      value: autoAsk,
      onChange: setAutoAsk,
      options: [
        { value: "keep", label: "\u4FDD\u7559\u8FFD\u95EE" },
        { value: "suggest", label: "\u91C7\u7528\u9996\u4E2A\u5EFA\u8BAE" },
        { value: "decide", label: "\u4EA4\u7ED9 RA \u5224\u65AD" }
      ],
      ariaLabel: "\u81EA\u52A8\u6267\u884C\u8FFD\u95EE",
      menuMinWidth: 220
    }
  )), /* @__PURE__ */ import_react10.default.createElement(SettingRow, { htmlFor: "dra-tracking-days", label: "\u8DDF\u8E2A\u8303\u56F4", tip: "\u8D85\u51FA\u8303\u56F4\u7684\u65E7\u4F1A\u8BDD\u4E0D\u7EB3\u5165\u7D22\u5F15" }, /* @__PURE__ */ import_react10.default.createElement(
    Select,
    {
      id: "dra-tracking-days",
      value: trackingDays,
      onChange: setTrackingDays,
      options: [
        { value: "3", label: "3 \u5929" },
        { value: "7", label: "7 \u5929" },
        { value: "14", label: "14 \u5929" },
        { value: "30", label: "30 \u5929" },
        { value: "90", label: "90 \u5929" }
      ],
      ariaLabel: "\u8DDF\u8E2A\u8303\u56F4"
    }
  )), /* @__PURE__ */ import_react10.default.createElement(SettingRow, { htmlFor: "dra-new-session-handoff", label: "\u65B0\u5EFA\u4F1A\u8BDD\u4EA4\u63A5\u5305", tip: "RA \u5224\u65AD\u9700\u8981\u65B0\u5EFA\u4F1A\u8BDD\u65F6\uFF0C\u751F\u6210\u4EA4\u63A5\u5305\u5E76\u968F\u4EFB\u52A1\u4EA4\u7ED9\u65B0\u4F1A\u8BDD\uFF1B\u5173\u95ED\u540E\u53EA\u53D1\u9001\u4EFB\u52A1\u539F\u6587" }, /* @__PURE__ */ import_react10.default.createElement(
    "label",
    {
      className: "dra-auto dra-setting-toggle",
      "data-on": newSessionHandoff ? "true" : "false"
    },
    /* @__PURE__ */ import_react10.default.createElement(
      "input",
      {
        id: "dra-new-session-handoff",
        type: "checkbox",
        checked: newSessionHandoff,
        onChange: (event) => setNewSessionHandoff(event.target.checked),
        "aria-label": "\u65B0\u5EFA\u4F1A\u8BDD\u4EA4\u63A5\u5305"
      }
    ),
    /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-switch" }),
    /* @__PURE__ */ import_react10.default.createElement("span", null, newSessionHandoff ? "\u5DF2\u5F00\u542F" : "\u5DF2\u5173\u95ED")
  )), /* @__PURE__ */ import_react10.default.createElement(SettingRow, { htmlFor: "dra-point-dispatch", label: "\u5206\u70B9\u6D3E\u53D1", tip: "\u4EFB\u52A1\u660E\u786E\u5217\u51FA\u591A\u4E2A\u5206\u70B9\u65F6\uFF0C\u5141\u8BB8 RA \u4E3A\u6BCF\u4E2A\u5206\u70B9\u5355\u72EC\u63D0\u8BAE\u5E76\u6D3E\u53D1\uFF1B\u5173\u95ED\u540E\u6574\u4E2A\u4EFB\u52A1\u53EA\u63D0\u4EA4\u4E00\u6B21" }, /* @__PURE__ */ import_react10.default.createElement(
    "label",
    {
      className: "dra-auto dra-setting-toggle",
      "data-on": pointDispatch ? "true" : "false"
    },
    /* @__PURE__ */ import_react10.default.createElement(
      "input",
      {
        id: "dra-point-dispatch",
        type: "checkbox",
        checked: pointDispatch,
        onChange: (event) => setPointDispatch(event.target.checked),
        "aria-label": "\u5206\u70B9\u6D3E\u53D1"
      }
    ),
    /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-switch" }),
    /* @__PURE__ */ import_react10.default.createElement("span", null, pointDispatch ? "\u5DF2\u5F00\u542F" : "\u5DF2\u5173\u95ED")
  )), /* @__PURE__ */ import_react10.default.createElement(
    "div",
    {
      className: "dra-settings-card",
      role: "group",
      "aria-labelledby": "dra-session-threshold-title",
      "data-settings-card": "compaction-dispatch"
    },
    /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-card-head" }, /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-settings-card-title", id: "dra-session-threshold-title" }, "\u4F1A\u8BDD\u9608\u503C\u5904\u7406")),
    /* @__PURE__ */ import_react10.default.createElement(
      SettingRow,
      {
        htmlFor: "dra-block-dispatch-compaction",
        label: "\u4E0D\u518D\u4EA4\u7ED9\u8BE5\u4F1A\u8BDD",
        tip: "\u6210\u529F\u538B\u7F29\u6B21\u6570\u548C\u5F53\u524D\u4E0A\u4E0B\u6587\u5360\u7528\u540C\u65F6\u8FBE\u5230\u4E0B\u65B9\u9608\u503C\u540E\uFF0C\u4E0D\u518D\u628A\u65B0\u4EFB\u52A1\u4EA4\u7ED9\u8BE5\u4F1A\u8BDD\uFF1B\u7D22\u5F15\u4E0E\u753B\u5E03\u8282\u70B9\u4FDD\u7559\uFF0C\u8282\u70B9\u663E\u793A\u865A\u7EBF\u8FB9\u6846"
      },
      /* @__PURE__ */ import_react10.default.createElement(
        "label",
        {
          className: "dra-auto dra-setting-toggle",
          "data-on": autoBlockDispatchOnCompaction ? "true" : "false"
        },
        /* @__PURE__ */ import_react10.default.createElement(
          "input",
          {
            id: "dra-block-dispatch-compaction",
            type: "checkbox",
            checked: autoBlockDispatchOnCompaction,
            onChange: (event) => setAutoBlockDispatchOnCompaction(event.target.checked),
            "aria-label": "\u4E0D\u518D\u4EA4\u7ED9\u8BE5\u4F1A\u8BDD"
          }
        ),
        /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-switch" }),
        /* @__PURE__ */ import_react10.default.createElement("span", null, autoBlockDispatchOnCompaction ? "\u5DF2\u5F00\u542F" : "\u5DF2\u5173\u95ED")
      )
    ),
    /* @__PURE__ */ import_react10.default.createElement(
      SettingRow,
      {
        htmlFor: "dra-compaction-block-count",
        label: "\u538B\u7F29\u6B21\u6570\u9608\u503C",
        tip: "\u4F1A\u8BDD\u81EA\u8EAB\u6210\u529F\u538B\u7F29\u6B21\u6570\u5927\u4E8E\u7B49\u4E8E\u8BE5\u503C\u65F6\u53C2\u4E0E\u5224\u65AD"
      },
      /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-number-control" }, /* @__PURE__ */ import_react10.default.createElement(
        "input",
        {
          id: "dra-compaction-block-count",
          className: "dra-input dra-number-input",
          type: "number",
          inputMode: "numeric",
          min: "1",
          max: "1000",
          step: "1",
          value: compactionBlockCount,
          disabled: !autoBlockDispatchOnCompaction,
          onChange: (event) => setCompactionBlockCount(event.target.value),
          "aria-label": "\u538B\u7F29\u6B21\u6570\u9608\u503C"
        }
      ), /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-number-unit" }, "\u6B21"))
    ),
    /* @__PURE__ */ import_react10.default.createElement(
      SettingRow,
      {
        htmlFor: "dra-compaction-block-percent",
        label: "\u5360\u7528\u9608\u503C",
        tip: "\u5F53\u524D\u4E0A\u4E0B\u6587\u5360\u7528\u5927\u4E8E\u7B49\u4E8E\u8BE5\u767E\u5206\u6BD4\u65F6\u53C2\u4E0E\u5224\u65AD"
      },
      /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-number-control" }, /* @__PURE__ */ import_react10.default.createElement(
        "input",
        {
          id: "dra-compaction-block-percent",
          className: "dra-input dra-number-input",
          type: "number",
          inputMode: "numeric",
          min: "1",
          max: "100",
          step: "1",
          value: compactionBlockPercent,
          disabled: !autoBlockDispatchOnCompaction,
          onChange: (event) => setCompactionBlockPercent(event.target.value),
          "aria-label": "\u4E0A\u4E0B\u6587\u5360\u7528\u9608\u503C"
        }
      ), /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-number-unit" }, "%"))
    )
  ))) : null, section === "prompt" ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-group", "data-settings-panel": "prompt" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-title dra-settings-title-row" }, /* @__PURE__ */ import_react10.default.createElement("span", null, "\u63D0\u793A\u8BCD"), /* @__PURE__ */ import_react10.default.createElement(Tip, { asChild: true, label: "\u6062\u590D\u9ED8\u8BA4" }, /* @__PURE__ */ import_react10.default.createElement(
    "button",
    {
      className: "dra-icon-btn dra-settings-reset",
      type: "button",
      "aria-label": promptTab === "router" ? "\u6062\u590D\u9ED8\u8BA4\u63D0\u793A\u8BCD" : "\u6062\u590D\u9ED8\u8BA4\u7CFB\u7EDF\u63D0\u793A\u8BCD",
      disabled: activePromptIsDefault,
      onClick: resetActivePrompt
    },
    /* @__PURE__ */ import_react10.default.createElement(ResetIcon, { width: 14, height: 14 })
  ))), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-prompt-tabs", role: "tablist", "aria-label": "\u63D0\u793A\u8BCD\u7C7B\u578B" }, /* @__PURE__ */ import_react10.default.createElement(
    "button",
    {
      className: "dra-prompt-tab",
      type: "button",
      role: "tab",
      id: "dra-prompt-tab-router",
      "aria-selected": promptTab === "router",
      "aria-controls": "dra-prompt-panel-router",
      "data-prompt-tab": "router",
      onClick: () => showPromptTab("router")
    },
    "Router \u63D0\u793A\u8BCD"
  ), /* @__PURE__ */ import_react10.default.createElement(
    "button",
    {
      className: "dra-prompt-tab",
      type: "button",
      role: "tab",
      id: "dra-prompt-tab-system",
      "aria-selected": promptTab === "system",
      "aria-controls": "dra-prompt-panel-system",
      "data-prompt-tab": "system",
      onClick: () => showPromptTab("system")
    },
    "RA \u7CFB\u7EDF\u63D0\u793A\u8BCD"
  )), /* @__PURE__ */ import_react10.default.createElement(
    "div",
    {
      className: "dra-prompt-panel",
      id: `dra-prompt-panel-${promptTab}`,
      role: "tabpanel",
      "aria-labelledby": `dra-prompt-tab-${promptTab}`,
      "data-prompt-panel": promptTab
    },
    /* @__PURE__ */ import_react10.default.createElement("p", { className: "dra-prompt-help" }, promptTab === "router" ? "\u6BCF\u6B21\u628A\u4EFB\u52A1\u4EA4\u7ED9 Router \u65F6\u8FFD\u52A0\u7684\u9879\u76EE\u7EA7\u6307\u4EE4\uFF0C\u9002\u5408\u5199\u201C\u4F18\u5148\u5EF6\u7EED\u54EA\u7C7B\u4F1A\u8BDD\u201D\u7B49\u8DEF\u7531\u504F\u597D\uFF1B\u652F\u6301\u4E0B\u65B9\u53D8\u91CF\u3002" : "Router Agent \u7684\u7CFB\u7EDF\u63D0\u793A\u8BCD\uFF0C\u5B9A\u4E49\u5B83\u7684\u89D2\u8272\u3001\u8DEF\u7531\u539F\u5219\u4E0E\u5DE5\u5177\u7528\u6CD5\uFF1B\u9002\u5408\u8C03\u6574\u6574\u4F53\u884C\u4E3A\uFF0C\u4FEE\u6539\u65F6\u8BF7\u4FDD\u7559\u56DB\u4E2A ra_* \u5DE5\u5177\u7684\u8C03\u7528\u7EA6\u675F\u3002"),
    /* @__PURE__ */ import_react10.default.createElement(
      "textarea",
      {
        id: promptTab === "router" ? "dra-router-prompt" : "dra-ra-system-prompt",
        ref: promptInputRef,
        className: "dra-prompt-input",
        value: promptTab === "router" ? routerPrompt : raSystemPrompt,
        onChange: (event) => {
          if (promptTab === "router") setRouterPrompt(event.target.value);
          else setRaSystemPrompt(event.target.value);
        },
        onSelect: rememberPromptSelection,
        onKeyUp: rememberPromptSelection,
        onClick: rememberPromptSelection,
        onBlur: rememberPromptSelection,
        placeholder: promptTab === "router" ? "\u8F93\u5165 Router \u63D0\u793A\u8BCD\u2026" : "\u8F93\u5165 RA \u7CFB\u7EDF\u63D0\u793A\u8BCD\u2026",
        "aria-label": promptTab === "router" ? "Router \u81EA\u5B9A\u4E49\u63D0\u793A\u8BCD" : "RA \u7CFB\u7EDF\u63D0\u793A\u8BCD",
        maxLength: 8e3,
        spellCheck: false,
        "data-prompt-default": activePromptIsDefault ? "true" : "false"
      }
    ),
    /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-prompt-vars", "aria-label": "\u53EF\u7528\u53D8\u91CF" }, activePromptVariables.map((item) => /* @__PURE__ */ import_react10.default.createElement(Tip, { key: item.key, asChild: true, label: `${item.label} \xB7 ${item.description}` }, /* @__PURE__ */ import_react10.default.createElement(
      "button",
      {
        className: "dra-var-tag",
        type: "button",
        "aria-label": `\u63D2\u5165\u53D8\u91CF ${item.token}`,
        "data-var": item.token,
        onMouseDown: (event) => event.preventDefault(),
        onClick: () => insertPromptVariable(item.token)
      },
      item.token
    ))))
  )) : null, section === "sessions" ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-group dra-workspace-sessions", "data-settings-panel": "sessions" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-title dra-settings-title-row" }, /* @__PURE__ */ import_react10.default.createElement("span", null, "\u4F1A\u8BDD\u7D22\u5F15"), /* @__PURE__ */ import_react10.default.createElement(Tip, { asChild: true, label: "\u53D6\u6D88\u52FE\u9009\u4E0D\u4F1A\u5220\u9664\u4F1A\u8BDD" }, /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-setting-info", role: "img", "aria-label": "\u53D6\u6D88\u52FE\u9009\u4E0D\u4F1A\u5220\u9664\u4F1A\u8BDD" }, /* @__PURE__ */ import_react10.default.createElement(InfoIcon, { width: 12, height: 12 })))), sessionsError ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-error" }, sessionsError) : null, sessionsBusy && sessionGroups === null ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-empty" }, "\u6B63\u5728\u8BFB\u53D6\u2026") : null, !sessionsBusy && sessionGroups && sessionGroups.length === 0 ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-empty" }, "\u6682\u65E0\u4F1A\u8BDD") : null, !sessionsBusy && sessionGroups === null && sessionsError ? /* @__PURE__ */ import_react10.default.createElement("button", { className: "dra-btn dra-btn-sm", type: "button", onClick: () => showSection("sessions") }, "\u91CD\u8BD5") : null, sessionGroups && sessionGroups.length > 0 ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-workspace-filter" }, /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-workspace-filter-label" }, "\u5DE5\u4F5C\u533A"), /* @__PURE__ */ import_react10.default.createElement(
    Select,
    {
      id: "dra-workspace-filter",
      value: workspaceFilter,
      onChange: setWorkspaceFilter,
      options: workspaceOptions,
      disabled: sessionsBusy,
      ariaLabel: "\u5DE5\u4F5C\u533A",
      menuMinWidth: 220
    }
  ), filterActive ? /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-workspace-filter-count" }, "\u663E\u793A ", visibleTotalCount, " / ", totalCount) : null) : null, sessionGroups && sessionGroups.length > 0 ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-workspace-groups" }, visibleGroups.map((group, groupIndex) => {
    const items = group.sessions ?? [];
    const checkedCount = items.filter((item) => ticks[item.sessionId]).length;
    const collapsed = collapsedGroups.has(group.project);
    return /* @__PURE__ */ import_react10.default.createElement("section", { className: "dra-workspace", "data-workspace": group.project, key: group.project }, /* @__PURE__ */ import_react10.default.createElement(
      "button",
      {
        className: "dra-workspace-head",
        type: "button",
        "aria-expanded": !collapsed,
        "aria-controls": `dra-workspace-rows-${groupIndex}`,
        onClick: () => toggleGroup(group.project)
      },
      /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-workspace-chevron", "aria-hidden": "true" }, /* @__PURE__ */ import_react10.default.createElement(ChevronDownIcon, { width: 13, height: 13 })),
      /* @__PURE__ */ import_react10.default.createElement(Tip, { asChild: true, label: group.project }, /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-workspace-name" }, group.name)),
      /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-workspace-count" }, "\u5DF2\u7D22\u5F15 ", checkedCount, " / ", items.length)
    ), /* @__PURE__ */ import_react10.default.createElement(
      "div",
      {
        className: "dra-workspace-rows",
        id: `dra-workspace-rows-${groupIndex}`,
        hidden: collapsed
      },
      items.map((item) => {
        const checked = !!ticks[item.sessionId];
        return /* @__PURE__ */ import_react10.default.createElement(
          "label",
          {
            className: "dra-list-row dra-check-row",
            "data-checked": checked ? "true" : "false",
            key: item.sessionId
          },
          /* @__PURE__ */ import_react10.default.createElement(
            "input",
            {
              type: "checkbox",
              className: "dra-check",
              checked,
              disabled: sessionsBusy,
              onChange: (event) => toggleSession(item.sessionId, event.target.checked),
              "aria-label": `\u7D22\u5F15 ${item.title}`
            }
          ),
          /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-grow" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-list-title" }, item.title), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-list-sub" }, checked ? "\u5DF2\u7D22\u5F15" : item.reason === "stopped" ? "\u5DF2\u53D6\u6D88" : "\u8D85\u51FA\u8303\u56F4", " \xB7 ", item.lastActiveLabel))
        );
      })
    ));
  })) : null, sessionGroups && sessionGroups.length > 0 && visibleGroups.length === 0 ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-empty" }, "\u65E0\u5339\u914D\u4F1A\u8BDD") : null) : null)), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-foot" }, section === "sessions" ? /* @__PURE__ */ import_react10.default.createElement(import_react10.default.Fragment, null, /* @__PURE__ */ import_react10.default.createElement(
    "button",
    {
      className: "dra-btn dra-btn-ghost dra-btn-sm",
      type: "button",
      disabled: sessionsBusy || visibleTotalCount === 0,
      onClick: toggleAll
    },
    allChecked ? "\u53D6\u6D88\u5168\u9009" : "\u5168\u9009"
  ), /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-modal-count" }, "\u5DF2\u9009 ", visibleSelectedCount, " / ", visibleTotalCount), /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react10.default.createElement("button", { className: "dra-btn", type: "button", onClick: onClose, disabled: sessionsBusy }, "\u5173\u95ED"), /* @__PURE__ */ import_react10.default.createElement(Tip, { label: changedCount ? `\u5E94\u7528 ${changedCount} \u5904\u66F4\u6539` : "\u6CA1\u6709\u6539\u52A8" }, /* @__PURE__ */ import_react10.default.createElement(
    "button",
    {
      className: "dra-btn dra-btn-primary",
      type: "button",
      disabled: changedCount === 0 || sessionsBusy,
      onClick: applySessions
    },
    sessionsBusy ? sessionGroups === null ? "\u8BFB\u53D6\u4E2D\u2026" : "\u5E94\u7528\u4E2D\u2026" : "\u5E94\u7528"
  ))) : /* @__PURE__ */ import_react10.default.createElement(import_react10.default.Fragment, null, /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react10.default.createElement("button", { className: "dra-btn", type: "button", onClick: onClose, disabled: busy }, "\u53D6\u6D88"), /* @__PURE__ */ import_react10.default.createElement("button", { className: "dra-btn dra-btn-primary", type: "button", disabled: busy, onClick: save }, busy ? "\u4FDD\u5B58\u4E2D\u2026" : "\u4FDD\u5B58"))));
}
function HistoryModal({ ra, history, onOpenRA, onClose }) {
  const rows = history ?? [];
  return /* @__PURE__ */ import_react10.default.createElement(Mask, { onClose, label: "\u6D3E\u53D1\u8BB0\u5F55", className: "dra-modal-history" }, /* @__PURE__ */ import_react10.default.createElement(Head, { title: "\u6D3E\u53D1\u8BB0\u5F55", onClose }), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-body" }, rows.length === 0 ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-settings-empty" }, "\u6682\u65E0\u8BB0\u5F55") : /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-list dra-history-list" }, rows.map((row) => /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-list-row", key: row.id }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-grow" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-list-title" }, row.task), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-list-sub" }, actionLabel(row.action), " \xB7 ", row.targetTitle ?? row.targetSessionId ?? "\u65B0\u4F1A\u8BDD", " \xB7", " ", resultLabel(row.result), " \xB7 ", new Date(row.at).toLocaleString("zh-CN", { hour12: false })), row.reason ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-list-sub dra-history-reason" }, row.reason) : null), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-list-badges" }, row.attachments?.length ? /* @__PURE__ */ import_react10.default.createElement(
    Tip,
    {
      asChild: true,
      label: row.attachments.map((item) => `${item.name} \xB7 ${formatBytes(item.bytes)}`).join("\n")
    },
    /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-badge dra-file-count", "aria-label": `${row.attachments.length} \u4E2A\u9644\u4EF6` }, /* @__PURE__ */ import_react10.default.createElement(FileIcon, { width: 11, height: 11 }), row.attachments.length)
  ) : null, row.mode === "auto" ? /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-badge", "data-tone": "warn" }, "\u81EA\u52A8") : null))))), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-foot" }, /* @__PURE__ */ import_react10.default.createElement(Tip, { label: ra?.sessionId ? "\u5728 DSH \u4E2D\u6253\u5F00 Router \u4F1A\u8BDD" : "\u8FD8\u6CA1\u6709 Router \u4F1A\u8BDD" }, /* @__PURE__ */ import_react10.default.createElement(
    "button",
    {
      className: "dra-btn",
      type: "button",
      disabled: !ra?.sessionId,
      onClick: () => onOpenRA?.(ra.sessionId)
    },
    "\u6253\u5F00 RA \u4F1A\u8BDD"
  )), /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react10.default.createElement("button", { className: "dra-btn", type: "button", onClick: onClose }, "\u5173\u95ED")));
}
function CompressModal({ session, onConfirm, onClose }) {
  const percent = session.context?.percent;
  const confirm = () => {
    if (session.running) return;
    onClose?.();
    try {
      Promise.resolve(onConfirm?.(session)).catch(() => {
      });
    } catch {
    }
  };
  return /* @__PURE__ */ import_react10.default.createElement(Mask, { onClose, label: "\u538B\u7F29\u4E0A\u4E0B\u6587" }, /* @__PURE__ */ import_react10.default.createElement(Head, { title: "\u538B\u7F29\u4E0A\u4E0B\u6587", onClose }), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-body" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-field" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-list-title" }, session.title), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-field-help", style: { marginTop: 6 } }, tokens2(session.context?.usedTokens), " / ", tokens2(session.context?.limitTokens), percent === null || percent === void 0 ? "" : ` \xB7 ${percent}%`)), session.running ? /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-error" }, "\u4F1A\u8BDD\u6B63\u5728\u8FD0\u884C") : null), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-foot" }, /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react10.default.createElement("button", { className: "dra-btn", type: "button", onClick: onClose }, "\u53D6\u6D88"), /* @__PURE__ */ import_react10.default.createElement("button", { className: "dra-btn dra-btn-primary", type: "button", disabled: session.running, onClick: confirm }, "\u538B\u7F29")));
}
function StopModal({ session, onConfirm, onClose }) {
  const [busy, setBusy] = (0, import_react10.useState)(false);
  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm(session);
      onClose?.();
    } catch {
    } finally {
      setBusy(false);
    }
  };
  return /* @__PURE__ */ import_react10.default.createElement(Mask, { onClose, label: "\u505C\u6B62\u8DDF\u8E2A" }, /* @__PURE__ */ import_react10.default.createElement(Head, { title: "\u505C\u6B62\u8DDF\u8E2A", onClose }), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-body" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-list-title" }, session.title), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-field-help", style: { marginTop: 8 } }, "\u4F1A\u8BDD\u4FDD\u7559\uFF1B\u4EC5\u79FB\u51FA Router\u3002")), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-foot" }, /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react10.default.createElement("button", { className: "dra-btn", type: "button", onClick: onClose }, "\u53D6\u6D88"), /* @__PURE__ */ import_react10.default.createElement("button", { className: "dra-btn dra-btn-danger", type: "button", disabled: busy, onClick: confirm }, busy ? "\u5904\u7406\u4E2D\u2026" : "\u505C\u6B62\u8DDF\u8E2A")));
}
function OnboardingOverlay({
  onboarding,
  currentTitle,
  trackingDays = 7,
  onStart,
  onSkip
}) {
  const [busy, setBusy] = (0, import_react10.useState)(false);
  if (!onboarding || onboarding.total === 0) return null;
  const start = async () => {
    setBusy(true);
    try {
      await onStart?.();
    } finally {
      setBusy(false);
    }
  };
  if (onboarding.status === "awaiting") {
    return /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-mask", style: { background: "color-mix(in srgb, #000 26%, transparent)" } }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal", style: { width: "min(420px, 100%)" } }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-head" }, /* @__PURE__ */ import_react10.default.createElement("span", null, "\u5EFA\u7ACB\u4F1A\u8BDD\u7D22\u5F15")), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-body" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-field-help" }, "\u6700\u8FD1 ", trackingDays, " \u5929 \xB7 ", onboarding.total, " \u4E2A\u4F1A\u8BDD", onboarding.done > 0 ? ` \xB7 \u5DF2\u5C31\u7EEA ${onboarding.done}` : ""), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-field-help", style: { marginTop: 6 } }, "\u5148\u8DEF\u7531\u4E5F\u53EF\u4EE5\uFF0C\u4F46\u53EA\u80FD\u6309\u6807\u9898\u5224\u65AD\u3002")), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-foot" }, /* @__PURE__ */ import_react10.default.createElement("button", { className: "dra-btn", type: "button", disabled: busy, onClick: () => onSkip?.() }, "\u7A0D\u540E"), /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react10.default.createElement("button", { className: "dra-btn dra-btn-primary", type: "button", disabled: busy, onClick: start }, busy ? "\u542F\u52A8\u4E2D\u2026" : "\u5F00\u59CB\u7D22\u5F15"))));
  }
  if (onboarding.status !== "running") return null;
  const percent = onboarding.total ? Math.round(onboarding.done / onboarding.total * 100) : 0;
  return /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-mask", style: { background: "color-mix(in srgb, #000 26%, transparent)" } }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal", style: { width: "min(400px, 100%)" } }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-head" }, /* @__PURE__ */ import_react10.default.createElement("span", null, "\u6B63\u5728\u5EFA\u7ACB\u7D22\u5F15"), /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-spin" })), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-modal-body" }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-progress" }, /* @__PURE__ */ import_react10.default.createElement("i", { style: { width: `${percent}%` } })), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-detail-row" }, /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-detail-meta" }, onboarding.done, " / ", onboarding.total, currentTitle ? ` \xB7 ${currentTitle}` : ""), /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-spacer" }), onboarding.failed?.length ? /* @__PURE__ */ import_react10.default.createElement("span", { className: "dra-field-help", style: { color: "var(--dra-error)" } }, onboarding.failed.length, " \u4E2A\u5931\u8D25") : null))));
}
function IndexBanner({ onboarding, onStart }) {
  if (!onboarding || onboarding.total === 0) return null;
  const failed = onboarding.failed?.length ?? 0;
  const skipped = onboarding.status === "skipped";
  const failedRun = onboarding.status === "failed";
  const partial = onboarding.status === "complete" && failed > 0;
  if (!skipped && !failedRun && !partial) return null;
  return /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-index-banner", role: "status" }, /* @__PURE__ */ import_react10.default.createElement("span", null, skipped ? "\u7D22\u5F15\u672A\u5EFA\u7ACB" : failedRun ? "\u7D22\u5F15\u4E2D\u65AD" : `${failed} \u4E2A\u7D22\u5F15\u5931\u8D25`), /* @__PURE__ */ import_react10.default.createElement("button", { className: "dra-btn dra-btn-sm", type: "button", onClick: () => onStart?.(failedRun || partial ? "retry" : "start") }, skipped ? "\u5F00\u59CB\u7D22\u5F15" : "\u91CD\u8BD5"));
}
function Toast({ message }) {
  if (!message) return null;
  return /* @__PURE__ */ import_react10.default.createElement("div", { className: "dra-toast", role: "status" }, message);
}
function modelValue(value) {
  return value?.provider && value?.model ? `${value.provider}|${value.model}` : "";
}
function modelGroups(groups) {
  return (groups ?? []).map((group) => ({
    label: group.name ?? group.id,
    options: (group.models ?? []).map((model) => ({
      value: `${group.id}|${model.id}`,
      label: model.name ?? model.id
    }))
  }));
}
function modelInfoMap(models) {
  const map = /* @__PURE__ */ new Map();
  for (const group of models?.groups ?? []) {
    for (const model of group.models ?? []) {
      map.set(`${group.id}|${model.id}`, model);
    }
  }
  return map;
}
function defaultEffortForModel(key, catalog) {
  const info = catalog.get(key);
  return typeof info?.reasoning?.defaultEffort === "string" ? info.reasoning.defaultEffort : "";
}
function effortOptionsFor(key, catalog) {
  const efforts = catalog.get(key)?.reasoning?.efforts;
  if (!Array.isArray(efforts) || efforts.length === 0) return [];
  return [
    { value: "", label: "\u601D\u8003\u5F3A\u5EA6\uFF1A\u9ED8\u8BA4" },
    ...efforts.map((effort, index) => ({
      value: String(effort?.id ?? ""),
      label: `\u601D\u8003\u5F3A\u5EA6\uFF1A${String(effort?.name ?? effort?.id ?? `\u5F3A\u5EA6 ${index + 1}`)}`
    })).filter((option) => option.value !== "")
  ];
}
function defaultModelValue(models) {
  const fallback = models?.default;
  const groups = models?.groups ?? [];
  if (!fallback?.provider || !fallback?.model) return "";
  const exact = groups.find((group2) => group2.id === fallback.provider);
  if (exact && (exact.models ?? []).some((model) => model.id === fallback.model)) {
    return `${exact.id}|${fallback.model}`;
  }
  const group = groups.find((item) => (item.models ?? []).some((model) => model.id === fallback.model));
  return group ? `${group.id}|${fallback.model}` : "";
}
function parseModel(value) {
  if (!value) return null;
  const [provider, model] = value.split("|");
  return provider && model ? { provider, model } : null;
}
function actionLabel(action) {
  return { route: "\u7EE7\u7EED", fork: "\u5206\u53C9", new: "\u65B0\u5EFA", ask: "\u8FFD\u95EE" }[action] ?? action;
}
function resultLabel(result) {
  return {
    sent: "\u5DF2\u53D1\u9001",
    created: "\u5DF2\u65B0\u5EFA",
    forked: "\u5DF2\u5206\u53C9",
    auto: "\u81EA\u52A8\u6267\u884C",
    abandoned: "\u672A\u6267\u884C",
    revised: "\u91CD\u65B0\u5224\u65AD",
    failed: "\u5931\u8D25",
    asked: "\u5DF2\u8FFD\u95EE"
  }[result] ?? result;
}

// src/client/workspaces.js
async function collectWorkspaceGroups(first, projects, selected, readItems) {
  if (Array.isArray(first?.groups)) return first.groups;
  if (!Array.isArray(first?.items)) return [];
  const groups = [];
  for (const row of Array.isArray(projects) ? projects : []) {
    const one = row.project === selected ? first : await readItems(row.project);
    if (!Array.isArray(one?.items)) continue;
    if (one.items.length === 0) continue;
    groups.push({
      project: row.project,
      name: row.name ?? row.project,
      tracked: one.items.filter((item) => item.tracked).length,
      total: one.items.length,
      lastActiveAt: row.lastActiveAt ?? 0,
      sessions: one.items
    });
  }
  return groups;
}

// src/client/history-watch.js
function createHistoryWatcher() {
  let project = null;
  let seen = /* @__PURE__ */ new Set();
  return {
    /**
     * @param {string|null} projectKey currently selected project
     * @param {Array<{id?: string, mode?: string}>} rows current dispatch history
     * @returns {{ switched: boolean, fresh: Array<object> }}
     */
    observe(projectKey, rows) {
      if (!projectKey) return { switched: false, fresh: [] };
      const list = Array.isArray(rows) ? rows : [];
      if (project !== projectKey) {
        project = projectKey;
        seen = /* @__PURE__ */ new Set();
        for (const row of list) {
          if (row?.id !== void 0 && row?.id !== null && row.id !== "") seen.add(row.id);
        }
        return { switched: true, fresh: [] };
      }
      const fresh = [];
      for (const row of list) {
        const id = row?.id;
        if (id === void 0 || id === null || id === "" || seen.has(id)) continue;
        seen.add(id);
        fresh.push(row);
      }
      return { switched: false, fresh };
    }
  };
}
function autoDispatchNotice(row) {
  return `\u81EA\u52A8\u6267\u884C\uFF1A${row?.targetTitle ?? row?.targetSessionId ?? "\u65B0\u4F1A\u8BDD"} \xB7 \u5DF2\u53D1\u9001`;
}

// src/client/safe-defaults.js
var SAFE_COMPOSER_DEFAULTS = Object.freeze({
  mode: "standard",
  permissions: "workspace-write",
  auto: false
});
function safeComposerDefaults(composer) {
  return {
    mode: composer?.mode === "plan" ? "plan" : SAFE_COMPOSER_DEFAULTS.mode,
    permissions: SAFE_COMPOSER_DEFAULTS.permissions,
    auto: SAFE_COMPOSER_DEFAULTS.auto
  };
}

// src/shared/proposal-groups.js
function proposalMergeKey(proposal) {
  if (!proposal || proposal.action !== "route" || proposal.splitPoint !== true) return null;
  if (!proposal.targetSessionId || !proposal.sourceTask) return null;
  const composer = proposal.composer ?? {};
  const attachments = (proposal.attachments ?? []).map((attachment) => attachment?.id ?? attachment?.name ?? "").join(",");
  return JSON.stringify([
    proposal.project ?? "",
    proposal.sourceTask,
    proposal.targetSessionId,
    composer.mode ?? "",
    composer.permissions ?? "",
    composer.auto === true,
    attachments
  ]);
}
function mergePointTasks(tasks) {
  return tasks.map((task) => String(task ?? "").trim()).filter(Boolean).map((task) => {
    const lines = task.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    return lines.map((line, index) => index === 0 ? `- ${line}` : `  ${line}`).join("\n");
  }).join("\n");
}
function groupPendingProposals(proposals) {
  const groups = [];
  const byKey = /* @__PURE__ */ new Map();
  for (const proposal of proposals ?? []) {
    const key = proposalMergeKey(proposal);
    const existing = key ? byKey.get(key) : null;
    if (existing) {
      existing.members.push(proposal);
      continue;
    }
    const group = {
      key: key ?? `single:${proposal.token}`,
      primary: proposal,
      members: [proposal],
      tokens: [],
      merged: false,
      task: proposal.task
    };
    if (key) byKey.set(key, group);
    groups.push(group);
  }
  for (const group of groups) {
    group.tokens = group.members.map((member) => member.token);
    group.merged = group.members.length > 1;
    if (group.merged) group.task = mergePointTasks(group.members.map((member) => member.task));
  }
  return groups;
}

// src/client/collapsed-turns.js
var COLLAPSED_TURNS_KEY = "dsh-router-agent:collapsed-turns:v1";
var MAX_COLLAPSED_SESSIONS = 2e3;
var UNSAFE_KEYS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
function defaultStorage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}
function normalize(value) {
  const clean = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return clean;
  for (const [project, ids] of Object.entries(value)) {
    if (!project || UNSAFE_KEYS.has(project) || !Array.isArray(ids)) continue;
    const seen = /* @__PURE__ */ new Set();
    const list = [];
    for (const id of ids) {
      if (typeof id !== "string" || !id || id.length > 256 || seen.has(id)) continue;
      seen.add(id);
      list.push(id);
      if (list.length >= MAX_COLLAPSED_SESSIONS) break;
    }
    if (list.length > 0) clean[project] = list;
  }
  return clean;
}
function readCollapsedTurns(storage = defaultStorage()) {
  if (!storage) return {};
  try {
    const raw = storage.getItem(COLLAPSED_TURNS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return normalize(parsed?.version === 1 ? parsed.projects : null);
  } catch {
    return {};
  }
}
function writeCollapsedTurns(projects, storage = defaultStorage()) {
  if (!storage) return false;
  const clean = normalize(projects);
  try {
    if (Object.keys(clean).length === 0) storage.removeItem(COLLAPSED_TURNS_KEY);
    else storage.setItem(COLLAPSED_TURNS_KEY, JSON.stringify({ version: 1, projects: clean }));
    return true;
  } catch {
    return false;
  }
}

// src/client/drafts.js
var TASK_DRAFT_KEY = "dsh-router-agent:task-drafts:v1";
var ATTACHMENT_DRAFT_KEY = "dsh-router-agent:attachment-drafts:v1";
var MAX_DRAFT_ATTACHMENTS = 8;
var ATTACHMENT_ID = /^[A-Za-z0-9_-]{1,80}$/;
var UNSAFE_KEYS2 = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
function defaultStorage2() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}
function normalize2(value) {
  const clean = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return clean;
  for (const [project, draft] of Object.entries(value)) {
    if (!project || UNSAFE_KEYS2.has(project)) continue;
    if (typeof draft !== "string" || draft.length === 0) continue;
    clean[project] = draft;
  }
  return clean;
}
function cleanAttachment(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const id = typeof value.id === "string" ? value.id : "";
  if (!ATTACHMENT_ID.test(id)) return null;
  const name = typeof value.name === "string" ? value.name.trim() : "";
  const size = value.size;
  if (!name || typeof size !== "number" || !Number.isFinite(size) || size < 0) return null;
  return {
    id,
    name: name.slice(0, 255),
    size,
    type: typeof value.type === "string" ? value.type.slice(0, 120) : ""
  };
}
function normalizeAttachmentList(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const entry of value) {
    const item = cleanAttachment(entry);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
    if (out.length >= MAX_DRAFT_ATTACHMENTS) break;
  }
  return out;
}
function normalizeAttachments(value) {
  const clean = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return clean;
  for (const [project, list] of Object.entries(value)) {
    if (!project || UNSAFE_KEYS2.has(project)) continue;
    const items = normalizeAttachmentList(list);
    if (items.length > 0) clean[project] = items;
  }
  return clean;
}
function readTaskDrafts(storage = defaultStorage2()) {
  if (!storage) return {};
  try {
    const raw = storage.getItem(TASK_DRAFT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return normalize2(parsed?.version === 1 ? parsed.drafts : null);
  } catch {
    return {};
  }
}
function writeTaskDrafts(drafts, storage = defaultStorage2()) {
  if (!storage) return false;
  const clean = normalize2(drafts);
  try {
    if (Object.keys(clean).length === 0) storage.removeItem(TASK_DRAFT_KEY);
    else storage.setItem(TASK_DRAFT_KEY, JSON.stringify({ version: 1, drafts: clean }));
    return true;
  } catch {
    return false;
  }
}
function readAttachmentDrafts(storage = defaultStorage2()) {
  if (!storage) return {};
  try {
    const raw = storage.getItem(ATTACHMENT_DRAFT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return normalizeAttachments(parsed?.version === 1 ? parsed.drafts : null);
  } catch {
    return {};
  }
}
function writeAttachmentDrafts(drafts, storage = defaultStorage2()) {
  if (!storage) return false;
  const clean = normalizeAttachments(drafts);
  try {
    if (Object.keys(clean).length === 0) storage.removeItem(ATTACHMENT_DRAFT_KEY);
    else storage.setItem(ATTACHMENT_DRAFT_KEY, JSON.stringify({ version: 1, drafts: clean }));
    return true;
  } catch {
    return false;
  }
}

// src/client/RouterPanel.jsx
var POLL_MS = 2200;
var MAX_FILES = 8;
var MAX_FILE_BYTES = 25 * 1024 * 1024;
function fitReserve(composerTop, pending) {
  if (composerTop > 0) return composerTop + 12;
  return pending ? 390 : 230;
}
function RouterPanel({ openSession }) {
  const [data, setData] = (0, import_react11.useState)(null);
  const [loading, setLoading] = (0, import_react11.useState)(true);
  const [error, setError] = (0, import_react11.useState)(null);
  const [project, setProject] = (0, import_react11.useState)(null);
  const [search, setSearch] = (0, import_react11.useState)("");
  const [taskDrafts, setTaskDrafts] = (0, import_react11.useState)(() => readTaskDrafts());
  const [attachmentDrafts, setAttachmentDrafts] = (0, import_react11.useState)(() => readAttachmentDrafts());
  const [switchState, setSwitchState] = (0, import_react11.useState)(null);
  const activeProject = data?.selectedProject?.project ?? null;
  const switching = switchState !== null;
  const displayProject = switchState?.project ?? activeProject;
  const task = displayProject ? taskDrafts[displayProject] ?? "" : "";
  const attachments = displayProject ? attachmentDrafts[displayProject] ?? [] : [];
  const setTaskFor = (projectKey, value) => {
    if (!projectKey) return;
    setTaskDrafts((current) => {
      const next = { ...current };
      const text = String(value ?? "");
      if (text) next[projectKey] = text;
      else delete next[projectKey];
      writeTaskDrafts(next);
      return next;
    });
  };
  const setTask = (value) => setTaskFor(activeProject, value);
  const [mode, setMode] = (0, import_react11.useState)("standard");
  const [permissions, setPermissions] = (0, import_react11.useState)("workspace-write");
  const [auto, setAuto] = (0, import_react11.useState)(false);
  const [busy, setBusy] = (0, import_react11.useState)(false);
  const [selectedId, setSelectedId] = (0, import_react11.useState)(null);
  const [activeTurn, setActiveTurn] = (0, import_react11.useState)(null);
  const [modal, setModal] = (0, import_react11.useState)(null);
  const [toast, setToast] = (0, import_react11.useState)(null);
  const [view, setView] = (0, import_react11.useState)({ x: 0, y: 0, z: 1 });
  const [viewport, setViewport] = (0, import_react11.useState)({ width: 900, height: 700 });
  const [newIds, setNewIds] = (0, import_react11.useState)(() => /* @__PURE__ */ new Set());
  const [composerTop, setComposerTop] = (0, import_react11.useState)(0);
  const [uploads, setUploads] = (0, import_react11.useState)([]);
  const [compactingIds, setCompactingIds] = (0, import_react11.useState)(() => /* @__PURE__ */ new Set());
  const [collapsedTurnDrafts, setCollapsedTurnDrafts] = (0, import_react11.useState)(() => readCollapsedTurns());
  const [positionDrafts, setPositionDrafts] = (0, import_react11.useState)({});
  const [resetProject, setResetProject] = (0, import_react11.useState)(null);
  const [raIssue, setRaIssue] = (0, import_react11.useState)(null);
  const [clock, setClock] = (0, import_react11.useState)(Date.now());
  const [dropActive, setDropActive] = (0, import_react11.useState)(false);
  const dragDepth = (0, import_react11.useRef)(0);
  const uploadSeq = (0, import_react11.useRef)(0);
  const uploadsRef = (0, import_react11.useRef)(uploads);
  uploadsRef.current = uploads;
  const attachmentDraftsRef = (0, import_react11.useRef)(attachmentDrafts);
  attachmentDraftsRef.current = attachmentDrafts;
  const compactingRef = (0, import_react11.useRef)(/* @__PURE__ */ new Set());
  const activeUploads = uploads.filter((item) => item.project === displayProject);
  const viewportRef = (0, import_react11.useRef)(viewport);
  viewportRef.current = viewport;
  const positionSeq = (0, import_react11.useRef)(/* @__PURE__ */ new Map());
  const positionQueue = (0, import_react11.useRef)(Promise.resolve());
  const selectedIdRef = (0, import_react11.useRef)(null);
  const panelRef = (0, import_react11.useRef)(null);
  const stageRef = (0, import_react11.useRef)(null);
  const composerRef = (0, import_react11.useRef)(null);
  const composerTopRef = (0, import_react11.useRef)(0);
  composerTopRef.current = composerTop;
  const dataRef = (0, import_react11.useRef)(data);
  dataRef.current = data;
  const switchRef = (0, import_react11.useRef)(null);
  const historyWatcher = (0, import_react11.useRef)(null);
  const composerProject = (0, import_react11.useRef)(null);
  const modeSyncProject = (0, import_react11.useRef)(null);
  const fitKey = (0, import_react11.useRef)("");
  const lastFit = (0, import_react11.useRef)(null);
  const timerRef = (0, import_react11.useRef)(0);
  const refreshSeq = (0, import_react11.useRef)(0);
  const pendingTokens = (0, import_react11.useRef)(/* @__PURE__ */ new Map());
  const pendingProject = (0, import_react11.useRef)(null);
  const settledTokens = (0, import_react11.useRef)(/* @__PURE__ */ new Set());
  const modeTouched = (0, import_react11.useRef)(false);
  const permissionsTouched = (0, import_react11.useRef)(false);
  if (historyWatcher.current === null) historyWatcher.current = createHistoryWatcher();
  const changeAttachments = (0, import_react11.useCallback)((projectKey, updater) => {
    if (!projectKey) return;
    const current = attachmentDraftsRef.current;
    const previous = current[projectKey] ?? [];
    const updated = typeof updater === "function" ? updater(previous) : updater;
    const next = { ...current };
    if (Array.isArray(updated) && updated.length > 0) next[projectKey] = updated;
    else delete next[projectKey];
    attachmentDraftsRef.current = next;
    writeAttachmentDrafts(next);
    setAttachmentDrafts(next);
  }, []);
  const changeSwitchState = (0, import_react11.useCallback)((next) => {
    switchRef.current = next;
    setSwitchState(next);
  }, []);
  const refresh = (0, import_react11.useCallback)(
    async (silent = false) => {
      const seq = refreshSeq.current += 1;
      try {
        const next = await apiState(project);
        if (seq !== refreshSeq.current) return null;
        setData(next);
        setError(null);
        if (switchRef.current?.project === project) changeSwitchState(null);
        if (next.selectedProject && next.selectedProject.project !== project) {
          setProject(next.selectedProject.project);
        }
        return next;
      } catch (reason) {
        if (seq !== refreshSeq.current) return null;
        if (switchRef.current?.project === project) {
          changeSwitchState(null);
          const fallback = dataRef.current?.selectedProject?.project ?? null;
          setProject(fallback);
          setToast(reason?.message ?? "\u5207\u6362\u5DE5\u4F5C\u533A\u5931\u8D25\uFF0C\u5DF2\u8FD4\u56DE\u539F\u5DE5\u4F5C\u533A\u3002");
        }
        if (!silent) setError(reason);
        return null;
      } finally {
        if (seq === refreshSeq.current) setLoading(false);
      }
    },
    [project, changeSwitchState]
  );
  (0, import_react11.useEffect)(() => {
    refresh(false);
  }, [refresh]);
  (0, import_react11.useEffect)(() => {
    timerRef.current = window.setInterval(() => {
      if (!switchRef.current) refresh(true);
    }, POLL_MS);
    return () => window.clearInterval(timerRef.current);
  }, [refresh]);
  (0, import_react11.useEffect)(() => {
    const wake = () => {
      if (document.visibilityState !== "hidden" && !switchRef.current) refresh(true);
    };
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [refresh]);
  (0, import_react11.useEffect)(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (switching) stage.setAttribute("inert", "");
    else stage.removeAttribute("inert");
  }, [switching]);
  (0, import_react11.useEffect)(() => {
    if (!toast) return void 0;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);
  (0, import_react11.useEffect)(() => {
    const sync = (event) => {
      if (event.key === TASK_DRAFT_KEY || event.key === null) setTaskDrafts(readTaskDrafts());
      if (event.key === ATTACHMENT_DRAFT_KEY || event.key === null) {
        setAttachmentDrafts(readAttachmentDrafts());
      }
      if (event.key === COLLAPSED_TURNS_KEY || event.key === null) {
        setCollapsedTurnDrafts(readCollapsedTurns());
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  (0, import_react11.useEffect)(() => {
    const key = data?.selectedProject?.project;
    if (!key || composerProject.current === key) return;
    composerProject.current = key;
    const defaults = safeComposerDefaults(data?.settings?.composer);
    modeTouched.current = false;
    permissionsTouched.current = false;
    setMode(defaults.mode);
    setPermissions(defaults.permissions);
    setAuto(defaults.auto);
  }, [data?.settings?.composer, data?.selectedProject?.project]);
  (0, import_react11.useEffect)(() => {
    const key = data?.selectedProject?.project;
    if (!key || modeSyncProject.current === key) return void 0;
    modeSyncProject.current = key;
    let alive = true;
    apiOp("raMode", { project: key }).then((result) => {
      if (!alive || !result) return;
      if (result.plan) {
        if (!modeTouched.current) setMode("plan");
        if (!permissionsTouched.current) setPermissions("workspace-write");
      } else if (!modeTouched.current) {
        setMode("standard");
      }
    }).catch(() => {
    });
    return () => {
      alive = false;
    };
  }, [data?.selectedProject?.project]);
  const tree = data?.tree ?? { sessions: [], edges: [], roots: [], trackedCount: 0 };
  const layoutMode = data?.settings?.layout === "horizontal" ? "horizontal" : "vertical";
  const showTurns = !!data?.settings?.showTurns;
  const collapsedTurns = (0, import_react11.useMemo)(
    () => new Set(activeProject ? collapsedTurnDrafts[activeProject] ?? [] : []),
    [activeProject, collapsedTurnDrafts]
  );
  const positions = (0, import_react11.useMemo)(() => {
    if (resetProject && resetProject === activeProject) return {};
    const merged = { ...data?.positions ?? {} };
    for (const [sessionId, draft] of Object.entries(positionDrafts)) {
      if (draft.project === activeProject) merged[sessionId] = { x: draft.x, y: draft.y };
    }
    return merged;
  }, [data?.positions, positionDrafts, activeProject, resetProject]);
  const layout = (0, import_react11.useMemo)(
    () => buildLayout(tree.sessions, layoutMode, showTurns ? { showTurns: true, collapsedTurns, positions } : { positions }),
    [tree.sessions, layoutMode, showTurns, collapsedTurns, positions]
  );
  (0, import_react11.useEffect)(() => {
    setPositionDrafts((current) => {
      let changed = false;
      const next = { ...current };
      for (const [sessionId, draft] of Object.entries(current)) {
        if (draft.project !== activeProject) {
          delete next[sessionId];
          changed = true;
          continue;
        }
        if (draft.dragging) continue;
        const saved = data?.positions?.[sessionId];
        if (saved?.x === draft.x && saved?.y === draft.y) {
          delete next[sessionId];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [data?.positions, activeProject]);
  const turnSessionIds = (0, import_react11.useMemo)(
    () => tree.sessions.filter((row) => (row.boundaries ?? []).some((boundary) => Number.isInteger(Number(boundary?.turn)) && Number(boundary?.turn) > 0)).map((row) => row.sessionId),
    [tree.sessions]
  );
  const allTurnsCollapsed = showTurns && turnSessionIds.length > 0 && turnSessionIds.every((id) => collapsedTurns.has(id));
  const changeCollapsedTurns = (0, import_react11.useCallback)((projectKey, updater) => {
    if (!projectKey) return;
    setCollapsedTurnDrafts((current) => {
      const next = { ...current };
      const ids = updater(new Set(current[projectKey] ?? []));
      if (ids && ids.size > 0) next[projectKey] = [...ids];
      else delete next[projectKey];
      writeCollapsedTurns(next);
      return next;
    });
  }, []);
  const toggleSessionTurns = (0, import_react11.useCallback)((sessionId) => {
    changeCollapsedTurns(activeProject, (current) => {
      const next = new Set(current);
      if (next.has(sessionId)) next.delete(sessionId);
      else next.add(sessionId);
      return next;
    });
  }, [activeProject, changeCollapsedTurns]);
  const toggleAllTurns = (0, import_react11.useCallback)(() => {
    changeCollapsedTurns(activeProject, (current) => {
      if (turnSessionIds.length > 0 && turnSessionIds.every((id) => current.has(id))) return /* @__PURE__ */ new Set();
      return new Set(turnSessionIds);
    });
  }, [activeProject, changeCollapsedTurns, turnSessionIds]);
  const addFiles = (0, import_react11.useCallback)(async (files) => {
    if (switchRef.current) return;
    const project2 = dataRef.current?.selectedProject?.project;
    if (!project2 || !Array.isArray(files) || files.length === 0) return;
    const savedCount = attachmentDraftsRef.current[project2]?.length ?? 0;
    const pendingCount = uploadsRef.current.filter((item) => item.project === project2).length;
    const room = Math.max(0, MAX_FILES - savedCount - pendingCount);
    if (room === 0) {
      setToast(`\u6700\u591A ${MAX_FILES} \u4E2A\u9644\u4EF6\u3002`);
      return;
    }
    const picked = [];
    for (const file of files) {
      if (picked.length >= room) {
        setToast(`\u6700\u591A ${MAX_FILES} \u4E2A\u9644\u4EF6\u3002`);
        break;
      }
      if (Number(file.size) > MAX_FILE_BYTES) {
        setToast(`${file.name} \u8D85\u8FC7 25 MB\u3002`);
        continue;
      }
      picked.push(file);
    }
    if (picked.length === 0) return;
    const pending2 = picked.map((file) => ({
      key: `upload-${uploadSeq.current += 1}`,
      name: file.name,
      project: project2
    }));
    setUploads((current) => [...current, ...pending2]);
    for (let index = 0; index < picked.length; index += 1) {
      const file = picked[index];
      const marker = pending2[index];
      try {
        const result = await apiUpload(project2, file);
        changeAttachments(project2, (current) => {
          if (!result?.attachment?.id || current.some((item) => item.id === result.attachment.id)) {
            return current;
          }
          return current.length >= MAX_FILES ? current : [...current, result.attachment];
        });
      } catch (reason) {
        if (dataRef.current?.selectedProject?.project === project2) {
          setToast(reason?.message ?? "\u9644\u4EF6\u4E0A\u4F20\u5931\u8D25\u3002");
        }
      } finally {
        setUploads((current) => current.filter((item) => item.key !== marker.key));
      }
    }
  }, [changeAttachments]);
  const removeAttachment = (0, import_react11.useCallback)((id) => {
    changeAttachments(displayProject, (current) => current.filter((item) => item.id !== id));
  }, [changeAttachments, displayProject]);
  const selected = (0, import_react11.useMemo)(
    () => tree.sessions.find((row) => row.sessionId === selectedId) ?? null,
    [tree.sessions, selectedId]
  );
  const layoutRef = (0, import_react11.useRef)(layout);
  layoutRef.current = layout;
  const selectSession = (0, import_react11.useCallback)((id) => {
    setSelectedId(id);
    setActiveTurn(null);
    if (!id) return;
    const currentLayout = layoutRef.current;
    if (!currentLayout?.timeline) return;
    const node = currentLayout.nodes.find((item) => item.id === id);
    if (!node) return;
    setView((current) => {
      const screenTop = current.y + node.y * current.z;
      const screenBottom = screenTop + currentLayout.nodeH * current.z;
      if (screenBottom < 0 || screenTop > viewportRef.current.height) return current;
      const nodeRight = current.x + (node.x + currentLayout.nodeW) * current.z;
      const safeRight = viewportRef.current.width - 320;
      if (nodeRight <= safeRight) return current;
      lastFit.current = null;
      return { ...current, x: current.x - (nodeRight - safeRight) };
    });
  }, []);
  const beginNodeDrag = (0, import_react11.useCallback)((sessionId) => {
    const project2 = dataRef.current?.selectedProject?.project;
    if (!project2) return;
    positionSeq.current.set(sessionId, (positionSeq.current.get(sessionId) ?? 0) + 1);
  }, []);
  const moveNodePosition = (0, import_react11.useCallback)((sessionId, x, y) => {
    const project2 = dataRef.current?.selectedProject?.project;
    if (!project2 || !Number.isFinite(x) || !Number.isFinite(y)) return;
    setPositionDrafts((current) => ({
      ...current,
      [sessionId]: { project: project2, x, y, dragging: true }
    }));
  }, []);
  const cancelNodeDrag = (0, import_react11.useCallback)((sessionId) => {
    setPositionDrafts((current) => {
      if (current[sessionId]?.dragging !== true) return current;
      const next = { ...current };
      delete next[sessionId];
      return next;
    });
  }, []);
  const finishNodeDrag = (0, import_react11.useCallback)(async (sessionId, x, y) => {
    const project2 = dataRef.current?.selectedProject?.project;
    if (!project2 || !Number.isFinite(x) || !Number.isFinite(y)) {
      cancelNodeDrag(sessionId);
      return;
    }
    const position = { x: Math.round(x), y: Math.round(y) };
    setPositionDrafts((current) => {
      if (current[sessionId]?.project !== project2) return current;
      return { ...current, [sessionId]: { project: project2, ...position, dragging: false } };
    });
    const seq = positionSeq.current.get(sessionId) ?? 0;
    const previous = positionQueue.current;
    const task2 = previous.catch(() => {
    }).then(() => apiOp("position", { project: project2, sessionId, x: position.x, y: position.y }));
    positionQueue.current = task2;
    try {
      await task2;
      if (positionSeq.current.get(sessionId) !== seq) return;
    } catch (reason) {
      if (positionSeq.current.get(sessionId) !== seq) return;
      setToast(reason?.message ?? "\u4FDD\u5B58\u8282\u70B9\u4F4D\u7F6E\u5931\u8D25\u3002");
      setPositionDrafts((current) => {
        const draft = current[sessionId];
        if (!draft || draft.project !== project2 || draft.dragging) return current;
        if (draft.x !== position.x || draft.y !== position.y) return current;
        const next = { ...current };
        delete next[sessionId];
        return next;
      });
    }
  }, [cancelNodeDrag]);
  const toggleTurn = (0, import_react11.useCallback)((sessionId, turn) => {
    setActiveTurn(
      (current) => current && current.sessionId === sessionId && current.turn === turn ? null : { sessionId, turn }
    );
  }, []);
  (0, import_react11.useEffect)(() => {
    if (!activeTurn) return void 0;
    const row = tree.sessions.find((item) => item.sessionId === activeTurn.sessionId);
    const exists = showTurns && !!row && (row.boundaries ?? []).some((boundary) => Number(boundary.turn) === activeTurn.turn);
    if (!exists) {
      setActiveTurn(null);
      return void 0;
    }
    const onKeyDown = (event) => {
      if (event.key === "Escape") setActiveTurn(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTurn, showTurns, tree.sessions]);
  const pendingList = data?.pending ?? [];
  const pending = pendingList[0] ?? null;
  const pendingIds = (0, import_react11.useMemo)(
    () => new Set(pendingList.map((item) => item.targetSessionId).filter(Boolean)),
    [pendingList]
  );
  const pendingGroups = (0, import_react11.useMemo)(() => groupPendingProposals(pendingList), [pendingList]);
  const pendingGroupSizes = (0, import_react11.useMemo)(() => {
    const sizes = /* @__PURE__ */ new Map();
    for (const group of pendingGroups) {
      if (!group.merged) continue;
      for (const member of group.members) sizes.set(member.token, group.members.length);
    }
    return sizes;
  }, [pendingGroups]);
  const dispatchableGroups = (0, import_react11.useMemo)(
    () => pendingGroups.filter((group) => group.primary.action !== "ask"),
    [pendingGroups]
  );
  const pendingRef = (0, import_react11.useRef)(pending);
  pendingRef.current = pending;
  selectedIdRef.current = selectedId;
  const resetPositions = (0, import_react11.useCallback)(async () => {
    const project2 = dataRef.current?.selectedProject?.project;
    if (!project2 || resetProject === project2) return;
    setResetProject(project2);
    setPositionDrafts({});
    for (const [sessionId, seq] of positionSeq.current) {
      positionSeq.current.set(sessionId, seq + 1);
    }
    const task2 = positionQueue.current.catch(() => {
    }).then(() => apiOp("resetPositions", { project: project2 }));
    positionQueue.current = task2;
    try {
      await task2;
      const next = await refresh(true);
      if (dataRef.current?.selectedProject?.project !== project2) {
        setResetProject((current) => current === project2 ? null : current);
        return;
      }
      setData((current) => current && current.selectedProject?.project === project2 ? { ...current, positions: {} } : current);
      setResetProject((current) => current === project2 ? null : current);
      const sessions = next?.tree?.sessions ?? dataRef.current?.tree?.sessions ?? [];
      const auto2 = buildLayout(
        sessions,
        layoutMode,
        showTurns ? { showTurns: true, collapsedTurns } : {}
      );
      if (auto2.nodes.length > 0) {
        const fitted = fitSelection(auto2, viewportRef.current, layoutMode, {
          bottomReserve: fitReserve(composerTopRef.current, pendingRef.current),
          rightReserve: selectedIdRef.current ? 320 : 0
        });
        fitKey.current = `${project2}|${layoutMode}|${showTurns ? "turns" : "plain"}`;
        lastFit.current = fitted;
        setView(fitted);
      }
    } catch (reason) {
      setResetProject((current) => current === project2 ? null : current);
      setToast(reason?.message ?? "\u91CD\u7F6E\u5E03\u5C40\u5931\u8D25\u3002");
    }
  }, [refresh, layoutMode, showTurns, collapsedTurns, resetProject]);
  const onboarding = data?.onboarding;
  const onboardingRunning = onboarding?.status === "running";
  const raRunning = !!data?.ra?.running;
  const disabled = onboardingRunning || raRunning || !data?.selectedProject;
  const disabledReason = onboardingRunning ? `\u9996\u6B21\u63A5\u5165\u7D22\u5F15\u8FDB\u884C\u4E2D\uFF08${onboarding.done}/${onboarding.total}\uFF09\uFF0C\u5B8C\u6210\u540E\u624D\u80FD\u8DEF\u7531\u3002` : raRunning ? "Router \u6B63\u5728\u5224\u65AD\u4E0A\u4E00\u4E2A\u4EFB\u52A1\uFF1B\u5B8C\u6210\u540E\u53EF\u4EE5\u7EE7\u7EED\u53D1\u9001\u3002" : !data?.selectedProject ? "\u8FD8\u6CA1\u6709\u53EF\u8DEF\u7531\u7684\u9879\u76EE\u4F1A\u8BDD\u3002" : "";
  const filesAvailable = data?.probe?.fileUploads !== false;
  const canAcceptDrop = filesAvailable && !disabled && !busy && !switching && activeUploads.length === 0;
  const dropAllowed = (0, import_react11.useRef)(false);
  dropAllowed.current = canAcceptDrop;
  const hasDraggedFiles = (event) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
  const onPanelDragEnter = (event) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    if (!dropAllowed.current) return;
    dragDepth.current += 1;
    setDropActive(true);
  };
  const onPanelDragOver = (event) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    try {
      if (event.dataTransfer) event.dataTransfer.dropEffect = dropAllowed.current ? "copy" : "none";
    } catch {
    }
    if (dropAllowed.current && !dropActive) setDropActive(true);
  };
  const onPanelDragLeave = (event) => {
    if (!hasDraggedFiles(event)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDropActive(false);
  };
  const onPanelDrop = (event) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDropActive(false);
    if (!dropAllowed.current) return;
    const files = [...event.dataTransfer?.files ?? []];
    if (files.length > 0) addFiles(files);
  };
  (0, import_react11.useEffect)(() => {
    if (canAcceptDrop || !dropActive) return;
    dragDepth.current = 0;
    setDropActive(false);
  }, [canAcceptDrop, dropActive]);
  const measureComposer = (0, import_react11.useCallback)(() => {
    const panel = panelRef.current;
    const composer = composerRef.current;
    if (!panel || !composer) return;
    const next = Math.max(0, Math.round(panel.getBoundingClientRect().bottom - composer.getBoundingClientRect().top));
    setComposerTop((current) => Math.abs(current - next) > 1 ? next : current);
  }, []);
  (0, import_react11.useEffect)(() => {
    const element = composerRef.current;
    if (!element) return void 0;
    const observer = new ResizeObserver(measureComposer);
    observer.observe(element);
    measureComposer();
    return () => observer.disconnect();
  }, [measureComposer]);
  (0, import_react11.useEffect)(() => {
    if (!data?.selectedProject || layout.nodes.length === 0) return;
    const key = `${data.selectedProject.project}|${layoutMode}|${showTurns ? "turns" : "plain"}`;
    if (fitKey.current === key) return;
    fitKey.current = key;
    const fitted = fitSelection(layout, viewportRef.current, layoutMode, {
      bottomReserve: fitReserve(composerTopRef.current, pending),
      rightReserve: selectedId ? 320 : 0
    });
    lastFit.current = fitted;
    setView(fitted);
  }, [data?.selectedProject, layoutMode, layout.nodes.length, pending, showTurns]);
  const handleViewport = (0, import_react11.useCallback)(
    (next) => {
      setViewport(next);
      measureComposer();
      setView((current) => {
        const fitted = lastFit.current;
        if (fitted && Math.abs(current.x - fitted.x) < 1 && Math.abs(current.y - fitted.y) < 1 && Math.abs(current.z - fitted.z) < 1e-3) {
          const replacement = fitSelection(layoutRef.current, next, layoutMode, {
            bottomReserve: fitReserve(composerTopRef.current, pendingRef.current),
            rightReserve: selectedIdRef.current ? 320 : 0
          });
          lastFit.current = replacement;
          return replacement;
        }
        return current;
      });
    },
    [layoutMode, measureComposer]
  );
  (0, import_react11.useEffect)(() => {
    const rows = data?.history ?? [];
    const projectKey = data?.selectedProject?.project ?? null;
    const { switched, fresh } = historyWatcher.current.observe(projectKey, rows);
    if (switched) {
      settledTokens.current.clear();
      return;
    }
    for (const row of fresh) {
      if (row.mode === "auto") setToast(autoDispatchNotice(row));
    }
  }, [data?.history, data?.selectedProject?.project]);
  (0, import_react11.useEffect)(() => {
    const list = data?.pending ?? [];
    const projectKey = data?.selectedProject?.project ?? null;
    const current = new Map(list.map((proposal) => [proposal.token, proposal]));
    if (pendingProject.current !== projectKey) {
      pendingProject.current = projectKey;
      pendingTokens.current = current;
      return;
    }
    for (const [token, proposal] of pendingTokens.current) {
      if (current.has(token) || settledTokens.current.has(token)) continue;
      if (proposal.project && projectKey && proposal.project !== projectKey) continue;
      setToast("\u63D0\u8BAE\u5DF2\u5931\u6548\u3002");
    }
    pendingTokens.current = current;
  }, [data?.pending, data?.selectedProject?.project]);
  (0, import_react11.useEffect)(() => {
    const task2 = data?.ra?.task ?? null;
    const running = !!data?.ra?.running;
    const hasPending = (data?.pending ?? []).length > 0;
    if (!task2 || hasPending || running || Date.now() - Number(task2.at || 0) < 8e3) {
      setRaIssue(null);
      return;
    }
    setRaIssue(
      (current) => current?.kind === "no-proposal" && current.task?.at === task2.at ? current : { kind: "no-proposal", task: task2 }
    );
  }, [data?.ra?.task, data?.ra?.running, data?.pending]);
  (0, import_react11.useEffect)(() => {
    if (!raRunning) return void 0;
    const timer = window.setInterval(() => setClock(Date.now()), 1e3);
    return () => window.clearInterval(timer);
  }, [raRunning]);
  const touchMode = (0, import_react11.useCallback)(() => {
    modeTouched.current = true;
  }, []);
  const touchPermissions = (0, import_react11.useCallback)(() => {
    permissionsTouched.current = true;
  }, []);
  const run = async (work, successMessage) => {
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      if (successMessage) setToast(successMessage);
      await refresh(true);
      return result;
    } catch (reason) {
      setError(reason);
      setToast(reason.message);
      await refresh(true);
      throw reason;
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    const sourceProject = data?.selectedProject?.project;
    const text = task.trim();
    const attachmentIds = attachments.map((item) => item.id);
    if (!sourceProject || switching || !text && attachmentIds.length === 0 || disabled || activeUploads.length > 0) return;
    try {
      await run(
        () => apiOp("ask", {
          project: sourceProject,
          task: text,
          attachmentIds,
          composer: { mode, permissions, auto }
        }),
        auto ? "\u5DF2\u63D0\u4EA4\uFF1B\u81EA\u52A8\u6267\u884C" : "\u5DF2\u63D0\u4EA4"
      );
      setTaskFor(sourceProject, "");
      changeAttachments(sourceProject, []);
    } catch {
    }
  };
  const manualSend = async (action, atSeq) => {
    const sourceProject = data?.selectedProject?.project;
    const text = task.trim();
    const attachmentIds = attachments.map((item) => item.id);
    if (!sourceProject || switching || !text && attachmentIds.length === 0 || !selected || disabled || activeUploads.length > 0) return;
    try {
      await run(async () => {
        const response = await apiOp("manual", {
          project: sourceProject,
          task: text,
          attachmentIds,
          action,
          targetSessionId: action === "new" ? null : selected.sessionId,
          atSeq: action === "fork" ? atSeq : null,
          composer: { mode, permissions, auto: false }
        });
        const result = response.result;
        const id = result?.sessionId ?? result?.targetSessionId;
        if (id) {
          setNewIds((current) => new Set(current).add(id));
          window.setTimeout(() => {
            setNewIds((current) => {
              const next = new Set(current);
              next.delete(id);
              return next;
            });
          }, 2400);
          if (result.result === "forked" || result.result === "created") selectSession(id);
        }
        return response;
      }, action === "fork" ? "\u5DF2\u5206\u53C9" : action === "new" ? "\u5DF2\u65B0\u5EFA" : "\u5DF2\u53D1\u9001");
      setTaskFor(sourceProject, "");
      changeAttachments(sourceProject, []);
    } catch {
    }
  };
  const highlightDispatched = (result) => {
    const id = result?.sessionId ?? result?.targetSessionId;
    if (!id) return;
    setNewIds((current) => new Set(current).add(id));
    window.setTimeout(() => {
      setNewIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }, 2400);
    if (result.result === "forked" || result.result === "created") selectSession(id);
  };
  const dispatchTokens = async (tokens3) => {
    const project2 = dataRef.current?.selectedProject?.project;
    if (!project2 || tokens3.length === 0) return null;
    for (const token of tokens3) settledTokens.current.add(token);
    setBusy(true);
    setError(null);
    try {
      const response = await apiOp("dispatch", { project: project2, tokens: tokens3 });
      const results = response?.results ?? [];
      for (const item of results) {
        for (const token of item.tokens ?? []) settledTokens.current.add(token);
      }
      const delivered = results.filter((item) => item.ok);
      const failed = results.filter((item) => !item.ok);
      for (const item of delivered) highlightDispatched(item.result);
      if (failed.length > 0) {
        const message = failed.length === results.length ? `\u6D3E\u53D1\u5931\u8D25\uFF1A${failed[0].message}` : `${failed.length} \u9879\u672A\u6D3E\u53D1\uFF1A${failed[0].message}`;
        setError(new Error(message));
        setToast(message);
      } else if (results.length > 1) {
        setToast(`\u5DF2\u6D3E\u53D1 ${results.length} \u9879`);
      } else if (delivered[0]?.tokens?.length > 1) {
        setToast(`\u5DF2\u5408\u5E76\u6D3E\u53D1 ${delivered[0].tokens.length} \u70B9`);
      } else {
        setToast("\u5DF2\u6D3E\u53D1");
      }
      await refresh(true);
      return response;
    } catch (reason) {
      setError(reason);
      setToast(reason.message);
      await refresh(true).catch(() => {
      });
      return null;
    } finally {
      setBusy(false);
    }
  };
  const confirm = async (proposal) => {
    const groups = groupPendingProposals(dataRef.current?.pending ?? []);
    const group = groups.find((item) => item.tokens.includes(proposal.token));
    await dispatchTokens(group?.tokens ?? [proposal.token]);
  };
  const dispatchAll = async () => {
    const groups = groupPendingProposals(dataRef.current?.pending ?? []).filter((group) => group.primary.action !== "ask");
    const tokens3 = groups.flatMap((group) => group.tokens);
    await dispatchTokens(tokens3);
  };
  const choose = async (proposal, atSeq) => {
    await run(
      () => apiOp("choose", { project: data.selectedProject.project, token: proposal.token, atSeq }),
      "\u5206\u53C9\u70B9\u5DF2\u66F4\u65B0\u3002"
    ).catch(() => {
    });
  };
  const abandon = async (proposal) => {
    settledTokens.current.add(proposal.token);
    try {
      await run(
        () => apiOp("abandon", { project: data.selectedProject.project, token: proposal.token }),
        "\u63D0\u8BAE\u5DF2\u53D6\u6D88\u3002"
      );
      setTask(String(proposal.sourceTask ?? proposal.task ?? ""));
    } catch {
    }
  };
  const answer = async (proposal, value) => {
    settledTokens.current.add(proposal.token);
    try {
      await run(
        () => apiOp("answer", { project: data.selectedProject.project, token: proposal.token, answer: value }),
        "\u5DF2\u56DE\u7B54 Router\u3002"
      );
    } catch {
    }
  };
  const retry = async (proposal, note) => {
    settledTokens.current.add(proposal.token);
    try {
      await run(
        () => apiOp("retry", { project: data.selectedProject.project, token: proposal.token, note }),
        note ? "\u5DF2\u5E26\u7740\u7EA0\u6B63\u4EA4\u7ED9 Router \u91CD\u65B0\u5224\u65AD\u3002" : "\u5DF2\u8BF7 Router \u91CD\u65B0\u5224\u65AD\u3002"
      );
    } catch {
    }
  };
  const retarget = async (proposal, sessionId) => {
    await run(
      () => apiOp("retarget", { project: data.selectedProject.project, token: proposal.token, sessionId }),
      "\u76EE\u6807\u5DF2\u66F4\u65B0\u3002"
    ).catch(() => {
    });
  };
  const cancelTask = async () => {
    const submitted = data?.ra?.task?.task;
    try {
      await run(
        () => apiOp("cancelTask", { project: data.selectedProject.project }),
        "\u5DF2\u53D6\u6D88 Router \u7684\u5224\u65AD\u3002"
      );
      if (submitted) setTask(String(submitted));
    } catch {
    }
    setRaIssue(null);
  };
  const retryTask = async () => {
    const failed = raIssue?.task;
    if (!failed?.task) return;
    setRaIssue(null);
    await run(
      () => apiOp("ask", {
        project: data.selectedProject.project,
        task: failed.task,
        attachmentIds: (failed.attachments ?? []).map((item) => item.id),
        composer: failed.composer ?? { mode, permissions, auto }
      }),
      "\u5DF2\u91CD\u65B0\u63D0\u4EA4"
    ).catch(() => {
    });
  };
  const startIndex = async (action = "start") => {
    await run(
      () => apiOp("onboarding", { project: data.selectedProject.project, action }),
      action === "retry" ? "\u6B63\u5728\u91CD\u8BD5\u7D22\u5F15\u2026" : "\u6B63\u5728\u5EFA\u7ACB\u4F1A\u8BDD\u7D22\u5F15\u2026"
    ).catch(() => {
    });
  };
  const skipIndex = async () => {
    await run(
      () => apiOp("onboarding", { project: data.selectedProject.project, action: "skip" }),
      "\u7A0D\u540E\u53EF\u4ECE\u753B\u5E03\u4E0A\u65B9\u7684\u63D0\u793A\u6761\u5F00\u59CB\u7D22\u5F15\u3002"
    ).catch(() => {
    });
  };
  const compress = async (session) => {
    const projectKey = data?.selectedProject?.project;
    const sessionId = session?.sessionId;
    if (!projectKey || !sessionId || compactingRef.current.has(sessionId)) return;
    compactingRef.current.add(sessionId);
    setCompactingIds((current) => new Set(current).add(sessionId));
    try {
      await apiOp("compress", { project: projectKey, sessionId });
      setToast("\u4E0A\u4E0B\u6587\u538B\u7F29\u5B8C\u6210\u3002");
      await refresh(true);
    } catch (reason) {
      setError(reason);
      setToast(reason?.message ?? "\u538B\u7F29\u5931\u8D25\u3002");
      await refresh(true);
    } finally {
      compactingRef.current.delete(sessionId);
      setCompactingIds((current) => {
        if (!current.has(sessionId)) return current;
        const next = new Set(current);
        next.delete(sessionId);
        return next;
      });
    }
  };
  const stop = async (session) => {
    await run(
      () => apiOp("stop", { project: data.selectedProject.project, sessionId: session.sessionId }),
      "\u5DF2\u505C\u6B62\u8DDF\u8E2A\uFF1B\u53EF\u5728 Router \u8BBE\u7F6E\u7684\u201C\u4F1A\u8BDD\u7D22\u5F15\u201D\u4E2D\u91CD\u65B0\u52FE\u9009\u3002"
    ).catch(() => {
    });
    if (selectedId === session.sessionId) selectSession(null);
  };
  const applyTracking = async (changes) => {
    const list = Array.isArray(changes) ? changes : [changes];
    const added = list.reduce((sum, change) => sum + (change.track?.length ?? 0), 0);
    const removed = list.reduce((sum, change) => sum + (change.untrack?.length ?? 0), 0);
    if (added === 0 && removed === 0) return;
    const message = added > 0 && removed > 0 ? `\u5DF2\u7D22\u5F15 ${added} \u4E2A\u4F1A\u8BDD\uFF0C\u53D6\u6D88\u7D22\u5F15 ${removed} \u4E2A\u3002` : added > 0 ? added === 1 ? "\u5DF2\u7EB3\u5165\u7D22\u5F15\u3002" : `\u5DF2\u7EB3\u5165\u7D22\u5F15 ${added} \u4E2A\u4F1A\u8BDD\u3002` : removed === 1 ? "\u5DF2\u53D6\u6D88\u7D22\u5F15\u3002" : `\u5DF2\u53D6\u6D88\u7D22\u5F15 ${removed} \u4E2A\u4F1A\u8BDD\u3002`;
    await run(
      async () => {
        for (const change of list) {
          const track = change?.track ?? [];
          const untrack = change?.untrack ?? [];
          if (!change?.project || track.length === 0 && untrack.length === 0) continue;
          await apiOp("tracking", { project: change.project, track, untrack });
        }
      },
      message
    );
  };
  const loadWorkspaceSessions = (0, import_react11.useCallback)(async () => {
    const selected2 = dataRef.current?.selectedProject?.project;
    const result = await apiOp("allSessions", {
      project: selected2,
      all: true
    });
    return collectWorkspaceGroups(
      result,
      dataRef.current?.projects ?? [],
      selected2,
      (project2) => apiOp("allSessions", { project: project2 })
    );
  }, []);
  const rename = async (sessionId, title) => {
    await run(
      () => apiOp("rename", { project: data.selectedProject.project, sessionId, title }),
      "\u540D\u79F0\u5DF2\u66F4\u65B0\u3002"
    ).catch(() => {
    });
  };
  const saveSettings = async (settings) => {
    if (settings.layout !== data?.settings?.layout) fitKey.current = "";
    return run(
      () => apiOp("settings", { project: data.selectedProject.project, settings }),
      "\u8BBE\u7F6E\u5DF2\u4FDD\u5B58\u3002"
    );
  };
  const fitAll = () => {
    if (!layout.nodes.length) return;
    const bounds = boundsOf(layout.nodes, layout.nodeW, layout.nodeH);
    const width = viewport.width;
    const height = viewport.height;
    const reserve = fitReserve(composerTopRef.current, pending);
    const gutterX = layout.timeline && layoutMode === "horizontal" ? 56 : 0;
    const gutterY = layout.timeline && layoutMode === "vertical" ? 56 : 0;
    const rightReserve = layout.timeline && selectedId ? 320 : 0;
    const z = clamp(
      Math.min(
        (width - 60 - gutterX - rightReserve) / Math.max(1, bounds.width),
        (height - reserve - gutterY) / Math.max(1, bounds.height)
      ),
      0.25,
      1.4
    );
    const fitted = {
      x: (width - bounds.width * z) / 2 - bounds.minX * z,
      y: (height - reserve - bounds.height * z) / 2 - bounds.minY * z,
      z
    };
    lastFit.current = fitted;
    setView(fitted);
  };
  const latest = () => {
    const sessionNodes = layout.nodes.filter((node2) => (node2.kind ?? "session") === "session");
    if (!sessionNodes.length) return;
    const node = [...sessionNodes].sort((a, b) => Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0))[0];
    lastFit.current = null;
    setView(centerOn(node, viewportRef.current, Math.max(0.75, view.z), layout.nodeW, layout.nodeH));
  };
  const onSearchKey = (event) => {
    if (event.key !== "Enter") return;
    const query = search.trim().toLowerCase();
    if (!query) return;
    let hit = tree.sessions.find((row) => String(row.title).toLowerCase().includes(query));
    let matchedTurn = null;
    if (!hit && showTurns) {
      for (const row of tree.sessions) {
        const boundary = (row.boundaries ?? []).find(
          (item) => String(item.label ?? "").toLowerCase().includes(query)
        );
        if (boundary) {
          hit = row;
          matchedTurn = boundary;
          break;
        }
      }
    }
    if (!hit) return;
    setSelectedId(hit.sessionId);
    setActiveTurn(matchedTurn ? { sessionId: hit.sessionId, turn: Number(matchedTurn.turn) } : null);
    const node = layout.nodes.find(
      (row) => (row.kind ?? "session") === "session" && row.sessionId === hit.sessionId
    );
    const turnNode = matchedTurn && showTurns ? layout.nodes.find(
      (row) => row.kind === "turn" && row.sessionId === hit.sessionId && Number(row.turn) === Number(matchedTurn.turn)
    ) : null;
    const target = turnNode ?? node;
    if (target) setView(centerOn(target, viewportRef.current, Math.max(0.8, view.z), layout.nodeW, layout.nodeH));
  };
  const currentTitle = onboarding?.current ? tree.sessions.find((row) => row.sessionId === onboarding.current)?.title : null;
  const changeProject = (next) => {
    const current = dataRef.current;
    if (!current || !next) return;
    const shown = switchRef.current?.project ?? current.selectedProject?.project ?? null;
    if (next === shown) return;
    const confirmed = current.selectedProject?.project ?? null;
    const row = (current.projects ?? []).find((item) => item.project === next);
    changeSwitchState(next === confirmed ? null : { project: next, label: row?.name ?? next });
    refreshSeq.current += 1;
    setError(null);
    setProject(next);
    selectSession(null);
    setDropActive(false);
    dragDepth.current = 0;
    fitKey.current = "";
  };
  return /* @__PURE__ */ import_react11.default.createElement(
    "div",
    {
      className: "dra",
      ref: panelRef,
      style: { "--dra-composer-top": `${composerTop}px` },
      onDragEnter: onPanelDragEnter,
      onDragOver: onPanelDragOver,
      onDragLeave: onPanelDragLeave,
      onDrop: onPanelDrop
    },
    /* @__PURE__ */ import_react11.default.createElement("header", { className: "dra-header" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-brand" }, /* @__PURE__ */ import_react11.default.createElement(RouterIcon, null), /* @__PURE__ */ import_react11.default.createElement("span", null, "Router")), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-search" }, /* @__PURE__ */ import_react11.default.createElement(SearchIcon, { width: 14, height: 14 }), /* @__PURE__ */ import_react11.default.createElement(
      "input",
      {
        value: search,
        onChange: (event) => setSearch(event.target.value),
        onKeyDown: onSearchKey,
        placeholder: "\u641C\u7D22\u4F1A\u8BDD",
        "aria-label": "\u641C\u7D22\u4F1A\u8BDD"
      }
    )), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-head-actions" }, /* @__PURE__ */ import_react11.default.createElement(Tip, { asChild: true, label: "\u6D3E\u53D1\u8BB0\u5F55" }, /* @__PURE__ */ import_react11.default.createElement("button", { className: "dra-icon-btn", type: "button", "aria-label": "\u6D3E\u53D1\u8BB0\u5F55", onClick: () => setModal("history") }, /* @__PURE__ */ import_react11.default.createElement(HistoryIcon, null))), /* @__PURE__ */ import_react11.default.createElement(Tip, { asChild: true, label: "\u8BBE\u7F6E" }, /* @__PURE__ */ import_react11.default.createElement("button", { className: "dra-icon-btn", type: "button", "aria-label": "\u8BBE\u7F6E", onClick: () => setModal("settings") }, /* @__PURE__ */ import_react11.default.createElement(SettingsIcon, null))))),
    /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-body" }, error ? /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-error", role: "alert" }, /* @__PURE__ */ import_react11.default.createElement("span", null, error.message), /* @__PURE__ */ import_react11.default.createElement("button", { className: "dra-btn dra-btn-sm", type: "button", onClick: () => refresh(false) }, "\u91CD\u8BD5")) : null, /* @__PURE__ */ import_react11.default.createElement(IndexBanner, { onboarding, onStart: startIndex }), /* @__PURE__ */ import_react11.default.createElement(
      "div",
      {
        className: "dra-stage",
        key: activeProject ?? "none",
        ref: stageRef,
        "data-switching": switching ? "true" : "false",
        "aria-hidden": switching ? "true" : void 0
      },
      layout.nodes.length > 0 ? /* @__PURE__ */ import_react11.default.createElement(
        Canvas,
        {
          layout,
          view,
          setView,
          selectedId,
          pendingIds,
          compactingIds,
          newIds,
          search,
          showTurns,
          activeTurn,
          collapsedTurns,
          allTurnsCollapsed,
          onToggleAllTurns: toggleAllTurns,
          onToggleSessionTurns: toggleSessionTurns,
          onActivateTurn: (sessionId, turn) => toggleTurn(sessionId, turn),
          onSelect: selectSession,
          onOpen: (id) => openSession?.(id),
          onDragStart: beginNodeDrag,
          onDragMove: moveNodePosition,
          onDragEnd: finishNodeDrag,
          onDragCancel: cancelNodeDrag,
          onViewportChange: handleViewport,
          onFit: fitAll,
          onLatest: latest,
          onResetLayout: resetPositions,
          resettingLayout: resetProject === activeProject
        }
      ) : /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-empty" }, /* @__PURE__ */ import_react11.default.createElement("h3", null, loading ? "\u8BFB\u53D6\u4E2D\u2026" : data?.selectedProject ? "\u6682\u65E0\u4F1A\u8BDD" : "\u6682\u65E0\u9879\u76EE"), /* @__PURE__ */ import_react11.default.createElement("p", null, data?.selectedProject ? `\u6700\u8FD1 ${data?.settings?.trackingDays ?? 7} \u5929` : "\u5148\u5728 DSH \u4E2D\u6253\u5F00\u9879\u76EE"))
    ), switching ? /* @__PURE__ */ import_react11.default.createElement(
      "div",
      {
        className: "dra-project-transition",
        "data-project-transition": true,
        role: "status",
        "aria-live": "polite"
      },
      /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-project-transition-card" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-project-transition-line" }, /* @__PURE__ */ import_react11.default.createElement("span", { className: "dra-spin", "aria-hidden": "true" }), /* @__PURE__ */ import_react11.default.createElement("span", null, "\u6B63\u5728\u5207\u6362\u5230"), /* @__PURE__ */ import_react11.default.createElement("strong", null, switchState.label), /* @__PURE__ */ import_react11.default.createElement("span", null, "\u2026")), /* @__PURE__ */ import_react11.default.createElement("span", { className: "dra-project-transition-track", "aria-hidden": "true" }, /* @__PURE__ */ import_react11.default.createElement("i", null)))
    ) : null, selected ? /* @__PURE__ */ import_react11.default.createElement(
      Detail,
      {
        session: selected,
        onOpen: (id) => openSession?.(id),
        onCompress: (session) => {
          if (!compactingRef.current.has(session.sessionId)) setModal({ type: "compress", session });
        },
        onStop: (session) => setModal({ type: "stop", session }),
        onRename: rename,
        onClose: () => selectSession(null),
        compacting: compactingIds.has(selected.sessionId),
        canCompress: data?.probe?.compact !== false
      }
    ) : null, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-composer-wrap", ref: composerRef }, !switching && pendingList.length > 0 ? /* @__PURE__ */ import_react11.default.createElement(import_react11.default.Fragment, null, dispatchableGroups.length > 1 ? /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-proposals-bar" }, /* @__PURE__ */ import_react11.default.createElement(
      "button",
      {
        className: "dra-btn dra-btn-primary dra-btn-sm",
        type: "button",
        "data-dispatch-all": true,
        disabled: busy,
        onClick: dispatchAll
      },
      busy ? "\u6D3E\u53D1\u4E2D\u2026" : "\u4E00\u952E\u6D3E\u53D1"
    )) : null, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-proposals" }, pendingList.map((proposal, index) => {
      const target = proposal.targetSessionId ? tree.sessions.find((row) => row.sessionId === proposal.targetSessionId) ?? null : null;
      return /* @__PURE__ */ import_react11.default.createElement(
        ProposalCard,
        {
          key: proposal.token,
          proposal,
          target,
          sessions: tree.sessions,
          index,
          total: pendingList.length,
          busy,
          mergeCount: pendingGroupSizes.get(proposal.token) ?? 1,
          onConfirm: confirm,
          onChoose: choose,
          onAbandon: abandon,
          onAnswer: answer,
          onRetry: retry,
          onRetarget: retarget
        }
      );
    }))) : !switching && data?.ra?.running ? /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-proposal" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-proposal-head" }, /* @__PURE__ */ import_react11.default.createElement("span", { className: "dra-spin" }), /* @__PURE__ */ import_react11.default.createElement("span", null, "\u5224\u65AD\u4E2D\u2026", data?.ra?.task?.at ? ` ${Math.max(0, Math.floor((clock - Number(data.ra.task.at)) / 1e3))}s` : ""), /* @__PURE__ */ import_react11.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react11.default.createElement("button", { className: "dra-btn dra-btn-sm", type: "button", disabled: busy, onClick: cancelTask }, "\u53D6\u6D88")), data?.ra?.task?.at && clock - Number(data.ra.task.at) > 6e4 ? /* @__PURE__ */ import_react11.default.createElement("p", { className: "dra-proposal-reason" }, "\u8D85\u8FC7 60 \u79D2") : null) : !switching && raIssue ? /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-proposal", "data-issue": "true" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-proposal-head" }, /* @__PURE__ */ import_react11.default.createElement("span", { className: "dra-badge", "data-tone": "warn" }, "\u672A\u5B8C\u6210"), /* @__PURE__ */ import_react11.default.createElement("span", null, "\u672A\u751F\u6210\u63D0\u8BAE")), /* @__PURE__ */ import_react11.default.createElement("p", { className: "dra-proposal-reason" }, "\u6A21\u578B\u672A\u8C03\u7528\u63D0\u8BAE\u5DE5\u5177\uFF0C\u6216\u6267\u884C\u8D85\u65F6\u3002"), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dra-proposal-actions" }, /* @__PURE__ */ import_react11.default.createElement("button", { className: "dra-btn dra-btn-primary dra-btn-sm", type: "button", disabled: busy, onClick: retryTask }, "\u91CD\u8BD5"), /* @__PURE__ */ import_react11.default.createElement("button", { className: "dra-btn dra-btn-sm", type: "button", onClick: () => setModal("settings") }, "\u6362\u6A21\u578B"), /* @__PURE__ */ import_react11.default.createElement("span", { className: "dra-spacer" }), /* @__PURE__ */ import_react11.default.createElement("button", { className: "dra-btn dra-btn-ghost dra-btn-sm", type: "button", disabled: busy, onClick: cancelTask }, "\u53D6\u6D88"))) : null, /* @__PURE__ */ import_react11.default.createElement(
      Composer,
      {
        projectControl: /* @__PURE__ */ import_react11.default.createElement(
          Select,
          {
            className: "dra-project dra-composer-project",
            value: displayProject ?? "",
            onChange: changeProject,
            options: (data?.projects ?? []).map((row) => ({
              value: row.project,
              label: row.name
            })),
            placeholder: (data?.projects ?? []).length === 0 ? "\u65E0\u5DE5\u4F5C\u533A" : "\u9009\u62E9\u5DE5\u4F5C\u533A",
            disabled: (data?.projects ?? []).length === 0,
            ariaLabel: "\u5DE5\u4F5C\u533A",
            title: displayProject ?? "\u9009\u62E9\u4E00\u4E2A\u5DE5\u4F5C\u533A",
            menuMinWidth: 200
          }
        ),
        task,
        setTask,
        mode,
        setMode: (next) => {
          touchMode();
          setMode(next);
        },
        permissions,
        setPermissions: (next) => {
          touchPermissions();
          setPermissions(next);
        },
        auto,
        setAuto,
        busy,
        disabled: disabled || switching,
        disabledReason: switching ? `\u6B63\u5728\u5207\u6362\u5230\u300C${switchState.label}\u300D\u2026` : disabledReason,
        onSend: send,
        onManualSend: manualSend,
        manualTarget: selected,
        onClearTarget: () => selectSession(null),
        planAvailable: data?.probe?.planMode !== false,
        permissionAvailable: data?.probe?.permissionPresets !== false,
        attachments,
        uploads: activeUploads,
        onAddFiles: addFiles,
        onRemoveAttachment: removeAttachment,
        filesAvailable
      }
    )), /* @__PURE__ */ import_react11.default.createElement(
      OnboardingOverlay,
      {
        onboarding,
        currentTitle,
        trackingDays: data?.settings?.trackingDays ?? 7,
        onStart: () => startIndex("start"),
        onSkip: skipIndex
      }
    ), /* @__PURE__ */ import_react11.default.createElement(Toast, { message: toast }), /* @__PURE__ */ import_react11.default.createElement(
      "div",
      {
        className: "dra-drop",
        "data-drop-active": dropActive ? "true" : "false",
        "data-drop-overlay": true,
        role: "status",
        "aria-live": "polite",
        "aria-hidden": dropActive ? void 0 : "true"
      },
      /* @__PURE__ */ import_react11.default.createElement(PaperclipIcon, { width: 22, height: 22 }),
      /* @__PURE__ */ import_react11.default.createElement("span", { className: "dra-drop-title" }, "\u677E\u5F00\u4EE5\u6DFB\u52A0\u6587\u4EF6"),
      /* @__PURE__ */ import_react11.default.createElement("span", { className: "dra-drop-hint" }, "\u6700\u591A 8 \u4E2A\uFF0C\u5355\u4E2A\u4E0D\u8D85\u8FC7 25 MB")
    )),
    modal === "settings" ? /* @__PURE__ */ import_react11.default.createElement(
      SettingsModal,
      {
        settings: data?.settings,
        models: data?.models,
        onSave: saveSettings,
        onLoadWorkspaces: loadWorkspaceSessions,
        onApplyTracking: applyTracking,
        onClose: () => setModal(null)
      }
    ) : null,
    modal === "history" ? /* @__PURE__ */ import_react11.default.createElement(
      HistoryModal,
      {
        ra: data?.ra,
        history: data?.history,
        onOpenRA: (id) => {
          setModal(null);
          openSession?.(id);
        },
        onClose: () => setModal(null)
      }
    ) : null,
    modal?.type === "compress" ? /* @__PURE__ */ import_react11.default.createElement(
      CompressModal,
      {
        session: modal.session,
        onConfirm: compress,
        onClose: () => setModal(null)
      }
    ) : null,
    modal?.type === "stop" ? /* @__PURE__ */ import_react11.default.createElement(
      StopModal,
      {
        session: modal.session,
        onConfirm: stop,
        onClose: () => setModal(null)
      }
    ) : null
  );
}

// src/client/css.js
var CSS = `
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

// src/client/index.jsx
var PANEL_ID = "dsh-router-agent";
var STYLE_ATTR = 'data-plugin="dsh-router-agent"';
function insertStyles() {
  if (typeof document === "undefined") return () => {
  };
  const previous = document.querySelector(`style[${STYLE_ATTR}]`);
  if (previous) {
    previous.textContent = CSS;
    return () => {
    };
  }
  const style = document.createElement("style");
  style.setAttribute("data-plugin", "dsh-router-agent");
  style.textContent = CSS;
  document.head.appendChild(style);
  return () => style.remove();
}
function SidebarIcon({ size = 20 }) {
  return /* @__PURE__ */ import_react12.default.createElement(RouterIcon, { size });
}
var inject = ["slots"];
function apply(ctx) {
  ctx.effect(() => insertStyles(), "dsh-router-agent: styles");
  const openSession = (sessionId) => {
    try {
      ctx.get("uiWorkspace")?.openSession?.(sessionId);
    } catch {
    }
  };
  const Panel = (props) => /* @__PURE__ */ import_react12.default.createElement(RouterPanel, { ...props, openSession });
  ctx.slots.inject(
    "main",
    () => ctx.slots.register(
      {
        name: "main",
        key: PANEL_ID
      },
      Panel
    )
  );
  ctx.slots.inject(
    "sidebar.panellist",
    () => ctx.slots.register(
      {
        name: "sidebar.panellist",
        id: PANEL_ID,
        order: 30,
        label: () => "Router"
      },
      SidebarIcon
    )
  );
}

    })(require, module, exports);
    return module.exports;
  },
});
