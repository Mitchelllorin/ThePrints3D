/**
 * Exterior finishes: brick and block laid as units in running bond, trim and
 * flashing on their own layers, and the outside finish chosen per wall or per
 * floor (Mitchell, 14 Dec 2026).
 */
import { describe, it, expect, vi } from 'vitest'
import * as THREE from 'three'
vi.mock('./pdfRasterizer', () => ({ rasterizePDF: vi.fn(), rasterizeImage: vi.fn(), rasterizeFile: vi.fn() }))
import { claddingSpec, CLADDING_OPTIONS, CLADDING_FACE } from './constructionCode'
import { buildWallCladding, buildWallFlashing, veneerTexture } from './framingGeometry'
import { useAppStore } from '../store/useAppStore'
import { parseDescription } from './describe/parseDescription'
import { answerQuestion, nextQuestion, toBuild } from './describe/describePlan'

const meshes = (g: THREE.Object3D) => {
  const out: THREE.Mesh[] = []
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh) })
  return out
}
const layers = (g: THREE.Object3D) => new Set(meshes(g).map((m) => m.userData.layer as string))
const base = { length: 6, height: 2.44, standoff: 0.11, outward: 1 as const }
const window1 = { centerM: 3, widthM: 1.2, type: 'window' as const, sillM: 0.9, heightM: 1.1 }

describe('masonry veneer', () => {
  it('brick is laid as units, not as lap courses', () => {
    const brick = claddingSpec('brick-veneer')!
    expect(brick.exposureM).toBeNull()
    expect(brick.unit).toBeDefined()
    const g = buildWallCladding({ ...base, spec: brick })
    expect(g.userData.courseCount).toBe(0)
    const mat = meshes(g)[0].material as THREE.MeshStandardMaterial
    expect(mat.map).toBeInstanceOf(THREE.DataTexture)
  })

  it('concrete block veneer is offered, stands on a ledge, and shows as concrete on the solid wall', () => {
    const block = claddingSpec('block-veneer')!
    expect(block.needsLedge).toBe(true)
    expect(block.gapM).toBeGreaterThan(0)
    expect(block.unit!.w).toBeGreaterThan(claddingSpec('brick-veneer')!.unit!.w)
    expect(CLADDING_OPTIONS.some((o) => o.value === 'block-veneer')).toBe(true)
    expect(CLADDING_FACE['block-veneer']).toBe('concrete')
  })

  it('one unit of the bond spans one brick along the wall', () => {
    const spec = claddingSpec('brick-veneer')!
    const g = buildWallCladding({ ...base, spec })
    const m = meshes(g)[0]
    const uv = m.geometry.getAttribute('uv')
    const pos = m.geometry.getAttribute('position')
    // Two corners along the wall face: the change in u per metre is one tile per unit width.
    let i0 = 0, i1 = 0
    for (let i = 0; i < pos.count; i++) {
      if (pos.getX(i) < pos.getX(i0)) i0 = i
      if (pos.getX(i) > pos.getX(i1)) i1 = i
    }
    const du = Math.abs(uv.getX(i1) - uv.getX(i0))
    const dx = Math.abs(pos.getX(i1) - pos.getX(i0))
    expect(du / dx).toBeCloseTo(1 / spec.unit!.w, 1)
  })

  it('the bond texture is made once and shared', () => {
    const spec = claddingSpec('block-veneer')!
    expect(veneerTexture(spec)).toBe(veneerTexture(spec))
    expect(veneerTexture(claddingSpec('vinyl-lap')!)).toBeNull()
  })
})

describe('trim on its own layer', () => {
  it('casing and corner boards are trim, and can be left off', () => {
    const spec = claddingSpec('fiber-cement-lap')!
    const withTrim = buildWallCladding({ ...base, spec, openings: [window1] })
    expect(layers(withTrim).has('trim')).toBe(true)
    expect(layers(withTrim).has('cladding')).toBe(true)
    const without = buildWallCladding({ ...base, spec, openings: [window1], trim: false })
    expect(layers(without).has('trim')).toBe(false)
    expect(layers(without).has('cladding')).toBe(true)
  })
})

describe('flashing', () => {
  it('puts a drip cap over each window, a Z-flashing at the floor line and base flashing at the bottom', () => {
    const g = buildWallFlashing({ length: 6, height: 2.74, face: 0.15, outward: 1, openings: [window1], floorLine: true, base: true })
    expect([...layers(g)]).toEqual(['flashing'])
    const infos = new Set(meshes(g).map((m) => m.userData.info as string))
    expect(infos).toEqual(new Set(['Head flashing (drip cap) over window', 'Floor-line Z-flashing', 'Base flashing']))
    expect(g.userData.runM as number).toBeGreaterThan(12)
    for (const m of meshes(g)) expect(m.position.z).toBeGreaterThan(0.15)
  })

  it('a wall with nothing to flash draws nothing', () => {
    const g = buildWallFlashing({ length: 6, height: 2.74, face: 0.15, outward: -1 })
    expect(meshes(g).length).toBe(0)
  })
})

describe('the outside finish per wall and per floor', () => {
  const s = () => useAppStore.getState()
  function describeAndBuild(text: string) {
    let spec = parseDescription(text)
    for (let i = 0; i < 40; i++) { const q = nextQuestion(spec); if (!q) break; spec = answerQuestion(spec, q.id, q.suggested || q.options?.[0]?.value || '') }
    s().clearWorkspace()
    s().buildFromDescription(toBuild(spec))
  }
  const outside = (lv: number) => s().drawings[0].parsedWalls.filter((w) => w.source === 'user' && (w.level ?? 0) === lv && (w.wallRole ?? 'exterior-bearing').startsWith('exterior'))

  it('a whole floor takes brick in one press, and one undo puts it back', () => {
    describeAndBuild('4 storey apartment building')
    const id = s().drawings[0].id
    const before = outside(0).map((w) => w.cladding)
    const n = s().setFloorCladding(id, 0, 'brick-veneer')
    expect(n).toBeGreaterThan(0)
    expect(outside(0).every((w) => w.cladding === 'brick-veneer' && w.exteriorMaterial === 'brick')).toBe(true)
    expect(outside(1).some((w) => w.cladding === 'brick-veneer')).toBe(false)
    // Inside walls are left alone.
    expect(s().drawings[0].parsedWalls.filter((w) => (w.level ?? 0) === 0 && !(w.wallRole ?? 'exterior-bearing').startsWith('exterior')).some((w) => w.cladding)).toBe(false)
    s().undo()
    expect(outside(0).map((w) => w.cladding)).toEqual(before)
  })
})
