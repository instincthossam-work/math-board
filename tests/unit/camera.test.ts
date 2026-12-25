import { describe, expect, it } from 'vitest'
import {
  cameraConstraints,
  cameraFrameSize,
  cameraTransition,
  classifyCameraError,
  coverCrop,
  DEFAULT_CAMERA_PREFS,
  nextCameraSize,
  pickDeviceId,
  sanitizeCameraPrefs,
  shouldRetryWithDefault,
  snapshotSize,
  videoDevices
} from '../../src/renderer/src/core/camera'
import { isPermissionAllowed } from '../../src/shared/permissions'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

describe('camera frame geometry', () => {
  it('rect frames are 16:9 at three widths, circle frames are square', () => {
    expect(cameraFrameSize('s', 'rect')).toEqual({ w: 240, h: 135 })
    expect(cameraFrameSize('m', 'rect')).toEqual({ w: 320, h: 180 })
    expect(cameraFrameSize('l', 'rect')).toEqual({ w: 440, h: 248 })
    expect(cameraFrameSize('m', 'circle')).toEqual({ w: 320, h: 320 })
  })

  it('size cycles s → m → l → s', () => {
    expect(nextCameraSize('s')).toBe('m')
    expect(nextCameraSize('m')).toBe('l')
    expect(nextCameraSize('l')).toBe('s')
  })
})

describe('camera preferences', () => {
  it('defaults: medium rect, mirrored, system camera', () => {
    expect(sanitizeCameraPrefs(null)).toEqual(DEFAULT_CAMERA_PREFS)
    expect(sanitizeCameraPrefs('junk')).toEqual(DEFAULT_CAMERA_PREFS)
    expect(DEFAULT_CAMERA_PREFS).toEqual({ size: 'm', shape: 'rect', mirror: true, deviceId: '' })
  })

  it('keeps valid values and repairs invalid ones field by field', () => {
    expect(sanitizeCameraPrefs({ size: 'l', shape: 'circle', mirror: false, deviceId: 'cam-2' })).toEqual({
      size: 'l',
      shape: 'circle',
      mirror: false,
      deviceId: 'cam-2'
    })
    expect(sanitizeCameraPrefs({ size: 'xl', shape: 'hex', mirror: 'yes', deviceId: 42 })).toEqual(DEFAULT_CAMERA_PREFS)
  })
})

describe('camera constraints', () => {
  it('never asks for audio; default camera hints the front camera', () => {
    const c = cameraConstraints('')
    expect(c.audio).toBe(false)
    expect(c.video.width.ideal).toBe(1280)
    expect(c.video.height.ideal).toBe(720)
    expect(c.video.frameRate.max).toBe(30)
    expect(c.video.facingMode).toBe('user')
    expect(c.video.deviceId).toBeUndefined()
  })

  it('a chosen camera is exact and drops the facing hint', () => {
    const c = cameraConstraints('cam-2')
    expect(c.video.deviceId).toEqual({ exact: 'cam-2' })
    expect(c.video.facingMode).toBeUndefined()
  })
})

describe('camera device list', () => {
  const raw = [
    { kind: 'audioinput', deviceId: 'mic-1', label: 'Mic' },
    { kind: 'videoinput', deviceId: 'default', label: '' },
    { kind: 'videoinput', deviceId: 'cam-1', label: '  FaceTime HD  ' },
    { kind: 'videoinput', deviceId: 'cam-1', label: 'duplicate' },
    { kind: 'videoinput', deviceId: 'cam-2', label: '' },
    { kind: 'videoinput', deviceId: '', label: 'no id' }
  ]

  it('keeps deduplicated video inputs, drops synthetic entries beside real ones', () => {
    expect(videoDevices(raw)).toEqual([
      { deviceId: 'cam-1', label: 'FaceTime HD' },
      { deviceId: 'cam-2', label: '' }
    ])
  })

  it('keeps the synthetic entry when it is the only camera', () => {
    expect(videoDevices([{ kind: 'videoinput', deviceId: 'default', label: '' }])).toEqual([{ deviceId: 'default', label: '' }])
    expect(videoDevices([])).toEqual([])
  })

  it('pickDeviceId honours a present preference, else falls back to the first', () => {
    const devices = videoDevices(raw)
    expect(pickDeviceId(devices, 'cam-2')).toBe('cam-2')
    expect(pickDeviceId(devices, 'unplugged')).toBe('cam-1')
    expect(pickDeviceId([], 'cam-1')).toBe('')
  })
})

describe('camera errors', () => {
  it('classifies DOMException names into showable kinds', () => {
    const err = (name: string) => Object.assign(new Error(name), { name })
    expect(classifyCameraError(err('NotAllowedError'))).toBe('denied')
    expect(classifyCameraError(err('SecurityError'))).toBe('denied')
    expect(classifyCameraError(err('NotFoundError'))).toBe('notFound')
    expect(classifyCameraError(err('NotReadableError'))).toBe('inUse')
    expect(classifyCameraError(err('OverconstrainedError'))).toBe('overconstrained')
    expect(classifyCameraError(err('TypeError'))).toBe('unsupported')
    expect(classifyCameraError(err('AbortError'))).toBe('unknown')
    expect(classifyCameraError(null)).toBe('unknown')
    expect(classifyCameraError('nope')).toBe('unknown')
  })

  it('retries with the default camera only for a vanished remembered device', () => {
    expect(shouldRetryWithDefault('notFound', true)).toBe(true)
    expect(shouldRetryWithDefault('overconstrained', true)).toBe(true)
    expect(shouldRetryWithDefault('notFound', false)).toBe(false)
    expect(shouldRetryWithDefault('denied', true)).toBe(false)
    expect(shouldRetryWithDefault('inUse', true)).toBe(false)
  })
})

describe('camera status machine', () => {
  it('walks idle → starting → live → idle and error → retry', () => {
    expect(cameraTransition('idle', 'start')).toBe('starting')
    expect(cameraTransition('starting', 'live')).toBe('live')
    expect(cameraTransition('live', 'stop')).toBe('idle')
    expect(cameraTransition('starting', 'fail')).toBe('error')
    expect(cameraTransition('error', 'start')).toBe('starting')
    expect(cameraTransition('live', 'ended')).toBe('error')
  })

  it('ignores stale async events', () => {
    expect(cameraTransition('live', 'live')).toBe('live')
    expect(cameraTransition('idle', 'live')).toBe('idle')
    expect(cameraTransition('live', 'fail')).toBe('live')
    expect(cameraTransition('starting', 'start')).toBe('starting')
    expect(cameraTransition('idle', 'ended')).toBe('idle')
  })
})

describe('snapshot geometry', () => {
  it('cover-crops a 720p frame to the square circle preview, centred', () => {
    expect(coverCrop(1280, 720, 320, 320)).toEqual({ x: 280, y: 0, w: 720, h: 720 })
    expect(coverCrop(1280, 720, 320, 180)).toEqual({ x: 0, y: 0, w: 1280, h: 720 })
    expect(coverCrop(720, 1280, 320, 180)).toEqual({ x: 0, y: 437.5, w: 720, h: 405 })
  })

  it('degenerate inputs give the whole frame', () => {
    expect(coverCrop(0, 0, 320, 180)).toEqual({ x: 0, y: 0, w: 0, h: 0 })
    expect(coverCrop(640, 480, 0, 0)).toEqual({ x: 0, y: 0, w: 640, h: 480 })
  })

  it('snapshot size caps width at 1280 with even dimensions', () => {
    expect(snapshotSize(720, 720)).toEqual({ w: 720, h: 720 })
    expect(snapshotSize(2560, 1440)).toEqual({ w: 1280, h: 720 })
    expect(snapshotSize(641, 481)).toEqual({ w: 642, h: 482 })
    expect(snapshotSize(0, 100)).toEqual({ w: 0, h: 0 })
  })
})

describe('electron permission policy', () => {
  const origin = 'app://bundle'
  it('allows media/clipboard/fullscreen from the app origin only', () => {
    expect(isPermissionAllowed('media', 'app://bundle/index.html', origin)).toBe(true)
    expect(isPermissionAllowed('media', 'app://bundle', origin)).toBe(true)
    expect(isPermissionAllowed('clipboard-read', 'app://bundle/index.html', origin)).toBe(true)
    expect(isPermissionAllowed('fullscreen', 'app://bundle/index.html', origin)).toBe(true)
    expect(isPermissionAllowed('media', 'https://evil.example/', origin)).toBe(false)
    expect(isPermissionAllowed('media', 'app://bundlex/index.html', origin)).toBe(false)
    expect(isPermissionAllowed('media', undefined, origin)).toBe(false)
  })

  it('denies everything else even from the app origin', () => {
    for (const p of ['geolocation', 'notifications', 'midi', 'sensors', 'display-capture', 'unknown']) {
      expect(isPermissionAllowed(p, 'app://bundle/index.html', origin), p).toBe(false)
    }
  })

  it('allows the dev server origin when given', () => {
    expect(isPermissionAllowed('media', 'http://localhost:5173/', origin, 'http://localhost:5173')).toBe(true)
    expect(isPermissionAllowed('media', 'http://localhost:9999/', origin, 'http://localhost:5173')).toBe(false)
  })
})

describe('camera i18n', () => {
  it('all camera keys exist in both locales with real Arabic', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('camera.') || k === 'teach.camera' || k === 'command.teach.camera')
    expect(keys.length).toBe(28)
    for (const k of keys) {
      expect(ar, k).toHaveProperty(k)
      expect((ar as Record<string, string>)[k]).toMatch(/[\u0600-\u06FF]/)
    }
    expect((en as Record<string, string>)['command.teach.camera']).toBe('Teacher Camera')
  })
})
