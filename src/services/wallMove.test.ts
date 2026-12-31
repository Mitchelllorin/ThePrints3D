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

describe('partitions stay on the wall they tee into', () => {
  // The room, and a partition from the middle of the bottom wall up to the top wall.
  const withPartition = () => [...room(), w(50, 80, 50, 0)]
  it('stretches a partition to stay on a wall that slides away', () => {
    const c = wallMoveChanges(withPartition(), 0, [0, -10], true)
    expect(c.get(4)).toMatchObject({ x1: 50, y1: 80, x2: 50, y2: -10 })
  })
  it('shortens it when the wall slides toward it', () => {
    const c = wallMoveChanges(withPartition(), 0, [0, 10], true)
    expect(c.get(4)!.y2).toBeCloseTo(10)
  })
  it('keeps a partition at its distance from the end that stayed when a wall is lengthened', () => {
    // Lengthen the top wall at its second end; a partition 30 in from its start stays 30 in.
    const walls = [...room(), w(30, 80, 30, 0)]
    const c = wallLengthChanges(walls, 0, 20)
    expect(c.get(4)?.x2 ?? 30).toBeCloseTo(30)
  })
})
