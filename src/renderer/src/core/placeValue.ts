/**
 * Place-value blocks model (row 18 of the parity matrix).
 *
 * Base-ten blocks for thousands / hundreds / tens / ones. A column may hold
 * more than nine blocks (up to MAX_COUNT) so regrouping can be taught
 * explicitly: ten of one place trade for one of the next, and one block can
 * be broken apart into ten of the place below — the total value never
 * changes in a trade. The total is capped at MAX_VALUE (9,999) so the
 * standard-form reading always stays four digits. Everything here is pure:
 * the widget owns rendering and pointer events, this module owns the maths.
 */

export type PlaceKey = 'thousands' | 'hundreds' | 'tens' | 'ones'

export interface Place {
  key: PlaceKey
  value: number
}

/** Highest place first, matching how the number is read and written. */
export const PLACES: Place[] = [
  { key: 'thousands', value: 1000 },
  { key: 'hundreds', value: 100 },
  { key: 'tens', value: 10 },
  { key: 'ones', value: 1 }
]

export const MAX_VALUE = 9999
/** A column can overflow past nine so there is something to regroup. */
export const MAX_COUNT = 19

export type Counts = Record<PlaceKey, number>

export const EMPTY_COUNTS: Counts = { thousands: 0, hundreds: 0, tens: 0, ones: 0 }

function clampInt(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return lo
  return Math.min(hi, Math.max(lo, Math.round(value)))
}

export function placeValue(key: PlaceKey): number {
  return PLACES.find((p) => p.key === key)!.value
}

/** The place one step higher, or null for thousands. */
export function higherPlace(key: PlaceKey): PlaceKey | null {
  const i = PLACES.findIndex((p) => p.key === key)
  return i > 0 ? PLACES[i - 1].key : null
}

/** The place one step lower, or null for ones. */
export function lowerPlace(key: PlaceKey): PlaceKey | null {
  const i = PLACES.findIndex((p) => p.key === key)
  return i >= 0 && i < PLACES.length - 1 ? PLACES[i + 1].key : null
}

export function valueOf(counts: Counts): number {
  return PLACES.reduce((sum, p) => sum + counts[p.key] * p.value, 0)
}

/** Canonical blocks for a number: every column 0–9. Input clamps to 0–9,999. */
export function countsFromValue(value: number): Counts {
  let rest = clampInt(value, 0, MAX_VALUE)
  const counts = { ...EMPTY_COUNTS }
  for (const place of PLACES) {
    counts[place.key] = Math.floor(rest / place.value)
    rest -= counts[place.key] * place.value
  }
  return counts
}

/**
 * Bring arbitrary counts into range: each column 0–MAX_COUNT, and if the
 * total still exceeds MAX_VALUE the excess is trimmed from the lowest
 * places upward so the highest blocks the teacher placed survive.
 */
export function clampCounts(counts: Counts): Counts {
  const out = { ...EMPTY_COUNTS }
  for (const place of PLACES) out[place.key] = clampInt(counts[place.key], 0, MAX_COUNT)
  let excess = valueOf(out) - MAX_VALUE
  for (const place of [...PLACES].reverse()) {
    if (excess <= 0) break
    const cut = Math.min(out[place.key], Math.ceil(excess / place.value))
    out[place.key] -= cut
    excess -= cut * place.value
  }
  return out
}

/** True when every column holds 0–9, i.e. the blocks already read as digits. */
export function isCanonical(counts: Counts): boolean {
  return PLACES.every((p) => counts[p.key] <= 9)
}

export function canAddBlock(counts: Counts, key: PlaceKey): boolean {
  return counts[key] < MAX_COUNT && valueOf(counts) + placeValue(key) <= MAX_VALUE
}

export function canRemoveBlock(counts: Counts, key: PlaceKey): boolean {
  return counts[key] > 0
}

/** Add one block of a place; a no-op (same counts) when the cap forbids it. */
export function addBlock(counts: Counts, key: PlaceKey): Counts {
  if (!canAddBlock(counts, key)) return counts
  return { ...counts, [key]: counts[key] + 1 }
}

export function removeBlock(counts: Counts, key: PlaceKey): Counts {
  if (!canRemoveBlock(counts, key)) return counts
  return { ...counts, [key]: counts[key] - 1 }
}

/** Ten of `key` can trade up when there are ten and a higher place exists. */
export function canRegroup(counts: Counts, key: PlaceKey): boolean {
  const higher = higherPlace(key)
  return higher !== null && counts[key] >= 10 && counts[higher] < MAX_COUNT
}

/** Trade ten blocks of `key` for one of the next higher place. Value kept. */
export function regroup(counts: Counts, key: PlaceKey): Counts {
  if (!canRegroup(counts, key)) return counts
  const higher = higherPlace(key)!
  return { ...counts, [key]: counts[key] - 10, [higher]: counts[higher] + 1 }
}

/** One block of `key` can break apart when the lower column has room. */
export function canBreakApart(counts: Counts, key: PlaceKey): boolean {
  const lower = lowerPlace(key)
  return lower !== null && counts[key] > 0 && counts[lower] + 10 <= MAX_COUNT
}

/** Break one block of `key` into ten of the next lower place. Value kept. */
export function breakApart(counts: Counts, key: PlaceKey): Counts {
  if (!canBreakApart(counts, key)) return counts
  const lower = lowerPlace(key)!
  return { ...counts, [key]: counts[key] - 1, [lower]: counts[lower] + 10 }
}

/** Regroup every column bottom-up until canonical (value unchanged). */
export function regroupAll(counts: Counts): Counts {
  let out = clampCounts(counts)
  for (const place of [...PLACES].reverse()) {
    while (canRegroup(out, place.key)) out = regroup(out, place.key)
  }
  return out
}

/** Step the total by `delta` (±1, ±10, ±100…), re-dealt as canonical blocks. */
export function stepValue(counts: Counts, delta: number): Counts {
  return countsFromValue(valueOf(counts) + delta)
}

/** The four standard-form digits, thousands first: 3456 → [3, 4, 5, 6]. */
export function digitsOf(value: number): number[] {
  const counts = countsFromValue(value)
  return PLACES.map((p) => counts[p.key])
}

export interface ExpandedTerm {
  key: PlaceKey
  digit: number
  value: number
}

/** Non-zero expanded-form terms: 3406 → 3000, 400, 6 (the empty tens drop). */
export function expandedTerms(value: number): ExpandedTerm[] {
  const counts = countsFromValue(value)
  return PLACES.filter((p) => counts[p.key] > 0).map((p) => ({
    key: p.key,
    digit: counts[p.key],
    value: counts[p.key] * p.value
  }))
}

/** "3000 + 400 + 50 + 6"; zero expands to "0". */
export function formatExpanded(value: number): string {
  const terms = expandedTerms(value)
  return terms.length === 0 ? '0' : terms.map((t) => t.value).join(' + ')
}

/** Grouped standard form: 3456 → "3,456", 42 → "42". */
export function formatValue(value: number): string {
  const n = clampInt(value, 0, MAX_VALUE)
  return n >= 1000 ? `${Math.floor(n / 1000)},${String(n % 1000).padStart(3, '0')}` : String(n)
}

/** A practice number with at least two non-zero places, so it reads well. */
export function randomValue(random: () => number): number {
  for (let attempt = 0; attempt < 20; attempt++) {
    const value = 11 + Math.floor(random() * (MAX_VALUE - 10))
    if (expandedTerms(value).length >= 2) return value
  }
  return 3456
}
