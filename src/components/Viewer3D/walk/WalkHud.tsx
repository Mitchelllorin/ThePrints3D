/**
 * What is on screen while walking. As little as possible: you are there to look
 * at the building.
 *
 *  • The minimap, top left: the floor you are on, cut at plan height the way a
 *    drawn floor plan is, plan-up like the drawings and plan view, with you as
 *    an arrow pointing the way you face. Only the arrow turns, so the plan stays
 *    the plan you read on the sheet. It takes no touches.
 *  • The dash, top right: plain text, no panel. The floor you stand on, in
 *    your units, and how you are moving and how fast.
 *  • The thumbstick ring, drawn where your thumb went down, only while it is
 *    down. An outline, nothing filled.
 *  • Up a floor / Down a floor, on the right edge, only when there is a floor
 *    straight above or below to go to.
 *  • How to drive, said once when you go in, then gone.
 *
 * The way out is the Walk button itself, top right, which reads Exit while you
 * are walking. Escape works on a keyboard.
 */
import { useEffect, useRef, useState } from 'react'
import { useWalkStore, walkLive } from '../../../store/useWalkStore'
import { useConfigStore } from '../../../store/useConfigStore'
import { formatMeasureMm } from '../../../services/unitConverter'
import styles from './WalkHud.module.css'

const STICK = 56
/** Minimap: side in CSS pixels and metres from you to its edge. */
const MAP_PX = 112
const MAP_REACH = 8
const HINT_MS = 6000
const COARSE = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

export default function WalkHud() {
  const walking = useWalkStore((s) => s.walking)
  const activeUnit = useConfigStore((s) => s.activeUnit)
  const lengthFormat = useConfigStore((s) => s.lengthFormat)
  const [live, setLive] = useState({ stick: walkLive.stick, feetY: 0, canUp: false, canDown: false, ready: false, speed: 0, strafing: false })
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
          speed: Math.round(walkLive.speed * 10) / 10,
          strafing: walkLive.strafing,
        })
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [walking])

  if (!walking) return null

  const elev = Math.round(live.feetY * 1000)
  const level = elev === 0 ? '0' : `${elev > 0 ? '+' : '−'}${formatMeasureMm(Math.abs(elev), activeUnit, lengthFormat)}`

  const metric = activeUnit === 'mm' || activeUnit === 'cm' || activeUnit === 'm'
  const speed = metric ? `${(live.speed * 3.6).toFixed(1)} km/h` : `${(live.speed * 2.23694).toFixed(1)} mph`
  const pace = live.speed < 0.05 ? 'Standing' : live.strafing ? 'Sidestepping' : live.speed > 2 ? 'Jogging' : 'Walking'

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
      {live.ready && <MiniMap />}
      {live.ready && (
        <div className={styles.dash} aria-live="polite">
          <span>Floor {level}</span>
          <span>{pace}{live.speed >= 0.05 ? ` ${speed}` : ''}</span>
        </div>
      )}
      {hint && (
        <div className={styles.hint}>
          {COARSE
            ? 'Left thumb walks and steers, right thumb looks. Hold both to sidestep'
            : 'Drag left side to walk and steer, right side to look, both to sidestep. W S walk, A D turn, Q E sidestep, Shift jogs, Esc exits'}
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

/**
 * The plan round you, drawn straight to a canvas ten times a second from
 * walkLive: it changes every step, and nothing in React needs to know.
 */
function MiniMap() {
  const ref = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const cv = ref.current
    const ctx = cv?.getContext('2d')
    if (!cv || !ctx) return undefined
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    cv.width = MAP_PX * dpr
    cv.height = MAP_PX * dpr
    const k = MAP_PX / 2 / MAP_REACH
    let raf = 0
    let last = 0
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw)
      if (t - last < 100) return
      last = t
      const { x, z, heading, plan } = walkLive
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, MAP_PX, MAP_PX)
      // Plan-up, as on the sheet: screen up is the model's −Z, right is +X.
      ctx.save()
      ctx.translate(MAP_PX / 2, MAP_PX / 2)
      ctx.beginPath()
      for (let i = 0; i < plan.length; i += 4) {
        ctx.moveTo((plan[i] - x) * k, (plan[i + 1] - z) * k)
        ctx.lineTo((plan[i + 2] - x) * k, (plan[i + 3] - z) * k)
      }
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.9)'
      ctx.lineWidth = 1.25
      ctx.lineCap = 'round'
      ctx.stroke()
      // You: an arrowhead pointing the way you face. Only it turns.
      ctx.rotate(-heading)
      ctx.beginPath()
      ctx.moveTo(0, -8)
      ctx.lineTo(6, 6)
      ctx.lineTo(0, 2.5)
      ctx.lineTo(-6, 6)
      ctx.closePath()
      ctx.fillStyle = '#38bdf8'
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)'
      ctx.lineWidth = 1
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [])

  return <canvas ref={ref} className={styles.map} style={{ width: MAP_PX, height: MAP_PX }} aria-hidden="true" />
}
