import { describe, expect, it } from 'vitest'
import { GROUND_MARGIN_M, gradeSurface, rampCorners } from './gradeSurface'

const area = (level: number, x1 = 0, y1 = 0, x2 = 1000, y2 = 500) => ({ level, x1, y1, x2, y2, elementType: 'Concrete Slab' })

describe('the ground round a building that goes below grade', () => {
  it('is not drawn when nothing is below grade', () => {
    expect(gradeSurface([area(0), area(1)], 0.01)).toBeNull()
  })
  it('opens round the building and runs past it by the margin on every side', () => {
    const g = gradeSurface([area(0), area(-1), area(1, -900, 0, 2000, 500)], 0.01)!
    expect(g.hole).toHaveLength(4)
    const m = GROUND_MARGIN_M / 0.01
    expect(g.outer).toEqual({ x1: -m, y1: -m, x2: 1000 + m, y2: 500 + m })
  })
  it('follows an L, leaving ground in the notch', () => {
    const g = gradeSurface([area(-1), area(0), area(0, 0, 500, 300, 900), area(-1, 0, 500, 300, 900)], 0.01)!
    expect(g.hole).toHaveLength(6)
  })
  it('follows an outline drawn at an angle', () => {
    const shape: Array<[number, number]> = [[0, 0.2], [0.5, 0], [1, 1], [0, 1]]
    const g = gradeSurface([{ ...area(0), shape }, { ...area(-1), shape }], 0.01)!
    expect(g.hole[1]).toEqual({ x: 500, y: 0 })
  })
})

describe('an entry ramp cut into the ground', () => {
  // 10 mm a px: a 1000 x 500 px building is 10 m x 5 m.
  const floors = [area(0), area(-1)]
  // A ramp off the east wall, 6 m wide and 20 m long, its low end (+Z) west, at the wall.
  const east = { pxX: 1000 + 1000, pxY: 250, rotationY: -Math.PI / 2, widthPx: 600, runPx: 2000 }
  it('opens the ground over a ramp outside the building and keeps the ground past it', () => {
    const g = gradeSurface(floors, 0.01, () => true, [east])!
    expect(g.cuts).toHaveLength(1)
    expect(Math.max(...g.hole.map((p) => p.x))).toBeCloseTo(3000)
    expect(g.outer.x2).toBeCloseTo(3000 + GROUND_MARGIN_M / 0.01)
    // One opening, the building and the ramp joined.
    expect(g.hole.length).toBe(8)
  })
  it('leaves a ramp inside the building alone', () => {
    const inside = { ...east, pxX: 500, runPx: 300 }
    const g = gradeSurface(floors, 0.01, () => true, [inside])!
    expect(g.cuts).toHaveLength(0)
    expect(g.hole).toHaveLength(4)
  })
  it('puts the high end away from the gate', () => {
    const [hl, hr, lr, ll] = rampCorners(east)
    expect(hl.x).toBeCloseTo(3000); expect(hr.x).toBeCloseTo(3000)
    expect(lr.x).toBeCloseTo(1000); expect(ll.x).toBeCloseTo(1000)
  })
})
