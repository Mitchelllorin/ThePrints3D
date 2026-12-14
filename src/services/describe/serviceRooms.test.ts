import { describe, it, expect } from 'vitest'
import { planApartment, type ApartmentProgram } from './apartmentPlan'

// Mitchell, 14 Dec 2026: "are the electrical closets in on each floor there's
// also a fire extinguisher per floor or 2 and a mechanical and electrical room
// usually in the parkade".
const base: ApartmentProgram = { woodStoreys: 4, podium: true, suitesPerFloor: 8, suiteRooms: true, shellThicknessMm: 5.5 * 25.4 }
const grounds: Array<Partial<ApartmentProgram>> = [
  { podium: true, parkadeLevels: 1 },
  { podium: true, parkadeLevels: 2 },
  { ground: 'steel', parkadeLevels: 2 },
]

describe('service rooms, electrical closets and extinguishers', () => {
  for (const g of grounds) {
    const p = planApartment({ ...base, ...g })
    const fx = p.fixtures ?? []
    const suiteLevels = [...new Set(fx.filter((x) => /^Suite /.test(x.suite)).map((x) => x.level))]
    const levelsOf = (name: string) => p.rooms.filter((r) => r.name === name).map((r) => r.level)

    it(`${JSON.stringify(g)}: an electrical closet with a panel on every floor of suites`, () => {
      expect(suiteLevels.length).toBeGreaterThan(0)
      for (const lv of suiteLevels) {
        expect(levelsOf('Electrical closet'), `closet on ${lv}`).toContain(lv)
        expect(fx.some((x) => x.level === lv && x.type === 'panel-box' && x.suite === 'Electrical closet')).toBe(true)
        expect(p.walls.some((w) => w.level === lv && w.kind === 'service-closet')).toBe(true)
      }
    })

    it(`${JSON.stringify(g)}: two extinguishers on every floor, the parkade included`, () => {
      const levels = [...new Set(p.walls.map((w) => w.level))]
      for (const lv of levels) {
        expect(fx.filter((x) => x.level === lv && x.type === 'fire-extinguisher'), `on ${lv}`).toHaveLength(2)
      }
    })

    it(`${JSON.stringify(g)}: one electrical room and one mechanical room, in the parkade`, () => {
      expect(levelsOf('Electrical room')).toHaveLength(1)
      expect(levelsOf('Mechanical room')).toHaveLength(1)
      const lv = levelsOf('Electrical room')[0]
      expect(suiteLevels).not.toContain(lv)
      expect(p.walls.filter((w) => w.level === lv && w.kind === 'service-room').length).toBeGreaterThanOrEqual(3)
      expect(fx.filter((x) => x.level === lv && x.suite === 'Electrical room').length).toBeGreaterThan(0)
      expect(fx.filter((x) => x.level === lv && x.suite === 'Mechanical room').length).toBeGreaterThan(0)
    })
  }

  it('every extinguisher and panel faces out of its wall', () => {
    const p = planApartment(base)
    for (const x of (p.fixtures ?? []).filter((f) => f.type === 'fire-extinguisher' || f.type === 'panel-box')) {
      expect(Math.hypot(x.faceX, x.faceY)).toBeCloseTo(1)
    }
  })
})
