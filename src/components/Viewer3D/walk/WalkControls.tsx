/**
 * WALK MODE — standing in the building and walking it.
 *
 * The orbit camera shows you what the building looks like. Walking it shows you
 * what it is like to be in it: how the corridor feels at five foot three, where
 * the stair lands, whether the parkade ramp clears, what you see coming through
 * a suite door. It is a mode you switch on over the orbit camera, which comes
 * back exactly where it was when you switch it off.
 *
 * The controls, as Mitchell set them: one side moves, the other looks, and
 * both together strafe.
 *   Left thumb alone   a thumbstick wherever it lands. Up and down walk you
 *                      forward and back; left and right turn you, like
 *                      steering, so one thumb can drive you round a building.
 *   Right thumb        look: drag to turn your head and tip it up and down.
 *   Both thumbs down   the left thumb's left and right sidestep instead of
 *                      turning, while the right thumb keeps looking.
 * The stick is a throttle from TheCell3D's FlyControls — a nudge creeps, the
 * edge of the ring is a walk, past the ring is a jog — with momentum, so you
 * pick up pace and come to a stop instead of starting and stopping dead.
 * Keyboard: W/S walk, A/D turn (sidestep while the mouse is held to look),
 * Q/E always sidestep, Shift jogs, Escape leaves.
 *
 * Unlike the explorer apps it has collision, because here that is the point:
 * walls stop you, door openings let you through (door leaves are treated as
 * open), stairs and ramps carry you up and down, and you stand on floors.
 * walkCollision.ts does the work; this file is input, movement and camera.
 *
 * Sizes, and where they come from:
 *   EYE_M 1.6     50th-percentile standing eye height is 1640 mm for men and
 *                 1515 mm for women (Pheasant, Bodyspace); 1.6 m sits between.
 *   BODY_R 0.22   shoulder breadth 485 / 440 mm, same source: a 440 mm body
 *                 passes a 32" door's rough opening with room to spare.
 *   STEP_UP 0.35  more than a code riser (7-3/4" max, services/stairs) so every
 *                 stair climbs, less than a seat or counter so those stop you.
 *   WALK 1.4 m/s  ordinary walking pace.
 */
import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useWalkStore, walkLive } from '../../../store/useWalkStore'
import { useAppStore } from '../../../store/useAppStore'
import { cameraControls } from '../cameraControls'
import { GRADE_Y } from '../../../services/gradeSurface'
import { WalkWorld } from './walkCollision'

const EYE_M = 1.6
const BODY_R = 0.22
const STEP_UP = 0.35
/** Top of the band walls are tested in, over the feet: above a tall head. */
const HEAD_M = 1.85
/** Footprint for finding the floor: about a shoe's length either way. */
const FOOT_R = 0.12
/** Clear height a surface needs over it to count as a floor to step to. */
const FLOOR_HEADROOM = 2.0
const GRAVITY = 9.81
/** The minimap's plan is the building cut this far over your floor, the
 *  height a drawn floor plan is cut at (about 4 ft), so it shows walls,
 *  openings and stairs the way the drawings do. */
const PLAN_CUT = 1.2
/** How far round you the plan is cut, and how far you go before it is recut. */
const PLAN_REACH = 14
const PLAN_RECUT = 4

const WALK = 1.4
const JOG = 3       // × walk, past the ring or with Shift
const THROTTLE = 1.6
const STICK = 56
const BOOST_REACH = 2.2
const LOOK = 0.0037
/** Fastest turn with the stick hard over, radians a second (about 100°/s). */
const TURN = 1.75
const FOV = 70
/** A mouse is one more finger. */
const MOUSE = 'mouse'

interface Press { id: number | string; x0: number; y0: number; x: number; y: number }

/** Ease `a` toward `b` at `rate` per second, frame-rate independent. */
function ease(a: number, b: number, rate: number, dt: number): number {
  return b + (a - b) * Math.exp(-rate * dt)
}

export default function WalkControls({ enabled }: { enabled: boolean }) {
  // The camera, canvas and scene are read through get() where they are used,
  // not held from render: walking moves the camera every frame.
  const get = useThree((s) => s.get)

  const world = useRef<WalkWorld | null>(null)
  const keys = useRef<Record<string, boolean>>({})
  const touch = useRef<{ move: Press | null; look: Press | null }>({ move: null, look: null })
  const euler = useRef(new THREE.Euler(0, 0, 0, 'YXZ'))
  const body = useRef({ x: 0, z: 0, feet: 0, vy: 0, eye: 0, vx: 0, vz: 0 })
  const tick = useRef(0)
  const refreshAt = useRef<number[]>([])
  const dirty = useRef(false)
  /** Where and at what floor the minimap's plan was last cut. */
  const planAt = useRef({ x: Infinity, z: Infinity, feet: Infinity })

  useEffect(() => {
    if (!enabled) return undefined
    const { gl, scene } = get()
    const camera = get().camera as THREE.PerspectiveCamera
    const w = (world.current ??= new WalkWorld())
    const ctrl = cameraControls.current

    // Where the orbit camera was, to put it back on the way out.
    const saved = {
      pos: camera.position.clone(),
      quat: camera.quaternion.clone(),
      fov: camera.fov,
      target: ctrl ? ctrl.target.clone() : new THREE.Vector3(),
    }

    // An exploded model is not a building you can walk; put it together while
    // walking and pull it apart again after.
    const app = useAppStore.getState()
    const explode = app.explodeAmount
    if (explode > 0) app.setExplodeAmount(0)

    w.refresh(scene)
    // The explode eases shut over a moment; look again while it settles, and
    // whenever the model itself changes.
    const t0 = performance.now()
    refreshAt.current = [250, 600, 1000, 1600].map((ms) => t0 + ms)
    const unsub = useAppStore.subscribe((s, p) => {
      if (s.model !== p.model || s.layers !== p.layers || s.placedObjects !== p.placedObjects) dirty.current = true
    })

    // Stand where the orbit camera was looking, on the floor nearest that point.
    const target = saved.target
    const floors = w.floors(target.x, target.z, FLOOR_HEADROOM)
    let feet = GRADE_Y
    if (floors.length) feet = floors.reduce((a, b) => (Math.abs(b - target.y) < Math.abs(a - target.y) ? b : a))
    let [x, z] = [target.x, target.z]
    for (let i = 0; i < 4; i++) [x, z] = w.push(x, z, BODY_R, feet + STEP_UP, feet + HEAD_M)
    body.current = { x, z, feet, vy: 0, eye: feet + EYE_M, vx: 0, vz: 0 }

    // Face the way the orbit camera faced, level.
    const look = new THREE.Vector3().subVectors(target, saved.pos)
    euler.current.set(0, Math.atan2(-look.x, -look.z), 0, 'YXZ')
    camera.quaternion.setFromEuler(euler.current)
    camera.position.set(x, feet + EYE_M, z)
    camera.fov = FOV
    camera.updateProjectionMatrix()
    walkLive.feetY = feet
    walkLive.levelStep = 0
    walkLive.ready = true

    const el = gl.domElement

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName ?? ''
      if (/input|textarea|select/i.test(tag)) return
      keys.current[e.code] = true
      if (e.code === 'Escape') useWalkStore.getState().setWalking(false)
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault()
    }
    const onKeyUp = (e: KeyboardEvent) => { keys.current[e.code] = false }
    const onBlur = () => { keys.current = {} }

    const turn = (dx: number, dy: number) => {
      const eu = euler.current
      eu.y -= dx * LOOK
      eu.x -= dy * LOOK
      eu.x = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, eu.x))
    }

    // Left half: a thumbstick wherever you press. Right half: look.
    const press = (id: number | string, cx: number, cy: number) => {
      const r = el.getBoundingClientRect()
      const left = cx - r.left < r.width / 2
      const rec = { id, x0: cx, y0: cy, x: cx, y: cy }
      if (left && !touch.current.move) {
        touch.current.move = rec
        walkLive.stick = rec
      } else if (!left && !touch.current.look) touch.current.look = rec
    }
    const drag = (id: number | string, cx: number, cy: number) => {
      const m = touch.current.move
      const l = touch.current.look
      if (m && id === m.id) { m.x = cx; m.y = cy }
      if (l && id === l.id) { turn(cx - l.x, cy - l.y); l.x = cx; l.y = cy }
    }
    const lift = (id: number | string) => {
      if (touch.current.move?.id === id) { touch.current.move = null; walkLive.stick = null }
      if (touch.current.look?.id === id) touch.current.look = null
    }
    const onTouchStart = (e: TouchEvent) => { for (const t of e.changedTouches) press(t.identifier, t.clientX, t.clientY) }
    const onTouchMove = (e: TouchEvent) => {
      for (const t of e.changedTouches) drag(t.identifier, t.clientX, t.clientY)
      e.preventDefault()
    }
    const onTouchEnd = (e: TouchEvent) => { for (const t of e.changedTouches) lift(t.identifier) }
    // Fingers come in as touch events; only a real mouse is read here.
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return
      press(MOUSE, e.clientX, e.clientY)
    }
    const onPointerMove = (e: PointerEvent) => { if (e.pointerType === 'mouse') drag(MOUSE, e.clientX, e.clientY) }
    const onPointerUp = (e: PointerEvent) => { if (e.pointerType === 'mouse') lift(MOUSE) }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    el.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerUp)
    el.addEventListener('touchstart', onTouchStart, { passive: false })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    el.addEventListener('touchcancel', onTouchEnd)

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      el.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onTouchEnd)
      unsub()
      keys.current = {}
      touch.current = { move: null, look: null }
      walkLive.stick = null
      walkLive.ready = false
      walkLive.plan = []
      walkLive.strafing = false
      planAt.current = { x: Infinity, z: Infinity, feet: Infinity }
      w.clear()

      // Back to the orbit camera, exactly where it was.
      camera.position.copy(saved.pos)
      camera.quaternion.copy(saved.quat)
      camera.fov = saved.fov
      camera.updateProjectionMatrix()
      const c = cameraControls.current
      if (c) {
        c.target.copy(saved.target)
        const damp = c.enableDamping
        c.enableDamping = false
        c.update()
        c.enableDamping = damp
      }
      if (explode > 0) useAppStore.getState().setExplodeAmount(explode)
    }
  }, [enabled, get])

  useFrame((_, dt) => {
    const w = world.current
    if (!enabled || !w || !walkLive.ready) return
    const { camera, scene } = get()
    const d = Math.min(dt, 0.05)
    const now = performance.now()
    if (dirty.current || (refreshAt.current.length && now >= refreshAt.current[0])) {
      if (!dirty.current) refreshAt.current.shift()
      dirty.current = false
      w.refresh(scene)
      planAt.current.x = Infinity
    }

    const b = body.current
    const k = keys.current

    // A storey up or down, asked for by the HUD.
    if (walkLive.levelStep !== 0) {
      const dir = walkLive.levelStep
      walkLive.levelStep = 0
      const floors = w.floors(b.x, b.z, FLOOR_HEADROOM)
      const next = dir > 0 ? floors.find((y) => y > b.feet + 0.5) : [...floors].reverse().find((y) => y < b.feet - 0.5)
      if (next !== undefined) {
        b.feet = next; b.vy = 0; b.eye = next + EYE_M
        ;[b.x, b.z] = w.push(b.x, b.z, BODY_R, b.feet + STEP_UP, b.feet + HEAD_M)
      }
    }

    // Input: forward, sideways and turn, -1..1. The other side's finger (or
    // the mouse held to look) turns left/right from steering into sidestep.
    const looking = !!touch.current.look
    let f = 0
    let s = 0
    let turn = 0
    if (k.KeyW || k.ArrowUp) f += 1
    if (k.KeyS || k.ArrowDown) f -= 1
    const side = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0)
    if (looking) s += side
    else turn += side
    if (k.KeyE) s += 1
    if (k.KeyQ) s -= 1
    let pace = k.ShiftLeft || k.ShiftRight ? JOG : 1
    const m = touch.current.move
    if (m) {
      const rx = (m.x - m.x0) / STICK
      const ry = (m.y - m.y0) / STICK
      const mag = Math.hypot(rx, ry)
      if (mag > 0.02) {
        const push = Math.min(mag, 1) ** THROTTLE
        f += (-ry / mag) * push
        if (looking) s += (rx / mag) * push
        else turn += (rx / mag) * push
        if (mag > 1) pace = Math.max(pace, 1 + (JOG - 1) * Math.min(1, (mag - 1) / (BOOST_REACH - 1)))
      }
    }
    const len = Math.hypot(f, s)
    if (len > 1) { f /= len; s /= len }
    // Steering turns the body, and the view with it.
    if (turn) euler.current.y -= Math.max(-1, Math.min(1, turn)) * TURN * d
    walkLive.strafing = looking && !!m

    // Walk on the level whichever way you are looking: heading only, no pitch.
    const yaw = euler.current.y
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw)
    const rx = Math.cos(yaw), rz = -Math.sin(yaw)
    const speed = WALK * pace
    const wantX = (fx * f + rx * s) * speed
    const wantZ = (fz * f + rz * s) * speed
    const rate = f || s ? 6 : 5
    b.vx = ease(b.vx, wantX, rate, d)
    b.vz = ease(b.vz, wantZ, rate, d)
    if (!f && !s && Math.hypot(b.vx, b.vz) < 0.01) { b.vx = 0; b.vz = 0 }

    // Move in short steps so nothing thinner than a stud is stepped over.
    const dist = Math.hypot(b.vx, b.vz) * d
    const n = Math.max(1, Math.ceil(dist / 0.06))
    const h = d / n
    for (let i = 0; i < n; i++) {
      b.x += b.vx * h
      b.z += b.vz * h
      ;[b.x, b.z] = w.push(b.x, b.z, BODY_R, b.feet + STEP_UP, b.feet + HEAD_M)
      const g = w.ground(b.x, b.z, FOOT_R, b.feet + STEP_UP)
      if (g !== null && b.vy === 0 && g >= b.feet - STEP_UP) {
        // Up a step or down one: stay on your feet.
        b.feet = g
      } else {
        // Over an edge: fall to whatever is below, or to grade over nothing.
        const floor = g ?? Math.min(b.feet, GRADE_Y)
        b.vy -= GRAVITY * h
        b.feet += b.vy * h
        if (b.feet <= floor) { b.feet = floor; b.vy = 0 }
      }
    }
    // The eye follows the feet smoothly, so a stair reads as steps and not as
    // a camera jerking up seven inches at a time.
    b.eye = ease(b.eye, b.feet + EYE_M, b.vy < 0 ? 30 : 12, d)
    camera.position.set(b.x, b.eye, b.z)
    camera.quaternion.setFromEuler(euler.current)

    tick.current += 1
    if (tick.current % 6 === 0) {
      walkLive.feetY = b.feet
      walkLive.x = b.x
      walkLive.z = b.z
      walkLive.heading = euler.current.y
      walkLive.speed = Math.hypot(b.vx, b.vz)
      const pa = planAt.current
      if (Math.hypot(b.x - pa.x, b.z - pa.z) > PLAN_RECUT || Math.abs(b.feet - pa.feet) > 0.5) {
        walkLive.plan = w.slice(b.x, b.z, PLAN_REACH, b.feet + PLAN_CUT)
        planAt.current = { x: b.x, z: b.z, feet: b.feet }
      }
      const floors = w.floors(b.x, b.z, FLOOR_HEADROOM)
      walkLive.canUp = floors.some((y) => y > b.feet + 0.5)
      walkLive.canDown = floors.some((y) => y < b.feet - 0.5)
    }
  })

  return null
}
