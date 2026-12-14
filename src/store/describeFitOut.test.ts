/**
 * DESCRIBE IT: WHAT IS INSIDE EVERY SUITE (Mitchell, 14 Dec 2026).
 *
 * A described apartment comes up with each suite's kitchen, bath fixtures,
 * laundry and closets laid out, a patio slider out of the living room and a
 * balcony off it, all in one go.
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

beforeEach(() => {
  s().clearWorkspace()
})

describe('Describe it fits out the suites', () => {
  it('hangs every suite\'s fixtures, the patio doors and the balconies', () => {
    const spec = answerAll(parseDescription('4 storey apartment over a concrete podium, 8 suites a floor'))
    const build = toBuild(spec)
    const suites = build.apartment!.plan.totalSuites
    s().buildFromDescription(build)
    const objs = s().placedObjects
    const of = (t: string) => objs.filter((o) => o.type === t)
    expect(of('toilet')).toHaveLength(suites)
    expect(of('bathtub')).toHaveLength(suites)
    expect(of('refrigerator')).toHaveLength(suites)
    expect(of('stove')).toHaveLength(suites)
    expect(of('stacked-washer-dryer')).toHaveLength(suites)
    expect(objs.filter((o) => o.type === 'door' && o.subtype === 'Patio Slider')).toHaveLength(suites)
    expect(objs.filter((o) => o.type === 'door' && o.subtype === 'Bifold')).toHaveLength(2 * suites)
    // Fixtures sit on the suites' floors, sized as the plan says.
    const tub = of('bathtub')[0]
    expect(tub.level).toBeGreaterThanOrEqual(1)
    expect(tub.scaleX).toBeCloseTo((60 * 25.4) / 1000 / 1.524, 3)
    // A balcony off every living room on the first floor up, stacked.
    const perFloor = suites / 4
    expect(s().balconies).toHaveLength(perFloor)
    expect(s().balconies.every((b) => b.stack && b.level === 1 && b.kind === 'wood')).toBe(true)
  })

  it('faces the toilet away from its wall, into the bath', () => {
    const spec = answerAll(parseDescription('3 storey apartment, 4 suites a floor'))
    s().buildFromDescription(toBuild(spec))
    const toilets = s().placedObjects.filter((o) => o.type === 'toilet')
    expect(toilets.length).toBeGreaterThan(0)
    // Each toilet's front (+Z turned by rotationY) points across the bath at
    // its vanity, not at the wall behind it.
    for (const t of toilets) {
      const suite = t.label!.replace(/ toilet$/, '')
      const v = s().placedObjects.find((o) => o.label === `${suite} vanity` && o.level === t.level)!
      const fx = Math.sin(t.rotationY), fz = Math.cos(t.rotationY)
      const dx = v.x - t.x, dz = v.z - t.z
      expect((fx * dx + fz * dz) / Math.hypot(dx, dz)).toBeGreaterThan(0.5)
      // And the vanity faces back at the toilet.
      expect(Math.sin(v.rotationY) * -dx + Math.cos(v.rotationY) * -dz).toBeGreaterThan(0)
    }
  })
})
