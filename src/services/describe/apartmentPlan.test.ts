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
    expect(p.widthMm).toBeCloseTo((2 * 12 + 4 * 24) * FT)
    expect(p.depthMm).toBeCloseTo((2 * 28 + 6) * FT)
    for (let lv = 1; lv <= 4; lv++) {
      expect(p.walls.filter((w) => w.level === lv && w.kind === 'corridor')).toHaveLength(2)
      expect(p.walls.filter((w) => w.level === lv && w.kind === 'shell')).toHaveLength(4)
    }
    // The podium is concrete only: no suites, no wood.
    expect(p.walls.filter((w) => w.level === 0).every((w) => w.kind === 'podium')).toBe(true)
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
    expect(p.openings.some((o) => o.label === 'Parkade door')).toBe(true)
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
