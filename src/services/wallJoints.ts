/**
 * WHAT HAPPENS WHERE WALL ENDS MEET (30 Dec 2026).
 *
 * Every wall end that meets another wall's end is one of three things:
 *
 *   CORNER   two walls turning. One runs THROUGH to the outside face ('lap'),
 *            the other BUTTS into it ('back'). Decided per corner, as a pair,
 *            so the two can never both run through (framed twice) or both
 *            stop short (a gap). That used to be decided wall by wall by which
 *            way each one pointed, which only came out paired on a square
 *            corner.
 *   SPLICE   two walls carrying straight on, a wall drawn in two pieces. No
 *            corner at all: neither is pushed into the other.
 *   ARRIVAL  a third wall meeting a splice from the side: a tee whose host
 *            happens to be split there. It stops at the host's face.
 *
 * Ends only meet on their own storey: on a typical floor, a partition end on
 * the second floor sitting right over one on the first is not a corner.
 *
 * Works in metres on the world plan, so angles are true angles.
 */

export interface JointWall {
  a: { x: number; z: number }
  b: { x: number; z: number }
  level: number
  /** Framed thickness, metres. */
  thickM: number
}

export interface JointEnd {
  /** Corner role: 'lap' runs through, 'back' butts in. Undefined: no corner. */
  mode?: 'lap' | 'back'
  /** The other wall's depth measured along THIS wall (more at an angled corner). */
  otherDepthM?: number
  /** Which face of this wall the other wall is on: +1 is the framed wall's local +z. */
  otherSide?: 1 | -1
  /** A splice arrival: the wall this end stops against, by index. */
  host?: number
}

/** Ends within this of each other (metres) meet. */
const COLLINEAR_COS = Math.cos((10 * Math.PI) / 180)
/** Shallow corners count as no sharper than 30° for how far a wall reaches. */
const MIN_SIN = 0.5

export function planJoints(walls: readonly JointWall[], tolM: number): Array<{ start: JointEnd; end: JointEnd }> {
  const out = walls.map(() => ({ start: {} as JointEnd, end: {} as JointEnd }))
  type Member = { i: number; end: 0 | 1; dir: { x: number; z: number }; at: { x: number; z: number } }
  const groups: Member[][] = []
  walls.forEach((w, i) => {
    const len = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z)
    if (len < 1e-6) return
    for (const end of [0, 1] as const) {
      const at = end === 0 ? w.a : w.b
      const far = end === 0 ? w.b : w.a
      // Out from the joint along the wall.
      const dir = { x: (far.x - at.x) / len, z: (far.z - at.z) / len }
      const g = groups.find((gr) => walls[gr[0].i].level === w.level && Math.hypot(gr[0].at.x - at.x, gr[0].at.z - at.z) <= tolM)
      const m: Member = { i, end, dir, at }
      if (g) g.push(m)
      else groups.push([m])
    }
  })

  const slot = (m: Member) => (m.end === 0 ? out[m.i].start : out[m.i].end)
  // Which way the framed wall's local +z points: (-uz, ux) of its own a->b.
  const sideOf = (m: Member, other: Member): 1 | -1 => {
    const w = walls[m.i]
    const L = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z) || 1
    const ux = (w.b.x - w.a.x) / L, uz = (w.b.z - w.a.z) / L
    const v = other.dir   // from the joint into the other wall
    return (v.x * -uz + v.z * ux) >= 0 ? 1 : -1
  }
  const along = (m: Member, other: Member) => {
    const sin = Math.abs(m.dir.x * other.dir.z - m.dir.z * other.dir.x)
    return walls[other.i].thickM / Math.max(sin, MIN_SIN)
  }
  // The through wall: the one lying nearest east-west, as before on a square
  // corner; then the longer one; then the first drawn.
  const score = (m: Member) => {
    const w = walls[m.i]
    return [Math.abs(m.dir.x) - Math.abs(m.dir.z), Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z), -m.i]
  }
  const better = (p: Member, q: Member) => {
    const a = score(p), b = score(q)
    for (let k = 0; k < a.length; k++) if (Math.abs(a[k] - b[k]) > 1e-6) return a[k] > b[k]
    return false
  }
  const corner = (members: Member[]) => {
    let through = members[0]
    for (const m of members) if (better(m, through)) through = m
    const butting = members.filter((m) => m !== through)
    const t = slot(through)
    t.mode = 'lap'
    t.otherDepthM = Math.max(...butting.map((b) => along(through, b)))
    t.otherSide = sideOf(through, butting[0])
    for (const b of butting) {
      const s = slot(b)
      s.mode = 'back'
      s.otherDepthM = along(b, through)
      s.otherSide = sideOf(b, through)
    }
  }

  for (const g of groups) {
    if (g.length < 2) continue
    // A straight pair: two pieces of one wall.
    let pair: [Member, Member] | null = null
    for (let p = 0; p < g.length && !pair; p++) {
      for (let q = p + 1; q < g.length; q++) {
        const dot = g[p].dir.x * g[q].dir.x + g[p].dir.z * g[q].dir.z
        if (dot <= -COLLINEAR_COS) { pair = [g[p], g[q]]; break }
      }
    }
    if (!pair) { corner(g); continue }
    // The rest arrive from the side, onto the straight pair.
    for (const m of g) {
      if (m === pair[0] || m === pair[1]) continue
      slot(m).host = pair[0].i
    }
  }
  return out
}
