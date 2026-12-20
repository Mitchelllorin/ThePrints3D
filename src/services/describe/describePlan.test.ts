import { describe, expect, it } from 'vitest'
import { parseDescription } from './parseDescription'
import {
  answerQuestion, nextQuestion, questionFor, remainingCount, spaceAlongWall, summarize, summaryLine, toBuild,
} from './describePlan'

const FT = 304.8
const EXAMPLE = '24 by 30 garage, 9 foot walls, 2x6 at 16, 4/12 gable, overhead door on the front, man door on the left side'

describe('summary', () => {
  it('reads as one compact line per item', () => {
    expect(summaryLine(parseDescription(EXAMPLE))).toBe(
      "Footprint 24 x 30 · Walls 9' · 2x6 @ 16 · Gable 4/12 · Overhead front · Man door left",
    )
  })

  it('lists the floor as still to ask when it was not said', () => {
    const items = summarize(parseDescription(EXAMPLE))
    expect(items.find((i) => i.key === 'floor')).toMatchObject({ filled: false })
  })

  it('metric stays metric', () => {
    const line = summaryLine(parseDescription('7.2 x 9 m, 2.4 m walls'))
    expect(line).toBe('Footprint 7.2 x 9 m · Walls 2.4 m')
  })
})

describe('the General asks only what is missing, in build order', () => {
  it('the brief example: one question, the floor', () => {
    const spec = parseDescription(EXAMPLE)
    expect(remainingCount(spec)).toBe(1)
    const q = nextQuestion(spec)
    expect(q?.id).toBe('floor')
    expect(q?.suggested).toBe('slab') // a garage: suggested, not filled
    expect(parseDescription(EXAMPLE).floor).toBeUndefined()
  })

  it('nothing said: footprint first, then walls, framing, floor, roof', () => {
    let spec = parseDescription('')
    const order: string[] = []
    const answers: Record<string, string> = {
      footprint: '20 x 24', walls: '8', framing: '2x4@16', floor: 'slab', roof: 'gable', 'roof-pitch': '6',
    }
    for (let q = nextQuestion(spec); q; q = nextQuestion(spec)) {
      order.push(q.id)
      spec = answerQuestion(spec, q.id, answers[q.id])
      if (order.length > 10) break
    }
    expect(order).toEqual(['footprint', 'walls', 'framing', 'floor', 'roof', 'roof-pitch'])
    expect(spec.footprint?.widthMm).toBeCloseTo(20 * FT)
    expect(spec.wallHeightMm).toBeCloseTo(8 * FT)
    expect(spec.pitch).toBe(6)
  })

  it('half the framing said: asks only the half that is missing', () => {
    expect(nextQuestion(parseDescription('20x20 8ft walls 2x6'))?.id).toBe('framing-spacing')
    expect(nextQuestion(parseDescription('20x20 8ft walls at 16'))?.id).toBe('framing-size')
    expect(nextQuestion(parseDescription('20x20 8ft walls steel studs at 16'))?.id).toBe('framing-steel')
  })

  it('a roof type with no pitch asks the pitch only', () => {
    const q = nextQuestion(parseDescription('20x20 8ft walls 2x4 at 16 slab hip'))
    expect(q?.id).toBe('roof-pitch')
  })

  it('an opening with no wall is asked about last, after the roof', () => {
    const spec = parseDescription('20x20 8ft walls 2x4 at 16 slab flat roof, a window')
    expect(nextQuestion(spec)?.id).toBe('opening-0')
    const done = answerQuestion(spec, 'opening-0', 'back')
    expect(nextQuestion(done)).toBeNull()
  })

  it('"on the side" asks left or right', () => {
    const q = nextQuestion(parseDescription('20x20 8ft walls 2x4 at 16 slab flat roof, man door on the side'))
    expect(q?.options?.map((o) => o.value)).toEqual(['left', 'right'])
  })

  it('an L-shape asks for the drawing tools, never a size', () => {
    const q = nextQuestion(parseDescription('L-shaped house'))
    expect(q?.kind).toBe('draw')
  })

  it('typed answers go back through the parser', () => {
    const spec = answerQuestion(parseDescription(''), 'walls', 'nine and a half foot')
    expect(spec.wallHeightMm).toBeCloseTo(9.5 * FT)
  })

  it('every summary item can be tapped to edit', () => {
    const spec = parseDescription(EXAMPLE)
    for (const item of summarize(spec)) expect(questionFor(spec, item.key)).not.toBeNull()
  })

  it('an opening can be removed from the summary', () => {
    const spec = answerQuestion(parseDescription(EXAMPLE), 'opening-1', 'remove')
    expect(spec.openings).toHaveLength(1)
  })
})

describe('toBuild', () => {
  it('the brief example becomes a drawn project, framing config, roof and two openings', () => {
    const b = toBuild(answerQuestion(parseDescription(EXAMPLE), 'floor', 'slab'))
    expect(b.drawOutline).toBe(false)
    expect(b.drawn).toMatchObject({ wallTypeKey: 'wood-2x6', floor: 'slab', name: 'Garage 24 x 30' })
    expect(b.drawn.widthMm).toBeCloseTo(24 * FT)
    expect(b.config).toMatchObject({ studSpacingIn: 16, defaultStudSize: '2x6', ceilingHeightM: expect.closeTo(2.7432, 3) })
    expect(b.roof).toEqual({ element: 'Gable', pitch: '4:12' })
    expect(b.openings.map((o) => [o.subtype, o.side])).toEqual([['Garage', 'top'], ['Hinged Single', 'right']])
  })

  it('steel walls take the steel wall type', () => {
    expect(toBuild(parseDescription('20x20 3-5/8 steel at 16')).drawn.wallTypeKey).toBe('steel-3-5-8')
  })

  it('I-joists ask for an I-joist floor', () => {
    expect(toBuild(parseDescription('20x20 i-joist floor')).joistElement).toBe('I-Joist')
  })

  it('a shape that is not a rectangle opens the drawing tools on a blank sheet', () => {
    const b = toBuild(parseDescription('L-shaped house 9ft walls'))
    expect(b.drawOutline).toBe(true)
    expect(b.drawn.blank).toBe(true)
    expect(b.config.ceilingHeightM).toBeCloseTo(9 * FT / 1000)
  })
})

describe('spaceAlongWall', () => {
  it('spaces openings with equal gaps', () => {
    const { centres, unplaced } = spaceAlongWall(10, [2, 2])
    expect(unplaced).toEqual([])
    expect(centres[0]).toBeCloseTo(3)
    expect(centres[1]).toBeCloseTo(7)
  })
  it('leaves out what does not fit rather than overlapping', () => {
    const { unplaced } = spaceAlongWall(5, [4.5, 1])
    expect(unplaced).toEqual([1])
  })
})

describe('a house is asked what it is dug for', () => {
  const HOUSE = '2 storey 3 bedroom house, 36 x 28, 8 ft walls, 2x6 at 16, 6/12 gable, no garage'

  it('asks the dig before the floor, suggesting a crawlspace under joists', () => {
    let s = parseDescription(HOUSE)
    const asked: string[] = []
    for (let q = nextQuestion(s); q && q.id !== 'dig' && asked.length < 20; q = nextQuestion(s)) {
      asked.push(q.id)
      s = answerQuestion(s, q.id, q.suggested || q.options?.[0]?.value || '')
    }
    expect(asked).not.toContain('floor')
    const q = nextQuestion(s)
    expect(q?.id).toBe('dig')
    expect(q?.options?.map((o) => o.value)).toEqual(['basement', 'crawlspace', 'slab', 'none'])
    expect(q?.suggested).toBe('crawlspace')
  })

  it('a garage or a shop is not asked', () => {
    expect(summarize(parseDescription(EXAMPLE)).some((i) => i.key === 'dig')).toBe(false)
  })

  it('a basement puts the floor on joists and shows its sides and stage', () => {
    const s = answerQuestion(parseDescription(HOUSE), 'dig', 'basement')
    expect(s.floor).toBe('joists')
    const keys = summarize(s).map((i) => i.key)
    expect(keys).toEqual(expect.arrayContaining(['dig-sides', 'dig-stage']))
  })

  it('a slab dig makes the floor a slab, and a slab floor makes a basement a slab dig', () => {
    expect(answerQuestion(parseDescription(HOUSE), 'dig', 'slab').floor).toBe('slab')
    const b = answerQuestion(answerQuestion(parseDescription(HOUSE), 'dig', 'basement'), 'floor', 'slab')
    expect(b.dig).toBe('slab')
  })

  it('"full basement" in the words is read, and carried into the build', () => {
    const s = parseDescription(HOUSE + ', full basement')
    expect(s.dig).toBe('basement')
    expect(s.floor).toBe('joists')
    const shored = answerQuestion(answerQuestion(s, 'dig-sides', 'shored'), 'dig-stage', 'backfilled')
    expect(toBuild({ ...shored, layout: 'shell' }).excavation).toEqual({ dig: 'basement', sides: 'shored', stage: 'backfilled' })
  })

  it('"crawlspace" and "slab" are read too', () => {
    expect(parseDescription(HOUSE + ' on a crawlspace').dig).toBe('crawlspace')
    expect(parseDescription(HOUSE + ' on a slab').dig).toBe('slab')
  })
})
