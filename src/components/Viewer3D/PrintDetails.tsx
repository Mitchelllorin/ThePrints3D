/**
 * DETAILS ON THE MODEL — the scene half of services/printDetails.
 *
 * With Details on (the floor bar), the model carries the bubbles a set of
 * prints has: a detail number over its sheet at each header, the sill, the rim,
 * the top plate, the eave and a party wall, and the section lines A and B with
 * their view arrows. Tap a bubble and that detail opens: the spot is cut out
 * with what it meets round it, the camera moves in, and every part in it gets
 * a keynote, a number on the part and the same number in the list on the floor
 * bar. Tap any other spot on the model and it gets a detail of its own.
 *
 * Nothing here is typed in by the user or stored with the job: it is all read
 * off the model as it stands, so a share link shows the same details.
 *
 * Bubbles and keynotes are inked text with no plate (CLAUDE.md: no panel by
 * default), each its own 48px target. The list of what the numbers are sits on
 * the floor bar at the edge of the screen, never over the model.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { Html, Line } from '@react-three/drei'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { useAppStore } from '../../store/useAppStore'
import { sectionKeeps } from './sectionCut'
import {
  autoCallouts, autoSections, openCallout, spotCallout, type Callout, type MemberSample, type PrintDetailView,
} from '../../services/printDetails'
import styles from './PrintDetails.module.css'

/** What a mesh says it is, looking a few levels up for the group that was tagged. */
function infoOf(o: THREE.Object3D): { info: string; node: THREE.Object3D } | null {
  let node: THREE.Object3D | null = o
  for (let up = 0; node && up < 4; up++) {
    const ud = node.userData as Record<string, unknown> | undefined
    if (ud?.noPick) return null
    if (typeof ud?.info === 'string' && ud.info.trim()) return { info: ud.info, node }
    node = node.parent
  }
  return null
}

function shown(o: THREE.Object3D): boolean {
  for (let n: THREE.Object3D | null = o; n; n = n.parent) if (!n.visible) return false
  return true
}

/** Every named member in the scene, with the world box it fills. */
function readMembers(scene: THREE.Object3D): MemberSample[] {
  const out: MemberSample[] = []
  const box = new THREE.Box3()
  scene.updateMatrixWorld(true)
  scene.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || !m.geometry) return
    const tag = infoOf(m)
    if (!tag || !shown(m)) return
    const g = m.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    if (!g.boundingBox) return
    box.copy(g.boundingBox).applyMatrix4(m.matrixWorld)
    if (box.isEmpty()) return
    const ud = m.userData as { layer?: unknown; cut?: { role?: unknown } }
    const tagUd = tag.node.userData as { layer?: unknown }
    const layer = typeof ud.layer === 'string' ? ud.layer : typeof tagUd.layer === 'string' ? tagUd.layer : undefined
    out.push({
      info: tag.info,
      role: typeof ud.cut?.role === 'string' ? ud.cut.role : undefined,
      layer,
      box: { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] },
    })
  })
  return out
}

/**
 * Bubbles that would sit on top of each other are lifted, one above the next,
 * the way a drafter moves a callout off another and runs its leader down.
 */
function spread<T extends { at: [number, number, number] }>(items: T[], near: number, lift: number): Array<T & { shownAt: [number, number, number] }> {
  const placed: Array<[number, number, number]> = []
  return items.map((c) => {
    const at: [number, number, number] = [...c.at]
    for (let tries = 0; tries < 8 && placed.some((p) => Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) < near); tries++) at[1] += lift
    placed.push(at)
    return { ...c, shownAt: at }
  })
}

/**
 * ON SCREEN, NOTHING ON TOP OF ANYTHING: a bubble or keynote that would land on
 * one already placed is lifted by a step until it is clear (CLAUDE.md: nothing
 * overlaps). Measured as the camera turns, a few times a second, and only
 * re-rendered when a lift changes.
 */
const SCRATCH = new THREE.Vector3()

type Lift = readonly [number, number]
/** A lift that means: not drawn. */
const HIDDEN: Lift = [0, -1]

/** Half a mark's width: how far in from the canvas edge a mark is kept whole. */
const EDGE_PX = 16

/**
 * Where a mark goes when its own spot is taken: the nearest clear spot round it,
 * up first (a print's bubbles sit above their part), then to the sides, then
 * below, a step further out each ring. Kept inside the canvas, and below the top
 * band where the controls live. If nowhere is clear it stays on its own spot.
 */
const RINGS: ReadonlyArray<readonly [number, number]> = [[0, -1], [1, 0], [-1, 0], [1, -1], [-1, -1], [0, 1], [1, 1], [-1, 1]]
function clearSpot(x: number, y: number, placed: Array<[number, number]>, minPx: number, stepPx: number, w: number, h: number, top: number): [number, number] {
  const free = (px: number, py: number) => px >= EDGE_PX && px <= w - EDGE_PX && py >= top && py <= h - EDGE_PX
    && !placed.some(([qx, qy]) => Math.hypot(qx - px, qy - py) < minPx)
  if (free(x, y)) return [x, y]
  for (let r = 1; r <= 5; r++) {
    for (const [ox, oy] of RINGS) {
      const px = x + ox * r * stepPx
      const py = y + oy * r * stepPx
      if (free(px, py)) return [px, py]
    }
  }
  return [x, y]
}

function useScreenLift(points: ReadonlyArray<readonly [number, number, number]>, minPx: number, stepPx: number, keepWhole = true): Lift[] {
  const { camera, size } = useThree()
  const [lifts, setLifts] = useState<Lift[]>([])
  const last = useRef('')
  const tick = useRef(0)
  useFrame(() => {
    if (tick.current++ % 6 !== 0) return
    const placed: Array<[number, number]> = []
    const out = points.map((p): Lift => {
      const v = SCRATCH.set(p[0], p[1], p[2]).project(camera)
      const x0 = ((v.x + 1) / 2) * size.width, y = ((1 - v.y) / 2) * size.height
      // A bubble past the side edge is drawn just inside it, so it can still be
      // tapped. A keynote number there is left off (it is still in the list),
      // rather than piled against the edge on top of the controls.
      if (!keepWhole && (x0 < EDGE_PX || x0 > size.width - EDGE_PX)) return HIDDEN
      const x = Math.min(size.width - EDGE_PX, Math.max(EDGE_PX, x0))
      const [nx, ny] = clearSpot(x, y, placed, minPx, stepPx, size.width, size.height, keepWhole ? size.height * 0.14 : 0)
      placed.push([nx, ny])
      return [Math.round(nx - x0), Math.round(y - ny)]
    })
    const key = out.map((l) => l.join(':')).join(',')
    if (key !== last.current) { last.current = key; setLifts(out) }
  })
  return lifts
}

const liftStyle = (l: Lift | undefined) => (l === HIDDEN ? { visibility: 'hidden' as const } : l && (l[0] || l[1]) ? { transform: `translate(${l[0]}px, ${-l[1]}px)` } : undefined)

const midOf = (c: Callout): [number, number, number] => [
  (c.box.min[0] + c.box.max[0]) / 2, (c.box.min[1] + c.box.max[1]) / 2, (c.box.min[2] + c.box.max[2]) / 2,
]

export default function PrintDetails({ partyWallSpots }: { partyWallSpots: ReadonlyArray<[number, number, number]> }) {
  const detailsOn = useFloorplanLocalStore((s) => s.detailsOn)
  const printDetail = useFloorplanLocalStore((s) => s.printDetail)
  const setPrintDetail = useFloorplanLocalStore((s) => s.setPrintDetail)
  const spotCallouts = useFloorplanLocalStore((s) => s.spotCallouts)
  const addSpotCallout = useFloorplanLocalStore((s) => s.addSpotCallout)
  const editMode = useFloorplanLocalStore((s) => s.editMode)
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const isolatedFloor = useFloorplanLocalStore((s) => s.isolatedFloor)
  const isolatedRoom = useFloorplanLocalStore((s) => s.isolatedRoom)
  const explodeAmount = useAppStore((s) => s.explodeAmount)
  const drawings = useAppStore((s) => s.drawings)
  const placedObjects = useAppStore((s) => s.placedObjects)
  const { scene, camera, gl, raycaster } = useThree()

  // THE MODEL AS IT STANDS, read when Details comes on and again a beat after
  // the building changes (the layers rebuild their meshes on their own time).
  const [samples, setSamples] = useState<MemberSample[]>([])
  const assembled = explodeAmount < 0.01
  useEffect(() => {
    if (!detailsOn || !assembled) return
    const read = () => setSamples(readMembers(scene))
    // Some layers finish a few seconds after the rest, so read again then.
    const timers = [60, 1500, 4000].map((ms) => window.setTimeout(read, ms))
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [detailsOn, assembled, scene, drawings, placedObjects])

  const callouts = useMemo(() => (samples.length ? autoCallouts(samples, partyWallSpots) : []), [samples, partyWallSpots])
  const sections = useMemo(() => (samples.length ? autoSections(samples) : []), [samples])

  // ANY SPOT: a tap on the model (not a drag, not a pinch) cuts a detail there.
  const samplesRef = useRef(samples)
  const countRef = useRef(0)
  useEffect(() => {
    samplesRef.current = samples
    countRef.current = callouts.length + spotCallouts.length
  }, [samples, callouts.length, spotCallouts.length])
  const tapsLive = detailsOn && !printDetail && !editMode && !traceMode && assembled
  useEffect(() => {
    if (!tapsLive) return
    const el = gl.domElement
    const down = new Map<number, { x: number; y: number; t: number }>()
    let multi = false
    const onDown = (e: PointerEvent) => {
      down.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() })
      if (down.size > 1) multi = true
    }
    const onUp = (e: PointerEvent) => {
      const d = down.get(e.pointerId)
      down.delete(e.pointerId)
      const wasMulti = multi
      if (down.size === 0) multi = false
      if (!d || wasMulti) return
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || performance.now() - d.t > 450) return
      const r = el.getBoundingClientRect()
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      raycaster.setFromCamera(ndc, camera)
      for (const h of raycaster.intersectObjects(scene.children, true)) {
        // A ray still hits what the cut has hidden; only what is on screen counts.
        if (!sectionKeeps(h.point) || !infoOf(h.object)) continue
        const p: [number, number, number] = [h.point.x, h.point.y, h.point.z]
        const c = spotCallout(p, countRef.current + 1, samplesRef.current)
        addSpotCallout(c)
        setPrintDetail(openCallout(c, samplesRef.current))
        return
      }
    }
    const onCancel = (e: PointerEvent) => { down.delete(e.pointerId); if (down.size === 0) multi = false }
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onCancel)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onCancel)
    }
  }, [tapsLive, gl, camera, scene, raycaster, addSpotCallout, setPrintDetail])

  if (!detailsOn || editMode || traceMode || !assembled) return null

  // AN OPEN DETAIL: its keynotes on the parts, nothing else.
  if (printDetail) return <Keynotes keynotes={printDetail.keynotes} />

  const open = (c: Callout) => setPrintDetail(openCallout(c, samples))
  // A floor or room picked: only the bubbles for what is on screen.
  const cutting = isolatedFloor !== null || isolatedRoom !== null
  const details = [...callouts, ...spotCallouts].filter((c) => !cutting || sectionKeeps({ x: midOf(c)[0], y: midOf(c)[1], z: midOf(c)[2] }))
  return <Bubbles details={spread(details, 1.1, 0.8)} sections={cutting ? [] : sections} open={open} />
}

/** The keynote numbers on the parts of an open detail, lifted clear of each other. */
function Keynotes({ keynotes }: { keynotes: PrintDetailView['keynotes'] }) {
  const points = useMemo(() => keynotes.map((k) => k.at), [keynotes])
  const lifts = useScreenLift(points, 22, 22, false)
  return (
    <>
      {keynotes.map((k, i) => (
        <Html key={k.n} position={k.at} center zIndexRange={[10, 10]} style={{ pointerEvents: 'none' }}>
          <span className={styles.keynote} style={liftStyle(lifts[i])} title={k.full} aria-label={`${k.n}: ${k.full}`}>{k.n}</span>
        </Html>
      ))}
    </>
  )
}

/** The bubbles and the section marks, lifted clear of each other on screen. */
function Bubbles({ details, sections, open }: {
  details: Array<Callout & { shownAt: [number, number, number] }>
  sections: Callout[]
  open: (c: Callout) => void
}) {
  // Section marks first: they sit on the ground where they are drawn, and the
  // detail bubbles step up out of their way.
  const marks = useMemo(() => sections.flatMap((c) => (c.section ? [{ c, p: c.at }, { c, p: c.section.end }] : [])), [sections])
  const points = useMemo(() => [...marks.map((m) => m.p), ...details.map((d) => d.shownAt)], [marks, details])
  const lifts = useScreenLift(points, 46, 48)
  const lift = (i: number) => liftStyle(lifts[i])
  return (
    <>
      {details.map((c, i) => (
        <Html key={c.id} position={c.shownAt} center zIndexRange={[10, 10]}>
          <button
            type="button"
            className={styles.bubble}
            style={lift(marks.length + i)}
            onClick={() => open(c)}
            aria-label={`Detail ${c.mark} on sheet ${c.sheet}: ${c.title}${c.count > 1 ? `, typical at ${c.count}` : c.typical ? ', typical' : ''}`}
            title={c.title}
          >
            <span className={styles.ring}>
              <span className={styles.mark}>{c.mark}</span>
              <span className={styles.sheet}>{c.sheet}</span>
            </span>
            {c.typical && <span className={styles.typ}>TYP.</span>}
          </button>
        </Html>
      ))}
      {sections.map((c) => c.section && <SectionLine key={c.id} from={c.at} to={c.section.end} />)}
      {marks.map(({ c, p }, i) => (
        <Html key={`${c.id}:${i}`} position={p} center zIndexRange={[10, 10]}>
          <button
            type="button"
            className={styles.bubble}
            style={lift(i)}
            onClick={() => open(c)}
            aria-label={`${c.title}, sheet ${c.sheet}: cut the building here`}
            title={c.title}
          >
            <span className={`${styles.ring} ${styles.sectionRing}`}>
              <span className={styles.mark}>{c.mark}</span>
              <span className={styles.sheet}>{c.sheet}</span>
              <Arrow plane={c.section!.plane} />
            </span>
          </button>
        </Html>
      ))}
    </>
  )
}

/** The view arrow on a section bubble: which way you are looking at the cut. */
function Arrow({ plane }: { plane: readonly [number, number, number, number] }) {
  // The kept side is where n points; you look from the cut across to it. On
  // screen, +x is right and +z is toward you, near enough for a marker.
  const deg = plane[0] !== 0 ? (plane[0] > 0 ? 0 : 180) : (plane[2] > 0 ? 90 : -90)
  return <span className={styles.arrow} style={{ transform: `rotate(${deg}deg)` }} aria-hidden="true" />
}

/** The cut line across the plan, dashed, on the ground. It takes no taps. */
function SectionLine({ from, to }: { from: [number, number, number]; to: [number, number, number] }) {
  return (
    <Line
      points={[from, to]}
      color="#38bdf8"
      lineWidth={2.5}
      dashed
      dashSize={0.4}
      gapSize={0.22}
      depthTest={false}
      transparent
      renderOrder={998}
      raycast={() => null}
      userData={{ noPick: true }}
    />
  )
}
