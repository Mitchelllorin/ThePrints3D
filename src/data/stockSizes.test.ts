import { describe, expect, it } from 'vitest'
import { snapSize } from './stockSizes'

const inch = (m: number) => Math.round(m / 0.0254)

describe('stock sizes', () => {
  it('steps a tub between real lengths', () => {
    expect(inch(snapSize('bathtub', 'w', 1.65))).toBe(66)
    expect(inch(snapSize('bathtub', 'w', 1.3))).toBe(54)
  })
  it('keeps a vanity at its one depth', () => {
    expect(inch(snapSize('bathroom-sink', 'd', 0.9))).toBe(21)
  })
  it('lets a counter stretch an inch at a time', () => {
    expect(inch(snapSize('kitchen-counter', 'w', 2.0))).toBe(79)
  })
})
