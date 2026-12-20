/**
 * DESCRIBE IT — reading a plain trade description into answers for the General.
 *
 *   "24 by 30 garage, 9 foot walls, 2x6 at 16, 4/12 gable, overhead door on
 *    the front, man door on the left side"
 *
 * This does NOT build anything and it does not replace the General. It reads
 * what the user said, fills in the General's answers that the words settle,
 * and leaves everything else blank so the General asks for it the way it
 * always does. A blank is always better than a guess here: a guessed answer is
 * a wrong building the user has to notice, a blank is one more question.
 *
 * FULLY OFFLINE, RULE-BASED. No model, no network. Trade shorthand is a small,
 * regular language — sizes, spacings, pitches, a short list of door and window
 * words, and a wall to put them on — and a set of patterns reads it reliably.
 *
 * HOW IT READS
 *   1. Normalise: lower case, spoken numbers to digits ("two by six at
 *      sixteen" → "2 by 6 at 16"), units to one spelling (9 foot → 9ft,
 *      24' → 24ft), "4 and 12" / "four twelve pitch" → 4/12.
 *   2. Extract, most specific pattern first. Each pattern CONSUMES the words it
 *      matched, so "16x7 overhead" is taken as a door before the footprint
 *      pattern ever sees "16x7", and "2x10 joists" is a floor before the stud
 *      pattern sees "2x10".
 *   3. Whatever is left that is not filler ("um", "the", "I want") goes in the
 *      "Didn't catch" list, word for word, so the user sees exactly what was
 *      not used. Nothing is silently dropped.
 *
 * Speech output has no commas, so nothing here depends on punctuation: every
 * pattern works on one long run-on line just as well as on a typed list.
 *
 * Pure and side-effect free — the UI hands it a string and renders the result.
 */

import type { AptExtra } from './apartmentPlan'
import type { DigKind, DigSides, DigStage } from '../excavation'
import { STYLE_RE, applyHouseStyle, isTallStyle, styleOfMatch, type HouseStyle, type HouseStyleId } from './houseStyles'

const MM_PER_FT = 304.8
const MM_PER_IN = 25.4

// ─── Output types ────────────────────────────────────────────────────────────

/** A wall as the user named it. 'side' means "a side wall, but which one?" */
export type WallRef =
  | 'front' | 'back' | 'left' | 'right'
  | 'north' | 'south' | 'east' | 'west'
  | 'side'

export type OpeningKind = 'overhead' | 'door' | 'double-door' | 'slider' | 'window'

export interface DescribedOpening {
  kind: OpeningKind
  /** How many on THIS wall. */
  count: number
  /** Null when no wall was said — the General asks. */
  wall: WallRef | null
  /** Only when the user gave a size; otherwise the standard size is used. */
  widthMm?: number
  heightMm?: number
}

export type RoofType = 'gable' | 'hip' | 'shed' | 'flat' | 'gambrel' | 'saltbox' | 'truss' | 'qdeck'

/** A roof with no pitch to ask: flat, or a steel deck (Q-deck). */
export function isFlatRoofType(t: RoofType | undefined): boolean {
  return t === 'flat' || t === 'qdeck'
}
export type FloorType = 'slab' | 'joists' | 'i-joist' | 'skids' | 'none'
export type SteelWidth = '1-5/8' | '2-1/2' | '3-5/8' | '6' | '8'

export interface DescribeSpec {
  /** Outside face to outside face. First number is the front wall. */
  footprint?: { widthMm: number; depthMm: number }
  /**
   * The user named a shape that is not a rectangle ("L-shaped", "octagon").
   * Rectangles are all a description can build; anything else is drawn.
   */
  shape?: string
  /**
   * The user chose to draw that shape. The rest of the questions carry on and
   * everything they settle is applied when the drawn outline is framed.
   */
  outlineByHand?: boolean
  /**
   * A multi-family building whose outline is drawn by hand: any shape, not
   * only a bar, an L, a U or a T. It is still multi-family (podium, parkade,
   * storeys); its suites are laid out space by space on the drawing.
   */
  aptDrawn?: boolean
  /**
   * A building that is neither a house nor multi-family, said to have more
   * than two storeys ("4 storey building"). Its shell is carried up that many
   * storeys, each on its own deck.
   */
  buildingStoreys?: number
  /**
   * A building of three storeys or more that is not a house: 'open' when the
   * user said its floors stay open (no suites). Asked, because "4 storey
   * building" on a job site nearly always means suites.
   */
  bldgUse?: 'open'
  wallHeightMm?: number
  material?: 'wood' | 'steel'
  /** Dimensional lumber stud size. */
  studSize?: '2x4' | '2x6' | '2x8' | '2x10' | '2x12'
  steelWidth?: SteelWidth
  /** Wall stud spacing: 16 is the norm, 24 is rare, 8 for walls that call for it. */
  studSpacingIn?: 8 | 16 | 24
  /**
   * The walls inside: a wall type key (data/members), or 'same' for whatever
   * the outside walls are. Asked on its own, because one building can be 2x8
   * outside and 2x4 in, or 2x6 all through (Mitchell, 15 Dec 2026).
   */
  insideWalls?: string
  /** Multi-family: the walls between suites and along the corridor, the same way. */
  partyWalls?: string
  /**
   * Every kind of wall's sizes, answered on the wall sizes step (data/wallKinds).
   * The first of each is what that kind is framed with. Left out, they are
   * worked out from the words (outside, inside and party walls) and the defaults.
   */
  wallSizes?: import('../../data/wallKinds').WallSizes
  roofType?: RoofType
  /** Rise per 12 of run. */
  pitch?: number
  floor?: FloorType
  /**
   * A house's excavation (services/excavation): what it is dug for, how the
   * sides of a deep dig are held, and whether it shows open or backfilled.
   */
  dig?: DigKind
  digSides?: DigSides
  digStage?: DigStage
  /** Joist member when the user named one ("2x10 joists"). */
  joistSize?: '2x6' | '2x8' | '2x10' | '2x12'
  openings: DescribedOpening[]
  /** "garage", "shop", "house"… — a name for the project and a hint for suggested answers. */
  buildingType?: string
  /** A house: how many storeys (a description builds one or two). */
  storeys?: 1 | 2
  /** A house: bedrooms, which size and lay out the plan. */
  bedrooms?: number
  /** A house: bathrooms as said ("2.5 bath"). Shown back; the plan sets the real count. */
  bathrooms?: number
  /**
   * A house's attached garage. `cars` is undefined when a garage was named
   * without a size ("with a garage") — the General asks. 0 is no garage.
   */
  garage?: { cars?: 0 | 1 | 2 | 3; side?: 'left' | 'right'; /** Garage front back from the house front, mm. Left out, 2'. */ setbackMm?: number }
  /**
   * A house: which wall is the front, the long side or the narrow end. Asked
   * on its own picker; a footprint given says it already (front wall first),
   * so answering this turns the footprint round to match.
   */
  frontWall?: 'long' | 'narrow'
  /**
   * A house: what marks the front door from outside (services/describe/
   * housePlan): a covered porch, a stoop with steps, or the door alone.
   */
  entry?: 'porch' | 'stoop' | 'door'
  /**
   * A house: lay out rooms, doors and windows from framing practice, or just
   * stand the outside walls. Only ever set by the user answering.
   */
  /** hand: a multi-family building's suites are laid out by the user, space by space. */
  layout?: 'rooms' | 'shell' | 'hand'
  /** Multi-family: wood storeys (1–6), said as "four storey apartment". */
  aptStoreys?: number
  /** Multi-family: a concrete podium / parkade under the wood storeys. */
  podium?: boolean
  /**
   * Multi-family, unless podium is false: the ground floor is a storey of
   * suites in steel stud (the default) or a cast concrete podium.
   */
  groundFloor?: 'steel' | 'concrete'
  /** Multi-family: parkade levels below grade under the podium (1 to 3: P1 to P3). */
  parkadeLevels?: number
  /** Multi-family: ways into the parkade, 1 to 3, each a gate (and a ramp
   *  from grade when the parkade is below it). */
  parkadeEntrances?: number
  /** Multi-family: the doors off the parkade. Left out, pressed steel in a 3-piece frame; plain, as the plan lays them out. */
  parkadeDoors?: 'steel' | 'plain'
  /** Multi-family: floors from grade up with a window in the exit stairs. 0 is none; left out, every floor. */
  stairWindowFloors?: number
  /** Multi-family, a straight building: how the ramps between parkade levels run (apartmentPlan AptRampLayout); left out, stacked. */
  parkadeRamps?: 'stacked' | 'switchback' | 'split'
  /** Multi-family, a straight building: the elevator in the centre, on the corridor; left out, at the front behind a lobby. */
  elevatorAt?: 'front' | 'centre'
  /** Multi-family, an L, U or T: what goes across the front where the wings meet, above the lobby. Left out, suites. */
  aptJoint?: 'suites' | 'common'
  /** Multi-family: what is at the main entrance (services/describe/mainEntry). */
  aptEntry?: 'vestibule' | 'lobby' | 'door'
  /** Multi-family, a straight building: the main entrance in the west end wall; left out, the front. */
  aptEntryWall?: 'front' | 'end'
  /** What goes under the sill plates on the concrete (services/sillSeal). */
  sillSeal?: 'gasket' | 'poly' | 'none'
  /** How the shear walls are held down: an end post at every end of every
   *  outside, corridor and party wall round a tie-down rod (the default) or a
   *  holdown, or none (services/shearWallEnds). */
  shearTies?: 'rods' | 'holdowns' | 'none'
  /** Multi-family: rooms and services left out of the building (all go in unless named here). */
  leaveOut?: AptExtra[]
  /** Multi-family: suites on each storey ("8 suites a floor"). */
  suitesPerFloor?: number
  /** Multi-family: suites in all ("32 units"), when said instead of per floor. */
  suitesTotal?: number
  /**
   * A house style named ("Tudor", "rancher", "brownstone"): its template filled
   * whatever the words left blank (services/describe/houseStyles).
   */
  style?: HouseStyleId
  /** The fields the style's template filled, so changing the style takes back only those. */
  styleFilled?: Array<'buildingType' | 'storeys' | 'buildingStoreys' | 'aptStoreys' | 'bldgUse' | 'roofType' | 'pitch' | 'wallHeightMm' | 'floor' | 'footprint' | 'garage' | 'entry'>
  /** Words that carry meaning we could not place. Shown, never guessed at. */
  unclear: string[]
}

// ─── Normalisation ───────────────────────────────────────────────────────────

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
}
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
}

/** "twenty four" → "24", "one hundred twenty" → "120", "two" → "2". */
function wordsToDigits(s: string): string {
  const tokens = s.split(/(\s+)/)
  const out: string[] = []
  let i = 0
  while (i < tokens.length) {
    const t = tokens[i]
    const isNum = (w: string | undefined) => !!w && (w in ONES || w in TENS || w === 'hundred')
    if (!isNum(t)) { out.push(t); i++; continue }
    // Read a run of number words, separated only by whitespace.
    let total = 0, current = 0, j = i, lastNumIdx = i
    while (j < tokens.length) {
      const w = tokens[j]
      if (/^\s+$/.test(w)) { j++; continue }
      if (w in ONES) {
        // "two six" is two numbers (as in "two by six" without the "by"), not 8.
        if (current % 10 !== 0 || (current > 0 && current < 20)) break
        current += ONES[w]
      } else if (w in TENS) {
        if (current !== 0 && current % 100 !== 0) break
        current += TENS[w]
      } else if (w === 'hundred') {
        current = (current || 1) * 100
      } else break
      lastNumIdx = j
      j++
    }
    total += current
    out.push(String(total))
    i = lastNumIdx + 1
  }
  return out.join('')
}

/** Mixed fractions an inch or a foot is written in: "3-5/8" → 3.625, "9 1/2" → 9.5. */
function fractionsToDecimals(s: string): string {
  return s
    .replace(/\b(\d+)[ -](\d+)\/(2|4|8|16)\b/g, (m, w, n, d) =>
      +n < +d ? String(+w + +n / +d) : m)
    .replace(/(^|[^\d/.])(1|3|5|7|9|11|13|15)\/(2|4|8|16)\b/g, (m, pre, n, d) =>
      +n < +d ? `${pre}${+n / +d}` : m)
}

const N = String.raw`\d+(?:\.\d+)?`

/**
 * One spelling for everything. Kept separate and exported so the tests can
 * show exactly what a messy phrase turns into.
 */
export function normalizeDescription(raw: string): string {
  let s = ` ${raw.toLowerCase()} `
  s = s
    .replace(/[’‘`]/g, "'")
    .replace(/[”“]/g, '"')
    .replace(/[×*]/g, ' x ')
    .replace(/\bo\.\s?c\.?/g, ' oc ')
    .replace(/\bon[ -]cent(?:er|re)s?\b/g, ' oc ')
    // An elevator in the centre is a place, not a spacing: kept as "middle".
    .replace(/\b(elevators?|lifts?)((?:\s+(?:shafts?|cores?))?\s+(?:is\s+|goes\s+|sits\s+)?(?:in|at)\s+(?:the\s+)?)cent(?:er|re)\b/g, '$1$2middle')
    .replace(/\bcent(?:er|re)\s+(elevators?|lifts?)\b/g, 'middle $1')
    .replace(/\bcent(?:er|re)s?\b/g, ' oc ')
    // Hyphens between words are spaces ("twenty-four", "l-shaped", "lean-to");
    // hyphens in numbers ("3-5/8") are kept for the fraction step.
    .replace(/([a-z])-(?=[a-z])/g, '$1 ')
    // Speech recogniser homophones, only where they can only mean a number.
    .replace(/\b(?:to|too)\s+by\b/g, 'two by')
    .replace(/\bby\s+(?:for|fore)\b/g, 'by four')
    .replace(/\b(\d+)\s*(?:x|by)\s*(?:for|fore)\b/g, '$1 by 4')
  s = wordsToDigits(s)
  s = s
    // "a pair of" is a count; "a dozen" is not something anyone frames.
    .replace(/\ba pair of\b|\bpair of\b/g, ' 2 ')
    .replace(new RegExp(String.raw`(${N})\s+and\s+a\s+half\b`, 'g'), (_m, n) => String(+n + 0.5))
    .replace(new RegExp(String.raw`(${N})\s+and\s+a\s+quarter\b`, 'g'), (_m, n) => String(+n + 0.25))
  s = fractionsToDecimals(s)
  s = s
    // Pitch, every way it gets said: 4/12, 4:12, 4 in 12, 4 and 12, 4 on 12, 4 over 12.
    .replace(new RegExp(String.raw`(?<![\d.])(\d{1,2}(?:\.\d+)?)\s*(?:/|:|\s+in\s+|\s+and\s+|\s+on\s+|\s+over\s+)\s*12\b(?!\s*(?:ft|in|m\b|mm|x|by|oc))`, 'g'), ' $1/12 ')
    // "4 12 pitch", "gable 4 12" — spoken with nothing between.
    .replace(/(?<![\d.])(\d{1,2})\s+12\b(?=\s*(?:pitch|roof|slope))/g, ' $1/12 ')
    .replace(/\b(gable|hip|hipped|shed|gambrel|saltbox|flat)(\s+roof)?\s+(\d{1,2})\s+12\b(?!\s*(?:ft|in|m\b|mm|x|by|oc))/g, '$1$2 $3/12 ')
  s = s
    // 24'6" → 24.5ft ; 24' → 24ft ; 36" → 36in
    .replace(new RegExp(String.raw`(${N})\s*'\s*(${N})\s*"?`, 'g'), (_m, f, i) => `${+f + +i / 12}ft `)
    .replace(new RegExp(String.raw`(${N})\s*'`, 'g'), '$1ft ')
    .replace(new RegExp(String.raw`(${N})\s*"`, 'g'), '$1in ')
    // Words for units, only directly after a number.
    .replace(new RegExp(String.raw`(${N})\s*(?:feet|foot|ft)\b\.?`, 'g'), '$1ft')
    .replace(new RegExp(String.raw`(${N})\s*(?:inches|inch|in)\b\.?`, 'g'), '$1in')
    .replace(new RegExp(String.raw`(${N})\s*(?:millimet(?:er|re)s?|mm)\b`, 'g'), '$1mm')
    .replace(new RegExp(String.raw`(${N})\s*(?:centimet(?:er|re)s?|cm)\b`, 'g'), '$1cm')
    .replace(new RegExp(String.raw`(${N})\s*(?:met(?:er|re)s?|m)\b`, 'g'), '$1m')
    // "9ft 6in" / "9ft 6" → 9.5ft (only when the inches can be inches)
    .replace(new RegExp(String.raw`(${N})ft\s+(\d{1,2}(?:\.\d+)?)(?:in)?(?!\s*(?:x|by|ft|m\b|mm|cm|\d|/|:|oc|pitch))`, 'g'),
      (m, f, i) => (+i < 12 ? `${+f + +i / 12}ft` : m))
    // Wall lists, so one opening phrase can name two walls.
    .replace(/\b(?:on\s+)?(?:both|each|either)\s+sides?\b/g, (m) => (/either/.test(m) ? m : ' left+right '))
    .replace(/\b(?:on\s+)?(?:all|every)\s+(?:4\s+)?(?:sides|walls)\b/g, ' front+back+left+right ')
    .replace(/\b(front|back|rear|left|right|north|south|east|west)(?:\s+(?:side|wall))?\s+and\s+(?:the\s+)?(front|back|rear|left|right|north|south|east|west)\b/g, '$1+$2')
    .replace(/\s+/g, ' ')
  return s.trim()
}

// ─── Extraction machinery ────────────────────────────────────────────────────

/** A string with a mask: matched spans are consumed and never matched twice. */
class Reader {
  readonly s: string
  private used: boolean[]
  constructor(s: string) {
    this.s = s
    this.used = new Array(s.length).fill(false)
  }
  /** Run `re` (global) over the text; `on` returns true to consume the match. */
  take(re: RegExp, on: (m: RegExpExecArray) => boolean | void): void {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')
    let m: RegExpExecArray | null
    while ((m = g.exec(this.s)) !== null) {
      if (m[0].length === 0) { g.lastIndex++; continue }
      const a = m.index, b = a + m[0].length
      if (this.used.slice(a, b).some(Boolean)) {
        // Overlaps something already read: try again one character on.
        g.lastIndex = a + 1
        continue
      }
      if (on(m) !== false) this.used.fill(true, a, b)
    }
  }
  consume(a: number, b: number) { this.used.fill(true, a, b) }
  isFree(a: number, b: number) { return !this.used.slice(a, b).some(Boolean) }
  /** The text that nothing read, as runs of words. */
  leftovers(): string[] {
    const runs: string[] = []
    let cur = ''
    for (let i = 0; i < this.s.length; i++) {
      if (this.used[i]) { if (cur.trim()) runs.push(cur); cur = ''; continue }
      cur += this.s[i]
    }
    if (cur.trim()) runs.push(cur)
    return runs
  }
}

/** Filler — said, but carries nothing the build needs. Never reported. */
const FILLER = new Set([
  'a', 'an', 'the', 'with', 'and', 'on', 'in', 'at', 'of', 'to', 'for', 'is', 'are', 'be', 'it', 'its',
  "it's", 'my', 'i', "i'm", 'im', 'we', 'want', 'wanna', 'need', 'would', 'like', 'build', 'building',
  'make', 'me', 'us', "let's", 'lets', 'please', 'um', 'uh', 'umm', 'er', 'ah', 'okay', 'ok', 'so', 'just',
  'about', 'around', 'roughly', 'approx', 'approximately', 'then', 'also', 'plus', 'roof', 'style',
  'new', 'standard', 'regular', 'normal', 'got', 'have', 'has', 'there', 'that', 'this', 'one', 'some',
  'put', 'going', 'gonna', 'do', 'go', 'should', 'will', 'can', 'could', 'all', 'wide', 'long', 'deep',
  'high', 'tall', 'framed', 'framing', 'frame', 'studs', 'stud', 'walls', 'wall', 'by', 'x', 'pitch',
  'oc', 'up', 'out', 'here', 'yeah', 'yes', 'hey', 'hi', 'thanks', 'thank', 'you', 'basically',
  'something', 'kind', 'sort', 'really', 'nice', 'simple', 'plain', 'size', 'sized', 'single', 'storey',
  'story', 'level', 'floor', 'floors', 'side', 'sides',
])

/** Turn one leftover run into a "Didn't catch" phrase, or nothing if it is all filler. */
function cleanLeftover(run: string): string | null {
  const words = run.replace(/[,.;:!?()]+/g, ' ').split(/\s+/).filter(Boolean)
  // Trim filler off both ends; keep it in the middle so the phrase reads as said.
  while (words.length && FILLER.has(words[0])) words.shift()
  while (words.length && FILLER.has(words[words.length - 1])) words.pop()
  if (words.length === 0) return null
  if (words.every((w) => FILLER.has(w) || /^[+/&-]+$/.test(w))) return null
  return words.join(' ')
}

// ─── Units ───────────────────────────────────────────────────────────────────

type Unit = 'ft' | 'in' | 'm' | 'mm' | 'cm' | undefined

function toMm(n: number, unit: Unit, bare: 'ft' | 'in'): number {
  switch (unit) {
    case 'ft': return n * MM_PER_FT
    case 'in': return n * MM_PER_IN
    case 'm': return n * 1000
    case 'cm': return n * 10
    case 'mm': return n
    default:
      // A bare four-figure number is millimetres on any drawing (7200 x 9000).
      if (n >= 1000) return n
      return n * (bare === 'ft' ? MM_PER_FT : MM_PER_IN)
  }
}

const U = String.raw`(ft|in|mm|cm|m)?`

// ─── Vocabulary ──────────────────────────────────────────────────────────────

const WALL_WORD = String.raw`(?:front|back|rear|left|right|north|south|east|west|side|street)`
/** A wall list after normalisation: "front", "left+right", "front+back+left+right". */
const WALL_LIST = String.raw`${WALL_WORD}(?:\+${WALL_WORD})*`

function wallOf(w: string): WallRef | null {
  switch (w) {
    case 'front': case 'street': return 'front'
    case 'back': case 'rear': return 'back'
    case 'left': return 'left'
    case 'right': return 'right'
    case 'north': return 'north'
    case 'south': return 'south'
    case 'east': return 'east'
    case 'west': return 'west'
    case 'side': return 'side'
    default: return null
  }
}

/** Opening words, longest first so "garage door" is not read as "door". */
const KIND_PATTERNS: Array<{ re: string; kind: OpeningKind }> = [
  { re: String.raw`overheads?(?:\s+garage)?(?:\s+doors?)?|garage\s+doors?|roll\s?up(?:\s+doors?)?|roller\s+doors?|o\s?h\s+doors?|bay\s+doors?`, kind: 'overhead' },
  { re: String.raw`sliding\s+(?:glass\s+|patio\s+)?doors?|patio\s+(?:sliders?|doors?)|sliders?`, kind: 'slider' },
  { re: String.raw`double\s+(?:entry\s+|man\s+)?doors?|french\s+doors?`, kind: 'double-door' },
  { re: String.raw`man\s?doors?|entry\s+doors?|entrance\s+doors?|service\s+doors?|walk\s?in\s+doors?|walk\s+doors?|people\s+doors?|personnel\s+doors?|exterior\s+doors?|doors?`, kind: 'door' },
  { re: String.raw`windows?`, kind: 'window' },
]
const KIND_ALT = KIND_PATTERNS.map((k) => `(?:${k.re})`).join('|')

function kindOf(text: string): OpeningKind {
  for (const k of KIND_PATTERNS) if (new RegExp(`^(?:${k.re})$`).test(text.trim())) return k.kind
  return 'door'
}

/** Adjectives people put in front of a door that we hear but do not model. */
const DOOR_ADJ = String.raw`insulated|steel|metal|glass|wood|wooden|fibreglass|fiberglass|small|big|large|wide|tall|new|single|commercial`

// ─── The parser ──────────────────────────────────────────────────────────────

export function parseDescription(raw: string): DescribeSpec {
  const spec: DescribeSpec = { openings: [], unclear: [] }
  const text = normalizeDescription(raw ?? '')
  if (!text) return spec
  const r = new Reader(text)
  const note = (s: string) => { if (s && !spec.unclear.includes(s)) spec.unclear.push(s) }

  // ── 0. Phrases that look like they belong to something else but do not. ──
  // "gable end" names a wall that depends on which way the ridge runs; reading
  // it as "the roof is a gable" would be a guess about something else entirely.
  r.take(/\b(?:on\s+)?(?:the\s+)?gable\s+ends?\b/, (m) => { note(m[0].replace(/^(on\s+)?(the\s+)?/, '')); })

  // ── 0a. A house style by name ("Tudor", "Cape Cod", "brownstone"). Read
  // first so its words are not split up by anything after; its template is
  // applied at the end, filling only what the rest of the words left blank. ──
  let style: HouseStyle | undefined
  r.take(STYLE_RE, (m) => {
    const s = styleOfMatch(m)
    if (!s) return false
    if (style && style.id !== s.id) { note(`${m[0]} (one style at a time; kept ${style.label})`); return }
    style = s
  })
  /** A style that is laid out as a house, so "with a garage" is the house's garage. */
  const houseStyle = !!style && !isTallStyle(style.id)

  // ── 0b. A multi-family building: before the house rules, which stop at two
  // storeys, and before openings, so "suite entry doors" is not read as one. ──
  const APT_RE = /\b(?:apartments?|condos?|condominiums?|multi\s*-?\s*family|multi\s*-?\s*res(?:idential)?|rental\s+building|walk\s*-?\s*up|mid\s*-?\s*rise|(?:four|six|eight)plex|suites?|units?\s+(?:a|per)\s+(?:floor|storey|level)|\d{1,3}\s+(?:rental\s+)?units?|podium|parkade)\b/
  if (APT_RE.test(text)) {
    spec.buildingType = spec.buildingType ?? 'apartment'
    r.take(/\b(?:apartments?|condos?|condominiums?|multi\s*-?\s*family|multi\s*-?\s*res(?:idential)?|rental\s+building|walk\s*-?\s*up|mid\s*-?\s*rise)(?:\s+(?:building|block))?\b/, () => { spec.buildingType = 'apartment' })
    // Windows in the exit stairs: none, or only the lower floors. Before the
    // storey count, which would read "first 2 floors" as the building's.
    const STAIRS = String.raw`(?:exit\s+)?stair\s*(?:wells?|s|cases?)?`
    const SW = String.raw`(?:${STAIRS}\s+(?:landing\s+)?windows?|windows?\s+(?:in|on)\s+(?:the\s+)?${STAIRS})`
    r.take(new RegExp(String.raw`\b${SW}\s+(?:only\s+)?(?:on|for)\s+(?:only\s+)?(?:the\s+)?(?:first|bottom|lower|lowest)\s+(?:(\d)\s+)?(?:floors?|stor(?:e)?(?:y|ies|ys)|levels?)(?:\s+only)?\b`), (m) => {
      const many = /(?:floors|stories|storeys|storys|levels)(?:\s+only)?$/.test(m[0])
      spec.stairWindowFloors = m[1] ? +m[1] : many ? 2 : 1
    })
    r.take(new RegExp(String.raw`\b${SW}\s+on\s+(?:every|each|all)\s+(?:the\s+)?(?:floors?|stor(?:e)?(?:y|ies|ys)|levels?)\b`), () => { delete spec.stairWindowFloors })
    // "elevator in the centre", "centre elevator core", "lift shaft in the middle of the building".
    const LIFT = String.raw`(?:elevators?|lifts?)(?:\s+(?:shafts?|cores?))?`
    const MID = String.raw`(?:centre|center|middle|central)`
    r.take(new RegExp(String.raw`\b(?:${LIFT}\s+(?:is\s+|goes\s+|sits\s+)?(?:in|at)\s+(?:the\s+)?${MID}(?:\s+of\s+the\s+building)?|(?:a\s+)?${MID}\s+${LIFT})\b`), () => { spec.elevatorAt = 'centre' })
    // Where the wings meet: "a common room on every floor", "amenity room on each floor".
    r.take(/\b(?:an?\s+)?(?:common|amenity|lounge)\s+rooms?\s+(?:on\s+)?(?:every|each|all\s+the)\s+(?:floors?|stor(?:e)?(?:y|ies|ys)|levels?)\b/, () => { spec.aptJoint = 'common' })
    // The parkade ramps: "switchback ramps", "scissor ramps", "separate in and
    // out ramps", "one-way ramps", "stacked ramps".
    const RAMPS = String.raw`(?:parkade\s+|parking\s+)?ramps?`
    r.take(new RegExp(String.raw`\b(?:switch\s*-?\s*back|scissor)\s+${RAMPS}\b`), () => { spec.parkadeRamps = 'switchback' })
    r.take(new RegExp(String.raw`\b(?:separate\s+(?:in\s+and\s+out|entry\s+and\s+exit|up\s+and\s+down|entrance\s+and\s+exit)|(?:one|1)\s*-?\s*way)\s+${RAMPS}\b`), () => { spec.parkadeRamps = 'split' })
    r.take(new RegExp(String.raw`\bstacked\s+${RAMPS}\b`), () => { spec.parkadeRamps = 'stacked' })
    // The main entrance: "with a vestibule", "no vestibule", "no lobby",
    // "entrance on the end".
    r.take(/\bno\s+(?:entry\s+)?vestibule\b/, () => { spec.aptEntry = 'lobby' })
    r.take(/\bno\s+lobby\b/, () => { spec.aptEntry = 'door' })
    r.take(/\b(?:an?\s+)?(?:entry\s+|entrance\s+)?vestibule\b/, () => { spec.aptEntry = spec.aptEntry ?? 'vestibule' })
    r.take(/\b(?:main\s+|front\s+)?(?:entrance|entry)\s+(?:is\s+)?(?:on|in|at)\s+(?:the\s+)?(?:west\s+|side\s+)?end(?:\s+wall)?\b/, () => { spec.aptEntryWall = 'end' })
    // "no bike room", "no garbage room or standpipes": left out. Named without
    // the "no", they go in, as they do anyway.
    const EXTRA: Array<[AptExtra, string]> = [
      ['garbage', String.raw`(?:garbage|recycling|trash)(?:\s*(?:\/|and|&)\s*recycling)?\s+rooms?`],
      ['bikes', String.raw`(?:bike|bicycle)\s+(?:rooms?|storage)`],
      ['service-rooms', String.raw`(?:service\s+rooms?|electrical\s*(?:\/|and|or|&)\s*mechanical\s+rooms?|mechanical\s*(?:\/|and|or|&)\s*electrical\s+rooms?)`],
      ['closets', String.raw`electrical\s+closets?`],
      ['standpipes', String.raw`stand\s*pipes?`],
      ['extinguishers', String.raw`(?:fire\s+)?extinguishers?`],
    ]
    const ANY = `(?:${EXTRA.map(([, re]) => re).join('|')})`
    // "no bike room, garbage room or stairwell windows" leaves out all three;
    // "no bike room and a garbage room" leaves out one.
    const OUT = `(?:${ANY}|${SW})`
    r.take(new RegExp(String.raw`\b(?:no|without(?:\s+(?:an?|any))?)\s+${OUT}(?:(?:\s*,\s*${OUT})*\s*,?\s*(?:or(?:\s+an?)?|and)\s+(?:no\s+)?${OUT})*`), (m) => {
      if (new RegExp(SW).test(m[0])) spec.stairWindowFloors = 0
      const out = EXTRA.filter(([, re]) => new RegExp(re).test(m[0])).map(([k]) => k)
      if (out.length) spec.leaveOut = [...new Set([...(spec.leaveOut ?? []), ...out])]
    })
    r.take(new RegExp(String.raw`\b(?:with\s+)?(?:an?\s+)?${ANY}`), () => {})
    // "a 2 level parkade", "two levels of underground parking", "3 storey
    // parkade": levels BELOW grade, under the podium. Taken before the storey
    // count, which would read "2 level" as the building's storeys.
    const WORD_N: Record<string, number> = { one: 1, two: 2, three: 3, single: 1, double: 2, triple: 3 }
    const levelsN = (w: string) => WORD_N[w.toLowerCase()] ?? +w
    r.take(/\b(?:(?:on|over|above)\s+)?(?:an?\s+|the\s+)?(\d|one|two|three|single|double|triple)\s*-?\s*(?:levels?|stor(?:e)?(?:y|ies|ys)|floors?|decks?)\s+(?:of\s+)?(?:an?\s+)?(?:underground\s+|below\s*-?\s*grade\s+)?(?:parkade|parking(?:\s+garage)?|garage)\b/, (m) => {
      const n = levelsN(m[1])
      if (n < 1 || n > 3) { note(`${m[0]} (three parkade levels at most)`); return }
      spec.parkadeLevels = n
      spec.podium = true
    })
    r.take(/\b(?:parkade|underground\s+parking)\s+(\d|one|two|three)\s+(?:levels?|stor(?:e)?(?:y|ies|ys)|floors?)\s+(?:deep|down|below(?:\s+grade)?)\b/, (m) => {
      const n = levelsN(m[1])
      if (n < 1 || n > 3) { note(`${m[0]} (three parkade levels at most)`); return }
      spec.parkadeLevels = n
      spec.podium = true
    })
    r.take(/\b(\d{1,2})\s*-?\s*(?:stor(?:e)?(?:y|ies|ys)|levels?|floors?)\b(?!\s+(?:of|on)\b)/, (m) => {
      const n = +m[1]
      if (n < 1 || n > 7) { note(`${m[0]} (six wood storeys at most)`); return }
      spec.aptStoreys = n
    })
    r.take(/\b(?:no|without\s+an?)\s+(?:parkade|underground\s+parking|parking\s+garage)\b/, () => { spec.parkadeLevels = 0 })
    r.take(/\b(?:no|without\s+an?)\s+(?:concrete\s+)?podium\b/, () => { spec.podium = false })
    // A parkade named with no count is one level below grade: asking for a
    // parkade and getting none drew nothing under the podium.
    r.take(/\b(?:(?:on|over|above)\s+)?(?:an?\s+|the\s+)?(?:concrete\s+)?(?:parkade|underground\s+(?:parking|garage)|parking\s+garage)\b/, () => { spec.podium = true; spec.parkadeLevels = spec.parkadeLevels ?? 1 })
    // "steel stud ground floor", "first floor steel stud": suites in steel at
    // grade, the wood storeys over them.
    r.take(/\b(?:steel\s*-?\s*(?:stud|framed?)|steel)\s+(?:ground|first|main|bottom)\s+(?:floor|storey|story|level)\b|\b(?:ground|first|main|bottom)\s+(?:floor|storey|story|level)\s+(?:(?:is|in|of)\s+)?steel(?:\s*-?\s*(?:stud|framed?))?\b/, () => { spec.podium = true; spec.groundFloor = 'steel' })
    r.take(/\b(?:(?:on|over|above)\s+)?(?:an?\s+|the\s+)?(?:concrete\s+)?(?:podium|concrete\s+base)\b/, () => { spec.podium = true; spec.groundFloor = 'concrete' })
    r.take(/\b(\d{1,2})\s+(?:suites?|units?|apartments?|doors?)\s+(?:a|per|each|on\s+each|every)\s+(?:floor|storey|story|level)\b/, (m) => { spec.suitesPerFloor = +m[1] })
    r.take(/\b(\d{1,3})\s+(?:suites?|units?)\b/, (m) => { spec.suitesTotal = +m[1] })
    // "wood frame" on a mid-rise is the default; take it so it is not unclear.
    r.take(/\b(?:wood\s*-?\s*frame(?:d)?|stick\s*-?\s*built)\b/, () => {})
  }

  // ── 1. Openings: count, size, kind, wall. Before anything that reads sizes. ──
  const SIZE_PAIR = String.raw`(${N})\s*${U}\s*(?:x|by)\s*(${N})\s*${U}`
  const DOOR_CODE = String.raw`([1-9])([0-9])([6-9])([0-9])` // 3068 = 3'0" x 6'8"
  const openingRe = new RegExp(
    String.raw`(?:\b(${WALL_LIST})\s+)?` +                                  // 1 wall before
    String.raw`(?:\b(\d{1,2}|a|an|one)\s+)?` +                              // 2 count
    String.raw`(?:(?:${SIZE_PAIR})\s+|\b${DOOR_CODE}\s+|(${N})(ft|in|mm|cm|m)?\s+)?` + // 3-6 pair, 7-10 code, 11-12 single
    String.raw`((?:(?:${DOOR_ADJ})\s+)*)` +                                  // 13 adjectives
    String.raw`\b(${KIND_ALT})\b` +                                          // 14 kind
    String.raw`(?:\s+(?:${SIZE_PAIR}))?` +                                   // 15-18 size after ("door 36x80")
    String.raw`(?:\s+(?:(?:on|in|at|along|to|into)\s+)?(?:the\s+)?(?:(?:left|right)\s+hand\s+)?(${WALL_LIST})(?:\s+(?:hand\s+)?(?:side|wall|end|elevation)s?)?\b)?`, // 19 wall after
    'g')

  r.take(openingRe, (m) => {
    const kindText = m[14]
    const kind = kindOf(kindText)
    // "windows" with no number: how many is the General's question, so the
    // count is left at 0 rather than guessed. "a window" / "one window" is 1.
    const plural = /s$/.test(kindText.trim())
    const c = m[2]
    let count = c && /^\d+$/.test(c) ? +c : c ? 1 : plural ? 0 : 1

    let widthMm: number | undefined, heightMm: number | undefined
    const bareFor = (n: number): 'ft' | 'in' => (n <= 20 ? 'ft' : 'in')
    if (m[3]) {
      const a = +m[3], b = +m[5]
      widthMm = toMm(a, (m[4] as Unit) ?? (m[6] as Unit), bareFor(a))
      heightMm = toMm(b, (m[6] as Unit) ?? (m[4] as Unit), bareFor(b))
    } else if (m[7]) {
      widthMm = (+m[7] * 12 + +m[8]) * MM_PER_IN
      heightMm = (+m[9] * 12 + +m[10]) * MM_PER_IN
    } else if (m[11]) {
      const n = +m[11]
      const unit = m[12] as Unit
      if (unit) {
        widthMm = toMm(n, unit, 'in')
      } else if (!c && Number.isInteger(n) && n <= 9) {
        count = n                         // "2 windows"
      } else if (kind === 'overhead' && n >= 6 && n <= 30) {
        widthMm = n * MM_PER_FT          // "a 16 overhead" — overhead doors are called by feet
      } else if ((kind === 'door' || kind === 'slider' || kind === 'double-door') && n >= 24 && n <= 96) {
        widthMm = n * MM_PER_IN          // "a 36 door" — man doors are called by inches
      } else {
        note(`${m[11]}${m[12] ?? ''} (${kindText.trim()})`)
      }
    }
    if (m[15]) {
      const a = +m[15], b = +m[17]
      widthMm = toMm(a, (m[16] as Unit) ?? (m[18] as Unit), bareFor(a))
      heightMm = toMm(b, (m[18] as Unit) ?? (m[16] as Unit), bareFor(b))
    }
    const adjectives = (m[13] ?? '').trim()
    if (adjectives) note(`${adjectives} (${kindText.trim()})`)

    // "back door", "front door", "side door": a wall word straight before
    // "door" names the wall, and the door is a man door.
    const wallText = m[19] ?? m[1]
    const walls = wallText ? wallText.split('+').map(wallOf).filter((w): w is WallRef => !!w) : []
    const base = { kind, widthMm, heightMm }
    if (walls.length === 0) spec.openings.push({ ...base, count, wall: null })
    else for (const wall of walls) spec.openings.push({ ...base, count, wall })

    // "two windows on the back AND ONE ON EACH SIDE" — the same kind again.
    const after = text.slice(m.index + m[0].length)
    const more = new RegExp(String.raw`^\s*(?:and\s+|plus\s+)?(\d{1,2}|a|an|one|another)\s+(?:more\s+)?(?:(?:on|in|at|along)\s+)?(?:the\s+)?(${WALL_LIST})(?:\s+(?:side|wall|end)s?)?\b(?!\s+(?:${DOOR_ADJ}\s+)*(?:${KIND_ALT}))`).exec(after)
    if (more) {
      const n = /^\d+$/.test(more[1]) ? +more[1] : 1
      for (const w of more[2].split('+').map(wallOf)) if (w) spec.openings.push({ ...base, count: n, wall: w })
      const a = m.index + m[0].length
      r.consume(a, a + more[0].length)
    }
    return true
  })

  // ── 2. Floor joists named by size, before studs read "2x10" or "2x8". ──
  r.take(/\b2\s*(?:x|by)\s*(6|8|10|12)\s+(?:floor\s+)?joists?\b/, (m) => {
    spec.floor = 'joists'
    spec.joistSize = `2x${m[1]}` as DescribeSpec['joistSize']
  })
  r.take(/\b(?:i\s?joists?|tji'?s?|tjis|engineered\s+(?:floor\s+)?joists?)\b(?:\s+floor)?/, () => { spec.floor = 'i-joist' })

  // ── 3. Studs. ──
  // One size all through, or the inside and party walls named on their own,
  // before a bare "2x6" reads as the outside walls.
  const SIZE = String.raw`2\s*(?:x|by)\s*(4|6|8)\b(?:\s+(?:studs?|framing|framed|walls?))?`
  const everyWall = (m: RegExpExecArray) => {
    spec.studSize = `2x${m[1]}` as DescribeSpec['studSize']
    spec.insideWalls = 'same'
    spec.partyWalls = 'same'
  }
  const ALL = String.raw`(?:all|everything|every\s+wall)(?:\s+(?:of\s+)?(?:the\s+)?walls?)?(?:\s+(?:is|are|in))?`
  r.take(new RegExp(String.raw`\b${ALL}\s+${SIZE}`), everyWall)
  r.take(new RegExp(String.raw`\b${SIZE}\s+(?:throughout|everywhere|all\s+(?:through|over|around|the\s+way\s+through))\b`), everyWall)
  const INSIDE = String.raw`(?:interiors?|insides?|partitions?)(?:\s+(?:walls?|partitions?))?`
  const PARTY = String.raw`(?:party|corridor|suite\s+separation|demising)(?:\s+walls?)?`
  const JOIN = String.raw`\s+(?:(?:is|are|in|of|with|framed)\s+)*`
  const inside = (m: RegExpExecArray) => { spec.insideWalls = `wood-2x${m[1]}` }
  const party = (m: RegExpExecArray) => { spec.partyWalls = `wood-2x${m[1]}` }
  const DOUBLE = String.raw`(?:double|(?:two|2)\s+rows?\s+of)\s+2\s*(?:x|by)\s*4\b(?:\s+studs?)?`
  r.take(new RegExp(String.raw`\b${DOUBLE}\s+(?:(?:for|on)\s+)?(?:the\s+)?${PARTY}\b`), () => { spec.partyWalls = 'wood-2x4-double' })
  r.take(new RegExp(String.raw`\b${PARTY}${JOIN}${DOUBLE}`), () => { spec.partyWalls = 'wood-2x4-double' })
  // "interior 2x4" or "2x4 interior": whichever comes first in the words, the
  // name or the size, is how the whole description says it.
  const firstName = r.s.search(new RegExp(String.raw`\b(?:exterior|outside|${INSIDE}|${PARTY})\b`))
  const firstSize = r.s.search(new RegExp(String.raw`\b${SIZE}`))
  const OUTSIDE = String.raw`(?:exteriors?|outside)(?:\s+walls?)?`
  if (firstName >= 0 && firstSize >= 0) {
    const outside = (m: RegExpExecArray) => {
      if (spec.studSize && spec.studSize !== `2x${m[1]}`) return false
      spec.studSize = `2x${m[1]}` as DescribeSpec['studSize']
      return true
    }
    const pair = (name: string) => new RegExp(firstName < firstSize
      ? String.raw`\b${name}${JOIN}${SIZE}`
      : String.raw`\b${SIZE}\s+(?:(?:for|on)\s+)?(?:the\s+)?${name}\b`)
    r.take(pair(PARTY), party)
    r.take(pair(INSIDE), inside)
    r.take(pair(OUTSIDE), outside)
  }
  // 2x10 and 2x12 count as wall studs only when a wall word follows: on their
  // own they are far more often a joist, a rafter or a header.
  r.take(/\b2\s*(?:x|by)\s*(10|12)\s+(?:studs?|walls?|framing|framed|exterior(?:\s+walls?)?)\b/, (m) => {
    if (spec.studSize && spec.studSize !== `2x${m[1]}`) { note(m[0]); return }
    spec.studSize = `2x${m[1]}` as DescribeSpec['studSize']
  })
  r.take(/\b2\s*(?:x|by)\s*(4|6|8)\b(?!\s*(?:x|by|ft|in|m\b|mm))(?:\s+(?:studs?|walls?|framing|framed|exterior|construction))?/, (m) => {
    if (spec.studSize && spec.studSize !== `2x${m[1]}`) { note(m[0]); return }
    spec.studSize = `2x${m[1]}` as DescribeSpec['studSize']
  })
  const steelSize: Record<string, SteelWidth> = {
    '1.625': '1-5/8', '1.63': '1-5/8', '2.5': '2-1/2', '250': '2-1/2', '3.625': '3-5/8', '3.63': '3-5/8', '362': '3-5/8', '6': '6', '600': '6', '8': '8', '800': '8',
  }
  // "metal siding", "steel roof", "a steel building" are not steel studs: "metal"
  // only counts next to a stud word or a stud size, and "steel" never in front
  // of a word that makes it about something else.
  const NOT_STUDS = String.raw`(?!\s+(?:siding|roof|roofing|cladding|doors?|beams?|posts?|building|panels?|trim|sheeting|columns?|(?:roof\s+)?deck(?:s|ing)?))`
  r.take(new RegExp(String.raw`(?:\b(${N})(in)?\s+)?\b(?:steel${NOT_STUDS}|(?:metal|light\s+gauge|light\s+gage)(?=\s+(?:studs?|framing|framed|frame))|cfs)(?:\s+(?:studs?|framing|framed|frame|walls?))?\b(?:\s+(${N})(in)?\b)?`), (m) => {
    spec.material = 'steel'
    const size = m[1] ?? m[3]
    if (size) {
      const w = steelSize[String(+size)] ?? steelSize[size]
      if (w) spec.steelWidth = w
      else note(`${size}${m[2] ?? m[4] ?? ''} steel`)
    }
  })
  r.take(new RegExp(String.raw`\b(${N})(in)?\s+metal\b${NOT_STUDS}`), (m) => {
    const w = steelSize[String(+m[1])]
    if (!w) return false
    spec.material = 'steel'
    spec.steelWidth = w
  })
  r.take(/\b(?:wood|wooden|timber|lumber|stick\s+(?:built|framed?))(?:\s+(?:frame|framed|framing|studs?|walls?))?\b/, () => {
    if (spec.material !== 'steel') spec.material = 'wood'
  })

  // ── 4. Spacing. ──
  const takeSpacing = (raw: string, unit: string | undefined, said: string) => {
    let n = +raw
    if (unit === 'mm' || (!unit && n >= 100)) n = n / MM_PER_IN
    else if (unit === 'cm') n = (n * 10) / MM_PER_IN
    else if (unit && unit !== 'in') { note(said); return }
    // Nominal metric spacings: 400 mm is "16 inch" framing, 600 is "24".
    if (Math.abs(n - 16) < 0.6) spec.studSpacingIn = 16
    else if (Math.abs(n - 24) < 0.6) spec.studSpacingIn = 24
    else if (Math.abs(n - 8) < 0.4) spec.studSpacingIn = 8
    else note(`${said.trim()} (walls frame at 8, 16 or 24 OC)`)
  }
  r.take(new RegExp(String.raw`(?:\bat|@)\s*(${N})\s*(in|mm|cm)?(?:\s+oc)?\b(?!\s*(?:ft|m\b|x|by|/))`), (m) => takeSpacing(m[1], m[2], m[0]))
  r.take(new RegExp(String.raw`\b(${N})\s*(in|mm|cm)?\s+oc\b`), (m) => takeSpacing(m[1], m[2], m[0]))
  r.take(/\boc\b/, () => true) // a stray "OC" with its number already read

  // ── 5. Footprint. ──
  const FOOT = new RegExp(String.raw`\b(${N})\s*${U}(?:\s+(?:wide|long|deep))?\s*(?:x|by)\s*(${N})\s*${U}(?:\s+(?:wide|long|deep))?`)
  r.take(FOOT, (m) => {
    const a = +m[1], b = +m[3]
    const ua = (m[2] as Unit) ?? (m[4] as Unit), ub = (m[4] as Unit) ?? (m[2] as Unit)
    const w = toMm(a, ua, 'ft'), d = toMm(b, ub, 'ft')
    // Smaller than a closet or bigger than a city block is not a footprint.
    const ok = (v: number) => v >= 4 * MM_PER_FT && v <= 500 * MM_PER_FT
    if (spec.footprint || !ok(w) || !ok(d)) { note(m[0].trim()); return }
    spec.footprint = { widthMm: w, depthMm: d }
  })

  // ── 6. Wall height. ──
  const setHeight = (n: number, unit: Unit, said: string) => {
    const mm = toMm(n, unit, 'ft')
    if (mm < 6 * MM_PER_FT || mm > 30 * MM_PER_FT || spec.wallHeightMm) { note(said.trim()); return }
    spec.wallHeightMm = mm
  }
  const HWORDS = String.raw`(?:side\s?walls?|walls?|ceilings?|wall\s+height|ceiling\s+height|plate\s+height|plates?|eaves?)`
  r.take(new RegExp(String.raw`\b(${N})\s*${U}\s+(?:(?:tall|high)\s+)?${HWORDS}\b`), (m) => setHeight(+m[1], m[2] as Unit, m[0]))
  r.take(new RegExp(String.raw`\b${HWORDS}\s+(?:are\s+|at\s+|of\s+|is\s+|to\s+)?(${N})\s*${U}(?!\s*(?:x|by|/|oc)\s*)(?:\s+(?:tall|high))?\b`), (m) => setHeight(+m[1], m[2] as Unit, m[0]))
  r.take(new RegExp(String.raw`\b(${N})\s*(ft|m|mm)\s+(?:tall|high)\b`), (m) => setHeight(+m[1], m[2] as Unit, m[0]))

  // ── 7. Roof. ──
  r.take(new RegExp(String.raw`\b(${N})\/12\b(?:\s+(?:pitch|roof|slope))?`), (m) => {
    const p = +m[1]
    if (p <= 0 || p > 24 || spec.pitch !== undefined) { note(m[0]); return }
    spec.pitch = p
  })
  r.take(/\b(\d{1,2})\s+pitch\b/, (m) => {
    if (spec.pitch !== undefined) { note(m[0]); return }
    spec.pitch = +m[1]
  })
  const ROOF: Array<[RegExp, RoofType]> = [
    [/\bgable(?:\s+(?:style\s+)?roof)?\b/, 'gable'],
    [/\bhip(?:ped)?(?:\s+(?:style\s+)?roof)?\b/, 'hip'],
    [/\b(?:shed\s+(?:style\s+)?roof|lean\s+to(?:\s+roof)?|mono\s?(?:slope|pitch)(?:\s+roof)?|single\s+slope(?:\s+roof)?)\b/, 'shed'],
    // Before flat: "a flat q-deck roof" is the deck. Said as "q deck",
    // "qdec", "steel deck" or "metal deck roof".
    [/\b(?:q\s*-?\s*de(?:ck|c|k)s?|(?:steel|metal)\s+(?:roof\s+)?deck(?:ing)?)(?:\s+roof(?:ing)?)?\b/, 'qdeck'],
    [/\bflat(?:\s+roof)?\b/, 'flat'],
    [/\bgambrel(?:\s+roof)?\b|\bbarn\s+roof\b/, 'gambrel'],
    [/\bsalt\s?box(?:\s+roof)?\b/, 'saltbox'],
    [/\btruss(?:es|ed)?(?:\s+roof)?\b/, 'truss'],
  ]
  for (const [re, type] of ROOF) {
    r.take(re, (m) => {
      if (spec.roofType && spec.roofType !== type) { note(m[0]); return }
      spec.roofType = type
    })
  }

  // ── 8. Floor, and what the house is dug for. A basement carries its main
  // floor on joists, so it is read first. ──
  r.take(/\b(?:(?:full|walk-?out|daylight)\s+)?basement\b/, () => {
    spec.dig = spec.dig ?? 'basement'
    if (!spec.floor) spec.floor = 'joists'
  })
  r.take(/\b(?:slab(?:\s+on\s+grade)?|concrete\s+(?:slab|floor|pad)|on\s+grade|mono(?:lithic)?\s+slab|(?:on\s+(?:the\s+)?)?ground)\b/, () => {
    if (!spec.floor) { spec.floor = 'slab'; spec.dig = spec.dig ?? 'slab' }
  })
  r.take(/\b(?:floor\s+joists?|joists?|crawl\s?space|framed\s+floor|wood\s+floor)\b/, (m) => {
    if (/crawl/.test(m[0])) spec.dig = spec.dig ?? 'crawlspace'
    if (!spec.floor) spec.floor = 'joists'
  })
  r.take(/\b(?:on\s+)?skids?\b/, () => { spec.floor = spec.floor ?? 'skids' })
  r.take(/\b(?:no\s+floor|dirt\s+floor|gravel\s+floor)\b/, () => { spec.floor = spec.floor ?? 'none' })

  // ── 9. Shape. Only rectangles come from words. ──
  r.take(/\b(?:(l|t|u)\s+shaped?|l\s+shape|round|circular|octagon(?:al)?|hexagon(?:al)?|irregular|odd\s+shaped?|bump\s?outs?|wings?)\b/, (m) => {
    spec.shape = spec.shape ?? m[0]
  })

  // ── 10. A house: storeys, bedrooms, baths, its garage. ──
  // Bungalow and rancher are house styles now (houseStyles): one storey comes from the template.
  r.take(/\b(?:1|single)\s+(?:stor(?:e)?(?:y|ies|ys)|level)\b/, () => { spec.storeys = 1 })
  r.take(/\b(\d{1,2})\s*-?\s*(?:stor(?:e)?(?:y|ies|ys)|levels?)\b/, (m) => {
    const n = +m[1]
    if (n === 1 || n === 2) { spec.storeys = n; return }
    // A house is laid out on one or two storeys. Any other building stands
    // its shell up as many storeys as were said, up to six (BCBC wood frame).
    if (!isTallStyle(style?.id) && (houseStyle || /\b(?:house|home|cabin|cottage|bungalow|ranch(?:er)?|\d\s*(?:bed(?:room)?s?|br|bdrms?))\b/.test(text))) {
      note(`${m[0]} (a house is two storeys at most from a description; add more after)`)
      return
    }
    if (n >= 3 && n <= 6) { spec.buildingStoreys = n; return }
    note(`${m[0]} (six storeys at most from a description)`)
  })
  r.take(/\b(\d)\s*(?:bed(?:room)?s?|br|bdrms?)\b/, (m) => {
    const n = +m[1]
    if (n < 1 || n > 6) { note(m[0]); return }
    spec.bedrooms = n
  })
  r.take(/\b(\d(?:\.5)?)\s*(?:bath(?:room)?s?|ba)\b/, (m) => { spec.bathrooms = +m[1] })
  // "garage" is the building on its own ("24 x 30 garage"), but a house WITH a
  // garage is a house: read it as the house's attached garage.
  if (houseStyle || /\b(?:house|home|cabin|cottage|bungalow|ranch(?:er)?)\b/.test(text) || spec.bedrooms !== undefined) {
    const CARS: Record<string, 1 | 2 | 3> = { single: 1, one: 1, double: 2, two: 2, triple: 3, three: 3 }
    // "No garage" first: the garage pattern below would read its "garage" as one of unknown size.
    r.take(/\bno\s+garage\b/, () => { spec.garage = { cars: 0 } })
    r.take(/\b(?:(?:with|and|plus)\s+)?(?:an?\s+|the\s+)?(?:(attached|detached)\s+)?(?:(\d)\s*car\s+|(single|double|triple)\s+(?:car\s+)?)?(?:attached\s+)?garage\b(?:\s+(?:on\s+)?(?:the\s+)?(left|right)(?:\s+(?:hand\s+)?side)?)?/, (m) => {
      const cars = m[2] ? +m[2] : m[3] ? CARS[m[3]] : undefined
      if (cars !== undefined && (cars < 1 || cars > 3)) { note(m[0]); return }
      spec.garage = { cars: cars as 1 | 2 | 3 | undefined, side: m[4] as 'left' | 'right' | undefined }
      if (m[1] === 'detached') note('detached (laid out attached; move it after)')
    })
    // What marks the front door (housePlan's entry). "No porch" first, so the
    // porch pattern does not read it as one.
    r.take(/\bno\s+(?:front\s+)?(?:porch|stoop)\b/, () => { spec.entry = 'door' })
    r.take(/\b(?:(?:with|and|plus)\s+)?(?:an?\s+|the\s+)?(?:covered\s+)?(?:front\s+)?(?:entry\s+)?porch\b/, () => { spec.entry = 'porch' })
    r.take(/\b(?:(?:with|and|plus)\s+)?(?:an?\s+|the\s+)?(?:front\s+)?stoop\b/, () => { spec.entry = 'stoop' })
    // Which wall is the front: a narrow lot fronts on the narrow end.
    r.take(/\b(?:(?:on\s+)?an?\s+)?narrow\s+lot\b|\bfront\s+on\s+the\s+(?:narrow|short)\s+(?:end|side)\b/, () => { spec.frontWall = 'narrow' })
  }

  // ── 11. What it is. A name, and a hint for the suggested answers. ──
  r.take(/\b(pole\s+barn|garage|shop|workshop|shed|house|home|cabin|barn|addition|studio|bunkie|carport|outbuilding|cottage|office|warehouse)\b/, (m) => {
    spec.buildingType = spec.buildingType ?? m[1]
  })
  // Bedrooms with no building named is a house.
  if (!spec.buildingType && spec.bedrooms !== undefined) spec.buildingType = 'house'

  for (const run of r.leftovers()) {
    // "a cupola and red metal siding" is two things not caught, not one.
    for (const part of run.split(/[,;.]|\b(?:and|with|plus|also|then)\b/)) {
      const phrase = cleanLeftover(part)
      if (phrase) note(phrase)
    }
  }
  if (style) return applyHouseStyle(spec, style.id)
  return spec
}
