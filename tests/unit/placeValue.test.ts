import { describe, expect, it } from 'vitest'
import {
  addBlock,
  breakApart,
  canAddBlock,
  canBreakApart,
  canRegroup,
  clampCounts,
  countsFromValue,
  digitsOf,
  EMPTY_COUNTS,
  expandedTerms,
  formatExpanded,
  formatValue,
  higherPlace,
  isCanonical,
  lowerPlace,
  MAX_VALUE,
  randomValue,
  regroup,
  regroupAll,
  removeBlock,
  stepValue,
  valueOf,
  type Counts
} from '../../src/renderer/src/core/placeValue'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

describe('decompose / value', () => {
  it('splits a number into canonical blocks and back', () => {
    expect(countsFromValue(3456)).toEqual({ thousands: 3, hundreds: 4, tens: 5, ones: 6 })
    expect(valueOf(countsFromValue(3456))).toBe(3456)
    expect(countsFromValue(0)).toEqual(EMPTY_COUNTS)
    expect(digitsOf(3406)).toEqual([3, 4, 0, 6])
  })

  it('clamps values to 0–9,999', () => {
    expect(valueOf(countsFromValue(123456))).toBe(MAX_VALUE)
    expect(valueOf(countsFromValue(-5))).toBe(0)
    expect(countsFromValue(Number.NaN)).toEqual(EMPTY_COUNTS)
  })

  it('knows neighbours of each place', () => {
    expect(higherPlace('ones')).toBe('tens')
    expect(higherPlace('thousands')).toBeNull()
    expect(lowerPlace('thousands')).toBe('hundreds')
    expect(lowerPlace('ones')).toBeNull()
  })
})

describe('add / remove blocks', () => {
  it('adds and removes one block at a time', () => {
    const c = addBlock(countsFromValue(3406), 'tens')
    expect(c).toEqual({ thousands: 3, hundreds: 4, tens: 1, ones: 6 })
    expect(removeBlock(c, 'tens')).toEqual(countsFromValue(3406))
  })

  it('refuses to pass 9,999 or go below zero in a column', () => {
    const full = countsFromValue(MAX_VALUE)
    expect(canAddBlock(full, 'ones')).toBe(false)
    expect(addBlock(full, 'ones')).toBe(full)
    expect(removeBlock(EMPTY_COUNTS, 'ones')).toEqual(EMPTY_COUNTS)
  })

  it('allows a column to overflow past nine for regrouping', () => {
    let c: Counts = { ...EMPTY_COUNTS }
    for (let i = 0; i < 12; i++) c = addBlock(c, 'ones')
    expect(c.ones).toBe(12)
    expect(valueOf(c)).toBe(12)
    expect(isCanonical(c)).toBe(false)
  })
})

describe('regroup / break apart', () => {
  it('trades ten ones for one ten, keeping the value', () => {
    const before: Counts = { thousands: 0, hundreds: 0, tens: 1, ones: 13 }
    expect(canRegroup(before, 'ones')).toBe(true)
    const after = regroup(before, 'ones')
    expect(after).toEqual({ thousands: 0, hundreds: 0, tens: 2, ones: 3 })
    expect(valueOf(after)).toBe(valueOf(before))
  })

  it('breaks one hundred into ten tens, keeping the value', () => {
    const before = countsFromValue(3456)
    expect(canBreakApart(before, 'hundreds')).toBe(true)
    const after = breakApart(before, 'hundreds')
    expect(after).toEqual({ thousands: 3, hundreds: 3, tens: 15, ones: 6 })
    expect(valueOf(after)).toBe(3456)
    expect(regroup(after, 'tens')).toEqual(before)
  })

  it('refuses impossible trades', () => {
    expect(canRegroup(countsFromValue(3456), 'ones')).toBe(false)
    expect(canRegroup({ thousands: 10, hundreds: 0, tens: 0, ones: 0 }, 'thousands')).toBe(false)
    expect(canBreakApart(EMPTY_COUNTS, 'tens')).toBe(false)
    expect(canBreakApart(countsFromValue(3456), 'ones')).toBe(false)
    // Lower column full: 1 ten cannot break into 10 ones on top of 15.
    expect(canBreakApart({ thousands: 0, hundreds: 0, tens: 1, ones: 15 }, 'tens')).toBe(false)
  })

  it('regroupAll canonicalises every column bottom-up', () => {
    const messy: Counts = { thousands: 1, hundreds: 12, tens: 15, ones: 19 }
    const tidy = regroupAll(messy)
    expect(isCanonical(tidy)).toBe(true)
    expect(valueOf(tidy)).toBe(valueOf(messy))
    expect(tidy).toEqual(countsFromValue(valueOf(messy)))
  })
})

describe('clampCounts', () => {
  it('clamps columns and trims excess from the lowest places', () => {
    expect(clampCounts({ thousands: 3, hundreds: -1, tens: 99, ones: 6 }).tens).toBeLessThanOrEqual(19)
    const trimmed = clampCounts({ thousands: 9, hundreds: 19, tens: 19, ones: 19 })
    expect(valueOf(trimmed)).toBeLessThanOrEqual(MAX_VALUE)
    expect(trimmed.thousands).toBe(9)
  })
})

describe('step / expanded / format', () => {
  it('steps the total by 1, 10 and 100 with clamping', () => {
    const c = countsFromValue(3456)
    expect(valueOf(stepValue(c, 1))).toBe(3457)
    expect(valueOf(stepValue(c, 10))).toBe(3466)
    expect(valueOf(stepValue(c, -100))).toBe(3356)
    expect(valueOf(stepValue(countsFromValue(9999), 100))).toBe(9999)
    expect(valueOf(stepValue(EMPTY_COUNTS, -1))).toBe(0)
  })

  it('expands, dropping empty places', () => {
    expect(expandedTerms(3406)).toEqual([
      { key: 'thousands', digit: 3, value: 3000 },
      { key: 'hundreds', digit: 4, value: 400 },
      { key: 'ones', digit: 6, value: 6 }
    ])
    expect(formatExpanded(3456)).toBe('3000 + 400 + 50 + 6')
    expect(formatExpanded(0)).toBe('0')
  })

  it('groups thousands in standard form', () => {
    expect(formatValue(3456)).toBe('3,456')
    expect(formatValue(1000)).toBe('1,000')
    expect(formatValue(42)).toBe('42')
    expect(formatValue(0)).toBe('0')
  })

  it('random practice numbers have at least two non-zero places', () => {
    let seed = 42
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed / 2147483648
    }
    for (let i = 0; i < 200; i++) {
      const value = randomValue(random)
      expect(value).toBeGreaterThan(0)
      expect(value).toBeLessThanOrEqual(MAX_VALUE)
      expect(expandedTerms(value).length).toBeGreaterThanOrEqual(2)
    }
  })
})

describe('i18n wiring', () => {
  it('place-value keys exist in both locales with matching placeholders', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('placeValue.') || k === 'teach.placeValue')
    expect(keys.length).toBe(21)
    for (const key of keys) {
      const arValue = (ar as Record<string, string>)[key]
      const enValue = (en as Record<string, string>)[key]
      expect(arValue, key).toBeTruthy()
      expect(arValue.match(/\{(\w+)\}/g) ?? []).toEqual(enValue.match(/\{(\w+)\}/g) ?? [])
    }
    expect((ar as Record<string, string>)['teach.placeValue']).toContain('القيمة المكانية')
  })
})
