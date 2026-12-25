import { describe, expect, it } from 'vitest'
import {
  angleInSweep,
  angleStep,
  arcBounds,
  arcEndPoint,
  arcPoints,
  cmToRadius,
  CompassSession,
  distToArc,
  formatRadiusCm,
  isFullCircle,
  PX_PER_CM,
  radiusToCm,
  sectorContains,
  snapCompassAngle,
  snapRadius,
  sweepDegrees,
  TAU
} from '../../src/renderer/src/core/compass'
import { translateObjectData } from '../../src/renderer/src/core/document'
import { isErasable } from '../../src/renderer/src/core/eraser'
import { hitTest, objectBounds, scaleObject, touchesCircle } from '../../src/renderer/src/core/geometry'
import { objectInLasso } from '../../src/renderer/src/core/lasso'
import type { ArcObject } from '../../src/renderer/src/core/model'
import { COMMANDS } from '../../src/shared/commands'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const arc = (over: Partial<ArcObject> = {}): ArcObject => ({
  id: 'a1',
  type: 'arc',
  cx: 500,
  cy: 400,
  radius: 200,
  startAngle: 0,
  sweep: Math.PI / 2,
  stroke: '#1E2228',
  fill: null,
  strokeWidth: 3,
  dash: 'solid',
  showCenter: true,
  ...over
})

const at = (cx: number, cy: number, r: number, deg: number) => ({
  x: cx + r * Math.cos((deg * Math.PI) / 180),
  y: cy + r * Math.sin((deg * Math.PI) / 180)
})

describe('compass geometry', () => {
  it('measures radius in centimetres at the ruler scale', () => {
    expect(PX_PER_CM).toBeCloseTo(96 / 2.54)
    expect(radiusToCm(cmToRadius(5))).toBeCloseTo(5)
    expect(formatRadiusCm(cmToRadius(5))).toBe('5.0')
    expect(sweepDegrees(-Math.PI)).toBe(180)
    expect(sweepDegrees(TAU)).toBe(360)
  })

  it('snaps angles to 15° with Shift and settles gently onto 5° without', () => {
    expect(snapCompassAngle((22 * Math.PI) / 180, true)).toBeCloseTo((15 * Math.PI) / 180)
    expect(snapCompassAngle((23 * Math.PI) / 180, true)).toBeCloseTo((30 * Math.PI) / 180)
    expect(snapCompassAngle((30.4 * Math.PI) / 180, false)).toBeCloseTo((30 * Math.PI) / 180)
    expect(snapCompassAngle((32 * Math.PI) / 180, false)).toBeCloseTo((32 * Math.PI) / 180)
  })

  it('snaps radius to half-centimetres with Shift and clamps the opening', () => {
    expect(snapRadius(cmToRadius(5.24), true)).toBeCloseTo(cmToRadius(5))
    expect(snapRadius(cmToRadius(5.26), true)).toBeCloseTo(cmToRadius(5.5))
    expect(snapRadius(123.4, false)).toBe(123.4)
    expect(snapRadius(1e9, false)).toBeLessThanOrEqual(4000)
  })

  it('knows which directions lie inside a sweep, both directions and full circle', () => {
    expect(angleInSweep(Math.PI / 4, 0, Math.PI / 2)).toBe(true)
    expect(angleInSweep(Math.PI, 0, Math.PI / 2)).toBe(false)
    expect(angleInSweep(-Math.PI / 4, 0, -Math.PI / 2)).toBe(true)
    expect(angleInSweep(Math.PI / 4, 0, -Math.PI / 2)).toBe(false)
    // Sweep crossing the ±π seam.
    expect(angleInSweep(-Math.PI + 0.1, Math.PI - 0.2, 0.6)).toBe(true)
    expect(angleInSweep(1, 2, TAU)).toBe(true)
    expect(isFullCircle(-TAU)).toBe(true)
    expect(angleStep(3.1, -3.1)).toBeCloseTo(TAU - 6.2)
  })

  it('computes exact arc bounds including cardinal extremes', () => {
    // Quarter arc right→bottom: bounds are the quadrant square.
    expect(arcBounds(arc())).toEqual({ x: 500, y: 400, w: 200, h: 200 })
    // Arc through the top extreme extends to cy−r but not to the sides.
    const top = arcBounds(arc({ startAngle: (-150 * Math.PI) / 180, sweep: (120 * Math.PI) / 180 }))
    expect(top.y).toBeCloseTo(200)
    expect(top.x).toBeGreaterThan(300)
    expect(top.x + top.w).toBeLessThan(700)
    expect(arcBounds(arc({ sweep: TAU }))).toEqual({ x: 300, y: 200, w: 400, h: 400 })
  })

  it('measures distance to the curve and sector containment', () => {
    const g = arc()
    expect(distToArc(g, 700, 400)).toBeCloseTo(0)
    expect(distToArc(g, 720, 400)).toBeCloseTo(20)
    // Outside the sweep, distance is to the nearer endpoint.
    expect(distToArc(g, 300, 400)).toBeCloseTo(Math.hypot(200, 200)) // to end point (500,600)
    expect(sectorContains(g, 600, 500)).toBe(true)
    expect(sectorContains(g, 400, 500)).toBe(false)
    expect(sectorContains(g, 500, 400)).toBe(true)
    const pts = arcPoints(arc({ sweep: TAU }))
    expect(pts.length).toBeGreaterThan(100)
    expect(arcEndPoint(g)).toEqual({ x: 500, y: 600 })
  })
})

describe('compass gesture session', () => {
  it('centre → lock radius → sweep clockwise, radius stays locked', () => {
    const s = new CompassSession()
    s.placeCenter(500, 400)
    expect(s.phase).toBe('radius')
    const p0 = at(500, 400, 200, 0)
    expect(s.lockRadius(p0.x, p0.y, false)).toBe(true)
    // Pointer wanders far out while sweeping; radius must not follow.
    for (const deg of [30, 60, 90]) {
      const p = at(500, 400, 900, deg)
      s.updateSweep(p.x, p.y, false)
    }
    const g = s.geometry()!
    expect(g.radius).toBeCloseTo(200)
    expect(g.sweep).toBeCloseTo(Math.PI / 2)
    expect(g.startAngle).toBeCloseTo(0)
  })

  it('sweeps counter-clockwise past 180° and clamps at a full turn', () => {
    const s = new CompassSession()
    s.placeCenter(0, 0)
    s.lockRadius(100, 0, false)
    for (let deg = -30; deg >= -390; deg -= 30) {
      const p = at(0, 0, 100, deg)
      s.updateSweep(p.x, p.y, false)
    }
    expect(s.geometry()!.sweep).toBeCloseTo(-TAU)
    // Reversing after clamping unwinds from the clamp, not from −390°.
    const p = at(0, 0, 100, -330)
    s.updateSweep(p.x, p.y, false)
    expect(s.geometry()!.sweep).toBeCloseTo(-TAU + Math.PI / 3) // −390°≡−30° → −330°≡30° is a +60° step
  })

  it('Shift snaps the locked radius/start and the total sweep', () => {
    const s = new CompassSession()
    s.placeCenter(0, 0)
    const p = at(0, 0, cmToRadius(5.24), 22)
    expect(s.lockRadius(p.x, p.y, true)).toBe(true)
    const q = at(0, 0, 100, 22 + 44)
    s.updateSweep(q.x, q.y, true)
    const g = s.geometry()!
    expect(g.radius).toBeCloseTo(cmToRadius(5))
    expect(g.startAngle).toBeCloseTo((15 * Math.PI) / 180)
    expect(g.sweep).toBeCloseTo((45 * Math.PI) / 180)
  })

  it('rejects a too-small opening, back-steps, cancels, and click-click-click is a full circle', () => {
    const s = new CompassSession()
    s.placeCenter(0, 0)
    expect(s.lockRadius(3, 0, false)).toBe(false)
    expect(s.phase).toBe('radius')
    expect(s.lockRadius(100, 0, false)).toBe(true)
    expect(s.geometry()!.sweep).toBe(TAU) // finished without sweeping
    s.back()
    expect(s.phase).toBe('radius')
    s.back()
    expect(s.phase).toBe('idle')
    expect(s.geometry()).toBeNull()
    s.placeCenter(0, 0)
    s.lockRadius(100, 0, false)
    s.fullCircle()
    expect(s.geometry()!.sweep).toBe(TAU)
    s.cancel()
    expect(s.preview()).toBeNull()
  })
})

describe('arc object integration', () => {
  it('bounds include the centre dot, hit test follows the curve', () => {
    const b = objectBounds(arc())
    expect(b.x).toBeLessThanOrEqual(500)
    expect(b.y).toBeLessThanOrEqual(400)
    expect(hitTest(arc(), 700, 400, 2)).toBe(true)
    expect(hitTest(arc(), 500, 400, 2)).toBe(true) // centre dot
    expect(hitTest(arc(), 560, 460, 2)).toBe(false) // inside quadrant, off curve, unfilled
    expect(hitTest(arc({ fill: '#F2C522' }), 560, 460, 2)).toBe(true) // filled sector
    expect(touchesCircle(arc(), 705, 400, 10)).toBe(true)
    expect(touchesCircle(arc(), 300, 200, 10)).toBe(false)
  })

  it('translates, scales (staying circular), erases and lassos like other objects', () => {
    const moved = translateObjectData(arc(), 10, -5)
    expect([moved.cx, moved.cy]).toEqual([510, 395])
    const scaled = scaleObject(arc(), { x: 500, y: 400, w: 200, h: 200 }, { x: 500, y: 400, w: 400, h: 400 })
    expect(scaled.radius).toBeCloseTo(400)
    expect(isErasable(arc(), 'object')).toBe(true)
    expect(isErasable(arc(), 'partial')).toBe(false)
    const loop = [650, 350, 750, 350, 750, 450, 650, 450]
    expect(objectInLasso(arc(), loop)).toBe(true)
    expect(objectInLasso(arc(), [0, 0, 50, 0, 50, 50, 0, 50])).toBe(false)
  })

  it('is wired as a tool: command C, locales with real Arabic', () => {
    const cmd = COMMANDS.find((c) => c.id === 'tool.compass')
    expect(cmd?.keys).toEqual(['C'])
    expect((en as Record<string, string>)['command.tool.compass']).toBe('Compass')
    const keys = Object.keys(en).filter((k) => k.startsWith('compass.') || k === 'teach.compass' || k === 'prop.type.arc')
    expect(keys.length).toBe(6)
    for (const k of keys) {
      expect((ar as Record<string, string>)[k]).toMatch(/[؀-ۿ]/)
    }
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort())
  })
})
