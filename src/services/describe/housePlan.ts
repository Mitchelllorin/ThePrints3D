/**
 * DESCRIBE IT — A HOUSE, NOT A BOX.
 *
 * "Two storey, three bedroom house with a garage" used to come out as one
 * storey of four outside walls and a roof: no rooms, no doors, no windows,
 * because the words only ever reached a footprint. A framer hearing that
 * sentence already knows most of the house — a garage door on the front, a
 * door from the garage into a mudroom, the stairs by the entry, the bedrooms
 * and the bath upstairs over the kitchen plumbing, an egress window in every
 * bedroom. This module is that knowledge, written down.
 *
 * It lays out a plain, buildable starting plan from a short program (storeys,
 * bedrooms, garage) using ordinary residential sizes, and returns walls,
 * doors, windows and the stairs as data. It never builds anything itself, and
 * the user confirms the layout before it goes up; everything it places is an
 * ordinary wall or opening they can move or delete.
 *
 * THE PLAN (front of the house at the top of the sheet, y = 0):
 *
 *   Every storey is two rows of rooms either side of a 4 ft hall that runs
 *   across the house: the double-loaded hall every builder's plan book has.
 *   Each room touches the hall, so each gets a door, and each touches an
 *   outside wall, so each gets a window.
 *
 *   Two storeys
 *     main  front: stairs | foyer (front door) | living
 *           back:  mudroom/laundry (door to garage) | powder | kitchen/dining
 *     upper front: stairwell | bedrooms
 *           back:  bath (over the powder room) | bedrooms | primary + ensuite
 *
 *   One storey (ranch)
 *     living side  front: living (front door)   back: laundry | kitchen/dining
 *     bedroom side front: bedrooms              back: bath | bedrooms | primary
 *
 *   The garage is a wing on one side, set back 2' from the front, one storey, with a
 *   firewall where it meets the house.
 *
 * Coordinates are millimetres with the MAIN box's outside top-left corner at
 * the origin. Walls are centrelines; openings sit on a wall centreline.
 *
 * Pure: no React, no store.
 */
import type { FootprintBox } from '../footprint'

const FT = 304.8
const IN = 25.4

export type GarageSide = 'left' | 'right'

export interface HouseProgram {
  storeys: 1 | 2
  bedrooms: number
  /** 0 is no garage. */
  garageCars: 0 | 1 | 2 | 3
  /** As you stand facing the front of the house. */
  garageSide: GarageSide
  /** Main house box, outside to outside. Left out, it is sized from the bedrooms. */
  footprint?: { widthMm: number; depthMm: number }
  /** Outside wall thickness, so inside walls end on the shell's centreline. */
  shellThicknessMm: number
  /**
   * How far the garage front sits back from the house front, mm. Left out, 2'
   * (GARAGE_SETBACK_MM): a garage stepped back reads as part of the house
   * rather than a box stuck on the side, and its roof clears the house's rake.
   * 0 is flush.
   */
  garageSetbackMm?: number
  /**
   * Which wall is the front: the long side (the plan-book default) or the
   * narrow end (a narrow lot, a Vancouver Special). Only read when the size
   * is worked out here; a footprint given says it already, front wall first.
   */
  frontWall?: FrontWall
  /** What marks the front door from outside. Left out, a covered porch. */
  entry?: EntryKind
}

export type FrontWall = 'long' | 'narrow'
/**
 * WHAT SAYS "FRONT DOOR" FROM THE STREET.
 *
 * Mitchell, 16 Dec 2026: a described house had no front and no back; the only
 * door that stood out was the patio slider. A front door with nothing in front
 * of it is one more hole in the wall. Real houses mark the front with what is
 * built outside it, so the plan does too:
 *
 *   porch  a cast landing with steps and a roof on posts over it
 *   stoop  a cast landing with steps, no roof
 *   door   the door alone (the user said so)
 */
export type EntryKind = 'porch' | 'stoop' | 'door'

/**
 * The landing and steps outside the front door (and the porch roof over it),
 * in the plan's coordinates: centre, size along the wall and out from it, and
 * which way is out. Hung as one placed object ('front-entry').
 */
export interface PlanEntry {
  kind: 'porch' | 'stoop'
  x: number
  y: number
  /** Along the front wall. */
  widthMm: number
  /** Out from the wall: the landing, then the steps down to grade. */
  depthMm: number
  /** Unit vector pointing away from the house (to the street). */
  out: { x: number; y: number }
}

/**
 * Entry sizes. BCBC 9.8.6.2 wants a landing outside a door that has steps
 * below it, level with the floor (BCAB #1452); 9.8.6.3 makes it at least as
 * wide as the stair and at least as long as the lesser of the stair width or
 * 1100 mm; 9.8.2.1 makes a stair serving one dwelling at least 860 mm wide.
 * The stoop is 4' x 4': over all three. The porch is a plan-book 8' x 6'.
 * One tread (255 to 355 mm, 9.8.4) takes the two risers down to grade.
 */
export const ENTRY_SIZE = {
  porch: { w: 8 * 304.8, d: 6 * 304.8 },
  stoop: { w: 4 * 304.8, d: 4 * 304.8 },
}
/** The one tread between the landing and grade, mm. */
export const ENTRY_TREAD_MM = 280

/** The garage front's default step back from the house front: 2'. */
export const GARAGE_SETBACK_MM = 2 * 304.8

export interface PlanWall {
  x1: number; y1: number; x2: number; y2: number
  level: number
  /** interior: a partition. firewall: house to garage. upper-shell: the outside walls of a storey above the first. */
  kind: 'interior' | 'firewall' | 'upper-shell'
  /** An inside wall with the drains and vents in it: the bath's, the laundry's. */
  plumbing?: boolean
}

export interface PlanOpening {
  /** ramp: a parkade's drive ramp (runMm its length, faceTo its low end). */
  type: 'door' | 'window' | 'stairs' | 'elevator' | 'ramp'
  subtype: string
  label: string
  /** Centre, on the wall's centreline. For stairs, the centre of the flight. */
  x: number
  y: number
  /** Which way the wall runs: 'x' along the front/back, 'y' along a side. */
  along: 'x' | 'y'
  widthMm: number
  heightMm: number
  level: number
  /** Window sill above the floor, metres. */
  sillM?: number
  /** An outside door swings in; a garage door rolls up. */
  exterior?: boolean
  /** A hinged door: a point (plan mm) in the room it opens into. Left out, an
   *  outside door opens into the building and an inside one keeps the default. */
  swingInto?: { x: number; y: number }
  /** A hinged door: a point (plan mm) nearer the jamb the hinges go on, most
   *  often the corner it opens back against. */
  hingeNear?: { x: number; y: number }
  /** Stairs and ramps: the length of the run. */
  runMm?: number
  /** Stairs that double back: the width of one flight (widthMm is both). */
  flightWidthMm?: number
  /** Stairs: the run of one tread. Left out, the solver's. */
  treadMm?: number
  /** Elevators: a point (plan mm) its landing door faces. The shaft is drawn
   *  at its built size, see services/elevatorShaft. Ramps: a point past its
   *  low end. Stairs: a point the first flight climbs toward. */
  faceTo?: { x: number; y: number }
}

export interface PlanRoom {
  name: string
  level: number
  x1: number; y1: number; x2: number; y2: number
}

export interface HouseLayout {
  /** The main house box, outside to outside. */
  widthMm: number
  depthMm: number
  /** The garage wing, in DrawnProjectSpec terms. */
  garage?: FootprintBox & { attach: NonNullable<FootprintBox['attach']> }
  /** Where the garage sits in the plan's coordinates (for its roof and slab). */
  garageRect?: { x1: number; y1: number; x2: number; y2: number }
  walls: PlanWall[]
  openings: PlanOpening[]
  rooms: PlanRoom[]
  /** True when the footprint given was too small for rooms either side of a hall. */
  shellOnly: boolean
  /** Which wall the front door is on: the long side or the narrow end. */
  frontWall: FrontWall
  /** The narrow end's own plan was laid out (living across the front, a hall down the middle). */
  narrowPlan: boolean
  /** The landing, steps and porch outside the front door; none for 'door'. */
  entry?: PlanEntry
  /** Plain lines for "Here's what I got". */
  summary: string[]
}

// ─── Standard sizes ──────────────────────────────────────────────────────────

const HALL = 4 * FT
const STAIR_W = 4 * FT
/** A secondary bedroom narrower than this is a closet with a window. */
const BED_MIN = 11 * FT
const PRIMARY_MIN = 13 * FT
const BATH_W = 8 * FT
const ENSUITE_W = 7 * FT

/** 3068 entry, 2868 interior, 2468 bath — what the lumberyard stocks. */
const DOOR = {
  entry: { w: 36 * IN, h: 80 * IN },
  interior: { w: 30 * IN, h: 80 * IN },
  bath: { w: 28 * IN, h: 80 * IN },
  /** 20-minute rated door, house to garage. */
  garage: { w: 32 * IN, h: 80 * IN },
  patio: { w: 72 * IN, h: 80 * IN },
}
/** An egress-size bedroom window, and the smaller one for a bath. */
const WIN = {
  bedroom: { w: 36 * IN, h: 48 * IN, sill: 0.61 },
  living: { w: 48 * IN, h: 60 * IN, sill: 0.46 },
  kitchen: { w: 36 * IN, h: 36 * IN, sill: 1.07 },
  bath: { w: 24 * IN, h: 36 * IN, sill: 1.22 },
  stair: { w: 24 * IN, h: 36 * IN, sill: 0.91 },
}
const GARAGE: Record<1 | 2 | 3, { w: number; d: number; doors: number[] }> = {
  1: { w: 12 * FT, d: 22 * FT, doors: [9 * FT] },
  2: { w: 22 * FT, d: 22 * FT, doors: [16 * FT] },
  3: { w: 32 * FT, d: 22 * FT, doors: [16 * FT, 9 * FT] },
}

const roundUp = (mm: number, stepFt = 2) => Math.ceil(mm / (stepFt * FT) - 1e-6) * stepFt * FT

/**
 * Finished area for a bedroom count, square feet — a plain plan-book figure:
 * 1 bed ≈ 1050, 2 ≈ 1500, 3 ≈ 1950, 4 ≈ 2400.
 */
export function targetAreaSqft(bedrooms: number): number {
  return 600 + 450 * Math.max(1, bedrooms)
}

// ─── The bedroom rows ────────────────────────────────────────────────────────

interface Wing {
  /** Secondary bedrooms in the front row, then the back row. */
  front: number
  back: number
  ensuite: boolean
}

/** How the bedrooms split between the rows of a wing `widthMm` wide, or null if they will not fit. */
function fitWing(widthMm: number, bedrooms: number, stairW: number): Wing | null {
  const secondaries = Math.max(0, bedrooms - 1)
  const ensuite = bedrooms >= 3
  let front = secondaries
  while (front > 0 && front * BED_MIN + stairW > widthMm + 1) front--
  const back = secondaries - front
  const backNeed = BATH_W + back * BED_MIN + PRIMARY_MIN + (ensuite ? ENSUITE_W : 0)
  if (backNeed > widthMm + 1) return null
  return { front, back, ensuite }
}

function wingWidthNeeded(bedrooms: number, stairW: number): number {
  for (let w = 16 * FT; w < 120 * FT; w += 2 * FT) if (fitWing(w, bedrooms, stairW)) return w
  return 120 * FT
}

// ─── The front on the narrow end ─────────────────────────────────────────────
//
// A house whose front is its narrow end is laid out front to back, not side
// to side: the living room across the front, the kitchen and dining across
// the back where the yard is, and a hall down the middle with the rooms off
// both sides of it. It is how narrow-lot plans read (the street gets the
// living room's windows and the front door, the yard gets the patio).
//
//   One storey             Two storeys, main         Two storeys, upper
//   ┌────────────────┐     ┌────────────────┐        ┌────────────────┐
//   │ living   (door)│     │ living   (door)│        │ bedroom 2      │
//   ├──────┬──┬──────┤     ├──────────┬──┬──┤        ├──────────┬──┬──┤
//   │laundry│h│bed   │     │mudroom   │h │st│        │bath      │h │st│
//   │bath  │a│primary│     │powder    │a │ai│        │bedroom 3 │a │ai│
//   │bed   │l│ensuite│     │den       │l │r │        │          │l │r │
//   ├──────┴──┴──────┤     ├──────────┴──┴──┤        ├───┬──────┴──┴──┤
//   │ kitchen / dining (patio door)  │      │ ens│ primary       │
//   └────────────────┘     └────────────────┘        └───┴────────────┘
//
// The garage side (x = 0 before any mirror) gets the mudroom and the bath,
// which need no window, where the garage covers that wall.

/** The default width of a house fronting on its narrow end: 28', the width of
 *  a Vancouver Special and of a 33' lot less its side yards. */
export const NARROW_W = 28 * FT
const STAIR_RUN = 12 * FT
const NARROW_FRONT = { one: 14 * FT, two: 12 * FT }
const NARROW_BACK = 14 * FT
const LAUNDRY_LEN = 6 * FT
const POWDER_LEN = 5 * FT
const DEN_MIN = 8 * FT

type NarrowKind = 'bed' | 'primary' | 'ensuite' | 'bath' | 'laundry' | 'powder' | 'den'
interface NarrowRoom { kind: NarrowKind; len: number }

/** The rooms down each side of the hall, front to back, and the length they take. */
function narrowSides(beds: number, two: boolean): { a: NarrowRoom[]; b: NarrowRoom[]; need: number } {
  const ensuite = beds >= 3
  if (two) {
    // Upstairs: the bath, then the bedrooms past the one across the front.
    const a: NarrowRoom[] = [{ kind: 'bath', len: BATH_W }]
    for (let i = 0; i < Math.max(0, beds - 2); i++) a.push({ kind: 'bed', len: BED_MIN })
    const sum = a.reduce((n, r) => n + r.len, 0)
    return { a, b: [], need: Math.max(STAIR_RUN, sum, LAUNDRY_LEN + POWDER_LEN) }
  }
  const a: NarrowRoom[] = [{ kind: 'laundry', len: LAUNDRY_LEN }, { kind: 'bath', len: BATH_W }]
  const bBeds: NarrowRoom[] = []
  const tail: NarrowRoom[] = [{ kind: 'primary', len: PRIMARY_MIN }, ...(ensuite ? [{ kind: 'ensuite' as const, len: ENSUITE_W }] : [])]
  const len = (r: NarrowRoom[]) => r.reduce((n, x) => n + x.len, 0)
  for (let i = 0; i < beds - 1; i++) {
    const bed: NarrowRoom = { kind: 'bed', len: BED_MIN }
    if (len(a) <= len(bBeds) + len(tail)) a.push(bed)
    else bBeds.push(bed)
  }
  const b = [...bBeds, ...tail]
  return { a, b, need: Math.max(len(a), len(b)) }
}

/** Fill a side out to `total`: a den where 8' or more is left, else the rooms that can take it grow. */
function fillSide(rooms: NarrowRoom[], total: number): NarrowRoom[] {
  const out = rooms.map((r) => ({ ...r }))
  const extra = total - out.reduce((n, r) => n + r.len, 0)
  if (extra <= 1) return out
  if (extra >= DEN_MIN) {
    // Before the primary suite, so the primary stays at the quiet back.
    const at = out.findIndex((r) => r.kind === 'primary')
    out.splice(at < 0 ? out.length : at, 0, { kind: 'den', len: extra })
    return out
  }
  const growers = out.filter((r) => r.kind === 'bed' || r.kind === 'primary')
  const take = growers.length ? growers : out.slice(-1)
  for (const r of take) r.len += extra / take.length
  return out
}

// ─── Layout ──────────────────────────────────────────────────────────────────

export function planHouse(program: HouseProgram): HouseLayout {
  const beds = Math.min(6, Math.max(1, Math.round(program.bedrooms)))
  const two = program.storeys === 2
  const t = program.shellThicknessMm
  const PUBLIC_W = two ? 0 : 24 * FT   // the ranch's living side

  // ── Size the box. ──
  // The front on the narrow end: a footprint says so itself (front wall
  // first, so a front narrower than the depth), otherwise the picker does.
  const LF = two ? NARROW_FRONT.two : NARROW_FRONT.one
  const sides = narrowSides(beds, two)
  const narrowMinW = two ? BED_MIN + HALL + STAIR_W : 2 * BED_MIN + HALL
  let W: number, D: number
  let narrow = false
  if (program.footprint) {
    W = program.footprint.widthMm
    D = program.footprint.depthMm
    narrow = W < D - 1 && W >= narrowMinW - 1 && D - LF - NARROW_BACK >= sides.need - 1
  } else if (program.frontWall === 'narrow') {
    // As long as the rooms need and no longer: stretched to the plan-book area
    // at 28' wide, a three bedroom ranch ran 70' with two dens in it.
    narrow = true
    W = NARROW_W
    D = roundUp(LF + sides.need + NARROW_BACK)
  } else {
    D = two ? 28 * FT : beds <= 2 ? 28 * FT : 32 * FT
    const perStorey = (targetAreaSqft(beds) / (two ? 2 : 1)) * FT * FT
    W = roundUp(perStorey / D)
    const wingNeed = wingWidthNeeded(beds, two ? STAIR_W : 0)
    W = Math.max(W, PUBLIC_W + wingNeed, two ? 26 * FT : 0, 24 * FT)
  }
  const rowD = (D - HALL) / 2
  const wingW = W - PUBLIC_W
  const wing = rowD >= 9 * FT ? fitWing(wingW, beds, two ? STAIR_W : 0) : null
  const shellOnly = !narrow && (!wing || (two && W < 26 * FT))
  const ensuite = narrow ? beds >= 3 : !!wing?.ensuite

  const walls: PlanWall[] = []
  const openings: PlanOpening[] = []
  const rooms: PlanRoom[] = []

  // Inside walls stop on the shell's centreline, not its outside face.
  const cx = (x: number) => (x <= 1 ? t / 2 : x >= W - 1 ? W - t / 2 : x)
  const cy = (y: number) => (y <= 1 ? t / 2 : y >= D - 1 ? D - t / 2 : y)
  const wallX = (x: number, y1: number, y2: number, level: number, kind: PlanWall['kind'] = 'interior') =>
    walls.push({ x1: cx(x), y1: cy(y1), x2: cx(x), y2: cy(y2), level, kind })
  const wallY = (y: number, x1: number, x2: number, level: number, kind: PlanWall['kind'] = 'interior') =>
    walls.push({ x1: cx(x1), y1: cy(y), x2: cx(x2), y2: cy(y), level, kind })
  const room = (name: string, level: number, x1: number, y1: number, x2: number, y2: number) =>
    rooms.push({ name, level, x1, y1, x2, y2 })

  /** `into`: a point in the room it opens into. `hinge`: a point nearer its hinge jamb. */
  const door = (label: string, size: { w: number; h: number }, x: number, y: number, along: 'x' | 'y', level: number, subtype = 'Hinged Single', exterior = false,
    into?: { x: number; y: number }, hinge?: { x: number; y: number }) =>
    openings.push({
      type: 'door', subtype, label, x: along === 'x' ? x : cx(x), y: along === 'x' ? cy(y) : y, along, widthMm: size.w, heightMm: size.h, level, exterior,
      ...(into ? { swingInto: into } : {}),
      ...(hinge ? { hingeNear: hinge } : {}),
    })
  const win = (label: string, size: { w: number; h: number; sill: number }, x: number, y: number, along: 'x' | 'y', level: number) =>
    openings.push({ type: 'window', subtype: 'Single-hung', label, x: along === 'x' ? x : cx(x), y: along === 'x' ? cy(y) : y, along, widthMm: size.w, heightMm: size.h, level, sillM: size.sill })
  /** Windows spread evenly along a stretch of outside wall. */
  const windows = (label: string, size: { w: number; h: number; sill: number }, n: number, a: number, b: number, at: number, along: 'x' | 'y', level: number) => {
    for (let i = 0; i < n; i++) {
      const c = a + ((i + 1) * (b - a)) / (n + 1)
      if (along === 'x') win(label, size, c, at, 'x', level)
      else win(label, size, at, c, 'y', level)
    }
  }
  /** A door near the corner of a room, the way they are hung: 4" of trim, then the leaf. */
  const nearCorner = (from: number, size: { w: number }, dir: 1 | -1 = 1) => from + dir * (4 * IN + size.w / 2 + 2 * IN)

  // ── The bedroom wing: two rows either side of the hall, x0 → x1. ──
  const bedroomWing = (x0: number, x1: number, level: number, stairCell: boolean) => {
    if (!wing) return
    const hy0 = rowD, hy1 = rowD + HALL
    const stairW = stairCell ? STAIR_W : 0
    // Front row
    const fStart = x0 + stairW
    const fEach = wing.front ? (x1 - fStart) / wing.front : 0
    let bedNo = 2
    for (let i = 0; i < wing.front; i++) {
      const a = fStart + i * fEach, b = a + fEach
      const name = `Bedroom ${bedNo++}`
      room(name, level, a, 0, b, hy0)
      if (i > 0) wallX(a, 0, hy0, level)
      door(name, DOOR.interior, nearCorner(a, DOOR.interior), hy0, 'x', level, 'Hinged Single', false,
        { x: nearCorner(a, DOOR.interior), y: hy0 / 2 }, { x: a, y: hy0 })
      windows(name, WIN.bedroom, b - a >= 14 * FT ? 2 : 1, a, b, 0, 'x', level)
    }
    if (wing.front === 0 && x1 > fStart) room('Den', level, fStart, 0, x1, hy0)
    if (stairCell) {
      room('Stair', level, x0, 0, x0 + STAIR_W, hy0)
      if (level > 0) win('Stair', WIN.stair, x0 + STAIR_W / 2, 0, 'x', level)
      if (wing.front > 0) wallX(fStart, 0, hy0, level)
    }
    // The front row's back wall; the stairwell stays open to the hall.
    wallY(hy0, fStart, x1, level)
    if (x0 > 1) wallX(x0, 0, hy0, level)

    // Back row: bath, any spare bedrooms, then the primary at the far end.
    const bathB = x0 + BATH_W
    room('Bath', level, x0, hy1, bathB, D)
    door('Bath', DOOR.bath, nearCorner(x0, DOOR.bath), hy1, 'x', level, 'Hinged Single', false,
      { x: nearCorner(x0, DOOR.bath), y: (hy1 + D) / 2 }, { x: x0, y: hy1 })
    win('Bath', WIN.bath, (x0 + bathB) / 2, D, 'x', level)
    wallX(bathB, hy1, D, level)
    let x = bathB
    for (let i = 0; i < wing.back; i++) {
      const name = `Bedroom ${bedNo++}`
      room(name, level, x, hy1, x + BED_MIN, D)
      door(name, DOOR.interior, nearCorner(x, DOOR.interior), hy1, 'x', level, 'Hinged Single', false,
        { x: nearCorner(x, DOOR.interior), y: (hy1 + D) / 2 }, { x, y: hy1 })
      win(name, WIN.bedroom, x + BED_MIN / 2, D, 'x', level)
      wallX(x + BED_MIN, hy1, D, level)
      x += BED_MIN
    }
    const primEnd = wing.ensuite ? x1 - ENSUITE_W : x1
    room('Primary bedroom', level, x, hy1, primEnd, D)
    door('Primary bedroom', DOOR.interior, nearCorner(x, DOOR.interior), hy1, 'x', level, 'Hinged Single', false,
      { x: nearCorner(x, DOOR.interior), y: (hy1 + D) / 2 }, { x, y: hy1 })
    windows('Primary bedroom', WIN.bedroom, primEnd - x >= 16 * FT ? 2 : 1, x, primEnd, D, 'x', level)
    if (wing.ensuite) {
      room('Ensuite', level, primEnd, hy1, x1, D)
      wallX(primEnd, hy1, D, level)
      door('Ensuite', DOOR.bath, primEnd, nearCorner(hy1, DOOR.bath), 'y', level, 'Hinged Single', false,
        { x: (primEnd + x1) / 2, y: nearCorner(hy1, DOOR.bath) }, { x: primEnd, y: hy1 })
      win('Ensuite', WIN.bath, (primEnd + x1) / 2, D, 'x', level)
    }
    wallY(hy1, x0, x1, level)
    if (x0 > 1) wallX(x0, hy1, D, level)
  }

  const garageCars = program.garageCars
  const hasGarage = garageCars > 0
  const gd = garageCars > 0 ? GARAGE[garageCars as 1 | 2 | 3] : null

  if (narrow) {
    // ── The front on the narrow end: living across the front, kitchen across
    // the back, a hall down the middle (see narrowSides). ──
    const yA = LF, yB = D - NARROW_BACK
    const middle = yB - yA
    const hx0 = two ? W - STAIR_W - HALL : (W - HALL) / 2
    const hx1 = hx0 + HALL
    const hallC = hx0 + HALL / 2
    // Where the garage covers the x = 0 wall: no window there on the ground floor.
    const sbG = gd ? Math.max(0, Math.min(D - Math.min(gd.d, D), program.garageSetbackMm ?? GARAGE_SETBACK_MM)) : 0
    const mudDoorY = yA + LAUNDRY_LEN / 2
    const gEnd = gd ? Math.min(D, Math.max(sbG + gd.d, mudDoorY + DOOR.garage.w / 2 + 12 * IN)) : 0
    const sideWinOk = (y: number, w: number, level: number) =>
      !gd || level > 0 || y + w / 2 < sbG - 6 * IN || y - w / 2 > gEnd + 6 * IN
    let bedNo = 2

    /** One side of the hall: rooms front to back between x0 and x1, the hall wall at hallX. */
    const side = (list: NarrowRoom[], x0: number, x1: number, hallX: number, outX: number, level: number) => {
      let y = yA
      const into = (x0 + x1) / 2
      const dir: 1 | -1 = 1
      list.forEach((r, i) => {
        const y2 = y + r.len
        const name = r.kind === 'bed' ? `Bedroom ${bedNo++}` : r.kind === 'primary' ? 'Primary bedroom'
          : r.kind === 'ensuite' ? 'Ensuite' : r.kind === 'bath' ? 'Bath' : r.kind === 'powder' ? 'Powder room'
            : r.kind === 'laundry' ? (hasGarage && level === 0 && outX <= 1 ? 'Mudroom / laundry' : 'Laundry') : 'Den'
        room(name, level, x0, y, x1, y2)
        if (i < list.length - 1) wallY(y2, x0, x1, level)
        const size = r.kind === 'bath' || r.kind === 'ensuite' || r.kind === 'powder' ? DOOR.bath : DOOR.interior
        if (r.kind === 'ensuite') {
          // Off the primary, through the wall between them.
          const dx = nearCorner(hallX, DOOR.bath, hallX > x0 + 1 ? -1 : 1)
          door(name, DOOR.bath, dx, y, 'x', level, 'Hinged Single', false, { x: dx, y: (y + y2) / 2 }, { x: hallX, y })
        } else {
          const dy = nearCorner(y, size, dir)
          door(name, size, hallX, dy, 'y', level, 'Hinged Single', false, { x: into, y: dy }, { x: hallX, y })
        }
        // A door from the mudroom into the garage, or outside where there is none.
        if (r.kind === 'laundry' && level === 0 && outX <= 1) {
          const my = (y + y2) / 2
          door(hasGarage ? 'Door to garage' : 'Side door', hasGarage ? DOOR.garage : DOOR.entry, 0, my, 'y', 0, 'Hinged Single', !hasGarage,
            hasGarage ? { x: 4 * FT, y: my } : undefined)
        }
        const winSize = r.kind === 'bed' || r.kind === 'primary' || r.kind === 'den' ? WIN.bedroom
          : r.kind === 'laundry' ? null : WIN.bath
        if (winSize) {
          const n = (r.kind === 'primary' && r.len >= 16 * FT) || (r.kind === 'bed' && r.len >= 14 * FT) ? 2 : 1
          for (let k = 0; k < n; k++) {
            const wy = y + ((k + 1) * r.len) / (n + 1)
            if (outX > 1 || sideWinOk(wy, winSize.w, level)) win(name, winSize, outX, wy, 'y', level)
          }
        }
        y = y2
      })
    }

    if (!two) {
      // ── One storey ──
      room('Living', 0, 0, 0, W, yA)
      door('Front door', DOOR.entry, hallC, 0, 'x', 0, 'Hinged Single', true)
      win('Living', WIN.living, hallC / 2, 0, 'x', 0)
      win('Living', WIN.living, (hallC + W) / 2, 0, 'x', 0)
      win('Living', WIN.living, W, yA / 2, 'y', 0)
      wallY(yA, 0, hx0, 0); wallY(yA, hx1, W, 0)
      side(fillSide(sides.a, middle), 0, hx0, hx0, 0, 0)
      side(fillSide(sides.b, middle), hx1, W, hx1, W, 0)
      wallX(hx0, yA, yB, 0); wallX(hx1, yA, yB, 0)
      wallY(yB, 0, hx0, 0); wallY(yB, hx1, W, 0)
      room('Kitchen / dining', 0, 0, yB, W, D)
      win('Kitchen', WIN.kitchen, 4 * FT, D, 'x', 0)
      door('Patio door', DOOR.patio, W - 4 * FT - DOOR.patio.w / 2, D, 'x', 0, 'Patio Slider', true)
      win('Dining', WIN.living, W, yB + NARROW_BACK / 2, 'y', 0)
    } else {
      // ── Two storeys: the main floor ──
      room('Living', 0, 0, 0, W, yA)
      door('Front door', DOOR.entry, hallC, 0, 'x', 0, 'Hinged Single', true)
      windows('Living', WIN.living, hx0 >= 16 * FT ? 2 : 1, 0, hx0, 0, 'x', 0)
      win('Living', WIN.living, W, yA / 2, 'y', 0)
      wallY(yA, 0, hx0, 0)
      side(fillSide([{ kind: 'laundry', len: LAUNDRY_LEN }, { kind: 'powder', len: POWDER_LEN }], middle), 0, hx0, hx0, 0, 0)
      wallX(hx0, yA, yB, 0)
      wallY(yB, 0, hx0, 0)
      room('Stair', 0, hx1, yA, W, yA + STAIR_RUN)
      openings.push({
        type: 'stairs', subtype: 'Straight', label: 'Stairs',
        x: W - STAIR_W / 2 - t / 4, y: yA + STAIR_RUN / 2, along: 'y',
        widthMm: 36 * IN, heightMm: 0, level: 0, runMm: STAIR_RUN,
      })
      room('Kitchen / dining', 0, 0, yB, W, D)
      win('Kitchen', WIN.kitchen, 4 * FT, D, 'x', 0)
      door('Patio door', DOOR.patio, W - 4 * FT - DOOR.patio.w / 2, D, 'x', 0, 'Patio Slider', true)
      win('Dining', WIN.living, W, yB + NARROW_BACK / 2, 'y', 0)
      // ── The upper floor ──
      const front = beds >= 2 ? `Bedroom ${bedNo++}` : 'Den'
      room(front, 1, 0, 0, W, yA)
      wallY(yA, 0, W, 1)
      door(front, DOOR.interior, hallC, yA, 'x', 1, 'Hinged Single', false, { x: hallC, y: yA / 2 }, { x: hx0, y: yA })
      windows(front, WIN.bedroom, W >= 14 * FT ? 2 : 1, 0, W, 0, 'x', 1)
      side(fillSide(sides.a, middle), 0, hx0, hx0, 0, 1)
      wallX(hx0, yA, yB, 1)
      room('Stair', 1, hx1, yA, W, yA + STAIR_RUN)
      wallY(yB, 0, W, 1)
      const pA = ensuite ? ENSUITE_W : 0
      room('Primary bedroom', 1, pA, yB, W, D)
      door('Primary bedroom', DOOR.interior, hallC, yB, 'x', 1, 'Hinged Single', false, { x: hallC, y: (yB + D) / 2 }, { x: hx1, y: yB })
      windows('Primary bedroom', WIN.bedroom, W - pA >= 16 * FT ? 2 : 1, pA, W, D, 'x', 1)
      if (ensuite) {
        room('Ensuite', 1, 0, yB, pA, D)
        wallX(pA, yB, D, 1)
        door('Ensuite', DOOR.bath, pA, nearCorner(yB, DOOR.bath), 'y', 1, 'Hinged Single', false,
          { x: pA / 2, y: nearCorner(yB, DOOR.bath) }, { x: pA, y: yB })
        win('Ensuite', WIN.bath, pA / 2, D, 'x', 1)
      }
    }
  } else if (!shellOnly) {
    const hy0 = rowD, hy1 = rowD + HALL
    if (two) {
      // ── Main floor ──
      const foyerA = STAIR_W, foyerB = 10 * FT
      room('Stair', 0, 0, 0, STAIR_W, hy0)
      openings.push({
        type: 'stairs', subtype: 'Straight', label: 'Stairs',
        x: STAIR_W / 2 + t / 4, y: hy0 / 2 + HALL / 2, along: 'y',
        widthMm: 36 * IN, heightMm: 0, level: 0, runMm: Math.min(hy0, 12 * FT),
      })
      room('Foyer', 0, foyerA, 0, foyerB, hy0)
      door('Front door', DOOR.entry, (foyerA + foyerB) / 2, 0, 'x', 0, 'Hinged Single', true)
      room('Living', 0, foyerB, 0, W, hy0)
      wallX(foyerB, 0, hy0 - 4 * FT, 0)
      windows('Living', WIN.living, W - foyerB >= 16 * FT ? 2 : 1, foyerB, W, 0, 'x', 0)
      win('Living', WIN.living, W, hy0 / 2, 'y', 0)
      // Back: mudroom, powder, kitchen
      const mudB = 5 * FT, powB = 10 * FT
      room(hasGarage ? 'Mudroom / laundry' : 'Laundry', 0, 0, hy1, mudB, D)
      room('Powder room', 0, mudB, hy1, powB, D)
      room('Kitchen / dining', 0, powB, hy1, W, D)
      wallY(hy1, 0, powB, 0)
      wallX(mudB, hy1, D, 0)
      wallX(powB, hy1, D, 0)
      door('Laundry', DOOR.bath, mudB / 2, hy1, 'x', 0, 'Hinged Single', false, { x: mudB / 2, y: (hy1 + D) / 2 })
      door('Powder room', DOOR.bath, (mudB + powB) / 2, hy1, 'x', 0, 'Hinged Single', false, { x: (mudB + powB) / 2, y: (hy1 + D) / 2 })
      win('Powder room', WIN.bath, (mudB + powB) / 2, D, 'x', 0)
      const kA = powB
      win('Kitchen', WIN.kitchen, kA + 4 * FT, D, 'x', 0)
      door('Patio door', DOOR.patio, Math.max(kA + 8 * FT + DOOR.patio.w / 2, W - 4 * FT - DOOR.patio.w / 2), D, 'x', 0, 'Patio Slider', true)
      win('Dining', WIN.living, W, hy1 + (D - hy1) / 2, 'y', 0)
      // Door out of the mudroom: into the garage, or outside.
      door(hasGarage ? 'Door to garage' : 'Side door', hasGarage ? DOOR.garage : DOOR.entry, 0, hy1 + (D - hy1) / 2, 'y', 0, 'Hinged Single', !hasGarage,
        hasGarage ? { x: 4 * FT, y: hy1 + (D - hy1) / 2 } : undefined)
      // ── Upper floor ──
      bedroomWing(0, W, 1, true)
    } else {
      // ── Ranch: the living side ──
      const a = PUBLIC_W
      room('Living', 0, 0, 0, a, hy0)
      door('Front door', DOOR.entry, a - 4 * FT, 0, 'x', 0, 'Hinged Single', true)
      windows('Living', WIN.living, 2, 0, a - 7 * FT, 0, 'x', 0)
      const lauB = 6 * FT
      room(hasGarage ? 'Mudroom / laundry' : 'Laundry', 0, 0, hy1, lauB, D)
      room('Kitchen / dining', 0, lauB, hy1, a, D)
      wallY(hy1, 0, lauB, 0)
      wallX(lauB, hy1, D, 0)
      door('Laundry', DOOR.interior, lauB / 2, hy1, 'x', 0, 'Hinged Single', false, { x: lauB / 2, y: (hy1 + D) / 2 })
      win('Kitchen', WIN.kitchen, lauB + 4 * FT, D, 'x', 0)
      door('Patio door', DOOR.patio, a - 2 * FT - DOOR.patio.w / 2, D, 'x', 0, 'Patio Slider', true)
      door(hasGarage ? 'Door to garage' : 'Side door', hasGarage ? DOOR.garage : DOOR.entry, 0, hy1 + (D - hy1) / 2, 'y', 0, 'Hinged Single', !hasGarage,
        hasGarage ? { x: 4 * FT, y: hy1 + (D - hy1) / 2 } : undefined)
      if (!hasGarage) win('Living', WIN.living, 0, hy0 / 2, 'y', 0)
      // ── The bedroom side ──
      bedroomWing(a, W, 0, false)
    }
  } else {
    // Too small for rooms: still a front door, so the shell is a house.
    door('Front door', DOOR.entry, W / 2, 0, 'x', 0, 'Hinged Single', true)
  }

  // ── The storey above: its own outside walls, stacked plumb on the ones below. ──
  if (two) {
    const c = [
      { x: t / 2, y: t / 2 }, { x: W - t / 2, y: t / 2 },
      { x: W - t / 2, y: D - t / 2 }, { x: t / 2, y: D - t / 2 },
    ]
    for (let i = 0; i < 4; i++) {
      const p = c[i], q = c[(i + 1) % 4]
      walls.push({ x1: p.x, y1: p.y, x2: q.x, y2: q.y, level: 1, kind: 'upper-shell' })
    }
  }

  // ── The garage, built on the sheet's left; mirrored below if it goes the other way. ──
  let garage: HouseLayout['garage']
  let garageRect: HouseLayout['garageRect']
  if (gd) {
    const gw = gd.w
    // SET BACK FROM THE FRONT (Mitchell, 16 Dec 2026: the garages did not
    // look like they went with the house). 2' back by default, flush on ask,
    // never so far that it leaves the house's side. Where the door into the
    // house is further back than that, the garage runs deeper to take it in
    // (a deeper bay at the back), so its front stays where it was asked.
    const intoHouse = openings.find((o) => o.label === 'Door to garage')
    const sb = Math.max(0, Math.min(D - Math.min(gd.d, D), program.garageSetbackMm ?? GARAGE_SETBACK_MM))
    const reach = intoHouse ? intoHouse.y + DOOR.garage.w / 2 + 12 * IN : 0
    const gy2 = Math.min(D, Math.max(sb + gd.d, reach))
    const gDepth = gy2 - sb
    garage = { widthMm: gw, depthMm: gDepth, attach: { side: 'left', offsetMm: sb } }
    garageRect = { x1: -gw, y1: sb, x2: 0, y2: gy2 }
    room('Garage', 0, -gw, sb, 0, gy2)
    // The union of the boxes has no wall where they meet; the house needs one.
    walls.push({ x1: t / 2, y1: sb + t / 2, x2: t / 2, y2: gy2 >= D - 1 ? D - t / 2 : gy2 - t / 2, level: 0, kind: 'firewall' })
    // Overhead doors on the front, spread across it.
    const total = gd.doors.reduce((s, w) => s + w, 0)
    const gap = (gw - total) / (gd.doors.length + 1)
    let x = -gw
    for (const w of gd.doors) {
      x += gap
      openings.push({ type: 'door', subtype: 'Garage', label: 'Overhead door', x: x + w / 2, y: sb + t / 2, along: 'x', widthMm: w, heightMm: 7 * FT, level: 0, exterior: true })
      x += w
    }
    // A man door out the far side.
    openings.push({ type: 'door', subtype: 'Hinged Single', label: 'Garage side door', x: -gw + t / 2, y: gy2 - 5 * FT, along: 'y', widthMm: DOOR.entry.w, heightMm: DOOR.entry.h, level: 0, exterior: true })
  }

  // ── The plumbing walls: one inside wall of each bath and laundry, the one it
  // shares with another wet room if it has one (back to back), else the side
  // wall wholly its own. Framed from the plumbing wall sizes (data/wallKinds).
  const WET = /\b(bath|ensuite|powder|laundry)\b/i
  const wet = rooms.filter((r) => WET.test(r.name))
  const bounds = (w: PlanWall, r: PlanRoom) => {
    if (w.kind !== 'interior' || w.level !== r.level) return 0
    const tol = t
    const rx1 = Math.min(r.x1, r.x2), rx2 = Math.max(r.x1, r.x2), ry1 = Math.min(r.y1, r.y2), ry2 = Math.max(r.y1, r.y2)
    if (Math.abs(w.x1 - w.x2) < 1) {
      if (Math.abs(w.x1 - rx1) > tol && Math.abs(w.x1 - rx2) > tol) return 0
      return Math.max(0, Math.min(Math.max(w.y1, w.y2), ry2) - Math.max(Math.min(w.y1, w.y2), ry1))
    }
    if (Math.abs(w.y1 - ry1) > tol && Math.abs(w.y1 - ry2) > tol) return 0
    return Math.max(0, Math.min(Math.max(w.x1, w.x2), rx2) - Math.max(Math.min(w.x1, w.x2), rx1))
  }
  const lenOf = (w: PlanWall) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
  for (const r of wet) {
    const own = walls.filter((w) => { const o = bounds(w, r); return o > 0 && o >= lenOf(w) * 0.6 })
    const shared = own.find((w) => wet.some((q) => q !== r && bounds(w, q) > 0))
    const pick = shared ?? own.sort((a, b) => lenOf(b) - lenOf(a))[0]
    if (pick) pick.plumbing = true
  }

  // ── What marks the front door from outside: a landing and steps, and over a
  // porch a roof on posts. Centred on the door, kept within the front wall so
  // it never runs across the garage. ──
  let entry: PlanEntry | undefined
  const entryKind = program.entry ?? 'porch'
  const frontDoor = openings.find((o) => o.label === 'Front door')
  if (frontDoor && entryKind !== 'door') {
    const size = ENTRY_SIZE[entryKind]
    const w = Math.min(size.w, W)
    const ex = Math.min(W - w / 2, Math.max(w / 2, frontDoor.x))
    const depth = size.d + ENTRY_TREAD_MM
    entry = { kind: entryKind, x: ex, y: -depth / 2, widthMm: w, depthMm: depth, out: { x: 0, y: -1 } }
  }

  // ── Garage on the other side: mirror the whole plan across the house. ──
  // Sheet left is the right as you face the front (the front is the top of the
  // sheet, so facing it you look down the page).
  const mirror = hasGarage && program.garageSide === 'left'
  if (mirror) {
    const mx = (x: number) => W - x
    for (const w of walls) { w.x1 = mx(w.x1); w.x2 = mx(w.x2) }
    for (const o of openings) {
      o.x = mx(o.x)
      if (o.swingInto) o.swingInto = { ...o.swingInto, x: mx(o.swingInto.x) }
      if (o.hingeNear) o.hingeNear = { ...o.hingeNear, x: mx(o.hingeNear.x) }
    }
    for (const r of rooms) { const a = mx(r.x2), b = mx(r.x1); r.x1 = a; r.x2 = b }
    if (entry) entry = { ...entry, x: mx(entry.x), out: { x: -entry.out.x || 0, y: entry.out.y } }
    if (garage) garage.attach.side = 'right'
    if (garageRect) garageRect = { ...garageRect, x1: W, x2: W + (garageRect.x2 - garageRect.x1) }
  }

  const ftTxt = (mm: number) => `${Math.round(mm / FT)}`
  const summary: string[] = []
  const areaSqft = Math.round(((W * D) / (FT * FT)) * (two ? 2 : 1) / 10) * 10
  summary.push(`${two ? 'Two' : 'One'} storey, ${beds} bed, ${ftTxt(W)} x ${ftTxt(D)} (about ${areaSqft.toLocaleString('en-US')} sq ft)`)
  if (shellOnly) {
    summary.push('Too small for rooms off a hall: outside walls and a front door only')
  } else {
    const baths = (two ? 0.5 : 0) + 1 + (ensuite ? 1 : 0)
    summary.push(`${baths} bath, ${openings.filter((o) => o.type === 'door').length} doors, ${openings.filter((o) => o.type === 'window').length} windows${two ? ', stairs' : ''}`)
  }
  const frontWall: FrontWall = narrow || W < D - 1 ? 'narrow' : 'long'
  summary.push(narrow
    ? 'Front door on the narrow end: living across the front, kitchen and patio door across the back'
    : `Front door on the ${frontWall === 'narrow' ? 'narrow end' : 'long side'}${shellOnly ? '' : ', patio door out the back'}`)
  if (entry) summary.push(entry.kind === 'porch'
    ? `Covered front porch, ${ftTxt(entry.widthMm)} x ${ftTxt(entry.depthMm - ENTRY_TREAD_MM)}, steps to grade`
    : `Front stoop, ${ftTxt(entry.widthMm)} x ${ftTxt(entry.depthMm - ENTRY_TREAD_MM)}, steps to grade`)
  if (gd) summary.push(`${garageCars}-car garage on the ${program.garageSide}, ${ftTxt(gd.w)} x ${ftTxt(Math.min(gd.d, D))}`)

  return { widthMm: W, depthMm: D, garage, garageRect, walls, openings, rooms, shellOnly, frontWall, narrowPlan: narrow, entry, summary }
}
