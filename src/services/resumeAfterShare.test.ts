import { describe, expect, it } from 'vitest'
import {
  clearShareNote, leaveShareNote, readShareNote, RESUME_WINDOW_MS, startTakeShareNote,
  isResumingAfterShare, takeShareNote,
} from './resumeAfterShare'

function memory(): Storage {
  const m = new Map<string, string>()
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, v) },
    removeItem: (k) => { m.delete(k) },
    clear: () => m.clear(),
    key: () => null,
    get length() { return m.size },
  }
}

describe('back to the drawing after sharing', () => {
  it('comes back to the job that was being shared, in plan view if it was', () => {
    const s = memory()
    leaveShareNote('job-1', true, 1000, s)
    expect(readShareNote(2000, s)).toEqual({ jobId: 'job-1', planView: true, at: 1000 })
  })

  it('leaves nothing when there is no job yet', () => {
    const s = memory()
    leaveShareNote(null, false, 1000, s)
    expect(readShareNote(2000, s)).toBeNull()
  })

  it('wipes the note when the share sheet comes back with the app still running', () => {
    const s = memory()
    leaveShareNote('job-1', false, 1000, s)
    clearShareNote(s)
    expect(readShareNote(2000, s)).toBeNull()
  })

  it('ignores a note older than a few hours: the next day is a clean sheet', () => {
    const s = memory()
    leaveShareNote('job-1', false, 0, s)
    expect(readShareNote(RESUME_WINDOW_MS + 1, s)).toBeNull()
  })

  it('acts on a note once only', () => {
    const s = memory()
    leaveShareNote('job-1', false, 1000, s)
    expect(takeShareNote(2000, s)?.jobId).toBe('job-1')
    expect(takeShareNote(3000, s)).toBeNull()
  })

  it('ignores a note it cannot read', () => {
    const s = memory()
    s.setItem('p3d-resume-after-share', '{not json')
    expect(readShareNote(1000, s)).toBeNull()
  })

  it('tells the front door to step aside only when coming back from a share', () => {
    const s = memory()
    expect(startTakeShareNote(1000, s)).toBeNull()
    expect(isResumingAfterShare()).toBe(false)
    leaveShareNote('job-1', false, 1000, s)
    expect(startTakeShareNote(2000, s)?.jobId).toBe('job-1')
    expect(isResumingAfterShare()).toBe(true)
  })
})
