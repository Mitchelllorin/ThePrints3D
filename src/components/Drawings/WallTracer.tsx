import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ParsedWall } from '../../types'
import { reduceStrokeToWall } from '../../services/wallTraceReducer'
import type { StrokePoint } from '../../services/wallTraceReducer'
import styles from './WallTracer.module.css'

export const WALL_COLOR_AUTO = 'rgba(52,211,153,0.55)'
export const WALL_COLOR_LOW_CONFIDENCE = 'rgba(251,191,36,0.55)'
export const WALL_COLOR_USER = '#60a5fa'

export const WALL_LEGEND_AUTO = 'rgb(52,211,153)'
export const WALL_LEGEND_LOW_CONFIDENCE = 'rgb(251,191,36)'

const DRAG_THRESHOLD = 8

type Phase = 'idle' | 'point-a' | 'point-b'

interface Props {
  active: boolean
  imageWidth: number
  imageHeight: number
  walls: ParsedWall[]
  snapToAngles?: boolean
  onAddWall: (wall: ParsedWall) => void
  onRequestConfirm?: (wall: ParsedWall, midpoint: { x: number; y: number }) => void
  onFirstPointPlaced?: (point: StrokePoint) => void
}

export default function WallTracer({
  active,
  imageWidth,
  imageHeight,
  walls,
  snapToAngles = true,
  onAddWall,
  onRequestConfirm,
  onFirstPointPlaced
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [phase, setPhase] = useState<Phase>('point-a')
  const [anchor, setAnchor] = useState<StrokePoint | null>(null)
  const [cursor, setCursor] = useState<StrokePoint | null>(null)
  const isDragging = useRef(false)

  const userWalls = useMemo(() => walls.filter(w => w.source === 'user'), [walls])
  const autoWalls = useMemo(() => walls.filter(w => w.source !== 'user'), [walls])

  // FIX: allow undefined OR null
  const emitWall = useCallback(
    (startPt: StrokePoint, endPt: StrokePoint): ParsedWall | null => {
      const wall = reduceStrokeToWall([startPt, endPt], { snapToAngles })

      if (wall == null) return null

      const midX = (wall.x1 + wall.x2) / 2
      const midY = (wall.y1 + wall.y2) / 2

      if (onRequestConfirm) {
        onRequestConfirm(wall, { x: midX, y: midY })
      } else {
        onAddWall(wall)
      }

      return wall
    },
    [onRequestConfirm, onAddWall, snapToAngles]
  )

  const resetToPointA = useCallback(() => {
    isDragging.current = false
    setAnchor(null)
    setCursor(null)
    setPhase('point-a')
  }, [])

  useEffect(() => {
    if (active) {
      setPhase(p => (p === 'idle' ? 'point-a' : p))
    } else {
      setPhase('idle')
      setAnchor(null)
      setCursor(null)
      isDragging.current = false
    }
  }, [active])

  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.max(1, Math.floor(canvas.clientWidth * dpr))
    canvas.height = Math.max(1, Math.floor(canvas.clientHeight * dpr))
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight)

    const sx = canvas.clientWidth / imageWidth
    const sy = canvas.clientHeight / imageHeight

    // AUTO WALLS
    for (const wall of autoWalls) {
      const confidence = wall.detectionConfidence ?? 1
      const low = confidence < 0.65

      ctx.strokeStyle = low ? WALL_COLOR_LOW_CONFIDENCE : WALL_COLOR_AUTO
      ctx.lineWidth = Math.max(
        3,
        (wall.thickness > 1 ? wall.thickness : 4) * ((sx + sy) / 2) * 0.35
      )
      ctx.setLineDash(low ? [4, 4] : [])

      ctx.beginPath()
      ctx.moveTo(wall.x1 * sx, wall.y1 * sy)
      ctx.lineTo(wall.x2 * sx, wall.y2 * sy)
      ctx.stroke()
    }

    ctx.setLineDash([])

    // USER WALLS
    for (const wall of userWalls) {
      ctx.strokeStyle = WALL_COLOR_USER
      ctx.lineWidth = Math.max(4, wall.thickness * ((sx + sy) / 2))

      ctx.beginPath()
      ctx.moveTo(wall.x1 * sx, wall.y1 * sy)
      ctx.lineTo(wall.x2 * sx, wall.y2 * sy)
      ctx.stroke()
    }

    // POINT A MARKER
    if (anchor) {
      const px = anchor.x * sx
      const py = anchor.y * sy

      ctx.fillStyle = '#38bdf8'
      ctx.beginPath()
      ctx.arc(px, py, 6, 0, Math.PI * 2)
      ctx.fill()

      ctx.strokeStyle = '#f1f5f9'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(px, py, 6, 0, Math.PI * 2)
      ctx.stroke()

      ctx.fillStyle = '#38bdf8'
      ctx.font = 'bold 12px sans-serif'
      ctx.fillText('A', px + 10, py + 4)
    }

    // PREVIEW LINE
    if (anchor && cursor && phase === 'point-b') {
      const x1 = anchor.x * sx
      const y1 = anchor.y * sy
      const x2 = cursor.x * sx
      const y2 = cursor.y * sy

      ctx.strokeStyle = '#f59e0b'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()

      const angle = Math.atan2(y2 - y1, x2 - x1)
      const headLen = 11

      ctx.fillStyle = '#f59e0b'

      // END ARROW
      ctx.beginPath()
      ctx.moveTo(x2, y2)
      ctx.lineTo(x2 - headLen * Math.cos(angle - 0.4), y2 - headLen * Math.sin(angle - 0.4))
      ctx.lineTo(x2 - headLen * Math.cos(angle + 0.4), y2 - headLen * Math.sin(angle + 0.4))
      ctx.closePath()
      ctx.fill()

      // START ARROW
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x1 + headLen * Math.cos(angle - 0.4), y1 + headLen * Math.sin(angle - 0.4))
      ctx.lineTo(x1 + headLen * Math.cos(angle + 0.4), y1 + headLen * Math.sin(angle + 0.4))
      ctx.closePath()
      ctx.fill()

      // END DOT
      ctx.beginPath()
      ctx.arc(x2, y2, 4, 0, Math.PI * 2)
      ctx.fill()

      const livePx = Math.hypot(cursor.x - anchor.x, cursor.y - anchor.y)
      if (livePx > 0) {
        const mx = (x1 + x2) / 2
        const my = (y1 + y2) / 2

        ctx.fillStyle = 'rgba(15,23,42,0.85)'
        ctx.strokeStyle = '#f59e0b'
        ctx.lineWidth = 1

        ctx.beginPath()
        ctx.roundRect(mx - 52, my - 24, 104, 20, 4)
        ctx.fill()
        ctx.stroke()

        ctx.fillStyle = '#fbbf24'
        ctx.font = '12px ui-monospace, monospace'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(`${livePx.toFixed(0)} px`, mx, my - 14)
      }
    }

    // POINT B HOVER DOT
    if (phase === 'point-a' && cursor) {
      ctx.fillStyle = '#38bdf8'
      ctx.beginPath()
      ctx.arc(cursor.x * sx, cursor.y * sy, 5, 0, Math.PI * 2)
      ctx.fill()
    }
  }, [imageHeight, imageWidth, userWalls, autoWalls, anchor, cursor, phase])

  useEffect(() => {
    redraw()
  }, [redraw])

  const eventToPoint = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>): StrokePoint | null => {
      const canvas = canvasRef.current
      if (!canvas) return null

      const rect = canvas.getBoundingClientRect()
      const rx = (event.clientX - rect.left) / rect.width
      const ry = (event.clientY - rect.top) / rect.height

      return {
        x: Math.max(0, Math.min(imageWidth, rx * imageWidth)),
        y: Math.max(0, Math.min(imageHeight, ry * imageHeight))
      }
    },
    [imageHeight, imageWidth]
  )

  // POINTER DOWN
  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (!active) return
      if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return

      const p = eventToPoint(event)
      if (!p) return

      event.currentTarget.setPointerCapture(event.pointerId)

      if (phase === 'point-a' || !anchor) {
        setAnchor(p)
        setCursor(p)
        setPhase('point-b')
        isDragging.current = true
        onFirstPointPlaced?.(p)
        return
      }

      if (phase === 'point-b' && !isDragging.current) {
        const built = emitWall(anchor, p)
        if (built) {
          const nextStart = { x: built.x2, y: built.y2 }
          setAnchor(nextStart)
          setCursor(nextStart)
          setPhase('point-b')
        } else {
          setCursor(p)
        }
        return
      }

      isDragging.current = true
    },
    [active, eventToPoint, phase, anchor, emitWall, onFirstPointPlaced]
  )

  // POINTER MOVE
  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (!active) return
      const p = eventToPoint(event)
      if (!p) return

      if (phase === 'point-a' || phase === 'point-b') {
        setCursor(p)
      }
    },
    [active, eventToPoint, phase]
  )

  // POINTER UP
  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (!active) return

      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }

      if (phase !== 'point-b' || !anchor) {
        isDragging.current = false
        return
      }

      const endPt = eventToPoint(event)
      if (!endPt) {
        isDragging.current = false
        return
      }

      const moved = Math.hypot(endPt.x - anchor.x, endPt.y - anchor.y)
      if (!isDragging.current || moved < DRAG_THRESHOLD) {
        isDragging.current = false
        return
      }

      const built = emitWall(anchor, endPt)
      if (built) {
        const nextStart = { x: built.x2, y: built.y2 }
        setAnchor(nextStart)
        setCursor(nextStart)
        setPhase('point-b')
      }

      isDragging.current = false
    },
    [active, eventToPoint, phase, anchor, emitWall]
  )

  const onPointerCancel = useCallback(() => {
    resetToPointA()
  }, [resetToPointA])

  if (!active) return null

  return (
    <div className={`${styles.overlay} ${styles.active}`}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      />
      {phase === 'point-a' && <div className={styles.hint}>Draw Wall: pick point A</div>}
      {phase === 'point-b' && (
        <div className={styles.hint}>
          Pick point B or drag smoothly. {snapToAngles ? 'Angle snap ON' : 'Free angle ON'}.
        </div>
      )}
    </div>
  )
}
