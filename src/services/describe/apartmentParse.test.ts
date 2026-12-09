import { describe, it, expect } from 'vitest'
import { parseDescription } from './parseDescription'

describe('reading a multi-family description', () => {
  it('reads storeys, podium and suites a floor', () => {
    const s = parseDescription('four storey apartment building over a concrete podium with 8 suites a floor')
    expect(s.buildingType).toBe('apartment')
    expect(s.aptStoreys).toBe(4)
    expect(s.podium).toBe(true)
    expect(s.suitesPerFloor).toBe(8)
    expect(s.unclear).toEqual([])
  })
  it('reads a total instead, and no podium', () => {
    const s = parseDescription('3 storey condo, 24 units, no podium')
    expect(s.aptStoreys).toBe(3)
    expect(s.suitesTotal).toBe(24)
    expect(s.podium).toBe(false)
  })
  it('leaves a house a house', () => {
    const s = parseDescription('two storey three bedroom house with a garage')
    expect(s.buildingType).toBe('house')
    expect(s.aptStoreys).toBeUndefined()
    expect(s.storeys).toBe(2)
  })
})
