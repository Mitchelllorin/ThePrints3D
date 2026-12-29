/**
 * selectionEdit — what you can DO to the current selection, and how to do it.
 *
 * This is the surviving half of the old SelectionGizmo. The gizmo itself (drei
 * TransformControls: R/G/B arrows and rings floating on the model) is gone — it
 * was fiddly to hit on a phone, it covered the very thing you were editing, and
 * the handles were forever buried in geometry or off screen. What was actually
 * good about it was the resolver underneath: the idea that a selection declares
 *
 *   • which verbs its data can honestly express, and
 *   • how to write a transform back to the store.
 *
 * That idea is kept, and now it feeds BUTTONS instead of handles. A button says
 * "Rotate" and rotating is what it does — no dragging a ring you can't see.
 *
 * VERBS ARE DATA-DRIVEN, because the stores genuinely differ:
 *   object   move · rotate · stretch — world metres, has every field
 *   wall     move · rotate · stretch — pixel endpoints, so rotate swings them
 *   line                              about the midpoint and stretch changes
 *                                     length; both are representable
 *   floor    move · stretch          — an axis-aligned pixel rect. Stretch
 *   roof                               resizes it. There is NO rotation field,
 *                                      so a Rotate button would lie — it is not
 *                                      offered at all.
 *
 * Every tap writes to the store ONCE, so each tap is exactly one undo step.
 */
import * as THREE from 'three'
import { useMemo } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { worldDeltaToPixel } from './editMath'
import { followWall, segYawDelta } from '../../services/openingFollow'
import { getCatalogItem } from '../../data/objectCatalog'
import type { ParsedWall } from '../../types'

export type EditVerb = 'move' | 'rotate' | 'stretch'

/** One tap's worth of change. Deltas, not absolutes — the resolver reads the
 *  element's current values itself, so nothing has to be mirrored anywhere. */
export interface EditStep {
  /** World-metre translation. */
  dx?: number
  dz?: number
  /** Yaw delta, radians. */
  rot?: number
  /** Size multiplier: 1.05 grows 5%, 0.95 shrinks. */
  factor?: number
}

export interface SelectionEdit {
  /**
   * SIZE, BY THE AXIS YOU MEAN — placed objects only.
   *
   * Stretch scaled all three axes by one factor, so a countertop could only be
   * made uniformly bigger: lengthening it also deepened and heightened it, and
   * there was no way to fit one to a run. These are the object's real sizes
   * (catalog default × its own scale) with a setter per axis, so the rail can
   * offer "wider" and "deeper" as separate, honest controls.
   */
  size?: {
    w: number
    d: number
    h: number
    set: (axis: 'W' | 'D' | 'H', metres: number) => void
  }
  /** Human name of what's selected, for the rail's caption. */
  label: string
  /** Only the verbs this selection can actually express. */
  verbs: EditVerb[]
  apply: (step: EditStep) => void
  /** Delete whatever is selected.
   *
   *  Every type could already be deleted — but from four different panels, one
   *  per type, none of them the edit rail. So once you had selected something in
   *  edit mode, the surface you were working on could not remove it and you had
   *  to go hunting for the right card. Routed here like every other verb. */
  remove: () => void
  /** X-ray whatever is selected, or null when this type cannot go see-through.
   *
   *  Same story as delete, and worse: making something transparent is the move
   *  you reach for CONSTANTLY — it is how you look inside a wall or under a roof
   *  — and it was hidden two clicks deep in a per-type panel, spelled
   *  differently for each type, and missing entirely for floors and roofs. There
   *  was no answer to "how do I make this see-through?" that worked twice in a
   *  row. Now there is one: select it, tap the rail.
   *
   *  Null for trade runs — a pipe is a thin tube with nothing inside it, so a
   *  transparent one would just be a hard-to-see pipe. Same honesty rule the
   *  verbs follow: a control that would do nothing is not offered. */
  xray: { on: boolean; toggle: () => void } | null
}

const KIND_LABEL: Record<string, string> = {
  object: 'Object', wall: 'Wall', floor: 'Floor', roof: 'Roof', line: 'Run',
}

/**
 * Resolve the current selection into its editing capabilities, or null when
 * nothing is selected (or the workspace is busy tracing / placing, where an
 * edit control would fight the action that owns the screen).
 */
export function useSelectionEdit(): SelectionEdit | null {
  const editSelected = useFloorplanLocalStore((s) => s.editSelected)
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const placeObjectType = useFloorplanLocalStore((s) => s.placeObjectType)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const drawings = useAppStore((s) => s.drawings)
  const floorsAreas = useAppStore((s) => s.floorsAreas)
  const roofAreas = useAppStore((s) => s.roofAreas)
  const placedObjects = useAppStore((s) => s.placedObjects)
  const plumbingLines = useAppStore((s) => s.plumbingLines)
  const electricalLines = useAppStore((s) => s.electricalLines)
  const hvacLines = useAppStore((s) => s.hvacLines)
  const translateFloorsArea = useAppStore((s) => s.translateFloorsArea)
  const translateRoofArea = useAppStore((s) => s.translateRoofArea)
  const updateFloorsArea = useAppStore((s) => s.updateFloorsArea)
  const updateRoofArea = useAppStore((s) => s.updateRoofArea)
  const updateUserWall = useAppStore((s) => s.updateUserWall)
  const updatePlacedObject = useAppStore((s) => s.updatePlacedObject)
  const updateTradeLine = useAppStore((s) => s.updateTradeLine)
  const removePlacedObject = useAppStore((s) => s.removePlacedObject)
  const removeFloorsArea = useAppStore((s) => s.removeFloorsArea)
  const removeRoofArea = useAppStore((s) => s.removeRoofArea)
  const deleteUserWall = useAppStore((s) => s.deleteUserWall)
  const removePlumbingLine = useAppStore((s) => s.removePlumbingLine)
  const removeElectricalLine = useAppStore((s) => s.removeElectricalLine)
  const removeHvacLine = useAppStore((s) => s.removeHvacLine)

  const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
  const imageWidth = drawing?.rasterWidth ?? 1400
  const imageHeight = drawing?.rasterHeight ?? 900
  const [overlayW, overlayD] = overlay.scale
  /**
   * THE SHEET'S ORIGIN IS A DEPENDENCY TOO.
   *
   * `pxToWorld` below reads `overlay.position`, but the memo's dep list only
   * carried the scale and the rotation. Pan the print without resizing or
   * turning it and the handlers kept the origin from before the pan: drag a
   * wall afterwards and every door and window in it got rewritten against the
   * old sheet position, landing exactly one pan-distance off the wall they
   * belong to. The scale and rotation cases never showed it because those two
   * were in the list.
   *
   * Pulled out as two numbers so the list can name them and so panning does not
   * rebuild the handlers when the numbers happen not to move.
   */
  const [overlayX, overlayZ] = overlay.position
  const rotRad = THREE.MathUtils.degToRad(overlay.rotationDeg)
  /* A storey height used to be computed here and handed to the dep list below,
     and nothing inside the memo ever read it. It was propping itself up: the
     only reference to `storeyHeight` was the dependency array, and the only
     reference to `ceilingM` was `storeyHeight`. The cost was not the arithmetic
     — it was `wizardInputs`, subscribed from the store, re-running this hook
     every time any wizard field changed so it could recompute a number nobody
     asked for. Gone, with the subscription that fed it. */

  return useMemo(() => {
    if (!editSelected || traceMode || placeObjectType) return null
    const { kind, id } = editSelected
    const label = KIND_LABEL[kind] ?? 'Selection'
    /** World metres → print pixels, undoing the overlay's rotation and scale. */
    const toPx = (dx: number, dz: number) =>
      worldDeltaToPixel(dx, dz, rotRad, overlayW, overlayD, imageWidth, imageHeight)

    /** Print pixels → world position. Same transform every render layer uses, so
     *  an object rewritten here lands exactly where its print position says. */
    const pxToWorld = (px: number, py: number) => {
      const localX = ((px / imageWidth) - 0.5) * overlayW
      const localZ = ((py / imageHeight) - 0.5) * overlayD
      const c = Math.cos(rotRad), s = Math.sin(rotRad)
      return {
        x: overlayX + localX * c + localZ * s,
        z: overlayZ - localX * s + localZ * c,
      }
    }

    if (kind === 'object') {
      const o = placedObjects.find((x) => x.id === id)
      if (!o) return null
      const item = getCatalogItem(o.type)
      return {
        label, verbs: ['move', 'rotate', 'stretch'] as EditVerb[],
        size: item ? {
          w: item.defaultW * o.scaleX,
          d: item.defaultD * o.scaleZ,
          h: item.defaultH * o.scaleY,
          set: (axis, metres) => {
            const base = axis === 'W' ? item.defaultW : axis === 'D' ? item.defaultD : item.defaultH
            if (!(base > 0) || !(metres > 0)) return
            updatePlacedObject(o.id, axis === 'W'
              ? { scaleX: metres / base }
              : axis === 'D' ? { scaleZ: metres / base } : { scaleY: metres / base })
          },
        } : undefined,
        remove: () => removePlacedObject(o.id),
        xray: {
          on: !!o.transparent,
          toggle: () => updatePlacedObject(o.id, { transparent: !o.transparent }),
        },
        apply: ({ dx = 0, dz = 0, rot = 0, factor = 1 }: EditStep) => updatePlacedObject(o.id, {
          x: o.x + dx, z: o.z + dz,
          rotationY: o.rotationY + rot,
          scaleX: o.scaleX * factor, scaleY: o.scaleY * factor, scaleZ: o.scaleZ * factor,
        }),
      }
    }

    if (kind === 'floor' || kind === 'roof') {
      const a = (kind === 'roof' ? roofAreas : floorsAreas).find((x) => x.id === id)
      if (!a) return null
      return {
        // No rotation field on an axis-aligned rect, so Rotate is never offered.
        label, verbs: ['move', 'stretch'] as EditVerb[],
        remove: () => (kind === 'roof' ? removeRoofArea(a.id) : removeFloorsArea(a.id)),
        xray: {
          on: !!a.transparent,
          toggle: () => {
            const patch = { transparent: !a.transparent }
            if (kind === 'roof') updateRoofArea(a.id, patch)
            else updateFloorsArea(a.id, patch)
          },
        },
        apply: ({ dx = 0, dz = 0, factor = 1 }: EditStep) => {
          if (factor !== 1) {
            // Stretch about the centre: grow/shrink the rect's half-extents.
            const cx = (a.x1 + a.x2) / 2, cy = (a.y1 + a.y2) / 2
            const hx = Math.abs(a.x2 - a.x1) / 2 * factor
            const hy = Math.abs(a.y2 - a.y1) / 2 * factor
            const patch = { x1: cx - hx, y1: cy - hy, x2: cx + hx, y2: cy + hy }
            if (kind === 'roof') updateRoofArea(a.id, patch)
            else updateFloorsArea(a.id, patch)
            return
          }
          const [dpx, dpy] = toPx(dx, dz)
          if (kind === 'roof') translateRoofArea(a.id, dpx, dpy)
          else translateFloorsArea(a.id, dpx, dpy)
        },
      }
    }

    // Walls and trade runs are the same shape — two pixel endpoints — so one
    // piece of maths serves both: move shifts the pair, rotate swings them about
    // the midpoint, stretch changes the length.
    const seg = kind === 'wall' && drawing
      ? drawing.parsedWalls.filter((x) => x.source === 'user')[Number(id)] ?? null
      : kind === 'line'
        ? [...plumbingLines, ...electricalLines, ...hvacLines].find((x) => x.id === id) ?? null
        : null
    if (!seg) return null

    const mx = (seg.x1 + seg.x2) / 2, my = (seg.y1 + seg.y2) / 2
    const baseAng = Math.atan2(seg.y2 - seg.y1, seg.x2 - seg.x1)
    const halfLen = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1) / 2
    return {
      label, verbs: ['move', 'rotate', 'stretch'] as EditVerb[],
      // A wall is the thing people most want to see through; a run is not.
      xray: kind === 'wall' && drawing
        ? {
            on: !!(seg as ParsedWall).transparent,
            toggle: () => updateUserWall(drawing.id, Number(id), {
              transparent: !(seg as ParsedWall).transparent,
            }),
          }
        : null,
      remove: () => {
        // THE SELECTION GOES WITH WHAT IT POINTED AT. A wall is selected by its
        // place in the drawn-wall list, so after a delete the same number named
        // the NEXT wall: the rail stayed up and a second tap on the bin deleted
        // that one too. Clear the selection after every delete.
        const clear = () => useFloorplanLocalStore.getState().setEditSelected(null)
        if (kind === 'wall' && drawing) { deleteUserWall(drawing.id, Number(id)); clear(); return }
        // A run's id does not say which trade owns it, so ask each list.
        const sid = String(id)
        if (plumbingLines.some((l) => l.id === sid)) removePlumbingLine(sid)
        else if (electricalLines.some((l) => l.id === sid)) removeElectricalLine(sid)
        else removeHvacLine(sid)
        clear()
      },
      apply: ({ dx = 0, dz = 0, rot = 0, factor = 1 }: EditStep) => {
        const [dpx, dpy] = toPx(dx, dz)
        const ang = baseAng - rot           // screen yaw runs opposite plan yaw
        const len = Math.max(1, halfLen * factor)
        const ncx = mx + dpx, ncy = my + dpy
        const ends = {
          x1: ncx - Math.cos(ang) * len, y1: ncy - Math.sin(ang) * len,
          x2: ncx + Math.cos(ang) * len, y2: ncy + Math.sin(ang) * len,
        }
        if (kind === 'wall' && drawing) {
          // THE OPENINGS COME TOO.
          //
          // A door is its own object with its own position, not a child of the
          // wall, so nothing told it the wall had moved: rotate a wall and it
          // swung away while every door and window in it stayed behind, hanging
          // where the wall used to be. Read each opening's position along and
          // across the OLD wall, write it back against the NEW one, and turn its
          // facing by however much the wall turned. Done before the wall itself
          // is written so `seg` is still the old line.
          const before = { x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2 }
          const yaw = segYawDelta(before, ends)
          // Same reach the framing and boarding use to decide which wall an
          // opening belongs to, so it cannot be framed into one and towed by
          // another.
          const reachPx = Math.max(((seg as ParsedWall).thickness || 8) * 2.5, 28)
          // One tap, one Undo: the wall and every opening it tows go back
          // together, instead of Undo putting the wall back and leaving its
          // doors where the wall had been moved to.
          useAppStore.getState().oneUndo(() => {
            for (const o of placedObjects) {
              if (o.type !== 'door' && o.type !== 'window') continue
              if (o.pxX == null || o.pxY == null) continue
              const moved = followWall(o.pxX, o.pxY, before, ends, reachPx)
              if (!moved) continue
              const w = pxToWorld(moved.x, moved.y)
              updatePlacedObject(o.id, {
                pxX: moved.x, pxY: moved.y,
                x: w.x, z: w.z,
                rotationY: o.rotationY - yaw,   // screen yaw runs opposite plan yaw
              })
            }
            updateUserWall(drawing.id, Number(id), ends)
          })
        }
        else updateTradeLine(String(id), ends)
      },
    }
  }, [editSelected, traceMode, placeObjectType, placedObjects, floorsAreas, roofAreas,
      plumbingLines, electricalLines, hvacLines, drawing,
      overlayW, overlayD, overlayX, overlayZ, rotRad, imageWidth, imageHeight,
      translateFloorsArea, translateRoofArea, updateFloorsArea, updateRoofArea,
      updateUserWall, updatePlacedObject, updateTradeLine,
      removePlacedObject, removeFloorsArea, removeRoofArea, deleteUserWall,
      removePlumbingLine, removeElectricalLine, removeHvacLine])
}
