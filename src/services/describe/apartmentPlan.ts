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
 *   - Two exit stairs, one at each end of the corridor, so no one is ever
 *     dead-ended; an elevator beside one of them.
 *
 * This writes that building down from a short program and returns it as data:
 * walls with what they are (podium concrete, suite separation, corridor,
 * partition, shell), the openings, the stairs and elevators, the floors. It
 * builds nothing itself; the store hangs it. Everything it lays out is an
 * ordinary wall or opening the user can move.
 *
 * THE PLAN (front at the top of the sheet, y = 0), every wood storey:
 *
 *   | lobby / | suite | suite | suite | suite | elev /  |
 *   |  entry  |-------+-------+-------+-------|  garb.  |
 *   |=========  corridor  ==========================    |
 *   |  stair  | suite | suite | suite | suite |  stair  |
 *
 * End bays hold the stairs (back), the lobby (front left: the building's front
 * door on the first wood storey) and the elevator (front right). Inside each
 * suite: a bedroom on the outside wall and a bathroom by the entry.
 *
 * Coordinates are millimetres, outside top-left corner at the origin. Walls
 * are centrelines. Pure: no React, no store.
 */
import type { PlanOpening, PlanRoom } from './housePlan'
import { MAX_BELOW_GRADE } from '../levels'

const FT = 304.8
const IN = 25.4

export interface ApartmentProgram {
  /** Wood storeys (1–6; six is the BCBC 2024 wood-frame limit). */
  woodStoreys: number
  /** A concrete podium (parkade) under the wood storeys. */
  podium: boolean
  /**
   * Parkade levels below grade under the podium: 0 to 3 (P1 to P3). Only with
   * a podium; each is a level of its own, -1 for P1, -2 for P2, -3 for P3.
   */
  parkadeLevels?: number
  /** Suites on each wood storey. */
  suitesPerFloor: number
  /** Lay out rooms inside each suite, or leave the suites open. */
  suiteRooms: boolean
  /** Outside wall thickness, so inside walls end on the shell's centreline. */
  shellThicknessMm: number
}

export type AptWallKind =
  /** Cast concrete: the podium's outside walls (the drawn shell) and its stair cores. */
  | 'podium'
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

export interface ApartmentLayout {
  widthMm: number
  depthMm: number
  /** Levels from the ground up: podium first if there is one. */
  levels: number
  /** The first level that is wood. */
  firstWoodLevel: number
  /** Parkade levels below grade (levels -1 down to -belowGrade). */
  belowGrade: number
  walls: AptWall[]
  openings: PlanOpening[]
  rooms: PlanRoom[]
  floors: AptFloor[]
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
}
const WIN = {
  bedroom: { w: 36 * IN, h: 48 * IN, sill: 0.61 },
  living: { w: 72 * IN, h: 60 * IN, sill: 0.46 },
  stair: { w: 24 * IN, h: 48 * IN, sill: 0.91 },
}

export const APT_MAX_WOOD = 6

export function planApartment(p: ApartmentProgram): ApartmentLayout {
  const wood = Math.max(1, Math.min(APT_MAX_WOOD, Math.round(p.woodStoreys)))
  const per = Math.max(2, Math.min(40, Math.round(p.suitesPerFloor)))
  const nFront = Math.ceil(per / 2)
  const nBack = per - nFront
  const W = 2 * BAY + nFront * SUITE_W
  const D = 2 * SUITE_D + CORRIDOR
  // The back row has one suite fewer when the count is odd: those suites are wider.
  const backW = (W - 2 * BAY) / nBack
  const s = p.shellThicknessMm / 2
  const firstWood = p.podium ? 1 : 0
  const levels = firstWood + wood
  // A parkade can only go down under a podium.
  const below = p.podium ? Math.max(0, Math.min(MAX_BELOW_GRADE, Math.round(p.parkadeLevels ?? 0))) : 0

  const walls: AptWall[] = []
  const openings: PlanOpening[] = []
  const rooms: PlanRoom[] = []
  const floors: AptFloor[] = []

  const cy1 = SUITE_D          // corridor, front face line
  const cy2 = SUITE_D + CORRIDOR
  const xL = BAY, xR = W - BAY // the suites run between these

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

  // ── The podium: cast walls (its shell is the drawn project), stair cores, a parkade door. ──
  if (p.podium) {
    // On grade, or a suspended slab when there is parkade under it.
    floors.push({ level: 0, x1: 0, y1: 0, x2: W, y2: D, kind: below > 0 ? 'suspended-slab' : 'slab' })
    for (const [x1, x2] of [[s, xL], [xR, W - s]] as const) {
      walls.push({ x1, y1: D - STAIR_D, x2, y2: D - STAIR_D, level: 0, kind: 'podium' })
    }
    walls.push({ x1: xL, y1: D - STAIR_D, x2: xL, y2: D - s, level: 0, kind: 'podium' })
    walls.push({ x1: xR, y1: D - STAIR_D, x2: xR, y2: D - s, level: 0, kind: 'podium' })
    door(W / 2, 0, 'x', 0, DOOR.parkade, 'Parkade door', 'Garage', true)
    // The exit stairs and the elevator start at the parkade floor; each stair
    // lets out to the outside at grade, and the lobby door is the front door.
    for (const [x1, x2, side] of [[s, xL, 'west'], [xR, W - s, 'east']] as const) {
      const cx = (x1 + x2) / 2
      openings.push({ type: 'stairs', subtype: 'Straight', label: `Exit stair (${side})`, x: cx, y: D - STAIR_D / 2, along: 'y', widthMm: STAIR_W, heightMm: 0, level: 0, runMm: STAIR_RUN })
      const end = side === 'west' ? x1 : x2
      door(cx, D - STAIR_D, 'x', 0, DOOR.exit, `Exit stair door (${side}, parkade)`, '45 min rated', false,
        { x: cx, y: D - STAIR_D / 2 }, { x: end, y: D - STAIR_D })
      door(side === 'west' ? s : W - s, D - STAIR_D / 2, 'y', 0, DOOR.exit, `Exit door (${side})`, 'Hinged Single', true,
        { x: side === 'west' ? -OUT : W + OUT, y: D - STAIR_D / 2 }, { x: side === 'west' ? s : W - s, y: D })
    }
    openings.push({ type: 'elevator', subtype: '', label: 'Elevator', x: W - BAY / 2, y: LOBBY_D / 2, along: 'x', widthMm: 7 * FT, heightMm: 0, level: 0 })
    door(BAY / 2, 0, 'x', 0, DOOR.entry, 'Front entrance (lobby)', 'Hinged Double', true, { x: BAY / 2, y: -OUT })
    rooms.push({ name: 'Parkade', level: 0, x1: 0, y1: 0, x2: W, y2: D - STAIR_D })
  }

  // ── The parkade below grade: P1 down to P3, each a level of its own. ──
  // Cast foundation walls round it, the two stair cores and the elevator
  // carried down, a slab on grade at the bottom and a suspended slab over
  // every level under it. The stairs and the elevator start at the lowest one.
  for (let k = 1; k <= below; k++) {
    const lv = -k
    floors.push({ level: lv, x1: 0, y1: 0, x2: W, y2: D, kind: k === below ? 'slab' : 'suspended-slab' })
    walls.push(
      { x1: s, y1: s, x2: W - s, y2: s, level: lv, kind: 'foundation' },
      { x1: W - s, y1: s, x2: W - s, y2: D - s, level: lv, kind: 'foundation' },
      { x1: W - s, y1: D - s, x2: s, y2: D - s, level: lv, kind: 'foundation' },
      { x1: s, y1: D - s, x2: s, y2: s, level: lv, kind: 'foundation' },
    )
    for (const [x1, x2] of [[s, xL], [xR, W - s]] as const) {
      walls.push({ x1, y1: D - STAIR_D, x2, y2: D - STAIR_D, level: lv, kind: 'podium' })
    }
    walls.push({ x1: xL, y1: D - STAIR_D, x2: xL, y2: D - s, level: lv, kind: 'podium' })
    walls.push({ x1: xR, y1: D - STAIR_D, x2: xR, y2: D - s, level: lv, kind: 'podium' })
    for (const [x1, x2, side] of [[s, xL, 'west'], [xR, W - s, 'east']] as const) {
      const cx = (x1 + x2) / 2
      openings.push({ type: 'stairs', subtype: 'Straight', label: `Exit stair (${side}, P${k})`, x: cx, y: D - STAIR_D / 2, along: 'y', widthMm: STAIR_W, heightMm: 0, level: lv, runMm: STAIR_RUN })
      door(cx, D - STAIR_D, 'x', lv, DOOR.exit, `Exit stair door (${side}, P${k})`, '45 min rated', false,
        { x: cx, y: D - STAIR_D / 2 }, { x: side === 'west' ? x1 : x2, y: D - STAIR_D })
    }
    openings.push({ type: 'elevator', subtype: '', label: `Elevator (P${k})`, x: W - BAY / 2, y: LOBBY_D / 2, along: 'x', widthMm: 7 * FT, heightMm: 0, level: lv })
    rooms.push({ name: `Parkade P${k}`, level: lv, x1: 0, y1: 0, x2: W, y2: D - STAIR_D })
  }

  // ── Every wood storey. ──
  for (let lv = firstWood; lv < levels; lv++) {
    const ground = lv === firstWood
    if (lv > 0) {
      // The outside walls of a storey above the drawn one.
      walls.push(
        { x1: s, y1: s, x2: W - s, y2: s, level: lv, kind: 'shell' },
        { x1: W - s, y1: s, x2: W - s, y2: D - s, level: lv, kind: 'shell' },
        { x1: W - s, y1: D - s, x2: s, y2: D - s, level: lv, kind: 'shell' },
        { x1: s, y1: D - s, x2: s, y2: s, level: lv, kind: 'shell' },
      )
      floors.push({ level: lv, x1: 0, y1: 0, x2: W, y2: D, kind: ground && p.podium ? 'suspended-slab' : 'joists' })
    } else {
      floors.push({ level: 0, x1: 0, y1: 0, x2: W, y2: D, kind: 'slab' })
    }

    // Corridor walls, end bay to end bay.
    walls.push({ x1: xL, y1: cy1, x2: xR, y2: cy1, level: lv, kind: 'corridor' })
    walls.push({ x1: xL, y1: cy2, x2: xR, y2: cy2, level: lv, kind: 'corridor' })

    // Suite separations: across each row, from the outside wall to the corridor.
    for (let i = 0; i <= nFront; i++) walls.push({ x1: xL + i * SUITE_W, y1: s, x2: xL + i * SUITE_W, y2: cy1, level: lv, kind: 'suite-separation' })
    for (let i = 0; i <= nBack; i++) walls.push({ x1: xL + i * backW, y1: cy2, x2: xL + i * backW, y2: D - s, level: lv, kind: 'suite-separation' })

    // End bays: the stairs at the back, the lobby and elevator at the front.
    for (const [x1, x2, side] of [[s, xL, 'west'], [xR, W - s, 'east']] as const) {
      walls.push({ x1, y1: D - STAIR_D, x2, y2: D - STAIR_D, level: lv, kind: 'suite-separation' })
      walls.push({ x1, y1: LOBBY_D, x2, y2: LOBBY_D, level: lv, kind: 'partition' })
      const cx = (x1 + x2) / 2
      door(cx, D - STAIR_D, 'x', lv, DOOR.exit, `Exit stair door (${side})`, '45 min rated', false,
        { x: cx, y: D - STAIR_D / 2 }, { x: side === 'west' ? x1 : x2, y: D - STAIR_D })
      if (lv < levels - 1) {
        openings.push({ type: 'stairs', subtype: 'Straight', label: `Exit stair (${side})`, x: cx, y: D - STAIR_D / 2, along: 'y', widthMm: STAIR_W, heightMm: 0, level: lv, runMm: STAIR_RUN })
      }
      win(cx, D, 'x', lv, WIN.stair, `Stair window (${side})`)
      rooms.push({ name: `Exit stair (${side})`, level: lv, x1, y1: D - STAIR_D, x2, y2: D })
    }
    // Front left: the lobby, with the building's front door on the first wood storey.
    rooms.push({ name: ground ? 'Lobby' : 'Storage', level: lv, x1: 0, y1: 0, x2: xL, y2: LOBBY_D })
    door(xL / 2, LOBBY_D, 'x', lv, DOOR.interior, ground ? 'Lobby door' : 'Storage door', 'Hinged Single', false,
      { x: xL / 2, y: LOBBY_D / 2 })
    if (ground && !p.podium) door(xL / 2, 0, 'x', lv, DOOR.entry, 'Front entrance', 'Hinged Double', true, { x: xL / 2, y: -OUT })
    // Front right: the elevator.
    openings.push({ type: 'elevator', subtype: '', label: 'Elevator', x: W - BAY / 2, y: LOBBY_D / 2, along: 'x', widthMm: 7 * FT, heightMm: 0, level: lv })
    rooms.push({ name: 'Elevator', level: lv, x1: xR, y1: 0, x2: W, y2: LOBBY_D })
    // At grade, each stair lets out to the outside.
    if (ground && !p.podium) {
      door(s, D - STAIR_D / 2, 'y', lv, DOOR.exit, 'Exit door (west)', 'Hinged Single', true,
        { x: -OUT, y: D - STAIR_D / 2 }, { x: s, y: D })
      door(W - s, D - STAIR_D / 2, 'y', lv, DOOR.exit, 'Exit door (east)', 'Hinged Single', true,
        { x: W + OUT, y: D - STAIR_D / 2 }, { x: W - s, y: D })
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
      win(x1 + BED_W + (x2 - x1 - BED_W) / 2, outY, 'x', lv, WIN.living, `${name} living window`)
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
    `${wood} wood storey${wood === 1 ? '' : 's'}${p.podium ? ' over a concrete podium (parkade)' : ''}${below ? `, ${below} parkade level${below === 1 ? '' : 's'} below grade (P1${below > 1 ? ` to P${below}` : ''})` : ''}, ${ft(W)}' x ${ft(D)}'`,
    `${per} suites a floor, ${totalSuites} in all; each 24' x 28' with a 20 min rated entry door${p.suiteRooms ? ', a bedroom and a bath' : ''}`,
    `${ft(CORRIDOR)}' corridor down the middle, an exit stair at each end, an elevator`,
    'Suite and corridor walls are fire separations (BCBC 3.3.1.1, 3.3.4.2): set the rated assembly on them',
  ]
  return { widthMm: W, depthMm: D, levels, firstWoodLevel: firstWood, belowGrade: below, walls, openings, rooms, floors, totalSuites, summary }
}
