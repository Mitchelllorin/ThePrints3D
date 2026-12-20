import { describe, it, expect } from 'vitest'
import { planApartment } from './apartmentPlan'
import { suiteFitOut, patioOf } from './suiteFitOut'

const FT = 304.8
const IN = 25.4
const base = { woodStoreys: 4, podium: true, suitesPerFloor: 8, suiteRooms: true, shellThicknessMm: 5.5 * 25.4 }
const frame = {
  widthMm: 24 * FT, depthMm: 28 * FT, shellHalfMm: 2.75 * IN,
  bedWMm: 12 * FT, bedDMm: 13 * FT, bathWMm: 8 * FT, bathDMm: 8 * FT,
  entryU: 24 * FT - 8 * FT - 18 * IN - 6 * IN, entryWMm: 36 * IN,
}

type Box = { u1: number; v1: number; u2: number; v2: number }
const footprint = (f: ReturnType<typeof suiteFitOut>['fixtures'][number]): Box => {
  const alongU = f.facing === 'v+' || f.facing === 'v-'
  const hu = (alongU ? f.wMm : f.dMm) / 2, hv = (alongU ? f.dMm : f.wMm) / 2
  return { u1: f.u - hu, v1: f.v - hv, u2: f.u + hu, v2: f.v + hv }
}
const overlap = (a: Box, b: Box) => Math.min(a.u2, b.u2) - Math.max(a.u1, b.u1) > 1 && Math.min(a.v2, b.v2) - Math.max(a.v1, b.v1) > 1

describe('suiteFitOut', () => {
  const f = suiteFitOut(frame)
  const get = (name: string) => f.fixtures.find((x) => x.name === name)!

  it('lays out the kitchen, the bath and the laundry the way a suite plan shows them', () => {
    for (const n of ['fridge', 'kitchen sink', 'dishwasher', 'range', 'range hood', 'bathtub', 'toilet', 'vanity', 'stacked washer/dryer']) {
      expect(f.fixtures.some((x) => x.name === n), n).toBe(true)
    }
    // Kitchen on the bedroom-side party wall, past the bedroom.
    const kitchen = f.fixtures.filter((x) => ['fridge', 'dishwasher', 'range'].includes(x.name))
    expect(kitchen.every((x) => x.facing === 'u+' && x.u < 3 * FT && x.v > frame.shellHalfMm + frame.bedDMm)).toBe(true)
    // Tub across the corridor end of the bath; toilet and vanity inside the bath.
    const inBath = (b: Box) => b.u1 >= frame.widthMm - frame.bathWMm && b.u2 <= frame.widthMm && b.v1 >= frame.depthMm - frame.bathDMm && b.v2 <= frame.depthMm
    for (const n of ['bathtub', 'toilet', 'vanity']) expect(inBath(footprint(get(n))), n).toBe(true)
  })

  it('keeps 15" to the toilet\'s centre and 21" clear in front of it', () => {
    const t = get('toilet'), tub = footprint(get('bathtub')), vanity = footprint(get('vanity'))
    expect(tub.v1 - t.v).toBeGreaterThanOrEqual(15 * IN - 1)
    expect(t.v - (frame.depthMm - frame.bathDMm)).toBeGreaterThanOrEqual(15 * IN)
    expect(footprint(t).u1 - vanity.u2).toBeGreaterThanOrEqual(21 * IN)
  })

  it('puts no two fixtures in the same place, except what hangs over a counter or from the ceiling', () => {
    const floor = f.fixtures.filter((x) => !['upper cabinet', 'range hood', 'kitchen sink'].includes(x.name)
      && x.type !== 'bulkhead' && x.type !== 'sprinkler-head')
    for (let i = 0; i < floor.length; i++) for (let j = i + 1; j < floor.length; j++) {
      expect(overlap(footprint(floor[i]), footprint(floor[j])), `${floor[i].name} / ${floor[j].name}`).toBe(false)
    }
  })

  it('closes the bedroom closet and the laundry with bifolds', () => {
    expect(f.doors.map((d) => d.name).sort()).toEqual(['bedroom closet', 'laundry closet'])
    expect(f.doors.every((d) => d.subtype === 'Bifold')).toBe(true)
    // Laundry clear of the entry door's swing.
    const laundry = f.doors.find((d) => d.name === 'laundry closet')!
    expect(laundry.u + laundry.wMm / 2).toBeLessThan(frame.entryU - frame.entryWMm / 2)
  })

  it('puts one stacked washer and dryer in the laundry closet, not a pair', () => {
    const s = get('stacked washer/dryer')
    expect(s.type).toBe('stacked-washer-dryer')
    expect(s.hMm).toBeGreaterThan(60 * IN)
    expect(f.fixtures.some((x) => x.type === 'washer' || x.type === 'dryer')).toBe(false)
  })

  it('centres the patio door on the living room and keeps the balcony inside the suite', () => {
    const p = patioOf(frame)
    expect(p.u).toBeCloseTo(18 * FT)
    expect(p.balconyU1).toBeGreaterThan(frame.bedWMm)
    expect(p.balconyU2).toBeLessThan(frame.widthMm)
  })
})

describe('planApartment fit-out', () => {
  it('gives every suite its fixtures, closets and laundry', () => {
    const p = planApartment(base)
    // The building's own fixtures (extinguishers, panels) aren't in a suite.
    const fx = (p.fixtures ?? []).filter((x) => /^Suite /.test(x.suite))
    expect(fx.filter((x) => x.type === 'toilet')).toHaveLength(32)
    expect(fx.filter((x) => x.type === 'bathtub')).toHaveLength(32)
    expect(fx.filter((x) => x.type === 'refrigerator')).toHaveLength(32)
    expect(fx.filter((x) => x.type === 'stacked-washer-dryer')).toHaveLength(32)
    expect(p.openings.filter((o) => o.subtype === 'Bifold')).toHaveLength(64)
    // Every fixture sits inside its own suite.
    for (const x of fx) {
      const room = p.rooms.find((r) => r.name === x.suite && r.level === x.level)!
      expect(x.x >= room.x1 && x.x <= room.x2 && x.y >= room.y1 && x.y <= room.y2, x.label).toBe(true)
      expect(Math.hypot(x.faceX, x.faceY)).toBeCloseTo(1)
    }
  })

  it('faces the back row the other way from the front row', () => {
    const p = planApartment(base)
    const tubs = (p.fixtures ?? []).filter((x) => x.type === 'bathtub' && x.level === 1)
    const front = tubs.filter((x) => x.y < p.depthMm / 2), back = tubs.filter((x) => x.y > p.depthMm / 2)
    expect(front.every((x) => x.faceY < -0.99)).toBe(true)
    expect(back.every((x) => x.faceY > 0.99)).toBe(true)
  })

  it('stacks a balcony off every living room from the first floor up', () => {
    const p = planApartment(base)
    expect(p.balconies).toHaveLength(8)
    expect(p.balconies!.every((b) => b.level === 1 && b.stack)).toBe(true)
    // On the outside wall's centreline.
    const s = base.shellThicknessMm / 2
    expect(p.balconies!.every((b) => Math.abs(b.y1 - s) < 1 || Math.abs(b.y1 - (p.depthMm - s)) < 1)).toBe(true)
    // No podium: none at grade, they start on level 1.
    const q = planApartment({ ...base, podium: false })
    expect(q.balconies!.every((b) => b.level === 1)).toBe(true)
    expect(q.balconies).toHaveLength(8)
  })

  it('leaves the fixtures out of open suites but keeps the patio doors and balconies', () => {
    const p = planApartment({ ...base, suiteRooms: false })
    expect((p.fixtures ?? []).filter((x) => /^Suite /.test(x.suite))).toHaveLength(0)
    // The building's own closets, panels and extinguishers stay.
    expect((p.fixtures ?? []).some((x) => x.type === 'fire-extinguisher')).toBe(true)
    expect(p.openings.filter((o) => o.subtype === 'Patio Slider')).toHaveLength(32)
    expect(p.balconies).toHaveLength(8)
  })

  it('fits out L, U and T buildings the same way', () => {
    for (const shape of ['L', 'U', 'T'] as const) {
      const p = planApartment({ ...base, shape })
      const fx = p.fixtures ?? []
      expect(fx.filter((x) => x.type === 'toilet')).toHaveLength(p.totalSuites)
      for (const x of fx) {
        // The entry canopy is outside, in no room.
        if (x.type === 'entry-canopy') continue
        const room = p.rooms.find((r) => r.name === x.suite && r.level === x.level)!
        expect(x.x >= room.x1 - 1 && x.x <= room.x2 + 1 && x.y >= room.y1 - 1 && x.y <= room.y2 + 1, `${shape} ${x.label}`).toBe(true)
      }
    }
  })
})

describe('the kitchen stub wall', () => {
  const f = suiteFitOut(frame)

  it('ends the kitchen on one line at a stub wall off the party wall', () => {
    const run = f.fixtures.filter((x) => x.u < 3 * FT && ['refrigerator', 'kitchen-counter', 'dishwasher', 'stove', 'upper-cabinet'].includes(x.type))
    const lowEnd = Math.min(...run.filter((x) => x.type !== 'upper-cabinet').map((x) => x.v - x.wMm / 2))
    const upEnd = Math.min(...run.filter((x) => x.type === 'upper-cabinet').map((x) => x.v - x.wMm / 2))
    expect(upEnd).toBeCloseTo(lowEnd)
    const stub = f.walls.find((w) => w.u1 === 0 && w.v1 === w.v2 && w.v1 < lowEnd && lowEnd - w.v1 < 4 * IN)!
    expect(stub).toBeDefined()
    // About 2' off the party wall's face, and past the countertop's front.
    const counter = run.find((x) => x.type === 'kitchen-counter')!
    expect(stub.u2).toBeGreaterThan(counter.u + counter.dMm / 2)
    expect(stub.u2 - 4 * IN).toBeGreaterThan(23 * IN)
    expect(stub.u2 - 4 * IN).toBeLessThan(28 * IN)
    // A finishable niche left before the bedroom wall.
    expect(stub.v1 - (frame.shellHalfMm + frame.bedDMm)).toBeGreaterThan(18 * IN)
  })

  it('runs the studio\'s living room past the stub wall', () => {
    const studio = suiteFitOut({ ...frame, widthMm: 16 * FT, depthMm: 20 * FT, bedWMm: 0, entryU: 16 * FT - 8 * FT - 24 * IN })
    expect(studio.walls.some((w) => w.u1 === 0 && w.v1 === w.v2 && w.u2 < 3 * FT)).toBe(true)
  })

  it('leaves the stub wall out where it would crowd the bedroom', () => {
    const tight = suiteFitOut({ ...frame, depthMm: 26 * FT })
    expect(tight.walls.some((w) => w.u1 === 0 && w.v1 === w.v2 && w.u2 < 3 * FT && w.v1 > frame.shellHalfMm + frame.bedDMm)).toBe(false)
  })
})
