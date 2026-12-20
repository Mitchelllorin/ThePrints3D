import { describe, expect, it } from 'vitest'
import { ENTRY_GRADE_DROP_M, PORCH_BEAM_UNDERSIDE_M, PORCH_POST_M, entrySteps, frontEntryParts } from './frontEntry'
import { ENTRY_SIZE, ENTRY_TREAD_MM } from './describe/housePlan'

const porch = () => frontEntryParts(ENTRY_SIZE.porch.w / 1000, (ENTRY_SIZE.porch.d + ENTRY_TREAD_MM) / 1000, true)
const top = (p: { pos: number[]; size: number[] }) => p.pos[1] + p.size[1] / 2

describe('the front entry, part by part (BCBC Part 9)', () => {
  it('steps down to grade with risers and treads a private stair allows (9.8.4)', () => {
    const st = entrySteps(2.1)
    expect(st.risers * st.riserM).toBeCloseTo(ENTRY_GRADE_DROP_M)
    expect(st.riserM).toBeLessThanOrEqual(0.2)
    expect(st.riserM).toBeGreaterThanOrEqual(0.125)
    // Three risers or fewer: no handrail needed (9.8.7.1).
    expect(st.risers).toBeLessThanOrEqual(3)
  })

  it('the landing is level with the floor and long enough (9.8.6.2, 9.8.6.3, BCAB 1452)', () => {
    for (const parts of [porch(), frontEntryParts(1.2192, (ENTRY_SIZE.stoop.d + ENTRY_TREAD_MM) / 1000, false)]) {
      const landing = parts.find((p) => p.kind === 'landing')!
      expect(top(landing)).toBeCloseTo(0)
      expect(landing.size[2]).toBeGreaterThanOrEqual(1.1)
      expect(landing.size[0]).toBeGreaterThanOrEqual(0.86)
      // Its bottom is grade.
      expect(landing.pos[1] - landing.size[1] / 2).toBeCloseTo(-ENTRY_GRADE_DROP_M)
      const steps = parts.filter((p) => p.kind === 'step')
      expect(steps).toHaveLength(1)
      expect(steps[0].size[2]).toBeGreaterThanOrEqual(0.255)
      expect(steps[0].size[2]).toBeLessThanOrEqual(0.355)
    }
  })

  it('a porch stands on 6x6 posts with 2050 mm under its beam, and a stoop has no roof', () => {
    const parts = porch()
    const posts = parts.filter((p) => p.kind === 'post')
    expect(posts).toHaveLength(2)
    for (const p of posts) expect(p.size[0]).toBeGreaterThanOrEqual(PORCH_POST_M)
    const beam = parts.find((p) => p.kind === 'beam')!
    expect(beam.pos[1] - beam.size[1] / 2).toBeGreaterThanOrEqual(2.05)
    expect(beam.pos[1] - beam.size[1] / 2).toBeCloseTo(PORCH_BEAM_UNDERSIDE_M)
    // Rafters at 16" and a roof over them, high at the house and low at the street.
    expect(parts.filter((p) => p.kind === 'rafter').length).toBeGreaterThanOrEqual(6)
    const roof = parts.find((p) => p.kind === 'roof')!
    expect(roof.rotX).toBeCloseTo(Math.atan(4 / 12))
    expect(frontEntryParts(1.2192, 1.5, false).some((p) => p.kind === 'roof' || p.kind === 'post')).toBe(false)
  })

  it('every part stays inside the entry\'s footprint from the wall out', () => {
    const w = ENTRY_SIZE.porch.w / 1000, d = (ENTRY_SIZE.porch.d + ENTRY_TREAD_MM) / 1000
    for (const p of porch().filter((x) => x.kind !== 'roof' && x.kind !== 'rafter')) {
      expect(Math.abs(p.pos[0]) + p.size[0] / 2).toBeLessThanOrEqual(w / 2 + 1e-6)
      expect(p.pos[2] - p.size[2] / 2).toBeGreaterThanOrEqual(-d / 2 - 1e-6)
      expect(p.pos[2] + p.size[2] / 2).toBeLessThanOrEqual(d / 2 + 1e-6)
    }
  })
})
