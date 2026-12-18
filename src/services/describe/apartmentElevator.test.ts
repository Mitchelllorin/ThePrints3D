import { describe, expect, it } from 'vitest'
import { planApartment } from './apartmentPlan'
import { HOISTWAY_OUTSIDE_M } from '../elevatorShaft'

const SHELL = 5.5 * 25.4
const base = { woodStoreys: 4, podium: true, suitesPerFloor: 12, suiteRooms: true, shellThicknessMm: SHELL }

describe('the elevator in a described apartment', () => {
  for (const shape of [undefined, 'L', 'U', 'T'] as const) {
    it(`fits the built hoistway in its room and faces its door to the way in (${shape ?? 'bar'})`, () => {
      const p = planApartment({ ...base, ...(shape ? { shape } : {}) })
      const lifts = p.openings.filter((o) => o.type === 'elevator')
      expect(lifts.length).toBeGreaterThan(0)
      for (const e of lifts) {
        expect(e.faceTo).toBeDefined()
        const fx = e.faceTo!.x - e.x, fy = e.faceTo!.y - e.y
        // Door along x or y: the shaft's width runs across that, its depth along it.
        const alongX = Math.abs(fx) > Math.abs(fy)
        const halfX = ((alongX ? HOISTWAY_OUTSIDE_M.d : HOISTWAY_OUTSIDE_M.w) * 1000) / 2
        const halfY = ((alongX ? HOISTWAY_OUTSIDE_M.w : HOISTWAY_OUTSIDE_M.d) * 1000) / 2
        const room = p.rooms.find((r) => r.level === e.level && /Elevator|Parkade|Lobby/.test(r.name)
          && e.x >= r.x1 && e.x <= r.x2 && e.y >= r.y1 && e.y <= r.y2)
        expect(room, `${e.label} level ${e.level}`).toBeDefined()
        expect(e.x - halfX).toBeGreaterThanOrEqual(room!.x1 + SHELL / 2)
        expect(e.x + halfX).toBeLessThanOrEqual(room!.x2 - SHELL / 2)
        expect(e.y - halfY).toBeGreaterThanOrEqual(room!.y1 + SHELL / 2)
        expect(e.y + halfY).toBeLessThanOrEqual(room!.y2 - SHELL / 2)
      }
    })
  }
})
