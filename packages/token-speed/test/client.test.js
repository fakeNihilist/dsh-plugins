import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

const HERE = dirname(fileURLToPath(import.meta.url))
const BUNDLE = join(HERE, '..', 'client.js')

let dom
let bundle
let exports
let zhT

function loadClientBundle() {
  let registration = null
  dom.window.__ModuleLoader__ = {
    load(entry) {
      registration = entry
    },
  }
  const source = readFileSync(BUNDLE, 'utf8')
  new Function('window', 'console', source)(dom.window, console)
  assert.ok(registration !== null, 'client bundle never registered')
  const modules = { react: React }
  return { id: registration.id, exports: registration.factory(spec => {
    if (Object.hasOwn(modules, spec)) return modules[spec]
    throw new Error(`unexpected module request: ${spec}`)
  }) }
}

before(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  globalThis.HTMLElement = dom.window.HTMLElement
  globalThis.Node = dom.window.Node
  globalThis.Event = dom.window.Event
  globalThis.MouseEvent = dom.window.MouseEvent
  globalThis.KeyboardEvent = dom.window.KeyboardEvent
  globalThis.FocusEvent = dom.window.FocusEvent
  globalThis.ResizeObserver = undefined
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  bundle = loadClientBundle()
  exports = bundle.exports
  zhT = exports.__internals.makeTranslator('zh-CN')
})

after(() => {
  dom.window.close()
})

function createCtx() {
  const record = { effects: [], injections: [], registrations: [] }
  const ctx = {
    effect(factory, label) {
      record.effects.push({ label, dispose: factory() })
      return () => {}
    },
    locale: {
      register(ns, dicts) {
        record.locale = { ns, dicts }
        return () => {}
      },
      bind(ns) {
        record.boundNamespace = ns
        return (key, params) => zhT(key, params)
      },
      getSnapshot() {
        return { active: 'zh-CN' }
      },
    },
    slots: {
      inject(key, callback) {
        record.injections.push(key)
        callback()
        return () => {}
      },
      register(options, component) {
        record.registrations.push({ options, component })
        return () => {}
      },
    },
  }
  return { ctx, record }
}

function sample(overrides) {
  return {
    turn: 1,
    step: 1,
    at: Date.UTC(2026, 0, 2, 4, 0, 0),
    decodeMs: 2000,
    outputTokens: 100,
    ...overrides,
  }
}

async function mountView(projection, sessionId = 'session-a', options = {}) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  let commits = 0
  const render = async (nextProjection, nextSessionId = sessionId) => {
    const view = React.createElement(exports.__internals.TokenSpeedView, {
      sessionId: nextSessionId,
      useProjection: key => (key === 'tokenSpeedTrace' ? nextProjection : undefined),
      getLocale: () => 'zh-CN',
      t: zhT,
    })
    const element = options.profile
      ? React.createElement(React.Profiler, { id: 'token-speed-test', onRender: () => { commits += 1 } }, view)
      : view
    await act(async () => {
      root.render(element)
    })
  }
  await render(projection, sessionId)
  return {
    container,
    render,
    commits: () => commits,
    unmount: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}

async function click(element) {
  await act(async () => {
    element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }))
  })
}

function stubRect(element, left, top, width, height) {
  element.getBoundingClientRect = () => ({
    left, top, width, height,
    x: left, y: top,
    right: left + width, bottom: top + height,
    toJSON() { return this },
  })
}

async function pointerMove(chart, clientX, clientY) {
  await act(async () => {
    chart.dispatchEvent(new dom.window.MouseEvent('pointermove', {
      bubbles: true, cancelable: true, clientX, clientY,
    }))
  })
}

test('bundle id, injections, concise dictionaries, and conversation view registration', () => {
  assert.equal(bundle.id, 'dsh-plugin-token-speed')
  assert.deepEqual(exports.inject, ['slots', 'locale'])
  const { zh, en } = exports.__internals
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  for (const key of Object.keys(zh)) {
    assert.ok(zh[key].length > 0, `zh.${key} is empty`)
    assert.ok(en[key].length > 0, `en.${key} is empty`)
  }
  assert.equal(zh['view.label'], '速度')
  assert.equal(en['view.label'], 'Speed')
  assert.equal(zh['turn.avgLabel'], '第 {turn} 轮均速')
  assert.equal(en['turn.avgLabel'], 'Turn {turn} average')
  for (const removed of ['pill.label', 'pill.aria', 'dialog.title', 'chart.keyboardHint', 'chart.active', 'notes.method', 'summary.avg', 'summary.latest', 'details.title']) {
    assert.equal(Object.hasOwn(zh, removed), false, `${removed} should be removed`)
    assert.equal(Object.hasOwn(en, removed), false, `${removed} should be removed`)
  }

  const { ctx, record } = createCtx()
  exports.apply(ctx)
  assert.equal(record.locale.ns, 'token-speed')
  assert.equal(record.locale.dicts.zh, zh)
  assert.equal(record.locale.dicts.en, en)
  assert.equal(record.boundNamespace, 'token-speed')
  assert.match(record.effects[0].label, /dictionaries/)
  assert.deepEqual(record.injections, ['conversation.view'])
  assert.equal(record.registrations.length, 1)
  const { options, component } = record.registrations[0]
  assert.equal(options.name, 'conversation.view')
  assert.equal(options.id, 'token-speed')
  assert.equal(options.order, 20)
  assert.equal(options.locale, 'token-speed')
  assert.equal(options.label(), '速度')
  assert.equal(component, exports.__internals.TokenSpeedView)
  assert.equal(typeof options.inject, 'function')
  assert.equal(options.inject().getLocale(), 'zh-CN')
})

test('translators interpolate parameters and keep missing placeholders visible', () => {
  const zh = exports.__internals.makeTranslator('zh-CN')
  const en = exports.__internals.makeTranslator('en-US')
  assert.equal(zh('overview.summary', { turns: 2, steps: 5, avg: '55.0 tok/s' }), '轮次 2 · 步骤 5 · 均速 55.0 tok/s')
  assert.equal(en('overview.summary', { turns: 2, steps: 5, avg: '55.0 tok/s' }), 'Turns 2 · Steps 5 · Average 55.0 tok/s')
  assert.equal(zh('tooltip.heading', { turn: 2, step: 5 }), '第 2 轮 · 第 5 步')
  assert.equal(en('tooltip.meta', { tokens: '1,024', duration: '4.0s', time: '14:03:21' }), '1,024 tokens · 4.0s · 14:03:21')
  assert.equal(zh('chart.aria', { turnCount: 2, count: 3, avg: '10.0 tok/s', peak: '20.0 tok/s' }).includes('全会话速度曲线：2 轮'), true)
  assert.equal(zh('turn.label', { turn: 2 }), '第 2 轮')
  assert.equal(en('tooltip.turnSpeed', { turn: 2, speed: '40.0 tok/s' }), 'Turn 2 average 40.0 tok/s')
  assert.equal(zh('missing.key'), 'missing.key')
  assert.equal(zh('tooltip.meta', { tokens: '2' }), '2 token · {duration} · {time}')
})

test('sanitizeSamples filters malformed rows and returns normalized copies', () => {
  const { sanitizeSamples } = exports.__internals
  const raw = [
    sample({ turn: 1, step: 1 }),
    null,
    sample({ decodeMs: 0 }),
    sample({ decodeMs: -1 }),
    sample({ outputTokens: -1 }),
    sample({ outputTokens: NaN }),
    sample({ turn: 1.5 }),
    sample({ at: Infinity }),
    sample({ turn: 2, step: 3, decodeMs: 500, outputTokens: 0 }),
  ]
  const clean = sanitizeSamples(raw)
  assert.equal(clean.length, 2)
  assert.notEqual(clean[0], raw[0])
  assert.deepEqual(clean.map(item => [item.turn, item.step, item.outputTokens]), [[1, 1, 100], [2, 3, 0]])
  assert.deepEqual(sanitizeSamples(null), [])
  assert.deepEqual(sanitizeSamples('bad'), [])
  assert.deepEqual(sanitizeSamples([]), [])
  assert.deepEqual(raw[0], sample({ turn: 1, step: 1 }))
})

test('sanitizeActive accepts only valid step boundaries', () => {
  const { sanitizeActive } = exports.__internals
  assert.deepEqual(sanitizeActive({ turn: 2, step: 4, startTime: 100 }), { turn: 2, step: 4, startTime: 100 })
  assert.equal(sanitizeActive(null), null)
  assert.equal(sanitizeActive({ turn: 2, step: 4, startTime: -1 }), null)
  assert.equal(sanitizeActive({ turn: 2.2, step: 4, startTime: 1 }), null)
  assert.equal(sanitizeActive({ turn: 2, step: 4 }), null)
})

test('summary uses token-weighted averages, not an unweighted mean of step speeds', () => {
  const { computeSummary } = exports.__internals
  const samples = [
    sample({ turn: 1, step: 1, decodeMs: 2000, outputTokens: 100 }),
    sample({ turn: 1, step: 2, decodeMs: 1000, outputTokens: 300 }),
  ]
  const summary = computeSummary(samples)
  assert.equal(summary.count, 2)
  assert.equal(summary.outputTokens, 400)
  assert.equal(summary.decodeMs, 3000)
  assert.equal(summary.avg, 400 / 3)
  assert.equal(summary.latest.speed, 300)
  assert.equal(summary.latest.sample, samples[1])
  assert.equal(summary.peak.speed, 300)
  assert.equal(summary.peakIndex, 1)
  assert.notEqual(summary.avg, (50 + 300) / 2)

  const zero = computeSummary([sample({ decodeMs: 1000, outputTokens: 0 })])
  assert.equal(zero.avg, 0)
  assert.equal(zero.peak.speed, 0)
  const empty = computeSummary([])
  assert.equal(empty.avg, null)
  assert.equal(empty.latest, null)
  assert.equal(empty.peak, null)
  assert.equal(empty.peakIndex, -1)
})

test('groupSamplesByTurn separates turns and weights each turn independently', () => {
  const { groupSamplesByTurn } = exports.__internals
  const samples = [
    sample({ turn: 1, step: 1, decodeMs: 2000, outputTokens: 100 }),
    sample({ turn: 1, step: 2, decodeMs: 1000, outputTokens: 300 }),
    sample({ turn: 2, step: 1, decodeMs: 1000, outputTokens: 20 }),
    sample({ turn: 3, step: 1, decodeMs: 1000, outputTokens: 10 }),
    sample({ turn: 3, step: 2, decodeMs: 1000, outputTokens: 90 }),
  ]
  const turns = groupSamplesByTurn(samples)
  assert.deepEqual(turns.map(turn => turn.turn), [3, 2, 1])
  const [third, second, first] = turns
  assert.deepEqual(third.samples.map(item => item.step), [1, 2])
  assert.equal(third.summary.avg, 50)
  assert.equal(third.summary.outputTokens, 100)
  assert.equal(third.summary.decodeMs, 2000)
  assert.equal(third.summary.peak.speed, 90)
  assert.equal(second.summary.avg, 20)
  assert.equal(second.samples.length, 1)
  assert.equal(first.summary.avg, 400 / 3)
  assert.equal(first.summary.outputTokens, 400)
  assert.equal(first.summary.peak.speed, 300)
  assert.equal(first.samples.length, 2)
  assert.notEqual(first.summary.avg, third.summary.avg)
  assert.notEqual(first.summary.avg, second.summary.avg)
  assert.deepEqual(groupSamplesByTurn([]), [])
})

test('buildTurnBands partitions the one global chart by contiguous sample ranges', () => {
  const { buildChartGeometry, buildTurnBands } = exports.__internals
  const samples = [
    sample({ turn: 1, step: 1 }),
    sample({ turn: 1, step: 2 }),
    sample({ turn: 2, step: 1 }),
    sample({ turn: 2, step: 2 }),
    sample({ turn: 3, step: 1 }),
  ]
  const geometry = buildChartGeometry(samples, 640)
  assert.deepEqual(geometry.points.map(point => point.x), [44, 191, 338, 485, 632])
  const bands = buildTurnBands(samples, geometry)
  assert.deepEqual(bands.map(band => band.turn), [1, 2, 3])
  assert.deepEqual(bands.map(band => [band.start, band.end]), [[0, 1], [2, 3], [4, 4]])
  assert.equal(bands[0].x0, 44)
  assert.equal(bands[0].x1, 264.5)
  assert.equal(bands[0].width, 220.5)
  assert.equal(bands[1].x0, 264.5)
  assert.equal(bands[1].x1, 558.5)
  assert.equal(bands[1].width, 294)
  assert.equal(bands[2].x0, 558.5)
  assert.equal(bands[2].x1, 632)
  assert.equal(bands[2].width, 73.5)
  assert.deepEqual(buildTurnBands([], geometry), [])
})

test('niceScale gives tidy ticks for zero, fractional, and large ranges', () => {
  const { niceScale } = exports.__internals
  assert.deepEqual(niceScale(100), { max: 100, step: 25, ticks: [0, 25, 50, 75, 100] })
  assert.deepEqual(niceScale(88), { max: 100, step: 25, ticks: [0, 25, 50, 75, 100] })
  assert.deepEqual(niceScale(7.3), { max: 8, step: 2, ticks: [0, 2, 4, 6, 8] })
  assert.deepEqual(niceScale(0), { max: 1, step: 0.25, ticks: [0, 0.25, 0.5, 0.75, 1] })
  assert.deepEqual(niceScale(5000), { max: 6000, step: 2000, ticks: [0, 2000, 4000, 6000] })
  assert.deepEqual(niceScale(-5), { max: 1, step: 0.25, ticks: [0, 0.25, 0.5, 0.75, 1] })
})

test('chart geometry maps zero and peak speeds into the plot bounds', () => {
  const { buildChartGeometry } = exports.__internals
  const samples = [
    sample({ decodeMs: 1000, outputTokens: 0 }),
    sample({ decodeMs: 1000, outputTokens: 100 }),
  ]
  const geo = buildChartGeometry(samples, 600, 288)
  assert.equal(geo.width, 600)
  assert.equal(geo.height, 288)
  assert.equal(geo.plot.left, 44)
  assert.equal(geo.plot.top, 22)
  assert.equal(geo.plot.width, 548)
  assert.equal(geo.plot.height, 240)
  assert.equal(geo.points[0].x, 44)
  assert.equal(geo.points[1].x, 592)
  assert.equal(geo.points[0].y, 262)
  assert.equal(geo.points[1].y, 22)
  assert.equal(geo.line, 'M44 262 L592 22')
  assert.equal(geo.area, 'M44 262 L44 262 L592 22 L592 262 Z')
  assert.equal(geo.maxSpeed, 100)
  assert.deepEqual(geo.yTicks.map(tick => tick.value), [0, 25, 50, 75, 100])

  const single = buildChartGeometry([sample({ decodeMs: 1000, outputTokens: 20 })], 600)
  assert.equal(single.points[0].x, 44 + 548 / 2)
  assert.equal(single.points[0].y, 22)
  assert.equal(single.line, 'M318 22')
  assert.equal(single.area, 'M318 262 L318 22 L318 262 Z')

  const flat = buildChartGeometry([
    sample({ outputTokens: 0 }),
    sample({ outputTokens: 0 }),
  ], 280)
  assert.equal(flat.width, 280)
  assert.equal(flat.points.every(point => point.y === 262), true)
  assert.equal(flat.maxSpeed, 1)
  assert.equal(buildChartGeometry([], 100).width, 240)
  assert.equal(buildChartGeometry([], 600).points.length, 0)
})

test('pointer mapping selects the nearest sample and clamps at the edges', () => {
  const { buildChartGeometry, sampleIndexAtSvgX } = exports.__internals
  const samples = [sample(), sample({ step: 2 }), sample({ step: 3 })]
  const geo = buildChartGeometry(samples, 640)
  assert.equal(geo.points[0].x, 44)
  assert.equal(geo.points[1].x, 338)
  assert.equal(geo.points[2].x, 632)
  assert.equal(sampleIndexAtSvgX(geo.points[0].x, geo, 3), 0)
  assert.equal(sampleIndexAtSvgX(geo.points[1].x, geo, 3), 1)
  assert.equal(sampleIndexAtSvgX(geo.points[2].x, geo, 3), 2)
  assert.equal(sampleIndexAtSvgX(0, geo, 3), 0)
  assert.equal(sampleIndexAtSvgX(1000, geo, 3), 2)
  assert.equal(sampleIndexAtSvgX(geo.plot.left, geo, 1), 0)
  assert.equal(sampleIndexAtSvgX(geo.plot.left, geo, 0), -1)
})

test('number, speed, duration, and clock formatters are localized and guarded', () => {
  const {
    formatSpeed, formatSpeedNumber, formatTokens, formatCompactTokens,
    formatDuration, formatClock, formatTick,
  } = exports.__internals
  const en = exports.__internals.makeTranslator('en-US')
  const zh = exports.__internals.makeTranslator('zh-CN')
  assert.equal(formatSpeedNumber(123.44, 'en-US'), '123.4')
  assert.equal(formatSpeed(123.44, 'en-US', en), '123.4 tok/s')
  assert.equal(formatSpeed(0, 'zh-CN', zh), '0.0 tok/s')
  assert.equal(formatSpeed(Infinity, 'en-US', en), '— tok/s')
  assert.equal(formatTokens(1234567, 'en-US'), '1,234,567')
  assert.equal(formatCompactTokens(999, 'en-US'), '999')
  assert.equal(formatCompactTokens(1500, 'en-US'), '1.5K')
  assert.equal(formatCompactTokens(2_500_000, 'en-US'), '2.5M')
  assert.equal(formatCompactTokens(1_200_000_000, 'en-US'), '1.2B')
  assert.equal(formatCompactTokens(3_000_000_000_000, 'en-US'), '3T')
  assert.equal(formatDuration(18_400, 'en-US', en), '18.4s')
  assert.equal(formatDuration(18_400, 'zh-CN', zh), '18.4 秒')
  assert.equal(formatDuration(162_000, 'en-US', en), '2m 42s')
  assert.equal(formatDuration(162_000, 'zh-CN', zh), '2 分 42 秒')
  assert.equal(formatDuration(NaN, 'en-US', en), '—')
  assert.match(formatClock(Date.UTC(2026, 0, 2, 4, 5, 6), 'en-US'), /^\d{2}:\d{2}:\d{2}$/)
  assert.equal(formatClock(NaN, 'en-US'), '—')
  assert.equal(formatTick(25, 'en-US'), '25')
  assert.equal(formatTick(0.25, 'en-US'), '0.25')
})

test('the view is quiet when empty and shows only a live status while generating', async () => {
  const empty = await mountView(undefined)
  const emptyRoot = empty.container.querySelector('[data-token-speed-view]')
  assert.ok(emptyRoot !== null)
  assert.equal(emptyRoot.hasAttribute('data-conversation-composer-overlay'), false)
  const viewCss = [...emptyRoot.querySelectorAll('style')]
    .map(node => node.textContent)
    .join('\n')
    .match(/\.dsh-token-speed-view\s*\{([^}]*)\}/)
  assert.ok(viewCss !== null, 'the view stylesheet declares its root rule')
  assert.match(viewCss[1], /(?:^|\n)\s*z-index:\s*1;/)
  assert.match(viewCss[1], /(?:^|\n)\s*flex:\s*1 1 0;/)
  assert.match(viewCss[1], /(?:^|\n)\s*min-height:\s*0;/)
  assert.match(viewCss[1], /(?:^|\n)\s*margin-block:\s*1px calc\(-1 \* var\(--dsh-composer-height, 152px\)\);/)
  assert.match(viewCss[1], /(?:^|\n)\s*overflow:\s*hidden;/)
  assert.doesNotMatch(viewCss[1], /(?:^|\n)\s*height:\s*100%;/)
  assert.ok(emptyRoot.querySelector(':scope > .dsh-token-speed-scroll') !== null)
  assert.equal(empty.container.querySelector('.dsh-token-speed-empty').textContent, '暂无数据')
  assert.equal(empty.container.querySelector('[data-token-speed-chart]'), null)
  assert.equal(empty.container.querySelector('[data-token-speed-details]'), null)
  await empty.unmount()

  const active = await mountView({ samples: [], active: { turn: 2, step: 3, startTime: 1000 } })
  assert.match(active.container.querySelector('.dsh-token-speed-empty').textContent, /生成中/)
  assert.equal(active.container.querySelector('.dsh-token-speed-empty').textContent.includes('暂无数据'), false)
  assert.ok(active.container.querySelector('.dsh-token-speed-live-dot') !== null)
  assert.equal(active.container.querySelector('[data-token-speed-chart]'), null)
  await active.unmount()
})

test('each turn shows its own weighted speed and expands independently', async () => {
  const samples = [
    sample({ turn: 1, step: 1, decodeMs: 2000, outputTokens: 100 }),
    sample({ turn: 1, step: 2, decodeMs: 1000, outputTokens: 300 }),
    sample({ turn: 2, step: 1, decodeMs: 1000, outputTokens: 20 }),
    sample({ turn: 2, step: 2, decodeMs: 1000, outputTokens: 60 }),
    sample({ turn: 3, step: 1, decodeMs: 2000, outputTokens: 40 }),
  ]
  const view = await mountView({ samples, active: null })
  const overview = view.container.querySelector('.dsh-token-speed-overview').textContent
  assert.equal(overview.includes('全会话'), true)
  assert.equal(overview.includes('轮次 3 · 步骤 5 · 均速 74.3 tok/s'), true)
  const charts = [...view.container.querySelectorAll('[data-token-speed-chart]')]
  assert.equal(charts.length, 1, 'one trend chart covers all turns')
  const chart = charts[0]
  assert.equal(view.container.querySelector('[data-token-speed-turn-body] [data-token-speed-chart]'), null)
  assert.equal(
    chart.getAttribute('aria-label').startsWith('全会话速度曲线：3 轮，5 步，会话均速 74.3 tok/s，峰值 300.0 tok/s'),
    true,
  )
  const bands = [...chart.querySelectorAll('[data-turn-band]')]
  assert.deepEqual(bands.map(node => node.getAttribute('data-turn-band')), ['1', '2', '3'])
  assert.equal(bands[1].getAttribute('fill-opacity'), '0.035')
  assert.equal(chart.textContent.includes('第 1 轮'), true)
  assert.equal(chart.textContent.includes('第 2 轮'), true)

  const turnSections = [...view.container.querySelectorAll('[data-token-speed-turn]')]
  assert.deepEqual(turnSections.map(node => node.getAttribute('data-token-speed-turn')), ['3', '2', '1'])
  const turn3 = view.container.querySelector('[data-token-speed-turn="3"]')
  const turn2 = view.container.querySelector('[data-token-speed-turn="2"]')
  const turn1 = view.container.querySelector('[data-token-speed-turn="1"]')
  assert.equal(turn3.querySelector('.dsh-token-speed-turn-number').textContent, '20.0')
  assert.equal(turn2.querySelector('.dsh-token-speed-turn-number').textContent, '40.0')
  assert.equal(turn1.querySelector('.dsh-token-speed-turn-number').textContent, '133.3')
  assert.equal(turn3.querySelector('.dsh-token-speed-turn-meta').textContent.includes('第 3 轮均速'), true)
  assert.equal(turn3.querySelector('.dsh-token-speed-turn-meta').textContent.includes('1 步'), true)
  assert.equal(turn2.querySelector('.dsh-token-speed-turn-meta').textContent.includes('2 步'), true)
  assert.deepEqual(
    [...turn1.querySelectorAll('.dsh-token-speed-turn-stat dd')].map(node => node.textContent),
    ['400token', '3.0 秒', '300.0tok/s'],
  )
  assert.deepEqual(
    [...turn2.querySelectorAll('.dsh-token-speed-turn-stat dd')].map(node => node.textContent),
    ['80token', '2.0 秒', '60.0tok/s'],
  )

  const toggle3 = turn3.querySelector('[data-token-speed-turn-toggle="3"]')
  const toggle2 = turn2.querySelector('[data-token-speed-turn-toggle="2"]')
  const toggle1 = turn1.querySelector('[data-token-speed-turn-toggle="1"]')
  assert.equal(toggle3.getAttribute('aria-expanded'), 'true')
  assert.equal(toggle3.getAttribute('aria-label'), '收起第 3 轮')
  assert.equal(toggle2.getAttribute('aria-expanded'), 'false')
  assert.equal(toggle2.getAttribute('aria-label'), '展开第 2 轮')
  assert.equal(toggle1.getAttribute('aria-expanded'), 'false')
  assert.ok(view.container.querySelector('[data-token-speed-turn-body="3"]') !== null)
  assert.equal(view.container.querySelector('[data-token-speed-turn-body="2"]'), null)
  assert.equal(view.container.querySelector('[data-token-speed-turn-body="1"]'), null)
  assert.equal(view.container.querySelector('[data-token-speed-turn-body="3"]').querySelectorAll('tbody tr').length, 1)

  await click(toggle2)
  assert.equal(toggle2.getAttribute('aria-expanded'), 'true')
  assert.equal(toggle2.getAttribute('aria-label'), '收起第 2 轮')
  const body2 = view.container.querySelector('[data-token-speed-turn-body="2"]')
  assert.ok(body2 !== null)
  assert.equal(body2.querySelector('[data-token-speed-chart]'), null)
  assert.equal(view.container.querySelectorAll('[data-token-speed-chart]').length, 1)
  assert.equal(body2.querySelectorAll('tbody tr').length, 2)
  assert.equal(body2.querySelectorAll('tbody tr')[0].textContent.includes('第 2 轮 · 第 2 步'), true)
  assert.equal(body2.querySelectorAll('tbody tr')[1].textContent.includes('第 2 轮 · 第 1 步'), true)

  await click(toggle3)
  assert.equal(toggle3.getAttribute('aria-expanded'), 'false')
  assert.equal(view.container.querySelector('[data-token-speed-turn-body="3"]'), null)
  const text = view.container.querySelector('.dsh-token-speed-scroll').textContent
  for (const hint of ['仅统计', '将指针', '方向键', '完整会话', '完成后', '已显示', '展开第']) {
    assert.equal(text.includes(hint), false, `unexpected copy in visible text: ${hint}`)
  }

  await view.render({ samples, active: { turn: 3, step: 2, startTime: 7000 } })
  const live = view.container.querySelector('.dsh-token-speed-overview .dsh-token-speed-live')
  assert.ok(live !== null)
  assert.match(live.textContent, /生成中/)
  await view.unmount()
})

test('ledger paginates inside a turn and a new turn expands without resetting older turns', async () => {
  const firstTurn = Array.from({ length: 25 }, (_, index) => sample({
    turn: 1,
    step: index + 1,
    at: Date.UTC(2026, 0, 2, 4, 0, index),
    decodeMs: 1000 + index * 10,
    outputTokens: 100 + index,
  }))
  const view = await mountView({ samples: firstTurn, active: null }, 'session-a')
  const body1 = () => view.container.querySelector('[data-token-speed-turn-body="1"]')
  assert.equal(view.container.querySelectorAll('[data-token-speed-chart]').length, 1)
  assert.equal(view.container.querySelector('[data-token-speed-turn-body] [data-token-speed-chart]'), null)
  assert.equal(body1().querySelectorAll('tbody tr').length, 20)
  const more = body1().querySelector('.dsh-token-speed-more')
  assert.equal(more.textContent, '更早')
  await click(more)
  assert.equal(body1().querySelectorAll('tbody tr').length, 25)
  assert.equal(body1().querySelector('.dsh-token-speed-more'), null)

  const withSecond = [
    ...firstTurn,
    sample({ turn: 2, step: 1, decodeMs: 1000, outputTokens: 50 }),
    sample({ turn: 2, step: 2, decodeMs: 1000, outputTokens: 70 }),
  ]
  await view.render({ samples: withSecond, active: null }, 'session-a')
  assert.ok(view.container.querySelector('[data-token-speed-turn-body="2"]') !== null)
  assert.ok(view.container.querySelector('[data-token-speed-turn-body="1"]') !== null)
  assert.equal(body1().querySelectorAll('tbody tr').length, 25)
  assert.deepEqual(
    [...view.container.querySelectorAll('[data-token-speed-turn]')].map(node => node.getAttribute('data-token-speed-turn')),
    ['2', '1'],
  )

  await view.render({ samples: withSecond, active: null }, 'session-b')
  assert.ok(view.container.querySelector('[data-token-speed-turn-body="2"]') !== null)
  assert.equal(view.container.querySelector('[data-token-speed-turn-body="1"]'), null)
  assert.equal(view.container.querySelector('[data-token-speed-turn="1"] [data-token-speed-turn-toggle="1"]').getAttribute('aria-expanded'), 'false')
  await view.unmount()
})

test('bad projection data is filtered before rendering and never throws', async () => {
  const view = await mountView({
    samples: [
      sample({ decodeMs: 0 }),
      sample({ turn: -1 }),
      sample({ turn: 3, step: 4, decodeMs: 1000, outputTokens: 75 }),
    ],
    active: null,
  })
  assert.equal(view.container.querySelector('.dsh-token-speed-overview').textContent.includes('轮次 1 · 步骤 1 · 均速 75.0 tok/s'), true)
  assert.equal(view.container.querySelectorAll('[data-token-speed-chart]').length, 1)
  const turn = view.container.querySelector('[data-token-speed-turn="3"]')
  assert.equal(turn.querySelector('.dsh-token-speed-turn-number').textContent, '75.0')
  assert.equal(turn.querySelectorAll('tbody tr').length, 1)
  await view.unmount()
})

test('chart pointer hover updates the tooltip imperatively without a React render', async () => {
  const samples = [
    sample({ turn: 1, step: 1, decodeMs: 1000, outputTokens: 100 }),
    sample({ turn: 1, step: 2, decodeMs: 1000, outputTokens: 300 }),
    sample({ turn: 2, step: 1, decodeMs: 1000, outputTokens: 20 }),
    sample({ turn: 2, step: 2, decodeMs: 1000, outputTokens: 60 }),
  ]
  const view = await mountView({ samples, active: null }, 'session-a', { profile: true })
  const chart = view.container.querySelector('[data-token-speed-chart]')
  const tooltip = chart.querySelector('.dsh-token-speed-tooltip')
  const marker = chart.querySelector('circle[visibility]')
  assert.equal(tooltip.style.opacity, '0')
  stubRect(chart, 100, 200, 640, 288)
  const commitsBefore = view.commits()

  await pointerMove(chart, 100 + 240, 200 + 120)
  assert.equal(tooltip.style.opacity, '1')
  assert.equal(tooltip.style.visibility, 'visible')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-title').textContent, '第 1 轮 · 第 2 步')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-speed').textContent, '300.0 tok/s')
  assert.match(chart.querySelector('.dsh-token-speed-tooltip-meta').textContent, /^300 token · 1\.0 秒 · \d{2}:\d{2}:\d{2}$/)
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-turn').textContent, '第 1 轮均速 200.0 tok/s')
  assert.match(tooltip.style.transform, /^translate3d\(240px, 120px, 0\) translate\(-50%, -100%\)$/)
  assert.equal(marker.getAttribute('visibility'), 'visible')
  assert.equal(marker.getAttribute('cx'), '240')
  assert.equal(marker.getAttribute('cy'), '22')
  assert.match(chart.querySelector('.dsh-token-speed-sr').textContent, /第 1 轮 · 第 2 步 300\.0 tok\/s .* 第 1 轮均速 200\.0 tok\/s$/)
  assert.equal(view.commits(), commitsBefore, 'hover must not re-render React')

  await pointerMove(chart, 100 + 436, 200 + 180)
  assert.equal(view.commits(), commitsBefore, 'moving between points must not re-render React')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-title').textContent, '第 2 轮 · 第 1 步')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-speed').textContent, '20.0 tok/s')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-turn').textContent, '第 2 轮均速 40.0 tok/s')
  assert.equal(marker.getAttribute('cx'), '436')
  assert.equal(marker.getAttribute('cy'), '246')

  await act(async () => {
    chart.dispatchEvent(new dom.window.MouseEvent('pointerout', {
      bubbles: true, cancelable: true, relatedTarget: document.body,
    }))
  })
  assert.equal(tooltip.style.opacity, '0')
  assert.equal(tooltip.style.visibility, 'hidden')
  assert.equal(marker.getAttribute('visibility'), 'hidden')
  assert.equal(view.commits(), commitsBefore)
  await view.unmount()
})

test('keyboard arrow keys move the selected step imperative and expose it to assistive tech', async () => {
  const samples = [
    sample({ turn: 1, step: 1, decodeMs: 1000, outputTokens: 100 }),
    sample({ turn: 1, step: 2, decodeMs: 1000, outputTokens: 300 }),
    sample({ turn: 2, step: 1, decodeMs: 1000, outputTokens: 20 }),
    sample({ turn: 2, step: 2, decodeMs: 1000, outputTokens: 60 }),
  ]
  const view = await mountView({ samples, active: null }, 'session-a', { profile: true })
  const chart = view.container.querySelector('[data-token-speed-chart]')
  const tooltip = chart.querySelector('.dsh-token-speed-tooltip')
  stubRect(chart, 100, 200, 640, 288)
  const commitsBefore = view.commits()
  const key = async (name) => {
    await act(async () => {
      chart.dispatchEvent(new dom.window.KeyboardEvent('keydown', {
        key: name, bubbles: true, cancelable: true,
      }))
    })
  }
  await key('ArrowLeft')
  assert.equal(tooltip.style.opacity, '1')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-title').textContent, '第 2 轮 · 第 1 步')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-speed').textContent, '20.0 tok/s')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-turn').textContent, '第 2 轮均速 40.0 tok/s')
  assert.equal(view.commits(), commitsBefore)
  await key('ArrowLeft')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-title').textContent, '第 1 轮 · 第 2 步')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-speed').textContent, '300.0 tok/s')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-turn').textContent, '第 1 轮均速 200.0 tok/s')
  await key('Home')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-title').textContent, '第 1 轮 · 第 1 步')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-speed').textContent, '100.0 tok/s')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-turn').textContent, '第 1 轮均速 200.0 tok/s')
  await key('End')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-title').textContent, '第 2 轮 · 第 2 步')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-speed').textContent, '60.0 tok/s')
  assert.equal(chart.querySelector('.dsh-token-speed-tooltip-turn').textContent, '第 2 轮均速 40.0 tok/s')
  assert.equal(view.commits(), commitsBefore)
  await act(async () => {
    chart.focus()
    chart.blur()
  })
  assert.equal(tooltip.style.visibility, 'hidden')
  await view.unmount()
})

test('a new settled sample updates the global trend chart and per-turn stats', async () => {
  const first = { samples: [sample({ turn: 1, step: 1, decodeMs: 1000, outputTokens: 100 })], active: null }
  const view = await mountView(first)
  assert.equal(view.container.querySelector('.dsh-token-speed-overview').textContent.includes('轮次 1 · 步骤 1 · 均速 100.0 tok/s'), true)
  assert.equal(view.container.querySelector('.dsh-token-speed-turn-number').textContent, '100.0')
  assert.equal(view.container.querySelectorAll('tbody tr').length, 1)
  assert.equal(view.container.querySelectorAll('[data-token-speed-chart]').length, 1)
  assert.equal(view.container.querySelector('[data-token-speed-turn-body] [data-token-speed-chart]'), null)
  assert.equal(view.container.querySelectorAll('[data-turn-band]').length, 1)
  await view.render({
    samples: [
      ...first.samples,
      sample({ turn: 1, step: 2, decodeMs: 2000, outputTokens: 300 }),
    ],
    active: null,
  })
  assert.equal(view.container.querySelector('.dsh-token-speed-overview').textContent.includes('轮次 1 · 步骤 2 · 均速 133.3 tok/s'), true)
  assert.equal(view.container.querySelector('.dsh-token-speed-turn-number').textContent, '133.3')
  assert.equal(view.container.querySelectorAll('tbody tr').length, 2)
  assert.equal(view.container.querySelectorAll('tbody tr')[0].textContent.includes('第 1 轮 · 第 2 步'), true)
  assert.equal(view.container.querySelectorAll('[data-token-speed-chart]').length, 1)
  assert.equal(
    view.container.querySelector('[data-token-speed-chart]').getAttribute('aria-label').startsWith('全会话速度曲线：1 轮，2 步，会话均速 133.3 tok/s，峰值 150.0 tok/s'),
    true,
  )
  await view.unmount()
})
