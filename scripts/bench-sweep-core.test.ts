import { describe, it, expect } from 'vitest'
import { runSweep, runJob, partMarkdown, PUBLISHED, freshJobs, runFresh, FRESH_RANGE } from './bench-sweep-core'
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

  it('runs new jobs every night: same night same list, next night a different one', () => {
    const a = freshJobs('2026-11-29:x', 200), b = freshJobs('2026-11-29:x', 200), c = freshJobs('2026-11-30:x', 200)
    expect(a).toEqual(b)
    const key = (j: { spanFt: number; spacingFt: number; liveLoadPsf: number; deadLoadPsf: number }) => `${j.spanFt}|${j.spacingFt}|${j.liveLoadPsf}|${j.deadLoadPsf}`
    const seen = new Set(a.map(key))
    expect(c.filter((j) => seen.has(key(j))).length).toBeLessThan(3)
    for (const j of [...a, ...c]) {
      expect(j.spanFt * 12).toBeGreaterThanOrEqual(FRESH_RANGE.spanIn[0])
      expect(j.spanFt * 12).toBeLessThanOrEqual(FRESH_RANGE.spanIn[1])
      expect(j.liveLoadPsf).toBeGreaterThanOrEqual(FRESH_RANGE.livePsf[0])
      expect(j.deadLoadPsf).toBeLessThanOrEqual(FRESH_RANGE.deadPsf[1])
    }
    const f = runFresh({ modelRev: 't', seed: '2026-11-29', perPart: 50, at: 0 })
    expect(f.runCount).toBe(Object.keys(f.parts).length * 50)
  })
})
