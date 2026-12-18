import { describe, it, expect } from 'vitest'
import { planApartment, type ApartmentProgram } from './apartmentPlan'
import { ENTRY, VEST_MIN_CLEAR_MM, walkRunMm, canopyParts } from './mainEntry'
import { parseDescription } from './parseDescription'
import { HOISTWAY_OUTSIDE_M } from '../elevatorShaft'
import { answerQuestion, apartmentPlanFor, questionFor, summarize } from './describePlan'

// Mitchell, 18 Dec 2026: "these multi family's have no entrances or lobbys".
// The sizes are from the BC Building Code and Canada Post (see mainEntry).
const FT = 304.8
const IN = 25.4
const SHELL = 5.5 * IN
const base: ApartmentProgram = { woodStoreys: 4, podium: true, suitesPerFloor: 8, suiteRooms: true, shellThicknessMm: SHELL }
const grounds: Array<[string, Partial<ApartmentProgram>]> = [
  ['steel ground floor', { ground: 'steel', parkadeLevels: 1 }],
  ['concrete podium', { ground: 'concrete', parkadeLevels: 1 }],
  ['concrete podium, elevator in the centre', { ground: 'concrete', elevatorAt: 'centre' }],
  ['wood to grade', { podium: false, ground: 'wood' }],
  ['an L, wood to grade', { podium: false, ground: 'wood', shape: 'L' }],
]
const inside = (r: { x1: number; y1: number; x2: number; y2: number }, x: number, y: number) =>
  x >= Math.min(r.x1, r.x2) - 1 && x <= Math.max(r.x1, r.x2) + 1 && y >= Math.min(r.y1, r.y2) - 1 && y <= Math.max(r.y1, r.y2) + 1

describe('the main entrance', () => {
  for (const [name, extra] of grounds) {
    describe(name, () => {
      const p = planApartment({ ...base, ...extra })
      const front = p.openings.find((o) => o.type === 'door' && /^Front entrance/.test(o.label))!
      it('has a front door into a lobby on the same level', () => {
        expect(front).toBeDefined()
        expect(front.exterior).toBe(true)
        expect(front.widthMm).toBeGreaterThanOrEqual(2 * 850)
        const lobby = p.rooms.find((r) => r.name === 'Lobby' && r.level === front.level && inside(r, front.x, front.y))
        expect(lobby).toBeDefined()
      })
      it('puts a vestibule inside it, the doors far enough apart (BCBC 3.8.3.6(12))', () => {
        const inner = p.openings.find((o) => /^Vestibule inner doors/.test(o.label))!
        expect(inner).toBeDefined()
        expect(inner.level).toBe(front.level)
        // Door to door, less the two walls' halves: 1 500 mm plus the leaf that swings into it.
        const apart = Math.hypot(inner.x - front.x, inner.y - front.y) - SHELL / 2 - 3.5 * IN / 2
        expect(apart).toBeGreaterThanOrEqual(VEST_MIN_CLEAR_MM)
        // Energy codes: at least 7 ft between the doors.
        expect(apart).toBeGreaterThanOrEqual(7 * FT)
        // The inner doors swing out, into the vestibule, the way you leave.
        const vest = p.rooms.find((r) => r.name === 'Vestibule' && r.level === front.level)!
        expect(vest).toBeDefined()
        expect(inside(vest, inner.swingInto!.x, inner.swingInto!.y)).toBe(true)
        expect(p.walls.filter((w) => w.level === front.level && w.kind === 'partition'
          && [w.x1, w.x2].every((x) => inside(vest, x, vest.y1)) && [w.y1, w.y2].every((y) => inside(vest, vest.x1, y))).length).toBeGreaterThanOrEqual(3)
      })
      it('hangs the enter-phone in the vestibule, its keys under 1 200 mm, and the mailboxes in the lobby', () => {
        const fx = p.fixtures ?? []
        const phone = fx.find((f) => f.type === 'enter-phone')!
        expect(phone.suite).toBe('Vestibule')
        const mail = fx.find((f) => f.type === 'mailbox-bank')!
        expect(mail).toBeDefined()
        expect(mail.suite).toBe('Lobby')
        // A compartment for every suite in the building.
        expect(Number(/\((\d+) compartments/.exec(mail.label)![1])).toBeGreaterThanOrEqual(p.totalSuites)
        // 450 to 1 700 mm off the floor (Canada Post).
        expect(mail.hMm).toBe(ENTRY.mailTopMm - ENTRY.mailBottomMm)
        const lobby = p.rooms.find((r) => r.name === 'Lobby' && r.level === mail.level)!
        expect(inside(lobby, mail.x, mail.y)).toBe(true)
      })
      it('puts a canopy and a walk outside the door, facing out', () => {
        const c = (p.fixtures ?? []).find((f) => f.type === 'entry-canopy')!
        expect(c).toBeDefined()
        expect(c.level).toBe(front.level)
        // Outside: the way the front door swings.
        const ox = front.swingInto!.x - front.x, oy = front.swingInto!.y - front.y
        expect(c.faceX * ox + c.faceY * oy).toBeGreaterThan(0)
        expect((c.x - front.x) * c.faceX + (c.y - front.y) * c.faceY).toBeGreaterThan(0)
        expect(c.dMm).toBe(walkRunMm())
      })
    })
  }

  it('over a podium, puts the lobby at grade with the elevator door in it, walled off from the parkade', () => {
    const p = planApartment({ ...base, ground: 'concrete', parkadeLevels: 1 })
    const lobby = p.rooms.find((r) => r.name === 'Lobby')!
    expect(lobby.level).toBe(0)
    const lift = p.openings.find((o) => o.type === 'elevator' && o.level === 0)!
    expect(inside(lobby, lift.x, lift.y)).toBe(true)
    // 1 500 mm clear in front of the elevator's door.
    expect(lobby.y2 - (lift.y + (HOISTWAY_OUTSIDE_M.d * 1000) / 2)).toBeGreaterThanOrEqual(1500)
    expect(p.walls.filter((w) => w.level === 0 && w.kind === 'garage-separation').length).toBeGreaterThanOrEqual(2)
    // Up a floor, the west front is storage, not a second lobby with no way in.
    expect(p.rooms.some((r) => r.level === 1 && r.name === 'Lobby')).toBe(false)
    // The parkade does not take in the lobby.
    for (const r of p.rooms.filter((r) => r.level === 0 && r.name === 'Parkade')) expect(inside(r, (lobby.x1 + lobby.x2) / 2, lobby.y2 / 2)).toBe(false)
  })
  it('makes the lobby\'s door to the corridor 36" (850 mm clear, BCBC 3.8.3.6(2))', () => {
    const p = planApartment({ ...base, ground: 'steel' })
    expect(p.openings.find((o) => o.label === 'Lobby door')!.widthMm).toBe(36 * IN)
  })
  it('moves the door to the west end wall on a straight building', () => {
    for (const ground of ['steel', 'concrete'] as const) {
      const p = planApartment({ ...base, ground, entryWall: 'end' })
      const front = p.openings.find((o) => /^Front entrance/.test(o.label))!
      expect(front.along).toBe('y')
      expect(front.x).toBe(0)
      expect(front.swingInto!.x).toBeLessThan(0)
      expect(p.openings.some((o) => /^Vestibule inner doors/.test(o.label))).toBe(true)
    }
  })
  it('leaves the vestibule out for a door straight into the lobby, the enter-phone outside', () => {
    const p = planApartment({ ...base, ground: 'steel', entry: 'lobby' })
    expect(p.rooms.some((r) => r.name === 'Vestibule')).toBe(false)
    expect((p.fixtures ?? []).find((f) => f.type === 'enter-phone')!.label).toMatch(/outside/)
    expect((p.fixtures ?? []).some((f) => f.type === 'entry-canopy')).toBe(true)
  })
  it('adds nothing for the door only', () => {
    const p = planApartment({ ...base, ground: 'steel', entry: 'door' })
    const types = new Set((p.fixtures ?? []).map((f) => f.type))
    expect(types.has('entry-canopy') || types.has('mailbox-bank') || types.has('enter-phone')).toBe(false)
    expect(p.rooms.some((r) => r.name === 'Vestibule')).toBe(false)
  })

  // Found while drawing the pictures: with the entrance on the west end the
  // bank first landed on the lobby's east wall, hard against the elevator shaft.
  it.each<[string, Partial<ApartmentProgram>]>([
    ['front', {}], ['west end', { entryWall: 'end' }],
    ['centre elevator', { elevatorAt: 'centre' }],
  ])('keeps the mailboxes and the floor in front of them off the elevator (%s)', (_n: string, extra: Partial<ApartmentProgram>) => {
    const p = planApartment({ ...base, ground: 'concrete', parkadeLevels: 1, ...extra })
    const mail = (p.fixtures ?? []).find((f) => f.type === 'mailbox-bank')!
    expect(mail).toBeDefined()
    const half = (HOISTWAY_OUTSIDE_M.w * 1000) / 2
    const ew = Math.abs(mail.faceX) > 0.5 ? [mail.dMm / 2 + 1200, mail.wMm / 2] : [mail.wMm / 2, mail.dMm / 2 + 1200]
    for (const e of p.openings.filter((o) => o.type === 'elevator' && o.level === mail.level)) {
      const apartX = Math.abs(e.x - (mail.x + mail.faceX * 600)) - ew[0] - half
      const apartY = Math.abs(e.y - (mail.y + mail.faceY * 600)) - ew[1] - (HOISTWAY_OUTSIDE_M.d * 1000) / 2
      expect(Math.max(apartX, apartY)).toBeGreaterThan(0)
    }
  })
})

describe('the canopy and walk', () => {
  it('falls no steeper than 1 in 20 from a level landing (BCBC 3.8.3.2(2))', () => {
    const parts = canopyParts(ENTRY.canopyWMm / 1000, walkRunMm() / 1000, 3.3)
    const walk = parts.find((x) => x.kind === 'walk')!
    expect(Math.tan(walk.rotX!)).toBeLessThanOrEqual(1 / 20 + 1e-9)
    expect(parts.find((x) => x.kind === 'landing')!.size[2]).toBeCloseTo(1.5)
    // 3.0 m clear under the canopy.
    const fascia = parts.find((x) => x.kind === 'fascia')!
    expect(fascia.pos[1] - fascia.size[1] / 2).toBeCloseTo(3.0)
  })
})

describe('Describe it: the main entrance pickers', () => {
  it('asks what is at the main entrance, the vestibule first', () => {
    const spec = parseDescription('four storey apartment over a concrete podium with 8 suites a floor')
    const item = summarize(spec).find((i) => i.key === 'apt-entry')!
    expect(item.filled).toBe(false)
    const q = questionFor(spec, 'apt-entry')!
    expect(q.suggested).toBe('vestibule')
    expect(q.options!.map((o) => o.value)).toEqual(['vestibule', 'lobby', 'door'])
    const s2 = answerQuestion(spec, 'apt-entry', 'lobby')
    expect(summarize(s2).find((i) => i.key === 'apt-entry')!.filled).toBe(true)
    expect(apartmentPlanFor(s2).rooms.some((r) => r.name === 'Vestibule')).toBe(false)
  })
  it('moves the entrance to the end from its own picker, a straight building only', () => {
    const spec = parseDescription('four storey apartment with 8 suites a floor')
    expect(summarize(spec).find((i) => i.key === 'apt-entry-wall')!.filled).toBe(true)
    const s2 = answerQuestion(spec, 'apt-entry-wall', 'end')
    expect(apartmentPlanFor(s2).openings.find((o) => /^Front entrance/.test(o.label))!.along).toBe('y')
    const l = parseDescription('four storey L shaped apartment with 8 suites a floor')
    expect(summarize(l).some((i) => i.key === 'apt-entry-wall')).toBe(false)
  })
  it('reads it from the words', () => {
    expect(parseDescription('four storey apartment, 8 suites a floor, no vestibule').aptEntry).toBe('lobby')
    expect(parseDescription('four storey apartment, 8 suites a floor, no lobby').aptEntry).toBe('door')
    expect(parseDescription('four storey apartment, 8 suites a floor, main entrance on the end').aptEntryWall).toBe('end')
  })
})
