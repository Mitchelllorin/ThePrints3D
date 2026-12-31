import { useRef, useEffect, useState } from 'react'
import { Canvas, useFrame, useThree, events as r3fEvents } from '@react-three/fiber'
import { OrbitControls, Grid } from '@react-three/drei'
import { planViewCamera } from '../../services/builtScene'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { cameraControls } from './cameraControls'
import CinemaBridge, { CinemaCaption } from '../../cinema/CinemaBridge'
import BenchViz from './BenchViz'
import BenchFailCard from './BenchFailCard'
import { useBenchStore } from '../../store/useBenchStore'
import '../../cinema/cinema.css'
import { cinema } from '../../cinema/cinemaRuntime'
import * as THREE from 'three'
import { useAppStore } from '../../store/useAppStore'
import { useSceneConfig } from '../../store/useSceneConfig'
import { lowestLevelOf } from '../../services/levels'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { useConfigStore } from '../../store/useConfigStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { formatMeasureMm } from '../../services/unitConverter'
/** Ground-floor assembly depth below y=0 (mirrors FLOOR_ASSEMBLY_H in
 *  framingGeometry). Kept as a literal rather than imported: ModelViewer is the
 *  Canvas host, and pulling the geometry module in at this level is a needless
 *  import edge for one number. */
const FLOOR_ASSEMBLY_DEPTH = 0.32
import { useShallow } from 'zustand/react/shallow'
import BuildingModel from './BuildingModel'
import MeasureTool from './MeasureTool'
import AnnotationTool from './AnnotationTool'
import CameraHud from './CameraHud'
import ProductPlacements from './ProductPlacements'
import ConstructionWizard from '../ConstructionWizard/ConstructionWizard'
import FloorplanOverlay from './FloorplanOverlay'
import FloorplanPanel from './FloorplanPanel'
import LiveWallsLayer from './LiveWallsLayer'
import IsolationView from './IsolationView'
import PlanSheet from './PlanSheet'
import FloatingNameplates from './FloatingNameplates'
import NameplateTracker from './NameplateTracker'
import FloorJoistsLayer from './FloorJoistsLayer'
import ParkadeLayer from './ParkadeLayer'
import GradeLayer from './GradeLayer'
import ExcavationLayer from './ExcavationLayer'
import CeilingLayer from './CeilingLayer'
import RoomCeilingLayer from './RoomCeilingLayer'
import BalconyLayer from './BalconyLayer'
import RoofLayer from './RoofLayer'
import HoverNameplate from './HoverNameplate'
import IdleLine from './IdleLine'
import ExplodeDriver from './ExplodeDriver'
import DrywallLayer from './DrywallLayer'
import EnvelopeLayer from './EnvelopeLayer'
import FoundationWaterproofingLayer from './FoundationWaterproofingLayer'
import PlacedObjectsLayer from './PlacedObjectsLayer'
import TradeLayersRenderer from './TradeLayersRenderer'
import TourGhost from './TourGhost'
import TourUnderReveal from './TourUnderReveal'
import WalkControls from './walk/WalkControls'
import WalkHud from './walk/WalkHud'
import { useWalkStore } from '../../store/useWalkStore'
import { TUTORIAL_STEPS, clampStep } from '../../services/tutorial'
import { requirePro } from '../Pro/usePro'
import styles from './ModelViewer.module.css'
import AdaptiveSharpness from './AdaptiveSharpness'
import StudioEnvironment from './StudioEnvironment'
import { graphicsProfile } from '../../lib/graphics/levels'
import { useGraphics } from '../../lib/graphics/store'

/**
 * Dev-only: hand the live scene graph to `window.__scene`.
 *
 * The stores are already exposed for the same reason (see main.tsx) — you can
 * inject a roof area and read it back. But half the questions worth asking are
 * about what actually got RENDERED: is that wall really see-through, did the
 * sheathing land on the outside face, are the joists at 16" o.c. The store
 * cannot answer any of those, and eyeballing a screenshot cannot answer them
 * precisely. With the scene in hand you measure instead of guess. Stripped in
 * production builds.
 */
function DevSceneHandle() {
  const { scene, camera } = useThree()
  useEffect(() => {
    ;(window as unknown as Record<string, unknown>).__scene = scene
    // The camera is NOT in the scene graph, so `scene` alone cannot answer
    // "where are we looking from" — which is exactly the question when a camera
    // move is meant to have happened and you cannot tell whether it did, or
    // whether you simply looked a second too late.
    ;(window as unknown as Record<string, unknown>).__camera = camera
  }, [scene, camera])
  return null
}

/**
 * THE WORKSPACE GOING BLACK, AND STAYING BLACK.
 *
 * A WebGL context is not guaranteed. The GPU driver resets, the OS reclaims
 * memory, an Android WebView is backgrounded and comes back — any of these fire
 * `webglcontextlost` on the canvas. This app had no handler for it anywhere,
 * and the default behaviour of that event is the trap:
 *
 *   UNLESS preventDefault() IS CALLED, THE CONTEXT IS NEVER RESTORABLE.
 *
 * So the canvas went black and stayed black. Every store still held the right
 * data, every mesh was still in the scene, no error was thrown, and nothing on
 * screen said what had happened — the DOM chrome kept painting perfectly,
 * because only the 3D is WebGL. Nothing short of killing the app brought it
 * back. That is a dead end in the most literal sense: the state is all there,
 * and none of it can be drawn.
 *
 * Calling preventDefault() asks the browser to give the context back. Three
 * re-uploads its own buffers and textures on `webglcontextrestored`, so the
 * scene rebuilds itself and the workspace simply returns.
 *
 * Restoration is not promised either, though, so the second half matters as
 * much as the first: while the context is down we say so, and offer the one
 * action that always works. A black screen that explains itself and hands you
 * a way out is a fault; a black screen that does neither is the app being
 * broken with no way to tell.
 */
function WebGLContextGuard({ onLost, onRestored }: { onLost: () => void; onRestored: () => void }) {
  const { gl, invalidate } = useThree()
  useEffect(() => {
    const canvas = gl.domElement
    const lost = (e: Event) => {
      // MUST be called, and must be called synchronously here, or the browser
      // will not attempt to restore the context at all.
      e.preventDefault()
      onLost()
    }
    const restored = () => {
      onRestored()
      // Nudge the loop so the first frame after restore is drawn immediately
      // rather than whenever something else happens to invalidate.
      invalidate()
    }
    canvas.addEventListener('webglcontextlost', lost as EventListener)
    canvas.addEventListener('webglcontextrestored', restored)
    return () => {
      canvas.removeEventListener('webglcontextlost', lost as EventListener)
      canvas.removeEventListener('webglcontextrestored', restored)
    }
  }, [gl, invalidate, onLost, onRestored])
  return null
}

/**
 * ZOOMING IN ON A BIG PRINT. A five-storey, 90-unit building fitted to one
 * sheet puts its scale bar a few centimetres long in the model, and the camera
 * stopped 1 m away (near plane 0.3 m), so the bar could never be zoomed up big
 * enough to tap its ends. While setting the scale or drawing on the plan the
 * camera may come in to CLOSE_UP_MIN_DISTANCE, with the near plane pulled in to
 * match; on the 3D model it goes back to 1 m / 0.3 m, which the thin layered
 * surfaces need (see the near/far note on the Canvas).
 */
const CLOSE_UP_MIN_DISTANCE = 0.05
function CloseUpNear({ closeUp }: { closeUp: boolean }) {
  const camera = useThree((s) => s.camera)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera
    if (!cam.isPerspectiveCamera) return
    const near = closeUp ? 0.01 : 0.3
    if (cam.near !== near) {
      cam.near = near
      cam.updateProjectionMatrix()
      invalidate()
    }
  }, [camera, closeUp, invalidate])
  return null
}

function CameraRig() {
  const { camera } = useThree()
  const initialized = useRef(false)
  useEffect(() => {
    if (!initialized.current) {
      // On phones start closer AND steeper (more top-down) so the print on the
      // ground is clearly visible instead of edge-on/flat.
      const mobile = typeof window !== 'undefined' && window.innerWidth < 768
      if (mobile) camera.position.set(6, 12, 6)
      else camera.position.set(12, 10, 12)
      camera.lookAt(0, 0, 0)
      initialized.current = true
    }
  }, [camera])
  return null
}

/**
 * Listens for camera-preset requests from the store (set by the CameraHud).
 * Applies the requested camera pose inside useFrame so the jump happens in
 * the same Three.js tick that renders it — no one-frame stutter.
 * Damping is temporarily disabled when applying the preset so that any
 * residual OrbitControls velocity is cleared and the camera doesn't drift.
 */
function CameraPresetApplier({ controlsRef }: { controlsRef: React.MutableRefObject<OrbitControlsImpl | null> }) {
  const { camera } = useThree()

  useFrame(() => {
    const { cameraPreset, consumeCameraPreset } = useAppStore.getState()
    if (!cameraPreset) return
    // Walking owns the camera; a reframe asked for meanwhile (a resize, a
    // drawing settling) would yank you out of the building. The walk puts the
    // orbit camera back where it was when you leave.
    if (useWalkStore.getState().walking) { consumeCameraPreset(); return }
    camera.position.set(cameraPreset.position[0], cameraPreset.position[1], cameraPreset.position[2])
    if (controlsRef.current) {
      const ctrl = controlsRef.current
      ctrl.target.set(cameraPreset.target[0], cameraPreset.target[1], cameraPreset.target[2])
      // Disable damping for one update so accumulated velocity is zeroed out
      const wasDamping = ctrl.enableDamping
      ctrl.enableDamping = false
      ctrl.update()
      ctrl.enableDamping = wasDamping
    } else {
      camera.lookAt(cameraPreset.target[0], cameraPreset.target[1], cameraPreset.target[2])
    }
    consumeCameraPreset()
  })

  return null
}

/**
 * Keeps OrbitControls' ENABLED flag honest.
 *
 * drei's TransformControls writes straight to the controls instance
 * (`controls.enabled = false` while a handle is dragged, `true` on release).
 * That mutation desyncs the instance from our `enabled={orbitEnabled}` prop, and
 * because React then sees no prop CHANGE it never re-applies it — so after any
 * gizmo drag the camera stayed live even while tracing, and the workspace moved
 * under you mid-pull. Reasserting each frame costs one boolean compare and makes
 * our intent the last word.
 */
/** A mouse button or finger count that does nothing to the camera. */
const NO_ACTION = -1

/**
 * TWIST TO TURN (Mitchell, 1 Dec 2026: "two finger drag and rotate").
 * OrbitControls pans and pinches with two fingers but cannot turn the view by
 * twisting them. This does: the angle between the fingers turns the camera
 * about the upright through what it is looking at, so a plan seen from
 * straight above spins under the fingers and never tilts.
 */
function TwistToTurn({ controlsRef, enabled }: {
  controlsRef: React.MutableRefObject<OrbitControlsImpl | null>
  enabled: boolean
}) {
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const on = useRef(enabled)
  on.current = enabled
  useEffect(() => {
    // For the dev drive scripts: read the camera's target and pose.
    if (import.meta.env.DEV) (window as unknown as { __controls?: unknown }).__controls = controlsRef
    const el = gl.domElement
    const pts = new Map<number, { x: number; y: number }>()
    let last: number | null = null
    const angle = () => { const [a, b] = [...pts.values()]; return Math.atan2(b.y - a.y, b.x - a.x) }
    const reset = () => { last = pts.size === 2 ? angle() : null }
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); reset()
    }
    const move = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pts.size !== 2 || last === null) return
      const a = angle()
      let d = a - last
      if (d > Math.PI) d -= 2 * Math.PI
      if (d < -Math.PI) d += 2 * Math.PI
      last = a
      const ctrl = controlsRef.current
      if (!on.current || !ctrl || Math.abs(d) < 1e-4) return
      const off = camera.position.clone().sub(ctrl.target)
      // Straight down there is no direction to turn; lean the slightest bit.
      if (Math.hypot(off.x, off.z) < 1e-6) off.z += 1e-4
      off.applyAxisAngle(new THREE.Vector3(0, 1, 0), d)
      camera.position.copy(ctrl.target).add(off)
      ctrl.update()
    }
    const up = (e: PointerEvent) => { if (pts.delete(e.pointerId)) reset() }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [gl, camera, controlsRef])
  return null
}

function OrbitEnabledGuard({ controlsRef, enabled }: {
  controlsRef: React.MutableRefObject<OrbitControlsImpl | null>
  enabled: boolean
}) {
  useFrame(() => {
    const ctrl = controlsRef.current
    if (ctrl && ctrl.enabled !== enabled) ctrl.enabled = enabled
  })
  return null
}

/**
 * IDLE SPIN — the model turns itself when you leave it alone.
 *
 * A still 3D view reads as a picture. One slow revolution and it reads as a
 * thing you can walk around, which is the whole pitch in the first two seconds
 * somebody looks at the screen.
 *
 * Rules that keep it from being annoying, which is the real design problem:
 *   • ANY input stops it dead and restarts the clock — pointer, wheel, key.
 *     Touching the model must never fight you.
 *   • It only starts after a real pause (IDLE_MS), so it cannot creep in between
 *     two deliberate drags.
 *   • Never while the workspace is busy — tracing, calibrating, placing, editing.
 *     Those own the view, and a moving camera under a trace is unusable.
 *   • Slow. This is ambient, not a carousel.
 * OrbitControls does the spinning itself (autoRotate), so damping, the tether
 * and the target all keep working exactly as they do under your own hand.
 */
// Six seconds, the same wait as CircuiTry3D's workspace and AutoMotive3D's
// engine: the three apps are "always one and the same" (Mitchell, 23 Dec).
const IDLE_MS = 6000
const IDLE_SPIN_SPEED = 0.35

function IdleSpin({ controlsRef, allowed, force }: {
  controlsRef: React.MutableRefObject<OrbitControlsImpl | null>
  allowed: boolean
  /** Spin NOW, without waiting out the idle timer. The tour's opening line is
   *  spoken over a turning print — the whole point of that first sentence is
   *  "this is a model, not a picture", and six seconds of stillness first says
   *  the opposite. Any input still stops it dead, exactly as before. */
  force?: boolean
}) {
  const { gl } = useThree()
  const lastInput = useRef(0)

  useEffect(() => {
    const el = gl.domElement
    // performance.now() rather than Date.now(): monotonic, and this only ever
    // measures an elapsed gap.
    const touch = () => { lastInput.current = performance.now() }
    touch()
    const opts = { passive: true } as const
    el.addEventListener('pointerdown', touch, opts)
    el.addEventListener('pointermove', touch, opts)
    el.addEventListener('wheel', touch, opts)
    window.addEventListener('keydown', touch, opts)
    return () => {
      el.removeEventListener('pointerdown', touch)
      el.removeEventListener('pointermove', touch)
      el.removeEventListener('wheel', touch)
      window.removeEventListener('keydown', touch)
    }
  }, [gl])

  useFrame(() => {
    const ctrl = controlsRef.current
    if (!ctrl) return
    // A shot is rolling: the director owns the camera. Two things turning it
    // at once is not a slow spin, it is a fight, and it shows up on camera as
    // a drift the storyboard never asked for.
    const idle = allowed && !cinema.active && (force || performance.now() - lastInput.current > IDLE_MS)
    if (ctrl.autoRotate !== idle) {
      ctrl.autoRotate = idle
      ctrl.autoRotateSpeed = IDLE_SPIN_SPEED
    }
    // autoRotate only advances when update() is called, and damping means
    // OrbitControls wants that every frame anyway.
    if (idle) ctrl.update()
  })
  return null
}

/**
 * Camera tether — you cannot fling the model off into space.
 *
 * OrbitControls pans the TARGET with nothing bounding it, so one stray
 * two-finger drag walks the point-of-interest away and the print sails out of
 * frame with no way back short of hunting for a camera preset. This clamps the
 * target to a leash around the plan's centre every frame.
 *
 * A leash rather than locking the target to dead centre: you still need to pan
 * across a big drawing to work a far corner, you just can't pan PAST the
 * drawing. Leash length is half the plan's diagonal, so the whole print is
 * always reachable and nothing beyond it is. Height is clamped too — the target
 * can't sink under the site or float above the roof.
 */
function CameraTether({ controlsRef }: { controlsRef: React.MutableRefObject<OrbitControlsImpl | null> }) {
  const overlay = useAppStore((s) => s.floorplanOverlay)
  // The floor of the target: a metre under grade, or under the lowest parkade
  // level when the building goes below grade, so P1 to P3 can be looked at.
  const lowest = useAppStore((s) => lowestLevelOf(s))
  const wizardInputs = useAppStore((s) => s.wizardInputs)
  const storeyM = useSceneConfig(wizardInputs).wallHeightM + FLOOR_ASSEMBLY_DEPTH
  const floorY = lowest * storeyM - 1
  useFrame(() => {
    const ctrl = controlsRef.current
    if (!ctrl) return
    // A BREAK OWNS THE TARGET. The leash is measured around the print, and the
    // bench stands at the origin — so on a drawing whose centre is anywhere
    // else the tether would pull the camera's target off the failing part and
    // the sweep would land on empty ground. While a break is isolated, the pose
    // is the bench's to set; the leash resumes the moment it is reset.
    if (useBenchStore.getState().break) return
    const cx = overlay.position[0]
    const cz = overlay.position[1]
    const [w, d] = overlay.scale
    const leash = Math.max(4, 0.5 * Math.hypot(w, d))
    const dx = ctrl.target.x - cx
    const dz = ctrl.target.z - cz
    const dist = Math.hypot(dx, dz)
    let clamped = false
    if (dist > leash) {
      const k = leash / dist
      ctrl.target.x = cx + dx * k
      ctrl.target.z = cz + dz * k
      clamped = true
    }
    if (ctrl.target.y < floorY) { ctrl.target.y = floorY; clamped = true }
    else if (ctrl.target.y > 20) { ctrl.target.y = 20; clamped = true }
    // Only re-sync when we actually pulled it back, so normal orbiting keeps
    // its damping untouched and this costs nothing on a free camera.
    if (clamped) ctrl.update()
  })
  return null
}

/**
 * Camera pose that frames the whole print: target = the print's centre on the
 * ground, distance sized to fit the plan's bounding CIRCLE inside the FOV (so
 * it's rotation- and aspect-proof — portrait phones use the tighter horizontal
 * FOV), viewed from a near-top-down angle on phones / a friendly iso angle on
 * desktop. Lands the plan centred and full, ready to trace with zero manual
 * panning or zooming.
 */
function framePrintPreset(
  width: number, depth: number, position: [number, number],
  aspect: number, fovDeg: number, mobile: boolean,
) {
  const target: [number, number, number] = [position[0], 0, position[1]]
  const vfov = (fovDeg * Math.PI) / 180
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * Math.max(0.0001, aspect))
  const minFov = Math.min(vfov, hfov)
  const radius = 0.5 * Math.hypot(width, depth)
  const dist = (radius / Math.sin(minFov / 2)) * 1.15   // 15% breathing room
  const dx = mobile ? 0.32 : 0.8
  const dy = mobile ? 1.0 : 0.85
  const dz = mobile ? 0.32 : 0.8
  const len = Math.hypot(dx, dy, dz)
  return {
    position: [
      target[0] + (dx / len) * dist,
      (dy / len) * dist,
      target[2] + (dz / len) * dist,
    ] as [number, number, number],
    target,
  }
}

/**
 * Auto-frames the print the moment a drawing loads — and re-fits once when its
 * footprint settles (after the scale estimate / calibration) — so the plan
 * lands centred and full and the user never has to position it. Edge-triggered
 * per drawing+footprint so it doesn't fight manual camera moves afterwards.
 * Also re-frames when trace mode starts so the print is always in view before
 * the user taps (pan is disabled during active trace, so this is the last
 * chance to guarantee the plan is visible).
 */
function PrintAutoFrame() {
  const { size } = useThree()
  const drawingId = useAppStore((s) => s.floorplanOverlay.drawingId)
  const scale = useAppStore((s) => s.floorplanOverlay.scale)
  const position = useAppStore((s) => s.floorplanOverlay.position)
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const planView = useFloorplanLocalStore((s) => s.planView)
  const setCameraPreset = useAppStore((s) => s.setCameraPreset)
  const lastKey = useRef<string | null>(null)
  const lastFramedForTrace = useRef(false)

  useEffect(() => {
    if (!drawingId) { lastKey.current = null; return }
    const [w, d] = scale
    if (!w || !d) return
    // Don't frame until the canvas has a real size — without this guard the
    // effect can fire before R3F's ResizeObserver delivers the first measurement
    // (size = 0×0), which produces aspect = NaN and places the camera at
    // [NaN, NaN, NaN].  When the real size arrives the key already matches so
    // the camera is never corrected, leaving the print permanently invisible.
    if (!size.width || !size.height) return
    // Reframe on a new drawing or a changed footprint — and NOT on trace start.
    //
    // Re-framing when a trace begins was added to guarantee the plan was in view
    // before the first tap. It also yanks the camera out from under you every
    // time you start ANY pull, and a roof is the case that breaks: you line up an
    // angled view to pull a roof, the pull starts, and the camera snaps to the
    // top-down print framing — the one perspective from which a roof cannot be
    // pulled at all. The framing it forces is wrong for the job it interrupts.
    //
    // The print-disappearing bug this shipped with was the NaN camera guarded
    // above, not the framing; that guard stays and does the real work. If the
    // plan is genuinely off screen the answer is a camera preset the user asks
    // for, not one taken from them mid-action.
    /**
     * THE CANVAS ASPECT BELONGS IN THE KEY.
     *
     * The framing this computes bakes in size.width / size.height, but the key
     * only carried the drawing and the SHEET size — so after a window resize
     * the key was unchanged, the early return fired, and the camera kept a
     * framing worked out for the old aspect. On a wide, short window that puts
     * the building off screen and the viewport is simply BLACK, with nothing
     * apparently wrong: the model is built, every mesh is visible, and one
     * synthetic resize event brings it all back. Almost certainly the same
     * fault behind "it froze after trying to resize".
     *
     * Rounded to two places so ordinary jitter does not re-frame the view while
     * someone is dragging a window edge — only a real change in shape does.
     */
    const aspect = size.width / size.height
    const key = `${drawingId}:${Math.round(w)}x${Math.round(d)}:${aspect.toFixed(2)}:${planView ? 'flat' : '3d'}`
    lastFramedForTrace.current = traceMode
    if (lastKey.current === key) return
    lastKey.current = key
    // DRAWING IS DONE LOOKING STRAIGHT DOWN. A new sheet (a blank one, or a
    // plan just scaled) used to be framed at an angle here AFTER Draw it had
    // put the camera flat, so you drew on a tilted diamond and could not reach
    // its far corner. In plan view, frame it flat.
    if (planView) { setCameraPreset(planViewCamera({ scale, position }, aspect)); return }
    const mobile = typeof window !== 'undefined' && window.innerWidth < 768
    setCameraPreset(framePrintPreset(w, d, position, aspect, 55, mobile))
  }, [drawingId, scale, position, size.width, size.height, traceMode, planView, setCameraPreset])

  return null
}

/**
 * Recenters the print into the VISIBLE area whenever a side drawer is open, so
 * the user never has to pan to re-center. Uses a camera view-offset — it shifts
 * the rendered framing without moving the camera/target, so orbit and zoom are
 * untouched — and clears it when the drawer closes. The left (Build) drawer
 * pushes content right into the space beside it; the right (Settings) drawer
 * pushes it left. The bottom (Place) drawer's height is content-driven, so
 * vertical recentering is left alone.
 */
/** Width of the permanent left edge rail (Build/Ask/Settings/Place). The plan is
 *  framed clear of it so nothing traceable ever sits under the tabs. */
const RAIL_CLEAR_PX = 48

function DrawerRecenter() {
  const { camera, size } = useThree()
  const buildOpen = useFloorplanLocalStore((s) => s.buildDrawerOpen)
  const settingsOpen = useFloorplanLocalStore((s) => s.settingsDrawerOpen)
  const placeOpen = useFloorplanLocalStore((s) => s.placeDrawerOpen)
  /** Screen the tutorial coach is standing on at the bottom, 0 when off. */
  const coachBand = useFloorplanLocalStore((s) => s.coachBand)
  // While TRACING or CALIBRATING, never apply a view-offset: shifting the
  // rendered plan under the pointer makes taps feel like the cursor is "pulled
  // away" and can drop a point at the wrong spot (a stray wall). Taps must map
  // 1:1 to what the user sees during a run.
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const placeObjectType = useFloorplanLocalStore((s) => s.placeObjectType)
  const calibrationMode = useAppStore((s) => s.floorplanOverlay.calibrationMode)
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera
    const w = size.width, h = size.height
    const drawerW = Math.min(248, 0.72 * w)   // matches the EdgeDrawer CSS width
    // No view-offset while an ACTION owns the pointer (tracing, calibrating, or
    // PLACING) — shifting the plan makes the tap land off where you aimed, so a
    // placed object appears to "disappear" (lands elsewhere / the view jumps).
    // …but the RAIL offset is constant, so it still applies. The left edge rail
    // (Build/Ask/Settings/Place) permanently covers ~48px of the workspace, and
    // with the plan dead-centre a wall corner underneath it cannot be tapped —
    // so a wall run could not be closed. Nudging the framing right clears the
    // rail. A CONSTANT offset is safe during a run: what breaks taps is the
    // offset CHANGING mid-action (the plan slides under your finger). This one
    // is identical before, during and after, and the raycaster reads the same
    // projection matrix it modifies, so taps still land 1:1.
    if (traceMode || calibrationMode || placeObjectType) {
      cam.setViewOffset(w, h, -RAIL_CLEAR_PX / 2, 0, w, h)
      cam.updateProjectionMatrix()
      return
    }
    // Shift the RENDERED framing (not the camera) so the plan re-centres in the
    // area the open drawer leaves visible — the plan must stay centred in the
    // workspace AT ALL TIMES, even on a phone where a drawer covers most of the
    // width. Shifting by half the drawer size lands the plan dead-centre of the
    // remaining sliver, so it's always fully on-screen (just smaller) rather
    // than hidden behind the menu. Negative offsetX shifts content RIGHT (into
    // the space beside a left drawer); positive offsetX shifts LEFT (beside a
    // right drawer); positive offsetY shifts content UP (above the bottom Place
    // drawer, whose height is ~40dvh of catalog).
    // Build and Settings both open from the LEFT now (beside the rail), so both
    // shift the plan RIGHT into the visible sliver.
    const offsetX = (buildOpen || settingsOpen ? -drawerW / 2 : 0) - RAIL_CLEAR_PX / 2
    // The tutorial coach's band counts exactly like an open drawer: shift the
    // framing up by half of it and the print sits centred in the space that is
    // actually left, instead of centred behind the words. Half, not all — the
    // whole band would overshoot and push it off the top, which is the same
    // mistake in the other direction.
    const offsetY = (placeOpen ? h * 0.2 : 0) + coachBand / 2
    if (offsetX === 0 && offsetY === 0) cam.clearViewOffset()
    else cam.setViewOffset(w, h, offsetX, offsetY, w, h)
    cam.updateProjectionMatrix()
  }, [camera, size.width, size.height, buildOpen, settingsOpen, placeOpen, coachBand, traceMode, calibrationMode, placeObjectType])
  return null
}

function BuildingProgress() {
  const mesh = useRef<THREE.Mesh>(null)
  useFrame((_, delta) => {
    if (mesh.current) mesh.current.rotation.y += delta * 0.8
  })
  return (
    <mesh ref={mesh} position={[0, 1, 0]}>
      <octahedronGeometry args={[1, 0]} />
      <meshStandardMaterial color="#38bdf8" wireframe />
    </mesh>
  )
}

// ─── Preset colours/icons used in the creation form ──────────────────────────

const FORM_COLORS = ['#f87171','#fb923c','#facc15','#4ade80','#38bdf8','#818cf8','#e879f9','#f1f5f9']
const FORM_ICONS  = ['📌','⚠️','💡','❓','✅','🔧','📏','🔴','⭐','🏷️','💬','🚩']

// ─── Annotation creation form ─────────────────────────────────────────────────

interface FormState {
  position3D: [number, number, number]
  screenX: number
  screenY: number
}

interface AnnotationFormProps {
  form: FormState
  onSubmit: (text: string, icon: string, color: string) => void
  onCancel: () => void
}

function AnnotationForm({ form, onSubmit, onCancel }: AnnotationFormProps) {
  const [text, setText]   = useState('')
  const [icon, setIcon]   = useState('📌')
  const [color, setColor] = useState('#38bdf8')

  // keep the popover inside the viewport
  const margin = 16
  const popW = 260, popH = 260
  const left = Math.min(form.screenX + 12, window.innerWidth  - popW - margin)
  const top  = Math.min(form.screenY + 12, window.innerHeight - popH - margin)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = text.trim()
    if (!trimmed) return
    onSubmit(trimmed, icon, color)
  }

  return (
    <div
      className={styles.annotationForm}
      style={{ left, top }}
      onClick={(e) => e.stopPropagation()}
    >
      <form onSubmit={handleSubmit}>
        <textarea
          className={styles.formTextarea}
          value={text}
          autoFocus
          placeholder="Add a note…"
          rows={2}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(e as unknown as React.FormEvent) }
            if (e.key === 'Escape') onCancel()
          }}
        />

        {/* Icon selector */}
        <div className={styles.formPickerRow}>
          {FORM_ICONS.map((ic) => (
            <button
              key={ic}
              type="button"
              className={`${styles.formIconBtn} ${icon === ic ? styles.formBtnActive : ''}`}
              onClick={() => setIcon(ic)}
              title={ic}
            >
              {ic}
            </button>
          ))}
        </div>

        {/* Colour selector */}
        <div className={styles.formPickerRow}>
          {FORM_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={`${styles.formColorBtn} ${color === c ? styles.formBtnActive : ''}`}
              style={{ background: c }}
              onClick={() => setColor(c)}
              title={c}
            />
          ))}
        </div>

        <div className={styles.formButtons}>
          <button type="submit" className={styles.formSubmit} disabled={!text.trim()}>
            Add Pin
          </button>
          <button type="button" className={styles.formCancel} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  )
}

/**
 * WHERE A TAP IS, FROM THE CANVAS. R3F reads a pointer's offsetX/offsetY, which
 * are measured from whatever element was under it. The lengths, angles and Done
 * drawn over the model are HTML inside the canvas's container, so a tap that
 * landed on one read as a point a few pixels from the canvas's top-left corner:
 * the wall being drawn shot off to the corner of the screen. Measure from the
 * canvas itself, every time.
 */

const canvasEvents: typeof r3fEvents = (store) => {
  const base = r3fEvents(store)
  return {
    ...base,
    compute(event, state) {
      const r = state.gl.domElement.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) return base.compute?.(event, state)
      state.pointer.set(((event.clientX - r.left) / r.width) * 2 - 1, -((event.clientY - r.top) / r.height) * 2 + 1)
      state.raycaster.setFromCamera(state.pointer, state.camera)
    },
  }
}

export default function ModelViewer() {
  const gridSettings = useUISettingsStore(useShallow((s) => ({
    visible: s.gridVisible,
    opacity: s.gridOpacity,
    color: s.gridColor,
    cellSize: s.gridCellSize,
  })))
  const scene = useUISettingsStore(useShallow((s) => ({
    bg: s.bgColor,
    lightColor: s.lightColor,
    dir: s.dirIntensity,
    ambient: s.ambientIntensity,
  })))
  // Settings → Graphics (lib/graphics): resolution ceiling, the studio
  // reflections, the shadow map. Low is exactly what this drew before 31 Dec.
  const gfx = graphicsProfile(useGraphics((s) => s.level))
  // The studio is broad light from every side, so the flat ambient comes down
  // to meet it, or the shadowed faces go grey instead of shaped. The slider in
  // Settings keeps its meaning: this is the same fraction of whatever it is.
  const ambient = gfx.environment ? scene.ambient * 0.5 : scene.ambient

  // drei's Grid has no opacity prop — dim the line colour by the grid's OWN
  // opacity (toward black), independent of the background. So the Background
  // colour drives only the backdrop, and the grid's colour/brightness is its
  // own separate control.
  const gridColor = new THREE.Color(gridSettings.color).multiplyScalar(
    Math.max(0.05, gridSettings.opacity),
  )
  const model      = useAppStore((s) => s.model)
  const drawings   = useAppStore((s) => s.drawings)
  const layers     = useAppStore((s) => s.layers)
  const measureMode    = useAppStore((s) => s.measureMode)
  const setMeasureMode = useAppStore((s) => s.setMeasureMode)
  const annotateMode    = useAppStore((s) => s.annotateMode)
  const setAnnotateMode = useAppStore((s) => s.setAnnotateMode)
  const annotations    = useAppStore((s) => s.annotations)
  const addAnnotation  = useAppStore((s) => s.addAnnotation)
  const clearMeasurements = useAppStore((s) => s.clearMeasurements)
  const removeMeasurement = useAppStore((s) => s.removeMeasurement)
  const measurements   = useAppStore((s) => s.measurements)
  const buildResult    = useAppStore((s) => s.buildResult)
  const buildForMe     = useAppStore((s) => s.buildForMe)
  const overlay        = useAppStore((s) => s.floorplanOverlay)
  const updateOverlay  = useAppStore((s) => s.updateFloorplanOverlay)
  const explodeAmount  = useAppStore((s) => s.explodeAmount)
  const setExplodeAmount = useAppStore((s) => s.setExplodeAmount)
  const activeUnit     = useConfigStore((s) => s.activeUnit)
  const lengthFormat   = useConfigStore((s) => s.lengthFormat)
  const controlsRef    = useRef<OrbitControlsImpl | null>(null)
  const gestureLock    = useFloorplanLocalStore((s) => s.gestureLock)
  const editMode       = useFloorplanLocalStore((s) => s.editMode)
  const planView       = useFloorplanLocalStore((s) => s.planView)
  const editSelected   = useFloorplanLocalStore((s) => s.editSelected)
  // The tour's opening line is spoken over a turning print — see IdleSpin.force.
  const tourActive     = useFloorplanLocalStore((s) => s.tutorialActive)
  const tourStep       = useFloorplanLocalStore((s) => s.tutorialStep)
  const tourOpeningLine = tourActive && TUTORIAL_STEPS[clampStep(tourStep)]?.id === 'welcome'
  const [measurementsPanelCollapsed, setMeasurementsPanelCollapsed] = useState(false)
  const [pendingForm, setPendingForm]   = useState<FormState | null>(null)
  // Construction wizard is opened from Settings → "Re-run Wizard" via the store.
  const wizardOpen     = useFloorplanLocalStore((s) => s.wizardOpen)
  const setWizardOpen  = useFloorplanLocalStore((s) => s.setWizardOpen)
  const traceMode      = useFloorplanLocalStore((s) => s.traceMode)
  // Read here too (DrawerRecenter has its own copy) so the idle spin can stand
  // down while the plan is being calibrated.
  const calibratingNow = useAppStore((s) => s.floorplanOverlay.calibrationMode)
  // Setting the scale and drawing on the plan zoom in far closer than the
  // model ever needs: see CloseUpNear.
  const closeUp = calibratingNow || traceMode || planView
  const tracePaused    = useFloorplanLocalStore((s) => s.tracePaused)
  const placeObjectType = useFloorplanLocalStore((s) => s.placeObjectType)
  const [exportOpen, setExportOpen]     = useState(false)
  const [isDragOver, setIsDragOver]     = useState(false)
  /** The GPU dropped the 3D context. Everything is still in memory; none of it
   *  can be drawn until the browser hands the context back. */
  const [glLost, setGlLost] = useState(false)
  const hasWalls      = drawings.some((d) => d.parsedWalls.length > 0)

  // UI reset: the old top toolbar + camera HUD are retired. Their actions live
  // in the top-right icons (Rebuild/Trace/Layers/Settings/Undo) and the Settings
  // panel (Annotate/Share/Measure/Recalibrate). Flag kept for quick reference.
  const SHOW_LEGACY_TOOLBAR = false

  // Zoom is driven from TopIcons (DOM) via the cameraControls singleton, which
  // mirrors the OrbitControls ref above — so the +/- sat inline with Undo/Redo.

  // Mid-trace the camera zooms and pans but does not rotate — see drawingLocked
  // below. It locks entirely only while a gesture must own the pointer
  // (dragging an overlay handle or freehand-drawing).
  // LOCK the workspace while an object is armed for placement — the action owns
  // the pointer, so a tap/drag places precisely instead of orbiting the camera
  // (fighting the workspace). Same "action locks, idle unlocks" model as tracing.
  const placing = !!placeObjectType
  // gestureLock is raised by ANY layer that has grabbed the pointer for a drag
  // (roof ridge/body, floor deck, placed object). Without it the camera orbited
  // underneath the drag and you fought the workspace the entire time you were
  // editing. Same "action locks, idle unlocks" model as tracing and placing.
  //
  // A SELECTION LOCKS IT TOO. gestureLock only engages once a layer has already
  // grabbed the pointer, which is a frame too late: with something selected and
  // ready to move, the press that was meant to drag it could still orbit instead,
  // and the model swung away under your finger. Once you have picked a component
  // you are working on it, so every gesture from then on should edit rather than
  // move the camera — the same rule tracing and placing already follow.
  //
  // To orbit again, drop the selection (Escape, or tap empty space). That is the
  // deliberate boundary between looking and working.
  const editingSelection = editMode && editSelected !== null
  /** Drawing, setting the scale, placing: one finger works on the plan, two
   *  fingers (and the wheel, the right button) move the view. */
  //
  // TWO FINGERS STILL MOVE THE VIEW (29 Dec 2026). The selection used to switch
  // the camera off altogether, zoom and pan included, so with a piece picked on
  // a phone you could not pinch in to see what you were doing, and the only way
  // back was to drop the selection. Now a selection does what drawing already
  // does: one finger (and the left button) works on the piece, two fingers,
  // the wheel and the right button still zoom, pan and twist.
  const oneFingerWorks = (traceMode && !tracePaused) || overlay.calibrationMode || placing || editingSelection
  const walking = useWalkStore((s) => s.walking)
  const orbitEnabled = !overlay.orbitLocked && !gestureLock && !walking
  /** Walking is a way of looking. Anything that needs the plan, the pencil or
   *  a rebuilt model ends it, and the orbit camera comes back where it was. */
  const walkBlocked = planView || traceMode || calibratingNow || placing || (model.status !== 'ready' && model.status !== 'building')
  useEffect(() => {
    if (walking && walkBlocked) useWalkStore.getState().setWalking(false)
  }, [walking, walkBlocked])

  /**
   * A LOCK MUST NOT OUTLIVE THE GESTURE THAT RAISED IT.
   *
   * `gestureLock` is raised on pointer-DOWN by whichever layer grabbed the drag
   * (placed objects, roof, floor joists) and lowered in that same layer's
   * pointer-UP handler, which is bound to a mesh inside the canvas. So the
   * release depends on one specific element receiving one specific event.
   *
   * It does not always get it. Lift the finger outside the canvas, let the
   * browser claim the gesture (a second touch, a system swipe, a scroll), tab
   * away mid-drag, and no pointerup ever reaches that mesh. The lock stays up.
   *
   * And nothing else could take it down: it is not in the Escape chain, tapping
   * empty space does not touch it, and leaving edit mode does not either. The
   * camera was simply frozen from then on, with no way back short of reloading
   * the page — a dead end you could not back out of, which is exactly how it
   * was reported.
   *
   * The gesture is over when the pointer is up. That is true no matter which
   * layer started it or where the finger ended, so the release belongs here,
   * once, on the window, rather than in each layer's own handler. Those still
   * run first and commit their own state; this only guarantees the lock falls.
   * FloorplanOverlay already does the same for its own drag (see the
   * pointercancel listener there) — this extends the courtesy to every layer.
   */
  // Listeners are ALWAYS mounted, never gated on `gestureLock` being up.
  // Gating them looks tidier and reintroduces the bug in miniature: the lock is
  // raised during a pointerdown, but the effect that would listen for the
  // release does not run until React has committed the next render. A quick
  // enough tap lifts the finger inside that window, the listener is not there
  // to hear it, and the lock is stranded again. Two idle listeners cost
  // nothing; the state is read at event time.
  useEffect(() => {
    const release = () => {
      const st = useFloorplanLocalStore.getState()
      if (st.gestureLock) st.setGestureLock(false)
    }
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    // A drag cannot survive the tab losing the pointer entirely.
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      window.removeEventListener('blur', release)
    }
  }, [])
  /**
   * DRAWING WALLS: ZOOM AND PAN, NEVER TURN — Mitchell, 25 Oct 2026.
   *
   * While tracing, one finger (or the left button) is the pencil, so the view
   * does not rotate under it: a drag that used to orbit the model mid-trace now
   * does nothing, and a tap still drops a point. Two fingers pinch to zoom and
   * drag to pan; on a mouse the wheel zooms and the right button pans. Pan used
   * to be off mid-trace, which left a zoomed-in plan with no way to slide along
   * to the next wall. Pausing (double-tap to look around) gives rotation back.
   */
  const drawingLocked = traceMode && !tracePaused
  const panEnabled = true

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault()
    setIsDragOver(true)
  }
  function handleDragLeave() { setIsDragOver(false) }
  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    setIsDragOver(false)
    const files = Array.from(e.dataTransfer.files).filter((f) =>
      /\.(pdf|png|jpe?g|tiff?|webp)$/i.test(f.name)
    )
    // A dropped sheet asks the same question a picked one does: who finds the
    // walls? Nothing runs until it is answered (see WorkspaceLayout).
    if (files.length > 0) useFloorplanLocalStore.getState().setPendingImport(files)
  }

  function handlePlaceRequest(position: [number, number, number], screenX: number, screenY: number) {
    setPendingForm({ position3D: position, screenX, screenY })
  }

  // Re-calibrate at any time from the toolbar — resets the picked points and
  // re-enters calibration mode; the ambient guide drives the rest of the flow.
  function handleRecalibrate() {
    const fp = useFloorplanLocalStore.getState()
    fp.setTraceMode(false)
    fp.setTraceStroke([])
    fp.setCalibrationA(null)
    fp.setCalibrationB(null)
    fp.setHoverPixel(null)
    fp.setDistanceInput('')
    updateOverlay({ calibrationMode: true, guidedStep: 1, locked: false }, false)
  }

  function handleFormSubmit(text: string, icon: string, color: string) {
    if (!pendingForm) return
    addAnnotation({
      position: pendingForm.position3D,
      text,
      icon,
      color,
    })
    setPendingForm(null)
  }

  return (
    <div
      className={styles.viewer}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Toolbar overlay — retired in the UI reset (see SHOW_LEGACY_TOOLBAR). */}
      {SHOW_LEGACY_TOOLBAR && model.status === 'ready' && (
        <div className={styles.toolbar}>
          <button
            className={`${styles.toolBtn} ${overlay.calibrationMode ? styles.toolBtnActive : ''}`}
            onClick={handleRecalibrate}
            title="Re-set the real-world scale — pick two points and confirm the distance"
            data-testid="recalibrate-btn"
          >
            {overlay.calibrationMode ? 'Calibrating…' : 'Recalibrate'}
          </button>
          <button
            className={`${styles.toolBtn} ${measureMode ? styles.toolBtnActive : ''}`}
            // Gated on the way IN only — see the Edit button in RailCascade.
            onClick={() => (measureMode ? setMeasureMode(false) : requirePro('The measuring tape', () => setMeasureMode(true)))}
            title="Measure distances (click two points)"
          >
            {measureMode ? 'Measuring…' : 'Measure'}
          </button>
          {measurements.length > 0 && (
            <button
              className={styles.toolBtn}
              onClick={clearMeasurements}
              title="Clear all measurements"
            >
              Clear ({measurements.length})
            </button>
          )}
          {/* Export menu — collapses Annotate + Share PNG to save toolbar space. */}
          <div className={styles.exportWrap}>
            <button
              className={`${styles.toolBtn} ${exportOpen || annotateMode ? styles.toolBtnActive : ''}`}
              onClick={() => setExportOpen((v) => !v)}
              title="Annotate or export the view"
            >
              Export ▾
            </button>
            {exportOpen && (
              <div className={styles.exportMenu}>
                <button
                  className={styles.toolBtn}
                  onClick={() => { setAnnotateMode(!annotateMode); setPendingForm(null); setExportOpen(false) }}
                >
                  {annotateMode ? 'Stop annotating' : 'Annotate'}
                  {annotations.length > 0 && !annotateMode && <span className={styles.toolBadge}>{annotations.length}</span>}
                </button>
                <button
                  className={styles.toolBtn}
                  onClick={() => {
                    setExportOpen(false)
                    const canvas = document.querySelector('canvas') as HTMLCanvasElement | null
                    if (!canvas) return
                    try {
                      const dataUrl = canvas.toDataURL('image/png')
                      const a = document.createElement('a')
                      a.href = dataUrl
                      a.download = `theprints3d-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`
                      a.click()
                    } catch (err) {
                      console.error('Snapshot failed:', err)
                      alert('Snapshot failed — try again after orbiting the view once.')
                    }
                  }}
                  data-testid="share-png-btn"
                >
                  Share PNG
                </button>
              </div>
            )}
          </div>
          {hasWalls && (
            <>
              {!buildResult && (
                <button
                  className={styles.toolBtn}
                  onClick={() => { buildForMe(); setWizardOpen(false) }}
                  title="Auto-build framing from detected walls — takes all defaults"
                  data-testid="build-for-me-btn"
                >
                  Build for me
                </button>
              )}
              {/* Wizard only while setup is incomplete (before a build exists). */}
              {!buildResult && (
                <button
                  className={`${styles.toolBtn} ${wizardOpen ? styles.toolBtnActive : ''}`}
                  onClick={() => {
                    if (!buildResult) buildForMe()
                    setWizardOpen(!wizardOpen)
                  }}
                  title="Walk construction decisions step by step"
                  data-testid="wizard-btn"
                >
                  Wizard
                </button>
              )}
            </>
          )}
          <label className={styles.explodeControl} title="Separate every component outward from the model centre">
            <span>Explode</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={explodeAmount}
              onChange={(e) => setExplodeAmount(Number(e.target.value))}
              className={styles.explodeSlider}
              data-testid="explode-slider"
            />
          </label>
          {(measureMode || annotateMode) && (
            <span className={styles.toolHint}>
              {measureMode ? 'Click a surface to place point A, then point B' : 'Click a surface to place an annotation pin'}
            </span>
          )}
        </div>
      )}

      {/* Camera preset HUD — retired in the UI reset. */}
      {SHOW_LEGACY_TOOLBAR && (model.status === 'ready' || model.status === 'building') && <CameraHud />}

      {/* Zoom moved to TopIcons (top-right, inline with Undo/Redo, same style). */}

      {measureMode && model.status === 'ready' && (
        <aside
          className={`${styles.measurementsPanel} ${
            measurementsPanelCollapsed ? styles.measurementsPanelCollapsed : ''
          }`}
        >
          <div className={styles.measurementsPanelHeader}>
            <h3 className={styles.measurementsPanelTitle}>Measurements ({measurements.length})</h3>
            <button
              className={styles.measurementsPanelToggle}
              onClick={() => setMeasurementsPanelCollapsed((v) => !v)}
              title={measurementsPanelCollapsed ? 'Expand measurements panel' : 'Collapse measurements panel'}
              aria-label={measurementsPanelCollapsed ? 'Expand measurements panel' : 'Collapse measurements panel'}
            >
              {measurementsPanelCollapsed ? '◀' : '▶'}
            </button>
          </div>
          {!measurementsPanelCollapsed && (
            <div className={styles.measurementsPanelBody}>
              {measurements.length === 0 ? (
                <div className={styles.measurementEmpty}>No measurements yet.</div>
              ) : (
                measurements.map((m) => {
                  // Same formatter as the live trace readout — one source of truth.
                  const value = formatMeasureMm(m.distanceM * 1000, activeUnit, lengthFormat)
                  const unit = ''
                  return (
                    <div key={m.id} className={styles.measurementEntry}>
                      <div className={styles.measurementValueRow}>
                        <span className={styles.measurementValue}>{value}</span>
                        <span className={styles.measurementUnit}>{unit}</span>
                      </div>
                      <div className={styles.measurementMeta}>
                        {typeof m.createdAt === 'number'
                          ? new Date(m.createdAt).toLocaleString()
                          : 'Unknown'}
                      </div>
                      <button
                        className={styles.measurementDelete}
                        onClick={() => removeMeasurement(m.id)}
                        aria-label="Delete measurement"
                        title="Delete measurement"
                      >
                        ✕
                      </button>
                    </div>
                  )
                })
              )}
            </div>
          )}
        </aside>
      )}

      {/* Annotation creation form */}
      {pendingForm && (
        <AnnotationForm
          form={pendingForm}
          onSubmit={handleFormSubmit}
          onCancel={() => setPendingForm(null)}
        />
      )}

      {/* Construction Wizard — step-through decisions panel (opened from Settings).
          Wrapped with a fixed close button so it's dismissable in the 5-button model. */}
      {wizardOpen && (
        <>
          <button className={styles.wizardClose} onClick={() => setWizardOpen(false)} aria-label="Close wizard">✕</button>
          <ConstructionWizard />
        </>
      )}

      {/* The 3D is gone and the DOM is not, so this is the one thing on screen
          that can explain a black workspace. Pinned to the bottom edge like
          every other notice — a full-screen apology would cover the very thing
          we are hoping comes back. */}
      {glLost && (
        <div className={styles.glLostNotice} role="status">
          <span>3D paused — the graphics context was dropped. It usually comes back on its own.</span>
          <button onClick={() => window.location.reload()}>Reload</button>
        </div>
      )}

      {/* The dancing print's line, while the drawing is off the clock. */}
      <IdleLine />

      {/* FloorplanPanel renders DOM controls (inputs, buttons) outside the
         Canvas so they stay in the react-dom reconciler. */}
      <div className={styles.floorplanPanelRoot}>
        <FloorplanPanel />
      </div>

      {/* SHADOW FILTER — three r184 deprecated PCFSoftShadowMap: WebGLShadowMap
          warns and then filters as PCFShadowMap anyway. R3F's bare `shadows`
          shorthand asks for the soft type, so name the replacement explicitly.
          Same filtering, one less warning on every load. */}
      <Canvas
        events={canvasEvents}
        shadows="percentage"
        /* A phone screen is 2.5–3.5x; drawn at 2x, every frame was four times a
           laptop's pixels and drawing a wall with a finger went choppy. 1.5x on
           a touch screen is still sharp at arm's length.
           31 Dec: the ceiling is the Graphics level's now, and AdaptiveSharpness
           steps it down toward 1x when frames run slow, so a phone that can
           draw 2x gets 2x and one that cannot settles where it holds. Low keeps
           the old 1.5x. */
        dpr={gfx.dprMax}
        /* DEPTH PRECISION — the "flashy glitches", and the reason they change as
           you orbit.

           The camera ran near:0.1 / far:1000, a 10,000:1 ratio. Depth precision
           is dominated by the NEAR plane, so nearly the whole depth buffer was
           being spent inside the first metre and there was very little left at
           the 10-30 m where the building actually sits. This model stacks layers
           far finer than that can resolve: housewrap sits 1.5 mm off the
           sheathing, the print 10 mm off the deck, cladding a few mm off the
           wrap. Surfaces that close swap which one wins from frame to frame as
           the camera moves — which is exactly why it reads as a perspective
           problem rather than a texture one.

           near 0.3 (OrbitControls already stops you 1 m from the target, so you
           would have to be inside a wall to clip) and far 400 (maxDistance is
           200) takes the ratio from 10,000:1 to about 1,300:1. The logarithmic
           depth buffer then distributes what is left by log of distance instead
           of piling it up at the near plane, which is the standard answer for a
           scene made of thin coplanar layers. */
        gl={{ antialias: true, preserveDrawingBuffer: true, logarithmicDepthBuffer: true }}
        camera={{ fov: 55, near: 0.3, far: 400 }}
        style={{ touchAction: 'none', cursor: annotateMode ? 'crosshair' : 'default' }}
        onPointerMissed={() => {
          const local = useFloorplanLocalStore.getState()
          // A tap that hit nothing must NOT cancel an armed placement.
          // MEASURED: the placement catcher is occasionally missed on pointer-
          // down (a frame-timing artefact), and cancelling here disarmed the
          // tray item silently — so that tap placed nothing AND the next tap
          // placed nothing either, because the catcher unmounts along with the
          // arming. That is the whole "placement is intermittent, no rhyme nor
          // reason" report: 4 of 5 identical clicks placed nothing.
          // Staying armed makes a missed frame cost one retry instead of
          // silently dropping the tool. Placement still ends deliberately —
          // Escape, re-tapping the tray item, or actually placing.
          if (local.placeObjectType) return
          // Tap on empty canvas (not a wall/object) dismisses every open
          // card/picker/panel and clears the active selection.
          local.closeAllPanels()
        }}
      >
        {import.meta.env.DEV && <DevSceneHandle />}
        <WebGLContextGuard
          onLost={() => setGlLost(true)}
          onRestored={() => setGlLost(false)}
        />
        <CameraRig />
        {/* Walking puts the eye inches from a wall, so the near plane comes in too. */}
        <CloseUpNear closeUp={closeUp || walking} />
        <PrintAutoFrame />
        {/* One floor or one room on screen: the cut, the camera and the room tags. */}
        <IsolationView />
        <DrawerRecenter />
        {/* Live workspace background — drives the canvas clear colour. */}
        <color attach="background" args={[scene.bg]} />
        {/* Lighting for FORM, so a stud cage reads as studs (not a flat block):
            a hemisphere gradient + a shadow-casting key + a soft opposite fill.
            Key shadows give the gaps between studs real contrast. */}
        <AdaptiveSharpness min={gfx.dprMin} max={gfx.dprMax} />
        {gfx.environment && <StudioEnvironment />}
        <ambientLight intensity={ambient} color={scene.lightColor} />
        <hemisphereLight args={['#dbeafe', '#1b2430', 0.45]} />
        <directionalLight
          position={[14, 26, 12]}
          intensity={scene.dir}
          color={scene.lightColor}
          castShadow
          shadow-mapSize={[gfx.shadowMap, gfx.shadowMap]}
          shadow-bias={-0.0004}
          /* SHADOW ACNE — why the plywood decking renders "spotty".
             The shadow camera covers 90 m at 2048², so one shadow texel is about
             44 mm on the ground. A subfloor is a 19 mm slab made of dozens of
             coplanar sheets: far thinner than the texel that has to resolve it,
             and large and flat enough to show every error. The surface ends up
             partly shadowing itself in a blotchy pattern — worst exactly where
             the geometry is thin, flat and repeated, which is the deck.

             Depth bias alone cannot fix that (push it far enough and shadows
             detach from what casts them). normalBias offsets the lookup along the
             surface NORMAL instead, which is the right tool for large flat
             receivers and leaves contact shadows attached. */
          shadow-normalBias={0.03}
          shadow-camera-near={0.5}
          shadow-camera-far={150}
          shadow-camera-left={-45}
          shadow-camera-right={45}
          shadow-camera-top={45}
          shadow-camera-bottom={-45}
        />
        <directionalLight position={[-12, 10, -8]} intensity={scene.dir * 0.3} color={scene.lightColor} />

        {gridSettings.visible && (
          <Grid
            args={[200, 200]}
            cellSize={gridSettings.cellSize}
            cellThickness={0.5}
            cellColor={gridColor}
            sectionSize={gridSettings.cellSize * 5}
            sectionThickness={1.2}
            sectionColor={gridColor}
            fadeDistance={120}
            fadeStrength={1.5}
            /* GRADE sits below the floor assembly, not inside it.
               This was -0.01, which put the grid plane 10mm under the finished
               floor — straight through the middle of the 19mm subfloor sheets
               (they hang from y=0 down to -SUBFLOOR_T). Two coplanar-ish surfaces
               fighting for the same depth is what made the floor sheeting flash
               and crawl as the camera moved: grid lines popping through the
               plywood, then losing, then winning again.
               The ground-floor assembly is FLOOR_ASSEMBLY_H deep below y=0, so
               grade goes just under that and nothing shares its depth. */
            position={[0, -(FLOOR_ASSEMBLY_DEPTH + 0.02), 0]}
          />
        )}

        <FloorplanOverlay />
        {/* The live drawing of the building, on the sheet under it. Outside the
            `!planView` group with FloorplanOverlay, for the same reason: the
            print IS the 2D view, so hiding the model must not hide it. */}
        <PlanSheet />
        {/* The furniture and fixtures on the plan, pickable, in plan view only.
            See the note in PlacedObjectsLayer. */}
        {planView && <PlacedObjectsLayer plan />}
        {/* The tour's worked example, drawn ON the print so it orbits with it. */}
        <TourGhost />
        {/* …and the one-shot duck underneath when the real floor lands. */}
        <TourUnderReveal />
        <ExplodeDriver />
        <CinemaBridge />
        {/* THE BENCH. Renders nothing unless the arena is open; when a part
            fails it sweeps the camera and dips every other material. */}
        <BenchViz />
        {/* THE BUILT MODEL, hidden in plan view.
            FloorplanOverlay stays outside this group on purpose — the print and
            the lines you have traced on it ARE the 2D view, and they are what
            you are there to judge. An invisible group is also skipped by the
            raycaster, so nothing hidden can be picked by accident. */}
        <group visible={!planView}>
          <LiveWallsLayer />
          <FloorJoistsLayer />
          <ParkadeLayer />
          <GradeLayer />
          <ExcavationLayer />
          <CeilingLayer />
          <RoomCeilingLayer />
          <BalconyLayer />
          <RoofLayer />
          <HoverNameplate />
          <NameplateTracker />
          <DrywallLayer />
          <EnvelopeLayer />
          <FoundationWaterproofingLayer />
          <PlacedObjectsLayer />
          <TradeLayersRenderer />
        </group>

        {model.status === 'building' && <BuildingProgress />}
        {(model.status === 'building' || model.status === 'ready') && (
          <>
            <BuildingModel layers={layers} />
            <ProductPlacements />
            {model.status === 'ready' && <MeasureTool key={measureMode ? 'measure-on' : 'measure-off'} />}
            {model.status === 'ready' && <AnnotationTool onPlaceRequest={handlePlaceRequest} />}
          </>
        )}

        <OrbitControls
          ref={(r) => { controlsRef.current = r; cameraControls.current = r }}
          makeDefault
          enabled={orbitEnabled}
          /* Straight down and STAYS down. Orbiting a plan view is how you end
             up unsure whether a line sits on the drawing or above it. */
          enableRotate={!planView && !drawingLocked}
          enableDamping
          dampingFactor={0.12}
          rotateSpeed={0.6}
          panSpeed={0.7}
          zoomSpeed={0.7}
          minDistance={closeUp ? CLOSE_UP_MIN_DISTANCE : 1}
          maxDistance={200}
          enablePan={panEnabled}
          screenSpacePanning
          /* Looking straight down, the left button draws, so the paper slides
             on the right OR the middle button (and two fingers on a phone). */
          mouseButtons={oneFingerWorks
            ? { LEFT: NO_ACTION as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }
            : planView
              ? { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }
              : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }}
          /* One finger is the pencil while drawing; two fingers pan and zoom. */
          touches={oneFingerWorks
            ? { ONE: NO_ACTION as unknown as THREE.TOUCH, TWO: THREE.TOUCH.DOLLY_PAN }
            : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
        />
        {/* …and a two-finger twist turns the plan, in every mode. */}
        <TwistToTurn controlsRef={controlsRef} enabled={orbitEnabled} />
        <OrbitEnabledGuard controlsRef={controlsRef} enabled={orbitEnabled} />
        <CameraPresetApplier controlsRef={controlsRef} />
        <CameraTether controlsRef={controlsRef} />
        {/* Walk mode: first person at eye height, over the orbit camera. */}
        <WalkControls enabled={walking} />
        {/* Only spin when the workspace is genuinely idle: orbit is on, nothing
            is being traced or calibrated or placed, and nothing is selected for
            editing. Anything that owns the view owns the camera too. */}
        <IdleSpin
          controlsRef={controlsRef}
          allowed={orbitEnabled && !traceMode && !placeObjectType && !calibratingNow && !editSelected}
          force={tourOpeningLine}
        />


      </Canvas>

      {/* The data plates, floating beside the parts they name and never on
          them or on each other — laid out by NameplateTracker in the canvas. */}
      <FloatingNameplates />

      {/* Walk mode's thumbstick, floor readout and floor up / down. */}
      <WalkHud />

      {/* The lower third. Renders nothing at all unless a shot is rolling and
          that shot has a caption up, so it costs the live app one null. */}
      <CinemaCaption />

      {/* The failure card. Outside the Canvas, on the bottom edge, so it can
          carry real text and real buttons without inheriting a camera. */}
      <BenchFailCard />

      {/* No "Building 3D model…" popup — the 3D just updates as you trace; a
          flashing build banner on every rebuild is noise. */}

      {/* Drag-over border — only a thin ring, never blocks the workspace */}
      {isDragOver && (
        <div className={styles.dragRing} />
      )}
    </div>
  )
}
