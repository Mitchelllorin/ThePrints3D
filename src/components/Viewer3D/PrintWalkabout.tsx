/**
 * THE PRINT GETS BORED AND DANCES.
 *
 * Leave the app open and untouched for long enough — past the idle spin, well
 * past the point where anyone is watching — and the drawing gets up on two hose
 * legs in work boots, puts on a pair of white gloves, says one dry line along
 * the top of the screen, and does a bit: a side shuffle, the twist, jumping
 * jacks, or it simply walks off to the lumber yard. After a dance it wanders off
 * too. Touch anything at all and it is instantly back where it was, flat on the
 * grid, as if nothing happened (Mitchell, 24 Dec: "do the same for ... the print
 * or plan in TP", after CircuiTry3D's and AutoMotive3D's dancers).
 *
 * Rules it plays by, because an easter egg that costs you work is not a joke:
 *
 *   • It only ever moves the print IMAGE, which is `noPick` — a picture, not a
 *     target. The tap-catcher, the trace handles and every coordinate the app
 *     reasons about live in other meshes and are untouched. Nothing this does
 *     can move a wall or mis-place a trace.
 *   • It never starts while there is work in progress. Tracing, calibrating,
 *     placing, editing — the caller passes `enabled: false` and this is inert.
 *   • The way back is a hard reset, not a return animation. One frame, and the
 *     transform is identity again.
 *   • It respects prefers-reduced-motion by simply never running.
 *   • It writes straight to the transforms and the hose geometry inside one
 *     useFrame, so the whole bit costs no React renders.
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { cinema } from '../../cinema/cinemaRuntime'
import { bendHose, createHoseGeometry, solveJoint } from '../../lib/idle/hose'
import { BEAT, beginIdle, danceAt, printIdle, type Routine } from '../../lib/idle/printIdle'
import { createShowBeat, showMusicVolume, unlockShowBeat, type ShowBeat } from '../../lib/idle/showBeat'

/**
 * How long the workspace has to be untouched first.
 *
 * Deliberately far past IDLE_MS in ModelViewer (6s, the idle spin). The spin is
 * ambient and happens while you are still sitting there thinking; this should
 * only ever be found by someone who walked away and came back.
 */
const IDLE_BEFORE_WALK_MS = 45_000

/** Gets to its feet over this long. */
const SPROUT = 1.1
/** How long a routine on the spot runs before it wanders off. */
const PERFORM = 9

/** Strides per second while it walks off. An amble, not a sprint. */
const STRIDE_HZ = 1.0
/** Distance per second, as a share of the print's own longest side. */
const WALK_SPEED_PER_SIZE = 0.24
/** Stop animating once it is this many print-lengths away: it is gone. */
const GONE_AT = 1.9
/** It recedes to this share of its size as it walks, so it reads as distance. */
const WALK_AWAY_SCALE = 0.34
/**
 * It steps back to this share of its size as it stands. A permit sheet stood on
 * end is several metres of paper; at full size it fills the view the camera had
 * framed for it lying flat, and the dance happens off the top of the screen.
 */
const STANDING_SCALE = 0.58
/**
 * How far the sheet tips up to stand. Not quite vertical: dead-on 90 degrees
 * goes edge-on and disappears at some camera angles, and a lean reads as alive.
 */
const STAND_RAD = Math.PI * 0.3

// Proportions, as shares of the print's longest side.
const THIGH = 0.15
const SHIN = 0.15
const UPPER = 0.12
const FORE = 0.12
const LEG_R = 0.022
const ARM_R = 0.017

/**
 * Light wire, the same colour as CircuiTry3D's dancers, so the limbs read over
 * the dark grid. Less metal than theirs: this scene has no environment map, and
 * a metal with nothing to reflect renders black.
 */
const HOSE = { color: '#c9ced6', roughness: 0.38, metalness: 0.15 }
const GLOVE = { color: '#ffffff', roughness: 0.62, metalness: 0, emissive: '#2a2a30' }
const LEATHER = { color: '#a86a32', roughness: 0.6, metalness: 0.04 }
const SOLE = { color: '#2a2420', roughness: 0.9, metalness: 0.02 }
const LACE = { color: '#e9e2cf', roughness: 0.7, metalness: 0 }

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

interface Props {
  /**
   * May it wander? False whenever the workspace is busy, the print is hidden,
   * or the caller would rather it sat still. Going false mid-bit resets it on
   * the next frame.
   */
  enabled: boolean
  /** The print's plane size, used to scale the rig and the stride. */
  width: number
  depth: number
  children: React.ReactNode
}

/** A work boot, toe along +z, ankle at the origin, about one unit long. */
function Boot({ bootRef }: { bootRef: React.Ref<THREE.Group> }) {
  return (
    <group ref={bootRef}>
      <mesh position={[0, -0.33, 0.12]} userData={{ noPick: true }} castShadow>
        <boxGeometry args={[0.5, 0.1, 1]} />
        <meshStandardMaterial {...SOLE} />
      </mesh>
      <mesh position={[0, -0.16, 0.05]} userData={{ noPick: true }} castShadow>
        <boxGeometry args={[0.46, 0.26, 0.78]} />
        <meshStandardMaterial {...LEATHER} />
      </mesh>
      <mesh position={[0, -0.2, 0.46]} scale={[1, 0.62, 0.9]} userData={{ noPick: true }} castShadow>
        <sphereGeometry args={[0.24, 16, 12]} />
        <meshStandardMaterial {...LEATHER} />
      </mesh>
      <mesh position={[0, 0.02, -0.12]} userData={{ noPick: true }} castShadow>
        <cylinderGeometry args={[0.2, 0.23, 0.3, 16]} />
        <meshStandardMaterial {...LEATHER} />
      </mesh>
      {[0.06, 0.16, 0.26].map((z) => (
        <mesh key={z} position={[0, -0.02, z]} userData={{ noPick: true }}>
          <boxGeometry args={[0.3, 0.03, 0.03]} />
          <meshStandardMaterial {...LACE} />
        </mesh>
      ))}
    </group>
  )
}

/** A white cartoon glove: cuff, palm, three fingers and a thumb. Palm radius 1. */
function Glove({ gloveRef }: { gloveRef: React.Ref<THREE.Group> }) {
  return (
    <group ref={gloveRef}>
      <mesh position={[0, 0.7, 0]} rotation={[Math.PI / 2, 0, 0]} userData={{ noPick: true }}>
        <torusGeometry args={[0.78, 0.26, 8, 18]} />
        <meshStandardMaterial {...GLOVE} />
      </mesh>
      <mesh scale={[1, 0.9, 0.72]} userData={{ noPick: true }}>
        <sphereGeometry args={[1, 16, 12]} />
        <meshStandardMaterial {...GLOVE} />
      </mesh>
      {[-0.5, 0, 0.5].map((x) => (
        <mesh key={x} position={[x, -0.98, 0.06]} userData={{ noPick: true }}>
          <capsuleGeometry args={[0.27, 0.6, 4, 8]} />
          <meshStandardMaterial {...GLOVE} />
        </mesh>
      ))}
      <mesh position={[0.88, -0.3, 0.14]} rotation={[0, 0, 0.9]} userData={{ noPick: true }}>
        <capsuleGeometry args={[0.25, 0.45, 4, 8]} />
        <meshStandardMaterial {...GLOVE} />
      </mesh>
    </group>
  )
}

// Scratch vectors, so a frame allocates nothing.
const V = () => new THREE.Vector3()
const hip = [V(), V()]
const foot = [V(), V()]
const knee = [V(), V()]
const shoulder = [V(), V()]
const hand = [V(), V()]
const elbow = [V(), V()]
const towards = V()
const way = new THREE.Vector3(0.6, 0, -0.5).normalize()
const fingers = V()
const DOWN = new THREE.Vector3(0, -1, 0)

export default function PrintWalkabout({ enabled, width, depth, children }: Props) {
  const outer = useRef<THREE.Group>(null)
  const sheet = useRef<THREE.Group>(null)
  const rig = useRef<THREE.Group>(null)
  const legA = useRef<THREE.Mesh>(null)
  const legB = useRef<THREE.Mesh>(null)
  const armA = useRef<THREE.Mesh>(null)
  const armB = useRef<THREE.Mesh>(null)
  const bootA = useRef<THREE.Group>(null)
  const bootB = useRef<THREE.Group>(null)
  const gloveA = useRef<THREE.Group>(null)
  const gloveB = useRef<THREE.Group>(null)
  const { gl } = useThree()

  const geos = useMemo(() => [0, 1, 2, 3].map(() => createHoseGeometry()), [])
  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos])

  const size = Math.max(width, depth) || 1

  /** Last input, monotonic ms. 0 means the listeners have not mounted yet. */
  const lastInput = useRef(0)
  /** When the current idle began; null when it is sitting still. */
  const startedAt = useRef<number | null>(null)
  const routine = useRef<Routine>('walk')

  /**
   * The music for the dance (lib/idle/showBeat.ts): a beat the app plays
   * itself, on the dance's own beat, so the steps land on the kick and snare.
   * Any touch stops it with the dance; so does the app going out of sight.
   */
  const music = useRef<ShowBeat | null>(null)
  useEffect(() => {
    const beat = createShowBeat({
      beatNow: () =>
        startedAt.current === null ? null : ((performance.now() - startedAt.current) / 1000 - SPROUT) / BEAT,
      volume: showMusicVolume,
      beatSeconds: BEAT,
    })
    music.current = beat
    const hide = () => { if (document.hidden) beat.stop() }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      beat.stop()
      music.current = null
    }
  }, [])

  const reducedMotion = useMemo(
    () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  )

  /**
   * A way to SEE it without waiting three quarters of a minute. In dev only:
   * `__walkNow()` in the console sets it off this instant, and any click still
   * sends it home exactly as it would have.
   */
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const w = window as unknown as { __walkNow?: () => void }
    w.__walkNow = () => { lastInput.current = performance.now() - IDLE_BEFORE_WALK_MS - 1 }
    return () => { delete w.__walkNow }
  }, [])

  useEffect(() => {
    const el = gl.domElement
    // Monotonic, and only ever used to measure an elapsed gap.
    const touch = () => {
      lastInput.current = performance.now()
      // A browser lets a page make sound only after a touch: let the music in now.
      unlockShowBeat()
    }
    touch()
    const opts = { passive: true } as const
    // Every way a person can say "I am here", including simply looking, since a
    // pointer crossing the canvas counts.
    el.addEventListener('pointerdown', touch, opts)
    el.addEventListener('pointermove', touch, opts)
    el.addEventListener('wheel', touch, opts)
    window.addEventListener('keydown', touch, opts)
    window.addEventListener('touchstart', touch, opts)
    return () => {
      el.removeEventListener('pointerdown', touch)
      el.removeEventListener('pointermove', touch)
      el.removeEventListener('wheel', touch)
      window.removeEventListener('keydown', touch)
      window.removeEventListener('touchstart', touch)
    }
  }, [gl])

  useFrame(() => {
    const o = outer.current
    const sh = sheet.current
    const r = rig.current
    if (!o || !sh || !r) return

    // 0 means the listeners have not mounted yet; that is not 'idle forever'.
    const idleFor = lastInput.current === 0 ? 0 : performance.now() - lastInput.current
    /**
     * NOT DURING A TAKE. A capture is unattended by definition, so the fuse
     * always burns down; `cinema.active` is the same gate the spin uses.
     */
    const may = enabled && !reducedMotion && !cinema.active

    // HOME, IMMEDIATELY. Not eased: the user has just reached for it.
    if (!may || idleFor < IDLE_BEFORE_WALK_MS) {
      if (startedAt.current !== null) {
        startedAt.current = null
        music.current?.stop()
        o.position.set(0, 0, 0)
        o.rotation.set(0, 0, 0)
        o.scale.setScalar(1)
        sh.position.set(0, 0, 0)
        sh.rotation.set(0, 0, 0)
        r.visible = false
        printIdle.show = 0
      }
      return
    }

    if (startedAt.current === null) {
      startedAt.current = performance.now()
      routine.current = beginIdle()
      if (!document.hidden) music.current?.start()
    }

    const t = (performance.now() - startedAt.current) / 1000
    const up = smooth(0, SPROUT, t)
    const dancing = routine.current !== 'walk'
    const tp = Math.max(0, t - SPROUT)
    const walkT = Math.max(0, tp - (dancing ? PERFORM : 0))
    const dist = walkT * WALK_SPEED_PER_SIZE
    if (dist > GONE_AT) {
      printIdle.show = 0
      music.current?.stop()
      return // gone; stop touching the transform
    }

    // The line: in once it is up, out as it gets well into its walk.
    printIdle.show = smooth(SPROUT + 0.3, SPROUT + 0.8, t) * (1 - smooth(0.35, 0.6, dist))

    const env = dancing ? smooth(0, 0.6, tp) * (1 - smooth(PERFORM - 0.8, PERFORM, tp)) : 0
    const hipX = Math.min((width / size) * 0.22, 0.12)
    const pose = danceAt(dancing ? routine.current : 'walk', tp, env, hipX)

    // The walk: feet stride along the way it is going, the hands swing, the
    // sheet bobs and sways over each step.
    const ph = walkT * STRIDE_HZ * Math.PI * 2
    const k = smooth(0, 0.5, walkT)
    if (walkT > 0) {
      for (const i of [0, 1]) {
        const s = Math.sin(ph + i * Math.PI)
        const c = Math.max(0, Math.cos(ph + i * Math.PI))
        pose.feet[i][0] += way.x * s * 0.05 * k
        pose.feet[i][2] += way.z * s * 0.05 * k
        pose.feet[i][1] += c * 0.03 * k
        pose.feet[i][3] += c * 0.3 * k
        pose.hands[i] = [0.15, -0.85, 0.08 - 0.35 * s * k]
      }
      pose.lift += Math.abs(Math.sin(ph)) * 0.012 * k
      pose.roll += Math.sin(ph) * 0.05 * k
    }

    // It shrinks as it goes, which reads as distance and keeps it in frame.
    const away = Math.min(1, dist)
    o.scale.setScalar((1 - (1 - STANDING_SCALE) * up) * (1 - (1 - WALK_AWAY_SCALE) * away))
    o.position.set(dist * size * 0.6, 0, -dist * size * 0.5)

    // The sheet stands up on its legs: tipped up, lifted by its own lean plus
    // the legs, and carried by the dance.
    const tilt = STAND_RAD * up
    sh.rotation.set(tilt, pose.yaw, pose.roll, 'YXZ')
    sh.position.set(0, (depth / 2) * Math.sin(tilt) + ((THIGH + SHIN) * 0.96 + pose.lift) * size * up, 0)
    sh.updateMatrix()

    r.visible = up > 0.02
    const legs = [legA.current, legB.current]
    const arms = [armA.current, armB.current]
    const boots = [bootA.current, bootB.current]
    const gloves = [gloveA.current, gloveB.current]
    for (const i of [0, 1]) {
      const side = i === 0 ? -1 : 1
      // Hips on the sheet's lower edge, shoulders on its sides. Both ride the
      // sheet's own matrix, so they follow every twist and sway.
      hip[i].set(side * hipX * size, 0, depth / 2).applyMatrix4(sh.matrix)
      shoulder[i].set(side * (width / 2), 0, depth * 0.12).applyMatrix4(sh.matrix)

      const f = pose.feet[i]
      foot[i].set(f[0] * size, (f[1] + 0.012) * size, hip[i].z + f[2] * size)
      // Legs grow out of the sheet from the hip down as it stands.
      foot[i].lerpVectors(hip[i], foot[i], up)
      towards.set(side * 0.15, 0, 1)
      solveJoint(hip[i], foot[i], THIGH * size * up, SHIN * size * up, towards, knee[i])
      const leg = legs[i]
      if (leg) bendHose(leg.geometry, hip[i], knee[i], foot[i], LEG_R * size, LEG_R * 0.85 * size)

      const bt = boots[i]
      if (bt) {
        bt.position.copy(foot[i])
        bt.rotation.set(-f[3], pose.yaw * 0.3, 0, 'YXZ')
        bt.scale.setScalar(0.085 * size * up + 1e-6)
      }

      const reach = (UPPER + FORE) * size
      const hd = pose.hands[i]
      hand[i].set(shoulder[i].x + side * hd[0] * reach, shoulder[i].y + hd[1] * reach, shoulder[i].z + hd[2] * reach)
      hand[i].lerpVectors(shoulder[i], hand[i], up)
      towards.set(side * 0.4, -0.5, -0.6)
      solveJoint(shoulder[i], hand[i], UPPER * size * up, FORE * size * up, towards, elbow[i])
      const arm = arms[i]
      if (arm) bendHose(arm.geometry, shoulder[i], elbow[i], hand[i], ARM_R * size, ARM_R * 0.85 * size)

      const gv = gloves[i]
      if (gv) {
        gv.position.copy(hand[i])
        // The fingers point along the forearm.
        fingers.copy(hand[i]).sub(elbow[i])
        if (fingers.lengthSq() > 1e-12) gv.quaternion.setFromUnitVectors(DOWN, fingers.normalize())
        gv.scale.setScalar(0.03 * size * up + 1e-6)
      }
    }
  })

  return (
    <group ref={outer}>
      <group ref={sheet}>{children}</group>
      <group ref={rig} visible={false}>
        <mesh ref={legA} geometry={geos[0]} frustumCulled={false} userData={{ noPick: true }} castShadow>
          <meshStandardMaterial {...HOSE} />
        </mesh>
        <mesh ref={legB} geometry={geos[1]} frustumCulled={false} userData={{ noPick: true }} castShadow>
          <meshStandardMaterial {...HOSE} />
        </mesh>
        <mesh ref={armA} geometry={geos[2]} frustumCulled={false} userData={{ noPick: true }} castShadow>
          <meshStandardMaterial {...HOSE} />
        </mesh>
        <mesh ref={armB} geometry={geos[3]} frustumCulled={false} userData={{ noPick: true }} castShadow>
          <meshStandardMaterial {...HOSE} />
        </mesh>
        <Boot bootRef={bootA} />
        <Boot bootRef={bootB} />
        <Glove gloveRef={gloveA} />
        <Glove gloveRef={gloveB} />
      </group>
    </group>
  )
}
