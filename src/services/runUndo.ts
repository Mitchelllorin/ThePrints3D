/**
 * THE TOP UNDO TAKES BACK THE LAST WALL OF A RUN, AND KEEPS DRAWING.
 *
 * While a run of walls is being drawn, the Undo beside the corner removed the
 * last wall and stepped the run back to where it started. The Undo at the top
 * did something else: it dropped the run first and left the wall standing, and
 * only a second tap took the wall away, by which time the run was gone and the
 * corner had to be found again. The plan overlay owns the run, so it registers
 * its own step-back here while it is mounted, and the top Undo asks it first.
 *
 * The handler returns true when it took a wall back, false when the run has
 * no wall of its own to take back (only a start point), so the caller carries
 * on with its usual steps.
 */
let handler: (() => boolean) | null = null

export function setRunUndo(fn: (() => boolean) | null): void {
  handler = fn
}

export function undoLastWallOfRun(): boolean {
  return handler ? handler() : false
}
