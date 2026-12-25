/**
 * Teacher camera model (row 21 of the parity matrix).
 *
 * Pure and DOM-free: the widget owns getUserMedia, the <video> element and
 * track cleanup; everything decidable without hardware lives here — frame
 * sizes/shapes, preference sanitising, the constraints we ask for, device
 * list handling, error classification, the status state machine, and the
 * cover-crop geometry for still snapshots placed on the page.
 */

export type CameraSize = 's' | 'm' | 'l'
export type CameraShape = 'rect' | 'circle'
export type CameraStatus = 'idle' | 'starting' | 'live' | 'error'
export type CameraErrorKind = 'denied' | 'notFound' | 'inUse' | 'overconstrained' | 'unsupported' | 'ended' | 'unknown'

export interface CameraPrefs {
  size: CameraSize
  shape: CameraShape
  /** Mirror the preview (natural for a teacher facing the class). */
  mirror: boolean
  /** Preferred deviceId, or '' for the system default. */
  deviceId: string
}

export const DEFAULT_CAMERA_PREFS: CameraPrefs = { size: 'm', shape: 'rect', mirror: true, deviceId: '' }

/** Frame widths in CSS pixels; rect is 16:9, circle is square. */
export const CAMERA_FRAME_WIDTHS: Record<CameraSize, number> = { s: 240, m: 320, l: 440 }
export const CAMERA_SIZES: CameraSize[] = ['s', 'm', 'l']

export function cameraFrameSize(size: CameraSize, shape: CameraShape): { w: number; h: number } {
  const w = CAMERA_FRAME_WIDTHS[size]
  return { w, h: shape === 'circle' ? w : Math.round((w * 9) / 16) }
}

export function nextCameraSize(size: CameraSize): CameraSize {
  return CAMERA_SIZES[(CAMERA_SIZES.indexOf(size) + 1) % CAMERA_SIZES.length]
}

/** Tolerate anything found in storage; unknown values fall back to defaults. */
export function sanitizeCameraPrefs(raw: unknown): CameraPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CAMERA_PREFS }
  const r = raw as Record<string, unknown>
  return {
    size: r.size === 's' || r.size === 'm' || r.size === 'l' ? r.size : DEFAULT_CAMERA_PREFS.size,
    shape: r.shape === 'circle' || r.shape === 'rect' ? r.shape : DEFAULT_CAMERA_PREFS.shape,
    mirror: typeof r.mirror === 'boolean' ? r.mirror : DEFAULT_CAMERA_PREFS.mirror,
    deviceId: typeof r.deviceId === 'string' ? r.deviceId.slice(0, 512) : ''
  }
}

export interface CameraConstraints {
  audio: false
  video: {
    width: { ideal: number }
    height: { ideal: number }
    frameRate: { ideal: number; max: number }
    deviceId?: { exact: string }
    facingMode?: 'user'
  }
}

/**
 * What we ask getUserMedia for: video only (never the microphone — this is
 * a camera overlay, not a recorder), 720p ideal, capped frame rate so a
 * weak classroom laptop is not melted. A chosen device is exact; otherwise
 * we hint the front camera.
 */
export function cameraConstraints(deviceId: string): CameraConstraints {
  const video: CameraConstraints['video'] = {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 30, max: 30 }
  }
  if (deviceId) video.deviceId = { exact: deviceId }
  else video.facingMode = 'user'
  return { audio: false, video }
}

export interface CameraDevice {
  deviceId: string
  label: string
}

/**
 * Keep real video inputs only, de-duplicated by deviceId. Labels are empty
 * until permission is granted, so callers show a numbered fallback; the
 * synthetic 'default'/'communications' entries Chromium adds are dropped
 * when real devices exist alongside them.
 */
export function videoDevices(devices: readonly { kind: string; deviceId: string; label: string }[]): CameraDevice[] {
  const seen = new Set<string>()
  const out: CameraDevice[] = []
  for (const d of devices) {
    if (d.kind !== 'videoinput' || !d.deviceId || seen.has(d.deviceId)) continue
    seen.add(d.deviceId)
    out.push({ deviceId: d.deviceId, label: d.label.trim() })
  }
  const real = out.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications')
  return real.length > 0 ? real : out
}

/** The device to open: the preferred one if still present, else the first. */
export function pickDeviceId(devices: readonly CameraDevice[], preferred: string): string {
  if (preferred && devices.some((d) => d.deviceId === preferred)) return preferred
  return devices[0]?.deviceId ?? ''
}

/** Map a getUserMedia failure (DOMException name) to a message we can show. */
export function classifyCameraError(err: unknown): CameraErrorKind {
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
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return 'overconstrained'
    case 'TypeError':
      return 'unsupported'
    default:
      return 'unknown'
  }
}

/**
 * A remembered camera that was unplugged (or cannot meet the constraints)
 * should not dead-end the widget: retry once with the system default.
 * Permission and in-use failures would just fail again, so they surface.
 */
export function shouldRetryWithDefault(kind: CameraErrorKind, hadDeviceId: boolean): boolean {
  return hadDeviceId && (kind === 'notFound' || kind === 'overconstrained')
}

export type CameraEvent = 'start' | 'live' | 'fail' | 'stop' | 'ended'

/** Status transitions; anything not listed is a no-op (stale async events). */
export function cameraTransition(status: CameraStatus, event: CameraEvent): CameraStatus {
  switch (event) {
    case 'start':
      return status === 'starting' || status === 'live' ? status : 'starting'
    case 'live':
      return status === 'starting' ? 'live' : status
    case 'fail':
      return status === 'starting' ? 'error' : status
    case 'ended':
      return status === 'live' ? 'error' : status
    case 'stop':
      return 'idle'
  }
}

/**
 * Source rectangle for an object-fit: cover crop of a srcW×srcH frame into
 * a dstW×dstH box, centred. Used so a snapshot matches what the preview
 * showed (especially the square circle crop). Degenerate inputs give the
 * whole frame.
 */
export function coverCrop(srcW: number, srcH: number, dstW: number, dstH: number): { x: number; y: number; w: number; h: number } {
  if (!(srcW > 0) || !(srcH > 0) || !(dstW > 0) || !(dstH > 0)) {
    return { x: 0, y: 0, w: Math.max(0, srcW), h: Math.max(0, srcH) }
  }
  const scale = Math.max(dstW / srcW, dstH / srcH)
  const w = Math.min(srcW, dstW / scale)
  const h = Math.min(srcH, dstH / scale)
  return { x: (srcW - w) / 2, y: (srcH - h) / 2, w, h }
}

/** Snapshot canvas size: the crop, capped at 1280 wide, even dimensions. */
export function snapshotSize(cropW: number, cropH: number): { w: number; h: number } {
  if (!(cropW > 0) || !(cropH > 0)) return { w: 0, h: 0 }
  const scale = Math.min(1, 1280 / cropW)
  const even = (v: number) => Math.max(2, Math.round(v / 2) * 2)
  return { w: even(cropW * scale), h: even(cropH * scale) }
}
