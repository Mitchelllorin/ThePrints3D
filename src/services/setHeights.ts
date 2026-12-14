/**
 * HEIGHTS FROM THE REST OF THE SET.
 *
 * A floor plan says where the walls are and nothing about how tall they stand.
 * The height is on the other sheets: the sections and elevations carry level
 * marks ("MAIN FLOOR 100'-0"", "UPPER FLOOR 109'-1 1/8"", "T.O. PLATE
 * 108'-1 1/8"") and the plans and sections carry notes ("8'-1 1/8" CLG",
 * "PLATE HT 9'-0""). Until now the app read one page of a set and framed every
 * wall at its default, whatever the drawings said.
 *
 * Pure: text in, heights out. The text comes from every page's text layer,
 * which the sheet picker already opens. A scanned set with no text layer reads
 * nothing here and the app keeps its default, exactly as before.
 */

/** One height mark read off a sheet. */
export interface LevelDatum {
  kind: 'floor' | 'ceiling' | 'plate' | 'roof'
  /** What the mark named, e.g. "UPPER FLOOR" — for showing where it came from. */
  label: string
  mm: number
}

export interface SetHeights {
  /** Finished floor to ceiling, in metres, or null if the set does not say. */
  ceilingM: number | null
  /** Floor to floor, in metres, or null with fewer than two floor marks. */
  storeyM: number | null
  /** How many different floor levels the set marks. */
  floorLevels: number
  /** The marks the answer rests on, short, as the sheet wrote them. */
  evidence: string[]
}

export const NO_SET_HEIGHTS: SetHeights = { ceilingM: null, storeyM: null, floorLevels: 0, evidence: [] }

const MM_PER_IN = 25.4

/** Sane bounds, so a dimension string that happens to sit near a word is not taken. */
const CEILING_MIN_M = 2.0
const CEILING_MAX_M = 6.0
const STOREY_MIN_M = 2.3
const STOREY_MAX_M = 7.0

/**
 * A height as drawn: 8'-1 1/8", 9' 0", 100'-0", 8'1", or metric 2.743 / 2743.
 * Groups: feet, inches, fraction numerator, fraction denominator | metres | mm.
 */
const IMPERIAL = String.raw`(\d{1,3})\s*['′]\s*-?\s*(?:(\d{1,2})(?:\s+(\d{1,2})\s*\/\s*(\d{1,2}))?\s*["″]?)?`
const METRIC_M = String.raw`[+]?(\d{1,3}\.\d{2,3})\s*M?\b`
const METRIC_MM = String.raw`[+]?(\d{4,5})\s*(?:MM)?\b`
const VALUE = `(?:${IMPERIAL}|${METRIC_M}|${METRIC_MM})`

function valueMm(m: RegExpExecArray, at: number): number | null {
  const ft = m[at], inch = m[at + 1], num = m[at + 2], den = m[at + 3]
  const metres = m[at + 4], mm = m[at + 5]
  if (ft !== undefined) {
    const inches = Number(ft) * 12 + Number(inch ?? 0) + (num && den && Number(den) > 0 ? Number(num) / Number(den) : 0)
    if (Number(inch ?? 0) >= 12) return null
    return inches * MM_PER_IN
  }
  if (metres !== undefined) return Number(metres) * 1000
  if (mm !== undefined) return Number(mm)
  return null
}

const FLOOR_NAME = String.raw`(?:MAIN|GROUND|FIRST|SECOND|THIRD|UPPER|LOWER|BASEMENT|LOFT|1ST|2ND|3RD|4TH|LEVEL\s*\d{1,2}|L\d{1,2})`
const FLOOR_WORD = String.raw`(?:FLOOR|FLR\.?|FL\.?|SUBFLOOR|LEVEL)`
const PREFIX = String.raw`(?:(?:T\.?\s?O\.?|TOP\s+OF|U\/S|UNDERSIDE\s+OF|F\.?F\.?|FIN(?:ISHED|\.)?)\s+)?`
const EL = String.raw`(?:\s*(?:EL(?:EV(?:ATION)?)?\.?|=|:|@)?\s*)`

/** Label first, value after: "UPPER FLOOR 109'-1 1/8"", "T.O. PLATE EL. 108'-1 1/8"". */
const LABEL_THEN_VALUE: Array<{ kind: LevelDatum['kind']; re: RegExp }> = [
  { kind: 'floor', re: new RegExp(`(${PREFIX}${FLOOR_NAME}\\s+${FLOOR_WORD})${EL}${VALUE}`, 'g') },
  { kind: 'ceiling', re: new RegExp(`(${PREFIX}(?:CEILING|CLG\\.?|CEIL\\.?))(?:\\s+(?:HEIGHT|HT\\.?))?${EL}${VALUE}`, 'g') },
  { kind: 'plate', re: new RegExp(`(${PREFIX}(?:TOP\\s+)?(?:PLATE|PLT\\.?|WALL\\s+PLATE))(?:\\s+(?:HEIGHT|HT\\.?|LINE))?${EL}${VALUE}`, 'g') },
  { kind: 'roof', re: new RegExp(`(${PREFIX}(?:RIDGE|ROOF))${EL}${VALUE}`, 'g') },
]

/** Value first, label after: "8'-1 1/8" CLG", "9'-0" CEILING". Ceilings only. */
const VALUE_THEN_CEILING = new RegExp(`${VALUE}\\s*(?:A\\.?F\\.?F\\.?\\s+)?(CLG\\.?|CEILING|CEIL\\.?)\\b`, 'g')

/** Read every height mark in a set's text. Order is the order found. */
export function readLevelDatums(text: string): LevelDatum[] {
  const t = (text || '').toUpperCase().replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ')
  const out: LevelDatum[] = []
  for (const { kind, re } of LABEL_THEN_VALUE) {
    re.lastIndex = 0
    for (let m = re.exec(t); m; m = re.exec(t)) {
      const mm = valueMm(m, 2)
      if (mm !== null && mm > 0) out.push({ kind, label: m[1].trim(), mm })
    }
  }
  VALUE_THEN_CEILING.lastIndex = 0
  for (let m = VALUE_THEN_CEILING.exec(t); m; m = VALUE_THEN_CEILING.exec(t)) {
    const mm = valueMm(m, 1)
    if (mm !== null && mm > 0) out.push({ kind: 'ceiling', label: m[7].replace(/\.$/, ''), mm })
  }
  return out
}

/** The value seen most often, ties to the lower one (the safer wall height). */
function mostCommon(values: number[]): number | null {
  if (values.length === 0) return null
  const counts = new Map<number, number>()
  for (const v of values) {
    const k = Math.round(v) // to the millimetre: 8'-1 1/8" read twice is the same mark
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  let best: number | null = null
  let bestN = 0
  for (const [k, n] of counts) {
    if (n > bestN || (n === bestN && best !== null && k < best)) { best = k; bestN = n }
  }
  return best
}

/** Feet and inches to the nearest eighth, the way a print writes it: 8'-1 1/8". */
function fmtMm(mm: number): string {
  const eighths = Math.round((mm / MM_PER_IN) * 8)
  let ft = Math.floor(eighths / 96)
  let rem = eighths - ft * 96
  if (rem >= 96) { ft += 1; rem -= 96 }
  const whole = Math.floor(rem / 8)
  let num = rem - whole * 8
  let den = 8
  while (num > 0 && num % 2 === 0) { num /= 2; den /= 2 }
  return `${ft}'-${whole}${num > 0 ? ` ${num}/${den}` : ''}"`
}

/**
 * Turn the marks into the two numbers the model needs.
 *
 * Two ways a set states a ceiling, and both are read:
 *  - a HEIGHT ("8'-1 1/8" CLG", "PLATE HT 8'-1 1/8""), which is the answer as is;
 *  - a DATUM ("MAIN FLOOR 100'-0"" and "T.O. PLATE 108'-1 1/8""), where the
 *    answer is the difference.
 * A value is a height when it is itself between 2 m and 6 m; anything larger
 * is a datum and only counts measured from a floor mark below it.
 */
export function setHeightsFromDatums(datums: readonly LevelDatum[]): SetHeights {
  const floors = [...new Set(datums.filter((d) => d.kind === 'floor').map((d) => Math.round(d.mm)))].sort((a, b) => a - b)

  // Floor to floor: the most common gap between neighbouring floor marks.
  const gaps: number[] = []
  for (let i = 1; i < floors.length; i++) {
    const g = floors[i] - floors[i - 1]
    if (g >= STOREY_MIN_M * 1000 && g <= STOREY_MAX_M * 1000) gaps.push(g)
  }
  const storeyMm = mostCommon(gaps)

  const ceilings: number[] = []
  const used: LevelDatum[] = []
  for (const d of datums) {
    if (d.kind !== 'ceiling' && d.kind !== 'plate') continue
    if (d.mm >= CEILING_MIN_M * 1000 && d.mm <= CEILING_MAX_M * 1000) {
      ceilings.push(d.mm)
      used.push(d)
      continue
    }
    // A datum: measure it from the highest floor mark below it.
    const below = floors.filter((f) => f < d.mm).pop()
    if (below === undefined) continue
    const h = d.mm - below
    if (h >= CEILING_MIN_M * 1000 && h <= CEILING_MAX_M * 1000) {
      ceilings.push(h)
      used.push(d)
    }
  }
  const ceilingMm = mostCommon(ceilings)

  const evidence: string[] = []
  for (const d of used) {
    if (ceilingMm !== null && Math.abs(d.mm - ceilingMm) > 1 && d.mm < CEILING_MAX_M * 1000) continue
    const line = `${d.label} ${fmtMm(d.mm)}`
    if (!evidence.includes(line)) evidence.push(line)
    if (evidence.length >= 2) break
  }
  if (storeyMm !== null && evidence.length < 3) {
    const f = datums.filter((d) => d.kind === 'floor').slice(0, 2)
    for (const d of f) {
      const line = `${d.label} ${fmtMm(d.mm)}`
      if (!evidence.includes(line)) evidence.push(line)
    }
  }

  return {
    ceilingM: ceilingMm !== null ? ceilingMm / 1000 : null,
    storeyM: storeyMm !== null ? storeyMm / 1000 : null,
    floorLevels: floors.length,
    evidence,
  }
}

/** Read a whole set's text and say how tall it is. */
export function readSetHeights(text: string): SetHeights {
  return setHeightsFromDatums(readLevelDatums(text))
}

/** One plain line for the user: where the height came from. */
export function describeSetHeights(h: SetHeights): string | null {
  if (h.ceilingM === null) return null
  const ceiling = fmtMm(h.ceilingM * 1000)
  return h.storeyM !== null
    ? `Ceiling ${ceiling} and ${fmtMm(h.storeyM * 1000)} floor to floor, read off the drawing set.`
    : `Ceiling ${ceiling}, read off the drawing set.`
}

/**
 * Should the ceiling read off a set replace the one in force?
 *
 * Yes when nobody has set one (null), or when the one in force is the one the
 * LAST set put there and the user has not changed it since — so opening a
 * second job's drawings reads that job's height instead of keeping the first.
 * Never over a height the user set themselves: their number wins.
 */
export function ceilingToApply(
  read: number | null,
  current: number | null,
  lastFromSet: number | null,
): number | null {
  if (read === null) return null
  const untouched = current === null || (lastFromSet !== null && Math.abs(current - lastFromSet) < 0.001)
  if (!untouched) return null
  if (current !== null && Math.abs(current - read) < 0.001) return null
  return read
}
