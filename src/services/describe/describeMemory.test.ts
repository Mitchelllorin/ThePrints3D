import { describe, it, expect } from 'vitest'
import { learnedAnswer, typeKey, withAnswer, withLearnedSuggestion, learnedTypeCount, type DescribeMemory } from './describeMemory'
import type { DescribeQuestion } from './describePlan'

const walls: DescribeQuestion = {
  id: 'walls', step: 'walls', kind: 'text', prompt: 'How tall are the walls?', because: '', suggested: '8 ft',
}
const spacing: DescribeQuestion = {
  id: 'framing-spacing', step: 'framing', kind: 'choice', prompt: 'Stud spacing?', because: '',
  options: [{ value: '16', label: '16"' }, { value: '24', label: '24"' }], suggested: '16',
}

function answered(...answers: [string, string, string][]): DescribeMemory {
  return answers.reduce<DescribeMemory>((m, [t, q, v]) => withAnswer(m, t, q, v), {})
}

describe('describeMemory — each kind of building learns its own answers', () => {
  it('keeps the shipped suggestion until an answer has been given twice', () => {
    const once = answered(['garage', 'walls', '10 ft'])
    expect(withLearnedSuggestion(walls, 'garage', once)?.suggested).toBe('8 ft')
    const twice = answered(['garage', 'walls', '10 ft'], ['garage', 'walls', '10 ft'])
    expect(withLearnedSuggestion(walls, 'garage', twice)?.suggested).toBe('10 ft')
  })

  it('keeps garages and houses apart', () => {
    const m = answered(['garage', 'walls', '10 ft'], ['garage', 'walls', '10 ft'])
    expect(withLearnedSuggestion(walls, 'house', m)?.suggested).toBe('8 ft')
  })

  it('treats a detached garage as a garage', () => {
    expect(typeKey('Detached Garage')).toBe('garage')
    expect(typeKey(undefined)).toBe('any')
  })

  it('does not pick between a tie', () => {
    const m = answered(['shed', 'walls', '8 ft'], ['shed', 'walls', '8 ft'], ['shed', 'walls', '7 ft'], ['shed', 'walls', '7 ft'])
    expect(learnedAnswer(m, 'shed', 'walls')).toBeNull()
  })

  it('never offers a choice that is no longer on the list', () => {
    const m = answered(['shop', 'framing-spacing', '12'], ['shop', 'framing-spacing', '12'])
    expect(withLearnedSuggestion(spacing, 'shop', m)?.suggested).toBe('16')
    const ok = answered(['shop', 'framing-spacing', '24'], ['shop', 'framing-spacing', '24'])
    expect(withLearnedSuggestion(spacing, 'shop', ok)?.suggested).toBe('24')
  })

  it('leaves an answer the user already gave alone', () => {
    const m = answered(['garage', 'walls', '10 ft'], ['garage', 'walls', '10 ft'])
    expect(withLearnedSuggestion({ ...walls, current: '9 ft' }, 'garage', m)?.suggested).toBe('8 ft')
  })

  it('counts the kinds of building it has learned', () => {
    expect(learnedTypeCount({})).toBe(0)
    expect(learnedTypeCount(answered(['garage', 'walls', '10 ft'], ['garage', 'walls', '10 ft']))).toBe(1)
  })
})
