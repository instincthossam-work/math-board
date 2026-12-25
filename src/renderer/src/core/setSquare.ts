/**
 * Set-square (المثلث القائم) geometry — pure and unit-testable.
 *
 * Two standard school set squares share one model: the right angle sits at
 * the local origin, the base leg runs along +x with length `length` (page
 * pixels, same centimetre scale as the ruler/compass), and the other leg
 * rises along -y. The 45° square has equal legs; the 30° square has the
 * 30° angle at the end of the base, so its height is length/√3 and its
 * hypotenuse is twice the short leg. Like the real instrument the body is
 * a hollow frame: an inner triangle similar to the outer one, inset by a
 * fixed margin from every edge.
 */

import { PX_PER_CM } from './compass'

export type SetSquareVariant = 'iso45' | 'scalene30'

export interface Point {
  x: number
  y: number
}

/** Smallest base leg worth showing, in page pixels (4 cm). */
export const MIN_SET_SQUARE_LENGTH = 4 * PX_PER_CM
/** Largest base leg, in page pixels (40 cm — a big classroom set square). */
export const MAX_SET_SQUARE_LENGTH = 40 * PX_PER_CM
/** Width of the hollow frame, in page pixels. */
export const SET_SQUARE_FRAME = 34

/** Interior angles in degrees at [right angle, base end, top]. */
export function variantAngles(variant: SetSquareVariant): [number, number, number] {
  return variant === 'iso45' ? [90, 45, 45] : [90, 30, 60]
}

export function toggleVariant(variant: SetSquareVariant): SetSquareVariant {
  return variant === 'iso45' ? 'scalene30' : 'iso45'
}

/** Height of the vertical leg for a given base length. */
export function setSquareHeight(variant: SetSquareVariant, length: number): number {
  return variant === 'iso45' ? length : length / Math.sqrt(3)
}

/** Vertices [right angle, base end, top] in local coordinates (y down). */
export function setSquareVertices(variant: SetSquareVariant, length: number): [Point, Point, Point] {
  return [
    { x: 0, y: 0 },
    { x: length, y: 0 },
    { x: 0, y: -setSquareHeight(variant, length) }
  ]
}

export interface SetSquareSidesCm {
  base: number
  height: number
  hypotenuse: number
}

/** Side lengths in centimetres, at the shared instrument scale. */
export function setSquareSidesCm(variant: SetSquareVariant, length: number): SetSquareSidesCm {
  const h = setSquareHeight(variant, length)
  return {
    base: length / PX_PER_CM,
    height: h / PX_PER_CM,
    hypotenuse: Math.hypot(length, h) / PX_PER_CM
  }
}

/** Incentre of the triangle — also the natural pivot for the rotate knob. */
export function setSquareIncenter(variant: SetSquareVariant, length: number): Point {
  const [a, b, c] = setSquareVertices(variant, length)
  const sideA = Math.hypot(b.x - c.x, b.y - c.y) // opposite A (hypotenuse)
  const sideB = Math.hypot(a.x - c.x, a.y - c.y) // opposite B (height)
  const sideC = Math.hypot(a.x - b.x, a.y - b.y) // opposite C (base)
  const p = sideA + sideB + sideC
  return {
    x: (sideA * a.x + sideB * b.x + sideC * c.x) / p,
    y: (sideA * a.y + sideB * b.y + sideC * c.y) / p
  }
}

/** Inradius: distance from the incentre to every edge. */
export function setSquareInradius(variant: SetSquareVariant, length: number): number {
  const h = setSquareHeight(variant, length)
  return (length + h - Math.hypot(length, h)) / 2
}

/**
 * Inner (hollow) triangle: the outer one scaled about the incentre so each
 * edge moves inward by `frame` pixels, keeping the angles exact. Returns
 * null when the frame would swallow the whole instrument.
 */
export function setSquareInnerVertices(
  variant: SetSquareVariant,
  length: number,
  frame: number = SET_SQUARE_FRAME
): [Point, Point, Point] | null {
  const r = setSquareInradius(variant, length)
  if (frame >= r) return null
  const k = (r - frame) / r
  const centre = setSquareIncenter(variant, length)
  return setSquareVertices(variant, length).map((v) => ({
    x: centre.x + (v.x - centre.x) * k,
    y: centre.y + (v.y - centre.y) * k
  })) as [Point, Point, Point]
}

function pointInTriangle(p: Point, [a, b, c]: [Point, Point, Point]): boolean {
  const sign = (p1: Point, p2: Point, p3: Point) => (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y)
  const d1 = sign(p, a, b)
  const d2 = sign(p, b, c)
  const d3 = sign(p, c, a)
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0
  return !(hasNeg && hasPos)
}

/** True when a local point lies on the frame (inside outer, outside hollow). */
export function pointOnSetSquareFrame(
  p: Point,
  variant: SetSquareVariant,
  length: number,
  frame: number = SET_SQUARE_FRAME
): boolean {
  if (!pointInTriangle(p, setSquareVertices(variant, length))) return false
  const inner = setSquareInnerVertices(variant, length, frame)
  return !inner || !pointInTriangle(p, inner)
}

/** Clamps a base length to the instrument's range. */
export function clampSetSquareLength(length: number): number {
  return Math.min(MAX_SET_SQUARE_LENGTH, Math.max(MIN_SET_SQUARE_LENGTH, length))
}

/**
 * New base length while dragging the resize handle: `delta` is the pointer
 * movement already projected onto the base axis (page pixels). With `snap`
 * (Shift, like the other instruments) the length lands on whole half
 * centimetres.
 */
export function resizedSetSquareLength(startLength: number, delta: number, snap: boolean): number {
  let next = startLength + delta
  if (snap) {
    const halfCm = PX_PER_CM / 2
    next = Math.round(next / halfCm) * halfCm
  }
  return clampSetSquareLength(next)
}

/** Component of a page-space pointer delta along a rotated base axis. */
export function projectDeltaOnBase(dx: number, dy: number, angle: number): number {
  return dx * Math.cos(angle) + dy * Math.sin(angle)
}

export interface SetSquareTick {
  /** Distance from the right-angle corner along the leg, in page pixels. */
  offset: number
  /** Whole centimetres get a longer tick and a number. */
  major: boolean
  cm: number
}

/** Millimetre ticks along a leg of `legLength` pixels, ruler-style. */
export function setSquareTicks(legLength: number): SetSquareTick[] {
  const ticks: SetSquareTick[] = []
  const mm = Math.floor((legLength / PX_PER_CM) * 10 + 1e-9)
  for (let i = 0; i <= mm; i++) {
    ticks.push({ offset: (i * PX_PER_CM) / 10, major: i % 10 === 0, cm: i / 10 })
  }
  return ticks
}

/** Rotation readout in whole degrees, 0–359. */
export function rotationDegrees(angle: number): number {
  let d = Math.round((angle * 180) / Math.PI) % 360
  if (d < 0) d += 360
  return d
}

/** Centimetres with one decimal, for the on-canvas readout. */
export function formatCm(cm: number): string {
  return cm.toFixed(1)
}
