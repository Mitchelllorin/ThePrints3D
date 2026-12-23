import { create } from 'zustand'
import type { BuildingType } from '../onboarding/types'
import type { LengthFormat } from '../services/unitConverter'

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
  /** What the ground floor is. Null on a job saved before it was kept: read mfPodium. */
  mfGround: 'steel' | 'concrete' | 'wood' | null
  /** Parkade levels below grade, under any ground floor, 0 to 3 (P1 to P3). */
  mfParkadeLevels: number
  /** Sprinklered throughout: required for wood up to 6 storeys, 3.2.2.51.(1)(a). */
  mfSprinklered: boolean
  /** Suites on a typical floor. */
  mfSuitesPerFloor: number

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
  // 11" below the ceiling and 24" deep is the soffit that was drawn before,
  // now adjustable. See buildSpecialFeatures. 
  bulkheadDropIn: 11,
  bulkheadDepthIn: 24,
  mfStoreys: 5,
  mfPodium: true,
  mfGround: null,
  mfParkadeLevels: 0,
  mfSprinklered: true,
  mfSuitesPerFloor: 16,
  studSpacingIn: 16,
  defaultStudSize: '2x4',
  outsideWallType: 'wood-2x8',
  insideWallType: 'wood-2x4',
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

function load(): AppConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return { ...DEFAULT_APP_CONFIG, ...JSON.parse(raw) }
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
    const next = { ...s, ...patch }
    save(next)
    return next
  }),
  reset: () => setState(() => {
    save(DEFAULT_APP_CONFIG)
    return { ...DEFAULT_APP_CONFIG }
  }),
}))
