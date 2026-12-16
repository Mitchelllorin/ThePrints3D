/**
 * Wall sizes per kind of wall, garages that go with the house, parapets on a
 * flat multi-family roof and parkade entrances you can place anywhere
 * (Mitchell, 16 Dec 2026).
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { cleanSizes, DEFAULT_WALL_SIZES, firstSizeOf, sizeChoicesFor, tapSize, wallKindsFor, wallKindOf } from '../data/wallKinds'
import { DEFAULT_APP_CONFIG, migrateConfig, reconcileWallSizes } from '../store/useConfigStore'
import { garageRoofTie } from './describe/garageRoof'
import { planHouse, GARAGE_SETBACK_MM } from './describe/housePlan'
import { planApartment } from './describe/apartmentPlan'
import { parapetLengthM, parapetQuantities, parapetRuns } from './parapet'
import { keepRampOutside, outsideSign, rampPose, wallsCentrePx } from './parkadeEntrance'
import { carryPartner } from '../store/useAppStore'


const cleanAll = (s: Record<string, readonly string[] | undefined>) =>
  Object.fromEntries(Object.entries(s).map(([k, v]) => [k, [...(v ?? [])]]))

describe('wall sizes', () => {
  it('list the kinds that fit the job', () => {
    expect(wallKindsFor('house', { garage: true })).toEqual(expect.arrayContaining(['outside', 'bearing', 'partition', 'plumbing', 'garage']))
    expect(wallKindsFor('house', { garage: true })).not.toContain('parapet')
    expect(wallKindsFor('multi', { garage: false })).toEqual(expect.arrayContaining(['suite', 'corridor', 'shaft', 'parapet']))
  })
  it('take more than one size, the first for new walls', () => {
    const list = cleanSizes(['wood-2x4', 'wood-2x6', 'not-a-wall'])
    expect(list).toEqual(['wood-2x4', 'wood-2x6'])
    expect(firstSizeOf({ partition: list }, 'partition')).toBe('wood-2x4')
  })
  it('tap a size on, to the front, then off while another stays', () => {
    expect(tapSize(['wood-2x4'], 'wood-2x6')).toEqual(['wood-2x4', 'wood-2x6'])
    expect(tapSize(['wood-2x4', 'wood-2x6'], 'wood-2x6')).toEqual(['wood-2x6', 'wood-2x4'])
    expect(tapSize(['wood-2x6', 'wood-2x4'], 'wood-2x6')).toEqual(['wood-2x4'])
    expect(tapSize(['wood-2x4'], 'wood-2x4')).toEqual(['wood-2x4'])
  })
  it('offer double walls only between suites, corridors and shafts', () => {
    expect(sizeChoicesFor('suite', 'wood')).toContain('wood-2x4-double')
    expect(sizeChoicesFor('partition', 'wood')).not.toContain('wood-2x4-double')
  })
  it('read a wall drawn before kinds from its role', () => {
    expect(wallKindOf({ wallRole: 'interior-plumbing' } as never)).toBe('plumbing')
    expect(wallKindOf({ wallRole: 'interior-bearing', wallKind: 'garage' } as never)).toBe('garage')
  })
  it('keep the old outside and inside picks in step with the rows', () => {
    const r = reconcileWallSizes({ ...DEFAULT_APP_CONFIG, wallSizes: cleanAll(DEFAULT_WALL_SIZES) }, { wallSizes: { outside: ['wood-2x4'], partition: ['wood-2x6', 'wood-2x4'] } })
    expect(r.outsideWallType).toBe('wood-2x4')
    expect(r.insideWallType).toBe('wood-2x6')
    expect(r.defaultStudSize).toBe('2x4')
  })
  it('seed the rows of a project saved before them from its old picks', () => {
    const c = migrateConfig({ outsideWallType: 'wood-2x6', insideWallType: 'wood-2x4' } as never)
    expect(c.wallSizes?.outside?.[0]).toBe('wood-2x6')
    expect(c.wallSizes?.partition?.[0]).toBe('wood-2x4')
  })
})

describe('garages', () => {
  const house = (garageSide: 'left' | 'right', storeys: 1 | 2 = 1) =>
    planHouse({ storeys, bedrooms: 3, garageCars: 2, garageSide, shellThicknessMm: 150 })

  it('sit 2 ft back from the house front by default', () => {
    const p = house('left')
    expect(p.garageRect?.y1).toBeCloseTo(GARAGE_SETBACK_MM, 0)
  })
  it('can sit flush', () => {
    const p = planHouse({ storeys: 1, bedrooms: 3, garageCars: 2, garageSide: 'left', shellThicknessMm: 150, garageSetbackMm: 0 })
    expect(p.garageRect?.y1).toBeCloseTo(0, 0)
  })
  it('still take in the door into the house', () => {
    const p = house('left')
    const door = p.openings.find((o) => o.label === 'Door to garage')!
    expect(p.garageRect!.y2).toBeGreaterThan(door.y)
  })
  it('run their ridge out from the house with no overhang where the roofs meet', () => {
    // The rake on the house's side of the garage: +X when the garage is
    // west of the house on the sheet, -X when it is east.
    for (const side of ['left', 'right'] as const) {
      const p = house(side)
      const tie = garageRoofTie(p, 1, 0.5)!
      expect(tie.garage.axis).toBe('x')
      expect(tie.garage.pitch).toBe(0.5)
      const west = p.garageRect!.x2 <= 1
      expect(tie.garage.edgeOverhangM).toEqual(west ? { rakeA: 0 } : { rakeB: 0 })
    }
  })
  it('leave a two-storey house roof alone: the garage roof dies into its wall', () => {
    expect(garageRoofTie(house('left', 2), 2, 0.5)?.house).toBeUndefined()
  })
  it('tag a plumbing wall for each bathroom and laundry', () => {
    const p = house('left')
    expect(p.walls.some((w) => w.plumbing)).toBe(true)
  })
})

describe('parapets', () => {
  it('run round all four sides of a plain box', () => {
    const runs = parapetRuns([{ x1: 0, y1: 0, x2: 100, y2: 50 }], 0)
    expect(runs).toHaveLength(4)
    expect(parapetLengthM(10, 5, runs)).toBeCloseTo(30)
  })
  it('leave out the edge where two boxes of an L meet', () => {
    const boxes = [{ x1: 0, y1: 0, x2: 100, y2: 50 }, { x1: 0, y1: 50, x2: 40, y2: 120 }]
    const a = parapetRuns(boxes, 0)
    // Box A's back edge: open only past x = 40.
    expect(a.filter((r) => r.side === 'z+')).toEqual([{ side: 'z+', from: 0.4, to: 1 }])
    const b = parapetRuns(boxes, 1)
    expect(b.some((r) => r.side === 'z-')).toBe(false)
  })
  it('count studs and three plates', () => {
    const q = parapetQuantities(10, 4)
    expect(q.plateM).toBeCloseTo(30)
    expect(q.studs).toBe(Math.ceil(10 / 0.4064) + 4)
  })
})

describe('parkade entrances', () => {
  const gates = (n: number) => planApartment({ woodStoreys: 4, podium: true, ground: 'concrete', suitesPerFloor: 8, suiteRooms: false, shellThicknessMm: 200, parkadeEntrances: n })
    .openings.filter((o) => /^Parkade gate/.test(o.label))

  it('put one gate in by default, and as many as asked up to three', () => {
    expect(gates(1)).toHaveLength(1)
    expect(gates(3)).toHaveLength(3)
    const at = gates(3).map((o) => `${Math.round(o.x)},${Math.round(o.y)}`)
    expect(new Set(at).size).toBe(3)
  })
  it('give each gate below grade its ramp', () => {
    const plan = planApartment({ woodStoreys: 4, podium: true, ground: 'steel', parkadeLevels: 1, suitesPerFloor: 8, suiteRooms: false, shellThicknessMm: 200, parkadeEntrances: 2 })
    expect(plan.openings.filter((o) => /^Parkade gate/.test(o.label))).toHaveLength(2)
    expect(plan.openings.filter((o) => /^Parkade entry ramp/.test(o.label))).toHaveLength(2)
  })
  it('lay a placed ramp outside the wall, its low end at the gate', () => {
    const walls = [{ x1: 0, y1: 0, x2: 100, y2: 0, level: -1 }, { x1: 100, y1: 0, x2: 100, y2: 100, level: -1 }, { x1: 100, y1: 100, x2: 0, y2: 100, level: -1 }, { x1: 0, y1: 100, x2: 0, y2: 0, level: -1 }]
    const centre = wallsCentrePx(walls, -1)
    // A gate in the east wall facing west (into the building).
    const gate = { x: 10, z: 5, rotationY: -Math.PI / 2 }
    const sign = outsideSign(gate.rotationY, { x: 100, y: 50 }, centre)
    expect(sign).toBe(-1)
    const r = rampPose(gate, sign, 20)
    expect(r.x).toBeGreaterThan(gate.x)
    expect(r.z).toBeCloseTo(gate.z)
  })
  it('move the ramp with its gate, and put it back outside when the gate turns', () => {
    const was = { x: 0, z: 0, rotationY: 0, pxX: 50, pxY: 100 }
    const now = { x: 5, z: 0, rotationY: 0, pxX: 55, pxY: 100 }
    const moved = carryPartner(was, now, { x: 0, z: 10, rotationY: Math.PI, pxX: 50, pxY: 110 })
    expect(moved.x).toBeCloseTo(5)
    expect(moved.z).toBeCloseTo(10)
    expect(moved.pxX).toBeCloseTo(55)
    const flip = keepRampOutside({ x: 0, z: 0, pxX: 50, pxY: 100 }, { x: 0, z: -10, rotationY: 0, pxX: 50, pxY: 90 }, { x: 50, y: 50 })
    expect(flip?.pxY).toBeCloseTo(110)
    expect(keepRampOutside({ x: 0, z: 0, pxX: 50, pxY: 100 }, { x: 0, z: 10, rotationY: 0, pxX: 50, pxY: 110 }, { x: 50, y: 50 })).toBeNull()
  })
})
