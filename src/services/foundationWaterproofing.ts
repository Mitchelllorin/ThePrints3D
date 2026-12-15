/**
 * FOUNDATION WATERPROOFING — what goes on the outside of a parkade's cast walls
 * before the ground is backfilled against them (Mitchell, 15 Dec 2026: exterior
 * finishes, building envelope and waterproofing, the parkade's foundation
 * included).
 *
 * Below grade a wall is not sheathed, wrapped or clad: soil sits against it and
 * the water in that soil is under pressure. So from the concrete out:
 *   1. a sheet waterproofing membrane, bonded to the wall, full height;
 *   2. a dimpled drainage board over it, which protects the membrane from the
 *      backfill and lets water fall freely to the bottom;
 *   3. at the footing of the lowest level, a perforated perimeter drain
 *      (weeping tile) in a bed of clear crushed stone, which carries that water
 *      away.
 *
 * Built in the wall's own frame, like buildWallEnvelope: x along the wall
 * (centred), y up from the wall's base, z across it with `outward` saying which
 * face is the outside.
 */
import * as THREE from 'three'

export const FOUNDATION_WP = {
  membrane: { label: 'Sheet waterproofing membrane', thicknessM: 0.0015, color: '#2b2b2e' },
  drainBoard: { label: 'Drainage board (dimpled)', thicknessM: 0.01, color: '#4a4d52' },
  drainPipe: { label: 'Perimeter drain · 4" perforated pipe', radiusM: 0.05, color: '#3d3d3d' },
  stone: { label: 'Clear crushed stone round the drain', widthM: 0.45, heightM: 0.3, color: '#9b978f' },
} as const

export interface FoundationWaterproofingOpts {
  /** Wall length, metres. */
  length: number
  /** How far up the wall it runs: the wall, plus the floor over it to grade. */
  height: number
  /** The wall's own thickness. */
  thickness: number
  outward: 1 | -1
  /** The lowest level's walls carry the drain at their footing. */
  drain: boolean
  opacity?: number
}

const COURSE = 1.0 // roll width of the membrane, about 3'

export function buildFoundationWaterproofing(opts: FoundationWaterproofingOpts): THREE.Group {
  const { length, height, thickness, outward, drain, opacity = 1 } = opts
  const group = new THREE.Group()
  if (length < 0.05 || height < 0.05) return group
  const face = thickness / 2
  const see = opacity < 1
  const mat = (color: string, roughness: number) => new THREE.MeshStandardMaterial({
    color: new THREE.Color(color), roughness, metalness: 0, transparent: see, opacity,
  })

  // 1. The membrane, in lapped courses up the wall so its seams read.
  const m = FOUNDATION_WP.membrane
  const memMat = mat(m.color, 0.55)
  for (let y = 0; y < height - 0.01; y += COURSE) {
    const h = Math.min(COURSE, height - y)
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, h - 0.004, m.thicknessM), memMat)
    mesh.position.set(0, y + h / 2, outward * (face + m.thicknessM / 2))
    tag(mesh, m.label)
    group.add(mesh)
  }

  // 2. The drainage board, one sheet over the lot, a little short of the top so
  //    the membrane's top edge shows (the board stops under the grade line).
  const b = FOUNDATION_WP.drainBoard
  const boardH = Math.max(0.05, height - 0.15)
  const board = new THREE.Mesh(new THREE.BoxGeometry(length, boardH, b.thicknessM), mat(b.color, 0.8))
  board.position.set(0, boardH / 2, outward * (face + m.thicknessM + b.thicknessM / 2))
  tag(board, b.label)
  group.add(board)

  // 3. The perimeter drain at the footing, bedded in stone, below the base of
  //    the wall where the footing would be.
  if (drain) {
    const s = FOUNDATION_WP.stone
    const p = FOUNDATION_WP.drainPipe
    const out = face + m.thicknessM + b.thicknessM + s.widthM / 2
    const stone = new THREE.Mesh(new THREE.BoxGeometry(length, s.heightM, s.widthM), mat(s.color, 1))
    stone.position.set(0, -s.heightM / 2, outward * out)
    tag(stone, s.label)
    group.add(stone)
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(p.radiusM, p.radiusM, length, 12), mat(p.color, 0.6))
    pipe.rotation.z = Math.PI / 2
    pipe.position.set(0, -s.heightM + p.radiusM + 0.05, outward * out)
    tag(pipe, p.label)
    group.add(pipe)
  }
  return group
}

function tag(mesh: THREE.Mesh, info: string) {
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.userData.layer = 'waterproofing'
  mesh.userData.info = info
}

/** Every material and geometry in a built group, for a component's cleanup. */
export function disposeGroup(g: THREE.Group | null) {
  g?.traverse((o) => {
    if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() }
  })
}
