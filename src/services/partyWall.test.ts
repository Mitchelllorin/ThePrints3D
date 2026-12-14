/**
 * PARTY WALLS: two 2x4 walls side by side with an air gap, framed as one wall
 * (Mitchell, 14 Dec 2026: "a party wall between suites ... or the hallway from
 * the suites, is usually 2 rows of a 2x4 wall ... with an air gap").
 */
import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { buildWallFraming } from './framingGeometry'
import { wallFramingSpec, renderWallThicknessM } from './constructionCode'
import { wallTypeDepthM } from '../data/members'
import { swapFraming } from './framingSwap'

const IN = 0.0254

/** Every stud in a built wall: the full-height members, by where they sit across the wall. */
function studZs(g: THREE.Group, height: number): number[] {
  g.updateMatrixWorld(true)
  const zs: number[] = []
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    const b = new THREE.Box3().setFromObject(o)
    if (b.max.y - b.min.y > height * 0.8) zs.push(+((b.min.z + b.max.z) / 2).toFixed(4))
  })
  return zs
}

describe('a double 2x4 party wall', () => {
  it('is 8" overall: two 3-1/2" rows and a 1" gap', () => {
    expect(renderWallThicknessM({ framingType: 'wood-2x4-double' })).toBeCloseTo(8 * IN, 3)
    expect(wallTypeDepthM('wood-2x4-double')).toBeCloseTo(8 * IN, 3)
    expect(wallFramingSpec('wood-2x4-double').doubleGapIn).toBe(1)
    expect(wallTypeDepthM('steel-3-5-8-double')).toBeCloseTo(8.25 * IN, 3)
  })

  it('frames two rows of studs with clear air between them, and twice the studs of one wall', () => {
    const height = 2.4
    const single = buildWallFraming({ length: 4, height, thickness: 3.5 * IN })
    const double = buildWallFraming({ length: 4, height, thickness: 8 * IN, doubleGapM: 1 * IN })
    const zs = studZs(double, height)
    expect(zs.length).toBe(2 * studZs(single, height).length)
    const rowA = zs.filter((z) => z < 0), rowB = zs.filter((z) => z > 0)
    expect(rowA.length).toBe(rowB.length)
    // Row centres sit 4-1/2" apart: half a row each side of a 1" gap.
    expect(Math.max(...rowB) - Math.min(...rowA)).toBeCloseTo(4.5 * IN, 3)
    // Nothing spans the gap.
    double.updateMatrixWorld(true)
    double.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      const b = new THREE.Box3().setFromObject(o)
      expect(b.min.z < -0.4 * IN && b.max.z > 0.4 * IN).toBe(false)
    })
  })

  it('frames each row of a door opening in both rows', () => {
    const height = 2.4
    const g = buildWallFraming({ length: 4, height, thickness: 8 * IN, doubleGapM: 1 * IN, openings: [{ centerM: 2, widthM: 1, type: 'door' }] })
    const headers: number[] = []
    g.updateMatrixWorld(true)
    g.traverse((o) => { if (o instanceof THREE.Mesh && /header/i.test(String(o.userData.info))) headers.push(new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).z) })
    expect(headers.some((z) => z < 0) && headers.some((z) => z > 0)).toBe(true)
  })

  it('stays a party wall when its floor goes steel, and back', () => {
    expect(swapFraming('wood-2x4-double', 'steel')).toBe('steel-3-5-8-double')
    expect(swapFraming('steel-3-5-8-double', 'wood')).toBe('wood-2x4-double')
  })
})
