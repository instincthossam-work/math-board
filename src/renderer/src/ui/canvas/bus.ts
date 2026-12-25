import {
  EMPTY_RESULT_STATES,
  type ResultKind,
  type ResultOverlayState,
  type ResultOverlayStates
} from '../../core/resultOverlay'
import type { TimerOverlayStates } from '../../core/timerOverlay'
import type { CalcOverlayState } from '../../core/calcOverlay'
import type { BalanceOverlayState } from '../../core/balanceOverlay'
import type { FractionOverlayState } from '../../core/fractionOverlay'
import type { PlaceValueOverlayState } from '../../core/placeValueOverlay'
import type { StatisticsOverlayState } from '../../core/statisticsOverlay'
import type { ClockOverlayState } from '../../core/clockOverlay'

/**
 * Lightweight channels for high-frequency canvas events that should not go
 * through React state (pointer position for the magnifier/spotlight, the base
 * canvas element for the magnifier).
 */
type Listener<T> = (v: T) => void

function channel<T>() {
  const ls = new Set<Listener<T>>()
  let last: T | undefined
  return {
    emit(v: T) {
      last = v
      for (const l of ls) l(v)
    },
    on(l: Listener<T>) {
      ls.add(l)
      return () => {
        ls.delete(l)
      }
    },
    get last() {
      return last
    }
  }
}

/** Pointer position in canvas-host coordinates (CSS px). */
export const pointerChannel = channel<{ x: number; y: number; inside: boolean }>()

/** Fired after the base canvas has been redrawn. */
export const renderChannel = channel<HTMLCanvasElement>()

/** Fired after the overlay canvas (live ink, selection, laser) redraws. */
export const overlayChannel = channel<HTMLCanvasElement>()

/** Whether the space bar is held (temporary hand tool). */
export const keyState = { space: false }

/**
 * The teacher camera's live feed, published by the camera widget so the
 * lesson recorder can composite it picture-in-picture. Null whenever the
 * camera is off, starting, errored or closed — the recorder only ever
 * draws a feed the teacher already switched on, and never requests the
 * camera itself. `mirror`/`shape` mirror the widget's current frame so
 * the recording matches what the teacher sees.
 */
export interface CameraFeed {
  video: HTMLVideoElement
  mirror: boolean
  shape: 'rect' | 'circle'
}

export const cameraChannel = channel<CameraFeed | null>()

/**
 * Anchored timer/stopwatch snapshots published by the timer widget on
 * state changes only, so the lesson recorder can burn the badge into the
 * composite frame. Null per kind whenever that timer is idle, reset or
 * closed — the recorder derives each frame's exact value from the anchor.
 */
export const timerChannel = channel<TimerOverlayStates>()

/**
 * Landed spinner/picker results published by those widgets (final choice
 * only, never the rolling intermediates), so the lesson recorder can
 * burn the winning name into the composite frame for a limited window.
 * One slot per widget; the recorder shows the newest fresh one. A slot
 * is cleared when its widget's result is cleared (new spin, reset,
 * segment edit) but not when the panel closes — the result's own expiry
 * bounds it, and closing the panel to reveal the board must not erase
 * the name from the recording.
 */
export const resultChannel = channel<ResultOverlayStates>()

/** Publish (or clear, with null) one widget's result slot. */
export function publishResult(kind: ResultKind, state: ResultOverlayState | null): void {
  resultChannel.emit({ ...(resultChannel.last ?? EMPTY_RESULT_STATES), [kind]: state })
}

/**
 * The calculator's last finished equation, published when "=" lands so
 * the lesson recorder can burn it into the composite frame for a limited
 * window. Cleared the moment the teacher edits the expression (typing,
 * backspace, clear, history recall) or a computation errors — a stale
 * equation must not linger — but not when the panel closes: the
 * calculation's own expiry bounds it, and closing the panel to reveal
 * the board must not erase it from the recording.
 */
export const calcChannel = channel<CalcOverlayState | null>()

/** Publish (or clear, with null) the calculator's finished equation. */
export function publishCalc(state: CalcOverlayState | null): void {
  calcChannel.emit(state)
}

/**
 * The balance scale's current reading, republished on every change to
 * the pans so the lesson recorder can burn the equation into the
 * composite frame for a limited window after the last change. Null
 * whenever the totals are hidden for the guessing exercise (the
 * recording must never leak the answer), the scale is empty, or no
 * reading was ever published — but not cleared when the panel closes:
 * the reading's own expiry bounds it, and closing the panel to reveal
 * the board must not erase it from the recording.
 */
export const balanceChannel = channel<BalanceOverlayState | null>()

/** Publish (or clear, with null) the balance scale's reading. */
export function publishBalance(state: BalanceOverlayState | null): void {
  balanceChannel.emit(state)
}

/**
 * The fractions widget's current reading, republished on every change
 * so the lesson recorder can burn it into the composite frame for a
 * limited window after the last change. Null whenever the answer is
 * hidden for guessing practice (the recording must never leak it, not
 * even through a worked operation result) or no reading was ever
 * published — but not cleared when the panel closes: the reading's own
 * expiry bounds it, and closing the panel to reveal the board must not
 * erase it from the recording.
 */
export const fractionChannel = channel<FractionOverlayState | null>()

/** Publish (or clear, with null) the fractions widget's reading. */
export function publishFraction(state: FractionOverlayState | null): void {
  fractionChannel.emit(state)
}

/**
 * The place-value widget's current reading, republished on every
 * change so the lesson recorder can burn it into the composite frame
 * for a limited window after the last change. Null whenever the
 * answer is hidden for guessing practice (the recording must never
 * leak the number) or no reading was ever published — but not cleared
 * when the panel closes: the reading's own expiry bounds it, and
 * closing the panel to reveal the board must not erase it from the
 * recording.
 */
export const placeValueChannel = channel<PlaceValueOverlayState | null>()

/** Publish (or clear, with null) the place-value widget's reading. */
export function publishPlaceValue(state: PlaceValueOverlayState | null): void {
  placeValueChannel.emit(state)
}

/**
 * The statistics widget's current summary, republished on every
 * change so the lesson recorder can burn it into the composite frame
 * for a limited window after the last change. Null whenever the data
 * set is empty (no reading to show; clearing withdraws the badge at
 * once) or no summary was ever published — but not cleared when the
 * panel closes: the reading's own expiry bounds it, and closing the
 * panel to reveal the board must not erase it from the recording.
 * Statistics has no hide-the-answer exercise, so nothing is ever
 * withheld.
 */
export const statisticsChannel = channel<StatisticsOverlayState | null>()

/** Publish (or clear, with null) the statistics widget's summary. */
export function publishStatistics(state: StatisticsOverlayState | null): void {
  statisticsChannel.emit(state)
}

/**
 * The teaching clock's current reading, republished on every change
 * so the lesson recorder can burn it into the composite frame for a
 * limited window after the last change. Null whenever the digital
 * reading is hidden for "what time is it?" practice (the recording
 * must never leak the answer — the random-time button hides as it
 * rolls, so it publishes null too) or no reading was ever published
 * — but not cleared when the panel closes: a shown reading's own
 * expiry bounds it, and a hidden one has already published null, so
 * closing the panel mid-exercise leaks nothing.
 */
export const clockChannel = channel<ClockOverlayState | null>()

/** Publish (or clear, with null) the teaching clock's reading. */
export function publishClock(state: ClockOverlayState | null): void {
  clockChannel.emit(state)
}
