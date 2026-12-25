/**
 * Lesson timer / stopwatch badge inside the lesson recording.
 *
 * The timer widget is DOM, so until now a countdown the teacher ran for
 * the class never appeared in the recorded file (the same gap the camera
 * PiP closed for the teacher's face). This module is the pure half: the
 * timer widget publishes an anchored snapshot only when its state changes
 * (start/pause/resume/reset/done), and the recorder derives the exact
 * display value for each composited frame from that anchor — no per-frame
 * React traffic, no drift, and a paused timer stays frozen in the file
 * exactly as it is frozen on screen.
 *
 * Visibility shape: the badge is on by default (a running timer is
 * teaching content the students were meant to see, unlike the camera),
 * but it only ever draws while a timer is actually running, paused with
 * time on it, or just finished. An idle/reset/closed timer draws
 * nothing, and the teacher can switch the badge off entirely.
 */

import { PIP_CORNERS, pipMargin, type PipCorner } from './pip'
import { modeHasBoard, type RecordMode } from './recorder'

export type TimerKind = 'countdown' | 'stopwatch'
export type TimerPhase = 'running' | 'paused' | 'done'

/**
 * Anchored snapshot of one timer. `baseMs` is the display value at
 * `anchorAt` (performance.now() clock); while running the value moves
 * with `direction` (-1 countdown, +1 stopwatch). Paused/done snapshots
 * are frozen at `baseMs` regardless of the clock.
 */
export interface TimerOverlayState {
  kind: TimerKind
  phase: TimerPhase
  baseMs: number
  anchorAt: number
  direction: -1 | 1
  /** Countdown total, for the progress ring; 0 for the stopwatch. */
  durationMs: number
}

/** Both timers can exist at once (both stay mounted in the widget). */
export interface TimerOverlayStates {
  countdown: TimerOverlayState | null
  stopwatch: TimerOverlayState | null
}

export const EMPTY_TIMER_STATES: TimerOverlayStates = { countdown: null, stopwatch: null }

/** How long "time's up" stays burned into the recording after it fires. */
export const TIMER_DONE_VISIBLE_MS = 15000

export interface TimerOverlayPrefs {
  /** On by default; only ever draws while a timer is actually live. */
  enabled: boolean
  corner: PipCorner
}

export const DEFAULT_TIMER_OVERLAY_PREFS: TimerOverlayPrefs = { enabled: true, corner: 'topRight' }

/** Tolerate anything found in storage; unknown values fall back to defaults. */
export function sanitizeTimerOverlayPrefs(raw: unknown): TimerOverlayPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_TIMER_OVERLAY_PREFS }
  const r = raw as Record<string, unknown>
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_TIMER_OVERLAY_PREFS.enabled,
    corner: PIP_CORNERS.includes(r.corner as PipCorner)
      ? (r.corner as PipCorner)
      : DEFAULT_TIMER_OVERLAY_PREFS.corner
  }
}

/** Exact display value of a snapshot at `now`, never below zero. */
export function timerDisplayMs(state: TimerOverlayState, now: number): number {
  if (state.phase !== 'running') return Math.max(0, state.baseMs)
  const moved = state.baseMs + state.direction * Math.max(0, now - state.anchorAt)
  return Math.max(0, moved)
}

/**
 * A running countdown whose anchor has run out is "done" for display
 * purposes even before the widget's own effect flips its phase, so the
 * recording never shows a stuck 00:00 in the running style. The done
 * badge then expires TIMER_DONE_VISIBLE_MS after it fired.
 */
export function timerEffectivePhase(state: TimerOverlayState, now: number): TimerPhase {
  if (state.kind === 'countdown' && state.phase === 'running' && timerDisplayMs(state, now) <= 0) {
    return 'done'
  }
  return state.phase
}

function doneFiredAt(state: TimerOverlayState): number {
  // Running countdown: the moment the anchor reached zero. Explicit done
  // snapshot: when the widget published it.
  return state.phase === 'running' ? state.anchorAt + state.baseMs : state.anchorAt
}

export function timerStateVisible(state: TimerOverlayState | null, now: number): boolean {
  if (!state) return false
  if (timerEffectivePhase(state, now) !== 'done') return true
  return now - doneFiredAt(state) < TIMER_DONE_VISIBLE_MS
}

/**
 * Which timer the single badge shows when both exist: a running timer
 * beats a finished one, which beats a paused one; the countdown wins
 * ties (it is the one students act on). Expired done badges are skipped.
 */
export function pickTimerOverlay(
  states: TimerOverlayStates,
  now: number
): TimerOverlayState | null {
  const rank = (s: TimerOverlayState): number => {
    const phase = timerEffectivePhase(s, now)
    const phaseRank = phase === 'running' ? 0 : phase === 'done' ? 1 : 2
    return phaseRank * 2 + (s.kind === 'countdown' ? 0 : 1)
  }
  const live = [states.countdown, states.stopwatch].filter(
    (s): s is TimerOverlayState => timerStateVisible(s, now)
  )
  live.sort((a, b) => rank(a) - rank(b))
  return live[0] ?? null
}

/**
 * The one rule for timer-in-recording: badge enabled, the mode actually
 * records the board (audio-only has no frame), and a timer is live now.
 */
export function timerOverlayVisible(
  prefs: TimerOverlayPrefs,
  mode: RecordMode,
  states: TimerOverlayStates,
  now: number
): boolean {
  return prefs.enabled && modeHasBoard(mode) && pickTimerOverlay(states, now) !== null
}

/** Countdown progress 0..1 for the ring; null when there is no ring. */
export function timerProgress(state: TimerOverlayState, now: number): number | null {
  if (state.kind !== 'countdown' || !(state.durationMs > 0)) return null
  return Math.max(0, Math.min(1, timerDisplayMs(state, now) / state.durationMs))
}

/**
 * Badge text. Countdowns round up to the next second (4:59.2 still reads
 * 05:00, so 00:00 only ever means time is really up); stopwatches
 * show tenths. Hours appear only once needed.
 */
export function formatTimerBadge(state: TimerOverlayState, now: number): string {
  const ms = timerDisplayMs(state, now)
  const pad = (n: number) => String(n).padStart(2, '0')
  if (state.kind === 'stopwatch') {
    const tenths = Math.floor(ms / 100)
    const s = Math.floor(tenths / 10) % 60
    const m = Math.floor(tenths / 600) % 60
    const h = Math.floor(tenths / 36000)
    const core = `${pad(m)}:${pad(s)}.${tenths % 10}`
    return h > 0 ? `${h}:${core}` : core
  }
  const totalSeconds = Math.ceil(ms / 1000)
  const s = totalSeconds % 60
  const m = Math.floor(totalSeconds / 60) % 60
  const h = Math.floor(totalSeconds / 3600)
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

export interface TimerBadgeRect {
  x: number
  y: number
  w: number
  h: number
  radius: number
  margin: number
  fontPx: number
}

/** Badge height as a fraction of the frame's smaller side, clamped. */
export const TIMER_BADGE_HEIGHT_FRACTION = 0.075
export const TIMER_BADGE_MIN_H = 36
export const TIMER_BADGE_MAX_H = 84

/**
 * Where the badge pill goes inside a frameW×frameH composite. Width
 * follows the text length so "1:05:00.0" never clips; the pill is
 * clamped inside the frame minus margins. When `avoid` (the camera PiP
 * box) occupies the same corner, the badge stacks beside it vertically
 * with a gap instead of covering the teacher's face; if stacking would
 * leave the frame it falls back to the plain corner position.
 * Degenerate frames return null: no badge, recording continues.
 */
export function timerBadgeRect(
  frameW: number,
  frameH: number,
  corner: PipCorner,
  textLength: number,
  avoid?: { x: number; y: number; w: number; h: number } | null
): TimerBadgeRect | null {
  if (!(frameW > 0) || !(frameH > 0) || !Number.isFinite(frameW) || !Number.isFinite(frameH)) return null
  const margin = pipMargin(frameW, frameH)
  const maxW = frameW - margin * 2
  const maxH = frameH - margin * 2
  if (maxW < 48 || maxH < 24) return null

  let h = Math.round(
    Math.min(TIMER_BADGE_MAX_H, Math.max(TIMER_BADGE_MIN_H, Math.min(frameW, frameH) * TIMER_BADGE_HEIGHT_FRACTION))
  )
  h = Math.min(h, maxH)
  const fontPx = Math.max(14, Math.round(h * 0.52))
  // Ring/dot slot + tabular digits (~0.62em each) + padding.
  let w = Math.round(h * 0.9 + Math.max(4, textLength) * fontPx * 0.62 + h * 0.55)
  if (w > maxW) {
    const scale = maxW / w
    w = maxW
    h = Math.max(24, Math.round(h * scale))
  }

  const left = corner === 'topLeft' || corner === 'bottomLeft'
  const top = corner === 'topLeft' || corner === 'topRight'
  const x = left ? margin : frameW - margin - w
  let y = top ? margin : frameH - margin - h

  if (avoid) {
    const overlaps =
      x < avoid.x + avoid.w && x + w > avoid.x && y < avoid.y + avoid.h && y + h > avoid.y
    if (overlaps) {
      const gap = Math.max(8, Math.round(margin / 2))
      const stacked = top ? avoid.y + avoid.h + gap : avoid.y - gap - h
      if (stacked >= margin && stacked + h <= frameH - margin) y = stacked
    }
  }
  return { x, y, w, h, radius: Math.round(h / 2), margin, fontPx }
}
