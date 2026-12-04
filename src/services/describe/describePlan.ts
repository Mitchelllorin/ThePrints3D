/**
 * DESCRIBE IT — from what the user said to what the General still has to ask.
 *
 * `parseDescription` reads the words. This module lays them against the
 * General's steps, in the order a building goes up:
 *
 *   footprint → walls → framing → floor → roof → openings
 *
 * A step the description settled is filled and skipped. A step it did not is
 * asked, one question at a time, in that order — the same shape as
 * `buildIntake`: every question carries a suggested answer and says why it is
 * asked. Nothing here invents an answer: a suggestion is shown to the user and
 * only becomes an answer when they take it.
 *
 * Also here: the compact "Here's what I got" lines, and the conversion of a
 * finished spec into what the store builds from. Pure — no React, no store.
 */
import type { DrawnProjectSpec, FloorChoice } from '../drawnProject'
import {
  parseDescription,
  type DescribeSpec,
  type DescribedOpening,
  type FloorType,
  type OpeningKind,
  type RoofType,
  type SteelWidth,
  type WallRef,
} from './parseDescription'

const MM_PER_FT = 304.8
const MM_PER_IN = 25.4

export type StepId = 'footprint' | 'walls' | 'framing' | 'floor' | 'roof' | 'openings'

/** One line of the summary. Tapping it opens `questionFor(spec, key)`. */
export interface SummaryItem {
  /** Stable; also the question id that edits it. */
  key: string
  step: StepId
  /** Compact, plain: "Footprint 24 x 30", "2x6 @ 16", "Man door left". */
  text: string
  /** False when the General still has to ask for it. */
  filled: boolean
}

export interface DescribeOption { value: string; label: string }

export interface DescribeQuestion {
  /** Stable id — `answerQuestion` takes it back. */
  id: string
  step: StepId
  prompt: string
  because: string
  /**
   * text   — typed or said ("24 x 30", "9 ft"), read with the same parser.
   * choice — one of `options`.
   * draw   — not a value at all: the shape goes to the drawing tools.
   */
  kind: 'text' | 'choice' | 'draw'
  options?: DescribeOption[]
  /** Pre-filled; "Next" accepts it. Empty only where no honest default exists. */
  suggested: string
  /** What is in the spec now, when editing a filled item. */
  current?: string
}

// ─── Display helpers ─────────────────────────────────────────────────────────

/** 24 → "24", 24.5 → "24'6\"", metric stays metric. */
function lengthText(mm: number, metric: boolean): string {
  if (metric) return mm >= 1000 ? `${+(mm / 1000).toFixed(2)} m` : `${Math.round(mm)} mm`
  const totalIn = Math.round(mm / MM_PER_IN)
  const ft = Math.floor(totalIn / 12), inch = totalIn % 12
  return inch ? `${ft}'${inch}"` : `${ft}'`
}

function footprintText(fp: { widthMm: number; depthMm: number }, metric: boolean): string {
  if (metric) return `${lengthText(fp.widthMm, true).replace(' m', '')} x ${lengthText(fp.depthMm, true)}`
  const ft = (mm: number) => {
    const t = lengthText(mm, false)
    return t.endsWith("'") ? t.slice(0, -1) : t
  }
  return `${ft(fp.widthMm)} x ${ft(fp.depthMm)}`
}

/** "Was it said in metric?" — answers come back in the units the user used. */
function looksMetric(spec: DescribeSpec): boolean {
  const fp = spec.footprint
  const round = (v: number) => Math.abs(v / MM_PER_IN - Math.round(v / MM_PER_IN)) > 0.05
  return !!fp && (round(fp.widthMm) || round(fp.depthMm))
}

const ROOF_LABEL: Record<RoofType, string> = {
  gable: 'Gable', hip: 'Hip', shed: 'Shed roof', flat: 'Flat roof', gambrel: 'Gambrel', saltbox: 'Saltbox', truss: 'Truss',
}
const FLOOR_LABEL: Record<FloorType, string> = {
  slab: 'Slab', joists: 'Floor joists', 'i-joist': 'I-joist floor', skids: 'On skids', none: 'No floor',
}
const KIND_LABEL: Record<OpeningKind, [string, string]> = {
  overhead: ['Overhead', 'Overheads'],
  door: ['Man door', 'Man doors'],
  'double-door': ['Double door', 'Double doors'],
  slider: ['Slider', 'Sliders'],
  window: ['Window', 'Windows'],
}
const WALL_LABEL: Record<WallRef, string> = {
  front: 'front', back: 'back', left: 'left', right: 'right',
  north: 'north', south: 'south', east: 'east', west: 'west', side: 'side (which?)',
}

function openingSizeText(o: DescribedOpening): string {
  if (!o.widthMm) return ''
  const ftOrIn = (mm: number) => {
    const inches = mm / MM_PER_IN
    // Overheads and windows are called in feet, man doors in inches.
    return o.kind === 'door' || o.kind === 'double-door' ? `${Math.round(inches)}"` : `${+(inches / 12).toFixed(1)}`
  }
  return o.heightMm ? `${ftOrIn(o.widthMm)}x${ftOrIn(o.heightMm)}` : ftOrIn(o.widthMm)
}

export function openingText(o: DescribedOpening): string {
  const [one, many] = KIND_LABEL[o.kind]
  const size = openingSizeText(o)
  const n = o.count === 0 ? '? ' : o.count > 1 ? `${o.count} ` : ''
  const name = o.count > 1 || o.count === 0 ? many : one
  return [`${n}${size ? size + ' ' : ''}${name}`.trim(), o.wall ? WALL_LABEL[o.wall] : '(wall?)'].join(' ')
}

function framingText(spec: DescribeSpec): string | null {
  const at = spec.studSpacingIn ? ` @ ${spec.studSpacingIn}` : ''
  if (spec.material === 'steel') return `Steel ${spec.steelWidth ?? '(width?)'}${at}`
  if (spec.studSize) return `${spec.studSize}${at}`
  if (spec.material === 'wood') return `Wood${at}`
  if (spec.studSpacingIn) return `${spec.studSpacingIn} OC`
  return null
}

function framingComplete(spec: DescribeSpec): boolean {
  if (!spec.studSpacingIn) return false
  if (spec.material === 'steel') return !!spec.steelWidth
  return !!spec.studSize
}

function roofComplete(spec: DescribeSpec): boolean {
  if (!spec.roofType) return false
  return spec.roofType === 'flat' || spec.pitch !== undefined
}

// ─── Summary ─────────────────────────────────────────────────────────────────

/** One compact line per item, in build order. Missing steps are listed too, marked unfilled. */
export function summarize(spec: DescribeSpec): SummaryItem[] {
  const metric = looksMetric(spec)
  const items: SummaryItem[] = []
  if (spec.shape) {
    items.push({ key: 'footprint', step: 'footprint', text: `Footprint: ${spec.shape} (draw it)`, filled: false })
  } else {
    items.push({
      key: 'footprint', step: 'footprint',
      text: spec.footprint ? `Footprint ${footprintText(spec.footprint, metric)}` : 'Footprint',
      filled: !!spec.footprint,
    })
  }
  items.push({
    key: 'walls', step: 'walls',
    text: spec.wallHeightMm ? `Walls ${lengthText(spec.wallHeightMm, metric)}` : 'Wall height',
    filled: !!spec.wallHeightMm,
  })
  items.push({ key: 'framing', step: 'framing', text: framingText(spec) ?? 'Framing', filled: framingComplete(spec) })
  items.push({
    key: 'floor', step: 'floor',
    text: spec.floor ? (spec.joistSize ? `${spec.joistSize} joists` : FLOOR_LABEL[spec.floor]) : 'Floor',
    filled: !!spec.floor,
  })
  const roof = spec.roofType
    ? `${ROOF_LABEL[spec.roofType]}${spec.roofType !== 'flat' && spec.pitch !== undefined ? ` ${spec.pitch}/12` : ''}`
    : spec.pitch !== undefined ? `Roof ${spec.pitch}/12` : 'Roof'
  items.push({ key: 'roof', step: 'roof', text: roof, filled: roofComplete(spec) })
  spec.openings.forEach((o, i) => {
    items.push({ key: `opening-${i}`, step: 'openings', text: openingText(o), filled: !!o.wall && o.wall !== 'side' && o.count > 0 })
  })
  return items
}

/** "Footprint 24 x 30 · Walls 9' · 2x6 @ 16 · Gable 4/12 · Overhead front · Man door left" */
export function summaryLine(spec: DescribeSpec): string {
  return summarize(spec).filter((i) => i.filled).map((i) => i.text).join(' · ')
}

// ─── Questions ───────────────────────────────────────────────────────────────

const OUTBUILDING = /garage|shop|workshop|barn|pole barn|carport|warehouse|outbuilding/
const SHED = /shed|bunkie/

function suggestedFloor(spec: DescribeSpec): FloorType {
  const t = spec.buildingType ?? ''
  if (SHED.test(t)) return 'skids'
  if (OUTBUILDING.test(t)) return 'slab'
  if (/house|home|cabin|cottage|addition/.test(t)) return 'joists'
  return 'slab'
}

const WALL_OPTIONS: DescribeOption[] = [
  { value: 'front', label: 'Front' }, { value: 'back', label: 'Back' },
  { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' },
]

/** The question that fills — or edits — one item. */
export function questionFor(spec: DescribeSpec, key: string): DescribeQuestion | null {
  const metric = looksMetric(spec)
  if (key === 'footprint') {
    if (spec.shape) {
      return {
        id: 'footprint', step: 'footprint', kind: 'draw',
        prompt: `Draw the ${spec.shape} outline with the drawing tools.`,
        because: 'A description can only lay out a rectangle. Any other shape is drawn, then the rest of what you said is applied.',
        options: [{ value: 'draw', label: 'Draw it' }, { value: 'rect', label: "It's a rectangle" }],
        suggested: 'draw',
      }
    }
    return {
      id: 'footprint', step: 'footprint', kind: 'text',
      prompt: 'How big is it, outside to outside? Front wall first.',
      because: 'Sets the walls and the slab. For example 24 x 30, or 7.2 x 9 m.',
      suggested: '',
      current: spec.footprint ? footprintText(spec.footprint, metric) : undefined,
    }
  }
  if (key === 'walls') {
    const tall = OUTBUILDING.test(spec.buildingType ?? '')
    return {
      id: 'walls', step: 'walls', kind: 'text',
      prompt: 'How tall are the walls?',
      because: 'Sets the stud length and the sheet counts.',
      suggested: metric ? (tall ? '3 m' : '2.4 m') : (tall ? '10 ft' : '8 ft'),
      current: spec.wallHeightMm ? lengthText(spec.wallHeightMm, metric) : undefined,
    }
  }
  if (key === 'framing') {
    if (spec.material === 'steel' && !spec.steelWidth) {
      return {
        id: 'framing-steel', step: 'framing', kind: 'choice',
        prompt: 'Which steel stud?',
        because: 'The stud width sets the wall thickness.',
        options: [
          { value: '3-5/8', label: '3-5/8"' }, { value: '6', label: '6"' },
          { value: '1-5/8', label: '1-5/8"' }, { value: '8', label: '8"' },
        ],
        suggested: '3-5/8',
      }
    }
    if ((spec.studSize || spec.material === 'steel') && !spec.studSpacingIn) {
      return {
        id: 'framing-spacing', step: 'framing', kind: 'choice',
        prompt: 'Studs at 16 or 24?',
        because: 'Sets the stud count and where the sheathing breaks.',
        options: [{ value: '16', label: '16" OC' }, { value: '24', label: '24" OC' }],
        suggested: '16',
      }
    }
    if (spec.material !== 'steel' && !spec.studSize && spec.studSpacingIn) {
      return {
        id: 'framing-size', step: 'framing', kind: 'choice',
        prompt: '2x4 or 2x6 walls?',
        because: 'Sets the wall thickness and the plates.',
        options: [{ value: '2x4', label: '2x4' }, { value: '2x6', label: '2x6' }, { value: '2x8', label: '2x8' }],
        suggested: spec.buildingType && OUTBUILDING.test(spec.buildingType) ? '2x6' : '2x4',
      }
    }
    return {
      id: 'framing', step: 'framing', kind: 'choice',
      prompt: 'What are the walls framed with?',
      because: 'Sets the wall thickness, the stud count and the cut list.',
      options: [
        { value: '2x4@16', label: '2x4 @ 16' }, { value: '2x6@16', label: '2x6 @ 16' },
        { value: '2x6@24', label: '2x6 @ 24' }, { value: 'steel3-5/8@16', label: 'Steel 3-5/8 @ 16' },
      ],
      suggested: '2x6@16',
      current: framingComplete(spec) ? framingValue(spec) : undefined,
    }
  }
  if (key === 'floor') {
    return {
      id: 'floor', step: 'floor', kind: 'choice',
      prompt: "What's it sitting on?",
      because: 'The floor goes down first and the walls stand on it.',
      options: [
        { value: 'slab', label: 'Slab' }, { value: 'joists', label: 'Floor joists' },
        { value: 'i-joist', label: 'I-joists' }, { value: 'skids', label: 'Skids' }, { value: 'none', label: 'No floor' },
      ],
      suggested: suggestedFloor(spec),
      current: spec.floor,
    }
  }
  if (key === 'roof') {
    if (spec.roofType && spec.roofType !== 'flat' && spec.pitch === undefined) {
      return {
        id: 'roof-pitch', step: 'roof', kind: 'choice',
        prompt: 'What pitch?',
        because: 'Sets the rafter length and how high the ridge sits.',
        options: ['3', '4', '6', '8', '12'].map((p) => ({ value: p, label: `${p}/12` })),
        suggested: '4',
      }
    }
    return {
      id: 'roof', step: 'roof', kind: 'choice',
      prompt: 'What kind of roof?',
      because: 'Sets the rafters, the ridge and the gable ends.',
      options: [
        { value: 'gable', label: 'Gable' }, { value: 'hip', label: 'Hip' },
        { value: 'shed', label: 'Shed' }, { value: 'flat', label: 'Flat' },
      ],
      suggested: 'gable',
      current: spec.roofType,
    }
  }
  const om = /^opening-(\d+)$/.exec(key)
  if (om) {
    const i = +om[1]
    const o = spec.openings[i]
    if (!o) return null
    const [one, many] = KIND_LABEL[o.kind]
    if (o.count === 0) {
      return {
        id: `opening-count-${i}`, step: 'openings', kind: 'choice',
        prompt: `How many ${many.toLowerCase()}${o.wall && o.wall !== 'side' ? ` on the ${o.wall}` : ''}?`,
        because: 'Each one gets its own header and rough opening.',
        options: ['1', '2', '3', '4'].map((v) => ({ value: v, label: v })),
        suggested: '2',
      }
    }
    if (o.wall === 'side') {
      return {
        id: key, step: 'openings', kind: 'choice',
        prompt: `Which side does the ${one.toLowerCase()} go on?`,
        because: 'Left and right as you face the front of the building.',
        options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }],
        suggested: 'left',
      }
    }
    return {
      id: key, step: 'openings', kind: 'choice',
      prompt: `Which wall does the ${o.count > 1 ? many.toLowerCase() : one.toLowerCase()} go on?`,
      because: 'Left and right as you face the front of the building.',
      options: [...WALL_OPTIONS, { value: 'remove', label: 'Remove' }],
      suggested: 'front',
      current: o.wall ?? undefined,
    }
  }
  return null
}

function framingValue(spec: DescribeSpec): string {
  if (spec.material === 'steel') return `steel${spec.steelWidth}@${spec.studSpacingIn}`
  return `${spec.studSize}@${spec.studSpacingIn}`
}

/**
 * The General's next question, in build order — or null when every step is
 * answered and it is time to build.
 */
export function nextQuestion(spec: DescribeSpec): DescribeQuestion | null {
  for (const item of summarize(spec)) {
    if (!item.filled) return questionFor(spec, item.key)
  }
  return null
}

/** How many questions are still to come. */
export function remainingCount(spec: DescribeSpec): number {
  return summarize(spec).filter((i) => !i.filled).length
}

// ─── Answers ─────────────────────────────────────────────────────────────────

/**
 * Put an answer into the spec. Typed answers go back through the parser, so
 * "9 and a half foot" answers the wall question exactly as it would have in
 * the description.
 */
export function answerQuestion(spec: DescribeSpec, id: string, value: string): DescribeSpec {
  const next: DescribeSpec = { ...spec, openings: spec.openings.map((o) => ({ ...o })), unclear: [...spec.unclear] }
  const v = value.trim()
  switch (id) {
    case 'footprint': {
      if (v === 'rect') { delete next.shape; return next }
      if (v === 'draw') return next
      const read = parseDescription(/x|by/.test(v) ? v : `${v} x ${v}`)
      if (read.footprint) { next.footprint = read.footprint; delete next.shape }
      return next
    }
    case 'walls': {
      const bare = /^\d+(\.\d+)?$/.test(v)
      const read = parseDescription(`${v}${bare ? (+v < 10 && v.includes('.') ? ' m' : ' ft') : ''} walls`)
      if (read.wallHeightMm) next.wallHeightMm = read.wallHeightMm
      return next
    }
    case 'framing': {
      const m = /^(2x[468]|steel([\d/-]+))@(16|24)$/.exec(v)
      if (!m) return next
      if (m[2]) { next.material = 'steel'; next.steelWidth = m[2] as SteelWidth; delete next.studSize }
      else { next.material = 'wood'; next.studSize = m[1] as DescribeSpec['studSize']; delete next.steelWidth }
      next.studSpacingIn = +m[3] as 16 | 24
      return next
    }
    case 'framing-steel': next.steelWidth = v as SteelWidth; return next
    case 'framing-spacing': next.studSpacingIn = (+v === 24 ? 24 : 16); return next
    case 'framing-size': next.studSize = v as DescribeSpec['studSize']; next.material = 'wood'; return next
    case 'floor': next.floor = v as FloorType; if (v !== 'joists') delete next.joistSize; return next
    case 'roof': next.roofType = v as RoofType; return next
    case 'roof-pitch': { const p = +v; if (p > 0 && p <= 24) next.pitch = p; return next }
  }
  const cm = /^opening-count-(\d+)$/.exec(id)
  if (cm) { const n = +v; if (n > 0 && next.openings[+cm[1]]) next.openings[+cm[1]].count = n; return next }
  const om = /^opening-(\d+)$/.exec(id)
  if (om) {
    const i = +om[1]
    if (v === 'remove') next.openings.splice(i, 1)
    else if (next.openings[i]) next.openings[i].wall = v as WallRef
    return next
  }
  return next
}

// ─── To the builder ──────────────────────────────────────────────────────────

/** A sheet side. The front wall is the top of the sheet (see frameShed). */
export type SheetSide = 'top' | 'bottom' | 'left' | 'right'

/**
 * Left and right are as you stand outside FACING THE FRONT — how a builder
 * names an elevation. The front is the top of the sheet, so facing it means
 * looking down the page, and your left hand is the sheet's right side.
 * Compass walls read with north at the top of the sheet.
 */
export const SHEET_SIDE: Record<Exclude<WallRef, 'side'>, SheetSide> = {
  front: 'top', back: 'bottom', left: 'right', right: 'left',
  north: 'top', south: 'bottom', east: 'right', west: 'left',
}

export interface OpeningToPlace {
  type: 'door' | 'window'
  subtype: string
  side: SheetSide
  widthM: number
  heightM: number
  label: string
}

export interface DescribeBuild {
  drawn: DrawnProjectSpec
  config: {
    ceilingHeightM?: number
    studSpacingIn?: 16 | 24
    defaultStudSize?: '2x4' | '2x6'
    framingMaterial?: 'wood' | 'steel'
    steelWidth?: SteelWidth
  }
  /** Joist member for the floor areas, when not the drawn project's 2x10. */
  joistElement?: string
  roof?: { element: string; pitch: string }
  openings: OpeningToPlace[]
  /** The shape is not a rectangle: open the drawing tools instead of standing walls. */
  drawOutline: boolean
}

const STANDARD: Record<OpeningKind, { type: 'door' | 'window'; subtype: string; w: number; h: number }> = {
  // 9' x 7' — the single-car overhead every supplier stocks.
  overhead: { type: 'door', subtype: 'Garage', w: 9 * MM_PER_FT, h: 7 * MM_PER_FT },
  // 3068 — the catalogue's door.
  door: { type: 'door', subtype: 'Hinged Single', w: 914.4, h: 2032 },
  'double-door': { type: 'door', subtype: 'Hinged Double', w: 1828.8, h: 2032 },
  slider: { type: 'door', subtype: 'Patio Slider', w: 1828.8, h: 2032 },
  // The catalogue's window.
  window: { type: 'window', subtype: 'Single-hung', w: 1200, h: 1200 },
}

function wallTypeKey(spec: DescribeSpec): string {
  if (spec.material === 'steel') {
    return { '1-5/8': 'steel-1-5-8', '3-5/8': 'steel-3-5-8', '6': 'steel-6', '8': 'steel-8' }[spec.steelWidth ?? '3-5/8']
  }
  return `wood-${spec.studSize ?? '2x6'}`
}

const ROOF_ELEMENT: Record<RoofType, string> = {
  gable: 'Gable', hip: 'Hip', shed: 'Shed', flat: 'Flat', gambrel: 'Gambrel', saltbox: 'Saltbox', truss: 'Truss',
}

function titleCase(s: string): string {
  return s.replace(/\b\w/g, (c) => c.toUpperCase())
}

/**
 * What the store builds from. Only called once every question is answered (or
 * deliberately skipped), so anything still missing here is left for the
 * General to raise after the build, exactly as on a drawn project.
 */
export function toBuild(spec: DescribeSpec): DescribeBuild {
  const FT = MM_PER_FT
  const fp = spec.footprint ?? { widthMm: 24 * FT, depthMm: 30 * FT }
  const drawOutline = !!spec.shape || !spec.footprint
  const floorMap: Record<FloorType, FloorChoice> = { slab: 'slab', joists: 'joists', 'i-joist': 'joists', skids: 'skids', none: 'none' }
  const name = spec.buildingType
    ? `${titleCase(spec.buildingType)} ${spec.footprint ? footprintText(spec.footprint, looksMetric(spec)) : ''}`.trim()
    : 'New project'

  const drawn: DrawnProjectSpec = drawOutline
    ? {
        widthMm: fp.widthMm, depthMm: fp.depthMm, wallTypeKey: wallTypeKey(spec), floor: 'none', name,
        page: { originMm: { x: 0, y: 0 }, wMm: fp.widthMm, dMm: fp.depthMm }, blank: true,
      }
    : { widthMm: fp.widthMm, depthMm: fp.depthMm, wallTypeKey: wallTypeKey(spec), floor: spec.floor ? floorMap[spec.floor] : 'none', name }

  const config: DescribeBuild['config'] = {}
  if (spec.wallHeightMm) config.ceilingHeightM = spec.wallHeightMm / 1000
  if (spec.studSpacingIn) config.studSpacingIn = spec.studSpacingIn
  if (spec.material) config.framingMaterial = spec.material
  if (spec.studSize === '2x4' || spec.studSize === '2x6') config.defaultStudSize = spec.studSize
  if (spec.steelWidth) config.steelWidth = spec.steelWidth

  const joistElement = spec.floor === 'i-joist' ? 'I-Joist'
    : spec.floor === 'joists' && spec.joistSize && spec.joistSize !== '2x10' ? spec.joistSize
      : undefined

  const roof = spec.roofType
    ? { element: ROOF_ELEMENT[spec.roofType], pitch: `${spec.roofType === 'flat' ? 0 : spec.pitch ?? 4}:12` }
    : undefined

  const openings: OpeningToPlace[] = []
  if (!drawOutline) {
    for (const o of spec.openings) {
      if (!o.wall || o.wall === 'side' || o.count <= 0) continue
      const std = STANDARD[o.kind]
      for (let k = 0; k < o.count; k++) {
        openings.push({
          type: std.type, subtype: std.subtype, side: SHEET_SIDE[o.wall],
          widthM: (o.widthMm ?? std.w) / 1000, heightM: (o.heightMm ?? std.h) / 1000,
          label: KIND_LABEL[o.kind][0],
        })
      }
    }
  }
  return { drawn, config, joistElement, roof, openings, drawOutline }
}

/**
 * Where each opening sits along its wall: centres, in metres from the wall's
 * start, evenly spaced with equal gaps. An opening that will not fit with a
 * 100 mm gap either side is left out and returned in `unplaced`, so the
 * General can say so instead of stacking doors on top of each other.
 */
export function spaceAlongWall(wallLenM: number, widthsM: number[]): { centres: number[]; unplaced: number[] } {
  const MIN_GAP = 0.1
  const kept = widthsM.map((_, i) => i)
  const fits = (idx: number[]) => wallLenM - idx.reduce((a, i) => a + widthsM[i], 0) >= MIN_GAP * (idx.length + 1)
  const unplaced: number[] = []
  while (kept.length && !fits(kept)) unplaced.unshift(kept.pop()!)
  const gap = (wallLenM - kept.reduce((a, i) => a + widthsM[i], 0)) / (kept.length + 1)
  const centres: number[] = new Array(widthsM.length).fill(NaN)
  let x = 0
  for (const i of kept) { x += gap; centres[i] = x + widthsM[i] / 2; x += widthsM[i] }
  return { centres, unplaced }
}

export type { DescribeSpec, DescribedOpening, WallRef } from './parseDescription'
