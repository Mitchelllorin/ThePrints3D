import { detectWalls as heuristicDetect } from './wallDetector'
import { detectWallsWithAI } from './aiWallDetector'
import { filterText } from './textFilter'
import { extractSeedFromTraces } from './seedDetector'
import { classifyWallType, pxToMm, type DrywallConfig } from './wallTypeClassifier'
import type { ParsedWall, UserTrace, SeedWall, WallType } from '../types'

export interface IntegratedOptions {
  drywall?: DrywallConfig
  userTraces?: UserTrace[]
  wallTypes?: WallType[]
  scaleMmPerPx?: number | null
}

export interface IntegratedResult {
  walls: ParsedWall[]
  debug: {
    heuristicCount: number
    lenientCount: number
    fallbackCount: number
    aiCount: number
    seedCount: number
    consensusCount: number
  }
}

const PARAM_SETS = [
  { label: 'standard', edgeThreshold: 34, minWallLengthPx: 70, minWallThicknessPx: 3, maxWallThicknessPx: 60, requirePairedEdges: true, mergeGapPx: 4 },
  { label: 'lenient', edgeThreshold: 30, minWallLengthPx: 55, minWallThicknessPx: 2, maxWallThicknessPx: 72, requirePairedEdges: false, mergeGapPx: 6 },
  { label: 'fallback', edgeThreshold: 20, minWallLengthPx: 38, minWallThicknessPx: 2, maxWallThicknessPx: 120, requirePairedEdges: false, mergeGapPx: 8 },
]

function wallsToMapKey(w: ParsedWall): string {
  const ax = Math.round(w.x1 / 4)
  const ay = Math.round(w.y1 / 4)
  const bx = Math.round(w.x2 / 4)
  const by = Math.round(w.y2 / 4)
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)].join(',')
}

function wallOverlap(a: ParsedWall, b: ParsedWall): number {
  const aHoriz = Math.abs(a.y2 - a.y1) < Math.abs(a.x2 - a.x1)
  const bHoriz = Math.abs(b.y2 - b.y1) < Math.abs(b.x2 - b.x1)
  if (aHoriz !== bHoriz) return 0
  if (aHoriz) {
    const yDist = Math.abs(a.y1 - b.y1)
    if (yDist > Math.max(a.thickness, b.thickness, 8) * 2) return 0
    const left = Math.max(Math.min(a.x1, a.x2), Math.min(b.x1, b.x2))
    const right = Math.min(Math.max(a.x1, a.x2), Math.max(b.x1, b.x2))
    const overlap = right - left
    if (overlap <= 0) return 0
    const aLen = Math.abs(a.x2 - a.x1)
    const bLen = Math.abs(b.x2 - b.x1)
    return overlap / Math.min(aLen, bLen)
  } else {
    const xDist = Math.abs(a.x1 - b.x1)
    if (xDist > Math.max(a.thickness, b.thickness, 8) * 2) return 0
    const top = Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2))
    const bottom = Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2))
    const overlap = bottom - top
    if (overlap <= 0) return 0
    const aLen = Math.abs(a.y2 - a.y1)
    const bLen = Math.abs(b.y2 - b.y1)
    return overlap / Math.min(aLen, bLen)
  }
}

function mergeParallel(a: ParsedWall, b: ParsedWall): ParsedWall {
  const aHoriz = Math.abs(a.y2 - a.y1) < Math.abs(a.x2 - a.x1)
  if (aHoriz) {
    const midY = (a.y1 + b.y1) / 2
    return {
      x1: Math.min(a.x1, b.x1),
      y1: midY,
      x2: Math.max(a.x2, b.x2),
      y2: midY,
      thickness: Math.round((a.thickness + b.thickness) / 2),
      source: 'auto',
      detectionConfidence: Math.max(a.detectionConfidence ?? 0.5, b.detectionConfidence ?? 0.5),
    }
  } else {
    const midX = (a.x1 + b.x1) / 2
    return {
      x1: midX,
      y1: Math.min(a.y1, b.y1),
      x2: midX,
      y2: Math.max(a.y2, b.y2),
      thickness: Math.round((a.thickness + b.thickness) / 2),
      source: 'auto',
      detectionConfidence: Math.max(a.detectionConfidence ?? 0.5, b.detectionConfidence ?? 0.5),
    }
  }
}

function computeConfidence(
  heuristicVotes: number,
  aiVotes: number,
  seedMatch: boolean,
  length: number,
): number {
  let conf = 0.3
  conf += heuristicVotes * 0.2
  conf += aiVotes * 0.3
  if (seedMatch) conf += 0.25
  conf += Math.min(length / 500, 0.15)
  return Math.min(1, conf)
}

function isPhotoFile(fileType: string): boolean {
  return fileType.startsWith('image/')
}

export async function detectWallsIntegrated(
  imageData: ImageData,
  options: IntegratedOptions = {},
): Promise<IntegratedResult> {
  const { drywall = 'single-layer', userTraces = [], scaleMmPerPx: scale } = options

  const cleanedImageData = filterText(imageData)

  const paramSets = PARAM_SETS.map((p) => ({
    ...p,
    edgeThreshold: isPhotoFile('image/png') ? Math.max(16, p.edgeThreshold - 4) : p.edgeThreshold,
  }))

  const heuristicResults: { walls: ParsedWall[]; label: string }[] = []
  for (const params of paramSets) {
    const result = heuristicDetect(cleanedImageData, params)
    const walls: ParsedWall[] = result.walls.map((w) => ({
      ...w,
      detectionConfidence: (w.detectionConfidence ?? 0.65) + (params.label === 'standard' ? 0.1 : 0),
      source: 'auto' as const,
    }))
    heuristicResults.push({ walls, label: params.label })
  }

  const standardWalls = heuristicResults.find((r) => r.label === 'standard')?.walls ?? []
  const lenientWalls = heuristicResults.find((r) => r.label === 'lenient')?.walls ?? []
  const fallbackWalls = heuristicResults.find((r) => r.label === 'fallback')?.walls ?? []

  let aiWalls: ParsedWall[] = []
  try {
    const aiResult = await detectWallsWithAI(cleanedImageData)
    if (aiResult && aiResult.walls.length > 0) {
      aiWalls = aiResult.walls
    }
  } catch {}

  let seeds: SeedWall[] = []
  if (userTraces.length >= 2) {
    seeds = extractSeedFromTraces(userTraces)
  }

  const consensusMap = new Map<string, {
    wall: ParsedWall
    heuristicVotes: number
    aiVotes: number
    seedMatch: boolean
    sources: Set<string>
  }>()

  function addToConsensus(w: ParsedWall, source: string, isHeuristic: boolean, isAI: boolean) {
    const key = wallsToMapKey(w)
    const existing = consensusMap.get(key)
    if (existing) {
      if (isHeuristic) existing.heuristicVotes++
      if (isAI) existing.aiVotes++
      existing.sources.add(source)
      existing.wall.thickness = Math.round((existing.wall.thickness + w.thickness) / 2)
      existing.wall.detectionConfidence = Math.max(existing.wall.detectionConfidence ?? 0, w.detectionConfidence ?? 0)
    } else {
      consensusMap.set(key, {
        wall: { ...w },
        heuristicVotes: isHeuristic ? 1 : 0,
        aiVotes: isAI ? 1 : 0,
        seedMatch: false,
        sources: new Set([source]),
      })
    }
  }

  for (const w of standardWalls) addToConsensus(w, 'heuristic-std', true, false)
  for (const w of lenientWalls) addToConsensus(w, 'heuristic-lenient', true, false)
  for (const w of fallbackWalls) addToConsensus(w, 'heuristic-fallback', true, false)
  for (const w of aiWalls) addToConsensus(w, 'ai', false, true)

  for (const entry of consensusMap.values()) {
    const w = entry.wall
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
    const hasSeed = seeds.some((s) => {
      const seedLen = Math.hypot(s.x2 - s.x1, s.y2 - s.y1)
      if (seedLen < 10) return false
      const cx = (s.x1 + s.x2) / 2
      const cy = (s.y1 + s.y2) / 2
      const px = (w.x1 + w.x2) / 2
      const py = (w.y1 + w.y2) / 2
      return Math.hypot(cx - px, cy - py) < Math.max(len, seedLen) * 0.5 + 20
    })
    entry.seedMatch = hasSeed
    entry.wall.detectionConfidence = computeConfidence(
      entry.heuristicVotes,
      entry.aiVotes,
      hasSeed,
      len,
    )
  }

  const mergePairs: [string, string][] = []
  const entries = Array.from(consensusMap.entries())
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const [, a] = entries[i]
      const [, b] = entries[j]
      const overlap = wallOverlap(a.wall, b.wall)
      if (overlap > 0.4) {
        mergePairs.push([entries[i][0], entries[j][0]])
      }
    }
  }
  for (const [keyA, keyB] of mergePairs) {
    const a = consensusMap.get(keyA)
    const b = consensusMap.get(keyB)
    if (!a || !b) continue
    const mergedWall = mergeParallel(a.wall, b.wall)
    mergedWall.detectionConfidence = Math.max(a.wall.detectionConfidence ?? 0.5, b.wall.detectionConfidence ?? 0.5)
    mergedWall.thickness = Math.round((a.wall.thickness + b.wall.thickness) / 2)
    consensusMap.set(keyA, {
      wall: mergedWall,
      heuristicVotes: a.heuristicVotes + b.heuristicVotes,
      aiVotes: a.aiVotes + b.aiVotes,
      seedMatch: a.seedMatch || b.seedMatch,
      sources: new Set([...a.sources, ...b.sources]),
    })
    consensusMap.delete(keyB)
  }

  const effectiveScale = scale ?? null
  let resultWalls = Array.from(consensusMap.values())
    .filter((e) => {
      const len = Math.hypot(e.wall.x2 - e.wall.x1, e.wall.y2 - e.wall.y1)
      if (len < 20) return false
      if (e.heuristicVotes === 0 && e.aiVotes === 0) return false
      const minConf = e.seedMatch ? 0.25 : 0.3
      if ((e.wall.detectionConfidence ?? 0) < minConf) return false
      return true
    })
    .map((e) => {
      const w = e.wall
      const finishedMm = effectiveScale ? pxToMm(w.thickness, effectiveScale) : null
      let classified: Partial<ParsedWall> = {}
      if (finishedMm !== null) {
        const c = classifyWallType(finishedMm, drywall)
        classified = {
          wallType: c.type,
          framingMm: c.framingMm,
          finishedMm: c.finishedMm,
          typeConfidence: c.confidence,
        }
      } else {
        classified = { wallType: 'unknown' }
      }
      return {
        ...w,
        ...classified,
        detectionConfidence: e.wall.detectionConfidence ?? 0.65,
      }
    })

  if (resultWalls.length === 0 && seeds.length > 0) {
    resultWalls = seeds.map((s) => ({
      x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2,
      thickness: s.thicknessPx,
      source: 'user' as const,
      detectionConfidence: s.confidence,
    }))
  }

  return {
    walls: resultWalls,
    debug: {
      heuristicCount: standardWalls.length,
      lenientCount: lenientWalls.length,
      fallbackCount: fallbackWalls.length,
      aiCount: aiWalls.length,
      seedCount: seeds.length,
      consensusCount: resultWalls.length,
    },
  }
}
