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
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { Edges, Html, Line } from '@react-three/drei'
import { useExplodeChildren } from './explodeRuntime'
import { useAppStore } from '../../store/useAppStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { useCeilingOff } from './useViewedFloor'
import { stairMaterialOf } from '../../services/stairs'
import { getCatalogItem, isWallMountedType } from '../../data/objectCatalog'
import { partCentreY, partLabel, partSize } from '../../services/partDetail'
import { sectionKeeps } from './sectionCut'
import { placementPose, roomEdgeWalls, toWorldWalls, backToWall, snapTurn, WALL_BACKED, type PlanTransform, type PlanWall } from '../../services/planPlacement'
import { snapSize, isStock, STOCK_SIZES_IN } from '../../data/stockSizes'
import { formatFeetInches } from '../../services/unitConverter'
import pw from './PieceWidget.module.css'
import ObjectModel from './ObjectModels'
import DoorLeaves from './DoorLeaves'
import WindowUnit from './WindowUnit'
import { GLASS, leafColor, OPENING_EDGE } from './openingFinish'
import { doorStyle, isBalconyDoor } from '../../services/doorStyle'
import { hingeSide, swingFace } from '../../services/doorSwing'
import { useSceneConfig } from '../../store/useSceneConfig'
import { FLOOR_ASSEMBLY_H } from '../../services/framingGeometry'
import type { PlacedObject } from '../../types'
import { useHeavyModel } from './useMergedDisplay'
import { useSuiteLayers } from './useSuiteLayers'
import { objectShown, allSuiteLayersOn } from '../../services/suiteLayers'
import FixtureBlocks from './FixtureBlocks'
import { useConfigStore } from '../../store/useConfigStore'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { elevatorStops } from '../../services/elevatorShaft'

interface DragState {
  id: string
  kind: 'move' | 'rotate' | 'size'
  /** For a stretch: which handle. x / z pull one side (the other stays put);
   *  both is a corner, bigger or smaller all over about the centre. */
  axis?: 'x' | 'z' | 'both'
  sign?: 1 | -1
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

function dims(obj: PlacedObject) {
  return { ...partSize(obj), color: getCatalogItem(obj.type)?.color ?? '#9ca3af' }
}

/**
 * THE PIECE WIDGET (Mitchell, 26 Dec 2026: "we need a widget" that moves,
 * turns and resizes the piece, and is easy to use).
 *
 * The old drei gizmo was taken out because its arrows and rings were too thin
 * to hit on a phone and sat inside the model. This one is drawn on the floor
 * AROUND the piece, outside its footprint, and drawn over everything so the
 * model can never bury it:
 *
 *   • drag the piece itself to move it (as before);
 *   • drag the ring round it to turn it, snapping every 15 degrees and square
 *     to a nearby wall, so nothing comes out a few degrees crooked;
 *   • drag a side handle to stretch it that way (the opposite side stays put),
 *     or a corner handle to make it bigger or smaller all over. Fixtures that
 *     come in stock sizes (tubs, showers, vanities, toilets) step between real
 *     sizes; everything else stretches an inch at a time (data/stockSizes);
 *   • the bar under it turns it 90 degrees a tap, either way, and shows its size.
 *
 * Readouts are plain text, no plate. The widget is sized in screen pixels, not
 * metres (widgetGeom): on a phone plan a whole room is a few hundred pixels, so
 * a toilet is a thumbnail and a 0.2 m handle is a speck. Every hit area is at
 * least 44 px across whatever the zoom, and the bar's buttons are 48 px.
 */
const WIDGET_SKIP = new Set(['stairs', 'elevator', 'parkade-ramp', 'front-entry', 'entry-canopy', 'parkade-entrance'])
const widgetFor = (o: PlacedObject) => !isWallMountedType(o.type) && !WIDGET_SKIP.has(o.type) && o.type !== 'door' && o.type !== 'window'
const ACCENT = '#38bdf8'
/** How far outside the piece's edge its stretch handles sit, at the least. */
const HANDLE_GAP = 0.14
/** Screen travel before a press on a piece counts as a drag (a finger wobbles). */
const DRAG_SLOP_PX = 8
/**
 * THE WIDGET'S SIZES, from how many pixels a metre is on screen right now (k).
 * Each part has a floor in metres for close up, and a size in pixels for far
 * out, and takes the bigger: handles 44 px round, the ring clear of them.
 */
function widgetGeom(type: string, w: number, d: number, k: number) {
  const px = (n: number) => n / Math.max(k, 1e-3)
  const gap = Math.max(HANDLE_GAP, px(20))
  const hit = Math.max(0.2, px(22))
  const hx = w / 2 + gap, hz = d / 2 + gap
  const corners = !isStock(type, 'w') && !isStock(type, 'd')
  const reach = corners ? Math.hypot(hx, hz) : Math.max(hx, hz)
  const R = Math.max(Math.hypot(w, d) / 2 + 0.45, reach + hit + px(14))
  return {
    gap, hit, hx, hz, corners, R,
    tube: Math.max(0.18, px(14)), mark: Math.max(0.1, px(11)), notch: Math.max(0.07, px(6)),
    // A piece smaller than a fingertip on screen gets a fat target inside the
    // ring to pick it up and move it by.
    grab: Math.min(w, d) * k < 48,
    below: px(18),
  }
}
/** The bar's spot on screen, held inside the edges so it never runs off a side
 *  or under the bottom bar when the piece is against a wall. */
const barAt = new THREE.Vector3()
function keepBarOnScreen(el: THREE.Object3D, camera: THREE.Camera, size: { width: number; height: number }): number[] {
  barAt.setFromMatrixPosition(el.matrixWorld).project(camera)
  const x = (barAt.x * 0.5 + 0.5) * size.width, y = (-barAt.y * 0.5 + 0.5) * size.height
  const half = 130
  return [Math.min(Math.max(x, half + 8), size.width - half - 8), Math.min(Math.max(y, 90), size.height - 130)]
}
/** Pixels per metre on screen at a point, kept in state only when it moves enough to matter. */
function usePxPerM(at: { x: number; y: number; z: number } | null): number {
  const [k, setK] = useState(60)
  const v = useRef(new THREE.Vector3())
  useFrame((st) => {
    if (!at) return
    v.current.set(at.x, at.y, at.z)
    const f = st.viewport.getCurrentViewport(st.camera, v.current).factor
    if (f > 0 && Math.abs(f - k) / k > 0.08) setK(f)
  })
  return k
}
const STOCK_COUNT = (type: string, axis: 'w' | 'd') => (STOCK_SIZES_IN[type]?.[axis]?.length ?? 0)
/** A ring of points on the floor, for the turn ring. */
function ringPoints(r: number, y: number, n = 72): [number, number, number][] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = (i / n) * Math.PI * 2
    return [Math.cos(t) * r, y, Math.sin(t) * r] as [number, number, number]
  })
}
function lengthText(m: number, metric: boolean): string {
  return metric ? `${Math.round(m * 100)} cm` : formatFeetInches(m / 0.0254, 1).replace(/^0' /, '')
}

/** One stretch handle: a small mark on the floor, a fat invisible target round it. */
function SizeHandle({ pos, corner, mark, hit, onDown }: { pos: [number, number, number]; corner: boolean; mark: number; hit: number; onDown: (e: ThreeEvent<PointerEvent>) => void }) {
  const m = corner ? mark * 1.15 : mark
  return (
    <group position={pos}>
      <mesh rotation={[-Math.PI / 2, 0, corner ? 0 : Math.PI / 4]} renderOrder={20}>
        <planeGeometry args={[m, m]} />
        <meshBasicMaterial color={corner ? '#f8fafc' : ACCENT} depthTest={false} transparent />
      </mesh>
      <mesh onPointerDown={onDown}>
        <sphereGeometry args={[hit, 10, 8]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  )
}

/** The widget on the floor round the selected piece: turn ring, front notch, stretch handles. */
function PieceRing({ type, w, d, k, onTurn, onSize, onGrab }: {
  type: string; w: number; d: number; k: number
  onTurn: (e: ThreeEvent<PointerEvent>) => void
  onSize: (e: ThreeEvent<PointerEvent>, axis: 'x' | 'z' | 'both', sign: 1 | -1) => void
  onGrab: (e: ThreeEvent<PointerEvent>) => void
}) {
  const g = widgetGeom(type, w, d, k)
  const { R, hx, hz } = g
  const y = 0.03
  const stockD = isStock(type, 'd')
  const handles: [string, [number, number, number], 'x' | 'z' | 'both', 1 | -1, boolean][] = [
    ['xp', [hx, y, 0], 'x', 1, false],
    ['xn', [-hx, y, 0], 'x', -1, false],
  ]
  // A stock depth with one size (a vanity) has nothing to pull to.
  if (!(stockD && STOCK_COUNT(type, 'd') < 2)) handles.push(['zp', [0, y, hz], 'z', 1, false], ['zn', [0, y, -hz], 'z', -1, false])
  // Corners make it bigger or smaller all over; not for stock fixtures.
  if (g.corners) for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) handles.push([`c${a}${b}`, [a * hx, y, b * hz], 'both', 1, true])
  return (
    <group>
      <Line points={ringPoints(R, y)} color={ACCENT} lineWidth={2} transparent opacity={0.9} depthTest={false} renderOrder={20} />
      {/* The ring takes the finger anywhere round it. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]} onPointerDown={onTurn}>
        <torusGeometry args={[R, g.tube, 6, 48]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {/* A notch on the ring at the piece's front, so you can see which way it faces. */}
      <mesh position={[0, y, R]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={21}>
        <circleGeometry args={[g.notch, 20]} />
        <meshBasicMaterial color={ACCENT} depthTest={false} transparent />
      </mesh>
      {/* A thumbnail-sized piece: the inside of the ring picks it up too. */}
      {g.grab && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} onPointerDown={onGrab}>
          <circleGeometry args={[Math.max(0.05, R - g.tube * 1.2), 32]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
      {handles.map(([key, pos, axis, sign, corner]) => (
        <SizeHandle key={key} pos={pos} corner={corner} mark={g.mark} hit={g.hit} onDown={(e) => onSize(e, axis, sign)} />
      ))}
    </group>
  )
}

/**
 * PIECES ON THE PLAN. The built model is hidden in plan view (ModelViewer), and
 * this layer went with it, so a tub placed while drawing walls landed nowhere
 * you could see, pick or turn. In plan view a second copy of the layer is drawn
 * outside that group (`plan`): the furniture and fixtures, seen from straight
 * above, each one pickable with its widget. Doors and windows stay off it,
 * because PlanSheet draws those as symbols.
 *
 * EVERY PIECE GETS ITS OUTLINE in plan ink as well. Seen from straight above on
 * the dark sheet, a dark piece (a TV, a black counter top, a stove) was the
 * colour of the sheet and read as gone, and the ceiling lights and fans were
 * left off the plan altogether, so they only turned up once the plan was
 * framed. The outline is drawn over everything, solid for what stands on the
 * floor and dashed for what hangs overhead (upper cabinets, a hood, ceiling
 * fixtures, a bulkhead), as a drafter draws them.
 */
const PLAN_SKIP = new Set(['door', 'window'])
/** On the plan, a bulkhead is its dashed outline only: its box would lid the room under it. */
const PLAN_OUTLINE_ONLY = new Set(['bulkhead'])
const OVERHEAD = new Set(['upper-cabinet', 'range-hood', 'ceiling-light', 'recessed-light', 'exhaust-fan', 'light-box', 'bulkhead'])
const PLAN_INK = '#a9c6f0'
/** A piece's footprint on the plan, in its own axes, over everything. Drawn at
 *  the piece's top, so the plan camera's perspective puts it on the edges you see. */
function PlanOutline({ w, d, top, dashed }: { w: number; d: number; top: number; dashed: boolean }) {
  const x = w / 2, z = d / 2, y = top + 0.01
  const pts: [number, number, number][] = [[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z], [-x, y, -z]]
  return (
    <Line points={pts} color={PLAN_INK} lineWidth={1.6} depthTest={false} renderOrder={15}
      dashed={dashed} dashSize={0.12} gapSize={0.08} transparent opacity={0.95} />
  )
}

export default function PlacedObjectsLayer({ plan = false }: { plan?: boolean } = {}) {
  const allPlaced = useAppStore((s) => s.placedObjects)
  const placedObjects = useMemo(() => (plan ? allPlaced.filter((o) => !PLAN_SKIP.has(o.type) && !PLAN_OUTLINE_ONLY.has(o.type)) : allPlaced), [plan, allPlaced])
  const outlineOnly = useMemo(() => (plan ? allPlaced.filter((o) => PLAN_OUTLINE_ONLY.has(o.type)) : []), [plan, allPlaced])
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
  const planView = useFloorplanLocalStore((s) => s.planView)
  // On the plan, picking a piece IS the edit: there is no 3D edit mode to be in
  // while drawing. The hidden 3D copy stands down while the plan copy is up.
  const editMode = useFloorplanLocalStore((s) => s.editMode) || plan
  const widgetOn = plan || !planView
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
  // The same drag, for the release. A quick tap can let go before the catcher
  // below has even mounted, which left the piece stuck to the next finger move;
  // so a release anywhere on the page ends it too (beginDrag), and that reads
  // this, not the render it was set up in.
  const dragRef = useRef<DragState | null>(null)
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
  /**
   * A TAP IS NOT A MOVE, AND THE PIECE KEEPS ITS GRIP.
   *
   * The drag counted as moved on the very first pointer move, and a finger
   * always wobbles a pixel or two, so tapping a piece to select it dropped it
   * with its centre under the finger and wrote an undo step. The press point is
   * kept now: nothing moves until the finger has travelled DRAG_SLOP_PX on the
   * screen, and then the piece moves by how far the finger went, from wherever
   * it was grabbed, instead of jumping its centre to the finger. The turn ring
   * works the same way: it turns by how far the finger went round, not to
   * wherever on the ring it was pressed.
   */
  const pressRef = useRef<{ pid: number; sx: number; sy: number; px: number | null; pz: number | null; ang: number | null; live: boolean } | null>(null)
  // The live readout while turning or stretching, written straight to the DOM
  // like the pose, so the finger's travel re-renders nothing.
  const readoutRef = useRef<HTMLSpanElement | null>(null)
  const sizePose = useRef<{ w: number; d: number; h: number; cx: number; cz: number } | null>(null)
  const metric = useConfigStore((s) => s.activeUnit === 'mm' || s.activeUnit === 'cm' || s.activeUnit === 'm')
  // How big a metre is on screen at the picked piece, for the widget's sizes.
  const picked = useMemo(() => placedObjects.find((o) => o.id === selectedObjectId) ?? null, [placedObjects, selectedObjectId])
  const pxPerM = usePxPerM(picked ? { x: picked.x, y: 0, z: picked.z } : null)
  // The handle gap the drag started with, so the stretch matches the mark.
  const gapRef = useRef(HANDLE_GAP)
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
    furring: s.elevatorFurringVisible,
  })))
  // A wood wall is framed round the shaft on a storey of suites; in the parkade
  // (below grade, and the podium storey at grade) the block is left bare.
  const podiumParkade = useConfigStore((s) => s.buildType === 'residential-multi' && s.mfPodium)
  const furredAt = (level: number) => level >= 0 && !(podiumParkade && level === 0)
  const stops = useMemo(() => elevatorStops(placedObjects), [placedObjects])
  // A building too big to draw stick by stick draws its fixtures as blocks
  // (FixtureBlocks), except on the floor you isolate and the one you pick.
  const heavy = useHeavyModel()
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)
  const ceilingOff = useCeilingOff()
  const isolatedRoom = useFloorplanLocalStore((s) => s.isolatedRoom)
  const setIsolatedRoom = useFloorplanLocalStore((s) => s.setIsolatedRoom)

  if (placedObjects.length === 0 && outlineOnly.length === 0) return null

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

  const layered = allSuiteLayersOn(suiteLayers) ? placedObjects : placedObjects.filter((o) => objectShown(o, suiteLayers))
  // A bulkhead is part of the ceiling: off with it, or it lids the kitchen and
  // the bath under it. The one you picked stays.
  const shown = ceilingOff
    ? layered.filter((o) => o.type !== 'bulkhead' || o.id === selectedObjectId || o.id === isolatedRoom?.objectId)
    : layered
  const asBlock = (o: PlacedObject) => heavy
    && o.type !== 'door' && o.type !== 'window' && o.type !== 'stairs' && o.type !== 'elevator' && o.type !== 'parkade-ramp' && o.type !== 'front-entry'
    && o.id !== selectedObjectId && o.id !== detailExplodeId && !o.transparent
    && (isolatedFloor === null || (o.level ?? 0) !== isolatedFloor)
    && o.type !== 'entry-canopy'
  const blocks = heavy ? shown.filter(asBlock) : []
  const detailed = blocks.length ? shown.filter((o) => !asBlock(o)) : shown

  const select = (id: string) => {
    selectObjectExclusive(id)
    // On the plan the widget is the edit; the full card waits on its More mark,
    // so a tap does not throw a card over half the drawing.
    if (plan) useFloorplanLocalStore.setState({ activePanel: null })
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
  /** The walls on an object's storey, in world space, yours first. */
  const wallsNear = (obj: PlacedObject) => {
    if (!drawing || !planTransform) return []
    const level = obj.level ?? 0
    const on = (w: { level?: number }) => (w.level ?? 0) === level
    const traced = drawing.parsedWalls.filter((w) => w.source === 'user' && on(w)) as PlanWall[]
    const detected = drawing.parsedWalls.filter((w) => w.source !== 'user' && on(w)) as PlanWall[]
    return toWorldWalls(planTransform, traced.length ? traced : detected)
  }
  const dropPose = (obj: PlacedObject, x: number, z: number, flush = true): Partial<PlacedObject> => {
    if (!drawing || !planTransform) return { x, z }
    // BACK TO THE WALL: a piece that stands against a wall in real life, let go
    // near one, slides flush with its back on it (services/planPlacement).
    if (flush && WALL_BACKED.has(obj.type)) {
      const b = backToWall(x, z, partSize(obj).d, wallsNear(obj))
      if (b) {
        const at = dropPose(obj, b.x, b.z, false)
        return { ...at, x: b.x, z: b.z, rotationY: b.rotationY }
      }
    }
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
  const startDrag = (d: DragState) => {
    dragRef.current = d
    setDrag(d)
    // ONE FINGER OWNS THE DRAG. A second finger used to drag the piece too, and
    // lifting either one ended it. Now only the finger that picked the piece up
    // moves it or lets it go; a second finger coming down means the user is
    // reaching for the view, so the drag is called off, the piece goes back
    // where it was, nothing is written, and the next pinch moves the camera.
    const pid = pressRef.current?.pid
    const done = () => {
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      window.removeEventListener('pointerdown', second, true)
    }
    const up = (ev: PointerEvent) => {
      if (pid != null && ev.pointerId !== pid) return
      done()
      endDrag()
    }
    const second = (ev: PointerEvent) => {
      if (pid == null || ev.pointerId === pid || ev.pointerType !== 'touch') return
      done()
      cancelDrag()
    }
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    window.addEventListener('pointerdown', second, true)
  }

  /** Call the drag off: the piece goes back to where it was and nothing is written. */
  const cancelDrag = () => {
    const obj = dragTarget.current
    if (!dragRef.current) return
    dragRef.current = null
    if (dragGroup.current && obj) {
      dragGroup.current.position.set(obj.x, (obj.level ?? 0) * storeyHeight, obj.z)
      dragGroup.current.rotation.y = obj.rotationY
      dragGroup.current.scale.set(1, 1, 1)
    }
    sizePose.current = null
    dragPose.current = null
    dragTarget.current = null
    pressRef.current = null
    setDrag(null)
    setGestureLock(false)
  }

  const beginDrag = (e: ThreeEvent<PointerEvent>, obj: PlacedObject, kind: 'move' | 'rotate') => {
    e.stopPropagation()
    select(obj.id)
    dragTarget.current = obj
    dragPose.current = null
    pressRef.current = { pid: e.nativeEvent.pointerId, sx: e.nativeEvent.clientX, sy: e.nativeEvent.clientY, px: null, pz: null, ang: null, live: false }
    startDrag({ id: obj.id, kind, x: obj.x, z: obj.z, rotationY: obj.rotationY, moved: false })
    setGestureLock(true)
  }

  const beginSize = (e: ThreeEvent<PointerEvent>, obj: PlacedObject, axis: 'x' | 'z' | 'both', sign: 1 | -1) => {
    e.stopPropagation()
    gapRef.current = widgetGeom(obj.type, partSize(obj).w, partSize(obj).d, pxPerM).gap
    dragTarget.current = obj
    dragPose.current = null
    sizePose.current = null
    pressRef.current = { pid: e.nativeEvent.pointerId, sx: e.nativeEvent.clientX, sy: e.nativeEvent.clientY, px: null, pz: null, ang: null, live: false }
    startDrag({ id: obj.id, kind: 'size', axis, sign, x: obj.x, z: obj.z, rotationY: obj.rotationY, moved: false })
    setGestureLock(true)
  }

  const onPlaneMove = (e: ThreeEvent<PointerEvent>) => {
    if (!drag) return
    e.stopPropagation()
    const obj = dragTarget.current
    if (!obj) return
    const press = pressRef.current
    if (press && e.nativeEvent.pointerId !== press.pid) return
    if (press) {
      // Where the finger first met the floor, for the grip and the turn.
      if (press.px == null || press.pz == null) {
        press.px = e.point.x; press.pz = e.point.z
        press.ang = Math.atan2(e.point.x - obj.x, e.point.z - obj.z)
      }
      if (!press.live) {
        const travel = Math.hypot(e.nativeEvent.clientX - press.sx, e.nativeEvent.clientY - press.sy)
        if (travel < DRAG_SLOP_PX) return
        press.live = true
      }
    }
    if (drag.kind === 'size') {
      const { w: w0, d: d0, h: h0 } = partSize(obj)
      const th = obj.rotationY
      const wx = e.point.x - obj.x, wz = e.point.z - obj.z
      // World to the piece's own axes (local +X along its width, +Z its front).
      const lx = wx * Math.cos(th) - wz * Math.sin(th)
      const lz = wx * Math.sin(th) + wz * Math.cos(th)
      const sign = drag.sign ?? 1
      let w = w0, d = d0, h = h0, sx = 0, sz = 0
      if (drag.axis === 'x') {
        w = snapSize(obj.type, 'w', Math.max(0.05, sign * lx - gapRef.current + w0 / 2))
        sx = sign * (w - w0) / 2
      } else if (drag.axis === 'z') {
        d = snapSize(obj.type, 'd', Math.max(0.05, sign * lz - gapRef.current + d0 / 2))
        sz = sign * (d - d0) / 2
      } else {
        const r0 = Math.hypot(w0 / 2 + gapRef.current, d0 / 2 + gapRef.current)
        const f = Math.max(0.2, Math.min(5, Math.hypot(lx, lz) / r0))
        w = snapSize(obj.type, 'w', w0 * f); d = snapSize(obj.type, 'd', d0 * f); h = h0 * (w / w0)
      }
      const cx = obj.x + sx * Math.cos(th) + sz * Math.sin(th)
      const cz = obj.z - sx * Math.sin(th) + sz * Math.cos(th)
      sizePose.current = { w, d, h, cx, cz }
      if (dragGroup.current) {
        dragGroup.current.scale.set(w / w0, h / h0, d / d0)
        dragGroup.current.position.set(cx, (obj.level ?? 0) * storeyHeight, cz)
      }
      if (readoutRef.current) readoutRef.current.textContent = `${lengthText(w, metric)} × ${lengthText(d, metric)}`
      return
    }
    if (drag.kind === 'move') {
      const nx = obj.x + (e.point.x - (press?.px ?? obj.x))
      const nz = obj.z + (e.point.z - (press?.pz ?? obj.z))
      dragPose.current = { x: nx, z: nz, rotationY: obj.rotationY, moved: true }
      dragGroup.current?.position.set(nx, (obj.level ?? 0) * storeyHeight, nz)
    } else {
      // Snapped: 15 degree steps, or square to a wall within 5 degrees. Turned
      // by how far the finger has gone round since the press.
      const now = Math.atan2(e.point.x - obj.x, e.point.z - obj.z)
      const raw = press?.ang == null ? now : obj.rotationY + (now - press.ang)
      const yaw = snapTurn(raw, wallsNear(obj).map((w) => w.yaw))
      dragPose.current = { x: obj.x, z: obj.z, rotationY: yaw, moved: true }
      if (dragGroup.current) dragGroup.current.rotation.y = yaw
      if (readoutRef.current) {
        const deg = ((Math.round((yaw * 180) / Math.PI) % 360) + 360) % 360
        readoutRef.current.textContent = `${deg}°`
      }
    }
  }

  const endDrag = (e?: ThreeEvent<PointerEvent>) => {
    const drag = dragRef.current
    if (!drag) return
    e?.stopPropagation()
    dragRef.current = null
    const pose = dragPose.current
    const obj = dragTarget.current
    if (drag.kind === 'size') {
      const sp = sizePose.current
      if (obj && sp) {
        const item = getCatalogItem(obj.type)
        const bw = item?.defaultW ?? 1, bd = item?.defaultD ?? 1, bh = item?.defaultH ?? 1
        updatePlacedObject(drag.id, {
          scaleX: sp.w / bw, scaleZ: sp.d / bd, scaleY: sp.h / bh,
          ...dropPose(obj, sp.cx, sp.cz, false),
        })
      }
      dragGroup.current?.scale.set(1, 1, 1)
      sizePose.current = null
      dragPose.current = null
      dragTarget.current = null
      setDrag(null)
      setGestureLock(false)
      return
    }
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
          // On the plan the drawing's own tap catcher lies over the floor and
          // swallows every move, so this one is lifted clear above it. Looking
          // straight down, the height changes nothing about where the finger is.
          position={[0, plan ? (placedObjects.find((o) => o.id === drag.id)?.level ?? 0) * storeyHeight + 2.5 : 0.001, 0]}
          onPointerMove={onPlaneMove}
          onPointerUp={endDrag}
          // No end on pointer-leave: passing over another piece, a roof or a
          // joist sends a leave to this catcher mid-gesture, which dropped the
          // piece wherever it happened to be. The release anywhere on the page
          // (startDrag) is what ends a drag.
        >
          <planeGeometry args={[2000, 2000]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
      {blocks.length > 0 && (
        <FixtureBlocks objs={blocks} storeyHeight={storeyHeight} ceilingM={ceilingM} onPick={(id) => select(id)} />
      )}
      {outlineOnly.map((o) => {
        const { w, d, h } = partSize(o)
        return (
          <group key={`outline-${o.id}`} position={[o.x, (o.level ?? 0) * storeyHeight, o.z]} rotation={[0, o.rotationY, 0]}>
            <PlanOutline w={w} d={d} top={partCentreY(o, h, ceilingM) + h / 2} dashed />
          </group>
        )
      })}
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
        const leaf = leafColor(obj, isOverheadDoor)
        // Windows sit at their sill height; electrical devices mount on the
        // wall/ceiling at a standard height; everything else sits on the floor.
        const mountY = partCentreY(obj, h, ceilingM)
        const model = isOpening ? null : (
          <ObjectModel
            type={obj.type} w={w} h={h} d={d} color={color} subtype={obj.subtype}
            stair={{ material: stairMaterialOf(obj), treadM: obj.treadM, widthM: obj.stairWidthM, targetRiserM: obj.targetRiserM, landingM: obj.landingM }}
            elevator={obj.type === 'elevator' ? { storeyM: storeyHeight, ...(stops.get(obj.id) ?? { bottom: true, top: true }), furred: furredAt(obj.level ?? 0), show: elevatorShow } : undefined}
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
              // A door is an opening to walk mode: its leaf is drawn shut, but you
              // walk through it as if it stood open (walk/walkCollision).
              userData={{ info: obj.label ?? obj.type, pick: { key: `object:${obj.id}`, select: () => select(obj.id) }, walkThrough: obj.type === 'door' }}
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
                            color={leaf}
                            roughness={0.55}
                            metalness={0.08}
                            transparent={!!obj.transparent}
                            opacity={obj.transparent ? 0.18 : 1}
                            depthWrite={!obj.transparent}
                          />
                          {!obj.transparent && <Edges color={OPENING_EDGE} lineWidth={1} />}
                        </mesh>
                      )
                    })
                  ) : style === 'patio' || style === 'bypass' || style === 'bifold' ? (
                    <DoorLeaves style={style} w={w} h={h} d={boxD} color={leaf}
                      xray={!!obj.transparent} hand={obj.swing ?? 'left'} />
                  ) : obj.type === 'window' ? (
                    <WindowUnit w={w} h={h} d={boxD} xray={!!obj.transparent} />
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
                          color={leaf}
                          roughness={0.6}
                          metalness={0.05}
                          transparent={!!obj.transparent}
                          opacity={obj.transparent ? 0.18 : 1}
                          depthWrite={!obj.transparent}
                        />
                        {!obj.transparent && <Edges color={OPENING_EDGE} lineWidth={1} />}
                      </mesh>
                      </group>
                    ))
                  ) : style === 'single' ? (
                    // A hinged leaf. Picked, it stands part open on its hinges,
                    // so the hand and the swing you set are there to see: the
                    // flat slab looked the same whichever way the door went.
                    <group position={[(hingeSide(obj) * w) / 2, 0, 0]}
                      rotation={[0, selected ? hingeSide(obj) * swingFace(obj) * DOOR_AJAR : 0, 0]}>
                      {isBalconyDoor(obj) ? (
                        // A BALCONY DOOR is glass in an aluminium frame: four
                        // stiles and rails round a pane, not a slab.
                        <group position={[(-hingeSide(obj) * w) / 2, 0, 0]}>
                          {(() => {
                            const st = Math.min(0.09, w * 0.12), rail = Math.min(0.11, h * 0.06)
                            const parts: Array<[number, number, number, number]> = [
                              [-(w - st) / 2, 0, st, h], [(w - st) / 2, 0, st, h],
                              [0, (h - rail) / 2, w - 2 * st, rail], [0, -(h - rail) / 2, w - 2 * st, rail],
                            ]
                            return parts.map(([x, y, pw, ph], i) => (
                              <mesh key={i} position={[x, y, 0]} castShadow={false} receiveShadow={false}>
                                <boxGeometry args={[pw, ph, boxD]} />
                                <meshStandardMaterial color={leaf} roughness={0.4} metalness={0.3}
                                  transparent={!!obj.transparent} opacity={obj.transparent ? 0.18 : 1} depthWrite={!obj.transparent} />
                                {!obj.transparent && <Edges color={OPENING_EDGE} lineWidth={1} />}
                              </mesh>
                            ))
                          })()}
                          <mesh castShadow={false} receiveShadow={false}>
                            <boxGeometry args={[Math.max(0.05, w - 2 * Math.min(0.09, w * 0.12)), Math.max(0.05, h - 2 * Math.min(0.11, h * 0.06)), Math.min(boxD, 0.024)]} />
                            <meshStandardMaterial color={GLASS} roughness={0.05} metalness={0.1} transparent opacity={obj.transparent ? 0.1 : 0.35} depthWrite={false} />
                          </mesh>
                        </group>
                      ) : (
                      <mesh position={[(-hingeSide(obj) * w) / 2, 0, 0]} castShadow={false} receiveShadow={false}>
                        <boxGeometry args={[w, h, boxD]} />
                        <meshStandardMaterial
                          color={leaf}
                          roughness={0.6}
                          metalness={0.05}
                          transparent={!!obj.transparent}
                          opacity={obj.transparent ? 0.18 : 1}
                          depthWrite={!obj.transparent}
                        />
                        {!obj.transparent && <Edges color={OPENING_EDGE} lineWidth={1} />}
                      </mesh>
                      )}
                    </group>
                  ) : (
                    <mesh castShadow={!isOpening} receiveShadow={!isOpening}>
                      <boxGeometry args={[w, h, boxD]} />
                      <meshStandardMaterial
                        color={leaf}
                        roughness={0.6}
                        metalness={0.05}
                        transparent={!!obj.transparent}
                        opacity={obj.transparent ? 0.18 : 1}
                        // Openings MUST write depth or a wall wins every depth test and
                        // hides the door/window from all but a straight-down view (the
                        // "disappears through a wall" bug). Only X-ray'd objects skip it.
                        depthWrite={!obj.transparent}
                      />
                      {/* An opening is a thin panel — edge-on from the top-down plan
                          view it collapses to a line, so an outline keeps it reading
                          from any angle even when the face is edge-on. */}
                      {isOpening && !obj.transparent && <Edges color={OPENING_EDGE} lineWidth={1} />}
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

            {plan && <PlanOutline w={w} d={d} top={mountY + h / 2} dashed={OVERHEAD.has(obj.type)} />}

            {/* THE PIECE WIDGET on the floor round it: the turn ring and the
                stretch handles. Drawn over everything (no depth test) so the
                model can never bury them. See the note above the layer. */}
            {selected && editMode && widgetOn && !placeObjectType && widgetFor(obj) && (
              <PieceRing type={obj.type} w={w} d={d} k={pxPerM}
                onGrab={(e) => beginDrag(e, obj, 'move')}
                onTurn={(e) => beginDrag(e, obj, 'rotate')}
                onSize={(e, axis, sign) => beginSize(e, obj, axis, sign)} />
            )}
          </group>
        )
      })}

      {/* THE WIDGET'S BAR, under the piece: turn it 90 degrees a tap, either
          way, and its size as plain text. And the live readout while turning or
          stretching, beside it. */}
      {(() => {
        const obj = placedObjects.find((o) => o.id === selectedObjectId)
        if (!obj || !editMode || !widgetOn || placeObjectType || !widgetFor(obj) || (plan && PLAN_SKIP.has(obj.type))) return null
        const { w, d } = partSize(obj)
        const g = widgetGeom(obj.type, w, d, pxPerM)
        const y = (obj.level ?? 0) * storeyHeight + 0.05
        const turn = (by: number) => updatePlacedObject(obj.id, {
          rotationY: snapTurn(obj.rotationY + by, wallsNear(obj).map((x) => x.yaw)),
        })
        const stop = (e: React.PointerEvent) => e.stopPropagation()
        return (
          <Html position={[obj.x, y, obj.z + g.R + g.below]} zIndexRange={[10, 10]} style={{ pointerEvents: 'none' }}
            calculatePosition={keepBarOnScreen}>
            <div className={pw.bar} onPointerDown={stop}>
              {drag && drag.id === obj.id && drag.kind !== 'move' ? (
                <span ref={readoutRef} className={pw.readout} aria-live="polite" />
              ) : (
                <>
                  <button className={pw.btn} onClick={() => turn(Math.PI / 2)} aria-label="Turn 90 degrees left" title="Turn 90° left">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 4H4v5" /><path d="M4.6 8.6A8 8 0 1 1 4 12" /></svg>
                    <span>90°</span>
                  </button>
                  <span className={pw.readout}>{lengthText(w, metric)} × {lengthText(d, metric)}</span>
                  <button className={pw.btn} onClick={() => turn(-Math.PI / 2)} aria-label="Turn 90 degrees right" title="Turn 90° right">
                    <span>90°</span>
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 4h5v5" /><path d="M19.4 8.6A8 8 0 1 0 20 12" /></svg>
                  </button>
                  {plan && (
                    <button className={pw.btn} onClick={() => useFloorplanLocalStore.getState().openSelectionPanel()} aria-label="More for this piece" title="Size, finish, remove">
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
                    </button>
                  )}
                </>
              )}
            </div>
          </Html>
        )
      })()}
    </group>
  )
}
