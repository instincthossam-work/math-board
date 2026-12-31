import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { produce } from 'immer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'
import { createDocument } from '../../src/renderer/src/core/document'
import {
  LIVE_WIDGETS,
  liveWidgetLabelKey,
  makeLiveSource,
  sanitizeLiveSource,
  type LiveSource
} from '../../src/renderer/src/core/liveResult'
import type { LessonDocument, TextObject } from '../../src/renderer/src/core/model'
import { deserializeLesson, serializeLesson } from '../../src/renderer/src/core/serialization'
import { currentPage, useDoc } from '../../src/renderer/src/state/doc'
import { liveTarget, openLiveSource, placeLiveResult, useLiveEdit } from '../../src/renderer/src/state/liveEdit'
import { deleteSelection } from '../../src/renderer/src/state/ops'
import { useUi } from '../../src/renderer/src/state/ui'

const opts = { appName: 'Test', appVersion: '1.0.0' }

const VALID_SOURCES: LiveSource[] = [
  makeLiveSource('fraction', { fraction: { num: 3, den: 4 }, second: { num: 1, den: 4 }, operation: 'add' }),
  makeLiveSource('clock', { minutes: 10 * 60 + 15 }),
  makeLiveSource('graph', { rows: [{ expr: 'x^2', color: '#1E88E5', visible: true }] }),
  makeLiveSource('calculator', { mode: 'comp', angle: 'deg', expr: 'sin(30)', fields: { a: '1' } }),
  makeLiveSource('balance', { left: [5, 3.256], right: [8.25] }),
  makeLiveSource('placevalue', { counts: { thousands: 3, hundreds: 4, tens: 5, ones: 6 } }),
  makeLiveSource('statistics', { values: [3, 5.129, 7, -2] }),
  makeLiveSource('spinner', {
    segments: [
      { label: 'Red', color: '#e5484d', weight: 2 },
      { label: 'Blue', color: '#3e8ef7', weight: 1 }
    ],
    counts: [3, 1],
    winner: 0
  })
]

describe('sanitizeLiveSource & makeLiveSource', () => {
  it('accepts valid states for all 8 widgets and rounds numeric bounds', () => {
    expect(VALID_SOURCES).toHaveLength(LIVE_WIDGETS.length)
    for (const s of VALID_SOURCES) {
      expect(sanitizeLiveSource(s)).toEqual(s)
    }
    expect(sanitizeLiveSource(VALID_SOURCES.find((s) => s.widget === 'balance'))).toEqual({
      widget: 'balance',
      v: 1,
      state: { left: [5, 3.26], right: [8.25] }
    })
    expect(sanitizeLiveSource(VALID_SOURCES.find((s) => s.widget === 'statistics'))).toEqual({
      widget: 'statistics',
      v: 1,
      state: { values: [3, 5.13, 7, -2] }
    })
  })

  it('rejects unknown widgets, wrong versions, and malformed or out-of-bounds payloads', () => {
    expect(sanitizeLiveSource(null)).toBeNull()
    expect(sanitizeLiveSource({ widget: 'unknown', v: 1, state: {} })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'clock', v: 2, state: { minutes: 60 } })).toBeNull()

    expect(sanitizeLiveSource({ widget: 'fraction', v: 1, state: { fraction: { num: 1, den: 0 }, second: { num: 1, den: 2 }, operation: null } })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'fraction', v: 1, state: { fraction: { num: 1, den: 2 }, second: { num: 1, den: 2 }, operation: 'pow' } })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'clock', v: 1, state: { minutes: 24 * 60 } })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'clock', v: 1, state: { minutes: 10.5 } })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'graph', v: 1, state: { rows: [] } })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'calculator', v: 1, state: { mode: 'comp', angle: 'deg', expr: '1+1', fields: 'bad' } })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'balance', v: 1, state: { left: [0], right: [] } })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'balance', v: 1, state: { left: [1000], right: [] } })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'balance', v: 1, state: { left: Array(13).fill(1), right: [] } })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'placevalue', v: 1, state: { counts: { thousands: 10, hundreds: 0, tens: 0, ones: 0 } } })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'placevalue', v: 1, state: { counts: { thousands: 0, hundreds: 0, tens: 20, ones: 0 } } })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'statistics', v: 1, state: { values: [] } })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'statistics', v: 1, state: { values: [10000] } })).toBeNull()
    expect(sanitizeLiveSource({ widget: 'statistics', v: 1, state: { values: Array(31).fill(1) } })).toBeNull()
    expect(
      sanitizeLiveSource({
        widget: 'spinner',
        v: 1,
        state: { segments: [{ label: 'Only', color: '#000', weight: 1 }], counts: [0], winner: null }
      })
    ).toBeNull()
    expect(
      sanitizeLiveSource({
        widget: 'spinner',
        v: 1,
        state: {
          segments: [
            { label: ' ', color: '#000', weight: 1 },
            { label: 'B', color: '#fff', weight: 1 }
          ],
          counts: [0, 0],
          winner: null
        }
      })
    ).toBeNull()
    expect(
      sanitizeLiveSource({
        widget: 'spinner',
        v: 1,
        state: {
          segments: [
            { label: 'A', color: '#000', weight: 1 },
            { label: 'B', color: '#fff', weight: 1 }
          ],
          counts: [0],
          winner: null
        }
      })
    ).toBeNull()
    expect(
      sanitizeLiveSource({
        widget: 'spinner',
        v: 1,
        state: {
          segments: [
            { label: 'A', color: '#000', weight: 1 },
            { label: 'B', color: '#fff', weight: 1 }
          ],
          counts: [0, 0],
          winner: 2
        }
      })
    ).toBeNull()

    expect(() => makeLiveSource('clock', { minutes: -1 })).toThrow()
    expect(() => makeLiveSource('balance', { left: [-5], right: [] })).toThrow()
  })
})

describe('liveResult i18n keys', () => {
  it('resolves every widget label key and live action key in English and real Arabic', () => {
    const enMap = en as Record<string, string>
    const arMap = ar as Record<string, string>
    for (const w of LIVE_WIDGETS) {
      const key = liveWidgetLabelKey(w)
      expect(enMap[key], `en missing ${key}`).toBeTruthy()
      expect(arMap[key], `ar missing ${key}`).toBeTruthy()
      expect(arMap[key]).toMatch(/[\u0600-\u06FF]/)
    }
    expect(liveWidgetLabelKey('placevalue')).toBe('teach.placeValue')
    for (const key of ['live.editInTool', 'live.updateOnPage']) {
      expect(enMap[key]).toBeTruthy()
      expect(arMap[key]).toMatch(/[\u0600-\u06FF]/)
    }
  })
})

describe('.tboard serialization for live tool results', () => {
  it('preserves TextObject.source for all 8 widgets across repeated save/open cycles', () => {
    const doc = produce(createDocument(), (d) => {
      const p = d.sections[0].pages[0]
      VALID_SOURCES.forEach((source, i) => {
        const obj: TextObject = {
          id: `live-${i}`,
          type: 'text',
          x: 10,
          y: 10 + i * 50,
          w: 300,
          h: 40,
          text: `Result ${source.widget}`,
          fontFamily: 'Inter',
          fontSize: 24,
          color: '#1E2228',
          bold: false,
          italic: false,
          underline: false,
          align: 'left',
          background: null,
          source
        }
        p.objects.push(obj as never)
      })
    }) as LessonDocument

    let roundTripped = doc
    for (let i = 0; i < 2; i++) {
      const { doc: next, warnings } = deserializeLesson(serializeLesson(roundTripped, opts))
      expect(warnings).toEqual([])
      roundTripped = next
    }

    const objs = roundTripped.sections[0].pages[0].objects as TextObject[]
    expect(objs.map((o) => o.source)).toEqual(VALID_SOURCES)
  })

  it('drops malformed source payloads while still opening the text object', () => {
    const doc = produce(createDocument(), (d) => {
      d.sections[0].pages[0].objects.push({
        id: 't1',
        type: 'text',
        x: 0,
        y: 0,
        w: 200,
        h: 40,
        text: 'Kept text',
        fontFamily: 'Inter',
        fontSize: 24,
        color: '#000',
        bold: false,
        italic: false,
        underline: false,
        align: 'left',
        background: null
      } as never)
    }) as LessonDocument

    const files = unzipSync(serializeLesson(doc, opts))
    const body = JSON.parse(strFromU8(files['document.json']))
    body.sections[0].pages[0].objects[0].source = { widget: 'balance', v: 1, state: { left: [-999], right: [] } }
    files['document.json'] = strToU8(JSON.stringify(body))

    const { doc: back, warnings } = deserializeLesson(zipSync(files))
    expect(warnings).toEqual([])
    const obj = back.sections[0].pages[0].objects[0] as TextObject
    expect(obj.text).toBe('Kept text')
    expect(obj.source).toBeUndefined()
  })
})

describe('liveEdit state operations', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { querySelector: () => null, createElement: () => ({ getContext: () => null }) })
    const fresh = createDocument()
    useDoc.getState().reset(fresh, null, true)
    useLiveEdit.setState({ req: null })
    useUi.setState({ widgets: [], tool: 'select' })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('places, reopens, updates in place with single undo step, and handles deleted targets', () => {
    placeLiveResult('fraction', '3/4', { fraction: { num: 3, den: 4 }, second: { num: 1, den: 4 }, operation: null })
    let page = currentPage(useDoc.getState())
    expect(page.objects).toHaveLength(1)
    const first = page.objects[0] as TextObject
    expect(first.text).toBe('3/4')
    expect(first.source?.widget).toBe('fraction')
    expect(useDoc.getState().selection).toEqual([first.id])

    expect(openLiveSource(first)).toBe(true)
    expect(useUi.getState().widgets).toContain('fraction')
    expect(liveTarget('fraction')?.id).toBe(first.id)

    const updatedText = '3/4 + 1/4 = 1 — very long live explanation text'
    placeLiveResult('fraction', updatedText, { fraction: { num: 3, den: 4 }, second: { num: 1, den: 4 }, operation: 'add' })
    page = currentPage(useDoc.getState())
    expect(page.objects).toHaveLength(1)
    const updated = page.objects[0] as TextObject
    expect(updated.id).toBe(first.id)
    expect(updated.text).toBe(updatedText)
    expect(updated.w).toBeGreaterThanOrEqual(first.w)
    expect(updated.source).toEqual({
      widget: 'fraction',
      v: 1,
      state: { fraction: { num: 3, den: 4 }, second: { num: 1, den: 4 }, operation: 'add' }
    })

    // Single undo step reverts both text and source.
    useDoc.getState().undo()
    const reverted = currentPage(useDoc.getState()).objects[0] as TextObject
    expect(reverted.text).toBe('3/4')
    expect(reverted.source).toEqual(first.source)

    // Deleting the targeted object clears liveTarget and inserts a new object instead of crashing.
    useDoc.getState().setSelection([first.id])
    deleteSelection()
    expect(currentPage(useDoc.getState()).objects).toHaveLength(0)
    expect(liveTarget('fraction')).toBeNull()

    placeLiveResult('fraction', '1/2', { fraction: { num: 1, den: 2 }, second: { num: 1, den: 4 }, operation: null })
    page = currentPage(useDoc.getState())
    expect(page.objects).toHaveLength(1)
    expect((page.objects[0] as TextObject).id).not.toBe(first.id)
    expect((page.objects[0] as TextObject).text).toBe('1/2')
  })
})
