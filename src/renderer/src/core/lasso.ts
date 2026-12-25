import { arcPoints } from './compass'
import { objectBounds, pointInPolygon, rectsIntersect, segmentsIntersect, type Rect } from './geometry'
import type { BoardObject, Id } from './model'

/**
 * Freeform (lasso) selection: the teacher draws a closed loop and every
 * object the loop contains or crosses is selected — the same "touching
 * selects" semantics as the rectangular marquee, but for an arbitrary loop
 * (MathBoard parity row 7). The loop is a flat [x, y, x, y, …] array in
 * page coordinates and is treated as implicitly closed.
 */

function loopBounds(pts: number[]): Rect {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < pts.length; i += 2) {
    minX = Math.min(minX, pts[i])
    maxX = Math.max(maxX, pts[i])
    minY = Math.min(minY, pts[i + 1])
    maxY = Math.max(maxY, pts[i + 1])
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

/** True when segment a→b crosses any edge of the closed loop. */
function segmentCrossesLoop(ax: number, ay: number, bx: number, by: number, pts: number[]): boolean {
  const n = pts.length / 2
  for (let i = 0, j = n - 1; i < n; j = i++) {
    if (segmentsIntersect(ax, ay, bx, by, pts[j * 2], pts[j * 2 + 1], pts[i * 2], pts[i * 2 + 1])) return true
  }
  return false
}

/** True when a polyline (flat points, given stride) enters or crosses the loop. */
function polylineInLoop(flat: number[], stride: number, pts: number[], closed: boolean): boolean {
  const count = Math.floor(flat.length / stride)
  for (let i = 0; i < count; i++) {
    if (pointInPolygon(flat[i * stride], flat[i * stride + 1], pts)) return true
  }
  const segments = closed ? count : count - 1
  for (let i = 0; i < segments; i++) {
    const a = i % count
    const b = (i + 1) % count
    if (segmentCrossesLoop(flat[a * stride], flat[a * stride + 1], flat[b * stride], flat[b * stride + 1], pts)) return true
  }
  return false
}

/**
 * True when the object is inside or crossed by the lasso loop.
 * A degenerate loop (fewer than 3 points) selects nothing.
 */
export function objectInLasso(o: BoardObject, pts: number[]): boolean {
  if (pts.length < 6) return false
  const bounds = objectBounds(o)
  if (!rectsIntersect(bounds, loopBounds(pts))) return false

  switch (o.type) {
    case 'stroke':
      return polylineInLoop(o.points, 3, pts, false)
    case 'polygon':
      return polylineInLoop(o.points, 2, pts, o.closed)
    case 'arc':
      return polylineInLoop(arcPoints(o), 2, pts, false) || (!!o.fill && pointInPolygon(o.cx, o.cy, pts))
    case 'line':
      return (
        pointInPolygon(o.x1, o.y1, pts) ||
        pointInPolygon(o.x2, o.y2, pts) ||
        segmentCrossesLoop(o.x1, o.y1, o.x2, o.y2, pts)
      )
    default: {
      // Boxed objects (shape/text/math/image/table): selected when the loop
      // contains the centre or a corner, is drawn inside the box, or crosses
      // the box edge — mirroring marquee crossing behaviour.
      const corners: [number, number][] = [
        [bounds.x, bounds.y],
        [bounds.x + bounds.w, bounds.y],
        [bounds.x + bounds.w, bounds.y + bounds.h],
        [bounds.x, bounds.y + bounds.h]
      ]
      if (pointInPolygon(bounds.x + bounds.w / 2, bounds.y + bounds.h / 2, pts)) return true
      if (corners.some(([cx, cy]) => pointInPolygon(cx, cy, pts))) return true
      for (let i = 0; i < pts.length; i += 2) {
        if (pts[i] >= bounds.x && pts[i] <= bounds.x + bounds.w && pts[i + 1] >= bounds.y && pts[i + 1] <= bounds.y + bounds.h) return true
      }
      return corners.some(([cx, cy], i) => {
        const [nx, ny] = corners[(i + 1) % corners.length]
        return segmentCrossesLoop(cx, cy, nx, ny, pts)
      })
    }
  }
}

/**
 * Ids selected by the loop, merged over `base` (the pre-existing selection
 * kept for shift-additive lassoing) without duplicates, in page order.
 */
export function lassoSelection(objects: BoardObject[], pts: number[], base: Id[] = []): Id[] {
  const hit = objects.filter((o) => objectInLasso(o, pts)).map((o) => o.id)
  return base.length ? Array.from(new Set([...base, ...hit])) : hit
}

/**
 * Appends a point to the loop when it is at least `minDist` page units from
 * the last kept point, so a slow drag does not flood the loop with
 * near-duplicate vertices. Returns true when the point was kept.
 */
export function appendLassoPoint(pts: number[], x: number, y: number, minDist: number): boolean {
  const n = pts.length
  if (n >= 2 && Math.hypot(x - pts[n - 2], y - pts[n - 1]) < minDist) return false
  pts.push(x, y)
  return true
}
