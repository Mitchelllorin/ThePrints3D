import { beforeEach, describe, expect, it, vi } from 'vitest'

// The published web copy: built with VITE_WEB_PRO_LOCK=1, and Play never answers.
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
vi.stubEnv('VITE_WEB_PRO_LOCK', '1')

const { WEB_PRO_LOCK, requirePro } = await import('./usePro')

describe('the published web copy', () => {
  beforeEach(() => {
    app.isPro = false
    local.openUpgrade.mockReset()
    memory.clear()
  })

  it('is locked', () => {
    expect(WEB_PRO_LOCK).toBe(true)
  })

  it('does not hand out Pro just because there is no store', () => {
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
