/**
 * Optional retrospective handwriting refinement for TeachBoard's native vector
 * strokes. Fixed spatial support is inspired by ShortStraw (Wolin et al.,
 * SBIM 2008), not an implementation of its corner finder. Never alters raw
 * stroke count, pointer pressure, endpoints, compact marks, or global layout.
 */
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))

export function smoothInkPoints(points, strength = 0.55, width = 4) {
  const k = Number.isFinite(strength) ? clamp(strength, 0, 0.95) : 0.55
  width = Number.isFinite(width) ? clamp(width, 1, 20) : 4
  if (points.length < 9 || points.length % 3 || k === 0) return points
  const n = points.length / 3
  const distance = [0]
  for (let i = 1; i < n; i++) {
    const j = i * 3
    distance.push(distance[i - 1] + Math.hypot(points[j] - points[j - 3], points[j + 1] - points[j - 2]))
  }
  const total = distance[n - 1]
  if (!Number.isFinite(total) || total <= Math.max(12, width * 3)) return points
  const radius = Math.max(3, Math.min(10, width * 1.5))
  const limit = Math.max(1, Math.min(3.5, width * 0.65)) * k
  const at = (d) => {
    if (d <= 0) return [points[0], points[1]]
    if (d >= total) return [points[3 * (n - 1)], points[3 * (n - 1) + 1]]
    let lo = 0, hi = n - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (distance[mid] <= d) lo = mid
      else hi = mid
    }
    const span = distance[hi] - distance[lo]
    const f = span > 0 ? (d - distance[lo]) / span : 0
    return [points[3 * lo] + f * (points[3 * hi] - points[3 * lo]),
      points[3 * lo + 1] + f * (points[3 * hi + 1] - points[3 * lo + 1])]
  }
  const coherent = (ux, uy, vx, vy) => {
    const n = Math.hypot(ux, uy) * Math.hypot(vx, vy)
    return n > 0 && (ux * vx + uy * vy) / n > 0.8
  }
  const result = points.slice()
  for (let i = 1; i < n - 1; i++) {
    const j = i * 3, x = points[j], y = points[j + 1], d = distance[i]
    const support = Math.min(radius, d, total - d)
    if (support < 1) continue
    const a = at(d - support), b = at(d + support)
    const a2 = at(d - support / 2), b2 = at(d + support / 2)
    const ax = x - a[0], ay = y - a[1], bx = b[0] - x, by = b[1] - y
    const dxy = Math.hypot(ax, ay) * Math.hypot(bx, by)
    if (dxy > 0 && (ax * bx + ay * by) / dxy < 0.35 &&
        coherent(ax, ay, x - a2[0], y - a2[1]) &&
        coherent(bx, by, b2[0] - x, b2[1] - y)) continue
    let dx = ((a[0] + 4 * a2[0] + 6 * x + 4 * b2[0] + b[0]) / 16 - x) * k
    let dy = ((a[1] + 4 * a2[1] + 6 * y + 4 * b2[1] + b[1]) / 16 - y) * k
    const shift = Math.hypot(dx, dy)
    if (!Number.isFinite(shift)) continue
    if (shift > limit) { dx *= limit / shift; dy *= limit / shift }
    result[j] = x + dx; result[j + 1] = y + dy
  }
  return result.every((v, i) => v === points[i]) ? points : result
}

export function refineInk(stroke, strength = 0.55) {
  if (stroke.type !== 'stroke' || stroke.tool !== 'pen' || stroke.style !== 'pen') return stroke
  const raw = stroke.rawPoints ?? stroke.points
  const points = smoothInkPoints(raw, strength, stroke.width)
  if (points.every((v, i) => v === stroke.points[i])) return stroke
  return { ...stroke, rawPoints: raw.slice(), points: points.slice() }
}

export function restoreInk(stroke) {
  if (stroke.type !== 'stroke' || !stroke.rawPoints) return stroke
  const restored = { ...stroke, points: stroke.rawPoints.slice() }
  delete restored.rawPoints
  return restored
}
