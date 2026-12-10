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
}

export type AptWallKind =
  /** Cast concrete outside walls of a parkade level (the deepest is the drawn project). */
  | 'foundation'
  /** Cast concrete exit stair enclosure in the parkade (BCBC 3.4.4.1). */
  | 'exit-core'
  /** Between the parkade and a stair or the elevator (3.3.5.4.(1), 3.3.5.6, 3.3.5.7). */
  | 'vestibule'
  /** Round the electrical room (3.6.2.1.(6)). */
  | 'service'
  /** Outside walls of a wood storey above the drawn one. */
  | 'shell'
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
  widthMm: number
  depthMm: number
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

export function planApartment(p: ApartmentProgram): ApartmentLayout {
  const wood = Math.max(1, Math.min(APT_MAX_WOOD, Math.round(p.woodStoreys)))
  const parkade = Math.max(0, Math.min(APT_MAX_PARKADE, Math.round(p.parkadeLevels ?? (p.podium ? 1 : 0))))
  const per = Math.max(2, Math.min(40, Math.round(p.suitesPerFloor)))
  const nFront = Math.ceil(per / 2)
  const nBack = per - nFront
  const W = 2 * BAY + nFront * SUITE_W
  const D = 2 * SUITE_D + CORRIDOR
  // The back row has one suite fewer when the count is odd: those suites are wider.
  const backW = (W - 2 * BAY) / nBack
  const s = p.shellThicknessMm / 2
  const firstWood = parkade
  const levels = parkade + wood

  const walls: AptWall[] = []
  const openings: PlanOpening[] = []
  const rooms: PlanRoom[] = []
  const floors: AptFloor[] = []
  const balconies: AptBalcony[] = []
  const withBalconies = p.balconies !== false

  const cy1 = SUITE_D          // corridor, front face line
  const cy2 = SUITE_D + CORRIDOR
  const xL = BAY, xR = W - BAY // the suites run between these
  const pName = (lv: number) => `P${parkade - lv}`

  type Pt = { x: number; y: number }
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
  const SIDES = [[s, xL, 'west'], [xR, W - s, 'east']] as const
  const shell = (lv: number, kind: AptWallKind) => walls.push(
    { x1: s, y1: s, x2: W - s, y2: s, level: lv, kind },
    { x1: W - s, y1: s, x2: W - s, y2: D - s, level: lv, kind },
    { x1: W - s, y1: D - s, x2: s, y2: D - s, level: lv, kind },
    { x1: s, y1: D - s, x2: s, y2: s, level: lv, kind },
  )

  // ── Every level: the stairs, the elevator and the electrical room, stacked. ──
  for (let lv = 0; lv < levels; lv++) {
    for (const [, , side] of SIDES) {
      const [x1, x2] = side === 'west' ? [s, xL] : [xR, W - s]
      const cx = (x1 + x2) / 2
      if (lv < levels - 1) {
        openings.push({ type: 'stairs', subtype: 'Straight', label: `Exit stair (${side})`, x: cx, y: D - STAIR_D / 2, along: 'y', widthMm: STAIR_W, heightMm: 0, level: lv, runMm: STAIR_RUN })
      }
      rooms.push({ name: `Exit stair (${side})`, level: lv, x1, y1: D - STAIR_D, x2, y2: D })
    }
    openings.push({ type: 'elevator', subtype: '', label: 'Elevator', x: W - BAY / 2, y: LOBBY_D / 2, along: 'x', widthMm: 7 * FT, heightMm: 0, level: lv })
    // The electrical room, against the east outside wall between the elevator
    // and the stair. A service room for electrical equipment the Safety
    // Standards Act puts in one is a 1 h fire separation (BCBC 3.6.2.1.(6)),
    // so its door is 45 min (Table 3.1.8.4) and self-closing (3.1.8.13).
    const ex = W - s - ELEC_W
    walls.push(
      { x1: ex, y1: ELEC_Y, x2: W - s, y2: ELEC_Y, level: lv, kind: 'service' },
      { x1: ex, y1: ELEC_Y, x2: ex, y2: ELEC_Y + ELEC_D, level: lv, kind: 'service' },
      { x1: ex, y1: ELEC_Y + ELEC_D, x2: W - s, y2: ELEC_Y + ELEC_D, level: lv, kind: 'service' },
    )
    door(ex, ELEC_Y + ELEC_D / 2, 'y', lv, DOOR.interior, lv < parkade ? `Electrical room door (${pName(lv)})` : 'Electrical room door', '45 min rated', false,
      { x: ex + ELEC_W / 2, y: ELEC_Y + ELEC_D / 2 }, { x: ex, y: ELEC_Y })
    rooms.push({ name: 'Electrical room', level: lv, x1: ex, y1: ELEC_Y, x2: W - s, y2: ELEC_Y + ELEC_D })
  }

  // ── The parkade: P1 under Level 1, down to the deepest. ──
  for (let lv = 0; lv < parkade; lv++) {
    const P = pName(lv)
    floors.push({ level: lv, x1: 0, y1: 0, x2: W, y2: D, kind: lv === 0 ? 'slab' : 'suspended-slab' })
    // The deepest level's outside walls are the drawn project.
    if (lv > 0) shell(lv, 'foundation')
    for (const [, , side] of SIDES) {
      const [x1, x2] = side === 'west' ? [s, xL] : [xR, W - s]
      const inner = side === 'west' ? xL : xR
      const cx = (x1 + x2) / 2
      const vy = D - STAIR_D - VEST
      // The stair core, cast: an exit separation rated as the 2 h floor above
      // it (BCBC 3.4.4.1; 3.2.2.82 and 3.2.1.2 rate those floors 2 h). Its
      // door is 1.5 h (Table 3.1.8.4).
      walls.push({ x1, y1: D - STAIR_D, x2, y2: D - STAIR_D, level: lv, kind: 'exit-core' })
      walls.push({ x1: inner, y1: D - STAIR_D, x2: inner, y2: D - s, level: lv, kind: 'exit-core' })
      door(cx, D - STAIR_D, 'x', lv, DOOR.exit, `Exit stair door (${side}, ${P})`, '1.5 h rated', false,
        { x: cx, y: D - STAIR_D / 2 }, { x: side === 'west' ? x1 : x2, y: D - STAIR_D })
      // The vestibule in front of it: from a storage garage to a stair that
      // serves the storeys above, through a vestibule at least 1.8 m long
      // (3.3.5.4.(1), 3.3.5.7.(4)). The garage is separated from the other
      // occupancies by 1.5 h (3.3.5.6), so this door is 1 h.
      walls.push({ x1, y1: vy, x2, y2: vy, level: lv, kind: 'vestibule' })
      walls.push({ x1: inner, y1: vy, x2: inner, y2: D - STAIR_D, level: lv, kind: 'vestibule' })
      door(cx, vy, 'x', lv, DOOR.exit, `Stair vestibule door (${side}, ${P})`, '1 h rated', false,
        { x: cx, y: vy + VEST / 2 }, { x: side === 'west' ? x1 : x2, y: vy })
      rooms.push({ name: `Vestibule (${side})`, level: lv, x1, y1: vy, x2, y2: D - STAIR_D })
    }
    // The elevator, through a vestibule too.
    walls.push({ x1: xR, y1: LOBBY_D, x2: W - s, y2: LOBBY_D, level: lv, kind: 'vestibule' })
    walls.push({ x1: xR, y1: s, x2: xR, y2: LOBBY_D, level: lv, kind: 'vestibule' })
    door(W - BAY / 2, LOBBY_D, 'x', lv, DOOR.exit, `Elevator vestibule door (${P})`, '1 h rated', false,
      { x: W - BAY / 2, y: LOBBY_D / 2 }, { x: xR, y: LOBBY_D })
    rooms.push({ name: 'Elevator vestibule', level: lv, x1: xR, y1: 0, x2: W, y2: LOBBY_D })
    rooms.push({ name: `Parkade ${P}`, level: lv, x1: xL, y1: 0, x2: xR, y2: D })
    // P1 is where the ramp comes down from the street.
    if (lv === parkade - 1) door(W / 2, 0, 'x', lv, DOOR.parkade, 'Parkade gate (ramp from grade)', 'Garage', true)
  }

  // ── Every wood storey: Level 1 on the podium, up to the top. ──
  for (let lv = firstWood; lv < levels; lv++) {
    const ground = lv === firstWood
    const L = lv - firstWood + 1
    if (lv > 0) {
      // The outside walls of a storey above the drawn one.
      shell(lv, 'shell')
      // Level 1's floor is the podium slab: noncombustible, 2 h (3.2.1.2).
      floors.push({ level: lv, x1: 0, y1: 0, x2: W, y2: D, kind: ground ? 'suspended-slab' : 'joists' })
    } else {
      floors.push({ level: 0, x1: 0, y1: 0, x2: W, y2: D, kind: 'slab' })
    }

    // Corridor walls, end bay to end bay.
    walls.push({ x1: xL, y1: cy1, x2: xR, y2: cy1, level: lv, kind: 'corridor' })
    walls.push({ x1: xL, y1: cy2, x2: xR, y2: cy2, level: lv, kind: 'corridor' })

    // Suite separations: across each row, from the outside wall to the corridor.
    for (let i = 0; i <= nFront; i++) walls.push({ x1: xL + i * SUITE_W, y1: s, x2: xL + i * SUITE_W, y2: cy1, level: lv, kind: 'suite-separation' })
    for (let i = 0; i <= nBack; i++) walls.push({ x1: xL + i * backW, y1: cy2, x2: xL + i * backW, y2: D - s, level: lv, kind: 'suite-separation' })

    // End bays: the stairs at the back, the lobby at the front left. The
    // elevator at the front right opens onto the end of the corridor.
    for (const [, , side] of SIDES) {
      const [x1, x2] = side === 'west' ? [s, xL] : [xR, W - s]
      const cx = (x1 + x2) / 2
      // The stair enclosure is an exit separation, rated as the 1 h floor above
      // (3.4.4.1, 3.2.2.51.(2)(a)); its door is 45 min (Table 3.1.8.4).
      walls.push({ x1, y1: D - STAIR_D, x2, y2: D - STAIR_D, level: lv, kind: 'exit-separation' })
      door(cx, D - STAIR_D, 'x', lv, DOOR.exit, `Exit stair door (${side})`, '45 min rated', false,
        { x: cx, y: D - STAIR_D / 2 }, { x: side === 'west' ? x1 : x2, y: D - STAIR_D })
      win(cx, D, 'x', lv, WIN.stair, `Stair window (${side})`)
    }
    walls.push({ x1: s, y1: LOBBY_D, x2: xL, y2: LOBBY_D, level: lv, kind: 'partition' })
    // Front left: the lobby, with the building's front door on Level 1.
    rooms.push({ name: ground ? 'Lobby' : 'Storage', level: lv, x1: 0, y1: 0, x2: xL, y2: LOBBY_D })
    door(xL / 2, LOBBY_D, 'x', lv, DOOR.interior, ground ? 'Lobby door' : 'Storage door', 'Hinged Single', false,
      { x: xL / 2, y: LOBBY_D / 2 })
    rooms.push({ name: 'Elevator', level: lv, x1: xR, y1: 0, x2: W, y2: LOBBY_D })
    if (ground) {
      door(xL / 2, 0, 'x', lv, DOOR.entry, 'Front entrance', 'Hinged Double', true, { x: xL / 2, y: -OUT })
      // At grade each stair lets out to the outside: the exits from the
      // parkade come up and leave here too.
      door(s, D - STAIR_D / 2, 'y', lv, DOOR.exit, 'Exit door (west)', 'Hinged Single', true,
        { x: -OUT, y: D - STAIR_D / 2 }, { x: s, y: D })
      door(W - s, D - STAIR_D / 2, 'y', lv, DOOR.exit, 'Exit door (east)', 'Hinged Single', true,
        { x: W + OUT, y: D - STAIR_D / 2 }, { x: W - s, y: D })
    }

    // ── The suites, numbered by Level: 101, 102 on Level 1. ──
    let n = 0
    const suite = (x1: number, x2: number, front: boolean) => {
      n++
      const name = `Suite ${L}${String(n).padStart(2, '0')}`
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
      // The outside wall: the bedroom window, and the living room's window,
      // or its slider out to the patio (Level 1) or balcony (above).
      win(x1 + BED_W / 2, outY, 'x', lv, WIN.bedroom, `${name} bedroom window`)
      const livingX = x1 + BED_W + (x2 - x1 - BED_W) / 2
      if (withBalconies) {
        door(livingX, outY, 'x', lv, DOOR.slider, `${name} ${ground ? 'patio' : 'balcony'} door`, 'Patio Slider', true)
        // Level 1 gets a patio each; Level 2 a balcony each, stacked to the top.
        if (ground || lv === firstWood + 1) {
          const wy = front ? s : D - s
          balconies.push({
            level: lv, x1: x1 + BED_W + BALC_END, y1: wy, x2: x2 - BALC_END, y2: wy,
            depthMm: BALC_D, kind: ground ? 'patio' : 'wood', guard: 'picket', stack: !ground, suite: name,
          })
        }
      } else {
        win(livingX, outY, 'x', lv, WIN.living, `${name} living window`)
      }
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
    for (let i = 0; i < nFront; i++) suite(xL + i * SUITE_W, xL + (i + 1) * SUITE_W, true)
    for (let i = 0; i < nBack; i++) suite(xL + i * backW, xL + (i + 1) * backW, false)
  }

  const totalSuites = per * wood
  const ft = (mm: number) => Math.round(mm / FT)
  const summary = [
    `${wood} wood storey${wood === 1 ? '' : 's'}, Level 1 to Level ${wood}${parkade ? `, over ${parkade} level${parkade === 1 ? '' : 's'} of underground parking (P1${parkade > 1 ? ` to P${parkade}` : ''})` : ''}, ${ft(W)}' x ${ft(D)}'`,
    `${per} suites a floor, ${totalSuites} in all; each 24' x 28' with a 20 min rated entry door${p.suiteRooms ? ', a bedroom and a bath' : ''}`,
    `${ft(CORRIDOR)}' corridor down the middle, an exit stair at each end, an elevator, an electrical room on every floor`,
    'Suite and corridor walls are fire separations (BCBC 3.3.1.1, 3.3.4.2), stairs are exit separations (3.4.4.1): set the rated assembly on them',
  ]
  if (withBalconies) {
    summary.push(`A patio off each Level 1 suite${wood > 1 ? `, a balcony off each suite above (Level 2 to Level ${wood}), 1070 mm guard (3.3.1.18); over 610 mm deep they are sprinklered (3.2.5.12.(7))` : ''}`)
  }
  if (parkade) {
    summary.push('Level 1 stands on the podium slab: 2 h noncombustible over the parkade (3.2.1.2). Parkade sprinklered below grade (3.3.5.4.(8)); stairs and elevator through 1.8 m vestibules (3.3.5.4.(1), 3.3.5.7.(4))')
    summary.push('The ramp and the parking layout are not drawn: lay them out where the design puts them')
  }
  return { widthMm: W, depthMm: D, levels, parkadeLevels: parkade, firstWoodLevel: firstWood, walls, openings, rooms, floors, balconies, totalSuites, summary }
}
