import { describe, it, expect } from 'vitest'
import { levelLabel, levelOptionsFor, LEVEL_OPTIONS, MAX_LEVELS } from './traceLayers'

describe('storeys', () => {
  it('labels Ground, 2nd .. 7th floor', () => {
    expect(LEVEL_OPTIONS.map((l) => l.label)).toEqual(['Ground', '2nd floor', '3rd floor', '4th floor', '5th floor', '6th floor', '7th floor'])
    expect(MAX_LEVELS).toBe(7)
    expect(levelLabel(10)).toBe('11th floor')
  })
  it('offers the storeys in use plus the next one, at least two', () => {
    expect(levelOptionsFor(0).length).toBe(2)
    expect(levelOptionsFor(1).length).toBe(3)
    expect(levelOptionsFor(5).length).toBe(7)
    expect(levelOptionsFor(9).length).toBe(7)
    expect(levelOptionsFor(0, 3).length).toBe(4)
  })
})
