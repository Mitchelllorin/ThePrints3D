import { describe, it, expect } from 'vitest'
import { ceilingToApply, describeSetHeights, readLevelDatums, readSetHeights } from './setHeights'

const IN = 25.4

describe('readLevelDatums', () => {
  it('reads floor marks off a section', () => {
    const d = readLevelDatums(`MAIN FLOOR 100'-0" UPPER FLOOR 109'-1 1/8"`)
    expect(d.map((x) => x.kind)).toEqual(['floor', 'floor'])
    expect(d[1].mm).toBeCloseTo((109 * 12 + 1.125) * IN, 3)
  })

  it('reads a ceiling note with the value first', () => {
    const d = readLevelDatums(`BEDROOM 2 8'-1 1/8" CLG`)
    expect(d).toHaveLength(1)
    expect(d[0].kind).toBe('ceiling')
    expect(d[0].mm).toBeCloseTo((8 * 12 + 1.125) * IN, 3)
  })

  it('reads plate heights and metric levels', () => {
    const d = readLevelDatums(`T.O. PLATE EL. 108'-1 1/8" LEVEL 2 FLOOR EL. +3.200`)
    expect(d.find((x) => x.kind === 'plate')?.mm).toBeCloseTo((108 * 12 + 1.125) * IN, 3)
    expect(d.find((x) => x.kind === 'floor')?.mm).toBe(3200)
  })

  it('takes nothing from a page with no marks', () => {
    expect(readLevelDatums('GENERAL NOTES ALL WORK TO CONFORM TO BCBC 2024')).toEqual([])
    expect(readLevelDatums('')).toEqual([])
  })
})

describe('readSetHeights', () => {
  it('works the ceiling out from floor and plate datums', () => {
    const h = readSetHeights(`MAIN FLOOR 100'-0" T.O. PLATE 108'-1 1/8" UPPER FLOOR 109'-1 1/8" T.O. PLATE 117'-2 1/4"`)
    expect(h.ceilingM).toBeCloseTo(((8 * 12 + 1.125) * IN) / 1000, 3)
    expect(h.storeyM).toBeCloseTo(((9 * 12 + 1.125) * IN) / 1000, 3)
    expect(h.floorLevels).toBe(2)
    expect(h.evidence.length).toBeGreaterThan(0)
  })

  it('takes the ceiling the set states most often', () => {
    const h = readSetHeights(`8'-0" CLG 9'-0" CLG 8'-0" CLG`)
    expect(h.ceilingM).toBeCloseTo((96 * IN) / 1000, 3)
    expect(h.storeyM).toBeNull()
  })

  it('ignores a number that cannot be a ceiling', () => {
    const h = readSetHeights(`CEILING 24'-0" CLG HT 1'-6"`)
    expect(h.ceilingM).toBeNull()
  })

  it('says nothing for a scanned set with no text', () => {
    const h = readSetHeights('')
    expect(h.ceilingM).toBeNull()
    expect(describeSetHeights(h)).toBeNull()
  })

  it('says plainly where the height came from', () => {
    const line = describeSetHeights(readSetHeights(`MAIN FLOOR 100'-0" T.O. PLATE 108'-1 1/8"`))
    expect(line).toBe(`Ceiling 8'-1 1/8", read off the drawing set.`)
    expect(describeSetHeights(readSetHeights(`9'-0" CLG`))).toBe(`Ceiling 9'-0", read off the drawing set.`)
  })
})

describe('ceilingToApply', () => {
  it('puts the set height on when nobody has set one', () => {
    expect(ceilingToApply(2.47, null, null)).toBe(2.47)
  })

  it('replaces the height the last set put there, if the user left it alone', () => {
    expect(ceilingToApply(2.74, 2.47, 2.47)).toBe(2.74)
  })

  it("never overrides the user's own height", () => {
    expect(ceilingToApply(2.74, 3.0, 2.47)).toBeNull()
    expect(ceilingToApply(2.74, 3.0, null)).toBeNull()
  })

  it('does nothing when the set says nothing or says the same', () => {
    expect(ceilingToApply(null, null, null)).toBeNull()
    expect(ceilingToApply(2.47, 2.47, 2.47)).toBeNull()
  })
})
