/**
 * What doors and windows look like: painted and stained wood, white vinyl and
 * glass, lit by the scene like everything round them.
 *
 * They used to be drawn in their tray colours (amber, orange, sky blue) with a
 * thick outline of the same colour, which read as glowing (Mitchell, 15 Dec
 * 2026: "we wanted the doors and the windows to not glow"). The outline stays,
 * thin and darker than the part, so a door still reads edge on from above.
 */
import { isBalconyDoor, isPressedSteel, isSuiteEntry } from '../../services/doorStyle'

export const FRAME = '#dcdfe1'
export const GLASS = '#8fa3ad'
export const OPENING_EDGE = '#5b6268'

const LEAF = '#cbbfa9'
const ENTRY = '#7a5b42'
const SECTIONAL = '#d5d7d6'
/** A steel door, primed and painted grey, as they come off the parkade. */
const STEEL = '#8f989e'
/** Clear anodized aluminium, the frame of a balcony door. */
export const ALUMINIUM = '#a9b2b8'

/** A door leaf's colour: stained for a suite entry, painted for the rest. */
export function leafColor(door: { type: string; subtype?: string }, overhead: boolean): string {
  if (overhead) return SECTIONAL
  return isSuiteEntry(door) ? ENTRY : isPressedSteel(door) ? STEEL : isBalconyDoor(door) ? ALUMINIUM : LEAF
}
