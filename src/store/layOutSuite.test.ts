/**
 * LAY OUT A SUITE IN A SPACE YOU DREW (Mitchell, 14 Dec 2026: "it's still not
 * letting me draw a shape or lay out a suite").
 *
 * Draw a building, its corridor and the walls between suites, then tap a
 * space: a one-bed suite goes into it, on that floor and every floor above
 * where the same space is drawn.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import type { ParsedWall } from '../types'

const s = () => useAppStore.getState()
const FT = 304.8

/** A 48' x 62' building: a front row and a back row of two suites each, a 6' corridor between. */
function drawBuilding(levels = 1) {
  s().startDrawnProject({
    widthMm: 120 * FT, depthMm: 80 * FT, wallTypeKey: 'wood-2x6', floor: 'none', name: 'Test',
    page: { originMm: { x: 0, y: 0 }, wMm: 120 * FT, dMm: 80 * FT }, blank: true,
  })
  const d = s().drawings[0]
  const k = d.scaleMmPerPx ?? 10
  const o = 10 * FT // off the sheet's edge
  const p = (ft: number) => (o + ft * FT) / k
  const ext = 165 / k, part = 140 / k
  const seg = (x1: number, y1: number, x2: number, y2: number, t: number, level: number): ParsedWall => ({
    x1: p(x1), y1: p(y1), x2: p(x2), y2: p(y2), thickness: t, source: 'user', level,
    framingType: 'wood-2x6', wallRole: 'exterior-bearing',
  } as ParsedWall)
  useAppStore.setState((st) => {
    const dd = st.drawings[0]
    dd.parsedWalls = []
    for (let lv = 0; lv < levels; lv++) {
      dd.parsedWalls.push(
        seg(0, 0, 48, 0, ext, lv), seg(48, 0, 48, 62, ext, lv), seg(48, 62, 0, 62, ext, lv), seg(0, 62, 0, 0, ext, lv),
        seg(0, 28, 48, 28, part, lv), seg(0, 34, 48, 34, part, lv),
        seg(24, 0, 24, 28, part, lv), seg(24, 34, 24, 62, part, lv),
      )
    }
  })
  return { at: (x: number, y: number) => ({ x: p(x), y: p(y) }), k }
}

describe('lay out a suite in a space you drew', () => {
  beforeEach(() => { useAppStore.setState({ placedObjects: [], balconies: [] }) })

  it('lays a whole suite into the space tapped', () => {
    const { at } = drawBuilding()
    const wallsBefore = s().drawings[0].parsedWalls.length
    const r = s().layOutSuiteAt(0, at(12, 14))
    expect(r.floors).toBe(1)
    expect(r.name).toBe('Suite 101')
    const objs = s().placedObjects
    const labels = objs.map((o) => o.label ?? '')
    expect(labels.some((l) => /Suite 101 entry/.test(l))).toBe(true)
    expect(labels.some((l) => /bedroom window/.test(l))).toBe(true)
    expect(labels.some((l) => /patio door/.test(l))).toBe(true)
    expect(objs.some((o) => o.type === 'toilet' || /toilet/i.test(o.label ?? ''))).toBe(true)
    // Bedroom and bath walls went in.
    expect(s().drawings[0].parsedWalls.length).toBeGreaterThan(wallsBefore)
    expect(s().drawings[0].planRooms?.some((r) => r.name === 'Suite 101')).toBe(true)
  })

  it('puts the entry on the corridor, not on a party wall', () => {
    const { at, k } = drawBuilding()
    s().layOutSuiteAt(0, at(12, 14))
    const entry = s().placedObjects.find((o) => /entry$/.test(o.label ?? ''))!
    // The corridor wall of the front row is at 28' (sheet y in px).
    expect(Math.abs(entry.pxY! - (10 * FT + 28 * FT) / k)).toBeLessThan(2)
  })

  it('marks the walls round it as suite separations', () => {
    const { at } = drawBuilding()
    s().layOutSuiteAt(0, at(12, 14))
    const rated = s().drawings[0].parsedWalls.filter((w) => /fire separation/.test(w.fireSeparation ?? ''))
    // The corridor wall and the party wall.
    expect(rated.length).toBe(2)
  })

  it('goes on every floor above where the same space is drawn, with one stacked balcony', () => {
    const { at } = drawBuilding(4)
    const r = s().layOutSuiteAt(0, at(12, 50))
    expect(r.floors).toBe(4)
    const names = (s().drawings[0].planRooms ?? []).map((x) => x.name).sort()
    expect(names).toEqual(['Suite 101', 'Suite 201', 'Suite 301', 'Suite 401'])
    expect(s().balconies).toHaveLength(1)
    expect(s().balconies[0].level).toBe(1)
    expect(s().balconies[0].stack).toBe(true)
  })

  it('tapping it again lays it out fresh, not twice', () => {
    const { at } = drawBuilding(2)
    s().layOutSuiteAt(0, at(12, 14))
    const objs = s().placedObjects.length
    const walls = s().drawings[0].parsedWalls.length
    s().layOutSuiteAt(0, at(12, 14))
    expect(s().placedObjects.length).toBe(objs)
    expect(s().drawings[0].parsedWalls.length).toBe(walls)
    expect(s().balconies).toHaveLength(1)
  })

  it('numbers the next suite on the floor', () => {
    const { at } = drawBuilding()
    s().layOutSuiteAt(0, at(12, 14))
    const r = s().layOutSuiteAt(0, at(36, 14))
    expect(r.name).toBe('Suite 102')
  })

  it('says why when the tap is not in a closed space, or the space has no outside wall', () => {
    const { at } = drawBuilding()
    expect(s().layOutSuiteAt(0, at(60, 14)).floors).toBe(0)
    // The corridor has no outside wall along its length... its ends are outside, but it is too narrow.
    const r = s().layOutSuiteAt(0, at(24, 31))
    expect(r.floors).toBe(0)
    expect(r.note).toMatch(/too small|outside wall/)
  })

  it('is one undo', () => {
    const { at } = drawBuilding()
    const before = s().drawings[0].parsedWalls.length
    s().layOutSuiteAt(0, at(12, 14))
    s().undo()
    expect(s().placedObjects).toHaveLength(0)
    expect(s().drawings[0].parsedWalls.length).toBe(before)
  })

  it('a tap in the bedroom of a suite already laid out lays the whole suite again', () => {
    const { at } = drawBuilding()
    s().layOutSuiteAt(0, at(12, 14))
    const objs = s().placedObjects.length
    // The bedroom is in the corner by the outside wall.
    const r = s().layOutSuiteAt(0, at(3, 3))
    expect(r.name).toBe('Suite 101')
    expect(s().placedObjects.length).toBe(objs)
  })
})
