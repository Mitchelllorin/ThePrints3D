/**
 * SUITE LAYERS — pull a multi-family floor apart the way the prints do.
 *
 * Mitchell, 14 Dec 2026: "the party walls and the suite, the interior walls in
 * the suite, the passage doors, the suite entry doors, the patio doors, the
 * balconies, it's all got to be in there, so that we can pull it apart and
 * layer it out and in."
 *
 * And, the same day: "pick a floor pick a suite and look at something like say
 * even a bulkhead or sprinkler head in that suite", so the bulkheads and the
 * sprinkler heads are a layer each too.
 *
 * Each of those is an On/Off of its own in the Layers panel. This says which
 * of them a wall or a placed object belongs to; the layers that draw them ask
 * it. Pure: no React, no store.
 */
import type { ParsedWall, PlacedObject } from '../types'

/** The On/Off flags, in UI settings. */
export interface SuiteLayerFlags {
  partyWallsVisible: boolean
  insideWallsVisible: boolean
  entryDoorsVisible: boolean
  passageDoorsVisible: boolean
  patioDoorsVisible: boolean
  kitchensVisible: boolean
  bathFixturesVisible: boolean
  balconiesVisible: boolean
  bulkheadsVisible: boolean
  sprinklersVisible: boolean
}

export const SUITE_LAYERS_ON: SuiteLayerFlags = {
  partyWallsVisible: true,
  insideWallsVisible: true,
  entryDoorsVisible: true,
  passageDoorsVisible: true,
  patioDoorsVisible: true,
  kitchensVisible: true,
  bathFixturesVisible: true,
  balconiesVisible: true,
  bulkheadsVisible: true,
  sprinklersVisible: true,
}

export type SuiteWallPart = 'party' | 'inside' | null

/**
 * A rated wall between suites, or between a suite and the corridor or a stair:
 * a party wall. A non-bearing wall inside: a suite's own wall. The shell, the
 * podium and bearing walls belong to no suite layer and always show.
 */
export function wallPart(w: Pick<ParsedWall, 'fireSeparation' | 'wallRole'>): SuiteWallPart {
  if (w.fireSeparation) return /podium/i.test(w.fireSeparation) ? null : 'party'
  if (w.wallRole === 'interior-non-bearing') return 'inside'
  return null
}

const BATH = new Set(['toilet', 'bathtub', 'bathroom-sink', 'shower'])
const KITCHEN = new Set([
  'kitchen-sink', 'refrigerator', 'stove', 'range-hood', 'dishwasher',
  'base-cabinet', 'upper-cabinet', 'tall-cabinet', 'kitchen-counter',
  'washer', 'dryer', 'stacked-washer-dryer', 'water-heater',
])

export type SuiteObjectPart = 'entry' | 'passage' | 'patio' | 'kitchen' | 'bath' | 'bulkhead' | 'sprinkler' | null

/** Which suite layer a placed object is on, if any. Windows are on none. */
export function objectPart(o: Pick<PlacedObject, 'type' | 'subtype'>): SuiteObjectPart {
  if (o.type === 'door') {
    if (o.subtype === 'Suite Entry (20 min)') return 'entry'
    // The way out to the balcony, slider or single swing, is the patio layer.
    if (o.subtype === 'Patio Slider' || o.subtype === 'Balcony Door') return 'patio'
    if (o.subtype === 'Garage' || o.subtype === 'Hinged Double') return null
    return 'passage'
  }
  if (o.type === 'suite-entry-door') return 'entry'
  if (o.type === 'patio-door' || o.type === 'balcony-door') return 'patio'
  if (o.type === 'closet-door') return 'passage'
  if (o.type === 'bulkhead') return 'bulkhead'
  if (o.type === 'sprinkler-head') return 'sprinkler'
  if (BATH.has(o.type)) return 'bath'
  if (KITCHEN.has(o.type)) return 'kitchen'
  return null
}

export function wallShown(w: Pick<ParsedWall, 'fireSeparation' | 'wallRole'>, f: SuiteLayerFlags): boolean {
  const p = wallPart(w)
  if (p === 'party') return f.partyWallsVisible
  if (p === 'inside') return f.insideWallsVisible
  return true
}

export function objectShown(o: Pick<PlacedObject, 'type' | 'subtype'>, f: SuiteLayerFlags): boolean {
  switch (objectPart(o)) {
    case 'entry': return f.entryDoorsVisible
    case 'passage': return f.passageDoorsVisible
    case 'patio': return f.patioDoorsVisible
    case 'kitchen': return f.kitchensVisible
    case 'bath': return f.bathFixturesVisible
    case 'bulkhead': return f.bulkheadsVisible
    case 'sprinkler': return f.sprinklersVisible
    default: return true
  }
}

/** True when every suite layer is on: nothing to filter. */
export function allSuiteLayersOn(f: SuiteLayerFlags): boolean {
  return (Object.keys(SUITE_LAYERS_ON) as Array<keyof SuiteLayerFlags>).every((k) => f[k] !== false)
}
