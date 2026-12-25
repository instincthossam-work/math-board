/**
 * Interactive-fractions model (row 18 of the parity matrix).
 *
 * A shaded fraction is `num` of `den` equal parts, 0 ≤ num ≤ den with the
 * denominator kept in a classroom range (2–12) so every part stays big
 * enough to tap with a pen. Everything here is pure: the widget owns
 * pointer events and rendering, this module owns the maths — clamping,
 * rescaling when the denominator changes, simplifying, equivalents,
 * comparison, add/subtract (which may leave the shaded range, hence mixed
 * numbers), percent/decimal readings, random practice fractions and the
 * sector geometry for the circle model. Angles are radians clockwise
 * from 12, matching the teaching clock, so part 0 starts at the top.
 */

export const MIN_DENOMINATOR = 2
export const MAX_DENOMINATOR = 12
/** Equivalents are listed up to this denominator, beyond the tappable range. */
export const MAX_EQUIVALENT_DENOMINATOR = 24

export interface Fraction {
  num: number
  den: number
}

const TAU = Math.PI * 2

function clampInt(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return lo
  return Math.min(hi, Math.max(lo, Math.round(value)))
}

/** Bring any pair into the shaded range: den 2–12, num 0–den. */
export function clampFraction(num: number, den: number): Fraction {
  const d = clampInt(den, MIN_DENOMINATOR, MAX_DENOMINATOR)
  return { num: clampInt(num, 0, d), den: d }
}

/**
 * Change the number of equal parts, keeping the shaded proportion as
 * closely as whole parts allow (3/4 → 6/8 exactly, 1/3 → 3/8 rounded).
 */
export function setDenominator(f: Fraction, den: number): Fraction {
  const d = clampInt(den, MIN_DENOMINATOR, MAX_DENOMINATOR)
  return { num: clampInt((f.num / f.den) * d, 0, d), den: d }
}

export function stepNumerator(f: Fraction, delta: number): Fraction {
  return clampFraction(f.num + delta, f.den)
}

export function stepDenominator(f: Fraction, delta: number): Fraction {
  return setDenominator(f, f.den + delta)
}

/**
 * Tapping part `part` (0-based) shades up to and including it; tapping the
 * last shaded part again unshades it, so the circle/bar act as one control.
 */
export function shadeUpTo(f: Fraction, part: number): Fraction {
  const target = clampInt(part + 1, 0, f.den)
  return { num: f.num === target ? target - 1 : target, den: f.den }
}

export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a))
  let y = Math.abs(Math.round(b))
  while (y !== 0) [x, y] = [y, x % y]
  return x
}

/** Lowest terms; 0/d simplifies to 0/1 and a whole d/d to 1/1. */
export function simplify(f: Fraction): Fraction {
  if (f.num === 0) return { num: 0, den: 1 }
  const g = gcd(f.num, f.den)
  return { num: f.num / g, den: f.den / g }
}

export function isSimplified(f: Fraction): boolean {
  const s = simplify(f)
  return s.num === f.num && s.den === f.den
}

export function isEquivalent(a: Fraction, b: Fraction): boolean {
  return a.num * b.den === b.num * a.den
}

/**
 * Equivalent fractions by scaling the simplified form, denominators up to
 * MAX_EQUIVALENT_DENOMINATOR, excluding the fraction itself. A whole or
 * empty fraction has none worth listing.
 */
export function equivalents(f: Fraction): Fraction[] {
  const s = simplify(f)
  if (s.num === 0 || s.num === s.den) return []
  const out: Fraction[] = []
  for (let k = 1; s.den * k <= MAX_EQUIVALENT_DENOMINATOR; k++) {
    const candidate = { num: s.num * k, den: s.den * k }
    if (candidate.num !== f.num || candidate.den !== f.den) out.push(candidate)
  }
  return out
}

/** −1, 0 or 1 by cross-multiplication (exact for classroom denominators). */
export function compare(a: Fraction, b: Fraction): -1 | 0 | 1 {
  const diff = a.num * b.den - b.num * a.den
  return diff === 0 ? 0 : diff < 0 ? -1 : 1
}

/** a + b in lowest terms; may be improper (use toMixed for display). */
export function add(a: Fraction, b: Fraction): Fraction {
  return simplify({ num: a.num * b.den + b.num * a.den, den: a.den * b.den })
}

/** a − b in lowest terms; may be negative when b > a. */
export function subtract(a: Fraction, b: Fraction): Fraction {
  const num = a.num * b.den - b.num * a.den
  if (num === 0) return { num: 0, den: 1 }
  const g = gcd(num, a.den * b.den)
  return { num: num / g, den: (a.den * b.den) / g }
}

export interface MixedNumber {
  whole: number
  num: number
  den: number
}

/** Split an improper fraction: 7/4 → 1 + 3/4; sign rides on `whole`. */
export function toMixed(f: Fraction): MixedNumber {
  const sign = f.num < 0 ? -1 : 1
  const abs = Math.abs(f.num)
  return { whole: sign * Math.floor(abs / f.den), num: abs % f.den, den: f.den }
}

/** "3/4", "1" for a whole, "0" for empty, "1 3/4" when improper. */
export function formatFraction(f: Fraction): string {
  if (f.num === 0) return '0'
  const { whole, num, den } = toMixed(f)
  if (num === 0) return String(whole)
  if (whole === 0) return `${f.num}/${f.den}`
  return `${whole} ${num}/${den}`
}

/** Percent reading, one decimal at most: 3/4 → "75%", 1/3 → "33.3%". */
export function formatPercent(f: Fraction): string {
  const pct = Math.round((f.num / f.den) * 1000) / 10
  return `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`
}

/** Decimal reading, three places at most, trailing zeros trimmed. */
export function formatDecimal(f: Fraction): string {
  const value = Math.round((f.num / f.den) * 1000) / 1000
  return String(value)
}

/** A proper, non-empty fraction for "what fraction is shaded?" practice. */
export function randomFraction(random: () => number): Fraction {
  const den = MIN_DENOMINATOR + Math.floor(random() * (MAX_DENOMINATOR - MIN_DENOMINATOR + 1))
  const num = 1 + Math.floor(random() * (den - 1))
  return { num, den }
}

/**
 * SVG path for part `part` of `den` equal sectors of a circle: a wedge
 * from the centre, starting at 12 o'clock and going clockwise, so the
 * shaded parts always fill from the top like the bar fills from its start.
 */
export function sectorPath(cx: number, cy: number, r: number, part: number, den: number): string {
  const fmt = (value: number) => (Object.is(value, -0) || Math.abs(value) < 0.005 ? '0.00' : value.toFixed(2))
  const point = (angle: number) => `${fmt(cx + Math.sin(angle) * r)} ${fmt(cy - Math.cos(angle) * r)}`
  const start = (part / den) * TAU
  const end = ((part + 1) / den) * TAU
  const largeArc = end - start > Math.PI ? 1 : 0
  return `M ${cx} ${cy} L ${point(start)} A ${r} ${r} 0 ${largeArc} 1 ${point(end)} Z`
}
