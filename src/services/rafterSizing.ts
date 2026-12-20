/**
 * RAFTER SIZE BY SPAN, SPACING AND SNOW LOAD, AND THE BIRDSMOUTH THAT SEATS IT.
 *
 * Every rafter used to be a 2x8 whatever it spanned, at whatever snow load.
 * A 2x8 at 16" carries a 5.11 m run under a 1.5 kPa roof and only 4.64 m under
 * 2.0 kPa, so a wide house in Surrey was drawn with rafters the code does not
 * allow, and a small one with more lumber than it needs.
 *
 * Sources (looked up 20 Dec 2026):
 *  - NBC / BCBC Div. B Span Table 9.23.4.2.-F, "Maximum Spans for Roof Rafters,
 *    Specified Roof Snow Loads 1.0 to 2.0 kPa", and -G for 2.5 and 3.0 kPa.
 *    Spruce-Pine-Fir No.1/No.2 rows as published in OBC Tables A-6 and A-7
 *    (buildingcode.online), checked against the City of Welland span sheet.
 *    A rafter here is a sloping member that carries the roof sheathing over an
 *    attic and does NOT carry a ceiling: the ceiling joists below are separate.
 *  - Explanatory note A-9.23.4.2: spans of sloping members are "the horizontal
 *    distance between supports rather than the length of the sloping member".
 *  - NBC 9.4.2.2: specified snow load S = Cb·Ss + Sr, Cb 0.45 where the whole
 *    roof is no wider than 4.3 m, 0.55 otherwise, and never under 1 kPa.
 *  - Surrey: Ss 2.4 kPa, Sr 0.3 kPa (Boise Cascade Canadian climatic table,
 *    BCBC Appendix C values). 0.55 × 2.4 + 0.3 = 1.62 kPa, so a Surrey roof
 *    is framed from the 2.0 kPa column: a load between two columns takes the
 *    higher one.
 *  - BCBC 9.23.14.6: hip and valley rafters at least 50 mm deeper than the
 *    common rafters.
 *  - Birdsmouth: the seat cut sits a third of the way up the plumb cut (the
 *    "1/3 - 2/3" rule) and gives at least 38 mm of bearing (Carpentry
 *    Refresher Program Manual, Topic 3, "Laying out a Common Rafter"). The seat
 *    is no longer than the plate is wide (JLC, "Sizing the Birdsmouth").
 */

export interface RafterStock { label: string; depthM: number }

/** Dimension lumber the span table covers, smallest first. */
export const RAFTER_STOCK: readonly RafterStock[] = [
  { label: '2x4', depthM: 0.089 },
  { label: '2x6', depthM: 0.140 },
  { label: '2x8', depthM: 0.184 },
  { label: '2x10', depthM: 0.235 },
  { label: '2x12', depthM: 0.286 },
]

/** The table's spacings, on centre, metres (12", 16", 24"). */
const SPACINGS_M = [0.305, 0.406, 0.610] as const
/** The table's specified roof snow load columns, kPa. */
export const SNOW_COLUMNS_KPA = [1.0, 1.5, 2.0, 2.5, 3.0] as const

/**
 * Maximum rafter span, metres, S-P-F No.1/No.2.
 * SPAN_M[snow column][stock][spacing], in the order of the arrays above.
 */
const SPAN_M: Record<number, number[][]> = {
  1.0: [[3.11, 2.83, 2.47], [4.90, 4.45, 3.89], [6.44, 5.85, 5.11], [8.22, 7.47, 6.38], [10.00, 9.06, 7.40]],
  1.5: [[2.72, 2.47, 2.16], [4.28, 3.89, 3.40], [5.62, 5.11, 4.41], [7.18, 6.52, 5.39], [8.74, 7.66, 6.25]],
  2.0: [[2.47, 2.24, 1.96], [3.89, 3.53, 3.08], [5.11, 4.64, 3.89], [6.52, 5.82, 4.75], [7.80, 6.76, 5.52]],
  2.5: [[2.29, 2.08, 1.82], [3.61, 3.28, 2.86], [4.74, 4.31, 3.52], [6.06, 5.27, 4.30], [7.06, 6.11, 4.99]],
  3.0: [[2.16, 1.96, 1.71], [3.40, 3.08, 2.66], [4.46, 3.96, 3.23], [5.59, 4.84, 3.96], [6.49, 5.62, 4.59]],
}

/** Surrey's 1-in-50 ground snow and associated rain loads, kPa. */
export const SURREY_SNOW = { ssKPa: 2.4, srKPa: 0.3 } as const

/** NBC 9.4.2.2: S = Cb·Ss + Sr, never under 1 kPa. */
export function specifiedSnowKPa(ssKPa: number, srKPa: number, roofWidthM: number): number {
  const cb = roofWidthM <= 4.3 ? 0.45 : 0.55
  return Math.max(1, cb * ssKPa + srKPa)
}

/** The span table column a load is framed from: the first one at or above it. */
export function snowColumnFor(snowKPa: number): number | null {
  for (const c of SNOW_COLUMNS_KPA) if (snowKPa <= c + 1e-6) return c
  return null
}

/** The table spacing a rafter layout is read at: the first one at or above it. */
function spacingIndexFor(ocM: number): number | null {
  for (let i = 0; i < SPACINGS_M.length; i++) if (ocM <= SPACINGS_M[i] + 0.005) return i
  return null
}

/** The default the app frames to: 2.0 kPa, Surrey's 1.62 kPa rounded up to its column. */
export const DEFAULT_ROOF_SNOW_KPA = 2.0

/** Picker rows for the roof snow load, one per span table column. */
export const ROOF_SNOW_OPTIONS = SNOW_COLUMNS_KPA.map((k) => ({ value: k.toFixed(1), label: `${k.toFixed(1)} kPa` }))

export interface RafterChoice {
  label: string
  depthM: number
  /** The table span for this size, metres; 0 when nothing in the table reaches. */
  maxSpanM: number
  /** True when no table size spans it: the rafter is drawn at the deepest size
   *  and the roof needs an engineer or a mid-span support. */
  beyondTable: boolean
}

/**
 * The smallest S-P-F No.1/No.2 rafter that spans `horizSpanM` (horizontal,
 * support to support) at `ocM` on centre under `snowKPa`.
 */
export function rafterFor(horizSpanM: number, ocM: number, snowKPa: number): RafterChoice {
  const col = snowColumnFor(snowKPa)
  const si = spacingIndexFor(ocM)
  const deepest = RAFTER_STOCK[RAFTER_STOCK.length - 1]
  if (col == null || si == null) return { ...deepest, maxSpanM: 0, beyondTable: true }
  const rows = SPAN_M[col]
  for (let i = 0; i < RAFTER_STOCK.length; i++) {
    if (rows[i][si] >= horizSpanM - 1e-6) return { ...RAFTER_STOCK[i], maxSpanM: rows[i][si], beyondTable: false }
  }
  return { ...deepest, maxSpanM: rows[RAFTER_STOCK.length - 1][si], beyondTable: true }
}

/** BCBC 9.23.14.6: the hip or valley rafter, at least 50 mm deeper than the commons. */
export function hipValleyFor(commonDepthM: number): RafterStock {
  const need = commonDepthM + 0.050 - 1e-6
  return RAFTER_STOCK.find((s) => s.depthM >= need) ?? RAFTER_STOCK[RAFTER_STOCK.length - 1]
}

export interface Birdsmouth {
  /** Seat cut, level, along the top of the plate, metres. */
  seatM: number
  /** Heel (plumb) cut, the notch's height at the outside of the wall, metres. */
  heelM: number
  /** Height above plate: the rafter's plumb depth left over the outside of the wall. */
  hapM: number
  /** The rafter's full depth measured plumb, metres. */
  plumbM: number
  /** False when the seat cannot give 38 mm of bearing within the 1/3 rule. */
  bearingOk: boolean
}

/**
 * Lay out the birdsmouth for a rafter of `depthM` at `pitch` (rise/run) on a
 * plate `plateWidthM` wide: the seat as long as the plate, but never so long
 * that the heel cut climbs past a third of the plumb depth.
 */
export function birdsmouth(depthM: number, pitch: number, plateWidthM: number): Birdsmouth {
  const angle = Math.atan(Math.max(0, pitch))
  const plumbM = depthM / Math.cos(angle)
  const tan = Math.tan(angle)
  const seatByThird = tan > 1e-6 ? plumbM / 3 / tan : plateWidthM
  const seatM = Math.min(plateWidthM, seatByThird)
  const heelM = seatM * tan
  return { seatM, heelM, hapM: plumbM - heelM, plumbM, bearingOk: seatM >= 0.038 - 1e-6 }
}
