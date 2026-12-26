/**
 * PLACE — the column the rail's Place opens.
 *
 * Mitchell, 26 Dec 2026, filming Draw It for a promo: the picker has to look
 * professional, and if a better system is faster, use it. What it was: forty
 * rows in one list, emoji for icons, running the full height of the screen over
 * the plan. What it is now:
 *
 *  • GROUPED. One group open at a time, Doors and windows first. The other
 *    groups are one line each, so the column is as tall as what is in it, not
 *    the whole screen, and the plan beside it stays in view.
 *  • DRAWN. Every item is its plan symbol (PlaceIcon), thin and monochrome like
 *    the rail, instead of a column of emoji.
 *  • DRAG IT OUT. Press an item and pull it sideways onto the plan: it lands
 *    where you let go, on the wall if it is a door or window. One movement in
 *    place of tap the item, then tap the plan. A plain tap still arms it the
 *    old way, so nothing anyone already knows stops working.
 *
 * Remembers the group you last had open, for the next time it opens.
 */
import { useRef, useState } from 'react'
import { groupOf, placeGroups, type PlaceGroupId } from '../../data/placeGroups'
import PlaceIcon from './PlaceIcon'
import styles from './RailCascade.module.css'

/** The group last left open, for the next time the column opens. */
const memory: { group: PlaceGroupId | null } = { group: 'openings' }
function remember(group: PlaceGroupId | null) { memory.group = group }

/** How far a finger has to pull sideways before it is a drag, not a tap. */
const DRAG_OUT_PX = 14

type Props = {
  armedType: string | null
  keepPlacing: boolean
  setKeepPlacing: (on: boolean) => void
  lineUp: boolean
  setLineUp: (on: boolean) => void
  /** A tap: arm the item (or put it down if it is already armed). */
  onPick: (type: string) => void
  /** A drag: arm it and close the column, so the plan under the finger takes the rest of the gesture. */
  onDragOut: (type: string) => void
}

function Check({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="4" y="4" width="16" height="16" rx="2.5" />
      {on && <path d="M8 12.5l2.8 2.8L16.5 9" />}
    </svg>
  )
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden
      style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 0.14s ease' }}>
      <path d="M9 6l6 6-6 6" />
    </svg>
  )
}

export default function PlaceColumn({ armedType, keepPlacing, setKeepPlacing, lineUp, setLineUp, onPick, onDragOut }: Props) {
  const groups = placeGroups()
  const [open, setOpen] = useState<PlaceGroupId | null>(() => groupOf(armedType) ?? memory.group)
  const toggle = (id: PlaceGroupId) => {
    const next = open === id ? null : id
    remember(next)
    setOpen(next)
  }

  // The press that might become a drag. Capture is let go at once, so when the
  // finger leaves the row the moves go to whatever is under it: the plan.
  const press = useRef<{ id: number; x: number; y: number; type: string; out: boolean } | null>(null)

  return (
    <div className={`${styles.col} ${styles.placeCol}`} role="group" aria-label="Place">
      {groups.map((g) => {
        const isOpen = open === g.id
        return (
          <div key={g.id} className={styles.placeGroup}>
            <button
              className={`${styles.groupHead} ${isOpen ? styles.groupHeadOpen : ''}`}
              onClick={() => toggle(g.id)}
              aria-expanded={isOpen}
            >
              <span className={styles.groupLabel}>{g.label}</span>
              <Chevron open={isOpen} />
            </button>
            {isOpen && g.items.map((item) => (
              <button
                key={item.type}
                className={`${styles.row} ${styles.placeRow} ${armedType === item.type ? styles.rowActive : ''}`}
                title={item.label}
                aria-pressed={armedType === item.type}
                onPointerDown={(e) => {
                  press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, type: item.type, out: false }
                  try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* not captured */ }
                }}
                onPointerMove={(e) => {
                  const p = press.current
                  if (!p || p.out || p.id !== e.pointerId || e.buttons === 0) return
                  const dx = e.clientX - p.x
                  const dy = e.clientY - p.y
                  if (dx > DRAG_OUT_PX && dx > Math.abs(dy) * 0.7) {
                    p.out = true
                    onDragOut(p.type)
                  }
                }}
                onPointerCancel={() => { press.current = null }}
                onClick={() => {
                  const dragged = press.current?.out
                  press.current = null
                  if (!dragged) onPick(item.type)
                }}
              >
                <span className={styles.placeGlyph}><PlaceIcon type={item.type} /></span>
                <span className={styles.rowLabel}>{item.label}</span>
              </button>
            ))}
          </div>
        )
      })}

      <div className={styles.placeOptions}>
        {/* PLACE MULTIPLE: the picked item stays armed after each drop; tap it
            again here (or Escape) to put it down. */}
        <button
          className={`${styles.row} ${styles.optionRow} ${keepPlacing ? styles.rowActive : ''}`}
          onClick={() => setKeepPlacing(!keepPlacing)}
          aria-pressed={keepPlacing}
          title="Stay armed after each drop, to place several in a row"
        >
          <span className={styles.placeGlyph}><Check on={keepPlacing} /></span>
          <span className={styles.rowLabel}>Place multiple</span>
        </button>
        {/* Place first, draw the walls after: a wall drawn through or beside
            what is already down lines it up. Off, nothing moves. */}
        <button
          className={`${styles.row} ${styles.optionRow} ${lineUp ? styles.rowActive : ''}`}
          onClick={() => setLineUp(!lineUp)}
          aria-pressed={lineUp}
          title="A wall drawn later lines up what is already placed"
        >
          <span className={styles.placeGlyph}><Check on={lineUp} /></span>
          <span className={styles.rowLabel}>Line up with walls</span>
        </button>
      </div>
    </div>
  )
}
