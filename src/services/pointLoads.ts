/**
 * POINT LOADS, CARRIED DOWN TO THE FOUNDATION.
 *
 * A load that comes down at a point has to keep coming down until it reaches
 * concrete: a beam end lands on a stud pack, that pack sits on the floor, and
 * the wall under that floor needs a pack right under it, and the one under
 * that, all the way down. On a lo-rise that is five storeys of packs stacked
 * plumb, with the floor between each pair packed solid.
 *
 * The app already put packs where it could see a load: under the ends of a beam
 * across a wing's open join (bearingPacks), and wherever a framer placed one by
 * hand. It drew a post under a flush floor beam. What it never did was carry any
 * of them down, or put a pack in the wall under a floor beam's end, though the
 * beam's own label said it bore there.
 *
 * This walks the building top down. Every load point on a storey looks for the
 * wall under it on the storey below:
 *   - a framed wall, clear of openings: a pack goes in it, as many studs as the
 *     load above, and that pack becomes the next storey's load;
 *   - a concrete or masonry wall: it bears there, done;
 *   - an opening: the header there has to take it, so it is flagged, not packed
 *     (a pack can't stand in a rough opening);
 *   - no wall: flagged. It needs a beam or a post, and that is the framer's or
 *     the engineer's call, not a guess.
 *
 * The packs are written into the walls as ordinary `studPacks`, tagged with the
 * load they carry, so they show in the wall card and can be moved, resized or
 * removed like any other. Running it again replaces only its own.
 *
 * Pure: world metres in, packs and notes out. The store turns walls into this
 * shape and writes the result back.
 */
import { studsUnderBearing } from './bearingPacks'

/** A wall as this needs it: world metres, start to end of the traced line. */
export interface LoadWall {
  /** The caller's handle for writing a pack back. */
  key: number
  level: number
  ax: number; az: number; bx: number; bz: number
  thickM: number
  /** Concrete or masonry: a load bears on it with no pack. */
  solid: boolean
  /** Openings, as fractions of the traced line, and their rough width. */
  openings: ReadonlyArray<{ t: number; widthM: number }>
  packs: ReadonlyArray<{ atFrac: number; studs: number; load?: string }>
}

/** A load arriving on a storey from above. */
export interface Landing {
  level: number
  x: number; z: number
  studs: number
  /** What it is, the way the wall card says it: 'End of the flush beam above'. */
  load: string
}

export interface LoadPack { key: number; atFrac: number; studs: number; load: string }
export interface LoadNote { level: number; x: number; z: number; text: string }

/** How far off the wall's centreline a load can land and still be on it. */
const ON_WALL_M = 0.15
/** Two packs closer than this on one wall are the same pack. */
const SAME_PACK_M = 0.25

const levelName = (lv: number) => (lv < 0 ? `parkade level P${-lv}` : lv === 0 ? 'the ground floor' : `level ${lv}`)

export function carryPointLoads(walls: readonly LoadWall[], landings: readonly Landing[]): { packs: LoadPack[]; notes: LoadNote[] } {
  const packs: LoadPack[] = []
  const notes: LoadNote[] = []
  if (!walls.length) return { packs, notes }
  const lowest = Math.min(...walls.map((w) => w.level))
  const queue = new Map<number, Landing[]>()
  const push = (l: Landing) => { const q = queue.get(l.level); if (q) q.push(l); else queue.set(l.level, [l]) }

  // The packs already standing, other than ones this put in before, are loads
  // on the storey below.
  for (const w of walls) {
    for (const p of w.packs) {
      if (p.load) continue
      const x = w.ax + (w.bx - w.ax) * p.atFrac, z = w.az + (w.bz - w.az) * p.atFrac
      push({ level: w.level - 1, x, z, studs: p.studs, load: `${p.studs}-pack on ${levelName(w.level)}` })
    }
  }
  for (const l of landings) push(l)

  const added = new Map<number, LoadPack[]>()
  const levels = () => [...queue.keys()].sort((a, b) => b - a)
  const done = new Set<number>()
  for (;;) {
    const lv = levels().find((l) => !done.has(l))
    if (lv === undefined) break
    done.add(lv)
    const here = queue.get(lv) ?? []
    // Below the lowest storey is the foundation.
    if (lv < lowest) continue
    const onLevel = walls.filter((w) => w.level === lv)
    for (const l of here) {
      let best: { w: LoadWall; t: number; along: number; len: number } | null = null
      let bestD = Infinity
      for (const w of onLevel) {
        const dx = w.bx - w.ax, dz = w.bz - w.az
        const len = Math.hypot(dx, dz)
        if (len < 0.2) continue
        const t = ((l.x - w.ax) * dx + (l.z - w.az) * dz) / (len * len)
        if (t < -0.02 || t > 1.02) continue
        const d = Math.hypot(l.x - (w.ax + t * dx), l.z - (w.az + t * dz))
        if (d <= w.thickM / 2 + ON_WALL_M && d < bestD) { bestD = d; best = { w, t: Math.max(0, Math.min(1, t)), along: Math.max(0, Math.min(1, t)) * len, len } }
      }
      if (!best) {
        notes.push({ level: lv, x: l.x, z: l.z, text: `${l.load}: no wall under it on ${levelName(lv)}. It needs a beam or a post.` })
        continue
      }
      const { w, t, along, len } = best
      if (w.solid) continue
      const opening = w.openings.find((o) => Math.abs(o.t * len - along) < o.widthM / 2 + 0.1)
      if (opening) {
        notes.push({ level: lv, x: l.x, z: l.z, text: `${l.load}: lands over an opening on ${levelName(lv)}. The header there has to carry it.` })
        continue
      }
      // Already a pack here: a hand-placed one carries itself down; one this
      // put in is widened to the bigger load and is already carrying.
      const near = (p: { atFrac: number }) => Math.abs(p.atFrac * len - along) < SAME_PACK_M
      if (w.packs.some((p) => !p.load && near(p))) continue
      const mine = (added.get(w.key) ?? []).find(near)
      if (mine) { mine.studs = Math.max(mine.studs, l.studs); continue }
      const pack: LoadPack = { key: w.key, atFrac: t, studs: Math.max(2, Math.min(7, l.studs)), load: l.load }
      packs.push(pack)
      added.set(w.key, [...(added.get(w.key) ?? []), pack])
      push({ level: lv - 1, x: l.x, z: l.z, studs: pack.studs, load: `${pack.studs}-pack on ${levelName(lv)}` })
    }
  }
  return { packs, notes }
}

/** A flush floor beam as the floor plan has it, already in world metres. */
export interface WorldBeam {
  /** The storey whose floor it is in: its ends bear on the walls below that. */
  level: number
  ends: Array<{ x: number; z: number; onWall: boolean }>
  posts: Array<{ x: number; z: number }>
  plies: number
  spanM: number
  label: string
}

/**
 * Where a floor's beams put their load down: each end that runs to a wall lands
 * on the storey under the floor; each post stands in that storey and lands on
 * the storey under it. A pack is at least as many studs as the beam has plies,
 * and as many as a header of that span would get jacks.
 */
export function beamLandings(beams: readonly WorldBeam[]): Landing[] {
  const out: Landing[] = []
  for (const b of beams) {
    const studs = Math.max(b.plies, studsUnderBearing(b.spanM * 1000), 3)
    for (const e of b.ends) {
      if (!e.onWall) continue
      out.push({ level: b.level - 1, x: e.x, z: e.z, studs, load: `End of the flush beam on ${levelName(b.level)} (${b.label})` })
    }
    for (const p of b.posts) {
      out.push({ level: b.level - 2, x: p.x, z: p.z, studs: 3, load: `Post under the flush beam on ${levelName(b.level)}` })
    }
  }
  return out
}
