/**
 * WHERE A STAIR OR LIFT CUTS A FLOOR OR CEILING.
 *
 * A placed stair or elevator needs a clear opening in every deck and every
 * ceiling it passes through. The deck (FloorJoistsLayer) and the ceiling under
 * it (CeilingLayer) have to cut the SAME opening, or the stairwell is open in
 * one and closed in the other and nobody climbs through it. Both read it here.
 *
 * Works in an area's own centred metres: the frame buildFloorJoists,
 * buildFloorDeck and buildCeiling draw in.
 */
import type { PlacedObject } from '../types'
import { getCatalogItem } from '../data/objectCatalog'
import { solveStair, stairOpeningM, stairShapeFromSubtype, stairHolePlacement } from './stairs'
import { FLOOR_ASSEMBLY_H, type FloorHole } from './framingGeometry'

/** The opening one stair or lift needs, in world metres: its centre and its
 *  size along the plan's own x and z. */
export function circulationOpening(o: PlacedObject): { x: number; z: number; w: number; d: number } {
  const item = getCatalogItem(o.type)
  let w = (item?.defaultW ?? 1) * o.scaleX
  let d = (item?.defaultD ?? 1) * o.scaleZ
  // A lift shaft is centred on itself and square to the plan.
  let place = { shiftX: 0, shiftZ: 0, w, d }
  // A STAIR's opening is not its footprint: it runs back far enough that
  // somebody climbing still has headroom where the floor edge cuts across.
  // The solver works that out from the riser, and stairHolePlacement measures
  // it back from the TOP of the flight.
  if (o.type === 'stairs') {
    const sol = solveStair({
      totalRiseM: (item?.defaultH ?? 2.9) * o.scaleY,
      shape: stairShapeFromSubtype(o.subtype),
      treadM: o.treadM,
      widthM: o.stairWidthM ?? w,
      targetRiserM: o.targetRiserM,
      landingM: o.landingM,
    })
    const open = stairOpeningM(sol, FLOOR_ASSEMBLY_H)
    w = open.widthM
    d = open.lengthM
    place = stairHolePlacement({
      openingLengthM: d, openingWidthM: w,
      footprintLengthM: sol.footprint.lengthM,
      yaw: o.rotationY ?? 0,
    })
  }
  return { x: o.x + place.shiftX, z: o.z + place.shiftZ, w: place.w, d: place.d }
}

/** The openings that fall on an area of lenX × lenZ centred at `centre`,
 *  turned by `rotRad`, in that area's own centred metres. */
export function circulationHolesIn(
  objects: readonly PlacedObject[],
  area: { centre: { x: number; z: number }; lenX: number; lenZ: number; rotRad: number },
): FloorHole[] {
  const cos = Math.cos(area.rotRad), sin = Math.sin(area.rotRad)
  const hs: FloorHole[] = []
  for (const o of objects) {
    const op = circulationOpening(o)
    const dx = op.x - area.centre.x, dz = op.z - area.centre.z
    const localX = dx * cos + dz * sin
    const localZ = -dx * sin + dz * cos
    if (Math.abs(localX) < area.lenX / 2 + op.w / 2 && Math.abs(localZ) < area.lenZ / 2 + op.d / 2) {
      hs.push({ x: localX, z: localZ, w: op.w, d: op.d })
    }
  }
  return hs
}
