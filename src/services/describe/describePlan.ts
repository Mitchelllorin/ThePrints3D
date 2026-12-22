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
import { DRAWN_MARGIN_MM, type DrawnProjectSpec, type FloorChoice } from '../drawnProject'
import { planHouse, type HouseLayout } from './housePlan'
import { entryText, entryWallText } from './mainEntry'
import { sillSealText, SILL_SEAL_OPTIONS } from '../sillSeal'
import { shearTiesText, SHEAR_TIES_OPTIONS } from '../shearWallEnds'
import { planApartment, aptShapeOf, stairWindowText, elevatorAtText, jointText, extrasFor, type AptExtra, APT_CEILING_M, type ApartmentLayout, type AptGround } from './apartmentPlan'
import { HOUSE_STYLES, applyHouseStyle, houseStyle, removeHouseStyle, type HouseStyleId } from './houseStyles'
import {
  parseDescription,
  type DescribeSpec,
  type DescribedOpening,
  type FloorType,
  type OpeningKind,
  type RoofType,
  isFlatRoofType,
  type SteelWidth,
  type WallRef,
} from './parseDescription'
import { getMember, getWallType, wallTypeDepthM } from '../../data/members'
import { DEFAULT_WALL_SIZES, cleanSizes, isWallKind, plumbingFloor, wallKindDef, wallKindsFor, type WallKind, type WallSizes } from '../../data/wallKinds'
import { swapFraming } from '../framingSwap'
import { EXCAVATION, type DigKind, type DigSides, type DigStage } from '../excavation'

const MM_PER_FT = 304.8
const MM_PER_IN = 25.4

export type StepId = 'building' | 'house' | 'footprint' | 'walls' | 'framing' | 'floor' | 'roof' | 'layout' | 'openings'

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
  kind: 'text' | 'choice' | 'draw' | 'walls'
  options?: DescribeOption[]
  /** walls: the kinds of wall to show a row for, and the framing material for
   *  the sizes on offer. The value is the sizes as JSON (WallSizes). */
  walls?: { kinds: WallKind[]; material: 'wood' | 'steel' }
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
  gable: 'Gable', hip: 'Hip', shed: 'Shed roof', flat: 'Flat roof', gambrel: 'Gambrel', saltbox: 'Saltbox', truss: 'Truss', qdeck: 'Q-deck (steel deck) roof',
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

/** Where the garage front sits, for the list. */
function setbackText(mm: number | undefined): string {
  if (mm === 0) return 'Garage flush with the front'
  const ft = Math.round((mm ?? 610) / MM_PER_FT)
  return `Garage set back ${ft} ft`
}

/** The outside walls on the list. Said as "Outside walls" once the inside ones are listed too. */
function outsideText(spec: DescribeSpec, split: boolean): string {
  const t = framingText(spec)
  if (!split) return t ?? 'Framing'
  return t ? `Outside walls ${t}` : 'Outside walls'
}

function framingComplete(spec: DescribeSpec): boolean {
  if (!spec.studSpacingIn) return false
  if (spec.material === 'steel') return !!spec.steelWidth
  return !!spec.studSize
}

// ─── Which wall gets which stud ──────────────────────────────────────────────

/** What the inside walls come out as: what was picked, or 2x4. */
export function insideWallKey(spec: DescribeSpec): string {
  const own = cleanSizes(spec.wallSizes?.partition)[0]
  if (own) return own
  return spec.insideWalls === 'same' ? wallTypeKey(spec) : spec.insideWalls ?? (spec.material === 'steel' ? 'steel-3-5-8' : 'wood-2x4')
}

/** The walls between suites and along the corridor: what was picked, or two rows of 2x4. */
export function partyWallKey(spec: DescribeSpec): string {
  const own = cleanSizes(spec.wallSizes?.suite)[0]
  if (own) return own
  return spec.partyWalls === 'same' ? wallTypeKey(spec) : spec.partyWalls ?? (spec.material === 'steel' ? 'steel-3-5-8-double' : 'wood-2x4-double')
}

/** Which kinds of wall this job has, for the wall sizes step. */
export function describeWallKinds(spec: DescribeSpec): WallKind[] {
  if (isApartment(spec)) return wallKindsFor('multi')
  return wallKindsFor(isHouse(spec) ? 'house' : 'other', { garage: !!spec.garage?.cars })
}

/**
 * Every kind of wall's sizes for this job: what was answered on the wall
 * sizes step, else worked out from the words ("2x6 inside walls", "double
 * 2x4 party walls", "all 2x6") and the defaults, in the job's material.
 */
export function describeWallSizes(spec: DescribeSpec): WallSizes {
  const outside = wallTypeKey(spec)
  const inside = insideWallKey(spec)
  const party = partyWallKey(spec)
  const steel = spec.material === 'steel'
  const inMaterial = (k: string) => (steel ? swapFraming(k, 'steel') ?? k : k)
  const worked: Record<WallKind, string[]> = {
    outside: [outside],
    bearing: [inside],
    partition: [inside],
    // "All 2x4" is all 2x4; otherwise a plumbing wall starts at 2x6.
    plumbing: [spec.insideWalls === 'same' ? inside : plumbingFloor(inside)],
    // The house's own wall, where the garage is: the outside wall's size.
    garage: [outside],
    suite: [party],
    corridor: [party],
    shaft: [party],
    parapet: [inMaterial(DEFAULT_WALL_SIZES.parapet[0])],
  }
  const out: WallSizes = {}
  for (const k of Object.keys(worked) as WallKind[]) {
    const own = cleanSizes(spec.wallSizes?.[k])
    out[k] = own.length ? own : worked[k]
  }
  return out
}

function wallTypeText(key: string): string {
  const t = getWallType(key)
  if (!t) return key
  const size = t.material === 'steel' ? `Steel ${t.steelWidth}` : t.studSize
  return t.doubleGapIn ? `Double ${t.material === 'steel' ? `steel ${t.steelWidth}` : size}` : size
}

/**
 * THE WALL SIZES, ONE STEP (Mitchell, 16 Dec 2026): a row per kind of wall
 * the job has, each with as many sizes as it uses, asked after the outside
 * walls. It replaces the inside and the party wall questions. Settled once
 * answered; a size said in the words fills its row in to start with.
 */
function wallItems(spec: DescribeSpec): SummaryItem[] {
  const sizes = describeWallSizes(spec)
  const text = describeWallKinds(spec)
    .filter((k) => k !== 'outside')
    .map((k) => `${wallKindDef(k).short} ${(sizes[k] ?? []).map(wallTypeText).join('/')}`)
    .join(', ')
  return [{
    key: 'wall-sizes', step: 'framing',
    text: spec.wallSizes || spec.insideWalls ? `Wall sizes: ${text}` : 'Wall sizes',
    // Sizes said in the description ("2x4 inside walls") answer it too.
    filled: !!spec.wallSizes || (!!spec.insideWalls && (!isApartment(spec) || !!spec.partyWalls)),
  }]
}

function roofComplete(spec: DescribeSpec): boolean {
  if (!spec.roofType) return false
  return isFlatRoofType(spec.roofType) || spec.pitch !== undefined
}

// ─── Summary ─────────────────────────────────────────────────────────────────

/** One compact line per item, in build order. Missing steps are listed too, marked unfilled. */
export function summarize(spec: DescribeSpec): SummaryItem[] {
  const metric = looksMetric(spec)
  const items: SummaryItem[] = []
  if (isApartment(spec)) return [...styleItem(spec, false), ...summarizeApartment(spec)]
  const house = isHouse(spec)
  items.push(...styleItem(spec, house))
  if (house) {
    items.push({ key: 'storeys', step: 'house', text: spec.storeys ? `${spec.storeys === 2 ? 'Two' : 'One'} storey` : 'Storeys', filled: !!spec.storeys })
    items.push({
      key: 'bedrooms', step: 'house',
      text: spec.bedrooms ? `${spec.bedrooms} bedroom${spec.bedrooms > 1 ? 's' : ''}${spec.bathrooms ? `, ${spec.bathrooms} bath asked` : ''}` : 'Bedrooms',
      filled: !!spec.bedrooms,
    })
    const g = spec.garage
    items.push({
      key: 'garage', step: 'house',
      text: !g ? 'Garage' : g.cars === 0 ? 'No garage' : g.cars ? `${g.cars}-car garage` : 'Garage (size?)',
      filled: !!g && g.cars !== undefined,
    })
    if (g?.cars) {
      items.push({ key: 'garage-side', step: 'house', text: g.side ? `Garage on the ${g.side}` : 'Garage side', filled: !!g.side })
      // Never asked, so it holds nothing up: tap it to bring the garage flush.
      items.push({ key: 'garage-setback', step: 'house', text: setbackText(g.setbackMm), filled: true })
    }
    // Which wall is the front: never asked (the long side is the plan-book
    // default, and a footprint given says it), tap it to turn the house round.
    items.push({ key: 'front-wall', step: 'house', text: frontWallOf(spec) === 'narrow' ? 'Front on the narrow end' : 'Front on the long side', filled: true })
    // What marks the front door: asked, because it is what makes the front read as the front.
    items.push({ key: 'entry', step: 'house', text: spec.entry ? ENTRY_TEXT[spec.entry] : 'Front entrance', filled: !!spec.entry })
    // Never asked: a Part 9 house has no holdowns. Tap it for an engineered one.
    items.push({ key: 'shear-ties', step: 'house', text: houseTiesText(spec.shearTies), filled: true })
  }
  if (!house) {
    const n = storeysOf(spec)
    if (n > 1) items.push({ key: 'bldg-storeys', step: 'building', text: `${n} storeys`, filled: true })
    // Three storeys and up, and not a shop or a barn: suites, or open floors?
    // Asked before the footprint, because suites lay the footprint out.
    const t = spec.buildingType ?? ''
    if (n >= 3 && t !== 'apartment' && !OUTBUILDING.test(t) && !SHED.test(t)) {
      items.push({ key: 'bldg-use', step: 'building', text: spec.bldgUse === 'open' ? 'Open floors, no suites' : "What's inside", filled: spec.bldgUse === 'open' })
    }
  }
  if (spec.shape) {
    items.push({
      key: 'footprint', step: 'footprint',
      text: spec.outlineByHand ? `Footprint: ${spec.shape}, you draw it last` : `Footprint: ${spec.shape} (draw it)`,
      filled: !!spec.outlineByHand,
    })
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
  items.push({ key: 'framing', step: 'framing', text: outsideText(spec, house || !!spec.insideWalls), filled: framingComplete(spec) })
  // A garage, a shop or a house stood as outside walls only has no inside walls
  // to ask about unless some were named.
  if ((house && spec.layout !== 'shell') || spec.insideWalls) items.push(...wallItems(spec))
  if (house) items.push(...digItems(spec))
  items.push({
    key: 'floor', step: 'floor',
    text: spec.floor ? (spec.joistSize ? `${spec.joistSize} joists` : FLOOR_LABEL[spec.floor]) : 'Floor',
    filled: !!spec.floor,
  })
  const roof = spec.roofType
    ? `${ROOF_LABEL[spec.roofType]}${!isFlatRoofType(spec.roofType) && spec.pitch !== undefined ? ` ${spec.pitch}/12` : ''}`
    : spec.pitch !== undefined ? `Roof ${spec.pitch}/12` : 'Roof'
  items.push({ key: 'roof', step: 'roof', text: roof, filled: roofComplete(spec) })
  if (house) {
    items.push({
      key: 'layout', step: 'layout',
      text: spec.layout === 'rooms' ? 'Rooms, doors and windows laid out' : spec.layout === 'shell' ? 'Outside walls only' : 'Rooms, doors and windows',
      filled: !!spec.layout,
    })
    // The layout hangs every door and window; ones named as well would double up.
    if (spec.layout === 'rooms') return items
  }
  spec.openings.forEach((o, i) => {
    items.push({ key: `opening-${i}`, step: 'openings', text: openingText(o), filled: !!o.wall && o.wall !== 'side' && o.count > 0 })
  })
  return items
}

const DIG_TEXT: Record<DigKind, string> = {
  basement: 'Dug for a full basement', crawlspace: 'Dug for a crawlspace', slab: 'Footing trench for a slab', none: 'No dig',
}

/**
 * A house's excavation, just before its floor: what it is dug for (asked),
 * then, never asked so they hold nothing up, how a basement dig's sides are
 * held and whether it shows open or backfilled. Each is its own picker.
 */
function digItems(spec: DescribeSpec): SummaryItem[] {
  const items: SummaryItem[] = [{ key: 'dig', step: 'floor', text: spec.dig ? DIG_TEXT[spec.dig] : 'Excavation', filled: !!spec.dig }]
  if (!spec.dig || spec.dig === 'none') return items
  // Only a basement goes past the 1.2 m that WorkSafeBC 20.81 asks about.
  if (spec.dig === 'basement') {
    items.push({ key: 'dig-sides', step: 'floor', text: spec.digSides === 'shored' ? 'Dig sides shored' : 'Dig sides sloped back', filled: true })
  }
  items.push({ key: 'dig-stage', step: 'floor', text: spec.digStage === 'backfilled' ? 'Dig backfilled' : 'Dig shown open', filled: true })
  return items
}

/**
 * The house style, first on the list: what the template built, tap to pick
 * another or none. Shown on a house even with no style named, so a style can
 * be picked from the summary; never asked, so it holds nothing up.
 */
function styleItem(spec: DescribeSpec, house: boolean): SummaryItem[] {
  const s = houseStyle(spec.style)
  if (!s && !house) return []
  return [{ key: 'style', step: 'house', text: s ? `${s.label} template` : 'No house style', filled: true }]
}

/**
 * A multi-family building's items. The footprint comes from the suites and the
 * floors from the podium, so neither is asked; what is asked is the building.
 */
function summarizeApartment(spec: DescribeSpec): SummaryItem[] {
  const metric = looksMetric(spec)
  const per = suitesPerFloorOf(spec)
  const items: SummaryItem[] = [
    { key: 'apt-storeys', step: 'building', text: spec.aptStoreys ? `${spec.aptStoreys} wood storey${spec.aptStoreys > 1 ? 's' : ''}` : 'Storeys', filled: !!spec.aptStoreys },
    {
      key: 'podium', step: 'building',
      text: spec.podium === false ? 'Wood to grade'
        : spec.groundFloor === 'concrete' ? 'Over a concrete podium'
        : spec.groundFloor === 'steel' || spec.podium ? 'Steel stud ground floor'
        : 'Ground floor',
      filled: spec.podium !== undefined || spec.groundFloor !== undefined,
    },
  ]
  // Below the podium: the parkade levels under grade. Asked once the podium is
  // settled, so a podium building is never left without its parkade question.
  if (spec.podium !== false) {
    const n = spec.parkadeLevels ?? 0
    items.push({ key: 'parkade', step: 'building', text: spec.parkadeLevels === undefined ? 'Parkade levels' : n ? `${n} parkade level${n > 1 ? 's' : ''} below grade` : 'No parkade below grade', filled: spec.parkadeLevels !== undefined || spec.podium === undefined })
  }
  // How many ways in, once there is a parkade to get into: a podium at grade,
  // or levels below a steel ground floor. Not on an outline drawn by hand:
  // its gates go on from Place once it is drawn, so a pick here did nothing.
  if (hasParkade(spec) && !spec.aptDrawn) {
    const e = spec.parkadeEntrances
    items.push({ key: 'parkade-entrances', step: 'building', text: e === undefined ? 'Ways into the parkade' : `${e} way${e > 1 ? 's' : ''} into the parkade`, filled: e !== undefined })
  }
  // How the ramps between parkade levels run (Mitchell, 18 Dec 2026: "the
  // parkade has multiple ramps usually right?"), once there is a ramp inside
  // the building. A straight building only: wings round a core keep one ramp
  // a level past the core. Never asked: tap it to change.
  if (!spec.aptDrawn && !aptShapeOf(spec.shape) && rampsBetweenLevels(spec)) {
    items.push({ key: 'parkade-ramps', step: 'building', text: RAMP_TEXT[spec.parkadeRamps ?? 'stacked'], filled: true })
  }
  // The doors off the parkade (Mitchell, 20 Dec 2026: "they use steel pressed
  // doors, 3-piece steel pressed doors"). Never asked: tap it to change.
  if (hasParkade(spec) && !spec.aptDrawn) {
    items.push({ key: 'parkade-doors', step: 'building', text: spec.parkadeDoors === 'plain' ? 'Doors off the parkade: as laid out' : 'Doors off the parkade: pressed steel', filled: true })
  }
  // Drawn by hand, the suites are laid out space by space on the drawing, so
  // how many a floor is not asked.
  if (!spec.aptDrawn) items.push(
    { key: 'suites', step: 'building', text: per ? `${per} suites a floor` : 'Suites a floor', filled: !!per },
  )
  // A bar, wings round a core, or an outline drawn by hand.
  const shape = aptShapeOf(spec.shape)
  items.push({
    key: 'apt-shape', step: 'building', filled: true,
    text: spec.aptDrawn ? 'Outline drawn by hand, suites laid out on it' : shape ? `${shape}-shaped, wings round a core` : 'Straight, one corridor',
  })
  // Never asked, so it holds nothing up: tap it to change which floors.
  // An outline drawn by hand has no stairs laid out to put windows in.
  if (!spec.aptDrawn) items.push({ key: 'stair-windows', step: 'building', text: stairWindowText(spec.stairWindowFloors), filled: true })
  // Never asked either: tap it to put the elevator in the centre. Wings round a core keep theirs in the core.
  if (!spec.aptDrawn && !shape) items.push({ key: 'elevator-at', step: 'building', text: elevatorAtText(spec.elevatorAt), filled: true })
  // Never asked: tap it to keep a common room on every floor where the wings meet.
  if (!spec.aptDrawn && shape) items.push({ key: 'apt-joint', step: 'building', text: jointText(spec.aptJoint), filled: true })
  // The main entrance (Mitchell, 18 Dec 2026: "these multi family's have no
  // entrances or lobbys"): asked, because it is what makes the front read as
  // the way in. Which wall it is in is never asked: tap it to move it to the end.
  if (!spec.aptDrawn) {
    items.push({ key: 'apt-entry', step: 'building', text: spec.aptEntry ? entryText(spec.aptEntry) : 'Main entrance', filled: !!spec.aptEntry })
    if (!shape) items.push({ key: 'apt-entry-wall', step: 'building', text: entryWallText(spec.aptEntryWall), filled: true })
  }
  // Never asked: tap it to change what goes under the sill plates.
  // Mitchell, 20 Dec 2026: "here we use sill gasket it's a white foam roll".
  if (!spec.aptDrawn) items.push({ key: 'sill-seal', step: 'building', text: sillSealText(spec.sillSeal), filled: true })
  // Never asked: tap it to swap the rods for holdowns or leave them out.
  // Mitchell, 20 Dec 2026: "I always thought they were in the corners?"
  if (!spec.aptDrawn) items.push({ key: 'shear-ties', step: 'building', text: shearTiesText(spec.shearTies), filled: true })
  // The rooms and services that go in with it, each one in or out.
  if (!spec.aptDrawn) for (const x of extrasOf(spec)) {
    const out = spec.leaveOut?.includes(x)
    items.push({ key: `extra-${x}`, step: 'building', text: out ? EXTRA_TEXT[x].out : EXTRA_TEXT[x].in, filled: true })
  }
  items.push({
    key: 'walls', step: 'walls',
    text: spec.wallHeightMm ? `Walls ${lengthText(spec.wallHeightMm, metric)}` : 'Wall height',
    filled: !!spec.wallHeightMm,
  })
  items.push({ key: 'framing', step: 'framing', text: outsideText(spec, true), filled: framingComplete(spec) })
  items.push(...wallItems(spec))
  const roof = spec.roofType
    ? `${ROOF_LABEL[spec.roofType]}${!isFlatRoofType(spec.roofType) && spec.pitch !== undefined ? ` ${spec.pitch}/12` : ''}`
    : 'Roof'
  items.push({ key: 'roof', step: 'roof', text: roof, filled: roofComplete(spec) })
  if (!spec.aptDrawn) items.push({
    key: 'layout', step: 'layout',
    text: spec.layout === 'rooms' ? 'Suites laid out for you' : spec.layout === 'hand' ? 'Suites laid out by you' : spec.layout === 'shell' ? 'Suites left open' : 'Suite layout',
    filled: !!spec.layout,
  })
  return items
}

/** "Footprint 24 x 30 · Walls 9' · 2x6 @ 16 · Gable 4/12 · Overhead front · Man door left" */
export function summaryLine(spec: DescribeSpec): string {
  return summarize(spec).filter((i) => i.filled).map((i) => i.text).join(' · ')
}

/**
 * How many storeys a building that is neither a house nor laid out as
 * multi-family stands up: what was said ("4 storey building"), or the storeys
 * of a multi-family building whose shape has to be drawn. One when not said.
 */
export function storeysOf(spec: DescribeSpec): number {
  return spec.buildingStoreys ?? spec.aptStoreys ?? spec.storeys ?? 1
}

// ─── A multi-family building ─────────────────────────────────────────────────

/** Apartments, condos, a podium, suites: the multi-family questions. */
export function isApartment(spec: DescribeSpec): boolean {
  // An L, U or T is laid out as wings round a core; any other shape is drawn by hand.
  if (spec.shape && !aptShapeOf(spec.shape) && !spec.aptDrawn) return false
  return spec.buildingType === 'apartment' || spec.aptStoreys !== undefined || spec.podium !== undefined
    || spec.suitesPerFloor !== undefined || spec.suitesTotal !== undefined
}

/**
 * Suites a floor, from what was said: per floor, or a total over the storeys
 * that hold suites (a steel stud ground floor holds them too; a concrete
 * podium doesn't).
 */
export function suitesPerFloorOf(spec: DescribeSpec): number | undefined {
  if (spec.suitesPerFloor) return spec.suitesPerFloor
  const floors = (spec.aptStoreys ?? 0) + (groundFloorOf(spec) === 'steel' ? 1 : 0)
  if (spec.suitesTotal && spec.aptStoreys) return Math.max(2, Math.round(spec.suitesTotal / floors))
  return undefined
}

/**
 * What a described multi-family building's ground floor is. Steel stud unless
 * a concrete podium was asked for, or wood to grade (Mitchell, 14 Dec 2026:
 * "often the first floor of these lo-rises ... are steel stud framed then the
 * 4 lvls or 5 of wood").
 */
export function groundFloorOf(spec: DescribeSpec): AptGround {
  return spec.podium === false ? 'wood' : spec.groundFloor ?? 'steel'
}

/**
 * Is there a ramp down inside the building: from the parking at grade to P1
 * over a concrete podium, or from P1 to P2 under a steel ground floor (P1's
 * own ramp in from grade is outside).
 */
function rampsBetweenLevels(spec: DescribeSpec): boolean {
  if (spec.podium === false) return false
  const n = spec.parkadeLevels ?? 0
  return groundFloorOf(spec) === 'concrete' ? n >= 1 : n >= 2
}

const RAMP_TEXT: Record<NonNullable<DescribeSpec['parkadeRamps']>, string> = {
  stacked: 'Parkade ramps stacked',
  switchback: 'Parkade ramps switch back',
  split: 'Separate in and out ramps',
}

/** Is there a parkade to drive into: a concrete podium, or levels below grade. */
function hasParkade(spec: DescribeSpec): boolean {
  if (spec.podium === false) return false
  return groundFloorOf(spec) === 'concrete' || (spec.parkadeLevels ?? 0) > 0
}

/** The rooms and services this building goes up with, unless left out. */
function extrasOf(spec: DescribeSpec): AptExtra[] {
  return extrasFor({
    podium: spec.podium ?? true, ground: groundFloorOf(spec),
    parkadeLevels: spec.podium === false ? 0 : spec.parkadeLevels ?? 0, shape: aptShapeOf(spec.shape),
  })
}

const EXTRA_TEXT: Record<AptExtra, { in: string; out: string; prompt: string; because: string }> = {
  garbage: {
    in: 'Garbage room', out: 'No garbage room', prompt: 'Put in a garbage / recycling room?',
    because: 'By the corridor, with a door to the outside for pickup on a straight building. Left out, the space is storage, or open parkade.',
  },
  bikes: {
    in: 'Bike room', out: 'No bike room', prompt: 'Put in a bike room?',
    because: 'On the ground floor by the lobby. Left out, the space is storage, or open parkade.',
  },
  'service-rooms': {
    in: 'Electrical and mechanical rooms', out: 'No electrical or mechanical rooms', prompt: 'Put electrical and mechanical rooms in the parkade?',
    because: 'Block rooms behind the west stair, with the main distribution panel, the meters and the hot water tanks.',
  },
  closets: {
    in: 'Electrical closets', out: 'No electrical closets', prompt: 'Put an electrical closet on each floor?',
    because: 'Beside the elevator lobby with a panel in it, stacked floor over floor so the feeders run straight up.',
  },
  standpipes: {
    in: 'Standpipes', out: 'No standpipes', prompt: 'Put a standpipe in each exit stair?',
    because: 'A 6" riser at the mid landing, from the bottom level to the top floor. Leaving it out only takes it off the model; check what the code asks for.',
  },
  extinguishers: {
    in: 'Fire extinguishers', out: 'No fire extinguishers', prompt: 'Put fire extinguishers on each floor?',
    because: 'Two a floor, one near each stair, the parkade too. Leaving them out only takes them off the model; check what the code asks for.',
  },
}

export function apartmentPlanFor(spec: DescribeSpec): ApartmentLayout {
  return planApartment({
    woodStoreys: spec.aptStoreys ?? 4,
    podium: spec.podium ?? true,
    ground: groundFloorOf(spec),
    parkadeLevels: spec.podium === false ? 0 : spec.parkadeLevels ?? 0,
    parkadeEntrances: spec.parkadeEntrances ?? 1,
    ...(spec.parkadeRamps && spec.parkadeRamps !== 'stacked' && !aptShapeOf(spec.shape) ? { parkadeRamps: spec.parkadeRamps } : {}),
    suitesPerFloor: suitesPerFloorOf(spec) ?? 8,
    suiteRooms: spec.layout !== 'shell' && spec.layout !== 'hand',
    ...(spec.layout === 'hand' ? { suitesByHand: true } : {}),
    ...(spec.leaveOut?.length ? { leaveOut: spec.leaveOut } : {}),
    ...(spec.stairWindowFloors !== undefined ? { stairWindowFloors: spec.stairWindowFloors } : {}),
    ...(spec.elevatorAt === 'centre' ? { elevatorAt: 'centre' as const } : {}),
    ...(spec.aptJoint === 'common' ? { joint: 'common' as const } : {}),
    ...(spec.parkadeDoors === 'plain' ? { parkadeDoors: 'plain' as const } : {}),
    ...(spec.aptEntry ? { entry: spec.aptEntry } : {}),
    ...(spec.aptEntryWall === 'end' ? { entryWall: 'end' as const } : {}),
    shellThicknessMm: wallDepthMm(spec),
    insideThicknessMm: (wallTypeDepthM(insideWallKey(spec)) ?? 0.0889) * 1000,
    shape: aptShapeOf(spec.shape),
  })
}

// ─── A house ─────────────────────────────────────────────────────────────────

const HOUSE = /house|home|cabin|cottage|bungalow|ranch/

/**
 * A house gets the house questions: storeys, bedrooms, garage, layout. Not an
 * L or any other drawn shape: the plan is laid out in a rectangle.
 */
/** The house's hold-down line on the summary. */
function houseTiesText(t: DescribeSpec['shearTies']): string {
  return t === 'holdowns' ? 'Engineered: holdowns at the outside wall ends' : 'Part 9 bracing, no holdowns'
}

export function isHouse(spec: DescribeSpec): boolean {
  if (spec.shape || isApartment(spec)) return false
  return HOUSE.test(spec.buildingType ?? '') || spec.bedrooms !== undefined || spec.storeys === 2
}

const ENTRY_TEXT: Record<NonNullable<DescribeSpec['entry']>, string> = {
  porch: 'Covered front porch',
  stoop: 'Front stoop and steps',
  door: 'Front door only',
}

/**
 * Which wall is the front. A footprint is given front wall first, so it says
 * so itself; without one, what the front wall picker was set to.
 */
export function frontWallOf(spec: DescribeSpec): 'long' | 'narrow' {
  if (spec.footprint) return spec.footprint.widthMm < spec.footprint.depthMm - 1 ? 'narrow' : 'long'
  return spec.frontWall ?? 'long'
}

/** The plan the layout step would lay out, from what is known so far. */
export function housePlanFor(spec: DescribeSpec): HouseLayout {
  return planHouse({
    storeys: spec.storeys ?? 1,
    bedrooms: spec.bedrooms ?? 3,
    garageCars: spec.garage?.cars ?? 0,
    garageSide: spec.garage?.side ?? 'left',
    garageSetbackMm: spec.garage?.setbackMm,
    frontWall: spec.frontWall,
    entry: spec.entry,
    footprint: spec.footprint,
    shellThicknessMm: wallDepthMm(spec),
  })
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
  if (key === 'style') {
    const s = houseStyle(spec.style)
    return {
      id: 'style', step: 'house', kind: 'choice',
      prompt: 'Which house style?',
      because: s
        ? `${s.label}: ${s.frame}.${s.notDrawn ? ` Not drawn: ${s.notDrawn}.` : ''} Anything you said yourself stays as you said it.`
        : 'A style fills in the storeys, roof, pitch and wall height a framer would expect. Anything you said yourself stays as you said it.',
      options: [...HOUSE_STYLES.map((h) => ({ value: h.id, label: h.label })), { value: 'none', label: 'No style' }],
      suggested: 'none',
      current: spec.style ?? 'none',
    }
  }
  if (key === 'apt-storeys') {
    return {
      id: 'apt-storeys', step: 'building', kind: 'choice',
      prompt: 'How many wood storeys?',
      because: 'BCBC 2024 allows wood frame up to six storeys (3.2.2.51), over a concrete podium or on grade.',
      options: ['1', '2', '3', '4', '5', '6'].map((v) => ({ value: v, label: v })),
      suggested: '4',
      current: spec.aptStoreys ? String(spec.aptStoreys) : undefined,
    }
  }
  if (key === 'bldg-storeys') {
    return {
      id: 'bldg-storeys', step: 'building', kind: 'choice',
      prompt: 'How many storeys?',
      because: 'The outside walls are carried up storey over storey, each on its own floor deck, with the roof on the top one.',
      options: ['1', '2', '3', '4', '5', '6'].map((v) => ({ value: v, label: v })),
      suggested: '1',
      current: String(storeysOf(spec)),
    }
  }
  if (key === 'podium') {
    return {
      id: 'podium', step: 'building', kind: 'choice',
      prompt: 'What is the ground floor?',
      because: 'A low-rise is often a ground floor of suites framed in steel stud, the wood storeys over it and the parkade under it. A concrete podium is cast walls and a suspended slab at grade (BCBC 3.2.1.2 treats it as its own building).',
      options: [{ value: 'steel', label: 'Steel stud suites' }, { value: 'yes', label: 'Concrete podium' }, { value: 'no', label: 'Wood to grade' }],
      suggested: 'steel',
      current: spec.podium === undefined && spec.groundFloor === undefined ? undefined
        : spec.podium === false ? 'no' : spec.groundFloor === 'concrete' ? 'yes' : 'steel',
    }
  }
  if (key === 'parkade') {
    return {
      id: 'parkade', step: 'building', kind: 'choice',
      prompt: 'How many parkade levels below grade, under the building?',
      because: 'Each one is cast concrete walls round a slab, with the exit stairs and the elevator carried down to the lowest. They show as P1 to P3 on the floor bar.',
      options: [{ value: '0', label: 'None' }, { value: '1', label: '1 (P1)' }, { value: '2', label: '2 (P1, P2)' }, { value: '3', label: '3 (P1 to P3)' }],
      suggested: '1',
      current: spec.parkadeLevels === undefined ? undefined : String(spec.parkadeLevels),
    }
  }
  if (key === 'parkade-entrances') {
    return {
      id: 'parkade-entrances', step: 'building', kind: 'choice',
      prompt: 'How many ways into the parkade?',
      because: 'Each is a 20\' roll-up gate, with its ramp down from grade when the parkade is below it. They are spread round the outside walls. You can drag each one to any foundation or podium wall afterwards, and add or remove them from Place.',
      options: [{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }],
      suggested: '1',
      current: spec.parkadeEntrances === undefined ? undefined : String(spec.parkadeEntrances),
    }
  }
  if (key === 'parkade-doors') {
    return {
      id: 'parkade-doors', step: 'building', kind: 'choice',
      prompt: 'What doors go off the parkade?',
      because: 'Pressed steel: a steel door in a 3-piece knocked-down pressed steel frame (head and two jambs), self-closing and latching. It is 1 h rated in the 1.5 h wall round the parkade and 45 min in the exit stairs (BC Building Code Table 3.1.8.4). As laid out keeps the plain doors the plan drew. Either way each door can be changed on its own card.',
      options: [
        { value: 'steel', label: 'Pressed steel' },
        { value: 'plain', label: 'As laid out' },
      ],
      suggested: 'steel',
      current: spec.parkadeDoors ?? 'steel',
    }
  }
  if (key === 'parkade-ramps') {
    return {
      id: 'parkade-ramps', step: 'building', kind: 'choice',
      prompt: 'How do the ramps between parkade levels run?',
      because: 'Every level down has its own ramp. One two-way ramp a level, 20\' wide, is usual: stacked puts each one under the one above, a switchback turns each the other way so you come off one and onto the next. Separate in and out is a 12\' one-way ramp down and one up, side by side on a curb, for a bigger parkade. Each ramp is an object after: move it, turn it or resize it.',
      options: [
        { value: 'stacked', label: 'Stacked' },
        { value: 'switchback', label: 'Switchback' },
        { value: 'split', label: 'Separate in and out' },
      ],
      suggested: 'stacked',
      current: spec.parkadeRamps ?? 'stacked',
    }
  }
  if (key === 'suites') {
    return {
      id: 'suites', step: 'building', kind: 'choice',
      prompt: 'How many suites on each floor?',
      because: 'Half on each side of a corridor down the middle, 24 x 28 each; the building is sized from them.',
      options: ['4', '6', '8', '10', '12', '16'].map((v) => ({ value: v, label: v })),
      suggested: '8',
      current: suitesPerFloorOf(spec) ? String(suitesPerFloorOf(spec)) : undefined,
    }
  }
  if (key === 'bldg-use') {
    return {
      id: 'bldg-use', step: 'building', kind: 'choice',
      prompt: "What's on each floor?",
      because: 'Suites lays out a corridor with suites either side, exit stairs and an elevator on every floor. Open floors stands the outside walls only.',
      options: [{ value: 'suites', label: 'Suites (apartments)' }, { value: 'open', label: 'Open floors' }],
      suggested: 'suites',
      current: spec.bldgUse,
    }
  }
  if (key === 'apt-shape') {
    return {
      id: 'apt-shape', step: 'building', kind: 'choice',
      prompt: 'What shape is the building?',
      because: 'A straight bar has one corridor down the middle. An L, U or T is wings of suites round a core with the lobby and elevator, an exit stair at the end of every wing. Draw it: you draw the outline, then the corridor and the walls between suites, and tap each space to lay a suite out in it.',
      options: [{ value: 'bar', label: 'Straight' }, { value: 'L', label: 'L' }, { value: 'U', label: 'U' }, { value: 'T', label: 'T' }, { value: 'draw', label: 'Draw it' }],
      suggested: 'bar',
      current: spec.aptDrawn ? 'draw' : aptShapeOf(spec.shape) ?? 'bar',
    }
  }
  if (key.startsWith('extra-')) {
    const x = key.slice('extra-'.length) as AptExtra
    const t = EXTRA_TEXT[x]
    if (!t) return null
    return {
      id: key, step: 'building', kind: 'choice', prompt: t.prompt, because: t.because,
      options: [{ value: 'yes', label: 'Put in' }, { value: 'no', label: 'Leave out' }],
      suggested: 'yes',
      current: spec.leaveOut?.includes(x) ? 'no' : 'yes',
    }
  }
  if (key === 'elevator-at') {
    return {
      id: 'elevator-at', step: 'building', kind: 'choice',
      prompt: 'Where does the elevator go?',
      because: 'At the front, the shaft is at the outside wall behind a lobby. In the centre, its door opens on the corridor, the parkade drives round it and the core is 4 ft wider. Either way it is block from the bottom of the parkade up, with a 2x6 bearing wall framed round it on the suite floors, 14-3/4" from the boarded face to the inside of the shaft.',
      options: [
        { value: 'front', label: 'At the front' },
        { value: 'centre', label: 'In the centre' },
      ],
      suggested: 'front',
      current: spec.elevatorAt ?? 'front',
    }
  }
  if (key === 'apt-joint') {
    return {
      id: 'apt-joint', step: 'building', kind: 'choice',
      prompt: 'What goes where the wings meet, above the lobby?',
      because: 'Suites: a corner suite with windows on two sides wraps each outside corner, a suite goes across the front, and the elevator and garbage room tuck into the inside corner off the corridor, the way built mid-rises do it. The lobby stays on the ground floor, so that floor has a suite fewer. A common room on every floor keeps the front of the core for the residents and costs a suite a floor.',
      options: [
        { value: 'suites', label: 'Suites' },
        { value: 'common', label: 'Common room every floor' },
      ],
      suggested: 'suites',
      current: spec.aptJoint ?? 'suites',
    }
  }
  if (key === 'apt-entry') {
    return {
      id: 'apt-entry', step: 'building', kind: 'choice',
      prompt: 'What is at the main entrance?',
      because: 'A vestibule is two sets of doors at least 1 500 mm apart plus the width of a door swinging between them (BC Building Code 3.8.3.6), so the heat stays in; the enter-phone goes in it. The lobby behind gets the mailboxes. Both get a canopy over the door and a walk down to grade at 1 in 20, no steeper, so it is not a ramp (3.8.3.2).',
      options: [
        { value: 'vestibule', label: 'Vestibule and lobby' },
        { value: 'lobby', label: 'Straight into the lobby' },
        { value: 'door', label: 'Door only' },
      ],
      suggested: 'vestibule',
      current: spec.aptEntry,
    }
  }
  if (key === 'sill-seal') {
    return {
      id: 'sill-seal', step: 'building', kind: 'choice',
      prompt: 'What goes under the sill plates?',
      because: 'Every wood wall on the concrete stands on a treated sill plate, sealed to the slab (BC Building Code 9.23.7) and bolted down with 1/2" anchor bolts no more than 2.4 m apart (9.23.6.1). Sill gasket is the white foam roll laid on the concrete first. Poly and caulking is 6 mil poly under the plate with a bead of caulking (9.23.2.3).',
      options: SILL_SEAL_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
      suggested: 'gasket',
      current: spec.sillSeal ?? 'gasket',
    }
  }
  if (key === 'shear-ties' && isHouse(spec)) {
    return {
      id: 'shear-ties', step: 'house', kind: 'choice',
      prompt: 'Is the house braced to Part 9, or engineered with holdowns?',
      because: 'A Part 9 house is braced with sheathed wall panels, each held down by an anchor bolt within 0.3 m of each end, and has no holdowns (BC Housing, Illustrated Guide to Lateral Bracing, 3.7). An engineered house puts a holdown at each end of its shear walls, here the outside walls, on a 2-ply post: a Simpson HTT4 is rated on two 2x studs with a 5/8" anchor. The engineer sizes the real ones.',
      options: [{ value: 'none', label: 'Part 9, no holdowns' }, { value: 'holdowns', label: 'Engineered, holdowns' }],
      suggested: 'none',
      current: spec.shearTies === 'holdowns' ? 'holdowns' : 'none',
    }
  }
  if (key === 'shear-ties') {
    return {
      id: 'shear-ties', step: 'building', kind: 'choice',
      prompt: 'How are the shear walls held down?',
      because: 'The outside, corridor and party walls are the shear walls. Each end of each one gets an end post, studs either side of a tie-down rod run from the slab to the roof, bigger on the way down: 4 studs at the top to 14 at the bottom on a 6-storey (Canadian Wood Council worked example). A holdown bolts each storey\'s post to the one below instead. The engineer sizes the real ones; each post is a stud pack you can change after.',
      options: SHEAR_TIES_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
      suggested: 'rods',
      current: spec.shearTies ?? 'rods',
    }
  }
  if (key === 'apt-entry-wall') {
    return {
      id: 'apt-entry-wall', step: 'building', kind: 'choice',
      prompt: 'Which wall is the main entrance in?',
      because: 'On the front, it opens into the lobby at the west end, or over a podium partway along to the elevator. On the end, it is in the west end wall, for a building that sides onto the street.',
      options: [{ value: 'front', label: 'Front' }, { value: 'end', label: 'West end' }],
      suggested: 'front',
      current: spec.aptEntryWall ?? 'front',
    }
  }
  if (key === 'stair-windows') {
    // A straight building's top floor has no flight up, so no landing to light.
    const floors = (spec.aptStoreys ?? 4) + (groundFloorOf(spec) === 'wood' ? 0 : 1) - (aptShapeOf(spec.shape) ? 0 : 1)
    const some = Array.from({ length: Math.max(0, floors - 1) }, (_, i) => i + 1)
    const set = spec.stairWindowFloors
    return {
      id: 'stair-windows', step: 'building', kind: 'choice',
      prompt: 'Which floors have windows in the stairwells?',
      because: 'Counted from the ground floor up, in both exit stairs. Each one is an ordinary window after: move it, change it or delete it on any floor.',
      options: [
        { value: 'all', label: 'Every floor' },
        ...some.map((n) => ({ value: String(n), label: n === 1 ? 'Floor 1 only' : `Floors 1 to ${n}` })),
        { value: '0', label: 'None' },
      ],
      suggested: 'all',
      current: set === undefined || set >= floors ? 'all' : String(set),
    }
  }
  if (key === 'layout' && isApartment(spec)) {
    // Mitchell, 14 Dec 2026: "I'd rather have it so that the user does it or
    // that the user has at least input if they want". Laying them out
    // yourself comes first; the planner's layout is there if you want it.
    const auto = apartmentPlanFor({ ...spec, layout: 'rooms' })
    return {
      id: 'layout', step: 'layout', kind: 'choice',
      prompt: 'Who lays out the suites?',
      because: `You: the corridor, stairs and elevator go in and each floor is left open. You draw the walls between suites, then ▦ Suite puts a studio, a one-bed or a two-bed in each space, on every floor up unless you pick one floor. For you: ${auto.summary[1]}. Either way, move, change or delete any of it after.`,
      options: [{ value: 'hand', label: "I'll lay them out" }, { value: 'rooms', label: 'Lay them out for me' }, { value: 'shell', label: 'Leave suites open' }],
      suggested: 'hand',
      current: spec.layout,
    }
  }
  if (key === 'storeys') {
    return {
      id: 'storeys', step: 'house', kind: 'choice',
      prompt: 'One storey or two?',
      because: 'Two storeys puts the bedrooms upstairs, over a main floor with the kitchen and living room.',
      options: [{ value: '1', label: 'One storey' }, { value: '2', label: 'Two storey' }],
      suggested: '1',
      current: spec.storeys ? String(spec.storeys) : undefined,
    }
  }
  if (key === 'bedrooms') {
    return {
      id: 'bedrooms', step: 'house', kind: 'choice',
      prompt: 'How many bedrooms?',
      because: 'Sets the size of the house and how the rooms are laid out.',
      options: ['1', '2', '3', '4', '5'].map((v) => ({ value: v, label: v })),
      suggested: '3',
      current: spec.bedrooms ? String(spec.bedrooms) : undefined,
    }
  }
  if (key === 'garage') {
    return {
      id: 'garage', step: 'house', kind: 'choice',
      prompt: 'How big a garage?',
      because: 'An attached garage goes on one side, set back 2 ft from the front, with a door into the mudroom. Its roof runs the same pitch, out from the house.',
      options: [
        { value: '1', label: '1-car' }, { value: '2', label: '2-car' },
        { value: '3', label: '3-car' }, { value: '0', label: 'No garage' },
      ],
      suggested: '2',
      current: spec.garage?.cars !== undefined ? String(spec.garage.cars) : undefined,
    }
  }
  if (key === 'garage-side') {
    return {
      id: 'garage-side', step: 'house', kind: 'choice',
      prompt: 'Which side is the garage on?',
      because: 'Left and right as you face the front of the house.',
      options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }],
      suggested: 'left',
      current: spec.garage?.side,
    }
  }
  if (key === 'garage-setback') {
    return {
      id: 'garage-setback', step: 'house', kind: 'choice',
      prompt: 'Where does the garage front sit?',
      because: 'Set back from the house front, the garage reads as part of the house and its roof tucks under the house roof. Flush is a straight front.',
      options: [{ value: '610', label: '2 ft back' }, { value: '1219', label: '4 ft back' }, { value: '0', label: 'Flush' }],
      suggested: '610',
      current: spec.garage?.setbackMm !== undefined ? String(spec.garage.setbackMm) : undefined,
    }
  }
  if (key === 'front-wall') {
    return {
      id: 'front-wall', step: 'house', kind: 'choice',
      prompt: 'Which wall is the front?',
      because: 'The front door and the living room face the street; the kitchen and the patio door face the yard. On a narrow lot the front is the narrow end, with a hall down the middle.',
      options: [{ value: 'long', label: 'Long side' }, { value: 'narrow', label: 'Narrow end' }],
      suggested: frontWallOf(spec),
      current: spec.frontWall || spec.footprint ? frontWallOf(spec) : undefined,
    }
  }
  if (key === 'entry') {
    return {
      id: 'entry', step: 'house', kind: 'choice',
      prompt: 'What marks the front door?',
      because: 'A landing level with the floor outside the door, then steps down to grade (BC Building Code 9.8.6). A porch puts a roof on posts over it; a stoop leaves it open.',
      options: [
        { value: 'porch', label: 'Covered porch' },
        { value: 'stoop', label: 'Stoop and steps' },
        { value: 'door', label: 'Door only' },
      ],
      suggested: 'porch',
      current: spec.entry,
    }
  }
  if (key === 'layout') {
    const plan = housePlanFor(spec)
    return {
      id: 'layout', step: 'layout', kind: 'choice',
      prompt: 'Lay out the rooms, doors and windows?',
      because: `${plan.summary.join('. ')}. Laid out the way a plan book does it; move or delete any of it after.`,
      options: [
        { value: 'rooms', label: 'Lay them out' },
        { value: 'shell', label: 'Outside walls only' },
      ],
      suggested: 'rooms',
      current: spec.layout,
    }
  }
  if (key === 'footprint') {
    if (spec.shape) {
      return {
        id: 'footprint', step: 'footprint', kind: 'draw',
        prompt: `The ${spec.shape} outline gets drawn by hand.`,
        because: 'A description can only lay out a rectangle. Answer the rest first; then you draw the outline, and Frame it puts on the storeys, floor, roof and doors you described.',
        options: [{ value: 'draw', label: 'Draw it last' }, { value: 'rect', label: "It's a rectangle" }],
        suggested: 'draw',
        current: spec.outlineByHand ? 'draw' : undefined,
      }
    }
    return {
      id: 'footprint', step: 'footprint', kind: 'text',
      prompt: 'How big is it, outside to outside? Front wall first.',
      because: isHouse(spec)
        ? `The house itself, not the garage. Suggested from ${spec.bedrooms ?? 3} bedrooms on ${spec.storeys === 2 ? 'two storeys' : 'one storey'}.`
        : 'Sets the walls and the slab. For example 24 x 30, or 7.2 x 9 m.',
      suggested: isHouse(spec) && !spec.footprint ? (() => {
        const plan = housePlanFor(spec)
        return footprintText({ widthMm: plan.widthMm, depthMm: plan.depthMm }, false)
      })() : '',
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
  if (key === 'wall-sizes') {
    const sizes = describeWallSizes(spec)
    return {
      id: key, step: 'framing', kind: 'walls',
      prompt: 'What is each kind of wall framed with?',
      because: 'Pick as many sizes as the job uses. The filled one is what new walls of that kind get; the others swap in with one tap on the wall, and every size goes on the cut list.',
      walls: { kinds: describeWallKinds(spec), material: spec.material === 'steel' ? 'steel' : 'wood' },
      suggested: JSON.stringify(sizes),
      current: spec.wallSizes ? JSON.stringify(sizes) : undefined,
    }
  }
  if (key === 'framing-inside') {
    return {
      id: key, step: 'framing', kind: 'choice',
      prompt: 'What are the inside walls framed with?',
      because: 'Bedroom, bath and closet walls. Same as outside makes it one size all through.',
      options: [
        { value: 'wood-2x4', label: '2x4' }, { value: 'wood-2x6', label: '2x6' }, { value: 'wood-2x8', label: '2x8' },
        { value: 'same', label: 'Same as outside' },
        ...(isApartment(spec) ? [{ value: 'all-same', label: 'Every wall same as outside' }] : []),
        { value: 'steel-2-1-2', label: 'Steel 2-1/2' }, { value: 'steel-3-5-8', label: 'Steel 3-5/8' }, { value: 'steel-6', label: 'Steel 6' },
      ],
      suggested: spec.material === 'steel' ? 'steel-3-5-8' : 'wood-2x4',
      current: spec.insideWalls,
    }
  }
  if (key === 'framing-party') {
    return {
      id: key, step: 'framing', kind: 'choice',
      prompt: 'What are the walls between suites and along the corridor framed with?',
      because: 'A double wall is two rows of studs with a 1" gap, so sound does not carry through the studs. The stairwell walls above the parkade match. Check the fire and sound rating of the one you pick.',
      options: [
        { value: 'wood-2x4-double', label: 'Double 2x4' }, { value: 'wood-2x4', label: '2x4' },
        { value: 'wood-2x6', label: '2x6' }, { value: 'wood-2x8', label: '2x8' },
        { value: 'same', label: 'Same as outside' },
        { value: 'steel-3-5-8-double', label: 'Double steel 3-5/8' }, { value: 'steel-6', label: 'Steel 6' },
      ],
      suggested: spec.material === 'steel' ? 'steel-3-5-8-double' : 'wood-2x4-double',
      current: spec.partyWalls,
    }
  }
  if (key === 'framing') {
    if (spec.material === 'steel' && !spec.steelWidth) {
      return {
        id: 'framing-steel', step: 'framing', kind: 'choice',
        prompt: 'Which steel stud?',
        because: 'The stud width sets the wall thickness.',
        options: [
          { value: '3-5/8', label: '3-5/8"' }, { value: '6', label: '6"' }, { value: '8', label: '8"' },
          { value: '2-1/2', label: '2-1/2"' }, { value: '1-5/8', label: '1-5/8"' },
        ],
        suggested: isApartment(spec) ? '6' : '3-5/8',
      }
    }
    if ((spec.studSize || spec.material === 'steel') && !spec.studSpacingIn) {
      return {
        id: 'framing-spacing', step: 'framing', kind: 'choice',
        prompt: 'Stud spacing?',
        because: 'Sets the stud count and where the sheathing breaks.',
        options: [{ value: '16', label: '16" OC' }, { value: '24', label: '24" OC' }, { value: '8', label: '8" OC' }],
        suggested: '16',
      }
    }
    if (spec.material !== 'steel' && !spec.studSize && spec.studSpacingIn) {
      return {
        id: 'framing-size', step: 'framing', kind: 'choice',
        prompt: 'What size are the outside walls?',
        because: 'Sets the wall thickness and the plates.',
        options: [
          { value: '2x4', label: '2x4' }, { value: '2x6', label: '2x6' }, { value: '2x8', label: '2x8' },
          { value: '2x10', label: '2x10' }, { value: '2x12', label: '2x12' },
        ],
        // Multi-family exteriors are usually 2x8.
        suggested: isApartment(spec) ? '2x8' : spec.buildingType && OUTBUILDING.test(spec.buildingType) ? '2x6' : '2x4',
      }
    }
    return {
      id: 'framing', step: 'framing', kind: 'choice',
      prompt: isApartment(spec) || isHouse(spec) ? 'What are the outside walls framed with?' : 'What are the walls framed with?',
      because: 'Sets the wall thickness, the stud count and the cut list.',
      options: [
        { value: '2x4@16', label: '2x4 @ 16' }, { value: '2x6@16', label: '2x6 @ 16' },
        { value: '2x8@16', label: '2x8 @ 16' }, { value: '2x6@24', label: '2x6 @ 24' },
        { value: 'steel3-5/8@16', label: 'Steel 3-5/8 @ 16' }, { value: 'steel6@16', label: 'Steel 6 @ 16' },
      ],
      // Multi-family exteriors are usually 2x8.
      suggested: isApartment(spec) ? '2x8@16' : '2x6@16',
      current: framingComplete(spec) ? framingValue(spec) : undefined,
    }
  }
  if (key === 'dig') {
    return {
      id: 'dig', step: 'floor', kind: 'choice',
      prompt: "What's the house dug for?",
      because: `Sets the excavation, the footings and the foundation walls. A basement is dug out to the footings under an 8' wall; a crawlspace or a slab goes to frost depth (${EXCAVATION.minDepthRef}, less where the building department allows).`,
      options: [
        { value: 'basement', label: 'Full basement' }, { value: 'crawlspace', label: 'Crawlspace' },
        { value: 'slab', label: 'Slab on grade' }, { value: 'none', label: 'No dig' },
      ],
      // What the floor already says, or would be suggested as: joists sit over a crawlspace.
      suggested: (spec.floor ?? suggestedFloor(spec)) === 'slab' ? 'slab' : 'crawlspace',
      current: spec.dig,
    }
  }
  if (key === 'dig-sides') {
    return {
      id: 'dig-sides', step: 'floor', kind: 'choice',
      prompt: 'How are the sides of the dig held?',
      because: `${EXCAVATION.sidesRef}. ${EXCAVATION.slopeRef}.`,
      options: [{ value: 'sloped', label: 'Sloped back' }, { value: 'shored', label: 'Shored' }],
      suggested: 'sloped',
      current: spec.digSides ?? 'sloped',
    }
  }
  if (key === 'dig-stage') {
    return {
      id: 'dig-stage', step: 'floor', kind: 'choice',
      prompt: 'Show the dig open or backfilled?',
      because: 'Open shows the footings, the walls and the drain tile in the hole. Backfilled puts the ground back against the walls, graded away from them.',
      options: [{ value: 'open', label: 'Dig open' }, { value: 'backfilled', label: 'Backfilled' }],
      suggested: 'open',
      current: spec.digStage ?? 'open',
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
    if (spec.roofType && !isFlatRoofType(spec.roofType) && spec.pitch === undefined) {
      return {
        id: 'roof-pitch', step: 'roof', kind: 'choice',
        prompt: 'What pitch?',
        because: 'Sets the rafter length and how high the ridge sits.',
        options: ['3', '4', '6', '8', '12'].map((p) => ({ value: p, label: `${p}/12` })),
        suggested: isHouse(spec) ? '6' : '4',
      }
    }
    return {
      id: 'roof', step: 'roof', kind: 'choice',
      prompt: 'What kind of roof?',
      because: 'Sets the rafters, the ridge and the gable ends.',
      options: [
        { value: 'gable', label: 'Gable' }, { value: 'hip', label: 'Hip' },
        { value: 'shed', label: 'Shed' }, { value: 'flat', label: 'Flat' },
        // The commercial one: a steel deck on steel joists (services/steelDeckRoof).
        { value: 'qdeck', label: 'Q-deck' },
      ],
      // A wood mid-rise is almost always a low-slope roof on trusses or joists.
      suggested: isApartment(spec) || (!isHouse(spec) && storeysOf(spec) >= 3) ? 'flat' : 'gable',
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
  if (id === 'style') {
    const v = value.trim()
    const bare = removeHouseStyle(spec)
    if (v === 'none' || !houseStyle(v as HouseStyleId)) return bare
    return applyHouseStyle(bare, v as HouseStyleId)
  }
  const next = answerOne(spec, id, value)
  // An answer overrules the style: what the user set is theirs now, so a
  // change of style later leaves it alone.
  if (next.styleFilled) {
    next.styleFilled = next.styleFilled.filter((k) => next[k] === spec[k])
  }
  return next
}

function answerOne(spec: DescribeSpec, id: string, value: string): DescribeSpec {
  const next: DescribeSpec = { ...spec, openings: spec.openings.map((o) => ({ ...o })), unclear: [...spec.unclear] }
  const v = value.trim()
  switch (id) {
    case 'footprint': {
      if (v === 'rect') { delete next.shape; delete next.outlineByHand; return next }
      if (v === 'draw') { next.outlineByHand = true; return next }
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
      const m = /^(2x(?:4|6|8|10|12)|steel([\d/-]+))@(8|16|24)$/.exec(v)
      if (!m) return next
      if (m[2]) { next.material = 'steel'; next.steelWidth = m[2] as SteelWidth; delete next.studSize }
      else { next.material = 'wood'; next.studSize = m[1] as DescribeSpec['studSize']; delete next.steelWidth }
      next.studSpacingIn = +m[3] as 8 | 16 | 24
      return next
    }
    case 'framing-inside':
      if (v === 'all-same') { next.insideWalls = 'same'; next.partyWalls = 'same' }
      else if (v === 'same' || getWallType(v)) next.insideWalls = v
      return next
    case 'framing-party': if (v === 'same' || getWallType(v)) next.partyWalls = v; return next
    case 'wall-sizes': {
      let raw: unknown
      try { raw = JSON.parse(v) } catch { return next }
      if (!raw || typeof raw !== 'object') return next
      const sizes: WallSizes = {}
      for (const [k, list] of Object.entries(raw as Record<string, unknown>)) {
        if (isWallKind(k) && Array.isArray(list)) { const c = cleanSizes(list); if (c.length) sizes[k] = c }
      }
      next.wallSizes = sizes
      // The outside walls' first size is the framing answer too.
      const out = getWallType(sizes.outside?.[0])
      if (out && !out.isMasonry && !out.doubleGapIn) {
        if (out.material === 'steel' && out.steelWidth) { next.material = 'steel'; next.steelWidth = out.steelWidth as SteelWidth; delete next.studSize }
        else if (out.material === 'wood') { next.material = 'wood'; next.studSize = out.studSize as DescribeSpec['studSize']; delete next.steelWidth }
      }
      return next
    }
    case 'framing-steel': next.steelWidth = v as SteelWidth; return next
    case 'framing-spacing': next.studSpacingIn = (+v === 24 ? 24 : +v === 8 ? 8 : 16); return next
    case 'framing-size': next.studSize = v as DescribeSpec['studSize']; next.material = 'wood'; return next
    case 'floor':
      next.floor = v as FloorType
      if (v !== 'joists') delete next.joistSize
      // The floor and the dig have to agree: a slab can't sit over a basement
      // or a crawlspace, and joists over a slab's trench leave the dig to ask.
      if (v === 'slab' && (next.dig === 'basement' || next.dig === 'crawlspace')) next.dig = 'slab'
      if ((v === 'joists' || v === 'i-joist') && next.dig === 'slab') delete next.dig
      return next
    case 'dig': {
      if (!(v in DIG_TEXT)) return next
      next.dig = v as DigKind
      // A basement or a crawlspace carries the main floor on joists; a slab is the floor.
      if ((v === 'basement' || v === 'crawlspace') && (!next.floor || next.floor === 'slab')) next.floor = 'joists'
      if (v === 'slab') { next.floor = 'slab'; delete next.joistSize }
      return next
    }
    case 'dig-sides': if (v === 'sloped' || v === 'shored') next.digSides = v as DigSides; return next
    case 'dig-stage': if (v === 'open' || v === 'backfilled') next.digStage = v as DigStage; return next
    case 'roof': next.roofType = v as RoofType; return next
    case 'roof-pitch': { const p = +v; if (p > 0 && p <= 24) next.pitch = p; return next }
    case 'storeys': next.storeys = v === '2' ? 2 : 1; return next
    case 'bedrooms': { const n = +v; if (n >= 1 && n <= 6) next.bedrooms = n; return next }
    case 'garage': {
      const n = +v
      if (n >= 0 && n <= 3) next.garage = { ...next.garage, cars: n as 0 | 1 | 2 | 3 }
      return next
    }
    case 'garage-side': next.garage = { ...next.garage, side: v === 'right' ? 'right' : 'left' }; return next
    case 'garage-setback': { const mm = +v; if (mm >= 0 && mm <= 3000) next.garage = { ...next.garage, setbackMm: mm }; return next }
    case 'front-wall': {
      if (v !== 'long' && v !== 'narrow') return next
      next.frontWall = v
      // A footprint is front wall first: turn it round so the front is the wall picked.
      const f = next.footprint
      if (f && frontWallOf(next) !== v && Math.abs(f.widthMm - f.depthMm) > 1) next.footprint = { widthMm: f.depthMm, depthMm: f.widthMm }
      return next
    }
    case 'entry': if (v === 'porch' || v === 'stoop' || v === 'door') next.entry = v; return next
    case 'layout': next.layout = v === 'shell' ? 'shell' : v === 'hand' ? 'hand' : 'rooms'; return next
    case 'apt-storeys': { const n = +v; if (n >= 1 && n <= 6) { next.aptStoreys = n; next.buildingType = next.buildingType ?? 'apartment' } return next }
    case 'podium':
      next.podium = v !== 'no'
      if (next.podium) next.groundFloor = v === 'yes' ? 'concrete' : 'steel'
      else { delete next.groundFloor; delete next.parkadeLevels }
      return next
    case 'parkade': {
      const n = +v
      if (n === 0) next.parkadeLevels = 0
      else if (n >= 1 && n <= 3) { next.parkadeLevels = n; next.podium = true }
      return next
    }
    case 'parkade-entrances': {
      const n = +v
      if (n >= 1 && n <= 3) next.parkadeEntrances = n
      return next
    }
    case 'parkade-doors': {
      if (v === 'plain') next.parkadeDoors = 'plain'
      else delete next.parkadeDoors
      return next
    }
    case 'parkade-ramps': {
      if (v === 'switchback' || v === 'split') next.parkadeRamps = v
      else delete next.parkadeRamps
      return next
    }
    case 'elevator-at': {
      if (v === 'centre') next.elevatorAt = 'centre'
      else delete next.elevatorAt
      return next
    }
    case 'apt-joint': {
      if (v === 'common') next.aptJoint = 'common'
      else delete next.aptJoint
      return next
    }
    case 'apt-entry': {
      if (v === 'vestibule' || v === 'lobby' || v === 'door') next.aptEntry = v
      return next
    }
    case 'sill-seal': {
      if (v === 'poly' || v === 'none') next.sillSeal = v
      else delete next.sillSeal
      return next
    }
    case 'shear-ties': {
      if (v === 'holdowns' || v === 'none') next.shearTies = v
      else delete next.shearTies
      return next
    }
    case 'apt-entry-wall': {
      if (v === 'end') next.aptEntryWall = 'end'
      else delete next.aptEntryWall
      return next
    }
    case 'stair-windows': {
      if (v === 'all') delete next.stairWindowFloors
      else if (/^\d$/.test(v)) next.stairWindowFloors = +v
      return next
    }
    case 'bldg-storeys': {
      const n = +v
      if (n >= 1 && n <= 6) {
        next.buildingStoreys = n
        // A multi-family building drawn by hand keeps its count here instead.
        if (next.aptStoreys !== undefined) next.aptStoreys = n
      }
      return next
    }
    case 'bldg-use': {
      if (v === 'open') { next.bldgUse = 'open'; return next }
      if (v !== 'suites') return next
      // Suites: the multi-family questions from here, the storeys carried over.
      next.buildingType = 'apartment'
      next.aptStoreys = Math.max(1, Math.min(6, storeysOf(spec)))
      delete next.buildingStoreys
      delete next.bldgUse
      if (next.shape && aptShapeOf(next.shape)) delete next.outlineByHand
      // Any other shape is drawn, and stays multi-family: suites were picked.
      // This used to fall back to the plain drawn shell, so picking Suites for
      // an odd shape did nothing at all.
      else if (next.shape) { next.aptDrawn = true; next.outlineByHand = true }
      return next
    }
    case 'apt-shape': {
      delete next.outlineByHand
      if (v === 'draw') {
        next.aptDrawn = true
        next.outlineByHand = true
        if (aptShapeOf(next.shape)) delete next.shape
        return next
      }
      delete next.aptDrawn
      if (v === 'L' || v === 'U' || v === 'T') next.shape = `${v.toLowerCase()} shaped`
      else delete next.shape
      return next
    }
    case 'suites': { const n = +v; if (n >= 2 && n <= 40) { next.suitesPerFloor = n; delete next.suitesTotal } return next }
  }
  if (id.startsWith('extra-')) {
    const x = id.slice('extra-'.length) as AptExtra
    const rest = (next.leaveOut ?? []).filter((k) => k !== x)
    const out = v === 'no' ? [...rest, x] : rest
    if (out.length) next.leaveOut = out
    else delete next.leaveOut
    return next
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
    studSpacingIn?: 8 | 16 | 24
    defaultStudSize?: '2x4' | '2x6'
    framingMaterial?: 'wood' | 'steel'
    steelWidth?: SteelWidth
    /** What the outside, inside and party walls are framed with, kept for walls drawn and suites laid out later. */
    outsideWallType?: string
    insideWallType?: string
    partyWallType?: string
    /** Every kind of wall's sizes (data/wallKinds), first is the default. */
    wallSizes?: WallSizes
  }
  /** Joist member for the floor areas, when not the drawn project's 2x10. */
  joistElement?: string
  /** The floor that was described, for a drawn outline (it is laid after the outline). */
  floor?: FloorType
  roof?: { element: string; pitch: string }
  openings: OpeningToPlace[]
  /**
   * The shape is not a rectangle: open the drawing tools instead of standing
   * walls. Everything else here (storeys, floor, roof, openings) is held and
   * applied when the drawn outline is framed.
   */
  drawOutline: boolean
  /** Storeys the outside walls are carried up, ground included. 1 when not said. */
  storeys?: number
  /**
   * A house: the laid-out plan (walls, doors, windows, stairs, the storey above,
   * the garage) and where the plan's origin lands on the sheet, in millimetres.
   * The store hangs these in place of `openings`.
   */
  house?: { plan: HouseLayout; originMm: { x: number; y: number }; storeys: 1 | 2; shearTies?: 'holdowns' | 'none' }
  /** A house's excavation (services/excavation), set on the job's settings. */
  excavation?: { dig: DigKind; sides: DigSides; stage: DigStage }
  /** A multi-family building, hung the same way: plan plus where its origin lands. */
  apartment?: { plan: ApartmentLayout; originMm: { x: number; y: number }; woodWallTypeKey: string; sillSeal?: 'gasket' | 'poly' | 'none'; shearTies?: 'rods' | 'holdowns' | 'none' }
  /**
   * A multi-family building whose outline is drawn by hand. Framing the
   * outline stands it on a podium (cast ground storey) when there is one,
   * carries it down the parkade levels below grade and up the wood storeys;
   * the suites are laid out space by space on the drawing (the ▦ Suite tool).
   */
  multiFamily?: { podium: boolean; parkadeLevels: number; woodStoreys: number; ground?: 'concrete' | 'steel' }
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

/** The outside walls' real stud depth, mm, off the member catalogue. */
function wallDepthMm(spec: DescribeSpec): number {
  const t = getWallType(wallTypeKey(spec))
  return (getMember(t?.studMemberId ?? 'sawn-2x6')?.depthIn ?? 5.5) * MM_PER_IN
}

function wallTypeKey(spec: DescribeSpec): string {
  if (spec.material === 'steel') {
    return { '1-5/8': 'steel-1-5-8', '2-1/2': 'steel-2-1-2', '3-5/8': 'steel-3-5-8', '6': 'steel-6', '8': 'steel-8' }[spec.steelWidth ?? '3-5/8']
  }
  return `wood-${spec.studSize ?? '2x6'}`
}

const ROOF_ELEMENT: Record<RoofType, string> = {
  gable: 'Gable', hip: 'Hip', shed: 'Shed', flat: 'Flat', gambrel: 'Gambrel', saltbox: 'Saltbox', truss: 'Truss', qdeck: 'Q-deck',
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
  if (isApartment(spec)) return toApartmentBuild(spec)
  if (isHouse(spec)) return toHouseBuild(spec)
  const FT = MM_PER_FT
  const fp = spec.footprint ?? { widthMm: 24 * FT, depthMm: 30 * FT }
  const drawOutline = !!spec.shape || !spec.footprint
  const floorMap: Record<FloorType, FloorChoice> = { slab: 'slab', joists: 'joists', 'i-joist': 'joists', skids: 'skids', none: 'none' }
  const kindName = houseStyle(spec.style)?.label ?? (spec.buildingType ? titleCase(spec.buildingType) : undefined)
  const name = kindName
    ? `${kindName} ${spec.footprint ? footprintText(spec.footprint, looksMetric(spec)) : ''}`.trim()
    : 'New project'

  // The sheet to draw on: never smaller than the plain Draw it sheet (40 x 30),
  // and room for a mid-rise when one was described (120 x 80).
  const big = storeysOf(spec) >= 3
  const pageW = Math.max(fp.widthMm, (big ? 120 : 40) * FT)
  const pageD = Math.max(fp.depthMm, (big ? 80 : 30) * FT)
  const drawn: DrawnProjectSpec = drawOutline
    ? {
        widthMm: fp.widthMm, depthMm: fp.depthMm, wallTypeKey: wallTypeKey(spec), floor: 'none', name,
        page: { originMm: { x: 0, y: 0 }, wMm: pageW, dMm: pageD }, blank: true,
      }
    : { widthMm: fp.widthMm, depthMm: fp.depthMm, wallTypeKey: wallTypeKey(spec), floor: spec.floor ? floorMap[spec.floor] : 'none', name }

  const config: DescribeBuild['config'] = {}
  if (spec.wallHeightMm) config.ceilingHeightM = spec.wallHeightMm / 1000
  if (spec.studSpacingIn) config.studSpacingIn = spec.studSpacingIn
  if (spec.material) config.framingMaterial = spec.material
  if (spec.studSize === '2x4' || spec.studSize === '2x6') config.defaultStudSize = spec.studSize
  if (spec.steelWidth) config.steelWidth = spec.steelWidth
  Object.assign(config, wallConfig(spec))

  const joistElement = spec.floor === 'i-joist' ? 'I-Joist'
    : spec.floor === 'joists' && spec.joistSize && spec.joistSize !== '2x10' ? spec.joistSize
      : undefined

  const roof = spec.roofType
    ? { element: ROOF_ELEMENT[spec.roofType], pitch: `${isFlatRoofType(spec.roofType) ? 0 : spec.pitch ?? 4}:12` }
    : undefined

  // Worked out for a drawn outline too: they are hung once it is framed.
  const openings: OpeningToPlace[] = []
  {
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
  return { drawn, config, joistElement, roof, openings, drawOutline, storeys: storeysOf(spec), floor: spec.floor }
}

function buildConfig(spec: DescribeSpec): DescribeBuild['config'] {
  const config: DescribeBuild['config'] = {}
  if (spec.wallHeightMm) config.ceilingHeightM = spec.wallHeightMm / 1000
  if (spec.studSpacingIn) config.studSpacingIn = spec.studSpacingIn
  if (spec.material) config.framingMaterial = spec.material
  if (spec.studSize === '2x4' || spec.studSize === '2x6') config.defaultStudSize = spec.studSize
  if (spec.steelWidth) config.steelWidth = spec.steelWidth
  return { ...config, ...wallConfig(spec) }
}

/** The walls, as the settings keep them: the three old picks and every kind's sizes. */
function wallConfig(spec: DescribeSpec): DescribeBuild['config'] {
  const wallSizes = describeWallSizes(spec)
  if (!(spec.studSize || spec.material === 'steel')) delete wallSizes.outside
  return {
    ...(spec.studSize || spec.material === 'steel' ? { outsideWallType: wallTypeKey(spec) } : {}),
    insideWallType: insideWallKey(spec),
    partyWallType: partyWallKey(spec),
    wallSizes,
  }
}

/** An apartment's: 9'-8" floor to floor unless a wall height was given (see APT_STOREY_M). */
function aptConfig(spec: DescribeSpec): DescribeBuild['config'] {
  return { ceilingHeightM: APT_CEILING_M, ...buildConfig(spec) }
}

/**
 * A house: the plan laid out, the garage as a wing, the storey above as walls
 * of its own. "Outside walls only" keeps the storeys, the garage and its doors
 * and the front door, and leaves the inside for the user to draw.
 */
function toHouseBuild(spec: DescribeSpec): DescribeBuild {
  const full = housePlanFor(spec)
  const rooms = spec.layout !== 'shell'
  const plan: HouseLayout = rooms ? full : {
    ...full,
    walls: full.walls.filter((w) => w.kind !== 'interior'),
    openings: full.openings.filter((o) => o.subtype === 'Garage' || o.label === 'Front door' || o.label === 'Garage side door'),
    rooms: [],
  }
  const floorMap: Record<FloorType, FloorChoice> = { slab: 'slab', joists: 'joists', 'i-joist': 'joists', skids: 'skids', none: 'none' }
  const storeys = spec.storeys ?? 1
  const metric = looksMetric(spec)
  const kind = houseStyle(spec.style)?.label ?? titleCase(spec.buildingType && HOUSE.test(spec.buildingType) ? spec.buildingType : 'house')
  const name = `${kind} ${footprintText({ widthMm: full.widthMm, depthMm: full.depthMm }, metric)}`
  const drawn: DrawnProjectSpec = {
    widthMm: full.widthMm, depthMm: full.depthMm,
    wings: full.garage ? [full.garage] : undefined,
    wallTypeKey: wallTypeKey(spec),
    floor: spec.floor ? floorMap[spec.floor] : 'joists',
    name,
  }
  // The sheet puts a plain margin round the whole footprint, garage included,
  // so the main box's corner moves over by the garage when it is on the left.
  const leftGarage = full.garageRect && full.garageRect.x1 < 0 ? -full.garageRect.x1 : 0
  const joistElement = spec.floor === 'i-joist' ? 'I-Joist'
    : spec.floor === 'joists' && spec.joistSize && spec.joistSize !== '2x10' ? spec.joistSize
      : undefined
  const roofType = spec.roofType ?? 'gable'
  const roof = { element: ROOF_ELEMENT[roofType], pitch: `${isFlatRoofType(roofType) ? 0 : spec.pitch ?? 6}:12` }
  return {
    drawn, config: buildConfig(spec), joistElement, roof, openings: [], drawOutline: false,
    house: { plan, originMm: { x: DRAWN_MARGIN_MM + leftGarage, y: DRAWN_MARGIN_MM }, storeys, shearTies: spec.shearTies === 'holdowns' ? 'holdowns' : 'none' },
    excavation: { dig: spec.dig ?? 'none', sides: spec.digSides ?? 'sloped', stage: spec.digStage ?? 'open' },
  }
}

/**
 * A multi-family building. The drawn project is the ground storey's outside
 * walls: cast concrete over a podium, the wood wall type otherwise. Its floor
 * is a slab; the storeys above, their floors and everything inside come from
 * the plan.
 */
function toApartmentBuild(spec: DescribeSpec): DescribeBuild {
  if (spec.aptDrawn) return toDrawnApartmentBuild(spec)
  const plan = apartmentPlanFor(spec)
  const metric = looksMetric(spec)
  const wood = wallTypeKey(spec)
  const shape = aptShapeOf(spec.shape)
  const name = `Apartment ${shape ? `${shape}-shaped ` : ''}${footprintText({ widthMm: plan.widthMm, depthMm: plan.depthMm }, metric)}`
  const main = plan.boxes?.[0] ?? { widthMm: plan.widthMm, depthMm: plan.depthMm }
  const drawn: DrawnProjectSpec = {
    widthMm: main.widthMm, depthMm: main.depthMm,
    ...(plan.boxes && plan.boxes.length > 1 ? { wings: plan.boxes.slice(1) } : {}),
    // The ground storey's outside walls: wood to grade, 6" steel stud, or cast.
    wallTypeKey: { wood, steel: 'steel-6', concrete: 'concrete' }[groundFloorOf(spec)],
    floor: 'slab',
    name,
  }
  const roofType = spec.roofType ?? 'flat'
  const roof = { element: ROOF_ELEMENT[roofType], pitch: `${isFlatRoofType(roofType) ? 0 : spec.pitch ?? 4}:12` }
  return {
    drawn, config: aptConfig(spec), roof, openings: [], drawOutline: false,
    apartment: { plan, originMm: { x: DRAWN_MARGIN_MM, y: DRAWN_MARGIN_MM }, woodWallTypeKey: wood, sillSeal: spec.sillSeal ?? 'gasket', shearTies: spec.shearTies ?? 'rods' },
  }
}

/**
 * A MULTI-FAMILY BUILDING YOU DRAW. Any outline, not only a bar, an L, a U or
 * a T: a blank sheet big enough for a mid-rise, the drawing tools open on it,
 * and Frame it stands the storeys (podium, parkade and wood) on what was drawn.
 */
function toDrawnApartmentBuild(spec: DescribeSpec): DescribeBuild {
  const FT = MM_PER_FT
  const podium = spec.podium !== false
  const parkadeLevels = podium ? Math.max(0, Math.min(3, spec.parkadeLevels ?? 0)) : 0
  const woodStoreys = Math.max(1, Math.min(6, spec.aptStoreys ?? 4))
  const w = 160 * FT, d = 110 * FT
  const roofType = spec.roofType ?? 'flat'
  return {
    drawn: {
      widthMm: w, depthMm: d, wallTypeKey: wallTypeKey(spec), floor: 'none',
      name: `Apartment ${spec.shape ? `${spec.shape} ` : ''}drawn by hand`.replace(/\s+/g, ' '),
      page: { originMm: { x: 0, y: 0 }, wMm: w, dMm: d }, blank: true,
    },
    config: aptConfig(spec),
    roof: { element: ROOF_ELEMENT[roofType], pitch: `${isFlatRoofType(roofType) ? 0 : spec.pitch ?? 4}:12` },
    openings: [],
    drawOutline: true,
    storeys: (podium ? 1 : 0) + woodStoreys,
    floor: 'slab',
    // Over a podium the ground storey is cast concrete or 6" steel stud, as asked.
    multiFamily: { podium, parkadeLevels, woodStoreys, ...(podium ? { ground: groundFloorOf(spec) === 'steel' ? 'steel' as const : 'concrete' as const } : {}) },
  }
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
