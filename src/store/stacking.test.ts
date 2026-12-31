/**
 * STRAIGHT UP AND FLUSH, through the real store: every storey goes up flush
 * with the outside face of the one below, whatever the stud size, and the
 * Ground (podium) can be picked and picked again without piling up.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import { renderWallThicknessM } from '../services/constructionCode'
import { stackLines, snapToStack, holdOutsideFace } from '../services/stacking'
import type { Drawing, ParsedWall } from '../types'

const s = () => useAppStore.getState()
const MM = 5 // mm per print px

/** A 2000 x 1000 px box (10 m x 5 m), clockwise, exterior walls. */
function box(level: number, framingType: string): ParsedWall[] {
  const pts: Array<[number, number]> = [[0, 0], [2000, 0], [2000, 1000], [0, 1000]]
  return pts.map(([x1, y1], i) => {
    const [x2, y2] = pts[(i + 1) % 4]
    return { x1, y1, x2, y2, thickness: 6, source: 'user', level, framingType, wallRole: 'exterior-bearing' } as ParsedWall
  })
}

function drawing(walls: ParsedWall[]): Drawing {
  return {
    id: 'd1', name: 'plan.png', type: 'floor_plan', status: 'ready',
    file: new File([], 'plan.png'),
    parsedWalls: walls, parsedRooms: [], parsedOpenings: [], parsedText: [],
    parsedSymbols: [], parsedAnnotationCandidates: [], parseProgress: 100,
    scaleMmPerPx: MM, scaleConfidence: 'parsed', floorNumber: 0,
  } as unknown as Drawing
}

const walls = () => s().drawings[0].parsedWalls
const at = (lv: number) => walls().filter((w) => (w.level ?? 0) === lv)
/** The north wall's (y = 0 side) outside face, in px: its line minus half its thickness. */
const northFace = (lv: number) => {
  const n = at(lv).find((w) => w.y1 === w.y2 && Math.min(w.y1, w.y2) < 500 && w.framingType !== undefined)!
  return n.y1 - (renderWallThicknessM(n, MM) * 1000) / MM / 2
}
const westFace = (lv: number) => {
  const wv = at(lv).find((w) => w.x1 === w.x2 && w.x1 < 1000)!
  return wv.x1 - (renderWallThicknessM(wv, MM) * 1000) / MM / 2
}

beforeEach(() => {
  useAppStore.setState({ drawings: [drawing(box(0, 'wood-2x6'))], selectedDrawingId: 'd1', floorsAreas: [] })
})

describe('a storey goes up flush with the outside face below', () => {
  it('same stud size: straight up on the same lines', () => {
    s().carryWallsUp('d1', 0)
    expect(at(1)).toHaveLength(4)
    expect(northFace(1)).toBeCloseTo(northFace(0), 6)
    expect(westFace(1)).toBeCloseTo(westFace(0), 6)
  })

  it('2x4 over 2x6 keeps the outside face, not the middle', () => {
    s().carryWallsUp('d1', 0)
    const ui = walls().filter((w) => w.source === 'user')
    const i = ui.findIndex((w) => (w.level ?? 0) === 1 && w.y1 === 0 && w.y2 === 0)
    s().updateUserWall('d1', i, { framingType: 'wood-2x4' })
    expect(northFace(1)).toBeCloseTo(northFace(0), 6)
    // The walls joined to it followed: the corners stay closed.
    const n = at(1).find((w) => w.framingType === 'wood-2x4')!
    expect(at(1).some((w) => w !== n && ((w.x1 === n.x1 && w.y1 === n.y1) || (w.x2 === n.x1 && w.y2 === n.y1)))).toBe(true)
  })

  it('an interior wall changing size stays centred on its line', () => {
    const d = drawing([...box(0, 'wood-2x6'), { x1: 1000, y1: 0, x2: 1000, y2: 1000, thickness: 6, source: 'user', level: 0, framingType: 'wood-2x4', wallRole: 'interior-partition' } as ParsedWall])
    useAppStore.setState({ drawings: [d] })
    s().updateUserWall('d1', 4, { framingType: 'wood-2x6' })
    expect(walls()[4].x1).toBe(1000)
  })
})

describe('the Ground can be picked and picked again', () => {
  it('a concrete podium keeps the outside face and the wood above stays flush on it', () => {
    s().carryWallsUp('d1', 0)
    s().setBuildingGround('d1', { ground: 'concrete', parkadeLevels: 1 })
    expect(at(0).every((w) => w.framingType === 'concrete')).toBe(true)
    expect(northFace(0)).toBeCloseTo(-((0.1397 * 1000) / MM) / 2, 6)
    expect(northFace(1)).toBeCloseTo(northFace(0), 6)
    expect(at(-1)).toHaveLength(4)
    expect(northFace(-1)).toBeCloseTo(northFace(0), 6)
  })

  it('the wood storey above a podium goes up as wood', () => {
    s().setBuildingGround('d1', { ground: 'concrete', parkadeLevels: 0 })
    s().carryWallsUp('d1', 0)
    expect(at(1).every((w) => w.framingType === 'wood-2x6')).toBe(true)
    expect(northFace(1)).toBeCloseTo(northFace(0), 6)
  })

  it('picking again replaces the last pick, no piling up', () => {
    s().setBuildingGround('d1', { ground: 'concrete', parkadeLevels: 2 })
    s().setBuildingGround('d1', { ground: 'concrete', parkadeLevels: 2 })
    expect(at(-1)).toHaveLength(4)
    expect(at(-2)).toHaveLength(4)
    s().setBuildingGround('d1', { ground: 'steel', parkadeLevels: 1 })
    expect(at(-2)).toHaveLength(0)
    expect(at(0).every((w) => w.framingType === 'steel-6')).toBe(true)
    s().setBuildingGround('d1', { ground: 'wood', parkadeLevels: 0 })
    expect(at(-1)).toHaveLength(0)
    expect(at(0).every((w) => w.framingType === 'wood-2x6')).toBe(true)
    // Back where it started, to the hair.
    expect(at(0).map((w) => [w.x1, w.y1, w.x2, w.y2].map((v) => Math.round(v * 1e6) / 1e6)))
      .toEqual(box(0, 'wood-2x6').map((w) => [w.x1, w.y1, w.x2, w.y2]))
  })
})

describe('the flush line while drawing or moving a wall upstairs', () => {
  it('lands on the flush line within reach and lets go past it (a build-out)', () => {
    const lines = stackLines(box(0, 'wood-2x6'), 1, 0.0889, MM)
    expect(lines).toHaveLength(4)
    const north = { x1: 0, y1: 30, x2: 2000, y2: 30 }
    const near = snapToStack(north, [0, -27], lines, 10)
    expect(near.below).not.toBeNull()
    // Outside face of the 2x6 below is at -13.97 px; a 2x4's line sits 8.89 px in from it.
    expect(north.y1 + near.v[1]).toBeCloseTo(-13.97 + 8.89, 6)
    const past = snapToStack(north, [0, -120], lines, 10)
    expect(past.below).toBeNull()
    expect(past.v).toEqual([0, -120])
  })

  it('holdOutsideFace does nothing without a scale', () => {
    expect(holdOutsideFace(box(0, 'wood-2x6'), new Map([[0, 0.0889]]), null).size).toBe(0)
  })
})
