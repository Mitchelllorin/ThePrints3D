import { describe, it, expect } from 'vitest'
import { shearWallEndPosts, splitEndPost, type ShearWall } from './shearWallEnds'

// A 4-storey wood box, 20 x 12 m, a corridor down the middle and one party
// wall each side, the same on every storey.
function box(levels: number[]): ShearWall[] {
  const out: ShearWall[] = []
  let key = 0
  for (const level of levels) {
    out.push(
      { key: key++, level, kind: 'outside', ax: 0, az: 0, bx: 20, bz: 0 },
      { key: key++, level, kind: 'outside', ax: 20, az: 0, bx: 20, bz: 12 },
      { key: key++, level, kind: 'outside', ax: 20, az: 12, bx: 0, bz: 12 },
      { key: key++, level, kind: 'outside', ax: 0, az: 12, bx: 0, bz: 0 },
      { key: key++, level, kind: 'corridor', ax: 0, az: 5, bx: 20, bz: 5 },
      { key: key++, level, kind: 'corridor', ax: 0, az: 7, bx: 20, bz: 7 },
      { key: key++, level, kind: 'suite', ax: 10, az: 0, bx: 10, bz: 5 },
      { key: key++, level, kind: 'suite', ax: 10, az: 7, bx: 10, bz: 12 },
    )
  }
  return out
}

describe('shear wall end posts', () => {
  it('puts one at each end of every shear wall, so every corner of the building has them', () => {
    const posts = shearWallEndPosts(box([1]), 'rods')
    expect(posts).toHaveLength(16)
    // Every corner of the outline: two walls meet there, each with its own end post.
    for (const [x, z] of [[0, 0], [20, 0], [20, 12], [0, 12]]) {
      const here = posts.filter((p) => {
        const w = box([1])[p.key]
        const px = p.end === 'start' ? w.ax : w.bx, pz = p.end === 'start' ? w.az : w.bz
        return px === x && pz === z
      })
      expect(here).toHaveLength(2)
    }
  })

  it('grows on the way down, as the CWC worked example does', () => {
    const posts = shearWallEndPosts(box([1, 2, 3, 4]), 'rods')
    const outsideAt = (lv: number) => posts.find((p) => p.key === (lv - 1) * 8)!.studs
    const partyAt = (lv: number) => posts.find((p) => p.key === (lv - 1) * 8 + 6)!.studs
    expect([4, 3, 2, 1].map(outsideAt)).toEqual([4, 4, 8, 8])
    expect([4, 3, 2, 1].map(partyAt)).toEqual([2, 2, 4, 6])
    const rodAt = (lv: number) => posts.find((p) => p.key === (lv - 1) * 8)!.tieIn
    expect(rodAt(4)).toBeLessThan(rodAt(1))
  })

  it('has no end where one line was traced in two pieces', () => {
    const walls: ShearWall[] = [
      { key: 0, level: 1, kind: 'corridor', ax: 0, az: 5, bx: 10, bz: 5 },
      { key: 1, level: 1, kind: 'corridor', ax: 10, az: 5, bx: 20, bz: 5 },
    ]
    const posts = shearWallEndPosts(walls, 'rods')
    expect(posts.map((p) => `${p.key}${p.end}`).sort()).toEqual(['0start', '1end'])
  })

  it('puts none in when left out, and says what it is round', () => {
    expect(shearWallEndPosts(box([1]), 'none')).toEqual([])
    const h = shearWallEndPosts(box([1]), 'holdowns')[0]
    expect(h.tie).toBe('holdowns')
    expect(h.load).toMatch(/holdown/)
    expect(h.load).toMatch(/engineer sizes it/)
  })

  it('splits round the rod: three at most outboard, the rest inboard', () => {
    expect(splitEndPost(14)).toEqual({ outer: 3, inner: 11 })
    expect(splitEndPost(4)).toEqual({ outer: 2, inner: 2 })
    expect(splitEndPost(2)).toEqual({ outer: 1, inner: 1 })
  })
})
