/**
 * PlacedObjectsLayer — renders user-placed furniture/fixtures as coloured box
 * stand-ins in world space, with a simple move/rotate gizmo for the selected
 * one.
 *
 * Dragging uses transient local state and only commits to the store (one
 * undoable step) on pointer-up, so a drag doesn't flood the history stack.
 *
 * A DRAG IS A PLACEMENT. It did not used to be: dropping a door ran it through
 * snapping and auto-orientation, and dragging that same door wrote nothing but
 * x/z — so it kept whatever angle it happened to have and stopped anywhere,
 * including half in the wall. Worse, the cached `pxX`/`pxY` were left behind,
 * and those are what the framing, drywall and envelope layers use to find an
 * opening. The door moved; its hole did not. Both paths now go through
 * `placementPose` (services/planPlacement), which is also where the arithmetic
 * can finally be tested.
 */
import { tapCycle } from './tapCycle'
import { useState, useRef, useLayoutEffect, useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { Edges, Line } from '@react-three/drei'
import { useExplodeChildren } from './explodeRuntime'
import { useAppStore } from '../../store/useAppStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { getCatalogItem, isWallMountedType } from '../../data/objectCatalog'
import { partCentreY, partLabel, partSize } from '../../services/partDetail'
import { sectionKeeps } from './sectionCut'
import { placementPose, roomEdgeWalls, type PlanTransform, type PlanWall } from '../../services/planPlacement'
import ObjectModel from './ObjectModels'
import DoorLeaves from './DoorLeaves'
import { doorStyle } from '../../services/doorStyle'
import { OPENING_LOOK as LOOK, doorColour } from '../../services/openingLook'
import { hingeSide, swingFace } from '../../services/doorSwing'
import { useSceneConfig } from '../../store/useSceneConfig'
import { FLOOR_ASSEMBLY_H } from '../../services/framingGeometry'
import type { PlacedObject } from '../../types'
import { useHeavyModel } from './useMergedDisplay'
import { useSuiteLayers } from './useSuiteLayers'
import { objectShown, allSuiteLayersOn } from '../../services/suiteLayers'
import FixtureBlocks from './FixtureBlocks'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { elevatorStops } from '../../services/elevatorShaft'

interface DragState {
  id: string
  kind: 'move' | 'rotate'
  x: number
  z: number
  rotationY: number
  /** True once the pointer has actually moved — distinguishes a drag (move the
   *  object) from a tap (select it). Lets a single press-drag reposition on
   *  touch, instead of needing a select-tap first. */
  moved?: boolean
}

/** X-ray wrapper — when `on`, traverses its rendered meshes and makes every
 *  material see-through (depthWrite off so it sorts cleanly). Re-applies after
 *  every render so it survives the procedural model rebuilding its materials,
 *  and restores full opacity when toggled off. The same look as the wall X-ray,
 *  applied uniformly to any object (procedural model or plain box). */
/** How far a picked door's leaf stands open (about 40°): enough to read the
 *  hand and the swing from any angle, not so far it sits in the next room. */
const DOOR_AJAR = Math.PI * 0.22

function XRay({ on, children }: { on: boolean; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null)
  useLayoutEffect(() => {
    const g = ref.current
    if (!g) return
    const apply = (mat: THREE.Material) => {
      mat.transparent = on
      ;(mat as THREE.MeshStandardMaterial).opacity = on ? 0.18 : 1
      mat.depthWrite = !on
      mat.needsUpdate = true
    }
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const m = o.material as THREE.Material | THREE.Material[]
        if (Array.isArray(m)) m.forEach(apply)
        else apply(m)
      }
    })
  })
  return <group ref={ref}>{children}</group>
}

/** Detail explode — spreads a model's part meshes radially out from its centre
 *  so you can see the components, then snaps them back when off. Mirrors XRay's
 *  traverse-and-restore approach; base positions are cached per mesh. */
function DetailExplode({ amount, children }: { amount: number; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null)
  useLayoutEffect(() => {
    const g = ref.current
    if (!g) return
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const base = (o.userData.basePos ??= o.position.clone()) as THREE.Vector3
        o.position.copy(base).multiplyScalar(1 + amount)
      }
    })
  })
  return <group ref={ref}>{children}</group>
}

/** A lever handle on both faces of a leaf, at the usual 36" off the floor. */
function DoorLever({ x, y, d }: { x: number; y: number; d: number }) {
  return (
    <>
      {[-1, 1].map((f) => (
        <mesh key={f} position={[x, y, f * (d / 2 + 0.03)]}>
          <boxGeometry args={[0.12, 0.022, 0.022]} />
          <meshStandardMaterial color={LOOK.hardware} roughness={0.35} metalness={0.75} />
        </mesh>
      ))}
    </>
  )
}

/** A window: a white frame round a pane of tinted glass, in place of the cyan marker box. */
function WindowUnit({ w, h, d, xray }: { w: number; h: number; d: number; xray: boolean }) {
  const f = Math.min(LOOK.frameW, w / 4, h / 4)
  const bars: Array<[number, number, number, number]> = [
    [0, h / 2 - f / 2, w, f], [0, -h / 2 + f / 2, w, f],
    [-w / 2 + f / 2, 0, f, h - 2 * f], [w / 2 - f / 2, 0, f, h - 2 * f],
  ]
  return (
    <>
      {bars.map(([x, y, bw, bh], i) => (
        <mesh key={i} position={[x, y, 0]}>
          <boxGeometry args={[bw, bh, d]} />
          <meshStandardMaterial color={LOOK.frame} roughness={0.5} metalness={0}
            transparent={xray} opacity={xray ? 0.18 : 1} depthWrite={!xray} />
        </mesh>
      ))}
      <mesh>
        <boxGeometry args={[w - 2 * f, h - 2 * f, d / 3]} />
        <meshStandardMaterial color={LOOK.glass} roughness={0.05} metalness={0.3}
          transparent opacity={xray ? 0.1 : LOOK.glassOpacity} depthWrite={false} />
      </mesh>
      {!xray && (
        <mesh>
          <boxGeometry args={[w, h, d]} />
          <meshBasicMaterial visible={false} />
          <Edges color={LOOK.edge} lineWidth={LOOK.edgeWidth} />
        </mesh>
      )}
    </>
  )
}

function dims(obj: PlacedObject) {
  return { ...partSize(obj), color: getCatalogItem(obj.type)?.color ?? '#9ca3af' }
}

export default function PlacedObjectsLayer() {
  const placedObjects = useAppStore((s) => s.placedObjects)
  const updatePlacedObject = useAppStore((s) => s.updatePlacedObject)
  const wizardInputs = useAppStore((s) => s.wizardInputs)
  // The print plane, so a drag can be re-snapped against the walls on it.
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const drawings = useAppStore((s) => s.drawings)
  const selectedObjectId = useFloorplanLocalStore((s) => s.selectedObjectId)
  const detailExplodeId = useFloorplanLocalStore((s) => s.detailExplodeId)
  const selectObjectExclusive = useFloorplanLocalStore((s) => s.selectObjectExclusive)
  const setGestureLock = useFloorplanLocalStore((s) => s.setGestureLock)
  const placeObjectType = useFloorplanLocalStore((s) => s.placeObjectType)
  const editMode = useFloorplanLocalStore((s) => s.editMode)
  const editHover = useFloorplanLocalStore((s) => s.editHover)
  const setEditHover = useFloorplanLocalStore((s) => s.setEditHover)
  /**
   * THE PLAN SYMBOLS ARE NOT DRAWN HERE ANY MORE. See PlanSheet.
   *
   * Jamb marks, swing arcs and window bars used to hang off each object's own
   * group, which is a child of the group this layer EXPLODES. So the drawing of
   * a door flew apart with the door — and a print that explodes is not a print.
   * The sheet has to stay flat and whole underneath, which means its contents
   * cannot live inside anything that moves.
   *
   * They are drawn from the same placed objects, on the sheet's own plane, by
   * PlanSheet — which sits outside every exploding group.
   */

  const ceilingM = useSceneConfig(wizardInputs).wallHeightM
  // Same storey-to-storey rise the walls/decks use, so an object placed on an
  // upper floor sits on THAT floor instead of down at grade.
  const storeyHeight = ceilingM + FLOOR_ASSEMBLY_H

  const [drag, setDrag] = useState<DragState | null>(null)
  /**
   * THE DRAG MOVES THE GROUP, NOT THE WHOLE LAYER.
   *
   * Every pointer move used to call setDrag, which re-rendered every placed
   * object in the building — each one rebuilding its procedural geometry to move
   * ONE box. That is what made nudging a countertop or a door feel choppy: the
   * room around it was being rebuilt on every frame of the gesture.
   *
   * The dragged group is posed directly here instead, and the store is written
   * once, on release. React renders the drag START (the ref has to attach) and
   * the drop; the finger's travel is pure three.js.
   */
  const dragGroup = useRef<THREE.Group | null>(null)
  const dragPose = useRef<{ x: number; z: number; rotationY: number; moved: boolean } | null>(null)
  const dragTarget = useRef<PlacedObject | null>(null)
  // Precision gizmo (edit mode only) — live transform before commit, + its mode.
  const groupRef = useRef<THREE.Group>(null)
  // Double-tap an object to flip its X-ray — quick, no panel/scroll. One detector
  // for the whole layer; the per-object handler calls it. (Walls/floors next.)
  useExplodeChildren(groupRef, 'mep')

  // Each suite layer (entry, passage and patio doors, kitchens, baths) can be
  // laid out of the view on its own — see services/suiteLayers.
  const suiteLayers = useSuiteLayers()
  // The elevator's own layers, and each landing's place in its stack: the
  // bottom one draws the pit and car, the top one the cap and machine.
  const elevatorShow = useUISettingsStore(useShallow((s) => ({
    walls: s.elevatorWallsVisible, steel: s.elevatorSteelVisible, car: s.elevatorCarVisible,
  })))
  const stops = useMemo(() => elevatorStops(placedObjects), [placedObjects])
  // A building too big to draw stick by stick draws its fixtures as blocks
  // (FixtureBlocks), except on the floor you isolate and the one you pick.
  const heavy = useHeavyModel()
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)
  const isolatedRoom = useFloorplanLocalStore((s) => s.isolatedRoom)
  const setIsolatedRoom = useFloorplanLocalStore((s) => s.setIsolatedRoom)

  if (placedObjects.length === 0) return null

  /**
   * TAP A PART TO SEE IT ON ITS OWN — the detail rung. Once a suite or a room
   * is cut out, a tap on anything in it (a tub, a door, a bulkhead, a
   * sprinkler head) cuts down to that part, the way a callout bubble on a
   * plan sends you to its detail. Out of edit mode only: in edit mode a tap
   * picks the thing up to move it. A click, not a press, so starting to orbit
   * with a finger on a part does not count. The ray also hits parts the cut
   * has hidden, so only a hit inside the cut is taken.
   */
  const pickPart = (e: ThreeEvent<MouseEvent>, obj: PlacedObject) => {
    if (editMode || placeObjectType || !isolatedRoom) return
    if ((obj.level ?? 0) !== isolatedRoom.level || !sectionKeeps(e.point)) return
    e.stopPropagation()
    if (isolatedRoom.kind === 'part' && isolatedRoom.objectId === obj.id) return
    // From one part to the next, the way back stays the suite or room.
    const parent = isolatedRoom.kind === 'part' ? isolatedRoom.parent : isolatedRoom
    if (!parent) return
    setIsolatedRoom({
      id: `part:${obj.id}`, level: parent.level, rect: parent.rect,
      label: partLabel(obj), kind: 'part', objectId: obj.id, parent,
    })
  }

  const shown = allSuiteLayersOn(suiteLayers) ? placedObjects : placedObjects.filter((o) => objectShown(o, suiteLayers))
  const asBlock = (o: PlacedObject) => heavy
    && o.type !== 'door' && o.type !== 'window' && o.type !== 'stairs' && o.type !== 'elevator' && o.type !== 'parkade-ramp'
    && o.id !== selectedObjectId && o.id !== detailExplodeId && !o.transparent
    && (isolatedFloor === null || (o.level ?? 0) !== isolatedFloor)
  const blocks = heavy ? shown.filter(asBlock) : []
  const detailed = blocks.length ? shown.filter((o) => !asBlock(o)) : shown

  const select = (id: string) => {
    selectObjectExclusive(id)
  }

  const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
  const planTransform: PlanTransform | null = drawing
    ? {
        position: overlay.position,
        scale: overlay.scale,
        rotationDeg: overlay.rotationDeg,
        imageWidth: drawing.rasterWidth ?? 1400,
        imageHeight: drawing.rasterHeight ?? 900,
      }
    : null

  /**
   * Where a dragged object comes to rest.
   *
   * Wall-mounted things (doors, windows, outlets, switches) are re-snapped and
   * re-oriented against the walls on their own storey, because a door that does
   * not line up with its wall is simply wrong. Furniture is not re-oriented: a
   * sofa you turned to face the window stays turned, and nudging it across the
   * room must not spin it back. Everything gets its pixel position rewritten,
   * because that is what the framing and boarding layers read.
   */
  const dropPose = (obj: PlacedObject, x: number, z: number): Partial<PlacedObject> => {
    if (!drawing || !planTransform) return { x, z }
    const level = obj.level ?? 0
    const onLevel = (w: { level?: number }) => (w.level ?? 0) === level
    const walls = drawing.parsedWalls
    const wallMounted = isWallMountedType(obj.type)
    const detected = walls.filter((w) => w.source !== 'user' && onLevel(w)) as PlanWall[]
    const pose = placementPose({
      x, z,
      transform: planTransform,
      tracedWalls: walls.filter((w) => w.source === 'user' && onLevel(w)) as PlanWall[],
      // Same last-resort tier as placement: a practice preset carries no walls,
      // only rooms, and a door dragged there must still find the line.
      detectedWalls: detected.length > 0 ? detected : roomEdgeWalls(drawing.parsedRooms ?? []),
      wallMounted,
      // No wall near enough to have an opinion → keep the angle it already has.
      // A drag must never quietly spin something back to due north.
      fallbackYaw: obj.rotationY,
    })
    const moved = { x: pose.x, z: pose.z, pxX: pose.pxX, pxY: pose.pxY }
    return wallMounted ? { ...moved, rotationY: pose.rotationY } : moved
  }

  /**
   * SELECT AND PICK UP IN ONE PRESS.
   *
   * It used to take a tap to select and then a SECOND press before the drag
   * would do anything, so the first drag after picking something up was dead —
   * which reads as "it won't move". One press now selects and starts the drag;
   * a press that never moves is still just a selection, decided on release.
   */
  const beginDrag = (e: ThreeEvent<PointerEvent>, obj: PlacedObject, kind: 'move' | 'rotate') => {
    e.stopPropagation()
    select(obj.id)
    dragTarget.current = obj
    dragPose.current = null
    setDrag({ id: obj.id, kind, x: obj.x, z: obj.z, rotationY: obj.rotationY, moved: false })
    setGestureLock(true)
  }

  const onPlaneMove = (e: ThreeEvent<PointerEvent>) => {
    if (!drag) return
    e.stopPropagation()
    const obj = dragTarget.current
    if (!obj) return
    if (drag.kind === 'move') {
      dragPose.current = { x: e.point.x, z: e.point.z, rotationY: obj.rotationY, moved: true }
      dragGroup.current?.position.set(e.point.x, (obj.level ?? 0) * storeyHeight, e.point.z)
    } else {
      const yaw = Math.atan2(e.point.x - obj.x, e.point.z - obj.z)
      dragPose.current = { x: obj.x, z: obj.z, rotationY: yaw, moved: true }
      if (dragGroup.current) dragGroup.current.rotation.y = yaw
    }
  }

  const endDrag = (e: ThreeEvent<PointerEvent>) => {
    if (!drag) return
    e.stopPropagation()
    const pose = dragPose.current
    const obj = dragTarget.current
    if (pose?.moved) {
      if (drag.kind === 'move') {
        updatePlacedObject(drag.id, obj ? dropPose(obj, pose.x, pose.z) : { x: pose.x, z: pose.z })
      } else {
        // An explicit rotate is the user overruling the wall, so the angle is
        // taken as given — but the object has not moved, so its pixel position
        // is still correct and nothing else needs rewriting.
        updatePlacedObject(drag.id, { rotationY: pose.rotationY })
      }
    } else {
      select(drag.id)   // a tap (no movement) just selects → opens the editor
    }
    dragPose.current = null
    dragTarget.current = null
    setDrag(null)
    setGestureLock(false)
  }


  return (
    <group name="placed-objects" ref={groupRef}>
      {/* Transforms are driven by the edit rail (WorkspaceLayout) — buttons that
          do what they say, not handles floating over the model. */}

      {/* Invisible ground catcher — only active while dragging, so moves/rotates
          continue even when the pointer leaves the object box. */}
      {drag && (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.001, 0]}
          onPointerMove={onPlaneMove}
          onPointerUp={endDrag}
          onPointerLeave={endDrag}
        >
          <planeGeometry args={[2000, 2000]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
      {blocks.length > 0 && (
        <FixtureBlocks objs={blocks} storeyHeight={storeyHeight} ceilingM={ceilingM} onPick={(id) => select(id)} />
      )}
      {detailed.map((obj) => {
        // The dragged group is posed imperatively (see dragPose), so the render
        // never re-poses the whole layer for one finger's travel.
        const live = obj
        const { w, d, h, color } = dims(live)
        const selected = obj.id === selectedObjectId
        const editHovered = editMode && editHover?.kind === 'object' && editHover.id === obj.id
        // Doors/windows aren't furniture boxes — they're cut into the wall by
        // BuildingModel. Here they show only as a thin translucent opening
        // marker that stays selectable/draggable to reposition the cut.
        const isOpening = obj.type === 'door' || obj.type === 'window'
        /**
         * A GARAGE DOOR IS NOT A BIG DOOR.
         *
         * It is a sectional overhead: horizontal panels on rollers in a track,
         * lifted by a motor and parked flat against the garage ceiling. It has
         * no hinge, no leaf, and no arc — so drawing a quarter-circle swing on
         * a nine-foot opening is not a stylised symbol, it is the wrong thing.
         *
         * Detected by WIDTH rather than a separate catalog type, because width
         * is what actually decides it: no hinged residential door is 7ft wide,
         * and every vehicle opening is. That also means existing plans and any
         * door the user widens become overheads on their own, with no new type
         * to pick and nothing to migrate.
         */
        // The door's Type decides first (services/doorStyle); width only for a
        // door with no Type set, which is what the two notes here describe.
        const style = doorStyle(obj)
        const isOverheadDoor = style === 'garage'
        /**
         * A FIVE-FOOT OPENING IS NOT A FIVE-FOOT DOOR.
         *
         * The widest single leaf anyone hangs is 36in — past that the opening
         * takes a PAIR, hinged at opposite jambs and meeting at a reveal down
         * the middle. Detection happily reports doors up to 1800mm, and every
         * one of those was being drawn as one enormous slab: a thing that does
         * not exist in a house, sitting in the middle of the finished model.
         *
         * Keyed off width for the same reason the overhead is: width is what
         * actually decides it on site, so wide openings already in a plan fix
         * themselves with no new type to pick.
         */
        const isDoubleDoor = style === 'double'
        const boxD = isOpening ? 0.06 : d
        // A door is its slab's colour, not the catalogue's marker amber (see services/openingLook).
        const slab = obj.type === 'door' ? doorColour(obj, style) : color
        const xr = !!obj.transparent
        // Windows sit at their sill height; electrical devices mount on the
        // wall/ceiling at a standard height; everything else sits on the floor.
        const mountY = partCentreY(obj, h, ceilingM)
        const model = isOpening ? null : (
          <ObjectModel
            type={obj.type} w={w} h={h} d={d} color={color} subtype={obj.subtype}
            stair={{ treadM: obj.treadM, widthM: obj.stairWidthM, targetRiserM: obj.targetRiserM, landingM: obj.landingM }}
            elevator={obj.type === 'elevator' ? { storeyM: storeyHeight, ...(stops.get(obj.id) ?? { bottom: true, top: true }), show: elevatorShow } : undefined}
            storeyM={obj.type === 'standpipe' ? storeyHeight : undefined}
          />
        )
        return (
          <group key={obj.id} ref={drag?.id === obj.id ? dragGroup : undefined}
            // Its floor, so pulling the building apart lifts it with that floor's walls.
            userData={{ level: obj.level ?? 0 }}
            position={[live.x, (obj.level ?? 0) * storeyHeight, live.z]} rotation={[0, live.rotationY, 0]}>
            <group
              position={[0, mountY, 0]}
              userData={{ info: obj.label ?? obj.type, pick: { key: `object:${obj.id}`, select: () => select(obj.id) } }}
              onPointerDown={(e) => {
                // In place mode the floorplan handles the next click — don't steal it.
                if (placeObjectType) return
                // EDIT MODE ONLY, like every other component. Objects were the one
                // type you could select and drag with edit mode off, which is why
                // the mode felt meaningless: you could shove the furniture around
                // while just looking at the model.
                if (!editMode) return
                // Tap again to go deeper: this tap may be for the wall behind.
                if (!tapCycle.mine(e, `object:${obj.id}`)) return
                beginDrag(e, obj, 'move')
              }}
              onClick={(e) => pickPart(e, obj)}
              onPointerOver={editMode ? (e) => { e.stopPropagation(); setEditHover({ kind: 'object', id: obj.id }) } : undefined}
              onPointerOut={editMode ? () => setEditHover(null) : undefined}
            >
              {/* Procedural product model for any real object (ObjectModel itself
                  boxes-out types without a dedicated shape); only door/window
                  openings use the thin translucent marker box below. The X-ray
                  wrapper makes the whole model see-through when toggled. */}
              {!isOpening && model ? (
                <XRay on={!!obj.transparent}>
                  <DetailExplode amount={obj.id === detailExplodeId ? 0.7 : 0}>{model}</DetailExplode>
                </XRay>
              ) : (
                <group>
                  {/* Sectional overhead: four panels with a reveal between them,
                      which is what makes it read as a garage door from outside
                      rather than a slab in a big hole. */}
                  {isOverheadDoor ? (
                    Array.from({ length: 4 }, (_, i) => {
                      const ph = h / 4
                      return (
                        <mesh key={i} position={[0, -h / 2 + ph * (i + 0.5), 0]}>
                          <boxGeometry args={[w, ph * 0.94, boxD]} />
                          <meshStandardMaterial
                            color={slab}
                            roughness={0.5}
                            metalness={0.15}
                            transparent={xr}
                            opacity={xr ? 0.18 : 1}
                            depthWrite={!xr}
                          />
                          {!xr && <Edges color={LOOK.edge} lineWidth={LOOK.edgeWidth} />}
                        </mesh>
                      )
                    })
                  ) : style === 'patio' || style === 'bypass' || style === 'bifold' ? (
                    <DoorLeaves style={style} w={w} h={h} d={boxD} color={slab}
                      xray={!!obj.transparent} hand={obj.swing ?? 'left'} />
                  ) : isDoubleDoor ? (
                    // Two leaves, each half the opening, with a reveal where
                    // they meet — the pair reads as a pair from any angle.
                    // Picked, both stand part open, so the swing shows.
                    [-1, 1].map((side) => (
                      <group key={side} position={[(side * w) / 2, 0, 0]}
                        rotation={[0, selected ? side * swingFace(obj) * DOOR_AJAR : 0, 0]}>
                      <mesh position={[(-side * w) / 4, 0, 0]}>
                        <boxGeometry args={[w / 2 - 0.012, h, boxD]} />
                        <meshStandardMaterial
                          color={slab}
                          roughness={0.55}
                          metalness={0}
                          transparent={xr}
                          opacity={xr ? 0.18 : 1}
                          depthWrite={!xr}
                        />
                        {!xr && <Edges color={LOOK.edge} lineWidth={LOOK.edgeWidth} />}
                      </mesh>
                      {!xr && <DoorLever x={-side * (w / 2 - 0.07)} y={0.91 - h / 2} d={boxD} />}
                      </group>
                    ))
                  ) : style === 'single' ? (
                    // A hinged leaf. Picked, it stands part open on its hinges,
                    // so the hand and the swing you set are there to see: the
                    // flat slab looked the same whichever way the door went.
                    <group position={[(hingeSide(obj) * w) / 2, 0, 0]}
                      rotation={[0, selected ? hingeSide(obj) * swingFace(obj) * DOOR_AJAR : 0, 0]}>
                      <mesh position={[(-hingeSide(obj) * w) / 2, 0, 0]} castShadow={false} receiveShadow={false}>
                        <boxGeometry args={[w, h, boxD]} />
                        <meshStandardMaterial
                          color={slab}
                          roughness={0.55}
                          metalness={0}
                          transparent={xr}
                          opacity={xr ? 0.18 : 1}
                          depthWrite={!xr}
                        />
                        {!xr && <Edges color={LOOK.edge} lineWidth={LOOK.edgeWidth} />}
                      </mesh>
                      {!xr && <DoorLever x={-hingeSide(obj) * (w - 0.07)} y={0.91 - h / 2} d={boxD} />}
                    </group>
                  ) : obj.type === 'window' ? (
                    <WindowUnit w={w} h={h} d={boxD} xray={xr} />
                  ) : (
                    <mesh castShadow={!isOpening} receiveShadow={!isOpening}>
                      <boxGeometry args={[w, h, boxD]} />
                      <meshStandardMaterial
                        color={isOpening ? slab : color}
                        roughness={0.55}
                        metalness={0}
                        transparent={!!obj.transparent}
                        opacity={obj.transparent ? 0.18 : 1}
                        // Openings MUST write depth or a wall wins every depth test and
                        // hides the door/window from all but a straight-down view (the
                        // "disappears through a wall" bug). Only X-ray'd objects skip it.
                        depthWrite={!obj.transparent}
                      />
                      {/* An opening is a thin panel — edge-on from the top-down plan
                          view it collapses to a line, so a bold outline keeps it reading
                          from any angle even when the face is edge-on. */}
                      {isOpening && !obj.transparent && <Edges color={LOOK.edge} lineWidth={LOOK.edgeWidth} />}
                    </mesh>
                  )}
                </group>
              )}
              {/* Selection outline — an invisible bounding box carrying the edges.
                  Amber when selected; cyan when hovered in edit mode. */}
              {(selected || editHovered) && (
                <mesh>
                  <boxGeometry args={[w, h, boxD]} />
                  <meshBasicMaterial visible={false} />
                  <Edges color={selected ? '#facc15' : '#22d3ee'} lineWidth={2} />
                </mesh>
              )}
            </group>

            {/* Door plan symbol — jambs marking the opening + the swing leaf and
                its quarter-circle arc, drawn FLAT on the floor so the door reads
                from straight overhead (the vertical panel above is edge-on and
                invisible top-down). Bold + opaque so it never looks "missing". */}
            {/* THE TRACKS, as real hardware rather than a plan annotation — so
                they show whether or not the print is up. A sectional door does
                not lift straight and it does not swing: it runs up the jamb,
                round a radius bend at the head, and then back HORIZONTALLY
                along the garage ceiling, which is where the door ends up
                parked. Drawing the bend is what makes the mechanism legible;
                two straight rails would just look like posts. */}
            {isOverheadDoor && (() => {
              const railX = w / 2 - 0.07
              const R = 0.34                       // radius of the bend at the head
              const back = Math.max(h * 0.95, 2.0) // horizontal run, about the door's own height
              const pts: [number, number, number][] = []
              // Up the jamb.
              pts.push([0, 0.02, 0], [0, h - R, 0])
              // Quarter turn from vertical to horizontal, centred at (h-R, R).
              const N = 10
              for (let i = 1; i <= N; i++) {
                const t = (i / N) * (Math.PI / 2)
                pts.push([0, h - R + R * Math.sin(t), R - R * Math.cos(t)])
              }
              // Back along the ceiling.
              pts.push([0, h, back])
              const shift = (xs: number): [number, number, number][] =>
                pts.map(([, y, z]) => [xs, y, z] as [number, number, number])
              return (
                <>
                  <Line points={shift(-railX)} color="#94a3b8" lineWidth={2.5} />
                  <Line points={shift(railX)} color="#94a3b8" lineWidth={2.5} />
                </>
              )
            })()}

            {/* Rotate handle — a small knob in front of the object. */}
            {selected && !placeObjectType && (
              <mesh
                position={[0, mountY, d / 2 + 0.4]}
                onPointerDown={(e) => beginDrag(e, obj, 'rotate')}
              >
                <sphereGeometry args={[0.14, 16, 16]} />
                <meshBasicMaterial color="#f472b6" />
              </mesh>
            )}
          </group>
        )
      })}
    </group>
  )
}
