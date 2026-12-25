/** Geometry shared by the original renderer's compact chrome and widgets.
 * Pure, no document mutations and no platform imports. */
export const COMPACT_STAGE_WIDTH = 1080

export function fitResponsivePage(
  viewW: number, viewH: number, pageW: number, pageH: number, dockLeft: boolean, rtl: boolean
): { zoom: number; panX: number; panY: number } {
  const compact = viewW <= COMPACT_STAGE_WIDTH
  const m = {
    top: dockLeft ? 72 : 24,
    bottom: dockLeft ? 68 : compact ? 188 : 136,
    left: dockLeft && !rtl ? 84 : compact ? 12 : 28,
    right: dockLeft && rtl ? 84 : compact ? 12 : 28
  }
  // Keep normal fitting usable in a tiny window, preserving the renderer's
  // minimum/maximum zoom bounds. Manual zoom/pan values are untouched.
  const availW = Math.max(50, viewW - m.left - m.right)
  const availH = Math.max(50, viewH - m.top - m.bottom)
  const zoom = Math.max(.1, Math.min(8, availW / pageW, availH / pageH))
  return { zoom, panX: m.left + (availW - pageW * zoom) / 2, panY: m.top + (availH - pageH * zoom) / 2 }
}

export function clampFloatingPosition(
  desired: { x: number; y: number }, parent: { width: number; height: number }, panel: { width: number; height: number }
): { x: number; y: number } {
  const maxX = Math.max(0, parent.width - panel.width)
  const maxY = Math.max(0, parent.height - Math.min(panel.height, parent.height))
  return { x: Math.max(0, Math.min(desired.x, maxX)), y: Math.max(0, Math.min(desired.y, maxY)) }
}
