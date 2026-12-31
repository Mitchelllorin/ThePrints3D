import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { buildRoofByType } from '../../services/framingGeometry'
import { splitRoofAtRidge, poseRoofSplit, roofTypeSplits } from './roofSplit'

const opts = { lenX: 9, lenZ: 7, pitch: 0.5, ocM: 0.4064 }

function worldBoxOf(root: THREE.Object3D, match: (info: string) => boolean): THREE.Box3 {
  root.updateMatrixWorld(true)
  const b = new THREE.Box3()
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && match(String(o.userData.info ?? ''))) b.union(new THREE.Box3().setFromObject(o))
  })
  return b
}

describe('roof splits at the ridge', () => {
  it('parts a gable into two slopes and leaves the ridge board and gable ends', () => {
    const roof = buildRoofByType('gable', opts)
    const meshesBefore: THREE.Object3D[] = []
    roof.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshesBefore.push(o) })
    const before = worldBoxOf(roof, () => true)
    const split = splitRoofAtRidge(roof, { lenX: opts.lenX, lenZ: opts.lenZ, fallbackAxis: 'x' })
    expect(split).not.toBeNull()
    // 9 m by 7 m: the ridge runs the long way, along X.
    expect(split!.ridgeAxis).toBe('x')
    // Nothing lost, nothing moved while assembled.
    const meshesAfter: THREE.Object3D[] = []
    roof.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshesAfter.push(o) })
    expect(meshesAfter.length).toBe(meshesBefore.length)
    const after = worldBoxOf(roof, () => true)
    expect(after.min.distanceTo(before.min)).toBeLessThan(1e-6)
    expect(after.max.distanceTo(before.max)).toBeLessThan(1e-6)
    // Both slopes carry rafters; the ridge board and gable studs stay.
    const infos = (g: THREE.Object3D) => { const s: string[] = []; g.traverse((o) => { if ((o as THREE.Mesh).isMesh) s.push(String(o.userData.info)) }); return s }
    expect(infos(split!.plus).some((i) => i.startsWith('Rafter'))).toBe(true)
    expect(infos(split!.minus).some((i) => i.startsWith('Rafter'))).toBe(true)
    for (const g of [split!.plus, split!.minus]) {
      expect(infos(g).some((i) => /^Ridge board|^Gable/i.test(i))).toBe(false)
    }
  })

  it('opens the ridge when posed, and closes back exactly', () => {
    const roof = buildRoofByType('gable', opts)
    const split = splitRoofAtRidge(roof, { lenX: opts.lenX, lenZ: opts.lenZ, fallbackAxis: 'x' })!
    const plusRafters = () => { roof.updateMatrixWorld(true); return new THREE.Box3().setFromObject(split.plus, true) }
    const minusRafters = () => { roof.updateMatrixWorld(true); return new THREE.Box3().setFromObject(split.minus, true) }
    const gap0 = plusRafters().min.z - minusRafters().max.z
    const top0 = plusRafters().max.y
    poseRoofSplit(split, 1)
    const gap1 = plusRafters().min.z - minusRafters().max.z
    // The ridge edges part by well over a metre and rise.
    expect(gap1 - gap0).toBeGreaterThan(1.5)
    expect(plusRafters().max.y).toBeGreaterThan(top0)
    poseRoofSplit(split, 0)
    expect(Math.abs(plusRafters().min.z - minusRafters().max.z - gap0)).toBeLessThan(1e-6)
  })

  it('keeps trusses whole: a truss is one piece', () => {
    const truss = buildRoofByType('truss', opts)
    expect(splitRoofAtRidge(truss, { lenX: 9, lenZ: 7, fallbackAxis: 'x' })).toBeNull()
  })

  it('splits a hip and a ridge along Z', () => {
    const hip = buildRoofByType('hip', opts)
    expect(splitRoofAtRidge(hip, { lenX: 9, lenZ: 7, fallbackAxis: 'x' })).not.toBeNull()
    const zRoof = buildRoofByType('gable', { ...opts, lenX: 7, lenZ: 9 })
    expect(splitRoofAtRidge(zRoof, { lenX: 7, lenZ: 9, fallbackAxis: 'z' })!.ridgeAxis).toBe('z')
  })

  it('leaves flat and shed roofs whole', () => {
    expect(roofTypeSplits('flat', false)).toBe(false)
    expect(roofTypeSplits('shed', false)).toBe(false)
    expect(roofTypeSplits('gable', true)).toBe(false)
    expect(roofTypeSplits('gable', false)).toBe(true)
  })
})
