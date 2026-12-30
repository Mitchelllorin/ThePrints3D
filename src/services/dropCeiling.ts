/**
 * A DROPPED CEILING, steel or wood — what it is framed with and how.
 *
 * Walls frame to the storey height (10'-0", say) and a room's ceiling is
 * dropped below it (8'-0" or 9'-0"): a bathroom, a hall, under ducts. Two
 * ways it is built, and both are on site (Mitchell, 30 Dec 2026):
 *
 *   - STEEL, hung: hanger wire 4' x 4' up to the structure, 1-1/2" carrying
 *     channel at 4' on centre, 7/8" hat track at 16" on centre clipped across
 *     it, wall angle round the edge, board screwed to the hat. This is the
 *     usual one. See services/suspendedCeiling for the layout.
 *   - WOOD: a 2x ledger nailed to the studs round the room at the drop
 *     height, joists across the short way at 16" on centre hung off it,
 *     board under. 2x4 where it spans; deeper where it does not.
 *
 * Bulkheads go the same way as their room: steel stud or wood.
 */
import { CEILING_MEMBERS, autoCeilingMember, type CeilingMember } from '../data/ceilingMembers'
import type { RoomCeiling } from '../types'

export type DropFraming = 'steel' | 'wood'

/** What a room's drop ceiling and its bulkheads are framed with. */
export function dropFramingOf(room: Pick<RoomCeiling, 'framing'>, steelJob: boolean): { ceiling: DropFraming; bulkhead: DropFraming } {
  if (room.framing) return { ceiling: room.framing, bulkhead: room.framing }
  return { ceiling: 'steel', bulkhead: steelJob ? 'steel' : 'wood' }
}

/** The one word the room's chip shows: what its drop, or else its bulkheads, are framed with. */
export function roomFramingNow(room: Pick<RoomCeiling, 'framing' | 'heightM'>, steelJob: boolean): DropFraming {
  const f = dropFramingOf(room, steelJob)
  return room.heightM != null ? f.ceiling : f.bulkhead
}

/** Joists of a wood drop ceiling, 16" on centre: 2x4 where it spans. */
export const WOOD_DROP_OC_MM = 406

export function woodDropJoist(spanMm: number): { member: CeilingMember; spans: boolean } {
  const spanFt = spanMm / 304.8
  const twoByFour = CEILING_MEMBERS.find((m) => m.key === '2x4')!
  if (twoByFour.maxSpanFt && twoByFour.maxSpanFt[16] + 1e-6 >= spanFt) return { member: twoByFour, spans: true }
  const deeper = autoCeilingMember(spanFt, 16)
  if (deeper) return { member: deeper, spans: true }
  return { member: CEILING_MEMBERS.find((m) => m.key === '2x12')!, spans: false }
}

/** The words for a room's ceiling, as a list line: "8'-0", steel hung". */
export function dropFramingName(f: DropFraming): string {
  return f === 'steel' ? 'steel, hung on wire' : 'wood, on a ledger'
}
