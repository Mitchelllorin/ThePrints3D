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
import { trayItems, getCatalogItem, type ObjectCatalogItem } from './objectCatalog'

export type PlaceGroupId = 'openings' | 'living' | 'bedroom' | 'kitchen' | 'bath' | 'building' | 'plumbing' | 'electrical' | 'hvac'

/** The trade tabs, behind Pro like the trade layers they belong to. */
export const TRADE_GROUPS = new Set<PlaceGroupId>(['plumbing', 'electrical', 'hvac'])

/**
 * The parts the trade tabs hold that are not in the furniture tray. Plumbing's
 * fixtures stay in Bath and Kitchen, where they are placed while drawing; its
 * tab holds what the pipe comes from.
 */
export const TRADE_PART_ORDER: string[] = [
  'drain-stack',
  'duplex-outlet', 'gfci-outlet', 'switch', 'ceiling-light', 'recessed-light', 'exhaust-fan', 'panel-box', 'device-box', 'junction-box', 'light-box',
  'furnace', 'supply-register', 'return-grille',
]

/** `tab` is the short word on the column's tab; `label` the full name. */
export const PLACE_GROUPS: { id: PlaceGroupId; tab: string; label: string; types: string[] }[] = [
  { id: 'openings', tab: 'Doors', label: 'Doors and windows', types: ['door', 'suite-entry-door', 'patio-door', 'balcony-door', 'closet-door', 'window'] },
  { id: 'living', tab: 'Living', label: 'Living', types: ['sofa', 'armchair', 'chair', 'coffee-table', 'tv', 'bookshelf', 'desk', 'dining-table'] },
  { id: 'bedroom', tab: 'Bedroom', label: 'Bedroom', types: ['bed-double', 'bed-single', 'nightstand', 'dresser', 'wardrobe'] },
  { id: 'kitchen', tab: 'Kitchen', label: 'Kitchen', types: ['kitchen-counter', 'base-cabinet', 'upper-cabinet', 'tall-cabinet', 'refrigerator', 'stove', 'range-hood', 'dishwasher', 'kitchen-sink'] },
  { id: 'bath', tab: 'Bath', label: 'Bath and laundry', types: ['toilet', 'bathtub', 'shower', 'bathroom-sink', 'washer', 'dryer', 'stacked-washer-dryer'] },
  { id: 'building', tab: 'Building', label: 'Building', types: ['stairs', 'front-entry', 'elevator', 'parkade-entrance', 'parkade-ramp'] },
  // ONE PICKER FOR EVERY TRADE (Mitchell, 27 Dec 2026): the parts the pipe,
  // wire and duct run from and to are placed, moved and turned like any other
  // piece, from the same column, instead of a separate row of text buttons.
  { id: 'plumbing', tab: 'Plumbing', label: 'Plumbing', types: ['drain-stack', 'water-heater'] },
  { id: 'electrical', tab: 'Electrical', label: 'Electrical', types: ['duplex-outlet', 'gfci-outlet', 'switch', 'ceiling-light', 'recessed-light', 'exhaust-fan', 'panel-box', 'device-box', 'junction-box', 'light-box'] },
  { id: 'hvac', tab: 'HVAC', label: 'Heating and air', types: ['furnace', 'supply-register', 'return-grille'] },
]

/** The tray, grouped. Items keep the catalog's own order inside each group. */
export function placeGroups(): { id: PlaceGroupId; tab: string; label: string; items: ObjectCatalogItem[] }[] {
  const tray = trayItems()
  const parts = TRADE_PART_ORDER.map((t) => getCatalogItem(t)).filter((i): i is ObjectCatalogItem => Boolean(i))
  const all = [...tray, ...parts]
  return PLACE_GROUPS.map((g) => ({
    id: g.id,
    tab: g.tab,
    label: g.label,
    // The group's own order for a trade tab; the tray's order for the rest.
    items: TRADE_GROUPS.has(g.id)
      ? g.types.map((t) => all.find((i) => i.type === t)).filter((i): i is ObjectCatalogItem => Boolean(i))
      : tray.filter((item) => g.types.includes(item.type)),
  })).filter((g) => g.items.length > 0)
}

/** Which group a type is in, or null for something the column does not list. */
export function groupOf(type: string | null | undefined): PlaceGroupId | null {
  if (!type) return null
  return PLACE_GROUPS.find((g) => g.types.includes(type))?.id ?? null
}

/**
 * Open the Place column on one tab, from anywhere (the MEP bar's "By hand").
 * The rail owns the column, so this is a window event it listens for.
 */
export const OPEN_PLACE_EVENT = 'tp3d:open-place'
/** The tab the column opens on: the last one open, or the one asked for. */
export const placeTabMemory: { group: PlaceGroupId } = { group: 'openings' }
export function openPlaceOn(group: PlaceGroupId) {
  window.dispatchEvent(new CustomEvent<PlaceGroupId>(OPEN_PLACE_EVENT, { detail: group }))
}
