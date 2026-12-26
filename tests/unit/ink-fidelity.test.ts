import { describe, expect, it } from 'vitest'
import { createDocument, cloneObject, translateObjectData } from '../../src/renderer/src/core/document'
import { scaleObject } from '../../src/renderer/src/core/geometry'
import { eraseStrokeSegment } from '../../src/renderer/src/core/eraser'
import { deserializeLesson, serializeLesson } from '../../src/renderer/src/core/serialization'
import { emptyHistory, record, undo } from '../../src/renderer/src/core/history'
import type { StrokeObject } from '../../src/renderer/src/core/model'
import { refineInk, restoreInk, smoothInkPoints } from '../../src/renderer/src/core/inkFidelity.mjs'
import { GLYPH_TEMPLATES } from '../../src/renderer/src/core/inkMathRecognizer.mjs'
import { recognizeSelectedMath, recognitionToLatex } from '../../src/renderer/src/core/inkMathReview.mjs'

const pen = (points: number[], id = 'p'): StrokeObject => ({
  id, type: 'stroke', tool: 'pen', style: 'pen', color: '#000', width: 4, opacity: 1, points, pressure: true
})
const jitter = () => Array.from({ length: 81 }, (_, i) => [i * 4, 50 + (i === 0 || i === 80 ? 0 : i % 2 ? 1.2 : -1.2), 0.1 + i * 0.01]).flat()
const opts = { appName: 'TeachBoard Test', appVersion: '1.0.0' }
const glyph = (ch: string, ox: number, oy: number, size: number) => GLYPH_TEMPLATES.find(t => t[0] === ch)![1]
  .map((points, i) => pen(points.flatMap(([x, y]) => [ox + x * size, oy + y * size, 0.5]), ch + i + ox))

describe('native vector ink fidelity', () => {
  it('reduces synthetic noise without changing pressure, point count or endpoints', () => {
    const points = jitter()
    const next = smoothInkPoints(points, 0.8, 4)
    const rms = (p: number[]) => Math.sqrt(p.filter((_, i) => i % 3 === 1).reduce((a, y) => a + (y - 50) ** 2, 0) / (p.length / 3))
    expect(rms(next)).toBeLessThan(rms(points) * 0.4)
    expect(next).toHaveLength(points.length)
    expect(next.slice(0, 3)).toEqual(points.slice(0, 3))
    expect(next.slice(-3)).toEqual(points.slice(-3))
    expect(next.filter((_, i) => i % 3 === 2)).toEqual(points.filter((_, i) => i % 3 === 2))
    for (let i = 0; i < points.length; i += 3)
      expect(Math.hypot(next[i] - points[i], next[i + 1] - points[i + 1])).toBeLessThanOrEqual(2.080001)
  })
  it('protects tiny marks, taps, math V corners and existing calligraphy', () => {
    const tap = [1, 2, 0.5, 1.01, 2, 0.5]
    const compact = [1, 2, 0.5, 3, 4, 0.7, 6, 5, 0.6]
    expect(smoothInkPoints(tap, 0.95)).toEqual(tap)
    expect(smoothInkPoints(compact, 0.95)).toEqual(compact)
    expect(smoothInkPoints([0, 0, .5, 25, 40, .5, 50, 0, .5], .95).slice(3, 6)).toEqual([25, 40, .5])
    const calligraphy: StrokeObject = { ...pen(jitter()), style: 'calligraphy' }
    expect(refineInk(calligraphy)).toBe(calligraphy)
  })
  it('uses captured raw data on reapply and restores exact original', () => {
    const original = pen(jitter())
    const result = refineInk(original, .8)
    expect(result.points).not.toEqual(original.points)
    expect(result.rawPoints).toEqual(original.points)
    expect(refineInk(result, .8)).toBe(result)
    expect(restoreInk(result)).toEqual(original)
  })
  it('maintains raw geometry through moving, scaling and cloning', () => {
    const original = pen(jitter())
    const improved = refineInk(original, .8)
    expect(restoreInk(translateObjectData(improved, 100, 50))).toEqual(translateObjectData(original, 100, 50))
    const frame = { x: 0, y: 0, w: 400, h: 100 }
    const target = { x: 100, y: 200, w: 200, h: 300 }
    expect(restoreInk(scaleObject(improved, frame, target))).toEqual(scaleObject(original, frame, target))
    const clone = cloneObject(improved, 20, 30)
    expect(clone.id).not.toBe(improved.id)
    expect(restoreInk(clone).points).toEqual(translateObjectData(original, 20, 30).points)
  })
  it('does not resurrect erased fragments; unaffected ink keeps original', () => {
    const input = refineInk(pen(jitter()), .8)
    const fragments = eraseStrokeSegment(input, 160, 0, 160, 100, 8)!
    expect(fragments).toHaveLength(2)
    expect(fragments.every(f => !f.rawPoints && restoreInk(f) === f)).toBe(true)
    expect(eraseStrokeSegment(input, 500, 500, 600, 600, 4)).toBeNull()
    expect(input.rawPoints).toBeDefined()
  })
  it('keeps legacy v1 ink unchanged, round trips native originals, and can undo', () => {
    const original = pen(jitter())
    const doc = createDocument()
    doc.sections[0].pages[0].objects = [original]
    const legacy = deserializeLesson(serializeLesson(doc, opts)).doc.sections[0].pages[0].objects[0]
    expect(legacy).toEqual(original)
    const improved = refineInk(original, .8)
    const next = structuredClone(doc)
    next.sections[0].pages[0].objects = [improved]
    const reopened = deserializeLesson(serializeLesson(next, opts)).doc.sections[0].pages[0].objects[0]
    expect(reopened).toEqual(improved)
    expect(restoreInk(reopened)).toEqual(original)
    const h = record(emptyHistory(), doc, 'Refine handwriting', doc.sections[0].pages[0].id)
    expect(undo(h, next)?.doc).toEqual(doc)
  })
})

describe('reviewable local math suggestions', () => {
  it('reads a translated vector number, expression and exponent', () => {
    expect(recognizeSelectedMath(glyph('2', 300, 500, 90))?.text).toBe('2')
    expect(recognizeSelectedMath([...glyph('3', 200, 300, 90), ...glyph('+', 320, 300, 90), ...glyph('5', 440, 300, 90)])?.text).toBe('3+5')
    expect(recognizeSelectedMath([...glyph('x', 200, 320, 90), ...glyph('2', 298, 320, 48)])?.latex).toBe('x^{2}')
  })
  it('preserves whole fraction and denominator exponent grouping, radicals and Arabic digits in reviewed TeX', () => {
    expect(recognitionToLatex('((3)/(4))^2')).toBe('(\\frac{3}{4})^{2}')
    expect(recognitionToLatex('(3)/(4^2)')).toBe('\\frac{3}{4^{2}}')
    expect(recognitionToLatex('³√(٢٧)')).toBe('\\sqrt[3]{27}')
    expect(recognitionToLatex('x^-12')).toBe('x^{-12}')
  })
  it('rejects empty, tiny or excessive selection without changing it', () => {
    expect(recognizeSelectedMath([])).toBeNull()
    expect(recognizeSelectedMath([pen([1, 2, .5])])).toBeNull()
    expect(recognizeSelectedMath(Array.from({ length: 81 }, (_, i) => pen([0, 0, .5, 30, 40, .5], String(i))))).toBeNull()
  })
})
