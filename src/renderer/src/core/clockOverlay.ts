/**
 * Teaching-clock reading badge inside the lesson recording.
 *
 * The teaching clock is DOM, so until now the reading the class was
 * watching ("3:05 — 5 minutes past 3") never appeared in the recorded
 * file — the same gap the camera PiP, timer, result, calculator,
 * balance, fraction, place-value and statistics badges closed, and
 * the last floating widget still missing from the recording. It was
 * left out on purpose until its hide-the-reading exercise could be
 * respected strictly; this module is that respect, in the pure half:
 * the widget publishes the current reading on every change and the
 * recorder burns it into the composite frame for a limited window
 * after the last change, then lets it fade out so it is not burned
 * into the rest of the lesson. While the teacher drags a hand or
 * steps the time, each change republishes, so the badge tracks the
 * widget live; fifteen seconds after the last change it is gone.
 *
 * The hide-the-reading exercise ("what time is it?") is respected
 * absolutely: while the digital reading is hidden in the widget,
 * makeClockState returns null no matter what time the face shows, so
 * nothing is published at all and the recording can never leak the
 * answer being guessed — not the digital reading, not the phrase,
 * not even the hand positions (the mini face glyph is only ever
 * drawn from a published state). Hiding withdraws a fresh badge at
 * once: the widget republishes on the hide toggle, which is also
 * what the random-time button does (it sets a new time and hides the
 * reading in the same update, so the badge never flashes the random
 * answer). Revealing publishes the reading again. Closing the panel
 * does not withdraw a fresh *shown* reading (as with the other
 * reading badges): the teacher often closes the panel to reveal the
 * board, and the expiry bounds how long it can linger — and a hidden
 * reading has already published null, so closing mid-exercise leaks
 * nothing either. The teacher can switch the badge off entirely from
 * the recorder.
 *
 * The label is the digital reading plus the localised "telling the
 * time" phrase, exactly as the widget's "place time on page" builds
 * it, so an Arabic lesson records the Arabic phrase; the result
 * badge's measured-text pill already handles Arabic labels. Pill
 * geometry is shared with the result badge (resultBadgeMetrics /
 * resultBadgeRect): same dark pill, same stacking away from the
 * corner past the camera PiP, timer, result, calculator, balance,
 * fraction, place-value and statistics boxes instead of covering
 * any of them.
 */

import { formatDigital, handAngles, MINUTES_PER_FACE } from './clock'
import { PIP_CORNERS, type PipCorner } from './pip'
import { modeHasBoard, type RecordMode } from './recorder'

/**
 * One published clock reading. `publishedAt` is on the
 * performance.now() clock; `minutes` is the face time (0–719,
 * 0 = 12:00); `digital` is the 12-hour reading ("3:05"); `label` is
 * the ready-to-draw text — digital plus the caller's localised
 * phrase ("3:05 — 5 minutes past 3"). `hourAngle`/`minuteAngle` are
 * the hand angles (radians clockwise from 12) for the mini face
 * glyph, so the recorder draws the same hands the widget shows.
 * A state only ever exists while the reading is shown in the
 * widget; hidden means no state at all.
 */
export interface ClockOverlayState {
  minutes: number
  digital: string
  label: string
  hourAngle: number
  minuteAngle: number
  publishedAt: number
}

/** How long a reading stays burned in after the last change. */
export const CLOCK_VISIBLE_MS = 15000

/** The badge fades out over this tail of the visible window. */
export const CLOCK_FADE_MS = 1500

export interface ClockOverlayPrefs {
  /** On by default; only ever draws inside a shown reading's window. */
  enabled: boolean
  corner: PipCorner
}

/**
 * Top-left by default, sharing the balance, fraction, place-value
 * and statistics badges' "reading" corner: the timer defaults
 * top-right, the calculator bottom-left and the result badge (and
 * camera PiP) bottom-right, and every corner already has a default
 * tenant. Reading badges are rarely fresh in the same fifteen
 * seconds (a lesson works one widget at a time), and when they are,
 * the stacking in resultBadgeRect keeps them off each other.
 */
export const DEFAULT_CLOCK_OVERLAY_PREFS: ClockOverlayPrefs = {
  enabled: true,
  corner: 'topLeft'
}

/** Tolerate anything found in storage; unknown values fall back to defaults. */
export function sanitizeClockOverlayPrefs(raw: unknown): ClockOverlayPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CLOCK_OVERLAY_PREFS }
  const r = raw as Record<string, unknown>
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_CLOCK_OVERLAY_PREFS.enabled,
    corner: PIP_CORNERS.includes(r.corner as PipCorner)
      ? (r.corner as PipCorner)
      : DEFAULT_CLOCK_OVERLAY_PREFS.corner
  }
}

/**
 * Build a publishable reading, or null when there is nothing the
 * recording may show: the reading hidden for "what time is it?"
 * practice (never leak it — checked first, before anything else, so
 * no face time or phrase can slip through), a face time outside the
 * widget's own range (whole minutes 0–719; defensive — the widget
 * normalises on entry, so anything else is junk and must never burn
 * a wrong time into a lesson), or an empty phrase (the widget always
 * localises one; a blank would burn a bare digital reading the
 * teacher never saw).
 */
export function makeClockState(
  minutes: number,
  showDigital: boolean,
  phraseText: string,
  now: number
): ClockOverlayState | null {
  if (!showDigital) return null
  if (!Number.isInteger(minutes) || minutes < 0 || minutes >= MINUTES_PER_FACE) return null
  const phrase = phraseText.replace(/\s+/g, ' ').trim()
  if (!phrase) return null
  const digital = formatDigital(minutes)
  const angles = handAngles(minutes)
  return {
    minutes,
    digital,
    label: `${digital} — ${phrase}`,
    hourAngle: angles.hour,
    minuteAngle: angles.minute,
    publishedAt: now
  }
}

/** Inside its visible window? A backwards clock reads as just-published. */
export function clockStateVisible(state: ClockOverlayState | null, now: number): boolean {
  if (!state) return false
  return now - state.publishedAt < CLOCK_VISIBLE_MS
}

/**
 * The one rule for clock-in-recording: badge enabled, the mode
 * actually records the board (audio-only has no frame), and a shown
 * reading is fresh now. A hidden reading has no state, so it can
 * never satisfy this.
 */
export function clockOverlayVisible(
  prefs: ClockOverlayPrefs,
  mode: RecordMode,
  state: ClockOverlayState | null,
  now: number
): boolean {
  return prefs.enabled && modeHasBoard(mode) && clockStateVisible(state, now)
}

/**
 * Badge opacity at `now`: fully opaque until the fade tail, then linear
 * to zero exactly when the window closes. 0 outside the window.
 */
export function clockOverlayAlpha(state: ClockOverlayState, now: number): number {
  const age = now - state.publishedAt
  if (age >= CLOCK_VISIBLE_MS) return 0
  const remaining = CLOCK_VISIBLE_MS - age
  if (remaining >= CLOCK_FADE_MS) return 1
  return Math.max(0, remaining / CLOCK_FADE_MS)
}
