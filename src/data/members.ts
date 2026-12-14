/**
 * THE MEMBER CATALOGUE — every stick, beam, joist and track the app can frame with.
 *
 * Members used to be defined wherever they were needed: the wall-type picker
 * carried its own list, constructionCode a second table beside it, the header
 * a hard-coded LVL depth, the floor its joists inline. Adding an I-joist or an
 * LSL meant finding every one of those. This is the one place instead.
 *
 * An entry says what the member IS (family, real size, grades, stock lengths)
 * and what it may be USED AS. Builders ask for "a header" or "a joist" and get
 * the members that can do that job; nothing downstream needs to know the list.
 * Adding a member is adding a row.
 *
 * SIZES ARE ACTUAL, in inches, the way the yard and the manufacturer quote
 * them — a 2×4 is 1-1/2" × 3-1/2". Engineered sizes are the common stock
 * series; depths and grades vary by manufacturer, so treat these as the
 * standard offering and confirm against the maker's tables before quoting a
 * span or a load.
 */

export type MemberFamily =
  | 'sawn'         // dimensional lumber
  | 'lvl'          // laminated veneer lumber
  | 'lsl'          // laminated strand lumber
  | 'psl'          // parallel strand lumber
  | 'glulam'
  | 'i-joist'
  | 'rim-board'
  | 'steel-stud'   // cold-formed C-stud
  | 'steel-track'  // cold-formed U-track
  | 'cmu'

export type MemberUse =
  | 'stud' | 'plate' | 'header' | 'beam' | 'joist' | 'rim' | 'rafter'
  | 'post' | 'blocking' | 'ledger' | 'furring'

export interface MemberSpec {
  /** Stable key, stored on walls and in projects. Never rename one. */
  id: string
  family: MemberFamily
  /** Short size as the trade says it: '2×6', '1-3/4 × 11-7/8', '3-5/8"'. */
  size: string
  /** Full name for pickers and the cut list: 'LVL 1-3/4 × 11-7/8'. */
  name: string
  /** Actual thickness — the narrow face — in inches. */
  widthIn: number
  /** Actual depth — the wide face — in inches. */
  depthIn: number
  uses: readonly MemberUse[]
  /** Grades it is sold in; the first is the default. */
  grades: readonly string[]
  /** Lengths it is stocked in, in feet — what the buy list rounds up to. */
  stockLengthsFt: readonly number[]
  /** Steel only: gauges it is made in, heaviest last. */
  gauges?: readonly string[]
}

const SAWN_LENGTHS = [8, 10, 12, 14, 16, 18, 20] as const
const STUD_LENGTHS = [8, 9, 10, 12, 14, 16] as const  // precut studs + standard lengths
const ENG_LENGTHS = [12, 16, 20, 24, 28, 32, 36, 40, 48] as const
const STEEL_LENGTHS = [8, 9, 10, 12, 14, 16, 20] as const
const SAWN_GRADES = ['SPF No.2', 'DF-L No.2', 'Stud', 'SPF No.1/No.2'] as const

const sawn = (nominal: string, w: number, d: number, uses: MemberUse[], lengths: readonly number[] = SAWN_LENGTHS): MemberSpec => ({
  id: `sawn-${nominal.replace('×', 'x')}`, family: 'sawn', size: nominal, name: `Wood ${nominal}`,
  widthIn: w, depthIn: d, uses, grades: SAWN_GRADES, stockLengthsFt: lengths,
})

const eng = (family: 'lvl' | 'lsl' | 'psl' | 'glulam', label: string, grade: string, w: number, wLabel: string, d: number, dLabel: string, uses: MemberUse[]): MemberSpec => ({
  id: `${family}-${wLabel}x${dLabel}`.replace(/\//g, '_'), family,
  size: `${wLabel} × ${dLabel}`, name: `${label} ${wLabel} × ${dLabel}`,
  widthIn: w, depthIn: d, uses, grades: [grade], stockLengthsFt: ENG_LENGTHS,
})

const ijoist = (dLabel: string, d: number): MemberSpec => ({
  id: `i-joist-${dLabel}`.replace(/\//g, '_'), family: 'i-joist',
  size: `${dLabel}"`, name: `I-joist ${dLabel}"`,
  widthIn: 2.5, depthIn: d, uses: ['joist', 'rafter'], grades: ['Series 2-1/2" flange'], stockLengthsFt: ENG_LENGTHS,
})

const steel = (kind: 'stud' | 'track', webLabel: string, web: number): MemberSpec => ({
  id: `steel-${kind}-${webLabel}`.replace(/\//g, '_'), family: kind === 'stud' ? 'steel-stud' : 'steel-track',
  size: `${webLabel}"`, name: `Steel ${kind} ${webLabel}"`,
  widthIn: kind === 'stud' ? 1.625 : 1.25, depthIn: web,
  uses: kind === 'stud' ? (web < 2 ? ['stud', 'furring'] : ['stud', 'blocking']) : ['plate'],
  grades: ['ASTM A1003'], stockLengthsFt: STEEL_LENGTHS,
  gauges: ['25', '20', '18', '16', '14'],
})

export const MEMBERS: readonly MemberSpec[] = [
  // ── Sawn lumber ──
  sawn('2×3', 1.5, 2.5, ['stud', 'plate', 'furring', 'blocking'], STUD_LENGTHS),
  sawn('2×4', 1.5, 3.5, ['stud', 'plate', 'blocking', 'header', 'furring'], STUD_LENGTHS),
  sawn('2×6', 1.5, 5.5, ['stud', 'plate', 'blocking', 'header', 'joist', 'rafter', 'ledger']),
  sawn('2×8', 1.5, 7.25, ['stud', 'plate', 'blocking', 'header', 'joist', 'rafter', 'rim', 'ledger']),
  // 2x10 and 2x12 frame walls too: deep exterior and tall walls on multi-family
  // jobs, where the wall has to carry more insulation or a longer stud. Mitchell,
  // 13 Dec 2026: every size from 2x4 to 2x12 has to be on offer for a wall.
  sawn('2×10', 1.5, 9.25, ['stud', 'plate', 'header', 'joist', 'rafter', 'rim', 'blocking', 'ledger', 'beam']),
  sawn('2×12', 1.5, 11.25, ['stud', 'plate', 'header', 'joist', 'rafter', 'rim', 'blocking', 'ledger', 'beam']),
  sawn('4×4', 3.5, 3.5, ['post']),
  sawn('4×6', 3.5, 5.5, ['post', 'header', 'beam']),
  sawn('6×6', 5.5, 5.5, ['post']),

  // ── LVL — headers and beams, plied up as needed ──
  eng('lvl', 'LVL', '2.0E', 1.75, '1-3/4', 7.25, '7-1/4', ['header', 'beam']),
  eng('lvl', 'LVL', '2.0E', 1.75, '1-3/4', 9.25, '9-1/4', ['header', 'beam']),
  eng('lvl', 'LVL', '2.0E', 1.75, '1-3/4', 9.5, '9-1/2', ['header', 'beam', 'rim']),
  eng('lvl', 'LVL', '2.0E', 1.75, '1-3/4', 11.25, '11-1/4', ['header', 'beam']),
  eng('lvl', 'LVL', '2.0E', 1.75, '1-3/4', 11.875, '11-7/8', ['header', 'beam', 'rim']),
  eng('lvl', 'LVL', '2.0E', 1.75, '1-3/4', 14, '14', ['header', 'beam']),
  eng('lvl', 'LVL', '2.0E', 1.75, '1-3/4', 16, '16', ['header', 'beam']),
  eng('lvl', 'LVL', '2.0E', 1.75, '1-3/4', 18, '18', ['beam']),

  /**
   * A MANUFACTURER'S LINE, IN THE CATALOGUE.
   *
   * West Fraser's 3000Fb 1.9E LVL, from their own LVL User's Guide (Canadian
   * edition, 2026-07-14 v1.1). 11-1/2" is in the 1-3/4" 1.9E available-sizes
   * list, which runs 5-1/2" to 24" with the 24" depth restricted to multiple
   * member units. It is deliberately not a depth the generic LVL rows already
   * carry: a maker's row that duplicated a generic size would shadow it in the
   * lookup and put two different beams behind one id.
   */
  eng('lvl', 'West Fraser LVL', '3000Fb 1.9E', 1.75, '1-3/4', 11.5, '11-1/2', ['header', 'beam']),

  // ── LSL — tall-wall studs, headers, rim ──
  eng('lsl', 'LSL', '1.55E', 1.75, '1-3/4', 3.5, '3-1/2', ['stud', 'plate']),
  eng('lsl', 'LSL', '1.55E', 1.75, '1-3/4', 5.5, '5-1/2', ['stud', 'plate', 'header']),
  eng('lsl', 'LSL', '1.55E', 1.75, '1-3/4', 7.25, '7-1/4', ['header', 'rim']),
  eng('lsl', 'LSL', '1.55E', 1.75, '1-3/4', 9.25, '9-1/4', ['header', 'rim']),
  eng('lsl', 'LSL', '1.55E', 1.75, '1-3/4', 11.875, '11-7/8', ['header', 'rim', 'beam']),

  /** Another maker's line: LP SolidStart LSL at the 1.35E grade, 1-3/4 × 9-1/2. */
  eng('lsl', 'LP SolidStart LSL', '1.35E', 1.75, '1-3/4', 9.5, '9-1/2', ['header', 'rim']),

  // ── PSL — posts, columns, heavy beams ──
  eng('psl', 'PSL', '2.2E', 3.5, '3-1/2', 3.5, '3-1/2', ['post']),
  eng('psl', 'PSL', '2.2E', 5.25, '5-1/4', 5.25, '5-1/4', ['post']),
  eng('psl', 'PSL', '2.2E', 3.5, '3-1/2', 11.875, '11-7/8', ['beam', 'header']),
  eng('psl', 'PSL', '2.2E', 5.25, '5-1/4', 11.875, '11-7/8', ['beam']),
  eng('psl', 'PSL', '2.2E', 5.25, '5-1/4', 14, '14', ['beam']),

  /**
   * Parallam PSL, at the depth a framer here can actually buy.
   *
   * It was 3-1/2 × 20, which comes off Weyerhaeuser's U.S. deep-beam guide
   * (TJ-7001) and off neither Canadian edition: TJ-9505 (West, April 2023)
   * offers 2.2E Parallam in 3-1/2, 5-1/4 and 7 in widths at 9-1/4 to 19 in deep,
   * and TJ-9500 (East, February 2026) carries 2.0E only, to 18 in. Mitchell's
   * call, 8 Nov 2026: use the deepest 2.2E size offered for West Canada — which
   * is 19", not the 18" the order named. TJ-9505 gives the 2.2E beam depths as
   * 9-1/4, 9-1/2, 11-1/4, 11-7/8, 14, 16 and 19 inches, and its floor and snow
   * tables stop at a 19" column; 18" is not in that guide, so writing it in
   * would have produced a beam nobody can buy, which is the one outcome this
   * change was made to stop. The id changed with the size — `psl-3-1_2x19` —
   * because an id that still said 20 would be a beam the model draws at a depth
   * the name denies.
   */
  eng('psl', 'Parallam PSL', '2.2E', 3.5, '3-1/2', 19, '19', ['beam']),

  // ── Glulam — exposed and long-span beams ──
  /**
   * A MANUFACTURER'S LINE, IN THE CATALOGUE.
   *
   * Nordic Structures' Nordic Lam, modelled from their own published product
   * report rather than from a generic glulam assumption: the 24F-E/ES1M1 layup
   * is mechanically graded SPF, and its published width ceiling is 7-1/2" — not
   * the 8-3/4" a Douglas-fir table would lead you to.
   *
   * It is a preview row: it exists so their part can be put in front of them
   * and taken out again, and the generic glulam rows below are what the app
   * frames with otherwise. See data/manufacturerParts.ts for the specs and the
   * source each figure came from.
   *
   * The width is 7 in, not the 6-3/4" it first carried. Table 1 of PR-L294(C)
   * permits 38–191 mm, but Nordic publish four beam widths — 1-3/4, 3-1/2, 5-1/2
   * and 7 — and 6-3/4 is none of them. Mitchell's call, 8 Nov 2026: move it to
   * the published width. At 18 × 7 the depth-to-width ratio is 2.57, well under
   * the 12:1 the layup is capped at.
   */
  eng('glulam', 'Nordic Lam', '24F-E/ES1M1', 7, '7', 18, '18', ['beam', 'header']),
  eng('glulam', 'Glulam', '24F-V4', 3.125, '3-1/8', 9, '9', ['beam', 'header']),
  eng('glulam', 'Glulam', '24F-V4', 3.125, '3-1/8', 12, '12', ['beam', 'header']),
  eng('glulam', 'Glulam', '24F-V4', 5.125, '5-1/8', 12, '12', ['beam']),
  eng('glulam', 'Glulam', '24F-V4', 5.125, '5-1/8', 15, '15', ['beam']),

  // ── I-joists ──
  ijoist('9-1/2', 9.5),
  ijoist('11-7/8', 11.875),
  ijoist('14', 14),
  ijoist('16', 16),

  // ── Rim board ──
  { id: 'rim-board-1-1_8x9-1_2', family: 'rim-board', size: '1-1/8 × 9-1/2', name: 'OSB rim board 1-1/8 × 9-1/2',
    widthIn: 1.125, depthIn: 9.5, uses: ['rim'], grades: ['OSB rim'], stockLengthsFt: [12, 16, 24] },
  { id: 'rim-board-1-1_8x11-7_8', family: 'rim-board', size: '1-1/8 × 11-7/8', name: 'OSB rim board 1-1/8 × 11-7/8',
    widthIn: 1.125, depthIn: 11.875, uses: ['rim'], grades: ['OSB rim'], stockLengthsFt: [12, 16, 24] },

  // ── Cold-formed steel ──
  steel('stud', '1-5/8', 1.625),
  steel('stud', '2-1/2', 2.5),
  steel('stud', '3-5/8', 3.625),
  steel('stud', '6', 6),
  steel('stud', '8', 8),
  steel('track', '1-5/8', 1.625),
  steel('track', '2-1/2', 2.5),
  steel('track', '3-5/8', 3.625),
  steel('track', '6', 6),
  steel('track', '8', 8),

  // ── Masonry ──
  { id: 'cmu-8', family: 'cmu', size: '8"', name: 'CMU block 8"',
    widthIn: 7.625, depthIn: 7.625, uses: [], grades: ['ASTM C90'], stockLengthsFt: [] },
]

const BY_ID = new Map(MEMBERS.map((m) => [m.id, m]))

export function getMember(id: string): MemberSpec | undefined {
  return BY_ID.get(id)
}

/** Every member that can do this job, in catalogue order (smallest first within a family). */
export function membersFor(use: MemberUse, family?: MemberFamily): MemberSpec[] {
  return MEMBERS.filter((m) => m.uses.includes(use) && (!family || m.family === family))
}

const IN_TO_M = 0.0254
/** Actual cross-section in metres, for geometry. */
export function memberSectionM(m: MemberSpec): { width: number; depth: number } {
  return { width: m.widthIn * IN_TO_M, depth: m.depthIn * IN_TO_M }
}

// ── Wall types — what the per-wall picker offers ─────────────────────────────

/**
 * A wall type is a stud member plus how the wall builders already describe it.
 * The keys are stored on every wall, so they never change; the stud member is
 * what ties the type to the catalogue.
 */
export interface WallTypeSpec {
  key: string
  label: string
  short: string
  /** The stud this wall is framed with. */
  studMemberId: string
  material: 'wood' | 'steel'
  /** The stud-size key the framing builders read ('2x4' … '2x12'). Steel
   *  carries the nearest wood size; its real width is `steelWidth`. */
  studSize: string
  steelWidth?: string
  isMasonry?: boolean
  /** A double stud wall: two rows of `studSize` with this air gap (inches)
   *  between them. The party wall between suites and along the corridor. */
  doubleGapIn?: number
}

export const WALL_TYPES: readonly WallTypeSpec[] = [
  // Every wall size used on a multi-family job, wood and steel (Mitchell, 13 Dec
  // 2026). Labels name the material first so wood and steel never read alike.
  { key: 'wood-2x4',    label: 'Wood 2×4 (3-1/2")',      short: 'Wood 2×4',  studMemberId: 'sawn-2x4', material: 'wood',  studSize: '2x4' },
  { key: 'wood-2x6',    label: 'Wood 2×6 (5-1/2")',      short: 'Wood 2×6',  studMemberId: 'sawn-2x6', material: 'wood',  studSize: '2x6' },
  { key: 'wood-2x8',    label: 'Wood 2×8 (7-1/4")',      short: 'Wood 2×8',  studMemberId: 'sawn-2x8', material: 'wood',  studSize: '2x8' },
  { key: 'wood-2x10',   label: 'Wood 2×10 (9-1/4")',     short: 'Wood 2×10', studMemberId: 'sawn-2x10', material: 'wood', studSize: '2x10' },
  { key: 'wood-2x12',   label: 'Wood 2×12 (11-1/4")',    short: 'Wood 2×12', studMemberId: 'sawn-2x12', material: 'wood', studSize: '2x12' },
  // The party wall: two 2×4 walls side by side, a 1" air gap between (8" overall).
  { key: 'wood-2x4-double', label: 'Wood double 2×4, 1" gap (party wall)', short: 'Double 2×4', studMemberId: 'sawn-2x4', material: 'wood', studSize: '2x4', doubleGapIn: 1 },
  { key: 'steel-1-5-8', label: 'Steel 1-5/8" (furring)', short: 'Steel 1⅝"', studMemberId: 'steel-stud-1-5_8', material: 'steel', studSize: '2x4', steelWidth: '1-5/8' },
  { key: 'steel-2-1-2', label: 'Steel 2-1/2"',           short: 'Steel 2½"', studMemberId: 'steel-stud-2-1_2', material: 'steel', studSize: '2x4', steelWidth: '2-1/2' },
  { key: 'steel-3-5-8', label: 'Steel 3-5/8"',           short: 'Steel 3⅝"', studMemberId: 'steel-stud-3-5_8', material: 'steel', studSize: '2x4', steelWidth: '3-5/8' },
  { key: 'steel-6',     label: 'Steel 6"',               short: 'Steel 6"',  studMemberId: 'steel-stud-6', material: 'steel', studSize: '2x6', steelWidth: '6' },
  { key: 'steel-8',     label: 'Steel 8" (heavy)',       short: 'Steel 8"',  studMemberId: 'steel-stud-8', material: 'steel', studSize: '2x8', steelWidth: '8' },
  // The same party wall in steel, for a steel stud floor.
  { key: 'steel-3-5-8-double', label: 'Steel double 3-5/8", 1" gap (party wall)', short: 'Double 3⅝"', studMemberId: 'steel-stud-3-5_8', material: 'steel', studSize: '2x4', steelWidth: '3-5/8', doubleGapIn: 1 },
  { key: 'cmu',         label: 'CMU Block',              short: 'CMU',       studMemberId: 'cmu-8', material: 'wood', studSize: '2x6', isMasonry: true },
  { key: 'concrete',    label: 'Cast concrete 8"',       short: 'Concrete',  studMemberId: 'cmu-8', material: 'wood', studSize: '2x6', isMasonry: true },
  { key: 'brick',       label: 'Brick',                  short: 'Brick',     studMemberId: 'cmu-8', material: 'wood', studSize: '2x6', isMasonry: true },
]

/** The stud-framed wall types of one material, smallest first — for pickers
 *  that show wood and steel as their own rows. */
export function wallTypesOf(material: 'wood' | 'steel'): WallTypeSpec[] {
  return WALL_TYPES.filter((t) => !t.isMasonry && t.material === material)
}

/** Block, brick or cast concrete, for pickers. */
export function masonryWallTypes(): WallTypeSpec[] {
  return WALL_TYPES.filter((t) => t.isMasonry)
}

/**
 * The actual stud depth of a wall type, in metres — the wall's framed
 * thickness. Read off the catalogue member, so a new size needs no second table.
 * Undefined for masonry, whose thickness is its block or pour, not a stud.
 */
export function wallTypeDepthM(key: string | undefined): number | undefined {
  const t = getWallType(key)
  if (!t || t.isMasonry) return undefined
  const m = getMember(t.studMemberId)
  return m ? (m.depthIn * (t.doubleGapIn ? 2 : 1) + (t.doubleGapIn ?? 0)) * IN_TO_M : undefined
}

/** Block, brick or cast concrete: no studs, its own assembly. */
export function isMasonryFraming(key: string | undefined): boolean {
  return key === 'cmu' || key === 'concrete' || key === 'brick'
}

export function getWallType(key: string | undefined): WallTypeSpec | undefined {
  return key ? WALL_TYPES.find((t) => t.key === key) : undefined
}
