/**
 * THE DRAWING SYSTEM — one set of rules for drawing walls, used by the Draw it
 * sheet and by tracing in the main workspace (and by any family app that draws
 * on a plan). No React, no units: every point and every reach is in the same
 * space as the caller's points (print pixels, page millimetres — anything), so
 * the caller converts a screen reach into its own space once and passes it in.
 *
 * The behaviour is written down for people in docs/drawing-system.md. In short:
 *
 *   - RIGHT ANGLES BY DEFAULT, HELD LOOSELY. A wall within a few degrees of the
 *     plan's axes, or of square / straight on / 45° off the wall before it,
 *     lands exactly there. A deliberate move past that gives the angle you drew,
 *     to the whole degree.
 *   - ENDS AND WALLS ARE TARGETS. A point near another wall's end lands on it;
 *     a held wall runs on to meet a wall it nearly reaches, along its own line,
 *     rather than kinking to get there; a held wall stops level with a corner
 *     it lines up with, so the last wall of a room comes out square to the first.
 *   - THE START CLOSES THE SHAPE. Near the first point of a run, the point is
 *     the first point, and the caller finishes the run there.
 *   - IT NOTICES REPEATS. Two walls in a row the same length (or a run going
 *     A, B, A) and the next wall holds to the length that comes next; a
 *     direction already used in the run holds too, so the next angled wall can
 *     go parallel to an earlier one. Prints repeat: the app should see it.
 *
 * Every snap says what it did (`kind`, the held angle, a guide line) so the
 * caller can draw it: you see why the point went where it went.
 */

export interface Pt { x: number; y: number }
export interface Seg { a: Pt; b: Pt }

/** The numbers the system runs on. One place, so every app feels the same. */
export const DRAW = {
  /** Square, straight on and the plan axes hold a wall within this many degrees.
   *  9 was too strong: an angled wall kept sticking to square on the way past. */
  SQUARE_TOL_DEG: 6,
  /** A 45 holds within this many — tighter, so a real 40° wall is not stolen. */
  DIAG_TOL_DEG: 4,
  /** …or square holds when the point is this share of the snap reach off the
   *  square line, so a short wall still goes square. */
  SQUARE_SIDE_REACH: 0.6,
  /** With squaring off, square and 45 still pull in from this close. */
  FREE_MAGNET_DEG: 3,
  /** The start point's reach, as a multiple of the ordinary reach: closing a
   *  room should be easy to hit. */
  CLOSE_REACH: 1.6,
  /** Screen pixels a finger has to land within to catch an end or a wall. */
  REACH_PX: 18,
  /** A mouse is exact, so it catches from much closer. At the finger's 18 the
   *  cursor felt sticky on a laptop: it kept grabbing things it was only near. */
  REACH_MOUSE_PX: 9,
  /** The PRINT's own lines and ends pull from this much of the reach. A
   *  scanned plan is full of lines; at the full reach the end jumped from one
   *  to the next and the wall landed somewhere you did not put it. Walls you
   *  drew keep the full reach, so your corners still join. */
  PRINT_REACH: 0.5,
  /** A second tap this soon, this close, is a double tap: it ends the run.
   *  Tight, so two quick corners near each other are two corners. */
  DOUBLE_TAP_MS: 350,
  /** 28 caught two quick taps for a short wall as a double tap. */
  DOUBLE_TAP_PX: 16,
  /** A tap this close to the last point is a tap ON it (ends the run). Smaller
   *  than the reach, so a short wall off the last point still goes in. */
  ON_DOT_PX: 8,
  /** A press that moves less than this is still a tap. A finger rolls; a
   *  tap must not turn into a drag (a stray wall, a moved corner) for it. */
  TAP_SLOP_TOUCH_PX: 22,
  TAP_SLOP_MOUSE_PX: 9,
  /** The loupe sits this far above the finger, so the finger never hides the point. */
  LOUPE_LIFT_PX: 96,
} as const

/** How far a press can move and still be a tap, for this kind of pointer. */
/** The reach for the pointer in hand: a finger's, or a mouse's. */
export const reachPx = (pointerType: string) =>
  (pointerType === 'mouse' ? DRAW.REACH_MOUSE_PX : DRAW.REACH_PX)

/** The last pointer used, so a snap knows whose reach to use without every
 *  caller threading the event through. A finger until a mouse says otherwise. */
let lastPointerType = 'touch'
export const notePointer = (pointerType: string) => { if (pointerType) lastPointerType = pointerType }
export const reachNow = () => reachPx(lastPointerType)

export const tapSlopPx = (pointerType: string) =>
  (pointerType === 'mouse' ? DRAW.TAP_SLOP_MOUSE_PX : DRAW.TAP_SLOP_TOUCH_PX)

export type SnapKind =
  /** On the run's first point: the shape closes here. */
  | 'close'
  /** On another wall's end. */
  | 'end'
  /** On (or run on to) another wall. */
  | 'line'
  /** Held to an angle. */
  | 'angle'
  /** Held to an angle and stopped level with another corner. */
  | 'align'
  /** Free angle, whole degrees. */
  | 'free'
  /** Held to the length the run is repeating (same as the last two walls). */
  | 'repeat'
  /** No anchor yet and nothing near: on the grid. */
  | 'grid'
  | 'none'

export interface DrawSnapOpts {
  /** Where this wall starts. Without it the point is a first point. */
  from?: Pt | null
  /** Unit direction of the wall before this one (its start toward `from`). */
  prevDir?: Pt | null
  /** First point of the run, for closing the shape. */
  runStart?: Pt | null
  /** Ends of walls already drawn. */
  ends?: readonly Pt[]
  /** Walls already drawn, to land on or run on to. */
  lines?: readonly Seg[]
  /** The print's own wall ends and lines: targets too, at PRINT_REACH. */
  printEnds?: readonly Pt[]
  printLines?: readonly Seg[]
  /** The reach, in the caller's units. */
  tol: number
  /** Square by default; false keeps only a light magnet at square and 45. */
  square?: boolean
  /** A length step along the wall (and a grid for a first point). */
  grid?: number
  /** A length the run is repeating: the wall holds to it within reach. See
   *  repeatsOf. */
  repeatLen?: number | null
  /** Directions (degrees) already used in this run: held, so the next wall
   *  can go parallel to one. See repeatsOf. */
  runDirs?: readonly number[]
}

export interface DrawSnap {
  point: Pt
  kind: SnapKind
  /** The direction the wall was held to, in degrees (atan2 of y over x). */
  heldDeg?: number
  /** Held by the plan's axes, the turn off the wall before, or parallel to a
   *  wall earlier in the run. */
  heldBy?: 'axis' | 'turn' | 'parallel'
  /** A guide along the held direction, through the start and past the point. */
  guide?: Seg
  /** The corner this point lined up with, and the point: draw it dotted. */
  alignGuide?: Seg
  /** The wall on the storey below this point is flush with (services/stacking):
   *  draw it dotted, the length of that wall. */
  stackGuide?: Seg
  /** The corner made with the wall before, 0–180°. */
  cornerDeg?: number
  /** The point is the run's first point: finish the run as a closed shape. */
  closes: boolean
}

const DEG = Math.PI / 180
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
const norm = (d: number) => { let x = ((d + 180) % 360 + 360) % 360 - 180; if (x === -180) x = 180; return x }
const angDiff = (a: number, b: number) => Math.abs(norm(a - b))
const dirOf = (deg: number): Pt => ({ x: Math.cos(deg * DEG), y: Math.sin(deg * DEG) })

/** Closest point on a segment. */
export function nearestOnSeg(p: Pt, s: Seg): Pt {
  const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y
  const l2 = dx * dx + dy * dy
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / l2))
  return { x: s.a.x + t * dx, y: s.a.y + t * dy }
}

/** The corner between the wall before (arriving along `prevDir`) and a wall
 *  leaving `from` toward `to`: 90 for square, 180 for straight on. */
export function cornerAngleDeg(prevDir: Pt, from: Pt, to: Pt): number {
  const vx = to.x - from.x, vy = to.y - from.y
  const L = Math.hypot(vx, vy), P = Math.hypot(prevDir.x, prevDir.y)
  if (L < 1e-9 || P < 1e-9) return 0
  const c = (-prevDir.x * vx - prevDir.y * vy) / (L * P)
  return Math.acos(Math.max(-1, Math.min(1, c))) / DEG
}

/**
 * A TYPED CORNER ANGLE. The new wall leaves `from` at `cornerDeg` to the wall
 * before, on the side the pointer is on (`toward`), at length `len`.
 */
export function pointAtCornerAngle(prevDir: Pt, from: Pt, cornerDeg: number, len: number, toward: Pt): Pt {
  const back = Math.atan2(-prevDir.y, -prevDir.x) / DEG
  const want = Math.atan2(toward.y - from.y, toward.x - from.x) / DEG
  const a1 = back + cornerDeg, a2 = back - cornerDeg
  const deg = angDiff(a1, want) <= angDiff(a2, want) ? a1 : a2
  const d = dirOf(deg)
  return { x: from.x + d.x * len, y: from.y + d.y * len }
}

/** Where a ray from `o` along unit `d` crosses a segment, as the distance along the ray. */
function rayHit(o: Pt, d: Pt, s: Seg): number | null {
  const ex = s.b.x - s.a.x, ey = s.b.y - s.a.y
  const den = d.x * ey - d.y * ex
  if (Math.abs(den) < 1e-12) return null
  const qx = s.a.x - o.x, qy = s.a.y - o.y
  const t = (qx * ey - qy * ex) / den
  const u = (qx * d.y - qy * d.x) / den
  if (t <= 1e-9 || u < -1e-6 || u > 1 + 1e-6) return null
  return t
}

/** The angles a wall can be held to, and how loosely. */
function heldAngles(prevDir: Pt | null | undefined, square: boolean, runDirs: readonly number[] = []) {
  const out: Array<{ deg: number; tol: number; by: 'axis' | 'turn' | 'parallel' }> = []
  const sq = square ? DRAW.SQUARE_TOL_DEG : DRAW.FREE_MAGNET_DEG
  const dg = square ? DRAW.DIAG_TOL_DEG : DRAW.FREE_MAGNET_DEG
  if (prevDir && Math.hypot(prevDir.x, prevDir.y) > 1e-9) {
    const p = Math.atan2(prevDir.y, prevDir.x) / DEG
    // Straight on, square either way, 45 either way. Never straight back.
    for (const k of [0, 90, -90]) out.push({ deg: norm(p + k), tol: sq, by: 'turn' })
    for (const k of [45, -45, 135, -135]) out.push({ deg: norm(p + k), tol: dg, by: 'turn' })
  }
  for (const k of [0, 90, 180, -90]) out.push({ deg: k, tol: sq, by: 'axis' })
  for (const k of [45, 135, -45, -135]) out.push({ deg: k, tol: dg, by: 'axis' })
  // Parallel to a wall earlier in the run, either way along it — only the
  // directions nothing above already holds, so a square room is unchanged.
  for (const r of runDirs) {
    for (const k of [0, 180]) {
      const deg = norm(r + k)
      if (out.some((c) => angDiff(c.deg, deg) < 1)) continue
      out.push({ deg, tol: dg, by: 'parallel' })
    }
  }
  return out
}

/**
 * WHERE THE POINT LANDS. In order: the run's start (closes the shape); another
 * wall's end; then, with a start, the held angle (running on to a wall it
 * nearly meets, or stopping level with a corner it lines up with) or the free
 * angle; without a start, along a wall, then the grid.
 */
export function snapDrawPoint(p: Pt, o: DrawSnapOpts): DrawSnap {
  const tol = Math.max(1e-9, o.tol)
  const from = o.from ?? null
  const square = o.square ?? true
  const corner = (q: Pt) => (from && o.prevDir ? Math.round(cornerAngleDeg(o.prevDir, from, q)) : undefined)

  // 1. Close the shape: the first point, from further out than anything else.
  if (from && o.runStart && dist(from, o.runStart) > tol && dist(p, o.runStart) <= tol * DRAW.CLOSE_REACH) {
    const q = { ...o.runStart }
    return { point: q, kind: 'close', closes: true, cornerDeg: corner(q) }
  }

  // 2. Another wall's end — not the one being drawn from.
  const pTol = tol * DRAW.PRINT_REACH
  // Every target with its own reach; scored against that reach, so a print
  // end only wins when it is as close for its size as your own corner.
  const ends = [
    ...(o.ends ?? []).map((e) => ({ e, r: tol })),
    ...(o.printEnds ?? []).map((e) => ({ e, r: pTol })),
  ]
  const lines = [
    ...(o.lines ?? []).map((l) => ({ l, r: tol })),
    ...(o.printLines ?? []).map((l) => ({ l, r: pTol })),
  ]
  let bestEnd: Pt | null = null
  let bestD = 1
  for (const { e, r } of ends) {
    if (from && dist(e, from) < 1e-6) continue
    const d = dist(e, p) / r
    if (d < bestD) { bestD = d; bestEnd = e }
  }
  if (bestEnd) {
    const q = { ...bestEnd }
    return { point: q, kind: 'end', closes: false, cornerDeg: corner(q) }
  }

  // 3. A first point: along a wall, or the grid.
  if (!from) {
    let best: Pt | null = null
    let bd = 1
    for (const { l: s, r } of lines) {
      const c = nearestOnSeg(p, s)
      const d = dist(c, p) / r
      if (d < bd) { bd = d; best = c }
    }
    if (best) return { point: best, kind: 'line', closes: false }
    if (o.grid && o.grid > 0) {
      return { point: { x: Math.round(p.x / o.grid) * o.grid, y: Math.round(p.y / o.grid) * o.grid }, kind: 'grid', closes: false }
    }
    return { point: { ...p }, kind: 'none', closes: false }
  }

  const len = dist(p, from)
  if (len < 1e-9) return { point: { ...p }, kind: 'none', closes: false }
  const raw = Math.atan2(p.y - from.y, p.x - from.x) / DEG

  // 4. Held: the nearest angle within its own tolerance. On a tie the turn off
  // the last wall wins — that is the corner you are making.
  let held: { deg: number; by: 'axis' | 'turn' | 'parallel' } | null = null
  let hd = Infinity
  // SHORT WALLS GO SQUARE TOO. An angle tolerance alone never holds a short
  // wall: on a 1' wall in the loupe a finger a few pixels off square is ten
  // degrees out, so it came out crooked however carefully it was aimed. Square
  // (and straight on) also hold when the point is within reach of the square
  // line, however short the wall. Only in Square mode, and never the 45s.
  const sideReach = tol * DRAW.SQUARE_SIDE_REACH
  for (const c of heldAngles(o.prevDir, square, o.runDirs)) {
    const d = angDiff(raw, c.deg)
    const near = square && c.tol === DRAW.SQUARE_TOL_DEG && d < 45 && len * Math.sin(d * DEG) <= sideReach
    if ((d <= c.tol || near) && d < hd - 1e-9) { hd = d; held = c }
  }
  const deg = held ? held.deg : Math.round(raw)
  const u = dirOf(deg)
  let t = (p.x - from.x) * u.x + (p.y - from.y) * u.y
  if (t <= 0) t = len

  // Run on to a wall it nearly meets, along its own line. Only a HELD wall, and
  // only to walls you drew: running on to the print's lines, or bending a free
  // angle to meet something, moved the end somewhere you did not put it.
  let hitT: number | null = null
  let hitD = 1
  const runOnTo = held ? (o.lines ?? []).map((l) => ({ l, r: tol })) : []
  for (const { l: s, r } of runOnTo) {
    const h = rayHit(from, u, s)
    if (h == null) continue
    const d = Math.abs(h - t) / r
    if (d < hitD) { hitD = d; hitT = h }
  }
  const at = (k: number): Pt => ({ x: from.x + u.x * k, y: from.y + u.y * k })
  const guideFor = (k: number): Seg => ({ a: { ...from }, b: at(k + tol * 3) })
  if (hitT != null) {
    const q = at(hitT)
    return {
      point: q, kind: 'line', closes: false, cornerDeg: corner(q),
      ...(held ? { heldDeg: held.deg, heldBy: held.by, guide: guideFor(hitT) } : {}),
    }
  }

  if (held) {
    // Stop level with the run's first point, so the last wall of a room comes
    // out square to the first. Only that point: lining up with every corner on
    // the plan made the end jump from one to the next as the finger moved.
    let alignT: number | null = null
    let alignE: Pt | null = null
    let ad = tol
    const cands = o.runStart ? [o.runStart] : []
    for (const e of cands) {
      const s = (e.x - from.x) * u.x + (e.y - from.y) * u.y
      if (s <= tol) continue
      // A corner ON the line is an end snap or a wall to meet, not an alignment.
      const off = Math.abs((e.x - from.x) * u.y - (e.y - from.y) * u.x)
      if (off < tol) continue
      const d = Math.abs(s - t)
      if (d < ad) { ad = d; alignT = s; alignE = e }
    }
    if (alignT != null && alignE) {
      const q = at(alignT)
      return {
        point: q, kind: 'align', closes: false, cornerDeg: corner(q),
        heldDeg: held.deg, heldBy: held.by, guide: guideFor(alignT), alignGuide: { a: { ...alignE }, b: q },
      }
    }
  }

  // The length the run is repeating, within reach of it.
  if (o.repeatLen && o.repeatLen > 0 && Math.abs(t - o.repeatLen) <= tol) {
    const q = at(o.repeatLen)
    return {
      point: q, kind: 'repeat', closes: false, cornerDeg: corner(q),
      ...(held ? { heldDeg: held.deg, heldBy: held.by, guide: guideFor(o.repeatLen) } : {}),
    }
  }

  if (o.grid && o.grid > 0) t = Math.max(o.grid, Math.round(t / o.grid) * o.grid)
  const q = at(t)
  return held
    ? { point: q, kind: 'angle', closes: false, cornerDeg: corner(q), heldDeg: held.deg, heldBy: held.by, guide: guideFor(t) }
    : { point: q, kind: 'free', closes: false, cornerDeg: corner(q) }
}

/** The ends of every wall in a list, for `ends`. */
export function endsOf(walls: ReadonlyArray<{ x1: number; y1: number; x2: number; y2: number }>): Pt[] {
  return walls.flatMap((w) => [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }])
}

/** Every wall in a list as a segment, for `lines`. */
export function segsOf(walls: ReadonlyArray<{ x1: number; y1: number; x2: number; y2: number }>): Seg[] {
  return walls.map((w) => ({ a: { x: w.x1, y: w.y1 }, b: { x: w.x2, y: w.y2 } }))
}

/** Is a tap a double tap of the last one? Timed from the last lift. */
export function isDoubleTap(last: { t: number; x: number; y: number } | null, t: number, x: number, y: number): boolean {
  return !!last && t - last.t < DRAW.DOUBLE_TAP_MS && Math.hypot(x - last.x, y - last.y) < DRAW.DOUBLE_TAP_PX
}

// ── Curves ──────────────────────────────────────────────────────────────────

/**
 * THE BAY ON A CURVE IS A QUARTER OF THE RADIUS, held between 8" and 16"
 * (millimetres in, millimetres out). The framing rule for a bent plate: 3" of
 * spacing per foot of radius, never past a stud space, never slivers.
 */
export function curveBayMm(radiusMm: number): number {
  return Math.min(406.4, Math.max(203.2, Math.abs(radiusMm) * 0.25))
}

/**
 * The bulge of a wall bent through `p`: its signed distance off the chord, to
 * the left of a→b positive. Held to at most a half circle either way.
 */
export function bulgeThrough(a: Pt, b: Pt, p: Pt): number {
  const c = dist(a, b)
  if (c < 1e-9) return 0
  const nx = -(b.y - a.y) / c, ny = (b.x - a.x) / c
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
  const s = (p.x - mx) * nx + (p.y - my) * ny
  return Math.max(-c / 2, Math.min(c / 2, s))
}

/** The arc over chord a→b with bulge `s`: its centre and radius. Null when flat. */
export function arcOf(a: Pt, b: Pt, s: number): { cx: number; cy: number; r: number } | null {
  const c = dist(a, b)
  if (c < 1e-9 || Math.abs(s) < 1e-6 * c) return null
  const nx = -(b.y - a.y) / c, ny = (b.x - a.x) / c
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
  const r = (c * c / 4 + s * s) / (2 * Math.abs(s))
  const k = s - Math.sign(s) * r
  return { cx: mx + nx * k, cy: my + ny * k, r }
}

/** The bulge that gives an arc of radius `r` over a chord of `chord` (the
 *  shorter arc), on side `sign`. A radius smaller than half the chord is a
 *  half circle. */
export function bulgeForRadius(chord: number, r: number, sign: number): number {
  const half = chord / 2
  const rr = Math.max(half, Math.abs(r))
  return (sign < 0 ? -1 : 1) * (rr - Math.sqrt(Math.max(0, rr * rr - half * half)))
}

/**
 * The points of an arc from a to b, bulge `s`, cut into chords no longer than
 * `maxChord` — what actually gets framed: short straight walls, a stud at
 * every break. The ends are exactly a and b, so the walls either side stay on.
 */
export function arcPoints(a: Pt, b: Pt, s: number, maxChord: number): Pt[] {
  const arc = arcOf(a, b, s)
  if (!arc) return [{ ...a }, { ...b }]
  const a0 = Math.atan2(a.y - arc.cy, a.x - arc.cx)
  const a1 = Math.atan2(b.y - arc.cy, b.x - arc.cx)
  // Sweep the way the bulge says: left bulge on a→b runs clockwise in y-down
  // terms when s > 0 — worked out from the apex rather than remembered.
  const c = dist(a, b)
  const apex = { x: (a.x + b.x) / 2 + (-(b.y - a.y) / c) * s, y: (a.y + b.y) / 2 + ((b.x - a.x) / c) * s }
  const am = Math.atan2(apex.y - arc.cy, apex.x - arc.cx)
  const within = (lo: number, hi: number, x: number) => {
    const span = ((hi - lo) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)
    const off = ((x - lo) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)
    return off <= span
  }
  // Counter-clockwise from a0 to a1 if the apex lies on that way round.
  let sweep = ((a1 - a0) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)
  if (!within(a0, a1, am)) sweep -= 2 * Math.PI
  const arcLen = Math.abs(sweep) * arc.r
  const n = Math.max(2, Math.min(240, Math.ceil(arcLen / Math.max(1e-9, maxChord))))
  const pts: Pt[] = [{ ...a }]
  for (let i = 1; i < n; i++) {
    const t = a0 + (sweep * i) / n
    pts.push({ x: arc.cx + arc.r * Math.cos(t), y: arc.cy + arc.r * Math.sin(t) })
  }
  pts.push({ ...b })
  return pts
}

/**
 * An arc as walls: one chord per bay, each a facet of a curved wall (`bend`),
 * and every break after the first carries one stud, not two.
 */
export function arcWalls(a: Pt, b: Pt, s: number, maxChord: number): Array<{ x1: number; y1: number; x2: number; y2: number; bend?: boolean; sharedStartStud?: boolean }> {
  const pts = arcPoints(a, b, s, maxChord)
  if (pts.length === 2) return [{ x1: a.x, y1: a.y, x2: b.x, y2: b.y }]
  return pts.slice(1).map((q, i) => ({
    x1: pts[i].x, y1: pts[i].y, x2: q.x, y2: q.y, bend: true,
    ...(i > 0 ? { sharedStartStud: true } : {}),
  }))
}

/** Where a readout sits so it never covers the point or the pointer: `gap`
 *  off `at`, on the side away from `avoid`. Screen pixels in, screen pixels out. */
export function clearOf(at: Pt, avoid: Pt, gap: number, prefer?: Pt): Pt {
  let dx = at.x - avoid.x, dy = at.y - avoid.y
  let L = Math.hypot(dx, dy)
  if (L < 1e-6 && prefer) { dx = prefer.x; dy = prefer.y; L = Math.hypot(dx, dy) }
  if (L < 1e-6) { dx = 0; dy = -1; L = 1 }
  return { x: at.x + (dx / L) * gap, y: at.y + (dy / L) * gap }
}

// ── Editing after drawing ──────────────────────────────────────────────────

type WallLike = { x1: number; y1: number; x2: number; y2: number }
const isLevel = (w: WallLike, tol: number) => Math.abs(w.y2 - w.y1) <= tol && Math.abs(w.x2 - w.x1) > tol
const isPlumb = (w: WallLike, tol: number) => Math.abs(w.x2 - w.x1) <= tol && Math.abs(w.y2 - w.y1) > tol

/**
 * MOVE A CORNER. Every wall with an end on the corner goes with it, so the
 * walls stay joined. A wall that was level stays level and one that was plumb
 * stays plumb: its far end slides with the corner on the one axis that keeps
 * it square — and the walls at THAT end go with it — which is how dragging
 * one corner of a rectangle resizes the rectangle instead of skewing it.
 * Diagonals simply stretch. Returns the indices that changed with their new
 * coordinates, so the caller can update just those.
 */
export function movedCorner<W extends WallLike>(walls: readonly W[], at: Pt, to: Pt, tol: number): Map<number, W> {
  const out = new Map<number, W>()
  const get = (i: number) => out.get(i) ?? walls[i]
  const near = (x: number, y: number, p: Pt) => Math.hypot(x - p.x, y - p.y) <= tol
  const moveJoint = (p: Pt, q: Pt, skip: Set<number>) => {
    walls.forEach((_, i) => {
      if (skip.has(i)) return
      const w = get(i)
      if (near(w.x1, w.y1, p)) out.set(i, { ...w, x1: q.x, y1: q.y })
      else if (near(w.x2, w.y2, p)) out.set(i, { ...w, x2: q.x, y2: q.y })
    })
  }
  // First the far ends of the square walls on the corner (before anything moves).
  const far: Array<{ from: Pt; to: Pt; wall: number }> = []
  walls.forEach((w, i) => {
    const s = near(w.x1, w.y1, at), e = near(w.x2, w.y2, at)
    if (!s && !e) return
    const f = s ? { x: w.x2, y: w.y2 } : { x: w.x1, y: w.y1 }
    if (isLevel(w, tol)) far.push({ from: f, to: { x: f.x, y: to.y }, wall: i })
    else if (isPlumb(w, tol)) far.push({ from: f, to: { x: to.x, y: f.y }, wall: i })
  })
  moveJoint(at, to, new Set())
  for (const f of far) {
    if (Math.hypot(f.to.x - f.from.x, f.to.y - f.from.y) < 1e-9) continue
    const w = get(f.wall)
    // The square wall's own far end…
    if (near(w.x1, w.y1, f.from)) out.set(f.wall, { ...w, x1: f.to.x, y1: f.to.y })
    else out.set(f.wall, { ...w, x2: f.to.x, y2: f.to.y })
    // …and every other wall joined there.
    moveJoint(f.from, f.to, new Set([f.wall]))
  }
  return out
}

/**
 * SLIDE A WALL square to itself. It moves across, not along — a wall is slid
 * to make a room bigger, not shifted up its own line — and the walls joined to
 * its ends stretch to stay on it.
 */
export function slidWall<W extends WallLike>(walls: readonly W[], i: number, by: Pt, tol: number): Map<number, W> {
  const out = new Map<number, W>()
  const w = walls[i]
  if (!w) return out
  const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
  if (L < 1e-9) return out
  const nx = -(w.y2 - w.y1) / L, ny = (w.x2 - w.x1) / L
  const k = by.x * nx + by.y * ny
  const d = { x: nx * k, y: ny * k }
  const a = { x: w.x1, y: w.y1 }, b = { x: w.x2, y: w.y2 }
  out.set(i, { ...w, x1: w.x1 + d.x, y1: w.y1 + d.y, x2: w.x2 + d.x, y2: w.y2 + d.y })
  walls.forEach((o, j) => {
    if (j === i) return
    let n = o
    for (const p of [a, b]) {
      if (Math.hypot(n.x1 - p.x, n.y1 - p.y) <= tol) n = { ...n, x1: p.x + d.x, y1: p.y + d.y }
      else if (Math.hypot(n.x2 - p.x, n.y2 - p.y) <= tol) n = { ...n, x2: p.x + d.x, y2: p.y + d.y }
    }
    if (n !== o) out.set(j, n)
  })
  return out
}

/**
 * LONGER OR SHORTER AT ONE END (Mitchell, 9 Dec 2026: "grow it an inch in one
 * direction, or an inch in the other"). The wall's `end` (0 = its first point,
 * 1 = its second) goes `by` further out along the wall's own line; a negative
 * `by` pulls it in. The other end stays where it is.
 *
 * The corner comes with it. A wall square to this one at that end is slid
 * across by the same amount, and the walls at its far end stretch to stay on
 * it, so a room grows by an inch and stays square instead of one wall going
 * off on a slant. Any other wall ending there (straight on, or on an angle)
 * keeps its far end and takes the new corner.
 *
 * Returns the walls that changed, by index; empty if the wall would end up
 * shorter than `minLen`.
 */
export function stretchedWall<W extends WallLike>(
  walls: readonly W[], i: number, end: 0 | 1, by: number, tol: number, minLen = 1,
): Map<number, W> {
  const out = new Map<number, W>()
  const w = walls[i]
  if (!w || !Number.isFinite(by) || by === 0) return out
  const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
  if (L < 1e-9 || L + by < minLen) return out
  // Out along the wall, from the end that stays to the end that moves.
  const t = end === 1
    ? { x: (w.x2 - w.x1) / L, y: (w.y2 - w.y1) / L }
    : { x: (w.x1 - w.x2) / L, y: (w.y1 - w.y2) / L }
  const d = { x: t.x * by, y: t.y * by }
  const at = end === 1 ? { x: w.x2, y: w.y2 } : { x: w.x1, y: w.y1 }
  const to = { x: at.x + d.x, y: at.y + d.y }
  const near = (x: number, y: number, p: Pt) => Math.hypot(x - p.x, y - p.y) <= tol
  const get = (j: number) => out.get(j) ?? walls[j]
  // Which walls end on the corner, and which of them are square to this one.
  const square: Array<{ j: number; far: Pt }> = []
  const others: Array<{ j: number; first: boolean }> = []
  walls.forEach((o, j) => {
    if (j === i) return
    const first = near(o.x1, o.y1, at), second = near(o.x2, o.y2, at)
    if (!first && !second) return
    const ol = Math.hypot(o.x2 - o.x1, o.y2 - o.y1)
    if (ol < 1e-9) return
    const cos = ((o.x2 - o.x1) * t.x + (o.y2 - o.y1) * t.y) / ol
    if (Math.abs(cos) < 0.035) square.push({ j, far: first ? { x: o.x2, y: o.y2 } : { x: o.x1, y: o.y1 } })
    else others.push({ j, first })
  })
  // The square walls slide across: both their ends move…
  const slid = new Set(square.map((q) => q.j))
  for (const { j } of square) {
    const o = walls[j]
    out.set(j, { ...o, x1: o.x1 + d.x, y1: o.y1 + d.y, x2: o.x2 + d.x, y2: o.y2 + d.y })
  }
  // …and the walls ending at their far ends stretch to stay on them.
  for (const { far } of square) {
    walls.forEach((o, j) => {
      if (j === i || slid.has(j)) return
      const n = get(j)
      if (near(o.x1, o.y1, far)) out.set(j, { ...n, x1: far.x + d.x, y1: far.y + d.y })
      else if (near(o.x2, o.y2, far)) out.set(j, { ...n, x2: far.x + d.x, y2: far.y + d.y })
    })
  }
  // The rest at the corner take the new corner.
  for (const { j, first } of others) {
    const n = get(j)
    out.set(j, first ? { ...n, x1: to.x, y1: to.y } : { ...n, x2: to.x, y2: to.y })
  }
  out.set(i, end === 1 ? { ...get(i), x2: to.x, y2: to.y } : { ...get(i), x1: to.x, y1: to.y })
  return out
}

/**
 * SWING A CORNER. The corner moves to `to` and every wall ending there swings
 * about its other end, so a wall goes onto an angle and the walls joined to it
 * stay joined. Nothing is held square: that is `movedCorner`'s job.
 */
export function pivotedCorner<W extends WallLike>(walls: readonly W[], at: Pt, to: Pt, tol: number): Map<number, W> {
  const out = new Map<number, W>()
  walls.forEach((w, i) => {
    if (Math.hypot(w.x1 - at.x, w.y1 - at.y) <= tol) out.set(i, { ...w, x1: to.x, y1: to.y })
    else if (Math.hypot(w.x2 - at.x, w.y2 - at.y) <= tol) out.set(i, { ...w, x2: to.x, y2: to.y })
  })
  return out
}

/** The wall nearest `p`, within `tol`, and the point on it; or null. */
export function wallNear(walls: readonly WallLike[], p: Pt, tol: number): { i: number; at: Pt } | null {
  let best: { i: number; at: Pt } | null = null
  let bd = tol
  walls.forEach((w, i) => {
    const at = nearestOnSeg(p, { a: { x: w.x1, y: w.y1 }, b: { x: w.x2, y: w.y2 } })
    const d = dist(at, p)
    if (d <= bd) { bd = d; best = { i, at } }
  })
  return best
}

/**
 * CUT A WALL IN TWO at the point on it nearest `p`: the first piece keeps the
 * wall's start, the second its end. Null when the cut would leave a piece
 * shorter than `minPiece`.
 */
export function splitWall<W extends WallLike>(w: W, p: Pt, minPiece: number): [W, W] | null {
  const q = nearestOnSeg(p, { a: { x: w.x1, y: w.y1 }, b: { x: w.x2, y: w.y2 } })
  if (Math.hypot(q.x - w.x1, q.y - w.y1) < minPiece || Math.hypot(q.x - w.x2, q.y - w.y2) < minPiece) return null
  return [{ ...w, x2: q.x, y2: q.y }, { ...w, x1: q.x, y1: q.y }]
}

/**
 * The way into a corner along the OTHER wall there, for reading and typing the
 * corner angle: unit direction from that wall's far end toward `at`. Null when
 * no other wall ends at `at`.
 */
export function arrivingDir(walls: readonly WallLike[], skip: number, at: Pt, tol: number): Pt | null {
  for (let i = 0; i < walls.length; i++) {
    if (i === skip) continue
    const w = walls[i]
    const s = Math.hypot(w.x1 - at.x, w.y1 - at.y) <= tol
    const e = !s && Math.hypot(w.x2 - at.x, w.y2 - at.y) <= tol
    if (!s && !e) continue
    const far = s ? { x: w.x2, y: w.y2 } : { x: w.x1, y: w.y1 }
    const L = dist(far, at)
    if (L < 1e-9) continue
    return { x: (at.x - far.x) / L, y: (at.y - far.y) / L }
  }
  return null
}

/**
 * WHAT THE RUN IS REPEATING. Walks back from `from` through the walls that
 * chain into it (end to start, newest first) and reads the pattern:
 *
 *   - the last two walls the same length: the next is offered at that length;
 *   - otherwise A, B, A (the last wall the same as the one two before it): the
 *     next is offered at B;
 *   - every direction the run has used, for parallel.
 *
 * "The same" is within `tol` or 1% of the length, whichever is larger, so a
 * traced wall a hair off still counts. Walls are in the caller's units.
 */
export function repeatsOf(
  walls: ReadonlyArray<{ x1: number; y1: number; x2: number; y2: number }>,
  from: Pt | null | undefined,
  tol: number,
  max = 12,
): { repeatLen: number | null; runDirs: number[] } {
  const chain: Array<{ len: number; deg: number }> = []
  if (from) {
    let at = from
    const used = new Set<number>()
    for (let k = 0; k < max; k++) {
      let found = -1
      for (let i = walls.length - 1; i >= 0; i--) {
        if (used.has(i)) continue
        const w = walls[i]
        if (Math.hypot(w.x2 - at.x, w.y2 - at.y) <= tol * 0.25) { found = i; break }
      }
      if (found < 0) break
      used.add(found)
      const w = walls[found]
      const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
      if (len < 1e-9) break
      chain.push({ len, deg: Math.atan2(w.y2 - w.y1, w.x2 - w.x1) / DEG })
      at = { x: w.x1, y: w.y1 }
    }
  }
  const same = (a: number, b: number) => Math.abs(a - b) <= Math.max(tol, 0.01 * Math.max(a, b))
  let repeatLen: number | null = null
  if (chain.length >= 2 && same(chain[0].len, chain[1].len)) repeatLen = chain[0].len
  else if (chain.length >= 3 && same(chain[0].len, chain[2].len)) repeatLen = chain[1].len
  return { repeatLen, runDirs: chain.map((c) => c.deg) }
}
