import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fileBenchEnd } from './runEnd'
import { rateableSpecimens } from './specimen'
import { loadLog } from '../../lib/fuseRecord'
import { DEFAULT_SETUP } from './stress'

describe('fileBenchEnd', () => {
  // No DOM in these tests: a window with a localStorage is all runEnd reads.
  let store: Map<string, string>
  beforeEach(() => {
    store = new Map()
    ;(globalThis as { window?: unknown }).window = {
      localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    }
  })
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window
  })

  it('files a held run under the part name, maker and part number a break uses', () => {
    const s = rateableSpecimens()[0]
    fileBenchEnd(s.id, DEFAULT_SETUP, 2.5, true)
    const [rec] = loadLog((globalThis as unknown as { window: { localStorage: Storage } }).window.localStorage)
    expect(rec.subject).toBe(s.label)
    expect(rec.manufacturer).toBe(s.manufacturer)
    expect(rec.partNumber).toBe(s.designation)
    expect(rec.metrics.find((m) => m.key === 'multiple')?.actual).toBe(2.5)
  })
})
