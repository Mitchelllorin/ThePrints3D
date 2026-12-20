/**
 * ObjectModels — procedural 3D stand-ins for placed catalog items.
 *
 * Each model is built from cheap primitives (boxes/cylinders) in LOCAL space,
 * centred on the origin and sized to the item's W×H×D so it drops straight into
 * PlacedObjectsLayer where the parent group already handles position, mount
 * height, rotation, selection and explode. No external assets — everything is
 * generated on-device, which keeps the no-paid-dependency rule intact.
 *
 * Convention: the model spans [-w/2..w/2] × [-h/2..h/2] × [-d/2..d/2], so the
 * floor sits at y = -h/2 (matching the box stand-in it replaces). Anything with
 * no dedicated model falls back to a plain box, so new catalog entries still
 * render — just blockier — until they get a shape here.
 */
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { RoundedBox } from '@react-three/drei'
import { concreteFlightProfile, solveStair, stairShapeFromSubtype, STAIR_LANDING_M, type StairMaterial, type StairShape } from '../../services/stairs'
import ElevatorShaftModel, { type ElevatorShow } from './ElevatorShaftModel'
import { frontEntryParts, type EntryPartKind } from '../../services/frontEntry'

/** Cast concrete, then the porch's framing lumber and its shingled roof. */
const ENTRY_COLOUR: Record<EntryPartKind, string> = {
  landing: '#b9b6ae', step: '#aeaba3', post: '#c9a47a', beam: '#c19a6b', ledger: '#c19a6b', rafter: '#cfae84', roof: '#5b5f66',
}
import { canopyParts, type CanopyPart } from '../../services/describe/mainEntry'
import { rampProfile } from '../../services/rampCode'

/** A main entrance's canopy and walk: cast concrete, painted steel, a dark roof. */
const CANOPY_COLOUR: Record<CanopyPart['kind'], string> = {
  landing: '#b9b6ae', walk: '#aeaba3', post: '#374151', canopy: '#4b5563', fascia: '#6b7280',
}

interface ModelProps {
  type: string
  w: number
  h: number
  d: number
  color: string
  /** Sub-type — e.g. stair shape: 'Straight' | 'L-shaped' | 'U-shaped' | 'Switchback'. */
  subtype?: string
  /** Stair configurator settings; unset falls back to the code minimums. */
  stair?: { material?: StairMaterial; treadM?: number; widthM?: number; targetRiserM?: number; landingM?: number | null }
  /** An elevator: its storey, its place in the stack and which of its layers show. */
  elevator?: { storeyM: number; bottom: boolean; top: boolean; furred?: boolean; show: ElevatorShow }
  /** Floor to floor: what a riser that runs through every level is drawn at. */
  storeyM?: number
}

/** Lighten (amt>0) or darken (amt<0) a colour via HSL lightness. */
function shade(hex: string, amt: number): THREE.Color {
  const c = new THREE.Color(hex)
  const hsl = { h: 0, s: 0, l: 0 }
  c.getHSL(hsl)
  c.setHSL(hsl.h, hsl.s, THREE.MathUtils.clamp(hsl.l + amt, 0, 1))
  return c
}

interface PartProps {
  args: [number, number, number]
  pos?: [number, number, number]
  color: THREE.Color | string
  rough?: number
  metal?: number
}

function Box({ args, pos = [0, 0, 0], color, rough = 0.7, metal = 0.05 }: PartProps) {
  // Bevel every part's edges so models read as objects, not hard blocks. The
  // radius scales with the smallest dimension and is capped + clamped below half
  // the thinnest side so thin parts (faceplates, slats) don't pinch or error.
  const min = Math.min(args[0], args[1], args[2])
  const radius = Math.max(0.0005, Math.min(min * 0.15, 0.04, min * 0.49))
  return (
    <RoundedBox args={args} radius={radius} smoothness={3} position={pos} castShadow receiveShadow>
      <meshStandardMaterial color={color} roughness={rough} metalness={metal} />
    </RoundedBox>
  )
}

const STAIR_CONCRETE = '#a9aaa6'
/** Painted steel stair: pan treads and channel stringers. */
const STAIR_STEEL = '#7f868c'

/** A cast flight: the stepped side (services/stairs) run across its width. */
function ConcreteFlight({ profile, width, pos, yaw }: { profile: Array<[number, number]>; width: number; pos: [number, number, number]; yaw: number }) {
  const key = JSON.stringify(profile)
  const geo = useMemo(() => {
    const pts = (JSON.parse(key) as Array<[number, number]>).map(([x, y]) => new THREE.Vector2(x, y))
    return new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: width, bevelEnabled: false })
  }, [key, width])
  useEffect(() => () => geo.dispose(), [geo])
  return (
    <mesh geometry={geo} position={pos} rotation={[0, yaw, 0]} castShadow receiveShadow>
      <meshStandardMaterial color={STAIR_CONCRETE} roughness={0.92} metalness={0} />
    </mesh>
  )
}

function Cyl({
  r, height, pos = [0, 0, 0], color, rough = 0.5, metal = 0.05, segments = 20,
}: {
  r: number; height: number; pos?: [number, number, number]
  color: THREE.Color | string; rough?: number; metal?: number; segments?: number
}) {
  return (
    <mesh position={pos} castShadow receiveShadow>
      <cylinderGeometry args={[r, r, height, segments]} />
      <meshStandardMaterial color={color} roughness={rough} metalness={metal} />
    </mesh>
  )
}

/**
 * Pick a procedural model for the item type. Types without a dedicated shape
 * fall back to a plain beveled box sized to the item, so every catalog entry
 * renders (just blockier) until it gets a model.
 */
export default function ObjectModel({ type, w, h, d, color, subtype, stair, elevator, storeyM }: ModelProps) {
  const floor = -h / 2
  const body = color
  const light = shade(color, 0.12)
  const dark = shade(color, -0.12)

  switch (type) {
    case 'sofa': {
      const seatH = h * 0.45
      const armW = w * 0.1
      const backD = d * 0.22
      return (
        <>
          <Box args={[w, seatH, d]} pos={[0, floor + seatH / 2, 0]} color={body} />
          <Box args={[w, h - seatH, backD]} pos={[0, floor + seatH + (h - seatH) / 2, -d / 2 + backD / 2]} color={dark} />
          <Box args={[w - 2 * armW, h * 0.14, d - backD]} pos={[0, floor + seatH + h * 0.05, backD / 2]} color={light} />
          <Box args={[armW, h * 0.6, d]} pos={[-w / 2 + armW / 2, floor + h * 0.3, 0]} color={body} />
          <Box args={[armW, h * 0.6, d]} pos={[w / 2 - armW / 2, floor + h * 0.3, 0]} color={body} />
        </>
      )
    }
    case 'chair': {
      const seatH = h * 0.5
      const legR = Math.min(w, d) * 0.04
      const lx = w / 2 - legR * 2
      const lz = d / 2 - legR * 2
      return (
        <>
          <Box args={[w, h * 0.08, d]} pos={[0, floor + seatH, 0]} color={body} />
          <Box args={[w, h * 0.45, d * 0.1]} pos={[0, floor + seatH + h * 0.22, -d / 2 + d * 0.05]} color={body} />
          {[[-lx, -lz], [lx, -lz], [-lx, lz], [lx, lz]].map(([x, z], i) => (
            <Cyl key={i} r={legR} height={seatH} pos={[x, floor + seatH / 2, z]} color={dark} />
          ))}
        </>
      )
    }
    case 'bed-double':
    case 'bed-single': {
      const headH = h * 1.6
      return (
        <>
          <Box args={[w, h * 0.55, d]} pos={[0, floor + h * 0.275, 0]} color={dark} />
          <Box args={[w * 0.96, h * 0.4, d * 0.96]} pos={[0, floor + h * 0.6, d * 0.02]} color={light} />
          <Box args={[w, headH * 0.5, d * 0.06]} pos={[0, floor + headH * 0.25, -d / 2 + d * 0.03]} color={body} />
          {/* pillow(s) */}
          <Box args={[w * 0.4, h * 0.18, d * 0.18]} pos={[w * (type === 'bed-double' ? -0.22 : 0), floor + h * 0.72, -d * 0.34]} color={shade(color, 0.25)} />
          {type === 'bed-double' && (
            <Box args={[w * 0.4, h * 0.18, d * 0.18]} pos={[w * 0.22, floor + h * 0.72, -d * 0.34]} color={shade(color, 0.25)} />
          )}
        </>
      )
    }
    case 'desk':
    case 'dining-table': {
      const topH = h * 0.06
      const legW = Math.min(w, d) * 0.06
      const lx = w / 2 - legW
      const lz = d / 2 - legW
      return (
        <>
          <Box args={[w, topH, d]} pos={[0, floor + h - topH / 2, 0]} color={light} />
          {[[-lx, -lz], [lx, -lz], [-lx, lz], [lx, lz]].map(([x, z], i) => (
            <Box key={i} args={[legW, h - topH, legW]} pos={[x, floor + (h - topH) / 2, z]} color={dark} />
          ))}
          {type === 'desk' && (
            <Box args={[w * 0.9, h * 0.3, d * 0.1]} pos={[0, floor + h * 0.55, -d / 2 + d * 0.06]} color={body} />
          )}
        </>
      )
    }
    case 'base-cabinet': {
      // Carcass, a toe kick set back off the front face, and the door reveal.
      // The countertop is a separate item — you buy the box and the top.
      const kick = Math.min(0.1, h * 0.12)
      const body = h - kick
      return (
        <>
          <Box args={[w, body, d]} pos={[0, floor + kick + body / 2, 0]} color={color} />
          <Box args={[w, kick, d * 0.8]} pos={[0, floor + kick / 2, -d * 0.1]} color={shade(color, -0.35)} />
          <Box args={[0.006, body - 0.06, 0.012]} pos={[0, floor + kick + body / 2, d / 2 + 0.006]} color={shade(color, -0.3)} />
          {/* a pull, where a hand actually goes */}
          <Box args={[Math.min(0.14, w * 0.3), 0.012, 0.02]} pos={[0, floor + kick + body - 0.09, d / 2 + 0.02]} color={shade(color, -0.55)} metal={0.4} />
        </>
      )
    }
    case 'upper-cabinet': {
      // Two doors lapping at a reveal down the middle, which is what makes it
      // read as a wall cabinet instead of a box hanging on the wall.
      const face = 0.018
      return (
        <>
          <Box args={[w, h, d]} pos={[0, floor + h / 2, 0]} color={color} />
          <Box args={[w / 2 - 0.008, h - 0.03, face]} pos={[-w / 4 - 0.004, floor + h / 2, d / 2 + face / 2]} color={shade(color, 0.06)} />
          <Box args={[w / 2 - 0.008, h - 0.03, face]} pos={[w / 4 + 0.004, floor + h / 2, d / 2 + face / 2]} color={shade(color, 0.06)} />
        </>
      )
    }
    case 'tall-cabinet': {
      const face = 0.018
      return (
        <>
          <Box args={[w, h, d]} pos={[0, floor + h / 2, 0]} color={color} />
          <Box args={[w - 0.04, h - 0.04, face]} pos={[0, floor + h / 2, d / 2 + face / 2]} color={shade(color, 0.06)} />
        </>
      )
    }
    case 'kitchen-counter': {
      const topH = h * 0.08
      return (
        <>
          <Box args={[w, h - topH, d]} pos={[0, floor + (h - topH) / 2, 0]} color={body} />
          <Box args={[w + 0.02, topH, d + 0.02]} pos={[0, floor + h - topH / 2, 0]} color={shade(color, -0.2)} rough={0.35} />
        </>
      )
    }
    case 'toilet': {
      return (
        <>
          {/* tank */}
          <Box args={[w, h * 0.45, d * 0.28]} pos={[0, floor + h * 0.55, -d / 2 + d * 0.14]} color={body} />
          {/* bowl */}
          <Cyl r={w * 0.46} height={h * 0.4} pos={[0, floor + h * 0.32, d * 0.12]} color={light} segments={24} />
          {/* base */}
          <Box args={[w * 0.55, h * 0.22, d * 0.3]} pos={[0, floor + h * 0.11, d * 0.05]} color={body} />
        </>
      )
    }
    case 'bathtub': {
      return (
        <>
          <Box args={[w, h, d]} pos={[0, floor + h / 2, 0]} color={body} rough={0.3} />
          {/* recessed basin (a darker inset sitting just below the rim) */}
          <Box args={[w - 0.18, h * 0.7, d - 0.18]} pos={[0, floor + h * 0.62, 0]} color={shade(color, -0.18)} rough={0.25} />
        </>
      )
    }
    case 'ceiling-light':
    case 'recessed-light': {
      return <Cyl r={w * 0.5} height={h} color={shade(color, 0.3)} rough={0.3} metal={0.1} segments={24} />
    }
    case 'exhaust-fan': {
      return (
        <>
          <Box args={[w, h * 0.5, d]} pos={[0, floor + h * 0.25, 0]} color={body} />
          <Cyl r={w * 0.3} height={h * 0.5} pos={[0, floor + h * 0.7, 0]} color={dark} segments={16} />
        </>
      )
    }
    case 'stairs': {
      // Geometry comes from the SOLVER, not from fractions of the bounding box.
      // It used to assume a 0.18 m riser and split flights by eye (d * 0.6,
      // w * 0.46), so the risers did not divide the storey and the treads were
      // whatever was left over. Now the rise is the object's height, the solver
      // returns equal legal risers, and the treads are laid at their real going.
      const shape: StairShape = stairShapeFromSubtype(subtype)
      const sol = solveStair({
        totalRiseM: h,
        shape,
        treadM: stair?.treadM,
        widthM: stair?.widthM ?? w,
        targetRiserM: stair?.targetRiserM,
        landingM: stair?.landingM,
      })
      const riser = sol.riserM
      const tread = sol.treadM
      const TT = Math.max(0.04, h * 0.02)   // tread thickness
      type Step = { x: number; y: number; z: number; tw: number; td: number; c: THREE.Color | string }
      const steps: Step[] = []
      const landings: Step[] = []
      const sw = sol.widthM
      const [n1, n2 = 0] = sol.flightRisers
      const landLen = sol.landingsM[0] ?? 0

      // CENTRE THE STAIR ON ITS OWN RUN, not on the catalog box.
      //
      // The treads were laid from -d/2, where d is the CATALOG depth (3.6 m) —
      // but their real extent is the solved run, which for a typical storey is
      // about 4 m. So the stair overshot its own footprint and sat off-centre
      // from the point you dropped it: you let go in one place and it drew itself
      // a couple of hundred mil further on. The catalog box is a rough size for a
      // tray icon; the solve is the truth, so measure from the solve.
      //
      // A flight of n risers gets n-1 treads: the top riser lands you on the
      // floor (or the landing) above, and there is no tread up there.
      const treads1 = Math.max(0, n1 - 1)
      const treads2 = Math.max(0, n2 - 1)
      // How far the whole assembly reaches along Z, per shape.
      const extentZ = shape === 'straight'
        ? Math.max(0, sol.riserCount - 1) * tread
        : shape === 'l-shaped'
          ? treads1 * tread + landLen
          : Math.max(treads1, treads2) * tread + landLen
      const z0 = -extentZ / 2   // near end of the run, centred on the object

      if (stair?.material === 'concrete') {
        // CAST: solid flights on a sloped underside and slab landings, not
        // boards. The same solve as the wood stair, so it stands in the same
        // place. A profile runs along +X and is turned to run where it climbs.
        const up = concreteFlightProfile(n1, riser, tread)
        const on = concreteFlightProfile(n2, riser, tread, STAIR_LANDING_M)
        const landY = floor + n1 * riser
        const zl = z0 + treads1 * tread
        const slab = (args: [number, number, number], x: number) => (
          <mesh position={[x, landY - STAIR_LANDING_M / 2, zl + landLen / 2]} castShadow receiveShadow>
            <boxGeometry args={args} />
            <meshStandardMaterial color={STAIR_CONCRETE} roughness={0.92} metalness={0} />
          </mesh>
        )
        const toZ = -Math.PI / 2, backZ = Math.PI / 2
        if (shape === 'straight') return <ConcreteFlight profile={up} width={sw} pos={[sw / 2, floor, z0]} yaw={toZ} />
        if (shape === 'l-shaped') {
          return (
            <>
              <ConcreteFlight profile={up} width={sw} pos={[sw / 2, floor, z0]} yaw={toZ} />
              {slab([sw, STAIR_LANDING_M, landLen], 0)}
              <ConcreteFlight profile={on} width={sw} pos={[sw / 2, landY, zl + landLen / 2 - sw / 2]} yaw={0} />
            </>
          )
        }
        const lane = sw / 2 + 0.02
        return (
          <>
            <ConcreteFlight profile={up} width={sw} pos={[-lane + sw / 2, floor, z0]} yaw={toZ} />
            {slab([sw * 2 + 0.04, STAIR_LANDING_M, landLen], 0)}
            <ConcreteFlight profile={on} width={sw} pos={[lane - sw / 2, landY, zl]} yaw={backZ} />
          </>
        )
      }

      if (shape === 'l-shaped') {
        // Up +Z, landing at the corner, second flight turning along +X.
        for (let i = 0; i < treads1; i++) {
          steps.push({ x: 0, y: floor + (i + 1) * riser, z: z0 + (i + 0.5) * tread, tw: sw, td: tread * 0.95, c: i % 2 ? light : body })
        }
        const landY = floor + n1 * riser
        const landZ = z0 + treads1 * tread + landLen / 2
        landings.push({ x: 0, y: landY, z: landZ, tw: sw, td: landLen, c: dark })
        for (let i = 0; i < treads2; i++) {
          steps.push({ x: sw / 2 + (i + 0.5) * tread, y: landY + (i + 1) * riser, z: landZ, tw: tread * 0.95, td: sw, c: i % 2 ? light : body })
        }
      } else if (shape === 'u-shaped' || shape === 'switchback') {
        // Two flights side by side running opposite ways, landing at the far end.
        const lane = sw / 2 + 0.02
        for (let i = 0; i < treads1; i++) {
          steps.push({ x: -lane, y: floor + (i + 1) * riser, z: z0 + (i + 0.5) * tread, tw: sw, td: tread * 0.95, c: i % 2 ? light : body })
        }
        const landY = floor + n1 * riser
        const landZ = z0 + treads1 * tread + landLen / 2
        landings.push({ x: 0, y: landY, z: landZ, tw: sw * 2 + 0.04, td: landLen, c: dark })
        for (let i = 0; i < treads2; i++) {
          steps.push({ x: lane, y: landY + (i + 1) * riser, z: landZ - landLen / 2 - (i + 0.5) * tread, tw: sw, td: tread * 0.95, c: i % 2 ? light : body })
        }
      } else {
        for (let i = 0; i < Math.max(0, sol.riserCount - 1); i++) {
          steps.push({ x: 0, y: floor + (i + 1) * riser, z: z0 + (i + 0.5) * tread, tw: sw, td: tread * 0.95, c: i % 2 ? light : body })
        }
      }
      if (stair?.material === 'steel') {
        // STEEL: pan treads between a channel stringer each side of a flight.
        const flights = [steps.slice(0, shape === 'straight' ? steps.length : treads1), shape === 'straight' ? [] : steps.slice(treads1)]
        return (
          <>
            {[...steps, ...landings].map((s, i) => <Box key={i} args={[s.tw, TT, s.td]} pos={[s.x, s.y, s.z]} color={STAIR_STEEL} rough={0.6} metal={0.3} />)}
            {flights.filter((f) => f.length > 1).flatMap((f, k) => {
              const a = f[0], b = f[f.length - 1]
              const alongX = Math.abs(b.x - a.x) > Math.abs(b.z - a.z)
              const run = alongX ? b.x - a.x : b.z - a.z, rise = b.y - a.y
              // A tread longer than first to last, so it reaches the floor and the landing.
              const len = Math.hypot(run, rise) * (f.length / (f.length - 1))
              const off = (alongX ? a.td : a.tw) / 2 - 0.02
              return [-off, off].map((o) => (
                <mesh key={`s${k}${o}`} castShadow receiveShadow
                  position={[(a.x + b.x) / 2 + (alongX ? 0 : o), (a.y + b.y) / 2, (a.z + b.z) / 2 + (alongX ? o : 0)]}
                  rotation={alongX ? [0, 0, Math.atan2(rise, run)] : [-Math.atan2(rise, run), 0, 0]}>
                  <boxGeometry args={alongX ? [len, 0.254, 0.04] : [0.04, 0.254, len]} />
                  <meshStandardMaterial color={shade(STAIR_STEEL, -0.12)} roughness={0.6} metalness={0.3} />
                </mesh>
              ))
            })}
          </>
        )
      }
      return (
        <>
          {steps.map((s, i) => <Box key={i} args={[s.tw, TT, s.td]} pos={[s.x, s.y, s.z]} color={s.c} />)}
          {landings.map((s, i) => <Box key={`l${i}`} args={[s.tw, TT, s.td]} pos={[s.x, s.y, s.z]} color={s.c} />)}
        </>
      )
    }
    case 'elevator': {
      // The hoistway as it is built: grouted block, rebar, steel angles and
      // rails, the landing door; the pit and car at the bottom landing, the
      // cap and machine at the top (services/elevatorShaft).
      return (
        <ElevatorShaftModel w={w} d={d} floorY={floor} storeyM={elevator?.storeyM ?? h}
          bottom={elevator?.bottom ?? true} top={elevator?.top ?? true} furred={elevator?.furred ?? false}
          show={elevator?.show ?? { walls: true, steel: true, car: true }} />
      )
    }
    case 'bulkhead': {
      // A framed drop round a duct run or over the uppers: 2x2 ladder framing
      // hung off the joists, boarded on the sides and bottom.
      const bt = 0.0159
      const board = shade('#f3f4f6', 0)
      const stick = shade('#c9a56c', 0)
      const n = Math.max(1, Math.round(w / 0.406))
      return (
        <>
          <Box args={[w, bt, d]} pos={[0, -h / 2 + bt / 2, 0]} color={board} rough={0.9} />
          <Box args={[w, h - bt, bt]} pos={[0, bt / 2, d / 2 - bt / 2]} color={board} rough={0.9} />
          {Array.from({ length: n + 1 }, (_, i) => (
            <Box key={i} args={[0.038, h - bt, 0.038]} pos={[-w / 2 + 0.02 + (i * (w - 0.04)) / n, bt / 2, d / 2 - bt - 0.02]} color={stick} />
          ))}
          <Box args={[w, 0.038, 0.038]} pos={[0, -h / 2 + bt + 0.02, d / 2 - bt - 0.02]} color={stick} />
          <Box args={[w, 0.038, 0.038]} pos={[0, -h / 2 + bt + 0.02, -d / 2 + 0.02]} color={stick} />
        </>
      )
    }
    case 'sprinkler-head': {
      // A residential pendent: the escutcheon on the ceiling, the frame and
      // the red glass bulb hanging below it, the deflector at the bottom.
      return (
        <>
          <Cyl r={w / 2} height={h * 0.12} pos={[0, h / 2 - h * 0.06, 0]} color="#f8fafc" metal={0.4} />
          <Cyl r={w * 0.12} height={h * 0.5} pos={[0, h * 0.1, 0]} color="#cbd5e1" metal={0.7} />
          <Cyl r={w * 0.07} height={h * 0.3} pos={[0, -h * 0.12, 0]} color="#dc2626" rough={0.1} />
          <Cyl r={w * 0.32} height={h * 0.06} pos={[0, -h / 2 + h * 0.03, 0]} color="#cbd5e1" metal={0.7} />
        </>
      )
    }
    case 'armchair': {
      const seatH = h * 0.45, armW = w * 0.16, backD = d * 0.22
      return (
        <>
          <Box args={[w, seatH, d]} pos={[0, floor + seatH / 2, 0]} color={body} />
          <Box args={[w, h - seatH, backD]} pos={[0, floor + seatH + (h - seatH) / 2, -d / 2 + backD / 2]} color={dark} />
          <Box args={[w - 2 * armW, h * 0.14, d - backD]} pos={[0, floor + seatH + h * 0.04, backD / 2]} color={light} />
          <Box args={[armW, h * 0.55, d]} pos={[-w / 2 + armW / 2, floor + h * 0.28, 0]} color={body} />
          <Box args={[armW, h * 0.55, d]} pos={[w / 2 - armW / 2, floor + h * 0.28, 0]} color={body} />
        </>
      )
    }
    case 'coffee-table': {
      const topH = h * 0.12, legR = Math.min(w, d) * 0.04
      const lx = w / 2 - legR * 2, lz = d / 2 - legR * 2
      return (
        <>
          <Box args={[w, topH, d]} pos={[0, floor + h - topH / 2, 0]} color={body} />
          {[[-lx, -lz], [lx, -lz], [-lx, lz], [lx, lz]].map(([x, z], i) => (
            <Cyl key={i} r={legR} height={h - topH} pos={[x, floor + (h - topH) / 2, z]} color={dark} />
          ))}
        </>
      )
    }
    case 'tv': {
      return (
        <>
          <Box args={[w, h * 0.82, d * 0.5]} pos={[0, floor + h * 0.56, 0]} color="#0b0f17" rough={0.35} />
          <Box args={[w * 0.94, h * 0.72, d * 0.2]} pos={[0, floor + h * 0.56, d * 0.3]} color="#1e293b" rough={0.2} metal={0.2} />
          <Box args={[w * 0.08, h * 0.16, d * 0.5]} pos={[0, floor + h * 0.1, 0]} color={dark} />
          <Box args={[w * 0.42, h * 0.04, d]} pos={[0, floor + h * 0.02, 0]} color={dark} />
        </>
      )
    }
    case 'bookshelf': {
      const t = Math.min(w, d) * 0.07, shelves = 4
      return (
        <>
          <Box args={[t, h, d]} pos={[-w / 2 + t / 2, 0, 0]} color={body} />
          <Box args={[t, h, d]} pos={[w / 2 - t / 2, 0, 0]} color={body} />
          <Box args={[w, h, t]} pos={[0, 0, -d / 2 + t / 2]} color={dark} />
          {Array.from({ length: shelves + 1 }).map((_, i) => (
            <Box key={i} args={[w - 2 * t, t, d - t]} pos={[0, floor + (i * (h - t)) / shelves + t / 2, t / 2]} color={light} />
          ))}
        </>
      )
    }
    case 'dresser':
    case 'nightstand': {
      const rows = type === 'dresser' ? 3 : 2
      return (
        <>
          <Box args={[w, h, d]} pos={[0, 0, 0]} color={body} />
          {Array.from({ length: rows }).map((_, i) => {
            const dy = floor + h * ((i + 0.5) / rows)
            return (
              <group key={i}>
                <Box args={[w * 0.88, (h / rows) * 0.78, d * 0.08]} pos={[0, dy, d / 2]} color={light} />
                <Box args={[w * 0.14, h * 0.025, d * 0.1]} pos={[0, dy, d / 2 + d * 0.05]} color={dark} />
              </group>
            )
          })}
        </>
      )
    }
    case 'wardrobe': {
      const t = w * 0.02
      return (
        <>
          <Box args={[w, h, d]} pos={[0, 0, 0]} color={body} />
          <Box args={[w / 2 - t, h * 0.94, d * 0.1]} pos={[-w / 4, 0, d / 2]} color={light} />
          <Box args={[w / 2 - t, h * 0.94, d * 0.1]} pos={[w / 4, 0, d / 2]} color={light} />
          <Box args={[w * 0.03, h * 0.18, d * 0.12]} pos={[-t * 1.5, 0, d / 2 + d * 0.05]} color={dark} />
          <Box args={[w * 0.03, h * 0.18, d * 0.12]} pos={[t * 1.5, 0, d / 2 + d * 0.05]} color={dark} />
        </>
      )
    }
    case 'refrigerator': {
      const gap = h * 0.01
      return (
        <>
          <Box args={[w, h, d]} pos={[0, 0, 0]} color={body} rough={0.35} metal={0.2} />
          <Box args={[w * 0.94, h * 0.62 - gap, d * 0.08]} pos={[0, floor + h * 0.68, d / 2]} color={light} rough={0.3} metal={0.3} />
          <Box args={[w * 0.94, h * 0.32 - gap, d * 0.08]} pos={[0, floor + h * 0.18, d / 2]} color={light} rough={0.3} metal={0.3} />
          <Box args={[w * 0.04, h * 0.4, d * 0.06]} pos={[w * 0.4, floor + h * 0.68, d / 2 + d * 0.05]} color={dark} metal={0.6} />
          <Box args={[w * 0.04, h * 0.22, d * 0.06]} pos={[w * 0.4, floor + h * 0.18, d / 2 + d * 0.05]} color={dark} metal={0.6} />
        </>
      )
    }
    case 'stove': {
      const topH = h * 0.06, br = Math.min(w, d) * 0.16
      return (
        <>
          <Box args={[w, h * 0.86, d]} pos={[0, floor + h * 0.43, 0]} color={body} rough={0.4} metal={0.3} />
          <Box args={[w, topH, d]} pos={[0, floor + h * 0.86 + topH / 2, 0]} color="#1f2937" rough={0.3} />
          {[[-w * 0.22, -d * 0.18], [w * 0.22, -d * 0.18], [-w * 0.22, d * 0.18], [w * 0.22, d * 0.18]].map(([x, z], i) => (
            <Cyl key={i} r={br} height={topH * 0.6} pos={[x, floor + h * 0.86 + topH, z]} color="#111827" />
          ))}
          <Box args={[w * 0.86, h * 0.5, d * 0.06]} pos={[0, floor + h * 0.34, d / 2]} color="#0b0f17" rough={0.2} />
          <Box args={[w * 0.5, h * 0.04, d * 0.06]} pos={[0, floor + h * 0.62, d / 2 + d * 0.04]} color={dark} metal={0.6} />
        </>
      )
    }
    case 'range-hood': {
      return (
        <>
          <Box args={[w, h * 0.5, d]} pos={[0, floor + h * 0.25, 0]} color={body} rough={0.4} metal={0.4} />
          <Box args={[w * 0.3, h * 0.5, d * 0.4]} pos={[0, floor + h * 0.75, -d * 0.1]} color={light} metal={0.4} />
        </>
      )
    }
    case 'dishwasher':
    case 'washer':
    case 'dryer': {
      const porthole = type !== 'dishwasher'
      return (
        <>
          <Box args={[w, h, d]} pos={[0, 0, 0]} color={body} rough={0.4} metal={0.2} />
          <Box args={[w * 0.9, h * 0.78, d * 0.06]} pos={[0, floor + h * 0.44, d / 2]} color={light} rough={0.3} metal={0.3} />
          {porthole && <Box args={[w * 0.5, w * 0.5, d * 0.12]} pos={[0, floor + h * 0.42, d / 2 + d * 0.03]} color="#1e293b" rough={0.1} />}
          <Box args={[w * 0.86, h * 0.1, d * 0.08]} pos={[0, floor + h * 0.93, d / 2]} color={dark} />
        </>
      )
    }
    case 'front-entry': {
      // The landing level with the floor, steps to grade, and on a porch the
      // posts, beam, ledger, rafters and roof (services/frontEntry). Drawn from
      // the floor down as well as up: the steps go below it, to grade.
      const roofed = subtype !== 'Stoop'
      return (
        <group position={[0, floor, 0]}>
          {frontEntryParts(w, d, roofed).map((p, i) => (
            <group key={i} position={p.pos} rotation={[p.rotX ?? 0, 0, 0]}>
              <Box args={p.size} color={ENTRY_COLOUR[p.kind]} rough={p.kind === 'landing' || p.kind === 'step' ? 0.95 : 0.8} />
            </group>
          ))}
        </group>
      )
    }
    case 'parkade-ramp': {
      // A cast slab sloping up from its low end (+Z) to its high end (-Z), a
      // curb along each side. Rise h over run d, in the pieces of its profile:
      // 10% over the first 6.1 m down from the top, then the rest (rampCode).
      const t = 0.2, curbW = 0.2, curbH = 0.3
      const prof = rampProfile(d, h)
      return (
        <>
          {prof.slice(1).map((q, i) => {
            const a = prof[i]
            const run = q.alongM - a.alongM, drop = q.dropM - a.dropM
            const len = Math.hypot(run, drop)
            // Measured from the top, at -Z, down toward +Z.
            const z = -d / 2 + (a.alongM + q.alongM) / 2
            const y = floor + h - (a.dropM + q.dropM) / 2
            return (
              <group key={i} position={[0, y, z]} rotation={[Math.atan2(drop, run), 0, 0]}>
                <Box args={[w, t, len]} pos={[0, -t / 2, 0]} color={body} rough={0.9} />
                <Box args={[curbW, curbH, len]} pos={[-w / 2 + curbW / 2, curbH / 2, 0]} color={dark} rough={0.9} />
                <Box args={[curbW, curbH, len]} pos={[w / 2 - curbW / 2, curbH / 2, 0]} color={dark} rough={0.9} />
              </group>
            )
          })}
        </>
      )
    }
    case 'stacked-washer-dryer': {
      // Washer below, dryer on top, each with its door; a control strip on each.
      const half = h / 2
      const unit = (y0: number, round: boolean, key: string) => (
        <group key={key}>
          <Box args={[w, half * 0.98, d]} pos={[0, y0 + half * 0.49, 0]} color={body} rough={0.4} metal={0.2} />
          <Box args={[w * 0.9, half * 0.74, d * 0.06]} pos={[0, y0 + half * 0.42, d / 2]} color={light} rough={0.3} metal={0.3} />
          {round
            ? <Box args={[w * 0.5, w * 0.5, d * 0.12]} pos={[0, y0 + half * 0.42, d / 2 + d * 0.03]} color="#1e293b" rough={0.1} />
            : <Box args={[w * 0.6, half * 0.36, d * 0.1]} pos={[0, y0 + half * 0.42, d / 2 + d * 0.03]} color="#334155" rough={0.3} />}
          <Box args={[w * 0.86, half * 0.1, d * 0.08]} pos={[0, y0 + half * 0.9, d / 2]} color={dark} />
        </group>
      )
      return (
        <>
          {unit(floor, true, 'washer')}
          {unit(floor + half, false, 'dryer')}
        </>
      )
    }
    case 'kitchen-sink': {
      return (
        <>
          <Box args={[w, h * 0.5, d]} pos={[0, floor + h * 0.75, 0]} color={body} rough={0.3} metal={0.4} />
          <Box args={[w * 0.42, h * 0.5, d * 0.7]} pos={[-w * 0.22, floor + h * 0.55, 0]} color="#475569" />
          <Box args={[w * 0.42, h * 0.5, d * 0.7]} pos={[w * 0.22, floor + h * 0.55, 0]} color="#475569" />
          <Cyl r={w * 0.02} height={h * 1.2} pos={[0, floor + h * 1.2, -d * 0.32]} color="#cbd5e1" metal={0.7} rough={0.2} />
        </>
      )
    }
    case 'bathroom-sink': {
      return (
        <>
          <Box args={[w, h * 0.8, d]} pos={[0, floor + h * 0.4, 0]} color={body} />
          <Box args={[w, h * 0.08, d]} pos={[0, floor + h * 0.84, 0]} color={light} rough={0.3} />
          <Box args={[w * 0.5, h * 0.12, d * 0.55]} pos={[0, floor + h * 0.86, d * 0.05]} color="#f1f5f9" rough={0.2} />
          <Cyl r={w * 0.025} height={h * 0.22} pos={[0, floor + h * 1.0, -d * 0.28]} color="#cbd5e1" metal={0.7} rough={0.2} />
        </>
      )
    }
    case 'shower': {
      const t = 0.02, glass = '#bae6fd'
      return (
        <>
          <Box args={[w, h * 0.05, d]} pos={[0, floor + h * 0.025, 0]} color="#e2e8f0" />
          <mesh position={[0, floor + h * 0.5, d / 2 - t / 2]} castShadow>
            <boxGeometry args={[w, h * 0.95, t]} />
            <meshStandardMaterial color={glass} transparent opacity={0.22} roughness={0.05} metalness={0.1} />
          </mesh>
          <mesh position={[-w / 2 + t / 2, floor + h * 0.5, 0]}>
            <boxGeometry args={[t, h * 0.95, d]} />
            <meshStandardMaterial color={glass} transparent opacity={0.22} roughness={0.05} />
          </mesh>
          <mesh position={[w / 2 - t / 2, floor + h * 0.5, 0]}>
            <boxGeometry args={[t, h * 0.95, d]} />
            <meshStandardMaterial color={glass} transparent opacity={0.22} roughness={0.05} />
          </mesh>
          <Cyl r={w * 0.06} height={h * 0.02} pos={[0, floor + h * 0.92, -d * 0.3]} color="#cbd5e1" metal={0.6} />
        </>
      )
    }
    case 'water-heater': {
      const r = Math.min(w, d) / 2
      return (
        <>
          <Cyl r={r} height={h * 0.94} pos={[0, floor + h * 0.47, 0]} color={body} segments={28} rough={0.5} metal={0.2} />
          <Cyl r={r * 0.9} height={h * 0.06} pos={[0, floor + h * 0.97, 0]} color={dark} segments={28} />
          <Cyl r={r * 0.12} height={h * 0.12} pos={[r * 0.4, floor + h * 1.04, 0]} color="#9ca3af" metal={0.6} />
        </>
      )
    }
    // ── Electrical devices (wall/ceiling mounted; centred on the mount height,
    //    faceplate facing OUT of the wall at +d). ──
    case 'duplex-outlet': {
      const plate = '#ededed'
      return (
        <>
          <Box args={[w, h, d * 0.5]} pos={[0, 0, d * 0.25]} color={plate} rough={0.6} />
          {[h * 0.22, -h * 0.22].map((y, i) => (
            <Box key={i} args={[w * 0.5, h * 0.28, d * 0.25]} pos={[0, y, d * 0.5]} color={shade(color, -0.25)} />
          ))}
        </>
      )
    }
    case 'gfci-outlet': {
      const plate = '#ededed'
      return (
        <>
          <Box args={[w, h, d * 0.5]} pos={[0, 0, d * 0.25]} color={plate} rough={0.6} />
          <Box args={[w * 0.55, h * 0.42, d * 0.25]} pos={[0, -h * 0.08, d * 0.5]} color={shade(color, -0.2)} />
          <Box args={[w * 0.2, h * 0.12, d * 0.45]} pos={[0, h * 0.28, d * 0.45]} color="#ef4444" />
          <Box args={[w * 0.2, h * 0.12, d * 0.45]} pos={[0, h * 0.14, d * 0.45]} color="#1f2937" />
        </>
      )
    }
    case 'switch': {
      const plate = '#ededed'
      return (
        <>
          <Box args={[w, h, d * 0.5]} pos={[0, 0, d * 0.25]} color={plate} rough={0.6} />
          <Box args={[w * 0.22, h * 0.42, d * 0.6]} pos={[0, h * 0.04, d * 0.45]} color={shade(color, -0.1)} />
        </>
      )
    }
    case 'standpipe': {
      // One storey of riser, floor to floor, so the lengths stack into one
      // pipe from the bottom of the parkade to the top floor. Its 2-1/2" fire
      // department hose valve faces the landing (+Z), about a metre over the
      // mid landing, which is half a storey up (NFPA 14 puts it 0.9 to 1.5 m
      // over the landing).
      const len = storeyM ?? h
      const r = Math.min(w, d) / 2
      const valveY = floor + len / 2 + 1.0
      const brass = '#b45309'
      return (
        <>
          <Cyl r={r} height={len} pos={[0, floor + len / 2, 0]} color={color} rough={0.45} metal={0.3} />
          {/* Grooved couplings at the floor and at the tee. */}
          <Cyl r={r * 1.18} height={0.07} pos={[0, floor + 0.12, 0]} color="#374151" metal={0.5} />
          <Cyl r={r * 1.18} height={0.07} pos={[0, valveY - 0.12, 0]} color="#374151" metal={0.5} />
          {/* The outlet, the valve, its cap and its handwheel. */}
          <Box args={[0.075, 0.075, 0.1]} pos={[0, valveY, r + 0.04]} color={color} metal={0.3} />
          <Box args={[0.11, 0.13, 0.11]} pos={[0, valveY, r + 0.14]} color={brass} rough={0.35} metal={0.6} />
          <Box args={[0.095, 0.095, 0.035]} pos={[0, valveY, r + 0.21]} color="#d97706" rough={0.3} metal={0.6} />
          <Cyl r={0.06} height={0.02} pos={[0, valveY + 0.1, r + 0.14]} color={color} metal={0.3} />
        </>
      )
    }
    case 'fire-extinguisher': {
      // A red cylinder on a wall bracket, its valve, handle and hose on top.
      const r = Math.min(w, d) * 0.4, body = h * 0.72
      return (
        <>
          <Box args={[w * 0.5, h * 0.5, d * 0.08]} pos={[0, -h * 0.05, -d / 2 + d * 0.04]} color="#374151" metal={0.5} />
          <Cyl r={r} height={body} pos={[0, -h / 2 + body / 2, 0]} color="#dc2626" rough={0.35} metal={0.2} />
          <Cyl r={r * 0.35} height={h * 0.12} pos={[0, -h / 2 + body + h * 0.06, 0]} color="#111827" metal={0.6} />
          <Box args={[w * 0.55, h * 0.04, d * 0.2]} pos={[0, h / 2 - h * 0.08, 0]} color="#9ca3af" metal={0.7} />
          <Cyl r={r * 0.15} height={h * 0.55} pos={[r * 1.15, -h * 0.05, d * 0.15]} color="#111827" />
        </>
      )
    }
    case 'mailbox-bank': {
      // A front-loading lock-box bank: a steel cabinet, a grid of compartment
      // doors (a column a 300 mm, six high) and a parcel row along the bottom.
      const cols = Math.max(1, Math.round(w / 0.3)), rows = 6
      const cw = w / cols, ch = (h * 0.78) / rows
      return (
        <>
          <Box args={[w, h, d]} pos={[0, 0, 0]} color={color} rough={0.45} metal={0.5} />
          {Array.from({ length: cols * rows }).map((_, i) => (
            <Box key={i} args={[cw * 0.9, ch * 0.86, 0.01]} pos={[-w / 2 + cw * ((i % cols) + 0.5), h / 2 - ch * (Math.floor(i / cols) + 0.5), d / 2 + 0.005]} color={shade(color, 0.1)} metal={0.5} />
          ))}
          <Box args={[w * 0.96, h * 0.18, 0.01]} pos={[0, -h / 2 + h * 0.1, d / 2 + 0.005]} color={shade(color, -0.1)} metal={0.5} />
        </>
      )
    }
    case 'enter-phone': {
      // A flush panel: a speaker grille over a keypad.
      return (
        <>
          <Box args={[w, h, d]} pos={[0, 0, 0]} color={color} rough={0.4} metal={0.6} />
          <Box args={[w * 0.6, h * 0.2, 0.01]} pos={[0, h * 0.28, d / 2 + 0.005]} color="#111827" />
          {Array.from({ length: 12 }).map((_, i) => (
            <Box key={i} args={[w * 0.16, h * 0.08, 0.012]} pos={[(i % 3 - 1) * w * 0.24, -h * 0.02 - Math.floor(i / 3) * h * 0.11, d / 2 + 0.006]} color="#d1d5db" metal={0.4} />
          ))}
        </>
      )
    }
    case 'entry-canopy': {
      // The landing level with the floor, the walk falling 1 in 20 to grade,
      // the canopy on its two posts (services/describe/mainEntry). Drawn from
      // the floor: the walk and the posts go below it, to grade.
      return (
        <group position={[0, floor, 0]}>
          {canopyParts(w, d, h).map((p, i) => (
            <group key={i} position={p.pos} rotation={[p.rotX ?? 0, 0, 0]}>
              <Box args={p.size} color={CANOPY_COLOUR[p.kind]} rough={p.kind === 'landing' || p.kind === 'walk' ? 0.95 : 0.6} metal={p.kind === 'post' ? 0.4 : 0.05} />
            </group>
          ))}
        </group>
      )
    }
    case 'panel-box': {
      const metal = shade(color, 0.05)
      return (
        <>
          <Box args={[w, h, d]} pos={[0, 0, 0]} color={metal} rough={0.5} metal={0.4} />
          <Box args={[w * 0.9, h * 0.92, d * 0.35]} pos={[0, 0, d * 0.4]} color={shade(color, 0.12)} rough={0.4} metal={0.5} />
          {Array.from({ length: 6 }).map((_, i) => (
            <Box key={i} args={[w * 0.3, h * 0.055, d * 0.2]} pos={[0, h * 0.32 - i * h * 0.12, d * 0.52]} color="#1f2937" />
          ))}
        </>
      )
    }
    case 'device-box':
    case 'junction-box':
    case 'light-box': {
      const boxc = '#2563eb'   // blue plastic rough-in box
      return (
        <>
          <Box args={[w, h, d]} pos={[0, 0, 0]} color={boxc} rough={0.75} />
          <Box args={[w * 0.78, h * 0.78, d * 0.5]} pos={[0, 0, d * 0.3]} color={shade(boxc, -0.45)} />
        </>
      )
    }
    default:
      // No dedicated shape yet — fall back to a plain beveled box sized to the
      // item so EVERY catalog type still renders (just blockier) until it gets a
      // model. Returning null here left unmodelled objects invisible.
      return <Box args={[w, h, d]} pos={[0, 0, 0]} color={body} />
  }
}
