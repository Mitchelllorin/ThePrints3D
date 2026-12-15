import { describe, it, expect, beforeEach } from 'vitest'
import { cutTop, floorCut, viewedFloor } from './isolateView'
import { CEILING_SPEC } from './suspendedCeiling'
import { useFloorplanLocalStore } from '../store/useFloorplanLocalStore'
import * as THREE from 'three'
import { applyFloorVisibility } from '../components/Viewer3D/floorVisibility'

// Mitchell, 15 Dec 2026: "you go to pick a floor and you're looking at ... the
// ceiling, that's all you can see, you can't see the suites".
const base = { isolatedFloor: null, traceMode: false, activeLevel: 0, drawingOverhead: false, topLevel: 4 }

describe('the floor you are looking into', () => {
  it('is the one picked, and the whole building when none is', () => {
    expect(viewedFloor({ ...base, isolatedFloor: 2 })).toBe(2)
    expect(viewedFloor(base)).toBeNull()
  })
  it('stays cut while you draw on it', () => {
    expect(viewedFloor({ ...base, isolatedFloor: 2, activeLevel: 2, traceMode: true })).toBe(2)
    expect(viewedFloor({ ...base, activeLevel: 1, traceMode: true })).toBe(1)
  })
  it('leaves a building with nothing over the floor alone, and overhead work in view', () => {
    expect(viewedFloor({ ...base, topLevel: 0, traceMode: true })).toBeNull()
    expect(viewedFloor({ ...base, isolatedFloor: 2, traceMode: true, drawingOverhead: true })).toBeNull()
  })
  it('a hung ceiling hangs under the cut, so it has to be taken off, not only cut', () => {
    const s = { ceilingM: 2.6, storeyM: 2.92 }
    const board = s.ceilingM - (CEILING_SPEC.boardM + CEILING_SPEC.hatM + CEILING_SPEC.carryingM)
    expect(board).toBeLessThan(cutTop(0, s, false))
  })
  it('drawing keeps everything under the floor: one plane, over it', () => {
    expect(floorCut(2, { ceilingM: 2.6, storeyM: 2.92 }, 0.32, true).planes).toHaveLength(1)
  })
  it('takes the built model\'s ceilings off and puts them back', () => {
    const g = new THREE.Group()
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
    ceiling.userData = { level: 1, layer: 'ceiling' }
    const wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
    wall.userData = { level: 1, layer: 'walls' }
    g.add(ceiling, wall)
    applyFloorVisibility(g, 1, [], true)
    expect([ceiling.visible, wall.visible]).toEqual([false, true])
    applyFloorVisibility(g, null, [], false)
    expect([ceiling.visible, wall.visible]).toEqual([true, true])
  })
})

describe('the floor you picked is the floor you work on', () => {
  const st = () => useFloorplanLocalStore.getState()
  beforeEach(() => useFloorplanLocalStore.setState({ isolatedFloor: null, isolatedRoom: null, activeLevel: 0, traceMode: false, placeObjectType: null }))
  it('draws on it', () => {
    st().setIsolatedFloor(2); st().setTraceMode(true)
    expect(st().activeLevel).toBe(2)
  })
  it('places on it', () => {
    st().setIsolatedFloor(1); st().setPlaceObjectType('door')
    expect(st().activeLevel).toBe(1)
  })
  it('leaves the floor alone when none is picked, or a parkade level is', () => {
    st().setActiveLevel(1); st().setTraceMode(true)
    expect(st().activeLevel).toBe(1)
    st().setIsolatedFloor(-1); st().setTraceMode(true)
    expect(st().activeLevel).toBe(1)
  })
  it('changing the floor you work on changes the one shown, only when one is', () => {
    st().setIsolatedFloor(1); st().setActiveLevel(3)
    expect(st().isolatedFloor).toBe(3)
    st().setIsolatedFloor(null); st().setActiveLevel(0)
    expect(st().isolatedFloor).toBeNull()
  })
})
