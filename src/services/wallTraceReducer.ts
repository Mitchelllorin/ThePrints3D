import type { ParsedWall, Wall3D } from '../types'

export interface StrokePoint {
  x: number
  y: number
}

export interface WallTraceOptions {
  defaultThicknessPx?: number
  minLengthPx?: number
  snapToAngles?: boolean
  snapIncrementDeg?: number
}

export function reduceStrokeToWall(
  points: StrokePoint[],
  options: WallTraceOptions = {},
): ParsedWall | null {
  const {
    defaultThicknessPx = 8,
    minLengthPx = 12,
    snapToAngles = true,
    snapIncrementDeg = 45,
  } = options
  if (points.length < 2) return null

  const start = points[0]
  const end = points[points.length - 1]
  const dx = end.x - start.x
  const dy = end.y - start.y
  const length = Math.hypot(dx, dy)
  if (length < minLengthPx) return null

  let x2 = end.x
  let y2 = end.y
  if (snapToAngles) {
    const angle = Math.atan2(dy, dx)
    const deg = (angle * 180) / Math.PI
    const nearHorizontal = Math.abs(deg) <= 20 || Math.abs(Math.abs(deg) - 180) <= 20
    const nearVertical = Math.abs(Math.abs(deg) - 90) <= 20

    if (nearHorizontal) {
      y2 = start.y
    } else if (nearVertical) {
      x2 = start.x
    } else {
      // Diagonal support by snapping to a configurable angular increment.
      const snap = Math.round(deg / snapIncrementDeg) * snapIncrementDeg
      const rad = (snap * Math.PI) / 180
      x2 = start.x + Math.cos(rad) * length
      y2 = start.y + Math.sin(rad) * length
    }
  }

  return {
    x1: start.x,
    y1: start.y,
    x2,
    y2,
    thickness: defaultThicknessPx,
    source: 'user',
    detectionConfidence: 1,
  }
}

export interface TieInOptions {
  endpointSnapPx?: number
  segmentSnapPx?: number
  minLengthPx?: number
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  return dx * dx + dy * dy
}

function projectPointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { x: number; y: number; distanceSq: number } {
  const vx = x2 - x1
  const vy = y2 - y1
  const lenSq = vx * vx + vy * vy
  if (lenSq <= 1e-9) {
    return { x: x1, y: y1, distanceSq: distSq(px, py, x1, y1) }
  }
  const t = clamp01(((px - x1) * vx + (py - y1) * vy) / lenSq)
  const x = x1 + vx * t
  const y = y1 + vy * t
  return { x, y, distanceSq: distSq(px, py, x, y) }
}

function snapPointToWallNetwork(
  pt: StrokePoint,
  walls: ParsedWall[],
  endpointSnapPx: number,
  segmentSnapPx: number,
): StrokePoint {
  const endpointTolSq = endpointSnapPx * endpointSnapPx
  const segTolSq = segmentSnapPx * segmentSnapPx

  let bestEndpoint: StrokePoint | null = null
  let bestEndpointDistSq = Infinity
  for (const w of walls) {
    const d1 = distSq(pt.x, pt.y, w.x1, w.y1)
    if (d1 < bestEndpointDistSq) {
      bestEndpointDistSq = d1
      bestEndpoint = { x: w.x1, y: w.y1 }
    }
    const d2 = distSq(pt.x, pt.y, w.x2, w.y2)
    if (d2 < bestEndpointDistSq) {
      bestEndpointDistSq = d2
      bestEndpoint = { x: w.x2, y: w.y2 }
    }
  }
  if (bestEndpoint && bestEndpointDistSq <= endpointTolSq) {
    return bestEndpoint
  }

  let bestOnSeg: StrokePoint | null = null
  let bestSegDistSq = Infinity
  for (const w of walls) {
    const proj = projectPointToSegment(pt.x, pt.y, w.x1, w.y1, w.x2, w.y2)
    if (proj.distanceSq < bestSegDistSq) {
      bestSegDistSq = proj.distanceSq
      bestOnSeg = { x: proj.x, y: proj.y }
    }
  }
  if (bestOnSeg && bestSegDistSq <= segTolSq) {
    return bestOnSeg
  }

  return pt
}

export function tieInWallToNetwork(
  wall: ParsedWall,
  walls: ParsedWall[],
  options: TieInOptions = {},
): ParsedWall {
  const {
    endpointSnapPx = 14,
    segmentSnapPx = 10,
    minLengthPx = 8,
  } = options
  if (walls.length === 0) return wall

  const start = snapPointToWallNetwork({ x: wall.x1, y: wall.y1 }, walls, endpointSnapPx, segmentSnapPx)
  const end = snapPointToWallNetwork({ x: wall.x2, y: wall.y2 }, walls, endpointSnapPx, segmentSnapPx)
  const length = Math.hypot(end.x - start.x, end.y - start.y)
  if (length < minLengthPx) return wall

  return {
    ...wall,
    x1: start.x,
    y1: start.y,
    x2: end.x,
    y2: end.y,
  }
}

export function tieInWall3DToNetwork(
  wall: Omit<Wall3D, 'id'>,
  walls: Wall3D[],
  options: TieInOptions = {},
): Omit<Wall3D, 'id'> {
  if (walls.length === 0) return wall

  const toParsed = (item: Omit<Wall3D, 'id'>): ParsedWall => ({
    x1: item.start[0],
    y1: item.start[2],
    x2: item.end[0],
    y2: item.end[2],
    thickness: item.thickness,
    source: 'user',
    detectionConfidence: 1,
  })

  const tied = tieInWallToNetwork(toParsed(wall), walls.map((item) => toParsed(item)), options)
  return {
    ...wall,
    start: [tied.x1, wall.start[1], tied.y1],
    end: [tied.x2, wall.end[1], tied.y2],
  }
}

function overlap1D(a1: number, a2: number, b1: number, b2: number) {
  const left = Math.max(Math.min(a1, a2), Math.min(b1, b2))
  const right = Math.min(Math.max(a1, a2), Math.max(b1, b2))
  return right - left
}

function areConflicting(a: ParsedWall, b: ParsedWall): boolean {
  const aHoriz = Math.abs(a.y2 - a.y1) <= Math.abs(a.x2 - a.x1)
  const bHoriz = Math.abs(b.y2 - b.y1) <= Math.abs(b.x2 - b.x1)
  if (aHoriz !== bHoriz) return false

  const axisDelta = aHoriz ? Math.abs(a.y1 - b.y1) : Math.abs(a.x1 - b.x1)
  const thicknessAllowance = Math.max(a.thickness, b.thickness, 8)
  if (axisDelta > thicknessAllowance * 1.5) return false

  const runOverlap = aHoriz
    ? overlap1D(a.x1, a.x2, b.x1, b.x2)
    : overlap1D(a.y1, a.y2, b.y1, b.y2)
  return runOverlap > 8
}

export function mergeAutoAndUserWalls(
  autoWalls: ParsedWall[],
  userWalls: ParsedWall[],
): ParsedWall[] {
  if (userWalls.length === 0) return autoWalls
  const filteredAuto = autoWalls.filter((a) => !userWalls.some((u) => areConflicting(a, u)))
  return [...filteredAuto, ...userWalls]
}
