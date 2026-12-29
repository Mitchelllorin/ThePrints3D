/**
 * THE MEP STANDARD — one workflow, three trades.
 *
 * Every trade roughs in the same way, and the app now asks the same three
 * questions of each, in the order the trade answers them on site:
 *
 *   ① WHAT IT SERVES     the things at the end of the line
 *   ② WHERE IT COMES FROM the one thing everything runs back to
 *   ③ RUN IT             the wire, the pipe, the duct between them
 *
 *              ①                        ②                      ③
 *   Electrical outlets, switches, lights the panel              wire, by circuit
 *              + 240 V appliances (range, dryer, water heater)
 *   Plumbing   toilet, sinks, tub, …    stack + water heater    drain and supply
 *   HVAC       supply registers, return the furnace             ducts
 *
 * Each step has a "do it for me" (here) and a by-hand path (the tray and the
 * tracer, unchanged). Everything below is PURE and in the drawing's pixel
 * space — the same space walls, placed objects and traced runs already live
 * in — so the store only has to turn the answers into objects and lines.
 */
import type { ParsedWall, PlacedObject, TracedLine } from '../types'
import { routeAlongWalls } from './autoRouteTrades'
import { centroid, inwardNormal, facingInward } from './autoPlaceTrades'
import { PLUMBING_FIXTURES, dedicatedCircuit240, cableFor } from './tradeRules'
import { deviceMountHeightM } from '../data/objectCatalog'

export type Trade = 'electrical' | 'plumbing' | 'hvac'
export const TRADES: Trade[] = ['electrical', 'plumbing', 'hvac']

export interface TradeSpec {
  label: string
  serves: { label: string; types: string[]; hint: string }
  /** Every type here must be present for step ② to be done. */
  source: { label: string; types: string[]; hint: string }
  run: { label: string; hint: string }
}

export const TRADE_SPECS: Record<Trade, TradeSpec> = {
  electrical: {
    label: 'Electrical',
    serves: {
      label: 'Devices',
      // The appliances are here because they are wired work, not furniture: a
      // range and a dryer each need a home run of their own (see DEDICATED_240V
      // in tradeRules), and leaving them out of this list meant no circuit was
      // ever drawn to them at all.
      types: ['duplex-outlet', 'gfci-outlet', 'switch', 'ceiling-light', 'recessed-light', 'exhaust-fan', 'stove', 'dryer', 'stacked-washer-dryer', 'water-heater'],
      hint: 'Outlets, switches, lights and the 240 V appliances',
    },
    source: { label: 'Panel', types: ['panel-box'], hint: 'Where every circuit starts' },
    run: { label: 'Wire', hint: 'Home runs through the ceiling, circuits through the studs' },
  },
  plumbing: {
    label: 'Plumbing',
    serves: {
      label: 'Fixtures',
      types: ['toilet', 'kitchen-sink', 'bathroom-sink', 'bathtub', 'shower', 'washer', 'stacked-washer-dryer', 'dishwasher'],
      hint: 'Toilet, sinks, tub, shower, washer',
    },
    source: { label: 'Stack', types: ['drain-stack', 'water-heater'], hint: 'Where it drains, and where the water comes in and is heated' },
    run: { label: 'Pipe', hint: 'Drains sloped to the stack, hot and cold to each fixture' },
  },
  hvac: {
    label: 'HVAC',
    serves: { label: 'Registers', types: ['supply-register', 'return-grille'], hint: 'A supply under each window, one return' },
    source: { label: 'Furnace', types: ['furnace'], hint: 'Where the air comes from' },
    run: { label: 'Ducts', hint: 'A trunk in the joists, a branch up to each register' },
  },
}

/** Which trade's runs a TracedLine list holds — the store keeps them apart. */
export const TRADE_LINES: Record<Trade, 'electricalLines' | 'plumbingLines' | 'hvacLines'> = {
  electrical: 'electricalLines',
  plumbing: 'plumbingLines',
  hvac: 'hvacLines',
}

export interface StepStatus {
  serves: number
  /** The source types still missing (empty = step done). */
  sourceMissing: string[]
  runs: number
}

const onLevel = <T extends { level?: number }>(xs: readonly T[], level: number) => xs.filter((x) => (x.level ?? 0) === level)

export function stepStatus(
  trade: Trade,
  objects: readonly PlacedObject[],
  lines: readonly TracedLine[],
  level: number,
): StepStatus {
  const spec = TRADE_SPECS[trade]
  const here = onLevel(objects, level)
  // A 240 V appliance is wired, but it is not what makes the electrical layout
  // done: a water heater placed for the plumbing used to tick Electrical's
  // first step, so "Place them for me" was skipped and the house got no
  // receptacles or lights at all. Only the general devices count.
  const counts = (o: PlacedObject) => spec.serves.types.includes(o.type) && !(trade === 'electrical' && dedicatedCircuit240(o.type))
  return {
    serves: here.filter(counts).length,
    sourceMissing: spec.source.types.filter((t) => !here.some((o) => o.type === t)),
    runs: onLevel(lines, level).length,
  }
}

/**
 * WHAT A RUN WAS LAID FROM, AS ONE STRING.
 *
 * A run is two fixed points on the print; nothing that moves a wall or a
 * fixture touches it. So "Run it for me" keeps this key, and the bar compares
 * it with the plan as it is now: when a wall on that storey, or a part the
 * trade serves or runs from, has moved, been added or gone, the two differ and
 * the bar says to run it again. Rounded to the pixel so a no-op write does not
 * read as a move.
 */
export function runInputsKey(
  trade: Trade,
  walls: readonly ParsedWall[],
  objects: readonly PlacedObject[],
  level: number,
): string {
  const spec = TRADE_SPECS[trade]
  const types = new Set([...spec.serves.types, ...spec.source.types])
  const r = (v: number | undefined) => (v == null ? '' : Math.round(v))
  const ws = onLevel(walls, level).map((w) => `${r(w.x1)},${r(w.y1)},${r(w.x2)},${r(w.y2)}`).sort()
  const os = onLevel(objects, level).filter((o) => types.has(o.type)).map((o) => `${o.type}@${r(o.pxX)},${r(o.pxY)}`).sort()
  return `${ws.join(';')}|${os.join(';')}`
}

/** An object to place, in pixel space — the store maps it to the world. */
export interface PlannedObject {
  type: string
  pxX: number
  pxY: number
  rotationY: number
  label: string
  level: number
}

/** A point on the inside face of a wall, `t` of the way along it. */
function onFace(w: ParsedWall, t: number, mid: { x: number; y: number }, inset = 0) {
  const { nx, ny } = inwardNormal(w, mid)
  const off = (w.thickness ?? 0) / 2 + inset
  return {
    pxX: w.x1 + (w.x2 - w.x1) * t + nx * off,
    pxY: w.y1 + (w.y2 - w.y1) * t + ny * off,
    rotationY: facingInward(w, mid),
  }
}

/** The wall nearest a point, and where along it the point falls. */
function nearestWall(walls: readonly ParsedWall[], x: number, y: number) {
  let best: { w: ParsedWall; t: number; d: number } | null = null
  for (const w of walls) {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1
    const len2 = dx * dx + dy * dy
    if (len2 === 0) continue
    const t = Math.max(0, Math.min(1, ((x - w.x1) * dx + (y - w.y1) * dy) / len2))
    const d = Math.hypot(x - (w.x1 + t * dx), y - (w.y1 + t * dy))
    if (!best || d < best.d) best = { w, t, d }
  }
  return best
}

const longest = (walls: readonly ParsedWall[]) =>
  walls.reduce((a, b) => (Math.hypot(b.x2 - b.x1, b.y2 - b.y1) > Math.hypot(a.x2 - a.x1, a.y2 - a.y1) ? b : a))

/**
 * ② Where it comes from — a sensible first spot for the source:
 *   panel    middle of the longest wall (an outside wall, on most plans);
 *   stack    in the wall nearest the middle of the wet fixtures, the wet wall;
 *            the water heater a step along the same wall;
 *   furnace  in the wall nearest the middle of the building — short runs out.
 * Only what is missing is planned; a source already placed is left alone.
 */
export function planSource(
  trade: Trade,
  walls: readonly ParsedWall[],
  objects: readonly PlacedObject[],
  level: number,
  mPerPx: number,
): PlannedObject[] {
  const ws = onLevel(walls, level)
  if (ws.length === 0) return []
  const mid = centroid(ws)
  const missing = stepStatus(trade, objects, [], level).sourceMissing
  if (missing.length === 0) return []
  const out: PlannedObject[] = []
  const put = (type: string, w: ParsedWall, t: number, label: string) =>
    out.push({ type, ...onFace(w, t, mid), label, level })
  // A clear spot on the wall: the panel, the furnace and the water heater each
  // want a stretch of wall of their own, and the first try for the panel and
  // the furnace is often the same middle of the same wall. Steps along it, a
  // little further each way, until nothing else is within a metre.
  const taken = onLevel(objects, level).filter((o) => o.pxX != null).map((o) => ({ x: o.pxX as number, y: o.pxY as number }))
  const clear = (w: ParsedWall, t: number) => {
    const lenPx = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1
    const step = (0.6 / mPerPx) / lenPx
    for (let k = 0; k <= 12; k++) {
      const tt = t + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step
      if (tt < 0.05 || tt > 0.95) continue
      const p = onFace(w, tt, mid)
      if ([...taken, ...out.map((o) => ({ x: o.pxX, y: o.pxY }))].every((q) => Math.hypot(q.x - p.pxX, q.y - p.pxY) * mPerPx >= 1)) return tt
    }
    return t
  }

  if (trade === 'electrical') {
    const w = longest(ws)
    put('panel-box', w, clear(w, 0.5), 'Panel')
    return out
  }
  if (trade === 'hvac') {
    const n = nearestWall(ws, mid.x, mid.y)
    if (n) put('furnace', n.w, clear(n.w, n.t), 'Furnace')
    return out
  }
  // Plumbing: the wet wall is where the fixtures are; the middle of the
  // building when there are none yet.
  const wet = onLevel(objects, level).filter((o) => TRADE_SPECS.plumbing.serves.types.includes(o.type) && o.pxX != null)
  const at = wet.length
    ? { x: wet.reduce((s, o) => s + (o.pxX as number), 0) / wet.length, y: wet.reduce((s, o) => s + (o.pxY as number), 0) / wet.length }
    : mid
  const n = nearestWall(ws, at.x, at.y)
  if (!n) return out
  const lenPx = Math.hypot(n.w.x2 - n.w.x1, n.w.y2 - n.w.y1) || 1
  // The heater sits about a metre and a half along the wall from the stack.
  const step = Math.min(0.45, (1.5 / mPerPx) / lenPx)
  if (missing.includes('drain-stack')) put('drain-stack', n.w, n.t, 'Drain stack')
  if (missing.includes('water-heater')) put('water-heater', n.w, n.t + step <= 1 ? n.t + step : n.t - step, 'Water heater')
  return out
}

/**
 * ① What it serves, for HVAC: a supply register under every window — the cold
 * glass is where the heat is lost — and one return in the wall nearest the
 * middle. (Electrical's ① is autoPlaceOutlets; plumbing's fixtures come from
 * the plan, so it has no "for me".)
 */
export function planRegisters(
  walls: readonly ParsedWall[],
  objects: readonly PlacedObject[],
  level: number,
): PlannedObject[] {
  const ws = onLevel(walls, level)
  if (ws.length === 0) return []
  const mid = centroid(ws)
  const here = onLevel(objects, level)
  const out: PlannedObject[] = []
  for (const win of here.filter((o) => o.type === 'window' && o.pxX != null)) {
    const n = nearestWall(ws, win.pxX as number, win.pxY as number)
    if (n) out.push({ type: 'supply-register', ...onFace(n.w, n.t, mid, 6), label: 'Supply register', level })
  }
  // No windows yet: one supply per outside-ish (longest four) wall, off to
  // one side of anything already on that wall (a furnace or a panel at its
  // middle), not on top of it.
  if (out.length === 0) {
    const kit = here.filter((o) => o.pxX != null && ['furnace', 'panel-box', 'water-heater', 'drain-stack'].includes(o.type))
    for (const w of [...ws].sort((a, b) => Math.hypot(b.x2 - b.x1, b.y2 - b.y1) - Math.hypot(a.x2 - a.x1, a.y2 - a.y1)).slice(0, 4)) {
      const lenPx = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1
      const t = [0.5, 0.3, 0.7, 0.15, 0.85].find((tt) => {
        const p = onFace(w, tt, mid, 6)
        return kit.every((o) => Math.hypot((o.pxX as number) - p.pxX, (o.pxY as number) - p.pxY) > lenPx * 0.1)
      }) ?? 0.5
      out.push({ type: 'supply-register', ...onFace(w, t, mid, 6), label: 'Supply register', level })
    }
  }
  if (!here.some((o) => o.type === 'return-grille')) {
    const n = nearestWall(ws, mid.x, mid.y)
    if (n) out.push({ type: 'return-grille', ...onFace(n.w, Math.min(1, n.t + 0.2), mid), label: 'Return', level })
  }
  return out
}

/** A run to add, minus the id the store gives it. */
export type PlannedLine = Omit<TracedLine, 'id'>

const seg = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  ({ x1: Math.round(a.x), y1: Math.round(a.y), x2: Math.round(b.x), y2: Math.round(b.y) })

/**
 * Circuits are split at this many devices. The Canadian Electrical Code allows
 * up to 12 outlets on one branch circuit (Rule 8-304); eight keeps a margin.
 */
export const DEVICES_PER_CIRCUIT = 8

/**
 * DRAIN SLOPE AND TRAP ARMS — National Plumbing Code of Canada 2020, which the
 * BC Plumbing Code is built on (BC plumbing apprenticeship text, read 28 Dec):
 *  • a drain 3" or smaller falls at least 1 in 50 (1/4" per foot); a 4"
 *    building drain may fall 1 in 100 (1/8" per foot)            Table 2.4.10.6.-C
 *  • the longest trap arm before the fixture needs its own vent
 *    (1-1/4" 1.5 m, 1-1/2" 1.8 m, 2" 2.4 m, 3" 3.6 m)              Table 2.5.6.3
 *  • a vent ends at least 150 mm above the roof
 */
export const DRAIN_SLOPE = 1 / 50
const TRAP_ARM_MAX_M: Record<string, number> = { '1-1/4"': 1.5, '1-1/2"': 1.8, '2"': 2.4, '3"': 3.6 }
const VENT_ABOVE_ROOF_M = 0.15

/** Absolute heights (m above the floor) the runs are drawn at, by band. Kept
 *  in step with TradeLayersRenderer's BAND_Y. */
export const RUN_BAND_Y = { 'under-floor': -0.15, 'in-wall': 1.2, ceiling: 2.5 } as const

/** Options for running a storey. All optional; tests leave them out. */
export interface RunOptions {
  /** Metres per drawing pixel. 23.5 mm, the model's own fallback, if unknown. */
  mPerPx?: number
  /** Which way the main line runs: 0 along the building's long side, 1 across. "Another route" flips it. */
  variant?: number
  /** Ceiling height, metres. */
  ceilingM?: number
}

type Pt = { x: number; y: number }
type Axis = 'x' | 'y'

/** The building's long direction, from its walls' extent. */
function longAxis(walls: readonly ParsedWall[]): Axis {
  const xs = walls.flatMap((w) => [w.x1, w.x2])
  const ys = walls.flatMap((w) => [w.y1, w.y2])
  return Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys) ? 'x' : 'y'
}
const along = (p: Pt, a: Axis) => (a === 'x' ? p.x : p.y)
const across = (p: Pt, a: Axis) => (a === 'x' ? p.y : p.x)
const at = (alongV: number, acrossV: number, a: Axis): Pt => (a === 'x' ? { x: alongV, y: acrossV } : { x: acrossV, y: alongV })

/**
 * ONE SHAPE FOR EVERY TRADE: A MAIN LINE AND BRANCHES, SQUARE TO THE WALLS.
 *
 * Revit's Generate Layout calls it main and branch; on site it is the building
 * drain and its branches, the duct trunk and its take-offs, the home run and
 * its circuit. A main runs along one axis on the line `mainAcross`; each thing
 * served gets a branch at right angles to it. Nothing crosses a room on a
 * diagonal any more.
 *
 * Returns the main cut at every tee (so each piece can take its own size and
 * fall), the branches, and for each terminal the main distance from the source
 * to its tee. All pure, in pixel space.
 */
function comb(source: Pt, terminals: Pt[], a: Axis, mainAcross: number) {
  const start = at(along(source, a), mainAcross, a)
  const tees = terminals.map((t) => along(t, a))
  const stops = [...new Set([along(start, a), ...tees])].sort((p, q) => p - q)
  const main: Array<{ from: Pt; to: Pt; far: number }> = []
  // Pieces run from the source outward, both ways, so "far" (the distance of
  // the piece's outer end from the source) is what a drain's fall grows with.
  const s0 = along(start, a)
  for (let i = 0; i + 1 < stops.length; i++) {
    const lo = stops[i], hi = stops[i + 1]
    if (hi - lo < 1) continue
    const outward = hi <= s0 ? [hi, lo] : [lo, hi]
    main.push({ from: at(outward[0], mainAcross, a), to: at(outward[1], mainAcross, a), far: Math.abs(outward[1] - s0) })
  }
  const branches = terminals.map((t, i) => ({ tee: at(tees[i], mainAcross, a), end: t, mainDist: Math.abs(tees[i] - s0) }))
  // The source's own leg onto the main, when it is not on the main line.
  const lead = Math.abs(across(source, a) - mainAcross) > 0.5 ? { from: source, to: start } : null
  return { main, branches, lead }
}

/** Two straight legs from a to b, square to the axes. */
function elbow(a: Pt, b: Pt, firstAxis: Axis): [Pt, Pt][] {
  const corner = firstAxis === 'x' ? { x: b.x, y: a.y } : { x: a.x, y: b.y }
  const out: [Pt, Pt][] = []
  if (Math.hypot(corner.x - a.x, corner.y - a.y) > 0.5) out.push([a, corner])
  if (Math.hypot(b.x - corner.x, b.y - corner.y) > 0.5) out.push([corner, b])
  if (out.length === 0) out.push([a, b])
  return out
}

/** Where a fixture's drain and supply come up, from tradeRules. */
function fixtureRule(type: string) {
  return PLUMBING_FIXTURES[type === 'bathroom-sink' ? 'sink' : type === 'bathtub' ? 'tub' : type]
}
const drainSize = (inches: number) => (inches === 1.5 ? '1-1/2"' : inches === 1.25 ? '1-1/4"' : `${inches}"`)

/** The height a 240 V appliance's cable comes out of the wall. */
function applianceHookupM(type: string): number {
  // A range receptacle no higher than 130 mm off the floor (Calgary's homeowner
  // wiring guide, on the CEC); the rest at a plain 600 mm.
  if (type === 'stove') return 0.13
  if (type === 'water-heater') return 1.2
  return 0.6
}

/**
 * ③ Run it. Returns the runs to add for this storey, from the source out to
 * everything it serves. Empty when there is no source yet or nothing to serve
 * — the bar says which.
 */
export function planRuns(
  trade: Trade,
  walls: readonly ParsedWall[],
  objects: readonly PlacedObject[],
  level: number,
  opts: RunOptions = {},
): PlannedLine[] {
  const ws = onLevel(walls, level) as ParsedWall[]
  const here = onLevel(objects, level).filter((o) => o.pxX != null && o.pxY != null)
  const spec = TRADE_SPECS[trade]
  const pt = (o: PlacedObject): Pt => ({ x: o.pxX as number, y: o.pxY as number })
  const served = here.filter((o) => spec.serves.types.includes(o.type))
  const base = { level, material: '', size: '' }
  if (served.length === 0 || ws.length === 0) return []
  const mPerPx = opts.mPerPx ?? 0.0235
  const ceilingM = opts.ceilingM ?? 2.44
  const long = longAxis(ws)
  const a: Axis = (opts.variant ?? 0) % 2 === 0 ? long : (long === 'x' ? 'y' : 'x')
  const b: Axis = a === 'x' ? 'y' : 'x'
  const lenM = (p: Pt, q: Pt) => Math.hypot(q.x - p.x, q.y - p.y) * mPerPx

  if (trade === 'electrical') {
    const panel = here.find((o) => o.type === 'panel-box')
    if (!panel) return []
    const P = pt(panel)
    const panelM = deviceMountHeightM('panel-box') ?? 1.4
    const out: PlannedLine[] = []
    // A home run: up out of the panel into the ceiling, across the joists
    // square to the walls, and down the wall to the box. No more wires flying
    // diagonally across the room at waist height.
    const homeRun = (to: Pt, toM: number, extra: Partial<PlannedLine> & { elementType: string }) => {
      const legs = elbow(P, to, a)
      legs.forEach(([p, q], i) => out.push({
        ...base, ...seg(p, q), band: 'ceiling', ...extra,
        ...(i === 0 ? { h1M: panelM } : {}),
        ...(i === legs.length - 1 ? { h2M: toM } : {}),
      }))
    }
    // 240 V APPLIANCES FIRST, ONE CIRCUIT EACH. A range, a dryer and a water
    // heater are two-pole loads and cannot share a general-purpose branch, so
    // each gets its own home run, sized by the appliance and pulled in the
    // cable that matches it (8/3 for a 40 A range, 10/3 for a dryer).
    for (const d of served) {
      const c = dedicatedCircuit240(d.type)
      if (!c) continue
      homeRun(pt(d), applianceHookupM(d.type), { elementType: 'Dedicated Circuit', size: `${c.amps}A`, material: cableFor(c.amps, c.conductors) })
    }
    const general = served.filter((o) => !dedicatedCircuit240(o.type))
    if (general.length === 0) return out
    const heightOf = (o: PlacedObject) => deviceMountHeightM(o.type, ceilingM) ?? 0.35
    const byDist = [...general].sort((p, q) => lenM(P, pt(p)) - lenM(P, pt(q)))
    // Cable through the studs runs a little above the boxes.
    const studRunM = 0.6
    for (let i = 0; i < byDist.length; i += DEVICES_PER_CIRCUIT) {
      const group = byDist.slice(i, i + DEVICES_PER_CIRCUIT)
      const wire = { ...base, size: '15A', material: '14/2 NMD90' }
      // Where each device's box sits on its wall, so a run ending there drops
      // to the box at its own height.
      const boxAt = (x: number, y: number): number | undefined => {
        let best: { d: number; h: number } | undefined
        for (const o of group) {
          const n = nearestWall(ws, o.pxX!, o.pxY!)
          if (!n) continue
          const px = n.w.x1 + (n.w.x2 - n.w.x1) * n.t, py = n.w.y1 + (n.w.y2 - n.w.y1) * n.t
          const d = Math.hypot(px - x, py - y)
          if (d < 3 && (!best || d < best.d)) best = { d, h: heightOf(o) }
        }
        return best?.h
      }
      const hops = routeAlongWalls(group.map((o) => ({ type: o.type, pxX: o.pxX!, pxY: o.pxY! })), ws, { startNear: { pxX: P.x, pxY: P.y } })
      const firstPt = hops[0] ? { x: hops[0].x1, y: hops[0].y1 } : (() => {
        const n = nearestWall(ws, group[0].pxX!, group[0].pxY!)
        return n ? { x: n.w.x1 + (n.w.x2 - n.w.x1) * n.t, y: n.w.y1 + (n.w.y2 - n.w.y1) * n.t } : pt(group[0])
      })()
      homeRun(firstPt, boxAt(firstPt.x, firstPt.y) ?? heightOf(group[0]), { ...wire, elementType: 'Home Run' })
      for (const h of hops) {
        const h1 = boxAt(h.x1, h.y1), h2 = boxAt(h.x2, h.y2)
        const p1 = { x: h.x1, y: h.y1 }, p2 = { x: h.x2, y: h.y2 }
        // Onto the next wall the cable goes round the corner, along the wall
        // it is in first, not straight across the room.
        const w1 = h.corner ? nearestWall(ws, p1.x, p1.y)?.w : undefined
        const w2 = h.corner ? nearestWall(ws, p2.x, p2.y)?.w : undefined
        // Walls that meet at a corner: round the corner in the studs. Walls
        // that do not (across a room): up into the ceiling and over, the way a
        // cable crosses a room, never through the middle of the floor.
        const meet = (u: ParsedWall, v: ParsedWall) => [[u.x1, u.y1], [u.x2, u.y2]].some(([x, y]) => [[v.x1, v.y1], [v.x2, v.y2]].some(([X, Y]) => Math.hypot(X - x, Y - y) < 2))
        const overhead = !!(w1 && w2 && w1 !== w2 && !meet(w1, w2))
        const legs: [Pt, Pt][] = w1 ? elbow(p1, p2, Math.abs(w1.x2 - w1.x1) >= Math.abs(w1.y2 - w1.y1) ? 'x' : 'y') : [[p1, p2]]
        legs.forEach(([p, q], k) => out.push({
          ...wire, ...seg(p, q), elementType: 'Circuit Run',
          ...(overhead ? { band: 'ceiling' as const } : { band: 'in-wall' as const, y1OffM: studRunM - RUN_BAND_Y['in-wall'], y2OffM: studRunM - RUN_BAND_Y['in-wall'] }),
          ...(k === 0 && h1 != null ? { h1M: h1 } : {}), ...(k === legs.length - 1 && h2 != null ? { h2M: h2 } : {}),
        }))
      }
    }
    return out
  }

  if (trade === 'plumbing') {
    const stack = here.find((o) => o.type === 'drain-stack')
    const heater = here.find((o) => o.type === 'water-heater')
    if (!stack || !heater) return []
    const S = pt(stack), H = pt(heater)
    const out: PlannedLine[] = []
    // DRAINS: a building drain under the floor along the main axis through
    // the stack, a branch square off it to each fixture, everything falling
    // toward the stack at 1/4" per foot. The upstream ends sit just under the
    // floor; the stack end is the lowest.
    const fixtures = served.map((f) => ({ f, rule: fixtureRule(f.type) }))
    const c = comb(S, fixtures.map((x) => pt(x.f)), a, across(S, a))
    const reach = (i: number) => (c.branches[i].mainDist + Math.hypot(c.branches[i].end.x - c.branches[i].tee.x, c.branches[i].end.y - c.branches[i].tee.y)) * mPerPx
    const maxRun = Math.max(0, ...fixtures.map((_, i) => reach(i)))
    const fallAt = (distM: number) => -maxRun * DRAIN_SLOPE + distM * DRAIN_SLOPE
    const mainInches = Math.max(3, ...fixtures.map((x) => x.rule?.drainIn ?? 1.5))
    for (const m of c.main) {
      const nearM = (m.far * mPerPx) - lenM(m.from, m.to)
      out.push({
        ...base, ...seg(m.from, m.to), elementType: 'Building Drain', size: drainSize(mainInches), material: 'ABS', band: 'under-floor',
        y1OffM: fallAt(Math.max(0, nearM)), y2OffM: fallAt(m.far * mPerPx), slope: '1/4" per ft',
      })
    }
    fixtures.forEach(({ f, rule }, i) => {
      const br = c.branches[i]
      const inches = rule?.drainIn ?? 1.5
      const teeM = br.mainDist * mPerPx
      out.push({
        ...base, ...seg(br.tee, br.end), elementType: 'Drain Line', size: drainSize(inches), material: 'ABS', band: 'under-floor',
        y1OffM: fallAt(teeM), y2OffM: fallAt(reach(i)), h2M: rule?.drainM ?? 0, slope: '1/4" per ft',
      })
      // A fixture farther from the stack than its trap arm may run needs its
      // own vent: up the wall behind it and over in the ceiling to the stack.
      if (reach(i) > (TRAP_ARM_MAX_M[drainSize(inches)] ?? 1.8)) {
        for (const [p, q] of elbow(pt(f), S, b)) out.push({ ...base, ...seg(p, q), elementType: 'Vent Line', size: '1-1/2"', material: 'ABS', band: 'ceiling' })
      }
    })
    // The stack's own vent, up through the roof to 150 mm above it.
    out.push({ ...base, ...seg(S, S), elementType: 'Vent Stack', size: '3"', material: 'ABS', band: 'ceiling', h2M: ceilingM + 0.9 + VENT_ABOVE_ROOF_M })
    // SUPPLY: hot and cold together from the water heater, where the water
    // service comes in, the same main-and-branch shape, a hand above the
    // drains, up into the wall at each fixture's supply height.
    const sc = comb(H, served.map(pt), a, across(H, a))
    const above = 0.08
    const supply = { ...base, elementType: 'Supply Line', material: 'PEX', band: 'under-floor' as const, y1OffM: above, y2OffM: above }
    // Out of the heater: up from its connections and down under the floor.
    if (sc.lead) out.push({ ...supply, ...seg(sc.lead.from, sc.lead.to), size: '3/4"', h1M: 0.3 })
    const onMain = (p: Pt) => Math.hypot(p.x - H.x, p.y - H.y) < 0.5
    for (const m of sc.main) out.push({ ...supply, ...seg(m.from, m.to), size: '3/4"', ...(!sc.lead && onMain(m.from) ? { h1M: 0.3 } : {}) })
    served.forEach((f, i) => {
      const br = sc.branches[i]
      out.push({ ...supply, ...seg(br.tee, br.end), size: '1/2"', h2M: fixtureRule(f.type)?.supplyM ?? 0.5 })
    })
    return out
  }

  // HVAC: a supply trunk down the middle of the building in the joist space,
  // a 6" branch square off it to each floor register, and the return back to
  // the furnace the same way.
  const furnace = here.find((o) => o.type === 'furnace')
  if (!furnace) return []
  const F = pt(furnace)
  const mid = centroid(ws)
  const supplies = served.filter((r) => r.type !== 'return-grille')
  const returns = served.filter((r) => r.type === 'return-grille')
  const duct = { ...base, band: 'under-floor' as const, y1OffM: -0.12, y2OffM: -0.12 }
  const out: PlannedLine[] = []
  if (supplies.length) {
    const c = comb(F, supplies.map(pt), a, across(mid, a))
    if (c.lead) out.push({ ...duct, ...seg(c.lead.from, c.lead.to), elementType: 'Supply Trunk', size: '14"', material: 'Sheet Metal', h1M: 0.6 })
    for (const m of c.main) out.push({ ...duct, ...seg(m.from, m.to), elementType: 'Supply Trunk', size: '14"', material: 'Sheet Metal' })
    for (const br of c.branches) out.push({ ...duct, ...seg(br.tee, br.end), elementType: 'Branch / Flex', size: '6"', material: 'Flex', h2M: 0 })
  }
  for (const r of returns) {
    const legs = elbow(pt(r), F, a)
    legs.forEach(([p, q], i) => out.push({
      ...duct, ...seg(p, q), elementType: 'Return Duct', size: '12"', material: 'Sheet Metal',
      ...(i === 0 ? { h1M: deviceMountHeightM('return-grille') ?? 0.3 } : {}),
      ...(i === legs.length - 1 ? { h2M: 0.6 } : {}),
    }))
  }
  return out
}
