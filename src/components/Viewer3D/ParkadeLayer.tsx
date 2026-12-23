/**
 * ParkadeLayer — what makes a parkade level read as a parkade: concrete
 * columns under the slab above, the stalls painted on the slab, and the ramp up
 * to the level above. The layout is services/parkadeLayout; this draws it.
 *
 * Only on a multi-family job: every slab below grade (P1 to P3) and, over a
 * concrete podium, the podium storey at grade, which is parking too. A house's
 * slab on grade never gets any.
 *
 * Drawn merged from the start (one mesh a material a level), the way a big
 * building is drawn since 1.0.67: a P1 under a 40 m bar is a hundred columns
 * and three hundred painted lines, and a phone draws each mesh on its own.
 */
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { useAppStore } from '../../store/useAppStore'
import { useConfigStore } from '../../store/useConfigStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { useSceneConfig } from '../../store/useSceneConfig'
import { FLOOR_ASSEMBLY_H, SLAB_T } from '../../services/framingGeometry'
import { explodeRuntime, FLOOR_SEP } from './explodeRuntime'
import { mergeForDisplay, disposeMerged } from '../../services/mergeForDisplay'
import { PARKADE, parkadeLevels, levelParkade, levelObstacles, type PlanFrame, type PlacedRamp } from '../../services/parkadeLayout'
import type { TracedLine } from '../../types'

const LINE_W = 0.1      // painted stall line, 4"
const LINE_T = 0.004    // just proud of the slab
const RAMP_T = 0.25     // ramp slab

interface LevelProps {
  level: number
  areas: TracedLine[]
  rise: number
  storeyHeight: number
  frame: PlanFrame
  walls: { x1: number; y1: number; x2: number; y2: number; thickness: number }[]
  keep: { pxX: number; pxY: number; r: number }[]
  /** Ramps placed on this level as objects: the level lays out none of its own. */
  ramps: PlacedRamp[]
  /** World centre of an area, and the print's turn on the ground. */
  centreOf: (area: TracedLine) => THREE.Vector3
  rotRad: number
}

function ParkadeLevel({ level, areas, rise, storeyHeight, frame, walls, keep, ramps, centreOf, rotRad }: LevelProps) {
  const ref = useRef<THREE.Group>(null)
  const baseY = level * storeyHeight

  const display = useMemo(() => {
    const root = new THREE.Group()
    const concrete = new THREE.MeshStandardMaterial({ color: new THREE.Color('#a9a6a0'), roughness: 0.9, metalness: 0 })
    const paint = new THREE.MeshStandardMaterial({ color: new THREE.Color('#f4f1e8'), roughness: 0.6, metalness: 0 })
    const rampMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#8f8b84'), roughness: 0.95, metalness: 0 })
    const colH = Math.max(0.5, storeyHeight - SLAB_T)
    const plans = levelParkade(areas, frame, { walls, keep, ramps }, rise, rotRad)
    areas.forEach((area, i) => {
      const plan = plans[i]
      const centre = centreOf(area)
      const box = new THREE.Group()
      box.position.set(centre.x, 0, centre.z)
      box.rotation.y = rotRad
      for (const c of plan.columns) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(PARKADE.column, colH, PARKADE.column), concrete)
        m.position.set(c.x, colH / 2, c.z)
        box.add(m)
      }
      for (const l of plan.stallLines) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(l.alongX ? l.len : LINE_W, LINE_T, l.alongX ? LINE_W : l.len), paint)
        m.position.set(l.x, LINE_T / 2, l.z)
        box.add(m)
      }
      if (plan.ramp) {
        const r = plan.ramp
        const width = r.alongX ? r.box.z2 - r.box.z1 : r.box.x2 - r.box.x1
        const across = r.alongX ? (r.box.z1 + r.box.z2) / 2 : (r.box.x1 + r.box.x2) / 2
        for (const p of r.pieces) {
          if (p.len <= 0) continue
          const dy = p.y1 - p.y0
          const slopeLen = Math.hypot(p.len, dy)
          const g = new THREE.BoxGeometry(slopeLen, RAMP_T, width)
          const m = new THREE.Mesh(g, rampMat)
          const mid = p.from + p.len / 2
          // Its top face on the climb: the slab hangs under the line.
          const angle = Math.atan2(dy, p.len)
          const yTop = (p.y0 + p.y1) / 2
          const off = (RAMP_T / 2) / Math.cos(angle)
          if (r.alongX) { m.position.set(mid, yTop - off, across); m.rotation.z = angle }
          else {
            // Tilted to climb along x, then turned so +x runs down +z.
            m.position.set(across, yTop - off, mid)
            m.rotation.order = 'YXZ'; m.rotation.y = -Math.PI / 2; m.rotation.z = angle
          }
          box.add(m)
        }
      }
      root.add(box)
    })
    const merged = mergeForDisplay(root, { info: level < 0 ? `Parkade P${-level}` : 'Parkade at grade', layer: 'structure' })
    merged.userData.level = level
    root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
    return { merged, mats: [concrete, paint, rampMat] }
  }, [areas, rise, storeyHeight, frame, walls, keep, ramps, centreOf, rotRad, level])

  useEffect(() => () => { disposeMerged(display.merged); display.mats.forEach((m) => m.dispose()) }, [display])

  // Lifts with its storey when the model is exploded, as the walls and floors do.
  useFrame(() => {
    if (!ref.current) return
    ref.current.position.y = baseY + level * explodeRuntime.eased * explodeRuntime.spread * FLOOR_SEP
  })

  return (
    <group ref={ref} position={[0, baseY, 0]}>
      <primitive object={display.merged} />
    </group>
  )
}

export default function ParkadeLayer() {
  const floorsAreas = useAppStore((s) => s.floorsAreas)
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const placedObjects = useAppStore((s) => s.placedObjects)
  const wizardInputs = useAppStore((s) => s.wizardInputs)
  const visibleLayers = useAppStore((s) => s.visibleLayers)
  const buildType = useConfigStore((s) => s.buildType)
  const mfPodium = useConfigStore((s) => s.mfPodium)
  const mfParkadeLevels = useConfigStore((s) => s.mfParkadeLevels)
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)
  const storeyHeight = useSceneConfig(wizardInputs).wallHeightM + FLOOR_ASSEMBLY_H

  const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
  const imageWidth = drawing?.rasterWidth ?? 1400
  const imageHeight = drawing?.rasterHeight ?? 900
  const [overlayW, overlayD] = overlay.scale
  const rotRad = THREE.MathUtils.degToRad(overlay.rotationDeg)

  const levels = useMemo(
    () => parkadeLevels(floorsAreas, { buildType, mfPodium, mfParkadeLevels }),
    [floorsAreas, buildType, mfPodium, mfParkadeLevels],
  )

  const frame: PlanFrame = useMemo(() => ({ imageWidth, imageHeight, overlayW, overlayD }), [imageWidth, imageHeight, overlayW, overlayD])
  const centreOf = useMemo(() => (area: TracedLine) => {
    const localX = (((area.x1 + area.x2) / 2 / imageWidth) - 0.5) * overlayW
    const localZ = (((area.y1 + area.y2) / 2 / imageHeight) - 0.5) * overlayD
    const v = new THREE.Vector3(localX, 0, localZ).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotRad)
    return new THREE.Vector3(overlay.position[0] + v.x, 0, overlay.position[1] + v.z)
  }, [imageWidth, imageHeight, overlayW, overlayD, rotRad, overlay.position])

  // Per level: the walls inside (stair cores; the cast walls round the level are
  // kept clear of anyway) and the spots to keep clear (doors, stairs, the lift).
  const perLevel = useMemo(() => {
    const walls = drawings.flatMap((d) => d.parsedWalls)
    const out = new Map<number, { walls: LevelProps['walls']; keep: LevelProps['keep']; ramps: LevelProps['ramps'] }>()
    for (const lv of levels.keys()) out.set(lv, levelObstacles(lv, walls, placedObjects))
    return out
  }, [drawings, placedObjects, levels])

  if (!visibleLayers.has('floors') || levels.size === 0) return null
  const lowest = Math.min(...levels.keys())
  return (
    <group name="parkade">
      {[...levels.entries()].map(([lv, areas]) => {
        if (isolatedFloor !== null && lv !== isolatedFloor) return null
        const pl = perLevel.get(lv)!
        return (
          <ParkadeLevel
            key={lv}
            level={lv}
            areas={areas}
            // Every level below grade climbs to the one over it; grade is the top.
            rise={lv < 0 && lv >= lowest ? storeyHeight : 0}
            storeyHeight={storeyHeight}
            frame={frame}
            centreOf={centreOf}
            walls={pl.walls}
            keep={pl.keep}
            ramps={pl.ramps}
            rotRad={rotRad}
          />
        )
      })}
    </group>
  )
}
