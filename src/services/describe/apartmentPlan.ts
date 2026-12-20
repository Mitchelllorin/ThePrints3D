/**
 * DESCRIBE IT — A MULTI-FAMILY BUILDING.
 *
 * "Four storey apartment over a concrete podium, eight suites a floor" is a
 * building every framer on a wood-frame mid-rise has seen a hundred times:
 *
 *   - A concrete podium (parkade) at grade, cast walls, a suspended slab on
 *     top: the wood storeys stand on it (BCBC 3.2.1.2 treats it as its own
 *     building).
 *   - Each wood storey is a double-loaded corridor down the middle with a row
 *     of suites either side. Every suite has a 20-minute rated entry door off
 *     the corridor and its windows on the outside wall.
 *   - The walls between suites and between a suite and the corridor are fire
 *     separations (BCBC 3.3.1.1, 3.3.4.2).
 *   - Two exit stairs, one at each end of the building, at the end of the
 *     corridor, so they are as far apart as the building allows and no one is
 *     ever dead-ended. Each is a shaft from the bottom of the parkade to the
 *     top floor, concrete to the end of the parkade and framed like the rest
 *     of the floor above it (Mitchell, 15 Dec 2026): two flights a floor running the way the corridor
 *     does, doubling back at a mid landing against the end wall, with a
 *     window and the standpipe there (Mitchell, 14 Dec 2026). At grade each
 *     lets out through a short exit passage, diagonally opposite.
 *   - The elevator in a core in the middle of the front, with everything laid
 *     out round it (Mitchell, 14 Dec 2026: "the elevator shaft should be in
 *     the center like everything's built around it ... the stairwells ...
 *     one at one end, one at the other end ... opposite").
 *
 * This writes that building down from a short program and returns it as data:
 * walls with what they are (podium concrete, suite separation, corridor,
 * partition, shell), the openings, the stairs and elevators, the floors. It
 * builds nothing itself; the store hangs it. Everything it lays out is an
 * ordinary wall or opening the user can move.
 *
 * THE PLAN (front at the top of the sheet, y = 0), every wood storey:
 *
 *   | lobby / | suite | suite | elev. | suite | suite | storage |
 *   |  entry  |-------+-------| core  |-------+-------|---------|
 *   | stair  ]==========  corridor  ======================[  stair |
 *   |---------| suite | suite | suite | suite | suite |---------|
 *   | storage |       |       |       |       |       | storage |
 *
 * End bays, 20 ft, hold the stairs, one at each end in the corridor's line:
 * the corridor runs on to the stair door and the flights run the same way.
 * A room either side of that last stretch: the lobby front left (the
 * building's front door on the first storey of suites) and storage in the
 * other three. Inside each suite: a bedroom on the outside wall and a
 * bathroom by the entry.
 *
 * Coordinates are millimetres, outside top-left corner at the origin. Walls
 * are centrelines. Pure: no React, no store.
 */
import type { PlanOpening, PlanRoom } from './housePlan'
import { MAX_BELOW_GRADE } from '../levels'
import { footprintOutline, insetOutline, type FootprintBox, type Rect } from '../footprint'
import { suiteFitOut, offPartitionMm, patioOf, FIT, type Facing } from './suiteFitOut'
import { HOISTWAY_OUTSIDE_M, FRAMED_T } from '../elevatorShaft'
import { solveStair } from '../stairs'
import { dressMainEntry, type AptEntry, type AptEntryWall } from './mainEntry'
import { pressedSteelOffParkade, type ParkadeDoors } from './parkadeDoors'

const FT = 304.8
const IN = 25.4

export interface ApartmentProgram {
  /** Wood storeys (1–6; six is the BCBC 2024 wood-frame limit). */
  woodStoreys: number
  /** A concrete podium (parkade) under the wood storeys. */
  podium: boolean
  /**
   * What the ground floor is. steel: a storey of suites framed in steel stud,
   * the wood storeys over it and the parkade under it, the elevator in the
   * middle of the building (Mitchell, 14 Dec 2026: "often the first floor of
   * these lo-rises ... are steel stud framed then the 4 lvls or 5 of wood").
   * concrete: a cast podium at grade. wood: wood to grade. Left out, concrete
   * with a podium and wood without.
   */
  ground?: AptGround
  /**
   * Parkade levels below grade under the podium: 0 to 3 (P1 to P3). Only with
   * a podium; each is a level of its own, -1 for P1, -2 for P2, -3 for P3.
   */
  parkadeLevels?: number
  /**
   * Ways into the parkade, 1 to 3 (Mitchell, 16 Dec 2026: "depending on the
   * size and shape of the building there may be more than one entrance"). Each
   * is a gate, with its ramp where the parkade is below grade. The first is in
   * the east end wall, the second the back, the third the west. Left out, one.
   */
  parkadeEntrances?: number
  /**
   * How the ramps between parkade levels run (Mitchell, 18 Dec 2026: "the
   * parkade has multiple ramps usually right?"). A straight building only;
   * see AptRampLayout. Left out, stacked.
   */
  parkadeRamps?: AptRampLayout
  /** Suites on each wood storey. */
  suitesPerFloor: number
  /** Lay out rooms inside each suite, or leave the suites open. */
  suiteRooms: boolean
  /**
   * The user lays the suites out (Mitchell, 14 Dec 2026: "I'd rather have it
   * so that the user does it"): the shell, the corridor, the stairs, the
   * elevator and the floors are stood, the rows either side of the corridor
   * are left as open space for the walls between suites to be drawn, and
   * each suite goes in with the ▦ Suite tool.
   */
  suitesByHand?: boolean
  /**
   * How many floors, from grade up, have a window in the exit stairs
   * (Mitchell, 15 Dec 2026: "everything's got to be an option"). 0 is none;
   * left out, every floor.
   */
  stairWindowFloors?: number
  /**
   * Where the elevator goes in a straight building (Mitchell, 15 Dec 2026:
   * "that elevator shaft we need to have an option so that it can be in the
   * center because generally they are in the center of the building the
   * ramps and everything wraps around them"). front: in a core in the middle
   * of the front row, the shaft at the outside wall and a lobby in front of
   * it. centre: in the middle of the building both ways the corridor allows,
   * its door straight onto the corridor, the parkade ramp running round
   * behind it; the core bay is 16 ft to take the shaft, its framed wall and the way into the
   * electrical room beside it. Left out, front. Wings round a core keep their
   * own elevator in the core.
   */
  elevatorAt?: AptElevatorAt
  /** What is left out of the rooms and services laid out with the building (see AptExtra). */
  leaveOut?: AptExtra[]
  /**
   * An L, U or T: what goes across the front where the wings meet, on the
   * floors above the lobby. Left out, suites; common: a common room on every
   * floor, as before 18 Dec 2026.
   */
  joint?: AptJoint
  /** The doors off the parkade: pressed steel (left out), or plain as laid out. */
  parkadeDoors?: ParkadeDoors
  /** Outside wall thickness, so inside walls end on the shell's centreline. */
  shellThicknessMm: number
  /** Inside wall thickness, so the bath and kitchen clear it. Left out, a 2x4. */
  insideThicknessMm?: number
  /**
   * An L, U or T building: wings of suites round a core, instead of one
   * straight bar. Left out, the plain rectangle.
   */
  shape?: AptShape
  /**
   * What is at the main entrance (Mitchell, 18 Dec 2026: "these multi
   * family's have no entrances or lobbys"): a vestibule and the lobby, the
   * door straight into the lobby, or the door only (services/describe/mainEntry).
   * Left out, the vestibule.
   */
  entry?: AptEntry
  /**
   * Which wall the main entrance is in on a straight building: the long
   * front, or the west end. Left out, the front. Wings round a core keep it
   * in the front of the first core.
   */
  entryWall?: AptEntryWall
}

/** Where a straight building's elevator goes: see ApartmentProgram.elevatorAt. */
export type AptElevatorAt = 'front' | 'centre'

/** "Elevator at the front, behind a lobby" or "Elevator in the centre, on the corridor". */
export function elevatorAtText(at?: AptElevatorAt): string {
  return at === 'centre' ? 'Elevator in the centre, on the corridor' : 'Elevator at the front, behind a lobby'
}

/** The list line for where the wings meet. */
export function jointText(j?: AptJoint): string {
  return j === 'common' ? 'Where the wings meet: a common room every floor' : 'Where the wings meet: suites, lobby on the ground'
}

/** What a multi-family building's ground floor is: see ApartmentProgram.ground. */
export type AptGround = 'steel' | 'concrete' | 'wood'

/** The ground floor a program asks for. */
export function groundOf(p: Pick<ApartmentProgram, 'podium' | 'ground'>): AptGround {
  return p.ground ?? (p.podium ? 'concrete' : 'wood')
}

/**
 * THE ROOMS AND SERVICES THAT GO IN WITH THE BUILDING, each one an option
 * (Mitchell, 15 Dec 2026: "everything's got to be editable, everything's got
 * to be an option"). All of them go in unless left out.
 */
/** Where the wings of an L, U or T meet: suites across the front, or a common room on every floor. */
export type AptJoint = 'suites' | 'common'

export type AptExtra = 'garbage' | 'bikes' | 'service-rooms' | 'closets' | 'standpipes' | 'extinguishers'

/** The extras this building is laid out with. Wings round a core have only the garbage room. */
export function extrasFor(p: Pick<ApartmentProgram, 'podium' | 'ground' | 'parkadeLevels' | 'shape'>): AptExtra[] {
  if (p.shape) return ['garbage']
  const g = groundOf(p)
  const parkade = g === 'concrete' || (g === 'steel' && (p.parkadeLevels ?? 0) > 0)
  return ['garbage', 'bikes', ...(parkade ? ['service-rooms' as const] : []), 'closets', 'standpipes', 'extinguishers']
}

/** Whether the exit stairs have a window on this level: see ApartmentProgram.stairWindowFloors. */
function hasStairWindow(p: Pick<ApartmentProgram, 'stairWindowFloors'>, level: number): boolean {
  return p.stairWindowFloors === undefined || level < p.stairWindowFloors
}

/** "Stair windows on every floor", "Stair windows on floors 1 to 2", "No stair windows". */
export function stairWindowText(floors?: number): string {
  if (floors === undefined) return 'Stair windows on every floor'
  if (floors <= 0) return 'No stair windows'
  return floors === 1 ? 'Stair windows on floor 1 only' : `Stair windows on floors 1 to ${floors}`
}

/** The shapes a multi-family building is laid out in, other than a straight bar. */
export type AptShape = 'L' | 'U' | 'T'

/** "l shaped", "U-shape", "t shaped" to the shape; anything else (an octagon) to none. */
export function aptShapeOf(shape?: string): AptShape | undefined {
  const m = /^\s*([lut])(?:\s|-|$)/i.exec(shape ?? '')
  return m ? (m[1].toUpperCase() as AptShape) : undefined
}

export type AptWallKind =
  /** Cast concrete: the podium's outside walls (the drawn shell). */
  | 'podium'
  /** An exit stair's shaft: cast concrete in the parkade and a podium, framed like the floor above that. */
  | 'stair-core'
  /** A service room's walls: the parkade's electrical and mechanical rooms, block. */
  | 'service-room'
  /** An electrical closet's walls on a suite floor: rated wood stud. */
  | 'service-closet'
  /** Cast concrete foundation walls round a parkade level below grade. */
  | 'foundation'
  /** Outside walls of a wood storey above the drawn one. */
  | 'shell'
  /** Between two suites, or a suite and a stair: a fire separation. */
  | 'suite-separation'
  /** Corridor walls: a fire separation, and the joists' bearing line. */
  | 'corridor'
  /** Inside a suite, or round the lobby and elevator. */
  | 'partition'
  /**
   * Between the lobby at grade and the parkade beside it: a storage garage is
   * separated from the rest of the building by a 1.5 h fire separation
   * (BCBC 3.3.5.6(1)). Cast or block, like the podium.
   */
  | 'garage-separation'

export interface AptWall {
  x1: number; y1: number; x2: number; y2: number
  level: number
  kind: AptWallKind
  /** Framed in steel stud rather than wood: the walls of a steel ground floor. */
  steel?: boolean
}

export interface AptFloor {
  level: number
  x1: number; y1: number; x2: number; y2: number
  /** slab: on grade or suspended concrete. joists: a wood floor. */
  kind: 'slab' | 'suspended-slab' | 'joists'
}

/**
 * A fixture laid out in a suite: a toilet, the tub, the kitchen run, the
 * washer and dryer. Its back is to a wall; `faceX, faceY` is the way its front
 * faces on the plan (a unit vector).
 */
export interface AptFixture {
  /** Catalog type (data/objectCatalog). */
  type: string
  label: string
  /** Centre, mm. */
  x: number; y: number
  faceX: number; faceY: number
  /** Along the wall, out from it, and tall, mm (tall left out: the catalog's). */
  wMm: number; dMm: number; hMm?: number
  level: number
  /** The suite it is in. */
  suite: string
}

/** A balcony off a suite's outside wall, on the wall's centreline, mm. */
export interface AptBalcony {
  x1: number; y1: number; x2: number; y2: number
  level: number
  depthMm: number
  /** The same balcony on every floor above. */
  stack: boolean
  suite: string
}

export interface ApartmentLayout {
  widthMm: number
  depthMm: number
  /** Levels from the ground up: podium first if there is one. */
  levels: number
  /** The first level that is wood. */
  firstWoodLevel: number
  /** What the ground floor is. */
  ground: AptGround
  /** Parkade levels below grade (levels -1 down to -belowGrade). */
  belowGrade: number
  walls: AptWall[]
  openings: PlanOpening[]
  rooms: PlanRoom[]
  floors: AptFloor[]
  totalSuites: number
  /** The suites are left for the user to lay out (ApartmentProgram.suitesByHand). */
  byHand?: boolean
  summary: string[]
  /**
   * The boxes the building is made of, main box first, the way a drawn project
   * takes them (see drawnProject's wings). Left out, one box widthMm x depthMm.
   */
  boxes?: FootprintBox[]
  /** Where each box sits, the main box's top-left at the origin. */
  rects?: Rect[]
  /** What is laid out inside the suites: the kitchens, baths, laundry. */
  fixtures?: AptFixture[]
  /** One a suite, off the living room, on the first floor up off the ground; they stack. */
  balconies?: AptBalcony[]
}

// ─── Standard sizes ──────────────────────────────────────────────────────────

/** A 1-bed suite, 24 x 28: the common rental module. */
const SUITE_W = 24 * FT
const SUITE_D = 28 * FT
/** BCBC asks 1100 mm; a double-loaded corridor is built at about 6 ft. */
const CORRIDOR = 6 * FT
/** End bays: an exit stair (two 44" flights and a landing) fits in 12 x 22. */
const BAY = 12 * FT
/**
 * The core bay with the elevator in the centre: the shaft with its framed wall
 * round it (about 12'-1" across) and a 3 ft way past it to the electrical room
 * behind.
 */
const CENTRE_CORE_W = 16 * FT
const STAIR_D = 22 * FT
const STAIR_W = 44 * IN
const STAIR_RUN = 10 * FT
/**
 * THE EXIT STAIRS RUN THE WAY THE CORRIDOR DOES (Mitchell, 14 Dec 2026: "they
 * usually go the same direction as the hallway that leads to them ... each
 * floor is two sets of stairs and a landing at that landing is the window").
 *
 * Each end bay of the straight bar is 20 ft. The corridor carries on 4 ft past
 * the last suites to the stair door, straight ahead in the corridor's line,
 * and the shaft fills the 16 ft to the end wall: two 44" flights side by side
 * that double back, the floor landing inside the door and the mid landing
 * against the end wall, where the window is. 9 ft across, centre to centre.
 */
const END_BAY = 20 * FT
const SHAFT_L = 16 * FT
const SHAFT_W = 9 * FT
/** An exit stair's run, BCBC 3.4.6.8: 280 mm at the least. */
const STAIR_TREAD = 280
/** At grade, the exit passage from the stair out through the end wall. */
const PASS_W = 4 * FT
/**
 * FLOOR TO FLOOR, 9'-8" (Mitchell said yes, 14 Dec 2026, to the City of
 * Vancouver Housing Design and Technical Guidelines' recommended 2946 mm). The
 * ceiling is that less the floor over it: about 8'-7", over the guideline's 8'
 * clear. A described apartment frames at this unless a wall height was given.
 */
export const APT_STOREY_M = 2.946
export const APT_CEILING_M = Math.round((APT_STOREY_M - 0.32) * 1000) / 1000
/** The storey the stairs are laid out for. */
const NOMINAL_STOREY_M = APT_STOREY_M
/** Both flights and the mid landing, end to end: the floor landing is the floor inside the door. */
const STAIR_LEN = Math.round(solveStair({
  totalRiseM: NOMINAL_STOREY_M, shape: 'switchback', treadM: STAIR_TREAD / 1000, widthM: STAIR_W / 1000,
}).footprint.lengthM * 1000)
/** The standpipe: a 6" combined sprinkler and standpipe riser (NFPA 14), 168 mm outside. */
const STANDPIPE_OD = 168
/** The parkade's electrical and mechanical rooms: each this deep across the west end bay. */
const SVC_D = 10 * FT
/** A suite floor's electrical closet, in the core off the corridor. */
const CLOSET_W = 54 * IN, CLOSET_D = 5 * FT
/** From a wall's centreline to the back of what hangs on it: half a party wall. */
const EXT_OFF = 120
const BED_W = 12 * FT
const BED_D = 13 * FT
const BATH_W = 8 * FT
const BATH_D = 8 * FT

const DOOR = {
  suite: { w: 36 * IN, h: 80 * IN },
  interior: { w: 30 * IN, h: 80 * IN },
  bath: { w: 28 * IN, h: 80 * IN },
  exit: { w: 36 * IN, h: 80 * IN },
  entry: { w: 72 * IN, h: 84 * IN },
  // A parkade's way in is a roll-up gate, two cars wide: far wider than a
  // house's garage door (Mitchell, 14 Dec 2026).
  parkade: { w: 20 * FT, h: 8 * FT },
}
/**
 * A two-way parkade ramp: 20' wide, and 82' long, so that it climbs a storey
 * to code: 10% over its first 6.1 m, then 12.5% at most (services/rampCode;
 * it was 66', about 14.4%, until Mitchell said "Bring them to code", 18 Dec
 * 2026). 24.79 m takes a 2.946 m storey to code; 82' rounds it up.
 */
const RAMP = { w: 20 * FT, run: 82 * FT }
/**
 * Separate in and out ramps: each one lane, one way, 12' wide, side by side
 * with a curb between. Kitchener's parking structure guideline asks 3.04 m at
 * least for a one-way ramp and 6.10 m for two-way; Vancouver's parking design
 * supplement 3.6 m for a ramp serving 19 spaces or fewer and 6.1 m for 20 or
 * more. The 12' lane and the 500 mm curb (Kitchener's centre median on a
 * two-way curved ramp) are drafting choices.
 */
const RAMP_ONE_WAY = { w: 12 * FT, curb: 500 }
const WIN = {
  bedroom: { w: 36 * IN, h: 48 * IN, sill: 0.61 },
  living: { w: 72 * IN, h: 60 * IN, sill: 0.46 },
  stair: { w: 24 * IN, h: 48 * IN, sill: 0.91 },
  // At the mid landing, half a storey up (about 1.47 m at 9'-8" floor to
  // floor): the sill just over the landing, the head under the ceiling.
  landing: { w: 36 * IN, h: 30 * IN, sill: 1.6 },
}

export const APT_MAX_WOOD = 6

/**
 * How the ramps between parkade levels run. Each level down has its own ramp
 * (a parkade of three levels has three: in from grade, P1 to P2, P2 to P3).
 *  - stacked: one two-way ramp a level, each in the same place under the one
 *    above, climbing the same way.
 *  - switchback: one two-way ramp a level, each turned the other way from the
 *    one above, so you come off one and turn round onto the next.
 *  - split: a one-way ramp down and a one-way ramp up a level, side by side
 *    on a curb and sloping opposite ways, so traffic goes round one way.
 */
export type AptRampLayout = 'stacked' | 'switchback' | 'split'

type Pt = { x: number; y: number }

/**
 * The rest of one suite, in its own frame (see suiteFitOut): `at(u, v)` is the
 * plan point u along the corridor from the bedroom-side party wall and v in
 * from the outside edge. Adds the patio door (in place of the living window),
 * the balcony, and with `rooms` the closets, laundry and fixtures.
 */
function fitSuite(o: {
  at: (u: number, v: number) => Pt
  widthMm: number
  depthMm: number
  shellHalfMm: number
  level: number
  name: string
  rooms: boolean
  balcony: boolean
  walls: AptWall[]
  openings: PlanOpening[]
  fixtures: AptFixture[]
  balconies: AptBalcony[]
  /** The bedroom's width: 0 for a studio. Left out, the plan's 12'. */
  bedWMm?: number
  /** A two-bed's second bedroom, at the far party wall. */
  bed2WMm?: number
  /** Inside wall thickness. Left out, a 2x4. */
  insideThicknessMm?: number
  /** The longest the balcony runs along the wall, centred on the patio door. Left out, the living room's wall. */
  balconyMaxMm?: number
}) {
  const { at, level, name } = o
  const bedW = o.bedWMm ?? BED_W
  const axis = (du: number, dv: number): 'x' | 'y' => {
    const A = at(0, 0), B = at(du, dv)
    return Math.abs(B.x - A.x) >= Math.abs(B.y - A.y) ? 'x' : 'y'
  }
  const face = (f: Facing): Pt => {
    const [du, dv] = f === 'u+' ? [1, 0] : f === 'u-' ? [-1, 0] : f === 'v+' ? [0, 1] : [0, -1]
    const A = at(0, 0), B = at(du * 1000, dv * 1000)
    const L = Math.hypot(B.x - A.x, B.y - A.y) || 1
    return { x: (B.x - A.x) / L, y: (B.y - A.y) / L }
  }
  // The patio door onto the balcony, where the living window was.
  const patio = patioOf({ widthMm: o.widthMm, bedWMm: bedW, bed2WMm: o.bed2WMm })
  const P = at(patio.u, 0)
  o.openings.push({
    type: 'door', subtype: 'Patio Slider', label: `${name} patio door`, x: P.x, y: P.y, along: axis(1, 0),
    widthMm: FIT.patio.w, heightMm: FIT.patio.h, level, exterior: true,
  })
  if (o.balcony) {
    const half = Math.min((patio.balconyU2 - patio.balconyU1) / 2, (o.balconyMaxMm ?? Infinity) / 2)
    const A = at(patio.u - half, o.shellHalfMm), B = at(patio.u + half, o.shellHalfMm)
    o.balconies.push({ x1: A.x, y1: A.y, x2: B.x, y2: B.y, level, depthMm: FIT.balconyDepthMm, stack: true, suite: name })
  }
  if (!o.rooms) return
  const entryU = o.widthMm - BATH_W - DOOR.suite.w / 2 - 6 * IN
  const f = suiteFitOut({
    widthMm: o.widthMm, depthMm: o.depthMm, shellHalfMm: o.shellHalfMm,
    bedWMm: bedW, bedDMm: BED_D, bathWMm: BATH_W, bathDMm: BATH_D,
    ...(o.bed2WMm ? { bed2WMm: o.bed2WMm } : {}),
    offPartMm: offPartitionMm(o.insideThicknessMm),
    entryU, entryWMm: DOOR.suite.w,
  })
  for (const w of f.walls) {
    const A = at(w.u1, w.v1), B = at(w.u2, w.v2)
    o.walls.push({ x1: A.x, y1: A.y, x2: B.x, y2: B.y, level, kind: 'partition' })
  }
  for (const d of f.doors) {
    const C = at(d.u, d.v)
    o.openings.push({
      type: 'door', subtype: d.subtype, label: `${name} ${d.name} door`, x: C.x, y: C.y,
      along: d.along === 'u' ? axis(1, 0) : axis(0, 1), widthMm: d.wMm, heightMm: d.hMm, level,
      ...(d.into ? { swingInto: at(d.into.u, d.into.v) } : {}),
    })
  }
  for (const x of f.fixtures) {
    const C = at(x.u, x.v)
    const F = face(x.facing)
    o.fixtures.push({
      type: x.type, label: `${name} ${x.name}`, x: C.x, y: C.y, faceX: F.x, faceY: F.y,
      wMm: x.wMm, dMm: x.dMm, ...(x.hMm ? { hMm: x.hMm } : {}), level, suite: name,
    })
  }
}

export function planApartment(p: ApartmentProgram): ApartmentLayout {
  // The main entrance is dressed once the building is laid out (mainEntry).
  const plan = dressMainEntry(p.shape ? planShapedApartment(p, p.shape) : planBar(p), p.entry ?? 'vestibule', p.shellThicknessMm / 2)
  if (p.parkadeDoors !== 'plain') pressedSteelOffParkade(plan)
  return plan
}

/** A straight building: one corridor down the middle. */
function planBar(p: ApartmentProgram): ApartmentLayout {
  const wood = Math.max(1, Math.min(APT_MAX_WOOD, Math.round(p.woodStoreys)))
  const per = Math.max(2, Math.min(40, Math.round(p.suitesPerFloor)))
  const nFront = Math.ceil(per / 2)
  const nBack = per - nFront
  const ground = groundOf(p)
  const concrete = ground === 'concrete', steel = ground === 'steel'
  // The elevator is in the middle of the building, in a core between the front
  // suites, whatever it stands on; the parkade ramps run past it.
  const nL = Math.floor(nFront / 2)
  const centre = p.elevatorAt === 'centre'
  // The core bay: the elevator lobby, or in the centre the shaft and the way past it.
  const coreW = centre ? CENTRE_CORE_W : BAY
  const W = 2 * END_BAY + coreW + nFront * SUITE_W
  const D = 2 * SUITE_D + CORRIDOR
  // The back row has one suite fewer when the count is odd: those suites are wider.
  const backW = (W - 2 * END_BAY) / nBack
  const s = p.shellThicknessMm / 2
  // Wood starts one up over a podium or a steel ground floor.
  const firstWood = ground === 'wood' ? 0 : 1
  const levels = firstWood + wood
  // Suites start at grade unless a concrete podium is there.
  const suiteStart = concrete ? 1 : 0
  // A parkade can only go down under a podium or a steel ground floor.
  const below = ground !== 'wood' ? Math.max(0, Math.min(MAX_BELOW_GRADE, Math.round(p.parkadeLevels ?? 0))) : 0
  /** Whether a room or service goes in (see AptExtra). */
  const has = (x: AptExtra) => !p.leaveOut?.includes(x)
  // The core in the middle of the front row, and the shaft at its outside end.
  const coreX1 = END_BAY + nL * SUITE_W, coreX2 = coreX1 + coreW, coreCx = (coreX1 + coreX2) / 2
  const hoistD = HOISTWAY_OUTSIDE_M.d * 1000, hoistW = HOISTWAY_OUTSIDE_M.w * 1000
  const furr = FRAMED_T * 1000
  // Front: the shaft at the outside wall, its door to the lobby in front of it.
  // Centre: against the west side of the core, its boarded face on the
  // corridor wall's line, the door straight onto the corridor.
  const lift = centre
    ? { x: coreX1 + EXT_OFF + furr + hoistW / 2, y: SUITE_D - furr - hoistD / 2, face: { x: coreX1 + EXT_OFF + furr + hoistW / 2, y: SUITE_D + CORRIDOR / 2 } }
    : { x: coreCx, y: s + furr + hoistD / 2 + 6 * IN, face: { x: coreCx, y: SUITE_D } }
  /** The boarded faces of the wall framed round the shaft, west and east, in the centre core. */
  const liftW = lift.x - hoistW / 2 - furr, liftE = lift.x + hoistW / 2 + furr
  const elevator = (level: number, label: string): PlanOpening =>
    ({ type: 'elevator', subtype: '', label, x: lift.x, y: lift.y, along: 'x', widthMm: 7 * FT, heightMm: 0, level, faceTo: lift.face })
  // The front row's suites, either side of the core when there is one.
  const frontSpans: Array<[number, number]> = Array.from({ length: nFront }, (_, i) => {
    const x1 = i >= nL ? coreX2 + (i - nL) * SUITE_W : END_BAY + i * SUITE_W
    return [x1, x1 + SUITE_W]
  })
  const frontLines = [...new Set([...frontSpans.flat(), END_BAY, W - END_BAY, coreX1, coreX2])].sort((m, n) => m - n)

  const walls: AptWall[] = []
  const openings: PlanOpening[] = []
  const rooms: PlanRoom[] = []
  const floors: AptFloor[] = []
  const fixtures: AptFixture[] = []
  const balconies: AptBalcony[] = []
  // Balconies start on the first floor up off the ground and stack from there.
  const balconyLevel = Math.max(1, firstWood)

  const cy1 = SUITE_D          // corridor, front face line
  const cy2 = SUITE_D + CORRIDOR
  const xL = END_BAY, xR = W - END_BAY // the suites run between these

  // THE EXIT STAIRS, one at each end, in the corridor's line. `inner` is the
  // shaft's wall with the door in it, `end` the end wall the mid landing is
  // against, `dir` the way from the door to the end wall. At grade each lets
  // out through an exit passage, diagonally opposite: the west one at the
  // back, the east one at the front.
  const cyc = (cy1 + cy2) / 2
  const yA = cyc - SHAFT_W / 2, yB = cyc + SHAFT_W / 2
  // THE MAIN ENTRANCE: in the front wall, or the west end wall (mainEntry
  // dresses it). Over a concrete podium the lobby is at grade, a band across
  // the front from the west end to the elevator core, deep enough to stand
  // 1 500 mm clear in front of the elevator door; it used to be named on the
  // first wood storey, with no way in, and the front door opened into the parkade.
  const endEntry = p.entryWall === 'end'
  const LB = Math.max(16 * FT, Math.ceil((centre ? 0 : lift.y + hoistD / 2 + 1500) / FT) * FT)
  const stairs = [
    { side: 'west', inner: SHAFT_L, end: s, dir: -1, face: 2 * s, exitY: yB, passY: yB + PASS_W },
    { side: 'east', inner: W - SHAFT_L, end: W - s, dir: 1, face: W - 2 * s, exitY: yA, passY: yA - PASS_W },
  ] as const
  type Stair = typeof stairs[number]
  /** From the end wall to the shaft's inner wall, in plan order. */
  const span = (st: Stair): [number, number] => st.dir < 0 ? [s, st.inner] : [st.inner, W - s]
  /** The shaft's three inside walls on one level. */
  const stairShaft = (lv: number) => {
    for (const st of stairs) {
      const [a, b] = span(st)
      walls.push({ x1: a, y1: yA, x2: b, y2: yA, level: lv, kind: 'stair-core' })
      walls.push({ x1: a, y1: yB, x2: b, y2: yB, level: lv, kind: 'stair-core' })
      walls.push({ x1: st.inner, y1: yA, x2: st.inner, y2: yB, level: lv, kind: 'stair-core' })
    }
  }
  /** The door at the end of the corridor, straight on into the stair. */
  const stairDoor = (st: Stair, lv: number, label: string) =>
    door(st.inner, cyc, 'y', lv, DOOR.exit, label, '45 min rated', false,
      { x: st.inner + st.dir * 3 * FT, y: cyc }, { x: st.inner, y: yA })
  /**
   * One storey of stair: two flights doubling back side by side, running the
   * way the corridor does, the mid landing against the end wall.
   */
  const stairRun = (st: Stair, lv: number, label: string) =>
    openings.push({
      type: 'stairs', subtype: 'Switchback', label,
      x: st.face - st.dir * (STAIR_LEN / 2 + 20), y: cyc, along: 'x',
      widthMm: 2 * STAIR_W + 40, heightMm: 0, level: lv, runMm: STAIR_LEN,
      flightWidthMm: STAIR_W, treadMm: STAIR_TREAD, faceTo: { x: st.end, y: cyc },
    })
  /** The window at the mid landing, in the end wall. */
  const landingWindow = (st: Stair, lv: number) => {
    if (hasStairWindow(p, lv)) win(st.end, cyc, 'y', lv, WIN.landing, `Stair landing window (${st.side})`)
  }
  /**
   * THE STANDPIPE (Mitchell, 14 Dec 2026: "the big sprinkler stack that goes
   * through from top to bottom ... right at that middle landing each floor"):
   * one length a level in the corner of the mid landing, so the levels stack
   * into one riser from the bottom of the parkade to the top floor.
   */
  const standpipe = (st: Stair, lv: number) => has('standpipes') && fixtures.push({
    type: 'standpipe', label: `Standpipe (${st.side}, ${lv < 0 ? `P${-lv}` : `floor ${lv + 1}`})`,
    x: st.face - st.dir * (STANDPIPE_OD / 2 + 40), y: yA + 100 + STANDPIPE_OD / 2 + 40,
    faceX: -st.dir, faceY: 0, wMm: STANDPIPE_OD, dMm: STANDPIPE_OD, level: lv, suite: '',
  })
  /**
   * At grade the stair lets out to the outside: from its floor landing through
   * the shaft wall into a short exit passage, and out through the end wall.
   */
  const stairExit = (st: Stair, lv: number, cast: boolean) => {
    const kind: AptWallKind = cast ? 'stair-core' : 'corridor'
    const [a, b] = span(st)
    const ey = st.exitY, py = st.passY, my = (ey + py) / 2
    walls.push(
      { x1: a, y1: py, x2: b, y2: py, level: lv, kind },
      { x1: st.inner, y1: ey, x2: st.inner, y2: py, level: lv, kind },
    )
    rooms.push({ name: `Exit passage (${st.side})`, level: lv, x1: st.dir < 0 ? 0 : st.inner, y1: Math.min(ey, py), x2: st.dir < 0 ? st.inner : W, y2: Math.max(ey, py) })
    const dx = st.inner + st.dir * (100 + STAIR_W / 2)
    door(dx, ey, 'x', lv, DOOR.exit, `Exit stair door (${st.side}, to exit passage)`, '45 min rated', false,
      { x: dx, y: my }, { x: st.inner, y: ey })
    door(st.end, my, 'y', lv, DOOR.exit, `Exit door (${st.side})`, 'Hinged Single', true,
      { x: st.end + st.dir * OUT, y: my }, { x: st.end, y: py })
  }
  /** The parkade gate in the east wall, behind the east stair. */
  const gateY = (yB + D - s) / 2
  /**
   * Where each way into the parkade goes: the east end wall behind the east
   * stair first, then the middle of the back wall, then the west end wall
   * (or the back at a quarter where the service rooms fill the west bay).
   * `ramp` is where an entry ramp from grade sits, running out from the wall.
   */
  const gateSpots = (lv: number) => {
    const n = Math.max(1, Math.min(3, Math.round(p.parkadeEntrances ?? 1)))
    const svcHere = has('service-rooms') && ((concrete && lv === 0) || (!concrete && lv === -1))
    const westClear = !svcHere || gateY + DOOR.parkade.w / 2 + FT < D - s - 2 * SVC_D
    const spots = [
      { x: W - s, y: gateY, along: 'y' as const, ramp: { x: W + RAMP.run / 2, y: gateY, along: 'x' as const }, face: { x: W, y: gateY } },
      { x: W / 2, y: D - s, along: 'x' as const, ramp: { x: W / 2, y: D + RAMP.run / 2, along: 'y' as const }, face: { x: W / 2, y: D } },
      westClear
        ? { x: s, y: gateY, along: 'y' as const, ramp: { x: -RAMP.run / 2, y: gateY, along: 'x' as const }, face: { x: 0, y: gateY } }
        : { x: W / 4, y: D - s, along: 'x' as const, ramp: { x: W / 4, y: D + RAMP.run / 2, along: 'y' as const }, face: { x: W / 4, y: D } },
    ]
    return spots.slice(0, n)
  }
  /** The gates (and, below grade, their ramps) on one level. */
  const parkadeGates = (lv: number, withRamp: boolean) => {
    gateSpots(lv).forEach((g, i) => {
      const tag = i ? ` ${i + 1}` : ''
      door(g.x, g.y, g.along, lv, DOOR.parkade, `Parkade gate${tag}`, 'Roll-up Gate', true)
      if (withRamp) {
        openings.push({ type: 'ramp', subtype: '', label: `Parkade entry ramp${tag}`, x: g.ramp.x, y: g.ramp.y, along: g.ramp.along, widthMm: RAMP.w, heightMm: 0, level: lv, runMm: RAMP.run, faceTo: g.face })
      }
    })
  }

  // SERVICES (Mitchell, 14 Dec 2026: "are the electrical closets in on each
  // floor there's also a fire extinguisher per floor or 2 and a mechanical and
  // electrical room usually in the parkade").
  /** A fire extinguisher on a wall, its back on the wall's face. */
  const extinguisher = (x: number, y: number, faceX: number, faceY: number, level: number, label: string) =>
    has('extinguishers') && fixtures.push({ type: 'fire-extinguisher', label, x: x + faceX * EXT_OFF, y: y + faceY * EXT_OFF, faceX, faceY, wMm: 230, dMm: 180, level, suite: '' })
  /** Two on a parkade level: on each stair shaft's parkade face, beside its door. */
  const parkadeExtinguishers = (lv: number, tag: string) => {
    for (const st of stairs) extinguisher(st.inner, cyc - st.dir * 3 * FT, -st.dir, 0, lv, `Fire extinguisher (${st.side}${tag})`)
  }
  /** The parkade's electrical and mechanical rooms: block rooms in the back of the west end bay, behind the west stair. */
  const serviceRooms = (lv: number) => {
    if (!has('service-rooms')) return
    const y2 = D - s, ym = y2 - SVC_D, y1 = ym - SVC_D
    walls.push(
      { x1: s, y1, x2: xL, y2: y1, level: lv, kind: 'service-room' },
      { x1: s, y1: ym, x2: xL, y2: ym, level: lv, kind: 'service-room' },
      { x1: xL, y1, x2: xL, y2, level: lv, kind: 'service-room' },
    )
    rooms.push({ name: 'Electrical room', level: lv, x1: 0, y1, x2: xL, y2: ym })
    rooms.push({ name: 'Mechanical room', level: lv, x1: 0, y1: ym, x2: xL, y2 })
    // Both doors open out, into the parkade.
    door(xL, (y1 + ym) / 2, 'y', lv, DOOR.exit, 'Electrical room door', 'Hinged Single', false, { x: xL + 3 * FT, y: (y1 + ym) / 2 }, { x: xL, y: y1 })
    door(xL, (ym + y2) / 2, 'y', lv, DOOR.exit, 'Mechanical room door', 'Hinged Single', false, { x: xL + 3 * FT, y: (ym + y2) / 2 }, { x: xL, y: y2 })
    // What is in them: the main distribution panel and the meters; the hot water.
    fixtures.push(
      { type: 'panel-box', label: 'Main distribution panel', x: s + EXT_OFF + 60, y: (y1 + ym) / 2 - 2 * FT, faceX: 1, faceY: 0, wMm: 900, dMm: 300, hMm: 1900, level: lv, suite: 'Electrical room' },
      { type: 'panel-box', label: 'Meter bank', x: s + EXT_OFF + 60, y: (y1 + ym) / 2 + 2 * FT, faceX: 1, faceY: 0, wMm: 900, dMm: 250, hMm: 1200, level: lv, suite: 'Electrical room' },
      { type: 'water-heater', label: 'Domestic hot water tank 1', x: s + 500, y: ym + 900, faceX: 1, faceY: 0, wMm: 700, dMm: 700, hMm: 1800, level: lv, suite: 'Mechanical room' },
      { type: 'water-heater', label: 'Domestic hot water tank 2', x: s + 500, y: ym + 1800, faceX: 1, faceY: 0, wMm: 700, dMm: 700, hMm: 1800, level: lv, suite: 'Mechanical room' },
    )
  }
  /**
   * AT GRADE, A GARBAGE / RECYCLING ROOM AND A BIKE ROOM (Mitchell said yes,
   * 14 Dec 2026, to what the City of Vancouver housing guidelines ask for).
   * The garbage room is the east end bay's front, a double door out through
   * the front wall for pickup. The bike room is by the lobby: over wood or
   * steel, the west end bay's back across the corridor's end from it; over a
   * concrete podium, where that bay is service rooms, a block room in the
   * parkade's front corner beside the lobby.
   */
  const gradeRooms = (lv: number, podium: boolean) => {
    const east = stairs[1]
    const gy2 = east.passY // the front room ends at the east exit passage
    if (has('garbage')) {
      rooms.push({ name: 'Garbage / recycling', level: lv, x1: xR, y1: 0, x2: W, y2: podium ? gy2 : yA })
      door((xR + W) / 2, 0, 'x', lv, DOOR.entry, 'Garbage room door (outside, pickup)', 'Hinged Double', true, { x: (xR + W) / 2, y: -OUT })
    }
    if (podium && has('garbage')) {
      walls.push(
        { x1: xR, y1: s, x2: xR, y2: gy2, level: lv, kind: 'service-room' },
        { x1: xR, y1: gy2, x2: east.inner, y2: gy2, level: lv, kind: 'service-room' },
      )
      door(xR, gy2 / 2, 'y', lv, DOOR.exit, 'Garbage room door', 'Hinged Single', false, { x: xR - 3 * FT, y: gy2 / 2 }, { x: xR, y: s })
    }
    if (!has('bikes')) return
    if (podium) {
      // Behind the lobby in the west end bay, up to the stair shaft; its door
      // out to the parkade.
      const by1 = LB, by2 = yA, my = (by1 + by2) / 2
      walls.push(
        { x1: xL, y1: by1, x2: xL, y2: by2, level: lv, kind: 'service-room' },
        { x1: stairs[0].inner, y1: by2, x2: xL, y2: by2, level: lv, kind: 'service-room' },
      )
      rooms.push({ name: 'Bike room', level: lv, x1: 0, y1: by1, x2: xL, y2: by2 })
      door(xL, my, 'y', lv, DOOR.exit, 'Bike room door', 'Hinged Single', false, { x: xL + 3 * FT, y: my }, { x: xL, y: by1 })
    } else {
      rooms.push({ name: 'Bike room', level: lv, x1: 0, y1: yB, x2: xL, y2: D })
    }
  }
  /**
   * THE LOBBY AT GRADE OVER A CONCRETE PODIUM: across the front from the west
   * end to the far side of the elevator core, the elevator's door in it (with
   * the elevator in the centre, a hall back to it past the shaft). Walled off
   * from the parkade round it by a 1.5 h separation (BCBC 3.3.5.6(1)). The
   * front door is in the front between the west end and the core, or in the
   * west end wall.
   */
  const podiumLobby = () => {
    const lv = 0
    const sep = (x1: number, y1: number, x2: number, y2: number) => walls.push({ x1, y1, x2, y2, level: lv, kind: 'garage-separation' })
    rooms.push({ name: 'Lobby', level: lv, x1: 0, y1: 0, x2: coreX2, y2: LB })
    if (centre) {
      sep(s, LB, coreX1, LB)
      sep(coreX1, LB, coreX1, cy2)
      sep(coreX1, cy2, coreX2, cy2)
      sep(coreX2, s, coreX2, cy2)
      rooms.push({ name: 'Elevator lobby', level: lv, x1: coreX1, y1: LB, x2: coreX2, y2: cy2 })
    } else {
      sep(s, LB, coreX2, LB)
      sep(coreX2, s, coreX2, LB)
    }
    // The way in from the parkade: into the elevator's hall, or the lobby by the elevator.
    if (centre) door(coreX1, (LB + cy2) / 2, 'y', lv, DOOR.exit, 'Parkade door (to the elevator lobby)', 'Hinged Single', false, { x: coreX1 + 3 * FT, y: (LB + cy2) / 2 }, { x: coreX1, y: cy2 })
    else door(coreX1 - 4 * FT, LB, 'x', lv, DOOR.exit, 'Parkade door (to the lobby)', 'Hinged Single', false, { x: coreX1 - 4 * FT, y: LB - 3 * FT }, { x: coreX1, y: LB })
    const fx = nL > 0 ? (xL + coreX1) / 2 : xL / 2
    if (endEntry) door(0, LB / 2, 'y', lv, DOOR.entry, 'Front entrance (lobby)', 'Hinged Double', true, { x: -OUT, y: LB / 2 })
    else door(fx, 0, 'x', lv, DOOR.entry, 'Front entrance (lobby)', 'Hinged Double', true, { x: fx, y: -OUT })
    // The parkade is what is left round it.
    const parks: Array<[number, number, number, number]> = centre
      ? [[xL, LB, coreX1, D], [coreX1, cy2, coreX2, D], [coreX2, 0, xR, D]]
      : [[xL, LB, coreX2, D], [coreX2, 0, xR, D]]
    for (const [x1, y1, x2, y2] of parks) rooms.push({ name: 'Parkade', level: lv, x1, y1, x2, y2 })
  }
  /** The electrical closet on a suite floor: in the core beside the elevator lobby, off the corridor, stacked floor over floor so the feeders run straight up. */
  const electricalCloset = (lv: number) => {
    if (!has('closets')) return
    const x1 = coreX1, x2 = coreX1 + CLOSET_W, y1 = cy1 - CLOSET_D
    walls.push(
      { x1: x2, y1, x2, y2: cy1, level: lv, kind: 'service-closet' },
      { x1, y1, x2, y2: y1, level: lv, kind: 'service-closet' },
    )
    rooms.push({ name: 'Electrical closet', level: lv, x1, y1, x2, y2: cy1 })
    door((x1 + x2) / 2, cy1, 'x', lv, DOOR.interior, 'Electrical closet door', 'Hinged Single', false, { x: (x1 + x2) / 2, y: cy1 - 2 * FT }, { x: x2, y: cy1 })
    fixtures.push({ type: 'panel-box', label: `Electrical closet panel (floor ${lv + 1})`, x: x1 + EXT_OFF + 60, y: (y1 + cy1) / 2, faceX: 1, faceY: 0, wMm: 500, dMm: 150, hMm: 900, level: lv, suite: 'Electrical closet' })
  }

  /**
   * THE CENTRE CORE on a suite floor: the shaft against the west side, its
   * door on the corridor; east of it a way in off the corridor to the room
   * behind the shaft, the electrical room, its panel by the door. Stacked
   * floor over floor like the closet it stands in for. Left without closets,
   * it is storage.
   */
  const centreCore = (lv: number) => {
    const elec = has('closets')
    const name = elec ? 'Electrical room' : 'Storage (core)'
    rooms.push({ name, level: lv, x1: coreX1, y1: 0, x2: coreX2, y2: cy1 })
    const dx = (liftE + coreX2) / 2
    door(dx, cy1, 'x', lv, DOOR.interior, `${name} door`, 'Hinged Single', false, { x: dx, y: cy1 - 2 * FT }, { x: coreX2, y: cy1 })
    if (elec) fixtures.push({ type: 'panel-box', label: `Electrical room panel (floor ${lv + 1})`, x: coreX2 - EXT_OFF - 60, y: cy1 - CLOSET_D / 2, faceX: -1, faceY: 0, wMm: 500, dMm: 150, hMm: 900, level: lv, suite: 'Electrical room' })
  }

  /** `into`: a point in the room it opens into. `hinge`: a point nearer its hinge jamb. */
  const door = (x: number, y: number, along: 'x' | 'y', level: number, d: { w: number; h: number }, label: string, subtype = 'Hinged Single', exterior = false, into?: Pt, hinge?: Pt) =>
    openings.push({
      type: 'door', subtype, label, x, y, along, widthMm: d.w, heightMm: d.h, level,
      ...(exterior ? { exterior: true } : {}),
      ...(into ? { swingInto: into } : {}),
      ...(hinge ? { hingeNear: hinge } : {}),
    })
  // EXITS SWING THE WAY YOU LEAVE: into the stair, and out of the building at
  // grade. Every outside door used to open in, as a house's does.
  const OUT = 1000
  const win = (x: number, y: number, along: 'x' | 'y', level: number, w: { w: number; h: number; sill: number }, label: string) =>
    openings.push({ type: 'window', subtype: 'Single Hung', label, x, y, along, widthMm: w.w, heightMm: w.h, level, sillM: w.sill })

  // ── The podium: cast walls (its shell is the drawn project), stair cores, a parkade door. ──
  if (concrete) {
    // On grade, or a suspended slab when there is parkade under it.
    floors.push({ level: 0, x1: 0, y1: 0, x2: W, y2: D, kind: below > 0 ? 'suspended-slab' : 'slab' })
    stairShaft(0)
    // The gate is in the east wall, behind the east stair: the middle of the
    // front is the elevator core.
    parkadeGates(0, false)
    // The exit stairs and the elevator start at the parkade floor; each stair
    // lets out to the outside at grade, and the lobby door is the front door.
    for (const st of stairs) {
      stairRun(st, 0, `Exit stair (${st.side})`)
      stairDoor(st, 0, `Exit stair door (${st.side}, parkade)`)
      landingWindow(st, 0)
      stairExit(st, 0, true)
    }
    openings.push(elevator(0, 'Elevator'))
    podiumLobby()
    serviceRooms(0)
    parkadeExtinguishers(0, ', parkade')
    gradeRooms(0, true)
  }

  /**
   * The ramp (or the in and out pair) from the level above down to P`k`,
   * placed on P`k`. The `i`th ramp down inside the building: a switchback
   * turns every other one round. Under a steel ground floor the band runs past
   * the elevator shaft, behind it when it is in the centre; over a concrete
   * podium it runs along the back wall, so its top lands in the parking at
   * grade and not in the lobby at the front, in line with the gate in the east
   * wall. Its top end is the east end, the gate's, unless turned round.
   */
  const rampsDown = (k: number, lv: number, i: number) => {
    const layout = p.parkadeRamps ?? 'stacked'
    // Full length to code. On a short building it runs into the end bays rather
    // than come out steeper than code (it was held a bay clear of each end).
    const run = Math.min(RAMP.run, W - 2 * FT)
    const split = layout === 'split'
    const band = split ? 2 * RAMP_ONE_WAY.w + RAMP_ONE_WAY.curb : RAMP.w
    const near = centre ? SUITE_D + 2 * FT : lift.y + hoistD / 2 + 2 * FT
    // A foot off the back wall, or less where that keeps it behind the stair shafts.
    const back = Math.max(D - s - FT - band, Math.min(yB + 100, D - s - band))
    // Along the back wall when the ramp to code is too long to pass between
    // the two stair shafts at the ends, as on a short building.
    const between = run <= W - 2 * SHAFT_L - 2 * FT
    const y0 = concrete || (!between && near < yB && near + band > yA) ? back : near
    const from = k === 1 ? 'grade' : `P${k - 1}`
    // Low end west (top east, toward the gate), or turned round.
    const ramp = (y: number, w: number, lowWest: boolean, label: string) => openings.push({
      type: 'ramp', subtype: '', label, x: coreCx, y, along: 'x', widthMm: w, heightMm: 0, level: lv, runMm: run,
      faceTo: { x: coreCx + (lowWest ? -1 : 1) * (run / 2 + 1000), y },
    })
    if (!split) {
      ramp(y0 + RAMP.w / 2, RAMP.w, !(layout === 'switchback' && i % 2 === 1), `Parkade ramp (${from} to P${k})`)
      return
    }
    // The down lane on the gate's side, so a car in off the street drives
    // straight onto it; the up lane on the other, sloping the other way.
    const lanes = [y0 + RAMP_ONE_WAY.w / 2, y0 + band - RAMP_ONE_WAY.w / 2]
    const [down, up] = Math.abs(lanes[1] - gateY) < Math.abs(lanes[0] - gateY) ? [lanes[1], lanes[0]] : lanes
    ramp(down, RAMP_ONE_WAY.w, true, `Parkade ramp down (${from} to P${k})`)
    ramp(up, RAMP_ONE_WAY.w, false, `Parkade ramp up (P${k} to ${from})`)
  }

  // ── The parkade below grade: P1 down to P3, each a level of its own. ──
  // Cast foundation walls round it, the two concrete stair shafts and the
  // elevator carried down, a slab on grade at the bottom and a suspended slab
  // over every level under it. The stairs and the elevator start at the lowest one.
  for (let k = 1; k <= below; k++) {
    const lv = -k
    floors.push({ level: lv, x1: 0, y1: 0, x2: W, y2: D, kind: k === below ? 'slab' : 'suspended-slab' })
    walls.push(
      { x1: s, y1: s, x2: W - s, y2: s, level: lv, kind: 'foundation' },
      { x1: W - s, y1: s, x2: W - s, y2: D - s, level: lv, kind: 'foundation' },
      { x1: W - s, y1: D - s, x2: s, y2: D - s, level: lv, kind: 'foundation' },
      { x1: s, y1: D - s, x2: s, y2: s, level: lv, kind: 'foundation' },
    )
    stairShaft(lv)
    for (const st of stairs) {
      stairRun(st, lv, `Exit stair (${st.side}, P${k})`)
      stairDoor(st, lv, `Exit stair door (${st.side}, P${k})`)
    }
    openings.push(elevator(lv, `Elevator (P${k})`))
    rooms.push({ name: `Parkade P${k}`, level: lv, x1: xL, y1: 0, x2: xR, y2: D })
    parkadeExtinguishers(lv, `, P${k}`)
    // Under a steel ground floor the service rooms are on P1; over a podium, at grade.
    if (k === 1 && !concrete) serviceRooms(lv)
    if (steel && k === 1) {
      // THE WAY IN, under a steel ground floor: a roll-up gate in the east
      // foundation wall, clear of the stair shaft, off a ramp down from grade.
      // The ramp is outside the building, because the ground floor over the
      // parkade is suites; it is an object, so it moves and turns like one.
      parkadeGates(lv, true)
    } else if (steel || concrete) {
      // Down a level, from the level above: under a steel ground floor from
      // P1 down, over a concrete podium from the parking at grade down.
      rampsDown(k, lv, steel ? k - 2 : k - 1)
    }
  }

  // ── Every storey of suites: wood, and steel at grade over a steel ground floor. ──
  for (let lv = suiteStart; lv < levels; lv++) {
    const firstSuite = lv === suiteStart
    if (lv > 0) {
      // The outside walls of a storey above the drawn one.
      walls.push(
        { x1: s, y1: s, x2: W - s, y2: s, level: lv, kind: 'shell' },
        { x1: W - s, y1: s, x2: W - s, y2: D - s, level: lv, kind: 'shell' },
        { x1: W - s, y1: D - s, x2: s, y2: D - s, level: lv, kind: 'shell' },
        { x1: s, y1: D - s, x2: s, y2: s, level: lv, kind: 'shell' },
      )
      floors.push({ level: lv, x1: 0, y1: 0, x2: W, y2: D, kind: firstSuite && concrete ? 'suspended-slab' : 'joists' })
    } else {
      floors.push({ level: 0, x1: 0, y1: 0, x2: W, y2: D, kind: below > 0 ? 'suspended-slab' : 'slab' })
    }

    // Corridor walls, end bay to end bay. With the elevator in the centre the
    // front one stops at the shaft: its boarded face is the corridor's wall there.
    if (centre) {
      walls.push({ x1: xL, y1: cy1, x2: liftW, y2: cy1, level: lv, kind: 'corridor' })
      walls.push({ x1: liftE, y1: cy1, x2: xR, y2: cy1, level: lv, kind: 'corridor' })
    } else walls.push({ x1: xL, y1: cy1, x2: xR, y2: cy1, level: lv, kind: 'corridor' })
    walls.push({ x1: xL, y1: cy2, x2: xR, y2: cy2, level: lv, kind: 'corridor' })

    // Suite separations: across each row, from the outside wall to the corridor.
    // Laid out by hand, only the ones round the end bays and the core: the
    // rest of each row is open for the walls between suites to be drawn.
    const keep = new Set([xL, xR, coreX1, coreX2])
    for (const x of frontLines) if (!p.suitesByHand || keep.has(x)) walls.push({ x1: x, y1: s, x2: x, y2: cy1, level: lv, kind: 'suite-separation' })
    for (let i = 0; i <= nBack; i++) {
      if (p.suitesByHand && i !== 0 && i !== nBack) continue
      const x = xL + i * backW
      walls.push({ x1: x, y1: cy2, x2: x, y2: D - s, level: lv, kind: 'suite-separation' })
    }

    // End bays: a stair at each end in its shaft, the corridor carried
    // on to its door; a room either side of that short run, the lobby front
    // left on the first storey of suites.
    stairShaft(lv)
    for (const st of stairs) {
      stairDoor(st, lv, `Exit stair door (${st.side})`)
      if (lv < levels - 1) {
        stairRun(st, lv, `Exit stair (${st.side})`)
        landingWindow(st, lv)
      }
      rooms.push({ name: `Exit stair (${st.side})`, level: lv, x1: st.dir < 0 ? 0 : st.inner, y1: yA, x2: st.dir < 0 ? st.inner : W, y2: yB })
      // The corridor's last 4 ft, to the stair door: its sides are the shaft's lines.
      const [v1, v2] = st.dir < 0 ? [st.inner, xL] : [xR, st.inner]
      walls.push({ x1: v1, y1: yA, x2: v2, y2: yA, level: lv, kind: 'corridor' })
      walls.push({ x1: v1, y1: yB, x2: v2, y2: yB, level: lv, kind: 'corridor' })
      const vx = (v1 + v2) / 2
      const [bx1, bx2] = st.dir < 0 ? [0, xL] : [xR, W]
      // At grade (no podium) the east front is the garbage room and the west
      // back the bike room: gradeRooms names them. Left out, they are storage.
      const atGrade = firstSuite && !concrete
      // Over a podium the lobby is at grade: the west front up here is storage.
      const lobbyHere = firstSuite && !concrete
      const front = st.dir < 0 ? (lobbyHere ? 'Lobby' : 'Storage') : 'Storage (east, front)'
      const back = st.dir < 0 ? 'Storage (west)' : 'Storage (east)'
      if (!(atGrade && st.dir > 0 && has('garbage'))) rooms.push({ name: front, level: lv, x1: bx1, y1: 0, x2: bx2, y2: yA })
      if (!(atGrade && st.dir < 0 && has('bikes'))) rooms.push({ name: back, level: lv, x1: bx1, y1: yB, x2: bx2, y2: D })
      const frontDoor = st.dir < 0 ? (lobbyHere ? 'Lobby door' : 'Storage door') : atGrade && has('garbage') ? 'Garbage room door' : 'Storage door (east, front)'
      const backDoor = st.dir < 0 && atGrade && has('bikes') ? 'Bike room door' : `Storage door (${st.side})`
      // The lobby's way through to the corridor is a 36" door: 850 mm clear (BCBC 3.8.3.6(2)).
      door(vx, yA, 'x', lv, frontDoor === 'Lobby door' ? DOOR.exit : DOOR.interior, frontDoor, 'Hinged Single', false, { x: vx, y: yA / 2 })
      door(vx, yB, 'x', lv, DOOR.interior, backDoor, 'Hinged Single', false, { x: vx, y: (yB + D) / 2 })
    }
    if (firstSuite && !concrete) {
      if (endEntry) door(0, yA / 2, 'y', lv, DOOR.entry, 'Front entrance', 'Hinged Double', true, { x: -OUT, y: yA / 2 })
      else door(xL / 2, 0, 'x', lv, DOOR.entry, 'Front entrance', 'Hinged Double', true, { x: xL / 2, y: -OUT })
    }
    // The core in the middle: the shaft at its outside end, a lobby in front of
    // the landing door, and the door through to the corridor.
    openings.push(elevator(lv, 'Elevator'))
    if (centre) centreCore(lv)
    else {
      rooms.push({ name: 'Elevator lobby', level: lv, x1: coreX1, y1: 0, x2: coreX2, y2: cy1 })
      door(coreCx, cy1, 'x', lv, DOOR.exit, 'Elevator lobby door', 'Hinged Single', false, { x: coreCx, y: cy1 - 3 * FT })
      electricalCloset(lv)
    }
    // Two fire extinguishers in the corridor, one near each end.
    extinguisher(xL + 3 * FT, cy1, 0, 1, lv, `Fire extinguisher (west, floor ${lv + 1})`)
    extinguisher(xR - 3 * FT, cy2, 0, -1, lv, `Fire extinguisher (east, floor ${lv + 1})`)
    // At grade, each stair lets out to the outside; the garbage and bike rooms.
    if (firstSuite && !concrete) {
      for (const st of stairs) stairExit(st, lv, false)
      gradeRooms(lv, false)
    }

    // ── The suites. ──
    let n = 0
    const suite = (x1: number, x2: number, front: boolean) => {
      n++
      const name = `Suite ${lv + 1}${String(n).padStart(2, '0')}`
      const outY = front ? 0 : D                  // its outside wall
      const corrY = front ? cy1 : cy2             // its corridor wall
      const dir = front ? 1 : -1                  // from outside toward the corridor
      rooms.push({ name, level: lv, x1, y1: Math.min(outY, corrY), x2, y2: Math.max(outY, corrY) })
      // The entry off the corridor, beside the bath. It opens into the suite,
      // hinged by the bath wall so it folds back against it. Front and back
      // rows are mirror images across the corridor, so one row is left hand
      // and the other right; each door flips on the edit rail.
      const entryX = x2 - BATH_W - DOOR.suite.w / 2 - 6 * IN
      door(entryX, corrY, 'x', lv, DOOR.suite, `${name} entry`, 'Suite Entry (20 min)', false,
        { x: entryX, y: (outY + corrY) / 2 }, { x: x2 - BATH_W, y: corrY })
      // Windows on the outside wall: bedroom and living.
      win(x1 + BED_W / 2, outY, 'x', lv, WIN.bedroom, `${name} bedroom window`)
      // The living room's patio door and balcony, the closets, the kitchen and
      // the bath's fixtures.
      fitSuite({ insideThicknessMm: p.insideThicknessMm,
        at: (u, v) => ({ x: x1 + u, y: outY + dir * v }),
        widthMm: x2 - x1, depthMm: Math.abs(corrY - outY), shellHalfMm: s, level: lv, name,
        rooms: p.suiteRooms, balcony: lv === balconyLevel,
        walls, openings, fixtures, balconies,
      })
      if (!p.suiteRooms) return
      // Bedroom on the outside wall.
      const bedY = (front ? s : D - s) + dir * BED_D
      walls.push({ x1: x1 + BED_W, y1: front ? s : D - s, x2: x1 + BED_W, y2: bedY, level: lv, kind: 'partition' })
      walls.push({ x1, y1: bedY, x2: x1 + BED_W, y2: bedY, level: lv, kind: 'partition' })
      const bedDoorX = x1 + BED_W - DOOR.interior.w / 2 - 6 * IN
      door(bedDoorX, bedY, 'x', lv, DOOR.interior, `${name} bedroom door`, 'Hinged Single', false,
        { x: bedDoorX, y: bedY - dir * BED_D / 2 }, { x: x1 + BED_W, y: bedY })
      // Bathroom by the entry, on the corridor wall.
      const bathY = corrY - dir * BATH_D
      walls.push({ x1: x2 - BATH_W, y1: corrY, x2: x2 - BATH_W, y2: bathY, level: lv, kind: 'partition' })
      walls.push({ x1: x2 - BATH_W, y1: bathY, x2, y2: bathY, level: lv, kind: 'partition' })
      const bathDoorX = x2 - BATH_W + DOOR.bath.w / 2 + 6 * IN
      door(bathDoorX, bathY, 'x', lv, DOOR.bath, `${name} bath door`, 'Hinged Single', false,
        { x: bathDoorX, y: bathY + dir * BATH_D / 2 }, { x: x2 - BATH_W, y: bathY })
    }
    if (p.suitesByHand) continue
    for (const [x1, x2] of frontSpans) suite(x1, x2, true)
    for (let i = 0; i < nBack; i++) suite(xL + i * backW, xL + (i + 1) * backW, false)
  }
  // The standpipe in each stair, every level from the bottom of the parkade to the top floor.
  for (let lv = 0 - below; lv < levels; lv++) for (const st of stairs) standpipe(st, lv)
  if (steel) for (const w of walls) if (w.level === 0) w.steel = true

  const totalSuites = per * (levels - suiteStart)
  const ft = (mm: number) => Math.round(mm / FT)
  const summary = [
    `${wood} wood storey${wood === 1 ? '' : 's'}${groundText(ground)}${below ? `, ${below} parkade level${below === 1 ? '' : 's'} below grade (P1${below > 1 ? ` to P${below}` : ''})` : ''}, ${ft(W)}' x ${ft(D)}'`,
    p.suitesByHand
      ? `Sized for about ${per} suites a floor, left open for you to lay out: draw the walls between suites, then ▦ Suite puts a studio, a one-bed or a two-bed in each space`
      : `${per} suites a floor, ${totalSuites} in all; each 24' x 28' with a 20 min rated entry door${p.suiteRooms ? ', a bedroom and a bath' : ''}`,
    `${ft(CORRIDOR)}' corridor down the middle, an exit stair at the end of it at each end${below || concrete ? ', concrete through the parkade and framed like the floor above it' : ''}: two flights a floor running the corridor's way, ${has('standpipes') ? 'the standpipe at the mid landing, ' : ''}${stairWindowText(p.stairWindowFloors).toLowerCase()}; ${centre ? 'the elevator in the centre of the building, its door on the corridor, the electrical room behind it' : 'the elevator in a core in the middle'}`,
    'Suite and corridor walls are fire separations (BCBC 3.3.1.1, 3.3.4.2): set the rated assembly on them',
    [
      ...(has('garbage') ? ['a garbage / recycling room at grade with a double door out the front for pickup'] : []),
      ...(concrete ? ['the lobby at grade, walled off from the parkade (1.5 h, BCBC 3.3.5.6)'] : []),
      ...(has('bikes') ? ['a bike room at grade by the lobby'] : []),
      `9'-8" floor to floor`,
    ].join(', ').replace(/^a/, 'A'),
  ]
  if (steel && below) summary.push(parkadeText(below, 'east', p.parkadeRamps, Math.max(1, Math.min(3, Math.round(p.parkadeEntrances ?? 1)))))
  if (concrete && below) summary.push(rampText(p.parkadeRamps, 'from the parking at grade', 'along the back wall'))
  if (fixtures.length || balconies.length) summary.splice(2, 0, fitOutSummary(p.suiteRooms))
  return { widthMm: W, depthMm: D, levels, firstWoodLevel: firstWood, ground, belowGrade: below, walls, openings, rooms, floors, totalSuites, ...(p.suitesByHand ? { byHand: true } : {}), summary, fixtures, balconies }
}

// ─── L, U and T buildings ────────────────────────────────────────────────────

/**
 * CLEAR SPACE ROUND A SHAPED BUILDING'S WINGS. These are drafting choices for
 * a building that reads as designed, not code minimums (Mitchell, 15 Dec 2026:
 * "one or two of them have their balconies squished into the other because
 * there's no space consideration").
 */
export const WING_CLEAR = {
  /** A U's arms: their inside walls at least this far apart, 36' between balcony fronts. */
  courtMm: 48 * FT,
  /** Round a balcony's ends and front: no other wing, and no balcony off another face, nearer than this. */
  balconyMm: 4 * FT,
  /** A window no nearer than this to the face of a wing that meets its wall at an inside corner. */
  windowMm: 6 * FT,
}

/** A corner suite runs this far down the side of the building from the front corner. */
const CORNER_L = 40 * FT
/** The longest a balcony on a shaped building runs: wider suites keep a balcony the size of the rest. */
const BALCONY_MAX = 12 * FT


/**
 * AN L, A U OR A T: WINGS ROUND A CORE.
 *
 * A shaped mid-rise is the same double-loaded corridor, bent. Each straight
 * run is a WING: suites either side of the corridor, exactly as the plain bar
 * lays them out, with an exit stair in an end bay at its far end. Where two
 * wings meet there is a CORE, a square as deep as a wing, that the corridor
 * turns through: the lobby on the front (the building's front door on the
 * first wood storey), the elevator and a garbage / storage room in the two
 * corners the corridor leaves.
 *
 *   L                     U                         T
 *   | wing A | core |     | core | base | core |    | wing W | core | wing E |
 *            | wing |     | wing |      | wing |             | stem |
 *            |  B   |     |  L   |      |  R   |             |      |
 *
 * Every wing ends in an exit stair, so an L or a U has two and a T has three,
 * and no one is ever dead-ended. Over a podium the stair cores and the elevator
 * go down to the parkade, and the parkade levels below grade follow the
 * building's outline.
 *
 * Every wing is drawn in its own frame, u along the corridor and v across it
 * (v = 0 its front outside face), then turned and placed. Same sizes as the
 * bar, so a suite in an L is the same 24 x 28 as one in a rectangle.
 */
function planShapedApartment(p: ApartmentProgram, shape: AptShape): ApartmentLayout {
  const wood = Math.max(1, Math.min(APT_MAX_WOOD, Math.round(p.woodStoreys)))
  const nWings = shape === 'L' ? 2 : 3
  // Two suites a wing at least: one each side of its corridor.
  const per = Math.max(2 * nWings, Math.min(40, Math.round(p.suitesPerFloor)))
  const D = 2 * SUITE_D + CORRIDOR
  const a = SUITE_D, b = SUITE_D + CORRIDOR
  const s = p.shellThicknessMm / 2
  const ground = groundOf(p)
  const concrete = ground === 'concrete', steel = ground === 'steel'
  const firstWood = ground === 'wood' ? 0 : 1
  const levels = firstWood + wood
  const suiteStart = concrete ? 1 : 0
  const below = ground !== 'wood' ? Math.max(0, Math.min(MAX_BELOW_GRADE, Math.round(p.parkadeLevels ?? 0))) : 0

  type Pt = { x: number; y: number }
  interface Wing {
    name: string
    suites: number
    /** Length along the corridor. */
    len: number
    /** An end bay with an exit stair at u = 0, at u = len. */
    bayStart: boolean
    bayEnd: boolean
    /** Local (u, v) to the sheet. */
    at: (u: number, v: number) => Pt
    /** True when u runs across the sheet (x), false when it runs down (y). */
    uAlongX: boolean
  }
  interface Core {
    x: number
    open: { w: boolean; e: boolean }
    /** The side of the core that is an outside wall: an outside corner of the building. */
    outer?: 'w' | 'e'
    /** A corner suite and a suite beside it down the outside side, wrapping the corner. */
    wrap?: boolean
    /** How many of the front's slots are suites on a floor without the lobby. */
    fronts?: number
  }

  // The front row runs the wing's full length, over the end bay; the back row
  // stops at the stair. The front gets the odd suite, so both rows come out
  // about a suite wide instead of one suite stretched across two.
  const wingLen = (suites: number, bays: number) => Math.max(Math.ceil(suites / 2) * SUITE_W, Math.floor(suites / 2) * SUITE_W + bays * BAY)
  // Share the suites out: the bar along the front gets the odd one.
  const share = (n: number, k: number): number[] => {
    const base = Math.floor(n / k)
    return Array.from({ length: k }, (_, i) => base + (i < n % k ? 1 : 0))
  }

  const wings: Wing[] = []
  const cores: Core[] = []
  const rects: Rect[] = []
  const boxes: FootprintBox[] = []
  if (shape === 'L') cores.push({ x: 0, open: { w: true, e: false }, outer: 'e' })
  else if (shape === 'U') cores.push({ x: 0, open: { w: false, e: true }, outer: 'w' }, { x: 0, open: { w: true, e: false }, outer: 'e' })
  else cores.push({ x: 0, open: { w: true, e: true } })

  // WHO GETS THE SUITES. Each wing keeps two at least, and a U's front wing
  // four, so the courtyard between its arms is a courtyard. What is over goes
  // first round the outside corners: a corner suite with windows on two faces
  // and one beside it, where the core was a blank wall (Mitchell, 15 Dec 2026:
  // "it looks like they're just putting boxes together"), then across the
  // front of a core that has no lobby. The rest goes to the wings.
  // An L's or a T's wings keep three suites where there are enough: at two a
  // wing is 36' long, too short over a parkade for stalls past the stair. A
  // U's arms stay at two, as they always were, so the suites go round its
  // corners instead.
  const armMin = shape !== 'U' && per >= 3 * nWings ? 3 : 2
  const wingMin = shape === 'U' && per >= 8 ? [4, 2, 2] : Array.from({ length: nWings }, () => armMin)
  let spare = per - wingMin.reduce((t, n) => t + n, 0)
  let cornerCount = 0
  for (const c of cores) if (c.outer && spare >= 2) { c.wrap = true; spare -= 2; cornerCount += 2 }
  // Then across the front of each core, a suite a slot: real mid-rises put
  // suites on every floor above the lobby and keep the lobby and amenity to
  // the ground (Mitchell, 18 Dec 2026: "research space utilization"). A core
  // whose outside corner is a blank wall keeps its front as it was. The cores
  // without the lobby go first, so the lobby floor keeps its count if it can.
  const slotCount = (c: Core) => ((c.wrap ? b : D) > 48 * FT ? 2 : 1)
  let frontCount = 0
  if (p.joint !== 'common') for (const c of [...cores].reverse()) {
    if (c.outer && !c.wrap) continue
    const k = Math.min(slotCount(c), spare)
    c.fronts = k; spare -= k; frontCount += k
  }
  const wingSuites = share(spare, nWings).map((n, i) => n + wingMin[i])

  if (shape === 'L') {
    const [nA, nB] = wingSuites
    const LA = wingLen(nA, 1), LB = wingLen(nB, 1)
    wings.push({ name: 'west wing', suites: nA, len: LA, bayStart: true, bayEnd: false, at: (u, v) => ({ x: u, y: v }), uAlongX: true })
    cores[0].x = LA
    // Down from the core, its front row on the outside (east) face.
    wings.push({ name: 'south wing', suites: nB, len: LB, bayStart: false, bayEnd: true, at: (u, v) => ({ x: LA + D - v, y: D + u }), uAlongX: false })
    rects.push({ x1: 0, y1: 0, x2: LA + D, y2: D }, { x1: LA, y1: D, x2: LA + D, y2: D + LB })
    boxes.push({ widthMm: LA + D, depthMm: D }, { widthMm: D, depthMm: LB, attach: { side: 'bottom', offsetMm: LA } })
  } else if (shape === 'U') {
    const [nBase, nL, nR] = wingSuites
    // The courtyard: the arms' inside walls at least WING_CLEAR.courtMm apart,
    // the front wing's suites spread wider if it has too few to fill it.
    const L0 = Math.max(wingLen(nBase, 0), WING_CLEAR.courtMm), LL = wingLen(nL, 1), LR = wingLen(nR, 1)
    wings.push({ name: 'front wing', suites: nBase, len: L0, bayStart: false, bayEnd: false, at: (u, v) => ({ x: D + u, y: v }), uAlongX: true })
    cores[1].x = D + L0
    wings.push({ name: 'west wing', suites: nL, len: LL, bayStart: false, bayEnd: true, at: (u, v) => ({ x: v, y: D + u }), uAlongX: false })
    wings.push({ name: 'east wing', suites: nR, len: LR, bayStart: false, bayEnd: true, at: (u, v) => ({ x: 2 * D + L0 - v, y: D + u }), uAlongX: false })
    rects.push({ x1: 0, y1: 0, x2: 2 * D + L0, y2: D }, { x1: 0, y1: D, x2: D, y2: D + LL }, { x1: D + L0, y1: D, x2: 2 * D + L0, y2: D + LR })
    boxes.push(
      { widthMm: 2 * D + L0, depthMm: D },
      { widthMm: D, depthMm: LL, attach: { side: 'bottom', offsetMm: 0 } },
      { widthMm: D, depthMm: LR, attach: { side: 'bottom', offsetMm: D + L0 } },
    )
  } else {
    const [nW, nE, nS] = wingSuites
    const LW = wingLen(nW, 1), LE = wingLen(nE, 1), LS = wingLen(nS, 1)
    wings.push({ name: 'west wing', suites: nW, len: LW, bayStart: true, bayEnd: false, at: (u, v) => ({ x: u, y: v }), uAlongX: true })
    cores[0].x = LW
    wings.push({ name: 'east wing', suites: nE, len: LE, bayStart: false, bayEnd: true, at: (u, v) => ({ x: LW + D + u, y: v }), uAlongX: true })
    wings.push({ name: 'south wing', suites: nS, len: LS, bayStart: false, bayEnd: true, at: (u, v) => ({ x: LW + v, y: D + u }), uAlongX: false })
    rects.push({ x1: 0, y1: 0, x2: LW + D + LE, y2: D }, { x1: LW, y1: D, x2: LW + D, y2: D + LS })
    boxes.push({ widthMm: LW + D + LE, depthMm: D }, { widthMm: D, depthMm: LS, attach: { side: 'bottom', offsetMm: LW } })
  }
  // The inside corners, where one wing's wall meets another's: three of the
  // four squares round the point are building.
  const inBuilding = (x: number, y: number) => rects.some((r) => x > r.x1 && x < r.x2 && y > r.y1 && y < r.y2)
  const insideCorners = footprintOutline(rects).filter((c) =>
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].filter(([dx, dy]) => inBuilding(c.x + dx * 10, c.y + dy * 10)).length === 3)
  const atInsideCorner = (q: Pt) => insideCorners.some((c) => Math.hypot(c.x - q.x, c.y - q.y) < 10)

  // The elevator, the same place on every level: in the core's inside square,
  // off the corridor, never on an outside wall. An L has one inside square and
  // shares it with the garbage room; the elevator takes the half by the corridor
  // that turns down the south wing.
  const c0 = cores[0]
  const elevRoom: Rect = shape === 'L'
    ? { x1: c0.x + a / 2, y1: b, x2: c0.x + a, y2: D }
    : { x1: c0.x + b, y1: b, x2: c0.x + D, y2: D }
  const elevSide = shape === 'L' ? elevRoom.x2 : elevRoom.x1
  const elev = { x: (elevRoom.x1 + elevRoom.x2) / 2, y: (elevRoom.y1 + elevRoom.y2) / 2 }
  const elevFace = { x: elevSide, y: elev.y }
  /** Across the front of a core: all of it, or the part the corner suite leaves. */
  const frontSpan = (c: Core): [number, number] => !c.wrap ? [c.x, c.x + D] : c.outer === 'w' ? [c.x + a, c.x + D] : [c.x, c.x + b]
  /** The front cut into slots a suite wide: two across a core's full width. */
  const slotsOf = (c: Core): Array<[number, number]> => {
    const [f1, f2] = frontSpan(c)
    return slotCount(c) === 1 ? [[f1, f2]] : [[f1, (f1 + f2) / 2], [(f1 + f2) / 2, f2]]
  }
  /** On the lobby floor the lobby takes the first slot that is not a suite, or the first slot if all are. */
  const lobbySlot = (c: Core) => (!c.fronts ? -1 : c.fronts < slotCount(c) ? c.fronts : 0)
  const lobbySpan = (): [number, number] => lobbySlot(c0) < 0 ? frontSpan(c0) : slotsOf(c0)[lobbySlot(c0)]
  /** Suites the lobby takes the place of on its floor. */
  // Over a concrete podium the lobby is at grade in the podium, so every
  // wood storey is a floor of suites and none gives a suite up to it.
  const lobbyTakes = !concrete && c0.fronts && c0.fronts === slotCount(c0) ? 1 : 0
  const lobbyX = (lobbySpan()[0] + lobbySpan()[1]) / 2
  const W = Math.max(...rects.map((r) => r.x2))
  const Dtot = Math.max(...rects.map((r) => r.y2))
  // The shell's centreline, all the way round.
  const shellLine = insetOutline(footprintOutline(rects), s)

  const walls: AptWall[] = []
  const openings: PlanOpening[] = []
  const rooms: PlanRoom[] = []
  const floors: AptFloor[] = []
  const fixtures: AptFixture[] = []
  const balconies: AptBalcony[] = []
  const balconyLevel = Math.max(1, firstWood)
  const OUT = 1000

  /** A suite the core lays out, put in after the wings so the numbers run round the wings first. */
  interface Pending { at: (u: number, v: number) => Pt; width: number; lv: number; endWindow?: boolean; balcony?: boolean }
  const cornerSuites: Pending[] = []
  const frontSuites: Pending[] = []
  let n = 0

  /**
   * ONE SUITE, in its own frame: u along the corridor from the bedroom's party
   * wall, v in from the outside face (0) to the corridor (`depth`). The same
   * 1-bed as the bar's, whatever way it faces. `endWindow` gives the bedroom a
   * second window in the outside wall at u = 0 (a corner suite). `bedFar` puts
   * the bedroom window at the far side of the bedroom, clear of an inside
   * corner at u = 0.
   */
  const putSuite = (at: (u: number, v: number) => Pt, width: number, depth: number, lv: number, o: { endWindow?: boolean; bedFar?: boolean; balcony?: boolean } = {}) => {
    n++
    const name = `Suite ${lv + 1}${String(n).padStart(2, '0')}`
    const axis = (du: number, dv: number): 'x' | 'y' => {
      const A = at(0, 0), B = at(du, dv)
      return Math.abs(B.x - A.x) >= Math.abs(B.y - A.y) ? 'x' : 'y'
    }
    const A = at(0, 0), B = at(width, depth)
    rooms.push({ name, level: lv, x1: Math.min(A.x, B.x), y1: Math.min(A.y, B.y), x2: Math.max(A.x, B.x), y2: Math.max(A.y, B.y) })
    const entryU = width - BATH_W - DOOR.suite.w / 2 - 6 * IN
    const E = at(entryU, depth)
    openings.push({ type: 'door', subtype: 'Suite Entry (20 min)', label: `${name} entry`, x: E.x, y: E.y, along: axis(1, 0),
      widthMm: DOOR.suite.w, heightMm: DOOR.suite.h, level: lv, swingInto: at(entryU, depth / 2), hingeNear: at(width - BATH_W, depth) })
    const bedU = o.bedFar ? BED_W - WIN.bedroom.w / 2 - 6 * IN : BED_W / 2
    const W1 = at(bedU, 0)
    openings.push({ type: 'window', subtype: 'Single Hung', label: `${name} bedroom window`, x: W1.x, y: W1.y, along: axis(1, 0),
      widthMm: WIN.bedroom.w, heightMm: WIN.bedroom.h, level: lv, sillM: WIN.bedroom.sill })
    if (o.endWindow) {
      const W2 = at(0, s + BED_D / 2)
      openings.push({ type: 'window', subtype: 'Single Hung', label: `${name} bedroom side window`, x: W2.x, y: W2.y, along: axis(0, 1),
        widthMm: WIN.bedroom.w, heightMm: WIN.bedroom.h, level: lv, sillM: WIN.bedroom.sill })
    }
    fitSuite({ insideThicknessMm: p.insideThicknessMm, at, widthMm: width, depthMm: depth, shellHalfMm: s, level: lv, name,
      rooms: p.suiteRooms, balcony: o.balcony ?? lv === balconyLevel, balconyMaxMm: BALCONY_MAX, walls, openings, fixtures, balconies })
    if (!p.suiteRooms) return
    const part = (u1: number, v1: number, u2: number, v2: number) => {
      const P = at(u1, v1), Q = at(u2, v2)
      walls.push({ x1: P.x, y1: P.y, x2: Q.x, y2: Q.y, level: lv, kind: 'partition' })
    }
    const inner = (label: string, u: number, v: number, d: { w: number; h: number }, into: [number, number], hinge: [number, number]) => {
      const C = at(u, v)
      openings.push({ type: 'door', subtype: 'Hinged Single', label, x: C.x, y: C.y, along: axis(1, 0), widthMm: d.w, heightMm: d.h, level: lv,
        swingInto: at(...into), hingeNear: at(...hinge) })
    }
    const bedV = s + BED_D
    part(BED_W, s, BED_W, bedV)
    part(0, bedV, BED_W, bedV)
    const bedDoorU = BED_W - DOOR.interior.w / 2 - 6 * IN
    inner(`${name} bedroom door`, bedDoorU, bedV, DOOR.interior, [bedDoorU, bedV - BED_D / 2], [BED_W, bedV])
    const bathV = depth - BATH_D
    part(width - BATH_W, depth, width - BATH_W, bathV)
    part(width - BATH_W, bathV, width, bathV)
    const bathDoorU = width - BATH_W + DOOR.bath.w / 2 + 6 * IN
    inner(`${name} bath door`, bathDoorU, bathV, DOOR.bath, [bathDoorU, bathV + BATH_D / 2], [width - BATH_W, bathV])
  }

  // ── Pieces in a wing's own frame. ──
  const along = (w: Wing, l: 'x' | 'y'): 'x' | 'y' => (l === 'x') === w.uAlongX ? 'x' : 'y'
  const wWall = (w: Wing, u1: number, v1: number, u2: number, v2: number, level: number, kind: AptWallKind) => {
    const A = w.at(u1, v1), B = w.at(u2, v2)
    walls.push({ x1: A.x, y1: A.y, x2: B.x, y2: B.y, level, kind })
  }
  const wRect = (w: Wing, u1: number, v1: number, u2: number, v2: number) => {
    const A = w.at(u1, v1), B = w.at(u2, v2)
    return { x1: Math.min(A.x, B.x), y1: Math.min(A.y, B.y), x2: Math.max(A.x, B.x), y2: Math.max(A.y, B.y) }
  }
  const wDoor = (w: Wing, u: number, v: number, l: 'x' | 'y', level: number, d: { w: number; h: number }, label: string,
    subtype = 'Hinged Single', exterior = false, into?: [number, number], hinge?: [number, number]) => {
    const P = w.at(u, v)
    openings.push({
      type: 'door', subtype, label, x: P.x, y: P.y, along: along(w, l), widthMm: d.w, heightMm: d.h, level,
      ...(exterior ? { exterior: true } : {}),
      ...(into ? { swingInto: w.at(into[0], into[1]) } : {}),
      ...(hinge ? { hingeNear: w.at(hinge[0], hinge[1]) } : {}),
    })
  }
  const wWin = (w: Wing, u: number, v: number, l: 'x' | 'y', level: number, k: { w: number; h: number; sill: number }, label: string) => {
    const P = w.at(u, v)
    openings.push({ type: 'window', subtype: 'Single Hung', label, x: P.x, y: P.y, along: along(w, l), widthMm: k.w, heightMm: k.h, level, sillM: k.sill })
  }
  /** The end bays of a wing: [u from, u to, the outside end's u]. */
  const baysOf = (w: Wing): Array<[number, number, number]> => [
    ...(w.bayStart ? [[s, BAY, s] as [number, number, number]] : []),
    ...(w.bayEnd ? [[w.len - BAY, w.len - s, w.len - s] as [number, number, number]] : []),
  ]
  const stairAt = (w: Wing, u1: number, u2: number, level: number, label: string) => {
    const P = w.at((u1 + u2) / 2, D - STAIR_D / 2)
    openings.push({ type: 'stairs', subtype: 'Straight', label, x: P.x, y: P.y, along: along(w, 'y'), widthMm: STAIR_W, heightMm: 0, level, runMm: STAIR_RUN })
  }
  /** A stair core cast in concrete, under a wing's end bay. */
  const stairCore = (w: Wing, level: number, tag: string) => {
    for (const [u1, u2, end] of baysOf(w)) {
      const inner = end === s ? u2 : u1
      wWall(w, u1, D - STAIR_D, u2, D - STAIR_D, level, 'stair-core')
      wWall(w, inner, D - STAIR_D, inner, D - s, level, 'stair-core')
      const cu = (u1 + u2) / 2
      stairAt(w, u1, u2, level, `Exit stair (${w.name}${tag})`)
      wDoor(w, cu, D - STAIR_D, 'x', level, DOOR.exit, `Exit stair door (${w.name}${tag})`, '45 min rated', false,
        [cu, D - STAIR_D / 2], [end === s ? u1 : u2, D - STAIR_D])
    }
  }
  const outsideExits = (w: Wing, level: number) => {
    for (const [, , end] of baysOf(w)) {
      wDoor(w, end, D - STAIR_D / 2, 'y', level, DOOR.exit, `Exit door (${w.name})`, 'Hinged Single', true,
        [end === s ? -OUT : w.len + OUT, D - STAIR_D / 2], [end, D])
    }
  }

  // ── The core, in sheet millimetres. ──
  const coreLevel = (c: Core, i: number, lv: number, ground: boolean) => {
    const x = c.x
    // The corridor turning through it: its front wall right across, the back
    // wall of each run that comes in from the side, and the two walls of the
    // run that goes down to the wing below. A closed side's stretch of the
    // front wall is left out where the corner suite runs through it.
    walls.push({ x1: x + a, y1: a, x2: x + b, y2: a, level: lv, kind: 'corridor' })
    if (c.open.w || !c.wrap) walls.push({ x1: x, y1: a, x2: x + a, y2: a, level: lv, kind: c.open.w ? 'corridor' : 'partition' })
    if (c.open.e || !c.wrap) walls.push({ x1: x + b, y1: a, x2: x + D, y2: a, level: lv, kind: c.open.e ? 'corridor' : 'partition' })
    if (c.open.w) walls.push({ x1: x, y1: b, x2: x + a, y2: b, level: lv, kind: 'corridor' })
    if (c.open.e) walls.push({ x1: x + b, y1: b, x2: x + D, y2: b, level: lv, kind: 'corridor' })
    const topL = c.open.w ? b : a, topR = c.open.e ? b : a
    walls.push({ x1: x + a, y1: topL, x2: x + a, y2: D, level: lv, kind: 'corridor' })
    walls.push({ x1: x + b, y1: topR, x2: x + b, y2: D, level: lv, kind: 'corridor' })
    // The front: the lobby on the first wood storey of the first core, a
    // suite across a core without one when there are suites for it.
    const [f1, f2] = frontSpan(c)
    if (c.wrap) {
      const cx = c.outer === 'w' ? x + a : x + b
      walls.push({ x1: cx, y1: s, x2: cx, y2: a, level: lv, kind: 'suite-separation' })
    }
    const lobby = i === 0 && ground && !concrete
    const roomAt = (name: string, g1: number, g2: number, j: string) => {
      rooms.push({ name, level: lv, x1: g1, y1: 0, x2: g2, y2: a })
      const dx = (g1 + g2) / 2
      door(dx, a, 'x', lv, DOOR.exit, `${name} door${j}`, 'Hinged Single', false, { x: dx, y: a / 2 })
      win(g1 + (g2 - g1) / 4, 0, 'x', lv, WIN.living, `${name} window (west)${j}`)
      win(g1 + (3 * (g2 - g1)) / 4, 0, 'x', lv, WIN.living, `${name} window (east)${j}`)
      if (name === 'Lobby' && !concrete) door(dx, 0, 'x', lv, DOOR.entry, 'Front entrance', 'Hinged Double', true, { x: dx, y: -OUT })
    }
    if (!c.fronts) {
      // No suites across the front: the lobby, or a common room, right across it.
      const front = lobby ? 'Lobby' : 'Common room'
      const name = cores.length > 1 && !lobby ? `${front} ${i + 1}` : front
      rooms.push({ name, level: lv, x1: f1, y1: 0, x2: f2, y2: a })
      door(x + (a + b) / 2, a, 'x', lv, DOOR.exit, `${front} door${i ? ` ${i + 1}` : ''}`, 'Hinged Single', false, { x: x + (a + b) / 2, y: a / 2 })
      win(f1 + (f2 - f1) / 4, 0, 'x', lv, WIN.living, `${front} window (west)${i ? ` ${i + 1}` : ''}`)
      win(f1 + (3 * (f2 - f1)) / 4, 0, 'x', lv, WIN.living, `${front} window (east)${i ? ` ${i + 1}` : ''}`)
      if (lobby && !concrete) door((f1 + f2) / 2, 0, 'x', lv, DOOR.entry, 'Front entrance', 'Hinged Double', true, { x: (f1 + f2) / 2, y: -OUT })
    } else {
      // A suite a slot; on the lobby floor the lobby takes its slot.
      const sl = slotsOf(c)
      for (let j = 1; j < sl.length; j++) walls.push({ x1: sl[j][0], y1: s, x2: sl[j][0], y2: a, level: lv, kind: 'suite-separation' })
      sl.forEach(([g1, g2], j) => {
        if (lobby && j === lobbySlot(c)) roomAt('Lobby', g1, g2, '')
        else if (j < c.fronts!) {
          // Over the lobby the suites start a floor up, so their balconies do too.
          const overLobby = i === 0 && j === lobbySlot(c) && balconyLevel === suiteStart && !concrete
          frontSuites.push({ at: (u, v) => ({ x: g1 + u, y: v }), width: g2 - g1, lv, balcony: lv === balconyLevel + (overLobby ? 1 : 0) })
        }
        else roomAt(cores.length > 1 ? `Common room ${i + 1}` : 'Common room', g1, g2, '')
      })
    }
    // Round the outside corner: the corner suite, windows on the front and
    // the side, and one beside it down the side.
    if (c.wrap) {
      const ox = c.outer === 'w' ? x : x + D, dir = c.outer === 'w' ? 1 : -1
      if (!p.suitesByHand) walls.push({ x1: ox + dir * s, y1: CORNER_L, x2: ox + dir * a, y2: CORNER_L, level: lv, kind: 'suite-separation' })
      cornerSuites.push(
        { at: (u, v) => ({ x: ox + dir * v, y: u }), width: CORNER_L, lv, endWindow: true },
        { at: (u, v) => ({ x: ox + dir * v, y: CORNER_L + u }), width: D - CORNER_L, lv },
      )
    }
    // The back corners: the elevator (and in an L the garbage room beside it)
    // in the first core's inside square, storage and garbage in the others.
    const right = { x1: x + b, y1: topR, x2: x + D, y2: D }
    const left = { x1: x, y1: topL, x2: x + a, y2: D }
    const garbage = !p.leaveOut?.includes('garbage')
    const room = garbage ? 'Garbage / storage' : 'Storage', roomDoor = garbage ? 'Garbage room door' : 'Back storage door'
    const sideDoor = (r: Rect, sx: number, name: string) => door(sx, (r.y1 + r.y2) / 2, 'y', lv, DOOR.interior, name, 'Hinged Single', false,
      { x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 })
    if (i === 0) {
      openings.push({ type: 'elevator', subtype: '', label: 'Elevator', x: elev.x, y: elev.y, along: 'x', widthMm: 7 * FT, heightMm: 0, level: lv, faceTo: elevFace })
      rooms.push({ name: 'Elevator', level: lv, ...elevRoom })
      sideDoor(elevRoom, elevSide, 'Elevator lobby door')
    }
    if (shape === 'L') {
      // The other half of the inside square: the garbage room, its door on the corridor in from the west wing.
      const g = { x1: x, y1: b, x2: x + a / 2, y2: D }
      walls.push({ x1: g.x2, y1: b, x2: g.x2, y2: D, level: lv, kind: 'partition' })
      rooms.push({ name: room, level: lv, ...g })
      door((g.x1 + g.x2) / 2, b, 'x', lv, DOOR.interior, roomDoor, 'Hinged Single', false, { x: (g.x1 + g.x2) / 2, y: (b + D) / 2 })
      if (!c.wrap) { rooms.push({ name: 'Storage', level: lv, ...right }); sideDoor(right, x + b, 'Storage door') }
      return
    }
    if (i !== 0 && !(c.wrap && c.outer === 'e')) {
      rooms.push({ name: `Storage ${i + 1}`, level: lv, ...right })
      sideDoor(right, x + b, `Storage door ${i + 1}`)
    }
    if (!(c.wrap && c.outer === 'w')) {
      rooms.push({ name: i === 0 ? room : garbage ? `${room} ${i + 1}` : `${room} ${i + 1}, back`, level: lv, ...left })
      sideDoor(left, x + a, i === 0 ? roomDoor : `${roomDoor} ${i + 1}`)
    }
  }
  // The core and the plain bar share these.
  function door(x: number, y: number, l: 'x' | 'y', level: number, d: { w: number; h: number }, label: string, subtype = 'Hinged Single', exterior = false, into?: Pt, hinge?: Pt) {
    openings.push({
      type: 'door', subtype, label, x, y, along: l, widthMm: d.w, heightMm: d.h, level,
      ...(exterior ? { exterior: true } : {}),
      ...(into ? { swingInto: into } : {}),
      ...(hinge ? { hingeNear: hinge } : {}),
    })
  }
  function win(x: number, y: number, l: 'x' | 'y', level: number, k: { w: number; h: number; sill: number }, label: string) {
    openings.push({ type: 'window', subtype: 'Single Hung', label, x, y, along: l, widthMm: k.w, heightMm: k.h, level, sillM: k.sill })
  }
  const outline = (lv: number, kind: AptWallKind) => {
    for (let i = 0; i < shellLine.length; i++) {
      const A = shellLine[i], B = shellLine[(i + 1) % shellLine.length]
      walls.push({ x1: A.x, y1: A.y, x2: B.x, y2: B.y, level: lv, kind })
    }
  }
  const everyBox = (lv: number, kind: AptFloor['kind']) => {
    for (const r of rects) floors.push({ level: lv, ...r, kind })
  }

  // ── The podium at grade: stair cores, the elevator, the doors in. ──
  if (concrete) {
    everyBox(0, below > 0 ? 'suspended-slab' : 'slab')
    for (const w of wings) { stairCore(w, 0, ', parkade'); outsideExits(w, 0) }
    openings.push({ type: 'elevator', subtype: '', label: 'Elevator', x: elev.x, y: elev.y, along: 'x', widthMm: 7 * FT, heightMm: 0, level: 0, faceTo: elevFace })
    door(lobbyX, 0, 'x', 0, DOOR.entry, 'Front entrance (lobby)', 'Hinged Double', true, { x: lobbyX, y: -OUT })
    // THE LOBBY AT GRADE (Mitchell, 18 Dec 2026: "still no entrance only one
    // to the parkade"): behind the front door across the core's front, a hall
    // back along the corridor's line to the elevator in the inside corner, and
    // the elevator's own room, all walled off from the parkade round them by
    // a 1.5 h separation, as on a straight building (BCBC 3.3.5.6(1)).
    const [l1, l2] = lobbySpan()
    const lobbyRect: Rect = { x1: l1, y1: 0, x2: l2, y2: a }
    const hall: Rect = { x1: Math.min(l1, elevRoom.x1), y1: a, x2: Math.max(l2, elevRoom.x2), y2: b }
    // The elevator's door opens on the corridor's run down the core, so the hall takes that run too.
    const run: Rect = { x1: c0.x + a, y1: b, x2: c0.x + b, y2: D }
    rooms.push({ name: 'Lobby', level: 0, ...lobbyRect }, { name: 'Elevator lobby', level: 0, ...hall }, { name: 'Elevator lobby', level: 0, ...run }, { name: 'Elevator', level: 0, ...elevRoom })
    const kept = [lobbyRect, hall, run, elevRoom]
    // The way in from the parkade at grade: a door in the far side of the run from the elevator.
    const runSide = elevRoom.x2 <= run.x1 + 1 ? run.x2 : run.x1
    const runOut = runSide === run.x2 ? 1 : -1
    door(runSide, (run.y1 + run.y2) / 2, 'y', 0, DOOR.exit, 'Parkade door (to the elevator lobby)', 'Hinged Single', false,
      { x: runSide - runOut * 3 * FT, y: (run.y1 + run.y2) / 2 }, { x: runSide, y: run.y2 })
    const ring = footprintOutline(kept)
    const inKept = (x: number, y: number) => kept.some((r) => x > r.x1 && x < r.x2 && y > r.y1 && y < r.y2)
    ring.forEach((A, k) => {
      const B = ring[(k + 1) % ring.length]
      const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2
      const nx = A.y === B.y ? 0 : 1, ny = A.y === B.y ? 1 : 0
      const outP = inKept(mx + nx * 10, my + ny * 10) ? { x: mx - nx * 10, y: my - ny * 10 } : { x: mx + nx * 10, y: my + ny * 10 }
      // The front of the building is its shell, not a separation.
      if (!inBuilding(outP.x, outP.y)) return
      walls.push({ x1: A.x, y1: A.y, x2: B.x, y2: B.y, level: 0, kind: 'garage-separation' })
    })
    // The parkade door: in the middle of the first wing's front.
    const w0 = wings[0]
    wDoor(w0, w0.len / 2, 0, 'x', 0, DOOR.parkade, 'Parkade gate', 'Roll-up Gate', true)
    // More ways in: the middle of the next wing's front, or along the first.
    const more = Math.max(1, Math.min(3, Math.round(p.parkadeEntrances ?? 1))) - 1
    for (let i = 1; i <= more; i++) {
      const w = wings[i]
      if (w) wDoor(w, w.len / 2, 0, 'x', 0, DOOR.parkade, `Parkade gate ${i + 1}`, 'Roll-up Gate', true)
      else wDoor(w0, w0.len * (i === 1 ? 0.2 : 0.8), 0, 'x', 0, DOOR.parkade, `Parkade gate ${i + 1}`, 'Roll-up Gate', true)
    }
    // The parkade is what is left round the lobby.
    rects.forEach((r, i) => {
      for (const piece of rectLess(r, kept)) rooms.push({ name: rects.length > 1 ? `Parkade ${i + 1}` : 'Parkade', level: 0, ...piece })
    })
  }

  // ── Below grade: P1 down, the outline in cast concrete. ──
  for (let k = 1; k <= below; k++) {
    const lv = -k
    everyBox(lv, k === below ? 'slab' : 'suspended-slab')
    outline(lv, 'foundation')
    for (const w of wings) stairCore(w, lv, `, P${k}`)
    openings.push({ type: 'elevator', subtype: '', label: `Elevator (P${k})`, x: elev.x, y: elev.y, along: 'x', widthMm: 7 * FT, heightMm: 0, level: lv, faceTo: elevFace })
    rects.forEach((r, i) => rooms.push({ name: `Parkade P${k}${rects.length > 1 ? `.${i + 1}` : ''}`, level: lv, ...r }))
    if (!steel) continue
    if (k === 1) {
      // The way in under a steel ground floor: a roll-up gate in the west
      // foundation wall, clear of the stair core, off a ramp down from grade.
      const gy = (s + D - STAIR_D) / 2
      door(s, gy, 'y', lv, DOOR.parkade, 'Parkade gate', 'Roll-up Gate', true)
      openings.push({ type: 'ramp', subtype: '', label: 'Parkade entry ramp', x: -RAMP.run / 2, y: gy, along: 'x', widthMm: RAMP.w, heightMm: 0, level: lv, runMm: RAMP.run, faceTo: { x: 0, y: gy } })
      // More ways in, as over a podium: the middle of the next wing's outside
      // face, or along the first wing's front; each off its own ramp from grade.
      // (It made one way in whatever was picked: Mitchell, 18 Dec 2026, "it
      // seems to be rendering only one entrance no matter what I pick".)
      const more = Math.max(1, Math.min(3, Math.round(p.parkadeEntrances ?? 1))) - 1
      for (let i = 1; i <= more; i++) {
        const w = wings[i] ?? wings[0]
        const u = wings[i] ? w.len / 2 : w.len * (i === 1 ? 0.2 : 0.8)
        const tag = ` ${i + 1}`
        wDoor(w, u, 0, 'x', lv, DOOR.parkade, `Parkade gate${tag}`, 'Roll-up Gate', true)
        const c = w.at(u, -RAMP.run / 2)
        openings.push({ type: 'ramp', subtype: '', label: `Parkade entry ramp${tag}`, x: c.x, y: c.y, along: along(w, 'y'), widthMm: RAMP.w, heightMm: 0, level: lv, runMm: RAMP.run, faceTo: w.at(u, 0) })
      }
    } else {
      // Down a level: the ramp runs past the elevator's core.
      // Held inside the wing it runs in: on an L or a U it ran out past the end
      // wall, which the longer ramp to code made worse.
      const ry = SUITE_D / 2
      const room = rects.find((r) => ry > r.y1 && ry < r.y2 && c0.x + D / 2 > r.x1 && c0.x + D / 2 < r.x2) ?? rects[0]
      const cx = Math.max(room.x1 + RAMP.run / 2 + FT, Math.min(room.x2 - RAMP.run / 2 - FT, c0.x + D / 2))
      openings.push({ type: 'ramp', subtype: '', label: `Parkade ramp (P${k - 1} to P${k})`, x: cx, y: ry, along: 'x', widthMm: RAMP.w, heightMm: 0, level: lv, runMm: RAMP.run, faceTo: { x: cx - RAMP.run / 2 - 1000, y: ry } })
    }
  }

  // ── Every storey of suites: wood, and steel at grade over a steel ground floor. ──
  for (let lv = suiteStart; lv < levels; lv++) {
    const firstSuite = lv === suiteStart
    if (lv > 0) {
      outline(lv, 'shell')
      everyBox(lv, firstSuite && concrete ? 'suspended-slab' : 'joists')
    } else {
      everyBox(0, below > 0 ? 'suspended-slab' : 'slab')
    }
    n = 0
    cores.forEach((c, i) => coreLevel(c, i, lv, firstSuite))

    for (const w of wings) {
      const xL = w.bayStart ? BAY : 0
      const xR = w.len - (w.bayEnd ? BAY : 0)
      const nFront = Math.ceil(w.suites / 2)
      const nBack = w.suites - nFront
      // The front row runs on over the end bay's front to the end wall: the
      // end suite takes it, with a window in the end wall, where it was a
      // storage room on every floor (Mitchell, 18 Dec 2026: "research space
      // utilization"). The stair keeps the back of the bay.
      const fL = w.bayStart ? 0 : xL, fR = w.bayEnd ? w.len : xR
      const frontW = (fR - fL) / nFront
      const backW = (xR - xL) / nBack

      // Corridor walls, end to end (a core end is open: the corridor turns there).
      wWall(w, fL, a, fR, a, lv, 'corridor')
      wWall(w, xL, b, xR, b, lv, 'corridor')
      // Laid out by hand, only the end walls of each row: the rest is open.
      // The end wall of the building is the shell, not a suite wall.
      for (let i = 0; i <= nFront; i++) {
        if ((i === 0 && w.bayStart) || (i === nFront && w.bayEnd)) continue
        if (!p.suitesByHand || i === 0 || i === nFront) wWall(w, fL + i * frontW, s, fL + i * frontW, a, lv, 'suite-separation')
      }
      // Where a back line runs along a stair shaft, the shaft's wall is that stretch.
      for (let i = 0; i <= nBack; i++) {
        if (p.suitesByHand && i !== 0 && i !== nBack) continue
        const onShaft = (i === 0 && w.bayStart) || (i === nBack && w.bayEnd)
        wWall(w, xL + i * backW, b, xL + i * backW, onShaft ? D - STAIR_D : D - s, lv, 'suite-separation')
      }

      // End bays: the exit stair at the back in its shaft, the end suite at the front.
      for (const [u1, u2, end] of baysOf(w)) {
        const inner = end === s ? u2 : u1
        wWall(w, u1, D - STAIR_D, u2, D - STAIR_D, lv, 'stair-core')
        wWall(w, inner, D - STAIR_D, inner, D - s, lv, 'stair-core')
        const cu = (u1 + u2) / 2
        wDoor(w, cu, D - STAIR_D, 'x', lv, DOOR.exit, `Exit stair door (${w.name})`, '45 min rated', false,
          [cu, D - STAIR_D / 2], [end === s ? u1 : u2, D - STAIR_D])
        if (lv < levels - 1) stairAt(w, u1, u2, lv, `Exit stair (${w.name})`)
        if (hasStairWindow(p, lv)) wWin(w, cu, D, 'x', lv, WIN.stair, `Stair window (${w.name})`)
        rooms.push({ name: `Exit stair (${w.name})`, level: lv, ...wRect(w, u1, D - STAIR_D, u2, D) })
      }
      if (firstSuite && !concrete) outsideExits(w, lv)

      // The suites: the same 1-bed as the bar, numbered right round. A suite
      // whose outside wall runs into an inside corner is turned end for end,
      // so its bedroom is at the corner and its living room and balcony are
      // away from the other wing; its bedroom window goes to the far side of
      // the bedroom.
      // An end suite has its bedroom at the end wall, with a second window in it.
      const suite = (u1: number, u2: number, front: boolean, end: 'start' | 'end' | '' = '') => {
        const outV = front ? 0 : D
        const dir = front ? 1 : -1
        const inner = atInsideCorner(w.at(u2, outV))
        const flip = inner || end === 'end'
        const corner = inner || atInsideCorner(w.at(u1, outV))
        const at = flip
          ? (u: number, v: number) => w.at(u2 - u, outV + dir * v)
          : (u: number, v: number) => w.at(u1 + u, outV + dir * v)
        putSuite(at, u2 - u1, SUITE_D, lv, { bedFar: corner, endWindow: (end === 'start' && !inner) || (end === 'end' && !corner) })
      }
      if (p.suitesByHand) continue
      for (let i = 0; i < nFront; i++) {
        const end = i === 0 && w.bayStart ? 'start' : i === nFront - 1 && w.bayEnd ? 'end' : ''
        suite(fL + i * frontW, fL + (i + 1) * frontW, true, end)
      }
      for (let i = 0; i < nBack; i++) suite(xL + i * backW, xL + (i + 1) * backW, false)
    }
    // Round the outside corners and across the front of a core without the lobby.
    if (!p.suitesByHand) for (const q of [...cornerSuites, ...frontSuites]) putSuite(q.at, q.width, SUITE_D, q.lv, { endWindow: q.endWindow, balcony: q.balcony })
    cornerSuites.length = 0
    frontSuites.length = 0
  }

  dropCrowdedBalconies(balconies, openings, rects, s)

  if (steel) for (const w of walls) if (w.level === 0) w.steel = true

  const totalSuites = per * (levels - suiteStart) - (p.suitesByHand ? 0 : lobbyTakes)
  const ft = (mm: number) => Math.round(mm / FT)
  const wingText = wings.map((w) => `${w.suites} on the ${w.name}`).join(', ')
    + (cornerCount ? `, ${cornerCount} round the outside corner${cores.filter((c) => c.wrap).length > 1 ? 's' : ''}` : '')
    + (frontCount ? `, ${frontCount} across the front where the wings meet` : '')
  const use = spaceUse(rects, rooms, openings, levels - 1)
  /** The suites' widths along the corridor on a typical floor, as a range. */
  const widthText = () => {
    const ws = rooms.filter((r) => r.level === levels - 1 && /^Suite \d/.test(r.name))
      .map((r) => ft(Math.abs(r.x2 - r.x1 - SUITE_D) < Math.abs(r.y2 - r.y1 - SUITE_D) ? r.y2 - r.y1 : r.x2 - r.x1))
    const lo = Math.min(...ws), hi = Math.max(...ws)
    return lo === hi ? `${lo}' wide` : `${lo}' to ${hi}' wide`
  }
  const summary = [
    `${wood} wood storey${wood === 1 ? '' : 's'}${groundText(ground)}${below ? `, ${below} parkade level${below === 1 ? '' : 's'} below grade (P1${below > 1 ? ` to P${below}` : ''})` : ''}, ${shape}-shaped, ${ft(W)}' x ${ft(Dtot)}' overall`,
    p.suitesByHand
      ? `Sized for about ${per} suites a floor (${wingText}), left open for you to lay out: draw the walls between suites, then ▦ Suite puts a studio, a one-bed or a two-bed in each space`
      : `${per} suites a floor (${wingText})${lobbyTakes ? `, ${per - lobbyTakes} on the lobby floor` : ''}, ${totalSuites} in all; ${widthText()} by 28' deep, ${cornerCount ? `a corner suite ${ft(CORNER_L)}' x 28' with windows on two sides, ` : ''}each with a 20 min rated entry door${p.suiteRooms ? ', a bedroom and a bath' : ''}`,
    `${ft(CORRIDOR)}' corridor turning through ${cores.length === 1 ? 'a core' : 'two cores'} with ${concrete ? 'the elevator (the lobby is at grade in the podium, a hall back to the elevator, walled off from the parkade)' : 'the lobby and the elevator'}, an exit stair at the end of every wing, ${stairWindowText(p.stairWindowFloors).toLowerCase()}`,
    ...(p.suitesByHand
      ? shape === 'U' ? [`The courtyard is at least ${ft(WING_CLEAR.courtMm)}' wide between the arms`] : []
      : [`Room between the wings: where one wing meets another, the suite at the inside corner has its bedroom at the corner and its living room and balcony away from it, no window within ${ft(WING_CLEAR.windowMm)}' of the other wing and no balcony within ${ft(WING_CLEAR.balconyMm)}' of it${shape === 'U' ? `, and the courtyard at least ${ft(WING_CLEAR.courtMm)}' wide between the arms` : ''}`]),
    ...(p.suitesByHand ? [] : [spaceText(use, shape)]),
    'Suite and corridor walls are fire separations (BCBC 3.3.1.1, 3.3.4.2): set the rated assembly on them',
  ]
  if (steel && below) summary.push(parkadeText(below, 'west', undefined, Math.max(1, Math.min(3, Math.round(p.parkadeEntrances ?? 1)))))
  if (fixtures.length || balconies.length) summary.splice(2, 0, fitOutSummary(p.suiteRooms))
  return { widthMm: W, depthMm: Dtot, levels, firstWoodLevel: firstWood, ground, belowGrade: below, walls, openings, rooms, floors, totalSuites, ...(p.suitesByHand ? { byHand: true } : {}), summary, boxes, rects, fixtures, balconies }
}

/** A rectangle less the rectangles over it, as rectangles: strips across, joined where they line up. */
export function rectLess(r: Rect, cut: readonly Rect[]): Rect[] {
  const xs = [...new Set([r.x1, r.x2, ...cut.flatMap((c) => [c.x1, c.x2]).filter((x) => x > r.x1 && x < r.x2)])].sort((p, q) => p - q)
  const ys = [...new Set([r.y1, r.y2, ...cut.flatMap((c) => [c.y1, c.y2]).filter((y) => y > r.y1 && y < r.y2)])].sort((p, q) => p - q)
  const gone = (x: number, y: number) => cut.some((c) => x > c.x1 && x < c.x2 && y > c.y1 && y < c.y2)
  const out: Rect[] = []
  for (let j = 0; j + 1 < ys.length; j++) {
    let start = -1
    for (let i = 0; i <= xs.length - 1; i++) {
      const open = i + 1 < xs.length && !gone((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)
      if (open && start < 0) start = i
      if (!open && start >= 0) {
        const piece = { x1: xs[start], y1: ys[j], x2: xs[i], y2: ys[j + 1] }
        const above = out.find((o) => o.x1 === piece.x1 && o.x2 === piece.x2 && o.y2 === piece.y1)
        if (above) above.y2 = piece.y2
        else out.push(piece)
        start = -1
      }
    }
  }
  return out
}

/**
 * HOW WELL A FLOOR IS USED. The share of the floor that is suites, and the
 * farthest walk from a suite's entry door to an exit stair door along the
 * corridors (they all run square, so it is the walk across plus the walk
 * down). What the numbers are held to:
 * - A double-loaded corridor building runs about 80 to 85% suites, the most
 *   of any layout (archgyan.com, How to Design an Apartment Building).
 * - Travel distance to an exit is at most 45 m in a sprinklered floor area,
 *   which a wood building of suites this tall is (BCBC 3.4.2.5.(1)(c)), and
 *   from a suite it is measured from the suite's door when the suite is a
 *   fire separation off a public corridor (3.4.2.4.(2)).
 */
export const SPACE_USE = { goodShare: 0.8, travelMm: 45000 }

export function spaceUse(rects: readonly Rect[], rooms: readonly PlanRoom[], openings: readonly PlanOpening[], level: number): { share: number; travelMm: number } {
  const gross = rects.reduce((t, r) => t + (r.x2 - r.x1) * (r.y2 - r.y1), 0)
  const net = rooms.filter((r) => r.level === level && /^Suite \d/.test(r.name)).reduce((t, r) => t + (r.x2 - r.x1) * (r.y2 - r.y1), 0)
  const exits = openings.filter((o) => o.level === level && o.label.startsWith('Exit stair door'))
  const doors = openings.filter((o) => o.level === level && o.subtype === 'Suite Entry (20 min)')
  const travelMm = exits.length ? Math.max(0, ...doors.map((d) => Math.min(...exits.map((e) => Math.abs(d.x - e.x) + Math.abs(d.y - e.y))))) : 0
  return { share: gross ? net / gross : 0, travelMm }
}

function spaceText(u: { share: number; travelMm: number }, shape: AptShape): string {
  const pct = Math.round(u.share * 100)
  const m = Math.round(u.travelMm / 1000)
  return `Space: ${pct}% of a typical floor is suites (a double-loaded building runs about 80 to 85%)`
    + (u.share < 0.7 ? `, so the ${shape} is big for this many suites: more suites a floor, or a smaller shape, uses it better` : '')
    + `; the farthest suite door is about ${m} m from an exit stair along the corridor (BCBC 3.4.2.5: 45 m in a sprinklered building, from the suite door)`
    + (u.travelMm > SPACE_USE.travelMm ? ', over it, so this needs a third exit stair where the wings meet, or shorter wings' : '')
}

/**
 * THE LAST CHECK ON A SHAPED BUILDING'S BALCONIES. A balcony with another wing
 * of the building, or a balcony off another face, inside WING_CLEAR.balconyMm
 * of its ends or its front is taken off, and its patio doors on every floor
 * go back to living room windows (Mitchell, 15 Dec 2026: balconies "squished
 * into" the next wing). The layout above keeps clear of this; this catches
 * whatever it misses. Balconies side by side along one wall are left alone:
 * paired balconies either side of a party wall are ordinary.
 */
export function dropCrowdedBalconies(balconies: AptBalcony[], openings: PlanOpening[], rects: readonly Rect[], shellHalfMm: number): number {
  const inside = (x: number, y: number) => rects.some((r) => x > r.x1 && x < r.x2 && y > r.y1 && y < r.y2)
  const shapes = balconies.map((bl) => {
    const dx = bl.x2 - bl.x1, dy = bl.y2 - bl.y1
    const L = Math.hypot(dx, dy) || 1
    const t = { x: dx / L, y: dy / L }
    let out = { x: -t.y, y: t.x }
    const mx = (bl.x1 + bl.x2) / 2, my = (bl.y1 + bl.y2) / 2
    if (inside(mx + out.x * (shellHalfMm + 50), my + out.y * (shellHalfMm + 50))) out = { x: -out.x, y: -out.y }
    // The balcony itself, from the outside face out, and the room kept round it.
    const box = (grow: number) => {
      const pts = [
        { x: bl.x1 - t.x * grow + out.x * (shellHalfMm + 1), y: bl.y1 - t.y * grow + out.y * (shellHalfMm + 1) },
        { x: bl.x2 + t.x * grow + out.x * (shellHalfMm + 1), y: bl.y2 + t.y * grow + out.y * (shellHalfMm + 1) },
      ]
      const far = shellHalfMm + bl.depthMm + grow
      pts.push({ x: pts[0].x + out.x * (far - shellHalfMm - 1), y: pts[0].y + out.y * (far - shellHalfMm - 1) })
      pts.push({ x: pts[1].x + out.x * (far - shellHalfMm - 1), y: pts[1].y + out.y * (far - shellHalfMm - 1) })
      return { x1: Math.min(...pts.map((q) => q.x)), y1: Math.min(...pts.map((q) => q.y)), x2: Math.max(...pts.map((q) => q.x)), y2: Math.max(...pts.map((q) => q.y)) }
    }
    return { bl, out, own: box(0), room: box(WING_CLEAR.balconyMm), face: out.x * bl.x1 + out.y * bl.y1 }
  })
  const overlap = (A: Rect, B: Rect) => Math.min(A.x2, B.x2) - Math.max(A.x1, B.x1) > 1 && Math.min(A.y2, B.y2) - Math.max(A.y1, B.y1) > 1
  const gone = new Set<number>()
  shapes.forEach((sh, i) => {
    if (rects.some((r) => overlap(sh.room, r))) { gone.add(i); return }
    for (let j = 0; j < i; j++) {
      if (gone.has(j)) continue
      const o = shapes[j]
      if (o.bl.level !== sh.bl.level) continue
      const sameWall = Math.abs(o.out.x - sh.out.x) < 1e-6 && Math.abs(o.out.y - sh.out.y) < 1e-6 && Math.abs(o.face - sh.face) < 1
      if (!sameWall && overlap(sh.room, o.own)) { gone.add(i); return }
    }
  })
  if (!gone.size) return 0
  for (const i of [...gone].sort((p, q) => q - p)) {
    const { bl } = shapes[i]
    const mx = (bl.x1 + bl.x2) / 2, my = (bl.y1 + bl.y2) / 2
    // The patio door over this balcony, on its floor and every floor it stacks to.
    for (const o of openings) {
      if (o.type !== 'door' || o.subtype !== 'Patio Slider' || o.level < bl.level) continue
      if (Math.abs((o.x - mx) * (bl.y2 - bl.y1) - (o.y - my) * (bl.x2 - bl.x1)) / Math.hypot(bl.x2 - bl.x1, bl.y2 - bl.y1) > shellHalfMm + 10) continue
      if (Math.hypot(o.x - mx, o.y - my) > Math.hypot(bl.x2 - bl.x1, bl.y2 - bl.y1)) continue
      Object.assign(o, { type: 'window', subtype: 'Single Hung', label: o.label.replace(/patio door$/, 'living room window'), widthMm: WIN.living.w, heightMm: WIN.living.h, sillM: WIN.living.sill })
      delete (o as { exterior?: boolean }).exterior
    }
    balconies.splice(i, 1)
  }
  return gone.size
}

/** What the wood stands on, for the first line of a summary. */
function groundText(g: AptGround): string {
  return g === 'concrete' ? ' over a concrete podium (parkade)' : g === 'steel' ? ' over a steel stud ground floor of suites' : ''
}

function parkadeText(below: number, end: 'east' | 'west', ramps?: AptRampLayout, ways = 1): string {
  const way = ways > 1
    ? `Into the parkade: ${ways} 20' roll-up gates at P1, the first in the ${end} foundation wall, each off its own 20' ramp down from grade, ${RAMP_CODE_TEXT}`
    : `Into the parkade: a 20' roll-up gate at P1 in the ${end} foundation wall, off a 20' ramp down from grade, ${RAMP_CODE_TEXT}`
  if (below < 2) return way
  // Wings round a core keep one ramp a level, past the core.
  if (!ramps) return `${way}, and a ramp down to each level below past the elevator shaft`
  return `${way}. ${rampText(ramps, 'from P1', 'past the elevator shaft')}`
}

/** How long and steep every parkade ramp is, for the summary. */
const RAMP_CODE_TEXT = `82' long to code: 10% for its first 20', then 12.5%`

/** The ramps down between parkade levels, as a summary line. */
function rampText(ramps: AptRampLayout | undefined, from: string, where: string): string {
  const r = ramps ?? 'stacked'
  return r === 'split'
    ? `Down ${from}, separate in and out ramps a level, ${where}: a 12' one-way ramp down and one up, side by side on a curb, sloping opposite ways, each ${RAMP_CODE_TEXT}`
    : r === 'switchback'
      ? `Down ${from}, a 20' two-way ramp a level, ${where}, each turned back the other way from the one above, ${RAMP_CODE_TEXT}`
      : `Down ${from}, a 20' two-way ramp a level, ${where}, each one under the one above, ${RAMP_CODE_TEXT}`
}

function fitOutSummary(rooms: boolean): string {
  return rooms
    ? 'In every suite: a kitchen run on the party wall (fridge, sink, dishwasher, range and hood), a tub, toilet and vanity in the bath, a laundry closet with a stacked washer and dryer, a bedroom closet, and a 6\' patio slider onto a 6\' deep balcony (from the first floor up)'
    : 'In every suite: a 6\' patio slider onto a 6\' deep balcony (from the first floor up)'
}

// ─── One suite, in a space you drew ──────────────────────────────────────────

/** Which side of a box faces out of the building: north is the top of the sheet (small y). */
export type BoxSide = 'n' | 's' | 'e' | 'w'

/** What goes in a space: no bedroom, one, or two. */
export type SuiteKind = 'studio' | '1bed' | '2bed'

export const SUITE_KIND_LABEL: Record<SuiteKind, string> = { studio: 'studio', '1bed': 'one-bed', '2bed': 'two-bed' }

/**
 * Smallest space a one-bed suite is laid into: a 12' bedroom and a living
 * room beside it along the outside wall, and the bedroom and the bath one
 * behind the other with a foot to pass between.
 */
export const SUITE_MIN = {
  widthMm: 20 * FT,
  depthMm: BED_D + BATH_D + 1 * FT,
}

/**
 * Smallest space each kind is laid into. A studio is the bath and the
 * laundry by the entry and a patio door on the outside wall; a two-bed is a
 * bedroom at each party wall with an 8' living room between them.
 */
export const SUITE_MIN_BY_KIND: Record<SuiteKind, { widthMm: number; depthMm: number }> = {
  studio: { widthMm: 16 * FT, depthMm: 20 * FT },
  '1bed': SUITE_MIN,
  '2bed': { widthMm: 2 * BED_W + 8 * FT, depthMm: SUITE_MIN.depthMm },
}

export interface BoxSuite {
  walls: AptWall[]
  openings: PlanOpening[]
  fixtures: AptFixture[]
  balconies: AptBalcony[]
  room: PlanRoom
}

/**
 * LAY OUT A SUITE IN A SPACE YOU DREW.
 *
 * Mitchell, 14 Dec 2026: "it's still not letting me draw a shape or lay out a
 * suite". A suite on a drawn plan is the same one-bed the describe planner
 * lays out (24 x 28 is the module, any size that holds a bedroom and a bath
 * works), put into whatever space the walls close: the entry on the wall
 * across from the outside, the bedroom window and the patio door on the
 * outside wall, the bedroom and the bath, the kitchen, the laundry, the
 * closets and the balcony.
 *
 * `box` is the space measured to the wall centrelines (mm); `outside` is the
 * side that is outside wall, `shellHalfMm` half its thickness. Null when the
 * space is too small to hold a suite.
 */
export function layOutSuiteInBox(o: {
  box: Rect
  outside: BoxSide
  shellHalfMm: number
  level: number
  name: string
  rooms?: boolean
  balcony: boolean
  /** Studio, one-bed or two-bed. Left out, a one-bed. */
  kind?: SuiteKind
  /** Inside wall thickness. Left out, a 2x4. */
  insideThicknessMm?: number
}): BoxSuite | null {
  const { box: b, shellHalfMm: sh, level, name } = o
  const kind = o.kind ?? '1bed'
  const acrossX = o.outside === 'n' || o.outside === 's'
  const widthMm = acrossX ? b.x2 - b.x1 : b.y2 - b.y1
  const depthMm = (acrossX ? b.y2 - b.y1 : b.x2 - b.x1) + sh
  const min = SUITE_MIN_BY_KIND[kind]
  if (widthMm < min.widthMm || depthMm - sh < min.depthMm) return null
  const bedW = kind === 'studio' ? 0 : BED_W
  const bed2W = kind === '2bed' ? BED_W : 0
  // u along the outside wall, v in from the outside face.
  const at = o.outside === 'n' ? (u: number, v: number): Pt => ({ x: b.x1 + u, y: b.y1 - sh + v })
    : o.outside === 's' ? (u: number, v: number): Pt => ({ x: b.x1 + u, y: b.y2 + sh - v })
    : o.outside === 'w' ? (u: number, v: number): Pt => ({ x: b.x1 - sh + v, y: b.y1 + u })
    : (u: number, v: number): Pt => ({ x: b.x2 + sh - v, y: b.y1 + u })
  const alongU: 'x' | 'y' = acrossX ? 'x' : 'y'
  const rooms = o.rooms !== false
  const walls: AptWall[] = []
  const openings: PlanOpening[] = []
  const fixtures: AptFixture[] = []
  const balconies: AptBalcony[] = []
  const door = (u: number, v: number, along: 'x' | 'y', d: { w: number; h: number }, label: string, subtype: string, into: [number, number], hinge: [number, number]) =>
    openings.push({ type: 'door', subtype, label, ...at(u, v), along, widthMm: d.w, heightMm: d.h, level, swingInto: at(...into), hingeNear: at(...hinge) })
  const wall = (u1: number, v1: number, u2: number, v2: number) => {
    const A = at(u1, v1), B = at(u2, v2)
    walls.push({ x1: A.x, y1: A.y, x2: B.x, y2: B.y, level, kind: 'partition' })
  }
  // The entry, on the wall across from the outside, by the bath.
  const entryU = widthMm - BATH_W - DOOR.suite.w / 2 - 6 * IN
  door(entryU, depthMm, alongU, DOOR.suite, `${name} entry`, 'Suite Entry (20 min)', [entryU, depthMm / 2], [widthMm - BATH_W, depthMm])
  // A window on the outside wall in each bedroom (a studio's light is its patio door).
  const bedWindow = (u: number, label: string) => {
    const W0 = at(u, 0)
    openings.push({ type: 'window', subtype: 'Single Hung', label, x: W0.x, y: W0.y, along: alongU, widthMm: WIN.bedroom.w, heightMm: WIN.bedroom.h, level, sillM: WIN.bedroom.sill })
  }
  if (bedW) bedWindow(bedW / 2, `${name} bedroom window`)
  if (bed2W) bedWindow(widthMm - bed2W / 2, `${name} bedroom 2 window`)
  fitSuite({ at, insideThicknessMm: o.insideThicknessMm, widthMm, depthMm, shellHalfMm: sh, level, name, rooms, balcony: o.balcony, walls, openings, fixtures, balconies, bedWMm: bedW, ...(bed2W ? { bed2WMm: bed2W } : {}) })
  if (rooms) {
    const bedV = sh + BED_D
    if (bedW) {
      wall(BED_W, sh, BED_W, bedV)
      wall(0, bedV, BED_W, bedV)
      const bedDoorU = BED_W - DOOR.interior.w / 2 - 6 * IN
      door(bedDoorU, bedV, alongU, DOOR.interior, `${name} bedroom door`, 'Hinged Single', [bedDoorU, bedV - BED_D / 2], [BED_W, bedV])
    }
    if (bed2W) {
      // The second bedroom at the far party wall, the first one's mirror image.
      const u0 = widthMm - bed2W
      wall(u0, sh, u0, bedV)
      wall(u0, bedV, widthMm, bedV)
      const doorU = u0 + DOOR.interior.w / 2 + 6 * IN
      door(doorU, bedV, alongU, DOOR.interior, `${name} bedroom 2 door`, 'Hinged Single', [doorU, bedV - BED_D / 2], [u0, bedV])
    }
    const bathV = depthMm - BATH_D
    wall(widthMm - BATH_W, depthMm, widthMm - BATH_W, bathV)
    wall(widthMm - BATH_W, bathV, widthMm, bathV)
    const bathDoorU = widthMm - BATH_W + DOOR.bath.w / 2 + 6 * IN
    door(bathDoorU, bathV, alongU, DOOR.bath, `${name} bath door`, 'Hinged Single', [bathDoorU, bathV + BATH_D / 2], [widthMm - BATH_W, bathV])
  }
  return { walls, openings, fixtures, balconies, room: { name, level, x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2 } }
}
