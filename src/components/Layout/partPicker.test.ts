import { describe, expect, it } from 'vitest'
import { canFail, groupParts, matches, randomLineup, randomPick, type PickPart } from './ramp-strip/PartPicker'
import { randomPart, randomSet } from './ramp-strip/RampStrip'

const P: PickPart[] = [
  { id: 'g1', label: 'LVL 1-3/4 × 9-1/4', group: 'Beams and headers', holds: true },
  { id: 'b1', label: 'Parallam PSL 3-1/2 × 19', group: 'Beams and headers', maker: 'Weyerhaeuser', partNo: '2.2E' },
  { id: 'j1', label: 'Wood 2×10', group: 'Joists', holds: true },
  { id: 'b2', label: 'LVL 1-3/4 × 11-1/2', group: 'Beams and headers', maker: 'West Fraser', partNo: '3000Fb 1.9E' },
  { id: 'r1', label: 'SolidStart LSL 1-3/4 × 9-1/2', group: 'Rim board', maker: 'LP Building Solutions', partNo: '1.35E' },
]

describe('the family part picker', () => {
  it('groups by type in the order given, branded first inside each group', () => {
    const g = groupParts(P)
    expect(g.map((x) => x.group)).toEqual(['Beams and headers', 'Joists', 'Rim board'])
    expect(g[0].parts.map((p) => p.id)).toEqual(['b1', 'b2', 'g1'])
  })

  it('searches the name, the maker, the part number and the type', () => {
    expect(groupParts(P, 'weyer').flatMap((g) => g.parts.map((p) => p.id))).toEqual(['b1'])
    expect(groupParts(P, '3000fb').flatMap((g) => g.parts.map((p) => p.id))).toEqual(['b2'])
    expect(groupParts(P, 'rim').flatMap((g) => g.parts.map((p) => p.id))).toEqual(['r1'])
    expect(matches(P[0], 'lvl 9-1/4')).toBe(true)
    expect(groupParts(P, 'nothing like it')).toEqual([])
  })

  it('Random only lands on parts that can fail, and never the same one twice in a row', () => {
    let last: string | undefined
    for (let i = 0; i < 200; i++) {
      const id = randomPick(P, last)!
      expect(canFail(P.find((p) => p.id === id)!)).toBe(true)
      expect(id).not.toBe(last)
      last = id
      const strip = randomPart(P, last)!
      expect(['b1', 'b2', 'r1']).toContain(strip)
      expect(strip).not.toBe(last)
    }
  })

  it("Random fills a Battle with parts that can fail, never the line-up it had", () => {
    let last: string[] = ['b1', 'b2']
    for (let i = 0; i < 100; i++) {
      const next = randomLineup(P, 2, last)
      expect(next).toHaveLength(2)
      expect(next.every((id) => ['b1', 'b2', 'r1'].includes(id))).toBe(true)
      expect([...next].sort()).not.toEqual([...last].sort())
      const strip = randomSet(P, 2, next)
      expect([...strip].sort()).not.toEqual([...next].sort())
      last = next
    }
  })
})
