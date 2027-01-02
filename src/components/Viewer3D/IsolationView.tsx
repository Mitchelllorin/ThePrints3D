/**
 * ONE FLOOR OR ONE ROOM ON SCREEN — the scene half of isolation.
 *
 * The floor bar picks a floor; this cuts the building down to it, swings the
 * camera onto it, and puts a tag in each suite or room you can tap to cut down
 * to it. Inside a suite or room, a tap on any part of it (PlacedObjectsLayer)
 * cuts down to that one part: the detail. Back out with the floor bar: Back
 * goes up one step, the floor number goes back to the whole
 * floor, All goes back to the whole building. The maths is in
 * services/isolateView, where a test can reach it.
 *
 * WHY A CUT AND NOT MORE PER-LAYER HIDING. Each layer that draws a storey was
 * taught to hide the others separately, and the roof, drywall, ceilings, doors,
 * windows, balconies and trades never were. Clipping planes on the renderer cut
 * every one of them at once, and they are the same thing a section box or a
 * detail callout is on a drawing: a box round the part you want to look at.
 * The per-layer hiding stays as it was; this only adds to it.
 *
 * Exploded, the pieces fly out past any box, so while the model is exploded the
 * cut stands down and the per-layer hiding carries on alone.
 */
import { useEffect, useMemo, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import { applySectionCut } from './sectionCut'
import { useViewedFloor } from './useViewedFloor'
import { useAppStore } from '../../store/useAppStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { useSceneConfig } from '../../store/useSceneConfig'
import { FLOOR_ASSEMBLY_H } from '../../services/framingGeometry'
import { overlayPixelToWorld } from '../../services/wallFramingPlan'
import { modelWalls } from '../../services/modelWalls'
import {
  buildingBox, floorBox, floorCut, frameBox, isPartyWall, levelsWithWalls, roomCut, roomsInSuite,
  roomsOnFloor, suitesOnFloor, type FloorRoom, type NamedPoint, type SectionCut, type Storeys,
} from '../../services/isolateView'
import { PARTY_WALL_COLOR } from './partyWallColor'
import { partBox, partCut } from '../../services/partDetail'
import PrintDetails from './PrintDetails'
import { frameFrom } from '../../services/printDetails'
import styles from './IsolationView.module.css'

/** The walls the model stands up, and the print-to-world transform for them. */
function useIsolationInputs() {
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const wizardInputs = useAppStore((s) => s.wizardInputs)
  const tracedOnly = useUISettingsStore((s) => s.traceOwnWalls)
  const ceilingM = useSceneConfig(wizardInputs).wallHeightM
  return useMemo(() => {
    const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
    const toWorld = overlayPixelToWorld(overlay, drawing?.rasterWidth ?? 1400, drawing?.rasterHeight ?? 900)
    const walls = modelWalls([...drawings], { tracedOnly }).map((m) => m.wall)
    const storeys: Storeys = { ceilingM, storeyM: ceilingM + FLOOR_ASSEMBLY_H }
    return { drawing, toWorld, walls, storeys }
  }, [drawings, overlay, tracedOnly, ceilingM])
}

/** How far a room's cut reaches past its floor: the thickest wall round it. */
function wallPadPx(walls: { level?: number; thickness: number }[], level: number): number {
  let t = 0
  for (const w of walls) if ((w.level ?? 0) === level && Number.isFinite(w.thickness)) t = Math.max(t, w.thickness)
  return t + 2
}

export default function IsolationView() {
  const showCeiling = useFloorplanLocalStore((s) => s.cutShowsCeiling)
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)
  const isolatedRoom = useFloorplanLocalStore((s) => s.isolatedRoom)
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const explodeAmount = useAppStore((s) => s.explodeAmount)
  const setCameraPreset = useAppStore((s) => s.setCameraPreset)
  const planView = useFloorplanLocalStore((s) => s.planView)
  const printDetail = useFloorplanLocalStore((s) => s.printDetail)
  const { gl, size } = useThree()
  const { toWorld, walls, storeys } = useIsolationInputs()
  // The part a detail is of, when one is picked (services/partDetail).
  const part = useAppStore((s) => isolatedRoom?.kind === 'part'
    ? s.placedObjects.find((o) => o.id === isolatedRoom.objectId) ?? null
    : null)

  const viewed = useViewedFloor()
  const cut: SectionCut | null = useMemo(() => {
    if (traceMode) {
      // DRAWING ON A FLOOR: only what is over it comes off. The print, the
      // floors under it and all of the floor being drawn on stay.
      return viewed === null ? null : floorCut(viewed, storeys, FLOOR_ASSEMBLY_H, true, showCeiling)
    }
    // A DETAIL OR SECTION open (services/printDetails) takes the cut over.
    if (printDetail) return { planes: printDetail.planes, box: printDetail.box }
    if (part) return partCut(partBox(part, storeys.ceilingM, storeys.storeyM))
    if (isolatedRoom) {
      return roomCut(isolatedRoom.rect, isolatedRoom.level, toWorld, storeys,
        wallPadPx(walls, isolatedRoom.level), FLOOR_ASSEMBLY_H + 0.02, showCeiling)
    }
    if (isolatedFloor !== null) {
      const levels = levelsWithWalls(walls)
      const lowest = levels.length === 0 || isolatedFloor <= levels[0]
      return floorCut(isolatedFloor, storeys, FLOOR_ASSEMBLY_H, lowest, showCeiling)
    }
    return null
  }, [printDetail, part, isolatedRoom, isolatedFloor, toWorld, storeys, walls, showCeiling, traceMode, viewed])

  // THE CUT. Off while exploded (the pieces leave the box); the layers that
  // draw a ceiling or a roof take it off themselves then (useCeilingOff).
  const cutting = cut !== null && explodeAmount < 0.01
  useEffect(() => {
    applySectionCut(gl, cutting && cut ? cut.planes : null)
    return () => applySectionCut(gl, null)
  }, [gl, cut, cutting])

  // THE CAMERA. Swings onto the floor or room when you pick it, and back out
  // to the whole building when you go back to All. Edge-triggered on what is
  // isolated, so it never fights you while you orbit round it.
  const key = printDetail ? `detail:${printDetail.id}`
    : isolatedRoom ? `room:${isolatedRoom.id}` : isolatedFloor !== null ? `floor:${isolatedFloor}` : 'all'
  const lastKey = useRef(key)
  useEffect(() => {
    if (lastKey.current === key) return
    lastKey.current = key
    if (!size.width || !size.height || traceMode) return
    // A section stands where its view arrow says; a detail frames its box.
    if (printDetail?.view && !planView) {
      setCameraPreset(frameFrom(printDetail.view.frame, printDetail.view.dir, size.width / size.height, 55))
      return
    }
    const box = printDetail ? printDetail.box : isolatedRoom
      ? cut?.box ?? null
      : isolatedFloor !== null
        ? floorBox(walls, isolatedFloor, toWorld, storeys)
        : buildingBox(walls, toWorld, storeys)
    if (!box || !box.min.every(Number.isFinite) || !box.max.every(Number.isFinite)) return
    const aspect = size.width / size.height
    const mobile = typeof window !== 'undefined' && window.innerWidth < 768
    if (planView) {
      // Drawing flat stays flat: straight down onto the floor or room.
      const pose = frameBox(box, aspect, 55, mobile)
      const [tx, ty, tz] = pose.target
      const dist = Math.hypot(pose.position[0] - tx, pose.position[1] - ty, pose.position[2] - tz)
      setCameraPreset({ position: [tx, ty + dist, tz + 0.001], target: pose.target })
      return
    }
    setCameraPreset(frameBox(box, aspect, 55, mobile))
  }, [key, printDetail, isolatedRoom, isolatedFloor, cut, walls, toWorld, storeys, size.width, size.height, traceMode, planView, setCameraPreset])

  return <><PartyWalls /><RoomTags /><DetailsLayer /></>
}

/**
 * DETAILS (services/printDetails): where the party walls meet the floor goes in
 * from here, where the walls are; the rest comes off the scene.
 */
function DetailsLayer() {
  const { toWorld, walls, storeys } = useIsolationInputs()
  const spots = useMemo(() => {
    const out: Array<[number, number, number]> = []
    for (const w of walls) {
      if (!isPartyWall(w)) continue
      const a = toWorld(w.x1, w.y1), b = toWorld(w.x2, w.y2)
      if (![a.x, a.z, b.x, b.z].every(Number.isFinite)) continue
      out.push([(a.x + b.x) / 2, (w.level ?? 0) * storeys.storeyM, (a.z + b.z) / 2])
    }
    return out
  }, [walls, toWorld, storeys])
  return <PrintDetails partyWallSpots={spots} />
}

/**
 * A TAG IN EVERY SUITE OR ROOM of the isolated floor — tap one to cut down to
 * it. Plain text over the model (no plate), its own 48px target.
 *
 * The ladder is the one a drawing set has: floor → suite → room. A floor with
 * party walls on it tags its suites (the spaces inside the party walls); tap a
 * suite and its rooms get tags. A floor without party walls tags its rooms
 * straight away. Gone while tracing or editing (taps belong to the model
 * then) and while exploded.
 */
function RoomTags() {
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)
  const isolatedRoom = useFloorplanLocalStore((s) => s.isolatedRoom)
  const setIsolatedRoom = useFloorplanLocalStore((s) => s.setIsolatedRoom)
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const editMode = useFloorplanLocalStore((s) => s.editMode)
  const printDetailOpen = useFloorplanLocalStore((s) => s.printDetail !== null)
  const explodeAmount = useAppStore((s) => s.explodeAmount)
  const { drawing, toWorld, walls, storeys } = useIsolationInputs()

  const tags: { rooms: FloorRoom[]; kind: 'suite' | 'room' } = useMemo(() => {
    if (isolatedFloor === null) return { rooms: [], kind: 'room' }
    const mmPerPx = drawing?.scaleMmPerPx ?? null
    // Names off the print belong to the floor that print is of; names a
    // described building gave its suites and rooms carry their own level.
    const named: NamedPoint[] = [
      ...((drawing?.floorNumber ?? 0) === isolatedFloor ? drawing?.parsedRooms ?? [] : []),
      ...(drawing?.planRooms ?? []).filter((r) => r.level === isolatedFloor),
    ]
    if (isolatedRoom?.kind === 'suite') {
      // Inside a suite: its rooms, numbered (the plan names the suite, not them).
      const inside = roomsInSuite(roomsOnFloor(walls, isolatedFloor, mmPerPx), isolatedRoom)
      return { rooms: inside.length > 1 ? inside : [], kind: 'room' }
    }
    if (isolatedRoom) return { rooms: [], kind: 'room' }
    const suites = suitesOnFloor(walls, isolatedFloor, mmPerPx, named)
    if (suites.length > 0) return { rooms: suites, kind: 'suite' }
    return { rooms: roomsOnFloor(walls, isolatedFloor, mmPerPx, named), kind: 'room' }
  }, [isolatedFloor, isolatedRoom, walls, drawing])

  if (isolatedFloor === null || traceMode || editMode || explodeAmount > 0.01 || printDetailOpen) return null
  const y = isolatedFloor * storeys.storeyM + 0.1
  const parent = isolatedRoom?.kind === 'suite' ? isolatedRoom : undefined
  return (
    <>
      {tags.rooms.map((r) => {
        const p = toWorld(r.seed.x, r.seed.y)
        // Unnamed ones go by number alone: short tags overlap less.
        const text = r.named ? r.label : r.label.replace(/^(Room|Space) /, '')
        return (
          <Html key={r.id} position={[p.x, y, p.z]} center zIndexRange={[10, 10]}>
            <button
              type="button"
              className={styles.roomTag}
              onClick={() => setIsolatedRoom({
                id: r.id, level: r.level, rect: r.rect, label: r.label, kind: tags.kind,
                ...(parent ? { parent } : {}),
              })}
              aria-label={`Show ${r.label} on its own`}
            >{text}</button>
          </Html>
        )
      })}
    </>
  )
}

/**
 * THE PARTY WALLS, picked out on an isolated floor: a see-through orange skin
 * over each rated wall between suites or round the corridor, so you can see
 * which walls make the suite before you tap it. The section cut trims it with
 * everything else, so on a suite it shows just that suite's party walls. It
 * takes no taps.
 */
function PartyWalls() {
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const explodeAmount = useAppStore((s) => s.explodeAmount)
  const { toWorld, walls, storeys } = useIsolationInputs()

  const boxes = useMemo(() => {
    if (isolatedFloor === null) return []
    const o = toWorld(0, 0), u = toWorld(1, 0)
    const mPerPx = Math.hypot(u.x - o.x, u.z - o.z)
    return walls
      .filter((w) => (w.level ?? 0) === isolatedFloor && isPartyWall(w))
      .map((w) => {
        const a = toWorld(w.x1, w.y1), b = toWorld(w.x2, w.y2)
        const len = Math.hypot(b.x - a.x, b.z - a.z)
        const t = (Number.isFinite(w.thickness) ? w.thickness : 10) * mPerPx + 0.03
        return { len, t, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yaw: -Math.atan2(b.z - a.z, b.x - a.x) }
      })
      .filter((b) => b.len > 0.05 && Number.isFinite(b.len))
  }, [isolatedFloor, walls, toWorld])

  if (isolatedFloor === null || traceMode || explodeAmount > 0.01 || boxes.length === 0) return null
  const h = storeys.ceilingM
  const y = isolatedFloor * storeys.storeyM + h / 2
  return (
    <group name="party-walls" userData={{ noPick: true }}>
      {boxes.map((b, i) => (
        <mesh key={i} position={[b.x, y, b.z]} rotation={[0, b.yaw, 0]} raycast={() => null} renderOrder={1}>
          <boxGeometry args={[b.len, h + 0.02, b.t]} />
          <meshBasicMaterial color={PARTY_WALL_COLOR} transparent opacity={0.35} depthWrite={false} />
        </mesh>
      ))}
    </group>
  )
}
