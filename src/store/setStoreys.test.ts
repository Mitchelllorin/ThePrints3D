/**
 * STOREYS ON A BUILDING YOU DREW: the number is the building. Up, and each
 * new storey goes on (Level 1's shell and windows, then upper storeys whole,
 * the stair carrying on, the roof on top); down, and the top ones come off.
 * One undo step each.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore, resetJob, storeysOf } from './useAppStore'
import { parseDescription } from '../services/describe/parseDescription'
import { answerQuestion, toBuild } from '../services/describe/describePlan'

const s = () => useAppStore.getState()
const wallsAt = (lv: number) => s().drawings[0].parsedWalls.filter((w) => (w.level ?? 0) === lv)
const objsAt = (lv: number, type?: string) => s().placedObjects.filter((o) => (o.level ?? 0) === lv && (!type || o.type === type))

/** A drawn box: four outside walls, a wall across the middle, a window, a slab and a roof. */
function drawnBox() {
  resetJob()
  let g = parseDescription('24 by 30 shop, 9 foot walls, 2x6 at 16, 4/12 gable, window on the back, man door on the front')
  g = answerQuestion(g, 'floor', 'slab')
  s().buildFromDescription(toBuild(g))
  useAppStore.setState((st) => {
    st.jobSpec = null; st.jobMark = null
    const d = st.drawings[0]
    const ys = d.parsedWalls.flatMap((w) => [w.y1, w.y2]), xs = d.parsedWalls.flatMap((w) => [w.x1, w.x2])
    const midY = (Math.min(...ys) + Math.max(...ys)) / 2
    d.parsedWalls.push({ ...d.parsedWalls[0], x1: Math.min(...xs), y1: midY, x2: Math.max(...xs), y2: midY, level: 0, wallRole: 'interior-non-bearing' })
  })
}

describe('setStoreys', () => {
  beforeEach(() => drawnBox())

  it('reads the storeys off the walls', () => {
    expect(storeysOf(s())?.storeys).toBe(1)
  })

  it('one to three: the shell and its windows go up, the roof goes to the top', () => {
    expect(wallsAt(0)).toHaveLength(5)
    expect(objsAt(0, 'window')).toHaveLength(1)
    const steps = s().historyPast.length
    s().setStoreys(3)
    expect(storeysOf(s())?.storeys).toBe(3)
    expect(s().historyPast.length).toBe(steps + 1)
    // Level 1's outside walls only: the wall across the middle is its own layout.
    expect(wallsAt(1)).toHaveLength(4)
    expect(wallsAt(2)).toHaveLength(4)
    expect(objsAt(1, 'window')).toHaveLength(1)
    expect(objsAt(2, 'window')).toHaveLength(1)
    // The front door stays on the ground.
    expect(objsAt(1, 'door')).toHaveLength(0)
    expect(s().roofAreas.every((r) => r.level === 2)).toBe(true)
    expect(s().floorsAreas.some((f) => f.level === 2)).toBe(true)
    s().undo()
    expect(storeysOf(s())?.storeys).toBe(1)
    expect(s().roofAreas.every((r) => (r.level ?? 0) === 0)).toBe(true)
  })

  it('an upper storey repeats whole, and the stair carries on up', () => {
    s().setStoreys(2)
    // Level 2 laid out by hand: a wall across, a door, and a stair up from Level 1.
    useAppStore.setState((st) => {
      const d = st.drawings[0]
      const across = d.parsedWalls.find((w) => (w.level ?? 0) === 0 && w.wallRole === 'interior-non-bearing')!
      d.parsedWalls.push({ ...across, level: 1 })
      const door = st.placedObjects.find((o) => o.type === 'door')!
      st.placedObjects.push({ ...door, id: 'inside-door', level: 1, pxX: (door.pxX ?? 0) + 30 })
      st.placedObjects.push({ ...door, id: 'stair-1', type: 'stairs', subtype: undefined, level: 0, pxX: (door.pxX ?? 0) + 60, pxY: (door.pxY ?? 0) + 40 })
    })
    s().setStoreys(4)
    expect(wallsAt(2)).toHaveLength(5)
    expect(wallsAt(3)).toHaveLength(5)
    expect(objsAt(2, 'door')).toHaveLength(1)
    expect(objsAt(3, 'door')).toHaveLength(1)
    // The stair from Level 1 to 2 carries on: 2 to 3 and 3 to 4. None off the top.
    expect(objsAt(1, 'stairs')).toHaveLength(1)
    expect(objsAt(2, 'stairs')).toHaveLength(1)
    expect(objsAt(3, 'stairs')).toHaveLength(0)

    // Back to two: the top storeys come off, the roof comes down, and the stair
    // from the new top storey, which led nowhere, goes with them.
    s().setStoreys(2)
    expect(storeysOf(s())?.storeys).toBe(2)
    expect(s().placedObjects.some((o) => (o.level ?? 0) > 1)).toBe(false)
    expect(objsAt(1, 'stairs')).toHaveLength(0)
    expect(objsAt(0, 'stairs')).toHaveLength(1)
    expect(s().roofAreas.every((r) => r.level === 1)).toBe(true)
  })

  it('counts from Level 1 over a parkade, and stops at six', () => {
    s().setParkadeLevels(2)
    expect(storeysOf(s())).toEqual({ grade: 2, top: 2, storeys: 1 })
    s().setStoreys(9)
    expect(storeysOf(s())?.storeys).toBe(6)
    expect(storeysOf(s())?.top).toBe(7)
    // The parkade is untouched.
    expect(wallsAt(0).every((w) => w.framingType === 'concrete')).toBe(true)
  })
})
