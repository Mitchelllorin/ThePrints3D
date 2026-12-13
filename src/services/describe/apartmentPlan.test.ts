import { describe, it, expect } from 'vitest'
import { planApartment } from './apartmentPlan'
import { parseDescription } from './parseDescription'
import { answerQuestion, isApartment, isHouse, nextQuestion, toBuild } from './describePlan'

const FT = 304.8
const base = { woodStoreys: 4, parkadeLevels: 1, suitesPerFloor: 8, suiteRooms: true, shellThicknessMm: 5.5 * 25.4 }

describe('planApartment', () => {
  it('stacks wood storeys on the podium over P1, a double-loaded corridor on each', () => {
    const p = planApartment(base)
    expect(p.levels).toBe(5)
    expect(p.parkadeLevels).toBe(1)
    expect(p.firstWoodLevel).toBe(1)
    expect(p.totalSuites).toBe(32)
    expect(p.widthMm).toBeCloseTo((2 * 12 + 4 * 24) * FT)
    expect(p.depthMm).toBeCloseTo((2 * 28 + 6) * FT)
    for (let lv = 1; lv <= 4; lv++) {
      expect(p.walls.filter((w) => w.level === lv && w.kind === 'corridor')).toHaveLength(2)
      expect(p.walls.filter((w) => w.level === lv && w.kind === 'shell')).toHaveLength(4)
    }
    // The parkade is concrete and the electrical room: no suites, no wood framing.
    const concrete = new Set(['foundation', 'exit-core', 'vestibule', 'service', 'hoistway-core'])
    expect(p.walls.filter((w) => w.level === 0).every((w) => concrete.has(w.kind))).toBe(true)
    expect(p.rooms.some((r) => r.level === 0 && r.name === 'Parkade P1')).toBe(true)
    // Level 1 on the podium slab, joists above.
    expect(p.floors.find((f) => f.level === 1)?.kind).toBe('suspended-slab')
    expect(p.floors.find((f) => f.level === 2)?.kind).toBe('joists')
  })

  it('numbers the suites by Level: 101 on Level 1, not the parkade', () => {
    const p = planApartment(base)
    expect(p.rooms.some((r) => r.level === 1 && r.name === 'Suite 101')).toBe(true)
    expect(p.rooms.some((r) => r.level === 4 && r.name === 'Suite 401')).toBe(true)
    expect(p.rooms.some((r) => /^Suite 5/.test(r.name))).toBe(false)
  })

  it('goes down to P3: three parkade levels, each with its own slab and stair cores', () => {
    const p = planApartment({ ...base, parkadeLevels: 3, woodStoreys: 6 })
    expect(p.levels).toBe(9)
    expect(p.firstWoodLevel).toBe(3)
    expect([0, 1, 2].map((lv) => p.rooms.find((r) => r.level === lv && r.name.startsWith('Parkade'))?.name)).toEqual(['Parkade P3', 'Parkade P2', 'Parkade P1'])
    expect(p.floors.find((f) => f.level === 0)?.kind).toBe('slab')
    expect(p.floors.find((f) => f.level === 1)?.kind).toBe('suspended-slab')
    expect(p.floors.find((f) => f.level === 3)?.kind).toBe('suspended-slab')
    // The deepest level's walls are the drawn project; the ones above it get theirs.
    expect(p.walls.filter((w) => w.level === 0 && w.kind === 'foundation')).toHaveLength(0)
    expect(p.walls.filter((w) => w.level === 1 && w.kind === 'foundation')).toHaveLength(4)
    expect(p.walls.filter((w) => w.level === 2 && w.kind === 'exit-core')).toHaveLength(4)
    // The ramp comes down to P1 only.
    const gates = p.openings.filter((o) => o.label.startsWith('Parkade gate'))
    expect(gates.map((g) => g.level)).toEqual([2])
  })

  it('reaches the stairs and elevator from the parkade through a vestibule at least 1.8 m long', () => {
    const p = planApartment({ ...base, parkadeLevels: 2 })
    for (const lv of [0, 1]) {
      const vest = p.rooms.filter((r) => r.level === lv && /Vestibule/.test(r.name))
      expect(vest).toHaveLength(2)
      for (const v of vest) expect(Math.abs(v.y2 - v.y1)).toBeGreaterThanOrEqual(1800)
      expect(p.rooms.some((r) => r.level === lv && r.name === 'Elevator vestibule')).toBe(true)
      expect(p.openings.filter((o) => o.level === lv && /vestibule door/.test(o.label)).every((o) => o.subtype === '1 h rated')).toBe(true)
      expect(p.openings.filter((o) => o.level === lv && /Exit stair door/.test(o.label)).every((o) => o.subtype === '1.5 h rated')).toBe(true)
    }
    // Not on the wood storeys: they open straight onto the corridor.
    expect(p.rooms.some((r) => r.level === 2 && /Vestibule/.test(r.name))).toBe(false)
  })

  it('stacks an electrical room on every floor, in the same spot', () => {
    const p = planApartment({ ...base, parkadeLevels: 2, woodStoreys: 5 })
    const elec = p.rooms.filter((r) => r.name === 'Electrical room')
    expect(elec).toHaveLength(7)
    expect(new Set(elec.map((r) => `${r.x1},${r.y1},${r.x2},${r.y2}`)).size).toBe(1)
    expect(p.openings.filter((o) => /Electrical room door/.test(o.label))).toHaveLength(7)
  })

  it('gives every suite a rated entry door off the corridor and windows outside', () => {
    const p = planApartment(base)
    const entries = p.openings.filter((o) => o.subtype === 'Suite Entry (20 min)')
    expect(entries).toHaveLength(32)
    const corridorYs = [28 * FT, 34 * FT]
    expect(entries.every((o) => corridorYs.some((y) => Math.abs(o.y - y) < 1))).toBe(true)
    const living = p.openings.filter((o) => /(patio|balcony) door/.test(o.label))
    expect(living).toHaveLength(32)
    expect(living.every((o) => o.subtype === 'Patio Slider')).toBe(true)
    expect(living.every((o) => o.y === 0 || Math.abs(o.y - p.depthMm) < 1)).toBe(true)
    const shut = planApartment({ ...base, balconies: false })
    expect(shut.openings.filter((o) => /living window/.test(o.label))).toHaveLength(32)
    expect(shut.balconies).toHaveLength(0)
  })

  it('a patio off every Level 1 suite, a balcony off every suite above, stacked', () => {
    const p = planApartment({ ...base, parkadeLevels: 2, woodStoreys: 5 })
    const patios = p.balconies.filter((b) => b.kind === 'patio')
    const decks = p.balconies.filter((b) => b.kind !== 'patio')
    expect(patios).toHaveLength(8)
    expect(patios.every((b) => b.level === 2 && !b.stack)).toBe(true)
    // One per suite on Level 2, each repeating up to Level 5.
    expect(decks).toHaveLength(8)
    expect(decks.every((b) => b.level === 3 && b.stack)).toBe(true)
    // On the outside wall's centre line, the living room's width less a foot each end.
    const s = 5.5 * 25.4 / 2
    expect(p.balconies.every((b) => Math.abs(b.y1 - s) < 1 || Math.abs(b.y1 - (p.depthMm - s)) < 1)).toBe(true)
    expect(decks[0].x2 - decks[0].x1).toBeCloseTo(10 * FT)
    // No balconies over the parkade.
    expect(p.balconies.some((b) => b.level < 2)).toBe(false)
  })

  it('has two exit stairs from the parkade to the top floor, and an elevator on every level', () => {
    const p = planApartment(base)
    const stairs = p.openings.filter((o) => o.type === 'stairs')
    // Levels 0..3 climb to the next; on Level 4 the east one climbs on to the roof.
    expect(stairs).toHaveLength(2 * 4 + 1)
    expect(stairs.filter((o) => o.level === 4).map((o) => o.label)).toEqual(['Stair to the roof'])
    expect(p.openings.filter((o) => o.type === 'elevator')).toHaveLength(5)
    // The front door and the stairs' exits are at grade, on Level 1.
    expect(p.openings.find((o) => o.label === 'Front entrance')?.level).toBe(1)
    expect(p.openings.filter((o) => /^Exit door/.test(o.label)).map((o) => o.level)).toEqual([1, 1])
  })

  it('puts the elevator in its own hoistway: 2 h concrete through the parkade, 1 h rated wood above', () => {
    const p = planApartment({ ...base, parkadeLevels: 2 })
    const inside = (o: { x: number; y: number }, r: { x1: number; y1: number; x2: number; y2: number }) =>
      o.x > r.x1 && o.x < r.x2 && o.y > r.y1 && o.y < r.y2
    for (let lv = 0; lv < p.levels; lv++) {
      const core = lv < p.firstWoodLevel
      // Two walls of its own; the outside walls close the other two sides.
      const hw = p.walls.filter((w) => w.level === lv && w.kind === (core ? 'hoistway-core' : 'hoistway'))
      expect(hw.map((w) => Math.round(Math.hypot(w.x2 - w.x1, w.y2 - w.y1) / 25.4)).sort((a, b) => a - b)).toEqual([77, 113])
      const shaft = p.rooms.filter((r) => r.level === lv && r.name === 'Elevator hoistway')
      expect(shaft).toHaveLength(1)
      // Its entrance slides and is the closure for that rating (Table 3.1.8.4).
      const entrance = p.openings.filter((o) => o.level === lv && o.label.startsWith('Elevator entrance'))
      expect(entrance.map((o) => o.subtype)).toEqual([core ? 'Elevator entrance, 1.5 h rated' : 'Elevator entrance, 45 min rated'])
      expect(entrance[0].widthMm).toBeCloseTo(42 * 25.4)
      // The car, 6'-8" x 4'-3½" inside, stands in the shaft and faces its entrance.
      const car = p.openings.find((o) => o.level === lv && o.type === 'elevator')!
      expect(inside(car, shaft[0])).toBe(true)
      expect(car.widthMm).toBeCloseTo(80 * 25.4)
      expect(car.depthMm).toBeCloseTo(51.5 * 25.4)
      expect(Math.sign(car.facing!.y - car.y)).toBe(Math.sign(entrance[0].y - car.y))
    }
    expect(p.rooms.filter((r) => r.name === 'Elevator vestibule').map((r) => r.level)).toEqual([0, 1])
    expect(p.rooms.filter((r) => r.name === 'Elevator lobby').map((r) => r.level)).toEqual([2, 3, 4, 5])
    expect(p.summary.some((l) => l.includes('2010 x 610 mm stretcher (3.5.4.1)'))).toBe(true)
    expect(p.summary.some((l) => l.includes('pit about 5\'-0" below P2'))).toBe(true)
    expect(p.summary.some((l) => l.includes('2 h cast concrete through the parkade, 1 h through the wood storeys'))).toBe(true)
  })

  it('over 3 storeys with a flat roof, the east stair climbs on into a doghouse (BCBC 3.2.5.3)', () => {
    const p = planApartment(base)
    const area = (r: { x1: number; y1: number; x2: number; y2: number }) => (r.x2 - r.x1) * (r.y2 - r.y1)
    expect(p.rooftopLevel).toBe(5)
    // Over the east stair bay: 12 ft by 22 ft, at the back corner.
    expect(p.doghouse).toMatchObject({ x2: p.widthMm, y2: p.depthMm })
    expect(p.doghouse!.x2 - p.doghouse!.x1).toBeCloseTo(12 * FT)
    expect(p.doghouse!.y2 - p.doghouse!.y1).toBeCloseTo(22 * FT)
    expect(p.walls.filter((w) => w.level === 5).map((w) => w.kind)).toEqual(['rooftop', 'rooftop', 'rooftop', 'rooftop'])
    expect(p.openings.filter((o) => o.level === 5).map((o) => o.label)).toEqual(['Roof access door'])
    expect(p.rooms.filter((r) => r.level === 5).map((r) => r.name)).toEqual(['Stair to the roof'])
    // The main roof leaves the doghouse's bay out, and covers the rest.
    expect(p.roofRects.reduce((a, r) => a + area(r), 0)).toBeCloseTo(area(p.rects[0]) - area(p.doghouse!))
    expect(p.summary.some((l) => l.startsWith('Roof access (3.2.5.3'))).toBe(true)
    // Three storeys, or a roof of 1 in 4 or steeper: no stair to the roof.
    for (const q of [planApartment({ ...base, woodStoreys: 3 }), planApartment({ ...base, roofSlope: 4 })]) {
      expect(q.rooftopLevel).toBeUndefined()
      expect(q.walls.some((w) => w.kind === 'rooftop')).toBe(false)
      expect(q.openings.some((o) => o.label === 'Stair to the roof')).toBe(false)
      expect(q.roofRects).toEqual(q.rects)
    }
  })

  it('without a parkade, Level 1 is wood on a slab with its own front door', () => {
    const p = planApartment({ ...base, parkadeLevels: 0, woodStoreys: 3, suitesPerFloor: 7 })
    expect(p.levels).toBe(3)
    expect(p.firstWoodLevel).toBe(0)
    expect(p.walls.some((w) => w.kind === 'foundation' || w.kind === 'exit-core')).toBe(false)
    expect(p.openings.some((o) => o.label === 'Front entrance')).toBe(true)
    expect(p.totalSuites).toBe(21)
    expect(p.rooms.some((r) => r.level === 0 && r.name === 'Suite 101')).toBe(true)
  })

  it('reads a job saved with a podium as one parkade level', () => {
    expect(planApartment({ woodStoreys: 3, podium: true, suitesPerFloor: 6, suiteRooms: false, shellThicknessMm: 140 }).parkadeLevels).toBe(1)
  })

  it('leaves suites open when asked', () => {
    const p = planApartment({ ...base, suiteRooms: false })
    expect(p.walls.some((w) => w.kind === 'partition' && w.level === 2 && w.y1 !== w.y2 && w.x1 === w.x2 && w.y1 > 1000 && w.y1 < 28 * FT - 10 && w.y2 > 0)).toBe(false)
  })
})

describe('planApartment, an L of two wings', () => {
  const L = { ...base, suitesPerFloor: 11, shape: 'L' as const }
  const W = (12 + 2 * 24 + 62) * FT, H = (62 + 2 * 24 + 12) * FT

  it('joins two wings at a corner: six outside walls a storey, a floor and a roof area per wing', () => {
    const p = planApartment(L)
    expect(p.shape).toBe('L')
    expect(p.widthMm).toBeCloseTo(W)
    expect(p.depthMm).toBeCloseTo(H)
    expect(p.outlineMm).toHaveLength(6)
    expect(p.rects).toHaveLength(2)
    for (let lv = 2; lv <= 4; lv++) expect(p.walls.filter((w) => w.level === lv && w.kind === 'shell')).toHaveLength(6)
    expect(p.walls.filter((w) => w.level === 1 && w.kind === 'foundation')).toHaveLength(0)
    for (let lv = 0; lv <= 4; lv++) expect(p.floors.filter((f) => f.level === lv)).toHaveLength(2)
    // Nothing is laid out in the inside corner, where there is no building.
    const outside = (x: number, y: number) => x < W - 62 * FT && y > 62 * FT
    expect(p.walls.some((w) => outside((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2))).toBe(false)
    expect(p.openings.some((o) => outside(o.x, o.y))).toBe(false)
    expect(p.rooms.some((r) => outside((r.x1 + r.x2) / 2, (r.y1 + r.y2) / 2))).toBe(false)
  })

  it('lays out the suites round the corridor, one on the outside corner', () => {
    const p = planApartment(L)
    expect(p.totalSuites).toBe(44)
    const l1 = p.rooms.filter((r) => r.level === 1 && r.name.startsWith('Suite')).map((r) => r.name)
    expect(l1).toHaveLength(11)
    expect(new Set(l1).size).toBe(11)
    expect(l1[0]).toBe('Suite 101')
    // The corner suite: two outside walls, a window on each.
    const corner = p.rooms.find((r) => r.level === 1 && r.x2 === W && r.y1 === 0)!
    expect(p.openings.filter((o) => o.level === 1 && o.type === 'window' && o.label.startsWith(corner.name))).toHaveLength(2)
    // Every suite has its 20 min entry door.
    expect(p.openings.filter((o) => o.level === 1 && o.subtype === 'Suite Entry (20 min)')).toHaveLength(11)
    // An odd number is what an L lays out; an even ask is rounded up and said.
    const even = planApartment({ ...L, suitesPerFloor: 10 })
    expect(even.totalSuites / 4).toBe(11)
    expect(even.summary.some((s) => /odd numbers/.test(s))).toBe(true)
  })

  it('puts an exit stair at the end of each wing and the elevator and electrical room in the inside corner', () => {
    const p = planApartment(L)
    const stairs = p.openings.filter((o) => o.type === 'stairs' && o.level === 1)
    expect(stairs.map((o) => o.along).sort()).toEqual(['x', 'y'])
    // At least half the diagonal apart (BCBC 3.4.2.3; need not exceed 9 m with a corridor).
    expect(Math.hypot(stairs[0].x - stairs[1].x, stairs[0].y - stairs[1].y)).toBeGreaterThan(9000)
    for (let lv = 0; lv <= 4; lv++) {
      const elec = p.rooms.filter((r) => r.level === lv && r.name === 'Electrical room')
      expect(elec).toHaveLength(1)
      expect(elec[0].x2).toBeCloseTo(W - 34 * FT)
      expect(p.openings.filter((o) => o.level === lv && o.type === 'elevator')).toHaveLength(1)
    }
    // Both stairs reached through a vestibule on every parkade level, the elevator too.
    expect(p.rooms.filter((r) => r.level === 0 && /Vestibule/.test(r.name))).toHaveLength(2)
    expect(p.rooms.filter((r) => r.level === 0 && r.name === 'Elevator vestibule')).toHaveLength(1)
    // The hoistway in the inside corner: its own two walls, plus where the
    // vestibule's walls (parkade) or the storage room's (above) are its walls.
    expect(p.walls.filter((w) => w.level === 0 && w.kind === 'hoistway-core')).toHaveLength(4)
    expect(p.walls.filter((w) => w.level === 0 && w.kind === 'hoistway')).toHaveLength(0)
    for (let lv = 1; lv <= 4; lv++) expect(p.walls.filter((w) => w.level === lv && w.kind === 'hoistway')).toHaveLength(3)
    // Its door faces wing A's corridor, to the north.
    const car = p.openings.find((o) => o.level === 2 && o.type === 'elevator')!
    expect(car.facing!.y).toBeLessThan(car.y)
    expect(p.summary.some((l) => l.includes('STC 55 (5.8.1.1.(2))'))).toBe(true)
  })

  it('climbs to the roof from the south stair, the doghouse inside wing B', () => {
    const p = planApartment(L)
    const dh = p.doghouse!
    expect(p.rooftopLevel).toBe(5)
    expect(dh.y2).toBeCloseTo(H)
    expect(dh.x1).toBeCloseTo(W - 62 * FT)
    expect(p.openings.find((o) => o.label === 'Stair to the roof')?.along).toBe('x')
    // The roof pieces: wing A whole, wing B less the doghouse.
    expect(p.roofRects).toHaveLength(3)
  })

  it('turns the corridor round the corner with no dead end, and reports the walk to an exit', () => {
    const p = planApartment(L)
    const corr = p.walls.filter((w) => w.level === 2 && w.kind === 'corridor')
    expect(corr).toHaveLength(4)
    // Wing A's corridor meets wing B's: the outer walls meet at the corner.
    expect(corr.some((w) => w.y1 === 28 * FT && w.x2 === W - 28 * FT)).toBe(true)
    expect(corr.some((w) => w.x1 === W - 28 * FT && w.y1 === 28 * FT)).toBe(true)
    expect(p.maxTravelM).toBeGreaterThan(10)
    expect(p.maxTravelM).toBeLessThan(45)
    expect(p.summary.some((s) => /within the 45 m/.test(s))).toBe(true)
  })
})

describe('the walk to an exit stair', () => {
  it('warns when a long bar runs past 45 m sprinklered (BCBC 3.4.2.5.(1)(c))', () => {
    expect(planApartment(base).maxTravelM).toBeLessThan(45)
    const long = planApartment({ ...base, suitesPerFloor: 30 })
    expect(long.maxTravelM).toBeGreaterThan(45)
    expect(long.summary.some((s) => /over the 45 m/.test(s))).toBe(true)
  })
})

describe('Describe it, multi-family', () => {
  it('builds an L from the words: the outline is the drawn project', () => {
    let spec = parseDescription('L-shaped four storey apartment over a parkade, 11 suites a floor')
    expect(spec.aptShape).toBe('L')
    expect(spec.shape).toBeUndefined()
    expect(isApartment(spec)).toBe(true)
    for (let i = 0; i < 20; i++) {
      const q = nextQuestion(spec)
      if (!q) break
      spec = answerQuestion(spec, q.id, q.suggested || q.options?.[0]?.value || '')
    }
    const b = toBuild(spec)
    expect(b.apartment!.plan.shape).toBe('L')
    expect(b.drawn.outline).toHaveLength(6)
  })
  it('asks the building questions, then builds the parkade and the wood storeys', () => {
    let spec = parseDescription('four storey apartment over a concrete podium with 8 suites a floor')
    expect(isApartment(spec)).toBe(true)
    expect(isHouse(spec)).toBe(false)
    for (let i = 0; i < 20; i++) {
      const q = nextQuestion(spec)
      if (!q) break
      if (q.id === 'roof') expect(q.suggested).toBe('flat')
      spec = answerQuestion(spec, q.id, q.suggested || q.options?.[0]?.value || '')
    }
    const b = toBuild(spec)
    expect(b.apartment).toBeDefined()
    expect(b.drawn.wallTypeKey).toBe('concrete')
    expect(b.apartment!.plan.levels).toBe(5)
  })
  it('asks for what was not said', () => {
    const spec = parseDescription('apartment building')
    expect(nextQuestion(spec)?.id).toBe('apt-storeys')
    const s2 = answerQuestion(answerQuestion(spec, 'apt-storeys', '3'), 'parkade', '0')
    expect(nextQuestion(s2)?.id).toBe('apt-shape')
    const sL = answerQuestion(s2, 'apt-shape', 'L')
    expect(nextQuestion(sL)?.id).toBe('suites')
    // An L comes in odd numbers: one suite on the outside corner.
    expect(nextQuestion(sL)?.options?.every((o) => +o.value % 2 === 1)).toBe(true)
    const s3 = answerQuestion(spec, 'parkade', '3')
    expect(s3.parkadeLevels).toBe(3)
  })
})
