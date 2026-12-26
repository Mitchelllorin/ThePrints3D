/**
 * PLACE, IN GROUPS — how the Place column sorts the catalog.
 *
 * It was one flat list of forty rows, doors at the top and a parkade ramp at the
 * bottom, so the column ran the full height of the screen over the plan and
 * anything below the sofa meant scrolling past the bedroom to find it. Grouped,
 * the column shows one group open at a time (doors and windows first, because
 * that is what you place while drawing) and the rest as one line each.
 *
 * Every tray item belongs to exactly one group; placeGroups.test.ts holds that,
 * so an item added to TRAY_ORDER without a group fails the tests instead of
 * quietly disappearing from the column.
 */
import { trayItems, type ObjectCatalogItem } from './objectCatalog'

export type PlaceGroupId = 'openings' | 'living' | 'bedroom' | 'kitchen' | 'bath' | 'building'

export const PLACE_GROUPS: { id: PlaceGroupId; label: string; types: string[] }[] = [
  { id: 'openings', label: 'Doors and windows', types: ['door', 'suite-entry-door', 'patio-door', 'closet-door', 'window'] },
  { id: 'living', label: 'Living', types: ['sofa', 'armchair', 'chair', 'coffee-table', 'tv', 'bookshelf', 'desk', 'dining-table'] },
  { id: 'bedroom', label: 'Bedroom', types: ['bed-double', 'bed-single', 'nightstand', 'dresser', 'wardrobe'] },
  { id: 'kitchen', label: 'Kitchen', types: ['kitchen-counter', 'base-cabinet', 'upper-cabinet', 'tall-cabinet', 'refrigerator', 'stove', 'range-hood', 'dishwasher', 'kitchen-sink'] },
  { id: 'bath', label: 'Bath and laundry', types: ['toilet', 'bathtub', 'shower', 'bathroom-sink', 'washer', 'dryer', 'stacked-washer-dryer', 'water-heater'] },
  { id: 'building', label: 'Building', types: ['stairs', 'front-entry', 'elevator', 'parkade-entrance', 'parkade-ramp'] },
]

/** The tray, grouped. Items keep the catalog's own order inside each group. */
export function placeGroups(): { id: PlaceGroupId; label: string; items: ObjectCatalogItem[] }[] {
  const tray = trayItems()
  return PLACE_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    items: tray.filter((item) => g.types.includes(item.type)),
  })).filter((g) => g.items.length > 0)
}

/** Which group a type is in, or null for something the column does not list. */
export function groupOf(type: string | null | undefined): PlaceGroupId | null {
  if (!type) return null
  return PLACE_GROUPS.find((g) => g.types.includes(type))?.id ?? null
}
