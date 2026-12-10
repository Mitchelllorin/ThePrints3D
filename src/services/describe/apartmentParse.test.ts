import { describe, it, expect } from 'vitest'
import { parseDescription } from './parseDescription'

describe('reading a multi-family description', () => {
  it('reads an L of two wings, and a straight one', () => {
    for (const t of ['L-shaped apartment, 4 storeys', 'four storey condo in an L shape', 'apartment building with two wings']) {
      const s = parseDescription(t)
      expect(s.aptShape).toBe('L')
      expect(s.shape).toBeUndefined()
      expect(s.unclear).toEqual([])
    }
    expect(parseDescription('4 storey apartment, one straight wing').aptShape).toBe('bar')
    // A house in an L is still drawn.
    expect(parseDescription('L shaped house').shape).toBeDefined()
  })
  it('reads storeys, a podium and suites a floor', () => {
    const s = parseDescription('four storey apartment building over a concrete podium with 8 suites a floor')
    expect(s.buildingType).toBe('apartment')
    expect(s.aptStoreys).toBe(4)
    expect(s.parkadeLevels).toBe(1)
    expect(s.suitesPerFloor).toBe(8)
    expect(s.unclear).toEqual([])
  })
  it('reads a total instead, and no podium', () => {
    const s = parseDescription('3 storey condo, 24 units, no podium')
    expect(s.aptStoreys).toBe(3)
    expect(s.suitesTotal).toBe(24)
    expect(s.parkadeLevels).toBe(0)
  })
  it('reads how deep the parkade goes, and keeps it apart from the storeys', () => {
    const a = parseDescription('six storey apartment over three levels of underground parking, 12 suites a floor')
    expect(a.aptStoreys).toBe(6)
    expect(a.parkadeLevels).toBe(3)
    expect(a.unclear).toEqual([])
    const b = parseDescription('5 storey condo on a 2 level parkade')
    expect(b.aptStoreys).toBe(5)
    expect(b.parkadeLevels).toBe(2)
    const c = parseDescription('four storey rental building, parkade P1 to P3')
    expect(c.aptStoreys).toBe(4)
    expect(c.parkadeLevels).toBe(3)
    const d = parseDescription('apartment with 2 levels underground')
    expect(d.parkadeLevels).toBe(2)
  })
  it('leaves a house a house', () => {
    const s = parseDescription('two storey three bedroom house with a garage')
    expect(s.buildingType).toBe('house')
    expect(s.aptStoreys).toBeUndefined()
    expect(s.storeys).toBe(2)
  })
})
