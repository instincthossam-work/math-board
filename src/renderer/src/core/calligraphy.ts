/**
 * Arabic calligraphy pen (qalam): a broad reed nib held at a fixed angle.
 *
 * The nib is a flat edge of length `width` pointing along `NIB_ANGLE_DEG`.
 * As the hand moves, the two ends of that edge trace the two sides of the
 * stroke, so the inked width across the direction of travel is
 * `width * |sin(travelAngle - nibAngle)|`: a hairline when travelling along
 * the nib edge, the full nib width when travelling across it, and the
 * thick/thin contrast of Arabic letterforms in between. The outline is
 * therefore the centre-line offset by a constant vector (half the nib edge),
 * not by a varying normal — which also gives the flat, angled stroke ends
 * and the diamond-like dot of a real qalam.
 *
 * Pure geometry: no DOM, no state. Points are the model's flat
 * [x, y, pressure, …] triplets.
 */

/** Angle of the nib edge, degrees from +x (screen coords, y down). */
export const NIB_ANGLE_DEG = 30

/** Hairline thickness of the nib edge itself, as a fraction of its width. */
export const NIB_EDGE_FRACTION = 0.08

export function nibAngleRad(): number {
  return (NIB_ANGLE_DEG * Math.PI) / 180
}

/** Unit vector along the nib edge. */
export function nibDirection(): [number, number] {
  const a = nibAngleRad()
  return [Math.cos(a), Math.sin(a)]
}

/**
 * Fraction of the nib width that lands across the direction of travel:
 * 0 travelling along the nib edge, 1 travelling across it.
 */
export function nibWidthFactor(travelAngleRad: number): number {
  return Math.abs(Math.sin(travelAngleRad - nibAngleRad()))
}

/** Inked width across the direction of travel for a nib of `width`. */
export function effectiveWidth(width: number, travelAngleRad: number): number {
  return width * nibWidthFactor(travelAngleRad)
}

/**
 * Real stylus pressure widens the nib's bite a little (0.45×–1×); without
 * pressure data the nib stays at full width and angle alone shapes the line.
 */
export function pressureScale(pressure: number, hasPressure: boolean): number {
  if (!hasPressure) return 1
  const p = Math.max(0, Math.min(1, pressure))
  return 0.45 + 0.55 * p
}

/**
 * Filled outline polygon for a calligraphy stroke, as [x, y] pairs.
 * A single point stamps the nib itself (a slanted sliver, like a nuqta).
 */
export function calligraphyOutline(points: number[], width: number, hasPressure: boolean): number[][] {
  const n = Math.floor(points.length / 3)
  if (n === 0 || !(width > 0)) return []
  const [ux, uy] = nibDirection()
  const half = (i: number) => (width / 2) * pressureScale(points[i * 3 + 2], hasPressure)

  if (n === 1) {
    const cx = points[0]
    const cy = points[1]
    const h = half(0)
    const t = (width * NIB_EDGE_FRACTION) / 2
    // Corners: ±h along the nib edge, ±t across it.
    return [
      [cx + h * ux - t * uy, cy + h * uy + t * ux],
      [cx + h * ux + t * uy, cy + h * uy - t * ux],
      [cx - h * ux + t * uy, cy - h * uy - t * ux],
      [cx - h * ux - t * uy, cy - h * uy + t * ux]
    ]
  }

  const left: number[][] = []
  const right: number[][] = []
  for (let i = 0; i < n; i++) {
    const x = points[i * 3]
    const y = points[i * 3 + 1]
    const h = half(i)
    left.push([x + h * ux, y + h * uy])
    right.push([x - h * ux, y - h * uy])
  }
  return [...left, ...right.reverse()]
}
