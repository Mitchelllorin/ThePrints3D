/**
 * THE STAIR TO THE ROOF. Over 3 storeys with a flat roof, the roof is reached
 * by a stair (BCBC 2024 3.2.5.3): one exit stair carries on up into a doghouse
 * on the roof level. That level is named Roof and is never counted as a
 * storey (3.2.1.1.(1)), and it moves with the roof when storeys or parkade
 * levels are added or taken away.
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
import { CEILING_TYPES, levelLabel, levelShort } from '../data/traceLayers'

const s = () => useAppStore.getState()
const wallsAt = (lv: number) => s().drawings[0].parsedWalls.filter((w) => (w.level ?? 0) === lv)
const stairsAt = (lv: number) => s().placedObjects.filter((o) => (o.level ?? 0) === lv && o.type === 'stairs')
/** The doghouse's walls: outside walls no longer than its 22 ft bay. */
const doghouseWalls = (lv: number) => {
  const mmPerPx = s().drawings[0].scaleMmPerPx ?? 10
  return wallsAt(lv).filter((w) => w.wallRole === 'exterior-bearing' && Math.hypot(w.x2 - w.x1, w.y2 - w.y1) * mmPerPx < 23 * 304.8).length
}

function apartment(text: string) {
  resetJob()
  const spec = answerQuestion(parseDescription(text), 'layout', 'rooms')
  s().buildFromDescription(toBuild(spec))
}

describe('the doghouse', () => {
  beforeEach(() => apartment('4 storey apartment over a 2 level parkade, 8 suites a floor, 2x6 at 16, 9 ft walls, flat roof'))

  it('stands on the roof level, named Roof, and is not a storey', () => {
    // P2, P1, Level 1..4 = levels 0..5; the roof is 6.
    expect(s().levelNaming.roofLevel).toBe(6)
    expect(levelLabel(6, s().levelNaming)).toBe('Roof')
    expect(levelShort(6, s().levelNaming)).toBe('R')
    expect(storeysOf(s())?.storeys).toBe(4)
    expect(wallsAt(6)).toHaveLength(4)
    expect(stairsAt(5).map((o) => o.label)).toEqual(['Stair to the roof'])
    expect(s().placedObjects.some((o) => o.level === 6 && o.label === 'Roof access door')).toBe(true)
    // Its own floor round the stair coming up, a ceiling, its own roof; the
    // main roof leaves its bay out.
    expect(s().floorsAreas.filter((a) => a.level === 6 && !CEILING_TYPES.has(a.elementType))).toHaveLength(1)
    expect(s().roofAreas.filter((a) => a.level === 6)).toHaveLength(1)
    expect(s().roofAreas.filter((a) => a.level === 5).length).toBeGreaterThan(1)
  })

  it('goes up with the roof when a storey is added, and down when one is taken', () => {
    s().setStoreys(5)
    expect(s().levelNaming.roofLevel).toBe(7)
    expect(doghouseWalls(7)).toBe(4)
    expect(doghouseWalls(6)).toBe(0)
    expect(stairsAt(6).map((o) => o.label)).toEqual(['Stair to the roof'])
    // The storey that was the top now has both stairs carrying on up.
    expect(stairsAt(5)).toHaveLength(2)
    expect(s().roofAreas.filter((a) => a.level === 7)).toHaveLength(1)
    expect(s().roofAreas.some((a) => a.level === 5)).toBe(false)

    s().setStoreys(3)
    expect(s().levelNaming.roofLevel).toBe(5)
    expect(doghouseWalls(5)).toBe(4)
    // One stair up to the roof from the new top, not two on the same spot.
    expect(stairsAt(4)).toHaveLength(1)
    expect(s().roofAreas.filter((a) => a.level === 5)).toHaveLength(1)
    expect(storeysOf(s())?.storeys).toBe(3)
  })

  it('moves with the building when a parkade level is added', () => {
    s().setParkadeLevels(3)
    expect(s().levelNaming).toMatchObject({ belowGrade: 3, roofLevel: 7 })
    expect(wallsAt(7)).toHaveLength(4)
  })
})

describe('no doghouse', () => {
  it('on 3 storeys, or under a roof of 1 in 4 or steeper', () => {
    apartment('3 storey apartment over a 1 level parkade, 8 suites a floor, 2x6 at 16, 9 ft walls, flat roof')
    expect(s().levelNaming.roofLevel).toBeUndefined()
    apartment('4 storey apartment over a 1 level parkade, 8 suites a floor, 2x6 at 16, 9 ft walls, 4/12 gable roof')
    expect(s().levelNaming.roofLevel).toBeUndefined()
  })
})
