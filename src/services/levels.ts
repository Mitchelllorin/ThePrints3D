/**
 * LEVELS BELOW GRADE — the parkade under a podium (Mitchell, 13 Dec 2026).
 *
 * A level is a whole number: 0 is the ground storey, 1 the one above it, and
 * so on up. The levels of a parkade under a concrete podium go the other way:
 * -1 is the first level down (P1), -2 the next (P2), -3 the deepest (P3).
 * Everything that stands a level up already does it as `level * storey
 * height`, so a negative level lands below grade with nothing else to change.
 *
 * This is where the names and the lowest level live, so the floor bar, the
 * camera and the print all agree on them. Pure: no React, no store.
 */

/** The deepest parkade a described building gets: P3. */
export const MAX_BELOW_GRADE = 3

/** The short name on a floor button: "P2" below grade, "1" for the ground storey, "3" up top. */
export function levelName(level: number): string {
  return level < 0 ? `P${-level}` : `${level + 1}`
}

/** The name read out with a floor: "parkade level P1", or "floor 2". */
export function levelSpoken(level: number): string {
  return level < 0 ? `parkade level P${-level}` : `floor ${level + 1}`
}

interface Leveled { level?: number }

/**
 * The lowest level anything stands on: 0 for a building with nothing below
 * grade, -2 for one with a two-level parkade. Never above 0.
 */
export function lowestLevelOf(s: {
  drawings: ReadonlyArray<{ parsedWalls: ReadonlyArray<Leveled> }>
  floorsAreas: ReadonlyArray<Leveled>
  placedObjects: ReadonlyArray<Leveled>
}): number {
  let low = 0
  for (const d of s.drawings) for (const w of d.parsedWalls) low = Math.min(low, w.level ?? 0)
  for (const a of s.floorsAreas) low = Math.min(low, a.level ?? 0)
  for (const o of s.placedObjects) low = Math.min(low, o.level ?? 0)
  return low
}
