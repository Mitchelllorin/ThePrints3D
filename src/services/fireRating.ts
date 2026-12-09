/**
 * Fire separation ratings a wall can carry, in the order the edit rail cycles
 * them: not rated, 45 min, 1 h, 2 h, back to not rated.
 *
 * The multi-family layout writes the full text with its code clause
 * ("1 h fire separation (BCBC 3.3.4.2)"). A rating picked by hand keeps the
 * same shape for 1 h, so a hand-rated wall still matches the generated suite
 * walls for "All like this" and the schedule.
 */
export const FIRE_RATINGS = [
  '45 min fire separation',
  '1 h fire separation (BCBC 3.3.4.2)',
  '2 h fire separation',
] as const

/** The short form the rail shows: "1 h", "45 min", "2 h", or null. */
export function shortRating(rating: string | null | undefined): string | null {
  if (!rating) return null
  const m = rating.match(/^(\d+)\s*(h|min)\b/)
  return m ? `${m[1]} ${m[2]}` : 'Rated'
}

/** The rating after this one in the cycle; undefined means not rated. */
export function nextRating(rating: string | null | undefined): string | undefined {
  const s = shortRating(rating)
  if (!s) return FIRE_RATINGS[0]
  const i = FIRE_RATINGS.findIndex((r) => shortRating(r) === s)
  if (i < 0) return undefined
  return FIRE_RATINGS[i + 1]
}

/** A suite separation is the party wall between two units. */
export function isPartyWall(framingType: string | null | undefined, rating: string | null | undefined): boolean {
  return !!rating && /suite|party|demising/i.test(framingType ?? '')
}
