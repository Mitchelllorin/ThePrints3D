import { describe, it, expect } from 'vitest'
import { swapFraming, floorFramingFamily } from './framingSwap'

describe('swapFraming', () => {
  it('keeps the wall depth when it changes wood for steel and back', () => {
    expect(swapFraming('wood-2x4', 'steel')).toBe('steel-3-5-8')
    expect(swapFraming('wood-2x6', 'steel')).toBe('steel-6')
    expect(swapFraming('wood-2x8', 'steel')).toBe('steel-8')
    expect(swapFraming('steel-6', 'wood')).toBe('wood-2x6')
    expect(swapFraming('steel-3-5-8', 'wood')).toBe('wood-2x4')
    expect(swapFraming(undefined, 'steel')).toBe('steel-3-5-8')
  })
  it('leaves concrete, block and walls already in that family alone', () => {
    expect(swapFraming('concrete', 'steel')).toBeNull()
    expect(swapFraming('cmu', 'wood')).toBeNull()
    expect(swapFraming('steel-6', 'steel')).toBeNull()
    expect(swapFraming('wood-2x6', 'wood')).toBeNull()
  })
})

describe('floorFramingFamily', () => {
  it('reads a floor as wood, steel, mixed or none', () => {
    const walls = [
      { framingType: 'steel-6', level: 0 }, { framingType: 'concrete', level: 0 },
      { framingType: 'wood-2x6', level: 1 }, { framingType: 'steel-6', level: 2 }, { framingType: 'wood-2x4', level: 2 },
    ]
    expect(floorFramingFamily(walls, 0)).toBe('steel')
    expect(floorFramingFamily(walls, 1)).toBe('wood')
    expect(floorFramingFamily(walls, 2)).toBe('mixed')
    expect(floorFramingFamily(walls, 3)).toBeNull()
  })
})
