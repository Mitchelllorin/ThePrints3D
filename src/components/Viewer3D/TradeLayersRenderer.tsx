/**
 * TradeLayersRenderer — draws traced trade runs in the 3D scene as real pipe/
 * cable. Each run lives in a height band (under-floor / in-wall / ceiling) and
 * renders at that elevation; straight runs get a coupling at every stock-length
 * joint (10'/12'). Auto-risers connect bands where runs meet and drop open ends
 * down to the floor — so runs go vertical + horizontal, not just along the base.
 * Runs are placed with the same overlay transform as the walls.
 */
import { useMemo, useRef, type ReactNode } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useAppStore } from '../../store/useAppStore'
import { useConfigStore } from '../../store/useConfigStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { plumbingColor, electricalColor, hvacColor } from '../../data/traceLayers'
import { useExplodeChildren } from './explodeRuntime'
import type { TracedLine } from '../../types'

const UP = new THREE.Vector3(0, 1, 0)
const FLOOR_Y = 0.06
const BAND_Y: Record<string, number> = {
  // UNDER THE FLOOR, WHERE IT GOES (Mitchell, 27 Dec 2026: "they need to actually
  // work"). This was lifted to 0.12 m ABOVE the floor so drains could be seen,
  // and drains and ducts then lay across the rooms on top of the floor. They sit
  // in the joist space now, and the floor goes see-through while a trade is
  // being worked (SeeThroughFloor below), so they are still in view.
  'under-floor': -0.15,
  'in-wall': 1.2,        // mid-wall
  'ceiling': 2.5,        // near the top plate
}
const bandY = (l: TracedLine, fallback: string) => BAND_Y[l.band ?? fallback] ?? BAND_Y['in-wall']
/** A run's height at each end: its band, plus the fall or offset it was laid with. */
const endY = (l: TracedLine, fallback: string, end: 1 | 2) => bandY(l, fallback) + ((end === 1 ? l.y1OffM : l.y2OffM) ?? 0)

/** A straight run as a single pipe with couplings at each stock joint. */
function PipeRun({ a, b, color, radius, stickM, coupling, glow = 0 }: {
  a: THREE.Vector3; b: THREE.Vector3; color: string
  radius: number; stickM: number; coupling: boolean; glow?: number
}) {
  const dir = new THREE.Vector3().subVectors(b, a)
  const len = dir.length()
  if (len < 0.02) return null
  const quat = new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize())
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)
  const joints = coupling ? Math.max(0, Math.ceil(len / stickM) - 1) : 0
  return (
    <group>
      <mesh position={mid} quaternion={quat} castShadow>
        <cylinderGeometry args={[radius, radius, len, 10]} />
        <meshStandardMaterial color={color} roughness={0.5} metalness={0.15} emissive={color} emissiveIntensity={glow} />
      </mesh>
      {Array.from({ length: joints }, (_, i) => {
        const t = Math.min(1, ((i + 1) * stickM) / len)
        const p = new THREE.Vector3().lerpVectors(a, b, t)
        return (
          <mesh key={i} position={p} quaternion={quat}>
            <cylinderGeometry args={[radius * 1.6, radius * 1.6, radius * 3.2, 10]} />
            <meshStandardMaterial color={color} roughness={0.4} metalness={0.25} />
          </mesh>
        )
      })}
    </group>
  )
}

type TradeKey = 'plumbing' | 'electrical' | 'hvac'

/**
 * A RUN YOU CAN TAP WHERE YOU SEE IT (29 Dec 2026).
 *
 * The pipes, wires and ducts in 3D took no taps at all: the only way to pick a
 * run was a 4px line on the print, in edit mode, while the bar said "drag or
 * delete any". Each run now carries a fat invisible sleeve, about a finger
 * wide, and the same pick tag the rest of the model uses, so a tap selects it
 * (the edit rail then moves, turns or deletes it) and a second tap on the same
 * spot steps on to what is behind it, like every other part.
 */
function RunPick({ trade, id, a, b, hitR, children }: {
  trade: TradeKey; id: string; a: THREE.Vector3; b: THREE.Vector3; hitR: number; children: ReactNode
}) {
  const select = () => useFloorplanLocalStore.getState().selectLineExclusive(trade, id)
  const dir = new THREE.Vector3().subVectors(b, a)
  const len = dir.length()
  const quat = len > 1e-6 ? new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize()) : new THREE.Quaternion()
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)
  return (
    <group
      userData={{ info: 'Run', pick: { key: `line:${id}`, select } }}
      onClick={(e) => {
        // A tap, not the end of an orbit.
        if (e.delta > 8) return
        // Drawing or placing, the tap belongs to the pencil or the part.
        const st = useFloorplanLocalStore.getState()
        if (st.traceMode || st.placeObjectType) return
        e.stopPropagation()
        select()
      }}
    >
      {children}
      {len > 0.02 && (
        <mesh position={mid} quaternion={quat}>
          <cylinderGeometry args={[hitR, hitR, len, 6]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      )}
    </group>
  )
}

// Conductor colours for a multi-wire electrical run (NM/Romex): hot, neutral,
// ground — run together in one pass, the way they're actually pulled.
const ELEC_CONDUCTORS = ['#1f2937', '#e5e7eb', '#16a34a'] // black / white / green
// A plumbing supply run carries BOTH temperatures at once.
const SUPPLY_PAIR = ['#ef4444', '#2563eb'] // hot / cold

/**
 * A bundle of parallel conductors/pipes for ONE traced run — offset
 * perpendicular to the run (in the horizontal band plane) so a single trace
 * lays the whole set (3-wire cable, hot+cold supply) and you can see each one.
 */
function BundleRun({ a, b, colors, radius, stickM, coupling, glow = 0 }: {
  a: THREE.Vector3; b: THREE.Vector3; colors: string[]
  radius: number; stickM: number; coupling: boolean; glow?: number
}) {
  const dir = new THREE.Vector3().subVectors(b, a)
  const len = dir.length()
  if (len < 0.02) return null
  const perp = new THREE.Vector3().crossVectors(dir.clone().normalize(), UP)
  if (perp.lengthSq() < 1e-6) perp.set(1, 0, 0)
  perp.normalize()
  const spacing = radius * 2.6
  const n = colors.length
  return (
    <group>
      {colors.map((c, i) => {
        const off = (i - (n - 1) / 2) * spacing
        const oa = a.clone().addScaledVector(perp, off)
        const ob = b.clone().addScaledVector(perp, off)
        return <PipeRun key={i} a={oa} b={ob} color={c} radius={radius} stickM={stickM} coupling={coupling} glow={glow} />
      })}
    </group>
  )
}

const GALV = '#c9ced6'         // bare galvanised sheet metal
const HANGER_SPACING = 1.2     // strap hanger every ~4'

/**
 * An HVAC duct as shiny galvanised metal — a RECTANGULAR trunk (Supply/Return/
 * Exhaust) or a ROUND branch (Branch / Flex), hung from above on strap hangers.
 */
function DuctRun({ a, b, element, sizeM }: { a: THREE.Vector3; b: THREE.Vector3; element: string; sizeM: number }) {
  const dir = new THREE.Vector3().subVectors(b, a)
  const len = dir.length()
  if (len < 0.02) return null
  const ndir = dir.clone().normalize()
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)
  const round = element === 'Branch / Flex'
  const ductW = round ? sizeM : sizeM
  const ductH = round ? sizeM : sizeM * 0.7
  const perp = new THREE.Vector3().crossVectors(ndir, UP).normalize()
  const hangers = Math.max(1, Math.floor(len / HANGER_SPACING))
  return (
    <group>
      {round ? (
        <mesh position={mid} quaternion={new THREE.Quaternion().setFromUnitVectors(UP, ndir)} castShadow>
          <cylinderGeometry args={[sizeM / 2, sizeM / 2, len, 16]} />
          <meshStandardMaterial color={GALV} roughness={0.24} metalness={0.92} />
        </mesh>
      ) : (
        <mesh position={mid} quaternion={new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), ndir)} castShadow>
          <boxGeometry args={[ductW, ductH, len]} />
          <meshStandardMaterial color={GALV} roughness={0.24} metalness={0.92} />
        </mesh>
      )}
      {Array.from({ length: hangers }, (_, i) => {
        const p = new THREE.Vector3().lerpVectors(a, b, (i + 0.5) / hangers)
        const topY = p.y + ductH / 2
        return (
          <group key={i}>
            {[-1, 1].map((s) => (
              <mesh key={s} position={[p.x + perp.x * (ductW / 2) * s, topY + 0.12, p.z + perp.z * (ductW / 2) * s]}>
                <boxGeometry args={[0.012, 0.24, 0.012]} />
                <meshStandardMaterial color={GALV} roughness={0.3} metalness={0.9} />
              </mesh>
            ))}
            <mesh position={[p.x, p.y - ductH / 2 - 0.01, p.z]} quaternion={new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), perp)}>
              <boxGeometry args={[ductW + 0.06, 0.012, 0.025]} />
              <meshStandardMaterial color={GALV} roughness={0.3} metalness={0.9} />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}

interface Riser { px: number; py: number; lo: number; hi: number; color: string; inches: number }

/** A run's size in inches from its label ('3"', '1-1/2"', '3/4"'); 0 if none. */
function sizeInches(size: string | undefined): number {
  const m = /^\s*(\d+)?(?:[-\s]?(\d+)\/(\d+))?\s*"/.exec(size ?? '')
  if (!m) return 0
  return (m[1] ? +m[1] : 0) + (m[2] && m[3] ? +m[2] / +m[3] : 0)
}

/** Drawn pipe radius: a little over the real outside size so a 3" drain reads
 *  as clearly fatter than a 1-1/2" one, never thinner than the old 2 cm. */
function pipeRadiusM(size: string | undefined): number {
  return Math.max(0.02, sizeInches(size) * 0.0254 * 0.6)
}

/** Vertical connectors: where runs of different bands meet, and where an open
 *  end sits above the floor (a drop/stub). Keyed by shared pixel endpoint. */
function computeRisers(lines: TracedLine[], fallback: string, colorOf: (l: TracedLine) => string): Riser[] {
  const nodes = new Map<string, { px: number; py: number; ys: Set<number>; deg: number; fixed: boolean; color: string; inches: number }>()
  for (const l of lines) {
    const ends = [[l.x1, l.y1, endY(l, fallback, 1), l.h1M], [l.x2, l.y2, endY(l, fallback, 2), l.h2M]] as const
    for (const [px, py, y, h] of ends) {
      const key = `${Math.round(px)},${Math.round(py)}`
      let n = nodes.get(key)
      if (!n) { n = { px, py, ys: new Set(), deg: 0, fixed: false, color: colorOf(l), inches: 0 }; nodes.set(key, n) }
      n.ys.add(y); n.deg++
      n.inches = Math.max(n.inches, sizeInches(l.size))
      // The part at this end (a box, a fixture's drain, a register, the top of
      // a vent through the roof): the riser goes to it.
      if (h != null) { n.ys.add(h); n.fixed = true }
    }
  }
  const risers: Riser[] = []
  for (const n of nodes.values()) {
    const ys = [...n.ys]
    let lo = Math.min(...ys)
    let hi = Math.max(...ys)
    // An open end with nothing named at it comes to the floor: down from the
    // wall or ceiling, up from under it.
    if (n.deg === 1 && !n.fixed) {
      if (lo > FLOOR_Y + 0.02) lo = FLOOR_Y
      if (hi < FLOOR_Y - 0.02) hi = FLOOR_Y
    }
    if (hi - lo > 0.06) risers.push({ px: n.px, py: n.py, lo, hi, color: n.color, inches: n.inches })
  }
  return risers
}

/**
 * SEE THROUGH THE FLOOR while a trade is being worked, so the runs under it
 * show. Only the floor itself (the slab BuildingModel tags seeThroughFloor, and
 * the subfloor deck FloorJoistsLayer tags); walls and framing stay as they are. Put back the moment
 * the trade is put away.
 */
function SeeThroughFloor({ on }: { on: boolean }) {
  const scene = useThree((st) => st.scene)
  const tick = useRef(0)
  useFrame(() => {
    if (++tick.current % 20 !== 0) return
    scene.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      // Flagged on the mesh (BuildingModel's slab) or on a group above it (the
      // subfloor deck, whose sheets may be merged into one mesh).
      let flagged = false
      for (let a: THREE.Object3D | null = m, i = 0; a && i < 6 && !flagged; a = a.parent, i++) flagged = !!a.userData.seeThroughFloor
      if (!flagged) return
      for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[]) {
        if (mat.userData.floorBase === undefined) mat.userData.floorBase = { opacity: mat.opacity, transparent: mat.transparent }
        const want = on ? Math.min(0.3, mat.userData.floorBase.opacity) : mat.userData.floorBase.opacity
        if (mat.opacity !== want) {
          mat.opacity = want
          mat.transparent = on ? true : mat.userData.floorBase.transparent
          mat.depthWrite = !on
          mat.needsUpdate = true
        }
      }
    })
  })
  return null
}

export default function TradeLayersRenderer() {
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const plumbingLines = useAppStore((s) => s.plumbingLines)
  const electricalLines = useAppStore((s) => s.electricalLines)
  const hvacLines = useAppStore((s) => s.hvacLines)
  const visibleLayers = useAppStore((s) => s.visibleLayers)
  const activeTraceLayer = useFloorplanLocalStore((s) => s.activeTraceLayer)
  // The picked run glows, so you can see which one the rail is acting on.
  const pickedRun = useFloorplanLocalStore((s) => s.selectedLine?.id ?? null)
  const pipeStickLengthFt = useConfigStore((s) => s.pipeStickLengthFt)
  const stickM = pipeStickLengthFt * 0.3048

  const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
  const imageWidth = drawing?.rasterWidth ?? 1400
  const imageHeight = drawing?.rasterHeight ?? 900
  const [overlayW, overlayD] = overlay.scale
  const rotRad = THREE.MathUtils.degToRad(overlay.rotationDeg)

  const toWorld = useMemo(() => (px: number, py: number, y: number): THREE.Vector3 => {
    const localX = ((px / imageWidth) - 0.5) * overlayW
    const localZ = ((py / imageHeight) - 0.5) * overlayD
    const v = new THREE.Vector3(localX, 0, localZ).applyAxisAngle(UP, rotRad)
    return new THREE.Vector3(overlay.position[0] + v.x, y, overlay.position[1] + v.z)
  }, [imageWidth, imageHeight, overlayW, overlayD, rotRad, overlay.position])

  const plumbRisers = useMemo(() => computeRisers(plumbingLines, 'under-floor', plumbingColor), [plumbingLines])
  const elecRisers = useMemo(() => computeRisers(electricalLines, 'in-wall', electricalColor), [electricalLines])
  const hvacRisers = useMemo(() => computeRisers(hvacLines, 'ceiling', hvacColor), [hvacLines])

  const groupRef = useRef<THREE.Group>(null)
  useExplodeChildren(groupRef, 'mep')

  const showPlumb = visibleLayers.has('plumbing')
  const showElec = visibleLayers.has('electrical')
  const showHvac = visibleLayers.has('hvac')
  // The floor goes see-through while plumbing or HVAC (the trades under it) is
  // being worked and has runs to show.
  const underFloor = (activeTraceLayer === 'plumbing' && showPlumb && plumbingLines.length > 0)
    || (activeTraceLayer === 'hvac' && showHvac && hvacLines.length > 0)
  if (!drawing || (!showPlumb && !showElec && !showHvac)) return <SeeThroughFloor on={false} />
  if (plumbingLines.length === 0 && electricalLines.length === 0 && hvacLines.length === 0) return <SeeThroughFloor on={false} />

  const RiserMesh = ({ r, radius, glow = 0 }: { r: Riser; radius: number; glow?: number }) => {
    const c = toWorld(r.px, r.py, (r.lo + r.hi) / 2)
    return (
      <mesh position={c} castShadow>
        <cylinderGeometry args={[radius, radius, r.hi - r.lo, 10]} />
        <meshStandardMaterial color={r.color} roughness={0.5} metalness={0.15} emissive={r.color} emissiveIntensity={glow} />
      </mesh>
    )
  }

  return (
    <group name="trade-layers" ref={groupRef}>
      <SeeThroughFloor on={underFloor} />
      {showPlumb && plumbingLines.map((l) => {
        const a = toWorld(l.x1, l.y1, endY(l, 'under-floor', 1)), b = toWorld(l.x2, l.y2, endY(l, 'under-floor', 2))
        const glow = pickedRun === l.id ? 0.6 : 0
        return (
          <RunPick key={l.id} trade="plumbing" id={l.id} a={a} b={b} hitR={0.08}>
            {/* A supply run carries hot + cold together; drain/vent/etc. is one pipe. */}
            {l.elementType === 'Supply Line' ? (
              <BundleRun a={a} b={b} colors={SUPPLY_PAIR} radius={0.02} stickM={stickM} coupling glow={glow} />
            ) : (
              <PipeRun a={a} b={b} color={plumbingColor(l)} radius={pipeRadiusM(l.size)} stickM={stickM} coupling glow={glow} />
            )}
          </RunPick>
        )
      })}
      {showPlumb && plumbRisers.map((r, i) => <RiserMesh key={`pr-${i}`} r={r} radius={pipeRadiusM(`${r.inches}"`)} />)}
      {/* Electrical wires are exaggerated (thicker + a soft glow) so the runs
          stay readable while routing. A standard circuit pulls 3 conductors at
          once (hot/neutral/ground); low-voltage is a single run. */}
      {showElec && electricalLines.map((l) => {
        const a = toWorld(l.x1, l.y1, endY(l, 'in-wall', 1)), b = toWorld(l.x2, l.y2, endY(l, 'in-wall', 2))
        const picked = pickedRun === l.id
        return (
          <RunPick key={l.id} trade="electrical" id={l.id} a={a} b={b} hitR={0.07}>
            {l.elementType === 'Low Voltage' ? (
              <PipeRun a={a} b={b} color={electricalColor(l)} radius={0.013} stickM={stickM} coupling={false} glow={picked ? 0.9 : 0.45} />
            ) : (
              <BundleRun a={a} b={b} colors={ELEC_CONDUCTORS} radius={0.011} stickM={stickM} coupling={false} glow={picked ? 0.9 : 0.4} />
            )}
          </RunPick>
        )
      })}
      {showElec && elecRisers.map((r, i) => <RiserMesh key={`er-${i}`} r={r} radius={0.013} glow={0.45} />)}
      {/* HVAC ducts — shiny galvanised metal; rectangular trunks (Supply/Return/
          Exhaust) + round branches (Branch / Flex), hung from strap hangers. */}
      {showHvac && hvacLines.map((l) => {
        const a = toWorld(l.x1, l.y1, endY(l, 'ceiling', 1)), b = toWorld(l.x2, l.y2, endY(l, 'ceiling', 2))
        const sizeM = (parseFloat(l.size) || 6) * 0.0254
        return (
          <RunPick key={l.id} trade="hvac" id={l.id} a={a} b={b} hitR={Math.max(0.09, sizeM)}>
            <DuctRun a={a} b={b} element={l.elementType} sizeM={sizeM} />
          </RunPick>
        )
      })}
      {showHvac && hvacRisers.map((r, i) => <RiserMesh key={`hr-${i}`} r={r} radius={0.09} />)}
    </group>
  )
}
