/**
 * What is on screen while walking. As little as possible: you are there to look
 * at the building.
 *
 *  • The thumbstick ring, drawn where your thumb went down, only while it is
 *    down. An outline, nothing filled.
 *  • One line of plain text: the floor you are standing on, in your units.
 *  • Up a floor / Down a floor, on the right edge, only when there is a floor
 *    straight above or below to go to — for a building with no stair placed,
 *    and for anyone who does not want to climb six flights.
 *  • How to move, said once when you go in, then gone.
 *
 * The way out is the Walk button itself, top right, which reads Exit while you
 * are walking. Escape works on a keyboard.
 */
import { useEffect, useState } from 'react'
import { useWalkStore, walkLive } from '../../../store/useWalkStore'
import { useConfigStore } from '../../../store/useConfigStore'
import { formatMeasureMm } from '../../../services/unitConverter'
import styles from './WalkHud.module.css'

const STICK = 56
const HINT_MS = 6000
const COARSE = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

export default function WalkHud() {
  const walking = useWalkStore((s) => s.walking)
  const activeUnit = useConfigStore((s) => s.activeUnit)
  const lengthFormat = useConfigStore((s) => s.lengthFormat)
  const [live, setLive] = useState({ stick: walkLive.stick, feetY: 0, canUp: false, canDown: false, ready: false })
  const [hint, setHint] = useState(false)

  useEffect(() => {
    if (!walking) return undefined
    let raf = 0
    let last = 0
    let start = -1
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop)
      if (start < 0) start = t
      setHint(t - start < HINT_MS)
      // The ring follows the thumb every frame; the rest barely changes.
      if (walkLive.stick || t - last > 120) {
        last = t
        const st = walkLive.stick
        setLive({
          stick: st ? { ...st } : null,
          feetY: walkLive.feetY,
          canUp: walkLive.canUp,
          canDown: walkLive.canDown,
          ready: walkLive.ready,
        })
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [walking])

  if (!walking) return null

  const elev = Math.round(live.feetY * 1000)
  const level = elev === 0 ? '0' : `${elev > 0 ? '+' : '−'}${formatMeasureMm(Math.abs(elev), activeUnit, lengthFormat)}`

  let knob: { x: number; y: number } | null = null
  if (live.stick) {
    const dx = live.stick.x - live.stick.x0
    const dy = live.stick.y - live.stick.y0
    const m = Math.hypot(dx, dy)
    const k = m > STICK ? STICK / m : 1
    knob = { x: live.stick.x0 + dx * k, y: live.stick.y0 + dy * k }
  }

  return (
    <>
      {live.ready && <div className={styles.readout} aria-live="polite">Floor at {level}</div>}
      {hint && (
        <div className={styles.hint}>
          {COARSE ? 'Left thumb walks, right thumb looks' : 'Left side drag walks, right side drag looks. WASD and Shift on a keyboard, Esc to exit'}
        </div>
      )}
      {live.stick && knob && (
        <>
          <div className={styles.ring} style={{ left: live.stick.x0, top: live.stick.y0, width: STICK * 2, height: STICK * 2 }} />
          <div className={styles.knob} style={{ left: knob.x, top: knob.y }} />
        </>
      )}
      {(live.canUp || live.canDown) && (
        <div className={styles.levels}>
          {live.canUp && (
            <button type="button" className={styles.levelBtn} onClick={() => { walkLive.levelStep = 1 }}>Up a floor</button>
          )}
          {live.canDown && (
            <button type="button" className={styles.levelBtn} onClick={() => { walkLive.levelStep = -1 }}>Down a floor</button>
          )}
        </div>
      )}
    </>
  )
}
