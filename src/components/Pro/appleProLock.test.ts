import { beforeEach, describe, expect, it, vi } from 'vitest'

// Safari on an iPhone, with a build that has no web Pro lock flag at all.
// Play never answers there, so Pro must stay shut on the device check alone.
const app = { isPro: false, billingLive: false }
const local = { openUpgrade: vi.fn() }
vi.mock('../../store/useAppStore', () => ({ useAppStore: { getState: () => app } }))
vi.mock('../../store/useFloorplanLocalStore', () => ({ useFloorplanLocalStore: { getState: () => local } }))
const memory = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => { memory.set(k, v) },
  removeItem: (k: string) => { memory.delete(k) },
})
vi.stubGlobal('navigator', {
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  platform: 'iPhone',
  maxTouchPoints: 5,
})
vi.stubEnv('VITE_WEB_PRO_LOCK', '')

const { APPLE_BROWSER, WEB_PRO_LOCK, requirePro } = await import('./usePro')

describe('the browser version on an iPhone', () => {
  beforeEach(() => {
    app.isPro = false
    local.openUpgrade.mockReset()
    memory.clear()
  })

  it('knows it is on an iPhone, without the web build flag', () => {
    expect(WEB_PRO_LOCK).toBe(false)
    expect(APPLE_BROWSER).toBe(true)
  })

  it('keeps Pro locked though there is no store to buy it from', () => {
    const action = vi.fn()
    requirePro('The measuring tape', action)
    expect(action).not.toHaveBeenCalled()
    expect(local.openUpgrade).toHaveBeenCalledWith('The measuring tape')
  })

  it('still opens for someone who owns Pro', () => {
    app.isPro = true
    const action = vi.fn()
    requirePro('The measuring tape', action)
    expect(action).toHaveBeenCalledOnce()
  })
})
