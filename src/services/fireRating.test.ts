import { describe, it, expect } from 'vitest'
import { FIRE_RATINGS, nextRating, shortRating, isPartyWall } from './fireRating'

describe('fire rating cycle', () => {
  it('goes not rated -> 45 min -> 1 h -> 2 h -> not rated', () => {
    let r: string | undefined = undefined
    const seen: (string | null)[] = []
    for (let k = 0; k < 4; k++) { r = nextRating(r); seen.push(shortRating(r)) }
    expect(seen).toEqual(['45 min', '1 h', '2 h', null])
  })
  it('steps on from a generated rating with its clause', () => {
    expect(nextRating('1 h corridor separation (BCBC 3.3.4.2)')).toBe(FIRE_RATINGS[2])
    expect(nextRating('2 h podium (BCBC 3.2.1.2)')).toBeUndefined()
  })
  it('a hand-picked 1 h matches the generated suite wall text', () => {
    expect(FIRE_RATINGS[1]).toBe('1 h fire separation (BCBC 3.3.4.2)')
  })
  it('an unknown rating clears', () => {
    expect(shortRating('rated assembly')).toBe('Rated')
    expect(nextRating('rated assembly')).toBeUndefined()
  })
  it('names party walls', () => {
    expect(isPartyWall('suite-separation', '1 h fire separation')).toBe(true)
    expect(isPartyWall('suite-separation', undefined)).toBe(false)
    expect(isPartyWall('corridor', '1 h corridor separation')).toBe(false)
  })
})
