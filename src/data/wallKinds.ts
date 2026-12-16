/**
 * WALL KINDS — what each kind of wall is framed with, as a list of sizes.
 *
 * Mitchell, 16 Dec 2026: framing size is a choice per kind of wall (outside,
 * inside, plumbing and the rest), and a kind can take more than one size:
 * inside walls in both 2x4 and 2x6. The first size on a kind's list is what a
 * new wall of that kind is framed with; the others are one tap away on the
 * wall itself, and every size used goes on the cut list.
 *
 * A kind is not a role. A role says what the wall carries (exterior bearing,
 * interior bearing, partition) and drives the steel gauge and the bearing
 * checks; a kind says which list of sizes the wall draws from. A suite wall is
 * interior bearing AND a suite wall. So walls keep their role, and carry a
 * kind of their own where the role alone does not say it.
 *
 * Pure data and lookups: no store, no React.
 */
import { getWallType, masonryWallTypes, wallTypesOf } from './members'

export type WallKind =
  | 'outside'
  | 'bearing'
  | 'partition'
  | 'plumbing'
  | 'garage'
  | 'suite'
  | 'corridor'
  | 'shaft'
  | 'parapet'

/** Which jobs a kind shows up on. */
export type WallKindJob = 'all' | 'house' | 'multi'

export interface WallKindDef {
  key: WallKind
  /** As a framer says it, for a row label. */
  label: string
  /** Short, for a wall's plate and a chip. */
  short: string
  job: WallKindJob
  /** The role a wall of this kind gets when the kind is picked on it. */
  role: string
}

export const WALL_KINDS: readonly WallKindDef[] = [
  { key: 'outside',   label: 'Outside walls',          short: 'Outside',   job: 'all',   role: 'exterior-bearing' },
  { key: 'bearing',   label: 'Inside bearing walls',   short: 'Bearing',   job: 'all',   role: 'interior-bearing' },
  { key: 'partition', label: 'Partitions',             short: 'Partition', job: 'all',   role: 'interior-non-bearing' },
  // Drains and vents run in it, so it starts at 2x6.
  { key: 'plumbing',  label: 'Plumbing walls',         short: 'Plumbing',  job: 'all',   role: 'interior-plumbing' },
  // House to garage: a fire separation, rocked with Type X on the garage side.
  { key: 'garage',    label: 'Garage wall (to house)', short: 'Garage',    job: 'house', role: 'interior-bearing' },
  { key: 'suite',     label: 'Suite walls',            short: 'Suite',     job: 'multi', role: 'interior-bearing' },
  { key: 'corridor',  label: 'Corridor walls',         short: 'Corridor',  job: 'multi', role: 'interior-bearing' },
  { key: 'shaft',     label: 'Stair and elevator shafts', short: 'Shaft',  job: 'multi', role: 'interior-bearing' },
  // Mitchell, 16 Dec 2026: parapets, for the multi-family.
  { key: 'parapet',   label: 'Parapets',               short: 'Parapet',   job: 'multi', role: 'exterior-bearing' },
]

/** A size list per kind. A kind left out uses its default. */
export type WallSizes = Partial<Record<WallKind, string[]>>

/**
 * Where each kind starts. Outside 2x8, plumbing 2x6, everything else inside
 * 2x4 (Mitchell's multi-family defaults, 13 Dec 2026); suite, corridor and
 * shaft walls two rows of 2x4 with a gap (14 Dec 2026); a parapet 2x6.
 */
export const DEFAULT_WALL_SIZES: Readonly<Record<WallKind, readonly string[]>> = {
  outside: ['wood-2x8'],
  bearing: ['wood-2x4'],
  partition: ['wood-2x4'],
  plumbing: ['wood-2x6'],
  garage: ['wood-2x6'],
  suite: ['wood-2x4-double'],
  corridor: ['wood-2x4-double'],
  shaft: ['wood-2x4-double'],
  parapet: ['wood-2x6'],
}

/** A parapet's height above the roof deck: 42", a guard where people get on the roof. */
export const PARAPET_HEIGHT_M = 42 * 0.0254

export function wallKindDef(kind: WallKind): WallKindDef {
  return WALL_KINDS.find((k) => k.key === kind) ?? WALL_KINDS[0]
}

export function isWallKind(v: unknown): v is WallKind {
  return typeof v === 'string' && WALL_KINDS.some((k) => k.key === v)
}

/** The kind a wall is, from its own kind or else its role. */
export function wallKindOf(wall: { wallKind?: string; wallRole?: string }): WallKind {
  if (isWallKind(wall.wallKind)) return wall.wallKind
  return kindForRole(wall.wallRole)
}

export function kindForRole(role: string | undefined): WallKind {
  switch (role) {
    case 'exterior-bearing': return 'outside'
    case 'interior-bearing': return 'bearing'
    case 'interior-plumbing': return 'plumbing'
    default: return 'partition'
  }
}

/** The kinds that apply to a job, in the order they are asked. */
export function wallKindsFor(job: 'house' | 'multi' | 'other', opts: { garage?: boolean } = {}): WallKind[] {
  return WALL_KINDS
    .filter((k) => k.job === 'all' || (k.job === 'multi' && job === 'multi') || (k.key === 'garage' && job === 'house' && opts.garage))
    .map((k) => k.key)
}

/** Only known sizes, no repeats, in order. */
export function cleanSizes(list: readonly unknown[] | undefined): string[] {
  const out: string[] = []
  for (const v of list ?? []) if (typeof v === 'string' && getWallType(v) && !out.includes(v)) out.push(v)
  return out
}

/** A kind's sizes: its own list, or the default. Never empty. */
export function sizesOf(sizes: WallSizes | undefined, kind: WallKind): string[] {
  const own = cleanSizes(sizes?.[kind])
  return own.length ? own : [...DEFAULT_WALL_SIZES[kind]]
}

/** What a new wall of this kind is framed with: the first on its list. */
export function firstSizeOf(sizes: WallSizes | undefined, kind: WallKind): string {
  return sizesOf(sizes, kind)[0]
}

/** Every size on any list, for the cut list's heads-up and the share link. */
export function allSizes(sizes: WallSizes | undefined): string[] {
  return cleanSizes(WALL_KINDS.flatMap((k) => sizesOf(sizes, k.key)))
}

/**
 * The sizes offered on a kind's row: the framing material's studs, the
 * doubles, and cast or block where a wall of that kind is built that way.
 */
export function sizeChoicesFor(kind: WallKind, material: 'wood' | 'steel'): string[] {
  const studs = wallTypesOf(material)
    .filter((t) => (kind === 'suite' || kind === 'corridor' || kind === 'shaft') || !t.doubleGapIn)
    .filter((t) => t.key !== 'steel-1-5-8' || kind === 'partition')
    .map((t) => t.key)
  const masonry = kind === 'outside' || kind === 'shaft' || kind === 'garage'
    ? masonryWallTypes().filter((t) => t.key !== 'brick').map((t) => t.key)
    : []
  return [...studs, ...masonry]
}

/** A plumbing wall's floor: drains and vents need a 2x6 (or 6" steel) at least. */
export function plumbingFloor(key: string): string {
  if (key.startsWith('steel-')) return key === 'steel-8' ? key : 'steel-6'
  return key === 'wood-2x4' ? 'wood-2x6' : key
}

/** Tap order: off → on, on → first, first → off (if another stays on). */
export function tapSize(list: readonly string[], key: string): string[] {
  const i = list.indexOf(key)
  if (i < 0) return [...list, key]
  if (i > 0) return [key, ...list.filter((k) => k !== key)]
  return list.length > 1 ? list.slice(1) : [...list]
}

/** A size as short as a chip wants it: '2×6', 'Double 2×4', 'Steel 6"'. */
export function sizeChipText(key: string): string {
  const t = getWallType(key)
  if (!t) return key
  return t.short.replace(/^Wood /, '')
}
