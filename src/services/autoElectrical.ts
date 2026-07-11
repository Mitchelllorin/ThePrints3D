/**
 * autoElectrical — the AI "sparky" pass. Reads the electrical devices the scan
 * found on the 2D print (parsedSymbols) and the walls, then AUTO-PLACES the
 * circuit: outlets at code spacing, a panel at the service entry, and branch
 * runs wiring them — all from the on-device tradeRules knowledge base. No manual
 * tracing required; the result lands in the same electricalLines the trace tool
 * writes, so the two workflows coexist and the output stays fully editable.
 *
 * PRINT-ANCHORED, CODE-COMPLETED: detected outlet/receptacle symbols are placed
 * where the print shows them; the NEC 210.52 spacing rule then FILLS any wall
 * run longer than the max spacing that the print left bare ("a master tradesman
 * knows an outlet belongs there"). Runs are sized by the code wire table.
 */
import type { ParsedWall, ParsedSymbol, TracedLine } from '../types'
import { OUTLET_MAX_SPACING_M, wireGaugeForAmps, bandForElectrical } from './tradeRules'

/** Coarse device kind from a detected symbol's label/category text. */
export type ElecKind = 'outlet' | 'switch' | 'light' | 'panel'

export function classifyElectrical(text: string): ElecKind | null {
  const t = (text || '').toLowerCase()
  if (/panel|load\s*cent|breaker/.test(t)) return 'panel'
  if (/switch|dimmer/.test(t)) return 'switch'
  if (/light|fixture|sconce|can|recess|luminaire|lamp/.test(t)) return 'light'
  if (/outlet|receptacle|duplex|gfci|plug/.test(t)) return 'outlet'
  return null
}

interface Pt { x: number; y: number }

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

/** Project point p onto segment a→b, returning the param t (0..1) and the
 *  perpendicular distance — used to snap a detected symbol onto its wall. */
function projectOnWall(p: Pt, w: ParsedWall): { t: number; perp: number } {
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1
  const len2 = dx * dx + dy * dy
  if (len2 < 1e-6) return { t: 0, perp: dist(p, { x: w.x1, y: w.y1 }) }
  let t = ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  const cx = w.x1 + t * dx, cy = w.y1 + t * dy
  return { t, perp: Math.hypot(p.x - cx, p.y - cy) }
}

const pointAt = (w: ParsedWall, t: number): Pt => ({ x: w.x1 + (w.x2 - w.x1) * t, y: w.y1 + (w.y2 - w.y1) * t })

export interface AutoElectricalResult {
  lines: TracedLine[]
  /** How many outlets came from the print vs were added by the spacing rule. */
  fromPrint: number
  filled: number
  panelFromPrint: boolean
}

export interface AutoElectricalOptions {
  scaleMmPerPx: number
  makeId: (role: string, i: number) => string
  /** Circuit amperage for the general-purpose outlet branch. */
  amps?: number
}

/**
 * Wire the plan. Outlets are gathered per wall (detected symbols snapped on +
 * code-spacing fill), connected into a branch run along each wall; a panel is
 * placed (detected, else at the longest wall's start = service side) and a home
 * run drops back to the nearest outlet.
 */
export function autoPlaceElectrical(
  walls: ParsedWall[],
  symbols: ParsedSymbol[],
  opts: AutoElectricalOptions,
): AutoElectricalResult {
  const lines: TracedLine[] = []
  if (walls.length === 0 || !(opts.scaleMmPerPx > 0)) return { lines, fromPrint: 0, filled: 0, panelFromPrint: false }

  const amps = opts.amps ?? 15
  const wire = wireGaugeForAmps(amps)
  const band = bandForElectrical('outlet') // 'in-wall'
  const size = `${amps}A`
  const spacingPx = (OUTLET_MAX_SPACING_M * 1000) / opts.scaleMmPerPx
  const minWallPx = spacingPx * 0.25 // ignore stubs shorter than this
  const snapPx = Math.max(spacingPx * 0.4, 30) // how near a symbol must be to a wall

  // Classify detected symbols once.
  const devices = symbols
    .map((s) => ({ s, kind: classifyElectrical(`${s.label} ${s.symbolId}`) }))
    .filter((d): d is { s: ParsedSymbol; kind: ElecKind } => d.kind !== null)
  const outletSyms = devices.filter((d) => d.kind === 'outlet').map((d) => ({ x: d.s.x, y: d.s.y }))
  const panelSym = devices.find((d) => d.kind === 'panel')?.s ?? null

  let fromPrint = 0
  let filled = 0
  let n = 0
  const branchLine = (a: Pt, b: Pt): TracedLine => ({
    id: opts.makeId('elec', n++), x1: a.x, y1: a.y, x2: b.x, y2: b.y,
    elementType: 'Circuit Run', size, material: wire, wireRole: 'Hot (Black)', band,
  })

  // Track outlet world-points for the home run.
  const allOutlets: Pt[] = []

  for (const w of walls) {
    const wLen = Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
    if (wLen < minWallPx) continue

    // Detected outlets that belong to THIS wall (snapped) → param positions.
    const ts: Array<{ t: number; fromPrint: boolean }> = []
    for (const o of outletSyms) {
      const { t, perp } = projectOnWall(o, w)
      if (perp <= snapPx) ts.push({ t, fromPrint: true })
    }
    const printCountOnWall = ts.length
    fromPrint += printCountOnWall

    // Code fill: ensure no gap along the wall exceeds the max spacing. Start from
    // the end points, then bisect gaps until each is <= spacing.
    ts.push({ t: 0, fromPrint: false }, { t: 1, fromPrint: false })
    ts.sort((a, b) => a.t - b.t)
    const spacingT = Math.min(1, spacingPx / wLen)
    const withFill: Array<{ t: number; fromPrint: boolean }> = [ts[0]]
    for (let i = 1; i < ts.length; i++) {
      const prev = withFill[withFill.length - 1].t
      const cur = ts[i].t
      const gap = cur - prev
      if (gap > spacingT) {
        const inserts = Math.ceil(gap / spacingT) - 1
        for (let k = 1; k <= inserts; k++) { withFill.push({ t: prev + (gap * k) / (inserts + 1), fromPrint: false }); filled++ }
      }
      withFill.push(ts[i])
    }

    // Branch run: connect consecutive outlet points along the wall.
    const pts = withFill.map((x) => pointAt(w, x.t))
    for (let i = 0; i < pts.length - 1; i++) lines.push(branchLine(pts[i], pts[i + 1]))
    allOutlets.push(...pts)
  }

  // Panel: detected symbol, else the start of the longest wall (service side).
  let panel: Pt | null = panelSym ? { x: panelSym.x, y: panelSym.y } : null
  if (!panel) {
    const longest = walls.reduce((a, b) =>
      Math.hypot(a.x2 - a.x1, a.y2 - a.y1) >= Math.hypot(b.x2 - b.x1, b.y2 - b.y1) ? a : b)
    panel = { x: longest.x1, y: longest.y1 }
  }
  // Home run: panel → nearest outlet, tagged so it reads as the feeder.
  if (allOutlets.length > 0) {
    let nearest = allOutlets[0]
    for (const p of allOutlets) if (dist(panel, p) < dist(panel, nearest)) nearest = p
    lines.push({
      id: opts.makeId('home', n++), x1: panel.x, y1: panel.y, x2: nearest.x, y2: nearest.y,
      elementType: 'Home Run', size, material: wire, wireRole: 'Hot (Black)', band,
    })
  }

  return { lines, fromPrint, filled, panelFromPrint: !!panelSym }
}
