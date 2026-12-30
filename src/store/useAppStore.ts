import { create } from 'zustand'
import { perimeterTest } from '../services/wallFacing'
import { holdOutsideFace } from '../services/stacking'
import { roomAt, roomWalls } from '../services/roomRegions'
import { layOutSuiteInBox, SUITE_MIN_BY_KIND, SUITE_KIND_LABEL, type SuiteKind, type BoxSide } from '../services/describe/apartmentPlan'
import { FIT } from '../services/describe/suiteFitOut'
import { current, enableMapSet } from 'immer'
import { immer } from 'zustand/middleware/immer'
import { wallCoversLevel, renderWallThicknessM, CLADDING_FACE, type CladdingKind } from '../services/constructionCode'

// Trade-layer visibility uses a Set in the immer store.
enableMapSet()
import type { RoomCeiling, Balcony,
  AppView,
  Annotation,
  BuildResult,
  Decision,
  DetectedWallType,
  Drawing,
  DrawingType,
  FloorplanOverlayState,
  FloorLevel,
  Layer,
  LayerId,
  Measurement,
  Circuit,
  Model3D,
  ParsedOpening,
  PlacedObject,
  TracedLine,
  UserTrace,
  WallType,
  WorkspaceWizardInputs,
} from '../types'
import { type TraceLayer, TRACE_LAYER_ORDER } from '../data/traceLayers'
import type { ProductCatalogItem, ProductPlacement } from '../types/products'
import { processDrawing as runProcessor } from '../services/drawingProcessor'
import { buildFraming } from '../services/constructionEngine'
import { deriveBuildAreas } from '../services/autoBuildAreas'
import { HOISTWAY_OUTSIDE_M } from '../services/elevatorShaft'
import { roughOpening } from '../services/roughOpening'
import { getCatalogItem, isWallMountedType } from '../data/objectCatalog'
import { seatOnNewWalls } from '../services/planPlacement'
import {
  groupByFloorWithLog,
  floorToElevation,
  FLOOR_HEIGHT_M,
  type FloorGroupingLogEntry,
} from '../services/sheetParser'
import { logError, logEvent } from '../services/logger'
import type { ParsedWall } from '../types'
import { followWall, opensInWall, segCoords, segYawDelta } from '../services/openingFollow'
import { mergeAutoAndUserWalls, inferCorners } from '../services/wallTraceReducer'
import { suggestFlushEdge } from '../services/flushInference'
import { suggestAllCornerTrims } from '../services/cornerInference'
import { suggestLineSnap } from '../services/lineSnapInference'
import { autoPlaceOutlets } from '../services/autoPlaceTrades'
import { useUISettingsStore } from './useUISettingsStore'
import { detectedOpeningsToFrame } from '../services/detectedOpenings'
import { pitchToRatio, CEILING_TYPES } from '../data/traceLayers'
import { firstSizeOf, PARAPET_HEIGHT_M, wallKindOf, type WallKind } from '../data/wallKinds'
import { shearWallEndPosts, type ShearWall, type ShearWallKind } from '../services/shearWallEnds'
import { parapetRuns } from '../services/parapet'
import { footprintOutline } from '../services/footprint'
import { joinsOverWings } from '../services/joinedRoof'
import { keepRampOutside, wallsCentrePx } from '../services/parkadeEntrance'
import { garageRoofTie } from '../services/describe/garageRoof'

/** A rectangle/segment in image pixels (opposite corners or endpoints). */
interface InferRect { x1: number; y1: number; x2: number; y2: number }

/**
 * The ambient-inference suggestion channel — ONE slot, many producers. The app
 * infers likely intent while tracing/editing and offers a gentle one-tap prompt
 * (see InferencePrompt). Each kind carries what applyInferenceSuggestion needs.
 */
export type InferenceSuggestion =
  | { kind: 'floor-flush'; message: string; areaId: string; rect: InferRect }
  | { kind: 'wall-corner'; message: string; drawingId: string; from: InferRect; rect: InferRect }
  | { kind: 'wall-line-snap'; message: string; drawingId: string; from: InferRect; rect: InferRect }
  /** Every overshooting wall end in the build, trimmed in one tap. */
  | { kind: 'wall-corner-all'; message: string; drawingId: string; trims: Array<{ from: InferRect; rect: InferRect }> }

/** Wall inference after a trace commit.
 *
 *  The corner check used to look at the LAST wall only, so an overshoot went
 *  unnoticed the moment you drew the next wall — which is how a build ends up
 *  with little stubs poking out of every corner and no way to revisit them.
 *  Now it sweeps EVERY wall (per storey — walls on different levels never form a
 *  corner) and offers the whole cleanup at once. The single-wall line-snap still
 *  runs for the wall you just drew when there is nothing to trim.
 */
/** Walls the user already said no to, keyed by where they sit. The sweep runs
 *  again on every wall drawn, so without this a dismissed trim came straight
 *  back on the next tap of a long run. A wall that is moved or redrawn has new
 *  ends, so it gets a fresh key and can be offered again. */
const dismissedWallKeys = new Set<string>()
const wallKey = (r: InferRect): string => {
  const a = `${Math.round(r.x1)},${Math.round(r.y1)}`, b = `${Math.round(r.x2)},${Math.round(r.y2)}`
  return a < b ? `${a}|${b}` : `${b}|${a}`
}
function forgetSuggestion(sug: InferenceSuggestion): void {
  if (sug.kind === 'wall-corner-all') sug.trims.forEach((t) => dismissedWallKeys.add(wallKey(t.from)))
  else if (sug.kind === 'wall-corner' || sug.kind === 'wall-line-snap') dismissedWallKeys.add(wallKey(sug.from))
}

function cornerSuggestionFor(parsedWalls: ParsedWall[], drawingId: string): InferenceSuggestion | null {
  const userWalls = parsedWalls.filter((w) => w.source === 'user')
  if (userWalls.length < 2) return null

  const rectOf = (w: ParsedWall): InferRect => ({ x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 })
  const byLevel = new Map<number, ParsedWall[]>()
  for (const w of userWalls) {
    const lv = w.level ?? 0
    const list = byLevel.get(lv)
    if (list) list.push(w)
    else byLevel.set(lv, [w])
  }
  const trims: Array<{ from: InferRect; rect: InferRect }> = []
  for (const walls of byLevel.values()) {
    if (walls.length < 2) continue
    for (const t of suggestAllCornerTrims(walls)) {
      const from = rectOf(walls[t.index])
      if (dismissedWallKeys.has(wallKey(from))) continue
      trims.push({ from, rect: t.rect })
    }
  }
  if (trims.length > 0) {
    return {
      kind: 'wall-corner-all',
      drawingId,
      trims,
      message: trims.length === 1
        ? 'This runs past the corner — trim it?'
        : `${trims.length} walls run past their corners — trim them?`,
    }
  }

  const last = userWalls[userWalls.length - 1]
  const others = userWalls.slice(0, -1)
  const line = dismissedWallKeys.has(wallKey(rectOf(last))) ? null : suggestLineSnap(last, others)
  if (line) return { kind: 'wall-line-snap', message: line.message, drawingId, from: rectOf(last), rect: line.rect }
  return null
}
import { defaultSmartProcessingState } from './smartProcessingSlice'
import {
  appendCorrection,
  deriveLessons,
  summarizeCorrections,
  type CorrectionRecord,
  type Lesson,
} from '../services/correctionLedger'
import {
  classifyWallType,
  pxToMm,
  type DrywallConfig,
} from '../services/wallTypeClassifier'

/**
 * A wall the user traced is only a CORRECTION when we had already looked and
 * missed it.
 *
 * On a sheet the detector found nothing on — or one the user is drawing from
 * scratch — every stroke would otherwise read as "a wall the AI missed", and a
 * dozen of them would have the ledger reporting a detector bias that is really
 * just someone drawing. So a trace counts against us only where auto walls
 * already exist: the detector ran, produced a reading, and this line was not in
 * it.
 */
/**
 * A wall drawn through a door placed before it takes the door: onto its line,
 * turned to it. See seatOnNewWalls. Runs inside the same set() as the wall, so
 * one undo takes back both. Only the sheet bound to the overlay has the
 * transform placement used, so only its walls seat anything.
 */
function seatOpeningsOnNewWalls(s: AppState, d: Drawing, userWallsBefore: readonly ParsedWall[]): void {
  if (!useFloorplanLocalStore.getState().lineUpWithNewWalls) return
  const overlay = s.floorplanOverlay
  const bound = s.drawings.find((x) => x.id === overlay.drawingId) ?? s.drawings[0]
  if (!bound || bound.id !== d.id) return
  const key = (w: ParsedWall) => `${w.x1},${w.y1},${w.x2},${w.y2},${w.level ?? 0}`
  const before = new Set(userWallsBefore.map(key))
  const fresh = d.parsedWalls.filter((w) => w.source === 'user' && !before.has(key(w)))
  if (fresh.length === 0) return
  const older = d.parsedWalls.filter((w) => w.source === 'user' && before.has(key(w)))
  const moves = seatOnNewWalls(
    s.placedObjects,
    fresh,
    older,
    {
      position: overlay.position,
      scale: overlay.scale,
      rotationDeg: overlay.rotationDeg,
      imageWidth: d.rasterWidth ?? 1400,
      imageHeight: d.rasterHeight ?? 900,
    },
    isWallMountedType,
    undefined,
    (o) => {
      const item = getCatalogItem(o.type)
      if (!item) return null
      const scaleZ = s.placedObjects.find((x) => x.id === o.id)?.scaleZ ?? 1
      return ((item.defaultD ?? 0.6) * scaleZ) / 2
    },
  )
  for (const m of moves) {
    const o = s.placedObjects.find((x) => x.id === m.id)
    if (!o) continue
    o.x = m.x; o.z = m.z; o.rotationY = m.rotationY
    if (m.pxX != null && m.pxY != null) { o.pxX = m.pxX; o.pxY = m.pxY }
  }
}

function tracedWallIsACorrection(autoWalls: readonly ParsedWall[]): boolean {
  return autoWalls.length > 0
}


/**
 * The drywall assumption in force, as the classifier understands it.
 *
 * Onboarding lets someone answer 'mixed', which the classifier has no bucket
 * for; the processor already collapses that to single-layer before classifying,
 * and anything reasoning about the result has to collapse it the same way or it
 * will judge a mistake against an assumption that was never used.
 */
function activeDrywallConfig(): DrywallConfig {
  const answer = loadOnboardingWizardState().meta.drywall
  return answer === 'mixed' ? 'single-layer' : answer
}

import { DEFAULT_WALL_DETECTION_CONFIG, type WallDetectionConfig } from './wallDetectionConfig'
import { createDrawnProject, shellThicknessMm, type DrawnProjectSpec } from '../services/drawnProject'
import { planCeilings } from '../services/ceilingPlan'
import { parkadeLevels } from '../services/parkadeLayout'
import {
  TYPICAL_OBJECT_FIELDS, TYPICAL_WALL_FIELDS, groupBySize, markPrefix, nextMark,
  objectShared, objectsLikeThis, sharedPatch, wallShared, wallsLikeThis,
} from '../services/typical'
import { spaceAlongWall, type DescribeBuild, type OpeningToPlace, type SheetSide } from '../services/describe/describePlan'
import { overlayPixelToWorld, planWalls } from '../services/wallFramingPlan'
import { carryPointLoads as carryLoads, beamLandings, type LoadWall, type WorldBeam } from '../services/pointLoads'
import { planFloorSupports, type LocalWall } from '../services/floorSupports'
import { FLOOR_SLAB_TYPES, isSkidFloor, FLOOR_ASSEMBLY_H } from '../services/framingGeometry'
import { deriveWorkspaceSceneConfig } from '../services/workspaceScene'
import { joistProfile, ocToM } from '../data/traceLayers'
import { planRegisters, planSource, planRuns, runInputsKey, TRADE_LINES, type Trade, type PlannedObject } from '../services/mepWorkflow'
import { createPresetDrawing, type PresetDifficulty } from '../services/presetDrawings'
import { readCachedPro } from '../services/billing'
import { useConfigStore } from './useConfigStore'
import { useFloorplanLocalStore, defaultWallTypeForRole, FRAMING_TO_WALLTYPE } from './useFloorplanLocalStore'
import { swapFraming, floorFramingFamily } from '../services/framingSwap'
import { stairMaterialForFloor, stairMaterialOf } from '../services/stairs'
import {
  DEFAULT_WIZARD_STATE,
  completeWizardGroup as completeWizardGroupState,
  loadWizardState,
  patchWizardData,
  saveWizardState,
  setWizardCurrentGroup,
  type ProjectContextWizardState,
} from '../components/ProjectContext/wizardState'
import { framedShiftM } from '../services/doorStyle'
import { planDoorSwing } from '../services/doorSwing'
import {
  loadWizardState as loadOnboardingWizardState,
  saveWizardState as saveOnboardingWizardState,
  mergeMeta as mergeOnboardingMeta,
} from '../onboarding/storage'

// ─── Camera Presets ────────────────────────────────────────────────────────────
/**
 * TYP., ASKED. A door, window or wall just changed in a way a typical shares
 * (size, type, framing) and there are others like it: the edit rail asks
 * whether they change too. Mitchell expected it to ask, and it waited for
 * someone to find TYP at the bottom of the rail.
 */
/** What a described building still needs once its hand-drawn outline is framed. */
export interface DescribePending {
  drawingId: string
  storeys: number
  floor?: 'slab' | 'joists' | 'i-joist' | 'skids' | 'none'
  joistElement?: string
  roof?: { element: string; pitch: string }
  openings: OpeningToPlace[]
  /** A multi-family building drawn by hand (see DescribeBuild.multiFamily). */
  multiFamily?: { podium: boolean; parkadeLevels: number; woodStoreys: number; ground?: 'concrete' | 'steel' }
}

export interface TypicalAsk {
  kind: 'object' | 'wall'
  /** The object's id, or `${drawingId}:${userIndex}` for a drawn wall. */
  key: string
  /** Already in a typical: the others have followed it. Null: they have not. */
  mark: string | null
  /** Marked: the rest of the mark (ids or `${drawingId}:${index}`). Not marked:
   *  the ones that were like it before the change, which "All" brings along. */
  others: string[]
  /** Its typical fields before the first change, which "Just this one" puts
   *  the rest of a mark back to. */
  before: Record<string, unknown>
}

export interface CameraPreset {
  position: [number, number, number]
  target: [number, number, number]
}

// ─── Annotation persistence ────────────────────────────────────────────────────

const ANNOTATIONS_KEY = 'theprints3d-annotations'

function loadPersistedAnnotations(): Annotation[] {
  try {
    const raw = localStorage.getItem(ANNOTATIONS_KEY)
    if (raw) return JSON.parse(raw) as Annotation[]
  } catch { /* ignore */ }
  return []
}

function saveAnnotations(annotations: Annotation[]) {
  try {
    localStorage.setItem(ANNOTATIONS_KEY, JSON.stringify(annotations))
  } catch { /* ignore */ }
}

// ─── Default Layers ────────────────────────────────────────────────────────────

const DEFAULT_LAYERS: Layer[] = [
  {
    id: 'structure',
    label: 'Structure',
    color: '#94a3b8',
    visible: true,
    opacity: 1,
    sourceTypes: ['structural', 'architectural'],
    icon: '🏗️',
  },
  {
    id: 'walls',
    // Off by default: show the stud framing, not the translucent solid wall
    // volumes over it. Toggle "Walls" on in the Layers panel for a solid view.
    label: 'Walls',
    color: '#e2e8f0',
    visible: false,
    opacity: 1,
    sourceTypes: ['floor-plan', 'architectural'],
    icon: '🧱',
  },
  {
    id: 'floors',
    // Off by default: until a real subfloor / excavation model exists, leave the
    // floor as the traced PRINT so the user can keep tracing on it. Toggle
    // "Floors" on in the Layers panel to drop a solid slab over the print.
    label: 'Floors',
    color: '#d4a574',
    visible: false,
    opacity: 0.8,
    sourceTypes: ['floor-plan', 'architectural'],
    icon: '▭',
  },
  {
    id: 'ceiling',
    label: 'Ceiling / RCP',
    color: '#f1f5f9',
    visible: true,
    opacity: 0.6,
    sourceTypes: ['rcp'],
    icon: '⬜',
  },
  {
    id: 'doors-windows',
    label: 'Doors & Windows',
    color: '#7dd3fc',
    visible: true,
    opacity: 1,
    sourceTypes: ['floor-plan', 'architectural'],
    icon: '🚪',
  },
  {
    id: 'framing',
    label: 'Framing',
    color: '#d4a574',
    visible: false,
    opacity: 0.85,
    sourceTypes: ['floor-plan', 'architectural'],
    icon: '🪵',
  },
  {
    id: 'electrical',
    label: 'Electrical',
    color: '#fbbf24',
    visible: true,
    opacity: 1,
    sourceTypes: ['electrical'],
    icon: '⚡',
  },
  {
    id: 'plumbing',
    label: 'Plumbing',
    color: '#38bdf8',
    visible: true,
    opacity: 1,
    sourceTypes: ['plumbing'],
    icon: '💧',
  },
  {
    id: 'mechanical',
    label: 'Mechanical / HVAC',
    color: '#a78bfa',
    visible: true,
    opacity: 1,
    sourceTypes: ['mechanical'],
    icon: '🌀',
  },
  {
    id: 'furniture',
    label: 'Furniture',
    color: '#86efac',
    visible: false,
    opacity: 0.8,
    sourceTypes: ['floor-plan', 'architectural'],
    icon: '🪑',
  },
  {
    id: 'annotations',
    label: 'Annotations',
    color: '#f87171',
    visible: true,
    opacity: 1,
    sourceTypes: ['floor-plan', 'rcp', 'architectural', 'structural', 'electrical', 'plumbing', 'mechanical'],
    icon: '📐',
  },
]

const DEFAULT_MODEL: Model3D = {
  status: 'idle',
  floorLevels: [],
  boundingBox: null,
  scale: 1,
  generatedAt: null,
}

const DEFAULT_FLOORPLAN_OVERLAY: FloorplanOverlayState = {
  drawingId: null,
  visible: true,
  locked: false,
  snapToGrid: true,
  calibrationMode: false,
  traceModeActive: false,
  orbitLocked: false,
  guidedStep: 1,
  // CENTERED on the workspace. The plan owns the middle at all times — drawers
  // retract during action and are globally exclusive, so the plan is never
  // permanently covered (workspace-sacred). Was nudged screen-right to dodge the
  // Build drawer, but that left the plan off-centre and meant panel transparency
  // revealed only empty background instead of the plan behind it.
  position: [0, 0],
  scale: [12, 8],
  rotationDeg: 0,
  opacity: 0.65,
  // Print STAYS DOWN by default on upper storeys. Lifting it to the working
  // floor put the ground-floor plan in your face while framing above it, and on
  // a platform-framed build the upper storey mostly repeats the exterior shell
  // anyway — you don't need the plan up there. "⬆ Plan follows floor" lifts it.
  printAtGround: true,
}

const HISTORY_LIMIT = 80

// Drawings ever added this session, by id — kept OUTSIDE the store because
// Drawing holds a File and blob URLs that can't survive the JSON snapshot
// round-trip. Lets undo restore a removed drawing and redo re-add one.
const drawingPool = new Map<string, Drawing>()

export interface WorkspaceHistorySnapshot {
  /** Which drawings existed, in order — add/remove drawing is undoable */
  drawingIds: string[]
  drawingStates: Array<{
    id: string
    parsedWalls: ParsedWall[]
    scaleMmPerPx: number | null
    scaleNotation: string | null
    scaleConfidence: Drawing['scaleConfidence']
  }>
  layers: Array<Pick<Layer, 'id' | 'visible' | 'opacity'>>
  productPlacements: ProductPlacement[]
  placedObjects: PlacedObject[]
  plumbingLines: TracedLine[]
  electricalLines: TracedLine[]
  hvacLines: TracedLine[]
  floorsAreas: TracedLine[]
  roofAreas: TracedLine[]
  roomCeilings?: RoomCeiling[]
  balconies?: Balcony[]
  circuits: Circuit[]
  annotations: Annotation[]
  measurements: Measurement[]
  userTraces: UserTrace[]
  floorplanOverlay: FloorplanOverlayState
  wizardState: ProjectContextWizardState
  wizardInputs: WorkspaceWizardInputs | null
  model: Model3D
  buildResult: BuildResult | null
  constructionDecisions: Decision[]
  detectedWallTypes: DetectedWallType[]
  correctionCount: number
  corrections: CorrectionRecord[]
}

function deepCopy<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value)
    } catch {
      return JSON.parse(JSON.stringify(value)) as T
    }
  }
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * THE GROUND STOREY UNDER THE WOOD, drawn by hand. A concrete podium: its
 * outside walls cast, a 2 h separation, and a suspended slab over it. A steel
 * stud ground floor (Describe it builds both): its outside walls 6" steel,
 * the rest swapped to their steel size, party walls staying double; wood
 * joists go on over it. Mutates the draft it is given.
 */
function groundStoreyTo(d: Drawing, floorsAreas: TracedLine[], ground: 'concrete' | 'steel', firstWood: number, s?: AppState): void {
  const walls = d.parsedWalls.filter((w) => w.source === 'user' && (w.level ?? 0) === 0)
  const outside = perimeterTest(walls)
  // Thickness before, by index into parsedWalls, so the outside face holds.
  const before = new Map<number, number>()
  const stash = (w: ParsedWall) => {
    before.set(d.parsedWalls.indexOf(w), renderWallThicknessM(w, d.scaleMmPerPx))
    if (!w.groundWas) {
      w.groundWas = {
        framingType: w.framingType, wallType: w.wallType, exteriorMaterial: w.exteriorMaterial,
        interiorMaterial: w.interiorMaterial, fireSeparation: w.fireSeparation,
        roleByHand: w.roleByHand, sizeByHand: w.sizeByHand,
      }
    }
  }
  for (const w of walls) {
    if (ground === 'steel') {
      const ft = outside(w) ? 'steel-6' : swapFraming(w.framingType, 'steel')
      if (!ft) continue
      stash(w)
      w.framingType = ft
      w.wallType = FRAMING_TO_WALLTYPE[ft] ?? w.wallType
      w.sizeByHand = true
      if (/podium/i.test(w.fireSeparation ?? '')) w.fireSeparation = undefined
      continue
    }
    if (!outside(w)) continue
    stash(w)
    w.framingType = 'concrete'
    w.wallType = FRAMING_TO_WALLTYPE.concrete ?? w.wallType
    w.exteriorMaterial = 'castConcrete'
    w.interiorMaterial = 'castConcrete'
    w.roleByHand = true
    w.sizeByHand = true
    w.fireSeparation = '2 h podium (BCBC 3.2.1.2)'
  }
  // Straight up and flush: the podium keeps the building's outside face and
  // takes its extra thickness inside (services/stacking).
  holdFaces(d, before, s)
  if (ground !== 'concrete') return
  for (const a of floorsAreas) {
    if ((a.level ?? 0) !== firstWood) continue
    slabOf(a)
  }
}

/** A floor made a cast slab, what it was kept so another ground can put it back. */
function slabOf(a: TracedLine): void {
  if (!a.groundWas) a.groundWas = { elementType: a.elementType, size: a.size, material: a.material }
  a.elementType = 'Concrete Slab'; a.size = '8in'; a.material = 'Concrete'
}

/** Write holdOutsideFace's moves back into the drawing; with the state, the
 *  doors, windows and parts on those walls go with them (towWithWalls). */
function holdFaces(d: Drawing, before: ReadonlyMap<number, number>, s?: AppState): void {
  const moves: Array<{ before: ParsedWall; after: ParsedWall }> = []
  for (const [i, c] of holdOutsideFace(d.parsedWalls, before, d.scaleMmPerPx)) {
    const was = { ...d.parsedWalls[i] } as ParsedWall
    Object.assign(d.parsedWalls[i], c)
    moves.push({ before: was, after: d.parsedWalls[i] })
  }
  if (s) towWithWalls(s, d.id, moves)
}

/**
 * Undo what the building's Ground did, so another can be picked: the ground
 * storey's walls back to what they were (outside face held), the parkade walls
 * and slabs it cast taken away, and the floors it made slabs put back.
 */
function groundStoreyBack(d: Drawing, floorsAreas: TracedLine[], s?: AppState): TracedLine[] {
  const before = new Map<number, number>()
  d.parsedWalls.forEach((w, i) => {
    const was = w.groundWas
    if (!was) return
    before.set(i, renderWallThicknessM(w, d.scaleMmPerPx))
    w.framingType = was.framingType; w.wallType = was.wallType
    w.exteriorMaterial = was.exteriorMaterial; w.interiorMaterial = was.interiorMaterial
    w.fireSeparation = was.fireSeparation; w.roleByHand = was.roleByHand; w.sizeByHand = was.sizeByHand
    delete w.groundWas
  })
  holdFaces(d, before, s)
  d.parsedWalls = d.parsedWalls.filter((w) => !w.fromGround)
  const kept = floorsAreas.filter((a) => !a.id.startsWith('floor-drawn-parkade-'))
  for (const a of kept) {
    if (!a.groundWas) continue
    a.elementType = a.groundWas.elementType; a.size = a.groundWas.size; a.material = a.groundWas.material
    delete a.groundWas
  }
  return kept
}

// ─── Store Interface ───────────────────────────────────────────────────────────

interface AppState {
  view: AppView
  drawings: Drawing[]
  layers: Layer[]
  model: Model3D
  floorGroupingLog: FloorGroupingLogEntry[]
  selectedDrawingId: string | null
  sidebarOpen: boolean
  measurements: Measurement[]
  measureMode: boolean
  annotations: Annotation[]
  selectedAnnotationId: string | null
  annotateMode: boolean
  cameraPreset: CameraPreset | null
  productCatalog: ProductCatalogItem[]
  productPlacements: ProductPlacement[]
  /** User-placed furniture/fixtures in the 3D scene */
  placedObjects: PlacedObject[]
  /** Traced trade lines by discipline */
  plumbingLines: TracedLine[]
  electricalLines: TracedLine[]
  hvacLines: TracedLine[]
  /** Traced floor areas (rectangles) that lay a joist field. Reuses TracedLine:
   *  (x1,y1)-(x2,y2) are opposite corners; elementType=joist type, size=OC. */
  floorsAreas: TracedLine[]
  /** Traced roof areas (rectangles) that build a gable roof. Reuses TracedLine:
   *  (x1,y1)-(x2,y2) are opposite corners; elementType=roof type, size=pitch. */
  roofAreas: TracedLine[]
  /** Rooms given their own ceiling height or bulkheads (✎ Rooms). */
  roomCeilings: RoomCeiling[]
  /** Balconies (▱ Balcony). */
  balconies: Balcony[]
  /** Pending ambient-inference suggestion (flush-edge, corner trim, …). A gentle
   *  one-tap prompt (InferencePrompt) reads this; null = none. */
  inferenceSuggestion: InferenceSuggestion | null
  /** Electrical branch circuits (auto-grouped by amperage + manual). */
  circuits: Circuit[]
  /** Which trade layers are currently shown in the 3D scene */
  visibleLayers: Set<TraceLayer>
  wizardInputs: WorkspaceWizardInputs | null
  wizardState: ProjectContextWizardState
  floorplanOverlay: FloorplanOverlayState
  historyPast: WorkspaceHistorySnapshot[]
  historyFuture: WorkspaceHistorySnapshot[]

  // Smart Processing
  smartProcessor: 'heuristic' | 'ai' | 'seed-guided'
  userTraces: UserTrace[]
  seedMode: boolean
  wallTypes: WallType[]
  projectWallTypes: WallType[]
  smartStageLabel: string
  correctionCount: number
  /**
   * Every time we were wrong, and what the user said instead — see
   * `correctionLedger`. The count above only ever said HOW MANY; this says what,
   * with the measurement behind it, which is what lets the app find the one
   * systematic mistake sitting under a run of individual ones.
   */
  corrections: CorrectionRecord[]
  detectedWallTypes: DetectedWallType[]
  wallDetectionConfig: WallDetectionConfig

  // Construction Engine
  buildResult: BuildResult | null
  constructionDecisions: Decision[]

  // Preview: when true, the 3D scene may render the generic procedural sample
  // room (fallback) if no real walls/build exist. Suppressed by a real build.
  previewMode: boolean

  // Explode view: 0 = assembled, 1 = fully separated. Ephemeral viewport state.
  explodeAmount: number

  // Actions
  setView: (view: AppView) => void
  /** Add sheets to the job. `manualWalls` is the answer given at import to "who
   *  finds the walls?" — see Drawing.manualWalls and modelWalls. */
  addDrawings: (files: File[], opts?: { manualWalls?: boolean }) => string[]
  /** Tag a drawing as belonging to a storey (0 = ground), so the overlay can
   *  show the right plan per floor and the AI knows which floors have a plan. */
  assignDrawingToLevel: (id: string, floorNumber: number) => void
  /** Put the whole workspace down — drawings, build, objects, areas, runs.
   *  One undo step; drawings stay in the pool so it is fully reversible. */
  clearWorkspace: () => void
  removeDrawing: (id: string) => void
  updateDrawing: (id: string, patch: Partial<Drawing>) => void
  /** Walls drawn on a print, added to it in one undo step — see Draw it. */
  addUserWalls: (id: string, walls: Drawing['parsedWalls']) => void
  setDrawingType: (id: string, type: DrawingType) => void
  setDrawingScale: (id: string, mmPerPx: number, notation: string) => void
  /** `exact`: the wall's ends are already where they belong (the drawing
   *  system put them there), so the corner pass must not move them. */
  addUserTracedWall: (id: string, wall: ParsedWall, opts?: { exact?: boolean }) => void
  addUserTracedWalls: (id: string, walls: ParsedWall[]) => void
  /** Delete a single user-traced wall by its index within the drawing's user walls. */
  deleteUserWall: (id: string, userIndex: number) => void
  /** Set or clear a room's own ceiling height (undefined = building height). */
  setRoomHeight: (level: number, at: { x: number; y: number }, roomId: string | null, heightM: number | undefined) => string
  /** Add a bulkhead along a wall of the room, or take it off if it is there. */
  toggleRoomBulkhead: (level: number, at: { x: number; y: number }, roomId: string | null, wall: { x1: number; y1: number; x2: number; y2: number }) => string
  /** The room back to the building height, no bulkheads. */
  clearRoom: (roomId: string) => void
  /** Drop and depth (metres) of every bulkhead in a room. Undefined keeps the current value. */
  setRoomBulkheadSize: (roomId: string, size: { dropM?: number; depthM?: number }) => void
  /** Steel or wood for a room's drop ceiling and bulkheads. */
  setRoomFraming: (roomId: string, framing: 'steel' | 'wood') => void
  addBalcony: (b: Omit<Balcony, 'id'>) => string
  updateBalcony: (id: string, patch: Partial<Omit<Balcony, 'id'>>) => void
  removeBalcony: (id: string) => void
  /** Drop DETECTED walls, by their index in `parsedWalls`. Walls the user traced
   *  are ignored even if an index points at one — the panel never offers them,
   *  and this is the guard that makes that true whatever the caller does. */
  removeDetectedWalls: (id: string, indices: number[]) => void
  /**
   * TAKE OWNERSHIP OF A WALL THE DETECTOR FOUND.
   *
   * Editing is indexed to user-traced walls throughout — the rail, the pick
   * meshes, update, delete, trim, all of it addresses `parsedWalls` filtered to
   * `source === 'user'`. A wall read off the plan is `source: 'auto'`, so it
   * had no hit box, no edit rail and no way to be corrected: the walls the app
   * guessed at were the only walls you could not fix.
   *
   * Re-indexing every one of those call sites to absolute positions would touch
   * a dozen files to change nothing a user can see. Adopting is the same fix
   * from the other end and it is what the field already means — `source` says
   * who put the wall there, and the moment you correct the machine's guess, you
   * did. The guess becomes your wall, every existing edit path works on it
   * unchanged, and a later re-detection leaves it alone instead of overwriting
   * the correction.
   *
   * Returns the wall's index among user walls, ready to select, or -1 if there
   * is no such wall. Adopting an already-adopted wall is a no-op that still
   * returns its index, so a second tap costs nothing and no history step.
   */
  adoptDetectedWall: (id: string, wallIndex: number) => number
  /** Patch a single user-traced wall by its index within the drawing's user walls. */
  updateUserWall: (id: string, userIndex: number, patch: Partial<ParsedWall>) => void
  /** Every framed wall on one floor to wood or to steel, each keeping its depth
   *  (services/framingSwap). Concrete and block stay. One undo step. Returns
   *  how many walls changed. */
  setFloorFraming: (id: string, level: number, to: 'wood' | 'steel') => number
  /**
   * Carry every point load down to the foundation: a pack in the wall under
   * each pack, each floor beam's end and each beam post, storey by storey (see
   * services/pointLoads). Replaces only the packs it put in before; one undo.
   * `history: false` when it runs inside a build that already pushed one.
   */
  carryPointLoads: (id: string, opts?: { history?: boolean }) => { added: number; notes: string[] }
  /** What goes under every sill plate on concrete (services/sillSeal), one undo. */
  setSillSeal: (id: string, to: 'gasket' | 'poly' | 'none') => void
  /** How the building holds its shear walls down (services/shearWallEnds);
   *  puts the end posts in again to match, one undo. */
  setShearTies: (id: string, to: 'rods' | 'holdowns' | 'none') => void
  /** What the last carry-down could not pack: loads over openings or with no wall under them. */
  pointLoadNotes: string[]
  /** Clad every outside wall of one floor in one finish (a CladdingKind), one
   *  undo. Returns how many walls took it. */
  setFloorCladding: (id: string, level: number, kind: string) => number
  /** The open TYP. question, if a change to a door, window or wall has one. */
  typicalAsk: TypicalAsk | null
  /**
   * Describe it, with a shape that had to be drawn: what the description
   * settled beyond the outline (storeys, floor, roof, doors and windows),
   * held until the drawn outline is framed. Tied to the sheet it was made for.
   */
  describePending: DescribePending | null
  /** Something Describe it has to tell the user after the outline was framed. */
  describeNote: string | null
  clearDescribeNote: () => void
  /** All: the others take this one's size and type and join its mark (or, if
   *  they already followed, keep it). Just this one: the others stay as they
   *  were and this one leaves the mark. One undo either way. */
  answerTypicalAsk: (all: boolean) => void
  dismissTypicalAsk: () => void
  /** Live-move a user wall's endpoints WITHOUT pushing history (drag use). */
  moveUserWall: (id: string, userIndex: number, coords: Partial<Pick<ParsedWall, 'x1' | 'y1' | 'x2' | 'y2'>>) => void
  /** Move several user walls at once (a wall and the walls joined to it), and
   *  carry what is mounted on them. No undo step: the caller checkpoints. */
  moveUserWalls: (id: string, changes: ReadonlyArray<[number, { x1?: number; y1?: number; x2?: number; y2?: number }]>) => void
  /** The same, as one undo step: the dock and the wall sheet's arrows. */
  editUserWalls: (id: string, changes: ReadonlyArray<[number, { x1?: number; y1?: number; x2?: number; y2?: number }]>) => void
  /** Cut a drawn wall in two at (x, y): one undo step. The second piece is appended last. */
  splitUserWall: (id: string, userIndex: number, x: number, y: number) => void
  /** TRIM: remove the PIECE of a wall containing (px, py). Real trim semantics —
   *  point at the bit you want gone. The wall is cut at its junctions (where
   *  other same-level user walls cross it or land on it) and the piece under the
   *  point is deleted: an end piece shortens the wall, a middle piece splits it
   *  in two, and trimming the whole thing deletes it. With no junction, trims
   *  from the nearer END back to the point, which is the plain overshoot case. */
  trimUserWallAt: (id: string, userIndex: number, px: number, py: number) => void
  clearUserTracedWalls: (id: string) => void
  /** Clone walls on `fromLevel` up to the next storey at the SAME footprint, so
   *  they stand plumb (vertical) AND flush (faces in the same plane) over the
   *  ones below. `exteriorOnly` carries just the exterior-bearing shell — the
   *  smart default for an upper storey (interior layout is traced fresh). */
  /** @param toLevel where the copy goes: the storey above by default, or the
   *  level under it to carry a podium's walls down into a parkade. */
  carryWallsUp: (id: string, fromLevel: number, exteriorOnly?: boolean, toLevel?: number) => void
  clearTracingForDrawing: (id: string) => void
  selectDrawing: (id: string | null) => void
  /** @param pageOverride 1-based sheet to build from, instead of the one the
   *  page-picker chose. The "wrong sheet" escape hatch for multi-page sets. */
  processDrawing: (id: string, pageOverride?: number) => Promise<void>
  toggleLayer: (id: LayerId) => void
  setLayerOpacity: (id: LayerId, opacity: number) => void
  setSidebarOpen: (open: boolean) => void
  setModelStatus: (status: Model3D['status']) => void
  buildModel: (opts?: { auto?: boolean }) => void
  update3DModel: (finalInputs: WorkspaceWizardInputs) => void
  setFloorplanOverlayDrawing: (drawingId: string | null) => void
  updateFloorplanOverlay: (patch: Partial<FloorplanOverlayState>, recordHistory?: boolean) => void
  checkpointHistory: () => void
  undo: () => void
  redo: () => void
  /** Run several store edits as ONE undo step (a wall and the doors it tows). */
  oneUndo: (fn: () => void) => void
  updateWizardData: (partial: Partial<ProjectContextWizardState['data']>) => void
  jumpToWizardGroup: (groupId: ProjectContextWizardState['currentGroup']) => void
  completeWizardGroup: (groupId: ProjectContextWizardState['currentGroup']) => void
  resetWizard: () => void
  loadPresetDrawing: (difficulty: PresetDifficulty, practiceMode: boolean) => void
  /** DRAW IT — start a project from typed sizes instead of a print. Lays a blank
   *  sheet at a known scale, stands the footprint on it as traced walls, and
   *  puts the chosen floor underneath. See services/drawnProject. */
  startDrawnProject: (spec: DrawnProjectSpec) => void
  /** Whether this device owns the one-time Pro unlock. See services/billing.ts.
   *  Seeded from the local cache so an offline launch does not lock out someone
   *  who has already paid, then reconciled with the store when it can be asked. */
  isPro: boolean
  setPro: (isPro: boolean) => void
  /** Whether Play has answered with a live Pro product, so there is something to
   *  buy. Lives in the store, not only in billing.ts, so every gate re-renders
   *  the moment Play answers rather than at whatever happens to redraw next. */
  billingLive: boolean
  setBillingLive: (live: boolean) => void
  // Measurements
  setMeasureMode: (active: boolean) => void
  addMeasurement: (m: Omit<Measurement, 'id' | 'createdAt'>) => void
  removeMeasurement: (id: string) => void
  clearMeasurements: () => void
  // Annotations
  setAnnotateMode: (active: boolean) => void
  addAnnotation: (annotation: Omit<Annotation, 'id' | 'createdAt'>) => void
  removeAnnotation: (id: string) => void
  clearAnnotations: () => void
  updateAnnotation: (id: string, patch: Partial<Pick<Annotation, 'text' | 'icon' | 'color'>>) => void
  setSelectedAnnotationId: (id: string | null) => void
  importAnnotations: (rawJson: string) => void
  // Camera
  setCameraPreset: (p: CameraPreset) => void
  consumeCameraPreset: () => void
  setProductCatalog: (items: ProductCatalogItem[]) => void
  addProductPlacement: (placement: Omit<ProductPlacement, 'id' | 'placedAt'>) => void
  removeProductPlacement: (id: string) => void
  clearProductPlacements: () => void
  // Smart processing actions
  startTraceMode: () => void
  addTrace: (trace: UserTrace) => void
  clearTraces: () => void
  processWithSeeds: (drawingId: string) => Promise<void>
  correctElement: (wallId: string, wallTypeId: string) => void
  setProjectWallTypes: (types: WallType[]) => void
  exportCorrectionDataset: () => string
  /** The systematic mistakes the corrections add up to — see `correctionLedger`. */
  correctionLessons: () => Lesson[]
  /** Take back corrections kept from a previous session on this same sheet —
   *  see `corpus`. Returns how many were new. */
  mergeCorrections: (records: readonly CorrectionRecord[], drawingId: string) => number
  /** Act on the top lesson: fix the scale, or re-read the sheet at the drywall
   *  allowance it is really drawn to, then re-classify every wall from its
   *  pixels under the corrected assumption. Returns what it applied, or null. */
  applyTopLesson: () => Lesson | null
  setWallDetectionConfig: (patch: Partial<WallDetectionConfig>) => void
  // Construction Engine
  buildForMe: () => void
  updateDecision: (decisionId: string, chosenValue: unknown) => void
  clearBuildResult: () => void
  setPreviewMode: (on: boolean) => void
  setExplodeAmount: (amount: number) => void
  // Placed objects (furniture/fixtures)
  /** Hang a real door or window in every opening the plan draws, lay any
   *  missing slab, and — unless `roof: false` — put the roof on. Returns how
   *  many openings it filled. One undo step. */
  finishShell: (opts?: { roof?: boolean }) => number
  /** Stand the walls: hang the openings, frame around them. NO ROOF — the roof
   *  is its own step, taken when the inside is in. One undo step. */
  standWalls: () => void
  /** Put the roof on over the walls as they stand. Returns how many roof areas
   *  it added — 0 if there was already a roof. One undo step. */
  putRoofOn: (roof?: { element?: string; pitch?: string }) => number
  /** Put the ceiling on (services/ceilingPlan) with the ceiling settings, or
   *  replace the one it put on before. Board under every floor above, joists or
   *  truss chords under the roof. One undo step. Returns what it put on. */
  putCeilingOn: () => import('../services/ceilingPlan').CeilingReport[]
  /** Draw it, for a shed: the drawn project, walls stood, the roof on and the
   *  door hung in the front wall — all one undo step. */
  frameShed: (spec: DrawnProjectSpec, shed: { roof: string; pitch: string; doorWidthM: number }) => void
  /** Describe it: the drawn project from a description the General has
   *  finished asking about — framing settings, floor, openings hung, walls
   *  stood, roof on. One undo step. Returns the openings that did not fit. */
  buildFromDescription: (build: DescribeBuild) => { placed: number; unplaced: string[] }
  /** Hang described doors and windows on the outside wall each one names. */
  hangDescribedOpenings: (openings: OpeningToPlace[]) => { placed: number; unplaced: string[] }
  /** Carry the ground storey's walls straight up until there are `storeys`. */
  stackDescribedStoreys: (storeys: number) => void
  /** LAY OUT A SUITE: tap a space the walls close and a one-bed suite is laid
   *  into it (entry, bedroom, bath, kitchen, laundry, closets, the patio door
   *  and a balcony on the outside wall), on that floor and every floor above
   *  where the same space is drawn. Tapping it again lays it out fresh. One
   *  undo. `at` is in print px. */
  /**
   * ▦ Suite: lay a suite out in the space at `at` on `level`. `kind` is what
   * goes in (a one-bed when left out); `everyFloor` (the default) lays the
   * same suite on every floor up, drawing the walls round it up there where
   * they are missing.
   */
  layOutSuiteAt: (level: number, at: { x: number; y: number }, opts?: { kind?: SuiteKind; everyFloor?: boolean }) => { floors: number; name: string | null; note: string }
  /** Frame it, for a multi-family building drawn by hand: the podium, the parkade below grade and the multi-family settings. One undo. */
  standDrawnMultiFamily: (drawingId: string, mf: { podium: boolean; parkadeLevels: number; woodStoreys: number; ground?: 'concrete' | 'steel' }) => void
  /** THE BUILDING'S GROUND, picked like Excavation: wood (no podium), a cast
   *  concrete podium, or a steel stud ground floor with suites, and how many
   *  parkade levels below grade. Picking again replaces what the last pick
   *  did, so it can be changed as often as you like. */
  setBuildingGround: (drawingId: string, g: { ground: 'wood' | 'concrete' | 'steel'; parkadeLevels: number }) => void
  /** Run the General's electrical pass on a storey. Returns how many devices
   *  it placed, so the caller can say so. One undo step. */
  autoPlaceElectrical: (level?: number) => number
  /** The MEP standard's "do it for me", one step at a time (services/mepWorkflow).
   *  Each is one undo and returns how many things it placed or ran. */
  mepPlaceServes: (trade: Trade, level: number) => number
  mepPlaceSource: (trade: Trade, level: number) => number
  /** variant: which way the main line runs (0 the long way, 1 across) — "Another route". */
  mepRun: (trade: Trade, level: number, variant?: number) => number
  /** What each storey's runs were last laid from, by `${trade}:${level}`
   *  (services/mepWorkflow runInputsKey). Not saved with the job. */
  mepRunKeys: Record<string, string>
  addPlacedObject: (obj: PlacedObject) => void
  removePlacedObject: (id: string) => void
  updatePlacedObject: (id: string, patch: Partial<PlacedObject>) => void
  /** Duplicate a placed object (slightly offset); returns the new object's id. */
  clonePlacedObject: (id: string) => string
  /** TYP. — make a placed object typical (gives it a mark) or take it out of its
   *  typical. Returns the mark, or null when taken out. */
  setObjectTypical: (id: string, on: boolean) => string | null
  /** Every object like this one joins its typical and takes its size and type.
   *  Makes it typical first if it is not. One undo. Returns how many joined. */
  objectsAllLikeThis: (id: string) => number
  /** TYP. for a wall (by its index among the drawing's user walls). */
  setWallTypical: (drawingId: string, userIndex: number, on: boolean) => string | null
  /** Every wall of the same role joins its wall type and takes its framing. */
  wallsAllLikeThis: (drawingId: string, userIndex: number) => number
  // Trade trace lines
  addPlumbingLines: (lines: TracedLine[]) => void
  addElectricalLines: (lines: TracedLine[]) => void
  addHvacLines: (lines: TracedLine[]) => void
  /** Patch a trade run's pixel endpoints, whichever trade it belongs to. Lines
   *  are looked up by id across plumbing/electrical/HVAC so callers that only
   *  know "the selected run" (the gizmo) don't have to carry the trade. */
  updateTradeLine: (id: string, patch: Partial<Pick<TracedLine, 'x1' | 'y1' | 'x2' | 'y2'>>) => void
  removePlumbingLine: (id: string) => void
  removeElectricalLine: (id: string) => void
  removeHvacLine: (id: string) => void
  // Floor areas (joist fields)
  addFloorsAreas: (areas: TracedLine[]) => void
  /** Apply the pending ambient-inference suggestion (snap flush / trim corner). */
  applyInferenceSuggestion: () => void
  /** Dismiss the inference suggestion without changing anything. */
  dismissInferenceSuggestion: () => void
  removeFloorsArea: (id: string) => void
  /** Drag-move a floor area by a pixel-space delta (both corners). */
  translateFloorsArea: (id: string, dxPx: number, dyPx: number) => void
  /** Patch a floor area's pixel rect (Stretch) or its X-ray flag. */
  updateFloorsArea: (id: string, patch: Partial<Pick<TracedLine, 'x1' | 'y1' | 'x2' | 'y2' | 'transparent' | 'elementType' | 'size' | 'material'>>) => void
  /** Clone the floor area(s) on `fromLevel` up to the next storey — a guaranteed
   *  full upper floor matching the one below (no perspective-prone re-tracing). */
  carryFloorUp: (fromLevel: number, toLevel?: number) => void
  /** Wipe a storey back to blank — drop the user walls and user floor/roof areas
   *  on `level`. Backs "Custom": start this floor from scratch instead of the
   *  typical straight-up stack of the one below. */
  clearFloorLevel: (id: string, level: number) => void
  // Roof areas (gable roofs)
  addRoofAreas: (areas: TracedLine[]) => void
  removeRoofArea: (id: string) => void
  /** Drag-move a roof area by a pixel-space delta (both corners). */
  translateRoofArea: (id: string, dxPx: number, dyPx: number) => void
  /** Patch a roof area's pixel rect (Stretch) or its X-ray flag. */
  updateRoofArea: (id: string, patch: Partial<Pick<TracedLine, 'x1' | 'y1' | 'x2' | 'y2' | 'transparent' | 'elementType'>>) => void
  /** Set a roof's pitch ('6:12'); a reshaped ridge takes the same pitch. */
  setRoofPitch: (id: string, size: string) => void
  /** Commit a ridge edit (pitch/shape) for a roof area. Pass null to clear the
   *  override and fall back to the auto `size`-derived pitch. */
  setRoofRidge: (id: string, ridge: import('../types').RoofRidge | null) => void
  /** Per-roof eave overhang (metres); null clears back to the global default. */
  setRoofOverhang: (id: string, overhangM: number | null) => void
  toggleTradeLayerVisible: (layer: TraceLayer) => void
  // Electrical circuits
  addCircuit: (c: Circuit) => void
  updateCircuit: (id: string, patch: Partial<Circuit>) => void
}

// ─── Store ─────────────────────────────────────────────────────────────────────

let _nextId = 1
function genId() {
  return `drawing-${Date.now()}-${_nextId++}`
}

/**
 * TYP. FOR A BATCH OF OPENINGS: the ones in `ids` that share a kind, type and
 * size become one typical each (D1, W1…), numbered after any marks already in
 * use. Mutates the draft; call inside set().
 */
function markTypicals(objects: PlacedObject[], ids: Set<string>) {
  const sizeOf = (o: PlacedObject, axis: 'W' | 'H') => {
    const item = getCatalogItem(o.type)
    return axis === 'W' ? (item?.defaultW ?? 1) * o.scaleX : (item?.defaultH ?? 1) * o.scaleY
  }
  const marks = groupBySize(
    objects.filter((o) => ids.has(o.id)),
    (o) => sizeOf(o, 'W'), (o) => sizeOf(o, 'H'),
    objects.map((o) => o.typId),
  )
  for (const o of objects) { const m = marks.get(o.id); if (m) o.typId = m }
}

/** Infer drawing type from filename heuristics */
function inferDrawingType(name: string): DrawingType {
  const lower = name.toLowerCase()
  if (lower.includes('rcp') || lower.includes('ceiling')) return 'rcp'
  if (lower.includes('elec') || lower.includes('e-')) return 'electrical'
  if (lower.includes('plumb') || lower.includes('p-')) return 'plumbing'
  if (lower.includes('mech') || lower.includes('hvac') || lower.includes('m-')) return 'mechanical'
  if (lower.includes('struct') || lower.includes('s-')) return 'structural'
  if (lower.includes('civil') || lower.includes('c-')) return 'civil'
  if (lower.includes('arch') || lower.includes('a-') || lower.includes('floor')) return 'architectural'
  return 'floor-plan'
}

/**
 * A WALL STANDS ON THE STOREY ITS SHEET IS ON.
 *
 * Every renderer asks a wall which storey it is on (`wall.level`) and nothing
 * ever told it. A sheet knows — it carries `floorNumber`, read off the sheet
 * number or set by hand — but that never reached the walls drawn on it. So the
 * second-floor plan framed its walls on the ground, inside the ground floor's
 * own walls: from outside, one storey of framing with a roof floating above it,
 * which reads as the upper floor being half-built.
 *
 * Levels move by DELTA, not by assignment, so a storey carried up inside a sheet
 * (see carryWallsUp, which stamps `level` explicitly) keeps its stack when the
 * sheet is re-assigned. A wall with no level of its own is taken to be on the
 * sheet's current floor.
 */
function stampWallsToFloor(d: Drawing, floor: number): void {
  const was = d.floorNumber ?? 0
  const delta = floor - was
  d.floorNumber = floor
  if (delta === 0) {
    for (const w of d.parsedWalls) if (w.level === undefined) w.level = floor
    return
  }
  for (const w of d.parsedWalls) w.level = (w.level ?? was) + delta
}

/**
 * HOW MANY STOREYS THE SHELL HAS: one per sheet, or one per storey of walls
 * stacked on a single sheet, whichever is more. A building carried up on one
 * sheet (Describe it's "4 storey building", or a storey carried up by hand)
 * has one sheet and walls on four levels; counting sheets alone put its roof
 * and its only ceiling on the ground storey, inside the walls.
 */
/**
 * Where a linked object goes when its partner moves from `was` to `now`:
 * turned about the partner by the same angle, then carried with it. The same
 * turn applies in print pixels, whose x and y run with world x and z.
 */
export function carryPartner(
  was: { x: number; z: number; rotationY: number; pxX?: number; pxY?: number; level?: number },
  now: { x: number; z: number; rotationY: number; pxX?: number; pxY?: number; level?: number },
  o: { x: number; z: number; rotationY: number; pxX?: number; pxY?: number; level?: number },
): Pick<PlacedObject, 'x' | 'z' | 'rotationY' | 'pxX' | 'pxY' | 'level'> {
  const d = now.rotationY - was.rotationY
  const c = Math.cos(d), sn = Math.sin(d)
  const turn = (dx: number, dz: number): [number, number] => [dx * c + dz * sn, -dx * sn + dz * c]
  const [wx, wz] = turn(o.x - was.x, o.z - was.z)
  const out: Pick<PlacedObject, 'x' | 'z' | 'rotationY' | 'pxX' | 'pxY' | 'level'> = {
    x: now.x + wx, z: now.z + wz, rotationY: o.rotationY + d, pxX: o.pxX, pxY: o.pxY, level: o.level,
  }
  if (o.pxX !== undefined && o.pxY !== undefined && was.pxX !== undefined && was.pxY !== undefined && now.pxX !== undefined && now.pxY !== undefined) {
    const [px, py] = turn(o.pxX - was.pxX, o.pxY - was.pxY)
    out.pxX = now.pxX + px; out.pxY = now.pxY + py
  }
  if (now.level !== was.level) out.level = now.level
  return out
}

function storeyCount(sheetLevels: number | undefined, walls: ParsedWall[]): number {
  const top = walls.reduce((m, w) => Math.max(m, w.level ?? 0), 0)
  return Math.max(1, sheetLevels ?? 1, top + 1)
}

function computeFloorLevels(drawings: Drawing[]) {
  const { groups: floorGroups, floorGroupingLog } = groupByFloorWithLog(
    drawings.map((d) => ({
      id: d.id,
      name: d.name,
      floorNumber: d.floorNumber,
    })),
  )
  const levels: FloorLevel[] = []
  const numericEntries = Array.from(floorGroups.entries())
    .filter((entry): entry is [number, string[]] => entry[0] !== 'unknown')
    .sort(([a], [b]) => a - b)

  for (const [floorNum, ids] of numericEntries) {
    levels.push({
      id: `floor-${floorNum}`,
      label: floorNum === 0 ? 'Ground Floor' : floorNum < 0 ? 'Basement' : `Level ${floorNum}`,
      elevation: floorToElevation(floorNum),
      height: FLOOR_HEIGHT_M,
      drawingIds: ids,
    })
  }

  const unknownIds = floorGroups.get('unknown')
  if (unknownIds && unknownIds.length > 0) {
    const topKnownFloor = numericEntries[numericEntries.length - 1]?.[0] ?? 0
    levels.push({
      id: 'floor-unknown',
      label: 'Unknown',
      elevation: floorToElevation(topKnownFloor + 1),
      height: FLOOR_HEIGHT_M,
      drawingIds: unknownIds,
    })
  }

  return { levels, floorGroupingLog }
}

function captureSnapshot(state: AppState): WorkspaceHistorySnapshot {
  return deepCopy({
    drawingIds: state.drawings.map((d) => d.id),
    drawingStates: state.drawings.map((d) => ({
      id: d.id,
      parsedWalls: d.parsedWalls,
      scaleMmPerPx: d.scaleMmPerPx,
      scaleNotation: d.scaleNotation,
      scaleConfidence: d.scaleConfidence,
    })),
    layers: state.layers.map((l) => ({
      id: l.id,
      visible: l.visible,
      opacity: l.opacity,
    })),
    productPlacements: state.productPlacements,
    placedObjects: state.placedObjects,
    plumbingLines: state.plumbingLines,
    electricalLines: state.electricalLines,
    hvacLines: state.hvacLines,
    floorsAreas: state.floorsAreas,
    roofAreas: state.roofAreas,
    roomCeilings: state.roomCeilings,
    balconies: state.balconies,
    circuits: state.circuits,
    annotations: state.annotations,
    measurements: state.measurements,
    userTraces: state.userTraces,
    floorplanOverlay: state.floorplanOverlay,
    wizardState: state.wizardState,
    wizardInputs: state.wizardInputs,
    model: state.model,
    buildResult: state.buildResult,
    constructionDecisions: state.constructionDecisions,
    detectedWallTypes: state.detectedWallTypes,
    correctionCount: state.correctionCount,
    corrections: state.corrections,
  })
}

function applySnapshot(state: AppState, snapshot: WorkspaceHistorySnapshot) {
  // Rebuild the drawings array first — drawings may have been added or
  // removed since this snapshot. Removed ones come back from the pool.
  const existing = new Map(state.drawings.map((d) => [d.id, d]))
  state.drawings = snapshot.drawingIds
    .map((id) => existing.get(id) ?? drawingPool.get(id))
    .filter((d): d is Drawing => Boolean(d))

  for (const ds of snapshot.drawingStates) {
    const drawing = state.drawings.find((d) => d.id === ds.id)
    if (!drawing) continue
    drawing.parsedWalls = deepCopy(ds.parsedWalls)
    drawing.scaleMmPerPx = ds.scaleMmPerPx
    drawing.scaleNotation = ds.scaleNotation
    drawing.scaleConfidence = ds.scaleConfidence
  }
  for (const layerPatch of snapshot.layers) {
    const layer = state.layers.find((l) => l.id === layerPatch.id)
    if (!layer) continue
    layer.visible = layerPatch.visible
    layer.opacity = layerPatch.opacity
  }
  state.productPlacements = deepCopy(snapshot.productPlacements)
  state.placedObjects = deepCopy(snapshot.placedObjects ?? [])
  state.plumbingLines = deepCopy(snapshot.plumbingLines ?? [])
  state.electricalLines = deepCopy(snapshot.electricalLines ?? [])
  state.hvacLines = deepCopy(snapshot.hvacLines ?? [])
  state.floorsAreas = deepCopy(snapshot.floorsAreas ?? [])
  state.roofAreas = deepCopy(snapshot.roofAreas ?? [])
  state.roomCeilings = deepCopy(snapshot.roomCeilings ?? [])
  state.balconies = deepCopy(snapshot.balconies ?? [])
  state.circuits = deepCopy(snapshot.circuits ?? [])
  state.annotations = deepCopy(snapshot.annotations)
  state.measurements = deepCopy(snapshot.measurements)
  state.userTraces = deepCopy(snapshot.userTraces)
  state.floorplanOverlay = deepCopy(snapshot.floorplanOverlay)
  state.wizardState = deepCopy(snapshot.wizardState)
  state.wizardInputs = deepCopy(snapshot.wizardInputs)
  state.model = deepCopy(snapshot.model)
  state.buildResult = deepCopy(snapshot.buildResult)
  state.constructionDecisions = deepCopy(snapshot.constructionDecisions)
  state.detectedWallTypes = deepCopy(snapshot.detectedWallTypes)
  state.correctionCount = snapshot.correctionCount
  state.corrections = snapshot.corrections ?? []
  saveAnnotations(state.annotations)
  saveWizardState(state.wizardState)
}

/**
 * Run the construction engine over the current drawings' walls/openings and
 * return the framing result (or null if there's nothing to frame). Shared by
 * buildModel (Build 3D) and buildForMe so BOTH always produce framing.
 */
/**
 * SIZE THE PRINT TO THE DRAWING, NOT TO A DEFAULT SHEET.
 *
 * floorplanOverlay.scale started life at a fixed [12, 8] and was never derived
 * from anything. The walls, meanwhile, are built at the drawing's real scale —
 * so the print plane and the model only ever agreed by luck, when a sheet
 * happened to be about 11x7 metres.
 *
 * When they disagreed the result was a BLANK WORKSPACE. PrintAutoFrame computes
 * the camera from this scale, so a screenshot that read 28.5 mm/px framed the
 * camera for an 11x7 sheet while the model was 21x21 and sat entirely outside
 * the view. The G.C. reported "I found 19 walls" and the user saw nothing —
 * walls built, print loaded, camera aimed at empty space. It looked random
 * because it depended on the inferred scale.
 *
 * Only for the drawing the overlay is actually showing, so it can never stamp
 * on a print the user has positioned or calibrated by hand.
 */
function sizeOverlayToDrawing(s: AppState, id: string): void {
  if (s.floorplanOverlay.drawingId !== id) return
  const d = s.drawings.find((x) => x.id === id)
  if (!d || d.status !== 'ready') return
  const mmPerPx = d.scaleMmPerPx
  const w = d.rasterWidth
  const h = d.rasterHeight
  if (!mmPerPx || !w || !h) return
  const worldW = (w * mmPerPx) / 1000
  const worldH = (h * mmPerPx) / 1000
  // A wild inferred scale must not throw the print to the horizon. Clamped
  // rather than rejected: per the standing rule, something always comes out and
  // the user corrects it.
  const sane = (v: number) => Number.isFinite(v) && v > 0.5 && v < 500
  if (sane(worldW) && sane(worldH)) {
    s.floorplanOverlay.scale = [worldW, worldH]
  }
}

/**
 * The doors and windows someone placed, as openings on the print.
 *
 * The framing engine frames around these, and the corpus keeps them as the
 * user's answer for where the doors and windows on a sheet really are — one
 * conversion for both, so what gets learned from is what got built.
 */
export function placedOpeningsOnPrint(
  placedObjects: readonly PlacedObject[],
  scaleMmPerPx: number,
): ParsedOpening[] {
  return placedObjects
    .filter((o) => (o.type === 'door' || o.type === 'window') && o.pxX != null && o.pxY != null)
    .map((o) => {
      const item = getCatalogItem(o.type)
      // The rough opening, not the unit — the same rule the walls are framed
      // by, so the engine's decisions and the 3D framing agree on the hole.
      const widthMm = roughOpening(
        o.type,
        o.subtype,
        (item?.defaultW ?? 0.9) * o.scaleX,
        (item?.defaultH ?? (o.type === 'door' ? 2.06 : 1.13)) * o.scaleY,
      ).widthM * 1000
      // A pocket door's hole runs from the doorway out over the pocket — see
      // framedShiftM. Print pixels run with world x/z while the print sits
      // square, the same assumption `angle` below makes.
      const shiftPx = (framedShiftM(o) * 1000) / scaleMmPerPx
      return {
        x: (o.pxX as number) + shiftPx * Math.cos(o.rotationY),
        // Yaw is the NEGATIVE of the pixel angle (see `angle` below), so the
        // door's own +X runs (cos, −sin) on the print.
        y: (o.pxY as number) - shiftPx * Math.sin(o.rotationY),
        widthPx: widthMm / scaleMmPerPx,
        widthMm,
        // The real direction, not just the nearest axis. `orientation` stays as
        // the two-state approximation for the code that still reads it; `angle`
        // is what anything measuring along the wall should use, and is the only
        // one of the two that can describe a door in a wall running at 30
        // degrees. Placement yaw is the negative of the plan-pixel angle (local
        // +X runs along the wall, and pixel Y grows downward), normalised to
        // [0, PI) because a line has no front and back.
        //
        // Exact while the print sits square in the world, which is the norm; a
        // rotated overlay shifts every opening's angle by the same amount, and
        // the framing only ever compares openings against walls read off the
        // same print, so the offset cancels.
        orientation: Math.abs(Math.cos(o.rotationY)) >= Math.abs(Math.sin(o.rotationY)) ? 'horizontal' : 'vertical',
        angle: ((-o.rotationY % Math.PI) + Math.PI) % Math.PI,
        type: o.type as 'door' | 'window',
      } satisfies ParsedOpening
    })
}

function computeFramingResult(
  drawings: AppState['drawings'],
  placedObjects: PlacedObject[] = [],
): ReturnType<typeof buildFraming> | null {
  const allParsed = drawings.filter((d) => d.parsedWalls.length > 0)
  if (allParsed.length === 0) return null
  const ref = allParsed.reduce((a, b) => (a.parsedWalls.length > b.parsedWalls.length ? a : b))
  const scaleMmPerPx = ref.scaleMmPerPx ?? 23.5
  const allWalls = allParsed.flatMap((d) => d.parsedWalls)
  // Detected openings + the doors/windows the user placed (so the engine frames
  // king/jack studs + a header around each and skips studs through the opening).
  const placedOpenings = placedOpeningsOnPrint(placedObjects, scaleMmPerPx)
  const tracedOnly = useUISettingsStore.getState().traceOwnWalls
  const allOpenings = [...allParsed.flatMap((d) => detectedOpeningsToFrame(d, { tracedOnly })), ...placedOpenings]
  const cfg = useConfigStore.getState()
  const onboardingMeta = loadOnboardingWizardState().meta
  return buildFraming(allWalls, allOpenings, {
    scaleMmPerPx,
    floorHeightM: onboardingMeta.floorHeightM,
    buildingType: onboardingMeta.buildingType === 'unknown' ? 'residential-single' : onboardingMeta.buildingType,
    spacingMm: cfg.studSpacingIn * 25.4,
    studSize: cfg.defaultStudSize,
    cornerType: cfg.cornerType,
    material: cfg.framingMaterial,
    steelWidth: cfg.steelWidth,
    steelGauge: cfg.steelGauge,
    steelTrackTop: cfg.steelTrackTop,
    steelTrackBottom: cfg.steelTrackBottom,
    steelDeflectionGapMm: cfg.steelDeflectionGapMm,
  })
}

/**
 * WHAT HANGS ON A WALL GOES WITH IT (29 Dec 2026).
 *
 * Doors, windows, receptacles, switches and the rest of what is mounted on a
 * wall are their own objects with their own positions. Only the edit dock used
 * to carry them when a wall moved, and only doors and windows: a drag in Draw
 * it, a nudge on the wall sheet or a typed angle left them hanging where the
 * wall had been. Every wall move in the store now runs this, so they come too,
 * whichever tool moved the wall.
 *
 * Each part belongs to the ONE wall it sits closest to on its storey, judged
 * before the move, so a receptacle by a corner is carried by its own wall and
 * not dragged off by the wall it happens to be near.
 */
function towWithWalls(
  s: AppState,
  drawingId: string,
  moves: ReadonlyArray<{ before: ParsedWall; after: ParsedWall }>,
): void {
  if (moves.length === 0) return
  const d = s.drawings.find((dr) => dr.id === drawingId)
  if (!d) return
  const ov = s.floorplanOverlay
  const shown = s.drawings.find((dr) => dr.id === ov.drawingId) ?? s.drawings[0]
  if (!shown || shown.id !== drawingId) return
  const imageWidth = d.rasterWidth ?? 1400, imageHeight = d.rasterHeight ?? 900
  const [W, D] = ov.scale
  const rot = (ov.rotationDeg * Math.PI) / 180
  const c = Math.cos(rot), sn = Math.sin(rot)
  const toWorld = (px: number, py: number) => {
    const lx = ((px / imageWidth) - 0.5) * W
    const lz = ((py / imageHeight) - 0.5) * D
    return { x: ov.position[0] + lx * c + lz * sn, z: ov.position[1] - lx * sn + lz * c }
  }
  const users = d.parsedWalls.filter((w) => w.source === 'user')
  for (const o of s.placedObjects) {
    if (o.pxX == null || o.pxY == null || !isWallMountedType(o.type)) continue
    const level = o.level ?? 0
    // Its own wall: the nearest one on its storey that it sits in.
    let owner: ParsedWall | null = null
    let best = Infinity
    const candidates = [...users.filter((w) => (w.level ?? 0) === level && !moves.some((m) => m.after === w)), ...moves.map((m) => m.before).filter((w) => (w.level ?? 0) === level)]
    for (const w of candidates) {
      const reach = Math.max((w.thickness || 8) * 2.5, 28)
      if (!opensInWall(o.pxX, o.pxY, w, reach)) continue
      const cd = segCoords(o.pxX, o.pxY, w)
      if (cd && Math.abs(cd.perp) < best) { best = Math.abs(cd.perp); owner = w }
    }
    const m = owner && moves.find((mv) => mv.before === owner)
    if (!m) continue
    const reach = Math.max((m.before.thickness || 8) * 2.5, 28)
    const moved = followWall(o.pxX, o.pxY, m.before, m.after, reach)
    if (!moved) continue
    const wp = toWorld(moved.x, moved.y)
    o.pxX = moved.x; o.pxY = moved.y
    o.x = wp.x; o.z = wp.z
    o.rotationY = o.rotationY - segYawDelta(m.before, m.after)   // screen yaw runs opposite plan yaw
  }
}

export const useAppStore = create<AppState>()(
  immer((set, get) => {
    /**
     * ONE ACTION, ONE UNDO. Inside `asOneUndo` only the first pushHistory
     * records; the rest are the same action's inner steps. Standing walls was
     * three undo steps (hang openings, build, hang again), so Undo stopped in
     * the middle — walls standing, model marked unbuilt — and the app asked to
     * "Stand them up" over walls that were already up.
     */
    let batching = false
    let batchRecorded = false
    const asOneUndo = (fn: () => void) => {
      // Nested (a shed build stands its walls): already one step — just run it.
      if (batching) { fn(); return }
      batching = true
      batchRecorded = false
      try { fn() } finally { batching = false }
    }
    const pushHistory = () => {
      if (batching) {
        if (batchRecorded) return
        batchRecorded = true
      }
      set((s) => {
        s.historyPast.push(captureSnapshot(s))
        if (s.historyPast.length > HISTORY_LIMIT) s.historyPast.shift()
        s.historyFuture = []
      })
    }
    /** Turn planned MEP parts (pixel space) into placed objects — one undo. */
    const placePlanned = (planned: PlannedObject[]): number => {
      if (planned.length === 0) return 0
      const s = get()
      const drawing = s.drawings.find((d) => d.id === s.floorplanOverlay.drawingId) ?? s.drawings[0]
      if (!drawing) return 0
      const toWorld = overlayPixelToWorld(s.floorplanOverlay, drawing.rasterWidth ?? 1400, drawing.rasterHeight ?? 900)
      pushHistory()
      set((st) => {
        for (const p of planned) {
          const { x, z } = toWorld(p.pxX, p.pxY)
          st.placedObjects.push({
            id: genId(), type: p.type, x, z, rotationY: p.rotationY,
            scaleX: 1, scaleY: 1, scaleZ: 1, label: p.label,
            pxX: p.pxX, pxY: p.pxY, level: p.level,
          })
        }
      })
      return planned.length
    }

    return {
    view: 'model',
    drawings: [],
    layers: DEFAULT_LAYERS,
    model: DEFAULT_MODEL,
    floorGroupingLog: [],
    selectedDrawingId: null,
    sidebarOpen: true,
    measurements: [],
    measureMode: false,
    // Trust the cache first. The store is asked on launch, but a store that
    // cannot be reached must not read as "never bought it".
    isPro: readCachedPro(),
    billingLive: false,
    annotations: loadPersistedAnnotations(),
    selectedAnnotationId: null,
    annotateMode: false,
    cameraPreset: null,
    typicalAsk: null,
    describePending: null,
    describeNote: null,
    productCatalog: [],
    productPlacements: [],
    placedObjects: [],
    plumbingLines: [],
    electricalLines: [],
    hvacLines: [],
    floorsAreas: [],
    inferenceSuggestion: null,
    roofAreas: [],
    roomCeilings: [],
    balconies: [],
    circuits: [],
    visibleLayers: new Set<TraceLayer>(TRACE_LAYER_ORDER),
    wizardInputs: null,
    wizardState: loadWizardState(),
    floorplanOverlay: deepCopy(DEFAULT_FLOORPLAN_OVERLAY),
    historyPast: [],
    historyFuture: [],
    mepRunKeys: {},

    // Smart processing defaults
    smartProcessor: defaultSmartProcessingState.processor,
    userTraces: defaultSmartProcessingState.userTraces,
    seedMode: defaultSmartProcessingState.seedMode,
    wallTypes: defaultSmartProcessingState.wallTypes,
    projectWallTypes: defaultSmartProcessingState.projectWallTypes,
    smartStageLabel: defaultSmartProcessingState.stageLabel,
    correctionCount: defaultSmartProcessingState.correctionCount,
    corrections: [],
    detectedWallTypes: [],
    wallDetectionConfig: { ...DEFAULT_WALL_DETECTION_CONFIG },

    // Construction Engine
    buildResult: null,
    constructionDecisions: [],
    previewMode: true,
    explodeAmount: 0,

    setView: (view) =>
      set((s) => {
        s.view = view
      }),

    checkpointHistory: () => {
      pushHistory()
    },

    addDrawings: (files, opts) => {
      pushHistory()
      const newIds: string[] = []
      set((s) => {
        for (const file of files) {
          const id = genId()
          newIds.push(id)
          const drawing: Drawing = {
            id,
            name: file.name,
            source: 'upload',
            manualWalls: opts?.manualWalls ? true : undefined,
            type: inferDrawingType(file.name),
            file,
            pageCount: 1,
            currentPage: 1,
            previewUrl: URL.createObjectURL(file),
            rasterUrl: null,
            rasterWidth: null,
            rasterHeight: null,
            parsedWalls: [],
            parsedRooms: [],
            parsedOpenings: [],
            parsedText: [],
            parsedSymbols: [],
            parsedAnnotationCandidates: [],
            parseProgress: 0,
            floorNumber: null,
            status: 'pending',
            scaleMmPerPx: null,
            scaleNotation: null,
            scaleConfidence: null,
            uploadedAt: Date.now(),
          }
          drawingPool.set(id, drawing)
          s.drawings.push(drawing)
          if (!s.floorplanOverlay.drawingId) {
            s.floorplanOverlay.drawingId = drawing.id
          }
          logEvent('drawing.uploaded', {
            drawingId: drawing.id,
            name: drawing.name,
            type: drawing.type,
            fileType: drawing.file.type,
            size: drawing.file.size,
          })
        }
        // Stay on upload view — the wizard or uploader will navigate after
        // processing begins so the user sees progress rather than a blank list.
      })
      // Auto-analyse in the background; don't await so the UI stays responsive.
      for (const id of newIds) {
        get().processDrawing(id)
      }
      return newIds
    },

    assignDrawingToLevel: (id, floorNumber) =>
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        // The walls move with the sheet — see stampWallsToFloor.
        if (d) stampWallsToFloor(d, floorNumber)
      }),

    /**
     * BACK TO AN EMPTY GRID.
     *
     * There was no way to put the workspace down. Removing drawings one at a
     * time leaves the build, the placed objects, the slab, the roof and every
     * traced run behind, so the only real reset was reloading the page — which
     * is a fine trick for whoever wrote the app and invisible to everyone else.
     *
     * ONE undo step, and the drawings stay in the pool, so a clear you did not
     * mean is a single tap back. That is what makes it safe to put a button on;
     * an irreversible clear would need a confirm dialog, and a confirm dialog is
     * a modal in the middle of the workspace.
     */
    clearWorkspace: () => {
      pushHistory()
      set((s) => {
        for (const d of s.drawings) drawingPool.set(d.id, current(d) as Drawing)
        s.drawings = []
        s.selectedDrawingId = null
        s.floorplanOverlay = { ...deepCopy(DEFAULT_FLOORPLAN_OVERLAY) }
        s.placedObjects = []
        s.floorsAreas = []
        s.roofAreas = []
        s.roomCeilings = []
        s.balconies = []
        s.plumbingLines = []
        s.electricalLines = []
        s.hvacLines = []
        s.circuits = []
        s.buildResult = null
        s.constructionDecisions = []
        s.model = deepCopy(DEFAULT_MODEL)
        s.explodeAmount = 0
      })
    },

    removeDrawing: (id) => {
      pushHistory()
      set((s) => {
        const idx = s.drawings.findIndex((d) => d.id === id)
        if (idx !== -1) {
          // Keep the full current state (and its blob URLs alive) in the pool
          // so undo can bring the drawing back intact.
          drawingPool.set(id, current(s.drawings[idx]) as Drawing)
          s.drawings.splice(idx, 1)
        }
        if (s.selectedDrawingId === id) s.selectedDrawingId = null
        if (s.floorplanOverlay.drawingId === id) {
          s.floorplanOverlay.drawingId = s.drawings[0]?.id ?? null
        }
      })
    },

    updateDrawing: (id, patch) =>
      set((s) => {
        const d = s.drawings.find((d) => d.id === id)
        if (!d) return
        Object.assign(d, patch)

        sizeOverlayToDrawing(s, id)
      }),

    /**
     * WALLS DRAWN ON A PRINT, added to the print.
     *
     * Draw it can use the sheet you already have open as its paper and trace
     * walls on it one at a time. Those walls belong to that sheet — a second
     * drawing for the same building would leave two of it in the job — and they
     * go in as the user's own walls, so nothing has to be believed about them.
     * One undo step for the lot.
     */
    addUserWalls: (id, walls) => {
      if (walls.length === 0) return
      pushHistory()
      set((s) => {
        const d = s.drawings.find((x) => x.id === id)
        if (!d) return
        const detected = d.parsedWalls.filter((w) => w.source !== 'user')
        const mine = d.parsedWalls.filter((w) => w.source === 'user')
        d.parsedWalls = mergeAutoAndUserWalls(detected, [...mine, ...walls])
        seatOpeningsOnNewWalls(s, d, mine)
      })
    },

    setDrawingType: (id, type) =>
      set((s) => {
        const d = s.drawings.find((d) => d.id === id)
        if (d) d.type = type
      }),

    setDrawingScale: (id, mmPerPx, notation) => {
      pushHistory()
      set((s) => {
        const d = s.drawings.find((d) => d.id === id)
        if (!d) return
        // Calibrating by hand is the user telling us our scale was wrong. Record
        // it before overwriting, with the old value, so the ledger can show how
        // far off we tend to be and on what kind of sheet.
        if (d.scaleMmPerPx != null && d.scaleMmPerPx !== mmPerPx) {
          s.corrections = appendCorrection(s.corrections, {
            id: `corr-scale-${id}-${s.corrections.length}`,
            at: Date.now(),
            kind: 'scale',
            drawingId: id,
            predicted: String(d.scaleMmPerPx),
            actual: String(mmPerPx),
            confidence: d.scaleConfidence === 'parsed' ? 0.9 : 0.4,
            evidence: {
              scaleMmPerPx: d.scaleMmPerPx,
              scaleConfidence: d.scaleConfidence ?? null,
            },
          })
        }
        d.scaleMmPerPx = mmPerPx
        d.scaleNotation = notation
        d.scaleConfidence = 'parsed'
        /**
         * THE PRINT RESIZES WITH THE SCALE, HERE, FROM THE NUMBER JUST SET.
         *
         * Where a wall lands in the world is its pixel position times the print's
         * size; how thick it is and where its studs go come from mm/px. The two
         * have to move together. Calibration used to resize the print itself, in
         * the panel, from a size it had worked out BEFORE this write — so the
         * print kept the old scale while every wall's thickness took the new one.
         * Type 12 ft over a 36 ft guess and the house stayed 20 m across with
         * walls a third as thick: spindly little walls on a giant slab.
         */
        sizeOverlayToDrawing(s, id)
      })
    },

    addUserTracedWall: (id, wall, opts) => {
      pushHistory()
      const { cornerInferEnabled, cornerTolerancePx } = useConfigStore.getState()
      // Stamp the wall with the framing type/role chosen for this trace session.
      const { activeWallType, activeWallRole } = useFloorplanLocalStore.getState()
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        if (!d) return
        const autoWalls = d.parsedWalls.filter((w) => (w.source ?? 'auto') !== 'user')
        const exteriorMaterial = activeWallRole === 'exterior-bearing' ? 'stucco' : 'drywall'
        const combined = [
          ...d.parsedWalls.filter((w) => w.source === 'user'),
          // WHAT THE DRAWING SAID, NOT THE PICKER'S DEFAULT. The drawing tool
          // reads each wall's role off where it was drawn (inside or outside)
          // and sizes it from that; this stamped the picker's untouched default
          // over the top, so every wall drawn came out an exterior 2x8 with
          // stucco on it — partitions and all.
          { ...wall, source: 'user' as const, detectionConfidence: 1,
            framingType: wall.framingType ?? activeWallType, wallRole: wall.wallRole ?? activeWallRole,
            interiorMaterial: wall.interiorMaterial ?? 'drywall', exteriorMaterial: wall.exteriorMaterial ?? exteriorMaterial },
        ]
        const mineBefore = d.parsedWalls.filter((w) => w.source === 'user')
        // WHERE YOU PUT THE END IS WHERE IT STAYS. The corner pass reaches 20
        // PRINT pixels — about 47 cm at the default scale, and no smaller when
        // you zoom in to place a corner carefully — and moved the end onto the
        // nearest square meeting point after you let go, somewhere the rubber
        // band never showed. A wall from the drawing system is already joined
        // exactly (each starts on the last one's end; ends catch other ends
        // within a finger's reach on screen), so it skips the pass.
        const userWalls = cornerInferEnabled && !opts?.exact ? inferCorners(combined, cornerTolerancePx) : combined
        d.parsedWalls = mergeAutoAndUserWalls(autoWalls, userWalls)
        seatOpeningsOnNewWalls(s, d, mineBefore)
        if (tracedWallIsACorrection(autoWalls)) {
          s.corrections = appendCorrection(s.corrections, {
            id: `corr-add-${id}-${s.corrections.length}`,
            at: Date.now(),
            kind: 'wall-added',
            drawingId: id,
            predicted: null,
            actual: activeWallType,
            evidence: {
              thicknessPx: wall.thickness,
              scaleMmPerPx: d.scaleMmPerPx ?? null,
              scaleConfidence: d.scaleConfidence ?? null,
              x: wall.x1,
              y: wall.y1,
            },
          })
        }
        s.inferenceSuggestion = cornerSuggestionFor(d.parsedWalls, id)
      })
    },

    // Batch variant: one stroke may reduce to several connected walls — they
    // commit together as a single undo step.
    addUserTracedWalls: (id, walls) => {
      if (walls.length === 0) return
      pushHistory()
      // Stamp every wall in the batch with the active framing type/role.
      const { activeWallType, activeWallRole } = useFloorplanLocalStore.getState()
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        if (!d) return
        const autoWalls = d.parsedWalls.filter((w) => (w.source ?? 'auto') !== 'user')
        const exteriorMaterial = activeWallRole === 'exterior-bearing' ? 'stucco' : 'drywall'
        const mineBefore = d.parsedWalls.filter((w) => w.source === 'user')
        const userWalls = inferCorners([
          ...d.parsedWalls.filter((w) => w.source === 'user'),
          ...walls.map((w) => ({ ...w, source: 'user' as const, detectionConfidence: 1, framingType: activeWallType, wallRole: activeWallRole, interiorMaterial: 'drywall', exteriorMaterial })),
        ])
        d.parsedWalls = mergeAutoAndUserWalls(autoWalls, userWalls)
        seatOpeningsOnNewWalls(s, d, mineBefore)
        if (tracedWallIsACorrection(autoWalls)) {
          for (const w of walls) {
            s.corrections = appendCorrection(s.corrections, {
              id: `corr-add-${id}-${s.corrections.length}`,
              at: Date.now(),
              kind: 'wall-added',
              drawingId: id,
              predicted: null,
              actual: activeWallType,
              evidence: {
                thicknessPx: w.thickness,
                scaleMmPerPx: d.scaleMmPerPx ?? null,
                scaleConfidence: d.scaleConfidence ?? null,
                x: w.x1,
                y: w.y1,
              },
            })
          }
        }
        s.inferenceSuggestion = cornerSuggestionFor(d.parsedWalls, id)
      })
    },

    adoptDetectedWall: (id, wallIndex) => {
      const d = get().drawings.find((dr) => dr.id === id)
      if (!d) return -1
      const target = d.parsedWalls[wallIndex]
      if (!target) return -1

      /**
       * The user index is the count of user walls BEFORE this one, because the
       * wall is relabelled where it stands rather than appended.
       */
      const indexAmongUsers = d.parsedWalls
        .slice(0, wallIndex)
        .filter((w) => w.source === 'user').length

      // Already ours. Same index, no history step — a second tap is free.
      if (target.source === 'user') return indexAmongUsers

      pushHistory()
      set((s) => {
        const dd = s.drawings.find((dr) => dr.id === id)
        if (!dd) return
        const t = dd.parsedWalls[wallIndex]
        if (!t || t.source === 'user') return
        /**
         * RELABELLED IN PLACE, NOT RE-MERGED.
         *
         * The obvious version rebuilds the list through `mergeAutoAndUserWalls`,
         * the way tracing does. That is wrong here and quietly destructive:
         * the merge drops any auto wall `areConflicting` with a user wall, which
         * is anything parallel within 1.5x its thickness — a furred wall, a party
         * wall, the second leg of a double stud wall. Tracing a NEW wall over a
         * guess should replace that guess; adopting is not a new wall, it is the
         * same wall under new ownership, so nothing else may move or disappear.
         */
        dd.parsedWalls = dd.parsedWalls.map((w, i) => (
          i === wallIndex ? { ...w, source: 'user' as const } : w
        ))
      })
      return indexAmongUsers
    },

    // Remove a single user-traced wall (identified by its index among the
    // drawing's user walls, matching the order the overlay/UI iterate them).
    setRoomHeight: (level, at, roomId, heightM) => {
      pushHistory()
      let id = roomId ?? ''
      set((s) => {
        let r = roomId ? s.roomCeilings.find((c) => c.id === roomId) : undefined
        if (!r) {
          id = `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
          r = { id, level, x: at.x, y: at.y }
          s.roomCeilings.push(r)
        }
        r.heightM = heightM
      })
      return id
    },
    toggleRoomBulkhead: (level, at, roomId, wall) => {
      pushHistory()
      let id = roomId ?? ''
      set((s) => {
        let r = roomId ? s.roomCeilings.find((c) => c.id === roomId) : undefined
        if (!r) {
          id = `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
          r = { id, level, x: at.x, y: at.y }
          s.roomCeilings.push(r)
        }
        const same = (b: { x1: number; y1: number; x2: number; y2: number }) =>
          (Math.hypot(b.x1 - wall.x1, b.y1 - wall.y1) < 1 && Math.hypot(b.x2 - wall.x2, b.y2 - wall.y2) < 1)
          || (Math.hypot(b.x1 - wall.x2, b.y1 - wall.y2) < 1 && Math.hypot(b.x2 - wall.x1, b.y2 - wall.y1) < 1)
        const list = r.bulkheads ?? []
        r.bulkheads = list.some(same) ? list.filter((b) => !same(b)) : [...list, { x1: wall.x1, y1: wall.y1, x2: wall.x2, y2: wall.y2 }]
      })
      return id
    },
    addBalcony: (b) => {
      pushHistory()
      const id = `balcony-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      set((s) => { s.balconies.push({ ...b, id }) })
      return id
    },
    updateBalcony: (id, patch) => {
      pushHistory()
      set((s) => { const b = s.balconies.find((x) => x.id === id); if (b) Object.assign(b, patch) })
    },
    removeBalcony: (id) => {
      pushHistory()
      set((s) => { s.balconies = s.balconies.filter((x) => x.id !== id) })
    },
    clearRoom: (roomId) => {
      pushHistory()
      set((s) => { s.roomCeilings = s.roomCeilings.filter((c) => c.id !== roomId) })
    },
    setRoomBulkheadSize: (roomId, size) => {
      pushHistory()
      set((s) => {
        const r = s.roomCeilings.find((c) => c.id === roomId)
        if (!r?.bulkheads) return
        for (const bh of r.bulkheads) {
          if (size.dropM !== undefined) bh.dropM = size.dropM
          if (size.depthM !== undefined) bh.depthM = size.depthM
        }
      })
    },
    setRoomFraming: (roomId, framing) => {
      pushHistory()
      set((s) => { const r = s.roomCeilings.find((c) => c.id === roomId); if (r) r.framing = framing })
    },
    deleteUserWall: (id, userIndex) => {
      pushHistory()
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        if (!d) return
        const autoWalls = d.parsedWalls.filter((w) => (w.source ?? 'auto') !== 'user')
        const userWalls = d.parsedWalls.filter((w) => w.source === 'user')
        if (userIndex < 0 || userIndex >= userWalls.length) return
        userWalls.splice(userIndex, 1)
        d.parsedWalls = mergeAutoAndUserWalls(autoWalls, userWalls)
      })
    },

    /**
     * THROW AWAY WHAT THE DETECTOR SAID.
     *
     * The walls are replaced rather than mutated in place, so every consumer of
     * `drawings` recomputes: the 3D walls, the envelope, the board and the cut
     * list all read this list, and a mutation the store never announced would
     * leave the model standing on walls that are no longer in the drawing.
     */
    removeDetectedWalls: (id, indices) => {
      pushHistory()
      set((s) => {
        const i = s.drawings.findIndex((d) => d.id === id)
        if (i < 0) return
        const d = s.drawings[i]
        const drop = new Set(indices)
        const dropped = d.parsedWalls.filter((w, at) =>
          drop.has(at) && (w.source ?? 'auto') !== 'user')
        if (dropped.length === 0) return
        const kept = d.parsedWalls.filter((w) => !dropped.includes(w))
        s.drawings = s.drawings.map((x, xi) => (xi === i ? { ...d, parsedWalls: kept } : x))
        // Each wall deleted here is one the reader made up — the only evidence
        // that it reads too loosely. Without these records the on-phone tuning
        // could only ever learn to find more walls, never fewer. A wall drawn in
        // from a room's outline was never read off the ink, so deleting it says
        // nothing about the reader and is left out.
        for (const wall of dropped) {
          if (wall.roomDerived) continue
          s.corrections = appendCorrection(s.corrections, {
            id: `corr-rm-${id}-${s.corrections.length}`,
            at: Date.now(),
            kind: 'wall-removed',
            drawingId: id,
            predicted: wall.wallType ?? 'wall',
            actual: 'not-a-wall',
            confidence: wall.detectionConfidence,
            evidence: {
              thicknessPx: wall.thickness,
              scaleMmPerPx: d.scaleMmPerPx ?? null,
              scaleConfidence: d.scaleConfidence ?? null,
              x: wall.x1,
              y: wall.y1,
            },
          })
        }
      })
    },

    carryPointLoads: (id, opts) => {
      const st = get()
      const d = st.drawings.find((dr) => dr.id === id)
      if (!d) return { added: 0, notes: [] }
      const W = d.rasterWidth ?? 1400, H = d.rasterHeight ?? 900
      const overlay = st.floorplanOverlay
      const toWorld = overlayPixelToWorld(overlay, W, H)
      // The openings and what each wall is built of, from the framing plan.
      const planned = new Map(planWalls({
        drawings: st.drawings, overlay, placedObjects: st.placedObjects,
        ceilingM: 2.44, storeyM: 3, framingMaterial: 'wood', steelGauge: '20',
        steelTrackTop: 'shallow', steelDeflectionGapMm: 0, studSpacingIn: 16,
      }).map((p) => [p.wall, p]))
      const mPerPx = (overlay.scale[0] / W + overlay.scale[1] / H) / 2
      const walls: LoadWall[] = []
      d.parsedWalls.forEach((w, key) => {
        if (w.source !== 'user') return
        const a = toWorld(w.x1, w.y1), b = toWorld(w.x2, w.y2)
        const p = planned.get(w)
        walls.push({
          key, level: w.level ?? 0, ax: a.x, az: a.z, bx: b.x, bz: b.z,
          thickM: p?.thicknessM ?? (w.thickness || 10) * mPerPx,
          solid: p?.isMasonry ?? w.framingType === 'concrete',
          openings: (p?.openings ?? []).map((o) => ({ t: o.t, widthM: o.widthM })),
          packs: (w.studPacks ?? []).filter((k) => !k.load),
        })
      })
      // The flush beams each floor needs, laid out the way the 3D floor lays
      // them out (FloorJoistsLayer), then put into the world.
      const [oW, oD] = overlay.scale
      const beams: WorldBeam[] = []
      for (const area of st.floorsAreas) {
        const lv = area.level ?? 0
        if (lv < 1 || FLOOR_SLAB_TYPES.has(area.elementType) || isSkidFloor(area.elementType) || CEILING_TYPES.has(area.elementType)) continue
        const cx = (area.x1 + area.x2) / 2, cy = (area.y1 + area.y2) / 2
        const lenX = (Math.abs(area.x2 - area.x1) / W) * oW
        const lenZ = (Math.abs(area.y2 - area.y1) / H) * oD
        const below: LocalWall[] = roomWalls(d.parsedWalls, lv - 1).map((w) => ({
          x1: ((w.x1 - cx) / W) * oW, z1: ((w.y1 - cy) / H) * oD,
          x2: ((w.x2 - cx) / W) * oW, z2: ((w.y2 - cy) / H) * oD, t: ((w.thickness || 10) / W) * oW,
        }))
        const plan = planFloorSupports({ lenX, lenZ, element: area.elementType, ocM: ocToM(area.size), joistDepthM: joistProfile(area.elementType).depth, wallsBelow: below })
        const at = (s: number, q: number) => {
          const x = plan.spanAlongX ? s : q, z = plan.spanAlongX ? q : s
          const w = toWorld(cx + (x / oW) * W, cy + (z / oD) * H)
          return { x: w.x, z: w.z }
        }
        for (const bm of plan.beams) {
          const isPost = (q: number) => bm.posts.some((p) => Math.abs(p - q) < 1e-6)
          beams.push({
            level: lv,
            ends: [{ ...at(bm.s, bm.p0), onWall: !isPost(bm.p0) }, { ...at(bm.s, bm.p1), onWall: !isPost(bm.p1) }],
            posts: bm.posts.map((q) => at(bm.s, q)),
            plies: bm.plies, spanM: bm.spanM, label: bm.label,
          })
        }
      }
      const { packs, notes } = carryLoads(walls, beamLandings(beams))

      // THE SHEAR WALL END POSTS (services/shearWallEnds): on a described
      // mid-rise, an end post at each end of every wood outside, corridor and
      // party wall, storey by storey, sized bigger on the way down.
      const shearKinds: Partial<Record<string, ShearWallKind>> = { outside: 'outside', corridor: 'corridor', suite: 'suite' }
      const shearWalls: ShearWall[] = []
      if (d.shearTies && d.shearTies !== 'none') {
        d.parsedWalls.forEach((w, key) => {
          if (w.source !== 'user' || !(w.framingType ?? '').startsWith('wood')) return
          // An engineered house: only its outside walls, each end a 2-ply post.
          const kind = d.shearWallsHouse
            ? (wallKindOf(w) === 'outside' ? 'house' : undefined)
            : shearKinds[wallKindOf(w)]
          if (!kind) return
          const a = toWorld(w.x1, w.y1), b = toWorld(w.x2, w.y2)
          shearWalls.push({ key, level: w.level ?? 0, kind, ax: a.x, az: a.z, bx: b.x, bz: b.z })
        })
      }
      const endPosts = shearWallEndPosts(shearWalls, d.shearTies ?? 'none')
      // A carried pack that lands on an end post is carried by it.
      const lenOf = new Map(walls.map((w) => [w.key, Math.hypot(w.bx - w.ax, w.bz - w.az)]))
      const carried = packs.filter((p) => !endPosts.some((e) => e.key === p.key && Math.abs(e.atFrac - p.atFrac) * (lenOf.get(p.key) ?? 0) < 0.7))

      // SQUASH BLOCKS: every pack standing on a framed floor gets solid
      // blocking down through that floor, so the load stays on end grain.
      const framedFloor = new Set(st.floorsAreas
        .filter((a) => (a.level ?? 0) >= 1 && !FLOOR_SLAB_TYPES.has(a.elementType) && !isSkidFloor(a.elementType) && !CEILING_TYPES.has(a.elementType))
        .map((a) => a.level ?? 0))

      const hadLoadPacks = d.parsedWalls.some((w) => w.studPacks?.some((k) => k.load))
      if (opts?.history !== false && (carried.length || endPosts.length || hadLoadPacks)) pushHistory()
      const text = [...new Set(notes.map((n) => n.text))]
      set((s) => {
        s.pointLoadNotes = text
        const dd = s.drawings.find((dr) => dr.id === id)
        if (!dd) return
        dd.parsedWalls.forEach((w, key) => {
          if (w.source !== 'user') return
          const squash = framedFloor.has(w.level ?? 0) ? { squash: true } : {}
          const keep = (w.studPacks ?? []).filter((k) => !k.load).map((k) => {
            const { squash: _old, ...rest } = k
            void _old
            return { ...rest, ...squash }
          })
          const posts = endPosts.filter((p) => p.key === key).map((p) => ({ atFrac: p.atFrac, studs: p.studs, load: p.load, end: p.end, tie: p.tie, tieIn: p.tieIn, ...squash }))
          const mine = carried.filter((p) => p.key === key).map((p) => ({ atFrac: p.atFrac, studs: p.studs, load: p.load, ...squash }))
          if (!keep.length && !mine.length && !posts.length) { if (w.studPacks) delete w.studPacks; return }
          w.studPacks = [...posts, ...keep, ...mine]
        })
      })
      return { added: carried.length + endPosts.length, notes: text }
    },
    pointLoadNotes: [],

    setSillSeal: (id, to) => {
      if (!get().drawings.some((dr) => dr.id === id)) return
      pushHistory()
      set((s) => { const d = s.drawings.find((dr) => dr.id === id); if (d) d.sillSeal = to })
    },

    setShearTies: (id, to) => {
      if (!get().drawings.some((dr) => dr.id === id)) return
      pushHistory()
      set((s) => { const d = s.drawings.find((dr) => dr.id === id); if (d) d.shearTies = to })
      get().carryPointLoads(id, { history: false })
    },

    setFloorFraming: (id, level, to) => {
      const d0 = get().drawings.find((dr) => dr.id === id)
      const n = d0 ? d0.parsedWalls.filter((w) => w.source === 'user' && (w.level ?? 0) === level && swapFraming(w.framingType, to)).length : 0
      if (!n) return 0
      pushHistory()
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        if (!d) return
        const thickBefore = new Map<number, number>()
        d.parsedWalls.forEach((w, i) => {
          if (w.source !== 'user' || (w.level ?? 0) !== level) return
          const ft = swapFraming(w.framingType, to)
          if (!ft) return
          thickBefore.set(i, renderWallThicknessM(w, d.scaleMmPerPx))
          w.framingType = ft
          w.wallType = FRAMING_TO_WALLTYPE[ft] ?? w.wallType
        })
        // Wood to steel or back keeps the building's outside face.
        holdFaces(d, thickBefore, s as AppState)
        // Its stairs are built of what the floor is; a concrete one stays.
        for (const o of s.placedObjects) {
          if (o.type !== 'stairs' || (o.level ?? 0) !== level || stairMaterialOf(o) === 'concrete') continue
          o.stairMaterial = to
        }
      })
      return n
    },

    setFloorCladding: (id, level, kind) => {
      const outside = (w: ParsedWall) => w.source === 'user' && (w.level ?? 0) === level && (w.wallRole ?? 'exterior-bearing').startsWith('exterior')
      const d0 = get().drawings.find((dr) => dr.id === id)
      const n = d0 ? d0.parsedWalls.filter(outside).length : 0
      if (!n) return 0
      pushHistory()
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        if (!d) return
        for (const w of d.parsedWalls) {
          if (!outside(w)) continue
          w.cladding = kind
          const face = CLADDING_FACE[kind as CladdingKind]
          if (face) w.exteriorMaterial = face
        }
      })
      return n
    },

    // Patch a single user-traced wall (by index among user walls), e.g. to
    // change its interior/exterior finish materials.
    updateUserWall: (id, userIndex, patch) => {
      pushHistory()
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        if (!d) return
        const userWalls = d.parsedWalls.filter((w) => w.source === 'user')
        const target = userWalls[userIndex]
        if (!target) return
        const before = wallShared(target)
        const changed = TYPICAL_WALL_FIELDS.some((k) => k in patch && patch[k] !== target[k])
        const was = { ...target } as ParsedWall
        // A new stud size keeps the outside face (services/stacking), for this
        // wall and the ones sharing its wall type below.
        const thickBefore = new Map<number, number>()
        if ('framingType' in patch && patch.framingType !== target.framingType) {
          thickBefore.set(d.parsedWalls.indexOf(target), renderWallThicknessM(target, d.scaleMmPerPx))
          if (target.typId) d.parsedWalls.forEach((w, i) => {
            if (w !== target && w.source === 'user' && w.typId === target.typId && w.framingType !== patch.framingType) thickBefore.set(i, renderWallThicknessM(w, d.scaleMmPerPx))
          })
        }
        Object.assign(target, patch)
        // A wall written to a new line carries what hangs on it (towWithWalls).
        if (was.x1 !== target.x1 || was.y1 !== target.y1 || was.x2 !== target.x2 || was.y2 !== target.y2) {
          towWithWalls(s as AppState, id, [{ before: was, after: target }])
        }
        // TYP.: a wall type changes everywhere it is used.
        const shared = target.typId ? sharedPatch(patch, TYPICAL_WALL_FIELDS) : null
        const key = `${id}:${userIndex}`
        const others: string[] = []
        if (shared) {
          for (const dr of s.drawings) {
            const us = dr.parsedWalls.filter((w) => w.source === 'user')
            us.forEach((w, i) => {
              if (w !== target && w.typId === target.typId) { Object.assign(w, shared); others.push(`${dr.id}:${i}`) }
            })
          }
        }
        holdFaces(d, thickBefore, s as AppState)
        if (!changed) return
        const open = s.typicalAsk?.key === key ? s.typicalAsk : null
        if (target.typId) {
          s.typicalAsk = others.length
            ? { kind: 'wall', key, mark: target.typId, others, before: open?.before ?? before }
            : null
        } else {
          const like = open ? open.others : wallsLikeThis({ ...target, ...before } as ParsedWall, userWalls).filter((i) => i !== userIndex).map((i) => `${id}:${i}`)
          s.typicalAsk = like.length ? { kind: 'wall', key, mark: null, others: like, before: open?.before ?? before } : null
        }
      })
    },

    // TRIM a wall by pointing at the piece to remove.
    //
    // The corner-trim inference only fires when the app NOTICES an overshoot, and
    // only in the band it considers a stub. This is the manual version: cut the
    // wall at its junctions and delete the piece you pointed at.
    //
    // Junctions = where another same-level user wall crosses this one, or lands
    // its endpoint on it. Those points split the wall into pieces; the one
    // containing (px, py) goes. With no junction at all, the "piece" is from the
    // nearer END back to the point — which is exactly a plain overshoot with
    // nothing crossing it.
    trimUserWallAt: (id, userIndex, px, py) => {
      pushHistory()
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        if (!d) return
        const userWalls = d.parsedWalls.filter((w) => w.source === 'user')
        const w = userWalls[userIndex]
        if (!w) return
        const dx = w.x2 - w.x1, dy = w.y2 - w.y1
        const len2 = dx * dx + dy * dy
        if (len2 < 1) return
        const at = (t: number) => ({ x: w.x1 + t * dx, y: w.y1 + t * dy })
        // Where along the wall (0..1) the user pointed.
        const tHit = Math.max(0, Math.min(1, ((px - w.x1) * dx + (py - w.y1) * dy) / len2))

        // Junction parameters along this wall, from every OTHER wall on the same
        // level: both its endpoints projected on, kept only if they actually sit
        // on this wall (within tolerance) and not at the very ends.
        const TOL = 14   // px — an endpoint this close counts as landing on us
        const level = w.level ?? 0
        const cuts: number[] = []
        for (const o of userWalls) {
          if (o === w || (o.level ?? 0) !== level) continue
          for (const [ox, oy] of [[o.x1, o.y1], [o.x2, o.y2]] as const) {
            const t = ((ox - w.x1) * dx + (oy - w.y1) * dy) / len2
            if (t <= 0.02 || t >= 0.98) continue
            const p = at(t)
            if (Math.hypot(ox - p.x, oy - p.y) <= TOL) cuts.push(t)
          }
        }
        cuts.sort((a, b) => a - b)

        // The piece under the point, bounded by the nearest cut either side.
        let lo = 0, hi = 1
        for (const c of cuts) {
          if (c <= tHit && c > lo) lo = c
          if (c >= tHit && c < hi) hi = c
        }
        // Nothing crossing it → treat the stub between the point and the nearer
        // end as the piece, so a plain overshoot still trims in one tap.
        if (cuts.length === 0) {
          if (tHit < 0.5) hi = tHit
          else lo = tHit
        }

        const keepStart = lo > 0.02
        const keepEnd = hi < 0.98
        const idxInAll = d.parsedWalls.indexOf(w)
        if (!keepStart && !keepEnd) {
          // The whole wall was the piece.
          d.parsedWalls.splice(idxInAll, 1)
          return
        }
        const A = at(lo), B = at(hi)
        if (keepStart && keepEnd) {
          // Middle piece removed → the wall becomes two.
          const tail: ParsedWall = { ...w, x1: B.x, y1: B.y }
          w.x2 = A.x; w.y2 = A.y
          d.parsedWalls.splice(idxInAll + 1, 0, tail)
        } else if (keepStart) {
          w.x2 = A.x; w.y2 = A.y          // trimmed off the far end
        } else {
          w.x1 = B.x; w.y1 = B.y          // trimmed off the near end
        }
      })
    },

    // Live coordinate move for a user wall WITHOUT pushing history — used during
    // a drag (one checkpoint is taken at drag start instead). Only touches the
    // endpoints so a fast drag stays cheap and the live walls follow instantly.
    splitUserWall: (id, userIndex, x, y) => {
      pushHistory()
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        if (!d) return
        const autoWalls = d.parsedWalls.filter((w) => (w.source ?? 'auto') !== 'user')
        const userWalls = d.parsedWalls.filter((w) => w.source === 'user')
        const w = userWalls[userIndex]
        if (!w) return
        const second = { ...w, x1: x, y1: y }
        w.x2 = x; w.y2 = y
        d.parsedWalls = mergeAutoAndUserWalls(autoWalls, [...userWalls, second])
      })
    },
    moveUserWall: (id, userIndex, coords) => {
      get().moveUserWalls(id, [[userIndex, coords]])
    },

    moveUserWalls: (id, changes) => {
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        if (!d) return
        const userWalls = d.parsedWalls.filter((w) => w.source === 'user')
        const moves: Array<{ before: ParsedWall; after: ParsedWall }> = []
        for (const [userIndex, coords] of changes) {
          const target = userWalls[userIndex]
          if (!target) continue
          const before = { ...target } as ParsedWall
          if (coords.x1 !== undefined) target.x1 = coords.x1
          if (coords.y1 !== undefined) target.y1 = coords.y1
          if (coords.x2 !== undefined) target.x2 = coords.x2
          if (coords.y2 !== undefined) target.y2 = coords.y2
          if (before.x1 !== target.x1 || before.y1 !== target.y1 || before.x2 !== target.x2 || before.y2 !== target.y2) {
            moves.push({ before, after: target })
          }
        }
        towWithWalls(s as AppState, id, moves)
      })
    },

    editUserWalls: (id, changes) => {
      if (changes.length === 0) return
      pushHistory()
      get().moveUserWalls(id, changes)
    },

    clearUserTracedWalls: (id) => {
      pushHistory()
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        if (!d) return
        d.parsedWalls = d.parsedWalls.filter((w) => (w.source ?? 'auto') !== 'user')
      })
    },

    // Carry the build up: clone the user walls on `fromLevel` onto the storey
    // above at the SAME footprint, so upper floors stand plumb on the one below
    // — real construction, not boxes stacked freehand. Skips any wall whose
    // footprint already exists on the target level so it's safe to re-tap.
    // EXTERIOR ONLY by default: the shell carries up plumb and inline, but the
    // interior layout does not — an upper storey needs stairs, and that opening
    // alone rearranges the partitions. Pass false to clone every wall.
    carryWallsUp: (id, fromLevel, exteriorOnly = true, to) => {
      pushHistory()
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        if (!d) return
        const autoWalls = d.parsedWalls.filter((w) => (w.source ?? 'auto') !== 'user')
        const userWalls = d.parsedWalls.filter((w) => w.source === 'user')
        const toLevel = to ?? fromLevel + 1
        const sameFootprint = (a: ParsedWall, b: ParsedWall) =>
          Math.abs(a.x1 - b.x1) < 2 && Math.abs(a.y1 - b.y1) < 2 &&
          Math.abs(a.x2 - b.x2) < 2 && Math.abs(a.y2 - b.y2) < 2
        // ONLY THE EXTERIOR SHELL CARRIES UP. Interior partitions differ per
        // storey; the exterior walls stack plumb and flush.
        //
        // Tested on GEOMETRY, not on the wallRole label, because the label cannot
        // be trusted here: every traced wall is stamped 'exterior-bearing' by
        // default, so an interior wall reads as exterior unless the user
        // remembered to change the picker — and interior walls were duly carried
        // up. A wall that runs along the edge of the storey's footprint is
        // exterior; one that cuts across the middle is not, whatever it is
        // labelled.
        // CARRY UP WHATEVER IS ACTUALLY DOWN THERE — traced or detected.
        //
        // This read only `userWalls`, so a storey whose walls came from detection
        // (a preset, or "Find the rest") had nothing to carry: switching to the
        // floor above produced an empty storey and you had to trace the whole
        // shell again by hand. The shell is the shell however it got there.
        // Clones are stamped 'user' below, because once carried they are walls
        // you own and can edit like any other.
        const atLevel = d.parsedWalls.filter((w) => (w.level ?? 0) === fromLevel)
        const xs = atLevel.flatMap((w) => [w.x1, w.x2])
        const ys = atLevel.flatMap((w) => [w.y1, w.y2])
        const minX = Math.min(...xs), maxX = Math.max(...xs)
        const minY = Math.min(...ys), maxY = Math.max(...ys)
        // Generous enough for a hand-traced line that wanders off the edge.
        const tol = Math.max(12, Math.max(maxX - minX, maxY - minY) * 0.04)
        const onPerimeter = (w: ParsedWall) =>
          (Math.abs(w.x1 - minX) < tol && Math.abs(w.x2 - minX) < tol) ||
          (Math.abs(w.x1 - maxX) < tol && Math.abs(w.x2 - maxX) < tol) ||
          (Math.abs(w.y1 - minY) < tol && Math.abs(w.y2 - minY) < tol) ||
          (Math.abs(w.y1 - maxY) < tol && Math.abs(w.y2 - maxY) < tol)

        const clones = atLevel
          .filter((w) => !exteriorOnly || onPerimeter(w))
          // A wall that already SPANS into the storey above is up there already —
          // cloning it would bury a second wall inside the first.
          .filter((w) => !wallCoversLevel(w, toLevel))
          .filter((w) => !userWalls.some((u) => wallCoversLevel(u, toLevel) && sameFootprint(u, w)))
          // SAME footprint coords → plumb (vertical). A podium wall goes up as
          // the wood it was before the Ground made it concrete or steel.
          .map((w) => {
            const { groundWas, fromGround: _g, ...rest } = w
            void _g
            return { ...rest, ...(groundWas ?? {}), level: toLevel, source: 'user' as const }
          })
        if (clones.length === 0) return
        // FLUSH ON THE OUTSIDE FACE, not the middle of the wall: a wall of a
        // different thickness than the one under it keeps the face below
        // (services/stacking).
        const src = atLevel.filter((w) => !exteriorOnly || onPerimeter(w))
          .filter((w) => !wallCoversLevel(w, toLevel))
          .filter((w) => !userWalls.some((u) => wallCoversLevel(u, toLevel) && sameFootprint(u, w)))
        const thick = new Map(src.map((w, i) => [i, renderWallThicknessM(w, d.scaleMmPerPx)]))
        for (const [i, c] of holdOutsideFace(clones, thick, d.scaleMmPerPx)) Object.assign(clones[i], c)
        // Clones inherit corners from already-clean source walls — append as-is.
        d.parsedWalls = mergeAutoAndUserWalls(autoWalls, [...userWalls, ...clones])
      })
    },

    clearTracingForDrawing: (id) => {
      pushHistory()
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        if (!d) return
        d.parsedWalls = d.parsedWalls.filter((w) => (w.source ?? 'auto') !== 'user')
        s.userTraces = []
        s.seedMode = false
        s.smartStageLabel = 'Heuristic Detection'
      })
    },

    selectDrawing: (id) =>
      set((s) => {
        s.selectedDrawingId = id
      }),

    processDrawing: async (id, pageOverride) => {
      const drawing = get().drawings.find((d) => d.id === id)
      if (!drawing || drawing.status === 'processing') return

      logEvent('drawing.processing.started', { drawingId: id, name: drawing?.name })
      set((s) => {
        const d = s.drawings.find((d) => d.id === id)
        if (d) { d.status = 'processing'; d.parseProgress = 0 }
      })

      // Onboarding 'mixed' has no classifier equivalent — assume standard single-layer
      const onboardingDrywall = loadOnboardingWizardState().meta.drywall
      const drywallCfg = onboardingDrywall === 'mixed' ? 'single-layer' : onboardingDrywall
      const patch = await runProcessor(drawing, (pct) => {
        set((s) => {
          const d = s.drawings.find((d) => d.id === id)
          if (d) d.parseProgress = pct
        })
      }, drywallCfg, pageOverride,
        // A wall we cannot measure is built the way this project builds walls.
        useConfigStore.getState().defaultStudSize === '2x6' ? 'stud-2x6' : 'stud-2x4')

      set((s) => {
        const d = s.drawings.find((d) => d.id === id)
        if (d) {
          if (patch.rasterUrl && d.rasterUrl && patch.rasterUrl !== d.rasterUrl) {
            URL.revokeObjectURL(d.rasterUrl)
          }
          if (patch.parsedWalls) {
            const preservedUser = d.parsedWalls.filter((w) => w.source === 'user')
            patch.parsedWalls = mergeAutoAndUserWalls(
              patch.parsedWalls.filter((w) => (w.source ?? 'auto') !== 'user'),
              preservedUser,
            )
          }
          Object.assign(d, patch)
          // A sheet numbered as an upper floor frames its walls up there.
          stampWallsToFloor(d, d.floorNumber ?? 0)
          // processDrawing assigns the patch itself rather than going through
          // updateDrawing, so the overlay has to be sized here too — this is
          // the path every real upload takes.
          sizeOverlayToDrawing(s, id)
        }
      })

      if (patch.status === 'ready') {
        logEvent('drawing.processing.completed', {
          drawingId: id,
          wallCount: patch.parsedWalls?.length ?? 0,
          roomCount: patch.parsedRooms?.length ?? 0,
          openingCount: patch.parsedOpenings?.length ?? 0,
          floorNumber: patch.floorNumber,
          scaleNotation: patch.scaleNotation,
        })
      } else if (patch.status === 'error') {
        logError('drawing.processing.failed', patch.errorMessage ?? 'Unknown processing error', {
          drawingId: id,
        })
      }
    },

    toggleLayer: (id) => {
      pushHistory()
      set((s) => {
        const layer = s.layers.find((l) => l.id === id)
        if (!layer) return
        layer.visible = !layer.visible
        // One toggle, both worlds: keep the trade-line visibility set in lockstep
        // with the layer so Electrical/Plumbing/HVAC control the traced lines AND
        // the built geometry — no separate, redundant trade-layer toggles.
        const traceKey: Record<string, TraceLayer> = {
          electrical: 'electrical', plumbing: 'plumbing', mechanical: 'hvac', framing: 'framing',
        }
        const tk = traceKey[id]
        if (tk) {
          const next = new Set(s.visibleLayers)
          if (layer.visible) next.add(tk); else next.delete(tk)
          s.visibleLayers = next
        }
      })
    },

    setLayerOpacity: (id, opacity) => {
      pushHistory()
      set((s) => {
        const layer = s.layers.find((l) => l.id === id)
        if (layer) layer.opacity = opacity
      })
    },

    setSidebarOpen: (open) =>
      set((s) => {
        s.sidebarOpen = open
      }),

    setModelStatus: (status) =>
      set((s) => {
        s.model.status = status
      }),

    buildModel: (opts) => {
      // Frame the walls as part of the 3D build — Build-for-me and the automatic
      // rebuild produce the same framed result; the Framing toggle controls
      // visibility. `auto: true` = a rebuild the user didn't press for (the model
      // stands itself up as they trace); it must not yank the camera or reset the
      // explode slider out from under them.
      const auto = opts?.auto === true
      const framing = computeFramingResult(get().drawings, get().placedObjects)
      const cfg = useConfigStore.getState()
      const autoFraming = cfg.buildAutoEnableFraming
      set((s) => {
        s.model.status = s.drawings.length > 0 ? 'building' : 'idle'
        s.model.generatedAt = null
        if (!auto) s.view = 'model'

        // Build floor levels from sheet numbers
        const { levels, floorGroupingLog } = computeFloorLevels(s.drawings)
        s.floorGroupingLog = floorGroupingLog
        s.model.floorLevels = levels

        if (framing) {
          s.buildResult = framing
          s.constructionDecisions = framing.decisions
          const framingLayer = s.layers.find((l) => l.id === 'framing')
          if (framingLayer && autoFraming) framingLayer.visible = true
        }

        // Complete the shell: the engine only frames WALLS, so without this a
        // build stands on nothing under open sky. Derive the slab / deck /
        // ceiling / roof from the wall footprint — the roof's eave overhang is
        // what carries the soffit + fascia. Auto areas are ALWAYS regenerated
        // so a 2nd/3rd floor rebuild gets the correct deck areas. User-traced
        // areas (IDs not starting with "auto-") are preserved as-is.
        let shell: ReturnType<typeof deriveBuildAreas> | null = null
        if (cfg.buildAutoShell) {
          const walls = s.drawings.flatMap((d) => d.parsedWalls)
          shell = deriveBuildAreas(walls, {
            levels: Math.max(1, levels.length),
            makeId: (role, level) => `auto-${role}-${level}-${genId()}`,
          })
          // Keep user-traced areas; refresh auto-derived areas for the current
          // storey count so every floor gets its slab/deck on every rebuild.
          const userFloors = s.floorsAreas.filter((a) => !a.id.startsWith('auto-'))
          const userRoofs = s.roofAreas.filter((a) => !a.id.startsWith('auto-'))
          // Auto-build the SLAB (and upper-storey decks) only — walls need
          // something to stand on. The CEILING and ROOF are deliberate steps the
          // user traces (like the roof, a ceiling shouldn't appear on its own), so
          // drop every auto-ceiling here and every auto-roof below. Any stale one
          // from a previous build is cleared because it isn't re-added.
          // …and only on a storey with no floor of its own. A floor you drew
          // (Draw it's slab or joists, an angled house's shaped slab) IS what
          // the walls stand on; the auto one is the wall box, and laid as well
          // it was a second slab under joists, or a rectangle poking out past
          // an angled wall.
          const hasOwnFloor = (level: number) => userFloors.some((a) => (a.level ?? 0) === level && !CEILING_TYPES.has(a.elementType))
          const shellFloors = shell.floors.filter((a) => !a.id.startsWith('auto-ceiling') && !hasOwnFloor(a.level ?? 0))
          s.floorsAreas = [...userFloors, ...shellFloors]
          s.roofAreas = userRoofs
        }
        // A build the user asked for starts assembled so it isn't pre-exploded;
        // an automatic one leaves the explode slider where they put it.
        if (!auto) s.explodeAmount = 0

        logEvent('model.build.started', {
          drawingCount: s.drawings.length,
          floorCount: levels.length,
          framed: framing !== null,
          uncalibratedCount: s.drawings.filter((d) => !d.scaleMmPerPx).length,
          autoShellFloors: shell?.floors.length ?? 0,
          autoShellRoofs: shell?.roofs.length ?? 0,
        })
      })
    },

    update3DModel: (finalInputs) => {
      pushHistory()
      set((s) => {
        const { levels, floorGroupingLog } = computeFloorLevels(s.drawings)
        s.wizardInputs = finalInputs
        s.floorGroupingLog = floorGroupingLog
        s.model.floorLevels = levels
        s.model.status = 'building'
        s.model.generatedAt = Date.now()
        s.view = 'model'
        logEvent('workspace.wizard.group.completed', {
          completedGroup: finalInputs.completedGroup,
          completedAt: finalInputs.completedAt,
          hasSet1Basics: finalInputs.set1BuildingBasics.length > 0,
          hasSet1Clarifications: finalInputs.set1Clarifications.length > 0,
          hasSet2Details: finalInputs.set2StructuralDetails.length > 0,
          hasSet2Clarifications: finalInputs.set2Clarifications.length > 0,
          hasSet3Finishing: finalInputs.set3FinishingDetails.length > 0,
          hasSet3Clarifications: finalInputs.set3Clarifications.length > 0,
        })
      })
    },

    updateWizardData: (partial) => {
      pushHistory()
      set((s) => {
        s.wizardState = patchWizardData(s.wizardState, partial)
        saveWizardState(s.wizardState)
      })
    },

    jumpToWizardGroup: (groupId) => {
      pushHistory()
      set((s) => {
        s.wizardState = setWizardCurrentGroup(s.wizardState, groupId)
        saveWizardState(s.wizardState)
      })
    },

    completeWizardGroup: (groupId) => {
      pushHistory()
      set((s) => {
        const nextWizardState = completeWizardGroupState(s.wizardState, groupId)
        s.wizardState = nextWizardState
        saveWizardState(s.wizardState)
        const finalInputs: WorkspaceWizardInputs = {
          ...nextWizardState.data,
          completedGroup: groupId,
          completedAt: Date.now(),
        }
        const { levels, floorGroupingLog } = computeFloorLevels(s.drawings)
        s.wizardInputs = finalInputs
        s.floorGroupingLog = floorGroupingLog
        s.model.floorLevels = levels
        s.model.status = 'building'
        s.model.generatedAt = Date.now()
        s.view = 'model'
      })
    },

    resetWizard: () => {
      pushHistory()
      set((s) => {
        s.wizardState = deepCopy(DEFAULT_WIZARD_STATE)
        s.wizardInputs = null
        saveWizardState(s.wizardState)
      })
    },

    loadPresetDrawing: (difficulty, practiceMode) => {
      pushHistory()
      const preset = createPresetDrawing(difficulty, practiceMode)
      // THE TWO-STOREY PRESET IS THE ONE WITH TWO STOREYS.
      //
      // This read `=== 'medium'`, which is the Three-Bed Ranch — a single-storey
      // plan. So the ranch quietly got a copy of itself upstairs, and "Two-Storey
      // with Garage" ('hard') got no upper floor at all: load the two-storey
      // preset and the second floor is simply missing, which reads as the
      // framing stopping halfway up the building.
      const upper = difficulty === 'hard' ? createPresetDrawing(difficulty, practiceMode) : null
      set((s) => {
        const { wizardInputs, overlayScale, ...drawingSeed } = preset
        const drawing: Drawing = {
          id: genId(),
          source: 'preset',
          presetDifficulty: difficulty,
          ...drawingSeed,
        }
        drawingPool.set(drawing.id, drawing)
        s.drawings.push(drawing)
        if (upper) {
          const { wizardInputs: _uw, overlayScale: _uo, ...upperSeed } = upper
          const d2: Drawing = {
            id: genId(),
            source: 'preset',
            presetDifficulty: difficulty,
            ...upperSeed,
            name: `${upperSeed.name} — 2nd floor`,
            floorNumber: 1,
          }
          // Its walls belong upstairs, or they frame inside the ground floor.
          stampWallsToFloor(d2, 1)
          // Windows carry up — a window over a window, the way a two-storey
          // elevation reads. Doors do not: the front door and the garage door
          // upstairs would open onto thin air.
          d2.parsedOpenings = d2.parsedOpenings.filter((o) => o.type === 'window')
          drawingPool.set(d2.id, d2)
          s.drawings.push(d2)
        }
        s.selectedDrawingId = drawing.id
        s.floorplanOverlay = {
          ...deepCopy(DEFAULT_FLOORPLAN_OVERLAY),
          drawingId: drawing.id,
          scale: overlayScale,
          calibrationMode: false,
          locked: !practiceMode,
        }
        s.wizardState = {
          ...DEFAULT_WIZARD_STATE,
          currentGroup: 'group3',
          completedGroups: ['group1', 'group2', 'group3'],
          data: {
            set1BuildingBasics: wizardInputs.set1BuildingBasics,
            set1Clarifications: wizardInputs.set1Clarifications,
            set2StructuralDetails: wizardInputs.set2StructuralDetails,
            set2Clarifications: wizardInputs.set2Clarifications,
            set3FinishingDetails: wizardInputs.set3FinishingDetails,
            set3Clarifications: wizardInputs.set3Clarifications,
          },
          savedAt: Date.now(),
        }
        saveWizardState(s.wizardState)
        s.wizardInputs = wizardInputs
        const { floorGroupingLog } = computeFloorLevels(s.drawings)
        s.floorGroupingLog = floorGroupingLog
        s.model = deepCopy(DEFAULT_MODEL)
      })
    },

    /**
     * DRAW IT — a project that starts from typed sizes.
     *
     * Same landing as a preset (sheet, overlay, wizard summary, clean model), so
     * everything downstream — tracing more walls, hanging doors, the roof, the
     * cut list — works exactly as it does on a traced print. The difference is
     * upstream: the scale is known because this sheet was drawn at it, and the
     * four shell walls are the user's own, so nothing was detected and nothing
     * has to be believed.
     */
    startDrawnProject: (spec) => {
      pushHistory()
      const project = createDrawnProject(spec)
      set((s) => {
        const drawing: Drawing = { id: genId(), source: 'preset', ...project.drawing }
        drawingPool.set(drawing.id, drawing)
        // A DRAWN PROJECT IS A NEW JOB, so its sheet is the only sheet on the
        // table. Pushing it onto the pool left whatever was loaded before it
        // there, and the shell is framed from the pool — so a box drawn on its
        // own came up wearing last night's house, print and rooms included.
        s.drawings = [drawing]
        s.selectedDrawingId = drawing.id
        // ...and nothing built on the last job stays either. The floors, roofs,
        // ceilings, doors, stairs and runs of whatever was on the table before
        // used to stay where they were, so a second Describe in a session came
        // up wearing the first one's slabs and roof, and its doors hung in air.
        s.placedObjects = []
        s.floorsAreas = []
        s.roofAreas = []
        s.roomCeilings = []
        s.balconies = []
        s.plumbingLines = []
        s.electricalLines = []
        s.hvacLines = []
        s.circuits = []
        s.buildResult = null
        s.constructionDecisions = []
        s.describePending = null
        s.describeNote = null
        s.floorplanOverlay = {
          ...deepCopy(DEFAULT_FLOORPLAN_OVERLAY),
          drawingId: drawing.id,
          scale: project.overlayScale,
          calibrationMode: false,
          // Nothing to line up: the sheet IS the model's own drawing.
          locked: true,
        }
        // FLOOR BEFORE WALLS, the way it is built. The slab (or the joist field)
        // goes down first and the shell stands on it.
        // One area per box of the footprint, so an L gets a floor under both legs.
        if (project.floorAreas.length) s.floorsAreas.push(...project.floorAreas)
        s.wizardState = {
          ...DEFAULT_WIZARD_STATE,
          currentGroup: 'group3',
          completedGroups: ['group1', 'group2', 'group3'],
          data: {
            set1BuildingBasics: project.wizardInputs.set1BuildingBasics,
            set1Clarifications: project.wizardInputs.set1Clarifications,
            set2StructuralDetails: project.wizardInputs.set2StructuralDetails,
            set2Clarifications: project.wizardInputs.set2Clarifications,
            set3FinishingDetails: project.wizardInputs.set3FinishingDetails,
            set3Clarifications: project.wizardInputs.set3Clarifications,
          },
          savedAt: Date.now(),
        }
        saveWizardState(s.wizardState)
        s.wizardInputs = project.wizardInputs
        const { floorGroupingLog } = computeFloorLevels(s.drawings)
        s.floorGroupingLog = floorGroupingLog
        s.model = deepCopy(DEFAULT_MODEL)
      })
    },

    setFloorplanOverlayDrawing: (drawingId) =>
      set((s) => {
        s.floorplanOverlay.drawingId = drawingId
      }),

    updateFloorplanOverlay: (patch, recordHistory = true) => {
      if (recordHistory) pushHistory()
      set((s) => {
        s.floorplanOverlay = {
          ...s.floorplanOverlay,
          ...patch,
        }
      })
    },

    oneUndo: (fn) => asOneUndo(fn),

    undo: () =>
      set((s) => {
        s.typicalAsk = null
        if (s.historyPast.length === 0) return
        const previous = s.historyPast.pop()
        if (!previous) return
        s.historyFuture.push(captureSnapshot(s))
        applySnapshot(s, previous)
      }),

    redo: () =>
      set((s) => {
        s.typicalAsk = null
        if (s.historyFuture.length === 0) return
        const next = s.historyFuture.pop()
        if (!next) return
        s.historyPast.push(captureSnapshot(s))
        applySnapshot(s, next)
      }),

    /** Only the billing service should call this — it is the one place that
     *  knows whether the store actually said yes. */
    setPro: (isPro) =>
      set((s) => {
        s.isPro = isPro
      }),

    setBillingLive: (live) =>
      set((s) => {
        s.billingLive = live
      }),

    setMeasureMode: (active) =>
      set((s) => {
        s.measureMode = active
        if (active) s.annotateMode = false  // mutually exclusive with annotate
      }),

    addMeasurement: (m) => {
      pushHistory()
      set((s) => {
        s.measurements.push({
          ...m,
          id: `meas-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          createdAt: Date.now(),
        })
      })
    },

    removeMeasurement: (id) => {
      pushHistory()
      set((s) => {
        const idx = s.measurements.findIndex((m) => m.id === id)
        if (idx !== -1) s.measurements.splice(idx, 1)
      })
    },

    clearMeasurements: () => {
      pushHistory()
      set((s) => {
        s.measurements = []
      })
    },

    setAnnotateMode: (active) =>
      set((s) => {
        s.annotateMode = active
        if (active) s.measureMode = false // mutually exclusive with measure
      }),

    addAnnotation: (annotation) => {
      pushHistory()
      set((s) => {
        const created: Annotation = {
          ...annotation,
          id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          createdAt: Date.now(),
        }
        s.annotations.push(created)
        s.selectedAnnotationId = created.id
        saveAnnotations(s.annotations)
      })
    },

    removeAnnotation: (id) => {
      pushHistory()
      set((s) => {
        const idx = s.annotations.findIndex((a) => a.id === id)
        if (idx !== -1) s.annotations.splice(idx, 1)
        if (s.selectedAnnotationId === id) s.selectedAnnotationId = null
        saveAnnotations(s.annotations)
      })
    },

    clearAnnotations: () => {
      pushHistory()
      set((s) => {
        s.annotations = []
        s.selectedAnnotationId = null
        saveAnnotations(s.annotations)
      })
    },

    updateAnnotation: (id, patch) => {
      pushHistory()
      set((s) => {
        const ann = s.annotations.find((a) => a.id === id)
        if (!ann) return
        if (typeof patch.text === 'string') ann.text = patch.text
        if (typeof patch.icon === 'string') ann.icon = patch.icon
        if (typeof patch.color === 'string') ann.color = patch.color
        saveAnnotations(s.annotations)
      })
    },

    setSelectedAnnotationId: (id) =>
      set((s) => {
        s.selectedAnnotationId = id
      }),

    importAnnotations: (rawJson) => {
      pushHistory()
      set((s) => {
        try {
          const parsed = JSON.parse(rawJson)
          if (!Array.isArray(parsed)) throw new Error('Invalid annotation file')
          const normalized = parsed
            .filter((item): item is Annotation => {
              return (
                item &&
                typeof item.id === 'string' &&
                Array.isArray(item.position) &&
                item.position.length === 3 &&
                typeof item.position[0] === 'number' &&
                typeof item.position[1] === 'number' &&
                typeof item.position[2] === 'number' &&
                typeof item.text === 'string' &&
                typeof item.icon === 'string' &&
                typeof item.color === 'string' &&
                typeof item.createdAt === 'number'
              )
            })
            .map((item) => ({
              id: item.id,
              position: [item.position[0], item.position[1], item.position[2]] as [number, number, number],
              text: item.text,
              icon: item.icon,
              color: item.color,
              createdAt: item.createdAt,
            }))
          s.annotations = normalized
          s.selectedAnnotationId = null
          saveAnnotations(s.annotations)
        } catch {
          // Keep existing annotations unchanged on malformed JSON
        }
      })
    },

    setCameraPreset: (p) =>
      set((s) => {
        s.cameraPreset = p
      }),

    consumeCameraPreset: () =>
      set((s) => {
        s.cameraPreset = null
      }),

    setProductCatalog: (items) =>
      set((s) => {
        s.productCatalog = items
      }),

    addProductPlacement: (placement) => {
      pushHistory()
      set((s) => {
        s.productPlacements.push({
          ...placement,
          id: `placement-${Date.now()}-${Math.round(Math.random() * 10000)}`,
          placedAt: Date.now(),
        })
      })
    },

    removeProductPlacement: (id) => {
      pushHistory()
      set((s) => {
        const idx = s.productPlacements.findIndex((p) => p.id === id)
        if (idx !== -1) s.productPlacements.splice(idx, 1)
      })
    },

    clearProductPlacements: () => {
      pushHistory()
      set((s) => {
        s.productPlacements = []
      })
    },

    // ─── Smart Processing Actions ──────────────────────────────────────────────

    startTraceMode: () =>
      set((s) => {
        s.seedMode = true
        s.smartStageLabel = 'Trace Mode: Draw on walls'
      }),

    addTrace: (trace) => {
      set((s) => {
        s.userTraces.push(trace)
      })
    },

    clearTraces: () => {
      pushHistory()
      set((s) => {
        s.userTraces = []
        s.seedMode = false
        s.smartStageLabel = 'Heuristic Detection'
      })
    },

    processWithSeeds: async (drawingId) => {
      const drawing = get().drawings.find((d) => d.id === drawingId)
      if (!drawing) return
      const traces = get().userTraces
      const types = get().projectWallTypes

      set((s) => {
        s.smartProcessor = 'seed-guided'
        s.smartStageLabel = 'Seed-guided Detection'
      })

      const { rasterizeFile } = await import('../services/pdfRasterizer')
      const { detectWalls } = await import('../services/enhancedWallDetector')
      const { extractSeedFromTraces } = await import('../services/seedDetector')

      try {
        const raster = await rasterizeFile(drawing.file, () => {})
        let seeds = extractSeedFromTraces(traces)
        if (seeds.length === 0) {
          // "Find the rest" fires after the user TRACES a wall — but tracing
          // commits via addUserTracedWall → parsedWalls (source 'user') and does
          // NOT populate userTraces, so the seed list was empty and the detector
          // found nothing ("does not find anything ever"). Fall back to the
          // user-traced walls themselves as seeds so a traced wall actually seeds.
          seeds = drawing.parsedWalls
            .filter((w) => w.source === 'user' && Math.hypot(w.x2 - w.x1, w.y2 - w.y1) >= 20)
            .map((w) => ({
              x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2,
              thicknessPx: w.thickness && w.thickness > 1 ? w.thickness : 4,
              confidence: 1,
            }))
        }
        const result = detectWalls(raster.imageData, seeds, types, drawing.scaleMmPerPx, {
          edgeThreshold: 20,
          minWallLengthPx: 40,
          minWallThicknessPx: 2,
          maxWallThicknessPx: 120,
          mergeGapPx: 4,
        })

        set((s) => {
          const d = s.drawings.find((dr) => dr.id === drawingId)
          if (d) {
            // The whole point of "find the rest": take the walls the seed-guided
            // detector actually found across the print and add them to the model.
            // Previously `result` was used only to colour the legend and the
            // detected walls were thrown away. Strip the enhanced-only fields,
            // mark them auto, and let the user's traced walls win any overlap.
            const detected: ParsedWall[] = result.map((w) => ({
              x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2,
              thickness: w.thickness,
              source: 'auto' as const,
              detectionConfidence: w.confidence,
            }))
            const userWalls = d.parsedWalls.filter((w) => w.source === 'user')
            d.parsedWalls = mergeAutoAndUserWalls(detected, userWalls)
          }
          s.detectedWallTypes = result
            .filter((w) => w.wallTypeId && w.wallTypeId !== 'unknown')
            .map((w) => ({
              wallId: `${w.x1},${w.y1}`,
              wallType: types.find((t) => t.id === w.wallTypeId)!,
              confidence: w.confidence,
              fromSeed: true,
            }))
            .filter((dwt) => dwt.wallType != null)
          s.smartStageLabel = 'Complete'
        })
      } catch {
        set((s) => { s.smartStageLabel = 'Error' })
      }
    },

    correctElement: (wallId, wallTypeId) => {
      pushHistory()
      set((s) => {
        s.correctionCount += 1
        const idx = s.detectedWallTypes.findIndex((d) => d.wallId === wallId)
        if (idx === -1) return
        const previous = s.detectedWallTypes[idx]
        const newType = s.projectWallTypes.find((t) => t.id === wallTypeId)
        if (!newType) return

        /**
         * WRITE DOWN THAT WE WERE WRONG, BEFORE WE OVERWRITE IT.
         *
         * The line below used to be the whole action: take the right answer,
         * paste it over our wrong one, bump a counter nobody read. The user's
         * correction — the only ground truth this app ever gets for free — went
         * straight in the bin.
         *
         * Keep the pixels, not just the verdict. `wallId` is "x1,y1", so the
         * wall it came from can be found again on the drawing and its measured
         * thickness recorded alongside what the user says it really is. That
         * pair is a measurement of the scale, and three of them is a corrected
         * scale for the whole sheet — see `correctionLedger`.
         */
        const drawing =
          s.drawings.find((d) => d.id === s.selectedDrawingId) ?? s.drawings[0]
        const wall = drawing?.parsedWalls.find(
          (w) => `${w.x1},${w.y1}` === wallId,
        )
        s.corrections = appendCorrection(s.corrections, {
          id: `corr-${s.correctionCount}-${wallId}`,
          at: Date.now(),
          kind: 'wall-type',
          drawingId: drawing?.id ?? 'unknown',
          predicted: previous.wallType?.id ?? null,
          actual: newType.id,
          confidence: previous.confidence,
          evidence: {
            thicknessPx: wall?.thickness,
            measuredMm: wall?.finishedMm,
            actualFinishedMm: newType.thicknessMm,
            scaleMmPerPx: drawing?.scaleMmPerPx ?? null,
            scaleConfidence: drawing?.scaleConfidence ?? null,
            x: wall?.x1,
            y: wall?.y1,
          },
        })

        s.detectedWallTypes[idx] = { ...previous, wallType: newType }
      })
    },

    /**
     * The one systematic mistake worth acting on, or null while the read looks
     * sound. Ranked the way `detectionReview` ranks doubts — the UI shows the
     * top one, because two suggestions at once is how you lose someone.
     */
    correctionLessons: (): Lesson[] => {
      const s = get()
      const drawing =
        s.drawings.find((d) => d.id === s.selectedDrawingId) ?? s.drawings[0]
      return deriveLessons(s.corrections, {
        drawingId: drawing?.id ?? null,
        scaleMmPerPx: drawing?.scaleMmPerPx ?? null,
        // Same source the processor classified against, so a lesson is measured
        // against the assumption that actually produced the mistake.
        drywall: activeDrywallConfig(),
      })
    },

    /**
     * ACT ON THE LESSON, OR IT IS JUST A NICER WAY OF BEING WRONG.
     *
     * `correctionLessons` has been able to say "the whole sheet is reading small
     * by 47%" for as long as it has existed, and the only thing that could be
     * done about it was to say it. A coach that tells you the scale is out and
     * leaves you to go and fix it by hand has not used the corrections you gave
     * it — it has only summarised them back at you.
     *
     * So this is the other half: one call that takes the top lesson and puts it
     * into force on the sheet it was learned from.
     *
     * IT DOES NOT GO THROUGH `setDrawingScale`. That action records a correction
     * before it overwrites — correctly, because a hand calibration IS the user
     * telling us we were wrong. This is not: it is the app acting on what the
     * user already told it. Writing a correction here would have the ledger
     * marking its own homework, deriving the next lesson partly from its own
     * inference, and the loop would tighten around whatever it first believed.
     *
     * AND IT RE-READS THE WALLS. Setting `scaleMmPerPx` alone changes the number
     * without changing a single wall: `wallType`, `finishedMm` and `framingMm`
     * were all decided at process time under the assumption we now know was
     * wrong, and the model, the takeoff and the material list read those fields,
     * not the scale. The lesson promises "every wall on the print lands right,
     * not just the ones you tapped", and that promise is kept here or nowhere.
     */
    /**
     * WHAT YOU TAUGHT IT LAST TIME IS STILL TRUE.
     *
     * A sheet in the corpus is keyed by the hash of its own pixels, so opening
     * the same print again is recognisably the same print — and the corrections
     * made on it the last time are still the right answers. They come back in
     * here, restamped with the id THIS session gave the drawing, because the
     * measurement lessons read only the sheet in force and a record still
     * carrying last week's drawing id would be filtered straight back out.
     *
     * Ids already present are skipped, so this can be called with the whole
     * stored set as many times as it likes.
     */
    mergeCorrections: (records, drawingId) => {
      const seen = new Set(get().corrections.map((c) => c.id))
      const fresh = records.filter((r) => !seen.has(r.id))
      if (fresh.length === 0) return 0
      set((s) => {
        for (const r of fresh) {
          s.corrections = appendCorrection(s.corrections, { ...r, drawingId })
        }
      })
      return fresh.length
    },

    applyTopLesson: (): Lesson | null => {
      const lesson = get().correctionLessons()[0] ?? null
      if (!lesson) return null
      const body = lesson.body
      // The bias lesson is a note to the detector about the NEXT sheet — it
      // carries no action label and there is nothing on this one to change.
      if (body.kind === 'detector-bias') return null

      /**
       * The drywall assumption does not live in this store. It is an onboarding
       * answer, and `activeDrywallConfig` reads it back from there every time it
       * classifies — so it is written where the classifier will actually look.
       */
      if (body.kind === 'drywall') {
        const wizard = loadOnboardingWizardState()
        saveOnboardingWizardState({
          ...wizard,
          meta: mergeOnboardingMeta(wizard.meta, { drywall: body.suggested }),
        })
      }

      pushHistory()
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === s.selectedDrawingId) ?? s.drawings[0]
        if (!d) return
        if (body.kind === 'scale') {
          d.scaleMmPerPx = body.scaleMmPerPx
          /**
           * A scale worked out from three of the user's own corrections is not
           * an inference we are hedging on — it is arithmetic on ground truth,
           * and stronger evidence than a scale note read off the paper.
           */
          d.scaleConfidence = 'parsed'
        }
        const drywall: DrywallConfig =
          body.kind === 'drywall' ? body.suggested : activeDrywallConfig()
        for (const w of d.parsedWalls) {
          /**
           * A wall the user traced is theirs. Its type came from the picker, not
           * from us measuring pixels, so there is no mistake of ours in it to
           * correct — and re-reading it here would quietly overwrite an answer
           * they gave on purpose.
           */
          if (w.source === 'user') continue
          const finishedMm = pxToMm(w.thickness, d.scaleMmPerPx)
          if (finishedMm === null) continue
          const c = classifyWallType(finishedMm, drywall)
          w.finishedMm = c.finishedMm
          w.framingMm = c.framingMm
          w.wallType = c.type
          w.typeConfidence = c.confidence
        }
      })
      return lesson
    },

    setProjectWallTypes: (types) => {
      pushHistory()
      set((s) => {
        s.projectWallTypes = types
      })
    },

    setWallDetectionConfig: (patch) => {
      set((s) => {
        Object.assign(s.wallDetectionConfig, patch)
      })
    },

    /**
     * The corrections, as a dataset something can actually learn from.
     *
     * This used to export `detectedWallTypes` — the app's CURRENT answers, after
     * the user had already fixed them. Every row said the right thing and none
     * of them recorded a mistake, so the file was useless as training data: it
     * was our output, relabelled, with the error erased.
     *
     * What a trainer needs is the pair. What we predicted, what the user said
     * instead, and the pixels we were looking at when we got it wrong.
     */
    exportCorrectionDataset: () => {
      const state = get()
      return JSON.stringify({
        version: 2,
        summary: summarizeCorrections(state.corrections),
        corrections: state.corrections,
      }, null, 2)
    },

    // ─── Construction Engine ──────────────────────────────────────────
    buildForMe: () => {
      const result = computeFramingResult(get().drawings, get().placedObjects)
      const buildAutoEnableFraming = useConfigStore.getState().buildAutoEnableFraming

      pushHistory()
      set((s) => {
        // Rebuild ALWAYS shows the model and re-derives floor levels — even when
        // there are no walls to frame (floors/roofs/objects-only). Previously it
        // silently returned when framing was null, so "Rebuild did nothing".
        const { levels, floorGroupingLog } = computeFloorLevels(s.drawings)
        s.floorGroupingLog = floorGroupingLog
        s.model.floorLevels = levels
        if (result) {
          s.buildResult = result
          s.constructionDecisions = result.decisions
          const framingLayer = s.layers.find((l) => l.id === 'framing')
          if (framingLayer && buildAutoEnableFraming) framingLayer.visible = true
        }
        s.model.status = 'ready'
        s.view = 'model'
      })

      logEvent('construction.build_for_me', {
        componentCount: result?.components.length ?? 0,
        decisionCount: result?.decisions.length ?? 0,
        suggestionCount: result?.suggestions.length ?? 0,
        framed: result !== null,
      })
    },

    updateDecision: (decisionId, chosenValue) => {
      pushHistory()
      set((s) => {
        const decision = s.constructionDecisions.find((d) => d.id === decisionId)
        if (decision) {
          decision.chosen = chosenValue
        }
        if (s.buildResult) {
          const bd = s.buildResult.decisions.find((d) => d.id === decisionId)
          if (bd) bd.chosen = chosenValue
        }
      })
    },

    clearBuildResult: () => {
      pushHistory()
      set((s) => {
        s.buildResult = null
        s.constructionDecisions = []
      })
    },

    setPreviewMode: (on) => {
      set((s) => {
        s.previewMode = on
      })
    },

    setExplodeAmount: (amount) => {
      set((s) => {
        s.explodeAmount = Math.max(0, Math.min(1, amount))
      })
    },

    /**
     * FINISH THE SHELL — the roof, and real doors and windows in the holes.
     *
     * `buildForMe` derives a roof and then deliberately throws it away
     * (`s.roofAreas = userRoofs`), because tracing the roof is meant to be an
     * act, not something that appears on its own. Right for a build. Wrong for
     * anything meant to LOOK finished, which is why the showcase came out as
     * walls under open sky.
     *
     * Openings have the same shape of problem from the other side: the plan's
     * doors and windows are in `parsedOpenings`, so they punch holes in the
     * framing — and nothing ever fills them. Holes, no doors. This places a
     * real leaf and a real sash in each one.
     *
     * Separate from buildForMe on purpose. Building and finishing are different
     * intentions, and rolling them together would take the roof decision away
     * from the person tracing it.
     */
    finishShell: (opts) => {
      const s = get()
      const walls = s.drawings.flatMap((d) => d.parsedWalls)
      if (walls.length === 0) return 0

      const levels = storeyCount(s.model.floorLevels?.length, walls)
      const shell = deriveBuildAreas(walls, {
        levels,
        makeId: (role, level) => `auto-${role}-${level}-${genId()}`,
      })

      // Every opening the plan draws, as an object that can be seen and moved.
      // Anything already placed there is left alone so finishing twice does not
      // hang a second door in the same hole.
      const existing = new Set(
        s.placedObjects
          .filter((o) => o.type === 'door' || o.type === 'window')
          // Keyed by STOREY as well as spot: an upstairs window sits at the same
          // place on the sheet as the one under it, and without the level it
          // read as a duplicate and was never hung.
          .map((o) => `${o.level ?? 0}:${Math.round(o.pxX ?? -1)}:${Math.round(o.pxY ?? -1)}`),
      )

      // The same pixel→world mapping every layer uses. Without it the openings
      // were pushed with x:0,z:0 — fifteen doors and windows stacked on the
      // world origin instead of sitting in the holes they belong to.
      const overlay = s.floorplanOverlay
      const ref = s.drawings.find((d) => d.id === overlay.drawingId) ?? s.drawings[0]
      const imageWidth = ref?.rasterWidth ?? 1400
      const imageHeight = ref?.rasterHeight ?? 900
      const [overlayW, overlayD] = overlay.scale
      const rot = (overlay.rotationDeg * Math.PI) / 180
      const cos = Math.cos(rot)
      const sin = Math.sin(rot)
      const toWorld = (px: number, py: number) => {
        const lx = (px / imageWidth - 0.5) * overlayW
        const lz = (py / imageHeight - 0.5) * overlayD
        return {
          x: overlay.position[0] + (lx * cos + lz * sin),
          z: overlay.position[1] + (-lx * sin + lz * cos),
        }
      }

      /**
       * WHICH WAY IS INSIDE.
       *
       * An opening was rotated from its wall's orientation alone — horizontal
       * or vertical — which fixes the plane it lies in and says nothing about
       * which face is the room. So half of them ended up back to front, and
       * everything that hangs off a door's facing went with them: swing arcs
       * opening into the yard, and a garage door whose tracks ran out to the
       * driveway instead of back into the garage.
       *
       * The wall plane gives two candidate rotations, half a turn apart. The
       * building's own centre picks between them: the one whose local +Z points
       * back towards the middle of the plan is the one facing indoors.
       */
      const wallsAll = s.drawings.flatMap((d) => d.parsedWalls)
      let cx = 0
      let cy = 0
      for (const w of wallsAll) { cx += (w.x1 + w.x2) / 2; cy += (w.y1 + w.y2) / 2 }
      cx /= Math.max(1, wallsAll.length)
      cy /= Math.max(1, wallsAll.length)

      const facingInto = (op: { x: number; y: number; orientation: string }): number => {
        const base = op.orientation === 'vertical' ? Math.PI / 2 : 0
        // Image Y runs down; world Z runs with it, so the plan-space vector to
        // the centre is the world one.
        const toCx = cx - op.x
        const toCy = cy - op.y
        for (const theta of [base, base + Math.PI]) {
          // Local +Z under a Y-rotation lands on (sin θ, cos θ) in plan.
          if (Math.sin(theta) * toCx + Math.cos(theta) * toCy > 0) return theta
        }
        return base
      }

      let added = 0
      const addedIds = new Set<string>()
      pushHistory()
      set((st) => {
        // THE ROOF ONLY WHEN ASKED FOR. This used to put it on every time, and
        // every "stand the walls" button runs this — so standing the walls
        // roofed the house on the spot, before there was any chance to draw
        // the inside walls, place anything inside, or add a second storey. The
        // showcase still gets one, because it is meant to look finished; a
        // build door passes `roof: false` and the roof waits for its own step.
        if (opts?.roof !== false) {
          const userRoofs = st.roofAreas.filter((a) => !a.id.startsWith('auto-'))
          st.roofAreas = [...userRoofs, ...shell.roofs]
        }
        // Add whatever the shell is MISSING, by role, rather than assuming the
        // build pass left the slab behind. It only lays one if `buildAutoShell`
        // is on, and a house that is supposed to look finished should not
        // depend on a config toggle to have something to stand on — that is
        // exactly how this one ended up as walls in mid-air.
        //
        // NOT ceilings. buildForMe drops auto-ceilings deliberately and adding
        // them back put a flat sheet through the gable — a lone plane hanging
        // in the roof, which is exactly the thing that decision was avoiding.
        const haveRole = (prefix: string) => st.floorsAreas.some((a) => a.id.startsWith(prefix))
        const missing = shell.floors.filter((a) => {
          if (a.id.startsWith('auto-ceiling')) return false
          const role = a.id.split('-').slice(0, 2).join('-')  // 'auto-slab', 'auto-deck', …
          // A storey with a floor of its own — Draw it's — needs no auto one.
          const own = st.floorsAreas.some((f) => !f.id.startsWith('auto-') && (f.level ?? 0) === (a.level ?? 0) && !CEILING_TYPES.has(f.elementType))
          return !haveRole(role) && !own
        })
        st.floorsAreas = [...st.floorsAreas, ...missing]

        const tracedOnly = useUISettingsStore.getState().traceOwnWalls
        for (const d of st.drawings) {
          // ONLY IN A WALL THE APP READ. The plan reader finds "openings" all
          // over a print — door swings, dimension gaps, text. Hung on walls you
          // drew yourself, Frame it came out with doors and windows you never
          // put there. Walls you draw get the ones you place; see detectedOpenings.
          for (const op of detectedOpeningsToFrame(d, { tracedOnly })) {
            const key = `${d.floorNumber ?? 0}:${Math.round(op.x)}:${Math.round(op.y)}`
            if (existing.has(key)) continue
            existing.add(key)
            const item = getCatalogItem(op.type)
            const widthM = (op.widthMm ?? 0) / 1000
            const { x, z } = toWorld(op.x, op.y)
            const newId = genId()
            addedIds.add(newId)
            st.placedObjects.push({
              id: newId,
              type: op.type,
              x,
              z,
              rotationY: facingInto(op),
              // Fill the hole that was framed, rather than dropping a stock
              // leaf into an opening cut for something else.
              scaleX: widthM > 0 && item?.defaultW ? widthM / item.defaultW : 1,
              scaleZ: 1,
              scaleY: 1,
              label: item?.label ?? op.type,
              pxX: op.x,
              pxY: op.y,
              level: d.floorNumber ?? 0,
            })
            added++
          }
        }
        // A busy print: the openings just read off it, sorted into typicals.
        if (addedIds.size > 1) markTypicals(st.placedObjects, addedIds)
      })
      return added
    },

    /**
     * Stand the walls — the one sequence every build door shares.
     *
     * Order matters: hang the doors and windows first, THEN frame, because the
     * framing engine reads its openings from placed objects. Frame first and the
     * doorways get studs straight across them. The second pass fills anything
     * the build left without a slab; openings dedupe on position, so it cannot
     * hang a second door in the same hole.
     *
     * No roof. That is the whole point of this being one action instead of the
     * three calls it replaces in three places: none of them can forget to leave
     * the roof off again.
     */
    frameShed: (spec, shed) => {
      asOneUndo(() => {
        get().startDrawnProject(spec)
        // THE DOOR FIRST, in the middle of the front wall — a shed is not a
        // shed until the mower goes in. Hung BEFORE the walls stand, because
        // the framing engine frames around the openings it is handed: stand
        // first and the doorway is a hole with studs across it. The front wall
        // is the top of the sheet, the same "Front" the Draw it sections use.
        const st = get()
        const drawing = st.drawings.find((d) => d.id === st.floorplanOverlay.drawingId)
        const front = drawing?.parsedWalls
          .filter((w) => Math.abs(w.y2 - w.y1) < 1)
          .reduce<ParsedWall | null>((a, w) => (!a || w.y1 < a.y1 ? w : a), null)
        if (drawing && front) {
          const pxX = (front.x1 + front.x2) / 2, pxY = front.y1
          const toWorld = overlayPixelToWorld(st.floorplanOverlay, drawing.rasterWidth ?? 1400, drawing.rasterHeight ?? 900)
          const { x, z } = toWorld(pxX, pxY)
          const doorW = getCatalogItem('door')?.defaultW ?? 0.9144
          st.addPlacedObject({
            id: `shed-door-${genId()}`,
            type: 'door', subtype: 'Hinged Double',
            x, z, rotationY: 0,
            scaleX: shed.doorWidthM / doorW, scaleY: 1, scaleZ: 1,
            label: 'Shed door', pxX, pxY, level: 0,
            swingSide: 'out',
          })
        }
        get().standWalls()
        get().putRoofOn({ element: shed.roof, pitch: shed.pitch })
      })
    },

    /**
     * DESCRIBE IT — the same landing as frameShed, from what the user said.
     *
     * Settings first, so the walls are framed at the height, size and spacing
     * the description gave. Then the drawn project, the openings hung BEFORE
     * the walls stand (the framer frames round the openings it is handed),
     * the walls stood and the roof put on. Everything stays editable: these
     * are the user's own walls and openings, exactly as if drawn by hand.
     *
     * A shape that is not a rectangle opens the drawing tools on a blank sheet
     * instead; the settings still apply, and the General carries on from there.
     */
    buildFromDescription: (build) => {
      /**
       * A described HOUSE: the plan from services/describe/housePlan, hung on
       * the drawn project. Inside walls, the firewall and the storey above go
       * in as the user's own walls; the garage gets a slab and the storey above
       * a deck; the doors, windows and stairs are hung BEFORE the walls stand
       * (the framer frames round the openings it is handed); then a roof on the
       * house and one on the garage, each at its own height. Returns how many
       * things it hung.
       */
      const hangHousePlan = (b: DescribeBuild): number => {
        const house = b.house!
        const plan = house.plan
        const st = get()
        const drawing = st.drawings.find((d) => d.id === st.floorplanOverlay.drawingId)
        if (!drawing) return 0
        const mmPerPx = drawing.scaleMmPerPx ?? 10
        const px = (mm: number, axis: 'x' | 'y') => (mm + house.originMm[axis]) / mmPerPx
        const insideType = b.config.insideWallType ?? 'wood-2x4'
        const sizes = b.config.wallSizes
        const topLevel = house.storeys - 1
        const stamp = Date.now()

        set((s) => {
          const d = s.drawings.find((x) => x.id === drawing.id)
          if (!d) return
          // HOLDOWNS ON A HOUSE: only when it is engineered. A Part 9 house is
          // braced with anchor bolts at each end of each braced wall panel and
          // has none (BC Housing, Illustrated Guide, Lateral Bracing, 3.7).
          if (house.shearTies === 'holdowns') { d.shearTies = 'holdowns'; d.shearWallsHouse = true }
          else { delete d.shearTies; delete d.shearWallsHouse }
          for (const w of plan.walls) {
            // Each kind of wall from its own sizes (data/wallKinds): inside
            // walls bearing, the bath's and laundry's plumbing, the house to
            // garage wall its own, the storey above outside.
            const kind: WallKind = w.kind === 'upper-shell' ? 'outside' : w.kind === 'firewall' ? 'garage' : w.plumbing ? 'plumbing' : 'bearing'
            const framing = kind === 'outside' ? b.drawn.wallTypeKey
              : sizes ? firstSizeOf(sizes, kind)
                : kind === 'garage' ? b.drawn.wallTypeKey : insideType
            d.parsedWalls.push({
              x1: px(w.x1, 'x'), y1: px(w.y1, 'y'), x2: px(w.x2, 'x'), y2: px(w.y2, 'y'),
              thickness: shellThicknessMm(framing) / mmPerPx,
              source: 'user',
              framingType: framing,
              wallRole: kind === 'outside' ? 'exterior-bearing' : kind === 'plumbing' ? 'interior-plumbing' : 'interior-bearing',
              ...(kind === 'garage' ? { wallKind: 'garage', boardKind: 'gypsum-type-x' } : {}),
              level: w.level,
            } as ParsedWall)
          }
          // The drawn project lays one floor kind under every box; a garage is a slab.
          if (plan.garageRect) {
            const g = plan.garageRect
            const gx1 = px(g.x1, 'x'), gy1 = px(g.y1, 'y'), gx2 = px(g.x2, 'x'), gy2 = px(g.y2, 'y')
            const near = (a: number, c: number) => Math.abs(a - c) < 2
            for (const a of s.floorsAreas) {
              if ((a.level ?? 0) === 0 && near(a.x1, gx1) && near(a.y1, gy1) && near(a.x2, gx2) && near(a.y2, gy2)) {
                a.elementType = 'Concrete Slab'; a.size = '4in'; a.material = 'Concrete'
              }
            }
          }
          // The deck the storey above stands on: the house box only, not the garage.
          if (house.storeys === 2) {
            s.floorsAreas.push({
              id: `floor-described-${stamp}-1`,
              x1: px(0, 'x'), y1: px(0, 'y'), x2: px(plan.widthMm, 'x'), y2: px(plan.depthMm, 'y'),
              elementType: b.joistElement ?? '2x10', size: b.joistElement ?? '2x10', material: 'Wood', level: 1,
            } as TracedLine)
            // Let the scene know there are two storeys.
            if (s.wizardInputs) s.wizardInputs.set1BuildingBasics = s.wizardInputs.set1BuildingBasics.replace(/\b1 floor\b/, '2 floors')
          }
        })

        const toWorld = overlayPixelToWorld(st.floorplanOverlay, drawing.rasterWidth ?? 1400, drawing.rasterHeight ?? 900)
        let hung = 0
        for (const o of plan.openings) {
          const pxX = px(o.x, 'x'), pxY = px(o.y, 'y')
          const { x, z } = toWorld(pxX, pxY)
          const a = toWorld(pxX, pxY)
          const e = o.along === 'x' ? toWorld(pxX + 10, pxY) : toWorld(pxX, pxY + 10)
          const yaw = -Math.atan2(e.z - a.z, e.x - a.x)
          const item = getCatalogItem(o.type)
          const baseW = item?.defaultW ?? 0.9144, baseH = item?.defaultH ?? 2.032, baseD = item?.defaultD ?? 0.12
          if (o.type === 'stairs') {
            // Floor to floor: the flight rises one storey, so every riser comes
            // out the same and the top tread lands on the deck above. Left at
            // the catalog's 2.9 m it rose past an 8 ft storey and stopped a
            // step proud of the upper floor.
            const cfg = useConfigStore.getState()
            const storeyM = deriveWorkspaceSceneConfig(get().wizardInputs ?? null, {
              ceilingM: cfg.ceilingHeightM, buildType: cfg.buildType,
            }).wallHeightM + FLOOR_ASSEMBLY_H
            get().addPlacedObject({
              id: `described-stairs-${genId()}`, type: 'stairs', label: o.label,
              ...(o.subtype ? { subtype: o.subtype } : {}),
              x, z, rotationY: 0,
              scaleX: o.widthMm / 1000 / baseW, scaleY: storeyM / baseH, scaleZ: (o.runMm ?? 3600) / 1000 / baseD,
              ...(o.flightWidthMm ? { stairWidthM: o.flightWidthMm / 1000 } : {}),
              ...(o.treadMm ? { treadM: o.treadMm / 1000 } : {}),
              pxX, pxY, level: o.level,
            })
            hung++
            continue
          }
          get().addPlacedObject({
            id: `described-${o.type}-${genId()}`,
            type: o.type, subtype: o.subtype,
            x, z, rotationY: yaw,
            scaleX: o.widthMm / 1000 / baseW, scaleY: o.heightMm / 1000 / baseH, scaleZ: 1,
            label: o.label, pxX, pxY, level: o.level,
            ...(o.sillM !== undefined ? { sillM: o.sillM } : {}),
            // Which way it swings, from the room the plan says it opens into.
            // It used to be 'in' for every outside door, and 'in' is only the
            // door's own +Z side: a back or west door came out opening outward.
            ...planDoorSwing(o, (mx, my) => toWorld(px(mx, 'x'), px(my, 'y')), yaw, { x: plan.widthMm / 2, y: plan.depthMm / 2 }),
          })
          hung++
        }
        // What marks the front door from the street: the landing, steps and
        // porch roof (services/frontEntry), turned so its steps face out.
        if (plan.entry) {
          const en = plan.entry
          const item = getCatalogItem('front-entry')
          const pxX = px(en.x, 'x'), pxY = px(en.y, 'y')
          const c = toWorld(pxX, pxY)
          const o = toWorld(px(en.x + en.out.x * 1000, 'x'), px(en.y + en.out.y * 1000, 'y'))
          get().addPlacedObject({
            id: `described-front-entry-${genId()}`, type: 'front-entry',
            subtype: en.kind === 'porch' ? 'Covered porch' : 'Stoop',
            label: en.kind === 'porch' ? 'Front porch' : 'Front stoop',
            x: c.x, z: c.z, rotationY: Math.atan2(o.x - c.x, o.z - c.z),
            scaleX: en.widthMm / 1000 / (item?.defaultW ?? 2.4384), scaleY: 1, scaleZ: en.depthMm / 1000 / (item?.defaultD ?? 2.1088),
            pxX, pxY, level: 0,
          })
          hung++
        }
        // The plan's doors and windows, as the schedule a print would give them
        // (the porch is not on a door and window schedule).
        set((s) => { markTypicals(s.placedObjects, new Set(s.placedObjects.filter((o) => o.id.startsWith('described-') && o.type !== 'front-entry').map((o) => o.id))) })

        get().standWalls()

        // Roofs: the house's on its top storey, the garage's on the ground floor,
        // tied together (services/describe/garageRoof).
        if (b.roof) {
          const roof = b.roof
          const tie = plan.garageRect ? garageRoofTie(plan, house.storeys, pitchToRatio(roof.pitch)) : null
          set((s) => {
            s.roofAreas = s.roofAreas.filter((r) => !r.id.startsWith('auto-'))
            s.roofAreas.push({
              id: `roof-described-${stamp}-house`,
              x1: px(0, 'x'), y1: px(0, 'y'), x2: px(plan.widthMm, 'x'), y2: px(plan.depthMm, 'y'),
              elementType: roof.element, size: roof.pitch, material: '', level: topLevel,
              ...(tie?.house ? { ridge: tie.house } : {}),
            } as TracedLine)
            if (plan.garageRect) {
              const g = plan.garageRect
              s.roofAreas.push({
                id: `roof-described-${stamp}-garage`,
                x1: px(g.x1, 'x'), y1: px(g.y1, 'y'), x2: px(g.x2, 'x'), y2: px(g.y2, 'y'),
                elementType: roof.element, size: roof.pitch, material: '', level: 0,
                ...(tie ? { ridge: tie.garage } : {}),
              } as TracedLine)
            }
          })
        }
        // The ceiling: board under the upstairs floor, joists under the roofs.
        get().putCeilingOn()
        return hung
      }

      /**
       * A described MULTI-FAMILY building (services/describe/apartmentPlan):
       * the drawn project is the ground storey's shell (cast concrete over a
       * podium); this adds every storey above it, the corridor and suite walls
       * as rated fire separations, the stair cores, the floors (a suspended
       * slab on the podium, I-joists above), the suite entry doors, windows,
       * stairs and elevators; then stands the walls and puts the roof on.
       */
      const hangApartmentPlan = (b: DescribeBuild): number => {
        const apt = b.apartment!
        const plan = apt.plan
        const st = get()
        const drawing = st.drawings.find((d) => d.id === st.floorplanOverlay.drawingId)
        if (!drawing) return 0
        const mmPerPx = drawing.scaleMmPerPx ?? 10
        const px = (mm: number, axis: 'x' | 'y') => (mm + apt.originMm[axis]) / mmPerPx
        const stamp = Date.now()
        const T = (key: string) => shellThicknessMm(key) / mmPerPx
        const insideType = b.config.insideWallType ?? 'wood-2x4'
        const partyType = b.config.partyWallType ?? 'wood-2x4-double'
        // Each kind of wall from its own sizes (Mitchell, 16 Dec 2026), the
        // party wall pick where no list was given.
        const sz = b.config.wallSizes
        const sizeOf = (kind: WallKind, fallback: string) => (sz?.[kind]?.length ? firstSizeOf(sz, kind) : fallback)
        const suiteType = sizeOf('suite', partyType)
        const corridorType = sizeOf('corridor', partyType)
        const shaftType = sizeOf('shaft', partyType)
        const FRAMING: Record<string, { framing: string; role: string; rated?: string; kind?: WallKind }> = {
          podium: { framing: 'concrete', role: 'interior-bearing', rated: '2 h podium (BCBC 3.2.1.2)' },
          // An exit stair's shaft: cast concrete to the end of the parkade
          // (a podium too) and, above that, framed like the suite and corridor walls (Mitchell,
          // 15 Dec 2026). Rated as the floors it passes (BCBC 3.4.4.1).
          'stair-core': { framing: 'concrete', role: 'interior-bearing', rated: 'Exit stair shaft, rated as the floors (BCBC 3.4.4.1)' },
          // Services (Mitchell, 14 Dec 2026): the parkade's electrical and
          // mechanical rooms in block, and each floor's electrical closet in
          // rated stud, both separated as service rooms (BCBC 3.6.2).
          'service-room': { framing: 'concrete', role: 'interior-non-bearing', rated: 'Service room fire separation (BCBC 3.6.2)' },
          'service-closet': { framing: sizeOf('partition', insideType), role: 'interior-non-bearing', rated: 'Service room fire separation (BCBC 3.6.2)' },
          // The lobby at grade over a podium, walled off from the parkade
          // round it: a storage garage's 1.5 h separation (BCBC 3.3.5.6(1)).
          'garage-separation': { framing: 'concrete', role: 'interior-non-bearing', rated: '1.5 h separation from the parkade (BCBC 3.3.5.6)' },
          // A parkade level below grade: cast foundation walls all round.
          foundation: { framing: 'concrete', role: 'exterior-bearing' },
          shell: { framing: apt.woodWallTypeKey, role: 'exterior-bearing' },
          // Party walls, suite to suite and suite to corridor: two 2x4 walls
          // side by side with an air gap, one wall (Mitchell, 14 Dec 2026),
          // unless another wall was picked.
          'suite-separation': { framing: suiteType, role: 'interior-bearing', rated: '1 h fire separation (BCBC 3.3.4.2)', kind: 'suite' },
          corridor: { framing: corridorType, role: 'interior-bearing', rated: '1 h corridor separation (BCBC 3.3.4.2)', kind: 'corridor' },
          partition: { framing: sizeOf('partition', insideType), role: 'interior-non-bearing' },
        }
        set((s) => {
          const d = s.drawings.find((x) => x.id === drawing.id)
          if (!d) return
          // What the plan calls each suite and room, level by level, so the
          // floor bar's tags read "Suite 201" and not a number.
          d.planRooms = plan.rooms.map((r) => ({
            name: r.name, level: r.level,
            cx: px((r.x1 + r.x2) / 2, 'x'), cy: px((r.y1 + r.y2) / 2, 'y'),
          }))
          // What goes under the sill plates on the concrete (services/sillSeal).
          d.sillSeal = apt.sillSeal ?? 'gasket'
          // How the shear walls are held down: the carry-down puts an end post
          // at each end of every outside, corridor and party wall from this.
          d.shearTies = apt.shearTies ?? 'rods'
          // The ground storey's shell came from the drawn project; over a podium it is rated too.
          if (plan.ground === 'concrete') for (const w of d.parsedWalls) if (w.source === 'user' && (w.level ?? 0) === 0) w.fireSeparation = '2 h podium (BCBC 3.2.1.2)'
          // A suite's own walls (bedroom, bath, closets) carry its name, so
          // ▦ Suite sees the whole suite as one space and can lay it out again
          // as a studio or a two-bed.
          const suiteRooms = plan.rooms.filter((r) => /^Suite\b/.test(r.name))
          const suiteOf = (w: (typeof plan.walls)[number]): string | undefined => {
            if (w.kind !== 'partition') return undefined
            const mx = (w.x1 + w.x2) / 2, my = (w.y1 + w.y2) / 2, m = 50
            return suiteRooms.find((r) => r.level === w.level && mx > Math.min(r.x1, r.x2) + m && mx < Math.max(r.x1, r.x2) - m && my > Math.min(r.y1, r.y2) + m && my < Math.max(r.y1, r.y2) - m)?.name
          }
          for (const w of plan.walls) {
            const suite = suiteOf(w)
            const castShaft = w.level < 0 || (w.level === 0 && plan.ground === 'concrete')
            const f0 = w.kind === 'stair-core' && !castShaft ? { ...FRAMING[w.kind], framing: shaftType, kind: 'shaft' as const } : FRAMING[w.kind]
            // A steel ground floor's walls: the same depth, in steel stud.
            const f = w.steel ? { ...f0, framing: swapFraming(f0.framing, 'steel') ?? f0.framing } : f0
            d.parsedWalls.push({
              x1: px(w.x1, 'x'), y1: px(w.y1, 'y'), x2: px(w.x2, 'x'), y2: px(w.y2, 'y'),
              thickness: T(f.framing),
              source: 'user',
              framingType: f.framing,
              wallRole: f.role,
              roleByHand: true,
              ...(f.kind ? { wallKind: f.kind } : {}),
              level: w.level,
              ...(f.framing === 'concrete' ? { exteriorMaterial: 'castConcrete', interiorMaterial: 'castConcrete' } : {}),
              ...(f.rated ? { fireSeparation: f.rated } : {}),
              ...(suite ? { suiteKey: `plan-${suite}` } : {}),
            } as ParsedWall)
          }
          // Floors: the drawn slab at grade stays; every other level gets its own,
          // above it and, under a podium, each parkade level below it.
          for (const fl of plan.floors) {
            if (fl.level === 0) continue
            // Concrete either way: a suspended slab, or a parkade's slab on grade.
            const slab = fl.kind !== 'joists'
            s.floorsAreas.push({
              id: `floor-described-${stamp}-${fl.level}`,
              x1: px(fl.x1, 'x'), y1: px(fl.y1, 'y'), x2: px(fl.x2, 'x'), y2: px(fl.y2, 'y'),
              elementType: slab ? 'Concrete Slab' : 'I-Joist',
              size: slab ? '8in' : 'I-Joist',
              material: slab ? 'Concrete' : 'Wood',
              level: fl.level,
            } as TracedLine)
          }
          if (s.wizardInputs) s.wizardInputs.set1BuildingBasics = s.wizardInputs.set1BuildingBasics.replace(/\b1 floor\b/, `${plan.levels} floors`)
        })
        // A multi-family job, with the numbers the Multi-family section checks.
        useConfigStore.getState().set({
          buildType: 'residential-multi',
          mfStoreys: plan.levels - plan.firstWoodLevel,
          mfPodium: plan.firstWoodLevel > 0,
          mfParkadeLevels: plan.belowGrade,
          mfSuitesPerFloor: Math.round(plan.totalSuites / (plan.levels - plan.firstWoodLevel)),
        })

        const toWorld = overlayPixelToWorld(st.floorplanOverlay, drawing.rasterWidth ?? 1400, drawing.rasterHeight ?? 900)
        let hung = 0
        for (const o of plan.openings) {
          const pxX = px(o.x, 'x'), pxY = px(o.y, 'y')
          const a = toWorld(pxX, pxY)
          const e = o.along === 'x' ? toWorld(pxX + 10, pxY) : toWorld(pxX, pxY + 10)
          const yaw = -Math.atan2(e.z - a.z, e.x - a.x)
          const item = getCatalogItem(o.type)
          const baseW = item?.defaultW ?? 0.9144, baseH = item?.defaultH ?? 2.032, baseD = item?.defaultD ?? 0.12
          if (o.type === 'ramp') {
            // A parkade ramp: its low end (the model's front) toward the gate
            // or the level below, a storey of rise over its run.
            const ramp = getCatalogItem('parkade-ramp')
            const f = o.faceTo ? toWorld(px(o.faceTo.x, 'x'), px(o.faceTo.y, 'y')) : e
            get().addPlacedObject({
              id: `described-ramp-${genId()}`, type: 'parkade-ramp', label: o.label,
              x: a.x, z: a.z, rotationY: Math.atan2(f.x - a.x, f.z - a.z),
              scaleX: o.widthMm / 1000 / (ramp?.defaultW ?? 1), scaleY: 1,
              scaleZ: (o.runMm ?? 20000) / 1000 / (ramp?.defaultD ?? 1),
              pxX, pxY, level: o.level,
            })
            hung++
            continue
          }
          if (o.type === 'stairs' || o.type === 'elevator') {
            // An elevator is drawn at the hoistway's built size, its landing
            // door turned to face the hall (services/elevatorShaft). A stair
            // turned so its first flight climbs toward faceTo, its shape, its
            // flights and treads as laid out, rising one storey floor to floor.
            const lift = o.type === 'elevator'
            let rotationY = 0
            if (o.faceTo) {
              const f = toWorld(px(o.faceTo.x, 'x'), px(o.faceTo.y, 'y'))
              if (Math.hypot(f.x - a.x, f.z - a.z) > 1e-6) rotationY = Math.atan2(f.x - a.x, f.z - a.z)
            }
            const storeyM = deriveWorkspaceSceneConfig(st.wizardInputs ?? null, {
              ceilingM: useConfigStore.getState().ceilingHeightM, buildType: 'residential-multi',
            }).wallHeightM + FLOOR_ASSEMBLY_H
            get().addPlacedObject({
              id: `described-${o.type}-${genId()}`, type: o.type, label: o.label,
              ...(!lift && o.subtype ? { subtype: o.subtype } : {}),
              x: a.x, z: a.z, rotationY,
              scaleX: lift ? HOISTWAY_OUTSIDE_M.w / baseW : o.widthMm / 1000 / baseW,
              scaleY: lift || !o.faceTo ? 1 : storeyM / baseH,
              scaleZ: lift ? HOISTWAY_OUTSIDE_M.d / baseD : (o.runMm ?? 3600) / 1000 / baseD,
              ...(lift ? {} : { stairMaterial: stairMaterialForFloor(get().drawings.find((d) => d.id === drawing.id)?.parsedWalls ?? [], o.level) }),
              ...(!lift && o.flightWidthMm ? { stairWidthM: o.flightWidthMm / 1000 } : {}),
              ...(!lift && o.treadMm ? { treadM: o.treadMm / 1000 } : {}),
              pxX, pxY, level: o.level,
            })
            hung++
            continue
          }
          get().addPlacedObject({
            id: `described-${o.type}-${genId()}`,
            type: o.type, subtype: o.subtype,
            x: a.x, z: a.z, rotationY: yaw,
            scaleX: o.widthMm / 1000 / baseW, scaleY: o.heightMm / 1000 / baseH, scaleZ: 1,
            label: o.label, pxX, pxY, level: o.level,
            ...(o.sillM !== undefined ? { sillM: o.sillM } : {}),
            ...planDoorSwing(o, (mx, my) => toWorld(px(mx, 'x'), px(my, 'y')), yaw, { x: plan.widthMm / 2, y: plan.depthMm / 2 }),
          })
          hung++
        }
        set((s) => { markTypicals(s.placedObjects, new Set(s.placedObjects.filter((o) => o.id.startsWith('described-')).map((o) => o.id))) })

        // What is inside every suite — the kitchen run, the tub, toilet and
        // vanity, the washer and dryer — each with its back to its wall, and a
        // balcony off every living room. All in one go: a building's worth of
        // fixtures one at a time is a history entry and a redraw each.
        const fits = plan.fixtures ?? []
        const bals = plan.balconies ?? []
        if (fits.length || bals.length) {
          const objs: PlacedObject[] = fits.map((f, i) => {
            const pxX = px(f.x, 'x'), pxY = px(f.y, 'y')
            const a = toWorld(pxX, pxY)
            const e = toWorld(px(f.x + f.faceX * 100, 'x'), px(f.y + f.faceY * 100, 'y'))
            const item = getCatalogItem(f.type)
            return {
              id: `fitout-${f.type}-${stamp}-${i}`, type: f.type, label: f.label,
              x: a.x, z: a.z,
              // The model's front is its +Z: turn +Z to face the room.
              rotationY: Math.atan2(e.x - a.x, e.z - a.z),
              scaleX: f.wMm / 1000 / (item?.defaultW ?? 1),
              scaleY: f.hMm ? f.hMm / 1000 / (item?.defaultH ?? 1) : 1,
              scaleZ: f.dMm / 1000 / (item?.defaultD ?? 1),
              pxX, pxY, level: f.level,
            }
          })
          set((s) => {
            s.placedObjects.push(...objs)
            bals.forEach((bl, i) => s.balconies.push({
              id: `balcony-described-${stamp}-${i}`, level: bl.level,
              x1: px(bl.x1, 'x'), y1: px(bl.y1, 'y'), x2: px(bl.x2, 'x'), y2: px(bl.y2, 'y'),
              depthM: bl.depthMm / 1000, kind: 'wood', guard: 'glass', stack: bl.stack,
            }))
          })
        }

        // Each way into the parkade is one piece: its gate and its ramp move
        // and go together (Mitchell, 16 Dec 2026: "place them wherever").
        set((s) => {
          for (const o of s.placedObjects) {
            const m = /^Parkade (?:gate|entry ramp)(?: (\d))?$/.exec(o.label)
            if (m && !o.entranceId) o.entranceId = `parkade-${stamp}-${o.level ?? 0}-${m[1] ?? '1'}`
          }
        })
        get().standWalls()

        if (b.roof) {
          const roof = b.roof
          set((s) => {
            s.roofAreas = s.roofAreas.filter((r) => !r.id.startsWith('auto-'))
            // One roof area a box: an L is two, not one over the whole yard.
            const boxes = plan.rects ?? [{ x1: 0, y1: 0, x2: plan.widthMm, y2: plan.depthMm }]
            // A flat roof gets a parapet round its outside edge and no eave
            // (Mitchell, 16 Dec 2026: parapets for the multi-family).
            const flat = /^(flat|q-deck)/i.test(roof.element.trim())
            const parapetType = sizeOf('parapet', b.drawn?.wallTypeKey ?? 'wood-2x6')
            // A PITCHED roof over an L, T or U is ONE roof, joined at a hip and
            // a valley where the wings meet (Mitchell, 18 Dec 2026: "they are
            // usually just one, think miter"). The area is the box round the
            // wings, carrying their outline; RoofLayer frames it.
            if (!flat && boxes.length > 1 && joinsOverWings(roof.element)) {
              const loop = footprintOutline(boxes)
              const bx1 = Math.min(...boxes.map((r) => r.x1)), bx2 = Math.max(...boxes.map((r) => r.x2))
              const by1 = Math.min(...boxes.map((r) => r.y1)), by2 = Math.max(...boxes.map((r) => r.y2))
              s.roofAreas.push({
                id: `roof-described-${stamp}-apt`,
                x1: px(bx1, 'x'), y1: px(by1, 'y'), x2: px(bx2, 'x'), y2: px(by2, 'y'),
                elementType: roof.element, size: roof.pitch, material: '', level: plan.levels - 1,
                shape: loop.map((p) => [(p.x - bx1) / (bx2 - bx1), (p.y - by1) / (by2 - by1)] as [number, number]),
              } as TracedLine)
              return
            }
            boxes.forEach((r, i) => s.roofAreas.push({
              id: `roof-described-${stamp}-apt${boxes.length > 1 ? `-${i}` : ''}`,
              x1: px(r.x1, 'x'), y1: px(r.y1, 'y'), x2: px(r.x2, 'x'), y2: px(r.y2, 'y'),
              elementType: roof.element, size: roof.pitch, material: '', level: plan.levels - 1,
              ...(flat ? {
                ridge: { pitch: 0, overhangM: 0 },
                parapet: { heightM: PARAPET_HEIGHT_M, wallType: parapetType, runs: parapetRuns(boxes, i) },
              } : {}),
            } as TracedLine))
          })
        }
        get().putCeilingOn()
        if (plan.byHand) {
          // The suites are yours to lay out: say how, on the first floor of them.
          const first = plan.ground === 'concrete' ? 1 : 0
          set((s) => {
            s.describeNote = `The suites are yours to lay out. Pick floor ${first + 1}, tap Draw walls and draw the walls between suites, then tap ▦ Suite, pick Studio, 1 bed or 2 bed, and tap each space. It goes on every floor up unless you pick This floor.`
          })
        }
        return hung
      }

      const cfg = useConfigStore.getState()
      const patch: Parameters<typeof cfg.set>[0] = {}
      if (build.config.ceilingHeightM) patch.ceilingHeightM = build.config.ceilingHeightM
      if (build.config.studSpacingIn) patch.studSpacingIn = build.config.studSpacingIn
      if (build.config.defaultStudSize) patch.defaultStudSize = build.config.defaultStudSize
      if (build.config.framingMaterial) patch.framingMaterial = build.config.framingMaterial
      if (build.config.steelWidth) patch.steelWidth = build.config.steelWidth
      if (build.config.outsideWallType) patch.outsideWallType = build.config.outsideWallType
      if (build.config.insideWallType) patch.insideWallType = build.config.insideWallType
      if (build.config.wallSizes) patch.wallSizes = build.config.wallSizes
      // A house's dig, or none: a dig left from the last job must not show
      // under a shop or a multi-family building.
      patch.houseDig = build.excavation?.dig ?? 'none'
      if (build.excavation) { patch.digSides = build.excavation.sides; patch.digStage = build.excavation.stage }
      cfg.set(patch)

      const unplaced: string[] = []
      let placed = 0
      asOneUndo(() => {
        get().startDrawnProject(build.drawn)
        if (build.drawOutline) {
          // A shape that has to be drawn. Hold everything else the description
          // settled for the sheet just made; Frame it applies it (standWalls).
          const sheet = get().floorplanOverlay.drawingId
          set((s) => {
            s.describePending = sheet ? {
              drawingId: sheet,
              storeys: Math.max(1, Math.min(7, build.storeys ?? 1)),
              floor: build.floor,
              joistElement: build.joistElement,
              roof: build.roof,
              openings: build.openings,
              ...(build.multiFamily ? { multiFamily: build.multiFamily } : {}),
            } : null
          })
          return
        }
        if (build.house) {
          placed = hangHousePlan(build)
          // An engineered house: the carry-down puts its holdown posts in.
          const sheet = get().floorplanOverlay.drawingId
          if (sheet && build.house.shearTies === 'holdowns') get().carryPointLoads(sheet, { history: false })
          return
        }
        if (build.apartment) {
          placed = hangApartmentPlan(build)
          // The point loads come down to the foundation: a pack under every
          // beam end, post and pack, storey by storey.
          const sheet = get().floorplanOverlay.drawingId
          if (sheet) get().carryPointLoads(sheet, { history: false })
          return
        }

        if (build.joistElement) {
          const el = build.joistElement
          set((s) => { for (const a of s.floorsAreas) if (a.elementType === '2x10') a.elementType = el })
        }

        // Openings first, on the ground storey, then the storeys above.
        const hung = get().hangDescribedOpenings(build.openings)
        placed += hung.placed
        unplaced.push(...hung.unplaced)
        get().stackDescribedStoreys(build.storeys ?? 1)
        get().standWalls()
        if (build.roof) get().putRoofOn(build.roof)
      })
      return { placed, unplaced }
    },

    hangDescribedOpenings: (openings) => {
      const unplaced: string[] = []
      let placed = 0
      const st = get()
      const drawing = st.drawings.find((d) => d.id === st.floorplanOverlay.drawingId)
      if (drawing && openings.length) {
        const mmPerPx = drawing.scaleMmPerPx ?? 10
        const toWorld = overlayPixelToWorld(st.floorplanOverlay, drawing.rasterWidth ?? 1400, drawing.rasterHeight ?? 900)
        // The ground storey's walls: the storeys above stand on the same lines.
        const ground = drawing.parsedWalls.filter((w) => (w.level ?? 0) === 0)
        const horiz = ground.filter((w) => Math.abs(w.y2 - w.y1) < 1)
        const vert = ground.filter((w) => Math.abs(w.x2 - w.x1) < 1)
        const pick = (list: ParsedWall[], key: (w: ParsedWall) => number, max: boolean) =>
          list.reduce<ParsedWall | null>((a, w) => (!a || (max ? key(w) > key(a) : key(w) < key(a)) ? w : a), null)
        const wallFor: Record<SheetSide, ParsedWall | null> = {
          top: pick(horiz, (w) => w.y1, false),
          bottom: pick(horiz, (w) => w.y1, true),
          left: pick(vert, (w) => w.x1, false),
          right: pick(vert, (w) => w.x1, true),
        }
        for (const side of ['top', 'bottom', 'left', 'right'] as const) {
          const here = openings.filter((o) => o.side === side)
          const wall = wallFor[side]
          if (!here.length) continue
          if (!wall) { unplaced.push(...here.map((o) => o.label)); continue }
          // Run every wall the same way — left to right, top to bottom — so a
          // door's yaw means the same thing on every side.
          const flip = side === 'top' || side === 'bottom' ? wall.x2 < wall.x1 : wall.y2 < wall.y1
          const ax = flip ? wall.x2 : wall.x1, ay = flip ? wall.y2 : wall.y1
          const bx = flip ? wall.x1 : wall.x2, by = flip ? wall.y1 : wall.y2
          const lenPx = Math.hypot(bx - ax, by - ay)
          const lenM = (lenPx * mmPerPx) / 1000
          const { centres, unplaced: miss } = spaceAlongWall(lenM, here.map((o) => o.widthM))
          for (const i of miss) unplaced.push(here[i].label)
          const a = toWorld(ax, ay), b = toWorld(bx, by)
          const yaw = -Math.atan2(b.z - a.z, b.x - a.x)
          here.forEach((o, i) => {
            if (!Number.isFinite(centres[i])) return
            const t = centres[i] / lenM
            const pxX = ax + (bx - ax) * t, pxY = ay + (by - ay) * t
            const { x, z } = toWorld(pxX, pxY)
            const item = getCatalogItem(o.type)
            const baseW = item?.defaultW ?? 0.9144, baseH = item?.defaultH ?? 2.032
            st.addPlacedObject({
              id: `described-${o.type}-${genId()}`,
              type: o.type, subtype: o.subtype,
              x, z, rotationY: yaw,
              scaleX: o.widthM / baseW, scaleY: o.heightM / baseH, scaleZ: 1,
              label: o.label, pxX, pxY, level: 0,
              ...(o.type === 'door' ? { swingSide: 'in' as const } : {}),
            })
            placed++
          })
        }
      }
      return { placed, unplaced }
    },

    stackDescribedStoreys: (storeys) => {
      const st = get()
      const drawing = st.drawings.find((d) => d.id === st.floorplanOverlay.drawingId) ?? st.drawings[0]
      // Six wood storeys over a podium is seven.
      const n = Math.max(1, Math.min(7, Math.round(storeys)))
      if (!drawing || n < 2) return
      asOneUndo(() => {
        // Every wall on the storey below goes up, not just the ones on the
        // bounding box: an L's inside corner is outside wall too.
        for (let lv = 0; lv < n - 1; lv++) get().carryWallsUp(drawing.id, lv, false)
        set((s) => {
          if (s.wizardInputs) s.wizardInputs.set1BuildingBasics = s.wizardInputs.set1BuildingBasics.replace(/\b1 floor\b/, `${n} floors`)
        })
      })
    },

    layOutSuiteAt: (level, at, opts) => {
      const kind: SuiteKind = opts?.kind ?? '1bed'
      const everyFloor = opts?.everyFloor !== false
      const st = get()
      const drawing = st.drawings.find((d) => d.id === st.floorplanOverlay.drawingId) ?? st.drawings[0]
      if (!drawing) return { floors: 0, name: null, note: 'Draw the walls first.' }
      const mmPerPx = drawing.scaleMmPerPx ?? 10
      // Where a space ends: the walls you drew, not the bedroom and bath walls
      // a suite already laid out in it.
      const spaceWalls = (lv: number) => roomWalls(drawing.parsedWalls, lv).filter((w) => !w.suiteKey)
      const region = roomAt(spaceWalls(level), at, mmPerPx)
      if (!region) return { floors: 0, name: null, note: 'Tap inside a space the walls close in all round.' }
      const area = (r: [number, number, number, number]) => (r[2] - r[0]) * (r[3] - r[1])
      const [ix1, iy1, ix2, iy2] = region.rects.reduce((b, r) => (area(r) > area(b) ? r : b))
      const defaultT = shellThicknessMm('wood-2x6') / mmPerPx
      type W = ParsedWall
      // The wall along each side of the space, on a floor's walls.
      const sideWall = (walls: W[], side: BoxSide): W | null => {
        const horiz = side === 'n' || side === 's'
        const line = side === 'n' ? iy1 : side === 's' ? iy2 : side === 'w' ? ix1 : ix2
        const [lo, hi] = horiz ? [ix1, ix2] : [iy1, iy2]
        let best: W | null = null, bestD = Infinity
        for (const w of walls) {
          const dx = w.x2 - w.x1, dy = w.y2 - w.y1
          if (horiz ? Math.abs(dy) > Math.abs(dx) * 0.1 : Math.abs(dx) > Math.abs(dy) * 0.1) continue
          const a = horiz ? Math.min(w.x1, w.x2) : Math.min(w.y1, w.y2)
          const b = horiz ? Math.max(w.x1, w.x2) : Math.max(w.y1, w.y2)
          if (Math.min(b, hi) - Math.max(a, lo) < (hi - lo) * 0.3) continue
          const c = horiz ? (w.y1 + w.y2) / 2 : (w.x1 + w.x2) / 2
          const d = Math.abs(c - line)
          if (d <= (w.thickness || defaultT) + 3 && d < bestD) { best = w; bestD = d }
        }
        return best
      }
      const userOn = spaceWalls
      const here = userOn(level)
      const outsideOf = perimeterTest(here)
      const SIDES: BoxSide[] = ['n', 's', 'e', 'w']
      const sw = Object.fromEntries(SIDES.map((k) => [k, sideWall(here, k)])) as Record<BoxSide, W | null>
      const half = (k: BoxSide) => (sw[k]?.thickness || defaultT) / 2
      // The space to the wall centrelines, mm.
      const box = {
        x1: (ix1 - half('w')) * mmPerPx, y1: (iy1 - half('n')) * mmPerPx,
        x2: (ix2 + half('e')) * mmPerPx, y2: (iy2 + half('s')) * mmPerPx,
      }
      const len = (k: BoxSide) => (k === 'n' || k === 's' ? box.x2 - box.x1 : box.y2 - box.y1)
      // The outside wall the suite looks out of: the one across from the
      // corridor. A corner suite has two outside walls; the corridor is the
      // long inside wall (it runs past every suite), a party wall the short one.
      const OPP: Record<BoxSide, BoxSide> = { n: 's', s: 'n', e: 'w', w: 'e' }
      const wlen = (w: W | null) => (w ? Math.hypot(w.x2 - w.x1, w.y2 - w.y1) : 0)
      const isOut = (k: BoxSide) => !!sw[k] && outsideOf(sw[k]!)
      const rank = (k: BoxSide) => (isOut(OPP[k]) ? 0 : 1e9) + wlen(sw[OPP[k]]) * 1e3 + len(k)
      const outs = SIDES.filter(isOut).sort((a, b) => rank(b) - rank(a))
      if (!outs.length) return { floors: 0, name: null, note: 'That space has no outside wall for the windows and the patio door. Tap a space along the outside of the building.' }
      const outside = outs[0]
      const shellHalfMm = half(outside) * mmPerPx
      const probe = layOutSuiteInBox({ box, outside, shellHalfMm, level, name: 'Suite', balcony: false, kind })
      if (!probe) {
        const ft = (mm: number) => Math.round(mm / 304.8)
        const min = SUITE_MIN_BY_KIND[kind]
        const fits = (['2bed', '1bed', 'studio'] as SuiteKind[]).find((k) => k !== kind && layOutSuiteInBox({ box, outside, shellHalfMm, level, name: 'Suite', balcony: false, kind: k }))
        return { floors: 0, name: null, note: `That space is too small for a ${SUITE_KIND_LABEL[kind]}: it needs about ${ft(min.widthMm)}' along the outside wall and ${ft(min.depthMm)}' deep.${fits ? ` A ${SUITE_KIND_LABEL[fits]} fits.` : ''}` }
      }

      // The floors it goes on: this one, and with every floor, each one above
      // that holds it. Where the walls round it are not drawn up there (you
      // drew them on one floor), they are carried up from this one.
      const top = Math.max(level, ...drawing.parsedWalls.filter((w) => w.source === 'user').map((w) => w.level ?? 0))
      const tol = 150 / mmPerPx
      const levels: number[] = [level]
      const carryUp: Array<{ lv: number; walls: W[] }> = []
      for (let lv = level + 1; everyFloor && lv <= top; lv++) {
        const r = roomAt(spaceWalls(lv), at, mmPerPx)
        if (!r) break
        const same = Math.abs(r.x1 - region.x1) < tol && Math.abs(r.y1 - region.y1) < tol && Math.abs(r.x2 - region.x2) < tol && Math.abs(r.y2 - region.y2) < tol
        if (same) { levels.push(lv); continue }
        // A bigger space up there: it must hold this one, with the outside
        // wall on the same side, or the floor is something else (a roof, a
        // smaller storey) and the suite stops below it.
        const holds = r.x1 <= region.x1 + tol && r.y1 <= region.y1 + tol && r.x2 >= region.x2 - tol && r.y2 >= region.y2 - tol
        const up = userOn(lv)
        const outUp = sideWall(up, outside)
        if (!holds || !outUp || !perimeterTest(up)(outUp)) break
        const missing = SIDES.filter((k) => k !== outside && sw[k] && !sideWall(up, k)).map((k) => sw[k]!)
        carryUp.push({ lv, walls: missing })
        levels.push(lv)
      }
      const key = `suite-${Math.round((ix1 + ix2) / 2)}-${Math.round((iy1 + iy2) / 2)}`
      const px = (mm: number) => mm / mmPerPx
      const toWorld = overlayPixelToWorld(st.floorplanOverlay, drawing.rasterWidth ?? 1400, drawing.rasterHeight ?? 900)
      const centre = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 }
      const inBox = (cx: number, cy: number) => cx > px(box.x1) && cx < px(box.x2) && cy > px(box.y1) && cy < px(box.y2)
      const insideType = useConfigStore.getState().insideWallType
      const partT = shellThicknessMm(insideType) / mmPerPx
      const same = (a: W, b: { x1: number; y1: number; x2: number; y2: number }) =>
        (Math.hypot(a.x1 - b.x1, a.y1 - b.y1) < 2 && Math.hypot(a.x2 - b.x2, a.y2 - b.y2) < 2) ||
        (Math.hypot(a.x1 - b.x2, a.y1 - b.y2) < 2 && Math.hypot(a.x2 - b.x1, a.y2 - b.y1) < 2)
      const balconyLevel = levels.find((lv) => lv >= 1)
      let firstName: string | null = null
      const stamp = Date.now()
      asOneUndo(() => {
        pushHistory()
        // Laid out before: take it off first, so a second tap lays it out fresh.
        // A suite the planner laid out in it goes too (its walls carry a
        // suiteKey, its doors, windows and fixtures its name), so a space
        // laid out for you can be changed to a studio or a two-bed.
        set((s) => {
          const d = s.drawings.find((x) => x.id === drawing.id)
          const names = new Set((d?.planRooms ?? []).filter((r) => levels.includes(r.level) && /^Suite\b/.test(r.name) && inBox(r.cx, r.cy)).map((r) => `${r.level}|${r.name}`))
          const theirs = (label: string | undefined, lv: number) => !!label && [...names].some((n) => {
            const [l, name] = n.split('|')
            return +l === lv && label.startsWith(`${name} `)
          })
          s.placedObjects = s.placedObjects.filter((o) => !o.id.startsWith(`${key}-`) && !theirs(o.label, o.level ?? 0))
          // Balconies off the space's outside wall.
          const reach = (FIT.balconyDepthMm + 1000) / mmPerPx
          const outBox = {
            x1: px(box.x1) - (outside === 'w' ? reach : 0), x2: px(box.x2) + (outside === 'e' ? reach : 0),
            y1: px(box.y1) - (outside === 'n' ? reach : 0), y2: px(box.y2) + (outside === 's' ? reach : 0),
          }
          s.balconies = s.balconies.filter((b) => {
            if (b.id.startsWith(`${key}-`)) return false
            if (!levels.includes(b.level ?? 0)) return true
            const mx = (b.x1 + b.x2) / 2, my = (b.y1 + b.y2) / 2
            return !(mx > outBox.x1 && mx < outBox.x2 && my > outBox.y1 && my < outBox.y2)
          })
          if (d) d.parsedWalls = d.parsedWalls.filter((w) => !(w.suiteKey && levels.includes(w.level ?? 0) && (w.suiteKey === key || inBox((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2))))
          // The walls round it, carried up to the floors that lack them.
          if (d) for (const c of carryUp) for (const w of c.walls) {
            d.parsedWalls.push({ ...JSON.parse(JSON.stringify(w)), level: c.lv, fireSeparation: '1 h fire separation (BCBC 3.3.4.2)' } as ParsedWall)
          }
        })
        for (const lv of levels) {
          const d0 = get().drawings.find((d) => d.id === drawing.id)!
          const prior = (d0.planRooms ?? []).find((r) => r.level === lv && /^Suite\b/.test(r.name) && inBox(r.cx, r.cy))
          const count = (d0.planRooms ?? []).filter((r) => r.level === lv && /^Suite\b/.test(r.name)).length
          const name = prior?.name ?? `Suite ${lv + 1}${String(count + 1).padStart(2, '0')}`
          if (!firstName) firstName = name
          const suite = layOutSuiteInBox({ box, outside, shellHalfMm, level: lv, name, balcony: lv === balconyLevel, kind, insideThicknessMm: shellThicknessMm(insideType) })!
          const walls = userOn(lv)
          set((s) => {
            const d = s.drawings.find((x) => x.id === drawing.id)
            if (!d) return
            // The walls round it that are not outside wall are suite separations.
            for (const k of SIDES) {
              if (k === outside) continue
              const w = sideWall(walls, k)
              if (!w || outsideOf(w)) continue
              const dw = d.parsedWalls.find((x) => same(x, w) && (x.level ?? 0) === lv)
              if (dw && !dw.fireSeparation) dw.fireSeparation = '1 h fire separation (BCBC 3.3.4.2)'
            }
            // The suite's partitions are framed like the floor they are on:
            // 3-5/8" steel on a steel stud floor, the chosen inside wall otherwise.
            const partFraming = floorFramingFamily(walls, lv) === 'steel' ? 'steel-3-5-8' : insideType
            for (const w of suite.walls) {
              const seg = { x1: px(w.x1), y1: px(w.y1), x2: px(w.x2), y2: px(w.y2) }
              if (d.parsedWalls.some((x) => (x.level ?? 0) === lv && same(x, seg))) continue
              d.parsedWalls.push({
                ...seg, thickness: partT, source: 'user', framingType: partFraming,
                wallRole: 'interior-non-bearing', roleByHand: true, level: lv, suiteKey: key,
              } as ParsedWall)
            }
            const rooms = (d.planRooms ?? []).filter((r) => !(r.level === lv && inBox(r.cx, r.cy)))
            rooms.push({ name, level: lv, cx: px(centre.x), cy: px(centre.y) })
            d.planRooms = rooms
          })
          const objs: PlacedObject[] = []
          suite.openings.forEach((o, i) => {
            const pxX = px(o.x), pxY = px(o.y)
            const a = toWorld(pxX, pxY)
            const e = o.along === 'x' ? toWorld(pxX + 10, pxY) : toWorld(pxX, pxY + 10)
            const yaw = -Math.atan2(e.z - a.z, e.x - a.x)
            const item = getCatalogItem(o.type)
            const baseW = item?.defaultW ?? 0.9144, baseH = item?.defaultH ?? 2.032
            objs.push({
              id: `${key}-L${lv}-${o.type}-${stamp}-${i}`,
              type: o.type, subtype: o.subtype,
              x: a.x, z: a.z, rotationY: yaw,
              scaleX: o.widthMm / 1000 / baseW, scaleY: o.heightMm / 1000 / baseH, scaleZ: 1,
              label: o.label, pxX, pxY, level: lv,
              ...(o.sillM !== undefined ? { sillM: o.sillM } : {}),
              ...planDoorSwing(o, (mx, my) => toWorld(px(mx), px(my)), yaw, centre),
            } as PlacedObject)
          })
          suite.fixtures.forEach((f, i) => {
            const pxX = px(f.x), pxY = px(f.y)
            const a = toWorld(pxX, pxY)
            const e = toWorld(px(f.x + f.faceX * 100), px(f.y + f.faceY * 100))
            const item = getCatalogItem(f.type)
            objs.push({
              id: `${key}-L${lv}-fit-${f.type}-${stamp}-${i}`, type: f.type, label: f.label,
              x: a.x, z: a.z,
              rotationY: Math.atan2(e.x - a.x, e.z - a.z),
              scaleX: f.wMm / 1000 / (item?.defaultW ?? 1),
              scaleY: f.hMm ? f.hMm / 1000 / (item?.defaultH ?? 1) : 1,
              scaleZ: f.dMm / 1000 / (item?.defaultD ?? 1),
              pxX, pxY, level: lv,
            })
          })
          set((s) => {
            s.placedObjects.push(...objs)
            suite.balconies.forEach((bl, i) => s.balconies.push({
              id: `${key}-balcony-${stamp}-${i}`, level: bl.level,
              x1: px(bl.x1), y1: px(bl.y1), x2: px(bl.x2), y2: px(bl.y2),
              depthM: bl.depthMm / 1000, kind: 'wood', guard: 'glass', stack: bl.stack,
            }))
          })
        }
      })
      const n = levels.length
      const what = `${firstName}, a ${SUITE_KIND_LABEL[kind]},`
      return {
        floors: n, name: firstName,
        note: n > 1 ? `${what} laid out, and the same on ${n - 1} floor${n > 2 ? 's' : ''} above.` : `${what} laid out on this floor.`,
      }
    },

    clearDescribeNote: () => set((s) => { s.describeNote = null }),

    standWalls: () => {
      asOneUndo(() => {
        // DESCRIBE IT, FINISHED. A described building whose shape had to be
        // drawn is held until its outline is framed; this is that moment. Hang
        // the doors and windows it named, carry the outline up the storeys it
        // was said to have, and (below) lay its floor and put its roof on.
        // Without this, framing the outline framed the outline and nothing
        // else: every other answer was thrown away.
        const pend = get().describePending
        let applied: DescribePending | null = null
        if (pend) {
          const st0 = get()
          const sheet = st0.drawings.find((d) => d.id === pend.drawingId)
          const ground = sheet?.parsedWalls.filter((w) => w.source === 'user' && (w.level ?? 0) === 0) ?? []
          if (!sheet || st0.floorplanOverlay.drawingId !== pend.drawingId) {
            set((s) => { s.describePending = null })
          } else if (ground.length >= 3) {
            applied = pend
            set((s) => { s.describePending = null })
            const hung = get().hangDescribedOpenings(pend.openings)
            get().stackDescribedStoreys(pend.storeys)
            if (hung.unplaced.length) {
              const n = hung.unplaced.length
              set((s) => { s.describeNote = `No room on the wall for: ${hung.unplaced.join(', ')}. Add ${n === 1 ? 'it' : 'them'} from Place.` })
            }
          }
        }
        // INSIDE OR OUTSIDE, FROM THE WHOLE FLOOR. A wall's role is read when it
        // is drawn, but a wall drawn before the outline closed cannot know yet,
        // so read them again now the floor is done. Roles and sizes picked by
        // hand stay as picked.
        set((s) => {
          for (const d of s.drawings) {
            const mine = d.parsedWalls.filter((w) => w.source === 'user')
            if (mine.length === 0) continue
            const levels = new Set(mine.map((w) => w.level ?? 0))
            for (const lv of levels) {
              const here = mine.filter((w) => (w.level ?? 0) === lv)
              const outside = perimeterTest(here)
              for (const w of here) {
                if (w.roleByHand || w.framingType === 'cmu' || w.framingType === 'concrete') continue
                const role = outside(w) ? 'exterior-bearing' : 'interior-bearing'
                if (role === w.wallRole) continue
                w.wallRole = role
                w.exteriorMaterial = role === 'exterior-bearing' ? 'stucco' : 'drywall'
                if (!w.sizeByHand) {
                  w.framingType = defaultWallTypeForRole(role)
                  w.wallType = FRAMING_TO_WALLTYPE[w.framingType] ?? w.wallType
                }
              }
            }
          }
        })
        const app = get()
        app.finishShell({ roof: false })
        app.buildForMe()
        get().finishShell({ roof: false })
        if (applied) {
          const done = applied
          // The ground floor that was described, in place of the slab the
          // shell lays by default.
          if (done.floor === 'none') {
            set((s) => { s.floorsAreas = s.floorsAreas.filter((a) => !(a.id.startsWith('auto-slab') && (a.level ?? 0) === 0)) })
          } else if (done.floor === 'joists' || done.floor === 'i-joist') {
            const el = done.joistElement ?? (done.floor === 'i-joist' ? 'I-Joist' : '2x10')
            set((s) => {
              for (const a of s.floorsAreas) {
                if (!a.id.startsWith('auto-slab') || (a.level ?? 0) !== 0) continue
                a.elementType = el; a.size = el; a.material = 'Wood'
              }
            })
          }
          if (done.roof) get().putRoofOn(done.roof)
          get().putCeilingOn()
          if (done.multiFamily) get().standDrawnMultiFamily(done.drawingId, done.multiFamily)
        }
      })
    },

    setBuildingGround: (drawingId, g) => {
      const podium = g.ground !== 'wood'
      const below = podium ? Math.max(0, Math.min(3, g.parkadeLevels)) : 0
      pushHistory()
      set((s) => {
        const d = s.drawings.find((x) => x.id === drawingId)
        if (!d) return
        // What the last pick did, undone first.
        s.floorsAreas = groundStoreyBack(d, s.floorsAreas, s as AppState)
        if (!podium) return
        const ground = d.parsedWalls.filter((w) => w.source === 'user' && (w.level ?? 0) === 0)
        if (ground.length === 0) return
        const onEdge = perimeterTest(ground)
        groundStoreyTo(d, s.floorsAreas, g.ground as 'concrete' | 'steel', 1, s as AppState)
        // The outline as the ground storey now stands, so the parkade walls
        // below are flush with its outside face too.
        const outline = ground.filter(onEdge).map((w) => ({ ...w }))
        const slabs = s.floorsAreas.filter((a) => (a.level ?? 0) === 0)
        const castBelow = new Map<number, number>()
        for (let k = 1; k <= below; k++) {
          for (const w of outline) {
            const { groundWas: _was, ...rest } = w
            void _was
            castBelow.set(d.parsedWalls.length, renderWallThicknessM(w, d.scaleMmPerPx))
            d.parsedWalls.push({
              ...rest, level: -k, framingType: 'concrete', wallType: FRAMING_TO_WALLTYPE.concrete ?? w.wallType,
              wallRole: 'exterior-bearing', roleByHand: true, sizeByHand: true, fromGround: true,
              exteriorMaterial: 'castConcrete', interiorMaterial: 'castConcrete', fireSeparation: undefined,
            })
          }
          slabs.forEach((a, i) => s.floorsAreas.push({
            ...a, groundWas: undefined, id: `floor-drawn-parkade-${k}-${i}-${Date.now()}`, level: -k,
            elementType: 'Concrete Slab', size: '8in', material: 'Concrete',
          }))
        }
        holdFaces(d, castBelow)
        if (below > 0) for (const a of s.floorsAreas) if ((a.level ?? 0) === 0 && !a.id.startsWith('floor-drawn-parkade-')) slabOf(a)
      })
      useConfigStore.getState().set({
        mfPodium: podium,
        ...(podium ? { mfGround: g.ground as 'concrete' | 'steel' } : {}),
        mfParkadeLevels: below,
      })
    },

    standDrawnMultiFamily: (drawingId, mf) => {
      // A MULTI-FAMILY BUILDING YOU DREW, FRAMED. The outline is already up the
      // storeys; its ground is set the way the Ground step sets it (a podium
      // under the wood, or not, and the parkade below), then the suites go in
      // space by space (▦ Suite).
      const below = mf.podium ? Math.max(0, Math.min(3, mf.parkadeLevels)) : 0
      asOneUndo(() => {
        get().setBuildingGround(drawingId, { ground: mf.podium ? (mf.ground ?? 'concrete') : 'wood', parkadeLevels: below })
        set((s) => {
          s.describeNote = 'To lay out the suites: pick a floor, tap Draw walls, draw the corridor and the walls between suites, then tap ▦ Suite, pick Studio, 1 bed or 2 bed, and tap each space.'
        })
        useConfigStore.getState().set({
          buildType: 'residential-multi',
          mfStoreys: mf.woodStoreys,
          mfPodium: mf.podium,
          mfGround: mf.ground ?? 'concrete',
          mfParkadeLevels: below,
        })
        // Suites laid out on the ground floor before framing: their walls went
        // up with the rest, so lay each one out again to put its doors,
        // windows, kitchen and bath on every floor above too. A steel ground
        // floor is suites at grade as well; only a concrete podium has none.
        if (!mf.podium || mf.ground === 'steel') {
          const d = get().drawings.find((x) => x.id === drawingId)
          for (const r of (d?.planRooms ?? []).filter((x) => x.level === 0 && /^Suite\b/.test(x.name))) {
            get().layOutSuiteAt(0, { x: r.cx, y: r.cy })
          }
        }
      })
    },

    /**
     * Put the roof on, as a step you take.
     *
     * It is the last thing on a real house and it is the last thing here: once
     * it is on you are looking down at shingles instead of into the rooms you
     * were still laying out. So it only goes on when asked — from the step chip
     * when the inside is in, or from the roof tools — and never as a side
     * effect of standing walls.
     *
     * Leaves a roof you already traced alone rather than stacking a second one
     * on top of it.
     */
    putRoofOn: (roof) => {
      const s = get()
      if (s.roofAreas.length > 0) return 0
      const walls = s.drawings.flatMap((d) => d.parsedWalls)
      if (walls.length === 0) return 0
      const shell = deriveBuildAreas(walls, {
        levels: storeyCount(s.model.floorLevels?.length, walls),
        makeId: (role, level) => `auto-${role}-${level}-${genId()}`,
        roofElement: roof?.element,
        roofPitch: roof?.pitch,
      })
      if (shell.roofs.length === 0) return 0
      pushHistory()
      set((st) => { st.roofAreas = [...st.roofAreas, ...shell.roofs] })
      return shell.roofs.length
    },

    putCeilingOn: () => {
      const s = get()
      const drawing = s.drawings.find((d) => d.id === s.floorplanOverlay.drawingId) ?? s.drawings[0]
      if (!drawing) return []
      const cfg = useConfigStore.getState()
      const walls = s.drawings.flatMap((d) => d.parsedWalls)
      // Hand-pulled ceilings stay; only the ones this step put on are replaced.
      const mine = (a: TracedLine) => a.id.startsWith('ceiling-')
      const floors = s.floorsAreas.filter((a) => !mine(a))
      const plan = planCeilings({
        floors,
        walls,
        mmPerPx: drawing.scaleMmPerPx ?? 10,
        settings: { member: cfg.ceilingMember, spacingIn: cfg.ceilingSpacingIn },
        roofIsTruss: s.roofAreas.some((r) => /truss/i.test(r.elementType)),
        makeId: (i) => `ceiling-${genId()}-${i}`,
      })
      // A storey that already has a ceiling pulled by hand keeps it.
      const handLevels = new Set(floors.filter((a) => CEILING_TYPES.has(a.elementType)).map((a) => a.level ?? 0))
      // A parkade level has no drywall: its ceiling is the underside of the
      // cast slab over it, left exposed.
      const parking = new Set(parkadeLevels(floors, cfg).keys())
      const keep = plan.areas.map((a, i) => ({ a, r: plan.reports[i] }))
        .filter(({ a }) => !handLevels.has(a.level ?? 0) && !parking.has(a.level ?? 0))
      pushHistory()
      set((st) => {
        st.floorsAreas = [...st.floorsAreas.filter((a) => !mine(a)), ...keep.map(({ a }) => a)]
      })
      return keep.map(({ r }) => r)
    },

    /**
     * THE GENERAL'S FIRST PASS — read the build, place the devices.
     *
     * Everything it drops is an ordinary PlacedObject, so the moment it lands
     * the user can select, drag, retype or delete any of it exactly as if they
     * had placed it by hand. That is the whole contract: the General does the
     * tedious first pass, the user keeps absolute control of the result.
     *
     * It also goes through pushHistory as one step, so a pass you dislike is a
     * single undo away rather than forty deletions.
     */
    autoPlaceElectrical: (level) => {
      const s = get()
      const overlay = s.floorplanOverlay
      const drawing = s.drawings.find((d) => d.id === overlay.drawingId) ?? s.drawings[0]
      if (!drawing) return 0

      const storey = level ?? 0
      const heating = useUISettingsStore.getState().heatingType

      // Windows are where a baseboard emitter goes, and therefore where a
      // receptacle may not. Only this storey's, in the drawing's pixel space.
      const windows = s.placedObjects
        .filter((o) => o.type === 'window' && (o.level ?? 0) === storey)
        .filter((o) => o.pxX != null && o.pxY != null)
        .map((o) => ({ pxX: o.pxX as number, pxY: o.pxY as number }))

      const devices = autoPlaceOutlets({
        walls: drawing.parsedWalls,
        scaleMmPerPx: drawing.scaleMmPerPx,
        level: storey,
        heating,
        windows,
      })
      if (devices.length === 0) return 0

      // Same pixel→world mapping the overlay and every layer uses, so a device
      // lands on the wall it was computed against rather than near it.
      const imageWidth = drawing.rasterWidth ?? 1400
      const imageHeight = drawing.rasterHeight ?? 900
      const [overlayW, overlayD] = overlay.scale
      const rot = (overlay.rotationDeg * Math.PI) / 180
      const toWorld = (px: number, py: number) => {
        const lx = (px / imageWidth - 0.5) * overlayW
        const lz = (py / imageHeight - 0.5) * overlayD
        const cos = Math.cos(rot)
        const sin = Math.sin(rot)
        return {
          x: overlay.position[0] + (lx * cos + lz * sin),
          z: overlay.position[1] + (-lx * sin + lz * cos),
        }
      }

      pushHistory()
      set((st) => {
        for (const d of devices) {
          const { x, z } = toWorld(d.pxX, d.pxY)
          st.placedObjects.push({
            id: genId(),
            type: d.type,
            x,
            z,
            rotationY: d.rotationY,
            scaleX: 1,
            scaleZ: 1,
            scaleY: 1,
            label: d.reason,
            pxX: d.pxX,
            pxY: d.pxY,
            level: d.level,
          })
        }
      })
      return devices.length
    },

    mepPlaceServes: (trade, level) => {
      if (trade === 'electrical') return get().autoPlaceElectrical(level)
      if (trade === 'plumbing') return 0   // fixtures come from the plan
      const s = get()
      const drawing = s.drawings.find((d) => d.id === s.floorplanOverlay.drawingId) ?? s.drawings[0]
      if (!drawing) return 0
      return placePlanned(planRegisters(drawing.parsedWalls, s.placedObjects, level))
    },

    mepPlaceSource: (trade, level) => {
      const s = get()
      const drawing = s.drawings.find((d) => d.id === s.floorplanOverlay.drawingId) ?? s.drawings[0]
      if (!drawing) return 0
      // Same fallback scale the model builds with (BuildingModel) when none is set.
      const mPerPx = (drawing.scaleMmPerPx ?? 23.5) / 1000
      return placePlanned(planSource(trade, drawing.parsedWalls, s.placedObjects, level, mPerPx))
    },

    mepRun: (trade, level, variant = 0) => {
      const s = get()
      const drawing = s.drawings.find((d) => d.id === s.floorplanOverlay.drawingId) ?? s.drawings[0]
      if (!drawing) return 0
      // Same fallback scale the model builds with (BuildingModel) when none is set.
      const mPerPx = (drawing.scaleMmPerPx ?? 23.5) / 1000
      const planned = planRuns(trade, drawing.parsedWalls, s.placedObjects, level, { mPerPx, variant })
      if (planned.length === 0) return 0
      const key = TRADE_LINES[trade]
      pushHistory()
      set((st) => {
        // Run it again = run it fresh. Only this storey's AUTO runs go; a run
        // drawn by hand is never touched.
        st[key] = st[key].filter((l) => !(l.auto && (l.level ?? 0) === level))
        for (const l of planned) st[key].push({ ...l, id: genId(), auto: true })
        st.mepRunKeys[`${trade}:${level}`] = runInputsKey(trade, drawing.parsedWalls, s.placedObjects, level)
      })
      return planned.length
    },

    // ─── Placed objects (furniture / fixtures) ────────────────────────
    addPlacedObject: (obj) => {
      pushHistory()
      set((s) => {
        s.placedObjects.push(obj)
      })
    },

    removePlacedObject: (id) => {
      pushHistory()
      set((s) => {
        // A parkade entrance goes as one: the gate and its ramp.
        const link = s.placedObjects.find((o) => o.id === id)?.entranceId
        s.placedObjects = s.placedObjects.filter((o) => o.id !== id && !(link && o.entranceId === link))
      })
    },

    updatePlacedObject: (id, patch) => {
      pushHistory()
      set((s) => {
        const obj = s.placedObjects.find((o) => o.id === id)
        if (!obj) return
        const before = objectShared(obj)
        const changed = TYPICAL_OBJECT_FIELDS.some((k) => k in patch && patch[k] !== obj[k])
        const was = { x: obj.x, z: obj.z, rotationY: obj.rotationY, pxX: obj.pxX, pxY: obj.pxY, level: obj.level }
        Object.assign(obj, patch)
        // A parkade entrance moves as one: the ramp follows its gate (and the
        // gate its ramp), turned and carried by the same amount.
        if (obj.entranceId) {
          for (const o of s.placedObjects) {
            if (o === obj || o.entranceId !== obj.entranceId) continue
            Object.assign(o, carryPartner(was, obj, o))
            // A gate turned onto another wall can leave its ramp inside: put it back out.
            if (o.type === 'parkade-ramp' && obj.type !== 'parkade-ramp') {
              const lv = obj.level ?? 0
              const flip = keepRampOutside(obj, o, wallsCentrePx(s.drawings.flatMap((d) => d.parsedWalls), lv))
              if (flip) Object.assign(o, flip)
            }
          }
        }
        // TYP.: change one, change them all — the size and type, never the place.
        const shared = obj.typId ? sharedPatch(patch, TYPICAL_OBJECT_FIELDS) : null
        const others: string[] = []
        if (shared) {
          for (const o of s.placedObjects) if (o !== obj && o.typId === obj.typId) { Object.assign(o, shared); others.push(o.id) }
        }
        // Ask about the others. Stairs keep their own editor and no typical.
        if (!changed || obj.type === 'stairs') return
        const open = s.typicalAsk?.key === id ? s.typicalAsk : null
        if (obj.typId) {
          s.typicalAsk = others.length ? { kind: 'object', key: id, mark: obj.typId, others, before: open?.before ?? before } : null
        } else {
          const like = open ? open.others : objectsLikeThis({ ...obj, ...before } as PlacedObject, s.placedObjects).map((o) => o.id)
          s.typicalAsk = like.length ? { kind: 'object', key: id, mark: null, others: like, before: open?.before ?? before } : null
        }
      })
    },

    dismissTypicalAsk: () => set((s) => { s.typicalAsk = null }),

    answerTypicalAsk: (all) => {
      const ask = get().typicalAsk
      if (!ask) return
      set((s) => { s.typicalAsk = null })
      // A mark the others already followed: "All" is what happened.
      if (ask.mark && all) return
      // Not marked and "Just this one": nothing else changes.
      if (!ask.mark && !all) return
      const others = new Set(ask.others)
      if (ask.kind === 'object') {
        const obj = get().placedObjects.find((o) => o.id === ask.key)
        if (!obj) return
        pushHistory()
        if (ask.mark) {
          // Just this one: the rest of the mark go back, this one leaves it.
          set((s) => {
            for (const o of s.placedObjects) {
              if (o.id === ask.key) delete o.typId
              else if (others.has(o.id)) Object.assign(o, ask.before)
            }
          })
          return
        }
        // All: the ones like it take this one's size and type, and one mark.
        const mark = nextMark(markPrefix('object', obj.type), get().placedObjects.map((o) => o.typId))
        const shared = objectShared(obj)
        set((s) => {
          for (const o of s.placedObjects) {
            if (o.id === ask.key) o.typId = mark
            else if (others.has(o.id)) { Object.assign(o, shared); o.typId = mark }
          }
        })
        return
      }
      // A wall: keys are `${drawingId}:${userIndex}`.
      const at = (key: string) => {
        const cut = key.lastIndexOf(':')
        const d = get().drawings.find((x) => x.id === key.slice(0, cut))
        return d ? { d, i: Number(key.slice(cut + 1)) } : null
      }
      const here = at(ask.key)
      const target = here?.d.parsedWalls.filter((w) => w.source === 'user')[here.i]
      if (!here || !target) return
      const mark = ask.mark ?? nextMark('WT', get().drawings.flatMap((x) => x.parsedWalls.map((y) => y.typId)))
      const shared = wallShared(target)
      pushHistory()
      set((s) => {
        for (const dr of s.drawings) {
          const us = dr.parsedWalls.filter((w) => w.source === 'user')
          us.forEach((w, i) => {
            const key = `${dr.id}:${i}`
            if (key === ask.key) { if (ask.mark) delete w.typId; else w.typId = mark }
            else if (others.has(key)) {
              if (ask.mark) Object.assign(w, ask.before)
              else { Object.assign(w, shared); w.typId = mark }
            }
          })
        }
      })
    },

    clonePlacedObject: (id) => {
      let newId = ''
      const src = get().placedObjects.find((o) => o.id === id)
      if (!src) return newId
      pushHistory()
      newId = `${src.type}-${Date.now()}-${Math.round(Math.random() * 1e6)}`
      set((s) => {
        // Offset the copy slightly so it doesn't sit exactly on the original.
        s.placedObjects.push({ ...src, id: newId, x: src.x + 0.4, z: src.z + 0.4, circuitId: undefined })
      })
      return newId
    },

    setObjectTypical: (id, on) => {
      const st = get()
      const obj = st.placedObjects.find((o) => o.id === id)
      if (!obj) return null
      if (!on) {
        if (!obj.typId) return null
        pushHistory()
        set((s) => { const o = s.placedObjects.find((x) => x.id === id); if (o) delete o.typId })
        return null
      }
      if (obj.typId) return obj.typId
      const mark = nextMark(markPrefix('object', obj.type), st.placedObjects.map((o) => o.typId))
      pushHistory()
      set((s) => { const o = s.placedObjects.find((x) => x.id === id); if (o) o.typId = mark })
      return mark
    },

    objectsAllLikeThis: (id) => {
      const st = get()
      const obj = st.placedObjects.find((o) => o.id === id)
      if (!obj) return 0
      const like = objectsLikeThis(obj, st.placedObjects)
      const mark = obj.typId ?? nextMark(markPrefix('object', obj.type), st.placedObjects.map((o) => o.typId))
      const shared = objectShared(obj)
      const ids = new Set(like.map((o) => o.id))
      pushHistory()
      set((s) => {
        for (const o of s.placedObjects) {
          if (o.id === id) { o.typId = mark; continue }
          if (!ids.has(o.id)) continue
          Object.assign(o, shared)
          o.typId = mark
        }
      })
      return like.length
    },

    setWallTypical: (drawingId, userIndex, on) => {
      const d = get().drawings.find((x) => x.id === drawingId)
      const users = d?.parsedWalls.filter((w) => w.source === 'user') ?? []
      const w = users[userIndex]
      if (!d || !w) return null
      if (!on) {
        if (!w.typId) return null
        get().updateUserWall(drawingId, userIndex, { typId: undefined })
        return null
      }
      if (w.typId) return w.typId
      const mark = nextMark('WT', get().drawings.flatMap((x) => x.parsedWalls.map((y) => y.typId)))
      get().updateUserWall(drawingId, userIndex, { typId: mark })
      return mark
    },

    wallsAllLikeThis: (drawingId, userIndex) => {
      const d = get().drawings.find((x) => x.id === drawingId)
      const users = d?.parsedWalls.filter((w) => w.source === 'user') ?? []
      const target = users[userIndex]
      if (!d || !target) return 0
      const like = wallsLikeThis(target, users)
      const mark = target.typId ?? nextMark('WT', get().drawings.flatMap((x) => x.parsedWalls.map((y) => y.typId)))
      const shared = wallShared(target)
      pushHistory()
      set((s) => {
        const dd = s.drawings.find((x) => x.id === drawingId)
        if (!dd) return
        const us = dd.parsedWalls.filter((w) => w.source === 'user')
        us[userIndex].typId = mark
        for (const i of like) { Object.assign(us[i], shared); us[i].typId = mark }
      })
      return like.length
    },

    // ─── Trade trace lines (plumbing / electrical) ────────────────────
    addPlumbingLines: (lines) => {
      if (lines.length === 0) return
      pushHistory()
      set((s) => { s.plumbingLines.push(...lines) })
    },

    addHvacLines: (lines) => {
      if (lines.length === 0) return
      pushHistory()
      set((s) => { s.hvacLines.push(...lines) })
    },

    updateTradeLine: (id, patch) => {
      pushHistory()
      set((s) => {
        for (const arr of [s.plumbingLines, s.electricalLines, s.hvacLines]) {
          const l = arr.find((x) => x.id === id)
          if (l) { Object.assign(l, patch); return }
        }
      })
    },

    removePlumbingLine: (id) => {
      pushHistory()
      set((s) => { s.plumbingLines = s.plumbingLines.filter((l) => l.id !== id) })
    },

    removeElectricalLine: (id) => {
      pushHistory()
      set((s) => {
        s.electricalLines = s.electricalLines.filter((l) => l.id !== id)
        // Keep circuits consistent — drop the line from any circuit it belonged to.
        for (const c of s.circuits) c.lineIds = c.lineIds.filter((lid) => lid !== id)
      })
    },

    removeHvacLine: (id) => {
      pushHistory()
      set((s) => { s.hvacLines = s.hvacLines.filter((l) => l.id !== id) })
    },

    addFloorsAreas: (areas) => {
      if (areas.length === 0) return
      pushHistory()
      set((s) => {
        s.floorsAreas.push(...areas)
        // Ambient inference: if the newly-added area sits just off an existing
        // floor on the same level, offer to snap its shared edge flush (gentle
        // prompt — never silent). Only the last area of a batch is considered.
        const added = areas[areas.length - 1]
        const level = added.level ?? 0
        const neighbours = s.floorsAreas.filter((a) => a.id !== added.id && (a.level ?? 0) === level)
        const sug = suggestFlushEdge(added, neighbours, 28)
        s.inferenceSuggestion = sug
          ? { kind: 'floor-flush', areaId: added.id, rect: sug.rect, message: sug.message }
          : null
      })
    },

    applyInferenceSuggestion: () => {
      const sug = get().inferenceSuggestion
      if (!sug) return
      pushHistory()
      set((s) => {
        if (sug.kind === 'floor-flush') {
          const a = s.floorsAreas.find((ar) => ar.id === sug.areaId)
          if (a) { a.x1 = sug.rect.x1; a.y1 = sug.rect.y1; a.x2 = sug.rect.x2; a.y2 = sug.rect.y2 }
        } else if (sug.kind === 'wall-corner' || sug.kind === 'wall-line-snap' || sug.kind === 'wall-corner-all') {
          const d = s.drawings.find((dr) => dr.id === sug.drawingId)
          if (d) {
            // Match each wall by its endpoints (robust to index shifts from
            // corner inference / merges), then trim it to the corner.
            const matcher = (from: InferRect) => (w: ParsedWall): boolean => {
              const near = (a: number, b: number) => Math.abs(a - b) < 3
              return (near(w.x1, from.x1) && near(w.y1, from.y1) && near(w.x2, from.x2) && near(w.y2, from.y2))
                || (near(w.x1, from.x2) && near(w.y1, from.y2) && near(w.x2, from.x1) && near(w.y2, from.y1))
            }
            // One suggestion may carry many trims (the whole-build sweep); the
            // single-wall kinds are just the one-element case of the same thing.
            const edits = sug.kind === 'wall-corner-all'
              ? sug.trims
              : [{ from: sug.from, rect: sug.rect }]
            for (const e of edits) {
              const isMatch = matcher(e.from)
              const w = d.parsedWalls.find((ww) => ww.source === 'user' && isMatch(ww))
              if (w) { w.x1 = e.rect.x1; w.y1 = e.rect.y1; w.x2 = e.rect.x2; w.y2 = e.rect.y2 }
            }
          }
        }
        s.inferenceSuggestion = null
      })
    },

    dismissInferenceSuggestion: () => {
      const sug = get().inferenceSuggestion
      if (sug) forgetSuggestion(sug)
      set((s) => { s.inferenceSuggestion = null })
    },

    removeFloorsArea: (id) => {
      pushHistory()
      set((s) => { s.floorsAreas = s.floorsAreas.filter((a) => a.id !== id) })
    },

    updateFloorsArea: (id, patch) => {
      pushHistory()
      set((s) => { const a = s.floorsAreas.find((ar) => ar.id === id); if (a) Object.assign(a, patch) })
    },

    updateRoofArea: (id, patch) => {
      pushHistory()
      set((s) => { const a = s.roofAreas.find((ar) => ar.id === id); if (a) Object.assign(a, patch) })
    },

    translateFloorsArea: (id, dxPx, dyPx) => {
      pushHistory()
      set((s) => {
        const a = s.floorsAreas.find((ar) => ar.id === id)
        if (a) { a.x1 += dxPx; a.y1 += dyPx; a.x2 += dxPx; a.y2 += dyPx }
      })
    },

    carryFloorUp: (fromLevel, to) => {
      pushHistory()
      set((s) => {
        const toLevel = to ?? fromLevel + 1
        const same = (a: TracedLine, b: TracedLine) =>
          Math.abs(a.x1 - b.x1) < 2 && Math.abs(a.y1 - b.y1) < 2 &&
          Math.abs(a.x2 - b.x2) < 2 && Math.abs(a.y2 - b.y2) < 2
        const clones = s.floorsAreas
          .filter((a) => (a.level ?? 0) === fromLevel)
          .filter((a) => !s.floorsAreas.some((b) => (b.level ?? 0) === toLevel && same(a, b)))
          .map((a) => ({ ...a, id: `${a.id}-up-${Date.now()}-${Math.round(Math.random() * 1e5)}`, level: toLevel }))
        s.floorsAreas.push(...clones)
      })
    },

    clearFloorLevel: (id, level) => {
      pushHistory()
      set((s) => {
        const d = s.drawings.find((dr) => dr.id === id)
        if (d) d.parsedWalls = d.parsedWalls.filter((w) => !(w.source === 'user' && (w.level ?? 0) === level))
        // Keep auto-derived areas (they regenerate on build); drop only what the
        // user placed on this storey so "Custom" truly starts it blank.
        s.floorsAreas = s.floorsAreas.filter((a) => !(!a.id.startsWith('auto-') && (a.level ?? 0) === level))
        s.roofAreas = s.roofAreas.filter((a) => !(!a.id.startsWith('auto-') && (a.level ?? 0) === level))
      })
    },

    addRoofAreas: (areas) => {
      if (areas.length === 0) return
      pushHistory()
      set((s) => { s.roofAreas.push(...areas) })
    },

    removeRoofArea: (id) => {
      pushHistory()
      set((s) => { s.roofAreas = s.roofAreas.filter((a) => a.id !== id) })
    },

    translateRoofArea: (id, dxPx, dyPx) => {
      pushHistory()
      set((s) => {
        const a = s.roofAreas.find((ar) => ar.id === id)
        if (a) { a.x1 += dxPx; a.y1 += dyPx; a.x2 += dxPx; a.y2 += dyPx }
      })
    },

    setRoofRidge: (id, ridge) => {
      pushHistory()
      set((s) => {
        const a = s.roofAreas.find((ar) => ar.id === id)
        if (!a) return
        if (ridge) a.ridge = ridge
        else delete a.ridge
      })
    },

    setRoofPitch: (id, size) => {
      pushHistory()
      set((s) => {
        const a = s.roofAreas.find((ar) => ar.id === id)
        if (!a) return
        a.size = size
        // The ridge override carries its own pitch, which would win over size.
        if (a.ridge) a.ridge = { ...a.ridge, pitch: pitchToRatio(size) }
      })
    },

    /** Per-roof eave overhang (metres). Merges into the ridge override so it
     *  survives alongside pitch/shape; null clears back to the global default. */
    setRoofOverhang: (id, overhangM) => {
      pushHistory()
      set((s) => {
        const a = s.roofAreas.find((ar) => ar.id === id)
        if (!a) return
        const base = a.ridge ?? { pitch: pitchToRatio(a.size) }
        if (overhangM == null) {
          if (a.ridge) { const { overhangM: _drop, ...rest } = a.ridge; a.ridge = rest }
        } else {
          a.ridge = { ...base, overhangM }
        }
      })
    },

    addElectricalLines: (lines) => {
      if (lines.length === 0) return
      pushHistory()
      set((s) => {
        s.electricalLines.push(...lines)
        // Auto-group traced lines into a circuit by amperage. Append to the
        // most recent traced circuit of that amperage, else create one.
        const ampNum = Number.parseInt(lines[0].size, 10)
        const amperage = ([15, 20, 30, 50].includes(ampNum) ? ampNum : 15) as Circuit['amperage']
        const ids = lines.map((l) => l.id)
        let circuit = [...s.circuits].reverse().find((c) => !c.suggested && c.amperage === amperage)
        if (!circuit) {
          const nextSlot = s.circuits.reduce((m, c) => Math.max(m, c.breaker), 0) + 1
          const count = s.circuits.filter((c) => c.amperage === amperage && !c.suggested).length + 1
          circuit = {
            id: `circuit-${Date.now()}-${s.circuits.length}`,
            label: `${amperage}A Circuit #${count}`,
            amperage,
            breaker: nextSlot,
            lineIds: [],
            type: amperage >= 50 ? 'dedicated' : 'general',
          }
          s.circuits.push(circuit)
        }
        const live = s.circuits.find((c) => c.id === circuit!.id)!
        live.lineIds.push(...ids)
      })
    },

    toggleTradeLayerVisible: (layer) => {
      set((s) => {
        const next = new Set(s.visibleLayers)
        const nowVisible = !next.has(layer)
        if (nowVisible) next.add(layer); else next.delete(layer)
        s.visibleLayers = next

        /**
         * ONE TOGGLE, BOTH WORLDS — the other direction.
         *
         * There are two visibility systems. The newer per-system layers read
         * this `visibleLayers` Set; BuildingModel is handed the `layers` ARRAY
         * and reads `layer.visible` on it. The Layers panel only ever drove the
         * Set, so a toggle hid the traced geometry and left everything
         * BuildingModel had drawn standing — measured, Framing went 1031 → 535
         * and looked like the switch half-worked. `toggleLayer` already mirrors
         * the other way and says so in its own comment; this direction was
         * simply never done.
         *
         * Mapped by hand because the two vocabularies disagree: the trade key
         * is 'hvac', the layer id is 'mechanical'.
         */
        const layerId: Partial<Record<TraceLayer, string>> = {
          floors: 'floors', framing: 'framing', roof: 'structure',
          electrical: 'electrical', plumbing: 'plumbing', hvac: 'mechanical',
        }
        const id = layerId[layer]
        if (id) {
          const l = s.layers.find((x) => x.id === id)
          if (l) l.visible = nowVisible
        }
      })
    },

    addCircuit: (c) => {
      pushHistory()
      set((s) => { s.circuits.push(c) })
    },

    updateCircuit: (id, patch) => {
      pushHistory()
      set((s) => {
        const c = s.circuits.find((x) => x.id === id)
        if (c) Object.assign(c, patch)
      })
    },
    }
  })
)

// ─── The job, as one saveable thing ─────────────────────────────────────────
// The undo snapshot already IS the job: every field a user builds, and none of
// the UI around it. Saving reuses it rather than keeping a second list that
// would drift. Drawings travel separately (they hold Files and blob URLs) — see
// services/currentJob.

/** Everything the user built, minus the drawings' files. */
export function captureJob(): WorkspaceHistorySnapshot {
  return captureSnapshot(useAppStore.getState())
}

/**
 * Put a saved job on the workspace, replacing whatever is there. Undo history
 * is cleared: undoing past the load would mix two jobs. `snapshot` is null for
 * saves made before the snapshot was stored — those only ever kept drawings,
 * layers, measurements and the model.
 */
export function restoreJob(
  drawings: Drawing[],
  snapshot: WorkspaceHistorySnapshot | null,
  legacy?: Pick<AppState, 'layers' | 'measurements' | 'model'>,
): void {
  drawingPool.clear()
  resetJob()
  useAppStore.setState((s) => {
    s.drawings = drawings
    s.selectedDrawingId = drawings[0]?.id ?? null
    if (snapshot) applySnapshot(s, snapshot)
    else if (legacy) {
      s.layers = legacy.layers
      s.measurements = legacy.measurements
      s.model = legacy.model
    }
    s.historyPast = []
    s.historyFuture = []
    s.explodeAmount = 0
    s.view = 'model'
  })
}

/** An empty workspace for a new job — the rail's Clear, plus the job's notes,
 *  measurements and corrections, and no undo back into the last job. */
export function resetJob(): void {
  useAppStore.getState().clearWorkspace()
  useAppStore.setState((s) => {
    s.measurements = []
    s.annotations = []
    s.productPlacements = []
    s.userTraces = []
    s.corrections = []
    s.correctionCount = 0
    s.detectedWallTypes = []
    s.historyPast = []
    s.historyFuture = []
    s.mepRunKeys = {}
  })
  saveAnnotations([])
}
