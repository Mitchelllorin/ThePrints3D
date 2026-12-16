/**
 * A WAY INTO THE PARKADE: a roll-up gate in a foundation or podium wall and,
 * below grade, the ramp down to it from outside. One piece (Mitchell, 16 Dec
 * 2026: "there may be more than one entrance … we should have the option to
 * place them wherever"): the two share an `entranceId`, move and turn together
 * and are removed together.
 *
 * Positions here are print pixels; x and y run with world x and z.
 */

export interface Pose { x: number; z: number; rotationY: number }

/** The middle of a level's walls in print pixels, or null with none. */
export function wallsCentrePx(walls: ReadonlyArray<{ x1: number; y1: number; x2: number; y2: number; level?: number }>, level: number): { x: number; y: number } | null {
  let sx = 0, sy = 0, n = 0
  for (const w of walls) {
    if ((w.level ?? 0) !== level) continue
    sx += w.x1 + w.x2; sy += w.y1 + w.y2; n += 2
  }
  return n ? { x: sx / n, y: sy / n } : null
}

/**
 * Which way is outside from a gate turned `rotationY` at `gatePx`: +1 along
 * its facing (sin r, cos r), -1 against it. Away from the middle of the walls;
 * with no walls to go by, along its facing.
 */
export function outsideSign(rotationY: number, gatePx: { x: number; y: number }, centrePx: { x: number; y: number } | null): 1 | -1 {
  if (!centrePx) return 1
  const d = Math.sin(rotationY) * (gatePx.x - centrePx.x) + Math.cos(rotationY) * (gatePx.y - centrePx.y)
  return d < 0 ? -1 : 1
}

/**
 * The ramp for a gate: straight out from the wall, its middle half a run plus
 * a foot clear of the gate, its low end (the model's front) toward the gate.
 */
export function rampPose(gate: Pose, sign: 1 | -1, runM: number): Pose {
  const nx = Math.sin(gate.rotationY) * sign, nz = Math.cos(gate.rotationY) * sign
  const off = runM / 2 + 0.3
  return { x: gate.x + nx * off, z: gate.z + nz * off, rotationY: Math.atan2(-nx, -nz) }
}

/**
 * Is the ramp on the inside of its gate (after the gate was turned onto
 * another wall)? If so, mirror it through the gate: same distance, the other
 * side, turned round. Pixels and world move alike.
 */
export function keepRampOutside(
  gate: { x: number; z: number; pxX?: number; pxY?: number },
  ramp: { x: number; z: number; rotationY: number; pxX?: number; pxY?: number },
  centrePx: { x: number; y: number } | null,
): Partial<{ x: number; z: number; rotationY: number; pxX: number; pxY: number }> | null {
  if (!centrePx || gate.pxX === undefined || gate.pxY === undefined || ramp.pxX === undefined || ramp.pxY === undefined) return null
  const inward = (ramp.pxX - gate.pxX) * (centrePx.x - gate.pxX) + (ramp.pxY - gate.pxY) * (centrePx.y - gate.pxY)
  if (inward <= 0) return null
  return {
    x: 2 * gate.x - ramp.x, z: 2 * gate.z - ramp.z, rotationY: ramp.rotationY + Math.PI,
    pxX: 2 * gate.pxX - ramp.pxX, pxY: 2 * gate.pxY - ramp.pxY,
  }
}
