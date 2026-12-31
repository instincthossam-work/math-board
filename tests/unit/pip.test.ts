import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PIP_PREFS,
  pipActive,
  pipMargin,
  pipRect,
  PIP_CORNERS,
  PIP_SIZES,
  PIP_WIDTH_FRACTIONS,
  sanitizePipPrefs
} from '../../src/renderer/src/core/pip'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

describe('pip preferences', () => {
  it('is off by default (explicit opt-in) and sanitises junk', () => {
    expect(DEFAULT_PIP_PREFS.enabled).toBe(false)
    expect(sanitizePipPrefs(null)).toEqual(DEFAULT_PIP_PREFS)
    expect(sanitizePipPrefs('junk')).toEqual(DEFAULT_PIP_PREFS)
    expect(sanitizePipPrefs({ enabled: 'yes', corner: 'middle', size: 'xl' })).toEqual(DEFAULT_PIP_PREFS)
    expect(sanitizePipPrefs({ enabled: true, corner: 'topLeft', size: 'l' })).toEqual({
      enabled: true,
      corner: 'topLeft',
      size: 'l'
    })
  })

  it('size fractions grow s < m < l and stay a corner, not half the board', () => {
    expect(PIP_WIDTH_FRACTIONS.s).toBeLessThan(PIP_WIDTH_FRACTIONS.m)
    expect(PIP_WIDTH_FRACTIONS.m).toBeLessThan(PIP_WIDTH_FRACTIONS.l)
    expect(PIP_WIDTH_FRACTIONS.l).toBeLessThan(0.5)
    expect(PIP_SIZES).toEqual(['s', 'm', 'l'])
    expect(PIP_CORNERS).toHaveLength(4)
  })
})

describe('pip activation rule (privacy)', () => {
  const on = { ...DEFAULT_PIP_PREFS, enabled: true }

  it('needs opt-in AND a live camera AND a board mode', () => {
    expect(pipActive(on, 'boardMic', true)).toBe(true)
    expect(pipActive(on, 'board', true)).toBe(true)
    // No camera switched on by the teacher: board-only, unchanged.
    expect(pipActive(on, 'boardMic', false)).toBe(false)
    // Not opted in: a live camera never leaks into the file.
    expect(pipActive(DEFAULT_PIP_PREFS, 'boardMic', true)).toBe(false)
    // Audio-only has no frame to draw into.
    expect(pipActive(on, 'audio', true)).toBe(false)
  })
})

describe('pip geometry', () => {
  it('places a 16:9 rect in each corner of a 1920x1080 frame', () => {
    const m = pipMargin(1920, 1080)
    const tl = pipRect(1920, 1080, 'topLeft', 'm', 'rect')!
    expect(tl).toMatchObject({ x: m, y: m, w: 422, h: 238 })
    const br = pipRect(1920, 1080, 'bottomRight', 'm', 'rect')!
    expect(br.x).toBe(1920 - m - br.w)
    expect(br.y).toBe(1080 - m - br.h)
    const tr = pipRect(1920, 1080, 'topRight', 'm', 'rect')!
    expect([tr.x, tr.y]).toEqual([br.x, m])
    const bl = pipRect(1920, 1080, 'bottomLeft', 'm', 'rect')!
    expect([bl.x, bl.y]).toEqual([m, br.y])
  })

  it('width follows the size fraction of the frame width', () => {
    for (const size of PIP_SIZES) {
      const r = pipRect(1600, 900, 'bottomRight', size, 'rect')!
      expect(r.w).toBe(Math.round(1600 * PIP_WIDTH_FRACTIONS[size]))
      expect(r.h).toBe(Math.round((r.w * 9) / 16))
    }
  })

  it('circle shape is square with a half-width radius; rect is softly rounded', () => {
    const circle = pipRect(1920, 1080, 'bottomRight', 'm', 'circle')!
    expect(circle.w).toBe(circle.h)
    expect(circle.radius).toBe(circle.w / 2)
    const rect = pipRect(1920, 1080, 'bottomRight', 'm', 'rect')!
    expect(rect.radius).toBeGreaterThan(0)
    expect(rect.radius).toBeLessThan(rect.h / 2)
  })

  it('margin scales with the smaller side and clamps', () => {
    expect(pipMargin(1920, 1080)).toBe(32)
    expect(pipMargin(320, 240)).toBe(8)
    expect(pipMargin(4000, 3000)).toBe(48)
  })

  it('clamps inside tall/narrow frames preserving aspect', () => {
    // Portrait board: large circle would exceed the height budget.
    const r = pipRect(600, 1200, 'bottomRight', 'l', 'circle')!
    expect(r.x).toBeGreaterThanOrEqual(r.margin)
    expect(r.y).toBeGreaterThanOrEqual(r.margin)
    expect(r.x + r.w).toBeLessThanOrEqual(600 - r.margin)
    expect(r.y + r.h).toBeLessThanOrEqual(1200 - r.margin)
    expect(r.w).toBe(r.h)
    // Short wide frame: height is the binding constraint for rect too.
    const wide = pipRect(1920, 300, 'topLeft', 'l', 'rect')!
    expect(wide.y + wide.h).toBeLessThanOrEqual(300 - wide.margin)
    expect(wide.h / wide.w).toBeCloseTo(9 / 16, 1)
  })

  it('every corner/size/shape stays inside assorted frames', () => {
    for (const [fw, fh] of [
      [1920, 1080],
      [1280, 720],
      [800, 1200],
      [1024, 768],
      [640, 480]
    ]) {
      for (const corner of PIP_CORNERS) {
        for (const size of PIP_SIZES) {
          for (const shape of ['rect', 'circle'] as const) {
            const r = pipRect(fw, fh, corner, size, shape)!
            expect(r.x).toBeGreaterThanOrEqual(0)
            expect(r.y).toBeGreaterThanOrEqual(0)
            expect(r.x + r.w).toBeLessThanOrEqual(fw)
            expect(r.y + r.h).toBeLessThanOrEqual(fh)
          }
        }
      }
    }
  })

  it('degenerate frames give null (recording continues board-only)', () => {
    expect(pipRect(0, 1080, 'bottomRight', 'm', 'rect')).toBeNull()
    expect(pipRect(1920, 0, 'bottomRight', 'm', 'rect')).toBeNull()
    expect(pipRect(-100, 100, 'bottomRight', 'm', 'rect')).toBeNull()
    expect(pipRect(Number.NaN, 100, 'bottomRight', 'm', 'rect')).toBeNull()
    expect(pipRect(40, 40, 'bottomRight', 'l', 'circle')).toBeNull()
  })
})

describe('pip i18n', () => {
  it('all pip keys exist in both locales with real Arabic', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('recorder.pip'))
    expect(keys.length).toBe(11)
    for (const k of keys) {
      expect(ar, k).toHaveProperty(k)
      expect((ar as Record<string, string>)[k]).toMatch(/[؀-ۿ]/)
    }
    expect(Object.keys(ar).length).toBe(Object.keys(en).length)
    expect(Object.keys(en).length).toBeGreaterThanOrEqual(1031)
  })
})
