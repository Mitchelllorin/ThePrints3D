import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { STEEL_DECK, DECK_LAYERS, deckProfile, isSteelDeckRoof, owsjDepth, owsjPositions, steelDeckQuantities } from './steelDeckRoof'
import { buildRoofByType } from './framingGeometry'
import { generateRoofPlanes } from './roofPlanes'
import { parseDescription } from './describe/parseDescription'

const IN = 0.0254

describe('Q-deck, the steel deck roof', () => {
  it('knows its names', () => {
    for (const t of ['Q-deck', 'qdeck', 'q deck', 'Steel deck', 'metal deck']) expect(isSteelDeckRoof(t), t).toBe(true)
    for (const t of ['Flat', 'Gable', '', 'deck']) expect(isSteelDeckRoof(t), t).toBe(false)
  })

  it('is a 1-1/2" deep profile with a flute every 6"', () => {
    const pts = deckProfile(36 * IN)
    const ys = pts.map(([, y]) => y)
    expect(Math.max(...ys)).toBeCloseTo(STEEL_DECK.depth, 6)
    expect(Math.min(...ys)).toBeCloseTo(0, 6)
    // Six flute bottoms across a 36" sheet.
    const bottoms = pts.filter(([, y], i) => y === 0 && i > 0 && pts[i - 1][1] > 0)
    expect(bottoms.length).toBe(6)
    expect(pts[0][0]).toBeCloseTo(-18 * IN, 6)
    expect(pts[pts.length - 1][0]).toBeCloseTo(18 * IN, 6)
    for (let i = 1; i < pts.length; i++) expect(pts[i][0]).toBeGreaterThanOrEqual(pts[i - 1][0])
  })

  it('sizes the joists to the span and spaces them at 6 ft or less', () => {
    expect(owsjDepth(3)).toBeCloseTo(14 * IN, 6)
    expect(owsjDepth(19)).toBeGreaterThan(36 * IN)
    expect(owsjDepth(40)).toBeCloseTo(48 * IN, 6)
    const ps = owsjPositions(30)
    for (let i = 1; i < ps.length; i++) expect(ps[i] - ps[i - 1]).toBeLessThanOrEqual(STEEL_DECK.joistOc + 1e-9)
    expect(steelDeckQuantities(20, 60).joists).toBe(owsjPositions(60).length)
  })

  it('draws joists, the fluted deck and every layer on it, with no eave', () => {
    const g = buildRoofByType('Q-deck', { lenX: 18, lenZ: 40, pitch: 0, ocM: 0.6 })
    const labels: string[] = []
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) labels.push(String(o.userData.info)) })
    expect(labels.filter((l) => /Open-web steel joist/.test(l)).length).toBe(owsjPositions(40).length)
    expect(labels.some((l) => /Q-deck/.test(l))).toBe(true)
    for (const l of DECK_LAYERS) expect(labels).toContain(l.label)
    expect(labels.some((l) => /soffit|fascia|eave/i.test(l))).toBe(false)
  })

  it('is flat for the takeoff', () => {
    expect(generateRoofPlanes({ lenX: 10, lenZ: 20 }, 'Q-deck', 0.5).type).toBe('flat')
  })

  it('is read from a description', () => {
    expect(parseDescription('a 5 storey apartment with a qdec roof').roofType).toBe('qdeck')
    const s = parseDescription('apartment with a steel deck roof')
    expect(s.roofType).toBe('qdeck')
    expect(s.material).toBeUndefined()
  })
})
