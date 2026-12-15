/**
 * WHAT A DOOR AND A WINDOW LOOK LIKE IN THE MODEL (Mitchell, 15 Dec 2026:
 * "can we make the doors and windows look more realistic and not glowing?").
 *
 * They were drawn in their catalogue marker colours, bright amber and cyan, see
 * through, with a thick outline in the same colour, so on a model they glowed.
 * Now a door is a painted slab, or a stained one where it is an entry door, with
 * a lever handle; a window is a white frame round a pane of tinted glass. Both
 * keep a thin dark outline so an edge-on one still reads from the plan view.
 */
import type { DoorStyle } from './doorStyle'

export const OPENING_LOOK = {
  /** An interior slab, painted: semi-gloss off white. */
  doorPaint: '#e6e1d6',
  /** A suite entry or outside door: stained wood. */
  doorStained: '#6e5139',
  /** A sectional overhead: factory white steel. */
  garage: '#dcd9d2',
  /** Lever and pull hardware: brushed nickel. */
  hardware: '#9aa0a6',
  /** A window or patio door's frame: white vinyl. */
  frame: '#f1f0ea',
  /** Clear glass, a little blue-grey the way it reads outside. */
  glass: '#9eb6c4',
  glassOpacity: 0.3,
  /** The outline that keeps an edge-on opening readable from above. */
  edge: '#4a453e',
  edgeWidth: 1,
  /** A window frame's face width. */
  frameW: 0.05,
} as const

/** The slab colour for a door: stained for a suite entry or an outside door, painted for the rest. */
export function doorColour(obj: { subtype?: string; label?: string }, style: DoorStyle | null): string {
  if (style === 'garage') return OPENING_LOOK.garage
  if (/suite entry|rated/i.test(obj.subtype ?? '') || /\bentry\b|entrance|exterior|exit door/i.test(obj.label ?? '')) return OPENING_LOOK.doorStained
  return OPENING_LOOK.doorPaint
}
