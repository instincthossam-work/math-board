/**
 * Teaching-clock model (row 18 of the parity matrix).
 *
 * A time is whole minutes on a 12-hour face, 0–719 (0 = 12:00). Angles are
 * radians clockwise from 12, matching screen coordinates (y down), so a hand
 * tip is (sin θ, −cos θ) from the centre. Everything here is pure: the
 * widget owns pointer events and rendering, this module owns the maths —
 * hand angles, dragging either hand (with hour carry when the minute hand
 * crosses 12), snapping, digital formatting and the "telling the time"
 * phrase structure the widget localises.
 */

export const MINUTES_PER_FACE = 720
export const SNAP_OPTIONS = [1, 5, 15] as const
export type SnapMinutes = (typeof SNAP_OPTIONS)[number]

const TAU = Math.PI * 2

/** Wrap any minute count onto the 12-hour face, rounded to whole minutes. */
export function normalizeMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return 0
  const m = Math.round(minutes) % MINUTES_PER_FACE
  return m < 0 ? m + MINUTES_PER_FACE : m
}

/** Snap to the nearest multiple of `snap` minutes (1 = no visible snap). */
export function snapMinutes(minutes: number, snap: SnapMinutes): number {
  return normalizeMinutes(Math.round(normalizeMinutes(minutes) / snap) * snap)
}

export function addMinutes(minutes: number, delta: number): number {
  return normalizeMinutes(minutes + delta)
}

export interface ClockParts {
  /** 1–12 as printed on the face. */
  hour: number
  /** 0–59. */
  minute: number
}

export function clockParts(minutes: number): ClockParts {
  const m = normalizeMinutes(minutes)
  const h = Math.floor(m / 60)
  return { hour: h === 0 ? 12 : h, minute: m % 60 }
}

/** "3:05" / "12:00" — 12-hour digital reading, minutes zero-padded. */
export function formatDigital(minutes: number): string {
  const { hour, minute } = clockParts(minutes)
  return `${hour}:${String(minute).padStart(2, '0')}`
}

/** Hand angles in radians clockwise from 12; the hour hand creeps with minutes. */
export function handAngles(minutes: number): { hour: number; minute: number } {
  const m = normalizeMinutes(minutes)
  return { hour: (m / MINUTES_PER_FACE) * TAU, minute: ((m % 60) / 60) * TAU }
}

/** Pointer angle (radians clockwise from 12, any range) → minutes past the hour, 0–59. */
export function angleToMinuteOfHour(angle: number): number {
  const frac = ((angle % TAU) + TAU) % TAU
  return Math.round((frac / TAU) * 60) % 60
}

/** Shortest signed distance between two face times, in (−360, 360]. */
function faceDistance(a: number, b: number): number {
  let d = normalizeMinutes(a) - normalizeMinutes(b)
  if (d > MINUTES_PER_FACE / 2) d -= MINUTES_PER_FACE
  if (d <= -MINUTES_PER_FACE / 2) d += MINUTES_PER_FACE
  return d
}

/**
 * Dragging the minute hand: the pointer sets the minute of the hour, and the
 * hour carries when the hand is dragged across 12 (11:55 → 12:05, not
 * 11:05). The candidate nearest the current time wins, so a small drag never
 * jumps an hour. Snapping applies after the carry is resolved.
 */
export function dragMinuteHand(current: number, pointerAngle: number, snap: SnapMinutes): number {
  const cur = normalizeMinutes(current)
  const minute = angleToMinuteOfHour(pointerAngle)
  const hourBase = Math.floor(cur / 60) * 60
  let best = hourBase + minute
  for (const candidate of [hourBase - 60 + minute, hourBase + 60 + minute]) {
    if (Math.abs(faceDistance(candidate, cur)) < Math.abs(faceDistance(best, cur))) best = candidate
  }
  return snapMinutes(best, snap)
}

/**
 * Dragging the hour hand: the pointer angle is the whole face position, so
 * it sets hour and minute together (the hand creeps as minutes pass). The
 * widget snaps this coarsely (5/15) so the short hand stays grabbable.
 */
export function dragHourHand(pointerAngle: number, snap: SnapMinutes): number {
  const frac = (((pointerAngle % TAU) + TAU) % TAU) / TAU
  return snapMinutes(frac * MINUTES_PER_FACE, snap)
}

/** Which hand a grab at `radiusFraction` of the face radius should move. */
export function handForGrab(radiusFraction: number): 'hour' | 'minute' {
  return radiusFraction <= 0.55 ? 'hour' : 'minute'
}

export type TimePhrase =
  | { kind: 'oclock'; hour: number }
  | { kind: 'past'; hour: number; minutes: number }
  | { kind: 'half'; hour: number }
  | { kind: 'to'; hour: number; minutes: number }

/**
 * "Telling the time" structure: on the hour, minutes past, half past, or
 * minutes to the next hour (the convention taught in primary maths).
 */
export function timePhrase(minutes: number): TimePhrase {
  const { hour, minute } = clockParts(minutes)
  if (minute === 0) return { kind: 'oclock', hour }
  if (minute === 30) return { kind: 'half', hour }
  if (minute < 30) return { kind: 'past', hour, minutes: minute }
  return { kind: 'to', hour: hour === 12 ? 1 : hour + 1, minutes: 60 - minute }
}

/** Minutes from `from` to `to` going forward around the face, 0–719. */
export function elapsedMinutes(from: number, to: number): number {
  return normalizeMinutes(normalizeMinutes(to) - normalizeMinutes(from))
}

/** A random face time on the snap grid, for "what time is it?" practice. */
export function randomTime(random: () => number, snap: SnapMinutes): number {
  const steps = MINUTES_PER_FACE / snap
  return normalizeMinutes(Math.floor(random() * steps) * snap)
}
