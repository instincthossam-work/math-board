/**
 * Place-value reading badge inside the lesson recording.
 *
 * The place-value blocks widget is DOM, so until now the reading the
 * class was watching ("3,456 = 3000 + 400 + 50 + 6", or a regrouping
 * build like "12×10 + 3×1 = 123") never appeared in the recorded file
 * — the same gap the camera PiP, timer, result, calculator, balance
 * and fraction badges closed. This module is the pure half: the
 * widget publishes the current reading on every change and the
 * recorder burns it into the composite frame for a limited window
 * after the last change, then lets it fade out so it is not burned
 * into the rest of the lesson. While the teacher keeps adding blocks,
 * regrouping or breaking apart, each change republishes, so the badge
 * tracks the widget live; fifteen seconds after the last change it is
 * gone.
 *
 * The hide-the-answer practice exercise is respected absolutely: while
 * the answer is hidden ("what number is shown?") nothing is published
 * at all, so the recording can never leak the number being guessed.
 * Hiding withdraws a fresh badge at once (the widget publishes null
 * the moment hiding switches on, which is also what the
 * random-practice button does). Closing the panel does not withdraw a
 * fresh reading (as with the calculator, result, balance and fraction
 * badges): the teacher often closes the panel to reveal the board,
 * and the expiry bounds how long it can linger. The teacher can
 * switch the badge off entirely from the recorder.
 *
 * Pill geometry is shared with the result badge (resultBadgeMetrics /
 * resultBadgeRect): same dark pill, same measured-text width, same
 * stacking away from the corner past the camera PiP, timer, result,
 * calculator, balance and fraction boxes instead of covering any of
 * them.
 */

import {
  expandedTerms,
  formatExpanded,
  formatValue,
  isCanonical,
  MAX_COUNT,
  MAX_VALUE,
  PLACES,
  valueOf,
  type Counts
} from './placeValue'
import { PIP_CORNERS, type PipCorner } from './pip'
import { modeHasBoard, type RecordMode } from './recorder'

/**
 * One published place-value reading. `publishedAt` is on the
 * performance.now() clock; `label` is the ready-to-draw text — the
 * standard form with its expanded form ("3,456 = 3000 + 400 + 50 +
 * 6", expanded form only when it adds terms), or, while a column
 * overflows past nine, the blocks as built ("12×10 + 3×1 = 123") so
 * the regrouping lesson reads as built, not as already regrouped.
 */
export interface PlaceValueOverlayState {
  counts: Counts
  value: number
  expanded: string
  canonical: boolean
  label: string
  publishedAt: number
}

/** How long a reading stays burned in after the last change. */
export const PLACE_VALUE_VISIBLE_MS = 15000

/** The badge fades out over this tail of the visible window. */
export const PLACE_VALUE_FADE_MS = 1500

export interface PlaceValueOverlayPrefs {
  /** On by default; only ever draws inside a reading's window. */
  enabled: boolean
  corner: PipCorner
}

/**
 * Top-left by default, sharing the balance and fraction badges'
 * "reading" corner: the timer defaults top-right, the calculator
 * bottom-left and the result badge (and camera PiP) bottom-right, and
 * every corner already has a default tenant. Reading badges are
 * rarely fresh in the same fifteen seconds (a lesson works one
 * widget at a time), and when they are, the stacking in
 * resultBadgeRect keeps them off each other.
 */
export const DEFAULT_PLACE_VALUE_OVERLAY_PREFS: PlaceValueOverlayPrefs = {
  enabled: true,
  corner: 'topLeft'
}

/** Tolerate anything found in storage; unknown values fall back to defaults. */
export function sanitizePlaceValueOverlayPrefs(raw: unknown): PlaceValueOverlayPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PLACE_VALUE_OVERLAY_PREFS }
  const r = raw as Record<string, unknown>
  return {
    enabled:
      typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_PLACE_VALUE_OVERLAY_PREFS.enabled,
    corner: PIP_CORNERS.includes(r.corner as PipCorner)
      ? (r.corner as PipCorner)
      : DEFAULT_PLACE_VALUE_OVERLAY_PREFS.corner
  }
}

/**
 * Counts the widget could actually be showing: whole blocks, each
 * column within its overflow cap, total within the four-digit cap.
 * Anything else is junk and must never burn "NaN" into a lesson.
 */
function isWidgetCounts(counts: Counts): boolean {
  return (
    PLACES.every(
      (p) =>
        Number.isInteger(counts[p.key]) && counts[p.key] >= 0 && counts[p.key] <= MAX_COUNT
    ) && valueOf(counts) <= MAX_VALUE
  )
}

/**
 * Build a publishable reading, or null when there is nothing the
 * recording may show: the answer hidden for guessing practice (never
 * leak it), or counts outside the widget's own range (defensive; the
 * widget clamps on entry). An empty board still publishes ("0"):
 * unlike an empty balance scale, it is a reading the teacher
 * deliberately cleared to.
 */
export function makePlaceValueState(
  counts: Counts,
  showAnswer: boolean,
  now: number
): PlaceValueOverlayState | null {
  if (!showAnswer) return null
  if (!isWidgetCounts(counts)) return null
  const value = valueOf(counts)
  const expanded = formatExpanded(value)
  const canonical = isCanonical(counts)
  let label: string
  if (!canonical) {
    const built = PLACES.filter((p) => counts[p.key] > 0)
      .map((p) => `${counts[p.key]}×${p.value}`)
      .join(' + ')
    label = `${built} = ${formatValue(value)}`
  } else if (expandedTerms(value).length > 1) {
    label = `${formatValue(value)} = ${expanded}`
  } else {
    label = formatValue(value)
  }
  return {
    counts: { ...counts },
    value,
    expanded,
    canonical,
    label,
    publishedAt: now
  }
}

/** Inside its visible window? A backwards clock reads as just-published. */
export function placeValueStateVisible(
  state: PlaceValueOverlayState | null,
  now: number
): boolean {
  if (!state) return false
  return now - state.publishedAt < PLACE_VALUE_VISIBLE_MS
}

/**
 * The one rule for place-value-in-recording: badge enabled, the mode
 * actually records the board (audio-only has no frame), and a reading
 * is fresh now.
 */
export function placeValueOverlayVisible(
  prefs: PlaceValueOverlayPrefs,
  mode: RecordMode,
  state: PlaceValueOverlayState | null,
  now: number
): boolean {
  return prefs.enabled && modeHasBoard(mode) && placeValueStateVisible(state, now)
}

/**
 * Badge opacity at `now`: fully opaque until the fade tail, then linear
 * to zero exactly when the window closes. 0 outside the window.
 */
export function placeValueOverlayAlpha(state: PlaceValueOverlayState, now: number): number {
  const age = now - state.publishedAt
  if (age >= PLACE_VALUE_VISIBLE_MS) return 0
  const remaining = PLACE_VALUE_VISIBLE_MS - age
  if (remaining >= PLACE_VALUE_FADE_MS) return 1
  return Math.max(0, remaining / PLACE_VALUE_FADE_MS)
}
