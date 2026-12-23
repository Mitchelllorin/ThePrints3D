import { beforeEach, describe, expect, it } from 'vitest'
import { arenaRoster } from '../services/arena'
import { RAMP_MAX, verdictAt } from '../services/arena/stress'
import { useBenchStore } from './useBenchStore'

const s = () => useBenchStore.getState()
beforeEach(() => s().reset())

describe('the Ramp strip on the bench', () => {
  it('a nudge while paused moves the load and stays paused', () => {
    s().start(); s().push(); s().hold()
    s().setMultiple(1.5)
    expect(s().holding).toBe(true)
    expect(s().multiple).toBe(1.5)
    s().start()
    expect(s().holding).toBe(false)
    s().push()
    expect(s().multiple).toBeGreaterThan(1.5)
  })
  it('a nudge mid-run does not stop the climb', () => {
    s().start(); s().setMultiple(1.4)
    expect(s().running).toBe(true)
  })
  it('Fast is three times Slow', () => {
    s().setRate('slow'); s().push(); const slow = s().multiple - 1
    s().reset(); s().setRate('fast'); s().push(); const fast = s().multiple - 1
    s().setRate('slow')
    expect(fast / slow).toBeCloseTo(3)
  })
  it('a member breaks at the same figure on Slow and on Fast', () => {
    const run = (rate: 'slow' | 'fast') => {
      s().reset(); s().setRate(rate)
      const spec = arenaRoster().find((r) => r.id === s().specimenId)!
      for (let i = 0; i < 400 && !verdictAt(spec, s().setup, s().multiple).strengthFailed && s().multiple < RAMP_MAX; i++) s().push()
      return s().multiple
    }
    const slow = run('slow')
    expect(slow).toBeLessThan(RAMP_MAX)
    expect(run('fast')).toBe(slow)
    s().setRate('slow')
  })
  it('a run after one that held is a new run, so it gets recorded too', () => {
    s().setMultiple(RAMP_MAX - 0.01); s().start(); s().push()
    expect(s().runFiled).toBe(true)
    s().reset()
    expect(s().runFiled).toBe(false)
    expect(s().multiple).toBe(1)
  })
})
