import { describe, expect, it } from 'vitest'
import { planApartment } from './apartmentPlan'
import { HOISTWAY_OUTSIDE_M, FRAMED_T, SHAFT_FRAMING, shaftParts } from '../elevatorShaft'
import { parseDescription } from './parseDescription'
import { answerQuestion, questionFor, summarize } from './describePlan'

const SHELL = 5.5 * 25.4
const FT = 304.8
const base = { woodStoreys: 4, podium: true, suitesPerFloor: 12, suiteRooms: true, shellThicknessMm: SHELL }

describe('the elevator in the centre of a straight building', () => {
  const front = planApartment({ ...base, parkadeLevels: 2 })
  const centre = planApartment({ ...base, parkadeLevels: 2, elevatorAt: 'centre' })
  const lifts = centre.openings.filter((o) => o.type === 'elevator')
  const hw = HOISTWAY_OUTSIDE_M.w * 1000, hd = HOISTWAY_OUTSIDE_M.d * 1000, furr = FRAMED_T * 1000

  it('runs one stack from the bottom of the parkade to the top floor', () => {
    expect(lifts.map((l) => l.level).sort((a, b) => a - b)).toEqual(
      Array.from({ length: centre.levels + 2 }, (_, i) => i - 2),
    )
    for (const l of lifts) {
      expect(l.x).toBeCloseTo(lifts[0].x, 6)
      expect(l.y).toBeCloseTo(lifts[0].y, 6)
    }
  })

  it('sits nearer the middle of the depth than the front one, its boarded face on the corridor, its door to it', () => {
    const f = front.openings.find((o) => o.type === 'elevator')!
    const c = lifts[0]
    expect(Math.abs(c.y - centre.depthMm / 2)).toBeLessThan(Math.abs(f.y - front.depthMm / 2))
    expect(c.y + hd / 2 + furr).toBeCloseTo(28 * FT, 3)
    expect(c.faceTo!.y).toBeGreaterThan(c.y)
    // The core is 4 ft wider, so the building is too.
    expect(centre.widthMm - front.widthMm).toBeCloseTo(4 * FT, 3)
  })

  it('stops the front corridor wall at the shaft and puts the electrical room behind it', () => {
    const c = lifts[0]
    for (let lv = 1; lv < centre.levels; lv++) {
      const corr = centre.walls.filter((w) => w.level === lv && w.kind === 'corridor' && w.y1 === 28 * FT && w.y2 === 28 * FT)
      for (const w of corr) {
        const a = Math.min(w.x1, w.x2), b = Math.max(w.x1, w.x2)
        expect(b <= c.x - hw / 2 + 1 || a >= c.x + hw / 2 - 1).toBe(true)
      }
      const room = centre.rooms.find((r) => r.level === lv && r.name === 'Electrical room')!
      expect(room).toBeDefined()
      expect(c.x - hw / 2 - furr).toBeGreaterThanOrEqual(room.x1)
      expect(c.x + hw / 2 + furr).toBeLessThan(room.x2 - 914)
      const d = centre.openings.find((o) => o.level === lv && o.label === 'Electrical room door')!
      expect(d.x - d.widthMm / 2).toBeGreaterThan(c.x + hw / 2 + furr)
      expect(centre.rooms.some((r) => r.level === lv && r.name === 'Elevator lobby')).toBe(false)
    }
  })

  it('leaves a front building as it was', () => {
    expect(planApartment({ ...base, elevatorAt: 'front' })).toEqual(planApartment(base))
  })

  it('runs the ramp behind the shaft under a steel ground floor', () => {
    const p = planApartment({ ...base, podium: true, ground: 'steel', parkadeLevels: 2, elevatorAt: 'centre' })
    const c = p.openings.find((o) => o.type === 'elevator')!
    const ramp = p.openings.find((o) => o.type === 'ramp' && o.level === -2)!
    expect(ramp.y - ramp.widthMm / 2).toBeGreaterThan(c.y + hd / 2)
    expect(ramp.y + ramp.widthMm / 2).toBeLessThan(p.depthMm)
  })

  it('is read from a description and set from the checklist', () => {
    expect(parseDescription('a 4 storey apartment with the elevator in the centre').elevatorAt).toBe('centre')
    expect(parseDescription('4 storey apartment, centre elevator core').elevatorAt).toBe('centre')
    const spec = parseDescription('a 4 storey apartment')
    expect(summarize(spec).some((i) => i.key === 'elevator-at')).toBe(true)
    expect(questionFor(spec, 'elevator-at')?.options?.map((o) => o.value)).toEqual(['front', 'centre'])
    expect(answerQuestion(spec, 'elevator-at', 'centre').elevatorAt).toBe('centre')
    expect(answerQuestion({ ...spec, elevatorAt: 'centre' }, 'elevator-at', 'front').elevatorAt).toBeUndefined()
  })
})

describe('the shaft, block from the parkade up, a wood wall framed round it above', () => {
  const o = { w: HOISTWAY_OUTSIDE_M.w, d: HOISTWAY_OUTSIDE_M.d, storeyM: 2.95 }
  it('stands on an 18" mat footing with bars both ways, top and bottom', () => {
    const parts = shaftParts({ ...o, bottom: true, top: false })
    const footing = parts.find((p) => /mat footing/.test(p.label))!
    expect(footing.size[1]).toBeCloseTo(18 * 0.0254, 6)
    expect(footing.size[0]).toBeGreaterThan(o.w)
    expect(parts.filter((p) => /footing bar/.test(p.label)).length).toBeGreaterThan(20)
  })
  it('is bare block in the parkade and framed round on a suite floor, round the landing door', () => {
    expect(shaftParts({ ...o, bottom: false, top: false }).some((p) => p.layer === 'furring')).toBe(false)
    const parts = shaftParts({ ...o, bottom: false, top: false, furred: true })
    const studs = parts.filter((p) => p.stud && /stud/.test(p.label))
    const boards = parts.filter((p) => /Drywall/.test(p.label))
    expect(studs.length).toBeGreaterThan(20)
    expect(boards.length).toBe(6)
    // Nothing in the door opening below the header.
    const doorHalf = (42 * 0.0254) / 2
    for (const p of [...studs, ...boards]) {
      const front = p.pos[2] > o.d / 2
      if (!front) continue
      const inDoor = Math.abs(p.pos[0]) + p.size[0] / 2 < doorHalf
      if (inDoor) expect(p.pos[1] - p.size[1] / 2).toBeGreaterThan(7 * 12 * 0.0254 - 0.01)
    }
    // All of it within the framed wall's depth of the block.
    for (const p of parts.filter((q) => q.layer === 'furring')) {
      expect(Math.abs(p.pos[0]) + p.size[0] / 2).toBeLessThanOrEqual(o.w / 2 + FRAMED_T + 1e-6)
      expect(Math.abs(p.pos[2]) + p.size[2] / 2).toBeLessThanOrEqual(o.d / 2 + FRAMED_T + 1e-6)
    }
  })
})

describe('the wall framed round the shaft (Mitchell, 16 Dec 2026)', () => {
  const IN = 0.0254
  const o = { w: HOISTWAY_OUTSIDE_M.w, d: HOISTWAY_OUTSIDE_M.d, storeyM: 2.95, bottom: false, top: false, furred: true }
  const framed = shaftParts(o).filter((p) => p.layer === 'furring')

  it('is 7-5/8" block, a 1" gap, a 2x6 and 5/8" board: 14-3/4" from the boarded face to the inside', () => {
    expect(SHAFT_FRAMING.studD).toBeCloseTo(5.5 * IN, 9)
    expect((FRAMED_T + 7.625 * IN) / IN).toBeCloseTo(14.75, 6)
  })

  it('stands off the block: nothing framed touches it, so the floors bear on the wood wall', () => {
    for (const p of framed) {
      const offX = Math.abs(p.pos[0]) - p.size[0] / 2 - o.w / 2
      const offZ = Math.abs(p.pos[2]) - p.size[2] / 2 - o.d / 2
      expect(Math.max(offX, offZ)).toBeGreaterThanOrEqual(SHAFT_FRAMING.gap - 1e-6)
    }
    expect(framed.filter((p) => /double top plate/.test(p.label)).length).toBe(8)
    expect(framed.some((p) => /Mineral wool/.test(p.label))).toBe(true)
    expect(framed.some((p) => /header/.test(p.label))).toBe(true)
  })

  it('in a front building, clears the outside wall behind the shaft', () => {
    const f = planApartment(base).openings.find((q) => q.type === 'elevator')!
    const back = f.y - (HOISTWAY_OUTSIDE_M.d * 1000) / 2 - FRAMED_T * 1000
    expect(back).toBeGreaterThanOrEqual(SHELL / 2 + 6 * 25.4 - 1e-6)
  })
})
