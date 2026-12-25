import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Circle, ArrowLeftRight, RectangleHorizontal, RefreshCw, Video, VideoOff } from 'lucide-react'
import {
  cameraConstraints,
  cameraFrameSize,
  cameraTransition,
  classifyCameraError,
  coverCrop,
  nextCameraSize,
  pickDeviceId,
  sanitizeCameraPrefs,
  shouldRetryWithDefault,
  snapshotSize,
  videoDevices,
  type CameraDevice,
  type CameraErrorKind,
  type CameraPrefs,
  type CameraSize,
  type CameraStatus
} from '../../core/camera'
import { useT } from '../../i18n'
import { insertImages } from '../../state/ops'
import { cameraChannel } from '../canvas/bus'
import { useUi } from '../../state/ui'
import { Button, cx } from '../primitives'

const PREFS_KEY = 'teachboard.cameraPrefs'

function loadPrefs(): CameraPrefs {
  try {
    return sanitizeCameraPrefs(JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null'))
  } catch {
    return sanitizeCameraPrefs(null)
  }
}

/** Saved frame size, so the panel opens at the right width. */
export function initialCameraSize(): CameraSize {
  return loadPrefs().size
}

function savePrefs(prefs: CameraPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage may be unavailable; preferences are a nicety, not state.
  }
}

/**
 * Teacher camera: a live webcam overlay the teacher can drag around the
 * board (the FloatingPanel owns dragging), mirror, reshape, resize, switch
 * between cameras, stop for privacy, and snapshot onto the page. Video
 * only — the microphone is never requested. All tracks stop when the
 * widget closes or the camera is switched off.
 */
export function CameraWidget({ size, onSize }: { size: CameraSize; onSize: (s: CameraSize) => void }) {
  const t = useT()
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const generationRef = useRef(0)
  const [prefs, setPrefs] = useState<CameraPrefs>(() => ({ ...loadPrefs(), size }))
  const [status, setStatus] = useState<CameraStatus>('idle')
  const [error, setError] = useState<CameraErrorKind>('unknown')
  const [devices, setDevices] = useState<CameraDevice[]>([])
  const [activeDevice, setActiveDevice] = useState('')

  const updatePrefs = useCallback(
    (patch: Partial<CameraPrefs>) => {
      setPrefs((p) => {
        const next = { ...p, ...patch }
        savePrefs(next)
        return next
      })
      if (patch.size) onSize(patch.size)
    },
    [onSize]
  )

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
  }, [])

  const refreshDevices = useCallback(async () => {
    try {
      const list = videoDevices(await navigator.mediaDevices.enumerateDevices())
      setDevices(list)
      return list
    } catch {
      return []
    }
  }, [])

  const start = useCallback(
    async (deviceId: string, isRetry = false) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('unsupported')
        setStatus((s) => cameraTransition(s, 'fail'))
        return
      }
      const generation = ++generationRef.current
      setStatus((s) => cameraTransition(s === 'live' ? 'idle' : s, 'start'))
      stopStream()
      try {
        const stream = await navigator.mediaDevices.getUserMedia(cameraConstraints(deviceId))
        if (generation !== generationRef.current) {
          // Closed or switched while starting: never leave a camera running.
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        streamRef.current = stream
        const track = stream.getVideoTracks()[0]
        setActiveDevice(track?.getSettings().deviceId ?? deviceId)
        track?.addEventListener('ended', () => {
          if (generation !== generationRef.current) return
          setError('ended')
          setStatus((s) => cameraTransition(s, 'ended'))
        })
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => undefined)
        }
        setStatus((s) => cameraTransition(s, 'live'))
        void refreshDevices()
      } catch (err) {
        if (generation !== generationRef.current) return
        const kind = classifyCameraError(err)
        if (!isRetry && shouldRetryWithDefault(kind, deviceId !== '')) {
          updatePrefs({ deviceId: '' })
          void start('', true)
          return
        }
        setError(kind)
        setStatus((s) => cameraTransition(s, 'fail'))
      }
    },
    [refreshDevices, stopStream, updatePrefs]
  )

  const stop = useCallback(() => {
    generationRef.current++
    stopStream()
    setStatus((s) => cameraTransition(s, 'stop'))
  }, [stopStream])

  // Opening the widget starts the camera; closing it always stops tracks.
  useEffect(() => {
    void start(loadPrefs().deviceId)
    const onDeviceChange = () => void refreshDevices()
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange)
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange)
      generationRef.current++
      stopStream()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Publish the live feed for the recorder's picture-in-picture. Only a
  // camera the teacher switched on is ever published; stopping, erroring
  // or closing withdraws it immediately.
  useEffect(() => {
    if (status === 'live' && videoRef.current) {
      cameraChannel.emit({ video: videoRef.current, mirror: prefs.mirror, shape: prefs.shape })
    } else {
      cameraChannel.emit(null)
    }
  }, [status, prefs.mirror, prefs.shape])

  useEffect(
    () => () => {
      cameraChannel.emit(null)
    },
    []
  )

  const frame = cameraFrameSize(prefs.size, prefs.shape)

  const snapshot = async () => {
    const video = videoRef.current
    if (!video || status !== 'live' || video.videoWidth === 0) return
    const crop = coverCrop(video.videoWidth, video.videoHeight, frame.w, frame.h)
    const out = snapshotSize(crop.w, crop.h)
    if (out.w === 0) return
    const canvas = document.createElement('canvas')
    canvas.width = out.w
    canvas.height = out.h
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    if (prefs.mirror) {
      ctx.translate(out.w, 0)
      ctx.scale(-1, 1)
    }
    ctx.drawImage(video, crop.x, crop.y, crop.w, crop.h, 0, 0, out.w, out.h)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) return
    const bytes = new Uint8Array(await blob.arrayBuffer())
    await insertImages([{ name: t('camera.snapshotName'), mime: 'image/png', bytes }])
    useUi.getState().toast(t('camera.snapshotDone'), 'success')
  }

  return (
    <div className="camera">
      <div
        className={cx('camera__frame', prefs.shape === 'circle' && 'camera__frame--circle')}
        style={{ width: frame.w, height: frame.h }}
      >
        <video
          ref={videoRef}
          className="camera__video"
          style={{ transform: prefs.mirror ? 'scaleX(-1)' : undefined }}
          autoPlay
          muted
          playsInline
          aria-label={t('camera.liveLabel')}
        />
        {status !== 'live' && (
          <div className="camera__overlay" role={status === 'error' ? 'alert' : undefined}>
            {status === 'starting' && <p>{t('camera.starting')}</p>}
            {status === 'idle' && <p>{t('camera.stopped')}</p>}
            {status === 'error' && <p>{t(`camera.error.${error}`)}</p>}
            {status === 'error' && (
              <Button small onClick={() => void start(prefs.deviceId)}>
                <RefreshCw size={14} /> {t('camera.retry')}
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="camera__controls">
        {status === 'live' || status === 'starting' ? (
          <Button small onClick={stop} aria-label={t('camera.stop')}>
            <VideoOff size={15} /> {t('camera.stop')}
          </Button>
        ) : (
          <Button small onClick={() => void start(prefs.deviceId)} aria-label={t('camera.start')}>
            <Video size={15} /> {t('camera.start')}
          </Button>
        )}
        <Button small disabled={status !== 'live'} onClick={() => void snapshot()} aria-label={t('camera.snapshot')}>
          <Camera size={15} /> {t('camera.snapshot')}
        </Button>
        <button
          type="button"
          className={cx('icon-btn', prefs.mirror && 'is-active')}
          aria-label={t('camera.mirror')}
          aria-pressed={prefs.mirror}
          data-tip={t('camera.mirror')}
          onClick={() => updatePrefs({ mirror: !prefs.mirror })}
        >
          <ArrowLeftRight size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label={t(prefs.shape === 'rect' ? 'camera.shapeCircle' : 'camera.shapeRect')}
          data-tip={t(prefs.shape === 'rect' ? 'camera.shapeCircle' : 'camera.shapeRect')}
          onClick={() => updatePrefs({ shape: prefs.shape === 'rect' ? 'circle' : 'rect' })}
        >
          {prefs.shape === 'rect' ? <Circle size={16} /> : <RectangleHorizontal size={16} />}
        </button>
        <button
          type="button"
          className="icon-btn camera__size"
          aria-label={t('camera.size', { size: t(`camera.size.${prefs.size}`) })}
          data-tip={t('camera.size', { size: t(`camera.size.${prefs.size}`) })}
          onClick={() => updatePrefs({ size: nextCameraSize(prefs.size) })}
        >
          {t(`camera.size.${prefs.size}`)}
        </button>
      </div>

      {devices.length > 1 && (
        <label className="camera__device">
          <span>{t('camera.device')}</span>
          <select
            className="select select--wide"
            value={pickDeviceId(devices, activeDevice || prefs.deviceId)}
            onChange={(e) => {
              updatePrefs({ deviceId: e.target.value })
              void start(e.target.value)
            }}
          >
            {devices.map((d, i) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || t('camera.deviceFallback', { n: i + 1 })}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="camera__hint">{t('camera.hint')}</p>
    </div>
  )
}
