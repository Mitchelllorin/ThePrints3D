/**
 * WHAT A WALL'S LENGTH IS MEASURED TO.
 *
 * Walls are drawn and stored on their centre lines, so the number on a wall
 * was always centre to centre: a 30' box with 2x6 walls read 29' 7". On the job
 * a length means a face. You lay out to framing (bare studs), the finish
 * carpenter reads finished faces (on the drywall), and the outside of a house
 * is outside of framing to outside of framing. So the length is read, and
 * typed, to the face you choose:
 *
 *   centre    centre line to centre line (how the walls are stored)
 *   outside   outside face of framing to outside face of framing
 *   framing   inside face of framing to inside face of framing (bare studs)
 *   finished  drywall face to drywall face
 *
 * At each end the face stops where it meets the face of the wall there:
 *   - a corner (another wall ends at the same point): where the two faces
 *     cross. Square, that is half the other wall's thickness past the end
 *     (outside) or short of it (inside). Any angle is worked out the same way.
 *   - a tee (the wall ends on the side of another): the face of that wall,
 *     whatever face was asked for; a partition never reaches the outside.
 *   - a free end: the end of the framing. Finished, the board wraps the end.
 *   - a wall carrying straight on past the end: the face runs on, no change.
 *
 * "Outside" is the side away from the building. For an outside wall it is
 * found from the loop of outside walls; for anything else, or a loop that is
 * not closed, it is the side away from the wall it turns into (the outside of
 * the corner).
 */
import { renderWallThicknessM } from './constructionCode'

export type MeasureTo = 'centre' | 'outside' | 'framing' | 'finished'

export const MEASURE_TO_OPTIONS: ReadonlyArray<{ value: MeasureTo; short: string; label: string }> = [
  { value: 'centre', short: 'Centre', label: 'Centre to centre' },
  { value: 'outside', short: 'Outside', label: 'Outside to outside (framing)' },
  { value: 'framing', short: 'Framing', label: 'Inside to inside, framing' },
  { value: 'finished', short: 'Finished', label: 'Inside to inside, finished (drywall)' },
]

export interface MeasureWall {
  x1: number; y1: number; x2: number; y2: number
  thickness?: number
  framingType?: string
  wallRole?: string
}

export interface MeasureOpts {
  mmPerPx: number
  /** Board thickness on a finished face, mm (1/2" gypsum is 12.7). */
  boardMm: number
  /** How close two ends must be to be one corner, in sheet pixels. */
  tolPx?: number
}

type Pt = { x: number; y: number }
const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y })
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x
const unit = (a: Pt): Pt => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l } }
/** The left-hand normal (with +y down, the side to the right on screen). */
const normal = (a: Pt): Pt => ({ x: -a.y, y: a.x })
const ends = (w: MeasureWall): [Pt, Pt] => [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]

/** Half a wall's framing thickness, in sheet pixels. */
function halfT(w: MeasureWall, mmPerPx: number): number {
  return (renderWallThicknessM(w, mmPerPx) * 1000) / mmPerPx / 2
}

/**
 * Which side of wall `i` is the outside of the building: +1 for the side its
 * left-hand normal points to, -1 for the other, or null when that cannot be
 * told (not an outside wall, or the outside walls do not close).
 */
function exteriorSide(walls: readonly MeasureWall[], i: number, mmPerPx: number): 1 | -1 | null {
  const w = walls[i]
  if (!(w.wallRole ?? '').startsWith('exterior')) return null
  const shell = walls.filter((o) => (o.wallRole ?? '').startsWith('exterior'))
  if (shell.length < 3) return null
  const [a, b] = ends(w)
  const n = normal(unit(sub(b, a)))
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const off = halfT(w, mmPerPx) + 1
  // Odd crossings of a ray from the point: inside the loop. Works on the loose
  // segments, in any order, as long as they close.
  const inside = (p: Pt) => {
    let k = false
    for (const s of shell) {
      const [c, d] = ends(s)
      if ((c.y > p.y) !== (d.y > p.y) && p.x < ((d.x - c.x) * (p.y - c.y)) / (d.y - c.y) + c.x) k = !k
    }
    return k
  }
  const left = inside({ x: m.x + n.x * off, y: m.y + n.y * off })
  const right = inside({ x: m.x - n.x * off, y: m.y - n.y * off })
  if (left === right) return null
  return left ? -1 : 1
}

/**
 * How far the measured face runs past (+) or stops short of (-) the centre-line
 * end of wall `i` at `end` (0 = its first point, 1 = its second), in pixels.
 */
export function endOffsetPx(walls: readonly MeasureWall[], i: number, end: 0 | 1, to: MeasureTo, o: MeasureOpts): number {
  if (to === 'centre') return 0
  const w = walls[i]
  const [p0, p1] = ends(w)
  const P = end === 0 ? p0 : p1
  const a = unit(sub(end === 0 ? p1 : p0, P))   // from the end into the wall
  const tol = o.tolPx ?? Math.max(1, 25.4 / o.mmPerPx)
  const board = to === 'finished' ? o.boardMm / o.mmPerPx : 0
  const tA = halfT(w, o.mmPerPx)

  // What the end meets.
  const corners: Array<{ j: number; b: Pt }> = []
  let tee: { j: number; dir: Pt } | null = null
  for (let j = 0; j < walls.length; j++) {
    if (j === i) continue
    const [c, d] = ends(walls[j])
    if (Math.hypot(c.x - P.x, c.y - P.y) <= tol) { corners.push({ j, b: unit(sub(d, c)) }); continue }
    if (Math.hypot(d.x - P.x, d.y - P.y) <= tol) { corners.push({ j, b: unit(sub(c, d)) }); continue }
    // On its side, between its ends.
    const cd = sub(d, c)
    const len2 = dot(cd, cd)
    if (len2 < 1e-9 || tee) continue
    const t = dot(sub(P, c), cd) / len2
    if (t <= 0 || t >= 1) continue
    const foot = { x: c.x + cd.x * t, y: c.y + cd.y * t }
    if (Math.hypot(foot.x - P.x, foot.y - P.y) <= tol) tee = { j, dir: unit(cd) }
  }

  if (tee) {
    const sin = Math.abs(cross(a, tee.dir))
    if (sin < 0.05) return 0
    return -(halfT(walls[tee.j], o.mmPerPx) + board) / sin
  }
  const straightOn = corners.some((c) => dot(c.b, a) < -0.999)
  const turns = corners.filter((c) => Math.abs(cross(a, c.b)) >= 0.05)
  if (!turns.length) return straightOn ? 0 : board   // a free end: finished, the board wraps it
  const B = turns.reduce((m, c) => (Math.abs(cross(a, c.b)) > Math.abs(cross(a, m.b)) ? c : m))
  const b = B.b
  const nA = normal(a)
  const sB = Math.sign(dot(b, nA)) as 1 | -1          // which side of this wall the other lies
  // The face asked for: the outside, or the inside (framing and finished).
  // The building's outside where it is known; otherwise the corner's.
  const ext = exteriorSide(walls, i, o.mmPerPx)
  // exteriorSide is about the wall's own first-to-second normal; `a` may run
  // the other way at this end.
  const wn = normal(unit(sub(p1, p0)))
  const extHere = ext == null ? null : (Math.sign(dot(wn, nA)) * ext) as 1 | -1
  const outSide = (extHere ?? -sB) as 1 | -1
  const side = to === 'outside' ? outSide : (-outSide as 1 | -1)
  // A wall carrying straight on: only the face on the turning wall's side stops.
  if (straightOn && side !== sB) return 0
  const away = side === -sB
  const nB = normal(b)
  const sA = Math.sign(dot(a, nB)) as 1 | -1
  const sideB = away ? -sA : sA
  const oA = { x: nA.x * side * (tA + board), y: nA.y * side * (tA + board) }
  const tB = halfT(walls[B.j], o.mmPerPx)
  const oB = { x: nB.x * sideB * (tB + board), y: nB.y * sideB * (tB + board) }
  // P + oA + λa = P + oB + μb
  const d = sub(oB, oA)
  const det = -cross(a, b)
  if (Math.abs(det) < 1e-9) return 0
  const lambda = (-d.x * b.y + b.x * d.y) / det
  return -lambda
}

/** The length of wall `i` measured to the chosen faces, in pixels. */
export function measuredLengthPx(walls: readonly MeasureWall[], i: number, to: MeasureTo, o: MeasureOpts): number {
  const w = walls[i]
  const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
  if (to === 'centre') return L
  return L + endOffsetPx(walls, i, 0, to, o) + endOffsetPx(walls, i, 1, to, o)
}

/**
 * The centre-line length that makes wall `i` measure `targetPx` to the chosen
 * faces. The faces at each end move with the wall, so the offsets hold.
 */
export function centreLengthForPx(walls: readonly MeasureWall[], i: number, to: MeasureTo, targetPx: number, o: MeasureOpts): number {
  if (to === 'centre') return targetPx
  return targetPx - endOffsetPx(walls, i, 0, to, o) - endOffsetPx(walls, i, 1, to, o)
}

/** Does anything meet this point: another wall's end, or its side? */
function meetsAt(walls: readonly MeasureWall[], skip: number, P: Pt, tol: number): boolean {
  return walls.some((w, j) => {
    if (j === skip) return false
    const [c, d] = ends(w)
    if (Math.hypot(c.x - P.x, c.y - P.y) <= tol || Math.hypot(d.x - P.x, d.y - P.y) <= tol) return true
    const cd = sub(d, c)
    const len2 = dot(cd, cd)
    if (len2 < 1e-9) return false
    const t = dot(sub(P, c), cd) / len2
    if (t <= 0 || t >= 1) return false
    return Math.hypot(c.x + cd.x * t - P.x, c.y + cd.y * t - P.y) <= tol
  })
}

/**
 * A WALL BEING DRAWN, measured. Its ends do not meet anything yet, or only
 * one does; but a run carries on from its end and closes back on its start,
 * so an end that meets nothing is taken as a square corner into the same kind
 * of wall. That is what makes a box typed side by side to the outside come out
 * that size outside once it closes. An end that lands on a wall uses that wall.
 */
export function newWallMeasuredPx(walls: readonly MeasureWall[], wall: MeasureWall, to: MeasureTo, o: MeasureOpts): number {
  const L = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1)
  if (to === 'centre' || L < 1e-6) return L
  const tol = o.tolPx ?? Math.max(1, 25.4 / o.mmPerPx)
  const list: MeasureWall[] = [...walls, wall]
  const i = list.length - 1
  const u = { x: (wall.x2 - wall.x1) / L, y: (wall.y2 - wall.y1) / L }
  for (const P of ends(wall)) {
    if (meetsAt(list, i, P, tol)) continue
    // The turn: square, same framing, not an outside wall (so the corner's own
    // outside is used).
    list.push({ x1: P.x, y1: P.y, x2: P.x - u.y * 1000, y2: P.y + u.x * 1000, framingType: wall.framingType, thickness: wall.thickness })
  }
  return measuredLengthPx(list, i, to, o)
}

/** The centre-line length a wall being drawn needs to measure `targetPx`. */
export function newWallCentreForPx(walls: readonly MeasureWall[], wall: MeasureWall, to: MeasureTo, targetPx: number, o: MeasureOpts): number {
  if (to === 'centre') return targetPx
  const L0 = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1)
  if (L0 < 1e-6) return targetPx
  const u = { x: (wall.x2 - wall.x1) / L0, y: (wall.y2 - wall.y1) / L0 }
  let L = targetPx
  // The faces do not depend on the length, only on what the end lands on; a
  // few passes settle it if a new length lands it on something else.
  for (let k = 0; k < 4; k++) {
    const w = { ...wall, x2: wall.x1 + u.x * L, y2: wall.y1 + u.y * L }
    const next = targetPx - (newWallMeasuredPx(walls, w, to, o) - L)
    if (Math.abs(next - L) < 1e-6) break
    L = next
  }
  return L
}
