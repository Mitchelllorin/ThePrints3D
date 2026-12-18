/**
 * joinedRoofFraming — frames ONE roof over a square-cornered footprint with
 * wings (an L, a T, a U), from the planes and lines joinedRoof works out.
 *
 * The wings are not separate roofs. Where two wings meet, their slopes meet:
 * a HIP at the outside corner and a VALLEY at the inside corner, both at 45°
 * in plan when the pitch is equal — the miter. Where the wings are the same
 * width the ridges meet at one height; a narrower wing has a lower ridge that
 * dies into the main slope, and its valleys stop where that ridge lands.
 *
 * Sources (read 2026-12-18):
 *  - BC Building Code, Div. B 9.23.14.6: hip and valley rafters not less than
 *    50 mm deeper than the common rafters, and not less than 38 mm thick.
 *  - Carpentry Refresher, Topic 14 "Intersecting Roof Components": equal span
 *    and slope ridges intersect directly; valley jacks run valley to ridge,
 *    cripple jacks hip to valley.
 *  - Builder 3 & 2 vol. 2, "Valley Rafters": on an equal-pitch roof valley
 *    rafters always run at 45° to the building lines.
 *
 * Frame: x across, z down the print, centred on the roof's box, y = 0 at the
 * top plate. The rafter CENTRE LINE is the roof plane (as the gable builder
 * draws it); deck, felt and shingles sit on top of the rafters.
 */
import * as THREE from 'three'
import type { CladdingSpec } from './constructionCode'
import { joinRoof, type JoinedEnds, type JoinedRoof, type P2, type P3 } from './joinedRoof'

const RT = 0.184      // common rafter depth, 2×8 (matches the other roofs)
const RW = 0.038      // rafter thickness, 1-1/2"
/** BC 9.23.14.6: hips and valleys ≥ 50 mm deeper than the commons → 2×10. */
const HV_D = 0.235
/** Ridge board, 2×10 (the gable roof draws a 2×8; this one carries jacks too). */
const RIDGE_D = 0.235
const FAS = 0.184, FW = 0.038
const DECK_T = 0.012, FELT_T = 0.002, SHINGLE_T = 0.006
const SHINGLE_EXP = 0.143   // 5-5/8" exposure, standard 3-tab
const GABLE_SHEATH_T = 0.011
const STUD_OC = 0.4064

export interface JoinedRoofBuildOpts {
  /** The wall line, local metres (x across, z down), square-cornered. */
  outline: P2[]
  pitch: number
  ends: JoinedEnds
  ocM: number
  eaveOverhangM: number
  rakeOverhangM?: number
  ridgeAxis?: 'x' | 'z'
  opacity?: number
  cladding?: CladdingSpec | null
  sheathingVisible?: boolean
}

function std(color: string, opacity: number, side: THREE.Side = THREE.FrontSide) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color), roughness: 0.85, metalness: 0,
    transparent: opacity < 1, opacity, side,
  })
}

const v3 = (p: P3) => new THREE.Vector3(p[0], p[1], p[2])
const sub2 = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]]
const dist2 = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Plan distance from p to segment ab. */
function segDist(p: P2, a: P2, b: P2): number {
  const d = sub2(b, a)
  const L2 = d[0] * d[0] + d[1] * d[1]
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / L2)) : 0
  return Math.hypot(a[0] + d[0] * t - p[0], a[1] + d[1] * t - p[1])
}

function pointIn(poly: readonly P2[], p: P2, tol = 1e-4): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    if (segDist(p, poly[j], poly[i]) <= tol) return true
    const [xi, zi] = poly[i], [xj, zj] = poly[j]
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) c = !c
  }
  return c
}

/** A straight member from a to b: depth stands square to it in the vertical plane. */
function member(
  g: THREE.Group, mat: THREE.Material, a: THREE.Vector3, b: THREE.Vector3,
  depth: number, width: number, info: string, layer = 'roof',
) {
  const dir = new THREE.Vector3().subVectors(b, a)
  const len = dir.length()
  if (len < 0.02) return
  const x = dir.clone().normalize()
  let z = new THREE.Vector3().crossVectors(x, new THREE.Vector3(0, 1, 0))
  if (z.lengthSq() < 1e-8) z = new THREE.Vector3(0, 0, 1)
  z.normalize()
  const y = new THREE.Vector3().crossVectors(z, x).normalize()
  const m = new THREE.Mesh(new THREE.BoxGeometry(len, depth, width), mat)
  m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))
  m.position.copy(a).addScaledVector(dir, 0.5)
  m.castShadow = true; m.receiveShadow = true
  m.userData.layer = layer
  m.userData.info = info
  g.add(m)
}

/** Clip a plan polygon to lo ≤ f(p) ≤ hi (f linear). */
function clipBand(poly: P2[], f: (p: P2) => number, lo: number, hi: number): P2[] {
  const clip = (pts: P2[], keep: (p: P2) => number): P2[] => {
    const out: P2[] = []
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length]
      const fa = keep(a), fb = keep(b)
      if (fa >= 0) out.push(a)
      if ((fa >= 0) !== (fb >= 0)) {
        const t = fa / (fa - fb)
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
      }
    }
    return out
  }
  return clip(clip(poly, (p) => f(p) - lo), (p) => hi - f(p))
}

/** A flat polygon on a roof plane, lifted `off` straight out of the plane. */
function facePatch(
  poly: P2[], height: (p: P2) => number, normal: THREE.Vector3, off: number,
  mat: THREE.Material, info: string,
): THREE.Mesh | null {
  if (poly.length < 3) return null
  const contour = poly.map((p) => new THREE.Vector2(p[0], p[1]))
  if (Math.abs(THREE.ShapeUtils.area(contour)) < 1e-5) return null
  const tris = THREE.ShapeUtils.triangulateShape(contour, [])
  if (!tris.length) return null
  const pos: number[] = []
  for (const p of poly) {
    pos.push(p[0] + normal.x * off, height(p) + normal.y * off, p[1] + normal.z * off)
  }
  const idx: number[] = []
  for (const t of tris) idx.push(t[0], t[1], t[2])
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  const m = new THREE.Mesh(geo, mat)
  m.castShadow = true; m.receiveShadow = true
  m.userData.layer = 'roof'
  m.userData.info = info
  return m
}

/**
 * Build the joined roof. Null when the outline isn't square-cornered (the
 * caller falls back to the plain box roof).
 */
export function buildJoinedRoof(opts: JoinedRoofBuildOpts): THREE.Group | null {
  const roof = joinRoof({
    outline: opts.outline, pitch: opts.pitch, ends: opts.ends,
    eaveOverhangM: opts.eaveOverhangM, rakeOverhangM: opts.rakeOverhangM, ridgeAxis: opts.ridgeAxis,
  })
  if (!roof) return null
  return frameJoinedRoof(roof, opts)
}

export interface JoinedRoofFinish {
  ocM: number
  opacity?: number
  cladding?: CladdingSpec | null
  sheathingVisible?: boolean
}

export function frameJoinedRoof(roof: JoinedRoof, opts: JoinedRoofFinish): THREE.Group {
  const g = new THREE.Group()
  const opacity = opts.opacity ?? 1
  const { pitch, eaveY, wall, outer } = roof
  const wood = std('#c79a5e', opacity)
  const heavy = std('#b88a50', opacity)          // hips, valleys, ridge: a shade darker
  const deckMat = std('#8d8f93', opacity, THREE.DoubleSide)
  const feltMat = std('#23262b', opacity, THREE.DoubleSide)
  const shingleA = std('#4b4f55', opacity, THREE.DoubleSide)
  const shingleB = std('#454950', opacity, THREE.DoubleSide)
  const soffitMat = std('#d9d3c6', opacity, THREE.DoubleSide)
  const angle = Math.atan(pitch)
  const cos = Math.cos(angle)
  const height = (p: P2) => roof.heightAt(p)
  const lift = (p: P2): THREE.Vector3 => new THREE.Vector3(p[0], height(p), p[1])
  const pitchLabel = `${Math.round(pitch * 12)}:12`

  const hips = roof.lines.filter((l) => l.kind === 'hip')
  const valleys = roof.lines.filter((l) => l.kind === 'valley')
  const ridges = roof.lines.filter((l) => l.kind === 'ridge')
  const plan = (p: P3): P2 => [p[0], p[2]]
  const onAny = (p: P2, ls: typeof hips) => ls.some((l) => segDist(p, plan(l.a), plan(l.b)) < 2e-3)
  const onOuter = (p: P2) => outer.some((a, i) => segDist(p, a, outer[(i + 1) % outer.length]) < 2e-3)

  // ── Ridge boards, hip and valley rafters ──
  // Tops flush with the rafter tops: the deeper stock hangs lower.
  const topDrop = (d: number) => (RT / 2) / cos - d / 2
  for (const l of ridges) {
    const a = v3(l.a), b = v3(l.b)
    a.y += topDrop(RIDGE_D); b.y += topDrop(RIDGE_D)
    member(g, heavy, a, b, RIDGE_D, RW, 'Ridge board · 2×10')
  }
  for (const l of [...hips, ...valleys]) {
    const a = v3(l.a), b = v3(l.b)
    a.y -= (HV_D - RT) / 2; b.y -= (HV_D - RT) / 2
    member(g, heavy, a, b, HV_D, RW, l.kind === 'hip' ? 'Hip rafter · 2×10' : 'Valley rafter · 2×10')
  }

  // ── Common and jack rafters, face by face ──
  // One grid per axis, from the footprint's own edge, so the rafters on
  // either side of a ridge land opposite each other (9.23.14.4).
  const wx = wall.map((p) => p[0]), wz = wall.map((p) => p[1])
  const min = { x: Math.min(...wx), z: Math.min(...wz) }
  const max = { x: Math.max(...wx), z: Math.max(...wz) }
  const oc = Math.max(0.3, opts.ocM)
  // Gable walls: a rafter flush inside each, a fly rafter at the rake edge.
  const gableStops: Array<{ axis: 'x' | 'z'; at: number; inward: number; outerAt: number }> = []
  for (const gb of roof.gables) {
    const alongZ = Math.abs(gb.a[0] - gb.b[0]) < 1e-6
    const axis = alongZ ? 'x' : 'z'
    const at = alongZ ? gb.a[0] : gb.a[1]
    const mid: P2 = [(gb.a[0] + gb.b[0]) / 2, (gb.a[1] + gb.b[1]) / 2]
    const probe: P2 = alongZ ? [mid[0] + 0.05, mid[1]] : [mid[0], mid[1] + 0.05]
    const inward = pointIn(wall, probe, 0) ? 1 : -1
    // Where the overhang line sits beyond this wall.
    const outerAt = alongZ
      ? (inward > 0 ? Math.min(...outer.map((p) => p[0])) : Math.max(...outer.map((p) => p[0])))
      : (inward > 0 ? Math.min(...outer.map((p) => p[1])) : Math.max(...outer.map((p) => p[1])))
    gableStops.push({ axis, at, inward, outerAt: Math.abs(outerAt - at) < 2 ? outerAt : at })
  }

  for (const face of roof.faces) {
    // Rafters run straight up the slope; positions step along the eave.
    const posAxis: 'x' | 'z' = Math.abs(face.up[0]) > 0.5 ? 'z' : 'x'
    const lo = min[posAxis], hi = max[posAxis]
    const ps: Array<{ s: number; info?: string }> = []
    for (let s = lo + RW / 2; s <= hi - RW / 2 + 1e-6; s += oc) ps.push({ s })
    ps.push({ s: hi - RW / 2 })
    for (const st of gableStops) {
      if (st.axis !== posAxis) continue
      ps.push({ s: st.at + st.inward * RW / 2, info: 'Gable-end rafter' })
      if (Math.abs(st.outerAt - st.at) > 0.08) ps.push({ s: st.outerAt + st.inward * RW / 2, info: 'Fly rafter' })
    }
    const seen: number[] = []
    for (const { s, info } of ps) {
      if (!info && seen.some((q) => Math.abs(q - s) < RW * 1.5)) continue
      seen.push(s)
      // Where the line through s crosses the face.
      const cuts: number[] = []
      const L = face.loop
      for (let i = 0; i < L.length; i++) {
        const a = L[i], b = L[(i + 1) % L.length]
        const ka = posAxis === 'x' ? a[0] : a[1], kb = posAxis === 'x' ? b[0] : b[1]
        if ((ka - s) * (kb - s) < 0 || (ka === s && kb !== s)) {
          const t = (s - ka) / (kb - ka)
          cuts.push(posAxis === 'x' ? a[1] + (b[1] - a[1]) * t : a[0] + (b[0] - a[0]) * t)
        }
      }
      cuts.sort((p, q) => p - q)
      for (let k = 0; k + 1 < cuts.length; k += 2) {
        const p0: P2 = posAxis === 'x' ? [s, cuts[k]] : [cuts[k], s]
        const p1: P2 = posAxis === 'x' ? [s, cuts[k + 1]] : [cuts[k + 1], s]
        if (dist2(p0, p1) < 0.05) continue
        const [bot, top] = face.run(p0) <= face.run(p1) ? [p0, p1] : [p1, p0]
        // Over the rake overhang the fly rafter and the barge do the work.
        if (!info && !pointIn(wall, top, 0.01)) continue
        const fromEave = onOuter(bot)
        const toHip = onAny(top, hips)
        const label = info
          ? `${info} · ${pitchLabel}`
          : !fromEave && toHip ? `Cripple jack · ${pitchLabel}`
            : !fromEave ? `Valley jack · ${pitchLabel}`
              : toHip ? `Hip jack · ${pitchLabel}`
                : `Rafter · ${pitchLabel}`
        member(g, wood, lift(bot), lift(top), RT, RW, label)
      }
    }
  }

  // ── Deck, felt and shingle courses on every face ──
  for (const face of roof.faces) {
    const n = new THREE.Vector3(-pitch * face.up[0], 1, -pitch * face.up[1]).normalize()
    const deck = facePatch(face.loop, height, n, RT / 2 + DECK_T / 2, deckMat, 'Roof sheathing · 1/2" OSB')
    if (deck) g.add(deck)
    const felt = facePatch(face.loop, height, n, RT / 2 + DECK_T + FELT_T, feltMat, 'Underlayment · #15 felt')
    if (felt) g.add(felt)
    const runs = face.loop.map((p) => face.run(p))
    const r0 = Math.min(...runs), r1 = Math.max(...runs)
    // Exposure is measured up the slope; the band is in plan run.
    const step = SHINGLE_EXP * cos
    const nCourse = Math.max(1, Math.ceil((r1 - r0) / step))
    for (let i = 0; i < nCourse; i++) {
      const band = clipBand(face.loop, face.run, r0 + i * step, Math.min(r1, r0 + (i + 1.06) * step))
      const m = facePatch(band, height, n, RT / 2 + DECK_T + FELT_T + SHINGLE_T + i * 0.0003,
        i % 2 ? shingleB : shingleA, 'Asphalt shingles')
      if (m) g.add(m)
    }
  }
  // Caps over the ridges and hips; valleys left to the courses (closed-cut).
  const capLift = (RT / 2 + DECK_T + FELT_T + SHINGLE_T * 2) / cos
  for (const l of [...ridges, ...hips]) {
    const a = v3(l.a), b = v3(l.b)
    a.y += capLift; b.y += capLift
    member(g, shingleA, a, b, 0.02, 0.3, l.kind === 'ridge' ? 'Ridge cap shingles' : 'Hip cap shingles')
  }

  // ── Eaves: fascia on the tails, soffit back to the wall; barge on rakes ──
  for (let i = 0; i < wall.length; i++) {
    if (roof.gableEdge[i]) continue
    const j = (i + 1) % wall.length
    const oa = outer[i], ob = outer[j]
    if (dist2(oa, wall[i]) < 0.02 && dist2(ob, wall[j]) < 0.02) continue   // no overhang
    const out = sub2(oa, wall[i])
    const push = (p: P2): THREE.Vector3 => {
      // Fascia stands just outside the tail ends, centred on the tail line.
      const dir: P2 = Math.abs(ob[0] - oa[0]) > Math.abs(ob[1] - oa[1]) ? [0, Math.sign(out[1])] : [Math.sign(out[0]), 0]
      return new THREE.Vector3(p[0] + dir[0] * FW / 2, eaveY - FAS / 2 + (RT / 2) / cos, p[1] + dir[1] * FW / 2)
    }
    member(g, wood, push(oa), push(ob), FAS, FW, 'Fascia')
    // Mitered at the corners: each piece runs wall corner to outer corner.
    const sy = eaveY - FAS + (RT / 2) / cos
    const quad: P2[] = [wall[i], wall[j], ob, oa]
    const s = facePatch(quad, () => sy, new THREE.Vector3(0, 1, 0), 0, soffitMat, 'Soffit')
    if (s) g.add(s)
  }
  for (const [a, b] of roof.rakes) {
    const A = v3(a), B = v3(b)
    A.y += (RT / 2) / cos - FAS / 2; B.y += (RT / 2) / cos - FAS / 2
    member(g, wood, A, B, FAS, FW, 'Barge board')
  }

  // ── Gable ends: studs carried up, sheathing and cladding over them ──
  buildGableEnds(g, roof, {
    opacity, cos, wall,
    cladding: opts.cladding ?? null,
    sheathingVisible: opts.sheathingVisible !== false,
    wood,
  })
  return g
}

function buildGableEnds(
  g: THREE.Group, roof: JoinedRoof,
  o: { opacity: number; cos: number; wall: P2[]; cladding: CladdingSpec | null; sheathingVisible: boolean; wood: THREE.Material },
) {
  const deckLift = (RT / 2) / o.cos
  for (const gb of roof.gables) {
    const along = sub2(gb.b, gb.a)
    const L = Math.hypot(along[0], along[1])
    if (L < 0.2) continue
    const u: P2 = [along[0] / L, along[1] / L]
    const mid: P2 = [(gb.a[0] + gb.b[0]) / 2, (gb.a[1] + gb.b[1]) / 2]
    let out: P2 = [u[1], -u[0]]
    if (pointIn(o.wall, [mid[0] + out[0] * 0.05, mid[1] + out[1] * 0.05], 0)) out = [-out[0], -out[1]]
    // Profile in (t along the wall, y), lifted to the deck underside.
    const prof = gb.profile.map((p) => ({ t: (p[0] - gb.a[0]) * u[0] + (p[2] - gb.a[1]) * u[1], y: Math.max(0, p[1]) + deckLift }))
    prof.sort((p, q) => p.t - q.t)
    const yAt = (t: number) => {
      for (let k = 0; k + 1 < prof.length; k++) {
        const p = prof[k], q = prof[k + 1]
        if (t >= p.t - 1e-9 && t <= q.t + 1e-9) return p.y + (q.y - p.y) * ((t - p.t) / Math.max(1e-9, q.t - p.t))
      }
      return 0
    }
    const world = (t: number, y: number, off: number) =>
      new THREE.Vector3(gb.a[0] + u[0] * t + out[0] * off, y, gb.a[1] + u[1] * t + out[1] * off)

    // Studs at 16" OC under the rafter line.
    for (let t = RW; t < L - RW / 2; t += STUD_OC) {
      const h = yAt(t) - 2 * deckLift
      if (h < 0.08) continue
      member(g, o.wood, world(t, 0, 0), world(t, h, 0), RW, 0.089, 'Gable stud')
    }

    const shape = new THREE.Shape()
    shape.moveTo(0, 0)
    for (const p of prof) shape.lineTo(p.t, p.y)
    shape.lineTo(L, 0)
    shape.closePath()
    const skins: Array<{ t: number; layer: string; info: string; color: string }> = []
    if (o.sheathingVisible) skins.push({ t: GABLE_SHEATH_T, layer: 'sheathing', info: 'Gable sheathing · 7/16" OSB', color: '#c9a273' })
    if (o.cladding) skins.push({ t: o.cladding.thicknessM, layer: 'cladding', info: `Gable ${o.cladding.label.toLowerCase()}`, color: o.cladding.color })
    let off = 0.089 / 2
    const X = new THREE.Vector3(u[0], 0, u[1]), Y = new THREE.Vector3(0, 1, 0)
    const Z = new THREE.Vector3().crossVectors(X, Y)
    for (const sk of skins) {
      const geo = new THREE.ExtrudeGeometry(shape, { depth: sk.t, bevelEnabled: false })
      geo.translate(0, 0, -sk.t / 2)
      const m = new THREE.Mesh(geo, std(sk.color, o.opacity, THREE.DoubleSide))
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z))
      const c = world(0, 0, off + sk.t / 2)
      m.position.copy(c)
      m.castShadow = true; m.receiveShadow = true
      m.userData.layer = sk.layer
      m.userData.info = sk.info
      g.add(m)
      off += sk.t
    }
    // Lap courses: the butt edge of each course, as the gable builder draws them.
    const clad = o.cladding
    if (clad && clad.exposureM != null) {
      const top = Math.max(...prof.map((p) => p.y))
      const lapMat = std(clad.color, o.opacity, THREE.DoubleSide)
      for (let y = clad.exposureM; y < top; y += clad.exposureM) {
        // Where the triangle is at least this high.
        let start: number | null = null
        const N = 200
        for (let k = 0; k <= N; k++) {
          const t = (L * k) / N
          const inside = yAt(t) >= y
          if (inside && start === null) start = t
          if ((!inside || k === N) && start !== null) {
            const end = inside ? t : (L * (k - 1)) / N
            if (end - start > 0.05) {
              member(g, lapMat, world(start, y, off - clad.thicknessM / 2), world(end, y, off - clad.thicknessM / 2),
                0.018, clad.thicknessM, `Gable ${clad.label.toLowerCase()} · course`, 'cladding')
            }
            start = null
          }
        }
      }
    }
  }
}
