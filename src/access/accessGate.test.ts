import { describe, expect, it } from 'vitest'
import accessList from './codes.json'
import {
  normalizeCode, hashCode, codeIsActive, gateNeeded, isLocalHost,
  storeLaunched, savedCodeStillActive, rememberCode, isAppleTouchDevice,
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

  it('lets iPhones and iPads in, and still asks everyone else', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'
    const iphoneChrome = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1'
    const ipadOld = 'Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1 Mobile/15E148 Safari/604.1'
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15'
    const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
    const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    expect(isAppleTouchDevice({ userAgent: iphone, maxTouchPoints: 5 })).toBe(true)
    expect(isAppleTouchDevice({ userAgent: iphoneChrome, maxTouchPoints: 5 })).toBe(true)
    expect(isAppleTouchDevice({ userAgent: ipadOld, maxTouchPoints: 5 })).toBe(true)
    // iPadOS 13 and later says it is a Mac; only the touch screen gives it away.
    expect(isAppleTouchDevice({ userAgent: mac, platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true)
    expect(isAppleTouchDevice({ userAgent: mac, platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false)
    expect(isAppleTouchDevice({ userAgent: android, platform: 'Linux armv8l', maxTouchPoints: 5 })).toBe(false)
    expect(isAppleTouchDevice({ userAgent: windows, platform: 'Win32', maxTouchPoints: 10 })).toBe(false)
    expect(isAppleTouchDevice()).toBe(false)
    expect(gateNeeded({ apple: true, host: 'example.com' })).toBe(false)
    expect(gateNeeded({ apple: false, host: 'example.com' })).toBe(true)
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
