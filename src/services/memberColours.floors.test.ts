import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { buildFloorJoists, buildCeiling } from './framingGeometry'
import { applyMemberColours, memberKind, MEMBER_KEY } from './memberColours'
import { balconyFraming, FRAMING_INFO } from './balconyFraming'

describe('colour by member: floors, ceilings and balconies', () => {
  it('reads the floor, ceiling and balcony labels', () => {
    expect(memberKind({ member: 'joist', info: '2x10 · 16" OC' })).toBe('joist')
    expect(memberKind({ info: 'Rim joist · 2x10' })).toBe('rim')
    expect(memberKind({ info: 'Ceiling joist · 2x8' })).toBe('ceiling')
    expect(memberKind({ info: 'Flush beam · 3-ply LVL · 12\'-0" span' })).toBe('beam')
    expect(memberKind({ info: 'Opening header · 2-ply 2x10' })).toBe('header')
    expect(memberKind({ info: 'Trimmer joist · 2-ply 2x10' })).toBe('jack')
    expect(memberKind({ info: FRAMING_INFO.joist })).toBe('balcony')
    expect(memberKind({ info: FRAMING_INFO.rim })).toBe('rim')
    expect(memberKind({ info: FRAMING_INFO.header })).toBe('header')
    expect(memberKind({ info: FRAMING_INFO.blocking })).toBe('blocking')
    expect(memberKind({ info: FRAMING_INFO.sheathing })).toBeNull()
    expect(memberKind({ info: 'Joist hanger (galv.)' })).toBeNull()
    // The post under a flush beam is the load path, with its own colour.
    expect(memberKind({ info: 'Post under the beam · 6x6 or 3-ply 2x6, on a footing' })).toBe('post')
    // A wall's corner post is still a pack.
    expect(memberKind({ info: '2×4 corner post' })).toBe('pack')
  })

  const colourOf = (k: string) => new THREE.Color(MEMBER_KEY.find((m) => m.kind === k)!.color).getHex()
  const colours = (g: THREE.Object3D) => {
    const out = new Set<number>()
    g.traverse((o) => { if (o instanceof THREE.Mesh) out.add((o.material as THREE.MeshStandardMaterial).color.getHex()) })
    return out
  }

  it('paints a floor\'s joists and rim, and puts them back', () => {
    const g = buildFloorJoists({ lenX: 4, lenZ: 6, element: '2x10', ocM: 0.406 })
    const before = colours(g)
    applyMemberColours(g, true)
    const on = colours(g)
    expect(on.has(colourOf('joist'))).toBe(true)
    applyMemberColours(g, false)
    expect(colours(g)).toEqual(before)
  })

  it('hangs a board-only ceiling on resilient channel, painted with the ceiling framing', () => {
    const g = buildCeiling({ lenX: 4, lenZ: 6, ocM: 0.406, joist: { width: 0, depth: 0, color: '#fff' }, channels: { ocM: 0.406 } })
    const rc = g.children.filter((m) => /Resilient channel/.test(String(m.userData.info)))
    expect(rc.length).toBe(10) // 4 m across at 16"
    const board = g.children.find((m) => /drywall/.test(String(m.userData.info)))!
    expect(board.position.y).toBeLessThan(-0.0127)
    applyMemberColours(g, true)
    expect(colours(g).has(colourOf('ceiling'))).toBe(true)
    // No channel asked for, board only, as before.
    expect(buildCeiling({ lenX: 4, lenZ: 6, ocM: 0.406, joist: { width: 0, depth: 0, color: '#fff' } }).children).toHaveLength(1)
  })

  it('paints ceiling joists', () => {
    const g = buildCeiling({ lenX: 4, lenZ: 4, ocM: 0.406, joist: { width: 0.038, depth: 0.184, color: '#d9b77e', info: 'Ceiling joist · 2x8' } })
    applyMemberColours(g, true)
    expect(colours(g).has(colourOf('ceiling'))).toBe(true)
  })
})

describe('balconyFraming', () => {
  const ms = balconyFraming({ alongM: 3, deepM: 1.83, wallTM: 0.15 })
  const of = (k: string) => ms.filter((m) => m.kind === k)

  it('cantilevers 2x10s at 16" with a back-span twice the reach', () => {
    const j = of('joist')
    expect(j.length).toBe(Math.ceil((3 - 0.038) / 0.406) + 1)
    for (const m of j) {
      if (m.dir !== 'out') throw new Error('joists run out from the wall')
      expect(-m.n0).toBeCloseTo(2 * 1.83)
      expect(m.n1).toBeCloseTo(1.83 - 0.038)
    }
  })

  it('has a doubled header at the back-span, blocking in the wall line between every joist, and a rim', () => {
    expect(of('header')).toHaveLength(2)
    expect(of('blocking')).toHaveLength(of('joist').length - 1)
    expect(of('rim')).toHaveLength(1)
    for (const b of of('blocking')) if (b.dir === 'along') expect(b.n).toBeCloseTo(-0.075)
  })

  it('decks it with plywood and a membrane over the framing', () => {
    const ply = of('sheathing')[0], mem = of('membrane')[0]
    expect(mem.topDown).toBe(0)
    expect(ply.topDown).toBeCloseTo(mem.depth)
    for (const m of of('joist')) expect(m.topDown).toBeCloseTo(ply.topDown + ply.depth)
  })
})
