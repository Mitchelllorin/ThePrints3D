import { describe, it, expect } from 'vitest'
import { levelLabel, levelOptionsFor, gradeLevel, LEVEL_OPTIONS, MAX_LEVELS, type LevelNaming } from './traceLayers'

describe('storeys', () => {
  it('a house: Ground, 2nd .. 10th floor', () => {
    expect(LEVEL_OPTIONS.slice(0, 7).map((l) => l.label)).toEqual(['Ground', '2nd floor', '3rd floor', '4th floor', '5th floor', '6th floor', '7th floor'])
    expect(MAX_LEVELS).toBe(10)
    expect(levelLabel(10)).toBe('11th floor')
  })
  it('offers the storeys in use plus the next one, at least two', () => {
    expect(levelOptionsFor(0).length).toBe(2)
    expect(levelOptionsFor(1).length).toBe(3)
    expect(levelOptionsFor(5).length).toBe(7)
    expect(levelOptionsFor(12).length).toBe(10)
    expect(levelOptionsFor(0, 3).length).toBe(4)
  })
  it('a multi-family job: P3, P2, P1 going down, Level 1 on the podium', () => {
    const n: LevelNaming = { belowGrade: 3, style: 'levels' }
    expect([0, 1, 2, 3, 4, 8].map((l) => levelLabel(l, n))).toEqual(['P3', 'P2', 'P1', 'Level 1', 'Level 2', 'Level 6'])
    expect(gradeLevel(n)).toBe(3)
    // Every parkade level, Level 1 and Level 2 at least.
    expect(levelOptionsFor(0, 0, n).map((o) => o.label)).toEqual(['P3', 'P2', 'P1', 'Level 1', 'Level 2'])
  })
  it('the roof level, where a doghouse stands, is Roof: offered, but nothing above it', () => {
    const n: LevelNaming = { belowGrade: 2, style: 'levels', roofLevel: 6 }
    expect([1, 2, 5, 6].map((l) => levelLabel(l, n))).toEqual(['P1', 'Level 1', 'Level 4', 'Roof'])
    expect(levelOptionsFor(6, 0, n).map((o) => o.label).slice(-2)).toEqual(['Level 4', 'Roof'])
    // Six wood storeys over four parkade levels: the roof sits one past them.
    expect(levelOptionsFor(10, 0, { belowGrade: 4, style: 'levels', roofLevel: 10 }).at(-1)?.label).toBe('Roof')
  })
  it('on grade, a multi-family job still counts Level 1, Level 2', () => {
    expect(levelLabel(0, { belowGrade: 0, style: 'levels' })).toBe('Level 1')
    expect(levelLabel(5, { belowGrade: 0, style: 'levels' })).toBe('Level 6')
  })
})
