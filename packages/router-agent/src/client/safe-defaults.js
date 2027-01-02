/**
 * Composer defaults applied whenever a project is entered or the panel mounts.
 *
 * The project sidecar stores the last submitted composer preferences, but those
 * must never restore elevated power on their own: auto execution and
 * `danger-full-access` require an explicit click in the composer every time.
 * Plan mode is only a dispatch preference, so it is preserved.
 */
export const SAFE_COMPOSER_DEFAULTS = Object.freeze({
  mode: 'standard',
  permissions: 'workspace-write',
  auto: false,
});

export function safeComposerDefaults(composer) {
  return {
    mode: composer?.mode === 'plan' ? 'plan' : SAFE_COMPOSER_DEFAULTS.mode,
    permissions: SAFE_COMPOSER_DEFAULTS.permissions,
    auto: SAFE_COMPOSER_DEFAULTS.auto,
  };
}
