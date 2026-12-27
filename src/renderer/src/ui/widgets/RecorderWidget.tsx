import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { pendingRecording, type PendingRecordingData } from '../../core/pendingRecording'
import { AlarmClock, Blocks, Calculator, ChartColumn, ChartPie, Circle, Pause, Play, Save, Scale, Shuffle, Square, Timer, Trash2, Video, VideoOff } from 'lucide-react'
import {
  classifyRecordError,
  clockElapsed,
  clockPause,
  clockResume,
  clockStart,
  compositeSize,
  EMPTY_CLOCK,
  estimatedBytesPerMinute,
  formatBytes,
  formatDuration,
  micConstraints,
  modeHasBoard,
  modeHasMic,
  pickRecorderFormat,
  RECORD_MODES,
  recorderBitrates,
  recorderTransition,
  recordingFileName,
  recordLimitState,
  sanitizeRecorderPrefs,
  type RecordClock,
  type RecordErrorKind,
  type RecorderFormat,
  type RecorderPrefs,
  type RecordMode,
  type RecordStatus
} from '../../core/recorder'
import { coverCrop, type CameraSize } from '../../core/camera'
import {
  pipActive,
  pipRect,
  PIP_CORNERS,
  PIP_SIZES,
  sanitizePipPrefs,
  type PipCorner,
  type PipPrefs
} from '../../core/pip'
import {
  EMPTY_TIMER_STATES,
  formatTimerBadge,
  pickTimerOverlay,
  sanitizeTimerOverlayPrefs,
  timerBadgeRect,
  timerEffectivePhase,
  timerOverlayVisible,
  timerProgress,
  type TimerOverlayPrefs
} from '../../core/timerOverlay'
import {
  EMPTY_RESULT_STATES,
  pickResultOverlay,
  resultBadgeMetrics,
  resultBadgeRect,
  resultOverlayAlpha,
  resultOverlayVisible,
  sanitizeResultOverlayPrefs,
  type ResultOverlayPrefs
} from '../../core/resultOverlay'
import {
  calcOverlayAlpha,
  calcOverlayVisible,
  calcStateVisible,
  sanitizeCalcOverlayPrefs,
  type CalcOverlayPrefs
} from '../../core/calcOverlay'
import {
  balanceOverlayAlpha,
  balanceOverlayVisible,
  balanceStateVisible,
  sanitizeBalanceOverlayPrefs,
  type BalanceOverlayPrefs
} from '../../core/balanceOverlay'
import {
  fractionOverlayAlpha,
  fractionOverlayVisible,
  fractionStateVisible,
  sanitizeFractionOverlayPrefs,
  type FractionOverlayPrefs
} from '../../core/fractionOverlay'
import {
  placeValueOverlayAlpha,
  placeValueOverlayVisible,
  placeValueStateVisible,
  sanitizePlaceValueOverlayPrefs,
  type PlaceValueOverlayPrefs
} from '../../core/placeValueOverlay'
import {
  sanitizeStatisticsOverlayPrefs,
  statisticsOverlayAlpha,
  statisticsOverlayVisible,
  statisticsStateVisible,
  type StatisticsOverlayPrefs
} from '../../core/statisticsOverlay'
import {
  clockOverlayAlpha,
  clockOverlayVisible,
  clockStateVisible,
  sanitizeClockOverlayPrefs,
  type ClockOverlayPrefs
} from '../../core/clockOverlay'
import { t as tNow, useT } from '../../i18n'
import { api } from '../../platform'
import { useDoc } from '../../state/doc'
import { useUi } from '../../state/ui'
import { balanceChannel, calcChannel, cameraChannel, fractionChannel, overlayChannel, clockChannel, placeValueChannel, renderChannel, resultChannel, statisticsChannel, timerChannel, type CameraFeed } from '../canvas/bus'
import { Button, cx } from '../primitives'

const PREFS_KEY = 'teachboard.recorderPrefs'
const PIP_PREFS_KEY = 'teachboard.pipPrefs'
const TIMER_PREFS_KEY = 'teachboard.timerOverlayPrefs'
const RESULT_PREFS_KEY = 'teachboard.resultOverlayPrefs'
const CALC_PREFS_KEY = 'teachboard.calcOverlayPrefs'
const BALANCE_PREFS_KEY = 'teachboard.balanceOverlayPrefs'
const FRACTION_PREFS_KEY = 'teachboard.fractionOverlayPrefs'
const PLACE_VALUE_PREFS_KEY = 'teachboard.placeValueOverlayPrefs'
const STATISTICS_PREFS_KEY = 'teachboard.statisticsOverlayPrefs'
const CLOCK_PREFS_KEY = 'teachboard.clockOverlayPrefs'

function loadTimerPrefs(): TimerOverlayPrefs {
  try {
    return sanitizeTimerOverlayPrefs(JSON.parse(localStorage.getItem(TIMER_PREFS_KEY) ?? 'null'))
  } catch {
    return sanitizeTimerOverlayPrefs(null)
  }
}

function saveTimerPrefs(prefs: TimerOverlayPrefs): void {
  try {
    localStorage.setItem(TIMER_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage may be unavailable; preferences are a nicety, not state.
  }
}

function loadResultPrefs(): ResultOverlayPrefs {
  try {
    return sanitizeResultOverlayPrefs(JSON.parse(localStorage.getItem(RESULT_PREFS_KEY) ?? 'null'))
  } catch {
    return sanitizeResultOverlayPrefs(null)
  }
}

function saveResultPrefs(prefs: ResultOverlayPrefs): void {
  try {
    localStorage.setItem(RESULT_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage may be unavailable; preferences are a nicety, not state.
  }
}

function loadCalcPrefs(): CalcOverlayPrefs {
  try {
    return sanitizeCalcOverlayPrefs(JSON.parse(localStorage.getItem(CALC_PREFS_KEY) ?? 'null'))
  } catch {
    return sanitizeCalcOverlayPrefs(null)
  }
}

function saveCalcPrefs(prefs: CalcOverlayPrefs): void {
  try {
    localStorage.setItem(CALC_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage may be unavailable; preferences are a nicety, not state.
  }
}

function loadBalancePrefs(): BalanceOverlayPrefs {
  try {
    return sanitizeBalanceOverlayPrefs(JSON.parse(localStorage.getItem(BALANCE_PREFS_KEY) ?? 'null'))
  } catch {
    return sanitizeBalanceOverlayPrefs(null)
  }
}

function saveBalancePrefs(prefs: BalanceOverlayPrefs): void {
  try {
    localStorage.setItem(BALANCE_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage may be unavailable; preferences are a nicety, not state.
  }
}

function loadFractionPrefs(): FractionOverlayPrefs {
  try {
    return sanitizeFractionOverlayPrefs(JSON.parse(localStorage.getItem(FRACTION_PREFS_KEY) ?? 'null'))
  } catch {
    return sanitizeFractionOverlayPrefs(null)
  }
}

function saveFractionPrefs(prefs: FractionOverlayPrefs): void {
  try {
    localStorage.setItem(FRACTION_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage may be unavailable; preferences are a nicety, not state.
  }
}

function loadPlaceValuePrefs(): PlaceValueOverlayPrefs {
  try {
    return sanitizePlaceValueOverlayPrefs(JSON.parse(localStorage.getItem(PLACE_VALUE_PREFS_KEY) ?? 'null'))
  } catch {
    return sanitizePlaceValueOverlayPrefs(null)
  }
}

function savePlaceValuePrefs(prefs: PlaceValueOverlayPrefs): void {
  try {
    localStorage.setItem(PLACE_VALUE_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage may be unavailable; preferences are a nicety, not state.
  }
}

function loadStatisticsPrefs(): StatisticsOverlayPrefs {
  try {
    return sanitizeStatisticsOverlayPrefs(JSON.parse(localStorage.getItem(STATISTICS_PREFS_KEY) ?? 'null'))
  } catch {
    return sanitizeStatisticsOverlayPrefs(null)
  }
}

function saveStatisticsPrefs(prefs: StatisticsOverlayPrefs): void {
  try {
    localStorage.setItem(STATISTICS_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage may be unavailable; preferences are a nicety, not state.
  }
}

function loadClockPrefs(): ClockOverlayPrefs {
  try {
    return sanitizeClockOverlayPrefs(JSON.parse(localStorage.getItem(CLOCK_PREFS_KEY) ?? 'null'))
  } catch {
    return sanitizeClockOverlayPrefs(null)
  }
}

function saveClockPrefs(prefs: ClockOverlayPrefs): void {
  try {
    localStorage.setItem(CLOCK_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage may be unavailable; preferences are a nicety, not state.
  }
}

function loadPipPrefs(): PipPrefs {
  try {
    return sanitizePipPrefs(JSON.parse(localStorage.getItem(PIP_PREFS_KEY) ?? 'null'))
  } catch {
    return sanitizePipPrefs(null)
  }
}

function savePipPrefs(prefs: PipPrefs): void {
  try {
    localStorage.setItem(PIP_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage may be unavailable; preferences are a nicety, not state.
  }
}

/** A feed counts as live only with real frames and a live video track. */
function feedIsLive(feed: CameraFeed | null | undefined): feed is CameraFeed {
  if (!feed) return false
  const { video } = feed
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return false
  const stream = video.srcObject as MediaStream | null
  const track = stream?.getVideoTracks?.()[0]
  return !track || track.readyState === 'live'
}

/**
 * Draw the teacher camera into the composite frame, clipped to a rounded
 * rect (or circle, matching the camera widget's shape), cover-cropped and
 * mirrored exactly as the teacher sees it, with a light border so it reads
 * over any board colour. Any failure is swallowed: PiP must never break
 * the recording itself.
 */
function drawPip(
  ctx: CanvasRenderingContext2D,
  frameW: number,
  frameH: number,
  prefs: PipPrefs
): { x: number; y: number; w: number; h: number } | null {
  try {
    const feed = cameraChannel.last
    if (!feedIsLive(feed)) return null
    const rect = pipRect(frameW, frameH, prefs.corner, prefs.size, feed.shape)
    if (!rect) return null
    const { video } = feed
    const crop = coverCrop(video.videoWidth, video.videoHeight, rect.w, rect.h)
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius)
    ctx.clip()
    if (feed.mirror) {
      ctx.translate(rect.x * 2 + rect.w, 0)
      ctx.scale(-1, 1)
    }
    ctx.drawImage(video, crop.x, crop.y, crop.w, crop.h, rect.x, rect.y, rect.w, rect.h)
    ctx.restore()
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius)
    ctx.lineWidth = Math.max(2, Math.round(frameW / 640))
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'
    ctx.stroke()
    ctx.restore()
    return rect
  } catch {
    // Board-only frame this tick; the next one retries.
    return null
  }
}

/**
 * Burn the lesson timer / stopwatch badge into the composite frame: a
 * dark pill with a progress ring (countdown) or dot (stopwatch), pause
 * bars while paused, and a red pill once time is up. The value comes
 * from the timer widget's anchored snapshot, so it matches the widget
 * exactly. Any failure is swallowed: the badge must never break the
 * recording itself.
 */
function drawTimerBadge(
  ctx: CanvasRenderingContext2D,
  frameW: number,
  frameH: number,
  prefs: TimerOverlayPrefs,
  avoid: { x: number; y: number; w: number; h: number } | null
): { x: number; y: number; w: number; h: number } | null {
  try {
    const now = performance.now()
    const state = pickTimerOverlay(timerChannel.last ?? EMPTY_TIMER_STATES, now)
    if (!state) return null
    const phase = timerEffectivePhase(state, now)
    const text = formatTimerBadge(state, now)
    const rect = timerBadgeRect(frameW, frameH, prefs.corner, text.length, avoid)
    if (!rect) return null
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius)
    ctx.fillStyle = phase === 'done' ? 'rgba(185,28,28,0.92)' : 'rgba(16,18,22,0.82)'
    ctx.fill()
    ctx.lineWidth = Math.max(1.5, Math.round(frameW / 960))
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'
    ctx.stroke()
    const cx = rect.x + rect.h * 0.62
    const cy = rect.y + rect.h / 2
    const ringR = rect.h * 0.3
    const progress = timerProgress(state, now)
    if (progress !== null) {
      ctx.beginPath()
      ctx.arc(cx, cy, ringR, 0, Math.PI * 2)
      ctx.lineWidth = Math.max(2, rect.h * 0.07)
      ctx.strokeStyle = 'rgba(255,255,255,0.3)'
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(cx, cy, ringR, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2)
      ctx.strokeStyle = '#ffffff'
      ctx.stroke()
    } else {
      ctx.beginPath()
      ctx.arc(cx, cy, ringR * 0.45, 0, Math.PI * 2)
      ctx.fillStyle = '#ffffff'
      ctx.fill()
    }
    if (phase === 'paused') {
      const barW = Math.max(2, rect.h * 0.08)
      const barH = rect.h * 0.34
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(cx - barW * 1.4, cy - barH / 2, barW, barH)
      ctx.fillRect(cx + barW * 0.4, cy - barH / 2, barW, barH)
    }
    ctx.font = `600 ${rect.fontPx}px system-ui, sans-serif`
    ctx.textBaseline = 'middle'
    ctx.fillStyle = phase === 'paused' ? 'rgba(255,255,255,0.75)' : '#ffffff'
    ctx.fillText(text, rect.x + rect.h * 1.08, cy + 1)
    ctx.restore()
    return rect
  } catch {
    // Board-only frame this tick; the next one retries.
    return null
  }
}

/**
 * Burn the landed spinner/picker result into the composite frame: a dark
 * pill with the winning segment's colour dot (neutral for the picker)
 * and the name, fading out at the end of its visible window. The label
 * is measured at the badge font so Arabic names get an exact pill, and
 * ellipsised if a small frame cannot hold it. Any failure is swallowed:
 * the badge must never break the recording itself.
 */
function drawResultBadge(
  ctx: CanvasRenderingContext2D,
  frameW: number,
  frameH: number,
  prefs: ResultOverlayPrefs,
  avoid: ReadonlyArray<{ x: number; y: number; w: number; h: number } | null>
): { x: number; y: number; w: number; h: number } | null {
  try {
    const now = performance.now()
    const state = pickResultOverlay(resultChannel.last ?? EMPTY_RESULT_STATES, now)
    if (!state) return null
    const metrics = resultBadgeMetrics(frameW, frameH)
    if (!metrics) return null
    ctx.save()
    ctx.font = `600 ${metrics.fontPx}px system-ui, sans-serif`
    let label = state.label
    while (label.length > 1 && ctx.measureText(label).width > metrics.maxTextW) {
      label = `${label.slice(0, -2).trimEnd()}…`
    }
    const rect = resultBadgeRect(frameW, frameH, prefs.corner, ctx.measureText(label).width, avoid)
    if (!rect) {
      ctx.restore()
      return null
    }
    ctx.globalAlpha = resultOverlayAlpha(state, now)
    ctx.beginPath()
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius)
    ctx.fillStyle = 'rgba(16,18,22,0.82)'
    ctx.fill()
    ctx.lineWidth = Math.max(1.5, Math.round(frameW / 960))
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'
    ctx.stroke()
    const cy = rect.y + rect.h / 2
    ctx.beginPath()
    ctx.arc(rect.x + rect.h * 0.48, cy, rect.h * 0.17, 0, Math.PI * 2)
    ctx.fillStyle = state.color ?? '#ffffff'
    ctx.fill()
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#ffffff'
    ctx.fillText(label, rect.x + rect.h * 0.9, cy + 1)
    ctx.restore()
    return rect
  } catch {
    // Board-only frame this tick; the next one retries.
    return null
  }
}

/**
 * Burn the calculator's finished equation into the composite frame: the
 * same dark pill as the result badge, with an "=" mark and the equation
 * measured at the badge font and ellipsised if a small frame cannot hold
 * it, fading out at the end of its visible window. Any failure is
 * swallowed: the badge must never break the recording itself.
 */
function drawCalcBadge(
  ctx: CanvasRenderingContext2D,
  frameW: number,
  frameH: number,
  prefs: CalcOverlayPrefs,
  avoid: ReadonlyArray<{ x: number; y: number; w: number; h: number } | null>
): { x: number; y: number; w: number; h: number } | null {
  try {
    const now = performance.now()
    const state = calcChannel.last ?? null
    if (!calcStateVisible(state, now) || !state) return null
    const metrics = resultBadgeMetrics(frameW, frameH)
    if (!metrics) return null
    ctx.save()
    ctx.font = `600 ${metrics.fontPx}px system-ui, sans-serif`
    let label = state.label
    while (label.length > 1 && ctx.measureText(label).width > metrics.maxTextW) {
      label = `${label.slice(0, -2).trimEnd()}…`
    }
    const rect = resultBadgeRect(frameW, frameH, prefs.corner, ctx.measureText(label).width, avoid)
    if (!rect) {
      ctx.restore()
      return null
    }
    ctx.globalAlpha = calcOverlayAlpha(state, now)
    ctx.beginPath()
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius)
    ctx.fillStyle = 'rgba(16,18,22,0.82)'
    ctx.fill()
    ctx.lineWidth = Math.max(1.5, Math.round(frameW / 960))
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'
    ctx.stroke()
    const cy = rect.y + rect.h / 2
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#ffffff'
    ctx.fillText('=', rect.x + rect.h * 0.34, cy + 1)
    ctx.fillText(label, rect.x + rect.h * 0.9, cy + 1)
    ctx.restore()
    return rect
  } catch {
    // Board-only frame this tick; the next one retries.
    return null
  }
}

/**
 * Burn the balance scale's reading into the composite frame: the same
 * dark pill as the result badge, with a small scale glyph (beam, post
 * and two pans, tilted toward the heavier side) and the equation
 * measured at the badge font, fading out at the end of its visible
 * window. Nothing is drawn while the totals are hidden — the widget
 * publishes null then, so the guessing exercise's answer cannot leak
 * into the recording. Any failure is swallowed: the badge must never
 * break the recording itself.
 */
function drawBalanceBadge(
  ctx: CanvasRenderingContext2D,
  frameW: number,
  frameH: number,
  prefs: BalanceOverlayPrefs,
  avoid: ReadonlyArray<{ x: number; y: number; w: number; h: number } | null>
): { x: number; y: number; w: number; h: number } | null {
  try {
    const now = performance.now()
    const state = balanceChannel.last ?? null
    if (!balanceStateVisible(state, now) || !state) return null
    const metrics = resultBadgeMetrics(frameW, frameH)
    if (!metrics) return null
    ctx.save()
    ctx.font = `600 ${metrics.fontPx}px system-ui, sans-serif`
    let label = state.label
    while (label.length > 1 && ctx.measureText(label).width > metrics.maxTextW) {
      label = `${label.slice(0, -2).trimEnd()}…`
    }
    const rect = resultBadgeRect(frameW, frameH, prefs.corner, ctx.measureText(label).width, avoid)
    if (!rect) {
      ctx.restore()
      return null
    }
    ctx.globalAlpha = balanceOverlayAlpha(state, now)
    ctx.beginPath()
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius)
    ctx.fillStyle = 'rgba(16,18,22,0.82)'
    ctx.fill()
    ctx.lineWidth = Math.max(1.5, Math.round(frameW / 960))
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'
    ctx.stroke()
    const cy = rect.y + rect.h / 2
    // Mini scale glyph centred where the other badges put their mark:
    // a beam tilted toward the heavier pan, a centre post, two pans.
    const gx = rect.x + rect.h * 0.45
    const halfBeam = rect.h * 0.3
    const tilt = state.balanced ? 0 : rect.h * 0.07 * (state.sign === '<' ? 1 : -1)
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = Math.max(1.5, rect.h * 0.05)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(gx - halfBeam, cy - rect.h * 0.16 - tilt)
    ctx.lineTo(gx + halfBeam, cy - rect.h * 0.16 + tilt)
    ctx.moveTo(gx, cy - rect.h * 0.16)
    ctx.lineTo(gx, cy + rect.h * 0.22)
    ctx.moveTo(gx - rect.h * 0.14, cy + rect.h * 0.22)
    ctx.lineTo(gx + rect.h * 0.14, cy + rect.h * 0.22)
    ctx.stroke()
    for (const side of [-1, 1]) {
      const px = gx + side * halfBeam
      const py = cy - rect.h * 0.16 + side * tilt
      ctx.beginPath()
      ctx.moveTo(px, py)
      ctx.lineTo(px - rect.h * 0.11, py + rect.h * 0.16)
      ctx.moveTo(px, py)
      ctx.lineTo(px + rect.h * 0.11, py + rect.h * 0.16)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(px, py + rect.h * 0.16, rect.h * 0.11, 0, Math.PI)
      ctx.stroke()
    }
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#ffffff'
    ctx.fillText(label, rect.x + rect.h * 0.9, cy + 1)
    ctx.restore()
    return rect
  } catch {
    // Board-only frame this tick; the next one retries.
    return null
  }
}

/**
 * Burn the fractions widget's reading into the composite frame: the
 * same dark pill as the result badge, with a mini pie glyph shaded to
 * the same proportion (from 12 o'clock clockwise, as in the widget)
 * and the reading measured at the badge font, fading out at the end of
 * its visible window. Nothing is drawn while the answer is hidden —
 * the widget publishes null then, so the guessing exercise's answer
 * cannot leak into the recording. Any failure is swallowed: the badge
 * must never break the recording itself.
 */
function drawFractionBadge(
  ctx: CanvasRenderingContext2D,
  frameW: number,
  frameH: number,
  prefs: FractionOverlayPrefs,
  avoid: ReadonlyArray<{ x: number; y: number; w: number; h: number } | null>
): { x: number; y: number; w: number; h: number } | null {
  try {
    const now = performance.now()
    const state = fractionChannel.last ?? null
    if (!fractionStateVisible(state, now) || !state) return null
    const metrics = resultBadgeMetrics(frameW, frameH)
    if (!metrics) return null
    ctx.save()
    ctx.font = `600 ${metrics.fontPx}px system-ui, sans-serif`
    let label = state.label
    while (label.length > 1 && ctx.measureText(label).width > metrics.maxTextW) {
      label = `${label.slice(0, -2).trimEnd()}…`
    }
    const rect = resultBadgeRect(frameW, frameH, prefs.corner, ctx.measureText(label).width, avoid)
    if (!rect) {
      ctx.restore()
      return null
    }
    ctx.globalAlpha = fractionOverlayAlpha(state, now)
    ctx.beginPath()
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius)
    ctx.fillStyle = 'rgba(16,18,22,0.82)'
    ctx.fill()
    ctx.lineWidth = Math.max(1.5, Math.round(frameW / 960))
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'
    ctx.stroke()
    const cy = rect.y + rect.h / 2
    // Mini pie glyph centred where the other badges put their mark:
    // shaded wedge from 12 o'clock clockwise, matching the widget.
    const gx = rect.x + rect.h * 0.45
    const pieR = rect.h * 0.3
    if (state.shaded > 0) {
      ctx.beginPath()
      ctx.moveTo(gx, cy)
      ctx.arc(gx, cy, pieR, -Math.PI / 2, -Math.PI / 2 + state.shaded * Math.PI * 2)
      ctx.closePath()
      ctx.fillStyle = '#ffffff'
      ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(gx, cy, pieR, 0, Math.PI * 2)
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = Math.max(1.5, rect.h * 0.05)
    ctx.stroke()
    // Part dividers, so the denominator reads at a glance.
    ctx.lineWidth = Math.max(1, rect.h * 0.03)
    ctx.strokeStyle = 'rgba(16,18,22,0.55)'
    for (let part = 0; part < state.fraction.den; part++) {
      const angle = -Math.PI / 2 + (part / state.fraction.den) * Math.PI * 2
      ctx.beginPath()
      ctx.moveTo(gx, cy)
      ctx.lineTo(gx + Math.cos(angle) * pieR, cy + Math.sin(angle) * pieR)
      ctx.stroke()
    }
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#ffffff'
    ctx.fillText(label, rect.x + rect.h * 0.9, cy + 1)
    ctx.restore()
    return rect
  } catch {
    // Board-only frame this tick; the next one retries.
    return null
  }
}

/**
 * Burn the place-value widget's reading into the composite frame: the
 * same dark pill as the result badge, with a mini four-column block
 * glyph (column heights follow the block counts, thousands first) and
 * the reading measured at the badge font, fading out at the end of
 * its visible window. Nothing is drawn while the answer is hidden —
 * the widget publishes null then, so the guessing exercise's number
 * cannot leak into the recording. Any failure is swallowed: the
 * badge must never break the recording itself.
 */
function drawPlaceValueBadge(
  ctx: CanvasRenderingContext2D,
  frameW: number,
  frameH: number,
  prefs: PlaceValueOverlayPrefs,
  avoid: ReadonlyArray<{ x: number; y: number; w: number; h: number } | null>
): { x: number; y: number; w: number; h: number } | null {
  try {
    const now = performance.now()
    const state = placeValueChannel.last ?? null
    if (!placeValueStateVisible(state, now) || !state) return null
    const metrics = resultBadgeMetrics(frameW, frameH)
    if (!metrics) return null
    ctx.save()
    ctx.font = `600 ${metrics.fontPx}px system-ui, sans-serif`
    let label = state.label
    while (label.length > 1 && ctx.measureText(label).width > metrics.maxTextW) {
      label = `${label.slice(0, -2).trimEnd()}…`
    }
    const rect = resultBadgeRect(frameW, frameH, prefs.corner, ctx.measureText(label).width, avoid)
    if (!rect) {
      ctx.restore()
      return null
    }
    ctx.globalAlpha = placeValueOverlayAlpha(state, now)
    ctx.beginPath()
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius)
    ctx.fillStyle = 'rgba(16,18,22,0.82)'
    ctx.fill()
    ctx.lineWidth = Math.max(1.5, Math.round(frameW / 960))
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'
    ctx.stroke()
    const cy = rect.y + rect.h / 2
    // Mini block columns centred where the other badges put their
    // mark: four columns, thousands first, heights following the
    // counts (scaled to the tallest column, at least a full digit).
    const counts = [state.counts.thousands, state.counts.hundreds, state.counts.tens, state.counts.ones]
    const scale = Math.max(9, ...counts)
    const colW = rect.h * 0.11
    const gap = rect.h * 0.045
    const baseY = cy + rect.h * 0.26
    const maxH = rect.h * 0.52
    let gx = rect.x + rect.h * 0.45 - (colW * 4 + gap * 3) / 2
    ctx.fillStyle = '#ffffff'
    for (const count of counts) {
      if (count > 0) {
        const h = Math.max(rect.h * 0.06, (count / scale) * maxH)
        ctx.fillRect(gx, baseY - h, colW, h)
      }
      gx += colW + gap
    }
    ctx.fillRect(rect.x + rect.h * 0.45 - (colW * 4 + gap * 3) / 2, baseY, colW * 4 + gap * 3, Math.max(1.5, rect.h * 0.04))
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#ffffff'
    ctx.fillText(label, rect.x + rect.h * 0.9, cy + 1)
    ctx.restore()
    return rect
  } catch {
    // Board-only frame this tick; the next one retries.
    return null
  }
}

/**
 * Burn the statistics widget's summary into the composite frame: the
 * same dark pill as the result badge, with a mini frequency-chart
 * glyph (bar heights follow the counts, mode bars full white as in
 * the widget) and the localised measures measured at the badge font,
 * fading out at the end of its visible window. Nothing is drawn for
 * an empty data set — the widget publishes null then, so clearing it
 * withdraws the badge at once. Any failure is swallowed: the badge
 * must never break the recording itself.
 */
function drawStatisticsBadge(
  ctx: CanvasRenderingContext2D,
  frameW: number,
  frameH: number,
  prefs: StatisticsOverlayPrefs,
  avoid: ReadonlyArray<{ x: number; y: number; w: number; h: number } | null>
): { x: number; y: number; w: number; h: number } | null {
  try {
    const now = performance.now()
    const state = statisticsChannel.last ?? null
    if (!statisticsStateVisible(state, now) || !state) return null
    const metrics = resultBadgeMetrics(frameW, frameH)
    if (!metrics) return null
    ctx.save()
    ctx.font = `600 ${metrics.fontPx}px system-ui, sans-serif`
    let label = state.label
    while (label.length > 1 && ctx.measureText(label).width > metrics.maxTextW) {
      label = `${label.slice(0, -2).trimEnd()}…`
    }
    const rect = resultBadgeRect(frameW, frameH, prefs.corner, ctx.measureText(label).width, avoid)
    if (!rect) {
      ctx.restore()
      return null
    }
    ctx.globalAlpha = statisticsOverlayAlpha(state, now)
    ctx.beginPath()
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius)
    ctx.fillStyle = 'rgba(16,18,22,0.82)'
    ctx.fill()
    ctx.lineWidth = Math.max(1.5, Math.round(frameW / 960))
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'
    ctx.stroke()
    const cy = rect.y + rect.h / 2
    // Mini frequency bars centred where the other badges put their
    // mark: heights follow the counts, mode bars full white and the
    // rest dimmed, as in the widget's chart.
    const bars = state.bars
    const glyphW = rect.h * 0.62
    const slot = glyphW / Math.max(1, bars.length)
    const barW = Math.max(1.5, slot * 0.68)
    const baseY = cy + rect.h * 0.26
    const maxH = rect.h * 0.52
    let gx = rect.x + rect.h * 0.45 - glyphW / 2 + (slot - barW) / 2
    for (const bar of bars) {
      const h = Math.max(rect.h * 0.06, bar.height * maxH)
      ctx.fillStyle = bar.isMode ? '#ffffff' : 'rgba(255,255,255,0.45)'
      ctx.fillRect(gx, baseY - h, barW, h)
      gx += slot
    }
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(rect.x + rect.h * 0.45 - glyphW / 2, baseY, glyphW, Math.max(1.5, rect.h * 0.04))
    ctx.textBaseline = 'middle'
    ctx.fillText(label, rect.x + rect.h * 0.9, cy + 1)
    ctx.restore()
    return rect
  } catch {
    // Board-only frame this tick; the next one retries.
    return null
  }
}

/**
 * Burn the teaching clock's reading into the composite frame: the
 * same dark pill as the result badge, with a mini clock-face glyph
 * (rim, hour ticks and both hands at the published angles, as in
 * the widget) and the digital-plus-phrase reading measured at the
 * badge font, fading out at the end of its visible window. Nothing
 * is drawn while the reading is hidden for "what time is it?"
 * practice — the widget publishes null then, so neither the answer
 * nor the hand positions can leak into the recording. Any failure
 * is swallowed: the badge must never break the recording itself.
 */
function drawClockBadge(
  ctx: CanvasRenderingContext2D,
  frameW: number,
  frameH: number,
  prefs: ClockOverlayPrefs,
  avoid: ReadonlyArray<{ x: number; y: number; w: number; h: number } | null>
): { x: number; y: number; w: number; h: number } | null {
  try {
    const now = performance.now()
    const state = clockChannel.last ?? null
    if (!clockStateVisible(state, now) || !state) return null
    const metrics = resultBadgeMetrics(frameW, frameH)
    if (!metrics) return null
    ctx.save()
    ctx.font = `600 ${metrics.fontPx}px system-ui, sans-serif`
    let label = state.label
    while (label.length > 1 && ctx.measureText(label).width > metrics.maxTextW) {
      label = `${label.slice(0, -2).trimEnd()}…`
    }
    const rect = resultBadgeRect(frameW, frameH, prefs.corner, ctx.measureText(label).width, avoid)
    if (!rect) {
      ctx.restore()
      return null
    }
    ctx.globalAlpha = clockOverlayAlpha(state, now)
    ctx.beginPath()
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius)
    ctx.fillStyle = 'rgba(16,18,22,0.82)'
    ctx.fill()
    ctx.lineWidth = Math.max(1.5, Math.round(frameW / 960))
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'
    ctx.stroke()
    const cy = rect.y + rect.h / 2
    // Mini clock face centred where the other badges put their mark:
    // rim and hour ticks, short hour hand and long minute hand at the
    // published angles (radians clockwise from 12, as in the widget).
    const gx = rect.x + rect.h * 0.45
    const faceR = rect.h * 0.3
    ctx.beginPath()
    ctx.arc(gx, cy, faceR, 0, Math.PI * 2)
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = Math.max(1.5, rect.h * 0.05)
    ctx.stroke()
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'
    ctx.lineWidth = Math.max(1, rect.h * 0.03)
    for (let tick = 0; tick < 12; tick++) {
      const angle = (tick / 12) * Math.PI * 2
      ctx.beginPath()
      ctx.moveTo(gx + Math.sin(angle) * faceR * 0.82, cy - Math.cos(angle) * faceR * 0.82)
      ctx.lineTo(gx + Math.sin(angle) * faceR * 0.95, cy - Math.cos(angle) * faceR * 0.95)
      ctx.stroke()
    }
    ctx.strokeStyle = '#ffffff'
    ctx.lineCap = 'round'
    ctx.lineWidth = Math.max(2, rect.h * 0.07)
    ctx.beginPath()
    ctx.moveTo(gx, cy)
    ctx.lineTo(gx + Math.sin(state.hourAngle) * faceR * 0.52, cy - Math.cos(state.hourAngle) * faceR * 0.52)
    ctx.stroke()
    ctx.lineWidth = Math.max(1.5, rect.h * 0.045)
    ctx.beginPath()
    ctx.moveTo(gx, cy)
    ctx.lineTo(gx + Math.sin(state.minuteAngle) * faceR * 0.78, cy - Math.cos(state.minuteAngle) * faceR * 0.78)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(gx, cy, Math.max(1.5, rect.h * 0.045), 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.textBaseline = 'middle'
    ctx.fillText(label, rect.x + rect.h * 0.9, cy + 1)
    ctx.restore()
    return rect
  } catch {
    // Board-only frame this tick; the next one retries.
    return null
  }
}

function loadPrefs(): RecorderPrefs {
  try {
    return sanitizeRecorderPrefs(JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null'))
  } catch {
    return sanitizeRecorderPrefs(null)
  }
}

function savePrefs(prefs: RecorderPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage may be unavailable; preferences are a nicety, not state.
  }
}

interface RecordingResult extends PendingRecordingData {
  url: string
}

/** Ask where to save and write the file; safe to call after unmount. */
async function saveRecording(blob: Blob, extension: string, fileName = recordingFileName(useDoc.getState().doc.title, new Date(), extension)): Promise<boolean> {
  try {
    const path = api.saveRecordingBlob
      ? await api.saveRecordingBlob(blob, fileName)
      : await api.saveExport({
          bytes: new Uint8Array(await blob.arrayBuffer()),
          defaultName: fileName,
          filters: [{ name: tNow('recorder.filterName'), extensions: [extension] }]
        })
    if (path) useUi.getState().toast(tNow(api.isWeb ? 'web.recordingDownloadStarted' : 'recorder.saved'), 'success')
    return path !== null
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    useUi.getState().toast(tNow('recorder.saveFailed', { error: message }), 'error')
    return false
  }
}

/**
 * Lesson recorder: board + teacher voice, board only, or voice only.
 *
 * Privacy by construction: nothing records until Start is pressed, the
 * board is composited from our own base+overlay canvases (no screen
 * capture, other windows can never appear), the microphone is requested
 * only in mic modes, a red indicator shows while recording, and every
 * track stops on stop/close. Closing the panel mid-recording (or with an
 * unsaved result) finishes the file and asks where to save it instead of
 * silently throwing the lesson away. Chunks live in memory, so duration
 * and size limits stop the recording before it can exhaust RAM.
 */
export function RecorderWidget() {
  const t = useT()
  const [prefs, setPrefs] = useState<RecorderPrefs>(loadPrefs)
  const [status, setStatus] = useState<RecordStatus>('idle')
  const [showSetup, setShowSetup] = useState(true)
  const [pendingStart, setPendingStart] = useState(false)
  useEffect(() => { if (status === 'starting') setShowSetup(false) }, [status])
  const [error, setError] = useState<RecordErrorKind>('unknown')
  const [elapsedMs, setElapsedMs] = useState(0)
  const [bytes, setBytes] = useState(0)
  const [result, setResult] = useState<RecordingResult | null>(null)
  const pending = useSyncExternalStore(pendingRecording.subscribe, pendingRecording.getSnapshot)
  const webTokenRef = useRef<symbol | null>(null)
  const [pipPrefs, setPipPrefs] = useState<PipPrefs>(loadPipPrefs)
  const [cameraLive, setCameraLive] = useState(() => feedIsLive(cameraChannel.last))
  const [timerPrefs, setTimerPrefs] = useState<TimerOverlayPrefs>(loadTimerPrefs)
  const [timerLive, setTimerLive] = useState(
    () => pickTimerOverlay(timerChannel.last ?? EMPTY_TIMER_STATES, performance.now()) !== null
  )
  const [resultPrefs, setResultPrefs] = useState<ResultOverlayPrefs>(loadResultPrefs)
  const [resultLive, setResultLive] = useState(
    () => pickResultOverlay(resultChannel.last ?? EMPTY_RESULT_STATES, performance.now()) !== null
  )
  const [calcPrefs, setCalcPrefs] = useState<CalcOverlayPrefs>(loadCalcPrefs)
  const [calcLive, setCalcLive] = useState(() =>
    calcStateVisible(calcChannel.last ?? null, performance.now())
  )
  const [balancePrefs, setBalancePrefs] = useState<BalanceOverlayPrefs>(loadBalancePrefs)
  const [balanceLive, setBalanceLive] = useState(() =>
    balanceStateVisible(balanceChannel.last ?? null, performance.now())
  )
  const [fractionPrefs, setFractionPrefs] = useState<FractionOverlayPrefs>(loadFractionPrefs)
  const [fractionLive, setFractionLive] = useState(() =>
    fractionStateVisible(fractionChannel.last ?? null, performance.now())
  )
  const [placeValuePrefs, setPlaceValuePrefs] = useState<PlaceValueOverlayPrefs>(loadPlaceValuePrefs)
  const [placeValueLive, setPlaceValueLive] = useState(() =>
    placeValueStateVisible(placeValueChannel.last ?? null, performance.now())
  )
  const [statisticsPrefs, setStatisticsPrefs] = useState<StatisticsOverlayPrefs>(loadStatisticsPrefs)
  const [statisticsLive, setStatisticsLive] = useState(() =>
    statisticsStateVisible(statisticsChannel.last ?? null, performance.now())
  )
  const [clockPrefs, setClockPrefs] = useState<ClockOverlayPrefs>(loadClockPrefs)
  const [clockLive, setClockLive] = useState(() =>
    clockStateVisible(clockChannel.last ?? null, performance.now())
  )

  const statusRef = useRef<RecordStatus>('idle')
  const generationRef = useRef(0)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const bytesRef = useRef(0)
  const clockRef = useRef<RecordClock>(EMPTY_CLOCK)
  const formatRef = useRef<RecorderFormat | null>(null)
  const modeRef = useRef<RecordMode>(prefs.mode)
  const tracksRef = useRef<MediaStreamTrack[]>([])
  const rafRef = useRef(0)
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const warnedRef = useRef(false)
  const autoSaveRef = useRef(false)
  const resultRef = useRef<RecordingResult | null>(null)
  const savedRef = useRef(false)
  const pipPrefsRef = useRef(pipPrefs)
  pipPrefsRef.current = pipPrefs
  const timerPrefsRef = useRef(timerPrefs)
  timerPrefsRef.current = timerPrefs
  const resultPrefsRef = useRef(resultPrefs)
  resultPrefsRef.current = resultPrefs
  const calcPrefsRef = useRef(calcPrefs)
  calcPrefsRef.current = calcPrefs
  const balancePrefsRef = useRef(balancePrefs)
  balancePrefsRef.current = balancePrefs
  const fractionPrefsRef = useRef(fractionPrefs)
  fractionPrefsRef.current = fractionPrefs
  const placeValuePrefsRef = useRef(placeValuePrefs)
  placeValuePrefsRef.current = placeValuePrefs
  const statisticsPrefsRef = useRef(statisticsPrefs)
  statisticsPrefsRef.current = statisticsPrefs
  const clockPrefsRef = useRef(clockPrefs)
  clockPrefsRef.current = clockPrefs

  const updateTimerPrefs = useCallback((patch: Partial<TimerOverlayPrefs>) => {
    setTimerPrefs((p) => {
      const next = { ...p, ...patch }
      saveTimerPrefs(next)
      return next
    })
  }, [])

  // Track a timer starting/pausing/finishing so the badge controls and
  // note stay truthful (the interval also expires a finished badge).
  useEffect(() => {
    const check = () =>
      setTimerLive(pickTimerOverlay(timerChannel.last ?? EMPTY_TIMER_STATES, performance.now()) !== null)
    check()
    const off = timerChannel.on(check)
    const timer = setInterval(check, 1000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  const updateResultPrefs = useCallback((patch: Partial<ResultOverlayPrefs>) => {
    setResultPrefs((p) => {
      const next = { ...p, ...patch }
      saveResultPrefs(next)
      return next
    })
  }, [])

  // Track a result landing/expiring so the badge controls and note stay
  // truthful (the interval also expires a result whose window closes).
  useEffect(() => {
    const check = () =>
      setResultLive(pickResultOverlay(resultChannel.last ?? EMPTY_RESULT_STATES, performance.now()) !== null)
    check()
    const off = resultChannel.on(check)
    const timer = setInterval(check, 1000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  const updateCalcPrefs = useCallback((patch: Partial<CalcOverlayPrefs>) => {
    setCalcPrefs((p) => {
      const next = { ...p, ...patch }
      saveCalcPrefs(next)
      return next
    })
  }, [])

  // Track a calculation landing/expiring so the badge controls and note
  // stay truthful (the interval also expires a calculation whose window
  // closes).
  useEffect(() => {
    const check = () => setCalcLive(calcStateVisible(calcChannel.last ?? null, performance.now()))
    check()
    const off = calcChannel.on(check)
    const timer = setInterval(check, 1000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  const updateBalancePrefs = useCallback((patch: Partial<BalanceOverlayPrefs>) => {
    setBalancePrefs((p) => {
      const next = { ...p, ...patch }
      saveBalancePrefs(next)
      return next
    })
  }, [])

  // Track a balance reading landing/expiring (or being withdrawn when
  // the totals are hidden) so the badge controls and note stay truthful.
  useEffect(() => {
    const check = () => setBalanceLive(balanceStateVisible(balanceChannel.last ?? null, performance.now()))
    check()
    const off = balanceChannel.on(check)
    const timer = setInterval(check, 1000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  const updateFractionPrefs = useCallback((patch: Partial<FractionOverlayPrefs>) => {
    setFractionPrefs((p) => {
      const next = { ...p, ...patch }
      saveFractionPrefs(next)
      return next
    })
  }, [])

  // Track a fraction reading landing/expiring (or being withdrawn when
  // the answer is hidden) so the badge controls and note stay truthful.
  useEffect(() => {
    const check = () => setFractionLive(fractionStateVisible(fractionChannel.last ?? null, performance.now()))
    check()
    const off = fractionChannel.on(check)
    const timer = setInterval(check, 1000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  const updatePlaceValuePrefs = useCallback((patch: Partial<PlaceValueOverlayPrefs>) => {
    setPlaceValuePrefs((p) => {
      const next = { ...p, ...patch }
      savePlaceValuePrefs(next)
      return next
    })
  }, [])

  // Track a place-value reading landing/expiring (or being withdrawn
  // when the answer is hidden) so the badge controls and note stay
  // truthful.
  useEffect(() => {
    const check = () =>
      setPlaceValueLive(placeValueStateVisible(placeValueChannel.last ?? null, performance.now()))
    check()
    const off = placeValueChannel.on(check)
    const timer = setInterval(check, 1000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  const updateStatisticsPrefs = useCallback((patch: Partial<StatisticsOverlayPrefs>) => {
    setStatisticsPrefs((p) => {
      const next = { ...p, ...patch }
      saveStatisticsPrefs(next)
      return next
    })
  }, [])

  // Track a statistics summary landing/expiring (or being withdrawn
  // when the data set is cleared) so the badge controls and note
  // stay truthful.
  useEffect(() => {
    const check = () =>
      setStatisticsLive(statisticsStateVisible(statisticsChannel.last ?? null, performance.now()))
    check()
    const off = statisticsChannel.on(check)
    const timer = setInterval(check, 1000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  const updateClockPrefs = useCallback((patch: Partial<ClockOverlayPrefs>) => {
    setClockPrefs((p) => {
      const next = { ...p, ...patch }
      saveClockPrefs(next)
      return next
    })
  }, [])

  // Track a clock reading landing/expiring (or being withdrawn when
  // the reading is hidden) so the badge controls and note stay
  // truthful.
  useEffect(() => {
    const check = () => setClockLive(clockStateVisible(clockChannel.last ?? null, performance.now()))
    check()
    const off = clockChannel.on(check)
    const timer = setInterval(check, 1000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  const updatePipPrefs = useCallback((patch: Partial<PipPrefs>) => {
    setPipPrefs((p) => {
      const next = { ...p, ...patch }
      savePipPrefs(next)
      return next
    })
  }, [])

  // Track the teacher camera coming and going (widget opened/closed,
  // stopped, unplugged) so the PiP controls and indicator stay truthful.
  useEffect(() => {
    const check = () => setCameraLive(feedIsLive(cameraChannel.last))
    check()
    const off = cameraChannel.on(check)
    const timer = setInterval(check, 1000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  const setStatusBoth = useCallback((next: RecordStatus) => {
    statusRef.current = next
    setStatus(next)
  }, [])

  const transition = useCallback(
    (event: Parameters<typeof recorderTransition>[1]) => {
      setStatusBoth(recorderTransition(statusRef.current, event))
    },
    [setStatusBoth]
  )

  const stopTracks = useCallback(() => {
    tracksRef.current.forEach((track) => track.stop())
    tracksRef.current = []
    cancelAnimationFrame(rafRef.current)
    if (tickRef.current) clearInterval(tickRef.current)
    tickRef.current = null
  }, [])

  const clearResult = useCallback(() => {
    if (resultRef.current) URL.revokeObjectURL(resultRef.current.url)
    resultRef.current = null
    savedRef.current = false
    setResult(null)
  }, [])

  // If the widget was dismissed while finishing (or a previous download failed),
  // reopening it restores the original pending Blob. Preview URLs are per mount.
  useEffect(() => {
    if (!api.isWeb || !pending.result || resultRef.current || !['idle','done'].includes(statusRef.current)) return
    const next = { ...pending.result, url: URL.createObjectURL(pending.result.blob) }
    resultRef.current = next
    setResult(next)
    setElapsedMs(next.durationMs)
    setBytes(next.blob.size)
    setStatusBoth('done')
  }, [pending.result, setStatusBoth])

  /** Recorder finished: assemble the blob, release hardware, present/save. */
  const finalize = useCallback(() => {
    if (!recorderRef.current) return // onerror and onstop may both arrive
    const format = formatRef.current
    const blob = new Blob(chunksRef.current, { type: format?.mimeType.split(';')[0] ?? 'video/webm' })
    chunksRef.current = []
    recorderRef.current = null
    stopTracks()
    const durationMs = clockElapsed(clockRef.current, performance.now())
    clockRef.current = EMPTY_CLOCK
    if (blob.size === 0) {
      if (api.isWeb) pendingRecording.abort(webTokenRef.current)
      setError('unknown')
      setStatusBoth('error')
      return
    }
    const extension = format?.extension ?? 'webm'
    const data: PendingRecordingData = { blob, extension, mode: modeRef.current, durationMs,
      fileName: recordingFileName(useDoc.getState().doc.title, new Date(), extension) }
    if (api.isWeb) pendingRecording.complete(webTokenRef.current, data)
    if (autoSaveRef.current) {
      autoSaveRef.current = false
      if (api.isWeb) useUi.getState().toast(tNow('web.recordingRetained'), 'info')
      else void saveRecording(blob, extension, data.fileName)
      return
    }
    const next: RecordingResult = { ...data, url: URL.createObjectURL(blob) }
    resultRef.current = next
    savedRef.current = false
    setResult(next)
    setElapsedMs(durationMs)
    setBytes(blob.size)
    // Direct set, not the 'finished' transition: finalize also runs from
    // the recorder error path, where status is still 'recording'.
    setStatusBoth('done')
  }, [stopTracks, setStatusBoth])

  const stop = useCallback(() => {
    const recorder = recorderRef.current
    if (!recorder || (statusRef.current !== 'recording' && statusRef.current !== 'paused')) return
    transition('stop')
    if (api.isWeb) pendingRecording.finishing(webTokenRef.current)
    try {
      recorder.stop()
    } catch {
      finalize()
    }
  }, [finalize, transition])

  const checkLimits = useCallback(() => {
    const elapsed = clockElapsed(clockRef.current, performance.now())
    const state = recordLimitState(elapsed, bytesRef.current)
    if (state === 'stop') {
      useUi.getState().toast(tNow('recorder.limitStopped'), 'info')
      stop()
    } else if (state === 'warn' && !warnedRef.current) {
      warnedRef.current = true
      useUi.getState().toast(tNow('recorder.limitWarn'), 'info')
    }
  }, [stop])

  const start = useCallback(async () => {
    if (!['idle', 'done', 'error'].includes(statusRef.current)) return
    if (api.isWeb) {
      const token = pendingRecording.begin()
      if (!token) return // never overwrite an unsaved or finishing video
      webTokenRef.current = token
    }
    const mode = prefs.mode
    modeRef.current = mode
    clearResult()
    setElapsedMs(0)
    setBytes(0)
    bytesRef.current = 0
    chunksRef.current = []
    warnedRef.current = false
    autoSaveRef.current = false
    transition('start')
    const generation = ++generationRef.current

    const fail = (kind: RecordErrorKind) => {
      if (api.isWeb) pendingRecording.abort(webTokenRef.current)
      stopTracks()
      recorderRef.current = null
      setError(kind)
      setStatusBoth('error')
    }

    if (typeof MediaRecorder === 'undefined') return fail('unsupported')
    const format = pickRecorderFormat(mode, (mime) => MediaRecorder.isTypeSupported(mime))
    if (!format) return fail('unsupported')
    formatRef.current = format

    const tracks: MediaStreamTrack[] = []
    let boardW = 0
    let boardH = 0

    if (modeHasBoard(mode)) {
      const base = renderChannel.last
      if (!base || base.width === 0 || typeof base.captureStream !== 'function') return fail('noBoard')
      const size = compositeSize(base.width, base.height)
      boardW = size.w
      boardH = size.h
      const composite = document.createElement('canvas')
      composite.width = size.w
      composite.height = size.h
      const ctx = composite.getContext('2d')
      if (!ctx) return fail('unsupported')
      const workspace = getComputedStyle(document.documentElement).getPropertyValue('--c-workspace').trim() || '#e8eaed'
      let lastDraw = 0
      const draw = (now: number) => {
        if (generation !== generationRef.current) return
        if (now - lastDraw >= 33) {
          lastDraw = now
          ctx.fillStyle = workspace
          ctx.fillRect(0, 0, size.w, size.h)
          const liveBase = renderChannel.last
          if (liveBase && liveBase.width > 0) ctx.drawImage(liveBase, 0, 0, size.w, size.h)
          const overlay = overlayChannel.last
          if (overlay && overlay.width > 0) ctx.drawImage(overlay, 0, 0, size.w, size.h)
          // Picture-in-picture: only a camera the teacher already switched
          // on, only when opted in, only in board modes. Read live each
          // frame so toggling/corner/size/camera-off apply mid-recording.
          let pipBox: { x: number; y: number; w: number; h: number } | null = null
          if (pipActive(pipPrefsRef.current, mode, feedIsLive(cameraChannel.last))) {
            pipBox = drawPip(ctx, size.w, size.h, pipPrefsRef.current)
          }
          // Timer badge: only while a timer is actually live, read each
          // frame so start/pause/reset/toggle apply mid-recording. It
          // stacks beside the camera PiP instead of covering it.
          let timerBox: { x: number; y: number; w: number; h: number } | null = null
          if (
            timerOverlayVisible(
              timerPrefsRef.current,
              mode,
              timerChannel.last ?? EMPTY_TIMER_STATES,
              performance.now()
            )
          ) {
            timerBox = drawTimerBadge(ctx, size.w, size.h, timerPrefsRef.current, pipBox)
          }
          // Result badge: only inside a landed result's visible window,
          // read each frame so a spin/pick, its expiry and the toggle
          // apply mid-recording. It stacks clear of the camera PiP and
          // the timer badge instead of covering either.
          let resultBox: { x: number; y: number; w: number; h: number } | null = null
          if (
            resultOverlayVisible(
              resultPrefsRef.current,
              mode,
              resultChannel.last ?? EMPTY_RESULT_STATES,
              performance.now()
            )
          ) {
            resultBox = drawResultBadge(ctx, size.w, size.h, resultPrefsRef.current, [pipBox, timerBox])
          }
          // Calculator badge: only inside a finished equation's visible
          // window, read each frame so "=", typing the next expression,
          // expiry and the toggle apply mid-recording. It stacks clear
          // of the camera PiP, the timer badge and the result badge
          // instead of covering any of them.
          let calcBox: { x: number; y: number; w: number; h: number } | null = null
          if (
            calcOverlayVisible(
              calcPrefsRef.current,
              mode,
              calcChannel.last ?? null,
              performance.now()
            )
          ) {
            calcBox = drawCalcBadge(ctx, size.w, size.h, calcPrefsRef.current, [pipBox, timerBox, resultBox])
          }
          // Balance badge: only inside a fresh reading's visible window,
          // read each frame so adding/removing weights, hiding the
          // totals, expiry and the toggle apply mid-recording. It stacks
          // clear of the camera PiP, timer, result and calculator badges
          // instead of covering any of them.
          let balanceBox: { x: number; y: number; w: number; h: number } | null = null
          if (
            balanceOverlayVisible(
              balancePrefsRef.current,
              mode,
              balanceChannel.last ?? null,
              performance.now()
            )
          ) {
            balanceBox = drawBalanceBadge(ctx, size.w, size.h, balancePrefsRef.current, [
              pipBox,
              timerBox,
              resultBox,
              calcBox
            ])
          }
          // Fraction badge: only inside a fresh reading's visible
          // window, read each frame so shading, hiding the answer,
          // expiry and the toggle apply mid-recording. It stacks clear
          // of the camera PiP, timer, result, calculator and balance
          // badges instead of covering any of them.
          let fractionBox: { x: number; y: number; w: number; h: number } | null = null
          if (
            fractionOverlayVisible(
              fractionPrefsRef.current,
              mode,
              fractionChannel.last ?? null,
              performance.now()
            )
          ) {
            fractionBox = drawFractionBadge(ctx, size.w, size.h, fractionPrefsRef.current, [
              pipBox,
              timerBox,
              resultBox,
              calcBox,
              balanceBox
            ])
          }
          // Place-value badge: only inside a fresh reading's visible
          // window, read each frame so adding blocks, hiding the
          // answer, expiry and the toggle apply mid-recording. It
          // stacks clear of the camera PiP, timer, result, calculator,
          // balance and fraction badges instead of covering any of
          // them.
          let placeValueBox: { x: number; y: number; w: number; h: number } | null = null
          if (
            placeValueOverlayVisible(
              placeValuePrefsRef.current,
              mode,
              placeValueChannel.last ?? null,
              performance.now()
            )
          ) {
            placeValueBox = drawPlaceValueBadge(ctx, size.w, size.h, placeValuePrefsRef.current, [
              pipBox,
              timerBox,
              resultBox,
              calcBox,
              balanceBox,
              fractionBox
            ])
          }
          // Statistics badge: only inside a fresh summary's visible
          // window, read each frame so editing the data, clearing it,
          // expiry and the toggle apply mid-recording. It stacks clear
          // of the camera PiP, timer, result, calculator, balance,
          // fraction and place-value badges instead of covering any
          // of them.
          let statisticsBox: { x: number; y: number; w: number; h: number } | null = null
          if (
            statisticsOverlayVisible(
              statisticsPrefsRef.current,
              mode,
              statisticsChannel.last ?? null,
              performance.now()
            )
          ) {
            statisticsBox = drawStatisticsBadge(ctx, size.w, size.h, statisticsPrefsRef.current, [
              pipBox,
              timerBox,
              resultBox,
              calcBox,
              balanceBox,
              fractionBox,
              placeValueBox
            ])
          }
          // Clock badge: only inside a fresh shown reading's visible
          // window, read each frame so dragging a hand, hiding the
          // reading for practice, expiry and the toggle apply
          // mid-recording. It stacks clear of the camera PiP, timer,
          // result, calculator, balance, fraction, place-value and
          // statistics badges instead of covering any of them.
          if (
            clockOverlayVisible(clockPrefsRef.current, mode, clockChannel.last ?? null, performance.now())
          ) {
            drawClockBadge(ctx, size.w, size.h, clockPrefsRef.current, [
              pipBox,
              timerBox,
              resultBox,
              calcBox,
              balanceBox,
              fractionBox,
              placeValueBox,
              statisticsBox
            ])
          }
        }
        rafRef.current = requestAnimationFrame(draw)
      }
      draw(performance.now())
      tracks.push(...composite.captureStream(30).getVideoTracks())
    }

    if (modeHasMic(mode)) {
      if (!navigator.mediaDevices?.getUserMedia) {
        tracks.forEach((track) => track.stop())
        return fail('unsupported')
      }
      try {
        const mic = await navigator.mediaDevices.getUserMedia(micConstraints())
        if (generation !== generationRef.current) {
          // Panel closed while waiting for permission: never start.
          mic.getTracks().forEach((track) => track.stop())
          tracks.forEach((track) => track.stop())
          return
        }
        const micTrack = mic.getAudioTracks()[0]
        micTrack?.addEventListener('ended', () => {
          if (generation !== generationRef.current) return
          if (statusRef.current === 'recording' || statusRef.current === 'paused') {
            useUi.getState().toast(tNow('recorder.micEnded'), 'info')
            stop()
          }
        })
        tracks.push(...mic.getAudioTracks())
      } catch (err) {
        tracks.forEach((track) => track.stop())
        if (generation !== generationRef.current) return
        return fail(classifyRecordError(err))
      }
    }

    tracksRef.current = tracks
    let recorder: MediaRecorder
    try {
      recorder = new MediaRecorder(new MediaStream(tracks), {
        mimeType: format.mimeType,
        ...recorderBitrates(mode, boardW, boardH)
      })
    } catch (err) {
      return fail(classifyRecordError(err))
    }
    recorderRef.current = recorder
    recorder.ondataavailable = (event) => {
      if (event.data.size === 0) return
      chunksRef.current.push(event.data)
      bytesRef.current += event.data.size
      setBytes(bytesRef.current)
      checkLimits()
    }
    recorder.onstop = () => finalize()
    recorder.onerror = () => {
      // Keep whatever was captured; only a total failure is an error.
      if (bytesRef.current > 0) finalize()
      else fail('unknown')
    }
    clockRef.current = clockStart(performance.now())
    tickRef.current = setInterval(() => {
      setElapsedMs(clockElapsed(clockRef.current, performance.now()))
      if (statusRef.current === 'recording') checkLimits()
    }, 250)
    try { recorder.start(1000) } catch (err) { return fail(classifyRecordError(err)) }
    transition('started')
  }, [prefs.mode, clearResult, transition, stopTracks, setStatusBoth, checkLimits, finalize, stop])

  // Fold setup before measuring the board capture dimensions. Wait for the
  // renderer's ResizeObserver to update the stage, without starting media
  // from anything other than the explicit Start/Again button.
  const queueStart = () => {
    if (api.isWeb && pendingRecording.getSnapshot().phase !== 'idle') return
    setShowSetup(false)
    setPendingStart(true)
  }
  useEffect(() => {
    if (!pendingStart) return
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        setPendingStart(false)
        void start().catch(err => {
          if (api.isWeb) pendingRecording.abort(webTokenRef.current)
          stopTracks()
          recorderRef.current = null
          setError(classifyRecordError(err))
          setStatusBoth('error')
        })
      })
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [pendingStart, start, stopTracks, setStatusBoth])

  const pause = useCallback(() => {
    if (statusRef.current !== 'recording') return
    try {
      recorderRef.current?.pause()
    } catch {
      return
    }
    clockRef.current = clockPause(clockRef.current, performance.now())
    transition('pause')
  }, [transition])

  const resume = useCallback(() => {
    if (statusRef.current !== 'paused') return
    try {
      recorderRef.current?.resume()
    } catch {
      return
    }
    clockRef.current = clockResume(clockRef.current, performance.now())
    transition('resume')
  }, [transition])

  const discard = useCallback(() => {
    if (api.isWeb) {
      const held = pendingRecording.getSnapshot().result
      if (held && !pendingRecording.discard(held)) return
    }
    clearResult()
    setElapsedMs(0)
    setBytes(0)
    transition('discard')
    useUi.getState().toast(tNow('recorder.discarded'), 'info')
  }, [clearResult, transition])

  // Closing the panel never leaves hardware running and never silently
  // drops a lesson: an active recording is finished and offered for save,
  // as is an unsaved result.
  useEffect(() => {
    return () => {
      generationRef.current++
      const recorder = recorderRef.current
      if (api.isWeb && statusRef.current === 'starting' && !recorder) pendingRecording.abort(webTokenRef.current)
      if (api.isWeb && recorder && statusRef.current === 'stopping') {
        autoSaveRef.current = true
        pendingRecording.finishing(webTokenRef.current)
        stopTracks()
      } else if (recorder && (statusRef.current === 'recording' || statusRef.current === 'paused')) {
        autoSaveRef.current = true
        if (api.isWeb) pendingRecording.finishing(webTokenRef.current)
        try {
          recorder.stop()
        } catch {
          finalize()
        }
        tracksRef.current.forEach((track) => track.stop())
        cancelAnimationFrame(rafRef.current)
        if (tickRef.current) clearInterval(tickRef.current)
      } else if (resultRef.current && !savedRef.current) {
        if (api.isWeb) {
          if (pendingRecording.hasUnsaved()) useUi.getState().toast(tNow('web.recordingRetained'), 'info')
        } else void saveRecording(resultRef.current.blob, resultRef.current.extension, resultRef.current.fileName)
        URL.revokeObjectURL(resultRef.current.url)
        resultRef.current = null
      } else {
        stopTracks()
        if (resultRef.current) URL.revokeObjectURL(resultRef.current.url)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const webAwaiting = api.isWeb && status === 'idle' && pending.phase !== 'idle' && !pending.result
  const busy = pendingStart || webAwaiting || status === 'starting' || status === 'recording' || status === 'paused' || status === 'stopping'
  const board = renderChannel.last
  const estimate = formatBytes(estimatedBytesPerMinute(prefs.mode, board?.width ?? 1920, board?.height ?? 1080) * 10)

  return (
    <div className="recorder" data-record-status={status} data-records-board={modeHasBoard(prefs.mode)}>
      <Button small variant="ghost" className="recorder__setup-toggle" aria-expanded={showSetup} aria-controls="recorder-configuration" onClick={() => setShowSetup(v => !v)}>
        {t('chrome.settings')}
      </Button>
      <div className="recorder__configuration" id="recorder-configuration" hidden={!showSetup}>
      <label className="recorder__mode">
        <span>{t('recorder.mode')}</span>
        <select
          className="select select--wide"
          value={prefs.mode}
          disabled={busy}
          onChange={(e) => {
            const next = { mode: e.target.value as RecordMode }
            setPrefs(next)
            savePrefs(next)
          }}
        >
          {RECORD_MODES.map((mode) => (
            <option key={mode} value={mode}>
              {t(`recorder.mode.${mode}`)}
            </option>
          ))}
        </select>
      </label>

      {modeHasBoard(prefs.mode) && (
        <div className="recorder__pip">
          <button
            type="button"
            className={cx('recorder__pip-toggle', pipPrefs.enabled && 'is-active')}
            aria-pressed={pipPrefs.enabled}
            onClick={() => updatePipPrefs({ enabled: !pipPrefs.enabled })}
          >
            {pipPrefs.enabled ? <Video size={15} /> : <VideoOff size={15} />}
            {t('recorder.pip')}
          </button>
          {pipPrefs.enabled && (
            <div className="recorder__pip-options">
              <label className="recorder__pip-field">
                <span>{t('recorder.pip.corner')}</span>
                <select
                  className="select"
                  value={pipPrefs.corner}
                  onChange={(e) => updatePipPrefs({ corner: e.target.value as PipCorner })}
                >
                  {PIP_CORNERS.map((corner) => (
                    <option key={corner} value={corner}>
                      {t(`recorder.pip.corner.${corner}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="recorder__pip-field">
                <span>{t('recorder.pip.size')}</span>
                <select
                  className="select"
                  value={pipPrefs.size}
                  onChange={(e) => updatePipPrefs({ size: e.target.value as CameraSize })}
                >
                  {PIP_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {t(`camera.size.${size}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <p className={cx('recorder__pip-note', cameraLive && pipPrefs.enabled && 'is-live')} role="status">
            {pipPrefs.enabled
              ? cameraLive
                ? t(
                    status === 'recording' || status === 'paused'
                      ? 'recorder.pip.inRecording'
                      : 'recorder.pip.cameraLive'
                  )
                : t('recorder.pip.cameraOff')
              : t('recorder.pip.hint')}
          </p>
        </div>
      )}

      {modeHasBoard(prefs.mode) && (
        <div className="recorder__pip">
          <button
            type="button"
            className={cx('recorder__pip-toggle', timerPrefs.enabled && 'is-active')}
            aria-pressed={timerPrefs.enabled}
            onClick={() => updateTimerPrefs({ enabled: !timerPrefs.enabled })}
          >
            <Timer size={15} />
            {t('recorder.timer')}
          </button>
          {timerPrefs.enabled && (
            <div className="recorder__pip-options">
              <label className="recorder__pip-field">
                <span>{t('recorder.pip.corner')}</span>
                <select
                  className="select"
                  value={timerPrefs.corner}
                  onChange={(e) => updateTimerPrefs({ corner: e.target.value as PipCorner })}
                >
                  {PIP_CORNERS.map((corner) => (
                    <option key={corner} value={corner}>
                      {t(`recorder.pip.corner.${corner}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <p className={cx('recorder__pip-note', timerLive && timerPrefs.enabled && 'is-live')} role="status">
            {timerPrefs.enabled
              ? timerLive
                ? t(
                    status === 'recording' || status === 'paused'
                      ? 'recorder.timer.inRecording'
                      : 'recorder.timer.active'
                  )
                : t('recorder.timer.none')
              : t('recorder.timer.hint')}
          </p>
        </div>
      )}

      {modeHasBoard(prefs.mode) && (
        <div className="recorder__pip">
          <button
            type="button"
            className={cx('recorder__pip-toggle', resultPrefs.enabled && 'is-active')}
            aria-pressed={resultPrefs.enabled}
            onClick={() => updateResultPrefs({ enabled: !resultPrefs.enabled })}
          >
            <Shuffle size={15} />
            {t('recorder.result')}
          </button>
          {resultPrefs.enabled && (
            <div className="recorder__pip-options">
              <label className="recorder__pip-field">
                <span>{t('recorder.pip.corner')}</span>
                <select
                  className="select"
                  value={resultPrefs.corner}
                  onChange={(e) => updateResultPrefs({ corner: e.target.value as PipCorner })}
                >
                  {PIP_CORNERS.map((corner) => (
                    <option key={corner} value={corner}>
                      {t(`recorder.pip.corner.${corner}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <p className={cx('recorder__pip-note', resultLive && resultPrefs.enabled && 'is-live')} role="status">
            {resultPrefs.enabled
              ? resultLive
                ? t(
                    status === 'recording' || status === 'paused'
                      ? 'recorder.result.inRecording'
                      : 'recorder.result.active'
                  )
                : t('recorder.result.none')
              : t('recorder.result.hint')}
          </p>
        </div>
      )}

      {modeHasBoard(prefs.mode) && (
        <div className="recorder__pip">
          <button
            type="button"
            className={cx('recorder__pip-toggle', calcPrefs.enabled && 'is-active')}
            aria-pressed={calcPrefs.enabled}
            onClick={() => updateCalcPrefs({ enabled: !calcPrefs.enabled })}
          >
            <Calculator size={15} />
            {t('recorder.calc')}
          </button>
          {calcPrefs.enabled && (
            <div className="recorder__pip-options">
              <label className="recorder__pip-field">
                <span>{t('recorder.pip.corner')}</span>
                <select
                  className="select"
                  value={calcPrefs.corner}
                  onChange={(e) => updateCalcPrefs({ corner: e.target.value as PipCorner })}
                >
                  {PIP_CORNERS.map((corner) => (
                    <option key={corner} value={corner}>
                      {t(`recorder.pip.corner.${corner}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <p className={cx('recorder__pip-note', calcLive && calcPrefs.enabled && 'is-live')} role="status">
            {calcPrefs.enabled
              ? calcLive
                ? t(
                    status === 'recording' || status === 'paused'
                      ? 'recorder.calc.inRecording'
                      : 'recorder.calc.active'
                  )
                : t('recorder.calc.none')
              : t('recorder.calc.hint')}
          </p>
        </div>
      )}

      {modeHasBoard(prefs.mode) && (
        <div className="recorder__pip">
          <button
            type="button"
            className={cx('recorder__pip-toggle', balancePrefs.enabled && 'is-active')}
            aria-pressed={balancePrefs.enabled}
            onClick={() => updateBalancePrefs({ enabled: !balancePrefs.enabled })}
          >
            <Scale size={15} />
            {t('recorder.balance')}
          </button>
          {balancePrefs.enabled && (
            <div className="recorder__pip-options">
              <label className="recorder__pip-field">
                <span>{t('recorder.pip.corner')}</span>
                <select
                  className="select"
                  value={balancePrefs.corner}
                  onChange={(e) => updateBalancePrefs({ corner: e.target.value as PipCorner })}
                >
                  {PIP_CORNERS.map((corner) => (
                    <option key={corner} value={corner}>
                      {t(`recorder.pip.corner.${corner}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <p className={cx('recorder__pip-note', balanceLive && balancePrefs.enabled && 'is-live')} role="status">
            {balancePrefs.enabled
              ? balanceLive
                ? t(
                    status === 'recording' || status === 'paused'
                      ? 'recorder.balance.inRecording'
                      : 'recorder.balance.active'
                  )
                : t('recorder.balance.none')
              : t('recorder.balance.hint')}
          </p>
        </div>
      )}

      {modeHasBoard(prefs.mode) && (
        <div className="recorder__pip">
          <button
            type="button"
            className={cx('recorder__pip-toggle', fractionPrefs.enabled && 'is-active')}
            aria-pressed={fractionPrefs.enabled}
            onClick={() => updateFractionPrefs({ enabled: !fractionPrefs.enabled })}
          >
            <ChartPie size={15} />
            {t('recorder.fraction')}
          </button>
          {fractionPrefs.enabled && (
            <div className="recorder__pip-options">
              <label className="recorder__pip-field">
                <span>{t('recorder.pip.corner')}</span>
                <select
                  className="select"
                  value={fractionPrefs.corner}
                  onChange={(e) => updateFractionPrefs({ corner: e.target.value as PipCorner })}
                >
                  {PIP_CORNERS.map((corner) => (
                    <option key={corner} value={corner}>
                      {t(`recorder.pip.corner.${corner}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <p className={cx('recorder__pip-note', fractionLive && fractionPrefs.enabled && 'is-live')} role="status">
            {fractionPrefs.enabled
              ? fractionLive
                ? t(
                    status === 'recording' || status === 'paused'
                      ? 'recorder.fraction.inRecording'
                      : 'recorder.fraction.active'
                  )
                : t('recorder.fraction.none')
              : t('recorder.fraction.hint')}
          </p>
        </div>
      )}

      {modeHasBoard(prefs.mode) && (
        <div className="recorder__pip">
          <button
            type="button"
            className={cx('recorder__pip-toggle', placeValuePrefs.enabled && 'is-active')}
            aria-pressed={placeValuePrefs.enabled}
            onClick={() => updatePlaceValuePrefs({ enabled: !placeValuePrefs.enabled })}
          >
            <Blocks size={15} />
            {t('recorder.placeValue')}
          </button>
          {placeValuePrefs.enabled && (
            <div className="recorder__pip-options">
              <label className="recorder__pip-field">
                <span>{t('recorder.pip.corner')}</span>
                <select
                  className="select"
                  value={placeValuePrefs.corner}
                  onChange={(e) => updatePlaceValuePrefs({ corner: e.target.value as PipCorner })}
                >
                  {PIP_CORNERS.map((corner) => (
                    <option key={corner} value={corner}>
                      {t(`recorder.pip.corner.${corner}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <p className={cx('recorder__pip-note', placeValueLive && placeValuePrefs.enabled && 'is-live')} role="status">
            {placeValuePrefs.enabled
              ? placeValueLive
                ? t(
                    status === 'recording' || status === 'paused'
                      ? 'recorder.placeValue.inRecording'
                      : 'recorder.placeValue.active'
                  )
                : t('recorder.placeValue.none')
              : t('recorder.placeValue.hint')}
          </p>
        </div>
      )}

      {modeHasBoard(prefs.mode) && (
        <div className="recorder__pip">
          <button
            type="button"
            className={cx('recorder__pip-toggle', statisticsPrefs.enabled && 'is-active')}
            aria-pressed={statisticsPrefs.enabled}
            onClick={() => updateStatisticsPrefs({ enabled: !statisticsPrefs.enabled })}
          >
            <ChartColumn size={15} />
            {t('recorder.statistics')}
          </button>
          {statisticsPrefs.enabled && (
            <div className="recorder__pip-options">
              <label className="recorder__pip-field">
                <span>{t('recorder.pip.corner')}</span>
                <select
                  className="select"
                  value={statisticsPrefs.corner}
                  onChange={(e) => updateStatisticsPrefs({ corner: e.target.value as PipCorner })}
                >
                  {PIP_CORNERS.map((corner) => (
                    <option key={corner} value={corner}>
                      {t(`recorder.pip.corner.${corner}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <p className={cx('recorder__pip-note', statisticsLive && statisticsPrefs.enabled && 'is-live')} role="status">
            {statisticsPrefs.enabled
              ? statisticsLive
                ? t(
                    status === 'recording' || status === 'paused'
                      ? 'recorder.statistics.inRecording'
                      : 'recorder.statistics.active'
                  )
                : t('recorder.statistics.none')
              : t('recorder.statistics.hint')}
          </p>
        </div>
      )}

      {modeHasBoard(prefs.mode) && (
        <div className="recorder__pip">
          <button
            type="button"
            className={cx('recorder__pip-toggle', clockPrefs.enabled && 'is-active')}
            aria-pressed={clockPrefs.enabled}
            onClick={() => updateClockPrefs({ enabled: !clockPrefs.enabled })}
          >
            <AlarmClock size={15} />
            {t('recorder.clock')}
          </button>
          {clockPrefs.enabled && (
            <div className="recorder__pip-options">
              <label className="recorder__pip-field">
                <span>{t('recorder.pip.corner')}</span>
                <select
                  className="select"
                  value={clockPrefs.corner}
                  onChange={(e) => updateClockPrefs({ corner: e.target.value as PipCorner })}
                >
                  {PIP_CORNERS.map((corner) => (
                    <option key={corner} value={corner}>
                      {t(`recorder.pip.corner.${corner}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <p className={cx('recorder__pip-note', clockLive && clockPrefs.enabled && 'is-live')} role="status">
            {clockPrefs.enabled
              ? clockLive
                ? t(
                    status === 'recording' || status === 'paused'
                      ? 'recorder.clock.inRecording'
                      : 'recorder.clock.active'
                  )
                : t('recorder.clock.none')
              : t('recorder.clock.hint')}
          </p>
        </div>
      )}

      </div>

      {(status === 'recording' || status === 'paused') && (
        <div className="recorder__status">
          <span className={cx('recorder__dot', status === 'paused' && 'recorder__dot--paused')} aria-hidden="true" />
          <span role="status">{t(status === 'recording' ? 'recorder.recording' : 'recorder.paused')}</span>
          <span className="recorder__counter">
            {t('recorder.counter', { time: formatDuration(elapsedMs), size: formatBytes(bytes) })}
          </span>
        </div>
      )}
      {status === 'starting' && <p className="recorder__note">{t('recorder.starting')}</p>}
      {(status === 'stopping' || webAwaiting) && <p className="recorder__note">{t('recorder.stopping')}</p>}
      {status === 'error' && (
        <p className="recorder__error" role="alert">
          {t(`recorder.error.${error}`)}
        </p>
      )}
      {status === 'done' && result && (
        <>
          <p className="recorder__note">
            {t('recorder.ready', { time: formatDuration(result.durationMs), size: formatBytes(result.blob.size) })}
          </p>
          {api.isWeb && pending.result && <p className="recorder__hint">{t(pending.downloadInitiated ? 'web.recordingDownloadedHint' : 'web.recordingPendingHint')}</p>}
          {result.mode === 'audio' ? (
            <audio className="recorder__preview" src={result.url} controls aria-label={t('recorder.previewLabel')} />
          ) : (
            <video className="recorder__preview" src={result.url} controls aria-label={t('recorder.previewLabel')} />
          )}
        </>
      )}

      <div className="recorder__controls">
        {(status === 'idle' || status === 'error') && (
          <Button small disabled={pendingStart || webAwaiting || (api.isWeb && pending.phase !== 'idle')} onClick={queueStart}>
            <Circle size={13} fill="currentColor" /> {t('recorder.start')}
          </Button>
        )}
        {status === 'recording' && (
          <Button small onClick={pause}>
            <Pause size={14} /> {t('recorder.pause')}
          </Button>
        )}
        {status === 'paused' && (
          <Button small onClick={resume}>
            <Play size={14} /> {t('recorder.resume')}
          </Button>
        )}
        {(status === 'recording' || status === 'paused') && (
          <Button small onClick={stop}>
            <Square size={13} fill="currentColor" /> {t('recorder.stop')}
          </Button>
        )}
        {status === 'done' && result && (
          <>
            <Button
              small
              disabled={api.isWeb && pending.saving}
              onClick={() => {
                const held = api.isWeb ? pendingRecording.getSnapshot().result : null
                const save = held && held.blob === result.blob
                  ? pendingRecording.save(held, data => saveRecording(data.blob, data.extension, data.fileName))
                  : saveRecording(result.blob, result.extension, result.fileName)
                void save.then(saved => { if (saved) savedRef.current = true })
              }}
            >
              <Save size={14} /> {t('recorder.save')}
            </Button>
            <Button small disabled={api.isWeb && pending.saving} onClick={discard}>
              <Trash2 size={14} /> {t('recorder.discard')}
            </Button>
            <Button
              small
              disabled={api.isWeb && (pending.saving || (pending.phase !== 'idle' && !pending.downloadInitiated))}
              onClick={() => {
                if (api.isWeb) {
                  const held = pendingRecording.getSnapshot()
                  if (held.result && (!held.downloadInitiated || !pendingRecording.discard(held.result))) return
                }
                clearResult()
                setStatusBoth('idle')
                queueStart()
              }}
            >
              <Circle size={13} fill="currentColor" /> {t('recorder.again')}
            </Button>
          </>
        )}
      </div>

      <p className="recorder__hint" hidden={!showSetup}>{t(api.isWeb ? 'web.recordingHint' : 'recorder.hint')}</p>
      <p className="recorder__hint" hidden={!showSetup}>{t('recorder.estimate', { size: estimate })}</p>
    </div>
  )
}
