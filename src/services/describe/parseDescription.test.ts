import { describe, expect, it } from 'vitest'
import { normalizeDescription, parseDescription, type DescribeSpec } from './parseDescription'

const FT = 304.8
const IN = 25.4
const close = (a: number | undefined, b: number) => expect(a).toBeCloseTo(b, 0)
const p = (s: string): DescribeSpec => parseDescription(s)

describe('parseDescription — the brief example', () => {
  it('reads the whole garage line', () => {
    const s = p('24 by 30 garage, 9 foot walls, 2x6 at 16, 4/12 gable, overhead door on the front, man door on the left side')
    close(s.footprint?.widthMm, 24 * FT)
    close(s.footprint?.depthMm, 30 * FT)
    close(s.wallHeightMm, 9 * FT)
    expect(s.studSize).toBe('2x6')
    expect(s.studSpacingIn).toBe(16)
    expect(s.roofType).toBe('gable')
    expect(s.pitch).toBe(4)
    expect(s.buildingType).toBe('garage')
    expect(s.openings).toEqual([
      { kind: 'overhead', count: 1, wall: 'front', widthMm: undefined, heightMm: undefined },
      { kind: 'door', count: 1, wall: 'left', widthMm: undefined, heightMm: undefined },
    ])
    expect(s.unclear).toEqual([])
  })

  it('reads the same line as speech, no punctuation, every number a word', () => {
    const s = p('twenty four by thirty garage nine foot walls two by six at sixteen four twelve pitch gable overhead door on the front man door on the left side')
    close(s.footprint?.widthMm, 24 * FT)
    close(s.wallHeightMm, 9 * FT)
    expect(s.studSize).toBe('2x6')
    expect(s.studSpacingIn).toBe(16)
    expect(s.pitch).toBe(4)
    expect(s.roofType).toBe('gable')
    expect(s.openings.map((o) => [o.kind, o.wall])).toEqual([['overhead', 'front'], ['door', 'left']])
    expect(s.unclear).toEqual([])
  })
})

describe('footprint', () => {
  it.each([
    ['24x30', 24, 30],
    ['24 x 30', 24, 30],
    ['24 by 30', 24, 30],
    ["24' x 30'", 24, 30],
    ['24 ft by 30 ft', 24, 30],
    ['24 foot by 30 foot', 24, 30],
    ['24 wide by 30 deep', 24, 30],
    ['24 X 30', 24, 30],
    ['24×30', 24, 30],
    ["24'6\" x 30'", 24.5, 30],
    ['twenty four by thirty six', 24, 36],
    ['forty by sixty pole barn', 40, 60],
  ])('%s', (text, w, d) => {
    const s = p(text)
    close(s.footprint?.widthMm, w * FT)
    close(s.footprint?.depthMm, d * FT)
  })

  it('metric in metres, unit on the last number only', () => {
    const s = p('7.2 x 9 m')
    close(s.footprint?.widthMm, 7200)
    close(s.footprint?.depthMm, 9000)
  })

  it('metric in millimetres, written or bare four-figure', () => {
    close(p('7200 x 9000 mm').footprint?.depthMm, 9000)
    close(p('7200 by 9000').footprint?.widthMm, 7200)
    close(p('6 metres by 8 metres').footprint?.depthMm, 8000)
  })

  it('an L-shape is flagged for drawing, not built as a rectangle', () => {
    const s = p('L-shaped house 40 by 30')
    expect(s.shape).toBe('l shaped')
  })

  it('a second size it cannot place goes to Didn\'t catch', () => {
    const s = p('24 x 30 and 12 x 12')
    close(s.footprint?.widthMm, 24 * FT)
    expect(s.unclear).toContain('12 x 12')
  })
})

describe('wall height', () => {
  it.each([
    ['9 foot walls', 9],
    ["8' walls", 8],
    ['10 ft ceilings', 10],
    ['nine foot walls', 9],
    ['walls are 12 feet', 12],
    ['wall height 10', 10],
    ['9 and a half foot walls', 9.5],
    ['9 ft 6 walls', 9.5],
    ['14 foot sidewalls', 14],
  ])('%s', (text, ft) => close(p(text).wallHeightMm, ft * FT))

  it('metric', () => {
    close(p('2.4 m walls').wallHeightMm, 2400)
    close(p('2400mm walls').wallHeightMm, 2400)
  })

  it('a height no wall has is not taken', () => {
    const s = p('90 foot walls')
    expect(s.wallHeightMm).toBeUndefined()
    expect(s.unclear.join(' ')).toContain('90ft walls')
  })
})

describe('framing', () => {
  it.each([
    ['2x4 at 16', '2x4', 16],
    ['2x6 16 OC', '2x6', 16],
    ['2x6 @ 24', '2x6', 24],
    ['2 by 6 at 24 inch centres', '2x6', 24],
    ['two by six at sixteen', '2x6', 16],
    ['two by four sixteen on center', '2x4', 16],
    ['2x6 at 16 o.c.', '2x6', 16],
    ['2x8 walls 24 inch centers', '2x8', 24],
  ])('%s', (text, size, oc) => {
    const s = p(text)
    expect(s.studSize).toBe(size)
    expect(s.studSpacingIn).toBe(oc)
  })

  it('steel stud, no width: material only, the General asks the width', () => {
    const s = p('steel stud at 16')
    expect(s.material).toBe('steel')
    expect(s.steelWidth).toBeUndefined()
    expect(s.studSpacingIn).toBe(16)
  })

  it('3-5/8 steel at 400 centres (metric spacing)', () => {
    const s = p('3-5/8 steel at 400 centres')
    expect(s.material).toBe('steel')
    expect(s.steelWidth).toBe('3-5/8')
    expect(s.studSpacingIn).toBe(16)
  })

  it('6 inch metal studs at 600', () => {
    const s = p('6 inch metal studs at 600')
    expect(s.steelWidth).toBe('6')
    expect(s.studSpacingIn).toBe(24)
  })

  it('wood framed with no size', () => {
    const s = p('wood frame')
    expect(s.material).toBe('wood')
    expect(s.studSize).toBeUndefined()
  })

  it('12 OC is not a wall spacing the framer builds — reported, not rounded', () => {
    const s = p('2x6 at 12')
    expect(s.studSpacingIn).toBeUndefined()
    expect(s.unclear.join(' ')).toMatch(/at 12/)
  })
})

describe('roof', () => {
  it.each([
    ['4/12 gable', 'gable', 4],
    ['gable 4 in 12', 'gable', 4],
    ['4 and 12 gable', 'gable', 4],
    ['four twelve pitch hip roof', 'hip', 4],
    ['6:12 hip', 'hip', 6],
    ['shed roof 2/12', 'shed', 2],
    ['lean-to 3 in 12', 'shed', 3],
    ['a 5 pitch gable roof', 'gable', 5],
    ['gable four twelve', 'gable', 4],
  ])('%s', (text, type, pitch) => {
    const s = p(text)
    expect(s.roofType).toBe(type)
    expect(s.pitch).toBe(pitch)
  })

  it('flat roof needs no pitch', () => {
    const s = p('flat roof')
    expect(s.roofType).toBe('flat')
    expect(s.pitch).toBeUndefined()
  })

  it('a bare "shed" is the building, not the roof', () => {
    const s = p('10 by 12 shed')
    expect(s.buildingType).toBe('shed')
    expect(s.roofType).toBeUndefined()
  })

  it('"gable end" is a wall, not a roof type — it is reported, not guessed', () => {
    const s = p('window on the gable end')
    expect(s.roofType).toBeUndefined()
    expect(s.unclear).toContain('gable end')
  })
})

describe('floor', () => {
  it.each([
    ['on a slab', 'slab'],
    ['slab on grade', 'slab'],
    ['concrete floor', 'slab'],
    ['on the ground', 'slab'],
    ['i-joist floor', 'i-joist'],
    ['TJI floor', 'i-joist'],
    ['floor joists', 'joists'],
    ['crawl space', 'joists'],
    ['on skids', 'skids'],
  ])('%s', (text, floor) => expect(p(text).floor).toBe(floor))

  it('2x10 joists is a floor, not a 2x10 stud', () => {
    const s = p('2x6 walls 2x10 joists')
    expect(s.floor).toBe('joists')
    expect(s.joistSize).toBe('2x10')
    expect(s.studSize).toBe('2x6')
  })
})

describe('openings', () => {
  it('16x7 overhead on the front', () => {
    const [o] = p('16x7 overhead on the front').openings
    expect(o.kind).toBe('overhead')
    close(o.widthMm, 16 * FT)
    close(o.heightMm, 7 * FT)
    expect(o.wall).toBe('front')
  })

  it('36 inch door', () => {
    const [o] = p('36 inch door').openings
    expect(o.kind).toBe('door')
    close(o.widthMm, 36 * IN)
    expect(o.wall).toBeNull()
  })

  it('3x4 window on the north wall', () => {
    const [o] = p('3x4 window on the north wall').openings
    expect(o.kind).toBe('window')
    close(o.widthMm, 3 * FT)
    close(o.heightMm, 4 * FT)
    expect(o.wall).toBe('north')
  })

  it('a door code: 3068 man door', () => {
    const [o] = p('3068 man door on the back').openings
    close(o.widthMm, 36 * IN)
    close(o.heightMm, 80 * IN)
    expect(o.wall).toBe('back')
  })

  it('two windows on the back and one on each side', () => {
    const s = p('two windows on the back and one on each side')
    expect(s.openings.map((o) => [o.kind, o.count, o.wall])).toEqual([
      ['window', 2, 'back'], ['window', 1, 'left'], ['window', 1, 'right'],
    ])
    expect(s.unclear).toEqual([])
  })

  it('"windows" with no number: count left for the General to ask', () => {
    const [o] = p('windows on the front').openings
    expect(o.count).toBe(0)
    expect(o.wall).toBe('front')
  })

  it('front door and back door name their walls', () => {
    const s = p('front door and a back door')
    expect(s.openings.map((o) => [o.kind, o.wall])).toEqual([['door', 'front'], ['door', 'back']])
  })

  it('"on the side" is a side wall, but which one is asked', () => {
    expect(p('man door on the side').openings[0].wall).toBe('side')
  })

  it('garage door, roll up door, slider, patio door, double doors', () => {
    expect(p('garage door').openings[0].kind).toBe('overhead')
    expect(p('roll-up door').openings[0].kind).toBe('overhead')
    expect(p('slider on the back').openings[0].kind).toBe('slider')
    expect(p('sliding glass door').openings[0].kind).toBe('slider')
    expect(p('double doors on the front').openings[0].kind).toBe('double-door')
  })

  it('plural with a number: two 10x8 overheads on the front', () => {
    expect(p('two 10x8 overheads on the front').openings[0]).toMatchObject({ kind: 'overhead', count: 2, wall: 'front' })
  })

  it('a 16 overhead is 16 feet wide', () => {
    close(p('a 16 overhead on the front').openings[0].widthMm, 16 * FT)
  })

  it('compass and front-and-back lists', () => {
    const s = p('windows on the east and west, door on the south side')
    expect(s.openings.map((o) => o.wall)).toEqual(['east', 'west', 'south'])
  })

  it('adjectives we do not model are reported, the door still counts', () => {
    const s = p('2 insulated overhead doors on the front')
    expect(s.openings[0]).toMatchObject({ kind: 'overhead', count: 2, wall: 'front' })
    expect(s.unclear).toContain('insulated (overhead doors)')
  })
})

describe("missing pieces and junk", () => {
  it('only a size: everything else is left blank', () => {
    const s = p('24 by 24')
    expect(s.footprint).toBeDefined()
    expect(s.wallHeightMm).toBeUndefined()
    expect(s.studSize).toBeUndefined()
    expect(s.roofType).toBeUndefined()
    expect(s.floor).toBeUndefined()
    expect(s.openings).toEqual([])
    expect(s.unclear).toEqual([])
  })

  it('speech filler is ignored, real words it cannot use are listed', () => {
    const s = p('um so I want like a 24 by 30 shop uh with a cupola and red metal siding please')
    close(s.footprint?.widthMm, 24 * FT)
    expect(s.buildingType).toBe('shop')
    expect(s.unclear).toEqual(['cupola', 'red metal siding'])
    // "metal siding" is not a steel stud.
    expect(s.material).toBeUndefined()
  })

  it('stray numbers are reported, never guessed at', () => {
    const s = p('24 by 30 with 7 and gable')
    expect(s.unclear).toContain('7')
  })

  it('nothing at all', () => {
    expect(p('')).toEqual({ openings: [], unclear: [] })
    expect(p('   ')).toEqual({ openings: [], unclear: [] })
  })

  it('pure junk', () => {
    const s = p('banana trampoline')
    expect(s.footprint).toBeUndefined()
    expect(s.unclear).toEqual(['banana trampoline'])
  })

  it('a house: storeys, bedrooms, baths and its garage', () => {
    const s = p('make a two-story three bedroom house with the garage')
    expect(s.storeys).toBe(2)
    expect(s.bedrooms).toBe(3)
    expect(s.buildingType).toBe('house')
    expect(s.garage).toEqual({ cars: undefined, side: undefined })
    expect(s.unclear).toEqual([])
    const r = p('3 bed 2.5 bath ranch with a double garage on the right')
    expect(r).toMatchObject({ storeys: 1, bedrooms: 3, bathrooms: 2.5, garage: { cars: 2, side: 'right' } })
  })

  it('a garage on its own is still the building', () => {
    const s = p('24 x 30 garage, 9 ft walls')
    expect(s.buildingType).toBe('garage')
    expect(s.garage).toBeUndefined()
  })

  it('more than two storeys is reported, not dropped', () => {
    const s = p('three storey house 30 by 40')
    expect(s.storeys).toBeUndefined()
    expect(s.unclear.join(' ')).toMatch(/3 storey/)
  })

  it('a long messy speech run with metric and steel', () => {
    const s = p('okay so 9 by 12 metres warehouse three metre walls six inch steel at 600 flat roof on a slab two roll up doors on the front')
    close(s.footprint?.widthMm, 9000)
    close(s.footprint?.depthMm, 12000)
    close(s.wallHeightMm, 3000)
    expect(s.steelWidth).toBe('6')
    expect(s.studSpacingIn).toBe(24)
    expect(s.roofType).toBe('flat')
    expect(s.floor).toBe('slab')
    expect(s.openings[0]).toMatchObject({ kind: 'overhead', count: 2, wall: 'front' })
    expect(s.unclear).toEqual([])
  })

  it('speech homophones: "to by for", "two by for"', () => {
    expect(p('to by for at sixteen').studSize).toBe('2x4')
    expect(p('two by for walls').studSize).toBe('2x4')
  })
})

describe('normalizeDescription', () => {
  it.each([
    ['Two by Six at Sixteen', '2 by 6 at 16'],
    ['four twelve pitch', '4/12 pitch'],
    ['nine foot walls', '9ft walls'],
    ['4 and 12', '4/12'],
    ['3-5/8 steel', '3.625 steel'],
    ['one hundred twenty', '120'],
  ])('%s → %s', (raw, want) => expect(normalizeDescription(raw)).toBe(want))
})

describe('every wall size a multi-family job uses (13 Dec 2026)', () => {
  it('reads 2x10 and 2x12 walls', () => {
    expect(p('2x10 exterior walls').studSize).toBe('2x10')
    expect(p('2x12 walls').studSize).toBe('2x12')
  })
  it('keeps 2x10 joists as joists, not walls', () => {
    const s = p('2x10 joists')
    expect(s.joistSize).toBe('2x10')
    expect(s.studSize).toBeUndefined()
  })
  it('reads 2-1/2 inch steel studs', () => {
    const s = p('2-1/2 steel studs')
    expect(s.material).toBe('steel')
    expect(s.steelWidth).toBe('2-1/2')
  })
  it('reads 8 inch on centre', () => {
    expect(p('2x6 walls at 8 oc').studSpacingIn).toBe(8)
  })
})
