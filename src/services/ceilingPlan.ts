/**
 * THE CEILING, AS A STEP.
 *
 * Lights went into ceilings that did not exist: the only ceiling was a hidden
 * "floor type", so most models had none, and nothing said so until the review.
 * This works out the ceiling a framer would build over what is standing:
 *
 *   - Under a floor above, the floor joists ARE the ceiling: board only.
 *   - Under the roof, its own joists, or the truss bottom chords if the roof is
 *     trusses: board only.
 *   - Joists span the SHORT way, from bearing wall to bearing wall. An inside
 *     wall that runs the long way across most of the room (a hall wall) is a
 *     bearing line, so the span is the widest gap between bearing lines, not
 *     the width of the house.
 *   - The member is the one chosen in the settings, or, on Auto, the lightest
 *     sawn member that spans it. A member that does not reach is reported, not
 *     quietly built: the user picks a deeper one or adds a bearing wall.
 *
 * Pure: plan pixels in, ceiling areas and a plain report out.
 */
import { levelLabel, type LevelNaming } from '../data/traceLayers'
import type { ParsedWall, TracedLine } from '../types'
import {
  autoCeilingMember, ceilingMember, spacingOf,
  type CeilingMember, type CeilingMemberSetting, type CeilingSpacing,
} from '../data/ceilingMembers'

const MM_PER_FT = 304.8

/** Element types that are a ceiling (see traceLayers.CEILING_TYPES). */
export const CEILING_JOISTS = 'Ceiling joists'
export const CEILING_BOARD = 'Ceiling board'

export interface CeilingSettings {
  member: CeilingMemberSetting
  spacingIn: CeilingSpacing
}

export interface CeilingReport {
  level: number
  /** The ceiling's size, feet, so two on one storey can be told apart. */
  widthFt: number
  depthFt: number
  /** Board only under a floor above, or on trusses. */
  boardOnly: boolean
  member: CeilingMember
  spacingIn: CeilingSpacing
  /** Widest clear span between bearing lines, feet. 0 for board only. */
  spanFt: number
  /** What the member reaches at this spacing, feet. Null for board only. */
  maxSpanFt: number | null
  /** False when the member does not reach the span. */
  ok: boolean
}

export interface CeilingPlan {
  areas: TracedLine[]
  reports: CeilingReport[]
}

interface Rect { x1: number; y1: number; x2: number; y2: number }

const norm = (r: Rect): Rect => ({
  x1: Math.min(r.x1, r.x2), y1: Math.min(r.y1, r.y2),
  x2: Math.max(r.x1, r.x2), y2: Math.max(r.y1, r.y2),
})
const area = (r: Rect) => Math.max(0, r.x2 - r.x1) * Math.max(0, r.y2 - r.y1)
const overlap = (a: Rect, b: Rect) => area({
  x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1),
  x2: Math.min(a.x2, b.x2), y2: Math.min(a.y2, b.y2),
})

/**
 * A floor laid as a squared shape (an L, a T, a U) as rectangles, so its
 * ceiling stops where the building turns the corner instead of roofing the
 * yard inside it. A plain box, or a shape drawn at an angle, is null: it keeps
 * the one rectangle it always had.
 */
export function squaredShapeRects(f: TracedLine): Rect[] | null {
  if (!f.shape || f.shape.length < 4) return null
  const pts = f.shape.map(([fx, fy]) => ({ x: f.x1 + fx * (f.x2 - f.x1), y: f.y1 + fy * (f.y2 - f.y1) }))
  const EPS = 1e-6
  const squared = pts.every((a, i) => {
    const b = pts[(i + 1) % pts.length]
    return Math.abs(a.x - b.x) < EPS || Math.abs(a.y - b.y) < EPS
  })
  if (!squared) return null
  const uniq = (v: number[]) => [...new Set(v.map((n) => Math.round(n * 1e6) / 1e6))].sort((a, b) => a - b)
  const xs = uniq(pts.map((q) => q.x)), ys = uniq(pts.map((q) => q.y))
  const inside = (x: number, y: number) => {
    let k = false
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j]
      if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) k = !k
    }
    return k
  }
  // Each band between two y lines, as runs of cells inside; a run the same
  // width as the one above it carries on down as one rectangle.
  const out: Rect[] = []
  let open: Rect[] = []
  for (let j = 0; j + 1 < ys.length; j++) {
    const cy = (ys[j] + ys[j + 1]) / 2
    const runs: Array<[number, number]> = []
    for (let i = 0; i + 1 < xs.length; i++) {
      if (!inside((xs[i] + xs[i + 1]) / 2, cy)) continue
      const last = runs[runs.length - 1]
      if (last && last[1] === xs[i]) last[1] = xs[i + 1]
      else runs.push([xs[i], xs[i + 1]])
    }
    const next: Rect[] = []
    for (const [x1, x2] of runs) {
      const carry = open.find((r) => r.x1 === x1 && r.x2 === x2)
      if (carry) { carry.y2 = ys[j + 1]; next.push(carry) } else next.push({ x1, y1: ys[j], x2, y2: ys[j + 1] })
    }
    for (const r of open) if (!next.includes(r)) out.push(r)
    open = next
  }
  out.push(...open)
  return out.length > 1 ? out : null
}

/**
 * The widest clear span across a room, in plan pixels. Joists run the short
 * way; inside walls running the long way across at least 40% of the room are
 * bearing lines that break the span.
 */
export function clearSpanPx(rect: Rect, walls: readonly ParsedWall[]): number {
  const lines = bearingLinesPx(rect, walls)
  let widest = 0
  for (let i = 1; i < lines.length; i++) widest = Math.max(widest, lines[i] - lines[i - 1])
  return widest
}

/**
 * Where the joists bear, across the span: both outside edges and every inside
 * bearing line between, sorted. The joists break over each one.
 */
export function bearingLinesPx(rect: Rect, walls: readonly ParsedWall[]): number[] {
  const r = norm(rect)
  const w = r.x2 - r.x1, d = r.y2 - r.y1
  // Joists span along the short side, so bearing lines run along the long side.
  const spanAlongY = d <= w
  const lo = spanAlongY ? r.y1 : r.x1
  const hi = spanAlongY ? r.y2 : r.x2
  const longLen = spanAlongY ? w : d
  const lines: number[] = [lo, hi]
  for (const wall of walls) {
    if ((wall.wallRole ?? '').includes('non-bearing')) continue
    const horiz = Math.abs(wall.y2 - wall.y1) < Math.abs(wall.x2 - wall.x1)
    if (horiz !== spanAlongY) continue
    const at = spanAlongY ? (wall.y1 + wall.y2) / 2 : (wall.x1 + wall.x2) / 2
    if (at <= lo + 1 || at >= hi - 1) continue
    const a = spanAlongY ? Math.min(wall.x1, wall.x2) : Math.min(wall.y1, wall.y2)
    const b = spanAlongY ? Math.max(wall.x1, wall.x2) : Math.max(wall.y1, wall.y2)
    const inside = Math.min(b, spanAlongY ? r.x2 : r.y2) - Math.max(a, spanAlongY ? r.x1 : r.y1)
    if (inside >= longLen * 0.4) lines.push(at)
  }
  return lines.sort((p, q) => p - q)
}

/** The member for a framed ceiling of this span, from the setting. */
export function resolveCeilingMember(setting: CeilingMemberSetting, spanFt: number, spacing: CeilingSpacing, roofIsTruss: boolean): CeilingMember {
  if (setting === 'auto') {
    if (roofIsTruss) return ceilingMember('truss')
    // Nothing sawn reaches: the deepest sawn member, reported as short.
    return autoCeilingMember(spanFt, spacing) ?? ceilingMember('2x12')
  }
  return ceilingMember(setting)
}

export interface PlanCeilingsInput {
  /** Every floor area (structural and ceiling). */
  floors: readonly TracedLine[]
  walls: readonly ParsedWall[]
  mmPerPx: number
  settings: CeilingSettings
  roofIsTruss: boolean
  makeId: (i: number) => string
}

/**
 * The ceilings to put on: one per structural floor area (or, with no floors,
 * one per storey over its walls), each either board under the floor above or
 * its own framing under the roof.
 */
export function planCeilings(input: PlanCeilingsInput): CeilingPlan {
  const { walls, mmPerPx, settings } = input
  const structural = input.floors.filter((f) => f.elementType !== CEILING_JOISTS && f.elementType !== CEILING_BOARD)
  let rooms: Array<Rect & { level: number }> = structural.flatMap((f) =>
    (squaredShapeRects(f) ?? [norm(f)]).map((r) => ({ ...norm(r), level: f.level ?? 0 })))
  if (rooms.length === 0) {
    // No floor laid yet: the box round each storey's walls.
    const levels = [...new Set(walls.map((w) => w.level ?? 0))]
    rooms = levels.flatMap((level) => {
      const here = walls.filter((w) => (w.level ?? 0) === level)
      if (here.length < 3) return []
      const xs = here.flatMap((w) => [w.x1, w.x2]), ys = here.flatMap((w) => [w.y1, w.y2])
      return [{ x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys), level }]
    })
  }

  const areas: TracedLine[] = []
  const reports: CeilingReport[] = []
  rooms.forEach((room, i) => {
    if (area(room) < 1) return
    // A floor above covering most of this one: its joists carry the board.
    const above = rooms.filter((r) => r.level === room.level + 1)
    const covered = above.reduce((n, r) => n + overlap(r, room), 0) >= area(room) * 0.5
    const spacing = settings.spacingIn
    let member: CeilingMember
    let spanFt = 0
    if (covered) {
      member = ceilingMember('board')
    } else {
      const here = walls.filter((w) => (w.level ?? 0) === room.level && w.source === 'user')
      spanFt = (clearSpanPx(room, here) * mmPerPx) / MM_PER_FT
      member = resolveCeilingMember(settings.member, spanFt, spacing, input.roofIsTruss)
    }
    const boardOnly = member.kind === 'board'
    const maxSpanFt = member.maxSpanFt ? member.maxSpanFt[spacing] : null
    areas.push({
      id: input.makeId(i),
      x1: room.x1, y1: room.y1, x2: room.x2, y2: room.y2,
      elementType: boardOnly ? CEILING_BOARD : CEILING_JOISTS,
      size: `${spacing}"`,
      material: member.key,
      level: room.level,
    })
    reports.push({
      level: room.level,
      widthFt: ((room.x2 - room.x1) * mmPerPx) / MM_PER_FT,
      depthFt: ((room.y2 - room.y1) * mmPerPx) / MM_PER_FT,
      boardOnly, member, spacingIn: spacing,
      spanFt: boardOnly ? 0 : spanFt, maxSpanFt,
      ok: boardOnly || maxSpanFt === null || maxSpanFt + 1e-6 >= spanFt,
    })
  })
  return { areas, reports }
}

/** Feet and inches, to the inch: 12'-0". */
export function spanText(ft: number): string {
  const inches = Math.round(ft * 12)
  return `${Math.floor(inches / 12)}'-${inches % 12}"`
}

/** One plain line per ceiling for the Build drawer. */
export function reportLine(r: CeilingReport, naming?: LevelNaming): string {
  const where = `${levelLabel(r.level, naming)}, ${Math.round(r.widthFt)} x ${Math.round(r.depthFt)}`
  if (r.boardOnly) return `${where}: board on the ${r.member.key === 'truss' ? 'truss bottom chords' : 'floor joists above'}`
  const head = `${where}: ${r.member.short} @ ${r.spacingIn}", span ${spanText(r.spanFt)}`
  return r.ok
    ? `${head} (good to about ${r.maxSpanFt} ft)`
    : `${head}: ${r.member.short} reaches its limit at about ${r.maxSpanFt} ft. Pick a deeper member or add a bearing wall.`
}

/**
 * THE CEILING JOISTS, FOR THE ORDER. Board was already ordered; the sticks it
 * hangs from were not. Joists break over every bearing line, so each bay is
 * bought separately: one joist per spacing along the run plus the two ends,
 * at the next even length over the bay.
 */
export function ceilingJoistTakeoff(
  floors: readonly TracedLine[], walls: readonly ParsedWall[], mmPerPx: number,
): Array<{ label: string; count: number; lengthFt: number }> {
  const out = new Map<string, { label: string; count: number; lengthFt: number }>()
  for (const f of floors) {
    if (f.elementType !== CEILING_JOISTS) continue
    const m = ceilingMember(f.material)
    if (m.kind === 'board') continue
    const r = norm(f)
    const w = r.x2 - r.x1, d = r.y2 - r.y1
    const runFt = (Math.max(w, d) * mmPerPx) / MM_PER_FT
    if (runFt <= 0) continue
    const oc = spacingOf(f.size) / 12
    const perBay = Math.floor(runFt / oc) + 2
    const here = walls.filter((x) => (x.level ?? 0) === (f.level ?? 0) && x.source === 'user')
    const lines = bearingLinesPx(r, here)
    for (let i = 1; i < lines.length; i++) {
      const bayFt = ((lines[i] - lines[i - 1]) * mmPerPx) / MM_PER_FT
      if (bayFt <= 0.5) continue
      const lengthFt = Math.max(8, Math.ceil(bayFt / 2) * 2)
      const key = `${m.key}:${lengthFt}`
      const prev = out.get(key)
      if (prev) prev.count += perBay
      else out.set(key, { label: `Ceiling joists, ${m.short}`, count: perBay, lengthFt })
    }
  }
  return [...out.values()].sort((a, b) => a.label.localeCompare(b.label) || a.lengthFt - b.lengthFt)
}
