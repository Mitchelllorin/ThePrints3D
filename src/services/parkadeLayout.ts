/**
 * A PARKADE LEVEL, LAID OUT — what goes on the slab of a parkade under a
 * concrete podium: the columns that carry the slab over it, the stalls painted
 * on it with their drive aisles, and the ramp up to the level above.
 *
 * A parkade level used to be four cast walls round an empty slab, which reads
 * as a basement, not a parkade. This lays one out the way they are drawn, from
 * the numbers BC cities write down (Mitchell asked for it to be looked up):
 *
 *  - Stalls 2.5 m x 5.5 m and a 6.7 m drive aisle for 90 degree residential
 *    parking (City of Richmond Zoning Bylaw 8500, 7.5.5 and 7.5.11). Columns
 *    may not stand in a stall or the aisle (7.5.11), so they go on the lines
 *    between stalls, three stalls to a bay: 3 x 2.5 + a 0.6 m column = 8.1 m
 *    column spacing, a common podium grid. The 0.6 m square column and the 1.2 m
 *    set-back from the aisle are drafting defaults, not a bylaw number: the
 *    engineer sizes and places the real ones.
 *  - A two-way straight ramp 6.1 m wide, 12% at most, with a transition at
 *    each end at half the ramp's slope, held for 3.66 m (City of Kitchener,
 *    Urban Design Manual, Parking Structures). Surrey's own bylaw sets its own
 *    numbers; these are the ones to check against it.
 *
 * Pure numbers in a level's own frame: metres, centred on the slab, x and z as
 * the slab's own sides. The viewer (ParkadeLayer) turns this into meshes.
 */

import { FLOOR_SLAB_TYPES } from './framingGeometry'
import type { TracedLine } from '../types'

export const PARKADE = {
  stallW: 2.5,
  stallD: 5.5,
  aisle: 6.7,
  /** A square concrete column's side. */
  column: 0.6,
  /** Stalls between two columns. */
  stallsPerBay: 3,
  /** How far a column sits back from the aisle, into the stall row. */
  columnSetBack: 1.2,
  rampW: 6.1,
  rampSlope: 0.12,
  transitionLen: 3.66,
  transitionSlope: 0.06,
  /** Clear of the cast walls round the level. */
  wallClear: 0.35,
} as const

/** A wall in the level's frame: centreline and full thickness, metres. */
export interface ParkadeWall { x1: number; z1: number; x2: number; z2: number; t: number }
/** A spot to keep clear (a door, a stair, the elevator), metres. */
export interface KeepClear { x: number; z: number; r: number }

export interface ParkadeInput {
  lenX: number
  lenZ: number
  /** Walls on this level other than the ones round it: stair cores and the like. */
  walls: ParkadeWall[]
  keepClear: KeepClear[]
  /** Floor to floor: what the ramp climbs. Zero or less draws no ramp. */
  rise: number
  /**
   * Ramps placed on this level as objects (a described building's, or one the
   * user put down), as boxes in the level's frame. When there is one, the level
   * lays out no ramp of its own and keeps its stalls and columns off them: the
   * ramp is then wherever it was put, and moves when it is moved.
   */
  ramps?: Box[]
}

/** A rectangle in the level's frame. */
export interface Box { x1: number; z1: number; x2: number; z2: number }

/** One straight piece of the ramp, climbing from y0 to y1 along its run. */
export interface RampPiece { from: number; len: number; y0: number; y1: number }

export interface ParkadeLayout {
  columns: { x: number; z: number }[]
  stalls: Box[]
  /** The painted lines between stalls: each a centre and a length across x or z. */
  stallLines: { x: number; z: number; len: number; alongX: boolean }[]
  aisles: Box[]
  /**
   * The ramp: a strip along the front side of the slab (its lowest z when x is
   * the long side, else its lowest x), climbing along the long side.
   */
  ramp: null | { box: Box; alongX: boolean; pieces: RampPiece[] }
}

const EPS = 1e-6

/** Does a segment (thickened to t) touch a box? Liang–Barsky on the grown box. */
function segmentHitsBox(w: ParkadeWall, b: Box): boolean {
  const h = w.t / 2
  const x1 = Math.min(b.x1, b.x2) - h, x2 = Math.max(b.x1, b.x2) + h
  const z1 = Math.min(b.z1, b.z2) - h, z2 = Math.max(b.z1, b.z2) + h
  const dx = w.x2 - w.x1, dz = w.z2 - w.z1
  let t0 = 0, t1 = 1
  const clip = (p: number, q: number) => {
    if (Math.abs(p) < EPS) return q >= 0
    const r = q / p
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r }
    else { if (r < t0) return false; if (r < t1) t1 = r }
    return true
  }
  return clip(-dx, w.x1 - x1) && clip(dx, x2 - w.x1) && clip(-dz, w.z1 - z1) && clip(dz, z2 - w.z1)
}

function boxesOverlap(a: Box, b: Box): boolean {
  return a.x1 < b.x2 - EPS && b.x1 < a.x2 - EPS && a.z1 < b.z2 - EPS && b.z1 < a.z2 - EPS
}

function nearBox(k: KeepClear, b: Box): boolean {
  const cx = Math.max(b.x1, Math.min(k.x, b.x2))
  const cz = Math.max(b.z1, Math.min(k.z, b.z2))
  return Math.hypot(k.x - cx, k.z - cz) < k.r
}

/**
 * The ramp's pieces for a climb of `rise` over at most `room` metres: a
 * transition, the ramp, a transition. When the slab is too short for 12%,
 * the whole ramp steepens to fit, and the caller can say so.
 */
export function rampPieces(rise: number, room: number): RampPiece[] {
  const P = PARKADE
  const tRise = P.transitionLen * P.transitionSlope
  const midLen = Math.max(0, (rise - 2 * tRise) / P.rampSlope)
  const full = 2 * P.transitionLen + midLen
  const k = full > room ? room / full : 1
  const tLen = P.transitionLen * k, mLen = midLen * k
  // Rise shared the same way whatever the length: the slopes all steepen together.
  const tR = Math.min(tRise, rise / 2), mR = rise - 2 * tR
  return [
    { from: 0, len: tLen, y0: 0, y1: tR },
    { from: tLen, len: mLen, y0: tR, y1: tR + mR },
    { from: tLen + mLen, len: tLen, y0: tR + mR, y1: rise },
  ]
}

/** Total length of a ramp for a climb, at the slopes above. */
export function rampLength(rise: number): number {
  return rampPieces(rise, Infinity).reduce((s, p) => s + p.len, 0)
}

export function layoutParkade(input: ParkadeInput): ParkadeLayout {
  const P = PARKADE
  const alongX = input.lenX >= input.lenZ
  // Work in (u, v): u the long side, v the short one; back to (x, z) at the end.
  const lenU = alongX ? input.lenX : input.lenZ
  const lenV = alongX ? input.lenZ : input.lenX
  const toXZ = (u: number, v: number) => (alongX ? { x: u, z: v } : { x: v, z: u })
  const boxUV = (u1: number, v1: number, u2: number, v2: number): Box => {
    const a = toXZ(u1, v1), b = toXZ(u2, v2)
    return { x1: Math.min(a.x, b.x), z1: Math.min(a.z, b.z), x2: Math.max(a.x, b.x), z2: Math.max(a.z, b.z) }
  }
  const u0 = -lenU / 2 + P.wallClear, u1 = lenU / 2 - P.wallClear
  const v0 = -lenV / 2 + P.wallClear, v1 = lenV / 2 - P.wallClear

  const out: ParkadeLayout = { columns: [], stalls: [], stallLines: [], aisles: [], ramp: null }
  if (u1 - u0 < P.stallW * 2 || v1 - v0 < P.stallD) return out

  const placed = input.ramps ?? []
  const blocked = (b: Box) =>
    input.walls.some((w) => segmentHitsBox(w, b)) || input.keepClear.some((k) => nearBox(k, b))
    || placed.some((r) => boxesOverlap(r, b))

  // ── The ramp: along the front, in the middle of the long side, where the
  // parkade door is at grade. None when one has been placed. ──
  if (input.rise > 0 && v1 - v0 >= P.rampW && placed.length === 0) {
    const room = u1 - u0
    const pieces = rampPieces(input.rise, room)
    const len = pieces.reduce((s, p) => s + p.len, 0)
    const start = -len / 2
    out.ramp = { box: boxUV(start, v0, start + len, v0 + P.rampW), alongX, pieces: pieces.map((p) => ({ ...p, from: start + p.from })) }
  }
  const rampBox = out.ramp?.box ?? null

  // ── Rows across the short side: stalls, aisle, stalls; again if it fits. ──
  type Row = { kind: 'stall' | 'aisle'; a: number; b: number; aisleSide?: 1 | -1 }
  const rows: Row[] = []
  let v = v0
  const room = () => v1 - v
  while (room() >= P.stallD + P.aisle - EPS) {
    rows.push({ kind: 'stall', a: v, b: v + P.stallD, aisleSide: 1 }); v += P.stallD
    rows.push({ kind: 'aisle', a: v, b: v + P.aisle }); v += P.aisle
    if (room() >= P.stallD - EPS) { rows.push({ kind: 'stall', a: v, b: v + P.stallD, aisleSide: -1 }); v += P.stallD }
  }

  // ── Column lines along the long side: a column, three stalls, a column. ──
  const bay = P.stallsPerBay * P.stallW + P.column
  const lines: number[] = []
  for (let u = u0 + P.column / 2; u <= u1 - P.column / 2 + EPS; u += bay) lines.push(u)
  if (lines.length === 0) return out

  for (const row of rows) {
    if (row.kind === 'aisle') { out.aisles.push(boxUV(u0, row.a, u1, row.b)); continue }
    // The column stands on the bay line, set back from the aisle into the row.
    const cv = row.aisleSide === 1 ? row.b - P.columnSetBack : row.a + P.columnSetBack
    for (const cu of lines) {
      const h = P.column / 2
      const c = boxUV(cu - h, cv - h, cu + h, cv + h)
      if (rampBox && boxesOverlap(c, rampBox)) continue
      if (blocked(c)) continue
      out.columns.push(toXZ(cu, cv))
    }
    // Stalls between each pair of lines, and after the last up to the wall.
    const edges = [...lines, u1 + P.column / 2]
    const seen = new Set<string>()
    for (let i = 0; i + 1 < edges.length; i++) {
      const a = edges[i] + P.column / 2, b = edges[i + 1] - P.column / 2
      const n = Math.floor((b - a + EPS) / P.stallW)
      if (n < 1) continue
      const w = (b - a) / n
      for (let k = 0; k < n; k++) {
        const s = boxUV(a + k * w, row.a, a + (k + 1) * w, row.b)
        if (rampBox && boxesOverlap(s, rampBox)) continue
        if (blocked(s)) continue
        out.stalls.push(s)
        for (const eu of [a + k * w, a + (k + 1) * w]) {
          const key = `${eu.toFixed(3)}:${row.a.toFixed(3)}`
          if (seen.has(key)) continue
          seen.add(key)
          const mid = toXZ(eu, (row.a + row.b) / 2)
          out.stallLines.push({ x: mid.x, z: mid.z, len: P.stallD, alongX: !alongX })
        }
      }
    }
  }
  return out
}

/** How the print sits on the ground: its raster size and its size in metres. */
export interface PlanFrame { imageWidth: number; imageHeight: number; overlayW: number; overlayD: number }

/**
 * The levels that are parking, and the slab rectangles each one covers. Only a
 * multi-family job: each parkade level below grade, and over a concrete podium
 * the podium storey at grade, which is parking under the suspended slab. Its
 * footprint is that slab's (level 1), box by box, so an L or a U follows.
 */
export function parkadeLevels(
  floorsAreas: TracedLine[],
  cfg: { buildType: string; mfPodium: boolean; mfParkadeLevels: number },
): Map<number, TracedLine[]> {
  const out = new Map<number, TracedLine[]>()
  if (cfg.buildType !== 'residential-multi') return out
  const slabs = floorsAreas.filter((a) => FLOOR_SLAB_TYPES.has(a.elementType))
  const at = (lv: number) => slabs.filter((a) => (a.level ?? 0) === lv)
  for (let k = 1; k <= Math.max(0, cfg.mfParkadeLevels); k++) {
    const own = at(-k)
    if (own.length) out.set(-k, own)
  }
  const podiumTop = cfg.mfPodium ? at(1) : []
  if (podiumTop.length) out.set(0, podiumTop)
  return out
}

/** The walls and the spots to keep clear on one level, in print pixels. */
export function levelObstacles(
  level: number,
  walls: { x1: number; y1: number; x2: number; y2: number; thickness: number; level?: number }[],
  objects: { type: string; level?: number; pxX?: number; pxY?: number; scaleX?: number; scaleZ?: number; rotationY?: number }[],
) {
  const here = objects.filter((o) => (o.level ?? 0) === level && o.pxX !== undefined && o.pxY !== undefined)
  return {
    walls: walls.filter((w) => (w.level ?? 0) === level),
    keep: here
      .filter((o) => o.type !== 'parkade-ramp')
      // A stair or the lift needs its landing; a door, room to open and walk through.
      .map((o) => ({ pxX: o.pxX as number, pxY: o.pxY as number, r: o.type === 'elevator' || o.type === 'stairs' ? 2.5 : 1.5 })),
    ramps: here
      .filter((o) => o.type === 'parkade-ramp')
      .map((o) => ({
        pxX: o.pxX as number, pxY: o.pxY as number,
        wM: RAMP_DEFAULT.w * (o.scaleX ?? 1), dM: RAMP_DEFAULT.d * (o.scaleZ ?? 1), rotY: o.rotationY ?? 0,
      })),
  }
}

/** The catalog's parkade ramp (data/objectCatalog), so a placed one's size can be read back. */
const RAMP_DEFAULT = { w: 6.1, d: 20.1 }

/** A placed ramp in print pixels and metres. */
export interface PlacedRamp { pxX: number; pxY: number; wM: number; dM: number; rotY: number }

/** One slab rectangle's parkade, with the level's walls and keep-clears brought into its frame. */
export function areaParkade(
  area: { x1: number; y1: number; x2: number; y2: number },
  f: PlanFrame,
  walls: { x1: number; y1: number; x2: number; y2: number; thickness: number }[],
  keep: { pxX: number; pxY: number; r: number }[],
  rise: number,
  ramps: PlacedRamp[] = [],
  rotRad = 0,
): ParkadeLayout {
  const cx = (area.x1 + area.x2) / 2, cy = (area.y1 + area.y2) / 2
  const loc = (px: number, py: number) => ({ x: ((px - cx) / f.imageWidth) * f.overlayW, z: ((py - cy) / f.imageHeight) * f.overlayD })
  const pxToM = f.overlayW / f.imageWidth
  return layoutParkade({
    ramps: ramps.map((r) => {
      const c = loc(r.pxX, r.pxY)
      // Its run is its model's +Z, turned by its rotation less the print's.
      const phi = r.rotY - rotRad
      const hx = (Math.abs(Math.sin(phi)) * r.dM + Math.abs(Math.cos(phi)) * r.wM) / 2
      const hz = (Math.abs(Math.cos(phi)) * r.dM + Math.abs(Math.sin(phi)) * r.wM) / 2
      return { x1: c.x - hx, z1: c.z - hz, x2: c.x + hx, z2: c.z + hz }
    }),
    lenX: (Math.abs(area.x2 - area.x1) / f.imageWidth) * f.overlayW,
    lenZ: (Math.abs(area.y2 - area.y1) / f.imageHeight) * f.overlayD,
    walls: walls.map((w) => {
      const a = loc(w.x1, w.y1), b = loc(w.x2, w.y2)
      return { x1: a.x, z1: a.z, x2: b.x, z2: b.z, t: w.thickness * pxToM }
    }),
    keepClear: keep.map((k) => ({ ...loc(k.pxX, k.pxY), r: k.r })),
    rise,
  })
}

/**
 * Every slab rectangle of one level laid out. One ramp a level, in the biggest
 * rectangle: an L's short wing is too short for one and has stalls instead.
 */
export function levelParkade(
  areas: { x1: number; y1: number; x2: number; y2: number }[],
  f: PlanFrame,
  obstacles: { walls: ReturnType<typeof levelObstacles>['walls']; keep: ReturnType<typeof levelObstacles>['keep']; ramps?: PlacedRamp[] },
  rise: number,
  rotRad = 0,
): ParkadeLayout[] {
  const size = (a: { x1: number; y1: number; x2: number; y2: number }) => Math.abs(a.x2 - a.x1) * Math.abs(a.y2 - a.y1)
  const biggest = areas.reduce((b, a) => (b === null || size(a) > size(b) ? a : b), null as (typeof areas)[number] | null)
  // A ramp placed anywhere on the level stands for the level's ramp.
  const ramps = obstacles.ramps ?? []
  return areas.map((a) => {
    const own = areaParkade(a, f, obstacles.walls, obstacles.keep, a === biggest ? rise : 0, ramps, rotRad)
    if (ramps.length && own.ramp) own.ramp = null
    return own
  })
}
