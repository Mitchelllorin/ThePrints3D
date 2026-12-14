/**
 * DrywallLayer — boards the user-traced framed walls with real 4×8 drywall
 * sheets. Toggleable + orientation-aware (Settings → Drywall). Uses the SAME
 * overlay transform as LiveWallsLayer / the built framing, so the board sits on
 * the walls whether or not the model has been built (drywall is a finish over
 * the studs). Openings (doors/windows) are left unboarded.
 */
import { useRoughIn } from './useRoughIn'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useAppStore } from '../../store/useAppStore'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { useSceneConfig } from '../../store/useSceneConfig'
import { buildWallDrywall, FLOOR_ASSEMBLY_H, type WallOpening } from '../../services/framingGeometry'
import { useExplodeChildren } from './explodeRuntime'
import { getCatalogItem, VERTICAL_CIRCULATION } from '../../data/objectCatalog'
import { wallMayTakeEnvelope, boardSpec, finishesVisible, renderWallThicknessM, wallHeightM, type BoardSpec, type BoardKind } from '../../services/constructionCode'
import { outwardTest, perimeterTest } from '../../services/wallFacing'
import { XRAY_OPACITY } from './editHelpers'
import { modelWalls } from '../../services/modelWalls'
import { wallShown } from '../../services/suiteLayers'
import { useSuiteLayers } from './useSuiteLayers'
import { useHeavyModel, useMergedDisplay } from './useMergedDisplay'
import type { ParsedWall, PlacedObject } from '../../types'


interface WallBoardProps {
  wall: ParsedWall
  pixelToWorld: (px: number, py: number) => THREE.Vector3
  scaleMmPerPx: number | null
  wallHeight: number
  orientation: 'vertical' | 'horizontal'
  openings: Array<{ t: number; widthM: number; type: 'door' | 'window'; sillM?: number; heightM?: number }>
  /** Storey-to-storey rise, so upper-floor boards stack on the floor below. */
  storeyHeight: number
  /** Exterior walls are boarded on ONE face — the inside. Their outside face
   *  takes sheathing and the rest of the envelope. */
  bothSides: boolean
  inward: 1 | -1
  /** Which board product — named `boardType` because `board` is already the
   *  built geometry group inside this component. */
  boardType: BoardSpec
  /** Big model: draw this wall's board as one piece. See mergeForDisplay. */
  merge: boolean
}

function WallBoard({ wall, pixelToWorld, scaleMmPerPx, wallHeight, orientation, openings, storeyHeight, bothSides, inward, boardType, merge }: WallBoardProps) {
  const p1 = pixelToWorld(wall.x1, wall.y1)
  const p2 = pixelToWorld(wall.x2, wall.y2)
  const dx = p2.x - p1.x
  const dz = p2.z - p1.z
  const length = Math.hypot(dx, dz)
  const cx = (p1.x + p2.x) / 2
  const cz = (p1.z + p2.z) / 2
  const angle = Math.atan2(dz, dx)
  const thicknessM = renderWallThicknessM(wall, scaleMmPerPx)

  // Masonry walls are solid — no drywall boarding.
  const isMasonry = wall.wallType === 'masonry-thick' || (wall.framingType === 'cmu' || wall.framingType === 'concrete')

  const board = useMemo(() => {
    if (isMasonry) return new THREE.Group()
    const wallOpenings: WallOpening[] = openings.map((o) => ({ centerM: o.t * length, widthM: o.widthM, type: o.type, sillM: o.sillM, heightM: o.heightM }))
    // X-ray the wall, X-ray its board. The board is the layer standing between
    // you and everything you turned X-ray ON to look at — the studs, the MEP in
    // the bay — so leaving it opaque made the whole toggle look broken.
    const g = buildWallDrywall({
      length, height: wallHeight, thickness: thicknessM, orientation,
      openings: wallOpenings, bothSides, inward, board: boardType,
      opacity: wall.transparent ? XRAY_OPACITY : 0.96,
    })
    g.userData.level = wall.level ?? 0  // so the shared explode peels boards floor-by-floor
    return g
  }, [length, wallHeight, thicknessM, orientation, isMasonry, openings, wall.level, bothSides, inward, boardType, wall.transparent])

  useEffect(() => () => {
    board.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() } })
  }, [board])
  const display = useMergedDisplay(board, merge)

  if (length < 0.05 || isMasonry) return null
  // Upper-floor boards stand on the floor below — same lift as the framing they
  // clad (LiveWallsLayer), so 2nd-floor walls get their sheeting up where the
  // studs actually are instead of dropping to the ground floor.
  const baseY = (wall.level ?? 0) * storeyHeight
  return <primitive object={display} position={[cx, baseY, cz]} rotation={[0, -angle, 0]} />
}

export default function DrywallLayer() {
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const placedObjects = useAppStore((s) => s.placedObjects)
  const wizardInputs = useAppStore((s) => s.wizardInputs)
  const visible = useUISettingsStore((s) => s.drywallVisible)
  const suiteLayers = useSuiteLayers()
  const orientation = useUISettingsStore((s) => s.drywallOrientation)
  const finishTiming = useUISettingsStore((s) => s.finishTiming)
  const finishesApplied = useUISettingsStore((s) => s.finishesApplied)
  const roughIn = useRoughIn()
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const boardKind = useUISettingsStore((s) => s.boardKind)
  // Trace it yourself: detected walls stay off the model, so there is nothing
  // here to board on a plan the user is tracing by hand.
  const traceOwnWalls = useUISettingsStore((s) => s.traceOwnWalls)
  const boardType = useMemo(() => boardSpec(boardKind), [boardKind])

  const groupRef = useRef<THREE.Group>(null)
  useExplodeChildren(groupRef, 'walls')
  const heavy = useHeavyModel()

  const wallHeight = useSceneConfig(wizardInputs).wallHeightM
  // Storey-to-storey rise so level-1 boards stand on the 2nd-floor deck, etc.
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

  // Detected walls get boarded too — see modelWalls. A wall the app found but
  // never boarded is a wall you can see through, which reads as a hole.
  const userWalls = useMemo(
    () => modelWalls(drawings, { tracedOnly: traceOwnWalls }),
    [drawings, traceOwnWalls],
  )

  // Assign placed doors/windows to their nearest wall (pixel space) so the board
  // is cut around them — same logic the framing uses.
  const openingsByWall = useMemo(() => {
    const out: Array<Array<{ t: number; widthM: number; type: 'door' | 'window'; sillM?: number; heightM?: number }>> = userWalls.map(() => [])
    const doors = placedObjects.filter(
      (o: PlacedObject) => (o.type === 'door' || o.type === 'window') && o.pxX != null && o.pxY != null,
    )
    for (const o of doors) {
      const px = o.pxX as number, py = o.pxY as number
      let best = -1, bestPerp = Infinity, bestT = 0
      userWalls.forEach(({ wall: w }, i) => {
        // Same storey only — an upstairs window is at the same spot on the
        // sheet as the one below it, and must not cut the board downstairs.
        if ((w.level ?? 0) !== (o.level ?? 0)) return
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
      const item = getCatalogItem(o.type)
      const heightM = (item?.defaultH ?? (o.type === 'door' ? 2.06 : 1.13)) * o.scaleY
      out[best].push({ t: bestT, widthM: (item?.defaultW ?? 0.9) * o.scaleX, type: o.type as 'door' | 'window', sillM: o.sillM, heightM })
    }
    // Stairs/elevators: cut a full-height board opening where they sit flush
    // against a wall — assigned by the footprint's near edge (deep footprint),
    // matching the framing layer so board and studs cut the same hole.
    const pxPerM = 1000 / (userWalls[0]?.scaleMmPerPx ?? 8)
    for (const o of placedObjects) {
      if (!VERTICAL_CIRCULATION.has(o.type) || o.pxX == null || o.pxY == null) continue
      const px = o.pxX as number, py = o.pxY as number
      const item = getCatalogItem(o.type)
      const reachPx = ((item?.defaultD ?? 1) * o.scaleZ / 2) * pxPerM
      let best = -1, bestEdge = Infinity, bestT = 0
      userWalls.forEach(({ wall: w }, i) => {
        if ((w.level ?? 0) !== (o.level ?? 0)) return
        const ddx = w.x2 - w.x1, ddy = w.y2 - w.y1
        const len2 = ddx * ddx + ddy * ddy
        if (len2 < 1e-6) return
        const t = ((px - w.x1) * ddx + (py - w.y1) * ddy) / len2
        if (t < -0.02 || t > 1.02) return
        const perp = Math.hypot(px - (w.x1 + t * ddx), py - (w.y1 + t * ddy))
        const edge = Math.abs(perp - reachPx)
        const threshPx = Math.max((w.thickness || 8) * 2.5, 28) + 6
        if (edge < threshPx && edge < bestEdge) { best = i; bestEdge = edge; bestT = Math.max(0, Math.min(1, t)) }
      })
      if (best < 0) continue
      out[best].push({ t: bestT, widthM: (item?.defaultW ?? 1) * o.scaleX, type: 'door', sillM: 0, heightM: (item?.defaultH ?? 2.4) * o.scaleY })
    }
    return out
  }, [userWalls, placedObjects])

  // Which way each wall faces. Shared with EnvelopeLayer via wallFacing so the
  // two can never disagree — the inside face drywall boards is by definition the
  // opposite of the outside face the sheathing goes on. Centroid is taken over
  // the EXTERIOR walls, which are what actually describe the footprint.
  // Exterior = the role allows it AND the wall is on the perimeter of its
  // storey. Same combined test the envelope uses, for the same reason: the role
  // label defaults to exterior on every traced wall, and boarding a mid-plan
  // partition on one face only would leave its other side bare.
  const isExteriorWall = useMemo(() => {
    const byLevel = new Map<number, ParsedWall[]>()
    for (const { wall } of userWalls) {
      const lv = wall.level ?? 0
      const list = byLevel.get(lv) ?? []
      list.push(wall)
      byLevel.set(lv, list)
    }
    const tests = new Map<number, (w: ParsedWall) => boolean>()
    for (const [lv, list] of byLevel) tests.set(lv, perimeterTest(list))
    return (w: ParsedWall) =>
      // wallMayTakeEnvelope, not wallTakesEnvelope. A DETECTED wall has no role,
      // so this answered "not exterior" for every one of them — which flows
      // straight into bothSides below and boarded the whole building on BOTH
      // faces, exterior walls included. Unlabelled means undecided; the
      // perimeter test decides.
      wallMayTakeEnvelope(w)
      && (tests.get(w.level ?? 0)?.(w) ?? false)
  }, [userWalls])

  // Same answer as the envelope's, from the same walls: the face the sheathing
  // is on is never the face the board goes on.
  const inwardOf = useMemo(() => {
    const byLevel = new Map<number, ParsedWall[]>()
    for (const { wall } of userWalls) {
      if (!isExteriorWall(wall)) continue
      const lv = wall.level ?? 0
      byLevel.set(lv, [...(byLevel.get(lv) ?? []), wall])
    }
    const tests = new Map<number, (w: ParsedWall) => 1 | -1>()
    for (const [lv, list] of byLevel) tests.set(lv, outwardTest(list))
    return (w: ParsedWall): 1 | -1 => ((tests.get(w.level ?? 0)?.(w) ?? 1) === 1 ? -1 : 1)
  }, [userWalls, isExteriorWall])

  if (!finishesVisible(finishTiming, finishesApplied, traceMode || roughIn)) return null
  if (!visible || userWalls.length === 0) return null

  return (
    <group name="drywall" ref={groupRef}>
      {userWalls.map(({ wall, scaleMmPerPx }, i) => {
        // Exterior walls are boarded on the inside ONLY: the outside face takes
        // sheathing, housewrap and cladding. Interior partitions get both faces.
        // A party wall or a suite's own wall laid out of the view takes its board with it.
        if (!wallShown(wall, suiteLayers)) return null
        const exterior = isExteriorWall(wall)
        return (
          <WallBoard
            key={i}
            wall={wall}
            pixelToWorld={pixelToWorld}
            scaleMmPerPx={scaleMmPerPx}
            wallHeight={wallHeightM(wall, wallHeight, storeyHeight)}
            orientation={orientation}
            openings={openingsByWall[i] ?? []}
            storeyHeight={storeyHeight}
            bothSides={!exterior}
            inward={exterior ? inwardOf(wall) : 1}
            /* A wall's OWN board wins over the building-wide default — the wall
               behind a tub is a tile backer even when the house is gypsum. */
            boardType={wall.boardKind ? boardSpec(wall.boardKind as BoardKind) : boardType}
            merge={heavy}
          />
        )
      })}
    </group>
  )
}
