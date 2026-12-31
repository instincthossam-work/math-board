import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import type { LiveEditRequest, LiveSource, LiveStateMap, LiveWidget } from '../core/liveResult'
import { makeLiveSource } from '../core/liveResult'
import type { TextObject } from '../core/model'
import { canvasMeasure } from '../core/text'
import { currentPage, useDoc } from './doc'
import { getCurrentPage, insertTextAt, updateObjects } from './ops'
import { useUi } from './ui'

/**
 * Live tool results: reopen a placed result in its tool and update the same
 * text object (ZadLoop slice 2). See core/liveResult.ts.
 */
export const useLiveEdit = create<{ req: LiveEditRequest | null }>(() => ({ req: null }))

let nonce = 0

/** Opens the tool that produced `obj` with its saved state. */
export function openLiveSource(obj: TextObject): boolean {
  if (!obj.source) return false
  useLiveEdit.setState({ req: { source: obj.source, targetId: obj.id, nonce: ++nonce } })
  const ui = useUi.getState()
  if (!ui.widgets.includes(obj.source.widget)) ui.toggleWidget(obj.source.widget)
  return true
}

/** The text object a tool would update right now, if it still exists on this page. */
export function liveTarget(widget: LiveWidget): TextObject | null {
  const req = useLiveEdit.getState().req
  if (!req || req.source.widget !== widget || !req.targetId) return null
  const hit = currentPage(useDoc.getState()).objects.find((o) => o.id === req.targetId)
  return hit && hit.type === 'text' ? hit : null
}

/** Places a new live result, or rewrites the reopened one in a single undo step. */
export function placeLiveResult<K extends LiveWidget>(widget: K, text: string, state: LiveStateMap[K]): void {
  const source: LiveSource = makeLiveSource(widget, state)
  const target = liveTarget(widget)
  if (target) {
    updateObjects([target.id], 'Update tool result', (o) => {
      if (o.type !== 'text') return o
      const lines = text.split('\n')
      const longest = Math.max(...lines.map((l) => canvasMeasure(`${o.fontSize}px sans-serif`, l)))
      const fittedW = Math.min(getCurrentPage().width * 0.8, Math.max(200, longest + 40))
      return { ...o, text, source, w: Math.max(o.w, fittedW) }
    })
    useDoc.getState().setSelection([target.id])
  } else {
    insertTextAt(text, undefined, source)
  }
  useUi.getState().setTool('select')
}

/**
 * Loads requested state into a tool. Returns whether "place" will update an
 * existing object, so the button can say so. Clears the request on unmount.
 */
export function useLiveSeed<K extends LiveWidget>(widget: K, apply: (state: LiveStateMap[K]) => void): boolean {
  const req = useLiveEdit((s) => s.req)
  const applyRef = useRef(apply)
  applyRef.current = apply
  const mine = req && req.source.widget === widget ? req : null
  useEffect(() => {
    if (mine) applyRef.current(mine.source.state as LiveStateMap[K])
  }, [mine?.nonce])
  useEffect(
    () => () => {
      const cur = useLiveEdit.getState().req
      if (cur && cur.source.widget === widget) useLiveEdit.setState({ req: null })
    },
    [widget]
  )
  const page = useDoc((s) => currentPage(s))
  return !!mine?.targetId && page.objects.some((o) => o.id === mine.targetId && o.type === 'text')
}
