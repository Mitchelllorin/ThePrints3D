/**
 * IS THIS SCALE BELIEVABLE?
 *
 * Setting the scale is two taps and a number. If the second tap lands on or
 * next to the first (a slipped finger, a tap that registers twice), the gap
 * between A and B is a few pixels, and the real distance typed in is spread
 * over those few pixels. The scale comes out hundreds of times too big, every
 * wall traced after it is enormous, and nothing said so. It went straight on
 * to tracing.
 *
 * So the scale is checked before it is used: A and B far enough apart to
 * measure, and a sheet that comes out a size a sheet can be.
 *
 * Pure.
 */

/** Shortest A–B, as a share of the print's long side. */
export const MIN_SPAN_SHARE = 0.02
/** And never fewer than this many print pixels. */
export const MIN_SPAN_PX = 12
/** A sheet that comes out wider than this is a bad scale, not a big site. */
export const MAX_SHEET_MM = 3_000_000
/** Or narrower than this. */
export const MIN_SHEET_MM = 500

export type CalibrationCheck =
  | { ok: true; mmPerPx: number }
  | { ok: false; reason: 'too-close' | 'too-big' | 'too-small'; message: string; sheetMm?: number }

export function checkCalibration(input: {
  pxDist: number
  realMm: number
  rasterWidth: number | null
  rasterHeight: number | null
  /** Formats a length for the message, in the user's unit. */
  fmt?: (mm: number) => string
}): CalibrationCheck {
  const { pxDist, realMm } = input
  const longSide = Math.max(input.rasterWidth ?? 0, input.rasterHeight ?? 0)
  const minPx = Math.max(MIN_SPAN_PX, longSide * MIN_SPAN_SHARE)
  if (!(pxDist >= minPx)) {
    return {
      ok: false, reason: 'too-close',
      message: 'Points A and B are too close together to set the scale. Tap the print to start again, and pick the two ends of a long dimension.',
    }
  }
  const mmPerPx = realMm / pxDist
  if (longSide > 0) {
    const sheetMm = longSide * mmPerPx
    const fmt = input.fmt ?? ((mm: number) => `${Math.round(mm / 1000)} m`)
    if (sheetMm > MAX_SHEET_MM) {
      return { ok: false, reason: 'too-big', sheetMm,
        message: `That scale makes the sheet about ${fmt(sheetMm)} across. Check points A and B and the distance you typed.` }
    }
    if (sheetMm < MIN_SHEET_MM) {
      return { ok: false, reason: 'too-small', sheetMm,
        message: `That scale makes the sheet about ${fmt(sheetMm)} across. Check points A and B and the distance you typed.` }
    }
  }
  return { ok: true, mmPerPx }
}

/**
 * The sheet's size under a scale, rough, for the "does that look right?" line
 * shown the moment a scale is set: 96' x 72', or 29 m x 22 m. A wrong scale is
 * plain at a glance (a house plan 900 ft across), where a wall length is not.
 */
export function sheetSizeText(widthMm: number, heightMm: number, unit: string): string {
  if (unit === 'mm' || unit === 'cm' || unit === 'm') {
    const m = (mm: number) => (mm < 10_000 ? (mm / 1000).toFixed(1) : String(Math.round(mm / 1000)))
    return `${m(widthMm)} m x ${m(heightMm)} m`
  }
  const ft = (mm: number) => Math.round(mm / 304.8)
  return `${ft(widthMm)}' x ${ft(heightMm)}'`
}
