import { useEffect, useMemo, useRef, useState } from 'react'
import { Eye, EyeOff, LocateFixed, Minus, Plus, Trash2 } from 'lucide-react'
import {
  compileCurve,
  dataToPixel,
  DEFAULT_GRAPH_VIEW,
  formatCurveEquation,
  formatTick,
  GraphError,
  GRAPH_COLORS,
  niceTicks,
  panView,
  sampleCurve,
  zoomView,
  type GraphView
} from '../../core/graph'
import { useT } from '../../i18n'
import { placeLiveResult, useLiveSeed } from '../../state/liveEdit'
import { useUi } from '../../state/ui'
import { Button, cx } from '../primitives'

const MAX_FUNCTIONS = 8
const PLOT_W = 356
const PLOT_H = 300

interface GraphRow {
  id: number
  expr: string
  color: string
  visible: boolean
}

let nextRowId = 3

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

export function GraphWidget() {
  const t = useT()
  const dark = useUi((s) => s.dark)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dragRef = useRef<{ x: number; y: number } | null>(null)
  const [view, setView] = useState<GraphView>(DEFAULT_GRAPH_VIEW)
  const [rows, setRows] = useState<GraphRow[]>([
    { id: 1, expr: 'x^2', color: GRAPH_COLORS[0], visible: true },
    { id: 2, expr: 'sin(x)', color: GRAPH_COLORS[1], visible: true }
  ])

  const compiled = useMemo(
    () =>
      rows.map((row) => {
        if (!row.expr.trim()) return { row, curve: null, error: null as string | null }
        try {
          return { row, curve: compileCurve(row.expr), error: null as string | null }
        } catch (err) {
          const code = err instanceof GraphError ? err.code : 'unexpected'
          return { row, curve: null, error: t(`graph.invalid.${code}`) }
        }
      }),
    [rows, t]
  )

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = PLOT_W * dpr
    canvas.height = PLOT_H * dpr
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)

    ctx.fillStyle = cssVar('--c-surface-2') || '#f5f6f8'
    ctx.fillRect(0, 0, PLOT_W, PLOT_H)

    const xTicks = niceTicks(view.xMin, view.xMax, 10)
    const yTicks = niceTicks(view.yMin, view.yMax, 8)
    ctx.strokeStyle = cssVar('--c-border') || '#dde1e6'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (const v of xTicks.ticks) {
      const { x } = dataToPixel(view, PLOT_W, PLOT_H, { x: v, y: 0 })
      ctx.moveTo(Math.round(x) + 0.5, 0)
      ctx.lineTo(Math.round(x) + 0.5, PLOT_H)
    }
    for (const v of yTicks.ticks) {
      const { y } = dataToPixel(view, PLOT_W, PLOT_H, { x: 0, y: v })
      ctx.moveTo(0, Math.round(y) + 0.5)
      ctx.lineTo(PLOT_W, Math.round(y) + 0.5)
    }
    ctx.stroke()

    // Axes (only when zero is inside the view).
    ctx.strokeStyle = cssVar('--c-text-3') || '#848c98'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    if (view.xMin <= 0 && view.xMax >= 0) {
      const { x } = dataToPixel(view, PLOT_W, PLOT_H, { x: 0, y: 0 })
      ctx.moveTo(x, 0)
      ctx.lineTo(x, PLOT_H)
    }
    if (view.yMin <= 0 && view.yMax >= 0) {
      const { y } = dataToPixel(view, PLOT_W, PLOT_H, { x: 0, y: 0 })
      ctx.moveTo(0, y)
      ctx.lineTo(PLOT_W, y)
    }
    ctx.stroke()

    // Tick labels, pinned to the axes when visible, else to the edges.
    ctx.fillStyle = cssVar('--c-text-3') || '#848c98'
    ctx.font = '10px system-ui, sans-serif'
    const axisYPx = view.yMin <= 0 && view.yMax >= 0 ? dataToPixel(view, PLOT_W, PLOT_H, { x: 0, y: 0 }).y : PLOT_H
    const axisXPx = view.xMin <= 0 && view.xMax >= 0 ? dataToPixel(view, PLOT_W, PLOT_H, { x: 0, y: 0 }).x : 0
    ctx.textAlign = 'center'
    for (const v of xTicks.ticks) {
      if (v === 0) continue
      const { x } = dataToPixel(view, PLOT_W, PLOT_H, { x: v, y: 0 })
      ctx.fillText(formatTick(v, xTicks.step), x, Math.min(PLOT_H - 4, axisYPx + 13))
    }
    ctx.textAlign = 'left'
    for (const v of yTicks.ticks) {
      if (v === 0) continue
      const { y } = dataToPixel(view, PLOT_W, PLOT_H, { x: 0, y: v })
      ctx.fillText(formatTick(v, yTicks.step), Math.min(PLOT_W - 28, axisXPx + 4), y - 3)
    }

    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, PLOT_W, PLOT_H)
    ctx.clip()
    ctx.lineWidth = 2.5
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    for (const { row, curve } of compiled) {
      if (!curve || !row.visible) continue
      ctx.strokeStyle = row.color
      for (const segment of sampleCurve(curve, view, PLOT_W * 2)) {
        ctx.beginPath()
        segment.forEach((p, i) => {
          const px = dataToPixel(view, PLOT_W, PLOT_H, p)
          if (i === 0) ctx.moveTo(px.x, px.y)
          else ctx.lineTo(px.x, px.y)
        })
        ctx.stroke()
      }
    }
    ctx.restore()
  }, [compiled, view, dark])

  // Wheel zoom at the cursor; non-passive so the board never sees it.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = canvas.getBoundingClientRect()
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
      setView((v) => zoomView(v, factor, e.clientX - rect.left, e.clientY - rect.top, PLOT_W, PLOT_H))
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [])

  const patchRow = (id: number, patch: Partial<GraphRow>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))

  const placeOnPage = () => {
    const lines = compiled
      .filter((c) => c.curve && c.row.visible)
      .map((c) => formatCurveEquation(c.row.expr, c.curve!.kind))
    if (!lines.length) return
    placeLiveResult('graph', lines.join('\n'), { rows: rows.map(({ expr, color, visible }) => ({ expr, color, visible })) })
  }

  const updating = useLiveSeed('graph', (s) => {
    setRows(s.rows.map((r) => ({ ...r, id: nextRowId++ })))
  })

  return (
    <div className="graph">
      <canvas
        ref={canvasRef}
        className="graph__plot"
        style={{ width: PLOT_W, height: PLOT_H }}
        role="img"
        aria-label={t('graph.canvasLabel')}
        onPointerDown={(e) => {
          dragRef.current = { x: e.clientX, y: e.clientY }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const drag = dragRef.current
          if (!drag) return
          const dx = e.clientX - drag.x
          const dy = e.clientY - drag.y
          dragRef.current = { x: e.clientX, y: e.clientY }
          setView((v) => panView(v, dx, dy, PLOT_W, PLOT_H))
        }}
        onPointerUp={() => (dragRef.current = null)}
        onPointerCancel={() => (dragRef.current = null)}
        onDoubleClick={() => setView(DEFAULT_GRAPH_VIEW)}
      />
      <div className="row">
        <Button small variant="ghost" aria-label={t('graph.zoomOut')} onClick={() => setView((v) => zoomView(v, 1 / 1.4, PLOT_W / 2, PLOT_H / 2, PLOT_W, PLOT_H))}>
          <Minus size={14} />
        </Button>
        <Button small variant="ghost" aria-label={t('graph.zoomIn')} onClick={() => setView((v) => zoomView(v, 1.4, PLOT_W / 2, PLOT_H / 2, PLOT_W, PLOT_H))}>
          <Plus size={14} />
        </Button>
        <Button small variant="ghost" onClick={() => setView(DEFAULT_GRAPH_VIEW)}>
          <LocateFixed size={14} /> {t('graph.resetView')}
        </Button>
        <span className="spacer" />
        <Button small disabled={!compiled.some((c) => c.curve && c.row.visible)} onClick={placeOnPage}>
          {t(updating ? 'live.updateOnPage' : 'graph.placeOnPage')}
        </Button>
      </div>
      <ul className="graph__rows">
        {compiled.map(({ row, curve, error }, i) => (
          <li key={row.id} className="graph__row">
            <div className="graph__row-main">
              <input
                type="color"
                className="graph__color"
                value={row.color}
                aria-label={t('graph.colorLabel', { n: i + 1 })}
                onChange={(e) => patchRow(row.id, { color: e.target.value })}
              />
              <span className="graph__prefix" aria-hidden="true">
                {curve?.kind === 'polar'
                  ? 'r ='
                  : curve?.kind === 'implicit' || curve?.kind === 'parametric' || row.expr.includes('=')
                    ? ''
                    : 'y ='}
              </span>
              <input
                className={cx('graph__expr', error && 'is-error')}
                dir="ltr"
                value={row.expr}
                placeholder={t('graph.placeholder')}
                aria-label={t('graph.functionLabel', { n: i + 1 })}
                aria-invalid={!!error}
                spellCheck={false}
                onChange={(e) => patchRow(row.id, { expr: e.target.value })}
              />
              <button
                type="button"
                className="icon-btn icon-btn--s"
                aria-label={t(row.visible ? 'graph.hideFunction' : 'graph.showFunction', { n: i + 1 })}
                onClick={() => patchRow(row.id, { visible: !row.visible })}
              >
                {row.visible ? <Eye size={15} /> : <EyeOff size={15} />}
              </button>
              <button
                type="button"
                className="icon-btn icon-btn--s"
                aria-label={t('graph.removeFunction', { n: i + 1 })}
                disabled={rows.length <= 1}
                onClick={() => setRows((rs) => rs.filter((r) => r.id !== row.id))}
              >
                <Trash2 size={15} />
              </button>
            </div>
            {curve && !error && <div className="graph__kind">{t(`graph.kind.${curve.kind}`)}</div>}
            {error && (
              <div className="graph__error" role="alert">
                {error}
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="row">
        <Button
          small
          disabled={rows.length >= MAX_FUNCTIONS}
          onClick={() =>
            setRows((rs) => [...rs, { id: nextRowId++, expr: '', color: GRAPH_COLORS[rs.length % GRAPH_COLORS.length], visible: true }])
          }
        >
          <Plus size={14} /> {t('graph.addFunction')}
        </Button>
      </div>
      <p className="graph__hint">{t('graph.hint')}</p>
    </div>
  )
}
