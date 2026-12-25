/**
 * Balance-scale reading badge inside the lesson recording.
 *
 * The balance widget is DOM, so until now the equation the class was
 * watching ("8 < 10", then "10 = 10") never appeared in the recorded
 * file — the same gap the camera PiP, timer, result and calculator
 * badges closed. This module is the pure half: the widget publishes the
 * current reading on every change and the recorder burns the equation
 * into the composite frame for a limited window after the last change,
 * then lets it fade out so it is not burned into the rest of the lesson.
 * While the teacher keeps adding or removing weights each change
 * republishes, so the badge tracks the pans live; fifteen seconds
 * after the last change it is gone.
 *
 * The hide-the-totals guessing exercise is respected absolutely: while
 * totals are hidden nothing is published at all (the widget publishes
 * null the moment hiding switches on), so the recording can never leak
 * the answer the class is guessing. An empty scale publishes nothing
 * either — "0 = 0" is not teaching content. Closing the panel does not
 * withdraw a fresh reading (as with the calculator and result badges):
 * the teacher often closes the panel to reveal the board, and the
 * expiry bounds how long it can linger. The teacher can switch the
 * badge off entirely from the recorder.
 *
 * Pill geometry is shared with the result badge (resultBadgeMetrics /
 * resultBadgeRect): same dark pill, same measured-text width, same
 * stacking away from the corner past the camera PiP, timer, result and
 * calculator boxes instead of covering any of them.
 */

import { readBalance, type BalanceState } from './balance'
import { PIP_CORNERS, type PipCorner } from './pip'
import { modeHasBoard, type RecordMode } from './recorder'
import { formatNumber } from './statistics'

/**
 * One published balance reading. `publishedAt` is on the
 * performance.now() clock; `label` is the ready-to-draw equation,
 * e.g. "8 < 10" or "10 = 10" (left total, sign, right total — the
 * same order the widget's own equation line uses).
 */
export interface BalanceOverlayState {
  leftTotal: number
  rightTotal: number
  sign: '<' | '=' | '>'
  balanced: boolean
  /** Amount to add to the lighter pan to balance; 0 when balanced. */
  neededToBalance: number
  label: string
  publishedAt: number
}

/** How long a reading stays burned in after the last change to the pans. */
export const BALANCE_VISIBLE_MS = 15000

/** The badge fades out over this tail of the visible window. */
export const BALANCE_FADE_MS = 1500

export interface BalanceOverlayPrefs {
  /** On by default; only ever draws inside a reading's window. */
  enabled: boolean
  corner: PipCorner
}

/**
 * Top-left by default: the timer badge defaults to top-right, the
 * calculator badge to bottom-left and the result badge (and camera
 * PiP) to bottom-right, so all five overlays start in different
 * corners and only meet when the teacher moves one — the stacking in
 * resultBadgeRect then keeps them off each other.
 */
export const DEFAULT_BALANCE_OVERLAY_PREFS: BalanceOverlayPrefs = {
  enabled: true,
  corner: 'topLeft'
}

/** Tolerate anything found in storage; unknown values fall back to defaults. */
export function sanitizeBalanceOverlayPrefs(raw: unknown): BalanceOverlayPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_BALANCE_OVERLAY_PREFS }
  const r = raw as Record<string, unknown>
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_BALANCE_OVERLAY_PREFS.enabled,
    corner: PIP_CORNERS.includes(r.corner as PipCorner)
      ? (r.corner as PipCorner)
      : DEFAULT_BALANCE_OVERLAY_PREFS.corner
  }
}

/**
 * Build a publishable reading, or null when there is nothing the
 * recording may show: totals hidden for the guessing exercise (never
 * leak the answer), both pans empty (nothing to read), or a
 * non-finite total (defensive — weights are normalised on entry, but
 * a junk total must never burn "NaN" into a lesson).
 */
export function makeBalanceState(
  state: BalanceState,
  hideTotals: boolean,
  now: number
): BalanceOverlayState | null {
  if (hideTotals) return null
  if (state.left.length === 0 && state.right.length === 0) return null
  const reading = readBalance(state)
  if (!Number.isFinite(reading.leftTotal) || !Number.isFinite(reading.rightTotal)) return null
  const sign = reading.heavier === 'balanced' ? '=' : reading.heavier === 'right' ? '<' : '>'
  return {
    leftTotal: reading.leftTotal,
    rightTotal: reading.rightTotal,
    sign,
    balanced: reading.heavier === 'balanced',
    neededToBalance: reading.neededToBalance,
    label: `${formatNumber(reading.leftTotal)} ${sign} ${formatNumber(reading.rightTotal)}`,
    publishedAt: now
  }
}

/** Inside its visible window? A backwards clock reads as just-published. */
export function balanceStateVisible(state: BalanceOverlayState | null, now: number): boolean {
  if (!state) return false
  return now - state.publishedAt < BALANCE_VISIBLE_MS
}

/**
 * The one rule for balance-in-recording: badge enabled, the mode
 * actually records the board (audio-only has no frame), and a reading
 * is fresh now.
 */
export function balanceOverlayVisible(
  prefs: BalanceOverlayPrefs,
  mode: RecordMode,
  state: BalanceOverlayState | null,
  now: number
): boolean {
  return prefs.enabled && modeHasBoard(mode) && balanceStateVisible(state, now)
}

/**
 * Badge opacity at `now`: fully opaque until the fade tail, then linear
 * to zero exactly when the window closes. 0 outside the window.
 */
export function balanceOverlayAlpha(state: BalanceOverlayState, now: number): number {
  const age = now - state.publishedAt
  if (age >= BALANCE_VISIBLE_MS) return 0
  const remaining = BALANCE_VISIBLE_MS - age
  if (remaining >= BALANCE_FADE_MS) return 1
  return Math.max(0, remaining / BALANCE_FADE_MS)
}
