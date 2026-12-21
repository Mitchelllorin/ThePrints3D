/**
 * SHEAR WALL END POSTS — the biggest stud packs in a wood mid-rise.
 *
 * Mitchell, 20 Dec 2026, on the L-building: "are those point loads in the
 * correct place? I always thought they were in the corners? And there's
 * supposed to be a lot more stud packs anyway, no?" He was right on both.
 *
 * A 4 to 6 storey wood building stands up to wind and earthquake on its shear
 * walls: the outside walls, the corridor walls and the walls between suites,
 * stacked storey over storey. Each end of each shear wall is held down to the
 * concrete by a tie-down rod (or, lower down the load range, a holdown), and
 * the rod has a stud pack either side of it that takes the overturning push
 * coming the other way. Those end posts sit at every corner of the building and
 * at both ends of every corridor and party wall, and they get bigger storey by
 * storey on the way down.
 *
 * Sources (looked up, not assumed):
 *  - Canadian Wood Council, Lateral Design Example (Sep 2025), a 6-storey
 *    BC wood building: "Each end post consists of two posts (one on each side
 *    of the tie-down rod), with a clear spacing of 150 mm (6")" and "a maximum
 *    of three studs are placed at the outer end, and the remainder on the
 *    interior side" (App. C3, p. 29). Its final 2x6 end posts, top storey
 *    down: corridor wall 4, 4, 8, 8, 14, 14 studs; party wall 2, 2, 4, 6, 8, 10
 *    (pp. 50-52). Rods run 3/4" up top to 2" at the bottom.
 *  - Canadian Wood Council, Mid-Rise Wood-Frame Residential Construction in
 *    BC, p. 7: "Rods are located at each end of the shear wall", run from the
 *    uppermost concrete slab, in two-storey lengths joined by couplers; shear
 *    walls stack vertically one over another.
 *  - Simpson Strong-Tie, Shearwall Holdowns in Multistorey Wood Buildings and
 *    the Canadian Building Code (Feb 2026): holdowns "anchor each end of a
 *    shearwall to the concrete below"; rods take over past a holdown's limit.
 *  - EGBC, Mid-Rise bulletin 3.5.2(l): shrinkage-compensating devices on every
 *    shearwall hold-down.
 *
 * The real sizes are the structural engineer's, from the wall's length, the
 * site and the storeys above. These follow the CWC worked example, storey for
 * storey counted down from the top, so they read like a real job; each one is
 * an ordinary stud pack after, so it can be resized, moved or removed.
 *
 * Pure: world metres in, packs out.
 */

/** How the end of a shear wall is held down. Mitchell picks it on Describe. */
export type ShearTies = 'rods' | 'holdowns' | 'none'

export const SHEAR_TIES_OPTIONS: ReadonlyArray<{ value: ShearTies; label: string }> = [
  { value: 'rods', label: 'Tie-down rods' },
  { value: 'holdowns', label: 'Holdowns' },
  { value: 'none', label: 'Leave out' },
]

export function shearTiesText(t: ShearTies | undefined): string {
  return t === 'none' ? 'No shear wall end posts'
    : t === 'holdowns' ? 'Holdowns at shear wall ends'
    : 'Tie-down rods at shear wall ends'
}

/** Which walls are shear walls in a wood mid-rise: outside, corridor, between suites.
 *  'house' is the outside wall of an engineered house (see HOUSE_* below). */
export type ShearWallKind = 'outside' | 'corridor' | 'suite' | 'house'

/** CWC Lateral Design Example, final end posts (2x6), top storey first. */
const END_STUDS: Record<ShearWallKind, readonly number[]> = {
  outside: [4, 4, 8, 8, 14, 14],
  corridor: [4, 4, 8, 8, 14, 14],
  suite: [2, 2, 4, 6, 8, 10],
  // A house's holdown bolts to a 2-ply post: a Simpson HTT4 tension tie is
  // rated on a 3" x 3-1/2" member, two 2x studs (HTT4 data sheet).
  house: [2, 2, 2],
}

/** Rod diameter, inches, top storey first: 3/4" at the top to 2" at the bottom (CWC example). */
const ROD_IN: readonly number[] = [0.75, 0.75, 1, 1.25, 1.5, 2]
/** A house holdown's anchor: 5/8" (HTT4 data sheet). */
const HOUSE_ANCHOR_IN = 0.625

/** Clear gap the rod stands in, between the two halves of the end post (CWC App. C3). */
export const ROD_GAP_M = 0.152

/** At most this many studs on the outer side of the rod; the rest go inboard (CWC App. C3). */
export const MAX_OUTER_STUDS = 3

/** How an end post of n studs splits round its rod: outer side, inner side. */
export function splitEndPost(n: number): { outer: number; inner: number } {
  const outer = Math.max(1, Math.min(MAX_OUTER_STUDS, Math.floor(n / 2)))
  return { outer, inner: Math.max(1, n - outer) }
}

export interface ShearWall {
  key: number
  level: number
  kind: ShearWallKind
  ax: number; az: number; bx: number; bz: number
}

export interface EndPost {
  key: number
  /** 0 at the wall's start, 1 at its end, as a stud pack's atFrac. */
  atFrac: 0 | 1
  end: 'start' | 'end'
  studs: number
  tie: Exclude<ShearTies, 'none'>
  /** Rod diameter, inches; a holdown's anchor rod uses it too. */
  tieIn: number
  load: string
}

const levelName = (lv: number) => (lv === 0 ? 'the ground floor' : `level ${lv}`)
const KIND_NAME: Record<ShearWallKind, string> = { outside: 'outside', corridor: 'corridor', suite: 'party', house: 'outside' }

/** Same point, to the nearest 5 cm. */
const near = (x1: number, z1: number, x2: number, z2: number) => Math.hypot(x1 - x2, z1 - z2) < 0.05

/**
 * An end post at each end of every shear wall on every wood storey. A wall
 * that carries straight on into another piece of the same kind on the same
 * storey (one line traced in two) has no end there.
 */
export function shearWallEndPosts(walls: readonly ShearWall[], tie: ShearTies): EndPost[] {
  if (tie === 'none' || !walls.length) return []
  const top = Math.max(...walls.map((w) => w.level))
  const out: EndPost[] = []
  for (const w of walls) {
    const len = Math.hypot(w.bx - w.ax, w.bz - w.az)
    if (len < 0.9) continue
    const ux = (w.bx - w.ax) / len, uz = (w.bz - w.az) / len
    const carriesOn = (x: number, z: number) => walls.some((o) => {
      if (o === w || o.level !== w.level || o.kind !== w.kind) return false
      const ol = Math.hypot(o.bx - o.ax, o.bz - o.az)
      if (ol < 0.05) return false
      const parallel = Math.abs((o.bx - o.ax) / ol * uz - (o.bz - o.az) / ol * ux) < 0.02
      return parallel && (near(o.ax, o.az, x, z) || near(o.bx, o.bz, x, z))
    })
    const k = Math.max(0, top - w.level)
    const studs = END_STUDS[w.kind][Math.min(k, END_STUDS[w.kind].length - 1)]
    const house = w.kind === 'house'
    const tieIn = house ? HOUSE_ANCHOR_IN : ROD_IN[Math.min(k, ROD_IN.length - 1)]
    const what = tie === 'rods' && !house ? `${tieIn}" tie-down rod` : 'holdown'
    for (const end of ['start', 'end'] as const) {
      const x = end === 'start' ? w.ax : w.bx, z = end === 'start' ? w.az : w.bz
      if (carriesOn(x, z)) continue
      out.push({
        key: w.key, atFrac: end === 'start' ? 0 : 1, end, studs, tie: house ? 'holdowns' : tie, tieIn,
        load: house
          ? `End of the ${KIND_NAME[w.kind]} wall on ${levelName(w.level)}: ${studs}-ply post with a holdown (engineered house, the engineer sizes it)`
          : `End of the ${KIND_NAME[w.kind]} shear wall on ${levelName(w.level)}: ${studs}-stud end post round a ${what} (typical, the engineer sizes it)`,
      })
    }
  }
  return out
}
