/**
 * DESCRIBE IT — A MULTI-FAMILY BUILDING.
 *
 * "Five storey apartment over two levels of underground parking, eight suites
 * a floor" is the building going up on every second corner in BC:
 *
 *   - An underground parkade, P1 to P4 going DOWN: cast concrete walls and
 *     slabs, sprinklered below grade (BCBC 2024 3.3.5.4.(8)). BCBC 3.2.1.2 lets
 *     a basement storage garage count as its own building, so the wood storeys
 *     are counted from Level 1 up.
 *   - Level 1, the first storey, stands on the podium slab over P1: that slab
 *     is a 2 h noncombustible fire separation (3.2.1.2). Mitchell: "parkade
 *     isn't LVL 1, LVL 1 sits on top of the podium which leads down into P1
 *     P2 P3".
 *   - Each wood storey is a double-loaded corridor down the middle with a row
 *     of suites either side. Every suite has a 20-minute rated, self-closing
 *     entry door off the corridor and its windows on the outside wall.
 *   - The walls between suites and round the corridor are fire separations
 *     (BCBC 3.3.1.1, 3.3.4.2); the stair enclosures are exit separations
 *     (3.4.4.1).
 *   - Two exit stairs, one at each end of the corridor, from the bottom of the
 *     parkade to the top storey, letting out to the outside at grade; an
 *     elevator beside one of them. In the parkade both are reached through a
 *     vestibule (3.3.5.4.(1), 3.3.5.7.(4)).
 *   - An electrical room on every floor, stacked, so the risers run straight.
 *   - The elevator in its own hoistway from the pit to the top storey, rated
 *     as the floors it passes (3.5.3.1): cast concrete through the parkade,
 *     rated wood frame above.
 *
 * This writes that building down from a short program and returns it as data:
 * walls with what they are, the openings, the stairs and elevators, the
 * floors. It builds nothing itself; the store hangs it. Everything it lays out
 * is an ordinary wall, opening or room the user can move, resize or delete.
 *
 * THE PLAN (front at the top of the sheet, y = 0), every wood storey:
 *
 *   | lobby / | suite | suite | suite | suite | elev    |
 *   | storage |-------+-------+-------+-------|  [elec] |
 *   |=========  corridor  ==========================    |
 *   |  stair  | suite | suite | suite | suite |  stair  |
 *
 * End bays hold the stairs (back), the lobby (front left: the building's front
 * door on Level 1), the elevator (front right) and the electrical room (right,
 * against the outside wall). Inside each suite: a bedroom on the outside wall
 * and a bathroom by the entry. Each parkade level keeps the same stair cores,
 * elevator and electrical room; the rest is parking.
 *
 * Levels are numbered from the bottom: 0 is the deepest parkade level (or
 * Level 1 when there is no parkade). Coordinates are millimetres, outside
 * top-left corner at the origin. Walls are centrelines. Pure: no React, no
 * store.
 */
import type { PlanOpening, PlanRoom } from './housePlan'

const FT = 304.8
const IN = 25.4

export interface ApartmentProgram {
  /** Wood storeys (1–6; six is the BCBC 2024 wood-frame limit). */
  woodStoreys: number
  /** Parkade levels below grade, under Level 1 (0–4). */
  parkadeLevels?: number
  /** Saved before parkade levels could be counted: a podium meant one level. */
  podium?: boolean
  /** Suites on each wood storey. */
  suitesPerFloor: number
  /** Lay out rooms inside each suite, or leave the suites open. */
  suiteRooms: boolean
  /** A patio off each Level 1 suite and a balcony off each suite above,
   *  stacked; the living room opens onto it through a patio slider. On unless
   *  false. */
  balconies?: boolean
  /** Outside wall thickness, so inside walls end on the shell's centreline. */
  shellThicknessMm: number
  /**
   * bar: one double-loaded wing, a stair at each end. L: two wings joined at
   * a corner, a stair at the far end of each, the elevator and the electrical
   * room in the inside corner, a corner suite on the outside corner. Same
   * corridor, same suites, turned. Bar unless 'L'.
   */
  shape?: 'bar' | 'L'
  /** The roof's rise in 12: 0 for a flat roof (the default). Under 3 in 12
   *  (1 in 4) a building over 3 storeys needs roof access (BCBC 3.2.5.3). */
  roofSlope?: number
}

export type AptWallKind =
  /** Cast concrete outside walls of a parkade level (the deepest is the drawn project). */
  | 'foundation'
  /** Cast concrete exit stair enclosure in the parkade (BCBC 3.4.4.1). */
  | 'exit-core'
  /** Between the parkade and a stair or the elevator (3.3.5.4.(1), 3.3.5.6, 3.3.5.7). */
  | 'vestibule'
  /** The elevator hoistway through the parkade: cast concrete, 2 h (3.5.3.1). */
  | 'hoistway-core'
  /** The elevator hoistway through a wood storey: rated wood frame, 1 h (3.5.3.1). */
  | 'hoistway'
  /** Round the electrical room (3.6.2.1.(6)). */
  | 'service'
  /** Outside walls of a wood storey above the drawn one. */
  | 'shell'
  /** The doghouse on the roof round the stair up to it (BCBC 3.2.2.14.(3)). */
  | 'rooftop'
  /** Between two suites: a fire separation. */
  | 'suite-separation'
  /** A wood storey's stair enclosure: an exit separation (3.4.4.1). */
  | 'exit-separation'
  /** Corridor walls: a fire separation, and the joists' bearing line. */
  | 'corridor'
  /** Inside a suite, or round the lobby. */
  | 'partition'

export interface AptWall {
  x1: number; y1: number; x2: number; y2: number
  level: number
  kind: AptWallKind
}

export interface AptFloor {
  level: number
  x1: number; y1: number; x2: number; y2: number
  /** slab: on grade or suspended concrete. joists: a wood floor. */
  kind: 'slab' | 'suspended-slab' | 'joists'
}

/** A balcony or patio off a suite's outside wall, on the wall's centre line (mm). */
export interface AptBalcony {
  level: number
  x1: number; y1: number; x2: number; y2: number
  depthMm: number
  kind: 'wood' | 'concrete' | 'patio'
  guard: 'glass' | 'picket'
  /** The same balcony on every storey above, to the top. */
  stack: boolean
  suite: string
}

export interface ApartmentLayout {
  shape: 'bar' | 'L'
  /** The bounding box: outside face to outside face. */
  widthMm: number
  depthMm: number
  /** The outside face, corner by corner, clockwise from the top-left (mm). */
  outlineMm: Array<{ x: number; y: number }>
  /** The footprint as rectangles: one for a bar, two for an L. */
  rects: Array<{ x1: number; y1: number; x2: number; y2: number }>
  /** The main roof over the top storey: the footprint, less the doghouse. */
  roofRects: Array<{ x1: number; y1: number; x2: number; y2: number }>
  /** The roof level, where the doghouse stands: one above the top storey. Not a
   *  storey (BCBC 3.2.1.1.(1)). Absent when the roof needs no stair to it. */
  rooftopLevel?: number
  /** The doghouse, outside face to outside face, on the roof level. */
  doghouse?: { x1: number; y1: number; x2: number; y2: number }
  /** The longest walk from a suite door to an exit stair door along the
   *  corridor, metres (BCBC 3.4.2.4.(2), 3.4.2.5.(1)(c): 45 m sprinklered). */
  maxTravelM: number
  /** Levels from the bottom up: the parkade levels first, then the wood storeys. */
  levels: number
  /** Parkade levels under Level 1. */
  parkadeLevels: number
  /** The first level that is wood: Level 1, on the podium slab over P1. */
  firstWoodLevel: number
  walls: AptWall[]
  openings: PlanOpening[]
  rooms: PlanRoom[]
  floors: AptFloor[]
  balconies: AptBalcony[]
  totalSuites: number
  summary: string[]
}

// ─── Standard sizes ──────────────────────────────────────────────────────────

/** A 1-bed suite, 24 x 28: the common rental module. */
const SUITE_W = 24 * FT
const SUITE_D = 28 * FT
/** BCBC asks 1100 mm; a double-loaded corridor is built at about 6 ft. */
const CORRIDOR = 6 * FT
/** End bays: an exit stair (two 44" flights and a landing) fits in 12 x 22. */
const BAY = 12 * FT
const STAIR_D = 22 * FT
const STAIR_W = 44 * IN
const STAIR_RUN = 10 * FT
const LOBBY_D = 20 * FT
/** A parkade vestibule must be at least 1.8 m long (BCBC 3.3.5.7.(4)(a)): 6 ft. */
const VEST = 6 * FT
/** The electrical room, the same spot on every floor so the risers run straight. */
const ELEC_W = 6 * FT
const ELEC_D = 8 * FT
/** It sits this far behind the lobby line, clear of the elevator and the stair door. */
const ELEC_Y = LOBBY_D + 4 * FT
/** An L's inside corner: the elevator's part of it, from the corridor. */
const CORE_ELEV_D = 14 * FT
/**
 * THE ELEVATOR: a 2500 lb machine-room-less car with a single-slide door.
 * KONE's catalogue says that car takes the 2010 x 610 mm stretcher BCBC
 * 3.5.4.1 asks for; a centre-opening door does not. The cab is 6'-8" x 4'-3½"
 * inside with a 42" side-slide entrance (TK Elevator's stretcher sheet). The
 * hoistway is about 8'-9" x 5'-9" clear (KONE, 2500 lb at 150 fpm), more in
 * a seismic zone; the supplier's layout sets the real size. Walls are laid on
 * their centrelines, so the shaft is laid out 8" bigger each way: half an 8"
 * wall each side.
 */
const HOIST_W = 8 * FT + 9 * IN + 8 * IN
const HOIST_D = 5 * FT + 9 * IN + 8 * IN
const CAR_W = 80 * IN
const CAR_D = 51.5 * IN
/** Typical pit and overhead for that car (KONE 5'-0" and about 13'-5"; Otis
 *  Gen2 5'-0" and 12'-7" at the least). For the summary, not drawn. */
const PIT_FT_IN = `5'-0"`
const OVERHEAD_FT_IN = `13'-5"`
/** Sprinklered: the walk from a suite door to an exit (BCBC 3.4.2.5.(1)(c)). */
const TRAVEL_MAX_M = 45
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
  elevator: { w: 42 * IN, h: 84 * IN },
  parkade: { w: 16 * FT, h: 8 * FT },
  slider: { w: 72 * IN, h: 80 * IN },
}
/** Balconies come out 6 ft (the app's default balcony depth) and run the
 *  living room's width less a foot each end. */
const BALC_D = 6 * FT
const BALC_END = 1 * FT
const WIN = {
  bedroom: { w: 36 * IN, h: 48 * IN, sill: 0.61 },
  /** The living room's door out to the balcony or patio: a 6'-0" x 6'-8" slider. */
  living: { w: 72 * IN, h: 60 * IN, sill: 0.46 },
  stair: { w: 24 * IN, h: 48 * IN, sill: 0.91 },
}

export const APT_MAX_WOOD = 6
export const APT_MAX_PARKADE = 4

type Pt = { x: number; y: number }
/** A local frame: u along `eu`, v along `ev`, from `o`. */
interface Frame { o: Pt; eu: Pt; ev: Pt }
const at = (f: Frame, u: number, v: number): Pt => ({ x: f.o.x + u * f.eu.x + v * f.ev.x, y: f.o.y + u * f.eu.y + v * f.ev.y })
const axisOf = (d: Pt): 'x' | 'y' => (Math.abs(d.x) > 0.5 ? 'x' : 'y')
const slide = (f: Frame, du: number): Frame => ({ ...f, o: at(f, du, 0) })

type Rect = { x1: number; y1: number; x2: number; y2: number }
/** A rectangle less a smaller one inside it, as up to four rectangles. One
 *  that is not inside it comes back whole. */
function cutCorner(r: Rect, c: Rect): Rect[] {
  const e = 1
  if (c.x1 < r.x1 - e || c.x2 > r.x2 + e || c.y1 < r.y1 - e || c.y2 > r.y2 + e) return [{ ...r }]
  const out: Rect[] = []
  if (c.y1 > r.y1 + e) out.push({ x1: r.x1, y1: r.y1, x2: r.x2, y2: c.y1 })
  if (c.x1 > r.x1 + e) out.push({ x1: r.x1, y1: c.y1, x2: c.x1, y2: c.y2 })
  if (c.x2 < r.x2 - e) out.push({ x1: c.x2, y1: c.y1, x2: r.x2, y2: c.y2 })
  if (c.y2 < r.y2 - e) out.push({ x1: r.x1, y1: c.y2, x2: r.x2, y2: r.y2 })
  return out
}

export function planApartment(p: ApartmentProgram): ApartmentLayout {
  const L = p.shape === 'L'
  const wood = Math.max(1, Math.min(APT_MAX_WOOD, Math.round(p.woodStoreys)))
  const parkade = Math.max(0, Math.min(APT_MAX_PARKADE, Math.round(p.parkadeLevels ?? (p.podium ? 1 : 0))))
  const per = Math.max(L ? 7 : 2, Math.min(40, Math.round(p.suitesPerFloor)))
  const D = 2 * SUITE_D + CORRIDOR
  const s = p.shellThicknessMm / 2
  const firstWood = parkade
  const levels = parkade + wood
  const cy1 = SUITE_D          // wing A's corridor, front face line
  const cy2 = SUITE_D + CORRIDOR
  const xL = BAY

  // ── The footprint. ──
  // A bar: suites from xL to xR, front row and back row.
  // An L: wing A along the top as far as the corner square (the last D x D),
  // wing B down from it on the right. kA suites in wing A's back row, kB in
  // wing B's west row; the front and east rows have one more each where they
  // run past the inside corner, and the outside corner is one suite.
  const nFront = Math.ceil(per / 2)
  const nBack = per - nFront
  const kA = Math.max(1, Math.round((per - 3) / 4))
  const kB = Math.max(1, Math.round((per - 3 - 2 * kA) / 2))
  const W = L ? BAY + kA * SUITE_W + D : 2 * BAY + nFront * SUITE_W
  const H = L ? D + kB * SUITE_W + BAY : D
  const cx0 = W - D, cx1 = W - SUITE_D - CORRIDOR   // the L's inside corner, x
  const xR = L ? cx1 : W - BAY
  const backW = L ? SUITE_W : (W - 2 * BAY) / nBack
  const outlineMm: Pt[] = L
    ? [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: cx0, y: H }, { x: cx0, y: D }, { x: 0, y: D }]
    : [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: D }, { x: 0, y: D }]
  const centre: Pt[] = L
    ? [{ x: s, y: s }, { x: W - s, y: s }, { x: W - s, y: H - s }, { x: cx0 + s, y: H - s }, { x: cx0 + s, y: D - s }, { x: s, y: D - s }]
    : [{ x: s, y: s }, { x: W - s, y: s }, { x: W - s, y: D - s }, { x: s, y: D - s }]
  const rects = L
    ? [{ x1: 0, y1: 0, x2: W, y2: D }, { x1: cx0, y1: D, x2: W, y2: H }]
    : [{ x1: 0, y1: 0, x2: W, y2: D }]

  const walls: AptWall[] = []
  const openings: PlanOpening[] = []
  const rooms: PlanRoom[] = []
  const floors: AptFloor[] = []
  const balconies: AptBalcony[] = []
  const withBalconies = p.balconies !== false
  const pName = (lv: number) => `P${parkade - lv}`

  const wall = (a: Pt, b: Pt, level: number, kind: AptWallKind) => walls.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, level, kind })
  const room = (name: string, level: number, a: Pt, b: Pt) =>
    rooms.push({ name, level, x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) })
  /** `into`: a point in the room it opens into. `hinge`: a point nearer its hinge jamb. */
  const door = (q: Pt, along: 'x' | 'y', level: number, d: { w: number; h: number }, label: string, subtype = 'Hinged Single', exterior = false, into?: Pt, hinge?: Pt) =>
    openings.push({
      type: 'door', subtype, label, x: q.x, y: q.y, along, widthMm: d.w, heightMm: d.h, level,
      ...(exterior ? { exterior: true } : {}),
      ...(into ? { swingInto: into } : {}),
      ...(hinge ? { hingeNear: hinge } : {}),
    })
  // EXITS SWING THE WAY YOU LEAVE: into the stair, and out of the building at
  // grade. Every outside door used to open in, as a house's does.
  const OUT = 1000
  const win = (q: Pt, along: 'x' | 'y', level: number, w: { w: number; h: number; sill: number }, label: string) =>
    openings.push({ type: 'window', subtype: 'Single Hung', label, x: q.x, y: q.y, along, widthMm: w.w, heightMm: w.h, level, sillM: w.sill })
  const shell = (lv: number, kind: AptWallKind) => centre.forEach((a, i) => wall(a, centre[(i + 1) % centre.length], lv, kind))
  const levelFloors = (lv: number, kind: AptFloor['kind']) => rects.forEach((r) => floors.push({ level: lv, ...r, kind }))

  // ── The end bays: an exit stair at the back of each, and at the front the
  // lobby (wing A's), storage, or (a bar's far end) the elevator. ──
  // u runs in from the end wall, v from the bay's front to its back.
  type Bay = { f: Frame; side: string; front: 'lobby' | 'storage' | 'elevator' }
  const bays: Bay[] = L
    ? [
        { f: { o: { x: 0, y: 0 }, eu: { x: 1, y: 0 }, ev: { x: 0, y: 1 } }, side: 'west', front: 'lobby' },
        { f: { o: { x: W, y: H }, eu: { x: 0, y: -1 }, ev: { x: -1, y: 0 } }, side: 'south', front: 'storage' },
      ]
    : [
        { f: { o: { x: 0, y: 0 }, eu: { x: 1, y: 0 }, ev: { x: 0, y: 1 } }, side: 'west', front: 'lobby' },
        { f: { o: { x: W, y: 0 }, eu: { x: -1, y: 0 }, ev: { x: 0, y: 1 } }, side: 'east', front: 'elevator' },
      ]
  const uc = (s + BAY) / 2

  // ── ROOF ACCESS. A building over 3 storeys with a roof flatter than 1 in 4
  // has its roof reached from the floor below, by a stair or by a hatch of at
  // least 550 x 900 mm with a fixed ladder (BCBC 3.2.5.3). Here, the stair: one
  // exit stair carries on up into a doghouse on the roof (the one beside the
  // elevator in a bar). A rooftop enclosure for a stairway used only for
  // access is not a storey (3.2.1.1.(1)). ──
  const roofAccess = wood > 3 && (p.roofSlope ?? 0) < 3
  const rooftopLevel = roofAccess ? levels : undefined
  const upBay = bays[1]

  // ── The hoistway, the same on every level: its two inside walls (the
  // others are walls already there), its door, the car in it, and the point
  // the car's door faces. A bar's is in the east bay's front corner against
  // the outside walls, its door toward the corridor. An L's is in the back
  // corner of the inside corner's elevator lobby, its door to wing A's
  // corridor. ──
  const ey = cy2 + CORE_ELEV_D
  const hoist: { walls: Array<[Pt, Pt]>; door: Pt; car: Pt; faces: Pt; room: [Pt, Pt] } = L
    ? {
        walls: [[{ x: cx0, y: ey - HOIST_D }, { x: cx0 + HOIST_W, y: ey - HOIST_D }], [{ x: cx0 + HOIST_W, y: ey - HOIST_D }, { x: cx0 + HOIST_W, y: ey }]],
        door: { x: cx0 + HOIST_W / 2, y: ey - HOIST_D },
        car: { x: cx0 + HOIST_W / 2, y: ey - HOIST_D / 2 },
        faces: { x: cx0 + HOIST_W / 2, y: cy2 },
        room: [{ x: cx0, y: ey - HOIST_D }, { x: cx0 + HOIST_W, y: ey }],
      }
    : (() => {
        const f = bays[1].f
        return {
          walls: [[at(f, s + HOIST_W, s), at(f, s + HOIST_W, s + HOIST_D)], [at(f, s, s + HOIST_D), at(f, s + HOIST_W, s + HOIST_D)]],
          door: at(f, s + HOIST_W / 2, s + HOIST_D),
          car: at(f, s + HOIST_W / 2, s + HOIST_D / 2),
          faces: at(f, s + HOIST_W / 2, LOBBY_D),
          room: [at(f, 0, 0), at(f, s + HOIST_W, s + HOIST_D)],
        }
      })()

  // ── Every level: the stairs, the elevator and the electrical room, stacked. ──
  for (let lv = 0; lv < levels; lv++) {
    for (const bay of bays) {
      const { f, side } = bay
      const toRoof = lv === levels - 1 && roofAccess && bay === upBay
      if (lv < levels - 1 || toRoof) {
        const q = at(f, uc, D - STAIR_D / 2)
        openings.push({ type: 'stairs', subtype: 'Straight', label: toRoof ? 'Stair to the roof' : `Exit stair (${side})`, x: q.x, y: q.y, along: axisOf(f.ev), widthMm: STAIR_W, heightMm: 0, level: lv, runMm: STAIR_RUN })
      }
      room(`Exit stair (${side})`, lv, at(f, 0, D - STAIR_D), at(f, BAY, D))
    }
    // The elevator in its hoistway, its door to the lobby or vestibule. The
    // hoistway is rated as the floor above the storey (3.5.3.1, Table 3.5.3.1):
    // 2 h through the parkade, under the 2 h podium and parkade slabs; 1 h
    // through the wood storeys, whose floors are 1 h (3.2.2.51). Its entrance
    // is the closure in that wall: 1.5 h, or 45 min (Table 3.1.8.4).
    const core = lv < firstWood
    const hk: AptWallKind = core ? 'hoistway-core' : 'hoistway'
    const hoistLabel = core ? `Elevator entrance (${pName(lv)})` : 'Elevator entrance'
    const hoistType = core ? 'Elevator entrance, 1.5 h rated' : 'Elevator entrance, 45 min rated'
    openings.push({
      type: 'elevator', subtype: '', label: 'Elevator', x: hoist.car.x, y: hoist.car.y, along: 'x',
      widthMm: CAR_W, depthMm: CAR_D, heightMm: 0, level: lv, facing: hoist.faces,
    })
    for (const [a, b] of hoist.walls) wall(a, b, lv, hk)
    door(hoist.door, 'x', lv, DOOR.elevator, hoistLabel, hoistType)
    room('Elevator hoistway', lv, hoist.room[0], hoist.room[1])
    // The electrical room. A service room for electrical equipment the Safety
    // Standards Act puts in one is a 1 h fire separation (BCBC 3.6.2.1.(6)),
    // so its door is 45 min (Table 3.1.8.4) and self-closing (3.1.8.13).
    const elecLabel = lv < parkade ? `Electrical room door (${pName(lv)})` : 'Electrical room door'
    if (L) {
      // In the inside corner, off wing B's corridor, behind the elevator.
      const ex = cx1 - ELEC_W
      wall({ x: ex, y: ey }, { x: cx1, y: ey }, lv, 'service')
      wall({ x: ex, y: ey }, { x: ex, y: D }, lv, 'service')
      if (lv < firstWood) {
        wall({ x: cx1, y: ey }, { x: cx1, y: D }, lv, 'service')
        wall({ x: ex, y: D }, { x: cx1, y: D }, lv, 'service')
      }
      door({ x: cx1, y: ey + 4 * FT }, 'y', lv, DOOR.interior, elecLabel, '45 min rated', false,
        { x: cx1 - ELEC_W / 2, y: ey + 4 * FT }, { x: cx1, y: ey })
      room('Electrical room', lv, { x: ex, y: ey }, { x: cx1, y: D })
    } else {
      // Against the east outside wall, between the elevator and the stair.
      const f = bays[1].f
      wall(at(f, s + ELEC_W, ELEC_Y), at(f, s, ELEC_Y), lv, 'service')
      wall(at(f, s + ELEC_W, ELEC_Y), at(f, s + ELEC_W, ELEC_Y + ELEC_D), lv, 'service')
      wall(at(f, s + ELEC_W, ELEC_Y + ELEC_D), at(f, s, ELEC_Y + ELEC_D), lv, 'service')
      door(at(f, s + ELEC_W, ELEC_Y + ELEC_D / 2), axisOf(f.ev), lv, DOOR.interior, elecLabel, '45 min rated', false,
        at(f, s + ELEC_W / 2, ELEC_Y + ELEC_D / 2), at(f, s + ELEC_W, ELEC_Y))
      room('Electrical room', lv, at(f, s, ELEC_Y), at(f, s + ELEC_W, ELEC_Y + ELEC_D))
    }
  }

  // ── The parkade: P1 under Level 1, down to the deepest. ──
  for (let lv = 0; lv < parkade; lv++) {
    const P = pName(lv)
    levelFloors(lv, lv === 0 ? 'slab' : 'suspended-slab')
    // The deepest level's outside walls are the drawn project.
    if (lv > 0) shell(lv, 'foundation')
    for (const { f, side, front } of bays) {
      const vy = D - STAIR_D - VEST
      // The stair core, cast: an exit separation rated as the 2 h floor above
      // it (BCBC 3.4.4.1; 3.2.2.82 and 3.2.1.2 rate those floors 2 h). Its
      // door is 1.5 h (Table 3.1.8.4).
      wall(at(f, s, D - STAIR_D), at(f, BAY, D - STAIR_D), lv, 'exit-core')
      wall(at(f, BAY, D - STAIR_D), at(f, BAY, D - s), lv, 'exit-core')
      door(at(f, uc, D - STAIR_D), axisOf(f.eu), lv, DOOR.exit, `Exit stair door (${side}, ${P})`, '1.5 h rated', false,
        at(f, uc, D - STAIR_D / 2), at(f, s, D - STAIR_D))
      // The vestibule in front of it: from a storage garage to a stair that
      // serves the storeys above, through a vestibule at least 1.8 m long
      // (3.3.5.4.(1), 3.3.5.7.(4)). The garage is separated from the other
      // occupancies by 1.5 h (3.3.5.6), so this door is 1 h.
      wall(at(f, s, vy), at(f, BAY, vy), lv, 'vestibule')
      wall(at(f, BAY, vy), at(f, BAY, D - STAIR_D), lv, 'vestibule')
      door(at(f, uc, vy), axisOf(f.eu), lv, DOOR.exit, `Stair vestibule door (${side}, ${P})`, '1 h rated', false,
        at(f, uc, vy + VEST / 2), at(f, s, vy))
      room(`Vestibule (${side})`, lv, at(f, 0, vy), at(f, BAY, D - STAIR_D))
      if (front === 'elevator') {
        // The elevator, through a vestibule too.
        wall(at(f, BAY, LOBBY_D), at(f, s, LOBBY_D), lv, 'vestibule')
        wall(at(f, BAY, s), at(f, BAY, LOBBY_D), lv, 'vestibule')
        door(at(f, BAY / 2, LOBBY_D), axisOf(f.eu), lv, DOOR.exit, `Elevator vestibule door (${P})`, '1 h rated', false,
          at(f, BAY / 2, LOBBY_D / 2), at(f, BAY, LOBBY_D))
        room('Elevator vestibule', lv, at(f, 0, s + HOIST_D), at(f, BAY, LOBBY_D))
      }
    }
    if (L) {
      // The elevator in the inside corner, through a vestibule.
      // Where the hoistway meets them, the vestibule's walls are the
      // hoistway's: 2 h, not 1.5 h.
      wall({ x: cx0, y: cy2 }, { x: cx1, y: cy2 }, lv, 'vestibule')
      wall({ x: cx1, y: cy2 }, { x: cx1, y: ey }, lv, 'vestibule')
      wall({ x: cx0, y: cy2 }, { x: cx0, y: ey - HOIST_D }, lv, 'vestibule')
      wall({ x: cx0, y: ey - HOIST_D }, { x: cx0, y: ey }, lv, 'hoistway-core')
      wall({ x: cx0, y: ey }, { x: cx0 + HOIST_W, y: ey }, lv, 'hoistway-core')
      wall({ x: cx0 + HOIST_W, y: ey }, { x: cx1 - ELEC_W, y: ey }, lv, 'vestibule')
      door({ x: (cx0 + cx1) / 2, y: cy2 }, 'x', lv, DOOR.exit, `Elevator vestibule door (${P})`, '1 h rated', false,
        { x: (cx0 + cx1) / 2, y: cy2 + CORE_ELEV_D / 2 }, { x: cx0, y: cy2 })
      room('Elevator vestibule', lv, { x: cx0, y: cy2 }, { x: cx1, y: ey - HOIST_D })
      room(`Parkade ${P}`, lv, { x: xL, y: 0 }, { x: cx0, y: D })
      room(`Parkade ${P}`, lv, { x: cx0, y: D }, { x: W, y: H - BAY })
    } else {
      room(`Parkade ${P}`, lv, { x: xL, y: 0 }, { x: xR, y: D })
    }
    // P1 is where the ramp comes down from the street.
    if (lv === parkade - 1) door({ x: (L ? cx0 : W) / 2, y: 0 }, 'x', lv, DOOR.parkade, 'Parkade gate (ramp from grade)', 'Garage', true)
  }

  // ── The suites. ──
  // A suite in its own frame: u along its outside wall, v in from it to the
  // corridor (dv). Bedroom on the outside wall at u = 0; bathroom by the entry
  // on the corridor wall. `entryU` sets the entry for a corner suite whose
  // corridor wall is mostly another suite's: the bath goes beside it.
  let n = 0
  const suiteDoors: Pt[] = []
  const suite = (f: Frame, wu: number, dv: number, lv: number, ground: boolean, L1: number, opts: { entryU?: number; sideWindow?: boolean } = {}) => {
    n++
    const name = `Suite ${L1}${String(n).padStart(2, '0')}`
    const au = axisOf(f.eu), av = axisOf(f.ev)
    room(name, lv, at(f, 0, 0), at(f, wu, dv))
    const bathU0 = opts.entryU !== undefined ? opts.entryU + DOOR.suite.w / 2 + 6 * IN : wu - BATH_W
    const entryU = opts.entryU ?? bathU0 - DOOR.suite.w / 2 - 6 * IN
    // The entry off the corridor, beside the bath. It opens into the suite,
    // hinged by the bath wall so it folds back against it. Rows facing each
    // other across the corridor are mirror images, so one is left hand and
    // the other right; each door flips on the edit rail.
    door(at(f, entryU, dv), au, lv, DOOR.suite, `${name} entry`, 'Suite Entry (20 min)', false,
      at(f, entryU, dv / 2), at(f, bathU0, dv))
    suiteDoors.push(at(f, entryU, dv))
    // The outside wall: the bedroom window, and the living room's window,
    // or its slider out to the patio (Level 1) or balcony (above).
    win(at(f, BED_W / 2, 0), au, lv, WIN.bedroom, `${name} bedroom window`)
    if (opts.sideWindow) win(at(f, wu, dv / 2), av, lv, WIN.bedroom, `${name} side window`)
    const livingU = BED_W + (wu - BED_W) / 2
    if (withBalconies) {
      door(at(f, livingU, 0), au, lv, DOOR.slider, `${name} ${ground ? 'patio' : 'balcony'} door`, 'Patio Slider', true)
      // Level 1 gets a patio each; Level 2 a balcony each, stacked to the top.
      if (ground || lv === firstWood + 1) {
        const a = at(f, BED_W + BALC_END, s), b = at(f, wu - BALC_END, s)
        balconies.push({
          level: lv, x1: a.x, y1: a.y, x2: b.x, y2: b.y,
          depthMm: BALC_D, kind: ground ? 'patio' : 'wood', guard: 'picket', stack: !ground, suite: name,
        })
      }
    } else {
      win(at(f, livingU, 0), au, lv, WIN.living, `${name} living window`)
    }
    if (!p.suiteRooms) return
    // Bedroom on the outside wall.
    const bedV = s + BED_D
    wall(at(f, BED_W, s), at(f, BED_W, bedV), lv, 'partition')
    wall(at(f, 0, bedV), at(f, BED_W, bedV), lv, 'partition')
    const bedDoorU = BED_W - DOOR.interior.w / 2 - 6 * IN
    door(at(f, bedDoorU, bedV), au, lv, DOOR.interior, `${name} bedroom door`, 'Hinged Single', false,
      at(f, bedDoorU, bedV - BED_D / 2), at(f, BED_W, bedV))
    // Bathroom by the entry, on the corridor wall.
    const bathV = dv - BATH_D
    wall(at(f, bathU0, dv), at(f, bathU0, bathV), lv, 'partition')
    wall(at(f, bathU0, bathV), at(f, bathU0 + BATH_W, bathV), lv, 'partition')
    if (bathU0 + BATH_W < wu - 1) wall(at(f, bathU0 + BATH_W, dv), at(f, bathU0 + BATH_W, bathV), lv, 'partition')
    const bathDoorU = bathU0 + DOOR.bath.w / 2 + 6 * IN
    door(at(f, bathDoorU, bathV), au, lv, DOOR.bath, `${name} bath door`, 'Hinged Single', false,
      at(f, bathDoorU, bathV + BATH_D / 2), at(f, bathU0, bathV))
  }
  /** A row of suites along an outside wall: a fire separation at every boundary. */
  const row = (f: Frame, bounds: number[], dv: number, lv: number, ground: boolean, L1: number) => {
    for (const u of bounds) wall(at(f, u, s), at(f, u, dv), lv, 'suite-separation')
    for (let i = 0; i + 1 < bounds.length; i++) suite(slide(f, bounds[i]), bounds[i + 1] - bounds[i], dv, lv, ground, L1)
  }
  const steps = (from: number, k: number, w: number) => Array.from({ length: k + 1 }, (_, i) => from + i * w)

  // ── Every wood storey: Level 1 on the podium, up to the top. ──
  for (let lv = firstWood; lv < levels; lv++) {
    const ground = lv === firstWood
    const L1 = lv - firstWood + 1
    n = 0
    if (lv > 0) {
      // The outside walls of a storey above the drawn one.
      shell(lv, 'shell')
      // Level 1's floor is the podium slab: noncombustible, 2 h (3.2.1.2).
      levelFloors(lv, ground ? 'suspended-slab' : 'joists')
    } else {
      levelFloors(0, 'slab')
    }

    // The end bays.
    for (const { f, side, front } of bays) {
      // The stair enclosure is an exit separation, rated as the 1 h floor above
      // (3.4.4.1, 3.2.2.51.(2)(a)); its door is 45 min (Table 3.1.8.4).
      wall(at(f, s, D - STAIR_D), at(f, BAY, D - STAIR_D), lv, 'exit-separation')
      door(at(f, uc, D - STAIR_D), axisOf(f.eu), lv, DOOR.exit, `Exit stair door (${side})`, '45 min rated', false,
        at(f, uc, D - STAIR_D / 2), at(f, s, D - STAIR_D))
      win(at(f, uc, D), axisOf(f.eu), lv, WIN.stair, `Stair window (${side})`)
      if (front === 'elevator') {
        room('Elevator lobby', lv, at(f, 0, s + HOIST_D), at(f, BAY, LOBBY_D))
      } else {
        const lobby = front === 'lobby' && ground
        wall(at(f, s, LOBBY_D), at(f, BAY, LOBBY_D), lv, 'partition')
        room(lobby ? 'Lobby' : 'Storage', lv, at(f, 0, 0), at(f, BAY, LOBBY_D))
        door(at(f, BAY / 2, LOBBY_D), axisOf(f.eu), lv, DOOR.interior, lobby ? 'Lobby door' : `Storage door${L ? ` (${side})` : ''}`, 'Hinged Single', false,
          at(f, BAY / 2, LOBBY_D / 2))
        if (lobby) door(at(f, BAY / 2, 0), axisOf(f.eu), lv, DOOR.entry, 'Front entrance', 'Hinged Double', true, at(f, BAY / 2, -OUT))
      }
      // At grade each stair lets out to the outside: the exits from the
      // parkade come up and leave here too.
      if (ground) {
        door(at(f, s, D - STAIR_D / 2), axisOf(f.ev), lv, DOOR.exit, `Exit door (${side})`, 'Hinged Single', true,
          at(f, -OUT, D - STAIR_D / 2), at(f, s, D))
      }
    }

    if (!L) {
      // Corridor walls, end bay to end bay.
      wall({ x: xL, y: cy1 }, { x: xR, y: cy1 }, lv, 'corridor')
      wall({ x: xL, y: cy2 }, { x: xR, y: cy2 }, lv, 'corridor')
      // The suites, numbered by Level: 101, 102 on Level 1.
      row({ o: { x: 0, y: 0 }, eu: { x: 1, y: 0 }, ev: { x: 0, y: 1 } }, steps(xL, nFront, SUITE_W), SUITE_D, lv, ground, L1)
      row({ o: { x: 0, y: D }, eu: { x: 1, y: 0 }, ev: { x: 0, y: -1 } }, steps(xL, nBack, backW), SUITE_D, lv, ground, L1)
    } else {
      const ex = W - SUITE_D   // wing B's corridor, east face
      // Wing A's corridor runs from the west stair to the corner, where it
      // turns down wing B to the south stair: no dead end (3.3.1.9).
      wall({ x: xL, y: cy1 }, { x: ex, y: cy1 }, lv, 'corridor')
      wall({ x: xL, y: cy2 }, { x: cx0, y: cy2 }, lv, 'corridor')
      wall({ x: cx1, y: cy2 }, { x: cx1, y: H - BAY }, lv, 'corridor')
      wall({ x: ex, y: cy1 }, { x: ex, y: H - BAY }, lv, 'corridor')
      // The inside corner: the elevator open to the corridor, the electrical
      // room behind it, storage beside that.
      // Behind the hoistway the wall to the storage room is the hoistway's.
      wall({ x: cx0, y: ey }, { x: cx0 + HOIST_W, y: ey }, lv, 'hoistway')
      wall({ x: cx0 + HOIST_W, y: ey }, { x: cx1 - ELEC_W, y: ey }, lv, 'partition')
      room('Elevator lobby', lv, { x: cx0, y: cy2 }, { x: cx1, y: ey - HOIST_D })
      room('Storage', lv, { x: cx0, y: ey }, { x: cx1 - ELEC_W, y: D })
      door({ x: (cx0 + cx1 - ELEC_W) / 2, y: ey }, 'x', lv, DOOR.interior, 'Storage door (corner)', 'Hinged Single', false,
        { x: (cx0 + cx1 - ELEC_W) / 2, y: (ey + D) / 2 })
      // The suites, round the building: wing A's front row, the corner suite,
      // down wing B's east row, wing B's west row, wing A's back row.
      row({ o: { x: 0, y: 0 }, eu: { x: 1, y: 0 }, ev: { x: 0, y: 1 } }, [...steps(xL, kA, SUITE_W), cx1], SUITE_D, lv, ground, L1)
      suite({ o: { x: cx1, y: 0 }, eu: { x: 1, y: 0 }, ev: { x: 0, y: 1 } }, W - cx1, SUITE_D, lv, ground, L1,
        { entryU: CORRIDOR / 2, sideWindow: true })
      row({ o: { x: W, y: 0 }, eu: { x: 0, y: 1 }, ev: { x: -1, y: 0 } }, [cy1, ...steps(D, kB, SUITE_W)], SUITE_D, lv, ground, L1)
      row({ o: { x: cx0, y: 0 }, eu: { x: 0, y: 1 }, ev: { x: 1, y: 0 } }, steps(D, kB, SUITE_W), SUITE_D, lv, ground, L1)
      row({ o: { x: 0, y: D }, eu: { x: 1, y: 0 }, ev: { x: 0, y: -1 } }, steps(xL, kA, SUITE_W), SUITE_D, lv, ground, L1)
    }
  }

  // ── The doghouse: four walls round the stair bay on the roof level, flush
  // with the outside walls below, a door out onto the roof where each storey
  // has its stair door, a floor round the stair coming up, and its own roof.
  // The main roof leaves its bay out. ──
  let doghouse: { x1: number; y1: number; x2: number; y2: number } | undefined
  if (rooftopLevel !== undefined) {
    const { f } = upBay
    const lv = rooftopLevel
    const c = [at(f, s, D - STAIR_D), at(f, BAY, D - STAIR_D), at(f, BAY, D - s), at(f, s, D - s)]
    c.forEach((a, i) => wall(a, c[(i + 1) % 4], lv, 'rooftop'))
    door(at(f, uc, D - STAIR_D), axisOf(f.eu), lv, DOOR.exit, 'Roof access door', 'Hinged Single', true,
      at(f, uc, D - STAIR_D - OUT), at(f, s, D - STAIR_D))
    const a = at(f, 0, D - STAIR_D), b = at(f, BAY, D)
    doghouse = { x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) }
    room('Stair to the roof', lv, a, b)
    floors.push({ level: lv, ...doghouse, kind: 'joists' })
  }
  const roofRects = doghouse ? rects.flatMap((r) => cutCorner(r, doghouse!)) : rects.map((r) => ({ ...r }))

  // ── The walk from each suite door to the nearer exit stair door, along the
  // corridor (BCBC 3.4.2.4.(2) measures from the suite's egress door). ──
  const exits = bays.map(({ f }) => at(f, uc, D - STAIR_D))
  const mid = cy1 + CORRIDOR / 2
  const walk = (q: Pt): number => {
    if (!L) return Math.min(...exits.map((e) => Math.abs(q.x - e.x) + Math.abs(mid - e.y) + Math.abs(q.y - mid)))
    const jx = cx1 + CORRIDOR / 2                     // wing B's corridor, centre line
    const onB = q.y > cy2 + 1
    const toJ = onB ? Math.abs(q.x - jx) + (q.y - mid) : Math.abs(q.y - mid) + (jx - q.x)
    const west = exits[0], south = exits[1]
    const toWest = onB ? toJ + (jx - west.x) + Math.abs(west.y - mid) : Math.abs(q.y - mid) + (q.x - west.x) + Math.abs(west.y - mid)
    const toSouth = onB ? Math.abs(q.x - jx) + Math.abs(south.y - q.y) + Math.abs(south.x - jx) : toJ + Math.abs(south.y - mid) + Math.abs(south.x - jx)
    return Math.min(toWest, toSouth)
  }
  const maxTravelM = Math.round(Math.max(0, ...suiteDoors.map(walk)) / 100) / 10

  const totalSuites = (L ? 2 * kA + 2 * kB + 3 : per) * wood
  const perFloor = totalSuites / wood
  const ft = (mm: number) => Math.round(mm / FT)
  const summary = [
    `${wood} wood storey${wood === 1 ? '' : 's'}, Level 1 to Level ${wood}${parkade ? `, over ${parkade} level${parkade === 1 ? '' : 's'} of underground parking (P1${parkade > 1 ? ` to P${parkade}` : ''})` : ''}, ${L ? `L-shaped, ${ft(W)}' x ${ft(H)}' overall, wings ${ft(D)}' deep` : `${ft(W)}' x ${ft(D)}'`}`,
    `${perFloor} suites a floor, ${totalSuites} in all; each about 24' x 28' with a 20 min rated entry door${p.suiteRooms ? ', a bedroom and a bath' : ''}`,
    `${ft(CORRIDOR)}' corridor ${L ? 'round the L' : 'down the middle'}, an exit stair at each end, an elevator, an electrical room on every floor`,
    'Suite and corridor walls are fire separations (BCBC 3.3.1.1, 3.3.4.2), stairs are exit separations (3.4.4.1): set the rated assembly on them',
    'Elevator: a 2500 lb car with a single-slide door, which takes the 2010 x 610 mm stretcher (3.5.4.1); sign it as that elevator at the main entrance (3.5.4.1.(3))',
    `Hoistway about 8'-9" x 5'-9" clear, pit about ${PIT_FT_IN} below ${parkade ? `P${parkade}` : 'Level 1'}, about ${OVERHEAD_FT_IN} overhead above Level ${wood}, so it stands above the roof as an overrun. Typical figures: the elevator supplier's layout sets them`,
    `Hoistway rated as the floors it passes (3.5.3.1): ${parkade ? '2 h cast concrete through the parkade, ' : ''}1 h through the wood storeys; its entrances ${parkade ? '1.5 h and ' : ''}45 min (Table 3.1.8.4)${L ? `. Where it backs onto a suite, that wall needs STC 55 (5.8.1.1.(2))` : ''}`,
    maxTravelM <= TRAVEL_MAX_M
      ? `Longest walk from a suite door to an exit stair about ${maxTravelM} m: within the 45 m allowed sprinklered (3.4.2.5.(1)(c))`
      : `Longest walk from a suite door to an exit stair about ${maxTravelM} m: over the 45 m allowed sprinklered (3.4.2.5.(1)(c)). Shorten the ${L ? 'wings' : 'building'} or add a stair`,
  ]
  if (L && perFloor !== per) summary.push(`Asked for ${per} suites a floor: an L lays out in odd numbers, so it has ${perFloor}`)
  if (withBalconies) {
    summary.push(`A patio off each Level 1 suite${wood > 1 ? `, a balcony off each suite above (Level 2 to Level ${wood}), 1070 mm guard (3.3.1.18); over 610 mm deep they are sprinklered (3.2.5.12.(7))` : ''}`)
  }
  if (roofAccess) {
    summary.push(`Roof access (3.2.5.3, over 3 storeys with a flat roof): the ${upBay.side} exit stair carries on up into a doghouse on the roof, which is not a storey (3.2.1.1.(1)). A 550 x 900 mm hatch with a fixed ladder is the other way allowed`)
  }
  if (parkade) {
    summary.push('Level 1 stands on the podium slab: 2 h noncombustible over the parkade (3.2.1.2). Parkade sprinklered below grade (3.3.5.4.(8)); stairs and elevator through 1.8 m vestibules (3.3.5.4.(1), 3.3.5.7.(4))')
    summary.push('The ramp and the parking layout are not drawn: lay them out where the design puts them')
  }
  return {
    shape: L ? 'L' : 'bar', widthMm: W, depthMm: H, outlineMm, rects, roofRects, maxTravelM,
    ...(rooftopLevel !== undefined ? { rooftopLevel, doghouse } : {}),
    levels, parkadeLevels: parkade, firstWoodLevel: firstWood, walls, openings, rooms, floors, balconies, totalSuites, summary,
  }
}
