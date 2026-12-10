import { describe, it, expect } from 'vitest'
import { planApartment } from './apartmentPlan'
import { parseDescription } from './parseDescription'
import { answerQuestion, isApartment, isHouse, nextQuestion, toBuild } from './describePlan'

const FT = 304.8
const base = { woodStoreys: 4, parkadeLevels: 1, suitesPerFloor: 8, suiteRooms: true, shellThicknessMm: 5.5 * 25.4 }

describe('planApartment', () => {
  it('stacks wood storeys on the podium over P1, a double-loaded corridor on each', () => {
    const p = planApartment(base)
    expect(p.levels).toBe(5)
    expect(p.parkadeLevels).toBe(1)
    expect(p.firstWoodLevel).toBe(1)
    expect(p.totalSuites).toBe(32)
    expect(p.widthMm).toBeCloseTo((2 * 12 + 4 * 24) * FT)
    expect(p.depthMm).toBeCloseTo((2 * 28 + 6) * FT)
    for (let lv = 1; lv <= 4; lv++) {
      expect(p.walls.filter((w) => w.level === lv && w.kind === 'corridor')).toHaveLength(2)
      expect(p.walls.filter((w) => w.level === lv && w.kind === 'shell')).toHaveLength(4)
    }
    // The parkade is concrete and the electrical room: no suites, no wood framing.
    const concrete = new Set(['foundation', 'exit-core', 'vestibule', 'service'])
    expect(p.walls.filter((w) => w.level === 0).every((w) => concrete.has(w.kind))).toBe(true)
    expect(p.rooms.some((r) => r.level === 0 && r.name === 'Parkade P1')).toBe(true)
    // Level 1 on the podium slab, joists above.
    expect(p.floors.find((f) => f.level === 1)?.kind).toBe('suspended-slab')
    expect(p.floors.find((f) => f.level === 2)?.kind).toBe('joists')
  })

  it('numbers the suites by Level: 101 on Level 1, not the parkade', () => {
    const p = planApartment(base)
    expect(p.rooms.some((r) => r.level === 1 && r.name === 'Suite 101')).toBe(true)
    expect(p.rooms.some((r) => r.level === 4 && r.name === 'Suite 401')).toBe(true)
    expect(p.rooms.some((r) => /^Suite 5/.test(r.name))).toBe(false)
  })

  it('goes down to P3: three parkade levels, each with its own slab and stair cores', () => {
    const p = planApartment({ ...base, parkadeLevels: 3, woodStoreys: 6 })
    expect(p.levels).toBe(9)
    expect(p.firstWoodLevel).toBe(3)
    expect([0, 1, 2].map((lv) => p.rooms.find((r) => r.level === lv && r.name.startsWith('Parkade'))?.name)).toEqual(['Parkade P3', 'Parkade P2', 'Parkade P1'])
    expect(p.floors.find((f) => f.level === 0)?.kind).toBe('slab')
    expect(p.floors.find((f) => f.level === 1)?.kind).toBe('suspended-slab')
    expect(p.floors.find((f) => f.level === 3)?.kind).toBe('suspended-slab')
    // The deepest level's walls are the drawn project; the ones above it get theirs.
    expect(p.walls.filter((w) => w.level === 0 && w.kind === 'foundation')).toHaveLength(0)
    expect(p.walls.filter((w) => w.level === 1 && w.kind === 'foundation')).toHaveLength(4)
    expect(p.walls.filter((w) => w.level === 2 && w.kind === 'exit-core')).toHaveLength(4)
    // The ramp comes down to P1 only.
    const gates = p.openings.filter((o) => o.label.startsWith('Parkade gate'))
    expect(gates.map((g) => g.level)).toEqual([2])
  })

  it('reaches the stairs and elevator from the parkade through a vestibule at least 1.8 m long', () => {
    const p = planApartment({ ...base, parkadeLevels: 2 })
    for (const lv of [0, 1]) {
      const vest = p.rooms.filter((r) => r.level === lv && /Vestibule/.test(r.name))
      expect(vest).toHaveLength(2)
      for (const v of vest) expect(Math.abs(v.y2 - v.y1)).toBeGreaterThanOrEqual(1800)
      expect(p.rooms.some((r) => r.level === lv && r.name === 'Elevator vestibule')).toBe(true)
      expect(p.openings.filter((o) => o.level === lv && /vestibule door/.test(o.label)).every((o) => o.subtype === '1 h rated')).toBe(true)
      expect(p.openings.filter((o) => o.level === lv && /Exit stair door/.test(o.label)).every((o) => o.subtype === '1.5 h rated')).toBe(true)
    }
    // Not on the wood storeys: they open straight onto the corridor.
    expect(p.rooms.some((r) => r.level === 2 && /Vestibule/.test(r.name))).toBe(false)
  })

  it('stacks an electrical room on every floor, in the same spot', () => {
    const p = planApartment({ ...base, parkadeLevels: 2, woodStoreys: 5 })
    const elec = p.rooms.filter((r) => r.name === 'Electrical room')
    expect(elec).toHaveLength(7)
    expect(new Set(elec.map((r) => `${r.x1},${r.y1},${r.x2},${r.y2}`)).size).toBe(1)
    expect(p.openings.filter((o) => /Electrical room door/.test(o.label))).toHaveLength(7)
  })

  it('gives every suite a rated entry door off the corridor and windows outside', () => {
    const p = planApartment(base)
    const entries = p.openings.filter((o) => o.subtype === 'Suite Entry (20 min)')
    expect(entries).toHaveLength(32)
    const corridorYs = [28 * FT, 34 * FT]
    expect(entries.every((o) => corridorYs.some((y) => Math.abs(o.y - y) < 1))).toBe(true)
    const living = p.openings.filter((o) => /(patio|balcony) door/.test(o.label))
    expect(living).toHaveLength(32)
    expect(living.every((o) => o.subtype === 'Patio Slider')).toBe(true)
    expect(living.every((o) => o.y === 0 || Math.abs(o.y - p.depthMm) < 1)).toBe(true)
    const shut = planApartment({ ...base, balconies: false })
    expect(shut.openings.filter((o) => /living window/.test(o.label))).toHaveLength(32)
    expect(shut.balconies).toHaveLength(0)
  })

  it('a patio off every Level 1 suite, a balcony off every suite above, stacked', () => {
    const p = planApartment({ ...base, parkadeLevels: 2, woodStoreys: 5 })
    const patios = p.balconies.filter((b) => b.kind === 'patio')
    const decks = p.balconies.filter((b) => b.kind !== 'patio')
    expect(patios).toHaveLength(8)
    expect(patios.every((b) => b.level === 2 && !b.stack)).toBe(true)
    // One per suite on Level 2, each repeating up to Level 5.
    expect(decks).toHaveLength(8)
    expect(decks.every((b) => b.level === 3 && b.stack)).toBe(true)
    // On the outside wall's centre line, the living room's width less a foot each end.
    const s = 5.5 * 25.4 / 2
    expect(p.balconies.every((b) => Math.abs(b.y1 - s) < 1 || Math.abs(b.y1 - (p.depthMm - s)) < 1)).toBe(true)
    expect(decks[0].x2 - decks[0].x1).toBeCloseTo(10 * FT)
    // No balconies over the parkade.
    expect(p.balconies.some((b) => b.level < 2)).toBe(false)
  })

  it('has two exit stairs from the parkade to the top floor, and an elevator on every level', () => {
    const p = planApartment(base)
    const stairs = p.openings.filter((o) => o.type === 'stairs')
    expect(stairs).toHaveLength(2 * 4) // levels 0..3 climb to the next
    expect(p.openings.filter((o) => o.type === 'elevator')).toHaveLength(5)
    // The front door and the stairs' exits are at grade, on Level 1.
    expect(p.openings.find((o) => o.label === 'Front entrance')?.level).toBe(1)
    expect(p.openings.filter((o) => /^Exit door/.test(o.label)).map((o) => o.level)).toEqual([1, 1])
  })

  it('without a parkade, Level 1 is wood on a slab with its own front door', () => {
    const p = planApartment({ ...base, parkadeLevels: 0, woodStoreys: 3, suitesPerFloor: 7 })
    expect(p.levels).toBe(3)
    expect(p.firstWoodLevel).toBe(0)
    expect(p.walls.some((w) => w.kind === 'foundation' || w.kind === 'exit-core')).toBe(false)
    expect(p.openings.some((o) => o.label === 'Front entrance')).toBe(true)
    expect(p.totalSuites).toBe(21)
    expect(p.rooms.some((r) => r.level === 0 && r.name === 'Suite 101')).toBe(true)
  })

  it('reads a job saved with a podium as one parkade level', () => {
    expect(planApartment({ woodStoreys: 3, podium: true, suitesPerFloor: 6, suiteRooms: false, shellThicknessMm: 140 }).parkadeLevels).toBe(1)
  })

  it('leaves suites open when asked', () => {
    const p = planApartment({ ...base, suiteRooms: false })
    expect(p.walls.some((w) => w.kind === 'partition' && w.level === 2 && w.y1 !== w.y2 && w.x1 === w.x2 && w.y1 > 1000 && w.y1 < 28 * FT - 10 && w.y2 > 0)).toBe(false)
  })
})

describe('Describe it, multi-family', () => {
  it('asks the building questions, then builds the parkade and the wood storeys', () => {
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
    const s2 = answerQuestion(answerQuestion(spec, 'apt-storeys', '3'), 'parkade', '0')
    expect(nextQuestion(s2)?.id).toBe('suites')
    const s3 = answerQuestion(spec, 'parkade', '3')
    expect(s3.parkadeLevels).toBe(3)
  })
})
