import { describe, expect, it } from 'vitest'
import { repeatsOf, snapDrawPoint } from './drawSystem'

const W = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 })

describe('repeatsOf: what the run is repeating', () => {
  it('two walls the same length offer that length next', () => {
    const walls = [W(0, 0, 100, 0), W(100, 0, 100, 100)]
    expect(repeatsOf(walls, { x: 100, y: 100 }, 2).repeatLen).toBeCloseTo(100)
  })
  it('a hair off still counts (1%)', () => {
    const walls = [W(0, 0, 300, 0), W(300, 0, 300, 302)]
    expect(repeatsOf(walls, { x: 300, y: 302 }, 1).repeatLen).toBeCloseTo(302)
  })
  it('A, B, A offers B', () => {
    const walls = [W(0, 0, 100, 0), W(100, 0, 100, 40), W(100, 40, 200, 40)]
    expect(repeatsOf(walls, { x: 200, y: 40 }, 2).repeatLen).toBeCloseTo(40)
  })
  it('no pattern, no offer', () => {
    const walls = [W(0, 0, 100, 0), W(100, 0, 100, 60)]
    expect(repeatsOf(walls, { x: 100, y: 60 }, 2).repeatLen).toBeNull()
  })
  it('only walls chained into the anchor count, not every wall on the plan', () => {
    const walls = [W(500, 500, 600, 500), W(0, 0, 100, 0), W(500, 500, 500, 600)]
    expect(repeatsOf(walls, { x: 100, y: 0 }, 2)).toEqual({ repeatLen: null, runDirs: [0] })
  })
})

describe('snapDrawPoint with repeats', () => {
  it('a wall near the repeated length lands on it, and says so', () => {
    const s = snapDrawPoint({ x: 100, y: 106 }, {
      from: { x: 100, y: 0 }, prevDir: { x: 1, y: 0 }, tol: 8, repeatLen: 100,
    })
    expect(s.kind).toBe('repeat')
    expect(s.point.y).toBeCloseTo(100)
  })
  it('a wall well off the repeated length is left alone', () => {
    const s = snapDrawPoint({ x: 100, y: 140 }, {
      from: { x: 100, y: 0 }, prevDir: { x: 1, y: 0 }, tol: 8, repeatLen: 100,
    })
    expect(s.kind).not.toBe('repeat')
    expect(s.point.y).toBeCloseTo(140)
  })
  it('closing the room still wins over a repeat', () => {
    const s = snapDrawPoint({ x: 2, y: 3 }, {
      from: { x: 0, y: 100 }, runStart: { x: 0, y: 0 }, tol: 8, repeatLen: 98,
    })
    expect(s.kind).toBe('close')
  })
  it('a direction used earlier in the run holds the next wall parallel', () => {
    // Earlier wall at 30 degrees; aim at 32 degrees from a new corner.
    const r = 32 * Math.PI / 180
    const s = snapDrawPoint({ x: 200 + 100 * Math.cos(r), y: 200 + 100 * Math.sin(r) }, {
      from: { x: 200, y: 200 }, prevDir: { x: 0, y: 1 }, tol: 2, runDirs: [30],
    })
    expect(s.heldBy).toBe('parallel')
    expect(s.heldDeg).toBeCloseTo(30)
  })
  it('a square room is unchanged by parallel holds', () => {
    const s = snapDrawPoint({ x: 3, y: 100 }, {
      from: { x: 0, y: 0 }, prevDir: { x: 1, y: 0 }, tol: 2, runDirs: [0, 90],
    })
    expect(s.heldBy).not.toBe('parallel')
    expect(s.point.x).toBeCloseTo(0)
  })
})
