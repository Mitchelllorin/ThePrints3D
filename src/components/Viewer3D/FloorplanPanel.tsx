/**
 * AmbientWorkspaceGuide — lives in the bottom-left of the 3D viewport.
 *
 * Shows exactly one contextual prompt at a time. No panels, no headers,
 * no dense button grids — just the next action the user needs to take.
 */
import { wallMoveChanges } from '../../services/wallMove'
import { showCeilingsFramed } from '../Layout/ceilingsWorkflow'
import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import PanelBoard from './PanelBoard'
import { useConfigStore, STUD_SPACINGS_IN } from '../../store/useConfigStore'
import { useFloorplanLocalStore, defaultWallTypeForRole, defaultWallTypeForKind, FRAMING_TO_WALLTYPE } from '../../store/useFloorplanLocalStore'
import { WALL_KINDS, sizesOf, wallKindDef, wallKindOf, type WallKind } from '../../data/wallKinds'
import { sizeChipText } from '../../data/wallKinds'
import { floorFramingFamily } from '../../services/framingSwap'
import { convertLength, formatLengthFromMm, formatMeasureMm } from '../../services/unitConverter'
import { parseSizeMm } from '../../services/drawnProject'
import { roughOpening, tubAlcoveM } from '../../services/roughOpening'
import { getCatalogItem, trayItems, electricalTrayItems, SUBTYPES } from '../../data/objectCatalog'
import { stockSizes } from '../../data/objectSizes'
import { pocketConflictsIn } from '../../services/pocketWall'
import { doorStyle, doorTypeName, isHinged, isSlider, isSuiteEntry, isRollUpGate, isPressedSteel, isBalconyDoor } from '../../services/doorStyle'
import { SUITE_ENTRY_DOOR, PRESSED_STEEL_DOOR } from '../../services/bcbc/multiFamily'
import { isDrawnSheet } from '../../services/drawnProject'
import { planViewCamera } from '../../services/builtScene'
import {
  TRACE_LAYER_ORDER, LAYER_COLORS, LAYER_LABELS, LAYER_TRACE_HINT, PRO_TRACE_LAYERS,
  PLUMBING_PICKER, ELECTRICAL_PICKER, HVAC_PICKER, FLOORS_PICKER, ROOF_PICKER, LEVEL_OPTIONS, levelOptionsFor, pitchToRatio,
} from '../../data/traceLayers'
import { requirePro, useIsPro } from '../Pro/usePro'
import { INTERIOR_FINISHES, CLADDING_OPTIONS, CLADDING_FACE, type CladdingKind } from '../../services/constructionCode'
import { suggestWetWalls } from '../../services/wetWalls'
import {
  solveStair, stairIssues, stairOpeningM, stairShapeFromSubtype,
  MIN_TREAD_M, MIN_WIDTH_M,
  stairMaterialForFloor, stairMaterialOf, STAIR_MATERIALS,
} from '../../services/stairs'
import { FLOOR_ASSEMBLY_H } from '../../services/framingGeometry'
import { WALL_TYPES, wallTypesOf, masonryWallTypes, isMasonryFraming } from '../../data/members'
import styles from './AmbientGuide.module.css'
import CeilingStep from './CeilingStep'
import { CeilingsSection, BalconiesSection } from '../Layout/BuildSections'
import BuildingSetup from '../Layout/BuildingSetup'
import ExcavationSetup from '../Layout/ExcavationSetup'
import GroundSetup from '../Layout/GroundSetup'
import EdgeDrawer from '../Layout/EdgeDrawer'
import FinishesPanel from '../Layout/FinishesPanel'
import MepSteps from './MepSteps'
import type { Trade } from '../../services/mepWorkflow'
import OpeningPositionRow from './OpeningPositionRow'
import { SILL_SEAL_OPTIONS } from '../../services/sillSeal'
import { SHEAR_TIES_OPTIONS } from '../../services/shearWallEnds'
import { checkCalibration, MAX_SHEET_MM, MIN_SHEET_MM } from '../../services/calibrationCheck'

// ── Discipline layer tabs (Framing/Plumbing/Electrical wired; HVAC placeholder)
const TRACE_LAYERS = TRACE_LAYER_ORDER.map((key) => ({ key, label: LAYER_LABELS[key], color: LAYER_COLORS[key] }))

// ── Metric ⇄ feet/inches helpers for the property card ────────────────────────
const M_PER_IN = 0.0254
/** The ✎ Edit button on the drawing bar. Off: tapping a wall picks it. */
const SHOW_EDIT_BUTTON = false as boolean
function metresToFtIn(m: number): { ft: number; in: number } {
  // Round to the inch FIRST: 2'-0" is 23.99999 in after the trip through
  // metres, and flooring that read back as 1 ft 12 in, so a width typed as
  // 2 ft came back as 1 and the inch typed next went onto the wrong foot.
  const totalIn = Math.round(m / M_PER_IN)
  const ft = Math.floor(totalIn / 12)
  return { ft, in: totalIn - ft * 12 }
}
function ftInToMetres(ft: number, inch: number): number {
  return (ft * 12 + inch) * M_PER_IN
}

// Scale assumed before the user has calibrated, so the live estimate has
// something to show. The user confirms or overrides it during calibration.
const DEFAULT_SCALE_MM_PER_PX = 23.5

function unitPrecision(unit: string): number {
  return unit === 'mm' ? 0 : 2
}

// ── Wall-type picker options (stamped on every wall in a trace session) ───────
// The picker's list is the member catalogue's wall types — see data/members.ts.
const FRAMING_TYPES = WALL_TYPES
// Wood, steel and masonry as their own rows and groups, so a 2x4 and a 3-5/8"
// steel stud are never side by side in one long list of near-identical names.
const FRAMING_GROUPS = [
  { label: 'Wood', types: wallTypesOf('wood') },
  { label: 'Steel', types: wallTypesOf('steel') },
  { label: 'Masonry', types: masonryWallTypes() },
] as const

const WALL_ROLES = [
  { key: 'exterior-bearing',     label: 'Exterior bearing',     short: 'Exterior' },
  { key: 'interior-bearing',     label: 'Interior bearing',     short: 'Int. bearing' },
  { key: 'interior-non-bearing', label: 'Interior non-bearing', short: 'Int. non-bearing' },
  // A wet wall: drains and vents run in it, so it defaults to 2x6.
  { key: 'interior-plumbing',    label: 'Plumbing wall',        short: 'Plumbing' },
  { key: 'partition',            label: 'Partition',            short: 'Partition' },
] as const

const framingShort = (key: string) => FRAMING_TYPES.find((t) => t.key === key)?.short ?? key
const roleShort = (key: string) => WALL_ROLES.find((r) => r.key === key)?.short ?? key
/**
 * What the next wall will ACTUALLY be, for the chip you draw under.
 *
 * The chip showed the picker's settings whether or not anyone had picked them —
 * "Wood 2x8 · Exterior" while you drew a partition across the middle of a 2x6
 * house, which then came out a 2x4 interior wall, because an unpicked size and
 * role are worked out from where the wall lands. The screen said one thing and
 * did another. Now it says "Auto" for whatever it will work out itself.
 */
function wallChipLabel(type: string, role: string, typeChosen: boolean, roleChosen: boolean): string {
  if (!typeChosen && !roleChosen) return 'Auto size & role'
  const size = typeChosen ? framingShort(type) : framingShort(defaultWallTypeForRole(role))
  return roleChosen ? `${size} · ${roleShort(role)}` : `${size} · Auto`
}

export default function FloorplanPanel() {
  const isPro = useIsPro()   // the one Pro rule — see Pro/usePro
  const drawings        = useAppStore((s) => s.drawings)
  const overlay         = useAppStore((s) => s.floorplanOverlay)
  const addDrawings     = useAppStore((s) => s.addDrawings)
  const buildModel      = useAppStore((s) => s.buildModel)
  const standWalls      = useAppStore((s) => s.standWalls)
  /** Walls on the active drawing — detected or traced; both are walls. */
  const wallCount = useAppStore((st) => {
    const d = st.drawings.find((x) => x.id === st.floorplanOverlay.drawingId) ?? st.drawings[0]
    return d ? (d.parsedWalls?.length ?? 0) : 0
  })
  const processDrawing  = useAppStore((s) => s.processDrawing)
  const setOverlayDrawing   = useAppStore((s) => s.setFloorplanOverlayDrawing)
  const updateOverlay   = useAppStore((s) => s.updateFloorplanOverlay)
  const setDrawingScale = useAppStore((s) => s.setDrawingScale)
  const clearTracingForDrawing = useAppStore((s) => s.clearTracingForDrawing)
  const addUserTracedWalls = useAppStore((s) => s.addUserTracedWalls)
  const carryWallsUp    = useAppStore((s) => s.carryWallsUp)
  const carryFloorUp    = useAppStore((s) => s.carryFloorUp)
  const wetWallMethod = useUISettingsStore((s) => s.wetWallMethod)
  const clearFloorLevel = useAppStore((s) => s.clearFloorLevel)
  const setRoofOverhang = useAppStore((s) => s.setRoofOverhang)
  const setRoofPitch = useAppStore((s) => s.setRoofPitch)
  const updateRoofArea = useAppStore((s) => s.updateRoofArea)
  const assignDrawingToLevel = useAppStore((s) => s.assignDrawingToLevel)
  const undoAction      = useAppStore((s) => s.undo)
  const canUndo         = useAppStore((s) => s.historyPast.length > 0)
  const userTraces      = useAppStore((s) => s.userTraces)
  const processWithSeeds = useAppStore((s) => s.processWithSeeds)
  const deleteUserWall  = useAppStore((s) => s.deleteUserWall)
  const updateUserWall  = useAppStore((s) => s.updateUserWall)
  const editUserWalls   = useAppStore((s) => s.editUserWalls)
  const setFloorFraming = useAppStore((s) => s.setFloorFraming)
  const setFloorCladding = useAppStore((s) => s.setFloorCladding)
  const carryPointLoads = useAppStore((s) => s.carryPointLoads)
  const setSillSeal = useAppStore((s) => s.setSillSeal)
  const setShearTies = useAppStore((s) => s.setShearTies)
  const pointLoadNotes = useAppStore((s) => s.pointLoadNotes)
  const updateFloorsArea = useAppStore((s) => s.updateFloorsArea)
  const placedObjects   = useAppStore((s) => s.placedObjects)
  const removePlacedObject = useAppStore((s) => s.removePlacedObject)
  const updatePlacedObject = useAppStore((s) => s.updatePlacedObject)
  const clonePlacedObject = useAppStore((s) => s.clonePlacedObject)
  const modelReady      = useAppStore((s) => s.model.status === 'ready')

  const traceMode      = useFloorplanLocalStore((s) => s.traceMode)
  const setTraceMode   = useFloorplanLocalStore((s) => s.setTraceMode)
  const tracePaused    = useFloorplanLocalStore((s) => s.tracePaused)
  const setTracePaused = useFloorplanLocalStore((s) => s.setTracePaused)
  const traceShape     = useFloorplanLocalStore((s) => s.traceShape)
  const setTraceShape  = useFloorplanLocalStore((s) => s.setTraceShape)
  const offPrintWarn   = useFloorplanLocalStore((s) => s.offPrintWarn)
  const setOffPrintWarn = useFloorplanLocalStore((s) => s.setOffPrintWarn)
  const plumbNudge     = useFloorplanLocalStore((s) => s.plumbNudge)
  const setPlumbNudge  = useFloorplanLocalStore((s) => s.setPlumbNudge)
  const traceStyle     = useFloorplanLocalStore((s) => s.traceStyle)
  const setTraceStyle  = useFloorplanLocalStore((s) => s.setTraceStyle)
  const wallTypeChosen = useFloorplanLocalStore((s) => s.wallTypeChosen)
  const wallRoleChosen = useFloorplanLocalStore((s) => s.wallRoleChosen)
  const setPlanView    = useFloorplanLocalStore((s) => s.setPlanView)
  const setCameraPreset = useAppStore((s) => s.setCameraPreset)
  const traceStart     = useFloorplanLocalStore((s) => s.traceStart)
  const setTraceStart  = useFloorplanLocalStore((s) => s.setTraceStart)
  const hoverPixel     = useFloorplanLocalStore((s) => s.hoverPixel)
  const calibrationA   = useFloorplanLocalStore((s) => s.calibrationA)
  const setCalibrationA = useFloorplanLocalStore((s) => s.setCalibrationA)
  const calibrationB   = useFloorplanLocalStore((s) => s.calibrationB)
  const setCalibrationB = useFloorplanLocalStore((s) => s.setCalibrationB)
  const distanceInput  = useFloorplanLocalStore((s) => s.distanceInput)
  const setDistanceInput = useFloorplanLocalStore((s) => s.setDistanceInput)
  const calibrationHandledIds = useFloorplanLocalStore((s) => s.calibrationHandledIds)
  const markCalibrationHandled = useFloorplanLocalStore((s) => s.markCalibrationHandled)
  const pendingTrace   = useFloorplanLocalStore((s) => s.pendingTraceAfterCalibration)
  const setPendingTrace = useFloorplanLocalStore((s) => s.setPendingTraceAfterCalibration)
  const pendingWalls   = useFloorplanLocalStore((s) => s.pendingWalls)
  const setPendingWalls = useFloorplanLocalStore((s) => s.setPendingWalls)
  const seedProcessing = useFloorplanLocalStore((s) => s.seedProcessing)
  const selectedWallIndex = useFloorplanLocalStore((s) => s.selectedWallIndex)
  const setSelectedWallIndex = useFloorplanLocalStore((s) => s.setSelectedWallIndex)
  const placeObjectType = useFloorplanLocalStore((s) => s.placeObjectType)
  const setPlaceObjectType = useFloorplanLocalStore((s) => s.setPlaceObjectType)
  const keepPlacing = useFloorplanLocalStore((s) => s.keepPlacing)
  const setKeepPlacing = useFloorplanLocalStore((s) => s.setKeepPlacing)
  const placeStairCfg  = useFloorplanLocalStore((s) => s.placeStairCfg)
  const setPlaceStairCfg = useFloorplanLocalStore((s) => s.setPlaceStairCfg)
  const selectedObjectId = useFloorplanLocalStore((s) => s.selectedObjectId)
  const setSelectedObjectId = useFloorplanLocalStore((s) => s.setSelectedObjectId)
  const detailExplodeId = useFloorplanLocalStore((s) => s.detailExplodeId)
  const setDetailExplodeId = useFloorplanLocalStore((s) => s.setDetailExplodeId)
  const wallDetailExplode = useFloorplanLocalStore((s) => s.wallDetailExplode)
  const setWallDetailExplode = useFloorplanLocalStore((s) => s.setWallDetailExplode)
  const activeWallType = useFloorplanLocalStore((s) => s.activeWallType)
  const setActiveWallType = useFloorplanLocalStore((s) => s.setActiveWallType)
  const activeWallRole = useFloorplanLocalStore((s) => s.activeWallRole)
  const setActiveWallRole = useFloorplanLocalStore((s) => s.setActiveWallRole)
  const squareWalls    = useFloorplanLocalStore((s) => s.squareWalls)
  const graphPaper     = useConfigStore((s) => s.graphPaper)
  const isMultiFamily  = useConfigStore((s) => s.buildType === 'residential-multi')
  const drawEditing    = useFloorplanLocalStore((s) => s.drawEditing)
  const wallNudge      = useFloorplanLocalStore((s) => s.wallNudge)
  const drawStubs      = useFloorplanLocalStore((s) => s.drawStubs)
  const stubMm         = useFloorplanLocalStore((s) => s.stubMm)
  const nudgeBig       = useFloorplanLocalStore((s) => s.nudgeBig)
  /** Why the last Apply was refused (A and B too close, a sheet miles wide). */
  const [calibRefusal, setCalibRefusal] = useState<{ message: string; points: string } | null>(null)
  // Only for the points it was about: new points, and it no longer applies.
  const calibPointsKey = `${calibrationA?.join(',')}|${calibrationB?.join(',')}`
  const calibError = calibRefusal && calibRefusal.points === calibPointsKey ? calibRefusal.message : null
  const [angleTyping, setAngleTyping] = useState(false)
  const [angleDraft, setAngleDraft] = useState('')
  const drawRooms      = useFloorplanLocalStore((s) => s.drawRooms)
  const drawSuites     = useFloorplanLocalStore((s) => s.drawSuites)
  const suiteNote      = useFloorplanLocalStore((s) => s.suiteNote)
  const suiteKind      = useFloorplanLocalStore((s) => s.suiteKind)
  const suiteEveryFloor = useFloorplanLocalStore((s) => s.suiteEveryFloor)
  const drawBalcony    = useFloorplanLocalStore((s) => s.drawBalcony)
  // The trace bar's tool row scrolls sideways on a narrow screen: which ends
  // have more off screen, so the fade shows only where there is something.
  const traceScrollRef = useRef<HTMLDivElement | null>(null)
  const [traceMore, setTraceMore] = useState<'none' | 'right' | 'left' | 'both'>('none')
  const updateTraceMore = (el: HTMLDivElement | null) => {
    if (!el) return
    const left = el.scrollLeft > 2
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
    const next = left && right ? 'both' : left ? 'left' : right ? 'right' : 'none'
    setTraceMore((prev) => (prev === next ? prev : next))
  }
  useEffect(() => {
    const el = traceScrollRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => updateTraceMore(el))
    ro.observe(el)
    for (const c of Array.from(el.children)) ro.observe(c)
    updateTraceMore(el)
    return () => ro.disconnect()
  })
  const wallHeightM    = useConfigStore((s) => s.ceilingHeightM) ?? 2.44
  const [heightTyping, setHeightTyping] = useState(false)
  const [heightDraft, setHeightDraft] = useState('')
  const [heightBad, setHeightBad] = useState(false)
  const setSquareWalls = useFloorplanLocalStore((s) => s.setSquareWalls)
  const activeTraceLayer = useFloorplanLocalStore((s) => s.activeTraceLayer)
  const setActiveTraceLayer = useFloorplanLocalStore((s) => s.setActiveTraceLayer)
  const traceBand = useFloorplanLocalStore((s) => s.traceBand)
  const setTraceBand = useFloorplanLocalStore((s) => s.setTraceBand)
  const plumbElement = useFloorplanLocalStore((s) => s.plumbElement)
  const plumbSize = useFloorplanLocalStore((s) => s.plumbSize)
  const plumbMaterial = useFloorplanLocalStore((s) => s.plumbMaterial)
  const plumbTemp = useFloorplanLocalStore((s) => s.plumbTemp)
  const setPlumb = useFloorplanLocalStore((s) => s.setPlumb)
  const selectedLine = useFloorplanLocalStore((s) => s.selectedLine)
  const selectedArea = useFloorplanLocalStore((s) => s.selectedArea)
  const wallTrimArmed = useFloorplanLocalStore((s) => s.wallTrimArmed)
  const setWallTrimArmed = useFloorplanLocalStore((s) => s.setWallTrimArmed)
  const editModeActive = useFloorplanLocalStore((s) => s.editMode)
  // The edit rail's Specs on a floor or roof opens this card in edit mode too.
  const areaPanelOpen = useFloorplanLocalStore((s) => s.activePanel === 'area')
  const removeRoofArea = useAppStore((s) => s.removeRoofArea)
  const removeFloorsArea = useAppStore((s) => s.removeFloorsArea)
  const addRoofAreas = useAppStore((s) => s.addRoofAreas)
  const addFloorsAreas = useAppStore((s) => s.addFloorsAreas)
  const removePlumbingLine = useAppStore((s) => s.removePlumbingLine)
  const removeElectricalLine = useAppStore((s) => s.removeElectricalLine)
  const removeHvacLine = useAppStore((s) => s.removeHvacLine)
  const floorsAreas = useAppStore((s) => s.floorsAreas)
  const roofAreas = useAppStore((s) => s.roofAreas)
  const hvacElement = useFloorplanLocalStore((s) => s.hvacElement)
  const hvacSize = useFloorplanLocalStore((s) => s.hvacSize)
  const hvacMaterial = useFloorplanLocalStore((s) => s.hvacMaterial)
  const setHvac = useFloorplanLocalStore((s) => s.setHvac)
  const floorsElement = useFloorplanLocalStore((s) => s.floorsElement)
  const floorsSize = useFloorplanLocalStore((s) => s.floorsSize)
  const setFloors = useFloorplanLocalStore((s) => s.setFloors)
  const roofElement = useFloorplanLocalStore((s) => s.roofElement)
  const roofSize = useFloorplanLocalStore((s) => s.roofSize)
  const setRoof = useFloorplanLocalStore((s) => s.setRoof)
  const activeLevel = useFloorplanLocalStore((s) => s.activeLevel)
  // The General's electrical pass, and the one line it says afterwards.
  const autoPlaceElectrical = useAppStore((s) => s.autoPlaceElectrical)
  const built = useAppStore((s) => !!s.buildResult)
  const [generalNote, setGeneralNote] = useState<string | null>(null)
  const setActiveLevel = useFloorplanLocalStore((s) => s.setActiveLevel)
  const elecElement = useFloorplanLocalStore((s) => s.elecElement)
  const elecAmp = useFloorplanLocalStore((s) => s.elecAmp)
  const elecWire = useFloorplanLocalStore((s) => s.elecWire)
  const elecRole = useFloorplanLocalStore((s) => s.elecRole)
  const setElec = useFloorplanLocalStore((s) => s.setElec)

  // The ONE active unit — calibration estimate, input, and label all read it.
  const activeUnit     = useConfigStore((s) => s.activeUnit)
  const jobSpacingIn   = useConfigStore((s) => s.studSpacingIn)
  const lengthFormat   = useConfigStore((s) => s.lengthFormat)
  const roofOverhangIn = useConfigStore((s) => s.roofOverhangIn)
  const wallSizes      = useConfigStore((s) => s.wallSizes)
  // Nudge step for moving a selected wall, expressed in the active unit.
  const [nudgeStep, setNudgeStep] = useState(1)
  // Dismissal of the wet-wall suggestion. MUST live up here with the other
  // hooks: this component returns early when there is no drawing, so a useState
  // added further down runs on some renders and not others — React sees the hook
  // count change the moment a drawing loads and throws, which blanks the screen.
  const [wetDismissed, setWetDismissed] = useState(false)
  // Storeys the user marked "Custom" (trace/import their own) instead of the
  // default "Typical" — the floor below stacked straight up. Drives the auto-
  // stack below so an upper floor defaults to a copy of the one under it.
  const [customLevels, setCustomLevels] = useState<number[]>([])

  // Picking a framing type ONLY arms the next trace — it no longer flips the
  // global build config. The material/size/gauge are stamped per-wall (via
  // framingType + role) and resolved at build time by wallFramingSpec, so
  // choosing steel for an interior run never re-frames the walls already traced.
  const pickFraming = (key: string) => {
    setActiveWallType(key)
  }
  const setSeedProcessing = useFloorplanLocalStore((s) => s.setSeedProcessing)
  const setHoverPixel  = useFloorplanLocalStore((s) => s.setHoverPixel)
  const setTraceStroke = useFloorplanLocalStore((s) => s.setTraceStroke)

  const fileInputRef = useRef<HTMLInputElement>(null)
  // Edge drawers replace the old click-through guide: Build (left) holds the
  // tracing workflow; Place (bottom) holds the catalog + editors.
  const buildDrawerOpen = useFloorplanLocalStore((s) => s.buildDrawerOpen)
  const placeDrawerOpen = useFloorplanLocalStore((s) => s.placeDrawerOpen)
  // The Ramp's strip owns the bottom edge while it is open; a peeking Place tab
  // under it is both an overlap and a slice off the canvas the break needs.
  const arenaOpen = useFloorplanLocalStore((s) => s.arenaOpen)
  const setDrawerOpen = useFloorplanLocalStore((s) => s.setDrawerOpen)
  // The wall-type picker shows before tracing begins, and can be reopened
  // mid-session via the indicator chip. In the store so a canvas tap can close it.
  const objectPanelOpen = useFloorplanLocalStore((s) => s.activePanel === 'object')
  const pickerOpen = useFloorplanLocalStore((s) => s.activePanel === 'picker')
  // The wall sheet is up when the panel says so — NOT when edit mode is on.
  // Its old gate was `editMode`, which meant the one place a wall's member,
  // role, span or board could be changed only existed inside a mode, while
  // every tap that selected a wall outside that mode set `activePanel: 'wall'`
  // and rendered nothing. Both routes land here now. See WALL_SHEET in the store.
  const wallPanelOpen = useFloorplanLocalStore((s) => s.activePanel === 'wall')
  const panelBoardOpen = useFloorplanLocalStore((s) => s.activePanel === 'panelBoard')
  const openPicker = useFloorplanLocalStore((s) => s.openPicker)
  const openPanelBoard = useFloorplanLocalStore((s) => s.openPanelBoard)
  const armPlaceExclusive = useFloorplanLocalStore((s) => s.armPlaceExclusive)
  const closeAllPanels = useFloorplanLocalStore((s) => s.closeAllPanels)

  const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
  const userWallCount = drawing?.parsedWalls.filter((w) => w.source === 'user').length ?? 0

  // STRAIGHT UP AND FLUSH, always (services/stacking). Switch to an empty
  // storey above one that has walls and the outside walls below go straight up
  // on it, flush with the outside face — on site it is assumed, so there is no
  // switch for it. A build-out is drawn by moving or drawing a wall off the
  // dotted line, or by marking the storey Custom. Idempotent (carry* dedupe by
  // footprint) and guarded on the storey being empty, so it fires once on
  // entry and never loops.
  useEffect(() => {
    if (!drawing || activeLevel <= 0 || customLevels.includes(activeLevel)) return
    // COUNT DETECTED WALLS AS WALLS. This looked only at source 'user', so a
    // storey whose shell came from detection — a preset, or "Find the rest" —
    // read as empty, `below` was 0, and the carry never fired. The floor below
    // plainly had walls; they just were not ones you had traced by hand. That is
    // why upper storeys had to be pulled manually all of a sudden.
    const walls = drawing.parsedWalls
    const below = walls.filter((w) => (w.level ?? 0) === activeLevel - 1).length
    const here = walls.filter((w) => (w.level ?? 0) === activeLevel).length
    if (below === 0 || here > 0) return
    carryWallsUp(drawing.id, activeLevel - 1)
    carryFloorUp(activeLevel - 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLevel, drawing?.id, customLevels])
  // "Find the rest" can fire as soon as one wall is traced — in either Line
  // (2-point) or Freehand mode. (Was gated on an 8+ point freehand stroke,
  // which never matched line-mode tracing.)
  const hasTrace = userWallCount >= 1 || userTraces.length >= 1

  // Live running length of the run being traced (anchor → cursor), in
  // real-world units via the drawing's scale. Drives the on-screen readout.
  // Not for WALLS: a wall carries its own dimension on the line (WallDimension),
  // measured to the squared end, and two numbers for one length is one too many.
  const liveTraceMm = (traceMode && traceStart && hoverPixel && drawing && activeTraceLayer !== 'framing')
    ? Math.hypot(hoverPixel[0] - traceStart[0], hoverPixel[1] - traceStart[1]) *
      (drawing.scaleMmPerPx ?? DEFAULT_SCALE_MM_PER_PX)
    : null

  // ── live calibration estimate (in the active unit) ───────────────────────
  // Pixel span of the picked segment × the current scale → the app's own
  // estimated real distance, shown and pre-filled in the SAME active unit the
  // input expects. The estimate and the input can never disagree on units.
  const calibPxDist = (calibrationA && calibrationB)
    ? Math.hypot(calibrationB[0] - calibrationA[0], calibrationB[1] - calibrationA[1])
    : 0
  const currentScaleMmPerPx = drawing?.scaleMmPerPx ?? DEFAULT_SCALE_MM_PER_PX
  const estimateMm = calibPxDist * currentScaleMmPerPx
  const estimateInUnit = convertLength(estimateMm, 'mm', activeUnit)
  /** Only a scale READ off the sheet makes an estimate worth showing. A photo
   *  or an inferred scale gave "~207 ft" on a 60 ft apartment — a made-up
   *  number in the box you are meant to correct. */
  const estimateTrusted = drawing?.scaleConfidence === 'parsed' && drawing.scaleMmPerPx != null
  /** The scale already on the drawing is one a sheet can have (not miles wide). */
  const detectedScaleSane = !!drawing && drawing.scaleMmPerPx != null && (() => {
    const longPx = Math.max(drawing.rasterWidth ?? 0, drawing.rasterHeight ?? 0)
    const sheetMm = longPx * drawing.scaleMmPerPx
    return longPx > 0 && sheetMm >= MIN_SHEET_MM && sheetMm <= MAX_SHEET_MM
  })()

  // Pre-fill the input with the estimate when both points are set (or the unit
  // changes), so the user can confirm with one tap or type over it to override.
  useEffect(() => {
    if (calibrationA && calibrationB) {
      setDistanceInput(estimateTrusted && estimateInUnit > 0 ? estimateInUnit.toFixed(unitPrecision(activeUnit)) : '')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calibrationA, calibrationB, activeUnit])

  // ── actions ──────────────────────────────────────────────────────────────
  const startCalibration = () => {
    setTraceMode(false); setTraceStroke([]); setCalibrationA(null)
    setCalibrationB(null); setHoverPixel(null); setDistanceInput('')
    updateOverlay({ calibrationMode: true, guidedStep: 1, locked: false }, false)
  }

  // Skip / cancel both count as "handled" so the wizard doesn't re-prompt.
  const cancelCalibration = () => {
    if (drawing) markCalibrationHandled(drawing.id)
    setCalibrationA(null); setCalibrationB(null); setHoverPixel(null)
    setDistanceInput(''); setPendingTrace(false)
    updateOverlay({ calibrationMode: false }, false)
  }

  const beginTracing = () => {
    setCalibrationA(null); setCalibrationB(null); setHoverPixel(null)
    setDistanceInput(''); setPendingTrace(false)
    updateOverlay({ calibrationMode: false }, false)
    setTraceMode(true)
  }

  // Tracing always confirms the scale first — a wrong scale poisons every
  // measurement and material estimate downstream. 'parsed' means the user
  // calibrated (or the title block was read); anything weaker asks first.
  const startTracing = () => {
    if (!drawing) return
    if (drawing.scaleMmPerPx !== null && drawing.scaleConfidence === 'parsed') {
      beginTracing()
      return
    }
    setPendingTrace(true)
    startCalibration()
  }

  // Confirm the wall-type picker. Pre-trace it enters trace mode; reopened
  // mid-session it just applies the new type and returns to tracing.
  const confirmWallType = () => {
    closeAllPanels()
    if (traceMode) return
    if (activeTraceLayer === 'framing') {
      startTracing()
    } else {
      // Trade layers trace lines directly — no scale calibration gate.
      setTraceStyle('line')
      setTraceMode(true)
    }
  }

  /**
   * DRAW A WALL — the way in that was missing.
   *
   * On the framing layer this panel only ever showed "Tracing walls", which
   * appears once you are ALREADY drawing. The steady-state button to start went
   * out with the old step-by-step wizard, and nothing replaced it. The step
   * chip's "Draw the inside walls" offers it once and then retires for good —
   * tap it, or hang a door first, and it is gone — so a person who wanted to
   * add a partition later had no way to begin. "I wanted to put the interior
   * walls in but couldn't find a way to do it."
   *
   * Same entry as that chip: a line, looking straight down, on the plan where
   * a wall is drawn. The ROLE is left alone on purpose — unchosen, a wall's role
   * is worked out from where it lands, so one drawn inside the shell comes out
   * interior on its own; setting it here would lock that off.
   */
  const drawWalls = () => {
    setTraceStyle('line')
    setPlanView(true)
    const aspect = window.innerWidth / Math.max(1, window.innerHeight)
    setCameraPreset(planViewCamera(overlay, aspect))
    confirmWallType()
  }

  const finalizeCalibration = () => {
    if (!drawing || !calibrationA || !calibrationB) return
    const realDist = Number.parseFloat(distanceInput)
    if (!Number.isFinite(realDist) || realDist <= 0) return
    // Real distance is interpreted in the active unit — the same unit shown in
    // the estimate and printed on the input label. One source of truth.
    const realMm = convertLength(realDist, activeUnit, 'mm')
    const pxDist = Math.hypot(calibrationB[0] - calibrationA[0], calibrationB[1] - calibrationA[1])
    // A slipped tap puts B on top of A, and the scale comes out hundreds of
    // times too big. Refuse it here, and stay in Set scale: never carry a bad
    // scale on into tracing.
    const check = checkCalibration({
      pxDist, realMm, rasterWidth: drawing.rasterWidth, rasterHeight: drawing.rasterHeight,
      fmt: (mm) => formatLengthFromMm(mm, activeUnit),
    })
    if (!check.ok) { setCalibRefusal({ message: check.message, points: calibPointsKey }); return }
    const mmPerPx = check.mmPerPx
    const ratio   = Math.round((25.4 / 72) * (1 / mmPerPx))
    setDrawingScale(drawing.id, mmPerPx, ratio > 0 ? `1:${ratio}` : 'custom')
    // Say what the scale makes of the sheet, over the model, with a one-tap
    // redo: a wrong scale shows at a glance instead of in huge walls later.
    if (drawing.rasterWidth && drawing.rasterHeight) {
      useFloorplanLocalStore.getState().setScaleNotice({
        drawingId: drawing.id, widthMm: drawing.rasterWidth * mmPerPx, heightMm: drawing.rasterHeight * mmPerPx,
      })
    }
    markCalibrationHandled(drawing.id)
    // The print is resized by setDrawingScale itself, from the new scale.
    updateOverlay({ calibrationMode: false }, false)
    setCalibrationA(null); setCalibrationB(null); setHoverPixel(null); setDistanceInput('')
    if (pendingTrace) {
      setPendingTrace(false)
      setTraceMode(true)
    }
  }

  const cancelTracing = () => { setTraceMode(false); setTraceStroke([]); setTraceStart(null); setPendingWalls(null); setHoverPixel(null); setPlumbNudge(null) }

  const keepPendingWalls = () => {
    if (!drawing || !pendingWalls || pendingWalls.length === 0) return
    addUserTracedWalls(drawing.id, pendingWalls)
    setPendingWalls(null)
  }

  // Enter keeps the pending walls. Escape is NOT handled here — WorkspaceLayout
  // is the single Escape owner for the whole app (see the comment there); this
  // used to be one of three competing handlers.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const local = useFloorplanLocalStore.getState()
      if (e.key === 'Enter' && local.traceMode && local.pendingWalls) {
        e.preventDefault()
        keepPendingWalls()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingWalls, drawing?.id])

  const handleSmartRefine = async () => {
    if (!drawing) return
    setSeedProcessing(true)
    try {
      await processWithSeeds(drawing.id)
    } catch (err) {
      // A THROWN SEED PASS MUST NOT LATCH THE BUTTON.
      //
      // Without the finally, one rejection left seedProcessing true forever:
      // the button reads "Finding…" and is disabled, so the run can never be
      // retried and — since Find the rest is the reason to be on the trace bar
      // at all — that corner of the UI is simply dead. It rasterises the file
      // and runs the detector, either of which can fail on a bad image.
      console.error('Find the rest failed:', err)
    } finally {
      setSeedProcessing(false)
    }
  }

  // When non-null, the next file picked is imported AS the plan for this storey
  // (set by the per-floor "Import this floor's plan" prompt). Otherwise a normal
  // upload that just joins the drawing list.
  const importLevelRef = useRef<number | null>(null)
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    if (files.length) {
      const ids = addDrawings(files)
      const lvl = importLevelRef.current
      if (lvl != null && ids[0]) {
        assignDrawingToLevel(ids[0], lvl)
        setOverlayDrawing(ids[0])
      }
    }
    importLevelRef.current = null
    e.target.value = ''
  }
  const importPlanForLevel = (level: number) => {
    importLevelRef.current = level
    fileInputRef.current?.click()
  }

  // When you move to a storey that has its OWN imported plan, show it; floors
  // without their own plan keep whatever's up (the base plan). Only switches to
  // an explicit per-level plan, so it never fights the manual drawing picker.
  useEffect(() => {
    const own = drawings.find((d) => d.floorNumber === activeLevel && d.status !== 'error')
    if (own && overlay.drawingId !== own.id) setOverlayDrawing(own.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLevel])

  // Calibration fires FIRST: the moment a ready drawing is shown and the user
  // hasn't yet calibrated or skipped it, drop straight into calibration mode —
  // tracing/building stay gated until then.
  useEffect(() => {
    if (!drawing || drawing.status !== 'ready') return
    // Already has a real scale (presets carry scaleConfidence 'parsed'; PDFs can
    // too) → calibration is pointless AND its full-workspace pointer catcher
    // would steal taps from the Takeoff pill, trace, etc. Skip straight to work.
    if (drawing.scaleMmPerPx != null && drawing.scaleConfidence !== 'fallback') return
    if (calibrationHandledIds.includes(drawing.id)) return
    if (overlay.calibrationMode || traceMode) return
    startCalibration()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing?.id, drawing?.status, drawing?.scaleMmPerPx, drawing?.scaleConfidence, calibrationHandledIds, overlay.calibrationMode, traceMode])

  // Exclusive menus: while an object is selected or placement is armed, the
  // picker is render-gated out (showSteps === false), so menus never overlap.

  // The Build drawer opens when the user needs to CHOOSE or READ — calibration,
  // the type picker, or a wall/run selection. Active tracing is deliberately
  // excluded here (see the retract effect below) so the menu never sits over the
  // workspace while you tap. Edge-triggered so a drawer you closed stays shut.
  // MUST sit above the early return below so hook order is stable across renders.
  // Workspace-clear rule: while you're actively tracing (tapping corners on the
  // print), NO drawer may sit over the workspace — the slim floating trace bar
  // carries the live controls. This is THE happy-place invariant: an action owns
  // the workspace; menus retract and cannot pop back until the action ends.
  const tracingActive = traceMode && !tracePaused && !pickerOpen && !pendingWalls

  // What genuinely REQUIRES the Build drawer: a choice you must make (the type
  // picker) or a guided flow (calibration).
  //
  // Selecting something is NOT on this list any more. It used to be — every
  // wall/area/line pick threw the drawer open across the workspace. That was
  // survivable when selecting was occasional, but selection is now the gate for
  // dragging (you must select a thing before you can move it), so you select
  // constantly and the drawer was flying out over the model every time. The
  // workspace stays clear; the selection's controls are the gizmo rail on the
  // right edge, and its card is still in Build whenever you choose to open it.
  const buildCtx = overlay.calibrationMode || pickerOpen
  const prevBuildCtx = useRef(false)
  const prevPlaceType = useRef<string | null>(null)
  useEffect(() => {
    // Open Build's edit panel on a NEW choose/read context (select a wall/area/
    // line, or open the picker). Guards:
    //  • not while actively tracing (would pop over the print),
    //  • not while an object is armed for placement,
    //  • and NOT on the frame a placement just disarmed — clearing placeObjectType
    //    and the selection happens across two stores, so for one frame buildCtx
    //    can read stale-true while placeObjectType is already null, which popped
    //    Build open the instant you dropped an object.
    const justPlaced = prevPlaceType.current !== null && placeObjectType === null
    prevPlaceType.current = placeObjectType
    if (buildCtx && !prevBuildCtx.current && !tracingActive && !placeObjectType && !justPlaced) {
      setDrawerOpen('build', true)
    }
    prevBuildCtx.current = buildCtx
  }, [buildCtx, tracingActive, placeObjectType, setDrawerOpen])

  const prevTracingActive = useRef(false)
  useEffect(() => {
    if (tracingActive !== prevTracingActive.current) {
      // Only CLOSE Build when an action starts (keep the workspace clear). Don't
      // auto-REOPEN it when the action ends — the rail owns opening menus now, so
      // auto-reopening popped Build over whatever menu (e.g. Place) was already out.
      if (tracingActive) setDrawerOpen('build', false)
      prevTracingActive.current = tracingActive
    }
  }, [tracingActive, setDrawerOpen])

  // ARMING AN OBJECT RETRACTS THE PLACE DRAWER. Same rule tracing follows: an
  // action owns the workspace, so the menu that started it gets out of the way.
  // Without this the tray stayed open down the left AND the placement bar stacked
  // on top of it — two surfaces fighting for the same edge while you were trying
  // to see where the thing would land.
  const prevPlacing = useRef(false)
  useEffect(() => {
    const placing = placeObjectType !== null
    if (placing && !prevPlacing.current) setDrawerOpen('place', false)
    prevPlacing.current = placing
  }, [placeObjectType, setDrawerOpen])

  // ── state machine ─────────────────────────────────────────────────────────
  // No drawing at all — render nothing (the drop zone in ModelViewer handles it)
  if (!drawing) return (
    <>
      <input ref={fileInputRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.tif,.tiff,.webp" multiple style={{ display: 'none' }} onChange={handleFileChange} />
    </>
  )

  const isAnalysing  = drawing.status === 'processing'
  const isPending    = drawing.status === 'pending'
  /**
   * ONLY A SCALE THAT WAS READ COUNTS AS KNOWN.
   *
   * This used to accept anything that was not 'fallback', which quietly made an
   * INFERRED scale — a guess from how thick the lines are — as good as one read
   * off the title block. So the Scale step never appeared for a scanned plan:
   * the app had already decided it knew, and the one number every dimension,
   * every stud count and every takeoff quantity is derived from was a guess
   * nobody was ever asked about. The comment two routes up in drawingProcessor
   * says that guess came out 3.1x too big on a file in our own corpus.
   *
   * A wall in the wrong place is visible and draggable. A drawing at the wrong
   * scale looks perfectly correct and is wrong everywhere, which is exactly why
   * it is the thing to ask about rather than assume.
   *
   * Presets are unaffected: they carry 'parsed', because their scale is stated.
   */
  const isCalibrated = drawing.scaleMmPerPx !== null && drawing.scaleConfidence === 'parsed'
  const calibrationHandled = calibrationHandledIds.includes(drawing.id)
  // Tracing/building is reachable once calibration is set OR explicitly skipped.
  const calibrationCleared = isCalibrated || calibrationHandled

  // ── editing (post-build): wall + object selection ───────────────────────
  const editMode = !overlay.calibrationMode && !traceMode
  const userWalls = drawing.parsedWalls.filter((w) => w.source === 'user')
  const selectedObject = placedObjects.find((o) => o.id === selectedObjectId) ?? null
  const selectedObjItem = selectedObject ? getCatalogItem(selectedObject.type) : null

  const deleteSelectedWall = () => {
    if (selectedWallIndex == null) return
    deleteUserWall(drawing.id, selectedWallIndex)
    setSelectedWallIndex(null)
    if (modelReady) buildModel()
  }

  // Nudge the selected wall by a precise step (in the active unit). dx/dy are in
  // STEP units (±1); converts to pixels via the calibrated scale and shifts both
  // endpoints. The live walls follow instantly — no rebuild needed.
  const nudgeWall = (dxSteps: number, dySteps: number) => {
    if (selectedWallIndex == null || !drawing) return
    const w = userWalls[selectedWallIndex]
    if (!w) return
    const stepMm = convertLength(nudgeStep, activeUnit, 'mm')
    const pxPerStep = stepMm / (drawing.scaleMmPerPx ?? 8)
    const dx = dxSteps * pxPerStep
    const dy = dySteps * pxPerStep
    // The same move as Draw it and the edit dock (services/wallMove): the walls
    // joined to it follow instead of its corners tearing open, and the store
    // carries its doors, windows and wall-mounted parts. One Undo.
    const changed = wallMoveChanges(userWalls, selectedWallIndex, [dx, dy], squareWalls)
    editUserWalls(drawing.id, [...changed].map(([k, c]) => [k, { x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2 }] as [number, { x1: number; y1: number; x2: number; y2: number }]))
  }

  const deleteSelectedObject = () => {
    if (!selectedObject) return
    removePlacedObject(selectedObject.id)
    setSelectedObjectId(null)
  }

  // Edit-on-the-fly: delete the selected traced run (pipe / wire / duct).
  const deleteSelectedLine = () => {
    if (!selectedLine) return
    if (selectedLine.trade === 'plumbing') removePlumbingLine(selectedLine.id)
    else if (selectedLine.trade === 'electrical') removeElectricalLine(selectedLine.id)
    else removeHvacLine(selectedLine.id)
    closeAllPanels()
  }

  // Edit-on-the-fly for floor/roof areas: delete or clone the selected area.
  const deleteSelectedArea = () => {
    if (!selectedArea) return
    if (selectedArea.kind === 'roof') removeRoofArea(selectedArea.id)
    else removeFloorsArea(selectedArea.id)
    closeAllPanels()
  }
  const cloneSelectedArea = () => {
    if (!selectedArea) return
    const src = (selectedArea.kind === 'roof' ? roofAreas : floorsAreas).find((a) => a.id === selectedArea.id)
    if (!src) return
    const copy = { ...src, id: `${src.id}-copy-${Date.now()}`, x1: src.x1 + 24, y1: src.y1 + 24, x2: src.x2 + 24, y2: src.y2 + 24 }
    if (selectedArea.kind === 'roof') addRoofAreas([copy])
    else addFloorsAreas([copy])
    closeAllPanels()
  }

  // Arm/disarm placement from the tray. Re-tapping the active item cancels.
  // Entering place mode closes every other menu (no overlapping UI).
  const armPlace = (type: string) => {
    // Re-tapping the armed item cancels (and brings the catalog back); otherwise
    // arm it and retract the Place drawer so the workspace is clear for the ghost.
    if (placeObjectType === type) {
      setPlaceObjectType(null)
      setDrawerOpen('place', true)
    } else {
      armPlaceExclusive(type)
      setDrawerOpen('place', false)
    }
  }

  // Set one dimension of the selected object (metres) via its scale factor.
  const setObjectDim = (axis: 'W' | 'D' | 'H', metres: number) => {
    if (!selectedObject || !selectedObjItem || !(metres > 0)) return
    const def = axis === 'W' ? selectedObjItem.defaultW : axis === 'D' ? selectedObjItem.defaultD : selectedObjItem.defaultH
    const scale = Math.max(0.05, metres / def)
    updatePlacedObject(selectedObject.id, axis === 'W' ? { scaleX: scale } : axis === 'D' ? { scaleZ: scale } : { scaleY: scale })
  }

  // While placing or with an object selected, the side guide stays clear so the
  // workspace is fully visible — the tray and property card carry the UI.
  /**
   * CALIBRATION OWNS THE DRAWER WHILE IT RUNS.
   *
   * `showSteps` gates every ordinary step in the drawer, and it did not exclude
   * calibration — so starting it left "Pull a floor — tap opposite corners to
   * lay joists" sitting at the top of the drawer while the actual "Tap point A
   * on the print" prompt was pushed below the fold. Two scale handles appeared
   * on the model and the only instruction on screen was about floor joists.
   *
   * Calibration is two taps and a number, and it is the one step the drawer is
   * deliberately allowed to stay open over the plan for (see the EdgeDrawer's
   * clickThrough note). While it runs it is the only thing in there.
   */
  // `editMode` here is the post-build state — not calibrating, not tracing. The
  // sheet stands down during both: mid-trace the drawer belongs to the trace.
  const wallSheetOpen = wallPanelOpen && editMode && selectedWallIndex != null && !!userWalls[selectedWallIndex]
  /** The selected wall's built length, in whatever unit is on — feet and inches
   *  written the way they are said on site, everything else as a number. */
  const wallSheetLength = (() => {
    if (!wallSheetOpen || selectedWallIndex == null) return ''
    const w = userWalls[selectedWallIndex]
    const mm = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) * (drawing.scaleMmPerPx ?? DEFAULT_SCALE_MM_PER_PX)
    if (activeUnit === 'ft') {
      const { ft, in: inch } = metresToFtIn(mm / 1000)
      return inch ? `${ft}′-${inch}″` : `${ft}′`
    }
    return `${convertLength(mm, 'mm', activeUnit).toFixed(unitPrecision(activeUnit))} ${activeUnit}`
  })()
  /**
   * A SELECTED WALL OWNS THE DRAWER, the same way calibration does.
   *
   * The wall sheet used to be step eleven of a list — below Scale, Level,
   * Trace, the type picker and the storey controls — so "change this wall to a
   * 2x6" meant opening the drawer and scrolling past the whole build sequence
   * to find the one card that was about the wall you had just tapped. That is
   * not a per-wall settings sheet, it is a wall-shaped paragraph in a manual.
   *
   * Select a wall and the drawer is the wall. Deselect and the sequence is back.
   */
  const showSteps = !placeObjectType && !selectedObject && !overlay.calibrationMode && !wallSheetOpen
  const framingActive = activeTraceLayer === 'framing'
  // Which storey the next trace lands on — shown wherever you trace so walls
  // never silently build on a level you forgot you were on.
  // Every storey in use plus the next one up — see levelOptionsFor.
  const highestLevel = drawing.parsedWalls.reduce((m, w) => Math.max(m, (w.level ?? 0) + Math.max(1, w.spanLevels ?? 1) - 1), 0)
  const levelOptions = levelOptionsFor(highestLevel, activeLevel)
  const activeLevelLabel = LEVEL_OPTIONS.find((l) => l.value === activeLevel)?.label ?? 'Ground'
  // The storey directly below + how many user walls stand on it — drives the
  // "carry walls up" action so an upper floor can stack plumb on the one below.
  const belowLevelLabel = LEVEL_OPTIONS.find((l) => l.value === activeLevel - 1)?.label ?? 'below'
  // Count DETECTED walls as walls too. These were user-only, so on a preset (or
  // any plan built by detection) the storey below read as empty, the carry-up
  // control never appeared, and there was nothing to stack.
  const wallsBelowCount = drawing.parsedWalls.filter(
    (w) => (w.level ?? 0) === activeLevel - 1,
  ).length
  const wallsAtActiveLevel = drawing.parsedWalls.filter(
    (w) => (w.level ?? 0) === activeLevel,
  ).length
  const floorMode: 'typical' | 'custom' = customLevels.includes(activeLevel) ? 'custom' : 'typical'

  // NO AUTOMATIC CARRY-UP HOOK HERE.
  //
  // A useEffect at this point in the file froze the app on load: there are early
  // returns above (a wall/object/line/area selection can bail out before this
  // line), so the hook was called conditionally, which breaks the Rules of Hooks
  // and re-renders forever. Exactly the failure the previous commit fixed —
  // "blank screen from a hook after an early return".
  //
  // Carrying the shell up therefore stays on the TYPICAL button below, where it
  // is an explicit act. If it should happen on its own, the hook has to live at
  // the top of the component with the other hooks, above every early return.
  const chooseTypical = () => {
    setCustomLevels((prev) => prev.filter((l) => l !== activeLevel))
    if (wallsBelowCount > 0 && wallsAtActiveLevel === 0) {
      carryWallsUp(drawing.id, activeLevel - 1)
      carryFloorUp(activeLevel - 1)
    }
  }
  const chooseCustom = () => {
    setCustomLevels((prev) => (prev.includes(activeLevel) ? prev : [...prev, activeLevel]))
    clearFloorLevel(drawing.id, activeLevel)
  }
  // Typical (default) vs Custom choice for an upper storey — Typical stacks the
  // floor below straight up; Custom wipes it so you trace/import your own. Shown
  // wherever you pick a level, so it reads the same in the Floors and Walls steps.
  const upperFloorControl = activeLevel > 0 && wallsBelowCount > 0 ? (
    <>
      <span className={styles.stepHint}>{activeLevelLabel} — how it's laid out</span>
      <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
        <button
          className={floorMode === 'typical' ? styles.action : styles.secondary}
          onClick={chooseTypical}
          title={`Stack ${belowLevelLabel} straight up onto ${activeLevelLabel}, plumb`}
        >
          Typical · same as {belowLevelLabel}
        </button>
        <button
          className={floorMode === 'custom' ? styles.action : styles.secondary}
          onClick={chooseCustom}
          title={`Start ${activeLevelLabel} blank — trace or import its own layout`}
        >
          Custom
        </button>
      </div>
      {floorMode === 'custom' && (
        <button
          className={styles.secondary}
          style={{ alignSelf: 'flex-start' }}
          onClick={() => importPlanForLevel(activeLevel)}
          title={`Load a separate floor plan for ${activeLevelLabel} (build-outs, balconies, a different layout)`}
        >
          📄 Different plan for {activeLevelLabel}
        </button>
      )}
    </>
  ) : null
  const floorsActive = activeTraceLayer === 'floors'
  const roofActive = activeTraceLayer === 'roof'
  // Floors & roofs are "area" layers: pull a rectangle instead of tracing a line.
  const areaActive = floorsActive || roofActive
  // Floors/roofs reuse the same trace flow as the trades (start/pause/picker/done),
  // just committing rectangles instead of lines.
  const isMepTrade = activeTraceLayer === 'plumbing' || activeTraceLayer === 'electrical' || activeTraceLayer === 'hvac'
  const tradeActive = isMepTrade || areaActive
  const layerLabel = LAYER_LABELS[activeTraceLayer]
  // Compact indicator of what a trade trace will stamp.
  const tradeIndicator = activeTraceLayer === 'plumbing'
    ? `${plumbElement}${plumbElement === 'Supply Line' ? ` (${plumbTemp})` : ''} · ${plumbSize} · ${plumbMaterial}`
    : activeTraceLayer === 'electrical'
      ? `${elecElement} · ${elecAmp} · ${elecElement === 'Low Voltage' ? 'LV' : elecRole}`
      : activeTraceLayer === 'hvac'
        ? `${hvacElement} · ${hvacSize} · ${hvacMaterial}`
        : activeTraceLayer === 'floors'
          ? `${activeLevelLabel} · ${floorsElement === 'Concrete Slab' ? floorsElement : `${floorsElement} · ${floorsSize} OC`}`
          : activeTraceLayer === 'roof'
            ? `${roofElement} · ${roofSize} pitch`
            : ''
  // Object placement is part of the edit-anytime flow: the catalog is available
  // whenever a plan is loaded and you're not mid-calibration/trace (those own
  // the workspace). Not gated to post-build anymore.
  const trayVisible = !!drawing && drawing.status === 'ready'
    && !overlay.calibrationMode && !traceMode && !pickerOpen
  const objDims = selectedObject && selectedObjItem
    ? {
        W: selectedObjItem.defaultW * selectedObject.scaleX,
        D: selectedObjItem.defaultD * selectedObject.scaleZ,
        H: selectedObjItem.defaultH * selectedObject.scaleY,
      }
    : null
  const objSubtypes = selectedObject ? SUBTYPES[selectedObject.type] : undefined
  // What the door actually IS — the Type set on it, or its width when none is —
  // so the card shows the door that is drawn and offers only its controls.
  const selectedDoorStyle = selectedObject ? doorStyle(selectedObject) : null
  // What is in this pocket door's pocket — a box, a fixture, a run. Read off
  // the store directly: it is only wanted while a pocket door's card is open.
  const pocketBlockers = selectedDoorStyle === 'pocket' && selectedObject
    ? pocketConflictsIn(useAppStore.getState()).filter((c) => c.doorId === selectedObject.id)
    : []
  /** Draw it's blank grid: no print, so nothing for Find the rest to find.
   *  The detection code stays — it is still the tool on a real print. */
  const onDrawnSheet = isDrawnSheet(drawing)

  // Walls the plan says are wet but whose board does not agree yet.
  const wetSuggestions = wetDismissed || !drawing ? [] :
    suggestWetWalls(drawing.parsedWalls, drawing.parsedRooms ?? [], wetWallMethod)
      // The card edits by USER-wall index, so report in those terms.
      .map((sg) => ({ ...sg, index: userWalls.findIndex((w) => w === drawing.parsedWalls[sg.index]) }))
      .filter((sg) => sg.index >= 0)

  // Live stair solve for the configurator. The RISE is the object's own height —
  // a stair climbs a storey, so it comes from the building rather than a field
  // somebody can set to disagree with it.
  const stairRiseM = selectedObject && selectedObject.type === 'stairs'
    ? (selectedObjItem?.defaultH ?? 2.9) * selectedObject.scaleY
    : 0
  const stairSolution = selectedObject && selectedObject.type === 'stairs'
    ? solveStair({
        totalRiseM: stairRiseM,
        shape: stairShapeFromSubtype(selectedObject.subtype),
        treadM: selectedObject.treadM,
        widthM: selectedObject.stairWidthM,
        targetRiserM: selectedObject.targetRiserM,
        landingM: selectedObject.landingM,
      })
    : null
  const stairOpening = stairSolution ? stairOpeningM(stairSolution) : { lengthM: 0, widthM: 0 }
  // Headroom under the floor above, measured from the storey rise.
  const stairProblems = stairSolution
    ? stairIssues(stairSolution, Math.max(0, stairRiseM - FLOOR_ASSEMBLY_H))
    : []


  return (
    <>
      <input ref={fileInputRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.tif,.tiff,.webp" multiple style={{ display: 'none' }} onChange={handleFileChange} />

      {/* Live measurement readout — running length while tracing a wall. */}
      {liveTraceMm != null && (
        <div className={styles.measureHud}>
          <span className={styles.measureHudLabel}>Length</span>
          <span className={styles.measureHudValue}>{formatMeasureMm(liveTraceMm, activeUnit, lengthFormat)}</span>
        </div>
      )}

      {/* Slim floating trace controls — shown ONLY while actively tracing, when
          the Build drawer is retracted, so the workspace stays clear. The camera
          stays free (tap a corner, drag to orbit): the chip reopens the picker
          (type / level), Done finishes tracing. To end the current wall run,
          double-tap the workspace (stops the trailing rubber-band). */}
      {/* A WALL PICKED: the bar is its nudge pad. Each arrow moves the whole
          wall one step the way it points on screen; the walls joined to it
          follow. Done puts it down and goes back to drawing. Only this, so the
          bar stays two rows and off the plan. */}
      {tracingActive && showSteps && wallNudge && (() => {
        const metric = /^(mm|cm|m)$/.test(activeUnit)
        const step = metric ? (nudgeBig ? '100 mm' : '10 mm') : (nudgeBig ? '6″' : '1″')
        const arrow = (dir: 'left' | 'up' | 'down' | 'right', glyph: string, word: string) => (
          <button className={`${styles.traceBarBtn} ${styles.nudgeBtn}`} onClick={() => wallNudge.nudge(dir)}
            aria-label={`Move the wall ${word} ${step}`} title={`Move the wall ${word} ${step}`}>
            {glyph}
          </button>
        )
        /* The wall's ends as they lie in front of you: the buttons left of the
           length work its left end, those right of it its right end (top and
           bottom when it stands up the screen). + on the outside pushes that
           end out, − on the inside pulls it in — no arrows, which read as the
           move arrows under them. */
        const ends = wallNudge.ends
        const [nameA, nameB] = ends.across ? ['left', 'right'] : ['top', 'bottom']
        const endA = ends.first, endB: 0 | 1 = ends.first === 0 ? 1 : 0
        const grow = (end: 0 | 1, sign: 1 | -1, name: string) => (
          <button className={`${styles.traceBarBtn} ${styles.nudgeBtn}`}
            onClick={() => wallNudge.stretch(end, sign)}
            aria-label={`${sign > 0 ? 'Longer' : 'Shorter'} at the ${name} end, ${step}`}
            title={`${sign > 0 ? 'Longer' : 'Shorter'} at the ${name} end, ${step}`}>
            {sign > 0 ? '+' : '−'}
          </button>
        )
        return (
          <div className={`${styles.traceBar} ${styles.traceBarTwo}`} data-trace-bar role="group" aria-label="Move the picked wall">
            {/* LENGTH (Mitchell, 9 Dec 2026: "grow it an inch in one direction,
                or an inch in the other"). One step at the end you choose, the
                same step as the arrows; the number between reads the length,
                and a tap on it (or a hold on the wall's own number) types one. */}
            <div className={styles.traceBarRow} role="group" aria-label="Wall length">
              {grow(endA, 1, nameA)}
              {grow(endA, -1, nameA)}
              <button className={styles.traceBarBtn} onClick={() => wallNudge.typeLength()}
                aria-label={`Length ${wallNudge.lengthText}. Tap to type one`}
                title="Type an exact length">
                {wallNudge.lengthText}
              </button>
              {grow(endB, -1, nameB)}
              {grow(endB, 1, nameB)}
            </div>
            <div className={styles.traceBarRow}>
              {/* The rest scroll sideways; Done stays pinned so it is never off
                  a 360-wide screen (Delete and Done used to sit past its edge). */}
              <div className={styles.traceBarScroll} ref={traceScrollRef} data-more={traceMore}
                onScroll={(e) => updateTraceMore(e.currentTarget)}>
                {arrow('left', '←', 'left')}
                {arrow('up', '↑', 'up')}
                {arrow('down', '↓', 'down')}
                {arrow('right', '→', 'right')}
                <button className={styles.traceBarBtn} onClick={() => useFloorplanLocalStore.getState().setNudgeBig(!nudgeBig)}
                  title={`Each tap moves the wall ${step}. Tap for ${metric ? (nudgeBig ? '10 mm' : '100 mm') : (nudgeBig ? '1″' : '6″')}`}>
                  Step {step}
                </button>
                {/* Its angle, and Delete — here on the edge, not on the wall, where
                    they sat on the end you press to stretch it. */}
                {angleTyping ? (
                  <form className={styles.angleForm} onSubmit={(e) => {
                    e.preventDefault()
                    if (wallNudge.typeAngle(angleDraft)) { setAngleTyping(false); setAngleDraft('') }
                  }}>
                    <input className={styles.traceBarInput} autoFocus inputMode="decimal" placeholder={`${wallNudge.angleDeg}°`}
                      value={angleDraft} onChange={(e) => setAngleDraft(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Escape') { setAngleTyping(false); setAngleDraft('') } }}
                      aria-label="Wall angle in degrees" />
                    <button type="submit" className={styles.traceBarBtn}>Set</button>
                  </form>
                ) : (
                  <button className={styles.traceBarBtn} onClick={() => setAngleTyping(true)}
                    aria-label={`Angle ${wallNudge.angleDeg} degrees. Tap to type one`}>
                    ∠ {wallNudge.angleDeg}°
                  </button>
                )}
                <button className={styles.traceBarBtn} onClick={() => wallNudge.remove()} title="Delete this wall (Undo brings it back)">
                  Delete
                </button>
              </div>
              <button className={`${styles.traceBarBtn} ${styles.traceBarBuild}`}
                onClick={() => useFloorplanLocalStore.getState().setDrawEditing(false)}
                title="Put the wall down and carry on drawing">
                ✓ Done
              </button>
            </div>
          </div>
        )
      })()}
      {/* ⊢ STUB: tap a wall, a short wall comes off it square. The bar is just
          the length to put in, filled for the one set, and Cancel. */}
      {tracingActive && showSteps && !wallNudge && drawStubs && (() => {
        const metric = /^(mm|cm|m)$/.test(activeUnit)
        const sizes: Array<[number, string]> = metric
          ? [[100, '100 mm'], [150, '150 mm'], [300, '300 mm'], [600, '600 mm']]
          : [[114.3, '4½″'], [152.4, '6″'], [304.8, '12″'], [609.6, '24″']]
        return (
          <div className={styles.traceBar} data-trace-bar role="group" aria-label="Stub length">
            <span className={styles.traceBarHint}>Tap a wall where the stub goes</span>
            {sizes.map(([mm, label]) => (
              <button key={mm} role="radio" aria-checked={Math.abs(stubMm - mm) < 0.5}
                className={`${styles.traceBarBtn} ${Math.abs(stubMm - mm) < 0.5 ? styles.angleOn : ''}`}
                onClick={() => useFloorplanLocalStore.getState().setStubMm(mm)}
                title={`Stubs come out ${label} long`}>
                {Math.abs(stubMm - mm) < 0.5 ? '✓ ' : ''}{label}
              </button>
            ))}
            <button className={styles.traceBarBtn} onClick={() => useFloorplanLocalStore.getState().setDrawStubs(false)}
              title="Back to drawing walls">
              ✕ Cancel
            </button>
          </div>
        )
      })()}
      {/* ▭ CEILINGS & BULKHEADS: its own bar, like Stub. One line says what to
          do, Walls goes back to drawing, Done stands the walls and shows the
          ceilings framed. Height and bulkheads are set on the room itself. */}
      {tracingActive && showSteps && !wallNudge && !drawStubs && drawRooms && (
        <div className={styles.traceBar} data-trace-bar role="group" aria-label="Ceilings and bulkheads">
          <span className={styles.traceBarHint}>Tap a room to frame its ceiling</span>
          <button className={styles.traceBarBtn}
            onClick={() => useFloorplanLocalStore.getState().setDrawRooms(false)}
            title="Back to drawing walls">
            ← Walls
          </button>
          <button className={`${styles.traceBarBtn} ${styles.traceBarBuild}`}
            onClick={() => { cancelTracing(); setPlanView(false); standWalls(); showCeilingsFramed() }}
            title="Done: stand the walls and show the ceilings framed, roof lifted off">
            ✓ Done
          </button>
        </div>
      )}
      {/* ▦ SUITE: its own bar, like Ceilings. One line says what to do (and,
          after a tap, what it did or why it could not), Walls goes back to
          drawing, Done stands the walls. */}
      {/* Two rows (Mitchell, 14 Dec 2026: "I'd rather have it so that the user
          does it or that the user has at least input"): what goes in the
          space you tap, and whether it goes on every floor up or this one. */}
      {tracingActive && showSteps && !wallNudge && !drawStubs && !drawRooms && drawSuites && (
        <div className={`${styles.traceBar} ${styles.traceBarTwo}`} data-trace-bar role="group" aria-label="Lay out suites">
          <span className={styles.traceBarHint} aria-live="polite">{suiteNote ?? 'Pick what goes in, then tap a space'}</span>
          <div className={styles.traceBarRow}>
            {/* The choices scroll sideways at 360 wide; Done stays pinned. */}
            <div className={styles.traceBarScroll} ref={traceScrollRef} data-more={traceMore}
              onScroll={(e) => updateTraceMore(e.currentTarget)}>
              <span role="radiogroup" aria-label="What goes in the space" style={{ display: 'contents' }}>
                {([['studio', 'Studio'], ['1bed', '1 bed'], ['2bed', '2 bed']] as const).map(([k, label]) => (
                  <button key={k} role="radio" aria-checked={suiteKind === k}
                    className={`${styles.traceBarBtn} ${suiteKind === k ? styles.angleOn : ''}`}
                    onClick={() => useFloorplanLocalStore.getState().setSuiteKind(k)}
                    title={`The next space you tap gets a ${label.toLowerCase()} suite`}>
                    {suiteKind === k ? '✓ ' : ''}{label}
                  </button>
                ))}
              </span>
              <button className={styles.traceBarBtn} aria-pressed={suiteEveryFloor}
                onClick={() => useFloorplanLocalStore.getState().setSuiteEveryFloor(!suiteEveryFloor)}
                title={suiteEveryFloor ? 'The same suite goes on every floor up. Tap to lay it on this floor only' : 'Only this floor gets the suite. Tap to lay it on every floor up'}>
                {suiteEveryFloor ? '↑ Floors up' : 'This floor'}
              </button>
              <button className={styles.traceBarBtn}
                onClick={() => useFloorplanLocalStore.getState().setDrawSuites(false)}
                title="Back to drawing walls">
                ← Walls
              </button>
            </div>
            <button className={`${styles.traceBarBtn} ${styles.traceBarBuild}`}
              onClick={() => { cancelTracing(); setPlanView(false); standWalls() }}
              title="Done: stand the walls with the suites in them">
              ✓ Done
            </button>
          </div>
        </div>
      )}
      {/* THE MEP BAR — plumbing, electrical and HVAC, the same three steps on
          the same one-row bar as drawing walls (MepSteps). Out of the drawer,
          so the model stays in view while each step runs. */}
      {isMepTrade && !traceMode && showSteps && drawing.status === 'ready' && !overlay.calibrationMode && !buildDrawerOpen && !panelBoardOpen && (
        <MepSteps
          key={activeTraceLayer}
          trade={activeTraceLayer as Trade}
          level={activeLevel}
          onDrawRun={confirmWallType}
          onPanelBoard={activeTraceLayer === 'electrical' ? openPanelBoard : undefined}
          onPickTrade={() => setDrawerOpen('build', true)}
          onDone={() => setActiveTraceLayer('framing')}
        />
      )}
      {tracingActive && showSteps && !wallNudge && !drawStubs && !drawRooms && !drawSuites && (
        <div className={styles.traceBar} data-trace-bar>
          {/* ONE ROW. At 360 wide these used to wrap into four rows and cover the
              bottom third of the plan. The tools scroll sideways in one row (a
              fade says there is more); Frame it, the way out, stays pinned at the
              end so it is never off screen. */}
          <div className={styles.traceBarScroll} ref={traceScrollRef} data-more={traceMore}
            onScroll={(e) => updateTraceMore(e.currentTarget)}>
          {/* BACK, to the step before. On a plan that is the scale-and-position
              step, with the print free to move, and drawing picks up again when
              it is set. On a blank sheet there is no step before: it stops
              drawing. Nothing drawn is lost either way. */}
          <button className={styles.traceBarBtn} title="Back to the step before"
            onClick={() => {
              cancelTracing()
              if (onDrawnSheet || !drawing) return
              setPendingTrace(true)
              startCalibration()
            }}>
            ← Back
          </button>
          <button className={styles.traceBarChip} onClick={openPicker} title="Change type / level">
            <span className={styles.traceBarDot} style={{ background: LAYER_COLORS[activeTraceLayer] }} />
            {framingActive ? `${activeLevel > 0 ? `L${activeLevel + 1} · ` : ''}${wallChipLabel(activeWallType, activeWallRole, wallTypeChosen, wallRoleChosen)}` : tradeIndicator}
          </button>
          {/* "Find the rest" — reachable straight from the slim trace bar (it used
              to live only in the Build panel, which retracts while you trace, so
              you couldn't reach it mid-run). Shows once a framing wall is traced. */}
          {framingActive && hasTrace && !onDrawnSheet && (
            <button data-tour="find-rest" className={`${styles.traceBarBtn} ${styles.traceBarBuild}`} onClick={handleSmartRefine} disabled={seedProcessing} title="Detect the matching walls across the plan">
              {seedProcessing ? 'Finding…' : '✨ Find the rest'}
            </button>
          )}
          {/* SQUARE / ANGLE. Square is the default and stays on until you say
              otherwise — buildings are square, so a diagonal is the exception you
              ask for, not something you fall into with an unsteady hand. Lives on
              the trace bar because you decide it mid-run, on the one wall that
              needs it, not in a settings panel. */}
          {/* A CHECKBOX THAT ALWAYS SAYS "SQUARE" (Mitchell, 1 Dec 2026). The
              old button lit up AND swapped its label, so you could not tell if
              it said where you are or where a tap goes. Now the name never
              changes: ticked and filled, walls snap square; empty and outlined,
              they go at the angle you draw. One button, so the bar keeps its
              height (two pushed it a row up into the drawing). */}
          {framingActive && (
            <button
              role="switch"
              aria-checked={squareWalls}
              className={`${styles.traceBarBtn} ${squareWalls ? styles.angleOn : ''}`}
              onClick={() => setSquareWalls(!squareWalls)}
              title={squareWalls ? 'Square is on: walls snap square' : 'Square is off: walls go at any angle'}
            >
              {squareWalls ? '☑' : '☐'} Square
            </button>
          )}
          {/* GRAPH PAPER, on or off — the same switch as in Settings. */}
          {framingActive && (
            <button
              className={`${styles.traceBarBtn} ${graphPaper ? styles.traceBarBuild : ''}`}
              onClick={() => useConfigStore.getState().set({ graphPaper: !graphPaper })}
              title={graphPaper ? 'Graph paper on — tap to hide it' : 'Graph paper off — tap to show it'}
              aria-pressed={graphPaper}
            >
              ▦ Grid
            </button>
          )}
          {/* WALLS OR A CIRCLE. A round room or a column: tap the centre, then
              the radius (or type it), and it goes up as short bent walls. */}
          {framingActive && (
            <button
              className={`${styles.traceBarBtn} ${traceShape === 'circle' ? styles.traceBarBuild : ''}`}
              onClick={() => setTraceShape(traceShape === 'circle' ? 'wall' : 'circle')}
              title={traceShape === 'circle' ? 'Drawing a circle — tap to go back to walls' : 'Draw a circle: tap the centre, then the radius'}
              aria-pressed={traceShape === 'circle'}
            >
              ◯ Circle
            </button>
          )}
          {/* WALL HEIGHT, up front. Every wall, deck, sheet of drywall and the
              roof read this one number (store/useSceneConfig), so the floors
              line up; it was only a metric slider deep in Settings, and nothing
              asked. Tap to type it: 9, 9 1, 9'1", 2.7 m. */}
          {framingActive && (
            heightTyping ? (
              <form className={styles.traceBarBtn} style={{ display: 'flex', gap: 4, alignItems: 'center' }}
                onSubmit={(e) => {
                  e.preventDefault()
                  const mm = parseSizeMm(heightDraft)
                  if (mm == null || mm < 1800 || mm > 6100) { setHeightBad(true); return }
                  useConfigStore.getState().set({ ceilingHeightM: mm / 1000 })
                  setHeightTyping(false); setHeightDraft(''); setHeightBad(false)
                }}>
                <span>↕</span>
                <input autoFocus inputMode="decimal" aria-label="Wall height"
                  placeholder={formatMeasureMm(wallHeightM * 1000, activeUnit, lengthFormat)}
                  value={heightDraft}
                  onChange={(e) => { setHeightDraft(e.target.value); setHeightBad(false) }}
                  onKeyDown={(e) => { if (e.key === 'Escape') { setHeightTyping(false); setHeightDraft('') } }}
                  style={{ width: 70, background: 'transparent', color: 'inherit', border: `1px solid ${heightBad ? '#ef4444' : 'currentColor'}`, borderRadius: 6, padding: '2px 6px', font: 'inherit' }} />
                <button type="submit" style={{ background: 'none', border: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>Set</button>
              </form>
            ) : (
              <button className={styles.traceBarBtn} onClick={() => setHeightTyping(true)}
                title="Wall height for the whole floor — tap to type it">
                ↕ {formatMeasureMm(wallHeightM * 1000, activeUnit, lengthFormat)}
              </button>
            )
          )}
          {/* ✎ EDIT — go back to a wall already drawn: tap it, then drag an end
              to put it on an angle, drag its + to angle part of it, or delete
              it. Tap Edit again to carry on drawing. */}
          {/* HIDDEN (1 Dec 2026): a tap on a wall picks it now, so this button
              only led to the same place — and it cost the bar a row once Stub
              joined it. Edit itself is unchanged; a tapped wall is the way in. */}
          {SHOW_EDIT_BUTTON && framingActive && wallCount > 0 && (
            <button
              className={`${styles.traceBarBtn} ${drawEditing ? styles.traceBarBuild : ''}`}
              onClick={() => {
                const st = useFloorplanLocalStore.getState()
                st.setTraceStart(null)
                st.setDrawEditing(!drawEditing)
              }}
              title={drawEditing ? 'Back to drawing walls' : 'Pick a wall you drew to angle it, angle part of it, or delete it'}
              aria-pressed={drawEditing}
            >
              {drawEditing ? '✏ Draw' : '✎ Edit'}
            </button>
          )}
          {/* ⊢ STUB — a short wall square off one you drew: tap where it goes. */}
          {framingActive && wallCount > 0 && (
            <button className={styles.traceBarBtn}
              onClick={() => {
                const st = useFloorplanLocalStore.getState()
                // Metric units start on a metric size.
                if (/^(mm|cm|m)$/.test(activeUnit) && ![100, 150, 300, 600].includes(st.stubMm)) st.setStubMm(150)
                st.setTraceStart(null)
                st.setDrawStubs(true)
              }}
              title="Put a short wall square off a wall: a door stub, a return">
              ⊢ Stub
            </button>
          )}
          {/* ▭ ROOMS — tap a room to give it its own ceiling height (a dropped
              ceiling) or a bulkhead along a wall. Walls stay at ↕. */}
          {framingActive && wallCount > 0 && (
            <button
              className={`${styles.traceBarBtn} ${drawRooms ? styles.traceBarBuild : ''}`}
              onClick={() => {
                const st = useFloorplanLocalStore.getState()
                st.setTraceStart(null)
                st.setDrawRooms(!drawRooms)
              }}
              title="Ceilings & bulkheads: tap a room to set its ceiling height or add a bulkhead"
              aria-pressed={drawRooms}
            >
              ▭ Ceilings
            </button>
          )}
          {/* ▦ SUITE — tap a space the walls close: a one-bed suite is laid
              out in it (entry, bedroom, bath, kitchen, laundry, closets, the
              patio door and balcony), and on each floor above with the same
              space. Every piece of it can be moved or deleted after. */}
          {framingActive && wallCount > 0 && (
            <button
              className={styles.traceBarBtn}
              onClick={() => useFloorplanLocalStore.getState().setDrawSuites(true)}
              title="Lay out a suite: tap a space the walls close in"
            >
              ▦ Suite
            </button>
          )}
          {/* ▱ BALCONY — tap an outside wall where it starts and where it ends. */}
          {framingActive && wallCount > 0 && (
            <button
              className={`${styles.traceBarBtn} ${drawBalcony ? styles.traceBarBuild : ''}`}
              onClick={() => {
                const st = useFloorplanLocalStore.getState()
                st.setTraceStart(null)
                st.setDrawBalcony(!drawBalcony)
              }}
              title={drawBalcony ? 'Back to drawing walls' : 'Tap an outside wall where a balcony starts, then where it ends'}
              aria-pressed={drawBalcony}
            >
              {drawBalcony ? '✏ Draw' : '▱ Balcony'}
            </button>
          )}
          </div>
          {/* FRAME IT — the button the old Draw it sheet ended on. Drawing is
              done when you say so: stop drawing, stand the walls, frame them.
              Same on a print and on a blank sheet. */}
          {framingActive && wallCount > 0 && (
            <button
              className={`${styles.traceBarBtn} ${styles.traceBarBuild}`}
              onClick={() => { cancelTracing(); setPlanView(false); standWalls() }}
              title="Stop drawing, stand the walls up and frame them"
            >
              🔨 Frame it
            </button>
          )}
          {/* No "End run" button — double-tapping the workspace ends the current
              wall run (the natural "I'm done with this line" gesture) — and no
              "✓ Done" either. It was a permanent button in the corner of the
              workspace whose only purpose was to leave the mode you were in.
              Escape does it on a desktop; on a phone, tapping the rail item you
              started from does (see selectSection in RailCascade). */}
        </div>
      )}

      {/* WET WALLS — the plan already says which rooms hold water, so it can say
          which walls want a backer. A suggestion, never a silent change: a half
          bath with no shower does not need backer on all four sides and only the
          person building it knows that. */}
      {wetSuggestions.length > 0 && !traceMode && !overlay.calibrationMode && (
        <div className={styles.offPrintToast}>
          <span>
            {wetSuggestions.length} wall{wetSuggestions.length > 1 ? 's' : ''} around the{' '}
            {wetSuggestions[0].roomName.toLowerCase()} — board {wetSuggestions[0].boardKind === 'glassmat-tile' ? 'for tile' : 'mould-resistant'}?
          </span>
          <div className={styles.btnRow}>
            <button
              className={styles.action}
              onClick={() => {
                for (const s of wetSuggestions) updateUserWall(drawing.id, s.index, { boardKind: s.boardKind })
                if (modelReady) buildModel()
              }}
            >Board them</button>
            <button className={styles.secondary} onClick={() => setWetDismissed(true)}>Not now</button>
          </div>
        </div>
      )}

      {/* Off-print nudge — a wall landed outside the plan; offer a quick undo. */}
      {offPrintWarn && (
        <div className={styles.offPrintToast}>
          <span className={styles.stepText}>Traced off the plan</span>
          <span className={styles.stepHint}>That wall landed outside the floor plan. Keep it?</span>
          <div className={styles.btnRow}>
            <button className={styles.secondary} onClick={() => setOffPrintWarn(false)}>Keep it</button>
            <button className={styles.action} onClick={() => { undoAction(); setOffPrintWarn(false) }}>Undo</button>
          </div>
        </div>
      )}

      {/* Plumb nudge — an upper-floor wall landed near but not over the one
          below. The app flags the drift (floors stack); the user decides. */}
      {plumbNudge && !offPrintWarn && (
        <div className={styles.offPrintToast}>
          <span className={styles.stepText}>Off the floor below</span>
          <span className={styles.stepHint}>
            This wall's about {formatLengthFromMm(plumbNudge.offMm, activeUnit)} off the one under it. Line it up?
          </span>
          <div className={styles.btnRow}>
            <button
              className={styles.action}
              onClick={() => {
                updateUserWall(plumbNudge.drawingId, plumbNudge.userIndex, plumbNudge.target)
                if (modelReady) buildModel()
                setPlumbNudge(null)
              }}
            >
              Line it up
            </button>
            <button className={styles.secondary} onClick={() => setPlumbNudge(null)}>Keep it</button>
          </div>
        </div>
      )}

      {/* LEFT drawer — the Build workflow: calibrate → lay floor → trace walls,
          discipline tabs, the type picker, level/band selectors, and the
          selected-wall / selected-run editors. Retracts to just its tab. */}
      <EdgeDrawer
        side="left"
        inRail
        title="Build"
        tabLabel="Build"
        tabIcon="✏"
        /* Hard invariant: the drawer can NEVER be open while actively tracing —
           even if some state briefly sets buildDrawerOpen, the workspace stays
           clear and the slim trace bar is the interface. */
        open={buildDrawerOpen && !tracingActive}
        onToggle={() => setDrawerOpen('build', !buildDrawerOpen)}
        /* Click-through is the NARROW FALLBACK, not the default. During active
           tracing the drawer already RETRACTS (see the tracingActive effect), so
           there's nothing overlapping to tap through — retract-on-action is the
           primary mobile model. The one context where the drawer must stay open
           OVER the plan while you tap it is calibration (the step card guides you
           while you place the two scale points), so click-through is limited to
           that. Avoids the tap-ambiguity that broad click-through caused. */
        clickThrough={overlay.calibrationMode}
      >

        {/* Drawing switcher — only shown when multiple drawings */}
        {drawings.length > 1 && !overlay.calibrationMode && !traceMode && (
          <div className={styles.row}>
            <select
              className={styles.select}
              value={drawing.id}
              onChange={(e) => setOverlayDrawing(e.target.value)}
            >
              {drawings.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
        )}

        {/* Compact plan controls: dismiss the print, or pin it at ground while
            you work an upper floor. Hidden during calibration (it owns the plan). */}
        {drawing.status === 'ready' && !overlay.calibrationMode && (
          <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
            <button
              className={overlay.visible ? styles.secondary : styles.action}
              style={{ fontSize: 11, padding: '2px 8px' }}
              onClick={() => updateOverlay({ visible: !overlay.visible }, false)}
              title="Show or hide the floor-plan image"
            >
              {overlay.visible ? '🙈 Hide plan' : '👁 Show plan'}
            </button>
            {/* Offered whenever the print is actually lifted off the ground —
                by an upper storey OR by a roof/ceiling trace, which raises it to
                the wall top even on the ground floor. Gating on `activeLevel > 0`
                alone meant that at ground the plan could float a wall-height up
                with no control on screen to bring it back. */}
            {(activeLevel > 0 || activeTraceLayer === 'roof') && (
              <button
                className={overlay.printAtGround ? styles.action : styles.secondary}
                style={{ fontSize: 11, padding: '2px 8px' }}
                onClick={() => updateOverlay({ printAtGround: !overlay.printAtGround }, false)}
                title="Keep the plan image at ground level while you trace above it"
              >
                {overlay.printAtGround ? '⬇ Plan at ground' : '⬆ Plan follows floor'}
              </button>
            )}
          </div>
        )}

        {/* ── STAND THEM UP — the one action the whole intake leads to ──
              The app reads walls off your print and then had nowhere to say
              "build it". The only door was the G.C. bubble's "Stand them up",
              which appears when the assistant decides to speak and dismisses
              itself fifteen seconds later; the drawer's own "Show it built"
              belongs to the demo presets and never sees a scanned plan. So the
              reliable end of the workflow depended on catching a bubble.
              It is the first thing in the drawer while it is the next thing to
              do, and it leaves once the model is standing — a step, not a
              permanent control.
              Same order as the preset path: hang the openings, frame around
              them, then run the shell again for the roof. Framing an empty
              shell first gives walls with holes and sticks across them. */}
        {showSteps && drawing.status === 'ready' && !overlay.calibrationMode && !traceMode
          && !modelReady && wallCount > 0 && (
          <div className={styles.step}>
            <span className={styles.stepLabel}>Ready to build</span>
            <span className={styles.stepHint}>
              {wallCount} wall{wallCount === 1 ? '' : 's'} on the plan. Stand them up and frame them.
            </span>
            <div className={styles.btnRow}>
              <button
                className={styles.action}
                onClick={() => standWalls()}
                title="Frame every wall, hang the openings and put the shell on"
              >
                Stand them up
              </button>
            </div>
          </div>
        )}

        {/* ── Discipline layer tabs (hidden while actively tracing, but shown
              again when paused so you can switch trades mid-flow). ── */}
        {showSteps && drawing.status === 'ready' && !overlay.calibrationMode && (!traceMode || tracePaused) && (
          <div className={styles.layerTabs}>
            {TRACE_LAYERS.map((l) => (
              <button
                key={l.key}
                className={activeTraceLayer === l.key ? styles.layerTabActive : styles.layerTab}
                style={activeTraceLayer === l.key ? { borderColor: l.color, color: l.color } : undefined}
                // The SAME gate as the Layers panel — this is the other way to
                // arm a trade layer, and a paywall with a second door is not a
                // paywall. Structure stays free here too.
                // A trade goes to the bar along the bottom, so Build shuts and
                // the model is in view for every step (the MEP bar, MepSteps).
                onClick={() => (
                  PRO_TRACE_LAYERS.has(l.key)
                    ? requirePro(`${l.label} layers`, () => { setActiveTraceLayer(l.key); closeAllPanels(); setDrawerOpen('build', false) })
                    : (() => { setActiveTraceLayer(l.key); closeAllPanels() })()
                )}
              >
                {l.label}
                {PRO_TRACE_LAYERS.has(l.key) && !isPro && <span className={styles.layerTabPro}>PRO</span>}
              </button>
            ))}
          </div>
        )}


        {/* Trade layers (plumbing/electrical): trace runs as coloured lines. */}
        {showSteps && tradeActive && drawing.status === 'ready' && !pickerOpen && (
          traceMode ? (
            tracePaused ? (
              <div className={styles.step}>
                <span className={styles.stepLabel}>Paused</span>
                <span className={styles.stepHint}>Orbit/pan to line up the best route — or switch trades above — then resume. Your run is kept.</span>
                <div className={styles.btnRow}>
                  <button className={styles.action} onClick={() => setTracePaused(false)}>Resume</button>
                  <button className={styles.cancel} onClick={cancelTracing}>Done</button>
                </div>
              </div>
            ) : (
            <div className={styles.step}>
              <span className={styles.stepLabel}>Tracing {layerLabel}</span>
              <button
                className={styles.secondary}
                style={{ alignSelf: 'flex-start', fontSize: 11, padding: '2px 8px', display: 'flex', alignItems: 'center', gap: 6 }}
                onClick={openPicker}
                title="Change type"
              >
                <span style={{ width: 10, height: 10, borderRadius: 5, background: LAYER_COLORS[activeTraceLayer], border: '1px solid rgba(255,255,255,0.4)' }} />
                {tradeIndicator}
              </button>
              <span className={styles.stepHint}>{LAYER_TRACE_HINT[activeTraceLayer]}</span>
              {/* The standard click model, always explained while tracing. */}
              <span className={styles.stepHint} style={{ opacity: 0.85 }}>
                👆 <b>Tap</b> to place a point · <b>drag</b> to look around · <b>double-tap</b> to finish
              </span>
              {floorsActive && (
                <>
                  <span className={styles.stepHint}>Level — which storey this floor sits on</span>
                  <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                    {levelOptions.map((lv) => (
                      <button key={lv.value} className={activeLevel === lv.value ? styles.action : styles.secondary} onClick={() => setActiveLevel(lv.value)}>{lv.label}</button>
                    ))}
                  </div>
                  {/* Upper floor defaults to Typical (the storey below stacked
                      straight up); Custom starts it blank. */}
                  {upperFloorControl}
                </>
              )}
              {!areaActive && (
                <>
                  <span className={styles.stepHint}>Run in</span>
                  <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                    {(['under-floor', 'in-wall', 'ceiling'] as const).map((band) => (
                      <button key={band} className={traceBand === band ? styles.action : styles.secondary} onClick={() => setTraceBand(band)}>
                        {band === 'under-floor' ? 'Under-floor' : band === 'in-wall' ? 'In-wall' : 'Overhead'}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <div className={styles.btnRow}>
                {activeTraceLayer === 'electrical' && <button className={styles.secondary} onClick={openPanelBoard}>Panel</button>}
                {/* No "End run" (double-tap ends a run) and no "Build 3D": the 3D
                    shows the walls you trace as you trace them. */}
                <button className={styles.cancel} onClick={cancelTracing}>Done</button>
              </div>
            </div>
            )
          ) : isMepTrade ? (
            // The MEP standard: the same three steps for every trade, on the
            // bar along the bottom (MepSteps), not in here over the model.
            <div className={styles.step}>
              <span className={styles.stepLabel}>{layerLabel}</span>
              <span className={styles.stepHint}>The steps are on the bar along the bottom, with the model in view.</span>
              <div className={styles.btnRow}>
                <button className={styles.action} onClick={() => setDrawerOpen('build', false)}>Show the steps</button>
              </div>
            </div>
          ) : (
            <div className={styles.step}>
              <span className={styles.stepLabel}>{layerLabel}</span>
              {floorsActive ? (
                <span className={styles.stepText}>Pull a floor — tap opposite corners to lay joists</span>
              ) : roofActive ? (
                <span className={styles.stepText}>Pull a roof — tap opposite corners for a gable</span>
              ) : (
                <span className={styles.stepText}>Trace {layerLabel.toLowerCase()} runs</span>
              )}
              <span className={styles.stepHint}>{tradeIndicator}</span>
              {/* THE GESTURE NAMED ABOVE HAS TO BE ONE TAP AWAY.
                  The line above says "Pull a floor — tap opposite corners", and
                  it said that while nothing was armed: the overlay's tap handler
                  returns immediately unless `traceMode` is on, so the taps
                  it asks for landed on nothing. The only way in was "Choose type
                  →" and then "Start Tracing →" inside the picker — a button that
                  reads like an optional settings detour, two taps behind the
                  instruction. Pick a preset, open Floors, do exactly what the
                  panel says, and the app is dead in your hands.
                  So the instruction is now also the way to begin. `confirmWallType`
                  is the same action the picker's "Start Tracing →" runs, calibration
                  gate and all; "Choose type" still opens the picker for anyone who
                  wants to change joist, level or size first. */}
              <div className={styles.btnRow}>
                <button className={styles.action} onClick={confirmWallType}>
                  {floorsActive ? 'Pull a floor →' : roofActive ? 'Pull a roof →' : `Trace ${layerLabel.toLowerCase()} →`}
                </button>
                <button className={styles.secondary} onClick={openPicker}>Choose type</button>
              </div>
            </div>
          )
        )}

        {/* ── THE DRAWING'S OWN STEPS — not the framing trade's ──
         * Reading the sheet, and setting its scale, belong to the DRAWING. They
         * used to sit inside `showSteps && framingActive`, so the Scale step
         * only existed while the Framing layer happened to be selected — and a
         * fresh import lands on Floors. The one step every measurement in the
         * app depends on was therefore unreachable from the drawer on the exact
         * path a new user takes, which is why the scale went unquestioned.
         * Not gated on `showSteps` either: that now stands down during
         * calibration so the trade steps get out of the way, and gating these
         * on it would take the calibration prompts with them.
         */}
        {/* ── Step 0: analysing ── */}
        {isAnalysing && (
          <div className={styles.hint}>
            <span className={styles.spin}>⟳</span> Reading your drawing…
          </div>
        )}

        {/* ── Step 0b: pending (shouldn't linger — auto-analyse on upload) ── */}
        {isPending && !isAnalysing && (
          <div className={styles.hint}>
            <button className={styles.action} onClick={() => processDrawing(drawing.id)}>
              Analyse drawing
            </button>
          </div>
        )}

        {/* ── Calibrate ──
         * KEPT, and deliberately: the step counter went with the wizard, but the
         * prompt itself is not tour narration. On a real upload nothing can be
         * measured until the scale is set, and this is the only way into
         * calibration from the drawer (Settings → Recalibrate is the other one,
         * and nobody finds it first). Presets carry their own scale, so this
         * never fires on the path the wizard was cluttering.
         */}
        {!isAnalysing && !isPending && !calibrationCleared && !overlay.calibrationMode && !traceMode && (
          <div className={styles.step}>
            <span className={styles.stepLabel}>Scale</span>
            <span className={styles.stepText}>Set the scale</span>
            <span className={styles.stepHint}>Tap two points on a dimension you know the length of</span>
            <button className={styles.action} onClick={startCalibration}>
              Set scale →
            </button>
          </div>
        )}

        {/* ── Active calibration ── */}
        {overlay.calibrationMode && (
          <div className={styles.step}>
            <span className={styles.stepLabel}>Setting scale</span>
            {!calibrationA && (
              <span className={styles.stepText}>Tap point A on the print</span>
            )}
            {calibrationA && !calibrationB && (
              <span className={styles.stepText}>Now tap point B</span>
            )}
            {calibrationA && calibrationB && (
              <>
                <span className={styles.stepText}>{estimateTrusted ? 'Confirm the distance' : 'Type the distance from A to B'}</span>
                {estimateTrusted && (
                  <span className={styles.stepHint}>
                    The print's scale gives ~{formatLengthFromMm(estimateMm, activeUnit)}. Confirm, or type the real distance.
                  </span>
                )}
                <div className={styles.calibRow}>
                  <input
                    className={styles.numInput}
                    type="number"
                    min="0.001"
                    step="any"
                    placeholder={`distance in ${activeUnit}`}
                    value={distanceInput}
                    autoFocus
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setDistanceInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') finalizeCalibration() }}
                  />
                  <span className={styles.unitLabel}>{activeUnit}</span>
                  <button className={styles.action} onClick={finalizeCalibration} disabled={!distanceInput.trim()}>
                    Apply
                  </button>
                </div>
                {calibError
                  ? <span className={styles.warnText} role="alert">{calibError}</span>
                  : <span className={styles.stepHint}>Wrong spot? Tap the print to start again.</span>}
                <span className={styles.stepHint}>Change units in Settings → Units &amp; calibration</span>
              </>
            )}
            {/* Only before any point is down. Once A and B are in, this sat right
                under Apply, and a finger that missed Apply went straight to
                tracing on the old guessed scale: huge walls. And only for a
                guessed scale a sheet can actually have, never on a redo: there
                the scale on the drawing is the one being redone. */}
            {pendingTrace && !calibrationA && detectedScaleSane && drawing.scaleConfidence !== 'parsed' && (
              <button className={styles.secondary} onClick={beginTracing}>
                Skip — keep detected scale
              </button>
            )}
            <button className={styles.cancel} onClick={cancelCalibration}>Cancel</button>
          </div>
        )}


        {showSteps && framingActive && (
        <>
        {/* THE "STEP 2 OF 3 / STEP 3 OF 3" WIZARD USED TO LIVE HERE. IT IS GONE.
         *
         * It was written when the Build drawer was a linear three-step wizard —
         * set the scale, lay the floor, trace the walls — and it never got taken
         * out when the rail replaced that with sections you pick in any order.
         * So selecting Framing answered with "Step 2 of 3: Lay the floor", which
         * is the drawer arguing with the section you just chose.
         *
         * Nothing is lost by removing it. The rail already names the gesture for
         * whichever section is live ("Pull a floor — tap opposite corners",
         * "Trace framing runs"), Choose type is right underneath it, and the
         * traced-wall count now reads off the trace bar where the tracing is.
         */}

        {/* ── Not drawing yet: the way in ── */}
        {!traceMode && !pickerOpen && drawing.status === 'ready' && !overlay.calibrationMode && (
          <div className={styles.step}>
            <span className={styles.stepLabel}>Walls</span>
            <span className={styles.stepText}>{userWallCount > 0 ? 'Draw more walls' : 'Draw the walls'}</span>
            <span className={styles.stepHint}>Tap one end, then the other.</span>
            <div className={styles.btnRow}>
              <button className={styles.action} onClick={drawWalls}>Draw walls →</button>
              <button className={styles.secondary} onClick={openPicker}>Choose type</button>
            </div>
          </div>
        )}

        {/* ── Roof: one tap, over the walls as they stand ── Its only way on
            used to be the step chip, which no longer names build steps. Shown
            until there is a roof; a traced roof counts. */}
        {!traceMode && !pickerOpen && (drawing?.parsedWalls.length ?? 0) > 0 && roofAreas.length === 0 && (
          <div className={styles.step}>
            <span className={styles.stepLabel}>Roof</span>
            <div className={styles.btnRow}>
              <button className={styles.action} onClick={() => { useAppStore.getState().putRoofOn() }}>Add roof</button>
            </div>
          </div>
        )}

        {/* ── Multi-family: storeys, podium, suites and the BC size check, here in
            Build where the building is, not only folded away in Settings.
            Shown on a multi-family job (Describe it sets it, or Settings). ── */}
        {!traceMode && !pickerOpen && isMultiFamily && (
          <details className={styles.step}>
            <summary className={styles.stepLabel} style={{ cursor: 'pointer', minHeight: 48, display: 'flex', alignItems: 'center' }}>
              Multi-family building
            </summary>
            <BuildingSetup />
          </details>
        )}

        {/* ── Ground: what a multi-family building stands on (wood, a concrete
            podium, steel stud suites at grade) and its parkade, picked the way
            Excavation is for a house. ── */}
        {!traceMode && !pickerOpen && isMultiFamily && (
          <details className={styles.step}>
            <summary className={styles.stepLabel} style={{ cursor: 'pointer', minHeight: 48, display: 'flex', alignItems: 'center' }}>
              Ground
            </summary>
            <GroundSetup />
          </details>
        )}

        {/* ── Excavation: what a house is dug for, and the dig in the model.
            A multi-family building has its Ground step instead (above). ── */}
        {!traceMode && !pickerOpen && !isMultiFamily && (
          <details className={styles.step}>
            <summary className={styles.stepLabel} style={{ cursor: 'pointer', minHeight: 48, display: 'flex', alignItems: 'center' }}>
              Excavation
            </summary>
            <ExcavationSetup />
          </details>
        )}

        {/* ── Ceilings & bulkheads: the wall height, dropped ceilings and
            bulkheads (steel or wood), and the ceiling joists under the roof.
            ── Balconies: their own step, not only a chip on the trace bar. ── */}
        {!traceMode && !pickerOpen && <CeilingsSection><CeilingStep /></CeilingsSection>}
        {!traceMode && !pickerOpen && <BalconiesSection />}

        {/* ── Active tracing ── */}
        {traceMode && !pickerOpen && (
          <div className={styles.step}>
            <span className={styles.stepLabel}>Tracing walls</span>
            {/* Persistent indicator — shows the active type, tap to change it. */}
            <button
              className={styles.secondary}
              style={{ alignSelf: 'flex-start', fontSize: 11, padding: '2px 8px', display: 'flex', alignItems: 'center', gap: 6 }}
              onClick={openPicker}
              title="Change wall type"
            >
              <span style={{ width: 10, height: 10, borderRadius: 5, background: LAYER_COLORS[activeTraceLayer], border: '1px solid rgba(255,255,255,0.4)' }} />
              {wallChipLabel(activeWallType, activeWallRole, wallTypeChosen, wallRoleChosen)}
            </button>
            <span className={styles.stepHint}>Level</span>
            <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
              {levelOptions.map((lv) => (
                <button key={lv.value} className={activeLevel === lv.value ? styles.action : styles.secondary} onClick={() => setActiveLevel(lv.value)}>{lv.label}</button>
              ))}
            </div>
            {/* Upper floor defaults to Typical (storey below stacked straight up,
                plumb); Custom starts it blank to trace/import its own layout. */}
            {upperFloorControl}
            {pendingWalls ? (
              <>
                <span className={styles.stepText}>
                  Keep {pendingWalls.length} wall{pendingWalls.length !== 1 ? 's' : ''}?
                </span>
                <span className={styles.stepHint}>Enter to keep · Esc to discard</span>
                <div className={styles.btnRow}>
                  <button className={styles.action} onClick={keepPendingWalls}>
                    Keep
                  </button>
                  <button className={styles.secondary} onClick={() => setPendingWalls(null)}>
                    ✕ Discard
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className={styles.stepText}>
                  {userWallCount > 0 ? `${userWallCount} wall${userWallCount !== 1 ? 's' : ''} traced` : 'Trace the walls on the print'}
                </span>
                <span className={styles.stepHint}>
                  {traceStyle === 'line'
                    ? traceStart
                      ? 'Tap the next corner — walls chain automatically. Esc ends the run.'
                      : 'Tap a wall corner to start, then tap the next corner'
                    : 'Draw a stroke along each wall — corners in the stroke become connected walls'}
                </span>
                {hasTrace && !onDrawnSheet && (
                  <span className={styles.stepHint} style={{ color: LAYER_COLORS[activeTraceLayer] }}>
                    ✨ Traced one? Tap <strong>Find the rest</strong> and it’ll pick up the matching walls across the print.
                  </span>
                )}
                <div className={styles.btnRow}>
                  <button
                    className={traceStyle === 'line' ? styles.action : styles.secondary}
                    onClick={() => setTraceStyle('line')}
                    title="Tap corner to corner with a stretchy guide line"
                  >
                    Line
                  </button>
                  <button
                    className={traceStyle === 'freehand' ? styles.action : styles.secondary}
                    onClick={() => setTraceStyle('freehand')}
                    title="Draw freehand along each wall"
                  >
                    Freehand
                  </button>
                  {canUndo && userWallCount > 0 && (
                    <button className={styles.secondary} onClick={undoAction} title="Undo last wall (Ctrl+Z)">
                      Undo
                    </button>
                  )}
                </div>
                <div className={styles.btnRow}>
                  {hasTrace && !onDrawnSheet && (
                    <button className={styles.action} onClick={handleSmartRefine} disabled={seedProcessing}>
                      {seedProcessing ? 'Finding…' : '✨ Find the rest'}
                    </button>
                  )}
                  <button className={styles.secondary} onClick={() => { clearTracingForDrawing(drawing.id); cancelTracing() }}>
                    Clear
                  </button>
                  <button className={styles.cancel} onClick={cancelTracing}>Done</button>
                </div>
              </>
            )}
          </div>
        )}

        </>
        )}

        {/* ── Pre-trace type picker (layer-aware; before tracing or reopened) ── */}
        {showSteps && pickerOpen && !overlay.calibrationMode && (
          <div className={styles.step}>
            <div className={styles.propHeader}>
              <span className={styles.stepLabel}>{layerLabel} type</span>
              <button className={styles.cardClose} onClick={() => closeAllPanels()} aria-label="Close">✕</button>
            </div>
            {/* Primary action FIRST so it's always visible on a phone — the long
                options below can scroll, but "Start tracing" never hides. */}
            <div className={styles.btnRow}>
              <button className={styles.action} onClick={confirmWallType}>
                {traceMode ? 'Apply' : 'Start Tracing →'}
              </button>
              <button className={styles.secondary} onClick={() => closeAllPanels()}>Cancel</button>
            </div>
            {framingActive && (
              <>
                {FRAMING_GROUPS.map((g) => (
                  <div key={g.label}>
                    <span className={styles.stepHint}>{g.label}</span>
                    <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                      {g.types.map((ft) => (
                        <button key={ft.key} className={activeWallType === ft.key ? styles.action : styles.secondary} onClick={() => pickFraming(ft.key)}>{ft.label}</button>
                      ))}
                    </div>
                  </div>
                ))}
                <span className={styles.stepHint}>Role</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {WALL_ROLES.map((r) => (
                    <button key={r.key} className={activeWallRole === r.key ? styles.action : styles.secondary} onClick={() => setActiveWallRole(r.key)}>{r.label}</button>
                  ))}
                </div>
              </>
            )}
            {activeTraceLayer === 'plumbing' && (
              <>
                <span className={styles.stepHint}>Element</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {PLUMBING_PICKER.element.map((e) => (
                    <button key={e} className={plumbElement === e ? styles.action : styles.secondary} onClick={() => setPlumb({ plumbElement: e })}>{e}</button>
                  ))}
                </div>
                {plumbElement === 'Supply Line' && (
                  <>
                    <span className={styles.stepHint}>Temperature</span>
                    <div className={styles.btnRow}>
                      <button className={plumbTemp === 'cold' ? styles.action : styles.secondary} onClick={() => setPlumb({ plumbTemp: 'cold' })}>Cold</button>
                      <button className={plumbTemp === 'hot' ? styles.action : styles.secondary} onClick={() => setPlumb({ plumbTemp: 'hot' })}>Hot</button>
                    </div>
                  </>
                )}
                <span className={styles.stepHint}>Size</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {PLUMBING_PICKER.size.map((s) => (
                    <button key={s} className={plumbSize === s ? styles.action : styles.secondary} onClick={() => setPlumb({ plumbSize: s })}>{s}</button>
                  ))}
                </div>
                <span className={styles.stepHint}>Material</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {PLUMBING_PICKER.material.map((m) => (
                    <button key={m} className={plumbMaterial === m ? styles.action : styles.secondary} onClick={() => setPlumb({ plumbMaterial: m })}>{m}</button>
                  ))}
                </div>
              </>
            )}
            {activeTraceLayer === 'electrical' && (
              <>
                <span className={styles.stepHint}>Element</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {ELECTRICAL_PICKER.element.map((e) => (
                    <button key={e} className={elecElement === e ? styles.action : styles.secondary} onClick={() => setElec({ elecElement: e })}>{e}</button>
                  ))}
                </div>
                <span className={styles.stepHint}>Amperage</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {ELECTRICAL_PICKER.size.map((s) => (
                    <button key={s} className={elecAmp === s ? styles.action : styles.secondary} onClick={() => setElec({ elecAmp: s })}>{s}</button>
                  ))}
                </div>
                <span className={styles.stepHint}>Wire</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {ELECTRICAL_PICKER.material.map((m) => (
                    <button key={m} className={elecWire === m ? styles.action : styles.secondary} onClick={() => setElec({ elecWire: m })}>{m}</button>
                  ))}
                </div>
                {elecElement !== 'Low Voltage' && (
                  <>
                    <span className={styles.stepHint}>Wire role</span>
                    <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                      {ELECTRICAL_PICKER.role.map((r) => (
                        <button key={r} className={elecRole === r ? styles.action : styles.secondary} onClick={() => setElec({ elecRole: r })}>{r}</button>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
            {activeTraceLayer === 'hvac' && (
              <>
                <span className={styles.stepHint}>Element</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {HVAC_PICKER.element.map((e) => (
                    <button key={e} className={hvacElement === e ? styles.action : styles.secondary} onClick={() => setHvac({ hvacElement: e })}>{e}</button>
                  ))}
                </div>
                <span className={styles.stepHint}>Size</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {HVAC_PICKER.size.map((s) => (
                    <button key={s} className={hvacSize === s ? styles.action : styles.secondary} onClick={() => setHvac({ hvacSize: s })}>{s}</button>
                  ))}
                </div>
                <span className={styles.stepHint}>Material</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {HVAC_PICKER.material.map((m) => (
                    <button key={m} className={hvacMaterial === m ? styles.action : styles.secondary} onClick={() => setHvac({ hvacMaterial: m })}>{m}</button>
                  ))}
                </div>
              </>
            )}
            {/* Where the run sits — pick it UP FRONT (also adjustable mid-trace).
                Drives the run's 3D elevation + auto-risers between bands. */}
            {(activeTraceLayer === 'plumbing' || activeTraceLayer === 'electrical' || activeTraceLayer === 'hvac') && (
              <>
                <span className={styles.stepHint}>Run in</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {(['under-floor', 'in-wall', 'ceiling'] as const).map((band) => (
                    <button key={band} className={traceBand === band ? styles.action : styles.secondary} onClick={() => setTraceBand(band)}>
                      {band === 'under-floor' ? 'Under-floor' : band === 'in-wall' ? 'In-wall' : 'Overhead'}
                    </button>
                  ))}
                </div>
              </>
            )}
            {activeTraceLayer === 'floors' && (
              <>
                <span className={styles.stepHint}>Level</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {levelOptions.map((lv) => (
                    <button key={lv.value} className={activeLevel === lv.value ? styles.action : styles.secondary} onClick={() => setActiveLevel(lv.value)}>{lv.label}</button>
                  ))}
                </div>
                <span className={styles.stepHint}>Floor type</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {FLOORS_PICKER.element.map((e) => (
                    <button key={e} className={floorsElement === e ? styles.action : styles.secondary} onClick={() => setFloors({ floorsElement: e })}>{e}</button>
                  ))}
                </div>
                {floorsElement !== 'Concrete Slab' && (
                  <>
                    <span className={styles.stepHint}>On-centre spacing</span>
                    <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                      {FLOORS_PICKER.size.map((s) => (
                        <button key={s} className={floorsSize === s ? styles.action : styles.secondary} onClick={() => setFloors({ floorsSize: s })}>{s}</button>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
            {activeTraceLayer === 'roof' && (
              <>
                <span className={styles.stepHint}>Roof type</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {ROOF_PICKER.element.map((e) => (
                    <button key={e} className={roofElement === e ? styles.action : styles.secondary} onClick={() => setRoof({ roofElement: e })}>{e}</button>
                  ))}
                </div>
                <span className={styles.stepHint}>Pitch</span>
                <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                  {ROOF_PICKER.size.map((s) => (
                    <button key={s} className={roofSize === s ? styles.action : styles.secondary} onClick={() => setRoof({ roofSize: s })}>{s}</button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* ── Selected trade run (edit-on-the-fly delete) ── */}
        {selectedLine && (
          <div className={styles.step}>
            <span className={styles.stepLabel}>{LAYER_LABELS[selectedLine.trade]} run selected</span>
            <span className={styles.stepHint}>Remove this run, or tap another to select it.</span>
            <div className={styles.btnRow}>
              <button className={styles.cancel} onClick={deleteSelectedLine}>Delete run</button>
              <button className={styles.secondary} onClick={() => closeAllPanels()}>Deselect</button>
            </div>
          </div>
        )}

        {/* ── Selected floor/roof area (tap to select → delete or clone) ── */}
        {selectedArea && (!editModeActive || areaPanelOpen) && (
          <div className={styles.step}>
            <span className={styles.stepLabel}>{selectedArea.kind === 'roof' ? 'Roof' : 'Floor'} area selected</span>
            <span className={styles.stepHint}>Drag it to move; or delete / clone. Tap another to select.</span>
            {/* WHAT THIS FLOOR IS FRAMED WITH, after the fact. A described
                building lays a slab over the parkade and I-joists above; a
                floor could not be told otherwise once it was down. */}
            {selectedArea.kind === 'floor' && (() => {
              const fl = floorsAreas.find((a) => a.id === selectedArea.id)
              if (!fl) return null
              const slab = fl.elementType === 'Concrete Slab'
              return (
                <>
                  <span className={styles.stepHint}>Floor type</span>
                  <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                    {FLOORS_PICKER.element.map((e) => (
                      <button
                        key={e}
                        className={fl.elementType === e ? styles.action : styles.secondary}
                        onClick={() => updateFloorsArea(fl.id, e === 'Concrete Slab'
                          ? { elementType: e, size: '8in', material: 'Concrete' }
                          : { elementType: e, size: FLOORS_PICKER.size.includes(fl.size) ? fl.size : '16"', material: 'Wood' })}
                      >{e}</button>
                    ))}
                  </div>
                  {!slab && (
                    <>
                      <span className={styles.stepHint}>On-centre spacing</span>
                      <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                        {FLOORS_PICKER.size.map((s) => (
                          <button key={s} className={fl.size === s ? styles.action : styles.secondary} onClick={() => updateFloorsArea(fl.id, { size: s })}>{s}</button>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )
            })()}
            {selectedArea.kind === 'roof' && (() => {
              const roof = roofAreas.find((a) => a.id === selectedArea.id)
              const curIn = Math.round(((roof?.ridge?.overhangM ?? roofOverhangIn * 0.0254) / 0.0254))
              // WHAT THIS ROOF IS, after the fact, the way the floor's type and
              // spacing are. A described or auto-built roof never went through
              // the tracing picker, and over an L or T the ridge grip is gone
              // (there is no one ridge), so the pitch is set here.
              const flatRoof = !!roof && /^(flat|q-deck)/i.test(roof.elementType.trim())
              // Over wings only the types that join into one roof are offered;
              // a flat roof with its parapet came from Describe and stays as is.
              const overWings = !!roof?.shape && roof.shape.length >= 6
              const types = overWings ? ROOF_PICKER.element.filter((e) => e === 'Gable' || e === 'Hip') : ROOF_PICKER.element
              const curPitch = roof?.ridge?.pitch != null
                ? ROOF_PICKER.size.find((p) => Math.abs(pitchToRatio(p) - roof.ridge!.pitch) < 0.01)
                : roof?.size
              return (
                <>
                  {roof && !roof.parapet && (
                    <>
                      <span className={styles.stepHint}>Roof type</span>
                      <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                        {types.map((e) => (
                          <button
                            key={e}
                            className={roof.elementType === e ? styles.action : styles.secondary}
                            onClick={() => updateRoofArea(roof.id, { elementType: e })}
                          >{e}</button>
                        ))}
                      </div>
                      {!flatRoof && (
                        <>
                          <span className={styles.stepHint}>Pitch</span>
                          <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                            {ROOF_PICKER.size.map((p) => (
                              <button
                                key={p}
                                className={curPitch === p ? styles.action : styles.secondary}
                                onClick={() => setRoofPitch(roof.id, p)}
                              >{p}</button>
                            ))}
                          </div>
                        </>
                      )}
                    </>
                  )}
                  <span className={styles.stepHint}>Eave overhang</span>
                  <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                    {[0, 8, 12, 16, 24, 36].map((inch) => (
                      <button
                        key={inch}
                        className={curIn === inch ? styles.action : styles.secondary}
                        onClick={() => setRoofOverhang(selectedArea.id, inch === roofOverhangIn ? null : inch * 0.0254)}
                      >{inch}&quot;</button>
                    ))}
                  </div>
                </>
              )
            })()}
            <div className={styles.btnRow}>
              <button className={styles.cancel} onClick={deleteSelectedArea}>Delete</button>
              <button className={styles.secondary} onClick={cloneSelectedArea}>Clone</button>
              <button className={styles.secondary} onClick={() => closeAllPanels()}>Deselect</button>
            </div>
          </div>
        )}

        {/* ── Selected wall (post-build edit) ── */}
        {wallSheetOpen && selectedWallIndex != null && userWalls[selectedWallIndex] && (
          <div className={styles.step}>
            {/* A HEADER, because this sheet is now the whole drawer rather than
                one card in a stack — it has to say what it is about and offer
                the way out without hunting for Deselect at the bottom of a
                scroll. The length is the wall's identity on a plan far more
                than its index is, so it is read off the geometry and shown. */}
            <div className={styles.propHeader}>
              <span className={styles.propTitle}>
                {roleShort(userWalls[selectedWallIndex].wallRole ?? 'interior-non-bearing')} wall · {wallSheetLength}
              </span>
              <button
                className={styles.cardClose}
                onClick={() => setSelectedWallIndex(null)}
                aria-label="Close wall settings"
              >✕</button>
            </div>
            <span className={styles.stepHint}>Wall {selectedWallIndex + 1} of {userWalls.length} · {framingShort(userWalls[selectedWallIndex].framingType ?? 'wood-2x4')}</span>
            {/* WHAT THIS WALL IS MADE OF, AND WHETHER IT HOLDS ANYTHING UP.
                The two facts that decide how the wall gets framed, and until
                now the only way to set either was to choose it BEFORE tracing,
                for a whole session at once. So a wall the app read off the
                print — which never went through that picker — could not be
                told it was a 2x6, and a bearing wall read as a partition
                stayed a partition. Both are one tap now, per wall, after the
                fact, which is when you actually know.
                Rebuilds on change, because both change the geometry. */}
            <label className={styles.row}>
              <span className={styles.propLabel}>Member</span>
              <select
                className={styles.select}
                value={userWalls[selectedWallIndex].framingType ?? 'wood-2x4'}
                onChange={(e) => {
                  const framingType = e.target.value
                  // Picked by hand: it stays this size when the role changes.
                  updateUserWall(drawing.id, selectedWallIndex, {
                    framingType, sizeByHand: true,
                    ...(FRAMING_TO_WALLTYPE[framingType] ? { wallType: FRAMING_TO_WALLTYPE[framingType] } : {}),
                  })
                  if (modelReady) buildModel()
                }}
              >
                {FRAMING_GROUPS.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.types.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            {/* WHICH KIND OF WALL, AND ITS OTHER SIZES (Mitchell, 16 Dec 2026).
                The kind picks the list of sizes the wall draws from (Settings >
                Framing); every other size on that list is one tap here. */}
            {(() => {
              const w = userWalls[selectedWallIndex]
              const kind = wallKindOf(w)
              const list = sizesOf(wallSizes, kind)
              const swap = (framingType: string) => {
                updateUserWall(drawing.id, selectedWallIndex, {
                  framingType, sizeByHand: true,
                  ...(FRAMING_TO_WALLTYPE[framingType] ? { wallType: FRAMING_TO_WALLTYPE[framingType] } : {}),
                })
                if (modelReady) buildModel()
              }
              return (
                <>
                  <label className={styles.row}>
                    <span className={styles.propLabel}>Kind</span>
                    <select
                      className={styles.select}
                      value={kind}
                      onChange={(e) => {
                        const next = e.target.value as WallKind
                        const def = wallKindDef(next)
                        // Until a size is picked by hand, the size follows the kind.
                        const follow = !w.sizeByHand && !isMasonryFraming(w.framingType)
                        const framingType = follow ? defaultWallTypeForKind(next) : undefined
                        updateUserWall(drawing.id, selectedWallIndex, {
                          wallKind: next, wallRole: def.role, roleByHand: true,
                          ...(framingType ? { framingType, wallType: FRAMING_TO_WALLTYPE[framingType] } : {}),
                        })
                        if (modelReady) buildModel()
                      }}
                    >
                      {WALL_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
                    </select>
                  </label>
                  {list.length > 1 && (
                    <div className={styles.row}>
                      <span className={styles.propLabel}>Sizes</span>
                      <div className={styles.btnRow} style={{ flexWrap: 'wrap' }}>
                        {list.map((k) => (
                          <button key={k} className={w.framingType === k ? styles.action : styles.secondary} onClick={() => swap(k)}>{sizeChipText(k)}</button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )
            })()}
            {/* THE WHOLE FLOOR AT ONCE: a low-rise's ground floor in steel stud
                and the wood storeys over it is a floor-by-floor choice, not a
                wall-by-wall one. Each wall keeps its depth; concrete stays. */}
            {(() => {
              const lv = userWalls[selectedWallIndex].level ?? 0
              const fam = floorFramingFamily(userWalls, lv)
              const swap = (to: 'wood' | 'steel') => {
                if (setFloorFraming(drawing.id, lv, to) && modelReady) buildModel()
              }
              return (
                <div className={styles.row}>
                  <span className={styles.propLabel}>This floor</span>
                  <div className={styles.btnRow}>
                    <button className={fam === 'wood' ? styles.action : styles.secondary} onClick={() => swap('wood')}>All wood</button>
                    <button className={fam === 'steel' ? styles.action : styles.secondary} onClick={() => swap('steel')}>All steel</button>
                  </div>
                </div>
              )
            })()}
            <label className={styles.row}>
              <span className={styles.propLabel}>Role</span>
              <select
                className={styles.select}
                value={userWalls[selectedWallIndex].wallRole ?? 'interior-non-bearing'}
                onChange={(e) => {
                  const wallRole = e.target.value
                  const w = userWalls[selectedWallIndex]
                  // Until a size is picked by hand, the size follows the role:
                  // exterior 2x8, plumbing 2x6, the rest 2x4.
                  const follow = !w.sizeByHand && !isMasonryFraming(w.framingType)
                  const framingType = follow ? defaultWallTypeForRole(wallRole) : undefined
                  updateUserWall(drawing.id, selectedWallIndex, {
                    // A new role is a new kind too, read off the role.
                    wallRole, roleByHand: true, wallKind: undefined,
                    ...(framingType ? { framingType, wallType: FRAMING_TO_WALLTYPE[framingType] } : {}),
                  })
                  if (modelReady) buildModel()
                }}
              >
                {WALL_ROLES.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
            </label>
            {!isMasonryFraming(userWalls[selectedWallIndex].framingType) && (
              <label className={styles.row}>
                <span className={styles.propLabel}>Spacing</span>
                <select
                  className={styles.select}
                  value={String(userWalls[selectedWallIndex].studSpacingIn ?? '')}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    updateUserWall(drawing.id, selectedWallIndex, { studSpacingIn: v || undefined })
                    if (modelReady) buildModel()
                  }}
                >
                  <option value="">Job spacing ({jobSpacingIn}" OC)</option>
                  {STUD_SPACINGS_IN.map((n) => <option key={n} value={n}>{n}" OC</option>)}
                </select>
              </label>
            )}
            {/* STUD PACKS — built-up studs under a point load: where a beam,
                girder or post above bears on this wall. A 3-pack or a 5-pack is
                what gets built. Placed by distance from the wall's start, the
                way it would be laid out with a tape, and framed solid in 3D. */}
            {(() => {
              const w = userWalls[selectedWallIndex]
              const lenMm = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) * (drawing.scaleMmPerPx ?? DEFAULT_SCALE_MM_PER_PX)
              const packs = w.studPacks ?? []
              const save = (next: typeof packs) => { updateUserWall(drawing.id, selectedWallIndex, { studPacks: next }); if (modelReady) buildModel() }
              const setAt = (i: number, raw: string) => {
                const v = Number.parseFloat(raw)
                if (!Number.isFinite(v) || lenMm <= 0) return
                const atFrac = Math.max(0, Math.min(1, convertLength(v, activeUnit, 'mm') / lenMm))
                save(packs.map((p, j) => (j === i ? { ...p, atFrac } : p)))
              }
              return (
                <div className={styles.packList}>
                  <span className={styles.propLabel}>Stud packs</span>
                  {packs.map((p, i) => (
                    <div key={i} className={styles.packRow}>
                      <input
                        key={`${i}-${p.atFrac}`}
                        className={styles.numInput}
                        type="number"
                        min="0"
                        step="any"
                        aria-label={`Pack ${i + 1} distance from wall start, ${activeUnit}`}
                        defaultValue={convertLength(p.atFrac * lenMm, 'mm', activeUnit).toFixed(unitPrecision(activeUnit))}
                        onBlur={(e) => setAt(i, e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                      />
                      <span className={styles.unitLabel}>{activeUnit}</span>
                      <select
                        className={styles.select}
                        aria-label={`Pack ${i + 1} stud count`}
                        value={p.studs}
                        onChange={(e) => save(packs.map((q, j) => (j === i ? { ...q, studs: Number(e.target.value) } : q)))}
                      >
                        {/* An end post runs bigger than a pack under a beam: up to
                            14 studs low in a mid-rise (services/shearWallEnds). */}
                        {(p.end ? [2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20] : [2, 3, 4, 5, 6, 7]).map((n) => <option key={n} value={n}>{p.end ? `${n}-stud end post` : `${n}-pack`}</option>)}
                      </select>
                      <button className={styles.secondary} onClick={() => save(packs.filter((_, j) => j !== i))} aria-label={`Remove pack ${i + 1}`}>Remove</button>
                      {/* What it carries, when the carry-down put it there. */}
                      {p.load && <span className={styles.propLabel}>Carries: {p.load}</span>}
                    </div>
                  ))}
                  <button className={styles.secondary} onClick={() => save([...packs, { atFrac: 0.5, studs: 3 }])}>
                    + Add a pack
                  </button>
                  {/* POINT LOADS, ALL THE WAY DOWN: a pack in the wall under every
                      beam end, post and pack, storey by storey, to the foundation.
                      Building-wide, one undo; it replaces only the packs it put in. */}
                  <button className={styles.secondary} onClick={() => { carryPointLoads(drawing.id); if (modelReady) buildModel() }}>
                    Carry point loads down to the foundation
                  </button>
                  {/* UNDER THE SILL PLATE — what every wood wall standing on
                      concrete is set on. Building-wide (services/sillSeal). */}
                  <label className={styles.row}>
                    <span className={styles.propLabel}>Under the sill plate</span>
                    <select
                      className={styles.select}
                      aria-label="Under the sill plate"
                      value={drawing.sillSeal ?? 'gasket'}
                      onChange={(e) => { setSillSeal(drawing.id, e.target.value as 'gasket' | 'poly' | 'none'); if (modelReady) buildModel() }}
                    >
                      {SILL_SEAL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                  {/* SHEAR WALL ENDS — the end posts at every corner and at both
                      ends of every corridor and party wall, round a tie-down rod
                      or a holdown. Building-wide, like the carry-down above. */}
                  <label className={styles.row}>
                    <span className={styles.propLabel}>Shear wall ends</span>
                    <select
                      className={styles.select}
                      aria-label="Shear wall ends"
                      value={drawing.shearTies ?? 'none'}
                      onChange={(e) => { setShearTies(drawing.id, e.target.value as 'rods' | 'holdowns' | 'none'); if (modelReady) buildModel() }}
                    >
                      {SHEAR_TIES_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                  {pointLoadNotes.length > 0 && (
                    <span className={styles.propLabel}>
                      {pointLoadNotes.length === 1 ? '1 load needs a look:' : `${pointLoadNotes.length} loads need a look:`}{' '}
                      {pointLoadNotes.slice(0, 3).join(' ')}{pointLoadNotes.length > 3 ? ` And ${pointLoadNotes.length - 3} more.` : ''}
                    </span>
                  )}
                </div>
              )
            })()}
            {/* SPAN — how many storeys this wall runs through.
                A stairwell wall, a two-storey foyer, a vaulted wall or a shaft
                does not stop at the next floor, because there is no floor there
                to stop on. Those are BALLOON framed: continuous studs the whole
                way, not two platform walls stacked with a top plate and a rim
                band through the middle of the opening. Setting the span gives
                exactly that, since the framing builder puts plates only at the
                true top and bottom.

                A control rather than a guess: a wall beside a stairwell MIGHT be
                full height, and guessing wrong frames the building wrong without
                saying so. */}
            <div className={styles.stairRow}>
              <span className={styles.propLabel}>Spans</span>
              {[1, 2, 3].map((n) => {
                const on = (userWalls[selectedWallIndex].spanLevels ?? 1) === n
                return (
                  <button
                    key={n}
                    className={on ? styles.action : styles.secondary}
                    onClick={() => { updateUserWall(drawing.id, selectedWallIndex, { spanLevels: n }); if (modelReady) buildModel() }}
                    title={n === 1 ? 'One storey (platform framed)' : `${n} storeys, continuous studs (balloon framed)`}
                  >
                    {n === 1 ? '1 storey' : `${n} storeys`}
                  </button>
                )
              })}
            </div>
            {/* BOARD for THIS wall. The wall behind a tub wants a tile backer,
                the garage side of a separation wall wants Type X, and the bedroom
                next to both is fine with gypsum — one building-wide setting
                cannot say that. "Default" hands the wall back to the global. */}
            <label className={styles.row}>
              <span className={styles.propLabel}>Board</span>
              <select
                className={styles.select}
                value={userWalls[selectedWallIndex].boardKind ?? ''}
                onChange={(e) => { updateUserWall(drawing.id, selectedWallIndex, { boardKind: e.target.value || undefined }); if (modelReady) buildModel() }}
              >
                <option value="">Default (building)</option>
                <option value="gypsum-half">Gypsum 1/2"</option>
                <option value="gypsum-type-x">Gypsum 5/8" Type X</option>
                <option value="mold-resistant">Mould-resistant</option>
                <option value="cement-board">Cement board</option>
                <option value="glassmat-tile">Glass-mat tile backer</option>
                <option value="foam-waterproof">Waterproof foam (KERDI)</option>
              </select>
            </label>
            <label className={styles.row}>
              <span className={styles.propLabel}>Interior</span>
              <select
                className={styles.select}
                value={userWalls[selectedWallIndex].interiorMaterial ?? 'drywall'}
                onChange={(e) => { updateUserWall(drawing.id, selectedWallIndex, { interiorMaterial: e.target.value }); if (modelReady) buildModel() }}
              >
                {INTERIOR_FINISHES.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
            </label>
            {/* THE OUTSIDE FINISH, this wall's own: brick on the ground floor and
                siding above is a wall-by-wall (or floor-by-floor) choice. It is
                the real cladding, with its cavity, ledge, trim and flashing, and
                the solid wall's face colour follows it. */}
            <label className={styles.row}>
              <span className={styles.propLabel}>Exterior</span>
              <select
                className={styles.select}
                value={userWalls[selectedWallIndex].cladding ?? ''}
                onChange={(e) => {
                  const kind = e.target.value as CladdingKind | ''
                  const face = kind ? CLADDING_FACE[kind] : undefined
                  updateUserWall(drawing.id, selectedWallIndex, { cladding: kind || undefined, ...(face ? { exteriorMaterial: face } : {}) })
                  if (kind && kind !== 'none') useUISettingsStore.setState({ claddingVisible: true })
                  if (modelReady) buildModel()
                }}
              >
                <option value="">Same as the building</option>
                {CLADDING_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            {userWalls[selectedWallIndex].cladding && (
              <div className={styles.row}>
                <span className={styles.propLabel}>This floor</span>
                <div className={styles.btnRow}>
                  <button className={styles.secondary} onClick={() => {
                    const lv = userWalls[selectedWallIndex].level ?? 0
                    if (setFloorCladding(drawing.id, lv, userWalls[selectedWallIndex].cladding!) && modelReady) buildModel()
                  }}>Same outside finish on every outside wall</button>
                </div>
              </div>
            )}
            {/* TRIM — point at the bit you want gone. Arms one tap: the piece of
                wall between its nearest junctions (or between the tap and the
                nearer free end) is removed. The auto "runs past the corner"
                prompt only fires when the app notices; this is the manual one. */}
            <label className={styles.row}>
              <span className={styles.propLabel}>Trim</span>
              <button
                className={wallTrimArmed ? styles.action : styles.secondary}
                onClick={() => setWallTrimArmed(!wallTrimArmed)}
                title="Then tap the part of the wall you want removed"
              >
                {wallTrimArmed ? 'Tap the part to remove' : 'Trim a piece'}
              </button>
            </label>
            <label className={styles.row}>
              <span className={styles.propLabel}>See-through</span>
              <button
                className={userWalls[selectedWallIndex].transparent ? styles.action : styles.secondary}
                onClick={() => updateUserWall(drawing.id, selectedWallIndex, { transparent: !userWalls[selectedWallIndex].transparent })}
              >
                {userWalls[selectedWallIndex].transparent ? 'X-ray: on' : 'X-ray: off'}
              </button>
            </label>

            {/* Precise move — nudge the wall by an exact step, or drag it / its
                endpoints right on the print (yellow handles). */}
            <span className={styles.stepHint}>Move · step {nudgeStep} {activeUnit}</span>
            <div className={styles.btnRow}>
              {[1, 6, 12].map((s) => (
                <button
                  key={s}
                  className={nudgeStep === s ? styles.action : styles.secondary}
                  onClick={() => setNudgeStep(s)}
                >{s} {activeUnit}</button>
              ))}
            </div>
            <div className={styles.nudgeGrid}>
              <button className={styles.secondary} style={{ gridArea: 'up' }} onClick={() => nudgeWall(0, -1)} aria-label="Move up">↑</button>
              <button className={styles.secondary} style={{ gridArea: 'left' }} onClick={() => nudgeWall(-1, 0)} aria-label="Move left">←</button>
              <button className={styles.secondary} style={{ gridArea: 'right' }} onClick={() => nudgeWall(1, 0)} aria-label="Move right">→</button>
              <button className={styles.secondary} style={{ gridArea: 'down' }} onClick={() => nudgeWall(0, 1)} aria-label="Move down">↓</button>
            </div>

            <div className={styles.btnRow}>
              <button className={styles.action} onClick={deleteSelectedWall}>Delete wall</button>
              <button
                className={wallDetailExplode ? styles.action : styles.secondary}
                onClick={() => setWallDetailExplode(!wallDetailExplode)}
                title="Spread this wall's framing apart to see studs, plates and layers"
              >
                {wallDetailExplode ? 'Collapse' : 'Explode framing'}
              </button>
              <button className={styles.secondary} onClick={() => setSelectedWallIndex(null)}>Deselect</button>
            </div>
          </div>
        )}

        {/* FINISHES — what the building is made of, in the drawer where the
            building gets made. Sheathing, barrier, cladding and board used to sit
            in Settings next to the grid colour, which meant leaving the thing you
            were doing to decide about the thing you were doing. Last in the
            drawer because it is the last stage of the work. */}
        {/* Not under a trade: finishes are not MEP, and they made the trade
            view a long scroll. */}
        {showSteps && drawing.status === 'ready' && !overlay.calibrationMode && !traceMode && !isMepTrade && (
          <div className={styles.step}>
            <span className={styles.stepLabel}>Finishes</span>
            <FinishesPanel />
          </div>
        )}
      </EdgeDrawer>

      {/* ── Property card for the selected placed object (above the tray) ──
          Gated on activePanel, not merely on there being a selection. In edit
          mode selecting something no longer raises a panel (see
          selectObjectExclusive), so tapping a thing to nudge it leaves the
          workspace clear; the card comes back on the rail's ⋯ mark when you
          actually want the specs. Outside edit mode selection still opens it,
          which is what tapping is for when you are not editing. */}
      {selectedObject && objDims && objectPanelOpen && (
        <div className={styles.propCard} style={{ bottom: trayVisible ? 76 : 16 }}>
          <div className={styles.propHeader}>
            <span className={styles.propTitle}>{selectedObject.label}</span>
            <button className={styles.cardClose} onClick={() => setSelectedObjectId(null)} aria-label="Close">✕</button>
          </div>
          {/* REMOVE, FIRST — Mitchell, 26 Oct 2026: tap a wall and it offers to
              remove it; a door should do the same. The Delete here was the last
              of four buttons at the foot of a long card. One undo brings it back. */}
          <button className={styles.removeBtn} onClick={deleteSelectedObject}>
            Remove this {selectedObject.label.toLowerCase()}
          </button>
          {(['W', 'D', 'H'] as const).map((axis) => {
            const { ft, in: inch } = metresToFtIn(objDims[axis])
            const labelMap = { W: 'Width', D: 'Depth', H: 'Height' }
            return (
              <div key={axis} className={styles.propRow}>
                <span className={styles.propLabel}>{labelMap[axis]}</span>
                <input type="number" min={0} className={styles.dimInput} value={ft}
                  onChange={(e) => setObjectDim(axis, ftInToMetres(Number(e.target.value) || 0, inch))} />
                <span className={styles.unit}>ft</span>
                <input type="number" min={0} max={11} className={styles.dimInput} value={inch}
                  onChange={(e) => setObjectDim(axis, ftInToMetres(ft, Number(e.target.value) || 0))} />
                <span className={styles.unit}>in</span>
              </div>
            )
          })}
          {/* STOCK SIZES, PER AXIS.
              Every catalogue item had exactly one size and no way to fit it to a
              room, so a countertop could only be the length the catalogue felt
              like. These are the sizes the thing is bought in — a 5' alcove tub,
              a 6' slider, a 30" vanity, a 6" can — one tap each, on whichever
              axes that item is actually sold by (see data/objectSizes: a door has
              no bought depth, a case has no bought height, and no button is
              offered for an axis that has no sizes). The steps are the stock
              list; typing is still there for a size that is not on it.
              The chip that matches the current size lights up, so you can see
              which stock size the thing in front of you is. */}
          {(() => {
            const sizes = stockSizes(selectedObject.type)
            if (!sizes) return null
            const rows: Array<['W' | 'D' | 'H', number[] | undefined, string]> = [
              ['W', sizes.w, 'Length'],
              ['D', sizes.d, 'Depth'],
              ['H', sizes.h, 'Height'],
            ]
            return rows.map(([axis, values, label]) => {
              if (!values?.length) return null
              return (
                <div key={axis} className={styles.propRow}>
                  <span className={styles.propLabel}>{label}</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, minWidth: 0 }}>
                    {values.map((inches) => (
                      <button
                        key={inches}
                        className={Math.abs(objDims[axis] - inches * 0.0254) < 0.003 ? styles.action : styles.secondary}
                        style={{ padding: '5px 9px', fontSize: 12 }}
                        onClick={() => setObjectDim(axis, inches * 0.0254)}
                      >
                        {inches}″
                      </button>
                    ))}
                  </div>
                </div>
              )
            })
          })()}
          {selectedObject.type === 'window' && (() => {
            const { ft, in: inch } = metresToFtIn(selectedObject.sillM ?? 0.9)
            return (
              <div className={styles.propRow}>
                <span className={styles.propLabel}>Sill height</span>
                <input type="number" min={0} className={styles.dimInput} value={ft}
                  onChange={(e) => updatePlacedObject(selectedObject.id, { sillM: ftInToMetres(Number(e.target.value) || 0, inch) })} />
                <span className={styles.unit}>ft</span>
                <input type="number" min={0} max={11} className={styles.dimInput} value={inch}
                  onChange={(e) => updatePlacedObject(selectedObject.id, { sillM: ftInToMetres(ft, Number(e.target.value) || 0) })} />
                <span className={styles.unit}>in</span>
              </div>
            )
          })()}
          {/* WHERE IN THE WALL — typed, to centre, from a named end. A tap put it
              roughly there; a print puts it at a number. */}
          {(selectedObject.type === 'door' || selectedObject.type === 'window') && (
            <OpeningPositionRow object={selectedObject} />
          )}
          {/* No hinge on an overhead door, so no hand to choose. Offering LH/RH
              on a sectional garage door is a control that cannot do anything —
              worse than missing, because it implies the model is wrong. Same
              style the 3D draws (services/doorStyle). */}
          {/* SLIDERS AND POCKETS have a side, not a hand: which panel moves, or
              which side of the opening the pocket is in. Same `swing` field, so
              flipping a door's Type keeps the side it was set to. */}
          {(isSlider(selectedDoorStyle) || selectedDoorStyle === 'pocket') && (
            <div className={styles.propRow}>
              <span className={styles.propLabel}>{selectedDoorStyle === 'pocket' ? 'Pocket' : 'Moves'}</span>
              <div className={styles.btnRow}>
                <button className={(selectedObject.swing ?? 'left') === 'left' ? styles.action : styles.secondary}
                  onClick={() => updatePlacedObject(selectedObject.id, { swing: 'left' })}
                  title={selectedDoorStyle === 'pocket' ? 'The door slides into the wall on the left' : 'The left panel slides'}>Left</button>
                <button className={selectedObject.swing === 'right' ? styles.action : styles.secondary}
                  onClick={() => updatePlacedObject(selectedObject.id, { swing: 'right' })}
                  title={selectedDoorStyle === 'pocket' ? 'The door slides into the wall on the right' : 'The right panel slides'}>Right</button>
              </div>
            </div>
          )}
          {pocketBlockers.length > 0 && (
            <p className={styles.warnText} style={{ margin: '2px 0' }}>
              ⚠ In the pocket: {[...new Set(pocketBlockers.map((c) => c.what))].join(', ')}. The pocket
              wall is hollow, so move {pocketBlockers.length === 1 ? 'it' : 'them'} past the end of the
              pocket or flip the pocket to the other side.
            </p>
          )}
          {isHinged(selectedDoorStyle) && (
            <>
              {/* HAND AND DIRECTION, because a door needs both to be ordered.
                  "LH" alone leaves the leaf pointing whichever way the drawing
                  happened to be drawn; the two rows together give LH in, LH
                  out, RH in, RH out — the four doors that exist. Both redraw
                  the plan arc, which is where this gets read. The hand is read
                  as a prehung door is ordered (services/doorSwing): from the
                  side it opens toward. A pair hinges on both jambs: no hand. */}
              {selectedDoorStyle !== 'double' && (
              <div className={styles.propRow}>
                <span className={styles.propLabel}>Hand</span>
                <div className={styles.btnRow}>
                  <button className={(selectedObject.swing ?? 'left') === 'left' ? styles.action : styles.secondary}
                    onClick={() => updatePlacedObject(selectedObject.id, { swing: 'left' })}
                    title="Left hand: standing on the side it opens toward, the hinges are on your left">LH</button>
                  <button className={selectedObject.swing === 'right' ? styles.action : styles.secondary}
                    onClick={() => updatePlacedObject(selectedObject.id, { swing: 'right' })}
                    title="Right hand: standing on the side it opens toward, the hinges are on your right">RH</button>
                </div>
              </div>
              )}
              <div className={styles.propRow}>
                <span className={styles.propLabel}>Opens</span>
                <div className={styles.btnRow}>
                  <button className={(selectedObject.swingSide ?? 'in') === 'in' ? styles.action : styles.secondary}
                    onClick={() => updatePlacedObject(selectedObject.id, { swingSide: 'in' })}
                    title="The leaf swings towards the room the door faces">In</button>
                  <button className={selectedObject.swingSide === 'out' ? styles.action : styles.secondary}
                    onClick={() => updatePlacedObject(selectedObject.id, { swingSide: 'out' })}
                    title="The leaf swings away — the other side of the wall">Out</button>
                </div>
              </div>
            </>
          )}
          <div className={styles.propRow}>
            <span className={styles.propLabel}>Type</span>
            {objSubtypes ? (
              <select
                className={styles.select}
                value={isSuiteEntry(selectedObject) ? 'Suite Entry (20 min)' : isBalconyDoor(selectedObject) ? 'Balcony Door' : isPressedSteel(selectedObject) ? (selectedObject.subtype ?? 'Pressed Steel (1 h)') : isRollUpGate(selectedObject) ? 'Roll-up Gate' : selectedDoorStyle ? doorTypeName(selectedDoorStyle) : (selectedObject.subtype ?? objSubtypes[0])}
                onChange={(e) => updatePlacedObject(selectedObject.id, { subtype: e.target.value })}
              >
                {objSubtypes.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            ) : (
              <span className={styles.propVal}>{selectedObject.label}</span>
            )}
          </div>
          {/* SUITE ENTRY: what the code asks of this door, with the article. */}
          {isSuiteEntry(selectedObject) && (
            <div className={styles.propRow} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
              <span className={styles.propLabel}>BCBC 2024</span>
              {SUITE_ENTRY_DOOR.rules.map((r) => (
                <span key={r.ref} style={{ fontSize: 12, lineHeight: 1.35 }}>{r.text} <span style={{ opacity: 0.7 }}>({r.ref})</span></span>
              ))}
            </div>
          )}
          {/* BALCONY DOOR: what it is, so nobody orders an interior slab. */}
          {isBalconyDoor(selectedObject) && (
            <p style={{ fontSize: 12, lineHeight: 1.35, margin: '2px 0' }}>
              Aluminium terrace door: glazed, thermally broken, multi-point lock, made for
              the way it swings. The size and rough opening come from the maker's shop drawings.
            </p>
          )}
          {/* PRESSED STEEL: what the door off the parkade is, with the articles. */}
          {isPressedSteel(selectedObject) && (
            <div className={styles.propRow} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
              <span className={styles.propLabel}>BCBC</span>
              {PRESSED_STEEL_DOOR.rules.map((r) => (
                <span key={r.ref} style={{ fontSize: 12, lineHeight: 1.35 }}>{r.text} <span style={{ opacity: 0.7 }}>({r.ref})</span></span>
              ))}
            </div>
          )}
          {/* THE HOLE, next to the door. The size above is the unit — the leaf,
              or the window's nominal size — and this is what actually gets
              framed, worked out from the Type. Shown so nobody frames to the
              door size, and so a pocket door visibly asks for twice the width.
              Always to the sixteenth: 82½" rounded to 83" is the exact error a
              rough opening cannot carry. */}
          {(selectedObject.type === 'door' || selectedObject.type === 'window') && (() => {
            const item = getCatalogItem(selectedObject.type)
            const ro = roughOpening(
              selectedObject.type,
              selectedObject.subtype,
              (item?.defaultW ?? 0.9) * selectedObject.scaleX,
              (item?.defaultH ?? (selectedObject.type === 'door' ? 2.06 : 1.13)) * selectedObject.scaleY,
            )
            const fmt = (m: number) => formatMeasureMm(m * 1000, activeUnit, lengthFormat === 'decimal' ? 'decimal' : 'ft-in-frac')
            return (
              <div className={styles.propRow} title="Rough opening — the hole the framing leaves for this unit">
                <span className={styles.propLabel}>R.O.</span>
                <span className={styles.propVal} style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {fmt(ro.widthM)} × {fmt(ro.heightM)}
                </span>
              </div>
            )
          })()}
          {/* The tub's rough opening: the alcove between its end walls, the
              tub plus an inch, the way a panel layout calls it out. */}
          {selectedObject.type === 'bathtub' && (() => {
            const item = getCatalogItem('bathtub')
            const m = tubAlcoveM((item?.defaultW ?? 1.524) * selectedObject.scaleX)
            return (
              <div className={styles.propRow} title="The framed length between the tub's end walls">
                <span className={styles.propLabel}>Alcove</span>
                <span className={styles.propVal} style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {formatMeasureMm(m * 1000, activeUnit, lengthFormat === 'decimal' ? 'decimal' : 'ft-in-frac')}
                </span>
              </div>
            )
          })()}
          {/* ── Stair configurator ────────────────────────────────────────
              The shape lives in "Type" above; these are the numbers that make it
              a real stair. RISE is deliberately absent — a stair climbs a storey,
              so it comes from the building. Letting you type it would let the two
              disagree, and the stair would be the one that is wrong.

              Everything is solved live, so you see the riser count and height the
              moment you change a tread, and any code failure the moment you cause
              it — rather than finding out at inspection. */}
          {/* ── Stair configurator ────────────────────────────────────────
              Here AND on the edit rail, on purpose. The rail is the quick reach
              while you are working on the model; this is where you look when you
              have a stair selected and want to read what it actually is. The card
              is bottom-right, so it is not in the way.

              These rows use stairRow, not propRow: propRow is one non-wrapping
              line with a fixed label column, which is right for "Brand: [input]"
              and wrong for a row of size buttons or "2.76 m · 15 risers @ 7in" —
              that is what ran off the card and over everything beside it.

              RISE is deliberately not a field: a stair climbs a storey, so it
              comes from the building. A box for it would let the two disagree,
              and the stair would be the one that was wrong. */}
          {selectedObject.type === 'stairs' && stairSolution && (
            <>
              <div className={styles.stairRow}>
                <span className={styles.propLabel}>Rise</span>
                <span className={styles.stairVal}>
                  {formatLengthFromMm(stairRiseM * 1000, activeUnit)} · {stairSolution.riserCount} risers @ {formatLengthFromMm(stairSolution.riserM * 1000, activeUnit)}
                </span>
              </div>
              <div className={styles.stairRow}>
                <span className={styles.propLabel}>Built of</span>
                {STAIR_MATERIALS.map(({ key: m, label }) => (
                  <button key={m} className={stairMaterialOf(selectedObject) === m ? styles.action : styles.secondary}
                    onClick={() => updatePlacedObject(selectedObject.id, { stairMaterial: m })}>{label}</button>
                ))}
              </div>
              <div className={styles.stairRow}>
                <span className={styles.propLabel}>Tread</span>
                {[10, 11, 12].map((inches) => {
                  const m = inches * 0.0254
                  const on = Math.abs((selectedObject.treadM ?? MIN_TREAD_M) - m) < 0.002
                  return (
                    <button key={inches} className={on ? styles.action : styles.secondary}
                      onClick={() => updatePlacedObject(selectedObject.id, { treadM: m })}>{inches}"</button>
                  )
                })}
              </div>
              <div className={styles.stairRow}>
                <span className={styles.propLabel}>Width</span>
                {[36, 42, 48].map((inches) => {
                  const m = inches * 0.0254
                  const on = Math.abs((selectedObject.stairWidthM ?? MIN_WIDTH_M) - m) < 0.002
                  return (
                    <button key={inches} className={on ? styles.action : styles.secondary}
                      onClick={() => updatePlacedObject(selectedObject.id, { stairWidthM: m })}>{inches}"</button>
                  )
                })}
              </div>
              <div className={styles.stairRow}>
                <span className={styles.propLabel}>Landing</span>
                {/* A turn IS a landing, so "none" is only offered on a straight
                    run — hiding it beats offering a choice the geometry ignores. */}
                {stairSolution.shape === 'straight' && (
                  <button className={selectedObject.landingM === null ? styles.action : styles.secondary}
                    onClick={() => updatePlacedObject(selectedObject.id, { landingM: null })}>None</button>
                )}
                {[36, 48, 60].map((inches) => {
                  const m = inches * 0.0254
                  const on = selectedObject.landingM != null && Math.abs(selectedObject.landingM - m) < 0.002
                  return (
                    <button key={inches} className={on ? styles.action : styles.secondary}
                      onClick={() => updatePlacedObject(selectedObject.id, { landingM: m })}>{inches}"</button>
                  )
                })}
              </div>
              <div className={styles.stairRow}>
                <span className={styles.propLabel}>Run</span>
                <span className={styles.stairVal}>
                  {formatLengthFromMm(stairSolution.footprint.lengthM * 1000, activeUnit)} × {formatLengthFromMm(stairSolution.footprint.widthM * 1000, activeUnit)}
                  {' · opening '}{formatLengthFromMm(stairOpening.lengthM * 1000, activeUnit)}
                </span>
              </div>
              {stairProblems.length > 0 && (
                <div className={styles.stairIssues}>
                  {stairProblems.map((p) => (
                    <p key={p.code} className={styles.warnText} style={{ margin: '2px 0' }}>
                      ⚠ {p.message} <span style={{ opacity: 0.7 }}>({p.code})</span>
                    </p>
                  ))}
                </div>
              )}
            </>
          )}
          <div className={styles.propRow}>
            <span className={styles.propLabel}>Brand</span>
            <input
              type="text"
              className={styles.brandInput}
              placeholder="—"
              value={selectedObject.brand ?? ''}
              onChange={(e) => updatePlacedObject(selectedObject.id, { brand: e.target.value })}
            />
          </div>
          <div className={styles.propRow}>
            <span className={styles.propLabel}>See-through</span>
            <button
              className={selectedObject.transparent ? styles.action : styles.secondary}
              onClick={() => updatePlacedObject(selectedObject.id, { transparent: !selectedObject.transparent })}
            >
              {selectedObject.transparent ? 'X-ray: on' : 'X-ray: off'}
            </button>
          </div>
          <div className={styles.btnRow}>
            <button className={styles.secondary} onClick={() => updatePlacedObject(selectedObject.id, { rotationY: selectedObject.rotationY + Math.PI / 2 })}>
              Rotate 90°
            </button>
            <button className={styles.secondary} onClick={() => { const nid = clonePlacedObject(selectedObject.id); if (nid) setSelectedObjectId(nid) }}>
              Clone
            </button>
            <button
              className={detailExplodeId === selectedObject.id ? styles.action : styles.secondary}
              onClick={() => setDetailExplodeId(detailExplodeId === selectedObject.id ? null : selectedObject.id)}
              title="Spread this item's parts apart to see its components"
            >
              {detailExplodeId === selectedObject.id ? 'Collapse' : 'Explode parts'}
            </button>
          </div>
          {/* No re-build step: moving a door or window re-frames the opening on
              its own (useAutoBuild tracks placed openings). Done just closes
              the editor. */}
          <div className={styles.btnRow}>
            <button className={styles.action} onClick={() => setSelectedObjectId(null)}>
              Done ✓
            </button>
          </div>
        </div>
      )}

      {/* ── Electrical panel board (bottom-right) ── */}
      {panelBoardOpen && activeTraceLayer === 'electrical' && (
        <PanelBoard onClose={closeAllPanels} />
      )}

      {/* ── Placement bar — tap the plan to drop it (camera is locked). ── */}
      {placeObjectType && (
        <div className={styles.placeBar}>
          {/* PICK THE STOREY HERE. Placement stamps the ACTIVE level, and that
              level persists across layer switches — so after working upstairs,
              arming stairs meant for the ground floor silently lands them two
              storeys up. Naming the storey in the prompt was not enough: you
              still had to leave, go and change it, and come back. It is a control
              now, sitting on the one bar you are already looking at.

              Worst for stairs and lifts, which is where it kept being noticed —
              they span a storey, so landing one on the wrong floor is not a small
              nudge to correct. */}
          <span className={styles.placeHint}>
            Tap or drag on the plan to place {getCatalogItem(placeObjectType)?.label ?? placeObjectType}
            {keepPlacing && ' — keeps placing until you stop'}
          </span>
          {/* CONFIGURE BEFORE PLACING. A stair is sized to the hole it has to
              fit, so choosing its tread and width after dropping it is backwards
              — and the ghost shows the real footprint while you aim, so you can
              see whether it lands in the space you have. */}
          {placeObjectType === 'stairs' && (
            <>
              {/* SHAPE first — it changes the footprint more than anything else,
                  so it belongs before the sizes. Short labels because this bar
                  lives in the corner and must stay narrow. */}
              <span className={styles.placeLevels}>
                {([['Straight','—'],['L-shaped','L'],['U-shaped','U'],['Switchback','S']] as const).map(([full, short]) => {
                  const on = (placeStairCfg.subtype ?? 'Straight') === full
                  return (
                    <button key={full} className={on ? styles.action : styles.secondary}
                      title={full}
                      onClick={() => setPlaceStairCfg({ subtype: full })}>{short}</button>
                  )
                })}
              </span>
              <span className={styles.placeLevels}>
                {STAIR_MATERIALS.map(({ key: m, label }) => (
                  <button key={m} className={(placeStairCfg.stairMaterial ?? stairMaterialForFloor(drawing?.parsedWalls ?? [], activeLevel)) === m ? styles.action : styles.secondary}
                    onClick={() => setPlaceStairCfg({ stairMaterial: m })}>{label}</button>
                ))}
              </span>
              <span className={styles.placeLevels}>
                {[10, 11, 12].map((inches) => {
                  const m = inches * 0.0254
                  const on = Math.abs((placeStairCfg.treadM ?? MIN_TREAD_M) - m) < 0.002
                  return (
                    <button key={`t${inches}`} className={on ? styles.action : styles.secondary}
                      title={`Tread ${inches}"`}
                      onClick={() => setPlaceStairCfg({ treadM: m })}>{inches}"</button>
                  )
                })}
              </span>
              <span className={styles.placeLevels}>
                {[36, 42, 48].map((inches) => {
                  const m = inches * 0.0254
                  const on = Math.abs((placeStairCfg.stairWidthM ?? MIN_WIDTH_M) - m) < 0.002
                  return (
                    <button key={`w${inches}`} className={on ? styles.action : styles.secondary}
                      title={`Width ${inches}"`}
                      onClick={() => setPlaceStairCfg({ stairWidthM: m })}>{inches}"</button>
                  )
                })}
              </span>
            </>
          )}
          <div className={styles.placeLevels}>
            {levelOptions.map((lv) => (
              <button
                key={lv.value}
                className={activeLevel === lv.value ? styles.action : styles.secondary}
                onClick={() => setActiveLevel(lv.value)}
                title={`Place on ${lv.label}`}
              >
                {lv.label}
              </button>
            ))}
          </div>
          <button
            className={keepPlacing ? styles.action : styles.secondary}
            onClick={() => setKeepPlacing(!keepPlacing)}
            title="Stay armed after each drop so you can place several in a row"
          >
            {keepPlacing ? '✓ Place multiple' : 'Place multiple'}
          </button>
          <button className={styles.secondary} onClick={() => setPlaceObjectType(null)}>
            {keepPlacing ? 'Done' : 'Cancel'}
          </button>
        </div>
      )}

      {/* BOTTOM drawer — Place & Layers: trade-layer visibility toggles + the
          object catalog. Retracts to just its tab so it never covers the plan. */}
      {drawing && drawing.status === 'ready' && (
        <EdgeDrawer
          side="bottom"
          inRail
          title="Place & Layers"
          tabLabel="Place"
          tabIcon="▦"
          tourTab="place-tab"
          hidden={arenaOpen}
          /* Same happy-place invariant as Build: no drawer over the workspace
             while actively tracing. */
          open={placeDrawerOpen && !tracingActive}
          onToggle={() => setDrawerOpen('place', !placeDrawerOpen)}
        >
          {/* Layers moved to its OWN rail section (RailCascade). It lived down
              here inside the Place drawer, which meant the trade toggles — a
              thing you reach for constantly — were two levels down behind
              another menu. Mounting it in both places rendered the list twice. */}

          {/* THE GENERAL'S FIRST PASS. Sits above the catalog on purpose: the
              tray below is the box-by-box path and stays exactly as it was, so
              this is an offer, not a replacement. Everything it places is an
              ordinary object you can drag, retype or delete, and the whole pass
              is one undo. */}
          {built && (
            <>
              <span className={styles.stepLabel}>The General — place it for me</span>
              <button
                className={styles.action}
                onClick={() => {
                  const n = autoPlaceElectrical(activeLevel)
                  setGeneralNote(
                    n > 0
                      ? `Placed ${n} receptacle${n === 1 ? '' : 's'} — drag, retype or delete any of them`
                      : 'Nothing placed — this storey needs walls and a known scale',
                  )
                }}
              >
                ⚡ Auto-place receptacles
              </button>
              {generalNote && <p className={styles.stepHint}>{generalNote}</p>}
            </>
          )}
          {trayVisible && (
            <>
              <span className={styles.stepLabel}>Catalog — tap an item, then tap the plan</span>
              <div className={styles.tray}>
                {/* Doors/windows/stairs (the general catalog) are ALWAYS present;
                    on the electrical layer the device boxes are ADDED in front,
                    not swapped in (which used to hide doors & stairs). */}
                {(activeTraceLayer === 'electrical' ? [...electricalTrayItems(), ...trayItems()] : trayItems()).map((item) => (
                  <button
                    key={item.type}
                    className={placeObjectType === item.type ? styles.trayCardActive : styles.trayCard}
                    onClick={() => armPlace(item.type)}
                    title={item.label}
                  >
                    {item.short}
                  </button>
                ))}
              </div>
            </>
          )}
        </EdgeDrawer>
      )}
    </>
  )
}
