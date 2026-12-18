/**
 * CeilingLayer — renders floor areas typed as "Ceiling joists" as a ceiling:
 * joists + a gypsum board, seated at the wall top of the area's storey.
 *
 * Ceilings are pulled with the same rectangle flow as floors (they're a floor
 * "type"), but they sit at wall-top height with the joist bottoms on the plate.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useExplodeChildren } from './explodeRuntime'
import { useCeilingOff } from './useViewedFloor'
import { useAppStore } from '../../store/useAppStore'
import { useNameplateSource } from './nameplateRegistry'
import { useSceneConfig } from '../../store/useSceneConfig'
import { useConfigStore } from '../../store/useConfigStore'
import { isSteelJob } from '../../services/suspendedCeiling'
import { buildCeiling, FLOOR_ASSEMBLY_H } from '../../services/framingGeometry'
import { ceilingMember } from '../../data/ceilingMembers'
import { CEILING_TYPES, ocToM } from '../../data/traceLayers'
import type { PlacedObject, TracedLine } from '../../types'
import { VERTICAL_CIRCULATION } from '../../data/objectCatalog'
import { circulationHolesIn } from '../../services/circulationHoles'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { applyMemberColours, ownedMaterial } from '../../services/memberColours'

function disposeGroup(group: THREE.Group) {
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose()
      const m = ownedMaterial(o)
      if (Array.isArray(m)) m.forEach((x) => x.dispose()); else m?.dispose()
    }
  })
}

const NONE: readonly PlacedObject[] = []

interface CeilingMeshProps {
  area: TracedLine
  pixelToWorld: (px: number, py: number) => THREE.Vector3
  imageWidth: number; imageHeight: number; overlayW: number; overlayD: number; rotRad: number
  storeyHeight: number
  wallHeight: number
  boardT: number
  /** Stairs and lifts that pass up through this ceiling. */
  circulation: readonly PlacedObject[]
}

function CeilingMesh({ area, pixelToWorld, imageWidth, imageHeight, overlayW, overlayD, rotRad, storeyHeight, wallHeight, boardT, circulation }: CeilingMeshProps) {
  const lenX = (Math.abs(area.x2 - area.x1) / imageWidth) * overlayW
  const lenZ = (Math.abs(area.y2 - area.y1) / imageHeight) * overlayD
  const centre = pixelToWorld((area.x1 + area.x2) / 2, (area.y1 + area.y2) / 2)
  // The member the ceiling was put on with; a hand-pulled one from before
  // members existed carries none and is the 2x8 it always was.
  const member = ceilingMember(area.elementType === 'Ceiling board' ? (area.material || 'board') : area.material)
  const depth = member.depth
  const channels = useConfigStore((s) => s.buildType) === 'residential-multi'
  // The stairwell and the lift shaft are open through the ceiling the same as
  // through the deck above it: the opening is the one the deck cuts.
  const cx = centre.x, cz = centre.z
  const holes = useMemo(
    () => circulationHolesIn(circulation, { centre: { x: cx, z: cz }, lenX, lenZ, rotRad }),
    [circulation, cx, cz, lenX, lenZ, rotRad],
  )
  const ceiling = useMemo(() => {
    const c = buildCeiling({
      lenX, lenZ, ocM: ocToM(area.size), boardT,
      joist: { width: member.width, depth: member.depth, color: member.color, info: `Ceiling joist · ${member.short}` },
      // Between suites, under the floor above (not on trusses), the board
      // hangs on resilient channel at 16".
      ...(channels && member.key === 'board' ? { channels: { ocM: 0.406 } } : {}),
      holes,
    })
    c.userData.level = area.level ?? 0  // so the shared explode lifts it floor-by-floor
    return c
  }, [lenX, lenZ, area.size, area.level, member, boardT, channels, holes])
  // Its plate floats beside it with every other plate. Picking a floor area
  // opens the SUBFLOOR's plate; the ceiling above it stays at the dial.
  useNameplateSource(`ceiling:${area.id ?? area.level ?? 0}`, lenX < 0.1 || lenZ < 0.1 ? null : {
    object: ceiling,
    title: member.kind === 'board' ? 'Ceiling board' : `Ceiling · ${member.short}`,
    figure: null,
    fields: null,
    selected: false,
    warning: false,
  })
  useEffect(() => () => disposeGroup(ceiling), [ceiling])
  // The ceiling joists take their colour with the rest of the framing.
  const memberColours = useUISettingsStore((s) => s.memberColours)
  useLayoutEffect(() => { applyMemberColours(ceiling, memberColours) }, [ceiling, memberColours])
  if (lenX < 0.1 || lenZ < 0.1) return null
  // Joist bottoms rest on this storey's wall top plate.
  const wallTop = (area.level ?? 0) * storeyHeight + wallHeight
  const y = wallTop + depth / 2
  return (
    <>
      <primitive object={ceiling} position={[centre.x, y, centre.z]} rotation={[0, rotRad, 0]} />
    </>
  )
}

export default function CeilingLayer() {
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const floorsAreas = useAppStore((s) => s.floorsAreas)
  const visibleLayers = useAppStore((s) => s.visibleLayers)
  const ceilingOff = useCeilingOff()
  const wizardInputs = useAppStore((s) => s.wizardInputs)
  const placedObjects = useAppStore((s) => s.placedObjects)
  const framingMaterial = useConfigStore((s) => s.framingMaterial)
  const boardT = useConfigStore((s) => s.ceilingBoard) === '5/8' ? 0.0159 : 0.0127

  const groupRef = useRef<THREE.Group>(null)
  useExplodeChildren(groupRef, 'framing')

  const wallHeight = useSceneConfig(wizardInputs).wallHeightM
  const storeyHeight = wallHeight + FLOOR_ASSEMBLY_H

  const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
  const imageWidth = drawing?.rasterWidth ?? 1400
  const imageHeight = drawing?.rasterHeight ?? 900
  const [overlayW, overlayD] = overlay.scale
  const rotRad = THREE.MathUtils.degToRad(overlay.rotationDeg)

  const pixelToWorld = useMemo(() => (px: number, py: number): THREE.Vector3 => {
    const localX = ((px / imageWidth) - 0.5) * overlayW
    const localZ = ((py / imageHeight) - 0.5) * overlayD
    const v = new THREE.Vector3(localX, 0, localZ)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), rotRad)
    return new THREE.Vector3(overlay.position[0] + v.x, 0, overlay.position[1] + v.z)
  }, [imageWidth, imageHeight, overlayW, overlayD, rotRad, overlay.position])

  // A STEEL JOB HANGS ITS CEILINGS (RoomCeilingLayer: wire, carrying channel,
  // hat track). Wood joists laid by Frame it would be a second ceiling.
  const steel = framingMaterial === 'steel' || isSteelJob(drawing?.parsedWalls ?? [])
  const ceilings = useMemo(
    () => floorsAreas.filter((a) => CEILING_TYPES.has(a.elementType) && !(steel && a.id.startsWith('auto-'))),
    [floorsAreas, steel],
  )
  // A stair climbs through the ceiling of the storey it starts on; a lift
  // shaft runs through every ceiling.
  const circByLevel = useMemo(() => {
    const levels = [...new Set(ceilings.map((a) => a.level ?? 0))]
    const m = new Map<number, PlacedObject[]>(levels.map((l) => [l, []]))
    for (const o of placedObjects) {
      if (!VERTICAL_CIRCULATION.has(o.type)) continue
      for (const l of levels) if (o.type !== 'stairs' || (o.level ?? 0) === l) m.get(l)!.push(o)
    }
    return m
  }, [placedObjects, ceilings])
  // A floor is picked: the ceiling is off so you see the rooms. A hung ceiling
  // sits 3" down, under the section cut, so the cut alone left it on.
  if (ceilingOff || !visibleLayers.has('floors') || ceilings.length === 0) return null

  return (
    <group name="ceilings" ref={groupRef}>
      {ceilings.map((area) => (
        <CeilingMesh
          key={area.id}
          area={area}
          pixelToWorld={pixelToWorld}
          imageWidth={imageWidth}
          imageHeight={imageHeight}
          overlayW={overlayW}
          overlayD={overlayD}
          rotRad={rotRad}
          storeyHeight={storeyHeight}
          wallHeight={wallHeight}
          boardT={boardT}
          circulation={circByLevel.get(area.level ?? 0) ?? NONE}
        />
      ))}
    </group>
  )
}
