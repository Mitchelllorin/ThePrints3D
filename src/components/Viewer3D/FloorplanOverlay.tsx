/**
 * FloorplanOverlay — Three.js layer (renders INSIDE <Canvas>)
 *
 * Contains only R3F-compatible elements: <group>, <mesh>, <Line>, geometries,
 * and materials.  All DOM content (inputs, buttons, panels) is rendered by the
 * sibling <FloorplanPanel /> component which lives OUTSIDE the Canvas.
 *
 * Shared UI state (traceMode, calibration, drag, …) lives in the lightweight
 * useFloorplanLocalStore so both reconcilers can read/write it.
 */

import { outsideSign, rampPose, wallsCentrePx } from '../../services/parkadeEntrance'
import { codeRampRunM } from '../../services/rampCode'
import { tapCycle } from './tapCycle'
import { setRunUndo } from '../../services/runUndo'
import { wallMoveChanges } from '../../services/wallMove'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { Line, Edges } from '@react-three/drei'
import * as THREE from 'three'
import PrintWalkabout from './PrintWalkabout'
import WallDimension from './WallDimension'
import { TraceAids, Loupe, BendHandle, GraphPaper, WallLengths, WallEditAids, RoomAids, BalconyAids } from './DrawAids'
import { balconyShape, onBalcony, BALCONY_SPEC } from '../../services/balconies'
import { isSteelJob } from '../../services/suspendedCeiling'
import { roomFramingNow } from '../../services/dropCeiling'
import { roomAt, regionHas, bulkheadLayout, roomWalls } from '../../services/roomRegions'
import { DRAW, arcWalls, bulgeForRadius, arcOf, curveBayMm, endsOf, isDoubleTap, movedCorner, pointAtCornerAngle, segsOf, pivotedCorner, wallNear, arrivingDir, cornerAngleDeg, tapSlopPx, slidWall, stretchedWall, snapDrawPoint, reachNow, notePointer, repeatsOf, type DrawSnap, type Seg } from '../../services/drawSystem'
import { circleString } from '../../services/drawItPlan'
import { formatMeasureMm } from '../../services/unitConverter'
import { useAppStore } from '../../store/useAppStore'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import ScreenDot from './ScreenDot'
import { useConfigStore } from '../../store/useConfigStore'
import { useFloorplanLocalStore, defaultWallTypeForRole, FRAMING_TO_WALLTYPE, type DragState } from '../../store/useFloorplanLocalStore'
import { inferWallRole, perimeterTest } from '../../services/wallFacing'
import { stairMaterialForFloor, solveStair, stairShapeFromSubtype } from '../../services/stairs'
import { seatInGap } from '../../services/openingSeat'
import { isDrawnSheet, parseSizeMm } from '../../services/drawnProject'
import { usePrintDrop } from '../../services/printPlane'
import { planViewCamera } from '../../services/builtScene'
import { freeAnglePoint, squarePointToAxis, wallAngleOffSquareDeg } from '../../services/wallTraceReducer'
import type { ParsedWall, TracedLine } from '../../types'

import {
  extendWallToNearbyWall,
  reduceStrokeToWalls,
  snapPointToWalls,
} from '../../services/wallTraceReducer'
import { ensureInkBuffer, getInkBuffer, snapSegmentToInk } from '../../services/inkRaster'
import { getCatalogItem, ELECTRICAL_TRAY_ORDER, OUTLET_TYPES, isWallMountedType, deviceMountHeightM, CEILING_DEVICES } from '../../data/objectCatalog'
import { roomEdgeWalls, WALL_BACKED, backToWall, faceAwayYaw, nearestSeg, type GroundSeg } from '../../services/planPlacement'
import { useSceneConfig } from '../../store/useSceneConfig'
import { FLOOR_ASSEMBLY_H } from '../../services/framingGeometry'
import { validateElectrical, wallThicknessM, renderWallThicknessM } from '../../services/constructionCode'
import { stackLines, stackedAt, snapToStack } from '../../services/stacking'
import { LAYER_COLORS, plumbingColorFor, electricalColorFor, hvacColorFor, plumbingColor, electricalColor, hvacColor, CEILING_TYPES } from '../../data/traceLayers'

/** Perpendicular distance from point to segment, in pixels. */
function segDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1, dy = y2 - y1
  const len2 = dx * dx + dy * dy
  if (len2 === 0) return Math.hypot(px - x1, py - y1)
  let t = ((px - x1) * dx + (py - y1) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

let _objectSeq = 0
function genObjectId() {
  return `obj-${_objectSeq++}-${Math.round(performance.now())}`
}
let _lineSeq = 0
function genLineId() {
  return `line-${_lineSeq++}-${Math.round(performance.now())}`
}

// Plane for projecting the pointer ray onto a floor — used by the placement
// catcher so the ghost tracks even when the 3D build is in front of the print.
//
// `y` is the elevation of the storey being worked on. This was fixed at grade,
// and the camera looks DOWN, so a ray meets y=0 at a different x/z than it meets
// the second-floor deck: upstairs the ghost sat at ground height and drifted
// away from the cursor, further the higher the storey, while the object itself
// rendered on the floor you had selected. Preview and result on two planes.
const GROUND_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
const LEVEL_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
function rayToGround(e: ThreeEvent<PointerEvent>, y = 0): THREE.Vector3 | null {
  const p = new THREE.Vector3()
  if (y === 0) return e.ray.intersectPlane(GROUND_PLANE, p) ? p : null
  LEVEL_PLANE.constant = -y   // plane constant is the NEGATIVE offset along the normal
  return e.ray.intersectPlane(LEVEL_PLANE, p) ? p : null
}

/** Where the finger was on the floor at the last move of a wall drag. One
 *  drag at a time, so it lives here rather than in a ref. See onDragStart. */
const wallDragGround: { current: THREE.Vector3 | null } = { current: null }
/** Where a wall drag began, and every user wall as it was then. */
const wallDragStart: { current: { ground: THREE.Vector3 | null; walls: ParsedWall[] } | null } = { current: null }

const DEFAULT_WIDTH = 12
const DEFAULT_DEPTH = 8
const GRID_SNAP = 0.25

function snap(value: number, enabled: boolean, increment: number = GRID_SNAP) {
  if (!enabled || increment <= 0) return value
  return Math.round(value / increment) * increment
}

/**
 * TraceArrow — a stretchy "rubber-band" arrow from the stroke's start to the
 * current point: a straight shaft plus a two-barb arrowhead at the live end.
 * Recomputed every frame from the latest endpoint, so it stretches as you draw.
 */
function TraceArrow({ start, end, color = '#38bdf8' }: {
  start: [number, number, number]
  end: [number, number, number]
  color?: string
}) {
  const dx = end[0] - start[0]
  const dz = end[2] - start[2]
  const len = Math.hypot(dx, dz)
  // No cutoff in metres: on a big building fitted to one sheet, the scale bar
  // you measure can be a few centimetres in the model, and the arrow vanished.
  if (len < 1e-5) return null

  const theta = Math.atan2(dz, dx)
  const barbLen = Math.min(0.5, len * 0.35)
  const barbAngle = (25 * Math.PI) / 180
  const back = theta + Math.PI
  const tip: [number, number, number] = [end[0], end[1], end[2]]
  const b1: [number, number, number] = [
    end[0] + Math.cos(back + barbAngle) * barbLen, end[1], end[2] + Math.sin(back + barbAngle) * barbLen,
  ]
  const b2: [number, number, number] = [
    end[0] + Math.cos(back - barbAngle) * barbLen, end[1], end[2] + Math.sin(back - barbAngle) * barbLen,
  ]

  return (
    <>
      <Line points={[start, tip]} color={color} lineWidth={4} />
      <Line points={[b1, tip, b2]} color={color} lineWidth={4} />
    </>
  )
}

/** Module-level pure helper — no component closure needed. */
function raiseRectPts(pts: [number, number, number][], dy: number): [number, number, number][] {
  return dy ? pts.map(([x, y, z]) => [x, y + dy, z] as [number, number, number]) : pts
}

/**
 * RubberBandPreview — the three live "cursor following" previews:
 *   1. Trace line preview (last anchor → cursor)
 *   2. Floors/roof rectangle preview (corner A → cursor)
 *   3. Calibration arrow (calibration point A → cursor)
 *
 * Isolated into its own component so that only this tiny component re-renders
 * on every pointermove — the large FloorplanOverlay parent is spared the
 * per-frame reconciliation cost that was causing the choppy rubber-band.
 */
function RubberBandPreview({
  planeLocalToTrace,
  floorsRectWorld,
  traceElevation,
  activeLineColor,
  calibrationMode,
  mmPerPx,
  onTypedLength,
  draw,
}: {
  planeLocalToTrace: (pixel: [number, number]) => [number, number, number]
  floorsRectWorld: (x1: number, y1: number, x2: number, y2: number) => [number, number, number][]
  traceElevation: number
  activeLineColor: string
  calibrationMode: boolean
  /** The sheet's scale, for the live length. Null when it is not known. */
  mmPerPx: number | null
  /** A length typed on the dimension, toward `endPixel`. False if unreadable. */
  onTypedLength: (text: string, endPixel: [number, number]) => boolean
  /** The drawing system, handed in as one stable object (see drawRef). */
  draw: DrawBridge
}) {
  const activeUnit = useConfigStore((s) => s.activeUnit)
  const lengthFormat = useConfigStore((s) => s.lengthFormat)
  const hoverPixel      = useFloorplanLocalStore((s) => s.hoverPixel)
  const traceMode       = useFloorplanLocalStore((s) => s.traceMode)
  const tracePaused     = useFloorplanLocalStore((s) => s.tracePaused)
  const traceStyle      = useFloorplanLocalStore((s) => s.traceStyle)
  const activeTraceLayer = useFloorplanLocalStore((s) => s.activeTraceLayer)
  const traceStart      = useFloorplanLocalStore((s) => s.traceStart)
  const traceRunStart   = useFloorplanLocalStore((s) => s.traceRunStart)
  const tracePrevDir    = useFloorplanLocalStore((s) => s.tracePrevDir)
  const traceShape      = useFloorplanLocalStore((s) => s.traceShape)
  const traceTouchDown  = useFloorplanLocalStore((s) => s.traceTouchDown)
  const squareWalls     = useFloorplanLocalStore((s) => s.squareWalls)
  const calibrationA    = useFloorplanLocalStore((s) => s.calibrationA)
  const calibrationB    = useFloorplanLocalStore((s) => s.calibrationB)

  const walls = traceMode && !tracePaused && traceStyle === 'line' && activeTraceLayer === 'framing'
  const circle = walls && traceShape === 'circle'
  /**
   * THE RUBBER BAND IS THE WALL YOU WILL GET. It is snapped by the same call
   * the tap commits with — angle held, end caught, corner lined up — so the end
   * never jumps when you let go, and the guide shows why it went where it did.
   */
  const tracePreviewPoints = useMemo(() => {
    if (!traceMode || tracePaused || traceStyle !== 'line' || activeTraceLayer === 'floors' || activeTraceLayer === 'roof' || !traceStart || !hoverPixel) return null
    const snap = walls && !circle ? draw.snap(hoverPixel) : null
    const end: [number, number] = snap ? [snap.point.x, snap.point.y]
      : circle ? hoverPixel
      : (squareWalls
        ? squarePointToAxis(traceStart[0], traceStart[1], hoverPixel[0], hoverPixel[1])
        : freeAnglePoint(traceStart[0], traceStart[1], hoverPixel[0], hoverPixel[1]))
    return {
      snap,
      start: planeLocalToTrace(traceStart),
      end: planeLocalToTrace(end),
      endPixel: end,
      lenPx: Math.hypot(end[0] - traceStart[0], end[1] - traceStart[1]),
      // A diagonal reads its angle off square beside its length.
      angleDeg: wallAngleOffSquareDeg(traceStart[0], traceStart[1], end[0], end[1]),
    }
  // traceRunStart / tracePrevDir / squareWalls feed draw.snap through its ref.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [traceMode, tracePaused, traceStyle, activeTraceLayer, traceStart, hoverPixel, planeLocalToTrace, squareWalls, traceRunStart, tracePrevDir, walls, circle, draw])

  const floorsPreviewRect = useMemo(() => {
    if (!traceMode || tracePaused || (activeTraceLayer !== 'floors' && activeTraceLayer !== 'roof') || !traceStart || !hoverPixel) return null
    return floorsRectWorld(traceStart[0], traceStart[1], hoverPixel[0], hoverPixel[1])
  }, [traceMode, tracePaused, activeTraceLayer, traceStart, hoverPixel, floorsRectWorld])

  const calibrationPreviewPoints = useMemo(() => {
    const start = calibrationA ? planeLocalToTrace(calibrationA) : null
    const endPixel = calibrationB ?? (calibrationMode ? hoverPixel : null)
    const end = endPixel ? planeLocalToTrace(endPixel) : null
    if (!start || !end) return null
    return [start, end] as [[number, number, number], [number, number, number]]
  }, [calibrationA, calibrationB, hoverPixel, calibrationMode, planeLocalToTrace])

  const scaleAt = walls && traceStart ? draw.scaleAt(hoverPixel ?? traceStart) : null
  const fmt = (px: number) => (mmPerPx ? formatMeasureMm(px * mmPerPx, activeUnit, lengthFormat) : '')

  return (
    <>
      {/* A CIRCLE: centre down, the band is its radius. Type the radius on it. */}
      {circle && tracePreviewPoints && mmPerPx ? (
        <>
          <Line points={Array.from({ length: 73 }, (_, i) => {
            const t = (i / 72) * Math.PI * 2
            return planeLocalToTrace([traceStart![0] + Math.cos(t) * tracePreviewPoints.lenPx, traceStart![1] + Math.sin(t) * tracePreviewPoints.lenPx])
          })} color={activeLineColor} lineWidth={3} dashed dashSize={0.25} gapSize={0.15} />
          <WallDimension
            start={tracePreviewPoints.start}
            end={tracePreviewPoints.end}
            endPixel={tracePreviewPoints.endPixel}
            color={activeLineColor}
            label={`R ${fmt(tracePreviewPoints.lenPx)}`}
            onTyped={draw.typedCircle}
          />
        </>
      ) : tracePreviewPoints && activeTraceLayer === 'framing' && mmPerPx ? (
        /* A WALL gets its dimension on it and can take a typed length; a pipe
           or a wire run keeps the plain rubber band. */
        <WallDimension
          start={tracePreviewPoints.start}
          end={tracePreviewPoints.end}
          endPixel={tracePreviewPoints.endPixel}
          color={activeLineColor}
          label={fmt(tracePreviewPoints.lenPx)
            + (tracePreviewPoints.angleDeg % 90 && !tracePrevDir ? ` · ${tracePreviewPoints.angleDeg}°` : '')
            // Say why it held: the run is repeating, or going parallel.
            + (tracePreviewPoints.snap?.kind === 'repeat' ? ' · same as last'
              : tracePreviewPoints.snap?.heldBy === 'parallel' ? ' · parallel' : '')}
          onTyped={onTypedLength}
        />
      ) : tracePreviewPoints && (
        <Line points={[tracePreviewPoints.start, tracePreviewPoints.end]} color={activeLineColor} lineWidth={4} />
      )}
      {walls && !circle && traceStart && scaleAt && (
        <TraceAids
          toWorld={planeLocalToTrace}
          worldPerScreenPx={scaleAt.worldPerScreenPx}
          anchor={traceStart}
          runStart={traceRunStart}
          prevDir={tracePrevDir}
          snap={tracePreviewPoints?.snap ?? null}
          color={activeLineColor}
          onTypedAngle={draw.typedAngle}
          onUndo={draw.undo}
          onDone={draw.done}
          canUndo={!!tracePrevDir}
          showControls={!traceTouchDown}
        />
      )}
      {/* The loupe: only while a press is held or aiming, so it never hides anything. */}
      {walls && traceTouchDown && hoverPixel && scaleAt && (() => {
        const p: [number, number] = tracePreviewPoints?.endPixel ?? (() => { const q = draw.snap(hoverPixel).point; return [q.x, q.y] as [number, number] })()
        const segs = draw.segments()
        if (traceStart && tracePreviewPoints) segs.push([traceStart[0], traceStart[1], p[0], p[1]])
        return (
          <Loupe at={planeLocalToTrace(p)} pixel={p} finger={hoverPixel} toWorld={planeLocalToTrace}
            rasterUrl={draw.raster()}
            pxPerPrintPx={scaleAt.pxPerPrintPx} segments={segs}
            heading={traceStart && tracePreviewPoints ? [p[0] - traceStart[0], p[1] - traceStart[1]] : null}
            snapped={!!tracePreviewPoints?.snap && tracePreviewPoints.snap.kind !== 'free' && tracePreviewPoints.snap.kind !== 'none'} />
        )
      })()}
      {floorsPreviewRect && (
        <Line
          points={raiseRectPts(floorsPreviewRect, traceElevation)}
          color={activeTraceLayer === 'roof' ? LAYER_COLORS.roof : LAYER_COLORS.floors}
          lineWidth={3}
          dashed
          dashSize={0.25}
          gapSize={0.15}
        />
      )}
      {calibrationPreviewPoints && (
        <TraceArrow start={calibrationPreviewPoints[0]} end={calibrationPreviewPoints[1]} color="#f59e0b" />
      )}
    </>
  )
}

/**
 * What the live preview needs from the overlay, as one object whose methods
 * read the overlay's latest state through a ref — so the preview re-renders on
 * pointer moves alone, never because the overlay made a new closure.
 */
interface DrawBridge {
  snap: (pixel: [number, number]) => DrawSnap
  scaleAt: (pixel: [number, number]) => { pxPerPrintPx: number; worldPerScreenPx: number }
  typedAngle: (text: string, toward: [number, number]) => boolean
  typedCircle: (text: string, endPixel: [number, number]) => boolean
  undo: () => void
  done: () => void
  segments: () => Array<[number, number, number, number]>
  raster: () => string | null
}

/** Mouse travel (screen px) after a touch before mouse hover moves the drawing again. */
const MOUSE_WAKE_PX = 40

/** How long a press is held before the loupe comes up — a quick tap never flashes it. */
const LOUPE_HOLD_MS = 160
/** The print's old move/resize/turn handles in scale setting. Off: see their render. */
const SHOW_PRINT_HANDLES = false as boolean

export default function FloorplanOverlay() {
  /**
   * A TOUCHSCREEN LAPTOP HAS TWO POINTERS. After a finger, the mouse cursor is
   * still parked wherever the touchpad left it, and a brush of the touchpad (or
   * a palm) sends a mouse move from there: the wall being drawn shot off to that
   * cursor, often off screen. So once a finger has been down, mouse HOVER is
   * ignored until the mouse has really travelled; a mouse press always counts.
   */
  const mouseWake = useRef({ asleep: false, travel: 0, last: null as null | [number, number] })
  // Which pointer is in hand, so a mouse gets its own, tighter reach.
  useEffect(() => {
    const note = (e: PointerEvent) => {
      const w = mouseWake.current
      if (e.pointerType === 'mouse') {
        if (e.buttons !== 0 || e.type === 'pointerdown') { w.asleep = false }
        else if (w.asleep) {
          if (w.last) w.travel += Math.hypot(e.clientX - w.last[0], e.clientY - w.last[1])
          w.last = [e.clientX, e.clientY]
          if (w.travel < MOUSE_WAKE_PX) return
          w.asleep = false
        }
      } else if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        w.asleep = true; w.travel = 0; w.last = null
      }
      notePointer(e.pointerType)
    }
    window.addEventListener('pointerdown', note, true)
    window.addEventListener('pointermove', note, true)
    return () => {
      window.removeEventListener('pointerdown', note, true)
      window.removeEventListener('pointermove', note, true)
    }
  }, [])
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const setOverlayDrawing = useAppStore((s) => s.setFloorplanOverlayDrawing)
  const updateOverlay = useAppStore((s) => s.updateFloorplanOverlay)
  const checkpointHistory = useAppStore((s) => s.checkpointHistory)
  const moveUserWalls = useAppStore((s) => s.moveUserWalls)
  const splitUserWall = useAppStore((s) => s.splitUserWall)
  const deleteUserWallAt = useAppStore((s) => s.deleteUserWall)
  const drawEditing = useFloorplanLocalStore((s) => s.drawEditing)
  /** The Nameplates switch also governs the lengths printed beside every wall
   *  in plan view. On a big job (a podium and four storeys of suites) those
   *  were hundreds of labels, and in Edit each one is a 48px button, so the
   *  plan was covered in buttons and a tap never reached it. */
  const nameplateTier = useUISettingsStore((s) => s.nameplateTier)
  const squareOn = useFloorplanLocalStore((s) => s.squareWalls)
  const drawRooms = useFloorplanLocalStore((s) => s.drawRooms)
  const drawStubs = useFloorplanLocalStore((s) => s.drawStubs)
  /** Where a press began in ⊢ Stub, to tell a tap from a pan. */
  const stubPress = useRef<{ sx: number; sy: number } | null>(null)
  const drawBalcony = useFloorplanLocalStore((s) => s.drawBalcony)
  const drawSuites = useFloorplanLocalStore((s) => s.drawSuites)
  const balconies = useAppStore((s) => s.balconies)
  const roomCeilings = useAppStore((s) => s.roomCeilings)
  const addUserTracedWall = useAppStore((s) => s.addUserTracedWall)
  const addTrace = useAppStore((s) => s.addTrace)
  const addPlacedObject = useAppStore((s) => s.addPlacedObject)
  const addPlumbingLines = useAppStore((s) => s.addPlumbingLines)
  const addElectricalLines = useAppStore((s) => s.addElectricalLines)
  const addHvacLines = useAppStore((s) => s.addHvacLines)
  const addFloorsAreas = useAppStore((s) => s.addFloorsAreas)
  const floorsAreas = useAppStore((s) => s.floorsAreas)
  const addRoofAreas = useAppStore((s) => s.addRoofAreas)
  const roofAreas = useAppStore((s) => s.roofAreas)
  const plumbingLines = useAppStore((s) => s.plumbingLines)
  const electricalLines = useAppStore((s) => s.electricalLines)
  const hvacLines = useAppStore((s) => s.hvacLines)
  const circuits = useAppStore((s) => s.circuits)
  const placedObjects = useAppStore((s) => s.placedObjects)
  const visibleLayers = useAppStore((s) => s.visibleLayers)
  const planView = useFloorplanLocalStore((s) => s.planView)
  const shareCapture = useFloorplanLocalStore((s) => s.shareCapture)
  const graphPaper = useConfigStore((s) => s.graphPaper)
  const paperMetric = useConfigStore((s) => s.lengthFormat === 'decimal' && (s.activeUnit === 'mm' || s.activeUnit === 'cm' || s.activeUnit === 'm'))
  const wizardInputs = useAppStore((s) => s.wizardInputs)
  const ceilingM = useSceneConfig(wizardInputs).wallHeightM

  const gridSnapM = useConfigStore((s) => s.gridSnapM)
  const wallTraceStyle = useConfigStore((s) => s.wallTraceStyle)
  const activeUnitNow = useConfigStore((s) => s.activeUnit)
  const lengthFormatNow = useConfigStore((s) => s.lengthFormat)

  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const tracePaused = useFloorplanLocalStore((s) => s.tracePaused)
  const setTracePaused = useFloorplanLocalStore((s) => s.setTracePaused)
  const setTraceMode = useFloorplanLocalStore((s) => s.setTraceMode)
  const traceStyle = useFloorplanLocalStore((s) => s.traceStyle)
  const traceStart = useFloorplanLocalStore((s) => s.traceStart)
  const setTraceStart = useFloorplanLocalStore((s) => s.setTraceStart)
  const tracePrevDir = useFloorplanLocalStore((s) => s.tracePrevDir)
  const traceShape = useFloorplanLocalStore((s) => s.traceShape)
  const setTraceTouchDown = useFloorplanLocalStore((s) => s.setTraceTouchDown)
  const undoApp = useAppStore((s) => s.undo)
  const addUserTracedWalls = useAppStore((s) => s.addUserTracedWalls)
  const getThree = useThree((s) => s.get)
  const setOffPrintWarn = useFloorplanLocalStore((s) => s.setOffPrintWarn)
  const setPlumbNudge = useFloorplanLocalStore((s) => s.setPlumbNudge)
  const traceStroke = useFloorplanLocalStore((s) => s.traceStroke)
  const setTraceStroke = useFloorplanLocalStore((s) => s.setTraceStroke)
  const pendingWalls = useFloorplanLocalStore((s) => s.pendingWalls)
  const setPendingWalls = useFloorplanLocalStore((s) => s.setPendingWalls)
  const setHoverPixel = useFloorplanLocalStore((s) => s.setHoverPixel)
  const calibrationA = useFloorplanLocalStore((s) => s.calibrationA)
  const setCalibrationA = useFloorplanLocalStore((s) => s.setCalibrationA)
  const calibrationB = useFloorplanLocalStore((s) => s.calibrationB)
  const setCalibrationB = useFloorplanLocalStore((s) => s.setCalibrationB)
  const drag = useFloorplanLocalStore((s) => s.drag)
  const setDrag = useFloorplanLocalStore((s) => s.setDrag)
  const selectedWallIndex = useFloorplanLocalStore((s) => s.selectedWallIndex)
  const placeObjectType = useFloorplanLocalStore((s) => s.placeObjectType)
  const setPlaceObjectType = useFloorplanLocalStore((s) => s.setPlaceObjectType)
  const keepPlacing = useFloorplanLocalStore((s) => s.keepPlacing)
  const placeStairCfg = useFloorplanLocalStore((s) => s.placeStairCfg)
  const adoptDetectedWall = useAppStore((s) => s.adoptDetectedWall)
  const selectWallExclusive = useFloorplanLocalStore((s) => s.selectWallExclusive)
  const wallTrimArmed = useFloorplanLocalStore((s) => s.wallTrimArmed)
  const setWallTrimArmed = useFloorplanLocalStore((s) => s.setWallTrimArmed)
  const trimUserWallAt = useAppStore((s) => s.trimUserWallAt)
  const editMode = useFloorplanLocalStore((s) => s.editMode)
  const editHover = useFloorplanLocalStore((s) => s.editHover)
  const setEditHover = useFloorplanLocalStore((s) => s.setEditHover)
  const selectedLine = useFloorplanLocalStore((s) => s.selectedLine)
  const selectLineExclusive = useFloorplanLocalStore((s) => s.selectLineExclusive)
  const closeAllPanels = useFloorplanLocalStore((s) => s.closeAllPanels)
  const activeTraceLayer = useFloorplanLocalStore((s) => s.activeTraceLayer)
  /**
   * DRAWING WALLS IS DONE FLAT, however you got here: Draw it, the import's
   * "I'll trace them", the scale step, the Build drawer, the step chip. Only
   * some of those doors went flat, and the rest left you drawing on a print
   * tilted off into the distance with a corner you could not reach. So the
   * tool goes flat itself, once, as it starts. The 3D button still takes you
   * out of it if you want to look round.
   */
  const { size: canvasSize } = useThree()
  useEffect(() => {
    if (!traceMode || activeTraceLayer !== 'framing') return
    const fp = useFloorplanLocalStore.getState()
    if (fp.planView) return
    fp.setPlanView(true)
    const app = useAppStore.getState()
    app.setCameraPreset(planViewCamera(app.floorplanOverlay, canvasSize.width / Math.max(1, canvasSize.height)))
  // Only as drawing starts, never again mid-run.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [traceMode, activeTraceLayer])
  /** Floor and roof outlines are for tracing them, not for the built house. */
  const showAreaOutlines = planView || (traceMode && (activeTraceLayer === 'roof' || activeTraceLayer === 'floors'))
  const activeWallType = useFloorplanLocalStore((s) => s.activeWallType)
  const activeWallRole = useFloorplanLocalStore((s) => s.activeWallRole)
  const wallRoleChosen = useFloorplanLocalStore((s) => s.wallRoleChosen)
  const wallTypeChosen = useFloorplanLocalStore((s) => s.wallTypeChosen)
  const traceBand = useFloorplanLocalStore((s) => s.traceBand)
  const plumbElement = useFloorplanLocalStore((s) => s.plumbElement)
  const plumbSize = useFloorplanLocalStore((s) => s.plumbSize)
  const plumbMaterial = useFloorplanLocalStore((s) => s.plumbMaterial)
  const plumbTemp = useFloorplanLocalStore((s) => s.plumbTemp)
  const elecElement = useFloorplanLocalStore((s) => s.elecElement)
  const elecAmp = useFloorplanLocalStore((s) => s.elecAmp)
  const elecWire = useFloorplanLocalStore((s) => s.elecWire)
  const elecRole = useFloorplanLocalStore((s) => s.elecRole)
  const hvacElement = useFloorplanLocalStore((s) => s.hvacElement)
  const hvacSize = useFloorplanLocalStore((s) => s.hvacSize)
  const hvacMaterial = useFloorplanLocalStore((s) => s.hvacMaterial)
  const floorsElement = useFloorplanLocalStore((s) => s.floorsElement)
  const floorsSize = useFloorplanLocalStore((s) => s.floorsSize)
  const roofElement = useFloorplanLocalStore((s) => s.roofElement)
  const roofSize = useFloorplanLocalStore((s) => s.roofSize)
  const activeLevel = useFloorplanLocalStore((s) => s.activeLevel)

  const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
  const imageUrl = drawing ? (drawing.rasterUrl ?? drawing.previewUrl) : null
  const imageWidth = drawing?.rasterWidth ?? 1400
  const imageHeight = drawing?.rasterHeight ?? 900

  /** Height over width of the picture itself, once it has loaded. */
  const [loadedAspect, setLoadedAspect] = useState<{ url: string; aspect: number } | null>(null)
  const texture = useMemo(() => {
    if (!imageUrl) return null
    const t = new THREE.TextureLoader().load(imageUrl, (tex) => {
      const im = tex.image as { width?: number; height?: number } | undefined
      if (im?.width && im?.height) setLoadedAspect({ url: imageUrl, aspect: im.height / im.width })
    })
    t.colorSpace = THREE.SRGBColorSpace
    t.wrapS = THREE.ClampToEdgeWrapping
    t.wrapT = THREE.ClampToEdgeWrapping
    return t
  }, [imageUrl])

  useEffect(() => {
    if (!drawing || overlay.drawingId) return
    setOverlayDrawing(drawing.id)
  }, [drawing, overlay.drawingId, setOverlayDrawing])

  // Keep store in sync so ModelViewer can disable OrbitControls while tracing
  useEffect(() => {
    updateOverlay({ traceModeActive: traceMode }, false)
  }, [traceMode, updateOverlay])

  // Make sure the trace-time ink buffer exists for this drawing. It's populated
  // during processing, but a reloaded project starts with an empty cache — this
  // rebuilds it from the raster URL so snap-to-ink works without re-analysing.
  // The three fields are pulled out first so the dep list can name exactly what
  // the effect reads. Depending on `drawing` itself would re-read the raster
  // every time any unrelated field on the drawing changed — which, mid-trace,
  // is every stroke.
  const inkDrawingId = drawing?.id
  const inkStatus = drawing?.status
  const inkRasterUrl = drawing?.rasterUrl
  useEffect(() => {
    if (!inkDrawingId || inkStatus !== 'ready') return
    void ensureInkBuffer(inkDrawingId, inkRasterUrl)
  }, [inkDrawingId, inkStatus, inkRasterUrl])

  // Lock the camera whenever a gesture must own the pointer: tracing,
  // calibrating, placing an object, or dragging an overlay handle. The grid
  // never drifts while you tap points/place; zoom +/- still works (it drives
  // the controls directly). Pan/orbit resumes when you leave these modes.
  useEffect(() => {
    updateOverlay({
      // Lock the camera whenever a gesture or active mode must own the pointer:
      // any trace session (line or freehand), dragging a handle, placing an
      // object, or the guided calibration taps. Zoom +/- still works.
      // Pan/orbit resumes when you leave these modes.
      //
      // TWO FINGERS ALWAYS MOVE THE VIEW (Mitchell, 1 Dec 2026). Drawing,
      // setting the scale and placing used to lock the camera outright, so
      // pan, pinch and turn went dead and you found out halfway through a
      // wall. Now those modes only take ONE finger (and the left button) for
      // themselves — ModelViewer gives the camera two fingers, the wheel and
      // the right button. Only a handle being dragged still holds it.
      orbitLocked: drag !== null,
    }, false)
  }, [drag, traceMode, tracePaused, overlay.calibrationMode, placeObjectType, updateOverlay])

  // Safety net: a drag that releases OFF its handle/catcher (fast flick, pointer
  // leaves the window) could leave `drag` set forever — which keeps the camera
  // locked ("can't orbit, even when exploded"). A window-level pointerup/cancel
  // always clears it; the geometry was already applied live during the drag.
  useEffect(() => {
    const clear = () => { if (useFloorplanLocalStore.getState().drag) setDrag(null) }
    window.addEventListener('pointerup', clear)
    window.addEventListener('pointercancel', clear)
    return () => {
      window.removeEventListener('pointerup', clear)
      window.removeEventListener('pointercancel', clear)
    }
  }, [setDrag])

  const estimatedScale = useMemo<[number, number]>(() => {
    if (!drawing) return overlay.scale
    const widthPx = drawing.rasterWidth ?? 1400
    const heightPx = drawing.rasterHeight ?? 900
    const ratio = Math.max(0.2, Math.min(5, widthPx / Math.max(1, heightPx)))
    const mmPerPx = drawing.scaleMmPerPx ?? 8
    const widthM = Math.max(2, Math.min(80, (widthPx * mmPerPx) / 1000))
    const depthM = Math.max(2, Math.min(80, widthM / ratio))
    return [widthM, depthM]
  }, [drawing, overlay.scale])

  useEffect(() => {
    if (!drawing) return
    if (overlay.scale[0] !== DEFAULT_WIDTH || overlay.scale[1] !== DEFAULT_DEPTH) return
    updateOverlay({ scale: estimatedScale }, false)
  }, [drawing, estimatedScale, overlay.scale, updateOverlay])

  /**
   * A PRINT IS NEVER STRETCHED. Its sheet's width and depth were stored apart,
   * and nothing held them to the picture: while a photo was being read it lay
   * on the last print's shape (or the 1400x900 default), a photo with no
   * stated scale kept that shape for good, and the scale handles pulled width
   * and depth separately. A rectangle came up square. The picture's own shape
   * decides the depth, always; the width is what the scale changes.
   */
  const printAspect = drawing?.rasterWidth && drawing?.rasterHeight
    ? drawing.rasterHeight / drawing.rasterWidth
    : loadedAspect && loadedAspect.url === imageUrl ? loadedAspect.aspect : null
  useEffect(() => {
    if (!printAspect || overlay.locked) return
    const [w, d] = overlay.scale
    const want = w * printAspect
    if (Math.abs(d - want) / want > 0.005) updateOverlay({ scale: [w, want] }, false)
  }, [printAspect, overlay.scale, overlay.locked, updateOverlay])

  const width = overlay.scale[0]
  const depth = overlay.scale[1]
  const halfW = width / 2
  const halfD = depth / 2
  const rotationRad = THREE.MathUtils.degToRad(overlay.rotationDeg)
  const canEdit = overlay.calibrationMode && !overlay.locked

  /**
   * May the print wander off? Only when the workspace is genuinely unattended:
   * nothing being traced, calibrated or placed, and the print not locked down
   * for editing. Same "action locks, idle unlocks" rule the spin and the trace
   * already follow — an easter egg does not get to interrupt work.
   */
  const printMayWander =
    !traceMode && !overlay.calibrationMode && !overlay.locked && !placeObjectType
  // Edit handles scale up so they're visible/tappable — much larger on phones,
  // and a touch larger on a big overlay so the dots don't get lost on the print.
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768
  const hScale = (isMobile ? 2.6 : 1.3) * Math.max(1, Math.min(2.5, Math.max(width, depth) / 8))

  // Multi-floor: COMMITTED floor/roof areas render at their storey elevation —
  // floors on their storey deck; roofs and ceilings up on the wall top. (The live
  // rubber-band preview stays at print level so it hugs the cursor; see below.)
  const storeyHeight = ceilingM + FLOOR_ASSEMBLY_H
  const wallTop = ceilingM
  const areaElevation = (level: number, atWallTop: boolean) =>
    level * storeyHeight + (atWallTop ? wallTop : 0)

  // Multi-floor tiered tracing: the ACTIVE storey's print, the tap-catcher and
  // the LIVE previews all sit at this elevation, so you trace ON the plane the
  // geometry lands on — print and catcher coplanar. Tracing while the print sat
  // on the ground made taps land offset in perspective (you aim at the floating
  // geometry, the ray hits the lower catcher shifted toward the camera); lifting
  // the whole trace surface removes that. The elevation MATCHES where each layer
  // renders: roofs + ceiling-type floors land at the WALL TOP, everything else
  // (floor deck, walls, trades) at the storey floor — so the roof/ceiling trace
  // plane must include wallTop or you get the same offset a wall-height too low.
  // storeyHeight here equals the wall/floor layers' storeyHeight. Level 0 floor
  // tracing → 0 (unchanged).
  //
  // …but ONLY WHILE A TRACE IS ACTUALLY RUNNING. This lift exists so your taps
  // and the geometry share a plane during the run; it has no business surviving
  // the run. It used to be derived from activeTraceLayer alone, which persists
  // after you finish — so pulling a roof on the GROUND floor left the print
  // parked a full wall-height in the air afterwards, reading exactly like a
  // stuck explode. Worse, the "Plan at ground" escape hatch is only offered on
  // upper floors (activeLevel > 0), so at ground there was no way to bring it
  // back down. Idle → the print sits on its storey, where it belongs.
  const tracingAtWallTop = (traceMode || overlay.calibrationMode)
    && (activeTraceLayer === 'roof'
      || (activeTraceLayer === 'floors' && CEILING_TYPES.has(floorsElement)))
  // Trades (plumbing/electrical/HVAC) trace on the print plane — they render by
  // BAND (under-floor/in-wall/ceiling), not by storey level, so they must NOT
  // lift with the now-persistent activeLevel. Otherwise, after any multi-floor
  // work the trade catcher/preview floats up to a storey while the committed run
  // stays at ground → you tap a floating plane and the line lands elsewhere
  // ("trades tracing not working"). Walls/floors/roof still lift to where they render.
  const tradeLayer = activeTraceLayer === 'plumbing'
    || activeTraceLayer === 'electrical'
    || activeTraceLayer === 'hvac'
  const traceElevation = tradeLayer ? 0 : areaElevation(activeLevel, tracingAtWallTop)

  // THE PRINT GOES OPAQUE OVER A DECK.
  //
  // "The print disappears when I pull a floor" was not the print being buried —
  // it sits 10mm above the sheets, so lifting it would change nothing. It is
  // CONTRAST. The plan is drawn at ~65% so you can see the workspace through it,
  // which reads perfectly against the dark grid and washes out to nothing against
  // opaque cream plywood. And you are usually still tracing walls onto that plan
  // when the deck goes down, so losing it right then is the worst moment.
  //
  // Boosted only WHILE YOU ARE TRACING, though. The first version of this pushed
  // the print opaque whenever a deck sat under it, which fixed reading the plan
  // and broke seeing the floor: an opaque plan 10mm above the sheets hides the
  // plywood you just laid. You cannot want both at once, and which one you want
  // is decided by what you are doing — tracing means read the plan, idle means
  // look at the building. So the boost lasts exactly as long as the trace does.
  const deckUnderPrint = floorsAreas.some((a) => (a.level ?? 0) === activeLevel)
  const readingPlan = traceMode || overlay.calibrationMode
  const printOpacity = deckUnderPrint && readingPlan
    ? Math.max(overlay.opacity, 0.95)
    : overlay.opacity

  /** How far the sheet sits below the slab, once there is a slab. 0 while
   *  tracing or calibrating, so a tap always lands on the plane you can see. */
  const printDrop = usePrintDrop()

  const planeLocalToWorld = useCallback((pixel: [number, number]): [number, number, number] => {
    const localX = ((pixel[0] / imageWidth) - 0.5) * width
    const localZ = ((pixel[1] / imageHeight) - 0.5) * depth
    const rotated = new THREE.Vector3(localX, 0.03, localZ).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotationRad)
    return [overlay.position[0] + rotated.x, 0.03, overlay.position[1] + rotated.z]
  }, [depth, imageHeight, imageWidth, overlay.position, rotationRad, width])

  // Same mapping, lifted to the active storey — used ONLY for the live trace
  // surface (rubber-band previews + anchor dot). Committed overlays (trade lines,
  // selected-wall highlight, violations) keep using planeLocalToWorld at print
  // level so they don't jump storeys when you change the active floor.
  const planeLocalToTrace = useCallback((pixel: [number, number]): [number, number, number] => {
    const p = planeLocalToWorld(pixel)
    return [p[0], p[1] + traceElevation, p[2]]
  }, [planeLocalToWorld, traceElevation])

  const worldToPixel = (point: THREE.Vector3): [number, number] => {
    const translated = new THREE.Vector3(point.x - overlay.position[0], 0, point.z - overlay.position[1])
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), -rotationRad)
    const px = ((translated.x / width) + 0.5) * imageWidth
    const py = ((translated.z / depth) + 0.5) * imageHeight
    return [
      Math.max(0, Math.min(imageWidth, px)),
      Math.max(0, Math.min(imageHeight, py)),
    ]
  }

  // Same mapping but WITHOUT clamping to the print's raster bounds. Floors and
  // roofs can be pulled past the edge of the drawing (lay a deck "for miles"),
  // so their corners must not snap back to the image edge the way wall/trace
  // points do — that edge-clamp was building the floor short on the far side.
  const worldToPixelRaw = (point: THREE.Vector3): [number, number] => {
    const translated = new THREE.Vector3(point.x - overlay.position[0], 0, point.z - overlay.position[1])
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), -rotationRad)
    return [((translated.x / width) + 0.5) * imageWidth, ((translated.z / depth) + 0.5) * imageHeight]
  }
  /** Everything pulls freely past the print — the print line is the source of
   *  truth (trace snaps ONTO it), but the user can deliberately pull past it
   *  ("miles away") when they want, and trades originate OUTSIDE the footprint
   *  (service entrance). Snapping reins you in near a line; nothing clamps you. */
  const toPixel = (point: THREE.Vector3): [number, number] => worldToPixelRaw(point)

  // Where a trace/calibration tap lands, computed from the pointer RAY against a
  // mathematical horizontal plane at the trace elevation — never from the catcher
  // mesh's own intersection.
  //
  // MEASURED: the catcher's reported `event.point` was degenerate — across taps
  // at very different screen positions its z stayed exactly 0.00 while its y
  // swung -7.37 → +5.83. Since toPixel reads only x and z, every tap on the plan
  // collapsed onto ONE line, pixel Y pinned at imageHeight/2 (450 of 900). You
  // could only ever draw the single horizontal wall through the middle of the
  // print — on EVERY storey, which is why this read as "can't trace on floor 2".
  //
  // The exact reason that intersection is degenerate is NOT established; changing
  // the mesh's rotation did not affect it. So rather than depend on it at all,
  // derive the point from the pointer ray against a plane we define ourselves.
  // Verified after: pixel Y varies with the tap (679, -113, 598) and a VERTICAL
  // wall traces correctly, which was impossible before. Same approach as
  // rayToWall for placement.
  const rayToTracePlane = (e: ThreeEvent<PointerEvent>): THREE.Vector3 | null => {
    const y = traceElevation + 0.03   // the catch height the catcher is meant to sit at
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y)
    const p = new THREE.Vector3()
    return e.ray.intersectPlane(plane, p) ? p : null
  }

  /** Where a screen point lands on the drawing, from the camera itself. */
  const screenToPixel = (e: { clientX: number; clientY: number }): [number, number] | null => {
    const { camera, gl } = getThree()
    const r = gl.domElement.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) return null
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    const rc = new THREE.Raycaster()
    rc.setFromCamera(ndc, camera)
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(traceElevation + 0.03))
    const q = new THREE.Vector3()
    return rc.ray.intersectPlane(plane, q) ? toPixel(q) : null
  }

  const traceWorldPoints = useMemo(
    () => traceStroke.map(planeLocalToTrace),
    [traceStroke, planeLocalToTrace],
  )

  // A floor area's 4 pixel corners → a closed world-space rectangle loop.
  const floorsRectWorld = useCallback((x1: number, y1: number, x2: number, y2: number) =>
    ([[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]] as [number, number][])
      .map(planeLocalToWorld) as [number, number, number][],
  [planeLocalToWorld])

  /**
   * THE WALLS YOU DREW — DECLARED ABOVE THE HANDLERS THAT READ THEM.
   *
   * This memo used to sit 500 lines further down, next to the pick meshes,
   * while `onDragMove` below reached back up for it. That runs fine — the
   * handler only fires long after the body has finished — but it reads as a
   * use-before-declare, and the React compiler will not compile past one. It
   * gave up on this component entirely ("existing memoization could not be
   * preserved"), so the biggest file in the viewport was also the only one
   * getting none of the compiler's memoisation. On an EliteBook that is the
   * file you least want hand-rolled.
   *
   * Declared where its first reader can see it. Nothing else changed.
   */
  const userWalls = useMemo(
    () => (drawing ? drawing.parsedWalls.filter((w) => w.source === 'user') : []),
    [drawing],
  )
  /** User-wall indices on the storey being drawn, for the numbers on the walls. */
  const levelWallIdx = useMemo(
    () => userWalls.map((w, i) => ((w.level ?? 0) === activeLevel ? i : -1)).filter((i) => i >= 0),
    [userWalls, activeLevel],
  )

  // ─── drag handlers ─────────────────────────────────────────────────────

  const applyMove = (dx: number, dz: number) => {
    updateOverlay({
      position: [
        snap(overlay.position[0] + dx, overlay.snapToGrid, gridSnapM),
        snap(overlay.position[1] + dz, overlay.snapToGrid, gridSnapM),
      ],
    }, false)
  }

  const applyScale = (dWidth: number, dDepth: number) => {
    if (printAspect) {
      // Evenly: whichever way the handle went further sets the size.
      const dw = Math.abs(dWidth) >= Math.abs(dDepth) / printAspect ? dWidth : dDepth / printAspect
      const w = Math.max(0.5, snap(width + dw, overlay.snapToGrid, gridSnapM))
      updateOverlay({ scale: [w, w * printAspect] }, false)
      return
    }
    updateOverlay({
      scale: [
        Math.max(0.5, snap(width + dWidth, overlay.snapToGrid, gridSnapM)),
        Math.max(0.5, snap(depth + dDepth, overlay.snapToGrid, gridSnapM)),
      ],
    }, false)
  }

  // Wall edit (select/nudge/drag) is allowed whenever we're not tracing,
  // calibrating, or placing — a different gate than the calibration-only canEdit.
  const canEditWalls = !traceMode && !overlay.calibrationMode && !placeObjectType && !overlay.locked

  /**
   * FREE MOVE FOR WALLS — Mitchell, 26 Oct 2026: "select it and just move it
   * with a drag." A wall drag used to scale raw screen movement by a constant,
   * so the wall slid at its own speed in screen directions whatever the camera
   * was doing, and nothing stopped the camera orbiting underneath. Now it
   * follows the point on the floor under your finger, and the camera holds
   * still for the drag (the gesture lock ModelViewer drops on release).
   */
  const wallBaseY = (wallIndex: number | undefined) =>
    ((wallIndex != null ? userWalls[wallIndex]?.level : 0) ?? 0) * storeyHeight

  const onDragStart = (event: ThreeEvent<PointerEvent>, next: DragState) => {
    const isWall = next.kind === 'wall' || next.kind === 'wall-end'
    if (isWall ? !canEditWalls : !canEdit) return
    event.stopPropagation()
    checkpointHistory()
    if (isWall) {
      wallDragGround.current = rayToGround(event, wallBaseY(next.wallIndex))
      wallDragStart.current = { ground: wallDragGround.current?.clone() ?? null, walls: userWalls.map((w) => ({ ...w })) }
      useFloorplanLocalStore.getState().setGestureLock(true)
    }
    setDrag(next)
  }

  // Convert a WORLD-space delta (metres) into an image-PIXEL delta, undoing the
  // overlay rotation/scale — so a wall drag tracks the cursor on the print.
  const worldDeltaToPixel = (dx: number, dz: number): [number, number] => {
    const v = new THREE.Vector3(dx, 0, dz).applyAxisAngle(new THREE.Vector3(0, 1, 0), -rotationRad)
    return [(v.x / width) * imageWidth, (v.z / depth) * imageHeight]
  }

  const onDragMove = (event: ThreeEvent<PointerEvent>) => {
    if (!drag) return
    event.stopPropagation()
    const dx = event.movementX * 0.03
    const dz = event.movementY * 0.03
    if (drag.kind === 'move') { applyMove(dx, dz); return }
    if (drag.kind === 'rotate') { updateOverlay({ rotationDeg: overlay.rotationDeg + event.movementX * 0.5 }, false); return }
    if (drag.kind === 'corner') { applyScale((drag.signX ?? 1) * dx, (drag.signZ ?? 1) * dz); return }
    if (drag.kind === 'edge') { applyScale((drag.axis === 'x' ? dx : 0), (drag.axis === 'z' ? dz : 0)); return }
    // Wall drags: slide the wall, or move a corner — the walls joined to it
    // go with it (services/drawSystem: slidWall, movedCorner), measured from
    // where the drag began so nothing creeps.
    if ((drag.kind === 'wall' || drag.kind === 'wall-end') && drawing && drag.wallIndex != null) {
      const st = wallDragStart.current
      const w0 = st?.walls[drag.wallIndex]
      if (!st || !w0) return
      const g = rayToGround(event, wallBaseY(drag.wallIndex))
      if (!g || !st.ground) return
      const [dpx, dpy] = worldDeltaToPixel(g.x - st.ground.x, g.z - st.ground.z)
      // Only walls on the same storey are joined to this one.
      const lvl = w0.level ?? 0
      const idx = st.walls.map((w, i) => ((w.level ?? 0) === lvl ? i : -1)).filter((i) => i >= 0)
      const same = idx.map((i) => st.walls[i])
      const me = idx.indexOf(drag.wallIndex)
      let changed: Map<number, ParsedWall>
      if (drag.kind === 'wall') {
        const flush = flushMove(w0, [dpx, dpy], reachNow() / scaleAt([w0.x1, w0.y1]).pxPerPrintPx)
        setMoveStack(flush.below)
        changed = slidWall(same, me, { x: flush.v[0], y: flush.v[1] }, 1)
      } else {
        const at = drag.end === 'start' ? { x: w0.x1, y: w0.y1 } : { x: w0.x2, y: w0.y2 }
        // The corner lands where the drawing system says: on an end or a wall,
        // or held square to the wall it is on.
        const fixed = drag.end === 'start' ? { x: w0.x2, y: w0.y2 } : { x: w0.x1, y: w0.y1 }
        const others = same.filter((_, k) => k !== me)
        const q = snapDrawPoint({ x: at.x + dpx, y: at.y + dpy }, {
          from: fixed, ends: endsOf(others).filter((e) => Math.hypot(e.x - at.x, e.y - at.y) > 1),
          lines: segsOf(others).filter((sg) => Math.hypot(sg.a.x - at.x, sg.a.y - at.y) > 1 && Math.hypot(sg.b.x - at.x, sg.b.y - at.y) > 1),
          tol: reachNow() / scaleAt([at.x, at.y]).pxPerPrintPx,
          square: useFloorplanLocalStore.getState().squareWalls,
        }).point
        changed = movedCorner(same, at, q, 1)
      }
      // One write for the lot, so what hangs on these walls is carried once.
      const batch: Array<[number, { x1: number; y1: number; x2: number; y2: number }]> = []
      for (const [k, w] of changed) {
        const cur = userWalls[idx[k]]
        if (cur && (cur.x1 !== w.x1 || cur.y1 !== w.y1 || cur.x2 !== w.x2 || cur.y2 !== w.y2)) {
          batch.push([idx[k], { x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }])
        }
      }
      // Walls that moved back to where they started (the drag reversed).
      idx.forEach((ui, k) => {
        if (changed.has(k)) return
        const w = st.walls[ui], cur = userWalls[ui]
        if (cur && (cur.x1 !== w.x1 || cur.y1 !== w.y1 || cur.x2 !== w.x2 || cur.y2 !== w.y2)) {
          batch.push([ui, { x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }])
        }
      })
      moveUserWalls(drawing.id, batch)
    }
  }

  const onDragEnd = (event: ThreeEvent<PointerEvent>) => {
    if (!drag) return
    event.stopPropagation()
    wallDragGround.current = null
    setMoveStack(null)
    setDrag(null)
  }

  // ─── trace / calibration pointer handlers ──────────────────────────────

  // Tap-vs-drag threshold. A touch finger wanders FAR more than a mouse on a
  // "tap", so a tight 9px slop made taps read as drags and points never dropped
  // — the core "touches don't work" bug. Give touch a much larger slop.
  const TAP_MOVE_PX = DRAW.TAP_SLOP_MOUSE_PX
  const TAP_MOVE_TOUCH_PX = DRAW.TAP_SLOP_TOUCH_PX
  const pointerDownScreen = useRef<{ x: number; y: number } | null>(null)
  // Last committed tap (screen space + time) — a quick second tap nearby is a
  // double-tap that ENDS the run, so the rubber-band cursor stops trailing you.
  const lastTapRef = useRef<{ t: number; x: number; y: number; count: number } | null>(null)

  /**
   * DRAG A WALL. The stretchy arrow follows a finger, so letting go should put
   * the wall there. It did not: a drag counted as moving the camera and was
   * thrown away on release, so on a phone — no hover, nothing between taps — the
   * arrow never had anything to stretch to. Looking straight down while drawing
   * walls the camera does not move on one finger anyway, so the drag is free:
   * press, stretch, let go, and the wall is down; the next drag carries on from
   * its end. Two fingers are still pinch and nothing else.
   */
  const pressPixel = useRef<[number, number] | null>(null)
  /** The anchor was dropped by this drag, so a pinch can take it back. */
  const dragAnchored = useRef(false)
  /**
   * THE PRESS IS ON A DOT: the run's current point, or (with no run going) the
   * end of a wall already drawn. Only a drag that starts there draws a wall.
   * Any drag used to: a finger that rolled or slid on its way to a tap put a
   * wall down from the last point to wherever it lifted, and a few of those in a
   * row were a zig-zag of walls nobody meant.
   */
  const pressOnDot = useRef(false)
  /** A press slid off its spot to aim with the loupe: its lift places the point. */
  const touchAiming = useRef(false)
  /** Where the last point was put down, as tapped (before any snap). */
  const lastRawTap = useRef<[number, number] | null>(null)
  /** The loupe comes up once a press is HELD, not on a quick tap or click. */
  const loupeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dropLoupeTimer = () => { if (loupeTimer.current) { clearTimeout(loupeTimer.current); loupeTimer.current = null } }
  /** AIMING WITH THE LOUPE, A FINGER PULLS LIKE A MOUSE. The finger's wide
   *  reach is for a blind tap; once the loupe shows the point, that reach only
   *  drags the point onto lines you were aiming beside, and on a busy print it
   *  hopped from line to line. Set when the loupe comes up, cleared on the next
   *  press (not on lift), so the corner lands where the loupe showed it. */
  const fineAim = useRef(false)
  const showLoupe = () => { fineAim.current = true; setTraceTouchDown(true) }
  const fingers = useRef(new Set<number>())
  const pinched = useRef(false)
  useEffect(() => {
    // EVERYTHING IN THE CAPTURE PHASE. The chips on the drawing (length, angle,
    // Done) stop pointer events natively, so a finger lifted over one never
    // bubbled up here: its id stayed in the set, every later touch counted as
    // a second finger, and every tap was thrown away as a pinch — the drawing
    // went dead after a few tries. Same with the press point: left set, the
    // next plain mouse move read as a drag and dropped a corner from nowhere.
    // A new primary pointer means every earlier one is gone, whatever we heard.
    const down = (e: PointerEvent) => {
      if (e.isPrimary) { fingers.current.clear(); pinched.current = false }
      fingers.current.add(e.pointerId)
      if (fingers.current.size > 1) pinched.current = true
    }
    const up = (e: PointerEvent) => {
      fingers.current.delete(e.pointerId)
      if (fingers.current.size > 0) return
      // After the canvas has had this lift: nothing is pressed any more.
      setTimeout(() => {
        if (fingers.current.size > 0) return
        pinched.current = false
        pointerDownScreen.current = null
        useFloorplanLocalStore.getState().setTraceTouchDown(false)
      }, 0)
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
    }
  }, [])
  const dragDrawsWalls = () =>
    traceMode && !tracePaused && traceStyle === 'line' && activeTraceLayer === 'framing' && planView

  // Press: remember where the finger landed so pointer-up can tell a tap (place
  // a point) from a drag (the user moved the camera — OrbitControls handled it).
  // Freehand is the exception: it draws WITH the drag, so it starts on press.
  const handleWorkspacePointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (!drawing || (!traceMode && !overlay.calibrationMode)) return
    // Something picked from the Place list mid-drawing: the press is its, not
    // a wall's. Not stopped, so it reaches the placing catcher behind.
    if (placeObjectType) return
    if (traceMode && drawStubs) {
      stubPress.current = event.nativeEvent.isPrimary ? { sx: event.nativeEvent.clientX, sy: event.nativeEvent.clientY } : null
      return
    }
    if (traceMode && drawRooms) { roomsDown(event.nativeEvent); return }
    if (traceMode && drawBalcony) { balDown(event.nativeEvent); return }
    if (traceMode && drawSuites) { balDown(event.nativeEvent); return }
    if (traceMode && drawEditing) {
      event.stopPropagation()
      if (!event.nativeEvent.isPrimary) { editUp(); return }
      const px = screenToPixel(event.nativeEvent) ?? toPixel(rayToTracePlane(event) ?? event.point)
      editDown(event.nativeEvent, px)
      return
    }
    pointerDownScreen.current = { x: event.nativeEvent.clientX, y: event.nativeEvent.clientY }
    // From the screen position, not the event's ray: a press on a mark that
    // is already drawn (the corner you just put down) came with a ray that
    // missed the drawing entirely, so the press landed somewhere else.
    pressPixel.current = screenToPixel(event.nativeEvent) ?? toPixel(rayToTracePlane(event) ?? event.point)
    dragAnchored.current = false
    pressOnDot.current = false
    touchAiming.current = false
    fineAim.current = false
    if (pressPixel.current) {
      const pp = pressPixel.current
      const k = scaleAt(pp).pxPerPrintPx
      const reach = reachNow() * 1.5
      if (traceStart) pressOnDot.current = Math.hypot(pp[0] - traceStart[0], pp[1] - traceStart[1]) * k <= reach
      else pressOnDot.current = endsOf(traceRefs().refWalls.filter((w) => w.source === 'user'))
        .some((e) => Math.hypot(pp[0] - e.x, pp[1] - e.y) * k <= reach)
    }
    const wallsLayer = traceMode && !tracePaused && traceStyle === 'line' && activeTraceLayer === 'framing'
    // A DRAG FROM THE DOT DRAWS THE NEXT WALL. Pressing on the run's current
    // corner used to pick it back up (the last wall came off, or a lone first
    // point followed the finger), so on a touchscreen starting a wall from the
    // dot dragged the dot away from the corner it had just joined. Undo takes a
    // wall back; corners are dragged once the run is done.
    if (wallsLayer) {
      // THE SAME LOUPE FOR A FINGER, A MOUSE AND A TOUCHPAD: the point is drawn
      // magnified above the press once it is held. A quick tap or click places
      // its corner with no loupe flashing up; hold, or slide to aim, and it shows.
      setHoverPixel(pressPixel.current)
      dropLoupeTimer()
      loupeTimer.current = setTimeout(() => {
        loupeTimer.current = null
        if (pointerDownScreen.current) showLoupe()
      }, LOUPE_HOLD_MS)
      // No long-press to finish: the loupe asks you to hold still and aim,
      // and holding still used to end the run under you. Done, the last point
      // or the first point finish it.
    }
    if (traceMode && traceStyle === 'freehand') {
      event.stopPropagation()
      const pixel = worldToPixel(rayToTracePlane(event) ?? event.point)
      setTraceStroke([pixel])
      setHoverPixel(pixel)
    }
  }

  // Snap a fresh trade run's start onto the nearest existing node of the same
  // trade, so you can BRANCH/split off an existing run (e.g. tap by the panel or
  // a junction box and circuit a room back to it). No node nearby → tap as-is.
  const snapTradeStart = (pixel: [number, number]): [number, number] => {
    const lines = activeTraceLayer === 'plumbing' ? plumbingLines
      : activeTraceLayer === 'electrical' ? electricalLines
      : activeTraceLayer === 'hvac' ? hvacLines : []
    let best = 14, snapped = pixel   // px snap radius
    for (const l of lines) {
      for (const [nx, ny] of [[l.x1, l.y1], [l.x2, l.y2]] as const) {
        const d = Math.hypot(pixel[0] - nx, pixel[1] - ny)
        if (d < best) { best = d; snapped = [nx, ny] }
      }
    }
    return snapped
  }

  // Flag an upper-floor wall that landed near — but not lined up with — a wall
  // on the storey below. Within ~snap range it already auto-aligned; clearly far
  // is a deliberately different layout; the in-between band is the "did you mean
  // to be off?" case worth surfacing. Sets a nudge with the lined-up target.
  const maybeNudgePlumb = (wall: ParsedWall, userIndex: number) => {
    if (!drawing || activeLevel <= 0) return
    // Only the EXTERIOR shell is expected to stack plumb and inline, so only an
    // exterior wall gets nudged, and only against exterior walls below. Interior
    // partitions legitimately move between storeys (stairs and their opening
    // reshape the floor), so flagging those as "off" was noise on real layouts.
    if (wall.wallRole !== 'exterior-bearing') { setPlumbNudge(null); return }
    const below = drawing.parsedWalls.filter((w) => w.source === 'user'
      && (w.level ?? 0) === activeLevel - 1
      && w.wallRole === 'exterior-bearing')
    if (below.length === 0) return
    const wdx = wall.x2 - wall.x1, wdy = wall.y2 - wall.y1
    if (Math.hypot(wdx, wdy) < 1) return
    const wmx = (wall.x1 + wall.x2) / 2, wmy = (wall.y1 + wall.y2) / 2
    const angleDiff = (ax: number, ay: number, bx: number, by: number) => {
      let d = Math.abs(Math.atan2(ay, ax) - Math.atan2(by, bx)) * (180 / Math.PI)
      d %= 180
      return d > 90 ? 180 - d : d
    }
    const NEAR_PX = 42 // already auto-snapped within this
    const FAR_PX = 110 // beyond this it's a genuinely different layout
    let best: { off: number; target: { x1: number; y1: number; x2: number; y2: number } } | null = null
    for (const b of below) {
      const bdx = b.x2 - b.x1, bdy = b.y2 - b.y1
      const blen2 = bdx * bdx + bdy * bdy
      if (blen2 < 1 || angleDiff(wdx, wdy, bdx, bdy) > 12) continue
      const t = ((wmx - b.x1) * bdx + (wmy - b.y1) * bdy) / blen2
      if (t < -0.1 || t > 1.1) continue // doesn't overlap the wall below
      const off = Math.hypot(wmx - (b.x1 + t * bdx), wmy - (b.y1 + t * bdy))
      if (off <= NEAR_PX || off > FAR_PX) continue
      if (!best || off < best.off) {
        const proj = (px: number, py: number) => {
          const tt = ((px - b.x1) * bdx + (py - b.y1) * bdy) / blen2
          return { x: b.x1 + tt * bdx, y: b.y1 + tt * bdy }
        }
        const a = proj(wall.x1, wall.y1), e = proj(wall.x2, wall.y2)
        best = { off, target: { x1: a.x, y1: a.y, x2: e.x, y2: e.y } }
      }
    }
    // Set when off, or clear any stale nudge when this wall is fine.
    if (best) {
      const mmPerPx = drawing.scaleMmPerPx ?? 8
      setPlumbNudge({ drawingId: drawing.id, userIndex, offMm: Math.round(best.off * mmPerPx), target: best.target })
    } else {
      setPlumbNudge(null)
    }
  }

  /**
   * Stamp the wall with what it is and put it in the drawing. Shared by a
   * tapped end and a TYPED length, so a wall whose length was typed is the same
   * wall in every way but where its end came from. `onPrint` is whether it
   * locked onto a printed line — if not, and it lands off the sheet, ask.
   */
  /** Stamp a wall with what it is: role from where it was drawn unless one was
   *  picked, stud size from the role unless one was picked, and the storey. */
  const stampWall = (base: ParsedWall): ParsedWall => {
    // Stamp the picked framing/role/material onto the wall so the build frames
    // (or, for CMU, leaves solid) and renders it as chosen — not always wood.
    // ROLE COMES FROM WHERE YOU DREW IT, unless you have picked one by hand.
    // The picker defaults to exterior-bearing, so stamping it blindly labelled
    // every partition an exterior bearing wall — which then got sheathed,
    // carried up a storey, and framed in 2x8. A wall along the edge of what you
    // have traced so far is exterior; one across the middle is interior.
    const roleForWall = wallRoleChosen
      ? activeWallRole
      : inferWallRole(base, userWalls)
    // Stud size follows the role unless it too was picked by hand, so an
    // inferred interior wall gets 2x4 rather than the exterior 2x8.
    const framingType = wallTypeChosen ? activeWallType : defaultWallTypeForRole(roleForWall)
    const isMasonry = framingType === 'cmu' || framingType === 'concrete'
    return {
      ...base,
      framingType,
      wallRole: roleForWall,
      // FROM THE SIZE IT GOT, NOT THE PICKER'S. This read `activeWallType`,
      // the picker's untouched default (2x8), even when nobody picked one — so
      // an inferred 2x4 partition was a 2x4 to the 3D walls and the cut list
      // (which read framingType) and a 2x8 to the materials estimate and the
      // construction engine (which read this). One wall, two sizes.
      wallType: FRAMING_TO_WALLTYPE[framingType] ?? base.wallType,
      exteriorMaterial: isMasonry ? 'concrete' : roleForWall === 'exterior-bearing' ? 'stucco' : 'drywall',
      roleByHand: wallRoleChosen,
      sizeByHand: wallTypeChosen,
      level: activeLevel,
    }
  }

  /**
   * THE LAST WALL OF THE RUN, kept so it can still be bent into an arc (drag
   * its middle) or taken back with Undo. `walls` is how many walls it went in
   * as one undo step — straight, or one wall per bay once bent — so a bend or
   * an Undo only ever replaces exactly that wall.
   */
  type Leg = { start: [number, number]; end: [number, number]; prevDir: [number, number] | null; bulge: number }
  const lastLeg = useRef<Leg | null>(null)
  /** The same, as state, for drawing its bend ring. */
  const [legShown, setLegShown] = useState<Leg | null>(null)
  const setLeg = (v: Leg | null) => { lastLeg.current = v; setLegShown(v) }
  // The Undo at the top takes walls off without going through the run, so a
  // remembered last wall can be gone. Forget it then — bending or grabbing it
  // would have taken a DIFFERENT wall off in its place.
  useEffect(() => {
    const leg = lastLeg.current
    if (!leg) return
    const there = userWalls.some((w) => (w.level ?? 0) === activeLevel && Math.hypot(w.x2 - leg.end[0], w.y2 - leg.end[1]) < 1e-6)
    if (!there) setLeg(null)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userWalls, activeLevel])

  /**
   * Stamp the wall with what it is and put it in the drawing. Shared by a
   * tapped end and a TYPED length, so a wall whose length was typed is the same
   * wall in every way but where its end came from. `onPrint` is whether it
   * locked onto a printed line — if not, and it lands off the sheet, ask.
   */
  const commitWall = (base: ParsedWall, start: [number, number], onPrint: boolean) => {
    if (!drawing) return
    const wall = stampWall(base)
    // New wall is appended last among user walls, so its user-index is the
    // count before the add — captured for the "line it up?" nudge below.
    const newUserIndex = drawing.parsedWalls.filter((w) => w.source === 'user').length
    addUserTracedWall(drawing.id, wall, { exact: true })
    addTrace({ points: [start, [wall.x2, wall.y2]], timestamp: Date.now() })
    // Off the print? If the wall's midpoint lands outside the plan image and it
    // didn't snap to a print line, gently ask whether that was intended.
    const rw = drawing.rasterWidth ?? 1400
    const rh = drawing.rasterHeight ?? 900
    const mx = (wall.x1 + wall.x2) / 2, my = (wall.y1 + wall.y2) / 2
    const m = 24
    if (!onPrint && !isDrawnSheet(drawing) && (mx < -m || my < -m || mx > rw + m || my > rh + m)) {
      setOffPrintWarn(true)
    } else {
      // Floors stack: if this upper-floor wall landed near — but not lined up
      // with — a wall on the storey below, surface a "line it up?" prompt. The
      // app knows floors are normally plumb and flags the drift; the user
      // decides whether to snap it or keep the offset on purpose.
      maybeNudgePlumb(wall, newUserIndex)
    }
    const L = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) || 1
    const dir: [number, number] = [(wall.x2 - wall.x1) / L, (wall.y2 - wall.y1) / L]
    setLeg({
      start: [wall.x1, wall.y1], end: [wall.x2, wall.y2],
      prevDir: useFloorplanLocalStore.getState().tracePrevDir, bulge: 0,
    })
    // The end just drawn is the next start; the wall just drawn is what the
    // next one is held square or straight on to.
    setTraceStart([wall.x2, wall.y2], dir)
  }

  /** Several walls in one step (a circle, an arc): stamped, added, one undo. */
  const commitWalls = (bases: ParsedWall[]) => {
    if (!drawing || bases.length === 0) return
    addUserTracedWalls(drawing.id, bases.map(stampWall))
  }

  /** The screen size of a print pixel where the pointer is — the drawing
   *  system's reach is in screen pixels, so a finger's width means the same
   *  thing at any zoom. */
  const scaleAt = (pixel: [number, number]) => {
    const { camera, size } = getThree()
    const v = new THREE.Vector3()
    const sc = (p: [number, number, number]) => { v.set(p[0], p[1], p[2]).project(camera); return [(v.x + 1) / 2 * size.width, (1 - v.y) / 2 * size.height] }
    const a = sc(planeLocalToTrace(pixel))
    const bx = sc(planeLocalToTrace([pixel[0] + 50, pixel[1]]))
    const by = sc(planeLocalToTrace([pixel[0], pixel[1] + 50]))
    const pxPerPrintPx = Math.max(1e-3, (Math.hypot(bx[0] - a[0], bx[1] - a[1]) + Math.hypot(by[0] - a[0], by[1] - a[1])) / 100)
    const worldPerPrintPx = width / imageWidth
    return { pxPerPrintPx, worldPerScreenPx: worldPerPrintPx / pxPerPrintPx }
  }

  /** The walls a wall being drawn can land on: the print's own (detected) and
   *  the ones drawn on this storey; plus, for an exterior wall upstairs, the
   *  lines that put it flush with the outside face of the walls below
   *  (services/stacking). */
  const traceRefs = () => {
    if (!drawing) return { refWalls: [] as ParsedWall[], stack: [] as ReturnType<typeof stackLines> }
    // Snap only against the PRINT lines + walls on the SAME storey, so a
    // 2nd-floor wall snaps to the plan and to its own level — never to the
    // ground-floor wall directly beneath it (same footprint, other level).
    const refWalls = drawing.parsedWalls.filter(
      (w) => (w.source ?? 'auto') !== 'user' || (w.level ?? 0) === activeLevel,
    )
    // STRAIGHT UP AND FLUSH. An exterior wall upstairs is offered the outside
    // face of the exterior wall below, as firmly as a wall you drew: come near
    // it and the wall lands flush, carry on past and it lets go (a build-out).
    // Interior partitions do not stack — a second floor has stairs, and that
    // opening alone changes the layout. Detected walls count: the shell below
    // is the shell however it got there.
    const exteriorNow = (activeWallRole ?? 'exterior-bearing').startsWith('exterior')
    const framing = wallTypeChosen ? activeWallType : defaultWallTypeForRole('exterior-bearing')
    const stack = activeLevel > 0 && exteriorNow
      ? stackLines(drawing.parsedWalls, activeLevel, wallThicknessM(framing), drawing.scaleMmPerPx)
      : []
    return { refWalls, stack }
  }

  /** THE ONE SNAP. The preview and the tap that commits both call this. */
  const snapTrace = (pixel: [number, number]): DrawSnap => {
    const { refWalls, stack } = traceRefs()
    const st = useFloorplanLocalStore.getState()
    const from = st.traceStart
    const reach = fineAim.current ? Math.min(reachNow(), DRAW.REACH_MOUSE_PX) : reachNow()
    const tol = reach / scaleAt(pixel).pxPerPrintPx
    // What this run is repeating: the next wall is offered at the length the
    // last walls repeat, and parallel to a direction the run already used.
    const mine = refWalls.filter((w) => w.source === 'user')
    const { repeatLen, runDirs } = repeatsOf(mine, from ? { x: from[0], y: from[1] } : null, tol)
    const snap = snapDrawPoint({ x: pixel[0], y: pixel[1] }, {
      repeatLen,
      runDirs,
      from: from ? { x: from[0], y: from[1] } : null,
      prevDir: st.tracePrevDir ? { x: st.tracePrevDir[0], y: st.tracePrevDir[1] } : null,
      runStart: st.traceRunStart && from ? { x: st.traceRunStart[0], y: st.traceRunStart[1] } : null,
      // Your own walls pull at full reach; the print's at a shorter one.
      ends: [...endsOf(refWalls.filter((w) => w.source === 'user')), ...stack.flatMap((l) => [l.seg.a, l.seg.b])],
      lines: [...segsOf(refWalls.filter((w) => w.source === 'user')), ...stack.map((l) => l.seg)],
      printEnds: endsOf(refWalls.filter((w) => w.source !== 'user')),
      printLines: segsOf(refWalls.filter((w) => w.source !== 'user')),
      tol,
      square: st.squareWalls,
    })
    const below = stack.length ? stackedAt(snap.point, stack) : null
    return below ? { ...snap, stackGuide: below } : snap
  }

  /** Finish the run where it is: no wall, the anchor lifts, the band stops. */
  const endRun = () => {
    setTraceStart(null); setTracePaused(false); setHoverPixel(null)
    lastTapRef.current = null
    setLeg(null)
  }

  // ─── ✎ EDIT: walls already drawn ───────────────────────────────────────
  //
  // With Edit on, a tap picks a wall you drew instead of starting one. Picked:
  // drag an end dot and the wall swings about its other end (the walls joined
  // there follow, nothing held square); press anywhere else along it and drag,
  // and it is cut there and the new corner comes out with the finger, so part
  // of it goes on an angle. Its angle can be typed, and it can be deleted.
  const [editPick, setEditPick] = useState<number | null>(null)
  const [editLive, setEditLive] = useState<{ at: [number, number]; text: string } | null>(null)
  type EditPress = {
    /** end: drag an end; cut: bend it where pressed (Square off); move: slide the whole wall (Square on). */
    kind: 'end' | 'cut' | 'move'
    /** Screen point of the press, to tell a tap from a drag. */
    sx: number; sy: number
    /** The corner being moved (print px). */
    at: [number, number]
    /** The end that stays put. */
    fixed: [number, number]
    /** User walls when the drag began, for measuring from. */
    start: ParsedWall[] | null
  }
  const editPress = useRef<EditPress | null>(null)
  // Edit switched on or off: start with nothing picked. (A picked wall that is
  // gone, by undo or delete, simply is not drawn: every use checks it exists.)
  const [editSeen, setEditSeen] = useState(drawEditing)
  /** A wall tapped while drawing: Edit comes on with it already picked. */
  const pickOnEdit = useRef<number | null>(null)
  /** The picked wall's number is a field (✎ Edit, held or Length tapped): its index. */
  const [lengthTyping, setLengthTyping] = useState<number | null>(null)
  if (editSeen !== drawEditing) { setEditSeen(drawEditing); setEditPick(drawEditing ? pickOnEdit.current : null); pickOnEdit.current = null; setEditLive(null) }
  /** A press in Edit that caught no wall: a tap there goes back to drawing. */
  const editMiss = useRef<{ sx: number; sy: number } | null>(null)

  /** Where a print pixel lands on screen. */
  const screenOf = (p: [number, number]): [number, number] => {
    const { camera, size } = getThree()
    const v = new THREE.Vector3(...planeLocalToTrace(p)).project(camera)
    return [(v.x + 1) / 2 * size.width, (1 - v.y) / 2 * size.height]
  }

  /** The wall below a wall being moved is flush with, for the dotted line. */
  const [moveStack, setMoveStack] = useState<Seg | null>(null)
  /** STRAIGHT UP AND FLUSH, for a wall being moved (services/stacking): an
   *  exterior wall upstairs lands on the outside face of the wall below when it
   *  comes within reach of it. */
  const flushMove = (w: ParsedWall, v: [number, number], tol: number): { v: [number, number]; below: Seg | null } => {
    const lv = w.level ?? 0
    if (!drawing || lv <= 0 || !(w.wallRole ?? 'exterior-bearing').startsWith('exterior')) return { v, below: null }
    // The storey below as it is in the drawing: traced and detected walls alike.
    const lines = stackLines(drawing.parsedWalls, lv, renderWallThicknessM(w, drawing.scaleMmPerPx), drawing.scaleMmPerPx)
    return snapToStack(w, v, lines, tol)
  }

  /** Shift a whole wall by `v`, the walls joined at its ends going with them. */
  /**
   * MOVE A WHOLE WALL by `v`, from `from` (a drag's snapshot, or the walls
   * now), on its own storey only. Square on and moving across, it slides
   * (slidWall: the walls joined at its ends stretch to stay on it); otherwise
   * it shifts, those walls' ends going with it.
   */
  const moveWallBy = (i: number, v: [number, number], from: ParsedWall[]) => {
    if (!drawing || !from[i]) return
    // The same mover the wall sheet and the edit dock use (services/wallMove).
    const changed = wallMoveChanges(from, i, v, useFloorplanLocalStore.getState().squareWalls)
    const cur = useAppStore.getState().drawings.find((d) => d.id === drawing.id)?.parsedWalls.filter((x) => x.source === 'user') ?? []
    const batch: Array<[number, { x1: number; y1: number; x2: number; y2: number }]> = []
    from.forEach((f, ui) => {
      if ((f.level ?? 0) !== (from[i].level ?? 0)) return
      const n = changed.get(ui) ?? f
      const c = cur[ui]
      if (c && (c.x1 !== n.x1 || c.y1 !== n.y1 || c.x2 !== n.x2 || c.y2 !== n.y2)) batch.push([ui, { x1: n.x1, y1: n.y1, x2: n.x2, y2: n.y2 }])
    })
    moveUserWalls(drawing.id, batch)
  }

  /** Square on: a move goes straight across the wall or straight along it. */
  const squareMove = (w: ParsedWall, v: [number, number]): [number, number] => {
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
    if (len < 1e-6) return v
    const t: [number, number] = [(w.x2 - w.x1) / len, (w.y2 - w.y1) / len]
    const n: [number, number] = [-t[1], t[0]]
    const a = v[0] * t[0] + v[1] * t[1], b = v[0] * n[0] + v[1] * n[1]
    return Math.abs(b) >= Math.abs(a) ? [n[0] * b, n[1] * b] : [t[0] * a, t[1] * a]
  }

  /**
   * THE NUDGE ARROWS (Mitchell, 1 Dec 2026: "move it an inch or two one way or
   * the other, the whole wall"). One step the way the arrow points on screen,
   * whatever way the view is turned. Square on, the step goes straight across
   * the wall or straight along it, whichever the arrow is nearer.
   */
  const nudgeWall = (dir: 'up' | 'down' | 'left' | 'right') => {
    if (!drawing || editPick == null) return
    const w = userWalls[editPick]
    const mm = drawing.scaleMmPerPx
    if (!w || !mm) return
    const metric = /^(mm|cm|m)$/.test(useConfigStore.getState().activeUnit)
    const big = useFloorplanLocalStore.getState().nudgeBig
    const stepPx = (metric ? (big ? 100 : 10) : (big ? 152.4 : 25.4)) / mm
    const mid: [number, number] = [(w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2]
    const o = screenOf(mid), ax = screenOf([mid[0] + 10, mid[1]]), ay = screenOf([mid[0], mid[1] + 10])
    // Screen motion per print pixel, x and y; solve for the print direction.
    const a = (ax[0] - o[0]) / 10, c = (ax[1] - o[1]) / 10, b = (ay[0] - o[0]) / 10, d = (ay[1] - o[1]) / 10
    const s = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir]
    const det = a * d - b * c
    if (Math.abs(det) < 1e-9) return
    let u = (d * s[0] - b * s[1]) / det, v = (-c * s[0] + a * s[1]) / det
    const l = Math.hypot(u, v); u /= l; v /= l
    let step: [number, number] = [u * stepPx, v * stepPx]
    if (useFloorplanLocalStore.getState().squareWalls) step = squareMove(w, step)
    checkpointHistory()
    moveWallBy(editPick, step, userWalls)
  }

  /** User-wall indices on this storey. */
  const editStorey = () => userWalls.map((w, i) => ((w.level ?? 0) === activeLevel ? i : -1)).filter((i) => i >= 0)

  /** The corner angle at a wall's held end, against the wall arriving there;
   *  with none, its angle off the plan's level (0 to 180). */
  const editAngleAt = (walls: ParsedWall[], me: number, fixed: [number, number], moving: [number, number]) => {
    const into = arrivingDir(walls, me, { x: fixed[0], y: fixed[1] }, 1)
    if (into) return Math.round(cornerAngleDeg(into, { x: fixed[0], y: fixed[1] }, { x: moving[0], y: moving[1] }))
    const d = (Math.atan2(-(moving[1] - fixed[1]), moving[0] - fixed[0]) * 180) / Math.PI
    return Math.round(((d % 180) + 180) % 180)
  }
  /** Which end of a wall moves when its angle is typed: a free end if it has
   *  one, else its far end. */
  const editEnds = (i: number): { fixed: [number, number]; moving: [number, number] } => {
    const w = userWalls[i]
    const joined = (x: number, y: number) => userWalls.some((o, j) => j !== i && (Math.hypot(o.x1 - x, o.y1 - y) <= 1 || Math.hypot(o.x2 - x, o.y2 - y) <= 1))
    const startFree = !joined(w.x1, w.y1), endFree = !joined(w.x2, w.y2)
    return startFree && !endFree
      ? { fixed: [w.x2, w.y2], moving: [w.x1, w.y1] }
      : { fixed: [w.x1, w.y1], moving: [w.x2, w.y2] }
  }

  const editDown = (native: PointerEvent, pixel: [number, number]) => {
    editPress.current = null
    editMiss.current = null
    const k = scaleAt(pixel).pxPerPrintPx
    const reach = (reachNow() * 1.6) / k
    if (editPick != null && userWalls[editPick]) {
      const w = userWalls[editPick]
      const s0 = [w.x1, w.y1] as [number, number], e0 = [w.x2, w.y2] as [number, number]
      const ds = Math.hypot(pixel[0] - s0[0], pixel[1] - s0[1]), de = Math.hypot(pixel[0] - e0[0], pixel[1] - e0[1])
      if (Math.min(ds, de) <= reach) {
        const [at, fixed] = ds <= de ? [s0, e0] : [e0, s0]
        editPress.current = { kind: 'end', sx: native.clientX, sy: native.clientY, at, fixed, start: null }
        return
      }
      const on = wallNear([w], { x: pixel[0], y: pixel[1] }, reach)
      if (on) {
        // SLIDE IT, OR BEND IT. Square on, the body drags the whole wall
        // across (Mitchell, 1 Dec 2026: "select it and move it"); Square off,
        // it bends where pressed, as before.
        const kind = useFloorplanLocalStore.getState().squareWalls ? 'move' : 'cut'
        editPress.current = { kind, sx: native.clientX, sy: native.clientY, at: [on.at.x, on.at.y], fixed: s0, start: null }
        return
      }
    }
    // Not on the picked wall: pick the one under the finger, or nothing.
    const idx = editStorey()
    const hit = wallNear(idx.map((i) => userWalls[i]), { x: pixel[0], y: pixel[1] }, reach)
    setEditPick(hit ? idx[hit.i] : null)
    if (!hit) editMiss.current = { sx: native.clientX, sy: native.clientY }
  }

  const editMoveTo = (native: PointerEvent, pixel: [number, number]) => {
    const pr = editPress.current
    if (!pr || !drawing || editPick == null) return
    if (!pr.start) {
      if (Math.hypot(native.clientX - pr.sx, native.clientY - pr.sy) <= tapSlopPx(native.pointerType)) return
      checkpointHistory()
      if (pr.kind === 'cut') {
        // Cut the wall where the finger pressed; the new corner is what moves.
        const w = userWalls[editPick]
        const minPiece = 6 / scaleAt(pr.at).pxPerPrintPx
        if (Math.hypot(pr.at[0] - w.x1, pr.at[1] - w.y1) < minPiece || Math.hypot(pr.at[0] - w.x2, pr.at[1] - w.y2) < minPiece) {
          editPress.current = null
          return
        }
        splitUserWall(drawing.id, editPick, pr.at[0], pr.at[1])
        pr.fixed = [w.x1, w.y1]
      }
      const now = useAppStore.getState().drawings.find((d) => d.id === drawing.id)
      pr.start = (now?.parsedWalls ?? []).filter((w) => w.source === 'user').map((w) => ({ ...w }))
      useFloorplanLocalStore.getState().setGestureLock(true)
    }
    const st = pr.start
    if (pr.kind === 'move') {
      // The whole wall follows the finger, from where it was when the drag began.
      const w0 = st[editPick]
      const raw: [number, number] = [pixel[0] - pr.at[0], pixel[1] - pr.at[1]]
      // Upstairs, an exterior wall lands flush with the outside face of the
      // wall below when it comes near it, and lets go past it (a build-out).
      const flush = flushMove(w0, raw, reachNow() / scaleAt(pixel).pxPerPrintPx)
      const v = flush.v
      setMoveStack(flush.below)
      moveWallBy(editPick, v, st)
      const len = Math.hypot(w0.x2 - w0.x1, w0.y2 - w0.y1) || 1
      const off = Math.abs((-v[0] * (w0.y2 - w0.y1) + v[1] * (w0.x2 - w0.x1)) / len)
      const mm = drawing.scaleMmPerPx
      { const { activeUnit, lengthFormat } = useConfigStore.getState(); setEditLive({ at: [pixel[0], pixel[1]], text: mm ? `moved ${formatMeasureMm(off * mm, activeUnit, lengthFormat)}` : '' }) }
      return
    }
    const idx = st.map((w, i) => ((w.level ?? 0) === activeLevel ? i : -1)).filter((i) => i >= 0)
    const same = idx.map((i) => st[i])
    const at = { x: pr.at[0], y: pr.at[1] }
    const others = same.filter((w) => !(Math.hypot(w.x1 - at.x, w.y1 - at.y) <= 1 || Math.hypot(w.x2 - at.x, w.y2 - at.y) <= 1))
    let q = snapDrawPoint({ x: pixel[0], y: pixel[1] }, {
      from: { x: pr.fixed[0], y: pr.fixed[1] },
      ends: endsOf(others), lines: segsOf(others),
      tol: reachNow() / scaleAt(pixel).pxPerPrintPx,
      square: useFloorplanLocalStore.getState().squareWalls,
    }).point
    // LONGER OR SHORTER, NOT TURNED. Square on, an end slides along the wall's
    // own line, so the wall changes length and keeps its direction (and the
    // walls at that end stay square to it). Square off, it swings as before.
    const squareEnd = pr.kind === 'end' && useFloorplanLocalStore.getState().squareWalls
    if (squareEnd) {
      const ux = pr.at[0] - pr.fixed[0], uy = pr.at[1] - pr.fixed[1]
      const L = Math.hypot(ux, uy)
      if (L > 1e-6) {
        const minLen = 6 / scaleAt(pixel).pxPerPrintPx
        const t = Math.max(minLen, ((q.x - pr.fixed[0]) * ux + (q.y - pr.fixed[1]) * uy) / L)
        q = { x: pr.fixed[0] + (ux / L) * t, y: pr.fixed[1] + (uy / L) * t }
      }
    }
    const changed = squareEnd ? movedCorner(same, at, q, 1) : pivotedCorner(same, at, q, 1)
    const cur = useAppStore.getState().drawings.find((d) => d.id === drawing.id)?.parsedWalls.filter((w) => w.source === 'user') ?? []
    const batch: Array<[number, { x1: number; y1: number; x2: number; y2: number }]> = []
    idx.forEach((ui, kk) => {
      const w = changed.get(kk) ?? st[ui]
      const c = cur[ui]
      if (c && (c.x1 !== w.x1 || c.y1 !== w.y1 || c.x2 !== w.x2 || c.y2 !== w.y2)) {
        batch.push([ui, { x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }])
      }
    })
    moveUserWalls(drawing.id, batch)
    // Read it at the finger: length and angle of the piece being swung.
    const mm = drawing.scaleMmPerPx
    const len = Math.hypot(q.x - pr.fixed[0], q.y - pr.fixed[1])
    const after = same.map((w, kk) => changed.get(kk) ?? w)
    const near1 = (x: number, y: number, p: { x: number; y: number }) => Math.hypot(x - p.x, y - p.y) <= 1
    const fx = { x: pr.fixed[0], y: pr.fixed[1] }
    const me = after.findIndex((w) => (near1(w.x1, w.y1, q) && near1(w.x2, w.y2, fx)) || (near1(w.x2, w.y2, q) && near1(w.x1, w.y1, fx)))
    const ang = editAngleAt(after, me, pr.fixed, [q.x, q.y])
    { const { activeUnit, lengthFormat } = useConfigStore.getState(); setEditLive({ at: [q.x, q.y], text: `${mm ? formatMeasureMm(len * mm, activeUnit, lengthFormat) : ''} · ${ang}°` }) }
  }

  const editUp = (native?: PointerEvent) => {
    const pr = editPress.current
    editPress.current = null
    setEditLive(null)
    setMoveStack(null)
    if (pr?.start) useFloorplanLocalStore.getState().setGestureLock(false)
    // A TAP ON NOTHING: done editing, back to drawing. Not a pinch or a pan.
    const miss = editMiss.current
    editMiss.current = null
    if (miss && native && !pinched.current
      && Math.hypot(native.clientX - miss.sx, native.clientY - miss.sy) <= tapSlopPx(native.pointerType)) {
      useFloorplanLocalStore.getState().setDrawEditing(false)
    }
  }

  /** A typed angle: the wall keeps its length and swings to it about its held end. */
  const editTypedAngle = (text: string): boolean => {
    if (!drawing || editPick == null || !userWalls[editPick]) return false
    const deg = parseFloat(text.replace(/[^0-9.]/g, ''))
    if (!(deg > 0 && deg < 360)) return false
    const { fixed, moving } = editEnds(editPick)
    const len = Math.hypot(moving[0] - fixed[0], moving[1] - fixed[1])
    if (len < 1) return false
    const into = arrivingDir(userWalls, editPick, { x: fixed[0], y: fixed[1] }, 1)
    let q: { x: number; y: number }
    if (into) {
      q = pointAtCornerAngle(into, { x: fixed[0], y: fixed[1] }, deg > 180 ? 360 - deg : deg, len, { x: moving[0], y: moving[1] })
    } else {
      const r = (deg * Math.PI) / 180
      // Off the plan's level, on the side the wall was already on.
      const side = moving[1] <= fixed[1] ? -1 : 1
      q = { x: fixed[0] + Math.cos(r) * len, y: fixed[1] + side * Math.abs(Math.sin(r)) * len }
    }
    checkpointHistory()
    const idx = editStorey()
    const changed = pivotedCorner(idx.map((i) => userWalls[i]), { x: moving[0], y: moving[1] }, q, 1)
    moveUserWalls(drawing.id, [...changed].map(([kk, w]) => [idx[kk], { x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }] as [number, { x1: number; y1: number; x2: number; y2: number }]))
    return true
  }

  const editDelete = () => {
    if (!drawing || editPick == null) return
    deleteUserWallAt(drawing.id, editPick)
    setEditPick(null)
  }

  /**
   * LONGER OR SHORTER AT ONE END (Mitchell, 9 Dec 2026: "a button just to grow
   * it an inch in one direction, or an inch in the other"). `by` print pixels
   * at `end`; the corner there comes with it and stays square (stretchedWall).
   * Never shorter than an inch.
   */
  const stretchPickedBy = (end: 0 | 1, by: number): boolean => {
    const mm = drawing?.scaleMmPerPx
    if (!drawing || !mm || editPick == null || !userWalls[editPick]) return false
    const idx = editStorey()
    const k = idx.indexOf(editPick)
    if (k < 0) return false
    const changed = stretchedWall(idx.map((i) => userWalls[i]), k, end, by, 1, 25.4 / mm)
    if (!changed.size) return false
    checkpointHistory()
    moveUserWalls(drawing.id, [...changed].map(([kk, w]) => [idx[kk], { x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }] as [number, { x1: number; y1: number; x2: number; y2: number }]))
    return true
  }
  /** One nudge step (1″ or 6″, 10 or 100 mm) longer (+1) or shorter (−1) at an end. */
  const stretchPicked = (end: 0 | 1, sign: 1 | -1) => {
    const mm = drawing?.scaleMmPerPx
    if (!mm) return
    const metric = /^(mm|cm|m)$/.test(useConfigStore.getState().activeUnit)
    const big = useFloorplanLocalStore.getState().nudgeBig
    stretchPickedBy(end, (sign * (metric ? (big ? 100 : 10) : (big ? 152.4 : 25.4))) / mm)
  }
  /** A typed length: the wall's held end stays, its other end goes to it. */
  const editTypedLength = (text: string): boolean => {
    const mm = parseSizeMm(text)
    const scale = drawing?.scaleMmPerPx
    if (!scale || mm == null || !(mm > 0) || editPick == null || !userWalls[editPick]) return false
    const w = userWalls[editPick]
    const { moving } = editEnds(editPick)
    const end: 0 | 1 = moving[0] === w.x1 && moving[1] === w.y1 ? 0 : 1
    const by = mm / scale - Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
    if (Math.abs(by) < 1e-6) return true
    return stretchPickedBy(end, by)
  }
  /**
   * ⊢ STUB (Mitchell, 1 Dec 2026: "easier to draw small sections of walls,
   * for doorways, door stubs"). A 6 in stub is four pixels on a phone, which no
   * finger can draw. So: tap a wall where it goes and it comes out square off
   * that wall, toward the side tapped, at the length set on the bar. It comes
   * up picked, so the arrows slide it along the wall and its end stretches it.
   */
  const placeStub = (pixel: [number, number]) => {
    const mm = drawing?.scaleMmPerPx
    if (!drawing || !mm) return
    const idx = editStorey()
    const reach = (reachNow() * 1.6) / scaleAt(pixel).pxPerPrintPx
    const hit = wallNear(idx.map((i) => userWalls[i]), { x: pixel[0], y: pixel[1] }, reach)
    if (!hit) return
    const w = userWalls[idx[hit.i]]
    const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
    if (L < 1e-6) return
    const nx = -(w.y2 - w.y1) / L, ny = (w.x2 - w.x1) / L
    const side = (pixel[0] - hit.at.x) * nx + (pixel[1] - hit.at.y) * ny >= 0 ? 1 : -1
    const lenPx = useFloorplanLocalStore.getState().stubMm / mm
    const base = {
      x1: hit.at.x, y1: hit.at.y,
      x2: hit.at.x + nx * side * lenPx, y2: hit.at.y + ny * side * lenPx,
      thickness: 8, source: 'user' as const, detectionConfidence: 1,
    } as ParsedWall
    // New user walls go in last, so this one's index is the count before.
    pickOnEdit.current = userWalls.length
    addUserTracedWall(drawing.id, stampWall(base), { exact: true })
    useFloorplanLocalStore.getState().setDrawEditing(true)
  }

  // The bar's pad reads the latest of these at tap time.
  const pickFns = useRef({ nudgeWall, editTypedAngle, editDelete, stretchPicked })
  pickFns.current = { nudgeWall, editTypedAngle, editDelete, stretchPicked }
  const picked = traceMode && drawEditing && editPick != null && !!userWalls[editPick]
  const pickedAngle = picked ? (() => { const { fixed, moving } = editEnds(editPick!); return editAngleAt(userWalls, editPick!, fixed, moving) })() : null
  const pickedWall = picked ? userWalls[editPick!] : null
  const pickedLengthText = pickedWall && drawing?.scaleMmPerPx
    ? formatMeasureMm(Math.hypot(pickedWall.x2 - pickedWall.x1, pickedWall.y2 - pickedWall.y1) * drawing.scaleMmPerPx, activeUnitNow, lengthFormatNow)
    : ''
  /* Which end is which ON SCREEN: the bar's end buttons are laid out the way
     the wall lies in front of you — its left end's on the left, or its top
     end's first when it stands up the screen. */
  const pickedEnds = (() => {
    if (!pickedWall) return null
    try {
      const a = screenOf([pickedWall.x1, pickedWall.y1]), b = screenOf([pickedWall.x2, pickedWall.y2])
      const across = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1])
      const first: 0 | 1 = across ? (a[0] <= b[0] ? 0 : 1) : (a[1] <= b[1] ? 0 : 1)
      return { first, across }
    } catch { return { first: 0 as const, across: true } }
  })()
  const pickedFirst = pickedEnds?.first ?? 0
  const pickedAcross = pickedEnds?.across ?? true
  useEffect(() => {
    const st = useFloorplanLocalStore.getState()
    st.setWallNudge(picked && pickedAngle != null ? {
      nudge: (dir) => pickFns.current.nudgeWall(dir),
      angleDeg: pickedAngle,
      typeAngle: (t) => pickFns.current.editTypedAngle(t),
      remove: () => pickFns.current.editDelete(),
      lengthText: pickedLengthText,
      ends: { first: pickedFirst, across: pickedAcross },
      stretch: (end, sign) => pickFns.current.stretchPicked(end, sign),
      typeLength: () => setLengthTyping(editPick),
    } : null)
  }, [picked, pickedAngle, pickedLengthText, pickedFirst, pickedAcross, editPick])
  useEffect(() => () => { useFloorplanLocalStore.getState().setWallNudge(null) }, [])

  // ─── ▭ ROOMS ───────────────────────────────────────────────────────────
  // Tap inside a room: it fills blue and gets a chip — its ceiling height
  // (type it; lower than the walls is a dropped ceiling), + Bulkhead (then tap
  // the walls it runs along; tap one again to take it off), Reset. The walls
  // stay at the building height. Dragging still pans.
  const [roomPick, setRoomPick] = useState<{ id: string | null; at: [number, number] } | null>(null)
  const [roomBulk, setRoomBulk] = useState(false)
  // A new bulkhead starts at Settings → Ceilings & bulkheads; the room's chip
  // then sets its own.
  const bulkDefaultDropIn = useConfigStore((s) => s.bulkheadDropIn)
  const bulkDefaultDepthIn = useConfigStore((s) => s.bulkheadDepthIn)
  const roomPress = useRef<{ sx: number; sy: number } | null>(null)
  const [roomsSeen, setRoomsSeen] = useState(drawRooms)
  if (roomsSeen !== drawRooms) { setRoomsSeen(drawRooms); setRoomPick(null); setRoomBulk(false) }
  const roomsHere = roomCeilings.filter((r) => (r.level ?? 0) === activeLevel)
  const roomWallsHere = useMemo(
    () => (drawing ? roomWalls(drawing.parsedWalls, activeLevel) : []),
    [drawing, activeLevel],
  )
  const roomMm = drawing?.scaleMmPerPx ?? null
  const roomRegions = useMemo(() => {
    if (!drawRooms) return new Map<string, ReturnType<typeof roomAt>>()
    return new Map(roomCeilings.filter((r) => (r.level ?? 0) === activeLevel).map((r) => [r.id, roomAt(roomWallsHere, r, roomMm)]))
  }, [drawRooms, roomCeilings, activeLevel, roomWallsHere, roomMm])
  const pickedRegion = useMemo(() => {
    if (!roomPick) return null
    if (roomPick.id && roomRegions.get(roomPick.id)) return roomRegions.get(roomPick.id) ?? null
    return roomAt(roomWallsHere, { x: roomPick.at[0], y: roomPick.at[1] }, roomMm)
  }, [roomPick, roomRegions, roomWallsHere, roomMm])

  const roomTap = (pixel: [number, number]) => {
    if (!drawing) return
    const p = { x: pixel[0], y: pixel[1] }
    if (roomBulk && roomPick && pickedRegion) {
      const k = scaleAt(pixel).pxPerPrintPx
      const near = wallNear(roomWallsHere, p, (reachNow() * 1.6) / k)
      if (near) {
        const w = roomWallsHere[near.i]
        if (!bulkheadLayout(w, pickedRegion, w.thickness || 10)) return // not a wall of this room
        const id = useAppStore.getState().toggleRoomBulkhead(activeLevel, { x: roomPick.at[0], y: roomPick.at[1] }, roomPick.id, w)
        setRoomPick({ id, at: roomPick.at })
        return
      }
    }
    const region = roomAt(roomWallsHere, p, roomMm)
    setRoomBulk(false)
    if (!region) { setRoomPick(null); return }
    const had = roomsHere.find((r) => regionHas(region, r))
    setRoomPick(had ? { id: had.id, at: [had.x, had.y] } : { id: null, at: pixel })
  }
  // ─── ▱ BALCONY ─────────────────────────────────────────────────────────
  // Tap an outside wall where the balcony starts, then where it ends: it comes
  // out 6' on the outside. Tap one to pick it: depth, concrete or wood, glass
  // or pickets, every floor above, delete.
  const [balPick, setBalPick] = useState<string | null>(null)
  const [balFirst, setBalFirst] = useState<{ w: ParsedWall; at: [number, number] } | null>(null)
  const [balSeen, setBalSeen] = useState(drawBalcony)
  if (balSeen !== drawBalcony) { setBalSeen(drawBalcony); setBalPick(null); setBalFirst(null) }
  const balShapes = useMemo(() => {
    if (!drawBalcony || !drawing) return []
    const mm = drawing.scaleMmPerPx ?? null
    return balconies
      .filter((b) => b.level === activeLevel || (b.stack && b.level < activeLevel))
      .map((b) => ({ b, ghost: b.level !== activeLevel, shape: balconyShape(b, drawing.parsedWalls.filter((w) => (w.level ?? 0) === b.level), mm) }))
      .filter((x) => x.shape)
  }, [drawBalcony, drawing, balconies, activeLevel])
  const balTap = (pixel: [number, number]) => {
    if (!drawing) return
    const p = { x: pixel[0], y: pixel[1] }
    const hit = balShapes.find((x) => !x.ghost && onBalcony(x.shape!, p))
    if (hit) { setBalPick(hit.b.id); setBalFirst(null); return }
    const project = (w: ParsedWall): [number, number] => {
      const dx = w.x2 - w.x1, dy = w.y2 - w.y1
      const L2 = dx * dx + dy * dy || 1
      const t = Math.min(1, Math.max(0, ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / L2))
      return [w.x1 + dx * t, w.y1 + dy * t]
    }
    if (balFirst) {
      const at = project(balFirst.w)
      const mm = drawing.scaleMmPerPx ?? 0
      if (Math.hypot(at[0] - balFirst.at[0], at[1] - balFirst.at[1]) * mm < 600) { setBalFirst(null); return }
      const steel = useConfigStore.getState().framingMaterial === 'steel' || isSteelJob(drawing.parsedWalls)
      const id = useAppStore.getState().addBalcony({
        level: activeLevel, x1: balFirst.at[0], y1: balFirst.at[1], x2: at[0], y2: at[1],
        depthM: BALCONY_SPEC.defaultDepthM, kind: steel ? 'concrete' : 'wood', guard: 'glass',
      })
      setBalFirst(null); setBalPick(id)
      return
    }
    const outside = perimeterTest(roomWallsHere)
    const outer = roomWallsHere.filter((w) => outside(w))
    const k = scaleAt(pixel).pxPerPrintPx
    const near = wallNear(outer, p, (reachNow() * 1.6) / k)
    setBalPick(null)
    setBalFirst(near ? { w: outer[near.i], at: project(outer[near.i]) } : null)
  }
  const balDown = (native: PointerEvent) => { roomPress.current = { sx: native.clientX, sy: native.clientY } }
  // ▦ SUITE: a still tap in a space the walls close lays a suite out in it.
  // A drag is the view's, as everywhere else.
  const suitesUp = (native: PointerEvent, pixel: [number, number] | null) => {
    const pr = roomPress.current
    roomPress.current = null
    if (!pr || !pixel || !native.isPrimary) return
    if (Math.hypot(native.clientX - pr.sx, native.clientY - pr.sy) > tapSlopPx(native.pointerType)) return
    const { suiteKind, suiteEveryFloor } = useFloorplanLocalStore.getState()
    const r = useAppStore.getState().layOutSuiteAt(activeLevel, { x: pixel[0], y: pixel[1] }, { kind: suiteKind, everyFloor: suiteEveryFloor })
    useFloorplanLocalStore.getState().setSuiteNote(r.note)
  }
  const balUp = (native: PointerEvent, pixel: [number, number] | null) => {
    const pr = roomPress.current
    roomPress.current = null
    if (!pr || !pixel || !native.isPrimary) return
    if (Math.hypot(native.clientX - pr.sx, native.clientY - pr.sy) > tapSlopPx(native.pointerType)) return
    balTap(pixel)
  }

  const roomsDown = (native: PointerEvent) => { roomPress.current = { sx: native.clientX, sy: native.clientY } }
  const roomsUp = (native: PointerEvent, pixel: [number, number] | null) => {
    const pr = roomPress.current
    roomPress.current = null
    if (!pr || !pixel || !native.isPrimary) return
    if (Math.hypot(native.clientX - pr.sx, native.clientY - pr.sy) > tapSlopPx(native.pointerType)) return
    roomTap(pixel)
  }
  const roomHeightText = (heightM: number | undefined) => {
    const { activeUnit, lengthFormat } = useConfigStore.getState()
    return formatMeasureMm((heightM ?? ceilingM) * 1000, activeUnit, lengthFormat)
  }
  const roomTypedHeight = (text: string): boolean => {
    if (!roomPick) return false
    const mm = parseSizeMm(text)
    if (mm == null || mm < 1800 || mm > ceilingM * 1000 + 1) return false
    const h = Math.abs(mm / 1000 - ceilingM) < 0.005 ? undefined : mm / 1000
    const id = useAppStore.getState().setRoomHeight(activeLevel, { x: roomPick.at[0], y: roomPick.at[1] }, roomPick.id, h)
    setRoomPick({ id, at: roomPick.at })
    return true
  }

  /**
   * UNDO, beside the corner: the last wall goes and the run steps back to
   * where that wall started, still drawing. A run with nothing left in it
   * simply ends.
   */
  const undoLastWall = () => {
    const leg = lastLeg.current
    const st = useFloorplanLocalStore.getState()
    if (!leg || !st.traceStart || Math.hypot(leg.end[0] - st.traceStart[0], leg.end[1] - st.traceStart[1]) > 1e-6) {
      undoApp(); endRun(); return
    }
    undoApp()
    setLeg(null)
    setTraceStart(leg.start, leg.prevDir)
  }

  // The top Undo takes the same step (services/runUndo): the last wall of the
  // run goes and the run keeps drawing from where that wall started. With no
  // wall of the run to take back, it says so and the top Undo does its usual.
  const runUndoRef = useRef<() => boolean>(() => false)
  runUndoRef.current = () => {
    const leg = lastLeg.current
    const st = useFloorplanLocalStore.getState()
    if (!leg || !st.traceMode || !st.traceStart || st.pendingWalls) return false
    if (Math.hypot(leg.end[0] - st.traceStart[0], leg.end[1] - st.traceStart[1]) > 1e-6) return false
    undoLastWall()
    return true
  }
  useEffect(() => {
    setRunUndo(() => runUndoRef.current())
    return () => setRunUndo(null)
  }, [])

  /**
   * A TYPED length, laid from the anchor toward where the arrow points. The
   * direction comes from the drawing; the length comes from the number. No
   * snapping to print lines or to nearby walls here — those move the end, and
   * the whole point of typing it was that the end goes exactly where it says.
   */
  const commitTypedWall = (text: string, endPixel: [number, number]): boolean => {
    const mm = parseSizeMm(text)
    if (!drawing || !traceStart || !drawing.scaleMmPerPx || mm == null || !(mm > 0)) return false
    const dx = endPixel[0] - traceStart[0], dy = endPixel[1] - traceStart[1]
    const d = Math.hypot(dx, dy)
    if (d < 1e-6) return false
    const lenPx = mm / drawing.scaleMmPerPx
    const base = {
      x1: traceStart[0], y1: traceStart[1],
      x2: traceStart[0] + (dx / d) * lenPx, y2: traceStart[1] + (dy / d) * lenPx,
      thickness: 8, source: 'user' as const, detectionConfidence: 1,
    } as ParsedWall
    commitWall(base, traceStart, false)
    setHoverPixel([base.x2, base.y2])
    return true
  }

  /** A TYPED corner angle: the wall leaves the corner at exactly that angle to
   *  the wall before, at the length it is drawn, on the side it is drawn. */
  const commitTypedAngle = (text: string, toward: [number, number]): boolean => {
    const deg = parseFloat(text.replace(/[^0-9.]/g, ''))
    if (!drawing || !traceStart || !tracePrevDir || !(deg > 0 && deg < 360)) return false
    const len = Math.hypot(toward[0] - traceStart[0], toward[1] - traceStart[1])
    if (len < 1) return false
    const q = pointAtCornerAngle({ x: tracePrevDir[0], y: tracePrevDir[1] }, { x: traceStart[0], y: traceStart[1] }, deg > 180 ? 360 - deg : deg, len, { x: toward[0], y: toward[1] })
    commitWall({ x1: traceStart[0], y1: traceStart[1], x2: q.x, y2: q.y, thickness: 8, source: 'user', detectionConfidence: 1 } as ParsedWall, traceStart, false)
    setHoverPixel([q.x, q.y])
    return true
  }

  /** A circle from its centre: the ring of short bent walls it is built as. */
  const commitCircle = (centre: [number, number], rPx: number) => {
    const mmPerPx = drawing?.scaleMmPerPx
    if (!drawing || !mmPerPx || !(rPx > 0)) return false
    const ring = circleString({ cx: centre[0] * mmPerPx, cy: centre[1] * mmPerPx, r: rPx * mmPerPx })
    commitWalls(ring.walls.map((w) => ({
      x1: w.x1 / mmPerPx, y1: w.y1 / mmPerPx, x2: w.x2 / mmPerPx, y2: w.y2 / mmPerPx,
      bend: true, sharedStartStud: true, thickness: 8, source: 'user', detectionConfidence: 1,
    } as ParsedWall)))
    setTraceStart(null); setHoverPixel(null)
    return true
  }
  const commitTypedCircle = (text: string): boolean => {
    const mm = parseSizeMm(text.replace(/^\s*r\s*/i, ''))
    const c = useFloorplanLocalStore.getState().traceStart
    if (!drawing?.scaleMmPerPx || !c || mm == null || !(mm > 0)) return false
    return commitCircle(c, mm / drawing.scaleMmPerPx)
  }

  /**
   * BEND THE LAST WALL. Its two ends stay where they are — so the walls either
   * side stay on — and the middle follows the drag: the wall goes in again as
   * one short bent wall per bay. The bend replaces the straight wall as one
   * step, so Undo puts the straight wall back.
   */
  const bendLastWall = (bulgePx: number): boolean => {
    const leg = lastLeg.current
    const mmPerPx = drawing?.scaleMmPerPx
    if (!drawing || !leg || !mmPerPx) return false
    // Take the wall (straight, or bent before — one undo step either way)
    // back out, then put the arc in.
    undoApp()
    const a = { x: leg.start[0], y: leg.start[1] }, b = { x: leg.end[0], y: leg.end[1] }
    const arc = arcOf(a, b, bulgePx)
    const bayPx = arc ? curveBayMm(arc.r * mmPerPx) / mmPerPx : Infinity
    const walls = arcWalls(a, b, bulgePx, bayPx).map((w) => ({ ...w, thickness: 8, source: 'user', detectionConfidence: 1 } as ParsedWall))
    if (walls.length === 1) addUserTracedWall(drawing.id, stampWall(walls[0]), { exact: true })
    else commitWalls(walls)
    setLeg({ ...leg, bulge: bulgePx })
    // The run carries on from the arc's end, tangent to it.
    const pts = walls[walls.length - 1]
    const L = Math.hypot(pts.x2 - pts.x1, pts.y2 - pts.y1) || 1
    setTraceStart(leg.end, [(pts.x2 - pts.x1) / L, (pts.y2 - pts.y1) / L])
    return true
  }
  const bendToRadius = (text: string): boolean => {
    const leg = lastLeg.current
    const mm = parseSizeMm(text.replace(/^\s*r\s*/i, ''))
    if (!leg || !drawing?.scaleMmPerPx || mm == null || !(mm > 0)) return false
    const chord = Math.hypot(leg.end[0] - leg.start[0], leg.end[1] - leg.start[1])
    return bendLastWall(bulgeForRadius(chord, mm / drawing.scaleMmPerPx, leg.bulge < 0 ? -1 : 1))
  }

  // Handed to the preview through a ref, so the preview gets one stable
  // object and the commits (which stamp the time) only ever run from a tap.
  const drawRef = useRef({ snapTrace, scaleAt, commitTypedAngle, commitTypedCircle, undoLastWall, endRun, rasterUrl: imageUrl, userWalls })
  useEffect(() => { drawRef.current = { snapTrace, scaleAt, commitTypedAngle, commitTypedCircle, undoLastWall, endRun, rasterUrl: imageUrl, userWalls } })
  const activeLevelRef = useRef(activeLevel)
  useEffect(() => { activeLevelRef.current = activeLevel })
  const drawBridge = useMemo<DrawBridge>(() => ({
    snap: (p) => drawRef.current.snapTrace(p),
    scaleAt: (p) => drawRef.current.scaleAt(p),
    typedAngle: (t, toward) => drawRef.current.commitTypedAngle(t, toward),
    typedCircle: (t) => drawRef.current.commitTypedCircle(t),
    undo: () => drawRef.current.undoLastWall(),
    done: () => drawRef.current.endRun(),
    segments: () => drawRef.current.userWalls.filter((w) => (w.level ?? 0) === activeLevelRef.current).map((w) => [w.x1, w.y1, w.x2, w.y2] as [number, number, number, number]),
    raster: () => drawRef.current.rasterUrl,
  }), [])
  const commitTypedRef = useRef(commitTypedWall)
  useEffect(() => { commitTypedRef.current = commitTypedWall })
  const onTypedLength = useCallback(
    (text: string, endPixel: [number, number]) => commitTypedRef.current(text, endPixel), [])


  // Drop a trace/calibration point — called only on a genuine tap (pointer-up
  // with no meaningful drag), so the camera is free to move between points.
  const commitTraceOrCalibrationPoint = (event: ThreeEvent<PointerEvent>, at?: [number, number]) => {
    if (!drawing || (!traceMode && !overlay.calibrationMode)) return
    const pixel = at ?? toPixel(rayToTracePlane(event) ?? event.point)

    if (traceMode) {
      // Area layers (floors / roof): tap one corner, tap the opposite corner —
      // the rectangle becomes a joist field or a gable roof. No chaining; each
      // tap-pair is a separate area.
      /**
       * ONE PULL IS THE WHOLE ACTION.
       *
       * A wall trace chains — B becomes the next A — and it has two ways out: a
       * double-tap, or a tap off the drawing. An area has neither. It used to
       * just null the start point and stay armed, so there was no way out of
       * floors from the canvas at all: every further pair of taps dropped
       * another deck, and taps landing near each other dropped tiny ones. You
       * got out by hammering undo.
       *
       * A floor is not a run of segments though. One corner to the opposite
       * corner IS the finished thing, so finishing it ends the action and hands
       * the workspace back — pull another by arming the layer again, which is
       * one deliberate tap rather than an accident waiting on every touch.
       *
       * The wall's other escape — a tap outside the drawing cancels — is
       * deliberately NOT copied here: the tap-catcher is oversized precisely so
       * a deck can be pulled past the printed edge.
       */
      if (activeTraceLayer === 'floors' || activeTraceLayer === 'roof') {
        // Snap each corner to the building's wall corners (endpoints) so a floor
        // pulled along the walls lands ON the footprint — not a tap-projection
        // short when you orbit. Falls back to the raw tap when no corner is near.
        const areaRef = drawing.parsedWalls.filter(
          (w) => (w.source ?? 'auto') !== 'user' || (w.level ?? 0) === activeLevel,
        )
        // Generous tolerance: on an upper floor the trace plane is lifted, so the
        // perspective short-fall can be large — grab the building corner anyway.
        const snapCorner = (p: [number, number]): [number, number] => {
          const s = snapPointToWalls(p[0], p[1], areaRef, 70, 36)
          return [s.x, s.y]
        }
        if (!traceStart) { const s = snapCorner(pixel); setTraceStart(s); setHoverPixel(s); return }
        const a = traceStart
        const end = snapCorner(pixel)
        // Too small to be a deck — that is a mis-tap, not a floor. Measured
        // against the drawing rather than in flat pixels so the guard means the
        // same thing on a phone-sized raster and a full sheet.
        const minPull = Math.max(6, (drawing.rasterWidth ?? 1400) * 0.02)
        if (Math.hypot(end[0] - a[0], end[1] - a[1]) < minPull) { setTraceStart(null); return }
        const area = { id: genLineId(), x1: a[0], y1: a[1], x2: end[0], y2: end[1], material: '', level: activeLevel }
        if (activeTraceLayer === 'floors') addFloorsAreas([{ ...area, elementType: floorsElement, size: floorsSize }])
        else addRoofAreas([{ ...area, elementType: roofElement, size: roofSize }])
        // Done — hand the workspace back rather than staying armed for a deck
        // nobody asked for. setTraceMode(false) clears traceStart/hover with it.
        setTraceMode(false)
        setHoverPixel(null)
        return
      }

      // Trade layers (plumbing/electrical/HVAC) trace simple lines, not walls.
      if (activeTraceLayer === 'plumbing' || activeTraceLayer === 'electrical' || activeTraceLayer === 'hvac') {
        // In-wall runs follow the studs: snap taps onto the nearest wall line so
        // the run routes INSIDE the wall (through the studs) instead of floating
        // across the room. Other bands (under-floor / ceiling) tap freely.
        const inWallSnap = (p: [number, number]): [number, number] => {
          if (traceBand !== 'in-wall') return p
          const refWalls = drawing.parsedWalls.filter((w) => (w.source ?? 'auto') !== 'user' || (w.level ?? 0) === activeLevel)
          const s = snapPointToWalls(p[0], p[1], refWalls, 26, 26)
          return [s.x, s.y]
        }
        if (!traceStart) { const s = snapTradeStart(inWallSnap(pixel)); setTraceStart(s); setHoverPixel(s); return }
        const a = traceStart
        const end = inWallSnap(pixel)
        if (Math.hypot(end[0] - a[0], end[1] - a[1]) < 4) { setTraceStart(null); return }
        if (activeTraceLayer === 'plumbing') {
          addPlumbingLines([{
            id: genLineId(), x1: a[0], y1: a[1], x2: end[0], y2: end[1],
            elementType: plumbElement, size: plumbSize, material: plumbMaterial,
            tempType: plumbElement === 'Supply Line' ? plumbTemp : undefined,
            band: traceBand,
          }])
        } else if (activeTraceLayer === 'electrical') {
          addElectricalLines([{
            id: genLineId(), x1: a[0], y1: a[1], x2: end[0], y2: end[1],
            elementType: elecElement, size: elecAmp, material: elecWire,
            wireRole: elecElement === 'Low Voltage' ? undefined : elecRole,
            band: traceBand,
          }])
        } else {
          addHvacLines([{
            id: genLineId(), x1: a[0], y1: a[1], x2: end[0], y2: end[1],
            elementType: hvacElement, size: hvacSize, material: hvacMaterial,
            band: traceBand,
          }])
        }
        setTraceStart(end) // chain: B becomes the next A
        return
      }

      if (traceStyle === 'freehand') {
        setTraceStroke([pixel])
        setHoverPixel(pixel)
        return
      }

      // NO EDGE. Walls go wherever you tap: past the print, past the blank
      // sheet, a second building beside the first. The workspace is open
      // ground; the sheet is only something to draw over. (Taps used to stop
      // a little past the image, which fenced every job inside its paper.)

      // A CIRCLE: the first tap is the centre, the second sets the radius.
      if (traceShape === 'circle') {
        if (!traceStart) { setTraceStart(pixel); setHoverPixel(pixel); return }
        const r = Math.hypot(pixel[0] - traceStart[0], pixel[1] - traceStart[1])
        if (r * scaleAt(pixel).pxPerPrintPx < reachNow()) { setTraceStart(null); return }
        commitCircle(traceStart, r)
        return
      }

      // THE DRAWING SYSTEM (services/drawSystem.ts, shared with Draw it): the
      // end lands where the rubber band showed it — square or straight on to
      // the last wall, or to the plan, held loosely; on a wall end; run on to a
      // wall; level with a corner. The start of each wall is exactly the end of
      // the one before, so corners never come apart.
      const snap = snapTrace(pixel)
      if (!traceStart) {
        setTraceStart([snap.point.x, snap.point.y])
        setHoverPixel(pixel)
        lastRawTap.current = pixel
        return
      }
      // A tap right on the anchor (the last point) finishes the run. Right on
      // it: at the full reach a short wall could not go in, the tap ended the run.
      // Also a tap where the last one LANDED, before snapping: a finger's wider
      // reach can snap the same spot to two different points (the last corner
      // caught a wall end, the next tap caught a guide), and a second tap in
      // the same place drew a wall instead of ending the run. A mouse never
      // showed it only because its reach is smaller.
      const tol = DRAW.ON_DOT_PX / scaleAt(pixel).pxPerPrintPx
      const last = lastRawTap.current
      const sameSpot = !!last && Math.hypot(pixel[0] - last[0], pixel[1] - last[1]) < tol
      if (sameSpot || Math.hypot(snap.point.x - traceStart[0], snap.point.y - traceStart[1]) < tol) { endRun(); return }
      const base = {
        x1: traceStart[0], y1: traceStart[1], x2: snap.point.x, y2: snap.point.y,
        thickness: 8, source: 'user' as const, detectionConfidence: 1,
      } as ParsedWall
      commitWall(base, traceStart, snap.kind === 'end' || snap.kind === 'line' || snap.kind === 'close')
      lastRawTap.current = pixel
      // The first point again: the shape is closed and the run is done.
      if (snap.closes) endRun()
      return
    }

    if (!calibrationA || (calibrationA && calibrationB)) {
      setCalibrationA(pixel)
      setCalibrationB(null)
      useFloorplanLocalStore.getState().setDistanceInput('')
      updateOverlay({ guidedStep: 2 }, false)
      return
    }

    // A tap on or next to A is a slipped finger or a tap that registered
    // twice, not point B: a B there would make the scale hundreds of times too
    // big. Keep waiting for B.
    const onA = DRAW.DOUBLE_TAP_PX / scaleAt(pixel).pxPerPrintPx
    if (Math.hypot(pixel[0] - calibrationA[0], pixel[1] - calibrationA[1]) < onA) return

    setCalibrationB(pixel)
    updateOverlay({ guidedStep: 3 }, false)
  }

  const handleWorkspacePointerMove = (event: ThreeEvent<PointerEvent>) => {
    if (!drawing || (!traceMode && !overlay.calibrationMode)) return
    if (placeObjectType) return
    event.stopPropagation()
    // ⊢ Stub: nothing follows the finger; a tap places, a drag is the view's.
    if (traceMode && drawStubs) return
    // Two fingers are moving the view: the arrow does not chase either of them.
    if (pinched.current && !(traceMode && (drawRooms || drawBalcony || drawSuites || drawEditing))) {
      if (dragAnchored.current) { setTraceStart(null); dragAnchored.current = false }
      setHoverPixel(null)
      return
    }
    if (traceMode && (drawRooms || drawBalcony || drawSuites)) { if (pinched.current) roomPress.current = null; return }
    if (traceMode && drawEditing) {
      if (pinched.current) { editUp(); return }
      if (editPress.current) editMoveTo(event.nativeEvent, toPixel(rayToTracePlane(event) ?? event.point))
      return
    }
    // A parked mouse cursor waking up after a finger: not where you are drawing.
    if (event.nativeEvent.pointerType === 'mouse' && event.nativeEvent.buttons === 0 && mouseWake.current.asleep) return
    const pixel = toPixel(rayToTracePlane(event) ?? event.point)
    // A mouse with no button held is hovering, whatever press we think we saw.
    if (event.nativeEvent.pointerType === 'mouse' && event.nativeEvent.buttons === 0 && pointerDownScreen.current) {
      pointerDownScreen.current = null
    }
    if (dragDrawsWalls() && pointerDownScreen.current) {
      // A pinch is not a wall: give back an anchor this gesture dropped, and
      // keep the arrow still while the fingers zoom.
      if (pinched.current) {
        if (dragAnchored.current) { setTraceStart(null); setHoverPixel(null); dragAnchored.current = false }
        return
      }
      // First real move of a drag with no run going: the press is the corner.
      const down = pointerDownScreen.current
      const moved = Math.hypot(event.nativeEvent.clientX - down.x, event.nativeEvent.clientY - down.y)
      const limit = event.nativeEvent.pointerType === 'touch' ? TAP_MOVE_TOUCH_PX : TAP_MOVE_PX
      // A DRAG IS A WALL, FROM WHERE IT WENT DOWN (Mitchell, 1 Dec 2026). With
      // no run going, a drag used to draw a wall only if the press caught a
      // dot; a few pixels off and the same drag just carried a lone dot to
      // where the finger lifted — no arrow, and the dot in the wrong place.
      // Now the press is always the wall's start (on the dot when it is near
      // one: the snap takes it there), and the arrow follows the finger.
      const startsWall = !traceStart && !dragAnchored.current && !!pressPixel.current
      if (moved > limit && !pressOnDot.current && !startsWall && !dragAnchored.current) {
        // A SLIDE AIMS, WHATEVER IS PRESSING. The loupe, band and snaps follow
        // the press, and letting go puts the corner where the loupe shows it —
        // a finger, a mouse button held or a touchpad held, the same. (In plan
        // view a left drag does not move the camera, so nothing else wants it.)
        touchAiming.current = true
        dropLoupeTimer()
        showLoupe()
      }
      if (startsWall && moved > limit) {
        commitTraceOrCalibrationPoint(event, pressPixel.current!)
        dragAnchored.current = true
      }
    }
    setHoverPixel(pixel)
    if (!traceMode || traceStyle !== 'freehand') return
    setTraceStroke((prev) => (prev.length === 0 ? prev : [...prev, pixel]))
  }

  // Snap and tie in only the FREE ends of a wall chain — interior corners
  // must keep their exact shared points.
  const tieInChainEnds = (walls: ParsedWall[], existing: ParsedWall[]): ParsedWall[] => {
    if (walls.length === 0) return walls
    const out = walls.map((w) => ({ ...w }))
    // Snap each freehand segment onto the printed ink under it (faint/dashed/
    // undetected lines included) before tying corners together.
    const inkBuf = drawing ? getInkBuffer(drawing.id) : null
    if (inkBuf) {
      for (const w of out) {
        const ink = snapSegmentToInk(w.x1, w.y1, w.x2, w.y2, inkBuf)
        if (ink) { w.x1 = ink.x1; w.y1 = ink.y1; w.x2 = ink.x2; w.y2 = ink.y2 }
      }
    }
    const first = out[0]
    const last = out[out.length - 1]
    // Snap the two FREE ends of the chain onto nearby existing endpoints/lines.
    const s = snapPointToWalls(first.x1, first.y1, existing)
    first.x1 = s.x; first.y1 = s.y
    const e = snapPointToWalls(last.x2, last.y2, existing)
    last.x2 = e.x; last.y2 = e.y
    // Extend EVERY segment toward nearby existing walls so any endpoint that
    // nearly meets a detected line auto-extends to touch it. `existing` excludes
    // the chain's own siblings, so interior corners aren't pulled apart here…
    for (const w of out) {
      const ext = extendWallToNearbyWall(w, existing)
      w.x1 = ext.x1; w.y1 = ext.y1; w.x2 = ext.x2; w.y2 = ext.y2
    }
    // …then re-stitch interior corners so consecutive segments keep an exact
    // shared point even if one side happened to extend.
    for (let i = 1; i < out.length; i++) {
      out[i].x1 = out[i - 1].x2
      out[i].y1 = out[i - 1].y2
    }
    return out
  }

  const commitFreehandStroke = (event: ThreeEvent<PointerEvent>) => {
    if (!drawing) return
    const pixel = worldToPixel(rayToTracePlane(event) ?? event.point)
    setTraceStroke((prev) => {
      if (prev.length === 0) return prev
      const points = [...prev, pixel]
      // Multi-segment reduction: corners in the stroke become connected walls.
      // Nothing commits yet — walls go to a keep/discard preview so an
      // accidental lift of the pointer never creates geometry by surprise.
      const walls = reduceStrokeToWalls(points.map(([x, y]) => ({ x, y })))
      if (walls.length > 0) {
        setPendingWalls(tieInChainEnds(walls, drawing.parsedWalls))
        addTrace({ points, timestamp: Date.now() })
      }
      return []
    })
    setHoverPixel(null)
  }

  const handleWorkspacePointerUp = (event: ThreeEvent<PointerEvent>) => {
    if (!drawing || (!traceMode && !overlay.calibrationMode)) return
    if (placeObjectType) return
    if (traceMode && drawStubs) {
      event.stopPropagation()
      const pr = stubPress.current
      stubPress.current = null
      const n = event.nativeEvent
      if (!pr || pinched.current || Math.hypot(n.clientX - pr.sx, n.clientY - pr.sy) > tapSlopPx(n.pointerType)) return
      placeStub(screenToPixel(n) ?? toPixel(rayToTracePlane(event) ?? event.point))
      return
    }
    if (traceMode && drawSuites) {
      event.stopPropagation()
      suitesUp(event.nativeEvent, screenToPixel(event.nativeEvent) ?? toPixel(rayToTracePlane(event) ?? event.point))
      return
    }
    if (traceMode && drawBalcony) {
      event.stopPropagation()
      balUp(event.nativeEvent, screenToPixel(event.nativeEvent) ?? toPixel(rayToTracePlane(event) ?? event.point))
      return
    }
    if (traceMode && drawRooms) {
      event.stopPropagation()
      roomsUp(event.nativeEvent, screenToPixel(event.nativeEvent) ?? toPixel(rayToTracePlane(event) ?? event.point))
      return
    }
    if (traceMode && drawEditing) { event.stopPropagation(); editUp(event.nativeEvent); return }
    // Freehand commits its stroke on release.
    if (traceMode && traceStyle === 'freehand') {
      event.stopPropagation()
      commitFreehandStroke(event)
      pointerDownScreen.current = null
      return
    }
    // STANDARD CLICK MODEL: only a STATIONARY tap places a point — a travelled
    // pointer is always an orbit/pan (look around), never a point. This is
    // uniform for every trace type (line walls, areas, trades); it's the
    // definitive fix for the "sticky cursor drops errant walls" — a wandering or
    // drifting cursor can no longer commit a point.
    const down = pointerDownScreen.current
    pointerDownScreen.current = null
    dropLoupeTimer()
    setTraceTouchDown(false)
    // A pinch is never a tap. The second finger's press takes over the press
    // point, so the first finger up uses it up and the last one up arrived
    // with nothing to measure against — and read as a tap, dropping a corner.
    if (pinched.current) return
    if (down) {
      const moved = Math.hypot(event.nativeEvent.clientX - down.x, event.nativeEvent.clientY - down.y)
      const limit = event.nativeEvent.pointerType === 'touch' ? TAP_MOVE_TOUCH_PX : TAP_MOVE_PX
      if (moved > limit) {
        // A drag drawing a wall puts it down where the finger let go.
        if (dragDrawsWalls() && traceStart && (pressOnDot.current || dragAnchored.current)) {
          event.stopPropagation()
          lastTapRef.current = null
          dragAnchored.current = false
          commitTraceOrCalibrationPoint(event)
          // The finger is gone: no arrow left hanging off the new corner.
          setHoverPixel(null)
        } else if (dragDrawsWalls() && touchAiming.current) {
          // The press aimed with the loupe: the corner goes where it let go,
          // as a still tap would. Not a tap, so never half of a double tap.
          event.stopPropagation()
          touchAiming.current = false
          lastTapRef.current = null
          if (tracePaused) setTracePaused(false)
          commitTraceOrCalibrationPoint(event)
          setHoverPixel(null)
        }
        return
      }
    }
    touchAiming.current = false
    event.stopPropagation()
    /**
     * TAP A WALL TO PICK IT (Mitchell, 1 Dec 2026: "you should be able to hit
     * it, it's selected"). With no run going, a tap on the body of a wall you
     * drew picks it — Edit comes on with it picked, and the bar shows the
     * nudge arrows. A tap on a corner dot still starts a wall from there, a
     * drag still draws, and a tap on nothing still starts a run.
     */
    if (traceMode && !traceStart && dragDrawsWalls() && pressPixel.current && !pressOnDot.current) {
      const p = pressPixel.current
      const reach = (reachNow() * 1.6) / scaleAt(p).pxPerPrintPx
      const idx = editStorey()
      const hit = wallNear(idx.map((i) => userWalls[i]), { x: p[0], y: p[1] }, reach)
      if (hit) {
        pickOnEdit.current = idx[hit.i]
        useFloorplanLocalStore.getState().setDrawEditing(true)
        setHoverPixel(null)
        return
      }
    }
    // Tap model while a run is active:
    //   single tap  → place a point (each tap drops a corner; the run chains)
    //   double tap  → END the run, so the rubber-band stops trailing the cursor
    // Double-tap-to-finish is the natural "I'm done" gesture — you no longer have
    // to hunt the cursor back onto the origin dot to stop. Window is generous so
    // a phone double-tap (slower, less precise than a mouse) reliably ends it.
    if (traceMode && traceStart) {
      const now = performance.now()
      const sx = event.nativeEvent.clientX
      const sy = event.nativeEvent.clientY
      if (isDoubleTap(lastTapRef.current, now, sx, sy)) {
        // Second quick tap in ~the same spot → finish this run.
        endRun()
        return
      }
      lastTapRef.current = { t: now, x: sx, y: sy, count: 1 }
    }
    if (tracePaused) setTracePaused(false)
    commitTraceOrCalibrationPoint(event)
    // NOTHING LEFT ON THE DOT AFTER A TAP. Left in place, the band and its
    // length readout sat on the dot, right where the next short wall goes, and
    // the next tap landed on the readout instead of the plan. Gone until the
    // pointer moves again — for a mouse that is the next hover, for a finger
    // the next touch.
    if (traceStyle === 'line') setHoverPixel(null)
  }

  // Pointer left/cancelled: never place a point (the finger didn't lift on the
  // print); just reset, and let freehand commit whatever it had.
  const handleWorkspacePointerCancel = (event: ThreeEvent<PointerEvent>) => {
    if (drawEditing) editUp()
    roomPress.current = null
    pointerDownScreen.current = null
    touchAiming.current = false
    dropLoupeTimer()
    setTraceTouchDown(false)
    if (drawing && traceMode && traceStyle === 'freehand') commitFreehandStroke(event)
  }

  // ─── object placement + wall selection (non-trace edit mode) ────────────
  /**
   * EVERY WALL GETS A HIT BOX, NOT JUST THE ONES YOU DREW.
   *
   * The pick meshes below used to run over `userWalls`, so a wall the app read
   * off the print had nothing to tap: no selection, therefore no edit rail, no
   * move, no delete, no X-ray. The walls the detector guessed at were the only
   * walls in the building you could not correct — which is exactly backwards,
   * because they are the ones most likely to be wrong.
   *
   * Carries the absolute index, because that is what `adoptDetectedWall` takes.
   * Tapping an auto wall adopts it and selects it by its new user index; the
   * rest of edit mode then works on it exactly as it does on a traced wall.
   */
  const pickableWalls = useMemo(
    () => (drawing ? drawing.parsedWalls.map((w, index) => ({ w, index })) : []),
    [drawing],
  )
  // Walls a PLACEMENT may snap/orient to: the active storey's only. Exterior
  // walls carry up plumb and inline so they're the same line either way, but
  // interior partitions change floor to floor (a second floor needs stairs, and
  // that opening moves the layout) — matching against every storey's walls at
  // once let an upstairs door align itself to a downstairs partition.
  //
  // A DETECTED WALL IS STILL A WALL. This looked only at `source === 'user'`,
  // so on a preset — whose walls all arrive as 'auto' — the list came back
  // EMPTY and there was nothing on the plan to snap or orient against. Doors and
  // windows dropped wherever the pointer was, flat, un-oriented, and no amount
  // of aiming helped, because as far as placement was concerned the building had
  // no walls at all. Same for any plan built from "Find the rest".
  //
  // Traced walls still WIN: they are the ones you drew, and detection can throw
  // off noise (a title block full of parallel lines reads as dozens of walls).
  //
  // BUT "WIN" IS PER PLACEMENT, NOT PER STOREY. This used to return the traced
  // walls ALONE the moment there was at least one, which quietly deleted every
  // detected wall on the plan as far as placement was concerned. Trace a single
  // wall in one corner and a door dropped on any of the other nineteen had
  // nothing within reach to snap or orient to: it landed a half-metre off the
  // line at yaw 0, square to the world, while BuildingModel went on cutting the
  // hole at the wall's real angle. That is the "doors don't rotate or line up"
  // bug, and it was worst in the normal workflow — trace one, find the rest,
  // start hanging doors — because one traced wall is all it took to trigger it.
  //
  // So keep both sets and let REACH decide: a traced wall still beats a detected
  // one wherever both are in range (searched first, and ties go to it), and the
  // detected walls are consulted only where no traced wall is near enough to
  // have an opinion. Detection noise can only ever affect a spot you have not
  // traced, which is exactly where it is better than nothing.
  const { tracedWalls, detectedWalls } = useMemo(() => {
    const onLevel = (w: { level?: number }) => (w.level ?? 0) === activeLevel
    const detected = drawing
      ? drawing.parsedWalls.filter((w) => w.source !== 'user' && onLevel(w))
      : []
    return {
      tracedWalls: userWalls.filter(onLevel),
      // Room edges stand in when there is no wall data at all, which is every
      // practice preset — see roomEdgeWalls. Only when `detected` is empty, so
      // a real drawing never has its walls diluted by room rectangles.
      detectedWalls:
        detected.length > 0
          ? detected
          : roomEdgeWalls(drawing?.parsedRooms ?? []),
    }
  }, [userWalls, activeLevel, drawing])
  /** Every wall a placement may consider, traced first so it wins ties. */
  const placementWalls = useMemo(
    () => [...tracedWalls, ...detectedWalls],
    [tracedWalls, detectedWalls],
  )
  // Click-target half-width for walls, ~20px of the print mapped to metres.
  const wallPickWidthM = Math.max(0.25, 20 * (width / imageWidth))

  // Entering trace/calibration auto-dismisses every panel/card/selection so the
  // workspace is clear — only the bottom-left trace badge remains.
  useEffect(() => {
    if (traceMode || overlay.calibrationMode) closeAllPanels()
  }, [traceMode, overlay.calibrationMode, closeAllPanels])

  // Ghost preview mesh — positioned by DIRECT REF MUTATION on pointermove (no
  // React state, so no per-move re-render). Visible only after the first move
  // over the print so it tracks the pointer immediately.
  const ghostRef = useRef<THREE.Mesh>(null)
  const hideGhost = () => { if (ghostRef.current) ghostRef.current.visible = false }

  // Escape cancels placement — handled by the single Escape owner in
  // WorkspaceLayout, not here. This was one of three competing window-level
  // handlers, so one press disarmed the tool AND closed unrelated drawers.

  // Yaw that aligns an object with the nearest wall, so it sits IN/along it.
  //
  // ORIENTING REACHES FURTHER THAN SNAPPING, deliberately. They used to share a
  // 1.2 m cutoff, which is about four feet — drop a window a hand's width past
  // that and it came down at 0 degrees, square to the world instead of square to
  // the wall it was obviously meant for. Turning is free and reversible: nothing
  // moves, the thing just faces the right way, and being turned toward a wall
  // 2 m off is right far more often than facing due north is. MOVING something
  // is the part that has to stay tight, because a snap that reaches too far
  // teleports what you are placing out from under your hand — so snapToWall
  // keeps its own, shorter reach.
  const ORIENT_REACH_M = 3.0
  /** Nearest wall in one set, as {distance, yaw}. */
  const nearestYawIn = (walls: typeof placementWalls, x: number, z: number) => {
    let best = Infinity, yaw = 0
    for (const w of walls) {
      const a = planeLocalToWorld([w.x1, w.y1])
      const b = planeLocalToWorld([w.x2, w.y2])
      const d = segDist(x, z, a[0], a[2], b[0], b[2])
      if (d < best) { best = d; yaw = -Math.atan2(b[2] - a[2], b[0] - a[0]) }
    }
    return { best, yaw }
  }
  const autoOrientYaw = (x: number, z: number): number => {
    // Traced walls get first refusal within reach; detected walls answer only
    // where nothing you drew is close enough to.
    const t = nearestYawIn(tracedWalls, x, z)
    if (t.best < ORIENT_REACH_M) return t.yaw
    const d = nearestYawIn(detectedWalls, x, z)
    return d.best < ORIENT_REACH_M ? d.yaw : 0
  }

  // Snap a point onto the nearest user wall (projected onto the wall centreline)
  // so wall devices sit IN the wall — boxes attach to the studs. Returns the tap
  // point unchanged when no wall is within reach.
  const SNAP_REACH_M = 1.2
  const snapOnto = (walls: typeof placementWalls, x: number, z: number) => {
    let best = SNAP_REACH_M, sx = x, sz = z, hit = false
    for (const w of walls) {
      const a = planeLocalToWorld([w.x1, w.y1])
      const b = planeLocalToWorld([w.x2, w.y2])
      const ax = a[0], az = a[2], bx = b[0], bz = b[2]
      const dx = bx - ax, dz = bz - az
      const len2 = dx * dx + dz * dz
      if (len2 < 1e-6) continue
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2))
      const px = ax + t * dx, pz = az + t * dz
      const d = Math.hypot(x - px, z - pz)
      if (d < best) { best = d; sx = px; sz = pz; hit = true }
    }
    return { x: sx, z: sz, hit }
  }
  const snapToWall = (x: number, z: number): { x: number; z: number } => {
    // Same order of precedence as the orientation: your line first, the
    // detector's only where you have not drawn one.
    const t = snapOnto(tracedWalls, x, z)
    if (t.hit) return { x: t.x, z: t.z }
    const d = snapOnto(detectedWalls, x, z)
    return { x: d.x, z: d.z }
  }

  // Final pose for a placement tap: wall devices snap ONTO the wall; everything
  // else drops where you dropped it, auto-oriented to the nearest wall.
  //
  // Stairs and lifts used to be a third case, snapped FLUSH against any wall
  // within 2.5 m. That is why placing them felt unlike everything else: drag one
  // and it teleported to a wall instead of following your hand, so you were not
  // placing it, you were nominating a wall for it. A stair is a thing you set
  // down in a room like any other — it lands where you let go, and the
  // auto-orientation still turns it to line up with a wall nearby, which helps
  // without taking the placement away from you.
  const devicePose = (x: number, z: number) => {
    const type = placeObjectType ?? ''
    // A GAP ALREADY LEFT IN THE WALL IS A DOORWAY — seat into it first.
    //
    // Walls get traced as separate runs with a space left for the opening, and
    // that space is where the door goes. Centreline snapping could never put it
    // there: the projection along a wall is clamped to that wall's own length,
    // so a point standing in the gap is off the end of BOTH flanking runs and
    // got pulled back to whichever end was nearest, sliding the door out of the
    // opening it was aimed at. No amount of aiming fixed it, because there is no
    // wall in a gap to snap to.
    if (isWallMountedType(type)) {
      const seat = seatInGap(x, z, wallSegsWorld)
      if (seat) return { x: seat.x, z: seat.z, rotationY: seat.yaw, fitWidthM: seat.widthM }
    }
    // Otherwise: doors/windows belong IN a wall — snap them onto the nearest wall
    // centreline (like wall devices) so the opening lands exactly on the wall and
    // frames in, instead of only framing when dropped pixel-perfectly on the line.
    if (isWallMountedType(type)) {
      const snapped = snapToWall(x, z)
      return { x: snapped.x, z: snapped.z, rotationY: autoOrientYaw(snapped.x, snapped.z) }
    }
    // BACK TO THE WALL (services/planPlacement). The wall's direction alone said
    // which way a piece runs but not which way it faces, so a toilet or a sofa
    // came down facing into the wall about half the time. A piece that stands
    // against a wall slides flush with its back on it; anything else just turns
    // to face away from the nearest wall. Your walls first, as everywhere.
    const segsOf = (ws: typeof placementWalls): GroundSeg[] => ws.map((w) => {
      const a = planeLocalToWorld([w.x1, w.y1]); const b = planeLocalToWorld([w.x2, w.y2])
      return { ax: a[0], az: a[2], bx: b[0], bz: b[2] }
    })
    const traced = segsOf(tracedWalls), detected = segsOf(detectedWalls)
    const depth = getCatalogItem(type)?.defaultD ?? 0.5
    if (WALL_BACKED.has(type)) {
      const flush = backToWall(x, z, depth, traced) ?? backToWall(x, z, depth, detected)
      if (flush) return flush
    }
    const near = nearestSeg(x, z, traced, ORIENT_REACH_M) ?? nearestSeg(x, z, detected, ORIENT_REACH_M)
    return { x, z, rotationY: near ? faceAwayYaw(near, x, z) : 0 }
  }

  /** The placement walls as world-space ground segments, for gap seating. */
  const wallSegsWorld = placementWalls.map((w) => {
    const a = planeLocalToWorld([w.x1, w.y1])
    const b = planeLocalToWorld([w.x2, w.y2])
    return { ax: a[0], az: a[2], bx: b[0], bz: b[2] }
  })

  // Ray → the point on the WALL FACE the pointer is actually over.
  //
  // Placement used to project every tap onto the y=0 ground plane (rayToGround).
  // Straight down that's fine, but on any tilted camera — i.e. nearly always —
  // the ray sails past the wall you aimed at and lands metres beyond it on the
  // floor. Measured in the running app: tapping mid-wall put the door 1.56 m
  // away from that wall. That is outside BOTH the 1.2 m snapToWall radius and
  // the 0.28 m opening-match threshold, so the door neither snapped onto the
  // wall nor cut an opening — it just hung in the air, or buried itself in
  // whatever other wall it happened to land in. The drift scales with camera
  // pitch and distance, which is exactly why it "worked half the time".
  //
  // Treating each wall as its vertical face and taking the nearest hit means you
  // place on the wall you can SEE. Falls back to the ground plane when the ray
  // misses every wall, so floor-standing items still drop where you tap.
  const rayToWall = (e: ThreeEvent<PointerEvent>): THREE.Vector3 | null => {
    const base = activeLevel * storeyHeight
    const top = base + ceilingM
    let bestDist = Infinity
    let hit: THREE.Vector3 | null = null
    for (const w of placementWalls) {
      const a = planeLocalToWorld([w.x1, w.y1])
      const b = planeLocalToWorld([w.x2, w.y2])
      const dx = b[0] - a[0], dz = b[2] - a[2]
      const len = Math.hypot(dx, dz)
      if (len < 1e-6) continue
      // Vertical plane containing the wall centreline (horizontal normal).
      const nx = -dz / len, nz = dx / len
      const plane = new THREE.Plane(new THREE.Vector3(nx, 0, nz), -(nx * a[0] + nz * a[2]))
      const p = new THREE.Vector3()
      if (!e.ray.intersectPlane(plane, p)) continue
      if (p.y < base - 0.1 || p.y > top + 0.1) continue          // over/under the wall
      const t = ((p.x - a[0]) * dx + (p.z - a[2]) * dz) / (len * len)
      if (t < -0.02 || t > 1.02) continue                        // past either end
      const dist = e.ray.origin.distanceTo(p)
      if (dist < bestDist) { bestDist = dist; hit = p }
    }
    return hit
  }

  // Where a placement tap lands. Used by both the ghost and the commit so the
  // preview and the drop always agree.
  //
  // Wall-mounted things (doors, windows, outlets, switches) read the WALL FACE
  // under the pointer — that is the whole point of rayToWall. Floor-standing
  // things read the GROUND, and must not consult walls at all.
  //
  // rayToWall used to run for every type. On any tilted camera — i.e. nearly
  // always — a ray aimed into a room crosses the near wall's vertical plane on
  // its way in, inside that wall's height band and length, so it counted as a
  // hit and won. The result: stairs (and furniture) stuck themselves to the
  // first wall the ray grazed and "wouldn't go inside" the building. The ground
  // fallback never fired, because the ray had not missed the walls — it had
  // passed through one.
  /** Elevation of the storey being worked on — the deck you are placing onto. */
  const placeFloorY = activeLevel * storeyHeight

  // Cast onto THIS STOREY'S deck, not grade.
  //
  // Everything cast at y=0. The camera looks down, so a ray meets grade at a
  // different x/z than it meets the second-floor deck — on an upper storey the
  // ghost sat at ground height AND drifted away from the cursor, further the
  // higher you went, while the object itself rendered up on the floor you had
  // selected. The preview and the result were on two different planes.
  const rayToPlacement = (e: ThreeEvent<PointerEvent>): THREE.Vector3 | null =>
    isWallMountedType(placeObjectType ?? '')
      ? (rayToWall(e) ?? rayToGround(e, placeFloorY))
      : rayToGround(e, placeFloorY)

  // Standing height for the placement ghost, so it previews at the real mount
  // height (wall devices / ceiling fixtures) instead of on the floor — and on
  // the storey you are actually working on, so a stair being placed upstairs
  // previews upstairs.
  const ghostY = (type: string, fallbackH: number) =>
    placeFloorY + (deviceMountHeightM(type, ceilingM) ?? fallbackH / 2)

  // Press/drag moves the ghost (imperative — no re-render, so the ghost stays
  // visible). The camera is locked while placing, so the print never drifts.
  const moveGhost = (event: ThreeEvent<PointerEvent>) => {
    if (!placeObjectType || !ghostItem) return
    event.stopPropagation()
    const p = rayToPlacement(event)
    if (!p || !ghostRef.current) return
    ghostRef.current.visible = true
    const pose = devicePose(p.x, p.z)
    ghostRef.current.position.set(pose.x, ghostY(placeObjectType, ghostItem.defaultH), pose.z)
    ghostRef.current.rotation.y = pose.rotationY
  }

  // What moves the ghost, which is NOT the same question on a finger and a mouse.
  //
  // TOUCH has no hover. A move event only ever arrives with a finger already
  // down, so press-drag-drop is the entire interaction: the item parks hi-vis at
  // the plan's edge, you grab it, you drag it, you let go. Gating on `buttons`
  // is what makes that work.
  //
  // A MOUSE hovers, and gating it on `buttons` too meant nothing happened until
  // you pressed — so unless you already knew there was an item parked in the
  // corner waiting to be grabbed, there was no preview at all. The ghost
  // following the cursor is the thing people actually remember and want: you see
  // exactly what you are about to drop, and exactly where, before committing.
  //
  // The old objection — that a hovering mouse "teleported the parked ghost away
  // before you could reach it" — was really a complaint about being made to
  // fetch it. When the ghost tracks the cursor there is nothing to fetch: it is
  // already under your hand, and a click drops it.
  const dragGhost = (event: ThreeEvent<PointerEvent>) => {
    if (event.pointerType === 'touch' && event.buttons === 0) return
    moveGhost(event)
  }

  // Tap on the print places the object right there (map is locked → precise),
  // auto-oriented to the nearest wall. No separate Place button to chase.
  const placeAtPointer = (event: ThreeEvent<PointerEvent>) => {
    if (!placeObjectType || !ghostItem) return
    event.stopPropagation()
    const p = rayToPlacement(event)
    if (!p) return
    commitPlacement(devicePose(p.x, p.z))
  }

  const commitPlacement = (pose: { x: number; z: number; rotationY: number; fitWidthM?: number }) => {
    if (!placeObjectType || !drawing) return
    const placingType = placeObjectType   // captured: closeAllPanels() clears it below
    const item = getCatalogItem(placeObjectType)
    const id = genObjectId()

    // Electrical fixtures auto-connect to the nearest circuit line within 3 ft.
    let circuitId: string | undefined
    if (ELECTRICAL_TRAY_ORDER.includes(placeObjectType) && electricalLines.length > 0) {
      const [px, py] = worldToPixelRaw(new THREE.Vector3(pose.x, 0, pose.z))
      const maxPx = (3 * 304.8) / (drawing.scaleMmPerPx ?? 8)
      let best = maxPx
      let nearestLineId: string | undefined
      for (const l of electricalLines) {
        const d = segDist(px, py, l.x1, l.y1, l.x2, l.y2)
        if (d < best) { best = d; nearestLineId = l.id }
      }
      if (nearestLineId) circuitId = circuits.find((c) => c.lineIds.includes(nearestLineId!))?.id
    }

    // Unclamped: a Draw It sheet runs past the raster's edges into negative
    // pixels, and a clamped position put a tub dropped by the top wall at
    // y = 0, so the pipe ran to the middle of the room (28 Dec 2026).
    const [opx, opy] = worldToPixelRaw(new THREE.Vector3(pose.x, 0, pose.z))
    // A preset (Patio Door, Closet Door) lands as the type it stands for, Type
    // already set, sized against THAT type's catalog width.
    const as = item?.placesAs
    const base = as ? getCatalogItem(as.type) : item
    const widthM = pose.fitWidthM ?? item?.defaultW
    const heightM = item?.defaultH
    addPlacedObject({
      id,
      type: as?.type ?? placeObjectType,
      ...(as ? { subtype: as.subtype } : {}),
      x: pose.x,
      z: pose.z,
      rotationY: pose.rotationY,
      // Seated into an existing gap? Fill it, rather than dropping a stock-width
      // leaf into an opening that was framed for something else.
      scaleX: widthM && base?.defaultW ? widthM / base.defaultW : 1,
      scaleZ: 1,
      scaleY: heightM && base?.defaultH ? heightM / base.defaultH : 1,
      label: item?.label ?? placeObjectType,
      circuitId,
      pxX: opx,
      pxY: opy,
      // Stamp the storey being worked, so the object renders on that floor and
      // only cuts openings in that floor's walls.
      level: activeLevel,
      // Stair settings chosen before placing — you size a stair to the hole it
      // has to fit, so it lands already configured rather than needing a second
      // pass. Spread last so it only ever adds stair fields.
      ...(placeObjectType === 'stairs' ? { ...placeStairCfg, stairMaterial: placeStairCfg.stairMaterial ?? stairMaterialForFloor(drawing?.parsedWalls ?? [], activeLevel) } : {}),
      ...(placingType === 'parkade-entrance' ? { entranceId: `parkade-${id}` } : {}),
    })
    // A way into a parkade below grade comes with its ramp down from outside,
    // straight out from the wall, its low end at the gate. One piece: they
    // move, turn and go together.
    if (placingType === 'parkade-entrance' && activeLevel < 0) {
      const ramp = getCatalogItem('parkade-ramp')
      const sign = outsideSign(pose.rotationY, { x: opx, y: opy }, wallsCentrePx(drawing.parsedWalls, activeLevel))
      // Long enough to come down a storey to code: 10%, then 12.5% (services/rampCode).
      const defaultD = ramp?.defaultD ?? 20.1
      const runM = Math.max(defaultD, codeRampRunM(ramp?.defaultH ?? 2.9))
      const r = rampPose(pose, sign, runM)
      const [rpx, rpy] = worldToPixelRaw(new THREE.Vector3(r.x, 0, r.z))
      addPlacedObject({
        id: genObjectId(), type: 'parkade-ramp', label: 'Parkade entry ramp',
        x: r.x, z: r.z, rotationY: r.rotationY, scaleX: 1, scaleY: 1, scaleZ: runM / defaultD,
        pxX: rpx, pxY: rpy, level: activeLevel, entranceId: `parkade-${id}`,
      })
    }
    // A LIGHT NEEDS A CEILING. Placed anyway — where it goes is still right —
    // but with nothing over it to hang from, the workspace says so and offers
    // to put the ceiling on.
    if (CEILING_DEVICES.has(placingType)) {
      const covered = floorsAreas.some((a) => CEILING_TYPES.has(a.elementType) && (a.level ?? 0) === activeLevel
        && opx >= Math.min(a.x1, a.x2) && opx <= Math.max(a.x1, a.x2)
        && opy >= Math.min(a.y1, a.y2) && opy <= Math.max(a.y1, a.y2))
      useFloorplanLocalStore.getState().setCeilingNotice(covered ? null : activeLevel)
    }
    setPlaceObjectType(null)
    hideGhost()
    // Don't auto-open the editor on placement — on a phone the card covers the
    // whole scene, so the object you just placed looks like it never rendered.
    // Drop it in plain sight; tap it any time to open the editor.
    closeAllPanels()
    // Keep-placing: re-arm the same type (after closeAllPanels clears it) so the
    // user can drop a run of boxes/devices without re-picking from the tray.
    if (keepPlacing) setPlaceObjectType(placingType)
  }

  const ghostItem = placeObjectType ? getCatalogItem(placeObjectType) : null
  // Footprint the ghost should show. Doors/windows are drawn as a thin marker in
  // the wall; a stair is whatever the solver says it is; everything else is its
  // catalog size.
  const ghostDims = (() => {
    const w = ghostItem?.defaultW ?? 1
    const d = ghostItem?.defaultD ?? 1
    if (placeObjectType === 'door' || placeObjectType === 'window' || ghostItem?.placesAs) return { w, d: 0.06 }
    if (placeObjectType === 'stairs') {
      const sol = solveStair({
        totalRiseM: ghostItem?.defaultH ?? 2.9,
        shape: stairShapeFromSubtype(placeStairCfg.subtype),
        treadM: placeStairCfg.treadM,
        widthM: placeStairCfg.stairWidthM,
        landingM: placeStairCfg.landingM,
      })
      return { w: sol.footprint.widthM, d: Math.max(0.3, sol.footprint.lengthM) }
    }
    return { w, d }
  })()

  // Arm an item → it appears hi-vis at the EDGE of the workspace (near-left
  // corner of the plan), not centred over it — so it's clearly grabbable and
  // doesn't cover where you're about to drop it. Grab it, hold-drag it into
  // place, release to drop. (Camera is locked while placing, so drag moves the
  // ghost, not the view.)
  useEffect(() => {
    if (!placeObjectType || !ghostItem) return
    const id = requestAnimationFrame(() => {
      if (!ghostRef.current) return
      const edgeX = overlay.position[0] - width * 0.38
      const edgeZ = overlay.position[1] + depth * 0.42
      const pose = devicePose(edgeX, edgeZ)
      ghostRef.current.position.set(pose.x, ghostY(placeObjectType, ghostItem.defaultH), pose.z)
      ghostRef.current.rotation.y = pose.rotationY
      ghostRef.current.visible = true
    })
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeObjectType])

  // Colour of the line currently being traced, by active discipline/selection.
  const activeLineColor =
    activeTraceLayer === 'plumbing' ? plumbingColorFor(plumbElement, plumbTemp)
    : activeTraceLayer === 'electrical' ? electricalColorFor(elecElement, elecRole)
    : activeTraceLayer === 'hvac' ? hvacColorFor(hvacElement)
    : activeTraceLayer === 'floors' ? LAYER_COLORS.floors
    : activeTraceLayer === 'roof' ? LAYER_COLORS.roof
    : LAYER_COLORS.framing

  // Electrical code violations (red markers on the print).
  //
  // Only once there IS electrical work to judge. The electrical layer is visible
  // by default, so this used to scatter red rings over a plan with no outlets
  // and no circuits on it — flagging code problems against work nobody had done
  // yet. A validator that cries before you start is noise you learn to ignore.
  const hasElectricalWork = placedObjects.some((o) => OUTLET_TYPES.has(o.type)) || electricalLines.length > 0
  const violations = (drawing && visibleLayers.has('electrical') && hasElectricalWork)
    ? validateElectrical({
        userWalls: userWalls,
        outlets: placedObjects
          .filter((o) => OUTLET_TYPES.has(o.type))
          .map((o) => { const [px, py] = worldToPixelRaw(new THREE.Vector3(o.x, 0, o.z)); return { x: px, y: py, type: o.type, circuitId: o.circuitId } }),
        circuits,
        electricalLines,
        mmPerPx: drawing.scaleMmPerPx,
      })
    : []

  // A shared picture of Plan view is a dimensioned plan: every wall's length,
  // whatever the Nameplates setting, for the moment it is taken.
  const lengthWallIdx = nameplateTier > 0 || shareCapture
    ? levelWallIdx
    : (drawEditing && editPick != null && levelWallIdx.includes(editPick) ? [editPick] : [])

  // ─── render (Three.js only) ────────────────────────────────────────────

  return (
    <>
      {/* Ghost ceiling — a faint plane at ceiling height for the WHOLE HVAC flow
          (whenever the HVAC discipline is active, not just mid-trace), so ducts
          can be run "in the ceiling" before a real ceiling exists. It tracks the
          active storey + the plan's orientation, the way a placed door orients to
          its wall; the ducts still render up at the ceiling band. */}
      {/* ONLY WHILE ACTUALLY TRACING. This used to appear whenever HVAC was the
          selected discipline, which turned out to mean "most of the time": in
          the layer list, tapping a trade's NAME makes it the active layer, so
          anyone tapping HVAC to look at it got a full-footprint sheet hanging
          over the whole model at ceiling height, with nothing to explain it.
          The plane exists so ducts can be run before a real ceiling is built —
          that is a TRACING need, and it has no business being there when you
          are only looking. */}
      {drawing && drawing.status === 'ready' && activeTraceLayer === 'hvac' && traceMode && (
        <group position={[overlay.position[0], activeLevel * storeyHeight + ceilingM, overlay.position[1]]} rotation={[0, rotationRad, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} userData={{ noPick: true }}>
            <planeGeometry args={[width, depth]} />
            <meshBasicMaterial color="#a78bfa" transparent opacity={0.1} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}
      {/* Looking straight down, the workspace is endless graph paper. */}
      {drawing && planView && graphPaper && <GraphPaper y={traceElevation} metric={paperMetric} />}
      {/* Every wall's length while you draw, like the Draw it sheet, and for
          the moment a picture of Plan view is shared, so the picture that goes
          out is a dimensioned plan, not bare lines. Nameplates Off: only the
          picked wall's length, so it can still be typed. */}
      {drawing?.scaleMmPerPx && planView && ((traceMode && activeTraceLayer === 'framing') || shareCapture) && lengthWallIdx.length > 0 && (
        <WallLengths
          walls={lengthWallIdx.map((i) => userWalls[i])}
          toWorld={planeLocalToTrace}
          offsetPx={600 / drawing.scaleMmPerPx}
          minPx={609.6 / drawing.scaleMmPerPx}
          label={(lenPx) => {
            const { activeUnit, lengthFormat } = useConfigStore.getState()
            return formatMeasureMm(lenPx * drawing.scaleMmPerPx!, activeUnit, lengthFormat)
          }}
          live={drawEditing && !shareCapture ? {
            typing: lengthTyping != null && lengthTyping === editPick ? lengthWallIdx.indexOf(lengthTyping) : null,
            // A tap picks that wall; on the wall already picked, it types.
            onTap: (k) => { const i = lengthWallIdx[k]; setLengthTyping(i === editPick ? i : null); setEditPick(i) },
            onHold: (k) => { setEditPick(lengthWallIdx[k]); setLengthTyping(lengthWallIdx[k]) },
            onTyped: (_k, text) => {
              const ok = editTypedLength(text)
              if (ok) setLengthTyping(null)
              return ok
            },
            onCancel: () => setLengthTyping(null),
          } : null}
        />
      )}
      {/* Tap-catcher — deliberately OUTSIDE the `overlay.visible && texture`
          gate below. It used to live inside that group, which meant hiding the
          print ("🙈 Hide plan") also unmounted the catcher and tracing died
          silently with nothing to tap. That bit hardest on upper floors, where
          dismissing the ground plan is the natural thing to do. Position and
          local offset mirror the print group exactly so the catch plane sits at
          the identical world height it always did (0.03 + traceElevation). */}
      {drawing && (traceMode || overlay.calibrationMode) && (
        <group
          position={[overlay.position[0], 0.01 + traceElevation, overlay.position[1]]}
          rotation={[0, rotationRad, 0]}
        >
          {/* Catcher stays present throughout trace/calibration so a tap always
              registers (incl. resuming after a double-tap unlock). When unlocked
              a DRAG still orbits the camera (OrbitControls reads the DOM event);
              a TAP places + re-locks. */}
          {/* Far larger than the print so floors/roofs can be pulled well past
              the drawing edge ("for miles"); walls still clamp to bounds.
              This mesh is now purely an EVENT TARGET — it decides which taps get
              caught, but not where they land. The tap point is derived from the
              pointer ray instead (see rayToTracePlane), because this mesh's
              reported intersection was degenerate. */}
          <mesh
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, 0.02, 0]}
            onPointerDown={handleWorkspacePointerDown}
            onPointerMove={handleWorkspacePointerMove}
            onPointerUp={handleWorkspacePointerUp}
            onPointerLeave={handleWorkspacePointerCancel}
            onPointerCancel={handleWorkspacePointerCancel}
          >
            <planeGeometry args={[Math.max(width, depth) * 12, Math.max(width, depth) * 12]} />
            <meshBasicMaterial transparent opacity={0.02} color="#ffffff" side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}

      {drawing && overlay.visible && texture && (
        <group
          /* Lifted to the active storey: the print image + the edit handles in
             this group rise together, so you trace on the floor you're working
             and the print stays coplanar with the catcher above.
             …and DROPPED clear of the slab once a building stands on it, so the
             drawing reads as the sheet under the work rather than a texture
             painted on the floor. Visual only, and zero while tracing or
             calibrating — see printPlane.ts. */
          position={[overlay.position[0], 0.01 + traceElevation + printDrop, overlay.position[1]]}
          rotation={[0, rotationRad, 0]}
        >
          {/* Left alone for a long while, the print wanders off. Wraps the
              IMAGE only — the tap-catcher and every trace handle sit outside
              this group, so nothing it does can move a coordinate. See
              PrintWalkabout. */}
          <PrintWalkabout enabled={printMayWander} width={width} depth={depth}>
            <mesh
              rotation={[-Math.PI / 2, 0, 0]}
              /* Optionally keep the IMAGE at ground while the group (and the
                 separate tap-catcher above) stay lifted to the active storey — so
                 an upper floor isn't muddled with the ground plan floating up. */
              position={[0, overlay.printAtGround ? -traceElevation : 0, 0]}
              userData={{ layer: 'floors', noPick: true }}
            >
              <planeGeometry args={[width, depth]} />
              <meshBasicMaterial
                map={texture}
                transparent
                opacity={printOpacity}
                depthWrite={false}
                side={THREE.DoubleSide}
              />
            </mesh>
          </PrintWalkabout>

          {/* THE OLD MOVE / RESIZE / TURN HANDLES — hidden (Mitchell, 1 Dec
              2026: "absolutely useless"). They came up while setting the
              scale, right where point A and B are tapped, and a tap that
              caught one moved or stretched the print instead. The scale and
              the print's shape set its size; nothing else needs them. */}
          {SHOW_PRINT_HANDLES && canEdit && (
            <>
              <mesh
                position={[0, 0.02, 0]}
                onPointerDown={(e) => onDragStart(e, { kind: 'move' })}
                onPointerMove={onDragMove}
                onPointerUp={onDragEnd}
              >
                <circleGeometry args={[0.22 * hScale, 24]} />
                <meshBasicMaterial color="#facc15" />
              </mesh>

              {[
                { x: -halfW, z: -halfD, sx: -1 as const, sz: -1 as const },
                { x: halfW, z: -halfD, sx: 1 as const, sz: -1 as const },
                { x: halfW, z: halfD, sx: 1 as const, sz: 1 as const },
                { x: -halfW, z: halfD, sx: -1 as const, sz: 1 as const },
              ].map((corner, idx) => (
                <mesh
                  key={`corner-${idx}`}
                  position={[corner.x, 0.03, corner.z]}
                  onPointerDown={(e) => onDragStart(e, { kind: 'corner', signX: corner.sx, signZ: corner.sz })}
                  onPointerMove={onDragMove}
                  onPointerUp={onDragEnd}
                >
                  <sphereGeometry args={[0.16 * hScale, 16, 16]} />
                  <meshBasicMaterial color="#38bdf8" />
                </mesh>
              ))}

              {[
                { x: -halfW, z: 0, axis: 'x' as const },
                { x: halfW, z: 0, axis: 'x' as const },
                { x: 0, z: -halfD, axis: 'z' as const },
                { x: 0, z: halfD, axis: 'z' as const },
              ].map((edge, idx) => (
                <mesh
                  key={`edge-${idx}`}
                  position={[edge.x, 0.03, edge.z]}
                  onPointerDown={(e) => onDragStart(e, { kind: 'edge', axis: edge.axis })}
                  onPointerMove={onDragMove}
                  onPointerUp={onDragEnd}
                >
                  <boxGeometry args={[0.22 * hScale, 0.08 * hScale, 0.22 * hScale]} />
                  <meshBasicMaterial color="#22d3ee" />
                </mesh>
              ))}

              <mesh
                position={[0, 0.03, halfD + 0.9]}
                onPointerDown={(e) => onDragStart(e, { kind: 'rotate' })}
                onPointerMove={onDragMove}
                onPointerUp={onDragEnd}
              >
                <torusGeometry args={[0.2 * hScale, 0.05 * hScale, 12, 24]} />
                <meshBasicMaterial color="#f472b6" />
              </mesh>
            </>
          )}
        </group>
      )}

      {/* A wall being moved upstairs is flush with the wall below: dotted
          along the whole of that wall (services/stacking). */}
      {moveStack && (() => {
        const k = scaleAt([moveStack.a.x, moveStack.a.y]).worldPerScreenPx
        const a = planeLocalToTrace([moveStack.a.x, moveStack.a.y]), b = planeLocalToTrace([moveStack.b.x, moveStack.b.y])
        return <Line points={[[a[0], a[1] + 0.03, a[2]], [b[0], b[1] + 0.03, b[2]]]} color="#fbbf24" lineWidth={1.5} dashed dashSize={4 * k} gapSize={5 * k} />
      })()}

      {traceWorldPoints.length > 1 && (wallTraceStyle === 'dotted' || wallTraceStyle === 'both') && (
        <Line points={traceWorldPoints} color="#38bdf8" lineWidth={4} dashed dashScale={1.5} dashSize={0.3} gapSize={0.18} />
      )}

      {traceWorldPoints.length > 1 && (wallTraceStyle === 'arrow' || wallTraceStyle === 'both') && (
        <TraceArrow start={traceWorldPoints[0]} end={traceWorldPoints[traceWorldPoints.length - 1]} />
      )}

      {/* Live rubber-band previews (trace line, floors/roof rect, calibration arrow).
          Isolated in a sub-component so only it re-renders on every pointermove —
          the large FloorplanOverlay parent is spared the per-frame reconciliation. */}
      <RubberBandPreview
        planeLocalToTrace={planeLocalToTrace}
        floorsRectWorld={floorsRectWorld}
        traceElevation={traceElevation}
        activeLineColor={activeLineColor}
        calibrationMode={overlay.calibrationMode}
        mmPerPx={drawing?.scaleMmPerPx ?? null}
        onTypedLength={onTypedLength}
        draw={drawBridge}
      />

      {/* BEND THE LAST WALL: the ring on its middle. The run carries on from
          its end either way, so bending never costs the corner. */}
      {(() => {
        const leg = legShown
        if (!drawing?.scaleMmPerPx || !traceMode || tracePaused || traceStyle !== 'line' || activeTraceLayer !== 'framing'
          || traceShape !== 'wall' || !traceStart || !leg
          || Math.hypot(leg.end[0] - traceStart[0], leg.end[1] - traceStart[1]) > 1e-6) return null
        const sc = scaleAt(leg.end)
        // Too short on screen to hold a ring clear of both its ends.
        if (Math.hypot(leg.end[0] - leg.start[0], leg.end[1] - leg.start[1]) * sc.pxPerPrintPx < 110) return null
        const mmPerPx = drawing.scaleMmPerPx
        return (
          <BendHandle
            key={`${leg.start.join(',')}:${leg.end.join(',')}`}
            a={leg.start} b={leg.end} bulge={leg.bulge}
            toWorld={planeLocalToTrace}
            worldPerScreenPx={sc.worldPerScreenPx}
            toPixel={(e) => { const p = rayToTracePlane(e); return p ? toPixel(p) : null }}
            color={activeLineColor}
            radiusLabel={(b) => {
              const arc = arcOf({ x: leg.start[0], y: leg.start[1] }, { x: leg.end[0], y: leg.end[1] }, b)
              if (!arc) return null
              const { activeUnit, lengthFormat } = useConfigStore.getState()
              return `R ${formatMeasureMm(arc.r * mmPerPx, activeUnit, lengthFormat)}`
            }}
            onBend={(b) => { bendLastWall(b) }}
            onTypedRadius={bendToRadius}
          />
        )
      })()}

      {/* Committed floor and roof areas — outlines at each area's storey
          elevation.

          KNOCKED BACK IN PLAN VIEW. Seen from above these are big bright
          rectangles laid straight over the drawing — the roof one especially,
          since it rings everything at the overhang line. While you are tracing
          in 3D that is the point: it is the thing you just drew. In plan you
          are reading the PRINT, judging whether a detected line sits on a wall,
          and a hot pink ring over the top of it is competing with the only
          thing you are actually looking at. They stay visible, because the gap
          between the two IS the eave and is worth seeing — just quiet enough to
          be context rather than the subject. */}
      {/* ONLY WHILE THEY ARE THE WORK. These are tracing aids: the rectangle
          you drew to say "a floor here", "a roof over this". Once the floor
          and roof are built, the outline was still hung on the finished house
          — the roof's as a hot pink band round the top of the walls, under the
          eaves, that nobody could name and nothing turned off. Now they show
          while you trace floors or roofs, and faintly in plan view where the
          gap between them reads as the eave; the built model stands alone. */}
      {showAreaOutlines && visibleLayers.has('floors') && floorsAreas.map((a) => (
        <Line
          key={`floor-${a.id}`}
          points={raiseRectPts(a.shape && a.shape.length >= 3
            // An angled floor's outline is its shape, closed back on itself.
            ? [...a.shape, a.shape[0]].map(([fx, fy]) => planeLocalToWorld([a.x1 + fx * (a.x2 - a.x1), a.y1 + fy * (a.y2 - a.y1)]) as [number, number, number])
            : floorsRectWorld(a.x1, a.y1, a.x2, a.y2), areaElevation(a.level ?? 0, CEILING_TYPES.has(a.elementType)))}
          color={LAYER_COLORS.floors}
          lineWidth={planView ? 1.2 : 2.5}
          transparent={planView}
          opacity={planView ? 0.42 : 1}
        />
      ))}

      {showAreaOutlines && visibleLayers.has('roof') && roofAreas.map((a) => (
        <Line
          key={`roof-${a.id}`}
          points={raiseRectPts(a.shape && a.shape.length >= 3
            // A roof over an L or T follows the walls, as the floor does.
            ? [...a.shape, a.shape[0]].map(([fx, fy]) => planeLocalToWorld([a.x1 + fx * (a.x2 - a.x1), a.y1 + fy * (a.y2 - a.y1)]) as [number, number, number])
            : floorsRectWorld(a.x1, a.y1, a.x2, a.y2), areaElevation(a.level ?? 0, true))}
          color={LAYER_COLORS.roof}
          lineWidth={planView ? 1.2 : 2.5}
          transparent={planView}
          opacity={planView ? 0.42 : 1}
        />
      ))}

      {/* Committed trade lines drawn on the print, coloured by field convention.
          IN EDIT MODE, tapping a run selects it (edit-on-the-fly → the rail, or
          the panel's Delete). The selected run is highlighted. Outside edit mode
          a run is just drawn — nothing on the model answers a tap. */}
      {(() => {
        const editable = editMode && !traceMode && !placeObjectType
        const renderRun = (trade: 'plumbing' | 'electrical' | 'hvac', l: TracedLine, color: string) => {
          const sel = selectedLine?.trade === trade && selectedLine.id === l.id
          return (
            <Line
              key={`${trade}-${l.id}`}
              points={[planeLocalToWorld([l.x1, l.y1]), planeLocalToWorld([l.x2, l.y2])]}
              color={sel ? '#fde047' : color}
              lineWidth={sel ? 7 : 4}
              onClick={editable ? (e) => { e.stopPropagation(); selectLineExclusive(trade, l.id) } : undefined}
            />
          )
        }
        return (
          <>
            {visibleLayers.has('plumbing') && plumbingLines.map((l) => renderRun('plumbing', l, plumbingColor(l)))}
            {visibleLayers.has('electrical') && electricalLines.map((l) => renderRun('electrical', l, electricalColor(l)))}
            {visibleLayers.has('hvac') && hvacLines.map((l) => renderRun('hvac', l, hvacColor(l)))}
          </>
        )
      })()}

      {/* Electrical code violations — red markers on the print. */}
      {violations.map((v) => {
        const p = planeLocalToWorld([v.x, v.y])
        return (
          <mesh key={v.id} position={[p[0], 0.12, p[2]]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.18, 0.3, 20]} />
            <meshBasicMaterial color="#ef4444" side={THREE.DoubleSide} transparent opacity={0.9} />
          </mesh>
        )
      })}

      {pendingWalls?.map((w, i) => (
        <Line
          key={`pending-${i}`}
          points={[planeLocalToWorld([w.x1, w.y1]), planeLocalToWorld([w.x2, w.y2])]}
          color="#4ade80"
          lineWidth={5}
          dashed
          dashScale={1.4}
          dashSize={0.26}
          gapSize={0.14}
        />
      ))}

      {traceMode && traceStyle === 'line' && traceStart && (
        <ScreenDot position={planeLocalToTrace(traceStart)} radiusPx={6} color={activeLineColor} />
      )}

      {/* Placement catcher — a huge inside-out sphere AROUND the scene so the
          pointer ray always hits it at ANY zoom/camera height (a flat overhead
          plane was missed once the camera dipped below it, so the ghost only
          showed from far away). The hit point is ignored — moveGhost/placeAtPointer
          project the event ray to the y=0 ground for the true floor point. */}
      {placeObjectType && (
        // Press shows + moves the ghost to the finger, drag follows it, release
        // drops it there — so you DRAG the ghost into place instead of tapping
        // blindly. A plain tap (press+release, no move) still places at the tap.
        <mesh onPointerDown={moveGhost} onPointerMove={dragGhost} onPointerUp={placeAtPointer}>
          <sphereGeometry args={[800, 16, 12]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.BackSide} />
        </mesh>
      )}

      {/* Ghost preview — translucent box following the pointer while placing.
          Mounted (hidden) the moment a tray item is armed; positioned by direct
          ref mutation on pointermove. position prop is only the mount default —
          no re-render happens during a placement session, so imperative moves stick. */}
      {/* The ghost is the REAL size of what will land. For a stair that is the
          solved run, not the catalog box: a typical storey solves to about 4 m of
          run against a 3.6 m catalog depth, so dragging the box meant grabbing
          one thing and dropping another. */}
      {placeObjectType && ghostItem && (
        <mesh ref={ghostRef} visible={false} position={[0, ghostItem.defaultH / 2, 0]}>
          <boxGeometry args={[ghostDims.w, ghostItem.defaultH, ghostDims.d]} />
          {/* Hi-vis "grab me": the item's colour with a bright outline so it
              clearly reads as the thing to pick up and drag into place. */}
          <meshStandardMaterial
            color={ghostItem.color}
            transparent
            opacity={0.85}
            depthWrite={false}
          />
          <Edges color="#38bdf8" lineWidth={2.5} />
        </mesh>
      )}

      {/* Wall select: invisible click targets on each UNSELECTED wall.

          EDIT MODE ONLY. Edit mode exists to say "I am changing things now", so
          nothing is selectable outside it — a tap on the model while you are just
          looking should never grab a component.

          The target is the wall's REAL VOLUME — full storey height, standing at
          its own level. It used to be a flat 8cm plate lying on the print, which
          meant tapping the wall you can actually see (2.4m of studs) hit nothing
          at all: you had to find the thin sliver down on the drawing. Repeated
          taps on the framing left editSelected null, so a wall's controls were
          unreachable by touching the wall — and once a floor deck went down, that
          sliver was buried under it as well. Now the thing you point at is the
          thing you select, which is the whole premise of edit mode. */}
      {editMode && canEditWalls && !placeObjectType && pickableWalls.map(({ w, index }) => {
        // The user index is what selection, hover and the rail all speak in.
        // An auto wall has none yet — it gets one the moment it is tapped.
        const i = w.source === 'user' ? userWalls.indexOf(w) : -1
        if (i >= 0 && i === selectedWallIndex) return null
        const a = planeLocalToWorld([w.x1, w.y1])
        const b = planeLocalToWorld([w.x2, w.y2])
        const len = Math.hypot(b[0] - a[0], b[2] - a[2])
        if (len < 0.05) return null
        const ang = Math.atan2(b[2] - a[2], b[0] - a[0])
        const editHovered = editMode && editHover?.kind === 'wall' && i >= 0 && editHover.id === String(i)
        const wallBase = (w.level ?? 0) * storeyHeight
        return (
          <group
            key={`wall-pick-${index}`}
            /* Named as well as keyed: a React key is not a three.js name, and
               without one there is no way to tell a wall's pick box from the
               roof's when walking the scene — which is exactly what a driven
               test has to do to tap a wall on purpose. */
            name={`wall-pick-${index}`}
          >
            {editHovered && <Line points={[a, b]} color="#22d3ee" lineWidth={6} />}
            <mesh
              position={[(a[0] + b[0]) / 2, wallBase + ceilingM / 2, (a[2] + b[2]) / 2]}
              rotation={[0, -ang, 0]}
              userData={{ pick: {
                key: `wall:${drawing?.id}:${index}`,
                select: () => {
                  if (!drawing) return
                  const ui = i >= 0 ? i : adoptDetectedWall(drawing.id, index)
                  if (ui >= 0) selectWallExclusive(ui)
                },
              } }}
              onPointerDown={(e) => {
                // Trim acts on the wall you point at, whatever is behind it.
                // Otherwise the tap may belong to something further back — see
                // tapCycle — and has to be let through to it.
                if (!wallTrimArmed && !tapCycle.mine(e, `wall:${drawing?.id}:${index}`)) return
                e.stopPropagation()
                // TRIM armed → this tap removes the PIECE of wall you pointed at
                // rather than selecting it. Derive the point from the ray (the
                // same reason tracing does — a mesh intersection can be
                // degenerate), then disarm so one arm = one trim.
                if (!drawing) return
                // Adopt first: trim and select both address user walls, and an
                // auto wall has no user index until it is taken over.
                const ui = i >= 0 ? i : adoptDetectedWall(drawing.id, index)
                if (ui < 0) return
                if (wallTrimArmed) {
                  const hit = rayToTracePlane(e) ?? e.point
                  const [px, py] = toPixel(hit)
                  trimUserWallAt(drawing.id, ui, px, py)
                  setWallTrimArmed(false)
                  return
                }
                // Already the selected wall: the press is a free move. The
                // drag body at its foot was the only handle, and in 3D the
                // full-height pick box above it caught the finger first.
                if (canEditWalls && ui === selectedWallIndex) {
                  onDragStart(e, { kind: 'wall', wallIndex: ui } as DragState)
                  return
                }
                selectWallExclusive(ui)
              }}
              onPointerOver={editMode ? (e) => { e.stopPropagation(); if (i >= 0) setEditHover({ kind: 'wall', id: String(i) }) } : undefined}
              onPointerOut={editMode ? () => setEditHover(null) : undefined}
            >
              <boxGeometry args={[len, ceilingM, wallPickWidthM]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          </group>
        )
      })}

      {/* Selected wall — yellow highlight + a whole-wall drag body and two
          endpoint handles. Grab the body to slide the wall; grab an end to
          re-aim it. Move/up are handled by the global catcher below so a fast
          drag never drops off the thin handle. */}
      {canEditWalls && selectedWallIndex != null && userWalls[selectedWallIndex] && (() => {
        const idx = selectedWallIndex
        const w = userWalls[idx]
        const a = planeLocalToWorld([w.x1, w.y1])
        const b = planeLocalToWorld([w.x2, w.y2])
        const len = Math.hypot(b[0] - a[0], b[2] - a[2])
        const ang = Math.atan2(b[2] - a[2], b[0] - a[0])
        return (
          <group key="wall-edit">
            <Line points={[a, b]} color="#facc15" lineWidth={7} />
            {len >= 0.05 && (
              <mesh
                position={[(a[0] + b[0]) / 2, 0.07, (a[2] + b[2]) / 2]}
                rotation={[0, -ang, 0]}
                onPointerDown={(e) => onDragStart(e, { kind: 'wall', wallIndex: idx } as DragState)}
              >
                <boxGeometry args={[len, 0.08, wallPickWidthM]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} />
              </mesh>
            )}
            {([['start', a], ['end', b]] as const).map(([which, p]) => (
              <ScreenDot
                key={which}
                position={[p[0], 0.1, p[2]]}
                radiusPx={12}
                color="#facc15"
                onPointerDown={(e) => onDragStart(e, { kind: 'wall-end', wallIndex: idx, end: which } as DragState)}
              />
            ))}
          </group>
        )
      })()}

      {/* ▱ BALCONY — outlines, the first tap, the picked one's chip. */}
      {traceMode && drawBalcony && (() => {
        const pickedB = balShapes.find((x) => x.b.id === balPick && !x.ghost)
        const b = pickedB?.b
        const sh = pickedB?.shape
        const upd = (patch: Parameters<ReturnType<typeof useAppStore.getState>['updateBalcony']>[1]) => { if (b) useAppStore.getState().updateBalcony(b.id, patch) }
        const { activeUnit, lengthFormat } = useConfigStore.getState()
        return (
          <BalconyAids
            toWorld={planeLocalToTrace}
            outlines={balShapes.map((x) => ({ corners: [x.shape!.a, x.shape!.b, x.shape!.c, x.shape!.d] as [[number, number], [number, number], [number, number], [number, number]], picked: x.b.id === balPick && !x.ghost, ghost: x.ghost }))}
            first={balFirst?.at ?? null}
            picked={sh ? [(sh.a[0] + sh.c[0]) / 2, (sh.a[1] + sh.c[1]) / 2] : null}
            depthText={b ? formatMeasureMm(b.depthM * 1000, activeUnit, lengthFormat) : ''}
            kind={b?.kind ?? 'wood'}
            guard={b?.guard ?? 'glass'}
            stack={!!b?.stack}
            onTypedDepth={(text) => {
              const mm = parseSizeMm(text)
              if (!b || mm == null || mm < BALCONY_SPEC.minDepthM * 1000 || mm > BALCONY_SPEC.maxDepthM * 1000) return false
              upd({ depthM: mm / 1000 }); return true
            }}
            onKind={() => upd({ kind: b?.kind === 'concrete' ? 'wood' : 'concrete' })}
            onGuard={() => upd({ guard: b?.guard === 'glass' ? 'picket' : 'glass' })}
            onStack={() => upd({ stack: !b?.stack })}
            onDelete={() => { if (b) { useAppStore.getState().removeBalcony(b.id); setBalPick(null) } }}
          />
        )
      })()}

      {/* ▭ ROOMS — the room picked, its chip, and every room's own settings. */}
      {traceMode && drawRooms && (() => {
        const labels = roomsHere
          .filter((r) => r.id !== roomPick?.id && roomRegions.get(r.id))
          .map((r) => {
            const n = r.bulkheads?.length ?? 0
            const parts = [r.heightM != null ? `↕ ${roomHeightText(r.heightM)}` : '', n ? `${n} bulkhead${n > 1 ? 's' : ''}` : ''].filter(Boolean)
            return { at: [r.x, r.y] as [number, number], text: parts.join(' · ') }
          })
          .filter((l) => l.text)
        const bulkLines: Array<[[number, number], [number, number]]> = []
        for (const r of roomsHere) {
          const region = roomRegions.get(r.id)
          if (!region) continue
          for (const b of r.bulkheads ?? []) {
            const w = roomWallsHere.find((o) => Math.min(
              Math.hypot(o.x1 - b.x1, o.y1 - b.y1) + Math.hypot(o.x2 - b.x2, o.y2 - b.y2),
              Math.hypot(o.x1 - b.x2, o.y1 - b.y2) + Math.hypot(o.x2 - b.x1, o.y2 - b.y1)) < 2)
            const lay = bulkheadLayout(b, region, w?.thickness || 10)
            if (lay) bulkLines.push([lay.a, lay.z])
          }
        }
        const pickedRoom = roomPick?.id ? roomCeilings.find((r) => r.id === roomPick.id) : undefined
        const roomSteelJob = useConfigStore.getState().framingMaterial === 'steel' || isSteelJob(drawing?.parsedWalls ?? [])
        return (
          <RoomAids
            toWorld={planeLocalToTrace}
            picked={roomPick && pickedRegion ? { rects: pickedRegion.rects, at: roomPick.at } : null}
            labels={labels}
            bulkLines={bulkLines}
            heightText={roomHeightText(pickedRoom?.heightM)}
            bulkMode={roomBulk}
            onTypedHeight={roomTypedHeight}
            onBulkMode={setRoomBulk}
            onReset={pickedRoom ? () => { useAppStore.getState().clearRoom(pickedRoom.id); setRoomPick({ id: null, at: roomPick!.at }); setRoomBulk(false) } : null}
            bulkSize={pickedRoom?.bulkheads?.length ? {
              dropIn: Math.round((pickedRoom.bulkheads[0].dropM ?? bulkDefaultDropIn * 0.0254) / 0.0254),
              depthIn: Math.round((pickedRoom.bulkheads[0].depthM ?? bulkDefaultDepthIn * 0.0254) / 0.0254),
            } : null}
            onBulkSize={pickedRoom ? (z) => useAppStore.getState().setRoomBulkheadSize(pickedRoom.id, {
              dropM: z.dropIn !== undefined ? z.dropIn * 0.0254 : undefined,
              depthM: z.depthIn !== undefined ? z.depthIn * 0.0254 : undefined,
            }) : undefined}
            framing={pickedRoom && (pickedRoom.heightM != null || pickedRoom.bulkheads?.length) ? roomFramingNow(pickedRoom, roomSteelJob) : null}
            onFraming={pickedRoom ? () => useAppStore.getState().setRoomFraming(pickedRoom.id, roomFramingNow(pickedRoom, roomSteelJob) === 'steel' ? 'wood' : 'steel') : undefined}
          />
        )
      })()}

      {/* ✎ EDIT — the wall picked to angle, cut or delete. */}
      {traceMode && drawEditing && editPick != null && userWalls[editPick] && (() => {
        const w = userWalls[editPick]
        const { fixed, moving } = editEnds(editPick)
        return (
          <WallEditAids
            toWorld={planeLocalToTrace}
            worldPerScreenPx={scaleAt([(w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2]).worldPerScreenPx}
            a={[w.x1, w.y1]} b={[w.x2, w.y2]}
            angleDeg={editAngleAt(userWalls, editPick, fixed, moving)}
            onTypedAngle={editTypedAngle}
            onDelete={editDelete}
            live={editLive}
            showChip={false}
            showCut={!squareOn}
          />
        )
      })()}

      {/* Drag catcher — only while a wall drag is live. A huge inside-out sphere
          guarantees onPointerMove/Up fire even when the cursor leaves the handle. */}
      {drag && (drag.kind === 'wall' || drag.kind === 'wall-end') && (
        <mesh onPointerMove={onDragMove} onPointerUp={onDragEnd}>
          <sphereGeometry args={[800, 8, 6]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.BackSide} />
        </mesh>
      )}

      {/* Calibration point markers — you need to SEE where A and B landed, not
          just the measuring arrow between them. Amber dots at each tapped point
          (coplanar with the lifted print via planeLocalToTrace). */}
      {overlay.calibrationMode && calibrationA && (
        <ScreenDot position={planeLocalToTrace(calibrationA)} radiusPx={6} color="#f59e0b" />
      )}
      {overlay.calibrationMode && calibrationB && (
        <ScreenDot position={planeLocalToTrace(calibrationB)} radiusPx={6} color="#f59e0b" />
      )}
    </>
  )
}
