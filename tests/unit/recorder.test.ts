import { describe, expect, it } from 'vitest'
import {
  classifyRecordError,
  clockElapsed,
  clockPause,
  clockResume,
  clockStart,
  compositeSize,
  DEFAULT_RECORDER_PREFS,
  estimatedBytesPerMinute,
  extensionForMime,
  formatBytes,
  formatDuration,
  MAX_RECORD_BYTES,
  MAX_RECORD_MS,
  micConstraints,
  modeHasBoard,
  modeHasMic,
  pickRecorderFormat,
  recorderBitrates,
  recorderTransition,
  recordingFileName,
  recordLimitState,
  sanitizeRecorderPrefs
} from '../../src/renderer/src/core/recorder'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

describe('recorder modes and preferences', () => {
  it('modes say exactly what hardware they touch', () => {
    expect([modeHasBoard('boardMic'), modeHasMic('boardMic')]).toEqual([true, true])
    expect([modeHasBoard('board'), modeHasMic('board')]).toEqual([true, false])
    expect([modeHasBoard('audio'), modeHasMic('audio')]).toEqual([false, true])
  })

  it('defaults to board + voice and sanitises junk', () => {
    expect(sanitizeRecorderPrefs(null)).toEqual(DEFAULT_RECORDER_PREFS)
    expect(sanitizeRecorderPrefs('junk')).toEqual(DEFAULT_RECORDER_PREFS)
    expect(sanitizeRecorderPrefs({ mode: 'screen' })).toEqual(DEFAULT_RECORDER_PREFS)
    expect(sanitizeRecorderPrefs({ mode: 'audio' })).toEqual({ mode: 'audio' })
  })

  it('microphone constraints are voice-only with processing on', () => {
    expect(micConstraints()).toEqual({
      video: false,
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    })
  })
})

describe('recorder format choice', () => {
  it('prefers VP9+Opus WebM for board modes, Opus WebM for audio', () => {
    expect(pickRecorderFormat('boardMic', () => true)).toEqual({
      mimeType: 'video/webm;codecs=vp9,opus',
      extension: 'webm'
    })
    expect(pickRecorderFormat('audio', () => true)).toEqual({ mimeType: 'audio/webm;codecs=opus', extension: 'webm' })
  })

  it('falls through unsupported candidates to MP4', () => {
    const onlyMp4 = (mime: string) => mime === 'video/mp4'
    expect(pickRecorderFormat('board', onlyMp4)).toEqual({ mimeType: 'video/mp4', extension: 'mp4' })
  })

  it('returns null when nothing is supported, and a throwing predicate counts as unsupported', () => {
    expect(pickRecorderFormat('boardMic', () => false)).toBeNull()
    expect(
      pickRecorderFormat('audio', (mime) => {
        if (mime.includes('webm')) throw new Error('nope')
        return mime === 'audio/mp4'
      })
    ).toEqual({ mimeType: 'audio/mp4', extension: 'mp4' })
  })

  it('extensions strip codec parameters', () => {
    expect(extensionForMime('video/webm;codecs=vp9,opus')).toBe('webm')
    expect(extensionForMime('audio/ogg;codecs=opus')).toBe('ogg')
    expect(extensionForMime('audio/mpeg')).toBe('mp3')
    expect(extensionForMime('')).toBe('webm')
  })
})

describe('recorder state machine', () => {
  it('walks the happy path idle → recording → paused → done', () => {
    let s = recorderTransition('idle', 'start')
    expect(s).toBe('starting')
    s = recorderTransition(s, 'started')
    expect(s).toBe('recording')
    s = recorderTransition(s, 'pause')
    expect(s).toBe('paused')
    s = recorderTransition(s, 'resume')
    expect(s).toBe('recording')
    s = recorderTransition(s, 'stop')
    expect(s).toBe('stopping')
    s = recorderTransition(s, 'finished')
    expect(s).toBe('done')
    expect(recorderTransition(s, 'start')).toBe('starting')
    expect(recorderTransition(s, 'discard')).toBe('idle')
  })

  it('ignores stale and out-of-order events', () => {
    expect(recorderTransition('idle', 'started')).toBe('idle')
    expect(recorderTransition('idle', 'pause')).toBe('idle')
    expect(recorderTransition('recording', 'start')).toBe('recording')
    expect(recorderTransition('recording', 'finished')).toBe('recording')
    expect(recorderTransition('starting', 'stop')).toBe('starting')
    expect(recorderTransition('starting', 'discard')).toBe('starting')
    expect(recorderTransition('stopping', 'discard')).toBe('stopping')
    expect(recorderTransition('done', 'pause')).toBe('done')
  })

  it('failure lands in error only from active states, and error can retry', () => {
    expect(recorderTransition('starting', 'fail')).toBe('error')
    expect(recorderTransition('recording', 'fail')).toBe('error')
    expect(recorderTransition('idle', 'fail')).toBe('idle')
    expect(recorderTransition('error', 'start')).toBe('starting')
  })
})

describe('recorder clock', () => {
  it('pause banks elapsed time and resume continues from it', () => {
    let clock = clockStart(1_000)
    expect(clockElapsed(clock, 61_000)).toBe(60_000)
    clock = clockPause(clock, 61_000)
    expect(clockElapsed(clock, 999_000)).toBe(60_000)
    clock = clockResume(clock, 100_000)
    expect(clockElapsed(clock, 130_000)).toBe(90_000)
    clock = clockPause(clock, 130_000)
    expect(clockElapsed(clock, 130_000)).toBe(90_000)
  })

  it('double pause/resume and backwards readings are harmless', () => {
    let clock = clockStart(5_000)
    clock = clockResume(clock, 6_000)
    expect(clockElapsed(clock, 7_000)).toBe(2_000)
    clock = clockPause(clock, 7_000)
    clock = clockPause(clock, 8_000)
    expect(clockElapsed(clock, 9_000)).toBe(2_000)
    expect(clockElapsed(clockStart(10_000), 9_000)).toBe(0)
  })
})

describe('recorder limits and bitrates', () => {
  it('warns at 80% and stops at 2 hours or 1 GiB', () => {
    expect(recordLimitState(0, 0)).toBe('ok')
    expect(recordLimitState(MAX_RECORD_MS * 0.79, 0)).toBe('ok')
    expect(recordLimitState(MAX_RECORD_MS * 0.8, 0)).toBe('warn')
    expect(recordLimitState(0, MAX_RECORD_BYTES * 0.85)).toBe('warn')
    expect(recordLimitState(MAX_RECORD_MS, 0)).toBe('stop')
    expect(recordLimitState(0, MAX_RECORD_BYTES)).toBe('stop')
  })

  it('video bitrate scales with pixels and clamps to 1–6 Mbps; voice is 96 kbps', () => {
    expect(recorderBitrates('boardMic', 1920, 1080)).toEqual({ videoBitsPerSecond: 4_000_000, audioBitsPerSecond: 96_000 })
    expect(recorderBitrates('board', 640, 360).videoBitsPerSecond).toBe(1_000_000)
    expect(recorderBitrates('board', 3840, 2160).videoBitsPerSecond).toBe(6_000_000)
    expect(recorderBitrates('board', 1920, 1080).audioBitsPerSecond).toBeUndefined()
    expect(recorderBitrates('audio', 1920, 1080)).toEqual({ audioBitsPerSecond: 96_000 })
  })

  it('size estimate follows the bitrates', () => {
    // (4 Mbps + 96 kbps) / 8 * 60 ≈ 30.7 MB per minute at 1080p.
    expect(estimatedBytesPerMinute('boardMic', 1920, 1080)).toBe(30_720_000)
    expect(estimatedBytesPerMinute('audio', 0, 0)).toBe(720_000)
  })

  it('composite canvas caps at 1920 wide with even dimensions', () => {
    expect(compositeSize(1280, 720)).toEqual({ w: 1280, h: 720 })
    expect(compositeSize(3840, 2160)).toEqual({ w: 1920, h: 1080 })
    expect(compositeSize(641, 481)).toEqual({ w: 642, h: 482 })
    expect(compositeSize(0, 720)).toEqual({ w: 0, h: 0 })
  })
})

describe('recorder formatting and naming', () => {
  it('duration is mm:ss, then h:mm:ss past an hour', () => {
    expect(formatDuration(0)).toBe('00:00')
    expect(formatDuration(65_000)).toBe('01:05')
    expect(formatDuration(3_599_000)).toBe('59:59')
    expect(formatDuration(3_661_000)).toBe('1:01:01')
    expect(formatDuration(-5)).toBe('00:00')
    expect(formatDuration(Number.NaN)).toBe('00:00')
  })

  it('bytes use compact units', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB')
    expect(formatBytes(2 * 1024 ** 3)).toBe('2.0 GB')
  })

  it('file name carries title and local timestamp; Arabic titles survive', () => {
    const when = new Date(2026, 11, 19, 18, 30)
    expect(recordingFileName('الكسور', when, 'webm')).toBe('الكسور 2026-12-19-1830.webm')
    expect(recordingFileName('Fractions: part 1/2?', when, '.mp4')).toBe('Fractions part 1 2 2026-12-19-1830.mp4')
    expect(recordingFileName('   ', when, 'webm')).toBe('Lesson 2026-12-19-1830.webm')
    expect(recordingFileName('a'.repeat(100), when, 'webm').length).toBeLessThanOrEqual(60 + 22)
  })
})

describe('recorder error classification', () => {
  it('maps DOMException names to showable kinds', () => {
    expect(classifyRecordError({ name: 'NotAllowedError' })).toBe('denied')
    expect(classifyRecordError({ name: 'NotFoundError' })).toBe('notFound')
    expect(classifyRecordError({ name: 'NotReadableError' })).toBe('inUse')
    expect(classifyRecordError({ name: 'NotSupportedError' })).toBe('unsupported')
    expect(classifyRecordError(new Error('boom'))).toBe('unknown')
    expect(classifyRecordError(null)).toBe('unknown')
  })
})

describe('recorder i18n', () => {
  it('all recorder keys exist in both locales with real Arabic', () => {
    const keys = Object.keys(en).filter(
      (k) => k.startsWith('recorder.') || k === 'teach.recorder' || k === 'command.teach.recorder'
    )
    expect(keys.length).toBe(86)
    for (const k of keys) {
      expect(ar, k).toHaveProperty(k)
      // recorder.counter is placeholders only ("{time} · {size}").
      if (k !== 'recorder.counter') expect((ar as Record<string, string>)[k]).toMatch(/[؀-ۿ]/)
    }
    expect((en as Record<string, string>)['command.teach.recorder']).toBe('Lesson Recorder')
    expect(Object.keys(ar).length).toBe(Object.keys(en).length)
  })
})
