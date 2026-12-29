/**
 * TopIcons — persistent global actions, fixed top-right: Undo ↩, Walk, zoom.
 * Walk stands you in the model at eye height (Viewer3D/walk); while walking it
 * reads Exit and the zooms step aside.
 * Sits BELOW the brand line, not level with it: the wordmark and the mark own
 * the top row on their own, and these four sit underneath.
 * (Clear lives at the foot of the left rail — the most destructive action wants
 * to be nowhere near the buttons you tap without looking.)
 * (Build / Settings / Place open from their own always-visible edge-drawer tabs,
 * so they're no longer icons here.)
 * Plain-text tooltip to the LEFT on hover (CSS ::before). No emoji, no SVG.
 *
 * OPEN A PLAN LIVES HERE BECAUSE IT IS A ONCE-A-SESSION ACT.
 *
 * It used to exist only on the empty workspace — "Open a plan" among the start
 * chips — so the moment there was a drawing loaded the way to open another one
 * was gone, unless you knew that dragging a file onto the canvas worked. Opening
 * the next job is exactly what the top edge is for: status and the things you
 * touch once a session, not the tools you work with. It sits left of Undo
 * because Undo is the one you reach for in a hurry.
 */
import type { ReactNode } from 'react'
import styles from './TopIcons.module.css'
import { zoomCamera } from '../Viewer3D/cameraControls'
import { useWalkStore } from '../../store/useWalkStore'
import { useAppStore } from '../../store/useAppStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'

/** A plan sheet: page, folded corner, two lines of drawing on it. Drawn for the
 *  same reason the rail's glyphs are — a coloured emoji would be the one blob in
 *  a row of thin monochrome marks, and it would not take the theme's ink. */
function PlanSheetIcon() {
  return (
    <svg
      viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden
    >
      <path d="M6 2.8h8l4 4v14.4H6z" />
      <path d="M14 2.8v4h4" />
      <path d="M9 11.5h6M9 15h4" />
      <path d="M9 18.5h2" />
    </svg>
  )
}

/** A disk: save and load jobs. Thin monochrome, like the plan sheet. */
function SaveIcon() {
  return (
    <svg
      viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden
    >
      <path d="M4 4h12.5L20 7.5V20H4z" />
      <path d="M8 4v5h7V4" />
      <path d="M7.5 20v-6h9v6" />
    </svg>
  )
}

/** A figure mid-stride: walk the building at eye height. */
function WalkIcon() {
  return (
    <svg
      viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden
    >
      <circle cx="13" cy="4" r="1.8" />
      <path d="M12.5 7.5l-2 6 3 3v4.5" />
      <path d="M10.5 13.5L8 21" />
      <path d="M12.5 7.5l3.5 3 2.5 .5" />
      <path d="M12 8.5L8.5 10.5 7 13.5" />
    </svg>
  )
}

interface BtnProps {
  label: string
  glyph: ReactNode
  /** Print the label under the glyph instead of only on hover. */
  showLabel?: boolean
  active?: boolean
  disabled?: boolean
  onClick: () => void
}

function IconBtn({ label, glyph, showLabel, active, disabled, onClick }: BtnProps) {
  return (
    <button
      className={`${styles.btn} ${active ? styles.active : ''}`}
      onClick={onClick}
      disabled={disabled}
      data-tip={showLabel ? undefined : label}
      aria-label={label}
    >
      <span aria-hidden="true">{glyph}</span>
      {showLabel && <span className={styles.btnLabel} aria-hidden="true">{label}</span>}
    </button>
  )
}

interface Props {
  onUndo: () => void
  /** Redo is only on the bar once there is something to redo, so a phone keeps
   *  its room until the moment Undo went one step too far. */
  onRedo?: () => void
  canRedo?: boolean
  /** Opens Save & open: a plan (PDF / photo), a saved file, or a saved job. */
  onOpenPlan: () => void
  /** Save & load jobs. On the top bar because a job list you cannot find is a
   *  job list that does not exist (Mitchell, 18 Nov: it has to be right there in
   *  the main UI, not inside Settings). */
  onOpenJobs: () => void
  canUndo?: boolean
}

export default function TopIcons(p: Props) {
  const walking = useWalkStore((s) => s.walking)
  const setWalking = useWalkStore((s) => s.setWalking)
  // Walking needs a 3D model and the 3D view: not the flat plan, not mid-trace.
  const modelUp = useAppStore((s) => s.model.status === 'ready')
  const planView = useFloorplanLocalStore((s) => s.planView)
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const canWalk = modelUp && !planView && !traceMode
  return (
    <div className={`${styles.bar} ${p.canRedo ? styles.hasRedo : ''}`}>
      <IconBtn label="Save" glyph={<SaveIcon />} showLabel onClick={p.onOpenJobs} />
      <IconBtn label="Open" glyph={<PlanSheetIcon />} showLabel onClick={p.onOpenPlan} />
      <IconBtn label="Undo" glyph="↩" showLabel disabled={!p.canUndo} onClick={p.onUndo} />
      {p.canRedo && p.onRedo && <IconBtn label="Redo" glyph="↪" showLabel onClick={p.onRedo} />}
      {(canWalk || walking) && (
        <IconBtn
          label={walking ? 'Exit' : 'Walk'}
          glyph={walking ? '✕' : <WalkIcon />}
          showLabel
          active={walking}
          onClick={() => setWalking(!walking)}
        />
      )}
      {/* Zoom is the orbit camera's; walking, you zoom by walking closer. */}
      {!walking && <span className={styles.zoom}><IconBtn label="Zoom in" glyph="+" onClick={() => zoomCamera(0.83)} /></span>}
      {!walking && <span className={styles.zoom}><IconBtn label="Zoom out" glyph="−" onClick={() => zoomCamera(1.2)} /></span>}
    </div>
  )
}
