import { describe, expect, it } from 'vitest'
import { GROUND_MARGIN_M, gradeSurface } from './gradeSurface'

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
