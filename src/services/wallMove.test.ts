import { describe, it, expect } from 'vitest'
import { wallMoveChanges, wallTurnChanges, wallLengthChanges, movingEnd } from './wallMove'
import type { ParsedWall } from '../types'

const w = (x1: number, y1: number, x2: number, y2: number, level = 0) =>
  ({ x1, y1, x2, y2, thickness: 8, source: 'user', level }) as unknown as ParsedWall
// A 100 x 80 room, drawn round: top, right, bottom, left.
const room = () => [w(0, 0, 100, 0), w(100, 0, 100, 80), w(100, 80, 0, 80), w(0, 80, 0, 0)]

describe('one way to move a wall', () => {
  it('slides a wall across and the walls joined to it stretch to stay on it', () => {
    const c = wallMoveChanges(room(), 0, [0, -10], true)
    expect(c.get(0)).toMatchObject({ y1: -10, y2: -10 })
    expect(c.get(1)).toMatchObject({ x1: 100, y1: -10, y2: 80 })
    expect(c.get(3)).toMatchObject({ x2: 0, y2: -10, y1: 80 })
    expect(c.has(2)).toBe(false)
  })
  it('never moves a wall on another storey', () => {
    const walls = [...room(), w(0, 0, 100, 0, 1)]
    expect(wallMoveChanges(walls, 0, [0, -10], true).has(4)).toBe(false)
  })
  it('turns a free-ended wall about its joined end, and keeps the corner joined', () => {
    const walls = [w(0, 0, 100, 0), w(100, 0, 200, 0)]
    expect(movingEnd(walls, 1)).toBe(1)
    const c = wallTurnChanges(walls, 1, Math.PI / 2)
    expect(c.get(1)!.x1).toBe(100)
    expect(c.get(1)!.x2).toBeCloseTo(100)
    expect(c.get(1)!.y2).toBeCloseTo(100)
    expect(c.has(0)).toBe(false)
  })
  it('turns a wall in a closed room and the wall at the moving corner swings with it', () => {
    const c = wallTurnChanges(room(), 0, 0.1)
    expect(c.get(0)!.x1).toBe(0)
    expect(c.get(1)!.x1).toBeCloseTo(c.get(0)!.x2)
    expect(c.get(1)!.y1).toBeCloseTo(c.get(0)!.y2)
  })
  it('lengthens at the moving end and the room stays square', () => {
    const c = wallLengthChanges(room(), 0, 10)
    expect(c.get(0)).toMatchObject({ x1: 0, x2: 110 })
    expect(c.get(1)).toMatchObject({ x1: 110, x2: 110 })
  })
})
