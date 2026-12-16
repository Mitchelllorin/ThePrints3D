/**
 * AN ATTACHED GARAGE'S ROOF, TIED TO THE HOUSE'S.
 *
 * Mitchell, 16 Dec 2026: the garages "just don't look like they go at the
 * house". They had the house's roof type and pitch, but the ridge simply ran
 * along the garage's longer side, so a one- or two-car garage (12 x 22, 22 x 22)
 * stood its gable to the street with its low eave running into the house wall.
 * What a framer builds, and what the house plan books draw:
 *
 *   - The garage ridge runs OUT from the house, square to the wall they share.
 *     The garage roof's slopes shed front and back, and its gable end dies into
 *     the house wall. Where the house's own gable end faces the garage (the
 *     usual case, a house wider than it is deep) the two ridges are in line,
 *     the garage's lower.
 *   - No overhang where the garage meets the house: that end is flashed to the
 *     wall, not flown past it.
 *   - Same type, pitch, overhang and finishes as the house: the house's roof
 *     element, pitch and the global overhang, unchanged.
 *   - On a one-storey house the house roof gives up its overhang on the garage
 *     side where the two would run into each other: always where the house's
 *     eave faces the garage (the garage gable rises through it), and at the
 *     gable end only when the garage is flush with the front (set back, the
 *     house rake clears the lower garage roof).
 *
 * Sources: Fine Homebuilding on detached and two-storey garages (2013, 2009),
 * This Old House "fixing an unfit garage", and roof-line practice threads.
 *
 * Pure: plan in, two ridge overrides out. Frames: plan +x is the roof's local
 * +X and plan +y its local +Z; "A" is the positive side of an edge pair.
 */
import type { RoofRidge } from '../../types'
import type { HouseLayout } from './housePlan'

export interface GarageRoofTie {
  /** The garage roof: its ridge axis and the edge at the house without overhang. */
  garage: RoofRidge
  /** The house roof, when one of its edges has to give way; else undefined. */
  house?: RoofRidge
}

export function garageRoofTie(
  plan: Pick<HouseLayout, 'widthMm' | 'depthMm' | 'garageRect'>,
  storeys: 1 | 2,
  pitch: number,
): GarageRoofTie | null {
  const g = plan.garageRect
  if (!g) return null
  // Which side of the house the garage is on.
  const onLeft = g.x2 <= 1
  // The garage ridge runs along x, out from the house; its house end is the
  // rake on the house side: +X for a garage on the left.
  const garage: RoofRidge = {
    pitch,
    axis: 'x',
    edgeOverhangM: onLeft ? { rakeA: 0 } : { rakeB: 0 },
  }
  if (storeys === 2) return { garage }
  // The house's ridge, as its roof builder runs it: along the longer side.
  const houseRidgeX = plan.widthMm > plan.depthMm
  const flush = Math.abs(g.y1) < 1
  if (houseRidgeX && !flush) return { garage }
  const edge = houseRidgeX ? (onLeft ? 'rakeB' : 'rakeA') : (onLeft ? 'eaveB' : 'eaveA')
  return { garage, house: { pitch, edgeOverhangM: { [edge]: 0 } } }
}
