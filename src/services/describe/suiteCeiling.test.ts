import { describe, it, expect } from 'vitest'
import { suiteFitOut, headsFor, CEILING } from './suiteFitOut'

const FT = 304.8
const IN = 25.4
const frame = {
  widthMm: 24 * FT, depthMm: 28 * FT, shellHalfMm: 2.75 * IN,
  bedWMm: 12 * FT, bedDMm: 13 * FT, bathWMm: 8 * FT, bathDMm: 8 * FT,
  entryU: 24 * FT - 8 * FT - 18 * IN - 6 * IN, entryWMm: 36 * IN,
}

describe('a suite\'s ceiling: bulkheads and sprinkler heads', () => {
  const f = suiteFitOut(frame)
  const bulkheads = f.fixtures.filter((x) => x.type === 'bulkhead')
  const heads = f.fixtures.filter((x) => x.type === 'sprinkler-head')

  it('drops a bulkhead over the kitchen uppers and one along the corridor wall for the ducts', () => {
    expect(bulkheads.map((b) => b.name).sort()).toEqual(['duct bulkhead', 'kitchen bulkhead'])
    const k = bulkheads.find((b) => b.name === 'kitchen bulkhead')!
    expect(k.facing).toBe('u+')
    expect(k.dMm).toBeCloseTo(14 * IN)
    // Runs the kitchen's full length, over the fridge to the last counter.
    expect(k.wMm).toBeGreaterThan(10 * FT)
    const d = bulkheads.find((b) => b.name === 'duct bulkhead')!
    expect(d.facing).toBe('v-')
    expect(d.u + d.wMm / 2).toBeLessThan(frame.widthMm - frame.bathWMm)
    expect(bulkheads.every((b) => b.hMm === 12 * IN)).toBe(true)
  })

  it('puts a sprinkler head in the bedroom, the kitchen and the 64 sq ft bath, two in the 20\' living room', () => {
    expect(heads.map((h) => h.name.replace(' sprinkler head', '')).sort()).toEqual(['bathroom', 'bedroom', 'kitchen', 'living room', 'living room'])
  })

  it('keeps heads 8\' apart, off the walls and out from under the bulkheads', () => {
    for (let i = 0; i < heads.length; i++) {
      const a = heads[i]
      expect(a.u).toBeGreaterThan(CEILING.headMinOffWallMm)
      expect(a.u).toBeLessThan(frame.widthMm - CEILING.headMinOffWallMm)
      expect(a.v).toBeLessThan(frame.depthMm - CEILING.ductBulkheadDMm)
      for (let j = i + 1; j < heads.length; j++) {
        expect(Math.hypot(a.u - heads[j].u, a.v - heads[j].v)).toBeGreaterThanOrEqual(CEILING.headMinApartMm)
      }
    }
  })

  it('skips the bath head when the bath is under 55 sq ft', () => {
    const small = suiteFitOut({ ...frame, bathWMm: 5 * FT, bathDMm: 8 * FT })
    expect(small.fixtures.some((x) => x.name === 'bathroom sprinkler head')).toBe(false)
  })

  it('splits a room over 16\' into a head per 16\' share', () => {
    expect(headsFor({ name: 'big', u1: 0, v1: 0, u2: 30 * FT, v2: 12 * FT })).toHaveLength(2)
    expect(headsFor({ name: 'small', u1: 0, v1: 0, u2: 12 * FT, v2: 12 * FT })).toEqual([{ u: 6 * FT, v: 6 * FT }])
  })
})
