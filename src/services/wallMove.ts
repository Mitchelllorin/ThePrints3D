/**
 * ONE WAY TO MOVE A WALL (29 Dec 2026).
 *
 * A wall could be moved three ways and each did it differently. Draw it's
 * Edit slid the wall and its joined walls followed; the wall sheet's arrows
 * shifted the one wall along the print's axes, so its corners tore open; the
 * edit dock's buttons moved, turned (about the wall's middle) and stretched
 * (by 5%) the one wall, so the same. Every way now asks this module what
 * changes, so the same ↑ does the same thing wherever it is pressed:
 *
 *   MOVE     square on and mostly across, the wall SLIDES square to itself and
 *            the walls joined at its ends stretch to stay on it (slidWall);
 *            otherwise it SHIFTS, those walls' ends going with it.
 *   TURN     the wall swings about its held end (a free end moves first, else
 *            its far end), and walls joined at the moving corner swing with it
 *            (pivotedCorner).
 *   LENGTH   the moving end goes further out along the wall; a square corner
 *            there slides with it so the room stays square (stretchedWall).
 *
 * All of it on the wall's own storey only. Returns the walls that change, by
 * their index in the list given (the drawing's user walls).
 */
import type { ParsedWall } from '../types'
import { slidWall, stretchedWall, pivotedCorner } from './drawSystem'

/** Ends within this many print pixels are the same corner. */
const JOIN_PX = 1

type Changes = Map<number, ParsedWall>

/** Run `fn` on the wall's storey alone and map the changes back to `walls`. */
function onStorey(walls: readonly ParsedWall[], i: number, fn: (same: ParsedWall[], k: number) => Changes): Changes {
  const level = walls[i]?.level ?? 0
  const idx = walls.map((w, j) => ((w.level ?? 0) === level ? j : -1)).filter((j) => j >= 0)
  const changed = fn(idx.map((j) => walls[j]), idx.indexOf(i))
  const out: Changes = new Map()
  for (const [k, w] of changed) out.set(idx[k], w)
  return withArrivals(walls, out)
}

/**
 * PARTITIONS STAY ON THE WALL THEY TEE INTO (30 Dec 2026).
 *
 * A wall that ends on the FACE of another (a tee) is not joined at an end, so
 * sliding the wall it lands on left it behind: short of the wall, or poking
 * through it. Each such end now moves with the wall it lands on, keeping its
 * distance from the end of that wall that stayed put, so a partition slides
 * along with the wall it meets and stays square to it on a slide.
 */
export function withArrivals(walls: readonly ParsedWall[], changed: Changes): Changes {
  const out: Changes = new Map(changed)
  for (const [h, after] of changed) {
    const before = walls[h]
    if (!before) continue
    const dx = before.x2 - before.x1, dy = before.y2 - before.y1
    const L = Math.hypot(dx, dy)
    if (L < 1e-6) continue
    const L2 = Math.hypot(after.x2 - after.x1, after.y2 - after.y1)
    if (L2 < 1e-6) continue
    // Measure from the end that stayed put, if one did.
    const startStayed = Math.hypot(after.x1 - before.x1, after.y1 - before.y1) < 1e-6
    const endStayed = Math.hypot(after.x2 - before.x2, after.y2 - before.y2) < 1e-6
    const fromEnd = endStayed && !startStayed
    const reach = Math.max(6, (before.thickness ?? 0) / 2 + 2)
    walls.forEach((o, j) => {
      if (j === h || changed.has(j) || (o.level ?? 0) !== (before.level ?? 0)) return
      let n = out.get(j) ?? o
      for (const e of [0, 1] as const) {
        const ex = e === 0 ? o.x1 : o.x2, ey = e === 0 ? o.y1 : o.y2
        const t = ((ex - before.x1) * dx + (ey - before.y1) * dy) / (L * L)
        if (t <= 0.02 || t >= 0.98) continue
        const perp = ((ex - before.x1) * -dy + (ey - before.y1) * dx) / L
        if (Math.abs(perp) > reach) continue
        // Distance along the wall from its held end, and the same offset off it.
        const s = fromEnd ? (1 - t) * L : t * L
        const ux = (after.x2 - after.x1) / L2, uy = (after.y2 - after.y1) / L2
        const ox = fromEnd ? after.x2 - ux * s : after.x1 + ux * s
        const oy = fromEnd ? after.y2 - uy * s : after.y1 + uy * s
        const nx = ox + -uy * perp, ny = oy + ux * perp
        n = e === 0 ? { ...n, x1: nx, y1: ny } : { ...n, x2: nx, y2: ny }
      }
      if (n !== o) out.set(j, n)
    })
  }
  return out
}

/** Shift a wall by `v`; the ends of walls joined to it go with it. */
function shifted(walls: readonly ParsedWall[], i: number, v: [number, number]): Changes {
  const out: Changes = new Map()
  const w = walls[i]
  if (!w) return out
  const at = (x: number, y: number, ex: number, ey: number) => Math.hypot(x - ex, y - ey) <= JOIN_PX
  walls.forEach((o, j) => {
    const moveA = j === i || at(o.x1, o.y1, w.x1, w.y1) || at(o.x1, o.y1, w.x2, w.y2)
    const moveB = j === i || at(o.x2, o.y2, w.x1, w.y1) || at(o.x2, o.y2, w.x2, w.y2)
    if (moveA || moveB) out.set(j, { ...o, x1: moveA ? o.x1 + v[0] : o.x1, y1: moveA ? o.y1 + v[1] : o.y1, x2: moveB ? o.x2 + v[0] : o.x2, y2: moveB ? o.y2 + v[1] : o.y2 })
  })
  return out
}

/** MOVE a whole wall by `v` (print pixels). */
export function wallMoveChanges(walls: readonly ParsedWall[], i: number, v: [number, number], square: boolean): Changes {
  const w = walls[i]
  if (!w || (v[0] === 0 && v[1] === 0)) return new Map()
  const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1
  const along = Math.abs((v[0] * (w.x2 - w.x1) + v[1] * (w.y2 - w.y1)) / len)
  const across = Math.abs((-v[0] * (w.y2 - w.y1) + v[1] * (w.x2 - w.x1)) / len)
  return onStorey(walls, i, (same, k) => (square && across >= along
    ? slidWall(same, k, { x: v[0], y: v[1] }, JOIN_PX)
    : shifted(same, k, v)))
}

/** Which end of a wall moves when it is turned or lengthened: a free end if it
 *  has one, else its second end. Same rule as Draw it's typed angle. */
export function movingEnd(walls: readonly ParsedWall[], i: number): 0 | 1 {
  const w = walls[i]
  const level = w?.level ?? 0
  const joined = (x: number, y: number) => walls.some((o, j) => j !== i && (o.level ?? 0) === level &&
    (Math.hypot(o.x1 - x, o.y1 - y) <= JOIN_PX || Math.hypot(o.x2 - x, o.y2 - y) <= JOIN_PX))
  return w && !joined(w.x1, w.y1) && joined(w.x2, w.y2) ? 0 : 1
}

/** TURN a wall by `rad` (print-space radians, positive turns +x toward +y)
 *  about its held end. */
export function wallTurnChanges(walls: readonly ParsedWall[], i: number, rad: number): Changes {
  const w = walls[i]
  if (!w || rad === 0) return new Map()
  const end = movingEnd(walls, i)
  const fixed = end === 1 ? { x: w.x1, y: w.y1 } : { x: w.x2, y: w.y2 }
  const at = end === 1 ? { x: w.x2, y: w.y2 } : { x: w.x1, y: w.y1 }
  const c = Math.cos(rad), s = Math.sin(rad)
  const dx = at.x - fixed.x, dy = at.y - fixed.y
  const to = { x: fixed.x + dx * c - dy * s, y: fixed.y + dx * s + dy * c }
  return onStorey(walls, i, (same) => pivotedCorner(same, at, to, JOIN_PX))
}

/** LENGTHEN (or shorten, `by` < 0) a wall by `by` print pixels at its moving end. */
export function wallLengthChanges(walls: readonly ParsedWall[], i: number, by: number): Changes {
  if (!walls[i] || by === 0) return new Map()
  const end = movingEnd(walls, i)
  return onStorey(walls, i, (same, k) => stretchedWall(same, k, end, by, JOIN_PX))
}
