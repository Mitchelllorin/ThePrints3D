import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('../services/pdfRasterizer', () => ({ rasterizePDF: vi.fn(), rasterizeImage: vi.fn(), rasterizeFile: vi.fn() }))
import { useAppStore } from './useAppStore'
import { useConfigStore } from './useConfigStore'
import { parseDescription, type DescribeSpec } from '../services/describe/parseDescription'
import { answerQuestion, nextQuestion, toBuild } from '../services/describe/describePlan'
import { parkadeLevels, levelObstacles, levelParkade, type ParkadeLayout } from '../services/parkadeLayout'

/** Describe it and answer every question with what it suggests, as Build it does. */
function describeAndBuild(text: string): DescribeSpec {
  let spec = parseDescription(text)
  for (let i = 0; i < 40; i++) {
    const q = nextQuestion(spec)
    if (!q) break
    spec = answerQuestion(spec, q.id, q.suggested || q.options?.[0]?.value || '')
  }
  useAppStore.getState().clearWorkspace()
  useAppStore.getState().buildFromDescription(toBuild(spec))
  return spec
}

function parkadeOf() {
  const s = useAppStore.getState()
  const cfg = useConfigStore.getState()
  const drawing = s.drawings.find((d) => d.id === s.floorplanOverlay.drawingId)!
  const frame = { imageWidth: drawing.rasterWidth ?? 1400, imageHeight: drawing.rasterHeight ?? 900, overlayW: s.floorplanOverlay.scale[0], overlayD: s.floorplanOverlay.scale[1] }
  const levels = parkadeLevels(s.floorsAreas, cfg)
  const walls = s.drawings.flatMap((d) => d.parsedWalls)
  const byLevel = new Map<number, ParkadeLayout[]>()
  for (const [lv, areas] of levels) byLevel.set(lv, levelParkade(areas, frame, levelObstacles(lv, walls, s.placedObjects), lv < 0 ? 3 : 0))
  return byLevel
}

/** Ramps put down on a level as objects (the described building's, editable). */
const placedRamps = (lv: number) => useAppStore.getState().placedObjects.filter((o) => o.type === 'parkade-ramp' && (o.level ?? 0) === lv)

describe('a described parkade is drawn as a parkade', () => {
  beforeEach(() => useConfigStore.getState().set({ buildType: 'residential-single', mfPodium: true, mfParkadeLevels: 0 }))

  it('"with a parkade" builds one level below grade, under a steel stud ground floor of suites', () => {
    const spec = describeAndBuild('4 storey apartment building with a parkade')
    expect(spec.parkadeLevels).toBe(1)
    const p = parkadeOf()
    expect([...p.keys()].sort()).toEqual([-1])
  })

  it('over a concrete podium, the podium storey is parkade too', () => {
    useConfigStore.getState().set({ mfPodium: true })
    const spec = describeAndBuild('4 storey apartment building on a concrete podium with a parkade')
    expect(spec.groundFloor).toBe('concrete')
    expect([...parkadeOf().keys()].sort()).toEqual([-1, 0])
  })

  it('a podium alone asks how many parkade levels, and builds what it suggests', () => {
    const spec = parseDescription('4 storey apartment building on a concrete podium')
    expect(spec.parkadeLevels).toBeUndefined()
    const asked: string[] = []
    let s = spec
    for (let i = 0; i < 40; i++) { const q = nextQuestion(s); if (!q) break; asked.push(q.id); s = answerQuestion(s, q.id, q.suggested || '') }
    expect(asked).toContain('parkade')
    expect(s.parkadeLevels).toBe(1)
  })

  it('"no parkade" over a podium keeps the podium and asks nothing more about it', () => {
    const spec = parseDescription('4 storey apartment building on a concrete podium with no parkade')
    expect(spec.podium).toBe(true)
    expect(spec.parkadeLevels).toBe(0)
    let s = spec
    for (let i = 0; i < 40; i++) { const q = nextQuestion(s); if (!q) break; expect(q.id).not.toBe('parkade'); s = answerQuestion(s, q.id, q.suggested || '') }
  })

  it('every parkade level has columns, stalls and, below grade, a ramp up', () => {
    describeAndBuild('4 storey apartment building with a 2 level parkade')
    const p = parkadeOf()
    expect([...p.keys()].sort()).toEqual([-1, -2].sort())
    for (const [lv, plans] of p) {
      const stalls = plans.reduce((n, x) => n + x.stalls.length, 0)
      const columns = plans.reduce((n, x) => n + x.columns.length, 0)
      expect(stalls, `stalls on ${lv}`).toBeGreaterThan(8)
      expect(columns, `columns on ${lv}`).toBeGreaterThan(2)
      // The ramp down is a placed object, so it can be moved; the level lays
      // out none of its own over it, and no stall sits on it.
      expect(plans.some((x) => x.ramp), `laid-out ramp on ${lv}`).toBe(false)
      expect(placedRamps(lv), `placed ramp on ${lv}`).toHaveLength(1)
    }
  })

  it('moving the placed ramp off a level gives the level its own ramp back', () => {
    describeAndBuild('4 storey apartment building with a 2 level parkade')
    const ramp = placedRamps(-2)[0]
    useAppStore.getState().removePlacedObject(ramp.id)
    expect(parkadeOf().get(-2)!.some((x) => x.ramp)).toBe(true)
  })

  it('an L over a parkade fills both wings, with one ramp a level', () => {
    describeAndBuild('L shaped 4 storey apartment building on a 2 level parkade')
    const p = parkadeOf()
    expect(p.get(-1)!.length).toBe(2)
    for (const plans of p.values()) for (const x of plans) expect(x.stalls.length).toBeGreaterThan(0)
    for (const lv of [-1, -2]) expect(p.get(lv)!.filter((x) => x.ramp).length + placedRamps(lv).length).toBe(1)
  })

  it('a house never gets a parkade', () => {
    describeAndBuild('a 2 storey house 40 by 30')
    expect(parkadeOf().size).toBe(0)
  })
})
