/**
 * Going flat without losing your place.
 *
 * Every way into drawing (Draw walls in Build, Draw inside walls, Draw it on an
 * open plan, Ceilings, the Plan button) used to set the camera to the whole
 * sheet as it went flat, so whatever you had zoomed in on was gone. They now
 * only switch to plan view, and PrintAutoFrame decides the camera: straight
 * down over the point you were looking at, as close as you were (see
 * flatOverView). Stud layout keeps the 3D model up but looks straight down the
 * same way.
 */
import { cameraControls } from './cameraControls'
import { useAppStore } from '../../store/useAppStore'
import { useConfigStore } from '../../store/useConfigStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { deriveWorkspaceSceneConfig } from '../../services/workspaceScene'
import { flatOverView, planViewCamera } from '../../services/builtScene'

export type Pose = { position: [number, number, number]; target: [number, number, number] }

/** Floor-to-floor depth added to the ceiling height for each storey (FLOOR_ASSEMBLY_H). */
const FLOOR_ASSEMBLY_M = 0.32

/** The camera as it stands, or null when no 3D view is up. */
export function currentView(): Pose | null {
  const c = cameraControls.current
  if (!c) return null
  const q = c.object.position, t = c.target
  if (![q.x, q.y, q.z, t.x, t.y, t.z].every(Number.isFinite)) return null
  return { position: [q.x, q.y, q.z], target: [t.x, t.y, t.z] }
}

/**
 * Height of the storey being drawn on: the active level times one storey,
 * the same sum FloorplanOverlay lifts the print by (areaElevation).
 */
export function activePlaneY(): number {
  const cfg = useConfigStore.getState()
  const wallH = deriveWorkspaceSceneConfig(useAppStore.getState().wizardInputs, {
    ceilingM: cfg.ceilingHeightM,
    buildType: cfg.buildType,
    bulkheadDropM: cfg.bulkheadDropIn * 0.0254,
    bulkheadDepthM: cfg.bulkheadDepthIn * 0.0254,
  }).wallHeightM
  const level = useFloorplanLocalStore.getState().activeLevel ?? 0
  const y = level * (wallH + FLOOR_ASSEMBLY_M)
  return Number.isFinite(y) ? y : 0
}

/** Straight down over what you are looking at now (whole sheet if no view yet). */
export function flatOverCurrentView(aspect = window.innerWidth / Math.max(1, window.innerHeight)): Pose {
  const overlay = useAppStore.getState().floorplanOverlay
  const now = currentView()
  return now ? flatOverView(now, overlay, aspect, activePlaneY()) : planViewCamera(overlay, aspect)
}

/**
 * Leave the camera exactly where it is on the next switch between plan and 3D.
 * Stud layout uses it: from plan view the camera is already straight down, and
 * the model comes up under it.
 */
export const viewHold = { once: false }
