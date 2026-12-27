/**
 * Browser half of the Token speed curve plugin.
 *
 * Registers one Conversation View tab to the right of Trajectory. The view
 * reads the Host projection `tokenSpeedTrace`; it never folds Session events
 * or writes a log. Chart hover is painted imperatively so moving the pointer
 * never re-renders the React tree.
 */

window.__ModuleLoader__.load({
  id: 'dsh-plugin-token-speed',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useId, useMemo, useRef, useState } = React

    const NS = 'token-speed'
    const PAGE_SIZE = 20
    const CHART_HEIGHT = 288
    const EMPTY_SAMPLES = Object.freeze([])

    //#region locale

    const zh = {
      'view.label': '速度',
      'status.active': '生成中',
      'empty': '暂无数据',
      'overview.title': '全会话',
      'overview.summary': '轮次 {turns} · 步骤 {steps} · 均速 {avg}',
      'turn.avgLabel': '第 {turn} 轮均速',
      'turn.label': '第 {turn} 轮',
      'turn.oneStep': '1 步',
      'turn.steps': '{count} 步',
      'turn.expand': '展开第 {turn} 轮',
      'turn.collapse': '收起第 {turn} 轮',
      'summary.peak': '峰值',
      'summary.output': '输出',
      'summary.decode': '解码',
      'unit.tps': 'tok/s',
      'unit.token': 'token',
      'chart.aria': '全会话速度曲线：{turnCount} 轮，{count} 步，会话均速 {avg}，峰值 {peak}。使用左右方向键逐点查看。',
      'tooltip.heading': '第 {turn} 轮 · 第 {step} 步',
      'tooltip.meta': '{tokens} token · {duration} · {time}',
      'tooltip.turnSpeed': '第 {turn} 轮均速 {speed}',
      'details.index': '序号',
      'details.step': '步骤',
      'details.time': '完成时刻',
      'details.speed': '速度',
      'details.tokens': '输出 token',
      'details.decode': '解码时长',
      'details.more': '更早',
      'duration.seconds': '{value} 秒',
      'duration.minutes': '{minutes} 分 {seconds} 秒',
    }

    const en = {
      'view.label': 'Speed',
      'status.active': 'Generating',
      'empty': 'No data yet',
      'overview.title': 'Session',
      'overview.summary': 'Turns {turns} · Steps {steps} · Average {avg}',
      'turn.avgLabel': 'Turn {turn} average',
      'turn.label': 'Turn {turn}',
      'turn.oneStep': '1 step',
      'turn.steps': '{count} steps',
      'turn.expand': 'Expand turn {turn}',
      'turn.collapse': 'Collapse turn {turn}',
      'summary.peak': 'Peak',
      'summary.output': 'Output',
      'summary.decode': 'Decode',
      'unit.tps': 'tok/s',
      'unit.token': 'tokens',
      'chart.aria': 'Session speed curve: {turnCount} turns, {count} steps, session average {avg}, peak {peak}. Use Left and Right arrows to inspect points.',
      'tooltip.heading': 'Turn {turn} · Step {step}',
      'tooltip.meta': '{tokens} tokens · {duration} · {time}',
      'tooltip.turnSpeed': 'Turn {turn} average {speed}',
      'details.index': 'No.',
      'details.step': 'Step',
      'details.time': 'Finished',
      'details.speed': 'Speed',
      'details.tokens': 'Output',
      'details.decode': 'Decode',
      'details.more': 'Earlier',
      'duration.seconds': '{value}s',
      'duration.minutes': '{minutes}m {seconds}s',
    }

    function dictForLocale(locale) {
      return typeof locale === 'string' && locale.toLowerCase().startsWith('zh') ? zh : en
    }

    function makeTranslator(locale) {
      const dictionary = dictForLocale(locale)
      return (key, params) => {
        const template = dictionary[key] ?? en[key] ?? key
        if (params === undefined) return template
        return template.replace(/\{(\w+)\}/g, (_, name) => (
          Object.hasOwn(params, name) ? String(params[name]) : `{${name}}`
        ))
      }
    }

    //#endregion

    //#region pure helpers

    const isFiniteNumber = value => typeof value === 'number' && Number.isFinite(value)
    const isNonNegativeInt = value => Number.isInteger(value) && value >= 0

    function isValidSample(sample) {
      return typeof sample === 'object'
        && sample !== null
        && isNonNegativeInt(sample.turn)
        && isNonNegativeInt(sample.step)
        && isFiniteNumber(sample.at)
        && sample.at >= 0
        && isFiniteNumber(sample.decodeMs)
        && sample.decodeMs > 0
        && isFiniteNumber(sample.outputTokens)
        && sample.outputTokens >= 0
    }

    function sanitizeSamples(value) {
      if (!Array.isArray(value)) return EMPTY_SAMPLES
      let clean = null
      for (const candidate of value) {
        if (!isValidSample(candidate)) continue
        if (clean === null) clean = []
        clean.push({
          turn: candidate.turn,
          step: candidate.step,
          at: candidate.at,
          decodeMs: candidate.decodeMs,
          outputTokens: candidate.outputTokens,
        })
      }
      return clean === null ? EMPTY_SAMPLES : clean
    }

    function sanitizeActive(value) {
      if (typeof value !== 'object' || value === null) return null
      if (!isNonNegativeInt(value.turn) || !isNonNegativeInt(value.step)) return null
      if (!isFiniteNumber(value.startTime) || value.startTime < 0) return null
      return { turn: value.turn, step: value.step, startTime: value.startTime }
    }

    function speedOf(sample) {
      return sample.outputTokens / (sample.decodeMs / 1000)
    }

    function computeSummary(samples) {
      let outputTokens = 0
      let decodeMs = 0
      let peak = null
      for (let index = 0; index < samples.length; index += 1) {
        const sample = samples[index]
        const speed = speedOf(sample)
        outputTokens += sample.outputTokens
        decodeMs += sample.decodeMs
        if (peak === null || speed > peak.speed) peak = { sample, speed, index }
      }
      const latest = samples.length === 0
        ? null
        : { sample: samples[samples.length - 1], speed: speedOf(samples[samples.length - 1]), index: samples.length - 1 }
      return {
        count: samples.length,
        outputTokens,
        decodeMs,
        avg: decodeMs > 0 ? outputTokens / (decodeMs / 1000) : null,
        latest,
        peak,
        peakIndex: peak === null ? -1 : peak.index,
      }
    }

    function groupSamplesByTurn(samples) {
      const groups = new Map()
      for (const sample of samples) {
        let list = groups.get(sample.turn)
        if (list === undefined) {
          list = []
          groups.set(sample.turn, list)
        }
        list.push(sample)
      }
      const turns = []
      for (const [turn, list] of groups) {
        turns.push({ turn, samples: list, summary: computeSummary(list) })
      }
      return turns.reverse()
    }

    function buildTurnBands(samples, geometry) {
      const count = samples.length
      if (count === 0) return []
      const bands = []
      let start = 0
      for (let index = 1; index <= count; index += 1) {
        if (index < count && samples[index].turn === samples[start].turn) continue
        const x0 = start === 0
          ? geometry.plot.left
          : roundCoordinate((geometry.points[start - 1].x + geometry.points[start].x) / 2)
        const x1 = index === count
          ? roundCoordinate(geometry.plot.left + geometry.plot.width)
          : roundCoordinate((geometry.points[index - 1].x + geometry.points[index].x) / 2)
        bands.push({
          turn: samples[start].turn,
          start,
          end: index - 1,
          x0,
          x1,
          width: x1 - x0,
          index: bands.length,
        })
        start = index
      }
      return bands
    }

    function niceScale(maxValue, targetTicks = 4) {
      const max = isFiniteNumber(maxValue) && maxValue > 0 ? maxValue : 1
      const rough = max / targetTicks
      const magnitude = 10 ** Math.floor(Math.log10(rough))
      const residual = rough / magnitude
      const factor = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 2.5 ? 2.5 : residual <= 5 ? 5 : 10
      const step = Number((factor * magnitude).toPrecision(12))
      const top = Number((Math.ceil(max / step) * step).toPrecision(12))
      const ticks = []
      const count = Math.round(top / step)
      for (let index = 0; index <= count; index += 1) {
        ticks.push(Number((index * step).toPrecision(12)))
      }
      return { max: top, step, ticks }
    }

    function clamp(value, min, max) {
      return Math.max(min, Math.min(max, value))
    }

    function roundCoordinate(value) {
      return Math.round(value * 100) / 100
    }

    function buildChartGeometry(samples, width, height = CHART_HEIGHT) {
      const w = Math.max(240, isFiniteNumber(width) ? width : 640)
      const h = Math.max(160, isFiniteNumber(height) ? height : CHART_HEIGHT)
      const plot = {
        left: 44,
        top: 22,
        width: Math.max(1, w - 44 - 8),
        height: Math.max(1, h - 22 - 26),
      }
      const bottom = plot.top + plot.height
      const speeds = samples.map(speedOf)
      const maxSpeed = speeds.length > 0 ? Math.max(...speeds) : 0
      const scale = niceScale(maxSpeed, 4)
      const count = samples.length
      const points = samples.map((sample, index) => ({
        sample,
        speed: speeds[index],
        index,
        x: count === 1
          ? plot.left + plot.width / 2
          : plot.left + (index / (count - 1)) * plot.width,
        y: plot.top + plot.height * (1 - speeds[index] / scale.max),
      }))
      const line = points.length === 0
        ? ''
        : points.map((point, index) => (
            `${index === 0 ? 'M' : 'L'}${roundCoordinate(point.x)} ${roundCoordinate(point.y)}`
          )).join(' ')
      const area = points.length === 0
        ? ''
        : `M${roundCoordinate(points[0].x)} ${roundCoordinate(bottom)} `
          + points.map(point => `L${roundCoordinate(point.x)} ${roundCoordinate(point.y)}`).join(' ')
          + ` L${roundCoordinate(points[points.length - 1].x)} ${roundCoordinate(bottom)} Z`
      return {
        width: w,
        height: h,
        plot,
        points,
        line,
        area,
        maxSpeed: scale.max,
        yTicks: scale.ticks.map(value => ({
          value,
          y: plot.top + plot.height * (1 - value / scale.max),
        })),
      }
    }

    function sampleIndexAtSvgX(svgX, geometry, count) {
      if (count <= 0) return -1
      if (count === 1) return 0
      const ratio = (svgX - geometry.plot.left) / geometry.plot.width
      return clamp(Math.round(ratio * (count - 1)), 0, count - 1)
    }

    function formatSpeedNumber(value, locale) {
      if (!isFiniteNumber(value)) return '—'
      return new Intl.NumberFormat(locale, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(value)
    }

    function formatSpeed(value, locale, t) {
      return `${formatSpeedNumber(value, locale)} ${t('unit.tps')}`
    }

    function formatTokens(value, locale) {
      if (!isFiniteNumber(value)) return '—'
      return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)
    }

    function formatCompactTokens(value, locale) {
      if (!isFiniteNumber(value)) return '—'
      if (value < 1000) return formatTokens(value, locale)
      const units = [
        { limit: 1e6, suffix: 'K' },
        { limit: 1e9, suffix: 'M' },
        { limit: 1e12, suffix: 'B' },
        { limit: Infinity, suffix: 'T' },
      ]
      let divisor = 1000
      let suffix = 'K'
      for (const unit of units) {
        if (value < unit.limit) {
          suffix = unit.suffix
          break
        }
        divisor *= 1000
        suffix = unit.suffix
      }
      return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value / divisor)}${suffix}`
    }

    function formatDuration(ms, locale, t) {
      if (!isFiniteNumber(ms) || ms < 0) return '—'
      if (ms < 60000) {
        const seconds = new Intl.NumberFormat(locale, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        }).format(ms / 1000)
        return t('duration.seconds', { value: seconds })
      }
      const totalSeconds = Math.max(0, Math.round(ms / 1000))
      return t('duration.minutes', {
        minutes: Math.floor(totalSeconds / 60),
        seconds: String(totalSeconds % 60).padStart(2, '0'),
      })
    }

    function formatClock(ms, locale) {
      if (!isFiniteNumber(ms)) return '—'
      return new Intl.DateTimeFormat(locale, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }).format(new Date(ms))
    }

    function formatTick(value, locale) {
      return new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(value)
    }

    //#endregion

    //#region styles

    const CSS = `
.dsh-token-speed-view {
  box-sizing: border-box;
  isolation: isolate;
  container: token-speed / inline-size;
  display: flex;
  flex-direction: column;
  z-index: 1;
  flex: 1 1 0;
  min-height: 0;
  margin-block: 1px calc(-1 * var(--dsh-composer-height, 152px));
  overflow: hidden;
  padding-bottom: calc(var(--dsh-composer-height, 152px) + 8px);
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 12px;
  line-height: 1.5;
}
.dsh-token-speed-scroll {
  box-sizing: border-box;
  flex: 1;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior-y: none;
}
.dsh-token-speed-inner {
  box-sizing: border-box;
  width: 100%;
  max-width: 980px;
  margin: 0 auto;
  padding: 36px 32px 28px;
}
.dsh-token-speed-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.dsh-token-speed-overview {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dsh-token-speed-overview-main {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 14px;
  min-width: 0;
}
.dsh-token-speed-overview-title {
  color: var(--dsw-alias-label-primary);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.18em;
  line-height: 1.4;
}
.dsh-token-speed-overview-summary {
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  letter-spacing: 0.08em;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}
.dsh-token-speed-live {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  letter-spacing: 0.12em;
  line-height: 1.4;
}
.dsh-token-speed-live-dot {
  display: inline-block;
  width: 5px;
  height: 5px;
  flex: none;
  border-radius: 50%;
  background: var(--dsw-alias-brand-primary);
  animation: dsh-token-speed-pulse 1.8s ease-in-out infinite;
}
.dsh-token-speed-turns {
  margin-top: 26px;
  border-top: 1px solid var(--dsw-alias-border-l1);
}
.dsh-token-speed-turn {
  padding: 24px 0 28px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dsh-token-speed-turn:last-child {
  padding-bottom: 4px;
  border-bottom: none;
}
.dsh-token-speed-turn-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto 26px;
  align-items: start;
  gap: 20px;
}
.dsh-token-speed-turn-primary {
  grid-column: 1;
  grid-row: 1;
  min-width: 0;
}
.dsh-token-speed-turn-meta {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 12px;
}
.dsh-token-speed-turn-label {
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.18em;
  line-height: 1.4;
}
.dsh-token-speed-turn-count {
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  letter-spacing: 0.12em;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}
.dsh-token-speed-turn-average {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-top: 11px;
  color: var(--dsw-alias-label-primary);
  white-space: nowrap;
}
.dsh-token-speed-turn-number {
  color: var(--dsw-alias-label-primary);
  font-size: clamp(38px, 5.2vw, 52px);
  font-weight: 300;
  letter-spacing: -0.05em;
  line-height: 0.9;
  font-variant-numeric: tabular-nums;
}
.dsh-token-speed-turn-unit {
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  font-weight: 400;
  letter-spacing: 0.08em;
}
.dsh-token-speed-turn-stats {
  display: grid;
  grid-column: 2;
  grid-row: 1;
  grid-template-columns: repeat(3, auto);
  margin: 0;
}
.dsh-token-speed-turn-stat {
  min-width: 0;
  padding: 0 18px 0 20px;
  border-left: 1px solid var(--dsw-alias-border-l1);
}
.dsh-token-speed-turn-stat:last-child {
  padding-right: 0;
}
.dsh-token-speed-turn-stat dt {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  font-weight: 500;
  letter-spacing: 0.16em;
  line-height: 1.4;
  white-space: nowrap;
}
.dsh-token-speed-turn-stat dd {
  margin: 7px 0 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  font-size: 15px;
  font-weight: 400;
  letter-spacing: -0.01em;
  line-height: 1.15;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.dsh-token-speed-turn-stat dd small {
  margin-left: 4px;
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  font-weight: 400;
  letter-spacing: 0.04em;
}
.dsh-token-speed-turn-toggle {
  display: inline-flex;
  grid-column: 3;
  grid-row: 1;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: none;
  border-radius: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.dsh-token-speed-turn-toggle:hover {
  color: var(--dsw-alias-label-primary);
}
.dsh-token-speed-turn-toggle:focus-visible {
  outline: 1px solid var(--dsw-alias-brand-primary);
  outline-offset: 4px;
}
.dsh-token-speed-turn-toggle svg {
  display: block;
  width: 12px;
  height: 12px;
  overflow: visible;
}
.dsh-token-speed-turn-toggle-vertical {
  transition: opacity 0.12s linear;
}
.dsh-token-speed-turn-toggle[aria-expanded="true"] .dsh-token-speed-turn-toggle-vertical {
  opacity: 0;
}
.dsh-token-speed-turn-body {
  min-width: 0;
}
.dsh-token-speed-chart {
  position: relative;
  margin-top: 12px;
  cursor: crosshair;
  user-select: none;
  touch-action: pan-y;
  outline: none;
}
.dsh-token-speed-chart:focus-visible {
  outline: 1px solid var(--dsw-alias-brand-primary);
  outline-offset: 6px;
}
.dsh-token-speed-chart-svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
  pointer-events: none;
  font-family: inherit;
}
.dsh-token-speed-tooltip {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 2;
  min-width: 148px;
  padding: 9px 11px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 4px;
  background: var(--dsw-alias-bg-overlay);
  color: var(--dsw-alias-label-primary);
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  line-height: 1.45;
  will-change: transform;
}
.dsh-token-speed-tooltip-title {
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  font-weight: 500;
  letter-spacing: 0.12em;
  line-height: 1.4;
}
.dsh-token-speed-tooltip-speed {
  margin-top: 3px;
  color: var(--dsw-alias-label-primary);
  font-size: 17px;
  font-weight: 500;
  letter-spacing: -0.015em;
  line-height: 1.2;
}
.dsh-token-speed-tooltip-meta {
  margin-top: 4px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  line-height: 1.4;
}
.dsh-token-speed-tooltip-turn {
  margin-top: 5px;
  padding-top: 5px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-primary);
  font-size: 10.5px;
  line-height: 1.4;
}
.dsh-token-speed-table-wrap {
  margin-top: 24px;
  overflow-x: auto;
}
.dsh-token-speed-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.dsh-token-speed-table th {
  padding: 9px 10px 8px 0;
  border-top: 1px solid var(--dsw-alias-border-l1);
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  font-weight: 500;
  letter-spacing: 0.12em;
  text-align: left;
  white-space: nowrap;
}
.dsh-token-speed-table td {
  padding: 10px 10px 10px 0;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-primary);
  white-space: nowrap;
}
.dsh-token-speed-table th:first-child,
.dsh-token-speed-table td:first-child {
  width: 48px;
  padding-left: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  letter-spacing: 0.04em;
}
.dsh-token-speed-table th:last-child,
.dsh-token-speed-table td:last-child {
  padding-right: 0;
  text-align: right;
}
.dsh-token-speed-table td.dsh-token-speed-speed {
  font-weight: 500;
}
.dsh-token-speed-more {
  margin-top: 16px;
  padding: 0 0 4px;
  border: none;
  border-bottom: 1px solid var(--dsw-alias-label-primary);
  border-radius: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 10px;
  letter-spacing: 0.16em;
  cursor: pointer;
}
.dsh-token-speed-more:hover {
  border-bottom-color: var(--dsw-alias-label-secondary);
  color: var(--dsw-alias-label-secondary);
}
.dsh-token-speed-more:focus-visible {
  outline: 1px solid var(--dsw-alias-brand-primary);
  outline-offset: 4px;
}
.dsh-token-speed-empty {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34vh;
  padding-top: 20px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  letter-spacing: 0.16em;
}
@keyframes dsh-token-speed-pulse {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 1; }
}
@container token-speed (max-width: 760px) {
  .dsh-token-speed-inner { padding: 26px 20px 22px; }
  .dsh-token-speed-turn { padding: 22px 0 26px; }
  .dsh-token-speed-turn-head { grid-template-columns: minmax(0, 1fr) 26px; gap: 18px 14px; }
  .dsh-token-speed-turn-toggle { grid-column: 2; grid-row: 1; }
  .dsh-token-speed-turn-stats { grid-column: 1 / -1; grid-row: 2; grid-template-columns: repeat(3, minmax(0, 1fr)); width: 100%; }
  .dsh-token-speed-turn-stat { padding: 0 10px 0 12px; }
  .dsh-token-speed-turn-stat:first-child { padding-left: 0; border-left: none; }
  .dsh-token-speed-turn-stat:last-child { padding-right: 0; }
  .dsh-token-speed-turn-number { font-size: clamp(40px, 14cqw, 52px); }
}
@container token-speed (max-width: 560px) {
  .dsh-token-speed-table th:nth-child(3),
  .dsh-token-speed-table td:nth-child(3) { display: none; }
  .dsh-token-speed-table { font-size: 11px; }
  .dsh-token-speed-table th, .dsh-token-speed-table td { padding-right: 7px; }
  .dsh-token-speed-turn-stat dd { font-size: 14px; }
  .dsh-token-speed-turn-stat dd small { font-size: 9px; }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-token-speed-live-dot { animation: none; opacity: 1; }
}
`

    //#endregion

    //#region components

    function SpeedChart({ samples, summary, locale, t }) {
      const frameRef = useRef(null)
      const guideRef = useRef(null)
      const markerRef = useRef(null)
      const tooltipRef = useRef(null)
      const tooltipTitleRef = useRef(null)
      const tooltipSpeedRef = useRef(null)
      const tooltipMetaRef = useRef(null)
      const tooltipTurnRef = useRef(null)
      const readoutRef = useRef(null)
      const rectRef = useRef(null)
      const lastIndexRef = useRef(-1)
      const keyboardIndexRef = useRef(-1)
      const [width, setWidth] = useState(640)

      useEffect(() => {
        const element = frameRef.current
        if (element === null) return undefined
        const measure = () => {
          const rect = element.getBoundingClientRect()
          const next = Math.max(240, Math.round(rect.width || 640))
          setWidth(current => (current === next ? current : next))
        }
        measure()
        if (typeof ResizeObserver === 'function') {
          const observer = new ResizeObserver(measure)
          observer.observe(element)
          return () => observer.disconnect()
        }
        if (typeof window !== 'undefined') {
          window.addEventListener('resize', measure)
          return () => window.removeEventListener('resize', measure)
        }
        return undefined
      }, [])

      const geometry = useMemo(
        () => buildChartGeometry(samples, width, CHART_HEIGHT),
        [samples, width],
      )
      const turnBands = useMemo(
        () => buildTurnBands(samples, geometry),
        [samples, geometry],
      )
      const turnSummaries = useMemo(() => {
        const map = new Map()
        for (const group of groupSamplesByTurn(samples)) map.set(group.turn, group.summary)
        return map
      }, [samples])

      const tooltipData = useMemo(() => samples.map(sample => {
        const title = t('tooltip.heading', { turn: sample.turn, step: sample.step })
        const speed = formatSpeed(speedOf(sample), locale, t)
        const meta = t('tooltip.meta', {
          tokens: formatTokens(sample.outputTokens, locale),
          duration: formatDuration(sample.decodeMs, locale, t),
          time: formatClock(sample.at, locale),
        })
        const turnAverage = turnSummaries.get(sample.turn)?.avg ?? null
        const turn = t('tooltip.turnSpeed', {
          turn: sample.turn,
          speed: turnAverage === null ? '—' : formatSpeed(turnAverage, locale, t),
        })
        return { title, speed, meta, turn, readout: `${title} ${speed} ${meta} ${turn}` }
      }), [samples, turnSummaries, locale, t])

      const hide = () => {
        lastIndexRef.current = -1
        guideRef.current?.setAttribute('visibility', 'hidden')
        markerRef.current?.setAttribute('visibility', 'hidden')
        if (tooltipRef.current !== null) {
          tooltipRef.current.style.opacity = '0'
          tooltipRef.current.style.visibility = 'hidden'
        }
        if (readoutRef.current !== null) readoutRef.current.textContent = ''
      }

      useEffect(() => {
        keyboardIndexRef.current = samples.length - 1
        rectRef.current = null
        hide()
      }, [samples, width])

      const paint = (index, x, y) => {
        const point = geometry.points[index]
        const data = tooltipData[index]
        if (point === undefined || data === undefined) return
        if (lastIndexRef.current !== index) {
          if (tooltipTitleRef.current !== null) tooltipTitleRef.current.textContent = data.title
          if (tooltipSpeedRef.current !== null) tooltipSpeedRef.current.textContent = data.speed
          if (tooltipMetaRef.current !== null) tooltipMetaRef.current.textContent = data.meta
          if (tooltipTurnRef.current !== null) tooltipTurnRef.current.textContent = data.turn
          if (readoutRef.current !== null) readoutRef.current.textContent = data.readout
          const guide = guideRef.current
          if (guide !== null) {
            guide.setAttribute('x1', String(point.x))
            guide.setAttribute('x2', String(point.x))
            guide.setAttribute('visibility', 'visible')
          }
          const marker = markerRef.current
          if (marker !== null) {
            marker.setAttribute('cx', String(point.x))
            marker.setAttribute('cy', String(point.y))
            marker.setAttribute('visibility', 'visible')
          }
          lastIndexRef.current = index
        }
        const tooltip = tooltipRef.current
        if (tooltip !== null) {
          tooltip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) translate(-50%, -100%)`
          tooltip.style.opacity = '1'
          tooltip.style.visibility = 'visible'
        }
      }

      const handlePointer = event => {
        if (samples.length === 0) return
        const frame = frameRef.current
        if (frame === null) return
        // Re-measure on every pointer move: the chart can scroll or reflow
        // without a pointerleave, and a cached viewport rect would shift hits/readout.
        const rect = frame.getBoundingClientRect()
        if (rect.width <= 0) return
        rectRef.current = rect
        const planX = clamp(event.clientX - rect.left, 0, rect.width)
        const planY = clamp(event.clientY - rect.top, 0, rect.height)
        const svgX = (planX / rect.width) * geometry.width
        const index = sampleIndexAtSvgX(svgX, geometry, samples.length)
        if (index < 0) return
        paint(
          index,
          clamp(planX, 92, Math.max(92, rect.width - 92)),
          clamp(planY, 104, Math.max(104, rect.height - 2)),
        )
      }

      const handlePointerLeave = () => {
        rectRef.current = null
        hide()
      }

      const handleKeyDown = event => {
        if (samples.length === 0) return
        const current = keyboardIndexRef.current < 0 ? samples.length - 1 : keyboardIndexRef.current
        let next = current
        if (event.key === 'ArrowLeft') next = clamp(current - 1, 0, samples.length - 1)
        else if (event.key === 'ArrowRight') next = clamp(current + 1, 0, samples.length - 1)
        else if (event.key === 'Home') next = 0
        else if (event.key === 'End') next = samples.length - 1
        else return
        event.preventDefault()
        keyboardIndexRef.current = next
        const frame = frameRef.current
        if (frame === null) return
        const rect = frame.getBoundingClientRect()
        if (rect.width <= 0) return
        rectRef.current = rect
        const point = geometry.points[next]
        const scaleX = geometry.width / rect.width
        const scaleY = geometry.height / Math.max(1, rect.height)
        paint(
          next,
          clamp(point.x / scaleX, 92, Math.max(92, rect.width - 92)),
          clamp(point.y / scaleY, 104, Math.max(104, rect.height - 2)),
        )
      }

      const ariaLabel = t('chart.aria', {
        turnCount: turnBands.length,
        count: summary.count,
        avg: summary.avg === null ? '—' : formatSpeed(summary.avg, locale, t),
        peak: summary.peak === null ? '—' : formatSpeed(summary.peak.speed, locale, t),
      })
      const singlePoint = samples.length === 1 ? geometry.points[0] : null

      return h(
        'div',
        {
          ref: frameRef,
          className: 'dsh-token-speed-chart',
          'data-token-speed-chart': '',
          role: 'group',
          tabIndex: 0,
          'aria-label': ariaLabel,
          onPointerMove: handlePointer,
          onPointerDown: handlePointer,
          onPointerLeave: handlePointerLeave,
          onKeyDown: handleKeyDown,
          onBlur: hide,
        },
        h(
          'svg',
          {
            className: 'dsh-token-speed-chart-svg',
            width,
            height: geometry.height,
            viewBox: `0 0 ${geometry.width} ${geometry.height}`,
            'aria-hidden': true,
            focusable: 'false',
          },
          turnBands.map(band => h('rect', {
            key: `band-${band.index}-${band.turn}`,
            'data-turn-band': band.turn,
            x: band.x0,
            y: 10,
            width: band.width,
            height: geometry.height - 12,
            fill: 'var(--dsw-alias-label-primary)',
            fillOpacity: band.index % 2 === 1 ? 0.035 : 0,
          })),
          geometry.yTicks.map(tick => h(
            'g',
            { key: `y-${tick.value}` },
            h('line', {
              x1: geometry.plot.left,
              x2: geometry.plot.left + geometry.plot.width,
              y1: tick.y,
              y2: tick.y,
              stroke: 'var(--dsw-alias-border-l1)',
              strokeWidth: 1,
            }),
            h('text', {
              x: geometry.plot.left - 9,
              y: tick.y + 3.5,
              textAnchor: 'end',
              fontSize: 10,
              fill: 'var(--dsw-alias-label-secondary)',
            }, formatTick(tick.value, locale)),
          )),
          turnBands.map(band => (band.index === 0 ? null : h('line', {
            key: `turn-separator-${band.index}-${band.turn}`,
            x1: band.x0,
            x2: band.x0,
            y1: 10,
            y2: geometry.height - 2,
            stroke: 'var(--dsw-alias-border-l1)',
            strokeWidth: 1,
          }))),
          turnBands.map(band => (band.width < 46 ? null : h('text', {
            key: `turn-label-${band.index}-${band.turn}`,
            x: (band.x0 + band.x1) / 2,
            y: geometry.height - 8,
            textAnchor: 'middle',
            fontSize: 9.5,
            letterSpacing: '0.12em',
            fill: 'var(--dsw-alias-label-secondary)',
          }, t('turn.label', { turn: band.turn })))),
          geometry.area === '' ? null : h('path', {
            d: geometry.area,
            fill: 'var(--dsw-alias-label-primary)',
            fillOpacity: 0.04,
          }),
          geometry.points.length > 1 ? h('path', {
            d: geometry.line,
            fill: 'none',
            stroke: 'var(--dsw-alias-label-primary)',
            strokeWidth: 1.5,
            strokeLinejoin: 'round',
            strokeLinecap: 'round',
          }) : null,
          singlePoint === null ? null : h('circle', {
            cx: singlePoint.x,
            cy: singlePoint.y,
            r: 2.5,
            fill: 'var(--dsw-alias-label-primary)',
          }),
          h('line', {
            ref: guideRef,
            x1: 0,
            x2: 0,
            y1: geometry.plot.top,
            y2: geometry.plot.top + geometry.plot.height,
            stroke: 'var(--dsw-alias-label-secondary)',
            strokeOpacity: 0.35,
            strokeWidth: 1,
            visibility: 'hidden',
          }),
          h('circle', {
            ref: markerRef,
            cx: 0,
            cy: 0,
            r: 3.5,
            fill: 'var(--dsw-alias-bg-base)',
            stroke: 'var(--dsw-alias-label-primary)',
            strokeWidth: 1.5,
            visibility: 'hidden',
          }),
        ),
        h(
          'div',
          { ref: tooltipRef, className: 'dsh-token-speed-tooltip', 'aria-hidden': true },
          h('div', { ref: tooltipTitleRef, className: 'dsh-token-speed-tooltip-title' }),
          h('div', { ref: tooltipSpeedRef, className: 'dsh-token-speed-tooltip-speed' }),
          h('div', { ref: tooltipMetaRef, className: 'dsh-token-speed-tooltip-meta' }),
          h('div', { ref: tooltipTurnRef, className: 'dsh-token-speed-tooltip-turn' }),
        ),
        h('span', {
          ref: readoutRef,
          className: 'dsh-token-speed-sr',
          'aria-live': 'polite',
        }),
      )
    }

    function TurnSection({ turnState, expanded, onToggle, locale, t }) {
      const { turn, samples, summary } = turnState
      const bodyId = `${useId()}-turn`
      const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
      const ordered = useMemo(
        () => samples.map((sample, index) => ({ sample, index })).reverse(),
        [samples],
      )
      const visible = ordered.slice(0, visibleCount)
      const moreCount = Math.min(PAGE_SIZE, samples.length - visibleCount)
      const stepText = samples.length === 1 ? t('turn.oneStep') : t('turn.steps', { count: samples.length })
      return h(
        'section',
        { className: 'dsh-token-speed-turn', 'data-token-speed-turn': turn },
        h(
          'div',
          { className: 'dsh-token-speed-turn-head' },
          h(
            'div',
            { className: 'dsh-token-speed-turn-primary' },
            h(
              'div',
              { className: 'dsh-token-speed-turn-meta' },
              h('span', { className: 'dsh-token-speed-turn-label' }, t('turn.avgLabel', { turn })),
              h('span', { className: 'dsh-token-speed-turn-count' }, stepText),
            ),
            h(
              'div',
              { className: 'dsh-token-speed-turn-average' },
              h('span', { className: 'dsh-token-speed-turn-number' }, formatSpeedNumber(summary.avg ?? 0, locale)),
              h('span', { className: 'dsh-token-speed-turn-unit' }, t('unit.tps')),
            ),
          ),
          h(
            'dl',
            { className: 'dsh-token-speed-turn-stats' },
            h(
              'div',
              { className: 'dsh-token-speed-turn-stat' },
              h('dt', null, t('summary.output')),
              h(
                'dd',
                null,
                formatCompactTokens(summary.outputTokens, locale),
                h('small', null, t('unit.token')),
              ),
            ),
            h(
              'div',
              { className: 'dsh-token-speed-turn-stat' },
              h('dt', null, t('summary.decode')),
              h('dd', null, formatDuration(summary.decodeMs, locale, t)),
            ),
            h(
              'div',
              { className: 'dsh-token-speed-turn-stat' },
              h('dt', null, t('summary.peak')),
              h(
                'dd',
                null,
                formatSpeedNumber(summary.peak?.speed ?? 0, locale),
                h('small', null, t('unit.tps')),
              ),
            ),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'dsh-token-speed-turn-toggle',
              'data-token-speed-turn-toggle': turn,
              'aria-expanded': expanded,
              'aria-controls': expanded ? bodyId : undefined,
              'aria-label': expanded ? t('turn.collapse', { turn }) : t('turn.expand', { turn }),
              title: expanded ? t('turn.collapse', { turn }) : t('turn.expand', { turn }),
              onClick: () => onToggle(turn),
            },
            h(
              'svg',
              { viewBox: '0 0 12 12', 'aria-hidden': true, focusable: 'false' },
              h('path', {
                d: 'M1.5 6h9',
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 1.1,
                strokeLinecap: 'round',
              }),
              h('path', {
                className: 'dsh-token-speed-turn-toggle-vertical',
                d: 'M6 1.5v9',
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 1.1,
                strokeLinecap: 'round',
              }),
            ),
          ),
        ),
        expanded
          ? h(
              'div',
              {
                id: bodyId,
                className: 'dsh-token-speed-turn-body',
                'data-token-speed-turn-body': turn,
              },
              h(
                'div',
                { className: 'dsh-token-speed-table-wrap' },
                h(
                  'table',
                  { className: 'dsh-token-speed-table', 'data-token-speed-details': '' },
                  h(
                    'thead',
                    null,
                    h(
                      'tr',
                      null,
                      h('th', { scope: 'col' }, t('details.index')),
                      h('th', { scope: 'col' }, t('details.step')),
                      h('th', { scope: 'col' }, t('details.time')),
                      h('th', { scope: 'col' }, t('details.speed')),
                      h('th', { scope: 'col' }, t('details.tokens')),
                      h('th', { scope: 'col' }, t('details.decode')),
                    ),
                  ),
                  h(
                    'tbody',
                    null,
                    visible.map(({ sample, index }) => h(
                      'tr',
                      { key: `${sample.turn}-${sample.step}-${sample.at}-${index}` },
                      h('td', null, String(index + 1).padStart(3, '0')),
                      h('td', null, t('tooltip.heading', { turn: sample.turn, step: sample.step })),
                      h('td', null, formatClock(sample.at, locale)),
                      h('td', { className: 'dsh-token-speed-speed' }, formatSpeed(speedOf(sample), locale, t)),
                      h('td', null, formatTokens(sample.outputTokens, locale)),
                      h('td', null, formatDuration(sample.decodeMs, locale, t)),
                    )),
                  ),
                ),
              ),
              moreCount > 0
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-token-speed-more',
                      onClick: () => setVisibleCount(count => count + PAGE_SIZE),
                    },
                    t('details.more'),
                  )
                : null,
            )
          : null,
      )
    }

    function TokenSpeedView(props) {
      const { sessionId, useProjection } = props
      const locale = typeof props.getLocale === 'function' ? props.getLocale() : 'en'
      const t = useMemo(
        () => (typeof props.t === 'function' ? props.t : makeTranslator(locale)),
        [props.t, locale],
      )
      const projection = typeof useProjection === 'function' ? useProjection('tokenSpeedTrace') : undefined
      const rawSamples = projection && typeof projection === 'object' ? projection.samples : undefined
      const rawActive = projection && typeof projection === 'object' ? projection.active : undefined
      const samples = useMemo(() => sanitizeSamples(rawSamples), [rawSamples])
      const active = useMemo(() => sanitizeActive(rawActive), [rawActive])
      const summary = useMemo(() => computeSummary(samples), [samples])
      const turns = useMemo(() => groupSamplesByTurn(samples), [samples])
      const latestTurn = turns.length > 0 ? turns[0].turn : undefined
      const [expandedTurns, setExpandedTurns] = useState(() => (
        latestTurn === undefined ? [] : [latestTurn]
      ))
      const previousSession = useRef(sessionId)
      const previousLatest = useRef(latestTurn)

      useEffect(() => {
        const sessionChanged = previousSession.current !== sessionId
        previousSession.current = sessionId
        if (sessionChanged) {
          previousLatest.current = latestTurn
          setExpandedTurns(latestTurn === undefined ? [] : [latestTurn])
          return
        }
        if (previousLatest.current === latestTurn) return
        previousLatest.current = latestTurn
        if (latestTurn === undefined) return
        setExpandedTurns(current => (current.includes(latestTurn) ? current : [latestTurn, ...current]))
      }, [sessionId, latestTurn])

      const toggleTurn = turn => {
        setExpandedTurns(current => (
          current.includes(turn)
            ? current.filter(id => id !== turn)
            : [turn, ...current]
        ))
      }
      const overviewSummary = t('overview.summary', {
        turns: turns.length,
        steps: samples.length,
        avg: summary.avg === null ? '—' : formatSpeed(summary.avg, locale, t),
      })
      const liveDot = h('span', { className: 'dsh-token-speed-live-dot', 'aria-hidden': true })

      return h(
        'div',
        {
          className: 'dsh-token-speed-view',
          'data-token-speed-view': '',
        },
        h('style', null, CSS),
        h(
          'div',
          { className: 'dsh-token-speed-scroll' },
          h(
            'div',
            { className: 'dsh-token-speed-inner' },
            h('h1', { className: 'dsh-token-speed-sr' }, t('view.label')),
            samples.length === 0
              ? h(
                  'div',
                  { className: 'dsh-token-speed-empty', role: 'status' },
                  active === null ? t('empty') : h(React.Fragment, null, liveDot, h('span', null, t('status.active'))),
                )
              : h(
                  React.Fragment,
                  null,
                  h(
                    'div',
                    { className: 'dsh-token-speed-overview' },
                    h(
                      'div',
                      { className: 'dsh-token-speed-overview-main' },
                      h('span', { className: 'dsh-token-speed-overview-title' }, t('overview.title')),
                      h('span', { className: 'dsh-token-speed-overview-summary' }, overviewSummary),
                    ),
                    active === null
                      ? null
                      : h(
                          'span',
                          { className: 'dsh-token-speed-live', role: 'status' },
                          liveDot,
                          h('span', null, t('status.active')),
                        ),
                  ),
                  h(SpeedChart, { key: sessionId, samples, summary, locale, t }),
                  h(
                    'div',
                    { className: 'dsh-token-speed-turns' },
                    turns.map(turnState => h(TurnSection, {
                      key: `${sessionId}-${turnState.turn}`,
                      turnState,
                      expanded: expandedTurns.includes(turnState.turn),
                      onToggle: toggleTurn,
                      locale,
                      t,
                    })),
                  ),
                ),
          ),
        ),
      )
    }

    //#endregion

    //#region plugin

    const inject = ['slots', 'locale']

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'token-speed: dictionaries')
      const t = ctx.locale.bind(NS)
      const localeInject = () => ({
        getLocale: () => (
          typeof ctx.locale.getSnapshot === 'function'
            ? ctx.locale.getSnapshot()?.active ?? 'en'
            : 'en'
        ),
      })
      ctx.slots.inject('conversation.view', () => ctx.slots.register(
        {
          name: 'conversation.view',
          id: 'token-speed',
          order: 20,
          locale: NS,
          label: () => t('view.label'),
          inject: localeInject,
        },
        TokenSpeedView,
      ))
    }

    //#endregion

    return {
      inject,
      apply,
      __internals: {
        NS, zh, en, PAGE_SIZE, CHART_HEIGHT,
        makeTranslator, sanitizeSamples, sanitizeActive, speedOf, computeSummary, groupSamplesByTurn, buildTurnBands,
        niceScale, buildChartGeometry, sampleIndexAtSvgX,
        formatSpeedNumber, formatSpeed, formatTokens, formatCompactTokens,
        formatDuration, formatClock, formatTick,
        TokenSpeedView, TurnSection, SpeedChart,
      },
    }
  },
})
