/**
 * Calculator result badge inside the lesson recording.
 *
 * The calculator is DOM, so until now a calculation the teacher worked
 * through for the class never appeared in the recorded file (the same
 * gap the camera PiP, timer badge and spinner/picker result badge
 * closed). This module is the pure half: the widget publishes the
 * finished equation once, when "=" is pressed, and the recorder burns
 * "expression = result" into the composite frame for a limited window,
 * then lets it fade out so it is not burned into the rest of the lesson.
 *
 * Visibility shape: the badge is on by default (a worked calculation is
 * teaching content the students were meant to see, unlike the camera),
 * but it only ever draws inside the visible window after "=" lands.
 * Typing the next expression withdraws it at once — the teacher has
 * moved on, and a stale equation must not linger — and an error is
 * never published. Closing the panel does not withdraw a fresh result
 * (as with the spinner result): the teacher often closes the panel to
 * reveal the board, and the expiry bounds how long it can linger. The
 * teacher can switch the badge off entirely from the recorder.
 *
 * Pill geometry is shared with the result badge (resultBadgeMetrics /
 * resultBadgeRect): same dark pill, same measured-text width, same
 * stacking away from the corner past the camera PiP, timer and result
 * boxes instead of covering any of them.
 */

import { PIP_CORNERS, type PipCorner } from './pip'
import { modeHasBoard, type RecordMode } from './recorder'

/**
 * One finished calculation. `publishedAt` is on the performance.now()
 * clock; `label` is the ready-to-draw "expression = result" text.
 */
export interface CalcOverlayState {
  expression: string
  result: string
  label: string
  publishedAt: number
}

/** How long a calculation stays burned into the recording after "=". */
export const CALC_VISIBLE_MS = 15000

/** The badge fades out over this tail of the visible window. */
export const CALC_FADE_MS = 1500

/** Expressions longer than this keep their tail (nearest the "="). */
export const CALC_EXPRESSION_MAX_CHARS = 32

/** Results longer than this are ellipsised; formatResult stays well under. */
export const CALC_RESULT_MAX_CHARS = 24

export interface CalcOverlayPrefs {
  /** On by default; only ever draws inside a calculation's window. */
  enabled: boolean
  corner: PipCorner
}

/**
 * Bottom-left by default: the timer badge defaults to top-right and the
 * result badge (and camera PiP) to bottom-right, so all four overlays
 * start in different corners and only meet when the teacher moves one —
 * the stacking in resultBadgeRect then keeps them off each other.
 */
export const DEFAULT_CALC_OVERLAY_PREFS: CalcOverlayPrefs = {
  enabled: true,
  corner: 'bottomLeft'
}

/** Tolerate anything found in storage; unknown values fall back to defaults. */
export function sanitizeCalcOverlayPrefs(raw: unknown): CalcOverlayPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CALC_OVERLAY_PREFS }
  const r = raw as Record<string, unknown>
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_CALC_OVERLAY_PREFS.enabled,
    corner: PIP_CORNERS.includes(r.corner as PipCorner)
      ? (r.corner as PipCorner)
      : DEFAULT_CALC_OVERLAY_PREFS.corner
  }
}

function collapse(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

/**
 * Clean an expression for the badge: collapse whitespace and, when it is
 * too long, keep the tail behind an ellipsis — the end of the expression
 * is what sits next to "=" and what the class was just watching typed.
 */
export function normalizeCalcExpression(raw: string): string {
  const clean = collapse(raw)
  if (clean.length <= CALC_EXPRESSION_MAX_CHARS) return clean
  return `…${clean.slice(-(CALC_EXPRESSION_MAX_CHARS - 1)).trimStart()}`
}

/** Clean a result for the badge; the result is never tail-truncated. */
export function normalizeCalcResult(raw: string): string {
  const clean = collapse(raw)
  if (clean.length <= CALC_RESULT_MAX_CHARS) return clean
  return `${clean.slice(0, CALC_RESULT_MAX_CHARS - 1).trimEnd()}…`
}

/**
 * Build a publishable calculation, or null when either side is empty (a
 * blank equation must never burn an empty pill into the recording).
 */
export function makeCalcState(
  expression: string,
  result: string,
  now: number
): CalcOverlayState | null {
  const expr = normalizeCalcExpression(expression)
  const res = normalizeCalcResult(result)
  if (!expr || !res) return null
  return { expression: expr, result: res, label: `${expr} = ${res}`, publishedAt: now }
}

/** Inside its visible window? A backwards clock reads as just-published. */
export function calcStateVisible(state: CalcOverlayState | null, now: number): boolean {
  if (!state) return false
  return now - state.publishedAt < CALC_VISIBLE_MS
}

/**
 * The one rule for calculator-in-recording: badge enabled, the mode
 * actually records the board (audio-only has no frame), and a
 * calculation is fresh now.
 */
export function calcOverlayVisible(
  prefs: CalcOverlayPrefs,
  mode: RecordMode,
  state: CalcOverlayState | null,
  now: number
): boolean {
  return prefs.enabled && modeHasBoard(mode) && calcStateVisible(state, now)
}

/**
 * Badge opacity at `now`: fully opaque until the fade tail, then linear
 * to zero exactly when the window closes. 0 outside the window.
 */
export function calcOverlayAlpha(state: CalcOverlayState, now: number): number {
  const age = now - state.publishedAt
  if (age >= CALC_VISIBLE_MS) return 0
  const remaining = CALC_VISIBLE_MS - age
  if (remaining >= CALC_FADE_MS) return 1
  return Math.max(0, remaining / CALC_FADE_MS)
}
