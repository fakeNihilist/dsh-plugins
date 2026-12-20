/**
 * Host half of the merged theme bundle.
 *
 * The plugin is entirely a browser-side concern: the Client half stacks the
 * eye-care token layer and registers the sidebar's light/dark switch. This half
 * exists so the bundle appears in the profile's plugin inventory and can be
 * enabled or disabled like any other plugin; it registers nothing and holds no
 * state.
 */
export function apply() {}
