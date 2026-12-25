import { describe, expect, it } from 'vitest'
import { appendLassoPoint, lassoSelection, objectInLasso } from '../../src/renderer/src/core/lasso'
import type { LineObject, PolygonObject, ShapeObject, StrokeObject } from '../../src/renderer/src/core/model'
import { defaultSettings, sanitizeSettings } from '../../src/renderer/src/state/settings'
import { COMMANDS } from '../../src/shared/commands'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

/** Square loop from (0,0) to (100,100). */
const LOOP = [0, 0, 100, 0, 100, 100, 0, 100]

const stroke = (id: string, points: number[]): StrokeObject => ({
  id,
  type: 'stroke',
  tool: 'pen',
  style: 'pen',
  color: '#000',
  width: 4,
  opacity: 1,
  points,
  pressure: false
})

const shape = (id: string, x: number, y: number, w = 40, h = 40): ShapeObject => ({
  id,
  type: 'shape',
  kind: 'rect',
  x,
  y,
  w,
  h,
  stroke: '#000',
  fill: null,
  strokeWidth: 3,
  dash: 'solid',
  flipX: false,
  flipY: false
})

const line = (id: string, x1: number, y1: number, x2: number, y2: number): LineObject => ({
  id,
  type: 'line',
  x1,
  y1,
  x2,
  y2,
  stroke: '#000',
  strokeWidth: 3,
  dash: 'solid',
  startCap: 'none',
  endCap: 'arrow'
})

describe('lasso selection (MathBoard parity row 7)', () => {
  it('selects a stroke fully inside the loop and rejects one outside', () => {
    expect(objectInLasso(stroke('in', [20, 20, 0.5, 60, 60, 0.5]), LOOP)).toBe(true)
    expect(objectInLasso(stroke('out', [200, 200, 0.5, 260, 260, 0.5]), LOOP)).toBe(false)
  })

  it('selects a stroke that only crosses the loop, with no vertex inside', () => {
    // Horizontal stroke passing straight through the square.
    expect(objectInLasso(stroke('cross', [-50, 50, 0.5, 150, 50, 0.5]), LOOP)).toBe(true)
  })

  it('selects boxed objects by centre, corner, or a loop drawn inside them', () => {
    expect(objectInLasso(shape('centre', 30, 30), LOOP)).toBe(true)
    // Only the top-left corner (90,90) is inside; centre is outside.
    expect(objectInLasso(shape('corner', 90, 90, 80, 80), LOOP)).toBe(true)
    // Loop entirely inside a large shape (marquee-crossing semantics).
    expect(objectInLasso(shape('big', -50, -50, 300, 300), LOOP)).toBe(true)
    expect(objectInLasso(shape('away', 300, 300), LOOP)).toBe(false)
  })

  it('selects lines and closed polygons that enter the loop', () => {
    expect(objectInLasso(line('l1', -20, 50, 120, 50), LOOP)).toBe(true)
    expect(objectInLasso(line('l2', 200, 200, 300, 300), LOOP)).toBe(false)
    const poly: PolygonObject = {
      id: 'p',
      type: 'polygon',
      points: [50, -40, 140, 50, 50, 140, -40, 50],
      closed: true,
      stroke: '#000',
      fill: null,
      strokeWidth: 3,
      dash: 'solid'
    }
    expect(objectInLasso(poly, LOOP)).toBe(true)
  })

  it('a degenerate loop (under 3 points) selects nothing', () => {
    expect(objectInLasso(shape('s', 30, 30), [])).toBe(false)
    expect(objectInLasso(shape('s', 30, 30), [0, 0, 100, 100])).toBe(false)
    expect(lassoSelection([shape('s', 30, 30)], [50, 50])).toEqual([])
  })

  it('merges over the base selection without duplicates (shift-additive)', () => {
    const objs = [shape('a', 30, 30), shape('b', 300, 300), shape('c', 40, 40)]
    expect(lassoSelection(objs, LOOP)).toEqual(['a', 'c'])
    expect(lassoSelection(objs, LOOP, ['b', 'a'])).toEqual(['b', 'a', 'c'])
  })

  it('thins loop points closer than the minimum distance', () => {
    const pts = [0, 0]
    expect(appendLassoPoint(pts, 0.5, 0.5, 2)).toBe(false)
    expect(appendLassoPoint(pts, 5, 0, 2)).toBe(true)
    expect(pts).toEqual([0, 0, 5, 0])
  })

  it('is wired as a first-class tool: command, shortcut, toolbar, locales', () => {
    const cmd = COMMANDS.find((c) => c.id === 'tool.lasso')
    expect(cmd?.keys).toEqual(['Q'])
    const qOwners = COMMANDS.filter((c) => c.keys?.includes('Q'))
    expect(qOwners.map((c) => c.id)).toEqual(['tool.lasso'])
    expect(defaultSettings().toolbar.items).toContain('lasso')
    // A saved toolbar naming lasso survives sanitising; unknown ids do not.
    const saved = sanitizeSettings({ toolbar: { items: ['select', 'lasso', 'bogus'], position: 'bottom' } })
    expect(saved.toolbar.items).toEqual(['select', 'lasso'])
    expect(en['command.tool.lasso']).toBe('Lasso Select')
    expect(ar['command.tool.lasso']).toContain('لاسو')
    expect(en['toolbar.lasso']).toBe('Lasso select')
    expect(ar['toolbar.lasso']).toContain('لاسو')
  })
})
