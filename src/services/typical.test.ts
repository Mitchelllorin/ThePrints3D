import { describe, it, expect } from 'vitest'
import type { PlacedObject } from '../types'
import { feetInches, groupBySize, markPrefix, nextMark, objectsLikeThis, schedule, sharedPatch, wallsLikeThis } from './typical'
import { scheduleSection } from './takeoff'

const obj = (id: string, type: string, extra: Partial<PlacedObject> = {}): PlacedObject =>
  ({ id, type, x: 0, z: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1, ...extra }) as unknown as PlacedObject

describe('typical marks', () => {
  it('picks the letter a schedule uses', () => {
    expect(markPrefix('object', 'door')).toBe('D')
    expect(markPrefix('object', 'patio-door')).toBe('D')
    expect(markPrefix('object', 'window')).toBe('W')
    expect(markPrefix('object', 'cabinet')).toBe('T')
    expect(markPrefix('wall')).toBe('WT')
  })
  it('takes the next free number, filling gaps', () => {
    expect(nextMark('D', [])).toBe('D1')
    expect(nextMark('D', ['D1', 'D3', 'W2', undefined])).toBe('D2')
    expect(nextMark('W', ['D1', 'W1', 'W2'])).toBe('W3')
  })
  it('shares only the fields that make it the same door', () => {
    expect(sharedPatch({ x: 3, scaleX: 1.2 }, ['scaleX'])).toEqual({ scaleX: 1.2 })
    expect(sharedPatch({ x: 3, rotationY: 1 }, ['scaleX'])).toBeNull()
  })
})

describe('like this', () => {
  it('matches the same type and subtype, leaving anything already marked', () => {
    const all = [
      obj('a', 'door', { subtype: 'hinged', typId: 'D1' }),
      obj('b', 'door', { subtype: 'hinged' }),
      obj('c', 'door', { subtype: 'hinged', typId: 'D2' }),
      obj('d', 'door', { subtype: 'pocket' }),
      obj('e', 'window'),
    ]
    expect(objectsLikeThis(all[0], all).map((o) => o.id)).toEqual(['b'])
  })
  it('matches walls by outside or inside role', () => {
    const walls = [
      { wallRole: 'exterior-bearing' }, { wallRole: 'interior-non-bearing' },
      { wallRole: 'exterior-bearing' }, { wallRole: 'interior-bearing' },
    ] as never[]
    expect(wallsLikeThis(walls[1], walls)).toEqual([3])
    expect(wallsLikeThis(walls[0], walls)).toEqual([2])
  })
  it('keeps a rated suite wall apart from a plain partition', () => {
    const walls = [
      { wallRole: 'interior-bearing', framingType: 'wood-2x6', fireSeparation: '1 h' },
      { wallRole: 'interior-non-bearing', framingType: 'wood-2x4' },
      { wallRole: 'interior-bearing', framingType: 'wood-2x6', fireSeparation: '1 h' },
    ] as never[]
    expect(wallsLikeThis(walls[0], walls)).toEqual([2])
  })
})

describe('grouping a busy print', () => {
  it('marks same-size openings of two or more, biggest group first', () => {
    const IN = 0.0254
    const list = [
      obj('d1', 'door', { subtype: 'hinged', scaleX: 30 * IN }),
      obj('d2', 'door', { subtype: 'hinged', scaleX: 32 * IN }),
      obj('d3', 'door', { subtype: 'hinged', scaleX: 32 * IN }),
      obj('d4', 'door', { subtype: 'hinged', scaleX: 32 * IN }),
      obj('d5', 'door', { subtype: 'hinged', scaleX: 30 * IN }),
      obj('d6', 'door', { subtype: 'hinged', scaleX: 36 * IN }),
      obj('w1', 'window', { scaleX: 1 }),
      obj('w2', 'window', { scaleX: 1 }),
    ]
    const m = groupBySize(list, (o) => o.scaleX, () => 2)
    expect(m.get('d2')).toBe('D1')
    expect(m.get('d4')).toBe('D1')
    expect(m.get('d1')).toBe('D2')
    expect(m.get('d5')).toBe('D2')
    expect(m.has('d6')).toBe(false)
    expect(m.get('w1')).toBe('W1')
  })
  it('does not reuse marks already taken', () => {
    const list = [obj('a', 'door'), obj('b', 'door')]
    expect(groupBySize(list, () => 0.8, () => 2, ['D1']).get('a')).toBe('D2')
  })
})

describe('schedule', () => {
  it('counts each mark once, doors before windows', () => {
    const rows = schedule([
      { typId: 'W1', type: 'window', widthM: 0.9144, heightM: 1.2192 },
      { typId: 'D1', type: 'door', subtype: 'hinged', widthM: 0.8128, heightM: 2.032 },
      { typId: 'D1', type: 'door', subtype: 'hinged', widthM: 0.8128, heightM: 2.032 },
      { type: 'door' },
    ])
    expect(rows.map((r) => [r.mark, r.count])).toEqual([['D1', 2], ['W1', 1]])
    expect(feetInches(0.8128)).toBe(`2'-8"`)
  })
  it('makes a takeoff section, or none', () => {
    expect(scheduleSection([{ type: 'door' }])).toBeNull()
    const s = scheduleSection([{ typId: 'D1', type: 'door', subtype: 'hinged', widthM: 0.8128, heightM: 2.032 }])!
    expect(s.items[0].label).toBe(`D1 · 2'-8" x 6'-8" door, hinged`)
    expect(s.items[0].quantity).toBe(1)
  })
})
