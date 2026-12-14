/**
 * LAY THE SUITES OUT YOURSELF (Mitchell, 14 Dec 2026: "it doesn't really let
 * you do that it just sort of does it automatically ... I'd rather have it so
 * that the user does it or that the user has at least input if they want").
 *
 * Describe a condo and pick "I'll lay them out": the corridor, the stairs and
 * the elevator go in and each floor is left open. Draw a wall between two
 * suites, tap ▦ Suite with a studio, a one-bed or a two-bed picked, and it
 * goes on every floor up (the wall too), or on one floor. A suite the planner
 * laid out can be tapped and laid out again as another kind.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import { useConfigStore } from './useConfigStore'
import type { ParsedWall } from '../types'
import { parseDescription, type DescribeSpec } from '../services/describe/parseDescription'
import { answerQuestion, nextQuestion, toBuild } from '../services/describe/describePlan'
import { DRAWN_MARGIN_MM } from '../services/drawnProject'

const s = () => useAppStore.getState()
const FT = 304.8

/** Every question answered as suggested, except the ones given. */
function answer(text: string, pick: Record<string, string> = {}): DescribeSpec {
  let spec = parseDescription(text)
  for (let i = 0; i < 40; i++) {
    const q = nextQuestion(spec)
    if (!q) return spec
    spec = answerQuestion(spec, q.id, pick[q.id] ?? q.suggested ?? q.options?.[0]?.value ?? '')
  }
  throw new Error('kept asking')
}

function build(spec: DescribeSpec) {
  s().clearWorkspace()
  s().buildFromDescription(toBuild(spec))
  const d = s().drawings[0]
  const k = d.scaleMmPerPx ?? 10
  /** Plan feet to sheet pixels. */
  const p = (ft: number) => (DRAWN_MARGIN_MM + ft * FT) / k
  return { k, p, at: (x: number, y: number) => ({ x: p(x), y: p(y) }) }
}

const walls = () => s().drawings[0].parsedWalls
const onLevel = (lv: number) => walls().filter((w) => (w.level ?? 0) === lv)
const labelsOn = (lv: number) => s().placedObjects.filter((o) => (o.level ?? 0) === lv).map((o) => o.label ?? '')

beforeEach(() => useConfigStore.getState().set({ buildType: 'residential-single', mfPodium: true, mfParkadeLevels: 0 }))

describe('Describe asks who lays out the suites', () => {
  it('offers laying them out yourself first, and suggests it', () => {
    // Walk to the layout question.
    let q = null as ReturnType<typeof nextQuestion>
    let sp = parseDescription('4 storey apartment building')
    for (let i = 0; i < 40; i++) {
      q = nextQuestion(sp)
      if (!q || q.id === 'layout') break
      sp = answerQuestion(sp, q.id, q.suggested ?? q.options?.[0]?.value ?? '')
    }
    expect(q?.id).toBe('layout')
    expect(q?.options?.map((o) => o.value)).toEqual(['hand', 'rooms', 'shell'])
    expect(q?.suggested).toBe('hand')
  })

  it("I'll lay them out: corridor, stairs and elevator, every floor open, and a note on how", () => {
    const spec = answer('4 storey apartment building')
    expect(spec.layout).toBe('hand')
    build(spec)
    // No suites laid out for you: no fixtures, no suite doors, no suite rooms.
    expect(s().placedObjects.some((o) => /^Suite /.test(o.label ?? ''))).toBe(false)
    expect(s().placedObjects.some((o) => o.type === 'toilet')).toBe(false)
    expect((s().drawings[0].planRooms ?? []).some((r) => /^Suite /.test(r.name))).toBe(false)
    // The corridor and the stairs and elevator are there on every floor.
    for (let lv = 0; lv <= 4; lv++) {
      expect(onLevel(lv).some((w) => /corridor/.test(w.fireSeparation ?? '')), `corridor on ${lv}`).toBe(true)
      expect(s().placedObjects.some((o) => (o.level ?? 0) === lv && o.type === 'elevator'), `elevator on ${lv}`).toBe(true)
    }
    expect(s().describeNote).toMatch(/yours to lay out/)
    expect(s().describeNote).toMatch(/Studio, 1 bed or 2 bed/)
  })

  it("an L, a U or a T left for you: wings and cores, no suites", () => {
    for (const shape of ['L', 'U', 'T']) {
      build(answer(`4 storey ${shape} shaped apartment building`, { 'apt-shape': shape }))
      expect(s().placedObjects.some((o) => /^Suite /.test(o.label ?? '')), shape).toBe(false)
      expect(onLevel(2).some((w) => /corridor/.test(w.fireSeparation ?? '')), shape).toBe(true)
      expect(s().placedObjects.filter((o) => o.type === 'stairs').length, shape).toBeGreaterThan(0)
    }
  })

  it('Lay them out for me still lays out every suite', () => {
    build(answer('4 storey apartment building', { layout: 'rooms' }))
    expect(labelsOn(1).some((l) => /^Suite 201 entry/.test(l))).toBe(true)
    expect(s().placedObjects.some((o) => o.type === 'toilet')).toBe(true)
  })
})

describe('laying out the suites yourself on a described condo', () => {
  /**
   * The bar over a steel ground floor, 8 suites a floor: the front row runs
   * from the west end bay (12') to the elevator core at 60', 0 to 28' deep.
   */
  function openCondo() {
    const g = build(answer('4 storey apartment building'))
    // A wall between two suites, drawn on the ground floor: 34' from the end bay.
    const t = 165 / g.k
    useAppStore.setState((st) => {
      st.drawings[0].parsedWalls.push({
        x1: g.p(46), y1: g.p(0.25), x2: g.p(46), y2: g.p(28), thickness: t, source: 'user', level: 0,
        framingType: 'wood-2x4-double', wallRole: 'interior-bearing',
      } as ParsedWall)
    })
    return g
  }

  it('a two-bed goes in the space you tap, on every floor up, with the wall you drew carried up', () => {
    const { at, p } = openCondo()
    const before = (lv: number) => onLevel(lv).filter((w) => Math.abs(w.x1 - p(46)) < 1 && Math.abs(w.x2 - p(46)) < 1).length
    expect(before(3)).toBe(0)
    const r = s().layOutSuiteAt(0, at(29, 14), { kind: '2bed' })
    expect(r.note).toMatch(/two-bed/)
    expect(r.floors).toBe(5)
    for (let lv = 0; lv <= 4; lv++) {
      const l = labelsOn(lv)
      expect(l.some((x) => / bedroom window$/.test(x)), `bedroom 1 on ${lv}`).toBe(true)
      expect(l.some((x) => / bedroom 2 window$/.test(x)), `bedroom 2 on ${lv}`).toBe(true)
      expect(l.some((x) => / bedroom 2 door$/.test(x)), `bedroom 2 door on ${lv}`).toBe(true)
      expect(l.some((x) => / entry$/.test(x)), `entry on ${lv}`).toBe(true)
      expect(before(lv), `wall carried to ${lv}`).toBe(1)
    }
    // The wall carried up is a rated suite separation.
    expect(onLevel(3).find((w) => Math.abs(w.x1 - p(46)) < 1)?.fireSeparation).toMatch(/1 h/)
  })

  it('This floor: the suite goes on the floor you tap and nowhere else', () => {
    const { at } = openCondo()
    const r = s().layOutSuiteAt(0, at(29, 14), { kind: 'studio', everyFloor: false })
    expect(r.floors).toBe(1)
    expect(r.note).toMatch(/studio/)
    expect(labelsOn(0).some((l) => / patio door$/.test(l))).toBe(true)
    // A studio has no bedroom.
    expect(labelsOn(0).some((l) => /bedroom/.test(l))).toBe(false)
    expect(labelsOn(1).some((l) => /^Suite/.test(l))).toBe(false)
  })

  it('tapping it again with another kind lays it out fresh, nothing left over', () => {
    const { at } = openCondo()
    s().layOutSuiteAt(0, at(29, 14), { kind: '2bed' })
    const r = s().layOutSuiteAt(0, at(29, 14), { kind: '1bed' })
    expect(r.floors).toBe(5)
    for (let lv = 0; lv <= 4; lv++) {
      expect(labelsOn(lv).some((l) => /bedroom 2/.test(l)), `no bedroom 2 on ${lv}`).toBe(false)
      expect(labelsOn(lv).filter((l) => / entry$/.test(l)).length, `one entry on ${lv}`).toBe(1)
      expect(s().balconies.filter((b) => (b.level ?? 0) === lv).length).toBeLessThanOrEqual(1)
    }
  })

  it('says which kind fits when the one picked does not', () => {
    const { at } = openCondo()
    // The 14' left over past the wall: too narrow for a two-bed or a one-bed.
    const r = s().layOutSuiteAt(0, at(53, 14), { kind: '2bed' })
    expect(r.floors).toBe(0)
    expect(r.note).toMatch(/too small for a two-bed/)
  })
})

describe('changing a suite the planner laid out', () => {
  it('a one-bed laid out for you becomes a studio when you tap it with Studio', () => {
    const { at } = build(answer('4 storey apartment building', { layout: 'rooms' }))
    // Suite 201 on level 1 is the first in the front row: 12' to 36', 0 to 28'.
    expect(labelsOn(1).some((l) => /^Suite 201 bedroom door$/.test(l))).toBe(true)
    const r = s().layOutSuiteAt(1, at(24, 20), { kind: 'studio', everyFloor: false })
    expect(r.floors).toBe(1)
    expect(r.name).toBe('Suite 201')
    expect(labelsOn(1).some((l) => /^Suite 201 bedroom/.test(l))).toBe(false)
    expect(labelsOn(1).filter((l) => /^Suite 201 entry$/.test(l)).length).toBe(1)
    expect(labelsOn(1).filter((l) => /^Suite 201 toilet$/.test(l)).length).toBe(1)
    // Its old bedroom and bath walls went with it; the next suite's stayed.
    expect(onLevel(1).some((w) => w.suiteKey === 'plan-Suite 201')).toBe(false)
    expect(onLevel(1).some((w) => w.suiteKey === 'plan-Suite 202')).toBe(true)
  })
})
