/**
 * DESCRIBE IT — WHAT GOES INSIDE A SUITE.
 *
 * Mitchell, 14 Dec 2026: "everything that goes into one of those buildings ...
 * what's normally on a prints, like they normally lay out the toilet and the
 * bathtub and stuff like that, where that goes in the unit ... the party
 * walls, the interior walls in the suite, the passage doors, the suite entry
 * doors, the patio doors, the balconies, it's all got to be in there, so that
 * we can pull it apart and layer it out and in."
 *
 * A one-bed rental suite on a wood-frame mid-rise's architectural plan shows
 * the same things every time. The party walls, the corridor wall with the
 * rated entry door, the bedroom and the bath were already laid out by
 * apartmentPlan; this adds the rest of the sheet:
 *
 *   - The KITCHEN as a straight run on a party wall (back to back with the
 *     neighbour's bath, so the wet wall is shared): fridge, a counter with the
 *     sink, the dishwasher beside the sink, the range, a short counter past
 *     it; wall cabinets over the counters and the dishwasher, a hood over the
 *     range. Base cabinets, countertop and uppers all stop on one line at a
 *     short framed stub wall off the party wall, about 2', which separates
 *     the kitchen from the living room.
 *   - The BATH as an 8 x 8 with a 60 x 30 alcove tub across the corridor end,
 *     the toilet on the party wall (15" to its centre from anything beside it,
 *     21" clear in front), the vanity on the partition clear of the door.
 *   - A LAUNDRY closet by the entry with one stacked washer and dryer and
 *     a 30" bifold.
 *   - A reach-in CLOSET in the bedroom, 2' deep and 6' long, with a 4' bifold.
 *   - The living room's outside wall gets a 6' PATIO SLIDER in place of the
 *     window, and a 6' deep BALCONY outside it (none at grade).
 *
 * Everything is worked out in the suite's own frame and handed back for the
 * planner to turn and place, so the bar and the L, U and T wings share it:
 *
 *   u: along the corridor, 0 at the bedroom-side party wall, `widthMm` at the
 *      bath-side party wall.
 *   v: from the outside of the building (0) to the corridor wall's centreline
 *      (`depthMm`). The outside wall's centreline is at `shellHalfMm`.
 *
 * Every fixture sits with its back to a wall and says which way its front
 * faces, so the store can turn it whichever way the suite is turned. Pure: no
 * React, no store.
 */

const FT = 304.8
const IN = 25.4

/** Which way a fixture's front faces, in the suite frame. */
export type Facing = 'u+' | 'u-' | 'v+' | 'v-'

export interface FitOutFixture {
  /** Catalog type (data/objectCatalog). */
  type: string
  /** What the suite calls it: "toilet", "kitchen sink". */
  name: string
  /** Centre, suite frame, mm. */
  u: number
  v: number
  /** Along the wall it backs on, and out from it, mm. */
  wMm: number
  dMm: number
  /** Height, mm; left out, the catalog's. */
  hMm?: number
  facing: Facing
}

export interface FitOutWall { u1: number; v1: number; u2: number; v2: number }

export interface FitOutDoor {
  name: string
  u: number
  v: number
  /** The suite-frame axis its wall runs along. */
  along: 'u' | 'v'
  wMm: number
  hMm: number
  subtype: string
  /** A point in the room it opens into. */
  into?: { u: number; v: number }
  exterior?: boolean
}

export interface SuiteFitOut {
  walls: FitOutWall[]
  doors: FitOutDoor[]
  fixtures: FitOutFixture[]
}

export interface SuiteFrame {
  /** Party wall to party wall, centrelines, mm. */
  widthMm: number
  /** Outside edge of the building to the corridor wall's centreline, mm. */
  depthMm: number
  /** Half the outside wall: its centreline is this far in from v = 0. */
  shellHalfMm: number
  /**
   * The bedroom: this wide from u = 0 and this deep from the shell's
   * centreline. 0 wide for a studio: no bedroom, the living room runs the
   * whole outside wall.
   */
  bedWMm: number
  bedDMm: number
  /**
   * A second bedroom, for a two-bed: this wide back from u = widthMm, as deep
   * as the first, on the outside wall. Left out, a one-bed.
   */
  bed2WMm?: number
  /** The bath: this wide back from u = widthMm, this deep back from the corridor wall. */
  bathWMm: number
  bathDMm: number
  /** A fixture's back off an inside wall's centreline. Left out, off a 2x4 partition. */
  offPartMm?: number
  /** The entry door's centre, u. */
  entryU: number
  entryWMm: number
}

/** Back of a fixture off a wall's centreline: half a 2x6 rated wall and its board, plus a hair. */
const OFF_RATED = 4 * IN
/** Off a 2x4 partition's centreline. */
const OFF_PART = 3 * IN

/** The same, for an inside wall of any thickness: half of it, its board and a hair. */
export function offPartitionMm(thicknessMm: number | undefined): number {
  return Math.max(OFF_PART, (thicknessMm ?? 0) / 2 + 0.75 * IN)
}

/** The sizes the plan uses, in mm (W along the wall, D out from it, H). */
export const FIT = {
  fridge: { w: 30 * IN, d: 30 * IN, h: 68 * IN },
  counter: { d: 25 * IN, h: 36 * IN },
  sink: { w: 30 * IN, d: 21 * IN },
  dishwasher: { w: 24 * IN, d: 24 * IN, h: 34 * IN },
  range: { w: 30 * IN, d: 26 * IN, h: 36 * IN },
  hood: { w: 30 * IN, d: 18 * IN },
  upper: { d: 12 * IN, h: 30 * IN },
  /** The short counter past the range, at the end of the run. */
  endCounterW: 15 * IN,
  /** How far the kitchen's stub wall runs past the countertop's front edge. */
  stubPastCounter: 1 * IN,
  /** The least clear space left between the stub wall and a bedroom wall past it. */
  stubMinNiche: 18 * IN,
  tub: { w: 60 * IN, d: 30 * IN },
  toilet: { w: 16 * IN, d: 28 * IN },
  vanity: { w: 30 * IN, d: 21 * IN },
  /** A condo's laundry is a 24" washer with the dryer stacked on it. */
  stacker: { w: 24 * IN, d: 26 * IN, h: 72 * IN },
  closetDepth: 24 * IN,
  closetLen: 6 * FT,
  laundryW: 36 * IN,
  laundryD: 32 * IN,
  bifold: { w: 48 * IN, h: 80 * IN },
  patio: { w: 72 * IN, h: 80 * IN },
  /** How far the balcony comes out, and how much shorter than the living room's wall it is. */
  balconyDepthMm: 6 * FT,
} as const

/** The patio door's centre on the outside wall, and the balcony's run along it. */
export function patioOf(f: Pick<SuiteFrame, 'widthMm' | 'bedWMm' | 'bed2WMm'>): { u: number; balconyU1: number; balconyU2: number } {
  const living1 = f.bedWMm, living2 = f.widthMm - (f.bed2WMm ?? 0)
  const u = (living1 + living2) / 2
  // A foot in from each end of the living room's wall: clear of the party wall
  // and the bedroom, so the balcony does not run past the suite.
  const half = Math.max(FIT.patio.w / 2 + 6 * IN, (living2 - living1) / 2 - 1 * FT)
  return { u, balconyU1: u - half, balconyU2: u + half }
}

/** The rest of a suite's plan: kitchen, bath fixtures, closets, laundry. */
export function suiteFitOut(f: SuiteFrame): SuiteFitOut {
  const walls: FitOutWall[] = []
  const doors: FitOutDoor[] = []
  const fixtures: FitOutFixture[] = []
  const W = f.widthMm, D = f.depthMm
  const offPart = f.offPartMm ?? OFF_PART
  const fx = (type: string, name: string, u: number, v: number, wMm: number, dMm: number, facing: Facing, hMm?: number) =>
    fixtures.push({ type, name, u, v, wMm, dMm, facing, ...(hMm ? { hMm } : {}) })

  // ── The kitchen: a straight run on the bedroom-side party wall (u = 0),
  // from the corridor end toward the outside. ──
  let kitchenEndV: number
  {
    const back = OFF_RATED
    let v = D - OFF_RATED                       // the run starts at the corridor wall's face
    const put = (type: string, name: string, len: number, depth: number, h?: number) => {
      const c = v - len / 2
      fx(type, name, back + depth / 2, c, len, depth, 'u+', h)
      v -= len
      return c
    }
    put('refrigerator', 'fridge', FIT.fridge.w, FIT.fridge.d, FIT.fridge.h)
    const sinkLen = 36 * IN
    const sinkV = put('kitchen-counter', 'sink counter', sinkLen, FIT.counter.d, FIT.counter.h)
    fx('kitchen-sink', 'kitchen sink', back + FIT.sink.d / 2 + 2 * IN, sinkV, FIT.sink.w, FIT.sink.d, 'u+')
    fx('upper-cabinet', 'upper cabinet', back + FIT.upper.d / 2, sinkV, sinkLen, FIT.upper.d, 'u+', FIT.upper.h)
    const dwV = put('dishwasher', 'dishwasher', FIT.dishwasher.w, FIT.dishwasher.d, FIT.dishwasher.h)
    fx('upper-cabinet', 'upper cabinet', back + FIT.upper.d / 2, dwV, FIT.dishwasher.w, FIT.upper.d, 'u+', FIT.upper.h)
    const rangeV = put('stove', 'range', FIT.range.w, FIT.range.d, FIT.range.h)
    fx('range-hood', 'range hood', back + FIT.hood.d / 2, rangeV, FIT.hood.w, FIT.hood.d, 'u+')
    const endV = put('kitchen-counter', 'counter', FIT.endCounterW, FIT.counter.d, FIT.counter.h)
    // The uppers run to the same line as the counter, so the whole kitchen
    // stops on one line at the stub wall (Mitchell, 15 Dec 2026).
    fx('upper-cabinet', 'upper cabinet', back + FIT.upper.d / 2, endV, FIT.endCounterW, FIT.upper.d, 'u+', FIT.upper.h)
    kitchenEndV = v
  }

  // ── The kitchen's stub wall: where the counter and cabinets end, a short
  // framed and drywalled wall comes off the party wall and separates the
  // kitchen from the living room (Mitchell, 15 Dec 2026: "usually a framed and
  // drywalled ... 2 ft wall that comes out from the party wall"). It runs out
  // past the counter's front, so the countertop dies into it. In a one-bed the
  // bedroom wall is a couple of feet past it, which leaves a niche between the
  // two; it is left out only where that niche would be too tight to finish. ──
  {
    const stubV = kitchenEndV - offPart           // its kitchen face on the counter's end
    const clearOf = f.bedWMm > 0 ? f.shellHalfMm + f.bedDMm : f.shellHalfMm
    if (stubV - clearOf - 2 * offPart >= FIT.stubMinNiche) {
      walls.push({ u1: 0, v1: stubV, u2: OFF_RATED + FIT.counter.d + FIT.stubPastCounter, v2: stubV })
    }
  }

  // ── The bath, an 8 x 8 against the corridor wall on the far party wall. ──
  {
    const bu1 = W - f.bathWMm                    // the bath's partition
    const bv1 = D - f.bathDMm                    // its wall across the suite (the door's)
    const uEnd = W - OFF_RATED                   // the party wall's face
    const vEnd = D - OFF_RATED                   // the corridor wall's face
    // Tub across the corridor end, tight to the party wall.
    fx('bathtub', 'bathtub', uEnd - FIT.tub.w / 2, vEnd - FIT.tub.d / 2, FIT.tub.w, FIT.tub.d, 'v-')
    // Toilet on the party wall, between the door's wall and the tub, 15" to
    // its centre clear of the tub's front.
    const tubFront = vEnd - FIT.tub.d
    const toiletV = Math.min(tubFront - 15 * IN, bv1 + offPart + (tubFront - bv1 - offPart) / 2)
    fx('toilet', 'toilet', uEnd - FIT.toilet.d / 2, toiletV, FIT.toilet.w, FIT.toilet.d, 'u-')
    // Vanity on the partition, past where the door swings.
    const vanityV = Math.min(tubFront - FIT.vanity.w / 2 - 2 * IN, bv1 + 28 * IN + 6 * IN + FIT.vanity.w / 2)
    fx('bathroom-sink', 'vanity', bu1 + offPart + FIT.vanity.d / 2, vanityV, FIT.vanity.w, FIT.vanity.d, 'u+')
  }

  // ── The laundry closet on the corridor wall, beside the entry. ──
  {
    const u2 = f.entryU - f.entryWMm / 2 - 6 * IN
    const u1 = u2 - FIT.laundryW
    const v1 = D - FIT.laundryD
    if (u1 > FIT.fridge.d + 3 * FT) {
      walls.push({ u1, v1, u2, v2: v1 }, { u1, v1, u2: u1, v2: D }, { u1: u2, v1, u2, v2: D })
      const cu = (u1 + u2) / 2
      doors.push({ name: 'laundry closet', u: cu, v: v1, along: 'u', wMm: FIT.laundryW - 6 * IN, hMm: FIT.bifold.h, subtype: 'Bifold', into: { u: cu, v: v1 - 2 * FT } })
      // One stacked washer and dryer: condos use stackers, not a pair side by side.
      fx('stacked-washer-dryer', 'stacked washer/dryer', cu, D - OFF_RATED - FIT.stacker.d / 2, FIT.stacker.w, FIT.stacker.d, 'v-', FIT.stacker.h)
    }
  }

  // ── A reach-in closet in the bedroom, on its wall across the suite. ──
  {
    const bedWall = f.shellHalfMm + f.bedDMm
    const v1 = bedWall - FIT.closetDepth
    const u2 = Math.min(FIT.closetLen, f.bedWMm - 4 * FT)
    if (u2 > 3 * FT) {
      walls.push({ u1: 0, v1, u2, v2: v1 }, { u1: u2, v1, u2, v2: bedWall })
      doors.push({ name: 'bedroom closet', u: u2 / 2, v: v1, along: 'u', wMm: Math.min(FIT.bifold.w, u2 - 12 * IN), hMm: FIT.bifold.h, subtype: 'Bifold', into: { u: u2 / 2, v: v1 - 2 * FT } })
    }
  }

  // ── A two-bed's second bedroom closet: the first one's mirror image, on
  // its wall across the suite, at the far party wall. ──
  if (f.bed2WMm) {
    const bedWall = f.shellHalfMm + f.bedDMm
    const v1 = bedWall - FIT.closetDepth
    const len = Math.min(FIT.closetLen, f.bed2WMm - 4 * FT)
    if (len > 3 * FT) {
      const u1 = W - len
      walls.push({ u1, v1, u2: W, v2: v1 }, { u1, v1, u2: u1, v2: bedWall })
      doors.push({ name: 'bedroom 2 closet', u: (u1 + W) / 2, v: v1, along: 'u', wMm: Math.min(FIT.bifold.w, len - 12 * IN), hMm: FIT.bifold.h, subtype: 'Bifold', into: { u: (u1 + W) / 2, v: v1 - 2 * FT } })
    }
  }

  fixtures.push(...suiteCeiling(f, kitchenEndV))
  return { walls, doors, fixtures }
}

/**
 * WHAT HANGS FROM A SUITE'S CEILING: its bulkheads and its sprinkler heads.
 *
 * Mitchell, 14 Dec 2026: "pick a floor pick a sweet and look at something like
 * say even a bulkhead or sprinkler head in that suite when we can do that then
 * we'll be completely and fully useful".
 *
 * BULKHEADS, where a rental suite's reflected ceiling plan puts them:
 *   - over the kitchen's upper cabinets, the run's full length, 14" deep (the
 *     12" uppers and 2" past them), 12" down;
 *   - along the corridor wall inside the suite, the duct run: the ventilation
 *     ducts and the sprinkler branch come in from the corridor ceiling there
 *     and feed the suite. 24" wide, 12" down, from the kitchen bulkhead to the
 *     bath.
 *
 * SPRINKLER HEADS, residential pendents to NFPA 13R: a listed residential
 * head covers up to 16' x 16', so each room gets a head for every 16' or part
 * of it each way, centred in its share of the room (never more than 8' from a
 * wall, well over 4" off one). Heads stay 8' apart or more. A closet under
 * 24 sq ft and a bathroom under 55 sq ft can go without; this bath is 8' x 8'
 * (64 sq ft), so it gets one.
 */
export const CEILING = {
  bulkheadDropMm: 12 * IN,
  kitchenBulkheadDMm: 14 * IN,
  ductBulkheadDMm: 24 * IN,
  headCoverMm: 16 * FT,
  headMinApartMm: 8 * FT,
  headMinOffWallMm: 4 * IN,
  bathExemptSqFt: 55,
} as const

interface Rect { name: string; u1: number; v1: number; u2: number; v2: number }

/** Heads for a room: one per 16' (or part) each way, centred in each share. */
export function headsFor(r: Rect, cover: number = CEILING.headCoverMm): Array<{ u: number; v: number }> {
  const w = r.u2 - r.u1, d = r.v2 - r.v1
  if (w <= 0 || d <= 0) return []
  const nu = Math.max(1, Math.ceil(w / cover)), nv = Math.max(1, Math.ceil(d / cover))
  const out: Array<{ u: number; v: number }> = []
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    out.push({ u: r.u1 + (w * (i + 0.5)) / nu, v: r.v1 + (d * (j + 0.5)) / nv })
  }
  return out
}

export function suiteCeiling(f: SuiteFrame, kitchenEndV: number): FitOutFixture[] {
  const out: FitOutFixture[] = []
  const W = f.widthMm, D = f.depthMm
  const drop = CEILING.bulkheadDropMm
  // Over the kitchen's uppers, along the bedroom-side party wall.
  const kd = CEILING.kitchenBulkheadDMm
  const kTop = D - OFF_RATED
  if (kTop - kitchenEndV > 1 * FT) {
    out.push({ type: 'bulkhead', name: 'kitchen bulkhead', u: OFF_RATED + kd / 2, v: (kTop + kitchenEndV) / 2, wMm: kTop - kitchenEndV, dMm: kd, hMm: drop, facing: 'u+' })
  }
  // The duct run along the corridor wall, from the kitchen bulkhead to the bath.
  const dd = CEILING.ductBulkheadDMm
  const du1 = OFF_RATED + kd, du2 = W - f.bathWMm - (f.offPartMm ?? OFF_PART)
  if (du2 - du1 > 2 * FT) {
    out.push({ type: 'bulkhead', name: 'duct bulkhead', u: (du1 + du2) / 2, v: D - OFF_RATED - dd / 2, wMm: du2 - du1, dMm: dd, hMm: drop, facing: 'v-' })
  }

  // The rooms, by the plan's own lines: the bedroom by the outside wall at
  // u = 0, the living room beside it, the kitchen and entry behind them, the
  // bath in the corridor corner. Closets and the laundry closet are under
  // 24 sq ft and go without.
  const sh = f.shellHalfMm
  const bedV2 = sh + f.bedDMm
  const bed2 = f.bed2WMm ?? 0
  const rooms: Rect[] = [
    // A studio has no bedroom: its living room runs the whole outside wall.
    ...(f.bedWMm > 0 ? [{ name: 'bedroom', u1: 0, v1: sh, u2: f.bedWMm, v2: bedV2 - (f.bedWMm > 4 * FT + 3 * FT ? FIT.closetDepth : 0) }] : []),
    ...(bed2 > 0 ? [{ name: 'bedroom 2', u1: W - bed2, v1: sh, u2: W, v2: bedV2 - (bed2 > 4 * FT + 3 * FT ? FIT.closetDepth : 0) }] : []),
    { name: 'living room', u1: f.bedWMm, v1: sh, u2: W - bed2, v2: Math.max(bedV2, D - f.bathDMm) },
    { name: 'kitchen', u1: 0, v1: bedV2, u2: W - f.bathWMm, v2: D - dd },
  ]
  const bathSqFt = (f.bathWMm * f.bathDMm) / (FT * FT)
  if (bathSqFt > CEILING.bathExemptSqFt) rooms.push({ name: 'bathroom', u1: W - f.bathWMm, v1: D - f.bathDMm, u2: W, v2: D })
  const placed: Array<{ u: number; v: number }> = []
  for (const r of rooms) {
    for (const h of headsFor(r)) {
      if (placed.some((p) => Math.hypot(p.u - h.u, p.v - h.v) < CEILING.headMinApartMm)) continue
      placed.push(h)
      out.push({ type: 'sprinkler-head', name: `${r.name} sprinkler head`, u: h.u, v: h.v, wMm: 70, dMm: 70, hMm: 60, facing: 'v+' })
    }
  }
  return out
}
