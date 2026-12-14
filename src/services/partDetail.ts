/**
 * ONE PART ON ITS OWN — the detail rung under a suite or a room.
 *
 * Mitchell, 14 Dec 2026: "pick a floor pick a suite and look at something like
 * say even a bulkhead or sprinkler head in that suite when we can do that then
 * we'll be completely and fully useful."
 *
 * The ladder is the one a set of drawings has: plan → floor → suite → room →
 * detail. A detail is the same thing a callout bubble is on a print: a small
 * box round one part, with what it meets around it. So the cut here is a box
 * round the part, pushed out far enough that the wall it hangs on, the ceiling
 * board over a sprinkler head or the floor under a tub stay in the picture.
 *
 * It works on any placed object, so a bulkhead or a sprinkler head is a
 * detail the day it is added to the catalogue, with nothing more to do here.
 *
 * Pure: no React, no three.js, so it runs in a test.
 */
import type { PlacedObject } from '../types'
import { deviceMountHeightM, getCatalogItem } from '../data/objectCatalog'
import type { SectionCut, WorldBox } from './isolateView'

/** How far round the part the detail reaches, metres: enough for the wall,
 *  the ceiling board and the floor it meets, not the whole room. */
export const DETAIL_PAD_M = 0.45

/** A part's size in metres, as the model draws it. */
export function partSize(o: Pick<PlacedObject, 'type' | 'scaleX' | 'scaleY' | 'scaleZ'>): { w: number; d: number; h: number } {
  const item = getCatalogItem(o.type)
  return {
    w: (item?.defaultW ?? 1) * o.scaleX,
    d: (item?.defaultD ?? 1) * o.scaleZ,
    h: (item?.defaultH ?? 1) * o.scaleY,
  }
}

/** Where the middle of a part sits over its own floor, metres. Windows at
 *  their sill, wall and ceiling devices at their mounting height, the rest on
 *  the floor. The same rule the model draws by. */
export function partCentreY(o: Pick<PlacedObject, 'type' | 'sillM'>, h: number, ceilingM: number): number {
  if (o.type === 'window') return (o.sillM ?? 0.9) + h / 2
  return deviceMountHeightM(o.type, ceilingM, h) ?? h / 2
}

/** The world box a part fills, turned with it. */
export function partBox(
  o: Pick<PlacedObject, 'type' | 'x' | 'z' | 'rotationY' | 'scaleX' | 'scaleY' | 'scaleZ' | 'sillM' | 'level'>,
  ceilingM: number,
  storeyM: number,
): WorldBox {
  const { w, d, h } = partSize(o)
  const c = Math.abs(Math.cos(o.rotationY)), s = Math.abs(Math.sin(o.rotationY))
  // Half the footprint once the part is turned on the floor.
  const hx = (w * c + d * s) / 2
  const hz = (w * s + d * c) / 2
  const y = (o.level ?? 0) * storeyM + partCentreY(o, h, ceilingM)
  return { min: [o.x - hx, y - h / 2, o.z - hz], max: [o.x + hx, y + h / 2, o.z + hz] }
}

/**
 * THE CUT ROUND A PART: its box pushed out DETAIL_PAD_M on every side. Six
 * planes, in three.js's Plane form (a point is kept when n·p + k >= 0).
 */
export function partCut(box: WorldBox, pad = DETAIL_PAD_M): SectionCut {
  const min: [number, number, number] = [box.min[0] - pad, box.min[1] - pad, box.min[2] - pad]
  const max: [number, number, number] = [box.max[0] + pad, box.max[1] + pad, box.max[2] + pad]
  return {
    planes: [
      [1, 0, 0, -min[0]], [-1, 0, 0, max[0]],
      [0, 1, 0, -min[1]], [0, -1, 0, max[1]],
      [0, 0, 1, -min[2]], [0, 0, -1, max[2]],
    ],
    box: { min, max },
  }
}

/** What to call a part on screen: its own label, else its catalogue name. */
export function partLabel(o: Pick<PlacedObject, 'type' | 'label'>): string {
  const own = o.label?.trim()
  if (own) return own
  return getCatalogItem(o.type)?.label ?? o.type
}
