/**
 * DESCRIBE IT: A PARKADE BELOW GRADE (13 Dec 2026). A building described over
 * a two-level parkade stands its walls, floors, stairs and elevator on P1 and
 * P2 (levels -1 and -2) under the podium, and the Multi-family setup keeps the
 * count.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import { useConfigStore } from './useConfigStore'
import { parseDescription, type DescribeSpec } from '../services/describe/parseDescription'
import { answerQuestion, nextQuestion, toBuild } from '../services/describe/describePlan'
import { lowestLevelOf } from '../services/levels'

const s = () => useAppStore.getState()

function answerAll(spec: DescribeSpec): DescribeSpec {
  for (let i = 0; i < 30; i++) {
    const q = nextQuestion(spec)
    if (!q) return spec
    spec = answerQuestion(spec, q.id, q.id === 'layout' ? 'rooms' : q.suggested || q.options?.[0]?.value || '')
  }
  throw new Error('kept asking')
}

beforeEach(() => { useAppStore.setState({ describePending: null, describeNote: null, roofAreas: [], floorsAreas: [], placedObjects: [] }) })

describe('Describe it: a parkade below grade', () => {
  it('stands P1 and P2 under the podium', () => {
    const spec = answerAll(parseDescription('four storey apartment over a 2 level parkade with 8 suites a floor'))
    expect(spec.parkadeLevels).toBe(2)
    s().buildFromDescription(toBuild(spec))
    const walls = s().drawings[0].parsedWalls.filter((w) => w.source === 'user')
    for (const lv of [-1, -2]) {
      const here = walls.filter((w) => (w.level ?? 0) === lv)
      expect(here.length, `walls on ${lv}`).toBeGreaterThanOrEqual(8)
      expect(here.every((w) => w.framingType === 'concrete'), `concrete on ${lv}`).toBe(true)
      expect(s().floorsAreas.some((a) => (a.level ?? 0) === lv && a.elementType === 'Concrete Slab'), `slab on ${lv}`).toBe(true)
      expect(s().placedObjects.filter((o) => (o.level ?? 0) === lv && o.type === 'stairs'), `stairs on ${lv}`).toHaveLength(2)
    }
    expect(walls.some((w) => (w.level ?? 0) < -2)).toBe(false)
    expect(lowestLevelOf(s())).toBe(-2)
    expect(useConfigStore.getState().mfParkadeLevels).toBe(2)
    // The plan's names go with the drawing, each on its own level.
    const names = s().drawings[0].planRooms ?? []
    expect(names.some((r) => r.name === 'Suite 201' && r.level === 1)).toBe(true)
    expect(names.some((r) => r.name === 'Parkade P2' && r.level === -2)).toBe(true)
  })

  it('leaves the parkade slab soffit bare, with a ceiling over every floor of suites', () => {
    // Mitchell, 14 Dec 2026: the ceiling framing. A parkade has no drywall:
    // its ceiling is the cast slab over it.
    const spec = answerAll(parseDescription('four storey apartment over a 2 level parkade with 8 suites a floor'))
    s().buildFromDescription(toBuild(spec))
    const ceilingOn = (lv: number) => s().floorsAreas.some((a) => (a.level ?? 0) === lv && /^Ceiling/.test(a.elementType))
    expect(ceilingOn(-1)).toBe(false)
    expect(ceilingOn(-2)).toBe(false)
    for (let lv = 0; lv <= 4; lv++) expect(ceilingOn(lv), `ceiling on ${lv}`).toBe(true)
  })
})
