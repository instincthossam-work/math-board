import { useState } from 'react'
import { BookOpen, Frame, Hash, Heading, LayoutGrid, Sparkles, Table, Trash2 } from 'lucide-react'
import type { Draft } from 'immer'
import { allPages } from '../../core/document'
import {
  buildMemoBadge,
  buildMemoCard,
  buildMemoCover,
  buildMemoDivider,
  buildMemoFrame,
  buildMemoHeader,
  buildMemoPageNumber,
  buildMemoTable,
  buildParagraphNumbers,
  MEMO_A4_LANDSCAPE,
  MEMO_A4_PORTRAIT,
  MEMO_FRAME_PREFIX,
  MEMO_PAGENUM_PREFIX,
  MEMO_THEMES,
  stripMemoPrefix,
  type MemoCardKind,
  type MemoCoverLayout,
  type MemoDividerStyle,
  type MemoDividerWidth,
  type MemoFrameStyle,
  type MemoHeaderKind,
  type MemoIndexStyle,
  type MemoPageNumFormat,
  type MemoPageNumPosition,
  type MemoTableTemplate
} from '../../core/memo'
import type { BoardObject } from '../../core/model'
import { useLocale, useT } from '../../i18n'
import { currentPage, useDoc } from '../../state/doc'
import { addObjects, setPageSize } from '../../state/ops'
import { useUi } from '../../state/ui'
import { Button, cx, Dialog, Field } from '../primitives'

type MemoTab = 'covers' | 'frames' | 'headers' | 'cards' | 'badges' | 'pageNumbers' | 'tables'

const COVER_LAYOUTS: MemoCoverLayout[] = ['classic', 'band', 'framed', 'minimal']
const FRAME_STYLES: MemoFrameStyle[] = ['clean', 'double', 'corners', 'bands', 'academic']
const HEADER_KINDS: MemoHeaderKind[] = ['lesson', 'unit', 'teacher']
const CARD_KINDS: MemoCardKind[] = ['rule', 'example', 'note', 'exercise', 'definition', 'tip']
const DIVIDER_STYLES: MemoDividerStyle[] = ['line', 'band', 'diamond']
const DIVIDER_WIDTHS: MemoDividerWidth[] = ['compact', 'medium', 'wide']
const TABLE_TEMPLATES: MemoTableTemplate[] = ['function-values', 'frequency', 'comparison', 'truth-table', 'solution-steps']
const INDEX_STYLES: MemoIndexStyle[] = ['arabic-indic', 'western', 'arabic-letters', 'latin-letters']

function close() {
  useUi.getState().closeDialog()
}

export function MemoDialog() {
  const t = useT()
  const rtl = useLocale() === 'ar'
  const [tab, setTab] = useState<MemoTab>('covers')
  const [themeId, setThemeId] = useState(MEMO_THEMES[0].id)
  const [pageScope, setPageScope] = useState<'current' | 'all'>('current')

  const [coverLayout, setCoverLayout] = useState<MemoCoverLayout>('classic')
  const [title, setTitle] = useState(() => (rtl ? 'مذكرة الرياضيات' : 'Mathematics Notes'))
  const [subtitle, setSubtitle] = useState(() => (rtl ? 'الوحدة الأولى — الفصل الدراسي الأول' : 'Unit 1 — First Term'))
  const [grade, setGrade] = useState(() => (rtl ? 'الصف الثالث الإعدادي' : 'Grade 9'))
  const [teacher, setTeacher] = useState(() => (rtl ? 'إعداد الأستاذ / ...' : 'Prepared by ...'))
  const [contact, setContact] = useState('')

  const [frameStyle, setFrameStyle] = useState<MemoFrameStyle>('double')
  const [headerKind, setHeaderKind] = useState<MemoHeaderKind>('lesson')
  const [cardKind, setCardKind] = useState<MemoCardKind>('rule')
  const [cardTitle, setCardTitle] = useState(() => t('memo.card.rule'))
  const [cardBody, setCardBody] = useState(() => (rtl ? 'اكتب القاعدة أو المثال أو الملاحظة هنا...' : 'Write the rule, example or note here...'))
  const [dividerStyle, setDividerStyle] = useState<MemoDividerStyle>('diamond')
  const [dividerWidth, setDividerWidth] = useState<MemoDividerWidth>('medium')

  const [customBadge, setCustomBadge] = useState(() => (rtl ? 'مهم جدًا' : 'Important'))
  const [seqStart, setSeqStart] = useState(1)
  const [seqCount, setSeqCount] = useState(4)
  const [seqStyle, setSeqStyle] = useState<MemoIndexStyle>(rtl ? 'arabic-indic' : 'western')

  const [pnPos, setPnPos] = useState<MemoPageNumPosition>('bottom-center')
  const [pnFormat, setPnFormat] = useState<MemoPageNumFormat>('of-total')
  const [pnNumerals, setPnNumerals] = useState<'arabic-indic' | 'western'>(rtl ? 'arabic-indic' : 'western')
  const [pnStart, setPnStart] = useState(1)

  const theme = MEMO_THEMES.find((x) => x.id === themeId) ?? MEMO_THEMES[0]

  const insertObjects = (objs: BoardObject[], label: string) => {
    addObjects(objs, label, true)
    useUi.getState().setTool('select')
    useUi.getState().toast(t('memo.inserted'), 'success')
    close()
  }

  const applyFrame = (scope: 'current' | 'all') => {
    const s = useDoc.getState()
    s.commit('Apply memo frame', (d) => {
      const targets = scope === 'all' ? d.sections.flatMap((sec) => sec.pages) : d.sections.flatMap((sec) => sec.pages).filter((p) => p.id === s.pageId)
      for (const p of targets) {
        const cleaned = stripMemoPrefix(p.objects as BoardObject[], MEMO_FRAME_PREFIX)
        const frame = buildMemoFrame(p, theme, frameStyle)
        p.objects = [...frame, ...cleaned] as Draft<BoardObject>[]
      }
    })
    useUi.getState().toast(t('memo.frameApplied'), 'success')
  }

  const removeFrame = (scope: 'current' | 'all') => {
    const s = useDoc.getState()
    s.commit('Remove memo frame', (d) => {
      const targets = scope === 'all' ? d.sections.flatMap((sec) => sec.pages) : d.sections.flatMap((sec) => sec.pages).filter((p) => p.id === s.pageId)
      for (const p of targets) {
        p.objects = stripMemoPrefix(p.objects as BoardObject[], MEMO_FRAME_PREFIX) as Draft<BoardObject>[]
      }
    })
    useUi.getState().toast(t('memo.frameRemoved'), 'info')
  }

  const applyPageNumbers = () => {
    const s = useDoc.getState()
    const total = allPages(s.doc).length
    s.commit('Apply page numbers', (d) => {
      let idx = 0
      for (const sec of d.sections) {
        for (const p of sec.pages) {
          const cleaned = stripMemoPrefix(p.objects as BoardObject[], MEMO_PAGENUM_PREFIX)
          const nums = buildMemoPageNumber(p, idx, total, theme, {
            position: pnPos,
            format: pnFormat,
            numerals: pnNumerals,
            startAt: Math.max(1, pnStart)
          })
          p.objects = [...cleaned, ...nums] as Draft<BoardObject>[]
          idx++
        }
      }
    })
    useUi.getState().toast(t('memo.pageNumbersApplied'), 'success')
  }

  const removePageNumbers = () => {
    const s = useDoc.getState()
    s.commit('Remove page numbers', (d) => {
      for (const sec of d.sections) {
        for (const p of sec.pages) {
          p.objects = stripMemoPrefix(p.objects as BoardObject[], MEMO_PAGENUM_PREFIX) as Draft<BoardObject>[]
        }
      }
    })
    useUi.getState().toast(t('memo.pageNumbersRemoved'), 'info')
  }

  const tabs: { id: MemoTab; label: string; icon: React.ReactNode }[] = [
    { id: 'covers', label: t('memo.tab.covers'), icon: <BookOpen size={15} /> },
    { id: 'frames', label: t('memo.tab.frames'), icon: <Frame size={15} /> },
    { id: 'headers', label: t('memo.tab.headers'), icon: <Heading size={15} /> },
    { id: 'cards', label: t('memo.tab.cards'), icon: <LayoutGrid size={15} /> },
    { id: 'badges', label: t('memo.tab.badges'), icon: <Sparkles size={15} /> },
    { id: 'pageNumbers', label: t('memo.tab.pageNumbers'), icon: <Hash size={15} /> },
    { id: 'tables', label: t('memo.tab.tables'), icon: <Table size={15} /> }
  ]

  const page = currentPage(useDoc.getState())
  const presetBadges = [
    t('memo.badge.important'),
    t('memo.badge.examTip'),
    t('memo.badge.remember'),
    t('memo.badge.homework'),
    t('memo.badge.review'),
    t('memo.badge.warning')
  ]

  return (
    <Dialog title={t('memo.title')} onClose={close} width={800} footer={<Button onClick={close}>{t('common.close')}</Button>}>
      <div className="memo-studio" dir={rtl ? 'rtl' : 'ltr'}>
        <div className="memo-toolbar">
          <div className="memo-themes" role="group" aria-label={t('memo.theme')}>
            <span className="memo-label">{t('memo.theme')}:</span>
            {MEMO_THEMES.map((th) => (
              <button
                key={th.id}
                type="button"
                className={cx('memo-theme-chip', themeId === th.id && 'is-active')}
                aria-pressed={themeId === th.id}
                data-memo-theme={th.id}
                onClick={() => setThemeId(th.id)}
              >
                <span className="memo-swatch" style={{ background: th.primary }} aria-hidden="true" />
                <span>{t(th.nameKey)}</span>
              </button>
            ))}
          </div>
          <div className="memo-a4">
            <select
              className="input input--compact"
              aria-label={t('memo.scope')}
              value={pageScope}
              onChange={(e) => setPageScope(e.target.value as 'current' | 'all')}
            >
              <option value="current">{t('memo.scopeCurrent')}</option>
              <option value="all">{t('memo.scopeAll')}</option>
            </select>
            <Button
              small
              data-memo-a4="portrait"
              onClick={() => {
                setPageSize(MEMO_A4_PORTRAIT.width, MEMO_A4_PORTRAIT.height, pageScope === 'all' ? 'all' : 'page')
                useUi.getState().toast(t('memo.a4Applied'), 'success')
              }}
            >
              {t('memo.a4Portrait')}
            </Button>
            <Button
              small
              data-memo-a4="landscape"
              onClick={() => {
                setPageSize(MEMO_A4_LANDSCAPE.width, MEMO_A4_LANDSCAPE.height, pageScope === 'all' ? 'all' : 'page')
                useUi.getState().toast(t('memo.a4Applied'), 'success')
              }}
            >
              {t('memo.a4Landscape')}
            </Button>
          </div>
        </div>

        <div className="memo-tabs" role="tablist" aria-label={t('memo.title')}>
          {tabs.map((tb) => (
            <button
              key={tb.id}
              type="button"
              role="tab"
              aria-selected={tab === tb.id}
              data-memo-tab={tb.id}
              className={cx('memo-tab', tab === tb.id && 'is-active')}
              onClick={() => setTab(tb.id)}
            >
              {tb.icon}
              <span>{tb.label}</span>
            </button>
          ))}
        </div>

        <div className="memo-panel">
          {tab === 'covers' && (
            <div className="memo-section">
              <div className="memo-grid">
                {COVER_LAYOUTS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    className={cx('memo-option', coverLayout === l && 'is-active')}
                    aria-pressed={coverLayout === l}
                    onClick={() => setCoverLayout(l)}
                  >
                    <span className="memo-preview-bar" style={{ background: theme.primary, borderColor: theme.accent }} aria-hidden="true" />
                    <span>{t(`memo.cover.${l}`)}</span>
                  </button>
                ))}
              </div>
              <div className="form-grid">
                <Field label={t('memo.field.title')}>
                  <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
                </Field>
                <Field label={t('memo.field.grade')}>
                  <input className="input" value={grade} onChange={(e) => setGrade(e.target.value)} />
                </Field>
                <Field label={t('memo.field.subtitle')}>
                  <input className="input" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} />
                </Field>
                <Field label={t('memo.field.teacher')}>
                  <input className="input" value={teacher} onChange={(e) => setTeacher(e.target.value)} />
                </Field>
                <Field label={t('memo.field.contact')}>
                  <input className="input" value={contact} onChange={(e) => setContact(e.target.value)} placeholder={t('memo.field.contactHint')} />
                </Field>
              </div>
              <div className="memo-actions">
                <Button
                  variant="primary"
                  data-memo-action="insert-cover"
                  onClick={() => insertObjects(buildMemoCover(page, theme, coverLayout, { title, subtitle, grade, teacher, contact }, rtl), 'Insert memo cover')}
                >
                  {t('memo.insertCover')}
                </Button>
              </div>
            </div>
          )}

          {tab === 'frames' && (
            <div className="memo-section">
              <div className="memo-grid">
                {FRAME_STYLES.map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={cx('memo-option', frameStyle === st && 'is-active')}
                    aria-pressed={frameStyle === st}
                    onClick={() => setFrameStyle(st)}
                  >
                    <span className="memo-preview-frame" style={{ borderColor: theme.primary, outlineColor: theme.accent }} aria-hidden="true" />
                    <span>{t(`memo.frame.${st}`)}</span>
                  </button>
                ))}
              </div>
              <div className="memo-actions">
                <Button variant="primary" data-memo-action="apply-frame-current" onClick={() => applyFrame('current')}>
                  {t('memo.applyCurrent')}
                </Button>
                <Button data-memo-action="apply-frame-all" onClick={() => applyFrame('all')}>
                  {t('memo.applyAll')}
                </Button>
                <Button onClick={() => removeFrame(pageScope)}>
                  <Trash2 size={14} /> {t('memo.removeFrame')}
                </Button>
              </div>
            </div>
          )}

          {tab === 'headers' && (
            <div className="memo-section">
              <div className="memo-grid">
                {HEADER_KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={cx('memo-option', headerKind === k && 'is-active')}
                    aria-pressed={headerKind === k}
                    onClick={() => setHeaderKind(k)}
                  >
                    <span>{t(`memo.header.${k}`)}</span>
                  </button>
                ))}
              </div>
              <div className="form-grid">
                {headerKind !== 'teacher' ? (
                  <>
                    <Field label={t('memo.field.title')}>
                      <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
                    </Field>
                    <Field label={t('memo.field.subtitle')}>
                      <input className="input" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} />
                    </Field>
                  </>
                ) : (
                  <>
                    <Field label={t('memo.field.teacher')}>
                      <input className="input" value={teacher} onChange={(e) => setTeacher(e.target.value)} />
                    </Field>
                    <Field label={t('memo.field.contact')}>
                      <input className="input" value={contact} onChange={(e) => setContact(e.target.value)} placeholder={t('memo.field.contactHint')} />
                    </Field>
                  </>
                )}
              </div>
              <div className="memo-actions">
                <Button
                  variant="primary"
                  data-memo-action="insert-header"
                  onClick={() => insertObjects(buildMemoHeader(page, theme, headerKind, { title, subtitle, teacher, contact }, rtl), 'Insert memo header')}
                >
                  {t('memo.insertHeader')}
                </Button>
              </div>
            </div>
          )}

          {tab === 'cards' && (
            <div className="memo-section">
              <div className="memo-grid">
                {CARD_KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={cx('memo-option', cardKind === k && 'is-active')}
                    aria-pressed={cardKind === k}
                    onClick={() => {
                      setCardKind(k)
                      setCardTitle(t(`memo.card.${k}`))
                    }}
                  >
                    <span>{t(`memo.card.${k}`)}</span>
                  </button>
                ))}
              </div>
              <div className="form-grid">
                <Field label={t('memo.field.cardTitle')}>
                  <input className="input" value={cardTitle} onChange={(e) => setCardTitle(e.target.value)} />
                </Field>
                <Field label={t('memo.field.cardBody')}>
                  <textarea className="input" rows={2} value={cardBody} onChange={(e) => setCardBody(e.target.value)} />
                </Field>
              </div>
              <div className="memo-actions">
                <Button
                  variant="primary"
                  data-memo-action="insert-card"
                  onClick={() => insertObjects(buildMemoCard(page, theme, cardKind, cardTitle, cardBody, rtl), 'Insert memo card')}
                >
                  {t('memo.insertCard')}
                </Button>
              </div>
              <hr className="memo-sep" />
              <div className="memo-row">
                <span className="memo-label">{t('memo.dividers')}:</span>
                <select className="input input--compact" value={dividerStyle} onChange={(e) => setDividerStyle(e.target.value as MemoDividerStyle)}>
                  {DIVIDER_STYLES.map((st) => (
                    <option key={st} value={st}>
                      {t(`memo.divider.${st}`)}
                    </option>
                  ))}
                </select>
                <select className="input input--compact" value={dividerWidth} onChange={(e) => setDividerWidth(e.target.value as MemoDividerWidth)}>
                  {DIVIDER_WIDTHS.map((w) => (
                    <option key={w} value={w}>
                      {t(`memo.width.${w}`)}
                    </option>
                  ))}
                </select>
                <Button small onClick={() => insertObjects(buildMemoDivider(page, theme, dividerStyle, dividerWidth), 'Insert divider')}>
                  {t('memo.insertDivider')}
                </Button>
              </div>
            </div>
          )}

          {tab === 'badges' && (
            <div className="memo-section">
              <div className="memo-grid">
                {presetBadges.map((label) => (
                  <button
                    key={label}
                    type="button"
                    className="memo-option"
                    onClick={() => insertObjects(buildMemoBadge(page, theme, label), 'Insert badge')}
                  >
                    <span className="memo-pill" style={{ background: theme.primary }}>
                      {label}
                    </span>
                  </button>
                ))}
              </div>
              <div className="memo-row">
                <input className="input" value={customBadge} onChange={(e) => setCustomBadge(e.target.value)} aria-label={t('memo.customBadge')} />
                <Button onClick={() => insertObjects(buildMemoBadge(page, theme, customBadge), 'Insert badge')}>{t('memo.insertBadge')}</Button>
              </div>
              <hr className="memo-sep" />
              <div className="memo-subhead">{t('memo.paragraphNumbers')}</div>
              <div className="form-grid">
                <Field label={t('memo.seqStyle')}>
                  <select className="input" value={seqStyle} onChange={(e) => setSeqStyle(e.target.value as MemoIndexStyle)}>
                    {INDEX_STYLES.map((st) => (
                      <option key={st} value={st}>
                        {t(`memo.numStyle.${st}`)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('memo.seqStart')}>
                  <input className="input" type="number" min={1} max={100} value={seqStart} onChange={(e) => setSeqStart(Number(e.target.value))} />
                </Field>
                <Field label={t('memo.seqCount')}>
                  <input className="input" type="number" min={1} max={12} value={seqCount} onChange={(e) => setSeqCount(Number(e.target.value))} />
                </Field>
              </div>
              <div className="memo-actions">
                <Button
                  variant="primary"
                  data-memo-action="insert-seq"
                  onClick={() => insertObjects(buildParagraphNumbers(page, theme, { start: Math.max(1, seqStart), count: seqCount, style: seqStyle }, rtl), 'Insert paragraph numbers')}
                >
                  {t('memo.insertSeq')}
                </Button>
              </div>
            </div>
          )}

          {tab === 'pageNumbers' && (
            <div className="memo-section">
              <div className="form-grid">
                <Field label={t('memo.pnPosition')}>
                  <select className="input" value={pnPos} onChange={(e) => setPnPos(e.target.value as MemoPageNumPosition)}>
                    <option value="bottom-center">{t('memo.pos.center')}</option>
                    <option value="bottom-right">{t('memo.pos.right')}</option>
                    <option value="bottom-left">{t('memo.pos.left')}</option>
                  </select>
                </Field>
                <Field label={t('memo.pnFormat')}>
                  <select className="input" value={pnFormat} onChange={(e) => setPnFormat(e.target.value as MemoPageNumFormat)}>
                    <option value="number">{t('memo.fmt.number')}</option>
                    <option value="of-total">{t('memo.fmt.ofTotal')}</option>
                  </select>
                </Field>
                <Field label={t('memo.seqStyle')}>
                  <select className="input" value={pnNumerals} onChange={(e) => setPnNumerals(e.target.value as 'arabic-indic' | 'western')}>
                    <option value="arabic-indic">{t('memo.numStyle.arabic-indic')}</option>
                    <option value="western">{t('memo.numStyle.western')}</option>
                  </select>
                </Field>
                <Field label={t('memo.seqStart')}>
                  <input className="input" type="number" min={1} max={999} value={pnStart} onChange={(e) => setPnStart(Number(e.target.value))} />
                </Field>
              </div>
              <div className="memo-actions">
                <Button variant="primary" data-memo-action="apply-pagenums" onClick={applyPageNumbers}>
                  {t('memo.applyPageNumbers')}
                </Button>
                <Button onClick={removePageNumbers}>
                  <Trash2 size={14} /> {t('memo.removePageNumbers')}
                </Button>
              </div>
            </div>
          )}

          {tab === 'tables' && (
            <div className="memo-section">
              <div className="memo-grid">
                {TABLE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl}
                    type="button"
                    data-memo-table={tpl}
                    className="memo-option"
                    onClick={() => insertObjects([buildMemoTable(page, theme, tpl, rtl)], 'Insert memo table')}
                  >
                    <Table size={18} />
                    <span>{t(`memo.table.${tpl}`)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <p className="dialog__hint">{t('memo.editableHint')}</p>
      </div>
    </Dialog>
  )
}
