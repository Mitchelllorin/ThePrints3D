/**
 * EnvelopeLayer — the exterior skin on the user-traced walls: sheathing, then
 * housewrap over it. Toggleable in Settings, like the drywall it mirrors.
 *
 * Uses the SAME overlay transform as LiveWallsLayer / DrywallLayer, so the skin
 * lands on the walls whether or not the model has been "built" — the envelope is
 * a finish over the studs, exactly like drywall on the inside.
 *
 * ONLY EXTERIOR WALLS get it (see wallTakesEnvelope). Sheathing an interior
 * partition would be wrong and would bury the model in panels.
 *
 * WHICH WAY IS OUT? A wall is two points; nothing in the data says which face
 * meets the weather. The footprint's centroid answers it: for each wall, the
 * outward normal is whichever of its two perpendiculars points AWAY from the
 * middle of the building. That is exact for a convex footprint and right almost
 * everywhere on a real one; an L-shaped house can put one short wall's skin on
 * the wrong face, which is visible and fixable rather than silent. It beats the
 * alternative of sheathing both faces of every wall.
 */
import { useRoughIn } from './useRoughIn'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useAppStore } from '../../store/useAppStore'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { useSceneConfig } from '../../store/useSceneConfig'
import { XRAY_OPACITY } from './editHelpers'
import { modelWalls } from '../../services/modelWalls'
import { useHeavyModel, useMergedDisplay } from './useMergedDisplay'
import { buildWallEnvelope, buildWallCladding, buildVeneerSupport, buildWallFlashing, FLOOR_ASSEMBLY_H, type WallOpening } from '../../services/framingGeometry'
import {
  sheathingLayer, wrbLayer, wallMayTakeEnvelope, wallFramingSpec, renderWallThicknessM, wallHeightM,
  claddingSpec, finishesVisible,
  type WrbKind, type WoodSheathing, type CladdingKind,
} from '../../services/constructionCode'
import { outwardTest, perimeterTest } from '../../services/wallFacing'
import { useExplodeChildren } from './explodeRuntime'
import { getCatalogItem } from '../../data/objectCatalog'
import type { ParsedWall, PlacedObject } from '../../types'

interface SkinProps {
  wall: ParsedWall
  pixelToWorld: (px: number, py: number) => THREE.Vector3
  wallHeight: number
  /** How tall the outside skin runs. The wall's own height, or that plus the
   *  floor between storeys where a wall stands on top of this one — the rim
   *  and joists behind that band are sheathed and clad like the wall is. */
  skinHeight: number
  storeyHeight: number
  outward: 1 | -1
  wrapVisible: boolean
  wrbKind: WrbKind
  woodSheathing: WoodSheathing
  sheathe: boolean
  cladding: CladdingKind
  /** Per-storey fade: 0 hides, 0.15 ghosts, 1 is solid. Matches the walls and
   *  floors, so a faded storey fades as ONE building rather than a frame with a
   *  solid skin still hanging on it. */
  ghostOpacity: number
  openings: WallOpening[]
  /** Big model: draw each of this wall's skins as one piece. See mergeForDisplay. */
  merge: boolean
  /** Casing and corner boards on the cladding. */
  trim: boolean
  /** Head, floor-line and base flashing on the cladding. */
  flashing: boolean
  /** A storey stands on this wall: a Z-flashing where its cladding starts. */
  floorLine: boolean
}

function WallSkin({ wall, pixelToWorld, wallHeight, skinHeight, storeyHeight, outward, wrapVisible, wrbKind, woodSheathing, sheathe, cladding, ghostOpacity, openings, merge, trim, flashing, floorLine }: SkinProps) {
  const p1 = pixelToWorld(wall.x1, wall.y1)
  const p2 = pixelToWorld(wall.x2, wall.y2)
  const dx = p2.x - p1.x
  const dz = p2.z - p1.z
  const length = Math.hypot(dx, dz)
  const cx = (p1.x + p2.x) / 2
  const cz = (p1.z + p2.z) / 2
  const angle = Math.atan2(dz, dx)

  const spec = wallFramingSpec(wall.framingType, wall.wallRole)
  const thickness = renderWallThicknessM(wall)

  const skin = useMemo(() => {
    if (!sheathe) return null
    const g = buildWallEnvelope({
      length,
      height: skinHeight,
      thickness,
      outward,
      // Cast or block walls (a podium's) take no sheathing board: the barrier
      // and cladding go straight on the concrete.
      sheathing: spec.isMasonry ? null : sheathingLayer(spec.material, woodSheathing),
      // wrbLayer returns null for 'integrated' — the sheathing already carries the
      // barrier (ZIP System), so adding one would be wrong, not just redundant.
      wrb: wrapVisible ? wrbLayer(wrbKind) : null,
      openings,
      opacity: ghostOpacity,
    })
    g.userData.level = wall.level ?? 0   // so explode peels the skin per storey
    return g
     
  }, [sheathe, length, skinHeight, thickness, outward, spec.material, spec.isMasonry, woodSheathing, wrapVisible, wrbKind, openings, wall.level, ghostOpacity])

  // Cladding sits on TOP of whatever is already on the wall, so its standoff is
  // the running total: stud face + sheathing + barrier + its own cavity. Brick's
  // cavity is why a brick wall's outside face lands ~4" further out than a sided
  // one — modelled, not approximated.
  const skinM = useMemo(() => {
    const sh = spec.isMasonry ? null : sheathingLayer(spec.material, woodSheathing)
    const wr = wrapVisible ? wrbLayer(wrbKind) : null
    return (sheathe && sh ? sh.thicknessM : 0) + (sheathe && wr ? wr.thicknessM : 0)
  }, [spec.material, spec.isMasonry, woodSheathing, wrapVisible, wrbKind, sheathe])

  const clad = useMemo(() => {
    const cs = claddingSpec(cladding)
    if (!cs) return null
    const g = buildWallCladding({
      length, height: skinHeight,
      standoff: Math.max(0.038, thickness) / 2 + skinM + cs.gapM,
      outward, spec: cs, openings, opacity: ghostOpacity, trim,
    })
    g.userData.level = wall.level ?? 0
    return g
  }, [cladding, length, skinHeight, thickness, skinM, outward, openings, wall.level, ghostOpacity, trim])

  // Flashing sits on the cladding's face: over every opening, across the floor
  // line where the next storey's cladding starts, and along the base of a wall
  // that has no masonry ledge under it.
  const flash = useMemo(() => {
    const cs = claddingSpec(cladding)
    if (!cs || !flashing) return null
    const g = buildWallFlashing({
      length, height: skinHeight,
      face: Math.max(0.038, thickness) / 2 + skinM + cs.gapM + cs.thicknessM,
      outward, openings, opacity: ghostOpacity,
      floorLine,
      base: (wall.level ?? 0) === 0 && !cs.needsLedge,
    })
    g.userData.level = wall.level ?? 0
    return g
  }, [cladding, flashing, length, skinHeight, thickness, skinM, outward, openings, ghostOpacity, floorLine, wall.level])

  useEffect(() => () => {
    flash?.traverse((o) => {
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() }
    })
  }, [flash])

  // What a masonry veneer stands on: ledge, flashing, weeps and ties. Only the
  // GROUND storey gets it — the shelf is cast into the foundation, so a veneer on
  // an upper floor is carried by a shelf angle, which is a different detail.
  const ledge = useMemo(() => {
    const cs = claddingSpec(cladding)
    if (!cs?.needsLedge || (wall.level ?? 0) !== 0) return null
    const g = buildVeneerSupport({
      length, height: wallHeight,
      standoff: Math.max(0.038, thickness) / 2 + skinM + cs.gapM,
      outward, spec: cs, opacity: ghostOpacity,
    })
    g.userData.level = 0
    return g
  }, [cladding, length, wallHeight, thickness, skinM, outward, wall.level, ghostOpacity])

  useEffect(() => () => {
    ledge?.traverse((o) => {
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() }
    })
  }, [ledge])

  useEffect(() => () => {
    clad?.traverse((o) => {
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() }
    })
  }, [clad])

  const skinShown = useMergedDisplay(skin, merge)
  const cladShown = useMergedDisplay(clad, merge)
  const ledgeShown = useMergedDisplay(ledge, merge)
  const flashShown = useMergedDisplay(flash, merge)

  if (length < 0.05) return null
  const baseY = (wall.level ?? 0) * storeyHeight
  return (
    <>
      {skinShown && <primitive object={skinShown} position={[cx, baseY, cz]} rotation={[0, -angle, 0]} />}
      {cladShown && <primitive object={cladShown} position={[cx, baseY, cz]} rotation={[0, -angle, 0]} />}
      {ledgeShown && <primitive object={ledgeShown} position={[cx, baseY, cz]} rotation={[0, -angle, 0]} />}
      {flashShown && <primitive object={flashShown} position={[cx, baseY, cz]} rotation={[0, -angle, 0]} />}
    </>
  )
}

export default function EnvelopeLayer() {
  const drawings = useAppStore((s) => s.drawings)
  const heavy = useHeavyModel()
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const placedObjects = useAppStore((s) => s.placedObjects)
  const wizardInputs = useAppStore((s) => s.wizardInputs)
  const sheathingVisible = useUISettingsStore((s) => s.sheathingVisible)
  const wrapVisible = useUISettingsStore((s) => s.wrapVisible)
  const wrbKind = useUISettingsStore((s) => s.wrbKind)
  const woodSheathing = useUISettingsStore((s) => s.woodSheathing)
  const claddingKind = useUISettingsStore((s) => s.cladding)
  const claddingVisible = useUISettingsStore((s) => s.claddingVisible)
  const trimVisible = useUISettingsStore((s) => s.trimVisible)
  const flashingVisible = useUISettingsStore((s) => s.flashingVisible)
  // Hiding the cladding must not cost you the cladding you picked. Switching the
  // product to 'none' was the only way to see the wrap underneath, and it threw
  // the choice away — so visibility is its own switch and 'none' stays a real
  // answer ("dried-in") rather than doubling as "hidden". A wall can carry its
  // own cladding (brick on the ground floor, siding above); the rest take the
  // building's.
  const claddingOf = (w: ParsedWall): CladdingKind =>
    claddingVisible ? ((w.cladding as CladdingKind | undefined) ?? claddingKind) : 'none'
  // Same per-storey fade the walls and floors honour. The skin used to render at
  // full opacity regardless, so fading or isolating a storey left its sheathing
  // and cladding sitting there solid — the fade "wasn't applying to the plywood".
  const finishTiming = useUISettingsStore((s) => s.finishTiming)
  const finishesApplied = useUISettingsStore((s) => s.finishesApplied)
  // Trace it yourself: no detected walls means no envelope either — there is
  // nothing standing yet to sheath.
  const traceOwnWalls = useUISettingsStore((s) => s.traceOwnWalls)
  const roughIn = useRoughIn()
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
    const localX = ((px / imageWidth) - 0.5) * overlayW
    const localZ = ((py / imageHeight) - 0.5) * overlayD
    const v = new THREE.Vector3(localX, 0, localZ).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotRad)
    return new THREE.Vector3(overlay.position[0] + v.x, 0, overlay.position[1] + v.z)
  }, [imageWidth, imageHeight, overlayW, overlayD, rotRad, overlay.position])

  // Exterior walls only, in pixel space (the frame the footprint centroid uses).
  //
  // Exterior means BOTH: the role allows an envelope, AND the wall sits on the
  // perimeter of its storey. The role alone is not enough — every traced wall is
  // stamped 'exterior-bearing' by default, so trusting the label sheathed every
  // interior partition in the building. Requiring both means a mislabelled
  // partition is saved by its position, and a perimeter wall the user has
  // deliberately marked interior is still left alone.
  const skinWalls = useMemo(() => {
    // Detected walls are part of the shell too — see modelWalls. Skinning only
    // traced walls meant a plan you had detected rather than traced got no
    // envelope at all, and the perimeter test had nothing to measure against.
    const user: ParsedWall[] = modelWalls(drawings, { tracedOnly: traceOwnWalls }).map((m) => m.wall)
    const byLevel = new Map<number, ParsedWall[]>()
    for (const w of user) {
      const lv = w.level ?? 0
      const list = byLevel.get(lv) ?? []
      list.push(w)
      byLevel.set(lv, list)
    }
    const tests = new Map<number, (w: ParsedWall) => boolean>()
    for (const [lv, list] of byLevel) tests.set(lv, perimeterTest(list))
    return user.filter((w) =>
      // wallMayTakeEnvelope, not wallTakesEnvelope: a DETECTED wall carries no
      // role, and treating that as a definite "not exterior" meant the whole
      // envelope skipped it — sheathing appeared to do nothing on any plan built
      // from detection. Unlabelled means undecided; the perimeter test below is
      // what actually decides.
      wallMayTakeEnvelope(w)
      // Below grade the soil sits on the wall: no sheathing, wrap or cladding.
      // It gets the foundation waterproofing instead (FoundationWaterproofingLayer).
      && (w.level ?? 0) >= 0
      && (tests.get(w.level ?? 0)?.(w) ?? false))
  }, [drawings, traceOwnWalls])

  // Which way is out — shared with DrywallLayer via wallFacing, so sheathing and
  // drywall can never end up on the same face of a wall.
  const outwardOf = useMemo(() => {
    const byLevel = new Map<number, ParsedWall[]>()
    for (const w of skinWalls) {
      const lv = w.level ?? 0
      byLevel.set(lv, [...(byLevel.get(lv) ?? []), w])
    }
    const tests = new Map<number, (w: ParsedWall) => 1 | -1>()
    for (const [lv, list] of byLevel) tests.set(lv, outwardTest(list))
    return (w: ParsedWall): 1 | -1 => tests.get(w.level ?? 0)?.(w) ?? 1
  }, [skinWalls])

  // Doors/windows cut the skin too, so a window is a hole rather than a pane
  // buried behind sheathing. Nearest-wall assignment, matching DrywallLayer.
  const openingsByWall = useMemo(() => {
    const out: WallOpening[][] = skinWalls.map(() => [])
    const holes = placedObjects.filter(
      (o: PlacedObject) => (o.type === 'door' || o.type === 'window') && o.pxX != null && o.pxY != null,
    )
    for (const o of holes) {
      const px = o.pxX as number, py = o.pxY as number
      let best = -1, bestPerp = Infinity, bestT = 0
      skinWalls.forEach((w, i) => {
        // Same storey only. An upstairs window sits at the same spot on the
        // sheet as the one below it, and without this it cut its hole in the
        // ground-floor wall instead.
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
      const w = skinWalls[best]
      const p1 = pixelToWorld(w.x1, w.y1), p2 = pixelToWorld(w.x2, w.y2)
      const lengthM = Math.hypot(p2.x - p1.x, p2.z - p1.z)
      out[best].push({
        centerM: bestT * lengthM,
        widthM: (item?.defaultW ?? 0.9) * o.scaleX,
        type: o.type as 'door' | 'window',
        sillM: o.sillM,
        heightM: (item?.defaultH ?? (o.type === 'door' ? 2.06 : 1.13)) * o.scaleY,
      })
    }
    return out
  }, [skinWalls, placedObjects, pixelToWorld])

  /**
   * THE FLOOR BETWEEN STOREYS. A wall's skin used to stop at its top plate, and
   * the next storey's starts a floor-depth higher — so the rim and joists in
   * between were bare, and from outside you could see into the house. Where a
   * wall stands on this one, the skin carries up over that band, the way the
   * sheathing and siding run past a rim joist on a real house. Where nothing
   * stands above (the garage under its own roof), it stops at the plate, or it
   * would poke up through the eave.
   */
  const hasWallAbove = useMemo(() => {
    const shown = (lv: number) => !(isolatedFloor !== null && lv !== isolatedFloor)
    return (w: ParsedWall): boolean => {
      const above = (w.level ?? 0) + 1
      if (!shown(above)) return false
      const ddx = w.x2 - w.x1, ddy = w.y2 - w.y1
      const len = Math.hypot(ddx, ddy)
      if (len < 1e-6) return false
      const tol = Math.max((w.thickness || 8) * 2.5, 28)
      return skinWalls.some((u) => {
        if ((u.level ?? 0) !== above) return false
        const along = (x: number, y: number) => ((x - w.x1) * ddx + (y - w.y1) * ddy) / len
        const off = (x: number, y: number) => Math.abs((x - w.x1) * ddy - (y - w.y1) * ddx) / len
        if (off(u.x1, u.y1) > tol || off(u.x2, u.y2) > tol) return false
        const a = along(u.x1, u.y1), b = along(u.x2, u.y2)
        return Math.min(Math.max(a, b), len) - Math.max(Math.min(a, b), 0) > tol
      })
    }
  }, [skinWalls, isolatedFloor])

  // The guardrail is not part of the envelope — it can be shown on bare studs, so
  // this layer stays mounted when only the rail is on.
  if (!finishesVisible(finishTiming, finishesApplied, traceMode || roughIn)) return null
  const anyCladding = skinWalls.some((w) => claddingOf(w) !== 'none')
  if ((!sheathingVisible && !anyCladding) || skinWalls.length === 0) return null

  return (
    <group name="envelope" ref={groupRef}>
      {skinWalls.map((w, i) => {
        const outward = outwardOf(w)
        const level = w.level ?? 0
        // X-ray is this wall's own setting, so it wins over the storey-wide
        // ghost: you asked to see through THIS wall, and the skin is most of
        // what was blocking the view.
        const ghostOpacity = isolatedFloor !== null && level !== isolatedFloor ? 0
          : w.transparent ? XRAY_OPACITY
          : ghostedLevels.includes(level) ? 0.15
          : 1
        if (ghostOpacity === 0) return null
        return (
          <WallSkin
            key={`skin-${w.level ?? 0}-${i}`}
            wall={w}
            pixelToWorld={pixelToWorld}
            wallHeight={wallHeightM(w, wallHeight, storeyHeight)}
            skinHeight={wallHeightM(w, wallHeight, storeyHeight) + (hasWallAbove(w) ? FLOOR_ASSEMBLY_H : 0)}
            storeyHeight={storeyHeight}
            outward={outward}
            wrapVisible={wrapVisible}
            wrbKind={wrbKind}
            woodSheathing={woodSheathing}
            sheathe={sheathingVisible}
            cladding={claddingOf(w)}
            ghostOpacity={ghostOpacity}
            openings={openingsByWall[i]}
            merge={heavy}
            trim={trimVisible}
            flashing={flashingVisible}
            floorLine={hasWallAbove(w)}
          />
        )
      })}
    </group>
  )
}
