import { describe, expect, it } from 'vitest'
import {
  compileCurve,
  compileFunction,
  compileImplicit,
  compileParametric,
  compilePolar,
  formatCurveEquation,
  dataToPixel,
  DEFAULT_GRAPH_VIEW,
  formatTick,
  GraphError,
  niceTicks,
  panView,
  pixelToData,
  sampleCurve,
  sampleFunction,
  sampleImplicit,
  sampleParametric,
  samplePolar,
  zoomView
} from '../../src/renderer/src/core/graph'
import { COMMANDS } from '../../src/shared/commands'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const f = (src: string) => compileFunction(src)

describe('graph expression compiler', () => {
  it('evaluates polynomials, with optional y= / f(x)= prefix', () => {
    expect(f('x^2 + 2x + 1')(3)).toBe(16)
    expect(f('y = x^2')(4)).toBe(16)
    expect(f('f(x)=2x-1')(5)).toBe(9)
    expect(f('5')(123)).toBe(5)
  })

  it('respects precedence, right-associative power and unary minus', () => {
    expect(f('2+3x')(2)).toBe(8)
    expect(f('x^2^3')(2)).toBe(256) // x^(2^3), not (x^2)^3
    expect(f('-x^2')(3)).toBe(-9)
    expect(f('(-x)^2')(3)).toBe(9)
    expect(f('x^-2')(2)).toBe(0.25)
    expect(f('(x+1)(x-1)')(3)).toBe(8)
    expect(f('10-x-3')(2)).toBe(5)
    expect(f('x/2/2')(8)).toBe(2)
  })

  it('supports implicit multiplication with x, constants and functions', () => {
    expect(f('2x')(7)).toBe(14)
    expect(f('3(x+1)')(2)).toBe(9)
    expect(f('x(x+2)')(3)).toBe(15)
    expect(f('2pix')(1)).toBeCloseTo(2 * Math.PI)
    expect(f('2e')(0)).toBeCloseTo(2 * Math.E)
    expect(f('2ex')(1)).toBeCloseTo(2 * Math.E)
    expect(f('3sin(x)')(Math.PI / 2)).toBeCloseTo(3)
    expect(f('1/2x')(4)).toBe(2) // binds like *, as in the calculator
  })

  it('supports trig/log/root functions in radians and constants pi/e/tau', () => {
    expect(f('sin(x)')(Math.PI / 2)).toBeCloseTo(1)
    expect(f('cos(pi)')(0)).toBeCloseTo(-1)
    expect(f('tan(x)')(Math.PI / 4)).toBeCloseTo(1)
    expect(f('sqrt(x)')(9)).toBe(3)
    expect(f('cbrt(x)')(-27)).toBeCloseTo(-3)
    expect(f('root(x,3)')(-8)).toBeCloseTo(-2)
    expect(f('log(x)')(1000)).toBeCloseTo(3)
    expect(f('log(x,2)')(8)).toBeCloseTo(3)
    expect(f('ln(e^x)')(2)).toBeCloseTo(2)
    expect(f('abs(x)')(-4)).toBe(4)
    expect(f('exp(x)')(1)).toBeCloseTo(Math.E)
    expect(f('tau')(0)).toBeCloseTo(2 * Math.PI)
    expect(f('πx')(2)).toBeCloseTo(2 * Math.PI)
    expect(f('floor(x)+ceil(x)')(1.2)).toBe(3)
    expect(f('x!')(5)).toBe(120)
  })

  it('yields NaN/Infinity outside the domain instead of throwing', () => {
    expect(f('sqrt(x)')(-1)).toBeNaN()
    expect(f('log(x)')(0)).toBe(-Infinity)
    expect(f('1/x')(0)).toBe(Infinity)
    expect(f('asin(x)')(2)).toBeNaN()
  })

  it('rejects syntax errors with a coded GraphError (no eval anywhere)', () => {
    const code = (src: string) => {
      try {
        compileFunction(src)
        return null
      } catch (err) {
        expect(err).toBeInstanceOf(GraphError)
        return (err as GraphError).code
      }
    }
    expect(code('')).toBe('empty')
    expect(code('y =')).toBe('empty')
    expect(code('foo(x)')).toBe('unknownName')
    expect(code('alert(1)')).toBe('unknownName')
    expect(code('sin x')).toBe('needsParens')
    expect(code('(x+1')).toBe('missingParen')
    expect(code('x+')).toBe('incomplete')
    expect(code('x @ 2')).toBe('unexpected')
    expect(code('x)')).toBe('unexpected')
    expect(code('2y')).toBe('unknownName')
  })
})

describe('graph sampling and discontinuities', () => {
  it('samples a continuous function as one segment across the view', () => {
    const segments = sampleFunction(f('x^2'), DEFAULT_GRAPH_VIEW, 400)
    expect(segments).toHaveLength(1)
    expect(segments[0][0].x).toBe(-10)
    expect(segments[0][segments[0].length - 1].x).toBe(10)
  })

  it('breaks at the 1/x asymptote instead of drawing through it', () => {
    const segments = sampleFunction(f('1/x'), DEFAULT_GRAPH_VIEW, 800)
    expect(segments.length).toBeGreaterThanOrEqual(2)
    for (const seg of segments) {
      const signs = new Set(seg.map((p) => Math.sign(p.x)))
      expect(signs.size).toBe(1) // no segment straddles x=0
    }
  })

  it('breaks tan(x) at every asymptote in view', () => {
    const segments = sampleFunction(f('tan(x)'), DEFAULT_GRAPH_VIEW, 1600)
    // Asymptotes at ±π/2, ±3π/2, ±5π/2 inside [-10,10] → 7 branches.
    expect(segments.length).toBeGreaterThanOrEqual(6)
    for (const seg of segments) {
      for (let i = 1; i < seg.length; i++) {
        // Steep steps inside one branch are fine; crossing from far above
        // the view to far below it (through an asymptote) is not.
        const crossesAsymptote =
          (seg[i - 1].y > 10 && seg[i].y < -10) || (seg[i - 1].y < -10 && seg[i].y > 10)
        expect(crossesAsymptote).toBe(false)
      }
    }
  })

  it('starts sqrt(x) at its domain edge and keeps steep exp(x) connected', () => {
    const sqrtSegs = sampleFunction(f('sqrt(x)'), DEFAULT_GRAPH_VIEW, 400)
    expect(sqrtSegs).toHaveLength(1)
    expect(sqrtSegs[0][0].x).toBeGreaterThanOrEqual(0)
    expect(sqrtSegs[0][0].x).toBeLessThan(0.1)

    const expSegs = sampleFunction(f('exp(x)'), DEFAULT_GRAPH_VIEW, 800)
    expect(expSegs).toHaveLength(1)
  })
})

describe('graph view helpers', () => {
  it('produces nice 1/2/5 ticks and formats them without float dust', () => {
    const { step, ticks } = niceTicks(-10, 10, 10)
    expect(step).toBe(2)
    expect(ticks).toEqual([-10, -8, -6, -4, -2, 0, 2, 4, 6, 8, 10])
    const small = niceTicks(0, 1, 10)
    expect(small.step).toBeCloseTo(0.1)
    expect(small.ticks.map((v) => formatTick(v, small.step))).toContain('0.3')
    expect(formatTick(-0, 2)).toBe('0')
  })

  it('round-trips data↔pixel, pans with the pointer and zooms around the anchor', () => {
    const view = DEFAULT_GRAPH_VIEW
    const px = dataToPixel(view, 400, 300, { x: 5, y: 5 })
    expect(px).toEqual({ x: 300, y: 75 })
    expect(pixelToData(view, 400, 300, px.x, px.y)).toEqual({ x: 5, y: 5 })

    const panned = panView(view, 40, -30, 400, 300)
    expect(panned.xMin).toBeCloseTo(-12)
    expect(panned.yMin).toBeCloseTo(-12)

    const zoomed = zoomView(view, 2, 200, 150, 400, 300)
    expect(zoomed).toEqual({ xMin: -5, xMax: 5, yMin: -5, yMax: 5 })
    // Anchor off-centre stays under the same pixel.
    const anchored = zoomView(view, 2, 300, 75, 400, 300)
    expect(pixelToData(anchored, 400, 300, 300, 75)).toEqual({ x: 5, y: 5 })
    // Zoom is clamped, never degenerate.
    const maxed = zoomView(view, 1e12, 200, 150, 400, 300)
    expect(maxed.xMax - maxed.xMin).toBeGreaterThanOrEqual(1e-6)
  })

  it('is wired as a teaching widget: command, locales with real Arabic', () => {
    const cmd = COMMANDS.find((c) => c.id === 'teach.graph')
    expect(cmd).toMatchObject({ label: 'Function Grapher', category: 'Teaching' })
    expect((en as Record<string, string>)['command.teach.graph']).toBe('Function Grapher')
    expect((ar as Record<string, string>)['command.teach.graph']).toMatch(/[؀-ۿ]/)
    const graphKeys = Object.keys(en).filter((k) => k.startsWith('graph.'))
    expect(graphKeys.length).toBe(23)
    for (const key of graphKeys) {
      const arValue = (ar as Record<string, string>)[key]
      expect(arValue, key).toBeTruthy()
      expect(arValue, key).toMatch(/[؀-ۿ]/)
      expect(arValue, key).not.toBe((en as Record<string, string>)[key])
    }
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort())
  })
})

describe('implicit curves (marching squares)', () => {
  it('compiles equations in x and y into a zero-set field', () => {
    const circle = compileImplicit('x^2 + y^2 = 25')
    expect(circle(3, 4)).toBe(0)
    expect(circle(0, 0)).toBe(-25)
    expect(compileImplicit('x^2/9 + y^2/4 = 1')(3, 0)).toBe(0) // ellipse
    expect(compileImplicit('x^2 + y^2 - 25')(5, 0)).toBe(0) // bare means = 0
    expect(compileImplicit('xy = 6')(2, 3)).toBe(0) // implicit multiplication
    expect(compileImplicit('y^2 = x')(4, -2)).toBe(0)
    expect(() => compileImplicit('x = y = 1')).toThrow(GraphError)
    expect(() => compileImplicit('x^2 + theta = 1')).toThrow(GraphError)
    expect(() => compileImplicit('= 5')).toThrow(GraphError)
  })

  it('traces a circle: many segments, every point on radius 5, both hemispheres', () => {
    const segments = sampleImplicit(compileImplicit('x^2 + y^2 = 25'), DEFAULT_GRAPH_VIEW)
    expect(segments.length).toBeGreaterThan(100)
    const pts = segments.flat()
    for (const pt of pts) expect(Math.abs(Math.hypot(pt.x, pt.y) - 5)).toBeLessThan(0.05)
    expect(Math.max(...pts.map((p) => p.y))).toBeGreaterThan(4.9)
    expect(Math.min(...pts.map((p) => p.y))).toBeLessThan(-4.9)
    expect(Math.max(...pts.map((p) => p.x))).toBeGreaterThan(4.9)
  })

  it('keeps hyperbola branches apart and draws vertical lines', () => {
    const hyp = sampleImplicit(compileImplicit('x^2 - y^2 = 1'), DEFAULT_GRAPH_VIEW).flat()
    expect(hyp.length).toBeGreaterThan(50)
    for (const pt of hyp) expect(Math.abs(pt.x)).toBeGreaterThan(0.9) // no crossing the gap
    expect(hyp.some((p) => p.x > 2)).toBe(true)
    expect(hyp.some((p) => p.x < -2)).toBe(true)

    const vert = sampleImplicit(compileImplicit('x = 3'), DEFAULT_GRAPH_VIEW).flat()
    expect(vert.length).toBeGreaterThan(50)
    for (const pt of vert) expect(pt.x).toBeCloseTo(3)
    expect(Math.max(...vert.map((p) => p.y))).toBeGreaterThan(9)
    expect(Math.min(...vert.map((p) => p.y))).toBeLessThan(-9)
  })

  it('returns nothing for an empty zero set and respects domain edges', () => {
    expect(sampleImplicit(compileImplicit('x^2 + y^2 = -1'), DEFAULT_GRAPH_VIEW)).toEqual([])
    const half = sampleImplicit(compileImplicit('sqrt(x) = y'), DEFAULT_GRAPH_VIEW).flat()
    expect(half.length).toBeGreaterThan(10)
    for (const pt of half) expect(pt.x).toBeGreaterThanOrEqual(-0.12)
    // Lemniscate through the saddle at the origin stays bounded by |x| <= 1.
    const lem = sampleImplicit(compileImplicit('(x^2+y^2)^2 = x^2 - y^2'), DEFAULT_GRAPH_VIEW)
    expect(lem.length).toBeGreaterThan(20)
    for (const pt of lem.flat()) expect(Math.abs(pt.x)).toBeLessThan(1.1)
  })
})

describe('polar curves r = f(theta)', () => {
  it('compiles with theta, θ and the t alias; rejects x/y and stray =', () => {
    expect(compilePolar('r = 1 + cos(theta)')(0)).toBe(2)
    expect(compilePolar('1 + cos(θ)')(Math.PI)).toBeCloseTo(0)
    expect(compilePolar('r=2sin(3t)')(Math.PI / 6)).toBeCloseTo(2)
    expect(compilePolar('r = theta')(2)).toBe(2)
    expect(() => compilePolar('r = x')).toThrow(GraphError)
    expect(() => compilePolar('r = 1 = 2')).toThrow(GraphError)
  })

  it('samples circles, cardioids, roses and spirals on their true radius', () => {
    const circle = samplePolar(compilePolar('r = 5'), DEFAULT_GRAPH_VIEW).flat()
    expect(circle.length).toBeGreaterThan(500)
    for (const pt of circle) expect(Math.hypot(pt.x, pt.y)).toBeCloseTo(5)

    const cardioid = samplePolar(compilePolar('r = 1 + cos(theta)'), DEFAULT_GRAPH_VIEW).flat()
    expect(Math.max(...cardioid.map((p) => p.x))).toBeCloseTo(2) // cusp curve reaches (2,0)
    expect(Math.min(...cardioid.map((p) => Math.hypot(p.x, p.y)))).toBeLessThan(0.01) // through origin

    const rose = samplePolar(compilePolar('r = sin(3theta)'), DEFAULT_GRAPH_VIEW).flat()
    const radii = rose.map((p) => Math.hypot(p.x, p.y))
    expect(Math.max(...radii)).toBeLessThanOrEqual(1.0001)
    expect(Math.max(...radii)).toBeGreaterThan(0.99)

    const spiral = samplePolar(compilePolar('r = theta'), DEFAULT_GRAPH_VIEW).flat()
    expect(Math.max(...spiral.map((p) => Math.hypot(p.x, p.y)))).toBeGreaterThan(12) // two turns, 4π
  })

  it('breaks at polar asymptotes instead of drawing through them', () => {
    const sec = samplePolar(compilePolar('r = 1/cos(theta)'), DEFAULT_GRAPH_VIEW)
    expect(sec.length).toBeGreaterThanOrEqual(2)
    for (const pt of sec.flat()) expect(pt.x).toBeCloseTo(1) // the vertical line x = 1
    const tanSegs = samplePolar(compilePolar('r = tan(theta)'), DEFAULT_GRAPH_VIEW)
    expect(tanSegs.length).toBeGreaterThanOrEqual(4)
  })
})

describe('curve classification for graph rows', () => {
  it('classifies cartesian, implicit and polar rows', () => {
    const kind = (src: string) => compileCurve(src).kind
    expect(kind('x^2')).toBe('cartesian')
    expect(kind('y = sin(x)')).toBe('cartesian')
    expect(kind('f(x) = 2x')).toBe('cartesian')
    expect(kind('x^2 + y^2 = 25')).toBe('implicit')
    expect(kind('y^2 = x')).toBe('implicit')
    expect(kind('x = 3')).toBe('implicit')
    expect(kind('y = x + y')).toBe('implicit')
    expect(kind('x^2 + y^2 - 25')).toBe('implicit')
    expect(kind('r = 1 + cos(theta)')).toBe('polar')
    expect(kind('sin(3θ)')).toBe('polar')
    expect(() => compileCurve('foo(x)')).toThrow(GraphError)
    expect(() => compileCurve('x +')).toThrow(GraphError)
    expect(() => compileCurve('')).toThrow(GraphError)
  })

  it('formats equations for the page and samples any kind via sampleCurve', () => {
    expect(formatCurveEquation('x^2', 'cartesian')).toBe('y = x^2')
    expect(formatCurveEquation('r=1+cos(theta)', 'polar')).toBe('r = 1+cos(theta)')
    expect(formatCurveEquation('x^2+y^2=25', 'implicit')).toBe('x^2+y^2=25')
    expect(formatCurveEquation('x^2+y^2-25', 'implicit')).toBe('x^2+y^2-25 = 0')
    expect(sampleCurve(compileCurve('x^2'), DEFAULT_GRAPH_VIEW).length).toBe(1)
    expect(sampleCurve(compileCurve('x^2+y^2=25'), DEFAULT_GRAPH_VIEW).length).toBeGreaterThan(100)
    expect(sampleCurve(compileCurve('r=2'), DEFAULT_GRAPH_VIEW).flat().length).toBeGreaterThan(500)
  })
})

describe('parametric curves x = f(t), y = g(t)', () => {
  it('compiles both coordinates in t, with , or ; and either order', () => {
    const circle = compileParametric('x = cos(t), y = sin(t)')
    expect(circle(0)).toEqual({ x: 1, y: 0 })
    expect(circle(Math.PI / 2).x).toBeCloseTo(0)
    expect(circle(Math.PI / 2).y).toBeCloseTo(1)
    expect(compileParametric('x=3t; y=t^2')(2)).toEqual({ x: 6, y: 4 }) // implicit multiplication
    expect(compileParametric('y = sin(t), x = cos(t)')(0)).toEqual({ x: 1, y: 0 }) // swapped order
    expect(compileParametric('cos(t), sin(t)')(Math.PI)).toEqual({ x: -1, y: Math.sin(Math.PI) }) // bare pair
    expect(compileParametric('x = min(t, 1), y = max(t, -1)')(5)).toEqual({ x: 1, y: 5 }) // inner commas stay
    // Domain errors are NaN, not exceptions.
    expect(compileParametric('x = sqrt(t), y = t')(-1).x).toBeNaN()
  })

  it('rejects foreign variables and malformed pairs', () => {
    expect(() => compileParametric('x = cos(x), y = sin(t)')).toThrow(GraphError)
    expect(() => compileParametric('x = cos(theta), y = sin(theta)')).toThrow(GraphError)
    expect(() => compileParametric('x = t, y = y')).toThrow(GraphError)
    expect(() => compileParametric('x = cos(t)')).toThrow(GraphError) // one part only
    expect(() => compileParametric('x = t, y = t, x = 1')).toThrow(GraphError) // three parts
    expect(() => compileParametric('x = t, x = 2t')).toThrow(GraphError) // duplicate axis
    expect(() => compileParametric('x = , y = t')).toThrow(GraphError) // empty side
    expect(() => compileParametric('x = t = 1, y = t')).toThrow(GraphError) // stray =
    expect(() => compileParametric('r = t, y = t')).toThrow(GraphError) // r is not an axis
  })

  it('traces a parametric circle on its radius, both hemispheres, one segment', () => {
    const segments = sampleParametric(compileParametric('x = 5cos(t), y = 5sin(t)'), DEFAULT_GRAPH_VIEW)
    expect(segments).toHaveLength(1)
    const pts = segments[0]
    expect(pts.length).toBeGreaterThan(1000)
    for (const pt of pts) expect(Math.hypot(pt.x, pt.y)).toBeCloseTo(5)
    expect(Math.max(...pts.map((p) => p.y))).toBeGreaterThan(4.99)
    expect(Math.min(...pts.map((p) => p.y))).toBeLessThan(-4.99)
  })

  it('keeps Lissajous bounded and draws two cycloid arches over [-2π, 2π]', () => {
    const lis = sampleParametric(compileParametric('x = sin(3t), y = sin(2t)'), DEFAULT_GRAPH_VIEW).flat()
    expect(lis.length).toBeGreaterThan(1000)
    for (const pt of lis) {
      expect(Math.abs(pt.x)).toBeLessThanOrEqual(1.0001)
      expect(Math.abs(pt.y)).toBeLessThanOrEqual(1.0001)
    }
    expect(Math.max(...lis.map((p) => p.x))).toBeGreaterThan(0.99)
    expect(Math.min(...lis.map((p) => p.y))).toBeLessThan(-0.99)

    const cyc = sampleParametric(compileParametric('x = t - sin(t), y = 1 - cos(t)'), DEFAULT_GRAPH_VIEW).flat()
    for (const pt of cyc) {
      expect(pt.y).toBeGreaterThanOrEqual(-0.0001)
      expect(pt.y).toBeLessThanOrEqual(2.0001)
    }
    expect(Math.max(...cyc.map((p) => p.x))).toBeCloseTo(2 * Math.PI, 1) // right arch ends at 2π
    expect(Math.min(...cyc.map((p) => p.x))).toBeCloseTo(-2 * Math.PI, 1) // left arch too
    expect(Math.max(...cyc.map((p) => p.y))).toBeGreaterThan(1.99) // arch tops
    expect(Math.min(...cyc.map((p) => p.y))).toBeLessThan(0.01) // cusps on the ground
  })

  it('breaks at infinities and domain edges instead of drawing through', () => {
    const inv = sampleParametric(compileParametric('x = 1/t, y = t'), DEFAULT_GRAPH_VIEW)
    expect(inv.length).toBeGreaterThanOrEqual(2)
    for (const seg of inv) {
      const signs = new Set(seg.map((p) => Math.sign(p.x)))
      expect(signs.size).toBe(1) // no segment straddles the t = 0 blow-up
    }
    const tanSegs = sampleParametric(compileParametric('x = tan(t), y = t'), DEFAULT_GRAPH_VIEW)
    expect(tanSegs.length).toBeGreaterThanOrEqual(3) // asymptotes at ±π/2, ±3π/2 in range

    const root = sampleParametric(compileParametric('x = sqrt(t), y = t'), DEFAULT_GRAPH_VIEW).flat()
    expect(root.length).toBeGreaterThan(100)
    for (const pt of root) expect(pt.x).toBeGreaterThanOrEqual(0) // nothing from t < 0
  })

  it('classifies parametric rows without disturbing the other kinds', () => {
    const kind = (src: string) => compileCurve(src).kind
    expect(kind('x = cos(t), y = sin(t)')).toBe('parametric')
    expect(kind('x=t-sin(t); y=1-cos(t)')).toBe('parametric')
    expect(kind('sin(3t), sin(2t)')).toBe('parametric')
    expect(kind('x = min(t, 1), y = t')).toBe('parametric')
    // Commas inside function calls are not parametric separators.
    expect(kind('min(x, 2)')).toBe('cartesian')
    expect(kind('x^2')).toBe('cartesian')
    expect(kind('x^2 + y^2 = 25')).toBe('implicit')
    expect(kind('r = 1 + cos(theta)')).toBe('polar')
    expect(() => compileCurve('x = cos(theta), y = sin(theta)')).toThrow(GraphError)
    expect(formatCurveEquation('cos(t), sin(t)', 'parametric')).toBe('x = cos(t), y = sin(t)')
    expect(formatCurveEquation('y=sin(t); x=cos(t)', 'parametric')).toBe('x = cos(t), y = sin(t)')
    expect(sampleCurve(compileCurve('x=cos(t), y=sin(t)'), DEFAULT_GRAPH_VIEW).flat().length).toBeGreaterThan(1000)
  })
})
