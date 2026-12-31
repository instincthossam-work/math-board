/**
 * Grouped tool system (TeachBoard original design).
 *
 * One catalogue decides where every tool lives so that each action has exactly
 * one home: the dock shows a few labelled groups, and the classroom-tools
 * flyout lists the rest in named sections. Anything already reachable from the
 * dock (or from the always-visible top bar) is not repeated elsewhere.
 *
 * Pure and DOM-free so it can be unit tested and reused by settings/help.
 */
import type { ToolbarItemId } from '../state/settings'
import type { WidgetId } from '../state/ui'

export type DockGroupId = 'navigate' | 'ink' | 'geometry' | 'content' | 'classroom' | 'history'

export const DOCK_GROUP_ORDER: readonly DockGroupId[] = ['navigate', 'ink', 'geometry', 'content', 'classroom', 'history']

export const DOCK_GROUP_OF: Readonly<Record<ToolbarItemId, DockGroupId>> = {
  select: 'navigate',
  lasso: 'navigate',
  pan: 'navigate',
  pen: 'ink',
  highlighter: 'ink',
  eraser: 'ink',
  shape: 'geometry',
  line: 'geometry',
  polygon: 'geometry',
  compass: 'geometry',
  text: 'content',
  math: 'content',
  insert: 'content',
  resources: 'content',
  laser: 'classroom',
  teaching: 'classroom',
  undo: 'history',
  redo: 'history'
}

/** Actions that the top bar always shows at every breakpoint. */
export const TOP_BAR_ACTIONS: readonly ToolbarItemId[] = ['undo', 'redo']

export interface DockGroup {
  id: DockGroupId
  labelKey: string
  items: ToolbarItemId[]
}

export interface GroupDockOptions {
  /** Hide dock items that duplicate always-visible top bar actions (default true). */
  dedupeTopBar?: boolean
}

/**
 * Turn the user's ordered dock item list into labelled groups in a fixed,
 * predictable order. Duplicates and unknown ids are dropped; the user's
 * relative order inside a group is preserved; empty groups are omitted.
 */
export function groupDockItems(items: readonly string[], opts: GroupDockOptions = {}): DockGroup[] {
  const dedupe = opts.dedupeTopBar ?? true
  const seen = new Set<string>()
  const byGroup = new Map<DockGroupId, ToolbarItemId[]>()
  for (const raw of items) {
    if (seen.has(raw)) continue
    seen.add(raw)
    const group = DOCK_GROUP_OF[raw as ToolbarItemId]
    if (!group) continue
    if (dedupe && TOP_BAR_ACTIONS.includes(raw as ToolbarItemId)) continue
    const list = byGroup.get(group) ?? []
    list.push(raw as ToolbarItemId)
    byGroup.set(group, list)
  }
  return DOCK_GROUP_ORDER.filter((g) => byGroup.has(g)).map((g) => ({ id: g, labelKey: `dockGroup.${g}`, items: byGroup.get(g)! }))
}

export type ClassroomEntry =
  | { kind: 'widget'; id: WidgetId; labelKey: string }
  | { kind: 'tool'; id: 'compass' | 'laser'; labelKey: string }
  | { kind: 'command'; id: 'resources'; command: string; labelKey: string }

export type ClassroomSectionId = 'math' | 'measure' | 'activities' | 'focus' | 'media' | 'library'

export interface ClassroomSection {
  id: ClassroomSectionId
  labelKey: string
  entries: ClassroomEntry[]
}

const w = (id: WidgetId, labelKey: string): ClassroomEntry => ({ kind: 'widget', id, labelKey })

export const CLASSROOM_SECTIONS: readonly ClassroomSection[] = [
  {
    id: 'math',
    labelKey: 'classSection.math',
    entries: [w('calculator', 'teach.calculator'), w('graph', 'teach.graph'), w('fraction', 'teach.fraction'), w('placevalue', 'teach.placeValue'), w('statistics', 'teach.statistics'), w('balance', 'teach.balance'), w('clock', 'teach.clock')]
  },
  {
    id: 'measure',
    labelKey: 'classSection.measure',
    entries: [w('ruler', 'teach.ruler'), w('protractor', 'teach.protractor'), w('setsquare', 'teach.setsquare'), { kind: 'tool', id: 'compass', labelKey: 'teach.compass' }]
  },
  {
    id: 'activities',
    labelKey: 'classSection.activities',
    entries: [w('timer', 'teach.timer'), w('picker', 'teach.picker'), w('spinner', 'teach.spinner')]
  },
  {
    id: 'focus',
    labelKey: 'classSection.focus',
    entries: [{ kind: 'tool', id: 'laser', labelKey: 'classSection.laser' }, w('spotlight', 'teach.spotlight'), w('magnifier', 'teach.magnifier'), w('shade', 'teach.shade')]
  },
  {
    id: 'media',
    labelKey: 'classSection.media',
    entries: [w('camera', 'teach.camera'), w('recorder', 'teach.recorder')]
  },
  {
    id: 'library',
    labelKey: 'classSection.library',
    entries: [{ kind: 'command', id: 'resources', command: 'view.resources', labelKey: 'dock.resourceLibrary' }]
  }
]

/**
 * Sections for the classroom-tools flyout, omitting any entry the dock
 * already shows directly (e.g. compass, laser, resource library) so that
 * every action has one home. Empty sections are omitted.
 */
export function classroomSections(dockItems: readonly string[]): ClassroomSection[] {
  const onDock = new Set(dockItems)
  return CLASSROOM_SECTIONS.map((s) => ({ ...s, entries: s.entries.filter((e) => e.kind === 'widget' || !onDock.has(e.id)) })).filter((s) => s.entries.length > 0)
}

/** Every flyout entry id, in display order (used by tests and help). */
export function classroomEntryIds(sections: readonly ClassroomSection[]): string[] {
  return sections.flatMap((s) => s.entries.map((e) => e.id))
}
