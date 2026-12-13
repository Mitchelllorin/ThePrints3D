/**
 * DESCRIBE IT, HOUSE STYLES (services/describe/houseStyles).
 *
 * "Bungalow", "Tudor", "brownstone" go all the way through to a built frame:
 * the storeys, the roof type and pitch the style carries, on the right level.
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
import { HOUSE_STYLES } from '../services/describe/houseStyles'

const s = () => useAppStore.getState()

function answerAll(spec: DescribeSpec): DescribeSpec {
  for (let i = 0; i < 30; i++) {
    const q = nextQuestion(spec)
    if (!q) return spec
    spec = answerQuestion(spec, q.id, q.suggested || q.options?.[0]?.value || '')
  }
  throw new Error('the General kept asking')
}

const levels = () => [...new Set(s().drawings[0].parsedWalls.filter((w) => w.source === 'user' || w.wallRole).map((w) => w.level ?? 0))].sort()

beforeEach(() => { useAppStore.setState({ describePending: null, describeNote: null, roofAreas: [], floorsAreas: [], placedObjects: [] }) })

describe('Describe it: a house style builds its frame', () => {
  for (const style of HOUSE_STYLES) {
    it(`${style.label}`, () => {
      const said = style.id === 'brownstone' ? 'brownstone' : `${style.label.toLowerCase()} 3 bedroom`
      const build = toBuild(answerAll(parseDescription(said)))
      s().buildFromDescription(build)
      const top = (style.buildingStoreys ?? style.storeys ?? 1) - 1
      expect(levels()).toContain(top)
      expect(levels()).not.toContain(top + 1)
      const roof = s().roofAreas.find((r) => (r.level ?? 0) === top)
      expect(roof, 'roof on the top storey').toBeDefined()
      expect(roof!.elementType.toLowerCase()).toBe(style.roofType)
      expect(roof!.size).toBe(`${style.roofType === 'flat' ? 0 : style.pitch}:12`)
    })
  }
})
