/**
 * Function graphing core: a safe expression compiler plus sampling / view
 * helpers for four curve kinds — cartesian `y = f(x)`, implicit
 * `F(x, y) = 0` (marching squares), polar `r = f(theta)` and parametric
 * `x = f(t), y = g(t)`. No
 * `eval`/`Function` — expressions are tokenised
 * and parsed by recursive descent into a tree of closures, like the
 * calculator (`core/calculator.ts`), but with a variable `x`.
 *
 * Differences from the calculator, on purpose:
 * - Angles are always radians (the maths convention for graphs).
 * - Domain errors at evaluation time (sqrt of a negative, log of zero,
 *   division by zero, …) yield NaN/Infinity instead of throwing, so the
 *   sampler can break the curve there. Only *syntax* errors throw.
 * - Implicit multiplication works with the variable too: `2x`, `x(x+1)`,
 *   `(x+1)(x-1)`, `3sin(x)`. It binds like `*`, so `1/2x` is `(1/2)·x`,
 *   matching the calculator.
 */

export type GraphErrorCode = 'empty' | 'unknownName' | 'unexpected' | 'missingParen' | 'incomplete' | 'needsParens'

export class GraphError extends Error {
  constructor(
    public code: GraphErrorCode,
    message: string
  ) {
    super(message)
  }
}

export type CompiledFunction = (x: number) => number
/** Implicit curve field: the curve is where this returns 0. */
export type CompiledImplicit = (x: number, y: number) => number
/** Polar curve: radius as a function of angle (radians). */
export type CompiledPolar = (theta: number) => number
/** Parametric curve: the point at parameter t. */
export type CompiledParametric = (t: number) => GraphPoint

export type CurveKind = 'cartesian' | 'implicit' | 'polar' | 'parametric'
export type CompiledCurve =
  | { kind: 'cartesian'; fn: CompiledFunction }
  | { kind: 'implicit'; fn: CompiledImplicit }
  | { kind: 'polar'; fn: CompiledPolar }
  | { kind: 'parametric'; fn: CompiledParametric }

const FUNCTIONS = [
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh',
  'sqrt', 'cbrt', 'root', 'log', 'log2', 'ln', 'abs', 'exp',
  'floor', 'ceil', 'round', 'sign', 'min', 'max'
] as const

type FnName = (typeof FUNCTIONS)[number]

type Token =
  | { t: 'num'; v: number }
  | { t: 'var'; v: 'x' | 'y' | 'theta' | 't' }
  | { t: 'op'; v: string }
  | { t: 'fn'; v: FnName }
  | { t: 'lp' }
  | { t: 'rp' }
  | { t: 'comma' }

function tokenize(src: string, vars: ReadonlySet<string> = new Set(['x'])): Token[] {
  const s = src
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/√/g, 'sqrt')
    .replace(/π/g, 'pi')
    .replace(/τ/g, 'tau')
    .replace(/[θϑ]/g, 'theta')
  const out: Token[] = []
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (/\s/.test(c)) {
      i++
      continue
    }
    if (/[0-9.]/.test(c)) {
      let j = i
      while (j < s.length && /[0-9.]/.test(s[j])) j++
      // Scientific notation only when e is really an exponent (2e3, 2e-3),
      // so `2e` stays 2·e and `2ex` stays 2·e·x.
      const sci =
        j < s.length &&
        /[eE]/.test(s[j]) &&
        (/[0-9]/.test(s[j + 1] ?? '') || (/[-+]/.test(s[j + 1] ?? '') && /[0-9]/.test(s[j + 2] ?? '')))
      if (sci) {
        j++
        if (/[-+]/.test(s[j])) j++
        while (j < s.length && /[0-9]/.test(s[j])) j++
      }
      const v = Number(s.slice(i, j))
      if (!Number.isFinite(v)) throw new GraphError('unexpected', `Invalid number “${s.slice(i, j)}”`)
      out.push({ t: 'num', v })
      i = j
      continue
    }
    if (/[a-z]/i.test(c)) {
      // Segment a run of letters greedily: longest function name first,
      // then pi/tau, then single-letter x/e. So `2pix` is 2·π·x and
      // `exp(x)` is not e·x·p(x). Anything else is an unknown name.
      let j = i
      while (j < s.length && /[a-z]/i.test(s[j])) j++
      let word = s.slice(i, j).toLowerCase()
      while (word.length > 0) {
        // theta before functions: no function name starts a theta, and
        // `thetasin(theta)` must segment as theta·sin(theta).
        if (word.startsWith('theta')) {
          if (!vars.has('theta')) throw new GraphError('unknownName', 'Unknown name “theta”')
          out.push({ t: 'var', v: 'theta' })
          word = word.slice(5)
          continue
        }
        const fn = FUNCTIONS.filter((f) => word.startsWith(f)).sort((a, b) => b.length - a.length)[0]
        if (fn) {
          out.push({ t: 'fn', v: fn })
          word = word.slice(fn.length)
        } else if (word.startsWith('pi')) {
          out.push({ t: 'num', v: Math.PI })
          word = word.slice(2)
        } else if (word.startsWith('tau')) {
          out.push({ t: 'num', v: Math.PI * 2 })
          word = word.slice(3)
        } else if (word[0] === 'x' || word[0] === 'y') {
          if (!vars.has(word[0])) throw new GraphError('unknownName', `Unknown name “${word[0]}”`)
          out.push({ t: 'var', v: word[0] })
          word = word.slice(1)
        } else if (word[0] === 't' && vars.has('t')) {
          out.push({ t: 'var', v: 't' }) // parametric parameter
          word = word.slice(1)
        } else if (word[0] === 't' && vars.has('theta')) {
          out.push({ t: 'var', v: 'theta' }) // t is the common theta alias
          word = word.slice(1)
        } else if (word[0] === 'e') {
          out.push({ t: 'num', v: Math.E })
          word = word.slice(1)
        } else {
          throw new GraphError('unknownName', `Unknown name “${word}”`)
        }
      }
      i = j
      continue
    }
    if ('+-*/^%!'.includes(c)) out.push({ t: 'op', v: c })
    else if (c === '(') out.push({ t: 'lp' })
    else if (c === ')') out.push({ t: 'rp' })
    else if (c === ',') out.push({ t: 'comma' })
    else throw new GraphError('unexpected', `Unexpected “${c}”`)
    i++
  }
  // Implicit multiplication: 2x, 2(x+1), (x+1)(x-1), x sin(x), 3pi
  const res: Token[] = []
  for (const cur of out) {
    const prev = res[res.length - 1]
    const prevEnds = prev && (prev.t === 'num' || prev.t === 'var' || prev.t === 'rp' || (prev.t === 'op' && prev.v === '!'))
    const curStarts = cur.t === 'num' || cur.t === 'var' || cur.t === 'lp' || cur.t === 'fn'
    if (prevEnds && curStarts) res.push({ t: 'op', v: '*' })
    res.push(cur)
  }
  return res
}

interface Env { x: number; y: number; theta: number; t: number }
type Node = (env: Env) => number

class Parser {
  private i = 0
  constructor(private tokens: Token[]) {}

  parse(): Node {
    if (!this.tokens.length) throw new GraphError('empty', 'Empty expression')
    const node = this.expr()
    if (this.i < this.tokens.length) throw new GraphError('unexpected', 'Unexpected input after the expression')
    return node
  }

  private peek(): Token | undefined {
    return this.tokens[this.i]
  }

  private expr(): Node {
    let node = this.term()
    for (;;) {
      const t = this.peek()
      if (t?.t === 'op' && (t.v === '+' || t.v === '-')) {
        this.i++
        const left = node
        const right = this.term()
        node = t.v === '+' ? (e) => left(e) + right(e) : (e) => left(e) - right(e)
      } else return node
    }
  }

  private term(): Node {
    let node = this.unary()
    for (;;) {
      const t = this.peek()
      if (t?.t === 'op' && (t.v === '*' || t.v === '/' || t.v === '%')) {
        this.i++
        const left = node
        const right = this.unary()
        node =
          t.v === '*'
            ? (e) => left(e) * right(e)
            : t.v === '/'
              ? (e) => left(e) / right(e)
              : (e) => left(e) % right(e)
      } else return node
    }
  }

  private unary(): Node {
    const t = this.peek()
    if (t?.t === 'op' && (t.v === '-' || t.v === '+')) {
      this.i++
      const node = this.unary()
      return t.v === '-' ? (e) => -node(e) : node
    }
    return this.power()
  }

  private power(): Node {
    const base = this.postfix()
    const t = this.peek()
    if (t?.t === 'op' && t.v === '^') {
      this.i++
      const exp = this.unary() // right-associative; also allows x^-2
      return (e) => Math.pow(base(e), exp(e))
    }
    return base
  }

  private postfix(): Node {
    let node = this.primary()
    while (this.peek()?.t === 'op' && (this.peek() as { v: string }).v === '!') {
      this.i++
      const inner = node
      node = (e) => factorial(inner(e))
    }
    return node
  }

  private primary(): Node {
    const t = this.tokens[this.i++]
    if (!t) throw new GraphError('incomplete', 'Incomplete expression')
    if (t.t === 'num') {
      const v = t.v
      return () => v
    }
    if (t.t === 'var') { const v = t.v; return (e) => e[v] }
    if (t.t === 'lp') {
      const node = this.expr()
      if (this.tokens[this.i++]?.t !== 'rp') throw new GraphError('missingParen', 'Missing “)”')
      return node
    }
    if (t.t === 'fn') {
      if (this.tokens[this.i++]?.t !== 'lp') throw new GraphError('needsParens', `${t.v} needs parentheses, e.g. ${t.v}(x)`)
      const args = [this.expr()]
      while (this.peek()?.t === 'comma') {
        this.i++
        args.push(this.expr())
      }
      if (this.tokens[this.i++]?.t !== 'rp') throw new GraphError('missingParen', 'Missing “)”')
      return applyFunction(t.v, args)
    }
    throw new GraphError('unexpected', 'Unexpected operator')
  }
}

function factorial(v: number): number {
  if (!Number.isInteger(v) || v < 0 || v > 170) return NaN
  let f = 1
  for (let k = 2; k <= v; k++) f *= k
  return f
}

function applyFunction(fn: FnName, args: Node[]): Node {
  const a = args[0]
  const b = args[1]
  switch (fn) {
    case 'sin': return (e) => Math.sin(a(e))
    case 'cos': return (e) => Math.cos(a(e))
    case 'tan': return (e) => Math.tan(a(e))
    case 'asin': return (e) => Math.asin(a(e))
    case 'acos': return (e) => Math.acos(a(e))
    case 'atan': return (e) => Math.atan(a(e))
    case 'sinh': return (e) => Math.sinh(a(e))
    case 'cosh': return (e) => Math.cosh(a(e))
    case 'tanh': return (e) => Math.tanh(a(e))
    case 'sqrt': return (e) => Math.sqrt(a(e))
    case 'cbrt': return (e) => Math.cbrt(a(e))
    case 'root': return b ? (e) => nthRoot(a(e), b(e)) : (e) => Math.sqrt(a(e))
    case 'log': return b ? (e) => Math.log(a(e)) / Math.log(b(e)) : (e) => Math.log10(a(e))
    case 'log2': return (e) => Math.log2(a(e))
    case 'ln': return (e) => Math.log(a(e))
    case 'abs': return (e) => Math.abs(a(e))
    case 'exp': return (e) => Math.exp(a(e))
    case 'floor': return (e) => Math.floor(a(e))
    case 'ceil': return (e) => Math.ceil(a(e))
    case 'round': return (e) => Math.round(a(e))
    case 'sign': return (e) => Math.sign(a(e))
    case 'min': return (e) => Math.min(...args.map((n) => n(e)))
    case 'max': return (e) => Math.max(...args.map((n) => n(e)))
  }
}

function nthRoot(v: number, n: number): number {
  if (v < 0 && Number.isInteger(n) && Math.abs(n % 2) === 1) return -Math.pow(-v, 1 / n)
  return Math.pow(v, 1 / n)
}

/**
 * Compiles `y = f(x)` source (the `y =` / `f(x) =` prefix is optional)
 * into an evaluator. Throws GraphError on syntax problems only.
 */
export function compileFunction(source: string): CompiledFunction {
  const stripped = source.trim().replace(/^(?:y|f\s*\(\s*x\s*\))\s*=/i, '')
  if (!stripped.trim()) throw new GraphError('empty', 'Empty expression')
  const node = new Parser(tokenize(stripped)).parse()
  return (x) => node({ x, y: NaN, theta: NaN, t: NaN })
}

function compileSide(src: string, vars: ReadonlySet<string>): Node {
  if (!src.trim()) throw new GraphError('empty', 'Empty expression')
  return new Parser(tokenize(src, vars)).parse()
}

/**
 * Compiles an implicit equation `F(x, y) = G(x, y)` (a bare expression
 * means `= 0`, e.g. `x^2 + y^2 - 25`) into the field `F - G`; the curve
 * is its zero set. Circles, ellipses, hyperbolas, vertical lines, …
 */
export function compileImplicit(source: string): CompiledImplicit {
  const parts = source.split('=')
  if (parts.length > 2) throw new GraphError('unexpected', 'Only one “=” in an equation')
  const vars = new Set(['x', 'y'])
  const lhs = compileSide(parts[0], vars)
  const rhs = parts.length === 2 ? compileSide(parts[1], vars) : null
  return (x, y) => lhs({ x, y, theta: NaN, t: NaN }) - (rhs ? rhs({ x, y, theta: NaN, t: NaN }) : 0)
}

/**
 * Compiles a polar curve `r = f(theta)` (the `r =` prefix is optional;
 * `θ` and the alias `t` are accepted for theta).
 */
export function compilePolar(source: string): CompiledPolar {
  const stripped = source.trim().replace(/^r\s*=/i, '')
  if (stripped.includes('=')) throw new GraphError('unexpected', 'Polar curves look like r = f(theta)')
  const node = compileSide(stripped, new Set(['theta']))
  return (theta) => node({ x: NaN, y: NaN, theta, t: NaN })
}

/** Splits on top-level `,`/`;` only, so `min(t, 1)` stays one part. */
function splitTopLevel(src: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (c === '(') depth++
    else if (c === ')') depth = Math.max(0, depth - 1)
    else if ((c === ',' || c === ';') && depth === 0) {
      parts.push(src.slice(start, i))
      start = i + 1
    }
  }
  parts.push(src.slice(start))
  return parts
}

/**
 * The two coordinate sources of a parametric row, in x-then-y order.
 * Accepts `x = f(t), y = g(t)` (either order, `;` also separates) and a
 * bare pair `f(t), g(t)`; a lone prefix leaves the other part bare.
 */
function parametricParts(source: string): { xSrc: string; ySrc: string } {
  const parts = splitTopLevel(source.trim())
  if (parts.length !== 2)
    throw new GraphError('unexpected', 'Parametric curves look like x = f(t), y = g(t)')
  const assigned: Partial<Record<'x' | 'y', string>> = {}
  const bare: string[] = []
  for (const part of parts) {
    const m = part.match(/^\s*([xy])\s*=(.*)$/is)
    if (m) {
      const axis = m[1].toLowerCase() as 'x' | 'y'
      if (assigned[axis] !== undefined)
        throw new GraphError('unexpected', `Two “${axis} =” parts in a parametric curve`)
      assigned[axis] = m[2]
    } else bare.push(part)
  }
  for (const part of bare) {
    if (assigned.x === undefined) assigned.x = part
    else assigned.y = part
  }
  return { xSrc: assigned.x ?? '', ySrc: assigned.y ?? '' }
}

/**
 * Compiles a parametric curve `x = f(t), y = g(t)` (`;` separates too,
 * prefixes optional). Only `t` may appear — `x`, `y` and `theta` in a
 * coordinate expression are unknown names, like any foreign variable.
 */
export function compileParametric(source: string): CompiledParametric {
  const { xSrc, ySrc } = parametricParts(source)
  const vars = new Set(['t'])
  const xNode = compileSide(xSrc, vars)
  const yNode = compileSide(ySrc, vars)
  return (t) => {
    const env = { x: NaN, y: NaN, theta: NaN, t }
    return { x: xNode(env), y: yNode(env) }
  }
}

/**
 * Classifies and compiles any graph row: a top-level `,`/`;` pair is
 * parametric; `r = …` or anything mentioning theta/θ is polar; an
 * equation whose left side is not `y`/`f(x)` (or whose right side
 * mentions y) is implicit, as is a bare expression that needs y
 * (`x^2 + y^2 - 25`); everything else is `y = f(x)`.
 */
export function compileCurve(source: string): CompiledCurve {
  const src = source.trim()
  if (!src) throw new GraphError('empty', 'Empty expression')
  if (splitTopLevel(src).length > 1) return { kind: 'parametric', fn: compileParametric(src) }
  if (/^r\s*=/i.test(src) || /theta|[θϑ]/i.test(src)) return { kind: 'polar', fn: compilePolar(src) }
  const eq = src.indexOf('=')
  if (eq >= 0) {
    const lhs = src.slice(0, eq).trim()
    const rhs = src.slice(eq + 1)
    const cartesianLhs = /^(?:y|f\s*\(\s*x\s*\))$/i.test(lhs)
    if (cartesianLhs && !/(?<![a-z])y(?![a-z])|\dy|y\d|xy|yx/i.test(rhs.replace(/\s+/g, '')))
      return { kind: 'cartesian', fn: compileFunction(src) }
    return { kind: 'implicit', fn: compileImplicit(src) }
  }
  try {
    return { kind: 'cartesian', fn: compileFunction(src) }
  } catch (err) {
    // A bare expression that only fails because it mentions y is implicit
    // (`x^2 + y^2 - 25` means `= 0`); anything else keeps its own error.
    if (err instanceof GraphError && err.code === 'unknownName') {
      try {
        return { kind: 'implicit', fn: compileImplicit(src) }
      } catch {
        throw err
      }
    }
    throw err
  }
}

/** The equation as written on the page, with its prefix made explicit. */
export function formatCurveEquation(source: string, kind: CurveKind): string {
  const src = source.trim()
  if (kind === 'cartesian') return `y = ${src.replace(/^(?:y|f\s*\(\s*x\s*\))\s*=/i, '')}`
  if (kind === 'polar') return `r = ${src.replace(/^r\s*=/i, '')}`
  if (kind === 'parametric') {
    const { xSrc, ySrc } = parametricParts(src)
    return `x = ${xSrc.trim()}, y = ${ySrc.trim()}`
  }
  return src.includes('=') ? src : `${src} = 0`
}

/* ------------------------------------------------------------------ */
/* View window, sampling, ticks                                        */
/* ------------------------------------------------------------------ */

export interface GraphView {
  xMin: number
  xMax: number
  yMin: number
  yMax: number
}

export const DEFAULT_GRAPH_VIEW: GraphView = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 }

export const GRAPH_COLORS = ['#4f46e5', '#dc2626', '#059669', '#d97706', '#db2777', '#0891b2', '#7c3aed', '#65a30d']

export interface GraphPoint {
  x: number
  y: number
}

/**
 * Samples `fn` across the view and returns drawable polyline segments in
 * data coordinates. The path breaks where the value is non-finite
 * (asymptotes, domain gaps), where it runs absurdly far off-screen, and
 * across jump discontinuities: a step taller than the whole view is only
 * kept when the midpoint value actually lies between its neighbours
 * (steep-but-continuous, e.g. exp(x)), otherwise the segment breaks
 * (e.g. 1/x, tan(x), floor(x) at large scale).
 */
export function sampleFunction(fn: CompiledFunction, view: GraphView, samples = 800): GraphPoint[][] {
  const n = Math.max(2, Math.min(4000, Math.floor(samples)))
  const ySpan = view.yMax - view.yMin
  const yLo = view.yMin - ySpan * 50
  const yHi = view.yMax + ySpan * 50
  const segments: GraphPoint[][] = []
  let current: GraphPoint[] = []
  let prev: GraphPoint | null = null

  const breakPath = () => {
    if (current.length > 1) segments.push(current)
    current = []
    prev = null
  }

  for (let k = 0; k <= n; k++) {
    const x = view.xMin + ((view.xMax - view.xMin) * k) / n
    const y = fn(x)
    if (!Number.isFinite(y) || y < yLo || y > yHi) {
      breakPath()
      continue
    }
    if (prev && Math.abs(y - prev.y) > ySpan) {
      const midY = fn((x + prev.x) / 2)
      const lo = Math.min(prev.y, y) - ySpan * 0.25
      const hi = Math.max(prev.y, y) + ySpan * 0.25
      if (!Number.isFinite(midY) || midY < lo || midY > hi) breakPath()
    }
    current.push({ x, y })
    prev = { x, y }
  }
  breakPath()
  return segments
}

/**
 * Samples a polar curve `r = f(theta)` for theta in [0, thetaMax]
 * (default 4π, so half-angle curves like `r = cos(theta/2)` close and
 * spirals get two turns; closed 2π curves simply retrace themselves).
 * Breaks where r is non-finite or absurdly large, and across jumps the
 * midpoint does not bridge (e.g. `r = tan(theta)`), like sampleFunction.
 */
export function samplePolar(fn: CompiledPolar, view: GraphView, samples = 1440, thetaMax = 4 * Math.PI): GraphPoint[][] {
  const n = Math.max(16, Math.min(8000, Math.floor(samples)))
  const span = Math.max(view.xMax - view.xMin, view.yMax - view.yMin)
  const rLimit = span * 50
  const pointAt = (theta: number): GraphPoint | null => {
    const r = fn(theta)
    if (!Number.isFinite(r) || Math.abs(r) > rLimit) return null
    return { x: r * Math.cos(theta), y: r * Math.sin(theta) }
  }
  const segments: GraphPoint[][] = []
  let current: GraphPoint[] = []
  let prev: GraphPoint | null = null
  let prevTheta = 0
  const breakPath = () => {
    if (current.length > 1) segments.push(current)
    current = []
    prev = null
  }
  for (let k = 0; k <= n; k++) {
    const theta = (thetaMax * k) / n
    const pt = pointAt(theta)
    if (!pt) {
      breakPath()
      continue
    }
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) > span) {
      const mid = pointAt((theta + prevTheta) / 2)
      const loX = Math.min(prev.x, pt.x) - span * 0.25
      const hiX = Math.max(prev.x, pt.x) + span * 0.25
      const loY = Math.min(prev.y, pt.y) - span * 0.25
      const hiY = Math.max(prev.y, pt.y) + span * 0.25
      if (!mid || mid.x < loX || mid.x > hiX || mid.y < loY || mid.y > hiY) breakPath()
    }
    current.push(pt)
    prev = pt
    prevTheta = theta
  }
  breakPath()
  return segments
}

/**
 * Samples a parametric curve for t in [tMin, tMax], defaulting to
 * [-2π, 2π]: symmetric about 0, so `x = t, y = t^2` shows both halves
 * and the cycloid `x = t - sin(t), y = 1 - cos(t)` two full arches,
 * while closed 2π curves (circle, Lissajous) simply retrace themselves.
 * Breaks where a coordinate is non-finite or absurdly large, and across
 * jumps the midpoint does not bridge (e.g. `x = 1/t, y = t`), like
 * samplePolar.
 */
export function sampleParametric(
  fn: CompiledParametric,
  view: GraphView,
  samples = 1440,
  tMin = -2 * Math.PI,
  tMax = 2 * Math.PI
): GraphPoint[][] {
  const n = Math.max(16, Math.min(8000, Math.floor(samples)))
  const span = Math.max(view.xMax - view.xMin, view.yMax - view.yMin)
  const limit = span * 50
  const pointAt = (t: number): GraphPoint | null => {
    const pt = fn(t)
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null
    if (Math.abs(pt.x) > limit || Math.abs(pt.y) > limit) return null
    return pt
  }
  const segments: GraphPoint[][] = []
  let current: GraphPoint[] = []
  let prev: GraphPoint | null = null
  let prevT = tMin
  const breakPath = () => {
    if (current.length > 1) segments.push(current)
    current = []
    prev = null
  }
  for (let k = 0; k <= n; k++) {
    const t = tMin + ((tMax - tMin) * k) / n
    const pt = pointAt(t)
    if (!pt) {
      breakPath()
      continue
    }
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) > span) {
      const mid = pointAt((t + prevT) / 2)
      const loX = Math.min(prev.x, pt.x) - span * 0.25
      const hiX = Math.max(prev.x, pt.x) + span * 0.25
      const loY = Math.min(prev.y, pt.y) - span * 0.25
      const hiY = Math.max(prev.y, pt.y) + span * 0.25
      if (!mid || mid.x < loX || mid.x > hiX || mid.y < loY || mid.y > hiY) breakPath()
    }
    current.push(pt)
    prev = pt
    prevT = t
  }
  breakPath()
  return segments
}

/**
 * Traces an implicit curve `F(x, y) = 0` over the view by marching
 * squares: the field is sampled on a grid, each cell whose corners
 * straddle zero contributes linearly-interpolated contour segment(s),
 * and the two saddle cases are resolved by the cell-centre sign so
 * branches connect the way the field actually bends. Cells touching a
 * non-finite value (domain edge, e.g. `sqrt(x) + y = 1` for x < 0) are
 * skipped. Returns many short 2-point segments in data coordinates.
 */
export function sampleImplicit(fn: CompiledImplicit, view: GraphView, resolution = 176): GraphPoint[][] {
  const nx = Math.max(8, Math.min(400, Math.floor(resolution)))
  const xSpan = view.xMax - view.xMin
  const ySpan = view.yMax - view.yMin
  if (!(xSpan > 0) || !(ySpan > 0)) return []
  const ny = Math.max(8, Math.min(400, Math.round((nx * ySpan) / xSpan)))
  const dx = xSpan / nx
  const dy = ySpan / ny
  // Grid values, row-major from yMin; NaN where the field is non-finite.
  const vals = new Float64Array((nx + 1) * (ny + 1))
  for (let j = 0; j <= ny; j++) {
    const y = view.yMin + j * dy
    for (let i = 0; i <= nx; i++) {
      const v = fn(view.xMin + i * dx, y)
      vals[j * (nx + 1) + i] = Number.isFinite(v) ? v : NaN
    }
  }
  const segments: GraphPoint[][] = []
  // Edge crossing points of one cell, by edge: 0 bottom, 1 right, 2 top, 3 left.
  const edgePoint = (edge: number, x0: number, y0: number, bl: number, br: number, tr: number, tl: number): GraphPoint => {
    const lerp = (a: number, b: number) => {
      const t = a / (a - b)
      return Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0.5
    }
    switch (edge) {
      case 0: return { x: x0 + dx * lerp(bl, br), y: y0 }
      case 1: return { x: x0 + dx, y: y0 + dy * lerp(br, tr) }
      case 2: return { x: x0 + dx * lerp(tl, tr), y: y0 + dy }
      default: return { x: x0, y: y0 + dy * lerp(bl, tl) }
    }
  }
  // Contour edge pairs per corner-sign case (bits BL=1, BR=2, TR=4, TL=8;
  // a set bit means the corner value is >= 0). Saddles 5/10 handled below.
  const TABLE: Record<number, [number, number][]> = {
    1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]], 6: [[0, 2]],
    7: [[3, 2]], 8: [[3, 2]], 9: [[0, 2]], 11: [[1, 2]], 12: [[3, 1]],
    13: [[0, 1]], 14: [[3, 0]]
  }
  for (let j = 0; j < ny; j++) {
    const y0 = view.yMin + j * dy
    for (let i = 0; i < nx; i++) {
      const bl = vals[j * (nx + 1) + i]
      const br = vals[j * (nx + 1) + i + 1]
      const tl = vals[(j + 1) * (nx + 1) + i]
      const tr = vals[(j + 1) * (nx + 1) + i + 1]
      if (Number.isNaN(bl) || Number.isNaN(br) || Number.isNaN(tl) || Number.isNaN(tr)) continue
      const idx = (bl >= 0 ? 1 : 0) | (br >= 0 ? 2 : 0) | (tr >= 0 ? 4 : 0) | (tl >= 0 ? 8 : 0)
      if (idx === 0 || idx === 15) continue
      const x0 = view.xMin + i * dx
      let pairs: [number, number][]
      if (idx === 5 || idx === 10) {
        const centre = fn(x0 + dx / 2, y0 + dy / 2)
        // Centre sign decides which diagonal region is connected.
        const centrePositive = Number.isFinite(centre) && centre >= 0
        pairs =
          (idx === 5) === centrePositive
            ? [[0, 1], [3, 2]] // isolate the two negative corners
            : [[3, 0], [1, 2]] // isolate the two positive corners
      } else {
        pairs = TABLE[idx]
      }
      for (const [a, b] of pairs)
        segments.push([edgePoint(a, x0, y0, bl, br, tr, tl), edgePoint(b, x0, y0, bl, br, tr, tl)])
    }
  }
  return segments
}

/** Samples any compiled curve into drawable segments in data coordinates. */
export function sampleCurve(curve: CompiledCurve, view: GraphView, samples = 800): GraphPoint[][] {
  switch (curve.kind) {
    case 'cartesian':
      return sampleFunction(curve.fn, view, samples)
    case 'polar':
      return samplePolar(curve.fn, view, Math.max(720, samples * 2))
    case 'parametric':
      return sampleParametric(curve.fn, view, Math.max(720, samples * 2))
    case 'implicit':
      return sampleImplicit(curve.fn, view, Math.max(80, Math.min(220, Math.round(samples / 4))))
  }
}

/** "Nice" 1/2/5×10^k tick positions inside [min, max]. */
export function niceTicks(min: number, max: number, target = 10): { step: number; ticks: number[] } {
  const span = max - min
  if (!(span > 0) || !Number.isFinite(span)) return { step: 1, ticks: [] }
  const raw = span / Math.max(1, target)
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const norm = raw / mag
  const step = (norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10) * mag
  const ticks: number[] = []
  const first = Math.ceil(min / step) * step
  for (let v = first; v <= max + step * 1e-9; v += step) {
    // Snap away float dust like 0.30000000000000004.
    ticks.push(Math.round(v / step) * step)
  }
  return { step, ticks }
}

export function formatTick(v: number, step: number): string {
  if (v === 0) return '0'
  const decimals = step >= 1 ? 0 : Math.min(10, Math.ceil(-Math.log10(step)))
  const s = v.toFixed(decimals)
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}

export function dataToPixel(view: GraphView, w: number, h: number, p: GraphPoint): GraphPoint {
  return {
    x: ((p.x - view.xMin) / (view.xMax - view.xMin)) * w,
    y: h - ((p.y - view.yMin) / (view.yMax - view.yMin)) * h
  }
}

export function pixelToData(view: GraphView, w: number, h: number, px: number, py: number): GraphPoint {
  return {
    x: view.xMin + (px / w) * (view.xMax - view.xMin),
    y: view.yMin + ((h - py) / h) * (view.yMax - view.yMin)
  }
}

/** Pans so the graph follows a pointer drag of (dxPx, dyPx) pixels. */
export function panView(view: GraphView, dxPx: number, dyPx: number, w: number, h: number): GraphView {
  const dx = (dxPx / w) * (view.xMax - view.xMin)
  const dy = (dyPx / h) * (view.yMax - view.yMin)
  return { xMin: view.xMin - dx, xMax: view.xMax - dx, yMin: view.yMin + dy, yMax: view.yMax + dy }
}

const MIN_SPAN = 1e-6
const MAX_SPAN = 1e7

/** Zooms by `factor` (>1 zooms in) keeping the anchor pixel fixed. */
export function zoomView(view: GraphView, factor: number, anchorPx: number, anchorPy: number, w: number, h: number): GraphView {
  if (!(factor > 0) || !Number.isFinite(factor)) return view
  const anchor = pixelToData(view, w, h, anchorPx, anchorPy)
  const clampSpan = (span: number) => Math.max(MIN_SPAN, Math.min(MAX_SPAN, span))
  const xSpan = clampSpan((view.xMax - view.xMin) / factor)
  const ySpan = clampSpan((view.yMax - view.yMin) / factor)
  const fx = anchorPx / w
  const fy = (h - anchorPy) / h
  return {
    xMin: anchor.x - fx * xSpan,
    xMax: anchor.x + (1 - fx) * xSpan,
    yMin: anchor.y - fy * ySpan,
    yMax: anchor.y + (1 - fy) * ySpan
  }
}
