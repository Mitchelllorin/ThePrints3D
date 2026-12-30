/**
 * Starter catalog of placeable furniture/fixtures for the object-placement
 * system. Dimensions are footprint width (W, along X) × depth (D, along Z) ×
 * height (H, along Y) in METRES, plus a base colour for the box stand-in.
 *
 * `type` is the stable key stored on each PlacedObject; `label` is the full UI
 * name, `short` the compact tray label, `icon` an emoji glyph for the tray.
 * Doors and windows cut openings into walls; other items render as boxes.
 */
export interface ObjectCatalogItem {
  type: string
  label: string
  short: string
  icon: string
  /** Default footprint width in metres (X) */
  defaultW: number
  /** Default footprint depth in metres (Z) */
  defaultD: number
  /** Default height in metres (Y) */
  defaultH: number
  /** Base colour of the box stand-in */
  color: string
  /** A DRAWN tray glyph, for the few items an emoji cannot say. The patio door
   *  was `🚪` — the same mark as a plain swing door — which is exactly what it
   *  is not: two glass panels lapping on a track. Anything with a `glyph` draws
   *  it instead of `icon`. */
  glyph?: 'patio-slider'
  /** A SHORTCUT TO ANOTHER TYPE, preset. "Patio door" is not a new kind of
   *  object: it is a door with its Type already set to Patio Slider and its
   *  width already six feet. Placing one drops a plain `door` carrying that
   *  subtype, so everything that knows doors — the cut, the framing, the card —
   *  knows it with no second type to teach them. */
  placesAs?: { type: string; subtype: string }
}

export const OBJECT_CATALOG: ObjectCatalogItem[] = [
  // A 3068 — 3'-0" x 6'-8", the door that gets hung more than any other. It
  // was 0.9 x 2.05 m, which is 2'-11 3/8" x 6'-8 3/4": a size nobody sells,
  // and once the card started showing the rough opening it read as an app
  // that does not know what a door is.
  { type: 'door',           label: 'Door',            short: 'Door',     icon: '🚪', defaultW: 0.9144, defaultD: 0.12, defaultH: 2.032, color: '#cbbfa9' },
  // A 6068 slider — 6'-0" x 6'-8", the patio door every builder stocks. An 8'
  // is the same door stretched on the card.
  { type: 'patio-door',     label: 'Patio Door',      short: 'Patio',    icon: '🚪', glyph: 'patio-slider', defaultW: 1.8288, defaultD: 0.12, defaultH: 2.032, color: '#b4bfc5', placesAs: { type: 'door', subtype: 'Patio Slider' } },
  // A 4'-0" bifold, the closet door that goes in more than any other. Bypass and
  // pocket are one tap away on its Type.
  // SUITE ENTRY — the door from a suite to the public corridor in a
  // multi-family building. A 3068 hinged door carrying its rating: 20 min,
  // self-closing (BCBC 2024 3.1.8.12, 3.1.8.13).
  { type: 'suite-entry-door', label: 'Suite Entry Door', short: 'Suite', icon: '🚪', defaultW: 0.9144, defaultD: 0.12, defaultH: 2.032, color: '#7a5b42', placesAs: { type: 'door', subtype: 'Suite Entry (20 min)' } },
  // BALCONY DOOR — the single swing door out to a balcony in a tower, not the
  // slider: an aluminium terrace door, glazed, thermally broken, multi-point
  // lock. A 3068 to start; the maker's shop drawings give the real size.
  { type: 'balcony-door', label: 'Balcony Door', short: 'Balcony', icon: '🚪', defaultW: 0.9144, defaultD: 0.12, defaultH: 2.032, color: '#a9b2b8', placesAs: { type: 'door', subtype: 'Balcony Door' } },
  { type: 'closet-door',    label: 'Closet Door',     short: 'Closet',   icon: '🚪', defaultW: 1.2192, defaultD: 0.12, defaultH: 2.032, color: '#cbbfa9', placesAs: { type: 'door', subtype: 'Bifold' } },
  { type: 'window',        label: 'Window',          short: 'Window',   icon: '🪟', defaultW: 1.2,  defaultD: 0.12, defaultH: 1.2,  color: '#b4bfc5' },
  { type: 'sofa',           label: 'Sofa',            short: 'Sofa',     icon: '🛋️', defaultW: 2.0,  defaultD: 0.9,  defaultH: 0.8,  color: '#6366f1' },
  { type: 'chair',          label: 'Chair',           short: 'Chair',    icon: '🪑', defaultW: 0.55, defaultD: 0.55, defaultH: 0.9,  color: '#22c55e' },
  { type: 'bed-double',     label: 'Bed (Double)',    short: 'Bed',      icon: '🛏️', defaultW: 1.5,  defaultD: 2.0,  defaultH: 0.5,  color: '#be185d' },
  { type: 'bed-single',     label: 'Bed (Single)',    short: 'Bed S',    icon: '🛏️', defaultW: 0.99, defaultD: 1.9,  defaultH: 0.5,  color: '#db2777' },
  { type: 'desk',           label: 'Desk',            short: 'Desk',     icon: '🖥️', defaultW: 1.4,  defaultD: 0.7,  defaultH: 0.75, color: '#0891b2' },
  { type: 'dining-table',   label: 'Dining Table',    short: 'Table',    icon: '🍽️', defaultW: 1.6,  defaultD: 0.9,  defaultH: 0.75, color: '#b45309' },
  { type: 'kitchen-counter',label: 'Kitchen Counter', short: 'Counter',  icon: '🍳', defaultW: 2.4,  defaultD: 0.6,  defaultH: 0.9,  color: '#78716c' },

  // ── Cabinets — the boxes a kitchen is actually built from ──
  // A counter is one run with a top on it; a kitchen is cabinets. Base is the
  // 24" x 34-1/2" box a countertop lands on, upper is the 12"-deep wall cabinet
  // 18" above that top, and tall is the pantry that goes floor to header.
  { type: 'base-cabinet',  label: 'Base Cabinet',  short: 'Base cab', icon: '🗄️', defaultW: 0.6096, defaultD: 0.61,  defaultH: 0.876, color: '#8a6f4e' },
  { type: 'upper-cabinet', label: 'Upper Cabinet', short: 'Upper cab', icon: '🗄️', defaultW: 0.6096, defaultD: 0.3048, defaultH: 0.762, color: '#96795a' },
  { type: 'tall-cabinet',  label: 'Tall Cabinet',  short: 'Pantry',    icon: '🚪', defaultW: 0.6096, defaultD: 0.61,  defaultH: 2.1336, color: '#8a6f4e' },
  { type: 'toilet',         label: 'Toilet',          short: 'Toilet',   icon: '🚽', defaultW: 0.4,  defaultD: 0.7,  defaultH: 0.8,  color: '#e2e8f0' },
  // A 60 x 30 alcove tub, the one every bathroom on a panel layout is framed
  // for. It was 1.7 x 0.75 m — 5'-7" long, which is not an alcove tub and would
  // have put the alcove L's seven inches past where the end walls go.
  { type: 'bathtub',        label: 'Bathtub',         short: 'Bath',     icon: '🛁', defaultW: 1.524, defaultD: 0.762, defaultH: 0.6,  color: '#38bdf8' },
  // ── More furniture ──
  { type: 'armchair',       label: 'Armchair',        short: 'Armchair', icon: '🛋️', defaultW: 0.85, defaultD: 0.85, defaultH: 0.85, color: '#7c3aed' },
  { type: 'coffee-table',   label: 'Coffee Table',    short: 'Coffee',   icon: '🪵', defaultW: 1.1,  defaultD: 0.6,  defaultH: 0.4,  color: '#92400e' },
  { type: 'tv',             label: 'TV',              short: 'TV',       icon: '📺', defaultW: 1.2,  defaultD: 0.1,  defaultH: 0.72, color: '#0b0f17' },
  { type: 'bookshelf',      label: 'Bookshelf',       short: 'Shelf',    icon: '📚', defaultW: 0.9,  defaultD: 0.3,  defaultH: 1.8,  color: '#7c5c3e' },
  { type: 'dresser',        label: 'Dresser',         short: 'Dresser',  icon: '🗄️', defaultW: 1.2,  defaultD: 0.5,  defaultH: 0.8,  color: '#8b5e34' },
  { type: 'nightstand',     label: 'Nightstand',      short: 'Nightstd', icon: '🗄️', defaultW: 0.45, defaultD: 0.4,  defaultH: 0.5,  color: '#8b5e34' },
  { type: 'wardrobe',       label: 'Wardrobe',        short: 'Wardrobe', icon: '🚪', defaultW: 1.2,  defaultD: 0.6,  defaultH: 2.0,  color: '#6b4423' },
  // ── Kitchen appliances ──
  { type: 'refrigerator',   label: 'Refrigerator',    short: 'Fridge',   icon: '🧊', defaultW: 0.9,  defaultD: 0.7,  defaultH: 1.8,  color: '#cbd5e1' },
  { type: 'stove',          label: 'Range / Stove',   short: 'Stove',    icon: '🔥', defaultW: 0.76, defaultD: 0.7,  defaultH: 0.92, color: '#94a3b8' },
  { type: 'range-hood',     label: 'Range Hood',      short: 'Hood',     icon: '💨', defaultW: 0.76, defaultD: 0.5,  defaultH: 0.4,  color: '#9ca3af' },
  { type: 'dishwasher',     label: 'Dishwasher',      short: 'Dishwshr', icon: '🍽️', defaultW: 0.6,  defaultD: 0.6,  defaultH: 0.85, color: '#cbd5e1' },
  { type: 'kitchen-sink',   label: 'Kitchen Sink',    short: 'K-Sink',   icon: '🚰', defaultW: 0.8,  defaultD: 0.6,  defaultH: 0.2,  color: '#e2e8f0' },
  // ── Bath / laundry / mechanical ──
  { type: 'bathroom-sink',  label: 'Bathroom Vanity', short: 'Vanity',   icon: '🚰', defaultW: 0.6,  defaultD: 0.5,  defaultH: 0.85, color: '#e2e8f0' },
  { type: 'shower',         label: 'Shower',          short: 'Shower',   icon: '🚿', defaultW: 0.9,  defaultD: 0.9,  defaultH: 2.0,  color: '#bae6fd' },
  { type: 'washer',         label: 'Washer',          short: 'Washer',   icon: '🌀', defaultW: 0.6,  defaultD: 0.6,  defaultH: 0.9,  color: '#e2e8f0' },
  // A condo's laundry: a 24" washer with its dryer stacked on top, in a closet
  // the width of one machine (Mitchell, 14 Dec 2026: "washer and dryers in
  // condos are usually stackers").
  { type: 'stacked-washer-dryer', label: 'Stacked Washer/Dryer', short: 'Stacker', icon: '🌀', defaultW: 0.6, defaultD: 0.66, defaultH: 1.8, color: '#e2e8f0' },
  { type: 'dryer',          label: 'Dryer',           short: 'Dryer',    icon: '♨️', defaultW: 0.6,  defaultD: 0.6,  defaultH: 0.9,  color: '#e2e8f0' },
  { type: 'water-heater',   label: 'Water Heater',    short: 'Water heater',  icon: '🛢️', defaultW: 0.6,  defaultD: 0.6,  defaultH: 1.5,  color: '#d6d3d1' },
  // ── Vertical circulation — H defaults to one storey rise; scale to fit. ──
  { type: 'stairs',         label: 'Stairs',          short: 'Stairs',   icon: '🪜', defaultW: 1.0,  defaultD: 3.6,  defaultH: 2.9,  color: '#a16207' },
  // A parkade's drive ramp: W is the drive width, D its run, H the storey it
  // climbs. Its front (+Z) is the low end, at the parkade gate or the level below.
  // A way into the parkade: the gate, and below grade its ramp with it (FloorplanOverlay).
  { type: 'parkade-entrance', label: 'Parkade Entrance', short: 'Entrance', icon: '⛛', defaultW: 6.096, defaultD: 0.12, defaultH: 2.4384, color: '#9ca3af', placesAs: { type: 'door', subtype: 'Roll-up Gate' } },
  // FRONT ENTRY — what marks the front door from the street: a cast landing
  // level with the floor, steps down to grade, and on a porch a roof on 6x6
  // posts over it (services/describe/housePlan ENTRY_SIZE; BCBC 9.8.6, 9.17.4).
  // W runs along the wall, D out from it (+Z is the street side), H to the top
  // of the porch roof. A stoop is the same landing and steps with no roof.
  { type: 'front-entry',    label: 'Front Entry',     short: 'Entry',    icon: '⌂',  defaultW: 2.4384, defaultD: 2.1088, defaultH: 3.2, color: '#b9b6ae' },
  { type: 'parkade-ramp',   label: 'Parkade Ramp',    short: 'Ramp',     icon: '⛛', defaultW: 6.1,  defaultD: 20.1, defaultH: 2.9,  color: '#a8a29e' },
  { type: 'elevator',       label: 'Elevator',        short: 'Lift',     icon: '🛗', defaultW: 1.7,  defaultD: 1.7,  defaultH: 2.9,  color: '#94a3b8' },
  // Ceiling details a suite's prints show: a framed drop round a duct run or
  // over the uppers, and a residential sprinkler head (services/describe/suiteFitOut).
  { type: 'bulkhead',       label: 'Bulkhead',        short: 'Bulkhead', icon: '▭',  defaultW: 1.2,  defaultD: 0.61, defaultH: 0.305, color: '#e5e7eb' },
  { type: 'sprinkler-head', label: 'Sprinkler Head',  short: 'Sprinkler', icon: '💧', defaultW: 0.07, defaultD: 0.07, defaultH: 0.06, color: '#dc2626' },
  // A 5 lb ABC extinguisher on its wall bracket: one or two a floor in a
  // multi-family building, and on every parkade level.
  { type: 'fire-extinguisher', label: 'Fire Extinguisher', short: 'Extinguisher', icon: '🧯', defaultW: 0.23, defaultD: 0.18, defaultH: 0.5, color: '#dc2626' },
  // A 6" combined sprinkler and standpipe riser in an exit stair: one length a
  // storey, floor to floor, with its 2-1/2" fire department hose valve at the
  // mid landing. Stacked, the lengths make one riser top to bottom.
  { type: 'standpipe', label: 'Standpipe (6")', short: 'Standpipe', icon: '🚒', defaultW: 0.168, defaultD: 0.168, defaultH: 2.76, color: '#dc2626' },
  // ── A multi-family building's main entrance (services/describe/mainEntry) ──
  // A front-loading lock-box bank, its doors 450 to 1 700 mm off the floor
  // (Canada Post); W grows a column a 6 suites.
  { type: 'mailbox-bank', label: 'Mailboxes (lock-box)', short: 'Mail', icon: '📬', defaultW: 1.8, defaultD: 0.4, defaultH: 1.25, color: '#9ca3af' },
  // The enter-phone at the principal entrance (BCBC 3.8.2.2(6)), its keys
  // inside 455 to 1 200 mm off the floor (BCBC 3.8.3.8).
  { type: 'enter-phone', label: 'Enter-phone', short: 'Intercom', icon: '☎️', defaultW: 0.25, defaultD: 0.06, defaultH: 0.3, color: '#4b5563' },
  // The canopy over the main door and the walk under it, falling 1 in 20 to
  // grade from a level landing. W the canopy's width, D the walk's run out
  // from the wall (+Z the street side), H to the top of the canopy.
  { type: 'entry-canopy', label: 'Entry Canopy and Walk', short: 'Canopy', icon: '⛱', defaultW: 4.2672, defaultD: 8.3, defaultH: 3.3, color: '#6b7280' },
  // ── Electrical rough-in boxes (installed first, then wired) ──
  { type: 'device-box',     label: 'Device Box (1-gang)', short: 'Device box',  icon: '⬛', defaultW: 0.07, defaultD: 0.06, defaultH: 0.11, color: '#64748b' },
  { type: 'junction-box',   label: 'Junction Box',        short: 'Junction box',    icon: '⬛', defaultW: 0.10, defaultD: 0.06, defaultH: 0.10, color: '#64748b' },
  { type: 'light-box',      label: 'Ceiling Box',         short: 'Ceiling box',   icon: '⬛', defaultW: 0.10, defaultD: 0.05, defaultH: 0.10, color: '#64748b' },
  // ── Electrical fixtures (shown when the Electrical layer is active) ──
  { type: 'duplex-outlet',  label: 'Duplex Outlet (15A)', short: 'Outlet',   icon: '🔌', defaultW: 0.08, defaultD: 0.04, defaultH: 0.12, color: '#facc15' },
  { type: 'gfci-outlet',    label: 'GFCI Outlet (20A)',   short: 'GFCI',     icon: '⚡', defaultW: 0.08, defaultD: 0.04, defaultH: 0.12, color: '#f59e0b' },
  { type: 'switch',         label: 'Switch',              short: 'Switch',   icon: '🔘', defaultW: 0.08, defaultD: 0.04, defaultH: 0.12, color: '#e2e8f0' },
  { type: 'ceiling-light',  label: 'Ceiling Light',       short: 'Ceiling',  icon: '💡', defaultW: 0.3,  defaultD: 0.3,  defaultH: 0.12, color: '#fde68a' },
  { type: 'recessed-light', label: 'Recessed Light',      short: 'Recessed', icon: '🔆', defaultW: 0.16, defaultD: 0.16, defaultH: 0.08, color: '#fef3c7' },
  { type: 'exhaust-fan',    label: 'Exhaust Fan',         short: 'Fan',      icon: '🌀', defaultW: 0.3,  defaultD: 0.3,  defaultH: 0.2,  color: '#cbd5e1' },
  { type: 'panel-box',      label: 'Panel Box',           short: 'Panel',    icon: '🔋', defaultW: 0.4,  defaultD: 0.12, defaultH: 0.75, color: '#9ca3af' },
  // ── MEP sources and HVAC terminals (the MEP standard, services/mepWorkflow) ──
  { type: 'drain-stack',    label: 'Drain Stack (3")',    short: 'Stack',    icon: '⬇️', defaultW: 0.09, defaultD: 0.09, defaultH: 2.4,  color: '#a8a29e' },
  { type: 'furnace',        label: 'Furnace',             short: 'Furnace',  icon: '🔥', defaultW: 0.55, defaultD: 0.75, defaultH: 1.2,  color: '#94a3b8' },
  { type: 'supply-register',label: 'Supply Register',     short: 'Supply',   icon: '▤',  defaultW: 0.30, defaultD: 0.10, defaultH: 0.02, color: '#e2e8f0' },
  { type: 'return-grille',  label: 'Return Grille',       short: 'Return',   icon: '▦',  defaultW: 0.60, defaultD: 0.05, defaultH: 0.30, color: '#cbd5e1' },
]

/** The parts each MEP trade places — what it serves, then where it comes
 *  from — in tray order. See services/mepWorkflow for the standard. */
export const MEP_TRAY_ORDER: Record<'electrical' | 'plumbing' | 'hvac', string[]> = {
  electrical: ['duplex-outlet', 'gfci-outlet', 'switch', 'ceiling-light', 'recessed-light', 'exhaust-fan', 'panel-box', 'device-box', 'junction-box', 'light-box'],
  plumbing: ['toilet', 'bathroom-sink', 'kitchen-sink', 'bathtub', 'shower', 'washer', 'stacked-washer-dryer', 'dishwasher', 'drain-stack', 'water-heater'],
  hvac: ['supply-register', 'return-grille', 'furnace'],
}

export function mepTrayItems(trade: 'electrical' | 'plumbing' | 'hvac'): ObjectCatalogItem[] {
  return MEP_TRAY_ORDER[trade]
    .map((t) => OBJECT_CATALOG.find((o) => o.type === t))
    .filter((o): o is ObjectCatalogItem => Boolean(o))
}

/** Electrical fixture types (tray order when the Electrical layer is active). */
export const ELECTRICAL_TRAY_ORDER: string[] = [
  // Boxes first (rough-in), then the devices/fixtures that drop into them.
  'device-box', 'junction-box', 'light-box',
  'duplex-outlet', 'gfci-outlet', 'switch', 'ceiling-light', 'recessed-light', 'exhaust-fan', 'panel-box',
]

/** Electrical rough-in box types (installed before devices + wiring). */
export const ELECTRICAL_BOX_TYPES = new Set(['device-box', 'junction-box', 'light-box'])

/** Outlet/receptacle types (relevant to spacing/GFCI validation). */
export const OUTLET_TYPES = new Set(['duplex-outlet', 'gfci-outlet'])

/** Devices that mount ON a wall (snap to the nearest wall + stand at a standard
 *  height) rather than sitting on the floor. Ceiling fixtures are separate. */
export const WALL_MOUNTED_DEVICES = new Set([
  'duplex-outlet', 'gfci-outlet', 'device-box', 'junction-box', 'switch', 'panel-box',
  'drain-stack', 'return-grille', 'supply-register',
])

/**
 * Does this type live IN or ON a wall?
 *
 * The one predicate for "read the wall face under the pointer, and snap to the
 * wall centreline". Doors and windows are wall-mounted in every sense that
 * matters here even though they are not devices, and they were previously
 * spelled out inline at each call site — which is how one caller ended up
 * consulting walls for EVERYTHING and stairs refused to go indoors.
 */
export function isWallMountedType(type: string): boolean {
  if (WALL_MOUNTED_DEVICES.has(type) || type === 'door' || type === 'window') return true
  // A preset (Patio Door, Closet Door) goes where the type it places goes.
  const as = OBJECT_CATALOG.find((o) => o.type === type)?.placesAs?.type
  return as === 'door' || as === 'window'
}

/** Ceiling-mounted electrical fixtures (boxes/lights/fans up at the ceiling). */
export const CEILING_DEVICES = new Set([
  'light-box', 'ceiling-light', 'recessed-light', 'exhaust-fan',
])

/**
 * Standard rough-in mounting height for a device — the centre Y in metres above
 * the finished floor. Wall devices use code-typical heights (receptacles ~12",
 * switches ~48"); ceiling fixtures hang just below the ceiling. Returns null for
 * furniture, which just sits on the floor (caller renders at height/2).
 * `h` is the object's own height, for things hung off the ceiling.
 */
export function deviceMountHeightM(type: string, ceilingM = 2.4, h?: number): number | null {
  switch (type) {
    // Hung off the ceiling: its top at the ceiling, whatever its drop.
    case 'bulkhead':       return ceilingM - (h ?? 0.305) / 2
    case 'sprinkler-head': return ceilingM - (h ?? 0.06) / 2
    case 'duplex-outlet':
    case 'gfci-outlet':
    case 'device-box':   return 0.35   // ~12-14" to box centre
    case 'junction-box': return 1.20
    case 'switch':       return 1.22   // ~48" to switch centre
    case 'panel-box':    return 1.40
    // Hung so its top is under 1.5 m (NFPA 10, an extinguisher under 18 kg).
    case 'fire-extinguisher': return 1.2
    // Its doors from 450 mm up (Canada Post): the bank's bottom there.
    case 'mailbox-bank':   return 0.45 + (h ?? 1.25) / 2
    // Its top at 1 200 mm, the highest a control goes (BCBC 3.8.3.8).
    case 'enter-phone':    return 1.2 - (h ?? 0.3) / 2
    // Wall cabinet: centre at 69", so a 30"-high one hangs 18" over a 36"
    // countertop. Same treatment devices get — a fixed centre, not floor + h/2.
    case 'upper-cabinet': return 1.7526
    // A range hood: its bottom 30" over a 36" cooktop, so 66" (1.68 m) to the
    // bottom of a 0.4 m hood.
    case 'range-hood':   return 1.876
    // A kitchen sink is set in the counter: its rim at the 36" countertop.
    case 'kitchen-sink': return 0.82
    case 'drain-stack':  return 1.20     // floor to ceiling, centred
    case 'return-grille': return 0.30    // low on the wall
    case 'supply-register': return 0.01  // in the floor at the wall
    case 'light-box':
    case 'ceiling-light':
    case 'recessed-light':
    case 'exhaust-fan':  return Math.max(0.5, ceilingM - 0.06)
    default:             return null
  }
}

export function electricalTrayItems(): ObjectCatalogItem[] {
  return ELECTRICAL_TRAY_ORDER
    .map((t) => OBJECT_CATALOG.find((o) => o.type === t))
    .filter((o): o is ObjectCatalogItem => Boolean(o))
}

/** Tray display order (curated; one bed entry shown as "Bed"). */
export const TRAY_ORDER: string[] = [
  'door', 'suite-entry-door', 'patio-door', 'balcony-door', 'closet-door', 'window', 'sofa', 'armchair', 'chair', 'coffee-table', 'tv',
  'bed-double', 'bed-single', 'nightstand', 'dresser', 'wardrobe', 'bookshelf',
  'desk', 'dining-table',
  'kitchen-counter', 'base-cabinet', 'upper-cabinet', 'tall-cabinet', 'refrigerator', 'stove', 'range-hood', 'dishwasher', 'kitchen-sink',
  'toilet', 'bathtub', 'shower', 'bathroom-sink',
  'washer', 'dryer', 'stacked-washer-dryer', 'water-heater',
  'stairs', 'front-entry', 'elevator', 'parkade-entrance', 'parkade-ramp',
]

/** Vertical-circulation types (span a storey; sit on the floor and rise up). */
export const VERTICAL_CIRCULATION = new Set(['stairs', 'elevator'])

/** Sub-type options offered in the property card, by object type. */
export const SUBTYPES: Record<string, string[]> = {
  // Garage is here because the route walks a garage door and there was no way
  // to say one was: it framed as a swing door with two inches of allowance a
  // garage door does not take. The TYPE drives the rough opening — see
  // services/roughOpening.
  // "Sliding" was one entry for two different doors: a 6-ft glass patio slider
  // and a closet's bypass pair. They are drawn, framed and bought differently,
  // so they are two Types now (services/doorStyle reads an old "Sliding").
  door: ['Hinged Single', 'Hinged Double', 'Suite Entry (20 min)', 'Pressed Steel (1 h)', 'Pressed Steel (45 min)', 'Balcony Door', 'Patio Slider', 'Pocket', 'Bypass', 'Bifold', 'Garage', 'Roll-up Gate'],
  window: ['Single-hung', 'Double-hung', 'Casement', 'Fixed'],
  stairs: ['Straight', 'L-shaped', 'U-shaped', 'Switchback'],
  'front-entry': ['Covered porch', 'Stoop'],
}

export function getCatalogItem(type: string): ObjectCatalogItem | undefined {
  return OBJECT_CATALOG.find((o) => o.type === type)
}

/** Catalog items in tray order. */
export function trayItems(): ObjectCatalogItem[] {
  return TRAY_ORDER
    .map((t) => OBJECT_CATALOG.find((o) => o.type === t))
    .filter((o): o is ObjectCatalogItem => Boolean(o))
}
