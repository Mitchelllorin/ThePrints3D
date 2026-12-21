import { describe, expect, it } from 'vitest'
import { planHouse, targetAreaSqft } from './housePlan'
import { parseDescription } from './parseDescription'
import { answerQuestion, nextQuestion, summarize, toBuild } from './describePlan'

const FT = 304.8
const T = 5.5 * 25.4

describe('planHouse', () => {
  it('a two storey, three bedroom house with a 2-car garage is a whole house', () => {
    const p = planHouse({ storeys: 2, bedrooms: 3, garageCars: 2, garageSide: 'left', shellThicknessMm: T })
    expect(p.shellOnly).toBe(false)
    const names = p.rooms.map((r) => `${r.level}:${r.name}`)
    expect(names).toEqual(expect.arrayContaining([
      '0:Foyer', '0:Living', '0:Kitchen / dining', '0:Powder room', '0:Mudroom / laundry', '0:Garage',
      '1:Bedroom 2', '1:Bedroom 3', '1:Primary bedroom', '1:Bath', '1:Ensuite',
    ]))
    // Every bedroom gets a door and a window.
    for (const room of p.rooms.filter((r) => /Bedroom|bedroom/.test(r.name))) {
      expect(p.openings.some((o) => o.type === 'door' && o.label === room.name)).toBe(true)
      expect(p.openings.some((o) => o.type === 'window' && o.label === room.name)).toBe(true)
    }
    expect(p.openings.filter((o) => o.subtype === 'Garage')).toHaveLength(1)
    expect(p.openings.some((o) => o.label === 'Front door')).toBe(true)
    expect(p.openings.some((o) => o.label === 'Door to garage')).toBe(true)
    expect(p.openings.some((o) => o.type === 'stairs')).toBe(true)
    // The storey above has its own four outside walls.
    expect(p.walls.filter((w) => w.kind === 'upper-shell')).toHaveLength(4)
    expect(p.walls.filter((w) => w.kind === 'firewall')).toHaveLength(1)
    // Garage on the left as you face the front: the sheet's right.
    expect(p.garage?.attach.side).toBe('right')
    expect(p.garageRect!.x1).toBeCloseTo(p.widthMm)
  })

  it('sizes the house from the bedrooms', () => {
    const p = planHouse({ storeys: 1, bedrooms: 3, garageCars: 0, garageSide: 'left', shellThicknessMm: T })
    const sqft = (p.widthMm * p.depthMm) / (FT * FT)
    expect(sqft).toBeGreaterThanOrEqual(targetAreaSqft(3) * 0.95)
    expect(p.rooms.filter((r) => /edroom/.test(r.name))).toHaveLength(3)
  })

  it('every opening sits inside the building and every inside wall ends on the shell', () => {
    for (const storeys of [1, 2] as const) {
      for (const bedrooms of [1, 2, 3, 4, 5]) {
        const p = planHouse({ storeys, bedrooms, garageCars: 2, garageSide: 'right', shellThicknessMm: T })
        expect(p.shellOnly).toBe(false)
        expect(p.rooms.filter((r) => /edroom/.test(r.name))).toHaveLength(bedrooms)
        for (const w of p.walls.filter((x) => x.kind === 'interior')) {
          for (const v of [w.x1, w.x2]) expect(v).toBeGreaterThanOrEqual(T / 2 - 1)
          for (const v of [w.x1, w.x2]) expect(v).toBeLessThanOrEqual(p.widthMm - T / 2 + 1)
          for (const v of [w.y1, w.y2]) expect(v).toBeGreaterThanOrEqual(T / 2 - 1)
          for (const v of [w.y1, w.y2]) expect(v).toBeLessThanOrEqual(p.depthMm - T / 2 + 1)
        }
      }
    }
  })

  it('a footprint too small for rooms is a shell with a front door, and says so', () => {
    const p = planHouse({ storeys: 1, bedrooms: 3, garageCars: 0, garageSide: 'left', footprint: { widthMm: 16 * FT, depthMm: 16 * FT }, shellThicknessMm: T })
    expect(p.shellOnly).toBe(true)
    expect(p.walls).toHaveLength(0)
    expect(p.openings.map((o) => o.label)).toEqual(['Front door'])
    expect(p.summary.join(' ')).toMatch(/Too small/)
  })
})

describe('Describe it, a house', () => {
  it('asks the house questions first, suggests a size, and builds the plan', () => {
    let s = parseDescription('two-story three bedroom house with the garage')
    const keys = summarize(s).map((i) => i.key)
    // The house style row is first, never asked: a style can be picked from it.
    expect(keys.slice(0, 9)).toEqual(['style', 'storeys', 'bedrooms', 'garage', 'front-wall', 'entry', 'shear-ties', 'footprint', 'walls'])
    expect(keys).toContain('layout')
    for (let i = 0; i < 20; i++) {
      const q = nextQuestion(s)
      if (!q) break
      if (q.id === 'footprint') expect(q.suggested).toMatch(/^\d+ x \d+$/)
      s = answerQuestion(s, q.id, q.suggested)
    }
    expect(nextQuestion(s)).toBeNull()
    const b = toBuild(s)
    expect(b.house?.storeys).toBe(2)
    expect(b.drawn.wings).toHaveLength(1)
    expect(b.house!.plan.openings.length).toBeGreaterThan(20)
    expect(b.roof).toEqual({ element: 'Gable', pitch: '6:12' })
  })

  it('"Outside walls only" keeps the storeys, the garage and the front door', () => {
    let s = parseDescription('2 storey 3 bedroom house with a 2 car garage on the left, 36 x 28, 8 ft walls, 2x6 at 16, joists, 6/12 gable, covered front porch')
    s = answerQuestion(s, 'layout', 'shell')
    s = answerQuestion(s, 'dig', 'basement')
    expect(nextQuestion(s)).toBeNull()
    const p = toBuild(s).house!.plan
    expect(p.walls.some((w) => w.kind === 'interior')).toBe(false)
    expect(p.walls.filter((w) => w.kind === 'upper-shell')).toHaveLength(4)
    expect(p.openings.map((o) => o.label).sort()).toEqual(['Front door', 'Garage side door', 'Overhead door'])
    // The porch stays: it is what says which wall is the front.
    expect(p.entry?.kind).toBe('porch')
  })
})

// ─── A front and a back (Mitchell, 16 Dec 2026: the only door that read was the
// patio slider, so the house had no front). ─────────────────────────────────

const house = (over: Partial<Parameters<typeof planHouse>[0]> = {}) =>
  planHouse({ storeys: 1, bedrooms: 3, garageCars: 2, garageSide: 'right', shellThicknessMm: T, ...over })
const door = (p: ReturnType<typeof planHouse>, label: string) => p.openings.find((o) => o.label === label)!

describe('the front entry', () => {
  it('puts a covered porch outside the front door by default, on the street side', () => {
    for (const storeys of [1, 2] as const) {
      const p = house({ storeys })
      const front = door(p, 'Front door')
      expect(p.entry?.kind).toBe('porch')
      // Outside the front wall (y = 0 is the front's outside face), steps out to the street.
      expect(p.entry!.y + p.entry!.depthMm / 2).toBeCloseTo(0)
      expect(p.entry!.out).toEqual({ x: 0, y: -1 })
      // Centred on the door, and within the house's front: never across the garage.
      expect(Math.abs(p.entry!.x - front.x)).toBeLessThan(1)
      expect(p.entry!.x - p.entry!.widthMm / 2).toBeGreaterThanOrEqual(0)
      expect(p.entry!.x + p.entry!.widthMm / 2).toBeLessThanOrEqual(p.widthMm)
      expect(p.entry!.widthMm).toBeCloseTo(8 * FT)
      expect(p.summary.join(' ')).toMatch(/Covered front porch/)
    }
  })

  it('a stoop is a 4 x 4 landing and its steps; door only is nothing', () => {
    const stoop = house({ entry: 'stoop' }).entry!
    expect(stoop.kind).toBe('stoop')
    expect(stoop.widthMm).toBeCloseTo(4 * FT)
    // The landing is at least 1100 long (BCBC 9.8.6.3), the tread past it.
    expect(stoop.depthMm - 280).toBeGreaterThanOrEqual(1100)
    expect(house({ entry: 'door' }).entry).toBeUndefined()
  })

  it('goes with the door when the garage side turns the plan round', () => {
    const p = house({ garageSide: 'left' })
    expect(Math.abs(p.entry!.x - door(p, 'Front door').x)).toBeLessThan(1)
    expect(p.entry!.x + p.entry!.widthMm / 2).toBeLessThanOrEqual(p.widthMm)
  })

  it('the patio door is on the back wall and the front door on the front', () => {
    for (const frontWall of ['long', 'narrow'] as const) {
      for (const storeys of [1, 2] as const) {
        const p = house({ storeys, frontWall })
        expect(door(p, 'Front door').y).toBeLessThan(T)
        expect(door(p, 'Patio door').y).toBeGreaterThan(p.depthMm - T)
      }
    }
  })
})

describe('the front on the narrow end', () => {
  it('a one storey: living across the front, kitchen and patio across the back, rooms off a hall', () => {
    const p = house({ frontWall: 'narrow' })
    expect(p.frontWall).toBe('narrow')
    expect(p.narrowPlan).toBe(true)
    expect(p.shellOnly).toBe(false)
    expect(p.widthMm).toBeLessThan(p.depthMm)
    const living = p.rooms.find((r) => r.name === 'Living')!
    const kitchen = p.rooms.find((r) => r.name === 'Kitchen / dining')!
    expect(living.y1).toBe(0)
    expect(living.x2 - living.x1).toBeCloseTo(p.widthMm)
    expect(kitchen.y2).toBeCloseTo(p.depthMm)
    expect(kitchen.x2 - kitchen.x1).toBeCloseTo(p.widthMm)
    expect(p.rooms.filter((r) => /Bedroom|bedroom/.test(r.name))).toHaveLength(3)
    expect(p.summary.join(' ')).toMatch(/narrow end/)
  })

  it('every bedroom gets a door and an egress window, and no window looks into the garage', () => {
    for (const storeys of [1, 2] as const) {
      for (const beds of [1, 2, 3, 4]) {
        for (const garageSide of ['left', 'right'] as const) {
          const p = house({ storeys, bedrooms: beds, frontWall: 'narrow', garageSide })
          for (const r of p.rooms.filter((r) => /Bedroom|bedroom/.test(r.name))) {
            expect(p.openings.some((o) => o.type === 'door' && o.label === r.name && o.level === r.level), `${r.name} door`).toBe(true)
            expect(p.openings.some((o) => o.type === 'window' && o.label === r.name && o.level === r.level), `${r.name} window`).toBe(true)
          }
          const g = p.garageRect!
          const wallX = g.x1 < 0 ? 0 : p.widthMm
          for (const w of p.openings.filter((o) => o.type === 'window' && o.level === 0 && o.along === 'y' && Math.abs(o.x - wallX) < T)) {
            expect(w.y + w.widthMm / 2 <= g.y1 || w.y - w.widthMm / 2 >= g.y2, `${w.label} window clear of the garage`).toBe(true)
          }
          // The door into the house is inside the garage's run.
          const into = door(p, 'Door to garage')
          expect(into.y).toBeGreaterThan(g.y1)
          expect(into.y).toBeLessThan(g.y2)
        }
      }
    }
  })

  it('a two storey: stairs by the hall, bedrooms up, the primary at the back', () => {
    const p = house({ storeys: 2, frontWall: 'narrow' })
    expect(p.openings.some((o) => o.type === 'stairs')).toBe(true)
    const names = p.rooms.map((r) => `${r.level}:${r.name}`)
    expect(names).toEqual(expect.arrayContaining(['0:Living', '0:Kitchen / dining', '0:Powder room', '0:Mudroom / laundry', '1:Bedroom 2', '1:Bedroom 3', '1:Bath', '1:Primary bedroom', '1:Ensuite']))
    const primary = p.rooms.find((r) => r.name === 'Primary bedroom')!
    expect(primary.y2).toBeCloseTo(p.depthMm)
    // The bath upstairs stacks over the wet rooms below.
    const bath = p.rooms.find((r) => r.name === 'Bath')!
    const laundry = p.rooms.find((r) => r.name === 'Mudroom / laundry')!
    expect(bath.y1).toBeCloseTo(laundry.y1)
  })

  it('a footprint given narrow side first is a narrow-front house', () => {
    const p = house({ storeys: 2, garageCars: 0, footprint: { widthMm: 28 * FT, depthMm: 56 * FT } })
    expect(p.narrowPlan).toBe(true)
    expect(p.shellOnly).toBe(false)
    expect(door(p, 'Patio door').y).toBeGreaterThan(55 * FT)
  })

  it('a narrow footprint too small for the hall keeps the rows plan, front still on the narrow end', () => {
    const p = house({ footprint: { widthMm: 20 * FT, depthMm: 30 * FT } })
    expect(p.narrowPlan).toBe(false)
    expect(p.frontWall).toBe('narrow')
    expect(p.summary.join(' ')).toMatch(/Front door on the narrow end/)
    expect(p.summary.join(' ')).not.toMatch(/living across the front/)
  })
})
