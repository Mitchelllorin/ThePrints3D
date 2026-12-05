/**
 * DESCRIBE IT, END TO END: the brief's garage line, the one question the
 * General still asks (the floor), and the build — framing settings applied,
 * overhead in the front wall, man door on the left, gable 4/12 on top, all one
 * undo step.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import { useConfigStore } from './useConfigStore'
import { parseDescription } from '../services/describe/parseDescription'
import { answerQuestion, nextQuestion, toBuild } from '../services/describe/describePlan'

const s = () => useAppStore.getState()
const FT = 304.8

describe('buildFromDescription', () => {
  it('builds the brief example after the General asks for the floor', () => {
    let spec = parseDescription('24 by 30 garage, 9 foot walls, 2x6 at 16, 4/12 gable, overhead door on the front, man door on the left side')
    const q = nextQuestion(spec)
    expect(q?.id).toBe('floor')
    spec = answerQuestion(spec, 'floor', 'slab')
    expect(nextQuestion(spec)).toBeNull()

    const before = s().historyPast.length
    const { placed, unplaced } = s().buildFromDescription(toBuild(spec))
    expect(unplaced).toEqual([])
    expect(placed).toBe(2)
    expect(s().historyPast.length).toBe(before + 1)

    const cfg = useConfigStore.getState()
    expect(cfg.ceilingHeightM).toBeCloseTo((9 * FT) / 1000, 4)
    expect(cfg.studSpacingIn).toBe(16)
    expect(cfg.defaultStudSize).toBe('2x6')

    const d = s().drawings[0]
    const walls = d.parsedWalls.filter((w) => w.source === 'user')
    expect(walls).toHaveLength(4)
    expect(walls.every((w) => w.framingType === 'wood-2x6')).toBe(true)
    expect(s().floorsAreas.some((a) => a.elementType === 'Concrete Slab')).toBe(true)
    expect(s().roofAreas[0]?.elementType).toBe('Gable')
    expect(s().roofAreas[0]?.size).toBe('4:12')

    const overhead = s().placedObjects.find((o) => o.subtype === 'Garage')!
    const manDoor = s().placedObjects.find((o) => o.subtype === 'Hinged Single')!
    const ys = walls.flatMap((w) => [w.y1, w.y2])
    const xs = walls.flatMap((w) => [w.x1, w.x2])
    // Front = top of the sheet; left (facing the front) = the sheet's right side.
    expect(overhead.pxY).toBeCloseTo(Math.min(...ys), 0)
    expect(manDoor.pxX).toBeCloseTo(Math.max(...xs), 0)

    s().undo()
    expect(s().placedObjects.some((o) => o.subtype === 'Garage')).toBe(false)
  })

  it('reports an opening that will not fit instead of stacking it', () => {
    const spec = answerQuestion(
      parseDescription('10 x 10 shed, 8 ft walls, 2x4 at 16, flat roof, two 16x7 overheads on the front'),
      'floor', 'slab')
    const { unplaced } = s().buildFromDescription(toBuild(spec))
    expect(unplaced.length).toBeGreaterThan(0)
  })
})
