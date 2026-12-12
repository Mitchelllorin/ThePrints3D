import { afterEach, describe, expect, it, vi } from 'vitest'

/** A stored copy as an older install would have left it. */
function withStored(saved: Record<string, unknown> | null) {
  const mem = new Map<string, string>()
  if (saved) mem.set('bp3d-ui-settings', JSON.stringify(saved))
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v) },
    removeItem: (k: string) => { mem.delete(k) },
  })
}

async function freshStore() {
  vi.resetModules()
  return (await import('./useUISettingsStore')).useUISettingsStore.getState()
}

afterEach(() => { vi.unstubAllGlobals() })

describe('nameplates default to off', () => {
  it('a new install starts with them off', async () => {
    withStored(null)
    expect((await freshStore()).nameplateTier).toBe(0)
  })

  it('an install that had them on (rev 6) comes back off once', async () => {
    withStored({ settingsRev: 6, nameplateTier: 2 })
    const s = await freshStore()
    expect(s.nameplateTier).toBe(0)
    expect(s.settingsRev).toBe(7)
  })

  it('turning them on after the update sticks', async () => {
    withStored({ settingsRev: 7, nameplateTier: 3 })
    expect((await freshStore()).nameplateTier).toBe(3)
  })
})
