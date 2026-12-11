/**
 * The nightly arena runs, as a function the runner and the test both call.
 *
 * Every member on the bench under every named job (the grid), and tonight's
 * battles, each on a fresh random job, on the app's own stress engine
 * (src/services/arena/standings/field.ts). Added to the previous standings.
 */
import { ARENA_JOBS, ARENA_TOP, LOAD_BANDS, arenaContenders, dealJob } from '../src/services/arena/standings/field'
import { mergeNight, runNight, type StandingsData } from '../src/services/arena/standings/standings'

export function nightInto(
  previous: unknown,
  opts: { seed: number; battles: number; modelRev: string; at: Date },
): StandingsData {
  const night = runNight(
    { conditions: [...ARENA_JOBS], contenders: arenaContenders, maxPicked: 5, dealBattle: dealJob },
    { seed: opts.seed, battles: opts.battles },
  )
  return mergeNight(previous, night, {
    modelRev: opts.modelRev,
    at: opts.at,
    unit: '×',
    top: ARENA_TOP,
    conditionNames: Object.fromEntries([...ARENA_JOBS, ...LOAD_BANDS].map((j) => [j.id, j.name])),
  })
}
