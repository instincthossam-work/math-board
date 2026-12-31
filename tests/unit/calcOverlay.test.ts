import { describe, expect, it } from 'vitest'
import { pipRect } from '../../src/renderer/src/core/pip'
import {
  CALC_EXPRESSION_MAX_CHARS,
  CALC_FADE_MS,
  CALC_RESULT_MAX_CHARS,
  CALC_VISIBLE_MS,
  calcOverlayAlpha,
  calcOverlayVisible,
  calcStateVisible,
  DEFAULT_CALC_OVERLAY_PREFS,
  makeCalcState,
  normalizeCalcExpression,
  normalizeCalcResult,
  sanitizeCalcOverlayPrefs
} from '../../src/renderer/src/core/calcOverlay'
import { resultBadgeRect } from '../../src/renderer/src/core/resultOverlay'
import { timerBadgeRect } from '../../src/renderer/src/core/timerOverlay'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const overlaps = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

describe('calculator overlay preferences', () => {
  it('is on by default in the corner the other overlays do not use, and sanitises junk', () => {
    // Timer defaults top-right, result/PiP bottom-right: calc starts apart.
    expect(DEFAULT_CALC_OVERLAY_PREFS).toEqual({ enabled: true, corner: 'bottomLeft' })
    expect(sanitizeCalcOverlayPrefs(null)).toEqual(DEFAULT_CALC_OVERLAY_PREFS)
    expect(sanitizeCalcOverlayPrefs('junk')).toEqual(DEFAULT_CALC_OVERLAY_PREFS)
    expect(sanitizeCalcOverlayPrefs({ enabled: 'yes', corner: 'middle' })).toEqual(
      DEFAULT_CALC_OVERLAY_PREFS
    )
    expect(sanitizeCalcOverlayPrefs({ enabled: false, corner: 'topLeft' })).toEqual({
      enabled: false,
      corner: 'topLeft'
    })
  })
})

describe('equation normalisation', () => {
  it('collapses whitespace and builds the ready-to-draw label', () => {
    const state = makeCalcState('  12   ×\n 8 ', ' 96 ', 1000)
    expect(state).toEqual({
      expression: '12 × 8',
      result: '96',
      label: '12 × 8 = 96',
      publishedAt: 1000
    })
  })

  it('never publishes a blank side', () => {
    expect(makeCalcState('', '96', 0)).toBeNull()
    expect(makeCalcState('12 × 8', '   ', 0)).toBeNull()
    expect(normalizeCalcExpression('   ')).toBe('')
    expect(normalizeCalcResult('')).toBe('')
  })

  it('keeps the tail of a long expression (nearest the "=") behind an ellipsis', () => {
    const long = normalizeCalcExpression('1+'.repeat(40) + '99')
    expect(long.length).toBe(CALC_EXPRESSION_MAX_CHARS)
    expect(long.startsWith('…')).toBe(true)
    expect(long.endsWith('99')).toBe(true)
  })

  it('caps a long result with a trailing ellipsis, never tail-truncating it', () => {
    const long = normalizeCalcResult('9'.repeat(60))
    expect(long.length).toBe(CALC_RESULT_MAX_CHARS)
    expect(long.endsWith('…')).toBe(true)
    expect(long.startsWith('999')).toBe(true)
  })
})

describe('calculator overlay visibility', () => {
  const state = makeCalcState('12 × 8', '96', 1000)!

  it('shows inside the window, expires exactly at its end, tolerates a backwards clock', () => {
    expect(calcStateVisible(state, 1000)).toBe(true)
    expect(calcStateVisible(state, 1000 + CALC_VISIBLE_MS - 1)).toBe(true)
    expect(calcStateVisible(state, 1000 + CALC_VISIBLE_MS)).toBe(false)
    expect(calcStateVisible(state, 500)).toBe(true)
    expect(calcStateVisible(null, 1000)).toBe(false)
  })

  it('needs enabled + a board mode + a fresh calculation', () => {
    expect(calcOverlayVisible(DEFAULT_CALC_OVERLAY_PREFS, 'boardMic', state, 2000)).toBe(true)
    expect(calcOverlayVisible(DEFAULT_CALC_OVERLAY_PREFS, 'board', state, 2000)).toBe(true)
    expect(calcOverlayVisible(DEFAULT_CALC_OVERLAY_PREFS, 'audio', state, 2000)).toBe(false)
    expect(
      calcOverlayVisible({ enabled: false, corner: 'bottomLeft' }, 'boardMic', state, 2000)
    ).toBe(false)
    expect(calcOverlayVisible(DEFAULT_CALC_OVERLAY_PREFS, 'boardMic', null, 2000)).toBe(false)
    expect(
      calcOverlayVisible(DEFAULT_CALC_OVERLAY_PREFS, 'boardMic', state, 1000 + CALC_VISIBLE_MS)
    ).toBe(false)
  })

  it('fades linearly over the tail and is opaque before it', () => {
    expect(calcOverlayAlpha(state, 1000)).toBe(1)
    expect(calcOverlayAlpha(state, 1000 + CALC_VISIBLE_MS - CALC_FADE_MS)).toBe(1)
    expect(calcOverlayAlpha(state, 1000 + CALC_VISIBLE_MS - CALC_FADE_MS / 2)).toBeCloseTo(0.5)
    expect(calcOverlayAlpha(state, 1000 + CALC_VISIBLE_MS)).toBe(0)
    expect(calcOverlayAlpha(state, 1000 + CALC_VISIBLE_MS + 5000)).toBe(0)
  })
})

describe('calculator badge stacking (shared result-badge geometry)', () => {
  it('stacks clear of PiP, timer and result boxes sharing its corner', () => {
    const pip = pipRect(1920, 1080, 'bottomLeft', 'm', 'rect')!
    const timer = timerBadgeRect(1920, 1080, 'bottomLeft', 5, pip)!
    const result = resultBadgeRect(1920, 1080, 'bottomLeft', 120, [pip, timer])!
    const calc = resultBadgeRect(1920, 1080, 'bottomLeft', 160, [pip, timer, result])!
    for (const box of [pip, timer, result]) expect(overlaps(calc, box)).toBe(false)
    // Bottom corner: the calc pill ends up above everything it avoided.
    expect(calc.y + calc.h).toBeLessThanOrEqual(result.y)
    expect(calc.y).toBeGreaterThanOrEqual(calc.margin)
  })

  it('returns null rather than covering a box it cannot stack past', () => {
    const wall = { x: 0, y: 0, w: 1920, h: 1060 }
    expect(resultBadgeRect(1920, 1080, 'bottomLeft', 160, [wall])).toBeNull()
  })
})

describe('calculator overlay i18n', () => {
  it('all calc keys exist in both locales with real Arabic', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('recorder.calc'))
    expect(keys.length).toBe(5)
    for (const k of keys) {
      expect(ar, k).toHaveProperty(k)
      expect((ar as Record<string, string>)[k]).toMatch(/[؀-ۿ]/)
    }
    expect(Object.keys(ar).length).toBe(Object.keys(en).length)
    expect(Object.keys(en).length).toBeGreaterThanOrEqual(1031)
  })
})
