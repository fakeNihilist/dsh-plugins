import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  TOKEN_SPEED_PROJECTION_KEY,
  TOKEN_SPEED_STATE_VERSION,
  MAX_PLAUSIBLE_DECODE_TOKENS_PER_SECOND,
  applyTokenSpeedEvent,
  createTokenSpeedProjection,
  firstTokenTimeInStream,
  initialTokenSpeedState,
  isPlausibleDecodeSample,
  tokenSpeedStateSchema,
  tokenSpeedViewSchema,
  usageOutputTokens,
} from '../token-speed-fold.js'

function start(turn, step, time) {
  return { type: 'step/start', time, data: { turn, step } }
}

function attempt(turn, step, stream, time = 0) {
  return { type: 'assistant/attempt', time, data: { turn, step, stream } }
}

function message(turn, step, time, usage, stream = []) {
  return { type: 'assistant/message', time, data: { turn, step, stream, ...(usage === undefined ? {} : { usage }) } }
}

function end(turn, step, time) {
  return { type: 'step/end', time, data: { turn, step } }
}

function fold(events, state = initialTokenSpeedState()) {
  let next = state
  for (const event of events) next = applyTokenSpeedEvent(next, event)
  return next
}

function textRun(time0, dt, texts, type = 'text-chunks') {
  return { type, time0, index: 0, dt, texts }
}

function toolRun(time0, dt, args, name) {
  return { type: 'tool-call-chunks', time0, index: 0, dt, id: 'call-1', args, ...(name === undefined ? {} : { name }) }
}

test('projection identity and summary exclusion are stable', () => {
  const definition = createTokenSpeedProjection()
  assert.equal(definition.key, TOKEN_SPEED_PROJECTION_KEY)
  assert.equal(definition.key, 'tokenSpeedTrace')
  assert.equal(definition.stateVersion, TOKEN_SPEED_STATE_VERSION)
  assert.equal(definition.wire.summary, false)
  assert.equal(definition.stateVersion, 2)
})

test('a settled message records provider output tokens over the decode span', () => {
  const events = [
    start(1, 2, 1000),
    attempt(1, 2, [textRun(1100, [50], ['', 'Hello'])], 1150),
    message(1, 2, 2150, { outputTokens: 100, inputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 }),
    end(1, 2, 2200),
  ]
  const state = fold(events)
  assert.deepEqual(state, {
    samples: [{ turn: 1, step: 2, at: 2150, decodeMs: 1000, outputTokens: 100 }],
    openStep: null,
  })
  const view = createTokenSpeedProjection().wire.view(state)
  assert.equal(view.active, null)
  assert.equal(view.samples, state.samples)
  assert.equal(view.samples[0].outputTokens / (view.samples[0].decodeMs / 1000), 100)
})

test('first token falls back to the settled message stream', () => {
  const state = fold([
    start(1, 1, 2000),
    message(1, 1, 3000, { outputTokens: 40 }, [textRun(2200, [250], ['A'])]) ,
  ])
  assert.deepEqual(state.samples, [{ turn: 1, step: 1, at: 3000, decodeMs: 800, outputTokens: 40 }])
})

test('compact stream first-token scan handles all record shapes', () => {
  assert.equal(firstTokenTimeInStream([textRun(100, [25, 30], ['', '', 'x'])]), 155)
  assert.equal(firstTokenTimeInStream([textRun(100, [25], [' ', 'x'])]), 100)
  assert.equal(firstTokenTimeInStream([textRun(100, [25], ['', ''], 'reasoning-chunks')]), undefined)
  assert.equal(firstTokenTimeInStream([textRun(100, [25], ['', 'r'], 'reasoning-chunks')]), 125)
  assert.equal(firstTokenTimeInStream([toolRun(300, [10, 20], ['', '', '{}'], 'read')]), 300)
  assert.equal(firstTokenTimeInStream([toolRun(300, [10, 20], ['', '', '{}'])]), 330)
  assert.equal(firstTokenTimeInStream([toolRun(300, [], [''], 'read')]), 300)
  assert.equal(firstTokenTimeInStream([
    { type: 'chunk', time: 50, chunk: { type: 'block-start', index: 0, blockType: 'text' } },
    { type: 'chunk', time: 60, chunk: { type: 'text-delta', index: 0, text: '' } },
    { type: 'chunk', time: 70, chunk: { type: 'text-delta', index: 0, text: 't' } },
  ]), 70)
  assert.equal(firstTokenTimeInStream([
    { type: 'chunk', time: 80, chunk: { type: 'tool-call-delta', index: 0, id: 'c', argumentsDelta: 'x' } },
  ]), 80)
  assert.equal(firstTokenTimeInStream([
    { type: 'chunk', time: 90, chunk: { type: 'tool-call-delta', index: 0, id: 'c', argumentsDelta: '' } },
  ]), undefined)
  assert.equal(firstTokenTimeInStream([{ type: 'chunk', time: 95, chunk: { type: 'usage' } }]), undefined)
  assert.equal(firstTokenTimeInStream([textRun(100, [], [''])]), undefined)
  assert.equal(firstTokenTimeInStream(null), undefined)
})

test('an earlier valid first token survives later attempts and retries', () => {
  const state = fold([
    start(3, 1, 1000),
    attempt(3, 1, [textRun(1120, [], ['a'])], 1120),
    attempt(3, 1, [textRun(1300, [], ['b'])], 1300),
    attempt(4, 9, [textRun(900, [], ['other step'])], 900),
    message(3, 1, 2120, { outputTokens: 20 }, [textRun(1400, [], ['final'])]),
  ])
  assert.deepEqual(state.samples, [{ turn: 3, step: 1, at: 2120, decodeMs: 1000, outputTokens: 20 }])
})

test('attempts without a token do not close or damage the open step', () => {
  const opening = fold([start(1, 1, 1000)])
  const same = applyTokenSpeedEvent(opening, attempt(1, 1, [textRun(1000, [], [''])], 1000))
  assert.equal(same, opening)
  assert.equal(firstTokenTimeInStream([]), undefined)
})

test('mismatched or duplicate settlements never add a sample', () => {
  const opening = fold([start(1, 1, 1000)])
  const initial = initialTokenSpeedState()
  assert.equal(applyTokenSpeedEvent(opening, message(2, 1, 2000, { outputTokens: 5 })), opening)
  assert.equal(applyTokenSpeedEvent(opening, message(1, 2, 2000, { outputTokens: 5 })), opening)
  assert.equal(applyTokenSpeedEvent(initial, message(1, 1, 2000, { outputTokens: 5 })), initial)

  const settled = fold([
    start(1, 1, 1000),
    message(1, 1, 2000, { outputTokens: 10 }, [textRun(1100, [], ['x'])]),
  ])
  assert.equal(applyTokenSpeedEvent(settled, message(1, 1, 2100, { outputTokens: 99 }, [textRun(1100, [], ['x'])])), settled)
})

test('steps without output usage, first token, or positive decode time are omitted', () => {
  const invalid = [
    [start(1, 1, 1000), end(1, 1, 2000)],
    [start(1, 1, 1000), message(1, 1, 2000, { outputTokens: 10 })],
    [start(1, 1, 1000), message(1, 1, 2000, undefined, [textRun(1100, [], ['x'])])],
    [start(1, 1, 1000), message(1, 1, 2000, { outputTokens: -1 }, [textRun(1100, [], ['x'])])],
    [start(1, 1, 1000), message(1, 1, 2000, { outputTokens: NaN }, [textRun(1100, [], ['x'])])],
    [start(1, 1, 1000), message(1, 1, 2000, { outputTokens: '10' }, [textRun(1100, [], ['x'])])],
    [start(1, 1, 1000), message(1, 1, 1100, { outputTokens: 10 }, [textRun(1100, [], ['x'])])],
  ]
  for (const events of invalid) {
    const state = fold(events)
    assert.deepEqual(state.samples, [])
    assert.equal(state.openStep, null)
  }
  assert.equal(usageOutputTokens(null), null)
  assert.equal(usageOutputTokens({ outputTokens: Infinity }), null)
  assert.equal(usageOutputTokens({ outputTokens: 0 }), 0)
})

test('zero output tokens with positive decode time is a real zero-speed sample', () => {
  const state = fold([start(1, 1, 1000), message(1, 1, 2000, { outputTokens: 0 }, [textRun(1100, [], ['x'])])])
  assert.deepEqual(state.samples, [{ turn: 1, step: 1, at: 2000, decodeMs: 900, outputTokens: 0 }])
})

test('implausibly fast timestamp-collapsed samples are dropped from the projection', () => {
  const collapsed = [
    // Observed real outliers: 62-103 output tokens delivered in a 1-2 ms final burst.
    [start(5, 5, 1000), message(5, 5, 2001, { outputTokens: 103 }, [textRun(2000, [0], ['x'])])],
    [start(5, 24, 1000), message(5, 24, 2002, { outputTokens: 62 }, [textRun(2000, [0], ['x'])])],
    [start(1, 1, 1000), message(1, 1, 1001, { outputTokens: 3 }, [textRun(1000, [], ['x'])])],
  ]
  for (const events of collapsed) {
    const state = fold(events)
    assert.deepEqual(state.samples, [])
    assert.equal(state.openStep, null)
  }
  assert.equal(isPlausibleDecodeSample(103, 1), false)
  assert.equal(isPlausibleDecodeSample(62, 2), false)
  assert.equal(isPlausibleDecodeSample(3, 1), false)
  assert.equal(isPlausibleDecodeSample(2, 1), true, 'exactly at the ceiling is kept')
  assert.equal(isPlausibleDecodeSample(201, 100), false)
  assert.equal(isPlausibleDecodeSample(200, 100), true)
  assert.equal(isPlausibleDecodeSample(100, 50), true)
  assert.equal(isPlausibleDecodeSample(0, 1), true)
  assert.equal(isPlausibleDecodeSample(100, 0), false)
  assert.equal(isPlausibleDecodeSample(-1, 100), false)
  assert.equal(isPlausibleDecodeSample(NaN, 100), false)
  assert.equal(MAX_PLAUSIBLE_DECODE_TOKENS_PER_SECOND, 2000)
})

test('plausible samples beside a collapsed sample still enter the projection', () => {
  const state = fold([
    start(1, 1, 1000),
    message(1, 1, 2000, { outputTokens: 100 }, [textRun(1100, [], ['x'])]),
    end(1, 1, 2050),
    start(1, 2, 2100),
    message(1, 2, 2101, { outputTokens: 103 }, [textRun(2100, [], ['x'])]),
    end(1, 2, 2150),
    start(1, 3, 2200),
    message(1, 3, 3200, { outputTokens: 200 }, [textRun(2300, [], ['x'])]),
  ])
  assert.deepEqual(state.samples.map(sample => [sample.step, sample.decodeMs, sample.outputTokens]), [
    [1, 900, 100],
    [3, 900, 200],
  ])
  const view = createTokenSpeedProjection().wire.view(state)
  assert.equal(view.samples.length, 2)
  assert.equal(view.active, null)
  assert.equal(view.samples.some(sample => sample.outputTokens / (sample.decodeMs / 1000) > MAX_PLAUSIBLE_DECODE_TOKENS_PER_SECOND), false)
})

test('step/end closes a cancelled step and an already closed step keeps the same reference', () => {
  const opening = fold([start(1, 1, 1000)])
  const timedOut = applyTokenSpeedEvent(opening, end(1, 1, 2000))
  assert.deepEqual(timedOut, { samples: [], openStep: null })
  const settled = fold([
    start(1, 1, 1000),
    message(1, 1, 2000, { outputTokens: 10 }, [textRun(1100, [], ['x'])]),
  ])
  assert.equal(applyTokenSpeedEvent(settled, end(1, 1, 2100)), settled)
  assert.equal(applyTokenSpeedEvent(settled, end(2, 1, 2100)), settled)
})

test('turn/end defensively drops an orphaned open step', () => {
  const opening = fold([start(5, 2, 1000)])
  assert.equal(applyTokenSpeedEvent(opening, { type: 'turn/end', time: 1500, data: { turn: 4 } }), opening)
  const cleared = applyTokenSpeedEvent(opening, { type: 'turn/end', time: 1500, data: { turn: 5 } })
  assert.deepEqual(cleared, { samples: [], openStep: null })
})

test('irrelevant events keep the state reference and apply is immutable', () => {
  const base = fold([start(1, 1, 1000), message(1, 1, 2000, { outputTokens: 10 }, [textRun(1100, [], ['x'])])])
  const before = structuredClone(base)
  assert.equal(applyTokenSpeedEvent(base, { type: 'user/message', time: 3000, data: {} }), base)
  assert.equal(applyTokenSpeedEvent(base, { type: 'tool/result', time: 3000, data: {} }), base)
  assert.equal(applyTokenSpeedEvent(base, { type: 'request/header', time: 3000, data: {} }), base)
  assert.deepEqual(base, before)

  const frozen = Object.freeze({
    samples: Object.freeze([Object.freeze({ turn: 1, step: 1, at: 2000, decodeMs: 900, outputTokens: 10 })]),
    openStep: null,
  })
  const next = applyTokenSpeedEvent(frozen, start(1, 2, 3000))
  assert.notEqual(next, frozen)
  assert.equal(next.samples, frozen.samples)
  assert.equal(frozen.openStep, null)
})

test('incremental folding matches a JSON round-trip and full replay', () => {
  const events = [
    start(1, 1, 1000),
    message(1, 1, 2000, { outputTokens: 10 }, [textRun(1100, [], ['a'])]),
    end(1, 1, 2050),
    start(1, 2, 2100),
    attempt(1, 2, [textRun(2250, [10], ['', 'b'])], 2300),
    message(1, 2, 3300, { outputTokens: 30 }),
    end(1, 2, 3350),
    start(2, 1, 4000),
    end(2, 1, 4500),
    start(2, 2, 5000),
    message(2, 2, 6000, { outputTokens: 7 }, [textRun(5200, [], ['c'])]),
    end(2, 2, 6100),
  ]
  const full = fold(events)
  const firstHalf = fold(events.slice(0, 6))
  const hydrated = JSON.parse(JSON.stringify(firstHalf))
  const incremental = fold(events.slice(6), hydrated)
  assert.deepEqual(incremental, full)
  assert.equal(full.samples.length, 3)
  assert.deepEqual(full.samples.map(sample => sample.outputTokens), [10, 30, 7])

  const view = createTokenSpeedProjection().wire.view(full)
  assert.equal(tokenSpeedViewSchema.parse(view).samples.length, 3)
  assert.equal(tokenSpeedStateSchema.parse(full).openStep, null)
})

test('state and view schemas reject malformed values', () => {
  assert.throws(() => tokenSpeedStateSchema.parse({ samples: [], openStep: null, extra: 1 }))
  assert.throws(() => tokenSpeedStateSchema.parse({ samples: [{ turn: 1, step: 1, at: 2, decodeMs: 0, outputTokens: 1 }], openStep: null }))
  assert.throws(() => tokenSpeedStateSchema.parse({ samples: [{ turn: 1, step: 1, at: 2, decodeMs: -1, outputTokens: 1 }], openStep: null }))
  assert.throws(() => tokenSpeedViewSchema.parse({ samples: [{ turn: 1, step: 1, at: 2, decodeMs: 1, outputTokens: -1 }], active: null }))
  assert.throws(() => tokenSpeedViewSchema.parse({ samples: [], active: { turn: 1, step: 1, startTime: 1, firstTokenTime: 2 } }))
  assert.equal(tokenSpeedViewSchema.parse({ samples: [], active: { turn: 0, step: 0, startTime: 0 } }).active?.turn, 0)
})

test('open steps appear as active in the view and clear on settlement', () => {
  const opening = fold([start(2, 4, 1234)])
  const definition = createTokenSpeedProjection()
  assert.deepEqual(definition.wire.view(opening), { samples: [], active: { turn: 2, step: 4, startTime: 1234 } })
  const settled = fold([message(2, 4, 2000, { outputTokens: 3 }, [textRun(1300, [], ['x'])])], opening)
  assert.deepEqual(definition.wire.view(settled).active, null)
})
