import { describe, expect, it } from 'vitest'
import family from '../src/data/family.json'
import { GATE_CONFIG, MS_STORE_URL } from '../src/access/gateConfig'

// The Microsoft Store button on the access page is switched on by one field in
// the shared family list. The same file is in CircuiTry3D, ThePrints3D and
// AutoMotive3D, so setting an app's Store ID there switches it on everywhere
// that reads the list.
describe('Microsoft Store links', () => {
  it('give each live app a Store ID or null, and none to the apps in the shop', () => {
    for (const app of family.apps as { name: string; live: boolean; msStore?: string | null }[]) {
      if (app.live) {
        expect(app.msStore === null || /^[0-9A-Z]{12}$/.test(app.msStore ?? ''), app.name).toBe(true)
      } else {
        expect(app.msStore, app.name).toBeUndefined()
      }
    }
  })

  it('CircuiTry3D carries its Store ID', () => {
    expect(family.apps.find((a) => a.name === 'CircuiTry3D')?.msStore).toBe('9N5DVCL435D7')
  })

  it('shows the Store on the access page only when ThePrints3D has a Store ID', () => {
    const id = family.apps.find((a) => a.name === 'ThePrints3D')?.msStore ?? null
    expect(id).toBe(null)
    const labels = GATE_CONFIG.stores.map((s) => s.label)
    if (id) {
      expect(MS_STORE_URL).toBe(`https://apps.microsoft.com/detail/${id}?mode=direct`)
      expect(labels).toEqual(['Get it on Google Play', 'Get it from Microsoft'])
      expect(GATE_CONFIG.storeLine).toContain('Microsoft Store for Windows')
    } else {
      expect(MS_STORE_URL).toBeNull()
      expect(labels).toEqual(['Get it on Google Play'])
      expect(GATE_CONFIG.storeLine).not.toContain('Microsoft')
    }
  })
})
