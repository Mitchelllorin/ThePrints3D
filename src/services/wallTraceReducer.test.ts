import { describe, expect, it } from 'vitest'
import { mergeAutoAndUserWalls, reduceStrokeToWall, tieInWall3DToNetwork, tieInWallToNetwork } from './wallTraceReducer'
import type { ParsedWall } from '../types'

describe('reduceStrokeToWall', () => {
  it('snaps mostly horizontal strokes to horizontal walls', () => {
    const wall = reduceStrokeToWall([
      { x: 10, y: 20 },
      { x: 80, y: 24 },
    ])
    expect(wall).not.toBeNull()
    expect(wall!.y2).toBeCloseTo(wall!.y1)
    expect(wall!.source).toBe('user')
    expect(wall!.detectionConfidence).toBe(1)
  })

  it('returns null for tiny strokes', () => {
    const wall = reduceStrokeToWall([
      { x: 10, y: 20 },
      { x: 14, y: 22 },
    ])
    expect(wall).toBeNull()
  })

  it('keeps free angle when snapping is disabled', () => {
    const wall = reduceStrokeToWall(
      [
        { x: 10, y: 10 },
        { x: 70, y: 45 },
      ],
      { snapToAngles: false },
    )
    expect(wall).not.toBeNull()
    expect(wall!.x2).toBe(70)
    expect(wall!.y2).toBe(45)
  })
})

describe('mergeAutoAndUserWalls', () => {
  it('keeps user walls and removes conflicting auto walls', () => {
    const autoWalls: ParsedWall[] = [
      { x1: 10, y1: 20, x2: 100, y2: 20, thickness: 6, source: 'auto', detectionConfidence: 0.8 },
      { x1: 10, y1: 60, x2: 100, y2: 60, thickness: 6, source: 'auto', detectionConfidence: 0.8 },
    ]
    const userWalls: ParsedWall[] = [
      { x1: 15, y1: 22, x2: 95, y2: 22, thickness: 8, source: 'user', detectionConfidence: 1 },
    ]
    const merged = mergeAutoAndUserWalls(autoWalls, userWalls)
    expect(merged.some((w) => w.source === 'user')).toBe(true)
    expect(merged.some((w) => w.y1 === 60)).toBe(true)
    expect(merged.some((w) => w.y1 === 20)).toBe(false)
  })
})

describe('tieInWallToNetwork', () => {
  it('snaps endpoints to nearby existing wall endpoints', () => {
    const existing: ParsedWall[] = [
      { x1: 0, y1: 0, x2: 100, y2: 0, thickness: 8, source: 'auto', detectionConfidence: 0.9 },
    ]
    const wall: ParsedWall = {
      x1: 102,
      y1: 2,
      x2: 102,
      y2: 80,
      thickness: 8,
      source: 'user',
      detectionConfidence: 1,
    }
    const tied = tieInWallToNetwork(wall, existing)
    expect(tied.x1).toBe(100)
    expect(tied.y1).toBe(0)
  })

  it('snaps near-wall endpoint to segment centerline', () => {
    const existing: ParsedWall[] = [
      { x1: 0, y1: 0, x2: 100, y2: 0, thickness: 8, source: 'auto', detectionConfidence: 0.9 },
    ]
    const wall: ParsedWall = {
      x1: 55,
      y1: 7,
      x2: 55,
      y2: 80,
      thickness: 8,
      source: 'user',
      detectionConfidence: 1,
    }
    const tied = tieInWallToNetwork(wall, existing)
    expect(tied.x1).toBeCloseTo(55)
    expect(tied.y1).toBeCloseTo(0)
  })
})

describe('tieInWall3DToNetwork', () => {
  it('snaps 3D wall endpoints to nearby existing wall endpoints', () => {
    const existing = [
      { id: 'a', start: [0, 0, 0] as [number, number, number], end: [100, 0, 0] as [number, number, number], height: 2.7, thickness: 0.15, color: '#fff', layer: 'structure' as const, type: 'stud' as const },
    ]
    const wall = {
      start: [102, 0, 2] as [number, number, number],
      end: [102, 0, 80] as [number, number, number],
      height: 2.7,
      thickness: 0.15,
      color: '#fff',
      layer: 'structure' as const,
      type: 'stud' as const,
    }
    const tied = tieInWall3DToNetwork(wall, existing)
    expect(tied.start[0]).toBe(100)
    expect(tied.start[2]).toBe(0)
  })
})
