# dsh-plugin-theme

Eye-care colors and a one-click light/dark switch for the **DeepSeek Harness (DSH)** Web GUI — one bundle, two independent buttons.

The package replaces the former `eye-care-theme` and `theme-toggle` plugins. One enable/disable lifecycle owns one palette layer and two sidebar footer actions:

1. **Eye-care switch** (`theme-eye-care`: eye icon + `护眼` label) turns the warm, low-blue-light palette layer on or off. It never changes the light/dark preference.
2. **Light/dark switch** (`theme-toggle`: sun/moon icon + target label) flips the saved `light` / `dark` preference through `ctx.theme.setTheme`. It works with the eye-care palette on or off.

## Eye-care theme switch

The icon itself is the state cue, with no separate switch control: an open eye while eye-care is on, and an eye with a slash while it is off. The visible label is `护眼`. The choice is stored per browser in `localStorage` under `dsh-plugin-theme:eye-care` (default `on`), so it survives reloads and restarts without changing `ui-theme.preference`. If storage is unavailable, the button still toggles the layer for the current page.

The button is keyboard reachable, uses `aria-pressed` for the on/off state and an action-specific tooltip (`开启护眼` / `关闭护眼`). In the collapsed 56px rail it becomes a centered eye icon, with the slash marking off.

Turning the switch off disposes the `ctx.theme.overrideTokens` layer immediately; turning it back on stacks the same 114-token layer again. The light/dark preference is left exactly as it was, so the page switches between the built-in and the eye-care palette for the scheme that is already active.

## Palette

The built-in dark theme is a neutral blue-grey: near-black `#151517` surfaces, pure white text, and blue accents. This plugin keeps the layout and every interaction exactly as shipped, and only repaints color tokens:

- **Dark** — surfaces move to a faintly moss-tinted near-black (`#161a15`), text becomes warm cream (`#e8e4d6`) instead of pure white, and the accents (links, focus rings, running indicators, selection) drop from blue to muted celadon (`#86b8a2`). Contrast stays high enough to read comfortably, but the screen no longer glares: lower luminance, less blue, softer status colors.
- **Light** — the same character in the other direction: warm paper `#f5f3e8` instead of `#ffffff`, warm ink `#2a3027`, and the same celadon accents.

Both palettes ship together, so the layer follows the user's `light` / `dark` / `system` preference (and an OS scheme flip while `system` is selected). The eye-care on/off choice is the only state of its own.

Features of the layer:

- **Surfaces, borders, menus, code, diffs, scrollbars, toasts, and tooltips** are covered — not just the four base tokens. The override table targets the `--dsw-alias-*` and `--dsw-specific-*` color tokens the components already read.
- **Layout untouched.** Radii, shadows, blur filters, mask alphas, typography scales, and every non-color token keep their shipped values.
- **No preference side effects.** The palette never writes the theme preference and never registers a theme id: it stacks one `ctx.theme.overrideTokens` layer, so turning eye-care off (or removing the plugin) restores the active built-in palette exactly.
- **Nothing model-visible.** The Host half is empty; the plugin adds no route, service, tool, or prompt, so it cannot affect a request or its KV cache.
- **No build step.** `client.js` is plain JavaScript shipped as-is; the tests read that same file.

### Why `overrideTokens` instead of a registered theme

The theme service supports both extension points:

| Mechanism | Result in this DSH release |
| --- | --- |
| `ctx.theme.register({ id, colorScheme, tokens })` | Registers an in-process theme id, but the Appearance settings row only offers `浅色` / `深色` / `跟随系统` — a third-party id does not cross the built-in settings schema, so it could never be selected. |
| `ctx.theme.overrideTokens(source, { light, dark })` | Stacks a partial token layer on top of whatever theme is active. The Appearance options keep working, and the palette follows them. |

The complete table (114 tokens) lives in `client.js`, grouped by surface role: base surfaces, borders, labels, brand and buttons, interaction layers, states, scrollbars, markdown and diffs, menus and small controls. The mapping for the primary surfaces:

| Token | Built-in dark | Eye-care dark | Built-in light | Eye-care light |
| --- | --- | --- | --- | --- |
| `--dsw-alias-bg-base` | `#151517` | `#161a15` | `#ffffff` | `#f5f3e8` |
| `--dsw-alias-bg-layer-1` | `#232324` | `#1e231d` | `#ffffff` | `#fcfbf5` |
| `--dsw-alias-bg-layer-2` | `#2c2c2e` | `#262c25` | `#ffffff` | `#fcfbf5` |
| `--dsw-specific-sidebar-fill` | `#1b1b1c` | `#131712` | `#f9fafb` | `#f6f4ea` |
| `--dsw-alias-label-primary` | `#f9fafb` | `#e8e4d6` | `#0f1115` | `#2a3027` |
| `--dsw-alias-label-secondary` | `#cfd3d6` | `#bdb9ab` | `#61666b` | `#5c6355` |
| `--dsw-alias-border-l1` | `#ffffff0f` | `#e8e4d614` | `#0000000a` | `#2b322710` |
| `--dsw-alias-state-business-primary` | `#7aaaff` | `#86b8a2` | `#4176e6` | `#3d7a62` |
| `--dsw-alias-state-error-primary` | `#f25a5a` | `#d97b6a` | `#ec1313` | `#c14a3a` |

## Light/dark switch

A separate button joins the sidebar foot, directly above the account button: the sun icon + `浅色` while the page is dark, the moon icon + `深色` while it is light. Clicking it flips the **saved** theme preference, so the choice survives restarts and reaches every open page through the theme service. The button itself is drawn with `--dsw-*` tokens, so it follows whichever theme (or palette override) is active.

- **Targets the resolved scheme.** `ctx.theme.getTheme().active.colorScheme` already resolves `system` through the OS; the button computes the opposite fixed preference, so a click from `system` lands on a concrete `light` or `dark`.
- **Writes through the sanctioned entry only.** `ctx.theme.setTheme` is the theme service's single preference write; it persists through the Host settings store and every page follows with the `theme/change` event. This light/dark switch never reads or writes browser storage directly.
- **Follows the active theme.** The icon, label, colors, and hover layer come from `--dsw-*` tokens, so the button looks right under the built-in dark/light themes and under the eye-care palette layer.
- **Independent of eye-care.** With eye-care off, this button still switches the built-in light/dark palette; with it on, it switches the eye-care light/dark palette.
- **Localized.** Labels come from the `theme` locale namespace and re-read on a language switch.
- **Sidebar collapse aware.** The `wide` owner prop switches the row to a centered icon button in the 56px rail.

### Where the buttons live, and why

The requested placement was inside the account flyout (the menu that opens from the avatar: `设置` / `意见反馈` / `退出登录`). That menu is the **single occupant** of the `settings.launcher` seat (`client-ui-settings-account AccountMenu`). A register call into that seat replaces the occupant outright: the menu — and with it Settings, Feedback, and Sign out — would disappear. The shell exposes no list slot for extra rows inside the flyout.

The nearest additive seat is the one the shell itself documents as "optional actions beside Settings at the sidebar foot":

```
footArea
├─ footerActions      ← sidebar.footer.action (list, replaceRisk: none)
│  ├─ theme-eye-care  ← order 10 (eye-care on/off)
│  └─ theme-toggle    ← order 20 (light/dark)
└─ settingsArea       ← sidebar.settings (the account button)
```

So the two buttons render as their own rows immediately above the account button, in the same footer block, with the eye-care switch first and the light/dark switch second. They never touch the shipped menu. While the account flyout is open it is a floating layer over that area, so the rows are hidden behind it — close the menu and they are right there again.

## Install

The plugin is a DSH profile bundle with both a Host half (`index.js` via `cordis.patch.yml`) and a browser half (`client.js`). Install it like the other packages in this repository:

1. Add the package as a `link:` (or `file:`) dependency in the profile's `package.json` (typically `<DSH_HOME>/profiles/<profile>/package.json`):

   ```jsonc
   {
     "dependencies": {
       "dsh-plugin-theme": "link:../../dsh-plugins/packages/theme"
     }
   }
   ```

2. Register it as a profile bundle in the same file:

   ```jsonc
   {
     "dsh": {
       "profile": {
         "bundles": ["dsh-plugin-theme"]
       }
     }
   }
   ```

   The plugin manager's install action performs both steps and links the package into the profile's `node_modules`.

3. Restart the Host (or let the live patch reload apply it) and reload the Web page once so the browser half loads.

To uninstall, disable or remove the bundle with the plugin manager and reload the page; the override layer and both buttons are disposed with the plugin fiber. Nothing needs to be cleaned up by hand. The stored `dsh-plugin-theme:eye-care` browser key can be removed if you want a fresh default after reinstalling.

### Upgrading from the separate plugins

The merged package replaces `dsh-plugin-eye-care-theme` and `dsh-plugin-theme-toggle`. Remove those two bundles and their dependencies from the profile, install `dsh-plugin-theme`, and reload the page. Leaving the old bundles enabled would stack a second palette layer and render duplicate buttons, so make sure they are gone.

## How it works

`client.js` registers one `window.__ModuleLoader__.load({ id, factory })` bundle whose id is `dsh-plugin-theme`. Its plugin object injects `slots`, `locale`, and `theme`, then registers the dictionaries, the switchable palette layer, and the two footer actions:

```js
ctx.effect(() => ctx.locale.register(NS, { zh, en }), "theme: dictionaries");

ctx.slots.inject("sidebar.footer.action", () =>
  ctx.slots.register({ name: "sidebar.footer.action", id: "theme-eye-care", order: 10, locale: NS,
    inject: () => ({ getEyeCare, setEyeCare, subscribeEyeCare }) }, EyeCareToggle));

ctx.slots.inject("sidebar.footer.action", () =>
  ctx.slots.register({ name: "sidebar.footer.action", id: "theme-toggle", order: 20, locale: NS,
    inject: () => ({ getTheme, setTheme, subscribeTheme }) }, ThemeToggle));
```

The eye-care switch owns one override layer: `apply` stacks it through `ctx.effect(...)` when the stored value is on, `setEyeCare(false)` calls the layer's disposer, and `setEyeCare(true)` calls `ctx.theme.overrideTokens(SOURCE, tokens)` again. The button face reads its snapshot through `getEyeCare` and follows later changes through `subscribeEyeCare`, mirroring the light/dark switch's `getTheme` / `theme/change` subscription. A storage write happens on click only.

The theme service composes the active theme's tokens with every override layer, picks the value for the current color scheme, and the layout presenter writes the result onto `document.body` as inline CSS variables. Because the layer carries both `light` and `dark` values, a scheme change re-composes without any code running in this plugin.

The light/dark component reads the theme snapshot once, subscribes to `theme/change` for later changes, and renders a token-colored row (icon + target label). A click calls `setTheme(opposite)`. Everything else is the shell's own machinery. One plugin teardown removes the dictionaries, the layer, and both buttons together.

## Verification

- `npm test` checks both bundle contracts: the two `sidebar.footer.action` registrations and their inject faces, the eye-care layer's add/remove/add behaviour and persistence, storage-failure fallback, the opposite-preference rule, the single token layer and its disposer effect, the token completeness, the color syntax, the shipped manifest/icon/locales, and two palette properties that are easy to regress: text contrast on both schemes, and the "warm and low-blue" tint of the dark base.
- Manual check in a running profile: the eye-care button shows the eye icon and `护眼` label with no separate switch control, and uses the same padding, gap, text color, and typography as the neighboring button; an open eye marks on and a slashed eye marks off. Clicking it returns the page to the built-in palette for the current scheme without changing the saved light/dark preference, and clicking it again restores the warm palette. The neighboring light/dark button still flips the page and the persisted `ui-theme.preference`, and its icon/label swap. Both buttons turn into icon-only buttons in the collapsed rail. No console errors.
- The Appearance row still offers `浅色` / `深色` / `跟随系统`; selecting `深色` gives the eye-care dark palette while eye-care is on, and selecting `浅色` gives the eye-care light palette. That is the intended behavior, not a missing theme entry.

## Troubleshooting

- **The GUI still looks blue-grey or the buttons are missing.** Reload the Web page once after installing; the browser half loads with the page. Confirm the bundle row is enabled in the Plugins page. The button seat only exists while `ui-sidebar` is mounted.
- **The GUI uses the built-in palette while the page is light/dark.** The eye-care switch is off. Click the eye row to turn it back on. The stored key is `localStorage["dsh-plugin-theme:eye-care"]` (`"on"` / `"off"`).
- **Duplicate buttons appear.** An old `dsh-plugin-eye-care-theme` / `dsh-plugin-theme-toggle` bundle is still enabled. Remove both; this package already renders the eye-care switch and the light/dark switch.
- **The eye-care choice did not survive a reload.** Browser storage is unavailable or blocked for this origin, so the switch only applied to the current page; the palette still works in-page.
- **The buttons disappear while the account menu is open.** Expected: the flyout is a floating layer above the footer block.
- **The page changed but the light/dark preference did not persist.** The write goes through the `ui-theme` plugin's Host settings; if that plugin is disabled, the light/dark button falls back to in-page state only.
- **Only part of the UI changed.** A component that hardcodes a color instead of reading a `--dsw-*` token is outside this plugin's reach; file an issue with a screenshot and the element.
- **A theme choice does not persist.** The palette does not own the preference; the built-in `ui-theme` row does. The palette follows that choice.

## Privacy

The plugin writes CSS variables on the page while eye-care is enabled. The eye-care button stores its on/off choice in browser `localStorage` under `dsh-plugin-theme:eye-care`; the light/dark switch reads the current theme state and writes the theme preference through the existing theme service only when clicked. The eye-care toggle never modifies the saved light/dark preference. The plugin makes no network requests and reads no session data.

## License

[MIT](../../LICENSE) © 2026 fakeNihilist
