/**
 * ONE FLOOR, ONE ROOM — the detail sheets inside the set.
 *
 * Mitchell, 13 Dec 2026: "The real critical part here is going to be being able
 * to isolate and explore a floor or a room at a time ... just like there are
 * detail drawings within a set of drawings so too will we have them."
 *
 * A set of drawings goes plan → floor → room → detail. This file is the maths
 * for the first two steps down: where a floor is in the world, where each room
 * on it is, the box that cuts a room out of the building, and the camera pose
 * that frames either one. A detail (a wall section, a stair, a header) hangs
 * off a room the same way: it is a smaller box with its own framing.
 *
 * Pure: no React, no three.js, so it runs in a test.
 */

import type { ParsedWall, ParsedRoom } from '../types'
import { allRooms, roomWalls, type RoomRegion } from './roomRegions'

/** Print px → world metres on the ground, as the walls are stood up. */
export type ToWorld = (px: number, py: number) => { x: number; z: number }

/** An axis-aligned box in world metres. */
export interface WorldBox {
  min: [number, number, number]
  max: [number, number, number]
}

/** Storey heights: the ceiling (wall height) and floor-to-floor. */
export interface Storeys {
  ceilingM: number
  storeyM: number
}

/** The levels that have walls on them, lowest first. */
export function levelsWithWalls(walls: readonly ParsedWall[]): number[] {
  return [...new Set(walls.map((w) => w.level ?? 0))].sort((a, b) => a - b)
}

/** Bottom and top of a storey, metres. */
export function storeySpan(level: number, s: Storeys): [number, number] {
  const bottom = level * s.storeyM
  return [bottom, bottom + s.ceilingM]
}

/**
 * The box round one floor: every wall on it, end to end, from its deck to its
 * ceiling. Null when nothing is drawn on that floor.
 */
export function floorBox(walls: readonly ParsedWall[], level: number, toWorld: ToWorld, s: Storeys): WorldBox | null {
  const here = walls.filter((w) => (w.level ?? 0) === level)
  return boxOf(here, toWorld, storeySpan(level, s))
}

/** The box round the whole building: every floor, ground to top ceiling. */
export function buildingBox(walls: readonly ParsedWall[], toWorld: ToWorld, s: Storeys): WorldBox | null {
  const levels = levelsWithWalls(walls)
  if (levels.length === 0) return null
  const lo = storeySpan(levels[0], s)[0]
  const hi = storeySpan(levels[levels.length - 1], s)[1]
  return boxOf(walls, toWorld, [lo, hi])
}

function boxOf(walls: readonly ParsedWall[], toWorld: ToWorld, [y0, y1]: [number, number]): WorldBox | null {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity
  for (const w of walls) {
    for (const [px, py] of [[w.x1, w.y1], [w.x2, w.y2]] as const) {
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue
      const p = toWorld(px, py)
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z)
    }
  }
  if (!Number.isFinite(minX)) return null
  return { min: [minX, y0, minZ], max: [maxX, y1, maxZ] }
}

/** A room on a floor, ready to pick: where it is, and what to call it. */
export interface FloorRoom {
  /** Stable enough to key a list: the level and the seed point. */
  id: string
  level: number
  /** What the plan calls it, or "Room 3" ("Space 3" for a suite) when it has no name. */
  label: string
  /** True when the label came off the plan rather than a number we gave it. */
  named: boolean
  /** A point well inside the room, print px — where its tag sits. */
  seed: { x: number; y: number }
  /** The room's floor bounding box, print px, inside the wall faces. */
  rect: [number, number, number, number]
  region: RoomRegion
}

/**
 * Every closed room on a floor, in reading order (top row first, left to
 * right), each with a name off the plan where one lands inside it.
 */
export function roomsOnFloor(
  walls: ParsedWall[],
  level: number,
  mmPerPx: number | null,
  named: readonly NamedPoint[] = [],
): FloorRoom[] {
  return label(allRooms(roomWalls(walls, level), mmPerPx), level, named, 'Room')
}

/** A name on the plan and the point it sits at, print px. */
export type NamedPoint = Pick<ParsedRoom, 'name' | 'cx' | 'cy'>

// ─── Suites, by their party walls ────────────────────────────────────────────
//
// Mitchell, 13 Dec 2026: "Don't forget about party walls." On a multi-family
// floor the step between the floor and a room is the SUITE: the space inside
// its party walls (the rated walls between two suites, or a suite and the
// corridor) and the outside walls. Bedrooms and baths inside it are the next
// step down.

/** The rating a party wall carries: the 1 h separation between suites. */
export const PARTY_WALL_RATING = '1 h fire separation (BCBC 3.3.4.2)'

/**
 * The fire separation a wall is. A suite laid out by Describe it or ▦ Suite
 * sets it; a double-row wall picked or drawn by hand (the party wall: two rows
 * of studs and the air gap) is one too, without anyone having to say so.
 */
export function fireSeparationOf(w: Pick<ParsedWall, 'fireSeparation' | 'framingType'>): string | null {
  if (w.fireSeparation) return w.fireSeparation
  return /-double$/.test(w.framingType ?? '') ? PARTY_WALL_RATING : null
}

/** A wall between two suites, or a suite and the corridor: a rated fire separation that is not the podium. */
export function isPartyWall(w: Pick<ParsedWall, 'fireSeparation' | 'framingType'>): boolean {
  const f = fireSeparationOf(w) ?? ''
  return /separation/i.test(f) && !/podium/i.test(f)
}

/** Whether a floor has party walls on it, so it splits into suites. */
export function hasPartyWalls(walls: readonly ParsedWall[], level: number): boolean {
  return walls.some((w) => (w.level ?? 0) === level && isPartyWall(w))
}

/**
 * The walls a suite is found from: every rated wall on the floor and the
 * outside walls, without the partitions inside the suites. Outside is told
 * by where a wall runs (along the edge of the floor), not by its label: a
 * traced wall is stamped exterior by default, inside or not.
 */
export function suiteBoundWalls(walls: ParsedWall[], level: number): ParsedWall[] {
  const here = roomWalls(walls, level)
  if (here.length === 0) return here
  const xs = here.flatMap((w) => [w.x1, w.x2])
  const ys = here.flatMap((w) => [w.y1, w.y2])
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const tol = Math.max(12, Math.max(maxX - minX, maxY - minY) * 0.02)
  const along = (a: number, b: number, edge: number) => Math.abs(a - edge) < tol && Math.abs(b - edge) < tol
  const outside = (w: ParsedWall) =>
    along(w.x1, w.x2, minX) || along(w.x1, w.x2, maxX) || along(w.y1, w.y2, minY) || along(w.y1, w.y2, maxY)
  return here.filter((w) => !!w.fireSeparation || outside(w))
}

/**
 * Every suite on a floor (and the corridor, stairs and lobby, which the
 * same walls close off), in reading order. A suite gets the plan's name for
 * it where there is one ("Suite 201"); otherwise a number, "Space 3", since
 * a space found from walls alone may be a stair as well as a suite.
 */
export function suitesOnFloor(
  walls: ParsedWall[],
  level: number,
  mmPerPx: number | null,
  named: readonly NamedPoint[] = [],
): FloorRoom[] {
  if (!hasPartyWalls(walls, level)) return []
  return label(allRooms(suiteBoundWalls(walls, level), mmPerPx), level, named, 'Space')
}

/** The rooms inside a suite: the rooms on its floor whose middle is inside it. */
export function roomsInSuite(rooms: readonly FloorRoom[], suite: { rect: [number, number, number, number] }): FloorRoom[] {
  const [x1, y1, x2, y2] = suite.rect
  return rooms.filter((r) => r.seed.x > x1 && r.seed.x < x2 && r.seed.y > y1 && r.seed.y < y2)
}

function label(
  regions: Array<RoomRegion & { seed: { x: number; y: number } }>,
  level: number,
  named: readonly NamedPoint[],
  word: string,
): FloorRoom[] {
  // Reading order on a drawing: rows by the top edge, then left to right. A
  // tolerance keeps rooms whose tops differ by a hair in the same row.
  const rowTol = 0.25 * median(regions.map((r) => r.y2 - r.y1))
  regions.sort((a, b) => (Math.abs(a.y1 - b.y1) > rowTol ? a.y1 - b.y1 : a.x1 - b.x1))
  let n = 0
  return regions.map((r) => {
    const tag = named.find((t) => t.name && inside(r, t.cx, t.cy))
    n += 1
    return {
      id: `${level}:${Math.round(r.seed.x)},${Math.round(r.seed.y)}`,
      level,
      label: tag?.name ?? `${word} ${n}`,
      named: !!tag?.name,
      seed: r.seed,
      rect: [r.x1, r.y1, r.x2, r.y2],
      region: r,
    }
  })
}

function inside(r: RoomRegion, x: number, y: number): boolean {
  return r.rects.some(([x1, y1, x2, y2]) => x >= x1 && x <= x2 && y >= y1 && y <= y2)
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

/**
 * THE CUT ROUND A ROOM — a section box, like a detail callout drawn round part
 * of a plan. The room's floor rectangle, pushed out past its walls so the walls
 * themselves stay in the picture, from the underside of its deck to just over
 * its ceiling (the floor above is cut away so you look down into it). Planes are [nx, ny, nz, constant] in three.js's Plane form: a point
 * p is KEPT when n·p + constant >= 0.
 *
 * The four sides follow the print, so a print turned on the ground still gets a
 * box that sits square on its rooms.
 */
/**
 * How far under the wall top a floor or room is cut. THE CEILING HID THE SUITES:
 * the cut used to stop 5 cm OVER the wall top, and a ceiling board hangs just
 * under it (wall top less 1/2" or 5/8"), so isolating a floor of a described
 * apartment put a white lid over every suite and you never saw the layout. A
 * plan is a cut below the ceiling, so this one is too: under any board, two
 * layers of 5/8" for a rated ceiling included. The walls lose their top 5 cm,
 * the same as walls cut on a floor plan.
 */
export const CUT_UNDER_CEILING = 0.05

/**
 * THE CEILING WAS NEVER IN THE PICTURE (Mitchell, 14 Dec 2026: "we are still
 * not seeing ceiling framing"). Cut under the ceiling board, a picked floor or
 * suite loses its ceiling and the floor framing over it, which is the ceiling
 * framing of every storey under another. With the ceiling asked for, the cut
 * goes up to just under the subfloor of the floor above instead: the board, the
 * resilient channel and the joists it hangs from stay; the deck and the floor
 * above go.
 */
export const CUT_UNDER_SUBFLOOR = 0.025

/** How high a floor or room is cut: under its ceiling, or up under the floor above. */
export function cutTop(level: number, s: Storeys, showCeiling: boolean): number {
  const [, top] = storeySpan(level, s)
  return showCeiling ? (level + 1) * s.storeyM - CUT_UNDER_SUBFLOOR : top - CUT_UNDER_CEILING
}

/**
 * WHICH FLOOR YOU ARE LOOKING INTO (Mitchell, 15 Dec 2026: "you go to pick a
 * floor and you're looking at the top ... the ceiling, that's all you can
 * see"). The floor picked on the floor bar. Drawing on a floor counts too: the
 * cut used to stand down for the whole of drawing, so laying out suites on
 * floor 2 and turning to 3D brought every storey over it back. Null is the
 * whole building, and also while the work itself is up there: a roof, a
 * ceiling or a trade run being drawn.
 */
export function viewedFloor(v: {
  isolatedFloor: number | null
  traceMode: boolean
  activeLevel: number
  /** Drawing something at or over the ceiling: a roof, ceilings, a trade run. */
  drawingOverhead: boolean
  /** The highest storey with walls on it. */
  topLevel: number
}): number | null {
  if (!v.traceMode) return v.isolatedFloor
  if (v.drawingOverhead) return null
  if (v.isolatedFloor !== null) return v.activeLevel
  return v.topLevel > v.activeLevel ? v.activeLevel : null
}

export interface SectionCut {
  planes: Array<[number, number, number, number]>
  /** The same space as a world box, for framing the camera. */
  box: WorldBox
}

export function roomCut(
  rect: [number, number, number, number],
  level: number,
  toWorld: ToWorld,
  s: Storeys,
  padPx: number,
  floorDepthM = 0.34,
  showCeiling = false,
): SectionCut {
  const [x1, y1, x2, y2] = [rect[0] - padPx, rect[1] - padPx, rect[2] + padPx, rect[3] + padPx]
  // Corners round the room in print order: top-left, top-right, bottom-right, bottom-left.
  const c = [toWorld(x1, y1), toWorld(x2, y1), toWorld(x2, y2), toWorld(x1, y2)]
  const mid = { x: (c[0].x + c[2].x) / 2, z: (c[0].z + c[2].z) / 2 }
  const planes: Array<[number, number, number, number]> = []
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4]
    // A side's normal is square to it on the ground; point it at the middle.
    let nx = -(b.z - a.z), nz = b.x - a.x
    const len = Math.hypot(nx, nz) || 1
    nx /= len; nz /= len
    if (nx * (mid.x - a.x) + nz * (mid.z - a.z) < 0) { nx = -nx; nz = -nz }
    planes.push([nx, 0, nz, -(nx * a.x + nz * a.z)])
  }
  const [bottom] = storeySpan(level, s)
  const lo = bottom - floorDepthM
  const hi = cutTop(level, s, showCeiling)
  planes.push([0, 1, 0, -lo])   // keep above the deck's underside
  planes.push([0, -1, 0, hi])   // keep below just over the ceiling
  const xs = c.map((p) => p.x), zs = c.map((p) => p.z)
  return {
    planes,
    box: { min: [Math.min(...xs), lo, Math.min(...zs)], max: [Math.max(...xs), hi, Math.max(...zs)] },
  }
}

/**
 * THE CUT ROUND A FLOOR. Every layer that draws a storey was taught to hide the
 * others one by one, and half of them never were: the roof, drywall, ceilings,
 * doors and windows, balconies and the trades stayed up over a floor you had
 * isolated. Two horizontal cuts catch every one of them at once, the way a plan
 * is a cut through the building: from the underside of this floor's deck to
 * just under its ceiling board (CUT_UNDER_CEILING). The deck of the floor above sits above that, so you
 * look down into the rooms. The lowest floor keeps everything under it (slab,
 * footings, the print on the ground): nothing is in the way down there.
 */
export function floorCut(level: number, s: Storeys, floorAssemblyM: number, lowest: boolean, showCeiling = false): SectionCut {
  const [bottom] = storeySpan(level, s)
  const lo = bottom - floorAssemblyM - 0.02
  const hi = cutTop(level, s, showCeiling)
  const planes: Array<[number, number, number, number]> = [[0, -1, 0, hi]]
  if (!lowest) planes.push([0, 1, 0, -lo])
  return { planes, box: { min: [-Infinity, lowest ? -Infinity : lo, -Infinity], max: [Infinity, hi, Infinity] } }
}

/** Is a world point kept by every plane of a cut? (For tests and picking.) */
export function cutKeeps(cut: SectionCut, p: [number, number, number]): boolean {
  return cut.planes.every(([nx, ny, nz, k]) => nx * p[0] + ny * p[1] + nz * p[2] + k >= -1e-9)
}

/**
 * Camera pose that frames a box: target on its middle, far enough back that its
 * bounding sphere fits the narrower field of view, looking down at an angle so
 * you see into the floor or room rather than at the side of it. Steeper on a
 * phone, where the screen is tall and narrow.
 */
export function frameBox(
  box: WorldBox,
  aspect: number,
  fovDeg: number,
  mobile: boolean,
): { position: [number, number, number]; target: [number, number, number] } {
  const target: [number, number, number] = [
    (box.min[0] + box.max[0]) / 2,
    (box.min[1] + box.max[1]) / 2,
    (box.min[2] + box.max[2]) / 2,
  ]
  const radius = 0.5 * Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2])
  const vfov = (fovDeg * Math.PI) / 180
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * Math.max(0.0001, aspect))
  const minFov = Math.min(vfov, hfov)
  const dist = Math.max(1.5, (radius / Math.sin(minFov / 2)) * 1.1)
  const dx = mobile ? 0.45 : 0.8
  const dy = mobile ? 1.0 : 0.75
  const dz = mobile ? 0.45 : 0.8
  const len = Math.hypot(dx, dy, dz)
  return {
    position: [target[0] + (dx / len) * dist, target[1] + (dy / len) * dist, target[2] + (dz / len) * dist],
    target,
  }
}
