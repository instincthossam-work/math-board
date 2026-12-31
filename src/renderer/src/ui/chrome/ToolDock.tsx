import { useRef, useState } from 'react'
import { AlarmClock, BookOpen, Video, Disc, Blocks, ChartColumn, LoaderPinwheel, Calculator, ChartPie, ChartSpline, Clock, Compass, Files, FileUp, Image, Library, Scale, Search, Shuffle, Sigma, Sun, Table, Triangle, TriangleRight, Ruler, Blinds, ChevronUp, Pointer } from 'lucide-react'
import { SHAPE_KINDS } from '../../core/model'
import { classroomSections, groupDockItems, type ClassroomEntry } from '../../core/toolGroups'
import { runCommand, setTool } from '../../state/commands'
import { useDoc } from '../../state/doc'
import { useSettings, type ToolbarItemId } from '../../state/settings'
import { useUi, type ToolId, type WidgetId } from '../../state/ui'
import { cx, IconButton, Popover, useCommandTip } from '../primitives'
import { ShapeIcon, TOOL_ICONS } from './icons'
import { useT } from '../../i18n'

const TOOL_COMMANDS: Partial<Record<ToolbarItemId, string>> = {
  select: 'tool.select',
  lasso: 'tool.lasso',
  pan: 'tool.pan',
  pen: 'tool.pen',
  highlighter: 'tool.highlighter',
  eraser: 'tool.eraser',
  shape: 'tool.shape',
  line: 'tool.line',
  polygon: 'tool.polygon',
  compass: 'tool.compass',
  text: 'tool.text',
  math: 'tool.math',
  laser: 'tool.laser',
  undo: 'edit.undo',
  redo: 'edit.redo',
  resources: 'view.resources'
}

const CLASSROOM_ICONS: Record<WidgetId | 'resources' | 'compass' | 'laser', React.ReactNode> = {
  timer: <Clock size={18} />,
  calculator: <Calculator size={18} />,
  graph: <ChartSpline size={18} />,
  picker: <Shuffle size={18} />,
  clock: <AlarmClock size={18} />,
  fraction: <ChartPie size={18} />,
  placevalue: <Blocks size={18} />,
  spinner: <LoaderPinwheel size={18} />,
  statistics: <ChartColumn size={18} />,
  balance: <Scale size={18} />,
  camera: <Video size={18} />,
  recorder: <Disc size={18} />,
  ruler: <Ruler size={18} />,
  protractor: <Triangle size={18} />,
  compass: <Compass size={18} />,
  setsquare: <TriangleRight size={18} />,
  magnifier: <Search size={18} />,
  spotlight: <Sun size={18} />,
  shade: <Blinds size={18} />,
  laser: <Pointer size={18} />,
  resources: <Library size={18} />
}

function activateClassroomEntry(e: ClassroomEntry) {
  if (e.kind === 'command') runCommand(e.command)
  else if (e.kind === 'tool') runCommand(`tool.${e.id}`)
  else useUi.getState().toggleWidget(e.id)
}

function ToolButton({ item, onMore }: { item: ToolbarItemId; onMore?: (el: HTMLElement) => void }) {
  const t = useT()
  const tool = useUi((s) => s.tool)
  const shapeKind = useSettings((s) => s.settings.drawing.shape.kind)
  const canUndo = useDoc((s) => s.history.past.length > 0)
  const canRedo = useDoc((s) => s.history.future.length > 0)
  const drawer = useUi((s) => s.drawer)
  const cmd = TOOL_COMMANDS[item]
  const labels: Partial<Record<ToolbarItemId, string>> = { insert: t('dock.insert'), teaching: t('dock.teachingTools'), resources: t('dock.resourceLibrary') }
  const tip = useCommandTip(cmd ?? item, labels[item])
  const Icon = TOOL_ICONS[item]
  const isTool = cmd?.startsWith('tool.')
  const active = isTool ? tool === (item as ToolId) : item === 'resources' ? drawer === 'resources' : undefined
  const hasMenu = item === 'shape' || item === 'insert' || item === 'teaching'
  const disabled = (item === 'undo' && !canUndo) || (item === 'redo' && !canRedo)
  const dockLeft = useSettings((s) => s.settings.toolbar.position === 'left')
  return (
    <IconButton
      label={tip}
      size="l"
      active={active}
      disabled={disabled}
      tipSide={dockLeft ? 'right' : 'top'}
      className={cx('dock__btn', hasMenu && 'has-menu')}
      data-tool={item}
      onClick={(e) => {
        const el = e.currentTarget as HTMLElement
        if (item === 'shape') {
          if (tool === 'shape') onMore?.(el)
          else setTool('shape')
        } else if (hasMenu) onMore?.(el)
        else if (cmd) runCommand(cmd)
      }}
      onContextMenu={(e) => {
        if (hasMenu) {
          e.preventDefault()
          onMore?.(e.currentTarget as HTMLElement)
        }
      }}
    >
      {item === 'shape' ? <ShapeIcon kind={shapeKind} size={22} /> : Icon ? <Icon size={21} strokeWidth={1.9} /> : null}
      {hasMenu && <ChevronUp size={10} className="dock__chevron" aria-hidden="true" />}
    </IconButton>
  )
}

export function ToolDock() {
  const t = useT()
  const items = useSettings((s) => s.settings.toolbar.items)
  const dockLeft = useSettings((s) => s.settings.toolbar.position === 'left')
  const [menu, setMenu] = useState<{ kind: 'shape' | 'insert' | 'teaching'; el: HTMLElement } | null>(null)
  const shapeKind = useSettings((s) => s.settings.drawing.shape.kind)
  const widgets = useUi((s) => s.widgets)
  const tool = useUi((s) => s.tool)
  const ref = useRef<HTMLDivElement>(null)
  const close = () => setMenu(null)

  // One home per action: labelled groups in a fixed order; undo/redo live in the top bar.
  const groups = groupDockItems(items)
  const sections = classroomSections(items)

  return (
    <>
      <nav ref={ref} className={cx('dock', dockLeft && 'dock--left')} aria-label={t('chrome.tools')} tabIndex={0}>
        {groups.map((g) => (
          <div key={g.id} className="dock__group" role="group" aria-label={t(g.labelKey)} data-group={g.id}>
            {g.items.map((it) => (
              <ToolButton key={it} item={it} onMore={(el) => setMenu({ kind: it as 'shape' | 'insert' | 'teaching', el })} />
            ))}
          </div>
        ))}
      </nav>

      <Popover anchor={menu?.el ?? null} open={menu?.kind === 'shape'} onClose={close} placement={dockLeft ? 'right' : 'top'} className="flyout">
        <div className="flyout__title">{t('dock.shapes')}</div>
        <div className="shape-grid">
          {SHAPE_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className={cx('shape-grid__item', k === shapeKind && 'is-active')}
              aria-label={t(`shape.${k}`)}
              data-tip={t(`shape.${k}`)}
              onClick={() => {
                useSettings.getState().updateDrawing('shape', { kind: k })
                setTool('shape')
                close()
              }}
            >
              <ShapeIcon kind={k} size={24} />
            </button>
          ))}
        </div>
        <div className="flyout__hint">{t('dock.shapesHint')}</div>
      </Popover>

      <Popover anchor={menu?.el ?? null} open={menu?.kind === 'insert'} onClose={close} placement={dockLeft ? 'right' : 'top'} className="flyout">
        <div className="flyout__title">{t('dock.insert')}</div>
        <div className="flyout__list">
          {[
            { label: t('dock.insertImage'), icon: <Image size={18} />, cmd: 'insert.image' },
            { label: t('dock.insertTable'), icon: <Table size={18} />, cmd: 'insert.table' },
            { label: t('dock.insertMath'), icon: <Sigma size={18} />, cmd: 'insert.math' },
            { label: t('dock.insertMemo'), icon: <BookOpen size={18} />, cmd: 'insert.memo' },
            { label: t('dock.insertPdf'), icon: <FileUp size={18} />, cmd: 'file.importPdf' },
            { label: t('dock.pdfStudio'), icon: <Files size={18} />, cmd: 'file.pdfStudio' }
          ].map((x) => (
            <button
              key={x.cmd}
              type="button"
              data-insert-cmd={x.cmd}
              className="flyout__item"
              onClick={() => {
                close()
                runCommand(x.cmd)
              }}
            >
              {x.icon}
              <span>{x.label}</span>
            </button>
          ))}
        </div>
      </Popover>

      <Popover anchor={menu?.el ?? null} open={menu?.kind === 'teaching'} onClose={close} placement={dockLeft ? 'right' : 'top'} className="flyout">
        <div className="flyout__title">{t('dock.teachingTools')}</div>
        <div className="flyout__sections">
          {sections.map((s) => (
            <section key={s.id} className="flyout__section" data-section={s.id} aria-labelledby={`flyout-sec-${s.id}`}>
              <h3 id={`flyout-sec-${s.id}`} className="flyout__section-title">
                {t(s.labelKey)}
              </h3>
              <div className="flyout__grid">
                {s.entries.map((x) => {
                  const active = x.kind === 'widget' ? widgets.includes(x.id) : x.kind === 'tool' ? tool === x.id : false
                  return (
                    <button
                      key={x.id}
                      type="button"
                      data-entry={x.id}
                      aria-pressed={x.kind === 'command' ? undefined : active}
                      className={cx('flyout__tile', active && 'is-active')}
                      onClick={() => {
                        close()
                        activateClassroomEntry(x)
                      }}
                    >
                      {CLASSROOM_ICONS[x.id]}
                      <span>{t(x.labelKey)}</span>
                    </button>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      </Popover>
    </>
  )
}
