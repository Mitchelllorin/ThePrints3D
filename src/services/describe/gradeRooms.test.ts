import { describe, it, expect } from 'vitest'
import { planApartment, APT_STOREY_M, APT_CEILING_M, type ApartmentProgram } from './apartmentPlan'
import { parseDescription } from './parseDescription'
import { toBuild } from './describePlan'

// Mitchell, 14 Dec 2026, yes to what the City of Vancouver housing guidelines
// ask for: a garbage / recycling room and a bike room at grade, and 9'-8"
// floor to floor (the stair windows stay as they are).
const FT = 304.8
const base: ApartmentProgram = { woodStoreys: 4, podium: true, suitesPerFloor: 8, suiteRooms: true, shellThicknessMm: 5.5 * 25.4 }
const cases: Array<[string, Partial<ApartmentProgram>]> = [
  ['concrete podium', { podium: true, parkadeLevels: 1 }],
  ['steel', { ground: 'steel', parkadeLevels: 1 }],
  ['wood', { podium: false }],
]

describe('the rooms at grade', () => {
  for (const [name, g] of cases) {
    const p = planApartment({ ...base, ...g })
    it(`has one garbage room and one bike room, both at grade (${name})`, () => {
      expect(p.rooms.filter((r) => r.name === 'Garbage / recycling').map((r) => r.level)).toEqual([0])
      expect(p.rooms.filter((r) => r.name === 'Bike room').map((r) => r.level)).toEqual([0])
    })
    it(`opens the garbage room through the front wall for pickup (${name})`, () => {
      const d = p.openings.find((o) => o.label === 'Garbage room door (outside, pickup)')!
      expect(d.level).toBe(0)
      expect(d.exterior).toBe(true)
      expect(d.y).toBe(0)
      expect(d.x).toBeGreaterThan(p.widthMm - 20 * FT)
    })
    it(`puts the bike room on the lobby's side, the west end (${name})`, () => {
      const r = p.rooms.find((x) => x.name === 'Bike room')!
      expect(r.x2).toBeLessThanOrEqual(34 * FT + 1)
      expect(p.openings.some((o) => o.label === 'Bike room door' && o.level === 0)).toBe(true)
    })
  }
  it('walls the podium rooms in block, clear of the stalls', () => {
    const p = planApartment({ ...base, podium: true, parkadeLevels: 1 })
    // Service rooms 3, the garbage room 2, the bike room 2 (behind the lobby,
    // its other two sides the end wall and the lobby's separation).
    expect(p.walls.filter((w) => w.level === 0 && w.kind === 'service-room').length).toBe(3 + 2 + 2)
  })
})

describe('9\'-8" floor to floor', () => {
  it('frames a described apartment at a ceiling that makes 9\'-8" with the floor over it', () => {
    expect(APT_STOREY_M * 1000).toBeCloseTo((9 * 12 + 8) * 25.4, -1)
    const b = toBuild(parseDescription('4 storey apartment building'))
    expect(b.config.ceilingHeightM).toBe(APT_CEILING_M)
    expect(APT_CEILING_M).toBeGreaterThanOrEqual(2.438) // 8' clear at the least
  })
  it('keeps a wall height that was given', () => {
    const b = toBuild(parseDescription('4 storey apartment building, 8 ft walls'))
    expect(b.config.ceilingHeightM).toBeCloseTo(2.4384, 3)
  })
})
