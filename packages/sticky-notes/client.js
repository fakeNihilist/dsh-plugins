/**
 * Browser half of the sticky-notes bundle.
 *
 * Surfaces the same user-scoped notes through two slots: a frame-wide
 * `shell.overlay` layer of draggable, resizable sticky notes with a small
 * bottom-right launcher, and a dedicated sidebar entry (`sidebar.panellist`)
 * that opens a `main` panel listing the same notes. Every note is persisted
 * through the Host's `/api/sticky-notes` route, never through a workspace or
 * session. The overlay is click-through except for its own cards and controls.
 * Saves carry each note's last observed version so concurrent views preserve
 * both edits, and live drafts over the size limit are kept local until trimmed.
 */

window.__ModuleLoader__.load({
  id: "dsh-plugin-sticky-notes",
  factory(require) {
    const React = require("react");
    const h = React.createElement;

    //#region constants and locale

    const NS = "sticky-notes";
    const API_PATH = "/api/sticky-notes";
    const PANEL_ID = "sticky-notes";
    const CHANNEL_NAME = "dsh-plugin-sticky-notes";
    const MAX_NOTES = 50;
    const MAX_HTML_LENGTH = 20_000;
    const MIN_NOTE_WIDTH = 240;
    const MAX_NOTE_WIDTH = 480;
    const MIN_NOTE_HEIGHT = 220;
    const MAX_NOTE_HEIGHT = 640;
    const DEFAULT_WIDTH = 300;
    const DEFAULT_HEIGHT = 330;
    const DEFAULT_COLOR = "#fff6bf";
    const NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
    const CARD_MARGIN = 8;
    const DOCK_RESERVED_BOTTOM = 72;
    const SAVE_DELAY_MS = 350;
    const RETRY_DELAY_MS = 2500;
    const REFRESH_INTERVAL_MS = 30_000;

    const PRESETS = Object.freeze([
      { id: "yellow", nameKey: "colorYellow", bg: "#fff6bf", header: "#f5e27d", footer: "#fff2ad", ink: "#3b3522" },
      { id: "green", nameKey: "colorGreen", bg: "#ddf3e3", header: "#a6ddb8", footer: "#ccebd5", ink: "#243c2c" },
      { id: "pink", nameKey: "colorPink", bg: "#fce2ea", header: "#f3b7cb", footer: "#fad1dc", ink: "#4a2934" },
      { id: "purple", nameKey: "colorPurple", bg: "#ede5fc", header: "#cdbbf2", footer: "#e2d5f8", ink: "#362a4c" },
      { id: "blue", nameKey: "colorBlue", bg: "#dff0ff", header: "#a6d1f7", footer: "#cbe6fc", ink: "#22394f" },
      { id: "orange", nameKey: "colorOrange", bg: "#ffe8d2", header: "#ffc58e", footer: "#ffd9b7", ink: "#4b3220" },
      { id: "gray", nameKey: "colorGray", bg: "#eceae4", header: "#d2d0c8", footer: "#e1dfd8", ink: "#34332f" },
    ]);

    /** Simplified Chinese is the dictionary source of truth. */
    const zh = {
      launcherLabel: "便签",
      panelIntro: "所有便签都在这里，与右下角悬浮便签实时同步。",
      countLabel: "便签数量",
      panelEmptyTitle: "还没有便签",
      panelEmptyHint: "点击「新建便签」记下第一条。",
      atLimitHint: "已达 50 张便签上限，删除一张后可继续新建。",
      launcherShow: "显示便签",
      launcherHide: "隐藏便签",
      launcherLoading: "便签加载中",
      newNote: "新建便签",
      maxNotesReached: "最多 50 张便签",
      noteAria: "便签内容",
      dragHint: "便签顶部栏，按方向键移动便签",
      resizeHint: "拖动调整便签大小，聚焦后可用方向键",
      noteGroup: "便签",
      blankNote: "空白便签",
      sizeAnnounce: "便签大小",
      formatting: "文本格式",
      placeholder: "记笔记…",
      bold: "加粗",
      italic: "斜体",
      underline: "下划线",
      strike: "删除线",
      bulletList: "项目符号列表",
      numberedList: "编号列表",
      clearFormat: "清除格式",
      paletteTitle: "便签颜色",
      close: "关闭",
      colorYellow: "柠檬黄",
      colorGreen: "薄荷绿",
      colorPink: "樱花粉",
      colorPurple: "薰衣草",
      colorBlue: "天空蓝",
      colorOrange: "蜜桃橙",
      colorGray: "石墨灰",
      customColor: "自定义颜色",
      hexLabel: "自定义颜色十六进制值",
      applyColor: "应用",
      invalidHex: "请输入 #RRGGBB 格式的颜色",
      deleteNote: "删除便签",
      confirmDelete: "删除这张便签？",
      cancel: "取消",
      delete: "删除",
      loading: "正在加载便签…",
      loadError: "便签加载失败",
      retry: "重试",
      saveError: "便签未保存，将自动重试",
      retrySave: "立即重试",
      overLimit: "便签内容超过 20,000 字符上限，请删减；超出部分尚未保存",
      conflictCopy: "这张便签已在其他窗口修改，你的内容已另存为新便签。",
      conflictRefreshed: "这张便签已在其他窗口修改，已刷新为最新内容。",
      dismissNotice: "知道了",
    };

    /** English dictionary, checked complete against the Chinese key set. */
    const en = {
      launcherLabel: "Notes",
      panelIntro: "Every note lives here and stays in sync with the floating notes.",
      countLabel: "Note count",
      panelEmptyTitle: "No notes yet",
      panelEmptyHint: "Click New note to write your first one.",
      atLimitHint: "You've reached the 50-note limit. Delete one to add another.",
      launcherShow: "Show notes",
      launcherHide: "Hide notes",
      launcherLoading: "Loading notes",
      newNote: "New note",
      maxNotesReached: "Up to 50 notes",
      noteAria: "Note text",
      dragHint: "Note title bar. Use the arrow keys to move this note.",
      resizeHint: "Drag to resize this note, or focus it and use the arrow keys.",
      noteGroup: "Note",
      blankNote: "Blank note",
      sizeAnnounce: "Note size",
      formatting: "Text formatting",
      placeholder: "Take a note…",
      bold: "Bold",
      italic: "Italic",
      underline: "Underline",
      strike: "Strikethrough",
      bulletList: "Bulleted list",
      numberedList: "Numbered list",
      clearFormat: "Clear formatting",
      paletteTitle: "Note color",
      close: "Close",
      colorYellow: "Lemon yellow",
      colorGreen: "Mint green",
      colorPink: "Blossom pink",
      colorPurple: "Lavender",
      colorBlue: "Sky blue",
      colorOrange: "Peach orange",
      colorGray: "Graphite gray",
      customColor: "Custom color",
      hexLabel: "Custom color hex value",
      applyColor: "Apply",
      invalidHex: "Enter a color in #RRGGBB format",
      deleteNote: "Delete note",
      confirmDelete: "Delete this note?",
      cancel: "Cancel",
      delete: "Delete",
      loading: "Loading notes…",
      loadError: "Couldn't load notes",
      retry: "Retry",
      saveError: "Notes aren't saved; retrying automatically",
      retrySave: "Retry now",
      overLimit: "This note is over the 20,000-character limit. Shorten it to save your changes.",
      conflictCopy: "This note changed in another window. Your version was saved as a new note.",
      conflictRefreshed: "This note changed in another window and was refreshed to the latest version.",
      dismissNotice: "Got it",
    };

    const FORMAT_BUTTONS = Object.freeze([
      { id: "bold", command: "bold", labelKey: "bold", toggle: true, glyph: "bold" },
      { id: "italic", command: "italic", labelKey: "italic", toggle: true, glyph: "italic" },
      { id: "underline", command: "underline", labelKey: "underline", toggle: true, glyph: "underline" },
      { id: "strike", command: "strikeThrough", labelKey: "strike", toggle: true, glyph: "strike" },
      { id: "bullets", command: "insertUnorderedList", labelKey: "bulletList", toggle: true, glyph: "bullets" },
      { id: "numbers", command: "insertOrderedList", labelKey: "numberedList", toggle: true, glyph: "numbers" },
      { id: "clear", command: "removeFormat", labelKey: "clearFormat", toggle: false, glyph: "clear" },
    ]);

    const STATE_COMMANDS = FORMAT_BUTTONS.filter((button) => button.toggle).map((button) => button.command);

    function translatorFor(t) {
      return typeof t === "function" ? t : (key) => en[key] ?? zh[key] ?? key;
    }

    //#endregion

    //#region pure helpers

    function isRecord(value) {
      return typeof value === "object" && value !== null && !Array.isArray(value);
    }

    function finite(value) {
      return typeof value === "number" && Number.isFinite(value);
    }

    function clamp(value, min, max) {
      return Math.min(Math.max(value, min), max);
    }

    function normalizeViewport(viewport) {
      const width = isRecord(viewport) && finite(viewport.width) ? viewport.width : 1280;
      const height = isRecord(viewport) && finite(viewport.height) ? viewport.height : 800;
      return { width: Math.max(240, Math.round(width)), height: Math.max(280, Math.round(height)) };
    }

    /**
     * Normalize `#rgb`, `#rrggbb`, and the same values without `#` into lowercase
     * six-digit hex. Returns null for everything else.
     */
    function normalizeHexColor(value) {
      if (typeof value !== "string") return null;
      let text = value.trim();
      if (text === "") return null;
      if (!text.startsWith("#")) text = `#${text}`;
      if (/^#[0-9a-f]{3}$/i.test(text)) {
        text = `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`;
      }
      if (!/^#[0-9a-f]{6}$/i.test(text)) return null;
      return text.toLowerCase();
    }

    function hexToRgb(hex) {
      const value = normalizeHexColor(hex) ?? DEFAULT_COLOR;
      return [
        Number.parseInt(value.slice(1, 3), 16),
        Number.parseInt(value.slice(3, 5), 16),
        Number.parseInt(value.slice(5, 7), 16),
      ];
    }

    function rgbToHex([r, g, b]) {
      return `#${[r, g, b].map((part) => clamp(Math.round(part), 0, 255).toString(16).padStart(2, "0")).join("")}`;
    }

    function mixHex(from, to, amount) {
      const a = hexToRgb(from);
      const b = hexToRgb(to);
      return rgbToHex(a.map((part, index) => part + (b[index] - part) * amount));
    }

    function rgba(hex, alpha) {
      const [r, g, b] = hexToRgb(hex);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }

    function relativeLuminance(hex) {
      const channels = hexToRgb(hex).map((part) => {
        const value = part / 255;
        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    }

    function contrastRatio(a, b) {
      const light = Math.max(relativeLuminance(a), relativeLuminance(b));
      const dark = Math.min(relativeLuminance(a), relativeLuminance(b));
      return (light + 0.05) / (dark + 0.05);
    }

    /**
     * Blend ink toward the background as far as legibility allows. The binary
     * search works in hex quantization, so the final guard steps back if
     * rounding lands a shade below the target ratio.
     */
    function softenInk(ink, bg, minimumRatio = 4.55) {
      if (contrastRatio(ink, bg) < minimumRatio) return ink;
      let low = 0;
      let high = 1;
      for (let index = 0; index < 18; index += 1) {
        const middle = (low + high) / 2;
        if (contrastRatio(mixHex(ink, bg, middle), bg) >= minimumRatio) low = middle;
        else high = middle;
      }
      let amount = low;
      let color = mixHex(ink, bg, amount);
      for (let guard = 0; guard < 24 && contrastRatio(color, bg) < minimumRatio; guard += 1) {
        amount = Math.max(0, amount - 0.02);
        color = mixHex(ink, bg, amount);
      }
      return color;
    }

    const THEME_CACHE = new Map();

    /**
     * Derive a complete, contrast-aware palette for any note color. Presets
     * carry hand-tuned chrome; custom colors derive theirs from their ink.
     */
    function themeForColor(color) {
      const bg = normalizeHexColor(color) ?? DEFAULT_COLOR;
      const cached = THEME_CACHE.get(bg);
      if (cached !== undefined) return cached;

      const preset = PRESETS.find((entry) => entry.bg === bg);
      let header;
      let footer;
      let ink;
      if (preset !== undefined) {
        header = preset.header;
        footer = preset.footer;
        ink = preset.ink;
      } else {
        const darkInk = "#2f2b24";
        const lightInk = "#fffaf0";
        ink = contrastRatio(bg, darkInk) >= contrastRatio(bg, lightInk) ? darkInk : lightInk;
        if (contrastRatio(ink, bg) < 4.5) {
          // Mid-tone custom colors cannot carry 4.5:1 with a softened ink;
          // pure black/white always reaches at least 4.58:1 on any background.
          ink = contrastRatio(bg, "#000000") >= contrastRatio(bg, "#ffffff") ? "#000000" : "#ffffff";
        }
        // Darkening chrome away from a light ink (and toward a dark ink) keeps
        // header/footer icons at or above their body contrast.
        header = mixHex(bg, "#000000", 0.12);
        footer = mixHex(bg, header, 0.5);
      }
      const theme = {
        bg,
        header,
        footer,
        ink,
        inkFaint: softenInk(ink, bg),
        hover: rgba(ink, 0.1),
        active: rgba(ink, 0.17),
        border: rgba(ink, 0.2),
        divider: rgba(ink, 0.15),
      };
      THEME_CACHE.set(bg, theme);
      return theme;
    }

    function makeNoteId(now) {
      let random;
      if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        random = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
      } else {
        random = Math.random().toString(36).slice(2, 14);
      }
      return `n-${now.toString(36)}-${random}`.slice(0, 64);
    }

    function normalizeClientNote(raw, fallbackZ = 0) {
      if (!isRecord(raw) || typeof raw.id !== "string" || !NOTE_ID_PATTERN.test(raw.id)) return null;
      const color = normalizeHexColor(raw.color) ?? DEFAULT_COLOR;
      const html = typeof raw.html === "string" ? raw.html.slice(0, MAX_HTML_LENGTH) : "";
      const x = finite(raw.x) ? clamp(Math.round(raw.x), CARD_MARGIN, 100_000) : 24;
      const y = finite(raw.y) ? clamp(Math.round(raw.y), CARD_MARGIN, 100_000) : 24;
      const width = finite(raw.width) ? clamp(Math.round(raw.width), MIN_NOTE_WIDTH, MAX_NOTE_WIDTH) : DEFAULT_WIDTH;
      const height = finite(raw.height) ? clamp(Math.round(raw.height), MIN_NOTE_HEIGHT, MAX_NOTE_HEIGHT) : DEFAULT_HEIGHT;
      const z = Number.isSafeInteger(raw.z) && raw.z >= 0 ? raw.z : fallbackZ;
      const version = Number.isSafeInteger(raw.version) && raw.version >= 0 ? raw.version : 0;
      return {
        id: raw.id,
        html,
        color,
        x,
        y,
        width,
        height,
        z,
        version,
        createdAt: finite(raw.createdAt) && raw.createdAt >= 0 ? raw.createdAt : 0,
        updatedAt: finite(raw.updatedAt) && raw.updatedAt >= 0 ? raw.updatedAt : 0,
      };
    }

    function normalizeSnapshot(payload) {
      if (!isRecord(payload) || !Array.isArray(payload.notes)) throw new Error("invalid_snapshot");
      const notes = [];
      const seen = new Set();
      for (const item of payload.notes) {
        const note = normalizeClientNote(item, notes.length);
        if (note === null || seen.has(note.id)) continue;
        seen.add(note.id);
        notes.push(note);
        if (notes.length >= MAX_NOTES) break;
      }
      const revision = Number.isSafeInteger(payload.revision) && payload.revision >= 0 ? payload.revision : 0;
      return { notes, revision };
    }

    function displayCardSize(note, viewport) {
      return {
        width: Math.min(note.width, Math.max(160, viewport.width - CARD_MARGIN * 2)),
        // Leave the bottom strip for the launcher so a freshly spawned card
        // never hides its toolbar behind the dock on short windows.
        height: Math.min(note.height, Math.max(180, viewport.height - CARD_MARGIN - DOCK_RESERVED_BOTTOM)),
      };
    }

    /** Resizable bounds that stay inside the stored limits and the viewport. */
    function sizeBoundsForViewport(viewport) {
      const safe = normalizeViewport(viewport);
      return {
        minWidth: MIN_NOTE_WIDTH,
        maxWidth: Math.max(MIN_NOTE_WIDTH, Math.min(MAX_NOTE_WIDTH, safe.width - CARD_MARGIN * 2)),
        minHeight: MIN_NOTE_HEIGHT,
        maxHeight: Math.max(
          MIN_NOTE_HEIGHT,
          Math.min(MAX_NOTE_HEIGHT, safe.height - CARD_MARGIN - DOCK_RESERVED_BOTTOM),
        ),
      };
    }

    /**
     * Floating-card bounds for a resize that keeps the top-left corner where
     * it is. Growth stops at the viewport edge instead of sliding the card.
     */
    function overlayResizeBounds(viewport, left, top) {
      const safe = normalizeViewport(viewport);
      const bounds = sizeBoundsForViewport(safe);
      return {
        ...bounds,
        maxWidth: Math.max(
          MIN_NOTE_WIDTH,
          Math.min(bounds.maxWidth, Math.floor(safe.width - CARD_MARGIN - left)),
        ),
        maxHeight: Math.max(
          MIN_NOTE_HEIGHT,
          Math.min(bounds.maxHeight, Math.floor(safe.height - CARD_MARGIN - top)),
        ),
      };
    }

    const POSITION_STEPS = Object.freeze([28, 24, 20, 16, 12, 10, 8, 7, 6, 5, 4, 3, 2, 1]);

    function axisCandidates(minimum, maximum, step) {
      const values = [];
      for (let value = maximum; value >= minimum; value -= step) values.push(value);
      if (values[values.length - 1] !== minimum) values.push(minimum);
      return values;
    }

    /**
     * Pick a fresh cascade/grid position near the bottom-right, above the
     * launcher. Cascade slots fill first; then the densest still-unique grid
     * that fits the remaining notes spreads cards across free cells. On a
     * narrow viewport this falls back to every free integer coordinate rather
     * than reusing one spot.
     */
    function findNotePosition(notes, viewport, size) {
      const safeViewport = normalizeViewport(viewport);
      const maxX = Math.max(CARD_MARGIN, safeViewport.width - size.width - CARD_MARGIN);
      const maxY = Math.max(CARD_MARGIN, safeViewport.height - size.height - CARD_MARGIN);
      const baseX = clamp(safeViewport.width - size.width - 24, CARD_MARGIN, maxX);
      const baseY = clamp(safeViewport.height - size.height - DOCK_RESERVED_BOTTOM, CARD_MARGIN, maxY);
      const occupied = notes.map((note) => ({
        x: clamp(note.x, CARD_MARGIN, maxX),
        y: clamp(note.y, CARD_MARGIN, maxY),
      }));
      const isFree = (x, y, tolerance) =>
        !occupied.some((note) => Math.abs(note.x - x) < tolerance && Math.abs(note.y - y) < tolerance);

      for (let offset = 0; offset < 6; offset += 1) {
        const x = clamp(baseX - offset * 28, CARD_MARGIN, maxX);
        const y = clamp(baseY - offset * 28, CARD_MARGIN, maxY);
        if (isFree(x, y, 10)) return { x: Math.round(x), y: Math.round(y) };
      }

      let belowDock = null;
      let belowDockDistance = Infinity;
      for (const step of POSITION_STEPS) {
        const xs = axisCandidates(CARD_MARGIN, maxX, step);
        const ys = axisCandidates(CARD_MARGIN, maxY, step);
        if (xs.length * ys.length < notes.length + 1) continue;
        xs.sort((a, b) => Math.abs(a - baseX) - Math.abs(b - baseX) || b - a);
        ys.sort((a, b) => Math.abs(a - baseY) - Math.abs(b - baseY) || b - a);
        const tolerance = Math.max(1, Math.ceil(step * 0.75));
        for (const y of ys) {
          for (const x of xs) {
            if (!isFree(x, y, tolerance)) continue;
            if (y <= baseY) return { x: Math.round(x), y: Math.round(y) };
            // Remember the closest cell that enters the dock strip, but keep
            // searching finer steps for an on-screen spot above the dock.
            const distance = (x - baseX) ** 2 + (y - baseY) ** 2;
            if (distance < belowDockDistance) {
              belowDockDistance = distance;
              belowDock = { x: Math.round(x), y: Math.round(y) };
            }
          }
        }
      }
      if (belowDock !== null) return belowDock;

      // Absolute fallback for a viewport whose grid capacity was below the
      // note count at every step: every free integer point is still unique.
      for (const y of axisCandidates(CARD_MARGIN, maxY, 1)) {
        for (const x of axisCandidates(CARD_MARGIN, maxX, 1)) {
          if (isFree(x, y, 1)) return { x: Math.round(x), y: Math.round(y) };
        }
      }
      return { x: Math.round(baseX), y: Math.round(baseY) };
    }

    const ALLOWED_TAGS = new Map([
      ["B", "B"],
      ["STRONG", "B"],
      ["I", "I"],
      ["EM", "I"],
      ["U", "U"],
      ["S", "S"],
      ["STRIKE", "S"],
      ["DEL", "S"],
      ["UL", "UL"],
      ["OL", "OL"],
      ["LI", "LI"],
      ["DIV", "DIV"],
      ["P", "P"],
      ["BR", "BR"],
    ]);
    const DROPPED_TAGS = new Set([
      "SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE", "SVG", "MATH",
      "LINK", "META", "IMG", "VIDEO", "AUDIO", "SOURCE", "CANVAS", "NOSCRIPT",
      "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT",
    ]);

    /**
     * Rebuild note HTML from an allowlist of formatting tags, dropping every
     * attribute. Unknown wrappers are unwrapped; active or embedded content is
     * removed with its descendants.
     */
    function sanitizeHtml(raw) {
      const input = typeof raw === "string" ? raw : "";
      if (typeof DOMParser !== "function" || typeof document === "undefined") return "";
      const parsed = new DOMParser().parseFromString(`<!doctype html><body>${input}</body>`, "text/html");
      const output = document.createElement("div");

      function copyChildren(source, target) {
        for (const child of Array.from(source.childNodes)) {
          if (child.nodeType === 3) {
            target.appendChild(document.createTextNode(child.nodeValue ?? ""));
            continue;
          }
          if (child.nodeType !== 1) continue;
          const tag = child.tagName.toUpperCase();
          if (DROPPED_TAGS.has(tag)) continue;
          const allowed = ALLOWED_TAGS.get(tag);
          if (allowed === "BR") {
            target.appendChild(document.createElement("BR"));
          } else if (allowed !== undefined) {
            const element = document.createElement(allowed);
            copyChildren(child, element);
            target.appendChild(element);
          } else {
            copyChildren(child, target);
          }
        }
      }

      copyChildren(parsed.body, output);
      return output.innerHTML;
    }

    function isNoteBlank(html) {
      return (
        sanitizeHtml(html)
          .replace(/<[^>]*>/g, "")
          .replace(/&nbsp;|&#160;/g, " ")
          .replace(/\u200B/g, "")
          .trim() === ""
      );
    }

    /** First words of a note's plain text, used to name its group for assistive tech. */
    function noteTextPreview(html, limit = 24) {
      let text = typeof html === "string" ? html : "";
      text = text
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<\/(?:div|p|li|ul|ol)>/gi, " ")
        .replace(/<(?:div|p|li|ul|ol)[^>]*>/gi, " ")
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;|&#160;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&[a-z]+;|&#\d+;/gi, " ");
      text = text.replace(/\u200B/g, "").replace(/\s+/g, " ").trim();
      if (text === "") return null;
      return text.length > limit ? `${text.slice(0, limit)}…` : text;
    }

    //#endregion

    //#region controller

    /**
     * Client-side note store and persistence queue.
     *
     * Mutations update the snapshot synchronously and coalesce per-note saves.
     * One flush runs at a time; transient failures keep the latest operations
     * queued and retry automatically.
     */
    function createController(options = {}) {
      const fetchImpl = options.fetchImpl;
      if (typeof fetchImpl !== "function") throw new TypeError("createController requires fetchImpl");
      const now = options.now ?? (() => Date.now());
      const setTimeoutImpl = options.setTimeoutImpl ?? ((fn, ms) => setTimeout(fn, ms));
      const clearTimeoutImpl = options.clearTimeoutImpl ?? ((id) => clearTimeout(id));
      const setIntervalImpl = options.setIntervalImpl ?? ((fn, ms) => setInterval(fn, ms));
      const clearIntervalImpl = options.clearIntervalImpl ?? ((id) => clearInterval(id));
      const saveDelayMs = options.saveDelayMs ?? SAVE_DELAY_MS;
      const retryDelayMs = options.retryDelayMs ?? RETRY_DELAY_MS;
      const refreshIntervalMs = options.refreshIntervalMs ?? REFRESH_INTERVAL_MS;
      const windowObject = options.windowObject ?? null;
      const channel = options.channel ?? null;
      const sourceId = options.sourceId ?? makeNoteId(now());

      let state = {
        status: "idle",
        notes: [],
        revision: 0,
        sync: "idle",
        error: null,
        overLimit: 0,
        notice: null,
      };
      const listeners = new Set();
      const serverVersions = new Map();
      const overLimitIds = new Set();
      let pendingOps = [];
      let timer = null;
      let intervalId = null;
      let flushing = null;
      let refreshPromise = null;
      let refreshQueued = false;
      let retryBlocked = false;
      let started = false;
      let attached = false;
      let disposed = false;
      let revision = 0;

      function emit(patch) {
        state = { ...state, ...patch };
        for (const listener of [...listeners]) listener();
      }

      function getSnapshot() {
        return state;
      }

      function subscribe(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      }

      function hasPendingOps() {
        return pendingOps.length > 0 || flushing !== null || overLimitIds.size > 0;
      }

      function dirtySync() {
        return state.sync === "error" ? "error" : "saving";
      }

      function topZ(notes = state.notes) {
        let highest = -1;
        for (const note of notes) {
          if (Number.isSafeInteger(note.z) && note.z > highest) highest = note.z;
        }
        return highest;
      }

      function scheduleFlush(delay) {
        if (disposed) return;
        if (timer !== null) clearTimeoutImpl(timer);
        timer = setTimeoutImpl(() => {
          timer = null;
          void flushNow();
        }, delay);
      }

      function queueSaveOp(note) {
        if (overLimitIds.has(note.id)) return;
        pendingOps = pendingOps.filter((op) => op.id !== note.id);
        pendingOps.push({ op: "save", id: note.id, note: { ...note } });
        scheduleFlush(saveDelayMs);
      }

      function buildOpBody(op) {
        if (op.op === "save") {
          return {
            op: "save",
            note: { ...op.note },
            baseVersion: serverVersions.get(op.id) ?? 0,
          };
        }
        return { op: "delete", id: op.id, baseVersion: serverVersions.get(op.id) ?? 0 };
      }

      /**
       * Resolve a 409 without discarding either side. A stale save keeps the
       * remote note under its original id and saves this window's latest local
       * draft as a new note; a stale delete restores the remote edit.
       */
      function resolveConflict(op, payload) {
        const remote = isRecord(payload?.note) ? normalizeClientNote(payload.note) : null;
        if (payload && Number.isSafeInteger(payload.revision) && payload.revision >= 0) {
          revision = payload.revision;
        }
        if (op.op === "save") {
          const localStillPresent = state.notes.some((note) => note.id === op.id);
          if (!localStillPresent) {
            // The note was deleted locally while its save was in flight. Keep
            // that delete intent, but advance its base version to the remote edit.
            pendingOps = pendingOps.filter((item) => !(item.id === op.id && item.op === "save"));
            if (remote === null) serverVersions.delete(op.id);
            else serverVersions.set(op.id, remote.version);
            emit({
              revision,
              overLimit: overLimitIds.size,
              sync: pendingOps.length > 0 ? dirtySync() : state.sync,
            });
            return;
          }

          let local = op.note;
          for (const item of pendingOps) {
            if (item.id === op.id && item.op === "save") local = item.note;
          }
          pendingOps = pendingOps.filter((item) => item.id !== op.id);
          overLimitIds.delete(op.id);
          let notes = state.notes;
          if (remote === null) {
            notes = notes.filter((note) => note.id !== op.id);
            serverVersions.delete(op.id);
          } else {
            notes = notes.map((note) => (note.id === op.id ? remote : note));
            serverVersions.set(op.id, remote.version);
          }

          let notice = "conflict-refreshed";
          if (notes.length < MAX_NOTES) {
            let copyId = makeNoteId(now());
            const ids = new Set(notes.map((note) => note.id));
            for (let attempt = 0; attempt < 8 && ids.has(copyId); attempt += 1) copyId = makeNoteId(now());
            if (!ids.has(copyId)) {
              const time = now();
              const copy = {
                ...local,
                id: copyId,
                version: 0,
                z: topZ(notes) + 1,
                x: clamp(local.x + 24, CARD_MARGIN, 100_000),
                y: clamp(local.y + 24, CARD_MARGIN, 100_000),
                createdAt: time,
                updatedAt: time,
              };
              notes = [...notes, copy];
              serverVersions.set(copyId, 0);
              pendingOps.push({ op: "save", id: copyId, note: { ...copy } });
              notice = "conflict-copy";
            }
          }
          emit({
            notes,
            revision,
            overLimit: overLimitIds.size,
            sync: pendingOps.length > 0 ? dirtySync() : state.sync,
            notice,
          });
          return;
        }

        // A delete lost the race. Restore the latest remote note instead of
        // deleting an edit this window never saw.
        pendingOps = pendingOps.filter((item) => item.id !== op.id);
        let notes = state.notes;
        if (remote === null) {
          notes = notes.filter((note) => note.id !== op.id);
          serverVersions.delete(op.id);
        } else {
          notes = notes.some((note) => note.id === op.id)
            ? notes.map((note) => (note.id === op.id ? remote : note))
            : [...notes, remote];
          serverVersions.set(op.id, remote.version);
        }
        emit({
          notes,
          revision,
          overLimit: overLimitIds.size,
          sync: pendingOps.length > 0 ? dirtySync() : state.sync,
          notice: "conflict-refreshed",
        });
      }

      async function runFlush(flushOptions) {
        while (pendingOps.length > 0) {
          const op = pendingOps[0];
          let response;
          try {
            response = await fetchImpl(API_PATH, {
              method: "POST",
              headers: { "content-type": "application/json", accept: "application/json" },
              credentials: "same-origin",
              body: JSON.stringify(buildOpBody(op)),
              keepalive: Boolean(flushOptions.keepalive),
            });
          } catch {
            if (disposed) return;
            emit({ sync: "error", error: "save" });
            scheduleFlush(retryDelayMs);
            return;
          }
          if (response && response.status === 409) {
            let conflictPayload = null;
            try {
              conflictPayload = await response.json();
            } catch {
              conflictPayload = null;
            }
            resolveConflict(op, conflictPayload);
            continue;
          }
          if (!response || !response.ok) {
            const permanent = response && response.status >= 400 && response.status < 500 && response.status !== 429;
            if (permanent) {
              // Keep the operation queued so focus refresh cannot overwrite the
              // unsaved local state, but stop automatic retries until the user
              // retries or edits again.
              retryBlocked = true;
              if (!disposed) emit({ sync: "error", error: "save" });
              return;
            }
            if (disposed) return;
            emit({ sync: "error", error: "save" });
            scheduleFlush(retryDelayMs);
            return;
          }
          let payload = null;
          try {
            payload = await response.json();
          } catch {
            payload = null;
          }
          pendingOps = pendingOps.filter((item) => item !== op);
          if (payload && Number.isSafeInteger(payload.revision) && payload.revision >= 0) {
            revision = payload.revision;
          }
          if (op.op === "save") {
            const committed = payload && isRecord(payload.note) ? normalizeClientNote(payload.note) : null;
            if (committed !== null) {
              serverVersions.set(op.id, committed.version);
              if (state.notes.some((note) => note.id === op.id)) {
                emit({
                  notes: state.notes.map((note) =>
                    note.id === op.id ? { ...note, version: committed.version } : note,
                  ),
                  revision,
                  overLimit: overLimitIds.size,
                });
              }
            }
          } else if (!payload || payload.deleted !== false) {
            serverVersions.delete(op.id);
          }
        }
        if (disposed) return;
        retryBlocked = false;
        emit({
          sync: "idle",
          error: state.status === "error" ? "load" : null,
          revision,
        });
        try {
          channel?.postMessage?.({ type: "changed", source: sourceId });
        } catch {
          // A closed or unsupported channel only costs cross-window refresh.
        }
      }

      function flushNow(flushOptions = {}) {
        if (timer !== null) {
          clearTimeoutImpl(timer);
          timer = null;
        }
        if (flushing !== null) return flushing;
        if (pendingOps.length === 0) return Promise.resolve();
        flushing = runFlush(flushOptions).finally(() => {
          flushing = null;
          if (disposed) return;
          if (!retryBlocked && pendingOps.length > 0 && timer === null) scheduleFlush(saveDelayMs);
          if (refreshQueued && !hasPendingOps()) {
            refreshQueued = false;
            void load();
          }
        });
        return flushing;
      }

      function load(loadOptions = {}) {
        if (disposed) return Promise.resolve(state);
        if (refreshPromise !== null) return refreshPromise;
        const showLoading = loadOptions.retry === true || state.status === "idle" || state.status === "error";
        if (showLoading) emit({ status: "loading", error: null });
        if (!hasPendingOps()) refreshQueued = false;
        let task;
        task = (async () => {
          try {
            const response = await fetchImpl(API_PATH, {
              method: "GET",
              headers: { accept: "application/json" },
              credentials: "same-origin",
              cache: "no-store",
            });
            if (!response || !response.ok) throw new Error("load_failed");
            const snapshot = normalizeSnapshot(await response.json());
            if (disposed) return state;
            if (hasPendingOps()) return state;
            revision = snapshot.revision;
            serverVersions.clear();
            for (const note of snapshot.notes) serverVersions.set(note.id, note.version);
            overLimitIds.clear();
            emit({
              status: "ready",
              notes: snapshot.notes,
              revision,
              error: null,
              sync: "idle",
              overLimit: 0,
            });
            return state;
          } catch {
            if (disposed) return state;
            if (showLoading) emit({ status: "error", error: "load" });
            return state;
          } finally {
            if (refreshPromise === task) refreshPromise = null;
          }
        })();
        refreshPromise = task;
        return task;
      }

      function maybeRefresh() {
        if (disposed || state.status !== "ready") return;
        if (hasPendingOps()) {
          refreshQueued = true;
          return;
        }
        refreshQueued = false;
        void load();
      }

      function handleFocus() {
        maybeRefresh();
      }

      function handlePageHide() {
        void flushNow({ keepalive: true });
      }

      function handleOnline() {
        if (pendingOps.length > 0) void flushNow();
        else maybeRefresh();
      }

      function handleVisibility() {
        const visibility = windowObject?.document?.visibilityState;
        if (visibility === "hidden") void flushNow({ keepalive: true });
        else maybeRefresh();
      }

      function handleChannelMessage(event) {
        const data = event?.data;
        if (data?.type === "changed" && data.source !== sourceId) maybeRefresh();
      }

      function attach() {
        if (attached) return;
        attached = true;
        if (windowObject) {
          try {
            windowObject.addEventListener("focus", handleFocus);
            windowObject.addEventListener("pagehide", handlePageHide);
            windowObject.addEventListener("online", handleOnline);
            windowObject.document?.addEventListener("visibilitychange", handleVisibility);
            if (refreshIntervalMs > 0) {
              intervalId = setIntervalImpl(() => maybeRefresh(), refreshIntervalMs);
            }
          } catch {
            // Window events are an enhancement; the controller still loads on start.
          }
        }
        if (channel) {
          try {
            channel.onmessage = handleChannelMessage;
          } catch {
            // Ignore channel wiring failures; explicit focus refresh still works.
          }
        }
      }

      function detach() {
        if (!attached) return;
        attached = false;
        if (windowObject) {
          try {
            windowObject.removeEventListener("focus", handleFocus);
            windowObject.removeEventListener("pagehide", handlePageHide);
            windowObject.removeEventListener("online", handleOnline);
            windowObject.document?.removeEventListener("visibilitychange", handleVisibility);
          } catch {
            // Ignore partial listener teardown.
          }
        }
        if (intervalId !== null) {
          clearIntervalImpl(intervalId);
          intervalId = null;
        }
        if (channel) {
          try {
            channel.onmessage = null;
            channel.close?.();
          } catch {
            // Already closed.
          }
        }
      }

      function start() {
        if (started) return refreshPromise ?? Promise.resolve(state);
        started = true;
        attach();
        return load();
      }

      function retryLoad() {
        return load({ retry: true });
      }

      function createNote(noteOptions = {}) {
        if (state.status !== "ready" || state.notes.length >= MAX_NOTES) return null;
        const viewport = normalizeViewport(noteOptions.viewport);
        const width = DEFAULT_WIDTH;
        const height = DEFAULT_HEIGHT;
        const display = displayCardSize({ width, height }, viewport);
        const position = findNotePosition(state.notes, viewport, display);
        const time = now();
        const color = normalizeHexColor(noteOptions.color) ?? DEFAULT_COLOR;
        const note = {
          id: makeNoteId(time),
          html: "",
          color,
          x: position.x,
          y: position.y,
          width,
          height,
          z: topZ(state.notes) + 1,
          version: 0,
          createdAt: time,
          updatedAt: time,
        };
        serverVersions.set(note.id, 0);
        emit({
          notes: [...state.notes, note],
          sync: dirtySync(),
          overLimit: overLimitIds.size,
          notice: state.notice,
        });
        queueSaveOp(note);
        return note.id;
      }

      function updateNote(id, patch = {}, updateOptions = {}) {
        if (state.status !== "ready") return false;
        const index = state.notes.findIndex((note) => note.id === id);
        if (index === -1) return false;
        const current = state.notes[index];
        const next = { ...current };
        let changed = false;
        let htmlTouched = false;

        if (typeof patch.html === "string") {
          if (patch.html !== next.html) {
            // Never truncate a live draft: an over-limit note stays local,
            // remains editable in full, and blocks refresh until trimmed.
            next.html = patch.html;
            changed = true;
            htmlTouched = true;
          }
        }
        if (patch.color !== undefined) {
          const color = normalizeHexColor(patch.color);
          if (color !== null && color !== next.color) {
            next.color = color;
            changed = true;
          }
        }
        if (finite(patch.x)) {
          const x = Math.round(clamp(patch.x, CARD_MARGIN, 100_000));
          if (x !== next.x) {
            next.x = x;
            changed = true;
          }
        }
        if (finite(patch.y)) {
          const y = Math.round(clamp(patch.y, CARD_MARGIN, 100_000));
          if (y !== next.y) {
            next.y = y;
            changed = true;
          }
        }
        if (finite(patch.width)) {
          const width = Math.round(clamp(patch.width, MIN_NOTE_WIDTH, MAX_NOTE_WIDTH));
          if (width !== next.width) {
            next.width = width;
            changed = true;
          }
        }
        if (finite(patch.height)) {
          const height = Math.round(clamp(patch.height, MIN_NOTE_HEIGHT, MAX_NOTE_HEIGHT));
          if (height !== next.height) {
            next.height = height;
            changed = true;
          }
        }
        if (!changed) return false;

        if (htmlTouched) {
          if (next.html.length > MAX_HTML_LENGTH) overLimitIds.add(id);
          else overLimitIds.delete(id);
        }
        const limited = overLimitIds.has(id);
        const hasHigher = state.notes.some((note) => note.id !== id && note.z >= next.z);
        if (!limited && updateOptions.raise !== false && hasHigher) {
          next.z = topZ(state.notes) + 1;
        }
        next.updatedAt = now();
        // Keep array order stable: DOM order follows creation order, while z
        // alone controls visual stacking. Focus never reshuffles Tab order.
        const notes = state.notes.map((note, noteIndex) => (noteIndex === index ? next : note));
        const persist = updateOptions.persist !== false && !limited;
        if (limited) pendingOps = pendingOps.filter((op) => op.id !== id);
        emit({ notes, overLimit: overLimitIds.size, sync: persist ? dirtySync() : state.sync });
        if (persist) queueSaveOp(next);
        return true;
      }

      function raiseNote(id) {
        if (state.status !== "ready") return false;
        const index = state.notes.findIndex((note) => note.id === id);
        if (index === -1) return false;
        const current = state.notes[index];
        const top = topZ(state.notes);
        const uniqueTop = current.z === top && state.notes.filter((note) => note.z === top).length === 1;
        if (uniqueTop) return false;
        const raised = { ...current, z: top + 1, updatedAt: now() };
        const notes = state.notes.map((note, noteIndex) => (noteIndex === index ? raised : note));
        const limited = overLimitIds.has(id);
        emit({
          notes,
          overLimit: overLimitIds.size,
          sync: limited ? state.sync : dirtySync(),
        });
        queueSaveOp(raised);
        return true;
      }

      function commitNote(id) {
        if (state.status !== "ready") return false;
        const note = state.notes.find((item) => item.id === id);
        if (note === undefined) return false;
        if (overLimitIds.has(id)) return true;
        emit({ sync: dirtySync() });
        queueSaveOp(note);
        return true;
      }

      function deleteNote(id) {
        if (state.status !== "ready") return false;
        if (!state.notes.some((note) => note.id === id)) return false;
        pendingOps = pendingOps.filter((op) => op.id !== id);
        pendingOps.push({ op: "delete", id });
        overLimitIds.delete(id);
        emit({
          notes: state.notes.filter((note) => note.id !== id),
          sync: dirtySync(),
          overLimit: overLimitIds.size,
        });
        scheduleFlush(saveDelayMs);
        return true;
      }

      function dismissNotice() {
        if (state.notice !== null) emit({ notice: null });
      }

      function dispose() {
        if (disposed) return;
        const hadPending = pendingOps.length > 0;
        disposed = true;
        if (timer !== null) {
          clearTimeoutImpl(timer);
          timer = null;
        }
        detach();
        if (hadPending) void flushNow({ keepalive: true });
      }

      return {
        start,
        retryLoad,
        refresh: () => load(),
        createNote,
        updateNote,
        raiseNote,
        commitNote,
        deleteNote,
        dismissNotice,
        flushNow,
        dispose,
        subscribe,
        getSnapshot,
        hasPendingOps,
      };
    }

    //#endregion

    //#region icons and glyphs

    function PlusIcon() {
      return h(
        "svg",
        {
          viewBox: "0 0 20 20",
          width: 18,
          height: 18,
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.8,
          strokeLinecap: "round",
          "aria-hidden": true,
          focusable: "false",
        },
        h("path", { d: "M10 4.5v11M4.5 10h11" }),
      );
    }

    function CloseIcon() {
      return h(
        "svg",
        {
          viewBox: "0 0 20 20",
          width: 18,
          height: 18,
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.65,
          strokeLinecap: "round",
          "aria-hidden": true,
          focusable: "false",
        },
        h("path", { d: "M5.6 5.6l8.8 8.8M14.4 5.6l-8.8 8.8" }),
      );
    }

    function ResizeIcon() {
      return h(
        "svg",
        {
          className: "dsn-resize-icon",
          viewBox: "0 0 18 18",
          width: 16,
          height: 16,
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.5,
          strokeLinecap: "round",
          "aria-hidden": true,
          focusable: "false",
        },
        h("path", { d: "M6.5 14.5 14.5 6.5M10.5 14.5 14.5 10.5" }),
      );
    }

    function NoteIcon({ size = 16 } = {}) {
      return h(
        "svg",
        {
          viewBox: "0 0 18 18",
          width: size,
          height: size,
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.35,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": true,
          focusable: "false",
        },
        h("path", { d: "M3.2 2.5h11.6v8.2l-4.4 4.8H3.2z" }),
        h("path", { d: "M10.4 15.5v-4.8h4.4" }),
      );
    }

    function AlertIcon() {
      return h(
        "svg",
        {
          className: "dsn-notice-icon",
          viewBox: "0 0 16 16",
          width: 16,
          height: 16,
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.35,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": true,
          focusable: "false",
        },
        h("path", { d: "M8 2.3 14.2 13H1.8z" }),
        h("path", { d: "M8 6.2v3.4M8 11.5v.1" }),
      );
    }

    function FormatGlyph({ glyph }) {
      if (glyph === "bold") {
        return h("span", { className: "dsn-glyph dsn-glyph--bold", "aria-hidden": true }, "B");
      }
      if (glyph === "italic") {
        return h("span", { className: "dsn-glyph dsn-glyph--italic", "aria-hidden": true }, "I");
      }
      if (glyph === "underline") {
        return h("span", { className: "dsn-glyph dsn-glyph--underline", "aria-hidden": true }, "U");
      }
      if (glyph === "strike") {
        return h("span", { className: "dsn-glyph dsn-glyph--strike", "aria-hidden": true }, "ab");
      }
      if (glyph === "bullets") {
        return h(
          "svg",
          {
            className: "dsn-glyph-svg",
            viewBox: "0 0 18 18",
            width: 18,
            height: 18,
            fill: "none",
            stroke: "currentColor",
            strokeWidth: 1.5,
            strokeLinecap: "round",
            "aria-hidden": true,
            focusable: "false",
          },
          h("circle", { cx: 3.1, cy: 4.8, r: 1.05, fill: "currentColor", stroke: "none" }),
          h("circle", { cx: 3.1, cy: 9, r: 1.05, fill: "currentColor", stroke: "none" }),
          h("circle", { cx: 3.1, cy: 13.2, r: 1.05, fill: "currentColor", stroke: "none" }),
          h("path", { d: "M6.6 4.8h8.4M6.6 9h8.4M6.6 13.2h8.4" }),
        );
      }
      if (glyph === "numbers") {
        return h(
          "svg",
          {
            className: "dsn-glyph-svg",
            viewBox: "0 0 18 18",
            width: 18,
            height: 18,
            fill: "none",
            stroke: "currentColor",
            strokeWidth: 1.45,
            strokeLinecap: "round",
            "aria-hidden": true,
            focusable: "false",
          },
          h(
            "g",
            {
              fill: "currentColor",
              stroke: "none",
              fontSize: 6.1,
              fontWeight: 600,
              fontFamily: "Segoe UI, system-ui, sans-serif",
            },
            h("text", { x: 0.9, y: 6.8 }, "1"),
            h("text", { x: 0.9, y: 11.2 }, "2"),
            h("text", { x: 0.9, y: 15.6 }, "3"),
          ),
          h("path", { d: "M7.2 4.8h8.2M7.2 9h8.2M7.2 13.2h8.2" }),
        );
      }
      return h(
        "svg",
        {
          className: "dsn-glyph-svg",
          viewBox: "0 0 18 18",
          width: 18,
          height: 18,
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.45,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": true,
          focusable: "false",
        },
        h("path", { d: "M3.8 5.1h7.3M7.4 5.1l-1.3 9" }),
        h("path", { d: "M12 11.7l3.2 3.2M15.2 11.7 12 14.9" }),
      );
    }

    //#endregion

    //#region viewport hook

    function readViewport() {
      const width = typeof window !== "undefined" && finite(window.innerWidth) ? window.innerWidth : 1280;
      const height = typeof window !== "undefined" && finite(window.innerHeight) ? window.innerHeight : 800;
      return normalizeViewport({ width, height });
    }

    function useViewportSize() {
      const [viewport, setViewport] = React.useState(readViewport);
      React.useEffect(() => {
        const handleResize = () => setViewport(readViewport());
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
      }, []);
      return viewport;
    }

    //#endregion

    //#region card component

    const EMPTY_FORMAT_STATE = Object.freeze(
      Object.fromEntries(STATE_COMMANDS.map((command) => [command, false])),
    );

    function sameFormatState(a, b) {
      for (const command of STATE_COMMANDS) {
        if (a[command] !== b[command]) return false;
      }
      return true;
    }

    function StickyNoteCard(props) {
      const {
        note, viewport, translate, controller, menu,
        canCreate, shouldFocus, onEdit, onCreate, onToggleColor,
        onCloseMenu, onRequestDelete, onConfirmDelete, onApplyColor, onFocusHandled,
        variant = "overlay", maxWidth,
      } = props;

      const panelCard = variant === "panel";
      const theme = themeForColor(note.color);
      const size = panelCard
        ? { width: note.width, height: note.height }
        : displayCardSize(note, viewport);
      const bounds = sizeBoundsForViewport(viewport);
      const maxX = Math.max(CARD_MARGIN, viewport.width - size.width - CARD_MARGIN);
      const maxY = Math.max(CARD_MARGIN, viewport.height - size.height - CARD_MARGIN);
      const left = clamp(note.x, CARD_MARGIN, maxX);
      const top = clamp(note.y, CARD_MARGIN, maxY);
      const resizeBounds = panelCard
        ? {
            minWidth: bounds.minWidth,
            maxWidth: Math.max(
              bounds.minWidth,
              Math.min(
                MAX_NOTE_WIDTH,
                finite(maxWidth) && maxWidth > 0 ? Math.floor(maxWidth) : bounds.maxWidth,
              ),
            ),
            minHeight: bounds.minHeight,
            maxHeight: MAX_NOTE_HEIGHT,
          }
        : overlayResizeBounds(viewport, left, top);
      const notePreview = React.useMemo(() => noteTextPreview(note.html), [note.html]);
      const noteLabel = `${translate("noteGroup")}: ${notePreview ?? translate("blankNote")}`;
      const liveRegionId = `dsn-size-${variant}-${note.id}`;

      const [dragging, setDragging] = React.useState(false);
      const [resizing, setResizing] = React.useState(false);
      const [liveSize, setLiveSize] = React.useState("");
      const [formatState, setFormatState] = React.useState(EMPTY_FORMAT_STATE);
      const [draftColor, setDraftColor] = React.useState(note.color);
      const [invalidHex, setInvalidHex] = React.useState(false);

      const editorRef = React.useRef(null);
      const paletteRef = React.useRef(null);
      const deleteRef = React.useRef(null);
      const paletteTriggerRef = React.useRef(null);
      const deleteTriggerRef = React.useRef(null);
      const cancelRef = React.useRef(null);
      const savedRangeRef = React.useRef(null);
      const dragRef = React.useRef(null);
      const resizeRef = React.useRef(null);
      const onEditRef = React.useRef(onEdit);
      const closeMenuRef = React.useRef(onCloseMenu);
      onEditRef.current = onEdit;
      closeMenuRef.current = onCloseMenu;

      const initialHtmlRef = React.useRef(null);
      if (initialHtmlRef.current === null) initialHtmlRef.current = sanitizeHtml(note.html);
      const lastPropHtmlRef = React.useRef(note.html);
      const lastDomHtmlRef = React.useRef(initialHtmlRef.current);

      // Adopt external changes (another window or a fresh load) without
      // overwriting text while the editor is echoing the user's own input.
      React.useEffect(() => {
        const editor = editorRef.current;
        if (editor === null || note.html === lastPropHtmlRef.current) return;
        const clean = sanitizeHtml(note.html);
        lastPropHtmlRef.current = note.html;
        lastDomHtmlRef.current = clean;
        if (editor.innerHTML !== clean) editor.innerHTML = clean;
      }, [note.html]);

      React.useEffect(() => {
        if (menu === "color") {
          setDraftColor(note.color);
          setInvalidHex(false);
        }
      }, [menu, note.color]);

      React.useEffect(() => {
        if (!shouldFocus) return;
        const editor = editorRef.current;
        if (editor === null) return;
        editor.focus({ preventScroll: true });
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        const selection = window.getSelection();
        if (selection !== null) {
          selection.removeAllRanges();
          selection.addRange(range);
        }
        savedRangeRef.current = range.cloneRange();
        onFocusHandled();
      }, [shouldFocus]);

      React.useEffect(() => {
        if (!menu) return undefined;
        if (menu === "color") {
          const target =
            paletteRef.current?.querySelector('button[aria-pressed="true"]') ??
            paletteRef.current?.querySelector("input, button");
          target?.focus?.({ preventScroll: true });
        } else if (menu === "delete") {
          cancelRef.current?.focus?.({ preventScroll: true });
        }
        const handleOutsidePointer = (event) => {
          const target = event.target;
          if (
            paletteRef.current?.contains(target) ||
            deleteRef.current?.contains(target) ||
            paletteTriggerRef.current?.contains(target) ||
            deleteTriggerRef.current?.contains(target)
          ) {
            return;
          }
          closeMenuRef.current();
        };
        const handleEscape = (event) => {
          if (event.key === "Tab" && menu === "delete") {
            const first = cancelRef.current;
            const second = deleteRef.current?.querySelector(".dsn-button-danger");
            if (first !== null && first !== undefined && second !== null && second !== undefined) {
              if (event.shiftKey && (document.activeElement === first || !deleteRef.current?.contains(document.activeElement))) {
                event.preventDefault();
                second.focus({ preventScroll: true });
              } else if (!event.shiftKey && document.activeElement === second) {
                event.preventDefault();
                first.focus({ preventScroll: true });
              }
            }
            return;
          }
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          const trigger = menu === "color" ? paletteTriggerRef.current : deleteTriggerRef.current;
          closeMenuRef.current();
          trigger?.focus?.({ preventScroll: true });
        };
        const handleFocusIn = (event) => {
          if (menu !== "color") return;
          const target = event.target;
          if (paletteRef.current?.contains(target) || paletteTriggerRef.current?.contains(target)) return;
          closeMenuRef.current();
        };
        document.addEventListener("pointerdown", handleOutsidePointer, true);
        document.addEventListener("keydown", handleEscape, true);
        document.addEventListener("focusin", handleFocusIn, true);
        return () => {
          document.removeEventListener("pointerdown", handleOutsidePointer, true);
          document.removeEventListener("keydown", handleEscape, true);
          document.removeEventListener("focusin", handleFocusIn, true);
        };
      }, [menu]);

      function captureSelection() {
        const editor = editorRef.current;
        const selection = window.getSelection();
        if (editor === null || selection === null || selection.rangeCount === 0) return;
        const range = selection.getRangeAt(0);
        if (editor.contains(range.commonAncestorContainer)) {
          savedRangeRef.current = range.cloneRange();
        }
      }

      function refreshFormatState() {
        const editor = editorRef.current;
        if (editor === null) return;
        const selection = window.getSelection();
        const inside =
          document.activeElement === editor ||
          (selection !== null &&
            selection.rangeCount > 0 &&
            editor.contains(selection.anchorNode) &&
            editor.contains(selection.focusNode));
        if (!inside) return;
        const next = {};
        for (const command of STATE_COMMANDS) {
          try {
            next[command] = Boolean(document.queryCommandState(command));
          } catch {
            next[command] = false;
          }
        }
        setFormatState((previous) => (sameFormatState(previous, next) ? previous : next));
      }

      function handleContentChanged() {
        const editor = editorRef.current;
        if (editor === null) return;
        if (editor.textContent.replace(/\u200B/g, "") === "" && editor.querySelector("li") === null) {
          if (editor.innerHTML !== "") editor.innerHTML = "";
        }
        const html = editor.innerHTML;
        if (html === lastDomHtmlRef.current) return;
        lastDomHtmlRef.current = html;
        lastPropHtmlRef.current = html;
        onEditRef.current(html);
      }

      function applyCommand(command) {
        const editor = editorRef.current;
        if (editor === null) return;
        editor.focus({ preventScroll: true });
        const saved = savedRangeRef.current;
        if (
          saved !== null &&
          editor.contains(saved.startContainer) &&
          editor.contains(saved.endContainer)
        ) {
          const selection = window.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(saved);
        }
        try {
          document.execCommand(command, false, null);
        } catch {
          // Unsupported commands leave the document untouched.
        }
        captureSelection();
        handleContentChanged();
        refreshFormatState();
      }

      function handlePaste(event) {
        event.preventDefault();
        const text = event.clipboardData?.getData("text/plain");
        if (!text) return;
        editorRef.current?.focus({ preventScroll: true });
        try {
          document.execCommand("insertText", false, text);
        } catch {
          // The paste is dropped rather than allowing foreign markup in.
        }
        captureSelection();
        handleContentChanged();
        refreshFormatState();
      }

      React.useEffect(() => {
        const editor = editorRef.current;
        if (editor === null) return undefined;
        const handleSelectionChange = () => {
          const selection = window.getSelection();
          if (
            document.activeElement === editor ||
            (selection !== null &&
              selection.rangeCount > 0 &&
              editor.contains(selection.anchorNode) &&
              editor.contains(selection.focusNode))
          ) {
            captureSelection();
            refreshFormatState();
          }
        };
        document.addEventListener("selectionchange", handleSelectionChange);
        return () => document.removeEventListener("selectionchange", handleSelectionChange);
      }, []);

      function handleHeaderPointerDown(event) {
        if (event.button !== 0) return;
        const target = event.target;
        if (target && typeof target.closest === "function" && target.closest("button, input")) return;
        event.preventDefault();
        controller.raiseNote(note.id);
        dragRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          originX: left,
          originY: top,
          changed: false,
        };
        try {
          event.currentTarget.setPointerCapture?.(event.pointerId);
        } catch {
          // Pointer capture is an optimization; window-independent moves still arrive in-window.
        }
        setDragging(true);
      }

      function handleHeaderPointerMove(event) {
        const drag = dragRef.current;
        if (drag === null || drag.pointerId !== event.pointerId) return;
        const nextX = clamp(drag.originX + (event.clientX - drag.startX), CARD_MARGIN, maxX);
        const nextY = clamp(drag.originY + (event.clientY - drag.startY), CARD_MARGIN, maxY);
        const moved = controller.updateNote(
          note.id,
          { x: Math.round(nextX), y: Math.round(nextY) },
          { persist: false, raise: false },
        );
        if (moved) drag.changed = true;
      }

      function finishDrag(event) {
        const drag = dragRef.current;
        if (drag === null) return;
        if (event && drag.pointerId !== event.pointerId) return;
        dragRef.current = null;
        setDragging(false);
        if (drag.changed) controller.commitNote(note.id);
      }

      function handleHeaderKeyDown(event) {
        const delta =
          event.key === "ArrowLeft" ? [-1, 0] :
          event.key === "ArrowRight" ? [1, 0] :
          event.key === "ArrowUp" ? [0, -1] :
          event.key === "ArrowDown" ? [0, 1] :
          null;
        if (delta === null || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        const step = event.shiftKey ? 48 : 12;
        controller.raiseNote(note.id);
        controller.updateNote(
          note.id,
          { x: left + delta[0] * step, y: top + delta[1] * step },
          { persist: true, raise: false },
        );
      }

      function handleResizePointerDown(event) {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget?.focus?.({ preventScroll: true });
        controller.raiseNote(note.id);
        resizeRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          originWidth: Math.min(size.width, resizeBounds.maxWidth),
          originHeight: Math.min(size.height, resizeBounds.maxHeight),
          originX: Math.round(left),
          originY: Math.round(top),
          changed: false,
        };
        try {
          event.currentTarget.setPointerCapture?.(event.pointerId);
        } catch {
          // Pointer capture is an optimization; moves still arrive inside the window.
        }
        setResizing(true);
      }

      function handleResizePointerMove(event) {
        const resize = resizeRef.current;
        if (resize === null || resize.pointerId !== event.pointerId) return;
        const width = clamp(
          resize.originWidth + (event.clientX - resize.startX),
          resizeBounds.minWidth,
          resizeBounds.maxWidth,
        );
        const height = clamp(
          resize.originHeight + (event.clientY - resize.startY),
          resizeBounds.minHeight,
          resizeBounds.maxHeight,
        );
        const patch = { width: Math.round(width), height: Math.round(height) };
        if (!panelCard) {
          // Keep the visible top-left corner fixed while the handle moves; this
          // also rewrites a stale off-screen coordinate into the viewport.
          patch.x = resize.originX;
          patch.y = resize.originY;
        }
        const resized = controller.updateNote(
          note.id,
          patch,
          { persist: false, raise: false },
        );
        if (resized) resize.changed = true;
      }

      function announceSize() {
        const current = controller.getSnapshot().notes.find((item) => item.id === note.id);
        if (current === undefined) return;
        setLiveSize(`${translate("sizeAnnounce")}: ${current.width} × ${current.height} px`);
      }

      function finishResize(event) {
        const resize = resizeRef.current;
        if (resize === null) return;
        if (event && resize.pointerId !== event.pointerId) return;
        resizeRef.current = null;
        setResizing(false);
        if (resize.changed) {
          controller.commitNote(note.id);
          announceSize();
        }
      }

      function handleResizeKeyDown(event) {
        const delta =
          event.key === "ArrowLeft" ? [-1, 0] :
          event.key === "ArrowRight" ? [1, 0] :
          event.key === "ArrowUp" ? [0, -1] :
          event.key === "ArrowDown" ? [0, 1] :
          null;
        if (delta === null || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        const step = event.shiftKey ? 48 : 12;
        const width = clamp(
          size.width + delta[0] * step,
          resizeBounds.minWidth,
          resizeBounds.maxWidth,
        );
        const height = clamp(
          size.height + delta[1] * step,
          resizeBounds.minHeight,
          resizeBounds.maxHeight,
        );
        const patch = { width, height };
        if (!panelCard) {
          patch.x = Math.round(left);
          patch.y = Math.round(top);
        }
        const resized = controller.updateNote(
          note.id,
          patch,
          { persist: true, raise: false },
        );
        if (resized) announceSize();
      }

      const cardStyle = {
        "--sn-bg": theme.bg,
        "--sn-header": theme.header,
        "--sn-footer": theme.footer,
        "--sn-ink": theme.ink,
        "--sn-ink-faint": theme.inkFaint,
        "--sn-hover": theme.hover,
        "--sn-active": theme.active,
        "--sn-border": theme.border,
        "--sn-divider": theme.divider,
        width: `${size.width}px`,
        height: `${size.height}px`,
      };
      if (!panelCard) {
        cardStyle.left = `${Math.round(left)}px`;
        cardStyle.top = `${Math.round(top)}px`;
        cardStyle.zIndex = note.z;
      }

      const currentHex = normalizeHexColor(note.color) ?? DEFAULT_COLOR;
      const hexErrorId = `dsn-hex-error-${note.id}`;

      const toolbarButtons = FORMAT_BUTTONS.map((button) => {
        const pressed = button.toggle ? Boolean(formatState[button.command]) : undefined;
        const buttonProps = {
          key: button.id,
          type: "button",
          className: "dsn-tool",
          "data-dsn-tool": button.id,
          "aria-label": translate(button.labelKey),
          title: translate(button.labelKey),
          onMouseDown: (event) => event.preventDefault(),
          onClick: () => applyCommand(button.command),
        };
        if (pressed !== undefined) buttonProps["aria-pressed"] = pressed;
        return h("button", buttonProps, h(FormatGlyph, { glyph: button.glyph }));
      });

      const palette = menu === "color"
        ? h(
            "div",
            {
              className: "dsn-popover dsn-palette",
              ref: paletteRef,
              role: "dialog",
              "aria-label": translate("paletteTitle"),
              "data-dsn-popover": "color",
            },
            h(
              "div",
              { className: "dsn-swatches" },
              PRESETS.map((preset) =>
                h("button", {
                  key: preset.id,
                  type: "button",
                  className: "dsn-swatch",
                  style: { background: preset.bg },
                  "aria-label": translate(preset.nameKey),
                  title: translate(preset.nameKey),
                  "aria-pressed": currentHex === preset.bg,
                  "data-dsn-swatch": preset.id,
                  onClick: () => {
                    onApplyColor(preset.bg);
                    onCloseMenu();
                    paletteTriggerRef.current?.focus?.({ preventScroll: true });
                  },
                }),
              ),
            ),
            h(
              "div",
              { className: "dsn-custom" },
              h(
                "div",
                { className: "dsn-custom-row" },
                h(
                  "label",
                  { className: "dsn-custom-picker", title: translate("customColor") },
                  h("input", {
                    type: "color",
                    className: "dsn-color-input",
                    value: currentHex,
                    "aria-label": translate("customColor"),
                    onChange: (event) => {
                      const hex = normalizeHexColor(event.target.value);
                      if (hex === null) return;
                      setDraftColor(hex);
                      setInvalidHex(false);
                      onApplyColor(hex);
                    },
                  }),
                  h("span", { className: "dsn-custom-label" }, translate("customColor")),
                ),
                h(
                  "form",
                  {
                    className: "dsn-hex-form",
                    onSubmit: (event) => {
                      event.preventDefault();
                      const hex = normalizeHexColor(draftColor);
                      if (hex === null) {
                        setInvalidHex(true);
                        return;
                      }
                      setInvalidHex(false);
                      setDraftColor(hex);
                      onApplyColor(hex);
                    },
                  },
                  h("input", {
                    type: "text",
                    className: "dsn-hex-input",
                    value: draftColor,
                    maxLength: 7,
                    placeholder: "#RRGGBB",
                    spellCheck: false,
                    autoComplete: "off",
                    "aria-label": translate("hexLabel"),
                    "aria-invalid": invalidHex || undefined,
                    "aria-describedby": invalidHex ? hexErrorId : undefined,
                    onChange: (event) => {
                      setDraftColor(event.target.value);
                      setInvalidHex(false);
                    },
                  }),
                  h("button", { type: "submit", className: "dsn-apply-btn" }, translate("applyColor")),
                ),
              ),
              invalidHex
                ? h("p", { id: hexErrorId, className: "dsn-hint", role: "alert" }, translate("invalidHex"))
                : null,
            ),
          )
        : null;

      const deletePopover = menu === "delete"
        ? h(
            "div",
            {
              className: "dsn-popover dsn-delete-pop",
              ref: deleteRef,
              role: "alertdialog",
              "aria-label": translate("confirmDelete"),
              "data-dsn-popover": "delete",
            },
            h("p", { className: "dsn-delete-text" }, translate("confirmDelete")),
            h(
              "div",
              { className: "dsn-delete-actions" },
              h(
                "button",
                {
                  type: "button",
                  ref: cancelRef,
                  className: "dsn-button",
                  onClick: () => {
                    onCloseMenu();
                    deleteTriggerRef.current?.focus?.({ preventScroll: true });
                  },
                },
                translate("cancel"),
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "dsn-button dsn-button-danger",
                  onClick: onConfirmDelete,
                },
                translate("delete"),
              ),
            ),
          )
        : null;

      const dragProps = panelCard
        ? {}
        : {
            role: "group",
            tabIndex: 0,
            "aria-label": `${translate("dragHint")} (${notePreview ?? translate("blankNote")})`,
            title: translate("dragHint"),
            onPointerDown: handleHeaderPointerDown,
            onPointerMove: handleHeaderPointerMove,
            onPointerUp: finishDrag,
            onPointerCancel: finishDrag,
            onKeyDown: handleHeaderKeyDown,
          };
      const cardClassName = [
        "dsn-card",
        panelCard ? "dsn-card--panel" : "",
        dragging ? "is-dragging" : "",
        resizing ? "is-resizing" : "",
      ].filter(Boolean).join(" ");

      return h(
        "div",
        {
          className: cardClassName,
          style: cardStyle,
          "data-dsn-note-id": note.id,
          role: "group",
          "aria-label": noteLabel,
          onPointerDownCapture: () => {
            controller.raiseNote(note.id);
          },
          onFocusCapture: () => {
            controller.raiseNote(note.id);
          },
        },
        h(
          "div",
          {
            className: "dsn-header",
            ...dragProps,
          },
          h(
            "button",
            {
              type: "button",
              className: "dsn-icon-btn dsn-add-btn",
              "aria-label": translate("newNote"),
              title: canCreate ? translate("newNote") : translate("maxNotesReached"),
              disabled: !canCreate,
              onClick: onCreate,
            },
            h(PlusIcon),
          ),
          h(
            "div",
            { className: "dsn-header-right" },
            h(
              "button",
              {
                type: "button",
                ref: paletteTriggerRef,
                className: "dsn-icon-btn dsn-color-btn",
                "aria-label": translate("paletteTitle"),
                title: translate("paletteTitle"),
                "aria-haspopup": "dialog",
                "aria-expanded": menu === "color",
                onClick: onToggleColor,
              },
              h("span", { className: "dsn-color-dot", "aria-hidden": true }),
            ),
            h(
              "button",
              {
                type: "button",
                ref: deleteTriggerRef,
                className: "dsn-icon-btn dsn-close-btn",
                "aria-label": translate("deleteNote"),
                title: translate("deleteNote"),
                "aria-haspopup": "dialog",
                "aria-expanded": menu === "delete",
                onClick: onRequestDelete,
              },
              h(CloseIcon),
            ),
          ),
        ),
        h("div", {
          className: "dsn-editor",
          ref: editorRef,
          contentEditable: true,
          suppressContentEditableWarning: true,
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": translate("noteAria"),
          "data-placeholder": translate("placeholder"),
          spellCheck: true,
          dangerouslySetInnerHTML: { __html: initialHtmlRef.current },
          onInput: () => {
            captureSelection();
            handleContentChanged();
            refreshFormatState();
          },
          onKeyUp: () => {
            captureSelection();
            refreshFormatState();
          },
          onMouseUp: () => {
            captureSelection();
            refreshFormatState();
          },
          onFocus: () => {
            try {
              document.execCommand("styleWithCSS", false, false);
            } catch {
              // Formatting commands fall back to their default serialization.
            }
            captureSelection();
            refreshFormatState();
          },
          onBlur: captureSelection,
          onPaste: handlePaste,
          onDrop: (event) => event.preventDefault(),
        }),
        h(
          "div",
          {
            className: "dsn-toolbar",
            role: "toolbar",
            "aria-label": translate("formatting"),
          },
          toolbarButtons,
        ),
        h(
          "button",
          {
            type: "button",
            className: "dsn-resize-handle",
            "data-dsn-resize-handle": "",
            "aria-label": `${translate("resizeHint")} (${size.width} × ${size.height} px)`,
            title: translate("resizeHint"),
            onPointerDown: handleResizePointerDown,
            onPointerMove: handleResizePointerMove,
            onPointerUp: finishResize,
            onPointerCancel: finishResize,
            onLostPointerCapture: finishResize,
            onKeyDown: handleResizeKeyDown,
          },
          h(ResizeIcon),
        ),
        palette,
        deletePopover,
        h(
          "span",
          {
            id: liveRegionId,
            className: "dsn-sr-only",
            role: "status",
            "aria-live": "polite",
            "aria-atomic": "true",
          },
          liveSize,
        ),
      );
    }

    //#endregion

    //#region shared board, dock, layer, and panel

    function scheduleFocus(ref) {
      const schedule =
        typeof window.requestAnimationFrame === "function"
          ? window.requestAnimationFrame.bind(window)
          : (callback) => setTimeout(callback, 0);
      schedule(() => {
        ref.current?.focus?.({ preventScroll: true });
      });
    }

    /** Fallback for renderers that do not provide the layout selection hook. */
    function useNoPanelInfo(selector) {
      return selector({ activePanelId: null });
    }

    function noticeForSnapshot(snapshot, translate) {
      if (snapshot.status === "error") {
        return { kind: "error", text: translate("loadError"), actionKey: "retryLoad", action: translate("retry") };
      }
      if (snapshot.status !== "ready") return null;
      if (snapshot.overLimit > 0) {
        return { kind: "limit", text: translate("overLimit"), actionKey: null, action: null };
      }
      if (snapshot.sync === "error") {
        return { kind: "error", text: translate("saveError"), actionKey: "retrySave", action: translate("retrySave") };
      }
      if (snapshot.notice === "conflict-copy" || snapshot.notice === "conflict-refreshed") {
        return {
          kind: "info",
          text: translate(snapshot.notice === "conflict-copy" ? "conflictCopy" : "conflictRefreshed"),
          actionKey: "dismiss",
          action: translate("dismissNotice"),
        };
      }
      return null;
    }

    function SnapshotNotice(props) {
      const { snapshot, translate, onRetryLoad, onRetrySave, onDismissNotice, className } = props;
      const notice = noticeForSnapshot(snapshot, translate);
      if (notice === null) return null;
      const handlers = { retryLoad: onRetryLoad, retrySave: onRetrySave, dismiss: onDismissNotice };
      const onAction = notice.actionKey === null ? null : handlers[notice.actionKey];
      return h(
        "div",
        {
          className: className ? `dsn-notice ${className}` : "dsn-notice",
          role: "status",
          "data-dsn-notice": notice.kind,
        },
        h(AlertIcon),
        h("span", { className: "dsn-notice-text" }, notice.text),
        notice.action !== null
          ? h(
              "button",
              { type: "button", className: "dsn-notice-action", onClick: onAction },
              notice.action,
            )
          : null,
      );
    }

    /**
     * Interaction state shared by the floating layer and the main panel. Both
     * surfaces subscribe to the same controller, so edits, deletes, colors and
     * resizes appear in the other surface immediately.
     */
    function useStickyNotesBoard(controller, onFocusFallback) {
      const snapshot = React.useSyncExternalStore(
        controller.subscribe,
        controller.getSnapshot,
        controller.getSnapshot,
      );
      const viewport = useViewportSize();
      const [menu, setMenu] = React.useState(null);
      const [focusNoteId, setFocusNoteId] = React.useState(null);
      const lastColorRef = React.useRef(null);
      const fallbackRef = React.useRef(onFocusFallback);
      fallbackRef.current = onFocusFallback;

      const ready = snapshot.status === "ready";
      const count = snapshot.notes.length;
      const canCreate = ready && count < MAX_NOTES;

      React.useEffect(() => {
        if (menu !== null && !snapshot.notes.some((note) => note.id === menu.noteId)) {
          setMenu(null);
        }
      }, [menu, snapshot.notes]);

      function closeMenu() {
        setMenu(null);
      }

      function handleCreate() {
        if (!canCreate) return null;
        const color =
          lastColorRef.current ??
          (count > 0 ? snapshot.notes[count - 1].color : DEFAULT_COLOR);
        const created = controller.createNote({ viewport, color });
        if (created === null) return null;
        lastColorRef.current = color;
        setFocusNoteId(created);
        setMenu(null);
        return created;
      }

      function handleApplyColor(noteId, color) {
        lastColorRef.current = color;
        controller.updateNote(noteId, { color });
      }

      function focusFallback() {
        const callback = fallbackRef.current;
        if (typeof callback === "function") callback();
      }

      function handleRequestDelete(note) {
        if (isNoteBlank(note.html)) {
          controller.deleteNote(note.id);
          setMenu(null);
          focusFallback();
          return;
        }
        setMenu({ noteId: note.id, type: "delete" });
      }

      function handleConfirmDelete(noteId) {
        controller.deleteNote(noteId);
        setMenu(null);
        setFocusNoteId((current) => (current === noteId ? null : current));
        focusFallback();
      }

      function cardProps(note) {
        return {
          note,
          viewport,
          controller,
          menu: menu?.noteId === note.id ? menu.type : null,
          canCreate,
          shouldFocus: focusNoteId === note.id,
          onEdit: (html) => controller.updateNote(note.id, { html }),
          onCreate: handleCreate,
          onToggleColor: () => {
            controller.raiseNote(note.id);
            setMenu((previous) =>
              previous?.noteId === note.id && previous.type === "color"
                ? null
                : { noteId: note.id, type: "color" },
            );
          },
          onCloseMenu: closeMenu,
          onRequestDelete: () => handleRequestDelete(note),
          onConfirmDelete: () => handleConfirmDelete(note.id),
          onApplyColor: (color) => handleApplyColor(note.id, color),
          onFocusHandled: () => {
            setFocusNoteId((current) => (current === note.id ? null : current));
          },
        };
      }

      return { snapshot, viewport, ready, count, canCreate, handleCreate, closeMenu, cardProps };
    }

    function StickyNotesDock(props) {
      const {
        translate, snapshot, hidden, count,
        onMain, onCreate, onRetryLoad, onRetrySave, onDismissNotice, addButtonRef,
      } = props;
      const loading = snapshot.status === "loading" || snapshot.status === "idle";
      const loadFailed = snapshot.status === "error";
      const atLimit = count >= MAX_NOTES;

      let mainLabel;
      let mainTitle;
      if (loading) {
        mainLabel = translate("launcherLoading");
        mainTitle = translate("launcherLoading");
      } else if (loadFailed) {
        mainLabel = translate("retry");
        mainTitle = translate("loadError");
      } else if (count === 0) {
        mainLabel = translate("newNote");
        mainTitle = translate("newNote");
      } else {
        mainLabel = `${translate(hidden ? "launcherShow" : "launcherHide")} (${count})`;
        mainTitle = translate(hidden ? "launcherShow" : "launcherHide");
      }

      return h(
        "div",
        { className: "dsn-dock", "data-dsh-sticky-notes-dock": "" },
        h(SnapshotNotice, {
          snapshot,
          translate,
          onRetryLoad,
          onRetrySave,
          onDismissNotice,
        }),
        h(
          "div",
          { className: "dsn-dock-pill" },
          h(
            "button",
            {
              type: "button",
              className: "dsn-dock-main",
              disabled: loading,
              "aria-busy": loading || undefined,
              "aria-label": mainLabel,
              title: mainTitle,
              onClick: onMain,
            },
            loading
              ? h("span", { className: "dsn-spinner", "aria-hidden": true })
              : h(NoteIcon),
            h("span", { className: "dsn-dock-label" }, translate("launcherLabel")),
            count > 0
              ? h("span", { className: "dsn-dock-count", "aria-hidden": true }, String(count))
              : null,
          ),
          h("span", { className: "dsn-dock-sep", "aria-hidden": true }),
          h(
            "button",
            {
              type: "button",
              ref: addButtonRef,
              className: "dsn-dock-add",
              "aria-label": translate("newNote"),
              title: atLimit ? translate("maxNotesReached") : translate("newNote"),
              disabled: loading || loadFailed || atLimit,
              onClick: onCreate,
            },
            h(PlusIcon),
          ),
        ),
      );
    }

    function StickyNotesLayer(props) {
      const { t, controller, usePanelInfo } = props;
      const translate = translatorFor(t);
      const [hidden, setHidden] = React.useState(false);
      const dockAddRef = React.useRef(null);
      const board = useStickyNotesBoard(controller, () => scheduleFocus(dockAddRef));
      const { snapshot, ready, count } = board;
      const readPanelInfo = typeof usePanelInfo === "function" ? usePanelInfo : useNoPanelInfo;
      const activePanelId = readPanelInfo((info) => (info ? info.activePanelId : null));

      function handleCreate() {
        const created = board.handleCreate();
        if (created !== null) setHidden(false);
      }

      function handleDockMain() {
        if (snapshot.status === "error") {
          void controller.retryLoad();
          return;
        }
        if (!ready) return;
        if (count === 0) {
          handleCreate();
          return;
        }
        setHidden((previous) => !previous);
        board.closeMenu();
      }

      // The notes main panel is itself a full editable view of the same notes.
      // Showing the floating cards and launcher over it would duplicate every
      // card (and every editor); hide the whole overlay while that panel is active.
      if (activePanelId === PANEL_ID) return null;

      const visibleNotes = hidden ? [] : snapshot.notes;

      return h(
        React.Fragment,
        null,
        h(
          "style",
          { key: "style", "data-dsh-sticky-notes-style": "" },
          STYLES,
        ),
        h(
          "div",
          { className: "dsn-layer", "data-dsh-sticky-notes-layer": "" },
          visibleNotes.map((note) =>
            h(StickyNoteCard, {
              ...board.cardProps(note),
              key: note.id,
              variant: "overlay",
              translate,
            }),
          ),
          h(StickyNotesDock, {
            translate,
            snapshot,
            hidden,
            count,
            onMain: handleDockMain,
            onCreate: handleCreate,
            onRetryLoad: () => {
              void controller.retryLoad();
            },
            onRetrySave: () => {
              void controller.flushNow();
            },
            onDismissNotice: () => {
              controller.dismissNotice();
            },
            addButtonRef: dockAddRef,
          }),
        ),
      );
    }

    function StickyNotesPanel(props) {
      const { t, controller } = props;
      const translate = translatorFor(t);
      const addButtonRef = React.useRef(null);
      const gridRef = React.useRef(null);
      const [gridWidth, setGridWidth] = React.useState(null);
      const board = useStickyNotesBoard(controller, () => scheduleFocus(addButtonRef));
      const { snapshot, ready, count, canCreate } = board;
      const loading = snapshot.status === "loading" || snapshot.status === "idle";
      const atLimit = count >= MAX_NOTES;
      const hasGrid = ready && count > 0;
      const addTitle =
        snapshot.status === "error"
          ? translate("loadError")
          : !ready
            ? translate("launcherLoading")
            : atLimit
              ? translate("maxNotesReached")
              : translate("newNote");

      React.useEffect(() => {
        const node = gridRef.current;
        if (node === null) return undefined;
        const measure = () => {
          const width =
            typeof node.getBoundingClientRect === "function"
              ? node.getBoundingClientRect().width
              : node.clientWidth;
          if (!finite(width) || width <= 0) return;
          const rounded = Math.round(width);
          setGridWidth((current) => (current === rounded ? current : rounded));
        };
        measure();
        const Observer = typeof window !== "undefined" ? window.ResizeObserver : undefined;
        if (typeof Observer === "function") {
          const observer = new Observer(measure);
          observer.observe(node);
          return () => observer.disconnect();
        }
        if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
          window.addEventListener("resize", measure);
          return () => window.removeEventListener("resize", measure);
        }
        return undefined;
      }, [hasGrid]);

      let body = null;
      if (loading) {
        body = h(
          "div",
          { className: "dsn-panel-state", role: "status" },
          h("span", { className: "dsn-spinner", "aria-hidden": true }),
          h("span", null, translate("loading")),
        );
      } else if (ready && count === 0) {
        body = h(
          "div",
          { className: "dsn-panel-empty" },
          h("span", { className: "dsn-panel-empty-icon", "aria-hidden": true }, h(NoteIcon, { size: 28 })),
          h("p", { className: "dsn-panel-empty-title" }, translate("panelEmptyTitle")),
          h("p", { className: "dsn-panel-empty-hint" }, translate("panelEmptyHint")),
        );
      } else if (ready) {
        body = h(
          "div",
          { className: "dsn-panel-grid", ref: gridRef },
          snapshot.notes.map((note) =>
            h(StickyNoteCard, {
              ...board.cardProps(note),
              key: note.id,
              variant: "panel",
              translate,
              maxWidth: gridWidth ?? undefined,
            }),
          ),
        );
      }

      return h(
        "div",
        {
          className: "dsn-panel",
          "data-dsh-sticky-notes-panel": "",
        },
        h(
          "style",
          { key: "style", "data-dsh-sticky-notes-style-panel": "" },
          STYLES,
        ),
        h(
          "div",
          { className: "dsn-panel-inner" },
          h(
            "div",
            { className: "dsn-panel-head" },
            h(
              "div",
              { className: "dsn-panel-heading" },
              h("h1", { className: "dsn-panel-title" }, translate("launcherLabel")),
              h("p", { className: "dsn-panel-intro" }, translate("panelIntro")),
            ),
            h(
              "div",
              { className: "dsn-panel-actions" },
              ready
                ? h(
                    "span",
                    {
                      className: "dsn-panel-count",
                      "aria-label": `${translate("countLabel")}: ${count} / ${MAX_NOTES}`,
                    },
                    `${count} / ${MAX_NOTES}`,
                  )
                : null,
              h(
                "button",
                {
                  type: "button",
                  ref: addButtonRef,
                  className: "dsn-panel-add",
                  disabled: !canCreate,
                  title: addTitle,
                  "aria-describedby": ready && atLimit ? "dsn-panel-limit" : undefined,
                  onClick: () => board.handleCreate(),
                },
                h(PlusIcon),
                h("span", null, translate("newNote")),
              ),
            ),
          ),
          ready && atLimit
            ? h(
                "p",
                { id: "dsn-panel-limit", className: "dsn-panel-limit" },
                translate("atLimitHint"),
              )
            : null,
          h(SnapshotNotice, {
            snapshot,
            translate,
            onRetryLoad: () => {
              void controller.retryLoad();
            },
            onRetrySave: () => {
              void controller.flushNow();
            },
            onDismissNotice: () => {
              controller.dismissNotice();
            },
            className: "dsn-panel-notice",
          }),
          body,
        ),
      );
    }

    /** Sidebar entry glyph; the sidebar owns the button and resolves the label. */
    function StickyNotesPanelIcon(props) {
      const size = finite(props?.size) ? props.size : 18;
      return h(NoteIcon, { size });
    }

    //#endregion

    //#region styles

    const STYLES = `
.dsn-layer{position:fixed;inset:0;z-index:20;pointer-events:none!important;box-sizing:border-box;font-family:"Segoe UI Variable Text","Segoe UI","Microsoft YaHei UI","Microsoft YaHei",system-ui,-apple-system,sans-serif}
.dsn-layer *,.dsn-layer *::before,.dsn-layer *::after{box-sizing:border-box}
.dsn-card{position:absolute;display:flex;flex-direction:column;pointer-events:auto;border:1px solid var(--sn-border);border-radius:10px;background:var(--sn-bg);color:var(--sn-ink);box-shadow:0 12px 28px rgba(0,0,0,.16),0 2px 6px rgba(0,0,0,.1);transition:box-shadow .16s ease}
.dsn-card.is-dragging,.dsn-card.is-resizing{box-shadow:0 20px 42px rgba(0,0,0,.24),0 4px 10px rgba(0,0,0,.14)}
.dsn-header{flex:none;display:flex;align-items:center;justify-content:space-between;height:38px;padding:0 4px 0 5px;border-bottom:1px solid var(--sn-divider);border-radius:9px 9px 0 0;background:var(--sn-header);touch-action:none;user-select:none;-webkit-user-select:none;cursor:grab}
.dsn-card.is-dragging .dsn-header{cursor:grabbing}
.dsn-header:focus-visible{outline:2px solid var(--sn-ink);outline-offset:-3px}
.dsn-header-right{display:flex;align-items:center;gap:1px}
.dsn-icon-btn{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;margin:0;padding:0;border:0;border-radius:6px;background:transparent;color:var(--sn-ink);cursor:pointer;touch-action:manipulation;transition:background-color .12s ease}
.dsn-icon-btn:hover:not(:disabled){background:var(--sn-hover)}
.dsn-icon-btn:active:not(:disabled){background:var(--sn-active)}
.dsn-icon-btn:disabled{cursor:not-allowed;opacity:.34}
.dsn-icon-btn:focus-visible{outline:2px solid var(--sn-ink);outline-offset:-2px}
.dsn-color-dot{display:block;width:17px;height:17px;border:1.5px solid currentColor;border-radius:50%;background:var(--sn-bg);box-shadow:inset 0 0 0 2px var(--sn-bg)}
.dsn-editor{flex:1 1 auto;min-height:0;overflow-x:hidden;overflow-y:auto;margin:0;padding:12px 16px 10px;border:0;border-radius:0;background:var(--sn-bg);color:var(--sn-ink);font:inherit;font-size:15.5px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;outline:none;caret-color:var(--sn-ink);cursor:text;scrollbar-width:thin;scrollbar-color:var(--sn-active) transparent}
.dsn-editor:empty::before{content:attr(data-placeholder);color:var(--sn-ink-faint);pointer-events:none}
.dsn-editor div,.dsn-editor p{min-height:1.55em}
.dsn-editor ul,.dsn-editor ol{margin:.22em 0;padding-left:1.45em}
.dsn-editor li{margin:.06em 0;padding-left:.12em}
.dsn-editor b,.dsn-editor strong{font-weight:700}
.dsn-editor u{text-decoration:underline;text-underline-offset:2px}
.dsn-editor s,.dsn-editor strike,.dsn-editor del{text-decoration:line-through}
.dsn-toolbar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:1px;height:38px;padding:0 28px 0 8px;border-top:1px solid var(--sn-divider);border-radius:0 0 9px 9px;background:var(--sn-footer)}
.dsn-tool{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;flex:0 1 30px;min-width:26px;height:28px;margin:0;padding:0;border:0;border-radius:6px;background:transparent;color:var(--sn-ink);font:inherit;cursor:pointer;touch-action:manipulation;transition:background-color .12s ease}
.dsn-tool:hover{background:var(--sn-hover)}
.dsn-tool[aria-pressed="true"]{background:var(--sn-active)}
.dsn-tool:focus-visible{outline:2px solid var(--sn-ink);outline-offset:-2px}
.dsn-glyph{display:inline-flex;align-items:center;justify-content:center;color:inherit;line-height:1;pointer-events:none}
.dsn-glyph--bold{font-size:16px;font-weight:800;font-family:"Segoe UI",system-ui,sans-serif}
.dsn-glyph--italic{font-size:16px;font-family:Georgia,"Times New Roman",serif;font-style:italic;font-weight:600}
.dsn-glyph--underline{font-size:15px;font-weight:600;text-decoration:underline;text-underline-offset:2px;text-decoration-thickness:1.5px}
.dsn-glyph--strike{font-size:13px;font-weight:600;letter-spacing:-.6px;text-decoration:line-through;text-decoration-thickness:1.3px}
.dsn-glyph-svg{display:block;width:18px;height:18px;overflow:visible;pointer-events:none}
.dsn-resize-handle{appearance:none;-webkit-appearance:none;position:absolute;right:3px;bottom:5px;z-index:2;display:inline-flex;align-items:center;justify-content:center;width:24px;height:28px;margin:0;padding:0;border:0;border-radius:6px;background:transparent;color:var(--sn-ink);cursor:nwse-resize;touch-action:none;opacity:.82;transition:background-color .12s ease,opacity .12s ease}
.dsn-resize-handle:hover{background:var(--sn-hover);opacity:1}
.dsn-resize-handle:active,.dsn-card.is-resizing .dsn-resize-handle{background:var(--sn-active);opacity:1}
.dsn-resize-handle:focus-visible{outline:2px solid var(--sn-ink);outline-offset:-2px;opacity:1}
.dsn-resize-icon{display:block;pointer-events:none}
.dsn-sr-only{position:absolute!important;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;pointer-events:none}
.dsn-popover{position:absolute;top:42px;right:8px;z-index:20;background:var(--dsw-alias-bg-overlay,#fff);color:var(--dsw-alias-label-primary,#16181d);border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-radius:12px;box-shadow:0 14px 36px rgba(0,0,0,.24);font-family:system-ui,-apple-system,"Segoe UI","Microsoft YaHei UI",sans-serif;font-size:13px;line-height:1.4}
.dsn-palette{width:min(252px,calc(100vw - 32px));padding:10px}
.dsn-swatches{display:flex;flex-wrap:wrap;gap:6px}
.dsn-swatch{appearance:none;-webkit-appearance:none;flex:none;width:26px;height:26px;margin:0;padding:0;border:1px solid rgba(0,0,0,.18);border-radius:50%;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(255,255,255,.28);transition:transform .12s ease}
.dsn-swatch:hover{transform:scale(1.08)}
.dsn-swatch[aria-pressed="true"]{outline:2px solid var(--dsw-alias-label-primary,#16181d);outline-offset:2px}
.dsn-swatch:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#2563eb);outline-offset:2px}
.dsn-custom{display:flex;flex-direction:column;gap:6px;margin-top:10px;padding-top:9px;border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22))}
.dsn-custom-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 4px}
.dsn-custom-picker{display:inline-flex;align-items:center;gap:5px;min-width:0;cursor:pointer}
.dsn-color-input{flex:none;inline-size:26px;block-size:26px;margin:0;padding:0;border:0;border-radius:50%;background:transparent;cursor:pointer;overflow:hidden}
.dsn-color-input::-webkit-color-swatch-wrapper{padding:0}
.dsn-color-input::-webkit-color-swatch{border:1px solid rgba(0,0,0,.18);border-radius:50%}
.dsn-color-input::-moz-color-swatch{border:1px solid rgba(0,0,0,.18);border-radius:50%}
.dsn-color-input:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#2563eb);outline-offset:2px}
.dsn-custom-label{font-size:12px;line-height:1.35;color:var(--dsw-alias-label-secondary,#606873);white-space:nowrap}
.dsn-hex-form{display:flex;align-items:center;gap:4px;margin-left:auto}
.dsn-hex-input{width:68px;height:28px;margin:0;padding:0 6px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-radius:6px;background:var(--dsw-alias-bg-layer-1,#f6f7f9);color:var(--dsw-alias-label-primary,#16181d);font:12px/1.2 ui-monospace,SFMono-Regular,Consolas,monospace;text-transform:uppercase}
.dsn-hex-input::placeholder{color:var(--dsw-alias-label-tertiary,#8a8f98);text-transform:none}
.dsn-hex-input[aria-invalid="true"]{border-color:var(--dsw-alias-state-error-primary,#c53030)}
.dsn-hex-input:focus-visible,.dsn-apply-btn:focus-visible,.dsn-button:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#2563eb);outline-offset:1px}
.dsn-apply-btn{height:28px;margin:0;padding:0 8px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary,#16181d);font:600 12px/1 system-ui,-apple-system,"Segoe UI","Microsoft YaHei UI",sans-serif;white-space:nowrap;cursor:pointer}
.dsn-apply-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
.dsn-hint{margin:0;color:var(--dsw-alias-state-error-primary,#c53030);font-size:11.5px;line-height:1.45}
.dsn-delete-pop{width:min(222px,calc(100vw - 32px));padding:12px}
.dsn-delete-text{margin:0 0 10px;font-size:13px;font-weight:600;line-height:1.45;color:var(--dsw-alias-label-primary,#16181d)}
.dsn-delete-actions{display:flex;justify-content:flex-end;gap:8px}
.dsn-button{height:30px;margin:0;padding:0 12px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary,#16181d);font:500 12.5px/1 system-ui,-apple-system,"Segoe UI","Microsoft YaHei UI",sans-serif;white-space:nowrap;cursor:pointer}
.dsn-button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
.dsn-button-danger{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#c53030) 46%,transparent);color:var(--dsw-alias-state-error-primary,#c53030);font-weight:650}
.dsn-button-danger:hover{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#c53030) 10%,transparent)}
.dsn-dock{position:absolute;right:20px;bottom:20px;z-index:1000;display:flex;flex-direction:column;align-items:flex-end;gap:8px;pointer-events:none;font-family:system-ui,-apple-system,"Segoe UI","Microsoft YaHei UI",sans-serif}
.dsn-dock-pill{display:flex;align-items:center;height:40px;pointer-events:auto;overflow:hidden;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-radius:12px;background:var(--dsw-alias-bg-overlay,#fff);color:var(--dsw-alias-label-primary,#16181d);box-shadow:0 8px 24px rgba(0,0,0,.16);backdrop-filter:blur(10px)}
.dsn-dock-main{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;gap:7px;height:38px;margin:0;padding:0 6px 0 11px;border:0;border-radius:0;background:transparent;color:var(--dsw-alias-label-primary,#16181d);font:600 13px/1 system-ui,-apple-system,"Segoe UI","Microsoft YaHei UI",sans-serif;cursor:pointer;white-space:nowrap;touch-action:manipulation;transition:background-color .12s ease}
.dsn-dock-main:hover:not(:disabled),.dsn-dock-add:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
.dsn-dock-main:active:not(:disabled),.dsn-dock-add:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active,rgba(127,127,127,.18))}
.dsn-dock-main:disabled,.dsn-dock-add:disabled{cursor:default;opacity:.48}
.dsn-dock-main:focus-visible,.dsn-dock-add:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#2563eb);outline-offset:-2px}
.dsn-dock-label{line-height:1.2}
.dsn-dock-count{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-secondary,#606873);font:600 11px/1 system-ui,-apple-system,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
.dsn-dock-sep{flex:none;width:1px;height:22px;background:var(--dsw-alias-border-l1,rgba(128,128,128,.22))}
.dsn-dock-add{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;width:36px;height:38px;margin:0;padding:0;border:0;border-radius:0;background:transparent;color:var(--dsw-alias-label-secondary,#606873);cursor:pointer;touch-action:manipulation;transition:background-color .12s ease}
.dsn-spinner{display:block;width:14px;height:14px;border:2px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));border-top-color:var(--dsw-alias-label-secondary,#606873);border-radius:50%;animation:dsn-spin .8s linear infinite}
@keyframes dsn-spin{to{transform:rotate(360deg)}}
.dsn-notice{pointer-events:auto;display:flex;align-items:center;gap:7px;max-width:min(330px,calc(100vw - 32px));padding:8px 10px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-radius:10px;background:var(--dsw-alias-bg-overlay,#fff);color:var(--dsw-alias-label-primary,#16181d);box-shadow:0 8px 24px rgba(0,0,0,.14);font-size:12px;line-height:1.45}
.dsn-notice-icon{flex:none;color:var(--dsw-alias-state-warn-primary,#9a6500)}
.dsn-notice[data-dsn-notice="error"] .dsn-notice-icon{color:var(--dsw-alias-state-error-primary,#c53030)}
.dsn-notice[data-dsn-notice="info"] .dsn-notice-icon{color:var(--dsw-alias-state-business-primary,#2563eb)}
.dsn-notice-text{min-width:0}
.dsn-notice-action{appearance:none;-webkit-appearance:none;flex:none;margin:0;padding:2px 5px;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-state-business-primary,#2563eb);font:600 12px/1.35 system-ui,-apple-system,"Segoe UI","Microsoft YaHei UI",sans-serif;cursor:pointer;white-space:nowrap}
.dsn-notice-action:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
.dsn-notice-action:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#2563eb);outline-offset:1px}

/* Sidebar-entry main panel. Host chrome uses theme tokens; note cards keep the
   user-selected note colors from the floating layer. */
.dsn-panel{box-sizing:border-box;height:100%;overflow-y:auto;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#16181d);font-family:"Segoe UI Variable Text","Segoe UI","Microsoft YaHei UI","Microsoft YaHei",system-ui,-apple-system,sans-serif;font-size:13px;line-height:1.5}
.dsn-panel *,.dsn-panel *::before,.dsn-panel *::after{box-sizing:border-box}
.dsn-panel-inner{display:flex;flex-direction:column;gap:18px;margin:0 auto;padding:28px clamp(20px,4vw,48px) 48px;max-width:1080px}
.dsn-panel-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
.dsn-panel-heading{min-width:0}
.dsn-panel-title{margin:0;font-size:20px;font-weight:500;line-height:28px}
.dsn-panel-intro{margin:4px 0 0;color:var(--dsw-alias-label-secondary,#606873);font-size:13px;line-height:20px}
.dsn-panel-actions{display:flex;align-items:center;gap:10px;flex:none}
.dsn-panel-count{color:var(--dsw-alias-label-secondary,#606873);font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}
.dsn-panel-add{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;gap:6px;height:32px;margin:0;padding:0 12px;border:1px solid var(--dsw-alias-border-l3,rgba(128,128,128,.4));border-radius:9px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#16181d);font:inherit;font-size:13px;font-weight:500;line-height:1;white-space:nowrap;cursor:pointer;transition:background-color .12s ease}
.dsn-panel-add > svg{flex:none;width:16px;height:16px}
.dsn-panel-add:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
.dsn-panel-add:disabled{cursor:default;opacity:.48}
.dsn-panel-add:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#2563eb);outline-offset:2px}
.dsn-panel-limit{margin:-8px 0 0;color:var(--dsw-alias-state-warn-label,var(--dsw-alias-state-warn-primary,#9a6500));font-size:12px;line-height:18px}
.dsn-panel-notice{pointer-events:auto;width:100%;max-width:none;border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.32));background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:none;font-size:13px}
.dsn-panel-state{display:flex;align-items:center;gap:8px;padding:28px 0;color:var(--dsw-alias-label-secondary,#606873);font-size:13px}
.dsn-panel-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:56px 24px;border:1px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-radius:12px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-secondary,#606873);text-align:center}
.dsn-panel-empty-icon{display:inline-flex;margin-bottom:4px;color:var(--dsw-alias-label-secondary,#606873)}
.dsn-panel-empty-title{margin:0;color:var(--dsw-alias-label-primary,#16181d);font-size:15px;font-weight:500;line-height:22px}
.dsn-panel-empty-hint{margin:0;font-size:13px;line-height:20px}
.dsn-panel-grid{display:flex;flex-wrap:wrap;align-items:flex-start;gap:20px}
.dsn-card.dsn-card--panel{position:relative;left:auto;top:auto;z-index:auto;flex:0 0 auto;max-width:100%}
.dsn-card--panel .dsn-header{cursor:default}
@media (max-width:480px){
  .dsn-dock{right:12px;bottom:12px}
  .dsn-editor{padding:10px 13px 8px}
  .dsn-toolbar{padding:0 28px 0 6px}
  .dsn-palette,.dsn-delete-pop{right:6px}
  .dsn-popover{max-width:calc(100vw - 24px)}
  .dsn-panel-inner{padding:20px 16px 32px}
  .dsn-panel-head{flex-wrap:wrap}
}
@media (prefers-reduced-motion:reduce){
  .dsn-card,.dsn-icon-btn,.dsn-tool,.dsn-swatch,.dsn-dock-main,.dsn-dock-add,.dsn-resize-handle,.dsn-panel-add{transition:none}
  .dsn-swatch:hover{transform:none}
  .dsn-spinner{animation:none}
}
`;

    //#endregion

    //#region plugin

    const inject = ["slots", "locale"];

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "sticky-notes: dictionaries");

      let channel = null;
      try {
        if (typeof window.BroadcastChannel === "function") {
          channel = new window.BroadcastChannel(CHANNEL_NAME);
        }
      } catch {
        channel = null;
      }

      const controller = createController({
        fetchImpl: (input, init) => window.fetch(input, init),
        channel,
        windowObject: window,
        sourceId: makeNoteId(Date.now()),
      });
      ctx.effect(() => {
        void controller.start().catch(() => {});
        return () => controller.dispose();
      }, "sticky-notes: controller");

      ctx.slots.inject("shell.overlay", () =>
        ctx.slots.register(
          {
            name: "shell.overlay",
            id: "sticky-notes.overlay",
            order: 40,
            locale: NS,
            inject: () => ({ controller }),
          },
          StickyNotesLayer,
        ),
      );

      ctx.slots.inject("main", () =>
        ctx.slots.register(
          {
            name: "main",
            key: PANEL_ID,
            locale: NS,
            inject: () => ({ controller }),
          },
          StickyNotesPanel,
        ),
      );

      ctx.slots.inject("sidebar.panellist", () =>
        ctx.slots.register(
          {
            name: "sidebar.panellist",
            id: PANEL_ID,
            order: 40,
            label: () => ctx.locale.bind(NS)("launcherLabel"),
            locale: NS,
          },
          StickyNotesPanelIcon,
        ),
      );
    }

    return {
      inject,
      apply,
      __internals: {
        NS,
        API_PATH,
        PANEL_ID,
        CHANNEL_NAME,
        MAX_NOTES,
        MAX_HTML_LENGTH,
        MIN_NOTE_WIDTH,
        MAX_NOTE_WIDTH,
        MIN_NOTE_HEIGHT,
        MAX_NOTE_HEIGHT,
        DEFAULT_COLOR,
        DEFAULT_WIDTH,
        DEFAULT_HEIGHT,
        CARD_MARGIN,
        PRESETS,
        zh,
        en,
        translatorFor,
        normalizeHexColor,
        normalizeClientNote,
        normalizeSnapshot,
        themeForColor,
        contrastRatio,
        sanitizeHtml,
        isNoteBlank,
        findNotePosition,
        displayCardSize,
        sizeBoundsForViewport,
        overlayResizeBounds,
        noteTextPreview,
        createController,
        StickyNoteCard,
        StickyNotesDock,
        StickyNotesLayer,
        StickyNotesPanel,
        StickyNotesPanelIcon,
      },
    };
  },
});
