/**
 * FIXTURES AS BLOCKS — a whole building's kitchens and baths, cheaply.
 *
 * A described mid-rise has a fridge, a range, a tub, a toilet, a vanity, a
 * washer and a dryer in every suite: forty suites a floor, six floors, is
 * thousands of fixtures, and each detailed model is several meshes. That is
 * what a phone can't hold. So, the same way the walls are drawn a wall at a
 * time instead of a stick at a time (mergeForDisplay), a big building's
 * fixtures are drawn as one instanced block per kind per floor: each fixture
 * still its own size, colour and place, a handful of draw calls a floor.
 *
 * The floor you isolate, and any fixture you pick, draw in full detail
 * (PlacedObjectsLayer). Tapping a block picks that fixture.
 */
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { getCatalogItem, deviceMountHeightM } from '../../data/objectCatalog'
import type { PlacedObject } from '../../types'
import { blocksByLevel } from '../../services/fixtureBlocks'
import { bulkheadParts } from '../../services/bulkheadParts'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { useUISettingsStore } from '../../store/useUISettingsStore'

const BOX = new THREE.BoxGeometry(1, 1, 1)

function TypeBlocks({ objs, cx, cz, ceilingM, onPick }: {
  objs: PlacedObject[]
  cx: number
  cz: number
  ceilingM: number
  onPick: (id: string) => void
}) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const type = objs[0].type
  const item = getCatalogItem(type)
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3()
    const up = new THREE.Vector3(0, 1, 0)
    objs.forEach((o, i) => {
      const w = (item?.defaultW ?? 1) * o.scaleX
      const d = (item?.defaultD ?? 1) * o.scaleZ
      const h = (item?.defaultH ?? 1) * o.scaleY
      const y = deviceMountHeightM(o.type, ceilingM, h) ?? h / 2
      p.set(o.x - cx, y, o.z - cz)
      q.setFromAxisAngle(up, o.rotationY)
      s.set(w, h, d)
      mesh.setMatrixAt(i, m.compose(p, q, s))
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [objs, cx, cz, ceilingM, item])
  return (
    <instancedMesh
      ref={ref}
      args={[BOX, undefined, objs.length]}
      frustumCulled={false}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        if (e.instanceId === undefined) return
        e.stopPropagation()
        onPick(objs[e.instanceId].id)
      }}
    >
      <meshStandardMaterial color={item?.color ?? '#9ca3af'} roughness={0.6} metalness={0.05} />
    </instancedMesh>
  )
}

/**
 * A floor's bulkheads as ONE mesh: each one framed and boarded as it is built
 * (services/bulkheadParts), every piece merged with its own colour, so a
 * building's worth of bulkheads still costs one draw a floor. A grey block per
 * bulkhead read as a board hung off the ceiling (the promo filming, 21 Dec).
 * Tapping one picks the bulkhead nearest the tap.
 */
function BulkheadBlocks({ objs, cx, cz, ceilingM, onPick }: {
  objs: PlacedObject[]
  cx: number
  cz: number
  ceilingM: number
  onPick: (id: string) => void
}) {
  const item = getCatalogItem('bulkhead')
  const board = useUISettingsStore((s) => s.bulkheadBoardVisible)
  const built = useMemo(() => {
    const geos: THREE.BufferGeometry[] = []
    const centres: Array<{ id: string; x: number; z: number }> = []
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1)
    const up = new THREE.Vector3(0, 1, 0)
    const col = new THREE.Color()
    for (const o of objs) {
      const w = (item?.defaultW ?? 1) * o.scaleX
      const d = (item?.defaultD ?? 1) * o.scaleZ
      const h = (item?.defaultH ?? 1) * o.scaleY
      const y = deviceMountHeightM(o.type, ceilingM, h) ?? h / 2
      q.setFromAxisAngle(up, o.rotationY)
      p.set(o.x - cx, y, o.z - cz)
      m.compose(p, q, one)
      centres.push({ id: o.id, x: p.x, z: p.z })
      for (const part of bulkheadParts(w, d, h, { board })) {
        const g = new THREE.BoxGeometry(...part.size)
        g.translate(...part.pos)
        g.applyMatrix4(m)
        col.set(part.color)
        const n = g.getAttribute('position').count
        const c = new Float32Array(n * 3)
        for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b }
        g.setAttribute('color', new THREE.BufferAttribute(c, 3))
        geos.push(g)
      }
    }
    const merged = geos.length ? mergeGeometries(geos, false) : null
    for (const g of geos) g.dispose()
    return { merged, centres }
  }, [objs, cx, cz, ceilingM, item, board])
  useLayoutEffect(() => () => { built.merged?.dispose() }, [built])
  if (!built.merged) return null
  return (
    <mesh
      geometry={built.merged}
      castShadow
      receiveShadow
      userData={{ layer: 'ceiling', info: 'Bulkhead, 2×2 ladder framing, 5/8" drywall' }}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation()
        const at = e.object.worldToLocal(e.point.clone())
        let best: string | null = null, bestD = Infinity
        for (const c of built.centres) {
          const dd = Math.hypot(at.x - c.x, at.z - c.z)
          if (dd < bestD) { bestD = dd; best = c.id }
        }
        if (best) onPick(best)
      }}
    >
      <meshStandardMaterial vertexColors roughness={0.8} metalness={0.05} />
    </mesh>
  )
}

/**
 * One group a floor (so the explode lifts each floor's fixtures with its
 * walls), centred on that floor's fixtures, holding one instanced block a kind.
 */
export default function FixtureBlocks({ objs, storeyHeight, ceilingM, onPick }: {
  objs: readonly PlacedObject[]
  storeyHeight: number
  ceilingM: number
  onPick: (id: string) => void
}) {
  const floors = useMemo(() => blocksByLevel(objs), [objs])
  return (
    <>
      {floors.map((f) => (
        <group key={`fixture-blocks-${f.level}`} position={[f.cx, f.level * storeyHeight, f.cz]} userData={{ level: f.level }}>
          {f.types.map((list) => (list[0].type === 'bulkhead'
            ? <BulkheadBlocks key={`bulkhead-${list.length}`} objs={list} cx={f.cx} cz={f.cz} ceilingM={ceilingM} onPick={onPick} />
            : <TypeBlocks key={`${list[0].type}-${list.length}`} objs={list} cx={f.cx} cz={f.cz} ceilingM={ceilingM} onPick={onPick} />
          ))}
        </group>
      ))}
    </>
  )
}
