import { describe, expect, it } from 'vitest'
import { OPENING_LOOK, doorColour } from './openingLook'

describe('doorColour', () => {
  it('paints an interior door', () => {
    expect(doorColour({ label: 'Bedroom door' }, 'single')).toBe(OPENING_LOOK.doorPaint)
  })
  it('stains entry and exit doors', () => {
    expect(doorColour({ subtype: 'suite entry' }, 'single')).toBe(OPENING_LOOK.doorStained)
    expect(doorColour({ label: 'Exterior door' }, 'single')).toBe(OPENING_LOOK.doorStained)
  })
  it('keeps a garage door its own colour', () => {
    expect(doorColour({ label: 'Garage' }, 'garage')).toBe(OPENING_LOOK.garage)
  })
  it('never glows: no door or glass colour is the old amber or cyan', () => {
    for (const c of Object.values(OPENING_LOOK)) expect([ '#f59e0b', '#7dd3fc' ]).not.toContain(c)
  })
})
