import { useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, FolderPlus, MoreHorizontal, Plus } from 'lucide-react'
import { allPages, pageCount } from '../../core/document'
import { useT } from '../../i18n'
import type { Id, Section } from '../../core/model'
import { runCommand } from '../../state/commands'
import { useDoc } from '../../state/doc'
import {
  addPageToSection,
  addSection,
  deletePage,
  deleteSection,
  duplicatePage,
  moveSection,
  movePage,
  renameSection,
  toggleSectionCollapsed
} from '../../state/ops'
import { useSettings } from '../../state/settings'
import { useUi } from '../../state/ui'
import { ContextMenu, cx, IconButton, type MenuItem } from '../primitives'
import { Thumbnail } from './Thumbnail'

const DRAG_TYPE = 'application/x-tb-page'

function SectionHeader({ section, index, total }: { section: Section; index: number; total: number }) {
  const t = useT()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(section.name)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [dropHover, setDropHover] = useState(false)
  const docPages = useDoc((s) => pageCount(s.doc))
  const items: MenuItem[] = [
    { label: t('pages.renameSection'), onSelect: () => setEditing(true) },
    { label: t('pages.addPageToSection'), onSelect: () => addPageToSection(section.id) },
    { separator: true, label: '' },
    { label: t('pages.moveSectionUp'), disabled: index === 0, onSelect: () => moveSection(section.id, -1) },
    { label: t('pages.moveSectionDown'), disabled: index === total - 1, onSelect: () => moveSection(section.id, 1) },
    { separator: true, label: '' },
    { label: t('pages.removeSectionKeep'), disabled: total <= 1, onSelect: () => deleteSection(section.id, true) },
    {
      label: t('pages.deleteSectionPages'),
      danger: true,
      disabled: total <= 1 || docPages - section.pages.length < 1,
      onSelect: () =>
        useUi.getState().openDialog({
          kind: 'confirm',
          title: t('pages.deleteSectionTitle', { name: section.name }),
          message: section.pages.length === 1 ? t('pages.deleteSectionMessageOne') : t('pages.deleteSectionMessageMany', { count: section.pages.length }),
          confirmLabel: t('pages.deleteSection'),
          danger: true,
          onConfirm: () => deleteSection(section.id, false)
        })
    }
  ]
  return (
    <div
      className={cx('section-head', dropHover && 'is-drop')}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(DRAG_TYPE)) {
          e.preventDefault()
          setDropHover(true)
        }
      }}
      onDragLeave={() => setDropHover(false)}
      onDrop={(e) => {
        setDropHover(false)
        const id = e.dataTransfer.getData(DRAG_TYPE)
        if (id) movePage(id, section.id, section.pages.length)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        setMenu({ x: e.clientX, y: e.clientY })
      }}
    >
      <button type="button" className="section-head__toggle" onClick={() => toggleSectionCollapsed(section.id)} aria-expanded={!section.collapsed} aria-label={section.collapsed ? t('pages.expand', { name: section.name }) : t('pages.collapse', { name: section.name })}>
        {section.collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
      </button>
      {editing ? (
        <input
          className="section-head__input"
          autoFocus
          value={name}
          aria-label={t('pages.sectionName')}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            setEditing(false)
            renameSection(section.id, name)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            if (e.key === 'Escape') {
              setName(section.name)
              setEditing(false)
            }
          }}
        />
      ) : (
        <span className="section-head__name" onDoubleClick={() => setEditing(true)} title={t('pages.renameHint')}>
          {section.name}
        </span>
      )}
      <span className="section-head__count">{section.pages.length}</span>
      <IconButton label={t('pages.sectionOptions')} size="s" onClick={(e) => {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
        setMenu({ x: r.left, y: r.bottom + 4 })
      }}>
        <MoreHorizontal size={15} />
      </IconButton>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} />}
    </div>
  )
}

export function PagesPanel() {
  const t = useT()
  const sections = useDoc((s) => s.doc.sections)
  const pageId = useDoc((s) => s.pageId)
  const width = useUi((s) => s.pagesWidth)
  const [menu, setMenu] = useState<{ x: number; y: number; id: Id } | null>(null)
  const [drop, setDrop] = useState<{ id: Id; after: boolean } | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const doc = useDoc((s) => s.doc)
  const all = useMemo(() => allPages(doc), [doc])
  const numberOf = useMemo(() => new Map(all.map((p, i) => [p.id, i + 1])), [all])
  const thumbW = width - 44

  const pageMenu = (id: Id): MenuItem[] => [
    { label: t('command.page.duplicate'), onSelect: () => duplicatePage(id) },
    {
      label: t('command.page.background'),
      onSelect: () => {
        useDoc.getState().goToPage(id)
        useUi.getState().setDrawer('background')
      }
    },
    {
      label: t('command.page.setup'),
      onSelect: () => {
        useDoc.getState().goToPage(id)
        runCommand('page.setup')
      }
    },
    { separator: true, label: '' },
    {
      label: t('command.page.delete'),
      danger: true,
      disabled: all.length <= 1,
      onSelect: () => {
        const page = all.find((p) => p.id === id)
        if (page && page.objects.length && useSettings.getState().settings.confirmPageDelete) {
          useUi.getState().openDialog({
            kind: 'confirm',
            title: t('pages.deletePageTitle', { n: numberOf.get(id) ?? '' }),
            message: t('pages.deletePageMessage'),
            confirmLabel: t('command.page.delete'),
            danger: true,
            onConfirm: () => deletePage(id)
          })
        } else deletePage(id)
      }
    }
  ]

  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = all.findIndex((p) => p.id === pageId)
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault()
      useDoc.getState().goToIndex(i + 1)
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault()
      useDoc.getState().goToIndex(i - 1)
    }
  }

  return (
    <aside className="pages" style={{ width }} aria-label={t('pages.title')}>
      <div className="pages__head">
        <span className="pages__title">{t('pages.title')}</span>
        <span className="pages__total">{all.length}</span>
        <div className="pages__actions">
          <IconButton label={t('pages.newSection')} size="s" onClick={addSection}>
            <FolderPlus size={16} />
          </IconButton>
          <IconButton label={t('command.page.new')} size="s" onClick={() => runCommand('page.new')}>
            <Plus size={17} />
          </IconButton>
        </div>
      </div>
      <div className="pages__list" ref={listRef} role="listbox" aria-label={t('pages.lessonPages')} tabIndex={0} onKeyDown={onKeyDown}>
        {sections.map((section, si) => (
          <div key={section.id} className="section">
            {(sections.length > 1 || section.name !== 'Section 1') && <SectionHeader section={section} index={si} total={sections.length} />}
            {!section.collapsed &&
              section.pages.map((page, pi) => {
                const n = numberOf.get(page.id)!
                const isDrop = drop?.id === page.id
                return (
                  <div
                    key={page.id}
                    role="option"
                    aria-selected={page.id === pageId}
                    aria-label={t('pages.pageN', { n })}
                    className={cx('thumb', page.id === pageId && 'is-current', isDrop && (drop!.after ? 'drop-after' : 'drop-before'))}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(DRAG_TYPE, page.id)
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onDragOver={(e) => {
                      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
                      e.preventDefault()
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                      setDrop({ id: page.id, after: e.clientY > r.top + r.height / 2 })
                    }}
                    onDragLeave={() => setDrop(null)}
                    onDrop={(e) => {
                      const id = e.dataTransfer.getData(DRAG_TYPE)
                      const after = drop?.after ?? false
                      setDrop(null)
                      if (id && id !== page.id) movePage(id, section.id, pi + (after ? 1 : 0))
                    }}
                    onDragEnd={() => setDrop(null)}
                    onClick={() => {
                      useDoc.getState().goToPage(page.id)
                      if (window.matchMedia('(max-width: 900px)').matches) useUi.getState().set({ pagesOpen: false })
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      setMenu({ x: e.clientX, y: e.clientY, id: page.id })
                    }}
                  >
                    <span className="thumb__num">{n}</span>
                    <div className="thumb__frame">
                      <Thumbnail page={page} width={thumbW} />
                    </div>
                  </div>
                )
              })}
            {!section.collapsed && section.pages.length === 0 && (
              <button type="button" className="section__empty" onClick={() => addPageToSection(section.id)}>
                <Plus size={14} /> {t('pages.addPage')}
              </button>
            )}
          </div>
        ))}
        <button type="button" className="pages__add" onClick={() => runCommand('page.new')}>
          <Plus size={16} /> {t('command.page.new')}
        </button>
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={pageMenu(menu.id)} onClose={() => setMenu(null)} />}
    </aside>
  )
}
