/**
 * Q-DECK: A STEEL DECK ROOF, the low-slope roof on most commercial buildings,
 * concrete mid-rises and high-rises.
 *
 * Mitchell, 15 Dec 2026: "look up something called qdec it's a roofing that
 * goes up on top of the rises and high-rises and all over the place
 * commercially look that up and get it in the app".
 *
 * What it is. "Q-deck" was H.H. Robertson's trade name for its fluted steel
 * deck; the Steel Deck Institute says it was so common it became another word
 * for steel deck, and its profile became the standard one. On a roof it is the
 * structural deck: corrugated galvanized sheets laid across steel joists, with
 * the insulation and the membrane on top of it. The roof you see is the
 * membrane; the Q-deck is what holds it up.
 *
 * What is drawn, bottom to top:
 *   - OPEN-WEB STEEL JOISTS (OWSJ) across the short span at 6'-0" o.c., their
 *     depth about a twentieth of the span: what a 1-1/2" deck spans between.
 *   - THE DECK: 1-1/2" deep wide-rib deck, flutes at 6" o.c., 36" sheets,
 *     22 gauge, galvanized (Z275 / G90). The flutes run across the joists.
 *   - A self-adhered vapour retarder on the deck.
 *   - POLYISO insulation, two staggered layers, about 4" (tapered to the drains
 *     on a real job).
 *   - A 1/4" cover board, so the membrane has a hard face to go on.
 *   - A 2-ply SBS modified bitumen membrane: base sheet and granulated cap.
 * Each layer stops a little short of the one under it at the edge, so all of
 * them show.
 *
 * Sources: Steel Deck Institute (sdi.org) on Robertson's Q Deck; Canam roof
 * deck tables for the 1-1/2" (38 mm) profile at 6" (152 mm) flutes, 36"
 * (914 mm) cover, galvanized Z275. The joists, vapour retarder, insulation,
 * cover board and membrane are the usual assembly over it, not part of the
 * Q-deck itself. Pure: no three.
 */
const IN = 0.0254
const FT = 0.3048

export const STEEL_DECK = {
  /** Rib depth, 1-1/2". */
  depth: 1.5 * IN,
  /** One flute every 6". */
  pitch: 6 * IN,
  /** The flat on top of a rib, and the flat at the bottom of a flute (wide rib, B deck). */
  topFlat: 3.5 * IN,
  bottomFlat: 1.5 * IN,
  /** Sheet cover width. */
  coverW: 36 * IN,
  /** 22 gauge, bare steel. */
  thick: 0.0295 * IN,
  /** Joist spacing for a 1-1/2" 22 ga deck. */
  joistOc: 6 * FT,
  joistMinDepth: 14 * IN,
  joistMaxDepth: 48 * IN,
} as const

/** The layers on the deck, bottom to top: thickness (m), label, colour. */
export const DECK_LAYERS = [
  { t: 0.04 * IN, label: 'Vapour retarder, self-adhered, on the deck', color: '#1f2937' },
  { t: 2 * IN, label: 'Polyiso insulation, lower layer, 2"', color: '#e9d8a6' },
  { t: 2 * IN, label: 'Polyiso insulation, upper layer, 2", joints staggered', color: '#efe0b4' },
  { t: 0.25 * IN, label: 'Cover board, 1/4" gypsum', color: '#d6d3d1' },
  { t: 0.1 * IN, label: 'SBS modified bitumen base sheet', color: '#2b2b2b' },
  { t: 0.16 * IN, label: 'SBS modified bitumen cap sheet, granulated', color: '#4b4f56' },
] as const

/** How far each layer stops short of the one under it at the edge, so all of them show. */
export const DECK_LAYER_STEP = 4 * IN

/** Whether a roof type names a steel deck: "Q-deck", "qdeck", "steel deck". */
export function isSteelDeckRoof(type: string | undefined | null): boolean {
  const t = (type ?? '').trim().toLowerCase()
  return /^(?:q[\s-]?decks?|steel[\s-]?decks?|metal[\s-]?decks?)\b/.test(t)
}

/** An open-web steel joist's depth for a span: about span / 20, to the next 2", 14" to 48". */
export function owsjDepth(spanM: number): number {
  const raw = spanM / 20
  const to2 = Math.ceil(raw / (2 * IN)) * 2 * IN
  return Math.min(STEEL_DECK.joistMaxDepth, Math.max(STEEL_DECK.joistMinDepth, to2))
}

/** Where the joists go along a run: one at each end, the rest at 6'-0" or a little less. */
export function owsjPositions(runM: number): number[] {
  if (runM <= 0) return []
  const n = Math.max(1, Math.ceil(runM / STEEL_DECK.joistOc))
  const edge = 0.1
  const L = Math.max(0, runM - 2 * edge)
  return Array.from({ length: n + 1 }, (_, i) => -runM / 2 + edge + (L * i) / n)
}

/**
 * The deck's top surface across a width, as [x, y] points from left to right:
 * flat on the rib, down the web, flat in the flute, up the web. y = 0 is the
 * bottom of the flutes, y = depth the top of the ribs.
 */
export function deckProfile(widthM: number): Array<[number, number]> {
  const D = STEEL_DECK
  const web = (D.pitch - D.topFlat - D.bottomFlat) / 2
  const pts: Array<[number, number]> = []
  const x0 = -widthM / 2, x1 = widthM / 2
  // Start half a rib in, so the profile is the same at both edges.
  let x = x0, y0 = D.depth
  pts.push([x, y0])
  const push = (nx: number, y: number) => {
    if (nx >= x1) {
      // Stop at the edge, part way along this piece.
      const f = nx > x ? (x1 - x) / (nx - x) : 1
      pts.push([x1, y0 + (y - y0) * f])
      return true
    }
    pts.push([nx, y]); x = nx; y0 = y; return false
  }
  for (;;) {
    if (push(x + D.topFlat / 2, D.depth)) break
    if (push(x + web, 0)) break
    if (push(x + D.bottomFlat, 0)) break
    if (push(x + web, D.depth)) break
    if (push(x + D.topFlat / 2, D.depth)) break
  }
  return pts
}

/** The roof's quantities for a takeoff: deck area, joists and their depth. */
export function steelDeckQuantities(lenX: number, lenZ: number) {
  const span = Math.min(lenX, lenZ), run = Math.max(lenX, lenZ)
  return {
    deckM2: lenX * lenZ,
    joists: owsjPositions(run).length,
    joistDepthM: owsjDepth(span),
    joistLenM: span,
  }
}
