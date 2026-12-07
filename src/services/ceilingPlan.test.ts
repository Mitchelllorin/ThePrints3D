import { describe, expect, it } from 'vitest'
import type { ParsedWall, TracedLine } from '../types'
import { autoCeilingMember } from '../data/ceilingMembers'
import { ceilingJoistTakeoff, clearSpanPx, planCeilings, reportLine } from './ceilingPlan'

// 10 mm per pixel, the drawn sheet's scale: 1 ft = 30.48 px.
const MM = 10
const ft = (n: number) => (n * 304.8) / MM

const floor = (id: string, w: number, d: number, level = 0, x = 0): TracedLine => ({
  id, x1: ft(x), y1: 0, x2: ft(x + w), y2: ft(d), elementType: '2x10', size: '2x10', material: 'Wood', level,
})
const wall = (x1: number, y1: number, x2: number, y2: number, level = 0, role = 'interior-bearing'): ParsedWall =>
  ({ x1: ft(x1), y1: ft(y1), x2: ft(x2), y2: ft(y2), thickness: 4, source: 'user', wallRole: role, level } as ParsedWall)
const box = (w: number, d: number, level = 0) => [
  wall(0, 0, w, 0, level, 'exterior-bearing'), wall(w, 0, w, d, level, 'exterior-bearing'),
  wall(w, d, 0, d, level, 'exterior-bearing'), wall(0, d, 0, 0, level, 'exterior-bearing'),
]
const ids = (i: number) => `c${i}`

describe('the ceiling span', () => {
  it('spans the short way, and a hall wall running the long way breaks it', () => {
    const rect = { x1: 0, y1: 0, x2: ft(36), y2: ft(28) }
    expect(clearSpanPx(rect, box(36, 28)) * MM / 304.8).toBeCloseTo(28)
    const hall = [wall(0, 12, 36, 12), wall(0, 16, 36, 16)]
    expect(clearSpanPx(rect, [...box(36, 28), ...hall]) * MM / 304.8).toBeCloseTo(12)
  })

  it('a short partition or a non-bearing wall does not', () => {
    const rect = { x1: 0, y1: 0, x2: ft(36), y2: ft(28) }
    expect(clearSpanPx(rect, [wall(0, 14, 8, 14)]) * MM / 304.8).toBeCloseTo(28)
    expect(clearSpanPx(rect, [wall(0, 14, 36, 14, 0, 'interior-non-bearing')]) * MM / 304.8).toBeCloseTo(28)
  })
})

describe('Auto picks the lightest sawn member that spans', () => {
  it('starts at 2x6 and goes deeper with the span and the spacing', () => {
    expect(autoCeilingMember(12, 16)?.key).toBe('2x6')
    expect(autoCeilingMember(20, 16)?.key).toBe('2x8')
    expect(autoCeilingMember(20, 24)?.key).toBe('2x10')
    expect(autoCeilingMember(30, 16)).toBeNull()
  })
})

describe('planCeilings', () => {
  it('two storeys and a garage: board under the upstairs floor, joists under each roof', () => {
    const floors = [floor('main', 36, 28, 0), floor('garage', 22, 22, 0, -22), floor('up', 36, 28, 1)]
    const walls = [...box(36, 28, 0), ...box(36, 28, 1), wall(0, 12, 36, 12, 1), wall(0, 16, 36, 16, 1)]
    const { areas, reports } = planCeilings({ floors, walls, mmPerPx: MM, settings: { member: 'auto', spacingIn: 16 }, roofIsTruss: false, makeId: ids })
    expect(areas).toHaveLength(3)
    const main = reports[0], garage = reports[1], up = reports[2]
    expect(main.boardOnly).toBe(true)
    expect(areas[0].elementType).toBe('Ceiling board')
    expect(garage.boardOnly).toBe(false)
    expect(garage.member.key).toBe('2x8')      // 22 ft clear at 16": a 2x8 just reaches
    expect(up.spanFt).toBeCloseTo(12)
    expect(up.member.key).toBe('2x6')
    expect(reports.every((r) => r.ok)).toBe(true)
  })

  it('a truss roof is board on the bottom chords', () => {
    const { reports } = planCeilings({ floors: [floor('f', 24, 24)], walls: box(24, 24), mmPerPx: MM, settings: { member: 'auto', spacingIn: 24 }, roofIsTruss: true, makeId: ids })
    expect(reports[0].member.key).toBe('truss')
    expect(reportLine(reports[0])).toMatch(/truss bottom chords/)
  })

  it('a member that does not reach is reported in plain words, not quietly built', () => {
    const { reports } = planCeilings({ floors: [floor('f', 30, 20)], walls: box(30, 20), mmPerPx: MM, settings: { member: '2x6', spacingIn: 24 }, roofIsTruss: false, makeId: ids })
    expect(reports[0].ok).toBe(false)
    expect(reportLine(reports[0])).toMatch(/reaches its limit at about 14 ft/)
  })

  it('with no floor laid, ceilings the box round each storey', () => {
    const { areas } = planCeilings({ floors: [], walls: box(20, 16), mmPerPx: MM, settings: { member: '2x8', spacingIn: 16 }, roofIsTruss: false, makeId: ids })
    expect(areas).toHaveLength(1)
    expect(areas[0].material).toBe('2x8')
  })
})

describe('ceiling joists in the order', () => {
  it('one length per bay between bearing lines', () => {
    const ceiling: TracedLine = { id: 'c', x1: 0, y1: 0, x2: ft(36), y2: ft(28), elementType: 'Ceiling joists', size: '16"', material: '2x6', level: 1 }
    const walls = [wall(0, 12, 36, 12, 1), wall(0, 16, 36, 16, 1)]
    const items = ceilingJoistTakeoff([ceiling], walls, MM)
    // Bays: 12', 4' (the hall, bought as 8'), 12'. 36 ft run at 16" = 27 + 2 = 29 a bay.
    expect(items).toEqual([
      { label: 'Ceiling joists, 2x6', count: 29, lengthFt: 8 },
      { label: 'Ceiling joists, 2x6', count: 58, lengthFt: 12 },
    ])
  })

  it('board-only ceilings order no joists', () => {
    const board: TracedLine = { id: 'b', x1: 0, y1: 0, x2: ft(20), y2: ft(20), elementType: 'Ceiling board', size: '16"', material: 'board', level: 0 }
    expect(ceilingJoistTakeoff([board], [], MM)).toEqual([])
  })
})
