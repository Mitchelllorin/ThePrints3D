/** Parkade levels under Level 1: every storey keeps its name. */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(), rasterizeImage: vi.fn(), rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import { useFloorplanLocalStore } from './useFloorplanLocalStore'
import { HOUSE_NAMING, levelLabel } from '../data/traceLayers'
import type { Drawing, ParsedWall, PlacedObject, TracedLine } from '../types'

const wall = (x1: number, y1: number, x2: number, y2: number, level = 0): ParsedWall =>
  ({ x1, y1, x2, y2, thickness: 14, source: 'user', framingType: 'wood-2x6', level }) as ParsedWall

beforeEach(() => {
  const d = {
    id: 'd1', scaleMmPerPx: 10,
    parsedWalls: [
      // Level 1's outside walls, and one partition across the middle.
      wall(0, 0, 1000, 0), wall(1000, 0, 1000, 600), wall(1000, 600, 0, 600), wall(0, 600, 0, 0),
      wall(500, 0, 500, 600),
      wall(0, 0, 1000, 0, 1),
    ],
  } as unknown as Drawing
  useAppStore.setState({
    drawings: [d],
    placedObjects: [{ id: 'door1', type: 'door', x: 0, z: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1, level: 0 } as PlacedObject],
    floorsAreas: [{ id: 'f0', x1: 0, y1: 0, x2: 1000, y2: 600, elementType: '2x10', size: '2x10', material: 'Wood', level: 0 } as TracedLine],
    roofAreas: [], plumbingLines: [], electricalLines: [], hvacLines: [], roomCeilings: [], balconies: [],
    levelNaming: { ...HOUSE_NAMING },
  })
  useFloorplanLocalStore.setState({ activeLevel: 0, isolatedFloor: null, ghostedLevels: [] })
})

const st = () => useAppStore.getState()
const walls = () => st().drawings[0].parsedWalls

describe('parkade levels', () => {
  it('adding two pushes everything up, so Level 1 is still Level 1', () => {
    st().setParkadeLevels(2)
    expect(st().levelNaming).toEqual({ belowGrade: 2, style: 'levels' })
    expect(walls().filter((w) => w.level === 2)).toHaveLength(5)
    expect(walls().filter((w) => w.level === 3)).toHaveLength(1)
    expect(st().placedObjects[0].level).toBe(2)
    expect(levelLabel(2, st().levelNaming)).toBe('Level 1')
    // The storey being worked on moves with it.
    expect(useFloorplanLocalStore.getState().activeLevel).toBe(2)
  })

  it('puts cast concrete walls under Level 1\'s outside walls, not under the partition', () => {
    st().setParkadeLevels(2)
    for (const lv of [0, 1]) {
      const at = walls().filter((w) => w.level === lv)
      expect(at).toHaveLength(4)
      expect(at.every((w) => w.framingType === 'concrete' && w.exteriorMaterial === 'castConcrete')).toBe(true)
    }
  })

  it('a slab on every parkade level, and Level 1 on the podium slab', () => {
    st().setParkadeLevels(2)
    const f = (lv: number) => st().floorsAreas.find((a) => a.level === lv)
    expect(f(0)?.elementType).toBe('Concrete Slab')
    expect(f(1)?.elementType).toBe('Concrete Slab')
    expect(f(2)?.elementType).toBe('Concrete Slab')
  })

  it('taking one away removes the deepest and keeps the names', () => {
    st().setParkadeLevels(2)
    st().setParkadeLevels(1)
    expect(st().levelNaming.belowGrade).toBe(1)
    expect(walls().filter((w) => w.level === 0)).toHaveLength(4) // P1 stays
    expect(walls().filter((w) => w.level === 1)).toHaveLength(5) // Level 1
    expect(st().placedObjects[0].level).toBe(1)
  })

  it('undo puts it back', () => {
    st().setParkadeLevels(3)
    st().undo()
    expect(st().levelNaming.belowGrade).toBe(0)
    expect(walls().filter((w) => (w.level ?? 0) === 0)).toHaveLength(5)
  })

  it('never more than four, and never past the storeys the app draws', () => {
    st().setParkadeLevels(9)
    expect(st().levelNaming.belowGrade).toBe(4)
  })
})
