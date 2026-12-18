/**
 * DESCRIBE IT — A MULTI-FAMILY BUILDING'S MAIN ENTRANCE.
 *
 * Mitchell, 18 Dec 2026: "these multi family's have no entrances or lobbys
 * ... maybe we should offer ... a lobby design tool". Each building already
 * had a front door into a lobby; nothing marked it from outside and nothing
 * in the lobby said what it was. This dresses that door, after the planner
 * has laid the building out, with what a main entrance is built with.
 *
 * Three kinds, picked in the Describe flow (describePlan 'apt-entry'):
 *   vestibule  Outer door, a vestibule, inner doors, then the lobby: the
 *              enter-phone in the vestibule, the mailboxes in the lobby, a
 *              canopy over the door and a walk down to grade.
 *   lobby      The door straight into the lobby: the enter-phone outside it,
 *              the mailboxes, the canopy and the walk.
 *   door       The front door only, as the planner left it.
 *
 * WHERE THE SIZES COME FROM (Claude's research, 18 Dec 2026; Mitchell's own
 * rule: "look it up - let's be correct"):
 *   - Doors in series, as a vestibule's are, at least 1 500 mm apart plus the
 *     width of any door that swings into the space (BCBC 2018 3.8.3.6(12)).
 *     The inner doors swing out, the way you leave (BCBC 3.4.6.12), so one
 *     36" leaf swings in: 1 500 + 914 = 2 414 mm clear, inside to inside.
 *   - An accessible doorway is 850 mm clear at least (BCBC 3.8.3.6(2)): the
 *     lobby's door through to the corridor is a 36" door, not a 30".
 *   - The principal entrance is an accessible one (BCBC 3.8.2.2(1)), and
 *     where an apartment building has an intercom it is there
 *     (BCBC 3.8.2.2(6)). Controls 455 to 1 200 mm off the floor (3.8.3.8(1)(a)).
 *   - BCBC 2024 3.8.2.7(1) asks for power door operators at that entrance,
 *     the inner doors of a vestibule included. BC frames it for public
 *     buildings' common spaces: the label says to check it with the building
 *     official.
 *   - Energy codes ask for a vestibule so both doors are not open at once
 *     (NECB 3.2.2.1(2); ASHRAE 90.1 5.4.3.4, doors at least 7 ft apart).
 *   - Canada Post: a lock-box's doors no higher than 1 700 mm and no lower
 *     than 450 mm.
 *   - A walk steeper than 1 in 20 is a ramp (BCBC 3.8.3.2(2)); the walk
 *     falls 1 in 20 from a level landing at the door to grade, 340 mm below
 *     the floor (the app's grade, frontEntry ENTRY_GRADE_DROP_M).
 * DRAFTING CHOICES, Claude's, not from a code: the vestibule 10' wide, the
 * canopy 14' wide and 8' deep on two steel posts, 3.0 m clear under it, the
 * walk 8' wide, and the mailbox bank's width (a column a 6 suites).
 *
 * Plan coordinates are the planner's: mm, the outside top-left at the origin.
 */
import type { PlanOpening, PlanRoom } from './housePlan'
import type { AptFixture, AptWall } from './apartmentPlan'
import { FRAMED_T, HOISTWAY_OUTSIDE_M } from '../elevatorShaft'

const FT = 304.8
const IN = 25.4

/** What is at the main entrance (see above). */
export type AptEntry = 'vestibule' | 'lobby' | 'door'
/** Which wall the main entrance is in on a straight building: the long front, or the west end. */
export type AptEntryWall = 'front' | 'end'

export function aptEntryOf(v?: string): AptEntry {
  return v === 'lobby' || v === 'door' ? v : 'vestibule'
}

export function entryText(e?: AptEntry): string {
  switch (e) {
    case 'lobby': return 'Lobby, door straight in'
    case 'door': return 'Front door only'
    default: return 'Vestibule and lobby'
  }
}

export function entryWallText(w?: AptEntryWall): string {
  return w === 'end' ? 'Main entrance on the west end' : 'Main entrance on the front'
}

/** The inner leaf that swings into the vestibule: one of a 72" pair. */
export const VEST_LEAF_MM = 36 * IN
/** Clear inside a vestibule, door to door (BCBC 3.8.3.6(12)). */
export const VEST_MIN_CLEAR_MM = 1500 + VEST_LEAF_MM
export const ENTRY = {
  /** Vestibule, centreline of the outside wall to the centreline of its inner wall. */
  vestDepthMm: 9 * FT,
  vestWidthMm: 10 * FT,
  innerDoor: { w: 72 * IN, h: 84 * IN },
  canopyWMm: 14 * FT,
  canopyDMm: 8 * FT,
  /** Clear under the canopy. */
  canopyClearMm: 3000,
  /** The canopy's steel and its roof, deep. */
  canopyThickMm: 300,
  walkWMm: 8 * FT,
  /** A level landing outside the door, before the walk falls. */
  landingMm: 1500,
  /** Floor to grade at the door (frontEntry ENTRY_GRADE_DROP_M). */
  gradeDropMm: 340,
  /** 1 in 20: steeper is a ramp (BCBC 3.8.3.2(2)). */
  walkSlope: 20,
  /** Mailbox doors 450 to 1 700 mm off the floor (Canada Post). */
  mailBottomMm: 450,
  mailTopMm: 1700,
  mailColumnWMm: 300,
  mailPerColumn: 6,
  mailDMm: 400,
  phone: { w: 250, d: 60, h: 300 },
}

/** The walk's run, door to grade: the landing, then 1 in 20. */
export function walkRunMm(): number {
  return ENTRY.landingMm + ENTRY.gradeDropMm * ENTRY.walkSlope
}

/** A part of the canopy and walk, in the object's own frame: the wall at -Z, the street at +Z, y up from the floor. */
export interface CanopyPart {
  kind: 'landing' | 'walk' | 'post' | 'canopy' | 'fascia'
  size: [number, number, number]
  pos: [number, number, number]
  rotX?: number
}

/**
 * The canopy and walk as boxes, metres, for an object w wide, d deep, h tall
 * (h to the top of the canopy). The walk is drawn below the floor too: it
 * falls to grade.
 */
export function canopyParts(w: number, d: number, h: number): CanopyPart[] {
  const back = -d / 2
  const slab = 0.15
  const walkW = Math.min(w, ENTRY.walkWMm / 1000)
  const land = Math.min(d, ENTRY.landingMm / 1000)
  const drop = ENTRY.gradeDropMm / 1000
  const run = Math.max(0.1, d - land)
  const len = Math.hypot(run, drop)
  const canopyD = Math.min(d, ENTRY.canopyDMm / 1000)
  const thick = ENTRY.canopyThickMm / 1000
  const under = h - thick
  const post = 0.152
  const px = w / 2 - 0.3
  const pz = back + canopyD - 0.3
  return [
    { kind: 'landing', size: [walkW, slab, land], pos: [0, -slab / 2, back + land / 2] },
    { kind: 'walk', size: [walkW, slab, len], pos: [0, -drop / 2 - slab / 2, back + land + run / 2], rotX: Math.atan2(drop, run) },
    { kind: 'post', size: [post, under + drop, post], pos: [-px, (under - drop) / 2, pz] },
    { kind: 'post', size: [post, under + drop, post], pos: [px, (under - drop) / 2, pz] },
    { kind: 'canopy', size: [w, thick * 0.4, canopyD], pos: [0, h - thick * 0.2, back + canopyD / 2] },
    { kind: 'fascia', size: [w, thick, 0.1], pos: [0, under + thick / 2, back + canopyD - 0.05] },
  ]
}

interface Built {
  walls: AptWall[]
  openings: PlanOpening[]
  rooms: PlanRoom[]
  fixtures?: AptFixture[]
  totalSuites: number
  summary: string[]
  ground?: string
}

const inRect = (r: PlanRoom, x: number, y: number, m = 1) =>
  x >= Math.min(r.x1, r.x2) - m && x <= Math.max(r.x1, r.x2) + m && y >= Math.min(r.y1, r.y2) - m && y <= Math.max(r.y1, r.y2) + m

/**
 * Dress the building's main entrance: the door labelled "Front entrance",
 * into the room called Lobby on its level. Nothing changes when there is no
 * such door or lobby, or the entry is the door only. Returns the layout it was given.
 */
export function dressMainEntry<T extends Built>(built: T, entry: AptEntry, shellHalfMm: number): T {
  const plan: Built = built
  if (entry === 'door') return built
  const front = plan.openings.find((o) => o.type === 'door' && /^Front entrance/.test(o.label))
  if (!front) return built
  const lv = front.level
  const lobby = plan.rooms.find((r) => r.level === lv && r.name === 'Lobby' && inRect(r, front.x, front.y))
  if (!lobby) return built
  const fixtures = plan.fixtures ?? (plan.fixtures = [])
  // The way out, square to the wall, from the side the door swings to.
  const t = front.along === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 }
  const sw = front.swingInto ?? (front.along === 'x' ? { x: front.x, y: front.y - 1000 } : { x: front.x - 1000, y: front.y })
  const sgn = front.along === 'x' ? Math.sign(sw.y - front.y) || -1 : Math.sign(sw.x - front.x) || -1
  const out = front.along === 'x' ? { x: 0, y: sgn } : { x: sgn, y: 0 }
  const n = { x: -out.x, y: -out.y }
  const at = (u: number, v: number) => ({ x: front.x + t.x * u + n.x * v, y: front.y + t.y * u + n.y * v })
  // The lobby in the door's frame: u along the wall, v in from it.
  const us = [lobby.x1, lobby.x2].map((x, i) => (t.x ? x : [lobby.y1, lobby.y2][i]) - (t.x ? front.x : front.y))
  const uMin = Math.min(...us), uMax = Math.max(...us)
  const vs = n.x ? [lobby.x1, lobby.x2].map((x) => (x - front.x) * n.x) : [lobby.y1, lobby.y2].map((y) => (y - front.y) * n.y)
  const vFar = Math.max(...vs)
  const notes: string[] = []

  // THE VESTIBULE: two side walls and the inner wall across, its double door
  // swinging out into the vestibule. Only where it fits with room to turn in
  // the lobby behind it (1 500 mm).
  const VD = ENTRY.vestDepthMm, VW = ENTRY.vestWidthMm
  const vest = entry === 'vestibule' && vFar >= VD + 1500 && uMin <= -VW / 2 - shellHalfMm && uMax >= VW / 2 + shellHalfMm
  if (vest) {
    // In steel stud at grade over a podium or with a steel ground floor, like the walls round it.
    const steel = lv === 0 && (plan.ground === 'concrete' || plan.walls.some((w) => w.level === 0 && w.steel))
    const a = at(-VW / 2, 0), b = at(-VW / 2, VD), c = at(VW / 2, VD), d = at(VW / 2, 0)
    plan.walls.push(...[
      { x1: a.x, y1: a.y, x2: b.x, y2: b.y, level: lv, kind: 'partition' as const },
      { x1: b.x, y1: b.y, x2: c.x, y2: c.y, level: lv, kind: 'partition' as const },
      { x1: c.x, y1: c.y, x2: d.x, y2: d.y, level: lv, kind: 'partition' as const },
    ].map((w) => (steel ? { ...w, steel: true } : w)))
    const r1 = at(-VW / 2, 0), r2 = at(VW / 2, VD)
    plan.rooms.push({ name: 'Vestibule', level: lv, x1: Math.min(r1.x, r2.x), y1: Math.min(r1.y, r2.y), x2: Math.max(r1.x, r2.x), y2: Math.max(r1.y, r2.y) })
    const di = at(0, VD), into = at(0, VD / 2)
    plan.openings.push({
      type: 'door', subtype: 'Hinged Double', label: 'Vestibule inner doors (power operator, BCBC 3.8.2.7: check with the building official)',
      x: di.x, y: di.y, along: front.along, widthMm: ENTRY.innerDoor.w, heightMm: ENTRY.innerDoor.h, level: lv, swingInto: into,
    })
    // The enter-phone on the vestibule's side wall, facing across it.
    const ph = at(-VW / 2 + 60, VD / 2)
    fixtures.push({ type: 'enter-phone', label: 'Enter-phone (in the vestibule)', x: ph.x, y: ph.y, faceX: t.x, faceY: t.y, wMm: ENTRY.phone.w, dMm: ENTRY.phone.d, hMm: ENTRY.phone.h, level: lv, suite: 'Vestibule' })
    notes.push(`a vestibule ${Math.round(VW / FT)}' x ${Math.round(VD / FT)}' (doors in series, BCBC 3.8.3.6(12)) with the enter-phone`)
  } else {
    // No vestibule: the enter-phone outside, beside the door.
    const ph = at(front.widthMm / 2 + 450, -shellHalfMm - 60)
    fixtures.push({ type: 'enter-phone', label: 'Enter-phone (outside the front door)', x: ph.x, y: ph.y, faceX: out.x, faceY: out.y, wMm: ENTRY.phone.w, dMm: ENTRY.phone.d, hMm: ENTRY.phone.h, level: lv, suite: 'Lobby' })
    if (entry === 'vestibule') notes.push('no room for a vestibule in this lobby, so the door goes straight in')
  }

  // THE MAILBOXES: a front-loading bank on the lobby's far wall, or failing
  // that one of its side walls past the vestibule, its doors 450 to 1 700 mm
  // off the floor (Canada Post). Clear of the doors in that wall, and with
  // 1 200 mm to stand in front of it that keeps off the elevator's shaft and
  // the 1 500 mm landing in front of its door, and off the vestibule.
  const cols = Math.max(1, Math.ceil((plan.totalSuites + 2) / ENTRY.mailPerColumn))
  const room = uMax - uMin - 2 * shellHalfMm - 600
  const mw = Math.min(cols * ENTRY.mailColumnWMm, Math.max(ENTRY.mailColumnWMm, room))
  const MD = ENTRY.mailDMm, STAND = 1200
  type Box = { x1: number; y1: number; x2: number; y2: number }
  const box = (p: { x: number; y: number }, q: { x: number; y: number }): Box =>
    ({ x1: Math.min(p.x, q.x), y1: Math.min(p.y, q.y), x2: Math.max(p.x, q.x), y2: Math.max(p.y, q.y) })
  const hits = (a: Box, b: Box) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1
  const keepOut: Box[] = []
  const hw = (HOISTWAY_OUTSIDE_M.w * 1000) / 2 + FRAMED_T * 1000, hd = (HOISTWAY_OUTSIDE_M.d * 1000) / 2 + FRAMED_T * 1000
  for (const e of plan.openings.filter((o) => o.level === lv && o.type === 'elevator')) {
    const shaft = { x1: e.x - hw, y1: e.y - hd, x2: e.x + hw, y2: e.y + hd }
    keepOut.push(shaft)
    if (e.faceTo) {
      // The landing: the door's width, 1 500 mm out from the shaft's face.
      const fx = e.faceTo.x - e.x, fy = e.faceTo.y - e.y
      const ux = Math.abs(fx) > Math.abs(fy) ? Math.sign(fx) : 0, dy = ux ? 0 : Math.sign(fy) || 1
      const lw = e.widthMm / 2
      keepOut.push(ux
        ? box({ x: e.x + ux * hw, y: e.y - lw }, { x: e.x + ux * (hw + 1500), y: e.y + lw })
        : box({ x: e.x - lw, y: e.y + dy * hd }, { x: e.x + lw, y: e.y + dy * (hd + 1500) }))
    }
  }
  const vestRoom = plan.rooms.find((r) => r.level === lv && r.name === 'Vestibule')
  if (vestRoom) keepOut.push(box({ x: vestRoom.x1 - 300, y: vestRoom.y1 - 300 }, { x: vestRoom.x2 + 300, y: vestRoom.y2 + 300 }))
  const doorsHere = plan.openings.filter((o) => o.level === lv && o.type === 'door').map((o) => ({
    u: t.x ? o.x - front.x : o.y - front.y,
    v: n.x ? (o.x - front.x) * n.x : (o.y - front.y) * n.y,
    w: o.widthMm,
  }))
  // A spot on a wall in the door's frame: s runs along that wall, f is the
  // way the bank faces (into the lobby). The bank and the floor in front of it.
  const place = (cu: number, cv: number, su: number, sv: number, fu: number, fv: number) => {
    const back = at(cu - fu * MD / 2 - su * mw / 2, cv - fv * MD / 2 - sv * mw / 2)
    const front2 = at(cu + fu * (MD / 2 + STAND) + su * mw / 2, cv + fv * (MD / 2 + STAND) + sv * mw / 2)
    return box(back, front2)
  }
  const lobbyBox = box({ x: lobby.x1, y: lobby.y1 }, { x: lobby.x2, y: lobby.y2 })
  const inside = (b: Box) => b.x1 >= lobbyBox.x1 + shellHalfMm - 1 && b.x2 <= lobbyBox.x2 - shellHalfMm + 1
    && b.y1 >= lobbyBox.y1 + shellHalfMm - 1 && b.y2 <= lobbyBox.y2 - shellHalfMm + 1
  const clear = (b: Box) => inside(b) && keepOut.every((k) => !hits(b, k))
  type Spot = { u: number; v: number; fu: number; fv: number }
  const spots: Spot[] = []
  const steps: number[] = []
  for (let k = 0; k <= 80; k++) steps.push(k * 300, -k * 300)
  // 1. The far wall, facing back at the door, nearest the door's line first.
  for (const du of steps) {
    const cv = vFar - 100 - MD / 2
    if (doorsHere.some((o) => Math.abs(o.v - vFar) < 200 && Math.abs(o.u - du) < o.w / 2 + mw / 2 + 300)) continue
    if (clear(place(du, cv, 1, 0, 0, -1))) { spots.push({ u: du, v: cv, fu: 0, fv: -1 }); break }
  }
  // 2. A side wall, nearest the door first.
  if (!spots.length) {
    for (let v = (vest ? VD : 0) + 300 + mw / 2; v <= vFar - 300 - mw / 2 && !spots.length; v += 300) {
      for (const [uw, fu] of [[uMax, -1], [uMin, 1]] as const) {
        const cu = uw + fu * (shellHalfMm + 100 + MD / 2)
        if (doorsHere.some((o) => Math.abs(o.u - uw) < 200 && Math.abs(o.v - v) < o.w / 2 + mw / 2 + 300)) continue
        if (clear(place(cu, v, 0, 1, fu, 0))) { spots.push({ u: cu, v, fu, fv: 0 }); break }
      }
    }
  }
  const spot = spots[0]
  if (spot) {
    const m = at(spot.u, spot.v)
    const face = { x: t.x * spot.fu + n.x * spot.fv, y: t.y * spot.fu + n.y * spot.fv }
    fixtures.push({ type: 'mailbox-bank', label: `Mailboxes (${cols * ENTRY.mailPerColumn} compartments, Canada Post lock-box)`, x: m.x, y: m.y, faceX: face.x, faceY: face.y, wMm: mw, dMm: MD, hMm: ENTRY.mailTopMm - ENTRY.mailBottomMm, level: lv, suite: 'Lobby' })
    notes.push('the mailboxes in the lobby')
  }

  // THE CANOPY AND THE WALK, outside the door: an object of its own, so it
  // moves and turns like one.
  const run = walkRunMm()
  const c = at(0, -shellHalfMm - run / 2)
  fixtures.push({
    type: 'entry-canopy', label: 'Entry canopy and walk (1 in 20 to grade)', x: c.x, y: c.y, faceX: out.x, faceY: out.y,
    wMm: ENTRY.canopyWMm, dMm: run, hMm: ENTRY.canopyClearMm + ENTRY.canopyThickMm, level: lv, suite: '',
  })
  notes.push(`a canopy over the door and a walk falling 1 in 20 to grade`)
  plan.summary.push(`Main entrance: ${notes.join(', ')}`.replace(/, ([^,]*)$/, ' and $1'))
  return built
}
