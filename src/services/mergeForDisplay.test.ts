import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { buildWallFraming, buildWallDrywall, buildFloorJoists, buildFloorDeck } from './framingGeometry'
import { countMeshes, disposeMerged, isHeavyModel, mergeForDisplay } from './mergeForDisplay'

const worldBox = (o: THREE.Object3D) => {
  o.updateMatrixWorld(true)
  return new THREE.Box3().setFromObject(o)
}
const verts = (o: THREE.Object3D) => {
  let n = 0
  o.traverse((m) => { if (m instanceof THREE.Mesh && m.visible) n += (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) })
  return n
}

describe('mergeForDisplay', () => {
  it('draws a whole framed wall as one mesh per material, in the same place', () => {
    const wall = buildWallFraming({
      length: 6, height: 2.44, thickness: 0.089,
      openings: [{ centerM: 3, widthM: 0.9, type: 'door' }],
    })
    wall.userData.level = 2
    wall.userData.explodeAxis = [0, 0, 1]
    expect(countMeshes(wall)).toBeGreaterThan(20)

    const merged = mergeForDisplay(wall, { info: 'Exterior wall framing', layer: 'framing' })
    expect(countMeshes(merged)).toBeLessThanOrEqual(2)
    // Same shape: nothing moved, nothing lost.
    const a = worldBox(wall), b = worldBox(merged)
    expect(b.min.distanceTo(a.min)).toBeLessThan(1e-6)
    expect(b.max.distanceTo(a.max)).toBeLessThan(1e-6)
    expect(verts(merged)).toBe(verts(wall))
    // The explode still knows which floor it is on and which way it comes off.
    expect(merged.userData.level).toBe(2)
    expect(merged.userData.explodeAxis).toEqual([0, 0, 1])
    const mesh = merged.children[0] as THREE.Mesh
    expect(mesh.userData.info).toBe('Exterior wall framing')
    expect(mesh.userData.layer).toBe('framing')
    // Shares the wall's own material, so ghosting it shows on the merged piece.
    const mats = new Set<THREE.Material>()
    wall.traverse((o) => { if (o instanceof THREE.Mesh) mats.add(o.material as THREE.Material) })
    expect(mats.has(mesh.material as THREE.Material)).toBe(true)
    disposeMerged(merged)
  })

  it('leaves hidden members out and uses where a member rests, not where it was pulled to', () => {
    const g = new THREE.Group()
    const mat = new THREE.MeshStandardMaterial()
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat)
    const hidden = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat)
    hidden.visible = false
    hidden.position.set(50, 0, 0)
    const pulled = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat)
    pulled.userData.basePos = new THREE.Vector3(2, 0, 0)
    pulled.position.set(9, 0, 0)
    g.add(a, hidden, pulled)
    const merged = mergeForDisplay(g)
    expect(countMeshes(merged)).toBe(1)
    const box = worldBox(merged)
    expect(box.max.x).toBeCloseTo(2.5)
    expect(box.min.x).toBeCloseTo(-0.5)
  })

  it('collapses drywall sheets, joists and deck sheets too', () => {
    for (const g of [
      buildWallDrywall({ length: 8, height: 2.44, thickness: 0.14 }),
      buildFloorJoists({ lenX: 20, lenZ: 12, element: 'I-Joist', ocM: 0.406 }),
      buildFloorDeck({ lenX: 20, lenZ: 12 }),
    ]) {
      const before = countMeshes(g)
      const merged = mergeForDisplay(g)
      expect(before).toBeGreaterThan(10)
      expect(countMeshes(merged)).toBeLessThanOrEqual(4)
      const a = worldBox(g), b = worldBox(merged)
      expect(b.min.distanceTo(a.min)).toBeLessThan(1e-6)
      expect(b.max.distanceTo(a.max)).toBeLessThan(1e-6)
    }
  })

  it('only big buildings are drawn merged — a house keeps every stick', () => {
    expect(isHeavyModel(21)).toBe(false)
    expect(isHeavyModel(216)).toBe(true)
  })
})
