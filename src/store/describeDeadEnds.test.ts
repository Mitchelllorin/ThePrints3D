/**
 * DESCRIBE IT, NO DEAD ENDS (build 63).
 *
 * On build 62, describing a building that had to be drawn ("L-shaped", say)
 * built a bare outline the moment "Draw it" was tapped: the rest of the
 * questions were skipped, and framing the outline framed the outline and
 * nothing else. A "4 storey building" came out one storey high. These pin the
 * fixed flow: every answer is kept, the outline is drawn last, and Frame it
 * puts on the storeys, floor and roof that were described.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import { parseDescription, type DescribeSpec } from '../services/describe/parseDescription'
import { answerQuestion, nextQuestion, summarize, toBuild } from '../services/describe/describePlan'
import type { ParsedWall } from '../types'

const s = () => useAppStore.getState()

/** Take the General's suggested answer to every question, as tapping Next would. */
function answerAll(spec: DescribeSpec): DescribeSpec {
  for (let i = 0; i < 30; i++) {
    const q = nextQuestion(spec)
    if (!q) return spec
    spec = answerQuestion(spec, q.id, q.suggested || q.options?.[0]?.value || '')
  }
  throw new Error('the General kept asking')
}

const levelsOf = () => {
  const d = s().drawings[0]
  return new Set(d.parsedWalls.filter((w) => w.source === 'user').map((w) => w.level ?? 0))
}

beforeEach(() => { useAppStore.setState({ describePending: null, describeNote: null, roofAreas: [], floorsAreas: [], placedObjects: [] }) })

describe('Describe it: storeys are kept', () => {
  it('reads "4 storey building" and "4-story building" as four storeys', () => {
    for (const t of ['4 storey building', '4-story building', 'four storey building']) {
      const spec = parseDescription(t)
      expect(spec.buildingStoreys, t).toBe(4)
      expect(spec.unclear, t).toEqual([])
      expect(summarize(spec).find((i) => i.key === 'bldg-storeys')?.text).toBe('4 storeys')
    }
  })

  it('still caps a house at two storeys and says so', () => {
    const spec = parseDescription('three storey house 30 by 40')
    expect(spec.buildingStoreys).toBeUndefined()
    expect(spec.unclear.join(' ')).toMatch(/3 storey/)
  })

  it('stands a described rectangle up four storeys with the roof on the top one', () => {
    // Open floors: the suites are their own job (describeSuites.test).
    const spec = answerAll(answerQuestion(parseDescription('4 storey building 60 x 120, 10 ft walls, 2x6 at 16, slab, flat roof'), 'bldg-use', 'open'))
    const build = toBuild(spec)
    expect(build.drawOutline).toBe(false)
    expect(build.storeys).toBe(4)
    s().buildFromDescription(build)
    expect([...levelsOf()].sort()).toEqual([0, 1, 2, 3])
    expect(s().roofAreas.some((r) => (r.level ?? 0) === 3)).toBe(true)
    for (const lv of [1, 2, 3]) expect(s().floorsAreas.some((a) => (a.level ?? 0) === lv), `deck on ${lv}`).toBe(true)
  })
})

describe('Describe it: a drawn shape is not a dead end', () => {
  it('keeps asking after "Draw it last" and holds every answer for the outline', () => {
    // An L apartment is laid out now (describeSuites.test); an octagon is drawn.
    let spec = parseDescription('octagon 4 storey apartment building')
    const q = nextQuestion(spec)
    expect(q?.kind).toBe('draw')
    spec = answerQuestion(spec, q!.id, 'draw')
    // The footprint is settled; the General moves on instead of building.
    expect(spec.outlineByHand).toBe(true)
    expect(nextQuestion(spec)?.id).not.toBe('footprint')
    spec = answerAll(spec)
    const build = toBuild(spec)
    expect(build.drawOutline).toBe(true)
    expect(build.storeys).toBe(4)
    expect(build.roof?.element).toBe('Flat')
  })

  it('Frame it on the drawn outline carries it up the storeys and puts the roof on', () => {
    const spec = answerAll(answerQuestion(answerQuestion(parseDescription('L-shaped 4 storey building, 10 ft walls, 2x6 at 16, slab, flat roof'), 'bldg-use', 'open'), 'footprint', 'draw'))
    s().buildFromDescription(toBuild(spec))
    // Nothing stood yet: the user draws the outline first.
    expect(s().describePending?.storeys).toBe(4)
    expect(s().drawings[0].parsedWalls.filter((w) => w.source === 'user')).toHaveLength(0)
    expect(s().roofAreas).toHaveLength(0)

    // The user draws an L, in sheet pixels (10 mm a pixel).
    const L: [number, number][] = [[100, 100], [1300, 100], [1300, 500], [700, 500], [700, 900], [100, 900]]
    const t = 140 / 10
    useAppStore.setState((st) => {
      const d = st.drawings[0]
      d.parsedWalls = L.map(([x1, y1], i) => {
        const [x2, y2] = L[(i + 1) % L.length]
        return { x1, y1, x2, y2, thickness: t, source: 'user', framingType: 'wood-2x6', wallRole: 'exterior-bearing', level: 0 } as ParsedWall
      })
      return st
    })

    s().standWalls()
    expect(s().describePending).toBeNull()
    expect([...levelsOf()].sort()).toEqual([0, 1, 2, 3])
    // All six walls of the L go up, the inside corner included.
    for (const lv of [1, 2, 3]) {
      expect(s().drawings[0].parsedWalls.filter((w) => (w.level ?? 0) === lv), `level ${lv}`).toHaveLength(6)
    }
    expect(s().roofAreas.some((r) => (r.level ?? 0) === 3 && r.elementType === 'Flat')).toBe(true)
  })

  it('a held description never lands on a different sheet', () => {
    const spec = answerAll(answerQuestion(answerQuestion(parseDescription('L-shaped 3 storey building, 9 ft walls, 2x4 at 16, slab, gable 4/12'), 'bldg-use', 'open'), 'footprint', 'draw'))
    s().buildFromDescription(toBuild(spec))
    expect(s().describePending).not.toBeNull()
    useAppStore.setState((st) => { st.floorplanOverlay.drawingId = 'some-other-sheet'; return st })
    s().standWalls()
    expect(s().describePending).toBeNull()
  })
})
