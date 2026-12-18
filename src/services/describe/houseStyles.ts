/**
 * DESCRIBE IT — HOUSE STYLES BY NAME.
 *
 * "Tudor", "Cape Cod", "rancher", "brownstone": a framer hearing the name
 * already knows the frame. How many storeys, what roof and how steep, how tall
 * the walls are, whether there is a garage on the side. This is that knowledge,
 * written down as templates.
 *
 * A style FILLS ONLY WHAT THE WORDS LEFT BLANK. "Two storey bungalow" stays two
 * storeys; "Tudor with a 10/12" keeps the 10/12. Every field a style filled is
 * recorded on the spec (`styleFilled`), so changing or dropping the style
 * later takes back exactly what it put in and nothing the user said.
 *
 * Only what the frame needs is in a template. Half-timbering, a brick face, a
 * porch, dormers and gingerbread are finish work: the summary says what is
 * not drawn rather than pretending it is.
 *
 * Pure: no React, no store.
 */
import type { DescribeSpec, FloorType, RoofType } from './parseDescription'

const FT = 304.8

export type HouseStyleId =
  | 'bungalow' | 'rancher' | 'craftsman' | 'cape-cod' | 'dutch-colonial' | 'colonial'
  | 'farmhouse' | 'tudor' | 'prairie' | 'saltbox' | 'vancouver-special' | 'brownstone'

export interface HouseStyle {
  id: HouseStyleId
  /** As it reads on the summary. */
  label: string
  /** The words that name it, as regex source over normalised (lower case) text. */
  words: string
  /** One line for the summary's question: what the template builds. */
  frame: string
  /** What the style is known for that the frame does not draw. Shown, never faked. */
  notDrawn?: string
  /** A house (laid out by the house planner, one or two storeys). */
  storeys?: 1 | 2
  /** Not a house plan: an outside shell carried up this many storeys. */
  buildingStoreys?: number
  /** The building type it reads as when none was said. */
  buildingType: string
  roofType: RoofType
  pitch?: number
  wallHeightFt: number
  floor?: FloorType
  garageCars?: 0 | 1 | 2 | 3
  footprintFt?: { w: number; d: number }
  /** A shell of three storeys or more that is one home, not suites. */
  openFloors?: boolean
  /** What the style puts outside the front door (housePlan's EntryKind). */
  entry?: 'porch' | 'stoop' | 'door'
}

/**
 * Longest names first, so "dutch colonial" is not read as "colonial" and
 * "craftsman bungalow" is a Craftsman.
 */
export const HOUSE_STYLES: HouseStyle[] = [
  {
    id: 'vancouver-special', label: 'Vancouver Special',
    words: String.raw`vancouver\s+specials?`,
    frame: 'Two storeys in a long, narrow box, 28 x 56, low 4/12 gable, 8 ft walls, no attached garage',
    notDrawn: 'the front balcony',
    storeys: 2, buildingType: 'house', roofType: 'gable', pitch: 4, wallHeightFt: 8, floor: 'slab',
    garageCars: 0, footprintFt: { w: 28, d: 56 },
  },
  {
    id: 'dutch-colonial', label: 'Dutch Colonial',
    words: String.raw`dutch\s+colonials?`,
    frame: 'One storey of walls under a gambrel, the upper floor inside the roof, 8 ft walls',
    notDrawn: 'dormers and the rooms in the roof',
    storeys: 1, buildingType: 'house', roofType: 'gambrel', pitch: 12, wallHeightFt: 8, floor: 'joists',
  },
  {
    id: 'cape-cod', label: 'Cape Cod',
    words: String.raw`cape\s*cods?`,
    frame: 'One storey of walls under a steep 12/12 gable, the half storey in the roof, 8 ft walls',
    notDrawn: 'dormers and the rooms in the roof',
    storeys: 1, buildingType: 'house', roofType: 'gable', pitch: 12, wallHeightFt: 8, floor: 'joists',
  },
  {
    id: 'craftsman', label: 'Craftsman',
    words: String.raw`craftsman(?:\s+bungalow)?s?`,
    frame: 'One storey, 6/12 gable, 9 ft walls',
    // The porch is drawn now (housePlan's entry); its tapered columns on piers are not.
    notDrawn: 'the tapered porch columns and the deep eaves',
    storeys: 1, buildingType: 'house', roofType: 'gable', pitch: 6, wallHeightFt: 9, floor: 'joists', entry: 'porch',
  },
  {
    id: 'bungalow', label: 'Bungalow',
    words: String.raw`bungalows?`,
    frame: 'One storey, 5/12 hip, 8 ft walls, on floor joists',
    storeys: 1, buildingType: 'house', roofType: 'hip', pitch: 5, wallHeightFt: 8, floor: 'joists',
  },
  {
    id: 'rancher', label: 'Rancher',
    words: String.raw`ranch(?:er|ers|\s+(?:house|home|style))?`,
    frame: 'One storey, low 4/12 gable, 8 ft walls, a two-car garage on the side',
    storeys: 1, buildingType: 'house', roofType: 'gable', pitch: 4, wallHeightFt: 8, floor: 'slab', garageCars: 2,
  },
  {
    id: 'colonial', label: 'Colonial',
    words: String.raw`colonials?|georgian`,
    // The plan puts the front door by the stairs, off to one side, so the
    // centred door is a thing the style is known for, not one it draws.
    frame: 'Two storeys, 8/12 gable, 8 ft walls',
    notDrawn: 'the front door centred on the front',
    storeys: 2, buildingType: 'house', roofType: 'gable', pitch: 8, wallHeightFt: 8, floor: 'joists',
  },
  {
    id: 'farmhouse', label: 'Farmhouse',
    words: String.raw`farm\s*houses?`,
    frame: 'Two storeys, steep 10/12 gable, 9 ft walls',
    // The covered porch across the front door is drawn; it does not wrap the corners.
    notDrawn: 'the porch carried round the sides',
    storeys: 2, buildingType: 'house', roofType: 'gable', pitch: 10, wallHeightFt: 9, floor: 'joists', entry: 'porch',
  },
  {
    id: 'tudor', label: 'Tudor',
    words: String.raw`tudors?`,
    frame: 'Two storeys, steep 12/12 gable, 8 ft walls',
    notDrawn: 'the cross gables and the half-timber trim',
    storeys: 2, buildingType: 'house', roofType: 'gable', pitch: 12, wallHeightFt: 8, floor: 'joists',
  },
  {
    id: 'prairie', label: 'Prairie',
    words: String.raw`prairie(?:\s+style)?`,
    frame: 'Two storeys, low 4/12 hip, 9 ft walls',
    notDrawn: 'the wide overhangs',
    storeys: 2, buildingType: 'house', roofType: 'hip', pitch: 4, wallHeightFt: 9, floor: 'joists',
  },
  {
    id: 'saltbox', label: 'Saltbox',
    words: String.raw`salt\s?box(?:\s+(?:house|home))?`,
    frame: 'Two storeys under a saltbox roof, 8/12, 8 ft walls',
    storeys: 2, buildingType: 'house', roofType: 'saltbox', pitch: 8, wallHeightFt: 8, floor: 'joists',
  },
  {
    id: 'brownstone', label: 'Brownstone',
    words: String.raw`brown\s?stones?|row\s*house\s+brownstones?`,
    frame: 'Four storeys, narrow 20 x 50, flat roof, 10 ft walls, one home floor over floor',
    notDrawn: 'the stone face and the stoop, and the rooms (a house is laid out on two storeys at most)',
    buildingStoreys: 4, buildingType: 'brownstone', roofType: 'flat', wallHeightFt: 10, floor: 'joists',
    footprintFt: { w: 20, d: 50 }, openFloors: true,
  },
]

const BY_ID = new Map(HOUSE_STYLES.map((s) => [s.id, s]))

export function houseStyle(id: HouseStyleId | undefined): HouseStyle | undefined {
  return id ? BY_ID.get(id) : undefined
}

/** One regex for every style name, longest first. Group n+1 is HOUSE_STYLES[n]. */
export const STYLE_RE = new RegExp(
  String.raw`\b(?:` + HOUSE_STYLES.map((s) => `(${s.words})`).join('|') + String.raw`)(?:\s+style)?\b`,
)

/** Which style a match of STYLE_RE named. */
export function styleOfMatch(m: RegExpExecArray): HouseStyle | undefined {
  for (let i = 0; i < HOUSE_STYLES.length; i++) if (m[i + 1]) return HOUSE_STYLES[i]
  return undefined
}

/** True when a style lays out as a shell of three storeys or more, not a house plan. */
export function isTallStyle(id: HouseStyleId | undefined): boolean {
  return !!houseStyle(id)?.buildingStoreys
}

type Filled = NonNullable<DescribeSpec['styleFilled']>[number]

/**
 * Put a style's template into the spec, filling only what is blank. Returns a
 * new spec; `styleFilled` lists every field the template set.
 */
export function applyHouseStyle(spec: DescribeSpec, id: HouseStyleId): DescribeSpec {
  const s = BY_ID.get(id)
  const next: DescribeSpec = { ...spec, openings: spec.openings.map((o) => ({ ...o })), unclear: [...spec.unclear] }
  if (!s) return next
  const filled: Filled[] = []
  const fill = <K extends Filled>(key: K, value: DescribeSpec[K]) => {
    if (value === undefined || next[key] !== undefined) return
    next[key] = value
    filled.push(key)
  }
  next.style = id
  // A house style and a tall one never mix: a brownstone is not laid out as a
  // house, and a bungalow is never carried up four storeys.
  if (s.buildingStoreys) {
    if (next.buildingType === 'apartment') {
      // "Brownstone apartments": suites, on the style's storeys.
      fill('aptStoreys', s.buildingStoreys)
    } else if (next.storeys === undefined && next.bedrooms === undefined) {
      if (next.buildingType === undefined || /^(?:house|home)$/.test(next.buildingType)) {
        next.buildingType = s.buildingType
        filled.push('buildingType')
      }
      fill('buildingStoreys', s.buildingStoreys)
      if (s.openFloors) fill('bldgUse', 'open')
    }
  } else {
    fill('buildingType', s.buildingType)
    if (next.buildingStoreys === undefined && next.aptStoreys === undefined) fill('storeys', s.storeys)
  }
  fill('roofType', s.roofType)
  // A pitch only goes with the style's own roof: "Tudor with a hip" asks the pitch.
  if (next.roofType === s.roofType && s.roofType !== 'flat') fill('pitch', s.pitch)
  fill('wallHeightMm', s.wallHeightFt * FT)
  fill('floor', s.floor)
  // Suites size their own building, so the style's footprint is for a home only.
  if (s.footprintFt && !next.shape && next.buildingType !== 'apartment') fill('footprint', { widthMm: s.footprintFt.w * FT, depthMm: s.footprintFt.d * FT })
  if (s.garageCars !== undefined && next.garage === undefined) {
    next.garage = { cars: s.garageCars }
    filled.push('garage')
  }
  if (s.storeys) fill('entry', s.entry)
  next.styleFilled = filled
  return next
}

/** Take a style back out: every field it filled goes, everything the user said stays. */
export function removeHouseStyle(spec: DescribeSpec): DescribeSpec {
  const next: DescribeSpec = { ...spec, openings: spec.openings.map((o) => ({ ...o })), unclear: [...spec.unclear] }
  for (const key of spec.styleFilled ?? []) delete next[key]
  delete next.style
  delete next.styleFilled
  return next
}
