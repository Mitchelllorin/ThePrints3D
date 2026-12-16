/**
 * FoundationWaterproofingLayer — the membrane, drainage board and perimeter
 * drain on the outside of a parkade's walls below grade. The pieces are built
 * in services/foundationWaterproofing; which walls and which face come from
 * the same perimeter and outward tests the envelope uses (services/wallFacing),
 * so the waterproofing lands on the face the soil sits against.
 *
 * Its own switch in Finishes (Foundation waterproofing), on by default, and not
 * held back with the finishes: it goes on before the backfill, long before any
 * cladding. Hidden while tracing.
 */
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useAppStore } from '../../store/useAppStore'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { useSceneConfig } from '../../store/useSceneConfig'
import { modelWalls } from '../../services/modelWalls'
import { FLOOR_ASSEMBLY_H } from '../../services/framingGeometry'
import { renderWallThicknessM, wallHeightM } from '../../services/constructionCode'
import { outwardTest, perimeterTest } from '../../services/wallFacing'
import { buildFoundationWaterproofing, disposeGroup } from '../../services/foundationWaterproofing'
import { useExplodeChildren } from './explodeRuntime'
import { XRAY_OPACITY } from './editHelpers'
import type { ParsedWall } from '../../types'

interface WallWpProps {
  wall: ParsedWall
  pixelToWorld: (px: number, py: number) => THREE.Vector3
  height: number
  baseY: number
  outward: 1 | -1
  drain: boolean
  opacity: number
}

function WallWaterproofing({ wall, pixelToWorld, height, baseY, outward, drain, opacity }: WallWpProps) {
  const p1 = pixelToWorld(wall.x1, wall.y1)
  const p2 = pixelToWorld(wall.x2, wall.y2)
  const length = Math.hypot(p2.x - p1.x, p2.z - p1.z)
  const angle = Math.atan2(p2.z - p1.z, p2.x - p1.x)
  const thickness = renderWallThicknessM(wall)
  const group = useMemo(() => {
    const g = buildFoundationWaterproofing({ length, height, thickness, outward, drain, opacity })
    g.userData.level = wall.level ?? 0
    return g
  }, [length, height, thickness, outward, drain, opacity, wall.level])
  useEffect(() => () => disposeGroup(group), [group])
  if (length < 0.05) return null
  return <primitive object={group} position={[(p1.x + p2.x) / 2, baseY, (p1.z + p2.z) / 2]} rotation={[0, -angle, 0]} />
}

export default function FoundationWaterproofingLayer() {
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const wizardInputs = useAppStore((s) => s.wizardInputs)
  const on = useUISettingsStore((s) => s.foundationWaterproofingVisible)
  const traceOwnWalls = useUISettingsStore((s) => s.traceOwnWalls)
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)
  const ghostedLevels = useFloorplanLocalStore((s) => s.ghostedLevels)
  const groupRef = useRef<THREE.Group>(null)
  useExplodeChildren(groupRef, 'walls')

  const wallHeight = useSceneConfig(wizardInputs).wallHeightM
  const storeyHeight = wallHeight + FLOOR_ASSEMBLY_H

  const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
  const imageWidth = drawing?.rasterWidth ?? 1400
  const imageHeight = drawing?.rasterHeight ?? 900
  const [overlayW, overlayD] = overlay.scale
  const rotRad = THREE.MathUtils.degToRad(overlay.rotationDeg)
  const pixelToWorld = useMemo(() => (px: number, py: number): THREE.Vector3 => {
    const v = new THREE.Vector3(((px / imageWidth) - 0.5) * overlayW, 0, ((py / imageHeight) - 0.5) * overlayD)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), rotRad)
    return new THREE.Vector3(overlay.position[0] + v.x, 0, overlay.position[1] + v.z)
  }, [imageWidth, imageHeight, overlayW, overlayD, rotRad, overlay.position])

  // The outside walls of every level below grade, each with its outward face.
  const walls = useMemo(() => {
    const below = modelWalls(drawings, { tracedOnly: traceOwnWalls }).map((m) => m.wall).filter((w) => (w.level ?? 0) < 0)
    const byLevel = new Map<number, ParsedWall[]>()
    for (const w of below) byLevel.set(w.level ?? 0, [...(byLevel.get(w.level ?? 0) ?? []), w])
    const out: { wall: ParsedWall; outward: 1 | -1 }[] = []
    for (const list of byLevel.values()) {
      const onEdge = perimeterTest(list)
      const outward = outwardTest(list)
      for (const w of list) if (onEdge(w)) out.push({ wall: w, outward: outward(w) })
    }
    return out
  }, [drawings, traceOwnWalls])

  if (!on || traceMode || walls.length === 0) return null
  const lowest = Math.min(...walls.map((x) => x.wall.level ?? 0))
  return (
    <group name="foundation-waterproofing" ref={groupRef}>
      {walls.map(({ wall, outward }, i) => {
        const level = wall.level ?? 0
        const opacity = isolatedFloor !== null && level !== isolatedFloor ? 0
          : wall.transparent ? XRAY_OPACITY
          : ghostedLevels.includes(level) ? 0.15
          : 1
        if (opacity === 0) return null
        // Up the wall and over the floor above it, so the membrane meets the one
        // on the level above, and on the top level reaches the slab at grade.
        const height = wallHeightM(wall, wallHeight, storeyHeight) + FLOOR_ASSEMBLY_H
        return (
          <WallWaterproofing
            key={`wp-${level}-${i}`}
            wall={wall}
            pixelToWorld={pixelToWorld}
            height={height}
            baseY={level * storeyHeight}
            outward={outward}
            drain={level === lowest}
            opacity={opacity}
          />
        )
      })}
    </group>
  )
}
