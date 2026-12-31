/**
 * Live tool results (ZadLoop slice 2).
 *
 * "Place on page" from a teaching tool creates an ordinary, editable text
 * object that also remembers the tool state that produced it. The teacher can
 * reopen that state in the tool, change it and update the same object — after
 * saving and reopening the lesson too. Everything here is pure, bounded data so
 * it survives the .tboard schema and never trusts file input.
 */

export const LIVE_WIDGETS = [
  'fraction',
  'clock',
  'graph',
  'calculator',
  'balance',
  'placevalue',
  'statistics',
  'spinner'
] as const
export type LiveWidget = (typeof LIVE_WIDGETS)[number]

export interface FractionLiveState {
  fraction: { num: number; den: number }
  second: { num: number; den: number }
  operation: 'add' | 'subtract' | 'compare' | null
}
export interface ClockLiveState {
  minutes: number
}
export interface GraphLiveState {
  rows: { expr: string; color: string; visible: boolean }[]
}
export interface CalculatorLiveState {
  mode: string
  angle: string
  expr: string
  fields: Record<string, string>
}
export interface BalanceLiveState {
  left: number[]
  right: number[]
}
export interface PlaceValueLiveState {
  counts: { thousands: number; hundreds: number; tens: number; ones: number }
}
export interface StatisticsLiveState {
  values: number[]
}
export interface SpinnerLiveState {
  segments: { label: string; color: string; weight: number }[]
  counts: number[]
  winner: number | null
}

export interface LiveStateMap {
  fraction: FractionLiveState
  clock: ClockLiveState
  graph: GraphLiveState
  calculator: CalculatorLiveState
  balance: BalanceLiveState
  placevalue: PlaceValueLiveState
  statistics: StatisticsLiveState
  spinner: SpinnerLiveState
}

export type LiveSource = { [K in LiveWidget]: { widget: K; v: 1; state: LiveStateMap[K] } }[LiveWidget]

/** Locale key for the widget's display name (note camelCase `teach.placeValue`). */
export function liveWidgetLabelKey(widget: LiveWidget): string {
  return widget === 'placevalue' ? 'teach.placeValue' : `teach.${widget}`
}

const MAX_STR = 500
const MAX_ROWS = 8
const MAX_FIELDS = 40
const MAX_DEN = 100
const MAX_BALANCE_PAN = 12
const MAX_BALANCE_WEIGHT = 999
const MAX_PLACE_COUNT = 19
const MAX_PLACE_VALUE = 9999
const MAX_STATS_VALUES = 30
const MAX_STATS_ABS = 9999
const MIN_SPINNER_SEGMENTS = 2
const MAX_SPINNER_SEGMENTS = 12
const MAX_SPINNER_WEIGHT = 20
const MAX_SPINNER_LABEL = 24
const MAX_SPINNER_COUNT = 100000

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown, max = MAX_STR): string | null => (typeof v === 'string' && v.length <= max ? v : null)
const int = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null
const round2 = (n: number): number => {
  const r = (Math.sign(n) * Math.round(Math.abs(n) * 100)) / 100
  return r === 0 ? 0 : r
}

function frac(v: unknown): { num: number; den: number } | null {
  if (!isObj(v)) return null
  const den = int(v.den, 1, MAX_DEN)
  const num = den === null ? null : int(v.num, 0, den * 10)
  return den === null || num === null ? null : { num, den }
}

function fractionState(v: unknown): FractionLiveState | null {
  if (!isObj(v)) return null
  const a = frac(v.fraction)
  const b = frac(v.second)
  const op = v.operation === null || v.operation === undefined ? null : v.operation
  if (!a || !b) return null
  if (op !== null && op !== 'add' && op !== 'subtract' && op !== 'compare') return null
  return { fraction: a, second: b, operation: op }
}

function clockState(v: unknown): ClockLiveState | null {
  if (!isObj(v)) return null
  const minutes = int(v.minutes, 0, 24 * 60 - 1)
  return minutes === null ? null : { minutes }
}

function graphState(v: unknown): GraphLiveState | null {
  if (!isObj(v) || !Array.isArray(v.rows) || v.rows.length < 1 || v.rows.length > MAX_ROWS) return null
  const rows: GraphLiveState['rows'] = []
  for (const r of v.rows) {
    if (!isObj(r)) return null
    const expr = str(r.expr, 200)
    const color = str(r.color, 64)
    if (expr === null || color === null || typeof r.visible !== 'boolean') return null
    rows.push({ expr, color, visible: r.visible })
  }
  return { rows }
}

function calculatorState(v: unknown): CalculatorLiveState | null {
  if (!isObj(v)) return null
  const mode = str(v.mode, 40)
  const angle = str(v.angle, 10)
  const expr = str(v.expr, 2000)
  if (mode === null || angle === null || expr === null || !isObj(v.fields)) return null
  const entries = Object.entries(v.fields)
  if (entries.length > MAX_FIELDS) return null
  const fields: Record<string, string> = {}
  for (const [k, val] of entries) {
    const s = str(val)
    if (k.length > 60 || s === null) return null
    fields[k] = s
  }
  return { mode, angle, expr, fields }
}

function balancePan(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length > MAX_BALANCE_PAN) return null
  const out: number[] = []
  for (const entry of v) {
    if (typeof entry !== 'number' || !Number.isFinite(entry) || entry <= 0 || entry > MAX_BALANCE_WEIGHT) return null
    const r = round2(entry)
    if (r <= 0) return null
    out.push(r)
  }
  return out
}

function balanceState(v: unknown): BalanceLiveState | null {
  if (!isObj(v)) return null
  const left = balancePan(v.left)
  const right = balancePan(v.right)
  return left && right ? { left, right } : null
}

function placeValueState(v: unknown): PlaceValueLiveState | null {
  if (!isObj(v) || !isObj(v.counts)) return null
  const thousands = int(v.counts.thousands, 0, MAX_PLACE_COUNT)
  const hundreds = int(v.counts.hundreds, 0, MAX_PLACE_COUNT)
  const tens = int(v.counts.tens, 0, MAX_PLACE_COUNT)
  const ones = int(v.counts.ones, 0, MAX_PLACE_COUNT)
  if (thousands === null || hundreds === null || tens === null || ones === null) return null
  if (thousands * 1000 + hundreds * 100 + tens * 10 + ones > MAX_PLACE_VALUE) return null
  return { counts: { thousands, hundreds, tens, ones } }
}

function statisticsState(v: unknown): StatisticsLiveState | null {
  if (!isObj(v) || !Array.isArray(v.values) || v.values.length < 1 || v.values.length > MAX_STATS_VALUES) return null
  const values: number[] = []
  for (const entry of v.values) {
    if (typeof entry !== 'number' || !Number.isFinite(entry) || entry < -MAX_STATS_ABS || entry > MAX_STATS_ABS) return null
    values.push(round2(entry))
  }
  return { values }
}

function spinnerState(v: unknown): SpinnerLiveState | null {
  if (!isObj(v) || !Array.isArray(v.segments) || v.segments.length < MIN_SPINNER_SEGMENTS || v.segments.length > MAX_SPINNER_SEGMENTS) {
    return null
  }
  const segments: SpinnerLiveState['segments'] = []
  for (const seg of v.segments) {
    if (!isObj(seg)) return null
    const label = str(seg.label, MAX_SPINNER_LABEL)
    const color = str(seg.color, 64)
    const weight = int(seg.weight, 1, MAX_SPINNER_WEIGHT)
    if (label === null || label.trim().length === 0 || color === null || weight === null) return null
    segments.push({ label, color, weight })
  }
  if (!Array.isArray(v.counts) || v.counts.length !== segments.length) return null
  const counts: number[] = []
  for (const c of v.counts) {
    const n = int(c, 0, MAX_SPINNER_COUNT)
    if (n === null) return null
    counts.push(n)
  }
  let winner: number | null = null
  if (v.winner !== null && v.winner !== undefined) {
    const w = int(v.winner, 0, segments.length - 1)
    if (w === null) return null
    winner = w
  }
  return { segments, counts, winner }
}

const SANITIZERS: { [K in LiveWidget]: (v: unknown) => LiveStateMap[K] | null } = {
  fraction: fractionState,
  clock: clockState,
  graph: graphState,
  calculator: calculatorState,
  balance: balanceState,
  placevalue: placeValueState,
  statistics: statisticsState,
  spinner: spinnerState
}

/** Returns a clean live source, or null when the input is not a valid one. */
export function sanitizeLiveSource(raw: unknown): LiveSource | null {
  if (!isObj(raw) || raw.v !== 1 || typeof raw.widget !== 'string') return null
  const widget = raw.widget as LiveWidget
  if (!(LIVE_WIDGETS as readonly string[]).includes(widget)) return null
  const state = SANITIZERS[widget](raw.state)
  return state ? ({ widget, v: 1, state } as LiveSource) : null
}

export function makeLiveSource<K extends LiveWidget>(widget: K, state: LiveStateMap[K]): LiveSource {
  const clean = sanitizeLiveSource({ widget, v: 1, state })
  if (!clean) throw new Error(`Invalid live state for ${widget}`)
  return clean
}

/** Pending request to load a placed result back into its tool. */
export interface LiveEditRequest {
  source: LiveSource
  /** Text object that "Update on page" rewrites; null places a new one. */
  targetId: string | null
  /** Changes on every request so a tool that is already open reloads. */
  nonce: number
}
