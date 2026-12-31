import { describe, expect, it } from 'vitest'
import { PIP_CORNERS, pipRect } from '../../src/renderer/src/core/pip'
import {
  DEFAULT_TIMER_OVERLAY_PREFS,
  EMPTY_TIMER_STATES,
  formatTimerBadge,
  pickTimerOverlay,
  sanitizeTimerOverlayPrefs,
  TIMER_DONE_VISIBLE_MS,
  timerBadgeRect,
  timerDisplayMs,
  timerEffectivePhase,
  timerOverlayVisible,
  timerProgress,
  timerStateVisible,
  type TimerOverlayState
} from '../../src/renderer/src/core/timerOverlay'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const countdown = (patch: Partial<TimerOverlayState> = {}): TimerOverlayState => ({
  kind: 'countdown',
  phase: 'running',
  baseMs: 5 * 60000,
  anchorAt: 1000,
  direction: -1,
  durationMs: 5 * 60000,
  ...patch
})
const stopwatch = (patch: Partial<TimerOverlayState> = {}): TimerOverlayState => ({
  kind: 'stopwatch',
  phase: 'running',
  baseMs: 0,
  anchorAt: 1000,
  direction: 1,
  durationMs: 0,
  ...patch
})

describe('timer overlay preferences', () => {
  it('is on by default (teaching content, not camera) and sanitises junk', () => {
    expect(DEFAULT_TIMER_OVERLAY_PREFS).toEqual({ enabled: true, corner: 'topRight' })
    expect(sanitizeTimerOverlayPrefs(null)).toEqual(DEFAULT_TIMER_OVERLAY_PREFS)
    expect(sanitizeTimerOverlayPrefs('junk')).toEqual(DEFAULT_TIMER_OVERLAY_PREFS)
    expect(sanitizeTimerOverlayPrefs({ enabled: 'yes', corner: 'middle' })).toEqual(
      DEFAULT_TIMER_OVERLAY_PREFS
    )
    expect(sanitizeTimerOverlayPrefs({ enabled: false, corner: 'bottomLeft' })).toEqual({
      enabled: false,
      corner: 'bottomLeft'
    })
  })
})

describe('anchored display value', () => {
  it('counts down and up from the anchor with no drift', () => {
    expect(timerDisplayMs(countdown(), 1000)).toBe(300000)
    expect(timerDisplayMs(countdown(), 61000)).toBe(240000)
    expect(timerDisplayMs(stopwatch({ baseMs: 5000 }), 3500)).toBe(7500)
  })

  it('never goes below zero and ignores a backwards clock', () => {
    expect(timerDisplayMs(countdown({ baseMs: 2000 }), 999999)).toBe(0)
    expect(timerDisplayMs(countdown(), 0)).toBe(300000)
    expect(timerDisplayMs(stopwatch({ baseMs: 5000 }), 0)).toBe(5000)
  })

  it('paused and done snapshots stay frozen', () => {
    expect(timerDisplayMs(countdown({ phase: 'paused', baseMs: 42000 }), 999999)).toBe(42000)
    expect(timerDisplayMs(stopwatch({ phase: 'paused', baseMs: 42000 }), 999999)).toBe(42000)
    expect(timerDisplayMs(countdown({ phase: 'done', baseMs: 0 }), 999999)).toBe(0)
  })
})

describe('effective phase and done expiry', () => {
  it('a running countdown at zero already reads done', () => {
    const s = countdown({ baseMs: 2000 })
    expect(timerEffectivePhase(s, 2999)).toBe('running')
    expect(timerEffectivePhase(s, 3000)).toBe('done')
    expect(timerEffectivePhase(stopwatch(), 999999)).toBe('running')
  })

  it('the done badge expires after the visible window, from firing time', () => {
    const running = countdown({ baseMs: 2000 }) // fires at 3000
    expect(timerStateVisible(running, 3000 + TIMER_DONE_VISIBLE_MS - 1)).toBe(true)
    expect(timerStateVisible(running, 3000 + TIMER_DONE_VISIBLE_MS)).toBe(false)
    const done = countdown({ phase: 'done', baseMs: 0, anchorAt: 5000 })
    expect(timerStateVisible(done, 5000 + TIMER_DONE_VISIBLE_MS - 1)).toBe(true)
    expect(timerStateVisible(done, 5000 + TIMER_DONE_VISIBLE_MS)).toBe(false)
    expect(timerStateVisible(null, 0)).toBe(false)
    expect(timerStateVisible(countdown({ phase: 'paused' }), 99999999)).toBe(true)
  })
})

describe('picking which timer the badge shows', () => {
  it('running beats done beats paused; countdown wins ties', () => {
    const now = 10000
    expect(pickTimerOverlay(EMPTY_TIMER_STATES, now)).toBeNull()
    expect(
      pickTimerOverlay(
        { countdown: countdown({ phase: 'paused' }), stopwatch: stopwatch() },
        now
      )?.kind
    ).toBe('stopwatch')
    expect(
      pickTimerOverlay(
        { countdown: countdown(), stopwatch: stopwatch() },
        now
      )?.kind
    ).toBe('countdown')
    expect(
      pickTimerOverlay(
        {
          countdown: countdown({ phase: 'done', baseMs: 0, anchorAt: now }),
          stopwatch: stopwatch({ phase: 'paused', baseMs: 1000 })
        },
        now
      )?.kind
    ).toBe('countdown')
  })

  it('an expired done badge yields to a paused stopwatch', () => {
    const now = 100000
    const picked = pickTimerOverlay(
      {
        countdown: countdown({ phase: 'done', baseMs: 0, anchorAt: 1000 }),
        stopwatch: stopwatch({ phase: 'paused', baseMs: 1000 })
      },
      now
    )
    expect(picked?.kind).toBe('stopwatch')
  })
})

describe('visibility rule', () => {
  it('needs the toggle, a board mode and a live timer', () => {
    const live = { countdown: countdown(), stopwatch: null }
    expect(timerOverlayVisible(DEFAULT_TIMER_OVERLAY_PREFS, 'boardMic', live, 2000)).toBe(true)
    expect(timerOverlayVisible(DEFAULT_TIMER_OVERLAY_PREFS, 'board', live, 2000)).toBe(true)
    expect(timerOverlayVisible(DEFAULT_TIMER_OVERLAY_PREFS, 'audio', live, 2000)).toBe(false)
    expect(
      timerOverlayVisible({ ...DEFAULT_TIMER_OVERLAY_PREFS, enabled: false }, 'board', live, 2000)
    ).toBe(false)
    expect(timerOverlayVisible(DEFAULT_TIMER_OVERLAY_PREFS, 'board', EMPTY_TIMER_STATES, 2000)).toBe(
      false
    )
  })
})

describe('badge text and progress', () => {
  it('countdown rounds up so 00:00 only means time is up', () => {
    expect(formatTimerBadge(countdown({ baseMs: 299200, anchorAt: 0 }), 0)).toBe('05:00')
    expect(formatTimerBadge(countdown({ baseMs: 299000, anchorAt: 0 }), 0)).toBe('04:59')
    expect(formatTimerBadge(countdown({ baseMs: 0, anchorAt: 0 }), 0)).toBe('00:00')
    expect(formatTimerBadge(countdown({ baseMs: 65 * 60000, anchorAt: 0 }), 0)).toBe('1:05:00')
  })

  it('stopwatch shows tenths and gains hours when needed', () => {
    expect(formatTimerBadge(stopwatch({ baseMs: 75400, anchorAt: 0 }), 0)).toBe('01:15.4')
    expect(formatTimerBadge(stopwatch({ baseMs: 3723000, anchorAt: 0 }), 0)).toBe('1:02:03.0')
  })

  it('progress is countdown-only and clamped', () => {
    expect(timerProgress(countdown(), 1000)).toBe(1)
    expect(timerProgress(countdown(), 151000)).toBeCloseTo(0.5)
    expect(timerProgress(countdown(), 999999)).toBe(0)
    expect(timerProgress(stopwatch(), 1000)).toBeNull()
    expect(timerProgress(countdown({ durationMs: 0 }), 1000)).toBeNull()
  })
})

describe('badge geometry', () => {
  it('sits in each physical corner of a 1920x1080 frame, inside margins', () => {
    for (const corner of PIP_CORNERS) {
      const r = timerBadgeRect(1920, 1080, corner, 5)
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

  it('longer text gets a wider pill; every corner fits varied frames', () => {
    const short = timerBadgeRect(1920, 1080, 'topRight', 5)
    const long = timerBadgeRect(1920, 1080, 'topRight', 9)
    expect(long!.w).toBeGreaterThan(short!.w)
    for (const [w, h] of [
      [1920, 1080],
      [1280, 720],
      [1080, 1920],
      [800, 800],
      [640, 360]
    ] as const) {
      for (const corner of PIP_CORNERS) {
        const r = timerBadgeRect(w, h, corner, 9)
        expect(r, `${w}x${h} ${corner}`).not.toBeNull()
        if (!r) continue
        expect(r.x).toBeGreaterThanOrEqual(0)
        expect(r.y).toBeGreaterThanOrEqual(0)
        expect(r.x + r.w).toBeLessThanOrEqual(w)
        expect(r.y + r.h).toBeLessThanOrEqual(h)
      }
    }
  })

  it('stacks beside the camera PiP instead of covering it', () => {
    const pip = pipRect(1920, 1080, 'topRight', 'm', 'rect')!
    const r = timerBadgeRect(1920, 1080, 'topRight', 5, pip)!
    const overlaps = r.x < pip.x + pip.w && r.x + r.w > pip.x && r.y < pip.y + pip.h && r.y + r.h > pip.y
    expect(overlaps).toBe(false)
    expect(r.y).toBeGreaterThan(pip.y + pip.h)
    const pipBottom = pipRect(1920, 1080, 'bottomRight', 'm', 'rect')!
    const rb = timerBadgeRect(1920, 1080, 'bottomRight', 5, pipBottom)!
    expect(rb.y + rb.h).toBeLessThan(pipBottom.y)
    // A PiP in another corner does not move the badge.
    const pipLeft = pipRect(1920, 1080, 'bottomLeft', 'm', 'rect')!
    expect(timerBadgeRect(1920, 1080, 'topRight', 5, pipLeft)).toEqual(
      timerBadgeRect(1920, 1080, 'topRight', 5)
    )
  })

  it('degenerate frames give null (recording continues without a badge)', () => {
    expect(timerBadgeRect(0, 1080, 'topRight', 5)).toBeNull()
    expect(timerBadgeRect(1920, 0, 'topRight', 5)).toBeNull()
    expect(timerBadgeRect(Number.NaN, 100, 'topRight', 5)).toBeNull()
    expect(timerBadgeRect(60, 60, 'topRight', 5)).toBeNull()
  })
})

describe('timer overlay i18n', () => {
  it('all timer keys exist in both locales with real Arabic', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('recorder.timer'))
    expect(keys.length).toBe(5)
    for (const k of keys) {
      expect(ar, k).toHaveProperty(k)
      expect((ar as Record<string, string>)[k]).toMatch(/[؀-ۿ]/)
    }
    expect(Object.keys(ar).length).toBe(Object.keys(en).length)
    expect(Object.keys(en).length).toBeGreaterThanOrEqual(1031)
  })
})
