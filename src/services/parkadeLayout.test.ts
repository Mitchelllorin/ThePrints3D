import { describe, it, expect } from 'vitest'
import { layoutParkade, rampPieces, rampLength, parkadeLevels, PARKADE, type Box } from './parkadeLayout'

const overlaps = (a: Box, b: Box) => a.x1 < b.x2 - 1e-6 && b.x1 < a.x2 - 1e-6 && a.z1 < b.z2 - 1e-6 && b.z1 < a.z2 - 1e-6

describe('a parkade level laid out', () => {
  // A 41 m x 19 m slab, about the bar an eight-suite floor sits on.
  const plan = layoutParkade({ lenX: 41, lenZ: 19, walls: [], keepClear: [], rise: 3.1 })

  it('has columns, stalls and a drive aisle', () => {
    expect(plan.columns.length).toBeGreaterThan(5)
    expect(plan.stalls.length).toBeGreaterThan(15)
    expect(plan.aisles.length).toBe(1)
    const a = plan.aisles[0]
    expect(a.z2 - a.z1).toBeCloseTo(PARKADE.aisle)
  })

  it('stalls are 2.5 m or wider and 5.5 m deep, and none overlap', () => {
    for (const s of plan.stalls) {
      expect(s.x2 - s.x1).toBeGreaterThanOrEqual(PARKADE.stallW - 1e-6)
      expect(s.z2 - s.z1).toBeCloseTo(PARKADE.stallD)
    }
    for (let i = 0; i < plan.stalls.length; i++)
      for (let j = i + 1; j < plan.stalls.length; j++) expect(overlaps(plan.stalls[i], plan.stalls[j])).toBe(false)
  })

  it('no column stands in a stall, the aisle or the ramp', () => {
    const h = PARKADE.column / 2
    for (const c of plan.columns) {
      const b = { x1: c.x - h, z1: c.z - h, x2: c.x + h, z2: c.z + h }
      for (const s of plan.stalls) expect(overlaps(b, s)).toBe(false)
      for (const a of plan.aisles) expect(overlaps(b, a)).toBe(false)
      expect(overlaps(b, plan.ramp!.box)).toBe(false)
    }
  })

  it('the ramp climbs a whole storey, no steeper than 12%, with gentler ends', () => {
    const r = plan.ramp!
    expect(r.alongX).toBe(true)
    expect(r.box.z2 - r.box.z1).toBeCloseTo(PARKADE.rampW)
    expect(r.pieces.at(-1)!.y1).toBeCloseTo(3.1)
    for (const p of r.pieces) expect((p.y1 - p.y0) / p.len).toBeLessThanOrEqual(0.12 + 1e-9)
    expect((r.pieces[0].y1 - r.pieces[0].y0) / r.pieces[0].len).toBeCloseTo(0.06)
    for (const s of plan.stalls) expect(overlaps(s, r.box)).toBe(false)
  })

  it('grade has no ramp', () => {
    expect(layoutParkade({ lenX: 41, lenZ: 19, walls: [], keepClear: [], rise: 0 }).ramp).toBeNull()
  })

  it('keeps stalls and columns off a stair core and clear of a door', () => {
    const core = [{ x1: 10, z1: 4, x2: 16, z2: 4, t: 0.2 }, { x1: 10, z1: 4, x2: 10, z2: 9.5, t: 0.2 }, { x1: 16, z1: 4, x2: 16, z2: 9.5, t: 0.2 }]
    const p = layoutParkade({ lenX: 41, lenZ: 19, walls: core, keepClear: [{ x: -15, z: 9, r: 1.5 }], rise: 3.1 })
    expect(p.stalls.length).toBeLessThan(plan.stalls.length)
    for (const s of p.stalls) {
      expect(s.x2 > 10 - 0.1 && s.x1 < 16 + 0.1 && s.z2 > 4 - 0.1).toBe(false)
      const cx = Math.max(s.x1, Math.min(-15, s.x2)), cz = Math.max(s.z1, Math.min(9, s.z2))
      expect(Math.hypot(-15 - cx, 9 - cz)).toBeGreaterThanOrEqual(1.5)
    }
  })

  it('runs the long way on a slab deeper than it is wide', () => {
    const p = layoutParkade({ lenX: 19, lenZ: 41, walls: [], keepClear: [], rise: 3.1 })
    expect(p.ramp!.alongX).toBe(false)
    expect(p.stalls.length).toBe(plan.stalls.length)
  })

  it('a slab too narrow for a stall row gets nothing', () => {
    const p = layoutParkade({ lenX: 20, lenZ: 4, walls: [], keepClear: [], rise: 3.1 })
    expect(p.stalls).toEqual([])
    expect(p.columns).toEqual([])
  })
})

describe('the ramp', () => {
  it('is about 26 m for a 3.1 m storey at 12% with 3.66 m transitions', () => {
    expect(rampLength(3.1)).toBeGreaterThan(25)
    expect(rampLength(3.1)).toBeLessThan(30)
  })
  it('steepens to fit a short slab rather than run through the wall', () => {
    const p = rampPieces(3.1, 18)
    expect(p.reduce((s, x) => s + x.len, 0)).toBeCloseTo(18)
    expect(p.at(-1)!.y1).toBeCloseTo(3.1)
  })
})

describe('which levels are parking', () => {
  const slab = (level: number, elementType = 'Concrete Slab') => ({ id: `f${level}`, x1: 0, y1: 0, x2: 100, y2: 50, elementType, size: '', material: '', level }) as never
  const floors = [slab(-2), slab(-1), slab(0), slab(1), slab(2, 'I-Joist'), slab(1, 'Ceiling board')]
  const multi = { buildType: 'residential-multi', mfPodium: true, mfParkadeLevels: 2 }
  it('each level below grade, and the podium storey at grade on the slab over it', () => {
    const m = parkadeLevels(floors, multi)
    expect([...m.keys()].sort()).toEqual([-1, -2, 0].sort())
    expect(m.get(0)![0].level).toBe(1)
  })
  it('never a house; without a podium, only the levels below grade', () => {
    expect(parkadeLevels(floors, { ...multi, buildType: 'residential-single' }).size).toBe(0)
    expect([...parkadeLevels(floors, { ...multi, mfPodium: false }).keys()].sort()).toEqual([-1, -2])
  })
})
