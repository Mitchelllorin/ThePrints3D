/**
 * NAMES ON THE FRAMING — which members of a wall get a nameplate when "Name
 * the framing" is on.
 *
 * Only the members that tell a framer something: what is round each opening
 * (header, king, jack, short studs, sill) and what carries a load down
 * (point-load packs, shear wall end posts, holdowns, tie-down rods). Common
 * studs and plates are left unnamed, or the wall disappears under text.
 *
 * Members of one kind standing together are one plate: the short studs over
 * one header, the studs of one pack, the jacks doubled under a long header.
 * "Short stud" is Mitchell's word (21 Dec 2026: "Use short stud").
 */
import * as THREE from 'three'
import { memberKind } from './memberColours'

export interface FramingPlate {
  /** Stable within the wall: kind and position along it, to the centimetre. */
  id: string
  title: string
  figure: string | null
  /** The members it names, in the framing group's own frame. */
  box: THREE.Box3
}

type Named = 'header' | 'king' | 'jack' | 'cripple' | 'sill' | 'point' | 'endpost' | 'holdown' | 'rod'

/** Members of one kind closer than this along the wall are one plate. */
const JOIN_M: Record<Named, number> = {
  header: 0.05, king: 0.08, jack: 0.08, cripple: 0.9, sill: 0.05,
  point: 0.12, endpost: 0.25, holdown: 0.05, rod: 0.05,
}

function namedKind(m: THREE.Mesh): Named | null {
  const info = String(m.userData.info ?? '')
  if (/squash block/i.test(info)) return null
  if (m.userData.member === 'tie') {
    if (/^Holdown,/.test(info)) return 'holdown'
    if (/tie-down rod/.test(info)) return 'rod'
    return null
  }
  const k = memberKind({ member: m.userData.member, info })
  return k === 'header' || k === 'king' || k === 'jack' || k === 'cripple' || k === 'sill'
    || k === 'point' || k === 'endpost' ? k : null
}

function titleOf(kind: Named, count: number, sample: string, holdownPost: boolean): { title: string; figure: string | null } {
  switch (kind) {
    case 'header': return { title: 'Header', figure: sample.replace(/\s*header\s*/i, ' ').trim() || null }
    case 'king': return { title: count > 1 ? `King studs · ${count}` : 'King stud', figure: null }
    case 'jack': return { title: count > 1 ? `Jack studs · ${count}` : 'Jack stud', figure: null }
    case 'cripple': return { title: count > 1 ? `Short studs · ${count}` : 'Short stud', figure: null }
    case 'sill': return { title: 'Sill', figure: null }
    case 'point': return { title: `Point-load pack · ${count} studs`, figure: null }
    case 'endpost': return { title: holdownPost ? `Holdown post · ${count}-ply` : `Shear wall end post · ${count} studs`, figure: null }
    case 'holdown': return { title: 'Holdown', figure: null }
    case 'rod': return { title: 'Tie-down rod', figure: sample.match(/^[\d.]+"/)?.[0] ?? null }
  }
}

/** The plates for one wall's framing group, built with buildWallFraming. */
export function framingNameplates(root: THREE.Object3D): FramingPlate[] {
  root.updateMatrixWorld(true)
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert()
  const m4 = new THREE.Matrix4()
  const found: Array<{ kind: Named; box: THREE.Box3; x: number; info: string }> = []
  let holdowns = 0
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    const kind = namedKind(mesh)
    if (!kind) return
    if (kind === 'holdown') holdowns++
    const g = mesh.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    if (!g.boundingBox) return
    m4.multiplyMatrices(inv, mesh.matrixWorld)
    const box = g.boundingBox.clone().applyMatrix4(m4)
    // A squash block or anything else below the floor line is not named.
    if (box.max.y <= 0.01) return
    found.push({ kind, box, x: (box.min.x + box.max.x) / 2, info: String(mesh.userData.info ?? '') })
  })
  const out: FramingPlate[] = []
  // One kind at one height is one row: the short studs over a header and the
  // ones under a sill stand at the same places along the wall, but are two.
  const rowOf = (f: (typeof found)[number]) => `${f.kind}|${Math.round(f.box.min.y * 20)}`
  const rows = [...new Set(found.map(rowOf))]
  for (const row of rows) {
    const list = found.filter((f) => rowOf(f) === row).sort((a, b) => a.x - b.x)
    const kind = list[0].kind
    let run: typeof list = []
    const flush = () => {
      if (!run.length) return
      const box = new THREE.Box3()
      for (const f of run) box.union(f.box)
      const { title, figure } = titleOf(kind, run.length, run[0].info, holdowns > 0)
      const under = kind === 'cripple' && /under the sill/.test(run[0].info)
      out.push({
        id: `${kind}@${Math.round(((box.min.x + box.max.x) / 2) * 100)},${Math.round(box.min.y * 100)}`,
        title: under ? `${title} under the sill` : title, figure, box,
      })
      run = []
    }
    for (const f of list) {
      const last = run[run.length - 1]
      if (last && f.box.min.x - last.box.max.x > JOIN_M[kind]) flush()
      run.push(f)
    }
    flush()
  }
  return out
}
