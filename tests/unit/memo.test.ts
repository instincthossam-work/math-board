import { describe, expect, it } from 'vitest'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'
import { createDocument } from '../../src/renderer/src/core/document'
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
  formatMemoIndex,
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
  type MemoTableTemplate
} from '../../src/renderer/src/core/memo'
import type { BoardObject, LessonDocument } from '../../src/renderer/src/core/model'
import { deserializeLesson, serializeLesson } from '../../src/renderer/src/core/serialization'
import { produce } from 'immer'

const PAGE = MEMO_A4_PORTRAIT
const FIELDS = { title: 'مذكرة الجبر', subtitle: 'الوحدة الأولى', grade: 'الصف الثالث الإعدادي', teacher: 'أ. حسام', contact: '01000000000' }

describe('Printed Memo Studio core', () => {
  it('defines 5 themes and A4 portrait/landscape dimensions', () => {
    expect(MEMO_THEMES).toHaveLength(5)
    expect(MEMO_A4_PORTRAIT).toEqual({ width: 1240, height: 1754 })
    expect(MEMO_A4_LANDSCAPE).toEqual({ width: 1754, height: 1240 })
  })

  it('builds covers, frames, headers, cards, dividers, badges, numbering, page numbers and tables as native editable objects', () => {
    const theme = MEMO_THEMES[0]
    const all: BoardObject[] = []

    const covers: MemoCoverLayout[] = ['classic', 'band', 'framed', 'minimal']
    for (const c of covers) {
      const objs = buildMemoCover(PAGE, theme, c, FIELDS, true)
      expect(objs.length).toBeGreaterThanOrEqual(5)
      expect(objs.every((o) => o.type !== 'image')).toBe(true)
      all.push(...objs)
    }

    const frames: MemoFrameStyle[] = ['clean', 'double', 'corners', 'bands', 'academic']
    for (const f of frames) {
      const objs = buildMemoFrame(PAGE, theme, f)
      expect(objs.length).toBeGreaterThan(0)
      expect(objs.every((o) => o.id.startsWith(MEMO_FRAME_PREFIX))).toBe(true)
      all.push(...objs)
    }

    const headers: MemoHeaderKind[] = ['lesson', 'unit', 'teacher']
    for (const h of headers) {
      const objs = buildMemoHeader(PAGE, theme, h, FIELDS, true)
      expect(objs.length).toBeGreaterThanOrEqual(3)
      all.push(...objs)
    }

    const cards: MemoCardKind[] = ['rule', 'example', 'note', 'exercise', 'definition', 'tip']
    for (const k of cards) {
      const objs = buildMemoCard(PAGE, theme, k, 'عنوان', 'محتوى تجريبي', true)
      expect(objs).toHaveLength(4)
      all.push(...objs)
    }

    const dStyles: MemoDividerStyle[] = ['line', 'band', 'diamond']
    const dWidths: MemoDividerWidth[] = ['compact', 'medium', 'wide']
    for (const st of dStyles) {
      for (const w of dWidths) {
        const objs = buildMemoDivider(PAGE, theme, st, w)
        expect(objs.length).toBeGreaterThanOrEqual(1)
        all.push(...objs)
      }
    }

    all.push(...buildMemoBadge(PAGE, theme, 'مهم جدًا'))

    const seq = buildParagraphNumbers(PAGE, theme, { start: 1, count: 4, style: 'arabic-indic' }, true)
    expect(seq).toHaveLength(8)
    all.push(...seq)

    const pns = [
      ...buildMemoPageNumber(PAGE, 0, 4, theme, { position: 'bottom-center', format: 'of-total', numerals: 'arabic-indic', startAt: 1 }),
      ...buildMemoPageNumber(PAGE, 1, 4, theme, { position: 'bottom-right', format: 'number', numerals: 'western', startAt: 1 })
    ]
    expect(pns.every((o) => o.id.startsWith(MEMO_PAGENUM_PREFIX))).toBe(true)
    all.push(...pns)

    const tables: MemoTableTemplate[] = ['function-values', 'frequency', 'comparison', 'truth-table', 'solution-steps']
    for (const tpl of tables) {
      const tbl = buildMemoTable(PAGE, theme, tpl, true)
      expect(tbl.type).toBe('table')
      expect(tbl.cells.length).toBe(tbl.rowHeights.length)
      expect(tbl.cells.every((r) => r.length === tbl.colWidths.length)).toBe(true)
      all.push(tbl)
    }

    // Round-trip all generated native memo objects through .tboard serialization.
    const doc = produce(createDocument(PAGE, 'Memo Test'), (d) => {
      d.sections[0].pages[0].objects.push(...(all as never[]))
    }) as LessonDocument
    const bytes = serializeLesson(doc, { appName: 'Test', appVersion: '1.0.0' })
    const { doc: back, warnings } = deserializeLesson(bytes)
    expect(warnings).toEqual([])
    expect(back.sections[0].pages[0].objects).toEqual(all)
  })

  it('replaces frames and page numbers cleanly via stripMemoPrefix without stacking', () => {
    const theme = MEMO_THEMES[1]
    const frame1 = buildMemoFrame(PAGE, theme, 'double')
    const pn1 = buildMemoPageNumber(PAGE, 0, 2, theme, { position: 'bottom-center', format: 'number', numerals: 'western', startAt: 1 })
    const userObj = buildMemoBadge(PAGE, theme, 'Note')
    const combined = [...frame1, ...userObj, ...pn1]

    const withoutFrame = stripMemoPrefix(combined, MEMO_FRAME_PREFIX)
    expect(withoutFrame).toHaveLength(userObj.length + pn1.length)

    const withoutPn = stripMemoPrefix(withoutFrame, MEMO_PAGENUM_PREFIX)
    expect(withoutPn).toEqual(userObj)
  })

  it('formats all 4 paragraph/page numbering styles accurately', () => {
    expect(formatMemoIndex(12, 'arabic-indic')).toBe('١٢')
    expect(formatMemoIndex(12, 'western')).toBe('12')
    expect(formatMemoIndex(1, 'arabic-letters')).toBe('أ')
    expect(formatMemoIndex(3, 'arabic-letters')).toBe('ج')
    expect(formatMemoIndex(1, 'latin-letters')).toBe('A')
    expect(formatMemoIndex(4, 'latin-letters')).toBe('D')
  })

  it('keeps en.json and ar.json strictly aligned with real Arabic for new slice 3 keys', () => {
    const enMap = en as Record<string, string>
    const arMap = ar as Record<string, string>
    expect(Object.keys(arMap).sort()).toEqual(Object.keys(enMap).sort())
    const required = Object.keys(enMap).filter((k) => /^(memo|pdfStudio|crop)\./.test(k) || k === 'dock.insertMemo' || k === 'dock.pdfStudio' || k === 'present.blackout' || k === 'present.whiteout')
    expect(required.length).toBeGreaterThan(70)
    for (const k of required) {
      expect(enMap[k]).toBeTruthy()
      expect(arMap[k]).toMatch(/[\u0600-\u06FF]/)
    }
  })
})
