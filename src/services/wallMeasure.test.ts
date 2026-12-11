import { describe, it, expect } from 'vitest'
import { measuredLengthPx, centreLengthForPx, type MeasureWall } from './wallMeasure'

// One pixel is one inch, so the numbers read straight off.
const o = { mmPerPx: 25.4, boardMm: 12.7 }
const ext = { framingType: 'wood-2x6', wallRole: 'exterior-bearing' }   // 5-1/2"
const part = { framingType: 'wood-2x4', wallRole: 'interior-non-bearing' } // 3-1/2"
/** A box 360" x 288" outside of framing, walls on their centre lines. */
const box = (): MeasureWall[] => {
  const h = 2.75, W = 360, D = 288
  return [
    { x1: h, y1: h, x2: W - h, y2: h, ...ext },          // top, 354.5 centre to centre
    { x1: W - h, y1: h, x2: W - h, y2: D - h, ...ext },
    { x1: W - h, y1: D - h, x2: h, y2: D - h, ...ext },
    { x1: h, y1: D - h, x2: h, y2: h, ...ext },
  ]
}

describe('measuring a wall to a face', () => {
  it('reads a 30 x 24 box four ways', () => {
    const w = box()
    expect(measuredLengthPx(w, 0, 'centre', o)).toBeCloseTo(354.5)
    expect(measuredLengthPx(w, 0, 'outside', o)).toBeCloseTo(360)
    expect(measuredLengthPx(w, 0, 'framing', o)).toBeCloseTo(349)
    expect(measuredLengthPx(w, 0, 'finished', o)).toBeCloseTo(348)
    expect(measuredLengthPx(w, 1, 'outside', o)).toBeCloseTo(288)
    expect(measuredLengthPx(w, 3, 'framing', o)).toBeCloseTo(277)
  })

  it('turns a typed length into the centre-line length that measures it', () => {
    const w = box()
    expect(centreLengthForPx(w, 0, 'outside', 384, o)).toBeCloseTo(378.5)
    expect(centreLengthForPx(w, 0, 'finished', 348, o)).toBeCloseTo(354.5)
    expect(centreLengthForPx(w, 0, 'centre', 100, o)).toBe(100)
  })

  it('measures a partition to the faces of the walls it tees into, whatever was asked', () => {
    const w = [...box(), { x1: 120, y1: 2.75, x2: 120, y2: 285.25, ...part }]
    // 282.5 centre line, less 2-3/4" at each outside wall.
    expect(measuredLengthPx(w, 4, 'framing', o)).toBeCloseTo(277)
    expect(measuredLengthPx(w, 4, 'outside', o)).toBeCloseTo(277)
    expect(measuredLengthPx(w, 4, 'finished', o)).toBeCloseTo(276)
  })

  it('knows the outside of an L: the outside face is shorter at the inside corner', () => {
    // Outside of framing: (0,0) (240,0) (240,240) (120,240) (120,120) (0,120).
    const h = 2.75
    const c = [[h, h], [240 - h, h], [240 - h, 240 - h], [120 + h, 240 - h], [120 + h, 120 - h], [h, 120 - h]]
    const w: MeasureWall[] = c.map(([x, y], k) => ({ x1: x, y1: y, x2: c[(k + 1) % 6][0], y2: c[(k + 1) % 6][1], ...ext }))
    // The wall from the inside corner up to the far wing's end: 120 outside.
    expect(measuredLengthPx(w, 3, 'outside', o)).toBeCloseTo(120)
    // Inside it is the inside face, longer by the walls it meets.
    expect(measuredLengthPx(w, 3, 'framing', o)).toBeCloseTo(120 - 5.5 + 5.5)
    // The wall along the inside of the corner, (120,120) to (0,120): outside 120.
    expect(measuredLengthPx(w, 5, 'outside', o)).toBeCloseTo(120)
    // The long top wall: outside to outside 240.
    expect(measuredLengthPx(w, 0, 'outside', o)).toBeCloseTo(240)
  })

  it('leaves a free end at the end of the framing, and wraps it with board when finished', () => {
    const w: MeasureWall[] = [{ x1: 0, y1: 0, x2: 96, y2: 0, ...part }]
    expect(measuredLengthPx(w, 0, 'framing', o)).toBeCloseTo(96)
    expect(measuredLengthPx(w, 0, 'outside', o)).toBeCloseTo(96)
    expect(measuredLengthPx(w, 0, 'finished', o)).toBeCloseTo(97)
  })

  it('works a corner off square the same way', () => {
    // Two 2x6 walls meeting at 135 degrees, open ends free.
    const w: MeasureWall[] = [
      { x1: 0, y1: 0, x2: 100, y2: 0, ...part, framingType: 'wood-2x6' },
      { x1: 100, y1: 0, x2: 100 + 100 / Math.SQRT2, y2: 100 / Math.SQRT2, ...part, framingType: 'wood-2x6' },
    ]
    // The faces cross tan(22.5) x 2.75 from the centre-line corner.
    const k = 2.75 * Math.tan(Math.PI / 8)
    expect(measuredLengthPx(w, 0, 'outside', o)).toBeCloseTo(100 + k)
    expect(measuredLengthPx(w, 0, 'framing', o)).toBeCloseTo(100 - k)
  })
})

describe('measuring a wall as it is drawn', () => {
  it('types a box side by side to the outside, and it closes that size', async () => {
    const { newWallCentreForPx, newWallMeasuredPx } = await import('./wallMeasure')
    const walls: MeasureWall[] = []
    // First side, nothing at either end: both ends taken as corners.
    const first = { x1: 0, y1: 0, x2: 1, y2: 0, ...ext }
    const L = newWallCentreForPx(walls, first, 'outside', 360, o)
    expect(L).toBeCloseTo(354.5)
    walls.push({ ...first, x2: L })
    // The second starts on the first's end.
    const second = { x1: L, y1: 0, x2: L, y2: 1, ...ext }
    const L2 = newWallCentreForPx(walls, second, 'outside', 288, o)
    expect(L2).toBeCloseTo(282.5)
    expect(newWallMeasuredPx(walls, { ...second, y2: L2 }, 'outside', o)).toBeCloseTo(288)
  })
  it('lands a partition on the wall it reaches', async () => {
    const { newWallCentreForPx } = await import('./wallMeasure')
    const w = box()
    // From the top wall down toward the bottom one, 277 between faces.
    const L = newWallCentreForPx(w, { x1: 120, y1: 2.75, x2: 120, y2: 3.75, ...part }, 'framing', 277, o)
    expect(L).toBeCloseTo(282.5)
  })
})
