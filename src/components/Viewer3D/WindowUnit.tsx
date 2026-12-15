/**
 * A window in its opening: a white frame round a pane of glass. The frame is
 * solid, so a window still reads through a wall it has not been cut into yet.
 * One mesh for the frame, not four: a low-rise has a couple of hundred windows.
 */
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { Edges } from '@react-three/drei'
import { FRAME, GLASS, OPENING_EDGE } from './openingFinish'

export default function WindowUnit({ w, h, d, xray }: { w: number; h: number; d: number; xray: boolean }) {
  const t = Math.min(0.06, w / 6, h / 6)
  const frame = useMemo(() => {
    const rect = <T extends THREE.Path>(p: T, x: number, y: number): T => {
      p.moveTo(-x, -y); p.lineTo(x, -y); p.lineTo(x, y); p.lineTo(-x, y); p.closePath()
      return p
    }
    const shape = rect(new THREE.Shape(), w / 2, h / 2)
    shape.holes.push(rect(new THREE.Path(), w / 2 - t, h / 2 - t))
    const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false })
    g.translate(0, 0, -d / 2)
    return g
  }, [w, h, d, t])
  useEffect(() => () => frame.dispose(), [frame])
  return (
    <>
      <mesh geometry={frame}>
        <meshStandardMaterial color={FRAME} roughness={0.7} metalness={0}
          transparent={xray} opacity={xray ? 0.18 : 1} depthWrite={!xray} />
        {!xray && <Edges color={OPENING_EDGE} lineWidth={1} />}
      </mesh>
      <mesh>
        <boxGeometry args={[w - 2 * t, h - 2 * t, d / 3]} />
        {/* Writes depth, or the wall behind it wins and the window is gone. */}
        <meshStandardMaterial color={GLASS} roughness={0.25} metalness={0}
          transparent opacity={xray ? 0.12 : 0.5} depthWrite={!xray} />
      </mesh>
    </>
  )
}
