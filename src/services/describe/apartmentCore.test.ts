import { describe, it, expect } from 'vitest'
import { planApartment, type ApartmentProgram } from './apartmentPlan'

// Mitchell, 14 Dec 2026: the elevator shaft is in the centre and everything is
// built around it; the stairwells are concrete from the parkade up, one at each
// end, opposite each other.
const FT = 304.8
const base: ApartmentProgram = { woodStoreys: 4, podium: true, suitesPerFloor: 8, suiteRooms: true, shellThicknessMm: 5.5 * 25.4 }
const grounds: Array<Partial<ApartmentProgram>> = [
  { podium: true, parkadeLevels: 1 },
  { ground: 'steel', parkadeLevels: 2 },
  { podium: false },
]

describe('the core and the exit stairs', () => {
  for (const g of grounds) {
    const name = g.ground ?? (g.podium ? 'concrete podium' : 'wood')
    const p = planApartment({ ...base, ...g })
    const W = p.widthMm

    it(`puts the elevator in the middle on every level (${name})`, () => {
      const lifts = p.openings.filter((o) => o.type === 'elevator')
      expect(lifts.length).toBe(p.levels + p.belowGrade)
      for (const l of lifts) expect(Math.abs(l.x - W / 2)).toBeLessThan(W * 0.1)
    })

    // Mitchell, 14 Dec 2026: the stairs go the same way as the hallway that
    // leads to them, so a stair sits at each end in the corridor's line.
    const corridorY = (28 * FT + 34 * FT) / 2
    it(`puts one stair at each end, in the corridor's line (${name})`, () => {
      for (let lv = -p.belowGrade; lv < p.levels - 1; lv++) {
        const st = p.openings.filter((o) => o.type === 'stairs' && o.level === lv)
        expect(st).toHaveLength(2)
        const [west, east] = [...st].sort((a, b) => a.x - b.x)
        expect(west.x).toBeLessThan(16 * FT)
        expect(east.x).toBeGreaterThan(W - 16 * FT)
        for (const s of st) expect(s.y).toBeCloseTo(corridorY, 0)
      }
    })

    it(`walls both stair shafts on every level (${name})`, () => {
      for (let lv = -p.belowGrade; lv < p.levels; lv++) {
        const cores = p.walls.filter((w) => w.level === lv && w.kind === 'stair-core')
        // Each shaft: its two long walls either side of the corridor's line and the wall with the door in it.
        for (const inner of [16 * FT, W - 16 * FT]) {
          expect(cores.some((w) => w.x1 === inner && w.x2 === inner), `level ${lv}`).toBe(true)
        }
        expect(cores.filter((w) => w.y1 === w.y2 && Math.abs(w.y1 - corridorY) < 6 * FT), `level ${lv}`).toHaveLength(4)
      }
      // Framed in steel only on a steel ground floor.
      expect(p.walls.filter((w) => w.kind === 'stair-core').every((w) => !!w.steel === (w.level === 0 && p.ground === 'steel'))).toBe(true)
    })

    it(`keeps every gate and door clear of the stair shafts (${name})`, () => {
      const gates = p.openings.filter((o) => o.label === 'Parkade gate')
      for (const gt of gates) {
        expect(gt.y - gt.widthMm / 2).toBeGreaterThan(corridorY + 4.5 * FT) // past the east stair
        expect(gt.x).toBeGreaterThan(W - 1000)                        // in the east wall
      }
      // A suite separation never runs along a stair shaft's own wall.
      const cores = p.walls.filter((w) => w.kind === 'stair-core')
      const seps = p.walls.filter((w) => w.kind === 'suite-separation')
      for (const c of cores) {
        if (c.x1 !== c.x2) continue
        const lo = Math.min(c.y1, c.y2), hi = Math.max(c.y1, c.y2)
        for (const sp of seps) {
          if (sp.level !== c.level || sp.x1 !== c.x1 || sp.x2 !== c.x2) continue
          const a = Math.min(sp.y1, sp.y2), b = Math.max(sp.y1, sp.y2)
          expect(Math.min(b, hi) - Math.max(a, lo)).toBeLessThanOrEqual(1)
        }
      }
    })
  }

  it('makes the shaped buildings\' stair shafts concrete on every storey too', () => {
    const p = planApartment({ ...base, suitesPerFloor: 12, shape: 'L', parkadeLevels: 1 })
    for (let lv = -1; lv < p.levels; lv++) {
      expect(p.walls.filter((w) => w.level === lv && w.kind === 'stair-core').length, `level ${lv}`).toBeGreaterThanOrEqual(4)
    }
  })
})
