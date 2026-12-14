/**
 * FloorJoistsLayer — renders traced floor areas as a joist field + plywood
 * subfloor deck (or a concrete slab).
 *
 * The joists and the deck live in SEPARATE groups, and the explode view drives a
 * clean vertical PEEL: the sheets rise and the joists sink with the explode
 * slider, so you can see the subfloor lift off the joists (the money shot). The
 * deck is modelled as individual 4'×8' sheets with visible joints, and each area
 * carries a sheet COUNT nameplate for material takeoff.
 */
import { tapCycle, memberKey, type PickTag } from './tapCycle'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { explodeRuntime } from './explodeRuntime'
import { useAppStore } from '../../store/useAppStore'
import { useNameplateSource } from './nameplateRegistry'
import { useHeavyModel, useMergedDisplay } from './useMergedDisplay'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { applyMemberColours, ownedMaterial } from '../../services/memberColours'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { useSceneConfig } from '../../store/useSceneConfig'
import {
  buildFloorJoists, buildFloorDeck, FLOOR_SLAB_TYPES, SUBFLOOR_T, SLAB_T, FLOOR_ASSEMBLY_H,
  type FloorHole, isSkidFloor,
} from '../../services/framingGeometry'
import { joistProfile, ocToM, CEILING_TYPES } from '../../data/traceLayers'
import { VERTICAL_CIRCULATION, getCatalogItem } from '../../data/objectCatalog'
import { solveStair, stairOpeningM, stairShapeFromSubtype, stairHolePlacement } from '../../services/stairs'
import { rayToGround, worldDeltaToPixel } from './editMath'
import { EditDragCatcher, AreaHighlight, XRAY_OPACITY } from './editHelpers'
import type { FloorplanOverlayState } from '../../types'
import type { TracedLine, ParsedWall } from '../../types'
import { planFloorSupports, type LocalWall } from '../../services/floorSupports'
import { roomWalls } from '../../services/roomRegions'

const DECK_LIFT = 1.6     // metres the sheets rise at full explode
const JOIST_DROP = 0.7    // metres the joists sink at full explode
const FLOOR_SEP = 3.2     // extra rise PER STOREY at full explode (floor-by-floor)

// "Watch it build" install animation: joists pop in one-by-one, then the sheets.
const JOIST_PHASE = 0.8   // seconds to install all joists
const SHEET_PHASE = 0.8   // seconds to install all sheets
const DECK_DELAY  = 1.0   // sheets start after the joists are in
const INSTALL_RAMP = 0.25 // each member scales up over this long

/** Reveal a group's children one-by-one (scale 0→1) over `phase` seconds, after
 *  `delay`. Plays once per build; resets when the geometry is rebuilt. */
function useInstallReveal(group: THREE.Group, phase: number, delay = 0, enabled = true) {
  const start = useRef<number | null>(null)
  const done = useRef(false)
  useLayoutEffect(() => {
    // A big building skips the show: it is drawn merged (see mergeForDisplay),
    // so there is nothing to pop in one by one, and its members must be at
    // full size whenever a picked floor is shown in detail.
    if (!enabled) { group.children.forEach((c) => c.scale.setScalar(1)); done.current = true; return }
    start.current = null; done.current = false
    group.children.forEach((c) => c.scale.setScalar(0))
  }, [group, enabled])
  useFrame((state) => {
    if (done.current) return
    if (start.current === null) start.current = state.clock.elapsedTime
    const t = state.clock.elapsedTime - start.current - delay
    const kids = group.children
    const stagger = kids.length > 1 ? phase / kids.length : 0
    for (let i = 0; i < kids.length; i++) {
      kids[i].scale.setScalar(THREE.MathUtils.clamp((t - i * stagger) / INSTALL_RAMP, 0, 1))
    }
    if (t > phase + INSTALL_RAMP + 0.2) { kids.forEach((c) => c.scale.setScalar(1)); done.current = true }
  })
}

function disposeGroup(group: THREE.Group) {
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose()
      // Never a shared colour-by-member material: other floors use it too.
      const m = ownedMaterial(o)
      if (Array.isArray(m)) m.forEach((x) => x.dispose()); else m?.dispose()
    }
  })
}

interface AreaDims { lenX: number; lenZ: number; centre: THREE.Vector3 }

/**
 * An angled floor's shape in the area's own metres — x across, z down, centred
 * on the box, the space buildFloorJoists works in. Undefined for a plain box.
 */
function areaOutline(area: TracedLine, imageWidth: number, imageHeight: number, overlayW: number, overlayD: number): Array<[number, number]> | undefined {
  if (!area.shape || area.shape.length < 3) return undefined
  const cx = (area.x1 + area.x2) / 2, cy = (area.y1 + area.y2) / 2
  return area.shape.map(([fx, fy]) => [
    ((area.x1 + fx * (area.x2 - area.x1) - cx) / imageWidth) * overlayW,
    ((area.y1 + fy * (area.y2 - area.y1) - cy) / imageHeight) * overlayD,
  ])
}

function areaDims(
  area: TracedLine,
  pixelToWorld: (px: number, py: number) => THREE.Vector3,
  imageWidth: number, imageHeight: number, overlayW: number, overlayD: number,
): AreaDims {
  const lenX = (Math.abs(area.x2 - area.x1) / imageWidth) * overlayW
  const lenZ = (Math.abs(area.y2 - area.y1) / imageHeight) * overlayD
  const centre = pixelToWorld((area.x1 + area.x2) / 2, (area.y1 + area.y2) / 2)
  return { lenX, lenZ, centre }
}

interface PartProps {
  area: TracedLine
  pixelToWorld: (px: number, py: number) => THREE.Vector3
  imageWidth: number; imageHeight: number; overlayW: number; overlayD: number; rotRad: number
  storeyHeight: number
  /** Stairwell/shaft openings (area-local centred metres) to frame through this floor. */
  holes?: FloorHole[]
  /** Live drag offset (world X/Z) while this area is being moved. */
  offset?: [number, number]
  /** Pointer handlers spread onto the area mesh (down + edit-mode hover). */
  bodyHandlers?: Record<string, (e: ThreeEvent<PointerEvent>) => void>
  /** What a tap on this floor selects — see tapCycle. */
  pickTag?: PickTag
  /** 0..1 opacity override for ghost mode (1 = opaque). */
  ghostOpacity?: number
  /** Every wall on the plan — the floor below's carry this floor. */
  walls?: ParsedWall[]
  /** Big model: draw this floor as one piece unless it is the picked one. */
  merge?: boolean
}

/** Vertical explode for one floor part: the within-floor PEEL (deck up / joists
 *  down) plus a per-storey lift so upper floors separate floor-by-floor. The
 *  group's Y is driven entirely here (never via a prop) to avoid a render race. */
function useFloorExplode(ref: React.RefObject<THREE.Group | null>, baseY: number, level: number, peel: number) {
  useFrame(() => {
    if (!ref.current) return
    const t = explodeRuntime.eased * explodeRuntime.spread
    ref.current.position.y = baseY + t * peel + level * t * FLOOR_SEP
  })
}

/** The structure: joist field, or a concrete slab. */
function JoistPart({ area, pixelToWorld, imageWidth, imageHeight, overlayW, overlayD, rotRad, storeyHeight, holes, offset = [0, 0], bodyHandlers, ghostOpacity, pickTag, walls, merge = false }: PartProps) {
  const { lenX, lenZ, centre } = areaDims(area, pixelToWorld, imageWidth, imageHeight, overlayW, overlayD)
  const isSlab = FLOOR_SLAB_TYPES.has(area.elementType)
  const holeKey = JSON.stringify(holes ?? [])
  const outline = areaOutline(area, imageWidth, imageHeight, overlayW, overlayD)
  const outlineKey = JSON.stringify(outline ?? null)
  // WHAT HOLDS IT UP: the walls on the floor below, in this area's metres —
  // the joists break over them, and an LVL goes in where a span is too long.
  const supports = useMemo(() => {
    const lv = area.level ?? 0
    if (isSlab || lv < 1 || !walls || isSkidFloor(area.elementType)) return undefined
    const cx = (area.x1 + area.x2) / 2, cy = (area.y1 + area.y2) / 2
    const mx = (x: number) => ((x - cx) / imageWidth) * overlayW
    const mz = (y: number) => ((y - cy) / imageHeight) * overlayD
    const below: LocalWall[] = roomWalls(walls, lv - 1).map((w) => ({
      x1: mx(w.x1), z1: mz(w.y1), x2: mx(w.x2), z2: mz(w.y2), t: ((w.thickness || 10) / imageWidth) * overlayW,
    }))
    return planFloorSupports({ lenX, lenZ, element: area.elementType, ocM: ocToM(area.size), joistDepthM: joistProfile(area.elementType).depth, wallsBelow: below })
  }, [isSlab, walls, area.level, area.elementType, area.size, area.x1, area.x2, area.y1, area.y2, imageWidth, imageHeight, overlayW, overlayD, lenX, lenZ])
  const postDropM = storeyHeight - SUBFLOOR_T - joistProfile(area.elementType).depth / 2
  const joists = useMemo(
    // Namespaced by the AREA id: two decks in one scene must not hand out the
    // same member id, or isolating a joist downstairs lights up its twin above.
    () => buildFloorJoists({ lenX, lenZ, element: area.elementType, ocM: ocToM(area.size), holes, idPrefix: area.id, outline, supports, postDropM }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lenX, lenZ, area.elementType, area.size, holeKey, area.id, outlineKey, supports, postDropM],
  )
  const ref = useRef<THREE.Group>(null)
  // Deck top sits at this storey's elevation; the structure hangs below it.
  const level = area.level ?? 0
  const structureY = (isSlab ? -SLAB_T / 2 : -(SUBFLOOR_T + joistProfile(area.elementType).depth / 2))
  useFloorExplode(ref, level * storeyHeight + structureY, level, -JOIST_DROP)
  useEffect(() => () => disposeGroup(joists), [joists])
  useInstallReveal(joists, JOIST_PHASE, 0, !merge)
  // The picked floor keeps every joist so each can still be tapped.
  const pickedJoists = useFloorplanLocalStore((s) => s.selectedArea?.kind === 'floor' && s.selectedArea.id === area.id)
  // Colour by member takes in the floor's joists, rim, beams and opening
  // framing too. Ghosting changes the joists' own materials, so the colours
  // come off first and go back on after: the shared colour materials are
  // keyed by opacity and are never changed in place.
  const memberColours = useUISettingsStore((s) => s.memberColours)
  const paint = (g: THREE.Group) => {
    applyMemberColours(g, false)
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const m = o.material as THREE.MeshStandardMaterial
        const base: number = (o.userData.baseMaterialOpacity ??= m.opacity)
        m.transparent = ghostOpacity !== undefined && ghostOpacity < 1
        m.opacity = ghostOpacity ?? base
      }
    })
    applyMemberColours(g, memberColours)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => paint(joists), [joists, memberColours, ghostOpacity])
  const joistsShown = useMergedDisplay(joists, merge && !pickedJoists, {}, `${memberColours}|${ghostOpacity ?? 1}`, paint)
  if (lenX < 0.1 || lenZ < 0.1) return null
  return (
    <group ref={ref}>
      {/* The floor, and every joist in it, take part in tap-again (tapCycle). */}
      <group userData={{ pick: pickTag && { ...pickTag, members: true } }}>
        <primitive object={joistsShown} position={[centre.x + offset[0], 0, centre.z + offset[1]]} rotation={[0, rotRad, 0]} {...(bodyHandlers ?? {})} />
      </group>
    </group>
  )
}

/** The plywood subfloor deck (individual sheets) + a sheet-count nameplate. */
function DeckPart({ area, pixelToWorld, imageWidth, imageHeight, overlayW, overlayD, rotRad, storeyHeight, holes, offset = [0, 0], bodyHandlers, ghostOpacity, pickTag, merge = false }: PartProps) {
  const { lenX, lenZ, centre } = areaDims(area, pixelToWorld, imageWidth, imageHeight, overlayW, overlayD)
  const holeKey = JSON.stringify(holes ?? [])
  const outline = areaOutline(area, imageWidth, imageHeight, overlayW, overlayD)
  const outlineKey = JSON.stringify(outline ?? null)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const deck = useMemo(() => buildFloorDeck({ lenX, lenZ, holes, outline }), [lenX, lenZ, holeKey, outlineKey])
  const picked = useFloorplanLocalStore((s) => s.selectedArea?.kind === 'floor' && s.selectedArea.id === area.id)
  const ref = useRef<THREE.Group>(null)
  const level = area.level ?? 0
  useFloorExplode(ref, level * storeyHeight, level, DECK_LIFT)
  useEffect(() => () => disposeGroup(deck), [deck])
  useInstallReveal(deck, SHEET_PHASE, DECK_DELAY, !merge)
  const deckShown = useMergedDisplay(deck, merge && !picked)
  // Apply ghost opacity whenever it changes.
  useEffect(() => {
    deck.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const m = o.material as THREE.MeshStandardMaterial
        const base: number = (o.userData.baseMaterialOpacity ??= m.opacity)
        m.transparent = ghostOpacity !== undefined && ghostOpacity < 1
        m.opacity = ghostOpacity ?? base
      }
    })
  }, [deck, ghostOpacity])
  const sheetCount = (deck.userData.sheetCount as number) ?? 0
  // The deck's plate floats beside it with every other plate — see FloatingNameplates.
  useNameplateSource(`floor:${area.id ?? level}`, lenX < 0.1 || lenZ < 0.1 || sheetCount === 0 || ghostOpacity === 0 ? null : {
    object: deckShown,
    title: 'Subfloor',
    figure: `${sheetCount} sheets · 4×8`,
    fields: null,
    selected: picked,
    warning: false,
  })
  if (lenX < 0.1 || lenZ < 0.1) return null
  return (
    <group ref={ref}>
      <group userData={{ pick: pickTag }}>
        <primitive
          object={deckShown}
          position={[centre.x + offset[0], -SUBFLOOR_T / 2, centre.z + offset[1]]}
          rotation={[0, rotRad, 0]}
          {...(bodyHandlers ?? {})}
        />
      </group>
    </group>
  )
}

export default function FloorJoistsLayer() {
  const drawings = useAppStore((s) => s.drawings)
  const overlay: FloorplanOverlayState = useAppStore((s) => s.floorplanOverlay)
  const floorsAreas = useAppStore((s) => s.floorsAreas)
  const heavy = useHeavyModel()
  const placedObjects = useAppStore((s) => s.placedObjects)
  const visibleLayers = useAppStore((s) => s.visibleLayers)
  const wizardInputs = useAppStore((s) => s.wizardInputs)
  const translateFloorsArea = useAppStore((s) => s.translateFloorsArea)
  const selectArea = useFloorplanLocalStore((s) => s.selectAreaExclusive)
  const setGestureLock = useFloorplanLocalStore((s) => s.setGestureLock)
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const editMode = useFloorplanLocalStore((s) => s.editMode)
  const editHover = useFloorplanLocalStore((s) => s.editHover)
  const editSelected = useFloorplanLocalStore((s) => s.editSelected)
  const setEditHover = useFloorplanLocalStore((s) => s.setEditHover)
  const selectMember = useFloorplanLocalStore((s) => s.selectMember)
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)
  const showCeiling = useFloorplanLocalStore((s) => s.cutShowsCeiling)
  const ghostedLevels = useFloorplanLocalStore((s) => s.ghostedLevels)
  const toggleGhostedLevel = useFloorplanLocalStore((s) => s.toggleGhostedLevel)
  const [bodyDrag, setBodyDrag] = useState<{ id: string; start: THREE.Vector3; offset: [number, number]; moved: boolean } | null>(null)

  // Storey-to-storey rise = wall height + the floor assembly on top of it, so a
  // 2nd-floor deck's joists rest ON the lower wall's top plate.
  const storeyHeight = useSceneConfig(wizardInputs).wallHeightM + FLOOR_ASSEMBLY_H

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

  // Stairwell/shaft openings: a placed stair/elevator cuts the deck(s) ABOVE it
  // (upper-floor decks, level ≥ 1) whose footprint sits over it. Footprints are
  // converted from world into each area's local centred frame.
  const holesByArea: Record<string, FloorHole[]> = useMemo(() => {
    const map: Record<string, FloorHole[]> = {}
    const circ = placedObjects.filter((o) => VERTICAL_CIRCULATION.has(o.type))
    if (circ.length === 0) return map
    const cos = Math.cos(rotRad), sin = Math.sin(rotRad)
    // The deck on grade has no shaft under it: the ground storey's, or the
    // bottom parkade level's when the building goes below grade. Every deck
    // over it — the podium slab and each parkade slab over another — is cut.
    const bottom = Math.min(0, ...floorsAreas.map((a) => a.level ?? 0))
    for (const area of floorsAreas) {
      if ((area.level ?? 0) <= bottom) continue
      const { lenX, lenZ, centre } = areaDims(area, pixelToWorld, imageWidth, imageHeight, overlayW, overlayD)
      const hs: FloorHole[] = []
      for (const o of circ) {
        const item = getCatalogItem(o.type)
        let w = (item?.defaultW ?? 1) * o.scaleX
        let d = (item?.defaultD ?? 1) * o.scaleZ
        // Where the opening sits relative to the object, and its axis-aligned
        // size. A lift shaft is centred on itself and square to the plan, so it
        // starts as no shift at its own footprint.
        let place = { shiftX: 0, shiftZ: 0, w, d }
        // A STAIR's opening is not its footprint — it has to run back far enough
        // that somebody climbing still has headroom where the floor edge cuts
        // across. The solver works that out from the riser; the catalog box knows
        // nothing about it. Lifts keep their shaft footprint.
        if (o.type === 'stairs') {
          const sol = solveStair({
            totalRiseM: (item?.defaultH ?? 2.9) * o.scaleY,
            shape: stairShapeFromSubtype(o.subtype),
            treadM: o.treadM,
            widthM: o.stairWidthM ?? w,
            targetRiserM: o.targetRiserM,
            landingM: o.landingM,
          })
          const open = stairOpeningM(sol, FLOOR_ASSEMBLY_H)
          w = open.widthM
          d = open.lengthM
          // WHERE the hole goes — the half of this that was missing. See
          // stairHolePlacement: the opening is measured back from the TOP, so
          // centring it on the stair left the top of the flight under solid deck.
          place = stairHolePlacement({
            openingLengthM: d, openingWidthM: w,
            footprintLengthM: sol.footprint.lengthM,
            yaw: o.rotationY ?? 0,
          })
        }
        const dx = o.x + place.shiftX - centre.x, dz = o.z + place.shiftZ - centre.z
        const localX = dx * cos + dz * sin
        const localZ = -dx * sin + dz * cos
        if (Math.abs(localX) < lenX / 2 + place.w / 2 && Math.abs(localZ) < lenZ / 2 + place.d / 2) {
          hs.push({ x: localX, z: localZ, w: place.w, d: place.d })
        }
      }
      if (hs.length) map[area.id] = hs
    }
    return map
  }, [placedObjects, floorsAreas, pixelToWorld, imageWidth, imageHeight, overlayW, overlayD, rotRad])

  // ── The standard: double-tap SELECTS, drag moves the SELECTION ─────────────
  //
  // One handler for every state (see docs/INTERACTIONS.md). Single tap is inert
  // so brushing the model while orbiting can no longer pop a card or skate a
  // floor across the plan; a press only moves something once it is deliberately
  // selected. That selection gate replaces Edit mode's old press-to-drag, which
  // is what made thin handles unusable — they sat on grab-anywhere bodies.
  const floorKey = (area: TracedLine) => `floor:${area.id}`
  // One tag per area, kept while the areas are, so a part's effect does not
  // re-tag it every render.
  const pickTags = useMemo(() => new Map(floorsAreas.map((a): [string, PickTag] => [a.id, {
    key: `floor:${a.id}`,
    select: () => useFloorplanLocalStore.getState().selectAreaExclusive('floor', a.id),
  }])), [floorsAreas])
  const pickTagFor = (area: TracedLine): PickTag | undefined => pickTags.get(area.id)
  const onAreaDown = (area: TracedLine) => (e: ThreeEvent<PointerEvent>) => {
    const isSel = editSelected?.kind === 'floor' && editSelected.id === area.id
    e.stopPropagation()
    // First tap SELECTS. Selection is the gate — only a press on the already
    // selected floor starts a drag, so a stray press can never skate geometry.
    // (Orbit is unaffected: OrbitControls reads the DOM event, so stopping r3f
    // propagation here doesn't freeze the camera.)
    if (!isSel) { selectArea('floor', area.id); return }
    const g = rayToGround(e)
    if (g) { setBodyDrag({ id: area.id, start: g, offset: [0, 0], moved: false }); setGestureLock(true) }
  }
  const onBodyMove = (e: ThreeEvent<PointerEvent>) => {
    if (!bodyDrag) return
    e.stopPropagation()
    const g = rayToGround(e)
    if (!g) return
    const dx = g.x - bodyDrag.start.x, dz = g.z - bodyDrag.start.z
    setBodyDrag({ ...bodyDrag, offset: [dx, dz], moved: bodyDrag.moved || Math.hypot(dx, dz) > 0.05 })
  }
  const onBodyUp = (e: ThreeEvent<PointerEvent>) => {
    if (!bodyDrag) return
    e.stopPropagation()
    if (bodyDrag.moved) {
      const [dpx, dpy] = worldDeltaToPixel(bodyDrag.offset[0], bodyDrag.offset[1], rotRad, overlayW, overlayD, imageWidth, imageHeight)
      translateFloorsArea(bodyDrag.id, dpx, dpy)
    }
    setBodyDrag(null)
    setGestureLock(false)
  }
  // While a trace/calibration is running the deck is INERT — no handlers at all.
  // A deck sits directly under every tap you make on the floor above it, and its
  // pointer-down stopPropagation() was swallowing the trace catcher's down event
  // (so each wall tap also popped a floor selection). Its double-click handler
  // fought the double-tap-to-finish gesture the same way, toggling ghosting as
  // you ended a run. Floors go back to selectable/draggable the moment you stop.
  //
  // Outside edit mode the deck is NOT selectable or draggable either. Edit mode
  // exists to say "I am changing things now"; a press on a deck while you are
  // only looking used to select it and start moving it, so the mode meant
  // nothing. Double-tap-to-ghost stays — that is a VIEW toggle, not a selection,
  // and it changes no geometry.
  const handlersFor = (area: TracedLine): Record<string, (e: ThreeEvent<PointerEvent>) => void> => (traceMode || overlay.calibrationMode)
    ? {}
    : editMode
    ? {
        // The floor or the JOIST under the tap — whichever tapCycle says this
        // tap is for. Neither: it belongs to something further back, so it is
        // let through rather than swallowed.
        onPointerDown: (e: ThreeEvent<PointerEvent>) => {
          const ud = e.object.userData as { id?: string; label?: string; pick?: unknown }
          if (ud.id && !ud.pick && tapCycle.mine(e, memberKey(ud.id))) {
            e.stopPropagation()
            selectMember(ud.id, ud.label ?? 'Joist')
            return
          }
          if (!tapCycle.mine(e, floorKey(area))) return
          onAreaDown(area)(e)
        },
        onPointerOver: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); setEditHover({ kind: 'floor', id: area.id }) },
        onPointerOut: () => setEditHover(null),
      }
    : {
        onDoubleClick: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); toggleGhostedLevel(area.level ?? 0) },
      }
  // Live world offset while this area is being dragged.
  const liveFor = (area: TracedLine): [number, number] =>
    bodyDrag?.id === area.id ? bodyDrag.offset : [0, 0]

  if (!visibleLayers.has('floors') || floorsAreas.length === 0) return null

  const partProps = { pixelToWorld, imageWidth, imageHeight, overlayW, overlayD, rotRad, storeyHeight }
  // Ceiling-typed areas are rendered by CeilingLayer (at wall-top); skip them here.
  const structural = floorsAreas.filter((a) => !CEILING_TYPES.has(a.elementType))
  const decked = structural.filter((a) => !FLOOR_SLAB_TYPES.has(a.elementType))

  // Isolation: only show areas on the active floor. Ghosted: semi-transparent.
  // X-ray is the user's own per-area call, so it beats the storey-wide ghost —
  // you turned this one see-through to look through it, and a floor-level
  // setting should not quietly put it back.
  const areaOpacity = (area: TracedLine) => {
    const level = area.level ?? 0
    // With the ceiling shown, the floor over the picked one is its ceiling
    // framing: the cut trims its deck and keeps its joists.
    if (isolatedFloor !== null && level !== isolatedFloor && !(showCeiling && level === isolatedFloor + 1)) return 0
    if (area.transparent) return XRAY_OPACITY
    if (ghostedLevels.includes(level)) return 0.15
    return undefined // default (fully opaque)
  }

  return (
    <>
      <group name="floor-joists">
        {structural.map((area) => {
          const gop = areaOpacity(area)
          if (gop === 0) return null
          return <JoistPart key={area.id} area={area} {...partProps} walls={drawing?.parsedWalls} holes={holesByArea[area.id]} offset={liveFor(area)} bodyHandlers={handlersFor(area)} ghostOpacity={gop} pickTag={pickTagFor(area)} merge={heavy} />
        })}
      </group>
      <group name="floor-sheeting">
        {decked.map((area) => {
          const gop = areaOpacity(area)
          if (gop === 0) return null
          return <DeckPart key={area.id} area={area} {...partProps} holes={holesByArea[area.id]} offset={liveFor(area)} bodyHandlers={handlersFor(area)} ghostOpacity={gop} pickTag={pickTagFor(area)} merge={heavy} />
        })}
      </group>
      {/* PICK TARGET — one invisible slab per floor area, carrying the handlers.
          They used to be spread onto the <primitive> group holding the joists and
          sheets. A group has no geometry of its own, so there was nothing for a
          ray to hit: hovering a deck in edit mode recorded nothing and tapping it
          selected nothing, which made floors the one component the edit rail
          could not reach. Exactly the shape of the wall bug — the fix is the
          same, a real mesh with the handlers on it. Sits just above the deck so
          it also catches taps aimed at the sheets. */}
      {editMode && !traceMode && !overlay.calibrationMode && floorsAreas.map((area) => {
        const gop = areaOpacity(area)
        if (gop === 0) return null
        const { lenX, lenZ, centre } = areaDims(area, pixelToWorld, imageWidth, imageHeight, overlayW, overlayD)
        if (lenX < 0.1 || lenZ < 0.1) return null
        const live = liveFor(area)
        const y = (area.level ?? 0) * storeyHeight + 0.03
        return (
          <mesh
            key={`pick-${area.id}`}
            position={[centre.x + live[0], y, centre.z + live[1]]}
            rotation={[0, rotRad, 0]}
            userData={{ pick: pickTagFor(area) }}
            {...handlersFor(area)}
          >
            <boxGeometry args={[lenX, 0.05, lenZ]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        )
      })}
      {/* Edit-mode hover/selection highlight + the body-drag catcher. */}
      {editMode && structural.map((area) => {
        const isHov = editHover?.kind === 'floor' && editHover.id === area.id
        const isSel = editSelected?.kind === 'floor' && editSelected.id === area.id
        if (!isHov && !isSel) return null
        const { lenX, lenZ, centre } = areaDims(area, pixelToWorld, imageWidth, imageHeight, overlayW, overlayD)
        if (lenX < 0.1 || lenZ < 0.1) return null
        const live = liveFor(area)
        const y = (area.level ?? 0) * storeyHeight + 0.12
        return (
          <AreaHighlight key={`hl-${area.id}`} lenX={lenX} lenZ={lenZ}
            position={[centre.x + live[0], y, centre.z + live[1]]} rotRad={rotRad} hovered={isHov && !isSel} />
        )
      })}
      {bodyDrag && <EditDragCatcher onMove={onBodyMove} onUp={onBodyUp} />}
    </>
  )
}
