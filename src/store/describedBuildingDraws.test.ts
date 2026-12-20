/**
 * A DESCRIBED APARTMENT BUILDING HAS TO FIT ON A PHONE.
 *
 * Describing a four-storey building closed the app and dropped Mitchell back on
 * the Play listing. The model was being drawn a stick at a time: ~12,000
 * framing meshes for an L-shaped four-storey, before drywall and floors. These
 * pin that such a building is treated as big, and that drawn merged it comes
 * down to a few pieces a wall, while a house is left drawn in full detail.
 */
import { describe, expect, it, vi } from 'vitest'
vi.mock('../services/pdfRasterizer', () => ({ rasterizePDF: vi.fn(), rasterizeImage: vi.fn(), rasterizeFile: vi.fn() }))
import { useAppStore } from './useAppStore'
import { parseDescription, type DescribeSpec } from '../services/describe/parseDescription'
import { answerQuestion, nextQuestion, toBuild } from '../services/describe/describePlan'
import { planWalls } from '../services/wallFramingPlan'
import { buildWallFraming, FLOOR_ASSEMBLY_H } from '../services/framingGeometry'
import { countMeshes, isHeavyModel, mergeForDisplay } from '../services/mergeForDisplay'

function answerAll(spec: DescribeSpec): DescribeSpec {
  for (let i = 0; i < 30; i++) {
    const q = nextQuestion(spec)
    if (!q) return spec
    spec = answerQuestion(spec, q.id, q.suggested || q.options?.[0]?.value || '')
  }
  return spec
}

function plansFor(text: string) {
  useAppStore.getState().clearWorkspace()
  useAppStore.getState().buildFromDescription(toBuild(answerAll(parseDescription(text))))
  const s = useAppStore.getState()
  return planWalls({
    drawings: s.drawings, overlay: s.floorplanOverlay, placedObjects: s.placedObjects,
    ceilingM: 2.44, storeyM: 2.44 + FLOOR_ASSEMBLY_H,
    framingMaterial: 'wood', steelGauge: '25', steelTrackTop: 'deep', steelDeflectionGapMm: 0, studSpacingIn: 16,
    tracedOnly: false,
  })
}

describe('described buildings are drawn so a phone can hold them', () => {
  it('a four-storey L apartment is drawn a wall at a time, not a stick at a time', () => {
    const plans = plansFor('L-shaped 4 storey apartment building')
    expect(isHeavyModel(plans.length)).toBe(true)
    let sticks = 0, pieces = 0
    for (const p of plans) {
      if (p.isMasonry) continue
      const wall = buildWallFraming({ ...p.opts, opacity: 1 })
      sticks += countMeshes(wall)
      pieces += countMeshes(mergeForDisplay(wall))
    }
    expect(sticks).toBeGreaterThan(5000)
    // Wood, and at most one more for the steel and foam (tie-down rods, anchor
    // bolts, sill gasket share one material): still a wall at a time.
    expect(pieces).toBeLessThanOrEqual(plans.length * 3)
  }, 60_000)

  it('a plain "4 storey building" is big too', () => {
    expect(isHeavyModel(plansFor('4 storey building').length)).toBe(true)
  }, 60_000)

  it('a two-storey house keeps every stud', () => {
    expect(isHeavyModel(plansFor('two storey house 3 bed').length)).toBe(false)
  }, 60_000)
})

