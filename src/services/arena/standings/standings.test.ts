/**
 * The arena standings the Champions board reads: the members on the bench,
 * the named jobs, the fresh jobs battles are dealt, and how nights add up.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { rateableSpecimens } from '../specimen'
import { RAMP_MAX } from '../stress'
import { ARENA_JOBS, ARENA_TOP, JOB_RANGE, LOAD_BANDS, arenaContenders, dealJob, formatAt } from './field'
import { boards, isStandingsData, mergeNight, mulberry32, runNight, type Contender } from './standings'

describe('the field', () => {
  it('is every member that can be run today, and nothing else', () => {
    const field = arenaContenders(ARENA_JOBS[0].id)
    expect(field.map((c) => c.key).sort()).toEqual(rateableSpecimens().map((s) => s.id).sort())
  })

  it('a member fails with a cause, or holds with none', () => {
    for (const j of ARENA_JOBS) {
      for (const c of arenaContenders(j.id)) {
        expect(c.at === null || (c.at > 0 && c.at <= RAMP_MAX)).toBe(true)
        expect(c.at === null).toBe(c.cause === null)
      }
    }
  })

  it('a fresh job is inside the bench bot ranges and counted under its load band', () => {
    const rng = mulberry32(20261211)
    for (let i = 0; i < 200; i += 1) {
      const { setup, conditionId, field } = dealJob(rng)
      expect(setup.spanFt * 12).toBeGreaterThanOrEqual(JOB_RANGE.spanIn[0])
      expect(setup.spanFt * 12).toBeLessThanOrEqual(JOB_RANGE.spanIn[1])
      expect(setup.liveLoadPsf).toBeGreaterThanOrEqual(JOB_RANGE.livePsf[0])
      expect(setup.liveLoadPsf).toBeLessThanOrEqual(JOB_RANGE.livePsf[1])
      expect(LOAD_BANDS.map((b) => b.id)).toContain(conditionId)
      expect(field.length).toBe(rateableSpecimens().length)
    }
  })

  it('formatAt writes the multiple and held', () => {
    expect(formatAt(2.85)).toBe('2.85×')
    expect(formatAt(ARENA_TOP)).toBe(`held to ${RAMP_MAX}×`)
  })
})

const toy = (id: string): Contender[] => [
  { key: 'a', label: 'A', at: null, cause: null },
  { key: 'b', label: 'B', at: null, cause: null },
  { key: 'c', label: 'C', at: id === 'x' ? 1.5 : 2.5, cause: 'Bending rupture at midspan' },
]

describe('the nights', () => {
  it('a night with the same seed is the same night', () => {
    const input = { conditions: [{ id: 'x', name: 'X' }, { id: 'y', name: 'Y' }], contenders: toy }
    expect(runNight(input, { seed: 7, battles: 60 })).toEqual(runNight(input, { seed: 7, battles: 60 }))
  })

  it('a tie for first is a draw: two members that both held win nothing off each other', () => {
    const input = { conditions: [{ id: 'x', name: 'X' }], contenders: toy, maxPicked: 2 }
    const night = runNight(input, { seed: 3, battles: 3000 })
    for (const b of night.battles) {
      const keys = b.placings.map((p) => p.key).sort().join('')
      if (keys === 'ab') expect(b.winnerKey).toBeNull()
      else expect(b.winnerKey).not.toBe('c')
    }
    const data = mergeNight(null, night, { modelRev: 't', at: new Date('2026-12-11T00:00:00Z'), top: 4.05 })
    expect(data.parts.c.wins).toBe(0)
    expect(Math.abs(data.parts.a.wins / data.parts.a.battles - data.parts.b.wins / data.parts.b.battles)).toBeLessThan(0.06)
  })

  it('nights add up and the boards read them', () => {
    const input = { conditions: [{ id: 'x', name: 'X' }, { id: 'y', name: 'Y' }], contenders: toy }
    const at = new Date('2026-12-11T00:00:00Z')
    const one = mergeNight(null, runNight(input, { seed: 1, battles: 100 }), { modelRev: 't', at, top: 4.05 })
    const two = mergeNight(one, runNight(input, { seed: 2, battles: 100 }), { modelRev: 't', at, top: 4.05 })
    expect(isStandingsData(two)).toBe(true)
    expect(two.nights).toBe(2)
    expect(two.totals.battles).toBe(200)
    const b = boards(two)
    expect(b.weakest[0].key).toBe('c')
    expect(b.toughest[0].value).toBe(4.05)
  })
})

describe('the copy the app ships with', () => {
  it('is real standings over the whole bench', () => {
    const data = JSON.parse(readFileSync(new URL('../../../../public/arena-standings.json', import.meta.url), 'utf8'))
    expect(isStandingsData(data)).toBe(true)
    expect(data.totals.battles).toBeGreaterThanOrEqual(1000)
    expect(Object.keys(data.grid).sort()).toEqual(rateableSpecimens().map((s) => s.id).sort())
  })
})
