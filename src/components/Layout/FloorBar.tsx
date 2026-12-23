/**
 * FLOOR BAR — pick a floor, then a room, the way you go from the plan sheet to
 * a detail sheet in a set of drawings (Mitchell, 13 Dec 2026).
 *
 * TAP A FLOOR to see it on its own; the camera swings onto it and each room on
 * it gets a tag you can tap to cut down to that room. Tap the same floor again
 * to go back up a step (from a room to its floor, from a floor to the whole
 * building). All always goes back to the whole building.
 *
 * Levels below grade, a parkade under a podium, read P1 to P3 (services/levels).
 *
 * A floor with party walls goes floor → suite → room: its suites get the tags
 * first, its party walls show orange, and Back steps up one rung at a time.
 *
 * The last rung is a detail: in a suite or room, tap any part of it (a tub, a
 * door, a bulkhead, a sprinkler head) and it is cut out on its own with what
 * it meets round it. Parts pulls it into its pieces; Back goes to the suite.
 *
 * CEILING, while a floor is picked, raises the cut from under the ceiling to
 * under the floor above, so the ceiling, its resilient channel and the joists
 * over it show (Mitchell, 14 Dec 2026: "we are still not seeing ceiling
 * framing"). Tap it again to look down into the rooms.
 *
 * HOLD A FLOOR to see past it (faded to 15%). That was the first step of a
 * three-tap cycle (normal → faded → isolated), which made the thing people want
 * most, one floor on its own, the slowest to reach. Isolating is the tap now;
 * fading moved to the hold. See docs/INTERACTIONS.md.
 */
import { useRef, useState } from 'react'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { levelName, levelSpoken } from '../../services/levels'
import { isPartyWall } from '../../services/isolateView'
import { PARTY_WALL_COLOR } from '../Viewer3D/partyWallColor'
import { useAppStore } from '../../store/useAppStore'
import styles from './WorkspaceLayout.module.css'

/** How long a press has to be held to fade instead of isolate. */
const HOLD_MS = 450

export default function FloorBar({ floors }: { floors: number[] }) {
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)
  const isolatedRoom = useFloorplanLocalStore((s) => s.isolatedRoom)
  const ghostedLevels = useFloorplanLocalStore((s) => s.ghostedLevels)
  const setIsolatedFloor = useFloorplanLocalStore((s) => s.setIsolatedFloor)
  const setIsolatedRoom = useFloorplanLocalStore((s) => s.setIsolatedRoom)
  const toggleGhostedLevel = useFloorplanLocalStore((s) => s.toggleGhostedLevel)
  const showCeiling = useFloorplanLocalStore((s) => s.cutShowsCeiling)
  const setShowCeiling = useFloorplanLocalStore((s) => s.setCutShowsCeiling)
  const hold = useRef<{ timer: number | null; fired: boolean }>({ timer: null, fired: false })
  // A part on its own: whether it has parts to pull apart (doors and windows
  // are openings, drawn whole), and whether they are pulled apart now.
  const detailExplodeId = useFloorplanLocalStore((s) => s.detailExplodeId)
  const setDetailExplodeId = useFloorplanLocalStore((s) => s.setDetailExplodeId)
  const partHasParts = useAppStore((s) => {
    if (isolatedRoom?.kind !== 'part') return false
    const o = s.placedObjects.find((x) => x.id === isolatedRoom.objectId)
    return !!o && o.type !== 'door' && o.type !== 'window'
  })
  // Naming the suite or room shown: the id being named, or null.
  const [naming, setNaming] = useState<string | null>(null)
  const canName = !!isolatedRoom?.seed && isolatedRoom.kind !== 'part' && !isolatedRoom.parent
  const saveName = (name: string) => {
    setNaming(null)
    if (!isolatedRoom?.seed || name.trim() === isolatedRoom.label) return
    const app = useAppStore.getState()
    const d = app.drawings.find((x) => x.id === app.floorplanOverlay.drawingId) ?? app.drawings[0]
    if (!d) return
    const label = app.nameRoomAt(d.id, isolatedRoom.level, isolatedRoom.seed, isolatedRoom.rect, isolatedRoom.label, name)
    setIsolatedRoom({ ...isolatedRoom, label })
  }
  const partId = isolatedRoom?.kind === 'part' ? isolatedRoom.objectId ?? null : null
  const exploded = partId !== null && detailExplodeId === partId
  // The isolated floor has party walls: they show orange, so say what orange is.
  const partyWalls = useAppStore((s) => isolatedFloor !== null && s.drawings.some((d) =>
    d.parsedWalls.some((w) => (w.level ?? 0) === isolatedFloor && isPartyWall(w))))

  const showAll = () => {
    if (isolatedFloor !== null) setIsolatedFloor(null)
    ghostedLevels.forEach((l) => toggleGhostedLevel(l))
  }

  const tap = (i: number) => {
    if (isolatedRoom && isolatedRoom.level === i) { setIsolatedRoom(null); return }  // room → its floor
    if (isolatedFloor === i) { setIsolatedFloor(null); return }                     // floor → all
    if (ghostedLevels.includes(i)) toggleGhostedLevel(i)
    setIsolatedFloor(i)
  }

  const fade = (i: number) => {
    if (isolatedFloor !== null) setIsolatedFloor(null)
    toggleGhostedLevel(i)
  }

  const startHold = (i: number) => {
    hold.current.fired = false
    if (hold.current.timer !== null) window.clearTimeout(hold.current.timer)
    hold.current.timer = window.setTimeout(() => {
      hold.current.fired = true
      hold.current.timer = null
      fade(i)
    }, HOLD_MS)
  }
  const endHold = () => {
    if (hold.current.timer !== null) window.clearTimeout(hold.current.timer)
    hold.current.timer = null
  }

  const nothingSet = isolatedFloor === null && ghostedLevels.length === 0

  return (
    <div className={`${styles.floorBar} ${floors.length > 3 ? styles.floorBarGrid : ''}`}>
      <span className={styles.editRailCaption}>Floor</span>
      <button
        type="button"
        className={`${styles.floorBtn} ${nothingSet ? styles.floorBtnActive : ''}`}
        onClick={showAll}
        aria-label="Show the whole building"
      >All</button>
      {floors.map((i) => {
        const faded = ghostedLevels.includes(i)
        const isolated = isolatedFloor === i
        const state = isolated
          ? (isolatedRoom ? 'a room on it shown, tap for the whole floor' : 'shown on its own, tap for the whole building')
          : faded ? 'faded, tap to show it on its own' : 'tap to show it on its own, hold to fade it'
        return (
          <button
            key={i}
            type="button"
            className={`${styles.floorBtn} ${isolated ? styles.floorBtnActive : faded ? styles.floorBtnFaded : ''}`}
            onPointerDown={() => startHold(i)}
            onPointerUp={endHold}
            onPointerLeave={endHold}
            onPointerCancel={endHold}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              // The hold already did its job; the click that follows is not a tap.
              if (hold.current.fired) { hold.current.fired = false; return }
              tap(i)
            }}
            aria-label={`${levelSpoken(i)}, ${state}`}
            title={isolated ? 'Tap to go back' : 'Tap to show on its own · hold to fade'}
          >{levelName(i)}</button>
        )
      })}
      {isolatedFloor !== null && isolatedRoom?.kind !== 'part' && (
        // Up to the floor above, so the ceiling and its framing are in the
        // picture; off, the cut is under the ceiling so you look into the rooms.
        <button
          type="button"
          className={`${styles.floorBtn} ${showCeiling ? styles.floorBtnActive : ''}`}
          aria-pressed={showCeiling}
          onClick={() => setShowCeiling(!showCeiling)}
          aria-label={showCeiling ? 'Hide the ceiling and look down into the rooms' : 'Show the ceiling and the framing over it'}
          title={showCeiling ? 'Hide the ceiling' : 'Show the ceiling and its framing'}
        >Ceiling</button>
      )}
      {isolatedRoom && (
        // Where you are and the way back up, under the floors. The name is a
        // readout (plain text); Back is the control.
        <div className={styles.floorRoom}>
          {isolatedRoom.parent && (
            <span className={styles.floorRoomName} title={isolatedRoom.parent.label}>{isolatedRoom.parent.label}</span>
          )}
          {naming === isolatedRoom.id ? (
            <input
              className={styles.floorRoomInput}
              autoFocus
              defaultValue={isolatedRoom.label}
              maxLength={40}
              aria-label="Name of this room"
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') { e.currentTarget.value = isolatedRoom.label; e.currentTarget.blur() }
              }}
              onBlur={(e) => saveName(e.target.value)}
            />
          ) : (
            <span className={styles.floorRoomName} title={isolatedRoom.label}>{isolatedRoom.label}</span>
          )}
          {canName && naming !== isolatedRoom.id && (
            <button type="button" className={styles.floorBtn} onClick={() => setNaming(isolatedRoom.id)}
              aria-label={`Rename ${isolatedRoom.label}`}>Name</button>
          )}
          <button
            type="button"
            className={styles.floorBtn}
            // One step back up: a room in a suite goes back to the suite.
            onClick={() => setIsolatedRoom(isolatedRoom.parent ?? null)}
            aria-label={isolatedRoom.parent
              ? `Back to the whole of ${isolatedRoom.parent.label}`
              : `Back to the whole of ${levelSpoken(isolatedRoom.level)}`}
          >Back</button>
          {partHasParts && partId && (
            // The same Explode the edit rail has, here where the detail is, so
            // a part can be pulled into its pieces without going into edit mode.
            <button
              type="button"
              className={`${styles.floorBtn} ${exploded ? styles.floorBtnActive : ''}`}
              aria-pressed={exploded}
              onClick={() => setDetailExplodeId(exploded ? null : partId)}
              aria-label={exploded ? `Put ${isolatedRoom.label} back together` : `Pull ${isolatedRoom.label} apart into its pieces`}
            >Parts</button>
          )}
          {isolatedRoom.kind !== 'part' && (
            // The next step down, said once, as plain text.
            <span className={styles.floorKey}>Tap a part for its detail</span>
          )}
        </div>
      )}
      {partyWalls && (
        <span className={styles.floorKey}>
          <span className={styles.floorKeySwatch} style={{ background: PARTY_WALL_COLOR }} aria-hidden="true" />
          Party walls
        </span>
      )}
    </div>
  )
}
