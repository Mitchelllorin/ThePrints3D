/**
 * HOW BIG A NAMEPLATE IS, before it is drawn.
 *
 * The layout has to know a plate's box BEFORE it places it, and reading it
 * back off the DOM would cost a layout pass per plate per frame. So the box is
 * fixed by these numbers, and FloatingNameplates.module.css draws with the same
 * ones. Change one, change the other.
 */
import type { Size } from '../../services/nameplateLayout'
import type { PlateContent } from './nameplateRegistry'

export const PLATE_FONT_PX = 13
export const PLATE_LINE_PX = 17
export const PLATE_PAD_X = 8
export const PLATE_PAD_Y = 4
export const PLATE_COL_GAP = 10
const BORDER = 1

let ctx: CanvasRenderingContext2D | null = null
let family = ''
function textWidth(text: string, weight: 400 | 600): number {
  if (!ctx) {
    ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
    family = typeof document !== 'undefined' ? getComputedStyle(document.body).fontFamily : 'sans-serif'
  }
  if (!ctx) return text.length * PLATE_FONT_PX * 0.6
  ctx.font = `${weight} ${PLATE_FONT_PX}px ${family}`
  return ctx.measureText(text).width
}

export function plateLine2(c: PlateContent): string {
  return c.figure ? `${c.title} · ${c.figure}` : c.title
}

const sizeCache = new Map<string, Record<1 | 2 | 3, Size>>()
// Measured before the web font arrives, every plate is sized for the fallback
// face and its text is cut off once Inter lands. Measure again when it does.
if (typeof document !== 'undefined' && document.fonts?.ready) {
  void document.fonts.ready.then(() => { sizeCache.clear(); family = ''; ctx = null; epoch++ })
}
let epoch = 0
/** Changes when every plate needs measuring again, so the layout reruns. */
export function measureEpoch(): number { return epoch }
/** Sub-pixel rounding and hinting differ between canvas and layout; a hair spare. */
const SPARE_PX = 3
/** How big this plate is at each tier. */
export function measurePlate(c: PlateContent): Record<1 | 2 | 3, Size> {
  // The words only. It is handed the whole plate source, 3D object and all,
  // and stringifying that walked the part's scene graph every frame (and threw
  // on a door whose leaf hangs in a group of its own).
  const key = JSON.stringify([c.title, c.figure, c.fields])
  const hit = sizeCache.get(key)
  if (hit) return hit
  const frame = (w: number, lines: number): Size => ({
    w: Math.ceil(w + PLATE_PAD_X * 2 + BORDER * 2 + SPARE_PX),
    h: lines * PLATE_LINE_PX + PLATE_PAD_Y * 2 + BORDER * 2,
  })
  const t1 = frame(textWidth(c.title, 600), 1)
  const t2 = frame(textWidth(plateLine2(c), 600), 1)
  let t3 = t2
  if (c.fields && c.fields.length) {
    const lw = Math.max(...c.fields.map((f) => textWidth(f.label, 400)))
    const vw = Math.max(...c.fields.map((f) => textWidth(f.value ?? '—', 400)))
    t3 = frame(Math.max(textWidth(c.title, 600), lw + PLATE_COL_GAP + vw), 1 + c.fields.length)
  }
  const out = { 1: t1, 2: t2, 3: t3 }
  if (sizeCache.size > 500) sizeCache.clear()
  sizeCache.set(key, out)
  return out
}

