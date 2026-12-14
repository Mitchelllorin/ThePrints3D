import { describe, it, expect } from 'vitest'
import type { ParsedWall } from '../types'
import {
  buildingBox, cutKeeps, floorBox, floorCut, frameBox, levelsWithWalls, roomCut, roomsOnFloor,
} from './isolateView'

// 1 px = 10 mm and 1 px = 1 cm in the world: a 4 m × 3 m box split into two rooms.
const w = (x1: number, y1: number, x2: number, y2: number, level = 0, thickness = 14) =>
  ({ x1, y1, x2, y2, thickness, level, source: 'user' }) as unknown as ParsedWall
const box = (level: number) => [w(0, 0, 400, 0, level), w(400, 0, 400, 300, level), w(400, 300, 0, 300, level), w(0, 300, 0, 0, level)]
const twoRooms = (level: number) => [...box(level), w(250, 0, 250, 300, level, 10)]
const toWorld = (px: number, py: number) => ({ x: px / 100, z: py / 100 })
const storeys = { ceilingM: 2.44, storeyM: 2.76 }

describe('the box round a floor', () => {
  const walls = [...twoRooms(0), ...box(1)]
  it('covers that floor\'s walls, from its deck to its ceiling', () => {
    const b = floorBox(walls, 1, toWorld, storeys)!
    expect(b.min).toEqual([0, 2.76, 0])
    expect(b.max[0]).toBeCloseTo(4); expect(b.max[2]).toBeCloseTo(3)
    expect(b.max[1]).toBeCloseTo(2.76 + 2.44)
  })
  it('is nothing on a floor with nothing drawn', () => {
    expect(floorBox(walls, 4, toWorld, storeys)).toBeNull()
  })
  it('the whole building runs from the lowest floor to the top ceiling', () => {
    const b = buildingBox(walls, toWorld, storeys)!
    expect(b.min[1]).toBe(0)
    expect(b.max[1]).toBeCloseTo(2.76 + 2.44)
    expect(levelsWithWalls(walls)).toEqual([0, 1])
  })
})

describe('the rooms on a floor', () => {
  it('finds each closed room, in reading order, numbered', () => {
    const rooms = roomsOnFloor(twoRooms(0), 0, 10)
    expect(rooms.map((r) => r.label)).toEqual(['Room 1', 'Room 2'])
    expect(rooms[0].seed.x).toBeLessThan(250)
    expect(rooms[1].seed.x).toBeGreaterThan(250)
    expect(rooms.every((r) => r.level === 0 && !r.named)).toBe(true)
  })
  it('only the rooms on the floor asked for', () => {
    const walls = [...twoRooms(0), ...box(1)]
    expect(roomsOnFloor(walls, 1, 10)).toHaveLength(1)
    expect(roomsOnFloor(walls, 3, 10)).toHaveLength(0)
  })
  it('takes a name off the plan when one lands in the room', () => {
    const rooms = roomsOnFloor(twoRooms(0), 0, 10, [{ name: 'BATH', cx: 320, cy: 150 }])
    expect(rooms[1].label).toBe('BATH')
    expect(rooms[1].named).toBe(true)
    expect(rooms[0].label).toBe('Room 1')
  })
})

describe('the cut round a room', () => {
  const room = roomsOnFloor(twoRooms(1), 1, 10)[0]
  const cut = roomCut(room.rect, 1, toWorld, storeys, 16, 0.34)
  const y = 2.76 + 1.2
  it('keeps the room and its walls', () => {
    expect(cutKeeps(cut, [1.2, y, 1.5])).toBe(true)
    // the outside wall at x = 0 and the partition at x = 2.5
    expect(cutKeeps(cut, [0, y, 1.5])).toBe(true)
    expect(cutKeeps(cut, [2.5, y, 1.5])).toBe(true)
  })
  it('cuts away the room next door, the floor above and the floor below', () => {
    expect(cutKeeps(cut, [3.3, y, 1.5])).toBe(false)
    expect(cutKeeps(cut, [1.2, 2.76 * 2 + 0.2, 1.5])).toBe(false)
    expect(cutKeeps(cut, [1.2, 1.0, 1.5])).toBe(false)
  })
  it('keeps its own deck', () => {
    expect(cutKeeps(cut, [1.2, 2.76 - 0.2, 1.5])).toBe(true)
  })
  it('sits square on the rooms when the print is turned', () => {
    const r = Math.PI / 6
    const turned = (px: number, py: number) => {
      const x = px / 100, z = py / 100
      return { x: x * Math.cos(r) + z * Math.sin(r), z: -x * Math.sin(r) + z * Math.cos(r) }
    }
    const c = roomCut(room.rect, 1, turned, storeys, 16, 0.34)
    const inRoom = turned(120, 150), nextDoor = turned(330, 150)
    expect(cutKeeps(c, [inRoom.x, y, inRoom.z])).toBe(true)
    expect(cutKeeps(c, [nextDoor.x, y, nextDoor.z])).toBe(false)
  })
})

describe('the cut round a floor', () => {
  it('keeps the floor and its deck, cuts the floors above and below', () => {
    const c = floorCut(1, storeys, 0.32, false)
    expect(cutKeeps(c, [0, 2.76 + 1, 0])).toBe(true)
    expect(cutKeeps(c, [0, 2.76 - 0.2, 0])).toBe(true)     // its own deck
    expect(cutKeeps(c, [0, 2.76 * 2 - 0.1, 0])).toBe(false) // the deck above
    expect(cutKeeps(c, [0, 1, 0])).toBe(false)              // the floor below
    expect(cutKeeps(c, [0, 2.76 * 3, 0])).toBe(false)       // the roof
  })
  it('cuts under the ceiling board, so you look down into the suites, not at a lid', () => {
    const c = floorCut(1, storeys, 0.32, false)
    const top = 2.76 + 2.44
    expect(cutKeeps(c, [0, top - 0.0127 / 2, 0])).toBe(false)       // 1/2" board under the wall top
    expect(cutKeeps(c, [0, top - 0.0159 * 1.5, 0])).toBe(false)      // two layers of 5/8"
    expect(cutKeeps(c, [0, top - 0.3, 0])).toBe(true)                // the walls, up most of their height
    const r = roomCut([0, 0, 400, 300], 1, toWorld, storeys, 10)
    expect(cutKeeps(r, [2, top - 0.0127 / 2, 1.5])).toBe(false)
  })
  it('with the ceiling shown, keeps the board and the joists over it, and cuts the deck above', () => {
    // Mitchell, 14 Dec 2026: "we are still not seeing ceiling framing".
    const top = 2.76 + 2.44, nextFloor = 2.76 * 2
    for (const c of [floorCut(1, storeys, 0.32, false, true), roomCut([0, 0, 400, 300], 1, toWorld, storeys, 10, 0.34, true)]) {
      const at = (y: number) => cutKeeps(c, [2, y, 1.5])
      expect(at(top - 0.0127 / 2)).toBe(true)          // the ceiling board
      expect(at(top + 0.15)).toBe(true)                 // the floor joists it hangs from
      expect(at(nextFloor - 0.019 / 2)).toBe(false)     // the subfloor over them
      expect(at(nextFloor + 1)).toBe(false)             // the floor above
    }
  })
  it('the lowest floor keeps everything under it: slab, footings, the print', () => {
    const c = floorCut(0, storeys, 0.32, true)
    expect(cutKeeps(c, [0, -1.5, 0])).toBe(true)
    expect(cutKeeps(c, [0, 3, 0])).toBe(false)
  })
})

describe('framing the camera on a box', () => {
  const b = { min: [0, 0, 0] as [number, number, number], max: [10, 3, 8] as [number, number, number] }
  it('aims at the middle and stands back far enough to see all of it', () => {
    const { position, target } = frameBox(b, 360 / 640, 55, true)
    expect(target).toEqual([5, 1.5, 4])
    const dist = Math.hypot(position[0] - 5, position[1] - 1.5, position[2] - 4)
    const radius = 0.5 * Math.hypot(10, 3, 8)
    expect(dist).toBeGreaterThan(radius * 2)
    expect(position[1]).toBeGreaterThan(target[1])   // looking down into it
  })
  it('a smaller box comes in closer', () => {
    const room = { min: [0, 0, 0] as [number, number, number], max: [3, 2.4, 3] as [number, number, number] }
    const far = frameBox(b, 1, 55, false), near = frameBox(room, 1, 55, false)
    const d = (p: { position: number[]; target: number[] }) => Math.hypot(...p.position.map((v, i) => v - p.target[i]))
    expect(d(near)).toBeLessThan(d(far))
  })
})
