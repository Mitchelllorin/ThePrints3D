/**
 * A WOOD BALCONY, FRAMED — member by member.
 *
 * Mitchell, 14 Dec 2026: "the balconies need the proper framing as well".
 *
 * How a wood-frame mid-rise frames a cantilevered balcony:
 *   - JOISTS: pressure-treated 2x10 at 16" o.c., running out past the wall to
 *     the balcony's edge and back INTO the floor at least twice as far as they
 *     reach out (the back-span), so the floor holds the cantilever down.
 *   - BACK-SPAN HEADER: a doubled 2x10 across the joists' inside ends, which
 *     hang off it in hangers.
 *   - BLOCKING: solid 2x10 between the joists in the line of the wall, which
 *     closes the floor off at the wall and carries the wall above.
 *   - RIM: a 2x10 across the joists' outer ends, where the guard posts bolt.
 *   - DECK: 3/4" plywood on the joists, sloped to drain, and a walkable
 *     waterproof membrane over it.
 *
 * Laid out in the balcony's own frame: s along the outside face of the wall
 * (0 to `alongM`), n out from that face (negative is inside the building).
 * Every depth is down from the balcony's walking surface. Pure: no three.
 */

export const BALCONY_FRAMING = {
  joistW: 0.038,
  joistD: 0.235,
  ocM: 0.406,
  /** The back-span is at least this many times the reach. */
  backSpanRatio: 2,
  plyT: 0.019,
  membraneT: 0.003,
} as const

export type BalconyMemberKind = 'joist' | 'rim' | 'header' | 'blocking' | 'sheathing' | 'membrane'

/** What a tap on each member reads; also what the member colours go by. */
export const FRAMING_INFO: Record<BalconyMemberKind, string> = {
  joist: 'Balcony joist, 2x10 PT, 16" o.c., cantilevered, back-span twice the reach',
  rim: 'Balcony rim joist, 2x10 PT',
  header: 'Back-span header, 2-ply 2x10',
  blocking: 'Blocking at the wall line, 2x10',
  sheathing: '3/4" plywood, sloped to drain',
  membrane: 'Walkable waterproof membrane',
}

interface Common {
  kind: BalconyMemberKind
  /** Across the member, m. */
  width: number
  /** Its own depth (height), m. */
  depth: number
  /** From the walking surface down to its top, m. */
  topDown: number
}
/** A member running out from the wall at `s`, from n0 to n1. */
export type OutMember = Common & { dir: 'out'; s: number; n0: number; n1: number }
/** A member running along the wall at `n`, from s0 to s1. */
export type AlongMember = Common & { dir: 'along'; n: number; s0: number; s1: number }
export type BalconyMember = OutMember | AlongMember

/** Joist centres along the wall: 16" o.c., one at each end. */
export function joistStations(alongM: number, w: number = BALCONY_FRAMING.joistW, oc: number = BALCONY_FRAMING.ocM): number[] {
  const L = alongM - w
  if (L <= 0) return [alongM / 2]
  const n = Math.max(1, Math.ceil(L / oc))
  return Array.from({ length: n + 1 }, (_, i) => w / 2 + (L * i) / n)
}

export function balconyFraming(o: { alongM: number; deepM: number; wallTM: number }): BalconyMember[] {
  const F = BALCONY_FRAMING
  const W = F.joistW, JD = F.joistD
  const L = o.alongM, deep = o.deepM
  const back = F.backSpanRatio * deep
  const frameTop = F.membraneT + F.plyT
  const out: BalconyMember[] = []
  out.push({ kind: 'membrane', dir: 'along', n: deep / 2, s0: 0, s1: L, width: deep, depth: F.membraneT, topDown: 0 })
  out.push({ kind: 'sheathing', dir: 'along', n: deep / 2, s0: 0, s1: L, width: deep, depth: F.plyT, topDown: F.membraneT })
  const st = joistStations(L)
  for (const s of st) {
    out.push({ kind: 'joist', dir: 'out', s, n0: -back, n1: deep - W, width: W, depth: JD, topDown: frameTop })
  }
  out.push({ kind: 'rim', dir: 'along', n: deep - W / 2, s0: 0, s1: L, width: W, depth: JD, topDown: frameTop })
  for (const ply of [0, 1]) {
    out.push({ kind: 'header', dir: 'along', n: -back - W / 2 - ply * W, s0: 0, s1: L, width: W, depth: JD, topDown: frameTop })
  }
  const nWall = -Math.max(W, o.wallTM) / 2
  for (let i = 0; i + 1 < st.length; i++) {
    const s0 = st[i] + W / 2, s1 = st[i + 1] - W / 2
    if (s1 - s0 > 0.01) out.push({ kind: 'blocking', dir: 'along', n: nWall, s0, s1, width: W, depth: JD, topDown: frameTop })
  }
  return out
}
