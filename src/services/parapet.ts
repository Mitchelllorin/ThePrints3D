/**
 * PARAPETS — the short wall that stands up past a flat roof at its edge.
 *
 * Multi-family flat roofs (Mitchell, 16 Dec 2026: "yes also - parapets … for
 * the multi family"). A parapet is framed on its own: a bottom plate on the
 * roof deck, studs, a double top plate, sheathing and cladding outside, and a
 * metal cap over the top. It runs round the roof's outside edge only. Where two
 * roof boxes of an L meet, that edge is inside the building and gets none.
 *
 * It lives on the roof area, not in the wall list, because every count of
 * storeys, ceilings and rooms reads the wall list, and a 42" wall standing on
 * the roof is none of those.
 */
import * as THREE from 'three'
import { getWallType } from '../data/members'
import { shellThicknessMm } from './drawnProject'

export type ParapetSide = 'x-' | 'x+' | 'z-' | 'z+'

/** One stretch of parapet along one side of a roof box: `from`→`to` as
 *  fractions (0..1) of that side, measured along +x for the z sides and +z
 *  (print +y) for the x sides. */
export interface ParapetRun {
  side: ParapetSide
  from: number
  to: number
}

export interface Parapet {
  /** Height above the roof deck, metres. */
  heightM: number
  /** Wall type key it is framed with (Settings → Framing → Parapet). */
  wallType: string
  /** Where it runs. Left out, all four sides. */
  runs?: ParapetRun[]
}

interface Box { x1: number; y1: number; x2: number; y2: number }

const ALL_SIDES: ParapetRun[] = [
  { side: 'x-', from: 0, to: 1 }, { side: 'x+', from: 0, to: 1 },
  { side: 'z-', from: 0, to: 1 }, { side: 'z+', from: 0, to: 1 },
]

/** Take [a,b] out of each interval in `segs`. */
function cut(segs: Array<[number, number]>, a: number, b: number): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (const [s, e] of segs) {
    if (b <= s || a >= e) { out.push([s, e]); continue }
    if (a > s) out.push([s, a])
    if (b < e) out.push([b, e])
  }
  return out
}

/**
 * The open edges of box `i` among `boxes`: each side, less every stretch that
 * another box sits against. Same units as the boxes (mm or px). Pieces shorter
 * than `minFrac` of their side are dropped (a sliver is not a wall).
 */
export function parapetRuns(boxes: readonly Box[], i: number, tol = 1, minFrac = 0.01): ParapetRun[] {
  const n = (b: Box): Box => ({ x1: Math.min(b.x1, b.x2), x2: Math.max(b.x1, b.x2), y1: Math.min(b.y1, b.y2), y2: Math.max(b.y1, b.y2) })
  const a = n(boxes[i])
  const W = a.x2 - a.x1, D = a.y2 - a.y1
  if (W <= 0 || D <= 0) return []
  const sides: Record<ParapetSide, Array<[number, number]>> = {
    'x-': [[a.y1, a.y2]], 'x+': [[a.y1, a.y2]], 'z-': [[a.x1, a.x2]], 'z+': [[a.x1, a.x2]],
  }
  boxes.forEach((raw, j) => {
    if (j === i) return
    const b = n(raw)
    const overY: [number, number] = [Math.max(a.y1, b.y1), Math.min(a.y2, b.y2)]
    const overX: [number, number] = [Math.max(a.x1, b.x1), Math.min(a.x2, b.x2)]
    if (overY[1] > overY[0]) {
      if (Math.abs(b.x2 - a.x1) <= tol) sides['x-'] = cut(sides['x-'], overY[0], overY[1])
      if (Math.abs(b.x1 - a.x2) <= tol) sides['x+'] = cut(sides['x+'], overY[0], overY[1])
    }
    if (overX[1] > overX[0]) {
      if (Math.abs(b.y2 - a.y1) <= tol) sides['z-'] = cut(sides['z-'], overX[0], overX[1])
      if (Math.abs(b.y1 - a.y2) <= tol) sides['z+'] = cut(sides['z+'], overX[0], overX[1])
    }
  })
  const out: ParapetRun[] = []
  for (const side of ['x-', 'x+', 'z-', 'z+'] as ParapetSide[]) {
    const along = side[0] === 'x' ? D : W
    const start = side[0] === 'x' ? a.y1 : a.x1
    for (const [s, e] of sides[side]) {
      const from = (s - start) / along, to = (e - start) / along
      if (to - from >= minFrac) out.push({ side, from: round4(from), to: round4(to) })
    }
  }
  return out
}

const round4 = (v: number): number => Math.round(v * 1e4) / 1e4

/** Total parapet length in metres on a roof box lenX × lenZ. */
export function parapetLengthM(lenX: number, lenZ: number, runs: readonly ParapetRun[] = ALL_SIDES): number {
  return runs.reduce((s, r) => s + (r.to - r.from) * (r.side[0] === 'x' ? lenZ : lenX), 0)
}

/** The wall's thickness in metres: the stud's depth plus its sheathing. */
export function parapetThicknessM(wallType: string): number {
  return Math.max(0.09, shellThicknessMm(wallType) / 1000)
}

/** Framing for a parapet run: studs at `ocM` plus one at each end, and three
 *  plates (one bottom, two top) the full length. */
export function parapetQuantities(lengthM: number, runCount: number, ocM = 0.4064): { studs: number; plateM: number } {
  if (lengthM <= 0) return { studs: 0, plateM: 0 }
  return { studs: Math.ceil(lengthM / ocM) + runCount, plateM: lengthM * 3 }
}

/** What to call it on the cut list: "Parapet, 2x6 studs". */
export function parapetLabel(wallType: string): string {
  const t = getWallType(wallType)
  return `Parapet, ${t ? t.short.replace(/^Wood\s+/i, '') : wallType}`
}

/**
 * Draw the parapets onto a roof group. The roof's own frame: centred on the
 * box, x across lenX, z across lenZ. `baseY` is the top of the roof deck.
 * The outside face sits on the roof's edge and the wall stands inward.
 */
export function addParapet(
  g: THREE.Group,
  opts: { lenX: number; lenZ: number; baseY: number; parapet: Parapet; opacity?: number; ocM?: number },
): void {
  const { lenX, lenZ, baseY, parapet } = opts
  const opacity = opts.opacity ?? 1
  const ocM = opts.ocM ?? 0.4064
  const h = Math.max(0.3, parapet.heightM)
  const t = parapetThicknessM(parapet.wallType)
  const see = opacity < 1
  const wood = new THREE.MeshStandardMaterial({ color: '#d8b47a', roughness: 0.85, transparent: see, opacity })
  const skin = new THREE.MeshStandardMaterial({ color: '#c9c4ba', roughness: 0.9, transparent: see, opacity })
  const cap = new THREE.MeshStandardMaterial({ color: '#8d939a', roughness: 0.45, metalness: 0.6, transparent: see, opacity })
  const box = (mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, info: string) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.001, sx), Math.max(0.001, sy), Math.max(0.001, sz)), mat)
    m.position.set(x, y, z)
    m.castShadow = true; m.receiveShadow = true
    m.userData.layer = 'roof'; m.userData.info = info
    g.add(m)
  }
  const PLATE = 0.038, SKIN = 0.016, CAP = 0.025, STUD = 0.038
  const label = parapetLabel(parapet.wallType)
  for (const r of parapet.runs ?? ALL_SIDES) {
    const alongX = r.side[0] === 'z'
    const sideLen = alongX ? lenX : lenZ
    const a = -sideLen / 2 + r.from * sideLen, b = -sideLen / 2 + r.to * sideLen
    const L = b - a
    if (L < 0.05) continue
    const mid = (a + b) / 2
    const sign = r.side[1] === '+' ? 1 : -1
    const edge = sign * (alongX ? lenZ : lenX) / 2
    // Centre of the framing, `t` in from the edge; the skin on the outside face.
    const cIn = edge - sign * t / 2
    const cSkin = edge - sign * SKIN / 2
    const put = (mat: THREE.Material, len: number, sy: number, depth: number, along: number, y: number, across: number, info: string) => {
      if (alongX) box(mat, len, sy, depth, along, y, across, info)
      else box(mat, depth, sy, len, across, y, along, info)
    }
    const frameT = Math.max(0.05, t - SKIN)
    const cFrame = edge - sign * (SKIN + frameT / 2)
    put(wood, L, PLATE, frameT, mid, baseY + PLATE / 2, cFrame, `${label} · bottom plate`)
    put(wood, L, PLATE * 2, frameT, mid, baseY + h - PLATE, cFrame, `${label} · top plates`)
    const studH = h - PLATE * 3
    const n = Math.max(1, Math.ceil(L / ocM))
    for (let k = 0; k <= n; k++) {
      const s = Math.min(b - STUD / 2, Math.max(a + STUD / 2, a + k * (L / n)))
      put(wood, STUD, studH, frameT, s, baseY + PLATE + studH / 2, cFrame, `${label} · stud`)
    }
    put(skin, L, h, SKIN, mid, baseY + h / 2, cSkin, `${label} · sheathing and cladding`)
    put(cap, L + 0.05, CAP, t + 0.06, mid, baseY + h + CAP / 2, cIn, `${label} · metal cap`)
  }
}
