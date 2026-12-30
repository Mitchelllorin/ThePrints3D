import { describe, it, expect } from 'vitest'
import { dropFramingOf, woodDropJoist } from './dropCeiling'

describe('dropped ceiling framing', () => {
  it('goes the way it did before a choice: hung steel, wood bulkheads on a wood job', () => {
    expect(dropFramingOf({}, false)).toEqual({ ceiling: 'steel', bulkhead: 'wood' })
    expect(dropFramingOf({}, true)).toEqual({ ceiling: 'steel', bulkhead: 'steel' })
  })
  it('a room set to wood or steel takes its bulkheads with it', () => {
    expect(dropFramingOf({ framing: 'wood' }, true)).toEqual({ ceiling: 'wood', bulkhead: 'wood' })
    expect(dropFramingOf({ framing: 'steel' }, false)).toEqual({ ceiling: 'steel', bulkhead: 'steel' })
  })
  it('a wood drop is 2x4 where it spans, deeper where it does not', () => {
    expect(woodDropJoist(8 * 304.8).member.key).toBe('2x4')
    expect(woodDropJoist(14 * 304.8).member.key).toBe('2x6')
    expect(woodDropJoist(40 * 304.8).spans).toBe(false)
  })
})
