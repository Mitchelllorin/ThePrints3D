/**
 * Graphics level — the one picture-quality setting, the same four choices in
 * all three apps of the 3D Learning Family (CircuiTry3D, ThePrints3D,
 * AutoMotive3D). 31 Dec 2026, Mitchell: "upgrade the rendering, detail,
 * graphics - everywhere".
 *
 *   Auto    the default. Medium on a phone or tablet, High on a computer, Low on
 *           a phone that reports 2 GB of memory or less. Then the sharpness
 *           follows how fast this device actually draws (below).
 *   Low     exactly what the app drew before this change. The way out for an
 *           older phone.
 *   Medium  sharp (up to 2x resolution) and the studio reflections: the room
 *           of soft lights every material picks up. Before this the scene had
 *           no environment at all, so a metal had nothing to reflect: steel
 *           studs (metalness 0.95), hold-downs and anchor bolts drew close to
 *           black on their unlit faces, and lumber was flat on every side the
 *           key light missed.
 *   High    Medium plus a shadow map four times as fine on a computer (one
 *           shadow texel was about 44 mm on the ground; now about 22 mm), so
 *           the gaps between studs throw clean shadows.
 *
 * Sharpness is measured, not assumed: while frames come slower than about 23 ms
 * the resolution steps down a quarter at a time toward 1x, and climbs again
 * once they are back under about 15 ms. Same rule as CircuiTry3D's Arena.
 */

export type GraphicsLevel = 'auto' | 'low' | 'medium' | 'high'
export type GraphicsTier = Exclude<GraphicsLevel, 'auto'>

export const GRAPHICS_KEY = 'tp3d:graphics'

export const GRAPHICS_LEVELS: { id: GraphicsLevel; label: string; hint: string }[] = [
  { id: 'auto', label: 'Auto', hint: 'Picks for this device and eases off if it runs slow. The default' },
  { id: 'low', label: 'Low', hint: 'Lightest. For an older phone, or to save battery' },
  { id: 'medium', label: 'Medium', hint: 'Sharp picture and studio reflections' },
  { id: 'high', label: 'High', hint: 'Medium plus finer shadows' },
]

export const IDS = GRAPHICS_LEVELS.map((l) => l.id)

const hasWindow = typeof window !== 'undefined'
const params = hasWindow ? new URLSearchParams(window.location.search) : new URLSearchParams()

/** A touch screen (the phone path). */
export const TOUCH = hasWindow && !!window.matchMedia?.('(pointer: coarse)').matches

/**
 * `?gfx=low|medium|high` picks a level for this visit only, and `?gfxhold=1`
 * pins the resolution at the level's ceiling. Both exist so the before-and-after
 * pictures can be taken on a machine with no graphics card; nobody needs them
 * otherwise.
 */
export const GFX_HOLD = params.get('gfxhold') === '1'

const isLevel = (v: unknown): v is GraphicsLevel => typeof v === 'string' && (IDS as string[]).includes(v)

export function readSaved(): GraphicsLevel {
  const asked = params.get('gfx')
  if (isLevel(asked)) return asked
  if (!hasWindow) return 'auto'
  try {
    const v = window.localStorage.getItem(GRAPHICS_KEY)
    return isLevel(v) ? v : 'auto'
  } catch {
    return 'auto'
  }
}

/** Which of Low / Medium / High a level means on this device. */
export function resolveLevel(level: GraphicsLevel, touch = TOUCH): GraphicsTier {
  if (level !== 'auto') return level
  if (!touch) return 'high'
  const mem = hasWindow ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory : undefined
  return typeof mem === 'number' && mem <= 2 ? 'low' : 'medium'
}

export type GraphicsProfile = {
  tier: GraphicsTier
  dprMin: number
  dprMax: number
  /** The studio environment every material reflects. */
  environment: boolean
  shadowMap: number
}

/** What each level draws. `low` is exactly what the app drew before 31 Dec. */
export function graphicsProfile(level: GraphicsLevel, touch = TOUCH, panel = hasWindow ? window.devicePixelRatio || 1 : 1): GraphicsProfile {
  const tier = resolveLevel(level, touch)
  if (tier === 'low') {
    return { tier, dprMin: 1, dprMax: Math.max(1, Math.min(panel, touch ? 1.5 : 2)), environment: false, shadowMap: 2048 }
  }
  return {
    tier,
    dprMin: 1,
    dprMax: Math.max(1, Math.min(panel, 2)),
    environment: true,
    shadowMap: tier === 'high' && !touch ? 4096 : 2048,
  }
}

/**
 * The stepping rule. Feed it the average time between drawn frames (ms) and
 * the ratio now; it answers the ratio to use.
 */
export function nextPixelRatio(avgMs: number, current: number, min: number, max: number): number {
  const STEP = 0.25
  if (avgMs > 23 && current > min) return Math.max(min, +(current - STEP).toFixed(2))
  if (avgMs < 15 && current < max) return Math.min(max, +(current + STEP).toFixed(2))
  return current
}
