/**
 * Logo3DBadge — the REAL 3D brand wordmark (The·PRINTS·3D), extruded and parked
 * at a three-quarter angle to show its depth, pinned top-left over the
 * workspace. Motion (the gentle swing) is opt-in; see PARKED_YAW below.
 *
 * It renders in its OWN isolated <Canvas> overlay (its own camera + lights), not
 * inside the main scene — so it can never be hidden by the model, the scene
 * lighting, or camera-tracking math. That's why the old in-scene version never
 * showed up; this one always does.
 *
 * The(blue) · PRINTS(orange, italic toward the 3D) · 3D(green).
 */
import { Suspense, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Text3D, useFont } from '@react-three/drei'
import * as THREE from 'three'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { DIGIT_ADVANCE, TYPE_CAP, flatTopDigitGeometries, type FlatTopDigit } from '../../brand/flatTop'

const FONT_URL = '/fonts/helvetiker_bold.typeface.json'
const BASE_SIZE = 0.62
const EXTRUDE = 0.18
const PRINTS_SHEAR = 0.26 // italic lean toward the 3D (to the right)

/**
 * THE PARKED POSE — a fixed three-quarter turn.
 *
 * Motion off used to mean rotation.y = 0: dead square to the camera, which
 * hides the extrusion behind the front faces and makes the real 3D wordmark
 * look like flat text. That is the one thing it must never look like.
 *
 * So parked is ANGLED, not flat. A ~24 degrees yaw walks the letters off-axis far
 * enough to show the extruded sides and the bevel catching the key light, and
 * a slight nose-down pitch opens the top edges too — depth you can read in a
 * still frame, with the wordmark still square-on enough to be legible.
 *
 * Yaw stays inside the swing's own amplitude (0.55 rad), so parking the logo
 * looks like the swing stopped somewhere flattering rather than snapping to a
 * pose it never passes through.
 */
const PARKED_YAW = 0.42   // ~24 degrees
const PARKED_PITCH = 0.13 // ~7.5 degrees, nose down so the top bevel shows

const WORDS = [
  { text: 'The',    color: '#2f80ff', metalness: 0.25, shear: 0, drawn: null },
  { text: 'PRINTS', color: '#ffa033', metalness: 0.25, shear: PRINTS_SHEAR, drawn: null },
  // The 3 is DRAWN, not typed: a flat top bar with a diagonal off its right end,
  // never the round upper bowl the typeface has. The D stays typed — the rule is
  // about the numerals. The drawn digit takes the 3's advance slot and the D is
  // pushed past it, so the word still measures exactly as '3D' did.
  { text: 'D',      color: '#2fe070', metalness: 0.35, shear: 0, drawn: '3' as const },
] as const

useFont.preload(FONT_URL)

interface TypefaceData {
  resolution: number
  glyphs: Record<string, { ha: number } | undefined>
}

function measureWord(data: TypefaceData, text: string, size: number): number {
  const scale = size / data.resolution
  let w = 0
  for (const ch of text) w += (data.glyphs[ch]?.ha ?? data.glyphs['?']?.ha ?? 0) * scale
  return w
}

/** Wraps a word so it slants like italic (top leans right, toward the 3D). */
function ShearedWord({ shear, children }: { shear: number; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null)
  useLayoutEffect(() => {
    const g = ref.current
    if (!g || !shear) return
    g.matrixAutoUpdate = false
    // x-by-y shear → letters lean right (true italic) while the BASELINE stays
    // flat. (The xy arg would slope y by x and tilt the whole word off-baseline.)
    g.matrix.makeShear(0, 0, shear, 0, 0, 0)
  }, [shear])
  return <group ref={ref}>{children}</group>
}

/**
 * A numeral built from the drawn brand geometry rather than the typeface, in
 * place of Text3D. Same material, same bevel, same baseline — see
 * src/brand/flatTop.ts for why the digits are not typed.
 */
function DrawnDigit({
  digit, size, depth, color, metalness, opacity,
}: {
  digit: FlatTopDigit
  size: number
  depth: number
  color: string
  metalness: number
  opacity: number
}) {
  const parts = useMemo(() => flatTopDigitGeometries(digit, { size, depth }), [digit, size, depth])
  return (
    <>
      {parts.map((geometry, i) => (
        <mesh key={i} geometry={geometry}>
          <meshStandardMaterial color={color} roughness={0.28} metalness={metalness} transparent opacity={opacity} />
        </mesh>
      ))}
    </>
  )
}

function Wordmark({ opacity }: { opacity: number }) {
  const font = useFont(FONT_URL)
  const rockRef = useRef<THREE.Group>(null)
  const floatSpeed = useUISettingsStore((s) => s.logo3DFloatSpeed)
  const floatHeight = useUISettingsStore((s) => s.logo3DFloatHeight)
  const animated = useUISettingsStore((s) => s.logo3DAnimated)
  const bevel = { bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.035, bevelSegments: 3 }

  const offsets = useMemo(() => {
    const data = font.data as unknown as TypefaceData
    const widths = WORDS.map((w) => measureWord(data, (w.drawn ?? '') + w.text, BASE_SIZE))
    const total = widths.reduce((a, b) => a + b, 0)
    const gap = BASE_SIZE * 0.12
    // A sheared word leans its top to the right by shear x cap height, so the
    // word after it starts that much further on — otherwise the top of the
    // italic S runs into the full-height 3. The parked yaw also shows the S's
    // extruded side to the right, so allow a little of the depth as well.
    const lean = WORDS.map((w) => (w.shear ? w.shear * (TYPE_CAP / 1000) * BASE_SIZE + EXTRUDE * 0.5 : 0))
    const total2 = total + gap * (WORDS.length - 1) + lean.slice(0, -1).reduce((a, b) => a + b, 0)
    const starts: number[] = []
    let x = -total2 / 2
    for (let i = 0; i < widths.length; i++) { starts.push(x); x += widths[i] + gap + lean[i] }
    return starts
  }, [font])

  // Rock back and forth to show the extrusion; gentle vertical float. Parked at
  // a fixed three-quarter angle when motion is off (Settings → 3D wordmark →
  // Motion) — still obviously 3D, and still for clean promo footage.
  useFrame((state) => {
    const g = rockRef.current
    if (!g) return
    if (!animated) {
      g.rotation.y = PARKED_YAW
      g.rotation.x = PARKED_PITCH
      g.position.y = -BASE_SIZE / 2
      return
    }
    const t = state.clock.elapsedTime
    g.rotation.y = Math.sin(t * (0.5 + floatSpeed * 0.5)) * 0.55
    // The swing owns pitch too, or the parked tilt would stick through it.
    g.rotation.x = 0
    g.position.y = -BASE_SIZE / 2 + Math.sin(t * (0.7 + floatSpeed * 0.4)) * floatHeight * 0.4
  })

  return (
    /* Parked values are the INITIAL rotation as well, not just what useFrame
       settles on: the launch screen is the first thing on screen at a cold
       start, and a one-frame flash of the flat pose is exactly the wrong first
       impression for a wordmark whose whole job is to look extruded. */
    <group
      ref={rockRef}
      position={[0, -BASE_SIZE / 2, 0]}
      rotation={animated ? [0, 0, 0] : [PARKED_PITCH, PARKED_YAW, 0]}
    >
      {WORDS.map((word, i) => (
        <group key={i} position={[offsets[i], 0, 0]}>
          <ShearedWord shear={word.shear}>
            {word.drawn && (
              <DrawnDigit
                digit={word.drawn}
                size={BASE_SIZE}
                depth={EXTRUDE}
                color={word.color}
                metalness={word.metalness}
                opacity={opacity}
              />
            )}
            <Text3D
              font={FONT_URL}
              size={BASE_SIZE}
              height={EXTRUDE}
              {...bevel}
              position={[word.drawn ? (DIGIT_ADVANCE * BASE_SIZE) / 1000 : 0, 0, 0]}
            >
              {word.text}
              <meshStandardMaterial color={word.color} roughness={0.28} metalness={word.metalness} transparent opacity={opacity} />
            </Text3D>
          </ShearedWord>
        </group>
      ))}
    </group>
  )
}

/**
 * variant:
 *  - 'watermark' (default): the large floating badge, opacity from settings
 *    (defaults almost-invisible now).
 *  - 'mark': an EXACT replica of the same 3D wordmark, rendered SMALL and crisp,
 *    pinned top-left in line with the top-right icon row (top:10, 36px tall).
 */
export default function Logo3DBadge({ variant = 'watermark' }: { variant?: 'watermark' | 'mark' | 'launch' } = {}) {
  const visible = useUISettingsStore((s) => s.logo3DVisible)
  const opacityRaw = useUISettingsStore((s) => s.logo3DOpacity)
  // Honour the setting down to almost-invisible (was floored at 0.7, which made
  // the "faint watermark" default impossible). Keep a hair above 0 so it never
  // fully disappears when visible.
  const watermarkOpacity = Math.max(0.02, opacityRaw)
  const isMark = variant === 'mark'
  // 'launch' is the front door — it flows inline inside the launch screen
  // instead of being pinned to the viewport, and it ignores the visibility
  // toggle. Turning the workspace watermark off must not blank the brand on
  // the one screen whose whole job is to show it.
  const isLaunch = variant === 'launch'
  // The small replica is always crisp (opacity 1); the watermark honours setting.
  const opacity = isMark || isLaunch ? 1 : watermarkOpacity
  // The watermark can be toggled off; the small mark always shows (it's the
  // legible brand mark). Same wordmark either way — an exact replica.
  // Visible toggle now hides BOTH the floating watermark AND the top-left mark
  // (so promo footage can go fully logo-free).
  if (!visible && !isLaunch) return null
  const box = isLaunch
    ? { position: 'relative' as const, width: '100%', height: 96 }
    : isMark
    // Top-CENTRE so an extended edge menu (left rail) never touches the logo.
    // Wider than the wordmark alone: the small badge is the full canonical
    // lockup (building mark + wordmark), so it needs room for both.
    ? { top: 10, left: '50%', width: 166, height: 36, zIndex: 'var(--z-hud)', transform: 'translateX(-50%)' }
    : { top: '50%', left: '50%', width: 'min(70vw, 680px)', height: 'min(20vh, 190px)', zIndex: 'var(--z-canvas)', transform: 'translate(-50%, -50%)' }
  return (
    <div
      style={{
        position: 'fixed', ...box, pointerEvents: 'none',
        display: isMark ? 'flex' : undefined,
        alignItems: isMark ? 'center' : undefined,
        gap: isMark ? 2 : undefined,
      }}
    >
      {/* The canonical lockup is the building mark BESIDE the wordmark. The
          wordmark below is the loved 3D one and is left exactly as it was —
          this only adds the half that was missing. Flat SVG on purpose: a
          second <Canvas> for a 30px glyph is not worth the frame budget. */}
      {isMark && (
        <img
          src="/brand/mark.svg"
          alt=""
          aria-hidden="true"
          style={{ width: 34, height: 34, flex: '0 0 auto', display: 'block' }}
        />
      )}
      <Canvas
        camera={{ position: [0, 0, 6], fov: 32 }}
        gl={{ alpha: true, antialias: true }}
        style={{ background: 'transparent', pointerEvents: 'none', flex: '1 1 auto', minWidth: 0 }}
        onCreated={({ gl }) => {
          // R3F gives its canvas an explicit `pointer-events: auto`, which
          // overrides the click-through wrapper. This decorative canvas sits
          // above the workspace, so it must never become an input surface.
          gl.domElement.style.pointerEvents = 'none'
        }}
        dpr={[1, 2]}
      >
        <ambientLight intensity={0.9} />
        <directionalLight position={[3, 5, 5]} intensity={1.5} castShadow={false} />
        <directionalLight position={[-4, 2, 3]} intensity={0.5} />
        <Suspense fallback={null}>
          <Wordmark opacity={opacity} />
        </Suspense>
      </Canvas>
    </div>
  )
}
