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
    expect(keys.slice(0, 6)).toEqual(['style', 'storeys', 'bedrooms', 'garage', 'footprint', 'walls'])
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
    let s = parseDescription('2 storey 3 bedroom house with a 2 car garage on the left, 36 x 28, 8 ft walls, 2x6 at 16, joists, 6/12 gable')
    s = answerQuestion(s, 'layout', 'shell')
    s = answerQuestion(s, 'dig', 'basement')
    expect(nextQuestion(s)).toBeNull()
    const p = toBuild(s).house!.plan
    expect(p.walls.some((w) => w.kind === 'interior')).toBe(false)
    expect(p.walls.filter((w) => w.kind === 'upper-shell')).toHaveLength(4)
    expect(p.openings.map((o) => o.label).sort()).toEqual(['Front door', 'Garage side door', 'Overhead door'])
  })
})
