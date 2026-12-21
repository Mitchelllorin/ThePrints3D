import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { rafterFor, hipValleyFor, birdsmouth, specifiedSnowKPa, snowColumnFor, SURREY_SNOW, DEFAULT_ROOF_SNOW_KPA } from './rafterSizing'
import { buildGableRoof, buildRoofByType } from './framingGeometry'

const OC16 = 0.4064

describe('rafter span table (NBC 9.23.4.2.-F/-G, S-P-F No.1/No.2)', () => {
  it('frames Surrey from the 2.0 kPa column', () => {
    const s = specifiedSnowKPa(SURREY_SNOW.ssKPa, SURREY_SNOW.srKPa, 10)
    expect(s).toBeCloseTo(1.62, 2)
    expect(snowColumnFor(s)).toBe(2.0)
    expect(DEFAULT_ROOF_SNOW_KPA).toBe(2.0)
  })

  it('never takes a specified load under 1 kPa, and uses Cb 0.45 on a narrow roof', () => {
    expect(specifiedSnowKPa(0.5, 0.1, 10)).toBe(1)
    expect(specifiedSnowKPa(2.4, 0.3, 4)).toBeCloseTo(0.45 * 2.4 + 0.3, 6)
  })

  it('picks the smallest size whose table span reaches', () => {
    // 2x8 at 16" under 2.0 kPa spans 4.64 m; past it a 2x10 (5.82 m).
    expect(rafterFor(4.6, OC16, 2.0).label).toBe('2x8')
    expect(rafterFor(4.7, OC16, 2.0).label).toBe('2x10')
    // The same 4.7 m under 1.5 kPa stays a 2x8 (5.11 m).
    expect(rafterFor(4.7, OC16, 1.5).label).toBe('2x8')
    // 24" on centre reads the 610 mm column: 2x8 under 2.0 kPa is 3.89 m.
    expect(rafterFor(4.0, 0.6096, 2.0).label).toBe('2x10')
  })

  it('reads a load between two columns from the higher one', () => {
    expect(rafterFor(4.7, OC16, 1.62).label).toBe('2x10')
  })

  it('flags a span past the table instead of drawing an undersized rafter', () => {
    const r = rafterFor(9, OC16, 2.0)
    expect(r.beyondTable).toBe(true)
    expect(r.label).toBe('2x12')
  })

  it('makes hips and valleys at least 50 mm deeper than the commons (9.23.14.6)', () => {
    expect(hipValleyFor(0.184).label).toBe('2x10')
    expect(hipValleyFor(0.140).label).toBe('2x10') // a 2x8 is only 44 mm deeper
    expect(hipValleyFor(0.089).label).toBe('2x6')
  })
})

describe('birdsmouth', () => {
  it('keeps the seat a third of the way up the plumb cut, and no longer than the plate', () => {
    const b = birdsmouth(0.184, 6 / 12, 0.140)
    expect(b.heelM).toBeLessThanOrEqual(b.plumbM / 3 + 1e-9)
    expect(b.seatM).toBeLessThanOrEqual(0.140 + 1e-9)
    expect(b.hapM).toBeCloseTo(b.plumbM - b.heelM, 9)
    expect(b.bearingOk).toBe(true)
  })

  it('shortens the seat on a steep roof to hold the 1/3 rule', () => {
    const b = birdsmouth(0.184, 12 / 12, 0.140)
    expect(b.seatM).toBeLessThan(0.140)
    expect(b.heelM).toBeCloseTo(b.plumbM / 3, 9)
  })
})

describe('gable roof sized and seated', () => {
  const rafters = (g: THREE.Object3D) => {
    const out: THREE.Mesh[] = []
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh && String(o.userData.info).startsWith('Rafter')) out.push(o as THREE.Mesh) })
    return out
  }

  it('labels the rafters with the size the span needs', () => {
    // 9.6 m wide: 4.8 m level span, past a 2x8 under 2.0 kPa.
    const g = buildGableRoof({ lenX: 9.6, lenZ: 12, pitch: 0.5, ocM: OC16, overhangM: 0.4 })
    expect(rafters(g)[0].userData.info).toContain('2x10')
    const light = buildGableRoof({ lenX: 9.6, lenZ: 12, pitch: 0.5, ocM: OC16, overhangM: 0.4, snowKPa: 1.0 })
    expect(rafters(light)[0].userData.info).toContain('2x8')
  })

  it('stands the seat on the plate: once lifted, nothing of a rafter sits under the plate inside the wall', () => {
    const roof = buildRoofByType('gable', { lenX: 8, lenZ: 12, pitch: 0.5, ocM: OC16, overhangM: 0.4 })
    roof.updateMatrixWorld(true)
    const r = rafters(roof)[0]
    const pos = r.geometry.getAttribute('position')
    const v = new THREE.Vector3()
    let lowestInside = Infinity
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(r.matrixWorld)
      if (Math.abs(v.x) < 4 - 1e-3) lowestInside = Math.min(lowestInside, v.y)
    }
    // The plate top is at 0 in the returned group: the seat lies on it.
    expect(lowestInside).toBeCloseTo(0, 4)
  })
})

describe('the roof deck lies on the rafters at every rafter size', () => {
  // A narrow roof at light snow sizes small rafters, a wide one at heavy snow
  // deep ones. Either way the deck sits on the rafters' top edge: no rafter
  // pokes through it, and none hangs a gap below it.
  const cases = [
    { lenX: 5.0, snowKPa: 1.0 },  // 2.5 m span: a 2x4
    { lenX: 7.0, snowKPa: 1.0 },  // 3.5 m: a 2x6
    { lenX: 9.6, snowKPa: 2.0 },  // 4.8 m: a 2x10
    { lenX: 11.0, snowKPa: 3.0 }, // 5.5 m: a 2x12
  ]
  for (const c of cases) {
    it(`${c.lenX} m wide at ${c.snowKPa} kPa`, () => {
      const g = buildGableRoof({ lenX: c.lenX, lenZ: 12, pitch: 0.5, ocM: OC16, overhangM: 0.4, snowKPa: c.snowKPa })
      g.updateMatrixWorld(true)
      const ray = new THREE.Raycaster()
      let rafterHits = 0
      for (let x = -c.lenX / 2 + 0.3; x < c.lenX / 2 - 0.3; x += 0.37) {
        // Straight down the middle of three rafters on layout.
        for (const z of [5, 15, 25].map((k) => -6 + 0.019 + k * OC16)) {
          ray.set(new THREE.Vector3(x, 20, z), new THREE.Vector3(0, -1, 0))
          const hits = ray.intersectObject(g, true)
          expect(hits.length).toBeGreaterThan(0)
          const first = String(hits[0].object.userData.info)
          expect(first.startsWith('Rafter')).toBe(false)
          const deck = hits.find((h) => String(h.object.userData.info).startsWith('Roof sheathing'))
          const raf = hits.find((h) => String(h.object.userData.info).startsWith('Rafter'))
          if (deck && raf) {
            rafterHits++
            // From the deck's top face to the rafter's top edge is just the deck.
            expect(raf.distance - deck.distance).toBeLessThan(0.02)
          }
        }
      }
      expect(rafterHits).toBeGreaterThan(0)
    })
  }
})
