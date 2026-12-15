/**
 * WINDOWS IN THE EXIT STAIRS ARE AN OPTION (Mitchell, 15 Dec 2026): every
 * floor, the lower floors only, or none, and each one can be deleted after.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import { parseDescription, type DescribeSpec } from '../services/describe/parseDescription'
import { answerQuestion, apartmentPlanFor, nextQuestion, questionFor, summarize, toBuild } from '../services/describe/describePlan'

const SAID = '4 storey apartment over a concrete podium, 8 suites a floor'
const s = () => useAppStore.getState()

function answerAll(spec: DescribeSpec): DescribeSpec {
  for (let i = 0; i < 30; i++) {
    const q = nextQuestion(spec)
    if (!q) return spec
    expect(q.id).not.toBe('stair-windows')
    spec = answerQuestion(spec, q.id, q.id === 'layout' ? 'rooms' : q.suggested)
  }
  throw new Error('the General kept asking')
}
const floorsWith = (spec: DescribeSpec) =>
  [...new Set(apartmentPlanFor(spec).openings.filter((o) => /^Stair (landing )?window/.test(o.label)).map((o) => o.level))].sort()

beforeEach(() => { s().clearWorkspace() })

describe('stairwell windows', () => {
  for (const shape of ['', ', L shaped']) {
    it(`go on the floors picked${shape}`, () => {
      const spec = parseDescription(SAID + shape)
      const every = floorsWith(spec)
      expect(every.length).toBeGreaterThan(3)
      const q = questionFor(spec, 'stair-windows')!
      expect(q.current).toBe('all')
      for (const o of q.options!) {
        const next = answerQuestion(spec, 'stair-windows', o.value)
        expect(questionFor(next, 'stair-windows')!.current).toBe(o.value)
        expect(floorsWith(next), o.label).toEqual(o.value === 'all' ? every : every.filter((l) => l < +o.value))
        if (o.value !== 'all') expect(floorsWith(next).length, o.label).toBeLessThan(every.length)
      }
    })
  }

  it('is on the list to tap, except on an outline drawn by hand', () => {
    const spec = parseDescription(SAID)
    expect(summarize(spec).some((i) => i.key === 'stair-windows' && i.filled)).toBe(true)
    expect(summarize(answerQuestion(spec, 'apt-shape', 'draw')).some((i) => i.key === 'stair-windows')).toBe(false)
  })

  it('reads it said in the description, the storeys left alone', () => {
    const said: Array<[string, number | undefined]> = [
      ['no stairwell windows', 0], ['no windows in the stairwells', 0], ['without stair windows', 0],
      ['stairwell windows on the first two floors only', 2], ['windows in the stairs on the bottom floor', 1],
      ['stair windows on the lower floors', 2], ['stairwell windows on every floor', undefined],
    ]
    for (const [words, n] of said) {
      for (const text of [`${SAID}, ${words}`, `${words}, ${SAID}`]) {
        const spec = parseDescription(text)
        expect(spec.stairWindowFloors, text).toBe(n)
        expect(spec.aptStoreys, text).toBe(4)
        expect(spec.openings, text).toEqual([])
        expect(spec.unclear, text).toEqual([])
      }
    }
  })

  it('builds them on the floors picked, and one can be deleted on its own', () => {
    const spec = answerQuestion(answerAll(parseDescription(SAID)), 'stair-windows', '2')
    s().buildFromDescription(toBuild(spec))
    const wins = () => s().placedObjects.filter((o) => /^Stair landing window/.test(o.label ?? ''))
    expect(wins().map((o) => o.level ?? 0).sort()).toEqual([0, 0, 1, 1])
    const gone = wins()[3]
    s().removePlacedObject(gone.id)
    expect(wins()).toHaveLength(3)
    expect(wins().some((o) => o.id === gone.id)).toBe(false)
  })
})
