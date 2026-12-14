import { describe, it, expect } from 'vitest'
import { planApartment, type AptWallKind } from './describe/apartmentPlan'
import { hasPartyWalls, isPartyWall, roomsInSuite, roomsOnFloor, suitesOnFloor } from './isolateView'
import type { ParsedWall } from '../types'

// The ratings the store puts on a described building's walls.
const RATED: Partial<Record<AptWallKind, string>> = {
  podium: '2 h podium (BCBC 3.2.1.2)',
  'suite-separation': '1 h fire separation (BCBC 3.3.4.2)',
  corridor: '1 h corridor separation (BCBC 3.3.4.2)',
  'stair-core': 'Exit stair shaft, rated as the floors (BCBC 3.4.4.1)',
}
const MM_PX = 50
const plan = planApartment({ woodStoreys: 2, podium: true, suitesPerFloor: 6, suiteRooms: true, shellThicknessMm: 140, parkadeLevels: 1 })
const walls: ParsedWall[] = plan.walls.map((w) => ({
  x1: w.x1 / MM_PX, y1: w.y1 / MM_PX, x2: w.x2 / MM_PX, y2: w.y2 / MM_PX,
  thickness: 140 / MM_PX, source: 'user', level: w.level,
  wallRole: w.kind === 'partition' ? 'interior-non-bearing' : 'exterior-bearing',
  ...(RATED[w.kind] ? { fireSeparation: RATED[w.kind] } : {}),
}) as ParsedWall)
// The drawn shell of the podium storey, which the described walls stand inside.
const W = plan.widthMm / MM_PX, D = plan.depthMm / MM_PX, s = 70 / MM_PX
for (const [x1, y1, x2, y2] of [[s, s, W - s, s], [W - s, s, W - s, D - s], [W - s, D - s, s, D - s], [s, D - s, s, s]]) {
  walls.push({ x1, y1, x2, y2, thickness: 140 / MM_PX, source: 'user', level: 0, fireSeparation: RATED.podium } as ParsedWall)
}
const named = plan.rooms.map((r) => ({ name: r.name, level: r.level, cx: (r.x1 + r.x2) / 2 / MM_PX, cy: (r.y1 + r.y2) / 2 / MM_PX }))

describe('suites by their party walls', () => {
  it('tells a party wall from the podium', () => {
    expect(isPartyWall({ fireSeparation: '1 h fire separation (BCBC 3.3.4.2)' })).toBe(true)
    expect(isPartyWall({ fireSeparation: '1 h corridor separation (BCBC 3.3.4.2)' })).toBe(true)
    expect(isPartyWall({ fireSeparation: '2 h podium (BCBC 3.2.1.2)' })).toBe(false)
    expect(isPartyWall({})).toBe(false)
  })

  it('splits a wood storey into its suites, each named off the plan', () => {
    expect(hasPartyWalls(walls, 1)).toBe(true)
    const suites = suitesOnFloor(walls, 1, MM_PX, named.filter((n) => n.level === 1))
    const names = suites.filter((r) => r.named).map((r) => r.label)
    for (const n of ['Suite 201', 'Suite 202', 'Suite 203', 'Suite 204', 'Suite 205', 'Suite 206']) expect(names).toContain(n)
    // The bedrooms and baths inside are not suites of their own.
    expect(suites.length).toBeLessThan(roomsOnFloor(walls, 1, MM_PX).length)
  })

  it('finds the rooms inside one suite', () => {
    const suite = suitesOnFloor(walls, 1, MM_PX, named.filter((n) => n.level === 1)).find((r) => r.label === 'Suite 201')!
    const inside = roomsInSuite(roomsOnFloor(walls, 1, MM_PX), suite)
    expect(inside.length).toBe(3)          // bedroom, bath, the rest
  })

  it('leaves the podium and the parkade as rooms, with no suites', () => {
    expect(hasPartyWalls(walls, 0)).toBe(false)
    expect(suitesOnFloor(walls, 0, MM_PX)).toEqual([])
    expect(suitesOnFloor(walls, -1, MM_PX)).toEqual([])
    const p1 = roomsOnFloor(walls, -1, MM_PX, named.filter((n) => n.level === -1))
    expect(p1.some((r) => r.label === 'Parkade P1')).toBe(true)
  })
})
