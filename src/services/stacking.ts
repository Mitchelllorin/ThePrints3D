/**
 * STRAIGHT UP AND FLUSH (30 Dec 2026).
 *
 * On a framing job nobody says "stack it": every storey goes straight up and
 * flush with the leading exterior face of the storey below, unless the plans
 * show a build-out. So the app does not ask either. The outside face of each
 * exterior wall below is the natural line for the one above, offered the way
 * the draw tools offer any alignment: come near it and the wall lands on it
 * with a dotted line along the wall below; carry on past it and it lets go,
 * which is how a build-out is drawn.
 *
 * Flush is measured on the OUTSIDE FACE, not the middle of the wall. A wall is
 * stored as its centre line, so a 2x4 over a 2x6 on the same line would sit
 * an inch in from the face below. Everything here works from the face:
 *
 *   stackLines     the centre line a wall of a given thickness needs for its
 *                  outside face to be flush with each exterior wall below.
 *   snapToStack    a moving wall lands on one of those lines within reach.
 *   holdOutsideFace  a wall that changes thickness keeps its outside face where
 *                  it was and grows or shrinks inward, the way a framer holds
 *                  the outside line; the walls joined to it follow.
 *
 * All in print pixels; thicknesses in metres, converted with the drawing's
 * scale (mm per print pixel).
 */
import type { ParsedWall } from '../types'
import { renderWallThicknessM } from './constructionCode'
import { outwardTest, perimeterTest } from './wallFacing'
import { slidWall, nearestOnSeg, type Pt, type Seg } from './drawSystem'

type Line = { x1: number; y1: number; x2: number; y2: number }

/** Unit left-hand normal of a wall in print px (y down): local +Z. */
function normalOf(w: Line): Pt | null {
  const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
  if (L < 1e-9) return null
  return { x: -(w.y2 - w.y1) / L, y: (w.x2 - w.x1) / L }
}

/** The exterior walls of one storey, each with its outward unit normal. */
export function exteriorOf(walls: readonly ParsedWall[], level: number): Array<{ w: ParsedWall; out: Pt }> {
  const here = walls.filter((w) => (w.level ?? 0) === level)
  if (here.length === 0) return []
  const onEdge = perimeterTest(here)
  const outward = outwardTest(here)
  const res: Array<{ w: ParsedWall; out: Pt }> = []
  for (const w of here) {
    if (!onEdge(w)) continue
    const n = normalOf(w)
    if (!n) continue
    const s = outward(w)
    res.push({ w, out: { x: n.x * s, y: n.y * s } })
  }
  return res
}

/** Metres to print px. */
const px = (m: number, mmPerPx: number) => (m * 1000) / mmPerPx

/**
 * The centre lines that put a wall `thicknessM` thick flush with the outside
 * face of each exterior wall on `level - 1`. Each comes with the wall below it
 * (for the dotted line) and its outward normal.
 */
export function stackLines(
  walls: readonly ParsedWall[], level: number, thicknessM: number, mmPerPx: number | null | undefined,
): Array<{ seg: Seg; below: Seg; out: Pt }> {
  if (level <= 0) return []
  if (!mmPerPx || mmPerPx <= 0) return []
  return exteriorOf(walls, level - 1).map(({ w, out }) => {
    // Outside face below, then back in by half this wall's own thickness.
    const k = px((renderWallThicknessM(w, mmPerPx) - thicknessM) / 2, mmPerPx)
    return {
      seg: { a: { x: w.x1 + out.x * k, y: w.y1 + out.y * k }, b: { x: w.x2 + out.x * k, y: w.y2 + out.y * k } },
      below: { a: { x: w.x1, y: w.y1 }, b: { x: w.x2, y: w.y2 } },
      out,
    }
  })
}

/** Does the wall, moved by `v`, run alongside `seg` for any of its length? */
function overlaps(w: Line, v: [number, number], seg: Seg): boolean {
  const L = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y)
  if (L < 1e-9) return false
  const ux = (seg.b.x - seg.a.x) / L, uy = (seg.b.y - seg.a.y) / L
  const t = (x: number, y: number) => (x + v[0] - seg.a.x) * ux + (y + v[1] - seg.a.y) * uy
  const t1 = t(w.x1, w.y1), t2 = t(w.x2, w.y2)
  return Math.max(t1, t2) > 1e-6 && Math.min(t1, t2) < L - 1e-6
}

/** Is `p` on one of the lines (within a hair)? The wall below it, or null. */
export function stackedAt(p: Pt, lines: ReadonlyArray<{ seg: Seg; below: Seg }>, eps = 1e-3): Seg | null {
  for (const { seg, below } of lines) {
    const c = nearestOnSeg(p, seg)
    if (Math.hypot(c.x - p.x, c.y - p.y) <= eps) return below
  }
  return null
}

/**
 * Slide a whole wall by `v`, landing it on a stack line if one is parallel to
 * it and within `tol` of where it would end up. Returns the move to make and
 * the wall below it landed flush with (for the dotted line), or null.
 */
export function snapToStack(
  w: Line, v: [number, number], lines: ReadonlyArray<{ seg: Seg; below: Seg }>, tol: number,
): { v: [number, number]; below: Seg | null } {
  const n = normalOf(w)
  if (!n || lines.length === 0) return { v, below: null }
  const mid = { x: (w.x1 + w.x2) / 2 + v[0], y: (w.y1 + w.y2) / 2 + v[1] }
  let best: { d: number; k: number; below: Seg } | null = null
  for (const { seg, below } of lines) {
    const sn = normalOf({ x1: seg.a.x, y1: seg.a.y, x2: seg.b.x, y2: seg.b.y })
    if (!sn) continue
    // Parallel within a degree.
    if (Math.abs(sn.x * n.y - sn.y * n.x) > 0.0175) continue
    // Signed distance across, from where the wall would be to the line.
    const k = (seg.a.x - mid.x) * n.x + (seg.a.y - mid.y) * n.y
    // And it has to overlap the wall below along its length.
    if (!overlaps(w, v, seg)) continue
    if (Math.abs(k) <= tol && (!best || Math.abs(k) < best.d)) best = { d: Math.abs(k), k, below }
  }
  if (!best) return { v, below: null }
  return { v: [v[0] + n.x * best.k, v[1] + n.y * best.k], below: best.below }
}

/**
 * A wall that changes thickness keeps its outside face. `before` maps each
 * wall that changed (index into `walls`) to its thickness before, in metres;
 * the walls' framing is already the new one. Only exterior walls move, inward
 * or outward by half the change, and the walls joined at their ends follow
 * (slidWall). Interior walls stay centred on their line. Returns the new
 * coordinates by index; empty without a scale.
 */
export function holdOutsideFace(
  walls: readonly ParsedWall[], before: ReadonlyMap<number, number>, mmPerPx: number | null | undefined,
): Map<number, Line> {
  const out = new Map<number, Line>()
  if (!mmPerPx || mmPerPx <= 0 || before.size === 0) return out
  // Work on a copy so each slide sees the corners the last one left.
  const cur: ParsedWall[] = walls.map((w) => ({ ...w }))
  const byLevel = new Map<number, number[]>()
  for (const i of before.keys()) {
    const lv = walls[i]?.level ?? 0
    byLevel.set(lv, [...(byLevel.get(lv) ?? []), i])
  }
  for (const [lv, list] of byLevel) {
    const ext = new Map(exteriorOf(walls, lv).map((e) => [e.w, e.out]))
    const idx = walls.map((w, j) => ((w.level ?? 0) === lv ? j : -1)).filter((j) => j >= 0)
    for (const i of list) {
      const o = ext.get(walls[i])
      if (!o) continue
      const was = before.get(i)!
      const now = renderWallThicknessM(walls[i], mmPerPx)
      // Thicker: the face would move out by half; move the line in by half.
      const k = px((was - now) / 2, mmPerPx)
      if (Math.abs(k) < 1e-6) continue
      const same = idx.map((j) => cur[j])
      const changed = slidWall(same, idx.indexOf(i), { x: o.x * k, y: o.y * k }, 1)
      for (const [m, w] of changed) { cur[idx[m]] = { ...cur[idx[m]], x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 } }
    }
  }
  cur.forEach((w, i) => {
    const o = walls[i]
    if (w.x1 !== o.x1 || w.y1 !== o.y1 || w.x2 !== o.x2 || w.y2 !== o.y2) out.set(i, { x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 })
  })
  return out
}
