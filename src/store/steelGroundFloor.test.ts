/**
 * A described lo-rise: steel stud ground floor, wood above, every floor's
 * framing changeable in one press, and a parkade whose ramp can be moved
 * (Mitchell, 14 Dec 2026).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('../services/pdfRasterizer', () => ({ rasterizePDF: vi.fn(), rasterizeImage: vi.fn(), rasterizeFile: vi.fn() }))
import { useAppStore } from './useAppStore'
import { useConfigStore } from './useConfigStore'
import { parseDescription } from '../services/describe/parseDescription'
import { answerQuestion, nextQuestion, toBuild } from '../services/describe/describePlan'
import { floorFramingFamily } from '../services/framingSwap'
import { parkadeLevels, levelObstacles, levelParkade } from '../services/parkadeLayout'

const s = () => useAppStore.getState()

function describeAndBuild(text: string) {
  let spec = parseDescription(text)
  for (let i = 0; i < 40; i++) { const q = nextQuestion(spec); if (!q) break; spec = answerQuestion(spec, q.id, q.id === 'layout' ? 'rooms' : q.suggested || q.options?.[0]?.value || '') }
  s().clearWorkspace()
  s().buildFromDescription(toBuild(spec))
}

const walls = () => s().drawings[0].parsedWalls
const onLevel = (lv: number) => walls().filter((w) => w.source === 'user' && (w.level ?? 0) === lv)

beforeEach(() => useConfigStore.getState().set({ buildType: 'residential-single', mfPodium: true, mfParkadeLevels: 0 }))

describe('a steel stud ground floor under the wood', () => {
  it('frames the ground floor in steel stud and the storeys above in wood', () => {
    describeAndBuild('4 storey apartment building')
    expect(floorFramingFamily(walls(), 0)).toBe('steel')
    // The exit stair shafts too: they are concrete only in the parkade.
    expect(onLevel(0).every((w) => (w.framingType ?? '').startsWith('steel'))).toBe(true)
    for (let lv = 1; lv <= 4; lv++) expect(floorFramingFamily(walls(), lv), `level ${lv}`).toBe('wood')
    expect(s().placedObjects.some((o) => (o.level ?? 0) === 0 && o.type === 'stacked-washer-dryer')).toBe(true)
  })

  it('a whole floor turns wood or steel in one press, and one undo puts it back', () => {
    describeAndBuild('4 storey apartment building')
    const id = s().drawings[0].id
    const n = s().setFloorFraming(id, 2, 'steel')
    expect(n).toBeGreaterThan(10)
    expect(floorFramingFamily(walls(), 2)).toBe('steel')
    expect(floorFramingFamily(walls(), 3)).toBe('wood')
    expect(s().setFloorFraming(id, 2, 'steel')).toBe(0)
    s().undo()
    expect(floorFramingFamily(walls(), 2)).toBe('wood')
    expect(s().setFloorFraming(id, 0, 'wood')).toBeGreaterThan(10)
    expect(floorFramingFamily(walls(), 0)).toBe('wood')
    // Builds a whole 4 storey building and reframes two floors: on a shared
    // GitHub runner this runs past vitest's 5 s default now and then.
  }, 20_000)
})

describe('the parkade ramp is a placed object', () => {
  it('no stall or column sits on it', () => {
    describeAndBuild('4 storey apartment building with a 2 level parkade')
    const st = s()
    const drawing = st.drawings.find((d) => d.id === st.floorplanOverlay.drawingId)!
    const frame = { imageWidth: drawing.rasterWidth ?? 1400, imageHeight: drawing.rasterHeight ?? 900, overlayW: st.floorplanOverlay.scale[0], overlayD: st.floorplanOverlay.scale[1] }
    const areas = parkadeLevels(st.floorsAreas, useConfigStore.getState()).get(-2)!
    const ob = levelObstacles(-2, walls(), st.placedObjects)
    expect(ob.ramps).toHaveLength(1)
    const plans = levelParkade(areas, frame, ob, 3)
    expect(plans.reduce((n, p) => n + p.stalls.length, 0)).toBeGreaterThan(8)
    // The ramp's box in the level frame, the same way the layout reads it.
    const r = ob.ramps[0]
    const a = areas[0]
    const cx = (a.x1 + a.x2) / 2, cy = (a.y1 + a.y2) / 2
    const x = ((r.pxX - cx) / frame.imageWidth) * frame.overlayW, z = ((r.pxY - cy) / frame.imageHeight) * frame.overlayD
    const hx = (Math.abs(Math.sin(r.rotY)) * r.dM + Math.abs(Math.cos(r.rotY)) * r.wM) / 2
    const hz = (Math.abs(Math.cos(r.rotY)) * r.dM + Math.abs(Math.sin(r.rotY)) * r.wM) / 2
    for (const p of plans) for (const b of p.stalls) {
      const overlap = b.x1 < x + hx - 0.01 && b.x2 > x - hx + 0.01 && b.z1 < z + hz - 0.01 && b.z2 > z - hz + 0.01
      expect(overlap).toBe(false)
    }
  })
})

describe('party walls in a described building', () => {
  it('are double stud with an air gap, suite to suite and along the corridor; wood above, steel on the ground floor', () => {
    describeAndBuild('4 storey apartment building')
    const rated = (lv: number) => onLevel(lv).filter((w) => /1 h (fire|corridor) separation/.test(w.fireSeparation ?? ''))
    expect(rated(2).length).toBeGreaterThan(10)
    expect(rated(2).every((w) => w.framingType === 'wood-2x4-double')).toBe(true)
    expect(rated(2).some((w) => /corridor/.test(w.fireSeparation ?? ''))).toBe(true)
    expect(rated(0).length).toBeGreaterThan(10)
    expect(rated(0).every((w) => w.framingType === 'steel-3-5-8-double')).toBe(true)
    // Inside a suite the walls stay single 2x4.
    expect(onLevel(2).some((w) => w.framingType === 'wood-2x4' && !w.fireSeparation)).toBe(true)
  })
})
