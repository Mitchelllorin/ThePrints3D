import { describe, it, expect } from 'vitest'
import { runSweep, runJob, partMarkdown, PUBLISHED } from './bench-sweep-core'
import { PRESETS, specimenForPreset } from '../src/services/arena/bench'

const SMALL = {
  spanFt: [12, 24],
  spacingFt: [4],
  liveLoadPsf: [40],
  deadLoadPsf: [15],
} as const

describe('the bench bot', () => {
  it('reproduces every preset: same member, same job, same break', () => {
    for (const p of PRESETS) {
      const s = specimenForPreset(p)!
      const { run, record } = runJob(s, p.setup, 0)
      expect(run.failedAt).toBe(p.breaks.at)
      expect(run.check).toBe(p.breaks.check)
      expect(record.level).toBe('failed')
    }
  })

  it('tags every record as a bench run, never a user run', () => {
    const r = runSweep({ modelRev: 'test', at: 0, grid: SMALL as never })
    expect(r.rows.length).toBe(r.runCount)
    expect(r.runCount).toBe(r.maps.length * 2)
    for (const row of r.rows) {
      expect(row.basis).toBe('simulated')
      expect(String(row.id)).toMatch(/^bench:/)
    }
    expect(new Set(r.rows.map((x) => x.id)).size).toBe(r.rows.length)
  })

  it('holds the Parallam against the maker\'s printed table', () => {
    const r = runSweep({ modelRev: 'test', at: 0, grid: SMALL as never })
    const id = Object.keys(PUBLISHED)[0]
    const m = r.maps.find((x) => x.part === id)!
    expect(m.published).not.toBeNull()
    expect(Math.abs(m.published!.mrDiffPct)).toBeLessThan(0.1)
    expect(Math.abs(m.published!.vrDiffPct)).toBeLessThan(0.1)
  })

  it('never calls L/360 a failure', () => {
    const r = runSweep({ modelRev: 'test', at: 0, grid: SMALL as never })
    for (const m of r.maps) for (const run of m.runs) {
      if (run.failedAt != null) expect(['bending', 'shear']).toContain(run.check)
    }
    const md = partMarkdown(r.maps[0], r)
    expect(md).toContain('Not users, not user runs')
  })
})
