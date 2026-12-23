/**
 * Mitchell, 15 Dec 2026: everything multi-family does in Describe it has to be
 * there in the workspace too. The ground floor, the parkade under it, the wall
 * ratings, a thing on every floor and a room's name, all done by hand.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('../services/pdfRasterizer', () => ({ rasterizePDF: vi.fn(), rasterizeImage: vi.fn(), rasterizeFile: vi.fn() }))
import { useAppStore } from './useAppStore'
import { useConfigStore } from './useConfigStore'
import { parseDescription } from '../services/describe/parseDescription'
import { answerQuestion, nextQuestion, toBuild } from '../services/describe/describePlan'
import { parkadeLevels } from '../services/parkadeLayout'
import { CEILING_TYPES } from '../data/traceLayers'
import { trayItems, MEP_TRAY_ORDER } from '../data/objectCatalog'
import { WALL_RATINGS } from '../services/wallRatings'
import type { ParsedWall, PlacedObject } from '../types'

const s = () => useAppStore.getState()
const id = () => s().drawings[0].id
const at = (lv: number) => s().drawings[0].parsedWalls.filter((w) => (w.level ?? 0) === lv)
const types = (lv: number) => [...new Set(at(lv).map((w) => w.framingType))]
const floorAt = (lv: number) => s().floorsAreas.filter((a) => (a.level ?? 0) === lv && !CEILING_TYPES.has(a.elementType)).map((a) => a.elementType)

/** A blank sheet with a 100 x 60 outline drawn on it. */
function drawOutline() {
  s().clearWorkspace()
  useAppStore.setState({ placedObjects: [], floorsAreas: [], roofAreas: [], balconies: [] })
  let spec = answerQuestion(parseDescription('3 storey condo building, no podium, no parkade'), 'apt-shape', 'draw')
  for (let i = 0; i < 30; i++) { const q = nextQuestion(spec); if (!q) break; spec = answerQuestion(spec, q.id, q.suggested ?? q.options?.[0]?.value ?? '') }
  s().buildFromDescription(toBuild(spec))
  const seg = (x1: number, y1: number, x2: number, y2: number): ParsedWall => ({
    x1: 300 + x1 * 30, y1: 300 + y1 * 30, x2: 300 + x2 * 30, y2: 300 + y2 * 30, thickness: 16, source: 'user', level: 0,
    framingType: 'wood-2x6', wallRole: 'exterior-bearing',
  } as ParsedWall)
  useAppStore.setState((st) => { st.drawings[0].parsedWalls = [seg(0, 0, 100, 0), seg(100, 0, 100, 60), seg(100, 60, 0, 60), seg(0, 60, 0, 0)] })
}

beforeEach(drawOutline)

describe('a multi-family building stacked by hand', () => {
  it('wood to the ground over two parkade levels', () => {
    s().stackMultiFamily(id(), { ground: 'wood', parkadeLevels: 2, woodStoreys: 4 })
    for (const lv of [0, 1, 2, 3]) expect(types(lv)).toEqual(['wood-2x6'])
    expect(at(4)).toHaveLength(0)
    for (const lv of [-1, -2]) { expect(at(lv)).toHaveLength(4); expect(types(lv)).toEqual(['concrete']) }
    for (const lv of [0, -1, -2]) expect(floorAt(lv)).toEqual(['Concrete Slab'])
    expect([...parkadeLevels(s().floorsAreas, useConfigStore.getState()).keys()].sort()).toEqual([-1, -2])
  })

  it('steel stud at grade, wood over it', () => {
    s().stackMultiFamily(id(), { ground: 'steel', parkadeLevels: 1, woodStoreys: 4 })
    expect(types(0)).toEqual(['steel-6'])
    for (const lv of [1, 2, 3, 4]) expect(types(lv)).toEqual(['wood-2x6'])
    expect(types(-1)).toEqual(['concrete'])
  })

  it('a podium, then changed to wood, goes back to studs', () => {
    s().stackMultiFamily(id(), { ground: 'concrete', parkadeLevels: 1, woodStoreys: 3 })
    expect(types(0)).toEqual(['concrete'])
    expect(types(1)).toEqual(['wood-2x6'])
    s().stackMultiFamily(id(), { ground: 'wood', parkadeLevels: 1, woodStoreys: 4 })
    expect(types(0)[0]).toMatch(/^wood-/)
    expect(at(0).some((w) => w.fireSeparation)).toBe(false)
  })

  it('tapped twice adds nothing, and is one undo', () => {
    const before = s().drawings[0].parsedWalls.length
    const mf = { ground: 'wood' as const, parkadeLevels: 2, woodStoreys: 4 }
    s().stackMultiFamily(id(), mf)
    const walls = s().drawings[0].parsedWalls.length, floors = s().floorsAreas.length
    s().stackMultiFamily(id(), mf)
    expect(s().drawings[0].parsedWalls).toHaveLength(walls)
    expect(s().floorsAreas).toHaveLength(floors)
    s().undo(); s().undo()
    expect(s().drawings[0].parsedWalls).toHaveLength(before)
  })
})

describe('one thing on every floor', () => {
  const put = (type: string, level: number) => s().addPlacedObject({ id: `${type}-x`, type, label: type, x: 1, z: 1, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1, level } as PlacedObject)
  const levels = (type: string) => s().placedObjects.filter((o) => o.type === type).map((o) => o.level).sort()
  it('a stair: poured in the parkade, wood above, none on the top floor', () => {
    s().stackMultiFamily(id(), { ground: 'wood', parkadeLevels: 1, woodStoreys: 3 })
    put('stairs', 0)
    expect(s().copyObjectToFloors('stairs-x')).toBe(2)
    expect(levels('stairs')).toEqual([-1, 0, 1])
    expect(s().placedObjects.find((o) => o.type === 'stairs' && o.level === -1)?.stairMaterial).toBe('concrete')
    expect(s().placedObjects.find((o) => o.type === 'stairs' && o.level === 1)?.stairMaterial).toBe('wood')
    expect(s().copyObjectToFloors('stairs-x')).toBe(0)
  })
  it('a window goes up only; an elevator goes to every level', () => {
    s().stackMultiFamily(id(), { ground: 'wood', parkadeLevels: 1, woodStoreys: 3 })
    put('window', 0); put('elevator', 0)
    s().copyObjectToFloors('window-x'); s().copyObjectToFloors('elevator-x')
    expect(levels('window')).toEqual([0, 1, 2])
    expect(levels('elevator')).toEqual([-1, 0, 1, 2])
  })
})

describe('everything the layout places can be placed by hand', () => {
  it('every object type is in a picker, every wall rating in the wall card', () => {
    let spec = parseDescription('4 storey apartment, wood ground floor, over a 2 level parkade')
    for (let i = 0; i < 40; i++) { const q = nextQuestion(spec); if (!q) break; spec = answerQuestion(spec, q.id, q.suggested ?? q.options?.[0]?.value ?? '') }
    s().clearWorkspace()
    s().buildFromDescription(toBuild({ ...spec, layout: 'rooms' }))
    const offered = new Set([...trayItems().map((i) => i.type), ...Object.values(MEP_TRAY_ORDER).flat()])
    const placed = new Set(s().placedObjects.map((o) => o.type))
    expect(placed.size).toBeGreaterThan(10)
    expect([...placed].filter((t) => !offered.has(t))).toEqual([])
    const rated = new Set(s().drawings[0].parsedWalls.map((w) => w.fireSeparation).filter(Boolean))
    const keys = new Set(WALL_RATINGS.map((r) => r.key))
    expect([...rated].filter((r) => !keys.has(r!))).toEqual([])
  })
  it('a room can be named, and a suite keeps its things', () => {
    useAppStore.setState((st) => {
      st.drawings[0].planRooms = [{ name: 'Corridor', level: 1, cx: 50, cy: 50 }, { name: 'Suite 201', level: 1, cx: 20, cy: 20 }]
      st.placedObjects = [{ id: 'd', type: 'door', label: 'Suite 201 entry', x: 0, z: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1, level: 1 } as PlacedObject]
    })
    s().nameRoomAt(id(), 1, { x: 50, y: 50 }, [0, 0, 100, 100], 'Corridor', 'Hall')
    expect(s().nameRoomAt(id(), 1, { x: 20, y: 20 }, [10, 10, 30, 30], 'Suite 201', '2A')).toBe('Suite 2A')
    expect(s().drawings[0].planRooms?.map((r) => r.name).sort()).toEqual(['Hall', 'Suite 2A'])
    expect(s().placedObjects[0].label).toBe('Suite 2A entry')
  })
})
