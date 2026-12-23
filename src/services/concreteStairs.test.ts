import { describe, it, expect } from 'vitest'
import { concreteFlightProfile, stairMaterialForFloor, solveStair, stairConcreteM3, stairMaterialOf, STAIR_LANDING_M, STAIR_WAIST_M } from './stairs'
import { computeTakeoff } from './takeoff'

// Mitchell, 15 Dec 2026: exit stairs are poured in the parkade and on a podium
// or steel stud floor, and wood on the wood floors.
const exit = solveStair({ totalRiseM: 2.946, shape: 'switchback', treadM: 0.28, widthM: 1.1176 })

describe('concrete stairs', () => {
  it('steps up the solved risers and treads to one riser under the landing', () => {
    const [n] = exit.flightRisers
    const p = concreteFlightProfile(n, exit.riserM, exit.treadM)
    expect(Math.max(...p.map(([x]) => x))).toBeCloseTo((n - 1) * exit.treadM)
    expect(Math.max(...p.map(([, y]) => y))).toBeCloseTo((n - 1) * exit.riserM)
    expect(Math.min(...p.map(([, y]) => y))).toBe(0)
  })
  it('is one waist thick under the steps, square to the slope', () => {
    const [n] = exit.flightRisers
    const p = concreteFlightProfile(n, exit.riserM, exit.treadM)
    const [a, b] = p.slice(-2) // the underside, top end then bottom end
    const len = Math.hypot(a[0] - b[0], a[1] - b[1])
    expect((a[1] - b[1]) / (a[0] - b[0])).toBeCloseTo(exit.riserM / exit.treadM)
    // From the inside corner of a step to that line.
    const c = [2 * exit.treadM, 2 * exit.riserM]
    const d = Math.abs((a[0] - b[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (a[1] - b[1])) / len
    expect(d).toBeCloseTo(STAIR_WAIST_M)
  })
  it('springs from the bottom of the landing slab', () => {
    const p = concreteFlightProfile(exit.flightRisers[1], exit.riserM, exit.treadM, STAIR_LANDING_M)
    expect(Math.min(...p.map(([, y]) => y))).toBeCloseTo(-STAIR_LANDING_M)
  })
  it('never folds back on itself on a short flight', () => {
    expect(concreteFlightProfile(1, 0.18, 0.28)).toEqual([])
    for (const n of [2, 3]) for (const [x, y] of concreteFlightProfile(n, 0.18, 0.28)) {
      expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0)
    }
  })
  it('follows the floor above grade and is concrete below it', () => {
    const wall = (level: number, framingType: string, wallRole = 'exterior-bearing') => ({ level, framingType, wallRole })
    const walls = [wall(0, 'steel-6'), wall(0, 'concrete', 'interior-bearing'), wall(0, 'concrete', 'interior-bearing'), wall(1, 'wood-2x8'), wall(2, 'concrete')]
    expect([-1, 0, 1, 2, 3].map((lv) => stairMaterialForFloor(walls, lv))).toEqual(['concrete', 'concrete', 'wood', 'concrete', 'wood'])
  })
  it('reads a stair saved without a material, and keeps one that was picked', () => {
    expect(stairMaterialOf({ level: -1 })).toBe('concrete')
    expect(stairMaterialOf({ level: 2 })).toBe('wood')
    expect(stairMaterialOf({ level: 2, stairMaterial: 'concrete' })).toBe('concrete')
  })
  it('orders a steel stair as steel', () => {
    const s = computeTakeoff({
      scaleMmPerPx: 10, wallHeightM: 2.626, walls: [{ x1: 0, y1: 0, x2: 100, y2: 0, thickness: 14, source: 'user' } as never],
      plumbing: [], electrical: [], hvac: [], floors: [], roof: [],
      placedObjects: [{ type: 'stairs', subtype: 'Switchback', widthM: 2.28, stairMaterial: 'steel', stairWidthM: 1.1176, treadM: 0.28 }],
    }).find((x) => x.title === 'Stairs')!
    expect(s.items.map((i) => i.key)).toEqual(['__steelSteps', '__steelStringers', '__steelLandings', '__steelHandrail'])
  })
  it('orders concrete for them and no stringers', () => {
    const s = computeTakeoff({
      scaleMmPerPx: 10, wallHeightM: 2.626, walls: [{ x1: 0, y1: 0, x2: 100, y2: 0, thickness: 14, source: 'user' } as never],
      plumbing: [], electrical: [], hvac: [], floors: [], roof: [],
      placedObjects: [{ type: 'stairs', subtype: 'Switchback', widthM: 2.28, stairMaterial: 'concrete', stairWidthM: 1.1176, treadM: 0.28 }],
    }).find((x) => x.title === 'Stairs')!
    expect(s.items.map((i) => i.key)).toEqual(['__castSteps', '__castStairs', '__castHandrail'])
    const yd = stairConcreteM3(exit) * 1.308 * 1.05
    expect(s.items[1].quantity).toBeCloseTo(yd, 0)
    expect(yd).toBeGreaterThan(1); expect(yd).toBeLessThan(5)
  })
})
