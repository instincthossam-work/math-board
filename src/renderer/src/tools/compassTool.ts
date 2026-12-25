import { CompassSession, formatRadiusCm, sweepDegrees, TAU } from '../core/compass'
import { newId, round2 } from '../core/document'
import type { ArcObject } from '../core/model'
import { drawArc } from '../core/render'
import { t } from '../i18n'
import { onPage, useDoc } from '../state/doc'
import { useSettings } from '../state/settings'
import type { PointerSample, Tool, ToolContext } from './types'

const CLICK_PX = 6

/**
 * Compass tool (MathBoard parity row 12). Three clicks, like the real
 * instrument: needle at the centre, pencil point to lock the radius, then
 * sweep around and click to finish. Dragging the first press straight to
 * the radius point works too. Enter draws a full circle, Backspace steps
 * back, Esc cancels. Shift snaps the radius to ½ cm and angles to 15°.
 * The result is a real arc object — selectable, editable, erasable,
 * undoable — styled from the shape settings like the polygon tool.
 */
export class CompassTool implements Tool {
  readonly cursor = 'crosshair'
  private session = new CompassSession()
  private downAt: PointerSample | null = null
  /** True when the current press placed the centre or locked the radius. */
  private pressConsumed = false

  active(): boolean {
    return this.session.phase !== 'idle'
  }

  private commit(ctx: ToolContext): void {
    const g = this.session.geometry()
    this.session.cancel()
    if (!g) return
    const st = useSettings.getState().settings.drawing.shape
    const arc: ArcObject = {
      id: newId('o'),
      type: 'arc',
      cx: round2(g.cx),
      cy: round2(g.cy),
      radius: round2(g.radius),
      startAngle: Math.round(g.startAngle * 10000) / 10000,
      sweep: Math.round(g.sweep * 10000) / 10000,
      stroke: st.stroke,
      fill: st.fill,
      strokeWidth: Math.max(1, st.strokeWidth),
      dash: st.dash,
      showCenter: true
    }
    useDoc.getState().commit(
      'Add arc',
      onPage(ctx.pageId, (page) => {
        page.objects.push(arc)
      })
    )
  }

  down(p: PointerSample, ctx: ToolContext): void {
    this.downAt = p
    this.pressConsumed = false
    if (this.session.phase === 'idle') {
      this.session.placeCenter(p.x, p.y)
      this.pressConsumed = true
    } else if (this.session.phase === 'radius') {
      // Second click locks the opening (too small an opening keeps waiting).
      this.pressConsumed = this.session.lockRadius(p.x, p.y, p.shift)
    } else {
      // Sweep phase: the finishing click first settles the final angle.
      this.session.updateSweep(p.x, p.y, p.shift)
      this.commit(ctx)
      this.pressConsumed = true
    }
    ctx.requestOverlay()
  }

  move(p: PointerSample, _s: PointerSample[], ctx: ToolContext): void {
    this.track(p, ctx)
  }

  hover(p: PointerSample, ctx: ToolContext): void {
    this.track(p, ctx)
  }

  private track(p: PointerSample, ctx: ToolContext): void {
    if (this.session.phase === 'radius') this.session.previewRadius(p.x, p.y, p.shift)
    else if (this.session.phase === 'sweep') this.session.updateSweep(p.x, p.y, p.shift)
    else return
    ctx.requestOverlay()
  }

  up(p: PointerSample, ctx: ToolContext): void {
    const down = this.downAt
    this.downAt = null
    // Drag shortcut: press at the centre, drag out, release to lock radius.
    if (
      down &&
      this.pressConsumed &&
      this.session.phase === 'radius' &&
      Math.hypot(p.sx - down.sx, p.sy - down.sy) > CLICK_PX
    ) {
      this.session.lockRadius(p.x, p.y, p.shift)
    }
    this.pressConsumed = false
    ctx.requestOverlay()
  }

  key(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (this.session.phase === 'idle') return false
    if (e.key === 'Escape') {
      this.cancel(ctx)
      return true
    }
    if (e.key === 'Backspace') {
      this.session.back()
      ctx.requestOverlay()
      return true
    }
    if (e.key === 'Enter') {
      // Full circle from the current opening (radius phase needs a preview).
      const pv = this.session.preview()
      if (pv && pv.radius >= 6) {
        this.session.fullCircle()
        this.commit(ctx)
        ctx.requestOverlay()
        return true
      }
    }
    return false
  }

  cancel(ctx: ToolContext): void {
    this.session.cancel()
    this.downAt = null
    this.pressConsumed = false
    ctx.requestOverlay()
  }

  drawOverlay(g: CanvasRenderingContext2D, zoom: number): void {
    const pv = this.session.preview()
    if (!pv) return
    const st = useSettings.getState().settings.drawing.shape
    const centre = { x: pv.cx, y: pv.cy }
    g.save()

    if (pv.radius > 0) {
      // Faint guide circle showing where the pencil leg can travel.
      g.beginPath()
      g.arc(pv.cx, pv.cy, pv.radius, 0, TAU)
      g.strokeStyle = 'rgba(15,139,120,0.35)'
      g.lineWidth = 1 / zoom
      g.setLineDash([6 / zoom, 5 / zoom])
      g.stroke()
      g.setLineDash([])

      if (pv.phase === 'sweep' && Math.abs(pv.sweep) > 0.001) {
        drawArc(g, {
          cx: pv.cx,
          cy: pv.cy,
          radius: pv.radius,
          startAngle: pv.startAngle,
          sweep: pv.sweep,
          stroke: st.stroke,
          fill: st.fill,
          strokeWidth: Math.max(1, st.strokeWidth),
          dash: st.dash,
          showCenter: false
        })
      }

      // Compass legs: hinge above the midpoint, needle at centre, pencil at
      // the current point on the circle.
      const pencil = pv.pencil
      const mx = (centre.x + pencil.x) / 2
      const my = (centre.y + pencil.y) / 2
      const dx = pencil.x - centre.x
      const dy = pencil.y - centre.y
      const dist = Math.max(1, Math.hypot(dx, dy))
      const leg = Math.min(460, Math.max(110 / zoom, pv.radius * 1.15, dist * 0.75))
      const h = Math.sqrt(Math.max(leg * leg - (dist / 2) ** 2, (leg * 0.35) ** 2))
      let px = -dy / dist
      let py = dx / dist
      if (py > 0) {
        px = -px
        py = -py
      }
      const hinge = { x: mx + px * h, y: my + py * h }
      g.strokeStyle = 'rgba(90,101,116,0.9)'
      g.lineWidth = 3 / zoom
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(hinge.x, hinge.y)
      g.lineTo(centre.x, centre.y)
      g.moveTo(hinge.x, hinge.y)
      g.lineTo(pencil.x, pencil.y)
      g.stroke()
      g.beginPath()
      g.arc(hinge.x, hinge.y, 5 / zoom, 0, TAU)
      g.fillStyle = '#5A6574'
      g.fill()
      // Radius line from needle to pencil point.
      g.beginPath()
      g.moveTo(centre.x, centre.y)
      g.lineTo(pencil.x, pencil.y)
      g.strokeStyle = 'rgba(15,139,120,0.8)'
      g.lineWidth = 1.5 / zoom
      g.stroke()
      g.beginPath()
      g.arc(pencil.x, pencil.y, 4 / zoom, 0, TAU)
      g.fillStyle = '#0F8B78'
      g.fill()
    }

    // Needle point.
    g.beginPath()
    g.arc(centre.x, centre.y, 4 / zoom, 0, TAU)
    g.fillStyle = '#0F8B78'
    g.fill()

    // Readout + step hint.
    g.font = `${13 / zoom}px Inter, sans-serif`
    g.fillStyle = 'rgba(15,139,120,0.98)'
    const hint = pv.phase === 'radius' ? t('compass.hintRadius') : t('compass.hintSweep')
    g.fillText(hint, centre.x + 14 / zoom, centre.y - 14 / zoom)
    if (pv.radius > 0) {
      const readout =
        pv.phase === 'sweep'
          ? t('compass.readout', { cm: formatRadiusCm(pv.radius), deg: sweepDegrees(pv.sweep) })
          : t('compass.radiusReadout', { cm: formatRadiusCm(pv.radius) })
      g.fillText(readout, pv.pencil.x + 12 / zoom, pv.pencil.y + 18 / zoom)
    }
    g.restore()
  }
}
