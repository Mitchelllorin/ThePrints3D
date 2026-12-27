import { describe, expect, it } from 'vitest'
import { backToWall, faceAwayYaw, snapTurn, WALL_FACE_M } from './planPlacement'

// A wall along the world X axis at z = 0, drawn one way and then the other.
const east = { ax: -5, az: 0, bx: 5, bz: 0 }
const west = { ax: 5, az: 0, bx: -5, bz: 0 }
const front = (yaw: number) => ({ x: Math.sin(yaw), z: Math.cos(yaw) })

describe('back to the wall', () => {
  it('faces into the room whichever way the wall was drawn', () => {
    for (const wall of [east, west]) {
      // Standing on the +Z side: the front must point +Z, away from the wall.
      expect(front(faceAwayYaw(wall, 1, 1.2)).z).toBeCloseTo(1, 6)
      // On the -Z side: the front points -Z.
      expect(front(faceAwayYaw(wall, 1, -1.2)).z).toBeCloseTo(-1, 6)
    }
  })

  it('slides a piece dropped near a wall flush onto the wall face', () => {
    const d = 0.7
    const p = backToWall(2, 0.8, d, [west])!
    expect(p).not.toBeNull()
    expect(p.x).toBeCloseTo(2, 6)
    expect(p.z).toBeCloseTo(WALL_FACE_M + d / 2, 6)
    expect(front(p.rotationY).z).toBeCloseTo(1, 6)
  })

  it('leaves a piece in the middle of the room where it was dropped', () => {
    expect(backToWall(0, 3, 0.7, [east])).toBeNull()
  })

  it('snaps a hand turn to 15 degrees, or square to a wall nearby', () => {
    const deg = (r: number) => Math.round((r * 180) / Math.PI * 1000) / 1000
    expect(deg(snapTurn((47 * Math.PI) / 180))).toBe(45)
    expect(deg(snapTurn((88 * Math.PI) / 180))).toBe(90)
    // A wall at 10 degrees: a turn near 100 lands square to it, at exactly 100.
    expect(deg(snapTurn((97 * Math.PI) / 180, [(10 * Math.PI) / 180]))).toBe(100)
  })
})
