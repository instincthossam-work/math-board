import { describe, expect, it } from 'vitest'
import {
  calligraphyOutline,
  effectiveWidth,
  NIB_ANGLE_DEG,
  NIB_EDGE_FRACTION,
  nibAngleRad,
  nibDirection,
  nibWidthFactor,
  pressureScale
} from '../../src/renderer/src/core/calligraphy'
import { penOutline, usesOutline } from '../../src/renderer/src/core/strokes'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const DEG = Math.PI / 180

/** Perpendicular distance from point p to the line through a with direction d. */
function distToLine(p: number[], a: number[], d: [number, number]): number {
  return Math.abs((p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0])
}

describe('calligraphy nib width', () => {
  it('is a hairline along the nib edge and full width across it', () => {
    expect(nibWidthFactor(nibAngleRad())).toBeCloseTo(0, 12)
    expect(nibWidthFactor(nibAngleRad() + Math.PI / 2)).toBeCloseTo(1, 12)
    expect(nibWidthFactor(nibAngleRad() - Math.PI / 2)).toBeCloseTo(1, 12)
    expect(effectiveWidth(20, nibAngleRad() + Math.PI / 2)).toBeCloseTo(20, 10)
  })

  it('gives Arabic contrast at a 30° nib: downstrokes thick, horizontals thinner', () => {
    expect(NIB_ANGLE_DEG).toBe(30)
    const horizontal = nibWidthFactor(0) // travelling +x
    const vertical = nibWidthFactor(Math.PI / 2) // travelling down (+y)
    expect(horizontal).toBeCloseTo(0.5, 12) // sin 30°
    expect(vertical).toBeCloseTo(Math.sin(60 * DEG), 12)
    expect(vertical).toBeGreaterThan(horizontal)
    // Direction reversal inks the same width.
    expect(nibWidthFactor(Math.PI)).toBeCloseTo(horizontal, 12)
    expect(nibWidthFactor(-Math.PI / 2)).toBeCloseTo(vertical, 12)
  })

  it('nib direction is a unit vector at the nib angle', () => {
    const [ux, uy] = nibDirection()
    expect(Math.hypot(ux, uy)).toBeCloseTo(1, 12)
    expect(Math.atan2(uy, ux)).toBeCloseTo(30 * DEG, 12)
  })

  it('pressure only scales the nib when real pressure data exists', () => {
    expect(pressureScale(0, false)).toBe(1)
    expect(pressureScale(1, false)).toBe(1)
    expect(pressureScale(0, true)).toBeCloseTo(0.45, 12)
    expect(pressureScale(1, true)).toBeCloseTo(1, 12)
    expect(pressureScale(2, true)).toBeCloseTo(1, 12) // clamped
    expect(pressureScale(-1, true)).toBeCloseTo(0.45, 12)
  })
})

describe('calligraphy outline', () => {
  it('offsets both sides by half the nib edge, so width across travel matches the model', () => {
    // Horizontal stroke, nib width 20: inked width should be 20·sin30° = 10.
    const pts = [0, 0, 0.5, 50, 0, 0.5, 100, 0, 0.5]
    const outline = calligraphyOutline(pts, 20, false)
    expect(outline).toHaveLength(6)
    const ys = outline.map((p) => p[1])
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(effectiveWidth(20, 0), 10)
    // Each left point is exactly half a nib (10) from its centre point.
    for (let i = 0; i < 3; i++) {
      expect(Math.hypot(outline[i][0] - pts[i * 3], outline[i][1] - pts[i * 3 + 1])).toBeCloseTo(10, 10)
    }
  })

  it('a stroke travelling across the nib inks the full nib width', () => {
    const a = nibAngleRad() + Math.PI / 2
    const d: [number, number] = [Math.cos(a), Math.sin(a)]
    const pts = [0, 0, 0.5, 60 * d[0], 60 * d[1], 0.5]
    const outline = calligraphyOutline(pts, 20, false)
    // Farthest outline point from the centre-line is half the full width.
    const farthest = Math.max(...outline.map((p) => distToLine(p, [0, 0], d)))
    expect(farthest).toBeCloseTo(10, 10)
  })

  it('a stroke travelling along the nib edge collapses to a hairline', () => {
    const [ux, uy] = nibDirection()
    const pts = [0, 0, 0.5, 80 * ux, 80 * uy, 0.5]
    const outline = calligraphyOutline(pts, 20, false)
    const farthest = Math.max(...outline.map((p) => distToLine(p, [0, 0], [ux, uy])))
    expect(farthest).toBeCloseTo(0, 10)
  })

  it('a single point stamps the nib: width along the edge, hairline across it', () => {
    const outline = calligraphyOutline([100, 100, 0.5], 20, false)
    expect(outline).toHaveLength(4)
    const [ux, uy] = nibDirection()
    const along = outline.map((p) => (p[0] - 100) * ux + (p[1] - 100) * uy)
    const across = outline.map((p) => -(p[0] - 100) * uy + (p[1] - 100) * ux)
    expect(Math.max(...along) - Math.min(...along)).toBeCloseTo(20, 10)
    expect(Math.max(...across) - Math.min(...across)).toBeCloseTo(20 * NIB_EDGE_FRACTION, 10)
  })

  it('real pressure narrows the nib; mouse pressure values are ignored', () => {
    const light = calligraphyOutline([0, 0, 0, 50, 0, 0], 20, true)
    const mouse = calligraphyOutline([0, 0, 0, 50, 0, 0], 20, false)
    const span = (o: number[][]) => Math.max(...o.map((p) => p[1])) - Math.min(...o.map((p) => p[1]))
    expect(span(mouse)).toBeCloseTo(10, 10)
    expect(span(light)).toBeCloseTo(10 * 0.45, 10)
  })

  it('degenerate input yields no outline', () => {
    expect(calligraphyOutline([], 20, false)).toEqual([])
    expect(calligraphyOutline([0, 0, 0.5], 0, false)).toEqual([])
  })
})

describe('calligraphy wiring', () => {
  const base = { points: [0, 0, 0.5, 50, 0, 0.5], width: 20, pressure: false }

  it('penOutline routes calligraphy to the nib outline, other styles unchanged', () => {
    expect(penOutline({ ...base, style: 'calligraphy' })).toEqual(calligraphyOutline(base.points, 20, false))
    expect(penOutline({ ...base, style: 'pen' })).not.toEqual(calligraphyOutline(base.points, 20, false))
  })

  it('calligraphy strokes render as filled outlines like the pressure pen', () => {
    expect(usesOutline({ tool: 'pen', style: 'calligraphy' })).toBe(true)
    expect(usesOutline({ tool: 'pen', style: 'pen' })).toBe(true)
    expect(usesOutline({ tool: 'pen', style: 'marker' })).toBe(false)
    expect(usesOutline({ tool: 'highlighter', style: 'calligraphy' })).toBe(false)
  })

  it('has matching ar/en labels, with real Arabic text', () => {
    for (const key of ['prop.pen.calligraphyTip', 'settings.penStyle.calligraphy'] as const) {
      expect(ar[key]).toBeTruthy()
      expect(en[key]).toBeTruthy()
      expect(/[؀-ۿ]/.test(ar[key])).toBe(true)
    }
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort())
  })
})
