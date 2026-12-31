/**
 * AdaptiveSharpness — keeps the picture as sharp as this device can draw it
 * (31 Dec 2026, the graphics upgrade; lib/graphics/levels has the why). The
 * same component in AutoMotive3D.
 *
 * Times the gap between frames drawn one after another; a long gap is the
 * canvas resting, not a slow frame, and is left out. Every 30 drawn frames it
 * steps the resolution a quarter up or down between the level's floor and
 * ceiling.
 */
import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { GFX_HOLD, nextPixelRatio } from '../../lib/graphics/levels'

const WINDOW = 30
const IDLE_GAP = 0.1

export default function AdaptiveSharpness({ min, max }: { min: number; max: number }) {
  const setDpr = useThree((s) => s.setDpr)
  const acc = useRef({ sum: 0, n: 0, ratio: max })

  useEffect(() => {
    acc.current = { sum: 0, n: 0, ratio: max }
    setDpr(max)
  }, [min, max, setDpr])

  useFrame((_, delta) => {
    if (GFX_HOLD || delta > IDLE_GAP || delta <= 0) return
    const a = acc.current
    a.sum += delta * 1000
    a.n += 1
    if (a.n < WINDOW) return
    const next = nextPixelRatio(a.sum / a.n, a.ratio, min, max)
    a.sum = 0
    a.n = 0
    if (next !== a.ratio) {
      a.ratio = next
      setDpr(next)
    }
  })
  return null
}
