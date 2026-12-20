/**
 * EXCAVATION SCENE — the house's dig (services/excavation) as flat lists the
 * viewer draws: the ground at grade with the dig cut out of it, the banks and
 * the bottom of the dig, and the concrete, stone, drain and shoring in it.
 * Everything in plan metres (x across the sheet, z down it), y up from the
 * ground floor. Pure, so it is tested without a canvas.
 */
import { houseDig, digBoxesFromAreas, storeysFromAreas, type Block, type BoxDig, type DigKind, type DigSides, type DigStage, type Pipe, type Ring, type SheetArea } from './excavation'

export interface ScenePoint { x: number; y: number; z: number }
export type Quad = [ScenePoint, ScenePoint, ScenePoint, ScenePoint]

export interface ExcavationScene {
  ground: Quad[]
  banks: Quad[]
  bottoms: Quad[]
  concrete: Block[]
  slabs: Block[]
  stone: Block[]
  shoring: Block[]
  drains: Pipe[]
  /** Where the readout goes: the dig's front corner, at grade. */
  tag: ScenePoint
  gradeY: number
  depthM: number
  digM3: number
  backfillM3: number
}

export interface SceneOpts {
  dig: DigKind
  sides: DigSides
  stage: DigStage
  floorDepthM: number
  isFloor?: (a: SheetArea) => boolean
}

/** Ground reaches this far past the dig on every side. */
export const GROUND_MARGIN_M = 6

type Rect = { x1: number; z1: number; x2: number; z2: number }

const flat = (r: Rect, y: number): Quad => [
  { x: r.x1, y, z: r.z1 }, { x: r.x2, y, z: r.z1 }, { x: r.x2, y, z: r.z2 }, { x: r.x1, y, z: r.z2 },
]

/** The four sloped (or plumb) faces between a rectangle at the bottom and one at the top. */
function faces(bottom: Ring, top: Ring): Quad[] {
  const b = flat(bottom, bottom.y), t = flat(top, top.y)
  return [0, 1, 2, 3].map((i) => {
    const j = (i + 1) % 4
    return [b[i], b[j], t[j], t[i]] as Quad
  })
}

const inside = (r: Rect, x: number, z: number) => x > r.x1 + 1e-6 && x < r.x2 - 1e-6 && z > r.z1 + 1e-6 && z < r.z2 - 1e-6

/** The frame between an outer and an inner rectangle, as four quads. */
function frame(o: Rect, i: Rect, y: number): Quad[] {
  return [
    flat({ x1: o.x1, z1: o.z1, x2: o.x2, z2: i.z1 }, y),
    flat({ x1: o.x1, z1: i.z2, x2: o.x2, z2: o.z2 }, y),
    flat({ x1: o.x1, z1: i.z1, x2: i.x1, z2: i.z2 }, y),
    flat({ x1: i.x2, z1: i.z1, x2: o.x2, z2: i.z2 }, y),
  ]
}

/**
 * The ground: a sheet round the dig with holes cut out (the digs at grade, or
 * the house's walls once backfilled) and islands kept (the ground left inside
 * a trench). Overlapping holes are why it is cut on a grid of the edges.
 */
function groundQuads(extent: Rect, holes: Rect[], islands: Rect[], y: number): Quad[] {
  const xs = [...new Set([extent.x1, extent.x2, ...holes.flatMap((h) => [h.x1, h.x2]), ...islands.flatMap((h) => [h.x1, h.x2])])]
    .filter((v) => v >= extent.x1 && v <= extent.x2).sort((a, b) => a - b)
  const zs = [...new Set([extent.z1, extent.z2, ...holes.flatMap((h) => [h.z1, h.z2]), ...islands.flatMap((h) => [h.z1, h.z2])])]
    .filter((v) => v >= extent.z1 && v <= extent.z2).sort((a, b) => a - b)
  const out: Quad[] = []
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2
      const cut = holes.some((h) => inside(h, cx, cz)) && !islands.some((h) => inside(h, cx, cz))
      if (!cut) out.push(flat({ x1: xs[i], z1: zs[j], x2: xs[i + 1], z2: zs[j + 1] }, y))
    }
  }
  return out
}

export function excavationScene(areas: SheetArea[], mPerPx: number, opts: SceneOpts): ExcavationScene | null {
  if (opts.dig === 'none') return null
  const boxes = digBoxesFromAreas(areas, mPerPx, opts.dig, opts.isFloor)
  if (!boxes.length) return null
  const dig = houseDig(boxes, {
    dig: opts.dig, sides: opts.sides, floorDepthM: opts.floorDepthM,
    storeys: storeysFromAreas(areas, opts.isFloor),
  })
  const open = opts.stage === 'open'
  // houseDig gives every box the house's grade, so any box's will do.
  const gradeY = dig.boxes[0].gradeY
  const tops = dig.boxes.map((b) => b.outerTop)
  const extentOf = (rs: Rect[]): Rect => ({
    x1: Math.min(...rs.map((r) => r.x1)) - GROUND_MARGIN_M, z1: Math.min(...rs.map((r) => r.z1)) - GROUND_MARGIN_M,
    x2: Math.max(...rs.map((r) => r.x2)) + GROUND_MARGIN_M, z2: Math.max(...rs.map((r) => r.z2)) + GROUND_MARGIN_M,
  })
  const extent = extentOf(tops)

  const banks: Quad[] = [], bottoms: Quad[] = []
  const holes: Rect[] = [], islands: Rect[] = []
  dig.boxes.forEach((b: BoxDig, i) => {
    if (!open) {
      holes.push(boxes[i])
      // Inside the walls a crawlspace keeps its lowered floor, under ground cover.
      if (b.crawlFloorY !== undefined && b.innerTop) bottoms.push(flat(b.innerTop, b.crawlFloorY))
      return
    }
    holes.push(b.outerTop)
    // A bank whose top edge falls inside another box's dig is dug away.
    const others = tops.filter((_, k) => k !== i)
    const keep = (q: Quad) => {
      const mx = (q[2].x + q[3].x) / 2, mz = (q[2].z + q[3].z) / 2
      return !others.some((r) => inside(r, mx, mz))
    }
    banks.push(...faces(b.outerBottom, b.outerTop).filter(keep))
    if (b.innerBottom && b.innerTop) {
      // The inner bank faces the trench, so it runs the other way round.
      banks.push(...faces(b.innerBottom, b.innerTop).filter(keep))
      bottoms.push(...frame(b.outerBottom, b.innerBottom, b.bottomY))
      if (b.crawlFloorY !== undefined) bottoms.push(flat(b.innerTop, b.crawlFloorY))
      else islands.push(b.innerTop)
    } else {
      bottoms.push(flat(b.outerBottom, b.bottomY))
    }
  })

  const tagAt = open ? dig.boxes[0].outerTop : boxes[0]
  return {
    ground: groundQuads(extent, holes, islands, gradeY),
    banks, bottoms,
    concrete: dig.boxes.flatMap((b) => [...b.footings, ...b.walls]),
    // A basement's slab goes in once the dig is backfilled.
    slabs: open ? [] : dig.boxes.flatMap((b) => (b.slab ? [b.slab] : [])),
    // The fill under a slab goes in with the backfill.
    stone: dig.boxes.flatMap((b) => [...b.stone, ...(!open && b.fill ? [b.fill] : [])]),
    shoring: open ? dig.boxes.flatMap((b) => b.shoring) : [],
    drains: dig.boxes.flatMap((b) => b.drains),
    tag: { x: tagAt.x1, y: gradeY + 0.05, z: tagAt.z2 },
    gradeY,
    depthM: dig.depthM,
    digM3: dig.digM3,
    backfillM3: dig.backfillM3,
  }
}
