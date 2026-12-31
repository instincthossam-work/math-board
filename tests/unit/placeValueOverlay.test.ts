import { describe, expect, it } from 'vitest'
import { DEFAULT_BALANCE_OVERLAY_PREFS } from '../../src/renderer/src/core/balanceOverlay'
import { DEFAULT_CALC_OVERLAY_PREFS } from '../../src/renderer/src/core/calcOverlay'
import { DEFAULT_FRACTION_OVERLAY_PREFS } from '../../src/renderer/src/core/fractionOverlay'
import type { Counts } from '../../src/renderer/src/core/placeValue'
import {
  DEFAULT_PLACE_VALUE_OVERLAY_PREFS,
  makePlaceValueState,
  PLACE_VALUE_FADE_MS,
  PLACE_VALUE_VISIBLE_MS,
  placeValueOverlayAlpha,
  placeValueOverlayVisible,
  placeValueStateVisible,
  sanitizePlaceValueOverlayPrefs
} from '../../src/renderer/src/core/placeValueOverlay'
import { pipRect } from '../../src/renderer/src/core/pip'
import { DEFAULT_RESULT_OVERLAY_PREFS, resultBadgeRect } from '../../src/renderer/src/core/resultOverlay'
import { DEFAULT_TIMER_OVERLAY_PREFS, timerBadgeRect } from '../../src/renderer/src/core/timerOverlay'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const overlaps = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

const counts = (thousands: number, hundreds: number, tens: number, ones: number): Counts => ({
  thousands,
  hundreds,
  tens,
  ones
})
const plain = (c: Counts, now = 0) => makePlaceValueState(c, true, now)

describe('place-value overlay preferences', () => {
  it('is on by default sharing the balance/fraction corner, and sanitises junk', () => {
    expect(DEFAULT_PLACE_VALUE_OVERLAY_PREFS).toEqual({ enabled: true, corner: 'topLeft' })
    // Every corner already has a default tenant (timer top-right,
    // calculator bottom-left, result bottom-right, balance/fraction
    // top-left); the place-value badge shares the reading corner and
    // the stacking keeps them apart when several are fresh.
    expect(DEFAULT_PLACE_VALUE_OVERLAY_PREFS.corner).toBe(DEFAULT_BALANCE_OVERLAY_PREFS.corner)
    expect(DEFAULT_PLACE_VALUE_OVERLAY_PREFS.corner).toBe(DEFAULT_FRACTION_OVERLAY_PREFS.corner)
    expect(DEFAULT_PLACE_VALUE_OVERLAY_PREFS.corner).not.toBe(DEFAULT_TIMER_OVERLAY_PREFS.corner)
    expect(DEFAULT_PLACE_VALUE_OVERLAY_PREFS.corner).not.toBe(DEFAULT_CALC_OVERLAY_PREFS.corner)
    expect(DEFAULT_PLACE_VALUE_OVERLAY_PREFS.corner).not.toBe(DEFAULT_RESULT_OVERLAY_PREFS.corner)
    expect(sanitizePlaceValueOverlayPrefs(null)).toEqual(DEFAULT_PLACE_VALUE_OVERLAY_PREFS)
    expect(sanitizePlaceValueOverlayPrefs('junk')).toEqual(DEFAULT_PLACE_VALUE_OVERLAY_PREFS)
    expect(sanitizePlaceValueOverlayPrefs({ enabled: 'yes', corner: 'middle' })).toEqual(
      DEFAULT_PLACE_VALUE_OVERLAY_PREFS
    )
    expect(sanitizePlaceValueOverlayPrefs({ enabled: false, corner: 'bottomRight' })).toEqual({
      enabled: false,
      corner: 'bottomRight'
    })
  })
})

describe('place-value reading publication', () => {
  it('publishes the standard form with expanded form when it adds terms', () => {
    expect(plain(counts(3, 4, 5, 6), 1000)).toEqual({
      counts: counts(3, 4, 5, 6),
      value: 3456,
      expanded: '3000 + 400 + 50 + 6',
      canonical: true,
      label: '3,456 = 3000 + 400 + 50 + 6',
      publishedAt: 1000
    })
    // Empty places drop out of the expanded form, as in the widget.
    expect(plain(counts(3, 0, 0, 6))?.label).toBe('3,006 = 3000 + 6')
    expect(plain(counts(0, 4, 2, 0))?.label).toBe('420 = 400 + 20')
  })

  it('publishes a single-term or empty reading without a redundant expansion', () => {
    expect(plain(counts(3, 0, 0, 0))?.label).toBe('3,000')
    expect(plain(counts(0, 0, 0, 7))?.label).toBe('7')
    expect(plain(counts(0, 0, 0, 0))?.label).toBe('0')
    expect(plain(counts(0, 0, 0, 0))?.value).toBe(0)
    expect(plain(counts(9, 9, 9, 9))?.label).toBe('9,999 = 9000 + 900 + 90 + 9')
  })

  it('publishes an overflowing build as built, so regrouping reads honestly', () => {
    const state = plain(counts(0, 0, 12, 3))
    expect(state?.canonical).toBe(false)
    expect(state?.value).toBe(123)
    expect(state?.label).toBe('12×10 + 3×1 = 123')
    expect(plain(counts(1, 10, 0, 0))?.label).toBe('1×1000 + 10×100 = 2,000')
    expect(plain(counts(0, 0, 0, 19))?.label).toBe('19×1 = 19')
  })

  it('never publishes while the answer is hidden for guessing', () => {
    expect(makePlaceValueState(counts(3, 4, 5, 6), false, 0)).toBeNull()
    expect(makePlaceValueState(counts(0, 0, 12, 3), false, 0)).toBeNull()
    expect(makePlaceValueState(counts(0, 0, 0, 0), false, 0)).toBeNull()
  })

  it('refuses counts outside the widget range instead of burning junk', () => {
    expect(makePlaceValueState(counts(0, 0, 0, 20), true, 0)).toBeNull()
    expect(makePlaceValueState(counts(0, 0, -1, 0), true, 0)).toBeNull()
    expect(makePlaceValueState(counts(1.5, 0, 0, 0), true, 0)).toBeNull()
    expect(makePlaceValueState(counts(Number.NaN, 0, 0, 0), true, 0)).toBeNull()
    // Each column in range but the total past the four-digit cap.
    expect(makePlaceValueState(counts(9, 9, 9, 19), true, 0)).toBeNull()
    expect(makePlaceValueState(counts(10, 0, 0, 0), true, 0)).toBeNull()
  })

  it('copies the counts so later widget edits cannot rewrite a published reading', () => {
    const c = counts(3, 4, 5, 6)
    const state = plain(c)!
    c.ones = 9
    expect(state.counts.ones).toBe(6)
    expect(state.label).toBe('3,456 = 3000 + 400 + 50 + 6')
  })
})

describe('place-value overlay visibility', () => {
  const state = plain(counts(3, 4, 5, 6), 1000)!

  it('shows inside the window, expires exactly at its end, tolerates a backwards clock', () => {
    expect(placeValueStateVisible(state, 1000)).toBe(true)
    expect(placeValueStateVisible(state, 1000 + PLACE_VALUE_VISIBLE_MS - 1)).toBe(true)
    expect(placeValueStateVisible(state, 1000 + PLACE_VALUE_VISIBLE_MS)).toBe(false)
    expect(placeValueStateVisible(state, 500)).toBe(true)
    expect(placeValueStateVisible(null, 1000)).toBe(false)
  })

  it('needs enabled + a board mode + a fresh reading', () => {
    expect(placeValueOverlayVisible(DEFAULT_PLACE_VALUE_OVERLAY_PREFS, 'boardMic', state, 2000)).toBe(true)
    expect(placeValueOverlayVisible(DEFAULT_PLACE_VALUE_OVERLAY_PREFS, 'board', state, 2000)).toBe(true)
    expect(placeValueOverlayVisible(DEFAULT_PLACE_VALUE_OVERLAY_PREFS, 'audio', state, 2000)).toBe(false)
    expect(
      placeValueOverlayVisible({ enabled: false, corner: 'topLeft' }, 'boardMic', state, 2000)
    ).toBe(false)
    expect(placeValueOverlayVisible(DEFAULT_PLACE_VALUE_OVERLAY_PREFS, 'boardMic', null, 2000)).toBe(false)
    expect(
      placeValueOverlayVisible(
        DEFAULT_PLACE_VALUE_OVERLAY_PREFS,
        'boardMic',
        state,
        1000 + PLACE_VALUE_VISIBLE_MS
      )
    ).toBe(false)
  })

  it('fades linearly over the tail and is opaque before it', () => {
    expect(placeValueOverlayAlpha(state, 1000)).toBe(1)
    expect(placeValueOverlayAlpha(state, 1000 + PLACE_VALUE_VISIBLE_MS - PLACE_VALUE_FADE_MS)).toBe(1)
    expect(
      placeValueOverlayAlpha(state, 1000 + PLACE_VALUE_VISIBLE_MS - PLACE_VALUE_FADE_MS / 2)
    ).toBeCloseTo(0.5)
    expect(placeValueOverlayAlpha(state, 1000 + PLACE_VALUE_VISIBLE_MS)).toBe(0)
    expect(placeValueOverlayAlpha(state, 1000 + PLACE_VALUE_VISIBLE_MS + 5000)).toBe(0)
  })
})

describe('place-value badge stacking (shared result-badge geometry)', () => {
  it('stacks clear of PiP, timer, result, calculator, balance and fraction boxes sharing its corner', () => {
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
    for (const box of [pip, timer, result, calc, balance, fraction]) {
      expect(overlaps(placeValue, box)).toBe(false)
    }
    // Top corner: the place-value pill ends up below everything it avoided.
    expect(placeValue.y).toBeGreaterThanOrEqual(fraction.y + fraction.h)
    expect(placeValue.y + placeValue.h).toBeLessThanOrEqual(1080 - placeValue.margin)
  })

  it('returns null rather than covering a box it cannot stack past', () => {
    const wall = { x: 0, y: 20, w: 1920, h: 1060 }
    expect(resultBadgeRect(1920, 1080, 'topLeft', 180, [wall])).toBeNull()
  })
})

describe('place-value overlay i18n', () => {
  it('all place-value keys exist in both locales with real Arabic', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('recorder.placeValue'))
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
