import { describe, expect, it } from 'vitest'
import { PX_PER_CM } from '../../src/renderer/src/core/compass'
import {
  clampSetSquareLength,
  formatCm,
  MAX_SET_SQUARE_LENGTH,
  MIN_SET_SQUARE_LENGTH,
  pointOnSetSquareFrame,
  projectDeltaOnBase,
  resizedSetSquareLength,
  rotationDegrees,
  setSquareHeight,
  setSquareIncenter,
  setSquareInradius,
  setSquareInnerVertices,
  setSquareSidesCm,
  setSquareTicks,
  setSquareVertices,
  toggleVariant,
  variantAngles
} from '../../src/renderer/src/core/setSquare'
import { COMMANDS } from '../../src/shared/commands'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

describe('set square variants', () => {
  it('has the two standard angle triples, each summing to 180°', () => {
    expect(variantAngles('iso45')).toEqual([90, 45, 45])
    expect(variantAngles('scalene30')).toEqual([90, 30, 60])
    for (const v of ['iso45', 'scalene30'] as const) {
      expect(variantAngles(v).reduce((s, a) => s + a, 0)).toBe(180)
    }
  })

  it('toggles between the variants', () => {
    expect(toggleVariant('iso45')).toBe('scalene30')
    expect(toggleVariant('scalene30')).toBe('iso45')
  })

  it('45° square has equal legs; 30° square height is base/√3', () => {
    expect(setSquareHeight('iso45', 300)).toBe(300)
    expect(setSquareHeight('scalene30', 300)).toBeCloseTo(300 / Math.sqrt(3), 10)
  })

  it('vertices put the right angle at the origin, base on +x, height on -y', () => {
    const [a, b, c] = setSquareVertices('scalene30', 300)
    expect(a).toEqual({ x: 0, y: 0 })
    expect(b).toEqual({ x: 300, y: 0 })
    expect(c.x).toBe(0)
    expect(c.y).toBeLessThan(0)
    // The angle at the base end really is 30°.
    const angleAtB = Math.atan2(Math.abs(c.y), b.x)
    expect((angleAtB * 180) / Math.PI).toBeCloseTo(30, 10)
  })

  it('side lengths in cm follow the shared instrument scale', () => {
    const iso = setSquareSidesCm('iso45', 15 * PX_PER_CM)
    expect(iso.base).toBeCloseTo(15, 10)
    expect(iso.height).toBeCloseTo(15, 10)
    expect(iso.hypotenuse).toBeCloseTo(15 * Math.SQRT2, 10)
    const sca = setSquareSidesCm('scalene30', 20 * PX_PER_CM)
    // Hypotenuse is twice the short (vertical) leg in a 30-60-90 triangle.
    expect(sca.hypotenuse).toBeCloseTo(2 * sca.height, 10)
    expect(formatCm(sca.base)).toBe('20.0')
  })
})

describe('hollow frame', () => {
  it('inner triangle is similar, strictly inside, edges inset by the frame', () => {
    const L = 15 * PX_PER_CM
    const inner = setSquareInnerVertices('iso45', L, 34)!
    expect(inner).not.toBeNull()
    // Base edge of the inner triangle sits exactly `frame` above the outer base.
    expect(inner[0].y).toBeCloseTo(-34, 8)
    expect(inner[1].y).toBeCloseTo(-34, 8)
    // Vertical edge sits exactly `frame` right of the outer vertical leg.
    expect(inner[0].x).toBeCloseTo(34, 8)
    expect(inner[2].x).toBeCloseTo(34, 8)
    // Similarity: inner legs stay equal for the 45° square.
    expect(inner[1].x - inner[0].x).toBeCloseTo(inner[0].y - inner[2].y, 8)
  })

  it('returns null when the frame would swallow the instrument', () => {
    expect(setSquareInnerVertices('iso45', MIN_SET_SQUARE_LENGTH, 10_000)).toBeNull()
    expect(setSquareInradius('iso45', 300)).toBeCloseTo((600 - 300 * Math.SQRT2) / 2, 10)
  })

  it('incentre is equidistant from all three edges', () => {
    const L = 400
    const c = setSquareIncenter('scalene30', L)
    const r = setSquareInradius('scalene30', L)
    expect(Math.abs(c.y)).toBeCloseTo(r, 8) // distance to base
    expect(c.x).toBeCloseTo(r, 8) // distance to vertical leg
    const h = setSquareHeight('scalene30', L)
    const distHyp = Math.abs(h * c.x - L * c.y - L * h) / Math.hypot(h, L)
    expect(distHyp).toBeCloseTo(r, 8)
  })

  it('frame hit test: on the frame yes, in the hollow or outside no', () => {
    const L = 15 * PX_PER_CM
    expect(pointOnSetSquareFrame({ x: L / 2, y: -10 }, 'iso45', L)).toBe(true) // base frame
    expect(pointOnSetSquareFrame({ x: 10, y: -L / 2 }, 'iso45', L)).toBe(true) // vertical frame
    const centre = setSquareIncenter('iso45', L)
    expect(pointOnSetSquareFrame(centre, 'iso45', L)).toBe(false) // hollow
    expect(pointOnSetSquareFrame({ x: L, y: -L }, 'iso45', L)).toBe(false) // outside
    expect(pointOnSetSquareFrame({ x: -5, y: -5 }, 'iso45', L)).toBe(false)
  })
})

describe('resize and rotation helpers', () => {
  it('clamps length to 4–40 cm', () => {
    expect(clampSetSquareLength(1)).toBe(MIN_SET_SQUARE_LENGTH)
    expect(clampSetSquareLength(10_000)).toBe(MAX_SET_SQUARE_LENGTH)
    expect(resizedSetSquareLength(300, -10_000, false)).toBe(MIN_SET_SQUARE_LENGTH)
    expect(resizedSetSquareLength(300, 10_000, false)).toBe(MAX_SET_SQUARE_LENGTH)
  })

  it('Shift snaps the resized length to whole half centimetres', () => {
    const snapped = resizedSetSquareLength(15 * PX_PER_CM, 13, true)
    expect(snapped / (PX_PER_CM / 2)).toBeCloseTo(Math.round(snapped / (PX_PER_CM / 2)), 10)
    expect(resizedSetSquareLength(300, 13, false)).toBe(313)
  })

  it('projects pointer deltas onto the rotated base axis', () => {
    expect(projectDeltaOnBase(10, 0, 0)).toBe(10)
    expect(projectDeltaOnBase(0, 10, Math.PI / 2)).toBeCloseTo(10, 10)
    expect(projectDeltaOnBase(10, 0, Math.PI / 2)).toBeCloseTo(0, 10)
    expect(projectDeltaOnBase(10, 10, Math.PI / 4)).toBeCloseTo(10 * Math.SQRT2, 10)
  })

  it('rotation readout wraps to 0–359', () => {
    expect(rotationDegrees(0)).toBe(0)
    expect(rotationDegrees(Math.PI / 2)).toBe(90)
    expect(rotationDegrees(-Math.PI / 2)).toBe(270)
    expect(rotationDegrees(3 * Math.PI)).toBe(180)
  })

  it('millimetre ticks: 151 ticks on a 15 cm leg, majors every centimetre', () => {
    const ticks = setSquareTicks(15 * PX_PER_CM)
    expect(ticks).toHaveLength(151)
    expect(ticks.filter((t) => t.major)).toHaveLength(16)
    expect(ticks[10]).toMatchObject({ major: true, cm: 1 })
    expect(ticks[10].offset).toBeCloseTo(PX_PER_CM, 10)
  })
})

describe('set square wiring', () => {
  it('has a Teaching command whose suffix is the widget id', () => {
    const cmd = COMMANDS.find((c) => c.id === 'teach.setsquare')
    expect(cmd).toBeDefined()
    expect(cmd!.category).toBe('Teaching')
    expect(cmd!.id.slice('teach.'.length)).toBe('setsquare')
  })

  it('labels exist in both locales and the Arabic is real Arabic', () => {
    for (const key of [
      'command.teach.setsquare',
      'teach.setsquare',
      'instrument.setSquareLabel',
      'instrument.closeSetSquare',
      'instrument.rotateSetSquare',
      'instrument.resizeSetSquare',
      'instrument.switchSetSquare'
    ]) {
      expect(en).toHaveProperty(key)
      expect(ar).toHaveProperty(key)
      expect((ar as Record<string, string>)[key]).toMatch(/[\u0600-\u06FF]/)
    }
    expect((ar as Record<string, string>)['teach.setsquare']).toBe('المثلث القائم')
  })
})
