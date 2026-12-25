import { describe, expect, it } from 'vitest'
import {
  addWeight,
  clearPan,
  EMPTY_BALANCE,
  MAX_TILT_DEGREES,
  MAX_WEIGHT,
  MAX_WEIGHTS_PER_PAN,
  normalizeWeight,
  panTotal,
  parseWeightInput,
  readBalance,
  removeWeightAt,
  resultSummary,
  scaleGeometry,
  swapPans,
  tiltForDifference,
  type BalanceState
} from '../../src/renderer/src/core/balance'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const labels = { balanced: 'balanced', leftHeavier: 'left heavier', rightHeavier: 'right heavier', by: 'by' }

describe('balance weights', () => {
  it('rejects zero, negative and non-finite weights', () => {
    expect(normalizeWeight(0)).toBeNull()
    expect(normalizeWeight(-5)).toBeNull()
    expect(normalizeWeight(Number.NaN)).toBeNull()
    expect(normalizeWeight(Number.POSITIVE_INFINITY)).toBeNull()
    expect(normalizeWeight(0.001)).toBeNull()
  })

  it('clamps and rounds valid weights to two decimals', () => {
    expect(normalizeWeight(2.5)).toBe(2.5)
    expect(normalizeWeight(1.0051)).toBe(1.01)
    expect(normalizeWeight(123456)).toBe(MAX_WEIGHT)
  })

  it('parses typed weights including Arabic digits and decimal separator', () => {
    expect(parseWeightInput('2.5')).toBe(2.5)
    expect(parseWeightInput(' ٧ ')).toBe(7)
    expect(parseWeightInput('٢٫٥')).toBe(2.5)
    expect(parseWeightInput('۱۲')).toBe(12)
    expect(parseWeightInput('.5')).toBe(0.5)
  })

  it('rejects signed, exponent and malformed typed weights', () => {
    for (const bad of ['', '-3', '+3', '0', '1e3', '3.4.5', 'abc', '2,5']) {
      expect(parseWeightInput(bad), bad).toBeNull()
    }
  })

  it('adds and removes weights without mutating the original state', () => {
    const start: BalanceState = { left: [5], right: [] }
    const added = addWeight(start, 'right', 10)
    expect(added).toEqual({ left: [5], right: [10] })
    expect(start.right).toEqual([])
    expect(removeWeightAt(added, 'left', 0)).toEqual({ left: [], right: [10] })
    expect(addWeight(start, 'left', -1)).toBe(start)
    expect(addWeight(start, 'left', 0)).toBe(start)
  })

  it('caps each pan at MAX_WEIGHTS_PER_PAN weights', () => {
    let state = EMPTY_BALANCE
    for (let i = 0; i < MAX_WEIGHTS_PER_PAN + 3; i++) state = addWeight(state, 'left', 1)
    expect(state.left).toHaveLength(MAX_WEIGHTS_PER_PAN)
  })

  it('clears one pan and swaps both pans', () => {
    const state: BalanceState = { left: [1, 2], right: [5] }
    expect(clearPan(state, 'left')).toEqual({ left: [], right: [5] })
    expect(swapPans(state)).toEqual({ left: [5], right: [1, 2] })
  })
})

describe('balance reading', () => {
  it('totals pans exactly, including decimal weights', () => {
    expect(panTotal([])).toBe(0)
    expect(panTotal([0.1, 0.2])).toBe(0.3)
    expect(readBalance({ left: [0.1, 0.2], right: [0.3] }).heavier).toBe('balanced')
  })

  it('reports balanced, heavier side and amount needed', () => {
    const example = readBalance({ left: [5, 3], right: [10] })
    expect(example.leftTotal).toBe(8)
    expect(example.rightTotal).toBe(10)
    expect(example.difference).toBe(2)
    expect(example.heavier).toBe('right')
    expect(example.neededToBalance).toBe(2)

    const balanced = readBalance({ left: [5, 3], right: [8] })
    expect(balanced.heavier).toBe('balanced')
    expect(balanced.neededToBalance).toBe(0)
    expect(balanced.tiltDegrees).toBe(0)

    expect(readBalance(EMPTY_BALANCE).heavier).toBe('balanced')
    expect(readBalance({ left: [7], right: [] }).heavier).toBe('left')
  })

  it('adding the needed amount to the lighter pan balances it', () => {
    const state: BalanceState = { left: [2, 2], right: [9] }
    const needed = readBalance(state).neededToBalance
    expect(readBalance(addWeight(state, 'left', needed)).heavier).toBe('balanced')
  })
})

describe('balance tilt', () => {
  it('is zero when balanced and signed toward the heavier side', () => {
    expect(tiltForDifference(0)).toBe(0)
    expect(tiltForDifference(2)).toBeGreaterThan(0)
    expect(tiltForDifference(-2)).toBeLessThan(0)
    expect(tiltForDifference(-2)).toBeCloseTo(-tiltForDifference(2))
    expect(tiltForDifference(Number.NaN)).toBe(0)
  })

  it('grows monotonically with the difference', () => {
    const angles = [0.5, 1, 2, 5, 10, 50].map(tiltForDifference)
    for (let i = 1; i < angles.length; i++) expect(angles[i]).toBeGreaterThan(angles[i - 1])
  })

  it('never exceeds the beam stops, however lopsided', () => {
    expect(tiltForDifference(100000)).toBeLessThanOrEqual(MAX_TILT_DEGREES)
    expect(tiltForDifference(100000)).toBeGreaterThan(MAX_TILT_DEGREES - 0.01)
    expect(tiltForDifference(-100000)).toBeGreaterThanOrEqual(-MAX_TILT_DEGREES)
  })
})

describe('balance geometry', () => {
  it('keeps pans level and symmetric at zero tilt', () => {
    const g = scaleGeometry(0, { x: 160, y: 54 }, 118, 46)
    expect(g.leftAttach).toEqual({ x: 42, y: 54 })
    expect(g.rightAttach).toEqual({ x: 278, y: 54 })
    expect(g.leftPan).toEqual({ x: 42, y: 100 })
    expect(g.rightPan).toEqual({ x: 278, y: 100 })
  })

  it('drops the heavier (right) pan and raises the left, pans hanging vertically', () => {
    const g = scaleGeometry(14, { x: 160, y: 54 }, 118, 46)
    expect(g.rightPan.y).toBeGreaterThan(g.leftPan.y)
    expect(g.leftPan.x).toBe(g.leftAttach.x)
    expect(g.rightPan.y - g.rightAttach.y).toBe(46)
    const mirrored = scaleGeometry(-14, { x: 160, y: 54 }, 118, 46)
    expect(mirrored.leftPan.y).toBeCloseTo(g.rightPan.y)
    expect(mirrored.rightPan.y).toBeCloseTo(g.leftPan.y)
  })
})

describe('balance result summary', () => {
  it('writes the equation and verdict for each state', () => {
    expect(resultSummary({ left: [5, 3], right: [10] }, labels)).toBe('5 + 3 = 8 < 10 — right heavier by 2')
    expect(resultSummary({ left: [5, 3], right: [8] }, labels)).toBe('5 + 3 = 8 = 8 — balanced')
    expect(resultSummary({ left: [7], right: [2, 2] }, labels)).toBe('7 > 2 + 2 = 4 — left heavier by 3')
    expect(resultSummary(EMPTY_BALANCE, labels)).toBe('0 = 0 — balanced')
  })
})

describe('i18n wiring', () => {
  it('balance keys exist in both locales with matching placeholders', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('balance.') || k === 'teach.balance')
    expect(keys.length).toBe(26)
    for (const key of keys) {
      const arValue = (ar as Record<string, string>)[key]
      const enValue = (en as Record<string, string>)[key]
      expect(arValue, key).toBeTruthy()
      expect(arValue.match(/\{(\w+)\}/g) ?? []).toEqual(enValue.match(/\{(\w+)\}/g) ?? [])
    }
    expect((ar as Record<string, string>)['teach.balance']).toContain('الميزان')
    expect((ar as Record<string, string>)['balance.balanced']).toContain('متوازن')
  })
})
