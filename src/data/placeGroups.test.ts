import { describe, expect, it } from 'vitest'
import { TRAY_ORDER } from './objectCatalog'
import { PLACE_GROUPS, TRADE_PART_ORDER, groupOf, placeGroups } from './placeGroups'
import { hasPlaceIcon } from '../components/Layout/placeIconPaths'

describe('Place groups', () => {
  it('puts every tray item in exactly one group', () => {
    for (const type of TRAY_ORDER) {
      const homes = PLACE_GROUPS.filter((g) => g.types.includes(type))
      expect(homes.map((g) => g.id), type).toHaveLength(1)
    }
  })

  it('lists nothing that is not in the tray or the trade parts', () => {
    for (const g of PLACE_GROUPS) for (const t of g.types) expect([...TRAY_ORDER, ...TRADE_PART_ORDER], t).toContain(t)
  })

  it('puts every trade part in exactly one tab, with a drawn icon', () => {
    for (const type of TRADE_PART_ORDER) {
      expect(PLACE_GROUPS.filter((g) => g.types.includes(type)).map((g) => g.id), type).toHaveLength(1)
      expect(hasPlaceIcon(type), type).toBe(true)
    }
  })

  it('has a tab for each trade, holding what the runs come from', () => {
    const tabs = placeGroups()
    expect(tabs.find((g) => g.id === 'plumbing')!.items.map((i) => i.type)).toEqual(['drain-stack', 'water-heater'])
    expect(tabs.find((g) => g.id === 'electrical')!.items.map((i) => i.type)).toContain('panel-box')
    expect(tabs.find((g) => g.id === 'hvac')!.items.map((i) => i.type)).toEqual(['furnace', 'supply-register', 'return-grille'])
  })

  it('opens on doors and windows, the things placed while drawing', () => {
    expect(placeGroups()[0].id).toBe('openings')
    expect(placeGroups()[0].items.map((i) => i.type)).toEqual(['door', 'suite-entry-door', 'patio-door', 'balcony-door', 'closet-door', 'window'])
    expect(groupOf('window')).toBe('openings')
    expect(groupOf('not-a-thing')).toBeNull()
  })

  it('has a drawn icon for every tray item, so no emoji is left in the column', () => {
    for (const type of TRAY_ORDER) expect(hasPlaceIcon(type), type).toBe(true)
  })
})
