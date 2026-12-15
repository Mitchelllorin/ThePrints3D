/**
 * GRADE — where the ground is, on a building that goes below it.
 *
 * A parkade under a low-rise stood in empty space like three more storeys
 * (Mitchell, 15 Dec 2026: "we also need to show the below grade line, the level
 * line, so that it looks like it's below grade"). This works out the opening
 * the building makes in the ground, from the floors at and below grade, and how
 * far the ground runs past it. Components/Viewer3D/GradeLayer draws it.
 *
 * Pure: print pixels in, print pixels out.
 */
import type { TracedLine } from '../types'
import { footprintOutline, type Point, type Rect } from './footprint'

/** Ground level, world metres: the ground storey's slab stands this far proud of it. */
export const GRADE_Y = -0.1

/** How far the ground is drawn past the building on each side, metres. */
export const GROUND_MARGIN_M = 7

export interface GradeSurface {
  /** The building's outline at grade, print px. */
  hole: Point[]
  /** The ground's outer edge, print px. */
  outer: Rect
}

type Area = Pick<TracedLine, 'x1' | 'y1' | 'x2' | 'y2' | 'shape' | 'level' | 'elementType'>

const rectOf = (a: Area): Rect => ({
  x1: Math.min(a.x1, a.x2), y1: Math.min(a.y1, a.y2), x2: Math.max(a.x1, a.x2), y2: Math.max(a.y1, a.y2),
})

/**
 * The ground round the building, or null when nothing on it is below grade.
 * `mPerPx` sizes the margin; `isFloor` leaves ceilings and the like out.
 */
export function gradeSurface(
  areas: readonly Area[],
  mPerPx: number,
  isFloor: (a: Area) => boolean = () => true,
): GradeSurface | null {
  if (!(mPerPx > 0)) return null
  const floors = areas.filter(isFloor)
  if (!floors.some((a) => (a.level ?? 0) < 0)) return null
  const here = floors.filter((a) => (a.level ?? 0) <= 0)
  // One drawn outline that is not a rectangle, the same on every level: its own corners.
  const first = here[0]
  const same = here.every((a) => a.shape && a.shape.length === first.shape?.length
    && Math.abs(a.x1 - first.x1) < 1 && Math.abs(a.y1 - first.y1) < 1
    && Math.abs(a.x2 - first.x2) < 1 && Math.abs(a.y2 - first.y2) < 1)
  const hole = same && first.shape
    ? first.shape.map(([fx, fy]) => ({ x: first.x1 + fx * (first.x2 - first.x1), y: first.y1 + fy * (first.y2 - first.y1) }))
    : footprintOutline(here.map(rectOf))
  if (hole.length < 3) return null
  const xs = hole.map((p) => p.x), ys = hole.map((p) => p.y)
  const m = GROUND_MARGIN_M / mPerPx
  return {
    hole,
    outer: { x1: Math.min(...xs) - m, y1: Math.min(...ys) - m, x2: Math.max(...xs) + m, y2: Math.max(...ys) + m },
  }
}
