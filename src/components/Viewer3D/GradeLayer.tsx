/**
 * The ground at grade, round a building with levels below it: a see-through
 * sheet with the building's outline cut out of it, the earth's cut faces down
 * to the bottom slab, a bold line where the walls meet the ground, and the word
 * Grade on its edge. See-through, because the parkade under it is part of the
 * model. It takes no taps. Layers → Ground at grade turns it off.
 *
 * services/gradeSurface works out the shape.
 */
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { Html, Line } from '@react-three/drei'
import { useAppStore } from '../../store/useAppStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { useSceneConfig } from '../../store/useSceneConfig'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { CEILING_TYPES } from '../../data/traceLayers'
import { FLOOR_ASSEMBLY_H } from '../../services/framingGeometry'
import { gradeSurface, rampCorners, GRADE_Y } from '../../services/gradeSurface'
import { getCatalogItem } from '../../data/objectCatalog'
import { rampProfile } from '../../services/rampCode'
import { lowestLevelOf } from '../../services/levels'
import { overlayPixelToWorld } from '../../services/wallFramingPlan'
import styles from './GradeLayer.module.css'

const GROUND = '#6f7a55'
const EARTH = '#6b5640'
/** An entry ramp's walls: cast concrete, as the foundation. */
const RAMP_WALL = '#a9a6a0'
const LINE = '#d9d4c3'

const noRaycast = () => null

export default function GradeLayer() {
  const visible = useUISettingsStore((s) => s.gradeVisible)
  const floorsAreas = useAppStore((s) => s.floorsAreas)
  const placedObjects = useAppStore((s) => s.placedObjects)
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const wizardInputs = useAppStore((s) => s.wizardInputs)
  const lowest = useAppStore((s) => lowestLevelOf(s))
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const storeyM = useSceneConfig(wizardInputs).wallHeightM + FLOOR_ASSEMBLY_H

  const ground = useMemo(() => {
    if (lowest >= 0) return null
    const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
    const toWorld = overlayPixelToWorld(overlay, drawing?.rasterWidth ?? 1400, drawing?.rasterHeight ?? 900)
    const a = toWorld(0, 0), b = toWorld(100, 0)
    const mPerPx = Math.hypot(b.x - a.x, b.z - a.z) / 100
    // The parkade's ramps below grade, with where each one's ends sit.
    const item = getCatalogItem('parkade-ramp')
    const ramps = placedObjects
      .filter((o) => o.type === 'parkade-ramp' && (o.level ?? 0) < 0 && o.pxX !== undefined && o.pxY !== undefined && mPerPx > 0)
      .map((o) => ({
        // Turned back by the sheet's own turn: the ramp's facing on the print.
        pxX: o.pxX!, pxY: o.pxY!, rotationY: o.rotationY - (overlay.rotationDeg * Math.PI) / 180,
        widthPx: (item?.defaultW ?? 6.1) * o.scaleX / mPerPx,
        runPx: (item?.defaultD ?? 20.1) * o.scaleZ / mPerPx,
        lowY: (o.level ?? 0) * storeyM, riseM: (item?.defaultH ?? 2.9) * o.scaleY,
        runM: (item?.defaultD ?? 20.1) * o.scaleZ,
      }))
    const g = gradeSurface(floorsAreas, mPerPx, (f) => !CEILING_TYPES.has(f.elementType), ramps)
    if (!g) return null
    const { x1, y1, x2, y2 } = g.outer
    const edge = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]].map(([x, y]) => toWorld(x, y))
    const hole = g.hole.map((p) => toWorld(p.x, p.y))

    const shape = new THREE.Shape(edge.map((p) => new THREE.Vector2(p.x, p.z)))
    shape.holes.push(new THREE.Path(hole.map((p) => new THREE.Vector2(p.x, p.z))))
    const top = new THREE.ShapeGeometry(shape)
    // Shape (x, y) lies down as world (x, z).
    top.rotateX(Math.PI / 2)

    // The cut faces of the earth, from grade down to the bottom slab.
    const depth = -lowest * storeyM + GRADE_Y
    const pos: number[] = []
    edge.forEach((p, i) => {
      const q = edge[(i + 1) % edge.length]
      pos.push(p.x, 0, p.z, q.x, 0, q.z, q.x, -depth, q.z, p.x, 0, p.z, q.x, -depth, q.z, p.x, -depth, p.z)
    })
    const sides = new THREE.BufferGeometry()
    sides.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))

    // Each entry ramp cut into the ground: a wall down each side, from grade
    // down to the ramp's surface, following its slopes (10%, then 12.5%) from
    // the top of the ramp to its low end by the gate.
    const wallPos: number[] = []
    for (const cut of g.cuts) {
      const [hl, hr, lr, ll] = rampCorners(cut).map((p) => toWorld(p.x, p.y))
      const top = cut.lowY + cut.riseM - GRADE_Y
      const prof = rampProfile(cut.runM, cut.riseM).map((q) => ({ t: cut.runM > 0 ? q.alongM / cut.runM : 0, y: Math.min(0, top - q.dropM) }))
      for (const [h, l] of [[hl, ll], [hr, lr]]) {
        const at = (t: number) => ({ x: h.x + (l.x - h.x) * t, z: h.z + (l.z - h.z) * t })
        for (let i = 1; i < prof.length; i++) {
          const a = at(prof[i - 1].t), b = at(prof[i].t)
          wallPos.push(a.x, 0, a.z, b.x, 0, b.z, b.x, prof[i].y, b.z, a.x, 0, a.z, b.x, prof[i].y, b.z, a.x, prof[i - 1].y, a.z)
        }
      }
    }
    const rampWalls = new THREE.BufferGeometry()
    rampWalls.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3))

    const loop = (pts: Array<{ x: number; z: number }>): Array<[number, number, number]> =>
      [...pts, pts[0]].map((p) => [p.x, 0.01, p.z])
    return { top, sides, rampWalls, edge: loop(edge), hole: loop(hole), tag: edge[3] }
  }, [floorsAreas, placedObjects, drawings, overlay, lowest, storeyM])

  useEffect(() => () => { ground?.top.dispose(); ground?.sides.dispose(); ground?.rampWalls.dispose() }, [ground])

  // A floor picked on its own is cut out of the building; the ground goes with
  // the rest, except on the ground floor, where it is what the floor stands at.
  if (!visible || !ground || traceMode || (isolatedFloor !== null && isolatedFloor !== 0)) return null
  return (
    <group name="grade" position={[0, GRADE_Y, 0]}>
      <mesh geometry={ground.top} raycast={noRaycast} renderOrder={2}>
        <meshBasicMaterial color={GROUND} transparent opacity={0.42} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={ground.sides} raycast={noRaycast} renderOrder={1}>
        <meshBasicMaterial color={EARTH} transparent opacity={0.2} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={ground.rampWalls} raycast={noRaycast} renderOrder={1}>
        <meshBasicMaterial color={RAMP_WALL} transparent opacity={0.55} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <Line points={ground.hole} color={LINE} lineWidth={3} raycast={noRaycast} />
      <Line points={ground.edge} color={LINE} lineWidth={1.5} raycast={noRaycast} />
      <Html position={[ground.tag.x, 0.05, ground.tag.z]} zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <span className={styles.tag}>Grade</span>
      </Html>
    </group>
  )
}
