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
          {f.types.map((list) => (
            <TypeBlocks key={`${list[0].type}-${list.length}`} objs={list} cx={f.cx} cz={f.cz} ceilingM={ceilingM} onPick={onPick} />
          ))}
        </group>
      ))}
    </>
  )
}
