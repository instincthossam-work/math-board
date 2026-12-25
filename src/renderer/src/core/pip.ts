/**
 * Teacher-camera picture-in-picture for the lesson recorder (parity rows
 * 20+21 merged).
 *
 * Pure and DOM-free: the recorder widget owns the canvas compositing and
 * the camera widget owns getUserMedia; everything decidable without
 * hardware lives here — PiP preferences, corner/size geometry inside the
 * composite frame, aspect handling, clamping, and the rule for when the
 * camera may appear in a recording at all.
 *
 * Privacy shape: PiP is off by default and only ever draws the camera the
 * teacher already switched on in the camera widget. The recorder never
 * requests the camera itself; with no live camera feed the recording is
 * exactly the board-only composite it was before.
 */

import type { CameraShape, CameraSize } from './camera'
import { modeHasBoard, type RecordMode } from './recorder'

/** Physical corners of the recorded frame (what students see in the file). */
export type PipCorner = 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight'

export const PIP_CORNERS: PipCorner[] = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight']
export const PIP_SIZES: CameraSize[] = ['s', 'm', 'l']

/** PiP width as a fraction of the composite frame width, per size. */
export const PIP_WIDTH_FRACTIONS: Record<CameraSize, number> = { s: 0.16, m: 0.22, l: 0.3 }

/** Gap between the PiP box and the frame edge, as a fraction of the
 *  frame's smaller side, clamped so tiny/huge frames stay sane. */
export const PIP_MARGIN_FRACTION = 0.03
export const PIP_MARGIN_MIN = 8
export const PIP_MARGIN_MAX = 48

export interface PipPrefs {
  /** Explicit opt-in; off until the teacher turns it on. */
  enabled: boolean
  corner: PipCorner
  size: CameraSize
}

export const DEFAULT_PIP_PREFS: PipPrefs = { enabled: false, corner: 'bottomRight', size: 'm' }

/** Tolerate anything found in storage; unknown values fall back to defaults. */
export function sanitizePipPrefs(raw: unknown): PipPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PIP_PREFS }
  const r = raw as Record<string, unknown>
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_PIP_PREFS.enabled,
    corner: PIP_CORNERS.includes(r.corner as PipCorner) ? (r.corner as PipCorner) : DEFAULT_PIP_PREFS.corner,
    size: PIP_SIZES.includes(r.size as CameraSize) ? (r.size as CameraSize) : DEFAULT_PIP_PREFS.size
  }
}

/**
 * The one rule for camera-in-recording: the teacher opted in, the mode
 * actually records the board (audio-only has no frame to draw into), and
 * the camera widget has a live feed right now. Anything else means the
 * composite is board-only, unchanged.
 */
export function pipActive(prefs: PipPrefs, mode: RecordMode, cameraLive: boolean): boolean {
  return prefs.enabled && cameraLive && modeHasBoard(mode)
}

export interface PipRect {
  x: number
  y: number
  w: number
  h: number
  /** Clip corner radius: half the width for a circle, a soft round otherwise. */
  radius: number
  margin: number
}

export function pipMargin(frameW: number, frameH: number): number {
  const raw = Math.min(frameW, frameH) * PIP_MARGIN_FRACTION
  return Math.round(Math.min(PIP_MARGIN_MAX, Math.max(PIP_MARGIN_MIN, raw)))
}

/**
 * Where the camera box goes inside a frameW×frameH composite.
 *
 * Width is the size fraction of the frame width; height follows the camera
 * shape (16:9 rect, square circle — matching the camera widget's frame).
 * The box is then clamped to fit inside the frame minus margins on both
 * axes, scaling down proportionally so aspect is preserved (a tall narrow
 * board or a huge size on a small frame can never push it off-canvas).
 * Degenerate frames return null: no PiP, recording continues board-only.
 */
export function pipRect(
  frameW: number,
  frameH: number,
  corner: PipCorner,
  size: CameraSize,
  shape: CameraShape
): PipRect | null {
  if (!(frameW > 0) || !(frameH > 0) || !Number.isFinite(frameW) || !Number.isFinite(frameH)) return null
  const margin = pipMargin(frameW, frameH)
  const maxW = frameW - margin * 2
  const maxH = frameH - margin * 2
  if (maxW < 16 || maxH < 16) return null

  let w = frameW * PIP_WIDTH_FRACTIONS[size]
  let h = shape === 'circle' ? w : (w * 9) / 16
  const scale = Math.min(1, maxW / w, maxH / h)
  w = Math.round(w * scale)
  h = Math.round(h * scale)
  if (w < 16 || h < 16) return null

  const x = corner === 'topLeft' || corner === 'bottomLeft' ? margin : frameW - margin - w
  const y = corner === 'topLeft' || corner === 'topRight' ? margin : frameH - margin - h
  const radius = shape === 'circle' ? Math.min(w, h) / 2 : Math.round(Math.min(w, h) * 0.08)
  return { x, y, w, h, radius, margin }
}
