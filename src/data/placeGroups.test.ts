import { describe, expect, it } from 'vitest'
import { TRAY_ORDER } from './objectCatalog'
import { PLACE_GROUPS, groupOf, placeGroups } from './placeGroups'
import { hasPlaceIcon } from '../components/Layout/placeIconPaths'

describe('Place groups', () => {
  it('puts every tray item in exactly one group', () => {
    for (const type of TRAY_ORDER) {
      const homes = PLACE_GROUPS.filter((g) => g.types.includes(type))
      expect(homes.map((g) => g.id), type).toHaveLength(1)
    }
  })

  it('lists nothing that is not in the tray', () => {
    for (const g of PLACE_GROUPS) for (const t of g.types) expect(TRAY_ORDER, t).toContain(t)
  })

  it('opens on doors and windows, the things placed while drawing', () => {
    expect(placeGroups()[0].id).toBe('openings')
    expect(placeGroups()[0].items.map((i) => i.type)).toEqual(['door', 'suite-entry-door', 'patio-door', 'closet-door', 'window'])
    expect(groupOf('window')).toBe('openings')
    expect(groupOf('not-a-thing')).toBeNull()
  })

  it('has a drawn icon for every tray item, so no emoji is left in the column', () => {
    for (const type of TRAY_ORDER) expect(hasPlaceIcon(type), type).toBe(true)
  })
})
