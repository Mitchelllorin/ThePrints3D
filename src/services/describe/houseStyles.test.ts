import { describe, expect, it } from 'vitest'
import { parseDescription } from './parseDescription'
import { answerQuestion, nextQuestion, questionFor, summarize, toBuild } from './describePlan'
import { HOUSE_STYLES } from './houseStyles'

const FT = 304.8

/** Answer every question with its suggestion, as a tap-through would. */
function runThrough(text: string) {
  let s = parseDescription(text)
  for (let i = 0; i < 30; i++) {
    const q = nextQuestion(s)
    if (!q) break
    s = answerQuestion(s, q.id, q.suggested || '24 x 30')
  }
  expect(nextQuestion(s)).toBeNull()
  return { spec: s, build: toBuild(s) }
}

describe('Describe it, house styles by name', () => {
  it('reads the three he named: bungalow, Tudor, brownstone', () => {
    const b = parseDescription('bungalow')
    expect(b).toMatchObject({ style: 'bungalow', buildingType: 'house', storeys: 1, roofType: 'hip', pitch: 5, floor: 'joists' })
    expect(b.wallHeightMm).toBeCloseTo(8 * FT)
    expect(b.unclear).toEqual([])

    const t = parseDescription('a Tudor')
    expect(t).toMatchObject({ style: 'tudor', buildingType: 'house', storeys: 2, roofType: 'gable', pitch: 12 })

    const bs = parseDescription('brownstone')
    expect(bs).toMatchObject({ style: 'brownstone', buildingType: 'brownstone', buildingStoreys: 4, bldgUse: 'open', roofType: 'flat' })
    expect(bs.footprint).toEqual({ widthMm: 20 * FT, depthMm: 50 * FT })
  })

  it('every style reads by name, with nothing left over, and builds', () => {
    const said: Record<string, string> = {
      bungalow: 'bungalow', rancher: 'rancher', craftsman: 'craftsman style house', 'cape-cod': 'cape cod',
      'dutch-colonial': 'dutch colonial', colonial: 'colonial', farmhouse: 'farmhouse', tudor: 'tudor',
      prairie: 'prairie style home', saltbox: 'saltbox house', 'vancouver-special': 'vancouver special', brownstone: 'brownstone',
    }
    expect(Object.keys(said).sort()).toEqual(HOUSE_STYLES.map((s) => s.id).sort())
    for (const s of HOUSE_STYLES) {
      const spec = parseDescription(said[s.id])
      expect(spec.style, said[s.id]).toBe(s.id)
      expect(spec.unclear, said[s.id]).toEqual([])
      expect(spec.roofType).toBe(s.roofType)
      const { build } = runThrough(said[s.id])
      expect(build.drawOutline).toBe(false)
      expect(build.roof?.element.toLowerCase()).toBe(s.roofType)
      expect(build.drawn.name?.startsWith(s.label)).toBe(true)
      if (s.buildingStoreys) {
        expect(build.house).toBeUndefined()
        expect(build.storeys).toBe(s.buildingStoreys)
      } else {
        expect(build.house?.storeys).toBe(s.storeys)
        expect(build.house!.plan.openings.length).toBeGreaterThan(15)
      }
    }
  })

  it('the words win over the style', () => {
    const s = parseDescription('two storey bungalow, 10/12 gable, 9 foot walls')
    expect(s).toMatchObject({ style: 'bungalow', storeys: 2, roofType: 'gable', pitch: 10 })
    expect(s.wallHeightMm).toBeCloseTo(9 * FT)
    expect(s.styleFilled).not.toContain('storeys')
    expect(s.styleFilled).not.toContain('roofType')
    // A different roof than the style's: its pitch is asked, not borrowed.
    const t = parseDescription('tudor with a hip roof')
    expect(t.roofType).toBe('hip')
    expect(t.pitch).toBeUndefined()
    expect(nextQuestion({ ...t, insideWalls: 'wood-2x4', bedrooms: 3, garage: { cars: 0 }, footprint: { widthMm: 36 * FT, depthMm: 28 * FT }, studSize: '2x6', studSpacingIn: 16, dig: 'crawlspace' })?.id).toBe('roof-pitch')
  })

  it('a style with a garage named reads the garage as the house\'s', () => {
    const s = parseDescription('tudor with a 2 car garage on the left')
    expect(s.buildingType).toBe('house')
    expect(s.garage).toEqual({ cars: 2, side: 'left' })
    expect(parseDescription('rancher').garage).toEqual({ cars: 2 })
    expect(parseDescription('rancher, no garage').garage).toEqual({ cars: 0 })
  })

  it('a brownstone stands four storeys of outside walls with a flat roof', () => {
    const { spec, build } = runThrough('brownstone')
    expect(spec.bldgUse).toBe('open')
    expect(build.storeys).toBe(4)
    expect(build.roof).toEqual({ element: 'Flat', pitch: '0:12' })
    expect(build.drawn.widthMm).toBeCloseTo(20 * FT)
    expect(build.drawn.depthMm).toBeCloseTo(50 * FT)
    expect(build.config.ceilingHeightM).toBeCloseTo(10 * FT / 1000)
    // "5 storey brownstone" keeps the five.
    expect(parseDescription('5 storey brownstone').buildingStoreys).toBe(5)
    // Brownstone apartments: suites on four storeys, sized by the suites.
    const apt = parseDescription('brownstone apartments')
    expect(apt).toMatchObject({ buildingType: 'apartment', aptStoreys: 4 })
    expect(apt.footprint).toBeUndefined()
  })

  it('the style row switches the template and keeps what was said', () => {
    let s = parseDescription('tudor 3 bedroom, 9 foot walls')
    expect(summarize(s)[0]).toMatchObject({ key: 'style', text: 'Tudor template', filled: true })
    const q = questionFor(s, 'style')!
    expect(q.options!.map((o) => o.value)).toContain('cape-cod')
    expect(q.because).toMatch(/half-timber/)
    s = answerQuestion(s, 'style', 'cape-cod')
    expect(s).toMatchObject({ style: 'cape-cod', storeys: 1, roofType: 'gable', pitch: 12, bedrooms: 3 })
    expect(s.wallHeightMm).toBeCloseTo(9 * FT)
    s = answerQuestion(s, 'style', 'none')
    expect(s.style).toBeUndefined()
    expect(s.storeys).toBeUndefined()
    expect(s.roofType).toBeUndefined()
    expect(s.bedrooms).toBe(3)
    expect(s.wallHeightMm).toBeCloseTo(9 * FT)
  })

  it('an answer overrules the style, and a later style change leaves it', () => {
    let s = parseDescription('farmhouse')
    s = answerQuestion(s, 'roof', 'hip')
    expect(s.styleFilled).not.toContain('roofType')
    s = answerQuestion(s, 'style', 'prairie')
    expect(s.roofType).toBe('hip')
    // The pitch was the farmhouse's, not the user's: the Prairie's goes with the hip.
    expect(s.pitch).toBe(4)
  })

  it('one style at a time', () => {
    const s = parseDescription('tudor brownstone')
    expect(s.style).toBe('tudor')
    expect(s.unclear.join()).toMatch(/brownstone/)
  })

  it('a house with no style named shows the style row, never asks it', () => {
    const s = parseDescription('3 bedroom house')
    expect(summarize(s)[0]).toMatchObject({ key: 'style', text: 'No house style', filled: true })
    expect(parseDescription('24 x 30 garage').style).toBeUndefined()
    expect(summarize(parseDescription('24 x 30 garage')).some((i) => i.key === 'style')).toBe(false)
  })
})
