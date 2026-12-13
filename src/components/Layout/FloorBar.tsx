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
 * HOLD A FLOOR to see past it (faded to 15%). That was the first step of a
 * three-tap cycle (normal → faded → isolated), which made the thing people want
 * most, one floor on its own, the slowest to reach. Isolating is the tap now;
 * fading moved to the hold. See docs/INTERACTIONS.md.
 */
import { useRef } from 'react'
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
  const hold = useRef<{ timer: number | null; fired: boolean }>({ timer: null, fired: false })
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
      {isolatedRoom && (
        // Where you are and the way back up, under the floors. The name is a
        // readout (plain text); Back is the control.
        <div className={styles.floorRoom}>
          {isolatedRoom.parent && (
            <span className={styles.floorRoomName} title={isolatedRoom.parent.label}>{isolatedRoom.parent.label}</span>
          )}
          <span className={styles.floorRoomName} title={isolatedRoom.label}>{isolatedRoom.label}</span>
          <button
            type="button"
            className={styles.floorBtn}
            // One step back up: a room in a suite goes back to the suite.
            onClick={() => setIsolatedRoom(isolatedRoom.parent ?? null)}
            aria-label={isolatedRoom.parent
              ? `Back to the whole of ${isolatedRoom.parent.label}`
              : `Back to the whole of ${levelSpoken(isolatedRoom.level)}`}
          >Back</button>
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
