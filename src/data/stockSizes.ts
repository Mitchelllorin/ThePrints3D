/**
 * STOCK SIZES — the sizes a real fixture comes in, for the piece widget's
 * stretch handles (Mitchell, 26 Dec 2026: real fixtures like toilets and tubs
 * step between real sizes; counters, cabinets and the like stretch freely).
 *
 * Inches. W runs along the wall (the piece's local X), D out from it (local Z).
 * Sources, read 26 Dec 2026: RONA's bathroom size guide (tubs 60" long, 30" to
 * 42" wide, long models to 72"; showers 30" x 30" minimum, 36" x 36" ideal;
 * vanities 18" to 72" wide, 21" deep; toilet tanks 21" standard, 15" compact,
 * 25" to 29" deep round, 28" to 31" elongated) and This Old House (alcove tubs
 * 60" with 54" also made, 30" to 32" wide; showers 30, 36, 42, 48, 60 by 30 to
 * 42). The steps inside a published range (a 48" vanity, a 66" tub) are the
 * common stock ones, Claude's choice, not a quote.
 *
 * Anything not listed here stretches freely, an inch at a time.
 */
export const STOCK_SIZES_IN: Record<string, { w?: number[]; d?: number[] }> = {
  bathtub: { w: [54, 60, 66, 72], d: [30, 32, 36, 42] },
  shower: { w: [30, 32, 36, 42, 48, 60], d: [30, 32, 36, 42] },
  'bathroom-sink': { w: [18, 24, 30, 36, 48, 60, 72], d: [21] },
  toilet: { w: [15, 21], d: [27, 30] },
}

const IN_M = 0.0254

/** The size a stretch lands on, in metres: the nearest stock size, or the nearest whole inch. */
export function snapSize(type: string, axis: 'w' | 'd', metres: number): number {
  const list = STOCK_SIZES_IN[type]?.[axis]
  if (list?.length) {
    const inches = metres / IN_M
    let best = list[0]
    for (const s of list) if (Math.abs(s - inches) < Math.abs(best - inches)) best = s
    return best * IN_M
  }
  return Math.max(1, Math.round(metres / IN_M)) * IN_M
}

/** True when the piece only comes in stock sizes along that axis. */
export function isStock(type: string, axis: 'w' | 'd'): boolean {
  return !!STOCK_SIZES_IN[type]?.[axis]?.length
}
