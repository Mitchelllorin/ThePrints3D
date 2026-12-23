import { describe, it, expect } from 'vitest'
import { planApartment } from './apartmentPlan'
import { parseDescription } from './parseDescription'
import { answerQuestion, apartmentPlanFor, questionFor, summarize } from './describePlan'
import { levelName, levelSpoken, lowestLevelOf } from '../levels'
import { roomsOnFloor } from '../isolateView'

const base = { woodStoreys: 4, podium: true, suitesPerFloor: 8, suiteRooms: true, shellThicknessMm: 5.5 * 25.4 }

describe('parkade levels below grade', () => {
  it('puts each parkade level under the podium as a level of its own', () => {
    const p = planApartment({ ...base, parkadeLevels: 2 })
    expect(p.belowGrade).toBe(2)
    expect(p.levels).toBe(5)            // the storeys above grade do not change
    for (const lv of [-1, -2]) {
      expect(p.walls.filter((w) => w.level === lv && w.kind === 'foundation')).toHaveLength(4)
      // The two concrete stair shafts carried down.
      expect(p.walls.filter((w) => w.level === lv && w.kind === 'stair-core')).toHaveLength(6)
      expect(p.openings.filter((o) => o.level === lv && o.type === 'stairs')).toHaveLength(2)
      expect(p.openings.filter((o) => o.level === lv && o.type === 'elevator')).toHaveLength(1)
    }
    expect(p.rooms.map((r) => r.name)).toEqual(expect.arrayContaining(['Parkade', 'Parkade P1', 'Parkade P2']))
    // A slab on grade at the bottom, suspended slabs over every level under it.
    expect(p.floors.find((f) => f.level === -2)?.kind).toBe('slab')
    expect(p.floors.find((f) => f.level === -1)?.kind).toBe('suspended-slab')
    expect(p.floors.find((f) => f.level === 0)?.kind).toBe('suspended-slab')
    expect(p.walls.some((w) => w.level < -2)).toBe(false)
    expect(p.summary[0]).toContain('2 parkade levels below grade (P1 to P2)')
  })

  it('keeps a building with no parkade as it was', () => {
    const p = planApartment(base)
    expect(p.belowGrade).toBe(0)
    expect(p.walls.some((w) => w.level < 0)).toBe(false)
    expect(p.floors.find((f) => f.level === 0)?.kind).toBe('slab')
  })

  it('goes down under a wood or steel ground floor too, three levels at most', () => {
    // Mitchell, 15 Dec 2026: "we build wood on top of parkades all the time".
    for (const shape of [undefined, 'L', 'U', 'T'] as const) {
      const p = planApartment({ ...base, podium: false, parkadeLevels: 2, shape })
      expect(p.belowGrade).toBe(2)
      expect(p.ground).toBe('wood')
      expect(p.levels).toBe(4)
      expect(p.floors.find((f) => f.level === 0)?.kind).toBe('suspended-slab')
      expect(p.openings.some((o) => o.level === -1 && o.label === 'Parkade gate')).toBe(true)
      expect(p.openings.filter((o) => o.type === 'ramp')).toHaveLength(2)
      expect(p.openings.filter((o) => o.level === -1 && o.type === 'stairs').length).toBeGreaterThanOrEqual(2)
    }
    expect(planApartment({ ...base, parkadeLevels: 7 }).belowGrade).toBe(3)
  })

  it('finds a room on each parkade level to isolate', () => {
    const p = planApartment({ ...base, parkadeLevels: 3 })
    const walls = p.walls.map((w) => ({ ...w, thickness: 20, source: 'user' as const }))
    for (const lv of [-1, -2, -3]) {
      // Read at 50 mm a pixel: the parkade and the two stair cores.
      const scaled = walls.map((w) => ({ ...w, x1: w.x1 / 50, y1: w.y1 / 50, x2: w.x2 / 50, y2: w.y2 / 50 }))
      expect(roomsOnFloor(scaled, lv, 50, []).length).toBeGreaterThanOrEqual(3)
    }
  })
})

describe('reading a parkade from a description', () => {
  it('reads a two level parkade, not two storeys', () => {
    const s = parseDescription('four storey apartment over a 2 level parkade with 8 suites a floor')
    expect(s.aptStoreys).toBe(4)
    expect(s.parkadeLevels).toBe(2)
    expect(s.podium).toBeUndefined() // what stands on it is asked
    expect(s.unclear).toEqual([])
  })
  it('reads a parkade named with no count as one level', () => {
    for (const t of ['four storey apartment building with a parkade', 'four storey apartment over underground parking', 'four storey apartment with a parking garage']) {
      const s = parseDescription(t)
      expect(s.podium, t).toBeUndefined()
      expect(s.parkadeLevels, t).toBe(1)
      expect(apartmentPlanFor(s).belowGrade, t).toBe(1)
    }
  })
  it('reads "no parkade" as a podium question still open and nothing below grade', () => {
    const s = parseDescription('four storey apartment building with no parkade')
    expect(s.parkadeLevels).toBe(0)
    expect(apartmentPlanFor(s).belowGrade).toBe(0)
  })
  it('reads levels of underground parking in words', () => {
    const s = parseDescription('six storey condo over three levels of underground parking')
    expect(s.aptStoreys).toBe(6)
    expect(s.parkadeLevels).toBe(3)
  })
  it('leaves a plain podium with nothing below grade', () => {
    const s = parseDescription('four storey apartment building over a concrete podium with 8 suites a floor')
    expect(s.parkadeLevels).toBeUndefined()
    expect(apartmentPlanFor(s).belowGrade).toBe(0)
  })
  it('asks how many, and carries the answer into the plan', () => {
    let s = parseDescription('four storey apartment over a concrete podium with 8 suites a floor')
    // Asked, not filled with "none": a podium left with no parkade question
    // meant asking for a parkade never drew one.
    expect(summarize(s).find((i) => i.key === 'parkade')?.filled).toBe(false)
    expect(questionFor(s, 'parkade')?.options?.map((o) => o.value)).toEqual(['0', '1', '2', '3'])
    s = answerQuestion(s, 'parkade', '3')
    expect(apartmentPlanFor(s).belowGrade).toBe(3)
    s = answerQuestion(s, 'podium', 'no')
    expect(apartmentPlanFor(s).ground).toBe('wood')
    expect(apartmentPlanFor(s).belowGrade).toBe(3)
    expect(summarize(s).some((i) => i.key === 'parkade')).toBe(true)
  })
})

describe('wood over a parkade, said in words', () => {
  it.each([
    '4 storey apartment, wood ground floor, over a 2 level parkade',
    '4 storey apartment all wood over a 2 level parkade',
    '4 storey apartment, wood frame to grade, 2 level parkade',
    '4 storey apartment with no podium over a 2 level parkade',
  ])('%s', (t) => {
    const s = parseDescription(t)
    expect(s.unclear).toEqual([])
    expect(apartmentPlanFor(s).ground).toBe('wood')
    expect(apartmentPlanFor(s).belowGrade).toBe(2)
  })
})

describe('level names', () => {
  it('reads P1 to P3 below grade and floor numbers above', () => {
    expect([-3, -2, -1, 0, 1, 2].map(levelName)).toEqual(['P3', 'P2', 'P1', '1', '2', '3'])
    expect(levelSpoken(-2)).toBe('parkade level P2')
    expect(levelSpoken(0)).toBe('floor 1')
  })
  it('finds the lowest level anything stands on, never above grade', () => {
    expect(lowestLevelOf({ drawings: [{ parsedWalls: [{ level: 2 }] }], floorsAreas: [], placedObjects: [] })).toBe(0)
    expect(lowestLevelOf({ drawings: [{ parsedWalls: [{ level: 0 }, { level: -2 }] }], floorsAreas: [{ level: -1 }], placedObjects: [{}] })).toBe(-2)
  })
})
