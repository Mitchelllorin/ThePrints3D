import { describe, it, expect } from 'vitest'
import { autoPlaceElectrical, classifyElectrical } from './autoElectrical'
import type { ParsedWall, ParsedSymbol } from '../types'

const wall = (x1: number, y1: number, x2: number, y2: number): ParsedWall => ({ x1, y1, x2, y2, thickness: 6, source: 'auto' })
const sym = (label: string, x: number, y: number): ParsedSymbol => ({
  id: `s-${label}-${x}-${y}`, symbolId: label, category: 'electrical' as never, label, x, y, confidence: 1, source: 'line_classifier',
})
const ids = (role: string, i: number) => `${role}-${i}`
// scale so 1px = 10mm → 12ft (3657.6mm) spacing ≈ 365.8px
const opts = { scaleMmPerPx: 10, makeId: ids }

// A 1000px-wide × 800px-tall box of walls (10,000mm × 8,000mm ≈ 33ft × 26ft).
const box: ParsedWall[] = [
  wall(100, 100, 1100, 100),
  wall(1100, 100, 1100, 900),
  wall(1100, 900, 100, 900),
  wall(100, 900, 100, 100),
]

describe('classifyElectrical', () => {
  it('maps labels to device kinds', () => {
    expect(classifyElectrical('Duplex Receptacle')).toBe('outlet')
    expect(classifyElectrical('GFCI outlet')).toBe('outlet')
    expect(classifyElectrical('single-pole switch')).toBe('switch')
    expect(classifyElectrical('recessed light')).toBe('light')
    expect(classifyElectrical('load center / panel')).toBe('panel')
    expect(classifyElectrical('window')).toBeNull()
  })
})

describe('autoPlaceElectrical', () => {
  it('with no symbols, code-fills outlets so no wall run exceeds the max spacing', () => {
    const r = autoPlaceElectrical(box, [], opts)
    expect(r.fromPrint).toBe(0)
    expect(r.filled).toBeGreaterThan(0)
    expect(r.lines.length).toBeGreaterThan(0)
    // every branch run should be no longer than the ~365px spacing (+ epsilon)
    const branches = r.lines.filter((l) => l.elementType === 'Circuit Run')
    for (const l of branches) {
      expect(Math.hypot(l.x2 - l.x1, l.y2 - l.y1)).toBeLessThanOrEqual(366 + 1)
    }
  })

  it('anchors on the print: a detected receptacle is counted and placed', () => {
    const symbols = [sym('Duplex Receptacle', 600, 100)] // on the top wall
    const r = autoPlaceElectrical(box, symbols, opts)
    expect(r.fromPrint).toBe(1)
  })

  it('uses a detected panel as the service point', () => {
    const r = autoPlaceElectrical(box, [sym('Electrical Panel', 100, 500)], opts)
    expect(r.panelFromPrint).toBe(true)
    expect(r.lines.some((l) => l.elementType === 'Home Run')).toBe(true)
  })

  it('sizes the branch to code (15A → 14 AWG) and puts runs in-wall', () => {
    const r = autoPlaceElectrical(box, [], opts)
    const branch = r.lines.find((l) => l.elementType === 'Circuit Run')!
    expect(branch.size).toBe('15A')
    expect(branch.material).toBe('14 AWG')
    expect(branch.band).toBe('in-wall')
  })

  it('is a no-op with no walls', () => {
    expect(autoPlaceElectrical([], [], opts).lines).toEqual([])
  })
})
