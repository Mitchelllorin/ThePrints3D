/**
 * The fire separations a wall can be, by what it separates. Describe it marks
 * its walls with these and the wall card offers the same list, so a building
 * drawn by hand reads the same: party walls found, suites found, takeoff split.
 */
export const WALL_RATINGS: ReadonlyArray<{ key: string; label: string }> = [
  { key: '1 h fire separation (BCBC 3.3.4.2)', label: 'Suite to suite, 1 h' },
  { key: '1 h corridor separation (BCBC 3.3.4.2)', label: 'Suite to corridor, 1 h' },
  { key: 'Exit stair shaft, rated as the floors (BCBC 3.4.4.1)', label: 'Exit stair shaft' },
  { key: 'Service room fire separation (BCBC 3.6.2)', label: 'Service room' },
  { key: '2 h podium (BCBC 3.2.1.2)', label: 'Concrete podium, 2 h' },
]
