import { describe, it, expect } from 'vitest'
import { computeTakeoff } from './takeoff'
import type { ParsedWall, TracedLine } from '../types'

const roofLine = (over: Partial<TracedLine>): TracedLine => ({
  id: 'r1', x1: 0, y1: 0, x2: 100, y2: 60,
  elementType: 'gable', size: '6:12', material: '', ...over,
})

// 1px = 100mm at this scale, so the rect is 10m × 6m.
const MM_PER_PX = 100

const baseInput = {
  scaleMmPerPx: MM_PER_PX, wallHeightM: 2.7,
  walls: [], plumbing: [], electrical: [], hvac: [], floors: [], roof: [],
  placedObjects: [],
}

const floorLine = (over: Partial<TracedLine>): TracedLine => ({
  id: 'f1', x1: 0, y1: 0, x2: 100, y2: 60,
  elementType: 'I-Joist', size: '16"', material: '', ...over,
})

describe('computeTakeoff — roof section (roofPlanes-backed)', () => {
  it('reports SLOPED covering area, not the flat footprint', () => {
    const sections = computeTakeoff({ ...baseInput, roof: [roofLine({})], roofOverhangM: 0 })
    const roof = sections.find((s) => s.title === 'Roof')
    expect(roof).toBeDefined()
    // 10×6 = 60 m² footprint = 645.8 sq ft flat. 6:12 (pitch .5) → ×1.118 ≈ 722 sq ft.
    const area = roof!.items.find((i) => i.key === 'gable')!
    expect(area.quantity).toBeGreaterThan(700)
    expect(area.quantity).toBeLessThan(740)
    // Sheets from the sloped area (23), strictly more than the flat-footprint count (21).
    const sheets = roof!.items.find((i) => i.key === '__sheets')!
    expect(sheets.quantity).toBe(23)
  })

  it('lists fascia and ridge/hip cap footage', () => {
    const sections = computeTakeoff({ ...baseInput, roof: [roofLine({})], roofOverhangM: 0 })
    const roof = sections.find((s) => s.title === 'Roof')!
    const fascia = roof.items.find((i) => i.key === '__fascia')!
    const cap = roof.items.find((i) => i.key === '__ridgecap')!
    expect(fascia.quantity).toBeGreaterThan(60) // 20 m of eave ≈ 65.6 ft
    expect(cap.quantity).toBeGreaterThan(30)    // 10 m ridge ≈ 32.8 ft
  })

  it('a hip roof reports hip cap footage (ridge + hips)', () => {
    const gable = computeTakeoff({ ...baseInput, roof: [roofLine({})], roofOverhangM: 0 })
      .find((s) => s.title === 'Roof')!.items.find((i) => i.key === '__ridgecap')!.quantity
    const hip = computeTakeoff({ ...baseInput, roof: [roofLine({ elementType: 'hip' })], roofOverhangM: 0 })
      .find((s) => s.title === 'Roof')!.items.find((i) => i.key === '__ridgecap')!.quantity
    expect(hip).toBeGreaterThan(gable) // hips add substantial cap length
  })

  it('a live ridge pitch override drives the area (steeper → more sheathing)', () => {
    const steep = computeTakeoff({
      ...baseInput, roofOverhangM: 0,
      roof: [roofLine({ ridge: { pitch: 1.0 } })], // 12:12
    }).find((s) => s.title === 'Roof')!.items.find((i) => i.key === 'gable')!.quantity
    const shallow = computeTakeoff({ ...baseInput, roof: [roofLine({})], roofOverhangM: 0 })
      .find((s) => s.title === 'Roof')!.items.find((i) => i.key === 'gable')!.quantity
    expect(steep).toBeGreaterThan(shallow)
  })

  it('no roof areas → no Roof section', () => {
    const sections = computeTakeoff({ ...baseInput, roof: [] })
    expect(sections.find((s) => s.title === 'Roof')).toBeUndefined()
  })
})


describe('computeTakeoff — floor sheet goods', () => {
  it('counts subfloor sheets only on decked floors, never on a slab', () => {
    const slab = computeTakeoff({ ...baseInput, floors: [floorLine({ elementType: 'Concrete Slab' })] })
      .find((s) => s.title === 'Floors')!
    // The slab is still measured — it is a concrete order — but it takes no deck.
    expect(slab.items.find((i) => i.key === 'Concrete Slab')!.quantity).toBe(645.8)
    expect(slab.items.find((i) => i.key === '__sheets')).toBeUndefined()
  })

  it('a slab beside a joist floor does not double the sheet count', () => {
    const mixed = computeTakeoff({
      ...baseInput,
      floors: [floorLine({ elementType: 'Concrete Slab' }), floorLine({ id: 'f2' })],
    }).find((s) => s.title === 'Floors')!
    // 10 × 6 m = 645.8 sq ft ÷ 32 = 21 sheets for the joist half, not 42 for both.
    expect(mixed.items.find((i) => i.key === '__sheets')!.quantity).toBe(21)
  })
})

describe('computeTakeoff — wall board', () => {
  it('reports board in its own section, so the cut list can replace only the framing estimate', () => {
    const wall = { id: 'w1', x1: 0, y1: 0, x2: 100, y2: 0, framingType: '2×6 wood', wallRole: 'wall' } as unknown as ParsedWall
    const sections = computeTakeoff({ ...baseInput, walls: [wall] })
    const board = sections.find((s) => s.title === 'Board & sheathing')!
    expect(board.items[0].key).toBe('__board')
    expect(board.items[0].quantity).toBeGreaterThan(0)
    // The framing estimate still exists; TakeoffPanel is what drops it.
    expect(sections.find((s) => s.title === 'Walls')).toBeDefined()
  })
})

const wall = (over: Partial<ParsedWall> & { id?: string } = {}): ParsedWall => ({
  id: 'w1', x1: 0, y1: 0, x2: 100, y2: 0,
  framingType: 'wood-2x6', wallRole: 'exterior-bearing',
  ...over,
} as unknown as ParsedWall)

const item = (sections: ReturnType<typeof computeTakeoff>, title: string, key: string) =>
  sections.find((s) => s.title === title)?.items.find((i) => i.key === key)

describe('computeTakeoff — foundation', () => {
  it('orders the slab’s concrete, base, barrier, mesh, bolts and forms', () => {
    const s = computeTakeoff({ ...baseInput, floors: [floorLine({ elementType: 'Concrete Slab' })] })
    // 10 × 6 m = 645.8 sq ft at 4" + 5% waste = 8.4 cu yd.
    expect(item(s, 'Foundation', '__slab')!.quantity).toBe(8.4)
    expect(item(s, 'Foundation', '__base')!.quantity).toBe(8.4)
    expect(item(s, 'Foundation', '__vb')!.quantity).toBe(710)
    expect(item(s, 'Foundation', '__mesh')!.quantity).toBe(15)
    // 32 m perimeter at 2.4 m o.c. (BCBC 9.23.6.1) = 14 bolts, plus the two end bolts.
    expect(item(s, 'Foundation', '__anchors')!.quantity).toBe(16)
    expect(item(s, 'Foundation', '__forms')!.quantity).toBe(105)
  })

  it('stands a joist floor on a stem wall instead of leaving it on the ground', () => {
    const s = computeTakeoff({ ...baseInput, floors: [floorLine({})] })
    // No wall lines drawn, so the wall follows the floor edge: 32 m = 105 ft.
    expect(item(s, 'Foundation', '__stem')!.quantity).toBe(5.4)
    // 105 ft at 2.4 m o.c. (BCBC 9.23.6.1) is 14 bolts, plus the two end bolts.
    expect(item(s, 'Foundation', '__stembolts')!.quantity).toBe(16)
    expect(item(s, 'Foundation', '__slab')).toBeUndefined()
  })

  it('walls, sills and covers the crawl under the bearing run, over gravel', () => {
    const s = computeTakeoff({ ...baseInput, walls: [wall()], floors: [floorLine({})] })
    // 32.8 ft of wall at 8" × 24", with waste.
    expect(item(s, 'Foundation', '__stem')!.quantity).toBe(1.7)
    expect(item(s, 'Foundation', '__stemforms')!.quantity).toBe(66) // both faces
    expect(item(s, 'Foundation', '__stembolts')!.quantity).toBe(7)
    expect(item(s, 'Foundation', '__sill')!.quantity).toBe(33)
    // 645.8 sq ft of crawl, plus a lap.
    expect(item(s, 'Foundation', '__groundcover')!.quantity).toBe(710)
    // 32.8 ft of trench, 24" wide, 4" of stone.
    expect(item(s, 'Foundation', '__gravel')!.quantity).toBe(0.8)
    expect(item(s, 'Foundation', '__slab')).toBeUndefined()
  })

  it('leaves a skid set on its own skids — no slab, no stem wall', () => {
    const s = computeTakeoff({ ...baseInput, floors: [floorLine({ elementType: 'Skids + 2x6' })] })
    expect(s.find((x) => x.title === 'Foundation')).toBeUndefined()
  })
})

describe('computeTakeoff — windows & doors', () => {
  const door = { type: 'door', widthM: 0.9144, heightM: 2.032, subtype: 'Hinged Single', orderAs: 'Door, 36"' }
  const window = { type: 'window', widthM: 1.2, heightM: 1.2, subtype: 'Fixed' }

  it('schedules the units by size, not as a head count', () => {
    const s = computeTakeoff({ ...baseInput, placedObjects: [door, window] })
    expect(item(s, 'Windows & doors', 'Door, 36"')!.quantity).toBe(1)
    // A 1.2 m unit is 47", so the schedule reads 3'-11" — the size on the order.
    expect(item(s, 'Windows & doors', 'Window, 3\'-11" × 3\'-11"')!.quantity).toBe(1)
  })

  it('adds the flashing, sill pans and foam the units need', () => {
    const s = computeTakeoff({ ...baseInput, placedObjects: [door, window] })
    expect(item(s, 'Windows & doors', '__flashing')!.quantity).toBe(1) // ~36 ft of rough-opening perimeter
    expect(item(s, 'Windows & doors', '__sillpans')!.quantity).toBe(1)
    expect(item(s, 'Windows & doors', '__foam')!.quantity).toBe(1)
  })

  it('says nothing when nothing is placed', () => {
    expect(computeTakeoff(baseInput).find((x) => x.title === 'Windows & doors')).toBeUndefined()
  })
})

describe('computeTakeoff — envelope', () => {
  it('insulates, wraps and sides the exterior walls by measured area', () => {
    const s = computeTakeoff({ ...baseInput, walls: [wall()] })
    // 10 m of wall × 2.7 m high = 290.6 sq ft.
    expect(item(s, 'Envelope', 'Batt insulation, R-21 (walls)')!.quantity).toBe(290.6)
    // 290.6 × 1.1 ÷ 100 = 3.2 → 4 squares; ÷ 300 = 1.07 → 2 wrap rolls.
    expect(item(s, 'Envelope', '__siding')!.quantity).toBe(4)
    expect(item(s, 'Envelope', '__wrap')!.quantity).toBe(2)
  })

  it('leaves an interior partition uninsulated', () => {
    const s = computeTakeoff({ ...baseInput, walls: [wall({ wallRole: 'interior-bearing' })] })
    expect(s.find((x) => x.title === 'Envelope')).toBeUndefined()
  })

  it('buys underlayment, shingles and venting off the SLOPED roof area', () => {
    const s = computeTakeoff({ ...baseInput, roof: [roofLine({})], roofOverhangM: 0 })
    // 722 sq ft sloped × 1.1 = 794.5 → 8 squares, 2 rolls of underlayment.
    expect(item(s, 'Envelope', '__shingles')!.quantity).toBe(8)
    expect(item(s, 'Envelope', '__underlay')!.quantity).toBe(2)
    expect(item(s, 'Envelope', '__ridgevent')!.quantity).toBeGreaterThan(0)
    expect(item(s, 'Envelope', '__dripedge')!.quantity).toBeGreaterThan(0)
  })
})

describe('computeTakeoff — fasteners & consumables', () => {
  it('counts nails off the studs, and no hangers at the rim of a platform floor', () => {
    const s = computeTakeoff({ ...baseInput, walls: [wall()], floors: [floorLine({})] })
    // 32.8 ft at 16" o.c. = 25 studs → 3.8 lb of 16d.
    expect(item(s, 'Fasteners & consumables', '__16d')!.quantity).toBe(3.8)
    // The joists bear on the wall below and are end-nailed through the rim
    // (BCBC 9.23.9.1, 9.23.9.3): nothing hangs there.
    expect(item(s, 'Fasteners & consumables', '__hangers')).toBeUndefined()
  })

  it('says nothing on an empty model', () => {
    expect(computeTakeoff(baseInput).find((x) => x.title === 'Fasteners & consumables')).toBeUndefined()
  })

  it('orders the screws, roofing nails and siding nails it used to skip', () => {
    const s = computeTakeoff({
      ...baseInput, walls: [wall()], floors: [floorLine({})], roof: [roofLine({})], roofOverhangM: 0,
    })
    // 39 sheets of wall and ceiling board at 32 screws each — 4.3 lb, so one 5 lb box.
    expect(item(s, 'Fasteners & consumables', '__drywall')!.quantity).toBe(1)
    // 8 squares of shingle and 4 squares of siding, at 1.5 lb a square.
    expect(item(s, 'Fasteners & consumables', '__roofnails')!.quantity).toBeCloseTo(11.9, 0)
    expect(item(s, 'Fasteners & consumables', '__sidingnails')!.quantity).toBeCloseTo(4.8, 0)
  })
})

describe('computeTakeoff — excavation & footings', () => {
  it('digs the footprint and the footing trenches, then hauls the spoil', () => {
    const s = computeTakeoff({ ...baseInput, walls: [wall()], floors: [floorLine({})] })
    // 645.8 sq ft plus a 2 ft margin round 105 ft of perimeter, 6" deep.
    expect(item(s, 'Excavation', '__topsoil')!.quantity).toBe(15.8)
    // 32.8 ft of exterior wall × 24" × 16".
    expect(item(s, 'Excavation', '__trench')!.quantity).toBe(3.2)
    // Bulked 25% on the way to the truck.
    expect(item(s, 'Excavation', '__haul')!.quantity).toBe(23.9)
  })

  it('puts a strip footing and two bars under the exterior walls', () => {
    const s = computeTakeoff({ ...baseInput, walls: [wall()] })
    // 32.8 ft × 16" × 8" = 1.1 cu yd, with no slab drawn.
    expect(item(s, 'Foundation', '__footing')!.quantity).toBe(1.1)
    // Two continuous bars over 32.8 ft = 65.6 ft → four 20 ft sticks.
    expect(item(s, 'Foundation', '__rebar')!.quantity).toBe(4)
    expect(item(s, 'Foundation', '__slab')).toBeUndefined()
  })

  it('digs nothing on an empty model', () => {
    expect(computeTakeoff(baseInput).find((x) => x.title === 'Excavation')).toBeUndefined()
  })
})

describe('computeTakeoff — finishes', () => {
  it('orders tape, mud, primer and paint off the boarded area', () => {
    const s = computeTakeoff({ ...baseInput, walls: [wall()] })
    // 581.3 sq ft boarded (both faces).
    expect(item(s, 'Finishes', '__tape')!.quantity).toBe(2)
    expect(item(s, 'Finishes', '__mud')!.quantity).toBe(2)
    expect(item(s, 'Finishes', '__primer')!.quantity).toBe(2)
    expect(item(s, 'Finishes', '__paint')!.quantity).toBe(4) // two coats
  })

  it('beads the corners and runs base round the ground floor', () => {
    const corner = wall({ id: 'w2', x1: 100, y1: 0, x2: 100, y2: 100, wallRole: 'interior-bearing' })
    const s = computeTakeoff({ ...baseInput, walls: [wall(), corner], floors: [floorLine({})] })
    expect(item(s, 'Finishes', '__bead')!.quantity).toBe(1) // one junction, 8.9 ft of bead = 1 stick
    expect(item(s, 'Finishes', '__base')!.quantity).toBe(110) // 105 ft perimeter + 5% waste
  })

  it('cases every opening', () => {
    const s = computeTakeoff({
      ...baseInput, walls: [wall()],
      placedObjects: [{ type: 'door', widthM: 0.9144, heightM: 2.032 }],
    })
    // 2 × (3 ft + 6.7 ft) = 19.3 ft, plus waste.
    expect(item(s, 'Finishes', '__casing')!.quantity).toBe(20)
  })
})

describe('computeTakeoff — MEP buying units and the device schedule', () => {
  it('buys PEX by the coil and counts an elbow at each end of a run', () => {
    const line = { id: 'p1', x1: 0, y1: 0, x2: 100, y2: 0, elementType: 'Supply Line', size: '1/2"', material: 'PEX' } as TracedLine
    const s = computeTakeoff({ ...baseInput, plumbing: [line] })
    // 32.8 ft of 1/2" PEX is one 100 ft coil.
    expect(item(s, 'Plumbing fittings & fixtures', 'PEX 1/2" (100 ft)')!.quantity).toBe(1)
    expect(item(s, 'Plumbing fittings & fixtures', '__elbows')!.quantity).toBe(2)
  })

  it('counts placed fixtures and devices by name', () => {
    const s = computeTakeoff({
      ...baseInput,
      placedObjects: [{ type: 'toilet' }, { type: 'duplex-outlet' }, { type: 'switch' }],
    })
    expect(item(s, 'Plumbing fittings & fixtures', 'Toilets')!.quantity).toBe(1)
    expect(item(s, 'Electrical devices & wire', 'Duplex outlets (15A)')!.quantity).toBe(1)
    expect(item(s, 'Electrical devices & wire', 'Switches')!.quantity).toBe(1)
    // A scheduled device is not ALSO furniture — one line, one order.
    expect(s.find((x) => x.title === 'Fixtures & objects')).toBeUndefined()
  })

  it('buys wire by the 250 ft coil', () => {
    const line = { id: 'e1', x1: 0, y1: 0, x2: 100, y2: 0, elementType: 'Circuit Run', size: '20A', material: '12/2 Romex' } as TracedLine
    const s = computeTakeoff({ ...baseInput, electrical: [line] })
    expect(item(s, 'Electrical devices & wire', '12/2 Romex (250 ft coils)')!.quantity).toBe(1)
  })
})

describe('computeTakeoff — ceiling board', () => {
  it('counts the ceiling as sheet goods, on the top storey only', () => {
    const s = computeTakeoff({ ...baseInput, walls: [wall()], floors: [floorLine({})] })
    // 645.8 sq ft of ceiling ÷ 32 sq ft a sheet = 21 sheets.
    expect(item(s, 'Board & sheathing', '__ceiling')!.quantity).toBe(21)
    // Two storeys: the lower floor has a floor above it, so only the top one is a
    // ceiling and the 21 does not double.
    const two = computeTakeoff({
      ...baseInput, walls: [wall()],
      floors: [floorLine({}), floorLine({ id: 'f2', level: 1 })],
    })
    expect(item(two, 'Board & sheathing', '__ceiling')!.quantity).toBe(21)
  })

  it('tapes and muds the ceiling with the walls', () => {
    const wallOnly = computeTakeoff({ ...baseInput, walls: [wall()] })
    const withCeiling = computeTakeoff({ ...baseInput, walls: [wall()], floors: [floorLine({})] })
    // 581.3 sq ft alone → 2 rolls; 1,227.1 sq ft with the ceiling → 4.
    expect(item(wallOnly, 'Finishes', '__tape')!.quantity).toBe(2)
    expect(item(withCeiling, 'Finishes', '__tape')!.quantity).toBe(4)
    expect(item(withCeiling, 'Finishes', '__mud')!.quantity).toBe(3)
  })

  it('still orders no board on an empty model', () => {
    expect(computeTakeoff(baseInput).find((x) => x.title === 'Board & sheathing')).toBeUndefined()
  })
})

describe('computeTakeoff — HVAC equipment', () => {
  it('schedules the furnace and the air devices as mechanical, not furniture', () => {
    const s = computeTakeoff({
      ...baseInput,
      placedObjects: [{ type: 'furnace' }, { type: 'supply-register' }, { type: 'supply-register' }, { type: 'return-grille' }],
    })
    expect(item(s, 'HVAC equipment', 'Furnaces')!.quantity).toBe(1)
    expect(item(s, 'HVAC equipment', 'Supply registers')!.quantity).toBe(2)
    expect(item(s, 'HVAC equipment', 'Return grilles')!.quantity).toBe(1)
    expect(item(s, 'HVAC equipment', '__filters')!.quantity).toBe(1)
    // Scheduled once, not once as equipment and again as furniture.
    expect(s.find((x) => x.title === 'Fixtures & objects')).toBeUndefined()
  })

  it('puts the drain stack in the plumbing schedule, not the furniture list', () => {
    const s = computeTakeoff({ ...baseInput, placedObjects: [{ type: 'drain-stack' }] })
    expect(item(s, 'Plumbing fittings & fixtures', 'Drain stacks, 3"')!.quantity).toBe(1)
    expect(s.find((x) => x.title === 'Fixtures & objects')).toBeUndefined()
  })
})

describe('computeTakeoff — the range', () => {
  it('schedules the range as a 240 V electrical device, not furniture', () => {
    const s = computeTakeoff({ ...baseInput, placedObjects: [{ type: 'stove' }] })
    expect(item(s, 'Electrical devices & wire', 'Ranges, 240 V')!.quantity).toBe(1)
    expect(s.find((x) => x.title === 'Fixtures & objects')).toBeUndefined()
  })
})

describe('computeTakeoff — stairs', () => {
  const stair = (subtype: string) => ({ type: 'stairs', subtype, widthM: 0.9144 })

  it('solves the flight from the storey height, not from the box on the plan', () => {
    const s = computeTakeoff({ ...baseInput, walls: [wall()], placedObjects: [stair('Straight')] })
    // 2.7 m walls + 0.32 m floor build-up = 3.02 m rise → 17 equal risers.
    expect(item(s, 'Stairs', '__steps')!.quantity).toBe(17)
    // 16 treads, 3 ft wide, ripped out of 12 ft boards: 48 ft + waste = 5 boards.
    expect(item(s, 'Stairs', '__treads')!.quantity).toBe(5)
    // One 16.6 ft sloped stringer, two per flight, nested into 16 ft stock: 3.
    expect(item(s, 'Stairs', '__stringers')!.quantity).toBe(3)
    expect(item(s, 'Stairs', '__handrail')!.quantity).toBeGreaterThan(15)
    expect(s.find((x) => x.title === 'Fixtures & objects')).toBeUndefined()
  })

  it('adds a landing for a stair that turns', () => {
    const s = computeTakeoff({ ...baseInput, walls: [wall()], placedObjects: [stair('L-shaped')] })
    expect(item(s, 'Stairs', '__steps')!.quantity).toBe(17)
    expect(item(s, 'Stairs', '__landing')!.quantity).toBe(1)
    // Two flights of treads, so fewer treads than the straight run.
    expect(item(s, 'Stairs', '__treads')!.quantity).toBe(4)
  })
})

describe('computeTakeoff — the ceiling', () => {
  const wall = (x1: number, y1: number, x2: number, y2: number): ParsedWall =>
    ({ x1, y1, x2, y2, thickness: 1, source: 'user', wallRole: 'exterior-bearing' } as ParsedWall)
  const walls = [wall(0, 0, 100, 0), wall(100, 0, 100, 60), wall(100, 60, 0, 60), wall(0, 60, 0, 0)]

  it('orders the ceiling joists, and boards the ceiling once, not on top of the floor', () => {
    const floor = floorLine({ elementType: 'Concrete Slab', size: '4in', material: 'Concrete' })
    const ceiling = floorLine({ id: 'c', elementType: 'Ceiling joists', size: '16"', material: '2x10' })
    const sections = computeTakeoff({ ...baseInput, walls, floors: [floor, ceiling] })
    const joists = sections.find((s) => s.title === 'Ceiling')
    expect(joists?.items).toHaveLength(1)
    expect(joists!.items[0].label).toBe("Ceiling joists, 2x10 x 20'")   // 6 m span → 19.7 ft → 20'
    const board = sections.find((s) => s.title === 'Board & sheathing')!.items.find((i) => i.key === '__ceiling')!
    // 10 m x 6 m = 645.8 sq ft → 21 sheets. Counting the slab as well was 41.
    expect(board.quantity).toBe(21)
  })
})

describe('computeTakeoff — concrete and masonry walls', () => {
  const wall = (over: Partial<ParsedWall>): ParsedWall => ({ x1: 0, y1: 0, x2: 100, y2: 0, thickness: 2, source: 'user', ...over } as ParsedWall)
  it('orders a podium wall by the yard, not as studs', () => {
    const sections = computeTakeoff({ ...baseInput, walls: [wall({ framingType: 'concrete' })] })
    expect(sections.find((s) => s.title === 'Walls')).toBeUndefined()
    const m = sections.find((s) => s.title === 'Concrete & masonry walls')!
    // 10 m = 32.8 ft long, 2.7 m = 8.86 ft high, 8" thick: 7.2 cu yd, +5%.
    expect(m.items.find((i) => i.key === '__castYd')!.quantity).toBeCloseTo(7.5, 0)
  })
  it('names a fire separation on the framing line', () => {
    const sections = computeTakeoff({ ...baseInput, walls: [wall({ framingType: 'wood-2x6', fireSeparation: '1 h fire separation (BCBC 3.3.4.2)' })] })
    expect(sections.find((s) => s.title === 'Walls')!.items[0].label).toBe('wood-2x6, fire separation')
  })
})
