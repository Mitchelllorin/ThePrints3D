import { describe, it, expect } from 'vitest'
import {
  autoCallouts, autoSections, boxPlanes, keynoteText, keynotesIn, keynotesOnSection, openCallout,
  frameFrom, sheetFor, spotBox, spotCallout, spreadOut, type MemberSample,
} from './printDetails'

const m = (info: string, min: [number, number, number], max: [number, number, number], extra: Partial<MemberSample> = {}): MemberSample =>
  ({ info, box: { min, max }, ...extra })

/** A little wall: a slab, a bottom plate with a bolt, studs, a window header, a top plate, a rafter. */
function wall(): MemberSample[] {
  return [
    m('Concrete slab · 4"', [-1, -0.1, -1], [5, 0, 4], { layer: 'floors' }),
    m('1/2" anchor bolt, 100 mm into the concrete, nut and washer (BCBC 9.23.6.1)', [0.5, -0.1, 0], [0.52, 0.05, 0.02], { layer: 'framing' }),
    m('1/2" anchor bolt, 100 mm into the concrete, nut and washer (BCBC 9.23.6.1)', [2.5, -0.1, 0], [2.52, 0.05, 0.02], { layer: 'framing' }),
    m('2x6 bottom plate', [0, 0, 0], [4, 0.04, 0.14], { role: 'bottom plate', layer: 'framing' }),
    m('2x6 wood stud', [0, 0.04, 0], [0.04, 2.36, 0.14], { role: 'stud', layer: 'framing' }),
    m('2x6 king stud', [1.0, 0.04, 0], [1.04, 2.36, 0.14], { role: 'king stud', layer: 'framing' }),
    m('2x6 jack stud', [1.04, 0.04, 0], [1.08, 2.0, 0.14], { role: 'jack stud', layer: 'framing' }),
    m('2x10 header, 2-ply', [1.04, 2.0, 0], [2.0, 2.24, 0.14], { role: 'header', layer: 'framing' }),
    m('2x10 header, 2-ply', [3.0, 2.0, 0], [3.96, 2.24, 0.14], { role: 'header', layer: 'framing' }),
    m('2x6 top plate', [0, 2.36, 0], [4, 2.44, 0.14], { role: 'top plate', layer: 'framing' }),
    m('Rafter · 6:12', [-0.4, 2.3, 0], [2, 3.5, 0.04], { layer: 'roof' }),
  ]
}

describe('details like a set of prints', () => {
  it('numbers details onto D sheets, six to a sheet', () => {
    expect(sheetFor(1)).toBe('D1')
    expect(sheetFor(6)).toBe('D1')
    expect(sheetFor(7)).toBe('D2')
  })

  it('keeps a keynote to the part, not its aside', () => {
    expect(keynoteText('1/2" anchor bolt, 100 mm into the concrete')).toBe('1/2" anchor bolt')
    expect(keynoteText('Ceiling drywall · 5/8"')).toBe('Ceiling drywall · 5/8"')
    expect(keynoteText('Post under the beam (6x6)')).toBe('Post under the beam')
    expect(keynoteText('x'.repeat(60)).length).toBeLessThanOrEqual(34)
  })

  it('puts one TYP. bubble on headers that are the same, numbered from 1', () => {
    const c = autoCallouts(wall())
    const headers = c.filter((x) => x.kind === 'header')
    expect(headers).toHaveLength(1)
    expect(headers[0].count).toBe(2)
    expect(c.map((x) => x.mark)).toEqual(c.map((_, i) => String(i + 1)))
    expect(c.every((x) => x.sheet === 'D1')).toBe(true)
  })

  it('finds the sill, the top plate and the eave off the model', () => {
    const kinds = autoCallouts(wall()).map((x) => x.kind)
    expect(kinds).toContain('sill')
    expect(kinds).toContain('top')
    expect(kinds).toContain('eave')
  })

  it('puts the eave at the rafter end further from the middle', () => {
    const eave = autoCallouts(wall()).find((x) => x.kind === 'eave')!
    // The building runs 0..4 with the slab to 5; the rafter's outer end is at -0.4.
    expect(eave.box.min[0]).toBeLessThan(0)
  })

  it('adds a party wall detail once, typical at the rest', () => {
    const c = autoCallouts(wall(), [[1, 0, 1], [3, 0, 1]])
    const party = c.filter((x) => x.kind === 'party')
    expect(party).toHaveLength(1)
    expect(party[0].count).toBe(2)
  })

  it('lists the parts in a detail once each, top to bottom', () => {
    const header = autoCallouts(wall()).find((x) => x.kind === 'header')!
    const k = keynotesIn(header.box, wall())
    const texts = k.map((x) => x.text)
    expect(texts).toContain('2x10 header')
    expect(texts).toContain('2x6 top plate')
    expect(new Set(texts).size).toBe(texts.length)
    for (let i = 1; i < k.length; i++) expect(k[i - 1].at[1]).toBeGreaterThanOrEqual(k[i].at[1])
    expect(k.map((x) => x.n)).toEqual(k.map((_, i) => i + 1))
  })

  it('puts each keynote inside the detail box', () => {
    const box = spotBox([1.5, 2.1, 0.07])
    for (const k of keynotesIn(box, wall())) {
      for (let i = 0; i < 3; i++) {
        expect(k.at[i]).toBeGreaterThanOrEqual(box.min[i] - 1e-9)
        expect(k.at[i]).toBeLessThanOrEqual(box.max[i] + 1e-9)
      }
    }
  })

  it('names a tapped spot after the part it is on', () => {
    const c = spotCallout([1.5, 2.1, 0.07], 7, wall())
    expect(c.mark).toBe('7')
    expect(c.sheet).toBe('D2')
    expect(c.title.toLowerCase()).toContain('header')
  })

  it('cuts sections A and B through the middle, A across the long side', () => {
    const s = autoSections(wall())
    expect(s.map((x) => x.mark)).toEqual(['A', 'B'])
    // The wall runs along x, so A cuts at a constant x.
    expect(s[0].section!.plane[0]).not.toBe(0)
    expect(s[1].section!.plane[2]).not.toBe(0)
  })

  it('opens a section with one plane, a camera and what the cut passes through', () => {
    const [a] = autoSections(wall())
    const v = openCallout(a, wall())
    expect(v.planes).toHaveLength(1)
    expect(v.view).not.toBeNull()
    const texts = v.keynotes.map((x) => x.text)
    expect(texts).toContain('2x6 top plate')
    expect(texts).toContain('2x6 bottom plate')
  })

  it('keeps what is in the box with six planes', () => {
    const b = spotBox([0, 1, 0])
    const planes = boxPlanes(b)
    const keeps = (p: number[]) => planes.every(([nx, ny, nz, k]) => nx * p[0] + ny * p[1] + nz * p[2] + k >= 0)
    expect(keeps([0, 1, 0])).toBe(true)
    expect(keeps([2, 1, 0])).toBe(false)
    expect(keeps([0, 3, 0])).toBe(false)
  })

  it('stands the camera back far enough to see the whole box', () => {
    const box = { min: [0, 0, 0] as [number, number, number], max: [10, 3, 0.5] as [number, number, number] }
    const pose = frameFrom(box, [0, 0, 1], 0.5625, 55)
    // A 10 m wide face on a tall phone needs the camera well back.
    expect(pose.position[2]).toBeGreaterThan(15)
    expect(pose.target).toEqual([5, 1.5, 0.25])
  })

  it('spreads the bubbles: a later condition takes its instance furthest from the rest', () => {
    const f = (x: number, key: string) => ({ kind: 'header' as const, title: key, key, at: [x, 0, 0] as [number, number, number], box: spotBox([x, 0, 0]) })
    const out = spreadOut([[f(0, 'a')], [f(0.5, 'b'), f(8, 'b'), f(3, 'b')]])
    expect(out[1].at[0]).toBe(8)
    expect(out[1].count).toBe(3)
    expect(out[1].typical).toBe(true)
    expect(out[0].typical).toBe(false)
  })

  it('finds what a section plane passes through', () => {
    const k = keynotesOnSection([-1, 0, 0, 1.5], wall())
    expect(k.map((x) => x.text)).toContain('2x10 header')
    expect(k.map((x) => x.text)).not.toContain('2x6 king stud')
  })
})
