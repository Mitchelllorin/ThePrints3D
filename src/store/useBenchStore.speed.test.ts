/** Speed − / + on the bench: ¼× to 8×, and a fast climb never carries the load past a break. */
import { beforeEach, describe, expect, it } from 'vitest'
import { BENCH_SPEEDS, benchStep, useBenchStore } from './useBenchStore'

describe('bench speed', () => {
  beforeEach(() => useBenchStore.getState().reset())

  it('runs ¼× to 8×, 1× the old Slow, each step doubling the climb', () => {
    expect([...BENCH_SPEEDS]).toEqual([0.25, 0.5, 1, 2, 4, 8])
    expect(benchStep(1)).toBeCloseTo(0.02)
    for (const s of BENCH_SPEEDS) expect(benchStep(s)).toBeCloseTo(0.02 * s)
    useBenchStore.getState().setSpeed(3)
    expect(useBenchStore.getState().speed).toBe(1)
  })

  it('a push adds the speed’s step, a quarter speed included', () => {
    const st = useBenchStore.getState()
    st.setSpeed(0.25)
    for (let i = 0; i < 8; i += 1) useBenchStore.getState().push()
    expect(useBenchStore.getState().multiple).toBeCloseTo(1.04)
    useBenchStore.getState().setSpeed(4)
    useBenchStore.getState().push()
    expect(useBenchStore.getState().multiple).toBeCloseTo(1.12)
  })

  it('never carries the load past the next break in one push', () => {
    useBenchStore.getState().setSpeed(8)
    for (let i = 0; i < 20; i += 1) useBenchStore.getState().push(1.95)
    // Parked on the break, not past it: the verdict there is the one that fails.
    expect(useBenchStore.getState().multiple).toBeGreaterThanOrEqual(1.95)
    const seen: number[] = []
    useBenchStore.getState().reset()
    useBenchStore.getState().setSpeed(8)
    for (let i = 0; i < 8; i += 1) {
      useBenchStore.getState().push(1.95)
      seen.push(useBenchStore.getState().multiple)
    }
    expect(seen).toContain(1.95)
  })
})
