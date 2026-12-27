/**
 * A SUITE BULKHEAD AS IT IS BUILT — the drop over the kitchen uppers or round
 * a duct run.
 *
 * It was drawn as one grey block on a big building (and as two boards with a
 * row of sticks behind them on a small one), so it read as a board hung off
 * the ceiling, not a bulkhead. Built the way framers build one:
 *
 *  - two 2x2 ladders, one against the wall and one at the face, each a top
 *    plate fastened up into the ceiling joists, a bottom plate, and rungs at
 *    24" centres with one at each end (Scott McGillivray, "How to Frame Around
 *    Ductwork in 5 Easy Steps");
 *  - cross pieces joining the two bottom plates, which the underside board
 *    lands on, at the same 24";
 *  - drywall on the face and the underside, screwed to the frame, and metal
 *    corner bead on the outside corner (Hunker, "How to Build Kitchen
 *    Bulkheads").
 *
 * Origin at the middle of the box, +z the face out into the room, as the
 * placed object is drawn. Pure: boxes with sizes, places, colours and names.
 */
export interface BulkheadPart {
  size: [number, number, number]
  pos: [number, number, number]
  color: string
  what: 'framing' | 'board' | 'bead'
  info: string
}

export const BULKHEAD_STICK_M = 0.038      // 2x2, 1-1/2" square
export const BULKHEAD_BOARD_M = 0.0159     // 5/8" board
export const BULKHEAD_RUNG_OC_M = 0.6096   // 24" centres
const BEAD_M = 0.025                       // 1" corner bead legs
const BEAD_T = 0.002
export const BULKHEAD_WOOD = '#c9a56c'
export const BULKHEAD_BOARD = '#f3f4f6'
export const BULKHEAD_BEAD = '#b8c0c8'

/** Along a run of length w: one at each end and the rest at 24" or less. */
function stations(w: number, s: number): number[] {
  const first = -w / 2 + s / 2, last = w / 2 - s / 2
  if (last - first < 1e-3) return [0]
  const bays = Math.max(1, Math.ceil((last - first) / BULKHEAD_RUNG_OC_M - 1e-6))
  return Array.from({ length: bays + 1 }, (_, i) => first + ((last - first) * i) / bays)
}

/** Every piece of a bulkhead w long, d deep, h dropped below the ceiling. */
export function bulkheadParts(w: number, d: number, h: number, opts: { board?: boolean } = {}): BulkheadPart[] {
  const board = opts.board !== false
  const s = BULKHEAD_STICK_M, bt = BULKHEAD_BOARD_M
  if (w < 0.1 || d < 0.05 || h < 0.05) return []
  // The frame sits inside the board: the face ladder behind the face board,
  // the bottom plates on the underside board.
  const frameBot = -h / 2 + bt
  const frameTop = h / 2
  const rungH = Math.max(0.01, frameTop - frameBot - 2 * s)
  const out: BulkheadPart[] = []
  const wood = (size: [number, number, number], pos: [number, number, number], info: string) =>
    out.push({ size, pos, color: BULKHEAD_WOOD, what: 'framing', info })
  for (const z of [-d / 2 + s / 2, d / 2 - bt - s / 2]) {
    wood([w, s, s], [0, frameTop - s / 2, z], '2×2 bulkhead ladder, top plate to the joists')
    wood([w, s, s], [0, frameBot + s / 2, z], '2×2 bulkhead ladder, bottom plate')
    for (const x of stations(w, s)) wood([s, rungH, s], [x, frameBot + s + rungH / 2, z], '2×2 bulkhead ladder rung, 24" o.c.')
  }
  const tie = Math.max(0.01, d - bt - 2 * s)
  for (const x of stations(w, s)) wood([s, s, tie], [x, frameBot + s / 2, -bt / 2], '2×2 bulkhead cross piece, 24" o.c.')
  if (board) {
    out.push({ size: [w, bt, d], pos: [0, -h / 2 + bt / 2, 0], color: BULKHEAD_BOARD, what: 'board', info: 'Bulkhead underside, 5/8" drywall' })
    out.push({ size: [w, h - bt, bt], pos: [0, bt / 2, d / 2 - bt / 2], color: BULKHEAD_BOARD, what: 'board', info: 'Bulkhead face, 5/8" drywall' })
    // Corner bead on the outside corner, one leg on each board.
    out.push({ size: [w, BEAD_T, BEAD_M], pos: [0, -h / 2 - BEAD_T / 2, d / 2 - BEAD_M / 2], color: BULKHEAD_BEAD, what: 'bead', info: 'Metal corner bead' })
    out.push({ size: [w, BEAD_M, BEAD_T], pos: [0, -h / 2 + BEAD_M / 2, d / 2 + BEAD_T / 2], color: BULKHEAD_BEAD, what: 'bead', info: 'Metal corner bead' })
  }
  return out
}
