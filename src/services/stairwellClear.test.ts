/**
 * The stairwell is open floor to floor: nothing the floor or the ceiling under
 * it draws may hang inside a stair opening at head height, or walk mode stops
 * you halfway up the flight (a flush beam through a house stairwell, the
 * resilient channel of an apartment ceiling across the stair shaft).
 */
import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { buildCeiling, buildFloorJoists, cutBeamsAtOpenings, type FloorHole } from './framingGeometry'
import type { FloorSupportPlan } from './floorSupports'

const HOLE: FloorHole = { x: 0.5, z: -0.4, w: 1.0, d: 3.2 }

/** Meshes whose plan footprint overlaps the hole by more than 1 cm. */
function inHole(g: THREE.Object3D, h: FloorHole): string[] {
  g.updateMatrixWorld(true)
  const hits: string[] = []
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    const b = new THREE.Box3().setFromObject(o)
    const ox = Math.min(b.max.x, h.x + h.w / 2) - Math.max(b.min.x, h.x - h.w / 2)
    const oz = Math.min(b.max.z, h.z + h.d / 2) - Math.max(b.min.z, h.z - h.d / 2)
    if (ox > 0.01 && oz > 0.01) hits.push(String(o.userData.info ?? o.userData.label ?? '?'))
  })
  return hits
}

describe('ceilings stop at a stair opening', () => {
  it('board on resilient channel leaves the opening clear', () => {
    const g = buildCeiling({ lenX: 6, lenZ: 9, ocM: 0.406, boardT: 0.0159, joist: { width: 0, depth: 0, color: '#fff' }, channels: { ocM: 0.406 }, holes: [HOLE] })
    expect(inHole(g, HOLE)).toEqual([])
    // ...and it is still a ceiling everywhere else.
    expect(g.children.some((c) => String(c.userData.info).startsWith('Resilient channel'))).toBe(true)
    expect(g.children.some((c) => String(c.userData.info).startsWith('Ceiling drywall'))).toBe(true)
  })
  it('joisted ceiling leaves the opening clear', () => {
    const g = buildCeiling({ lenX: 6, lenZ: 9, ocM: 0.406, holes: [HOLE] })
    expect(inHole(g, HOLE)).toEqual([])
  })
})

describe('a flush beam does not run through a stairwell', () => {
  // Joists span X (the short way), so a beam runs along Z at x = 0.4,
  // straight through the opening.
  const plan: FloorSupportPlan = {
    spanAlongX: true, maxSpanM: 4, bearings: [],
    beams: [{ s: 0.4, p0: -4.5, p1: 4.5, plies: 2, widthM: 0.089, depthM: 0.235, posts: [-0.3], spanM: 3, label: 'LVL 1-3/4 × 9-1/4, 2-ply' }],
  }
  it('stops the beam at the opening framing and posts its new ends', () => {
    const g = buildFloorJoists({ lenX: 6, lenZ: 9, element: '2x10', ocM: 0.406, holes: [HOLE], supports: plan })
    expect(inHole(g, HOLE)).toEqual([])
    const beams = g.children.filter((c) => String(c.userData.label).startsWith('Flush beam'))
    expect(beams.length).toBeGreaterThan(0)
    const posts = g.children.filter((c) => c.userData.label === 'Beam post')
    // The post that stood in the stairwell is gone; one under each new end.
    expect(posts.length).toBe(2)
  })
  it('leaves a beam that misses the opening alone', () => {
    const away = { ...plan, beams: [{ ...plan.beams[0], s: -2 }] }
    expect(cutBeamsAtOpenings(away, [{ s0: 0, s1: 1, p0: -2, p1: 1.2, out: 0.08 }])).toEqual(away)
  })
})
