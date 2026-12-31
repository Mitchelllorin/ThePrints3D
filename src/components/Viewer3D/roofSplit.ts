/**
 * THE ROOF SPLITS AT THE RIDGE, the way the app's icon draws it.
 *
 * Mitchell, 31 Dec 2026: the icon shows the house with its roof split open,
 * the two slopes parted at the ridge and swung up off the walls, and the app
 * did not do that. The roof rose off the walls in one piece when the model was
 * pulled apart, so you saw its underside and nothing of the rafters or the
 * rooms below it.
 *
 * Now, as the model is pulled apart (the same Explode the rest of the model
 * answers), each slope slides out from the ridge and swings up on its own
 * eave line, like a lid on its hinge, so the ridge opens and you look down between the rafters into the
 * house. Both halves keep their rafters, deck, shingles and trim. What runs
 * across the ridge (the ridge board, the ridge cap, ceiling and collar ties)
 * and the gable ends (gable studs, gable sheathing and siding, which are wall
 * carried up) stay where they are, so the opening reads as the slopes coming
 * off the frame, not as the whole roof falling apart.
 *
 * Assembled (Explode at zero), nothing moves: the split groups sit at rest and
 * the roof is exactly what it was.
 *
 * The roof is split once, when it is built: its members are re-parented into
 * two slope groups with Object3D.attach, which keeps every member exactly where
 * it was. Picking, X-ray and disposal walk the tree, so they see the same
 * meshes as before.
 */
import * as THREE from 'three'

/** How far each slope swings up at full explode, radians (about 22 degrees). */
export const ROOF_SPLIT_MAX_RAD = THREE.MathUtils.degToRad(22)
/** How far each slope also slides out from the ridge at full explode, metres. */
export const ROOF_SPLIT_SLIDE_M = 0.9

/** Roof types with no ridge to part: they lift in one piece, as before. */
const NO_RIDGE = new Set(['flat', 'shed', 'lean-to', 'mono', 'mono-pitch'])

/** A member centred this close to the ridge line is on the ridge, metres. */
const RIDGE_TOL_M = 0.03
/** A member reaching this far both sides of the ridge runs across it, metres. */
const ACROSS_M = 0.25

const splits = new WeakMap<THREE.Object3D, RoofSplit>()

/** The split made for this roof, if it was split. */
export function roofSplitOf(root: THREE.Object3D): RoofSplit | undefined {
  return splits.get(root)
}

export interface RoofSplit {
  /** The eave line each slope hinges on, metres from the roof's middle. */
  hingeAt: number
  /** The slope on the + side of the ridge (the side with the larger cross coordinate). */
  plus: THREE.Group
  /** The slope on the - side. */
  minus: THREE.Group
  /** Which way the ridge runs in the roof's own frame. */
  ridgeAxis: 'x' | 'z'
  /** The angle the slopes are posed at now, radians. */
  angle: number
}

/** Whether a roof of this type has a ridge to split at. */
export function roofTypeSplits(type: string | undefined, isSteelDeck: boolean): boolean {
  const t = (type || '').trim().toLowerCase()
  return !isSteelDeck && !NO_RIDGE.has(t)
}

/** Members that stay put: the gable ends are wall carried up, not roof slope. */
function staysWithFrame(o: THREE.Object3D): boolean {
  const info = String(o.userData?.info ?? '')
  return /^(gable|ridge)\b/i.test(info)
}

/**
 * Split a freshly built roof group at its ridge. `lenX` and `lenZ` are the
 * walls the roof sits on (the eave lines are their edges); `fallbackAxis` is
 * the ridge direction to use when the geometry does not say (a square hip).
 * Returns null, and leaves the roof untouched, when there is nothing to split.
 */
export function splitRoofAtRidge(
  root: THREE.Object3D,
  opts: { lenX: number; lenZ: number; fallbackAxis: 'x' | 'z' },
): RoofSplit | null {
  root.updateMatrixWorld(true)
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert()

  // Every mesh's box in the roof's own frame.
  const boxes: { mesh: THREE.Mesh; box: THREE.Box3 }[] = []
  const all = new THREE.Box3()
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const b = new THREE.Box3().setFromObject(m).applyMatrix4(inv)
    if (b.isEmpty()) return
    boxes.push({ mesh: m, box: b })
    all.union(b)
  })
  if (boxes.length < 2 || all.isEmpty()) return null

  // THE RIDGE: the ridge board where the builder names one, otherwise the
  // members that sit wholly at the top of the roof (not the rafters climbing to
  // it). Which way it runs is the ridge's direction, and where it sits across
  // the roof is the ridge's line (off centre on a saltbox).
  const top = new THREE.Box3()
  for (const { mesh, box } of boxes) if (/^ridge board/i.test(String(mesh.userData?.info ?? ''))) top.union(box)
  if (top.isEmpty()) {
    const topY = all.max.y
    for (const { box } of boxes) if (box.min.y >= topY - 0.6) top.union(box)
  }
  const ex = top.max.x - top.min.x, ez = top.max.z - top.min.z
  const ridgeAxis: 'x' | 'z' = Math.abs(ex - ez) < 0.2 ? opts.fallbackAxis : ex > ez ? 'x' : 'z'
  const cross: 'x' | 'z' = ridgeAxis === 'x' ? 'z' : 'x'
  const ridgeAt = (top.min[cross] + top.max[cross]) / 2
  const halfWall = (cross === 'x' ? opts.lenX : opts.lenZ) / 2

  // Each slope hinges on its own eave line, at the top of the wall.
  const plus = new THREE.Group()
  const minus = new THREE.Group()
  plus.name = 'roof-slope-plus'
  minus.name = 'roof-slope-minus'
  plus.position[cross] = halfWall
  minus.position[cross] = -halfWall
  root.add(plus, minus)
  plus.updateMatrixWorld(true)
  minus.updateMatrixWorld(true)

  const home = new Map<THREE.Object3D, THREE.Object3D>()
  let moved = 0
  for (const { mesh, box } of boxes) {
    if (staysWithFrame(mesh)) continue
    const lo = box.min[cross] - ridgeAt
    const hi = box.max[cross] - ridgeAt
    // It runs across the ridge (a tie, a truss): it stays.
    if (lo < -ACROSS_M && hi > ACROSS_M) continue
    const mid = (lo + hi) / 2
    if (Math.abs(mid) < RIDGE_TOL_M) continue // on the ridge itself
    const side = mid > 0 ? plus : minus
    if (mesh.parent) { home.set(mesh, mesh.parent); side.attach(mesh); moved++ }
  }
  if (moved === 0 || plus.children.length === 0 || minus.children.length === 0) {
    // Nothing on one side (trusses only, say): put back what moved and leave it whole.
    for (const g of [plus, minus]) {
      for (const c of [...g.children]) (home.get(c) ?? root).attach(c)
      root.remove(g)
    }
    return null
  }
  const split: RoofSplit = { plus, minus, ridgeAxis, angle: 0, hingeAt: halfWall }
  splits.set(root, split)
  return split
}

/**
 * Pose the split: `amount` 0 is the roof assembled, 1 is fully open. Each
 * slope turns about its eave so its ridge edge rises and moves outward.
 */
export function poseRoofSplit(split: RoofSplit, amount: number): void {
  const t = Math.max(0, Math.min(1, amount))
  const a = ROOF_SPLIT_MAX_RAD * t
  if (Math.abs(a - split.angle) < 1e-5) return
  split.angle = a
  // Each slope slides out from the ridge as it swings, so the ridge opens to
  // a clear gap you can see down through, the way the icon draws it.
  const out = split.hingeAt + ROOF_SPLIT_SLIDE_M * t
  if (split.ridgeAxis === 'z') {
    // Ridge along Z, slopes face +X and -X: turn about Z.
    split.plus.position.x = out
    split.minus.position.x = -out
    split.plus.rotation.set(0, 0, -a)
    split.minus.rotation.set(0, 0, a)
  } else {
    // Ridge along X, slopes face +Z and -Z: turn about X.
    split.plus.position.z = out
    split.minus.position.z = -out
    split.plus.rotation.set(a, 0, 0)
    split.minus.rotation.set(-a, 0, 0)
  }
}
