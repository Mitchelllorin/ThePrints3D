import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const memory = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => { memory.set(k, v) },
  removeItem: (k: string) => { memory.delete(k) },
})

const { sha256Hex } = await import('./sha256')
const { TESTER_CODE_HASHES, normaliseTesterCode, readTesterUnlock, testerCodeHash, tryTesterCode } = await import('./testerCodes')

describe('sha256Hex', () => {
  it('matches Node for empty, short, multi-block and non-ASCII text', () => {
    for (const t of ['', 'abc', 'x'.repeat(55), 'x'.repeat(56), 'y'.repeat(200), 'theprints3d-tester:P3DABCDEFGH', '3/4" ply — é']) {
      expect(sha256Hex(t)).toBe(createHash('sha256').update(t, 'utf8').digest('hex'))
    }
  })
})

describe('tester codes', () => {
  beforeEach(() => memory.clear())

  it('there is one code per tester on the list', () => {
    expect(TESTER_CODE_HASHES.size).toBeGreaterThanOrEqual(25)
    for (const h of TESTER_CODE_HASHES) expect(h).toMatch(/^[0-9a-f]{64}$/)
  })

  it('reads the same however it is typed', () => {
    expect(normaliseTesterCode(' p3d-abcd efgh ')).toBe('P3DABCDEFGH')
    expect(testerCodeHash('p3d-abcd-efgh')).toBe(testerCodeHash('P3DABCDEFGH'))
  })

  it('a code that is not on the list opens nothing and is not remembered', () => {
    expect(tryTesterCode('P3D-AAAA-AAAA')).toBe(false)
    expect(tryTesterCode('')).toBe(false)
    expect(readTesterUnlock()).toBe(false)
    expect(memory.size).toBe(0)
  })

  it('an accepted code holds on this phone, and a code taken off the list stops working', () => {
    memory.set('theprints3d.tester', [...TESTER_CODE_HASHES][0])
    expect(readTesterUnlock()).toBe(true)
    memory.set('theprints3d.tester', 'f'.repeat(64))
    expect(readTesterUnlock()).toBe(false)
  })
})
