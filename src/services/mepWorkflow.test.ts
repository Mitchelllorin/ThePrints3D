import { describe, it, expect } from 'vitest'
import { stepStatus, planSource, planRegisters, planRuns, runInputsKey, DEVICES_PER_CIRCUIT } from './mepWorkflow'
import type { ParsedWall, PlacedObject } from '../types'

/** A 10 m × 8 m box, 1 px = 10 mm. */
const wall = (x1: number, y1: number, x2: number, y2: number): ParsedWall =>
  ({ x1, y1, x2, y2, thickness: 15, level: 0 } as unknown as ParsedWall)
const box = [wall(0, 0, 1000, 0), wall(1000, 0, 1000, 800), wall(1000, 800, 0, 800), wall(0, 800, 0, 0)]
let n = 0
/** Square to the walls: no run crosses a room on a diagonal. */
const square = (r: { x1: number; y1: number; x2: number; y2: number }) => r.x1 === r.x2 || r.y1 === r.y2
const obj = (type: string, pxX: number, pxY: number, extra: Partial<PlacedObject> = {}): PlacedObject =>
  ({ id: `o${n++}`, type, pxX, pxY, x: 0, z: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1, label: type, level: 0, ...extra })

describe('stepStatus', () => {
  it('counts what is served, names the missing source, counts the runs', () => {
    const objs = [obj('toilet', 100, 100), obj('water-heater', 0, 400)]
    const s = stepStatus('plumbing', objs, [], 0)
    expect(s.serves).toBe(1)
    expect(s.sourceMissing).toEqual(['drain-stack'])
    expect(s.runs).toBe(0)
  })
  it('only counts this storey', () => {
    expect(stepStatus('electrical', [obj('duplex-outlet', 1, 1, { level: 1 })], [], 0).serves).toBe(0)
  })
  it('does not call the electrical layout started because a water heater is in', () => {
    // The heater is placed for the plumbing. It used to tick Electrical's first
    // step, so "Place them for me" was skipped and no receptacles went in.
    const objs = [obj('water-heater', 0, 400), obj('stove', 500, 790)]
    expect(stepStatus('electrical', objs, [], 0).serves).toBe(0)
    expect(stepStatus('electrical', [...objs, obj('duplex-outlet', 100, 8)], [], 0).serves).toBe(1)
  })
})

describe('planSource', () => {
  it('puts the panel on the longest wall, once', () => {
    const p = planSource('electrical', box, [], 0, 0.01)
    expect(p.map((o) => o.type)).toEqual(['panel-box'])
    // Longest wall is the top one (y = 0); the panel sits on its inside face.
    expect(p[0].pxY).toBeGreaterThan(0)
    expect(p[0].pxY).toBeLessThan(20)
    expect(planSource('electrical', box, [obj('panel-box', 500, 8)], 0, 0.01)).toEqual([])
  })
  it('puts the stack on the wet wall and the heater a step along it', () => {
    const fixtures = [obj('toilet', 950, 300), obj('bathroom-sink', 950, 450)]
    const p = planSource('plumbing', box, fixtures, 0, 0.01)
    expect(p.map((o) => o.type)).toEqual(['drain-stack', 'water-heater'])
    // The right-hand wall (x = 1000) is the wet one.
    for (const o of p) expect(o.pxX).toBeGreaterThan(980)
    expect(Math.abs(p[0].pxY - p[1].pxY)).toBeGreaterThan(100)
  })
})

describe('planRegisters', () => {
  it('puts a supply under each window and one return', () => {
    const p = planRegisters(box, [obj('window', 500, 0), obj('window', 1000, 400)], 0)
    expect(p.filter((o) => o.type === 'supply-register')).toHaveLength(2)
    expect(p.filter((o) => o.type === 'return-grille')).toHaveLength(1)
  })
})

describe('planRuns', () => {
  it('needs a source before it runs anything', () => {
    expect(planRuns('electrical', box, [obj('duplex-outlet', 100, 8)], 0)).toEqual([])
  })

  it('wires circuits from the panel: a home run each through the ceiling, then along the walls', () => {
    const outlets = Array.from({ length: DEVICES_PER_CIRCUIT + 2 }, (_, i) => obj('duplex-outlet', 50 + i * 90, 8))
    const runs = planRuns('electrical', box, [obj('panel-box', 0, 400), ...outlets], 0)
    const home = runs.filter((r) => r.elementType === 'Home Run')
    // Two circuits, each home run leaving the panel at its own height.
    expect(home.filter((r) => r.h1M != null)).toHaveLength(2)
    expect(home.every((r) => r.band === 'ceiling')).toBe(true)
    const circuit = runs.filter((r) => r.elementType === 'Circuit Run')
    expect(circuit.length).toBeGreaterThan(0)
    expect(circuit.every((r) => r.band === 'in-wall')).toBe(true)
    // Each run drops to its box: a receptacle sits at 0.35 m.
    expect(circuit.some((r) => r.h2M === 0.35)).toBe(true)
    expect(runs.every(square)).toBe(true)
  })

  it('drains every fixture to the stack, falling toward it, and vents the stack through the roof', () => {
    const objs = [obj('drain-stack', 990, 400), obj('water-heater', 990, 550), obj('toilet', 950, 200), obj('kitchen-sink', 500, 790)]
    const runs = planRuns('plumbing', box, objs, 0, { mPerPx: 0.01 })
    const drains = runs.filter((r) => r.elementType === 'Drain Line')
    expect(drains).toHaveLength(2)
    expect(drains.find((d) => d.x2 === 950)?.size).toBe('3"')   // the toilet
    expect(drains.every((d) => d.band === 'under-floor')).toBe(true)
    // Every piece of drain falls toward the stack: its upstream end is higher.
    for (const d of [...drains, ...runs.filter((r) => r.elementType === 'Building Drain')]) {
      expect(d.y2OffM!).toBeGreaterThanOrEqual(d.y1OffM!)
    }
    // At 1/4" per foot (1 in 50): the sink, 8.8 m of pipe from the stack, sits 0.176 m above it.
    const sink = drains.find((d) => d.x2 === 500)!
    const stackEnd = Math.min(...runs.filter((r) => r.elementType === 'Building Drain').map((r) => r.y1OffM!))
    expect(sink.y2OffM! - stackEnd).toBeCloseTo((490 + 390) * 0.01 / 50, 2)
    // The sink is past a 1-1/2" trap arm's 1.8 m, so it gets its own vent.
    expect(runs.some((r) => r.elementType === 'Vent Line')).toBe(true)
    const vent = runs.find((r) => r.elementType === 'Vent Stack')!
    expect(vent.x1).toBe(990)
    expect(vent.h2M!).toBeGreaterThan(2.44)
    expect(runs.some((r) => r.elementType === 'Supply Line')).toBe(true)
    expect(runs.every(square)).toBe(true)
  })

  it('runs a trunk with a branch to each supply and the return back to the furnace', () => {
    const objs = [obj('furnace', 500, 400), obj('supply-register', 100, 10), obj('supply-register', 900, 10), obj('return-grille', 500, 790)]
    const runs = planRuns('hvac', box, objs, 0)
    expect(runs.filter((r) => r.elementType === 'Branch / Flex')).toHaveLength(2)
    expect(runs.some((r) => r.elementType === 'Supply Trunk')).toBe(true)
    expect(runs.filter((r) => r.elementType === 'Return Duct').length).toBeGreaterThanOrEqual(1)
    // Ducts go in the joist space, and each branch comes up to its floor register.
    expect(runs.every((r) => r.band === 'under-floor')).toBe(true)
    expect(runs.filter((r) => r.elementType === 'Branch / Flex').every((r) => r.h2M === 0)).toBe(true)
    expect(runs.every(square)).toBe(true)
  })

  it('lays the main the other way for another route', () => {
    const objs = [obj('furnace', 500, 400), obj('supply-register', 100, 10), obj('supply-register', 900, 790)]
    const trunk = (v: number) => planRuns('hvac', box, objs, 0, { variant: v }).filter((r) => r.elementType === 'Supply Trunk')
    const horizontal = (r: { y1: number; y2: number }) => r.y1 === r.y2
    // The box is wider than deep, so the trunk runs the long way first.
    expect(trunk(0).every(horizontal)).toBe(true)
    expect(trunk(1).some((r) => !horizontal(r))).toBe(true)
  })
})

describe('planRuns — dedicated 240 V circuits', () => {
  it('gives a range its own 40 A circuit, not a 15 A branch with the outlets', () => {
    const objs = [obj('panel-box', 0, 400), obj('stove', 900, 200), obj('duplex-outlet', 100, 8)]
    const runs = planRuns('electrical', box, objs, 0)
    const dedicated = runs.filter((r) => r.elementType === 'Dedicated Circuit')
    expect(dedicated.filter((r) => r.h1M != null)).toHaveLength(1)   // one circuit
    expect(dedicated.every((r) => r.size === '40A' && r.material === '8/3 NMD90')).toBe(true)
    // Its cable comes out of the wall low, for the range receptacle.
    expect(dedicated.find((r) => r.h2M != null)!.h2M).toBe(0.13)
    // The outlets keep their general-purpose circuit, and the range is not on it.
    const home = runs.filter((r) => r.elementType === 'Home Run')
    expect(home.filter((r) => r.h1M != null)).toHaveLength(1)
    expect(home.every((r) => r.size === '15A' && r.material === '14/2 NMD90')).toBe(true)
  })

  it('sizes a water heater on a two-conductor cable and a dryer on three', () => {
    const runs = planRuns('electrical', box, [obj('panel-box', 0, 400), obj('dryer', 500, 200), obj('water-heater', 900, 700)], 0)
    const ded = runs.filter((r) => r.elementType === 'Dedicated Circuit' && r.h1M != null)
    expect(ded).toHaveLength(2)
    expect(ded.map((d) => d.material).sort()).toEqual(['10/2 NMD90', '10/3 NMD90'])
    expect(ded.every((d) => d.size === '30A')).toBe(true)
  })
})

describe('runInputsKey', () => {
  const wall = (x1: number, y1: number, x2: number, y2: number, level = 0) =>
    ({ x1, y1, x2, y2, thickness: 8, source: 'user', level }) as unknown as import('../types').ParsedWall
  const part = (type: string, pxX: number, pxY: number, level = 0) =>
    ({ id: type + pxX, type, x: 0, z: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1, label: type, pxX, pxY, level }) as import('../types').PlacedObject
  const walls = [wall(0, 0, 100, 0), wall(100, 0, 100, 80)]
  const parts = [part('toilet', 20, 20), part('drain-stack', 90, 10)]
  it('stays the same when nothing on the storey moved', () => {
    expect(runInputsKey('plumbing', walls, parts, 0)).toBe(runInputsKey('plumbing', [...walls].reverse(), [...parts].reverse(), 0))
  })
  it('changes when a wall on the storey moves', () => {
    expect(runInputsKey('plumbing', [wall(0, 0, 120, 0), walls[1]], parts, 0)).not.toBe(runInputsKey('plumbing', walls, parts, 0))
  })
  it('changes when a fixture the trade serves goes', () => {
    expect(runInputsKey('plumbing', walls, parts.slice(1), 0)).not.toBe(runInputsKey('plumbing', walls, parts, 0))
  })
  it('ignores other storeys and other trades\u2019 parts', () => {
    const base = runInputsKey('plumbing', walls, parts, 0)
    expect(runInputsKey('plumbing', [...walls, wall(0, 0, 50, 50, 1)], parts, 0)).toBe(base)
    expect(runInputsKey('plumbing', walls, [...parts, part('sofa', 40, 40)], 0)).toBe(base)
  })
})
