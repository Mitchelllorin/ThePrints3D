import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { buildSource, groundAt, pushOut, floorsAt, sliceAt, worldTriangles, type TriSource } from './walkCollision'

/** An axis-aligned box's triangles, from its min and max corners. */
function boxTris(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Float32Array {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0)
  const m = new THREE.Mesh(g)
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  m.updateMatrixWorld()
  return worldTriangles(m)
}

function world(...boxes: Float32Array[]): TriSource[] {
  return boxes.map((b) => buildSource(b)!).filter(Boolean)
}

const seen = new Set<number>()
const R = 0.22          // body radius
const LO = 0.35         // knee band starts this far over the feet
const HI = 1.75

describe('walk collision', () => {
  it('stands on a floor deck', () => {
    const w = world(boxTris(-5, -0.019, -5, 5, 0, 5))
    expect(groundAt(w, 0, 0, 0.12, 0.35, seen)).toBeCloseTo(0, 5)
  })

  it('finds nothing over open ground', () => {
    const w = world(boxTris(-5, -0.019, -5, 5, 0, 5))
    expect(groundAt(w, 20, 20, 0.12, 0.35, seen)).toBeNull()
  })

  it('stops at a stud wall even between the studs', () => {
    // 2x4 studs at 16" centres: 38 mm wide, 368 mm clear between them, 89 mm deep.
    const studs: Float32Array[] = []
    for (let i = -6; i <= 6; i++) {
      const x = i * 0.406
      studs.push(boxTris(x - 0.019, 0, 1.0, x + 0.019, 2.4, 1.089))
    }
    const w = world(...studs)
    // Walk straight at the bay between two studs.
    let x = 0.203, z = 0
    for (let step = 0; step < 100; step++) {
      z += 0.05
      ;[x, z] = pushOut(w, x, z, R, LO, HI, seen)
    }
    expect(z).toBeLessThan(1.0)
  })

  it('goes through a door rough opening', () => {
    // A wall with a 32" door: rough opening about 34" (0.864 m) wide.
    const ro = 0.864
    const w = world(
      boxTris(-4, 0, 1, -ro / 2, 2.4, 1.089),
      boxTris(ro / 2, 0, 1, 4, 2.4, 1.089),
      boxTris(-ro / 2, 2.07, 1, ro / 2, 2.4, 1.089), // header
    )
    let x = 0, z = 0
    for (let step = 0; step < 80; step++) {
      z += 0.05
      ;[x, z] = pushOut(w, x, z, R, LO, HI, seen)
    }
    expect(z).toBeGreaterThan(3)
  })

  it('slides along a wall hit at an angle', () => {
    const w = world(boxTris(-10, 0, 1, 10, 2.4, 1.2))
    let x = 0, z = 0
    for (let step = 0; step < 60; step++) {
      x += 0.05; z += 0.05
      ;[x, z] = pushOut(w, x, z, R, LO, HI, seen)
    }
    expect(z).toBeLessThan(1)
    expect(x).toBeGreaterThan(2.5)
  })

  it('climbs a code stair one tread at a time', () => {
    // 7-3/4" max riser (services/stairs MAX_RISER_M), 10" treads.
    const riser = 0.19685, tread = 0.254
    const boxes = [boxTris(-3, -0.02, -3, 3, 0, 0)]
    for (let i = 0; i < 13; i++) boxes.push(boxTris(-0.45, 0, i * tread, 0.45, (i + 1) * riser, (i + 1) * tread))
    const w = world(...boxes)
    let x = 0, z = -1, feet = 0
    for (let step = 0; step < 200; step++) {
      z += 0.03
      ;[x, z] = pushOut(w, x, z, R, feet + LO, feet + HI, seen)
      const g = groundAt(w, x, z, 0.12, feet + LO, seen)
      if (g !== null) feet = g
    }
    expect(feet).toBeCloseTo(13 * riser, 3)
  })

  it('walks up a parkade ramp', () => {
    // A ramp rising 1.2 m over 10 m.
    const shape = new THREE.BufferGeometry()
    shape.setAttribute('position', new THREE.Float32BufferAttribute([
      -2, 0, 0, 2, 0, 0, 2, 1.2, 10,
      -2, 0, 0, 2, 1.2, 10, -2, 1.2, 10,
    ], 3))
    const m = new THREE.Mesh(shape)
    m.updateMatrixWorld()
    const w = world(worldTriangles(m))
    let feet = 0
    for (let z = 0; z <= 10; z += 0.05) {
      const g = groundAt(w, 0, z, 0.12, feet + LO, seen)
      if (g !== null) feet = g
    }
    expect(feet).toBeCloseTo(1.2, 1)
  })

  it('will not step up onto a counter', () => {
    const w = world(boxTris(-1, -0.02, -3, 1, 0, 3), boxTris(-1, 0, 1, 1, 0.9, 1.6))
    let x = 0, z = 0, feet = 0
    for (let step = 0; step < 60; step++) {
      z += 0.05
      ;[x, z] = pushOut(w, x, z, R, feet + LO, feet + HI, seen)
      const g = groundAt(w, x, z, 0.12, feet + LO, seen)
      if (g !== null) feet = g
    }
    expect(feet).toBeCloseTo(0, 3)
    expect(z).toBeLessThan(1)
  })

  it('lists the floors of a stack of storeys', () => {
    // Three decks 3 m apart, each 0.3 m deep.
    const w = world(
      boxTris(-5, -0.3, -5, 5, 0, 5),
      boxTris(-5, 2.7, -5, 5, 3.0, 5),
      boxTris(-5, 5.7, -5, 5, 6.0, 5),
    )
    const f = floorsAt(w, 0, 0, 2.0, seen)
    expect(f.map((y) => Math.round(y * 100) / 100)).toEqual([0, 3, 6])
  })

  it('reads instanced copies', () => {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), undefined, 2)
    im.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0.5, 0))
    im.setMatrixAt(1, new THREE.Matrix4().makeTranslation(5, 0.5, 0))
    im.updateMatrixWorld()
    const w = world(worldTriangles(im))
    expect(groundAt(w, 5, 0, 0.1, 2, seen)).toBeCloseTo(1, 5)
  })

  it('cuts a plan of the walls at a set height, and leaves the floor out', () => {
    // A 3 m room's two side walls 140 mm thick on a deck, cut at 1.2 m.
    const w = world(
      boxTris(-2, -0.019, -2, 2, 0, 2),
      boxTris(-1.5, 0, -1.5, -1.36, 2.4, 1.5),
      boxTris(1.36, 0, -1.5, 1.5, 2.4, 1.5),
    )
    const seg = sliceAt(w, 1.2, -3, -3, 3, 3, seen)
    expect(seg.length).toBeGreaterThan(0)
    expect(seg.length % 4).toBe(0)
    // Every cut lies on a wall face, never out on the open deck.
    for (let i = 0; i < seg.length; i += 2) {
      expect(Math.abs(seg[i])).toBeGreaterThanOrEqual(1.36 - 1e-6)
      expect(Math.abs(seg[i])).toBeLessThanOrEqual(1.5 + 1e-6)
    }
    // Above the walls there is nothing to draw.
    expect(sliceAt(w, 3, -3, -3, 3, 3, seen)).toHaveLength(0)
  })
})
