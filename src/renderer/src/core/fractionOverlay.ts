/**
 * Fraction reading badge inside the lesson recording.
 *
 * The fractions widget is DOM, so until now the reading the class was
 * watching ("6/8 = 3/4 · 75%", or a worked "3/4 + 1/4 = 1") never
 * appeared in the recorded file — the same gap the camera PiP, timer,
 * result, calculator and balance badges closed. This module is the
 * pure half: the widget publishes the current reading on every change
 * and the recorder burns it into the composite frame for a limited
 * window after the last change, then lets it fade out so it is not
 * burned into the rest of the lesson. While the teacher keeps shading
 * parts or stepping the numerator/denominator each change republishes,
 * so the badge tracks the widget live; fifteen seconds after the last
 * change it is gone.
 *
 * The hide-the-answer practice exercise is respected absolutely: while
 * the answer is hidden ("what fraction is shaded?") nothing is
 * published at all — not even a worked add/subtract/compare result,
 * which would name the very fraction being guessed — so the recording
 * can never leak the answer. Hiding withdraws a fresh badge at once
 * (the widget publishes null the moment hiding switches on, which is
 * also what the random-practice button does). Closing the panel does
 * not withdraw a fresh reading (as with the calculator, result and
 * balance badges): the teacher often closes the panel to reveal the
 * board, and the expiry bounds how long it can linger. The teacher can
 * switch the badge off entirely from the recorder.
 *
 * Pill geometry is shared with the result badge (resultBadgeMetrics /
 * resultBadgeRect): same dark pill, same measured-text width, same
 * stacking away from the corner past the camera PiP, timer, result,
 * calculator and balance boxes instead of covering any of them.
 */

import {
  add,
  compare,
  formatDecimal,
  formatFraction,
  formatPercent,
  isSimplified,
  MAX_DENOMINATOR,
  MIN_DENOMINATOR,
  simplify,
  subtract,
  type Fraction
} from './fraction'
import { PIP_CORNERS, type PipCorner } from './pip'
import { modeHasBoard, type RecordMode } from './recorder'

/** The second-fraction operation the widget can show, if any. */
export type FractionOperation = 'add' | 'subtract' | 'compare'

/**
 * One published fraction reading. `publishedAt` is on the
 * performance.now() clock; `label` is the ready-to-draw text — the
 * plain reading ("6/8 = 3/4 · 75%", simplest form only when it differs)
 * or, while an operation is active, the worked line ("3/4 + 1/4 = 1",
 * "3/4 > 1/4"). `shaded` is num/den in 0–1 for the mini pie glyph.
 */
export interface FractionOverlayState {
  fraction: Fraction
  simplest: Fraction
  operation: FractionOperation | null
  label: string
  percent: string
  decimal: string
  shaded: number
  publishedAt: number
}

/** How long a reading stays burned in after the last change. */
export const FRACTION_VISIBLE_MS = 15000

/** The badge fades out over this tail of the visible window. */
export const FRACTION_FADE_MS = 1500

export interface FractionOverlayPrefs {
  /** On by default; only ever draws inside a reading's window. */
  enabled: boolean
  corner: PipCorner
}

/**
 * Top-left by default, sharing the balance badge's corner: the timer
 * defaults top-right, the calculator bottom-left and the result badge
 * (and camera PiP) bottom-right, and every corner already has a
 * default tenant. The two "reading" badges are rarely fresh in the
 * same fifteen seconds (a lesson works one widget at a time), and when
 * they are, the stacking in resultBadgeRect keeps them off each other.
 */
export const DEFAULT_FRACTION_OVERLAY_PREFS: FractionOverlayPrefs = {
  enabled: true,
  corner: 'topLeft'
}

/** Tolerate anything found in storage; unknown values fall back to defaults. */
export function sanitizeFractionOverlayPrefs(raw: unknown): FractionOverlayPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_FRACTION_OVERLAY_PREFS }
  const r = raw as Record<string, unknown>
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_FRACTION_OVERLAY_PREFS.enabled,
    corner: PIP_CORNERS.includes(r.corner as PipCorner)
      ? (r.corner as PipCorner)
      : DEFAULT_FRACTION_OVERLAY_PREFS.corner
  }
}

/**
 * A fraction the widget could actually be showing: whole parts, a
 * denominator in the tappable classroom range, numerator within it.
 * Anything else is junk and must never burn "NaN/0" into a lesson.
 */
function isWidgetFraction(f: Fraction): boolean {
  return (
    Number.isInteger(f.num) &&
    Number.isInteger(f.den) &&
    f.den >= MIN_DENOMINATOR &&
    f.den <= MAX_DENOMINATOR &&
    f.num >= 0 &&
    f.num <= f.den
  )
}

/**
 * Build a publishable reading, or null when there is nothing the
 * recording may show: the answer hidden for guessing practice (never
 * leak it — an operation result names the hidden fraction too), or a
 * fraction outside the widget's own range (defensive; the widget
 * clamps on entry). An empty or whole fraction still publishes
 * ("0/4 = 0 · 0%", "4/4 = 1 · 100%"): unlike an empty balance scale,
 * it is a reading the teacher deliberately shaded to.
 */
export function makeFractionState(
  fraction: Fraction,
  second: Fraction,
  operation: FractionOperation | null,
  showAnswer: boolean,
  now: number
): FractionOverlayState | null {
  if (!showAnswer) return null
  if (!isWidgetFraction(fraction)) return null
  if (operation !== null && !isWidgetFraction(second)) return null
  const simplest = simplify(fraction)
  const percent = formatPercent(fraction)
  let label: string
  if (operation === 'add') {
    label = `${formatFraction(fraction)} + ${formatFraction(second)} = ${formatFraction(add(fraction, second))}`
  } else if (operation === 'subtract') {
    label = `${formatFraction(fraction)} − ${formatFraction(second)} = ${formatFraction(subtract(fraction, second))}`
  } else if (operation === 'compare') {
    const sign = compare(fraction, second) > 0 ? '>' : compare(fraction, second) < 0 ? '<' : '='
    label = `${formatFraction(fraction)} ${sign} ${formatFraction(second)}`
  } else {
    label = isSimplified(fraction)
      ? `${fraction.num}/${fraction.den} · ${percent}`
      : `${fraction.num}/${fraction.den} = ${formatFraction(simplest)} · ${percent}`
  }
  return {
    fraction: { ...fraction },
    simplest,
    operation,
    label,
    percent,
    decimal: formatDecimal(fraction),
    shaded: fraction.num / fraction.den,
    publishedAt: now
  }
}

/** Inside its visible window? A backwards clock reads as just-published. */
export function fractionStateVisible(state: FractionOverlayState | null, now: number): boolean {
  if (!state) return false
  return now - state.publishedAt < FRACTION_VISIBLE_MS
}

/**
 * The one rule for fraction-in-recording: badge enabled, the mode
 * actually records the board (audio-only has no frame), and a reading
 * is fresh now.
 */
export function fractionOverlayVisible(
  prefs: FractionOverlayPrefs,
  mode: RecordMode,
  state: FractionOverlayState | null,
  now: number
): boolean {
  return prefs.enabled && modeHasBoard(mode) && fractionStateVisible(state, now)
}

/**
 * Badge opacity at `now`: fully opaque until the fade tail, then linear
 * to zero exactly when the window closes. 0 outside the window.
 */
export function fractionOverlayAlpha(state: FractionOverlayState, now: number): number {
  const age = now - state.publishedAt
  if (age >= FRACTION_VISIBLE_MS) return 0
  const remaining = FRACTION_VISIBLE_MS - age
  if (remaining >= FRACTION_FADE_MS) return 1
  return Math.max(0, remaining / FRACTION_FADE_MS)
}
