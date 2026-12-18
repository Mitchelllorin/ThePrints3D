/**
 * WALKING INTO A BUILDING, AND NOT THROUGH IT.
 *
 * Walk mode stands you in the model at eye height. To feel like a building it
 * has to push back: walls stop you, door openings let you through, stairs and
 * the parkade ramp carry you up and down, and a floor deck is something you
 * stand on rather than fall through.
 *
 * Why not just raycast the scene. A described apartment building is drawn
 * MERGED (services/mergeForDisplay): one mesh per material holding tens of
 * thousands of triangles. Three's raycaster tests every triangle of a mesh
 * whose bounding sphere it touches, and a merged level's sphere covers the
 * whole floor, so a dozen rays a frame would test millions of triangles on a
 * phone. Instead each mesh's triangles are dropped into a coarse grid on the
 * ground plan the first time you come near it, and every question after that
 * only looks at the few cells round your feet.
 *
 * Why not a ray fan for walls. Framing is a cage: a stud is 38 mm wide with a
 * 368 mm gap beside it. A handful of rays slips between studs and you end up
 * standing inside the wall. Here the body is a circle and every triangle in the
 * band between your knees and the top of your head is pushed against it, so
 * nothing narrower than the rays can be missed.
 *
 * Everything below `WalkWorld` is plain arithmetic on triangle arrays, so it is
 * tested without a renderer (walkCollision.test.ts).
 */
import * as THREE from 'three'

/** One mesh's triangles in world space, binned on the ground plan. */
export interface TriSource {
  /** x0 y0 z0 x1 y1 z1 x2 y2 z2 per triangle, world metres. */
  tris: Float32Array
  /** World bounds of the source. */
  minX: number; minY: number; minZ: number
  maxX: number; maxY: number; maxZ: number
  /** Cell size of the grid, metres. */
  cell: number
  /** Grid origin and size in cells. */
  gx0: number; gz0: number; nx: number; nz: number
  /** Per cell, the triangles touching it. */
  cells: (Uint32Array | undefined)[]
}

/** Metres per grid cell. A stud bay is 0.4 m; a cell holds a couple of them. */
export const CELL = 1

/** Most cells a single source's grid may have, so a stray huge mesh (a sky
 *  sphere, a site plane) cannot allocate millions of empty cells. Past this the
 *  cell size grows to fit. */
const MAX_CELLS = 250_000

/** Bin a world-space triangle array into a ground-plan grid. */
export function buildSource(tris: Float32Array): TriSource | null {
  const n = tris.length / 9
  if (n === 0) return null
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (let i = 0; i < tris.length; i += 3) {
    const x = tris[i], y = tris[i + 1], z = tris[i + 2]
    if (x < minX) minX = x; if (x > maxX) maxX = x
    if (y < minY) minY = y; if (y > maxY) maxY = y
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z
  }
  if (!Number.isFinite(minX)) return null
  let cell = CELL
  let nx = Math.max(1, Math.ceil((maxX - minX) / cell) + 1)
  let nz = Math.max(1, Math.ceil((maxZ - minZ) / cell) + 1)
  while (nx * nz > MAX_CELLS) {
    cell *= 2
    nx = Math.max(1, Math.ceil((maxX - minX) / cell) + 1)
    nz = Math.max(1, Math.ceil((maxZ - minZ) / cell) + 1)
  }
  const gx0 = minX, gz0 = minZ
  // Two passes: count, then fill, so each cell is one typed array.
  const counts = new Uint32Array(nx * nz)
  const span = (t: number) => {
    const o = t * 9
    const ax = Math.min(tris[o], tris[o + 3], tris[o + 6])
    const bx = Math.max(tris[o], tris[o + 3], tris[o + 6])
    const az = Math.min(tris[o + 2], tris[o + 5], tris[o + 8])
    const bz = Math.max(tris[o + 2], tris[o + 5], tris[o + 8])
    return [
      Math.max(0, Math.floor((ax - gx0) / cell)), Math.min(nx - 1, Math.floor((bx - gx0) / cell)),
      Math.max(0, Math.floor((az - gz0) / cell)), Math.min(nz - 1, Math.floor((bz - gz0) / cell)),
    ] as const
  }
  for (let t = 0; t < n; t++) {
    const [i0, i1, k0, k1] = span(t)
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) counts[k * nx + i]++
  }
  const cells: (Uint32Array | undefined)[] = new Array(nx * nz)
  const fill = new Uint32Array(nx * nz)
  for (let c = 0; c < counts.length; c++) if (counts[c]) cells[c] = new Uint32Array(counts[c])
  for (let t = 0; t < n; t++) {
    const [i0, i1, k0, k1] = span(t)
    for (let k = k0; k <= k1; k++) {
      for (let i = i0; i <= i1; i++) {
        const c = k * nx + i
        cells[c]![fill[c]++] = t
      }
    }
  }
  return { tris, minX, minY, minZ, maxX, maxY, maxZ, cell, gx0, gz0, nx, nz, cells }
}

/**
 * Visit every triangle of `src` that may touch the ground-plan box
 * [ax,bx]×[az,bz]. A triangle spanning several cells is visited once.
 */
export function forTrisNear(
  src: TriSource, ax: number, az: number, bx: number, bz: number,
  seen: Set<number>, visit: (o: number) => void,
): void {
  if (bx < src.minX || ax > src.maxX || bz < src.minZ || az > src.maxZ) return
  const i0 = Math.max(0, Math.floor((ax - src.gx0) / src.cell))
  const i1 = Math.min(src.nx - 1, Math.floor((bx - src.gx0) / src.cell))
  const k0 = Math.max(0, Math.floor((az - src.gz0) / src.cell))
  const k1 = Math.min(src.nz - 1, Math.floor((bz - src.gz0) / src.cell))
  seen.clear()
  for (let k = k0; k <= k1; k++) {
    for (let i = i0; i <= i1; i++) {
      const list = src.cells[k * src.nx + i]
      if (!list) continue
      for (let j = 0; j < list.length; j++) {
        const t = list[j]
        if (seen.has(t)) continue
        seen.add(t)
        visit(t * 9)
      }
    }
  }
}

// ── Triangle arithmetic ──────────────────────────────────────────────────────

/** Unit normal's vertical part for the triangle at offset o (sign ignored by callers). */
export function normalY(t: Float32Array, o: number): { nx: number; ny: number; nz: number } {
  const ux = t[o + 3] - t[o], uy = t[o + 4] - t[o + 1], uz = t[o + 5] - t[o + 2]
  const vx = t[o + 6] - t[o], vy = t[o + 7] - t[o + 1], vz = t[o + 8] - t[o + 2]
  let nx = uy * vz - uz * vy
  let ny = uz * vx - ux * vz
  let nz = ux * vy - uy * vx
  const len = Math.hypot(nx, ny, nz)
  if (len < 1e-12) return { nx: 0, ny: 0, nz: 0 }
  nx /= len; ny /= len; nz /= len
  return { nx, ny, nz }
}

/** Steepest a surface may be and still count as something you stand on.
 *  0.7 is about 45°. A parkade ramp is far gentler (see PARKADE in
 *  services/parkadeLayout); a stair is stood on by its treads, which are flat. */
export const WALKABLE_NY = 0.7

/** Closest point to (px,pz) on segment a→b, in plan. */
function closestOnSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): [number, number] {
  const dx = bx - ax, dz = bz - az
  const len2 = dx * dx + dz * dz
  if (len2 < 1e-14) return [ax, az]
  let s = ((px - ax) * dx + (pz - az) * dz) / len2
  s = s < 0 ? 0 : s > 1 ? 1 : s
  return [ax + dx * s, az + dz * s]
}

/** Whether (px,pz) is inside the plan triangle a,b,c (either winding). */
function inTri2(px: number, pz: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number): boolean {
  const d1 = (px - bx) * (az - bz) - (ax - bx) * (pz - bz)
  const d2 = (px - cx) * (bz - cz) - (bx - cx) * (pz - cz)
  const d3 = (px - ax) * (cz - az) - (cx - ax) * (pz - az)
  const neg = d1 < 0 || d2 < 0 || d3 < 0
  const pos = d1 > 0 || d2 > 0 || d3 > 0
  return !(neg && pos)
}

/**
 * Height of the triangle's plane over plan point (x,z), or null when the
 * triangle is edge-on from above.
 */
function planeY(t: Float32Array, o: number, x: number, z: number): number | null {
  const { nx, ny, nz } = normalY(t, o)
  if (Math.abs(ny) < 1e-6) return null
  return t[o + 1] - (nx * (x - t[o]) + nz * (z - t[o + 2])) / ny
}

/**
 * The highest surface you could stand on near (x,z), at or below `reach`.
 * A walkable triangle counts when your footprint (radius `foot`) overlaps it in
 * plan; its height is taken at the nearest point of it, so a stair tread is
 * found as soon as your toe is over its nosing. Returns null over nothing.
 */
export function groundAt(sources: TriSource[], x: number, z: number, foot: number, reach: number, seen: Set<number>): number | null {
  let best: number | null = null
  for (const src of sources) {
    if (src.minY > reach) continue
    const t = src.tris
    forTrisNear(src, x - foot, z - foot, x + foot, z + foot, seen, (o) => {
      const { ny } = normalY(t, o)
      if (Math.abs(ny) < WALKABLE_NY) return
      const ax = t[o], az = t[o + 2], bx = t[o + 3], bz = t[o + 5], cx = t[o + 6], cz = t[o + 8]
      let qx = x, qz = z
      if (!inTri2(x, z, ax, az, bx, bz, cx, cz)) {
        let bd = Infinity
        for (const [p, q] of [[0, 3], [3, 6], [6, 0]] as const) {
          const [sx, sz] = closestOnSeg(x, z, t[o + p], t[o + p + 2], t[o + q], t[o + q + 2])
          const d = (sx - x) ** 2 + (sz - z) ** 2
          if (d < bd) { bd = d; qx = sx; qz = sz }
        }
        if (bd > foot * foot) return
      }
      const y = planeY(t, o, qx, qz)
      if (y === null || y > reach + 1e-4) return
      if (best === null || y > best) best = y
    })
  }
  return best
}

/**
 * Every floor along the vertical through (x,z): walkable surfaces with at least
 * `headroom` clear above them before the next thing overhead. Bottom up. Used to
 * go up or down a storey in one move.
 */
export function floorsAt(sources: TriSource[], x: number, z: number, headroom: number, seen: Set<number>): number[] {
  const hits: number[] = []
  const r = 0.05
  for (const src of sources) {
    const t = src.tris
    forTrisNear(src, x - r, z - r, x + r, z + r, seen, (o) => {
      const { ny } = normalY(t, o)
      if (Math.abs(ny) < 1e-3) return
      if (!inTri2(x, z, t[o], t[o + 2], t[o + 3], t[o + 5], t[o + 6], t[o + 8])) return
      const y = planeY(t, o, x, z)
      if (y !== null) hits.push(y)
    })
  }
  hits.sort((a, b) => a - b)
  // Faces closer than a few cm are one sheet seen top and bottom: keep the top.
  const surfaces: number[] = []
  for (const y of hits) {
    if (surfaces.length && y - surfaces[surfaces.length - 1] < 0.03) surfaces[surfaces.length - 1] = y
    else surfaces.push(y)
  }
  const floors: number[] = []
  for (let i = 0; i < surfaces.length; i++) {
    const above = surfaces.slice(i + 1).find((y) => y > surfaces[i] + 0.05)
    if (above === undefined || above - surfaces[i] >= headroom) floors.push(surfaces[i])
  }
  return floors
}

/**
 * Clip the triangle to the horizontal band lo ≤ y ≤ hi and return the plan
 * outline of what is left, as a flat [x,z,x,z,…] list (up to five corners).
 */
function clipToBand(t: Float32Array, o: number, lo: number, hi: number, out: number[]): number {
  let poly: number[] = [t[o], t[o + 1], t[o + 2], t[o + 3], t[o + 4], t[o + 5], t[o + 6], t[o + 7], t[o + 8]]
  const clip = (keepAbove: boolean, h: number) => {
    const res: number[] = []
    const n = poly.length / 3
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const ay = poly[i * 3 + 1], by = poly[j * 3 + 1]
      const ain = keepAbove ? ay >= h : ay <= h
      const bin = keepAbove ? by >= h : by <= h
      if (ain) res.push(poly[i * 3], ay, poly[i * 3 + 2])
      if (ain !== bin) {
        const s = (h - ay) / (by - ay)
        res.push(poly[i * 3] + (poly[j * 3] - poly[i * 3]) * s, h, poly[i * 3 + 2] + (poly[j * 3 + 2] - poly[i * 3 + 2]) * s)
      }
    }
    poly = res
  }
  clip(true, lo)
  if (poly.length) clip(false, hi)
  out.length = 0
  for (let i = 0; i < poly.length; i += 3) out.push(poly[i], poly[i + 2])
  return out.length / 2
}

/**
 * Push a body (a circle of radius r in plan, standing in the band lo..hi) out
 * of every wall-like triangle near it. Returns the corrected plan position.
 *
 * Floor-like triangles are skipped: what you stand on is groundAt's business,
 * and anything raised you cannot step onto has sides, which are walls here.
 */
export function pushOut(
  sources: TriSource[], x: number, z: number, r: number, lo: number, hi: number, seen: Set<number>,
): [number, number] {
  const poly: number[] = []
  let px = x, pz = z
  for (let pass = 0; pass < 3; pass++) {
    let moved = false
    for (const src of sources) {
      if (src.maxY < lo || src.minY > hi) continue
      const t = src.tris
      forTrisNear(src, px - r, pz - r, px + r, pz + r, seen, (o) => {
        const ymin = Math.min(t[o + 1], t[o + 4], t[o + 7])
        const ymax = Math.max(t[o + 1], t[o + 4], t[o + 7])
        if (ymax < lo || ymin > hi) return
        const n = normalY(t, o)
        if (Math.abs(n.ny) >= WALKABLE_NY || (n.nx === 0 && n.nz === 0)) return
        const k = clipToBand(t, o, lo, hi, poly)
        if (k === 0) return
        // Nearest point of the clipped outline to the body's centre.
        let bd = Infinity, qx = px, qz = pz
        for (let i = 0; i < k; i++) {
          const j = (i + 1) % k
          const [sx, sz] = closestOnSeg(px, pz, poly[i * 2], poly[i * 2 + 1], poly[j * 2], poly[j * 2 + 1])
          const d = (sx - px) ** 2 + (sz - pz) ** 2
          if (d < bd) { bd = d; qx = sx; qz = sz }
        }
        if (bd >= r * r) return
        const d = Math.sqrt(bd)
        let dx: number, dz: number
        if (d > 1e-6) { dx = (px - qx) / d; dz = (pz - qz) / d }
        else {
          // Dead on the surface: go out along its face, toward where we came from.
          const hl = Math.hypot(n.nx, n.nz)
          dx = n.nx / hl; dz = n.nz / hl
          if (dx * (x - qx) + dz * (z - qz) < 0) { dx = -dx; dz = -dz }
        }
        px += dx * (r - d)
        pz += dz * (r - d)
        moved = true
      })
    }
    if (!moved) break
  }
  return [px, pz]
}

/**
 * The plan at one height: where the wall-like triangles near the box
 * [ax,bx]×[az,bz] cross the level plane `y`, as segments [x0,z0,x1,z1,…].
 * This is what a floor plan is: the building cut through at a set height and
 * looked at from above. The minimap draws it.
 */
export function sliceAt(
  sources: TriSource[], y: number, ax: number, az: number, bx: number, bz: number, seen: Set<number>,
): number[] {
  const out: number[] = []
  for (const src of sources) {
    if (src.maxY < y || src.minY > y) continue
    const t = src.tris
    forTrisNear(src, ax, az, bx, bz, seen, (o) => {
      const y0 = t[o + 1], y1 = t[o + 4], y2 = t[o + 7]
      if (Math.max(y0, y1, y2) < y || Math.min(y0, y1, y2) > y) return
      if (Math.abs(normalY(t, o).ny) >= WALKABLE_NY) return
      const pts: number[] = []
      for (const [p, q] of [[0, 3], [3, 6], [6, 0]] as const) {
        const ya = t[o + p + 1], yb = t[o + q + 1]
        if ((ya - y) * (yb - y) > 0 || ya === yb) continue
        const s = (y - ya) / (yb - ya)
        pts.push(t[o + p] + (t[o + q] - t[o + p]) * s, t[o + p + 2] + (t[o + q + 2] - t[o + p + 2]) * s)
      }
      if (pts.length >= 4) out.push(pts[0], pts[1], pts[2], pts[3])
    })
  }
  return out
}

// ── Gathering the scene ─────────────────────────────────────────────────────

/** Whether a mesh is a real, solid part of the model as drawn right now. */
export function isSolid(o: THREE.Object3D): o is THREE.Mesh {
  if (!(o as THREE.Mesh).isMesh) return false
  const mesh = o as THREE.Mesh
  for (let n: THREE.Object3D | null = mesh; n; n = n.parent) {
    if (!n.visible) return false
    // Pictures and helpers (the print, the plan sheet, party-wall tints) and
    // door leaves: a door is an opening you walk through, not a wall.
    if (n.userData?.noPick || n.userData?.walkThrough) return false
  }
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
  const shown = mats.some((m) => m && m.visible !== false && m.colorWrite !== false && !(m.transparent && m.opacity < 0.05))
  if (!shown) return false
  const pos = mesh.geometry?.getAttribute?.('position')
  return !!pos && pos.count >= 3
}

/** A mesh's triangles in world space, instanced copies included. */
export function worldTriangles(mesh: THREE.Mesh): Float32Array {
  const g = mesh.geometry
  const pos = g.getAttribute('position') as THREE.BufferAttribute
  const idx = g.index
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3)
  const inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null
  const copies = inst ? inst.count : 1
  const out = new Float32Array(triCount * copies * 9)
  const m = new THREE.Matrix4()
  const im = new THREE.Matrix4()
  const v = new THREE.Vector3()
  let w = 0
  for (let c = 0; c < copies; c++) {
    if (inst) { inst.getMatrixAt(c, im); m.multiplyMatrices(mesh.matrixWorld, im) }
    else m.copy(mesh.matrixWorld)
    for (let t = 0; t < triCount; t++) {
      for (let k = 0; k < 3; k++) {
        const i = idx ? idx.getX(t * 3 + k) : t * 3 + k
        v.fromBufferAttribute(pos, i).applyMatrix4(m)
        out[w++] = v.x; out[w++] = v.y; out[w++] = v.z
      }
    }
  }
  return out
}

interface Entry { mesh: THREE.Mesh; key: string; box: THREE.Box3; src: TriSource | null | undefined }

/**
 * The model as something to walk in. Meshes are listed (cheap) whenever
 * `refresh` runs; a mesh's triangles are only read and binned the first time
 * the walker comes within reach of it, and kept until it moves or changes.
 */
export class WalkWorld {
  private entries = new Map<THREE.Mesh, Entry>()
  private seen = new Set<number>()
  private box = new THREE.Box3()

  /** Re-list the solid meshes under `root`. Unchanged meshes keep their grid. */
  refresh(root: THREE.Object3D): void {
    root.updateMatrixWorld()
    const live = new Set<THREE.Mesh>()
    root.traverseVisible((o) => {
      if (!isSolid(o)) return
      const mesh = o as THREE.Mesh
      live.add(mesh)
      const g = mesh.geometry
      const key = `${g.uuid}:${(g.getAttribute('position') as THREE.BufferAttribute).version}:${mesh.matrixWorld.elements.join(',')}` +
        ((mesh as THREE.InstancedMesh).isInstancedMesh ? `:${(mesh as THREE.InstancedMesh).count}:${(mesh as THREE.InstancedMesh).instanceMatrix.version}` : '')
      const had = this.entries.get(mesh)
      if (had && had.key === key) return
      if (!g.boundingBox) g.computeBoundingBox()
      const box = new THREE.Box3()
      if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
        const im = mesh as THREE.InstancedMesh
        if (!im.boundingBox) im.computeBoundingBox()
        box.copy(im.boundingBox!).applyMatrix4(mesh.matrixWorld)
      } else {
        box.copy(g.boundingBox!).applyMatrix4(mesh.matrixWorld)
      }
      this.entries.set(mesh, { mesh, key, box, src: undefined })
    })
    for (const m of [...this.entries.keys()]) if (!live.has(m)) this.entries.delete(m)
  }

  /** World bounds of everything listed. */
  bounds(out = new THREE.Box3()): THREE.Box3 {
    out.makeEmpty()
    for (const e of this.entries.values()) out.union(e.box)
    return out
  }

  /** Grids for everything within the plan box, built on first need. */
  near(ax: number, az: number, bx: number, bz: number, lo = -Infinity, hi = Infinity): TriSource[] {
    const out: TriSource[] = []
    this.box.min.set(ax, lo, az)
    this.box.max.set(bx, hi, bz)
    for (const e of this.entries.values()) {
      if (!e.box.intersectsBox(this.box)) continue
      if (e.src === undefined) e.src = buildSource(worldTriangles(e.mesh))
      if (e.src) out.push(e.src)
    }
    return out
  }

  ground(x: number, z: number, foot: number, reach: number): number | null {
    return groundAt(this.near(x - foot, z - foot, x + foot, z + foot, -Infinity, reach), x, z, foot, reach, this.seen)
  }

  floors(x: number, z: number, headroom: number): number[] {
    return floorsAt(this.near(x - 0.05, z - 0.05, x + 0.05, z + 0.05), x, z, headroom, this.seen)
  }

  push(x: number, z: number, r: number, lo: number, hi: number): [number, number] {
    return pushOut(this.near(x - r - 0.05, z - r - 0.05, x + r + 0.05, z + r + 0.05, lo, hi), x, z, r, lo, hi, this.seen)
  }

  /** The plan cut at height `y` within `reach` of (x,z); see sliceAt. */
  slice(x: number, z: number, reach: number, y: number): number[] {
    return sliceAt(this.near(x - reach, z - reach, x + reach, z + reach, y, y), y, x - reach, z - reach, x + reach, z + reach, this.seen)
  }

  clear(): void { this.entries.clear() }
}
