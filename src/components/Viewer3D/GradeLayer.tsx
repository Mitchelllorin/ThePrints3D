/**
 * GradeLayer — the finished ground round a building with a parkade under it,
 * so the parkade reads as below grade (Mitchell, 15 Dec 2026). A soil-coloured
 * sheet at grade, cut back to the building, and a dark line where the ground
 * meets the walls. See-through, so the parkade under it still shows from the
 * side. Only when something stands below level 0, and not while one floor is
 * cut out on its own. The outline is services/gradeLine.
 */
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { Line } from '@react-three/drei'
import { useAppStore } from '../../store/useAppStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { lowestLevelOf } from '../../services/levels'
import { overlayPixelToWorld } from '../../services/wallFramingPlan'
import { gradeFootprint } from '../../services/gradeLine'

const SOIL = '#7d6b55'
const SOIL_OPACITY = 0.45
const GRADE_LINE = '#3a3127'
/** How far the ground runs out past the building, metres. */
const REACH_M = 10

const noRaycast = () => null

export default function GradeLayer({ y }: { y: number }) {
  const lowest = useAppStore((s) => lowestLevelOf(s))
  const drawings = useAppStore((s) => s.drawings)
  const floorsAreas = useAppStore((s) => s.floorsAreas)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)

  const corners = useMemo(() => {
    if (lowest >= 0) return null
    const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
    const toWorld = overlayPixelToWorld(overlay, drawing?.rasterWidth ?? 1400, drawing?.rasterHeight ?? 900)
    const lines = [...drawings.flatMap((d) => d.parsedWalls), ...floorsAreas]
    return gradeFootprint(lines, toWorld)
  }, [lowest, drawings, floorsAreas, overlay])

  const geometry = useMemo(() => {
    if (!corners) return null
    const xs = corners.map((p) => p.x), zs = corners.map((p) => p.z)
    const [x0, x1] = [Math.min(...xs) - REACH_M, Math.max(...xs) + REACH_M]
    const [z0, z1] = [Math.min(...zs) - REACH_M, Math.max(...zs) + REACH_M]
    // Drawn in x/y and laid flat: a turn of -90° about x sends shape y to -z.
    const ground = new THREE.Shape([
      new THREE.Vector2(x0, -z0), new THREE.Vector2(x1, -z0), new THREE.Vector2(x1, -z1), new THREE.Vector2(x0, -z1),
    ])
    ground.holes.push(new THREE.Path(corners.map((p) => new THREE.Vector2(p.x, -p.z))))
    const g = new THREE.ShapeGeometry(ground)
    g.rotateX(-Math.PI / 2)
    return g
  }, [corners])
  useEffect(() => () => geometry?.dispose(), [geometry])

  if (!corners || !geometry || isolatedFloor !== null) return null
  const loop = [...corners, corners[0]].map((p) => [p.x, y + 0.005, p.z] as [number, number, number])
  return (
    <group name="grade">
      <mesh geometry={geometry} position={[0, y, 0]} raycast={noRaycast} renderOrder={1}>
        <meshStandardMaterial color={SOIL} transparent opacity={SOIL_OPACITY} depthWrite={false} side={THREE.DoubleSide} roughness={1} metalness={0} />
      </mesh>
      <Line points={loop} color={GRADE_LINE} lineWidth={2} raycast={noRaycast} />
    </group>
  )
}
