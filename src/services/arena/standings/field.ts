/**
 * The arena field for the standings: what ThePrints3D puts in the family
 * champions board (standings.ts, ArenaChampions.tsx).
 *
 * Contenders are the members on the bench: every maker's part that can be run
 * today (rateableSpecimens), on its own plate. Generic sizes are not on the
 * bench and not on the board. The field grows as more makers' plates come in.
 *
 * Conditions are jobs a framer is asked to carry: a house floor at four spans,
 * a header under a floor at three, a storage floor at three, and a 60 psf floor
 * at two. Each is the bench's own setup (span, tributary width, live and dead
 * load), run the way the Ramp runs it (envelopeOf).
 *
 * Battles are not dealt from that list: each one is a fresh job, drawn from
 * the same ranges the bench bot draws its new jobs from every night (a 4 to
 * 40 ft span, 1 to 12 ft of tributary, 30 to 150 psf live, 10 to 35 psf dead),
 * and counted under its live-load band. With few members on the bench, a
 * fixed list would only replay the same handful of match-ups.
 *
 * A contender's `at` is the ramp multiple where bending or shear reached the
 * maker's factored resistance, or null when it held to RAMP_MAX. Under 1× means
 * it does not carry the job as entered.
 */
import { rateableSpecimens } from '../specimen'
import { envelopeOf, verdictAt, RAMP_MAX, RAMP_STEP, type BenchSetup } from '../stress'
import { breakFor } from '../bench'
import type { Condition, Contender } from './standings'

export interface ArenaJob extends Condition {
  /** As the strip's picker reads it, after the member: '16 ft floor'. */
  short: string
  setup: BenchSetup
}

const job = (id: string, name: string, short: string, setup: BenchSetup): ArenaJob => ({ id, name, short, setup })

export const ARENA_JOBS: readonly ArenaJob[] = Object.freeze([
  ...[12, 16, 20, 24].map((spanFt) =>
    job(`floor-${spanFt}`, `House floor · ${spanFt} ft`, `${spanFt} ft floor`, { spanFt, spacingFt: 4, liveLoadPsf: 40, deadLoadPsf: 15 }),
  ),
  ...[8, 12, 16].map((spanFt) =>
    job(`header-${spanFt}`, `Header under a floor · ${spanFt} ft`, `${spanFt} ft header`, { spanFt, spacingFt: 8, liveLoadPsf: 40, deadLoadPsf: 15 }),
  ),
  ...[8, 12, 16].map((spanFt) =>
    job(`storage-${spanFt}`, `Storage floor · ${spanFt} ft`, `${spanFt} ft storage`, { spanFt, spacingFt: 4, liveLoadPsf: 100, deadLoadPsf: 20 }),
  ),
  ...[12, 16].map((spanFt) =>
    job(`floor60-${spanFt}`, `60 psf floor · ${spanFt} ft`, `${spanFt} ft, 60 psf`, { spanFt, spacingFt: 6, liveLoadPsf: 60, deadLoadPsf: 20 }),
  ),
])

/** The named job a setup is, if it is one. */
export const jobOf = (setup: BenchSetup): ArenaJob | undefined =>
  ARENA_JOBS.find(
    (j) =>
      j.setup.spanFt === setup.spanFt &&
      j.setup.spacingFt === setup.spacingFt &&
      j.setup.liveLoadPsf === setup.liveLoadPsf &&
      j.setup.deadLoadPsf === setup.deadLoadPsf,
  )

/** Every member on the bench under one setup, where each one failed. */
export function fieldFor(setup: BenchSetup): Contender[] {
  return rateableSpecimens().map((s) => {
    const env = envelopeOf(s, setup)
    if (env.failedAt == null) return { key: s.id, label: s.label, family: s.member.family, at: null, cause: null }
    const b = breakFor(verdictAt(s, setup, env.failedAt), 0)
    return {
      key: s.id,
      label: s.label,
      family: s.member.family,
      at: Math.round(env.failedAt * 100) / 100,
      cause: b?.mode ?? 'Reached factored resistance',
    }
  })
}

/** Every member on the bench under one of the named jobs. */
export function arenaContenders(conditionId: string): Contender[] {
  const j = ARENA_JOBS.find((x) => x.id === conditionId)
  return j ? fieldFor(j.setup) : []
}

/** The bench bot's ranges for a new job, in inches and psf. */
export const JOB_RANGE = { spanIn: [48, 480], tributaryIn: [12, 144], livePsf: [30, 150], deadPsf: [10, 35] } as const

/** The live-load bands a fresh job is counted under. */
export const LOAD_BANDS: readonly Condition[] = Object.freeze([
  { id: 'random-light', name: 'Random jobs · 30–50 psf live' },
  { id: 'random-mid', name: 'Random jobs · 51–100 psf live' },
  { id: 'random-heavy', name: 'Random jobs · 101–150 psf live' },
])
const bandOf = (livePsf: number) => (livePsf <= 50 ? 'random-light' : livePsf <= 100 ? 'random-mid' : 'random-heavy')

const draw = (rng: () => number, [lo, hi]: readonly [number, number]) => lo + Math.floor(rng() * (hi - lo + 1))

/** One battle's job: fresh, from the bench bot's ranges. */
export function dealJob(rng: () => number): { conditionId: string; field: Contender[]; setup: BenchSetup } {
  const setup: BenchSetup = {
    spanFt: draw(rng, JOB_RANGE.spanIn) / 12,
    spacingFt: draw(rng, JOB_RANGE.tributaryIn) / 12,
    liveLoadPsf: draw(rng, JOB_RANGE.livePsf),
    deadLoadPsf: draw(rng, JOB_RANGE.deadPsf),
  }
  return { conditionId: bandOf(setup.liveLoadPsf), field: fieldFor(setup), setup }
}

/** What holding counts as on the Toughest board: one step past the top. */
export const ARENA_TOP = RAMP_MAX + RAMP_STEP

/** Ramp multiples as the board writes them. */
export const formatAt = (at: number): string => (at >= RAMP_MAX + RAMP_STEP / 2 ? `held to ${RAMP_MAX}×` : `${at.toFixed(2)}×`)
