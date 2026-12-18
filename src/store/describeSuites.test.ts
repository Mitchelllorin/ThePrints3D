/**
 * DESCRIBE IT: SUITES IN EVERY SHAPE, AND A CLEAN SHEET EVERY TIME (build 66).
 *
 * On 1.0.65 a described mid-rise came up as its outside walls only whenever
 * it had a shape ("L-shaped apartment") or no word for what was in it
 * ("4 storey building"): both went to the plain drawn shell, which lays out no
 * suites. And every Describe after the first in a session was built on top of
 * the last one's slabs, roofs, ceilings, doors and stairs, so half the time
 * the model came up as two buildings fighting each other.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import { parseDescription, type DescribeSpec } from '../services/describe/parseDescription'
import { answerQuestion, nextQuestion, toBuild } from '../services/describe/describePlan'

const s = () => useAppStore.getState()

function answerAll(spec: DescribeSpec): DescribeSpec {
  for (let i = 0; i < 30; i++) {
    const q = nextQuestion(spec)
    if (!q) return spec
    spec = answerQuestion(spec, q.id, q.id === 'layout' ? 'rooms' : q.suggested ?? q.options?.[0]?.value ?? '')
  }
  throw new Error('the General kept asking')
}

function describeAndBuild(text: string) {
  const spec = answerAll(parseDescription(text))
  const build = toBuild(spec)
  s().buildFromDescription(build)
  return { spec, build }
}

const wallsOn = (lv: number) => (s().drawings[0]?.parsedWalls ?? []).filter((w) => (w.level ?? 0) === lv)

beforeEach(() => {
  s().clearWorkspace()
})

describe('Describe it lays out suites, whatever the shape', () => {
  it('"4 storey building" asks what is on each floor, and suites is the answer it suggests', () => {
    const q = nextQuestion(parseDescription('4 storey building'))
    expect(q?.id).toBe('bldg-use')
    expect(q?.suggested).toBe('suites')
    const { build } = describeAndBuild('4 storey building')
    expect(build.apartment).toBeTruthy()
    expect(build.drawOutline).toBe(false)
    // Corridor and suite walls on every wood storey, not just a shell.
    for (let lv = 1; lv <= 4; lv++) expect(wallsOn(lv).filter((w) => w.fireSeparation).length).toBeGreaterThan(10)
  })

  it('"open floors" keeps the plain shell, carried up', () => {
    let spec = parseDescription('4 storey building 40 x 60')
    spec = answerQuestion(spec, 'bldg-use', 'open')
    spec = answerAll(spec)
    const build = toBuild(spec)
    expect(build.apartment).toBeUndefined()
    s().buildFromDescription(build)
    expect(wallsOn(3)).toHaveLength(4)
  })

  it('"40 units" is suites, spread over the steel ground floor and the 4 wood storeys', () => {
    const { build } = describeAndBuild('4 storey building 40 units')
    expect(build.apartment?.plan.ground).toBe('steel')
    expect(build.apartment?.plan.totalSuites).toBe(40)
  })

  for (const [text, shape, boxes] of [
    ['L-shaped 4 storey apartment building', 'L', 2],
    ['4 storey condo, U shaped, 40 units', 'U', 3],
    ['T shaped 5 storey apartment 18 suites a floor', 'T', 2],
  ] as const) {
    it(`${shape}: suites on every floor, an ${shape}-shaped shell, a roof on every wing`, () => {
      const { build } = describeAndBuild(text)
      expect(build.apartment).toBeTruthy()
      expect(build.drawOutline).toBe(false)
      expect(build.drawn.wings).toHaveLength(boxes - 1)
      const plan = build.apartment!.plan
      const top = plan.levels - 1
      // Suites from the ground floor up: it is steel stud, not a concrete podium.
      const first = plan.ground === 'concrete' ? plan.firstWoodLevel : 0
      // The same on every floor, but the lobby floor can give a suite to the lobby.
      const counts: number[] = []
      for (let lv = first; lv <= top; lv++) {
        counts.push(plan.rooms.filter((r) => r.level === lv && r.name.startsWith('Suite ')).length)
        expect(wallsOn(lv).filter((w) => w.fireSeparation?.startsWith('1 h')).length).toBeGreaterThan(10)
      }
      expect(counts.reduce((t, n) => t + n, 0)).toBe(plan.totalSuites)
      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1)
      // The ground storey's shell is the shape, not a rectangle: 6 sides an L
      // or a T, 8 a U.
      const shell = wallsOn(0).filter((w) => w.wallRole === 'exterior-bearing' && !w.roleByHand)
      expect(shell.length).toBe(shape === 'U' ? 8 : shape === 'L' ? 6 : 8)
      expect(s().roofAreas.filter((r) => r.id.startsWith('roof-described'))).toHaveLength(boxes)
      expect(s().roofAreas.every((r) => (r.level ?? 0) === top)).toBe(true)
      // Doors and windows hang on every storey.
      for (let lv = 0; lv <= top; lv++) expect(s().placedObjects.filter((o) => (o.level ?? 0) === lv && o.type === 'door').length).toBeGreaterThan(0)
    })
  }

  it('the shape can be changed from the summary: straight, L, U or T', () => {
    let spec = parseDescription('4 storey apartment building')
    spec = answerQuestion(spec, 'apt-shape', 'U')
    expect(toBuild(answerAll(spec)).apartment?.plan.rects).toHaveLength(3)
    spec = answerQuestion(spec, 'apt-shape', 'bar')
    expect(toBuild(answerAll(spec)).apartment?.plan.rects).toBeUndefined()
  })

  it('an octagon apartment is still drawn by hand, the rest kept', () => {
    const { build } = describeAndBuild('octagon 4 storey apartment')
    expect(build.apartment).toBeUndefined()
    expect(build.drawOutline).toBe(true)
    expect(build.storeys).toBe(4)
  })
})

describe('every Describe starts from a clean sheet', () => {
  it('a second building carries nothing over from the first', () => {
    describeAndBuild('4 storey apartment building')
    const first = {
      objs: s().placedObjects.length,
      floors: s().floorsAreas.length,
      roofs: s().roofAreas.length,
    }
    describeAndBuild('4 storey apartment building')
    expect(s().placedObjects.length).toBe(first.objs)
    expect(s().floorsAreas.length).toBe(first.floors)
    expect(s().roofAreas.length).toBe(first.roofs)

    // A house after the apartment: no apartment slabs, roof or doors left.
    describeAndBuild('two storey house 3 bed')
    expect(s().floorsAreas.every((a) => (a.level ?? 0) <= 1)).toBe(true)
    expect(s().roofAreas.some((r) => r.id.includes('-apt'))).toBe(false)
    expect(s().placedObjects.some((o) => /Suite|Elevator|Exit stair/.test(o.label ?? ''))).toBe(false)
  })

  it('a drawn outline after a built one starts bare', () => {
    describeAndBuild('4 storey apartment building')
    describeAndBuild('octagon 4 storey apartment')
    expect(s().placedObjects).toHaveLength(0)
    expect(s().roofAreas).toHaveLength(0)
    expect(s().describePending).not.toBeNull()
  })
})
