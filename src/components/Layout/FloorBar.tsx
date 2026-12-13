/**
 * FLOOR BAR — pick a floor, then a room, the way you go from the plan sheet to
 * a detail sheet in a set of drawings (Mitchell, 13 Dec 2026).
 *
 * TAP A FLOOR to see it on its own; the camera swings onto it and each room on
 * it gets a tag you can tap to cut down to that room. Tap the same floor again
 * to go back up a step (from a room to its floor, from a floor to the whole
 * building). All always goes back to the whole building.
 *
 * HOLD A FLOOR to see past it (faded to 15%). That was the first step of a
 * three-tap cycle (normal → faded → isolated), which made the thing people want
 * most, one floor on its own, the slowest to reach. Isolating is the tap now;
 * fading moved to the hold. See docs/INTERACTIONS.md.
 */
import { useRef } from 'react'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { useAppStore } from '../../store/useAppStore'
import { levelLabel, levelShort } from '../../data/traceLayers'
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
  // Floors are named as the drawing set names them: P2, P1, L1, L2 under a
  // multi-family building, 1, 2, 3 on a house.
  const levelNaming = useAppStore((s) => s.levelNaming)
  const hold = useRef<{ timer: number | null; fired: boolean }>({ timer: null, fired: false })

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
    // Past seven (a parkade under a six-storey building) three to a row.
    <div className={`${styles.floorBar} ${floors.length > 3 ? styles.floorBarGrid : ''} ${floors.length > 7 ? styles.floorBarGrid3 : ''}`}>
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
            aria-label={`${levelLabel(i, levelNaming)}, ${state}`}
            title={isolated ? 'Tap to go back' : 'Tap to show on its own · hold to fade'}
          >{levelShort(i, levelNaming)}</button>
        )
      })}
      {isolatedRoom && (
        // Where you are and the way back up, under the floors. The name is a
        // readout (plain text); Back is the control.
        <div className={styles.floorRoom}>
          <span className={styles.floorRoomName} title={isolatedRoom.label}>{isolatedRoom.label}</span>
          <button
            type="button"
            className={styles.floorBtn}
            onClick={() => setIsolatedRoom(null)}
            aria-label={`Back to the whole of ${levelLabel(isolatedRoom.level, levelNaming)}`}
          >Back</button>
        </div>
      )}
    </div>
  )
}
