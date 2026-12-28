import { Sparkles, Undo2, Sigma } from 'lucide-react'
import type { BoardObject } from '../../core/model'
import { useLocale } from '../../i18n'
import { improveSelectedInk, restoreSelectedInk, reviewSelectedMath } from '../../state/inkOps'

export function InkSelectionControls({ objects }: { objects: BoardObject[] }) {
  const ar = useLocale() === 'ar'
  const canRefine = objects.some(o => o.type === 'stroke' && o.tool === 'pen' && o.style === 'pen')
  const canRestore = objects.some(o => o.type === 'stroke' && o.rawPoints)
  const canRecognize = objects.length > 0 && objects.every(o => o.type === 'stroke' && o.tool === 'pen')
  if (!canRefine && !canRestore && !canRecognize) return null
  return <div className="pbar__group" role="group" aria-label={ar ? 'تحسين الحبر' : 'Ink refinement'}>
    {canRefine && <>
      <button className="btn btn--secondary btn--small" type="button" onClick={() => improveSelectedInk(0.55)} data-testid="ink-refine" title={ar ? 'تنعيم محافظ / تراجع أو استعادة الأصل' : 'Conservative smoothing; undo or restore original'}>
        <Sparkles size={14} /> {ar ? 'حسّن الخط' : 'Refine ink'}
      </button>
      <button className="btn btn--secondary btn--small" type="button" onClick={() => improveSelectedInk(0.8)} title={ar ? 'تنقية أقوى من المسار الأصلي' : 'Stronger refinement from original ink'}>
        {ar ? 'أقوى' : 'Stronger'}
      </button>
    </>}
    {canRestore && <button className="btn btn--secondary btn--small" type="button" onClick={restoreSelectedInk} data-testid="ink-restore">
      <Undo2 size={14} /> {ar ? 'استعادة الأصل' : 'Restore original'}
    </button>}
    {canRecognize && <button className="btn btn--secondary btn--small" type="button" onClick={reviewSelectedMath} data-testid="ink-recognize">
      <Sigma size={14} /> {ar ? 'قراءة رياضية' : 'Read math ink'}
    </button>}
  </div>
}
