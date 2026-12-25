/**
 * Balance scale model (row 18 of the parity matrix, teaching tools).
 *
 * Pure and DOM-free: two pans holding weights, their totals, which side is
 * heavier, how far the beam tilts (a bounded, saturating response to the
 * difference so a huge imbalance never flips the beam past its stops), and
 * the geometry the widget draws. Weight input accepts Arabic-Indic digits
 * (٠١٢٣…) and the Arabic decimal separator (٫), like the statistics widget.
 */

import { formatNumber } from './statistics'

export type PanSide = 'left' | 'right'
export type HeavierSide = PanSide | 'balanced'

export const MAX_WEIGHTS_PER_PAN = 12
export const MAX_WEIGHT = 999
/** Beam stops: the tilt never exceeds this many degrees. */
export const MAX_TILT_DEGREES = 14
/** Difference at which the tilt reaches ~63% of its maximum. */
export const TILT_SOFTNESS = 8
export const PRESET_WEIGHTS = [1, 2, 5, 10] as const

export interface BalanceState {
  left: number[]
  right: number[]
}

export const EMPTY_BALANCE: BalanceState = { left: [], right: [] }

/**
 * A usable weight, or null. Zero, negative and non-finite values are
 * rejected outright (a pan cannot hold a negative weight); valid values are
 * clamped to MAX_WEIGHT and rounded to two decimals.
 */
export function normalizeWeight(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null
  const clamped = Math.min(MAX_WEIGHT, value)
  const rounded = Math.round(clamped * 100) / 100
  return rounded > 0 ? rounded : null
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'
const EASTERN_DIGITS = '۰۱۲۳۴۵۶۷۸۹'

/**
 * Parse a typed weight: digits (Latin, Arabic-Indic or Eastern), one decimal
 * point (`.` or `٫`). Rejects signs, exponents and junk like "3.4.5".
 */
export function parseWeightInput(text: string): number | null {
  const latin = text
    .trim()
    .replace(/[٠-٩۰-۹]/g, (ch) => {
      const a = ARABIC_DIGITS.indexOf(ch)
      return String(a >= 0 ? a : EASTERN_DIGITS.indexOf(ch))
    })
    .replace(/٫/g, '.')
  if (!/^(\d+(\.\d+)?|\.\d+)$/.test(latin)) return null
  return normalizeWeight(Number(latin))
}

/** Add a weight to one pan; invalid weights and a full pan are no-ops. */
export function addWeight(state: BalanceState, side: PanSide, weight: number): BalanceState {
  const normalized = normalizeWeight(weight)
  if (normalized === null || state[side].length >= MAX_WEIGHTS_PER_PAN) return state
  return { ...state, [side]: [...state[side], normalized] }
}

export function removeWeightAt(state: BalanceState, side: PanSide, index: number): BalanceState {
  return { ...state, [side]: state[side].filter((_, i) => i !== index) }
}

export function clearPan(state: BalanceState, side: PanSide): BalanceState {
  return { ...state, [side]: [] }
}

export function swapPans(state: BalanceState): BalanceState {
  return { left: state.right, right: state.left }
}

export function panTotal(weights: readonly number[]): number {
  // Round to cents so 0.1 + 0.2 reads as exactly 0.3 and can balance.
  return Math.round(weights.reduce((total, w) => total + w, 0) * 100) / 100
}

export interface BalanceReading {
  leftTotal: number
  rightTotal: number
  /** rightTotal - leftTotal; positive means the right pan is heavier. */
  difference: number
  heavier: HeavierSide
  /** Amount to add to the lighter pan to balance; 0 when balanced. */
  neededToBalance: number
  /** Beam tilt in degrees; positive rotates clockwise (right side down). */
  tiltDegrees: number
}

export function readBalance(state: BalanceState): BalanceReading {
  const leftTotal = panTotal(state.left)
  const rightTotal = panTotal(state.right)
  const difference = Math.round((rightTotal - leftTotal) * 100) / 100
  const heavier: HeavierSide = difference === 0 ? 'balanced' : difference > 0 ? 'right' : 'left'
  return {
    leftTotal,
    rightTotal,
    difference,
    heavier,
    neededToBalance: Math.abs(difference),
    tiltDegrees: tiltForDifference(difference)
  }
}

/**
 * Saturating tilt: grows quickly for the first few units of difference, then
 * eases toward the beam stops at ±MAX_TILT_DEGREES without ever reaching
 * past them, however lopsided the pans get.
 */
export function tiltForDifference(difference: number): number {
  if (!Number.isFinite(difference) || difference === 0) return 0
  const magnitude = MAX_TILT_DEGREES * (1 - Math.exp(-Math.abs(difference) / TILT_SOFTNESS))
  return Math.sign(difference) * magnitude
}

export interface Point {
  x: number
  y: number
}

export interface ScaleGeometry {
  pivot: Point
  leftAttach: Point
  rightAttach: Point
  /** Pan centres, hanging vertically below the beam ends. */
  leftPan: Point
  rightPan: Point
}

/**
 * Beam-end and pan positions for a tilt. Pans hang straight down from the
 * beam ends (gravity), so only their anchor points follow the beam.
 */
export function scaleGeometry(
  tiltDegrees: number,
  pivot: Point,
  halfBeam: number,
  hangerLength: number
): ScaleGeometry {
  const rad = (tiltDegrees * Math.PI) / 180
  const dx = halfBeam * Math.cos(rad)
  const dy = halfBeam * Math.sin(rad)
  const leftAttach = { x: pivot.x - dx, y: pivot.y - dy }
  const rightAttach = { x: pivot.x + dx, y: pivot.y + dy }
  return {
    pivot,
    leftAttach,
    rightAttach,
    leftPan: { x: leftAttach.x, y: leftAttach.y + hangerLength },
    rightPan: { x: rightAttach.x, y: rightAttach.y + hangerLength }
  }
}

export interface BalanceLabels {
  balanced: string
  leftHeavier: string
  rightHeavier: string
  by: string
}

/**
 * One-line result for the page, e.g. "5 + 3 = 8 < 10 — right heavier by 2"
 * with the caller's localised labels. An empty pan shows as 0.
 */
export function resultSummary(state: BalanceState, labels: BalanceLabels): string {
  const reading = readBalance(state)
  const side = (weights: readonly number[], total: number) =>
    weights.length > 1
      ? `${weights.map(formatNumber).join(' + ')} = ${formatNumber(total)}`
      : formatNumber(total)
  const sign = reading.heavier === 'balanced' ? '=' : reading.heavier === 'right' ? '<' : '>'
  const verdict =
    reading.heavier === 'balanced'
      ? labels.balanced
      : `${reading.heavier === 'left' ? labels.leftHeavier : labels.rightHeavier} ${labels.by} ${formatNumber(reading.neededToBalance)}`
  return `${side(state.left, reading.leftTotal)} ${sign} ${side(state.right, reading.rightTotal)} — ${verdict}`
}
