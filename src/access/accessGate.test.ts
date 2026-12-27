import { describe, expect, it } from 'vitest'
import accessList from './codes.json'
import {
  normalizeCode, hashCode, codeIsActive, gateNeeded, isLocalHost,
  storeLaunched, savedCodeStillActive, rememberCode,
  MS_STORE_REFERRER, ACCESS_STORAGE_KEY,
} from './accessCore'
import type { AccessList } from './accessCore'

// sha256('test-salt:ABCDEFGHJK') and sha256('test-salt:ZZZZZZZZZZ'), worked out
// with Node's crypto, the same sum scripts/access-codes.mjs makes.
const ABCDE = 'f44e6745217ac4f1e7b23b1d2e4222705d74124f04abbf4caaf04914047de972'
const ZZZZZ = '6bc2faffaad44098a43d5b22137e22f166f160cd05992ff070a372b50ad7ec84'
const list = (...hashes: string[]): AccessList => ({ salt: 'test-salt', codes: hashes.map((hash, i) => ({ id: `X${i}`, hash })) })

function memory(): Storage {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
    removeItem: (k: string) => { m.delete(k) },
    clear: () => m.clear(),
    key: () => null,
    get length() { return m.size },
  }
}

describe('browser access codes', () => {
  it('reads codes without case, spaces or dashes', () => {
    expect(normalizeCode(' abcde-fghjk ')).toBe('ABCDEFGHJK')
  })

  it('hashes the same way as the issuing script', async () => {
    expect(await hashCode('abcde-fghjk', 'test-salt')).toBe(ABCDE)
  })

  it('opens for a listed code and not for an unlisted or short one', async () => {
    expect(await codeIsActive('abcde fghjk', list(ABCDE))).toBe(true)
    expect(await codeIsActive('ABCDE-FGHJM', list(ABCDE))).toBe(false)
    expect(await codeIsActive('ABC', list(ABCDE))).toBe(false)
    expect(await codeIsActive('ABCDE-FGHJK', null)).toBe(false)
  })

  it('stays out of the installed apps, dev, localhost and gate-off builds', () => {
    expect(gateNeeded({ native: true, host: 'example.com' })).toBe(false)
    expect(gateNeeded({ dev: true, host: 'example.com' })).toBe(false)
    expect(gateNeeded({ buildFlag: '0', host: 'example.com' })).toBe(false)
    expect(gateNeeded({ host: 'localhost' })).toBe(false)
    expect(gateNeeded({ host: 'rainmaker' })).toBe(false)
    expect(gateNeeded({ storeLaunch: true, host: 'example.com' })).toBe(false)
    expect(gateNeeded({ host: 'example.com' })).toBe(true)
    expect(isLocalHost('notlocalhost.com')).toBe(false)
  })

  it('remembers a Microsoft Store start for later loads', () => {
    const s = memory()
    expect(storeLaunched('', s)).toBe(false)
    expect(storeLaunched(MS_STORE_REFERRER, s)).toBe(true)
    expect(storeLaunched('', s)).toBe(true)
  })

  it('keeps a saved code until it is revoked, then forgets it', async () => {
    const s = memory()
    rememberCode('abcde-fghjk', s)
    expect(await savedCodeStillActive(list(ABCDE), s)).toBe(true)
    expect(await savedCodeStillActive(list(ZZZZZ), s)).toBe(false)
    expect(s.getItem(ACCESS_STORAGE_KEY)).toBeNull()
  })

  it('ships fingerprints only, one per ID', () => {
    const ids = new Set<string>()
    for (const c of (accessList as AccessList).codes) {
      expect(c.hash).toMatch(/^[0-9a-f]{64}$/)
      expect(ids.has(c.id)).toBe(false)
      ids.add(c.id)
      expect(Object.keys(c).sort()).toEqual(['hash', 'id'])
    }
  })
})
