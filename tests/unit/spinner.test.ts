import { describe, expect, it } from 'vitest'
import {
  addSegment,
  clampWeight,
  comparisonRows,
  cycleSegmentColor,
  easeOutQuint,
  makeSegment,
  MAX_SEGMENTS,
  normalizeCounts,
  normalizeLabel,
  planSpin,
  recordResult,
  removeSegment,
  renameSegment,
  resultSummary,
  rotationAt,
  sectorAngles,
  SEGMENT_COLORS,
  setSegmentWeight,
  spinBatch,
  spinnerSectorPath,
  theoreticalFraction,
  totalTrials,
  totalWeight,
  winnerAt,
  type Segment
} from '../../src/renderer/src/core/spinner'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const wheel = (weights: number[]): Segment[] => weights.map((w, i) => makeSegment(`S${i}`, i, w))

/** Deterministic LCG, same style as the place-value tests. */
function seeded(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
}

describe('segments', () => {
  it('clamps weights to 1–20 and labels to a trimmed fallback', () => {
    expect(clampWeight(0)).toBe(1)
    expect(clampWeight(99)).toBe(20)
    expect(clampWeight(2.6)).toBe(3)
    expect(clampWeight(Number.NaN)).toBe(1)
    expect(normalizeLabel('  Red  ', 'Segment 1')).toBe('Red')
    expect(normalizeLabel('   ', 'Segment 1')).toBe('Segment 1')
    expect(normalizeLabel('x'.repeat(40), 'Segment 1')).toHaveLength(24)
  })

  it('adds up to 12 segments and refuses to drop below two', () => {
    let segments = wheel([1, 1])
    for (let i = 0; i < 20; i++) segments = addSegment(segments, `S${i + 2}`)
    expect(segments).toHaveLength(MAX_SEGMENTS)
    expect(addSegment(segments, 'extra')).toBe(segments)
    expect(removeSegment(wheel([1, 1]), 0)).toHaveLength(2)
    expect(removeSegment(wheel([1, 1, 1]), 1).map((s) => s.label)).toEqual(['S0', 'S2'])
    expect(removeSegment(wheel([1, 1, 1]), 9)).toHaveLength(3)
  })

  it('edits weight, label and colour without touching neighbours', () => {
    const segments = wheel([1, 2, 3])
    expect(setSegmentWeight(segments, 1, 50)[1].weight).toBe(20)
    expect(setSegmentWeight(segments, 1, 5)[0]).toBe(segments[0])
    expect(renameSegment(segments, 0, '  Gold ', 'Segment 1')[0].label).toBe('Gold')
    expect(renameSegment(segments, 0, '', 'Segment 1')[0].label).toBe('Segment 1')
    const recoloured = cycleSegmentColor(segments, 0)
    expect(recoloured[0].color).toBe(SEGMENT_COLORS[1])
    expect(recoloured[1]).toBe(segments[1])
  })
})

describe('theoretical probability', () => {
  it('is weight over total weight, simplified', () => {
    const segments = wheel([2, 1, 1])
    expect(totalWeight(segments)).toBe(4)
    expect(theoreticalFraction(segments, 0)).toEqual({ num: 1, den: 2 })
    expect(theoreticalFraction(segments, 1)).toEqual({ num: 1, den: 4 })
    expect(theoreticalFraction(wheel([3, 3]), 0)).toEqual({ num: 1, den: 2 })
    expect(theoreticalFraction(segments, 9)).toEqual({ num: 0, den: 1 })
  })

  it('sectors tile the circle in proportion to weight', () => {
    const sectors = sectorAngles(wheel([1, 3]))
    expect(sectors[0].start).toBe(0)
    expect(sectors[0].end).toBeCloseTo(Math.PI / 2)
    expect(sectors[1].start).toBeCloseTo(Math.PI / 2)
    expect(sectors[1].end).toBeCloseTo(Math.PI * 2)
    expect(sectors[1].mid).toBeCloseTo((Math.PI / 2 + Math.PI * 2) / 2)
    expect(spinnerSectorPath(100, 100, 90, sectors[1])).toContain('A 90 90 0 1 1')
    expect(spinnerSectorPath(100, 100, 90, sectors[0])).toContain('A 90 90 0 0 1')
  })
})

describe('winner under the pointer', () => {
  it('reads the sector at the top for a given rotation', () => {
    const segments = wheel([1, 1, 1, 1])
    expect(winnerAt(segments, 0)).toBe(0)
    // Rotating clockwise by a quarter turn brings the last sector to the top.
    expect(winnerAt(segments, Math.PI / 2)).toBe(3)
    expect(winnerAt(segments, Math.PI)).toBe(2)
    expect(winnerAt(segments, -Math.PI / 2)).toBe(1)
    expect(winnerAt(segments, Math.PI * 2 * 7)).toBe(0)
  })

  it('a boundary belongs to the sector that starts there', () => {
    const segments = wheel([1, 3])
    // Pointer exactly on the 90° boundary (wheel rotated −90°).
    expect(winnerAt(segments, -Math.PI / 2)).toBe(1)
    expect(winnerAt(segments, -Math.PI / 2 + 0.001)).toBe(0)
  })

  it('respects unequal weights', () => {
    const segments = wheel([3, 1])
    expect(winnerAt(segments, -Math.PI)).toBe(0) // 180° is inside the 270° sector
    expect(winnerAt(segments, Math.PI / 4)).toBe(1) // pointer reads 315°
  })
})

describe('spin physics', () => {
  it('plans 5–8 turns plus an offset, deterministically for a seed', () => {
    const a = planSpin(seeded(42), 0)
    const b = planSpin(seeded(42), 0)
    expect(a).toEqual(b)
    expect(a.to).toBeGreaterThanOrEqual(5 * Math.PI * 2)
    expect(a.to).toBeLessThan(9 * Math.PI * 2)
    expect(a.durationMs).toBeGreaterThanOrEqual(3600)
    expect(a.durationMs).toBeLessThanOrEqual(4800)
    expect(planSpin(seeded(7), 10).from).toBe(10)
  })

  it('eases out monotonically and stops exactly on the plan', () => {
    expect(easeOutQuint(0)).toBe(0)
    expect(easeOutQuint(1)).toBe(1)
    expect(easeOutQuint(-1)).toBe(0)
    expect(easeOutQuint(2)).toBe(1)
    const plan = planSpin(seeded(123), 1.5)
    let previous = rotationAt(plan, 0)
    expect(previous).toBe(plan.from)
    for (let i = 1; i <= 20; i++) {
      const current = rotationAt(plan, i / 20)
      expect(current).toBeGreaterThan(previous)
      previous = current
    }
    expect(rotationAt(plan, 1)).toBe(plan.to)
    // Deceleration: the first tenth covers far more angle than the last.
    expect(rotationAt(plan, 0.1) - plan.from).toBeGreaterThan(plan.to - rotationAt(plan, 0.9))
  })

  it('seeded spins land in proportion to weight over many trials', () => {
    const segments = wheel([3, 1])
    const counts = spinBatch(segments, [0, 0], seeded(2026), 400)
    expect(totalTrials(counts)).toBe(400)
    expect(counts[0] / 400).toBeGreaterThan(0.65)
    expect(counts[0] / 400).toBeLessThan(0.85)
    expect(spinBatch(segments, [0, 0], seeded(2026), 400)).toEqual(counts)
  })
})

describe('tally and comparison', () => {
  it('records results and aligns counts with the segment list', () => {
    expect(recordResult([1, 2], 1)).toEqual([1, 3])
    expect(recordResult([1, 2], 5)).toEqual([1, 2])
    expect(normalizeCounts(wheel([1, 1, 1]), [4, -2])).toEqual([4, 0, 0])
    expect(normalizeCounts(wheel([1, 1]), [4, 2, 9])).toEqual([4, 2])
    expect(totalTrials([4, 2, 0])).toBe(6)
  })

  it('compares theory with experiment and expected counts', () => {
    const rows = comparisonRows(wheel([1, 1, 1, 1]), [3, 1, 0, 6])
    expect(rows[0].theoretical).toEqual({ num: 1, den: 4 })
    expect(rows[0].experimental).toEqual({ num: 3, den: 10 })
    expect(rows[0].expected).toBe(2.5)
    expect(rows[2].experimental).toEqual({ num: 0, den: 1 })
    const fresh = comparisonRows(wheel([1, 1]), [0, 0])
    expect(fresh[0].experimental).toEqual({ num: 0, den: 1 })
    expect(fresh[0].expected).toBe(0)
  })

  it('summarises a result for the page', () => {
    const segments = [makeSegment('Red', 0), makeSegment('Blue', 1), makeSegment('Green', 2), makeSegment('Yellow', 3)]
    expect(resultSummary(segments, [3, 1, 0, 6], 0)).toBe('Red: P = 1/4 = 25% · 3/10 = 30%')
    expect(resultSummary(segments, [0, 0, 0, 0], 1)).toBe('Blue: P = 1/4 = 25%')
    expect(resultSummary(segments, [0, 0, 0, 0], 9)).toBe('')
  })
})

describe('i18n wiring', () => {
  it('spinner keys exist in both locales with matching placeholders', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('spinner.') || k === 'teach.spinner')
    expect(keys.length).toBe(27)
    for (const key of keys) {
      const arValue = (ar as Record<string, string>)[key]
      const enValue = (en as Record<string, string>)[key]
      expect(arValue, key).toBeTruthy()
      expect(arValue.match(/\{(\w+)\}/g) ?? []).toEqual(enValue.match(/\{(\w+)\}/g) ?? [])
    }
    expect((ar as Record<string, string>)['teach.spinner']).toContain('عجلة الاحتمال')
  })
})
