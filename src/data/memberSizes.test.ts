/**
 * Every wall size used on a multi-family job is on offer, wood and steel, and
 * each one frames at its real depth (Mitchell, 13 Dec 2026).
 */
import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { WALL_TYPES, wallTypesOf, wallTypeDepthM, masonryWallTypes } from './members'
import { WALL_THICKNESS_M, wallFramingSpec } from '../services/constructionCode'
import { defaultWallTypeForRole, FRAMING_TO_WALLTYPE } from '../store/useFloorplanLocalStore'
import { buildWallFraming } from '../services/framingGeometry'
import { wallNameplate } from '../services/nameplate'

describe('wall sizes on offer', () => {
  it('offers wood 2x4 to 2x12, then the double 2x4 party wall', () => {
    expect(wallTypesOf('wood').map((t) => t.key)).toEqual(['wood-2x4', 'wood-2x6', 'wood-2x8', 'wood-2x10', 'wood-2x12', 'wood-2x4-double'])
  })

  it('offers steel 1-5/8, 2-1/2, 3-5/8, 6 and 8, then the double 3-5/8 party wall', () => {
    expect(wallTypesOf('steel').map((t) => t.key)).toEqual(['steel-1-5-8', 'steel-2-1-2', 'steel-3-5-8', 'steel-6', 'steel-8', 'steel-3-5-8-double'])
  })

  it('names the material first, so wood and steel never read alike', () => {
    for (const t of wallTypesOf('wood')) expect(t.label.startsWith('Wood ')).toBe(true)
    for (const t of wallTypesOf('steel')) expect(t.label.startsWith('Steel ')).toBe(true)
    expect(masonryWallTypes().every((t) => t.isMasonry)).toBe(true)
  })

  it('every framed wall renders at its stud member\'s real depth', () => {
    for (const t of WALL_TYPES) {
      if (t.isMasonry) continue
      expect(WALL_THICKNESS_M[t.key], t.key).toBeCloseTo(wallTypeDepthM(t.key)!, 3)
    }
    expect(WALL_THICKNESS_M['wood-2x10']).toBeCloseTo(9.25 * 0.0254, 4)
    expect(WALL_THICKNESS_M['wood-2x12']).toBeCloseTo(11.25 * 0.0254, 4)
    expect(WALL_THICKNESS_M['steel-2-1-2']).toBeCloseTo(2.5 * 0.0254, 4)
  })

  it('every stud wall maps to an engine wall type', () => {
    for (const t of WALL_TYPES) if (!t.isMasonry) expect(FRAMING_TO_WALLTYPE[t.key], t.key).toBeDefined()
  })

  it('resolves the new sizes', () => {
    expect(wallFramingSpec('wood-2x12', 'exterior-bearing')).toMatchObject({ material: 'wood', studSize: '2x12' })
    expect(wallFramingSpec('steel-2-1-2', 'partition')).toMatchObject({ material: 'steel', steelWidth: '2-1/2' })
  })
})

describe('defaults by wall type', () => {
  it('exterior 2x8, plumbing 2x6, everything else 2x4', () => {
    expect(defaultWallTypeForRole('exterior-bearing')).toBe('wood-2x8')
    expect(defaultWallTypeForRole('interior-plumbing')).toBe('wood-2x6')
    expect(defaultWallTypeForRole('interior-bearing')).toBe('wood-2x4')
    expect(defaultWallTypeForRole('interior-non-bearing')).toBe('wood-2x4')
    expect(defaultWallTypeForRole('partition')).toBe('wood-2x4')
  })
})

describe('what the members say they are', () => {
  const infos = (g: THREE.Group) => {
    const out: string[] = []
    g.traverse((o) => { if (o instanceof THREE.Mesh && typeof o.userData.info === 'string') out.push(o.userData.info) })
    return out
  }

  it('a 2x10 and a 2x12 wall name their size', () => {
    expect(infos(buildWallFraming({ length: 3, height: 2.4, thickness: WALL_THICKNESS_M['wood-2x10'] }))).toContain('2×10 wood stud')
    expect(infos(buildWallFraming({ length: 3, height: 2.4, thickness: WALL_THICKNESS_M['wood-2x12'] }))).toContain('2×12 wood stud')
  })

  it('a steel stud names its web as well as its gauge', () => {
    const got = infos(buildWallFraming({ length: 3, height: 2.4, thickness: WALL_THICKNESS_M['steel-6'], material: 'steel', steelGauge: '18' }))
    expect(got).toContain('6" 18ga steel stud')
  })

  it('the data plate gives a 2x12 its real depth', () => {
    const f = wallNameplate({ framingType: 'wood-2x12', lengthM: 3, activeUnit: 'in', lengthFormat: 'decimal' } as Parameters<typeof wallNameplate>[0])
    expect(f.find((x) => x.key === 'member')?.value).toBe('2×12')
    expect(f.find((x) => x.key === 'depth')?.value).not.toBeNull()
  })
})

describe('stud spacing', () => {
  const studs = (spacingIn: number) => {
    let n = 0
    buildWallFraming({ length: 4.8768, height: 2.4, thickness: 0.0889, spacingM: spacingIn * 0.0254 })
      .traverse((o) => { if (o instanceof THREE.Mesh && o.userData.info === '2×4 wood stud') n++ })
    return n
  }
  it('8" on centre frames about twice the studs of 16"', () => {
    const at8 = studs(8), at16 = studs(16), at24 = studs(24)
    expect(at8).toBeGreaterThan(at16)
    expect(at16).toBeGreaterThan(at24)
    expect(at8 - at16).toBeGreaterThanOrEqual(6)
  })
})
