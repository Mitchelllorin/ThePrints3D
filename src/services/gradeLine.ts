/**
 * FINISHED GRADE — where the ground meets a building with a parkade under it
 * (Mitchell, 15 Dec 2026: "show a level water line or whatever to show the
 * parkade as below grade").
 *
 * The ground storey's floor sits at y = 0 and every parkade level hangs below
 * it, but with nothing round the building there is no way to read which part
 * is in the ground. This finds the outline the ground is cut back to: the box
 * round everything at or below grade (walls and slabs on level 0 and down),
 * turned with the print, a little proud of the outside face of the walls.
 * Pure: no React, no three.
 */

interface Leveled { level?: number }
interface PxLine extends Leveled { x1: number; y1: number; x2: number; y2: number }

/** A world point on the ground: x across, z along. */
export interface GroundPoint { x: number; z: number }

/**
 * The four corners of the cut in the ground, in world metres, going round, or
 * null when nothing stands at or below grade. `padM` pushes each side out from
 * the wall lines (the walls' centre lines are traced, so half a wall and a bit).
 */
export function gradeFootprint(
  lines: readonly PxLine[],
  toWorld: (px: number, py: number) => GroundPoint,
  padM = 0.3,
): GroundPoint[] | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const l of lines) {
    if ((l.level ?? 0) > 0) continue
    for (const [px, py] of [[l.x1, l.y1], [l.x2, l.y2]] as const) {
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue
      minX = Math.min(minX, px); maxX = Math.max(maxX, px)
      minY = Math.min(minY, py); maxY = Math.max(maxY, py)
    }
  }
  if (!Number.isFinite(minX)) return null
  const corners = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]].map(([px, py]) => toWorld(px, py))
  // Push each corner out from the centre along both edges it sits on.
  const cx = corners.reduce((a, p) => a + p.x, 0) / 4
  const cz = corners.reduce((a, p) => a + p.z, 0) / 4
  const ax = norm(corners[1].x - corners[0].x, corners[1].z - corners[0].z)
  const az = norm(corners[3].x - corners[0].x, corners[3].z - corners[0].z)
  return corners.map((p) => {
    const sx = Math.sign((p.x - cx) * ax.x + (p.z - cz) * ax.z) || 1
    const sz = Math.sign((p.x - cx) * az.x + (p.z - cz) * az.z) || 1
    return { x: p.x + (sx * ax.x + sz * az.x) * padM, z: p.z + (sx * ax.z + sz * az.z) * padM }
  })
}

function norm(x: number, z: number): GroundPoint {
  const l = Math.hypot(x, z) || 1
  return { x: x / l, z: z / l }
}
