import { describe, it, expect } from 'vitest'
import { buildWallFraming } from './framingGeometry'
import { framingNameplates } from './framingNameplates'
import { shearWallEndPosts } from './shearWallEnds'

const wall = (extra: Partial<Parameters<typeof buildWallFraming>[0]> = {}) => buildWallFraming({
  length: 4.8, height: 2.44, thickness: 0.14, spacingM: 0.4064,
  openings: [{ centerM: 2.4, widthM: 1.2, type: 'window', sillHeightM: 0.9, headHeightM: 2.03 }],
  ...extra,
} as Parameters<typeof buildWallFraming>[0])

describe('Name the framing', () => {
  it('names what is round an opening, in the words a framer uses', () => {
    const titles = framingNameplates(wall()).map((p) => p.title)
    expect(titles).toContain('Header')
    expect(titles.filter((t) => t === 'King stud')).toHaveLength(2)
    expect(titles.some((t) => /^Jack stud/.test(t))).toBe(true)
    expect(titles.some((t) => /^Short studs? · |^Short stud$/.test(t))).toBe(true)
    expect(titles.some((t) => /under the sill$/.test(t))).toBe(true)
    expect(titles).toContain('Sill')
    expect(titles.join(' ')).not.toMatch(/cripple/i)
  })

  it('names a holdown and its post on an engineered house wall', () => {
    const posts = shearWallEndPosts([{ key: 0, level: 0, kind: 'house', ax: 0, az: 0, bx: 4.8, bz: 0 }], 'holdowns')
    expect(posts).toHaveLength(2)
    expect(posts.every((p) => p.studs === 2 && p.tie === 'holdowns' && p.tieIn === 0.625)).toBe(true)
    const g = wall({ openings: [], packs: posts.map((p) => ({ atM: p.atFrac * 4.8, studs: p.studs, end: p.end, tie: p.tie, tieIn: p.tieIn })) } as never)
    const titles = framingNameplates(g).map((p) => p.title)
    expect(titles.filter((t) => t === 'Holdown')).toHaveLength(2)
    expect(titles.filter((t) => t === 'Holdown post · 2-ply')).toHaveLength(2)
  })
})
