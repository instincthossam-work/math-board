import { describe, expect, it } from 'vitest'
import {
  add,
  clampFraction,
  compare,
  equivalents,
  formatDecimal,
  formatFraction,
  formatPercent,
  gcd,
  isEquivalent,
  isSimplified,
  randomFraction,
  sectorPath,
  setDenominator,
  shadeUpTo,
  simplify,
  stepDenominator,
  stepNumerator,
  subtract,
  toMixed
} from '../../src/renderer/src/core/fraction'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

describe('clamp / step / shade', () => {
  it('keeps denominator 2–12 and numerator 0–denominator', () => {
    expect(clampFraction(3, 4)).toEqual({ num: 3, den: 4 })
    expect(clampFraction(9, 4)).toEqual({ num: 4, den: 4 })
    expect(clampFraction(-2, 4)).toEqual({ num: 0, den: 4 })
    expect(clampFraction(1, 1)).toEqual({ num: 1, den: 2 })
    expect(clampFraction(1, 99)).toEqual({ num: 1, den: 12 })
    expect(clampFraction(Number.NaN, Number.NaN)).toEqual({ num: 0, den: 2 })
  })

  it('steps the numerator without leaving the whole', () => {
    expect(stepNumerator({ num: 3, den: 4 }, 1)).toEqual({ num: 4, den: 4 })
    expect(stepNumerator({ num: 4, den: 4 }, 1)).toEqual({ num: 4, den: 4 })
    expect(stepNumerator({ num: 0, den: 4 }, -1)).toEqual({ num: 0, den: 4 })
  })

  it('changing the denominator keeps the shaded proportion', () => {
    expect(setDenominator({ num: 3, den: 4 }, 8)).toEqual({ num: 6, den: 8 })
    expect(setDenominator({ num: 1, den: 2 }, 6)).toEqual({ num: 3, den: 6 })
    expect(setDenominator({ num: 1, den: 3 }, 8)).toEqual({ num: 3, den: 8 }) // rounded
    expect(setDenominator({ num: 4, den: 4 }, 7)).toEqual({ num: 7, den: 7 })
    expect(stepDenominator({ num: 1, den: 12 }, 1)).toEqual({ num: 1, den: 12 })
    expect(stepDenominator({ num: 1, den: 2 }, -1)).toEqual({ num: 1, den: 2 })
  })

  it('tapping a part shades up to it; tapping the last shaded part unshades it', () => {
    expect(shadeUpTo({ num: 0, den: 4 }, 2)).toEqual({ num: 3, den: 4 })
    expect(shadeUpTo({ num: 3, den: 4 }, 2)).toEqual({ num: 2, den: 4 })
    expect(shadeUpTo({ num: 3, den: 4 }, 0)).toEqual({ num: 1, den: 4 })
    expect(shadeUpTo({ num: 1, den: 4 }, 0)).toEqual({ num: 0, den: 4 })
    expect(shadeUpTo({ num: 2, den: 4 }, 3)).toEqual({ num: 4, den: 4 })
  })
})

describe('simplify / equivalents', () => {
  it('reduces to lowest terms, including empty and whole', () => {
    expect(gcd(12, 18)).toBe(6)
    expect(simplify({ num: 6, den: 8 })).toEqual({ num: 3, den: 4 })
    expect(simplify({ num: 0, den: 5 })).toEqual({ num: 0, den: 1 })
    expect(simplify({ num: 4, den: 4 })).toEqual({ num: 1, den: 1 })
    expect(isSimplified({ num: 3, den: 4 })).toBe(true)
    expect(isSimplified({ num: 6, den: 8 })).toBe(false)
  })

  it('lists equivalents by scaling, excluding itself, up to denominator 24', () => {
    expect(equivalents({ num: 1, den: 2 })).toEqual([
      { num: 2, den: 4 },
      { num: 3, den: 6 },
      { num: 4, den: 8 },
      { num: 5, den: 10 },
      { num: 6, den: 12 },
      { num: 7, den: 14 },
      { num: 8, den: 16 },
      { num: 9, den: 18 },
      { num: 10, den: 20 },
      { num: 11, den: 22 },
      { num: 12, den: 24 }
    ])
    // From a non-simplified start the simplest form is listed too.
    expect(equivalents({ num: 2, den: 4 })[0]).toEqual({ num: 1, den: 2 })
    expect(equivalents({ num: 0, den: 4 })).toEqual([])
    expect(equivalents({ num: 4, den: 4 })).toEqual([])
    for (const eq of equivalents({ num: 2, den: 3 })) expect(isEquivalent(eq, { num: 2, den: 3 })).toBe(true)
  })
})

describe('compare / add / subtract', () => {
  it('compares by cross-multiplication', () => {
    expect(compare({ num: 1, den: 2 }, { num: 2, den: 4 })).toBe(0)
    expect(compare({ num: 3, den: 4 }, { num: 2, den: 3 })).toBe(1)
    expect(compare({ num: 1, den: 3 }, { num: 1, den: 2 })).toBe(-1)
  })

  it('adds and subtracts in lowest terms, improper and negative included', () => {
    expect(add({ num: 1, den: 4 }, { num: 2, den: 4 })).toEqual({ num: 3, den: 4 })
    expect(add({ num: 3, den: 4 }, { num: 1, den: 2 })).toEqual({ num: 5, den: 4 })
    expect(add({ num: 1, den: 2 }, { num: 1, den: 2 })).toEqual({ num: 1, den: 1 })
    expect(subtract({ num: 3, den: 4 }, { num: 1, den: 4 })).toEqual({ num: 1, den: 2 })
    expect(subtract({ num: 1, den: 2 }, { num: 1, den: 2 })).toEqual({ num: 0, den: 1 })
    expect(subtract({ num: 1, den: 4 }, { num: 3, den: 4 })).toEqual({ num: -1, den: 2 })
  })

  it('splits improper fractions into mixed numbers', () => {
    expect(toMixed({ num: 7, den: 4 })).toEqual({ whole: 1, num: 3, den: 4 })
    expect(toMixed({ num: 3, den: 4 })).toEqual({ whole: 0, num: 3, den: 4 })
    expect(toMixed({ num: -5, den: 4 })).toEqual({ whole: -1, num: 1, den: 4 })
  })
})

describe('readings', () => {
  it('formats fraction, percent and decimal', () => {
    expect(formatFraction({ num: 3, den: 4 })).toBe('3/4')
    expect(formatFraction({ num: 0, den: 4 })).toBe('0')
    expect(formatFraction({ num: 4, den: 4 })).toBe('1')
    expect(formatFraction({ num: 7, den: 4 })).toBe('1 3/4')
    expect(formatFraction({ num: -1, den: 2 })).toBe('-1/2')
    expect(formatPercent({ num: 3, den: 4 })).toBe('75%')
    expect(formatPercent({ num: 1, den: 3 })).toBe('33.3%')
    expect(formatDecimal({ num: 3, den: 4 })).toBe('0.75')
    expect(formatDecimal({ num: 1, den: 3 })).toBe('0.333')
    expect(formatDecimal({ num: 1, den: 2 })).toBe('0.5')
  })

  it('random practice fractions are proper and non-empty', () => {
    expect(randomFraction(() => 0)).toEqual({ num: 1, den: 2 })
    for (let i = 0; i < 300; i++) {
      const f = randomFraction(Math.random)
      expect(f.den).toBeGreaterThanOrEqual(2)
      expect(f.den).toBeLessThanOrEqual(12)
      expect(f.num).toBeGreaterThanOrEqual(1)
      expect(f.num).toBeLessThan(f.den)
    }
  })
})

describe('sector geometry', () => {
  it('part 0 starts at 12 o’clock and goes clockwise', () => {
    // Quarter of a circle radius 100 centred at origin: top → right.
    expect(sectorPath(0, 0, 100, 0, 4)).toBe('M 0 0 L 0.00 -100.00 A 100 100 0 0 1 100.00 0.00 Z')
    // Second quarter: right → bottom.
    expect(sectorPath(0, 0, 100, 1, 4)).toBe('M 0 0 L 100.00 0.00 A 100 100 0 0 1 0.00 100.00 Z')
  })

  it('a half is not a large arc; more than a half is', () => {
    expect(sectorPath(0, 0, 50, 0, 2)).toContain('A 50 50 0 0 1')
    // den is clamped to ≥2 in the widget, but geometry stays correct beyond.
    expect(sectorPath(0, 0, 50, 0, 1)).toContain('A 50 50 0 1 1')
  })
})

describe('fraction translations', () => {
  it('every fraction/teach key exists in both locales with real Arabic', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('fraction.') || k === 'teach.fraction')
    expect(keys.length).toBe(26)
    for (const key of keys) {
      const arValue = (ar as Record<string, string>)[key]
      expect(arValue, key).toBeTruthy()
      expect(arValue, key).not.toBe((en as Record<string, string>)[key])
      expect(arValue, key).toMatch(/[\u0600-\u06FF]/)
      // Placeholder parity between locales.
      const placeholders = (s: string) => (s.match(/\{(\w+)\}/g) ?? []).sort()
      expect(placeholders(arValue), key).toEqual(placeholders((en as Record<string, string>)[key]))
    }
  })
})
