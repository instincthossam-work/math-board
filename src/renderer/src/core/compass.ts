/**
 * Compass geometry and gesture logic — pure and unit-testable.
 *
 * A compass arc is centre + radius + start angle + signed sweep (radians,
 * page coordinates, y down, so positive sweep runs clockwise on screen).
 * |sweep| = 2π is a full circle. The gesture mirrors a real compass:
 * place the needle (centre), open the legs to lock the radius and start
 * point, then rotate the pencil leg to sweep the arc. Once locked, the
 * radius never changes while sweeping — only the angle follows the pointer.
 */

/** Page pixels per centimetre (96 px per inch, so exports measure true size). */
export const PX_PER_CM = 96 / 2.54

export const TAU = Math.PI * 2

/** Smallest radius worth committing, in page pixels. */
export const MIN_RADIUS = 6
/** Largest radius the compass opens to, in page pixels (~106 cm). */
export const MAX_RADIUS = 4000

export interface ArcGeometry {
  cx: number
  cy: number
  radius: number
  startAngle: number
  /** Signed radians; positive is clockwise on screen. |sweep| ≤ 2π. */
  sweep: number
}

export function radiusToCm(radiusPx: number): number {
  return radiusPx / PX_PER_CM
}

export function cmToRadius(cm: number): number {
  return cm * PX_PER_CM
}

/** Radius formatted for the on-canvas readout, one decimal of a centimetre. */
export function formatRadiusCm(radiusPx: number): string {
  return radiusToCm(radiusPx).toFixed(1)
}

/** Absolute swept angle in whole degrees, 0–360. */
export function sweepDegrees(sweep: number): number {
  return Math.round((Math.abs(sweep) * 180) / Math.PI)
}

/** Normalises an angle to [0, 2π). */
export function normalizeAngle(a: number): number {
  const r = a % TAU
  return r < 0 ? r + TAU : r
}

/** Smallest signed step from angle `from` to angle `to`, in (-π, π]. */
export function angleStep(from: number, to: number): number {
  let d = normalizeAngle(to - from)
  if (d > Math.PI) d -= TAU
  return d
}

/**
 * Angle snapping, following the ruler/protractor pattern: Shift snaps hard
 * to 15° multiples; otherwise the angle settles gently onto 5° multiples
 * when it is already very close.
 */
export function snapCompassAngle(a: number, shift: boolean): number {
  if (shift) {
    const step = Math.PI / 12
    return Math.round(a / step) * step
  }
  const step = Math.PI / 36
  const snapped = Math.round(a / step) * step
  return Math.abs(snapped - a) < 0.012 ? snapped : a
}

/** Shift also snaps the radius to whole half-centimetres. */
export function snapRadius(radiusPx: number, shift: boolean): number {
  const clamped = Math.min(MAX_RADIUS, Math.max(0, radiusPx))
  if (!shift) return clamped
  const halfCm = PX_PER_CM / 2
  return Math.min(MAX_RADIUS, Math.round(clamped / halfCm) * halfCm)
}

export function pointOnArc(g: Pick<ArcGeometry, 'cx' | 'cy' | 'radius'>, angle: number): { x: number; y: number } {
  return { x: g.cx + Math.cos(angle) * g.radius, y: g.cy + Math.sin(angle) * g.radius }
}

export function arcStartPoint(g: ArcGeometry): { x: number; y: number } {
  return pointOnArc(g, g.startAngle)
}

export function arcEndPoint(g: ArcGeometry): { x: number; y: number } {
  return pointOnArc(g, g.startAngle + g.sweep)
}

export function isFullCircle(sweep: number): boolean {
  return Math.abs(sweep) >= TAU - 1e-9
}

/** True when direction `angle` from the centre lies within the swept range. */
export function angleInSweep(angle: number, startAngle: number, sweep: number): boolean {
  if (isFullCircle(sweep)) return true
  const eps = 1e-9
  if (sweep >= 0) return normalizeAngle(angle - startAngle) <= sweep + eps
  return normalizeAngle(startAngle - angle) <= -sweep + eps
}

/** Exact axis-aligned bounds of the arc curve (not the full circle). */
export function arcBounds(g: ArcGeometry): { x: number; y: number; w: number; h: number } {
  if (isFullCircle(g.sweep)) {
    return { x: g.cx - g.radius, y: g.cy - g.radius, w: g.radius * 2, h: g.radius * 2 }
  }
  const pts = [arcStartPoint(g), arcEndPoint(g)]
  // Cardinal extremes (right, bottom, left, top) count when swept past.
  for (const a of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
    if (angleInSweep(a, g.startAngle, g.sweep)) pts.push(pointOnArc(g, a))
  }
  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  const x1 = Math.min(...xs)
  const y1 = Math.min(...ys)
  return { x: x1, y: y1, w: Math.max(...xs) - x1, h: Math.max(...ys) - y1 }
}

/** Distance from a page point to the arc curve itself. */
export function distToArc(g: ArcGeometry, x: number, y: number): number {
  const d = Math.hypot(x - g.cx, y - g.cy)
  if (isFullCircle(g.sweep) || angleInSweep(Math.atan2(y - g.cy, x - g.cx), g.startAngle, g.sweep)) {
    return Math.abs(d - g.radius)
  }
  const s = arcStartPoint(g)
  const e = arcEndPoint(g)
  return Math.min(Math.hypot(x - s.x, y - s.y), Math.hypot(x - e.x, y - e.y))
}

/** True when the point lies inside the sector (centre + arc) — used for filled arcs. */
export function sectorContains(g: ArcGeometry, x: number, y: number): boolean {
  const d = Math.hypot(x - g.cx, y - g.cy)
  if (d > g.radius) return false
  if (d < 1e-9 || isFullCircle(g.sweep)) return true
  return angleInSweep(Math.atan2(y - g.cy, x - g.cx), g.startAngle, g.sweep)
}

/** Flat [x, y, …] samples along the arc, at most `stepDeg` apart. */
export function arcPoints(g: ArcGeometry, stepDeg = 3): number[] {
  const steps = Math.max(2, Math.ceil(Math.abs(g.sweep) / ((stepDeg * Math.PI) / 180)))
  const pts: number[] = []
  for (let i = 0; i <= steps; i++) {
    const p = pointOnArc(g, g.startAngle + (g.sweep * i) / steps)
    pts.push(p.x, p.y)
  }
  return pts
}

// ---------------------------------------------------------------------------
// Gesture session

export type CompassPhase = 'idle' | 'radius' | 'sweep'

export interface CompassPreview {
  phase: CompassPhase
  cx: number
  cy: number
  radius: number
  startAngle: number
  sweep: number
  /** Current pencil-leg point (on the circle once the radius is locked). */
  pencil: { x: number; y: number }
}

/**
 * The three-step compass gesture as a pure state machine:
 * placeCenter → (previewRadius) → lockRadius → updateSweep* → geometry.
 * `back()` undoes one step; `cancel()` abandons the gesture.
 */
export class CompassSession {
  phase: CompassPhase = 'idle'
  private cx = 0
  private cy = 0
  private radius = 0
  private startAngle = 0
  private rawSweep = 0
  private sweep = 0
  private lastRawAngle = 0

  placeCenter(x: number, y: number): void {
    this.phase = 'radius'
    this.cx = x
    this.cy = y
    this.radius = 0
    this.startAngle = 0
    this.rawSweep = 0
    this.sweep = 0
  }

  /** Radius/start the pointer currently indicates (radius phase only). */
  previewRadius(x: number, y: number, shift: boolean): { radius: number; startAngle: number } {
    this.radius = snapRadius(Math.hypot(x - this.cx, y - this.cy), shift)
    if (this.radius > 0) this.startAngle = snapCompassAngle(Math.atan2(y - this.cy, x - this.cx), shift)
    return { radius: this.radius, startAngle: this.startAngle }
  }

  /** Locks the radius and start point; false when the opening is too small. */
  lockRadius(x: number, y: number, shift: boolean): boolean {
    if (this.phase !== 'radius') return false
    this.previewRadius(x, y, shift)
    if (this.radius < MIN_RADIUS) return false
    this.phase = 'sweep'
    this.rawSweep = 0
    this.sweep = 0
    this.lastRawAngle = Math.atan2(y - this.cy, x - this.cx)
    return true
  }

  /**
   * Follows the pointer around the centre, accumulating the swept angle so
   * arcs past 180° (and full turns, in either direction) work. The radius
   * stays locked; Shift snaps the total sweep to 15° multiples.
   */
  updateSweep(x: number, y: number, shift: boolean): void {
    if (this.phase !== 'sweep') return
    if (Math.hypot(x - this.cx, y - this.cy) < 1e-6) return
    const raw = Math.atan2(y - this.cy, x - this.cx)
    this.rawSweep = Math.max(-TAU, Math.min(TAU, this.rawSweep + angleStep(this.lastRawAngle, raw)))
    this.lastRawAngle = raw
    if (shift) {
      const step = Math.PI / 12
      this.sweep = Math.max(-TAU, Math.min(TAU, Math.round(this.rawSweep / step) * step))
    } else {
      this.sweep = this.rawSweep
    }
  }

  /** Turns the current opening into a full circle, keeping the swept direction. */
  fullCircle(): void {
    if (this.phase === 'idle') return
    this.rawSweep = this.rawSweep < 0 ? -TAU : TAU
    this.sweep = this.rawSweep
    this.phase = 'sweep'
  }

  /** Undoes one step: sweep → radius → idle. */
  back(): void {
    if (this.phase === 'sweep') {
      this.phase = 'radius'
      this.rawSweep = 0
      this.sweep = 0
    } else if (this.phase === 'radius') {
      this.phase = 'idle'
    }
  }

  cancel(): void {
    this.phase = 'idle'
    this.radius = 0
    this.rawSweep = 0
    this.sweep = 0
  }

  /** The arc to commit, or null when the gesture has nothing drawable yet. */
  geometry(): ArcGeometry | null {
    if (this.phase !== 'sweep' || this.radius < MIN_RADIUS) return null
    // Finishing without sweeping means a full circle (click, click, click).
    const sweep = Math.abs(this.sweep) < Math.PI / 180 ? TAU : this.sweep
    return { cx: this.cx, cy: this.cy, radius: this.radius, startAngle: this.startAngle, sweep }
  }

  preview(): CompassPreview | null {
    if (this.phase === 'idle') return null
    const pencil =
      this.phase === 'sweep'
        ? pointOnArc({ cx: this.cx, cy: this.cy, radius: this.radius }, this.startAngle + this.sweep)
        : pointOnArc({ cx: this.cx, cy: this.cy, radius: this.radius }, this.startAngle)
    return {
      phase: this.phase,
      cx: this.cx,
      cy: this.cy,
      radius: this.radius,
      startAngle: this.startAngle,
      sweep: this.sweep,
      pencil
    }
  }
}
