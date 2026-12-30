import { describe, it, expect } from 'vitest'
import { planJoints, type JointWall } from './wallJoints'

const w = (ax: number, az: number, bx: number, bz: number, level = 0, thickM = 0.14): JointWall =>
  ({ a: { x: ax, z: az }, b: { x: bx, z: bz }, level, thickM })

describe('where wall ends meet', () => {
  it('pairs a square corner: one runs through, one butts in', () => {
    const j = planJoints([w(0, 0, 4, 0), w(0, 0, 0, 3)], 0.02)
    expect(j[0].start.mode).toBe('lap')
    expect(j[1].start.mode).toBe('back')
    expect(j[0].start.otherDepthM).toBeCloseTo(0.14)
  })
  it('never lets both walls of an angled corner run through', () => {
    // Both lie nearer east-west than north-south.
    const j = planJoints([w(0, 0, 4, 0), w(0, 0, 3, 2)], 0.02)
    const modes = [j[0].start.mode, j[1].start.mode].sort()
    expect(modes).toEqual(['back', 'lap'])
    // At 34 degrees the other wall takes more of this one than its own thickness.
    expect(j[1].start.otherDepthM!).toBeGreaterThan(0.14)
  })
  it('sizes the corner to the wall it meets, not its own', () => {
    const j = planJoints([w(0, 0, 4, 0, 0, 0.14), w(0, 0, 0, 3, 0, 0.089)], 0.02)
    expect(j[0].start.otherDepthM).toBeCloseTo(0.089)   // the through 2x6 meets a 2x4
    expect(j[1].start.otherDepthM).toBeCloseTo(0.14)    // the 2x4 stops at the 2x6's face
  })
  it('treats a wall drawn in two pieces as a splice, not a corner', () => {
    const j = planJoints([w(0, 0, 2, 0), w(2, 0, 4, 0)], 0.02)
    expect(j[0].end.mode).toBeUndefined()
    expect(j[1].start.mode).toBeUndefined()
  })
  it('lands a third wall on a splice as a tee arrival', () => {
    const j = planJoints([w(0, 0, 2, 0), w(2, 0, 4, 0), w(2, 0, 2, 3)], 0.02)
    expect(j[2].start.host).toBe(0)
    expect(j[2].start.mode).toBeUndefined()
  })
  it('keeps a corner on its own storey', () => {
    // A partition end on floor 2 right over one on floor 1 is just an end.
    const j = planJoints([w(0, 0, 0, 3, 0), w(0, 0, 0, 3, 1)], 0.02)
    expect(j[0].start.mode).toBeUndefined()
    expect(j[1].start.mode).toBeUndefined()
  })
  it('says which face the butting wall is on', () => {
    const up = planJoints([w(0, 0, 4, 0), w(0, 0, 0, 3)], 0.02)
    const down = planJoints([w(0, 0, 4, 0), w(0, 0, 0, -3)], 0.02)
    expect(up[0].start.otherSide).toBe(-down[0].start.otherSide!)
  })
})
