/**
 * ScreenDot — a marker whose size is in SCREEN pixels, not metres.
 *
 * The calibration points, the start of a wall run and the wall-end grips were
 * spheres of a fixed size in the model (0.09 to 0.14 m). On a house that is a
 * dot. On a 90-unit, five-storey building fitted to one sheet you zoom right
 * in to tap the scale bar, and a 13 cm sphere then covers the very ticks you
 * are trying to tap: the dots read huge and the scale came out wrong.
 *
 * This one is re-sized every frame from the camera's distance, so it stays the
 * same size on screen at any zoom.
 */
import { useRef, type ComponentProps } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

const _v = new THREE.Vector3()

/** World size of one screen pixel at a point, for the current camera. */
export function worldPerPixelAt(camera: THREE.Camera, heightPx: number, at: THREE.Vector3): number {
  const cam = camera as THREE.PerspectiveCamera & THREE.OrthographicCamera
  if (cam.isPerspectiveCamera) {
    const d = camera.position.distanceTo(at)
    return (2 * d * Math.tan((cam.fov * Math.PI) / 360)) / Math.max(1, heightPx)
  }
  if (cam.isOrthographicCamera) return (cam.top - cam.bottom) / cam.zoom / Math.max(1, heightPx)
  return 0.01
}

type MeshProps = Omit<ComponentProps<'mesh'>, 'scale' | 'children'>

export default function ScreenDot({ radiusPx, color, ...mesh }: MeshProps & { radiusPx: number; color: string }) {
  const ref = useRef<THREE.Mesh>(null)
  useFrame(({ camera, size }) => {
    const m = ref.current
    if (!m) return
    m.getWorldPosition(_v)
    const s = radiusPx * worldPerPixelAt(camera, size.height, _v)
    if (Math.abs(m.scale.x - s) > s * 1e-3) m.scale.setScalar(s)
  })
  return (
    <mesh ref={ref} {...mesh}>
      <sphereGeometry args={[1, 18, 14]} />
      <meshBasicMaterial color={color} />
    </mesh>
  )
}
