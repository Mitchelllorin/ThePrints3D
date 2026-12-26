/**
 * PLACE, IN GROUPS — how the Place column sorts the catalog.
 *
 * It was one flat list of forty rows, doors at the top and a parkade ramp at the
 * bottom, so the column ran the full height of the screen over the plan and
 * anything below the sofa meant scrolling past the bedroom to find it. Grouped,
 * the column shows six short tabs and one group's items at a time, doors and
 * windows first, because that is what you place while drawing.
 *
 * Every tray item belongs to exactly one group; placeGroups.test.ts holds that,
 * so an item added to TRAY_ORDER without a group fails the tests instead of
 * quietly disappearing from the column.
 */
import { trayItems, type ObjectCatalogItem } from './objectCatalog'

export type PlaceGroupId = 'openings' | 'living' | 'bedroom' | 'kitchen' | 'bath' | 'building'

/** `tab` is the short word on the column's tab; `label` the full name. */
export const PLACE_GROUPS: { id: PlaceGroupId; tab: string; label: string; types: string[] }[] = [
  { id: 'openings', tab: 'Doors', label: 'Doors and windows', types: ['door', 'suite-entry-door', 'patio-door', 'closet-door', 'window'] },
  { id: 'living', tab: 'Living', label: 'Living', types: ['sofa', 'armchair', 'chair', 'coffee-table', 'tv', 'bookshelf', 'desk', 'dining-table'] },
  { id: 'bedroom', tab: 'Bedroom', label: 'Bedroom', types: ['bed-double', 'bed-single', 'nightstand', 'dresser', 'wardrobe'] },
  { id: 'kitchen', tab: 'Kitchen', label: 'Kitchen', types: ['kitchen-counter', 'base-cabinet', 'upper-cabinet', 'tall-cabinet', 'refrigerator', 'stove', 'range-hood', 'dishwasher', 'kitchen-sink'] },
  { id: 'bath', tab: 'Bath', label: 'Bath and laundry', types: ['toilet', 'bathtub', 'shower', 'bathroom-sink', 'washer', 'dryer', 'stacked-washer-dryer', 'water-heater'] },
  { id: 'building', tab: 'Building', label: 'Building', types: ['stairs', 'front-entry', 'elevator', 'parkade-entrance', 'parkade-ramp'] },
]

/** The tray, grouped. Items keep the catalog's own order inside each group. */
export function placeGroups(): { id: PlaceGroupId; tab: string; label: string; items: ObjectCatalogItem[] }[] {
  const tray = trayItems()
  return PLACE_GROUPS.map((g) => ({
    id: g.id,
    tab: g.tab,
    label: g.label,
    items: tray.filter((item) => g.types.includes(item.type)),
  })).filter((g) => g.items.length > 0)
}

/** Which group a type is in, or null for something the column does not list. */
export function groupOf(type: string | null | undefined): PlaceGroupId | null {
  if (!type) return null
  return PLACE_GROUPS.find((g) => g.types.includes(type))?.id ?? null
}
