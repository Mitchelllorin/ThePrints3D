/**
 * The dancing print's line: one dry remark while the drawing is off the clock,
 * plain text along the top edge of the viewer. Never in the middle, where the
 * print is dancing, and never a plate.
 *
 * It reads the shared idle state on its own clock and writes straight to the
 * element, so the gag still costs no React renders. While the app is awake it
 * only looks in four times a second.
 */
import { useEffect, useRef } from 'react'
import { printIdle } from '../../lib/idle/printIdle'
import styles from './ModelViewer.module.css'

export default function IdleLine() {
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    let timer = 0
    let shown = 0
    let text = ''
    const tick = () => {
      const node = el.current
      if (!node) return
      const want = printIdle.show
      shown += (want - shown) * 0.25
      if (shown < 0.004 && want === 0) shown = 0
      if (printIdle.line !== text && want > 0) {
        text = printIdle.line
        node.textContent = text
      }
      node.style.opacity = String(Math.round(shown * 100) / 100)
      if (want > 0 || shown > 0) raf = requestAnimationFrame(tick)
      else timer = window.setTimeout(tick, 250)
    }
    tick()
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(timer)
    }
  }, [])
  return <div ref={el} className={styles.idleLine} aria-hidden="true" />
}
