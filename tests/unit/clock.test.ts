import { describe, expect, it } from 'vitest'
import {
  addMinutes,
  angleToMinuteOfHour,
  clockParts,
  dragHourHand,
  dragMinuteHand,
  elapsedMinutes,
  formatDigital,
  handAngles,
  handForGrab,
  normalizeMinutes,
  randomTime,
  snapMinutes,
  timePhrase
} from '../../src/renderer/src/core/clock'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

const TAU = Math.PI * 2
/** Pointer angle for a minute-of-hour value. */
const atMinute = (m: number) => (m / 60) * TAU
/** Pointer angle for a whole face time. */
const atTime = (minutes: number) => (minutes / 720) * TAU

describe('normalize / snap / add', () => {
  it('wraps onto the 12-hour face', () => {
    expect(normalizeMinutes(0)).toBe(0)
    expect(normalizeMinutes(720)).toBe(0)
    expect(normalizeMinutes(-5)).toBe(715)
    expect(normalizeMinutes(11 * 60 + 65)).toBe(5)
    expect(normalizeMinutes(Number.NaN)).toBe(0)
  })

  it('snaps to 1/5/15 grids, wrapping at 12', () => {
    expect(snapMinutes(187, 1)).toBe(187)
    expect(snapMinutes(187, 5)).toBe(185)
    expect(snapMinutes(188, 5)).toBe(190)
    expect(snapMinutes(187, 15)).toBe(180)
    expect(snapMinutes(718, 5)).toBe(0)
  })

  it('adds and subtracts across 12', () => {
    expect(addMinutes(715, 5)).toBe(0)
    expect(addMinutes(0, -60)).toBe(660)
    expect(addMinutes(610, 60)).toBe(670)
  })
})

describe('parts and digital format', () => {
  it('prints 12 at the top of the face', () => {
    expect(clockParts(0)).toEqual({ hour: 12, minute: 0 })
    expect(clockParts(65)).toEqual({ hour: 1, minute: 5 })
    expect(formatDigital(0)).toBe('12:00')
    expect(formatDigital(185)).toBe('3:05')
    expect(formatDigital(719)).toBe('11:59')
  })
})

describe('hand angles', () => {
  it('minute hand makes a full turn per hour, hour hand creeps', () => {
    expect(handAngles(0)).toEqual({ hour: 0, minute: 0 })
    const half = handAngles(30)
    expect(half.minute).toBeCloseTo(Math.PI)
    expect(half.hour).toBeCloseTo(TAU / 24)
    const six = handAngles(360)
    expect(six.hour).toBeCloseTo(Math.PI)
    expect(six.minute).toBe(0)
    // 10:10, the classic display time: hands either side of 12.
    const tenTen = handAngles(610)
    expect(tenTen.minute).toBeCloseTo(TAU / 6)
    expect(tenTen.hour).toBeCloseTo((610 / 720) * TAU)
  })

  it('angleToMinuteOfHour inverts the minute hand and tolerates any range', () => {
    for (const m of [0, 5, 15, 30, 45, 59]) expect(angleToMinuteOfHour(atMinute(m))).toBe(m)
    expect(angleToMinuteOfHour(atMinute(15) + TAU * 3)).toBe(15)
    expect(angleToMinuteOfHour(-Math.PI / 2)).toBe(45)
  })
})

describe('dragging the minute hand', () => {
  it('sets the minute within the current hour', () => {
    expect(dragMinuteHand(185, atMinute(25), 1)).toBe(205) // 3:05 → 3:25
    expect(dragMinuteHand(185, atMinute(25), 5)).toBe(205)
    expect(dragMinuteHand(185, atMinute(27), 5)).toBe(205)
    expect(dragMinuteHand(185, atMinute(28), 5)).toBe(210)
  })

  it('carries the hour when dragged across 12, both ways', () => {
    expect(dragMinuteHand(715, atMinute(5), 5)).toBe(5) // 11:55 → 12:05
    expect(dragMinuteHand(5, atMinute(55), 5)).toBe(715) // 12:05 → 11:55
    expect(dragMinuteHand(355, atMinute(2), 1)).toBe(362) // 5:55 → 6:02
  })

  it('a small drag never jumps an hour', () => {
    // From 3:00, pointing at 55 is 3:55's neighbour the short way is still
    // within reach of 2:55 — nearest candidate wins, which is 2:55.
    expect(dragMinuteHand(180, atMinute(55), 1)).toBe(175)
    // From 3:30, pointing at 0 stays 3:00/4:00 equidistant → keeps 3:00 side
    // only if strictly nearer; either way it must be a whole hour.
    expect(dragMinuteHand(210, atMinute(0), 1) % 60).toBe(0)
  })
})

describe('dragging the hour hand', () => {
  it('sets hour and minute together from the face angle', () => {
    expect(dragHourHand(atTime(185), 5)).toBe(185)
    expect(dragHourHand(atTime(187), 5)).toBe(185)
    expect(dragHourHand(atTime(187), 15)).toBe(180)
    expect(dragHourHand(0, 5)).toBe(0)
    expect(dragHourHand(-0.01, 5)).toBe(0) // just before 12 snaps to 12:00
  })

  it('grab radius picks the hand', () => {
    expect(handForGrab(0.2)).toBe('hour')
    expect(handForGrab(0.55)).toBe('hour')
    expect(handForGrab(0.56)).toBe('minute')
    expect(handForGrab(1)).toBe('minute')
  })
})

describe('telling-the-time phrase', () => {
  it('covers o’clock, past, half and to', () => {
    expect(timePhrase(180)).toEqual({ kind: 'oclock', hour: 3 })
    expect(timePhrase(0)).toEqual({ kind: 'oclock', hour: 12 })
    expect(timePhrase(205)).toEqual({ kind: 'past', hour: 3, minutes: 25 })
    expect(timePhrase(210)).toEqual({ kind: 'half', hour: 3 })
    expect(timePhrase(215)).toEqual({ kind: 'to', hour: 4, minutes: 25 })
    expect(timePhrase(715)).toEqual({ kind: 'to', hour: 12, minutes: 5 })
    expect(timePhrase(35)).toEqual({ kind: 'to', hour: 1, minutes: 25 })
  })
})

describe('elapsed and random', () => {
  it('elapsed goes forward around the face', () => {
    expect(elapsedMinutes(185, 205)).toBe(20)
    expect(elapsedMinutes(715, 5)).toBe(10)
    expect(elapsedMinutes(60, 60)).toBe(0)
  })

  it('random time lands on the snap grid and covers the face', () => {
    expect(randomTime(() => 0, 5)).toBe(0)
    expect(randomTime(() => 0.9999, 5)).toBe(715)
    expect(randomTime(() => 0.5, 15)).toBe(360)
    for (let i = 0; i < 200; i++) {
      const v = randomTime(Math.random, 5)
      expect(v % 5).toBe(0)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(720)
    }
  })
})

describe('clock translations', () => {
  it('every clock/teach key exists in both locales with real Arabic', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('clock.') || k === 'teach.clock')
    expect(keys.length).toBe(18)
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
