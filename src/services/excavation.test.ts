import { describe, expect, it } from 'vitest'
import { EXCAVATION, digBoxesFromAreas, digNotes, houseDig, storeysFromAreas } from './excavation'
import { excavationScene } from './excavationScene'

// A 12 x 9 m house (120 x 90 px at 0.1 m/px), a 6 x 6.6 m slab garage beside it, two storeys.
const AREAS = [
  { x1: 0, y1: 0, x2: 120, y2: 90, level: 0, elementType: 'Floor Joists' },
  { x1: 120, y1: 20, x2: 180, y2: 86, level: 0, elementType: 'Concrete Slab' },
  { x1: 0, y1: 0, x2: 120, y2: 90, level: 1, elementType: 'Floor Joists' },
]
const HOUSE = { x1: 0, z1: 0, x2: 12, z2: 9 }
const opts = { sides: 'sloped' as const, storeys: 2, floorDepthM: 0.32 }

describe('excavation sizes come from the code', () => {
  it('a basement: dug to the footings under an 8\' wall, grade 200 mm under the sill', () => {
    const d = houseDig([HOUSE], { ...opts, dig: 'basement' }).boxes[0]
    expect(d.gradeY).toBeCloseTo(-0.32 - EXCAVATION.wallAboveGradeM)
    // Footing under a two-storey house: 350 mm wide (Table 9.15.3.4).
    expect(d.footingW).toBeCloseTo(0.35)
    expect(d.bottomY).toBeCloseTo(-0.32 - EXCAVATION.basementWallM - d.footingT)
    expect(d.depthM).toBeGreaterThan(EXCAVATION.sideTriggerM)
    expect(d.sloped).toBe(true)
    // Sloped 3H:4V: the top of the bank runs out 0.75 of the depth past its foot.
    expect(d.outerBottom.x1 - d.outerTop.x1).toBeCloseTo(EXCAVATION.slopeHPerV * d.depthM)
    expect(d.slab?.y2).toBeCloseTo(d.bottomY + d.footingT + EXCAVATION.basementSlabM)
  })

  it('shored sides stand plumb, from 0.6 m off the bottom to 0.3 m over the ground', () => {
    const d = houseDig([HOUSE], { ...opts, dig: 'basement', sides: 'shored' }).boxes[0]
    expect(d.sloped).toBe(false)
    expect(d.outerTop.x1).toBeCloseTo(d.outerBottom.x1)
    expect(d.shoring.length).toBeGreaterThan(0)
    for (const s of d.shoring) {
      expect(s.y1).toBeCloseTo(d.bottomY + EXCAVATION.shoringOffBottomM)
      expect(s.y2).toBeCloseTo(d.gradeY + EXCAVATION.shoringAboveM)
    }
  })

  it('a crawlspace and a slab go to frost depth, 1.2 m, and need no sloping', () => {
    for (const dig of ['crawlspace', 'slab'] as const) {
      const d = houseDig([HOUSE], { ...opts, dig }).boxes[0]
      expect(d.trench).toBe(true)
      expect(d.depthM).toBeCloseTo(EXCAVATION.minDepthM)
      expect(d.sloped).toBe(false)
      expect(d.shoring).toHaveLength(0)
    }
  })

  it('a crawlspace is lowered inside for 600 mm of crawling room under the joists', () => {
    const d = houseDig([HOUSE], { ...opts, dig: 'crawlspace' }).boxes[0]
    expect(d.crawlFloorY).toBeCloseTo(-0.32 - EXCAVATION.crawlRoomM)
  })

  it('the drain tile sits beside the footing under 150 mm of stone', () => {
    const d = houseDig([HOUSE], { ...opts, dig: 'basement' }).boxes[0]
    expect(d.drains).toHaveLength(4)
    for (const p of d.drains) expect(p.r * 2).toBeCloseTo(EXCAVATION.drainDiaM)
    const stoneTop = Math.max(...d.stone.map((s) => s.y2))
    expect(stoneTop - (d.drains[0].y + d.drains[0].r)).toBeGreaterThanOrEqual(EXCAVATION.stoneCoverM - 1e-6)
  })

  it('a basement digs more than a crawlspace, and a crawlspace more than a slab', () => {
    const v = (dig: 'basement' | 'crawlspace' | 'slab') => houseDig([HOUSE], { ...opts, dig }).digM3
    expect(v('basement')).toBeGreaterThan(v('crawlspace'))
    expect(v('crawlspace')).toBeGreaterThan(v('slab'))
    const d = houseDig([HOUSE], { ...opts, dig: 'basement' })
    expect(d.backfillM3).toBeGreaterThan(0)
    expect(d.backfillM3).toBeLessThan(d.digM3)
  })
})

describe('the dig from the plan', () => {
  it('the biggest ground-floor area is the house, a slab beside it a garage trench', () => {
    const boxes = digBoxesFromAreas(AREAS, 0.1, 'basement')
    expect(boxes).toHaveLength(2)
    expect(boxes[0]).toMatchObject({ x1: 0, z1: 0, x2: 12, z2: 9 })
    expect(boxes[1].trench).toBe(true)
    expect(storeysFromAreas(AREAS)).toBe(2)
  })

  it('the garage shares the house\'s grade', () => {
    const d = houseDig(digBoxesFromAreas(AREAS, 0.1, 'basement'), { ...opts, dig: 'basement' })
    expect(d.boxes[1].gradeY).toBeCloseTo(d.boxes[0].gradeY)
  })

  it('every note names where it came from', () => {
    for (const n of digNotes('basement', 'sloped', 2.3)) expect(n).toMatch(/BCBC|WorkSafeBC/)
  })
})

describe('the dig in the model', () => {
  it('open: banks and a bottom; backfilled: none, the basement slab poured', () => {
    const open = excavationScene(AREAS, 0.1, { dig: 'basement', sides: 'sloped', stage: 'open', floorDepthM: 0.32 })!
    expect(open.banks.length).toBeGreaterThan(0)
    expect(open.bottoms.length).toBeGreaterThan(0)
    expect(open.slabs).toHaveLength(0)
    const back = excavationScene(AREAS, 0.1, { dig: 'basement', sides: 'sloped', stage: 'backfilled', floorDepthM: 0.32 })!
    expect(back.banks).toHaveLength(0)
    expect(back.slabs).toHaveLength(1)
    expect(back.ground.every((q) => q.every((p) => p.y === back.gradeY))).toBe(true)
  })

  it('a slab gets granular fill up to its underside once backfilled', () => {
    const d = houseDig([HOUSE], { ...opts, dig: 'slab' }).boxes[0]
    expect(d.fill?.y2).toBeCloseTo(-0.102)
    expect(d.fill!.y1).toBeLessThanOrEqual(d.gradeY)
    const open = excavationScene(AREAS, 0.1, { dig: 'slab', sides: 'sloped', stage: 'open', floorDepthM: 0.32 })!
    const back = excavationScene(AREAS, 0.1, { dig: 'slab', sides: 'sloped', stage: 'backfilled', floorDepthM: 0.32 })!
    expect(back.stone.length).toBeGreaterThan(open.stone.length)
  })

  it('no dig, or nothing drawn, draws nothing', () => {
    expect(excavationScene(AREAS, 0.1, { dig: 'none', sides: 'sloped', stage: 'open', floorDepthM: 0.32 })).toBeNull()
    expect(excavationScene([], 0.1, { dig: 'basement', sides: 'sloped', stage: 'open', floorDepthM: 0.32 })).toBeNull()
  })
})
