/**
 * TYP. — ONE OF THESE, EVERYWHERE LIKE IT.
 *
 * A print does not dimension nine bedroom doors. It draws one, tags it D1 (or
 * writes TYP. beside it), and the schedule says how many. The app had no way
 * to say that: nine doors were nine separate objects, and changing the size
 * meant finding and changing all nine.
 *
 * A TYPICAL is a group with a mark. Doors are D1, D2…, windows W1, W2…, walls
 * WT1, WT2…, anything else T1, T2…. Every member carries the mark, and the
 * fields that make it "the same door" are kept the same across the group:
 * change one and the rest follow. What differs opening by opening stays
 * per-opening: where it is, which way it faces, its hand and swing, its storey.
 *
 * Pure: the store calls these; no React, no store.
 */
import type { ParsedWall, PlacedObject } from '../types'

/** What makes two of them the same door/window/cabinet. Not position, facing, hand or swing. */
export const TYPICAL_OBJECT_FIELDS = ['subtype', 'scaleX', 'scaleY', 'scaleZ', 'sillM', 'brand'] as const
/** What makes two walls the same wall type. Not where it runs or what is in it. */
export const TYPICAL_WALL_FIELDS = [
  'framingType', 'wallType', 'wallRole', 'roleByHand', 'sizeByHand',
  'interiorMaterial', 'exteriorMaterial', 'boardKind', 'fireSeparation',
] as const

type ObjField = typeof TYPICAL_OBJECT_FIELDS[number]
type WallField = typeof TYPICAL_WALL_FIELDS[number]

/** The part of a patch that a typical shares, or null if it touches none of it. */
export function sharedPatch<T extends object>(patch: T, fields: readonly string[]): Partial<T> | null {
  const out: Partial<T> = {}
  let any = false
  for (const k of fields) {
    if (k in patch) { (out as Record<string, unknown>)[k] = (patch as Record<string, unknown>)[k]; any = true }
  }
  return any ? out : null
}

export function objectShared(o: PlacedObject): Pick<PlacedObject, ObjField> {
  const out: Partial<PlacedObject> = {}
  for (const k of TYPICAL_OBJECT_FIELDS) (out as Record<string, unknown>)[k] = o[k]
  return out as Pick<PlacedObject, ObjField>
}

export function wallShared(w: ParsedWall): Pick<ParsedWall, WallField> {
  const out: Partial<ParsedWall> = {}
  for (const k of TYPICAL_WALL_FIELDS) (out as Record<string, unknown>)[k] = (w as unknown as Record<string, unknown>)[k]
  return out as Pick<ParsedWall, WallField>
}

/** The letter a mark starts with: what a schedule calls it. */
export function markPrefix(kind: 'object' | 'wall', type?: string): string {
  if (kind === 'wall') return 'WT'
  if (type === 'door' || type === 'patio-door' || type === 'closet-door') return 'D'
  if (type === 'window') return 'W'
  return 'T'
}

/** The next free mark with this prefix: D1, D2… */
export function nextMark(prefix: string, taken: Iterable<string | undefined>): string {
  const used = new Set<number>()
  for (const t of taken) {
    if (!t || !t.startsWith(prefix)) continue
    const n = Number(t.slice(prefix.length))
    if (Number.isInteger(n)) used.add(n)
  }
  let n = 1
  while (used.has(n)) n++
  return `${prefix}${n}`
}

/**
 * The others that are "like this": same kind of thing, same type. A door is
 * like another door of the same type (a hinged door is not a garage door); a
 * window like another of the same type; a wall like another of the same role
 * (exterior with exterior, partition with partition), framing and fire rating. Anything already
 * carrying a mark is left alone: a door someone tagged D2 is a different door
 * on purpose, and "all like this" must not resize it.
 */
export function objectsLikeThis(target: PlacedObject, all: readonly PlacedObject[]): PlacedObject[] {
  return all.filter((o) => o.id !== target.id
    && o.type === target.type
    && (o.subtype ?? '') === (target.subtype ?? '')
    && !o.typId)
}

export function isExteriorRole(role: string | undefined): boolean {
  return !!role && !/interior/i.test(role)
}

export function wallsLikeThis(target: ParsedWall, all: readonly ParsedWall[]): number[] {
  const out: number[] = []
  all.forEach((w, i) => {
    if (w === target) return
    if (isExteriorRole(w.wallRole) !== isExteriorRole(target.wallRole)) return
    // Same wall type: a 2x4 partition is not like a rated 2x6 suite wall.
    if ((w.framingType ?? '') !== (target.framingType ?? '')) return
    if ((w.fireSeparation ?? '') !== (target.fireSeparation ?? '')) return
    if (w.typId) return
    out.push(i)
  })
  return out
}

/** One line of the schedule: "D1", what it is, how many. */
export interface ScheduleRow {
  mark: string
  type: string
  subtype?: string
  widthM?: number
  heightM?: number
  count: number
}

/**
 * The door and window schedule, by mark — the list a supplier quotes from.
 * Members of a typical are counted under its mark; anything not typical is
 * left to the plain openings list.
 */
export function schedule(objects: ReadonlyArray<{ typId?: string; type: string; subtype?: string; widthM?: number; heightM?: number }>): ScheduleRow[] {
  const rows = new Map<string, ScheduleRow>()
  for (const o of objects) {
    if (!o.typId) continue
    const r = rows.get(o.typId)
    if (r) r.count++
    else rows.set(o.typId, { mark: o.typId, type: o.type, subtype: o.subtype, widthM: o.widthM, heightM: o.heightM, count: 1 })
  }
  const order = (m: string) => {
    const p = m.replace(/\d+$/, ''), n = Number(m.slice(p.length))
    return [{ D: 0, W: 1, T: 2 }[p] ?? 3, n] as const
  }
  return [...rows.values()].sort((a, b) => {
    const [pa, na] = order(a.mark), [pb, nb] = order(b.mark)
    return pa - pb || na - nb
  })
}

/** 0.8128 m → 2'-8". */
export function feetInches(m: number): string {
  const inches = Math.round(m / 0.0254)
  return `${Math.floor(inches / 12)}'-${inches % 12}"`
}

/**
 * OPENINGS READ OFF A BUSY PRINT, SORTED INTO TYPICALS.
 *
 * A print with twenty doors on it has three or four door types. Openings of the
 * same kind and type and the same size to the inch are one typical — the
 * marks a schedule would give them — so a size change is one change, not twenty.
 * Only groups of two or more get a mark: one of a kind is not typical of anything.
 * Returns object id → mark.
 */
export function groupBySize(objects: readonly PlacedObject[], widthOf: (o: PlacedObject) => number, heightOf: (o: PlacedObject) => number, taken: Iterable<string | undefined> = []): Map<string, string> {
  const IN = 0.0254
  const buckets = new Map<string, PlacedObject[]>()
  for (const o of objects) {
    if (o.typId || (o.type !== 'door' && o.type !== 'window')) continue
    const key = `${o.type}|${o.subtype ?? ''}|${Math.round(widthOf(o) / IN)}|${Math.round(heightOf(o) / IN)}`
    const list = buckets.get(key)
    if (list) list.push(o)
    else buckets.set(key, [o])
  }
  const marks = [...taken]
  const out = new Map<string, string>()
  // Biggest groups get the low numbers, the way a schedule reads.
  for (const list of [...buckets.values()].filter((l) => l.length >= 2).sort((a, b) => b.length - a.length)) {
    const mark = nextMark(markPrefix('object', list[0].type), marks)
    marks.push(mark)
    for (const o of list) out.set(o.id, mark)
  }
  return out
}
