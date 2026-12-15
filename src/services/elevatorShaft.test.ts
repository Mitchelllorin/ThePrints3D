import { describe, it, expect } from 'vitest'
import { shaftParts, elevatorStops, HOISTWAY, HOISTWAY_OUTSIDE_M } from './elevatorShaft'

const storeyM = 3.05
const mid = shaftParts({ w: HOISTWAY_OUTSIDE_M.w, d: HOISTWAY_OUTSIDE_M.d, storeyM, bottom: false, top: false })
const bottom = shaftParts({ w: HOISTWAY_OUTSIDE_M.w, d: HOISTWAY_OUTSIDE_M.d, storeyM, bottom: true, top: false })
const top = shaftParts({ w: HOISTWAY_OUTSIDE_M.w, d: HOISTWAY_OUTSIDE_M.d, storeyM, bottom: false, top: true })
const has = (ps: typeof mid, re: RegExp) => ps.some((p) => re.test(p.label))

describe('elevator shaft', () => {
  it('is 8" grouted block round an 8\'-4" x 7\'-10" hoistway', () => {
    expect(HOISTWAY_OUTSIDE_M.w).toBeCloseTo(HOISTWAY.clearW + 2 * HOISTWAY.wallT)
    expect(has(mid, /concrete block, grouted/)).toBe(true)
    expect(has(mid, /Bond beam/)).toBe(true)
  })

  it('has #5 bars up the cells about 16" apart and round the bond beam', () => {
    const bars = mid.filter((p) => p.rebar && /grouted cell/.test(p.label))
    // Perimeter of the wall centreline over 16", less the door.
    const per = 2 * (HOISTWAY_OUTSIDE_M.w + HOISTWAY_OUTSIDE_M.d - 2 * HOISTWAY.wallT)
    expect(bars.length).toBeGreaterThan((per - HOISTWAY.doorW) / HOISTWAY.rebarOcM - 4)
    expect(mid.filter((p) => /bond beam bar/.test(p.label)).length).toBe(8)
  })

  it('carries the block over the door on steel lintels, with a sill angle and rail brackets', () => {
    expect(has(mid, /lintel angle/)).toBe(true)
    expect(has(mid, /sill angle/)).toBe(true)
    expect(mid.filter((p) => /Rail bracket/.test(p.label)).length).toBeGreaterThanOrEqual(8)
    expect(mid.filter((p) => /guide rail|Counterweight rail/.test(p.label))).toHaveLength(4)
  })

  it('puts the pit and the car at the bottom landing only', () => {
    expect(has(mid, /Pit|Car wall/)).toBe(false)
    expect(has(bottom, /Pit slab/)).toBe(true)
    expect(has(bottom, /Car wall/)).toBe(true)
    const pit = bottom.find((p) => /Pit slab/.test(p.label))!
    expect(pit.pos[1]).toBeLessThan(-HOISTWAY.pitM)
  })

  it('runs the top landing up past the roof for its overhead, with the cap and machine', () => {
    const tallest = (ps: typeof mid) => Math.max(...ps.map((p) => p.pos[1] + p.size[1] / 2))
    expect(tallest(mid)).toBeCloseTo(storeyM, 2)
    expect(tallest(top)).toBeGreaterThan(HOISTWAY.overheadM)
    expect(has(top, /Traction machine/)).toBe(true)
    expect(has(top, /Counterweight$/)).toBe(true)
  })

  it('keeps every part inside its footprint', () => {
    // The mat footing under the pit runs a foot past the walls, below the parkade floor.
    for (const p of [...mid, ...bottom, ...top].filter((q) => !/footing/.test(q.label))) {
      expect(Math.abs(p.pos[0]) + p.size[0] / 2, p.label).toBeLessThanOrEqual(HOISTWAY_OUTSIDE_M.w / 2 + 0.11)
      expect(Math.abs(p.pos[2]) + p.size[2] / 2, p.label).toBeLessThanOrEqual(HOISTWAY_OUTSIDE_M.d / 2 + 0.11)
    }
  })

  it('knows the bottom and top landing of each stack', () => {
    const o = (id: string, level: number, x = 0) => ({ id, type: 'elevator', x, z: 0, level })
    const s = elevatorStops([o('a', 0), o('b', 1), o('c', 2), o('d', -1, 50)])
    expect(s.get('a')).toEqual({ bottom: true, top: false })
    expect(s.get('b')).toEqual({ bottom: false, top: false })
    expect(s.get('c')).toEqual({ bottom: false, top: true })
    expect(s.get('d')).toEqual({ bottom: true, top: true })
  })
})
