/**
 * Statistics model (row 18 of the parity matrix, teaching tools).
 *
 * Pure and DOM-free: a small data set (up to 30 values) with mean, median,
 * mode(s), range and a frequency table, plus the bar-chart geometry the
 * widget draws. Parsing accepts the separators and digits a classroom
 * actually types: commas, Arabic commas, spaces, semicolons, Arabic-Indic
 * digits (٠١٢٣…) and the Arabic decimal separator (٫).
 */

export const MAX_VALUES = 30
export const MIN_VALUE = -9999
export const MAX_VALUE = 9999

/** Clamp to the supported range and round to two decimals; NaN becomes 0. */
export function normalizeValue(value: number): number {
  if (!Number.isFinite(value)) return 0
  const clamped = Math.max(MIN_VALUE, Math.min(MAX_VALUE, value))
  // Round half away from zero at 2dp, and avoid "-0".
  const rounded = (Math.sign(clamped) * Math.round(Math.abs(clamped) * 100)) / 100
  return rounded === 0 ? 0 : rounded
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'
const EASTERN_DIGITS = '۰۱۲۳۴۵۶۷۸۹'

function toLatinDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/g, (ch) => {
    const a = ARABIC_DIGITS.indexOf(ch)
    return String(a >= 0 ? a : EASTERN_DIGITS.indexOf(ch))
  })
}

export interface ParsedData {
  values: number[]
  /** Tokens that are not numbers, in the order typed. */
  invalid: string[]
  /** True when more than MAX_VALUES numbers were typed and the rest dropped. */
  truncated: boolean
}

/**
 * Parse a typed data set: numbers separated by commas (Latin or Arabic),
 * semicolons or whitespace. Invalid tokens are reported, never silently
 * dropped, so the widget can warn instead of computing on partial data.
 */
export function parseDataInput(text: string): ParsedData {
  const tokens = toLatinDigits(text)
    .replace(/٫/g, '.')
    .split(/[\s,،;؛]+/)
    .filter((token) => token.length > 0)
  const values: number[] = []
  const invalid: string[] = []
  let truncated = false
  for (const token of tokens) {
    // Strict shape: optional sign, digits, optional fraction. Rejects "1e3",
    // "3.4.5", "--2" and friends that Number() would otherwise accept.
    if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(token)) {
      invalid.push(token)
      continue
    }
    if (values.length >= MAX_VALUES) {
      truncated = true
      continue
    }
    values.push(normalizeValue(Number(token)))
  }
  return { values, invalid, truncated }
}

/** Canonical text form of a data set, as shown in the input field. */
export function formatDataInput(values: readonly number[]): string {
  return values.map(formatNumber).join(', ')
}

/** Trim trailing zeros: 5 -> "5", 5.50 -> "5.5", 5.25 -> "5.25". */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '—'
  const rounded = Math.round(value * 100) / 100
  return String(rounded === 0 ? 0 : rounded)
}

export function addValue(values: readonly number[], value: number): number[] {
  if (values.length >= MAX_VALUES) return [...values]
  return [...values, normalizeValue(value)]
}

export function removeValueAt(values: readonly number[], index: number): number[] {
  return values.filter((_, i) => i !== index)
}

export function sortedValues(values: readonly number[]): number[] {
  return [...values].sort((a, b) => a - b)
}

export interface FrequencyRow {
  value: number
  count: number
}

/** Distinct values ascending with their counts. */
export function frequencyTable(values: readonly number[]): FrequencyRow[] {
  const counts = new Map<number, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => a.value - b.value)
}

export interface Summary {
  count: number
  sum: number
  mean: number
  median: number
  /** Most frequent value(s); empty when every value occurs once (no mode). */
  modes: number[]
  modeCount: number
  min: number
  max: number
  range: number
}

/** Summary statistics, or null for an empty data set. */
export function summarize(values: readonly number[]): Summary | null {
  if (values.length === 0) return null
  const sorted = sortedValues(values)
  const count = sorted.length
  const sum = sorted.reduce((total, v) => total + v, 0)
  const mid = Math.floor(count / 2)
  const median = count % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  const table = frequencyTable(sorted)
  const modeCount = Math.max(...table.map((row) => row.count))
  const modes = modeCount > 1 ? table.filter((row) => row.count === modeCount).map((row) => row.value) : []
  const min = sorted[0]
  const max = sorted[count - 1]
  return { count, sum, mean: sum / count, median, modes, modeCount, min, max, range: max - min }
}

export interface ChartBar {
  value: number
  count: number
  /** Fraction of the tallest bar, 0..1. */
  height: number
  isMode: boolean
}

export interface ChartModel {
  bars: ChartBar[]
  maxCount: number
  /**
   * Position of the mean/median along the value axis as a fraction 0..1 of
   * the bar row (bar centres span the axis), or null with a single distinct
   * value where the markers would sit on that one bar anyway.
   */
  meanX: number | null
  medianX: number | null
}

/**
 * Frequency bar chart geometry. Bars sit on a categorical axis (one slot per
 * distinct value); the mean/median markers are interpolated between bar
 * centres so they land where the value falls among the distinct values.
 */
export function chartModel(values: readonly number[]): ChartModel {
  const summary = summarize(values)
  const table = frequencyTable(values)
  if (!summary || table.length === 0) return { bars: [], maxCount: 0, meanX: null, medianX: null }
  const maxCount = Math.max(...table.map((row) => row.count))
  const bars = table.map((row) => ({
    value: row.value,
    count: row.count,
    height: row.count / maxCount,
    isMode: summary.modes.includes(row.value)
  }))
  const positionOf = (target: number): number | null => {
    if (table.length < 2) return null
    if (target <= table[0].value) return 0.5 / table.length
    if (target >= table[table.length - 1].value) return (table.length - 0.5) / table.length
    for (let i = 0; i < table.length - 1; i++) {
      const a = table[i].value
      const b = table[i + 1].value
      if (target >= a && target <= b) {
        const slot = i + 0.5 + (b === a ? 0 : (target - a) / (b - a))
        return slot / table.length
      }
    }
    return null
  }
  return { bars, maxCount, meanX: positionOf(summary.mean), medianX: positionOf(summary.median) }
}

export interface SummaryLabels {
  mean: string
  median: string
  mode: string
  noMode: string
  range: string
}

/**
 * One-line result for the page, e.g.
 * "3, 5, 5, 8 → mean 5.25 · median 5 · mode 5 · range 5" with the caller's
 * localised labels. Empty string for an empty data set.
 */
export function resultSummary(values: readonly number[], labels: SummaryLabels): string {
  const summary = summarize(values)
  if (!summary) return ''
  const modeText = summary.modes.length > 0 ? summary.modes.map(formatNumber).join(', ') : labels.noMode
  const measures = [
    `${labels.mean} ${formatNumber(summary.mean)}`,
    `${labels.median} ${formatNumber(summary.median)}`,
    `${labels.mode} ${modeText}`,
    `${labels.range} ${formatNumber(summary.range)}`
  ].join(' · ')
  return `${formatDataInput(values)} → ${measures}`
}
