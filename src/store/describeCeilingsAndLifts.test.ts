/**
 * DESCRIBE IT: THE ELEVATOR AS BUILT, AND EACH SUITE'S CEILING (Mitchell,
 * 14 Dec 2026). The elevator stands at a 3500 lb hoistway's size with its
 * door to the hall; every suite gets its bulkheads and sprinkler heads, each
 * its own object to pick.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import { parseDescription, type DescribeSpec } from '../services/describe/parseDescription'
import { answerQuestion, nextQuestion, toBuild } from '../services/describe/describePlan'
import { getCatalogItem } from '../data/objectCatalog'
import { HOISTWAY_OUTSIDE_M } from '../services/elevatorShaft'

const s = () => useAppStore.getState()

function answerAll(spec: DescribeSpec): DescribeSpec {
  for (let i = 0; i < 30; i++) {
    const q = nextQuestion(spec)
    if (!q) return spec
    spec = answerQuestion(spec, q.id, q.id === 'layout' ? 'rooms' : q.suggested ?? q.options?.[0]?.value ?? '')
  }
  throw new Error('the General kept asking')
}

beforeEach(() => {
  s().clearWorkspace()
})

describe('Describe it: elevators and suite ceilings', () => {
  it('gives every suite two bulkheads and its sprinkler heads, each one its own object', () => {
    const build = toBuild(answerAll(parseDescription('4 storey apartment over a concrete podium, 8 suites a floor')))
    const suites = build.apartment!.plan.totalSuites
    s().buildFromDescription(build)
    const objs = s().placedObjects
    expect(objs.filter((o) => o.type === 'bulkhead')).toHaveLength(2 * suites)
    const heads = objs.filter((o) => o.type === 'sprinkler-head')
    expect(heads.length).toBeGreaterThanOrEqual(4 * suites)
    expect(new Set(heads.map((h) => h.id)).size).toBe(heads.length)
    expect(heads.every((h) => /sprinkler head/.test(h.label ?? ''))).toBe(true)
    const b = objs.find((o) => o.type === 'bulkhead')!
    expect(b.scaleY * getCatalogItem('bulkhead')!.defaultH).toBeCloseTo(0.3048, 3)
  })

  it('stands the elevator at the hoistway\'s size, its door to the hall, on every floor', () => {
    const build = toBuild(answerAll(parseDescription('4 storey apartment over a concrete podium, 8 suites a floor')))
    s().buildFromDescription(build)
    const lifts = s().placedObjects.filter((o) => o.type === 'elevator')
    expect(lifts.length).toBeGreaterThanOrEqual(5)
    const item = getCatalogItem('elevator')!
    for (const l of lifts) {
      expect(l.scaleX * item.defaultW).toBeCloseTo(HOISTWAY_OUTSIDE_M.w, 3)
      expect(l.scaleZ * item.defaultD).toBeCloseTo(HOISTWAY_OUTSIDE_M.d, 3)
    }
    // One stack, all turned the same way.
    expect(new Set(lifts.map((l) => l.rotationY.toFixed(3))).size).toBe(1)
  })
})
