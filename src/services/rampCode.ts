/**
 * HOW STEEP A PARKADE RAMP MAY BE, from the City of Vancouver's Parking By-law
 * design supplement (Feb 2024), s.1.2: no more than 10% for the first 6.1 m
 * from the property line, then no more than 12.5%. (15% only on hardship, with
 * a transition; not used here.)
 *
 * Every parkade ramp the app lays out, the way in from grade and the ramps
 * between levels, takes this profile: 10% over the first 6.1 m down from its
 * top, then the rest of the rise at 12.5% or less (Mitchell, 18 Dec 2026,
 * "Bring them to code"). The by-law measures the 10% stretch from the property
 * line, so on a ramp between levels it is more than the by-law asks.
 */
export const RAMP_CODE = { firstM: 6.1, firstSlope: 0.10, slope: 0.125 } as const

/** The shortest run, in metres, that takes a ramp down `riseM` to code. */
export function codeRampRunM(riseM: number): number {
  const { firstM, firstSlope, slope } = RAMP_CODE
  if (riseM <= firstM * firstSlope) return riseM / firstSlope
  return firstM + (riseM - firstM * firstSlope) / slope
}

/** One point on a ramp: how far along from its top, and how far down. */
export interface RampPoint { alongM: number; dropM: number }

/**
 * A ramp's surface from its top (high end) to its bottom, as the points where
 * its slope changes: 10% over the first 6.1 m, then the rest of the rise taken
 * evenly over the rest of the run. A ramp that is gentle enough all the way
 * down is one even slope. A ramp shorter than code (stretched by hand) keeps
 * the 10% top and comes out steeper below it, which is what was drawn.
 */
export function rampProfile(runM: number, riseM: number): RampPoint[] {
  const { firstM, firstSlope } = RAMP_CODE
  const even: RampPoint[] = [{ alongM: 0, dropM: 0 }, { alongM: runM, dropM: riseM }]
  if (runM <= firstM || riseM <= 0 || riseM / runM <= firstSlope) return even
  const first = { alongM: firstM, dropM: firstM * firstSlope }
  if (first.dropM >= riseM) return even
  return [even[0], first, even[1]]
}

/** The steepest part of a ramp's profile, as a fraction (0.125 = 12.5%). */
export function steepest(profile: RampPoint[]): number {
  let max = 0
  for (let i = 1; i < profile.length; i++) {
    const run = profile[i].alongM - profile[i - 1].alongM
    if (run > 0) max = Math.max(max, (profile[i].dropM - profile[i - 1].dropM) / run)
  }
  return max
}
