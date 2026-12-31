import { describe, expect, it } from 'vitest'
import {
  BALANCE_FADE_MS,
  BALANCE_VISIBLE_MS,
  balanceOverlayAlpha,
  balanceOverlayVisible,
  balanceStateVisible,
  DEFAULT_BALANCE_OVERLAY_PREFS,
  makeBalanceState,
  sanitizeBalanceOverlayPrefs
} from '../../src/renderer/src/core/balanceOverlay'
import { DEFAULT_CALC_OVERLAY_PREFS } from '../../src/renderer/src/core/calcOverlay'
import { pipRect } from '../../src/renderer/src/core/pip'
import { DEFAULT_RESULT_OVERLAY_PREFS, resultBadgeRect } from '../../src/renderer/src/core/resultOverlay'
import { DEFAULT_TIMER_OVERLAY_PREFS, timerBadgeRect } from '../../src/renderer/src/core/timerOverlay'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const overlaps = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

describe('balance overlay preferences', () => {
  it('is on by default in the last corner the other overlays do not use, and sanitises junk', () => {
    expect(DEFAULT_BALANCE_OVERLAY_PREFS).toEqual({ enabled: true, corner: 'topLeft' })
    // Timer top-right, calculator bottom-left, result bottom-right: all
    // four badge defaults start in different corners.
    const corners = new Set([
      DEFAULT_BALANCE_OVERLAY_PREFS.corner,
      DEFAULT_TIMER_OVERLAY_PREFS.corner,
      DEFAULT_CALC_OVERLAY_PREFS.corner,
      DEFAULT_RESULT_OVERLAY_PREFS.corner
    ])
    expect(corners.size).toBe(4)
    expect(sanitizeBalanceOverlayPrefs(null)).toEqual(DEFAULT_BALANCE_OVERLAY_PREFS)
    expect(sanitizeBalanceOverlayPrefs('junk')).toEqual(DEFAULT_BALANCE_OVERLAY_PREFS)
    expect(sanitizeBalanceOverlayPrefs({ enabled: 'yes', corner: 'middle' })).toEqual(
      DEFAULT_BALANCE_OVERLAY_PREFS
    )
    expect(sanitizeBalanceOverlayPrefs({ enabled: false, corner: 'bottomRight' })).toEqual({
      enabled: false,
      corner: 'bottomRight'
    })
  })
})

describe('balance reading publication', () => {
  it('publishes the equation with the right sign each way', () => {
    expect(makeBalanceState({ left: [5, 3], right: [10] }, false, 1000)).toEqual({
      leftTotal: 8,
      rightTotal: 10,
      sign: '<',
      balanced: false,
      neededToBalance: 2,
      label: '8 < 10',
      publishedAt: 1000
    })
    const heavier = makeBalanceState({ left: [10], right: [5, 3] }, false, 0)!
    expect(heavier.sign).toBe('>')
    expect(heavier.label).toBe('10 > 8')
    expect(heavier.neededToBalance).toBe(2)
    const balanced = makeBalanceState({ left: [5, 5], right: [10] }, false, 0)!
    expect(balanced.sign).toBe('=')
    expect(balanced.balanced).toBe(true)
    expect(balanced.neededToBalance).toBe(0)
    expect(balanced.label).toBe('10 = 10')
  })

  it('never publishes while the totals are hidden for guessing', () => {
    expect(makeBalanceState({ left: [5, 3], right: [10] }, true, 0)).toBeNull()
    expect(makeBalanceState({ left: [10], right: [10] }, true, 0)).toBeNull()
  })

  it('publishes nothing for an empty scale, but a one-sided pan reads against 0', () => {
    expect(makeBalanceState({ left: [], right: [] }, false, 0)).toBeNull()
    expect(makeBalanceState({ left: [], right: [5] }, false, 0)?.label).toBe('0 < 5')
    expect(makeBalanceState({ left: [5], right: [] }, false, 0)?.label).toBe('5 > 0')
  })

  it('formats decimal totals cleanly and refuses junk totals', () => {
    // 0.1 + 0.2 must read as exactly 0.3 and balance against it.
    const state = makeBalanceState({ left: [0.1, 0.2], right: [0.3] }, false, 0)!
    expect(state.label).toBe('0.3 = 0.3')
    expect(state.balanced).toBe(true)
    expect(makeBalanceState({ left: [Number.NaN], right: [5] }, false, 0)).toBeNull()
    expect(makeBalanceState({ left: [5], right: [Number.POSITIVE_INFINITY] }, false, 0)).toBeNull()
  })
})

describe('balance overlay visibility', () => {
  const state = makeBalanceState({ left: [5, 3], right: [10] }, false, 1000)!

  it('shows inside the window, expires exactly at its end, tolerates a backwards clock', () => {
    expect(balanceStateVisible(state, 1000)).toBe(true)
    expect(balanceStateVisible(state, 1000 + BALANCE_VISIBLE_MS - 1)).toBe(true)
    expect(balanceStateVisible(state, 1000 + BALANCE_VISIBLE_MS)).toBe(false)
    expect(balanceStateVisible(state, 500)).toBe(true)
    expect(balanceStateVisible(null, 1000)).toBe(false)
  })

  it('needs enabled + a board mode + a fresh reading', () => {
    expect(balanceOverlayVisible(DEFAULT_BALANCE_OVERLAY_PREFS, 'boardMic', state, 2000)).toBe(true)
    expect(balanceOverlayVisible(DEFAULT_BALANCE_OVERLAY_PREFS, 'board', state, 2000)).toBe(true)
    expect(balanceOverlayVisible(DEFAULT_BALANCE_OVERLAY_PREFS, 'audio', state, 2000)).toBe(false)
    expect(
      balanceOverlayVisible({ enabled: false, corner: 'topLeft' }, 'boardMic', state, 2000)
    ).toBe(false)
    expect(balanceOverlayVisible(DEFAULT_BALANCE_OVERLAY_PREFS, 'boardMic', null, 2000)).toBe(false)
    expect(
      balanceOverlayVisible(DEFAULT_BALANCE_OVERLAY_PREFS, 'boardMic', state, 1000 + BALANCE_VISIBLE_MS)
    ).toBe(false)
  })

  it('fades linearly over the tail and is opaque before it', () => {
    expect(balanceOverlayAlpha(state, 1000)).toBe(1)
    expect(balanceOverlayAlpha(state, 1000 + BALANCE_VISIBLE_MS - BALANCE_FADE_MS)).toBe(1)
    expect(balanceOverlayAlpha(state, 1000 + BALANCE_VISIBLE_MS - BALANCE_FADE_MS / 2)).toBeCloseTo(0.5)
    expect(balanceOverlayAlpha(state, 1000 + BALANCE_VISIBLE_MS)).toBe(0)
    expect(balanceOverlayAlpha(state, 1000 + BALANCE_VISIBLE_MS + 5000)).toBe(0)
  })
})

describe('balance badge stacking (shared result-badge geometry)', () => {
  it('stacks clear of PiP, timer, result and calculator boxes sharing its corner', () => {
    const pip = pipRect(1920, 1080, 'topLeft', 'm', 'rect')!
    const timer = timerBadgeRect(1920, 1080, 'topLeft', 5, pip)!
    const result = resultBadgeRect(1920, 1080, 'topLeft', 120, [pip, timer])!
    const calc = resultBadgeRect(1920, 1080, 'topLeft', 160, [pip, timer, result])!
    const balance = resultBadgeRect(1920, 1080, 'topLeft', 90, [pip, timer, result, calc])!
    for (const box of [pip, timer, result, calc]) expect(overlaps(balance, box)).toBe(false)
    // Top corner: the balance pill ends up below everything it avoided.
    expect(balance.y).toBeGreaterThanOrEqual(calc.y + calc.h)
    expect(balance.y + balance.h).toBeLessThanOrEqual(1080 - balance.margin)
  })

  it('returns null rather than covering a box it cannot stack past', () => {
    const wall = { x: 0, y: 20, w: 1920, h: 1060 }
    expect(resultBadgeRect(1920, 1080, 'topLeft', 90, [wall])).toBeNull()
  })
})

describe('balance overlay i18n', () => {
  it('all balance keys exist in both locales with real Arabic', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('recorder.balance'))
    expect(keys.length).toBe(5)
    for (const k of keys) {
      expect(ar, k).toHaveProperty(k)
      expect((ar as Record<string, string>)[k]).toMatch(/[؀-ۿ]/)
    }
    expect(Object.keys(ar).length).toBe(Object.keys(en).length)
    expect(Object.keys(en).length).toBeGreaterThanOrEqual(1031)
  })
})
