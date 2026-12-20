import { describe, expect, it } from 'vitest'
import { planApartment, aptShapeOf, dropCrowdedBalconies, spaceUse, SPACE_USE, WING_CLEAR, type AptShape, type AptBalcony } from './apartmentPlan'
import { answerQuestion, apartmentPlanFor, questionFor, summarize } from './describePlan'
import { parseDescription } from './parseDescription'
import type { PlanOpening } from './housePlan'
import { footprintOutline, insetOutline, placeBoxes } from '../footprint'

const FT = 304.8
const SHELL = 5.5 * 25.4

function plan(shape: AptShape, extra: Partial<Parameters<typeof planApartment>[0]> = {}) {
  return planApartment({ woodStoreys: 4, podium: true, suitesPerFloor: 12, suiteRooms: true, shellThicknessMm: SHELL, shape, ...extra })
}

const inRects = (rects: { x1: number; y1: number; x2: number; y2: number }[], x: number, y: number, tol = 1) =>
  rects.some((r) => x >= r.x1 - tol && x <= r.x2 + tol && y >= r.y1 - tol && y <= r.y2 + tol)

const onSeg = (w: { x1: number; y1: number; x2: number; y2: number }, x: number, y: number, tol = 2) => {
  const minX = Math.min(w.x1, w.x2) - tol, maxX = Math.max(w.x1, w.x2) + tol
  const minY = Math.min(w.y1, w.y2) - tol, maxY = Math.max(w.y1, w.y2) + tol
  if (x < minX || x > maxX || y < minY || y > maxY) return false
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1
  return Math.abs(dx * (y - w.y1) - dy * (x - w.x1)) / Math.hypot(dx, dy) <= tol
}

describe('apartment shapes from a description', () => {
  it('reads L, U and T, and nothing else', () => {
    expect(aptShapeOf('l shaped')).toBe('L')
    expect(aptShapeOf('U-shape')).toBe('U')
    expect(aptShapeOf('t shaped')).toBe('T')
    expect(aptShapeOf('octagon')).toBeUndefined()
    expect(aptShapeOf('irregular')).toBeUndefined()
    expect(aptShapeOf(undefined)).toBeUndefined()
  })

  for (const shape of ['L', 'U', 'T'] as const) {
    for (const below of [0, 2]) {
      it(`${shape}${below ? ` with ${below} parkade levels` : ''}: every suite, door and wall is inside the building`, () => {
        const p = plan(shape, { parkadeLevels: below })
        expect(p.rects?.length).toBe(shape === 'U' ? 3 : 2)
        // The boxes are the drawn project's boxes, placed the same way.
        expect(placeBoxes(p.boxes!)).toEqual(p.rects)
        expect(p.belowGrade).toBe(below)
        // Twelve a floor; the lobby floor can give one up to the lobby.
        const lobbyLv = p.rooms.find((r) => r.name === 'Lobby')!.level
        let all = 0
        for (let lv = 1; lv <= 4; lv++) {
          const suites = p.rooms.filter((r) => r.level === lv && r.name.startsWith('Suite '))
          expect(suites.length === 12 || (lv === lobbyLv && suites.length === 11), `level ${lv}: ${suites.length}`).toBe(true)
          all += suites.length
          // Numbered right round the building, no number twice.
          expect(new Set(suites.map((r) => r.name)).size).toBe(suites.length)
          // Suites never overlap one another.
          for (let i = 0; i < suites.length; i++) for (let j = i + 1; j < suites.length; j++) {
            const A = suites[i], B = suites[j]
            const ox = Math.min(A.x2, B.x2) - Math.max(A.x1, B.x1)
            const oy = Math.min(A.y2, B.y2) - Math.max(A.y1, B.y1)
            expect(ox > 1 && oy > 1, `${A.name} overlaps ${B.name}`).toBe(false)
          }
        }
        expect(p.totalSuites).toBe(all)
        for (const r of p.rooms) {
          expect(inRects(p.rects!, r.x1, r.y1) && inRects(p.rects!, r.x2, r.y2), `${r.name} outside`).toBe(true)
        }
        for (const w of p.walls) {
          expect(inRects(p.rects!, w.x1, w.y1) && inRects(p.rects!, w.x2, w.y2)).toBe(true)
        }
        // Every door and window sits on a wall of its own level, or on the
        // ground storey's drawn shell (which the store makes from the boxes).
        const shell = insetOutline(footprintOutline(p.rects!), SHELL / 2)
        const groundShell = shell.map((a, i) => ({ x1: a.x, y1: a.y, x2: shell[(i + 1) % shell.length].x, y2: shell[(i + 1) % shell.length].y }))
        const outside = footprintOutline(p.rects!)
        const faces = outside.map((a, i) => ({ x1: a.x, y1: a.y, x2: outside[(i + 1) % outside.length].x, y2: outside[(i + 1) % outside.length].y }))
        for (const o of p.openings) {
          if (o.type !== 'door' && o.type !== 'window') continue
          const own = p.walls.filter((w) => w.level === o.level)
          const ok = own.some((w) => onSeg(w, o.x, o.y)) || (o.level === 0 && groundShell.some((w) => onSeg(w, o.x, o.y)))
            || faces.some((w) => onSeg(w, o.x, o.y))
          expect(ok, `${o.label} on level ${o.level} is on no wall`).toBe(true)
        }
        // An exit stair at the far end of every wing, every storey but the top:
        // two in an L or a U (the U's front wing runs core to core), three in a T.
        expect(p.openings.filter((o) => o.type === 'stairs' && o.level === 1)).toHaveLength(shape === 'T' ? 3 : 2)
        expect(p.openings.filter((o) => o.type === 'stairs' && o.level === 4)).toHaveLength(0)
        // One elevator a level, parkade included.
        for (let lv = -below; lv <= 4; lv++) expect(p.openings.filter((o) => o.type === 'elevator' && o.level === lv)).toHaveLength(1)
        // A floor under every box on every level above the ground.
        for (let lv = -below; lv <= 4; lv++) expect(p.floors.filter((f) => f.level === lv)).toHaveLength(p.rects!.length)
      })
    }
  }

  it('wood to grade: the front door and the stair exits are on the first storey', () => {
    const p = plan('L', { podium: false })
    expect(p.firstWoodLevel).toBe(0)
    expect(p.openings.some((o) => o.label === 'Front entrance' && o.level === 0 && o.exterior)).toBe(true)
    expect(p.openings.filter((o) => o.label.startsWith('Exit door') && o.level === 0)).toHaveLength(2)
    expect(p.rooms.some((r) => r.name === 'Lobby' && r.level === 0)).toBe(true)
  })

  it('an L is wider than it is deep only by its wings, about the size a framer expects', () => {
    const p = plan('L', { suitesPerFloor: 8 })
    // Three suites a wing (two would leave a wing too short over a parkade
    // for stalls) and two round the outside corner: a wing is its front row
    // of 24' suites, or its back row and the 12' stair bay, whichever is
    // longer; then a 62' core.
    expect(Math.round(p.widthMm / FT)).toBe(48 + 62)
    expect(Math.round(p.depthMm / FT)).toBe(62 + 48)
  })
})

describe('room between the wings', () => {
  const outsideOf = (p: ReturnType<typeof plan>) => footprintOutline(p.rects!)
  const insideCorners = (p: ReturnType<typeof plan>) => {
    const inB = (x: number, y: number) => p.rects!.some((r) => x > r.x1 && x < r.x2 && y > r.y1 && y < r.y2)
    return outsideOf(p).filter((c) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].filter(([dx, dy]) => inB(c.x + dx * 10, c.y + dy * 10)).length === 3)
  }

  for (const shape of ['L', 'U', 'T'] as const) {
    for (const per of [8, 12, 20]) {
      it(`${shape}, ${per} a floor: no window or balcony crowds the other wing`, () => {
        const p = plan(shape, { suitesPerFloor: per })
        const corners = insideCorners(p)
        expect(corners.length).toBe(shape === 'L' ? 1 : 2)
        for (const o of p.openings) {
          if (!(o.type === 'window' || (o.type === 'door' && o.subtype === 'Patio Slider'))) continue
          for (const c of corners) {
            const along = o.along === 'x' ? Math.abs(o.x - c.x) : Math.abs(o.y - c.y)
            const across = o.along === 'x' ? Math.abs(o.y - c.y) : Math.abs(o.x - c.x)
            if (across > 10) continue
            expect(along - o.widthMm / 2, `${o.label} on level ${o.level}`).toBeGreaterThanOrEqual(WING_CLEAR.windowMm - 1)
          }
        }
        // Every suite keeps its balcony: none was laid where it had to be dropped.
        const copy = structuredClone(p.balconies!)
        expect(dropCrowdedBalconies(copy, structuredClone(p.openings), p.rects!, SHELL / 2)).toBe(0)
        expect(p.balconies).toHaveLength(per)
        // The elevator is inside the building, not up against an outside wall.
        const el = p.openings.find((o) => o.type === 'elevator' && o.level === 1)!
        const out = outsideOf(p)
        for (let i = 0; i < out.length; i++) {
          const a = out[i], b = out[(i + 1) % out.length]
          if (Math.abs(a.x - b.x) < 1) {
            if (el.y > Math.min(a.y, b.y) && el.y < Math.max(a.y, b.y)) expect(Math.abs(el.x - a.x)).toBeGreaterThan(4 * FT)
          } else if (el.x > Math.min(a.x, b.x) && el.x < Math.max(a.x, b.x)) expect(Math.abs(el.y - a.y)).toBeGreaterThan(4 * FT)
        }
        if (shape === 'U') expect(p.rects![2].x1 - p.rects![1].x2).toBeGreaterThanOrEqual(WING_CLEAR.courtMm - 1)
      })
    }
  }

  it('puts a two-sided corner suite round an outside corner when there are suites to spare', () => {
    const p = plan('L', { suitesPerFloor: 12 })
    const suites = p.rooms.filter((r) => r.level === 2 && r.name.startsWith('Suite '))
    expect(suites).toHaveLength(12)
    expect(suites.some((r) => Math.round(Math.max(r.x2 - r.x1, r.y2 - r.y1) / FT) === 40)).toBe(true)
    expect(p.summary.join(' ')).toContain('round the outside corner')
  })

  it('drops a balcony that would sit in the other wing\'s face, and gives that suite a window instead', () => {
    const half = SHELL / 2
    // An L: a 120' wing along the top and a 62' wing down the left side.
    const rects = [{ x1: 0, y1: 0, x2: 120 * FT, y2: 62 * FT }, { x1: 0, y1: 62 * FT, x2: 62 * FT, y2: 150 * FT }]
    const y = 62 * FT - half
    const bal = (x1: number, suite: string): AptBalcony => ({ x1, y1: y, x2: x1 + 12 * FT, y2: y, level: 1, depthMm: 6 * FT, stack: true, suite })
    const door = (x: number, level: number): PlanOpening => ({ type: 'door', subtype: 'Patio Slider', label: 'Suite 1 patio door', x, y, along: 'x', widthMm: 6 * FT, heightMm: 2032, level, exterior: true })
    const balconies = [bal(64 * FT, 'Suite 1'), bal(90 * FT, 'Suite 2')]
    const openings = [door(70 * FT, 1), door(70 * FT, 2), door(96 * FT, 1)]
    expect(dropCrowdedBalconies(balconies, openings, rects, half)).toBe(1)
    expect(balconies.map((b) => b.suite)).toEqual(['Suite 2'])
    expect(openings.filter((o) => o.x === 70 * FT).every((o) => o.type === 'window' && o.label === 'Suite 1 living room window')).toBe(true)
    expect(openings.find((o) => o.x === 96 * FT)!.type).toBe('door')
  })
})

describe('space where the wings meet', () => {
  const typical = (p: ReturnType<typeof plan>) => p.levels - 1
  for (const shape of ['L', 'T'] as const) {
    it(`${shape}: suites across the front of the core above the lobby, no common room on every floor`, () => {
      // Wood to grade: the lobby is on the first storey of suites and takes a suite's place there.
      const p = plan(shape, { suitesPerFloor: 12, podium: false })
      const lv = typical(p)
      expect(p.rooms.some((r) => r.level === lv && /^Common room/.test(r.name))).toBe(false)
      expect(p.rooms.filter((r) => r.level === lv && r.name.startsWith('Suite '))).toHaveLength(12)
      const lobbyLv = p.rooms.find((r) => r.name === 'Lobby')!.level
      expect(lobbyLv).toBe(0)
      expect(p.rooms.filter((r) => r.level === lobbyLv && r.name.startsWith('Suite '))).toHaveLength(11)
      expect(p.totalSuites).toBe(12 * 4 - 1)
      expect(p.summary.join(' ')).toContain('11 on the lobby floor')
      // Every suite over the lobby still has a balcony: one a suite on the floor above it.
      expect(p.balconies!.filter((b) => b.level === lobbyLv + 1)).toHaveLength(12)
      expect(p.balconies).toHaveLength(12)
    })

    it(`${shape} over a concrete podium: the lobby is at grade, walled off from the parkade, and every wood storey keeps its suites`, () => {
      const p = plan(shape, { suitesPerFloor: 12, parkadeLevels: 1 })
      for (let lv = 1; lv <= 4; lv++) expect(p.rooms.filter((r) => r.level === lv && r.name.startsWith('Suite ')), `level ${lv}`).toHaveLength(12)
      expect(p.totalSuites).toBe(48)
      expect(p.rooms.some((r) => r.level > 0 && r.name === 'Lobby')).toBe(false)
      const lobby = p.rooms.find((r) => r.name === 'Lobby')!
      expect(lobby.level).toBe(0)
      const front = p.openings.find((o) => o.label === 'Front entrance (lobby)')!
      expect(front.x).toBeGreaterThan(lobby.x1)
      expect(front.x).toBeLessThan(lobby.x2)
      // The elevator opens off the lobby's hall, not the parkade.
      const lift = p.openings.find((o) => o.type === 'elevator' && o.level === 0)!
      const own = p.rooms.filter((r) => r.level === 0 && /^(Lobby|Elevator lobby|Elevator)$/.test(r.name))
      expect(own.some((r) => lift.x > r.x1 && lift.x < r.x2 && lift.y > r.y1 && lift.y < r.y2)).toBe(true)
      // Its door opens into the hall, with 1 500 mm clear in front of it, as on a straight building.
      const door = { x: lift.faceTo!.x + Math.sign(lift.faceTo!.x - lift.x) * 1500, y: lift.faceTo!.y }
      expect(own.some((r) => r.name === 'Elevator lobby' && door.x >= r.x1 - 1 && door.x <= r.x2 + 1 && door.y > r.y1 && door.y < r.y2), `${shape} elevator door`).toBe(true)
      for (const r of p.rooms.filter((r) => r.level === 0 && r.name.startsWith('Parkade'))) {
        for (const o of own) {
          const ox = Math.min(r.x2, o.x2) - Math.max(r.x1, o.x1), oy = Math.min(r.y2, o.y2) - Math.max(r.y1, o.y1)
          expect(ox > 1 && oy > 1, `${r.name} runs into the ${o.name}`).toBe(false)
        }
      }
      expect(p.walls.filter((w) => w.level === 0 && w.kind === 'garage-separation').length).toBeGreaterThanOrEqual(3)
      // The vestibule and mailboxes go in it, as on a straight building.
      expect(p.rooms.some((r) => r.level === 0 && r.name === 'Vestibule')).toBe(true)
      expect((p.fixtures ?? []).some((f) => f.type === 'mailbox-bank' && f.level === 0)).toBe(true)
    })
  }

  it('no wing end is a storage room: the end suite runs to the end wall, with a window in it', () => {
    const p = plan('L', { suitesPerFloor: 12 })
    expect(p.rooms.some((r) => /^Storage \(/.test(r.name))).toBe(false)
    expect(p.openings.filter((o) => o.level === 2 && /bedroom side window/.test(o.label)).length).toBeGreaterThanOrEqual(2)
  })

  it('uses the floor about as well as built mid-rises do, once there are suites enough for the shape', () => {
    for (const [shape, per] of [['L', 12], ['L', 20], ['T', 20], ['U', 20]] as const) {
      const p = plan(shape, { suitesPerFloor: per })
      const use = spaceUse(p.rects!, p.rooms, p.openings, typical(p))
      expect(use.share, `${shape} ${per}`).toBeGreaterThanOrEqual(0.75)
      expect(use.travelMm, `${shape} ${per}`).toBeLessThanOrEqual(SPACE_USE.travelMm)
      expect(p.summary.some((l) => l.startsWith('Space: '))).toBe(true)
    }
  })

  it('says so when the farthest suite door is past the 45 m an exit can be from it', () => {
    const p = plan('L', { suitesPerFloor: 40 })
    expect(spaceUse(p.rects!, p.rooms, p.openings, typical(p)).travelMm).toBeGreaterThan(SPACE_USE.travelMm)
    expect(p.summary.find((l) => l.startsWith('Space: '))).toContain('third exit stair')
  })

  it('keeps a common room on every floor from its own picker', () => {
    const spec = parseDescription('four storey L shaped apartment with 12 suites a floor')
    const item = summarize(spec).find((i) => i.key === 'apt-joint')!
    expect(item.filled).toBe(true)
    expect(questionFor(spec, 'apt-joint')!.options!.map((o) => o.value)).toEqual(['suites', 'common'])
    const s2 = answerQuestion(spec, 'apt-joint', 'common')
    expect(s2.aptJoint).toBe('common')
    const p = apartmentPlanFor(s2)
    expect(p.rooms.some((r) => r.level === p.levels - 1 && r.name === 'Common room')).toBe(true)
    // The lobby floor keeps all twelve: the lobby has the common room's place.
    expect(p.totalSuites).toBe(apartmentPlanFor(spec).totalSuites + 1)
    expect(answerQuestion(s2, 'apt-joint', 'suites').aptJoint).toBeUndefined()
    expect(parseDescription('four storey L shaped apartment, 12 suites a floor, a common room on every floor').aptJoint).toBe('common')
    expect(summarize(parseDescription('four storey apartment with 8 suites a floor')).some((i) => i.key === 'apt-joint')).toBe(false)
  })
})
