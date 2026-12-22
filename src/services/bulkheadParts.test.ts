import { describe, it, expect } from 'vitest'
import { bulkheadParts, BULKHEAD_RUNG_OC_M } from './bulkheadParts'

describe('a suite bulkhead, built the way framers build one', () => {
  const parts = bulkheadParts(2.4, 0.61, 0.305)
  const named = (re: RegExp) => parts.filter((p) => re.test(p.info))

  it('is two 2x2 ladders: a top plate and a bottom plate each, rungs at 24"', () => {
    expect(named(/top plate/)).toHaveLength(2)
    expect(named(/bottom plate/)).toHaveLength(2)
    const rungs = named(/rung/)
    expect(rungs.length % 2).toBe(0)
    const xs = [...new Set(rungs.map((r) => r.pos[0].toFixed(3)))].map(Number).sort((a, b) => a - b)
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeLessThanOrEqual(BULKHEAD_RUNG_OC_M + 1e-6)
    // One at each end.
    expect(xs[0]).toBeLessThan(-1.15)
    expect(xs[xs.length - 1]).toBeGreaterThan(1.15)
  })

  it('has cross pieces joining the bottoms, drywall on the face and underside, and corner bead', () => {
    expect(named(/cross piece/).length).toBeGreaterThanOrEqual(5)
    expect(named(/drywall/)).toHaveLength(2)
    expect(named(/corner bead/i)).toHaveLength(2)
  })

  it('keeps every piece inside the box it fills', () => {
    for (const p of parts) {
      for (let a = 0; a < 3; a++) {
        const half = [2.4, 0.305, 0.61][a] / 2 + 0.003
        expect(Math.abs(p.pos[a]) + p.size[a] / 2).toBeLessThanOrEqual(half)
      }
    }
  })

  it('shows only the framing when the drywall is off', () => {
    const bare = bulkheadParts(2.4, 0.61, 0.305, { board: false })
    expect(bare.every((p) => p.what === 'framing')).toBe(true)
  })
})
