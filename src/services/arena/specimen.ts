/**
 * THE ARENA ROSTER — what goes on the bench, and what it is allowed to be
 * stressed against.
 *
 * The Arena has the same chassis in every app in the family: real branded
 * parts, one shared load ramp, F.U.S.E. calling the failure, and the camera
 * landing on whatever let go. What changes per app is only the specimen and the
 * stressor. In ThePrints3D the specimen is a beam and the stressor is load on a
 * span, because that is what a framer is actually deciding between.
 *
 * THE RULE THAT BUILDS THE ROSTER.
 *
 * A part goes on the bench only with the numbers its maker published for it —
 * the same rule data/manufacturerParts.ts already keeps. Nothing here measures
 * anything; it reads the plate and says whether that is enough to break the
 * beam with. Three states, and the third one is the point:
 *
 *   canadian-verified  the plate is on the NBC / CSA O86 basis and carries
 *                      everything the bench needs. A real rating.
 *   us-reference       the plate is complete but on the U.S. ASD basis. It runs,
 *                      and every number it prints says which basis it is on —
 *                      the same distinction that moved four West Fraser figures.
 *   insufficient       the plate is missing a figure the bench cannot invent.
 *                      It does not run, and it names what it is waiting for.
 *
 * `insufficient` is not a failure of the app. It is the answer to "why is this
 * maker not on the bench yet", printed where the maker can read it.
 */

import { MEMBERS, getMember, type MemberSpec } from '../../data/members'
import { MANUFACTURER_PARTS, type ManufacturerPart } from '../../data/manufacturerParts'

/** How the numbers on this plate are qualified. Never inferred — read off it. */
export type ArenaBasis = 'canadian-verified' | 'us-reference' | 'insufficient'

/** Everything the bench needs, or null where the plate does not carry it. */
export interface SpecimenLimits {
  /** Specified bending strength at a 12" depth, psi. */
  fbPsi: number | null
  /** Shear strength, psi — a flat figure in these guides, not depth-corrected. */
  fvPsi: number | null
  /** Modulus of elasticity, psi. */
  ePsi: number | null
  /**
   * Exponent of the maker's own depth factor, `(12 / d) ^ n`.
   *
   * West Fraser print it as (12/d)^(1/7.35); LP as (12/d)^0.120. Stored as the
   * exponent rather than as a rounded result, so the factor is the guide's and
   * not ours — and so a plate that omits it cannot silently get 1.0.
   */
  depthExponent: number | null
}

export interface ArenaSpecimen {
  /** The manufacturer part this came from. Stable — it is the bench's key. */
  id: string
  manufacturer: string
  product: string
  designation: string
  /** The catalogue row the bench builds its section from. */
  member: MemberSpec
  /** Short name for the card: 'West Fraser LVL 3000Fb 1.9E'. */
  label: string
  basis: ArenaBasis
  /** One line saying which basis, in the words the plate uses. */
  basisNote: string
  source: { label: string; url: string }
  limits: SpecimenLimits
  /**
   * The figures the bench needs and the plate does not carry, in the words of
   * the field. Empty means the part can be run.
   */
  missing: string[]
  /** A maker's product (true) or one of the app's own generic sizes (false). */
  branded: boolean
  /** The type the picker files it under: 'Beams and headers', 'Joists', 'Studs'… */
  group: string
}

export function isRateable(s: ArenaSpecimen): boolean {
  return s.missing.length === 0
}

/** A printed figure as a number, or null. '1.9 × 10⁶' is not parseable and is
 *  read from the exponent instead — see readElasticity. */
function readNumber(value: string): number | null {
  const cleaned = value.replace(/,/g, '').trim()
  // A blank cell is a missing figure, not a zero. `Number('')` is 0, which would
  // have put a beam with no strength value on the bench at zero capacity and
  // called the resulting verdict "failed" — the worst kind of right answer.
  if (!cleaned) return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

/** '1.9 × 10⁶' → 1_900_000. The plate prints the exponent as a character, so
 *  this reads it rather than trusting a plain number parse. */
function readElasticity(value: string | undefined): number | null {
  if (!value) return null
  const m = /^([\d.]+)\s*[×x]\s*10\s*([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/.exec(value.replace(/,/g, ''))
  if (m) {
    const digits = '⁰¹²³⁴⁵⁶⁷⁸⁹'
    let exp = ''
    for (const ch of m[2]) exp += String(digits.indexOf(ch))
    const n = Number(m[1]) * Math.pow(10, Number(exp))
    return Number.isFinite(n) ? n : null
  }
  return readNumber(value)
}

/**
 * A figure, under any of the names a maker may print it as.
 *
 * The plates do not share one vocabulary: West Fraser and LP say 'Bending
 * stress' and 'Shear stress', Weyerhaeuser say 'Flexural stress' and 'Horizontal
 * shear'. Reading only the first spelling would file a complete plate as
 * missing, which is a bug that reads as a verdict — so every alias the plates in
 * this app actually use is listed here.
 */
const FIELD_ALIASES: Record<string, string[]> = {
  bending: ['Bending stress', 'Flexural stress'],
  shear: ['Shear stress', 'Horizontal shear'],
  modulus: ['Modulus of elasticity', 'Modulus'],
}

function field(part: ManufacturerPart, ...labels: string[]): string | undefined {
  for (const label of labels) {
    const hit = part.rated.find((r) => r.label === label)?.value
    if (hit != null) return hit
  }
  return undefined
}

/**
 * The depth factor's exponent, taken from the plate's own printed expression.
 * '(12/d)^(1/7.35)' → 1/7.35; '(12/d)^0.120' → 0.12. Returns undefined when the
 * plate has no such row at all, which the bench treats as "cannot rate this
 * depth" rather than as a factor of one.
 */
function readDepthExponent(part: ManufacturerPart): number | null | undefined {
  const raw = part.rated.find((r) => r.label === 'Bending depth factor')?.value
  if (raw == null) return undefined
  const ratio = /^\(12\/d\)\^\(1\/([\d.]+)\)/.exec(raw)
  if (ratio) return 1 / Number(ratio[1])
  const plain = /^\(12\/d\)\^([\d.]+)/.exec(raw)
  if (plain) return Number(plain[1])
  return null
}

/**
 * A plate becomes a specimen.
 *
 * The width and the depth come from the catalogue row — the beam the app will
 * actually draw — not from the plate's headline size, so the bench and the model
 * can never be looking at two different beams. Where they disagree the bench
 * says nothing; that is the catalogue's problem and members.ts already comments
 * on the rows that differ from the published stock.
 */
export function specimenFor(part: ManufacturerPart): ArenaSpecimen {
  const member = getMember(part.memberId)
  const missing: string[] = []

  // A part with no catalogue row cannot be built, let alone stressed.
  if (!member) {
    return {
      id: part.id, manufacturer: part.manufacturer, product: part.product,
      designation: part.designation, member: PLACEHOLDER_MEMBER, label: part.product,
      basis: 'insufficient', basisNote: 'No catalogue row to build the section from.',
      source: part.source,
      limits: { fbPsi: null, fvPsi: null, ePsi: null, depthExponent: null },
      missing: ['Member catalogue row'],
      branded: true,
      group: 'Beams and headers',
    }
  }

  const fbRead = readNumber(field(part, ...FIELD_ALIASES.bending) ?? '')
  // A depth-dependent factor on Fb, applied wherever Fb is used. Nordic's
  // PR-L294(C) note (6) is the reason this exists: over 381 mm deep, Fbx × 0.88.
  // It is applied here rather than folded into the plate so the printed figure
  // stays the maker's and the factor stays visible beside it.
  const bf = part.fbFactor
  const depthMm = member.depthIn * 25.4
  const fb = fbRead != null && bf && depthMm > bf.overDepthMm ? fbRead * bf.factor : fbRead
  const fv = readNumber(field(part, ...FIELD_ALIASES.shear) ?? '')
  // The plain modulus, not Parallam's 'Adjusted modulus' — an Emin, which is a
  // stability figure and would understate the beam's stiffness.
  const e = readElasticity(field(part, ...FIELD_ALIASES.modulus) ?? '')
  const depthExponent = readDepthExponent(part)

  if (fb == null) missing.push('Bending stress (Fb)')
  if (fv == null) missing.push('Shear stress (Fv)')
  if (e == null) missing.push('Modulus of elasticity (E)')
  // The depth factor is only needed away from the 12" the tabulated value is
  // quoted at. At 12" exactly, the factor is 1 whatever the guide says.
  if (member.depthIn !== 12 && (depthExponent == null)) {
    missing.push('Bending depth factor')
  }

  const basis: ArenaBasis = missing.length > 0
    ? 'insufficient'
    : part.verification === 'verified'
      ? 'canadian-verified'
      : 'us-reference'

  const basisNote = basis === 'canadian-verified'
    ? 'Canadian edition — NBC / CSA O86 specified strengths.'
    : basis === 'us-reference'
      ? 'U.S. edition — allowable stresses (ASD). Runs as a reference, not a Canadian rating.'
      : `Waiting on the plate: ${missing.join(', ')}.`

  return {
    id: part.id,
    manufacturer: part.manufacturer,
    product: part.product,
    designation: part.designation,
    member,
    label: `${part.product} ${part.designation}`,
    basis,
    basisNote,
    source: part.source,
    limits: { fbPsi: fb, fvPsi: fv, ePsi: e, depthExponent: depthExponent ?? null },
    missing,
    branded: true,
    group: GROUP_OVERRIDE.get(part.id) ?? groupOf(member),
  }
}

/**
 * THE PICKER'S GROUPS, in the order a framer reaches for them. A member is
 * filed by the first job on this list it is sold for, so a 2×10 is a joist
 * before it is a beam and a 4×6 is a beam before it is a post.
 */
export const ARENA_GROUPS = [
  'Beams and headers', 'Joists', 'Studs', 'Posts', 'Rim board', 'Plates and track', 'Masonry',
] as const

export function groupOf(m: MemberSpec): string {
  if (m.family === 'rim-board') return 'Rim board'
  if (m.family === 'cmu') return 'Masonry'
  if (m.family === 'steel-track') return 'Plates and track'
  if (m.uses.includes('joist')) return 'Joists'
  if (m.uses.includes('beam') || m.uses.includes('header')) return 'Beams and headers'
  if (m.uses.includes('post')) return 'Posts'
  if (m.uses.includes('stud')) return 'Studs'
  if (m.uses.includes('rim')) return 'Rim board'
  return 'Plates and track'
}

/**
 * Where a maker's product files itself, when its catalogue row would say
 * otherwise. LP's own cited guide is titled "OSB & LSL Rim Board": SolidStart
 * LSL is sold as a rim board, so that is the group it is found under, and its
 * card says so. It used to be kept off the bench for that reason; on 28 Nov
 * Mitchell asked for every component in the Arena, so it runs on LP's figures
 * and the card names it as the rim board it is.
 */
const GROUP_OVERRIDE: ReadonlyMap<string, string> = new Map([
  ['lp-lsl-1_35e-1_3_4x9-1_2', 'Rim board'],
])

/** Nothing is off the bench any more (28 Nov). Kept so callers still compile. */
export function benchExclusion(_id: string): string | null {
  return null
}

/** Specimen id for one of the app's own generic sizes. */
export const genericId = (memberId: string) => `member:${memberId}`

/**
 * One of the app's own sizes, on the bench. The app carries no rated figures
 * for its generic members — no Fb, Fv or E of its own — and a figure is never
 * invented, so a generic member can be picked and loaded but has nothing to
 * fail against: it holds, and says so.
 */
export function genericSpecimen(m: MemberSpec): ArenaSpecimen {
  return {
    id: genericId(m.id),
    manufacturer: '',
    product: m.name,
    designation: m.grades[0] ?? '',
    member: m,
    label: m.name,
    basis: 'insufficient',
    basisNote: 'No rated figures for this member in the app — no limit to fail against, so it holds.',
    source: { label: 'ThePrints3D member catalogue', url: '' },
    limits: { fbPsi: null, fvPsi: null, ePsi: null, depthExponent: null },
    missing: ['Bending stress (Fb)', 'Shear stress (Fv)', 'Modulus of elasticity (E)'],
    branded: false,
    group: groupOf(m),
  }
}

/**
 * The whole bench: every maker's part, then every member in the catalogue that
 * is not already one of theirs. Makers' parts run on the maker's published
 * figures; the app's own sizes have none and hold. The picker files them by
 * type and puts the branded ones first in each group.
 */
export function arenaRoster(): ArenaSpecimen[] {
  const branded = MANUFACTURER_PARTS.map(specimenFor)
  const taken = new Set(MANUFACTURER_PARTS.map((p) => p.memberId))
  const generic = MEMBERS.filter((m) => !taken.has(m.id)).map(genericSpecimen)
  return [...branded, ...generic]
}

/** The parts that can actually be run to a failure today. */
export function rateableSpecimens(): ArenaSpecimen[] {
  return arenaRoster().filter(isRateable)
}

/** Stand-in section for a part with no catalogue row, so the card can still be
 *  drawn and still say why it is not on the bench. */
const PLACEHOLDER_MEMBER: MemberSpec = {
  id: 'arena-missing-member', family: 'sawn', size: '—', name: '—',
  widthIn: 0, depthIn: 0, uses: [], grades: [], stockLengthsFt: [],
}
