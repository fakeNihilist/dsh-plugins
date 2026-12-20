/**
 * Browser half of the merged theme plugin.
 *
 * The bundle owns the Web GUI's color experience in one lifecycle:
 *
 * 1. Eye-care palette. `ctx.theme.overrideTokens` stacks one partial token
 *    layer with both light and dark values over whatever theme is active: the
 *    neutral blue-grey dark surfaces become a faintly moss-tinted near-black
 *    (#161a15) under warm cream text (#e8e4d6), and blue accents drop to muted
 *    celadon (#86b8a2). The light palette gets the same treatment with warm
 *    off-white paper surfaces. The layer follows the user's `light` / `dark` /
 *    `system` preference and the OS scheme flip without any state of its own.
 * 2. Light/dark quick switch. One additive sidebar footer action reads the
 *    resolved scheme from `ctx.theme.getTheme()` and writes the opposite fixed
 *    preference through `ctx.theme.setTheme(id)` — the theme service's only
 *    preference entry. The button is drawn with `--dsw-*` tokens, so it follows
 *    whichever theme or palette layer is active, and it subscribes to
 *    `theme/change` so its icon and label track later switches.
 *
 * Why `overrideTokens` instead of `register`: a registered third-party theme id
 * is an in-process extension that does not cross the built-in settings schema
 * in this release — the Appearance row only offers light / dark / system, so a
 * registered theme could never be selected. `ctx.theme.overrideTokens` stacks a
 * partial token layer over whatever theme is active. Disabling or removing the
 * plugin removes the layer and the button together and restores the built-in
 * palette; the palette never writes the durable preference.
 *
 * Only `--dsw-*` tokens that carry color are overridden. Radii, shadows,
 * typography scales, mask/overlay alphas, and menu blur keep their shipped
 * values, so layout and elevation behavior are untouched.
 */

window.__ModuleLoader__.load({
  id: "dsh-plugin-theme",
  factory(require) {
    const React = require("react");
    const h = React.createElement;

    /** Locale namespace owned by this plugin's UI. */
    const NS = "theme";

    /** Layer identity; also the package id the Host serves and the browser loads. */
    const SOURCE = "dsh-plugin-theme";

    //#region locale

    /** Simplified Chinese dictionary (the key-set source of truth). */
    const zh = {
      switchToLight: "切换到浅色",
      switchToDark: "切换到深色",
      light: "浅色",
      dark: "深色",
      eyeCare: "护眼",
      turnOnEyeCare: "开启护眼",
      turnOffEyeCare: "关闭护眼",
    };

    /** English dictionary, checked complete against the zh key set. */
    const en = {
      switchToLight: "Switch to light",
      switchToDark: "Switch to dark",
      light: "Light",
      dark: "Dark",
      eyeCare: "Eye care",
      turnOnEyeCare: "Turn on eye care",
      turnOffEyeCare: "Turn off eye care",
    };

    //#endregion

    //#region toggle logic

    /**
     * The fixed preference a click should switch to.
     *
     * @param {"light" | "dark"} colorScheme - current resolved scheme.
     * @returns {"light" | "dark"} the opposite scheme.
     */
    function nextPreference(colorScheme) {
      return colorScheme === "dark" ? "light" : "dark";
    }

    //#endregion

    //#region eye-care preference

    /** Browser-local key for the eye-care layer switch. Enabled by default. */
    const EYE_CARE_KEY = "dsh-plugin-theme:eye-care";

    /**
     * Read the stored eye-care switch. Only the explicit `"off"` value turns the
     * palette off; a missing key, a storage error, or an unknown value keeps the
     * previous behavior (eye-care on).
     *
     * @param {object} [storageWindow] - the page window that owns localStorage.
     * @returns {boolean} whether the palette layer should be applied.
     */
    function readEyeCare(storageWindow) {
      try {
        return storageWindow?.localStorage?.getItem(EYE_CARE_KEY) !== "off";
      } catch {
        return true;
      }
    }

    /**
     * Persist the eye-care switch. A storage failure must not break the
     * in-page toggle, so it is deliberately ignored.
     *
     * @param {object} [storageWindow] - the page window that owns localStorage.
     * @param {boolean} enabled - the new switch value.
     */
    function writeEyeCare(storageWindow, enabled) {
      try {
        storageWindow?.localStorage?.setItem(EYE_CARE_KEY, enabled ? "on" : "off");
      } catch {
        // The switch still works for this page when storage is unavailable.
      }
    }

    //#endregion

    //#region icons

    /** Sun outline: the target when the page is dark. */
    function SunIcon() {
      return h(
        "svg",
        {
          viewBox: "0 0 16 16",
          width: 16,
          height: 16,
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.4,
          strokeLinecap: "round",
          "aria-hidden": true,
          focusable: "false",
        },
        h("circle", { cx: 8, cy: 8, r: 3.1 }),
        h("path", { d: "M8 1.4v1.7M8 12.9v1.7M1.4 8h1.7M12.9 8h1.7" }),
        h("path", { d: "M3.35 3.35l1.2 1.2M11.45 11.45l1.2 1.2M12.65 3.35l-1.2 1.2M4.55 11.45l-1.2 1.2" }),
      );
    }

    /** Crescent moon: the target when the page is light. */
    function MoonIcon() {
      return h(
        "svg",
        {
          viewBox: "0 0 16 16",
          width: 16,
          height: 16,
          fill: "currentColor",
          "aria-hidden": true,
          focusable: "false",
        },
        h("path", {
          d: "M10.6 1.9a6.3 6.3 0 1 0 3.5 11.5 6.9 6.9 0 0 1-3.5-11.5Z",
        }),
      );
    }

    /** Eye outline; a slash marks the eye-care layer as switched off. */
    function EyeIcon(props) {
      const off = props?.off === true;
      return h(
        "svg",
        {
          viewBox: "0 0 16 16",
          width: 16,
          height: 16,
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.4,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": true,
          focusable: "false",
        },
        h("path", { d: "M1.4 8c1.5-2.6 3.9-4 6.6-4s5.1 1.4 6.6 4c-1.5 2.6-3.9 4-6.6 4S2.9 10.6 1.4 8Z" }),
        h("circle", { cx: 8, cy: 8, r: 2.5 }),
        off ? h("path", { d: "M2.6 13.4l10.8-10.8" }) : null,
      );
    }

    //#endregion

    //#region palette

    /**
     * Color overrides as `[light, dark]` pairs.
     *
     * Dark values are the primary design: a very low-saturation moss-black base
     * (green channel a few points above red and blue) under cream text, with
     * celadon accents. Light values are warm paper (#f5f3e8) with the same
     * accents darkened for contrast. Alpha borders are warm white / warm black
     * at the shipped alpha steps, so hairlines keep their intended weight.
     */
    const COLORS = {
      //#region base surfaces
      "--dsw-alias-bg-base": ["#f5f3e8", "#161a15"],
      "--dsw-alias-bg-document-preview": ["#ecebe0", "#161a15"],
      "--dsw-alias-bg-layer-1": ["#fcfbf5", "#1e231d"],
      "--dsw-alias-bg-layer-2": ["#fcfbf5", "#262c25"],
      "--dsw-alias-bg-layer-3": ["#fcfbf5", "#2e352c"],
      "--dsw-alias-bg-module-platform": ["#efede2", "#2e352c"],
      "--dsw-alias-bg-multi-select": ["#efede2", "#1d221c"],
      "--dsw-alias-bg-overlay": ["#e7e4d6", "#5c655a"],
      "--dsw-alias-bg-skeleton": ["#0000000a", "#e8e4d614"],
      "--dsw-specific-sidebar-fill": ["#f6f4ea", "#131712"],
      //#endregion

      //#region borders
      "--dsw-alias-border-inverted": ["#0000", "#e8e4d60f"],
      "--dsw-alias-border-inverted2": ["#0000", "#e8e4d614"],
      "--dsw-alias-border-l1": ["#2b322710", "#e8e4d614"],
      "--dsw-alias-border-l2": ["#2b32271a", "#e8e4d624"],
      "--dsw-alias-border-l2-darkmode-thin": ["#2b32271a", "#e8e4d614"],
      "--dsw-alias-border-l3": ["#2b32271f", "#e8e4d633"],
      "--dsw-alias-border-l4": ["#2b322729", "#e8e4d647"],
      //#endregion

      //#region labels
      "--dsw-alias-label-primary": ["#2a3027", "#e8e4d6"],
      "--dsw-alias-label-primary-bluish": ["#1f3a2c", "#e8e4d6"],
      "--dsw-alias-label-primary-dimmed": ["#21261f", "#d9d6c7"],
      "--dsw-alias-label-primary-foreground": ["#fcfbf5", "#12150f"],
      "--dsw-alias-label-primary-inverted": ["#fcfbf5", "#2e352c"],
      "--dsw-alias-label-secondary": ["#5c6355", "#bdb9ab"],
      "--dsw-alias-label-tertiary": ["#7d8476", "#9a9788"],
      "--dsw-alias-label-caption": ["#a4a99c", "#7c7a6e"],
      "--dsw-alias-label-dimmed": ["#e6e3d7", "#3d463a"],
      "--dsw-alias-label-document-preview": ["#5c6355", "#bdb9ab"],
      "--dsw-alias-label-shimmer": [
        "color-mix(in srgb, #2a3027 30%, transparent)",
        "color-mix(in srgb, #e8e4d6 45%, transparent)",
      ],
      "--dsw-alias-label-deep-diving": [
        "color-mix(in srgb, #3d7a62 70%, #14301f)",
        "color-mix(in srgb, #86b8a2 55%, #9a9788)",
      ],
      "--dsw-alias-label-deep-diving-shimmer": [
        "color-mix(in srgb, #3d7a62 30%, #14301f)",
        "color-mix(in srgb, #b5d9c8 65%, #86b8a2)",
      ],
      "--dsw-alias-link": ["#3d7a62", "#9ac7b4"],
      //#endregion

      //#region brand and buttons
      "--dsw-alias-brand-primary": ["#2a3027", "#e8e4d6"],
      "--dsw-alias-brand-primary-invert": ["#2a3027", "#e8e4d6"],
      "--dsw-alias-brand-primary-new-colorprimary-new-color": ["#3d7a62", "#86b8a2"],
      "--dsw-alias-brand-text": ["#2a3027", "#e8e4d6"],
      "--dsw-alias-button-contrast-fill": ["#5c6355", "#e8e4d6"],
      "--dsw-alias-button-elevated-fill": ["#fcfbf5", "#3d463a"],
      "--dsw-alias-button-floating-fill": ["#fcfbf5", "#2e352c"],
      "--dsw-alias-button-floating-hover": ["#f2efe3", "#364034"],
      "--dsw-alias-button-ghost-active-border": ["#9ba192", "#9a9788"],
      "--dsw-alias-button-ghost-active-fill": ["#e9e6d8", "#3d463a"],
      "--dsw-alias-button-ghost-active-hover": ["#e3dfd0", "#5c655a"],
      "--dsw-alias-button-info-fill": ["#3d7a62", "#8fb8a8"],
      "--dsw-alias-button-info-hover": ["#5d9a80", "#739b8b"],
      "--dsw-alias-button-primary-dimmed": ["#e9e6d8", "#3d463a"],
      "--dsw-alias-button-primary-fill": ["#2a3027", "#e8e4d6"],
      "--dsw-alias-button-primary-hover": ["#3d463a", "#d9d4c2"],
      "--dsw-alias-button-tool-bar-fill": ["#706e6480", "#5c655a80"],
      "--dsw-alias-button-tool-bar-fill-invisible": ["#1f1f1f5c", "#1c211a5c"],
      "--dsw-alias-button-tool-bar-hover": ["#706e6499", "#5c655a99"],
      //#endregion

      //#region interaction layers
      "--dsw-alias-interactive-bg-active": ["#2a30271a", "#e8e4d624"],
      "--dsw-alias-interactive-bg-hover": ["#2a30270f", "#e8e4d614"],
      "--dsw-alias-interactive-bg-hover-accent": ["#2a302724", "#e8e4d63d"],
      "--dsw-alias-interactive-bg-hover-danger": ["#c14a3a0d", "#d97b6a26"],
      "--dsw-alias-interactive-bg-hover-solid": ["#f2efe3", "#2e352c"],
      "--dsw-alias-turn-trigger-bg": ["#fbf9f0", "#e8e4d614"],
      "--dsw-alias-turn-trigger-bg-hover": ["#f0ede0", "#e8e4d624"],
      //#endregion

      //#region states
      "--dsw-alias-state-business-primary": ["#3d7a62", "#86b8a2"],
      "--dsw-alias-state-business-tertiary": ["#e2efe8", "#33473d"],
      "--dsw-alias-state-error-primary": ["#c14a3a", "#d97b6a"],
      "--dsw-alias-state-error-secondary": ["#d97b6a", "#e09484"],
      "--dsw-alias-state-success-primary": ["#2f8a4c", "#7fbf8e"],
      "--dsw-alias-state-success-secondary": ["#4ea86c", "#93d3a1"],
      "--dsw-alias-state-success-tertiary": ["#e4f3e8", "#2a4433"],
      "--dsw-alias-state-warn-label": ["#b9771f", "#d9a45c"],
      "--dsw-alias-state-warn-primary": ["#d38f2d", "#d9a45c"],
      "--dsw-alias-state-warn-secondary": ["#dfa548", "#e5b674"],
      "--dsw-alias-state-warn-tertiary": ["#f8efdc", "#332d22"],
      "--dsw-alias-state-idle-primary": ["#d9d6c8", "#5c655a"],
      "--dsw-alias-bg-document-selection": [
        "color-mix(in srgb, #3d7a62 35%, transparent)",
        "color-mix(in srgb, #86b8a2 40%, transparent)",
      ],
      //#endregion

      //#region scrollbars
      "--dsw-alias-scrollbar-bg-l1": ["#dcd9ca", "#3a4437"],
      "--dsw-alias-scrollbar-bg-l2": ["#dcd9ca", "#5c655a"],
      "--dsw-alias-scrollbar-hover-l1": ["#c9c5b4", "#4a5545"],
      "--dsw-alias-scrollbar-hover-l2": ["#c9c5b4", "#6a7566"],
      //#endregion

      //#region markdown and diffs
      "--dsw-alias-markdown-citation": ["#e9e6d8", "#2e352c"],
      "--dsw-alias-markdown-code-block": ["#f2efe3", "#141813"],
      "--dsw-alias-markdown-code-block-banner": ["#f2efe3", "#262c25"],
      "--dsw-alias-markdown-code-segment-selected": ["#fcfbf5", "#2e352c"],
      "--dsw-alias-markdown-code-segment-unselected": ["#f0ede0", "#141813"],
      "--dsw-alias-markdown-inline-code": ["#f0ede0", "#262c25"],
      "--dsw-alias-markdown-placeholder": ["#efede2", "#262c25"],
      "--dsw-alias-markdown-tag": ["#e9e6d8", "#262c25"],
      "--dsw-alias-code-diff-added": ["#2f8a4c14", "#7fbf8e1f"],
      "--dsw-alias-code-diff-deleted": ["#c14a3a14", "#e08a741f"],
      "--dsw-alias-file-diff-added-bg": ["#e7f2e6", "#1f2e20"],
      "--dsw-alias-file-diff-added-gutter": ["#eef7ee", "#182417"],
      "--dsw-alias-file-diff-added-marker": ["#2f8a4c", "#7fbf8e"],
      "--dsw-alias-file-diff-deleted-bg": ["#f8e8e2", "#35211d"],
      "--dsw-alias-file-diff-deleted-gutter": ["#fbeee9", "#241612"],
      "--dsw-alias-file-diff-deleted-marker": ["#b03a2c", "#e08a74"],
      //#endregion

      //#region menus, surfaces, and small controls
      "--dsw-menu-surface-fill": ["#f6f4ea94", "#3d463a73"],
      "--dsw-specific-menu": ["#f6f4ea94", "#3d463a73"],
      "--dsw-alias-menu-group-header-fill": ["#f6f4eaf0", "#2b3227f0"],
      "--dsw-alias-menu-icon": ["#2e352c", "#d9d6c7"],
      "--dsw-specific-bubble": ["#eaf0e6", "#262c25"],
      "--dsw-specific-bubble-highlight": ["#d8e6da", "#3d463a"],
      "--dsw-specific-input-major": ["#fcfbf5", "#262c25"],
      "--dsw-specific-login-input": ["#f6f4ea", "#131712"],
      "--dsw-specific-selector": ["#efede2", "#2e352c"],
      "--dsw-specific-sidebar-nav-item-active": ["#e9e6d8", "#36402f"],
      "--dsw-specific-sidebar-nav-item-active-accent": ["#e2efe8", "#2e352c"],
      "--dsw-specific-sidebar-nav-item-hover": ["#f0ede0", "#262c25"],
      "--dsw-specific-tip": ["#efede2", "#2e352c"],
      "--dsw-alias-settings-card-fill": ["#fcfbf5", "#262c25"],
      "--dsw-alias-settings-card-stroke": ["#2b322729", "#e8e4d647"],
      "--dsw-alias-onboarding-accent": ["#3d7a62", "#7fb39c"],
      "--dsw-alias-onboarding-card-fill": [
        "color-mix(in srgb, #fcfbf5 80%, transparent)",
        "color-mix(in srgb, #262c25 80%, transparent)",
      ],
      "--dsw-alias-onboarding-checkbox-border": [
        "color-mix(in srgb, #2a3027 20%, transparent)",
        "#e8e4d624",
      ],
      "--dsw-alias-onboarding-secondary-fill": ["#fcfbf5", "#444d41"],
      "--dsw-alias-switch-thumb": ["#fcfbf5", "#bdb9ab"],
      "--dsw-alias-toast-bg": ["#2e352c", "#3d463a"],
      "--dsw-alias-toast-label": ["#fcfbf5", "#e8e4d6"],
      "--dsw-alias-tooltip-bg": ["#2e352c", "#3d463a"],
      "--dsw-alias-tooltip-key-bg": [
        "color-mix(in srgb, #2e352c, #fcfbf5 18%)",
        "color-mix(in srgb, #3d463a, #e8e4d6 18%)",
      ],
      //#endregion
    };

    /** Expand the pair table into the service's `{ light, dark }` shape once. */
    const tokens = Object.fromEntries(
      Object.entries(COLORS).map(([name, [light, dark]]) => [name, { light, dark }]),
    );

    //#endregion

    //#region component

    /**
     * First footer action: turns the eye-care palette layer on or off. It is
     * independent of the light/dark preference — disabling it returns to the
     * built-in palette for the scheme that is currently active.
     *
     * @param {object} props - owner props (`wide`) plus the inject face.
     */
    function EyeCareToggle(props) {
      const { wide, t, getEyeCare, setEyeCare, subscribeEyeCare } = props;
      const translate = typeof t === "function" ? t : (key) => en[key] ?? key;
      const [enabled, setEnabled] = React.useState(getEyeCare);
      React.useEffect(() => subscribeEyeCare(setEnabled), [subscribeEyeCare]);
      const [hovered, setHovered] = React.useState(false);
      const title = translate(enabled ? "turnOffEyeCare" : "turnOnEyeCare");

      return h(
        "button",
        {
          type: "button",
          className: "dsh-theme-eye-care",
          "data-enabled": enabled ? "true" : "false",
          "aria-label": translate("eyeCare"),
          "aria-pressed": enabled,
          title,
          onClick: () => setEyeCare(!enabled),
          onMouseEnter: () => setHovered(true),
          onMouseLeave: () => setHovered(false),
          style: {
            boxSizing: "border-box",
            display: "flex",
            alignItems: "center",
            justifyContent: wide === false ? "center" : "flex-start",
            gap: 8,
            width: wide === false ? 28 : "auto",
            flex: wide === false ? "none" : "1 1 0",
            minWidth: 0,
            height: 28,
            padding: wide === false ? 0 : "0 8px",
            border: "none",
            borderRadius: 8,
            background: hovered ? "var(--dsw-alias-interactive-bg-hover)" : "transparent",
            color: "var(--dsw-alias-label-secondary)",
            cursor: "pointer",
            fontFamily: "inherit",
            fontSize: 13,
            lineHeight: "20px",
            fontWeight: 400,
            transition: "background-color .12s",
          },
        },
        h(EyeIcon, { off: !enabled }),
        wide === false
          ? null
          : h(
              "span",
              {
                style: {
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                },
              },
              translate("eyeCare"),
            ),
      );
    }

    /**
     * Second footer action: a single button that flips the saved theme
     * preference.
     *
     * @param {object} props - owner props (`wide`) plus the inject face.
     */
    function ThemeToggle(props) {
      const { wide, t, getTheme, setTheme, subscribeTheme } = props;
      const translate = typeof t === "function" ? t : (key) => en[key] ?? key;
      const [snapshot, setSnapshot] = React.useState(getTheme);
      React.useEffect(() => subscribeTheme((next) => setSnapshot(next)), [subscribeTheme]);
      const [hovered, setHovered] = React.useState(false);

      const scheme = snapshot?.active?.colorScheme === "dark" ? "dark" : "light";
      const target = nextPreference(scheme);
      const label = target === "light" ? translate("switchToLight") : translate("switchToDark");

      return h(
        "button",
        {
          type: "button",
          className: "dsh-theme-toggle",
          "data-target": target,
          "aria-label": label,
          title: label,
          onClick: () => setTheme(target),
          onMouseEnter: () => setHovered(true),
          onMouseLeave: () => setHovered(false),
          style: {
            boxSizing: "border-box",
            display: "flex",
            alignItems: "center",
            justifyContent: wide === false ? "center" : "flex-start",
            gap: 8,
            width: wide === false ? 28 : "auto",
            flex: wide === false ? "none" : "1 1 0",
            minWidth: 0,
            height: 28,
            padding: wide === false ? 0 : "0 8px",
            border: "none",
            borderRadius: 8,
            background: hovered ? "var(--dsw-alias-interactive-bg-hover)" : "transparent",
            color: "var(--dsw-alias-label-secondary)",
            cursor: "pointer",
            fontFamily: "inherit",
            fontSize: 13,
            lineHeight: "20px",
            fontWeight: 400,
            transition: "background-color .12s",
          },
        },
        h(target === "light" ? SunIcon : MoonIcon),
        wide === false
          ? null
          : h(
              "span",
              {
                style: {
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                },
              },
              target === "light" ? translate("light") : translate("dark"),
            ),
      );
    }

    //#endregion

    //#region plugin

    /** Services this browser half needs. */
    const inject = ["slots", "locale", "theme"];

    /**
     * Register the dictionaries, the switchable eye-care palette layer, and two
     * independent footer actions: eye-care on/off and light/dark preference.
     * Every resource hangs off a Cordis effect or slot injection, so one plugin
     * teardown removes the palette, both buttons, and their listeners together.
     *
     * @param {object} ctx - the browser plugin context.
     */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "theme: dictionaries");

      let eyeCare = readEyeCare(window);
      let disposeLayer = null;
      const eyeCareListeners = new Set();

      const syncEyeCareLayer = () => {
        if (eyeCare && disposeLayer === null) {
          disposeLayer = ctx.theme.overrideTokens(SOURCE, tokens);
        } else if (!eyeCare && disposeLayer !== null) {
          const dispose = disposeLayer;
          disposeLayer = null;
          dispose();
        }
      };

      const setEyeCare = (next) => {
        const value = Boolean(next);
        if (value === eyeCare) return;
        eyeCare = value;
        writeEyeCare(window, eyeCare);
        syncEyeCareLayer();
        for (const listener of [...eyeCareListeners]) listener(eyeCare);
      };

      ctx.effect(() => {
        syncEyeCareLayer();
        return () => {
          if (disposeLayer !== null) {
            const dispose = disposeLayer;
            disposeLayer = null;
            dispose();
          }
        };
      }, "theme: eye-care token layer");

      ctx.slots.inject("sidebar.footer.action", () =>
        ctx.slots.register(
          {
            name: "sidebar.footer.action",
            id: "theme-eye-care",
            order: 10,
            locale: NS,
            inject: () => ({
              getEyeCare: () => eyeCare,
              setEyeCare,
              subscribeEyeCare: (listener) => {
                eyeCareListeners.add(listener);
                return () => {
                  eyeCareListeners.delete(listener);
                };
              },
            }),
          },
          EyeCareToggle,
        ),
      );

      ctx.slots.inject("sidebar.footer.action", () =>
        ctx.slots.register(
          {
            name: "sidebar.footer.action",
            id: "theme-toggle",
            order: 20,
            locale: NS,
            inject: () => ({
              getTheme: () => ctx.theme.getTheme(),
              setTheme: (id) => ctx.theme.setTheme(id),
              subscribeTheme: (listener) => ctx.on("theme/change", listener),
            }),
          },
          ThemeToggle,
        ),
      );
    }

    //#endregion

    return {
      inject,
      apply,
      __internals: {
        NS,
        SOURCE,
        EYE_CARE_KEY,
        zh,
        en,
        COLORS,
        tokens,
        nextPreference,
        readEyeCare,
        writeEyeCare,
        EyeCareToggle,
        EyeIcon,
        ThemeToggle,
        SunIcon,
        MoonIcon,
      },
    };
  },
});
