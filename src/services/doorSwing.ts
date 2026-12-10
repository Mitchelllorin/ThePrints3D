/**
 * WHICH WAY A HINGED DOOR GOES: its hand and the side it swings to.
 *
 * The hand is read the way a prehung door is ordered: stand on the side the
 * door opens TOWARD you. Hinges on your left, it is a left hand (LH); on your
 * right, a right hand (RH). So the hand is the door, and the swing is which
 * side of the wall it opens to: LH in, LH out, RH in, RH out, the four doors
 * the Specs card and the edit rail offer.
 *
 * It used to keep the hinge on the door's own −X jamb whatever the swing, so a
 * door turned to swing out stayed "LH" on the card while it hung as a right
 * hand. The plan arc, the 3D leaf and the order line all ask this module now,
 * so the three agree.
 *
 * The door's own frame is the one THREE turns it by: local +X runs along the
 * wall, +Z is the 'in' side. Turned by `rotationY`, local +X lands on world
 * (cos, −sin) and +Z on (sin, cos), in (x, z).
 */

import { isHinged, styleFromSubtype } from './doorStyle'

export type DoorHand = 'left' | 'right'
export type DoorSide = 'in' | 'out'

interface Swung { swing?: DoorHand; swingSide?: DoorSide }

/** +1: the leaf opens to the door's own +Z side ('in'). −1: the other side. */
export function swingFace(obj: Swung): 1 | -1 {
  return (obj.swingSide ?? 'in') === 'in' ? 1 : -1
}

/** Which jamb carries the hinges, along the door's own +X: −1 or +1. */
export function hingeSide(obj: Swung): 1 | -1 {
  const hand = (obj.swing ?? 'left') === 'left' ? -1 : 1
  return (hand * swingFace(obj)) as 1 | -1
}

/** The hand of a door hinged on `hinge` (along +X) that opens to `face`. */
export function handOf(hinge: 1 | -1, face: 1 | -1): DoorHand {
  return hinge * face < 0 ? 'left' : 'right'
}

/** "LH" or "RH". */
export function handLabel(obj: Swung): 'LH' | 'RH' {
  return (obj.swing ?? 'left') === 'left' ? 'LH' : 'RH'
}

/**
 * Turn the swing a plan asks for into the door's own frame. `into` is a world
 * point on the side the door should open to (a point in the room), `hinge` a
 * world point nearer the jamb the hinges go on. Either can be left out: no
 * `into` keeps the 'in' side, no `hinge` keeps the default hand.
 */
export function swingToward(
  at: { x: number; z: number },
  rotationY: number,
  into?: { x: number; z: number },
  hinge?: { x: number; z: number },
): Swung {
  const cos = Math.cos(rotationY), sin = Math.sin(rotationY)
  const out: Swung = {}
  let face: 1 | -1 = 1
  if (into) {
    // Local +Z on the ground: (sin, cos).
    const d = (into.x - at.x) * sin + (into.z - at.z) * cos
    face = d >= 0 ? 1 : -1
    out.swingSide = face > 0 ? 'in' : 'out'
  }
  if (hinge) {
    // Local +X on the ground: (cos, −sin).
    const d = (hinge.x - at.x) * cos - (hinge.z - at.z) * sin
    out.swing = handOf(d >= 0 ? 1 : -1, face)
  }
  return out
}

/**
 * The swing of a door from a described plan, as the door is hung. `toWorld`
 * takes plan millimetres to the ground; `middle` is the middle of the building
 * (plan mm), which an outside door with no room named opens toward: in.
 */
export function planDoorSwing(
  o: { type: string; subtype: string; widthMm: number; x: number; y: number; exterior?: boolean
    swingInto?: { x: number; y: number }; hingeNear?: { x: number; y: number } },
  toWorld: (xMm: number, yMm: number) => { x: number; z: number },
  rotationY: number,
  middle: { x: number; y: number },
): Swung {
  if (o.type !== 'door' || !isHinged(styleFromSubtype(o.subtype, o.widthMm / 1000) ?? 'single')) return {}
  const into = o.swingInto ?? (o.exterior ? middle : undefined)
  if (!into && !o.hingeNear) return {}
  return swingToward(
    toWorld(o.x, o.y), rotationY,
    into && toWorld(into.x, into.y),
    o.hingeNear && toWorld(o.hingeNear.x, o.hingeNear.y),
  )
}
