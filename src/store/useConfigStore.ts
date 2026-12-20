import { create } from 'zustand'
import type { BuildingType } from '../onboarding/types'
import type { LengthFormat } from '../services/unitConverter'
import { getWallType } from '../data/members'
import type { DigKind, DigSides, DigStage } from '../services/excavation'
import { DEFAULT_WALL_SIZES, cleanSizes, isWallKind, plumbingFloor, sizesOf, type WallKind, type WallSizes } from '../data/wallKinds'

/** Waste allowance per kind of member, percent. Matches cutList's WasteCategory. */
export interface CutWastePct {
  studs: number
  plates: number
  headers: number
  blocking: number
}

/** Visual feedback shown while a wall is being traced. */
export type WallTraceStyle = 'dotted' | 'arrow' | 'both'

/**
 * The ONE active length unit for the whole app. This is the single source of
 * truth: calibration's estimate, the calibration input field (and its label),
 * and every measurement readout all read this exact value. Nothing derives a
 * unit separately, so the estimate and the input can never disagree.
 */
export type ActiveUnit = 'mm' | 'cm' | 'm' | 'in' | 'ft'

/** Wall stud spacings on offer, on centre, inches. */
export type StudSpacingIn = 8 | 16 | 24
export const STUD_SPACINGS_IN: readonly StudSpacingIn[] = [8, 16, 24]

/**
 * useConfigStore — the central, typed home for *behavioural* configuration:
 * the knobs that change how processes and actions work (wall tracing, corner
 * inference, snapping, units, build output). Every system reads its tunables
 * from here instead of hard-coding them, and the Settings tab edits them.
 *
 * Pure appearance/display preferences live in useUISettingsStore; this store is
 * deliberately separate so "how the app behaves" and "how the app looks" don't
 * get tangled. Both follow the same load/save/set/reset shape.
 *
 * Defaults below mirror the values that used to be hard-coded at each call
 * site, so behaviour is unchanged until the user edits a setting.
 */
export interface AppConfig {
  // ── Wall tracing ──────────────────────────────────────────────────────────
  /** Thickness (px) assigned to a freehand-traced wall. */
  wallTraceThicknessPx: number
  /** Strokes shorter than this (px) are discarded rather than becoming a wall. */
  wallTraceMinLengthPx: number
  /** A traced endpoint within this distance (px) snaps to an existing wall end. */
  wallTraceSnapEndpointPx: number
  /** A traced endpoint within this distance (px) snaps onto a wall line (T-join). */
  wallTraceSnapLinePx: number
  /** Live visual while tracing: dotted stroke, rubber-band arrow, or both. */
  wallTraceStyle: WallTraceStyle

  // ── Corners ───────────────────────────────────────────────────────────────
  /** Auto-square perpendicular traced walls that meet near a shared point. */
  cornerInferEnabled: boolean
  /** Graph paper under the drawing while drawing flat. Off by default: it is a
   *  look some like, not something drawing needs. */
  graphPaper: boolean
  /** How close (px) two wall ends must be to be treated as one corner. */
  cornerTolerancePx: number

  // ── Snapping ──────────────────────────────────────────────────────────────
  /** Grid increment (metres) used when moving/resizing the floor-plan overlay. */
  gridSnapM: number

  // ── Units ─────────────────────────────────────────────────────────────────
  /**
   * The single active length unit (see ActiveUnit). Drives calibration and
   * every measurement/readout. Defaults to millimetres — a precise, unambiguous
   * construction default — but is exposed in the Units & calibration settings.
   */
  activeUnit: ActiveUnit
  /** How measurements are written: feet-inches, feet-inches to 1/16", or the
   *  raw active unit. Defaults to feet-and-inches. */
  lengthFormat: LengthFormat
  /** Stock length of pipe/conduit sticks (ft) — a coupling is drawn at each
   *  joint on a straight run. Real-world stock is 10' or 12'. */
  pipeStickLengthFt: 10 | 12

  // ── Build output ──────────────────────────────────────────────────────────
  /**
   * Ceiling height in metres for every storey, or null to use the default for
   * the build type (8ft residential, taller for a commercial shell).
   *
   * Renamed from `buildFloorHeightM`, which drove NOTHING: it was read by its
   * own slider and by nothing else, so a persisted value could sit at 5.6 m
   * (18'4") while every wall in the app framed at 2.44. The rename also means
   * any such stored value is ignored rather than suddenly taking effect.
   * Reaches the model through `useSceneConfig`.
   */
  ceilingHeightM: number | null
  /** Building type that drives stud size / spacing defaults. */
  buildType: BuildingType
  /** Automatically reveal the framing layer after "Build for me". */
  buildAutoEnableFraming: boolean
  /** Complete the shell on Build: derive slab, floor deck, ceiling and roof
   *  (and with it the boxed eave — soffit + fascia) from the wall footprint,
   *  so a print builds slab-to-fascia without hand-tracing every area. Only
   *  ever FILLS IN what the user hasn't traced; it never replaces their work. */
  buildAutoShell: boolean

  // ── Roof ──────────────────────────────────────────────────────────────────
  /** Eave/soffit overhang (inches) the roof automatically extends PAST the wall
   *  line on every side. Drives the boxed eave (soffit + fascia + lookouts) and
   *  is applied to every roof the moment it's laid — no manual sizing. */
  roofOverhangIn: number
  /** Specified roof snow load, kPa (NBC 9.4.2.2: Cb·Ss + Sr), one of the rafter
   *  span table columns. Sizes the rafters (services/rafterSizing). 2.0 frames
   *  Surrey: 0.55 × 2.4 + 0.3 = 1.62 kPa, rounded up to its column. */
  roofSnowKPa: number

  // ── Bulkheads / soffits ───────────────────────────────────────────────────
  /** How far a bulkhead hangs BELOW the ceiling (inches). The model drew one at
   *  a fixed 11", so its height could not be set to clear a duct, a beam or the
   *  head of a door. */
  bulkheadDropIn: number
  /** How deep the bulkhead is, out from the wall (inches). A 24" soffit over a
   *  kitchen run; deeper for a main duct. */
  bulkheadDepthIn: number

  // ── Multi-family building (BCBC 2024 Part 3) ──────────────────────────────
  /** Wood storeys above grade (or above the podium). */
  mfStoreys: number
  /** A concrete podium (storage garage) under the wood storeys: BCBC 3.2.1.2. */
  mfPodium: boolean
  /** Parkade levels below grade under the podium, 0 to 3 (P1 to P3). */
  mfParkadeLevels: number
  /** What the podium storey is: cast concrete, or 6" steel stud with suites at grade. */
  mfGround: 'concrete' | 'steel'
  /** Sprinklered throughout: required for wood up to 6 storeys, 3.2.2.51.(1)(a). */
  mfSprinklered: boolean
  /** Suites on a typical floor. */
  mfSuitesPerFloor: number

  // ── House excavation (services/excavation) ────────────────────────────────
  /** What a house is dug for: a full basement, a crawlspace, a slab on grade's
   *  footing trench, or no dig drawn. 'none' on every job until it is picked. */
  houseDig: DigKind
  /** The sides of a dig over 1.2 m: sloped back 3:4, or shored (WorkSafeBC 20.81). */
  digSides: DigSides
  /** The dig open with the footings, walls and drain in it, or backfilled. */
  digStage: DigStage

  // ── Framing ─────────────────────────────────────────────────────────────────
  /** Global stud spacing, on-centre (inches). 16 is the norm, 24 is rare,
   *  8 is for the walls that call for it. A wall can carry its own. */
  studSpacingIn: StudSpacingIn
  /** Default dimensional-lumber size (wall depth) for framed walls. */
  defaultStudSize: '2x4' | '2x6'
  /**
   * What each kind of wall is framed with, as a wall type key (data/members),
   * until one is picked on the wall itself. Outside and inside are each
   * their own choice (Mitchell, 15 Dec 2026).
   */
  outsideWallType: string
  insideWallType: string
  /**
   * What each KIND of wall is framed with, as a list (data/wallKinds): the
   * first is what a new wall of that kind gets, the rest are one tap away on
   * the wall. Mitchell, 16 Dec 2026: a size per wall type, and more than one.
   * `outsideWallType` and `insideWallType` stay the first of outside and of
   * partitions, kept in step by `set`, for everything that reads them.
   */
  wallSizes: WallSizes
  /** Corner framing style: three-stud (standard) or California/two-stud. */
  cornerType: 'three-stud' | 'california'
  /**
   * Waste allowance (%) added to the BUY LIST, per kind of member — studs and
   * plates cull for crown and twist, blocking eats offcuts, engineered headers
   * carry the least. Null means the defaults in cutList (which is where the
   * numbers and the reasoning live; this store stays free of the 3D imports).
   */
  cutWastePct: CutWastePct | null

  // ── Ceiling ─────────────────────────────────────────────────────────────────
  /** Ceiling joist member, or 'auto' to pick the lightest that spans (data/ceilingMembers). */
  ceilingMember: import('../data/ceilingMembers').CeilingMemberSetting
  /** Ceiling joist spacing, on-centre (inches). */
  ceilingSpacingIn: import('../data/ceilingMembers').CeilingSpacing
  /** Ceiling board thickness: 1/2" standard, 5/8" for fire rating or 24" OC. */
  ceilingBoard: '1/2' | '5/8'

  // ── Steel framing ───────────────────────────────────────────────────────────
  /** Framing material — wood dimensional lumber or cold-formed steel. */
  framingMaterial: 'wood' | 'steel'
  /** Steel stud/track web width (nominal). */
  steelWidth: '1-5/8' | '2-1/2' | '3-1/2' | '3-5/8' | '6' | '8'
  /** Steel gauge, thin → heavy. */
  steelGauge: '25' | '20' | '18' | '16' | '12'
  /** Top track type (slotted/deflection by default — allows vertical movement). */
  steelTrackTop: 'shallow' | 'deep' | 'slotted' | 'double'
  /** Bottom track type (shallow by default). */
  steelTrackBottom: 'shallow' | 'deep' | 'slotted' | 'double'
  /** Deflection gap left at the top of steel studs (mm). */
  steelDeflectionGapMm: number

  // ── Explode view ────────────────────────────────────────────────────────────
  /** How quickly the model eases toward the explode-slider target (per second). */
  explodeSpeed: number
  /** Global multiplier on how far components fan out from model centre. */
  explodeSpread: number
  /** Per-system fan-out multipliers, keyed by scene layer (e.g. framing, mep). */
  explodeSystemMultipliers: Record<string, number>
}

export const DEFAULT_APP_CONFIG: AppConfig = {
  wallTraceThicknessPx: 8,
  wallTraceMinLengthPx: 12,
  wallTraceSnapEndpointPx: 28,
  wallTraceSnapLinePx: 18,
  wallTraceStyle: 'both',
  cornerInferEnabled: true,
  graphPaper: false,
  cornerTolerancePx: 20,
  gridSnapM: 0.25,
  activeUnit: 'ft',
  lengthFormat: 'ft-in',
  pipeStickLengthFt: 10,
  ceilingHeightM: null,
  buildType: 'residential-single',
  buildAutoEnableFraming: true,
  buildAutoShell: true,
  roofOverhangIn: 16,
  roofSnowKPa: 2.0,
  // 11" below the ceiling and 24" deep is the soffit that was drawn before,
  // now adjustable. See buildSpecialFeatures. 
  bulkheadDropIn: 11,
  bulkheadDepthIn: 24,
  mfStoreys: 5,
  mfPodium: true,
  mfParkadeLevels: 0,
  mfGround: 'concrete',
  mfSprinklered: true,
  mfSuitesPerFloor: 16,
  houseDig: 'none',
  digSides: 'sloped',
  digStage: 'open',
  studSpacingIn: 16,
  defaultStudSize: '2x4',
  outsideWallType: 'wood-2x8',
  insideWallType: 'wood-2x4',
  wallSizes: Object.fromEntries(Object.entries(DEFAULT_WALL_SIZES).map(([k, v]) => [k, [...v]])) as WallSizes,
  cornerType: 'three-stud',
  cutWastePct: null,
  ceilingMember: 'auto',
  ceilingSpacingIn: 16,
  ceilingBoard: '1/2',
  framingMaterial: 'wood',
  steelWidth: '3-5/8',
  steelGauge: '25',
  steelTrackTop: 'slotted',
  steelTrackBottom: 'shallow',
  steelDeflectionGapMm: 19,
  explodeSpeed: 4,
  explodeSpread: 1,
  explodeSystemMultipliers: {
    framing: 1,
    walls: 1.2,
    floors: 0.5,
    'doors-windows': 1,
    structure: 0.8,
    mep: 1.6,
    ceiling: 1.4,
    foundation: 0.3,
  },
}

const STORAGE_KEY = 'bp3d-app-config'

/**
 * Wall sizes and the two older single picks, made to agree.
 *
 * A config saved before the size lists has only outside and inside walls: the
 * lists start from those (bearing walls and partitions both from inside, a
 * plumbing wall from inside stepped up to 2x6). After that, whichever was set
 * last wins: a patch that sets `outsideWallType` puts it first on the outside
 * list, and a patch that sets the lists rewrites the two picks.
 */
export function reconcileWallSizes(prev: AppConfig, patch: Partial<AppConfig>): Pick<AppConfig, 'wallSizes' | 'outsideWallType' | 'insideWallType'> & Partial<Pick<AppConfig, 'defaultStudSize'>> {
  const lists: WallSizes = {}
  for (const [k, v] of Object.entries({ ...prev.wallSizes, ...patch.wallSizes })) {
    if (isWallKind(k)) { const c = cleanSizes(v); if (c.length) lists[k as WallKind] = c }
  }
  const front = (kind: WallKind, key: string | undefined) => {
    if (!key) return
    lists[kind] = [key, ...sizesOf(lists, kind).filter((k) => k !== key)]
  }
  if (!patch.wallSizes?.outside) front('outside', patch.outsideWallType)
  if (!patch.wallSizes?.partition) front('partition', patch.insideWallType)
  if (!patch.wallSizes?.bearing && patch.insideWallType) front('bearing', patch.insideWallType)
  if (!patch.wallSizes?.plumbing && patch.insideWallType) front('plumbing', plumbingFloor(patch.insideWallType))
  const outside = sizesOf(lists, 'outside')[0]
  return {
    wallSizes: lists,
    outsideWallType: outside,
    insideWallType: sizesOf(lists, 'partition')[0],
    // Wall depth follows the outside walls now; it has no setting of its own.
    // Only when they change, so an old project's depth is not moved under it.
    ...(!patch.defaultStudSize && (patch.wallSizes?.outside || patch.outsideWallType)
      ? { defaultStudSize: getWallType(outside)?.studSize === '2x4' ? '2x4' as const : '2x6' as const } : {}),
  }
}

/** A stored config, with the size lists started from the two old picks when it has none. */
export function migrateConfig(stored: Partial<AppConfig>): AppConfig {
  const base: AppConfig = { ...DEFAULT_APP_CONFIG, ...stored }
  if (stored.wallSizes) return { ...base, ...reconcileWallSizes(base, {}) }
  const inside = stored.insideWallType ?? DEFAULT_APP_CONFIG.insideWallType
  const plumb = plumbingFloor(inside)
  const seeded: WallSizes = {
    ...DEFAULT_APP_CONFIG.wallSizes,
    outside: [stored.outsideWallType ?? DEFAULT_APP_CONFIG.outsideWallType],
    bearing: [inside],
    partition: [inside],
    plumbing: [plumb],
  }
  return { ...base, ...reconcileWallSizes({ ...base, wallSizes: seeded }, {}) }
}

function load(): AppConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return migrateConfig(JSON.parse(raw))
  } catch { /* ignore */ }
  return { ...DEFAULT_APP_CONFIG }
}

function save(s: AppConfig) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)) } catch { /* ignore */ }
}

interface ConfigStore extends AppConfig {
  set: (patch: Partial<AppConfig>) => void
  reset: () => void
}

export const useConfigStore = create<ConfigStore>((setState) => ({
  ...load(),
  set: (patch) => setState((s) => {
    const walls = patch.wallSizes || patch.outsideWallType || patch.insideWallType
      ? reconcileWallSizes(s, patch) : {}
    const next = { ...s, ...patch, ...walls }
    save(next)
    return next
  }),
  reset: () => setState(() => {
    save(DEFAULT_APP_CONFIG)
    return { ...DEFAULT_APP_CONFIG }
  }),
}))
