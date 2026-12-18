import { describe, it, expect } from 'vitest'
import { planApartment } from './apartmentPlan'
import { parseDescription } from './parseDescription'
import { answerQuestion, isApartment, isHouse, nextQuestion, toBuild } from './describePlan'

const FT = 304.8
const base = { woodStoreys: 4, podium: true, suitesPerFloor: 8, suiteRooms: true, shellThicknessMm: 5.5 * 25.4 }

describe('planApartment', () => {
  it('stacks wood storeys on a podium, a double-loaded corridor on each', () => {
    const p = planApartment(base)
    expect(p.levels).toBe(5)
    expect(p.firstWoodLevel).toBe(1)
    expect(p.totalSuites).toBe(32)
    expect(p.widthMm).toBeCloseTo((2 * 20 + 12 + 4 * 24) * FT) // two 20' end bays (the stairs) and the core
    expect(p.depthMm).toBeCloseTo((2 * 28 + 6) * FT)
    for (let lv = 1; lv <= 4; lv++) {
      // The corridor's two walls end to end, and its last 4 ft to each stair door.
      expect(p.walls.filter((w) => w.level === lv && w.kind === 'corridor' && Math.abs(w.x2 - w.x1) > 20 * FT)).toHaveLength(2)
      expect(p.walls.filter((w) => w.level === lv && w.kind === 'corridor' && Math.abs(w.x2 - w.x1) <= 4 * FT + 1)).toHaveLength(4)
      expect(p.walls.filter((w) => w.level === lv && w.kind === 'shell')).toHaveLength(4)
    }
    // The podium is concrete only: no suites, no wood; the stair shafts are cast
    // too, and so is the lobby's separation from the parkade. The vestibule in
    // the lobby is steel stud.
    expect(p.walls.filter((w) => w.level === 0).every((w) => w.kind === 'podium' || w.kind === 'stair-core' || w.kind === 'service-room' || w.kind === 'garage-separation' || (w.kind === 'partition' && w.steel))).toBe(true)
    expect(p.floors.find((f) => f.level === 1)?.kind).toBe('suspended-slab')
    expect(p.floors.find((f) => f.level === 2)?.kind).toBe('joists')
  })

  it('gives every suite a rated entry door off the corridor and windows outside', () => {
    const p = planApartment(base)
    const entries = p.openings.filter((o) => o.subtype === 'Suite Entry (20 min)')
    expect(entries).toHaveLength(32)
    const corridorYs = [28 * FT, 34 * FT]
    expect(entries.every((o) => corridorYs.some((y) => Math.abs(o.y - y) < 1))).toBe(true)
    // The living room opens onto its balcony: a patio slider where its window was.
    const living = p.openings.filter((o) => /patio door/.test(o.label))
    expect(living).toHaveLength(32)
    expect(living.every((o) => o.subtype === 'Patio Slider' && o.exterior)).toBe(true)
    expect(living.every((o) => o.y === 0 || Math.abs(o.y - p.depthMm) < 1)).toBe(true)
  })

  it('has two exit stairs from the parkade to the top floor, and an elevator on every level', () => {
    const p = planApartment(base)
    const stairs = p.openings.filter((o) => o.type === 'stairs')
    expect(stairs).toHaveLength(2 * 4) // levels 0..3 climb to the next
    expect(p.openings.filter((o) => o.type === 'elevator')).toHaveLength(5)
    expect(p.openings.some((o) => o.label === 'Parkade gate' && o.subtype === 'Roll-up Gate')).toBe(true)
  })

  it('without a podium, the first storey is wood on a slab with its own front door', () => {
    const p = planApartment({ ...base, podium: false, woodStoreys: 3, suitesPerFloor: 7 })
    expect(p.levels).toBe(3)
    expect(p.firstWoodLevel).toBe(0)
    expect(p.walls.some((w) => w.kind === 'podium')).toBe(false)
    expect(p.openings.some((o) => o.label === 'Front entrance')).toBe(true)
    expect(p.totalSuites).toBe(21)
  })

  it('leaves suites open when asked', () => {
    const p = planApartment({ ...base, suiteRooms: false })
    expect(p.walls.some((w) => w.kind === 'partition' && w.level === 2 && w.y1 !== w.y2 && w.x1 === w.x2 && w.y1 > 1000 && w.y1 < 28 * FT - 10 && w.y2 > 0)).toBe(false)
  })
})

describe('Describe it, multi-family', () => {
  it('asks the building questions, then builds a podium and the wood storeys', () => {
    let spec = parseDescription('four storey apartment over a concrete podium with 8 suites a floor')
    expect(isApartment(spec)).toBe(true)
    expect(isHouse(spec)).toBe(false)
    for (let i = 0; i < 20; i++) {
      const q = nextQuestion(spec)
      if (!q) break
      if (q.id === 'roof') expect(q.suggested).toBe('flat')
      spec = answerQuestion(spec, q.id, q.suggested || q.options?.[0]?.value || '')
    }
    const b = toBuild(spec)
    expect(b.apartment).toBeDefined()
    expect(b.drawn.wallTypeKey).toBe('concrete')
    expect(b.apartment!.plan.levels).toBe(5)
  })
  it('asks for what was not said', () => {
    const spec = parseDescription('apartment building')
    expect(nextQuestion(spec)?.id).toBe('apt-storeys')
    const s2 = answerQuestion(answerQuestion(spec, 'apt-storeys', '3'), 'podium', 'no')
    expect(nextQuestion(s2)?.id).toBe('suites')
  })
})

describe('a steel stud ground floor under the wood (the default)', () => {
  const steel = { ...base, ground: 'steel' as const, parkadeLevels: 2 }

  it('puts suites on the ground floor in steel stud, and wood above', () => {
    const p = planApartment(steel)
    expect(p.ground).toBe('steel')
    expect(p.firstWoodLevel).toBe(1)
    const ground = p.walls.filter((w) => w.level === 0)
    expect(ground.length).toBeGreaterThan(10)
    expect(ground.every((w) => w.steel)).toBe(true)
    expect(p.walls.filter((w) => w.level === 1).some((w) => w.steel)).toBe(false)
    expect(p.rooms.filter((r) => r.level === 0 && r.name.startsWith('Suite ')).length).toBe(8)
    expect(p.totalSuites).toBe(8 * 5)
  })

  it('puts the elevator in a central core', () => {
    const p = planApartment(steel)
    const lifts = p.openings.filter((o) => o.type === 'elevator')
    const W = Math.max(...p.walls.map((w) => Math.max(w.x1, w.x2)))
    for (const l of lifts) expect(Math.abs(l.x - W / 2)).toBeLessThan(W * 0.15)
  })

  it('enters the parkade through a roll-up gate far wider than a garage door, with a ramp down a level', () => {
    const p = planApartment(steel)
    const gate = p.openings.find((o) => o.label === 'Parkade gate')!
    expect(gate.subtype).toBe('Roll-up Gate')
    expect(gate.widthMm).toBeGreaterThanOrEqual(18 * FT)
    expect(gate.level).toBe(-1)
    const ramps = p.openings.filter((o) => o.type === 'ramp')
    expect(ramps.map((r) => r.level).sort((a, b) => a - b)).toEqual([-2, -1])
    for (const r of ramps) { expect(r.runMm).toBeGreaterThan(20 * FT); expect(r.faceTo).toBeTruthy() }
  })

  it('a concrete podium still holds no suites', () => {
    const p = planApartment({ ...base, ground: 'concrete' })
    expect(p.rooms.some((r) => r.level === 0 && r.name.startsWith('Suite '))).toBe(false)
    // Steel stud only round the vestibule in the lobby at grade.
    expect(p.walls.some((w) => w.steel && w.kind !== 'partition')).toBe(false)
  })
})

describe('the ground floor, described', () => {
  it('is steel stud unless a podium or wood to grade is said', () => {
    expect(toBuild(answerAllOf('4 storey apartment building')).apartment?.plan.ground).toBe('steel')
    expect(parseDescription('4 storey apartment, steel stud ground floor').groundFloor).toBe('steel')
    expect(parseDescription('4 storey apartment, first floor steel stud').groundFloor).toBe('steel')
    expect(parseDescription('4 storey apartment over a concrete podium').groundFloor).toBe('concrete')
  })

  it('asks what the ground floor is, steel suggested, and "no" builds wood to grade', () => {
    let spec = parseDescription('4 storey apartment building')
    let q = nextQuestion(spec)
    for (let i = 0; i < 20 && q && q.id !== 'podium'; i++) { spec = answerQuestion(spec, q.id, q.suggested ?? q.options?.[0]?.value ?? ''); q = nextQuestion(spec) }
    expect(q?.id).toBe('podium')
    expect(q?.suggested).toBe('steel')
    expect(toBuild(answerAllOf(answerQuestion(spec, 'podium', 'no'))).apartment?.plan.ground).toBe('wood')
  })
})

function answerAllOf(spec: ReturnType<typeof parseDescription> | string) {
  let s = typeof spec === 'string' ? parseDescription(spec) : spec
  for (let i = 0; i < 40; i++) { const q = nextQuestion(s); if (!q) break; s = answerQuestion(s, q.id, q.suggested ?? q.options?.[0]?.value ?? '') }
  return s
}
