/**
 * BUILDING OPTIONS: a described building keeps its answers, and changing one
 * lays it out again — four storeys to three, a parkade taken away, an L, no
 * balconies — as one undo step that keeps the view's sheet.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore, resetJob, captureJob, jobFingerprint } from './useAppStore'
import { parseDescription } from '../services/describe/parseDescription'
import { answerQuestion, summarize, toBuild } from '../services/describe/describePlan'

const s = () => useAppStore.getState()
/** The top storey: the doghouse's roof level above it is not one. */
const topLevel = () => Math.max(...s().drawings[0].parsedWalls.map((w) => w.level ?? 0).filter((lv) => lv < (s().levelNaming.roofLevel ?? Infinity)))
const build = (text: string) => {
  let spec = parseDescription(text)
  spec = answerQuestion(spec, 'layout', 'rooms')
  s().buildFromDescription(toBuild(spec))
  return s().jobSpec!
}

describe('rebuildJob', () => {
  beforeEach(() => resetJob())

  it('keeps the answers with the job and its fingerprint', () => {
    const spec = build('4 storey apartment over a 2 level parkade, 8 suites a floor, 2x6 at 16, 9 ft walls, flat roof')
    expect(spec.aptStoreys).toBe(4)
    expect(spec.parkadeLevels).toBe(2)
    expect(s().jobMark).toBe(jobFingerprint(s()))
    // It is saved with the job.
    expect(captureJob().jobSpec?.aptStoreys).toBe(4)
  })

  it('four storeys to three: the top storey goes, one undo brings it back', () => {
    const spec = build('4 storey apartment over a 2 level parkade, 8 suites a floor, 2x6 at 16, 9 ft walls, flat roof')
    // P2, P1, Level 1..4 = levels 0..5.
    expect(topLevel()).toBe(5)
    const sheet = s().floorplanOverlay.drawingId
    const steps = s().historyPast.length
    const { unplaced } = s().rebuildJob(answerQuestion(spec, 'apt-storeys', '3'))
    expect(unplaced).toEqual([])
    expect(topLevel()).toBe(4)
    expect(s().jobSpec?.aptStoreys).toBe(3)
    expect(s().roofAreas.every((r) => r.level === 4)).toBe(true)
    // The same view: a new sheet that keeps the old one's view key.
    expect(s().floorplanOverlay.viewKey).toBe(sheet)
    expect(s().historyPast.length).toBe(steps + 1)
    // Nothing from the old layout is left behind.
    expect(s().placedObjects.some((o) => (o.level ?? 0) === 5)).toBe(false)
    expect(s().floorsAreas.some((f) => f.level === 5)).toBe(false)

    s().undo()
    expect(topLevel()).toBe(5)
    expect(s().jobSpec?.aptStoreys).toBe(4)
  })

  it('no parkade, an L and no balconies, each laid out again', () => {
    let spec = build('3 storey apartment over a parkade, 8 suites a floor, 2x6 at 16, 9 ft walls, flat roof')
    expect(s().balconies.length).toBeGreaterThan(0)

    spec = answerQuestion(spec, 'parkade', '0')
    s().rebuildJob(spec)
    expect(s().levelNaming.belowGrade).toBe(0)
    expect(topLevel()).toBe(2)

    spec = answerQuestion(spec, 'apt-shape', 'L')
    spec = answerQuestion(spec, 'suites', '11')
    s().rebuildJob(spec)
    expect(s().roofAreas).toHaveLength(2)

    spec = answerQuestion(spec, 'balconies', 'no')
    expect(summarize(spec).find((i) => i.key === 'balconies')?.text).toBe('No balconies or patios')
    s().rebuildJob(spec)
    expect(s().balconies).toHaveLength(0)
    expect(s().jobSpec?.aptBalconies).toBe(false)
  })

  it('a change made by hand shows in the fingerprint', () => {
    build('3 storey apartment, no parkade, 6 suites a floor, 2x6 at 16, 9 ft walls, flat roof')
    expect(jobFingerprint(s())).toBe(s().jobMark)
    const w = s().drawings[0].parsedWalls[0]
    useAppStore.setState((st) => { st.drawings[0].parsedWalls[0].x2 = w.x2 + 20 })
    expect(jobFingerprint(s())).not.toBe(s().jobMark)
  })

  it('a house keeps its answers too', () => {
    let spec = parseDescription('two storey house, 3 bedrooms, 2 car garage on the left, 2x6 at 16, 9 ft walls, 6/12 gable, joists')
    spec = answerQuestion(spec, 'layout', 'rooms')
    s().buildFromDescription(toBuild(spec))
    expect(s().jobSpec?.storeys).toBe(2)
    s().rebuildJob(answerQuestion(s().jobSpec!, 'storeys', '1'))
    expect(topLevel()).toBe(0)
    expect(s().jobSpec?.storeys).toBe(1)
  })

  it('a clear forgets them', () => {
    build('3 storey apartment, no parkade, 6 suites a floor, 2x6 at 16, 9 ft walls, flat roof')
    s().clearWorkspace()
    expect(s().jobSpec).toBeNull()
  })
})

describe('balconies in the description', () => {
  it('reads "no balconies"', () => {
    expect(parseDescription('4 storey apartment, no balconies').aptBalconies).toBe(false)
    expect(parseDescription('4 storey apartment with balconies').aptBalconies).toBe(true)
    expect(parseDescription('4 storey apartment').aptBalconies).toBeUndefined()
  })
})

describe('a described job is a new job', () => {
  it('leaves nothing of the last one behind, and Undo brings it back', () => {
    const s = () => useAppStore.getState()
    resetJob()
    let g = parseDescription('24 by 30 garage, 9 foot walls, 2x6 at 16, 4/12 gable, overhead door on the front, man door on the left side')
    g = answerQuestion(g, 'floor', 'slab')
    s().buildFromDescription(toBuild(g))
    expect(s().placedObjects.some((o) => o.subtype === 'Garage')).toBe(true)
    let h = parseDescription('one storey house, 2 bedrooms, no garage, 2x6 at 16, 9 ft walls, 6/12 gable, slab')
    h = answerQuestion(h, 'layout', 'rooms')
    s().buildFromDescription(toBuild(h))
    expect(s().placedObjects.some((o) => o.subtype === 'Garage')).toBe(false)
    expect(s().jobSpec?.bedrooms).toBe(2)
    s().undo()
    expect(s().placedObjects.some((o) => o.subtype === 'Garage')).toBe(true)
    expect(s().jobSpec?.buildingType).toBe('garage')
  })
})
