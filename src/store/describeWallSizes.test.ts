/** Outside, inside and party walls each get the stud that was picked for them. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import { DEFAULT_APP_CONFIG, useConfigStore } from './useConfigStore'
import { defaultWallTypeForRole } from './useFloorplanLocalStore'
import { parseDescription } from '../services/describe/parseDescription'
import { answerQuestion, insideWallKey, nextQuestion, partyWallKey, questionFor, summarize, toBuild } from '../services/describe/describePlan'

const APT = '4 storey apartment, 8 suites a floor, over a concrete podium, no parkade, 9 ft walls, 2x8 at 16, flat roof'

/** Answers every question still asked with its suggestion, except the ones given. */
function answered(text: string, given: Record<string, string> = {}) {
  let spec = parseDescription(text)
  const asked: string[] = []
  for (let i = 0; i < 25; i++) {
    const q = nextQuestion(spec)
    if (!q) break
    asked.push(q.id)
    spec = answerQuestion(spec, q.id, given[q.id] ?? q.suggested ?? '')
  }
  return { spec, asked }
}

function typesBuilt(spec: ReturnType<typeof parseDescription>) {
  useAppStore.getState().buildFromDescription(toBuild(spec))
  const walls = useAppStore.getState().drawings.flatMap((d) => d.parsedWalls).filter((w) => w.source === 'user')
  const of = (f: (w: (typeof walls)[number]) => boolean) => [...new Set(walls.filter(f).map((w) => w.framingType))]
  return {
    outside: of((w) => (w.level ?? 0) >= 1 && w.wallRole === 'exterior-bearing'),
    inside: of((w) => (w.level ?? 0) >= 1 && w.wallRole === 'interior-non-bearing'),
    party: of((w) => /3\.3\.4\.2/.test(w.fireSeparation ?? '')),
  }
}

beforeEach(() => {
  useAppStore.getState().clearWorkspace()
  useConfigStore.setState({ ...DEFAULT_APP_CONFIG })
})

describe('the questions', () => {
  it('ask an apartment for inside and party walls after the outside walls', () => {
    const { asked } = answered(APT)
    expect(asked).toContain('framing-inside')
    expect(asked.indexOf('framing-party')).toBe(asked.indexOf('framing-inside') + 1)
  })
  it('ask a house for its inside walls, and not for party walls', () => {
    const { asked } = answered('3 bedroom house, 2x6 at 16')
    expect(asked).toContain('framing-inside')
    expect(asked).not.toContain('framing-party')
  })
  it('do not ask a garage', () => {
    expect(answered('24 x 30 garage').asked).not.toContain('framing-inside')
  })
  it('settle every wall in one answer', () => {
    const { spec, asked } = answered(APT, { 'framing-inside': 'all-same' })
    expect(asked).not.toContain('framing-party')
    expect([insideWallKey(spec), partyWallKey(spec)]).toEqual(['wood-2x8', 'wood-2x8'])
    // Same as outside follows the outside when that is changed later.
    expect(insideWallKey(answerQuestion(spec, 'framing', '2x6@16'))).toBe('wood-2x6')
  })
  it('can be changed from the list', () => {
    const { spec } = answered(APT)
    expect(summarize(spec).map((i) => i.text)).toContain('Inside walls 2x4')
    expect(questionFor(spec, 'framing-party')?.current).toBe('wood-2x4-double')
  })
})

describe('the words', () => {
  const read = (t: string) => {
    const s = parseDescription(t)
    return [s.studSize, s.insideWalls, s.partyWalls]
  }
  it('read one size all through', () => {
    for (const t of ['house all 2x6', 'house, everything 2x6', 'house 2x6 throughout', 'house, all the walls are 2x6']) {
      expect(read(t), t).toEqual(['2x6', 'same', 'same'])
    }
  })
  it('read each wall by name, either way round', () => {
    expect(read('house, 2x6 exterior, 2x4 interior')).toEqual(['2x6', 'wood-2x4', undefined])
    expect(read('house, exterior walls 2x8, interior walls 2x6')).toEqual(['2x8', 'wood-2x6', undefined])
    expect(read('apartment, 2x8 outside walls, 2x4 inside walls, 2x6 party walls')).toEqual(['2x8', 'wood-2x4', 'wood-2x6'])
    expect(read('apartment, double 2x4 party walls')).toEqual([undefined, undefined, 'wood-2x4-double'])
  })
  it('leave a plain size as the outside walls', () => {
    expect(read('24 x 30 garage, 2x6 at 16')).toEqual(['2x6', undefined, undefined])
  })
})

describe('the building', () => {
  it('stands 2x8 outside, 2x4 inside and double 2x4 party walls unless told otherwise', () => {
    expect(typesBuilt(answered(APT).spec)).toEqual({ outside: ['wood-2x8'], inside: ['wood-2x4'], party: ['wood-2x4-double'] })
  }, 60000)
  it('stands what was picked', () => {
    const { spec } = answered(APT, { 'framing-inside': 'wood-2x6', 'framing-party': 'wood-2x8' })
    expect(typesBuilt(spec)).toEqual({ outside: ['wood-2x8'], inside: ['wood-2x6'], party: ['wood-2x8'] })
    // Walls drawn by hand after follow the same picks.
    expect(defaultWallTypeForRole('partition')).toBe('wood-2x6')
    expect(defaultWallTypeForRole('exterior-bearing')).toBe('wood-2x8')
  }, 60000)
  it('stands a house all in 2x4', () => {
    const { spec } = answered('3 bedroom house all 2x4')
    useAppStore.getState().buildFromDescription(toBuild(spec))
    const walls = useAppStore.getState().drawings.flatMap((d) => d.parsedWalls).filter((w) => w.source === 'user')
    expect([...new Set(walls.map((w) => w.framingType))]).toEqual(['wood-2x4'])
  }, 60000)
})
