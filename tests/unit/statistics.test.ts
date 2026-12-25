import { describe, expect, it } from 'vitest'
import {
  addValue,
  chartModel,
  formatDataInput,
  formatNumber,
  frequencyTable,
  MAX_VALUES,
  MAX_VALUE,
  normalizeValue,
  parseDataInput,
  removeValueAt,
  resultSummary,
  sortedValues,
  summarize
} from '../../src/renderer/src/core/statistics'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

describe('statistics parsing', () => {
  it('parses commas, spaces and semicolons', () => {
    expect(parseDataInput('3, 5,5 7;8').values).toEqual([3, 5, 5, 7, 8])
    expect(parseDataInput('').values).toEqual([])
    expect(parseDataInput('  , ; ').values).toEqual([])
  })

  it('parses Arabic-Indic digits, Arabic comma and decimal separator', () => {
    expect(parseDataInput('٣، ٥، ٥٫٥').values).toEqual([3, 5, 5.5])
    expect(parseDataInput('۱۲ ۳').values).toEqual([12, 3])
  })

  it('reports invalid tokens instead of dropping them silently', () => {
    const parsed = parseDataInput('3, abc, 1e3, 3.4.5, --2, 4')
    expect(parsed.values).toEqual([3, 4])
    expect(parsed.invalid).toEqual(['abc', '1e3', '3.4.5', '--2'])
  })

  it('accepts signs and bare fractions, caps at MAX_VALUES', () => {
    expect(parseDataInput('-2, +3, .5').values).toEqual([-2, 3, 0.5])
    const many = parseDataInput(Array.from({ length: MAX_VALUES + 5 }, (_, i) => i).join(','))
    expect(many.values).toHaveLength(MAX_VALUES)
    expect(many.truncated).toBe(true)
  })

  it('normalizes values: clamp, two decimals, no negative zero', () => {
    expect(normalizeValue(123456)).toBe(MAX_VALUE)
    expect(normalizeValue(1.0051)).toBe(1.01)
    expect(normalizeValue(-0.001)).toBe(0)
    expect(normalizeValue(Number.NaN)).toBe(0)
  })
})

describe('statistics summary', () => {
  it('computes mean, median, mode and range for the example set', () => {
    const s = summarize([3, 5, 5, 7, 8, 5])!
    expect(s.count).toBe(6)
    expect(s.sum).toBe(33)
    expect(s.mean).toBe(5.5)
    expect(s.median).toBe(5)
    expect(s.modes).toEqual([5])
    expect(s.modeCount).toBe(3)
    expect(s.min).toBe(3)
    expect(s.max).toBe(8)
    expect(s.range).toBe(5)
  })

  it('median averages the middle pair for even counts', () => {
    expect(summarize([1, 2, 3, 10])!.median).toBe(2.5)
    expect(summarize([10, 1, 3])!.median).toBe(3)
  })

  it('reports multiple modes and no mode when all values are unique', () => {
    expect(summarize([1, 1, 2, 2, 3])!.modes).toEqual([1, 2])
    const unique = summarize([1, 2, 3])!
    expect(unique.modes).toEqual([])
    expect(unique.modeCount).toBe(1)
  })

  it('handles a single value and the empty set', () => {
    const s = summarize([7])!
    expect(s).toMatchObject({ count: 1, mean: 7, median: 7, modes: [], range: 0, min: 7, max: 7 })
    expect(summarize([])).toBeNull()
  })

  it('mean is exact for repeating decimals and negatives work', () => {
    expect(summarize([1, 2, 2])!.mean).toBeCloseTo(5 / 3, 12)
    const s = summarize([-4, 0, 4])!
    expect(s.mean).toBe(0)
    expect(s.range).toBe(8)
  })
})

describe('statistics editing and frequency', () => {
  it('adds and removes values immutably, respecting the cap', () => {
    const base = [1, 2]
    expect(addValue(base, 3.456)).toEqual([1, 2, 3.46])
    expect(base).toEqual([1, 2])
    expect(removeValueAt([1, 2, 3], 1)).toEqual([1, 3])
    const full = Array.from({ length: MAX_VALUES }, () => 1)
    expect(addValue(full, 9)).toHaveLength(MAX_VALUES)
  })

  it('frequency table is ascending and counts sum to the data size', () => {
    const table = frequencyTable([5, 3, 5, 8, 5, 3])
    expect(table).toEqual([
      { value: 3, count: 2 },
      { value: 5, count: 3 },
      { value: 8, count: 1 }
    ])
    expect(table.reduce((total, row) => total + row.count, 0)).toBe(6)
    expect(sortedValues([5, 3, 8])).toEqual([3, 5, 8])
  })
})

describe('statistics chart geometry', () => {
  it('bar heights scale to the tallest bar and flag the mode', () => {
    const chart = chartModel([3, 5, 5, 7, 8, 5])
    expect(chart.maxCount).toBe(3)
    expect(chart.bars.map((b) => b.value)).toEqual([3, 5, 7, 8])
    expect(chart.bars[1]).toMatchObject({ count: 3, height: 1, isMode: true })
    expect(chart.bars[0].height).toBeCloseTo(1 / 3, 12)
    expect(chart.bars[0].isMode).toBe(false)
  })

  it('mean and median markers interpolate between bar centres', () => {
    // Distinct values 0, 10: mean 2.5 sits a quarter of the way from the
    // first bar centre (0.25) to the second (0.75) -> 0.375.
    const chart = chartModel([0, 0, 0, 10])
    expect(chart.meanX).toBeCloseTo(0.375, 12)
    expect(chart.medianX).toBeCloseTo(0.25, 12)
  })

  it('markers are null for empty and single-distinct-value data', () => {
    expect(chartModel([])).toEqual({ bars: [], maxCount: 0, meanX: null, medianX: null })
    const single = chartModel([4, 4, 4])
    expect(single.bars).toHaveLength(1)
    expect(single.meanX).toBeNull()
    expect(single.medianX).toBeNull()
  })
})

describe('statistics formatting', () => {
  it('formats numbers without trailing zeros', () => {
    expect(formatNumber(5)).toBe('5')
    expect(formatNumber(5.5)).toBe('5.5')
    expect(formatNumber(5.25)).toBe('5.25')
    expect(formatNumber(5 / 3)).toBe('1.67')
    expect(formatNumber(-0.001)).toBe('0')
    expect(formatDataInput([3, 5.5])).toBe('3, 5.5')
  })

  it('summarises a result for the page with localised labels', () => {
    const labels = { mean: 'mean', median: 'median', mode: 'mode', noMode: 'none', range: 'range' }
    expect(resultSummary([3, 5, 5, 8], labels)).toBe('3, 5, 5, 8 → mean 5.25 · median 5 · mode 5 · range 5')
    expect(resultSummary([1, 2, 3], labels)).toContain('mode none')
    expect(resultSummary([], labels)).toBe('')
  })
})

describe('i18n wiring', () => {
  it('statistics keys exist in both locales with matching placeholders', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('stats.') || k === 'teach.statistics')
    expect(keys.length).toBe(26)
    for (const key of keys) {
      const arValue = (ar as Record<string, string>)[key]
      const enValue = (en as Record<string, string>)[key]
      expect(arValue, key).toBeTruthy()
      expect(arValue.match(/\{(\w+)\}/g) ?? []).toEqual(enValue.match(/\{(\w+)\}/g) ?? [])
    }
    expect((ar as Record<string, string>)['teach.statistics']).toContain('الإحصاء')
    expect((ar as Record<string, string>)['stats.median']).toContain('الوسيط')
  })
})
