/**
 * Pure `tokenSpeedTrace` session projection.
 *
 * One sample is recorded for every completed model message that carries both a
 * first-token time and provider-reported output tokens. Speed is derived from
 * the decode span only (first token -> settled message), matching the timing
 * convention of `sessionStats`; prefill, tools, and idle time are excluded.
 * Samples whose observed speed exceeds a physical plausibility ceiling are
 * dropped: a provider that delivers a whole completion in one final burst can
 * collapse the decode span to 1-2 ms and report tens of thousands of tok/s,
 * which is a timestamp artifact rather than a real generation speed.
 */

import { z } from 'zod'

/** Projection key registered on the Host and read by the Client. */
export const TOKEN_SPEED_PROJECTION_KEY = 'tokenSpeedTrace'

/** Bump whenever the fold or sample shape changes its durable meaning. */
export const TOKEN_SPEED_STATE_VERSION = 2

/**
 * Observed decode speeds above this ceiling are timestamp-collapse artifacts,
 * not a generation speed. Four collapsed samples observed in real logs were
 * 31,000-103,000 tok/s, while every non-collapsed sample stayed below 900.
 */
export const MAX_PLAUSIBLE_DECODE_TOKENS_PER_SECOND = 2000

const sampleSchema = z.object({
  turn: z.number().int().nonnegative(),
  step: z.number().int().nonnegative(),
  at: z.number().nonnegative(),
  decodeMs: z.number().positive(),
  outputTokens: z.number().nonnegative(),
}).strict()

const openStepSchema = z.object({
  turn: z.number().int().nonnegative(),
  step: z.number().int().nonnegative(),
  startTime: z.number().nonnegative(),
  firstTokenTime: z.number().nonnegative().nullable(),
}).strict()

const activeStepSchema = z.object({
  turn: z.number().int().nonnegative(),
  step: z.number().int().nonnegative(),
  startTime: z.number().nonnegative(),
}).strict()

/** Durable fold state: client-visible samples plus the current step boundary. */
export const tokenSpeedStateSchema = z.object({
  samples: z.array(sampleSchema),
  openStep: openStepSchema.nullable(),
}).strict()

/** Client view: all completed samples and the currently open step, if any. */
export const tokenSpeedViewSchema = z.object({
  samples: z.array(sampleSchema),
  active: activeStepSchema.nullable(),
}).strict()

/** Initial fold state for every Session. */
export function initialTokenSpeedState() {
  return { samples: [], openStep: null }
}

/**
 * Whether one stream chunk is a token delta for first-token timing.
 * Mirrors `isTokenDelta` in `@deepseek-ai/dsh-llm`.
 * @param chunk - stream chunk candidate.
 * @returns true for non-empty text/reasoning deltas and tool-call argument or name deltas.
 */
export function isTokenDeltaChunk(chunk) {
  if (typeof chunk !== 'object' || chunk === null) return false
  switch (chunk.type) {
    case 'text-delta':
    case 'reasoning-delta':
      return typeof chunk.text === 'string' && chunk.text !== ''
    case 'tool-call-delta':
      return (typeof chunk.argumentsDelta === 'string' && chunk.argumentsDelta !== '')
        || chunk.name !== undefined
    default:
      return false
  }
}

function firstFragmentTime(time0, dt, fragments) {
  if (!Number.isFinite(time0) || !Array.isArray(dt) || !Array.isArray(fragments)) return undefined
  let time = time0
  for (let index = 0; index < fragments.length; index += 1) {
    if (index > 0) time += dt[index - 1]
    if (!Number.isFinite(time)) return undefined
    const fragment = fragments[index]
    if (typeof fragment === 'string' && fragment !== '') return time
  }
  return undefined
}

function firstRunTokenTime(run) {
  if (run.type === 'tool-call-chunks') {
    if (run.name !== undefined) return Number.isFinite(run.time0) ? run.time0 : undefined
    return firstFragmentTime(run.time0, run.dt, run.args)
  }
  if (run.type === 'text-chunks' || run.type === 'reasoning-chunks') {
    return firstFragmentTime(run.time0, run.dt, run.texts)
  }
  return undefined
}

/**
 * Timestamp of the first token delta in one compact assistant stream.
 * Mirrors `assistantStreamFirstTokenTime` in `@deepseek-ai/dsh-llm`.
 * @param stream - compact stream records from an attempt or assembled message.
 * @returns the first qualifying timestamp, or undefined when no token exists.
 */
export function firstTokenTimeInStream(stream) {
  if (!Array.isArray(stream)) return undefined
  for (const record of stream) {
    if (typeof record !== 'object' || record === null) continue
    if (record.type === 'chunk') {
      if (Number.isFinite(record.time) && isTokenDeltaChunk(record.chunk)) return record.time
      continue
    }
    const time = firstRunTokenTime(record)
    if (time !== undefined) return time
  }
  return undefined
}

/**
 * Provider-reported output tokens, guarded against malformed usage records.
 * @param usage - the settled assistant message's optional usage object.
 * @returns a finite non-negative output token count, or null.
 */
export function usageOutputTokens(usage) {
  if (typeof usage !== 'object' || usage === null) return null
  const value = usage.outputTokens
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

/**
 * Whether a completed step's observed decode speed is plausible enough to keep.
 * @param outputTokens - provider-reported output tokens.
 * @param decodeMs - first token -> settled message wall time.
 * @returns false for an invalid span or an observed speed above the ceiling.
 */
export function isPlausibleDecodeSample(outputTokens, decodeMs) {
  if (typeof outputTokens !== 'number' || !Number.isFinite(outputTokens) || outputTokens < 0) return false
  if (typeof decodeMs !== 'number' || !Number.isFinite(decodeMs) || decodeMs <= 0) return false
  return outputTokens * 1000 / decodeMs <= MAX_PLAUSIBLE_DECODE_TOKENS_PER_SECOND
}

/**
 * Apply one committed Session event to the token-speed fold.
 * Returns the same state reference for every event that cannot change it.
 * @param state - previous fold state.
 * @param event - committed Session event with `type`, `time`, and `data`.
 * @returns the next state.
 */
export function applyTokenSpeedEvent(state, event) {
  switch (event.type) {
    case 'step/start':
      return {
        ...state,
        openStep: {
          turn: event.data.turn,
          step: event.data.step,
          startTime: event.time,
          firstTokenTime: null,
        },
      }
    case 'assistant/attempt': {
      const open = state.openStep
      if (open === null || open.turn !== event.data.turn || open.step !== event.data.step) return state
      if (open.firstTokenTime !== null) return state
      const first = firstTokenTimeInStream(event.data.stream)
      if (first === undefined) return state
      return { ...state, openStep: { ...open, firstTokenTime: first } }
    }
    case 'assistant/message': {
      const open = state.openStep
      if (open === null || open.turn !== event.data.turn || open.step !== event.data.step) return state
      const first = open.firstTokenTime ?? firstTokenTimeInStream(event.data.stream)
      let samples = state.samples
      if (first !== undefined && first !== null) {
        const outputTokens = usageOutputTokens(event.data.usage)
        const decodeMs = Math.max(0, event.time - first)
        if (outputTokens !== null && isPlausibleDecodeSample(outputTokens, decodeMs)) {
          samples = [...samples, {
            turn: open.turn,
            step: open.step,
            at: event.time,
            decodeMs,
            outputTokens,
          }]
        }
      }
      return { samples, openStep: null }
    }
    case 'step/end': {
      const open = state.openStep
      if (open === null || open.turn !== event.data.turn || open.step !== event.data.step) return state
      return { ...state, openStep: null }
    }
    case 'turn/end': {
      const open = state.openStep
      if (open === null || open.turn !== event.data.turn) return state
      return { ...state, openStep: null }
    }
    default:
      return state
  }
}

/**
 * Create the complete `ProjectionDefinition` for the Host registry.
 * The returned object is rebuilt per registration; state is plain JSON so the
 * projection cache can checkpoint it.
 * @returns projection definition for `tokenSpeedTrace`.
 */
export function createTokenSpeedProjection() {
  return {
    key: TOKEN_SPEED_PROJECTION_KEY,
    stateVersion: TOKEN_SPEED_STATE_VERSION,
    stateSchema: tokenSpeedStateSchema,
    init: initialTokenSpeedState,
    apply: applyTokenSpeedEvent,
    wire: {
      viewSchema: tokenSpeedViewSchema,
      view: state => ({
        samples: state.samples,
        active: state.openStep === null
          ? null
          : {
              turn: state.openStep.turn,
              step: state.openStep.step,
              startTime: state.openStep.startTime,
            },
      }),
      summary: false,
    },
  }
}
