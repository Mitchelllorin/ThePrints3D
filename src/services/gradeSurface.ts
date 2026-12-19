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

export interface GradeSurface<R extends RampCut = RampCut> {
  /** The building's outline at grade, print px, with any entry ramp's cut. */
  hole: Point[]
  /** The ground's outer edge, print px. */
  outer: Rect
  /** The entry ramps cut into the ground, as given. */
  cuts: R[]
}

/**
 * A parkade entry ramp outside the building, in print px: its middle, which
 * way its low end is (the model's front, +Z: `sin r, cos r` in px x and y)
 * and its size. Real ones come down from the street between walls, open to
 * the sky (Mitchell, 18 Dec 2026: "these entrances are generally above grade
 * ramping down into the parkade"); the ground is cut away over each.
 */
export interface RampCut { pxX: number; pxY: number; rotationY: number; widthPx: number; runPx: number }

/** A ramp's four corners, print px: high end left and right, low end right and left. */
export function rampCorners(r: RampCut): [Point, Point, Point, Point] {
  const ux = Math.sin(r.rotationY), uy = Math.cos(r.rotationY) // toward the low end
  const vx = uy, vy = -ux // across
  const l = r.runPx / 2, w = r.widthPx / 2
  const at = (a: number, b: number): Point => ({ x: r.pxX + ux * a + vx * b, y: r.pxY + uy * a + vy * b })
  return [at(-l, -w), at(-l, w), at(l, w), at(l, -w)]
}

type Area = Pick<TracedLine, 'x1' | 'y1' | 'x2' | 'y2' | 'shape' | 'level' | 'elementType'>

const rectOf = (a: Area): Rect => ({
  x1: Math.min(a.x1, a.x2), y1: Math.min(a.y1, a.y2), x2: Math.max(a.x1, a.x2), y2: Math.max(a.y1, a.y2),
})

/**
 * The ground round the building, or null when nothing on it is below grade.
 * `mPerPx` sizes the margin; `isFloor` leaves ceilings and the like out.
 */
export function gradeSurface<R extends RampCut = RampCut>(
  areas: readonly Area[],
  mPerPx: number,
  isFloor: (a: Area) => boolean = () => true,
  ramps: readonly R[] = [],
): GradeSurface<R> | null {
  if (!(mPerPx > 0)) return null
  const floors = areas.filter(isFloor)
  if (!floors.some((a) => (a.level ?? 0) < 0)) return null
  const here = floors.filter((a) => (a.level ?? 0) <= 0)
  // One drawn outline that is not a rectangle, the same on every level: its own corners.
  const first = here[0]
  const same = here.every((a) => a.shape && a.shape.length === first.shape?.length
    && Math.abs(a.x1 - first.x1) < 1 && Math.abs(a.y1 - first.y1) < 1
    && Math.abs(a.x2 - first.x2) < 1 && Math.abs(a.y2 - first.y2) < 1)
  // An entry ramp is cut when its middle is outside the building; the cut runs
  // a metre into the wall at its low end so it joins the building's opening.
  const box = here.map(rectOf)
  // An outline drawn at an angle keeps its own corners and is not cut, yet.
  const drawnShape = same && !!first.shape
  const cuts = drawnShape ? [] : ramps.filter((r) => !box.some((b) => r.pxX > b.x1 && r.pxX < b.x2 && r.pxY > b.y1 && r.pxY < b.y2))
  const cutRects = cuts.map((r) => {
    const reach = 1 / mPerPx
    const c = rampCorners({ ...r, runPx: r.runPx + reach, pxX: r.pxX + Math.sin(r.rotationY) * reach / 2, pxY: r.pxY + Math.cos(r.rotationY) * reach / 2 })
    const xs = c.map((p) => p.x), ys = c.map((p) => p.y)
    return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) }
  })
  const hole = drawnShape && first.shape
    ? first.shape.map(([fx, fy]) => ({ x: first.x1 + fx * (first.x2 - first.x1), y: first.y1 + fy * (first.y2 - first.y1) }))
    : footprintOutline([...box, ...cutRects])
  if (hole.length < 3) return null
  const xs = hole.map((p) => p.x), ys = hole.map((p) => p.y)
  const m = GROUND_MARGIN_M / mPerPx
  return {
    hole,
    outer: { x1: Math.min(...xs) - m, y1: Math.min(...ys) - m, x2: Math.max(...xs) + m, y2: Math.max(...ys) + m },
    cuts,
  }
}
