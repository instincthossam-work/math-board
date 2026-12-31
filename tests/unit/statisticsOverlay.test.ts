import { describe, expect, it } from 'vitest'
import { DEFAULT_BALANCE_OVERLAY_PREFS } from '../../src/renderer/src/core/balanceOverlay'
import { DEFAULT_CALC_OVERLAY_PREFS } from '../../src/renderer/src/core/calcOverlay'
import { DEFAULT_FRACTION_OVERLAY_PREFS } from '../../src/renderer/src/core/fractionOverlay'
import { pipRect } from '../../src/renderer/src/core/pip'
import { DEFAULT_PLACE_VALUE_OVERLAY_PREFS } from '../../src/renderer/src/core/placeValueOverlay'
import { DEFAULT_RESULT_OVERLAY_PREFS, resultBadgeRect } from '../../src/renderer/src/core/resultOverlay'
import {
  DEFAULT_STATISTICS_OVERLAY_PREFS,
  glyphBars,
  makeStatisticsState,
  sanitizeStatisticsOverlayPrefs,
  STATISTICS_FADE_MS,
  STATISTICS_GLYPH_MAX_BARS,
  STATISTICS_VISIBLE_MS,
  statisticsOverlayAlpha,
  statisticsOverlayVisible,
  statisticsStateVisible,
  type StatisticsLabels
} from '../../src/renderer/src/core/statisticsOverlay'
import { DEFAULT_TIMER_OVERLAY_PREFS, timerBadgeRect } from '../../src/renderer/src/core/timerOverlay'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const overlaps = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

const labels: StatisticsLabels = {
  count: 'count',
  mean: 'mean',
  median: 'median',
  mode: 'mode',
  noMode: 'none',
  range: 'range'
}
const plain = (values: number[], now = 0) => makeStatisticsState(values, labels, now)

describe('statistics overlay preferences', () => {
  it('is on by default sharing the reading corner, and sanitises junk', () => {
    expect(DEFAULT_STATISTICS_OVERLAY_PREFS).toEqual({ enabled: true, corner: 'topLeft' })
    // Every corner already has a default tenant (timer top-right,
    // calculator bottom-left, result bottom-right, balance/fraction/
    // place-value top-left); the statistics badge shares the reading
    // corner and the stacking keeps them apart when several are fresh.
    expect(DEFAULT_STATISTICS_OVERLAY_PREFS.corner).toBe(DEFAULT_BALANCE_OVERLAY_PREFS.corner)
    expect(DEFAULT_STATISTICS_OVERLAY_PREFS.corner).toBe(DEFAULT_FRACTION_OVERLAY_PREFS.corner)
    expect(DEFAULT_STATISTICS_OVERLAY_PREFS.corner).toBe(DEFAULT_PLACE_VALUE_OVERLAY_PREFS.corner)
    expect(DEFAULT_STATISTICS_OVERLAY_PREFS.corner).not.toBe(DEFAULT_TIMER_OVERLAY_PREFS.corner)
    expect(DEFAULT_STATISTICS_OVERLAY_PREFS.corner).not.toBe(DEFAULT_CALC_OVERLAY_PREFS.corner)
    expect(DEFAULT_STATISTICS_OVERLAY_PREFS.corner).not.toBe(DEFAULT_RESULT_OVERLAY_PREFS.corner)
    expect(sanitizeStatisticsOverlayPrefs(null)).toEqual(DEFAULT_STATISTICS_OVERLAY_PREFS)
    expect(sanitizeStatisticsOverlayPrefs('junk')).toEqual(DEFAULT_STATISTICS_OVERLAY_PREFS)
    expect(sanitizeStatisticsOverlayPrefs({ enabled: 'yes', corner: 'middle' })).toEqual(
      DEFAULT_STATISTICS_OVERLAY_PREFS
    )
    expect(sanitizeStatisticsOverlayPrefs({ enabled: false, corner: 'bottomRight' })).toEqual({
      enabled: false,
      corner: 'bottomRight'
    })
  })
})

describe('statistics summary publication', () => {
  it('publishes the measures with localised names and the chart bars', () => {
    // The widget's example data set.
    expect(plain([3, 5, 5, 7, 8, 5], 1000)).toEqual({
      values: [3, 5, 5, 7, 8, 5],
      count: 6,
      mean: 5.5,
      median: 5,
      modes: [5],
      range: 5,
      bars: [
        { height: 1 / 3, isMode: false },
        { height: 1, isMode: true },
        { height: 1 / 3, isMode: false },
        { height: 1 / 3, isMode: false }
      ],
      label: 'count 6 · mean 5.5 · median 5 · mode 5 · range 5',
      publishedAt: 1000
    })
  })

  it('publishes no-mode, multi-mode and single-value readings honestly', () => {
    expect(plain([1, 2, 3])?.label).toBe('count 3 · mean 2 · median 2 · mode none · range 2')
    expect(plain([1, 2, 3])?.modes).toEqual([])
    expect(plain([1, 1, 2, 2, 3])?.label).toBe('count 5 · mean 1.8 · median 2 · mode 1, 2 · range 2')
    expect(plain([7])?.label).toBe('count 1 · mean 7 · median 7 · mode none · range 0')
    expect(plain([7])?.bars).toEqual([{ height: 1, isMode: false }])
    // Negative and decimal values read as the widget cards show them.
    expect(plain([-2.5, 2.5])?.label).toBe('count 2 · mean 0 · median 0 · mode none · range 5')
  })

  it('never publishes an empty data set, so clearing withdraws the badge', () => {
    expect(plain([])).toBeNull()
  })

  it('refuses values outside the widget range instead of burning junk', () => {
    expect(plain([1, Number.NaN])).toBeNull()
    expect(plain([Number.POSITIVE_INFINITY])).toBeNull()
    // Unnormalised: the widget rounds to 2dp and clamps on entry.
    expect(plain([5.555])).toBeNull()
    expect(plain([10000])).toBeNull()
    expect(plain([-10000])).toBeNull()
    // Past the thirty-value cap.
    expect(plain(Array.from({ length: 31 }, () => 1))).toBeNull()
    expect(plain(Array.from({ length: 30 }, () => 1))?.count).toBe(30)
  })

  it('copies the values so later widget edits cannot rewrite a published summary', () => {
    const values = [3, 5, 5]
    const state = plain(values)!
    values.push(100)
    expect(state.values).toEqual([3, 5, 5])
    expect(state.count).toBe(3)
  })
})

describe('statistics glyph bars', () => {
  it('passes narrow charts through as copies', () => {
    const bars = [
      { height: 0.5, isMode: false },
      { height: 1, isMode: true }
    ]
    const out = glyphBars(bars)
    expect(out).toEqual(bars)
    expect(out[0]).not.toBe(bars[0])
  })

  it('aggregates wide charts into buckets keeping the tallest bar and mode flag', () => {
    const bars = Array.from({ length: 30 }, (_, i) => ({
      height: i === 17 ? 1 : 0.25,
      isMode: i === 17
    }))
    const out = glyphBars(bars)
    expect(out.length).toBe(STATISTICS_GLYPH_MAX_BARS)
    expect(Math.max(...out.map((bar) => bar.height))).toBe(1)
    expect(out.filter((bar) => bar.isMode).length).toBe(1)
    expect(out.find((bar) => bar.isMode)?.height).toBe(1)
  })
})

describe('statistics overlay visibility', () => {
  const state = plain([3, 5, 5, 7, 8, 5], 1000)!

  it('shows inside the window, expires exactly at its end, tolerates a backwards clock', () => {
    expect(statisticsStateVisible(state, 1000)).toBe(true)
    expect(statisticsStateVisible(state, 1000 + STATISTICS_VISIBLE_MS - 1)).toBe(true)
    expect(statisticsStateVisible(state, 1000 + STATISTICS_VISIBLE_MS)).toBe(false)
    expect(statisticsStateVisible(state, 500)).toBe(true)
    expect(statisticsStateVisible(null, 1000)).toBe(false)
  })

  it('needs enabled + a board mode + a fresh summary', () => {
    expect(statisticsOverlayVisible(DEFAULT_STATISTICS_OVERLAY_PREFS, 'boardMic', state, 2000)).toBe(true)
    expect(statisticsOverlayVisible(DEFAULT_STATISTICS_OVERLAY_PREFS, 'board', state, 2000)).toBe(true)
    expect(statisticsOverlayVisible(DEFAULT_STATISTICS_OVERLAY_PREFS, 'audio', state, 2000)).toBe(false)
    expect(
      statisticsOverlayVisible({ enabled: false, corner: 'topLeft' }, 'boardMic', state, 2000)
    ).toBe(false)
    expect(statisticsOverlayVisible(DEFAULT_STATISTICS_OVERLAY_PREFS, 'boardMic', null, 2000)).toBe(false)
    expect(
      statisticsOverlayVisible(
        DEFAULT_STATISTICS_OVERLAY_PREFS,
        'boardMic',
        state,
        1000 + STATISTICS_VISIBLE_MS
      )
    ).toBe(false)
  })

  it('fades linearly over the tail and is opaque before it', () => {
    expect(statisticsOverlayAlpha(state, 1000)).toBe(1)
    expect(statisticsOverlayAlpha(state, 1000 + STATISTICS_VISIBLE_MS - STATISTICS_FADE_MS)).toBe(1)
    expect(
      statisticsOverlayAlpha(state, 1000 + STATISTICS_VISIBLE_MS - STATISTICS_FADE_MS / 2)
    ).toBeCloseTo(0.5)
    expect(statisticsOverlayAlpha(state, 1000 + STATISTICS_VISIBLE_MS)).toBe(0)
    expect(statisticsOverlayAlpha(state, 1000 + STATISTICS_VISIBLE_MS + 5000)).toBe(0)
  })
})

describe('statistics badge stacking (shared result-badge geometry)', () => {
  it('stacks clear of PiP, timer, result, calculator, balance, fraction and place-value boxes sharing its corner', () => {
    const pip = pipRect(1920, 1080, 'topLeft', 'm', 'rect')!
    const timer = timerBadgeRect(1920, 1080, 'topLeft', 5, pip)!
    const result = resultBadgeRect(1920, 1080, 'topLeft', 120, [pip, timer])!
    const calc = resultBadgeRect(1920, 1080, 'topLeft', 160, [pip, timer, result])!
    const balance = resultBadgeRect(1920, 1080, 'topLeft', 90, [pip, timer, result, calc])!
    const fraction = resultBadgeRect(1920, 1080, 'topLeft', 110, [pip, timer, result, calc, balance])!
    const placeValue = resultBadgeRect(1920, 1080, 'topLeft', 180, [
      pip,
      timer,
      result,
      calc,
      balance,
      fraction
    ])!
    const statistics = resultBadgeRect(1920, 1080, 'topLeft', 220, [
      pip,
      timer,
      result,
      calc,
      balance,
      fraction,
      placeValue
    ])!
    for (const box of [pip, timer, result, calc, balance, fraction, placeValue]) {
      expect(overlaps(statistics, box)).toBe(false)
    }
    // Top corner: the statistics pill ends up below everything it avoided.
    expect(statistics.y).toBeGreaterThanOrEqual(placeValue.y + placeValue.h)
    expect(statistics.y + statistics.h).toBeLessThanOrEqual(1080 - statistics.margin)
  })

  it('returns null rather than covering a box it cannot stack past', () => {
    const wall = { x: 0, y: 20, w: 1920, h: 1060 }
    expect(resultBadgeRect(1920, 1080, 'topLeft', 220, [wall])).toBeNull()
  })
})

describe('statistics overlay i18n', () => {
  it('all statistics keys exist in both locales with real Arabic', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('recorder.statistics'))
    expect(keys.length).toBe(5)
    for (const k of keys) {
      expect(ar, k).toHaveProperty(k)
      expect((ar as Record<string, string>)[k]).toMatch(/[؀-ۿ]/)
    }
    expect(Object.keys(ar).length).toBe(Object.keys(en).length)
    expect(Object.keys(en).length).toBeGreaterThanOrEqual(1031)
    expect(Object.keys(ar)).toEqual(Object.keys(en))
  })
})
