import { describe, it, expect } from 'vitest'
import { hingeSide, swingFace, handOf, handLabel, swingToward, planDoorSwing } from './doorSwing'
import { planApartment } from './describe/apartmentPlan'
import { planHouse, type PlanOpening } from './describe/housePlan'

describe('door hand and swing', () => {
  it('a left hand opening in hinges on the −X jamb (the plan default, unchanged)', () => {
    expect(hingeSide({})).toBe(-1)
    expect(swingFace({})).toBe(1)
    expect(handLabel({})).toBe('LH')
  })

  it('stays a left hand when it swings out: the hinges move to the other jamb', () => {
    // Standing on the side it opens toward (now −Z, looking +Z), your left is +X.
    expect(hingeSide({ swing: 'left', swingSide: 'out' })).toBe(1)
    expect(hingeSide({ swing: 'right', swingSide: 'in' })).toBe(1)
    expect(hingeSide({ swing: 'right', swingSide: 'out' })).toBe(-1)
  })

  it('gives all four doors, and reads each one back', () => {
    for (const swing of ['left', 'right'] as const) {
      for (const swingSide of ['in', 'out'] as const) {
        expect(handOf(hingeSide({ swing, swingSide }), swingFace({ swing, swingSide }))).toBe(swing)
      }
    }
  })

  it('turns a room point and a hinge point into the door\'s own frame', () => {
    // Unturned door at the origin: +X along the wall, +Z the 'in' side.
    expect(swingToward({ x: 0, z: 0 }, 0, { x: 0, z: 1 })).toEqual({ swingSide: 'in' })
    expect(swingToward({ x: 0, z: 0 }, 0, { x: 0, z: -1 })).toEqual({ swingSide: 'out' })
    // Opening to +Z, hinged at +X: standing at +Z looking −Z, +X is on your right.
    expect(swingToward({ x: 0, z: 0 }, 0, { x: 0, z: 1 }, { x: 1, z: 0 })).toEqual({ swingSide: 'in', swing: 'right' })
    // Opening to −Z, hinged at +X: standing at −Z looking +Z, +X is on your left.
    expect(swingToward({ x: 0, z: 0 }, 0, { x: 0, z: -1 }, { x: 1, z: 0 })).toEqual({ swingSide: 'out', swing: 'left' })
  })

  it('works for a door turned into a wall running the other way', () => {
    // Turned 90°: local +X lands on world −Z, local +Z on world +X.
    const r = Math.PI / 2
    expect(swingToward({ x: 5, z: 5 }, r, { x: 6, z: 5 })).toEqual({ swingSide: 'in' })
    const s = swingToward({ x: 5, z: 5 }, r, { x: 4, z: 5 }, { x: 5, z: 4 })
    expect(s.swingSide).toBe('out')
    expect(hingeSide(s)).toBe(1)   // hinge toward world −Z = local +X
  })
})

// ── Described plans: every hinged door opens where the plan says. ──

/** Hang a plan door on a sheet drawn 1:1 (plan y down the sheet = world +z), as the hang does. */
function hang(o: PlanOpening, middle: { x: number; y: number }) {
  const rotationY = o.along === 'x' ? 0 : -Math.PI / 2
  const sw = planDoorSwing(o, (x, y) => ({ x, z: y }), rotationY, middle)
  const cos = Math.cos(rotationY), sin = Math.sin(rotationY)
  // Door-local (u along, v across) to plan (x, y), as THREE turns it.
  const at = (u: number, v: number) => ({ x: o.x + u * cos + v * sin, y: o.y - u * sin + v * cos })
  const w = o.widthMm
  const face = swingFace(sw), hinge = hingeSide(sw)
  return { sw, opensTo: at(0, face * w / 2), hingeJamb: at(hinge * w / 2, 0), latchJamb: at(-hinge * w / 2, 0) }
}
const d2 = (a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2
const sameSide = (o: PlanOpening, p: { x: number; y: number }, q: { x: number; y: number }) =>
  o.along === 'x' ? Math.sign(p.y - o.y) === Math.sign(q.y - o.y) : Math.sign(p.x - o.x) === Math.sign(q.x - o.x)

describe('described plans hang every door the way it should swing', () => {
  it('apartment: suite entries open into the suite, hinged by the bath wall; exits swing the way out', () => {
    const plan = planApartment({ woodStoreys: 2, podium: true, suitesPerFloor: 6, suiteRooms: true, shellThicknessMm: 200 })
    const middle = { x: plan.widthMm / 2, y: plan.depthMm / 2 }
    const doors = plan.openings.filter((o) => o.type === 'door' && o.swingInto)
    expect(doors.length).toBeGreaterThan(20)
    for (const o of doors) {
      const h = hang(o, middle)
      expect(sameSide(o, h.opensTo, o.swingInto!), o.label).toBe(true)
      if (o.hingeNear) expect(d2(h.hingeJamb, o.hingeNear), o.label).toBeLessThan(d2(h.latchJamb, o.hingeNear))
    }
    // The two rows face each other across the corridor: one row left hand, the other right.
    const entries = doors.filter((o) => /entry$/.test(o.label) && o.level === 1)
    const hands = new Set(entries.map((o) => hang(o, middle).sw.swing))
    expect(hands).toEqual(new Set(['left', 'right']))
    // The front entrance and the grade exits open outward. (A patio slider
    // slides and a parkade's roll-up gate coils up: neither has a swing to
    // check, like the garage door.)
    for (const o of plan.openings.filter((o) => o.type === 'door' && o.exterior && o.subtype !== 'Garage' && o.subtype !== 'Roll-up Gate' && o.subtype !== 'Patio Slider')) {
      const h = hang(o, middle)
      expect(sameSide(o, h.opensTo, middle), o.label).toBe(false)
    }
  })

  it('house: outside doors open in on every wall, rooms open into the room', () => {
    for (const garageSide of ['left', 'right'] as const) {
      const plan = planHouse({ storeys: 2, bedrooms: 4, garageCars: 2, garageSide, shellThicknessMm: 150 })
      const middle = { x: plan.widthMm / 2, y: plan.depthMm / 2 }
      for (const o of plan.openings.filter((o) => o.type === 'door' && o.subtype === 'Hinged Single')) {
        const h = hang(o, middle)
        if (o.swingInto) expect(sameSide(o, h.opensTo, o.swingInto), o.label).toBe(true)
        else if (o.exterior) expect(sameSide(o, h.opensTo, middle), o.label).toBe(true)
        if (o.hingeNear) expect(d2(h.hingeJamb, o.hingeNear), o.label).toBeLessThan(d2(h.latchJamb, o.hingeNear))
      }
    }
  })
})
