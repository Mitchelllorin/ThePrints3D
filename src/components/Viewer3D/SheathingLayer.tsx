/**
 * SheathingLayer — wraps the EXTERIOR face of the perimeter walls in OSB/plywood
 * sheathing: the skin nailed to the studs after the walls are stood, before any
 * cladding. Toggleable (Settings → "Sheathe exterior"), mirrors DrywallLayer's
 * overlay transform so it sits on the walls whether or not the model is built.
 *
 * Only exterior walls are sheathed. A wall counts as exterior when it runs along
 * the building footprint's outer edge (its endpoints sit on the bounding-box
 * perimeter) — the "sheathe the outside" intuition. The sheet is offset onto the
 * wall's outward face (the side facing away from the building centre). Openings
 * (doors/windows) are cut so they read through the skin.
 */
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useAppStore } from '../../store/useAppStore'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { deriveWorkspaceSceneConfig } from '../../services/workspaceScene'
import { buildWallSheathing, FLOOR_ASSEMBLY_H, type WallOpening } from '../../services/framingGeometry'
import { useExplodeChildren } from './explodeRuntime'
import { getCatalogItem } from '../../data/objectCatalog'
import { exteriorWallIndices } from '../../services/autoBuildAreas'
import type { ParsedWall, PlacedObject } from '../../types'

const MIN_THICKNESS = 0.1
const DEFAULT_THICKNESS_MM = 140

interface SheathedWall {
  wall: ParsedWall
  scaleMmPerPx: number | null
  /** Outward unit normal in world XZ (points away from the building centre). */
  nx: number
  nz: number
  openings: WallOpening[]
}

interface WallSheetProps {
  sw: SheathedWall
  pixelToWorld: (px: number, py: number) => THREE.Vector3
  wallHeight: number
  storeyHeight: number
}

function WallSheet({ sw, pixelToWorld, wallHeight, storeyHeight }: WallSheetProps) {
  const { wall } = sw
  const p1 = pixelToWorld(wall.x1, wall.y1)
  const p2 = pixelToWorld(wall.x2, wall.y2)
  const dx = p2.x - p1.x
  const dz = p2.z - p1.z
  const length = Math.hypot(dx, dz)
  const angle = Math.atan2(dz, dx)
  const mmPerPx = sw.scaleMmPerPx ?? DEFAULT_THICKNESS_MM / (wall.thickness || 8)
  const thicknessM = Math.max(MIN_THICKNESS, ((wall.thickness || 8) * mmPerPx) / 1000)
  const offset = thicknessM / 2 + 0.006 // sit just proud of the stud face

  const group = useMemo(() => buildWallSheathing({ length, height: wallHeight, openings: sw.openings, opacity: 1 }), [length, wallHeight, sw.openings])
  useEffect(() => () => {
    group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() } })
  }, [group])
  if (length < 0.05) return null

  const cx = (p1.x + p2.x) / 2 + sw.nx * offset
  const cz = (p1.z + p2.z) / 2 + sw.nz * offset
  const baseY = (wall.level ?? 0) * storeyHeight
  return <primitive object={group} position={[cx, baseY, cz]} rotation={[0, -angle, 0]} />
}

export default function SheathingLayer() {
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const placedObjects = useAppStore((s) => s.placedObjects)
  const wizardInputs = useAppStore((s) => s.wizardInputs)
  const visible = useUISettingsStore((s) => s.sheathingVisible)

  const groupRef = useRef<THREE.Group>(null)
  useExplodeChildren(groupRef, 'walls')

  const wallHeight = useMemo(() => deriveWorkspaceSceneConfig(wizardInputs).wallHeightM, [wizardInputs])
  const storeyHeight = wallHeight + FLOOR_ASSEMBLY_H

  const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
  const imageWidth = drawing?.rasterWidth ?? 1400
  const imageHeight = drawing?.rasterHeight ?? 900
  const [overlayW, overlayD] = overlay.scale
  const rotRad = THREE.MathUtils.degToRad(overlay.rotationDeg)

  const pixelToWorld = useMemo(() => (px: number, py: number): THREE.Vector3 => {
    const localX = ((px / imageWidth) - 0.5) * overlayW
    const localZ = ((py / imageHeight) - 0.5) * overlayD
    const v = new THREE.Vector3(localX, 0, localZ).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotRad)
    return new THREE.Vector3(overlay.position[0] + v.x, 0, overlay.position[1] + v.z)
  }, [imageWidth, imageHeight, overlayW, overlayD, rotRad, overlay.position])

  // Sheathe the walls the model is actually built from. Prefer user-traced walls
  // if any exist (they supersede the auto lines); else the detected walls — so a
  // preset built via "find the rest" still gets sheathed.
  const allWalls = useMemo(() => {
    const out: Array<{ wall: ParsedWall; scaleMmPerPx: number | null }> = []
    for (const d of drawings) for (const w of d.parsedWalls) out.push({ wall: w, scaleMmPerPx: d.scaleMmPerPx })
    const userOnly = out.filter((x) => x.wall.source === 'user')
    return userOnly.length > 0 ? userOnly : out
  }, [drawings])

  const sheathed = useMemo<SheathedWall[]>(() => {
    if (allWalls.length === 0) return []
    const walls = allWalls.map((x) => x.wall)
    const extIdx = exteriorWallIndices(walls)
    if (extIdx.length === 0) return []
    // Building centre in pixel space (bbox centre) → converted to world for the
    // outward-normal orientation.
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const w of walls) {
      minX = Math.min(minX, w.x1, w.x2); maxX = Math.max(maxX, w.x1, w.x2)
      minY = Math.min(minY, w.y1, w.y2); maxY = Math.max(maxY, w.y1, w.y2)
    }
    const wc = pixelToWorld((minX + maxX) / 2, (minY + maxY) / 2)

    const result: SheathedWall[] = []
    for (const i of extIdx) {
      const { wall: w, scaleMmPerPx } = allWalls[i]
      // Outward normal in WORLD: perpendicular to the wall, oriented away from
      // the building centre. Computed in world so overlay rotation is respected.
      const p1 = pixelToWorld(w.x1, w.y1), p2 = pixelToWorld(w.x2, w.y2)
      const dx = p2.x - p1.x, dz = p2.z - p1.z
      let nx = -dz, nz = dx // perpendicular
      const nlen = Math.hypot(nx, nz) || 1
      nx /= nlen; nz /= nlen
      const midX = (p1.x + p2.x) / 2, midZ = (p1.z + p2.z) / 2
      if ((midX - wc.x) * nx + (midZ - wc.z) * nz < 0) { nx = -nx; nz = -nz } // face outward
      result.push({ wall: w, scaleMmPerPx, nx, nz, openings: [] })
    }
    return result
  }, [allWalls, pixelToWorld])

  // Assign placed doors/windows to their nearest sheathed wall (pixel space) so
  // the skin is cut around them — same nearest-wall logic the framing uses.
  const withOpenings = useMemo<SheathedWall[]>(() => {
    if (sheathed.length === 0) return sheathed
    const per = sheathed.map((sw) => ({ ...sw, openings: [] as WallOpening[] }))
    const doors = placedObjects.filter(
      (o: PlacedObject) => (o.type === 'door' || o.type === 'window') && o.pxX != null && o.pxY != null,
    )
    for (const o of doors) {
      const px = o.pxX as number, py = o.pxY as number
      let best = -1, bestPerp = Infinity, bestT = 0
      per.forEach((sw, i) => {
        const w = sw.wall
        const ddx = w.x2 - w.x1, ddy = w.y2 - w.y1
        const len2 = ddx * ddx + ddy * ddy
        if (len2 < 1e-6) return
        const t = ((px - w.x1) * ddx + (py - w.y1) * ddy) / len2
        if (t < -0.02 || t > 1.02) return
        const perp = Math.hypot(px - (w.x1 + t * ddx), py - (w.y1 + t * ddy))
        const threshPx = Math.max((w.thickness || 8) * 2.5, 28)
        if (perp < threshPx && perp < bestPerp) { best = i; bestPerp = perp; bestT = Math.max(0, Math.min(1, t)) }
      })
      if (best < 0) continue
      const w = per[best].wall
      const p1 = pixelToWorld(w.x1, w.y1), p2 = pixelToWorld(w.x2, w.y2)
      const lengthM = Math.hypot(p2.x - p1.x, p2.z - p1.z)
      const item = getCatalogItem(o.type)
      const heightM = (item?.defaultH ?? (o.type === 'door' ? 2.06 : 1.13)) * o.scaleY
      per[best].openings.push({ centerM: bestT * lengthM, widthM: (item?.defaultW ?? 0.9) * o.scaleX, type: o.type as 'door' | 'window', sillM: o.sillM, heightM })
    }
    return per
  }, [sheathed, placedObjects, pixelToWorld])

  if (!visible || withOpenings.length === 0) return null

  return (
    <group name="sheathing" ref={groupRef}>
      {withOpenings.map((sw, i) => (
        <WallSheet key={i} sw={sw} pixelToWorld={pixelToWorld} wallHeight={wallHeight} storeyHeight={storeyHeight} />
      ))}
    </group>
  )
}
