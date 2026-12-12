/**
 * DRAW AIDS — what the drawing system shows while a wall run is drawn in the
 * main workspace. The rules live in services/drawSystem.ts (shared with Draw
 * it); this file only draws what a snap said it did:
 *
 *   - the guide along the held angle, and a dotted line to the corner the
 *     point lined up with;
 *   - a marker on the point: a ring on a wall end, a cross on a wall, a diamond
 *     on an alignment;
 *   - the close ring on the run's first point, bright when the next tap closes;
 *   - the corner angle, as plain text inside the corner, tap to type it;
 *   - Undo and Done, outlined text beside the corner, clear of the pointer;
 *   - the loupe: while a finger is down, the point drawn magnified AHEAD of
 *     the finger, in the direction the wall is going, so the finger never
 *     hides where the corner lands and you see where you are heading.
 *
 * Everything is plain text and lines over the model. Readouts and controls
 * are placed in screen pixels each frame, so they hold their distance from the
 * point and the pointer at any zoom.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import Tap from './Tap'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { Grid, Html, Line } from '@react-three/drei'
import { DRAW, reachNow, type DrawSnap } from '../../services/drawSystem'
import styles from './WallDimension.module.css'
import { freeArea, placeClear } from './hudPlace'
import MeasureToPicker from './MeasureToPicker'

type P3 = [number, number, number]
type PX = [number, number]

const STOP_KINDS = ['pointerdown', 'pointerup', 'pointermove', 'click', 'dblclick'] as const
const stopHere = (e: Event) => e.stopPropagation()
/** Stop a DOM control's events reaching the 3D surface under it, natively —
 *  React's stopPropagation is too late for R3F's own listeners. */
function useStopRef() {
  const ref = useRef<HTMLElement | null>(null)
  return useCallback((el: HTMLElement | null) => {
    const prev = ref.current
    if (prev) STOP_KINDS.forEach((k) => prev.removeEventListener(k, stopHere))
    ref.current = el
    if (el) STOP_KINDS.forEach((k) => el.addEventListener(k, stopHere))
  }, [])
}

/**
 * A chip anchored on the plan (a picked wall, room or balcony) that keeps itself
 * in the free part of the screen: under its point if that fits, over it if the
 * trace controls along the bottom are in the way, and slid sideways rather
 * than run off an edge or onto the rail. Measured each frame, because the
 * anchor moves with every pan and zoom. Returns the ref for the chip's div; it
 * also stops the chip's events reaching the canvas (see useStopRef).
 */
function useChipClear(gap = 24, keepOff?: { current: (() => Array<{ x: number; y: number; r?: number }>) | null }) {
  const stop = useStopRef()
  const el = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    let raf = 0
    let ox = 0, oy = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const e = el.current
      if (!e) return
      const r = e.getBoundingClientRect()
      if (r.width === 0) return
      // Where the chip's centre is with no shift: the anchor (Html centres it).
      const anchor = { x: r.left + r.width / 2 - ox, y: r.top + r.height / 2 - oy }
      const h = r.height
      const area = freeArea({ width: window.innerWidth, height: window.innerHeight })
      // Anything else it must stay off (the wall being typed, say): then it
      // may also go to either side, clear of it.
      const extra = keepOff?.current?.() ?? []
      const side = r.width / 2 + gap + 14
      const cands = [{ x: 0, y: gap + h / 2 }, { x: 0, y: -(gap + h / 2) },
        ...(extra.length ? [{ x: side, y: 0 }, { x: -side, y: 0 }, { x: side, y: gap + h / 2 }, { x: -side, y: gap + h / 2 }] : [])]
      const o = placeClear(anchor, cands, { w: r.width, h }, area, [{ ...anchor, r: 14 }, ...extra], 6)
      const nx = Math.round(o.x), ny = Math.round(o.y)
      if (nx !== ox || ny !== oy) {
        ox = nx; oy = ny
        e.style.transform = `translate(${ox}px, ${oy}px)`
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [gap, keepOff])
  return useCallback((node: HTMLDivElement | null) => { el.current = node; stop(node) }, [stop])
}

/** A chip's row: wraps to a second line rather than run off a 360-wide phone. */
const CHIP_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6, alignItems: 'center',
  whiteSpace: 'nowrap', width: 'max-content',
  maxWidth: 'min(340px, calc(100vw - var(--rail-w, 44px) - 24px))',
}

/** A − value + group in a room chip: kept on one line, plain text over the model. */
const SIZE_GROUP: CSSProperties = { display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' }
const SIZE_TEXT: CSSProperties = {
  padding: '0 4px', color: 'var(--bp-text, #f1f5f9)', textShadow: 'var(--ink-on-model)',
  fontSize: 14, fontWeight: 700,
}

const _v = new THREE.Vector3()
function toScreen(p: P3, camera: THREE.Camera, size: { width: number; height: number }) {
  _v.set(p[0], p[1], p[2]).project(camera)
  return { x: (_v.x + 1) / 2 * size.width, y: (1 - _v.y) / 2 * size.height }
}
const unit = (x: number, y: number) => { const L = Math.hypot(x, y); return L < 1e-9 ? { x: 0, y: 0 } : { x: x / L, y: y / L } }

/** A ring of `r` world units round `c`, as a closed line. */
function ring(c: P3, r: number, n = 28): P3[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = (i / n) * Math.PI * 2
    return [c[0] + Math.cos(t) * r, c[1] + 0.01, c[2] + Math.sin(t) * r] as P3
  })
}

export function TraceAids({
  toWorld, worldPerScreenPx, anchor, runStart, prevDir, snap, color,
  onTypedAngle, onDone, showControls,
}: {
  toWorld: (px: PX) => P3
  /** World units per screen pixel at the anchor, to size markers in pixels. */
  worldPerScreenPx: number
  anchor: PX
  runStart: PX | null
  prevDir: PX | null
  snap: DrawSnap | null
  color: string
  onTypedAngle: (text: string, toward: PX) => boolean
  /** Unused: Undo is the one at the top of the screen. */
  onUndo?: () => void
  onDone: () => void
  canUndo?: boolean
  showControls: boolean
}) {
  const a3 = toWorld(anchor)
  const k = worldPerScreenPx
  const end: PX | null = snap ? [snap.point.x, snap.point.y] : null
  const e3 = end ? toWorld(end) : null
  const closing = !!snap?.closes
  const runOpen = !!runStart && !!prevDir && Math.hypot(runStart[0] - anchor[0], runStart[1] - anchor[1]) > 1e-6

  // ── the corner readout and the controls, placed in screen space ──────────
  const cornerRef = useRef<HTMLDivElement | null>(null)
  const ctrlRef = useRef<HTMLDivElement | null>(null)
  const stopCorner = useStopRef()
  const stopCtrl = useStopRef()
  const [typing, setTyping] = useState<{ toward: PX } | null>(null)
  const [draft, setDraft] = useState('')
  const [bad, setBad] = useState(false)
  const prevPt: P3 | null = prevDir ? toWorld([anchor[0] - prevDir[0] * 50, anchor[1] - prevDir[1] * 50]) : null
  useFrame(({ camera, size }) => {
    const A = toScreen(a3, camera, size)
    const E = e3 ? toScreen(e3, camera, size) : null
    const P = prevPt ? toScreen(prevPt, camera, size) : null
    const uE = E ? unit(E.x - A.x, E.y - A.y) : { x: 1, y: 0 }
    const uP = P ? unit(P.x - A.x, P.y - A.y) : null
    const area = freeArea(size)
    // The end being dragged, and where the loupe sits over it, stay clear.
    const avoid = E ? [E, ...(showControls ? [] : [{ x: E.x, y: E.y - DRAW.LOUPE_LIFT_PX }])] : []
    // Corner angle INSIDE the corner, on the bisector — where a print puts it.
    let cornerAt: { x: number; y: number } | null = null
    if (cornerRef.current && uP) {
      let bi = unit(uP.x + uE.x, uP.y + uE.y)
      if (bi.x === 0 && bi.y === 0) bi = { x: -uE.y, y: uE.x }
      const c = cornerRef.current
      const o = placeClear(A, [
        { x: bi.x * 46, y: bi.y * 46 }, { x: bi.x * 70, y: bi.y * 70 }, { x: -bi.x * 46, y: -bi.y * 46 },
      ], { w: c.offsetWidth || 56, h: c.offsetHeight || 48 }, area, avoid, 40)
      el(c, o.x, o.y)
      cornerAt = { x: A.x + o.x, y: A.y + o.y }
    }
    // Undo / Done behind the corner, away from the wall being drawn and off
    // the wall before it; never on the corner readout.
    if (ctrlRef.current) {
      let n = { x: -uE.y, y: uE.x }
      if (n.y < 0) n = { x: -n.x, y: -n.y }
      const back = { x: -uE.x, y: -uE.y }
      // Behind the corner first, then round it — never ahead of it, where
      // the pointer is going, and never along the wall before.
      const ring8 = Array.from({ length: 12 }, (_, i) => {
        const t = (i / 12) * Math.PI * 2
        return { x: Math.cos(t) * 92, y: Math.sin(t) * 92 }
      })
      const cands = [
        { x: back.x * 78 + n.x * 44, y: back.y * 78 + n.y * 44 },
        { x: back.x * 78 - n.x * 44, y: back.y * 78 - n.y * 44 },
        { x: n.x * 70, y: n.y * 70 },
        { x: -n.x * 70, y: -n.y * 70 },
        ...ring8,
      ].filter((c) => {
        const L = Math.hypot(c.x, c.y)
        return (c.x * uE.x + c.y * uE.y) / L < 0.35 && (!uP || (c.x * uP.x + c.y * uP.y) / L < 0.8)
      })
      const c = ctrlRef.current
      const o = placeClear(A, cands.length ? cands : [{ x: 0, y: 70 }], { w: c.offsetWidth || 110, h: c.offsetHeight || 48 }, area,
        [...avoid, A, ...(cornerAt ? [cornerAt] : [])], 34)
      el(c, o.x, o.y)
    }
  })

  const submit = () => {
    if (typing && onTypedAngle(draft, typing.toward)) { setTyping(null); setDraft(''); setBad(false) }
    else setBad(true)
  }

  const guide = snap?.guide
  const g3 = guide ? [toWorld([guide.a.x, guide.a.y]), toWorld([guide.b.x, guide.b.y])] as [P3, P3] : null
  const al = snap?.alignGuide
  const al3 = al ? [toWorld([al.a.x, al.a.y]), toWorld([al.b.x, al.b.y])] as [P3, P3] : null
  const lift = (p: P3, dy = 0.03): P3 => [p[0], p[1] + dy, p[2]]
  const mark = 9 * k

  return (
    <>
      {g3 && <Line points={[lift(g3[0]), lift(g3[1])]} color="#fbbf24" lineWidth={1.5} dashed dashSize={10 * k} gapSize={7 * k} />}
      {al3 && <Line points={[lift(al3[0]), lift(al3[1])]} color="#fbbf24" lineWidth={1.2} dashed dashSize={4 * k} gapSize={5 * k} />}

      {/* The marker on the point says what it caught. */}
      {e3 && snap && (snap.kind === 'end' || snap.kind === 'close') && (
        <Line points={ring(lift(e3, 0.04), mark)} color={closing ? '#4ade80' : '#fbbf24'} lineWidth={3} />
      )}
      {e3 && snap?.kind === 'line' && (
        <>
          <Line points={[lift([e3[0] - mark, e3[1], e3[2] - mark], 0.04), lift([e3[0] + mark, e3[1], e3[2] + mark], 0.04)]} color="#fbbf24" lineWidth={3} />
          <Line points={[lift([e3[0] - mark, e3[1], e3[2] + mark], 0.04), lift([e3[0] + mark, e3[1], e3[2] - mark], 0.04)]} color="#fbbf24" lineWidth={3} />
        </>
      )}
      {e3 && snap?.kind === 'align' && (
        <Line points={[[e3[0], e3[1] + 0.04, e3[2] - mark], [e3[0] + mark, e3[1] + 0.04, e3[2]], [e3[0], e3[1] + 0.04, e3[2] + mark], [e3[0] - mark, e3[1] + 0.04, e3[2]], [e3[0], e3[1] + 0.04, e3[2] - mark]]} color="#fbbf24" lineWidth={3} />
      )}

      {/* THE CLOSE RING: the run's first point. Tap inside it to close the shape. */}
      {runOpen && runStart && (
        <Line points={ring(lift(toWorld(runStart), 0.035), reachNow() * DRAW.CLOSE_REACH * k)}
          color={closing ? '#4ade80' : color} lineWidth={closing ? 4 : 2} dashed={!closing} dashSize={6 * k} gapSize={5 * k} />
      )}
      {/* The anchor: where this wall starts. */}
      <Line points={ring(lift(a3, 0.035), 6 * k, 18)} color={color} lineWidth={3} />

      {/* Corner angle — plain text inside the corner. Tap it to type one. */}
      {prevDir && snap?.cornerDeg != null && end && (
        <Html position={lift(a3)} center zIndexRange={[10, 10]}>
          <div ref={cornerRef} data-trace-corner>
            <div ref={stopCorner as (el: HTMLDivElement | null) => void} className={styles.chip}>
              {typing ? (
                <form className={styles.form} onSubmit={(e) => { e.preventDefault(); submit() }}>
                  <input className={`${styles.input} ${bad ? styles.bad : ''}`} autoFocus inputMode="decimal" enterKeyHint="done"
                    placeholder={`${snap.cornerDeg}°`}
                    onChange={(e) => { setDraft(e.target.value); setBad(false) }}
                    onKeyDown={(e) => { if (e.key === 'Escape') { setTyping(null); setDraft('') } }}
                    // Leaving the field with a number in it puts the number
                    // down; see LengthField.
                    onBlur={(e) => {
                      if (e.currentTarget.parentElement?.contains(e.relatedTarget as Node | null)) return
                      if (draft.trim()) submit()
                      setTyping(null); setDraft('')
                    }}
                    aria-label="Corner angle in degrees" />
                  <button type="submit" className={styles.go}>Set</button>
                </form>
              ) : (
                <Tap className={`${styles.length} ${styles.minor}`}
                  onTap={() => setTyping({ toward: end })}
                  aria-label={`Corner ${snap.cornerDeg} degrees. Tap to type an exact angle`}>
                  {snap.cornerDeg}°
                </Tap>
              )}
            </div>
          </div>
        </Html>
      )}

      {/* Undo and Done, beside the corner — never out at the edge of the screen. */}
      {showControls && (
        <Html position={lift(a3)} center zIndexRange={[10, 10]}>
          <div ref={ctrlRef} data-trace-ctx>
            <div ref={stopCtrl as (el: HTMLDivElement | null) => void} className={styles.ctx} role="group" aria-label="Wall run">
              {/* No Undo here: the Undo at the top does it, and one is enough. */}
              <Tap className={styles.ctxBtn} onTap={onDone} aria-label="Finish this run of walls"><span>Done</span></Tap>
            </div>
          </div>
        </Html>
      )}
    </>
  )
}

function el(node: HTMLElement, x: number, y: number) {
  const t = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
  if (node.style.transform !== t) node.style.transform = t
}

/**
 * THE LOUPE. While a finger is down the point is drawn again beside it, two and
 * a half times bigger, with the print under it and the walls on it — the finger
 * covers the point, the loupe does not. A mouse has its own crosshair and gets
 * none.
 *
 * IT IS THE SCREEN, MAGNIFIED. What is in the loupe is turned exactly as you
 * see it: the print's own pixels are carried through the camera to the screen
 * before they are drawn, so a turned sheet or a turned view turns the loupe
 * with it. It used to draw the print square to the sheet, so with the sheet
 * turned a quarter the line in the loupe ran across the way your finger was
 * going (Mitchell: "no matter which orientation the sheet is in I want that
 * scope to be following the direction of my finger").
 *
 * IT LEADS. It sits ahead of the finger along the way the finger is going, and
 * its view looks a little ahead too, so what you are heading for is in it.
 * Where there is no room ahead on screen it leans a little, then goes behind,
 * still on the line you are pulling along; to the side only as a last resort.
 */
export function Loupe({
  at, pixel, finger, toWorld, rasterUrl, pxPerPrintPx, segments, snapped, heading,
}: {
  at: P3
  /** The point, in print pixels. */
  pixel: PX
  /** Where the finger is, in print pixels, before any snap: its movement on
   *  screen is the way the loupe leads. */
  finger?: PX | null
  /** Print pixels to the overlay's space — the same mapping `at` came from. */
  toWorld: (pixel: PX) => P3
  rasterUrl: string | null
  /** Screen pixels per print pixel here. Only a fallback now: the screen
   *  frame below is measured through the camera. */
  pxPerPrintPx: number
  /** Walls to draw in the loupe, print pixels. The last one is the wall being drawn. */
  segments: Array<[number, number, number, number]>
  snapped: boolean
  /** The way the wall is going (print pixels, any length), or null for none.
   *  Leads the loupe until the finger itself has moved. */
  heading?: PX | null
}) {
  const { camera, size } = useThree()
  /** Holds the loupe in the overlay's own space, so points can go to world. */
  const groupRef = useRef<THREE.Group | null>(null)
  const SIZE = 112
  const ZOOM = 2.5
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [loaded, setLoaded] = useState<{ url: string; img: HTMLImageElement } | null>(null)
  const img = loaded && loaded.url === rasterUrl ? loaded.img : null
  useEffect(() => {
    if (!rasterUrl) return
    const im = new Image()
    im.onload = () => setLoaded({ url: rasterUrl, img: im })
    im.src = rasterUrl
  }, [rasterUrl])
  /** The way the finger is going on screen, read each time it has travelled
   *  far enough to mean it — a tremble is not a change of direction. */
  const motion = useRef<{ from: [number, number] | null; dir: PX | null }>({ from: null, dir: null })
  const [shift, setShift] = useState<[number, number]>([0, -DRAW.LOUPE_LIFT_PX])
  useLayoutEffect(() => {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return

    // THE SCREEN FRAME AT THE POINT: where one print pixel across and one down
    // land on screen. Small enough a patch that the camera is straight there.
    const grp = groupRef.current
    grp?.updateWorldMatrix(true, false)
    const v = new THREE.Vector3()
    const screenOf = (p: PX): [number, number] => {
      v.set(...toWorld(p))
      // The group sits at the overlay's origin; its parent takes points to the world.
      if (grp?.parent) grp.parent.localToWorld(v)
      v.project(camera)
      return [(v.x + 1) / 2 * size.width, (1 - v.y) / 2 * size.height]
    }
    const k = Math.max(0.5, 24 / Math.max(0.01, pxPerPrintPx))
    const s0 = screenOf(pixel)
    const sx = screenOf([pixel[0] + k, pixel[1]])
    const sy = screenOf([pixel[0], pixel[1] + k])
    let J = [(sx[0] - s0[0]) / k, (sx[1] - s0[1]) / k, (sy[0] - s0[0]) / k, (sy[1] - s0[1]) / k]
    if (!J.every(Number.isFinite) || Math.abs(J[0] * J[3] - J[1] * J[2]) < 1e-8) {
      J = [pxPerPrintPx, 0, 0, pxPerPrintPx]
    }

    // THE WAY YOU ARE GOING, ON SCREEN. The finger's own travel first; until it
    // has moved, the way the wall runs; with neither, nothing (it sits above).
    const m = motion.current
    if (finger) {
      const f = screenOf(finger)
      if (!m.from) m.from = f
      else {
        const dx = f[0] - m.from[0], dy = f[1] - m.from[1], n = Math.hypot(dx, dy)
        if (n >= 20) { m.dir = [Math.round((dx / n) * 50) / 50, Math.round((dy / n) * 50) / 50]; m.from = f }
      }
    }
    let sdir: PX | null = m.dir
    if (!sdir && heading) {
      const hx = J[0] * heading[0] + J[2] * heading[1], hy = J[1] * heading[0] + J[3] * heading[1]
      const n = Math.hypot(hx, hy)
      if (n >= 12) sdir = [Math.round((hx / n) * 50) / 50, Math.round((hy / n) * 50) / 50]
    }

    // DRAW. The point sits back from the centre, against the way you are going,
    // so more of the loupe is what is ahead.
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    if (c.width !== SIZE * dpr) { c.width = SIZE * dpr; c.height = SIZE * dpr }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, SIZE, SIZE)
    ctx.save()
    ctx.beginPath(); ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 2, 0, Math.PI * 2); ctx.clip()
    ctx.fillStyle = '#e8edf3'
    ctx.fillRect(0, 0, SIZE, SIZE)
    const back = SIZE * 0.22
    const ox = SIZE / 2 - (sdir ? sdir[0] * back : 0)
    const oy = SIZE / 2 - (sdir ? sdir[1] * back : 0)
    const a = ZOOM * J[0], b = ZOOM * J[1], cc = ZOOM * J[2], d = ZOOM * J[3]
    const e = ox - (a * pixel[0] + cc * pixel[1]), f = oy - (b * pixel[0] + d * pixel[1])
    if (img) {
      ctx.setTransform(dpr * a, dpr * b, dpr * cc, dpr * d, dpr * e, dpr * f)
      ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    const L = (x: number, y: number): [number, number] => [a * x + cc * y + e, b * x + d * y + f]
    segments.forEach(([x1, y1, x2, y2], i) => {
      const live = i === segments.length - 1
      ctx.strokeStyle = live ? '#0ea5e9' : '#1e3a8a'
      ctx.lineWidth = live ? 3 : 2.5
      ctx.beginPath(); ctx.moveTo(...L(x1, y1)); ctx.lineTo(...L(x2, y2)); ctx.stroke()
    })
    // The crosshair: the exact point, square to the screen.
    ctx.strokeStyle = snapped ? '#16a34a' : '#dc2626'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(ox - 14, oy); ctx.lineTo(ox - 4, oy)
    ctx.moveTo(ox + 4, oy); ctx.lineTo(ox + 14, oy)
    ctx.moveTo(ox, oy - 14); ctx.lineTo(ox, oy - 4)
    ctx.moveTo(ox, oy + 4); ctx.lineTo(ox, oy + 14)
    ctx.stroke()
    ctx.restore()
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'
    ctx.lineWidth = 2
    ctx.beginPath(); ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 2, 0, Math.PI * 2); ctx.stroke()
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'
    ctx.lineWidth = 1
    ctx.beginPath(); ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 0.5, 0, Math.PI * 2); ctx.stroke()

    // PLACE. ON SCREEN, ALWAYS, and on the line you are pulling along: ahead;
    // leaning off ahead a little (the upper side first, where a hand is not);
    // behind; and only then to the side. With no way yet: above, beside, below.
    const host = c.parentElement
    if (!host) return
    const r = host.getBoundingClientRect()
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2
    const half = SIZE / 2, pad = 8, lift = DRAW.LOUPE_LIFT_PX
    const clamp = ([dx, dy]: [number, number]): [number, number] => [
      Math.max(pad + half - cx, Math.min(window.innerWidth - pad - half - cx, dx)),
      Math.max(pad + half - cy, Math.min(window.innerHeight - pad - half - cy, dy)),
    ]
    // Kept to the screen, and still clear of the finger: the point must never
    // be under the loupe.
    const clear = ([dx, dy]: [number, number]) => Math.hypot(dx, dy) >= half + 24
    const cands: Array<[number, number]> = []
    if (sdir) {
      const dd = sdir
      const turn = (deg: number): [number, number] => {
        const t = (deg * Math.PI) / 180, co = Math.cos(t), sn = Math.sin(t)
        return [(dd[0] * co - dd[1] * sn) * lift, (dd[0] * sn + dd[1] * co) * lift]
      }
      const both = (base: number, ks: number[]) => {
        for (const kk of ks) cands.push(...[turn(base + kk), turn(base - kk)].sort((p1, p2) => p1[1] - p2[1]))
      }
      cands.push(turn(0)); both(0, [20, 40])
      cands.push(turn(180)); both(180, [20, 40])
      both(0, [65, 90])
    }
    cands.push([0, -lift], [lift, 0], [-lift, 0], [0, lift])
    const placed = cands.map(clamp)
    const [dx, dy] = placed.find(clear) ?? placed[0]
    setShift((s1) => (s1[0] === dx && s1[1] === dy ? s1 : [dx, dy]))
  }, [img, pixel, finger, toWorld, pxPerPrintPx, segments, snapped, heading, camera, size])
  return (
    <group ref={groupRef}>
    <Html position={at} center zIndexRange={[10, 10]} style={{ pointerEvents: 'none' }}>
      <canvas ref={canvasRef} data-loupe
        style={{ width: SIZE, height: SIZE, transform: `translate(${shift[0]}px, ${shift[1]}px)`, pointerEvents: 'none', display: 'block' }} />
    </Html>
    </group>
  )
}

/**
 * BEND A WALL: a ring on its middle. Drag it off the wall and the wall bows
 * through your finger, its two ends held where they are; let go and it goes in
 * as an arc. The radius reads on the arc as plain text — tap it to type one.
 */
export function BendHandle({
  a, b, bulge, toWorld, worldPerScreenPx, toPixel, color, radiusLabel, onBend, onTypedRadius,
}: {
  a: PX
  b: PX
  /** The bulge it already has (print px, left of a→b positive). */
  bulge: number
  toWorld: (px: PX) => P3
  worldPerScreenPx: number
  /** The print pixel under a pointer event. */
  toPixel: (e: import('@react-three/fiber').ThreeEvent<PointerEvent>) => PX | null
  color: string
  radiusLabel: (bulge: number) => string | null
  onBend: (bulge: number) => void
  onTypedRadius: (text: string) => boolean
}) {
  const [live, setLive] = useState<number | null>(null)
  const s = live ?? bulge
  const c = Math.hypot(b[0] - a[0], b[1] - a[1])
  const pts = (() => {
    if (Math.abs(s) < 1e-6 || c < 1e-6) return [a, b]
    const out: PX[] = []
    for (let i = 0; i <= 32; i++) {
      // A parabola is close enough to draw; the commit lays the true arc.
      const t = i / 32
      const nx = -(b[1] - a[1]) / c, ny = (b[0] - a[0]) / c
      const h = 4 * s * t * (1 - t)
      out.push([a[0] + (b[0] - a[0]) * t + nx * h, a[1] + (b[1] - a[1]) * t + ny * h])
    }
    return out
  })()
  const nx = c > 0 ? -(b[1] - a[1]) / c : 0, ny = c > 0 ? (b[0] - a[0]) / c : 0
  const apex: PX = [(a[0] + b[0]) / 2 + nx * s, (a[1] + b[1]) / 2 + ny * s]
  const apex3 = toWorld(apex)
  const k = worldPerScreenPx
  const label = radiusLabel(s)
  const stopRef = useStopRef()
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState('')
  const [bad, setBad] = useState(false)
  const bulgeAt = (p: PX) => {
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2
    return Math.max(-c / 2, Math.min(c / 2, (p[0] - mx) * nx + (p[1] - my) * ny))
  }
  return (
    <>
      {live != null && <Line points={pts.map((p) => toWorld(p))} color={color} lineWidth={4} dashed dashSize={8 * k} gapSize={5 * k} />}
      <Line points={ring([apex3[0], apex3[1] + 0.04, apex3[2]], 9 * k, 20)} color="#fbbf24" lineWidth={3} />
      <mesh position={[apex3[0], apex3[1] + 0.05, apex3[2]]} rotation={[-Math.PI / 2, 0, 0]}
        onPointerDown={(e) => {
          e.stopPropagation()
          ;(e.target as unknown as Element).setPointerCapture?.(e.pointerId)
          setLive(s)
        }}
        onPointerMove={(e) => {
          if (live == null) return
          e.stopPropagation()
          const p = toPixel(e)
          if (p) setLive(bulgeAt(p))
        }}
        onPointerUp={(e) => {
          if (live == null) return
          e.stopPropagation()
          ;(e.target as unknown as Element).releasePointerCapture?.(e.pointerId)
          const v = live
          setLive(null)
          // A press that never left the wall is a tap, not a bend.
          if (Math.abs(v - bulge) > c * 0.01) onBend(Math.abs(v) < c * 0.02 ? 0 : v)
        }}>
        <circleGeometry args={[24 * k, 20]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {label && (
        <Html position={[apex3[0], apex3[1] + 0.05, apex3[2]]} center zIndexRange={[10, 10]}>
          <div style={{ transform: `translate(0px, ${s >= 0 ? 40 : -40}px)` }}>
            <div ref={stopRef as (el: HTMLDivElement | null) => void} className={styles.chip}>
              {typing ? (
                <form className={styles.form} onSubmit={(e) => {
                  e.preventDefault()
                  if (onTypedRadius(draft)) { setTyping(false); setDraft(''); setBad(false) } else setBad(true)
                }}>
                  <input className={`${styles.input} ${bad ? styles.bad : ''}`} autoFocus inputMode="decimal"
                    placeholder={label} aria-label="Arc radius"
                    onChange={(e) => { setDraft(e.target.value); setBad(false) }}
                    onKeyDown={(e) => { if (e.key === 'Escape') { setTyping(false); setDraft('') } }} />
                  <button type="submit" className={styles.go}>Set</button>
                </form>
              ) : (
                <Tap className={`${styles.length} ${styles.minor}`} onTap={() => setTyping(true)}
                  aria-label={`Arc radius ${label}. Tap to type a radius`}>{label}</Tap>
              )}
            </div>
          </div>
        </Html>
      )}
    </>
  )
}

/**
 * GRAPH PAPER, ENDLESS — the Draw it sheet's dark squared paper. Looking straight down to draw, the workspace is a sheet
 * of squared paper with no edge: a plan you imported lies on it, and with no
 * plan it is the paper. Draw one building or fifty, anywhere on it.
 *
 * Squares are a foot (bold every 10 ft), or 100 mm (bold every metre) in metric.
 * It sits just under the print, so the print reads on top and the squares show
 * through where the print is light. It catches no taps.
 */
export function GraphPaper({ y, metric }: { y: number; metric: boolean }) {
  const cell = metric ? 0.1 : 0.3048
  const section = metric ? 1 : 3.048
  return (
    <group position={[0, y, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.006, 0]} raycast={() => null} renderOrder={-2}>
        <planeGeometry args={[4000, 4000]} />
        <meshBasicMaterial color="#1e2833" depthWrite={false} />
      </mesh>
      <Grid
        position={[0, -0.004, 0]}
        infiniteGrid
        cellSize={cell}
        cellThickness={0.8}
        cellColor="#2b3b5c"
        sectionSize={section}
        sectionThickness={1.2}
        sectionColor="#3d5480"
        fadeDistance={600}
        fadeStrength={0.6}
        raycast={() => null}
        renderOrder={-1}
      />
    </group>
  )
}

/**
 * EVERY WALL'S LENGTH, the way the Draw it sheet showed them: plain text beside
 * each wall, off the line, while you draw. Curve facets and stubs are left
 * bare, or a circle would wear a ring of numbers. Taps go through to the paper.
 *
 * IN ✎ EDIT THE NUMBERS TAKE A PRESS (Mitchell, 9 Dec 2026: "long press on the
 * name plate and physically enter the number"). A tap on one picks its wall;
 * holding it picks the wall and turns the number into a field: type the length,
 * Set, and the wall is that long. Drawing, they stay out of the way so a tap
 * there still puts a corner down.
 */
export function WallLengths({ walls, toWorld, label, offsetPx, minPx, live }: {
  walls: ReadonlyArray<{ x1: number; y1: number; x2: number; y2: number; bend?: boolean }>
  toWorld: (px: PX) => P3
  /** The number for wall `i` (its centre-line length is `lenPx`). */
  label: (lenPx: number, i: number) => string
  /** How far off the wall, in sheet pixels. */
  offsetPx: number
  /** Walls shorter than this, in sheet pixels, get no number. */
  minPx: number
  /** ✎ Edit: the numbers answer a tap and a hold. Indices are into `walls`. */
  live?: {
    /** The wall whose number is a field just now, if any. */
    typing: number | null
    onTap: (i: number) => void
    onHold: (i: number) => void
    /** A typed length; false if it could not be read or used. */
    onTyped: (i: number, text: string) => boolean
    onCancel: () => void
  } | null
}) {
  // While one is a field it is the only number: the rest would sit on it. It
  // shows however short its wall is.
  const typing = live?.typing ?? null
  // The typed wall on screen, in the page's pixels, for the field to keep off.
  const camera = useThree((st) => st.camera)
  const gl = useThree((st) => st.gl)
  const size = useThree((st) => st.size)
  const typedWall = typing != null ? walls[typing] : null
  const wallOnScreen = useRef<(() => Array<{ x: number; y: number; r?: number }>) | null>(null)
  // Set after each render, not during it (a ref written while rendering can be
  // read half-way through one). The field reads it when it places itself.
  useLayoutEffect(() => {
    wallOnScreen.current = typedWall ? () => {
      const c = gl.domElement.getBoundingClientRect()
      const a = toScreen(toWorld([typedWall.x1, typedWall.y1]), camera, size)
      const b = toScreen(toWorld([typedWall.x2, typedWall.y2]), camera, size)
      const n = Math.max(2, Math.min(24, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 20)))
      return Array.from({ length: n + 1 }, (_, k) => ({
        x: c.left + a.x + (b.x - a.x) * k / n, y: c.top + a.y + (b.y - a.y) * k / n, r: 10,
      }))
    } : null
  })
  const shown = walls
    .map((w, i) => ({ w, i }))
    .filter(({ w, i }) => (typing != null
      ? i === typing
      : !w.bend && Math.hypot(w.x2 - w.x1, w.y2 - w.y1) >= minPx))
    .slice(0, 300)
  return (
    <>
      {shown.map(({ w, i }) => {
        const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
        const nx = -(w.y2 - w.y1) / L, ny = (w.x2 - w.x1) / L
        const m = toWorld([(w.x1 + w.x2) / 2 + nx * offsetPx, (w.y1 + w.y2) / 2 + ny * offsetPx])
        const text = label(L, i)
        return (
          <Html key={`${i}:${w.x1},${w.y1}`} position={[m[0], m[1] + 0.05, m[2]]} center
            zIndexRange={live?.typing === i ? [12, 12] : [5, 5]}
            style={{ pointerEvents: live ? 'auto' : 'none' }}>
            {live && live.typing === i ? (
              <LengthField text={text} onTyped={(t) => live.onTyped(i, t)} onCancel={live.onCancel} keepOff={wallOnScreen} />
            ) : live ? (
              <HoldLabel text={text} onTap={() => live.onTap(i)} onHold={() => live.onHold(i)} />
            ) : (
              <span style={NAMEPLATE}>{text}</span>
            )}
          </Html>
        )
      })}
    </>
  )
}

const NAMEPLATE: CSSProperties = {
  color: '#e2e8f0', textShadow: 'var(--ink-on-model)', fontSize: 12, fontWeight: 600,
  whiteSpace: 'nowrap', userSelect: 'none',
}

/**
 * A wall's number that answers a tap and a hold. Native listeners, stopped on
 * the spot: the press must not reach the plan under it (where it would pick a
 * different wall, or drop out of Edit), and React's own handlers would only
 * hear it after that.
 */
function HoldLabel({ text, onTap, onHold }: { text: string; onTap: () => void; onHold: () => void }) {
  const fns = useRef({ onTap, onHold })
  useEffect(() => { fns.current = { onTap, onHold } })
  const ref = useCallback((el: HTMLButtonElement | null) => {
    if (!el) return
    let timer: ReturnType<typeof setTimeout> | null = null
    let from: [number, number] | null = null
    const stop = () => { if (timer) { clearTimeout(timer); timer = null } }
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation()
      stop()
      from = [e.clientX, e.clientY]
      timer = setTimeout(() => { timer = null; from = null; fns.current.onHold() }, 450)
    })
    el.addEventListener('pointermove', (e) => {
      e.stopPropagation()
      // A finger that slides off is panning, not pressing.
      if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 12) { stop(); from = null }
    })
    el.addEventListener('pointerup', (e) => {
      e.stopPropagation()
      const tap = !!timer && !!from
      stop(); from = null
      if (tap) fns.current.onTap()
    })
    el.addEventListener('pointercancel', () => { stop(); from = null })
    el.addEventListener('click', (e) => e.stopPropagation())
    el.addEventListener('dblclick', (e) => e.stopPropagation())
    // A held finger must not raise the phone's own copy menu.
    el.addEventListener('contextmenu', (e) => e.preventDefault())
  }, [])
  return (
    <button type="button" ref={ref} data-wall-length
      aria-label={`Wall ${text}. Tap to pick it; hold to type its length`}
      title="Hold to type the length"
      style={{
        ...NAMEPLATE, minWidth: 48, minHeight: 48, padding: '0 6px', background: 'none', border: 0,
        cursor: 'pointer', touchAction: 'none', WebkitTouchCallout: 'none',
      }}>
      {text}
    </button>
  )
}

/** The number as a field: type a length, Set. Escape, or tapping away, leaves it. */
function LengthField({ text, onTyped, onCancel, keepOff }: {
  text: string; onTyped: (t: string) => boolean; onCancel: () => void
  /** The wall being typed, as points on screen to keep off. */
  keepOff?: { current: (() => Array<{ x: number; y: number; r?: number }>) | null }
}) {
  // Kept in the free part of the screen and off its own wall: on a wall near
  // the rail it used to sit half under it, and then across the wall.
  const clear = useChipClear(8, keepOff)
  const box = useRef<HTMLDivElement | null>(null)
  const [draft, setDraft] = useState('')
  const [bad, setBad] = useState(false)
  const submit = () => { if (!onTyped(draft)) setBad(true) }
  return (
    <div ref={(el) => { box.current = el; clear(el) }} className={styles.chip}>
      <form className={styles.form} onSubmit={(e) => { e.preventDefault(); submit() }}>
        <input
          className={`${styles.input} ${bad ? styles.bad : ''}`}
          autoFocus
          inputMode="decimal"
          enterKeyHint="done"
          placeholder={text}
          onChange={(e) => { setDraft(e.target.value); setBad(false) }}
          onKeyDown={(e) => { if (e.key === 'Escape') onCancel() }}
          // LEAVING THE FIELD WITH A NUMBER IN IT PUTS THE NUMBER DOWN. On a
          // phone the field loses focus before Set is ever tapped: the
          // keyboard's own Done key closes the keyboard, and Set moves as the
          // keyboard goes. Blur used to mean "cancel", so the length typed was
          // thrown away and the wall stayed the same. Escape still cancels.
          onBlur={(e) => {
            if (box.current?.contains(e.relatedTarget as Node | null)) return
            if (draft.trim() && onTyped(draft)) return
            onCancel()
          }}
          aria-label="Wall length — feet and inches, e.g. 12 6"
        />
        <button type="submit" className={styles.go}>Set</button>
      </form>
      <MeasureToPicker />
    </div>
  )
}

/**
 * A WALL PICKED WITH ✎ EDIT. Lit up, a dot on each end (drag one: the wall
 * swings onto an angle about its other end), a + on its middle (drag it, or
 * anywhere along the wall: the wall is cut there and the new corner comes out
 * with your finger, so part of it goes on an angle). Beside it, its corner
 * angle — tap to type one — and Delete. While a dot is dragged the chip steps
 * aside and the length and angle read at the finger instead.
 */
export function WallEditAids({
  toWorld, worldPerScreenPx, a, b, angleDeg, onTypedAngle, onDelete, live, showChip = true, showCut = true,
}: {
  /** The + on the middle that says a drag there bends the wall. */
  showCut?: boolean
  /** The angle / Delete chip on the wall. Off when the bottom bar carries them
   *  instead: on the wall, it landed on the end you press to stretch it. */
  showChip?: boolean
  toWorld: (px: PX) => P3
  worldPerScreenPx: number
  a: PX
  b: PX
  /** The corner angle at the wall's held end (90 = square), or its angle off the plan's level. */
  angleDeg: number
  onTypedAngle: (text: string) => boolean
  onDelete: () => void
  /** While dragging: where the moving corner is and what it reads. */
  live: { at: PX; text: string } | null
}) {
  const k = worldPerScreenPx
  const lift = (p: P3, dy = 0.05): P3 => [p[0], p[1] + dy, p[2]]
  const A = lift(toWorld(a)), B = lift(toWorld(b))
  const mid: PX = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const M = lift(toWorld(mid))
  const chip = useChipClear(40)
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState('')
  const [bad, setBad] = useState(false)
  const plus = 7 * k
  const dx = B[0] - A[0], dz = B[2] - A[2]
  const L = Math.hypot(dx, dz) || 1
  const ux = dx / L, uz = dz / L
  const submit = () => {
    if (onTypedAngle(draft)) { setTyping(false); setDraft(''); setBad(false) } else setBad(true)
  }
  return (
    <>
      <Line points={[A, B]} color="#facc15" lineWidth={6} />
      {[A, B].map((p, i) => (
        <Line key={i} points={ring(p, 9 * k, 20)} color="#facc15" lineWidth={4} />
      ))}
      {/* The + on the middle: cut here and angle part of the wall. Only when
          a body drag bends it (Square off); Square on, the body slides it. */}
      {!live && showCut && (
        <>
          <Line points={ring(M, 9 * k, 20)} color="#facc15" lineWidth={2} />
          <Line points={[[M[0] - ux * plus, M[1], M[2] - uz * plus], [M[0] + ux * plus, M[1], M[2] + uz * plus]]} color="#facc15" lineWidth={3} />
          <Line points={[[M[0] + uz * plus, M[1], M[2] - ux * plus], [M[0] - uz * plus, M[1], M[2] + ux * plus]]} color="#facc15" lineWidth={3} />
        </>
      )}
      {live ? (
        <Html position={lift(toWorld(live.at))} center zIndexRange={[10, 10]} style={{ pointerEvents: 'none' }}>
          <div className={styles.length} style={{ transform: 'translate(0, -44px)', whiteSpace: 'nowrap' }}>{live.text}</div>
        </Html>
      ) : !showChip ? null : (
        <Html position={M} center zIndexRange={[10, 10]}>
          <div ref={chip} className={styles.ctx} role="group" aria-label="Picked wall" style={CHIP_ROW}>
            {typing ? (
              <form className={styles.form} onSubmit={(e) => { e.preventDefault(); submit() }}>
                <input className={`${styles.input} ${bad ? styles.bad : ''}`} autoFocus inputMode="decimal"
                  placeholder={`${angleDeg}°`}
                  onChange={(e) => { setDraft(e.target.value); setBad(false) }}
                  onKeyDown={(e) => { if (e.key === 'Escape') { setTyping(false); setDraft('') } }}
                  aria-label="Wall angle in degrees" />
                <button type="submit" className={styles.go}>Set</button>
              </form>
            ) : (
              <Tap className={styles.ctxBtn} onTap={() => setTyping(true)} aria-label={`Angle ${angleDeg} degrees. Tap to type one`}>
                <span>∠ {angleDeg}°</span>
              </Tap>
            )}
            <Tap className={styles.ctxBtn} onTap={onDelete} aria-label="Delete this wall"><span>Delete</span></Tap>
          </div>
        </Html>
      )}
    </>
  )
}

/**
 * ▭ ROOMS — the room picked, filled pale blue, with its chip: the ceiling
 * height (tap, type), Bulkhead (then tap the walls it runs along), Reset.
 * Every room already given a height or a bulkhead carries a small label.
 */
export function RoomAids({
  toWorld, picked, labels, bulkLines, heightText, bulkMode, onTypedHeight, onBulkMode, onReset,
  bulkSize, onBulkSize,
}: {
  toWorld: (px: PX) => P3
  /** The picked room's floor, as print-px rectangles, and where its chip goes. */
  picked: { rects: Array<[number, number, number, number]>; at: PX } | null
  /** Rooms with their own settings, labelled where they were tapped. */
  labels: Array<{ at: PX; text: string }>
  /** Bulkheads, as the line along the wall face. */
  bulkLines: Array<[PX, PX]>
  heightText: string
  bulkMode: boolean
  onTypedHeight: (text: string) => boolean
  onBulkMode: (on: boolean) => void
  onReset: (() => void) | null
  /** The picked room's bulkhead size, inches, and its unit text; null while
   *  it has none. Set here, on the room, not in Settings. */
  bulkSize?: { dropIn: number; depthIn: number } | null
  onBulkSize?: (size: { dropIn?: number; depthIn?: number }) => void
}) {
  const chip = useChipClear()
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState('')
  const [bad, setBad] = useState(false)
  const lift = (p: P3, dy = 0.04): P3 => [p[0], p[1] + dy, p[2]]
  const rects = picked?.rects
  const fill = useMemo(() => {
    if (!rects) return null
    const pos: number[] = []
    const at = (x: number, y: number) => { const p = toWorld([x, y]); return [p[0], p[1] + 0.02, p[2]] }
    for (const [x1, y1, x2, y2] of rects) {
      const a = at(x1, y1), b = at(x2, y1), c = at(x2, y2), d = at(x1, y2)
      pos.push(...a, ...b, ...c, ...a, ...c, ...d)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    return g
  }, [rects, toWorld])
  useEffect(() => () => fill?.dispose(), [fill])
  const submit = () => {
    if (onTypedHeight(draft)) { setTyping(false); setDraft(''); setBad(false) } else setBad(true)
  }
  return (
    <>
      {fill && (
        <mesh geometry={fill} renderOrder={5}>
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.22} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      )}
      {bulkLines.map(([a, b], i) => (
        <Line key={i} points={[lift(toWorld(a)), lift(toWorld(b))]} color="#f97316" lineWidth={7} />
      ))}
      {labels.map((l, i) => (
        <Html key={i} position={lift(toWorld(l.at))} center zIndexRange={[9, 9]} style={{ pointerEvents: 'none' }}>
          <div className={styles.length} style={{ whiteSpace: 'nowrap', opacity: 0.85 }}>{l.text}</div>
        </Html>
      ))}
      {picked && (
        <Html position={lift(toWorld(picked.at))} center zIndexRange={[10, 10]}>
          <div ref={chip} className={styles.ctx} role="group" aria-label="Picked room" style={CHIP_ROW}>
            {bulkMode ? (
              <>
                <span style={SIZE_TEXT}>{bulkSize ? 'Tap a wall to add or remove' : 'Tap the walls it runs along'}</span>
                {bulkSize && onBulkSize && (
                  <>
                    <span style={SIZE_GROUP}>
                      <Tap className={styles.ctxBtn} onTap={() => onBulkSize({ dropIn: Math.max(4, bulkSize.dropIn - 1) })} aria-label="Bulkhead drop one inch less"><span>−</span></Tap>
                      <span style={SIZE_TEXT} aria-live="polite">Drop {bulkSize.dropIn}″</span>
                      <Tap className={styles.ctxBtn} onTap={() => onBulkSize({ dropIn: Math.min(36, bulkSize.dropIn + 1) })} aria-label="Bulkhead drop one inch more"><span>+</span></Tap>
                    </span>
                    <span style={SIZE_GROUP}>
                      <Tap className={styles.ctxBtn} onTap={() => onBulkSize({ depthIn: Math.max(8, bulkSize.depthIn - 2) })} aria-label="Bulkhead depth two inches less"><span>−</span></Tap>
                      <span style={SIZE_TEXT} aria-live="polite">Depth {bulkSize.depthIn}″</span>
                      <Tap className={styles.ctxBtn} onTap={() => onBulkSize({ depthIn: Math.min(60, bulkSize.depthIn + 2) })} aria-label="Bulkhead depth two inches more"><span>+</span></Tap>
                    </span>
                  </>
                )}
                <Tap className={styles.ctxBtn} onTap={() => onBulkMode(false)} aria-label="Done adding bulkheads"><span>Done</span></Tap>
              </>
            ) : typing ? (
              <form className={styles.form} onSubmit={(e) => { e.preventDefault(); submit() }}>
                <input className={`${styles.input} ${bad ? styles.bad : ''}`} autoFocus inputMode="decimal"
                  placeholder={heightText}
                  onChange={(e) => { setDraft(e.target.value); setBad(false) }}
                  onKeyDown={(e) => { if (e.key === 'Escape') { setTyping(false); setDraft('') } }}
                  aria-label="Ceiling height of this room" />
                <button type="submit" className={styles.go}>Set</button>
              </form>
            ) : (
              <>
                <Tap className={styles.ctxBtn} onTap={() => setTyping(true)} aria-label={`Ceiling ${heightText}. Tap to type a height`}>
                  <span>Ceiling ↕ {heightText}</span>
                </Tap>
                <Tap className={styles.ctxBtn} onTap={() => onBulkMode(true)} aria-label="Add a bulkhead along a wall"><span>+ Bulkhead</span></Tap>
                {onReset && <Tap className={styles.ctxBtn} onTap={onReset} aria-label="Back to the building height, no bulkheads"><span>Reset</span></Tap>}
              </>
            )}
          </div>
        </Html>
      )}
    </>
  )
}

/**
 * ▱ BALCONY — every balcony on this floor outlined (a stacked one from below
 * dashed), the first tap of a new one marked, and the picked one's chip:
 * depth (tap, type), Concrete/Wood, Glass/Picket, Every floor above, Delete.
 */
export function BalconyAids({
  toWorld, outlines, first, picked, depthText, kind, guard, stack, note, onTypedDepth, onKind, onGuard, onStack, onDelete,
}: {
  toWorld: (px: PX) => P3
  outlines: Array<{ corners: [PX, PX, PX, PX]; picked: boolean; ghost: boolean }>
  first: PX | null
  picked: PX | null
  depthText: string
  kind: 'concrete' | 'wood' | 'patio'
  guard: 'glass' | 'picket'
  stack: boolean
  /** One plain line under the buttons: what the code asks of this one. */
  note?: string
  onTypedDepth: (text: string) => boolean
  onKind: () => void
  onGuard: () => void
  onStack: () => void
  onDelete: () => void
}) {
  const chip = useChipClear()
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState('')
  const [bad, setBad] = useState(false)
  const lift = (p: P3, dy = 0.05): P3 => [p[0], p[1] + dy, p[2]]
  const submit = () => {
    if (onTypedDepth(draft)) { setTyping(false); setDraft(''); setBad(false) } else setBad(true)
  }
  return (
    <>
      {outlines.map((o, i) => {
        const pts = [...o.corners, o.corners[0]].map((c) => lift(toWorld(c)))
        return o.ghost
          ? <Line key={i} points={pts} color="#a78bfa" lineWidth={2} dashed dashSize={0.2} gapSize={0.12} />
          : <Line key={i} points={pts} color={o.picked ? '#facc15' : '#a78bfa'} lineWidth={o.picked ? 5 : 3} />
      })}
      {first && <Line points={ring(lift(toWorld(first)), 0.25, 20)} color="#a78bfa" lineWidth={4} />}
      {picked && (
        <Html position={lift(toWorld(picked))} center zIndexRange={[10, 10]}>
          <div ref={chip} className={styles.ctx} role="group" aria-label="Picked balcony" style={CHIP_ROW}>
            {typing ? (
              <form className={styles.form} onSubmit={(e) => { e.preventDefault(); submit() }}>
                <input className={`${styles.input} ${bad ? styles.bad : ''}`} autoFocus inputMode="decimal"
                  placeholder={depthText}
                  onChange={(e) => { setDraft(e.target.value); setBad(false) }}
                  onKeyDown={(e) => { if (e.key === 'Escape') { setTyping(false); setDraft('') } }}
                  aria-label="How far the balcony comes out" />
                <button type="submit" className={styles.go}>Set</button>
              </form>
            ) : (
              <>
                <Tap className={styles.ctxBtn} onTap={() => setTyping(true)} aria-label={`Depth ${depthText}. Tap to type one`}><span>Out ↔ {depthText}</span></Tap>
                <Tap className={styles.ctxBtn} onTap={onKind} aria-label="Concrete slab, wood deck or patio at grade"><span>{kind === 'concrete' ? 'Concrete' : kind === 'wood' ? 'Wood' : 'Patio'}</span></Tap>
                {kind !== 'patio' && <Tap className={styles.ctxBtn} onTap={onGuard} aria-label="Glass or picket guard"><span>{guard === 'glass' ? 'Glass guard' : 'Picket guard'}</span></Tap>}
                {kind !== 'patio' && <Tap className={styles.ctxBtn} onTap={onStack} aria-label="Same balcony on every floor above" aria-pressed={stack}><span>{stack ? '✓ Every floor above' : 'Every floor above'}</span></Tap>}
                <Tap className={styles.ctxBtn} onTap={onDelete} aria-label={kind === 'patio' ? 'Delete this patio' : 'Delete this balcony'}><span>Delete</span></Tap>
                {note && <span style={{ flexBasis: '100%', fontSize: 12, lineHeight: 1.35, color: '#e8eef5', textShadow: 'var(--ink-on-model)', textAlign: 'center' }}>{note}</span>}
              </>
            )}
          </div>
        </Html>
      )}
    </>
  )
}
