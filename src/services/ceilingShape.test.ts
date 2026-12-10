import { describe, it, expect } from 'vitest'
import { planCeilings, squaredShapeRects } from './ceilingPlan'
import type { TracedLine } from '../types'

// An L: 100 x 100 box with the bottom-left 60 x 50 out of it.
const L: TracedLine = {
  id: 'f', x1: 0, y1: 0, x2: 100, y2: 100, elementType: 'Concrete Slab', size: '4in', material: 'Concrete', level: 0,
  shape: [[0, 0], [1, 0], [1, 1], [0.6, 1], [0.6, 0.5], [0, 0.5]],
} as TracedLine

describe('a ceiling under a squared shape', () => {
  it('splits an L into its two rectangles, the yard left out', () => {
    const r = squaredShapeRects(L)!
    expect(r).toHaveLength(2)
    expect(r.reduce((n, q) => n + (q.x2 - q.x1) * (q.y2 - q.y1), 0)).toBeCloseTo(100 * 100 - 60 * 50)
    expect(r.some((q) => q.x1 < 60 && q.y2 > 50)).toBe(false)
  })
  it('leaves a box and an angled shape as one rectangle', () => {
    expect(squaredShapeRects({ ...L, shape: undefined })).toBeNull()
    expect(squaredShapeRects({ ...L, shape: [[0, 0], [1, 0.2], [0.8, 1], [0, 1]] })).toBeNull()
  })
  it('puts the ceiling on over the L only', () => {
    const plan = planCeilings({
      floors: [L], walls: [], mmPerPx: 10, settings: { member: 'auto', spacingIn: 16 } as never, roofIsTruss: false, makeId: (i) => `c${i}`,
    })
    expect(plan.areas).toHaveLength(2)
    expect(plan.areas.some((a) => a.x1 < 60 && a.y2 > 50)).toBe(false)
  })
})
