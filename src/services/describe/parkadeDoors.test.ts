import { describe, it, expect } from 'vitest'
import { planApartment, type ApartmentProgram } from './apartmentPlan'
import { PRESSED_STEEL } from './parkadeDoors'
import { answerQuestion, apartmentPlanFor, questionFor, summarize } from './describePlan'
import { parseDescription } from './parseDescription'
import { doorOrderName, doorStyle, isPressedSteel } from '../doorStyle'
import { roughOpening } from '../roughOpening'

// Mitchell, 20 Dec 2026: "in the parkade or anywhere from the parkade they use
// steel pressed doors, 3-piece steel pressed doors".
const base: ApartmentProgram = { woodStoreys: 4, podium: true, suitesPerFloor: 12, suiteRooms: true, shellThicknessMm: 5.5 * 25.4 }
const steelDoors = (p: ReturnType<typeof planApartment>) => p.openings.filter((o) => o.type === 'door' && /^Pressed Steel/.test(o.subtype))

describe('doors off the parkade', () => {
  for (const [name, extra] of [
    ['straight, concrete podium', { ground: 'concrete', parkadeLevels: 1 }],
    ['straight, elevator in the centre', { ground: 'concrete', parkadeLevels: 1, elevatorAt: 'centre' }],
    ['L, concrete podium', { ground: 'concrete', parkadeLevels: 2, shape: 'L' }],
    ['U, concrete podium', { ground: 'concrete', parkadeLevels: 1, shape: 'U' }],
    ['T, concrete podium', { ground: 'concrete', parkadeLevels: 1, shape: 'T' }],
  ] as Array<[string, Partial<ApartmentProgram>]>) {
    it(`${name}: a 1 h pressed steel door from the parkade into the lobby, and every door off the parkade pressed steel`, () => {
      const p = planApartment({ ...base, ...extra })
      const inDoor = p.openings.find((o) => /^Parkade door \(to the/.test(o.label))!
      expect(inDoor).toBeDefined()
      expect(inDoor.level).toBe(0)
      expect(inDoor.subtype).toBe(PRESSED_STEEL.oneHour)
      // It hangs in the separation round the parkade.
      expect(p.walls.some((w) => w.level === 0 && w.kind === 'garage-separation'
        && Math.min(w.x1, w.x2) - 1 <= inDoor.x && inDoor.x <= Math.max(w.x1, w.x2) + 1 && Math.min(w.y1, w.y2) - 1 <= inDoor.y && inDoor.y <= Math.max(w.y1, w.y2) + 1)).toBe(true)
      // Every exit stair door at a parkade level is pressed steel, 45 min.
      const stairs = p.openings.filter((o) => o.level <= 0 && /^Exit stair door/.test(o.label) && !/exit passage/.test(o.label))
      expect(stairs.length).toBeGreaterThan(0)
      for (const d of stairs) expect(d.subtype, d.label).toBe(PRESSED_STEEL.fortyFive)
      // Doors up in the building are left alone.
      expect(steelDoors(p).every((o) => o.level <= 0)).toBe(true)
      expect(p.openings.some((o) => o.level > 0 && o.subtype === 'Suite Entry (20 min)')).toBe(true)
    })
  }

  it('leaves the outside doors, the gates and the suites alone, and wood to grade has none', () => {
    const p = planApartment({ ...base, ground: 'concrete', parkadeLevels: 1 })
    for (const o of steelDoors(p)) expect(o.exterior ?? false, o.label).toBe(false)
    expect(p.openings.filter((o) => /gate/i.test(o.label)).every((o) => o.subtype === 'Roll-up Gate')).toBe(true)
    expect(steelDoors(planApartment({ ...base, podium: false }))).toHaveLength(0)
  })

  it('keeps the plain doors from its own picker', () => {
    const spec = parseDescription('4 storey apartment building on a concrete podium with a 1 level parkade, 12 suites a floor')
    const item = summarize(spec).find((i) => i.key === 'parkade-doors')!
    expect(item.filled).toBe(true)
    expect(item.text).toContain('pressed steel')
    expect(questionFor(spec, 'parkade-doors')!.options!.map((o) => o.value)).toEqual(['steel', 'plain'])
    expect(steelDoors(apartmentPlanFor(spec)).length).toBeGreaterThan(0)
    const plain = answerQuestion(spec, 'parkade-doors', 'plain')
    expect(plain.parkadeDoors).toBe('plain')
    expect(steelDoors(apartmentPlanFor(plain))).toHaveLength(0)
    expect(answerQuestion(plain, 'parkade-doors', 'steel').parkadeDoors).toBeUndefined()
    expect(summarize(parseDescription('4 storey apartment, no podium, 8 suites a floor')).some((i) => i.key === 'parkade-doors')).toBe(false)
  })
})

describe('the pressed steel door', () => {
  const d = { type: 'door', subtype: 'Pressed Steel (1 h)', scaleX: 1 }
  it('is a hinged single, ordered with its frame and its rating', () => {
    expect(isPressedSteel(d)).toBe(true)
    expect(doorStyle(d)).toBe('single')
    expect(doorOrderName(d)).toBe('Steel door, 36" LH, 1 h rated, in a 3-piece KD pressed steel frame, closer and latch')
    expect(doorOrderName({ ...d, subtype: 'Pressed Steel (45 min)', swing: 'right' })).toContain('36" RH, 45 min rated')
  })
  it('frames 2" wider and 1" taller than the door, for the knocked-down frame', () => {
    const ro = roughOpening('door', 'Pressed Steel (1 h)', 0.9144, 2.032)
    expect(ro.rule).toBe('steel')
    expect(Math.round(ro.widthM / 0.0254)).toBe(38)
    expect(Math.round(ro.heightM / 0.0254)).toBe(81)
  })
})
