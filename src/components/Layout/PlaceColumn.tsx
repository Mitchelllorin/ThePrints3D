/**
 * PLACE — the column the rail's Place opens.
 *
 * Mitchell, 26 Dec 2026, filming Draw It for a promo: the picker has to look
 * professional, and if a better system is faster, use it. What it was: forty
 * rows in one list, emoji for icons, running the full height of the screen over
 * the plan. What it is now:
 *
 *  • NINE TABS, ONE GROUP. Doors, Living, Bedroom, Kitchen, Bath, Building,
 *    and the three trades (Plumbing, Electrical, HVAC, added 28 Dec 2026 so every
 *    part is placed the same way) as short words across the top, three to a
 *    row; under them only that group's items. Doors and
 *    windows are open first, because that is what you place while drawing. The
 *    column is as tall as the group, not the whole screen.
 *  • DRAWN. Every item is its plan symbol (PlaceIcon), thin and monochrome like
 *    the rail, instead of a column of emoji.
 *  • DRAG IT OUT. Press an item and pull it sideways onto the plan: it follows
 *    the finger and lands where you let go, on the wall if it is a door or a
 *    window. One movement in place of tap the item, then tap the plan. A plain
 *    tap still arms it the old way, so nothing anyone knows stops working.
 *
 * Place multiple lives on the placement bar, where it already was; Line up
 * with walls stays here at the foot. Remembers the tab you last had open.
 */
import { useRef, useState } from 'react'
import { groupOf, placeGroups, placeTabMemory, TRADE_GROUPS, type PlaceGroupId } from '../../data/placeGroups'
import { requirePro, useIsPro } from '../Pro/usePro'
import PlaceIcon from './PlaceIcon'
import styles from './RailCascade.module.css'

const memory = placeTabMemory
function remember(group: PlaceGroupId) { memory.group = group }

/** How far a finger has to pull sideways before it is a drag, not a tap. */
const DRAG_OUT_PX = 14

type Props = {
  armedType: string | null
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

export default function PlaceColumn({ armedType, lineUp, setLineUp, onPick, onDragOut }: Props) {
  const isPro = useIsPro()
  // The trade tabs are Pro, like the trade layers: shown to everyone, opened
  // through the same upgrade gate. A trade tab remembered from a Pro session
  // does not open on its own without Pro.
  const groups = placeGroups()
  const [open, setOpen] = useState<PlaceGroupId>(() => {
    const g = groupOf(armedType) ?? memory.group
    return TRADE_GROUPS.has(g) && !isPro ? 'openings' : g
  })
  const group = groups.find((g) => g.id === open) ?? groups[0]

  // The press that might become a drag. Capture is let go at once, so when the
  // finger leaves the row the moves go to whatever is under it: the plan.
  const press = useRef<{ id: number; x: number; y: number; type: string; out: boolean } | null>(null)

  return (
    <div className={`${styles.col} ${styles.placeCol}`} role="group" aria-label="Place">
      <div className={styles.placeTabs} role="tablist" aria-label="What to place">
        {groups.map((g) => (
          <button
            key={g.id}
            role="tab"
            aria-selected={g.id === group.id}
            className={`${styles.placeTab} ${g.id === group.id ? styles.placeTabOn : ''}`}
            title={g.label}
            onClick={() => {
              const show = () => { remember(g.id); setOpen(g.id) }
              if (TRADE_GROUPS.has(g.id) && !isPro) requirePro(`${g.label} parts`, show)
              else show()
            }}
          >
            {g.tab}
          </button>
        ))}
      </div>

      <div className={styles.placeItems} role="tabpanel" aria-label={group.label}>
        {group.items.map((item) => (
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
  )
}
