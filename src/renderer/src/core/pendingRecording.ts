import type { RecordMode } from './recorder'

/** A browser recording is tab-local, not widget-local. Keep its original Blob
 * across widget dismissal, even after download initiation, until the teacher
 * explicitly discards or replaces it. */
export interface PendingRecordingData {
  blob: Blob
  extension: string
  mode: RecordMode
  durationMs: number
  fileName: string
}
type Phase = 'idle' | 'capturing' | 'finishing' | 'ready'
interface Snapshot { phase: Phase; result: PendingRecordingData | null; saving: boolean; downloadInitiated: boolean }
const idle: Snapshot = { phase: 'idle', result: null, saving: false, downloadInitiated: false }

export function createPendingRecordingStore() {
  let snapshot: Snapshot = idle
  let token: symbol | null = null
  let saving: Promise<boolean> | null = null
  const listeners = new Set<() => void>()
  const update = (next: Snapshot) => { snapshot = next; listeners.forEach(cb => cb()) }
  return {
    getSnapshot: () => snapshot,
    subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb) } },
    hasUnsaved: () => snapshot.phase !== 'idle' && !snapshot.downloadInitiated,
    begin(): symbol | null {
      if (snapshot.phase !== 'idle') return null
      token = Symbol('recording')
      update({ phase: 'capturing', result: null, saving: false, downloadInitiated: false })
      return token
    },
    finishing(id: symbol | null) {
      if (id && id === token && snapshot.phase === 'capturing') update({ phase: 'finishing', result: null, saving: false, downloadInitiated: false })
    },
    complete(id: symbol | null, result: PendingRecordingData) {
      if (!id || id !== token || !['capturing','finishing'].includes(snapshot.phase)) return false
      token = null
      if (!result.blob.size) { update(idle); return false }
      update({ phase: 'ready', result, saving: false, downloadInitiated: false })
      return true
    },
    abort(id: symbol | null) {
      if (id && id === token) { token = null; update(idle) }
    },
    discard(result: PendingRecordingData) {
      if (snapshot.result !== result || snapshot.saving) return false
      update(idle)
      return true
    },
    save(result: PendingRecordingData, write: (data: PendingRecordingData) => Promise<boolean>): Promise<boolean> {
      if (snapshot.result !== result) return Promise.resolve(false)
      if (saving) return saving
      update({ ...snapshot, saving: true })
      // Call in the original click stack so browser download activation is not lost.
      let attempt: Promise<boolean>
      try { attempt = write(result) } catch { attempt = Promise.resolve(false) }
      saving = Promise.resolve(attempt).catch(() => false).then(ok => {
        saving = null
        if (snapshot.result === result) update({ ...snapshot, saving: false, downloadInitiated: snapshot.downloadInitiated || ok })
        return ok
      })
      return saving
    }
  }
}

export const pendingRecording = createPendingRecordingStore()
