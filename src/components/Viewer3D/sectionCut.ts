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

export function applySectionCut(
  renderer: Pick<THREE.WebGLRenderer, 'clippingPlanes'>,
  planes: ReadonlyArray<readonly [number, number, number, number]> | null,
): void {
  renderer.clippingPlanes = planes
    ? planes.map(([nx, ny, nz, k]) => new THREE.Plane(new THREE.Vector3(nx, ny, nz), k))
    : []
}
