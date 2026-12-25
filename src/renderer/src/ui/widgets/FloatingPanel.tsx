import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { clampFloatingPosition } from '../../core/responsive'
import { GripHorizontal, X } from 'lucide-react'
import { useT } from '../../i18n'

const positions = new Map<string, { x: number; y: number }>()

/** A small draggable window for teaching tools. Its position is remembered for the session. */
export function FloatingPanel({ id, title, onClose, children, width, initial }: { id: string; title: string; onClose: () => void; children: ReactNode; width: number; initial: { x: number; y: number } }) {
  const t = useT()
  const [pos, setPos] = useState(() => positions.get(id) ?? initial)
  const ref = useRef<HTMLElement>(null)
  const [bounds, setBounds] = useState<{ parent: { width: number; height: number }; panel: { width: number; height: number } } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const parent = el?.parentElement
    if (!el || !parent) return
    const update = () => {
      const next = { parent: { width: parent.clientWidth, height: parent.clientHeight }, panel: { width: el.offsetWidth, height: el.offsetHeight } }
      setBounds(prev => prev && prev.parent.width === next.parent.width && prev.parent.height === next.parent.height && prev.panel.width === next.panel.width && prev.panel.height === next.panel.height ? prev : next)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(parent)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const placed = bounds ? clampFloatingPosition(pos, bounds.parent, bounds.panel) : pos

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    const startX = e.clientX
    const startY = e.clientY
    const start = placed
    const parent = ref.current?.parentElement?.getBoundingClientRect()
    const move = (ev: PointerEvent) => {
      const el = ref.current
      let x = start.x + ev.clientX - startX
      let y = start.y + ev.clientY - startY
      if (parent && el) {
        const placed = clampFloatingPosition({ x, y }, { width: parent.width, height: parent.height }, { width: el.offsetWidth, height: el.offsetHeight })
        x = placed.x
        y = placed.y
      }
      const p = { x, y }
      positions.set(id, p)
      setPos(p)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  return (
    <section ref={ref} className="floating no-canvas-wheel" style={{ left: placed.x, top: placed.y, width }} aria-label={title}>
      <header className="floating__head" onPointerDown={onDown}>
        <GripHorizontal size={14} className="floating__grip" aria-hidden="true" />
        <h2>{title}</h2>
        <button type="button" className="icon-btn icon-btn--s" aria-label={t('widget.closePanel', { title })} onClick={onClose}>
          <X size={15} />
        </button>
      </header>
      <div className="floating__body">{children}</div>
    </section>
  )
}
