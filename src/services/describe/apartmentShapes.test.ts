import { describe, expect, it } from 'vitest'
import { planApartment, aptShapeOf, type AptShape } from './apartmentPlan'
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
        expect(p.totalSuites).toBe(12 * 4)
        expect(p.belowGrade).toBe(below)
        for (let lv = 1; lv <= 4; lv++) {
          const suites = p.rooms.filter((r) => r.level === lv && r.name.startsWith('Suite '))
          expect(suites).toHaveLength(12)
          // Numbered right round the building, no number twice.
          expect(new Set(suites.map((r) => r.name)).size).toBe(12)
          // Suites never overlap one another.
          for (let i = 0; i < suites.length; i++) for (let j = i + 1; j < suites.length; j++) {
            const A = suites[i], B = suites[j]
            const ox = Math.min(A.x2, B.x2) - Math.max(A.x1, B.x1)
            const oy = Math.min(A.y2, B.y2) - Math.max(A.y1, B.y1)
            expect(ox > 1 && oy > 1, `${A.name} overlaps ${B.name}`).toBe(false)
          }
        }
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
    // Two wings of four suites: 12' end bay + two 24' suites, then a 62' core.
    expect(Math.round(p.widthMm / FT)).toBe(12 + 48 + 62)
    expect(Math.round(p.depthMm / FT)).toBe(62 + 12 + 48)
  })
})
