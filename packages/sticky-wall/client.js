/**
 * Browser half of the sticky-wall bundle.
 *
 * One sidebar entry opens the sticky wall in the `main` slot. A colour-aware
 * composer sits above a strict 4 × 4 wall. Notes start at 1 × 1, may grow to
 * 2 × 2 (wide, tall, or both), keep a small persisted tilt, and save through
 * the Host's `/api/sticky-wall` route. Dragging a card rearranges it and any
 * displaced cards atomically; clicking a card loads it into the composer.
 */

window.__ModuleLoader__.load({
  id: "dsh-plugin-sticky-wall",
  factory(require) {
    const React = require("react");
    const h = React.createElement;

    //#region constants and locale

    const NS = "sticky-wall";
    const API_PATH = "/api/sticky-wall";
    const PANEL_ID = "sticky-wall";
    const CHANNEL_NAME = "dsh-plugin-sticky-wall";
    const GRID_COLUMNS = 4;
    const GRID_ROWS = 4;
    const MAX_NOTES = GRID_COLUMNS * GRID_ROWS;
    const MAX_TITLE_LENGTH = 80;
    const MAX_BODY_LENGTH = 4_000;
    const GRID_GAP = 20;
    const MIN_TILT = -6;
    const MAX_TILT = 6;
    const TILT_STEP = 0.5;
    const DEFAULT_COLOR = "#ffe6a3";
    const DEFAULT_TILTS = Object.freeze([-1.5, 1, -1, 1.5, -0.5, 0.5, 2, -2]);
    const NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
    const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
    const DRAG_THRESHOLD = 5;
    const REFRESH_INTERVAL_MS = 30_000;
    const SHADOW = "0 10px 24px rgba(44,34,18,.14), 0 2px 4px rgba(44,34,18,.08)";
    const SHADOW_LIFT = "0 18px 38px rgba(44,34,18,.2), 0 4px 10px rgba(44,34,18,.1)";

    const PRESETS = Object.freeze([
      { id: "butter", nameKey: "colorButter", bg: "#ffe6a3", ink: "#4b3714" },
      { id: "blush", nameKey: "colorBlush", bg: "#fbd3df", ink: "#532636" },
      { id: "sky", nameKey: "colorSky", bg: "#c7e5fc", ink: "#203e55" },
      { id: "mint", nameKey: "colorMint", bg: "#bce8d9", ink: "#1f4438" },
      { id: "lilac", nameKey: "colorLilac", bg: "#d9c8f2", ink: "#3a2858" },
      { id: "oat", nameKey: "colorOat", bg: "#f2ebd9", ink: "#463c29" },
    ]);

    /** Simplified Chinese is the dictionary source of truth. */
    const zh = {
      launcherLabel: "便签墙",
      newNote: "新建便签",
      titlePlaceholder: "便签标题",
      bodyPlaceholder: "写下你的下一个灵感…",
      addButton: "添加到墙上",
      saveButton: "保存修改",
      discardDraft: "丢弃草稿",
      cancel: "取消",
      delete: "删除",
      confirmDeleteText: "删除这张便签？",
      colorGroup: "便签颜色",
      colorButter: "黄油黄",
      colorBlush: "樱花粉",
      colorSky: "天空蓝",
      colorMint: "薄荷绿",
      colorLilac: "薰衣草",
      colorOat: "燕麦白",
      customColor: "自定义颜色",
      tiltLabel: "倾角",
      shortcutHint: "⌘/Ctrl + Enter",
      saving: "保存中…",
      count: "{n} / {total} 张",
      countAria: "便签数量：{n} / {total}",
      boardLabel: "便签墙，4 行 4 列，共 {n} 张便签",
      untitled: "未命名便签",
      blankNote: "空白便签",
      editNote: "编辑便签",
      editNoteAria: "编辑便签：{title}",
      resizeLabel: "调整大小",
      resizeNoteAria: "调整便签「{title}」的大小",
      resizeMenu: "便签大小",
      resizeTo: "调整到",
      resizeBlocked: "这个尺寸放不下，先调整其他便签。",
      moveHint: "拖动调整位置；按 Alt 加方向键移动。",
      dropBlocked: "放不下",
      justNow: "刚刚",
      minutesAgo: "{n} 分钟前",
      hoursAgo: "{n} 小时前",
      daysAgo: "{n} 天前",
      loading: "正在加载便签…",
      loadError: "便签加载失败",
      loadErrorNetwork: "便签加载失败：连接中断。",
      loadErrorInvalid: "便签加载失败：返回内容无法读取。",
      retry: "重试",
      refreshError: "刷新失败，当前内容未更新。",
      saveError: "保存失败，修改还在编辑框里，请重试。",
      createError: "添加失败，内容还在编辑框里，请重试。",
      deleteError: "删除失败，便签还在墙上，请重试。",
      moveBlocked: "这里放不下，便签没有移动。",
      moveError: "位置保存失败，便签回到原位，请重试。",
      resizeError: "大小保存失败，请重试。",
      conflict: "这张便签已在其他窗口修改，已刷新。再次保存会覆盖最新内容。",
      boardChanged: "墙上内容已在其他窗口变化，已刷新，请重试。",
      atLimit: "墙上没有 1×1 空位，先缩小或删除一张便签。",
      dismissNotice: "知道了",
      movedAnnouncement: "已将便签移到第 {row} 行第 {column} 列。",
      resizedAnnouncement: "便签大小已改为 {size}。",
      addedAnnouncement: "已添加到墙上。",
      savedAnnouncement: "修改已保存。",
      deletedAnnouncement: "便签已删除。",
    };

    /** English dictionary, checked complete against the Chinese key set. */
    const en = {
      launcherLabel: "Sticky wall",
      newNote: "New note",
      titlePlaceholder: "Note title",
      bodyPlaceholder: "Write down your next idea…",
      addButton: "Add to wall",
      saveButton: "Save changes",
      discardDraft: "Discard draft",
      cancel: "Cancel",
      delete: "Delete",
      confirmDeleteText: "Delete this note?",
      colorGroup: "Note color",
      colorButter: "Butter",
      colorBlush: "Blush",
      colorSky: "Sky",
      colorMint: "Mint",
      colorLilac: "Lilac",
      colorOat: "Oat",
      customColor: "Custom color",
      tiltLabel: "Tilt",
      shortcutHint: "⌘/Ctrl + Enter",
      saving: "Saving…",
      count: "{n} / {total} notes",
      countAria: "Note count: {n} / {total}",
      boardLabel: "Sticky wall, 4 rows by 4 columns, {n} notes",
      untitled: "Untitled note",
      blankNote: "Blank note",
      editNote: "Edit note",
      editNoteAria: "Edit note: {title}",
      resizeLabel: "Resize note",
      resizeNoteAria: "Resize note: {title}",
      resizeMenu: "Note size",
      resizeTo: "Resize to",
      resizeBlocked: "This size doesn't fit. Move or shrink another note first.",
      moveHint: "Drag to move. Press Alt plus an arrow key to move with the keyboard.",
      dropBlocked: "No room",
      justNow: "Just now",
      minutesAgo: "{n} min ago",
      hoursAgo: "{n} hr ago",
      daysAgo: "{n} days ago",
      loading: "Loading notes…",
      loadError: "Couldn't load notes",
      loadErrorNetwork: "Couldn't load notes: the connection failed.",
      loadErrorInvalid: "Couldn't load notes: the response couldn't be read.",
      retry: "Retry",
      refreshError: "Refresh failed. Current content wasn't updated.",
      saveError: "Save failed. Your changes are still in the editor; try again.",
      createError: "Couldn't add the note. Your text is still in the editor; try again.",
      deleteError: "Delete failed. The note is still on the wall; try again.",
      moveBlocked: "It doesn't fit there. The note wasn't moved.",
      moveError: "Saving the position failed. The note moved back; try again.",
      resizeError: "Saving the size failed. Try again.",
      conflict: "This note changed in another window and was refreshed. Saving again will overwrite it.",
      boardChanged: "The wall changed in another window and was refreshed. Try again.",
      atLimit: "No free 1 × 1 cells. Shrink or delete a note first.",
      dismissNotice: "Dismiss",
      movedAnnouncement: "Moved the note to row {row}, column {column}.",
      resizedAnnouncement: "Note size changed to {size}.",
      addedAnnouncement: "Added to the wall.",
      savedAnnouncement: "Changes saved.",
      deletedAnnouncement: "Note deleted.",
    };

    function translatorFor(t) {
      return typeof t === "function" ? t : (key) => en[key] ?? zh[key] ?? key;
    }

    function interpolate(template, values) {
      return String(template).replace(/\{(\w+)\}/g, (match, key) =>
        Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match,
      );
    }

    //#endregion

    //#region pure helpers

    function isRecord(value) {
      return typeof value === "object" && value !== null && !Array.isArray(value);
    }

    function finite(value) {
      return typeof value === "number" && Number.isFinite(value);
    }

    function nonNegativeInteger(value) {
      return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
    }

    function clamp(value, min, max) {
      return Math.min(Math.max(value, min), max);
    }

    function roundTilt(value) {
      return Math.round(clamp(value, MIN_TILT, MAX_TILT) * 10) / 10;
    }

    function defaultTiltForIndex(index) {
      const safe = Number.isInteger(index) && index >= 0 ? index : 0;
      return DEFAULT_TILTS[safe % DEFAULT_TILTS.length];
    }

    /** Normalize `#rgb`, `#rrggbb`, and the same values without `#`. */
    function normalizeHexColor(value) {
      if (typeof value !== "string") return null;
      let text = value.trim();
      if (text === "") return null;
      if (!text.startsWith("#")) text = `#${text}`;
      if (/^#[0-9a-f]{3}$/i.test(text)) {
        text = `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`;
      }
      if (!HEX_COLOR_PATTERN.test(text)) return null;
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
      return `#${[r, g, b]
        .map((part) => clamp(Math.round(part), 0, 255).toString(16).padStart(2, "0"))
        .join("")}`;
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
     * Blend ink toward the background as far as legibility allows. Binary
     * search works in quantized hex, so the final guard steps back if rounding
     * lands a shade below the target ratio.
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

    function pickDangerInk(bg) {
      const candidates = ["#9f1c14", "#7f1d1d", "#ffb4ab", "#ffd7d2", "#000000", "#ffffff"];
      return candidates.reduce((best, candidate) =>
        contrastRatio(candidate, bg) > contrastRatio(best, bg) ? candidate : best,
      );
    }

    const THEME_CACHE = new Map();

    /** Derive a complete, contrast-aware palette for any note colour. */
    function themeForColor(color) {
      const bg = normalizeHexColor(color) ?? DEFAULT_COLOR;
      const cached = THEME_CACHE.get(bg);
      if (cached !== undefined) return cached;
      const preset = PRESETS.find((entry) => entry.bg === bg);
      let ink;
      if (preset !== undefined) {
        ink = preset.ink;
      } else {
        const darkInk = "#2f2b24";
        const lightInk = "#fffaf0";
        ink = contrastRatio(bg, darkInk) >= contrastRatio(bg, lightInk) ? darkInk : lightInk;
        if (contrastRatio(ink, bg) < 4.5) {
          ink = contrastRatio(bg, "#000000") >= contrastRatio(bg, "#ffffff") ? "#000000" : "#ffffff";
        }
      }
      const theme = {
        bg,
        ink,
        inkFaint: softenInk(ink, bg, 4.55),
        hover: rgba(ink, 0.1),
        active: rgba(ink, 0.17),
        border: rgba(ink, 0.18),
        danger: pickDangerInk(bg),
      };
      THEME_CACHE.set(bg, theme);
      return theme;
    }

    function themeVars(theme) {
      return {
        "--stw-bg": theme.bg,
        "--stw-ink": theme.ink,
        "--stw-ink-faint": theme.inkFaint,
        "--stw-hover": theme.hover,
        "--stw-active": theme.active,
        "--stw-border": theme.border,
        "--stw-danger": theme.danger,
        "--stw-shadow": SHADOW,
        "--stw-shadow-lift": SHADOW_LIFT,
      };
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

    function rectFits(col, row, w, h) {
      return (
        Number.isInteger(col) &&
        Number.isInteger(row) &&
        Number.isInteger(w) &&
        Number.isInteger(h) &&
        w >= 1 &&
        w <= 2 &&
        h >= 1 &&
        h <= 2 &&
        col >= 0 &&
        row >= 0 &&
        col + w <= GRID_COLUMNS &&
        row + h <= GRID_ROWS
      );
    }

    function rectsOverlap(a, b) {
      return (
        a.col < b.col + b.w &&
        a.col + a.w > b.col &&
        a.row < b.row + b.h &&
        a.row + a.h > b.row
      );
    }

    function normalizeClientNote(raw) {
      if (!isRecord(raw) || typeof raw.id !== "string" || !NOTE_ID_PATTERN.test(raw.id)) return null;
      if (!rectFits(raw.col, raw.row, raw.w, raw.h)) return null;
      const title = typeof raw.title === "string" ? raw.title.trim().slice(0, MAX_TITLE_LENGTH) : "";
      const body =
        typeof raw.body === "string" ? raw.body.replace(/\r\n?/g, "\n").slice(0, MAX_BODY_LENGTH) : "";
      return {
        id: raw.id,
        title,
        body,
        color: normalizeHexColor(raw.color) ?? DEFAULT_COLOR,
        col: raw.col,
        row: raw.row,
        w: raw.w,
        h: raw.h,
        tilt: finite(raw.tilt) ? roundTilt(raw.tilt) : 0,
        version: nonNegativeInteger(raw.version) ? raw.version : 0,
        createdAt: nonNegativeInteger(raw.createdAt) ? raw.createdAt : 0,
        updatedAt: nonNegativeInteger(raw.updatedAt) ? raw.updatedAt : 0,
      };
    }

    function normalizeSnapshot(payload) {
      if (!isRecord(payload) || !Array.isArray(payload.notes) || !nonNegativeInteger(payload.revision)) {
        return null;
      }
      const notes = [];
      const seen = new Set();
      for (const raw of payload.notes) {
        const note = normalizeClientNote(raw);
        if (note === null || seen.has(note.id)) continue;
        if (notes.some((existing) => rectsOverlap(existing, note))) continue;
        seen.add(note.id);
        notes.push(note);
        if (notes.length >= MAX_NOTES) break;
      }
      return { revision: payload.revision, notes };
    }

    function findFreeCell(notes, w = 1, h = 1) {
      if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || w > 2 || h < 1 || h > 2) return null;
      for (let row = 0; row <= GRID_ROWS - h; row += 1) {
        for (let col = 0; col <= GRID_COLUMNS - w; col += 1) {
          const candidate = { col, row, w, h };
          if (!notes.some((note) => rectsOverlap(note, candidate))) return { col, row };
        }
      }
      return null;
    }

    function rectMask(rect) {
      let mask = 0;
      for (let row = rect.row; row < rect.row + rect.h; row += 1) {
        for (let col = rect.col; col < rect.col + rect.w; col += 1) {
          mask |= 1 << (row * GRID_COLUMNS + col);
        }
      }
      return mask;
    }

    function countBits(mask) {
      let value = mask;
      let count = 0;
      while (value !== 0) {
        value &= value - 1;
        count += 1;
      }
      return count;
    }

    /**
     * Put `moving` at `rect` and find placements for every note it overlaps.
     * Search favours filling the cells the moving note just vacated, so a
     * simple 1 × 1 drag behaves like a swap and larger crops preserve order.
     */
    function relocateAt(notes, moving, rect) {
      const target = { ...moving, ...rect };
      const others = notes.filter((note) => note.id !== moving.id);
      const overlapped = others.filter((note) => rectsOverlap(note, target));
      const fixed = others.filter((note) => !rectsOverlap(note, target));
      const baseOccupied = fixed.reduce((mask, note) => mask | rectMask(note), rectMask(target));
      if (overlapped.length === 0) {
        return notes.map((note) => (note.id === moving.id ? target : note));
      }
      const displaced = [...overlapped].sort(
        (a, b) => b.w * b.h - a.w * a.h || a.id.localeCompare(b.id),
      );
      const oldMask = rectMask(moving);
      const placements = new Map();

      function candidatesFor(note, occupied) {
        const candidates = [];
        for (let row = 0; row <= GRID_ROWS - note.h; row += 1) {
          for (let col = 0; col <= GRID_COLUMNS - note.w; col += 1) {
            const mask = rectMask({ col, row, w: note.w, h: note.h });
            if ((mask & occupied) !== 0) continue;
            candidates.push({
              col,
              row,
              reused: countBits(mask & oldMask),
              originDistance: Math.abs(col - moving.col) + Math.abs(row - moving.row),
              selfDistance: Math.abs(col - note.col) + Math.abs(row - note.row),
            });
          }
        }
        candidates.sort(
          (a, b) =>
            b.reused - a.reused ||
            a.originDistance - b.originDistance ||
            a.selfDistance - b.selfDistance ||
            a.row - b.row ||
            a.col - b.col,
        );
        return candidates;
      }

      function search(index, occupied) {
        if (index >= displaced.length) return true;
        const note = displaced[index];
        for (const candidate of candidatesFor(note, occupied)) {
          placements.set(note.id, { col: candidate.col, row: candidate.row });
          if (search(index + 1, occupied | rectMask({ ...candidate, w: note.w, h: note.h }))) {
            return true;
          }
          placements.delete(note.id);
        }
        return false;
      }

      if (!search(0, baseOccupied)) return null;
      return notes.map((note) => {
        if (note.id === moving.id) return target;
        const placement = placements.get(note.id);
        return placement === undefined ? note : { ...note, ...placement };
      });
    }

    /** Move a note top-left to (col, row), relocating anything it overlaps. */
    function solvePlacement(notes, id, col, row) {
      const moving = notes.find((note) => note.id === id);
      if (moving === undefined) return null;
      const targetCol = clamp(Math.round(col), 0, GRID_COLUMNS - moving.w);
      const targetRow = clamp(Math.round(row), 0, GRID_ROWS - moving.h);
      return relocateAt(notes, moving, { col: targetCol, row: targetRow, w: moving.w, h: moving.h });
    }

    /** Resize a note to w × h and keep every other note on the wall. */
    function solveResize(notes, id, w, h) {
      if (w !== 1 && w !== 2) return null;
      if (h !== 1 && h !== 2) return null;
      const moving = notes.find((note) => note.id === id);
      if (moving === undefined) return null;
      if (moving.w === w && moving.h === h) return notes;
      const idealCol = moving.col + (moving.w - w) / 2;
      const idealRow = moving.row + (moving.h - h) / 2;
      const anchors = [];
      for (let row = 0; row <= GRID_ROWS - h; row += 1) {
        for (let col = 0; col <= GRID_COLUMNS - w; col += 1) {
          anchors.push({
            col,
            row,
            centerDistance: Math.abs(col - idealCol) + Math.abs(row - idealRow),
            originDistance: Math.abs(col - moving.col) + Math.abs(row - moving.row),
          });
        }
      }
      anchors.sort(
        (a, b) =>
          a.centerDistance - b.centerDistance ||
          a.originDistance - b.originDistance ||
          a.row - b.row ||
          a.col - b.col,
      );
      for (const anchor of anchors) {
        const solution = relocateAt(notes, moving, { col: anchor.col, row: anchor.row, w, h });
        if (solution !== null) return solution;
      }
      return null;
    }

    /** Notes whose footprint differs between two layouts. */
    function changedNotes(previous, next) {
      const before = new Map(previous.map((note) => [note.id, note]));
      return next.filter((note) => {
        const old = before.get(note.id);
        return (
          old !== undefined &&
          (old.col !== note.col || old.row !== note.row || old.w !== note.w || old.h !== note.h)
        );
      });
    }

    function formatTilt(value) {
      const rounded = roundTilt(value);
      if (rounded === 0) return "0°";
      const number = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
      return `${rounded > 0 ? "+" : ""}${number}°`;
    }

    function formatRelativeTime(timestamp, nowMs, translate) {
      if (!finite(timestamp) || timestamp <= 0) return translate("justNow");
      const diff = Math.max(0, nowMs - timestamp);
      if (diff < 60_000) return translate("justNow");
      const minutes = Math.floor(diff / 60_000);
      if (minutes < 60) return interpolate(translate("minutesAgo"), { n: minutes });
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return interpolate(translate("hoursAgo"), { n: hours });
      const days = Math.floor(hours / 24);
      if (days < 7) return interpolate(translate("daysAgo"), { n: days });
      const date = new Date(timestamp);
      if (!finite(date.getTime())) return translate("justNow");
      try {
        return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
      } catch {
        return date.toISOString().slice(0, 10);
      }
    }

    function isComposingEvent(event) {
      return Boolean(event?.nativeEvent?.isComposing ?? event?.isComposing);
    }

    function blankValues(noteCount) {
      return {
        title: "",
        body: "",
        color: DEFAULT_COLOR,
        tilt: defaultTiltForIndex(noteCount),
      };
    }

    function valuesFromNote(note) {
      return {
        title: note.title,
        body: note.body,
        color: normalizeHexColor(note.color) ?? DEFAULT_COLOR,
        tilt: roundTilt(note.tilt),
      };
    }

    function hasContent(draft) {
      return draft.title.trim() !== "" || draft.body.trim() !== "";
    }

    /** Whether a saved note still carries the content/colour/tilt a draft started from. */
    function draftMatchesNote(draft, note) {
      return (
        draft.title === note.title &&
        draft.body === note.body &&
        draft.color === (normalizeHexColor(note.color) ?? DEFAULT_COLOR) &&
        roundTilt(draft.tilt) === roundTilt(note.tilt)
      );
    }

    function loadErrorKey(code) {
      if (code === "network") return "loadErrorNetwork";
      if (code === "invalid_response") return "loadErrorInvalid";
      return "loadError";
    }

    function animateCardTap(element, tilt, windowObject) {
      if (element === null || typeof element?.animate !== "function") return;
      let reduced = false;
      try {
        reduced =
          typeof windowObject?.matchMedia === "function" &&
          windowObject.matchMedia("(prefers-reduced-motion: reduce)").matches === true;
      } catch {
        reduced = false;
      }
      if (reduced) return;
      const rotate = `rotate(${tilt}deg)`;
      try {
        element.animate(
          [
            { transform: `${rotate} scale(1)` },
            { transform: `${rotate} scale(.955) translateY(2px)`, offset: 0.36 },
            { transform: `${rotate} scale(1.02)`, offset: 0.72 },
            { transform: `${rotate} scale(1)` },
          ],
          { duration: 340, easing: "cubic-bezier(.22,1,.36,1)" },
        );
      } catch {
        // Animation is decorative; older runtimes simply skip it.
      }
    }

    //#endregion

    //#region controller

    function makeHttpError(status, code, payload) {
      const error = new Error(code);
      error.code = code;
      error.status = status;
      error.payload = payload;
      return error;
    }

    function goodRevision(value, fallback) {
      return nonNegativeInteger(value) ? value : fallback;
    }

    function mergeSavedNotes(current, saved) {
      const incoming = new Map(saved.map((note) => [note.id, note]));
      const exists = new Set(current.map((note) => note.id));
      const merged = current.map((note) => incoming.get(note.id) ?? note);
      for (const note of saved) {
        if (!exists.has(note.id)) merged.push(note);
      }
      return merged;
    }

    /**
     * View-facing state container. Writes are serialized; every mutation waits
     * for the Host before changing the wall, so a failed save never leaves a
     * card in a state that wasn't persisted.
     */
    function createController(options = {}) {
      const fetchImpl =
        options.fetchImpl ?? (typeof fetch === "function" ? fetch.bind(globalThis) : null);
      const now = options.now ?? (() => Date.now());
      const refreshIntervalMs = finite(options.refreshIntervalMs)
        ? options.refreshIntervalMs
        : REFRESH_INTERVAL_MS;
      const windowObject =
        options.windowObject ?? (typeof window !== "undefined" ? window : null);
      const channel = options.channel ?? null;
      const sourceId = options.sourceId ?? makeNoteId(now());

      let state = Object.freeze({
        status: "idle",
        revision: 0,
        notes: [],
        error: null,
        notice: null,
        pending: 0,
      });
      const listeners = new Set();
      let disposed = false;
      let started = false;
      let timer = null;
      let loadPromise = null;
      let writeEpoch = 0;
      let noticeSerial = 0;
      let queue = Promise.resolve();

      function emit(patch) {
        if (disposed) return;
        state = Object.freeze({ ...state, ...patch });
        for (const listener of [...listeners]) {
          try {
            listener();
          } catch {
            // A listener must not break saves for the other views.
          }
        }
      }

      function subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      }

      function getSnapshot() {
        return state;
      }

      function showNotice(kind, key) {
        emit({ notice: { id: ++noticeSerial, kind, key } });
      }

      function dismissNotice() {
        if (state.notice !== null) emit({ notice: null });
      }

      function broadcast(revision) {
        if (channel && typeof channel.postMessage === "function") {
          try {
            channel.postMessage({ type: "changed", sourceId, revision });
          } catch {
            // A closed channel only loses cross-window refresh, not local persistence.
          }
        }
      }

      async function requestJson(payload) {
        if (fetchImpl === null) throw makeHttpError(0, "network", null);
        let response;
        try {
          response = await fetchImpl(API_PATH, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
        } catch {
          throw makeHttpError(0, "network", null);
        }
        let data = null;
        try {
          data = await response.json();
        } catch {
          data = null;
        }
        if (!response.ok) {
          throw makeHttpError(response.status, data?.error ?? "http_error", data);
        }
        return data;
      }

      async function load(mode = "silent") {
        if (disposed) return false;
        if (loadPromise !== null) return loadPromise;
        const epoch = writeEpoch;
        const initial = mode === "initial" || state.status !== "ready";
        if (mode === "initial" || (initial && mode !== "silent")) {
          emit({ status: "loading", error: null });
        }
        const request = (async () => {
          try {
            if (fetchImpl === null) throw makeHttpError(0, "network", null);
            let response;
            try {
              response = await fetchImpl(API_PATH, {
                method: "GET",
                headers: { Accept: "application/json" },
                cache: "no-store",
              });
            } catch {
              throw makeHttpError(0, "network", null);
            }
            let payload = null;
            try {
              payload = await response.json();
            } catch {
              payload = null;
            }
            if (!response.ok) {
              throw makeHttpError(response.status, payload?.error ?? "http_error", payload);
            }
            const snapshot = normalizeSnapshot(payload);
            if (snapshot === null) throw makeHttpError(500, "invalid_response", payload);
            if (disposed || epoch !== writeEpoch) return false;
            emit({
              status: "ready",
              error: null,
              revision: snapshot.revision,
              notes: snapshot.notes,
            });
            return true;
          } catch (error) {
            if (disposed) return false;
            if (initial && state.status !== "ready") {
              emit({ status: "error", error: error?.code ?? "network" });
            } else if (mode === "manual" && state.status === "ready") {
              showNotice("error", "refreshError");
            }
            return false;
          }
        })();
        loadPromise = request.finally(() => {
          loadPromise = null;
        });
        return loadPromise;
      }

      function refreshWhenIdle() {
        if (!started || disposed || state.status !== "ready") return;
        if (state.pending > 0 || loadPromise !== null) return;
        void load("silent");
      }

      function onFocus() {
        refreshWhenIdle();
      }

      function onVisibility() {
        if (windowObject?.document?.visibilityState === "visible") refreshWhenIdle();
      }

      function onChannelMessage(event) {
        const message = event?.data;
        if (message?.type === "changed" && message.sourceId !== sourceId) refreshWhenIdle();
      }

      function start() {
        if (started) return Promise.resolve(false);
        started = true;
        if (typeof channel?.addEventListener === "function") {
          channel.addEventListener("message", onChannelMessage);
        }
        windowObject?.addEventListener?.("focus", onFocus);
        const documentObject = windowObject?.document;
        documentObject?.addEventListener?.("visibilitychange", onVisibility);
        if (refreshIntervalMs > 0) {
          const setIntervalImpl = windowObject?.setInterval ?? globalThis.setInterval;
          timer = setIntervalImpl(() => {
            if (documentObject?.visibilityState === "hidden") return;
            refreshWhenIdle();
          }, refreshIntervalMs);
          if (typeof timer?.unref === "function") timer.unref();
        }
        return load("initial");
      }

      function dispose() {
        if (disposed) return;
        disposed = true;
        started = false;
        if (timer !== null) {
          const clearIntervalImpl = windowObject?.clearInterval ?? globalThis.clearInterval;
          clearIntervalImpl(timer);
          timer = null;
        }
        windowObject?.removeEventListener?.("focus", onFocus);
        windowObject?.document?.removeEventListener?.("visibilitychange", onVisibility);
        try {
          channel?.removeEventListener?.("message", onChannelMessage);
          channel?.close?.();
        } catch {
          // Ignore a channel that was already closed by its owner.
        }
        listeners.clear();
      }

      function enqueue(task) {
        const run = queue.then(async () => {
          if (disposed) return { ok: false, reason: "disposed" };
          emit({ pending: state.pending + 1 });
          try {
            return await task();
          } finally {
            emit({ pending: Math.max(0, state.pending - 1) });
          }
        });
        queue = run.catch(() => {});
        return run;
      }

      async function refreshAfterRejectedWrite() {
        const refreshed = await load("silent");
        return refreshed;
      }

      /**
       * Save the composer. Existing notes keep the latest wall footprint while
       * their title, body, colour or tilt changes. A new note takes the first
       * free 1 × 1 cell.
       */
      function saveDraft(noteInput, saveOptions = {}) {
        return enqueue(async () => {
          let candidate = normalizeClientNote(noteInput);
          if (candidate === null) {
            showNotice("error", "saveError");
            return { ok: false, reason: "error" };
          }
          const existing = state.notes.find((note) => note.id === candidate.id);
          if (existing !== undefined) {
            candidate = {
              ...candidate,
              col: existing.col,
              row: existing.row,
              w: existing.w,
              h: existing.h,
            };
          } else {
            const free = findFreeCell(state.notes, 1, 1);
            if (free === null) {
              showNotice("warning", "atLimit");
              return { ok: false, reason: "atLimit" };
            }
            candidate = { ...candidate, col: free.col, row: free.row, w: 1, h: 1 };
          }
          const expectedVersion = nonNegativeInteger(saveOptions.baseVersion)
            ? saveOptions.baseVersion
            : existing?.version ?? 0;
          const timestamp = now();
          const prepared = {
            ...candidate,
            createdAt: existing?.createdAt ?? (candidate.createdAt || timestamp),
            updatedAt: timestamp,
          };
          try {
            const result = await requestJson({
              op: "save",
              note: prepared,
              baseVersion: expectedVersion,
            });
            const saved = normalizeClientNote(result?.note);
            if (saved === null) throw makeHttpError(500, "invalid_response", result);
            const revision = goodRevision(result?.revision, state.revision);
            writeEpoch += 1;
            emit({
              revision,
              notes: mergeSavedNotes(state.notes, [saved]),
              notice: null,
            });
            broadcast(revision);
            return { ok: true, note: saved };
          } catch (error) {
            const code = error?.code;
            if (code === "conflict" || code === "cell_occupied" || code === "too_many_notes") {
              const refreshed = await refreshAfterRejectedWrite();
              const latest = state.notes.find((note) => note.id === candidate.id);
              if (
                code === "conflict" &&
                saveOptions.baseVersion === 0 &&
                refreshed &&
                latest !== undefined &&
                draftMatchesNote(prepared, latest)
              ) {
                // The previous create committed but its response was lost. The
                // retry used the same id; adopt that note instead of duplicating it.
                emit({ notice: null });
                return { ok: true, note: latest };
              }
              const firstRetry = code === "conflict" && existing !== undefined;
              showNotice("warning", !refreshed ? "refreshError" : firstRetry || code === "conflict" ? "conflict" : "boardChanged");
              return { ok: false, reason: "conflict", version: latest?.version ?? 0 };
            }
            showNotice("error", existing !== undefined ? "saveError" : "createError");
            return { ok: false, reason: "error" };
          }
        });
      }

      function deleteNote(id, baseVersion) {
        return enqueue(async () => {
          const existing = state.notes.find((note) => note.id === id);
          const expectedVersion = nonNegativeInteger(baseVersion)
            ? baseVersion
            : existing?.version ?? 0;
          try {
            const result = await requestJson({ op: "delete", id, baseVersion: expectedVersion });
            const revision = goodRevision(result?.revision, state.revision);
            writeEpoch += 1;
            emit({
              revision,
              notes: state.notes.filter((note) => note.id !== id),
              notice: null,
            });
            broadcast(revision);
            return true;
          } catch (error) {
            if (error?.code === "conflict") {
              const refreshed = await refreshAfterRejectedWrite();
              showNotice("warning", refreshed ? "conflict" : "refreshError");
            } else {
              showNotice("error", "deleteError");
            }
            return false;
          }
        });
      }

      async function commitLayout(nextNotes, failedKey) {
        const changed = changedNotes(state.notes, nextNotes);
        if (changed.length === 0) return true;
        const byId = new Map(state.notes.map((note) => [note.id, note]));
        const changes = changed.map((note) => ({
          note,
          baseVersion: byId.get(note.id).version,
        }));
        try {
          const result = await requestJson({ op: "saveMany", changes });
          if (!Array.isArray(result?.notes)) throw makeHttpError(500, "invalid_response", result);
          const saved = result.notes.map(normalizeClientNote);
          if (saved.some((note) => note === null)) throw makeHttpError(500, "invalid_response", result);
          const revision = goodRevision(result?.revision, state.revision);
          writeEpoch += 1;
          emit({
            revision,
            notes: mergeSavedNotes(state.notes, saved),
            notice: null,
          });
          broadcast(revision);
          return true;
        } catch (error) {
          const code = error?.code;
          if (code === "conflict" || code === "cell_occupied" || code === "too_many_notes") {
            const refreshed = await refreshAfterRejectedWrite();
            showNotice("warning", refreshed ? "boardChanged" : "refreshError");
          } else {
            showNotice("error", failedKey);
          }
          return false;
        }
      }

      function moveNote(id, col, row) {
        return enqueue(async () => {
          const next = solvePlacement(state.notes, id, col, row);
          if (next === null) {
            showNotice("warning", "moveBlocked");
            return false;
          }
          return commitLayout(next, "moveError");
        });
      }

      function moveByKey(id, deltaCol, deltaRow) {
        return enqueue(async () => {
          const current = state.notes.find((note) => note.id === id);
          if (current === undefined) return false;
          const col = clamp(current.col + deltaCol, 0, GRID_COLUMNS - current.w);
          const row = clamp(current.row + deltaRow, 0, GRID_ROWS - current.h);
          if (col === current.col && row === current.row) return false;
          const next = solvePlacement(state.notes, id, col, row);
          if (next === null) {
            showNotice("warning", "moveBlocked");
            return false;
          }
          return commitLayout(next, "moveError");
        });
      }

      function resizeNote(id, w, h) {
        return enqueue(async () => {
          const next = solveResize(state.notes, id, w, h);
          if (next === null) {
            showNotice("warning", "resizeBlocked");
            return false;
          }
          return commitLayout(next, "resizeError");
        });
      }

      return {
        start,
        dispose,
        subscribe,
        getSnapshot,
        load: () => load("manual"),
        retryLoad: () => load("initial"),
        dismissNotice,
        saveDraft,
        deleteNote,
        moveNote,
        moveByKey,
        resizeNote,
      };
    }

    //#endregion

    //#region icons

    function BaseSvg({ size = 18, children, ...rest }) {
      return h(
        "svg",
        {
          viewBox: "0 0 24 24",
          width: size,
          height: size,
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.8,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
          focusable: "false",
          ...rest,
        },
        children,
      );
    }

    function PlusIcon({ size = 18 } = {}) {
      return h(
        BaseSvg,
        { size },
        h("path", { key: "a", d: "M12 5v14" }),
        h("path", { key: "b", d: "M5 12h14" }),
      );
    }

    function CheckIcon({ size = 18 } = {}) {
      return h(BaseSvg, { size }, h("path", { d: "m5 12.5 4.2 4.2L19 7" }));
    }

    function PencilIcon({ size = 18 } = {}) {
      return h(
        BaseSvg,
        { size },
        h("path", { key: "a", d: "M4 20h4l10.5-10.5-4-4L4 16v4Z" }),
        h("path", { key: "b", d: "m13.5 6.5 4 4" }),
      );
    }

    function ResizeIcon({ size = 18 } = {}) {
      return h(
        BaseSvg,
        { size },
        h("path", { key: "a", d: "M14 5h5v5" }),
        h("path", { key: "b", d: "m19 5-6 6" }),
        h("path", { key: "c", d: "M10 19H5v-5" }),
        h("path", { key: "d", d: "m5 19 6-6" }),
      );
    }

    function RotateIcon({ size = 18 } = {}) {
      return h(
        BaseSvg,
        { size },
        h("path", { key: "a", d: "M4.5 12a7.5 7.5 0 1 1 2.2 5.3" }),
        h("path", { key: "b", d: "M4 18v-5h5" }),
      );
    }

    function AlertIcon({ size = 18 } = {}) {
      return h(
        BaseSvg,
        { size },
        h("path", { key: "a", d: "M12 8v5" }),
        h("circle", { key: "b", cx: 12, cy: 16.5, r: 0.9, fill: "currentColor", stroke: "none" }),
        h("circle", { key: "c", cx: 12, cy: 12, r: 9 }),
      );
    }

    function WallIcon({ size = 18 } = {}) {
      return h(
        "svg",
        {
          viewBox: "0 0 24 24",
          width: size,
          height: size,
          fill: "currentColor",
          "aria-hidden": "true",
          focusable: "false",
        },
        h("rect", { key: "a", x: 3, y: 4, width: 8, height: 8, rx: 2, opacity: 0.92 }),
        h("rect", { key: "b", x: 13, y: 3.5, width: 8, height: 8, rx: 2, opacity: 0.72, transform: "rotate(3 17 7.5)" }),
        h("rect", { key: "c", x: 3.5, y: 14, width: 8, height: 8, rx: 2, opacity: 0.72, transform: "rotate(-2 7.5 18)" }),
        h("rect", { key: "d", x: 13, y: 13.5, width: 8, height: 8, rx: 2, opacity: 0.52 }),
      );
    }

    function SizeGlyph({ w: width, h: height }) {
        const cells = [];
        for (let row = 0; row < 2; row += 1) {
          for (let col = 0; col < 2; col += 1) {
          const active = col < width && row < height;
          cells.push(
            h("rect", {
              key: `${row}-${col}`,
              x: 2 + col * 7.5,
              y: 2 + row * 7.5,
              width: 6.5,
              height: 6.5,
              rx: 1.6,
              fill: active ? "currentColor" : "none",
              stroke: "currentColor",
              strokeWidth: 1.3,
              opacity: active ? 1 : 0.4,
            }),
          );
        }
      }
      return h(
        "svg",
        {
          viewBox: "0 0 20 20",
          width: 18,
          height: 18,
          "aria-hidden": "true",
          focusable: "false",
        },
        cells,
      );
    }

    function SwatchIcon({ color, selected }) {
      return h(
        "svg",
        {
          viewBox: "0 0 32 32",
          width: 28,
          height: 28,
          "aria-hidden": "true",
          focusable: "false",
        },
        selected
          ? h("circle", {
              cx: 16,
              cy: 16,
              r: 14.5,
              fill: "none",
              stroke: "currentColor",
              strokeWidth: 2,
            })
          : null,
        h("circle", {
          cx: 16,
          cy: 16,
          r: 10.5,
          fill: color,
          stroke: "rgba(0,0,0,.12)",
          strokeWidth: 1,
        }),
      );
    }

    //#endregion

    //#region components

    function NoticeBanner({ notice, translate, onDismiss }) {
      if (notice === null) return null;
      return h(
        "div",
        {
          className: `stw-notice stw-notice--${notice.kind}`,
          role: notice.kind === "error" ? "alert" : "status",
        },
        h(AlertIcon, { size: 16 }),
        h("span", { className: "stw-notice-text" }, translate(notice.key)),
        h(
          "button",
          {
            type: "button",
            className: "stw-notice-dismiss",
            onClick: onDismiss,
          },
          translate("dismissNotice"),
        ),
      );
    }

    function SizeMenu({ note, notes, translate, onPick }) {
      const sizes = [
        [1, 1],
        [2, 1],
        [1, 2],
        [2, 2],
      ];
      return h(
        "div",
        {
          className: "stw-size-menu",
          role: "group",
          "aria-label": translate("resizeMenu"),
          "data-stw-size-menu": "",
          onPointerDown: (event) => event.stopPropagation(),
        },
        sizes.map(([width, height]) => {
          const current = note.w === width && note.h === height;
          const fits = current || solveResize(notes, note.id, width, height) !== null;
          return h(
            "button",
            {
              key: `${width}x${height}`,
              type: "button",
              className: `stw-size-option${fits ? "" : " is-unavailable"}`,
              "aria-pressed": current,
              "aria-disabled": !fits,
              "aria-label": `${translate("resizeTo")} ${width} × ${height}`,
              "data-stw-size": `${width}x${height}`,
              title: !fits ? translate("resizeBlocked") : undefined,
              onClick: () => onPick(note.id, width, height),
            },
            h(SizeGlyph, { w: width, h: height }),
            h("span", null, `${width} × ${height}`),
          );
        }),
      );
    }

    function NoteCard(props) {
      const {
        note,
        notes,
        preview,
        editing,
        boardRef,
        drag,
        setDrag,
        nowMs,
        translate,
        onEdit,
        onMove,
        onMoveByKey,
        onResizePick,
        sizeMenuOpen,
        setSizeMenuId,
      } = props;
      const cardRef = React.useRef(null);
      const resizeButtonRef = React.useRef(null);
      const gestureRef = React.useRef(null);
      const suppressClickRef = React.useRef(false);
      const [ripple, setRipple] = React.useState(0);

      const displayTitle = preview ? preview.title : note.title;
      const displayBody = preview ? preview.body : note.body;
      const displayColor = preview ? preview.color : note.color;
      const displayTilt = preview ? preview.tilt : note.tilt;
      const theme = themeForColor(displayColor);
      const titleText = displayTitle.trim() === "" ? translate("untitled") : displayTitle.trim();
      const bodyText = displayBody.trim() === "" ? translate("blankNote") : displayBody.trim();
      const bodyId = `stw-card-body-${note.id}`;
      const dragActive = drag !== null && drag.id === note.id;
      const timeValue = finite(note.updatedAt) && note.updatedAt > 0 ? note.updatedAt : nowMs;
      const date = new Date(timeValue);
      const dateTime = finite(date.getTime()) ? date.toISOString() : new Date(nowMs).toISOString();

      const cardStyle = {
        ...themeVars(theme),
        "--stw-tilt": `${displayTilt}deg`,
        "--stw-dx": dragActive ? `${drag.dx}px` : "0px",
        "--stw-dy": dragActive ? `${drag.dy}px` : "0px",
      };
      const cellStyle = {
        gridColumn: `${note.col + 1} / span ${note.w}`,
        gridRow: `${note.row + 1} / span ${note.h}`,
      };

      function boardMetrics() {
        const board = boardRef?.current;
        if (!board) return null;
        const rect = board.getBoundingClientRect();
        if (!(rect.width > 0 && rect.height > 0)) return null;
        const cellWidth = (rect.width - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
        const cellHeight = (rect.height - GRID_GAP * (GRID_ROWS - 1)) / GRID_ROWS;
        if (cellWidth <= 0 || cellHeight <= 0) return null;
        return { rect, cellWidth, cellHeight };
      }

      function handlePointerDown(event) {
        if (event.button !== undefined && event.button !== 0) return;
        if (event.isPrimary === false) return;
        const metrics = boardMetrics();
        const card = cardRef.current;
        if (metrics === null || !card) return;
        const cardRect = card.getBoundingClientRect();
        const width = Math.max(cardRect.width, 1);
        const height = Math.max(cardRect.height, 1);
        const grabCol = clamp(
          Math.floor(((event.clientX - cardRect.left) / width) * note.w),
          0,
          note.w - 1,
        );
        const grabRow = clamp(
          Math.floor(((event.clientY - cardRect.top) / height) * note.h),
          0,
          note.h - 1,
        );
        gestureRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          grabCol,
          grabRow,
          dragging: false,
          target: null,
        };
        try {
          event.currentTarget.setPointerCapture?.(event.pointerId);
        } catch {
          // Pointer capture is an enhancement, not required for the gesture.
        }
      }

      function handlePointerMove(event) {
        const gesture = gestureRef.current;
        if (gesture === null || gesture.pointerId !== event.pointerId) return;
        const dx = event.clientX - gesture.startX;
        const dy = event.clientY - gesture.startY;
        if (!gesture.dragging) {
          if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
          gesture.dragging = true;
        }
        if (event.cancelable) event.preventDefault();
        const metrics = boardMetrics();
        if (metrics === null) return;
        const x = clamp(event.clientX - metrics.rect.left, 0, metrics.rect.width - 0.01);
        const y = clamp(event.clientY - metrics.rect.top, 0, metrics.rect.height - 0.01);
        const overCol = clamp(
          Math.floor(x / (metrics.cellWidth + GRID_GAP)),
          0,
          GRID_COLUMNS - 1,
        );
        const overRow = clamp(
          Math.floor(y / (metrics.cellHeight + GRID_GAP)),
          0,
          GRID_ROWS - 1,
        );
        const col = clamp(overCol - gesture.grabCol, 0, GRID_COLUMNS - note.w);
        const row = clamp(overRow - gesture.grabRow, 0, GRID_ROWS - note.h);
        gesture.target = { col, row };
        setDrag({
          id: note.id,
          dx,
          dy,
          target: { col, row },
          blocked: solvePlacement(notes, note.id, col, row) === null,
        });
      }

      function finishGesture(event, cancelled) {
        const gesture = gestureRef.current;
        if (gesture === null || gesture.pointerId !== event.pointerId) return;
        gestureRef.current = null;
        try {
          event.currentTarget.releasePointerCapture?.(event.pointerId);
        } catch {
          // Already released by the browser.
        }
        if (!gesture.dragging) return;
        suppressClickRef.current = true;
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
        const target = gesture.target;
        if (!cancelled && target !== null && (target.col !== note.col || target.row !== note.row)) {
          Promise.resolve(onMove(note.id, target.col, target.row))
            .catch(() => {})
            .finally(() => {
              setDrag((current) =>
                current !== null && current.id === note.id ? null : current,
              );
            });
        } else {
          setDrag(null);
        }
      }

      function handleClick() {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        setRipple((value) => value + 1);
        animateCardTap(cardRef.current, displayTilt, typeof window !== "undefined" ? window : null);
        onEdit(note);
      }

      function handleKeyDown(event) {
        if (!event.altKey) return;
        const deltas = {
          ArrowLeft: [-1, 0],
          ArrowRight: [1, 0],
          ArrowUp: [0, -1],
          ArrowDown: [0, 1],
        };
        const delta = deltas[event.key];
        if (!delta) return;
        event.preventDefault();
        event.stopPropagation();
        Promise.resolve(onMoveByKey(note.id, delta[0], delta[1])).catch(() => {});
      }

      return h(
        "div",
        {
          className: `stw-cell${dragActive ? " is-drag-source" : ""}${sizeMenuOpen ? " has-menu" : ""}`,
          style: cellStyle,
          "data-stw-note-cell": note.id,
        },
        h(
          "article",
          {
            ref: cardRef,
            className: `stw-card${editing ? " is-editing" : ""}${dragActive ? " is-dragging" : ""}`,
            style: cardStyle,
            "data-stw-note": note.id,
            "data-stw-size": `${note.w}x${note.h}`,
            "data-stw-w": String(note.w),
            "data-stw-h": String(note.h),
            "data-stw-tilt": String(displayTilt),
          },
          h(
            "button",
            {
              type: "button",
              className: "stw-card-main",
              "aria-label": interpolate(translate("editNoteAria"), { title: titleText }),
              "aria-pressed": editing,
              "aria-describedby": `stw-move-hint ${bodyId}`,
              onClick: handleClick,
              onPointerDown: handlePointerDown,
              onPointerMove: handlePointerMove,
              onPointerUp: (event) => finishGesture(event, false),
              onPointerCancel: (event) => finishGesture(event, true),
              onLostPointerCapture: (event) => finishGesture(event, true),
              onKeyDown: handleKeyDown,
              onDragStart: (event) => event.preventDefault(),
            },
            h("span", { className: "stw-card-title" }, titleText),
            h(
              "span",
              { className: `stw-card-body${displayBody.trim() === "" ? " is-placeholder" : ""}` },
              bodyText,
            ),
            h(
              "span",
              { className: "stw-card-foot" },
              h(
                "time",
                {
                  className: "stw-card-time",
                  dateTime,
                  title: date.toLocaleString(),
                },
                formatRelativeTime(note.updatedAt, nowMs, translate),
              ),
              h(PencilIcon, { size: 15 }),
            ),
            ripple > 0
              ? h("span", { key: ripple, className: "stw-ripple", "aria-hidden": "true" })
              : null,
          ),
          h(
            "button",
            {
              type: "button",
              ref: resizeButtonRef,
              className: "stw-card-resize",
              "aria-label": interpolate(translate("resizeNoteAria"), { title: titleText }),
              title: interpolate(translate("resizeNoteAria"), { title: titleText }),
              "aria-expanded": sizeMenuOpen,
              onClick: (event) => {
                event.stopPropagation();
                setSizeMenuId(sizeMenuOpen ? null : note.id);
              },
            },
            h(ResizeIcon, { size: 15 }),
          ),
        ),
        sizeMenuOpen
          ? h(SizeMenu, {
              note,
              notes,
              translate,
              onPick: (id, width, height) => {
                const trigger = resizeButtonRef.current;
                if (trigger && typeof trigger.focus === "function") trigger.focus();
                onResizePick(id, width, height);
              },
            })
          : null,
        h("span", { id: bodyId, className: "stw-sr-only" }, bodyText),
      );
    }

    function StickyWallPanel(props) {
      const { t, controller } = props;
      const translate = translatorFor(t);
      const snapshot = React.useSyncExternalStore(
        controller.subscribe,
        controller.getSnapshot,
        controller.getSnapshot,
      );
      const initialValues = blankValues(0);
      const [draft, setDraft] = React.useState(() => ({
        editingId: null,
        baseVersion: 0,
        ...initialValues,
      }));
      const [baseline, setBaseline] = React.useState(() => initialValues);
      const [submitting, setSubmitting] = React.useState(false);
      const [confirmDelete, setConfirmDelete] = React.useState(false);
      const [sizeMenuId, setSizeMenuId] = React.useState(null);
      const [drag, setDrag] = React.useState(null);
      const [focusTick, setFocusTick] = React.useState(0);
      const [liveMessage, setLiveMessage] = React.useState("");
      const titleRef = React.useRef(null);
      const bodyRef = React.useRef(null);
      const boardRef = React.useRef(null);
      const savingRef = React.useRef(false);
      const newNoteIdRef = React.useRef(null);
      const baselineRef = React.useRef(initialValues);
      const deleteButtonRef = React.useRef(null);
      const cancelConfirmRef = React.useRef(null);
      const restoreDeleteFocusRef = React.useRef(false);

      const ready = snapshot.status === "ready";
      const freeCellForNew = ready ? findFreeCell(snapshot.notes, 1, 1) : null;
      const dirty =
        draft.title !== baseline.title ||
        draft.body !== baseline.body ||
        draft.color !== baseline.color ||
        draft.tilt !== baseline.tilt;
      const noNewContent = draft.editingId === null && !hasContent(draft);
      const newDraftBlocked =
        ready && draft.editingId === null && freeCellForNew === null;
      const saveDisabled =
        submitting ||
        (draft.editingId === null ? noNewContent || newDraftBlocked : !dirty);

      React.useEffect(() => {
        if (focusTick === 0) return;
        const node = titleRef.current;
        if (node && typeof node.focus === "function") {
          node.focus();
          if (typeof node.select === "function") node.select();
        }
      }, [focusTick]);

      React.useEffect(() => {
        if (!confirmDelete) {
          if (restoreDeleteFocusRef.current) {
            restoreDeleteFocusRef.current = false;
            const node = deleteButtonRef.current;
            if (node && typeof node.focus === "function") node.focus();
          }
          return;
        }
        const node = cancelConfirmRef.current;
        if (node && typeof node.focus === "function") node.focus();
      }, [confirmDelete]);

      React.useEffect(() => {
        if (!confirmDelete) return undefined;
        const handleKey = (event) => {
          if (event.key !== "Escape" || savingRef.current) return;
          event.preventDefault();
          restoreDeleteFocusRef.current = true;
          setConfirmDelete(false);
        };
        document.addEventListener("keydown", handleKey);
        return () => document.removeEventListener("keydown", handleKey);
      }, [confirmDelete]);

      React.useEffect(() => {
        if (drag !== null && !snapshot.notes.some((note) => note.id === drag.id)) {
          setDrag(null);
        }
      }, [drag, snapshot.notes]);

      React.useEffect(() => {
        if (sizeMenuId === null) return undefined;
        const handlePointer = (event) => {
          const target = event.target;
          if (target && typeof target.closest === "function" && target.closest("[data-stw-size-menu]")) {
            return;
          }
          setSizeMenuId(null);
        };
        const handleKey = (event) => {
          if (event.key === "Escape") setSizeMenuId(null);
        };
        document.addEventListener("pointerdown", handlePointer, true);
        document.addEventListener("keydown", handleKey);
        return () => {
          document.removeEventListener("pointerdown", handlePointer, true);
          document.removeEventListener("keydown", handleKey);
        };
      }, [sizeMenuId]);

      function resetComposer(noteCount, focus = false) {
        const values = blankValues(noteCount);
        newNoteIdRef.current = null;
        baselineRef.current = values;
        setDraft({ editingId: null, baseVersion: 0, ...values });
        setBaseline(values);
        setConfirmDelete(false);
        if (focus) setFocusTick((value) => value + 1);
      }

      function snapshotVersions() {
        return new Map(controller.getSnapshot().notes.map((note) => [note.id, note.version]));
      }

      /** Sync the form's optimistic-concurrency token after our own move/resize. */
      function syncEditingVersions(before) {
        setDraft((current) => {
          if (current.editingId === null) return current;
          const latest = controller.getSnapshot().notes.find((note) => note.id === current.editingId);
          if (!latest) return current;
          if (!draftMatchesNote(baselineRef.current, latest)) return current;
          if (before.get(latest.id) === undefined || before.get(latest.id) === latest.version) {
            return current;
          }
          return { ...current, baseVersion: latest.version };
        });
      }

      async function submitDraft(options = {}) {
        if (savingRef.current) return false;
        if (draft.editingId === null && (noNewContent || newDraftBlocked)) return false;
        const editingId = draft.editingId;
        const timestamp = Date.now();
        if (editingId === null && newNoteIdRef.current === null) {
          newNoteIdRef.current = makeNoteId(timestamp);
        }
        const note = {
          id: editingId ?? newNoteIdRef.current,
          title: draft.title.trim(),
          body: draft.body,
          color: draft.color,
          tilt: draft.tilt,
          col: 0,
          row: 0,
          w: 1,
          h: 1,
          version: draft.baseVersion,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        savingRef.current = true;
        setSubmitting(true);
        let result;
        try {
          result = await controller.saveDraft(note, { baseVersion: draft.baseVersion });
        } catch {
          result = { ok: false, reason: "error" };
        }
        savingRef.current = false;
        setSubmitting(false);
        if (!result?.ok) {
          if (result?.reason === "conflict") {
            if (editingId !== null) {
              setDraft((current) => ({ ...current, baseVersion: result.version ?? 0 }));
            } else if ((result.version ?? 0) > 0) {
              setDraft((current) =>
                current.editingId === null
                  ? { ...current, editingId: note.id, baseVersion: result.version }
                  : current,
              );
            }
          }
          return false;
        }
        if (editingId === null) newNoteIdRef.current = null;
        if (options.reset !== false) {
          resetComposer(controller.getSnapshot().notes.length, true);
          setLiveMessage(translate(editingId !== null ? "savedAnnouncement" : "addedAnnouncement"));
        }
        return true;
      }

      async function handleSaveClick() {
        if (confirmDelete || savingRef.current || saveDisabled) return;
        await submitDraft({ reset: true });
      }

      async function handleSelectNote(note) {
        if (savingRef.current) return;
        setSizeMenuId(null);
        setConfirmDelete(false);
        restoreDeleteFocusRef.current = false;
        if (draft.editingId === note.id) {
          setFocusTick((value) => value + 1);
          return;
        }
        if (dirty && (draft.editingId !== null || hasContent(draft))) {
          const saved = await submitDraft({ reset: false });
          if (!saved) return;
        }
        const current = controller.getSnapshot().notes.find((entry) => entry.id === note.id);
        if (!current) return;
        const values = valuesFromNote(current);
        baselineRef.current = values;
        setDraft({ editingId: current.id, baseVersion: current.version, ...values });
        setBaseline(values);
        setFocusTick((value) => value + 1);
      }

      function handleCancel() {
        if (savingRef.current) return;
        resetComposer(controller.getSnapshot().notes.length, true);
      }

      function dismissDeleteConfirm() {
        if (savingRef.current) return;
        restoreDeleteFocusRef.current = true;
        setConfirmDelete(false);
      }

      async function handleConfirmDelete() {
        if (savingRef.current || draft.editingId === null) return;
        const deletingId = draft.editingId;
        savingRef.current = true;
        setSubmitting(true);
        let deleted = false;
        try {
          deleted = await controller.deleteNote(deletingId, draft.baseVersion);
        } catch {
          deleted = false;
        }
        savingRef.current = false;
        setSubmitting(false);
        if (deleted) {
          resetComposer(controller.getSnapshot().notes.length, true);
          setLiveMessage(translate("deletedAnnouncement"));
          return;
        }
        const latest = controller.getSnapshot().notes.find((note) => note.id === deletingId);
        if (latest) {
          restoreDeleteFocusRef.current = true;
          setConfirmDelete(false);
          setDraft((current) =>
            current.editingId === deletingId ? { ...current, baseVersion: latest.version } : current,
          );
        } else {
          resetComposer(controller.getSnapshot().notes.length, true);
          setLiveMessage(translate("deletedAnnouncement"));
        }
      }

      async function handleMove(id, col, row) {
        const before = snapshotVersions();
        const ok = await controller.moveNote(id, col, row);
        if (ok) {
          syncEditingVersions(before);
          const latest = controller.getSnapshot().notes.find((note) => note.id === id);
          if (latest) {
            setLiveMessage(
              interpolate(translate("movedAnnouncement"), {
                row: latest.row + 1,
                column: latest.col + 1,
              }),
            );
          }
        }
      }

      async function handleMoveByKey(id, deltaCol, deltaRow) {
        const before = snapshotVersions();
        const ok = await controller.moveByKey(id, deltaCol, deltaRow);
        if (ok) {
          syncEditingVersions(before);
          const latest = controller.getSnapshot().notes.find((note) => note.id === id);
          if (latest) {
            setLiveMessage(
              interpolate(translate("movedAnnouncement"), {
                row: latest.row + 1,
                column: latest.col + 1,
              }),
            );
          }
        }
      }

      async function handleResizePick(id, w, h) {
        setSizeMenuId(null);
        const current = controller.getSnapshot().notes.find((note) => note.id === id);
        if (!current) return;
        if (current.w === w && current.h === h) return;
        const before = snapshotVersions();
        const ok = await controller.resizeNote(id, w, h);
        if (ok) {
          syncEditingVersions(before);
          setLiveMessage(
            interpolate(translate("resizedAnnouncement"), { size: `${w} × ${h}` }),
          );
        }
      }

      function updateDraft(patch) {
        if (savingRef.current || newDraftBlocked) return;
        setDraft((current) => ({ ...current, ...patch }));
      }

      function handleTitleKeyDown(event) {
        if (isComposingEvent(event)) return;
        if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
          event.preventDefault();
          event.stopPropagation();
          if (bodyRef.current && typeof bodyRef.current.focus === "function") {
            bodyRef.current.focus();
          }
        }
      }

      function handleComposerKeyDown(event) {
        if (isComposingEvent(event)) return;
        if (event.key === "Escape" && confirmDelete) {
          event.preventDefault();
          dismissDeleteConfirm();
          return;
        }
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
          event.preventDefault();
          if (!confirmDelete && !saveDisabled) void handleSaveClick();
        }
      }

      function handleComposerClick(event) {
        if (event.target === event.currentTarget && bodyRef.current) bodyRef.current.focus();
      }

      const countLabel = interpolate(translate("count"), {
        n: snapshot.notes.length,
        total: MAX_NOTES,
      });

      let body = null;
      if (snapshot.status === "loading" || snapshot.status === "idle") {
        body = h(
          "div",
          { className: "stw-state", role: "status" },
          h("span", { className: "stw-spinner", "aria-hidden": "true" }),
          h("span", null, translate("loading")),
        );
      } else if (snapshot.status === "error") {
        body = h(
          "div",
          { className: "stw-load-error", role: "alert" },
          h("span", { className: "stw-load-error-icon" }, h(AlertIcon, { size: 24 })),
          h("p", { className: "stw-load-error-text" }, translate(loadErrorKey(snapshot.error))),
          h(
            "button",
            {
              type: "button",
              className: "stw-retry",
              onClick: () => {
                void controller.retryLoad();
              },
            },
            translate("retry"),
          ),
        );
      } else if (ready) {
        const composerTheme = themeForColor(draft.color);
        const isCustomColor = !PRESETS.some((preset) => preset.bg === draft.color);
        const nowMs = Date.now();
        const showSaving = submitting || snapshot.pending > 0;

        const composer = h(
          "section",
          {
            className: "stw-composer",
            style: themeVars(composerTheme),
            "aria-label": translate(draft.editingId === null ? "newNote" : "editNote"),
            "data-stw-composer": "",
            onClick: handleComposerClick,
            onKeyDown: handleComposerKeyDown,
          },
          h("input", {
            ref: titleRef,
            type: "text",
            className: "stw-title-input",
            value: draft.title,
            placeholder: translate("titlePlaceholder"),
            "aria-label": translate("titlePlaceholder"),
            maxLength: MAX_TITLE_LENGTH,
            readOnly: submitting || newDraftBlocked,
            autoComplete: "off",
            spellCheck: false,
            onChange: (event) => updateDraft({ title: event.target.value }),
            onKeyDown: handleTitleKeyDown,
          }),
          h("textarea", {
            ref: bodyRef,
            className: "stw-body-input",
            value: draft.body,
            placeholder: translate("bodyPlaceholder"),
            "aria-label": translate("bodyPlaceholder"),
            maxLength: MAX_BODY_LENGTH,
            readOnly: submitting || newDraftBlocked,
            rows: 2,
            spellCheck: false,
            onChange: (event) => updateDraft({ body: event.target.value }),
          }),
          newDraftBlocked
            ? h(
                "p",
                { className: "stw-blocked-note", role: "status" },
                translate("atLimit"),
              )
            : null,
          h(
            "div",
            { className: "stw-controls" },
            h(
              "div",
              { className: "stw-colors", role: "group", "aria-label": translate("colorGroup") },
              PRESETS.map((preset) =>
                h(
                  "button",
                  {
                    key: preset.id,
                    type: "button",
                    className: "stw-swatch",
                    "aria-label": translate(preset.nameKey),
                    "aria-pressed": draft.color === preset.bg,
                    title: translate(preset.nameKey),
                    disabled: submitting || newDraftBlocked,
                    "data-stw-color": preset.id,
                    onClick: () => updateDraft({ color: preset.bg }),
                  },
                  h(SwatchIcon, { color: preset.bg, selected: draft.color === preset.bg }),
                ),
              ),
              h(
                "label",
                {
                  className: `stw-custom${isCustomColor ? " is-selected" : ""}`,
                  title: translate("customColor"),
                },
                h("input", {
                  type: "color",
                  value: draft.color,
                  disabled: submitting || newDraftBlocked,
                  "aria-label": translate("customColor"),
                  onChange: (event) => {
                    const normalized = normalizeHexColor(event.target.value);
                    if (normalized !== null) updateDraft({ color: normalized });
                  },
                }),
                h("span", {
                  className: "stw-custom-ring",
                  "aria-hidden": "true",
                  style: { clipPath: "circle(closest-side at 50% 50%)" },
                }),
                h("span", {
                  className: "stw-custom-visual",
                  "aria-hidden": "true",
                  style: { background: draft.color, clipPath: "circle(closest-side at 50% 50%)" },
                }),
                h("span", {
                  className: "stw-custom-selected",
                  "aria-hidden": "true",
                  style: { clipPath: "circle(closest-side at 50% 50%)" },
                }),
              ),
            ),
            h(
              "label",
              { className: "stw-tilt" },
              h(RotateIcon, { size: 16 }),
              h("span", { className: "stw-tilt-label" }, translate("tiltLabel")),
              h("input", {
                type: "range",
                min: MIN_TILT,
                max: MAX_TILT,
                step: TILT_STEP,
                value: draft.tilt,
                disabled: submitting || newDraftBlocked,
                "aria-label": translate("tiltLabel"),
                "aria-valuetext": formatTilt(draft.tilt),
                onChange: (event) => updateDraft({ tilt: Number(event.target.value) }),
              }),
              h("output", { className: "stw-tilt-value" }, formatTilt(draft.tilt)),
            ),
            h(
              "div",
              { className: "stw-actions" },
              showSaving
                ? h("span", { className: "stw-saving", role: "status" }, translate("saving"))
                : !confirmDelete
                  ? h("span", { className: "stw-shortcut" }, translate("shortcutHint"))
                  : null,
              confirmDelete
                ? h(
                    "div",
                    {
                      className: "stw-confirm",
                      role: "alertdialog",
                      "aria-labelledby": "stw-confirm-text",
                    },
                    h(
                      "span",
                      { id: "stw-confirm-text", className: "stw-confirm-text" },
                      translate("confirmDeleteText"),
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        ref: cancelConfirmRef,
                        className: "stw-text-btn",
                        disabled: submitting,
                        onClick: dismissDeleteConfirm,
                      },
                      translate("cancel"),
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        className: "stw-danger-btn",
                        disabled: submitting,
                        onClick: () => {
                          void handleConfirmDelete();
                        },
                      },
                      translate("delete"),
                    ),
                  )
                : h(
                    React.Fragment,
                    null,
                    draft.editingId !== null
                      ? h(
                          "button",
                          {
                            type: "button",
                            ref: deleteButtonRef,
                            className: "stw-text-btn stw-danger-text",
                            disabled: submitting,
                            onClick: () => {
                              restoreDeleteFocusRef.current = false;
                              setConfirmDelete(true);
                            },
                          },
                          translate("delete"),
                        )
                      : null,
                    draft.editingId !== null
                      ? h(
                          "button",
                          {
                            type: "button",
                            className: "stw-text-btn",
                            disabled: submitting,
                            onClick: handleCancel,
                          },
                          translate("cancel"),
                        )
                      : null,
                    draft.editingId === null && dirty
                      ? h(
                          "button",
                          {
                            type: "button",
                            className: "stw-text-btn",
                            disabled: submitting,
                            onClick: handleCancel,
                          },
                          translate("discardDraft"),
                        )
                      : null,
                    h(
                      "button",
                      {
                        type: "button",
                        className: "stw-primary",
                        disabled: saveDisabled,
                        onClick: () => {
                          void handleSaveClick();
                        },
                      },
                      h(draft.editingId === null ? PlusIcon : CheckIcon, { size: 17 }),
                      h("span", null, translate(draft.editingId === null ? "addButton" : "saveButton")),
                    ),
                  ),
            ),
          ),
        );

        const notes = [...snapshot.notes].sort(
          (a, b) => a.row - b.row || a.col - b.col || a.id.localeCompare(b.id),
        );
        const noteCards = notes.map((note) => {
          const editing = note.id === draft.editingId;
          return h(NoteCard, {
            key: note.id,
            note,
            notes,
            editing,
            preview: editing
              ? {
                  title: draft.title,
                  body: draft.body,
                  color: draft.color,
                  tilt: draft.tilt,
                }
              : null,
            boardRef,
            drag,
            setDrag,
            nowMs,
            translate,
            onEdit: handleSelectNote,
            onMove: handleMove,
            onMoveByKey: handleMoveByKey,
            onResizePick: handleResizePick,
            sizeMenuOpen: sizeMenuId === note.id,
            setSizeMenuId,
          });
        });

        let dropTarget = null;
        if (drag !== null && drag.target !== null) {
          const moving = notes.find((note) => note.id === drag.id);
          if (moving) {
            dropTarget = h(
              "div",
              {
                className: `stw-drop${drag.blocked ? " is-blocked" : ""}`,
                style: {
                  gridColumn: `${drag.target.col + 1} / span ${moving.w}`,
                  gridRow: `${drag.target.row + 1} / span ${moving.h}`,
                },
                "aria-hidden": "true",
              },
              drag.blocked
                ? h("span", { className: "stw-drop-label" }, translate("dropBlocked"))
                : null,
            );
          }
        }

        const board = h(
          "div",
          { className: "stw-board-scroll" },
          h(
            "div",
            {
              className: "stw-board-shell",
            },
            h(
              "div",
              {
                ref: boardRef,
                className: `stw-board${drag !== null ? " is-dragging" : ""}`,
                role: "group",
                "aria-label": interpolate(translate("boardLabel"), { n: notes.length }),
                "data-stw-board": "",
              },
              h(
                "div",
                { className: "stw-slots", "aria-hidden": "true" },
                Array.from({ length: GRID_COLUMNS * GRID_ROWS }, (_, index) =>
                  h("span", {
                    key: index,
                    className: "stw-slot",
                    style: { "--stw-slot-color": PRESETS[index % PRESETS.length].bg },
                  }),
                ),
              ),
              h("div", { className: "stw-cards", "data-stw-cards": "" }, dropTarget, noteCards),
            ),
          ),
        );

        body = h(React.Fragment, null, composer, board);
      }

      return h(
        "div",
        { className: "stw-page", "data-dsh-sticky-wall-panel": "" },
        h("style", { key: "style", "data-dsh-sticky-wall-style": "" }, STYLES),
        h(
          "div",
          { className: "stw-inner" },
          h(
            "div",
            { className: "stw-head" },
            h("h1", { className: "stw-title" }, translate("launcherLabel")),
            ready
              ? h(
                  "span",
                  {
                    className: "stw-count",
                    "aria-label": interpolate(translate("countAria"), {
                      n: snapshot.notes.length,
                      total: MAX_NOTES,
                    }),
                  },
                  countLabel,
                )
              : null,
          ),
          h(NoticeBanner, {
            notice: snapshot.notice,
            translate,
            onDismiss: () => controller.dismissNotice(),
          }),
          body,
          h("span", { id: "stw-move-hint", className: "stw-sr-only" }, translate("moveHint")),
          h(
            "div",
            { className: "stw-sr-only", role: "status", "aria-live": "polite" },
            liveMessage,
          ),
        ),
      );
    }

    /** Sidebar entry glyph; the sidebar owns the button and resolves the label. */
    function StickyNotesPanelIcon(props) {
      const size = finite(props?.size) ? props.size : 18;
      return h(WallIcon, { size });
    }

    //#endregion

    //#region styles

    const STYLES = `
.stw-page{box-sizing:border-box;height:100%;overflow-y:auto;overflow-x:hidden;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#16181d);font-family:"Segoe UI Variable Text","Segoe UI","Microsoft YaHei UI","Microsoft YaHei",system-ui,-apple-system,sans-serif;font-size:13px;line-height:1.5}
.stw-page *,.stw-page *::before,.stw-page *::after{box-sizing:border-box}
.stw-inner{display:flex;flex-direction:column;gap:16px;width:100%;max-width:1240px;margin:0 auto;padding:clamp(20px,3vw,36px) clamp(16px,3.2vw,40px) 48px}
.stw-head{display:flex;align-items:baseline;justify-content:space-between;gap:16px;min-height:28px}
.stw-title{margin:0;font-size:20px;font-weight:600;line-height:28px;letter-spacing:-.01em}
.stw-count{flex:none;color:var(--dsw-alias-label-secondary,#606873);font-size:12.5px;line-height:20px;font-variant-numeric:tabular-nums;white-space:nowrap}
.stw-sr-only{position:absolute!important;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;pointer-events:none}

.stw-notice{display:flex;align-items:center;gap:8px;min-height:38px;padding:7px 8px 7px 12px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-radius:12px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#16181d);font-size:12.5px;line-height:1.45}
.stw-notice>svg{flex:none;color:var(--dsw-alias-state-warn-primary,#9a6500)}
.stw-notice--error>svg{color:var(--dsw-alias-state-error-primary,#c53030)}
.stw-notice-text{flex:1 1 auto;min-width:0}
.stw-notice-dismiss{appearance:none;-webkit-appearance:none;flex:none;height:28px;margin:0;padding:0 9px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#606873);font-family:inherit;font-size:12px;font-weight:600;line-height:1;white-space:nowrap;cursor:pointer}
.stw-notice-dismiss:hover{background:color-mix(in srgb,currentColor 10%,transparent)}
.stw-notice-dismiss:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#2563eb);outline-offset:1px}

.stw-state{display:flex;align-items:center;gap:9px;padding:36px 2px;color:var(--dsw-alias-label-secondary,#606873);font-size:13px}
.stw-spinner{display:block;width:16px;height:16px;border:2px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-top-color:var(--dsw-alias-label-secondary,#606873);border-radius:50%;animation:stw-spin .8s linear infinite}
@keyframes stw-spin{to{transform:rotate(360deg)}}
.stw-load-error{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:11px;min-height:260px;padding:32px 24px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));border-radius:22px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#16181d);text-align:center}
.stw-load-error-icon{display:inline-flex;color:var(--dsw-alias-state-error-primary,#c53030)}
.stw-load-error-text{margin:0;font-size:14px;font-weight:600;line-height:22px}
.stw-retry{appearance:none;-webkit-appearance:none;height:34px;margin:0;padding:0 18px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-radius:999px;background:transparent;color:inherit;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
.stw-retry:hover{background:color-mix(in srgb,currentColor 9%,transparent)}
.stw-retry:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#2563eb);outline-offset:2px}

.stw-composer{position:relative;display:flex;flex-direction:column;gap:4px;padding:22px 24px 18px;border:1px solid var(--stw-border);border-radius:28px;background:var(--stw-bg);color:var(--stw-ink);box-shadow:0 16px 36px rgba(44,34,18,.12),0 2px 4px rgba(44,34,18,.06);transition:background-color .28s ease,color .22s ease,border-color .22s ease}
.stw-title-input,.stw-body-input{appearance:none;-webkit-appearance:none;display:block;width:100%;margin:0;border:0;outline:0;background:transparent;color:var(--stw-ink);font-family:inherit;caret-color:var(--stw-ink)}
.stw-title-input{padding:2px;border-radius:6px;font-size:14px;font-weight:650;line-height:24px;letter-spacing:.01em}
.stw-title-input::placeholder,.stw-body-input::placeholder{color:var(--stw-ink-faint);opacity:1}
.stw-body-input{min-height:84px;max-height:220px;padding:2px;border-radius:10px;resize:none;overflow-y:auto;font-size:clamp(19px,2.05vw,25px);font-weight:550;line-height:1.48;letter-spacing:-.01em;scrollbar-width:thin}
.stw-title-input:focus-visible,.stw-body-input:focus-visible{outline:2px solid var(--stw-ink);outline-offset:3px}
.stw-title-input[readonly],.stw-body-input[readonly]{cursor:default}
.stw-blocked-note{margin:2px 2px 0;color:var(--stw-danger);font-size:12px;font-weight:600;line-height:1.5}
.stw-controls{display:flex;align-items:center;flex-wrap:wrap;gap:10px 14px;margin-top:2px}
.stw-colors{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.stw-swatch{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;margin:0;padding:0;border:0;border-radius:50%;background:transparent;color:var(--stw-ink);cursor:pointer;transition:transform .16s ease}
.stw-swatch>svg{display:block;flex:none;pointer-events:none}
.stw-swatch:hover:not(:disabled){transform:translateY(-2px)}
.stw-swatch:focus-visible{outline:2px solid var(--stw-ink);outline-offset:5px}
.stw-swatch:disabled{opacity:.48;cursor:default}
.stw-custom{position:relative;flex:none;width:28px;height:28px;cursor:pointer}
.stw-custom:focus-within{outline:2px solid var(--stw-ink);outline-offset:4px}
.stw-custom input{position:absolute;inset:0;width:100%;height:100%;margin:0;padding:0;border:0;opacity:0;cursor:pointer}
.stw-custom input:disabled{cursor:default}
.stw-custom:has(input:disabled){opacity:.48;cursor:default}
.stw-custom-ring{position:absolute;inset:0;display:block;border-radius:50%;background:conic-gradient(#f25f5c,#f6c343,#63c98a,#3d9df6,#9a6bf2,#ec6aa8,#f25f5c);pointer-events:none}
.stw-custom-visual{position:absolute;inset:4px;display:block;border:1px solid color-mix(in srgb,var(--stw-ink) 16%,transparent);border-radius:50%;background:var(--stw-bg);pointer-events:none}
.stw-custom-selected{position:absolute;inset:-4px;display:none;border:2px solid var(--stw-ink);border-radius:50%;pointer-events:none}
.stw-custom.is-selected .stw-custom-selected{display:block}
.stw-tilt{display:inline-flex;align-items:center;gap:6px;min-height:28px;color:var(--stw-ink)}
.stw-tilt>svg{flex:none}
.stw-tilt-label{font-size:12px;font-weight:600;line-height:18px;white-space:nowrap}
.stw-tilt input[type="range"]{width:92px;height:20px;margin:0;accent-color:var(--stw-ink);cursor:pointer}
.stw-tilt input[type="range"]:focus-visible{outline:2px solid var(--stw-ink);outline-offset:3px;border-radius:4px}
.stw-tilt input[type="range"]:disabled{cursor:default;opacity:.5}
.stw-tilt-value{min-width:40px;font-size:12px;font-weight:550;line-height:18px;font-variant-numeric:tabular-nums;white-space:nowrap}
.stw-actions{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:6px;margin-left:auto}
.stw-shortcut,.stw-saving{margin-right:2px;color:var(--stw-ink-faint);font-size:12px;line-height:18px;white-space:nowrap}
.stw-primary{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:8px;height:42px;margin:0;padding:0 20px;border:0;border-radius:999px;background:var(--stw-ink);color:var(--stw-bg);box-shadow:0 4px 12px rgba(44,34,18,.16);font:inherit;font-size:13.5px;font-weight:650;line-height:1;white-space:nowrap;cursor:pointer;transition:transform .15s ease,box-shadow .15s ease,opacity .15s ease}
.stw-primary>svg{flex:none}
.stw-primary:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 7px 16px rgba(44,34,18,.2)}
.stw-primary:active:not(:disabled){transform:translateY(0) scale(.98)}
.stw-primary:disabled{opacity:.42;cursor:default;box-shadow:none}
.stw-primary:focus-visible{outline:2px solid var(--stw-ink);outline-offset:3px}
.stw-text-btn{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;height:34px;margin:0;padding:0 9px;border:0;border-radius:9px;background:transparent;color:var(--stw-ink);font:inherit;font-size:12.5px;font-weight:600;line-height:1;white-space:nowrap;cursor:pointer;transition:background-color .15s ease}
.stw-text-btn:hover:not(:disabled){background:var(--stw-hover)}
.stw-text-btn:active:not(:disabled){background:var(--stw-active)}
.stw-text-btn:disabled{opacity:.45;cursor:default}
.stw-text-btn:focus-visible,.stw-danger-btn:focus-visible{outline:2px solid var(--stw-ink);outline-offset:2px}
.stw-danger-text{color:var(--stw-danger)}
.stw-danger-text:hover:not(:disabled){background:color-mix(in srgb,var(--stw-danger) 12%,transparent)}
.stw-confirm{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:6px}
.stw-confirm-text{margin-right:2px;font-size:12.5px;font-weight:600;line-height:20px}
.stw-danger-btn{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;height:34px;margin:0;padding:0 13px;border:1px solid currentColor;border-radius:999px;background:transparent;color:var(--stw-danger);font:inherit;font-size:12.5px;font-weight:650;line-height:1;white-space:nowrap;cursor:pointer}
.stw-danger-btn:hover:not(:disabled){background:color-mix(in srgb,var(--stw-danger) 11%,transparent)}
.stw-danger-btn:disabled{opacity:.45;cursor:default}

.stw-board-scroll{overflow-x:auto;overflow-y:hidden;padding:8px 8px 22px;margin:-8px -8px -22px;scrollbar-width:thin;overscroll-behavior-x:contain}
.stw-board-shell{position:relative;width:100%;min-width:780px;container-type:inline-size}
.stw-board{--stw-gap:20px;--stw-row:clamp(162px,17.5cqw,170px);position:relative;width:100%;height:calc(var(--stw-row) + var(--stw-row) + var(--stw-row) + var(--stw-row) + var(--stw-gap) + var(--stw-gap) + var(--stw-gap));}
.stw-slots,.stw-cards{position:absolute;inset:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-template-rows:repeat(4,var(--stw-row));gap:var(--stw-gap)}
.stw-slots{pointer-events:none}
.stw-slot{min-width:0;min-height:0;border:1.5px dashed color-mix(in srgb,var(--dsw-alias-border-l2,rgba(128,128,128,.32)) 78%,transparent);border-radius:22px;background:color-mix(in srgb,var(--stw-slot-color,#f2ebd9) 24%,var(--dsw-alias-bg-base,#fff))}
.stw-cards{pointer-events:none}
.stw-cell{position:relative;min-width:0;min-height:0;pointer-events:auto}
.stw-cell:hover{z-index:3}
.stw-cell:focus-within{z-index:5}
.stw-cell:has(.stw-card.is-editing){z-index:6}
.stw-cell.has-menu{z-index:14}
.stw-cell.is-drag-source{z-index:12}
.stw-board.is-dragging{user-select:none;-webkit-user-select:none}
.stw-board.is-dragging .stw-cell:not(.is-drag-source) .stw-card{transform:rotate(var(--stw-tilt));box-shadow:var(--stw-shadow)}
.stw-board.is-dragging .stw-cell:not(.is-drag-source) .stw-card-main{cursor:default}

.stw-card{position:relative;width:100%;height:100%;min-width:0;min-height:0;border-radius:22px;transform:rotate(var(--stw-tilt,0deg));transform-origin:50% 50%;transition:transform .24s cubic-bezier(.22,1,.36,1)}
.stw-card:hover{transform:translateY(-4px) rotate(0deg) scale(1.015);z-index:2}
.stw-card.is-editing,.stw-card.is-editing:hover{transform:translateY(-2px) rotate(var(--stw-tilt,0deg)) scale(1.015);z-index:2}
.stw-card.is-dragging,.stw-card.is-dragging:hover{transform:translate3d(var(--stw-dx,0px),var(--stw-dy,0px),0) rotate(var(--stw-tilt,0deg)) scale(1.04);transition:none;z-index:3}
.stw-card-main{appearance:none;-webkit-appearance:none;position:relative;display:flex;flex-direction:column;align-items:stretch;gap:8px;width:100%;height:100%;margin:0;padding:18px 18px 14px;overflow:hidden;border:1px solid var(--stw-border);border-radius:22px;background:var(--stw-bg);color:var(--stw-ink);box-shadow:var(--stw-shadow);font:inherit;text-align:left;cursor:grab;touch-action:pan-y;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;transition:box-shadow .22s ease,border-color .22s ease,background-color .25s ease,color .25s ease}
.stw-card:hover .stw-card-main{box-shadow:var(--stw-shadow-lift)}
.stw-card.is-editing .stw-card-main{border-color:var(--stw-ink);box-shadow:var(--stw-shadow-lift),0 0 0 2px var(--stw-ink)}
.stw-card.is-dragging .stw-card-main{cursor:grabbing;box-shadow:var(--stw-shadow-lift)}
.stw-card-main:focus-visible{outline:2px solid var(--stw-ink);outline-offset:3px}
.stw-card-title{flex:none;display:block;padding-right:30px;overflow:hidden;color:var(--stw-ink-faint);font-size:12.5px;font-weight:650;line-height:18px;letter-spacing:.015em;white-space:nowrap;text-overflow:ellipsis}
.stw-card-body{flex:1 1 auto;min-height:0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;line-clamp:3;overflow:hidden;font-size:17px;font-weight:600;line-height:1.48;letter-spacing:-.005em;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}
.stw-card-body.is-placeholder{color:var(--stw-ink-faint);font-weight:500}
.stw-card-foot{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;color:var(--stw-ink-faint);font-size:11.5px;font-weight:500;line-height:18px}
.stw-card-foot>svg{flex:none;display:block;opacity:.92}
.stw-card-time{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.stw-card[data-stw-w="2"] .stw-card-body{font-size:19px;-webkit-line-clamp:2;line-clamp:2}
.stw-card[data-stw-h="2"] .stw-card-main{padding:20px 18px 16px}
.stw-card[data-stw-h="2"] .stw-card-body{font-size:20px;-webkit-line-clamp:6;line-clamp:6}
.stw-card[data-stw-w="2"][data-stw-h="2"] .stw-card-main{padding:24px 26px 20px;gap:12px}
.stw-card[data-stw-w="2"][data-stw-h="2"] .stw-card-title{font-size:13.5px;line-height:20px}
.stw-card[data-stw-w="2"][data-stw-h="2"] .stw-card-body{font-size:24px;-webkit-line-clamp:4;line-clamp:4}
.stw-card[data-stw-w="2"][data-stw-h="2"] .stw-card-foot{font-size:12px}
.stw-ripple{position:absolute;inset:0;border-radius:22px;background:var(--stw-ink);opacity:0;pointer-events:none;animation:stw-ripple .36s ease-out}
@keyframes stw-ripple{0%{opacity:.14;transform:scale(.93)}100%{opacity:0;transform:scale(1.04)}}
.stw-card-resize{appearance:none;-webkit-appearance:none;position:absolute;top:8px;right:8px;z-index:2;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;margin:0;padding:0;border:0;border-radius:8px;background:transparent;color:var(--stw-ink-faint);cursor:pointer;transition:background-color .16s ease,color .16s ease}
.stw-card:hover .stw-card-resize,.stw-card:focus-within .stw-card-resize,.stw-card-resize[aria-expanded="true"]{color:var(--stw-ink);background:color-mix(in srgb,var(--stw-bg) 70%,transparent)}
.stw-card-resize:hover{background:var(--stw-active);color:var(--stw-ink)}
.stw-card-resize:focus-visible{opacity:1;outline:2px solid var(--stw-ink);outline-offset:2px}
.stw-card-resize>svg{display:block;pointer-events:none}
.stw-size-menu{position:absolute;top:40px;right:4px;z-index:20;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;width:166px;padding:6px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-radius:14px;background:var(--dsw-alias-bg-overlay,#fff);color:var(--dsw-alias-label-primary,#16181d);box-shadow:0 12px 28px rgba(0,0,0,.18);font-family:inherit}
.stw-size-option{appearance:none;-webkit-appearance:none;display:flex;align-items:center;gap:7px;height:34px;margin:0;padding:0 8px;border:0;border-radius:9px;background:transparent;color:inherit;font:inherit;font-size:12px;font-weight:550;line-height:1;white-space:nowrap;cursor:pointer}
.stw-size-option>svg{flex:none;display:block}
.stw-size-option:hover:not(.is-unavailable){background:color-mix(in srgb,currentColor 10%,transparent)}
.stw-size-option[aria-pressed="true"]{background:color-mix(in srgb,currentColor 14%,transparent);font-weight:650}
.stw-size-option.is-unavailable{opacity:.4}
.stw-size-option:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#2563eb);outline-offset:-1px}
.stw-drop{display:flex;align-items:center;justify-content:center;min-width:0;min-height:0;z-index:8;border:2px dashed var(--dsw-alias-brand-primary,#2563eb);border-radius:22px;background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2563eb) 10%,transparent);pointer-events:none}
.stw-drop.is-blocked{border-color:var(--dsw-alias-state-error-primary,#c53030);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#c53030) 10%,transparent)}
.stw-drop-label{padding:4px 10px;border-radius:999px;background:var(--dsw-alias-bg-overlay,#fff);color:var(--dsw-alias-state-error-primary,#c53030);box-shadow:0 2px 8px rgba(0,0,0,.12);font-size:12px;font-weight:650;line-height:1.2;white-space:nowrap}
@media (max-width:760px){
  .stw-inner{padding:18px 14px 34px;gap:14px}
  .stw-composer{padding:18px 18px 16px;border-radius:24px}
  .stw-shortcut{display:none}
  .stw-actions{margin-left:0;width:100%}
  .stw-body-input{min-height:76px;font-size:19px}
}
@media (prefers-reduced-motion:reduce){
  .stw-composer,.stw-swatch,.stw-primary,.stw-text-btn,.stw-card,.stw-card-main,.stw-card-resize,.stw-drop,.stw-spinner,.stw-ripple,.stw-size-option{transition:none;animation:none}
  .stw-card:hover,.stw-card.is-editing,.stw-card.is-editing:hover{transform:rotate(var(--stw-tilt,0deg))}
  .stw-ripple{display:none}
}
`;

    //#endregion

    //#region plugin

    const inject = ["slots", "locale"];

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "sticky-wall: dictionaries");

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
        void controller.start();
        return () => controller.dispose();
      }, "sticky-wall: controller");

      ctx.slots.inject("main", () =>
        ctx.slots.register(
          {
            name: "main",
            key: PANEL_ID,
            locale: NS,
            inject: () => ({ controller }),
          },
          StickyWallPanel,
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
        GRID_COLUMNS,
        GRID_ROWS,
        MAX_NOTES,
        MAX_TITLE_LENGTH,
        MAX_BODY_LENGTH,
        GRID_GAP,
        MIN_TILT,
        MAX_TILT,
        TILT_STEP,
        DEFAULT_COLOR,
        DEFAULT_TILTS,
        PRESETS,
        zh,
        en,
        translatorFor,
        interpolate,
        normalizeHexColor,
        normalizeClientNote,
        normalizeSnapshot,
        themeForColor,
        contrastRatio,
        softenInk,
        rectFits,
        rectsOverlap,
        findFreeCell,
        solvePlacement,
        solveResize,
        changedNotes,
        defaultTiltForIndex,
        formatTilt,
        formatRelativeTime,
        createController,
        NoticeBanner,
        SizeMenu,
        NoteCard,
        StickyWallPanel,
        StickyNotesPanelIcon,
      },
    };
  },
});
