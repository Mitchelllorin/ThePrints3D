import { describe, it, expect } from 'vitest'
import { setRunUndo, undoLastWallOfRun } from './runUndo'

describe('the top Undo asks the run first', () => {
  it('does nothing without a run', () => {
    setRunUndo(null)
    expect(undoLastWallOfRun()).toBe(false)
  })
  it('hands the step to the run while one is registered', () => {
    let calls = 0
    setRunUndo(() => { calls++; return true })
    expect(undoLastWallOfRun()).toBe(true)
    expect(calls).toBe(1)
    setRunUndo(null)
    expect(undoLastWallOfRun()).toBe(false)
  })
})
