/**
 * The floor being looked into, and whether its ceiling is off so you can see
 * the rooms. One answer for the section cut and for every layer that draws
 * something overhead (services/isolateView viewedFloor).
 */
import { useAppStore } from '../../store/useAppStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { viewedFloor } from '../../services/isolateView'
import { CEILING_TYPES } from '../../data/traceLayers'

export function useViewedFloor(): number | null {
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const activeLevel = useFloorplanLocalStore((s) => s.activeLevel)
  const drawingOverhead = useFloorplanLocalStore((s) => s.drawRooms
    || (s.activeTraceLayer === 'floors' ? CEILING_TYPES.has(s.floorsElement) : s.activeTraceLayer !== 'framing'))
  const topLevel = useAppStore((s) => {
    let top = 0
    for (const d of s.drawings) for (const w of d.parsedWalls) top = Math.max(top, w.level ?? 0)
    return top
  })
  return viewedFloor({ isolatedFloor, traceMode, activeLevel, drawingOverhead, topLevel })
}

/** True while a floor is picked and its ceiling is not asked for: nothing is drawn overhead. */
export function useCeilingOff(): boolean {
  const floor = useViewedFloor()
  const showCeiling = useFloorplanLocalStore((s) => s.cutShowsCeiling)
  return floor !== null && !showCeiling
}
