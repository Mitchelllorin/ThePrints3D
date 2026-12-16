/**
 * ELEVATOR SHAFTS — the hoistway, the steel in it, and the car.
 *
 * Mitchell, 14 Dec 2026: "We've still got elevator shafts and elevators which
 * are usually cinderblock filled w concrete and rebar and big angle steel
 * holding them together look them up find out how they are done and get them
 * in there."
 *
 * How a mid-rise's hoistway goes up (a 3500 lb machine-room-less passenger
 * car, the common one in a wood-frame rental building):
 *
 *   - WALLS: 8" concrete block (7-5/8" actual), every cell that carries a bar
 *     filled solid with grout, #5 bars up the cells at 16" o.c. and at each side
 *     of the door. The top course of each storey is a BOND BEAM, a grouted
 *     course with two #5 bars running round the shaft. The block is the
 *     2-hour rated enclosure, so the shaft stands on its own and the wood
 *     floors frame up to it.
 *   - HOISTWAY CLEAR, 3500 lb: 8'-4" wide by 7'-10" deep inside the block, a
 *     3'-6" by 7'-0" door at each landing.
 *   - STEEL: a pair of angle LINTELS over each door opening carrying the block
 *     above it, a SILL ANGLE under each landing sill, and RAIL BRACKETS, angle
 *     clips anchored to the block at every floor, holding the guide rails.
 *     T-section GUIDE RAILS run the full height: two for the car on the side
 *     walls, two for the counterweight at the back.
 *   - PIT: 5'-6" below the bottom landing, cast concrete, with the car and
 *     counterweight buffers on the pit floor.
 *   - OVERHEAD: the shaft runs past the top landing to give the car its
 *     overhead (about 16' from the top landing to the cap), so it stands up
 *     through the roof; the machine sits on a steel beam under the cap.
 *   - CAR: 6'-8" by 5'-5" inside, parked at the bottom landing; the
 *     counterweight hangs near the top, as it does when the car is down.
 *
 *   - FOOTING: the pit slab is the shaft's mat footing, 18" of concrete a foot
 *     past the walls all round, #5 bars both ways top and bottom. The block
 *     goes up off it from the lowest parkade level to the roof.
 *   - THE FRAMED WALL ROUND IT (Mitchell, 16 Dec 2026: "they frame around it
 *     all the way up the wall is like 2 ft wide from the outside finished
 *     board to inside"). Wood shrinks and block does not, so the wood floors
 *     are kept off the block: a 2x6 bearing wall at 16" o.c. is framed round
 *     every face of the shaft, a storey at a time, 1" off the block, and the
 *     floors bear on it (WoodWorks, "Shaft Wall Solutions for Wood-Frame
 *     Buildings": masonry shaft wall isolated from the wood floor framing by
 *     a wood bearing wall). Mineral wool fills the stud bays and one layer of
 *     5/8" Type X boards the outside. The block itself is the rated hoistway
 *     (BCBC 3.5.3.1: the same rating as the floors, 1 h in a wood mid-rise).
 *     From the boarded face to the inside of the shaft: 7-5/8" block, 1" gap,
 *     5-1/2" stud, 5/8" board, 14-3/4" in all. In the parkade the block is
 *     bare.
 *
 * Each storey's elevator object draws its own piece of shaft; the bottom one
 * adds the pit and the car, the top one the overhead, the cap, the machine and
 * the counterweight. Pure: no React, no three.
 */
import type { PlacedObject } from '../types'

const IN = 0.0254
const FT = 0.3048

export const HOISTWAY = {
  /** Inside the block, 3500 lb car, front opening, counterweight at the back. */
  clearW: 8 * FT + 4 * IN,
  clearD: 7 * FT + 10 * IN,
  /** 8" block, actual. */
  wallT: 7.625 * IN,
  doorW: 3 * FT + 6 * IN,
  doorH: 7 * FT,
  /** #5 vertical bars at 16" o.c. */
  rebarOcM: 16 * IN,
  rebarD: 0.625 * IN,
  bondBeamH: 8 * IN,
  pitM: 5 * FT + 6 * IN,
  /** Top landing to the underside of the cap. */
  overheadM: 16 * FT + 2 * IN,
  carInW: 6 * FT + 8 * IN,
  carInD: 5 * FT + 5 * IN,
  carInH: 8 * FT,
} as const

/**
 * The wood bearing wall framed round the block above the parkade: 2x6 at
 * 16" o.c., 1" off the block, mineral wool in the bays, one layer of 5/8"
 * Type X on the outside.
 */
export const SHAFT_FRAMING = {
  gap: 1 * IN,
  studD: 5.5 * IN,
  studW: 1.5 * IN,
  ocM: 16 * IN,
  boardT: 0.625 * IN,
} as const

/** How far the finished (boarded) face stands off the outside of the block. */
export const FRAMED_T = SHAFT_FRAMING.gap + SHAFT_FRAMING.studD + SHAFT_FRAMING.boardT

/** The shaft's outside size: what the planner sets the elevator's footprint to. */
export const HOISTWAY_OUTSIDE_M = {
  w: HOISTWAY.clearW + 2 * HOISTWAY.wallT,
  d: HOISTWAY.clearD + 2 * HOISTWAY.wallT,
}

/** Which On/Off an elevator part is on. */
export type ShaftLayer = 'walls' | 'steel' | 'car' | 'furring'

export interface ShaftPart {
  layer: ShaftLayer
  /** What the nameplate says. */
  label: string
  /** Box size, metres: across (x), up (y), deep (z). */
  size: [number, number, number]
  /** Centre, metres, from the middle of the shaft at this landing's floor; the door is at +z. */
  pos: [number, number, number]
  color: string
  /** Steel and rails draw shiny. */
  metal?: boolean
  /** Many thin bars: drawn instanced. */
  rebar?: boolean
  /** A stud, plate or header of the framed wall: drawn instanced, like the bars. */
  stud?: boolean
}

const C = {
  block: '#a8a39a',
  bond: '#8f8a82',
  grout: '#7d7a74',
  concrete: '#b9b4ab',
  rebar: '#b45309',
  steel: '#4b5563',
  rail: '#9ca3af',
  car: '#d6d3d1',
  carDoor: '#cbd5e1',
  door: '#94a3b8',
  cwt: '#374151',
  machine: '#1f2937',
  stud: '#c9a56c',
  board: '#eceae6',
  wool: '#c9b98f',
}

export interface ShaftOpts {
  /** The elevator's footprint, metres: across and deep. */
  w: number
  d: number
  /** Floor to floor. */
  storeyM: number
  /** The lowest landing: gets the pit and the car. */
  bottom: boolean
  /** The highest landing: gets the overhead, the cap and the machine. */
  top: boolean
  /** Framed round and boarded (a storey of suites, not the parkade). */
  furred?: boolean
}

/** Every piece of one landing's shaft. */
export function shaftParts(o: ShaftOpts): ShaftPart[] {
  const H = HOISTWAY
  const parts: ShaftPart[] = []
  const t = Math.min(H.wallT, o.w / 6, o.d / 6)
  const w = o.w, d = o.d
  const iw = w - 2 * t, id = d - 2 * t
  // The shaft runs to the cap at the top landing.
  const tall = o.top ? Math.max(o.storeyM, H.overheadM) : o.storeyM
  const doorW = Math.min(H.doorW, iw - 0.2)
  const doorH = Math.min(H.doorH, o.storeyM - 0.4)
  const add = (p: ShaftPart) => parts.push(p)
  const box = (layer: ShaftLayer, label: string, size: [number, number, number], pos: [number, number, number], color: string, extra: Partial<ShaftPart> = {}) =>
    add({ layer, label, size, pos, color, ...extra })

  // ── The block walls, the bond beam course at the top of each storey. ──
  const course = (label: string, sx: number, sz: number, x: number, z: number, y0: number, y1: number) => {
    const bb = Math.min(H.bondBeamH, (y1 - y0) / 3)
    box('walls', label, [sx, y1 - y0 - bb, sz], [x, y0 + (y1 - y0 - bb) / 2, z], C.block)
    box('walls', 'Bond beam, grouted, 2-#5 continuous', [sx, bb, sz], [x, y1 - bb / 2, z], C.bond)
  }
  const wallLabel = '8" concrete block, grouted cells, #5 @ 16" o.c.'
  course(wallLabel, w, t, 0, -d / 2 + t / 2, 0, tall)
  course(wallLabel, t, id, -w / 2 + t / 2, 0, 0, tall)
  course(wallLabel, t, id, w / 2 - t / 2, 0, 0, tall)
  const pier = (w - doorW) / 2
  for (const s of [-1, 1]) course(wallLabel, pier, t, s * (doorW / 2 + pier / 2), d / 2 - t / 2, 0, tall)
  const lintelH = 4 * IN
  course(wallLabel, doorW, t, 0, d / 2 - t / 2, doorH + lintelH, tall)

  // ── The bars in the cells: up each wall at 16", and at each side of the door. ──
  const bar = (x: number, z: number, y0: number, y1: number) =>
    box('steel', '#5 rebar in a grouted cell', [H.rebarD, y1 - y0, H.rebarD], [x, (y0 + y1) / 2, z], C.rebar, { rebar: true })
  const along = (from: number, to: number, place: (s: number) => void, oc: number = H.rebarOcM) => {
    const L = to - from
    const n = Math.max(1, Math.round(L / oc))
    for (let i = 0; i <= n; i++) place(from + (L * i) / n)
  }
  const cx = w / 2 - t / 2, cz = d / 2 - t / 2
  along(-cx, cx, (x) => bar(x, -cz, 0, tall))
  along(-cz + H.rebarOcM, cz - H.rebarOcM, (z) => { bar(-cx, z, 0, tall); bar(cx, z, 0, tall) })
  for (const s of [-1, 1]) along(doorW / 2 + t / 2, cx, (x) => bar(s * x, cz, 0, tall))
  along(-doorW / 2 + H.rebarOcM, doorW / 2 - H.rebarOcM, (x) => bar(x, cz, doorH + lintelH, tall))
  // Two bars round the bond beam.
  const ring = (y: number) => {
    const hb = (label: string, size: [number, number, number], pos: [number, number, number]) => box('steel', label, size, pos, C.rebar, { rebar: true })
    for (const dz of [-0.04, 0.04]) {
      hb('#5 bond beam bar', [w - t, H.rebarD, H.rebarD], [0, y, -cz + dz])
      hb('#5 bond beam bar', [w - t, H.rebarD, H.rebarD], [0, y, cz + dz])
      hb('#5 bond beam bar', [H.rebarD, H.rebarD, d - t], [-cx + dz, y, 0])
      hb('#5 bond beam bar', [H.rebarD, H.rebarD, d - t], [cx + dz, y, 0])
    }
  }
  ring(tall - Math.min(H.bondBeamH, tall / 3) / 2)

  // ── The steel. ──
  const angleT = 0.375 * IN
  const angle = (label: string, len: number, leg: number, x: number, y: number, z: number, out: 1 | -1, alongX = true) => {
    // An L: a horizontal leg and a vertical leg, heel at (y, z).
    if (alongX) {
      box('steel', label, [len, angleT, leg], [x, y, z + out * leg / 2], C.steel, { metal: true })
      box('steel', label, [len, leg, angleT], [x, y + leg / 2, z], C.steel, { metal: true })
    } else {
      box('steel', label, [leg, angleT, len], [x + out * leg / 2, y, z], C.steel, { metal: true })
      box('steel', label, [angleT, leg, len], [x, y + leg / 2, z], C.steel, { metal: true })
    }
  }
  // Lintels: an L4x4 each face, bearing 8" into the block each side.
  const lintelLen = Math.min(doorW + 16 * IN, w)
  angle('Steel lintel angle, L4x4x3/8', lintelLen, 4 * IN, 0, doorH, d / 2 - t, -1)
  angle('Steel lintel angle, L4x4x3/8', lintelLen, 4 * IN, 0, doorH, d / 2, 1)
  // Sill angle under the landing sill, on the hoistway side.
  angle('Hoistway sill angle, L4x4x3/8', doorW + 12 * IN, 4 * IN, 0, -4 * IN, d / 2 - t, -1)

  // Guide rails and their brackets. Car rails on the side walls through the
  // car's middle; counterweight rails on the back wall.
  const carD = Math.min(H.carInD + 0.1, id - 0.45)
  const carZ = d / 2 - t - 0.04 - carD / 2
  const railTop = o.top ? tall - 0.3 : o.storeyM
  const railBot = o.bottom ? -Math.min(H.pitM, 1.5) + 0.3 : 0
  const railLen = railTop - railBot
  const railY = (railTop + railBot) / 2
  const railW = 0.09
  const carRailX = iw / 2 - 0.12
  for (const s of [-1, 1]) {
    box('steel', 'Car guide rail, 15 lb T-rail', [railW, railLen, railW], [s * carRailX, railY, carZ], C.rail, { metal: true })
    angle('Rail bracket, L5x3-1/2 clip angle, anchored to the block', 0.2, 0.12, s * (iw / 2), o.storeyM - 0.5, carZ, (s < 0 ? 1 : -1) as 1 | -1, false)
  }
  const cwtZ = -d / 2 + t + 0.2
  const cwtX = Math.min(0.45, iw / 2 - 0.2)
  for (const s of [-1, 1]) {
    box('steel', 'Counterweight rail, 8 lb T-rail', [0.07, railLen, 0.07], [s * cwtX, railY, cwtZ], C.rail, { metal: true })
    angle('Rail bracket, L3x3 clip angle, anchored to the block', 0.15, 0.1, s * cwtX, o.storeyM - 0.5, -d / 2 + t, 1)
  }

  // ── The landing door: frame and two closed panels in the opening. ──
  box('car', 'Hoistway entrance frame, 3\'-6" x 7\'-0"', [0.05, doorH, t + 0.02], [-doorW / 2 - 0.025, doorH / 2, d / 2 - t / 2], C.door, { metal: true })
  box('car', 'Hoistway entrance frame, 3\'-6" x 7\'-0"', [0.05, doorH, t + 0.02], [doorW / 2 + 0.025, doorH / 2, d / 2 - t / 2], C.door, { metal: true })
  box('car', 'Hoistway entrance frame, 3\'-6" x 7\'-0"', [doorW + 0.1, 0.05, t + 0.02], [0, doorH + 0.025, d / 2 - t / 2], C.door, { metal: true })
  for (const s of [-1, 1]) {
    box('car', 'Hoistway door panel, 90 min rated', [doorW / 2 - 0.01, doorH, 0.03], [s * doorW / 4, doorH / 2, d / 2 - t + 0.02], C.door, { metal: true })
  }

  // ── The framed wall round it: 2x6 at 16", 1" off the block, batts, 5/8" Type X. ──
  if (o.furred) {
    const F = SHAFT_FRAMING
    const fh = o.storeyM
    const stud = (label: string, size: [number, number, number], pos: [number, number, number]) =>
      box('furring', label, size, pos, C.stud, { stud: true })
    const sLabel = '2x6 bearing wall stud @ 16" o.c., 1" off the block'
    const pLabel = '2x6 plate'
    const tLabel = '2x6 double top plate: the floor bears here, not on the block'
    const hdrH = 9.25 * IN
    // One face: along x (front and back) or along z (the sides). `half` is
    // the block's half size that way, `out` the way off it, `len` the stud
    // wall's length and `boardLen` the board's; `skip` is the door opening.
    const face = (alongX: boolean, out: number, len: number, boardLen: number, skip?: [number, number]) => {
      const half = alongX ? d / 2 : w / 2
      const sc = half + F.gap + F.studD / 2
      const bc = half + F.gap + F.studD + F.boardT / 2
      const put = (label: string, along: number, up: number, a: number, y: number, color: string, isStud: boolean, depth = F.studD, off = sc) => {
        if (along <= 0.005 || up <= 0.005) return
        const size: [number, number, number] = alongX ? [along, up, depth] : [depth, up, along]
        const pos: [number, number, number] = alongX ? [a, y, out * off] : [out * off, y, a]
        if (isStud) stud(label, size, pos)
        else box('furring', label, size, pos, color)
      }
      const studAt = (a: number, y0: number, y1: number) => put(sLabel, F.studW, y1 - y0, a, (y0 + y1) / 2, C.stud, true)
      const plateAt = (a0: number, a1: number, y: number, label = pLabel) => put(label, a1 - a0, F.studW, (a0 + a1) / 2, y, C.stud, true)
      const batt = (a0: number, a1: number, y0: number, y1: number) =>
        put('Mineral wool batts, 5-1/2", in the stud bays', a1 - a0, y1 - y0, (a0 + a1) / 2, (y0 + y1) / 2, C.wool, false, F.studD * 0.96)
      const boardAt = (a0: number, a1: number, y0: number, y1: number) =>
        put('Drywall, 5/8" Type X, on the framed wall', a1 - a0, y1 - y0, (a0 + a1) / 2, (y0 + y1) / 2, C.board, false, F.boardT, bc)
      const a0 = -len / 2, a1 = len / 2
      const b0 = -boardLen / 2, b1 = boardLen / 2
      const top = fh - 2 * F.studW
      const n = Math.max(1, Math.round(len / F.ocM))
      for (let i = 0; i <= n; i++) {
        const a = Math.min(a1 - F.studW / 2, Math.max(a0 + F.studW / 2, a0 + (len * i) / n))
        if (skip && a > skip[0] - F.studW && a < skip[1] + F.studW) {
          // Over the door: a cripple from the header to the top plate.
          studAt(a, doorH + F.studW + hdrH, top)
          continue
        }
        studAt(a, F.studW, top)
      }
      plateAt(a0, a1, fh - 1.5 * F.studW, tLabel)
      plateAt(a0, a1, fh - 0.5 * F.studW, tLabel)
      if (skip) {
        plateAt(a0, skip[0], F.studW / 2)
        plateAt(skip[1], a1, F.studW / 2)
        // King and jack each side of the opening, a built-up header over it.
        for (const k of [skip[0] - F.studW / 2, skip[0] - 1.5 * F.studW, skip[1] + F.studW / 2, skip[1] + 1.5 * F.studW]) studAt(k, F.studW, top)
        put('2-ply 2x10 header over the landing door', skip[1] - skip[0] + 2 * F.studW, hdrH, (skip[0] + skip[1]) / 2, doorH + F.studW + hdrH / 2, C.stud, true)
        batt(a0, skip[0] - 2 * F.studW, F.studW, top)
        batt(skip[1] + 2 * F.studW, a1, F.studW, top)
        batt(skip[0], skip[1], doorH + F.studW + hdrH, top)
        boardAt(b0, skip[0], 0, fh)
        boardAt(skip[1], b1, 0, fh)
        boardAt(skip[0], skip[1], doorH, fh)
      } else {
        plateAt(a0, a1, F.studW / 2)
        batt(a0, a1, F.studW, top)
        boardAt(b0, b1, 0, fh)
      }
    }
    // Front and back run past the sides to close the corners.
    const studOut = F.gap + F.studD
    face(true, 1, w + 2 * studOut, w + 2 * FRAMED_T, [-doorW / 2 - 1.5 * IN, doorW / 2 + 1.5 * IN])
    face(true, -1, w + 2 * studOut, w + 2 * FRAMED_T)
    face(false, -1, d + 2 * F.gap, d + 2 * studOut)
    face(false, 1, d + 2 * F.gap, d + 2 * studOut)
  }

  // ── The bottom landing: the pit and the car. ──
  if (o.bottom) {
    const pit = H.pitM
    const pw = 10 * IN
    box('walls', 'Pit wall, cast concrete', [w, pit, pw], [0, -pit / 2, -d / 2 + pw / 2], C.concrete)
    box('walls', 'Pit wall, cast concrete', [w, pit, pw], [0, -pit / 2, d / 2 - pw / 2], C.concrete)
    box('walls', 'Pit wall, cast concrete', [pw, pit, d - 2 * pw], [-w / 2 + pw / 2, -pit / 2, 0], C.concrete)
    box('walls', 'Pit wall, cast concrete', [pw, pit, d - 2 * pw], [w / 2 - pw / 2, -pit / 2, 0], C.concrete)
    // The pit slab is the shaft's footing: 18" thick, a foot past the walls.
    const ft = 18 * IN, past = 12 * IN
    const fw = w + 2 * past, fd = d + 2 * past
    box('walls', 'Pit slab and mat footing, 18" concrete, 1\'-0" past the walls', [fw, ft, fd], [0, -pit - ft / 2, 0], C.concrete)
    // #5 at 12" each way, a mat near the bottom and one near the top, 3" cover.
    const cover = 3 * IN, oc = 12 * IN
    for (const y of [-pit - ft + cover, -pit - cover]) {
      along(-fd / 2 + cover, fd / 2 - cover, (z) => box('steel', '#5 footing bar @ 12" each way', [fw - 2 * cover, H.rebarD, H.rebarD], [0, y, z], C.rebar, { rebar: true }), oc)
      along(-fw / 2 + cover, fw / 2 - cover, (x) => box('steel', '#5 footing bar @ 12" each way', [H.rebarD, H.rebarD, fd - 2 * cover], [x, y + H.rebarD, 0], C.rebar, { rebar: true }), oc)
    }
    for (const s of [-1, 1]) box('steel', 'Car buffer', [0.2, 0.6, 0.2], [s * 0.5, -pit + 0.3, carZ], C.steel, { metal: true })
    box('steel', 'Counterweight buffer', [0.2, 0.6, 0.2], [0, -pit + 0.3, cwtZ], C.steel, { metal: true })

    const carW = Math.min(H.carInW, carRailX * 2 - 0.25)
    const cH = Math.min(H.carInH, o.storeyM - 0.3)
    const cw = 0.04
    box('car', 'Car platform', [carW + 0.1, 0.15, carD], [0, -0.075, carZ], C.steel, { metal: true })
    box('car', 'Car wall', [carW, cH, cw], [0, cH / 2, carZ - carD / 2 + cw / 2], C.car)
    for (const s of [-1, 1]) box('car', 'Car wall', [cw, cH, carD - cw], [s * (carW / 2 - cw / 2), cH / 2, carZ + cw / 2], C.car)
    box('car', 'Car ceiling', [carW, 0.05, carD], [0, cH + 0.025, carZ], C.car)
    for (const s of [-1, 1]) box('car', 'Car door panel', [carW / 4, cH - 0.1, 0.03], [s * carW / 8, (cH - 0.1) / 2, carZ + carD / 2 - 0.02], C.carDoor, { metal: true })
    box('car', 'Car front return', [carW / 4, cH - 0.1, cw], [-carW * 3 / 8, (cH - 0.1) / 2, carZ + carD / 2 - cw / 2], C.car)
    box('car', 'Car front return', [carW / 4, cH - 0.1, cw], [carW * 3 / 8, (cH - 0.1) / 2, carZ + carD / 2 - cw / 2], C.car)
    box('car', 'Car crosshead (sling)', [carRailX * 2, 0.2, 0.15], [0, cH + 0.25, carZ], C.steel, { metal: true })
  }

  // ── The top landing: the cap, the machine and its beam, the counterweight. ──
  if (o.top) {
    box('walls', 'Hoistway cap, 8" concrete', [w, 0.2, d], [0, tall + 0.1, 0], C.concrete)
    box('steel', 'Machine beam, W8 steel', [iw, 0.2, 0.13], [0, tall - 0.35, cwtZ + 0.3], C.steel, { metal: true })
    box('car', 'Traction machine (machine-room-less)', [0.6, 0.45, 0.5], [0, tall - 0.7, cwtZ + 0.3], C.machine, { metal: true })
    box('car', 'Counterweight', [cwtX * 2 - 0.1, 1.5, 0.15], [0, Math.min(tall - 1.4, o.storeyM + 0.5), cwtZ], C.cwt, { metal: true })
  }
  return parts
}

/** Each elevator's place in its stack: is it the bottom landing, the top? */
export function elevatorStops(objs: readonly Pick<PlacedObject, 'id' | 'type' | 'x' | 'z' | 'level'>[]): Map<string, { bottom: boolean; top: boolean }> {
  const lifts = objs.filter((o) => o.type === 'elevator')
  const stacks: Array<typeof lifts> = []
  for (const o of lifts) {
    const s = stacks.find((st) => Math.hypot(st[0].x - o.x, st[0].z - o.z) < 0.6)
    if (s) s.push(o); else stacks.push([o])
  }
  const out = new Map<string, { bottom: boolean; top: boolean }>()
  for (const s of stacks) {
    const lv = s.map((o) => o.level ?? 0)
    const lo = Math.min(...lv), hi = Math.max(...lv)
    for (const o of s) out.set(o.id, { bottom: (o.level ?? 0) === lo, top: (o.level ?? 0) === hi })
  }
  return out
}
