/**
 * Spinner / random-picker result badge inside the lesson recording.
 *
 * Both widgets are DOM, so until now the moment the class actually reacts
 * to — the wheel stopping on a segment, a name being picked — never
 * appeared in the recorded file (the same gap the camera PiP closed for
 * the teacher's face and the timer badge closed for the countdown). This
 * module is the pure half: each widget publishes its final result once,
 * and the recorder burns a name pill into the composite frame for a
 * limited window, then lets it fade out so it is not burned into the
 * rest of the lesson.
 *
 * Visibility shape: the badge is on by default (a result is teaching
 * content the students were meant to see, unlike the camera), but it
 * only ever draws inside the visible window after a result lands. The
 * rolling/shuffling intermediate names are never published — only the
 * final choice. Closing the widget does not withdraw a fresh result
 * (unlike the timer's ongoing state): the teacher often closes the panel
 * to reveal the board, and the expiry bounds how long it can linger.
 * The teacher can switch the badge off entirely from the recorder.
 */

import { PIP_CORNERS, pipMargin, type PipCorner } from './pip'
import { modeHasBoard, type RecordMode } from './recorder'

export type ResultKind = 'spinner' | 'picker'

/**
 * One landed result. `publishedAt` is on the performance.now() clock;
 * `color` is the winning segment's colour for the spinner, null for the
 * picker (the recorder draws a neutral dot then).
 */
export interface ResultOverlayState {
  kind: ResultKind
  label: string
  color: string | null
  publishedAt: number
}

/** Both widgets can hold a result at once; the badge shows the newest. */
export interface ResultOverlayStates {
  spinner: ResultOverlayState | null
  picker: ResultOverlayState | null
}

export const EMPTY_RESULT_STATES: ResultOverlayStates = { spinner: null, picker: null }

/** How long a result stays burned into the recording after it lands. */
export const RESULT_VISIBLE_MS = 12000

/** The badge fades out over this tail of the visible window. */
export const RESULT_FADE_MS = 1500

/** Labels longer than this are ellipsised before they reach the badge. */
export const RESULT_LABEL_MAX_CHARS = 40

export interface ResultOverlayPrefs {
  /** On by default; only ever draws inside a result's visible window. */
  enabled: boolean
  corner: PipCorner
}

/**
 * Bottom-right by default: the timer badge defaults to top-right, so the
 * two pills start apart and only meet when the teacher moves one — the
 * stacking in resultBadgeRect then keeps them off each other (and off
 * the camera PiP, whose own default corner this is).
 */
export const DEFAULT_RESULT_OVERLAY_PREFS: ResultOverlayPrefs = {
  enabled: true,
  corner: 'bottomRight'
}

/** Tolerate anything found in storage; unknown values fall back to defaults. */
export function sanitizeResultOverlayPrefs(raw: unknown): ResultOverlayPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_RESULT_OVERLAY_PREFS }
  const r = raw as Record<string, unknown>
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_RESULT_OVERLAY_PREFS.enabled,
    corner: PIP_CORNERS.includes(r.corner as PipCorner)
      ? (r.corner as PipCorner)
      : DEFAULT_RESULT_OVERLAY_PREFS.corner
  }
}

/**
 * Clean a raw widget label for the badge: collapse whitespace, trim, and
 * cap the length with an ellipsis. Returns '' for a label with nothing
 * in it, which callers treat as "no result to publish".
 */
export function normalizeResultLabel(raw: string): string {
  const clean = raw.replace(/\s+/g, ' ').trim()
  if (clean.length <= RESULT_LABEL_MAX_CHARS) return clean
  return `${clean.slice(0, RESULT_LABEL_MAX_CHARS - 1).trimEnd()}…`
}

/**
 * Build a publishable result, or null when the label is empty (a blank
 * segment/name must never burn an empty pill into the recording). A
 * non-string colour degrades to the neutral dot.
 */
export function makeResultState(
  kind: ResultKind,
  label: string,
  color: unknown,
  now: number
): ResultOverlayState | null {
  const clean = normalizeResultLabel(label)
  if (!clean) return null
  return {
    kind,
    label: clean,
    color: typeof color === 'string' && color.trim() ? color : null,
    publishedAt: now
  }
}

/** Inside its visible window? A backwards clock reads as just-published. */
export function resultStateVisible(state: ResultOverlayState | null, now: number): boolean {
  if (!state) return false
  return now - state.publishedAt < RESULT_VISIBLE_MS
}

/**
 * Which result the single badge shows: the newest one still inside its
 * window (a fresh pick replaces a spinner result from a minute ago, and
 * an expired newest yields to a still-visible older one). The spinner
 * wins an exact tie, matching the timer badge's deterministic order.
 */
export function pickResultOverlay(
  states: ResultOverlayStates,
  now: number
): ResultOverlayState | null {
  const live = [states.spinner, states.picker].filter(
    (s): s is ResultOverlayState => resultStateVisible(s, now)
  )
  live.sort((a, b) => b.publishedAt - a.publishedAt)
  return live[0] ?? null
}

/**
 * The one rule for result-in-recording: badge enabled, the mode actually
 * records the board (audio-only has no frame), and a result is fresh now.
 */
export function resultOverlayVisible(
  prefs: ResultOverlayPrefs,
  mode: RecordMode,
  states: ResultOverlayStates,
  now: number
): boolean {
  return prefs.enabled && modeHasBoard(mode) && pickResultOverlay(states, now) !== null
}

/**
 * Badge opacity at `now`: fully opaque until the fade tail, then linear
 * to zero exactly when the window closes. 0 outside the window.
 */
export function resultOverlayAlpha(state: ResultOverlayState, now: number): number {
  const age = now - state.publishedAt
  if (age >= RESULT_VISIBLE_MS) return 0
  const remaining = RESULT_VISIBLE_MS - age
  if (remaining >= RESULT_FADE_MS) return 1
  return Math.max(0, remaining / RESULT_FADE_MS)
}

export interface ResultBadgeRect {
  x: number
  y: number
  w: number
  h: number
  radius: number
  margin: number
  fontPx: number
  /** Widest text (px at fontPx) that fits the pill; caller ellipsises. */
  maxTextW: number
}

/** Badge height as a fraction of the frame's smaller side, clamped. */
export const RESULT_BADGE_HEIGHT_FRACTION = 0.075
export const RESULT_BADGE_MIN_H = 36
export const RESULT_BADGE_MAX_H = 84

/**
 * Pill metrics that depend only on the frame, so the recorder can set its
 * font and measure the (possibly Arabic) label before asking for the
 * rect. Degenerate frames return null: no badge, recording continues.
 */
export function resultBadgeMetrics(
  frameW: number,
  frameH: number
): { h: number; margin: number; fontPx: number; maxTextW: number } | null {
  if (!(frameW > 0) || !(frameH > 0) || !Number.isFinite(frameW) || !Number.isFinite(frameH)) {
    return null
  }
  const margin = pipMargin(frameW, frameH)
  const maxW = frameW - margin * 2
  const maxH = frameH - margin * 2
  if (maxW < 48 || maxH < 24) return null
  const h = Math.min(
    Math.round(
      Math.min(
        RESULT_BADGE_MAX_H,
        Math.max(RESULT_BADGE_MIN_H, Math.min(frameW, frameH) * RESULT_BADGE_HEIGHT_FRACTION)
      )
    ),
    maxH
  )
  const fontPx = Math.max(14, Math.round(h * 0.52))
  // Dot slot + text + padding; text gets whatever the frame leaves.
  const maxTextW = Math.max(24, maxW - h * 0.9 - h * 0.55)
  return { h, margin, fontPx, maxTextW }
}

/**
 * Where the badge pill goes inside a frameW×frameH composite.
 * `textWidthPx` is the label measured at the metrics font size, so an
 * Arabic name gets exactly the pill it needs; the pill is clamped inside
 * the frame minus margins (the caller ellipsises to maxTextW first).
 * When `avoid` boxes (camera PiP, timer badge) occupy the corner, the
 * pill stacks vertically away from the corner edge past every box it
 * would cover, instead of hiding the teacher's face or the countdown;
 * if stacking would leave the frame it returns null and this frame
 * simply has no result badge.
 */
export function resultBadgeRect(
  frameW: number,
  frameH: number,
  corner: PipCorner,
  textWidthPx: number,
  avoid?: ReadonlyArray<{ x: number; y: number; w: number; h: number } | null>
): ResultBadgeRect | null {
  const metrics = resultBadgeMetrics(frameW, frameH)
  if (!metrics) return null
  const { h, margin, fontPx, maxTextW } = metrics
  const maxW = frameW - margin * 2
  const textW = Math.min(Math.max(0, Number.isFinite(textWidthPx) ? textWidthPx : 0), maxTextW)
  const w = Math.min(maxW, Math.round(h * 0.9 + textW + h * 0.55))

  const left = corner === 'topLeft' || corner === 'bottomLeft'
  const top = corner === 'topLeft' || corner === 'topRight'
  const x = left ? margin : frameW - margin - w
  let y = top ? margin : frameH - margin - h

  const boxes = (avoid ?? []).filter(
    (b): b is { x: number; y: number; w: number; h: number } => b !== null
  )
  const gap = Math.max(8, Math.round(margin / 2))
  // Each pass moves past at least one box, so boxes.length+1 passes cap it.
  for (let pass = 0; pass <= boxes.length; pass++) {
    const hit = boxes.filter(
      (b) => x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y
    )
    if (hit.length === 0) break
    y = top
      ? Math.max(...hit.map((b) => b.y + b.h)) + gap
      : Math.min(...hit.map((b) => b.y)) - gap - h
    if (y < margin || y + h > frameH - margin) return null
  }
  return { x, y, w, h, radius: Math.round(h / 2), margin, fontPx, maxTextW }
}
