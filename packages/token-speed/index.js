/**
 * Host half of the Token speed curve plugin.
 *
 * Registers the read-only `tokenSpeedTrace` Session projection. It adds no
 * tools, prompt text, or Session events; the Client half renders the curve.
 */

import { createTokenSpeedProjection } from './token-speed-fold.js'

/** Cordis plugin name. */
export const name = 'token-speed'

/** The projection registry is the only Host capability this plugin needs. */
export const inject = ['sessionProjections']

/**
 * Register the projection on this plugin's fiber.
 * @param ctx - plugin context carrying `sessionProjections`.
 * @returns when registration is ready.
 */
export async function apply(ctx) {
  await ctx.sessionProjections.register(createTokenSpeedProjection())
}
