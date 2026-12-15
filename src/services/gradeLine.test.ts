import { describe, expect, it } from 'vitest'
import { gradeFootprint } from './gradeLine'

const toWorld = (px: number, py: number) => ({ x: px / 10, z: py / 10 })

describe('gradeFootprint', () => {
  it('is null with nothing at or below grade', () => {
    expect(gradeFootprint([], toWorld)).toBeNull()
    expect(gradeFootprint([{ x1: 0, y1: 0, x2: 100, y2: 0, level: 2 }], toWorld)).toBeNull()
  })

  it('wraps the walls and slabs at grade and below, a pad outside them', () => {
    const lines = [
      { x1: 0, y1: 0, x2: 200, y2: 0, level: 0 },
      { x1: 0, y1: 100, x2: 200, y2: 100, level: -1 },
      { x1: -500, y1: -500, x2: 900, y2: 900, level: 3 }, // upper floor: ignored
    ]
    const c = gradeFootprint(lines, toWorld, 0.5)!
    expect(c).toHaveLength(4)
    const xs = c.map((p) => p.x), zs = c.map((p) => p.z)
    expect(Math.min(...xs)).toBeCloseTo(-0.5)
    expect(Math.max(...xs)).toBeCloseTo(20.5)
    expect(Math.min(...zs)).toBeCloseTo(-0.5)
    expect(Math.max(...zs)).toBeCloseTo(10.5)
  })

  it('turns with the print', () => {
    const rot = (px: number, py: number) => ({ x: -py / 10, z: px / 10 }) // a quarter turn
    const c = gradeFootprint([{ x1: 0, y1: 0, x2: 100, y2: 50 }], rot, 0)!
    const want = [[0, 0], [0, 10], [-5, 10], [-5, 0]]
    c.forEach((p, i) => { expect(p.x).toBeCloseTo(want[i][0]); expect(p.z).toBeCloseTo(want[i][1]) })
  })
})
