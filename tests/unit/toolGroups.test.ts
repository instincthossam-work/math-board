import { describe, expect, it } from 'vitest'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'
import { ALL_TOOLBAR_ITEMS, defaultSettings } from '../../src/renderer/src/state/settings'
import { CLASSROOM_SECTIONS, DOCK_GROUP_OF, DOCK_GROUP_ORDER, classroomEntryIds, classroomSections, groupDockItems } from '../../src/renderer/src/core/toolGroups'

const WIDGETS = ['timer', 'calculator', 'graph', 'clock', 'fraction', 'placevalue', 'spinner', 'statistics', 'balance', 'camera', 'recorder', 'ruler', 'protractor', 'setsquare', 'magnifier', 'spotlight', 'shade', 'picker']

const DEFAULT_ITEMS = defaultSettings().toolbar.items

describe('dock groups', () => {
  it('assigns every toolbar item to exactly one known group', () => {
    for (const { id } of ALL_TOOLBAR_ITEMS) expect(DOCK_GROUP_ORDER).toContain(DOCK_GROUP_OF[id])
    expect(Object.keys(DOCK_GROUP_OF).sort()).toEqual(ALL_TOOLBAR_ITEMS.map((i) => i.id).sort())
  })

  it('groups the default dock into labelled groups in a fixed order', () => {
    const groups = groupDockItems(DEFAULT_ITEMS)
    expect(groups.map((g) => g.id)).toEqual(['navigate', 'ink', 'geometry', 'content', 'classroom'])
    expect(groups.find((g) => g.id === 'ink')!.items).toEqual(['pen', 'highlighter', 'eraser'])
    expect(groups.find((g) => g.id === 'classroom')!.items).toEqual(['laser', 'teaching'])
  })

  it('does not repeat undo/redo already shown by the top bar, unless asked', () => {
    const flat = groupDockItems(DEFAULT_ITEMS).flatMap((g) => g.items)
    expect(flat).not.toContain('undo')
    expect(flat).not.toContain('redo')
    const withHistory = groupDockItems(DEFAULT_ITEMS, { dedupeTopBar: false })
    expect(withHistory.at(-1)).toMatchObject({ id: 'history', items: ['undo', 'redo'] })
  })

  it('keeps one home per item: duplicates and unknown ids are dropped', () => {
    const groups = groupDockItems(['pen', 'pen', 'bogus', 'select', 'eraser', 'select'])
    expect(groups.map((g) => [g.id, g.items])).toEqual([
      ['navigate', ['select']],
      ['ink', ['pen', 'eraser']]
    ])
  })

  it('preserves the user order inside a group and regroups scattered items', () => {
    const groups = groupDockItems(['eraser', 'text', 'pen', 'select'])
    expect(groups.map((g) => g.id)).toEqual(['navigate', 'ink', 'content'])
    expect(groups[1].items).toEqual(['eraser', 'pen'])
  })

  it('handles an empty dock', () => {
    expect(groupDockItems([])).toEqual([])
  })
})

describe('classroom tools sections', () => {
  it('lists every teaching widget exactly once', () => {
    const ids = classroomEntryIds(CLASSROOM_SECTIONS)
    for (const w of WIDGETS) expect(ids.filter((x) => x === w)).toHaveLength(1)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('never repeats on the flyout what the default dock already shows', () => {
    const dock = new Set(groupDockItems(DEFAULT_ITEMS).flatMap((g) => g.items as string[]))
    const ids = classroomEntryIds(classroomSections(DEFAULT_ITEMS))
    expect(ids.filter((id) => dock.has(id))).toEqual([])
    expect(ids).not.toContain('compass')
    expect(ids).not.toContain('laser')
    expect(ids).toContain('resources')
  })

  it('brings compass/laser/resources back to the flyout when removed from the dock', () => {
    const ids = classroomEntryIds(classroomSections(['select', 'pen', 'teaching']))
    expect(ids).toEqual(expect.arrayContaining(['compass', 'laser', 'resources']))
  })

  it('every action stays reachable: dock ∪ flyout covers widgets + compass + laser + resources', () => {
    for (const items of [DEFAULT_ITEMS, ['teaching'], ['teaching', 'compass', 'laser', 'resources']]) {
      const reach = new Set([...groupDockItems(items).flatMap((g) => g.items as string[]), ...classroomEntryIds(classroomSections(items))])
      for (const id of [...WIDGETS, 'compass', 'laser', 'resources']) expect(reach.has(id), `${id} with ${items}`).toBe(true)
    }
  })

  it('omits empty sections and keeps a stable section order', () => {
    const order = classroomSections(DEFAULT_ITEMS).map((s) => s.id)
    expect(order).toEqual(['math', 'measure', 'activities', 'focus', 'media', 'library'])
    const without = classroomSections(['teaching', 'resources']).map((s) => s.id)
    expect(without).not.toContain('library')
  })
})

describe('tool group i18n', () => {
  it('has real Arabic and English labels for every group and section', () => {
    const keys = [...DOCK_GROUP_ORDER.map((g) => `dockGroup.${g}`), ...CLASSROOM_SECTIONS.flatMap((s) => [s.labelKey, ...s.entries.map((e) => e.labelKey)])]
    for (const k of keys) {
      expect((en as Record<string, string>)[k], k).toBeTruthy()
      expect((ar as Record<string, string>)[k], k).toMatch(/[\u0600-\u06FF]/)
    }
  })
})
