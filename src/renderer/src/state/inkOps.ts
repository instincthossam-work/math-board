import { refineInk, restoreInk } from '../core/inkFidelity.mjs'
import { recognizeSelectedMath } from '../core/inkMathReview.mjs'
import { currentPage, useDoc } from './doc'
import { getSelectedObjects, selectionBounds, updateObjects } from './ops'
import { useSettings } from './settings'
import { useUi } from './ui'

const ar = () => useSettings.getState().settings.language === 'ar'

/** Explicit selection-only refinement: preserve editable objects and commit once. */
export function improveSelectedInk(strength = 0.55): void {
  const selected = getSelectedObjects()
  const editable = new Map(selected.map(o => [o.id, refineInk(o, strength)]))
  if (!selected.some(o => editable.get(o.id) !== o)) {
    useUi.getState().toast(ar() ? 'الحبر المحدد لا يحتاج تنقية إضافية.' : 'Selected ink needs no further refinement.')
    return
  }
  updateObjects(selected.map(o => o.id), 'Refine handwriting', o => editable.get(o.id) ?? o)
}

export function restoreSelectedInk(): void {
  const selected = getSelectedObjects().filter(o => o.type === 'stroke' && o.rawPoints)
  if (!selected.length) return
  updateObjects(selected.map(o => o.id), 'Restore original ink', restoreInk)
}

/** Local template math only, never OCR or destructive conversion. */
export function reviewSelectedMath(): void {
  const s = useDoc.getState()
  const selected = getSelectedObjects()
  if (!selected.length || selected.some(o => o.type !== 'stroke' || o.tool !== 'pen')) return
  const page = currentPage(s)
  const bounds = selectionBounds(selected)
  let suggestion
  try { suggestion = recognizeSelectedMath(selected) }
  catch { suggestion = null }
  if (!suggestion) {
    useUi.getState().toast(ar() ? 'لم نحصل على اقتراح رياضي موثوق. حدّد رموزًا أقل، أو استخدم محرر المعادلات.' : 'No reliable math suggestion. Select fewer symbols or use the equation editor.', 'info')
    return
  }
  const x = Math.max(0, Math.min(page.width - 60, bounds?.x ?? 0))
  const y = bounds ? (bounds.y + bounds.h + 80 < page.height ? bounds.y + bounds.h + 45 : Math.max(40, bounds.y - 45)) : page.height / 2
  useUi.getState().openDialog({ kind: 'math', initialLatex: suggestion.latex, sourcePageId: s.pageId, at: { x, y } })
}
