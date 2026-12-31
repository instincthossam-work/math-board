import { newId } from './document'
import type { BoardObject, LineObject, Page, PolygonObject, ShapeObject, TableObject, TextAlign, TextObject } from './model'

/**
 * Original Printed Memo Studio engine (ZadLoop slice 3).
 *
 * Pure & DOM-free: every generator outputs native editable BoardObject[]
 * (shapes, lines, text boxes, tables) so teachers can edit, recolor, move,
 * save to .tboard, reopen, and print crisp vector PDFs without flattening.
 */

export const MEMO_A4_PORTRAIT = { width: 1240, height: 1754 } as const
export const MEMO_A4_LANDSCAPE = { width: 1754, height: 1240 } as const

export const MEMO_FRAME_PREFIX = 'memo-frame-'
export const MEMO_PAGENUM_PREFIX = 'memo-pagenum-'

export interface MemoTheme {
  id: 'emerald' | 'navy' | 'burgundy' | 'slate' | 'ochre'
  nameKey: string
  primary: string
  accent: string
  soft: string
  border: string
  text: string
  muted: string
}

export const MEMO_THEMES: MemoTheme[] = [
  {
    id: 'emerald',
    nameKey: 'memo.theme.emerald',
    primary: '#0F6B5B',
    accent: '#D4A039',
    soft: '#EBF5F2',
    border: '#9AC7BE',
    text: '#162A26',
    muted: '#4C6B65'
  },
  {
    id: 'navy',
    nameKey: 'memo.theme.navy',
    primary: '#1E3A5F',
    accent: '#3B82B6',
    soft: '#EEF3F9',
    border: '#A7C0DC',
    text: '#142235',
    muted: '#4D6580'
  },
  {
    id: 'burgundy',
    nameKey: 'memo.theme.burgundy',
    primary: '#722F37',
    accent: '#C48A47',
    soft: '#F9F0F1',
    border: '#D5B0B5',
    text: '#2E1619',
    muted: '#6D4A4F'
  },
  {
    id: 'slate',
    nameKey: 'memo.theme.slate',
    primary: '#334155',
    accent: '#64748B',
    soft: '#F1F5F9',
    border: '#CBD5E1',
    text: '#0F172A',
    muted: '#475569'
  },
  {
    id: 'ochre',
    nameKey: 'memo.theme.ochre',
    primary: '#8A5A1A',
    accent: '#C78A28',
    soft: '#FAF4E8',
    border: '#DFC592',
    text: '#2E200B',
    muted: '#6D542E'
  }
]

export type MemoCoverLayout = 'classic' | 'band' | 'framed' | 'minimal'
export type MemoFrameStyle = 'clean' | 'double' | 'corners' | 'bands' | 'academic'
export type MemoHeaderKind = 'lesson' | 'unit' | 'teacher'
export type MemoCardKind = 'rule' | 'example' | 'note' | 'exercise' | 'definition' | 'tip'
export type MemoDividerStyle = 'line' | 'band' | 'diamond'
export type MemoDividerWidth = 'compact' | 'medium' | 'wide'
export type MemoIndexStyle = 'arabic-indic' | 'western' | 'arabic-letters' | 'latin-letters'
export type MemoPageNumPosition = 'bottom-center' | 'bottom-right' | 'bottom-left'
export type MemoPageNumFormat = 'number' | 'of-total'
export type MemoTableTemplate = 'function-values' | 'frequency' | 'comparison' | 'truth-table' | 'solution-steps'

export interface MemoFields {
  title: string
  subtitle: string
  grade: string
  teacher: string
  contact: string
}

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩']
const ARABIC_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح', 'ط', 'ي', 'ك', 'ل', 'م', 'ن', 'س', 'ع']

/** Removes any previously applied memo objects whose id starts with `prefix`. */
export function stripMemoPrefix(objects: BoardObject[], prefix: string): BoardObject[] {
  return objects.filter((o) => !o.id.startsWith(prefix))
}

/** Converts a 1-based number to Arabic-Indic digits, Western digits, Arabic letters, or Latin letters. */
export function formatMemoIndex(n: number, style: MemoIndexStyle): string {
  const safe = Math.max(0, Math.floor(n))
  if (style === 'arabic-indic') {
    return String(safe).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)])
  }
  if (style === 'western') return String(safe)
  const idx = Math.max(0, safe - 1)
  if (style === 'arabic-letters') {
    return ARABIC_LETTERS[idx] ?? formatMemoIndex(safe, 'arabic-indic')
  }
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  return letters[idx] ?? String(safe)
}

function approxHeight(text: string, fontSize: number, width: number): number {
  const charsPerLine = Math.max(8, Math.floor(width / (fontSize * 0.52)))
  let lines = 0
  for (const para of text.split('\n')) {
    lines += Math.max(1, Math.ceil((para.length || 1) / charsPerLine))
  }
  return Math.max(Math.round(fontSize * 1.45), Math.round(lines * fontSize * 1.38 + 12))
}

function rectObj(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  stroke: string,
  fill: string | null,
  strokeWidth = 2,
  dash: ShapeObject['dash'] = 'solid'
): ShapeObject {
  return { id, type: 'shape', kind: 'rect', x, y, w, h, stroke, fill, strokeWidth, dash, flipX: false, flipY: false }
}

function lineObj(id: string, x1: number, y1: number, x2: number, y2: number, stroke: string, strokeWidth = 2): LineObject {
  return { id, type: 'line', x1, y1, x2, y2, stroke, strokeWidth, dash: 'solid', startCap: 'none', endCap: 'none' }
}

function textObj(
  id: string,
  x: number,
  y: number,
  w: number,
  text: string,
  opts: { fontSize: number; color: string; bold?: boolean; italic?: boolean; align: TextAlign; background?: string | null; fontFamily?: string }
): TextObject {
  return {
    id,
    type: 'text',
    x,
    y,
    w,
    h: approxHeight(text, opts.fontSize, w),
    text,
    fontFamily: opts.fontFamily ?? 'Inter',
    fontSize: opts.fontSize,
    color: opts.color,
    bold: opts.bold ?? false,
    italic: opts.italic ?? false,
    underline: false,
    align: opts.align,
    background: opts.background ?? null
  }
}

function idWith(prefix: string): string {
  return `${prefix}${newId('m')}`
}

// ---------------------------------------------------------------------------
// 1. Page Frames (replaceable via MEMO_FRAME_PREFIX)

export function buildMemoFrame(page: Pick<Page, 'width' | 'height'>, theme: MemoTheme, style: MemoFrameStyle): BoardObject[] {
  const { width: W, height: H } = page
  const m = Math.round(Math.min(W, H) * 0.035)
  const out: BoardObject[] = []
  if (style === 'clean') {
    out.push(rectObj(idWith(MEMO_FRAME_PREFIX), m, m, W - m * 2, H - m * 2, theme.primary, null, 3))
  } else if (style === 'double') {
    out.push(rectObj(idWith(MEMO_FRAME_PREFIX), m, m, W - m * 2, H - m * 2, theme.primary, null, 4))
    const gap = 12
    out.push(rectObj(idWith(MEMO_FRAME_PREFIX), m + gap, m + gap, W - (m + gap) * 2, H - (m + gap) * 2, theme.accent, null, 1.5))
  } else if (style === 'corners') {
    out.push(rectObj(idWith(MEMO_FRAME_PREFIX), m, m, W - m * 2, H - m * 2, theme.border, null, 1.5))
    const arm = Math.round(Math.min(W, H) * 0.065)
    const corners: [number, number, number, number][] = [
      [m, m, 1, 1],
      [W - m, m, -1, 1],
      [m, H - m, 1, -1],
      [W - m, H - m, -1, -1]
    ]
    for (const [cx, cy, dx, dy] of corners) {
      out.push(lineObj(idWith(MEMO_FRAME_PREFIX), cx, cy, cx + dx * arm, cy, theme.primary, 6))
      out.push(lineObj(idWith(MEMO_FRAME_PREFIX), cx, cy, cx, cy + dy * arm, theme.primary, 6))
      out.push(lineObj(idWith(MEMO_FRAME_PREFIX), cx + dx * 10, cy + dy * 10, cx + dx * (arm * 0.55), cy + dy * 10, theme.accent, 2.5))
      out.push(lineObj(idWith(MEMO_FRAME_PREFIX), cx + dx * 10, cy + dy * 10, cx + dx * 10, cy + dy * (arm * 0.55), theme.accent, 2.5))
    }
  } else if (style === 'bands') {
    const bandH = Math.max(14, Math.round(H * 0.012))
    out.push(rectObj(idWith(MEMO_FRAME_PREFIX), 0, 0, W, bandH, theme.primary, theme.primary, 0))
    out.push(rectObj(idWith(MEMO_FRAME_PREFIX), 0, bandH, W, 6, theme.accent, theme.accent, 0))
    out.push(rectObj(idWith(MEMO_FRAME_PREFIX), 0, H - bandH - 6, W, 6, theme.accent, theme.accent, 0))
    out.push(rectObj(idWith(MEMO_FRAME_PREFIX), 0, H - bandH, W, bandH, theme.primary, theme.primary, 0))
    out.push(rectObj(idWith(MEMO_FRAME_PREFIX), m, bandH + 22, W - m * 2, H - (bandH + 22) * 2, theme.border, null, 1.5))
  } else {
    // academic
    out.push(rectObj(idWith(MEMO_FRAME_PREFIX), m, m, W - m * 2, H - m * 2, theme.primary, null, 2.5))
    out.push(rectObj(idWith(MEMO_FRAME_PREFIX), m + 8, m + 8, W - (m + 8) * 2, H - (m + 8) * 2, theme.border, null, 1, 'dashed'))
    out.push(rectObj(idWith(MEMO_FRAME_PREFIX), m, m, W - m * 2, 12, theme.primary, theme.primary, 0))
    out.push(rectObj(idWith(MEMO_FRAME_PREFIX), m, H - m - 10, W - m * 2, 10, theme.accent, theme.accent, 0))
  }
  return out
}

// ---------------------------------------------------------------------------
// 2. Book Covers

export function buildMemoCover(
  page: Pick<Page, 'width' | 'height'>,
  theme: MemoTheme,
  layout: MemoCoverLayout,
  fields: MemoFields,
  rtl: boolean
): BoardObject[] {
  const { width: W, height: H } = page
  const pad = Math.round(W * 0.08)
  const innerW = W - pad * 2
  const align: TextAlign = layout === 'minimal' ? (rtl ? 'right' : 'left') : 'center'
  const out: BoardObject[] = []

  if (layout === 'classic') {
    out.push(rectObj(newId('o'), 0, 0, W, Math.round(H * 0.24), theme.primary, theme.primary, 0))
    out.push(rectObj(newId('o'), 0, Math.round(H * 0.24), W, 12, theme.accent, theme.accent, 0))
    out.push(rectObj(newId('o'), pad * 0.6, Math.round(H * 0.3), W - pad * 1.2, Math.round(H * 0.42), theme.border, theme.soft, 2.5))
    out.push(rectObj(newId('o'), 0, Math.round(H * 0.84), W, Math.round(H * 0.16), theme.primary, theme.primary, 0))
    out.push(textObj(newId('o'), pad, Math.round(H * 0.1), innerW, fields.grade, { fontSize: 40, color: '#FFFFFF', bold: true, align: 'center' }))
    out.push(textObj(newId('o'), pad, Math.round(H * 0.4), innerW, fields.title, { fontSize: 72, color: theme.text, bold: true, align: 'center' }))
    out.push(lineObj(newId('o'), W * 0.32, Math.round(H * 0.56), W * 0.68, Math.round(H * 0.56), theme.accent, 5))
    out.push(textObj(newId('o'), pad, Math.round(H * 0.59), innerW, fields.subtitle, { fontSize: 38, color: theme.muted, align: 'center' }))
    out.push(textObj(newId('o'), pad, Math.round(H * 0.87), innerW, fields.teacher, { fontSize: 36, color: '#FFFFFF', bold: true, align: 'center' }))
    if (fields.contact.trim()) {
      out.push(textObj(newId('o'), pad, Math.round(H * 0.93), innerW, fields.contact, { fontSize: 28, color: '#E2E8F0', align: 'center' }))
    }
  } else if (layout === 'band') {
    const sideW = Math.round(W * 0.06)
    const bandX = rtl ? W - sideW : 0
    out.push(rectObj(newId('o'), bandX, 0, sideW, H, theme.primary, theme.primary, 0))
    out.push(rectObj(newId('o'), rtl ? bandX - 10 : sideW, 0, 10, H, theme.accent, theme.accent, 0))
    out.push(rectObj(newId('o'), pad, Math.round(H * 0.34), innerW, Math.round(H * 0.28), theme.primary, theme.soft, 2))
    out.push(textObj(newId('o'), pad, Math.round(H * 0.16), innerW, fields.grade, { fontSize: 34, color: theme.accent, bold: true, align: 'center' }))
    out.push(textObj(newId('o'), pad + 24, Math.round(H * 0.39), innerW - 48, fields.title, { fontSize: 68, color: theme.primary, bold: true, align: 'center' }))
    out.push(textObj(newId('o'), pad + 24, Math.round(H * 0.52), innerW - 48, fields.subtitle, { fontSize: 34, color: theme.text, align: 'center' }))
    out.push(rectObj(newId('o'), pad, Math.round(H * 0.74), innerW, Math.round(H * 0.14), theme.border, '#FFFFFF', 2))
    out.push(textObj(newId('o'), pad + 24, Math.round(H * 0.77), innerW - 48, fields.teacher, { fontSize: 34, color: theme.text, bold: true, align: 'center' }))
    if (fields.contact.trim()) {
      out.push(textObj(newId('o'), pad + 24, Math.round(H * 0.825), innerW - 48, fields.contact, { fontSize: 26, color: theme.muted, align: 'center' }))
    }
  } else if (layout === 'framed') {
    out.push(...buildMemoFrame(page, theme, 'double'))
    out.push(rectObj(newId('o'), pad, Math.round(H * 0.14), innerW, 92, theme.primary, theme.primary, 0))
    out.push(textObj(newId('o'), pad + 20, Math.round(H * 0.165), innerW - 40, fields.grade, { fontSize: 36, color: '#FFFFFF', bold: true, align: 'center' }))
    out.push(textObj(newId('o'), pad, Math.round(H * 0.38), innerW, fields.title, { fontSize: 74, color: theme.primary, bold: true, align: 'center' }))
    out.push(textObj(newId('o'), pad, Math.round(H * 0.51), innerW, fields.subtitle, { fontSize: 36, color: theme.muted, align: 'center' }))
    out.push(lineObj(newId('o'), W * 0.25, Math.round(H * 0.62), W * 0.75, Math.round(H * 0.62), theme.accent, 4))
    out.push(textObj(newId('o'), pad, Math.round(H * 0.7), innerW, fields.teacher, { fontSize: 38, color: theme.text, bold: true, align: 'center' }))
    if (fields.contact.trim()) {
      out.push(textObj(newId('o'), pad, Math.round(H * 0.77), innerW, fields.contact, { fontSize: 28, color: theme.muted, align: 'center' }))
    }
  } else {
    // minimal
    out.push(rectObj(newId('o'), pad, Math.round(H * 0.14), 140, 12, theme.accent, theme.accent, 0))
    out.push(textObj(newId('o'), pad, Math.round(H * 0.19), innerW, fields.grade, { fontSize: 30, color: theme.primary, bold: true, align }))
    out.push(textObj(newId('o'), pad, Math.round(H * 0.27), innerW, fields.title, { fontSize: 76, color: theme.text, bold: true, align }))
    out.push(textObj(newId('o'), pad, Math.round(H * 0.44), innerW, fields.subtitle, { fontSize: 34, color: theme.muted, align }))
    out.push(lineObj(newId('o'), pad, Math.round(H * 0.78), W - pad, Math.round(H * 0.78), theme.border, 2))
    out.push(textObj(newId('o'), pad, Math.round(H * 0.81), innerW, fields.teacher, { fontSize: 34, color: theme.primary, bold: true, align }))
    if (fields.contact.trim()) {
      out.push(textObj(newId('o'), pad, Math.round(H * 0.86), innerW, fields.contact, { fontSize: 26, color: theme.muted, align }))
    }
  }

  return out
}

// ---------------------------------------------------------------------------
// 3. Headers & Banners

export function buildMemoHeader(
  page: Pick<Page, 'width' | 'height'>,
  theme: MemoTheme,
  kind: MemoHeaderKind,
  fields: Pick<MemoFields, 'title' | 'subtitle' | 'teacher' | 'contact'>,
  rtl: boolean
): BoardObject[] {
  const { width: W } = page
  const pad = Math.round(W * 0.055)
  const innerW = W - pad * 2
  const align: TextAlign = rtl ? 'right' : 'left'
  const out: BoardObject[] = []

  if (kind === 'lesson') {
    const y = 72
    out.push(rectObj(newId('o'), pad, y, innerW, 128, theme.primary, theme.primary, 0))
    out.push(rectObj(newId('o'), pad, y + 128, innerW, 8, theme.accent, theme.accent, 0))
    out.push(textObj(newId('o'), pad + 28, y + 20, innerW - 56, fields.title, { fontSize: 40, color: '#FFFFFF', bold: true, align }))
    if (fields.subtitle.trim()) {
      out.push(textObj(newId('o'), pad + 28, y + 76, innerW - 56, fields.subtitle, { fontSize: 24, color: '#E2E8F0', align }))
    }
  } else if (kind === 'unit') {
    const y = 72
    out.push(rectObj(newId('o'), pad, y, innerW, 118, theme.primary, theme.soft, 2.5))
    const stripX = rtl ? pad + innerW - 14 : pad
    out.push(rectObj(newId('o'), stripX, y, 14, 118, theme.accent, theme.accent, 0))
    out.push(textObj(newId('o'), pad + 32, y + 18, innerW - 64, fields.title, { fontSize: 38, color: theme.primary, bold: true, align }))
    if (fields.subtitle.trim()) {
      out.push(textObj(newId('o'), pad + 32, y + 68, innerW - 64, fields.subtitle, { fontSize: 24, color: theme.muted, align }))
    }
  } else {
    // teacher contact banner
    const y = 84
    out.push(rectObj(newId('o'), pad, y, innerW, 108, theme.border, theme.soft, 2))
    out.push(lineObj(newId('o'), pad, y, pad + innerW, y, theme.primary, 5))
    out.push(textObj(newId('o'), pad + 28, y + 16, innerW - 56, fields.teacher, { fontSize: 30, color: theme.primary, bold: true, align: 'center' }))
    if (fields.contact.trim()) {
      out.push(textObj(newId('o'), pad + 28, y + 60, innerW - 56, fields.contact, { fontSize: 22, color: theme.muted, align: 'center' }))
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// 4. Content Cards & Dividers

export function buildMemoCard(
  page: Pick<Page, 'width' | 'height'>,
  theme: MemoTheme,
  kind: MemoCardKind,
  title: string,
  body: string,
  rtl: boolean
): BoardObject[] {
  const { width: W, height: H } = page
  const pad = Math.round(W * 0.06)
  const cardW = W - pad * 2
  const headerH = 54
  const bodyText = body || ''
  const bodyH = Math.max(128, approxHeight(bodyText, 26, cardW - 56) + 28)
  const cardH = headerH + bodyH
  const y = Math.round(Math.min(H - cardH - 80, Math.max(120, H * 0.25)))
  const align: TextAlign = rtl ? 'right' : 'left'
  const headerColor = kind === 'example' || kind === 'tip' ? theme.accent : theme.primary
  const fillColor = kind === 'exercise' ? '#FFFFFF' : theme.soft
  const dash: ShapeObject['dash'] = kind === 'note' ? 'dashed' : 'solid'

  return [
    rectObj(newId('o'), pad, y, cardW, cardH, headerColor, fillColor, 2.5, dash),
    rectObj(newId('o'), pad, y, cardW, headerH, headerColor, headerColor, 0),
    textObj(newId('o'), pad + 24, y + 9, cardW - 48, title, { fontSize: 26, color: '#FFFFFF', bold: true, align }),
    textObj(newId('o'), pad + 28, y + headerH + 18, cardW - 56, bodyText, { fontSize: 26, color: theme.text, align })
  ]
}

export function buildMemoDivider(
  page: Pick<Page, 'width' | 'height'>,
  theme: MemoTheme,
  style: MemoDividerStyle,
  widthKind: MemoDividerWidth
): BoardObject[] {
  const { width: W, height: H } = page
  const frac = widthKind === 'compact' ? 0.35 : widthKind === 'medium' ? 0.6 : 0.86
  const len = Math.round(W * frac)
  const x1 = Math.round((W - len) / 2)
  const x2 = x1 + len
  const y = Math.round(H * 0.5)
  if (style === 'band') {
    return [
      rectObj(newId('o'), x1, y - 4, len, 8, theme.primary, theme.primary, 0),
      rectObj(newId('o'), Math.round(W / 2 - len * 0.12), y - 4, Math.round(len * 0.24), 8, theme.accent, theme.accent, 0)
    ]
  }
  if (style === 'diamond') {
    const cx = Math.round(W / 2)
    const d = 14
    const diamond: PolygonObject = {
      id: newId('o'),
      type: 'polygon',
      points: [cx, y - d, cx + d, y, cx, y + d, cx - d, y],
      closed: true,
      stroke: theme.accent,
      fill: theme.accent,
      strokeWidth: 2,
      dash: 'solid'
    }
    return [
      lineObj(newId('o'), x1, y, cx - d - 12, y, theme.primary, 3),
      diamond,
      lineObj(newId('o'), cx + d + 12, y, x2, y, theme.primary, 3)
    ]
  }
  return [lineObj(newId('o'), x1, y, x2, y, theme.primary, 3)]
}

// ---------------------------------------------------------------------------
// 5. Badges & Paragraph Numbers

export function buildMemoBadge(page: Pick<Page, 'width' | 'height'>, theme: MemoTheme, label: string): BoardObject[] {
  const { width: W, height: H } = page
  const text = label.trim() || '!'
  const bw = Math.min(Math.round(W * 0.5), Math.max(180, text.length * 22 + 64))
  const bh = 62
  const x = Math.round((W - bw) / 2)
  const y = Math.round(H * 0.45)
  return [
    rectObj(newId('o'), x, y, bw, bh, theme.accent, theme.primary, 3),
    textObj(newId('o'), x + 16, y + 11, bw - 32, text, { fontSize: 28, color: '#FFFFFF', bold: true, align: 'center' })
  ]
}

export function buildParagraphNumbers(
  page: Pick<Page, 'width' | 'height'>,
  theme: MemoTheme,
  opts: { start: number; count: number; style: MemoIndexStyle },
  rtl: boolean
): BoardObject[] {
  const { width: W, height: H } = page
  const count = Math.max(1, Math.min(12, Math.floor(opts.count)))
  const d = 56
  const gap = Math.min(120, Math.round((H * 0.62) / Math.max(1, count)))
  const x = rtl ? W - Math.round(W * 0.08) - d : Math.round(W * 0.08)
  const y0 = Math.round(H * 0.2)
  const out: BoardObject[] = []
  for (let i = 0; i < count; i++) {
    const y = y0 + i * gap
    const label = formatMemoIndex(opts.start + i, opts.style)
    out.push({
      id: newId('o'),
      type: 'shape',
      kind: 'ellipse',
      x,
      y,
      w: d,
      h: d,
      stroke: theme.accent,
      fill: theme.primary,
      strokeWidth: 2,
      dash: 'solid',
      flipX: false,
      flipY: false
    })
    out.push(textObj(newId('o'), x, y + 9, d, label, { fontSize: 26, color: '#FFFFFF', bold: true, align: 'center' }))
  }
  return out
}

// ---------------------------------------------------------------------------
// 6. Page Numbers (replaceable via MEMO_PAGENUM_PREFIX)

export function buildMemoPageNumber(
  page: Pick<Page, 'width' | 'height'>,
  pageIndex: number,
  totalPages: number,
  theme: MemoTheme,
  opts: {
    position: MemoPageNumPosition
    format: MemoPageNumFormat
    numerals: 'arabic-indic' | 'western'
    startAt: number
    labelPrefix?: string
  }
): BoardObject[] {
  const { width: W, height: H } = page
  const cur = formatMemoIndex(opts.startAt + pageIndex, opts.numerals)
  const tot = formatMemoIndex(opts.startAt + totalPages - 1, opts.numerals)
  const base = opts.format === 'of-total' ? `${cur} / ${tot}` : cur
  const label = opts.labelPrefix ? `${opts.labelPrefix} ${base}` : base
  const bw = opts.format === 'of-total' ? 160 : 96
  const bh = 44
  const padX = Math.round(W * 0.055)
  const y = H - Math.round(Math.min(H * 0.055, 86))
  const x = opts.position === 'bottom-center' ? Math.round((W - bw) / 2) : opts.position === 'bottom-right' ? W - padX - bw : padX

  return [
    rectObj(idWith(MEMO_PAGENUM_PREFIX), x, y, bw, bh, theme.border, theme.soft, 1.5),
    textObj(idWith(MEMO_PAGENUM_PREFIX), x + 4, y + 5, bw - 8, label, { fontSize: 22, color: theme.primary, bold: true, align: 'center' })
  ]
}

// ---------------------------------------------------------------------------
// 7. Educational Table Templates

export function buildMemoTable(
  page: Pick<Page, 'width' | 'height'>,
  theme: MemoTheme,
  template: MemoTableTemplate,
  rtl: boolean
): TableObject {
  let cells: string[][]
  if (template === 'function-values') {
    cells = rtl
      ? [
          ['س', '-2', '-1', '0', '1', '2'],
          ['د(س)', '', '', '', '', '']
        ]
      : [
          ['x', '-2', '-1', '0', '1', '2'],
          ['f(x)', '', '', '', '', '']
        ]
  } else if (template === 'frequency') {
    cells = rtl
      ? [
          ['النسبة %', 'التكرار', 'العلامات', 'القيمة / الفئة'],
          ['', '', '', ''],
          ['', '', '', ''],
          ['', '', '', ''],
          ['100%', '', '', 'المجموع']
        ]
      : [
          ['Value / Class', 'Tally', 'Frequency', 'Percent %'],
          ['', '', '', ''],
          ['', '', '', ''],
          ['', '', '', ''],
          ['Total', '', '', '100%']
        ]
  } else if (template === 'comparison') {
    cells = rtl
      ? [
          ['العنصر الثاني', 'العنصر الأول', 'وجه المقارنة'],
          ['', '', 'التعريف'],
          ['', '', 'الخصائص'],
          ['', '', 'مثال']
        ]
      : [
          ['Aspect', 'Item A', 'Item B'],
          ['Definition', '', ''],
          ['Properties', '', ''],
          ['Example', '', '']
        ]
  } else if (template === 'truth-table') {
    cells = rtl
      ? [
          ['ق ∨ ل', 'ق ∧ ل', 'ل', 'ق'],
          ['', '', 'ص', 'ص'],
          ['', '', 'خ', 'ص'],
          ['', '', 'ص', 'خ'],
          ['', '', 'خ', 'خ']
        ]
      : [
          ['p', 'q', 'p ∧ q', 'p ∨ q'],
          ['T', 'T', '', ''],
          ['T', 'F', '', ''],
          ['F', 'T', '', ''],
          ['F', 'F', '', '']
        ]
  } else {
    cells = rtl
      ? [
          ['التبرير', 'الخطوة / المعادلة', 'م'],
          ['', '', '١'],
          ['', '', '٢'],
          ['', '', '٣'],
          ['', '', '٤']
        ]
      : [
          ['#', 'Step / Equation', 'Reason'],
          ['1', '', ''],
          ['2', '', ''],
          ['3', '', ''],
          ['4', '', '']
        ]
  }

  const cols = cells[0].length
  const rows = cells.length
  const maxW = Math.round(page.width * 0.84)
  const colW = Math.max(120, Math.floor(maxW / cols))
  const totalW = colW * cols
  const rowH = 62
  return {
    id: newId('o'),
    type: 'table',
    x: Math.round((page.width - totalW) / 2),
    y: Math.round(page.height * 0.34),
    colWidths: Array(cols).fill(colW),
    rowHeights: Array(rows).fill(rowH),
    cells,
    stroke: theme.primary,
    strokeWidth: 2,
    fill: '#FFFFFF',
    headerFill: theme.soft,
    color: theme.text,
    fontFamily: 'Inter',
    fontSize: 22
  }
}
