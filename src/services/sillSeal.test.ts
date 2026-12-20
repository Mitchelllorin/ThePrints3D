import { describe, it, expect } from 'vitest'
import { anchorBoltsAlong, ANCHOR_OC_M, ANCHOR_END_M, gasketWidthIn, sillSealText } from './sillSeal'

describe('anchor bolts along a sill plate (BCBC 9.23.6.1)', () => {
  it('one near each end, none more than 2.4 m apart', () => {
    const xs = anchorBoltsAlong(0, 10)
    expect(xs[0]).toBeLessThan(ANCHOR_END_M)
    expect(10 - xs[xs.length - 1]).toBeLessThan(ANCHOR_END_M)
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeLessThan(ANCHOR_OC_M + 1e-9)
  })
  it('none in a doorway', () => {
    const xs = anchorBoltsAlong(0, 10, (x) => x > 4 && x < 5)
    expect(xs.some((x) => x > 4 && x < 5)).toBe(false)
  })
  it('two on a short plate', () => {
    expect(anchorBoltsAlong(0, 1.2)).toHaveLength(2)
  })
})

describe('sill gasket', () => {
  it('comes 3-1/2" for a 2x4 plate and 5-1/2" for anything wider', () => {
    expect(gasketWidthIn(0.089)).toBe(3.5)
    expect(gasketWidthIn(0.14)).toBe(5.5)
    expect(gasketWidthIn(0.184)).toBe(5.5)
  })
  it('is the default', () => {
    expect(sillSealText(undefined)).toMatch(/gasket/)
  })
})
