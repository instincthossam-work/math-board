import { describe, expect, it } from 'vitest'
import { DEFAULT_BALANCE_OVERLAY_PREFS } from '../../src/renderer/src/core/balanceOverlay'
import { DEFAULT_CALC_OVERLAY_PREFS } from '../../src/renderer/src/core/calcOverlay'
import {
  CLOCK_FADE_MS,
  CLOCK_VISIBLE_MS,
  clockOverlayAlpha,
  clockOverlayVisible,
  clockStateVisible,
  DEFAULT_CLOCK_OVERLAY_PREFS,
  makeClockState,
  sanitizeClockOverlayPrefs
} from '../../src/renderer/src/core/clockOverlay'
import { DEFAULT_FRACTION_OVERLAY_PREFS } from '../../src/renderer/src/core/fractionOverlay'
import { pipRect } from '../../src/renderer/src/core/pip'
import { DEFAULT_PLACE_VALUE_OVERLAY_PREFS } from '../../src/renderer/src/core/placeValueOverlay'
import { DEFAULT_RESULT_OVERLAY_PREFS, resultBadgeRect } from '../../src/renderer/src/core/resultOverlay'
import { DEFAULT_STATISTICS_OVERLAY_PREFS } from '../../src/renderer/src/core/statisticsOverlay'
import { DEFAULT_TIMER_OVERLAY_PREFS, timerBadgeRect } from '../../src/renderer/src/core/timerOverlay'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const overlaps = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

const shown = (minutes: number, phrase = 'phrase', now = 0) =>
  makeClockState(minutes, true, phrase, now)

describe('clock overlay preferences', () => {
  it('is on by default sharing the reading corner, and sanitises junk', () => {
    expect(DEFAULT_CLOCK_OVERLAY_PREFS).toEqual({ enabled: true, corner: 'topLeft' })
    // Every corner already has a default tenant (timer top-right,
    // calculator bottom-left, result bottom-right, balance/fraction/
    // place-value/statistics top-left); the clock badge shares the
    // reading corner and the stacking keeps them apart.
    expect(DEFAULT_CLOCK_OVERLAY_PREFS.corner).toBe(DEFAULT_BALANCE_OVERLAY_PREFS.corner)
    expect(DEFAULT_CLOCK_OVERLAY_PREFS.corner).toBe(DEFAULT_FRACTION_OVERLAY_PREFS.corner)
    expect(DEFAULT_CLOCK_OVERLAY_PREFS.corner).toBe(DEFAULT_PLACE_VALUE_OVERLAY_PREFS.corner)
    expect(DEFAULT_CLOCK_OVERLAY_PREFS.corner).toBe(DEFAULT_STATISTICS_OVERLAY_PREFS.corner)
    expect(DEFAULT_CLOCK_OVERLAY_PREFS.corner).not.toBe(DEFAULT_TIMER_OVERLAY_PREFS.corner)
    expect(DEFAULT_CLOCK_OVERLAY_PREFS.corner).not.toBe(DEFAULT_CALC_OVERLAY_PREFS.corner)
    expect(DEFAULT_CLOCK_OVERLAY_PREFS.corner).not.toBe(DEFAULT_RESULT_OVERLAY_PREFS.corner)
    expect(sanitizeClockOverlayPrefs(null)).toEqual(DEFAULT_CLOCK_OVERLAY_PREFS)
    expect(sanitizeClockOverlayPrefs('junk')).toEqual(DEFAULT_CLOCK_OVERLAY_PREFS)
    expect(sanitizeClockOverlayPrefs({ enabled: 'yes', corner: 'middle' })).toEqual(
      DEFAULT_CLOCK_OVERLAY_PREFS
    )
    expect(sanitizeClockOverlayPrefs({ enabled: false, corner: 'bottomRight' })).toEqual({
      enabled: false,
      corner: 'bottomRight'
    })
  })
})

describe('clock reading publication', () => {
  it('publishes digital plus localised phrase with hand angles when shown', () => {
    const state = shown(3 * 60 + 5, '5 minutes past 3', 1000)!
    expect(state.minutes).toBe(185)
    expect(state.digital).toBe('3:05')
    expect(state.label).toBe('3:05 — 5 minutes past 3')
    expect(state.minuteAngle).toBeCloseTo(Math.PI / 6)
    expect(state.hourAngle).toBeCloseTo((185 / 720) * Math.PI * 2)
    expect(state.publishedAt).toBe(1000)
  })

  it('publishes 12:00 and half past at the face edges', () => {
    const noon = shown(0, "12 o'clock")!
    expect(noon.digital).toBe('12:00')
    expect(noon.hourAngle).toBe(0)
    expect(noon.minuteAngle).toBe(0)
    const half = shown(6 * 60 + 30, 'Half past 6')!
    expect(half.digital).toBe('6:30')
    expect(half.minuteAngle).toBeCloseTo(Math.PI)
    expect(half.hourAngle).toBeCloseTo((13 / 12) * Math.PI)
    expect(shown(719, '1 minutes to 12')!.digital).toBe('11:59')
  })

  it('never publishes while the reading is hidden, whatever the face shows', () => {
    // The "what time is it?" exercise: no state at all, so neither
    // the answer nor the hand positions can reach the recording.
    for (const minutes of [0, 185, 390, 719]) {
      expect(makeClockState(minutes, false, '5 minutes past 3', 0)).toBeNull()
    }
    // Hidden wins even over junk input and an empty phrase.
    expect(makeClockState(Number.NaN, false, '', 0)).toBeNull()
  })

  it('hiding withdraws a fresh badge and revealing republishes', () => {
    const fresh = shown(185, '5 minutes past 3', 1000)
    expect(clockStateVisible(fresh, 2000)).toBe(true)
    // The widget republishes on the hide toggle (and on random-time,
    // which hides as it rolls): the null replaces the fresh state.
    const withdrawn = makeClockState(185, false, '5 minutes past 3', 2000)
    expect(withdrawn).toBeNull()
    expect(clockStateVisible(withdrawn, 2000)).toBe(false)
    expect(
      clockOverlayVisible(DEFAULT_CLOCK_OVERLAY_PREFS, 'boardMic', withdrawn, 2000)
    ).toBe(false)
    const revealed = shown(185, '5 minutes past 3', 3000)
    expect(clockStateVisible(revealed, 3000)).toBe(true)
  })

  it('rejects face times outside the widget range and empty phrases', () => {
    for (const minutes of [-1, 720, 1000, 185.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(shown(minutes)).toBeNull()
    }
    expect(shown(185, '')).toBeNull()
    expect(shown(185, '   ')).toBeNull()
  })

  it('collapses phrase whitespace as the widget label is drawn', () => {
    expect(shown(185, '  5   minutes\npast 3 ')!.label).toBe('3:05 — 5 minutes past 3')
  })
})

describe('clock overlay visibility', () => {
  it('is visible for exactly the window after publication', () => {
    const state = shown(185, 'phrase', 1000)
    expect(clockStateVisible(state, 1000)).toBe(true)
    expect(clockStateVisible(state, 1000 + CLOCK_VISIBLE_MS - 1)).toBe(true)
    expect(clockStateVisible(state, 1000 + CLOCK_VISIBLE_MS)).toBe(false)
    expect(clockStateVisible(state, 500)).toBe(true)
    expect(clockStateVisible(null, 1000)).toBe(false)
  })

  it('needs the badge enabled, a board mode and a fresh shown reading', () => {
    const state = shown(185, 'phrase', 1000)
    expect(clockOverlayVisible(DEFAULT_CLOCK_OVERLAY_PREFS, 'boardMic', state, 2000)).toBe(true)
    expect(clockOverlayVisible(DEFAULT_CLOCK_OVERLAY_PREFS, 'board', state, 2000)).toBe(true)
    expect(clockOverlayVisible(DEFAULT_CLOCK_OVERLAY_PREFS, 'audio', state, 2000)).toBe(false)
    expect(
      clockOverlayVisible({ enabled: false, corner: 'topLeft' }, 'boardMic', state, 2000)
    ).toBe(false)
    expect(clockOverlayVisible(DEFAULT_CLOCK_OVERLAY_PREFS, 'boardMic', null, 2000)).toBe(false)
    expect(
      clockOverlayVisible(
        DEFAULT_CLOCK_OVERLAY_PREFS,
        'boardMic',
        state,
        1000 + CLOCK_VISIBLE_MS
      )
    ).toBe(false)
  })

  it('fades linearly over the tail of the window', () => {
    const state = shown(185, 'phrase', 1000)!
    expect(clockOverlayAlpha(state, 1000)).toBe(1)
    expect(clockOverlayAlpha(state, 1000 + CLOCK_VISIBLE_MS - CLOCK_FADE_MS)).toBe(1)
    expect(clockOverlayAlpha(state, 1000 + CLOCK_VISIBLE_MS - CLOCK_FADE_MS / 2)).toBeCloseTo(0.5)
    expect(clockOverlayAlpha(state, 1000 + CLOCK_VISIBLE_MS)).toBe(0)
    expect(clockOverlayAlpha(state, 1000 + CLOCK_VISIBLE_MS + 5000)).toBe(0)
  })
})

describe('clock badge stacking (shared result-badge geometry)', () => {
  it('stacks clear of PiP, timer, result, calculator, balance, fraction, place-value and statistics boxes sharing its corner', () => {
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
    const clock = resultBadgeRect(1920, 1080, 'topLeft', 200, [
      pip,
      timer,
      result,
      calc,
      balance,
      fraction,
      placeValue,
      statistics
    ])!
    for (const box of [pip, timer, result, calc, balance, fraction, placeValue, statistics]) {
      expect(overlaps(clock, box)).toBe(false)
    }
    // Top corner: the clock pill ends up below everything it avoided.
    expect(clock.y).toBeGreaterThanOrEqual(statistics.y + statistics.h)
    expect(clock.y + clock.h).toBeLessThanOrEqual(1080 - clock.margin)
  })

  it('returns null rather than covering a box it cannot stack past', () => {
    const wall = { x: 0, y: 20, w: 1920, h: 1060 }
    expect(resultBadgeRect(1920, 1080, 'topLeft', 200, [wall])).toBeNull()
  })
})

describe('clock overlay i18n', () => {
  it('all clock keys exist in both locales with real Arabic', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('recorder.clock'))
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
