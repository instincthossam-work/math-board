/**
 * Lesson recorder model (row 20 of the parity matrix).
 *
 * Pure and DOM-free: the widget owns MediaRecorder, getUserMedia, the board
 * canvas composite and track cleanup; everything decidable without hardware
 * lives here — recording modes, mime-type choice, the status state machine,
 * pause-aware elapsed time, duration/size safety limits, bitrates, file
 * naming, and error classification.
 *
 * Privacy shape: recording only ever starts from an explicit button press,
 * the board is captured from our own canvas (no screen-capture permission,
 * nothing outside the board can leak into the file), and the microphone is
 * requested only in the modes that say so.
 */

export type RecordMode = 'boardMic' | 'board' | 'audio'
export type RecordStatus = 'idle' | 'starting' | 'recording' | 'paused' | 'stopping' | 'done' | 'error'
export type RecordErrorKind = 'denied' | 'notFound' | 'inUse' | 'unsupported' | 'noBoard' | 'unknown'

export const RECORD_MODES: RecordMode[] = ['boardMic', 'board', 'audio']

export function modeHasBoard(mode: RecordMode): boolean {
  return mode !== 'audio'
}

export function modeHasMic(mode: RecordMode): boolean {
  return mode !== 'board'
}

export interface RecorderPrefs {
  mode: RecordMode
}

export const DEFAULT_RECORDER_PREFS: RecorderPrefs = { mode: 'boardMic' }

/** Tolerate anything found in storage; unknown values fall back to defaults. */
export function sanitizeRecorderPrefs(raw: unknown): RecorderPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_RECORDER_PREFS }
  const r = raw as Record<string, unknown>
  return { mode: RECORD_MODES.includes(r.mode as RecordMode) ? (r.mode as RecordMode) : DEFAULT_RECORDER_PREFS.mode }
}

export interface MicConstraints {
  video: false
  audio: { echoCancellation: boolean; noiseSuppression: boolean; autoGainControl: boolean }
}

/** What we ask getUserMedia for in mic modes: voice processing on, no video. */
export function micConstraints(): MicConstraints {
  return { video: false, audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }
}

/**
 * Container/codec preference, best first. WebM/VP9+Opus is what Chromium
 * (Electron) records natively; MP4 is the fallback for environments where
 * WebM recording is unavailable. Audio-only drops the video codecs.
 */
export const VIDEO_MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4'
] as const

export const AUDIO_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
  'audio/mpeg'
] as const

export interface RecorderFormat {
  mimeType: string
  extension: string
}

/** File extension for a recorder mime type (parameters stripped). */
export function extensionForMime(mimeType: string): string {
  const base = mimeType.split(';')[0].trim().toLowerCase()
  switch (base) {
    case 'video/webm':
    case 'audio/webm':
      return 'webm'
    case 'video/mp4':
    case 'audio/mp4':
      return 'mp4'
    case 'audio/ogg':
    case 'video/ogg':
      return 'ogg'
    case 'audio/mpeg':
      return 'mp3'
    case 'audio/wav':
    case 'audio/x-wav':
      return 'wav'
    default:
      return 'webm'
  }
}

/**
 * First supported format for the mode, or null when MediaRecorder cannot
 * record anything we know how to name. The support predicate is injected
 * (MediaRecorder.isTypeSupported in the widget) and may throw in odd
 * environments — a throwing candidate counts as unsupported.
 */
export function pickRecorderFormat(
  mode: RecordMode,
  isSupported: (mimeType: string) => boolean
): RecorderFormat | null {
  const candidates = modeHasBoard(mode) ? VIDEO_MIME_CANDIDATES : AUDIO_MIME_CANDIDATES
  for (const mimeType of candidates) {
    let ok = false
    try {
      ok = isSupported(mimeType)
    } catch {
      ok = false
    }
    if (ok) return { mimeType, extension: extensionForMime(mimeType) }
  }
  return null
}

export type RecordEvent = 'start' | 'started' | 'pause' | 'resume' | 'stop' | 'finished' | 'fail' | 'discard'

/**
 * Status transitions; anything not listed is a no-op so stale async events
 * (a late 'started' after the panel closed, a double stop…) cannot revive
 * or corrupt a session. 'discard' returns to idle from anywhere except an
 * in-flight start/stop, which must settle first.
 */
export function recorderTransition(status: RecordStatus, event: RecordEvent): RecordStatus {
  switch (event) {
    case 'start':
      return status === 'idle' || status === 'done' || status === 'error' ? 'starting' : status
    case 'started':
      return status === 'starting' ? 'recording' : status
    case 'pause':
      return status === 'recording' ? 'paused' : status
    case 'resume':
      return status === 'paused' ? 'recording' : status
    case 'stop':
      return status === 'recording' || status === 'paused' ? 'stopping' : status
    case 'finished':
      return status === 'stopping' ? 'done' : status
    case 'fail':
      return status === 'starting' || status === 'recording' || status === 'paused' ? 'error' : status
    case 'discard':
      return status === 'starting' || status === 'stopping' ? status : 'idle'
  }
}

/**
 * Pause-aware elapsed time. `accumulatedMs` banks finished recording
 * stretches; `runningSince` is the clock reading when the current stretch
 * began, or null while paused/idle. All readings are injected (ms).
 */
export interface RecordClock {
  accumulatedMs: number
  runningSince: number | null
}

export const EMPTY_CLOCK: RecordClock = { accumulatedMs: 0, runningSince: null }

export function clockStart(now: number): RecordClock {
  return { accumulatedMs: 0, runningSince: now }
}

export function clockPause(clock: RecordClock, now: number): RecordClock {
  if (clock.runningSince === null) return clock
  return { accumulatedMs: clock.accumulatedMs + Math.max(0, now - clock.runningSince), runningSince: null }
}

export function clockResume(clock: RecordClock, now: number): RecordClock {
  if (clock.runningSince !== null) return clock
  return { accumulatedMs: clock.accumulatedMs, runningSince: now }
}

export function clockElapsed(clock: RecordClock, now: number): number {
  return clock.accumulatedMs + (clock.runningSince === null ? 0 : Math.max(0, now - clock.runningSince))
}

/**
 * Safety limits. Chunks live in memory until the teacher saves, so a
 * forgotten recording must stop itself before it can exhaust RAM: two
 * hours or 1 GiB, whichever comes first, with a warning at 80%.
 */
export const MAX_RECORD_MS = 2 * 60 * 60 * 1000
export const MAX_RECORD_BYTES = 1024 * 1024 * 1024
export const LIMIT_WARN_FRACTION = 0.8

export type LimitState = 'ok' | 'warn' | 'stop'

export function recordLimitState(elapsedMs: number, bytes: number): LimitState {
  if (elapsedMs >= MAX_RECORD_MS || bytes >= MAX_RECORD_BYTES) return 'stop'
  if (elapsedMs >= MAX_RECORD_MS * LIMIT_WARN_FRACTION || bytes >= MAX_RECORD_BYTES * LIMIT_WARN_FRACTION) return 'warn'
  return 'ok'
}

/**
 * Encoder bitrates. Board video is mostly static ink, so it needs far less
 * than camera footage: scale with pixel count, clamped to 1–6 Mbps; voice
 * gets 96 kbps Opus. Audio-only recordings carry no video bitrate.
 */
export function recorderBitrates(
  mode: RecordMode,
  width: number,
  height: number
): { videoBitsPerSecond?: number; audioBitsPerSecond?: number } {
  const out: { videoBitsPerSecond?: number; audioBitsPerSecond?: number } = {}
  if (modeHasMic(mode)) out.audioBitsPerSecond = 96_000
  if (modeHasBoard(mode)) {
    const pixels = Math.max(0, width) * Math.max(0, height)
    const scaled = Math.round((pixels / (1920 * 1080)) * 4_000_000)
    out.videoBitsPerSecond = Math.min(6_000_000, Math.max(1_000_000, scaled))
  }
  return out
}

/** Rough file growth, for the "about N MB per 10 minutes" hint. */
export function estimatedBytesPerMinute(mode: RecordMode, width: number, height: number): number {
  const b = recorderBitrates(mode, width, height)
  return Math.round((((b.videoBitsPerSecond ?? 0) + (b.audioBitsPerSecond ?? 0)) / 8) * 60)
}

/** Composite canvas size: the board, capped at 1920 wide, even dimensions. */
export function compositeSize(boardW: number, boardH: number): { w: number; h: number } {
  if (!(boardW > 0) || !(boardH > 0)) return { w: 0, h: 0 }
  const scale = Math.min(1, 1920 / boardW)
  const even = (v: number) => Math.max(2, Math.round(v / 2) * 2)
  return { w: even(boardW * scale), h: even(boardH * scale) }
}

/** mm:ss, or h:mm:ss once past an hour. Negative/NaN readings show 00:00. */
export function formatDuration(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0
  const s = total % 60
  const m = Math.floor(total / 60) % 60
  const h = Math.floor(total / 3600)
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m).padStart(2, '0')
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`
}

/** Compact size for the live counter: B / KB / MB / GB, one decimal. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** i
  return `${i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`
}

/**
 * Default save name: "<lesson title> 2026-12-19-1830.webm". The title is
 * stripped of path separators and characters filesystems reject, collapsed
 * and capped; Arabic titles survive untouched. The timestamp is local time
 * so the teacher recognises when the lesson happened.
 */
export function recordingFileName(title: string, when: Date, extension: string): string {
  const clean = title
    .replace(/[\\/:*?\"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .trim()
  const pad = (v: number) => String(v).padStart(2, '0')
  const stamp = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}-${pad(when.getHours())}${pad(when.getMinutes())}`
  const ext = extension.replace(/^\./, '').toLowerCase() || 'webm'
  return `${clean || 'Lesson'} ${stamp}.${ext}`
}

/** Map a getUserMedia / MediaRecorder failure to a message we can show. */
export function classifyRecordError(err: unknown): RecordErrorKind {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : ''
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError':
      return 'denied'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'notFound'
    case 'NotReadableError':
    case 'TrackStartError':
      return 'inUse'
    case 'NotSupportedError':
    case 'TypeError':
      return 'unsupported'
    default:
      return 'unknown'
  }
}
