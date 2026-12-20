import { describe, expect, it } from 'vitest'
import { APT_STOREY_M, planApartment, type AptRampLayout, type ApartmentProgram } from './apartmentPlan'
import { HOISTWAY_OUTSIDE_M } from '../elevatorShaft'
import { codeRampRunM, rampProfile, RAMP_CODE, steepest } from '../rampCode'
import { parseDescription, type DescribeSpec } from './parseDescription'
import { answerQuestion, apartmentPlanFor, questionFor, summarize } from './describePlan'

const FT = 304.8
const base: ApartmentProgram = { woodStoreys: 4, podium: true, suitesPerFloor: 8, suiteRooms: true, shellThicknessMm: 5.5 * 25.4 }

type Rect = { x1: number; y1: number; x2: number; y2: number }
const rampsOf = (p: ReturnType<typeof planApartment>, lv: number) => p.openings.filter((o) => o.type === 'ramp' && o.level === lv)
const rectOf = (o: ReturnType<typeof rampsOf>[number]): Rect => ({
  x1: o.x - (o.runMm ?? 0) / 2, x2: o.x + (o.runMm ?? 0) / 2, y1: o.y - o.widthMm / 2, y2: o.y + o.widthMm / 2,
})
const overlap = (a: Rect, b: Rect) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2
/** Which end is low: -1 west, +1 east. */
const lowEnd = (o: ReturnType<typeof rampsOf>[number]) => Math.sign(o.faceTo!.x - o.x)

const layouts: AptRampLayout[] = ['stacked', 'switchback', 'split']

describe('parkade ramps between levels', () => {
  it('gives every level down its own ramp, P1 in from grade under a steel ground floor', () => {
    const p = planApartment({ ...base, ground: 'steel', parkadeLevels: 3 })
    expect([-1, -2, -3].map((lv) => rampsOf(p, lv).length)).toEqual([1, 1, 1])
    expect(rampsOf(p, -2)[0].label).toBe('Parkade ramp (P1 to P2)')
  })

  it('stacks each two-way ramp under the one above, climbing the same way, 20 ft wide', () => {
    const p = planApartment({ ...base, ground: 'steel', parkadeLevels: 3 })
    const [a, b] = [rampsOf(p, -2)[0], rampsOf(p, -3)[0]]
    expect(b.x).toBeCloseTo(a.x, 6)
    expect(b.y).toBeCloseTo(a.y, 6)
    expect(lowEnd(a)).toBe(lowEnd(b))
    expect(a.widthMm).toBeCloseTo(20 * FT, 6)
  })

  it('turns every other ramp round on a switchback, in the same place', () => {
    const p = planApartment({ ...base, ground: 'steel', parkadeLevels: 3, parkadeRamps: 'switchback' })
    const [a, b] = [rampsOf(p, -2)[0], rampsOf(p, -3)[0]]
    expect(b.y).toBeCloseTo(a.y, 6)
    expect(lowEnd(b)).toBe(-lowEnd(a))
    // The first one down still has its top at the gate's end.
    expect(lowEnd(a)).toBe(-1)
  })

  it('splits in and out into two 12 ft one-way ramps a level, side by side on a curb, sloping opposite ways', () => {
    const p = planApartment({ ...base, ground: 'steel', parkadeLevels: 3, parkadeRamps: 'split' })
    for (const lv of [-2, -3]) {
      const rs = rampsOf(p, lv)
      expect(rs).toHaveLength(2)
      const down = rs.find((r) => /down/.test(r.label))!, up = rs.find((r) => /up/.test(r.label))!
      expect(down.widthMm).toBeCloseTo(12 * FT, 6)
      expect(up.widthMm).toBeCloseTo(12 * FT, 6)
      expect(lowEnd(down)).toBe(-1)
      expect(lowEnd(up)).toBe(1)
      expect(Math.abs(down.y - up.y)).toBeCloseTo(12 * FT + 500, 6)
      expect(overlap(rectOf(down), rectOf(up))).toBe(false)
    }
    // The entry from grade is still one ramp to its gate.
    expect(rampsOf(p, -1)).toHaveLength(1)
  })

  it('puts the down lane on the gate side', () => {
    const p = planApartment({ ...base, ground: 'steel', parkadeLevels: 2, parkadeRamps: 'split' })
    const gate = p.openings.find((o) => o.label === 'Parkade gate')!
    const rs = rampsOf(p, -2)
    const down = rs.find((r) => /down/.test(r.label))!, up = rs.find((r) => /up/.test(r.label))!
    expect(Math.abs(down.y - gate.y)).toBeLessThan(Math.abs(up.y - gate.y))
  })

  it('ramps down from the parking at grade over a concrete podium, which had none placed', () => {
    const p = planApartment({ ...base, ground: 'concrete', parkadeLevels: 2 })
    expect(rampsOf(p, 0)).toHaveLength(0)
    expect(rampsOf(p, -1).map((r) => r.label)).toEqual(['Parkade ramp (grade to P1)'])
    expect(rampsOf(p, -2).map((r) => r.label)).toEqual(['Parkade ramp (P1 to P2)'])
  })

  for (const suitesPerFloor of [4, 8, 12]) for (const ground of ['steel', 'concrete'] as const) for (const elevatorAt of ['front', 'centre'] as const) for (const layout of layouts) {
    it(`keeps every ramp inside the walls and off the elevator and the stairs (${suitesPerFloor} suites, ${ground}, elevator ${elevatorAt}, ${layout})`, () => {
      const p = planApartment({ ...base, suitesPerFloor, ground, parkadeLevels: 3, parkadeRamps: layout, ...(elevatorAt === 'centre' ? { elevatorAt } : {}) })
      const hw = HOISTWAY_OUTSIDE_M.w * 1000, hd = HOISTWAY_OUTSIDE_M.d * 1000
      for (const lv of [-1, -2, -3]) {
        const lift = p.openings.find((o) => o.type === 'elevator' && o.level === lv)!
        const shaft = { x1: lift.x - hw / 2, x2: lift.x + hw / 2, y1: lift.y - hd / 2, y2: lift.y + hd / 2 }
        const stairs = p.rooms.filter((r) => r.level === lv && /stair|Electrical room|Mechanical room/i.test(r.name))
        for (const r of rampsOf(p, lv)) {
          if (ground === 'steel' && lv === -1) continue // the entry ramp outside the end wall
          const b = rectOf(r)
          expect(b.y1).toBeGreaterThan(0)
          expect(b.y2).toBeLessThan(p.depthMm)
          expect(b.x1).toBeGreaterThan(0)
          expect(b.x2).toBeLessThan(p.widthMm)
          expect(overlap(b, shaft)).toBe(false)
          for (const st of stairs) expect(overlap(b, st)).toBe(false)
          // Nor through a stair shaft's walls.
          for (const w of p.walls.filter((w) => w.level === lv && w.kind === 'stair-core')) {
            const seg = { x1: Math.min(w.x1, w.x2), x2: Math.max(w.x1, w.x2) + 1, y1: Math.min(w.y1, w.y2), y2: Math.max(w.y1, w.y2) + 1 }
            expect(overlap(b, seg)).toBe(false)
          }
        }
      }
    })
  }

  for (const elevatorAt of ['front', 'centre'] as const) for (const layout of layouts) {
    it(`lands the top of the ramp in the parking at grade, not the lobby, over a podium (elevator ${elevatorAt}, ${layout})`, () => {
      const p = planApartment({ ...base, ground: 'concrete', parkadeLevels: 1, parkadeRamps: layout, ...(elevatorAt === 'centre' ? { elevatorAt } : {}) })
      const notParking = p.rooms.filter((r) => r.level === 0 && !/^Parkade/.test(r.name))
      expect(notParking.length).toBeGreaterThan(0)
      for (const r of rampsOf(p, -1)) for (const room of notParking) expect(overlap(rectOf(r), room)).toBe(false)
    })
  }

  it('says how the ramps run in the summary', () => {
    expect(planApartment({ ...base, ground: 'steel', parkadeLevels: 2, parkadeRamps: 'split' }).summary.join('\n')).toMatch(/separate in and out ramps/)
    expect(planApartment({ ...base, ground: 'concrete', parkadeLevels: 1, parkadeRamps: 'switchback' }).summary.join('\n')).toMatch(/turned back the other way/)
    expect(planApartment({ ...base, ground: 'steel', parkadeLevels: 2 }).summary.join('\n')).toMatch(/82' long to code: 10% for its first 20', then 12\.5%/)
  })
})

describe('the parkade ramps picker', () => {
  const steel2: DescribeSpec = { ...parseDescription('4 storey apartment, 8 suites a floor'), podium: true, groundFloor: 'steel', parkadeLevels: 2 }

  it('shows once there is a ramp inside the building, never asked, stacked to start', () => {
    const item = summarize(steel2).find((i) => i.key === 'parkade-ramps')!
    expect(item.filled).toBe(true)
    expect(item.text).toBe('Parkade ramps stacked')
    // One level under a steel ground floor: its only ramp is the one in from grade.
    expect(summarize({ ...steel2, parkadeLevels: 1 }).some((i) => i.key === 'parkade-ramps')).toBe(false)
    // Over a concrete podium one level is enough: the ramp down from the parking at grade.
    expect(summarize({ ...steel2, groundFloor: 'concrete', parkadeLevels: 1 }).some((i) => i.key === 'parkade-ramps')).toBe(true)
    expect(summarize({ ...steel2, podium: false }).some((i) => i.key === 'parkade-ramps')).toBe(false)
  })

  it('sits right after the ways into the parkade', () => {
    const keys = summarize(steel2).map((i) => i.key)
    expect(keys.indexOf('parkade-ramps')).toBe(keys.indexOf('parkade-entrances') + 1)
  })

  it('is left out for wings round a core', () => {
    expect(summarize({ ...steel2, shape: 'L-shaped' }).some((i) => i.key === 'parkade-ramps')).toBe(false)
  })

  it('offers the three layouts and carries the pick to the plan', () => {
    const q = questionFor(steel2, 'parkade-ramps')!
    expect(q.options!.map((o) => o.value)).toEqual(['stacked', 'switchback', 'split'])
    expect(q.current).toBe('stacked')
    const split = answerQuestion(steel2, 'parkade-ramps', 'split')
    expect(split.parkadeRamps).toBe('split')
    expect(summarize(split).find((i) => i.key === 'parkade-ramps')!.text).toBe('Separate in and out ramps')
    expect(rampsOf(apartmentPlanFor(split), -2)).toHaveLength(2)
    expect(answerQuestion(split, 'parkade-ramps', 'stacked').parkadeRamps).toBeUndefined()
  })

  it('reads the ramps from the description', () => {
    expect(parseDescription('4 storey apartment with switchback ramps').parkadeRamps).toBe('switchback')
    expect(parseDescription('4 storey apartment, scissor ramps').parkadeRamps).toBe('switchback')
    expect(parseDescription('4 storey apartment with separate in and out ramps').parkadeRamps).toBe('split')
    expect(parseDescription('4 storey apartment with one-way parkade ramps').parkadeRamps).toBe('split')
    expect(parseDescription('4 storey apartment with stacked ramps').parkadeRamps).toBe('stacked')
  })
})

describe('ways into the parkade, as many as picked', () => {
  const gates = (p: ReturnType<typeof planApartment>) => p.openings.filter((o) => /^Parkade gate/.test(o.label))
  const entries = (p: ReturnType<typeof planApartment>) => p.openings.filter((o) => /^Parkade entry ramp/.test(o.label))
  for (const shape of ['L', 'U', 'T'] as const) {
    for (const n of [1, 2, 3]) {
      it(`an ${shape} over steel gets ${n} gate${n > 1 ? 's' : ''}, each off its own ramp from outside`, () => {
        const p = planApartment({ woodStoreys: 4, podium: true, ground: 'steel', parkadeLevels: 2, parkadeEntrances: n, suitesPerFloor: 12, suiteRooms: true, shellThicknessMm: 140, shape })
        expect(gates(p)).toHaveLength(n)
        expect(entries(p)).toHaveLength(n)
        const boxes = p.rects ?? [{ x1: 0, y1: 0, x2: p.widthMm, y2: p.depthMm }]
        const rect = (o: (typeof p.openings)[number]) => o.along === 'x'
          ? { x1: o.x - o.runMm! / 2, x2: o.x + o.runMm! / 2, y1: o.y - o.widthMm / 2, y2: o.y + o.widthMm / 2 }
          : { x1: o.x - o.widthMm / 2, x2: o.x + o.widthMm / 2, y1: o.y - o.runMm! / 2, y2: o.y + o.runMm! / 2 }
        const overlap = (a: ReturnType<typeof rect>, b: { x1: number; y1: number; x2: number; y2: number }) => a.x1 < b.x2 - 1 && a.x2 > b.x1 + 1 && a.y1 < b.y2 - 1 && a.y2 > b.y1 + 1
        const rs = entries(p).map(rect)
        // Outside the building, clear of each other, each gate in its foundation wall at P1.
        for (const r of rs) for (const b of boxes) expect(overlap(r, b)).toBe(false)
        for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) expect(overlap(rs[i], rs[j])).toBe(false)
        for (const g of gates(p)) expect(g.level).toBe(-1)
        if (n > 1) expect(p.summary.join(' ')).toContain(`${n} 20' roll-up gates`)
      })
    }
  }
  it('is not asked on an outline drawn by hand, where a pick did nothing', () => {
    const spec: DescribeSpec = { ...parseDescription('4 storey apartment, 8 suites a floor'), podium: true, groundFloor: 'steel', parkadeLevels: 2, aptDrawn: true }
    const keys = summarize(spec).map((i) => i.key)
    expect(keys).not.toContain('parkade-entrances')
  })
})

describe('parkade ramps to code', () => {
  // Vancouver's parking design supplement, s.1.2: 10% at most for the first
  // 6.1 m, 12.5% at most after (Mitchell, 18 Dec 2026, "Bring them to code").
  const sizes = [4, 6, 8, 12]
  const shapes = [undefined, 'L', 'T', 'U'] as const
  for (const suitesPerFloor of sizes) for (const ground of ['steel', 'concrete'] as const) for (const shape of shapes) for (const layout of layouts) {
    it(`climbs a storey on every ramp at no more than code (${suitesPerFloor} suites, ${shape ?? 'bar'}, ${ground}, ${layout})`, () => {
      const p = planApartment({ ...base, suitesPerFloor, ground, parkadeLevels: 3, parkadeRamps: layout, parkadeEntrances: 3, ...(shape ? { shape } : {}) } as ApartmentProgram)
      for (const r of p.openings.filter((o) => o.type === 'ramp')) {
        const runM = (r.runMm ?? 0) / 1000
        expect(runM).toBeGreaterThanOrEqual(codeRampRunM(APT_STOREY_M))
        const prof = rampProfile(runM, APT_STOREY_M)
        expect(steepest(prof)).toBeLessThanOrEqual(RAMP_CODE.slope + 1e-9)
        // The first 6.1 m from the top drops no more than 10% of it.
        const first = prof.find((q) => q.alongM >= RAMP_CODE.firstM) ?? prof[prof.length - 1]
        const dropAt = first.alongM === RAMP_CODE.firstM ? first.dropM : first.dropM * RAMP_CODE.firstM / first.alongM
        expect(dropAt).toBeLessThanOrEqual(RAMP_CODE.firstM * RAMP_CODE.firstSlope + 1e-9)
      }
    })
  }

  it('lays out a profile of 10% then 12.5% at most', () => {
    expect(codeRampRunM(2.946)).toBeCloseTo(24.788, 3)
    expect(rampProfile(24.788, 2.946)).toEqual([{ alongM: 0, dropM: 0 }, { alongM: 6.1, dropM: 0.61 }, { alongM: 24.788, dropM: 2.946 }])
    expect(steepest(rampProfile(24.788, 2.946))).toBeCloseTo(0.125, 6)
    // Gentle enough all the way: one even slope.
    expect(rampProfile(40, 2.946)).toHaveLength(2)
    // A shorter ramp than code keeps its 10% top and comes out steeper below.
    expect(steepest(rampProfile(20.1, 2.9))).toBeGreaterThan(0.125)
  })
})
