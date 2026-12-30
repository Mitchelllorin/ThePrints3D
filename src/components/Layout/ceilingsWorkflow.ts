/**
 * CEILINGS & BULKHEADS — ONE WORKFLOW, ONE DOOR.
 *
 * Everything needed to frame a room's ceiling and its bulkheads already
 * existed: per-room heights, bulkheads along a wall, the 2x2 ladders and the
 * suspended-ceiling grid. The only way in was a "▭ Rooms" chip at the far end
 * of the trace bar, which only appears once you are already drawing walls, and
 * the drop and depth of a bulkhead lived in Settings → Build output. Asked how
 * to frame a bulkhead, the answer was "I could not figure it out".
 *
 * So this is the one entry, called from the Studs rail and from Settings: it
 * puts the plan straight down, picks the framing layer and opens room mode.
 * Tap a room, set its ceiling, hang a bulkhead, Done. Every step after this is
 * on the plan itself (RoomAids), not in a drawer.
 */
import { useAppStore } from '../../store/useAppStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { planViewCamera } from '../../services/builtScene'

export type CeilingsStart = 'started' | 'no-walls'

/** True when the open plan has at least one wall to hang a ceiling off. */
export function hasWallsForCeilings(): boolean {
  const app = useAppStore.getState()
  const d = app.drawings.find((x) => x.id === app.floorplanOverlay.drawingId) ?? app.drawings[0]
  return !!d && (d.parsedWalls?.length ?? 0) > 0
}

export function startCeilingsWorkflow(): CeilingsStart {
  if (!hasWallsForCeilings()) return 'no-walls'
  const fp = useFloorplanLocalStore.getState()
  for (const k of ['build', 'settings', 'place', 'ask'] as const) fp.setDrawerOpen(k, false)
  fp.setActiveTraceLayer('framing')
  fp.setPlanView(true)
  const aspect = window.innerWidth / Math.max(1, window.innerHeight)
  useAppStore.getState().setCameraPreset(planViewCamera(useAppStore.getState().floorplanOverlay, aspect))
  // setTraceMode(true) clears every sub-mode, so room mode goes on after it.
  fp.setTraceMode(true)
  fp.setDrawRooms(true)
  return 'started'
}

/**
 * After Done: the ceilings sit under the roof, so a framed ceiling looked like
 * nothing had happened. Lift the roof off (Layers → Roof puts it back).
 */
export function showCeilingsFramed() {
  const app = useAppStore.getState()
  const hasCeilings = app.roomCeilings.some((r) => r.heightM != null || (r.bulkheads?.length ?? 0) > 0)
  if (hasCeilings && app.visibleLayers.has('roof')) app.toggleTradeLayerVisible('roof')
  // A picked floor is shown with its ceiling off; these are what you came to see.
  if (hasCeilings) useFloorplanLocalStore.getState().setCutShowsCeiling(true)
}

/**
 * BALCONIES, THE SAME WAY: one entry from Build. Plan straight down, drawing
 * on, balcony mode: tap an outside wall where it starts and where it ends.
 * It was only a "▱ Balcony" chip on the trace bar, which shows only while
 * drawing walls (Mitchell, 30 Dec 2026: "I'm having trouble locating the
 * balconies").
 */
export function startBalconyWorkflow(): CeilingsStart {
  if (!hasWallsForCeilings()) return 'no-walls'
  const fp = useFloorplanLocalStore.getState()
  for (const k of ['build', 'settings', 'place', 'ask'] as const) fp.setDrawerOpen(k, false)
  fp.setActiveTraceLayer('framing')
  fp.setPlanView(true)
  const aspect = window.innerWidth / Math.max(1, window.innerHeight)
  useAppStore.getState().setCameraPreset(planViewCamera(useAppStore.getState().floorplanOverlay, aspect))
  fp.setTraceMode(true)
  fp.setDrawBalcony(true)
  return 'started'
}
