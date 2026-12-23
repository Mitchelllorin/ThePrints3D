/**
 * DESCRIBE IT: THE EXIT STAIRWELLS AS BUILT (Mitchell, 14 Dec 2026). Each
 * stair is two flights a storey running the way the corridor does, doubling
 * back at a mid landing against the end wall; the standpipe stands at that
 * landing on every level.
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
import { getCatalogItem } from '../data/objectCatalog'
import { solveStair, stairShapeFromSubtype, stairOpeningM } from '../services/stairs'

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

describe('Describe it: exit stairwells', () => {
  it('stands each stair as two flights a storey, turned to climb toward the end wall', () => {
    const build = toBuild(answerAll(parseDescription('4 storey apartment over a concrete podium, 8 suites a floor')))
    s().buildFromDescription(build)
    const stairs = s().placedObjects.filter((o) => o.type === 'stairs')
    expect(stairs.length).toBeGreaterThanOrEqual(8)
    const item = getCatalogItem('stairs')!
    const storey = useConfigStore.getState().ceilingHeightM ?? 2.44
    for (const st of stairs) {
      expect(st.subtype).toBe('Switchback')
      // Concrete through the cast podium, then wood like the floors it serves.
      expect(st.stairMaterial, `level ${st.level}`).toBe((st.level ?? 0) < 1 ? 'concrete' : 'wood')
      expect(st.stairWidthM).toBeCloseTo(44 * 0.0254, 3)
      expect(st.treadM).toBeCloseTo(0.28, 3)
      // Turned a quarter: the flights run along the corridor, not across it.
      expect(Math.abs(Math.sin(st.rotationY))).toBeCloseTo(1, 3)
      // One storey, floor to floor, so it lands on the floor above.
      expect(item.defaultH * st.scaleY).toBeGreaterThan(storey)
      const sol = solveStair({ totalRiseM: item.defaultH * st.scaleY, shape: stairShapeFromSubtype(st.subtype), treadM: st.treadM, widthM: st.stairWidthM })
      expect(sol.riserM).toBeLessThanOrEqual(0.18 + 1e-9) // BCBC exit stair rise
      expect(sol.flightRisers).toHaveLength(2)
    }
    // The two ends: one climbs west, the other east.
    expect(new Set(stairs.map((o) => Math.sign(Math.sin(o.rotationY)))).size).toBe(2)
  })

  it('is poured in the parkade and on a steel stud ground floor, and wood above', () => {
    s().buildFromDescription(toBuild(answerAll({ ...parseDescription('4 storey apartment, steel stud ground floor, 8 suites a floor'), parkadeLevels: 2 })))
    const by = new Map<number, Set<string | undefined>>()
    for (const o of s().placedObjects.filter((x) => x.type === 'stairs')) by.set(o.level ?? 0, (by.get(o.level ?? 0) ?? new Set()).add(o.stairMaterial))
    const got = Object.fromEntries([...by].map(([lv, m]) => [lv, [...m].join()]))
    expect(got).toMatchObject({ [-2]: 'concrete', [-1]: 'concrete', 0: 'concrete', 1: 'wood', 2: 'wood' })
    // The shaft round them the same way: cast below grade, then the floor's own framing.
    const shaft = (lv: number) => [...new Set(s().drawings[0].parsedWalls
      .filter((w) => /3\.4\.4\.1/.test(w.fireSeparation ?? '') && (w.level ?? 0) === lv).map((w) => w.framingType))]
    expect([-2, -1, 0, 1, 4].map(shaft)).toEqual([['concrete'], ['concrete'], ['steel-3-5-8-double'], ['wood-2x4-double'], ['wood-2x4-double']])
    // A floor switched to steel stud gets poured stairs, and wood again when it goes back.
    s().setFloorFraming(s().drawings[0].id, 1, 'steel')
    expect(s().placedObjects.filter((x) => x.type === 'stairs' && x.level === 1).map((x) => x.stairMaterial)).toEqual(['concrete', 'concrete'])
    s().setFloorFraming(s().drawings[0].id, 1, 'wood')
    expect(s().placedObjects.filter((x) => x.type === 'stairs' && x.level === 1).map((x) => x.stairMaterial)).toEqual(['wood', 'wood'])
  })

  it('opens the floor over the whole of a stair that doubles back', () => {
    const sol = solveStair({ totalRiseM: 2.76, shape: 'switchback', treadM: 0.28, widthM: 1.1176 })
    expect(stairOpeningM(sol, 0.32)).toEqual(sol.footprint)
  })

  it('stands a standpipe at the mid landing of each stair on every level', () => {
    const build = toBuild(answerAll(parseDescription('4 storey apartment over a concrete podium, 8 suites a floor')))
    s().buildFromDescription(build)
    const pipes = s().placedObjects.filter((o) => o.type === 'standpipe')
    const levels = new Set(s().placedObjects.map((o) => o.level ?? 0))
    expect(pipes.length).toBe(2 * levels.size)
    for (const lv of levels) expect(pipes.filter((o) => (o.level ?? 0) === lv), `level ${lv}`).toHaveLength(2)
    // Each side one riser: the same spot every level.
    const west = pipes.filter((o) => /west/.test(o.label ?? ''))
    for (const o of west) {
      expect(o.x).toBeCloseTo(west[0].x, 3)
      expect(o.z).toBeCloseTo(west[0].z, 3)
    }
  })
})
