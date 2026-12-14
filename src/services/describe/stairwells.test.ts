import { describe, it, expect } from 'vitest'
import { planApartment, APT_STOREY_M, APT_CEILING_M, type ApartmentProgram } from './apartmentPlan'
import { solveStair } from '../stairs'

// Mitchell, 14 Dec 2026: "they usually go the same direction as the hallway
// that leads to them ... each floor is two sets of stairs and a landing at that
// landing is the window ... the big sprinkler stack that goes through from top
// to bottom ... is usually located right at that middle landing each floor".
const FT = 304.8
const base: ApartmentProgram = { woodStoreys: 4, podium: true, suitesPerFloor: 8, suiteRooms: true, shellThicknessMm: 5.5 * 25.4 }
const grounds: Array<Partial<ApartmentProgram>> = [
  { podium: true, parkadeLevels: 1 },
  { ground: 'steel', parkadeLevels: 2 },
  { podium: false },
]
const corridorY = (28 * FT + 34 * FT) / 2

describe('the exit stairwells', () => {
  for (const g of grounds) {
    const name = g.ground ?? (g.podium ? 'concrete podium' : 'wood')
    const p = planApartment({ ...base, ...g })
    const W = p.widthMm
    const stairs = p.openings.filter((o) => o.type === 'stairs')
    const sideOf = (x: number) => (x < W / 2 ? 'west' : 'east')
    const endOf = (x: number) => (x < W / 2 ? 0 : W)

    it(`runs the flights the way the corridor runs, doubling back at the end wall (${name})`, () => {
      expect(stairs.length).toBe(2 * (p.levels - 1 + p.belowGrade))
      for (const st of stairs) {
        expect(st.subtype).toBe('Switchback')
        expect(st.along).toBe('x')
        // The first flight climbs toward the end wall, along the corridor's line.
        expect(st.faceTo!.y).toBeCloseTo(st.y)
        expect(Math.abs(st.faceTo!.x - endOf(st.x))).toBeLessThan(200)
        expect(st.flightWidthMm).toBeGreaterThanOrEqual(1100) // BCBC exit stair width
        expect(st.treadMm).toBeGreaterThanOrEqual(280)        // BCBC exit stair run
      }
    })

    it(`goes in from the end of the corridor, straight on (${name})`, () => {
      const doors = p.openings.filter((o) => /^Exit stair door \((west|east)(, parkade|, P\d)?\)$/.test(o.label))
      expect(doors.length).toBe(2 * (p.levels + p.belowGrade))
      for (const d of doors) {
        expect(d.along).toBe('y')
        expect(d.y).toBeCloseTo(corridorY)
        // It swings into the stair, the way out.
        expect(Math.abs(d.swingInto!.x - endOf(d.x))).toBeLessThan(Math.abs(d.x - endOf(d.x)))
      }
    })

    it(`fits both flights, the mid landing and the floor landing in the shaft (${name})`, () => {
      const sol = solveStair({ totalRiseM: APT_STOREY_M, shape: 'switchback', treadM: 0.28, widthM: 44 * 25.4 / 1000 })
      for (const st of stairs) {
        const inner = st.x < W / 2 ? 16 * FT : W - 16 * FT
        const nearEnd = Math.abs(st.x - endOf(st.x)) + st.runMm! / 2
        expect(st.runMm! / 1000).toBeCloseTo(sol.footprint.lengthM, 2)
        // From the near end of the flights to the door wall's inside face: the floor landing.
        expect(Math.abs(inner - endOf(st.x)) - 100 - nearEnd).toBeGreaterThanOrEqual(st.flightWidthMm!)
        expect(st.widthMm).toBeLessThan(9 * FT - 200)
      }
    })

    it(`puts a window in the end wall at the mid landing of every flight above grade (${name})`, () => {
      const above = stairs.filter((st) => st.level >= 0)
      for (const st of above) {
        const w = p.openings.find((o) => o.type === 'window' && o.level === st.level && o.label === `Stair landing window (${sideOf(st.x)})`)
        expect(w, `${sideOf(st.x)} on ${st.level}`).toBeTruthy()
        expect(w!.y).toBeCloseTo(st.y)
        expect(Math.abs(w!.x - endOf(st.x))).toBeLessThan(200)
        // Over the mid landing, half a storey up, and under the ceiling.
        expect(w!.sillM!).toBeGreaterThan(APT_STOREY_M / 2)
        expect(w!.sillM! + w!.heightMm / 1000).toBeLessThan(APT_CEILING_M)
      }
      // None below grade.
      expect(p.openings.some((o) => o.type === 'window' && o.level < 0)).toBe(false)
    })

    it(`stacks a standpipe at the mid landing on every level, bottom to top (${name})`, () => {
      const pipes = (p.fixtures ?? []).filter((x) => x.type === 'standpipe')
      for (const side of ['west', 'east']) {
        const mine = pipes.filter((x) => x.label.startsWith(`Standpipe (${side},`))
        expect(mine.map((x) => x.level).sort((a, b) => a - b)).toEqual(
          Array.from({ length: p.levels + p.belowGrade }, (_, i) => i - p.belowGrade))
        // One riser: the same spot on every level.
        for (const x of mine) {
          expect(x.x).toBeCloseTo(mine[0].x)
          expect(x.y).toBeCloseTo(mine[0].y)
        }
        // On the mid landing, in its corner: inside the shaft, against the end wall, its valve facing the landing.
        const st = stairs.find((o) => sideOf(o.x) === side)!
        expect(Math.abs(mine[0].x - endOf(st.x))).toBeLessThan(400)
        expect(Math.abs(mine[0].y - st.y) + mine[0].dMm / 2).toBeLessThan(4.5 * FT - 100)
        expect(mine[0].faceX).toBe(side === 'west' ? 1 : -1)
      }
    })

    it(`lets each stair out to the outside at grade through an exit passage (${name})`, () => {
      const grade = 0 // the podium, the steel ground floor or the wood ground floor: all at grade
      for (const side of ['west', 'east']) {
        expect(p.rooms.some((r) => r.name === `Exit passage (${side})` && r.level === grade)).toBe(true)
        const out = p.openings.find((o) => o.label === `Exit door (${side})`)!
        expect(out.level).toBe(grade)
        expect(out.exterior).toBe(true)
        expect(p.openings.some((o) => o.label === `Exit stair door (${side}, to exit passage)` && o.level === grade)).toBe(true)
      }
    })
  }

  it('reaches every room in the end bays from the corridor', () => {
    const p = planApartment({ ...base, podium: false })
    for (const name of ['Lobby', 'Bike room', 'Storage (east)', 'Garbage / recycling']) {
      expect(p.rooms.some((r) => r.name === name && r.level === 0), name).toBe(true)
    }
    for (const label of ['Lobby door', 'Bike room door', 'Storage door (east)', 'Garbage room door']) {
      expect(p.openings.some((o) => o.label === label && o.level === 0), label).toBe(true)
    }
    // Storage above grade, where the garbage and bike rooms are at grade.
    for (const name of ['Storage (west)', 'Storage (east, front)']) {
      expect(p.rooms.some((r) => r.name === name && r.level === 1), name).toBe(true)
      expect(p.rooms.some((r) => r.name === name && r.level === 0), name).toBe(false)
    }
  })
})
