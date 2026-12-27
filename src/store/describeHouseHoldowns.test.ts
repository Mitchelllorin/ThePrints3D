/**
 * HOLDOWNS ON A DESCRIBED HOUSE. A Part 9 house has none (it is braced with
 * anchor bolts at each braced wall panel's ends); an engineered one puts a
 * 2-ply post with a holdown at each end of each outside wall.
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

const s = () => useAppStore.getState()

function answerAll(spec: DescribeSpec): DescribeSpec {
  for (let i = 0; i < 30; i++) {
    const q = nextQuestion(spec)
    if (!q) return spec
    spec = answerQuestion(spec, q.id, q.suggested || q.options?.[0]?.value || '')
  }
  throw new Error('kept asking')
}

const tiedPacks = () => s().drawings[0].parsedWalls.flatMap((w) => (w.studPacks ?? []).filter((k) => k.end))

beforeEach(() => { useAppStore.setState({ describePending: null, describeNote: null, roofAreas: [], floorsAreas: [], placedObjects: [] }) })

describe('Describe it: holdowns on a house', () => {
  it('a Part 9 house has none', () => {
    s().buildFromDescription(toBuild(answerAll(parseDescription('3 bedroom bungalow'))))
    expect(s().drawings[0].shearTies).toBeUndefined()
    expect(tiedPacks()).toHaveLength(0)
  })

  it('an engineered house puts a 2-ply holdown post at each end of its outside walls', () => {
    const spec = answerQuestion(answerAll(parseDescription('3 bedroom bungalow')), 'shear-ties', 'holdowns')
    s().buildFromDescription(toBuild(spec))
    const d = s().drawings[0]
    expect(d.shearTies).toBe('holdowns')
    const posts = tiedPacks()
    expect(posts.length).toBeGreaterThanOrEqual(8)
    expect(posts.every((p) => p.studs === 2 && p.tie === 'holdowns')).toBe(true)
    // Only the outside walls.
    for (const w of d.parsedWalls) if (w.studPacks?.some((k) => k.end)) expect(w.wallRole).toBe('exterior-bearing')
  })
})
