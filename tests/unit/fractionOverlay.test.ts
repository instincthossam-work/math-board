import { describe, expect, it } from 'vitest'
import { DEFAULT_BALANCE_OVERLAY_PREFS } from '../../src/renderer/src/core/balanceOverlay'
import { DEFAULT_CALC_OVERLAY_PREFS } from '../../src/renderer/src/core/calcOverlay'
import {
  DEFAULT_FRACTION_OVERLAY_PREFS,
  FRACTION_FADE_MS,
  FRACTION_VISIBLE_MS,
  fractionOverlayAlpha,
  fractionOverlayVisible,
  fractionStateVisible,
  makeFractionState,
  sanitizeFractionOverlayPrefs
} from '../../src/renderer/src/core/fractionOverlay'
import { pipRect } from '../../src/renderer/src/core/pip'
import { DEFAULT_RESULT_OVERLAY_PREFS, resultBadgeRect } from '../../src/renderer/src/core/resultOverlay'
import { DEFAULT_TIMER_OVERLAY_PREFS, timerBadgeRect } from '../../src/renderer/src/core/timerOverlay'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const overlaps = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

const plain = (num: number, den: number, now = 0) =>
  makeFractionState({ num, den }, { num: 1, den: 4 }, null, true, now)

describe('fraction overlay preferences', () => {
  it('is on by default sharing the balance corner, and sanitises junk', () => {
    expect(DEFAULT_FRACTION_OVERLAY_PREFS).toEqual({ enabled: true, corner: 'topLeft' })
    // Every corner already has a default tenant (timer top-right,
    // calculator bottom-left, result bottom-right, balance top-left);
    // the fraction badge shares the balance reading corner and the
    // stacking keeps them apart when both are fresh.
    expect(DEFAULT_FRACTION_OVERLAY_PREFS.corner).toBe(DEFAULT_BALANCE_OVERLAY_PREFS.corner)
    expect(DEFAULT_FRACTION_OVERLAY_PREFS.corner).not.toBe(DEFAULT_TIMER_OVERLAY_PREFS.corner)
    expect(DEFAULT_FRACTION_OVERLAY_PREFS.corner).not.toBe(DEFAULT_CALC_OVERLAY_PREFS.corner)
    expect(DEFAULT_FRACTION_OVERLAY_PREFS.corner).not.toBe(DEFAULT_RESULT_OVERLAY_PREFS.corner)
    expect(sanitizeFractionOverlayPrefs(null)).toEqual(DEFAULT_FRACTION_OVERLAY_PREFS)
    expect(sanitizeFractionOverlayPrefs('junk')).toEqual(DEFAULT_FRACTION_OVERLAY_PREFS)
    expect(sanitizeFractionOverlayPrefs({ enabled: 'yes', corner: 'middle' })).toEqual(
      DEFAULT_FRACTION_OVERLAY_PREFS
    )
    expect(sanitizeFractionOverlayPrefs({ enabled: false, corner: 'bottomRight' })).toEqual({
      enabled: false,
      corner: 'bottomRight'
    })
  })
})

describe('fraction reading publication', () => {
  it('publishes the plain reading, simplest form only when it differs', () => {
    expect(plain(3, 4, 1000)).toEqual({
      fraction: { num: 3, den: 4 },
      simplest: { num: 3, den: 4 },
      operation: null,
      label: '3/4 · 75%',
      percent: '75%',
      decimal: '0.75',
      shaded: 0.75,
      publishedAt: 1000
    })
    expect(plain(6, 8)?.label).toBe('6/8 = 3/4 · 75%')
    expect(plain(2, 4)?.label).toBe('2/4 = 1/2 · 50%')
    expect(plain(1, 3)?.label).toBe('1/3 · 33.3%')
    expect(plain(1, 3)?.decimal).toBe('0.333')
  })

  it('publishes empty and whole readings the teacher shaded to', () => {
    expect(plain(0, 4)?.label).toBe('0/4 = 0 · 0%')
    expect(plain(0, 4)?.shaded).toBe(0)
    expect(plain(4, 4)?.label).toBe('4/4 = 1 · 100%')
    expect(plain(4, 4)?.shaded).toBe(1)
  })

  it('publishes worked add/subtract/compare lines while an operation shows', () => {
    const f = { num: 3, den: 4 }
    const s = { num: 1, den: 4 }
    expect(makeFractionState(f, s, 'add', true, 0)?.label).toBe('3/4 + 1/4 = 1')
    expect(makeFractionState(f, s, 'subtract', true, 0)?.label).toBe('3/4 − 1/4 = 1/2')
    expect(makeFractionState(f, s, 'compare', true, 0)?.label).toBe('3/4 > 1/4')
    expect(makeFractionState(s, f, 'compare', true, 0)?.label).toBe('1/4 < 3/4')
    expect(makeFractionState({ num: 2, den: 4 }, { num: 1, den: 2 }, 'compare', true, 0)?.label).toBe(
      '2/4 = 1/2'
    )
    // Improper and negative results read as the widget reads them.
    expect(makeFractionState(f, f, 'add', true, 0)?.label).toBe('3/4 + 3/4 = 1 1/2')
    expect(makeFractionState(s, f, 'subtract', true, 0)?.label).toBe('1/4 − 3/4 = -1/2')
  })

  it('never publishes while the answer is hidden for guessing', () => {
    const f = { num: 3, den: 4 }
    const s = { num: 1, den: 4 }
    expect(makeFractionState(f, s, null, false, 0)).toBeNull()
    // An operation result would name the hidden fraction too.
    expect(makeFractionState(f, s, 'add', false, 0)).toBeNull()
    expect(makeFractionState(f, s, 'subtract', false, 0)).toBeNull()
    expect(makeFractionState(f, s, 'compare', false, 0)).toBeNull()
  })

  it('refuses fractions outside the widget range instead of burning junk', () => {
    const s = { num: 1, den: 4 }
    expect(makeFractionState({ num: 5, den: 4 }, s, null, true, 0)).toBeNull()
    expect(makeFractionState({ num: -1, den: 4 }, s, null, true, 0)).toBeNull()
    expect(makeFractionState({ num: 1, den: 1 }, s, null, true, 0)).toBeNull()
    expect(makeFractionState({ num: 1, den: 13 }, s, null, true, 0)).toBeNull()
    expect(makeFractionState({ num: 1.5, den: 4 }, s, null, true, 0)).toBeNull()
    expect(makeFractionState({ num: Number.NaN, den: 4 }, s, null, true, 0)).toBeNull()
    expect(makeFractionState({ num: 3, den: 4 }, { num: 9, den: 4 }, 'add', true, 0)).toBeNull()
    // A junk second fraction does not block a plain reading.
    expect(makeFractionState({ num: 3, den: 4 }, { num: 9, den: 4 }, null, true, 0)?.label).toBe(
      '3/4 · 75%'
    )
  })
})

describe('fraction overlay visibility', () => {
  const state = plain(3, 4, 1000)!

  it('shows inside the window, expires exactly at its end, tolerates a backwards clock', () => {
    expect(fractionStateVisible(state, 1000)).toBe(true)
    expect(fractionStateVisible(state, 1000 + FRACTION_VISIBLE_MS - 1)).toBe(true)
    expect(fractionStateVisible(state, 1000 + FRACTION_VISIBLE_MS)).toBe(false)
    expect(fractionStateVisible(state, 500)).toBe(true)
    expect(fractionStateVisible(null, 1000)).toBe(false)
  })

  it('needs enabled + a board mode + a fresh reading', () => {
    expect(fractionOverlayVisible(DEFAULT_FRACTION_OVERLAY_PREFS, 'boardMic', state, 2000)).toBe(true)
    expect(fractionOverlayVisible(DEFAULT_FRACTION_OVERLAY_PREFS, 'board', state, 2000)).toBe(true)
    expect(fractionOverlayVisible(DEFAULT_FRACTION_OVERLAY_PREFS, 'audio', state, 2000)).toBe(false)
    expect(
      fractionOverlayVisible({ enabled: false, corner: 'topLeft' }, 'boardMic', state, 2000)
    ).toBe(false)
    expect(fractionOverlayVisible(DEFAULT_FRACTION_OVERLAY_PREFS, 'boardMic', null, 2000)).toBe(false)
    expect(
      fractionOverlayVisible(DEFAULT_FRACTION_OVERLAY_PREFS, 'boardMic', state, 1000 + FRACTION_VISIBLE_MS)
    ).toBe(false)
  })

  it('fades linearly over the tail and is opaque before it', () => {
    expect(fractionOverlayAlpha(state, 1000)).toBe(1)
    expect(fractionOverlayAlpha(state, 1000 + FRACTION_VISIBLE_MS - FRACTION_FADE_MS)).toBe(1)
    expect(fractionOverlayAlpha(state, 1000 + FRACTION_VISIBLE_MS - FRACTION_FADE_MS / 2)).toBeCloseTo(0.5)
    expect(fractionOverlayAlpha(state, 1000 + FRACTION_VISIBLE_MS)).toBe(0)
    expect(fractionOverlayAlpha(state, 1000 + FRACTION_VISIBLE_MS + 5000)).toBe(0)
  })
})

describe('fraction badge stacking (shared result-badge geometry)', () => {
  it('stacks clear of PiP, timer, result, calculator and balance boxes sharing its corner', () => {
    const pip = pipRect(1920, 1080, 'topLeft', 'm', 'rect')!
    const timer = timerBadgeRect(1920, 1080, 'topLeft', 5, pip)!
    const result = resultBadgeRect(1920, 1080, 'topLeft', 120, [pip, timer])!
    const calc = resultBadgeRect(1920, 1080, 'topLeft', 160, [pip, timer, result])!
    const balance = resultBadgeRect(1920, 1080, 'topLeft', 90, [pip, timer, result, calc])!
    const fraction = resultBadgeRect(1920, 1080, 'topLeft', 110, [pip, timer, result, calc, balance])!
    for (const box of [pip, timer, result, calc, balance]) expect(overlaps(fraction, box)).toBe(false)
    // Top corner: the fraction pill ends up below everything it avoided.
    expect(fraction.y).toBeGreaterThanOrEqual(balance.y + balance.h)
    expect(fraction.y + fraction.h).toBeLessThanOrEqual(1080 - fraction.margin)
  })

  it('returns null rather than covering a box it cannot stack past', () => {
    const wall = { x: 0, y: 20, w: 1920, h: 1060 }
    expect(resultBadgeRect(1920, 1080, 'topLeft', 110, [wall])).toBeNull()
  })
})

describe('fraction overlay i18n', () => {
  it('all fraction keys exist in both locales with real Arabic', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('recorder.fraction'))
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
