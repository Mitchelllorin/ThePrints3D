/**
 * One landing's piece of an elevator shaft (services/elevatorShaft): the block
 * walls and bond beam, the bars in the cells, the steel angles and rails, the
 * landing door, and at the ends of the stack the pit and car or the cap and
 * machine. Each part carries its own label so a tap names it.
 *
 * Plain boxes, no bevels, and the bars drawn as one instanced mesh: a shaft is
 * a few dozen parts a floor, and a building can have several.
 */
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { shaftParts, type ShaftLayer } from '../../services/elevatorShaft'

const BOX = new THREE.BoxGeometry(1, 1, 1)

export interface ElevatorShow { walls: boolean; steel: boolean; car: boolean }

export default function ElevatorShaftModel({ w, d, floorY, storeyM, bottom, top, show }: {
  w: number
  d: number
  /** Local y of this landing's floor. */
  floorY: number
  storeyM: number
  bottom: boolean
  top: boolean
  show: ElevatorShow
}) {
  const parts = useMemo(() => shaftParts({ w, d, storeyM, bottom, top }), [w, d, storeyM, bottom, top])
  const { walls, steel, car } = show
  const solid = useMemo(() => {
    const on: Record<ShaftLayer, boolean> = { walls, steel, car }
    return parts.filter((p) => !p.rebar && on[p.layer])
  }, [parts, walls, steel, car])
  const bars = useMemo(() => (steel ? parts.filter((p) => p.rebar) : []), [parts, steel])
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3()
    bars.forEach((b, i) => {
      p.set(b.pos[0], b.pos[1] + floorY, b.pos[2])
      s.set(...b.size)
      mesh.setMatrixAt(i, m.compose(p, q, s))
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [bars, floorY])
  return (
    <>
      {solid.map((p, i) => (
        <mesh key={i} geometry={BOX} position={[p.pos[0], p.pos[1] + floorY, p.pos[2]]} scale={p.size}
          castShadow receiveShadow userData={{ info: p.label }}>
          <meshStandardMaterial color={p.color} roughness={p.metal ? 0.4 : 0.9} metalness={p.metal ? 0.6 : 0.02} />
        </mesh>
      ))}
      {bars.length > 0 && (
        <instancedMesh key={bars.length} ref={ref} args={[BOX, undefined, bars.length]} frustumCulled={false} userData={{ info: '#5 rebar in grouted cells' }}>
          <meshStandardMaterial color={bars[0].color} roughness={0.6} metalness={0.3} />
        </instancedMesh>
      )}
    </>
  )
}
