import { describe, it, expect } from 'vitest'
import { checkCalibration } from './calibrationCheck'

const FT = 304.8

describe('checkCalibration', () => {
  it('accepts a good pair of points', () => {
    const r = checkCalibration({ pxDist: 900, realMm: 30 * FT, rasterWidth: 3000, rasterHeight: 2000 })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.mmPerPx).toBeCloseTo(30 * FT / 900)
  })
  it('refuses A and B on top of each other (a slipped tap)', () => {
    const r = checkCalibration({ pxDist: 4, realMm: 30 * FT, rasterWidth: 3000, rasterHeight: 2000 })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('too-close')
  })
  it('refuses a short gap on a big print', () => {
    expect(checkCalibration({ pxDist: 50, realMm: 30 * FT, rasterWidth: 3000, rasterHeight: 2000 }).ok).toBe(false)
  })
  it('refuses a sheet kilometres wide (wrong number typed)', () => {
    const r = checkCalibration({ pxDist: 900, realMm: 3000 * FT, rasterWidth: 3000, rasterHeight: 2000 })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('too-big')
  })
  it('refuses a sheet smaller than a hand', () => {
    const r = checkCalibration({ pxDist: 900, realMm: 50, rasterWidth: 3000, rasterHeight: 2000 })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('too-small')
  })
})
