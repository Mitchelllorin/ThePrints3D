/**
 * EXCAVATION — the dig a house stands in (Mitchell, 18 Dec 2026: "Also
 * excavations? For the houses").
 *
 * What gets dug depends on what the house stands on:
 *
 *   basement   — the whole footprint dug out to the underside of the footings,
 *                with room round the outside to form the walls, drain them and
 *                waterproof them.
 *   crawlspace — a trench to frost depth for the footings and the short walls
 *                on them, and the ground inside taken down so there is
 *                crawling room under the joists.
 *   slab       — slab on grade: only a trench round the outside for the strip
 *                footing and the short wall on it, to frost depth.
 *
 * A box that only gets a trench whatever the house is on (an attached garage
 * on its slab) is a `trench` box.
 *
 * Every figure below says where it came from. Code figures are the BC Building
 * Code Part 9 (read in the 2012 BCBC and the Vancouver bylaw copy of Part 9)
 * and the WorkSafeBC OHS Regulation Part 20. A figure marked TRADE is common
 * site practice, not a code number, and the job's drawings and engineer
 * overrule all of it.
 *
 * Pure: no React, no three. Everything is in metres, in the PLAN frame (x
 * across the sheet, z down it), with y up from the top of the ground floor
 * (y = 0, where the walls stand). The layer maps the plan frame to the world.
 */

export type DigKind = 'basement' | 'crawlspace' | 'slab' | 'none'
export type DigSides = 'sloped' | 'shored'
export type DigStage = 'open' | 'backfilled'

export const DIG_LABEL: Record<DigKind, string> = {
  basement: 'Full basement', crawlspace: 'Crawlspace', slab: 'Slab on grade', none: 'No dig',
}
export const SIDES_LABEL: Record<DigSides, string> = { sloped: 'Sloped back', shored: 'Shored' }
export const STAGE_LABEL: Record<DigStage, string> = { open: 'Dig open', backfilled: 'Backfilled' }

export const EXCAVATION = {
  /** Foundation walls stand at least 150 mm out of the finished ground: BCBC 9.15.4.6.(1). 200 mm drawn. */
  wallAboveGradeM: 0.2,
  wallAboveGradeRef: 'BCBC 9.15.4.6.(1): at least 150 mm above finished ground',
  /**
   * Footings at least 1.2 m under finished ground in clay or soil not clearly
   * known (Table 9.12.2.2). Rock and coarse, well-drained soil can go shallower,
   * and 9.12.2.2.(5) lets local experience set less: the building department
   * has the final say.
   */
  minDepthM: 1.2,
  minDepthRef: 'BCBC Table 9.12.2.2: 1.2 m in clay or soil not clearly known',
  /** Strip footing width under an outside wall, by floors it carries: Table 9.15.3.4. */
  footingWidthM: [0.25, 0.35, 0.45] as const,
  footingWidthRef: 'BCBC Table 9.15.3.4: 250, 350, 450 mm for 1, 2, 3 floors',
  /** Footing thickness: the greater of 100 mm and its projection past the wall, 9.15.3.8.(1). */
  footingMinThicknessM: 0.1,
  /**
   * Crawling room under the joists: 600 mm, the height BCBC 9.18.4.1.(1) asks
   * of an access way to anything in a crawlspace that needs servicing. The
   * ground inside is taken down to give it.
   */
  crawlRoomM: 0.6,
  /** Poured wall: 200 mm holds up to 2.3 m of ground with its top supported (20 MPa), Table 9.15.4.2.A. */
  wallThicknessM: 0.2,
  wallRef: 'BCBC Table 9.15.4.2.A: 200 mm wall, up to 2.3 m of ground',
  /** TRADE: an 8' poured basement wall, footing to sill. */
  basementWallM: 2.44,
  /**
   * TRADE: room outside the footing to set forms, lay the drain and
   * waterproof: 2 to 3 feet on every side is the usual. 2' drawn.
   */
  workingRoomM: 0.6,
  workingRoomRef: 'Working room: 2\' past the footing to set forms and lay the drain, the usual 2 to 3 feet (trade practice, not code)',
  /** Over 1.2 m deep a worker can't go in until the sides are sloped, benched or shored: WorkSafeBC OHS 20.81.(1). */
  sideTriggerM: 1.2,
  sidesRef: 'WorkSafeBC OHS 20.81: over 1.2 m deep, slope, bench or shore',
  /** Sloped no steeper than 3 horizontal to 4 vertical in hard, solid soil: WorkSafeBC Figure 20-1. */
  slopeHPerV: 0.75,
  slopeRef: 'WorkSafeBC Figure 20-1: 3 horizontal to 4 vertical in hard, solid soil',
  /** Shoring runs from no more than 0.6 m off the bottom to 0.3 m above the ground: WorkSafeBC 20.81.(5). */
  shoringAboveM: 0.3,
  shoringOffBottomM: 0.6,
  /** Drain tile at least 100 mm, on undisturbed soil, its top below the slab: BCBC 9.14.3.2, 9.14.3.3. */
  drainDiaM: 0.1,
  /** At least 150 mm of clean crushed stone over it: BCBC 9.14.3.3.(4). */
  stoneCoverM: 0.15,
  drainRef: 'BCBC 9.14.3: 100 mm drain tile under 150 mm of crushed stone',
  /** A basement slab at least 75 mm: BCBC 9.16.4.3.(1). */
  basementSlabM: 0.075,
  /** No boulders over 250 mm or debris in the backfill within 600 mm of the wall: BCBC 9.12.3.3.(1). */
  fillRef: 'BCBC 9.16.2.1: a drainage layer of granular fill under a floor on the ground',
  backfillRef: 'BCBC 9.12.3.3: no debris or boulders over 250 mm within 600 mm of the wall; graded away, 9.12.3.2',
} as const

/** The concrete slab a slab-on-grade house stands on (framingGeometry SLAB_T). */
const SLAB_ON_GRADE_T = 0.102
/** A shoring panel's thickness as drawn. */
const SHORING_T = 0.06

export interface DigBox {
  /** Outside faces of the walls the box stands for, plan metres. */
  x1: number; z1: number; x2: number; z2: number
  /** Dig the whole box out, or only a trench round it (a garage on its slab). */
  trench?: boolean
  /** Floors this box's outside walls carry, when not the house's (a garage: 1). */
  storeys?: number
}

export interface DigOpts {
  dig: Exclude<DigKind, 'none'>
  sides: DigSides
  /** Floors the outside walls carry: 1 for a bungalow, 2 for a two storey. */
  storeys: number
  /** How deep the ground floor's assembly is under y = 0 (joists and subfloor). */
  floorDepthM: number
  /** One grade round the whole house: set from the house's own box for the rest. */
  gradeY?: number
}

/** An axis-aligned block in the plan frame, y from y1 up to y2. */
export interface Block { x1: number; z1: number; x2: number; z2: number; y1: number; y2: number }

/** A rectangle at one height. */
export interface Ring { x1: number; z1: number; x2: number; z2: number; y: number }

/** A run of pipe, plan frame. */
export interface Pipe { ax: number; az: number; bx: number; bz: number; y: number; r: number }

export interface BoxDig {
  trench: boolean
  /** Finished ground level, y. */
  gradeY: number
  /** Underside of the footings, which is the bottom of the dig. */
  bottomY: number
  /** Depth from grade to the bottom of the dig. */
  depthM: number
  footingW: number
  footingT: number
  /**
   * The dig at its bottom and at grade. A trench has an inner pair too, whose
   * top is at grade round a slab and at the crawlspace's floor round a
   * crawlspace (the inside is dug down to it, see `crawlFloorY`).
   */
  outerBottom: Ring
  outerTop: Ring
  innerBottom?: Ring
  innerTop?: Ring
  /** A crawlspace's floor, the ground inside its walls. */
  crawlFloorY?: number
  /**
   * Under a slab on grade: granular fill from grade up to the slab's
   * underside, the drainage layer BCBC 9.16.2.1 asks for under a floor on
   * the ground. Placed once the trench is backfilled.
   */
  fill?: Block
  /** Whether the sides lean back (sloped and deeper than the trigger). */
  sloped: boolean
  /** Shoring panels stand on the sides when shored and deeper than the trigger. */
  shored: boolean
  shoring: Block[]
  footings: Block[]
  walls: Block[]
  /** The crushed stone round the drain, and the drain in it. */
  stone: Block[]
  drains: Pipe[]
  /** A basement's slab, inside the walls. */
  slab?: Block
  /** Bank cubic metres dug out, and put back against the walls. */
  digM3: number
  backfillM3: number
}

function grow(r: { x1: number; z1: number; x2: number; z2: number }, d: number) {
  return { x1: r.x1 - d, z1: r.z1 - d, x2: r.x2 + d, z2: r.z2 + d }
}

/** Four blocks round a rectangle: a band `w` wide, `out` past the edge at its outer side. */
function band(r: { x1: number; z1: number; x2: number; z2: number }, outer: number, w: number, y1: number, y2: number): Block[] {
  const o = grow(r, outer), i = grow(r, outer - w)
  if (i.x2 <= i.x1 || i.z2 <= i.z1) return [{ ...o, y1, y2 }]
  return [
    { x1: o.x1, z1: o.z1, x2: o.x2, z2: i.z1, y1, y2 },  // front
    { x1: o.x1, z1: i.z2, x2: o.x2, z2: o.z2, y1, y2 },  // back
    { x1: o.x1, z1: i.z1, x2: i.x1, z2: i.z2, y1, y2 },  // one side
    { x1: i.x2, z1: i.z1, x2: o.x2, z2: i.z2, y1, y2 },  // the other
  ]
}

const area = (r: { x1: number; z1: number; x2: number; z2: number }) => Math.max(0, r.x2 - r.x1) * Math.max(0, r.z2 - r.z1)

/**
 * Volume of a pit with a rectangular bottom and top (the prismoidal formula,
 * exact for straight sloped sides): h/6 (A_bottom + 4 A_middle + A_top).
 */
function pitM3(bottom: Ring, top: Ring): number {
  const h = top.y - bottom.y
  const mid = { x1: (bottom.x1 + top.x1) / 2, z1: (bottom.z1 + top.z1) / 2, x2: (bottom.x2 + top.x2) / 2, z2: (bottom.z2 + top.z2) / 2 }
  return (h / 6) * (area(bottom) + 4 * area(mid) + area(top))
}

/** The dig for one box of the house. */
export function digBox(box: DigBox, opts: DigOpts): BoxDig {
  const E = EXCAVATION
  const trench = !!box.trench || opts.dig === 'slab' || opts.dig === 'crawlspace'
  const crawl = opts.dig === 'crawlspace' && !box.trench
  const storeys = Math.max(1, Math.min(3, Math.round(box.storeys ?? opts.storeys)))
  const footingW = E.footingWidthM[storeys - 1]
  const wallT = E.wallThicknessM
  const proj = (footingW - wallT) / 2
  const footingT = Math.max(E.footingMinThicknessM, proj)

  // The wall's top: under the floor assembly, or under a slab on grade.
  const onSlab = !!box.trench || opts.dig === 'slab'
  const wallTop = onSlab ? -SLAB_ON_GRADE_T : -opts.floorDepthM
  const gradeY = opts.gradeY ?? wallTop - E.wallAboveGradeM
  const footingTop = opts.dig === 'basement' && !box.trench
    ? wallTop - E.basementWallM
    : gradeY - E.minDepthM + footingT
  const bottomY = footingTop - footingT
  const depthM = gradeY - bottomY

  // Out past the footing by the working room, then back at the slope.
  const footOut = proj
  const sloped = opts.sides === 'sloped' && depthM > E.sideTriggerM
  const shored = opts.sides === 'shored' && depthM > E.sideTriggerM
  const run = sloped ? E.slopeHPerV * depthM : 0
  const ob = grow(box, footOut + E.workingRoomM)
  const outerBottom: Ring = { ...ob, y: bottomY }
  const outerTop: Ring = { ...grow(ob, run), y: gradeY }

  // A crawlspace's ground is taken down to leave the crawling room under the
  // joists; never below the footings' tops.
  const crawlFloorY = crawl ? Math.max(footingTop, Math.min(gradeY, wallTop - E.crawlRoomM)) : undefined
  let innerBottom: Ring | undefined, innerTop: Ring | undefined
  if (trench) {
    // A trench round the box: the inner bank stands the working room inside
    // the footing, leaning in the same way, never past the middle.
    const innerTopY = crawlFloorY ?? gradeY
    const innerRun = sloped ? E.slopeHPerV * (innerTopY - bottomY) : 0
    const inset = footOut + wallT + footOut + E.workingRoomM
    const ib = grow(box, -inset)
    if (ib.x2 - ib.x1 > 2 * innerRun + 0.2 && ib.z2 - ib.z1 > 2 * innerRun + 0.2) {
      innerBottom = { ...ib, y: bottomY }
      innerTop = { ...grow(ib, -innerRun), y: innerTopY }
    }
  }

  // Shoring: panels on the dig's faces, from 0.6 m off the bottom to 0.3 m
  // over the ground (WorkSafeBC 20.81.(5)).
  const shoring = shored
    ? band(ob, 0, SHORING_T, bottomY + E.shoringOffBottomM, gradeY + E.shoringAboveM)
    : []
  const footings = band(box, footOut, footingW, bottomY, footingTop)
  const walls = band(box, 0, wallT, footingTop, wallTop)
  // The drain beside the footing, on the dig's floor, under its stone.
  const d = E.drainDiaM
  const stoneW = d + E.stoneCoverM
  const stone = band(box, footOut + stoneW, stoneW, bottomY, bottomY + d + E.stoneCoverM)
  const c = grow(box, footOut + d / 2 + 0.02)
  const py = bottomY + d / 2
  const r = d / 2
  const drains: Pipe[] = [
    { ax: c.x1, az: c.z1, bx: c.x2, bz: c.z1, y: py, r },
    { ax: c.x2, az: c.z1, bx: c.x2, bz: c.z2, y: py, r },
    { ax: c.x2, az: c.z2, bx: c.x1, bz: c.z2, y: py, r },
    { ax: c.x1, az: c.z2, bx: c.x1, bz: c.z1, y: py, r },
  ]
  const inside = grow(box, -wallT)
  const fill = onSlab ? { ...inside, y1: Math.min(gradeY, wallTop - 0.1), y2: wallTop } : undefined
  const slab = opts.dig === 'basement' && !box.trench
    ? { ...inside, y1: footingTop, y2: footingTop + E.basementSlabM }
    : undefined

  let digM3 = pitM3(outerBottom, outerTop)
  if (innerBottom && innerTop) digM3 -= pitM3(innerBottom, innerTop)
  // Back against the walls: the dig, less what stands in it below grade (the
  // walls and footings, and the space inside the walls that stays open: a
  // basement, or a crawlspace down to its floor).
  const concrete = (area(box) - area(inside)) * (gradeY - footingTop) + (area(grow(box, footOut)) - area(grow(box, footOut - footingW))) * footingT
  const open = !trench ? area(inside) * (gradeY - footingTop) : crawlFloorY !== undefined ? area(inside) * (gradeY - crawlFloorY) : 0
  const inWalls = concrete + open
  const backfillM3 = Math.max(0, digM3 - inWalls)

  return {
    trench, gradeY, bottomY, depthM, footingW, footingT,
    outerBottom, outerTop, innerBottom, innerTop, crawlFloorY, sloped, shored, shoring,
    footings, walls, stone, drains, slab, fill, digM3, backfillM3,
  }
}

export interface HouseDig {
  boxes: BoxDig[]
  /** The deepest dig, for the readout. */
  depthM: number
  digM3: number
  backfillM3: number
}

/** The dig for every box of the house. */
export function houseDig(boxes: DigBox[], opts: DigOpts): HouseDig {
  // The house's own box sets the grade; a garage beside it shares it.
  const main = boxes.reduce((best, b, i) => (!b.trench && area(b) > area(boxes[best]) ? i : best), 0)
  const first = boxes.length ? digBox(boxes[main], opts) : null
  const out = boxes.map((b, i) => (i === main ? first! : digBox(b, { ...opts, gradeY: opts.gradeY ?? first!.gradeY })))
  return {
    boxes: out,
    depthM: out.reduce((m, b) => Math.max(m, b.depthM), 0),
    digM3: out.reduce((s, b) => s + b.digM3, 0),
    backfillM3: out.reduce((s, b) => s + b.backfillM3, 0),
  }
}

/** Plain lines on how it is dug, each with where it came from. */
export function digNotes(dig: Exclude<DigKind, 'none'>, sides: DigSides, depthM: number): string[] {
  const E = EXCAVATION
  const notes = [
    dig === 'basement'
      ? `Footings under an 8' poured wall (trade practice), below the depth of ${E.minDepthRef}.`
      : `Footings at frost depth: ${E.minDepthRef}.`,
    ...(dig === 'crawlspace' ? ['Ground inside taken down for 600 mm of crawling room under the joists, the access way height of BCBC 9.18.4.1.'] : []),
    ...(dig === 'slab' ? [`${E.fillRef}.`] : []),
    `${E.footingWidthRef}.`,
    `${E.wallAboveGradeRef}.`,
    `${E.drainRef}.`,
    `${E.backfillRef}.`,
  ]
  if (depthM > E.sideTriggerM) {
    notes.splice(1, 0, sides === 'sloped' ? `Sides: ${E.slopeRef}.` : `Sides: ${E.sidesRef}; shoring from 0.6 m off the bottom to 0.3 m above the ground, 20.81.(5).`)
  }
  return notes
}

/** A floor area on the sheet, as the store keeps it (pixels). */
export interface SheetArea { x1: number; y1: number; x2: number; y2: number; level?: number; elementType?: string }

/**
 * The boxes to dig, from the ground floor's areas on the sheet: `mPerPx` turns
 * sheet pixels into plan metres. The biggest area is the house. A concrete
 * slab beside it (an attached garage) gets a footing trench round it, and
 * carries one floor, unless the whole house is on a slab.
 */
export function digBoxesFromAreas(areas: SheetArea[], mPerPx: number, dig: Exclude<DigKind, 'none'>, isFloor: (a: SheetArea) => boolean = () => true): DigBox[] {
  const ground = areas.filter((a) => (a.level ?? 0) === 0 && isFloor(a))
  if (!ground.length || !(mPerPx > 0)) return []
  const rects = ground.map((a) => ({
    x1: Math.min(a.x1, a.x2) * mPerPx, z1: Math.min(a.y1, a.y2) * mPerPx,
    x2: Math.max(a.x1, a.x2) * mPerPx, z2: Math.max(a.y1, a.y2) * mPerPx,
    slab: /slab/i.test(a.elementType ?? ''),
  }))
  const main = rects.reduce((best, r, i) => (area(r) > area(rects[best]) ? i : best), 0)
  return rects
    .filter((r) => area(r) > 1)
    .map((r) => {
      const i = rects.indexOf(r)
      const trench = dig !== 'slab' && i !== main && r.slab
      return { x1: r.x1, z1: r.z1, x2: r.x2, z2: r.z2, ...(trench ? { trench: true, storeys: 1 } : {}) }
    })
}

/** How many floors the house's outside walls carry: the ground floor and each level over it. */
export function storeysFromAreas(areas: SheetArea[], isFloor: (a: SheetArea) => boolean = () => true): number {
  const levels = new Set(areas.filter((a) => (a.level ?? 0) >= 0 && isFloor(a)).map((a) => a.level ?? 0))
  return Math.max(1, Math.min(3, levels.size))
}
