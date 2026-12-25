/**
 * Probability-spinner model (row 18 of the parity matrix).
 *
 * A wheel of 2–12 editable segments, each with a label, a colour and a
 * whole-number weight (1–20): a segment's sector and its theoretical
 * probability are both weight ÷ total weight. Angles are radians clockwise
 * from the pointer at the top, matching the clock/fraction convention, so a
 * point at angle θ is (sin θ, −cos θ) from the centre. A spin is planned
 * deterministically from an injected random source — whole turns plus a
 * final offset, eased out with a quintic so the wheel decelerates and stops
 * exactly on the planned rotation — which makes the physics unit-testable
 * with a seeded random. The widget owns animation frames and rendering;
 * this module owns sectors, probabilities, the winner under the pointer and
 * the experimental tally compared against theory.
 */

import { formatFraction, formatPercent, simplify, type Fraction } from './fraction'

export const MIN_SEGMENTS = 2
export const MAX_SEGMENTS = 12
export const MIN_WEIGHT = 1
export const MAX_WEIGHT = 20
export const MAX_LABEL_LENGTH = 24

/** Segment colours, cycled when a segment is added or recoloured. */
export const SEGMENT_COLORS = [
  '#e5484d',
  '#3e8ef7',
  '#30a46c',
  '#f5b301',
  '#8e4ec6',
  '#e93d82',
  '#12a594',
  '#f76b15',
  '#6e7f9e',
  '#a3b18a',
  '#b08968',
  '#5b5bd6'
] as const

const TAU = Math.PI * 2

export interface Segment {
  label: string
  color: string
  weight: number
}

export function clampWeight(weight: number): number {
  if (!Number.isFinite(weight)) return MIN_WEIGHT
  return Math.max(MIN_WEIGHT, Math.min(MAX_WEIGHT, Math.round(weight)))
}

/** Trim and cap a label; an empty label falls back so a sector is never nameless. */
export function normalizeLabel(label: string, fallback: string): string {
  const trimmed = label.trim().slice(0, MAX_LABEL_LENGTH)
  return trimmed || fallback
}

export function makeSegment(label: string, index: number, weight = 1): Segment {
  return { label, color: SEGMENT_COLORS[((index % SEGMENT_COLORS.length) + SEGMENT_COLORS.length) % SEGMENT_COLORS.length], weight: clampWeight(weight) }
}

/** Append a segment (no-op at the 12-segment cap). */
export function addSegment(segments: Segment[], label: string): Segment[] {
  if (segments.length >= MAX_SEGMENTS) return segments
  return [...segments, makeSegment(label, segments.length)]
}

/** Remove a segment (no-op at the 2-segment floor or for a bad index). */
export function removeSegment(segments: Segment[], index: number): Segment[] {
  if (segments.length <= MIN_SEGMENTS || index < 0 || index >= segments.length) return segments
  return segments.filter((_, i) => i !== index)
}

export function setSegmentWeight(segments: Segment[], index: number, weight: number): Segment[] {
  return segments.map((s, i) => (i === index ? { ...s, weight: clampWeight(weight) } : s))
}

export function renameSegment(segments: Segment[], index: number, label: string, fallback: string): Segment[] {
  return segments.map((s, i) => (i === index ? { ...s, label: normalizeLabel(label, fallback) } : s))
}

/** Step a segment's colour to the next palette entry. */
export function cycleSegmentColor(segments: Segment[], index: number): Segment[] {
  return segments.map((s, i) => {
    if (i !== index) return s
    const at = SEGMENT_COLORS.indexOf(s.color as (typeof SEGMENT_COLORS)[number])
    return { ...s, color: SEGMENT_COLORS[(at + 1) % SEGMENT_COLORS.length] }
  })
}

export function totalWeight(segments: Segment[]): number {
  return segments.reduce((sum, s) => sum + clampWeight(s.weight), 0)
}

/** Theoretical probability of one segment as a simplified fraction. */
export function theoreticalFraction(segments: Segment[], index: number): Fraction {
  const total = totalWeight(segments)
  if (total <= 0 || index < 0 || index >= segments.length) return { num: 0, den: 1 }
  return simplify({ num: clampWeight(segments[index].weight), den: total })
}

export interface Sector {
  index: number
  /** Radians clockwise from the pointer, before wheel rotation. */
  start: number
  end: number
  mid: number
}

/** Cumulative sector angles in wheel space; sectors tile the full circle. */
export function sectorAngles(segments: Segment[]): Sector[] {
  const total = totalWeight(segments)
  if (total <= 0) return []
  let cursor = 0
  return segments.map((s, index) => {
    const start = cursor
    cursor += (clampWeight(s.weight) / total) * TAU
    return { index, start, end: cursor, mid: (start + cursor) / 2 }
  })
}

/** SVG path for one sector (same convention as the fraction circle). */
export function spinnerSectorPath(cx: number, cy: number, r: number, sector: Sector): string {
  const fmt = (value: number) => (Object.is(value, -0) || Math.abs(value) < 0.005 ? '0.00' : value.toFixed(2))
  const point = (angle: number) => `${fmt(cx + Math.sin(angle) * r)} ${fmt(cy - Math.cos(angle) * r)}`
  const largeArc = sector.end - sector.start > Math.PI ? 1 : 0
  return `M ${cx} ${cy} L ${point(sector.start)} A ${r} ${r} 0 ${largeArc} 1 ${point(sector.end)} Z`
}

/**
 * Which segment sits under the fixed pointer when the wheel has rotated
 * `rotation` radians clockwise: the pointer reads wheel angle −rotation.
 * A boundary belongs to the sector that starts there.
 */
export function winnerAt(segments: Segment[], rotation: number): number {
  const sectors = sectorAngles(segments)
  if (sectors.length === 0) return -1
  const angle = (((-rotation) % TAU) + TAU) % TAU
  for (const sector of sectors) {
    if (angle >= sector.start && angle < sector.end) return sector.index
  }
  return sectors[sectors.length - 1].index
}

export interface SpinPlan {
  from: number
  to: number
  durationMs: number
}

/**
 * Plan one spin from the current rotation: 5–8 whole turns plus a random
 * final offset, over 3.6–4.8s. Deterministic for a given random source, so
 * tests can seed it and the widget can animate to exactly `to`.
 */
export function planSpin(random: () => number, from: number): SpinPlan {
  const turns = 5 + Math.floor(random() * 4)
  const offset = random() * TAU
  const durationMs = Math.round(3600 + random() * 1200)
  return { from, to: from + turns * TAU + offset, durationMs }
}

/** Quintic ease-out: fast launch, long gentle deceleration into the stop. */
export function easeOutQuint(t: number): number {
  const clamped = Math.max(0, Math.min(1, t))
  return 1 - Math.pow(1 - clamped, 5)
}

/** Wheel rotation at progress `t` (0–1) of a planned spin; monotonic. */
export function rotationAt(plan: SpinPlan, t: number): number {
  return plan.from + (plan.to - plan.from) * easeOutQuint(t)
}

/** Instant batch of `count` spins (for the law of large numbers), tallied. */
export function spinBatch(segments: Segment[], counts: number[], random: () => number, count: number): number[] {
  let next = normalizeCounts(segments, counts)
  let rotation = 0
  for (let i = 0; i < count; i++) {
    const plan = planSpin(random, rotation)
    rotation = plan.to
    next = recordResult(next, winnerAt(segments, rotation))
  }
  return next
}

/** Align a tally with the segment list (pad with zeros / drop extras). */
export function normalizeCounts(segments: Segment[], counts: number[]): number[] {
  return segments.map((_, i) => {
    const value = counts[i]
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  })
}

export function recordResult(counts: number[], index: number): number[] {
  if (index < 0 || index >= counts.length) return counts
  return counts.map((c, i) => (i === index ? c + 1 : c))
}

export function totalTrials(counts: number[]): number {
  return counts.reduce((sum, c) => sum + (Number.isFinite(c) && c > 0 ? Math.floor(c) : 0), 0)
}

export interface ComparisonRow {
  index: number
  theoretical: Fraction
  count: number
  /** Experimental frequency as a simplified fraction (0/1 before any spin). */
  experimental: Fraction
  /** Expected count at the current number of trials, one decimal. */
  expected: number
}

/** Theory vs experiment per segment, for the comparison table. */
export function comparisonRows(segments: Segment[], counts: number[]): ComparisonRow[] {
  const aligned = normalizeCounts(segments, counts)
  const trials = totalTrials(aligned)
  return segments.map((_, index) => {
    const theoretical = theoreticalFraction(segments, index)
    return {
      index,
      theoretical,
      count: aligned[index],
      experimental: trials > 0 ? simplify({ num: aligned[index], den: trials }) : { num: 0, den: 1 },
      expected: trials > 0 ? Math.round((theoretical.num / theoretical.den) * trials * 10) / 10 : 0
    }
  })
}

/**
 * Language-neutral result line for the page, e.g.
 * "Red: P = 1/4 = 25% · 3/10 = 30%". The widget prefixes its localised
 * wording; numbers stay LTR in both locales.
 */
export function resultSummary(segments: Segment[], counts: number[], winnerIndex: number): string {
  if (winnerIndex < 0 || winnerIndex >= segments.length) return ''
  const row = comparisonRows(segments, counts)[winnerIndex]
  const trials = totalTrials(normalizeCounts(segments, counts))
  const theory = `P = ${formatFraction(row.theoretical)} = ${formatPercent(row.theoretical)}`
  if (trials === 0) return `${segments[winnerIndex].label}: ${theory}`
  return `${segments[winnerIndex].label}: ${theory} · ${row.count}/${trials} = ${formatPercent(row.experimental)}`
}
