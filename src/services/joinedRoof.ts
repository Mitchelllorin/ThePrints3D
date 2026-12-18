/**
 * ONE ROOF OVER A BUILDING WITH WINGS.
 *
 * Mitchell, 18 Dec 2026 (spelling tidied): "The roofs, if there's more than one, still aren't
 * correct in design. They are still being treated as separate pieces but they
 * are usually just one, think miter." An L, T or U building got a gable roof
 * per box, each with its own eaves and gable ends, run into each other.
 *
 * How a framer joins them (sources, looked up 18 Dec 2026):
 *   - Builder 3 & 2 (NAVEDTRA construction manual), "Valley Rafters": the valley
 *     follows the line where the main roof and the addition intersect, at the
 *     inside corner, and "on an equal-pitch roof the valley rafters always run
 *     at 45° to the building lines". Hips run the same 45° at outside corners.
 *     That pair, hip outside and valley inside, both on the corner's diagonal,
 *     is the miter.
 *   - Carpentry Refresher, Topic 14 "Intersecting Roof Components": equal spans
 *     at equal slope put the ridges at the same height and they intersect
 *     directly; a narrower wing has a lower ridge that dies into the main roof,
 *     carried by a supporting and a shortened valley rafter. Valley jacks run
 *     from the valley to a ridge; cripple jacks from a hip to a valley.
 *   - BC Building Code Part 9, 9.23.14.6: hip and valley rafters not less than
 *     50 mm deeper than the common rafters and 38 mm thick.
 *
 * The geometry is the straight skeleton of the footprint: every eave slopes up
 * at the same pitch, and the roof is wherever the slopes meet. For a footprint
 * whose walls are all square to each other (every L, T, U, and the stepped
 * outlines the app draws) that is the same as
 *
 *     height = pitch × (L∞ distance to the nearest eave)
 *
 * which is easy to compute exactly, and gives every ridge, hip and valley as a
 * line where two of the eave planes are equal to it. Gable ends are the eaves
 * left out of that distance: the slopes beside them run straight through to
 * the wall, which is what a gable is.
 *
 * Which ends are gables (my choice, not the sources'): on a Gable roof, every
 * wall that would otherwise get a triangular hip end, i.e. the end of a wing,
 * becomes a gable. Corners keep their hip and valley. A Hip roof hips them all.
 *
 * Pure geometry, no THREE: plan points are [x, z] in metres in the roof's own
 * frame, heights are metres above the wall top plate.
 */

export type P2 = [number, number]
export type P3 = [number, number, number]

export type JoinedEnds = 'gable' | 'hip'

export interface JoinedRoofInput {
  /** The wall line, every edge square to x or z. Either winding. */
  outline: readonly P2[]
  /** Rise / run (0.5 = 6:12). */
  pitch: number
  ends: JoinedEnds
  /** Eave overhang, horizontal metres past the wall. */
  eaveOverhangM: number
  /** Rake overhang at gable ends. Left out, the eave overhang. */
  rakeOverhangM?: number
  /** Square footprints whose every side could be a gable: which way the ridge runs. */
  ridgeAxis?: 'x' | 'z'
}

export type JoinedLineKind = 'ridge' | 'hip' | 'valley'

export interface JoinedLine {
  kind: JoinedLineKind
  a: P3
  b: P3
}

export interface JoinedFace {
  /** Plan polygon (over the overhang too), in order round the face. */
  loop: P2[]
  /** Unit plan direction straight up this slope (square off its eave). */
  up: P2
  /** Plane value at a plan point: horizontal run up from the eave line. */
  run: (p: P2) => number
}

export interface JoinedGable {
  /** The gable wall on the wall line, end to end. */
  a: P2
  b: P2
  /** Points along the wall, end to end, with the rafter-line height over each. */
  profile: P3[]
}

export interface JoinedRoof {
  pitch: number
  /** Height of the eave line (the overhang's tail) below the top plate: negative. */
  eaveY: number
  /** The wall line and the overhang line, same vertex order. */
  wall: P2[]
  outer: P2[]
  /** For each edge i (wall[i] → wall[i+1]): is it a gable end? */
  gableEdge: boolean[]
  faces: JoinedFace[]
  lines: JoinedLine[]
  gables: JoinedGable[]
  /** Rake (barge) lines along the gable overhang edges, 3D. */
  rakes: Array<[P3, P3]>
  /** Rafter-line height over a plan point (outside the overhang: NaN). */
  heightAt: (p: P2) => number
}

const EPS = 1e-6

/** Signed area ×2, x across and z down treated as a plain plane. */
function area2(poly: readonly P2[]): number {
  let a = 0
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i]
    const [x2, z2] = poly[(i + 1) % poly.length]
    a += x1 * z2 - x2 * z1
  }
  return a
}

/** Drop repeated and collinear points. */
function clean(poly: readonly P2[]): P2[] {
  let pts = poly.filter((p, i) => {
    const q = poly[(i + 1) % poly.length]
    return Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-6
  })
  let changed = true
  while (changed && pts.length > 3) {
    changed = false
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length]
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
      if (Math.abs(cross) < 1e-9) { pts = pts.filter((_, j) => j !== i); changed = true; break }
    }
  }
  return pts
}

/** True when every edge runs square to x or z (to a millimetre over its length). */
export function isOrthogonalOutline(poly: readonly P2[]): boolean {
  const pts = clean(poly)
  if (pts.length < 4) return false
  return pts.every((a, i) => {
    const b = pts[(i + 1) % pts.length]
    return Math.abs(b[0] - a[0]) < 1e-3 || Math.abs(b[1] - a[1]) < 1e-3
  })
}

/** Snap a nearly square outline to exactly square (each edge to its mean line). */
function squareUp(pts: P2[]): P2[] {
  const n = pts.length
  const out = pts.map((p) => [p[0], p[1]] as P2)
  for (let i = 0; i < n; i++) {
    const a = out[i], b = out[(i + 1) % n]
    if (Math.abs(b[0] - a[0]) < Math.abs(b[1] - a[1])) { const x = (a[0] + b[0]) / 2; a[0] = x; b[0] = x }
    else { const z = (a[1] + b[1]) / 2; a[1] = z; b[1] = z }
  }
  return out
}

interface Edge {
  a: P2
  b: P2
  /** Unit inward normal. */
  n: P2
  /** n·p on the edge's line. */
  c: number
}

function edgesOf(poly: readonly P2[]): Edge[] {
  const ccw = area2(poly) > 0
  return poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length]
    const dx = b[0] - a[0], dz = b[1] - a[1]
    const len = Math.hypot(dx, dz) || 1
    // Interior is on the left of a→b for a positive-area loop.
    const n: P2 = ccw ? [-dz / len, dx / len] : [dz / len, -dx / len]
    return { a, b, n, c: n[0] * a[0] + n[1] * a[1] }
  })
}

/** Chebyshev (L∞) distance from p to an axis-aligned segment. */
function linfSeg(p: P2, e: Edge): number {
  const horizontal = Math.abs(e.b[1] - e.a[1]) < Math.abs(e.b[0] - e.a[0])
  if (horizontal) {
    const lo = Math.min(e.a[0], e.b[0]), hi = Math.max(e.a[0], e.b[0])
    const dx = Math.max(lo - p[0], 0, p[0] - hi)
    return Math.max(dx, Math.abs(p[1] - e.a[1]))
  }
  const lo = Math.min(e.a[1], e.b[1]), hi = Math.max(e.a[1], e.b[1])
  const dz = Math.max(lo - p[1], 0, p[1] - hi)
  return Math.max(dz, Math.abs(p[0] - e.a[0]))
}

/** Point in polygon, counting the boundary (to `tol`) as in. */
function inside(poly: readonly P2[], p: P2, tol = 1e-7): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j]
    // On this edge?
    const ex = xi - xj, ez = zi - zj
    const L2 = ex * ex + ez * ez
    if (L2 > 0) {
      const t = Math.max(0, Math.min(1, ((p[0] - xj) * ex + (p[1] - zj) * ez) / L2))
      if (Math.hypot(xj + t * ex - p[0], zj + t * ez - p[1]) <= tol) return true
    }
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) c = !c
  }
  return c
}

/** Offset a square-cornered loop outward, each edge by its own distance. */
function offsetOutward(poly: readonly P2[], edges: Edge[], by: number[]): P2[] {
  const n = poly.length
  const lines = edges.map((e, i) => ({ n: e.n, c: e.c - by[i] }))
  return poly.map((_, i) => {
    const prev = lines[(i - 1 + n) % n], cur = lines[i]
    // Two perpendicular lines n·p = c: solve the 2×2.
    const det = prev.n[0] * cur.n[1] - prev.n[1] * cur.n[0]
    const x = (prev.c * cur.n[1] - prev.n[1] * cur.c) / det
    const z = (prev.n[0] * cur.c - prev.c * cur.n[0]) / det
    return [x, z] as P2
  })
}

const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]]
const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1]
const dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** One sloping plane: every eave lying on the same line shares it. */
interface Plane { n: P2; c: number; edges: number[] }

/**
 * Which walls of a (square-cornered) footprint are wing ends: walls whose hip
 * end would be a triangle. Exported for the tests.
 */
export function wingEnds(outline: readonly P2[], ridgeAxis?: 'x' | 'z'): boolean[] {
  const wall = squareUp(clean(outline))
  const edges = edgesOf(wall)
  const n = wall.length
  const ccw = area2(wall) > 0
  const convex = (i: number) => {
    const a = wall[(i - 1 + n) % n], b = wall[i], c = wall[(i + 1) % n]
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    return ccw ? cross > 0 : cross < 0
  }
  const roof = (p: P2) => Math.min(...edges.map((e) => linfSeg(p, e)))
  const ends = edges.map((e, i) => {
    if (!convex(i) || !convex((i + 1) % n)) return false
    const len = dist(e.a, e.b)
    const mid: P2 = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2]
    const apex: P2 = [mid[0] + e.n[0] * len / 2, mid[1] + e.n[1] * len / 2]
    return inside(wall, apex) && Math.abs(roof(apex) - len / 2) < 1e-6
  })
  // A square box (or a square wing tip) can have two neighbouring ends: gable
  // the pair across the ridge axis, hip the other pair.
  const axis = ridgeAxis ?? 'x'
  return ends.map((isEnd, i) => {
    if (!isEnd) return false
    const nb = ends[(i - 1 + n) % n] || ends[(i + 1) % n]
    if (!nb) return true
    const e = edges[i]
    // A gable end's wall runs ACROSS the ridge: its normal is along the axis.
    return axis === 'x' ? Math.abs(e.n[0]) > 0.5 : Math.abs(e.n[1]) > 0.5
  })
}

/**
 * Build the joined roof: its sloping faces, ridges, hips and valleys, and the
 * gable ends, over a square-cornered footprint.
 */
export function joinRoof(input: JoinedRoofInput): JoinedRoof | null {
  if (!isOrthogonalOutline(input.outline)) return null
  const wall = squareUp(clean(input.outline))
  const pitch = Math.max(1 / 24, input.pitch)
  const eaveO = Math.max(0, input.eaveOverhangM)
  const rakeO = Math.max(0, input.rakeOverhangM ?? eaveO)
  const gableEdge = input.ends === 'gable' ? wingEnds(wall, input.ridgeAxis) : wall.map(() => false)
  const wallEdges = edgesOf(wall)
  const outer = offsetOutward(wall, wallEdges, wallEdges.map((_, i) => (gableEdge[i] ? rakeO : eaveO)))
  const edges = edgesOf(outer)
  const eaves = edges.map((_, i) => i).filter((i) => !gableEdge[i])
  if (eaves.length < 2) return null

  // Planes: eaves on one line share one plane.
  const planes: Plane[] = []
  for (const i of eaves) {
    const e = edges[i]
    const pl = planes.find((q) => dot(q.n, e.n) > 0.999 && Math.abs(q.c - e.c) < 1e-6)
    if (pl) pl.edges.push(i)
    else planes.push({ n: e.n, c: e.c, edges: [i] })
  }
  const runOf = (pl: Plane) => (p: P2) => dot(pl.n, p) - pl.c
  // A plane only owns a point when its own eave is the nearest one, not just
  // its endless extension (a wing's eave doesn't reach across the main roof).
  // It must also be the plane itself there (past an eave's end the L∞
  // distance bends, so the flat plane check rules that out).
  const ownRun = (pl: Plane) => (p: P2) => {
    let m = Infinity
    for (const i of pl.edges) { const d = linfSeg(p, edges[i]); if (d < m) m = d }
    return m
  }
  const ownErr = (pl: Plane, p: P2, r: number) =>
    Math.max(Math.abs(ownRun(pl)(p) - r), Math.abs(runOf(pl)(p) - r))

  // Run from the nearest eave (L∞), over the overhang polygon.
  const eaveEdges = eaves.map((i) => edges[i])
  const roofRun = (p: P2) => {
    let m = Infinity
    for (const e of eaveEdges) { const d = linfSeg(p, e); if (d < m) m = d }
    return m
  }
  const eaveY = -eaveO * pitch
  const heightAt = (p: P2) => (inside(outer, p, 1e-6) ? roofRun(p) * pitch + eaveY : NaN)

  // ── Ridges, hips and valleys: where two planes are both the roof ──
  const xs = outer.map((p) => p[0]), zs = outer.map((p) => p[1])
  const bb = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }
  const STEP = 0.02
  type Seg = { a: P2; b: P2; i: number; j: number }
  const segs: Seg[] = []
  for (let i = 0; i < planes.length; i++) {
    for (let j = i + 1; j < planes.length; j++) {
      const A = planes[i], B = planes[j]
      const d = dot(A.n, B.n)
      if (d > 0.5) continue                         // parallel, same way: never meet
      // The line A.run = B.run: (nA - nB)·p = cA - cB.
      const m: P2 = sub(A.n, B.n)
      const k = A.c - B.c
      const mm = dot(m, m)
      const p0: P2 = [m[0] * k / mm, m[1] * k / mm]
      const dir: P2 = [-m[1] / Math.sqrt(mm), m[0] / Math.sqrt(mm)]
      const corners: P2[] = [[bb.x0, bb.z0], [bb.x1, bb.z0], [bb.x0, bb.z1], [bb.x1, bb.z1]]
      const ts = corners.map((c) => dot(sub(c, p0), dir))
      const t0 = Math.min(...ts) - STEP, t1 = Math.max(...ts) + STEP
      const at = (t: number): P2 => [p0[0] + dir[0] * t, p0[1] + dir[1] * t]
      const on = (t: number) => {
        const p = at(t)
        if (!inside(outer, p, 1e-7)) return false
        const r = roofRun(p)
        return ownErr(A, p, r) < EPS && ownErr(B, p, r) < EPS
      }
      const refine = (tOff: number, tOn: number) => {
        for (let it = 0; it < 50; it++) {
          const mid = (tOff + tOn) / 2
          if (on(mid)) tOn = mid; else tOff = mid
        }
        return tOn
      }
      let runStart: number | null = null
      let prevT = t0, prevOn = false
      for (let t = t0; t <= t1 + STEP / 2; t += STEP) {
        const now = t <= t1 && on(t)
        if (now && !prevOn) runStart = refine(prevT, t)
        if (!now && prevOn && runStart !== null) {
          const end = refine(t, prevT)
          if (end - runStart > 1e-4) segs.push({ a: at(runStart), b: at(end), i, j })
          runStart = null
        }
        prevOn = now; prevT = t
      }
    }
  }

  // Split every line where another one ends on it (a T where a wing ridge
  // meets the main ridge), so each piece has one face on each side.
  const nodes: P2[] = []
  const nodeOf = (p: P2): P2 => {
    for (const q of nodes) if (dist(p, q) < 1e-4) return q
    nodes.push(p)
    return p
  }
  for (const s of segs) { s.a = nodeOf(s.a); s.b = nodeOf(s.b) }
  for (const p of outer) nodeOf(p)
  const onSeg = (p: P2, a: P2, b: P2) => {
    const L = dist(a, b)
    if (L < 1e-9) return false
    const t = dot(sub(p, a), sub(b, a)) / (L * L)
    if (t <= 1e-6 || t >= 1 - 1e-6) return false
    return dist(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) < 1e-4
  }
  const splitAt = (a: P2, b: P2): P2[] => {
    const cut = nodes.filter((q) => onSeg(q, a, b))
    cut.sort((p, q) => dist(a, p) - dist(a, q))
    return [a, ...cut, b]
  }
  const pieces: Array<{ a: P2; b: P2 }> = []
  for (const s of segs) {
    const pts = splitAt(s.a, s.b)
    for (let k = 0; k + 1 < pts.length; k++) pieces.push({ a: pts[k], b: pts[k + 1] })
  }

  // Which plane is the roof at a point (the one whose run equals it).
  const planeAt = (p: P2): number => {
    const r = roofRun(p)
    let best = -1, bestErr = Infinity
    planes.forEach((pl, idx) => {
      const err = ownErr(pl, p, r)
      if (err < bestErr) { bestErr = err; best = idx }
    })
    return bestErr < 1e-6 ? best : -1
  }
  const PROBE = 1e-3

  // Each piece: classify, and find the plane on each side.
  const lines: JoinedLine[] = []
  const kept: Array<{ kind: JoinedLineKind; a: P2; b: P2 }> = []
  type Bound = { a: P2; b: P2 }
  const bounds: Bound[][] = planes.map(() => [])
  const lift = (p: P2): P3 => [p[0], roofRun(p) * pitch + eaveY, p[1]]
  for (const pc of pieces) {
    const mid: P2 = [(pc.a[0] + pc.b[0]) / 2, (pc.a[1] + pc.b[1]) / 2]
    const L = dist(pc.a, pc.b)
    const w: P2 = [-(pc.b[1] - pc.a[1]) / L, (pc.b[0] - pc.a[0]) / L]
    const left: P2 = [mid[0] + w[0] * PROBE, mid[1] + w[1] * PROBE]
    const right: P2 = [mid[0] - w[0] * PROBE, mid[1] - w[1] * PROBE]
    const pl = inside(outer, left, 0) ? planeAt(left) : -1
    const pr = inside(outer, right, 0) ? planeAt(right) : -1
    // A plane can touch the roof along a line without owning either side
    // (past a narrow wing's valleys); that is no line on the roof.
    if (pl < 0 || pr < 0 || pl === pr) continue
    if (pl >= 0) bounds[pl].push(pc)
    if (pr >= 0 && pr !== pl) bounds[pr].push(pc)
    const A = pl >= 0 ? planes[pl] : null, B = pr >= 0 ? planes[pr] : null
    let kind: JoinedLineKind = 'ridge'
    if (A && B && dot(A.n, B.n) > -0.5) {
      // Hip: the roof falls away on both sides; valley: it rises.
      const h0 = roofRun(mid)
      kind = roofRun(left) < h0 && roofRun(right) < h0 ? 'hip' : 'valley'
    }
    kept.push({ kind, a: pc.a, b: pc.b })
  }
  // Join pieces that run straight on through a point nothing else meets.
  const degree = (q: P2) => kept.filter((k) => k.a === q || k.b === q).length
  for (let merged = true; merged;) {
    merged = false
    for (const q of nodes) {
      const at = kept.filter((k) => k.a === q || k.b === q)
      if (at.length !== 2 || degree(q) !== 2 || at[0].kind !== at[1].kind) continue
      const far0 = at[0].a === q ? at[0].b : at[0].a
      const far1 = at[1].a === q ? at[1].b : at[1].a
      const u = sub(q, far0), v = sub(far1, q)
      if (Math.abs(u[0] * v[1] - u[1] * v[0]) > 1e-6 * dist(far0, q) * dist(q, far1) || dot(u, v) <= 0) continue
      kept.splice(kept.indexOf(at[0]), 1)
      kept.splice(kept.indexOf(at[1]), 1)
      kept.push({ kind: at[0].kind, a: far0, b: far1 })
      merged = true
    }
  }
  for (const k of kept) lines.push({ kind: k.kind, a: lift(k.a), b: lift(k.b) })

  // Eaves bound their own plane; gable edges are cut where ridges land on them.
  const rakes: Array<[P3, P3]> = []
  edges.forEach((e, i) => {
    if (!gableEdge[i]) {
      const pl = planes.findIndex((q) => q.edges.includes(i))
      for (const [a, b] of pairs(splitAt(e.a, e.b))) bounds[pl].push({ a, b })
      return
    }
    for (const [a, b] of pairs(splitAt(e.a, e.b))) {
      const mid: P2 = [(a[0] + b[0]) / 2 + e.n[0] * PROBE, (a[1] + b[1]) / 2 + e.n[1] * PROBE]
      const pl = planeAt(mid)
      if (pl >= 0) bounds[pl].push({ a, b })
      rakes.push([lift(a), lift(b)])
    }
  })

  // Chain each plane's boundary pieces into closed loops.
  const faces: JoinedFace[] = []
  planes.forEach((pl, idx) => {
    const segsLeft = [...bounds[idx]]
    while (segsLeft.length) {
      const first = segsLeft.shift()!
      const loop: P2[] = [first.a]
      let cur = first.b
      let guard = 0
      while (dist(cur, first.a) > 1e-4 && guard++ < 500) {
        loop.push(cur)
        const k = segsLeft.findIndex((s) => dist(s.a, cur) < 1e-4 || dist(s.b, cur) < 1e-4)
        if (k < 0) break
        const s = segsLeft.splice(k, 1)[0]
        cur = dist(s.a, cur) < 1e-4 ? s.b : s.a
      }
      const poly = clean(loop)
      if (poly.length >= 3 && Math.abs(area2(poly)) > 1e-6) faces.push({ loop: poly, up: pl.n, run: runOf(pl) })
    }
  })

  // Gable walls, on the wall line: the rafter-line height along each.
  const gables: JoinedGable[] = []
  wallEdges.forEach((e, i) => {
    if (!gableEdge[i]) return
    const o = edges[i]
    const along = sub(e.b, e.a)
    const L = Math.hypot(along[0], along[1])
    const u: P2 = [along[0] / L, along[1] / L]
    // Where a ridge crosses the rake line, it crosses this wall too.
    const ts = new Set<number>([0, L])
    for (const q of kept.flatMap((k) => [k.a, k.b])) {
      if (Math.abs(dot(q, o.n) - o.c) < 1e-4) {
        const t = dot(sub(q, e.a), u)
        if (t > 1e-4 && t < L - 1e-4) ts.add(t)
      }
    }
    const profile = [...ts].sort((p, q) => p - q).map((t) => {
      const p: P2 = [e.a[0] + u[0] * t, e.a[1] + u[1] * t]
      return lift(p)
    })
    gables.push({ a: e.a, b: e.b, profile })
  })

  return { pitch, eaveY, wall, outer, gableEdge, faces, lines, gables, rakes, heightAt }
}

function pairs(pts: P2[]): Array<[P2, P2]> {
  const out: Array<[P2, P2]> = []
  for (let k = 0; k + 1 < pts.length; k++) out.push([pts[k], pts[k + 1]])
  return out
}

/** Shoelace area of a plan polygon (m²). */
export function planArea(poly: readonly P2[]): number {
  return Math.abs(area2(poly)) / 2
}

/** What a takeoff needs from a joined roof. */
export interface JoinedRoofQuantities {
  /** Sloped covering area, overhang included (m²). */
  surfaceAreaM2: number
  /** Fascia run along the eaves (m). */
  eaveM: number
  ridgeM: number
  hipM: number
  valleyM: number
  /** Barge run along the gable rakes (m). */
  rakeM: number
}

export function summarizeJoinedRoof(r: JoinedRoof): JoinedRoofQuantities {
  const slope = Math.sqrt(1 + r.pitch * r.pitch)
  const surfaceAreaM2 = r.faces.reduce((s, f) => s + planArea(f.loop), 0) * slope
  let eaveM = 0
  r.outer.forEach((a, i) => {
    if (!r.gableEdge[i]) eaveM += dist(a, r.outer[(i + 1) % r.outer.length])
  })
  const len3 = (a: P3, b: P3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  let ridgeM = 0, hipM = 0, valleyM = 0
  for (const l of r.lines) {
    const d = len3(l.a, l.b)
    if (l.kind === 'ridge') ridgeM += d
    else if (l.kind === 'hip') hipM += d
    else valleyM += d
  }
  const rakeM = r.rakes.reduce((s, [a, b]) => s + len3(a, b), 0)
  return { surfaceAreaM2, eaveM, ridgeM, hipM, valleyM, rakeM }
}

/** Roof types that join into one roof over wings; the rest stay one per box. */
export function joinsOverWings(elementType: string): JoinedEnds | null {
  const t = (elementType || '').trim().toLowerCase()
  if (t === 'hip') return 'hip'
  if (t === '' || t === 'gable' || t === 'truss' || t === 'trusses') return 'gable'
  return null
}

/**
 * A roof area's shape (fractions of its box, x1→x2 and y1→y2) as an outline in
 * metres, centred on the box: the frame the roof is built in. `spanX`/`spanZ`
 * are signed (x2 − x1 and y2 − y1 in metres), so a box drawn right to left
 * still lands the right way round.
 */
export function shapeToOutline(
  shape: ReadonlyArray<readonly [number, number]>, spanX: number, spanZ: number,
): P2[] {
  return shape.map(([fx, fy]) => [(fx - 0.5) * spanX, (fy - 0.5) * spanZ] as P2)
}

/** The joined roof for a roof area, or null when it stays a plain box roof. */
export function joinedRoofFor(
  area: { elementType: string; shape?: ReadonlyArray<readonly [number, number]> },
  spanX: number, spanZ: number, pitch: number, eaveOverhangM: number, rakeOverhangM?: number, ridgeAxis?: 'x' | 'z',
): JoinedRoof | null {
  const ends = joinsOverWings(area.elementType)
  if (!ends || !area.shape || area.shape.length < 6) return null
  const outline = shapeToOutline(area.shape, spanX, spanZ)
  if (!isOrthogonalOutline(outline)) return null
  return joinRoof({ outline, pitch, ends, eaveOverhangM, rakeOverhangM, ridgeAxis })
}
