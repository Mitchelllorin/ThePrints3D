/**
 * COLOUR BY MEMBER — one colour per kind of framing member.
 *
 * A wall of tan sticks is a wall you have to squint at: the header, the jacks
 * under it and the kings beside them are all the same wood, so the one thing
 * framing is about — what each piece is doing — is exactly what the picture
 * does not show. A shop layout solves it with colour (packs are drawn green on
 * a panel print), and so does this.
 *
 * Two renderers name members two ways. The live walls label a mesh in words
 * ("2×4 king stud", "LVL header") because that label is also what the nameplate
 * reads and what the takeoff tallies; the built model tags a `componentType`
 * ("king-stud"). Both are read here so the key is the same whichever is on
 * screen. Pack studs — the ones at L corners, T's and wall ends — carry the
 * same "stud" label as field studs on purpose (the takeoff counts studs), so
 * the geometry marks them separately with `userData.member = 'pack'`.
 *
 * Applied as a MATERIAL SWAP, never a rebuild: turning it on or off must not
 * regenerate geometry, and the original material is kept so off restores it
 * exactly, opacity and all.
 */
import * as THREE from 'three'

export type MemberKind =
  | 'stud' | 'pack' | 'king' | 'jack' | 'header' | 'cripple' | 'sill' | 'plate' | 'blocking'
  | 'joist' | 'ceiling' | 'rim' | 'beam' | 'balcony' | 'point' | 'post' | 'endpost' | 'tie'

/** In the order a carpenter reads a wall: body, then the opening from outside in. */
export const MEMBER_KEY: ReadonlyArray<{ kind: MemberKind; label: string; color: string }> = [
  { kind: 'stud',     label: 'Stud',            color: '#d9b77e' },
  { kind: 'pack',     label: 'Pack · L · T',    color: '#16a34a' },
  { kind: 'plate',    label: 'Plate / track',   color: '#94a3b8' },
  { kind: 'blocking', label: 'Blocking',        color: '#a78bfa' },
  { kind: 'king',     label: 'King stud',       color: '#a3e635' },
  { kind: 'jack',     label: 'Jack stud',       color: '#22d3ee' },
  { kind: 'header',   label: 'Header',          color: '#f97316' },
  // Mitchell, 21 Dec 2026: "Use short stud" for the studs over a header and under a sill.
  { kind: 'cripple',  label: 'Short stud',      color: '#facc15' },
  { kind: 'sill',     label: 'Sill',            color: '#a16207' },
  // The floors, ceilings and balconies (Mitchell, 14 Dec 2026: "we may need to
  // add those [the balconies] and the ceiling joists to the color coded
  // Framing"). Opening headers in a floor read as headers, trimmers as jacks.
  { kind: 'joist',    label: 'Floor joist',     color: '#60a5fa' },
  { kind: 'ceiling',  label: 'Ceiling framing', color: '#2dd4bf' },
  { kind: 'rim',      label: 'Rim joist',       color: '#f43f5e' },
  { kind: 'beam',     label: 'Beam (LVL)',      color: '#db2777' },
  { kind: 'balcony',  label: 'Balcony joist',   color: '#8b5cf6' },
  // The load path (Mitchell, 14 Dec 2026: "Point loads and stud packs?"): the
  // packs under a beam, a post or a pack above, carried down storey by storey,
  // and the posts under the flush beams, so the path reads top to bottom.
  { kind: 'point',    label: 'Point-load pack', color: '#dc2626' },
  { kind: 'post',     label: 'Beam post',       color: '#7c3aed' },
  // Mitchell, 20 Dec 2026: "I always thought they were in the corners?" The
  // end posts of the shear walls (services/shearWallEnds), and the steel that
  // ties them down.
  { kind: 'endpost',  label: 'Shear wall end post', color: '#c026d3' },
  { kind: 'tie',      label: 'Tie-down rod · holdown', color: '#64748b' },
]

const COLOR = Object.fromEntries(MEMBER_KEY.map((m) => [m.kind, m.color])) as Record<MemberKind, string>

/**
 * What a member is, from whatever the renderer told us. Order matters: "sill
 * cripple" is a cripple, "sill plate" is a sill, "top plate" is a plate, and
 * "corner nailer" / "tee backer" belong to the pack they back.
 */
export function memberKind(tags: { member?: unknown; info?: unknown; componentType?: unknown }): MemberKind | null {
  if (tags.member === 'point') return 'point'
  if (tags.member === 'endpost') return 'endpost'
  if (tags.member === 'tie') return 'tie'
  if (tags.member === 'pack') return 'pack'
  if (tags.member === 'joist') return 'joist'
  const s = String(tags.componentType ?? tags.info ?? '').toLowerCase()
  if (!s) return null
  // Hardware is not a framing member; the post under a beam is the load path.
  if (/hanger|gasket|anchor bolt|poly under/.test(s)) return null
  if (/post under the beam|beam post/.test(s)) return 'post'
  // Blocking before king: "bloc-KING" contains "king".
  if (/blocking|carrying channel/.test(s)) return 'blocking'
  if (/header/.test(s)) return 'header'
  if (/\brim\b/.test(s)) return 'rim'
  if (/balcony joist/.test(s)) return 'balcony'
  if (/ceiling joist|resilient channel/.test(s)) return 'ceiling'
  if (/flush beam|\blvl beam/.test(s)) return 'beam'
  if (/cripple|short stud/.test(s)) return 'cripple'
  if (/king/.test(s)) return 'king'
  if (/jack|trimmer/.test(s)) return 'jack'
  if (/sill/.test(s)) return 'sill'
  if (/backer|nailer|corner-assembly|corner post/.test(s)) return 'pack'
  if (/plate|track/.test(s)) return 'plate'
  if (/stud/.test(s)) return 'stud'
  return null
}

/** One material per colour and transparency state, shared by every wall. */
const cache = new Map<string, THREE.MeshStandardMaterial>()
function memberMaterial(kind: MemberKind, base: THREE.Material): THREE.MeshStandardMaterial {
  const key = `${kind}|${base.opacity}|${base.transparent}|${base.depthWrite}`
  let m = cache.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(COLOR[kind]),
      roughness: 0.7,
      metalness: 0.05,
      transparent: base.transparent,
      opacity: base.opacity,
      depthWrite: base.depthWrite,
    })
    m.userData.sharedMemberColour = true
    cache.set(key, m)
  }
  return m
}

/** Tags live on the mesh, or on the group a steel C-channel is built from. */
function tagsFor(o: THREE.Object3D, root: THREE.Object3D) {
  for (let n: THREE.Object3D | null = o; n; n = n === root ? null : n.parent) {
    const u = n.userData
    if (u.member || u.info || u.componentType) return u
  }
  return {}
}

/**
 * Swap every framing member under `root` to its member colour, or back.
 * Meshes that are not framing members (knockout holes, sheathing) are left
 * alone. Safe to call repeatedly with the same value.
 */
export function applyMemberColours(root: THREE.Object3D, on: boolean): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return
    const u = o.userData
    if (!on) {
      if (u.baseMaterial) { o.material = u.baseMaterial; delete u.baseMaterial }
      return
    }
    const base = (u.baseMaterial ?? o.material) as THREE.Material
    const kind = memberKind(tagsFor(o, root))
    if (!kind) return
    u.baseMaterial = base
    o.material = memberMaterial(kind, base)
  })
}

/** The material a mesh really owns — what cleanup should dispose. Never a shared colour. */
export function ownedMaterial(o: THREE.Mesh): THREE.Material | THREE.Material[] | null {
  const m = (o.userData.baseMaterial ?? o.material) as THREE.Material | THREE.Material[]
  if (!Array.isArray(m) && m.userData?.sharedMemberColour) return null
  return m
}

/**
 * TOP PLATES OFF — see the wall the way a panel layout draws it.
 *
 * A layout print is read from above: single studs, the L at a corner, the T
 * where a partition lands, the packs under a load. In 3D the top and cap plates
 * sit exactly on top of all of that and hide it. Hiding them (and steel top
 * track) opens every stud head to view without touching anything else, and an
 * invisible mesh is skipped by picking, so nothing hidden can be tapped.
 */
export function isTopPlate(tags: { info?: unknown; componentType?: unknown }): boolean {
  const s = String(tags.componentType ?? tags.info ?? '').toLowerCase()
  return /top[ -]plate|cap plate|top track/.test(s)
}

export function applyTopPlatesHidden(root: THREE.Object3D, hidden: boolean): void {
  root.traverse((o) => {
    const u = o.userData
    if (!hidden) {
      if (u.topPlateHidden) { o.visible = true; delete u.topPlateHidden }
      return
    }
    if (u.topPlateHidden || !o.visible) return
    if (!isTopPlate(u)) return
    u.topPlateHidden = true
    o.visible = false
  })
}
