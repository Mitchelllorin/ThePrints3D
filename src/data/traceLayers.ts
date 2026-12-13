/**
 * Trade/discipline trace layers — colours and per-layer pre-trace picker
 * options. Single source of truth shared by the panel picker, the 2D overlay,
 * and the 3D trade renderer.
 */
export type TraceLayer = 'floors' | 'framing' | 'roof' | 'plumbing' | 'electrical' | 'hvac'

// Ordered to match real construction sequence: the floor deck/slab goes in
// first, then the walls are framed on top of it, then the roof goes on, then
// the MEP rough-ins.
export const TRACE_LAYER_ORDER: TraceLayer[] = ['floors', 'framing', 'roof', 'plumbing', 'electrical', 'hvac']

/**
 * The layers behind the Pro unlock — the MEP trades.
 *
 * Structure (floors, framing, roof) is deliberately absent: that is the free
 * model, the thing that has to be given away for anyone to believe the app.
 * Defined here rather than in either panel because there are TWO ways to arm a
 * layer — the Layers panel and the trade tabs in the Build drawer — and a
 * paywall with a second door is not a paywall.
 */
export const PRO_TRACE_LAYERS = new Set<TraceLayer>(['plumbing', 'electrical', 'hvac'])

/** Line colour per layer (rubber-band + committed lines + 3D geometry). */
export const LAYER_COLORS: Record<TraceLayer, string> = {
  framing: '#ffffff',
  floors: '#c9a36a',
  roof: '#f472b6',
  plumbing: '#60a5fa',
  electrical: '#facc15',
  hvac: '#4ade80',
}

export const LAYER_LABELS: Record<TraceLayer, string> = {
  framing: 'Framing',
  floors: 'Floors',
  roof: 'Roof',
  plumbing: 'Plumbing',
  electrical: 'Electrical',
  hvac: 'HVAC',
}

/**
 * ONE standard trace flow, TRADE-SPECIFIC prompts. This is the "what to do now"
 * line shown for each system so every trade traces the same way but with wording
 * that fits it. (Plumbing/electrical/HVAC hint the real spatial run — source →
 * up through floors → into walls → fixture.)
 */
export const LAYER_TRACE_HINT: Record<TraceLayer, string> = {
  framing: 'Tap each wall corner — walls square up and snap to the print. Double-tap or End run to finish.',
  floors: 'Tap one corner, then the opposite corner to lay the joist field.',
  roof: 'Tap one corner, then the opposite corner to set the roof footprint.',
  plumbing: 'Tap the pipe path.',
  electrical: 'Place boxes/outlets first, then tap the run from the panel through each device.',
  hvac: 'Tap the duct run.',
}

/** Pre-trace picker rows for plumbing. */
export const PLUMBING_PICKER = {
  element: ['Supply Line', 'Fixture Branch', 'Drain Line', 'Waste Stack', 'Vent Stack', 'Gas Line', 'Cleanout'],
  size: ['1/2"', '5/8"', '3/4"', '1"', '1-1/4"', '1-1/2"', '2"', '3"', '4"'],
  material: ['PEX', 'Copper', 'CPVC', 'PVC', 'ABS', 'Cast Iron', 'Galvanized'],
}
export const PLUMBING_DEFAULTS = { element: 'Supply Line', size: '1/2"', material: 'PEX', temp: 'cold' as 'hot' | 'cold' }

/** Pre-trace picker rows for electrical (size = amperage, material = wire gauge). */
export const ELECTRICAL_PICKER = {
  element: ['Circuit Run', 'Home Run', 'Dedicated Circuit', 'Sub-Feed', 'Service Entrance', 'Low Voltage'],
  size: ['15A', '20A', '30A', '40A', '50A', '60A', '100A', '200A'],
  material: ['14/2 Romex', '14/3 Romex', '12/2 Romex', '12/3 Romex', '10/2 Romex', '10/3 Romex', '8/3 Romex', 'THHN (conduit)'],
  role: ['Hot (Black)', 'Hot (Red)', 'Neutral', 'Ground'],
}
export const ELECTRICAL_DEFAULTS = { element: 'Circuit Run', size: '15A', material: '14/2 Romex', role: 'Hot (Black)' }

/** Pre-trace picker rows for HVAC (size = round-duct diameter / trunk size). */
export const HVAC_PICKER = {
  element: ['Supply Duct', 'Return Duct', 'Trunk / Main', 'Branch / Flex', 'Plenum', 'Exhaust'],
  size: ['4"', '6"', '8"', '10"', '12"', '14"', '16"', '18"', '20"'],
  material: ['Sheet Metal', 'Spiral Metal', 'Flex', 'Rigid Fiberglass'],
}
export const HVAC_DEFAULTS = { element: 'Supply Duct', size: '6"', material: 'Sheet Metal' }

/** Pre-trace picker rows for floors (element = joist type / slab / ceiling, size = on-centre). */
export const FLOORS_PICKER = {
  element: ['2x10', '2x12', 'I-Joist', 'LVL', 'Concrete Slab', 'Ceiling joists'],
  size: ['12"', '16"', '19.2"', '24"'],
}

/** Floor-element names that build a CEILING (joists + drywall at wall-top), not a floor. */
export const CEILING_TYPES = new Set(['Ceiling joists', 'Ceiling board'])
export const FLOORS_DEFAULTS = { element: 'I-Joist', size: '16"' }

/** Storey picker — which level a floor (or roof) sits on. */

/** Most parkade levels under a building: P1 to P4. Vancouver mid-rise sets
 *  run P1 to P4 under the tower (750 Pacific Blvd, 5931 Cambie). */
export const MAX_PARKADE = 4

/** Most wood storeys: six is the tallest wood-frame building BCBC 2024
 *  3.2.2.51 allows (6 storeys, 18 m first floor to top floor). */
export const MAX_WOOD = 6

/** Most storeys the app draws: six wood storeys over four parkade levels. A
 *  doghouse's roof level may sit one above them: it is not a storey. */
export const MAX_LEVELS = MAX_WOOD + MAX_PARKADE

/**
 * How a job names its storeys.
 *
 * Inside the app a storey is a number from 0 up: 0 is the lowest. A house
 * calls 0 Ground and 1 the 2nd floor. A multi-family job is named the way its
 * drawing set is: the parkade levels below grade are P1, P2, P3 going DOWN,
 * and Level 1 is the first storey, standing on the podium slab over P1
 * (Mitchell: "parkade isn't LVL 1, LVL 1 sits on top of the podium which leads
 * down into P1 P2 P3"). BCBC 2024 Div. A 1.4.1.2 agrees: the first storey is
 * the uppermost storey with its floor not more than 2 m above grade, and a
 * basement is a storey below the first storey. 3.2.1.2 lets a basement used
 * as a storage garage count as a separate building.
 */
export interface LevelNaming {
  /** Parkade levels below grade, under Level 1. Storey 0 is the deepest. */
  belowGrade: number
  /** house: Ground, 2nd floor. levels: Level 1, Level 2 (and P1 below). */
  style: 'house' | 'levels'
  /**
   * The roof, as a level: what stands on it is a rooftop enclosure (the stair
   * up to the roof in its doghouse), which is not a storey (BCBC 2024
   * 3.2.1.1.(1)). Named Roof, and never counted as a storey. Absent: no
   * rooftop enclosure.
   */
  roofLevel?: number
}

export const HOUSE_NAMING: LevelNaming = { belowGrade: 0, style: 'house' }

function ordinal(n: number): string {
  const t = n % 100
  if (t >= 11 && t <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

/** The label for a storey: Ground, 2nd floor; or P2, P1, Level 1, Level 2. */
export function levelLabel(level: number, n: LevelNaming = HOUSE_NAMING): string {
  if (isRoofLevel(level, n)) return 'Roof'
  const below = Math.max(0, n.belowGrade)
  if (level < below) return `P${below - level}`
  if (n.style === 'levels' || below > 0) return `Level ${level - below + 1}`
  return level === 0 ? 'Ground' : `${ordinal(level + 1)} floor`
}

/** The short name for a 48px button: 1, 2 on a house; P1, L1, L2 on a multi-family job. */
export function levelShort(level: number, n: LevelNaming = HOUSE_NAMING): string {
  if (isRoofLevel(level, n)) return 'R'
  const below = Math.max(0, n.belowGrade)
  if (level < below) return `P${below - level}`
  if (n.style === 'levels' || below > 0) return `L${level - below + 1}`
  return String(level + 1)
}

/** The roof level, where a rooftop enclosure stands: not a storey. */
export function isRoofLevel(level: number, n: LevelNaming = HOUSE_NAMING): boolean {
  return n.roofLevel !== undefined && level >= n.roofLevel
}

/** Which storey is the first storey (Level 1, or Ground): the one at grade. */
export function gradeLevel(n: LevelNaming = HOUSE_NAMING): number {
  return Math.max(0, n.belowGrade)
}

/** Every storey the app can draw, with a house's names. */
export const LEVEL_OPTIONS: Array<{ value: number; label: string }> =
  Array.from({ length: MAX_LEVELS }, (_, i) => ({ value: i, label: levelLabel(i) }))

/**
 * The storeys to OFFER: every one in use plus the next one up (at least
 * Ground and 2nd floor, or every parkade level, Level 1 and Level 2). A house
 * keeps a short row of buttons; a five-storey building shows all its floors.
 * It used to stop at the 4th floor, so a 5-storey building could not be drawn
 * at all.
 */
export function levelOptionsFor(highestUsed: number, active = 0, n: LevelNaming = HOUSE_NAMING): Array<{ value: number; label: string }> {
  // A building with its roof level named offers up to the roof and no higher.
  const cap = n.roofLevel ?? MAX_LEVELS - 1
  const top = Math.min(cap, Math.max(gradeLevel(n) + 1, highestUsed + 1, active))
  return Array.from({ length: top + 1 }, (_, i) => ({ value: i, label: levelLabel(i, n) }))
}

/**
 * Floor-joist cross-section + colour per joist type. `width`/`depth` are the
 * member's section in metres (depth = vertical web height). Engineered members
 * (I-Joist/LVL) run deeper than dimensional lumber.
 */
export const JOIST_PROFILES: Record<string, { width: number; depth: number; color: string }> = {
  '2x6':     { width: 0.038, depth: 0.140, color: '#cfaa70' }, // sheds, decks
  '2x8':     { width: 0.038, depth: 0.184, color: '#cca76d' },
  // A shed's floor frame — the skids under it are drawn by buildFloorJoists.
  'Skids + 2x6': { width: 0.038, depth: 0.140, color: '#cfaa70' },
  '2x10':    { width: 0.038, depth: 0.235, color: '#caa46a' }, // SPF dimensional
  '2x12':    { width: 0.038, depth: 0.286, color: '#c49a5f' },
  'I-Joist': { width: 0.045, depth: 0.302, color: '#d8c490' }, // OSB web, pale flanges
  'LVL':     { width: 0.045, depth: 0.302, color: '#b9925a' }, // laminated, darker
}
export function joistProfile(element: string) {
  return JOIST_PROFILES[element] ?? JOIST_PROFILES['I-Joist']
}
/** On-centre spacing string ('16"') → metres. */
export function ocToM(size: string): number {
  const inches = parseFloat(size)
  return Number.isFinite(inches) ? inches * 0.0254 : 0.4064
}

/** Pre-trace picker rows for roofs (element = roof type, size = pitch). */
export const ROOF_PICKER = {
  // Each maps to a builder in framingGeometry (buildRoofByType). Truss = Fink
  // (W-web) at 24" OC; Gable = stick. Gambrel = barn; Saltbox = asymmetric.
  // A COMBINED roof = trace several areas, each with its own type. Shed =
  // mono-pitch/lean-to; Flat ignores pitch.
  element: ['Gable', 'Truss', 'Hip', 'Gambrel', 'Saltbox', 'Shed', 'Flat'],
  size: ['3:12', '4:12', '6:12', '8:12', '12:12'],
}
export const ROOF_DEFAULTS = { element: 'Gable', size: '6:12' }

/**
 * Roof pitch string ('6:12') → rise/run ratio (0.5 for 6:12).
 *
 * Survives a roof with no pitch on it. This used to call .split straight on the
 * argument, so a roof area whose `size` was missing threw a TypeError — and it
 * threw from inside the takeoff, during render, which unmounted that whole part
 * of the tree. The visible symptom was nothing to do with roofs or takeoffs: the
 * EDIT RAIL disappeared and the controls "went all messed up" whenever a roof was
 * around. A missing pitch is a gap in the data, not a reason to take the UI down,
 * so it falls back to the 6:12 default.
 */
export function pitchToRatio(size?: string | null): number {
  const [rise, run] = String(size ?? ROOF_DEFAULTS.size).split(':').map(Number)
  return Number.isFinite(rise) && Number.isFinite(run) && run ? rise / run : 0.5
}

// ── Field-convention colours: a plumber/sparky reads these like real plans ────

/** Plumbing colour by element type (supply lines split hot/cold). */
export function plumbingColorFor(element: string, temp?: 'hot' | 'cold'): string {
  switch (element) {
    case 'Drain Line': return '#a3a3a3' // grey
    case 'Vent Stack': return '#d4d4d4' // light grey
    case 'Cleanout':   return '#f97316' // orange marker
    case 'Supply Line':
    default:           return temp === 'hot' ? '#ef4444' : '#60a5fa' // red hot / blue cold
  }
}

/** Electrical colour by conductor role (Low Voltage element overrides). */
export function electricalColorFor(element: string, role?: string): string {
  if (element === 'Low Voltage') return '#a855f7' // purple
  switch (role) {
    case 'Hot (Red)': return '#f87171'   // bright red
    case 'Neutral':   return '#f8fafc'   // bright white
    case 'Ground':    return '#4ade80'   // bright green
    case 'Hot (Black)':
    default:          return '#94a3b8'   // black conductor, lifted to a visible
                                         // slate so it reads on the dark workspace
                                         // (pure black was invisible)
  }
}

/** HVAC duct colour by element type (supply green / return sky / exhaust grey). */
export function hvacColorFor(element: string): string {
  switch (element) {
    case 'Return Duct':  return '#38bdf8' // sky — cool return air
    case 'Exhaust':      return '#a3a3a3' // grey
    case 'Branch / Flex': return '#86efac' // light green
    case 'Supply Duct':
    default:             return '#4ade80' // green — HVAC theme
  }
}
export function hvacColor(line: { elementType: string }): string {
  return hvacColorFor(line.elementType)
}

export function plumbingColor(line: { elementType: string; tempType?: 'hot' | 'cold' }): string {
  return plumbingColorFor(line.elementType, line.tempType)
}
export function electricalColor(line: { elementType: string; wireRole?: string }): string {
  return electricalColorFor(line.elementType, line.wireRole)
}
