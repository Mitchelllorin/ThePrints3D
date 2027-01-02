/**
 * DETAILS, THE WAY A SET OF PRINTS HAS THEM.
 *
 * Mitchell, 1 Jan 2027: "when you look at a set of prints ... there's certain
 * things that are highlighted on the print or marked or numbered ... and then
 * you look them up in the back and it's a detail of that certain section either
 * you know crosscut or whatever". And then: "maybe ... more free form ... the
 * ability to zoom in on a certain area and get the detail of it anyway no
 * matter where it is".
 *
 * So there are two ways in, and one engine under both:
 *
 *   1. CALLOUTS the app puts on by itself, where a real set has them: a header
 *      over an opening, the sill on the foundation, floor to wall at the rim,
 *      the top plate under the ceiling, the eave, a party wall where it meets
 *      the floor. Each is a bubble with the detail number over its sheet
 *      (3 over D1). A condition that repeats gets one bubble marked TYP., the
 *      way a drafter draws one header detail and calls it typical.
 *   2. SECTIONS A and B: a cut line across the building with the view arrow.
 *      Open one and the building is sliced there, footing to roof.
 *   3. ANY SPOT: with Details on, tap anywhere on the model and that spot gets
 *      its own detail, numbered after the rest.
 *
 * Nothing is typed in. Everything comes off the model the app already built:
 * every member is stamped with what it is (userData.info, and its cut-list
 * role), so a detail names the parts that are really there, in the words the
 * nameplates use, as KEYNOTES: a number on the part and the same number in the
 * list at the edge of the screen.
 *
 * Pure: no React, no three.js, so it runs in a test. The component
 * (Viewer3D/PrintDetails) reads the scene into MemberSamples.
 */
import type { SectionCut, WorldBox } from './isolateView'

/** One drawn member, as the scene has it: what it is and the world box it fills. */
export interface MemberSample {
  /** The nameplate text (userData.info). */
  info: string
  /** Cut-list role, when it is a piece of stock (userData.cut.role). */
  role?: string
  /** Layer it was built on (userData.layer): 'framing', 'roof', 'floors', ... */
  layer?: string
  box: WorldBox
}

export type DetailKind = 'header' | 'sill' | 'rim' | 'top' | 'eave' | 'party' | 'spot'

/** A bubble on the model. */
export interface Callout {
  id: string
  kind: DetailKind | 'section'
  /** Detail number (1, 2, 3 …) or section letter (A, B). */
  mark: string
  /** The sheet it is on: D1, D2 … for details, S1 for sections. */
  sheet: string
  title: string
  /** How many places the same condition occurs, where that is worth a number
   *  (headers, party walls); 1 for a condition that simply runs everywhere. */
  count: number
  /** Drawn once and true everywhere else it occurs: TYP. on the bubble. */
  typical: boolean
  /** Where the bubble sits, world metres. */
  at: [number, number, number]
  /** What gets cut out for the detail. */
  box: WorldBox
  /** A section's cut: one plane, the kept side, and where the camera stands. */
  section?: {
    plane: [number, number, number, number]
    /** The other end of the cut line, where its second bubble sits. */
    end: [number, number, number]
    /** Which way the camera looks from (unit vector toward the camera). */
    dir: [number, number, number]
    /** What the camera frames: a slab at the cut face. */
    frame: WorldBox
  }
}

/** A numbered note on one part of an open detail. */
export interface Keynote {
  n: number
  text: string
  /** The full nameplate text, for the long press / title. */
  full: string
  at: [number, number, number]
}

/** An open detail or section: what the floor bar and the keynotes show. */
export interface PrintDetailView {
  id: string
  kind: Callout['kind']
  mark: string
  sheet: string
  title: string
  count: number
  typical: boolean
  box: WorldBox
  planes: SectionCut['planes']
  /** Where a section is looked at from; a detail frames its box the usual way. */
  view: { dir: [number, number, number]; frame: WorldBox } | null
  keynotes: Keynote[]
}

/** Details per sheet, the way a D sheet fills up. */
export const DETAILS_PER_SHEET = 6
/** How many keynotes a detail lists at most: past that the list is noise. */
export const MAX_KEYNOTES = 10
/** A detail round one spot: this far each way sideways, metres. */
export const SPOT_HALF_M = 0.55
/** … and this far down and up. */
export const SPOT_DOWN_M = 0.6
export const SPOT_UP_M = 0.6

export function sheetFor(n: number): string {
  return `D${Math.floor((n - 1) / DETAILS_PER_SHEET) + 1}`
}

/** The box round a spot, the size of a detail on a D sheet. */
export function spotBox(p: readonly [number, number, number], half = SPOT_HALF_M, down = SPOT_DOWN_M, up = SPOT_UP_M): WorldBox {
  return { min: [p[0] - half, p[1] - down, p[2] - half], max: [p[0] + half, p[1] + up, p[2] + half] }
}

/** Six planes keeping what is inside a box (three.js Plane form: n·p + k >= 0). */
export function boxPlanes(b: WorldBox): SectionCut['planes'] {
  return [
    [1, 0, 0, -b.min[0]], [-1, 0, 0, b.max[0]],
    [0, 1, 0, -b.min[1]], [0, -1, 0, b.max[1]],
    [0, 0, 1, -b.min[2]], [0, 0, -1, b.max[2]],
  ]
}

const centre = (b: WorldBox): [number, number, number] => [
  (b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2,
]

const finite = (b: WorldBox) => [...b.min, ...b.max].every(Number.isFinite)

export function overlaps(a: WorldBox, b: WorldBox): boolean {
  return a.min[0] <= b.max[0] && a.max[0] >= b.min[0]
    && a.min[1] <= b.max[1] && a.max[1] >= b.min[1]
    && a.min[2] <= b.max[2] && a.max[2] >= b.min[2]
}

/** The box round everything drawn. */
export function unionBox(samples: readonly MemberSample[]): WorldBox | null {
  let min: [number, number, number] | null = null
  let max: [number, number, number] | null = null
  for (const s of samples) {
    if (!finite(s.box)) continue
    if (!min || !max) { min = [...s.box.min]; max = [...s.box.max]; continue }
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], s.box.min[i])
      max[i] = Math.max(max[i], s.box.max[i])
    }
  }
  return min && max ? { min, max } : null
}

/**
 * What a keynote says: the nameplate up to its first aside. Nameplates carry
 * the code clause and the detail after a comma or a bracket
 * ('1/2" anchor bolt, 100 mm into the concrete …'); the list at the edge needs
 * the part, and the full text stays on the part's own title.
 */
export function keynoteText(info: string): string {
  let t = info.split(/,\s|\s\(/)[0].trim()
  if (t.length > 34) t = t.slice(0, 33).trimEnd() + '…'
  return t
}

/**
 * THE KEYNOTES OF A DETAIL: every different part inside the box, once each,
 * numbered from the top down the way a wall section reads, the number sitting
 * on the part itself (the middle of where it meets the box).
 */
export function keynotesIn(box: WorldBox, samples: readonly MemberSample[], max = MAX_KEYNOTES): Keynote[] {
  const c = centre(box)
  const best = new Map<string, { full: string; at: [number, number, number]; d: number }>()
  for (const s of samples) {
    if (!finite(s.box) || !overlaps(s.box, box)) continue
    const text = keynoteText(s.info)
    if (!text) continue
    // Where the part meets the box: the middle of the overlap.
    const at: [number, number, number] = [0, 1, 2].map((i) =>
      (Math.max(s.box.min[i], box.min[i]) + Math.min(s.box.max[i], box.max[i])) / 2) as [number, number, number]
    const d = Math.hypot(at[0] - c[0], at[1] - c[1], at[2] - c[2])
    const had = best.get(text)
    if (!had || d < had.d) best.set(text, { full: s.info, at, d })
  }
  return [...best.entries()]
    // Nearest the middle first, so a crowded box keeps what it is a detail of.
    .sort((a, b) => a[1].d - b[1].d)
    .slice(0, max)
    // Then top to bottom, as you would read it off the sheet.
    .sort((a, b) => b[1].at[1] - a[1].at[1] || a[0].localeCompare(b[0]))
    .map(([text, v], i) => ({ n: i + 1, text, full: v.full, at: v.at }))
}

/** The keynotes along a section: what the cut passes through, top to bottom. */
export function keynotesOnSection(
  plane: readonly [number, number, number, number],
  samples: readonly MemberSample[],
  focus: readonly [number, number, number] | null = null,
  max = MAX_KEYNOTES,
): Keynote[] {
  const [nx, ny, nz, k] = plane
  const slab = 0.12
  const hits = new Map<string, { full: string; at: [number, number, number]; d: number }>()
  for (const s of samples) {
    if (!finite(s.box)) continue
    // The box straddles the plane (or sits within a hand's width of it).
    let lo = Infinity, hi = -Infinity
    for (const x of [s.box.min[0], s.box.max[0]]) for (const y of [s.box.min[1], s.box.max[1]]) for (const z of [s.box.min[2], s.box.max[2]]) {
      const v = nx * x + ny * y + nz * z + k
      lo = Math.min(lo, v); hi = Math.max(hi, v)
    }
    if (lo > slab || hi < -slab) continue
    const text = keynoteText(s.info)
    if (!text) continue
    const c = centre(s.box)
    const off = nx * c[0] + ny * c[1] + nz * c[2] + k
    const at: [number, number, number] = [c[0] - nx * off, c[1] - ny * off, c[2] - nz * off]
    // Of each part, the one nearest the middle of the cut, so the numbers sit
    // across the section instead of piling up on the end wall.
    const d = focus ? Math.hypot(at[0] - focus[0], at[2] - focus[2]) : 0
    const had = hits.get(text)
    if (!had || d < had.d) hits.set(text, { full: s.info, at, d })
  }
  return [...hits.entries()]
    .sort((a, b) => a[1].d - b[1].d)
    .slice(0, max)
    .sort((a, b) => b[1].at[1] - a[1].at[1])
    .slice(0, max)
    .map(([text, v], i) => ({ n: i + 1, text, full: v.full, at: v.at }))
}

const isRafter = (s: MemberSample) => s.layer === 'roof' && /rafter|truss/i.test(s.info)

/** Round to a centimetre for grouping "the same condition". */
const cm = (m: number) => Math.round(m * 100)

export interface Found { kind: DetailKind; title: string; key: string; at: [number, number, number]; box: WorldBox; count: number; typical?: boolean }

/** How many of a condition are counted once (anchor bolts come in pairs). */
function countOf(kind: DetailKind, n: number): number {
  return kind === 'header' || kind === 'party' ? n : 1
}

/**
 * ONE BUBBLE PER CONDITION, PUT WHERE IT IS CLEAR OF THE OTHERS: each group
 * takes the instance furthest from the bubbles already placed (the first group
 * its first instance), so the same house lays its bubbles out the same way and
 * they spread over it instead of stacking on one corner.
 */
export function spreadOut(groups: Array<Array<Omit<Found, 'count'>>>): Found[] {
  const placed: Found[] = []
  for (const g of groups) {
    if (!g.length) continue
    let best = g[0], bestD = -1
    if (placed.length) {
      for (const f of g) {
        const d = Math.min(...placed.map((p) => Math.hypot(p.at[0] - f.at[0], p.at[2] - f.at[2])))
        if (d > bestD + 1e-6) { best = f; bestD = d }
      }
    }
    placed.push({ ...best, count: countOf(best.kind, g.length), typical: g.length > 1 })
  }
  return placed
}

/**
 * THE CALLOUTS A SET WOULD HAVE, off the model as drawn.
 *
 * One bubble per different condition, on its first instance; the rest are
 * counted into it (TYP.). Headers group by what the header is, rims by what
 * the rim is, and so on, so a house with two header sizes gets two header
 * details.
 */
export function autoCallouts(samples: readonly MemberSample[], partyWallSpots: ReadonlyArray<[number, number, number]> = []): Callout[] {
  // Every instance of every condition first; which instance gets the bubble
  // is settled after (spreadOut), so bubbles land apart instead of all on the
  // first corner the sort reaches.
  const groups = new Map<string, Array<Omit<Found, 'count'>>>()
  const order: string[] = []
  const add = (f: Omit<Found, 'count'>) => {
    const g = groups.get(f.key)
    if (g) { g.push(f); return }
    groups.set(f.key, [f]); order.push(f.key)
  }
  // Left to right, front to back, bottom to top: the same model numbers the same way.
  const sorted = [...samples].filter((s) => finite(s.box)).sort((a, b) =>
    cm(a.box.min[1]) - cm(b.box.min[1]) || cm(a.box.min[0]) - cm(b.box.min[0]) || cm(a.box.min[2]) - cm(b.box.min[2]))

  // HEADERS. The box takes in the kings and jacks either side, the short studs
  // over it and the plates above.
  for (const s of sorted) {
    if (s.role !== 'header') continue
    const c = centre(s.box)
    const box: WorldBox = {
      min: [s.box.min[0] - 0.3, s.box.min[1] - 0.45, s.box.min[2] - 0.3],
      max: [s.box.max[0] + 0.3, s.box.max[1] + 0.35, s.box.max[2] + 0.3],
    }
    const span = Math.max(s.box.max[0] - s.box.min[0], s.box.max[2] - s.box.min[2])
    // The same header over a wide and a narrow opening is still the same detail,
    // but a bigger one reads as its own: group by member and by span to the foot.
    const short = keynoteText(s.info), ft = Math.max(1, Math.round(span / 0.3048))
    add({ kind: 'header', title: /header/i.test(short) ? `${short} over ${ft} ft` : `Header · ${short} · ${ft} ft`, key: `header:${s.info}:${Math.round(span / 0.3048)}`, at: [c[0], s.box.max[1] + 0.45, c[2]], box })
  }

  // SILL ON THE FOUNDATION: at the anchor bolts where there are some, else
  // along the lowest bottom plates.
  const bolts = sorted.filter((s) => /anchor bolt/i.test(s.info))
  const lowY = Math.min(...sorted.filter((s) => s.role === 'bottom plate' || s.role === 'track').map((s) => s.box.min[1]))
  const sills = bolts.length ? bolts : sorted.filter((s) => (s.role === 'bottom plate' || s.role === 'track') && s.box.min[1] <= lowY + 0.05)
  for (const sl of sills) {
    const c = centre(sl.box)
    add({ kind: 'sill', title: 'Sill on the foundation', key: 'sill', at: [c[0], c[1] + 0.7, c[2]], box: spotBox(c, 0.5, 0.45, 0.55) })
  }

  // FLOOR TO WALL at the rim, one per different rim.
  for (const s of sorted) {
    if (!/^rim joist/i.test(s.info)) continue
    const c = centre(s.box)
    const long = s.box.max[0] - s.box.min[0] > s.box.max[2] - s.box.min[2]
    // The middle of the rim's length, not its end: a corner is its own detail.
    const at: [number, number, number] = long ? [c[0], c[1], s.box.min[2]] : [s.box.min[0], c[1], c[2]]
    add({ kind: 'rim', title: `Floor to wall · ${keynoteText(s.info)}`, key: `rim:${s.info}`, at: [at[0], at[1] + 0.8, at[2]], box: spotBox([c[0], c[1], c[2]], 0.5, 0.5, 0.6) })
  }

  // TOP PLATE UNDER THE CEILING, where the ceiling or the roof lands on it.
  for (const t of sorted) {
    if (t.role !== 'top plate' && t.role !== 'cap plate') continue
    const c = centre(t.box)
    add({ kind: 'top', title: 'Top plate and ceiling', key: 'top', at: [c[0], c[1] + 0.7, c[2]], box: spotBox(c, 0.5, 0.5, 0.45) })
  }

  // THE EAVE: the low end of a rafter or truss, the end further from the
  // middle of the building, where it sits on the wall and runs out past it.
  const all = unionBox(sorted)
  const rafters = sorted.filter(isRafter)
  if (all && rafters.length) {
    const mid = centre(all)
    const low = rafters.reduce((a, b) => (b.box.min[1] < a.box.min[1] ? b : a))
    const long = low.box.max[0] - low.box.min[0] > low.box.max[2] - low.box.min[2]
    const lc = centre(low.box)
    const end: [number, number, number] = long
      ? [Math.abs(low.box.min[0] - mid[0]) > Math.abs(low.box.max[0] - mid[0]) ? low.box.min[0] : low.box.max[0], low.box.min[1], lc[2]]
      : [lc[0], low.box.min[1], Math.abs(low.box.min[2] - mid[2]) > Math.abs(low.box.max[2] - mid[2]) ? low.box.min[2] : low.box.max[2]]
    // In from the tip to where the rafter sits on the wall.
    const inward: [number, number, number] = [
      end[0] + Math.sign(mid[0] - end[0]) * (long ? 0.35 : 0),
      end[1] + 0.1,
      end[2] + Math.sign(mid[2] - end[2]) * (long ? 0 : 0.35),
    ]
    add({ kind: 'eave', title: 'Eave', key: 'eave', at: [inward[0], inward[1] + 0.9, inward[2]], box: spotBox(inward, 0.6, 0.55, 0.55) })
  }

  // PARTY WALLS, where the rated wall meets the floor.
  for (const p of partyWallSpots) {
    add({ kind: 'party', title: 'Party wall at the floor', key: 'party', at: [p[0], p[1] + 0.9, p[2]], box: spotBox(p, 0.5, 0.55, 0.5) })
  }

  const found = spreadOut(order.map((k) => groups.get(k)!))

  return found.map((f, i) => ({
    id: `detail:${f.key}`,
    kind: f.kind,
    mark: String(i + 1),
    sheet: sheetFor(i + 1),
    title: f.title,
    count: f.count,
    typical: !!f.typical,
    at: f.at,
    box: f.box,
  }))
}

/**
 * SECTIONS A AND B through the middle of the building. A is the cross section,
 * cut across the long way so it shows the short span (the joists and the roof
 * in profile); B is the long section. Each keeps the half beyond the cut, so
 * what you see is the cut face and everything behind it, the way a building
 * section is drawn.
 */
export function autoSections(samples: readonly MemberSample[]): Callout[] {
  const b = unionBox(samples.filter((s) => s.layer !== 'grade'))
  if (!b) return []
  const [cx, , cz] = centre(b)
  const w = b.max[0] - b.min[0], d = b.max[2] - b.min[2]
  const out = 0.9
  const y0 = Math.max(b.min[1], 0) + 0.02
  // A little above the cut, the way you would stand back from a cut wall.
  const up = 0.38
  const norm = (v: [number, number, number]): [number, number, number] => {
    const l = Math.hypot(...v) || 1
    return [v[0] / l, v[1] / l, v[2] / l]
  }
  // Cut at x = cx, keep x <= cx, look from +x.
  const xCut = (mark: string): Callout => ({
    id: `section:${mark}`, kind: 'section', mark, sheet: 'S1', title: `Section ${mark}`, count: 1, typical: false,
    at: [cx, y0, b.max[2] + out],
    box: { min: [b.min[0], b.min[1], b.min[2]], max: [cx, b.max[1], b.max[2]] },
    section: {
      plane: [-1, 0, 0, cx], end: [cx, y0, b.min[2] - out], dir: norm([1, up, 0]),
      frame: { min: [cx - 0.6, b.min[1], b.min[2]], max: [cx, b.max[1], b.max[2]] },
    },
  })
  // Cut at z = cz, keep z <= cz, look from +z.
  const zCut = (mark: string): Callout => ({
    id: `section:${mark}`, kind: 'section', mark, sheet: 'S1', title: `Section ${mark}`, count: 1, typical: false,
    at: [b.max[0] + out, y0, cz],
    box: { min: [b.min[0], b.min[1], b.min[2]], max: [b.max[0], b.max[1], cz] },
    section: {
      plane: [0, 0, -1, cz], end: [b.min[0] - out, y0, cz], dir: norm([0, up, 1]),
      frame: { min: [b.min[0], b.min[1], cz - 0.6], max: [b.max[0], b.max[1], cz] },
    },
  })
  return w >= d ? [xCut('A'), zCut('B')] : [zCut('A'), xCut('B')]
}

/**
 * WHERE TO STAND to see a box from one side: far enough back along dir that
 * the box fills the view across and up, whatever shape the screen is.
 */
export function frameFrom(
  box: WorldBox, dir: readonly [number, number, number], aspect: number, fovDeg: number, fill = 0.9,
): { position: [number, number, number]; target: [number, number, number] } {
  const t = centre(box)
  const [dx, dy, dz] = dir
  // Right = up × dir (flattened), up' = dir × right.
  let rx = dz, rz = -dx
  const rl = Math.hypot(rx, rz) || 1
  rx /= rl; rz /= rl
  const ux = dy * rz - dz * 0, uy = dz * rx - dx * rz, uz = dx * 0 - dy * rx
  let halfW = 0, halfH = 0, halfD = 0
  for (const x of [box.min[0], box.max[0]]) for (const y of [box.min[1], box.max[1]]) for (const z of [box.min[2], box.max[2]]) {
    const vx = x - t[0], vy = y - t[1], vz = z - t[2]
    halfW = Math.max(halfW, Math.abs(vx * rx + vz * rz))
    halfH = Math.max(halfH, Math.abs(vx * ux + vy * uy + vz * uz))
    halfD = Math.max(halfD, Math.abs(vx * dx + vy * dy + vz * dz))
  }
  const vfov = (fovDeg * Math.PI) / 180
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * Math.max(0.0001, aspect))
  const dist = Math.max(halfW / Math.tan(hfov / 2), halfH / Math.tan(vfov / 2)) / fill + halfD
  return { position: [t[0] + dx * dist, t[1] + dy * dist, t[2] + dz * dist], target: t }
}

/** A detail round any spot the user tapped, numbered after the ones already out. */
export function spotCallout(p: readonly [number, number, number], n: number, samples: readonly MemberSample[]): Callout {
  const box = spotBox(p)
  const first = keynotesIn(box, samples, 1)[0]
  return {
    id: `spot:${n}:${p.map((v) => v.toFixed(2)).join(',')}`,
    kind: 'spot',
    mark: String(n),
    sheet: sheetFor(n),
    title: first ? `At the ${first.text.charAt(0).toLowerCase()}${first.text.slice(1)}` : 'Detail',
    count: 1,
    typical: false,
    at: [p[0], p[1] + 0.7, p[2]],
    box,
  }
}

/** Open a callout: the cut, the keynotes and where the camera stands. */
export function openCallout(c: Callout, samples: readonly MemberSample[]): PrintDetailView {
  const base = { id: c.id, kind: c.kind, mark: c.mark, sheet: c.sheet, title: c.title, count: c.count, typical: c.typical, box: c.box }
  if (c.section) {
    return {
      ...base,
      planes: [c.section.plane],
      view: { dir: c.section.dir, frame: c.section.frame },
      keynotes: keynotesOnSection(c.section.plane, samples, centre(c.section.frame)),
    }
  }
  return { ...base, planes: boxPlanes(c.box), view: null, keynotes: keynotesIn(c.box, samples) }
}
