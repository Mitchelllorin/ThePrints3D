/**
 * THE ROOMS AND SERVICES THAT GO IN WITH A BUILDING ARE OPTIONS (Mitchell,
 * 15 Dec 2026): each one can be left out on its own, from the list or by
 * saying so, and nothing else changes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import { parseDescription, type DescribeSpec } from '../services/describe/parseDescription'
import { answerQuestion, apartmentPlanFor, nextQuestion, questionFor, summarize, toBuild } from '../services/describe/describePlan'
import type { ApartmentLayout, AptExtra } from '../services/describe/apartmentPlan'

const CONCRETE = '4 storey apartment over a concrete podium, 8 suites a floor'
const STEEL = '4 storey apartment, steel stud ground floor, 1 level parkade, 8 suites a floor'
const WOOD = '4 storey apartment, no podium, 8 suites a floor'
const SHAPED = `${CONCRETE}, L shaped`
const s = () => useAppStore.getState()

/** How much of each extra a plan has. */
const COUNT: Record<AptExtra, (p: ApartmentLayout) => number> = {
  garbage: (p) => [...p.rooms.map((r) => r.name), ...p.openings.map((o) => o.label)].filter((n) => /garbage/i.test(n)).length,
  bikes: (p) => [...p.rooms.map((r) => r.name), ...p.openings.map((o) => o.label)].filter((n) => /bike/i.test(n)).length,
  'service-rooms': (p) => p.rooms.filter((r) => /^(Electrical|Mechanical) room$/.test(r.name)).length + (p.fixtures ?? []).filter((f) => /^(Electrical|Mechanical) room$/.test(f.suite)).length,
  closets: (p) => p.walls.filter((w) => w.kind === 'service-closet').length + (p.fixtures ?? []).filter((f) => f.suite === 'Electrical closet').length,
  standpipes: (p) => (p.fixtures ?? []).filter((f) => f.type === 'standpipe').length,
  extinguishers: (p) => (p.fixtures ?? []).filter((f) => f.type === 'fire-extinguisher').length,
}
const KEYS = Object.keys(COUNT) as AptExtra[]
const listed = (spec: DescribeSpec) => summarize(spec).filter((i) => i.key.startsWith('extra-')).map((i) => i.key.slice(6))

beforeEach(() => { s().clearWorkspace() })

describe('the rooms and services that go in with a building', () => {
  for (const said of [CONCRETE, STEEL, WOOD, SHAPED]) {
    it(`lists exactly what is laid out, and leaves out only the one picked: ${said}`, () => {
      const spec = parseDescription(said)
      const full = apartmentPlanFor(spec)
      const there = KEYS.filter((k) => COUNT[k](full) > 0)
      expect(listed(spec).sort()).toEqual([...there].sort())
      for (const k of there) {
        const q = questionFor(spec, `extra-${k}`)!
        expect(q.current).toBe('yes')
        const out = answerQuestion(spec, q.id, 'no')
        const plan = apartmentPlanFor(out)
        for (const j of there) expect(COUNT[j](plan), `${j} with ${k} out`).toBe(j === k ? 0 : COUNT[j](full))
        expect(plan.totalSuites).toBe(full.totalSuites)
        expect(plan.openings.filter((o) => o.type === 'stairs')).toEqual(full.openings.filter((o) => o.type === 'stairs'))
        // Every door still goes somewhere: no two rooms or doors share a spot.
        const spots = plan.openings.map((o) => `${o.level}|${Math.round(o.x)}|${Math.round(o.y)}`)
        expect(new Set(spots).size).toBe(spots.length)
        const back = answerQuestion(out, q.id, 'yes')
        expect(back.leaveOut).toBeUndefined()
        expect(apartmentPlanFor(back)).toEqual(full)
      }
    })
  }

  it('makes storage of the garbage and bike rooms on a wood ground floor', () => {
    const plan = apartmentPlanFor(parseDescription(`${WOOD}, no garbage room or bike room`))
    const at = plan.rooms.filter((r) => r.level === 0).map((r) => r.name)
    expect(at).toContain('Storage (east, front)')
    expect(at).toContain('Storage (west)')
    expect(plan.openings.some((o) => o.level === 0 && o.label === 'Storage door (west)')).toBe(true)
  })

  it('is never asked, and is not listed on an outline drawn by hand', () => {
    expect(listed(answerQuestion(parseDescription(CONCRETE), 'apt-shape', 'draw'))).toEqual([])
  })

  it('reads them said in the description', () => {
    const cases: Array<[string, AptExtra[], number | undefined]> = [
      ['no bike room', ['bikes'], undefined],
      ['no garbage room or standpipes', ['garbage', 'standpipes'], undefined],
      ['without an electrical closet', ['closets'], undefined],
      ['no bike room, standpipes or fire extinguishers', ['bikes', 'standpipes', 'extinguishers'], undefined],
      ['no electrical or mechanical rooms', ['service-rooms'], undefined],
      ['no stairwell windows or bike room', ['bikes'], 0],
      ['no bike room and no stair windows', ['bikes'], 0],
      ['no bike room and a garbage room', ['bikes'], undefined],
      ['with a bike room', [], undefined],
    ]
    for (const [words, out, windows] of cases) {
      const spec = parseDescription(`${CONCRETE}, ${words}`)
      expect([...(spec.leaveOut ?? [])].sort(), words).toEqual([...out].sort())
      expect(spec.stairWindowFloors, words).toBe(windows)
      expect(spec.unclear, words).toEqual([])
      expect(spec.openings, words).toEqual([])
      expect(spec.aptStoreys, words).toBe(4)
    }
  })

  it('builds without what was left out', () => {
    let spec = parseDescription(`${CONCRETE}, no standpipes or fire extinguishers`)
    for (let q = nextQuestion(spec); q; q = nextQuestion(spec)) {
      expect(q.id).not.toMatch(/^extra-/)
      spec = answerQuestion(spec, q.id, q.id === 'layout' ? 'rooms' : q.suggested)
    }
    s().buildFromDescription(toBuild(spec))
    const types = new Set(s().placedObjects.map((o) => o.type))
    expect(types.has('standpipe')).toBe(false)
    expect(types.has('fire-extinguisher')).toBe(false)
    expect(types.has('panel-box')).toBe(true)
  })
})
