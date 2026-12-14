/**
 * Put a section cut on the renderer, or take it off.
 *
 * Imperative three.js, kept out of the component for the same reason as
 * floorVisibility: writing to a value reached through a hook is something the
 * React compiler will not optimise round, so the write lives in a plain
 * function with a name that says what it does, and the effect just calls it.
 * Global planes on the renderer cut every material in the scene at once.
 */
import * as THREE from 'three'

/** The cut on the renderer now, as plain numbers, so a tap can tell whether
 *  what it hit is on screen. A ray still hits geometry the cut has hidden. */
let active: ReadonlyArray<readonly [number, number, number, number]> = []

export function applySectionCut(
  renderer: Pick<THREE.WebGLRenderer, 'clippingPlanes'>,
  planes: ReadonlyArray<readonly [number, number, number, number]> | null,
): void {
  active = planes ?? []
  renderer.clippingPlanes = planes
    ? planes.map(([nx, ny, nz, k]) => new THREE.Plane(new THREE.Vector3(nx, ny, nz), k))
    : []
}

/** Is a world point inside the cut on screen (or is there no cut)? */
export function sectionKeeps(p: { x: number; y: number; z: number }): boolean {
  return active.every(([nx, ny, nz, k]) => nx * p.x + ny * p.y + nz * p.z + k >= -1e-6)
}
