import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, RotateCcw, X } from 'lucide-react'
import { COMMANDS, type CommandCategory } from '../../../../shared/commands'
import { findPresetFor, PAGE_SIZE_PRESETS, PATTERN_KINDS, type PenStyle } from '../../core/model'
import { assignBinding, bindingFromEvent, clearBinding, findConflicts, formatBinding } from '../../core/shortcuts'
import { FONT_OPTIONS } from '../../core/text'
import { isMac } from '../../platform'
import { ALL_TOOLBAR_ITEMS, DEFAULT_HIGHLIGHTERS, DEFAULT_PALETTE, defaultSettings, useSettings, type AppSettings, type ThemePref, type ToolbarItemId } from '../../state/settings'
import { useUi } from '../../state/ui'
import { Button, cx, Dialog, Field, Segmented, Toggle } from '../primitives'
import { useKeymap } from '../useKeymap'
import { useT, type Locale } from '../../i18n'

type Tab = 'general' | 'lessons' | 'drawing' | 'colours' | 'toolbar' | 'shortcuts'

const TABS: { id: Tab; labelKey: string }[] = [
  { id: 'general', labelKey: 'settings.tab.general' },
  { id: 'lessons', labelKey: 'settings.tab.lessons' },
  { id: 'drawing', labelKey: 'settings.tab.drawing' },
  { id: 'colours', labelKey: 'settings.tab.colours' },
  { id: 'toolbar', labelKey: 'settings.tab.toolbar' },
  { id: 'shortcuts', labelKey: 'settings.tab.shortcuts' }
]

function useUpdate() {
  return useSettings((s) => s.update)
}

function GeneralTab() {
  const s = useSettings((x) => x.settings)
  const update = useUpdate()
  const t = useT()
  return (
    <div className="settings-section">
      <Field label={t('settings.language')}>
        <Segmented<Locale>
          label={t('settings.language')}
          value={s.language}
          onChange={(v) => update((x) => ({ ...x, language: v }))}
          options={[
            { value: 'en', label: t('settings.language.en') },
            { value: 'ar', label: t('settings.language.ar') }
          ]}
        />
      </Field>
      <Field label={t('settings.appearance')}>
        <Segmented<ThemePref>
          label={t('settings.appearance')}
          value={s.theme}
          onChange={(v) => update((x) => ({ ...x, theme: v }))}
          options={[
            { value: 'system', label: t('settings.theme.system') },
            { value: 'light', label: t('settings.theme.light') },
            { value: 'dark', label: t('settings.theme.dark') }
          ]}
        />
      </Field>
      <Toggle checked={s.pressure} onChange={(v) => update((x) => ({ ...x, pressure: v }))} label={t('settings.pressure')} hint={t('settings.pressureHint')} />
      <Field label={t('settings.touch')}>
        <Segmented<'draw' | 'pan'>
          label={t('settings.touch')}
          value={s.touchAction}
          onChange={(v) => update((x) => ({ ...x, touchAction: v }))}
          options={[
            { value: 'draw', label: t('settings.touch.draw') },
            { value: 'pan', label: t('settings.touch.pan') }
          ]}
        />
        <span className="field__hint">{t('settings.touchHint')}</span>
      </Field>
      <Toggle checked={s.recovery} onChange={(v) => update((x) => ({ ...x, recovery: v }))} label={t('settings.recovery')} hint={t('settings.recoveryHint')} />
      <Toggle checked={s.confirmPageDelete} onChange={(v) => update((x) => ({ ...x, confirmPageDelete: v }))} label={t('settings.confirmPageDelete')} />
    </div>
  )
}

function LessonsTab() {
  const t = useT()
  const s = useSettings((x) => x.settings)
  const update = useUpdate()
  const preset = findPresetFor(s.pageSize.width, s.pageSize.height)?.id ?? 'custom'
  return (
    <div className="settings-section">
      <Field label={t('settings.defaultPageSize')}>
        <select
          className="select select--wide"
          value={preset}
          onChange={(e) => {
            const p = PAGE_SIZE_PRESETS.find((x) => x.id === e.target.value)
            if (p) update((x) => ({ ...x, pageSize: { width: p.width, height: p.height } }))
          }}
        >
          {PAGE_SIZE_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {t(`preset.${p.id}`)} ({p.width} × {p.height})
            </option>
          ))}
          {preset === 'custom' && <option value="custom">{t('settings.customSize', { w: s.pageSize.width, h: s.pageSize.height })}</option>}
        </select>
      </Field>
      <Field label={t('settings.defaultBgColour')}>
        <input type="color" className="color-input" value={s.background.color} onChange={(e) => update((x) => ({ ...x, background: { ...x.background, color: e.target.value.toUpperCase() } }))} />
      </Field>
      <Field label={t('settings.defaultBgPattern')}>
        <select className="select select--wide" value={s.background.pattern} onChange={(e) => update((x) => ({ ...x, background: { ...x.background, pattern: e.target.value as AppSettings['background']['pattern'] } }))}>
          {PATTERN_KINDS.map((p) => (
            <option key={p} value={p}>
              {t(`pattern.${p}`)}
            </option>
          ))}
        </select>
      </Field>
      <p className="dialog__hint">{t('settings.lessonsHint')}</p>
    </div>
  )
}

function DrawingTab() {
  const t = useT()
  const d = useSettings((x) => x.settings.drawing)
  const upd = useSettings((x) => x.updateDrawing)
  return (
    <div className="settings-section settings-grid">
      <h3>{t('settings.drawing.pen')}</h3>
      <Field label={t('prop.colour')}>
        <input type="color" className="color-input" value={d.pen.color} onChange={(e) => upd('pen', { color: e.target.value.toUpperCase() })} />
      </Field>
      <Field label={t('prop.thickness')}>
        <input className="input" type="number" min={1} max={60} value={d.pen.width} onChange={(e) => upd('pen', { width: Math.max(1, Math.min(60, Number(e.target.value) || 1)) })} />
      </Field>
      <Field label={t('settings.type')}>
        <Segmented<PenStyle>
          label={t('prop.penType')}
          value={d.pen.style}
          onChange={(v) => upd('pen', { style: v })}
          options={[
            { value: 'pen', label: t('settings.penStyle.pen') },
            { value: 'calligraphy', label: t('settings.penStyle.calligraphy') },
            { value: 'marker', label: t('settings.penStyle.marker') },
            { value: 'dashed', label: t('settings.penStyle.dashed') }
          ]}
        />
      </Field>
      <h3>{t('settings.drawing.highlighter')}</h3>
      <Field label={t('prop.colour')}>
        <input type="color" className="color-input" value={d.highlighter.color} onChange={(e) => upd('highlighter', { color: e.target.value.toUpperCase() })} />
      </Field>
      <Field label={t('prop.thickness')}>
        <input className="input" type="number" min={4} max={80} value={d.highlighter.width} onChange={(e) => upd('highlighter', { width: Math.max(4, Math.min(80, Number(e.target.value) || 4)) })} />
      </Field>
      <span />
      <h3>{t('settings.drawing.eraser')}</h3>
      <Field label={t('settings.eraserSizePx')}>
        <input className="input" type="number" min={4} max={200} value={d.eraser.size} onChange={(e) => upd('eraser', { size: Math.max(4, Math.min(200, Number(e.target.value) || 4)) })} />
      </Field>
      <Field label={t('settings.mode')}>
        <Segmented
          label={t('prop.eraserMode')}
          value={d.eraser.mode}
          onChange={(v) => upd('eraser', { mode: v })}
          options={[
            { value: 'partial', label: t('prop.eraser.partial') },
            { value: 'object', label: t('prop.eraser.wholeObject') }
          ]}
        />
      </Field>
      <span />
      <h3>{t('settings.drawing.text')}</h3>
      <Field label={t('prop.font')}>
        <select className="select select--wide" value={d.text.fontFamily} onChange={(e) => upd('text', { fontFamily: e.target.value })}>
          {FONT_OPTIONS.map((f) => (
            <option key={f.family} value={f.family}>
              {f.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t('prop.size')}>
        <input className="input" type="number" min={8} max={300} value={d.text.fontSize} onChange={(e) => upd('text', { fontSize: Math.max(8, Math.min(300, Number(e.target.value) || 8)) })} />
      </Field>
      <Field label={t('prop.colour')}>
        <input type="color" className="color-input" value={d.text.color} onChange={(e) => upd('text', { color: e.target.value.toUpperCase() })} />
      </Field>
      <h3>{t('settings.drawing.shapesEquations')}</h3>
      <Field label={t('settings.shapeOutlineWidth')}>
        <input className="input" type="number" min={0} max={40} value={d.shape.strokeWidth} onChange={(e) => upd('shape', { strokeWidth: Math.max(0, Math.min(40, Number(e.target.value) || 0)) })} />
      </Field>
      <Field label={t('prop.equationSize')}>
        <input className="input" type="number" min={12} max={300} value={d.math.fontSize} onChange={(e) => upd('math', { fontSize: Math.max(12, Math.min(300, Number(e.target.value) || 12)) })} />
      </Field>
      <span />
      <div className="settings-grid__full">
        <Button
          variant="ghost"
          small
          onClick={() => useSettings.getState().update((x) => ({ ...x, drawing: defaultSettings().drawing }))}
        >
          <RotateCcw size={14} /> {t('settings.restoreDrawing')}
        </Button>
      </div>
    </div>
  )
}

function ColoursTab() {
  const t = useT()
  const s = useSettings((x) => x.settings)
  const update = useUpdate()
  const setAt = (key: 'palette' | 'highlighterPalette', i: number, c: string) =>
    update((x) => {
      const arr = x[key].slice()
      arr[i] = c.toUpperCase()
      return { ...x, [key]: arr }
    })
  return (
    <div className="settings-section">
      <Field label={t('settings.inkPalette')} hint={t('settings.inkPaletteHint')}>
        <div className="palette-edit">
          {s.palette.map((c, i) => (
            <label key={i} className="palette-edit__swatch" style={{ background: c }} aria-label={t('settings.paletteColour', { n: i + 1 })}>
              <input type="color" value={c} onChange={(e) => setAt('palette', i, e.target.value)} />
            </label>
          ))}
        </div>
      </Field>
      <Field label={t('settings.highlighterPalette')}>
        <div className="palette-edit">
          {s.highlighterPalette.map((c, i) => (
            <label key={i} className="palette-edit__swatch" style={{ background: c }} aria-label={t('settings.highlighterColour', { n: i + 1 })}>
              <input type="color" value={c} onChange={(e) => setAt('highlighterPalette', i, e.target.value)} />
            </label>
          ))}
        </div>
      </Field>
      <Button variant="ghost" small onClick={() => update((x) => ({ ...x, palette: [...DEFAULT_PALETTE], highlighterPalette: [...DEFAULT_HIGHLIGHTERS] }))}>
        <RotateCcw size={14} /> {t('settings.restoreColours')}
      </Button>
    </div>
  )
}

function ToolbarTab() {
  const t = useT()
  const tb = useSettings((x) => x.settings.toolbar)
  const update = useUpdate()
  const set = (items: ToolbarItemId[]) => update((x) => ({ ...x, toolbar: { ...x.toolbar, items } }))
  const hidden = ALL_TOOLBAR_ITEMS.filter((i) => !tb.items.includes(i.id))
  const label = (id: ToolbarItemId) => t(`toolbar.${id}`)
  return (
    <div className="settings-section">
      <Field label={t('settings.position')}>
        <Segmented<'bottom' | 'left'>
          label={t('settings.toolbarPosition')}
          value={tb.position}
          onChange={(v) => update((x) => ({ ...x, toolbar: { ...x.toolbar, position: v } }))}
          options={[
            { value: 'bottom', label: t('settings.positionBottom') },
            { value: 'left', label: t('settings.positionLeft') }
          ]}
        />
      </Field>
      <div className="toolbar-edit">
        <div>
          <div className="panel-label">{t('settings.shownInOrder')}</div>
          <ul className="toolbar-edit__list">
            {tb.items.map((id, i) => (
              <li key={id}>
                <span>{label(id)}</span>
                <button type="button" className="icon-btn icon-btn--s" aria-label={t('settings.moveUp', { label: label(id) })} disabled={i === 0} onClick={() => { const a = tb.items.slice(); [a[i - 1], a[i]] = [a[i], a[i - 1]]; set(a) }}>
                  <ArrowUp size={14} />
                </button>
                <button type="button" className="icon-btn icon-btn--s" aria-label={t('settings.moveDown', { label: label(id) })} disabled={i === tb.items.length - 1} onClick={() => { const a = tb.items.slice(); [a[i + 1], a[i]] = [a[i], a[i + 1]]; set(a) }}>
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn--s"
                  aria-label={t('settings.hideItem', { label: label(id) })}
                  disabled={id === 'select' || tb.items.length <= 2}
                  onClick={() => set(tb.items.filter((x) => x !== id))}
                >
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <div className="panel-label">{t('settings.available')}</div>
          <ul className="toolbar-edit__list">
            {hidden.map((i) => (
              <li key={i.id}>
                <span>{t(`toolbar.${i.id}`)}</span>
                <Button small onClick={() => set([...tb.items, i.id])}>
                  {t('common.add')}
                </Button>
              </li>
            ))}
            {!hidden.length && <li className="muted">{t('settings.everythingShown')}</li>}
          </ul>
        </div>
      </div>
      <p className="dialog__hint">{t('settings.toolbarHint')}</p>
      <Button variant="ghost" small onClick={() => update((x) => ({ ...x, toolbar: defaultSettings().toolbar }))}>
        <RotateCcw size={14} /> {t('settings.restoreToolbar')}
      </Button>
    </div>
  )
}

function ShortcutsTab() {
  const t = useT()
  const overrides = useSettings((x) => x.settings.shortcuts)
  const update = useUpdate()
  const keymap = useKeymap()
  const [recording, setRecording] = useState<string | null>(null)
  const [message, setMessage] = useState<{ cmd: string; text: string; pending?: string } | null>(null)
  const conflicts = findConflicts(keymap)
  const cats: CommandCategory[] = ['File', 'Edit', 'View', 'Tools', 'Insert', 'Page', 'Teaching', 'Help']

  useEffect(() => {
    if (!recording) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setRecording(null)
        return
      }
      const b = bindingFromEvent(e, isMac)
      if (!b) return
      const res = assignBinding(overrides, recording, b, isMac)
      if (res.ok) {
        update((x) => ({ ...x, shortcuts: res.overrides }))
        setMessage(null)
      } else if (res.reason === 'reserved') {
        setMessage({ cmd: recording, text: t('settings.reserved', { binding: formatBinding(b, isMac) }) })
      } else if (res.reason === 'conflict') {
        setMessage({ cmd: recording, text: t('settings.conflict', { binding: formatBinding(b, isMac), label: t(`command.${res.conflictWith}`) }), pending: b })
      }
      setRecording(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [recording, overrides, update, t])

  return (
    <div className="settings-section shortcuts-edit">
      {conflicts.length > 0 && (
        <p className="dialog__error">
          {t('settings.conflicts', { list: conflicts.map((c) => `${formatBinding(c.binding, isMac)} (${c.commands.map((id) => t(`command.${id}`)).join(', ')})`).join('; ') })}
        </p>
      )}
      {cats.map((cat) => (
        <section key={cat}>
          <h3>{t(`category.${cat}`)}</h3>
          {COMMANDS.filter((c) => c.category === cat).map((c) => (
            <div key={c.id} className={cx('shortcut-edit-row', recording === c.id && 'is-recording')}>
              <span className="shortcut-edit-row__label">{t(`command.${c.id}`)}</span>
              <span className="keys">
                {recording === c.id ? (
                  <kbd className="is-recording">{t('settings.pressKeys')}</kbd>
                ) : keymap[c.id].length ? (
                  keymap[c.id].map((k) => <kbd key={k}>{formatBinding(k, isMac)}</kbd>)
                ) : (
                  <span className="muted">—</span>
                )}
              </span>
              <Button small variant="ghost" onClick={() => setRecording(c.id)}>
                {t('common.change')}
              </Button>
              <button
                type="button"
                className="icon-btn icon-btn--s"
                aria-label={t('settings.removeShortcutFor', { label: t(`command.${c.id}`) })}
                data-tip={c.essential ? t('settings.essentialTip') : t('settings.removeShortcut')}
                disabled={!!c.essential || !keymap[c.id].length}
                onClick={() => {
                  const r = clearBinding(overrides, c.id)
                  if (r.ok) update((x) => ({ ...x, shortcuts: r.overrides }))
                }}
              >
                <X size={14} />
              </button>
              {message?.cmd === c.id && (
                <div className="shortcut-edit-row__msg">
                  {message.text}
                  {message.pending && (
                    <Button
                      small
                      variant="secondary"
                      onClick={() => {
                        const r = assignBinding(overrides, c.id, message.pending!, isMac, true)
                        if (r.ok) {
                          update((x) => ({ ...x, shortcuts: r.overrides }))
                          setMessage(null)
                        } else setMessage({ cmd: c.id, text: t('settings.cannotMove') })
                      }}
                    >
                      {t('settings.useInstead')}
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </section>
      ))}
      <Button variant="ghost" small onClick={() => update((x) => ({ ...x, shortcuts: {} }))}>
        <RotateCcw size={14} /> {t('settings.restoreShortcuts')}
      </Button>
    </div>
  )
}

export function SettingsDialog({ initialTab }: { initialTab?: string }) {
  const [tab, setTab] = useState<Tab>((TABS.find((x) => x.id === initialTab)?.id ?? 'general') as Tab)
  const t = useT()
  return (
    <Dialog title={t('settings.title')} onClose={() => useUi.getState().closeDialog()} width={780} className="settings-dialog" footer={<Button variant="primary" onClick={() => useUi.getState().closeDialog()}>{t('common.done')}</Button>}>
      <div className="settings">
        <nav className="settings__tabs" role="tablist" aria-orientation="vertical">
          {TABS.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} className={cx('settings__tab', tab === x.id && 'is-active')} onClick={() => setTab(x.id)}>
              {t(x.labelKey)}
            </button>
          ))}
        </nav>
        <div className="settings__content" role="tabpanel">
          {tab === 'general' && <GeneralTab />}
          {tab === 'lessons' && <LessonsTab />}
          {tab === 'drawing' && <DrawingTab />}
          {tab === 'colours' && <ColoursTab />}
          {tab === 'toolbar' && <ToolbarTab />}
          {tab === 'shortcuts' && <ShortcutsTab />}
        </div>
      </div>
    </Dialog>
  )
}
