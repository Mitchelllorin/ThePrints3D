import { describe, it, expect } from 'vitest'
import { wallPart, objectPart, wallShown, objectShown, allSuiteLayersOn, SUITE_LAYERS_ON } from './suiteLayers'
import { blocksByLevel } from './fixtureBlocks'
import type { PlacedObject } from '../types'

describe('suite layers', () => {
  it('puts each wall a described building draws on the right layer', () => {
    expect(wallPart({ fireSeparation: '1 h fire separation (BCBC 3.3.4.2)', wallRole: 'interior-bearing' })).toBe('party')
    expect(wallPart({ fireSeparation: '1 h corridor separation (BCBC 3.3.4.2)', wallRole: 'interior-bearing' })).toBe('party')
    expect(wallPart({ fireSeparation: '2 h podium (BCBC 3.2.1.2)', wallRole: 'interior-bearing' })).toBe(null)
    expect(wallPart({ wallRole: 'interior-non-bearing' })).toBe('inside')
    expect(wallPart({ wallRole: 'exterior-bearing' })).toBe(null)
  })

  it('puts each door and fixture on the right layer', () => {
    expect(objectPart({ type: 'door', subtype: 'Suite Entry (20 min)' })).toBe('entry')
    expect(objectPart({ type: 'door', subtype: 'Hinged Single' })).toBe('passage')
    expect(objectPart({ type: 'door', subtype: 'Bifold' })).toBe('passage')
    expect(objectPart({ type: 'door', subtype: 'Patio Slider' })).toBe('patio')
    expect(objectPart({ type: 'door', subtype: 'Garage' })).toBe(null)
    expect(objectPart({ type: 'window', subtype: 'Single Hung' })).toBe(null)
    for (const t of ['toilet', 'bathtub', 'bathroom-sink']) expect(objectPart({ type: t })).toBe('bath')
    for (const t of ['refrigerator', 'stove', 'range-hood', 'dishwasher', 'kitchen-sink', 'washer', 'dryer', 'upper-cabinet', 'kitchen-counter']) expect(objectPart({ type: t })).toBe('kitchen')
    expect(objectPart({ type: 'stairs' })).toBe(null)
  })

  it('hides only the layer that is off', () => {
    const f = { ...SUITE_LAYERS_ON, bathFixturesVisible: false, partyWallsVisible: false }
    expect(allSuiteLayersOn(SUITE_LAYERS_ON)).toBe(true)
    expect(allSuiteLayersOn(f)).toBe(false)
    expect(objectShown({ type: 'toilet' }, f)).toBe(false)
    expect(objectShown({ type: 'refrigerator' }, f)).toBe(true)
    expect(objectShown({ type: 'window' }, f)).toBe(true)
    expect(wallShown({ fireSeparation: '1 h fire separation', wallRole: 'interior-bearing' }, f)).toBe(false)
    expect(wallShown({ wallRole: 'interior-non-bearing' }, f)).toBe(true)
    expect(wallShown({ wallRole: 'exterior-bearing' }, f)).toBe(true)
  })
})

describe('fixture blocks', () => {
  const o = (id: string, type: string, level: number, x: number): PlacedObject => ({ id, type, label: id, x, z: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1, level })
  it('groups a floor at a time, a kind at a time, centred on that floor', () => {
    const f = blocksByLevel([o('a', 'toilet', 2, 0), o('b', 'toilet', 1, 4), o('c', 'bathtub', 1, 2), o('d', 'toilet', 1, 6)])
    expect(f.map((x) => x.level)).toEqual([1, 2])
    expect(f[0].types.map((t) => t.map((x) => x.id))).toEqual([['b', 'd'], ['c']])
    expect(f[0].cx).toBeCloseTo(4)
  })
})
