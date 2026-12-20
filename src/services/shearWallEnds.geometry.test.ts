import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { buildWallFraming, FLOOR_ASSEMBLY_H, SUBFLOOR_T } from './framingGeometry'
import { ROD_GAP_M } from './shearWallEnds'

const meshes = (g: THREE.Object3D, test: (m: THREE.Mesh) => boolean) => {
  const out: THREE.Mesh[] = []
  g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && test(m)) out.push(m) })
  return out
}
const base = { length: 6, height: 2.75, thickness: 0.184, spacingM: 0.4064 }

describe('shear wall end posts in 3D', () => {
  it('frames an 8-stud post from the end in, split round a rod in a 6" gap', () => {
    const g = buildWallFraming({ ...base, packs: [{ atM: 0, studs: 8, point: true, end: 'start', tie: 'rods', tieIn: 1 }] })
    const posts = meshes(g, (m) => m.userData.member === 'endpost').map((m) => m.position.x).sort((a, b) => a - b)
    expect(posts).toHaveLength(8)
    // Three outboard, then the gap the rod stands in, then five inboard.
    const gap = posts[3] - posts[2] - 0.038
    expect(gap).toBeCloseTo(ROD_GAP_M, 2)
    const rods = meshes(g, (m) => m.userData.member === 'tie' && /tie-down rod/.test(String(m.userData.info)))
    expect(rods).toHaveLength(1)
    expect(rods[0].position.x).toBeGreaterThan(posts[2])
    expect(rods[0].position.x).toBeLessThan(posts[3])
  })

  it('puts a squash block under the post, down through the floor it stands on', () => {
    const g = buildWallFraming({ ...base, packs: [{ atM: 0, studs: 4, point: true, end: 'end', tie: 'holdowns', tieIn: 0.75, squash: true }] })
    const blocks = meshes(g, (m) => /squash block/.test(String(m.userData.info)))
    expect(blocks).toHaveLength(1)
    const box = new THREE.Box3().setFromObject(blocks[0])
    expect(box.max.y).toBeCloseTo(-SUBFLOOR_T, 3)
    expect(box.min.y).toBeCloseTo(-FLOOR_ASSEMBLY_H, 3)
    // A holdown, not a rod: the post is solid and the holdown is on its face.
    expect(meshes(g, (m) => /Holdown, bolted/.test(String(m.userData.info)))).toHaveLength(1)
  })

  it('leaves the rod out of the second row of a double party wall', () => {
    const g = buildWallFraming({ ...base, thickness: 0.27, doubleGapM: 0.025, packs: [{ atM: 0, studs: 4, point: true, end: 'start', tie: 'rods', tieIn: 0.75 }] })
    expect(meshes(g, (m) => /tie-down rod/.test(String(m.userData.info)))).toHaveLength(1)
  })

  it('puts a squash block under a pack carried down from a beam', () => {
    const g = buildWallFraming({ ...base, packs: [{ atM: 3, studs: 3, point: true, squash: true }] })
    const blocks = meshes(g, (m) => /squash block/.test(String(m.userData.info)))
    expect(blocks).toHaveLength(1)
    expect(blocks[0].userData.member).toBe('point')
  })
})
