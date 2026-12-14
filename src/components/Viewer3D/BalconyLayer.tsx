/**
 * BalconyLayer — each balcony built: a concrete slab carried out through the
 * wall on a thermal break, or a framed wood balcony; and a 42" guard round its
 * three open sides, glass panels or pickets under 4" apart. A stacked balcony
 * repeats on every floor up to the top storey.
 *
 * THE WOOD BALCONY, FRAMED (Mitchell, 14 Dec 2026: "the balconies need the
 * proper framing"). How a wood-frame mid-rise builds one: pressure-treated
 * 2x10 joists at 16" cantilevered out past the wall, each running back into
 * the floor at least twice as far as it reaches out (the back-span), where a
 * doubled header picks up their ends; solid blocking between them in the
 * wall line; a rim joist across their outer ends; 3/4" plywood on top and a
 * walkable waterproof membrane over it. See services/balconyFraming.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { useExplodeChildren } from './explodeRuntime'
import { useAppStore } from '../../store/useAppStore'
import { useSceneConfig } from '../../store/useSceneConfig'
import { FLOOR_ASSEMBLY_H } from '../../services/framingGeometry'
import { balconyShape, postsAlong, BALCONY_SPEC } from '../../services/balconies'
import { footprintLoopPx } from '../../services/autoBuildAreas'
import { balconyFraming, FRAMING_INFO } from '../../services/balconyFraming'
import { applyMemberColours, ownedMaterial } from '../../services/memberColours'
import { useUISettingsStore } from '../../store/useUISettingsStore'

type XZ = [number, number]

export default function BalconyLayer() {
  const balconies = useAppStore((s) => s.balconies)
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const visibleLayers = useAppStore((s) => s.visibleLayers)
  const wizardInputs = useAppStore((s) => s.wizardInputs)
  const wallHeight = useSceneConfig(wizardInputs).wallHeightM
  const storeyHeight = wallHeight + FLOOR_ASSEMBLY_H

  const groupRef = useRef<THREE.Group>(null)
  useExplodeChildren(groupRef, 'framing')
  // Balconies are a suite layer of their own (services/suiteLayers).
  const balconiesVisible = useUISettingsStore((s) => s.balconiesVisible)

  const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
  const imageWidth = drawing?.rasterWidth ?? 1400
  const imageHeight = drawing?.rasterHeight ?? 900
  const [overlayW, overlayD] = overlay.scale
  const rotRad = THREE.MathUtils.degToRad(overlay.rotationDeg)
  const walls = drawing?.parsedWalls
  const mmPerPx = drawing?.scaleMmPerPx ?? null

  const built = useMemo(() => {
    const out: THREE.Group[] = []
    if (!walls || balconies.length === 0) return out
    const loc = (p: [number, number]): XZ => [(p[0] / imageWidth - 0.5) * overlayW, (p[1] / imageHeight - 0.5) * overlayD]
    const mPerPx = overlayW / imageWidth
    const topLevel = Math.max(0, ...walls.map((w) => w.level ?? 0))
    const S = BALCONY_SPEC
    const mats = {
      concrete: new THREE.MeshStandardMaterial({ color: '#b9b4ab', roughness: 0.95 }),
      breakM: new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.8 }),
      joist: new THREE.MeshStandardMaterial({ color: '#b9a06a', roughness: 0.75 }),
      rim: new THREE.MeshStandardMaterial({ color: '#b9a06a', roughness: 0.75 }),
      header: new THREE.MeshStandardMaterial({ color: '#b9a06a', roughness: 0.75 }),
      blocking: new THREE.MeshStandardMaterial({ color: '#b9a06a', roughness: 0.75 }),
      sheathing: new THREE.MeshStandardMaterial({ color: '#c9a273', roughness: 0.85 }),
      membrane: new THREE.MeshStandardMaterial({ color: '#4b5563', roughness: 0.6 }),
      metal: new THREE.MeshStandardMaterial({ color: '#3a3f47', roughness: 0.4, metalness: 0.7 }),
      glass: new THREE.MeshStandardMaterial({ color: '#9fd3e6', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.35, depthWrite: false }),
    }
    /** A box along a run a→b (plan metres), `w` across it, `t` tall, bottom at y. */
    const run = (a: XZ, b: XZ, w: number, t: number, y: number) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (L < 0.01) return null
      const g = new THREE.BoxGeometry(L, t, w)
      g.rotateY(Math.atan2(-(b[1] - a[1]), b[0] - a[0]))
      g.translate((a[0] + b[0]) / 2, y + t / 2, (a[1] + b[1]) / 2)
      return g
    }
    const lerp = (a: XZ, b: XZ, t: number): XZ => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

    /*
     * A FLOOR OF BALCONIES IS ONE PIECE.
     *
     * A described mid-rise has one off every living room, stacked up the
     * building: hundreds. Each one its own group of meshes is what a phone
     * can't draw, so every balcony on a floor is merged into one mesh a
     * material (the same move the walls make, see mergeForDisplay), and the
     * floor's walls and outline are worked out once, not once a balcony.
     */
    type Parts = Record<keyof typeof mats, THREE.BufferGeometry[]>
    const byLevel = new Map<number, Parts>()
    const partsFor = (level: number): Parts => {
      let p = byLevel.get(level)
      if (!p) byLevel.set(level, (p = { concrete: [], breakM: [], joist: [], rim: [], header: [], blocking: [], sheathing: [], membrane: [], metal: [], glass: [] }))
      return p
    }
    const floorOf = new Map<number, { walls: typeof walls; outline: ReturnType<typeof footprintLoopPx> }>()
    const floor = (level: number) => {
      let f = floorOf.get(level)
      if (!f) {
        const lw = walls.filter((w) => (w.level ?? 0) === level)
        floorOf.set(level, (f = { walls: lw, outline: footprintLoopPx(lw) }))
      }
      return f
    }
    const guards = new Set<string>()
    for (const bal of balconies) {
      const fl = floor(bal.level)
      const shape = balconyShape(bal, fl.walls, mmPerPx, fl.outline)
      if (!shape) continue
      guards.add(bal.guard)
      const A = loc(shape.a), B = loc(shape.b), C = loc(shape.c), D = loc(shape.d)
      const outM: XZ = [(D[0] - A[0]), (D[1] - A[1])]
      const deep = Math.hypot(outM[0], outM[1]) || 1
      const o: XZ = [outM[0] / deep, outM[1] / deep]
      const levels = bal.stack ? Array.from({ length: Math.max(1, topLevel - bal.level + 1) }, (_, i) => bal.level + i) : [bal.level]
      for (const level of levels) {
        const parts = partsFor(level)
        const add = (k: keyof typeof mats, g: THREE.BufferGeometry | null) => { if (g) parts[k].push(g) }
        const top = level * storeyHeight - S.stepDownM
        if (bal.kind === 'concrete') {
          // The slab, and the thermal break where it passes the wall face.
          const breakW = 0.05
          const a2: XZ = [A[0] + o[0] * breakW, A[1] + o[1] * breakW]
          const b2: XZ = [B[0] + o[0] * breakW, B[1] + o[1] * breakW]
          add('breakM', run(lerp(A, a2, 0.5), lerp(B, b2, 0.5), breakW, S.concreteM, top - S.concreteM))
          add('concrete', run(lerp(a2, D, 0.5), lerp(b2, C, 0.5), deep - breakW, S.concreteM, top - S.concreteM))
        } else {
          // The framing, member by member (services/balconyFraming), in the
          // balcony's own frame: s along the wall face from A, n out from it.
          const along = Math.hypot(B[0] - A[0], B[1] - A[1])
          const wallTm = shape.wallT * mPerPx
          const at = (s: number, n: number): XZ => {
            const p = lerp(A, B, along ? s / along : 0)
            return [p[0] + o[0] * n, p[1] + o[1] * n]
          }
          for (const m of balconyFraming({ alongM: along, deepM: deep, wallTM: wallTm })) {
            const g = m.dir === 'out'
              ? run(at(m.s, m.n0), at(m.s, m.n1), m.width, m.depth, top - m.topDown - m.depth)
              : run(at(m.s0, m.n), at(m.s1, m.n), m.width, m.depth, top - m.topDown - m.depth)
            add(m.kind, g)
          }
        }
        // THE GUARD: two ends and the front, posts no more than 1.5 m apart.
        const sides: Array<[XZ, XZ]> = [[A, D], [D, C], [C, B]]
        const inset = 0.04
        const inn = (p: XZ, q: XZ): [XZ, XZ] => {
          // pull the guard in off the slab edge
          const mid: XZ = lerp(A, C, 0.5)
          const pull = (r: XZ): XZ => { const v: XZ = [mid[0] - r[0], mid[1] - r[1]]; const l = Math.hypot(v[0], v[1]) || 1; return [r[0] + (v[0] / l) * inset, r[1] + (v[1] / l) * inset] }
          return [pull(p), pull(q)]
        }
        for (const [p0, q0] of sides) {
          const [p, q] = inn(p0, q0)
          const L = Math.hypot(q[0] - p[0], q[1] - p[1])
          for (const t of postsAlong(L)) {
            const at = lerp(p, q, L ? t / L : 0)
            const g = new THREE.BoxGeometry(0.05, S.guardM, 0.05)
            g.translate(at[0], top + S.guardM / 2, at[1])
            add('metal', g)
          }
          add('metal', run(p, q, 0.05, 0.04, top + S.guardM - 0.04))
          if (bal.guard === 'glass') {
            add('glass', run(p, q, 0.012, S.guardM - 0.15, top + 0.08))
          } else {
            add('metal', run(p, q, 0.03, 0.03, top + 0.08))
            const n = Math.max(1, Math.floor(L / (S.balusterGapM + 0.016)))
            for (let i = 1; i < n; i++) {
              const at = lerp(p, q, i / n)
              const g = new THREE.BoxGeometry(0.016, S.guardM - 0.16, 0.016)
              g.translate(at[0], top + 0.11 + (S.guardM - 0.16) / 2, at[1])
              add('metal', g)
            }
          }
        }
      }
    }
    for (const [level, parts] of [...byLevel.entries()].sort((a, b) => a[0] - b[0])) {
      const grp = new THREE.Group()
      grp.userData.level = level
      for (const k of Object.keys(parts) as Array<keyof typeof mats>) {
        if (!parts[k].length) continue
        const g = mergeGeometries(parts[k])
        parts[k].forEach((x) => x.dispose())
        if (!g) continue
        const m = new THREE.Mesh(g, mats[k].clone())
        m.castShadow = k !== 'glass'; m.receiveShadow = true
        m.userData.layer = 'floors'
        m.userData.info = k === 'concrete' ? 'Balcony slab, concrete'
          : k === 'breakM' ? 'Thermal break'
          : k in FRAMING_INFO ? FRAMING_INFO[k as keyof typeof FRAMING_INFO]
          : k === 'glass' ? 'Glass guard panel, 42"'
          : guards.size === 1 && guards.has('glass') ? 'Guard posts and top rail, 42"'
          : guards.size === 1 ? 'Picket guard, 42", balusters under 4" apart'
          : 'Guards, 42"'
        grp.add(m)
      }
      out.push(grp)
    }
    return out
  }, [walls, balconies, mmPerPx, imageWidth, imageHeight, overlayW, overlayD, storeyHeight])

  useEffect(() => () => built.forEach((g) => g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose()
      const m = ownedMaterial(o)
      if (Array.isArray(m)) m.forEach((x) => x.dispose()); else m?.dispose()
    }
  })), [built])

  // The framing takes the colour-by-member colours with the walls' framing.
  const memberColours = useUISettingsStore((s) => s.memberColours)
  useLayoutEffect(() => { built.forEach((g) => applyMemberColours(g, memberColours)) }, [built, memberColours])

  if (!visibleLayers.has('floors') || !balconiesVisible || built.length === 0) return null
  return (
    <group name="balconies" ref={groupRef} position={[overlay.position[0], 0, overlay.position[1]]} rotation={[0, rotRad, 0]}>
      {built.map((g) => <primitive key={g.uuid} object={g} />)}
    </group>
  )
}
