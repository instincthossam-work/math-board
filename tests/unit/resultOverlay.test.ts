import { describe, expect, it } from 'vitest'
import { PIP_CORNERS, pipRect } from '../../src/renderer/src/core/pip'
import {
  DEFAULT_RESULT_OVERLAY_PREFS,
  EMPTY_RESULT_STATES,
  makeResultState,
  normalizeResultLabel,
  pickResultOverlay,
  RESULT_FADE_MS,
  RESULT_LABEL_MAX_CHARS,
  RESULT_VISIBLE_MS,
  resultBadgeMetrics,
  resultBadgeRect,
  resultOverlayAlpha,
  resultOverlayVisible,
  resultStateVisible,
  sanitizeResultOverlayPrefs,
  type ResultOverlayState
} from '../../src/renderer/src/core/resultOverlay'
import { timerBadgeRect } from '../../src/renderer/src/core/timerOverlay'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const result = (patch: Partial<ResultOverlayState> = {}): ResultOverlayState => ({
  kind: 'picker',
  label: 'أحمد',
  color: null,
  publishedAt: 1000,
  ...patch
})

const overlaps = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

describe('result overlay preferences', () => {
  it('is on by default in the corner opposite the timer, and sanitises junk', () => {
    expect(DEFAULT_RESULT_OVERLAY_PREFS).toEqual({ enabled: true, corner: 'bottomRight' })
    expect(sanitizeResultOverlayPrefs(null)).toEqual(DEFAULT_RESULT_OVERLAY_PREFS)
    expect(sanitizeResultOverlayPrefs('junk')).toEqual(DEFAULT_RESULT_OVERLAY_PREFS)
    expect(sanitizeResultOverlayPrefs({ enabled: 'yes', corner: 'middle' })).toEqual(
      DEFAULT_RESULT_OVERLAY_PREFS
    )
    expect(sanitizeResultOverlayPrefs({ enabled: false, corner: 'topLeft' })).toEqual({
      enabled: false,
      corner: 'topLeft'
    })
  })
})

describe('label normalisation', () => {
  it('collapses whitespace and caps long labels with an ellipsis', () => {
    expect(normalizeResultLabel('  أحمد   محمد \n ')).toBe('أحمد محمد')
    expect(normalizeResultLabel('   ')).toBe('')
    const long = normalizeResultLabel('x'.repeat(80))
    expect(long.length).toBe(RESULT_LABEL_MAX_CHARS)
    expect(long.endsWith('…')).toBe(true)
  })

  it('an empty label publishes nothing; a junk colour degrades to null', () => {
    expect(makeResultState('picker', '  ', null, 5000)).toBeNull()
    expect(makeResultState('spinner', 'أحمر', '#e11d48', 5000)).toEqual({
      kind: 'spinner',
      label: 'أحمر',
      color: '#e11d48',
      publishedAt: 5000
    })
    expect(makeResultState('spinner', 'أحمر', 42, 5000)?.color).toBeNull()
    expect(makeResultState('spinner', 'أحمر', '  ', 5000)?.color).toBeNull()
  })
})

describe('visible window and fade', () => {
  it('shows inside the window and expires exactly at its end', () => {
    const s = result()
    expect(resultStateVisible(s, 1000)).toBe(true)
    expect(resultStateVisible(s, 1000 + RESULT_VISIBLE_MS - 1)).toBe(true)
    expect(resultStateVisible(s, 1000 + RESULT_VISIBLE_MS)).toBe(false)
    expect(resultStateVisible(null, 1000)).toBe(false)
    // A backwards clock reads as just-published, never as expired.
    expect(resultStateVisible(s, 0)).toBe(true)
  })

  it('alpha is 1 until the fade tail, then linear to 0', () => {
    const s = result()
    expect(resultOverlayAlpha(s, 1000)).toBe(1)
    expect(resultOverlayAlpha(s, 1000 + RESULT_VISIBLE_MS - RESULT_FADE_MS)).toBe(1)
    expect(resultOverlayAlpha(s, 1000 + RESULT_VISIBLE_MS - RESULT_FADE_MS / 2)).toBeCloseTo(0.5)
    expect(resultOverlayAlpha(s, 1000 + RESULT_VISIBLE_MS)).toBe(0)
    expect(resultOverlayAlpha(s, 1000 + RESULT_VISIBLE_MS + 60000)).toBe(0)
  })
})

describe('picking which result the badge shows', () => {
  it('the newest fresh result wins; spinner wins an exact tie', () => {
    const spinner = result({ kind: 'spinner', label: 'أحمر', publishedAt: 2000 })
    const picker = result({ publishedAt: 5000 })
    expect(pickResultOverlay(EMPTY_RESULT_STATES, 6000)).toBeNull()
    expect(pickResultOverlay({ spinner, picker }, 6000)?.kind).toBe('picker')
    expect(pickResultOverlay({ spinner, picker: result({ publishedAt: 2000 }) }, 6000)?.kind).toBe(
      'spinner'
    )
  })

  it('an expired newest yields to a still-visible older result', () => {
    const older = result({ kind: 'spinner', label: 'أحمر', publishedAt: 10000 })
    const newerButExpired = result({ publishedAt: 9000 })
    // At 21000 the picker result (9000) is exactly expired, spinner is not.
    expect(9000 + RESULT_VISIBLE_MS).toBe(21000)
    expect(pickResultOverlay({ spinner: older, picker: newerButExpired }, 21000)?.kind).toBe(
      'spinner'
    )
    expect(pickResultOverlay({ spinner: older, picker: newerButExpired }, 999999)).toBeNull()
  })
})

describe('visibility rule', () => {
  it('needs the toggle, a board mode and a fresh result', () => {
    const fresh = { spinner: null, picker: result() }
    expect(resultOverlayVisible(DEFAULT_RESULT_OVERLAY_PREFS, 'boardMic', fresh, 2000)).toBe(true)
    expect(resultOverlayVisible(DEFAULT_RESULT_OVERLAY_PREFS, 'board', fresh, 2000)).toBe(true)
    expect(resultOverlayVisible(DEFAULT_RESULT_OVERLAY_PREFS, 'audio', fresh, 2000)).toBe(false)
    expect(
      resultOverlayVisible({ ...DEFAULT_RESULT_OVERLAY_PREFS, enabled: false }, 'board', fresh, 2000)
    ).toBe(false)
    expect(resultOverlayVisible(DEFAULT_RESULT_OVERLAY_PREFS, 'board', EMPTY_RESULT_STATES, 2000)).toBe(
      false
    )
    expect(
      resultOverlayVisible(DEFAULT_RESULT_OVERLAY_PREFS, 'board', fresh, 1000 + RESULT_VISIBLE_MS)
    ).toBe(false)
  })
})

describe('badge geometry', () => {
  it('sits in each physical corner of a 1920x1080 frame, inside margins', () => {
    for (const corner of PIP_CORNERS) {
      const r = resultBadgeRect(1920, 1080, corner, 120)
      expect(r, corner).not.toBeNull()
      if (!r) continue
      expect(r.x).toBeGreaterThanOrEqual(r.margin)
      expect(r.y).toBeGreaterThanOrEqual(r.margin)
      expect(r.x + r.w).toBeLessThanOrEqual(1920 - r.margin)
      expect(r.y + r.h).toBeLessThanOrEqual(1080 - r.margin)
      expect(r.radius).toBe(Math.round(r.h / 2))
      expect(corner.endsWith('Left') ? r.x === r.margin : r.x + r.w === 1920 - r.margin).toBe(true)
      expect(corner.startsWith('top') ? r.y === r.margin : r.y + r.h === 1080 - r.margin).toBe(true)
    }
  })

  it('pill width follows the measured text and clamps to the frame', () => {
    const short = resultBadgeRect(1920, 1080, 'bottomRight', 40)!
    const long = resultBadgeRect(1920, 1080, 'bottomRight', 300)!
    expect(long.w).toBeGreaterThan(short.w)
    const huge = resultBadgeRect(640, 360, 'bottomRight', 5000)!
    expect(huge.x).toBeGreaterThanOrEqual(huge.margin)
    expect(huge.x + huge.w).toBeLessThanOrEqual(640 - huge.margin)
    expect(huge.maxTextW).toBeLessThan(5000)
    // Metrics agree with the rect so the recorder can measure first.
    const m = resultBadgeMetrics(1920, 1080)!
    expect(resultBadgeRect(1920, 1080, 'bottomRight', 120)).toMatchObject({
      h: m.h,
      margin: m.margin,
      fontPx: m.fontPx,
      maxTextW: m.maxTextW
    })
  })

  it('every corner fits varied frames', () => {
    for (const [w, h] of [
      [1920, 1080],
      [1280, 720],
      [1080, 1920],
      [800, 800],
      [640, 360]
    ] as const) {
      for (const corner of PIP_CORNERS) {
        const r = resultBadgeRect(w, h, corner, 160)
        expect(r, `${w}x${h} ${corner}`).not.toBeNull()
        if (!r) continue
        expect(r.x).toBeGreaterThanOrEqual(0)
        expect(r.y).toBeGreaterThanOrEqual(0)
        expect(r.x + r.w).toBeLessThanOrEqual(w)
        expect(r.y + r.h).toBeLessThanOrEqual(h)
      }
    }
  })

  it('stacks clear of the camera PiP and the timer badge together', () => {
    // Default result corner is also the PiP default corner.
    const pip = pipRect(1920, 1080, 'bottomRight', 'm', 'rect')!
    const r = resultBadgeRect(1920, 1080, 'bottomRight', 120, [pip])!
    expect(overlaps(r, pip)).toBe(false)
    expect(r.y + r.h).toBeLessThan(pip.y)
    // Timer badge moved into the same corner: stack past both boxes.
    const timer = timerBadgeRect(1920, 1080, 'bottomRight', 5, pip)!
    const both = resultBadgeRect(1920, 1080, 'bottomRight', 120, [pip, timer])!
    expect(overlaps(both, pip)).toBe(false)
    expect(overlaps(both, timer)).toBe(false)
    expect(both.y + both.h).toBeLessThan(timer.y)
    // Top corner stacks downward; boxes elsewhere do not move the badge.
    const pipTop = pipRect(1920, 1080, 'topRight', 'm', 'rect')!
    const rt = resultBadgeRect(1920, 1080, 'topRight', 120, [pipTop])!
    expect(overlaps(rt, pipTop)).toBe(false)
    expect(rt.y).toBeGreaterThan(pipTop.y + pipTop.h)
    expect(resultBadgeRect(1920, 1080, 'bottomRight', 120, [pipTop, null])).toEqual(
      resultBadgeRect(1920, 1080, 'bottomRight', 120)
    )
  })

  it('returns null rather than covering a box it cannot stack past', () => {
    // A box filling nearly the whole frame leaves nowhere to stack.
    const wall = { x: 0, y: 0, w: 1920, h: 1060 }
    expect(resultBadgeRect(1920, 1080, 'bottomRight', 120, [wall])).toBeNull()
    expect(resultBadgeRect(1920, 1080, 'topRight', 120, [wall])).toBeNull()
  })

  it('degenerate frames give null (recording continues without a badge)', () => {
    expect(resultBadgeRect(0, 1080, 'bottomRight', 120)).toBeNull()
    expect(resultBadgeRect(1920, 0, 'bottomRight', 120)).toBeNull()
    expect(resultBadgeRect(Number.NaN, 100, 'bottomRight', 120)).toBeNull()
    expect(resultBadgeRect(60, 60, 'bottomRight', 120)).toBeNull()
    expect(resultBadgeMetrics(0, 0)).toBeNull()
  })
})

describe('result overlay i18n', () => {
  it('all result keys exist in both locales with real Arabic', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('recorder.result'))
    expect(keys.length).toBe(5)
    for (const k of keys) {
      expect(ar, k).toHaveProperty(k)
      expect((ar as Record<string, string>)[k]).toMatch(/[؀-ۿ]/)
    }
    expect(Object.keys(ar).length).toBe(Object.keys(en).length)
    expect(Object.keys(en).length).toBeGreaterThanOrEqual(1031)
  })
})
