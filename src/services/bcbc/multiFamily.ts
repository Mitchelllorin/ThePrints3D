/**
 * BC BUILDING CODE 2024 — the Part 3 rules a wood-frame multi-family job is
 * framed to. Every number here is quoted from the BC Building Code 2024,
 * Division B (BC government web version, revision 2), with its article, so a
 * framer can look it up. Nothing here is a rule of thumb.
 *
 * Structure (headers, beams, LVLs, hold-downs, stud packs under point loads)
 * on a Part 3 building is designed by the engineer under Part 4; the app draws
 * what the structural drawings call for and says so. These are the fire and
 * building-size rules that decide what the walls, floors and doors ARE.
 */

export const BCBC = 'BCBC 2024'

/** A rule with where it comes from. */
export interface CodeRule {
  text: string
  /** Article and sentence, e.g. "3.1.8.12.(1)(a)(i)". */
  ref: string
}

// ── Suites ───────────────────────────────────────────────────────────────────

/**
 * 3.3.4.2.(1): suites of residential occupancy are separated from each other
 * and the remainder of the building by a fire separation of not less than 1 h.
 * 3.3.4.2.(2): not less than 45 min where Subsection 3.2.2. lets the floor
 * assembly above (or below, with none above) be less than 1 h.
 */
export function suiteSeparationMinutes(floorRatingBelow1h = false): number {
  return floorRatingBelow1h ? 45 : 60
}

export const SUITE_SEPARATION: CodeRule = {
  text: 'Suites are separated from each other and from the rest of the building by a 1 h fire separation (45 min only where the floor above may be under 1 h).',
  ref: '3.3.4.2.(1), (2)',
}

/**
 * THE SUITE ENTRY DOOR — the door from a suite to the public corridor.
 *
 * 3.1.8.12.(1)(a)(i): a door assembly with a fire-protection rating of not less
 * than 20 min is permitted as the closure in a fire separation of not more
 * than 1 h between a public corridor and a suite. 3.1.8.12.(3): clearances not
 * more than 6 mm at the bottom and 3 mm at the sides and top. 3.1.8.13.(1):
 * every door in a fire separation has a self-closing device.
 */
export const SUITE_ENTRY_DOOR = {
  ratingMin: 20,
  selfClosing: true,
  maxGapBottomMm: 6,
  maxGapSidesTopMm: 3,
  rules: [
    { text: '20 min fire-protection rated door assembly, between a public corridor and a suite', ref: '3.1.8.12.(1)(a)(i)' },
    { text: 'Clearance not more than 6 mm at the bottom, 3 mm at the sides and top', ref: '3.1.8.12.(3)' },
    { text: 'Self-closing device', ref: '3.1.8.13.(1)' },
  ] as CodeRule[],
}

/**
 * THE PRESSED STEEL DOOR — every door off the parkade (Mitchell, 20 Dec 2026:
 * "in the parkade or anywhere from the parkade they use steel pressed doors,
 * 3-piece steel pressed doors").
 *
 * What it is, looked up: a commercial steel (hollow metal) door hung in a
 * pressed steel frame. The 3 pieces are the frame's: it is a knocked-down
 * frame that "comes in 3 pieces (strike jamb, hinge jamb and head)", 16 gauge,
 * set after the stud wall is boarded, wrapping it, held by compression anchors
 * in the jambs; rough opening the door plus 2" wide and 1" high (Trudoor,
 * commercial KD drywall frame). Knocked-down frames ship unassembled and are
 * put together as one unit before they go in; interior frames 16 or 18 gauge
 * (CSDMA, Steel Doors and Frames 08 11 13, 2025). Fire-rated doors and frames
 * are listed to CAN/ULC-S104 and carry a testing agency's label (same).
 *
 * The rating is the wall's: the separation round the parkade is 1.5 h
 * (3.3.5.6.(1)), and a closure in a 1.5 h separation is 1 h, in a 1 h one
 * 45 min (BCBC Table 3.1.8.4). Every door in a fire separation closes itself
 * (3.1.8.13.(1)) and a swing door in one latches (3.1.8.15.(1)).
 */
export const PRESSED_STEEL_DOOR = {
  frame: '3-piece knocked-down pressed steel frame (head, hinge jamb, strike jamb), 16 ga',
  roughOpeningAddIn: { w: 2, h: 1 },
  rules: [
    { text: 'Steel door in a 3-piece knocked-down pressed steel frame (head and two jambs), listed and labelled to CAN/ULC-S104', ref: '3.1.8.4.(1)' },
    { text: '1 h door in the 1.5 h wall round the parkade; 45 min in a 1 h wall', ref: 'Table 3.1.8.4' },
    { text: 'Self-closing device', ref: '3.1.8.13.(1)' },
    { text: 'Positive latching', ref: '3.1.8.15.(1)' },
  ] as CodeRule[],
}

// ── Building size: Group C, up to 6 storeys, sprinklered ─────────────────────

export interface MultiFamilyBuilding {
  storeys: number
  /** Floor of the first storey to the uppermost floor level, metres. */
  heightM: number
  /** Building area (the footprint), m². */
  buildingAreaM2: number
  sprinklered: boolean
}

/** 3.2.2.51.(1)(d): maximum building area by building height in storeys. */
export const GROUP_C_6_STOREY_MAX_AREA_M2: Record<number, number> = {
  1: 9000, 2: 4500, 3: 3000, 4: 2250, 5: 1800, 6: 1500,
}

export interface CodeFinding {
  ok: boolean
  text: string
  ref: string
}

/**
 * Can this residential building be wood frame under 3.2.2.51 (Group C, up to
 * 6 storeys, sprinklered)? Returns each condition with its result.
 */
export function checkGroupC6Storey(b: MultiFamilyBuilding): CodeFinding[] {
  const out: CodeFinding[] = []
  out.push({ ok: b.sprinklered, text: b.sprinklered ? 'Sprinklered throughout' : 'Must be sprinklered throughout', ref: '3.2.2.51.(1)(a)' })
  out.push({ ok: b.storeys <= 6, text: `${b.storeys} storeys (not more than 6)`, ref: '3.2.2.51.(1)(b)' })
  out.push({ ok: b.heightM <= 18, text: `${b.heightM.toFixed(1)} m first floor to top floor (not more than 18 m)`, ref: '3.2.2.51.(1)(c)' })
  const max = GROUP_C_6_STOREY_MAX_AREA_M2[Math.max(1, Math.min(6, Math.round(b.storeys)))]
  const areaOk = b.storeys <= 6 && b.buildingAreaM2 <= max
  out.push({ ok: areaOk, text: `Building area ${Math.round(b.buildingAreaM2)} m² (not more than ${max} m² at ${Math.min(6, b.storeys)} storeys)`, ref: '3.2.2.51.(1)(d)' })
  return out
}

/** 3.2.2.51.(2): what the assemblies must be once the building qualifies. */
export const GROUP_C_6_STOREY_ASSEMBLIES: CodeRule[] = [
  { text: 'Combustible (wood) or noncombustible construction, alone or combined', ref: '3.2.2.51.(2)' },
  { text: 'Floor assemblies are fire separations, 1 h', ref: '3.2.2.51.(2)(a)' },
  { text: 'Roof assembly 1 h', ref: '3.2.2.51.(2)(b)' },
  { text: 'Loadbearing walls, columns and arches rated not less than what they support', ref: '3.2.2.51.(2)(e)' },
  { text: 'Floors inside a two-storey suite: 1 h, need not be fire separations', ref: '3.2.2.51.(3)' },
  { text: 'A storage garage is permitted in the building below the fourth storey', ref: '3.2.2.51.(5)(b)' },
]

// ── The concrete podium (storage garage below, wood above) ───────────────────

/**
 * 3.2.1.2.(1): a basement used mainly as a storage garage may count as a
 * separate building when the floor and roof assemblies above it, and its
 * exterior walls above ground, are noncombustible fire separations of not less
 * than 2 h. 3.2.1.2.(2): unprotected openings in that exterior wall are allowed
 * if the garage is sprinklered and the floor above projects 2 m past the wall
 * (1 m if the storeys above must be noncombustible), or the walls above are
 * set back 2 m (1 m).
 */
export const PODIUM = {
  ratingH: 2,
  noncombustible: true,
  /** Projection or setback where the storeys above are wood. */
  combustibleAboveProjectionM: 2,
  noncombustibleAboveProjectionM: 1,
  rules: [
    { text: 'Slab and roof over the garage, and its exterior walls above grade: noncombustible (concrete), 2 h fire separation', ref: '3.2.1.2.(1)' },
    { text: 'Unprotected garage wall openings: garage sprinklered, and the slab above projects 2 m past the wall, or the wood walls above are set back 2 m', ref: '3.2.1.2.(2)' },
  ] as CodeRule[],
}

/** The podium projection needed over an unprotected garage opening, metres. */
export function podiumProjectionM(storeysAboveCombustible: boolean): number {
  return storeysAboveCombustible ? PODIUM.combustibleAboveProjectionM : PODIUM.noncombustibleAboveProjectionM
}
