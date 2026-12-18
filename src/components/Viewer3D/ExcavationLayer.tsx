/**
 * The dig a house stands in: the banks of earth cut down to the bottom, the
 * ground at grade round it, the footings and foundation walls in it, and the
 * drain tile in its crushed stone beside the footings. Backfilled, the banks
 * go and the ground comes back to the walls, see-through so what it buries
 * still reads.
 *
 * Only on a house job whose excavation is picked (Describe it, or Build →
 * Excavation): services/excavation works out every size and where it came
 * from; this draws it, one mesh a material, and takes no taps. Layers →
 * Ground at grade turns it off with the rest of the ground.
 */
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { Html } from '@react-three/drei'
import { useAppStore } from '../../store/useAppStore'
import { useConfigStore } from '../../store/useConfigStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { CEILING_TYPES } from '../../data/traceLayers'
import { FLOOR_ASSEMBLY_H } from '../../services/framingGeometry'
import { lowestLevelOf } from '../../services/levels'
import { overlayPixelToWorld } from '../../services/wallFramingPlan'
import { formatMeasureMm } from '../../services/unitConverter'
import { excavationScene, type ExcavationScene } from '../../services/excavationScene'
import styles from './GradeLayer.module.css'

const COLOR = {
  ground: '#6f7a55',
  bank: '#6b5640',
  bottom: '#5a4734',
  concrete: '#a9a6a0',
  stone: '#9b978f',
  drain: '#2f2f2f',
  shoring: '#8a6a3f',
  slab: '#bdb9b0',
} as const

const noRaycast = () => null

type ToWorld = (planX: number, planZ: number) => { x: number; z: number }

/** Every block of one material in one geometry. */
function blocksGeometry(blocks: ExcavationScene['concrete'], toWorld: ToWorld): THREE.BufferGeometry {
  const pos: number[] = []
  for (const b of blocks) {
    const c = [toWorld(b.x1, b.z1), toWorld(b.x2, b.z1), toWorld(b.x2, b.z2), toWorld(b.x1, b.z2)]
    const lo = c.map((p) => [p.x, b.y1, p.z]), hi = c.map((p) => [p.x, b.y2, p.z])
    const quad = (a: number[], b2: number[], c2: number[], d: number[]) => pos.push(...a, ...b2, ...c2, ...a, ...c2, ...d)
    quad(hi[0], hi[1], hi[2], hi[3]); quad(lo[3], lo[2], lo[1], lo[0])
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(lo[i], lo[j], hi[j], hi[i]) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}

/** Quads (four plan points with their heights) in one geometry. */
function quadsGeometry(quads: ExcavationScene['banks'], toWorld: ToWorld): THREE.BufferGeometry {
  const pos: number[] = []
  for (const q of quads) {
    const p = q.map((v) => { const w = toWorld(v.x, v.z); return [w.x, v.y, w.z] })
    pos.push(...p[0], ...p[1], ...p[2], ...p[0], ...p[2], ...p[3])
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}

/** The drain runs as tubes. */
function pipesGeometry(pipes: ExcavationScene['drains'], toWorld: ToWorld): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  for (const p of pipes) {
    const a = toWorld(p.ax, p.az), b = toWorld(p.bx, p.bz)
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    if (len < 0.01) continue
    const g = new THREE.CylinderGeometry(p.r, p.r, len, 10, 1, true)
    g.rotateZ(Math.PI / 2)
    g.rotateY(-Math.atan2(b.z - a.z, b.x - a.x))
    g.translate((a.x + b.x) / 2, p.y, (a.z + b.z) / 2)
    parts.push(g.toNonIndexed())
    g.dispose()
  }
  const pos: number[] = []
  for (const g of parts) { pos.push(...(g.getAttribute('position').array as Float32Array)); g.dispose() }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  out.computeVertexNormals()
  return out
}

export default function ExcavationLayer() {
  const dig = useConfigStore((s) => s.houseDig)
  const sides = useConfigStore((s) => s.digSides)
  const stage = useConfigStore((s) => s.digStage)
  const multi = useConfigStore((s) => s.buildType === 'residential-multi')
  const activeUnit = useConfigStore((s) => s.activeUnit)
  const lengthFormat = useConfigStore((s) => s.lengthFormat)
  const visible = useUISettingsStore((s) => s.gradeVisible)
  const floorsAreas = useAppStore((s) => s.floorsAreas)
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const lowest = useAppStore((s) => lowestLevelOf(s))
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)

  const built = useMemo(() => {
    // A building with levels below grade has its own ground (GradeLayer).
    if (dig === 'none' || multi || lowest < 0) return null
    const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
    const toPx = overlayPixelToWorld(overlay, drawing?.rasterWidth ?? 1400, drawing?.rasterHeight ?? 900)
    const a = toPx(0, 0), b = toPx(100, 0)
    const mPerPx = Math.hypot(b.x - a.x, b.z - a.z) / 100
    if (!(mPerPx > 0)) return null
    const scene = excavationScene(floorsAreas, mPerPx, {
      dig, sides, stage, floorDepthM: FLOOR_ASSEMBLY_H,
      isFloor: (f) => !CEILING_TYPES.has(f.elementType ?? ''),
    })
    if (!scene) return null
    const toWorld: ToWorld = (x, z) => toPx(x / mPerPx, z / mPerPx)
    const tag = toWorld(scene.tag.x, scene.tag.z)
    return {
      scene,
      tag: new THREE.Vector3(tag.x, scene.tag.y, tag.z),
      ground: quadsGeometry(scene.ground, toWorld),
      banks: quadsGeometry(scene.banks, toWorld),
      bottoms: quadsGeometry(scene.bottoms, toWorld),
      concrete: blocksGeometry(scene.concrete, toWorld),
      slab: blocksGeometry(scene.slabs, toWorld),
      stone: blocksGeometry(scene.stone, toWorld),
      shoring: blocksGeometry(scene.shoring, toWorld),
      drains: pipesGeometry(scene.drains, toWorld),
    }
  }, [dig, sides, stage, multi, lowest, floorsAreas, drawings, overlay])

  useEffect(() => () => {
    if (!built) return
    for (const g of [built.ground, built.banks, built.bottoms, built.concrete, built.slab, built.stone, built.shoring, built.drains]) g.dispose()
  }, [built])

  // A floor picked on its own is cut out of the building; the dig stays with
  // the ground floor, which stands on it.
  if (!visible || !built || traceMode || (isolatedFloor !== null && isolatedFloor !== 0)) return null
  const open = stage === 'open'
  const depth = formatMeasureMm(built.scene.depthM * 1000, activeUnit, lengthFormat)
  return (
    <group name="excavation">
      <mesh geometry={built.ground} raycast={noRaycast} renderOrder={2}>
        <meshBasicMaterial color={COLOR.ground} transparent opacity={open ? 0.55 : 0.5} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={built.bottoms} raycast={noRaycast}>
        <meshStandardMaterial color={COLOR.bottom} roughness={1} metalness={0} side={THREE.DoubleSide} />
      </mesh>
      {open && (
        <>
          <mesh geometry={built.banks} raycast={noRaycast}>
            <meshStandardMaterial color={COLOR.bank} roughness={1} metalness={0} side={THREE.DoubleSide} />
          </mesh>
          <mesh geometry={built.shoring} raycast={noRaycast}>
            <meshStandardMaterial color={COLOR.shoring} roughness={0.85} metalness={0} />
          </mesh>
        </>
      )}
      <mesh geometry={built.concrete} raycast={noRaycast}>
        <meshStandardMaterial color={COLOR.concrete} roughness={0.9} metalness={0} />
      </mesh>
      <mesh geometry={built.slab} raycast={noRaycast}>
        <meshStandardMaterial color={COLOR.slab} roughness={0.9} metalness={0} />
      </mesh>
      <mesh geometry={built.stone} raycast={noRaycast}>
        <meshStandardMaterial color={COLOR.stone} roughness={1} metalness={0} />
      </mesh>
      <mesh geometry={built.drains} raycast={noRaycast}>
        <meshStandardMaterial color={COLOR.drain} roughness={0.6} metalness={0} side={THREE.DoubleSide} />
      </mesh>
      <Html position={built.tag} zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <span className={styles.tag}>{open ? `Excavation ${depth} deep` : 'Grade'}</span>
      </Html>
    </group>
  )
}
