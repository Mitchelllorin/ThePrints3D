/**
 * MERGE FOR DISPLAY — one draw call per material instead of one per stick.
 *
 * Every builder here makes a mesh per member: a stud, a plate, a 4×8 sheet, a
 * joist. That is right for a house, where a wall has a few dozen pieces and you
 * can tap each one. It is not survivable for a described apartment building: a
 * four-storey L came out at about 12,000 framing meshes, 3,000 drywall sheets
 * and several thousand joists and deck sheets, every one with its own geometry
 * buffers and its own shadow pass. A phone's WebView ran out of graphics memory
 * and Android killed the app, which drops you back to wherever you opened it
 * from (on a fresh install, the Play listing).
 *
 * This takes a built group and returns a new group holding ONE merged mesh per
 * distinct material, in the same local frame, using the very same material
 * objects (so ghosting, X-ray and colour swaps made on those materials still
 * show). The source group is left untouched and still owns its materials; only
 * the merged geometries belong to the result, see disposeMerged.
 *
 * Hidden members are left out, and a member's resting position (basePos, from
 * the detail explode) is used rather than where an animation happens to have it.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Above this many walls a model is drawn merged. A two-storey house is ~20. */
export const HEAVY_WALL_COUNT = 60

/** Whether a model this size should be drawn merged. */
export function isHeavyModel(wallCount: number): boolean {
  return wallCount > HEAVY_WALL_COUNT
}

export interface MergeOptions {
  /** What a hover over the merged piece should read, e.g. "2×4 wall framing". */
  info?: string
  /** Layer tag for the merged meshes, e.g. 'framing'. Defaults to the first member's. */
  layer?: string
  /** Shadows on the merged meshes. Default true. */
  shadows?: boolean
}

const KEEP = ['position', 'normal', 'uv'] as const
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _p = new THREE.Vector3()
const _s = new THREE.Vector3()

/** A node's own matrix, at rest. */
function restMatrix(o: THREE.Object3D, out: THREE.Matrix4): THREE.Matrix4 {
  const base = o.userData.basePos as THREE.Vector3 | undefined
  _p.copy(base ?? o.position)
  _q.copy(o.quaternion)
  _s.copy(o.scale)
  return out.compose(_p, _q, _s)
}

/** The mesh's matrix in `root`'s frame, or null when it (or a parent) is hidden. */
function matrixInRoot(o: THREE.Object3D, root: THREE.Object3D): THREE.Matrix4 | null {
  const out = new THREE.Matrix4()
  for (let n: THREE.Object3D | null = o; n && n !== root; n = n.parent) {
    if (!n.visible) return null
    out.premultiply(restMatrix(n, _m))
  }
  return out
}

/**
 * Collapse `root`'s meshes into one mesh per material. The result keeps
 * `root.userData` (level, explode axis …) so the shared explode still finds it.
 */
export function mergeForDisplay(root: THREE.Object3D, opts: MergeOptions = {}): THREE.Group {
  const out = new THREE.Group()
  out.name = root.name
  Object.assign(out.userData, root.userData, { merged: true })

  const batches = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; layer?: string; infos: Set<string> }>()
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return
    const mat = matrixInRoot(o, root)
    if (!mat) return
    const src = o.geometry as THREE.BufferGeometry
    if (!src.getAttribute('position')) return
    const g = new THREE.BufferGeometry()
    for (const k of KEEP) {
      const a = src.getAttribute(k)
      if (a) g.setAttribute(k, a.clone())
    }
    if (src.index) g.setIndex(src.index.clone())
    g.applyMatrix4(mat)
    let b = batches.get(o.material)
    if (!b) { b = { geos: [], layer: o.userData.layer, infos: new Set() }; batches.set(o.material, b) }
    b.geos.push(g)
    if (typeof o.userData.info === 'string') b.infos.add(o.userData.info)
  })

  for (const [material, b] of batches) {
    // mergeGeometries wants the same attributes and the same indexing on every
    // piece. Boxes are indexed and carry uv; a few extruded pieces are not.
    const hasUv = b.geos.every((g) => g.getAttribute('uv'))
    const allIndexed = b.geos.every((g) => g.index)
    const parts = b.geos.map((g) => {
      if (!hasUv) g.deleteAttribute('uv')
      if (!g.getAttribute('normal')) g.computeVertexNormals()
      if (allIndexed) return g
      const flat = g.index ? g.toNonIndexed() : g
      if (flat !== g) g.dispose()
      return flat
    })
    const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false)
    if (parts.length > 1) parts.forEach((g) => g.dispose())
    if (!merged) continue
    merged.computeBoundingBox()
    merged.computeBoundingSphere()
    const mesh = new THREE.Mesh(merged, material)
    const shadows = opts.shadows ?? true
    mesh.castShadow = shadows
    mesh.receiveShadow = shadows
    mesh.userData.layer = opts.layer ?? b.layer
    // One name for the whole piece: the caller's, or the members' when they all agree.
    const info = opts.info ?? (b.infos.size === 1 ? [...b.infos][0] : undefined)
    if (info) mesh.userData.info = info
    mesh.userData.merged = true
    out.add(mesh)
  }
  return out
}

/** Free what mergeForDisplay made — its geometries, never the shared materials. */
export function disposeMerged(group: THREE.Object3D): void {
  group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
}

/** How many meshes are under a node — what the GPU draws one call each for. */
export function countMeshes(root: THREE.Object3D): number {
  let n = 0
  root.traverse((o) => { if (o instanceof THREE.Mesh) n++ })
  return n
}
