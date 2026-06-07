import type { WallTypePreset } from '../types'
import { buildAssembly } from '../services/constructionLogicEngine'

const THICKNESS_KEY = 'blueprint3d-last-wall-thickness'
const TYPE_KEY = 'blueprint3d-last-wall-type'
const LOAD_BEARING_KEY = 'blueprint3d-last-load-bearing'
const INTERNAL_KEY = 'blueprint3d-last-internal'
const HEIGHT_KEY = 'blueprint3d-last-wall-height-mm'
const FRAMING_KEY = 'blueprint3d-last-framing-system'
const STUD_SIZE_KEY = 'blueprint3d-last-stud-size'
const STUD_GAUGE_KEY = 'blueprint3d-last-stud-gauge'
const TRACK_TYPE_KEY = 'blueprint3d-last-track-type'
const TOP_PLATE_KEY = 'blueprint3d-last-top-plate-count'
const BOTTOM_PLATE_KEY = 'blueprint3d-last-bottom-plate-count'

export interface WallMemory {
  thicknessMm: number
  presetId: string
  loadBearing: boolean
  isInternal: boolean
  wallHeightMm: number
  framingSystem: 'wood-stud' | 'steel-stud' | 'masonry' | 'other'
  studSize: string
  studGauge: string
  trackType: string
  topPlateCount: number
  bottomPlateCount: number
}

function loadNumber(key: string, fallback: number): number {
  try {
    const v = localStorage.getItem(key)
    return v !== null ? parseFloat(v) : fallback
  } catch {
    return fallback
  }
}

function loadBool(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key)
    return v !== null ? v === 'true' : fallback
  } catch {
    return fallback
  }
}

const DEFAULTS: WallMemory = {
  thicknessMm: 90,
  presetId: 'stud-2x4',
  loadBearing: false,
  isInternal: true,
  wallHeightMm: 2743,
  framingSystem: 'wood-stud',
  studSize: '2x4 (3-5/8 in)',
  studGauge: '16 ga',
  trackType: 'Standard track',
  topPlateCount: 2,
  bottomPlateCount: 1,
}

let _cache: WallMemory | null = null

function get(): WallMemory {
  if (!_cache) {
    _cache = {
      thicknessMm: loadNumber(THICKNESS_KEY, DEFAULTS.thicknessMm),
      presetId: localStorage.getItem(TYPE_KEY) ?? DEFAULTS.presetId,
      loadBearing: loadBool(LOAD_BEARING_KEY, DEFAULTS.loadBearing),
      isInternal: loadBool(INTERNAL_KEY, DEFAULTS.isInternal),
      wallHeightMm: loadNumber(HEIGHT_KEY, DEFAULTS.wallHeightMm),
      framingSystem: (localStorage.getItem(FRAMING_KEY) as WallMemory['framingSystem']) ?? DEFAULTS.framingSystem,
      studSize: localStorage.getItem(STUD_SIZE_KEY) ?? DEFAULTS.studSize,
      studGauge: localStorage.getItem(STUD_GAUGE_KEY) ?? DEFAULTS.studGauge,
      trackType: localStorage.getItem(TRACK_TYPE_KEY) ?? DEFAULTS.trackType,
      topPlateCount: loadNumber(TOP_PLATE_KEY, DEFAULTS.topPlateCount),
      bottomPlateCount: loadNumber(BOTTOM_PLATE_KEY, DEFAULTS.bottomPlateCount),
    }
  }
  return _cache
}

function save(): void {
  if (!_cache) return
  try {
    localStorage.setItem(THICKNESS_KEY, String(_cache.thicknessMm))
    localStorage.setItem(TYPE_KEY, _cache.presetId)
    localStorage.setItem(LOAD_BEARING_KEY, String(_cache.loadBearing))
    localStorage.setItem(INTERNAL_KEY, String(_cache.isInternal))
    localStorage.setItem(HEIGHT_KEY, String(_cache.wallHeightMm))
    localStorage.setItem(FRAMING_KEY, _cache.framingSystem)
    localStorage.setItem(STUD_SIZE_KEY, _cache.studSize)
    localStorage.setItem(STUD_GAUGE_KEY, _cache.studGauge)
    localStorage.setItem(TRACK_TYPE_KEY, _cache.trackType)
    localStorage.setItem(TOP_PLATE_KEY, String(_cache.topPlateCount))
    localStorage.setItem(BOTTOM_PLATE_KEY, String(_cache.bottomPlateCount))
  } catch { /* ignore */ }
}

export function getWallMemory(): WallMemory {
  return { ...get() }
}

export function setWallMemory(memory: Partial<WallMemory>): void {
  const current = get()
  _cache = { ...current, ...memory }
  save()
}

export function setWallFromPreset(preset: WallTypePreset, loadBearing: boolean, isInternal: boolean): void {
  const assembly = buildAssembly({
    preset,
    loadBearing,
    isInternal,
  })

  setWallMemory({
    thicknessMm: assembly.thicknessMm,
    presetId: preset.id,
    loadBearing: assembly.loadBearing,
    isInternal: assembly.isInternal,
    wallHeightMm: assembly.heightMm,
    framingSystem: assembly.ruleset.framingSystem,
    studSize: assembly.ruleset.studSize ?? DEFAULTS.studSize,
    studGauge: assembly.ruleset.studGauge ?? DEFAULTS.studGauge,
    trackType: assembly.ruleset.trackType ?? DEFAULTS.trackType,
    topPlateCount: assembly.ruleset.topPlateCount ?? DEFAULTS.topPlateCount,
    bottomPlateCount: assembly.ruleset.bottomPlateCount ?? DEFAULTS.bottomPlateCount,
  })
}

export function getThicknessMm(): number {
  return get().thicknessMm
}

export function getPresetId(): string {
  return get().presetId
}

export function isLoadBearing(): boolean {
  return get().loadBearing
}

export function isInternal(): boolean {
  return get().isInternal
}

export function hasMemory(): boolean {
  try {
    return localStorage.getItem(THICKNESS_KEY) !== null
  } catch {
    return false
  }
}

export function clearWallMemory(): void {
  _cache = null
  try {
    localStorage.removeItem(THICKNESS_KEY)
    localStorage.removeItem(TYPE_KEY)
    localStorage.removeItem(LOAD_BEARING_KEY)
    localStorage.removeItem(INTERNAL_KEY)
    localStorage.removeItem(HEIGHT_KEY)
    localStorage.removeItem(FRAMING_KEY)
    localStorage.removeItem(STUD_SIZE_KEY)
    localStorage.removeItem(STUD_GAUGE_KEY)
    localStorage.removeItem(TRACK_TYPE_KEY)
    localStorage.removeItem(TOP_PLATE_KEY)
    localStorage.removeItem(BOTTOM_PLATE_KEY)
  } catch { /* ignore */ }
}
