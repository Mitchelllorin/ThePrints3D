/**
 * WHAT DESCRIBE IT BUILDS, YOU CAN BUILD BY HAND (Mitchell, 14 Dec 2026: the
 * multi-family work in Describe it has to be there across the app).
 *
 * Two places it was not: a steel stud ground floor (Describe it built one; a
 * condo you drew only ever got a concrete podium), and a party wall you picked
 * yourself (double 2x4, 1" gap) that never counted as a party wall, so the
 * floor did not split into suites and the wall did not show orange.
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
import { answerQuestion, nextQuestion, toBuild } from '../services/describe/describePlan'
import { isPartyWall, fireSeparationOf, hasPartyWalls } from '../services/isolateView'
import type { ParsedWall } from '../types'

const s = () => useAppStore.getState()
const FT = 304.8

function answerAll(spec: DescribeSpec): DescribeSpec {
  for (let i = 0; i < 30; i++) {
    const q = nextQuestion(spec)
    if (!q) return spec
    spec = answerQuestion(spec, q.id, q.suggested ?? q.options?.[0]?.value ?? '')
  }
  throw new Error('the General kept asking')
}

describe('a steel stud ground floor, drawn by hand', () => {
  it('Describe it passes the ground floor along with a drawn condo', () => {
    let spec = parseDescription('4 storey condo building with a steel stud ground floor')
    spec = answerAll(answerQuestion(spec, 'apt-shape', 'draw'))
    expect(toBuild(spec).multiFamily?.ground).toBe('steel')
  })

  it('Frame it makes the drawn ground storey steel stud, not a concrete podium', () => {
    let spec = parseDescription('4 storey condo building with a steel stud ground floor and 1 level of underground parking')
    spec = answerAll(answerQuestion(spec, 'apt-shape', 'draw'))
    s().buildFromDescription(toBuild(spec))
    const k = s().drawings[0].scaleMmPerPx ?? 10
    const p = (ft: number) => (10 * FT + ft * FT) / k
    const seg = (x1: number, y1: number, x2: number, y2: number, ft = 'wood-2x6', role = 'exterior-bearing'): ParsedWall => ({
      x1: p(x1), y1: p(y1), x2: p(x2), y2: p(y2), thickness: 165 / k, source: 'user', level: 0,
      framingType: ft, wallRole: role,
    } as ParsedWall)
    useAppStore.setState((st) => {
      st.drawings[0].parsedWalls.push(
        seg(0, 0, 100, 0), seg(100, 0, 100, 60), seg(100, 60, 0, 60), seg(0, 60, 0, 0),
        seg(50, 0, 50, 60, 'wood-2x4-double', 'interior-bearing'),
      )
    })
    s().standWalls()
    const walls = s().drawings[0].parsedWalls
    const ground = walls.filter((w) => w.source === 'user' && (w.level ?? 0) === 0)
    expect(ground.filter((w) => w.framingType === 'steel-6')).toHaveLength(4)
    // The party wall stays a party wall, in steel.
    expect(ground.some((w) => w.framingType === 'steel-3-5-8-double')).toBe(true)
    expect(ground.some((w) => /podium/i.test(w.fireSeparation ?? ''))).toBe(false)
    // The parkade under it is still cast.
    expect(walls.filter((w) => w.level === -1).every((w) => w.framingType === 'concrete')).toBe(true)
    // Wood above.
    expect(walls.filter((w) => w.level === 2).every((w) => (w.framingType ?? '').startsWith('wood-'))).toBe(true)
    const cfg = useConfigStore.getState()
    expect(cfg.mfPodium).toBe(true)
    expect(cfg.mfGround).toBe('steel')
  })
})

describe('a party wall picked by hand', () => {
  it('a double-row wall is a party wall without a rating set on it', () => {
    const w = { framingType: 'wood-2x4-double' } as ParsedWall
    expect(isPartyWall(w)).toBe(true)
    expect(fireSeparationOf(w)).toMatch(/1 h fire separation/)
    expect(isPartyWall({ framingType: 'steel-3-5-8-double' } as ParsedWall)).toBe(true)
  })

  it('a single wall is not, and a podium wall still is not', () => {
    expect(isPartyWall({ framingType: 'wood-2x4' } as ParsedWall)).toBe(false)
    expect(isPartyWall({ framingType: 'concrete', fireSeparation: '2 h podium (BCBC 3.2.1.2)' } as ParsedWall)).toBe(false)
  })

  it('splits the floor it is on into suites', () => {
    const walls = [
      { x1: 0, y1: 0, x2: 10, y2: 0, level: 1, framingType: 'wood-2x6' },
      { x1: 5, y1: 0, x2: 5, y2: 10, level: 1, framingType: 'wood-2x4-double' },
    ] as ParsedWall[]
    expect(hasPartyWalls(walls, 1)).toBe(true)
    expect(hasPartyWalls(walls, 0)).toBe(false)
  })
})
