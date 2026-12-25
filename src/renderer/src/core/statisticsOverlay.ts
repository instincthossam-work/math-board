/**
 * Statistics reading badge inside the lesson recording.
 *
 * The statistics widget is DOM, so until now the summary the class was
 * watching ("count 6 · mean 5.5 · median 5 · mode 5 · range 5") and its
 * frequency chart never appeared in the recorded file — the same gap
 * the camera PiP, timer, result, calculator, balance, fraction and
 * place-value badges closed (the teaching clock followed, with its
 * hide-the-reading exercise respected). This module is
 * the pure half: the widget publishes the current summary on every
 * change and the recorder burns it into the composite frame for a
 * limited window after the last change, then lets it fade out so it
 * is not burned into the rest of the lesson. While the teacher keeps
 * typing values, adding or removing chips, each change republishes,
 * so the badge tracks the widget live; fifteen seconds after the
 * last change it is gone.
 *
 * Unlike the balance, fraction and place-value widgets, statistics
 * has no hide-the-answer exercise — the data and its measures are on
 * show the whole time — so there is nothing to withhold. An empty
 * data set publishes null (like an empty balance scale, there is no
 * reading to show), so clearing the widget withdraws a fresh badge
 * at once. Closing the panel does not withdraw a fresh reading (as
 * with the other reading badges): the teacher often closes the panel
 * to reveal the board, and the expiry bounds how long it can linger.
 * The teacher can switch the badge off entirely from the recorder.
 *
 * The label carries the measure names in the interface language
 * (the widget passes its localised labels, as it already does for
 * "place result on page"), so an Arabic lesson records Arabic
 * measures; the result badge's measured-text pill already handles
 * Arabic labels. Pill geometry is shared with the result badge
 * (resultBadgeMetrics / resultBadgeRect): same dark pill, same
 * stacking away from the corner past the camera PiP, timer, result,
 * calculator, balance, fraction and place-value boxes instead of
 * covering any of them.
 */

import { PIP_CORNERS, type PipCorner } from './pip'
import { modeHasBoard, type RecordMode } from './recorder'
import {
  chartModel,
  formatNumber,
  MAX_VALUES,
  normalizeValue,
  summarize,
  type SummaryLabels
} from './statistics'

/** Localised measure names for the badge label, from the widget. */
export interface StatisticsLabels extends SummaryLabels {
  count: string
}

/** One bar of the mini frequency-chart glyph: height 0..1, mode flag. */
export interface StatisticsGlyphBar {
  height: number
  isMode: boolean
}

/**
 * One published statistics reading. `publishedAt` is on the
 * performance.now() clock; `label` is the ready-to-draw text —
 * "count 6 · mean 5.5 · median 5 · mode 5 · range 5" with the
 * caller's localised measure names (the data list itself is left
 * out: up to thirty values would swamp the pill, and the measures
 * are the reading). `bars` is the frequency chart reduced for the
 * glyph, mode bars flagged as in the widget.
 */
export interface StatisticsOverlayState {
  values: number[]
  count: number
  mean: number
  median: number
  modes: number[]
  range: number
  bars: StatisticsGlyphBar[]
  label: string
  publishedAt: number
}

/** How long a reading stays burned in after the last change. */
export const STATISTICS_VISIBLE_MS = 15000

/** The badge fades out over this tail of the visible window. */
export const STATISTICS_FADE_MS = 1500

/** Most bars the glyph draws; wider charts aggregate into buckets. */
export const STATISTICS_GLYPH_MAX_BARS = 12

export interface StatisticsOverlayPrefs {
  /** On by default; only ever draws inside a reading's window. */
  enabled: boolean
  corner: PipCorner
}

/**
 * Top-left by default, sharing the balance, fraction and place-value
 * badges' "reading" corner: the timer defaults top-right, the
 * calculator bottom-left and the result badge (and camera PiP)
 * bottom-right, and every corner already has a default tenant.
 * Reading badges are rarely fresh in the same fifteen seconds (a
 * lesson works one widget at a time), and when they are, the
 * stacking in resultBadgeRect keeps them off each other.
 */
export const DEFAULT_STATISTICS_OVERLAY_PREFS: StatisticsOverlayPrefs = {
  enabled: true,
  corner: 'topLeft'
}

/** Tolerate anything found in storage; unknown values fall back to defaults. */
export function sanitizeStatisticsOverlayPrefs(raw: unknown): StatisticsOverlayPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_STATISTICS_OVERLAY_PREFS }
  const r = raw as Record<string, unknown>
  return {
    enabled:
      typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_STATISTICS_OVERLAY_PREFS.enabled,
    corner: PIP_CORNERS.includes(r.corner as PipCorner)
      ? (r.corner as PipCorner)
      : DEFAULT_STATISTICS_OVERLAY_PREFS.corner
  }
}

/**
 * Reduce frequency bars to at most `maxBars` glyph bars. Narrow
 * charts pass through untouched; wider ones aggregate consecutive
 * bars into buckets keeping the tallest height (and the mode flag if
 * any bar in the bucket is a mode), so the glyph stays honest about
 * the shape instead of dropping values.
 */
export function glyphBars(
  bars: readonly StatisticsGlyphBar[],
  maxBars: number = STATISTICS_GLYPH_MAX_BARS
): StatisticsGlyphBar[] {
  if (bars.length <= maxBars) return bars.map((bar) => ({ ...bar }))
  const buckets: StatisticsGlyphBar[] = []
  for (let i = 0; i < maxBars; i++) {
    const from = Math.floor((i * bars.length) / maxBars)
    const to = Math.floor(((i + 1) * bars.length) / maxBars)
    const slice = bars.slice(from, Math.max(to, from + 1))
    buckets.push({
      height: Math.max(...slice.map((bar) => bar.height)),
      isMode: slice.some((bar) => bar.isMode)
    })
  }
  return buckets
}

/**
 * Build a publishable reading, or null when there is nothing the
 * recording may show: an empty data set (no reading — clearing the
 * widget withdraws the badge), or values outside the widget's own
 * range (defensive; the widget normalises on entry, so anything
 * unnormalised, non-finite or past the value cap is junk and must
 * never burn "NaN" into a lesson).
 */
export function makeStatisticsState(
  values: readonly number[],
  labels: StatisticsLabels,
  now: number
): StatisticsOverlayState | null {
  if (values.length === 0 || values.length > MAX_VALUES) return null
  if (values.some((value) => !Number.isFinite(value) || normalizeValue(value) !== value)) {
    return null
  }
  const summary = summarize(values)
  if (!summary) return null
  const modeText =
    summary.modes.length > 0 ? summary.modes.map(formatNumber).join(', ') : labels.noMode
  const label = [
    `${labels.count} ${summary.count}`,
    `${labels.mean} ${formatNumber(summary.mean)}`,
    `${labels.median} ${formatNumber(summary.median)}`,
    `${labels.mode} ${modeText}`,
    `${labels.range} ${formatNumber(summary.range)}`
  ].join(' · ')
  return {
    values: [...values],
    count: summary.count,
    mean: summary.mean,
    median: summary.median,
    modes: [...summary.modes],
    range: summary.range,
    bars: glyphBars(
      chartModel(values).bars.map((bar) => ({ height: bar.height, isMode: bar.isMode }))
    ),
    label,
    publishedAt: now
  }
}

/** Inside its visible window? A backwards clock reads as just-published. */
export function statisticsStateVisible(
  state: StatisticsOverlayState | null,
  now: number
): boolean {
  if (!state) return false
  return now - state.publishedAt < STATISTICS_VISIBLE_MS
}

/**
 * The one rule for statistics-in-recording: badge enabled, the mode
 * actually records the board (audio-only has no frame), and a reading
 * is fresh now.
 */
export function statisticsOverlayVisible(
  prefs: StatisticsOverlayPrefs,
  mode: RecordMode,
  state: StatisticsOverlayState | null,
  now: number
): boolean {
  return prefs.enabled && modeHasBoard(mode) && statisticsStateVisible(state, now)
}

/**
 * Badge opacity at `now`: fully opaque until the fade tail, then linear
 * to zero exactly when the window closes. 0 outside the window.
 */
export function statisticsOverlayAlpha(state: StatisticsOverlayState, now: number): number {
  const age = now - state.publishedAt
  if (age >= STATISTICS_VISIBLE_MS) return 0
  const remaining = STATISTICS_VISIBLE_MS - age
  if (remaining >= STATISTICS_FADE_MS) return 1
  return Math.max(0, remaining / STATISTICS_FADE_MS)
}
