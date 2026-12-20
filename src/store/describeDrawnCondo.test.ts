/**
 * DESCRIBE IT: A CONDO YOU DRAW (Mitchell, 14 Dec 2026: "it's still not
 * letting me draw a shape or lay out a suite").
 *
 * A multi-family building could only be a bar, an L, a U or a T. Any other
 * shape fell back to the plain drawn shell, and picking "Suites" for it did
 * nothing: no podium, no parkade, no suites. Now "Draw it" is a shape: you
 * draw the outline, Frame it stands the podium, the parkade and the wood
 * storeys on it, and the suites go in space by space with ▦ Suite.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import { useConfigStore } from './useConfigStore'
import { parseDescription, type DescribeSpec } from '../services/describe/parseDescription'
import { answerQuestion, nextQuestion, toBuild, isApartment, questionFor } from '../services/describe/describePlan'
import type { ParsedWall } from '../types'

const s = () => useAppStore.getState()
const FT = 304.8

function answerAll(spec: DescribeSpec, pick: Record<string, string> = {}): DescribeSpec {
  for (let i = 0; i < 30; i++) {
    const q = nextQuestion(spec)
    if (!q) return spec
    spec = answerQuestion(spec, q.id, pick[q.id] ?? q.suggested ?? q.options?.[0]?.value ?? '')
  }
  throw new Error('the General kept asking')
}

describe('a condo drawn by hand', () => {
  it('offers Draw it as a shape for a multi-family building', () => {
    const spec = parseDescription('4 storey condo building over a podium')
    const q = questionFor(spec, 'apt-shape')
    expect(q?.options?.map((o) => o.value)).toContain('draw')
  })

  it('stays multi-family when drawn, and opens the drawing tools', () => {
    let spec = parseDescription('4 storey condo building over a podium with 1 level of underground parking')
    spec = answerQuestion(spec, 'apt-shape', 'draw')
    expect(isApartment(spec)).toBe(true)
    spec = answerAll(spec)
    const b = toBuild(spec)
    expect(b.drawOutline).toBe(true)
    expect(b.multiFamily).toEqual({ podium: true, parkadeLevels: 1, woodStoreys: 4, ground: 'concrete' })
    expect(b.storeys).toBe(5)
    expect(b.drawn.blank).toBe(true)
  })

  it('picking Suites for an odd shape keeps it multi-family', () => {
    let spec = answerQuestion(parseDescription('an octagon shaped 4 storey building'), 'bldg-use', 'suites')
    expect(spec.aptDrawn).toBe(true)
    expect(isApartment(spec)).toBe(true)
    spec = answerAll(spec)
    expect(toBuild(spec).multiFamily).toBeTruthy()
  })

  it('Frame it stands the podium, the parkade and the wood storeys on what was drawn', () => {
    let spec = parseDescription('4 storey condo building over a podium with 1 level of underground parking')
    spec = answerAll(answerQuestion(spec, 'apt-shape', 'draw'))
    s().buildFromDescription(toBuild(spec))
    expect(s().describePending?.multiFamily).toBeTruthy()
    // Draw a 100' x 60' outline.
    const k = s().drawings[0].scaleMmPerPx ?? 10
    const p = (ft: number) => (10 * FT + ft * FT) / k
    const seg = (x1: number, y1: number, x2: number, y2: number): ParsedWall => ({
      x1: p(x1), y1: p(y1), x2: p(x2), y2: p(y2), thickness: 165 / k, source: 'user', level: 0,
      framingType: 'wood-2x6', wallRole: 'exterior-bearing',
    } as ParsedWall)
    useAppStore.setState((st) => {
      st.drawings[0].parsedWalls.push(seg(0, 0, 100, 0), seg(100, 0, 100, 60), seg(100, 60, 0, 60), seg(0, 60, 0, 0))
    })
    s().standWalls()
    const walls = s().drawings[0].parsedWalls
    const levels = new Set(walls.map((w) => w.level ?? 0))
    for (const lv of [-1, 0, 1, 2, 3, 4]) expect(levels.has(lv)).toBe(true)
    expect(walls.filter((w) => (w.level ?? 0) === 0).every((w) => w.framingType === 'concrete')).toBe(true)
    expect(walls.filter((w) => w.level === -1).every((w) => w.framingType === 'concrete')).toBe(true)
    expect(walls.filter((w) => w.level === 2).every((w) => w.framingType !== 'concrete')).toBe(true)
    const cfg = useConfigStore.getState()
    expect(cfg.buildType).toBe('residential-multi')
    expect(cfg.mfPodium).toBe(true)
    expect(cfg.mfParkadeLevels).toBe(1)
    expect(s().describeNote).toMatch(/Suite/)
  })

  it('suites laid out before Frame it go up every floor with their doors and kitchens', () => {
    let spec = parseDescription('3 storey condo building, no podium')
    spec = answerAll(answerQuestion(spec, 'apt-shape', 'draw'))
    useAppStore.setState({ placedObjects: [], balconies: [] })
    s().buildFromDescription(toBuild(spec))
    const k = s().drawings[0].scaleMmPerPx ?? 10
    const p = (ft: number) => (10 * FT + ft * FT) / k
    const seg = (x1: number, y1: number, x2: number, y2: number, t = 165): ParsedWall => ({
      x1: p(x1), y1: p(y1), x2: p(x2), y2: p(y2), thickness: t / k, source: 'user', level: 0,
      framingType: 'wood-2x6', wallRole: 'exterior-bearing',
    } as ParsedWall)
    useAppStore.setState((st) => {
      st.drawings[0].parsedWalls.push(
        seg(0, 0, 48, 0), seg(48, 0, 48, 62), seg(48, 62, 0, 62), seg(0, 62, 0, 0),
        seg(0, 28, 48, 28, 140), seg(0, 34, 48, 34, 140), seg(24, 0, 24, 28, 140), seg(24, 34, 24, 62, 140),
      )
    })
    expect(s().layOutSuiteAt(0, { x: p(12), y: p(14) }).floors).toBe(1)
    s().standWalls()
    const names = (s().drawings[0].planRooms ?? []).filter((r) => /^Suite/.test(r.name)).map((r) => r.name).sort()
    expect(names).toEqual(['Suite 101', 'Suite 201', 'Suite 301'])
    const entries = s().placedObjects.filter((o) => /Suite \d+ entry$/.test(o.label ?? ''))
    expect(entries.map((o) => o.level).sort()).toEqual([0, 1, 2])
  })
})
