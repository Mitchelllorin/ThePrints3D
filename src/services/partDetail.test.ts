import { describe, it, expect } from 'vitest'
import { DETAIL_PAD_M, partBox, partCut, partLabel } from './partDetail'
import { cutKeeps } from './isolateView'

const CEILING = 2.44, STOREY = 2.44 + 0.32
const obj = (o: Record<string, unknown>) => ({
  type: 'bathtub', x: 3, z: 4, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1, level: 1, ...o,
}) as Parameters<typeof partBox>[0]

describe('one part on its own: the detail', () => {
  it('boxes a tub on its own floor, sitting on the floor', () => {
    const b = partBox(obj({}), CEILING, STOREY)
    expect(b.min[1]).toBeCloseTo(STOREY, 6)
    expect(b.max[1]).toBeCloseTo(STOREY + 0.6, 6)
    expect(b.max[0] - b.min[0]).toBeCloseTo(1.524, 6)
    expect(b.max[2] - b.min[2]).toBeCloseTo(0.762, 6)
  })
  it('turns the box with the part', () => {
    const b = partBox(obj({ rotationY: Math.PI / 2 }), CEILING, STOREY)
    expect(b.max[0] - b.min[0]).toBeCloseTo(0.762, 6)
    expect(b.max[2] - b.min[2]).toBeCloseTo(1.524, 6)
  })
  it('puts a ceiling fixture up at the ceiling, and the detail keeps the ceiling over it', () => {
    const b = partBox(obj({ type: 'ceiling-light', level: 0 }), CEILING, STOREY)
    expect(b.max[1]).toBeGreaterThan(CEILING - 0.1)
    const cut = partCut(b)
    // The ceiling board just over it stays in the picture...
    expect(cutKeeps(cut, [3, CEILING + 0.02, 4])).toBe(true)
    // ...the floor under the room does not.
    expect(cutKeeps(cut, [3, 0.5, 4])).toBe(false)
  })
  it('cuts a box round the part, pushed out on every side', () => {
    const b = partBox(obj({}), CEILING, STOREY)
    const cut = partCut(b)
    expect(cutKeeps(cut, [3, STOREY + 0.3, 4])).toBe(true)
    // The wall a tub sits against, just past its back edge, stays.
    expect(cutKeeps(cut, [3, STOREY + 0.3, b.max[2] + DETAIL_PAD_M - 0.05])).toBe(true)
    // The far side of the room does not.
    expect(cutKeeps(cut, [3 + 2, STOREY + 0.3, 4])).toBe(false)
    expect(cutKeeps(cut, [3, STOREY + 0.3, 4 + 2])).toBe(false)
    expect(cut.box.min[0]).toBeCloseTo(b.min[0] - DETAIL_PAD_M, 6)
  })
  it('names a part by its own label, else its catalogue name', () => {
    expect(partLabel({ type: 'bathtub', label: 'Tub, Suite 201' })).toBe('Tub, Suite 201')
    expect(partLabel({ type: 'bathtub', label: '' })).toBe('Bathtub')
    expect(partLabel({ type: 'something-new', label: '' })).toBe('something-new')
  })
})
