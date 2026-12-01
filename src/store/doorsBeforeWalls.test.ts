/**
 * Doors and windows placed on the print BEFORE the walls are drawn, then a
 * wall drawn straight through them. The wall takes them: onto its line, turned
 * to it, facing the way they faced. See seatOnNewWalls.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import { useFloorplanLocalStore } from './useFloorplanLocalStore'
import { seatOnNewWalls, type PlanTransform } from '../services/planPlacement'
import { isWallMountedType } from '../data/objectCatalog'
import type { Drawing, ParsedWall, PlacedObject } from '../types'

const s = () => useAppStore.getState()

/** 1000x1000 px print over 10x10 m, centred on the origin: 1 px = 1 cm. */
const T: PlanTransform = { position: [0, 0], scale: [10, 10], rotationDeg: 0, imageWidth: 1000, imageHeight: 1000 }

function drawing(walls: ParsedWall[] = []): Drawing {
  return {
    id: 'd1', name: 'plan.png', type: 'floor_plan', status: 'ready', file: new File([], 'plan.png'),
    parsedWalls: walls, parsedRooms: [], parsedOpenings: [], parsedText: [], parsedSymbols: [],
    parsedAnnotationCandidates: [], parseProgress: 100, scaleMmPerPx: 10, scaleConfidence: 'parsed',
    rasterWidth: 1000, rasterHeight: 1000,
  } as unknown as Drawing
}

const obj = (id: string, type: string, x: number, z: number, rotationY = 0, level = 0): PlacedObject => ({
  id, type, x, z, rotationY, level, scaleX: 1, scaleY: 1, scaleZ: 1, label: type,
} as PlacedObject)

/** A wall along world z = 0 from x = -3 to +3 m: pixels y = 500, x 200..800. */
const acrossWall: ParsedWall = { x1: 200, y1: 500, x2: 800, y2: 500, thickness: 10, level: 0 } as ParsedWall

describe('seatOnNewWalls', () => {
  it('pulls a door a little off the new wall onto its line, where it was along it', () => {
    const [m] = seatOnNewWalls([obj('a', 'door', 1.2, 0.3)], [acrossWall], [], T, isWallMountedType)
    expect(m.x).toBeCloseTo(1.2)
    expect(m.z).toBeCloseTo(0)
    expect(m.pxX).toBeCloseTo(620)
    expect(m.pxY).toBeCloseTo(500)
  })

  it('turns a door placed square to the world to run with a wall drawn on an angle', () => {
    // From (-2,-2) to (2,2) m: 45 degrees.
    const diag = { x1: 300, y1: 300, x2: 700, y2: 700, level: 0 } as ParsedWall
    const [m] = seatOnNewWalls([obj('a', 'window', 0.1, -0.1, 0)], [diag], [], T, isWallMountedType)
    expect(Math.abs(Math.sin(m.rotationY + Math.PI / 4))).toBeLessThan(1e-9)
  })

  it('keeps the side the door faced', () => {
    const [m] = seatOnNewWalls([obj('a', 'door', 0, 0.1, Math.PI - 0.1)], [acrossWall], [], T, isWallMountedType)
    expect(Math.abs(Math.cos(m.rotationY) + 1)).toBeLessThan(1e-9)
  })

  it('leaves alone a door the wall does not pass near, past its end, on another storey, or furniture', () => {
    const out = seatOnNewWalls(
      [obj('far', 'door', 0, 1.5), obj('past', 'door', 3.4, 0), obj('up', 'door', 0, 0.1, 0, 1), obj('sofa', 'sofa', 0, 0.1)],
      [acrossWall], [], T, isWallMountedType,
    )
    expect(out).toEqual([])
  })

  it('does not take a door out of an older wall that is nearer', () => {
    const older = { x1: 200, y1: 505, x2: 800, y2: 505, level: 0 } as ParsedWall
    expect(seatOnNewWalls([obj('a', 'door', 0, 0.05)], [acrossWall], [older], T, isWallMountedType)).toEqual([])
  })
})

describe('drawing a wall through doors placed first', () => {
  beforeEach(() => {
    useAppStore.setState({
      drawings: [drawing()],
      selectedDrawingId: 'd1',
      floorplanOverlay: { ...s().floorplanOverlay, drawingId: 'd1', position: [0, 0], scale: [10, 10], rotationDeg: 0 },
      placedObjects: [obj('door1', 'door', -1, 0.25, 0.4), obj('win1', 'window', 2, -0.2, -0.3), obj('chair', 'sofa', 0, 0.1, 0.7)],
    })
  })

  it('one wall drawn all the way through seats every door and window on it', () => {
    s().addUserTracedWall('d1', { ...acrossWall })
    const byId = Object.fromEntries(s().placedObjects.map((o) => [o.id, o]))
    for (const id of ['door1', 'win1']) {
      expect(byId[id].z).toBeCloseTo(0)
      expect(Math.abs(Math.sin(byId[id].rotationY))).toBeLessThan(1e-9)
      expect(byId[id].pxY).toBeCloseTo(500)
    }
    expect(byId.door1.x).toBeCloseTo(-1)
    expect(byId.win1.x).toBeCloseTo(2)
    // Furniture is turned to the wall, never moved: where it sits is yours.
    expect(byId.chair.x).toBe(0)
    expect(byId.chair.z).toBe(0.1)
    expect(Math.abs(Math.sin(byId.chair.rotationY))).toBeLessThan(1e-9)
  })

  it('with Line up with walls off, a new wall moves nothing', () => {
    useFloorplanLocalStore.getState().setLineUpWithNewWalls(false)
    try {
      s().addUserTracedWall('d1', { ...acrossWall })
      const door = s().placedObjects.find((o) => o.id === 'door1')!
      expect(door.z).toBe(0.25)
      expect(door.rotationY).toBe(0.4)
    } finally {
      useFloorplanLocalStore.getState().setLineUpWithNewWalls(true)
    }
  })

  it('a sofa across the room from the new wall is not turned', () => {
    useAppStore.setState({ placedObjects: [obj('far', 'sofa', 0, 3, 0.7)] })
    s().addUserTracedWall('d1', { ...acrossWall })
    expect(s().placedObjects[0].rotationY).toBe(0.7)
  })

  it('one undo takes back the wall and the seating together', () => {
    s().addUserTracedWall('d1', { ...acrossWall })
    s().undo()
    const door = s().placedObjects.find((o) => o.id === 'door1')!
    expect(door.z).toBe(0.25)
    expect(door.rotationY).toBe(0.4)
    expect(s().drawings[0].parsedWalls.filter((w) => w.source === 'user')).toHaveLength(0)
  })

  it('a batch of walls seats the same way', () => {
    s().addUserTracedWalls('d1', [{ ...acrossWall }])
    expect(s().placedObjects.find((o) => o.id === 'door1')!.z).toBeCloseTo(0)
  })
})

describe('a wall end placed by hand stays where it was put', () => {
  beforeEach(() => {
    useAppStore.setState({
      drawings: [drawing([{ x1: 100, y1: 100, x2: 400, y2: 100, thickness: 8, source: 'user', level: 0 } as ParsedWall])],
      selectedDrawingId: 'd1',
      placedObjects: [],
    })
  })
  // A short return 12 px (12 cm here) short of the corner: inside the corner
  // pass's 20 px, so without `exact` it is pulled onto the corner.
  const jog = { x1: 388, y1: 300, x2: 388, y2: 112, thickness: 8, source: 'user', level: 0 } as ParsedWall
  const mine = () => s().drawings[0].parsedWalls.filter((w) => w.source === 'user')

  it('exact: neither the new end nor the old corner moves', () => {
    s().addUserTracedWall('d1', { ...jog }, { exact: true })
    const [a, b] = mine()
    expect([a.x2, a.y2]).toEqual([400, 100])
    expect([b.x2, b.y2]).toEqual([388, 112])
  })

  it('without exact the corner pass still joins them, as before', () => {
    s().addUserTracedWall('d1', { ...jog })
    const b = mine()[1]
    expect([b.x2, b.y2]).toEqual([388, 100])
  })
})
