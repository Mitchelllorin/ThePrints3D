/**
 * EVERY DOOR OFF THE PARKADE IS PRESSED STEEL (Mitchell, 20 Dec 2026: "in the
 * parkade or anywhere from the parkade they use steel pressed doors, 3-piece
 * steel pressed doors"). A steel door in a 3-piece knocked-down pressed steel
 * frame, rated for the wall it is in: 1 h in the 1.5 h separation round the
 * parkade, 45 min in anything less. See services/bcbc/multiFamily,
 * PRESSED_STEEL_DOOR, for what it is and where that comes from.
 *
 * A door is off the parkade when a step (1.5 m) through it either way lands in the
 * parkade and not in a room of its own (an exit stair's door from the parkade
 * lands in the shaft, which no room names, so both sides read as parkade).
 * Outside doors, roll-up gates and doors between two rooms are left alone.
 */
import type { PlanOpening, PlanRoom } from './housePlan'

/** What a door off the parkade is hung as: pressed steel, or as the plan laid it out. */
export type ParkadeDoors = 'steel' | 'plain'

interface Wall { x1: number; y1: number; x2: number; y2: number; level: number; kind: string }

export const PRESSED_STEEL = { oneHour: 'Pressed Steel (1 h)', fortyFive: 'Pressed Steel (45 min)' }

const inRoom = (r: PlanRoom, x: number, y: number) => x > Math.min(r.x1, r.x2) && x < Math.max(r.x1, r.x2) && y > Math.min(r.y1, r.y2) && y < Math.max(r.y1, r.y2)

/** Turn every door off the parkade into a pressed steel door. Returns how many. */
export function pressedSteelOffParkade(plan: { openings: PlanOpening[]; rooms: PlanRoom[]; walls: Wall[] }): number {
  let n = 0
  for (const o of plan.openings) {
    if (o.type !== 'door' || o.exterior || /roll-?up|gate|patio|suite entry/i.test(o.subtype)) continue
    const rooms = plan.rooms.filter((r) => r.level === o.level)
    const parkade = rooms.filter((r) => /^Parkade/.test(r.name))
    if (!parkade.length) continue
    const others = rooms.filter((r) => !/^Parkade/.test(r.name))
    const parkadeOnly = (x: number, y: number) => parkade.some((r) => inRoom(r, x, y)) && !others.some((r) => inRoom(r, x, y))
    const step = 1500
    const [ax, ay, bx, by] = o.along === 'x' ? [o.x, o.y - step, o.x, o.y + step] : [o.x - step, o.y, o.x + step, o.y]
    if (!parkadeOnly(ax, ay) && !parkadeOnly(bx, by)) continue
    // The wall it hangs in sets the rating: the separation round the parkade is 1.5 h.
    const onWall = plan.walls.filter((w) => w.level === o.level && Math.abs((w.x2 - w.x1) * (o.y - w.y1) - (w.y2 - w.y1) * (o.x - w.x1)) / (Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1) < 5
      && o.x >= Math.min(w.x1, w.x2) - 5 && o.x <= Math.max(w.x1, w.x2) + 5 && o.y >= Math.min(w.y1, w.y2) - 5 && o.y <= Math.max(w.y1, w.y2) + 5)
    o.subtype = onWall.some((w) => w.kind === 'garage-separation') ? PRESSED_STEEL.oneHour : PRESSED_STEEL.fortyFive
    n++
  }
  return n
}
