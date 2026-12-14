import { describe, it, expect, beforeEach } from 'vitest'
import {
  deriveTuning, evidenceFromCorrections, describeTuning, sheetVote,
  getDetectorTuning, setDetectorTuning, resetDetectorTuning, tunedLength,
  SHIPPED_TUNING, MAX_THRESHOLD_SHIFT,
} from './detectorTuning'

describe('detectorTuning — the next print is read with what the last ones taught', () => {
  beforeEach(() => resetDetectorTuning())

  it('reads as shipped until a wall has been fixed', () => {
    expect(deriveTuning([])).toEqual(SHIPPED_TUNING)
    expect(deriveTuning([{ detected: 40, added: 0, removed: 0 }])).toEqual(SHIPPED_TUNING)
  })

  it('reads stricter after the user deletes walls we invented', () => {
    const t = deriveTuning([{ detected: 20, added: 0, removed: 10 }])
    expect(t.strictness).toBeGreaterThan(0)
    expect(t.aiThreshold).toBeGreaterThan(0.5)
    expect(t.lengthScale).toBeGreaterThan(1)
    expect(t.prints).toBe(1)
    expect(t.corrections).toBe(10)
  })

  it('reads looser after the user traces in walls we missed', () => {
    const t = deriveTuning([{ detected: 20, added: 10, removed: 0 }])
    expect(t.strictness).toBeLessThan(0)
    expect(t.aiThreshold).toBeLessThan(0.5)
    expect(t.lengthScale).toBeLessThan(1)
  })

  it('gets surer with every print that agrees', () => {
    const one = deriveTuning([{ detected: 20, added: 0, removed: 10 }])
    const four = deriveTuning(Array.from({ length: 4 }, () => ({ detected: 20, added: 0, removed: 10 })))
    expect(four.strictness).toBeGreaterThan(one.strictness)
  })

  it('never lets one bad scan push past the band', () => {
    const t = deriveTuning([{ detected: 5, added: 0, removed: 500 }])
    expect(t.aiThreshold).toBeLessThanOrEqual(0.5 + MAX_THRESHOLD_SHIFT + 1e-9)
    expect(t.strictness).toBeLessThan(1)
  })

  it('weighs fixes against the size of the job', () => {
    expect(sheetVote({ detected: 200, added: 0, removed: 10 }).vote)
      .toBeLessThan(sheetVote({ detected: 12, added: 0, removed: 10 }).vote)
  })

  it('cancels out when the fixes point both ways', () => {
    expect(deriveTuning([{ detected: 20, added: 5, removed: 5 }]).strictness).toBe(0)
  })

  it('groups the corpus corrections by print and ignores other kinds', () => {
    const ev = evidenceFromCorrections(
      [
        { sheetId: 'a', kind: 'wall-removed' },
        { sheetId: 'a', kind: 'wall-removed' },
        { sheetId: 'a', kind: 'wall-type' },
        { sheetId: 'b', kind: 'wall-added' },
      ],
      new Map([['a', 30]]),
    )
    expect(ev).toEqual([
      { detected: 30, added: 0, removed: 2 },
      { detected: 0, added: 1, removed: 0 },
    ])
  })

  it('keeps what it learned and forgets it on request', () => {
    const t = deriveTuning([{ detected: 20, added: 0, removed: 10 }])
    setDetectorTuning(t)
    expect(getDetectorTuning().strictness).toBe(t.strictness)
    expect(tunedLength(40)).toBeGreaterThan(40)
    resetDetectorTuning()
    expect(getDetectorTuning()).toEqual(SHIPPED_TUNING)
    expect(tunedLength(40)).toBe(40)
  })

  it('says plainly what it learned', () => {
    expect(describeTuning(SHIPPED_TUNING)).toMatch(/Nothing yet/)
    expect(describeTuning(deriveTuning([{ detected: 20, added: 0, removed: 10 }]))).toMatch(/stricter/)
    expect(describeTuning(deriveTuning([{ detected: 20, added: 10, removed: 0 }]))).toMatch(/looser/)
  })
})
