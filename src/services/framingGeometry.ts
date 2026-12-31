/**
 * framingGeometry — shared stud-framing geometry so the live trace preview and
 * the built model draw the SAME studs and plates (never solid boxes).
 *
 * Produces a wall's stud cage centred on the origin along X (−L/2 … +L/2),
 * sitting on the floor (Y 0 … height). The caller positions/rotates the group
 * to seat it on the traced wall — exactly where the solid box used to go.
 *
 * Real-world detail modelled: double bottom plate + double top plate, studs at
 * 16" OC, doubled end studs (corner/end posts, so perpendicular walls read as
 * connected), and a mid-height row of blocking between studs.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { STEEL_DECK, DECK_LAYERS, DECK_LAYER_STEP, deckProfile, isSteelDeckRoof, owsjDepth, owsjPositions } from './steelDeckRoof'
import { joistProfile } from '../data/traceLayers'
import { supportsAt, LVL_PLY_M, type FloorSupportPlan, type FloorBeam } from './floorSupports'
import { getManufacturerPart } from '../data/manufacturerParts'
import { getMember } from '../data/members'
import { GASKET_T_M, gasketWidthIn, anchorBoltsAlong, ANCHOR_DIA_M } from './sillSeal'
import { splitEndPost, ROD_GAP_M } from './shearWallEnds'
import { rafterFor, birdsmouth, RAFTER_STOCK, DEFAULT_ROOF_SNOW_KPA } from './rafterSizing'
import { buildPartModel } from './manufacturer/model'
import {
  type EnvelopeLayer, type CladdingSpec, type BoardSpec,
  LEDGE_DROP_M, LEDGE_BEARING_EXTRA_M, WEEP_SPACING_M, TIE_SPACING_M, FLASHING_UPTURN_M,
  BOARD_HALF_T,
} from './constructionCode'

const STUD_WIDTH_M = 0.038    // 1-1/2" nominal stud face
/** How far a corner nailer runs past the inside corner: 1/2", room to nail the drywall's edge. */
const NAILER_PAST_M = 0.0127
/** A tee's arriving wall when nobody says: a 2x4's 3-1/2". */
const TEE_DEFAULT_W_M = 0.089
const PLATE_H_M = 0.038       // one plate's thickness
/** Longest plate stick before a splice: 16'. */
const PLATE_STOCK_M = 4.8768
const STUD_SPACING_M = 0.4064 // 16" on-centre

/** Block face size on the wall (~16") — texture tile size. */
export const BLOCK_TILE_M = 0.4

/** cast: cast-in-place concrete, formed in 4x8 panels with tie holes. */
export type MasonryKind = 'brick' | 'cmu' | 'stone' | 'cast'

// Per-kind running-bond texture with per-unit colour variation + thin mortar so
// it reads like real masonry, not a flat cartoon. One tile ≈ 0.8m × 0.4m.
const _masonryTex: Partial<Record<MasonryKind, THREE.Texture>> = {}
const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)))

function masonryTexture(kind: MasonryKind): THREE.Texture | null {
  if (_masonryTex[kind]) return _masonryTex[kind]!
  if (typeof document === 'undefined') return null
  const W = 512, H = 256
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d'); if (!ctx) return null
  if (kind === 'cast') {
    // Form panels, not units: smooth grey, faint panel seams, a grid of tie holes.
    ctx.fillStyle = '#a7a59f'
    ctx.fillRect(0, 0, W, H)
    for (let i = 0; i < 400; i++) {
      const g = 150 + Math.round((Math.random() * 2 - 1) * 14)
      ctx.fillStyle = `rgba(${g},${g},${g - 4},0.35)`
      ctx.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 6, 2 + Math.random() * 6)
    }
    ctx.strokeStyle = 'rgba(90,90,86,0.45)'
    ctx.lineWidth = 2
    ctx.strokeRect(1, 1, W - 2, H - 2)
    ctx.fillStyle = 'rgba(70,70,66,0.8)'
    for (const fx of [0.125, 0.375, 0.625, 0.875]) for (const fy of [0.25, 0.75]) {
      ctx.beginPath(); ctx.arc(fx * W, fy * H, 3, 0, Math.PI * 2); ctx.fill()
    }
    const tex = new THREE.CanvasTexture(c)
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    _masonryTex[kind] = tex
    return tex
  }
  // Unit grid, base colour, colour jitter, mortar colour + joint width by kind.
  const cfg = kind === 'brick'
    ? { cols: 4, rows: 6, base: [0x9c, 0x4a, 0x38], jit: 20, mortar: '#cabfa8', gap: 5 }
    : kind === 'stone'
      ? { cols: 3, rows: 4, base: [0x8c, 0x88, 0x7e], jit: 34, mortar: '#b8b1a3', gap: 6 }
      : { cols: 2, rows: 2, base: [0x95, 0x91, 0x88], jit: 16, mortar: '#73726f', gap: 9 } // cmu
  ctx.fillStyle = cfg.mortar
  ctx.fillRect(0, 0, W, H)
  const uw = W / cfg.cols, uh = H / cfg.rows
  for (let r = 0; r < cfg.rows; r++) {
    const off = (r % 2) ? uw / 2 : 0               // running bond
    for (let i = -1; i < cfg.cols; i++) {
      const j = (Math.random() * 2 - 1) * cfg.jit
      ctx.fillStyle = `rgb(${clamp255(cfg.base[0] + j)},${clamp255(cfg.base[1] + j)},${clamp255(cfg.base[2] + j)})`
      ctx.fillRect(i * uw + off + cfg.gap / 2, r * uh + cfg.gap / 2, uw - cfg.gap, uh - cfg.gap)
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  _masonryTex[kind] = tex
  return tex
}

/** Back-compat: the default masonry texture (CMU). */
export function blockTexture(): THREE.Texture | null { return masonryTexture('cmu') }

const MASONRY_BASE: Record<MasonryKind, string> = { brick: '#8a4636', cmu: '#8f8b82', stone: '#8a867c', cast: '#b4b2ac' }
const TILE_W_M = 0.8, TILE_H_M = 0.4

/** Masonry-faced material (brick/CMU/stone) tiled to a wall face's size. */
export function blockMaterial(faceLengthM: number, faceHeightM: number, opacity = 1, kind: MasonryKind = 'cmu'): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: new THREE.Color(MASONRY_BASE[kind]), roughness: 0.95, metalness: 0,
    transparent: opacity < 1, opacity,
  })
  const tex = masonryTexture(kind)
  if (tex) {
    const t = tex.clone(); t.needsUpdate = true
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    // A form panel is 8 ft x 4 ft; a block tile 0.8 m x 0.4 m.
    const tw = kind === 'cast' ? 2.44 : TILE_W_M, th = kind === 'cast' ? 1.22 : TILE_H_M
    t.repeat.set(Math.max(1, faceLengthM / tw), Math.max(1, faceHeightM / th))
    m.map = t
  }
  return m
}

export interface WallFramingOpts {
  /**
   * A DOUBLE STUD WALL: two rows of studs side by side with an air gap between
   * them, framed as one wall. A party wall between suites, and between the
   * suites and the corridor, is built this way so sound has no stud to travel
   * through (Mitchell, 14 Dec 2026). The gap in metres; `thickness` is the
   * whole wall, both rows and the gap.
   */
  doubleGapM?: number
  /** Wall run length, metres. */
  length: number
  /** Wall height, metres (floor to top of the upper top plate). */
  height: number
  /** Wall thickness, metres (stud depth). */
  thickness: number
  /** Stud on-centre spacing, metres. Defaults to 16" OC. */
  spacingM?: number
  /** Framing material — drives colour/finish: tan lumber vs silvery steel. */
  material?: 'wood' | 'steel'
  /** Heavy-duty / exterior steel: threads a cold-rolled carrying channel
   *  through the knockouts. Interior 25ga steel leaves the knockouts empty. */
  heavyDuty?: boolean
  /** Steel gauge ('25'|'20'|'18'|'16'|'12'). Lower = heavier steel → a visibly
   *  beefier stud. Ignored for wood. */
  steelGauge?: string
  /** Top track profile: 'shallow' | 'deep' | 'slotted' (deep slotted-deflection)
   *  | 'double'. The bottom track is always a shallow floor track. Steel only. */
  topTrackStyle?: 'shallow' | 'deep' | 'slotted' | 'double'
  /** Slotted-deflection gap (mm) left between the stud top and the top-track web
   *  so the structure can deflect without loading the wall. Steel only. */
  deflectionGapMm?: number
  /** Lumber colour override. */
  color?: string
  /** 0–1; < 1 renders translucent (used for the ghost preview). */
  opacity?: number
  /** Door/window rough openings to frame into this wall. `centerM` is the
   *  opening centre measured from the wall START (0..length); `widthM` is the
   *  rough-opening width. Studs are dropped through the opening and replaced with
   *  king + jack studs, a header, cripples (and a sill for windows). */
  openings?: WallOpening[]
  /**
   * Cut this wall's headers from a MANUFACTURER'S part instead of the generic
   * LVL the span calls for. A part id from `data/manufacturerParts.ts`.
   *
   * Opt-in and undefined by default: the stock a header comes out of is a
   * specification decision, so nothing starts substituting a maker's beam for
   * the catalogue one on its own. Given a part, the header is drawn as that part
   * — its laminations, its own depth — but only where the real section fits
   * between the opening and the top plate; a beam that overruns the wall is not
   * the maker's beam, so it falls back to the catalogue header.
   */
  headerMemberId?: string
  /** Corner cap-plate lap. At each end that meets a corner, the upper (cap) top
   *  plate either extends OVER the adjoining wall by one framing-member width
   *  ('lap') or is pulled back that far so it receives the neighbour's lapping
   *  cap ('back'). Perpendicular walls take opposite modes, so the two double
   *  top plates overlap and tie the corner. Undefined ends keep a full-length cap
   *  (lower top plate always runs full length and butts at the corner). */
  capLap?: { start?: 'lap' | 'back'; end?: 'lap' | 'back' }
  /**
   * THE WALL ON THE OTHER SIDE OF EACH CORNER (30 Dec 2026). Its depth, in
   * metres along this wall (an angled corner takes more than a square one),
   * and which face of this wall it sits on: +1 is the local +z face, -1 the
   * -z face. The butting wall trims to the through wall's real inside face,
   * the through wall's cap stops short by the butting wall's width, and the
   * through wall's nailer lands at the inside corner on the room side. Left
   * out, the corner is taken as square, the same depth as this wall, on +z.
   */
  cornerOther?: { start?: { depthM: number; side: 1 | -1 }; end?: { depthM: number; side: 1 | -1 } }
  /**
   * Where another wall lands on the FACE of this one — a TEE. Measured from the
   * wall START, in metres, same as an opening's centre.
   *
   * The wall being met carries the pack; the wall arriving just runs into it,
   * the same bargain as a corner. Two studs flank the landing point and a backer
   * turns across behind them, so the arriving wall has something to nail to and
   * the drywall has an edge each side of it. On real panel drawings these are
   * the tees, and they get bigger as the walls they join get bigger.
   */
  tees?: number[]
  /** Per tee, the face of this wall the arriving wall is on (+1 = local +z)
   *  and its thickness in metres. Left out: +z, a 2x4's. */
  teeSides?: Array<1 | -1>
  teeWidths?: number[]
  /**
   * STUD PACKS under point loads — studs nailed up solid where a beam, girder
   * or post above bears on the wall. A 3-pack or a 5-pack is what gets built;
   * on a panel layout they read from above as a solid block in the stud line.
   * Centre measured from the wall START in metres, like a tee.
   */
  packs?: Array<{
    atM: number; studs: number; point?: boolean
    /** A shear wall END POST: framed from this end of the wall in, split round
     *  a tie-down rod or a holdown (services/shearWallEnds), not centred on atM. */
    end?: 'start' | 'end'
    tie?: 'rods' | 'holdowns'
    /** Rod diameter, inches. */
    tieIn?: number
    /** Solid blocking under it, down through the framed floor it stands on. */
    squash?: boolean
  }>
  /** Leave the rods and holdowns out of this one: the second row of a double
   *  party wall, where the first row already carries them. */
  noTies?: boolean
  /**
   * Where another wall arrives on this one's face and laps its cap over it:
   * this cap stops either side. Centre from the wall START, and the arriving
   * wall's thickness, metres.
   */
  teeLaps?: Array<{ atM: number; widthM: number }>
  /**
   * How far this wall's cap runs on past a tee-arrival end, over the lower top
   * plate of the wall it lands on: that wall's thickness. Metres, per end.
   */
  capReach?: { start?: number; end?: number }
  /**
   * Carries load from above (BCBC: anything but a non-loadbearing interior
   * wall). Left out, it does. A partition frames its openings with single
   * studs and no jack (9.23.10.6(3)).
   */
  loadbearing?: boolean
  /**
   * The wall stands on concrete: its bottom plate is a treated sill plate with
   * a seal under it and anchor bolts through it (services/sillSeal).
   */
  onConcrete?: { seal: 'gasket' | 'poly' | 'none' }
  /**
   * An end that dies into the FACE of another wall (a tee arrival) stops at that
   * wall's face, not at its centreline: trim that much off the plates, the end
   * stud and the cap. Metres, per end. Corners don't use this — capLap already
   * says which wall runs through.
   */
  endTrim?: { start?: number; end?: number }
  /**
   * A facet of a CURVED WALL. A bend is not a corner: the run carries on round
   * the arc rather than arriving at right angles, so nothing butts into it and
   * there is no corner post or corner backer at either end.
   */
  bend?: boolean
  /**
   * The stud at this end's break is the one the facet before it stood up — it is
   * in the model already, so this end adds none. A break gets ONE stud rather
   * than one from each side of it.
   */
  sharedStartStud?: boolean
}

/**
 * What a member is on the CUT LIST. Stamped on every mesh that is a piece of
 * stock somebody cuts, with the length it is actually cut to — which is not
 * always the length of the box drawn (a header is drawn once and bought in
 * plies; a steel track is drawn as a web and two legs and is one piece).
 */
export type CutRole =
  | 'bottom plate' | 'top plate' | 'cap plate' | 'track'
  | 'stud' | 'king stud' | 'jack stud' | 'cripple' | 'sill cripple' | 'backer'
  | 'sill' | 'header' | 'blocking' | 'channel'
  | 'squash block'

export interface MemberCut {
  role: CutRole
  /** The stock it comes out of, as the yard says it: '2×6', 'LVL 1-3/4 × 9-1/4'. */
  member: string
  /** Length of ONE piece, metres. */
  lengthM: number
  /** Pieces this mesh stands for — a 3-ply header is one box and three cuts. */
  pieces: number
  /** Stud packs picked out, so the cut list can say where the extra studs went. */
  pack?: boolean
}

export interface WallOpening {
  centerM: number
  widthM: number
  type: 'door' | 'window'
  /** Window sill height (m AFF). Doors ignore it. Defaults to ~0.9m. */
  sillM?: number
  /** Opening height (m). Door ≈ 2.06, window ≈ 1.13 by default. */
  heightM?: number
  /** This hole holds a pocket door frame kit — see PocketKit. */
  pocket?: PocketKit
}

/**
 * A POCKET DOOR FRAME KIT, in its rough opening.
 *
 * The kit comes assembled — its own header with the track, and the pocket
 * already framed in split members with a gap down the middle for the door — and
 * goes into one rough opening (2 × door + 1″) in a single piece. `dir` is which
 * way the pocket runs from the doorway along the wall's +X; `doorW` is the door.
 */
export interface PocketKit {
  dir: 1 | -1
  doorW: number
}

/**
 * Build the stud cage for one wall: 2 bottom plates, 2 top plates, studs at
 * spacing with doubled end posts, and a mid-height blocking row.
 * Returns a THREE.Group the caller positions and rotates.
 */
export function buildWallFraming(opts: WallFramingOpts): THREE.Group {
  if (opts.doubleGapM && opts.doubleGapM > 0 && opts.thickness > opts.doubleGapM + 2 * STUD_WIDTH_M) {
    // Each row is its own full wall (plates, studs, openings, tees, packs),
    // half the depth left after the gap, set to either side of the centre line.
    const row = (opts.thickness - opts.doubleGapM) / 2
    const out = new THREE.Group()
    for (const side of [-1, 1]) {
      const g = buildWallFraming({ ...opts, doubleGapM: undefined, thickness: row, noTies: opts.noTies || side > 0 })
      g.position.z = side * (row + opts.doubleGapM) / 2
      g.userData.partyWallRow = side < 0 ? 'A' : 'B'
      out.add(g)
    }
    return out
  }
  const {
    length,
    height,
    thickness,
    spacingM = STUD_SPACING_M,
    material = 'wood',
    heavyDuty = false,
    steelGauge = '25',
    topTrackStyle = 'deep',
    deflectionGapMm = 0,
    opacity = 1,
    openings = [],
    headerMemberId,
    capLap,
    cornerOther,
    tees = [],
    teeSides = [],
    teeWidths = [],
    packs = [],
    endTrim,
    bend = false,
    sharedStartStud = false,
    loadbearing = true,
    teeLaps = [],
    capReach,
    onConcrete,
  } = opts

  const group = new THREE.Group()
  if (length < 0.02 || height < 0.05) return group

  const steel = material === 'steel'
  // Heavier gauge (lower number) → a visibly beefier stud face.
  const GAUGE_SCALE: Record<string, number> = { '25': 1, '20': 1.06, '18': 1.14, '16': 1.24, '12': 1.42 }
  const studW = steel ? STUD_WIDTH_M * (GAUGE_SCALE[steelGauge] ?? 1) : STUD_WIDTH_M
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.color ?? (steel ? '#d2d6dc' : '#c9a56c')),  // bright galvanized silver
    roughness: steel ? 0.22 : 0.75,
    metalness: steel ? 0.95 : 0.05,
    transparent: opacity < 1,
    opacity,
    // Ghost (semi-transparent) studs must NOT write depth, or the many
    // overlapping thin boxes z-fight and the opening framing "falls apart"
    // depending on camera angle. Opaque (built) walls keep depth writes.
    depthWrite: opacity >= 1,
  })
  // ONE material for everything in the wall that is not lumber: the sill
  // gasket, the anchor bolts, the tie-down rods and holdowns. Galvanised steel
  // and white foam read alike in light grey-white, and one material keeps a
  // merged wall (mergeForDisplay) at two draw calls, not five.
  let hardware: THREE.MeshStandardMaterial | null = null
  const hardwareMat = () => (hardware ??= new THREE.MeshStandardMaterial({
    color: new THREE.Color('#e5e7eb'), roughness: 0.4, metalness: 0.5,
    transparent: opacity < 1, opacity, depthWrite: opacity >= 1,
  }))
  const depth = Math.max(STUD_WIDTH_M, thickness)
  const sizeLabel = thickness >= 0.28 ? '2×12' : thickness >= 0.23 ? '2×10'
    : thickness >= 0.18 ? '2×8' : thickness >= 0.13 ? '2×6' : '2×4'
  // EVERY MEMBER IN A WALL IS NOT A STUD.
  //
  // This label is what the hover nameplate reads out and what the takeoff
  // tallies by, and for a long time it said "2×4 wood stud" on every last mesh
  // in the wall — top plates, blocking, headers, jacks, cripples, and on a steel
  // wall the TRACK. Point at a header, get told it is a stud. Export the takeoff
  // and get one line, "2×4 wood stud × 396", which is not a list anybody can
  // order from. Naming each member costs nothing and is the whole difference
  // between a picture of a wall and a wall you can price.
  // The stock each member is cut from, named the way it is ordered.
  const depthIn = depth / 0.0254
  const STEEL_WEBS: Array<[number, string]> = [[1.625, '1-5/8'], [2.5, '2-1/2'], [3.625, '3-5/8'], [6, '6'], [8, '8']]
  const web = STEEL_WEBS.reduce((b, w) => (Math.abs(w[0] - depthIn) < Math.abs(b[0] - depthIn) ? w : b))[1]
  // Steel says its web as well as its gauge: a 3-5/8" and a 6" stud of the same
  // gauge are different members, and the plate has to say which one you pointed at.
  const memberInfo = (member: string) =>
    steel ? `${web}" ${steelGauge}ga steel ${member}` : `${sizeLabel} ${member}`
  const framingInfo = steel ? memberInfo('stud') : `${sizeLabel} wood stud`
  const studStock = steel ? `${web}" ${steelGauge}ga steel stud` : sizeLabel
  const trackStock = `${web}" ${steelGauge}ga steel track`
  const add = (geo: THREE.BufferGeometry, x: number, y: number, z = 0, info: string = framingInfo, cutAs?: MemberCut) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    m.userData.layer = 'framing'
    m.userData.info = info
    if (cutAs) m.userData.cut = cutAs
    group.add(m)
    return m
  }
  const cut = (role: CutRole, lengthM: number, member = studStock, pieces = 1): MemberCut =>
    ({ role, member, lengthM, pieces })

  const half = length / 2

  // WHERE EACH END ACTUALLY STOPS.
  //
  // The caller extends a wall by half a thickness at every corner, which carries
  // BOTH walls out to the outside face of the building. Only one of them can
  // really go there. The through wall ('lap') runs to the outside face; the wall
  // that butts into it ('back') stops at the through wall's INSIDE face — a full
  // member depth shorter. Left extended, the two walls' plates and end studs sat
  // in the same square of the corner, and every corner was bought twice.
  //
  // The double top plate is what ties them, and it ties by swapping: the through
  // wall's CAP stops short and the butting wall's cap runs over it to the
  // outside face. Lower plate one way, cap the other — that is the lap.
  //
  // A tee arrival (endTrim) stops at the face of the wall it lands on, cap and all.
  // A bend takes no lap: there is no corner arriving at right angles for the
  // plates to tie to, so the chord is plated its whole length.
  const lap = bend ? undefined : capLap
  // The wall across each corner: how deep it is along this one, and its face.
  const otherA = cornerOther?.start?.depthM ?? depth
  const otherB = cornerOther?.end?.depthM ?? depth
  const trimA = (lap?.start === 'back' ? otherA : 0) + (endTrim?.start ?? 0)
  const trimB = (lap?.end === 'back' ? otherB : 0) + (endTrim?.end ?? 0)
  const bodyL = -half + trimA
  const bodyR = half - trimB
  const bodyLen = Math.max(0.02, bodyR - bodyL)
  const bodyX = (bodyL + bodyR) / 2

  // Plates/track differ by material:
  //   Wood  → double bottom plate + double top plate; studs stand BETWEEN them.
  //   Steel → real U-shaped tracks the studs NEST INTO: a shallow floor track
  //           at the bottom (opens up) and a deep / slotted-deflection track at
  //           the top (opens down). The track legs wrap the OUTSIDE of the studs.
  const SHEET_T = 0.012   // rendered sheet thickness of track web + legs
  const studDepth = steel ? Math.max(0.02, depth - 2 * SHEET_T) : depth
  // The stud cage sits between the plates. Studs used to run the full wall
  // height straight through all four plates — invisible, since the plates hide
  // the overlap, and six inches long on every stud a cut list would read.
  let studBottom = PLATE_H_M * 2
  let studTop = height - PLATE_H_M * 2
  // Rough openings are measured from the floor, as the door schedule gives them.
  const floorY = steel ? SHEET_T : 0
  if (steel) {
    const botLegH = 0.032   // shallow floor track legs (~1-1/4")
    const topLegH = topTrackStyle === 'shallow' ? 0.032
      : topTrackStyle === 'slotted' ? 0.076   // deep slotted-deflection track
      : 0.064                                  // standard deep-leg track
    const legZ = depth / 2 - SHEET_T / 2
    // Bottom track — web on the floor, two legs rising (channel opens up).
    // One piece of track: the cut rides on the web, not the legs.
    add(new THREE.BoxGeometry(bodyLen, SHEET_T, depth), bodyX, SHEET_T / 2, 0, memberInfo('floor track'), cut('track', bodyLen, trackStock))
    add(new THREE.BoxGeometry(bodyLen, botLegH, SHEET_T), bodyX, SHEET_T + botLegH / 2, legZ, memberInfo('floor track'))
    add(new THREE.BoxGeometry(bodyLen, botLegH, SHEET_T), bodyX, SHEET_T + botLegH / 2, -legZ, memberInfo('floor track'))
    // Top track — web at the ceiling, two legs descending (channel opens down).
    add(new THREE.BoxGeometry(bodyLen, SHEET_T, depth), bodyX, height - SHEET_T / 2, 0, memberInfo('top track'), cut('track', bodyLen, trackStock))
    add(new THREE.BoxGeometry(bodyLen, topLegH, SHEET_T), bodyX, height - SHEET_T - topLegH / 2, legZ, memberInfo('top track'))
    add(new THREE.BoxGeometry(bodyLen, topLegH, SHEET_T), bodyX, height - SHEET_T - topLegH / 2, -legZ, memberInfo('top track'))
    // Studs seat on the bottom-track web and rise to just under the top-track
    // web; a slotted track leaves a deflection gap so the stud isn't pinned.
    studBottom = SHEET_T
    studTop = height - SHEET_T - deflectionGapMm / 1000
  } else {
    // PLATES COME IN STOCK LENGTHS, AND THE JOINTS ARE STAGGERED.
    //
    // A plate longer than a 16' stick is spliced, each joint breaking on a
    // layout line. BCBC 9.23.11.3: "Joints in the top plates of loadbearing
    // walls shall be staggered not less than one stud spacing", so the cap's
    // joints are held 4' (on layout) off the lower top plate's, and the second
    // bottom plate's off the first. Each piece goes on the cut list as cut.
    const staggerM = Math.max(spacingM, Math.round(1.2192 / spacingM) * spacingM)
    const plateRun = (a: number, b: number, stagger: boolean): Array<[number, number]> => {
      const out: Array<[number, number]> = []
      let at = a
      let first = true
      while (b - at > PLATE_STOCK_M + 1e-6) {
        const limit = at + (first && stagger ? PLATE_STOCK_M - staggerM : PLATE_STOCK_M)
        let j = -half + Math.floor((limit + half) / spacingM + 1e-9) * spacingM
        if (j <= at + 0.3) j = limit
        out.push([at, j])
        at = j
        first = false
      }
      out.push([at, b])
      return out
    }
    const plate = (a: number, b: number, y: number, info: string, role: CutRole, stock = studStock) => {
      const len = Math.max(0.02, b - a)
      add(new THREE.BoxGeometry(len, PLATE_H_M, depth), (a + b) / 2, y, 0, memberInfo(info), cut(role, len, stock))
    }
    // On concrete the bottom plate is the SILL PLATE: treated, on a seal,
    // bolted down (services/sillSeal, BCBC 9.23.7, 9.23.2.3, 9.23.6.1).
    for (const [a, b] of plateRun(bodyL, bodyR, false)) {
      plate(a, b, PLATE_H_M / 2, onConcrete ? 'PT bottom plate on the concrete' : 'bottom plate', 'bottom plate', onConcrete ? `${sizeLabel} PT` : studStock) // sole plate
    }
    if (onConcrete && onConcrete.seal !== 'none') {
      const gasket = onConcrete.seal === 'gasket'
      // A hair wider than the plate so the white line shows along both faces.
      const m = new THREE.Mesh(new THREE.BoxGeometry(bodyLen, GASKET_T_M, depth + 0.006), hardwareMat())
      m.position.set(bodyX, GASKET_T_M / 2 + 0.0004, 0)
      m.userData.layer = 'framing'
      m.userData.info = gasket
        ? `Sill gasket, ${gasketWidthIn(depth)}" white foam roll (seals the sill to the concrete, BCBC 9.23.7)`
        : '6 mil poly under the sill plate, caulked (BCBC 9.23.2.3, 9.23.7)'
      group.add(m)
    }
    // THE SECOND BOTTOM PLATE IS ON PURPOSE. Mitchell, 20 Dec 2026: on multi-
    // family "they pour everything" after the walls are framed, a levelling
    // topping about 1.5" thick over the subfloor, "and you're still left with
    // 1 plate". That topping is gypsum floor underlayment (Gyp-Crete,
    // Levelrock), poured 3/4" to 1-1/2" deep, usually after the walls are up
    // (Maxxon Procedures Guide, pp. 5-8; USG multifamily floors guide, p. 4).
    // So the lower plate ends up in the pour and the upper one stays clear for
    // the drywall and the base.
    for (const [a, b] of plateRun(bodyL, bodyR, true)) plate(a, b, PLATE_H_M * 1.5, 'bottom plate, second: stays above the floor topping', 'bottom plate') // 2nd bottom plate
    for (const [a, b] of plateRun(bodyL, bodyR, false)) plate(a, b, height - PLATE_H_M * 1.5, 'top plate', 'top plate') // lower top plate
    // Upper (cap) plate — see WHERE EACH END ACTUALLY STOPS above. Measured from
    // the extended end, which already sits on the outside face of the building,
    // so a lapping cap is simply full length and nothing projects past the line.
    let capL = -half + (endTrim?.start ?? 0) - (capReach?.start ?? 0)
    let capR = half - (endTrim?.end ?? 0) + (capReach?.end ?? 0)
    if (lap?.start === 'lap') capL += otherA
    if (lap?.end === 'lap') capR -= otherB
    // TEES ARE LAPPED TOO (BCBC 9.23.11.4(2): top plates "lapped or otherwise
    // tied at corners and intersecting walls"). Where a wall arrives on this
    // one's face, this cap stops either side of it and the arriving wall's cap
    // runs over this wall's lower top plate to the far face, the same bargain
    // as a corner. The arriving wall's half is `capReach`.
    const capRuns: Array<[number, number]> = []
    let from = capL
    for (const g of [...teeLaps].sort((p, q) => p.atM - q.atM)) {
      const lo = g.atM - half - g.widthM / 2, hi = g.atM - half + g.widthM / 2
      if (hi <= from || lo >= capR) continue
      if (lo - from > 0.02) capRuns.push([from, lo])
      from = Math.max(from, hi)
    }
    if (capR - from > 0.02) capRuns.push([from, capR])
    for (const [a0, b0] of capRuns) for (const [a, b] of plateRun(a0, b0, a0 === capL)) plate(a, b, height - PLATE_H_M / 2, 'cap plate', 'cap plate')
  }

  const studH = Math.max(0.02, studTop - studBottom)
  const studY = studBottom + studH / 2
  const studGeo = new THREE.BoxGeometry(studW, studH, studDepth)

  // Rough openings, mapped to local-centred X and clamped to the wall. Only
  // openings that fully fit (with a stud-pack margin at each end) are framed.
  const ops = openings
    .map((o) => ({ type: o.type, x: o.centerM - half, w: Math.min(o.widthM, length - 0.2), sillM: o.sillM, heightM: o.heightM, pocket: o.pocket }))
    .filter((o) => o.w > 0.1 && o.x - o.w / 2 > bodyL + studW * 2 && o.x + o.w / 2 < bodyR - studW * 2)
  // A regular stud / blocking span is "in the clear" (dropped) if it falls inside
  // an opening's rough span — king/jack studs are added back at the edges.
  const inClear = (x: number) => ops.some((o) => x > o.x - o.w / 2 - studW * 0.5 && x < o.x + o.w / 2 + studW * 0.5)

  // LAYOUT IS PULLED FROM THE OUTSIDE FACE, THE WAY A TAPE IS.
  //
  // The end stud sits FLUSH with the end of the wall, and every field stud's
  // centre lands a whole spacing in from that face — so at 16" OC a 4' sheet
  // breaks on the centre of the third stud and the next sheet has half a stud
  // to land on. That is the whole reason the layout is pulled from one end.
  //
  // This used to run `for (x = -half; x < half; x += spacing)`, which centres a
  // stud ON the end of the wall — half of it hanging out past the corner — and
  // puts every field stud half a stud width off where the tape says. Same
  // spacing, wrong datum: the studs were 3/4" out all the way along, and a sheet
  // edge landed on the edge of a stud instead of its centre.
  //
  // A butting wall's end stud moves in with its plates, but its layout still
  // pulls from the outside face of the building: that is where the sheathing starts.
  const endA = bodyL + studW / 2
  const endB = bodyR - studW / 2
  // A shared break belongs to the facet before this one, so this end starts no
  // stud there — the joint carries one, not two.
  const xs: number[] = sharedStartStud ? [endB] : [endA, endB]
  // Which of those positions are PACK studs — ends, corner posts, either side of
  // a tee. They keep the plain "stud" label (the takeoff counts studs), and are
  // marked separately so the member colours can draw them the way a panel
  // layout does: the packs picked out from the field.
  const packKeys = new Set<number>(xs.map((x) => Math.round(x * 1000)))
  for (let d = spacingM; d < length - studW; d += spacingM) {
    // EXACT, not rounded to the millimetre: the claim is that a stud centre is
    // one spacing from the face, and 16" is 0.4064 m, not 0.406. The dedupe
    // below still keys on millimetres, which is all that rounding was for.
    const x = -half + d
    // Don't stack a field stud on an end stud, or put one past a trimmed end.
    if (x < (sharedStartStud ? bodyL + studW : endA + studW) || x > endB - studW) continue
    xs.push(x)
  }
  // END PACKS — and a real CORNER where two walls meet.
  //
  // A carpenter frames a corner ONCE. The wall that butts in does NOT double
  // up: it brings one end stud, which nails to the through wall. The through
  // wall carries the corner, and the corner has one job besides holding the
  // wall up: put wood at the INSIDE corner, where both walls' drywall ends and
  // where the butting wall's end stud lands. That point is the butting wall's
  // depth in from the outside, so it moves with the wall: 3-1/2" for a 2x4,
  // 5-1/2" for a 2x6.
  //
  // So the through wall gets its end stud at the outside, a NAILER turned flat
  // on the room-side face from there to just past the inside corner, and a
  // stud behind the nailer's far edge that it nails to and the field drywall
  // starts on. Three members, none of them sharing space (30 Dec 2026: the old
  // post put its backer inside both studs, always on the same face of the
  // wall, and stopped short of the inside corner of a 2x6).
  //
  // capLap says which wall is which at each end: 'lap' runs through, 'back'
  // butts into it. Same signal, so the plates and the studs agree.
  const endInset = studW * 1.5
  // Stretches a corner or a tee has framed: a field stud landing in one is
  // dropped rather than standing inside the nailer or against a pack stud.
  const reserved: Array<[number, number]> = []
  const cornerPost = (endX: number, sign: 1 | -1, role: 'lap' | 'back' | undefined, other: number, side: 1 | -1) => {
    if (role === 'back') return          // butts into the other wall's corner
    if (role !== 'lap') {
      // A free end: the doubled stud of an ordinary end pack.
      xs.push(endX + sign * endInset)
      packKeys.add(Math.round((endX + sign * endInset) * 1000))
      return
    }
    // The nailer, flat on the room face: from the end stud to past the inside
    // corner, which is `other` in from the outside face.
    const nailW = Math.max(other - studW + NAILER_PAST_M, studW)
    const nailX = endX + sign * (studW + nailW / 2)
    const nailZ = side * (studDepth - studW) / 2
    add(
      new THREE.BoxGeometry(nailW, studH, studW),
      nailX, studY, nailZ, memberInfo('corner nailer'), cut('backer', studH),
    )
    // The stud the nailer's far edge lands on.
    const behind = endX + sign * (studW + nailW + studW / 2)
    xs.push(behind)
    packKeys.add(Math.round(behind * 1000))
    const far = behind + sign * studW
    reserved.push(sign > 0 ? [endX, far] : [far, endX])
  }
  if (!bend) {
    cornerPost(bodyL, 1, lap?.start, otherA, cornerOther?.start?.side ?? 1)
    cornerPost(bodyR, -1, lap?.end, otherB, cornerOther?.end?.side ?? 1)
  }

  // TEES — where another wall lands on the face of this one.
  //
  // Ladder blocking is the advanced-framing answer and is rare on real jobs;
  // what gets built is a pack: studs either side of where the partition arrives
  // plus a nailer between them. Skipped at the ends (that is a corner, already
  // packed) and inside a rough opening (nothing to nail to there anyway).
  tees.forEach((tm, ti) => {
    const x = tm - half
    // The studs either side stand where the arriving wall's faces are, so the
    // drywall on this wall has wood at each edge of it: a 2x6 partition gets
    // its studs further apart than a 2x4 (30 Dec 2026).
    const arriving = teeWidths[ti] ?? TEE_DEFAULT_W_M
    const off = Math.max(studW, arriving / 2 - 0.00635)
    const side = teeSides[ti] ?? 1
    if (Math.abs(x - endA) < studW * 2 || Math.abs(x - endB) < studW * 2) return
    // NOT skipped for landing in an opening. A partition cannot land in a
    // doorway on site, so a tee that reads as "inside an opening" means the
    // opening was assigned loosely, not that the pack is unwanted — and
    // dropping it silently is how this first came back with no pack at all
    // while every unit test passed.
    if (inClear(x)) return
    xs.push(x - off, x + off)
    packKeys.add(Math.round((x - off) * 1000)); packKeys.add(Math.round((x + off) * 1000))
    reserved.push([x - off - studW, x + off + studW])
    // The backer, on the face the arriving wall lands on.
    add(
      new THREE.BoxGeometry(studW, studH, studW),
      x, studY, side * (studDepth - studW) / 2, memberInfo('tee backer'), cut('backer', studH),
    )
  })

  // STUD PACKS — n studs side by side, centred where the load comes down.
  // Clamped inside the wall, never through a rough opening (the opening's own
  // kings and jacks carry there), and any field stud they land on is taken out
  // rather than doubled up.
  // Packs under a point load are told apart from corners and tees, so the
  // member colours can draw the load path on its own.
  const pointKeys = new Set<number>()
  const endPostKeys = new Set<number>()
  // Where each pack's studs ended up, so the squash blocks below can sit under them.
  const squashUnder: Array<{ lo: number; hi: number; member: 'point' | 'endpost' }> = []
  const ties: Array<{ x: number; tie: 'rods' | 'holdowns'; tieIn: number; dir: 1 | -1 }> = []
  for (const pk of packs) {
    if (pk.end && !steel) {
      // SHEAR WALL END POST (services/shearWallEnds, CWC Lateral Design Example
      // App. C3): up to three studs at the outer end, a 6" clear gap for the
      // rod, the rest inboard. Pulled from the end stud the wall already has,
      // so a corner post's studs are counted in it, not doubled beside it.
      const n = Math.max(2, Math.min(20, Math.round(pk.studs)))
      const { outer, inner } = splitEndPost(n)
      const dir: 1 | -1 = pk.end === 'start' ? 1 : -1
      const e = pk.end === 'start' ? endA : endB
      const at: number[] = []
      for (let k = 0; k < outer; k++) at.push(e + dir * k * studW)
      // A rod stands in a 6" gap between the halves; a holdown bolts to the
      // face of a solid post, so the post has no gap.
      const gap = pk.tie === 'holdowns' ? 0 : ROD_GAP_M
      const firstInner = e + dir * ((outer - 1) * studW + studW + gap)
      for (let k = 0; k < inner; k++) at.push(firstInner + dir * k * studW)
      const lo = Math.min(...at) - studW / 2, hi = Math.max(...at) + studW / 2
      // A window or door right at the end: the engineer moves the post to the
      // side of the opening. Not guessed here; the wall card keeps the pack.
      if (ops.some((o) => hi > o.x - o.w / 2 - studW * 2 && lo < o.x + o.w / 2 + studW * 2)) continue
      for (let i = xs.length - 1; i >= 0; i--) {
        if (xs[i] > lo - studW / 2 && xs[i] < hi + studW / 2 && !packKeys.has(Math.round(xs[i] * 1000))) xs.splice(i, 1)
      }
      for (const x of at) {
        xs.push(x)
        packKeys.add(Math.round(x * 1000))
        endPostKeys.add(Math.round(x * 1000))
      }
      if (pk.squash) squashUnder.push({ lo, hi, member: 'endpost' })
      if (pk.tie && !opts.noTies) {
        const x = pk.tie === 'rods' ? e + dir * ((outer - 0.5) * studW + ROD_GAP_M / 2) : e + dir * ((n - 0.5) * studW + 0.032)
        ties.push({ x, tie: pk.tie, tieIn: pk.tieIn ?? 0.75, dir })
      }
      continue
    }
    if (pk.end) continue
    const n = Math.max(2, Math.min(7, Math.round(pk.studs)))
    const span = n * studW
    const c = Math.max(bodyL + span / 2, Math.min(bodyR - span / 2, pk.atM - half))
    const lo = c - span / 2
    const hi = c + span / 2
    if (ops.some((o) => hi > o.x - o.w / 2 - studW * 2 && lo < o.x + o.w / 2 + studW * 2)) continue
    for (let i = xs.length - 1; i >= 0; i--) {
      if (xs[i] > lo - studW / 2 && xs[i] < hi + studW / 2 && !packKeys.has(Math.round(xs[i] * 1000))) xs.splice(i, 1)
    }
    for (let k = 0; k < n; k++) {
      const x = lo + studW / 2 + k * studW
      xs.push(x)
      packKeys.add(Math.round(x * 1000))
      if (pk.point) pointKeys.add(Math.round(x * 1000))
    }
    if (pk.squash && !steel) squashUnder.push({ lo, hi, member: 'point' })
  }

  const seen = new Set<number>()
  for (const x of xs) {
    const key = Math.round(x * 1000)
    if (seen.has(key)) continue
    seen.add(key)
    if (inClear(x)) continue   // no studs through a rough opening
    const isPack = packKeys.has(key)
    if (!isPack && reserved.some(([lo, hi]) => x > lo + 1e-6 && x < hi - 1e-6)) continue
    const stud = add(studGeo, Math.max(-half, Math.min(half, x)), studY, 0, framingInfo, { ...cut('stud', studH), pack: isPack })
    if (isPack) stud.userData.member = endPostKeys.has(key) ? 'endpost' : pointKeys.has(key) ? 'point' : 'pack'
  }

  // SQUASH BLOCKS — where a pack crosses a framed floor. The load comes down
  // the pack, through the floor and into the pack below; without blocking it
  // would bear on the edge of a rim or the top flange of a joist. Solid lumber
  // the width of the pack, the floor's depth, standing on end under it, so the
  // load stays on end grain all the way down (STRUCTURE, "To Align or Not to
  // Align": stacked framing is the direct load path; anything else needs a
  // transfer member in the floor depth).
  for (const sq of squashUnder) {
    const h = FLOOR_ASSEMBLY_H - SUBFLOOR_T
    const w = sq.hi - sq.lo
    const blk = add(
      new THREE.BoxGeometry(w, h, studDepth), (sq.lo + sq.hi) / 2, -SUBFLOOR_T - h / 2, 0,
      memberInfo('squash block'), cut('squash block', h, studStock, Math.max(1, Math.round(w / studW))),
    )
    blk.userData.member = sq.member
  }

  // THE TIE-DOWN — a steel rod standing in the gap of the end post, the full
  // storey and down through the floor to the coupler on the rod below; or a
  // holdown bolted to the inboard face of the post with its anchor rod going
  // down through the floor. Steel, so the colour key shows it apart from wood.
  if (ties.length) {
    // Hardware, not lumber: named on hover, kept off the lumber cut list.
    const addSteel = (geo: THREE.BufferGeometry, x: number, y: number, z: number, info: string) => {
      const m = new THREE.Mesh(geo, hardwareMat())
      m.position.set(x, y, z)
      m.castShadow = true
      m.userData.layer = 'framing'
      m.userData.info = info
      m.userData.member = 'tie'
      group.add(m)
      return m
    }
    const below = FLOOR_ASSEMBLY_H
    for (const t of ties) {
      const r = (t.tieIn * 0.0254) / 2
      if (t.tie === 'rods') {
        const len = height + below
        addSteel(new THREE.CylinderGeometry(r, r, len, 12), t.x, height - len / 2, 0,
          `${t.tieIn}" tie-down rod, continuous to the slab, coupler at each floor`)
        // The bearing plate and take-up nut on the top plate, where the rod pulls.
        addSteel(new THREE.BoxGeometry(ROD_GAP_M * 0.9, 0.012, Math.min(studDepth, 0.14)), t.x, height + 0.006, 0,
          'Bearing plate and shrinkage take-up device (EGBC mid-rise 3.5.2(l))')
      } else {
        // Holdown on the inboard face of the post, its anchor rod down through
        // the floor to the post below.
        const hx = t.x
        addSteel(new THREE.BoxGeometry(0.064, 0.38, Math.min(studDepth, 0.09)), hx, studBottom + 0.19, 0,
          opts.onConcrete ? 'Holdown, its anchor set in the concrete' : 'Holdown, its anchor rod down through the floor to the post or foundation below')
        const len = below + 0.25
        addSteel(new THREE.CylinderGeometry(r, r, len, 10), hx, studBottom + 0.25 - len / 2, 0,
          `${t.tieIn}" holdown anchor rod`)
      }
    }
  }

  const ordered = [...seen].map((k) => k / 1000).sort((a, b) => a - b)
  const midY = studBottom + studH / 2

  // ANCHOR BOLTS through the sill plate: 1/2", one near each end and none
  // more than 2.4 m apart (BCBC 9.23.6.1), 100 mm into the concrete, a nut
  // and washer on top. Kept out of doorways, and set in the bay beside a stud
  // rather than under it, where the nut can be reached.
  if (onConcrete && !steel) {
    const inDoor = (x: number) => ops.some((o) => o.type === 'door' && Math.abs(x - o.x) < o.w / 2 + studW)
    const shankTop = studBottom + 0.012
    const shankLen = shankTop + 0.1
    for (let x of anchorBoltsAlong(bodyL, bodyR, inDoor)) {
      const hit = ordered.find((sx) => Math.abs(sx - x) < studW)
      if (hit !== undefined) x = hit + (x >= hit ? 1 : -1) * (studW / 2 + 0.03)
      const shank = new THREE.Mesh(new THREE.CylinderGeometry(ANCHOR_DIA_M / 2, ANCHOR_DIA_M / 2, shankLen, 10), hardwareMat())
      shank.position.set(x, shankTop - shankLen / 2, 0)
      shank.userData.layer = 'framing'
      shank.userData.info = '1/2" anchor bolt, 100 mm into the concrete, nut and washer (BCBC 9.23.6.1)'
      group.add(shank)
      const washer = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.005, 0.05), hardwareMat())
      washer.position.set(x, studBottom + 0.0025, 0)
      washer.userData.layer = 'framing'
      washer.userData.info = shank.userData.info
      group.add(washer)
    }
  }
  if (steel) {
    // Steel studs are punched with knockouts at 2', 4' and 6'. A cold-rolled
    // carrying channel runs through them ONLY on heavy-duty / exterior walls;
    // typical interior 25ga leaves them empty. No wood blocking.
    const koMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#0b0f17'), roughness: 1, metalness: 0,
      transparent: opacity < 1, opacity,
    })
    const koGeo = new THREE.CylinderGeometry(studW * 0.32, studW * 0.32, studDepth + 0.006, 10)
    const koHeights = [0.610, 1.219, 1.829, 2.438].filter((h) => h > studBottom + 0.05 && h < studTop - 0.05)
    for (const x of ordered) {
      for (const h of koHeights) {
        const m = new THREE.Mesh(koGeo, koMat)
        m.position.set(x, h, 0)
        m.rotation.x = Math.PI / 2  // bore through the web (along depth)
        m.userData.layer = 'framing'
        group.add(m)
      }
    }
    if (heavyDuty) {
      // Cold-rolled carrying channel runs through the knockouts at 4' and 8'.
      for (const h of [1.219, 2.438].filter((y) => y > studBottom + 0.05 && y < studTop - 0.05)) {
        add(new THREE.BoxGeometry(bodyLen, studW * 0.7, studDepth * 0.55), bodyX, h, 0, memberInfo('carrying channel'),
          cut('channel', bodyLen, '1-1/2" cold-rolled channel'))
      }
    }
  } else {
    // Wood: solid blocking between consecutive studs at mid-height.
    //
    // NOT between the studs of a pack. The floor used to be 40mm, which is a
    // stud's own width, so every corner post, tee and point-load pack threw off
    // an inch-and-three-quarter offcut — and the cut list dutifully listed
    // "Blocking 1-3/4" × 1". Nobody cuts those: studs nailed up solid have
    // nothing to block. 150mm (6") is the narrowest gap worth a block.
    //
    // STAGGERED, one up and one down. Mitchell, 20 Dec 2026: "That blocking is
    // usually staggered also." In a straight row the stud between two blocks
    // has a block end on both faces at the same height, so only one of them
    // can be end-nailed and the other gets toe-nailed. Stepped a block's depth
    // up and down bay by bay, each block's ends can be nailed straight through
    // the stud from both sides (twoflatremade.com, "Blocking Installation":
    // "staggered so we could end nail from both sides"; the same is drawn for
    // floor blocking in "Blocking (construction)", "displaced alternately to
    // allow nailing through their ends").
    const BLOCK_MIN_M = 0.15
    let bay = 0
    for (let i = 0; i < ordered.length - 1; i++) {
      const gap = ordered[i + 1] - ordered[i]
      const span = gap - STUD_WIDTH_M
      if (span < BLOCK_MIN_M) continue
      const mid = (ordered[i] + ordered[i + 1]) / 2
      if (inClear(mid)) continue   // no blocking across a rough opening
      const step = (bay++ % 2 === 0 ? -1 : 1) * STUD_WIDTH_M / 2
      add(new THREE.BoxGeometry(span, STUD_WIDTH_M, depth), mid, midY + step, 0, memberInfo('blocking'), cut('blocking', span))
    }
    // FIRE BLOCKS IN A TALL WALL. BCBC 9.10.16.2: a wall's concealed spaces are
    // blocked at each floor level and at no more than 3 m vertically; in a
    // platform-framed storey the plates do it. A wall run through more than one
    // storey (balloon framed: a stairwell, a two-storey foyer) has no plates
    // part way up, so it gets rows of solid 38 mm lumber (9.10.16.3) every 3 m,
    // none of the spaces taller than that. In line and full depth, to
    // close the bay.
    const FIRE_BLOCK_MAX_M = 3.0
    for (let k = 1; studBottom + k * FIRE_BLOCK_MAX_M < studTop - 0.05; k++) {
      let y = studBottom + k * FIRE_BLOCK_MAX_M - STUD_WIDTH_M / 2
      // Clear of the mid-height row; lower keeps every space under 3 m.
      if (Math.abs(y - midY) < STUD_WIDTH_M * 1.5) y = midY - STUD_WIDTH_M * 1.5
      for (let i = 0; i < ordered.length - 1; i++) {
        const span = ordered[i + 1] - ordered[i] - STUD_WIDTH_M
        if (span < 0.03) continue
        const mid = (ordered[i] + ordered[i + 1]) / 2
        if (inClear(mid)) continue
        add(new THREE.BoxGeometry(span, STUD_WIDTH_M, depth), mid, y, 0, memberInfo('fire blocking'), cut('blocking', span))
      }
    }
  }

  // ── Rough-opening framing: king + jack studs, header, cripples, sill ────────
  // Modelled like a real rough opening so placing a door/window reads as "frame
  // the opening first" — exactly how it'd be built on site.
  //
  // HEADERS ARE BOUGHT IN PLIES. A wood header is 1-3/4" LVL plied up to fill
  // the wall: two in a 2×4, three in a 2×6, four in a 2×8. Drawn as one block,
  // cut as that many pieces. The DEPTH follows the span (lvlHeaderFor): a
  // closet door and a 16-ft garage door do not get the same header.
  const headerPlies = steel ? 2 : Math.max(1, Math.floor(studDepth / 0.0254 / 1.75 + 1e-6))
  // CRIPPLES STAY ON LAYOUT. Above a header and under a sill they stand where
  // the field studs would have, pulled from the same face, so the sheathing and
  // the drywall land on them like on any other stud. They used to be spaced off
  // the edge of the opening, which put every one of them off the tape.
  const layoutIn = (lo: number, hi: number): number[] => {
    const out: number[] = []
    for (let d = spacingM; d < length; d += spacingM) {
      const x = -half + d
      if (x > lo + studW / 2 && x < hi - studW / 2) out.push(x)
    }
    return out
  }
  for (const op of ops) {
    const isDoor = op.type === 'door'
    const hw = op.w / 2
    // Rough-opening bottom (floor for doors, sill for windows) and top, from the
    // opening's own sill/height, clamped so low ceilings still frame sanely.
    const sill = isDoor ? 0 : (op.sillM ?? 0.9)
    const oh = op.heightM ?? (isDoor ? 2.06 : 1.13)
    const roBot = isDoor ? floorY : Math.min(floorY + sill, studTop - studW - 0.3)
    const roTop = Math.min(roBot + oh, studTop - studW)
    // Wood openings get an LVL header as deep as the span asks for; steel keeps
    // the slimmer box beam. Never deeper than the room between the opening and
    // the top plate — the cut list still names the stock the span calls for.
    const lvl = lvlHeaderFor(op.w)
    const headerStock = steel ? studStock : `LVL 1-3/4 × ${lvl.label}`
    const headerDepth = steel ? 0.18 : Math.max(0.05, Math.min(lvl.depthM, studTop - roTop))

    // JACKS AND KINGS BY SPAN — see jacksPerEnd / kingsPerEnd. The jacks stack
    // outward from the opening edge and the kings stand outboard of them all, so
    // a wide opening grows its bearing instead of framing like a closet door.
    const nJacks = jacksPerEnd(op.w, loadbearing)
    const nKings = kingsPerEnd(op.w)

    // Jack studs — carry the header, from the bottom plate up to the header.
    const jackH = Math.max(0.05, roTop - studBottom)
    const jackGeo = new THREE.BoxGeometry(studW, jackH, studDepth)
    for (const s of [-1, 1]) {
      for (let j = 0; j < nJacks; j++) {
        add(jackGeo, op.x + s * (hw + studW * (0.5 + j)), studBottom + jackH / 2, 0, memberInfo('jack stud'), cut('jack stud', jackH))
      }
    }

    // King studs — full stud length, outboard of the jacks.
    for (const s of [-1, 1]) {
      for (let k = 0; k < nKings; k++) {
        add(studGeo, op.x + s * (hw + studW * (nJacks + 0.5 + k)), studY, 0, memberInfo('king stud'), cut('king stud', studH))
      }
    }

    // Header spanning the opening and bearing on every jack under it.
    const headerLen = op.w + studW * 2 * nJacks
    // A header cut from a maker's part is DRAWN as that part: one box per
    // lamination with a glue line between, so the beam reads as a Nordic Lam
    // rather than as another tan box. The cut is stamped on every ply, or the
    // takeoff loses the header the moment it becomes a real product.
    const brandPart = !steel && headerMemberId ? getManufacturerPart(headerMemberId) : null
    const brandModel = brandPart ? buildPartModel(brandPart, { lengthM: headerLen }) : null
    if (brandModel && roTop + brandModel.depthM <= studTop + 1e-6) {
      const brandStock = getMember(brandPart!.memberId)?.name ?? brandPart!.product
      for (const ply of brandModel.group.children) {
        ply.userData.cut = cut('header', headerLen, brandStock, headerPlies)
      }
      brandModel.group.position.set(op.x, roTop, 0)
      group.add(brandModel.group)
    } else {
      add(new THREE.BoxGeometry(headerLen, headerDepth, studDepth), op.x, roTop + headerDepth / 2, 0,
        steel ? memberInfo('box-beam header') : 'LVL header', cut('header', headerLen, headerStock, headerPlies))
    }

    // Cripple studs above the header up to the top plate/track.
    const cripBot = roTop + headerDepth
    if (studTop - cripBot > 0.05) {
      const ch = studTop - cripBot
      const cripGeo = new THREE.BoxGeometry(studW, ch, studDepth)
      for (const cx of layoutIn(op.x - hw, op.x + hw)) add(cripGeo, cx, cripBot + ch / 2, 0, memberInfo('short stud'), cut('cripple', ch))
    }

    // THE POCKET KIT, standing in the hole. It is bought, not cut, so none of
    // it goes on the cut list — every piece names the kit instead. Drawn the
    // way it goes in: the kit header and track across the whole opening under
    // the LVL, and over the pocket, split members on both faces with the door's
    // gap down the middle, so nothing can snag the door as it slides. Drywall
    // screws into those slats must be short enough to stay out of that gap.
    if (op.pocket && isDoor && !steel) {
      const kitInfo = `Pocket door frame kit — ${Math.round(op.pocket.doorW / 0.0254)}" door`
      const dir = op.pocket.dir
      const kitHeadH = 0.045
      add(new THREE.BoxGeometry(op.w, kitHeadH, studDepth), op.x, roTop - kitHeadH / 2, 0, kitInfo)
      const gap = Math.min(0.05, studDepth * 0.5)              // the door's slot
      const faceD = Math.max(0.006, (studDepth - gap) / 2)     // each split member
      const faceZ = gap / 2 + faceD / 2
      const pocketA = op.x - dir * hw + dir * op.pocket.doorW   // where the door enters
      const pocketB = op.x + dir * hw                           // the back of the pocket
      const pLen = Math.abs(pocketB - pocketA)
      const pMid = (pocketA + pocketB) / 2
      const kitTop = roTop - kitHeadH
      if (pLen > 0.1) {
        // The split jamb at the pocket's mouth, both faces.
        const jambH = kitTop - studBottom
        for (const z of [-faceZ, faceZ]) {
          add(new THREE.BoxGeometry(studW, jambH, faceD), pocketA + dir * studW / 2, studBottom + jambH / 2, z, kitInfo)
        }
        // Horizontal slats up the pocket, both faces, about every 16".
        const slatH = 0.038
        for (let y = studBottom + 0.3; y < kitTop - 0.15; y += 0.406) {
          for (const z of [-faceZ, faceZ]) {
            add(new THREE.BoxGeometry(pLen, slatH, faceD), pMid, y, z, kitInfo)
          }
        }
      }
    }

    // Windows also get a sill + cripples down to the bottom plate. The sill fits
    // BETWEEN the jacks, so it is cut to the rough-opening width.
    if (!isDoor) {
      add(new THREE.BoxGeometry(op.w, studW, studDepth), op.x, roBot - studW / 2, 0, memberInfo('sill plate'), cut('sill', op.w))
      const sbH = roBot - studW - studBottom
      if (sbH > 0.05) {
        const sillGeo = new THREE.BoxGeometry(studW, sbH, studDepth)
        for (const cx of layoutIn(op.x - hw, op.x + hw)) add(sillGeo, cx, studBottom + sbH / 2, 0, memberInfo('short stud under the sill'), cut('sill cripple', sbH))
      }
    }
  }

  return group
}

// ── Drywall boarding ─────────────────────────────────────────────────────────

// ── Masonry (CMU/brick) wall with openings ──────────────────────────────────

/**
 * Solid block/brick wall built as segments AROUND any door/window openings —
 * full-height piers between openings, a lintel course above each opening, and a
 * sill course below windows — so doors/windows cut a real hole through masonry
 * (which has no studs to frame). Centred on origin along X like buildWallFraming.
 */
export function buildMasonryWall(opts: {
  length: number; height: number; thickness: number
  openings?: WallOpening[]; opacity?: number; kind?: MasonryKind
}): THREE.Group {
  const { length, height, thickness, openings = [], opacity = 1, kind = 'cmu' } = opts
  const g = new THREE.Group()
  if (length < 0.05 || height < 0.05) return g
  const depth = Math.max(0.05, thickness)
  const half = length / 2
  const add = (w: number, h: number, cx: number, cy: number) => {
    if (w < 0.02 || h < 0.02) return
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, depth), blockMaterial(w, h, opacity, kind))
    m.position.set(cx, cy, 0)
    m.castShadow = true
    m.receiveShadow = true
    m.userData.layer = 'walls'
    g.add(m)
  }

  const ops = openings
    .map((o) => {
      const x = o.centerM - half
      const w = Math.min(o.widthM, length)
      const isDoor = o.type === 'door'
      const sill = isDoor ? 0 : (o.sillM ?? 0.9)
      const oh = o.heightM ?? (isDoor ? 2.06 : 1.13)
      const roBot = isDoor ? 0 : Math.min(sill, height - 0.3)
      const roTop = Math.min(roBot + oh, height - 0.05)
      return { x0: x - w / 2, x1: x + w / 2, roBot, roTop }
    })
    .filter((o) => o.x1 > -half + 0.02 && o.x0 < half - 0.02 && o.roTop > o.roBot)
    .sort((a, b) => a.x0 - b.x0)

  if (ops.length === 0) { add(length, height, 0, height / 2); return g }

  let cursor = -half
  for (const o of ops) {
    const lo = Math.max(-half, o.x0), hi = Math.min(half, o.x1)
    if (lo - cursor > 0.02) add(lo - cursor, height, (cursor + lo) / 2, height / 2)  // pier before
    if (height - o.roTop > 0.02) add(hi - lo, height - o.roTop, (lo + hi) / 2, (o.roTop + height) / 2)  // lintel above
    if (o.roBot > 0.02) add(hi - lo, o.roBot, (lo + hi) / 2, o.roBot / 2)  // sill course below (windows)
    cursor = Math.max(cursor, hi)
  }
  if (half - cursor > 0.02) add(half - cursor, height, (cursor + half) / 2, height / 2)  // pier after
  return g
}

// ── Floor joists ─────────────────────────────────────────────────────────────

/**
 * A floor's joist field for a traced rectangle: common joists spanning the
 * SHORTER side, repeated at on-centre spacing along the longer side, plus an
 * outer joist flush to each long edge and a rim/band joist capping each end.
 *
 * Built centred on origin in the XZ plane; joists hang just below y=0 so their
 * tops sit at the floor plane. The caller positions/rotates the group onto the
 * traced floor area (centre + overlay yaw), exactly like the wall layers.
 */
/** Floor-element names that build a concrete slab instead of a joist field. */
export const FLOOR_SLAB_TYPES = new Set(['Concrete Slab'])
export const SUBFLOOR_T = 0.019   // 3/4" plywood subfloor sheathing
export const SLAB_T = 0.102       // 4" concrete slab-on-grade
/** Floor-assembly height (joists + subfloor) — the rise a floor adds on top of
 *  the walls below, so a 2nd-floor deck rests ON the lower wall's top plate. */
export const FLOOR_ASSEMBLY_H = 0.32

/**
 * Joist field (or concrete slab) for a traced floor rectangle, built centred on
 * the ORIGIN in Y (members straddle y=0). The caller seats it at the right
 * height and renders the joists and the subfloor DECK as SEPARATE children, so
 * the explode view lifts the sheets cleanly off the joists.
 */
/** A rectangular opening in a floor, in the area's LOCAL centred coords (metres):
 *  centre (x,z) and size (w,d). Used to frame a stairwell/shaft through the deck. */
export interface FloorHole { x: number; z: number; w: number; d: number }

/** BCBC 9.23.10.6: past this lintel length the studs each side are tripled. */
export const LINTEL_TRIPLE_M = 3.0

/**
 * HOW MANY JACKS CARRY EACH END OF A LINTEL — BC Building Code 9.23.10.6.
 *
 * (2) A lintel 3 m or less: studs DOUBLED each side, the inner one (the jack)
 *     from the underside of the lintel to the bottom plate, the outer one (the
 *     king) full length. One jack.
 * (1) A lintel over 3 m: studs TRIPLED each side, the two inner ones from the
 *     lintel down, the outer one full length. Two jacks.
 * (3) A non-loadbearing interior wall: single studs either side, top plate to
 *     bottom plate, and no jack. (Also allowed where the opening is narrower
 *     than the stud spacing; that case is left at the doubled stud here.)
 *
 * This used to follow a US rule of thumb (one jack to 4 ft, two to 8 ft, three
 * past it) with US king counts. Mitchell, 15 Dec 2026: "look it up - let's be
 * correct." BC is what he frames to. An engineered header schedule can ask for
 * more; this is the code's minimum.
 */
export function jacksPerEnd(spanM: number, loadbearing = true): number {
  if (!loadbearing) return 0
  return spanM > LINTEL_TRIPLE_M ? 2 : 1
}

/**
 * KING STUDS EACH SIDE — BC Building Code 9.23.10.6: one full-length outer
 * stud each side, at every span. The extra stud a long lintel needs is a jack.
 */
export function kingsPerEnd(spanM: number): number {
  void spanM
  return 1
}

/** BCBC 9.23.9.5 — a floor opening's header is doubled past 1.2 m. */
export const OPENING_DOUBLE_SPAN_M = 1.2
/** IRC R502.10 — past 6 ft the header must hang on approved framing anchors
 *  rather than bear on a ledger/notch. */
export const OPENING_HANGER_SPAN_M = 1.8288   // 6'-0"

/**
 * How many plies a floor opening's HEADER needs, from its length (the opening
 * dimension the header crosses). BCBC 9.23.9.5(1): "Header joists around floor
 * openings shall be doubled when they exceed 1.2 m in length." Past 3.2 m they
 * are sized by calculation. (The trimmers have their own, lower step:
 * trimmerPlies.) This used to read the US rule, which doubled both at 4 ft.
 */
export function openingPlies(headerSpanM: number): number {
  return headerSpanM > OPENING_DOUBLE_SPAN_M ? 2 : 1
}

/** BCBC 9.23.9.6: trimmers are doubled once the header between them passes 800 mm. */
export const TRIMMER_DOUBLE_SPAN_M = 0.8

/**
 * How many plies each trimmer beside a floor opening needs, from the length
 * of the header it carries. BCBC 9.23.9.6(1): "Trimmer joists around floor
 * openings shall be doubled when the length of the header joist exceeds
 * 800 mm." Past 2 m they are sized by calculation; two is the least.
 */
export function trimmerPlies(headerSpanM: number): number {
  return headerSpanM > TRIMMER_DOUBLE_SPAN_M ? 2 : 1
}

// ─── Hiding services: box-outs and bulkheads ─────────────────────────────────
//
// Four ways to hide a service, and these are the two for pipe that runs OUTSIDE
// the wall: a BOX-OUT is the vertical answer (round a stack, column or beam), a
// BULKHEAD the horizontal one (over duct, pipe or a beam). The other two —
// thickening a plumbing wall to 2x6/2x8, or a double-2x4 chase — hide services
// INSIDE the wall and are the wall's own business.
//
// Built the way they are built on site: a bulkhead is two 2x2 ladders with rungs
// at 24" (drywall's own span limit) tied across the bottom at 16", hung off the
// joists; a box-out is corner studs with plates top and bottom, floor to ceiling.
// Both then get boarded, which is why board is the default here and not a flag
// somebody has to remember.
//
// FIREBLOCKING IS A REAL MEMBER, not a detail: IRC R302.11 requires it exactly
// where a soffit meets a concealed vertical space, and the 2024 edition spells
// out the soffit-to-wall interface. It is also a line on the takeoff, so it is
// modelled rather than assumed.

/** 2x2 — what bulkhead ladders are made from. */
const LADDER_W = 0.038
/** Rungs at 24": drywall is not designed to span further unsupported. */
const RUNG_OC_M = 0.6096
/** Cross ties at 16". */
const TIE_OC_M = 0.4064

export interface BoxOutOpts {
  /** Finished outside width (m) — the face you see. */
  widthM: number
  /** Finished outside depth (m) — how far it stands off the wall. */
  depthM: number
  /** Floor to ceiling. */
  heightM: number
  opacity?: number
  /** Board the exposed faces. Box-outs are usually drywalled, so: yes. */
  board?: boolean
  /** Exposed faces: 2 in a corner, 3 against a flat wall, 4 free-standing. */
  exposedFaces?: 2 | 3 | 4
  color?: string
}

/**
 * A vertical chase round a stack, column or beam. Origin at the floor, centred
 * on the box; the caller positions and rotates it.
 */
export function buildBoxOut(opts: BoxOutOpts): THREE.Group {
  const { widthM, depthM, heightM, opacity = 1, board = true, exposedFaces = 2 } = opts
  const g = new THREE.Group()
  if (widthM < 0.08 || depthM < 0.08 || heightM < 0.2) return g

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.color ?? '#c9a56c'),
    roughness: 0.75, metalness: 0.05,
    transparent: opacity < 1, opacity, depthWrite: opacity >= 1,
  })
  const boardMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f5f0eb'), roughness: 0.9, metalness: 0,
    transparent: opacity < 1, opacity, depthWrite: opacity >= 1,
  })
  const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, info: string, m = mat) => {
    const mesh = new THREE.Mesh(geo, m)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.userData.info = info
    g.add(mesh)
    return mesh
  }

  const S = STUD_WIDTH_M
  const halfW = widthM / 2
  const halfD = depthM / 2
  const studH = Math.max(0.05, heightM - PLATE_H_M * 2)

  // Corner studs — one at each corner, inset so the frame finishes flush.
  const studGeo = new THREE.BoxGeometry(S, studH, S)
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      add(studGeo.clone(), sx * (halfW - S / 2), PLATE_H_M + studH / 2, sz * (halfD - S / 2), '2×4 chase stud')
    }
  }
  // Plates top and bottom, both directions, so the box is a closed frame.
  for (const [y, label] of [[PLATE_H_M / 2, 'bottom plate'], [heightM - PLATE_H_M / 2, 'top plate']] as const) {
    add(new THREE.BoxGeometry(widthM, PLATE_H_M, S), 0, y, -(halfD - S / 2), `2×4 chase ${label}`)
    add(new THREE.BoxGeometry(widthM, PLATE_H_M, S), 0, y, halfD - S / 2, `2×4 chase ${label}`)
    add(new THREE.BoxGeometry(S, PLATE_H_M, Math.max(0.02, depthM - S * 2)), -(halfW - S / 2), y, 0, `2×4 chase ${label}`)
    add(new THREE.BoxGeometry(S, PLATE_H_M, Math.max(0.02, depthM - S * 2)), halfW - S / 2, y, 0, `2×4 chase ${label}`)
  }
  // Fireblock where the chase passes the ceiling — R302.11, and a takeoff item.
  add(
    new THREE.BoxGeometry(Math.max(0.02, widthM - S * 2), PLATE_H_M, Math.max(0.02, depthM - S * 2)),
    0, heightM - PLATE_H_M * 1.5, 0, 'fireblock',
  )

  if (board) {
    const faces: Array<[number, number, number, number, number]> = [
      // [w, h, d, x, z] — front face, then the side, then the rest if exposed.
      [widthM, heightM, BOARD_HALF_T, 0, halfD + BOARD_HALF_T / 2],
      [BOARD_HALF_T, heightM, depthM, halfW + BOARD_HALF_T / 2, 0],
      [widthM, heightM, BOARD_HALF_T, 0, -(halfD + BOARD_HALF_T / 2)],
      [BOARD_HALF_T, heightM, depthM, -(halfW + BOARD_HALF_T / 2), 0],
    ]
    let boardArea = 0
    for (let i = 0; i < exposedFaces; i++) {
      const [w, h, d, x, z] = faces[i]
      add(new THREE.BoxGeometry(w, h, d), x, heightM / 2, z, '1/2" board', boardMat)
      boardArea += (w > d ? w : d) * h
    }
    g.userData.boardSqM = Math.round(boardArea * 100) / 100
  }
  g.userData.enclosure = 'box-out'
  return g
}

export interface BulkheadOpts {
  /** The run — how long the bulkhead is. */
  lengthM: number
  /** How far it comes off the wall. */
  widthM: number
  /** How far it hangs below the ceiling. */
  dropM: number
  opacity?: number
  /** Board the exposed face and underside. Bulkheads are usually drywalled. */
  board?: boolean
  /** Ends die into a wall — the usual case, and each end then needs a fireblock. */
  endsAtWall?: boolean
  color?: string
}

/**
 * A dropped soffit over duct, pipe or a beam. Origin at the BOTTOM of the
 * bulkhead, centred on its length and width; y runs up to the ceiling.
 *
 * Size it to the duct PLUS clearance — about 1½" all round is what gets built —
 * because what is passed here is the finished box, not the duct.
 */
export function buildBulkhead(opts: BulkheadOpts): THREE.Group {
  const { lengthM, widthM, dropM, opacity = 1, board = true, endsAtWall = true } = opts
  const g = new THREE.Group()
  if (lengthM < 0.1 || widthM < 0.05 || dropM < 0.05) return g

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.color ?? '#c9a56c'),
    roughness: 0.75, metalness: 0.05,
    transparent: opacity < 1, opacity, depthWrite: opacity >= 1,
  })
  const boardMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f5f0eb'), roughness: 0.9, metalness: 0,
    transparent: opacity < 1, opacity, depthWrite: opacity >= 1,
  })
  const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, info: string, m = mat) => {
    const mesh = new THREE.Mesh(geo, m)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.userData.info = info
    g.add(mesh)
    return mesh
  }

  const L = LADDER_W
  const halfL = lengthM / 2
  const halfW = widthM / 2
  const rungH = Math.max(0.02, dropM - L * 2)

  // Positions along the run: ONE AT EACH END plus the field members at spacing.
  // Stepping from one end and stopping when the next step overshoots leaves the
  // far end unframed — on a 3.6 m run that is half a metre of ladder with
  // nothing at the end of it, exactly where it meets the wall and exactly where
  // the board needs backing.
  const spread = (ocM: number) => {
    const first = -halfL + L / 2
    const last = halfL - L / 2
    const out = [first]
    for (let x = -halfL + ocM; x < last - L; x += ocM) out.push(x)
    out.push(last)
    return out
  }

  // Two ladders, one against the wall and one at the outer face.
  for (const sz of [-1, 1] as const) {
    const z = sz * (halfW - L / 2)
    add(new THREE.BoxGeometry(lengthM, L, L), 0, L / 2, z, '2×2 ladder plate')
    add(new THREE.BoxGeometry(lengthM, L, L), 0, dropM - L / 2, z, '2×2 ladder plate')
    for (const px of spread(RUNG_OC_M)) {
      add(new THREE.BoxGeometry(L, rungH, L), px, L + rungH / 2, z, '2×2 ladder rung')
    }
  }
  // Cross ties along the bottom — what the underside board lands on.
  const tieLen = Math.max(0.02, widthM - L * 2)
  for (const px of spread(TIE_OC_M)) {
    add(new THREE.BoxGeometry(L, L, tieLen), px, L / 2, 0, '2×2 cross tie')
  }
  // R302.11 — a soffit meeting a concealed vertical space gets fireblocked.
  if (endsAtWall) {
    for (const sx of [-1, 1] as const) {
      add(
        new THREE.BoxGeometry(L, Math.max(0.02, dropM - L), tieLen),
        sx * (halfL - L / 2), dropM / 2, 0, 'fireblock',
      )
    }
  }

  if (board) {
    // The face you see, and the underside you look up at.
    add(new THREE.BoxGeometry(lengthM, dropM, BOARD_HALF_T), 0, dropM / 2, halfW + BOARD_HALF_T / 2, '1/2" board', boardMat)
    add(new THREE.BoxGeometry(lengthM, BOARD_HALF_T, widthM), 0, -BOARD_HALF_T / 2, 0, '1/2" board', boardMat)
    g.userData.boardSqM = Math.round((lengthM * dropM + lengthM * widthM) * 100) / 100
  }
  g.userData.enclosure = 'bulkhead'
  return g
}

/**
 * A FLOOR AT ANY ANGLE. A floor area is a box; an angled house's floor is a
 * polygon inside that box, in the area's own metres (x across, z down, centred
 * on the box). These are the few pieces of geometry that need: where a line
 * across the floor is inside it, a polygon clipped to a rectangle, and a flat
 * slab of polygon.
 */
type FloorPoly = ReadonlyArray<readonly [number, number]>

/** Where the line (z = at, or x = at) is inside the polygon: spans along it. */
function insideSpans(poly: FloorPoly, alongX: boolean, at: number): Array<[number, number]> {
  const hits: number[] = []
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length]
    const [pu, pv] = alongX ? [p[0], p[1]] : [p[1], p[0]]
    const [qu, qv] = alongX ? [q[0], q[1]] : [q[1], q[0]]
    if ((pv > at) !== (qv > at)) hits.push(pu + ((at - pv) * (qu - pu)) / (qv - pv))
  }
  hits.sort((a, b) => a - b)
  const out: Array<[number, number]> = []
  for (let i = 0; i + 1 < hits.length; i += 2) out.push([hits[i], hits[i + 1]])
  return out
}

/** The polygon cut to an axis-aligned rectangle (Sutherland–Hodgman). */
function clipPolyToRect(poly: FloorPoly, x0: number, z0: number, x1: number, z1: number): Array<[number, number]> {
  let out: Array<[number, number]> = poly.map((p) => [p[0], p[1]])
  const planes: Array<[(p: [number, number]) => number]> = [
    [(p) => p[0] - x0], [(p) => x1 - p[0]], [(p) => p[1] - z0], [(p) => z1 - p[1]],
  ]
  for (const [side] of planes) {
    const inp = out
    out = []
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i], b = inp[(i + 1) % inp.length]
      const da = side(a), db = side(b)
      if (da >= 0) out.push(a)
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db)
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
      }
    }
    if (out.length === 0) break
  }
  return out
}

function polyArea(poly: FloorPoly): number {
  let a = 0
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length]
    a += p[0] * q[1] - q[0] * p[1]
  }
  return Math.abs(a) / 2
}

/** A flat plate of the polygon's shape, `thick` deep, centred on y = 0. */
function polyPlate(poly: FloorPoly, thick: number): THREE.BufferGeometry {
  // Drawn in the shape's own x/y, then laid down: rotateX(-90°) sends a shape
  // point (x, y) to (x, ·, -y), so y is the NEGATED z.
  const shape = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)))
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false })
  geo.rotateX(-Math.PI / 2)
  geo.translate(0, -thick / 2, 0)
  return geo
}

/** An opening in a floor's own axes: span range s0..s1, run range p0..p1, and
 *  how far its header/trimmer framing reaches outside it (`out`). */
export interface FloorOpeningSpan {
  s0: number; s1: number; p0: number; p1: number
  /** How far the trimmers reach out past the opening, across the joists. */
  out: number
  /** How far the headers reach out past it, along the joists; left out, `out`. */
  outS?: number
}

/**
 * The beams of a support plan with every stretch that crosses an opening taken
 * out. A beam whose line passes through an opening (or its framing) is broken
 * at the trimmer packs' outer faces; each new end gets a post, and posts that
 * would stand inside the opening are dropped. Pieces shorter than 0.3 m go.
 */
export function cutBeamsAtOpenings(plan: FloorSupportPlan, openings: FloorOpeningSpan[]): FloorSupportPlan {
  if (!openings.length || !plan.beams.length) return plan
  const POST_HALF = 0.07
  const beams: FloorBeam[] = []
  for (const bm of plan.beams) {
    const cuts = openings
      .filter((o) => bm.s + bm.widthM / 2 > o.s0 - (o.outS ?? o.out) && bm.s - bm.widthM / 2 < o.s1 + (o.outS ?? o.out))
      .map((o) => [o.p0 - o.out, o.p1 + o.out] as [number, number])
      .filter(([a, b]) => b > bm.p0 && a < bm.p1)
      .sort((a, b) => a[0] - b[0])
    if (!cuts.length) { beams.push(bm); continue }
    const pieces: Array<[number, number, boolean, boolean]> = []   // lo, hi, lo is a cut, hi is a cut
    let cursor = bm.p0, cursorCut = false
    for (const [a, b] of cuts) {
      if (a > cursor) pieces.push([cursor, a, cursorCut, true])
      if (b > cursor) { cursor = b; cursorCut = true }
    }
    if (cursor < bm.p1) pieces.push([cursor, bm.p1, cursorCut, false])
    for (const [lo, hi, loCut, hiCut] of pieces) {
      if (hi - lo < 0.3) continue
      const posts = bm.posts.filter((q) => q >= lo && q <= hi)
      if (loCut) posts.push(lo + POST_HALF)
      if (hiCut) posts.push(hi - POST_HALF)
      posts.sort((a, b) => a - b)
      beams.push({ ...bm, p0: lo, p1: hi, posts })
    }
  }
  return { ...plan, beams }
}

export function buildFloorJoists(opts: {
  lenX: number; lenZ: number; element: string; ocM: number; opacity?: number; holes?: FloorHole[]
  /** Prefix for per-member ids, so a single joist can be picked and isolated
   *  the same way a stud can. Without an id a member is just anonymous
   *  geometry: you can see it and you cannot select it. */
  idPrefix?: string
  /** The floor's shape when it is not the box — see FloorPoly. */
  outline?: FloorPoly
  /** The walls under it and the beams it needs — see floorSupports. */
  supports?: FloorSupportPlan
  /** From the joists' centre line down to the floor below: how tall a post is. */
  postDropM?: number
}): THREE.Group {
  const { lenX, lenZ, element, ocM, opacity = 1, holes = [], idPrefix = 'joist', outline, supports, postDropM = 2.4 } = opts
  let memberNo = 0
  const g = new THREE.Group()
  if (lenX < 0.1 || lenZ < 0.1) return g

  // Concrete slab-on-grade — one slab centred on y=0 (caller drops it so the top
  // sits at grade). Rebar + in-floor radiant PEX are later detail.
  if (FLOOR_SLAB_TYPES.has(element)) {
    const slab = new THREE.Mesh(
      outline ? polyPlate(outline, SLAB_T) : new THREE.BoxGeometry(lenX, SLAB_T, lenZ),
      new THREE.MeshStandardMaterial({ color: new THREE.Color('#b9bcc2'), roughness: 0.95, metalness: 0, transparent: opacity < 1, opacity }),
    )
    slab.castShadow = true; slab.receiveShadow = true
    slab.userData.layer = 'floors'
    slab.userData.info = 'Concrete slab · 4"'
    slab.userData.id = `${idPrefix}-slab`
    slab.userData.label = 'Concrete slab'
    g.add(slab)
    return g
  }

  const { width, depth, color } = joistProfile(element)
  const oc = Math.max(0.2, ocM)
  const ocIn = Math.round(oc / 0.0254)
  const joistInfo = `${element} · ${ocIn}" OC`
  const joistMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color), roughness: 0.72, metalness: 0,
    transparent: opacity < 1, opacity,
  })
  const addJoist = (w: number, d: number, x: number, z: number, info: string = joistInfo) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, depth, d), joistMat)
    m.position.set(x, 0, z)
    m.castShadow = true; m.receiveShadow = true
    m.userData.layer = 'floors'
    m.userData.info = info
    m.userData.id = `${idPrefix}-${memberNo++}`
    m.userData.label = info
    // A field joist's label is its size and spacing; colour by member reads this.
    if (info === joistInfo) m.userData.member = 'joist'
    g.add(m)
  }
  // Joists span the shorter dimension; the row of them runs along the longer.
  const spanAlongX = lenX <= lenZ
  const spanLen = spanAlongX ? lenX : lenZ   // each joist's length
  const runLen  = spanAlongX ? lenZ : lenX   // span the row of joists covers
  const halfRun = runLen / 2
  // Common joists at OC, plus an outer joist flush to each long edge.
  const positions: number[] = [-halfRun + width / 2, halfRun - width / 2]
  for (let p = -halfRun + width / 2; p < halfRun - width / 2; p += oc) positions.push(p)
  // Each hole, mapped to (span-range s0..s1, run-range p0..p1) for this
  // orientation. These are the CLEAR opening dimensions — what the deck cuts and
  // what you actually walk through. The framing goes OUTSIDE them, so a 3'×10'
  // stairwell stays a 3'×10' stairwell after it is framed.
  const spanHalf = spanLen / 2
  const mapped = holes.map((h) => spanAlongX
    ? { s0: h.x - h.w / 2, s1: h.x + h.w / 2, p0: h.z - h.d / 2, p1: h.z + h.d / 2 }
    : { s0: h.z - h.d / 2, s1: h.z + h.d / 2, p0: h.x - h.w / 2, p1: h.x + h.w / 2 })
  // Per opening: how many plies its headers and its trimmers need (BCBC
  // 9.23.9.5 and 9.23.9.6, see openingPlies / trimmerPlies) and how far that
  // framing reaches beyond the clear opening. Carried on the opening itself
  // rather than in a parallel array, so a later filter can never slide the
  // two out of step.
  const openings = mapped.map((m) => {
    const hPlies = openingPlies(m.p1 - m.p0)
    const tPlies = trimmerPlies(m.p1 - m.p0)
    return { ...m, hPlies, tPlies, out: tPlies * width, outS: hPlies * width }
  })
  // A joist segment from a→b along the span axis at run-position p. On an
  // angled floor it is cut to the shape, and its ends are where hangers go.
  const segEnds: Array<{ p: number; e: number; s: number }> = []
  const addJoistSeg = (p: number, a: number, b: number, info?: string) => {
    const spans = outline ? insideSpans(outline, spanAlongX, p) : [[a, b] as [number, number]]
    for (const [c, d] of spans) {
      const lo = Math.max(a, c), hi = Math.min(b, d)
      if (hi - lo < 0.05) continue
      const mid = (lo + hi) / 2, len = hi - lo
      if (spanAlongX) addJoist(len, width, mid, p, info)
      else            addJoist(width, len, p, mid, info)
      if (outline && !info) segEnds.push({ p, e: lo, s: -1 }, { p, e: hi, s: 1 })
    }
  }
  // THE WALLS AND BEAMS UNDER IT. A joist breaks over an inside wall below
  // (both pieces bear on its plate) and stops at each face of a flush beam,
  // hung off it. Only when the plan was made for this same orientation.
  // A flush beam never runs through a stair or elevator opening: it would sit at
  // head height in the stairwell. It stops at the outer face of the opening's
  // trimmer packs, hung off them, with a post under each new end, and any post
  // that fell inside the opening goes. The beam pieces are what the joists
  // break at, so a trimmer stays one continuous piece of wood.
  const plan = supports && supports.spanAlongX === spanAlongX
    ? cutBeamsAtOpenings(supports, openings)
    : undefined
  const beamEnds: Array<{ p: number; e: number; s: number }> = []
  const tailEnds: Array<{ p: number; e: number; s: number }> = []
  const plainJoistSeg = addJoistSeg
  const splitJoistSeg = (p: number, a: number, b: number, info?: string) => {
    if (!plan) { plainJoistSeg(p, a, b, info); return }
    let cursor = a
    for (const sp of supportsAt(plan, p)) {
      if (sp.s <= a + 0.05 || sp.s >= b - 0.05) continue
      const gap = sp.kind === 'beam' ? sp.w / 2 : 0.003
      plainJoistSeg(p, cursor, sp.s - gap, info)
      if (sp.kind === 'beam' && !info) beamEnds.push({ p, e: sp.s - gap, s: 1 }, { p, e: sp.s + gap, s: -1 })
      cursor = sp.s + gap
    }
    plainJoistSeg(p, cursor, b, info)
  }
  for (const p of positions) {
    const addJoistSeg = splitJoistSeg
    // Span-axis cuts from any hole whose run-range straddles this joist. The cut
    // runs to the HEADER's outer face, not the opening edge — the tail joist has
    // to stop where the header begins, or the two occupy the same wood.
    const cuts = openings
      .filter((o) => p > o.p0 - o.out && p < o.p1 + o.out)
      .map((o) => [
        Math.max(-spanHalf, o.s0 - o.outS),
        Math.min(spanHalf, o.s1 + o.outS),
      ] as [number, number])
      .filter(([a, b]) => b > a)
      .sort((a, b) => a[0] - b[0])
    if (cuts.length === 0) { addJoistSeg(p, -spanHalf, spanHalf); continue }
    let cursor = -spanHalf
    for (const [a, b] of cuts) {
      addJoistSeg(p, cursor, a)
      // A TAIL JOIST is framed into the side of the header, so it hangs on a
      // hanger (BCBC 9.23.9.2: joists framed into the side of a support are
      // carried by hangers or a ledger).
      if (a > -spanHalf + 0.05) tailEnds.push({ p, e: a, s: 1 })
      if (b < spanHalf - 0.05) tailEnds.push({ p, e: b, s: -1 })
      cursor = Math.max(cursor, b)
    }
    addJoistSeg(p, cursor, spanHalf)
  }
  // Rim/band joists capping the joist ends (perpendicular to the joists). An
  // angled floor's rim runs round its shape, a board along every edge.
  if (outline) {
    let a2 = 0
    for (let i = 0; i < outline.length; i++) {
      const p = outline[i], q = outline[(i + 1) % outline.length]
      a2 += p[0] * q[1] - q[0] * p[1]
    }
    for (let i = 0; i < outline.length; i++) {
      const p = outline[i], q = outline[(i + 1) % outline.length]
      const len = Math.hypot(q[0] - p[0], q[1] - p[1])
      if (len < 0.05) continue
      const ux = (q[0] - p[0]) / len, uz = (q[1] - p[1]) / len
      // Inward is the left normal when the loop runs clockwise (+z down).
      const nx = a2 < 0 ? uz : -uz, nz = a2 < 0 ? -ux : ux
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, depth, width), joistMat)
      m.position.set((p[0] + q[0]) / 2 + nx * width / 2, 0, (p[1] + q[1]) / 2 + nz * width / 2)
      m.rotation.y = -Math.atan2(uz, ux)
      m.castShadow = true; m.receiveShadow = true
      m.userData.layer = 'floors'
      m.userData.info = `Rim joist · ${element}`
      m.userData.id = `${idPrefix}-${memberNo++}`
      m.userData.label = `Rim joist · ${element}`
      g.add(m)
    }
  } else {
    for (const s of [-1, 1]) {
      const e = s * (spanLen / 2 - width / 2)
      if (spanAlongX) addJoist(width, runLen, e, 0)
      else            addJoist(runLen, width, 0, e)
    }
  }
  // ── Framing each opening: HEADERS + TRIMMERS (IRC R502.10) ─────────────────
  //
  // This used to add one single member per span-edge and call itself "doubled".
  // Two things were wrong: nothing was doubled, and there were no TRIMMER joists
  // at all — so the joists cut by the opening simply ended in mid-air with
  // nothing carrying them. A stairwell framed that way is a hole with loose ends.
  //
  // A real opening is a box:
  //   HEADERS  cross the cut joists at each end of the opening and carry them.
  //   TRIMMERS run alongside the opening, full span, and carry the headers.
  // Everything sits OUTSIDE the clear opening, so framing it does not shrink it.
  for (const o of openings) {
    const clearRun = o.p1 - o.p0
    if (clearRun < 0.05 || o.s1 - o.s0 < 0.05) continue
    const plyName = (n: number) => (n > 1 ? `${n}-ply` : 'single')
    const headerInfo = `Opening header · ${plyName(o.hPlies)} ${element}`
    const trimmerInfo = `Trimmer joist · ${plyName(o.tPlies)} ${element}`
    // Trimmers first: they are the supports, and they set how long the headers
    // must be (a header bears ON the trimmers, so it runs to their outer faces).
    for (const dir of [-1, 1] as const) {
      const edge = dir < 0 ? o.p0 : o.p1
      for (let i = 0; i < o.tPlies; i++) {
        const p = edge + dir * (width / 2 + i * width)
        if (Math.abs(p) > halfRun) continue          // past the floor edge
        addJoistSeg(p, -spanHalf, spanHalf, trimmerInfo)
      }
    }
    // Headers span the opening plus both trimmer packs, so their ends land on
    // wood rather than stopping short in the void.
    const headerLen = clearRun + 2 * o.out
    for (const dir of [-1, 1] as const) {
      const edge = dir < 0 ? o.s0 : o.s1
      for (let i = 0; i < o.hPlies; i++) {
        const s = edge + dir * (width / 2 + i * width)
        if (Math.abs(s) > spanHalf) continue
        if (spanAlongX) addJoist(width, headerLen, s, (o.p0 + o.p1) / 2, headerInfo)
        else            addJoist(headerLen, width, (o.p0 + o.p1) / 2, s, headerInfo)
      }
    }
  }

  // FLUSH LVL BEAMS, a ply at a time, as deep as the joists and flush with
  // their tops, and the POSTS that carry them down to the floor below.
  if (plan) {
    const lvlMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#b9925a'), roughness: 0.6, transparent: opacity < 1, opacity })
    const postMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#c9a56c'), roughness: 0.75, transparent: opacity < 1, opacity })
    const ft = (m: number) => { const i = Math.round(m / 0.0254); return `${Math.floor(i / 12)}'-${i % 12}"` }
    for (const bm of plan.beams) {
      const runs = outline ? insideSpans(outline, !spanAlongX, bm.s) : [[bm.p0, bm.p1] as [number, number]]
      const info = `Flush beam · ${bm.label} · ${ft(bm.spanM)} span${bm.posts.length ? ` · ${bm.posts.length} post${bm.posts.length > 1 ? 's' : ''}` : ''}`
      for (const [c, d] of runs) {
        const lo = Math.max(bm.p0, c), hi = Math.min(bm.p1, d)
        if (hi - lo < 0.1) continue
        for (let i = 0; i < bm.plies; i++) {
          const s = bm.s - bm.widthM / 2 + LVL_PLY_M * (i + 0.5)
          const m = new THREE.Mesh(
            spanAlongX ? new THREE.BoxGeometry(LVL_PLY_M - 0.001, bm.depthM, hi - lo) : new THREE.BoxGeometry(hi - lo, bm.depthM, LVL_PLY_M - 0.001),
            lvlMat,
          )
          m.position.set(spanAlongX ? s : (lo + hi) / 2, depth / 2 - bm.depthM / 2, spanAlongX ? (lo + hi) / 2 : s)
          m.castShadow = true; m.receiveShadow = true
          m.userData.layer = 'floors'
          m.userData.info = info
          m.userData.id = `${idPrefix}-beam-${memberNo++}`
          m.userData.label = `Flush beam · ${bm.label}`
          g.add(m)
        }
      }
      const POST = 0.14
      const postH = Math.max(0.3, postDropM - depth / 2)
      for (const at of bm.posts) {
        const pp = Math.min(bm.p1 - POST / 2, Math.max(bm.p0 + POST / 2, at))
        const m = new THREE.Mesh(new THREE.BoxGeometry(POST, postH, POST), postMat)
        m.position.set(spanAlongX ? bm.s : pp, -depth / 2 - postH / 2, spanAlongX ? pp : bm.s)
        m.castShadow = true; m.receiveShadow = true
        m.userData.layer = 'floors'
        m.userData.info = 'Post under the beam · 6x6 or 3-ply 2x6, on a footing'
        m.userData.id = `${idPrefix}-post-${memberNo++}`
        m.userData.label = 'Beam post'
        g.add(m)
      }
    }
  }

  // Galvanised joist hangers — a shiny metal saddle (bottom seat + two side
  // flanges hugging the joist end) WHERE A JOIST IS FRAMED INTO THE SIDE OF
  // SOMETHING: a tail joist into an opening's header, a joist into a flush
  // beam. NOT at the rim. In platform framing the joists bear on the top
  // plate of the wall below and the rim is end-nailed to them (BCBC 9.23.9.1,
  // 38 mm of end bearing; 9.23.9.3, end-nailing to the header joist restrains
  // them). A hanger at every rim end drew a balloon-framed or ledgered floor
  // that nobody builds over a stud wall.
  const hangerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#cdd2d9'), roughness: 0.25, metalness: 0.9,
    transparent: opacity < 1, opacity,
  })
  const HSEAT = 0.008, HFLANGE = 0.005, HDEPTH = 0.05
  const addHanger = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hangerMat)
    m.userData.id = `${idPrefix}-hanger-${memberNo++}`
    m.userData.label = 'Joist hanger'
    m.position.set(x, y, z)
    m.castShadow = true
    m.userData.layer = 'floors'
    m.userData.info = 'Joist hanger (galv.)'
    g.add(m)
  }
  const hangerAt = [...tailEnds, ...beamEnds]
  for (const { p, e: end, s } of hangerAt) {
    {
      if (spanAlongX) {
        addHanger(HDEPTH, HSEAT, width + 2 * HFLANGE, end - s * HDEPTH / 2, -depth / 2 - HSEAT / 2, p)
        for (const sj of [-1, 1]) addHanger(HDEPTH, depth * 0.8, HFLANGE, end - s * HDEPTH / 2, -depth * 0.1, p + sj * (width / 2 + HFLANGE / 2))
      } else {
        addHanger(width + 2 * HFLANGE, HSEAT, HDEPTH, p, -depth / 2 - HSEAT / 2, end - s * HDEPTH / 2)
        for (const sj of [-1, 1]) addHanger(HFLANGE, depth * 0.8, HDEPTH, p + sj * (width / 2 + HFLANGE / 2), -depth * 0.1, end - s * HDEPTH / 2)
      }
    }
  }
  // A SHED ON SKIDS. No footing and no slab: the floor frame sits on treated
  // runners laid on the gravel pad, running the LONG way under the joists so
  // every joist bears on each one. Two for a shed up to 8 ft wide, three past
  // that — one under the middle of the span.
  if (isSkidFloor(element)) {
    const SKID_W = 3.5 * 0.0254, SKID_H = 5.5 * 0.0254   // a 4×6 on edge
    const n = spanLen > 2.5 ? 3 : 2
    const inset = Math.min(0.3, spanLen / 6)
    const skidMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#8f9a6a'), roughness: 0.85, transparent: opacity < 1, opacity })
    for (let i = 0; i < n; i++) {
      const at = -spanHalf + inset + (i * (spanLen - 2 * inset)) / (n - 1)
      const m = new THREE.Mesh(
        spanAlongX ? new THREE.BoxGeometry(SKID_W, SKID_H, runLen) : new THREE.BoxGeometry(runLen, SKID_H, SKID_W),
        skidMat,
      )
      m.position.set(spanAlongX ? at : 0, -depth / 2 - SKID_H / 2, spanAlongX ? 0 : at)
      m.castShadow = true; m.receiveShadow = true
      m.userData.layer = 'floors'
      m.userData.info = '4×6 PT skid'
      m.userData.id = `${idPrefix}-skid-${i}`
      m.userData.label = '4×6 PT skid'
      g.add(m)
    }
  }
  return g
}

/** The shed floor: 2×6 joists on treated skids, no foundation under it. */
export const SKID_FLOOR = 'Skids + 2x6'
export const isSkidFloor = (element: string) => element === SKID_FLOOR

/** An axis-aligned rectangle, by its corners. */
export type RectPiece = { x0: number; z0: number; x1: number; z1: number }
/** Slice a hole out of each piece, keeping the (up to four) strips left over;
 *  slivers under 5 cm go. */
export function subtractRect(pieces: RectPiece[], h: FloorHole): RectPiece[] {
  const hx0 = h.x - h.w / 2, hx1 = h.x + h.w / 2
  const hz0 = h.z - h.d / 2, hz1 = h.z + h.d / 2
  const out: RectPiece[] = []
  for (const p of pieces) {
    // No overlap → survives whole.
    if (p.x1 <= hx0 || p.x0 >= hx1 || p.z1 <= hz0 || p.z0 >= hz1) { out.push(p); continue }
    if (p.z0 < hz0) out.push({ ...p, z1: hz0 })                       // strip below
    if (p.z1 > hz1) out.push({ ...p, z0: hz1 })                       // strip above
    const zA = Math.max(p.z0, hz0), zB = Math.min(p.z1, hz1)
    if (p.x0 < hx0) out.push({ x0: p.x0, x1: hx0, z0: zA, z1: zB })   // strip left
    if (p.x1 > hx1) out.push({ x0: hx1, x1: p.x1, z0: zA, z1: zB })   // strip right
  }
  return out.filter((p) => p.x1 - p.x0 > 0.05 && p.z1 - p.z0 > 0.05)
}

/** The stretches of a straight member from a to b (along X when `alongX`, at
 *  cross position `c`, `half` its half-width) left once every hole is cut out. */
function cutSpan(a: number, b: number, c: number, half: number, alongX: boolean, holes: FloorHole[]): Array<[number, number]> {
  const cuts = holes
    .filter((h) => alongX ? Math.abs(c - h.z) < h.d / 2 + half : Math.abs(c - h.x) < h.w / 2 + half)
    .map((h) => alongX ? [h.x - h.w / 2, h.x + h.w / 2] as [number, number] : [h.z - h.d / 2, h.z + h.d / 2] as [number, number])
    .sort((u, v) => u[0] - v[0])
  const out: Array<[number, number]> = []
  let cursor = a
  for (const [u, v] of cuts) {
    if (u > cursor) out.push([cursor, Math.min(u, b)])
    cursor = Math.max(cursor, v)
    if (cursor >= b) break
  }
  if (cursor < b) out.push([cursor, b])
  return out.filter(([u, v]) => v - u > 0.05)
}

/**
 * The plywood subfloor DECK for a traced floor rectangle, as individual 4'×8'
 * sheets with visible joints — staggered (running-bond) courses with the long
 * side running across the joists, partial cut sheets at the edges. Centred on
 * y=0; the caller seats it just above the joists. The sheet COUNT is stashed on
 * `group.userData.sheetCount` for the material takeoff / nameplate.
 */
export function buildFloorDeck(opts: { lenX: number; lenZ: number; opacity?: number; holes?: FloorHole[]; outline?: FloorPoly }): THREE.Group {
  const g = new THREE.Group()
  const { lenX, lenZ, opacity = 1, holes = [], outline } = opts
  if (lenX < 0.1 || lenZ < 0.1) { g.userData.sheetCount = 0; return g }
  // Sheets are CUT around an opening, not thrown away.
  //
  // This used to skip any sheet that so much as touched a hole, which deleted a
  // whole 4x8 for every sheet the stairwell clipped — the opening in the deck
  // came out up to a full sheet oversize on every side, and sheets visibly
  // vanished as soon as stairs were placed. On site you cut the sheet and lay the
  // offcut; nobody bins a full sheet because a stairwell nicked its corner.
  //
  // Both sheets and holes are axis-aligned rectangles, so cutting is rectangle
  // subtraction: take the piece and slice off whatever the hole covers, keeping
  // the (up to four) strips left over. Applied hole by hole so overlapping
  // openings behave.
  type Piece = RectPiece
  const subtract = subtractRect
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#caa66e'), roughness: 0.85, metalness: 0,
    transparent: opacity < 1, opacity,
  })
  // 8' (long) side runs along the longer dimension; 4' (short) across it.
  const longAlongX = lenX >= lenZ
  const sw = longAlongX ? SHEET_LONG : SHEET_SHORT
  const sl = longAlongX ? SHEET_SHORT : SHEET_LONG
  const halfX = lenX / 2, halfZ = lenZ / 2
  let count = 0, row = 0
  for (let z = -halfZ; z < halfZ - 0.02; z += sl + SHEET_GAP, row++) {
    const d = Math.min(sl, halfZ - z)
    const stagger = (row % 2 === 1) ? -sw / 2 : 0   // running-bond stagger
    for (let x = -halfX + stagger; x < halfX - 0.02; x += sw + SHEET_GAP) {
      const x0 = Math.max(-halfX, x)
      const w = Math.min(x + sw, halfX) - x0
      if (w < 0.05 || d < 0.05) continue
      // Cut this sheet around every opening; lay whatever is left.
      let pieces: Piece[] = [{ x0, z0: z, x1: x0 + w, z1: z + d }]
      for (const h of holes) pieces = subtract(pieces, h)
      if (pieces.length === 0) continue          // fully inside the opening
      const wholeSheet = pieces.length === 1
        && pieces[0].x1 - pieces[0].x0 >= w - 1e-6
        && pieces[0].z1 - pieces[0].z0 >= d - 1e-6
      let laid = 0
      for (const p of pieces) {
        const pw = p.x1 - p.x0, pd = p.z1 - p.z0
        // An angled floor: a sheet the edge crosses is cut along it; one
        // wholly outside is not laid.
        let cut: Array<[number, number]> | null = null
        if (outline) {
          const g2 = SHEET_GAP / 2
          cut = clipPolyToRect(outline, p.x0 + g2, p.z0 + g2, p.x1 - g2, p.z1 - g2)
          const a = cut.length >= 3 ? polyArea(cut) : 0
          if (a < 0.0025) continue
          if (a >= (pw - SHEET_GAP) * (pd - SHEET_GAP) - 1e-6) cut = null
        }
        laid++
        const sheet = cut
          ? new THREE.Mesh(polyPlate(cut, SUBFLOOR_T), mat)
          : new THREE.Mesh(new THREE.BoxGeometry(pw - SHEET_GAP, SUBFLOOR_T, pd - SHEET_GAP), mat)
        if (!cut) sheet.position.set((p.x0 + p.x1) / 2, 0, (p.z0 + p.z1) / 2)
        sheet.castShadow = true; sheet.receiveShadow = true
        sheet.userData.layer = 'floor-sheeting'
        sheet.userData.info = cut
          ? 'Subfloor · 3/4" ply · cut to the wall'
          : wholeSheet
            ? 'Subfloor · 3/4" ply · 4×8'
            : 'Subfloor · 3/4" ply · cut to opening'
        g.add(sheet)
      }
      // One SHEET is consumed whether or not it got cut — that is what a takeoff
      // needs to order, so count sheets used, not pieces laid.
      if (laid > 0) count++
    }
  }
  g.userData.sheetCount = count
  return g
}

// ── Ceiling (joists + drywall) ───────────────────────────────────────────────

const CEILING_JOIST = { width: 0.038, depth: 0.184, color: '#d8c08a' }   // ≈ 2×8
const CEILING_GYP_T = 0.0127   // 1/2" ceiling drywall

/** Ceiling-joist section depth (m) — so the layer can seat it on the wall plate. */
export const CEILING_JOIST_DEPTH = CEILING_JOIST.depth

/**
 * A ceiling: a joist field (centred on y=0) with a gypsum board hung just below.
 * No hangers — ceiling joists bear on the wall top plate. The caller seats the
 * group so the joist BOTTOMS rest on the wall top and the drywall faces the room.
 */
/** Resilient channel: 1/2" deep, about 2-3/8" across its flanges. */
export const RC_DEPTH = 0.0127
export const RC_WIDTH = 0.06

export function buildCeiling(opts: {
  lenX: number; lenZ: number; ocM: number; opacity?: number
  /** The joist section; left out, the old 2x8. Zero depth is board only. */
  joist?: { width: number; depth: number; color: string; info?: string }
  /** Board thickness, metres; 1/2" if left out. */
  boardT?: number
  /**
   * Board only, under the floor joists above: hang it on resilient channel,
   * the usual rated floor-ceiling between suites, so the ceiling has framing
   * of its own to see (it lowers the board by the channel's depth).
   */
  channels?: { ocM: number }
  /** Stair and elevator openings, in the ceiling's own centred metres. The
   *  board, its channels and its joists stop at each one, so the stairwell is
   *  open floor to floor the same as the deck above it. */
  holes?: FloorHole[]
}): THREE.Group {
  const { lenX, lenZ, ocM, opacity = 1, holes = [] } = opts
  const g = new THREE.Group()
  if (lenX < 0.1 || lenZ < 0.1) return g
  const { width, depth, color } = opts.joist ?? CEILING_JOIST
  const boardT = opts.boardT ?? CEILING_GYP_T
  const oc = Math.max(0.2, ocM)
  const joistMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color), roughness: 0.75, metalness: 0, transparent: opacity < 1, opacity,
  })
  const addJoist0 = (w: number, d: number, x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, depth, d), joistMat)
    m.position.set(x, 0, z)
    m.castShadow = true; m.receiveShadow = true
    m.userData.layer = 'ceiling'
    m.userData.info = opts.joist?.info ?? 'Ceiling joist'
    g.add(m)
  }
  // A joist through an opening stops at its edges.
  const addJoist = (w: number, d: number, x: number, z: number) => {
    const alongX = w >= d
    const len = alongX ? w : d, c = alongX ? z : x, at = alongX ? x : z
    for (const [u, v] of cutSpan(at - len / 2, at + len / 2, c, (alongX ? d : w) / 2, alongX, holes)) {
      if (alongX) addJoist0(v - u, d, (u + v) / 2, z)
      else        addJoist0(w, v - u, x, (u + v) / 2)
    }
  }
  // The board, cut round every opening.
  const addBoard = (y: number, cast: boolean) => {
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#ece9e4'), roughness: 0.95, metalness: 0, transparent: opacity < 1, opacity })
    let pieces: RectPiece[] = [{ x0: -lenX / 2, z0: -lenZ / 2, x1: lenX / 2, z1: lenZ / 2 }]
    for (const h of holes) pieces = subtractRect(pieces, h)
    for (const p of pieces) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(p.x1 - p.x0, boardT, p.z1 - p.z0), mat)
      board.position.set((p.x0 + p.x1) / 2, y, (p.z0 + p.z1) / 2)
      board.castShadow = cast; board.receiveShadow = true
      board.userData.layer = 'ceiling'
      board.userData.info = `Ceiling drywall · ${boardT > 0.014 ? '5/8' : '1/2'}"`
      g.add(board)
    }
  }
  if (depth <= 0) {
    // Board only: hung on the floor joists above, or on the truss bottom chords.
    let drop = 0
    if (opts.channels) {
      // Resilient channel square to the joists above, which span the short way.
      drop = RC_DEPTH
      const rcMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#b8bcc2'), roughness: 0.45, metalness: 0.6, transparent: opacity < 1, opacity,
      })
      const acrossX = lenX <= lenZ // joists run along X, so the channels run along Z
      const runLen = acrossX ? lenZ : lenX
      const spread = acrossX ? lenX : lenZ
      const rcOc = Math.max(0.2, opts.channels.ocM)
      for (let p = -spread / 2 + RC_WIDTH / 2; p <= spread / 2 - RC_WIDTH / 2 + 1e-6; p += rcOc) {
        for (const [u, v] of cutSpan(-runLen / 2, runLen / 2, p, RC_WIDTH / 2, !acrossX, holes)) {
          const m = new THREE.Mesh(
            acrossX ? new THREE.BoxGeometry(RC_WIDTH, RC_DEPTH, v - u) : new THREE.BoxGeometry(v - u, RC_DEPTH, RC_WIDTH),
            rcMat,
          )
          m.position.set(acrossX ? p : (u + v) / 2, -RC_DEPTH / 2, acrossX ? (u + v) / 2 : p)
          m.castShadow = true; m.receiveShadow = true
          m.userData.layer = 'ceiling'
          m.userData.info = 'Resilient channel · 1/2" @ ' + Math.round(rcOc / 0.0254) + '" o.c.'
          g.add(m)
        }
      }
    }
    addBoard(-drop - boardT / 2, false)
    return g
  }
  const spanAlongX = lenX <= lenZ
  const spanLen = spanAlongX ? lenX : lenZ
  const runLen = spanAlongX ? lenZ : lenX
  const halfRun = runLen / 2
  const positions: number[] = [-halfRun + width / 2, halfRun - width / 2]
  for (let p = -halfRun + width / 2; p < halfRun - width / 2; p += oc) positions.push(p)
  for (const p of positions) {
    if (spanAlongX) addJoist(spanLen, width, 0, p)
    else            addJoist(width, spanLen, p, 0)
  }
  for (const s of [-1, 1]) {
    const e = s * (spanLen / 2 - width / 2)
    if (spanAlongX) addJoist(width, runLen, e, 0)
    else            addJoist(runLen, width, 0, e)
  }
  addBoard(-depth / 2 - boardT / 2, true)
  return g
}

// ── Per-edge parameters ──────────────────────────────────────────────────────

/**
 * A quantity that may differ around the building, with a default every edge
 * falls back to.
 *
 * Every "the app cannot do that house" so far traces to the same shape: the
 * parameters were scalars on the BUILDING. One pitch, one overhang, symmetric
 * by construction — so 36" on the north and 12" on the south could not be said
 * at all. Not an oversight; there was nowhere to put it.
 *
 * Hanging the value on the EDGE fixes that without making the ordinary case
 * worse, because the default is inherited:
 *
 *     16                          — a normal roof, one number
 *     { default: 16, eaveA: 36 }  — the odd one, one override
 *
 * Which also means an unknown is just an edge with no value, so the intake
 * questions in `buildIntake` can ask about one edge the same way they ask about
 * anything else. Asymmetry stops being a special case.
 */
export interface EdgeOverhang {
  /** Metres. Any edge not named falls back to this. */
  default: number
  /** True eaves — the two low sides parallel to the ridge. A = positive side. */
  eaveA?: number
  eaveB?: number
  /** Gable rakes — the two sloped ends. A = positive side. */
  rakeA?: number
  rakeB?: number
}

/** Either one number for the whole roof, or per-edge with a default. */
export type OverhangSpec = number | EdgeOverhang

export type RoofEdge = 'eaveA' | 'eaveB' | 'rakeA' | 'rakeB'

/** The overhang for one edge, in metres. Never negative. */
export function resolveOverhang(spec: OverhangSpec | undefined, edge: RoofEdge): number {
  if (spec === undefined) return 0
  if (typeof spec === 'number') return Math.max(0, spec)
  const v = spec[edge]
  return Math.max(0, typeof v === 'number' ? v : spec.default)
}

/**
 * A gable RAKE cannot fly as far as an eave, and the limit is structural.
 *
 * The rake is carried by outlookers cantilevered over the gable wall, and they
 * are good for 24" (12" for the ladder-framed version). Past that it wants
 * engineered support — it is not a preference. An EAVE is a different member
 * entirely: the rafter tail itself cantilevers, limited by span rather than by
 * this number, so eaves are left alone.
 *
 * A 36" rake was being drawn without a word, which is the app quietly building
 * something that would not pass. Clamping is the honest default; the UI should
 * say so when it bites, rather than the number silently changing under you.
 */
export const RAKE_OUTLOOKER_MAX_M = 0.6096   // 24"

/** The rake overhang actually workable on this edge, and whether it was cut. */
export function limitedRakeOverhang(spec: OverhangSpec | undefined, edge: 'rakeA' | 'rakeB'): {
  m: number; requested: number; clamped: boolean
} {
  const requested = resolveOverhang(spec, edge)
  const m = Math.min(requested, RAKE_OUTLOOKER_MAX_M)
  return { m, requested, clamped: m < requested - 1e-6 }
}

/** True when the edges disagree — worth saying out loud in the UI. */
export function overhangIsAsymmetric(spec: OverhangSpec | undefined): boolean {
  if (spec === undefined || typeof spec === 'number') return false
  const edges: RoofEdge[] = ['eaveA', 'eaveB', 'rakeA', 'rakeB']
  const first = resolveOverhang(spec, edges[0])
  return edges.some((e) => resolveOverhang(spec, e) !== first)
}

// ── Gable roof (common rafters + ridge) ──────────────────────────────────────

/**
 * A gable roof over a traced rectangle: common rafters at on-centre spacing
 * sloping from each eave up to a ridge board, with the gable ends on the short
 * sides. Built centred on origin with the EAVES at y=0 (the caller seats the
 * group on the wall top plate); the ridge rises by half-span × pitch.
 *
 * Same pull-to-place flow as floors; hip/valley/shed are future profiles that
 * reuse this builder with different rafter geometry.
 */
export function buildGableRoof(opts: {
  lenX: number; lenZ: number; pitch: number; ocM: number; opacity?: number
  /** Per-edge eave overhang. The tails, deck and shingles run out over it. */
  overhangM?: OverhangSpec
  /** The wall cladding, so the gable ends match the walls below them.
   *  Null means cladding is switched OFF — draw none, rather than falling back
   *  to a default colour and leaving two triangles up when the layer is hidden. */
  cladding?: CladdingSpec | null
  /** Envelope sheathing visibility, so the gable sheathing hides with the rest. */
  sheathingVisible?: boolean
  /** Which way the ridge runs. Left out, along the longer side. */
  ridgeAxis?: 'x' | 'z'
  /** Specified roof snow load, kPa (NBC 9.4.2.2). Sizes the rafters. Left out, 2.0. */
  snowKPa?: number
  /** Width of the top plate the rafters seat on, metres. Left out, a 2x6 wall. */
  plateWidthM?: number
}): THREE.Group {
  const { lenX, lenZ, pitch, ocM, opacity = 1 } = opts
  const g = new THREE.Group()
  if (lenX < 0.2 || lenZ < 0.2) return g
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#c79a5e'), roughness: 0.75, metalness: 0,
    transparent: opacity < 1, opacity,
  })
  const RW = 0.038   // rafter width
  // The ridge runs along the LONGER side, unless the caller names the axis:
  // a garage's ridge runs out from the house whatever its own shape.
  const spanAlongX = opts.ridgeAxis ? opts.ridgeAxis === 'z' : lenX <= lenZ
  const span = spanAlongX ? lenX : lenZ
  const runLen = spanAlongX ? lenZ : lenX
  const half = span / 2
  const rise = Math.max(0.1, half * pitch)
  const angle = Math.atan2(rise, half)
  /** Actual gradient of the built slope — `rise` is clamped, so `pitch` can lie. */
  const slope = rise / half
  /**
   * THE RAFTER IS SIZED FOR ITS SPAN AND ITS SNOW (services/rafterSizing).
   * It was a 2x8 on every roof. Its span is level, plate to ridge: half the
   * building, the way the NBC span tables measure a sloping member.
   */
  const rafter = rafterFor(half, ocM, opts.snowKPa ?? DEFAULT_ROOF_SNOW_KPA)
  const RT = rafter.depthM
  /**
   * THE RAFTER SEATS ON THE PLATE WITH A BIRDSMOUTH.
   *
   * The roof line used to run through the outside top corner of the wall with
   * the rafter centred on it, so half of every rafter sank into the wall: a
   * notch of half the plumb depth, deeper than any framer would cut. The seat
   * now sits a third of the way up the plumb cut, no longer than the plate is
   * wide, and the whole roof stands on it.
   *
   * The deck, shingles and eave all hang off the rafter's TOP edge, which stays
   * TOP_OFF above the roof line as it always was. A deeper rafter grows
   * downward, and the roof is lifted by whatever puts the seat on the plate.
   * The lift goes on in buildRoofByType, to the roof and its eave together, so
   * inside this group the plate top sits at y = -plateLift.
   */
  const TOP_OFF = 0.092
  const seat = birdsmouth(RT, slope, opts.plateWidthM ?? 0.140)
  const plateLift = seat.hapM - TOP_OFF / Math.cos(angle)
  const plateY = -plateLift
  g.userData.plateLiftM = plateLift
  g.userData.rafter = { label: rafter.label, maxSpanM: rafter.maxSpanM, beyondTable: rafter.beyondTable, spanM: half }
  g.userData.birdsmouth = seat
  /** How far the rafter reaches below the roof line, for the rake board. */
  g.userData.rafterBelowM = RT - TOP_OFF

  /**
   * THE TAIL IS PART OF THE ROOF.
   *
   * The sloped assembly used to stop dead at the wall, and a separate boxed
   * soffit was hung outside it at a flat height just under the eave line. So
   * the model had an overhang, and then more overhang: three feet of bare
   * soffit projecting past the last course of shingles, with nothing over it.
   *
   * On a real roof there is one edge, not two. The rafter TAILS continue past
   * the plate, the deck runs out over them, the shingles lap the drip edge, and
   * the fascia closes the tail ends — which sit `overhang × slope` BELOW the
   * wall top, because the tail is still descending. The soffit then runs level
   * from the wall back to the bottom of that fascia.
   *
   * Each eave resolves its own overhang, so the two sides need not match.
   */
  /**
   * THE DECK RUNS PAST THE GABLE TOO.
   *
   * The eave fix ran the tails out ACROSS the slope, and left the other axis
   * exactly as broken: the deck and shingles still spanned the footprint, while
   * the rake flew 0.92 m past each gable end with open sky over it. Measured —
   * deck to x ±5.50, rake fascia to ±6.42. Same defect, turned ninety degrees.
   *
   * On a real roof the sheathing overhangs the gable wall and the barge board
   * caps its edge; that projection is what the rake IS. Each end takes its own
   * rake overhang, so the run is the footprint plus both, shifted toward
   * whichever end projects further.
   */
  const rakeA = limitedRakeOverhang(opts.overhangM, 'rakeA').m
  const rakeB = limitedRakeOverhang(opts.overhangM, 'rakeB').m
  const deckRun = runLen + rakeA + rakeB
  const deckShift = (rakeA - rakeB) / 2

  const eaveEdge = (sign: 1 | -1): RoofEdge => (sign > 0 ? 'eaveA' : 'eaveB')
  /** Geometry of one slope, ridge to tail end, for the eave on that side. */
  const slopeOf = (sign: 1 | -1) => {
    const ovh = resolveOverhang(opts.overhangM, eaveEdge(sign))
    const run = half + ovh                       // horizontal, ridge to tail
    return {
      ovh,
      len: run * Math.hypot(1, slope),           // along the slope (collinear)
      midAcross: sign * (run / 2),               // midpoint across
      midY: (rise - ovh * slope) / 2,            // midpoint height
      tailY: -ovh * slope,                       // deck line at the tail end
    }
  }

  const rafterInfo = `Rafter · ${rafter.label} · ${Math.round(pitch * 12)}:12${rafter.beyondTable ? ' · past the span table, needs an engineer' : ''}`
  const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, rx: number, ry: number, rz: number, info: string) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    m.position.set(x, y, z)
    m.rotation.set(rx, ry, rz)
    m.castShadow = true; m.receiveShadow = true
    m.userData.layer = 'roof'
    m.userData.info = info
    g.add(m)
  }

  // Rafter pairs at OC along the ridge run, plus one flush to each gable end.
  const halfRun = runLen / 2
  const ps: number[] = [-halfRun + RW / 2, halfRun - RW / 2]
  for (let p = -halfRun + RW / 2 + Math.max(0.3, ocM); p < halfRun - RW / 2; p += Math.max(0.3, ocM)) ps.push(p)

  // Each slope carries its own length and midpoint now, because the two eaves
  // may overhang by different amounts.
  const slopeNeg = slopeOf(-1)
  const slopePos = slopeOf(1)
  /**
   * Each rafter is cut to its real shape: plumb cut at the ridge, a birdsmouth
   * over the plate, and a plumb cut at the tail where the fascia goes on. Drawn
   * in (across, up) with `across` measured out from the ridge on this slope,
   * then turned to face the run. One shape per slope, shared by every rafter.
   */
  const RIDGE_T = RW
  const cosA = Math.cos(angle)
  const rafterGeo = (sign: 1 | -1) => {
    const sl = sign > 0 ? slopePos : slopeNeg
    const line = (a: number) => rise - slope * a
    const top = (a: number) => line(a) + TOP_OFF / cosA
    const bot = (a: number) => line(a) + (TOP_OFF - RT) / cosA
    const a0 = RIDGE_T / 2
    const aT = half + sl.ovh
    const pts: [number, number][] = [[a0, top(a0)], [aT, top(aT)]]
    if (aT > half + 1e-4) pts.push([aT, bot(aT)])
    pts.push([half, bot(half)], [half, plateY], [half - seat.seatM, plateY], [a0, bot(a0)])
    // Wind the outline the same way on both slopes, so neither turns inside out.
    if (sign < 0) pts.reverse()
    const shape = new THREE.Shape()
    pts.forEach(([a, y], i) => (i === 0 ? shape.moveTo(sign * a, y) : shape.lineTo(sign * a, y)))
    shape.closePath()
    const geo = new THREE.ExtrudeGeometry(shape, { depth: RW, bevelEnabled: false })
    geo.translate(0, 0, -RW / 2)
    return geo
  }
  const addRafter = (geo: THREE.BufferGeometry, p: number) => {
    const m = new THREE.Mesh(geo, mat)
    if (spanAlongX) m.position.set(0, 0, p)
    else { m.rotation.y = -Math.PI / 2; m.position.set(p, 0, 0) }
    m.castShadow = true; m.receiveShadow = true
    m.userData.layer = 'roof'
    m.userData.info = rafterInfo
    g.add(m)
  }
  const geoNeg = rafterGeo(-1)
  const geoPos = rafterGeo(1)
  for (const p of ps) { addRafter(geoNeg, p); addRafter(geoPos, p) }
  /**
   * The ridge board covers the whole plumb cut of every rafter that lands on
   * it: the next stock size at least as deep as that cut.
   */
  const ridgeStock = RAFTER_STOCK.find((st) => st.depthM >= seat.plumbM - 1e-6) ?? RAFTER_STOCK[RAFTER_STOCK.length - 1]
  const ridgeTop = rise - slope * (RIDGE_T / 2) + TOP_OFF / cosA
  const ridgeY = ridgeTop - ridgeStock.depthM / 2
  const ridgeInfo = `Ridge board · ${ridgeStock.label}`
  if (spanAlongX) addBox(RIDGE_T, ridgeStock.depthM, runLen, 0, ridgeY, 0, 0, 0, 0, ridgeInfo)
  else addBox(runLen, ridgeStock.depthM, RIDGE_T, 0, ridgeY, 0, 0, 0, 0, ridgeInfo)

  /**
   * SHEATHE AND SHINGLE IT.
   *
   * A pitched roof was rafters, a ridge and ties — correct framing and, to
   * anyone who is not a framer, an unfinished building. A house reads as
   * finished from its roof before anything else, so bare sticks up there undo
   * every other finish on the model.
   *
   * Deck first, then courses of shingles stepping up the slope, each course
   * standing slightly proud of the one below so it throws a shadow line —
   * exactly the trick the lap siding uses, and for the same reason: the shadow
   * is what the eye reads as texture.
   */
  const DECK_T = 0.012
  const SHINGLE_EXP = 0.143            // 5-5/8" exposure, standard 3-tab
  const SHINGLE_T = 0.006
  const deckMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#8d8f93'), roughness: 0.95, metalness: 0,
    transparent: opacity < 1, opacity,
  })
  const shingleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#4b4f55'), roughness: 0.92, metalness: 0,
    transparent: opacity < 1, opacity,
  })
  const FELT_T = 0.002
  const feltMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#23262b'), roughness: 1, metalness: 0,
    transparent: opacity < 1, opacity,
  })
  /** Lay a deck + its shingles on one slope. `sign` is which side of the ridge. */
  const clad = (sign: 1 | -1) => {
    // The rafters on the far side sit at MINUS the pitch: a slope centred at
    // +half/2 descends as it runs out to the eave. Taking `sign * angle` here
    // tilted every clad surface the opposite way to the sticks beneath it, so
    // the roof climbed to the eaves and dipped at the ridge — a butterfly, with
    // the courses running downhill. One sign governs all three things that must
    // agree: the panel's tilt, the direction the courses step, and which way the
    // offset normal lifts them clear of the rafter.
    const a = -sign * angle
    // Straight up out of the rafter's own plane.
    const nx = -Math.sin(a), ny = Math.cos(a)
    // Follow THIS slope's own tail, so the deck reaches the fascia on an eave
    // that overhangs further than its opposite number.
    const sl = sign > 0 ? slopePos : slopeNeg
    const rafterLen = sl.len
    const cx = sl.midAcross, cy = sl.midY
    const put = (mat: THREE.Material, t: number, off: number, alongOff: number, info: string) => {
      const px = cx + nx * off + Math.cos(a) * alongOff
      const py = cy + ny * off + Math.sin(a) * alongOff
      const m = spanAlongX
        ? new THREE.Mesh(new THREE.BoxGeometry(rafterLen, t, deckRun), mat)
        : new THREE.Mesh(new THREE.BoxGeometry(deckRun, t, rafterLen), mat)
      if (spanAlongX) { m.position.set(px, py, deckShift); m.rotation.set(0, 0, a) }
      else { m.position.set(deckShift, py, px); m.rotation.set(-a, 0, 0) }
      m.castShadow = true; m.receiveShadow = true
      m.userData.layer = 'roof'; m.userData.info = info
      g.add(m)
    }
    // The deck lies on the rafters' TOP edge, TOP_OFF over the roof line
    // whatever the rafter's depth (the rafter grows downward). Placing it at
    // half the rafter depth sank it into a 2x4 or 2x6 and floated it over a
    // 2x10 once the rafters were sized.
    put(deckMat, DECK_T, TOP_OFF + DECK_T / 2, 0, 'Roof sheathing · 1/2" OSB')
    /**
     * FELT, BETWEEN THE DECK AND THE SHINGLES.
     *
     * Nothing is ever nailed straight to bare deck. The underlayment goes down
     * first, and it is the layer that actually keeps water out when a shingle
     * lifts — the shingles are the wear course over it. Leaving it out made the
     * assembly wrong in the same way an untaped housewrap is wrong: covered,
     * not detailed.
     *
     * Its own layer tag, so it toggles and X-rays with the rest of the roof
     * build-up rather than being invisible inside the deck.
     */
    put(feltMat, FELT_T, TOP_OFF + DECK_T + FELT_T / 2, 0, 'Underlayment · #15 felt')

    /**
     * Courses, starting AT THE EAVE and working up — the way they are nailed.
     *
     * They used to start at the ridge and step down a whole number of
     * exposures, which left the remainder bare at the eave: the one edge on a
     * roof that must never be short, since that is where the water leaves. The
     * last course now laps over the ridge instead, which is what actually
     * happens on site before the cap goes on.
     */
    const base = TOP_OFF + DECK_T + FELT_T + SHINGLE_T / 2
    const n = Math.max(1, Math.ceil(rafterLen / SHINGLE_EXP))
    for (let i = 0; i < n; i++) {
      const alongOff = rafterLen / 2 - (i + 0.5) * SHINGLE_EXP
      const m = spanAlongX
        ? new THREE.Mesh(new THREE.BoxGeometry(SHINGLE_EXP * 1.06, SHINGLE_T, deckRun), shingleMat)
        : new THREE.Mesh(new THREE.BoxGeometry(deckRun, SHINGLE_T, SHINGLE_EXP * 1.06), shingleMat)
      const px = cx + nx * base + Math.cos(a) * alongOff
      const py = cy + ny * base + Math.sin(a) * alongOff
      if (spanAlongX) { m.position.set(px, py, deckShift); m.rotation.set(0, 0, a) }
      else { m.position.set(deckShift, py, px); m.rotation.set(-a, 0, 0) }
      m.castShadow = true; m.receiveShadow = true
      m.userData.layer = 'roof'; m.userData.info = 'Asphalt shingles'
      g.add(m)
    }

    /**
     * RIDGE CAP — the course that folds over the peak.
     *
     * Two flat planes meeting at an apex leave a V-shaped notch along the top,
     * and you could see the ridge board down it: a thin orange line running the
     * length of the roof, which is not something you ever see on a finished
     * house. Forty-four of 3,600 downward rays were landing on the ridge board
     * through that seam.
     *
     * On site the cap is a shingle bent over the peak. Here it is one short
     * piece per slope that overshoots the apex, so the two overlap and close
     * the seam from both sides.
     */
    // A LINE OF CAP SHINGLES, not one long piece. The ridge is capped with
    // individual shingles bent over the peak at their own exposure; drawing it
    // as a single extrusion gave a smooth bar with none of the joints that make
    // a ridge read as shingled. It also stands properly off the field now —
    // one shingle thickness barely proud read as nothing, so the two planes
    // still looked simply butted.
    const CAP_LEN = SHINGLE_EXP * 2.1
    const CAP_T = SHINGLE_T * 2.4
    const capAlong = -rafterLen / 2            // STRADDLE the apex, half either side
    const capOff = base + SHINGLE_T * 1.6      // stands off the field
    const capX = cx + nx * capOff + Math.cos(a) * capAlong
    const capY = cy + ny * capOff + Math.sin(a) * capAlong
    const capCount = Math.max(1, Math.round(deckRun / SHINGLE_EXP))
    const capPitch = deckRun / capCount
    for (let i = 0; i < capCount; i++) {
      const alongRidge = deckShift - deckRun / 2 + (i + 0.5) * capPitch
      const piece = spanAlongX
        ? new THREE.Mesh(new THREE.BoxGeometry(CAP_LEN, CAP_T, capPitch * 0.9), shingleMat)
        : new THREE.Mesh(new THREE.BoxGeometry(capPitch * 0.9, CAP_T, CAP_LEN), shingleMat)
      if (spanAlongX) { piece.position.set(capX, capY, alongRidge); piece.rotation.set(0, 0, a) }
      else { piece.position.set(alongRidge, capY, capX); piece.rotation.set(-a, 0, 0) }
      piece.castShadow = true; piece.receiveShadow = true
      piece.userData.layer = 'roof'; piece.userData.info = 'Ridge cap shingle'
      g.add(piece)
    }
  }
  clad(1); clad(-1)

  // ── Complete the framing: ties + gable-end studs (not rafters alone) ──
  // Spec: rafter ties ≤24" OC in the lower third; collar ties ≤48" OC in the
  // upper third; gable studs 16" OC (see research notes).
  const TT = 0.089, TW2 = 0.038
  /**
   * THE TIE SITS ON THE PLATE. It was floating above it.
   *
   * `min(rise * 0.2, 0.3)` put the tie up to 300mm above the eave line while it
   * still spanned wall to wall. But the roof is at its LOWEST out there — the
   * rafter is about 103mm deep at the plate — so the last stretch of every tie
   * came out through the roof surface. Forty-two of 3,600 downward rays landed
   * on a tie instead of a shingle: two combs of sticks lying on the shingles,
   * parallel to the ridge, which is exactly what it looked like.
   *
   * A member spanning wall to wall IS a ceiling joist, and a ceiling joist
   * bears on the top plate. Sitting it there puts its top at 89mm, under the
   * rafter's 103mm, so the roof passes over it the whole way. (A rafter tie
   * carried higher up is a different member and a SHORTER one — it lands on the
   * rafters rather than the plates, the way the collar ties below already do.)
   */
  const tieY = plateY + TT / 2                  // bearing on the top plate
  const collarY = rise * 0.66                    // collar ties in the upper third
  const collarHalf = half * (1 - collarY / rise) // rafter half-width at collar height
  const studOC = 0.4064                          // 16"
  for (const p of ps) {                          // ceiling/rafter tie at every rafter
    if (spanAlongX) addBox(span, TT, TW2, 0, tieY, p, 0, 0, 0, 'Ceiling/rafter tie')
    else addBox(TW2, TT, span, p, tieY, 0, 0, 0, 0, 'Ceiling/rafter tie')
  }
  for (let p = -halfRun + 0.3; p <= halfRun; p += 1.219) { // collar ties ~48" OC
    if (spanAlongX) addBox(2 * collarHalf, TT, TW2, 0, collarY, p, 0, 0, 0, 'Collar tie')
    else addBox(TW2, TT, 2 * collarHalf, p, collarY, 0, 0, 0, 0, 'Collar tie')
  }
  for (const gp of [-halfRun + RW / 2, halfRun - RW / 2]) { // gable-end studs
    for (let s = -half + studOC; s < half; s += studOC) {
      // From the plate up to the underside of the end rafter.
      const hAt = Math.max(0.05, rise * (1 - Math.abs(s) / half) + (TOP_OFF - RT) / Math.cos(angle) - plateY)
      // A 2x4 on edge, its 3-1/2" across the wall like any stud. It was drawn
      // 1-1/2" square, a stick no yard sells.
      if (spanAlongX) addBox(TW2, hAt, GABLE_STUD_D, s, plateY + hAt / 2, gp, 0, 0, 0, 'Gable stud')
      else addBox(GABLE_STUD_D, hAt, TW2, gp, plateY + hAt / 2, s, 0, 0, 0, 'Gable stud')
    }
  }

  /**
   * SKIN THE GABLE ENDS.
   *
   * The wall cladding stops dead at the top plate, because a wall is a wall and
   * knows nothing about the roof above it. That left the triangle at each end
   * as bare studs with rake trim round it — from the street, a finished house
   * with two holes punched in the ends of it.
   *
   * A gable end is just wall carried on up: studs, sheathing, siding, same as
   * below. It is built HERE rather than in the envelope layer because this is
   * the only place that knows where the triangle is — the roof owns the pitch,
   * the span and the rake, and handing all three to the wall builder to
   * reconstruct would be three chances to disagree.
   *
   * Tagged 'sheathing' and 'cladding' so the pieces sort with their own kind
   * for X-ray, explode and the layer toggles rather than reading as roof.
   */
  const GABLE_SHEATH_T = 0.011           // 7/16" OSB
  /**
   * THE GABLE MATCHES THE WALLS. It is the same wall, carried up.
   *
   * The skin used to hard-code a cream colour and a 7" lap, so a house clad in
   * brick or stucco still got clapboard above the plate — two different
   * buildings meeting at the top plate. It now takes the same CladdingSpec the
   * walls are built from: same material, same colour, same exposure. Where the
   * cladding has no exposure at all (stucco, rainscreen panel) there are no
   * courses to draw, which is also correct — stucco has no shadow lines.
   */
  const gableClad = opts.cladding ?? null
  const GABLE_SIDING_T = gableClad?.thicknessM ?? 0.019
  /**
   * The triangle is bounded by the plate below and the UNDERSIDE OF THE DECK
   * above — not by the rafter centre line.
   *
   * Cutting it to the centre line left a wedge of open air along both slopes,
   * widest at the ridge, so the peak read as unsided from outside. The deck
   * underside is that same line lifted by half a rafter depth, measured
   * VERTICALLY (hence /cos): a perpendicular offset is not a vertical one on a
   * slope. Lifting the apex by that much and letting the sloped edges run out
   * to where they now meet the plate puts the sheathing tight under the deck
   * the whole way up. The few extra centimetres past the wall line are buried
   * in the eave.
   */
  const deckLift = TOP_OFF / Math.cos(angle)
  // The triangle stands on the plate, which the birdsmouth sets at plateY.
  const triHalf = (rise + deckLift - plateY) / Math.max(0.05, slope)
  const gableTri = new THREE.Shape()
  gableTri.moveTo(-triHalf, plateY)
  gableTri.lineTo(triHalf, plateY)
  gableTri.lineTo(0, rise + deckLift)
  gableTri.closePath()
  /**
   * The gable skins are part of the ENVELOPE, so they hide with it. They are
   * built here because only the roof knows where the triangle is, but that is
   * an implementation detail — to the user they are sheathing and siding, and
   * turning sheathing off while two triangles of it stay up at the gables is
   * the switch lying. Measured: cladding 303 → 28 and sheathing 78 → 2, the
   * survivors being exactly these.
   */
  const gableSkins = [
    { t: GABLE_SHEATH_T, layer: 'sheathing', info: 'Gable sheathing · 7/16" OSB',
      mat: new THREE.MeshStandardMaterial({
        color: new THREE.Color('#c9a273'), roughness: 0.9, metalness: 0,
        transparent: opacity < 1, opacity, side: THREE.DoubleSide,
      }) },
    { t: GABLE_SIDING_T, layer: 'cladding', info: `Gable ${(gableClad?.label ?? 'siding').toLowerCase()}`,
      mat: new THREE.MeshStandardMaterial({
        color: new THREE.Color(gableClad?.color ?? '#dcd6c8'), roughness: 0.85, metalness: 0,
        transparent: opacity < 1, opacity, side: THREE.DoubleSide,
      }) },
  ]
  /**
   * The siding goes on in COURSES, not as one panel.
   *
   * A single flat triangle is technically clad and reads, from the street, as
   * bare board — which is why the peak still looked unsided even once the
   * geometry was there and measurably the outermost surface. Siding is only
   * legible as siding because of the shadow line under every course. The wall
   * builder below already lays lap courses for exactly this reason; the gable
   * was the one face still being painted on in one stroke.
   *
   * Each course is sized at its own mid-height, so it sits within the triangle
   * to within half a course at the rake — where the barge board covers it — and
   * a small reveal is left between courses for the sheathing to read as the
   * shadow beneath.
   */
  const gableSidingMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(gableClad?.color ?? '#dcd6c8'), roughness: 0.85, metalness: 0,
    transparent: opacity < 1, opacity, side: THREE.DoubleSide,
  })
  const LAP_EXPOSURE = gableClad?.exposureM ?? 0.178
  const apexY = rise + deckLift
  const showSheath = opts.sheathingVisible !== false
  const showClad = !!gableClad
  const activeSkins = gableSkins.filter((k) =>
    k.layer === 'sheathing' ? showSheath : showClad)
  for (const gp of [-halfRun + RW / 2, halfRun - RW / 2]) {
    const outward = gp >= 0 ? 1 : -1
    let off = TW2 / 2                    // start at the outer face of the studs
    for (const skin of activeSkins) {
      const geo = new THREE.ExtrudeGeometry(gableTri, { depth: skin.t, bevelEnabled: false })
      geo.translate(0, 0, -skin.t / 2)   // centre it so the plane maths is the panel's middle
      const m = new THREE.Mesh(geo, skin.mat)
      const plane = gp + outward * (off + skin.t / 2)
      // The shape is drawn in XY with x ACROSS the gable. When the ridge runs
      // along X the across-axis is already world X; otherwise turn it to face
      // down Z. The triangle is symmetric, so which way it turns does not
      // matter — only that the extrusion ends up on the gable's own axis.
      if (spanAlongX) m.position.set(0, 0, plane)
      else { m.rotation.y = Math.PI / 2; m.position.set(plane, 0, 0) }
      m.castShadow = true; m.receiveShadow = true
      m.userData.layer = skin.layer
      m.userData.info = skin.info
      g.add(m)
      off += skin.t
    }

    // Lap courses over the sheathing — only when cladding is shown at all, and
    // only for cladding that HAS courses.
    if (!showClad) continue
    if (gableClad && gableClad.exposureM == null) continue
    const courses = Math.max(1, Math.ceil((apexY - plateY) / LAP_EXPOSURE))
    for (let i = 0; i < courses; i++) {
      const y0 = plateY + i * LAP_EXPOSURE
      const y1 = Math.min(apexY, y0 + LAP_EXPOSURE)
      // Width AT THE STRIP'S OWN HEIGHT. Taking it at the course mid-height and
      // then standing the strip at the course TOP made every one of them too
      // wide for where it sat, so each poked past the rake on both sides — a
      // row of dashes down each gable end, which is what the siding course
      // lines had turned into.
      const w = 2 * triHalf * (apexY - y1) / (apexY - plateY)
      if (w < 0.05) continue
      // A STRIP, not a panel. Sizing whole courses to the triangle left the
      // sheathing showing through in notches at the rake — 47 of 481 rays on a
      // gable face — because a rectangle cannot fill a tapering course. The
      // solid triangle beneath does the covering; these are only the butt edges
      // that throw the shadow, which is the whole reason siding reads as siding.
      const h = 0.018
      const plane = gp + outward * (off + GABLE_SIDING_T / 2)
      const c = new THREE.Mesh(
        spanAlongX
          ? new THREE.BoxGeometry(w, h, GABLE_SIDING_T)
          : new THREE.BoxGeometry(GABLE_SIDING_T, h, w),
        gableSidingMat,
      )
      const yLine = y1                    // the butt edge of the course
      if (spanAlongX) c.position.set(0, yLine, plane)
      else c.position.set(plane, yLine, 0)
      c.castShadow = true; c.receiveShadow = true
      c.userData.layer = 'cladding'
      c.userData.info = `Gable ${(gableClad?.label ?? 'siding').toLowerCase()} · course`
      g.add(c)
    }
  }
  return g
}

// ── Additional roof types (hip / shed / flat) ────────────────────────────────
// Shared stock + helpers so every roof type frames consistently with the gable.
const ROOF_RT = 0.184   // rafter depth (≈ 2×8)
const ROOF_RW = 0.038   // rafter width
/** BCBC 9.23.14.6: hip and valley rafters at least 50 mm deeper than the
 *  commons. Over 2x8 commons that is a 2x10 (235 mm). */
const HIP_RT = 0.235
/** A gable stud's depth across the wall: a 2x4 on edge. */
const GABLE_STUD_D = 0.089

function roofMat(opacity: number) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color('#c79a5e'), roughness: 0.75, metalness: 0,
    transparent: opacity < 1, opacity,
  })
}
function addRoofBox(
  g: THREE.Group, mat: THREE.Material,
  w: number, h: number, d: number, x: number, y: number, z: number,
  rx: number, ry: number, rz: number, info: string,
) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
  m.position.set(x, y, z)
  m.rotation.set(rx, ry, rz)
  m.castShadow = true; m.receiveShadow = true
  m.userData.layer = 'roof'
  m.userData.info = info
  g.add(m)
}
/** Evenly-spaced positions along a run (outer member at each end + OC between). */
function roofRun(runLen: number, ocM: number, memberW: number): number[] {
  const halfRun = runLen / 2
  const ps: number[] = [-halfRun + memberW / 2, halfRun - memberW / 2]
  for (let p = -halfRun + memberW / 2 + Math.max(0.3, ocM); p < halfRun - memberW / 2; p += Math.max(0.3, ocM)) ps.push(p)
  return ps
}

/** Shed / mono-pitch / lean-to — a single slope across the shorter side. */
export function buildShedRoof(opts: {
  lenX: number; lenZ: number; pitch: number; ocM: number; opacity?: number
}): THREE.Group {
  const { lenX, lenZ, pitch, ocM, opacity = 1 } = opts
  const g = new THREE.Group()
  if (lenX < 0.2 || lenZ < 0.2) return g
  const mat = roofMat(opacity)
  const slopeAlongX = lenX <= lenZ
  const span = slopeAlongX ? lenX : lenZ
  const runLen = slopeAlongX ? lenZ : lenX
  const rise = Math.max(0.1, span * pitch)
  const rafterLen = Math.hypot(span, rise)
  const angle = Math.atan2(rise, span)
  const info = `Shed rafter · ${Math.round(pitch * 12)}:12`
  for (const p of roofRun(runLen, ocM, ROOF_RW)) {
    if (slopeAlongX) addRoofBox(g, mat, rafterLen, ROOF_RT, ROOF_RW, 0, rise / 2, p, 0, 0, angle, info)
    else addRoofBox(g, mat, ROOF_RW, ROOF_RT, rafterLen, p, rise / 2, 0, angle, 0, 0, info)
  }
  if (slopeAlongX) {
    addRoofBox(g, mat, ROOF_RW, ROOF_RT, runLen, span / 2, rise, 0, 0, 0, 0, 'High wall beam')
    addRoofBox(g, mat, ROOF_RW, ROOF_RT, runLen, -span / 2, 0, 0, 0, 0, 0, 'Low wall plate')
  } else {
    addRoofBox(g, mat, runLen, ROOF_RT, ROOF_RW, 0, rise, span / 2, 0, 0, 0, 'High wall beam')
    addRoofBox(g, mat, runLen, ROOF_RT, ROOF_RW, 0, 0, -span / 2, 0, 0, 0, 'Low wall plate')
  }
  return g
}

/** Flat roof — horizontal joists across the shorter span + a membrane deck. */
export function buildFlatRoof(opts: {
  lenX: number; lenZ: number; ocM: number; opacity?: number
}): THREE.Group {
  const { lenX, lenZ, ocM, opacity = 1 } = opts
  const g = new THREE.Group()
  if (lenX < 0.2 || lenZ < 0.2) return g
  const mat = roofMat(opacity)
  const JT = 0.235, JW = 0.038   // ≈ 2×10 roof joists
  const spanAlongX = lenX <= lenZ
  const span = spanAlongX ? lenX : lenZ
  const runLen = spanAlongX ? lenZ : lenX
  for (const p of roofRun(runLen, ocM, JW)) {
    if (spanAlongX) addRoofBox(g, mat, span, JT, JW, 0, 0, p, 0, 0, 0, 'Roof joist · flat')
    else addRoofBox(g, mat, JW, JT, span, p, 0, 0, 0, 0, 0, 'Roof joist · flat')
  }
  const deckMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3b3f46'), roughness: 0.92, metalness: 0,
    transparent: opacity < 1, opacity,
  })
  const deck = new THREE.Mesh(new THREE.BoxGeometry(lenX, 0.03, lenZ), deckMat)
  deck.position.set(0, JT / 2 + 0.015, 0)
  deck.castShadow = true; deck.receiveShadow = true
  deck.userData.layer = 'roof'; deck.userData.info = 'Flat roof membrane'
  g.add(deck)
  return g
}

/**
 * Q-deck (steel deck) roof — open-web steel joists across the short span, the
 * 1-1/2" fluted deck across them, then vapour retarder, polyiso, cover board
 * and a 2-ply SBS membrane (services/steelDeckRoof). Built with the span along
 * X, then turned if the short side is along Z. The joists sit on the wall top
 * (y = 0). Each joist's chords and webs are merged into one mesh, so a long
 * building is a few dozen meshes, not thousands.
 */
export function buildSteelDeckRoof(opts: {
  lenX: number; lenZ: number; opacity?: number
}): THREE.Group {
  const { lenX, lenZ, opacity = 1 } = opts
  const g = new THREE.Group()
  if (lenX < 0.2 || lenZ < 0.2) return g
  const spanAlongX = lenX <= lenZ
  const span = spanAlongX ? lenX : lenZ
  const run = spanAlongX ? lenZ : lenX
  const see = (m: THREE.MeshStandardMaterial) => { m.transparent = opacity < 1; m.opacity = opacity; return m }
  const tag = (m: THREE.Mesh, info: string) => {
    m.castShadow = true; m.receiveShadow = true
    m.userData.layer = 'roof'; m.userData.info = info
    g.add(m)
    return m
  }

  // ── The joists: double-angle chords top and bottom, round-bar webs zigzagging between. ──
  const jd = owsjDepth(span)
  const IN = 0.0254
  const chordH = 2 * IN, chordW = 4.5 * IN, webD = 1 * IN
  const panel = Math.max(jd, 24 * IN)
  const steel = see(new THREE.MeshStandardMaterial({ color: '#5b6470', roughness: 0.45, metalness: 0.6 }))
  const jointLabel = `Open-web steel joist, ${Math.round(jd / IN)}" deep, ${Math.round(STEEL_DECK.joistOc / (12 * IN))}'-0" o.c.`
  for (const z of owsjPositions(run)) {
    const parts: THREE.BufferGeometry[] = []
    const box = (w: number, h: number, d: number, x: number, y: number, rz = 0) => {
      const b = new THREE.BoxGeometry(w, h, d)
      if (rz) b.rotateZ(rz)
      b.translate(x, y, z)
      parts.push(b)
    }
    box(span, chordH, chordW, 0, jd - chordH / 2)
    box(Math.max(0.1, span - 2 * panel), chordH, chordW, 0, chordH / 2)
    const n = Math.max(2, Math.round(span / panel))
    const step = span / n
    const rise = jd - chordH
    for (let i = 0; i < n; i++) {
      const xa = -span / 2 + i * step
      const len = Math.hypot(step, rise)
      const ang = Math.atan2(rise, step) * (i % 2 === 0 ? 1 : -1)
      box(len, webD, webD, xa + step / 2, chordH / 2 + rise / 2, ang)
    }
    const merged = mergeGeometries(parts)
    for (const b of parts) b.dispose()
    if (merged) tag(new THREE.Mesh(merged, steel), jointLabel)
  }

  // ── The deck: one fluted sheet over the whole roof, the flutes running across the joists. ──
  const top = deckProfile(span)
  const t = Math.max(STEEL_DECK.thick, 0.003)
  const shape = new THREE.Shape()
  shape.moveTo(top[0][0], top[0][1])
  for (const [x, y] of top.slice(1)) shape.lineTo(x, y)
  for (const [x, y] of [...top].reverse()) shape.lineTo(x, y - t)
  shape.closePath()
  const deckGeo = new THREE.ExtrudeGeometry(shape, { depth: run, bevelEnabled: false, steps: 1 })
  deckGeo.translate(0, jd, -run / 2)
  const deckMat = see(new THREE.MeshStandardMaterial({ color: '#b8bec6', roughness: 0.35, metalness: 0.7, side: THREE.DoubleSide }))
  tag(new THREE.Mesh(deckGeo, deckMat), 'Steel roof deck (Q-deck), 1-1/2" deep, flutes at 6", 22 ga galvanized, 36" sheets')

  // ── On the deck: each layer a little short of the one under it, so the edge shows them all. ──
  let y = jd + STEEL_DECK.depth
  DECK_LAYERS.forEach((l, i) => {
    const inset = (i + 1) * DECK_LAYER_STEP
    const w = Math.max(0.1, span - 2 * inset), d = Math.max(0.1, run - 2 * inset)
    const m = see(new THREE.MeshStandardMaterial({ color: l.color, roughness: 0.9, metalness: 0 }))
    const mesh = tag(new THREE.Mesh(new THREE.BoxGeometry(w, l.t, d), m), l.label)
    mesh.position.set(0, y + l.t / 2, 0)
    y += l.t
  })

  if (!spanAlongX) g.rotation.y = Math.PI / 2
  g.userData.steelDeck = true
  return g
}

/** Hip — ridge along the longer side, all four sides slope (both ends hipped). */
export function buildHipRoof(opts: {
  lenX: number; lenZ: number; pitch: number; ocM: number; opacity?: number
}): THREE.Group {
  const { lenX, lenZ, pitch, ocM, opacity = 1 } = opts
  const g = new THREE.Group()
  if (lenX < 0.2 || lenZ < 0.2) return g
  const mat = roofMat(opacity)
  // Build canonically with the ridge along X (L = long, W = short), then rotate
  // 90° if the footprint's long side is actually along Z.
  const ridgeAlongX = lenX >= lenZ
  const L = Math.max(lenX, lenZ)
  const W = Math.min(lenX, lenZ)
  const half = W / 2
  const rise = Math.max(0.1, half * pitch)
  const ridgeLen = Math.max(0, L - W)            // hips eat `half` off each end
  const angle = Math.atan2(rise, half)
  const rafterLen = Math.hypot(half, rise)
  const info = `Hip · ${Math.round(pitch * 12)}:12`

  // Ridge board.
  addRoofBox(g, mat, Math.max(ROOF_RW, ridgeLen), ROOF_RT, ROOF_RW, 0, rise, 0, 0, 0, 0, 'Ridge board')
  // Common rafters on both long sides, over the ridge portion only.
  const halfRidge = ridgeLen / 2
  const ps: number[] = []
  for (let p = -halfRidge + ROOF_RW / 2; p <= halfRidge; p += Math.max(0.3, ocM)) ps.push(p)
  if (ps.length === 0) ps.push(0)
  for (const p of ps) {
    addRoofBox(g, mat, ROOF_RW, ROOF_RT, rafterLen, p, rise / 2, -half / 2, -angle, 0, 0, info)
    addRoofBox(g, mat, ROOF_RW, ROOF_RT, rafterLen, p, rise / 2, half / 2, angle, 0, 0, info)
  }
  // Four hip rafters: each eave corner up to the nearest ridge end.
  const corners: Array<[number, number, number]> = [
    [-L / 2, -half, -ridgeLen / 2], [-L / 2, half, -ridgeLen / 2],
    [L / 2, -half, ridgeLen / 2], [L / 2, half, ridgeLen / 2],
  ]
  for (const [cx, cz, rx] of corners) {
    const c = new THREE.Vector3(cx, 0, cz)
    const r = new THREE.Vector3(rx, rise, 0)
    const dir = new THREE.Vector3().subVectors(r, c)
    const len = dir.length()
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, HIP_RT, ROOF_RW), mat)
    m.position.copy(c).addScaledVector(dir, 0.5)
    m.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.clone().normalize())
    m.castShadow = true; m.receiveShadow = true
    m.userData.layer = 'roof'; m.userData.info = 'Hip rafter'
    g.add(m)
  }

  // HIP JACKS — the short rafters from the plate up to the hip, on layout.
  // Without them the hip ends were four bare hip rafters over an empty
  // triangle, nothing to sheath and nothing tying the hips in. On the long
  // sides they carry on the commons' layout past each end of the ridge; on
  // each end wall they lay out from a king common in the middle. The hip runs
  // at 45° in plan, so a jack a distance d in from the corner has d of run.
  const oc = Math.max(0.3, ocM)
  const jackInfo = `Hip jack · ${Math.round(pitch * 12)}:12`
  for (const sx of [-1, 1]) {
    // Long sides: x past the ridge end, out toward the corner.
    for (let x = halfRidge + oc; x < L / 2 - 0.05; x += oc) {
      const zh = x - halfRidge                     // the hip's distance off the centre line here
      const run = half - zh
      if (run < 0.05) continue
      const rj = run * pitch
      const len = Math.hypot(run, rj)
      for (const sz of [-1, 1]) {
        addRoofBox(g, mat, ROOF_RW, ROOF_RT, len, sx * x, rj / 2, sz * (half + zh) / 2, sz * angle, 0, 0, jackInfo)
      }
    }
    // End walls: a king common up the middle to the ridge end, jacks either side of it.
    for (let z = 0; z < half - 0.05; z += oc) {
      const xh = halfRidge + z                     // the hip's distance off the middle here
      const run = L / 2 - xh
      if (run < 0.05) continue
      const rj = run * pitch
      const len = Math.hypot(run, rj)
      for (const sz of z === 0 ? [1] : [-1, 1]) {
        addRoofBox(g, mat, len, ROOF_RT, ROOF_RW, sx * (L / 2 + xh) / 2, rj / 2, sz * z, 0, 0, -sx * angle, z === 0 ? `King common · ${Math.round(pitch * 12)}:12` : jackInfo)
      }
    }
  }
  if (!ridgeAlongX) g.rotation.y = Math.PI / 2
  return g
}

/**
 * Fink (W-web) truss roof — the residential workhorse. Trusses at 24" OC, each
 * with 2×4 top chords, a bottom chord (ceiling), a centre king post and the
 * Fink W webs. Built canonically with the span along X, then rotated so the
 * ridge runs along the footprint's longer side.
 * Spec: SBCA / typical residential — Fink, 24" OC (see research notes).
 */
export function buildFinkTrussRoof(opts: {
  lenX: number; lenZ: number; pitch: number; ocM?: number; opacity?: number
  /** Which way the ridge runs. Left out, along the longer side. */
  ridgeAxis?: 'x' | 'z'
}): THREE.Group {
  const { lenX, lenZ, pitch, opacity = 1 } = opts
  const g = new THREE.Group()
  if (lenX < 0.2 || lenZ < 0.2) return g
  const mat = roofMat(opacity)
  const TC = 0.089   // chord depth (2×4 = 3.5")
  const TW = 0.038   // member width (1.5") — truss thickness along the run
  const OC = 0.6096  // 24" on-centre (truss spec)
  const ridgeAlongX = opts.ridgeAxis ? opts.ridgeAxis === 'x' : lenX >= lenZ
  const span = ridgeAlongX ? lenZ : lenX
  const runLen = ridgeAlongX ? lenX : lenZ
  const half = span / 2
  const rise = Math.max(0.1, half * pitch)
  const info = `Fink truss · ${Math.round(pitch * 12)}:12`

  // A member in the truss's X–Y plane (thin in Z), at run-position p.
  const member = (x0: number, y0: number, x1: number, y1: number, p: number, depth: number, lbl: string) => {
    const dx = x1 - x0, dy = y1 - y0
    const len = Math.hypot(dx, dy)
    if (len < 1e-3) return
    addRoofBox(g, mat, len, depth, TW, (x0 + x1) / 2, (y0 + y1) / 2, p, 0, 0, Math.atan2(dy, dx), lbl)
  }

  for (const p of roofRun(runLen, OC, TW)) {
    addRoofBox(g, mat, span, TC, TW, 0, 0, p, 0, 0, 0, 'Bottom chord')   // ceiling chord
    member(-half, 0, 0, rise, p, TC, info)        // left top chord
    member(half, 0, 0, rise, p, TC, info)         // right top chord
    member(0, 0, 0, rise, p, TW, 'King post')     // centre post
    // Fink W: apex down to the bottom-chord quarter points + the quarter verticals
    member(0, rise, -half / 2, 0, p, TW, 'Web')
    member(0, rise, half / 2, 0, p, TW, 'Web')
    member(-half / 2, 0, -half / 2, rise / 2, p, TW, 'Web')
    member(half / 2, 0, half / 2, rise / 2, p, TW, 'Web')
  }
  // Canonical ridge runs along Z; rotate when the footprint's long side is X.
  if (ridgeAlongX) g.rotation.y = Math.PI / 2
  return g
}

/** An angled framing member in the X–Y plane (thin in Z), at run-position z. */
function addRoofMemberXY(
  g: THREE.Group, mat: THREE.Material,
  x0: number, y0: number, x1: number, y1: number,
  z: number, depth: number, width: number, info: string,
) {
  const dx = x1 - x0, dy = y1 - y0
  const len = Math.hypot(dx, dy)
  if (len < 1e-3) return
  addRoofBox(g, mat, len, depth, width, (x0 + x1) / 2, (y0 + y1) / 2, z, 0, 0, Math.atan2(dy, dx), info)
}

/** Gambrel (barn) — two slopes per side: steep lower, shallow upper. */
export function buildGambrelRoof(opts: {
  lenX: number; lenZ: number; pitch: number; ocM: number; opacity?: number
}): THREE.Group {
  const { lenX, lenZ, pitch, ocM, opacity = 1 } = opts
  const g = new THREE.Group()
  if (lenX < 0.2 || lenZ < 0.2) return g
  const mat = roofMat(opacity)
  const span = Math.min(lenX, lenZ)
  const runLen = Math.max(lenX, lenZ)
  const half = span / 2
  const kneeX = half * 0.55
  const kneeY = half * (0.7 + Math.min(1, pitch) * 0.4)
  const peakY = kneeY + kneeX * 0.5
  const info = `Gambrel · ${Math.round(pitch * 12)}:12`
  for (const p of roofRun(runLen, Math.max(0.3, ocM), ROOF_RW)) {
    addRoofMemberXY(g, mat, -half, 0, -kneeX, kneeY, p, ROOF_RT, ROOF_RW, info)
    addRoofMemberXY(g, mat, -kneeX, kneeY, 0, peakY, p, ROOF_RT, ROOF_RW, info)
    addRoofMemberXY(g, mat, half, 0, kneeX, kneeY, p, ROOF_RT, ROOF_RW, info)
    addRoofMemberXY(g, mat, kneeX, kneeY, 0, peakY, p, ROOF_RT, ROOF_RW, info)
    addRoofBox(g, mat, span, 0.089, 0.038, 0, 0, p, 0, 0, 0, 'Ceiling/rafter tie')
  }
  addRoofBox(g, mat, ROOF_RW, ROOF_RT, runLen, 0, peakY, 0, 0, 0, 0, 'Ridge board')
  addRoofBox(g, mat, ROOF_RW, ROOF_RT, runLen, -kneeX, kneeY, 0, 0, 0, 0, 'Knuckle purlin')
  addRoofBox(g, mat, ROOF_RW, ROOF_RT, runLen, kneeX, kneeY, 0, 0, 0, 0, 'Knuckle purlin')
  if (lenX >= lenZ) g.rotation.y = Math.PI / 2
  return g
}

/** Saltbox — asymmetric gable: one long shallow slope, one short steep slope. */
export function buildSaltboxRoof(opts: {
  lenX: number; lenZ: number; pitch: number; ocM: number; opacity?: number
}): THREE.Group {
  const { lenX, lenZ, pitch, ocM, opacity = 1 } = opts
  const g = new THREE.Group()
  if (lenX < 0.2 || lenZ < 0.2) return g
  const mat = roofMat(opacity)
  const span = Math.min(lenX, lenZ)
  const runLen = Math.max(lenX, lenZ)
  const half = span / 2
  const ridgeX = -half * 0.35
  const rise = Math.max(0.2, half * pitch * 1.3)
  const info = `Saltbox · ${Math.round(pitch * 12)}:12`
  for (const p of roofRun(runLen, Math.max(0.3, ocM), ROOF_RW)) {
    addRoofMemberXY(g, mat, -half, 0, ridgeX, rise, p, ROOF_RT, ROOF_RW, info)
    addRoofMemberXY(g, mat, half, 0, ridgeX, rise, p, ROOF_RT, ROOF_RW, info)
    addRoofBox(g, mat, span, 0.089, 0.038, 0, 0, p, 0, 0, 0, 'Ceiling/rafter tie')
  }
  addRoofBox(g, mat, ROOF_RW, ROOF_RT, runLen, ridgeX, rise, 0, 0, 0, 0, 'Ridge board')
  if (lenX >= lenZ) g.rotation.y = Math.PI / 2
  return g
}

/**
 * General ridge roof — the model behind "drag the ridge". The ridge is a line at
 * height `rise`, free to (a) sit off-centre across the span (`crossFrac`, → a
 * saltbox / asymmetric gable) and (b) stop short of either run end (`insetA/B`,
 * → a hipped end). crossFrac 0 + insets 0 reproduces a plain centred gable.
 *
 * Built canonically with the run (ridge direction) along X and the span along Z,
 * then spun 90° so the ridge follows the footprint's LONGER side (matching the
 * gable/hip builders). Pitch is nominal (rise = half-span · pitch); sliding the
 * ridge across keeps the peak height and skews the two slope pitches — exactly
 * what you'd see pulling a ridge sideways.
 */
export function buildRidgeRoof(opts: {
  lenX: number; lenZ: number; pitch: number; ocM: number; opacity?: number
  overhangM?: number
  /** ridge cross-offset as a fraction of the half-span, -0.9..0.9 (0 = centred). */
  crossFrac?: number
  /** ridge end insets as a fraction of the run, 0..0.45 each (>0 = hipped end). */
  insetA?: number
  insetB?: number
  /** Which way the ridge runs. Left out, along the longer side. */
  ridgeAxis?: 'x' | 'z'
}): THREE.Group {
  const { lenX, lenZ, pitch, ocM, opacity = 1 } = opts
  const g = new THREE.Group()
  if (lenX < 0.2 || lenZ < 0.2) return g
  const mat = roofMat(opacity)

  const ridgeAlongX = opts.ridgeAxis ? opts.ridgeAxis === 'x' : lenX >= lenZ
  const L = ridgeAlongX ? lenX : lenZ     // run (ridge direction)
  const W = ridgeAlongX ? lenZ : lenX     // span (slope direction)
  const half = W / 2
  const rise = Math.max(0.1, half * pitch)
  const c = Math.max(-0.9, Math.min(0.9, opts.crossFrac ?? 0)) * half  // ridge z
  const insetA = Math.max(0, Math.min(0.45, opts.insetA ?? 0))         // -X end
  const insetB = Math.max(0, Math.min(0.45, opts.insetB ?? 0))         // +X end
  const xA = -L / 2 + insetA * L          // ridge end toward -X
  const xB = L / 2 - insetB * L           // ridge end toward +X
  const ridgeLen = Math.max(ROOF_RW, xB - xA)

  // Per-side slope geometry (the two long slopes have different runs when the
  // ridge is off-centre).
  const runPos = Math.max(0.1, half - c)  // +Z eave → ridge
  const runNeg = Math.max(0.1, half + c)  // -Z eave → ridge
  const anglePos = Math.atan2(rise, runPos)
  const angleNeg = Math.atan2(rise, runNeg)
  const lenPos = Math.hypot(runPos, rise)
  const lenNeg = Math.hypot(runNeg, rise)
  const info = `Rafter · ${Math.round(pitch * 12)}:12`

  // Common rafters along the ridge portion [xA, xB], both long sides.
  const ps = roofRun(ridgeLen, ocM, ROOF_RW).map((p) => p + (xA + xB) / 2)
  for (const p of ps) {
    addRoofBox(g, mat, ROOF_RW, ROOF_RT, lenPos, p, rise / 2, (half + c) / 2, anglePos, 0, 0, info)
    addRoofBox(g, mat, ROOF_RW, ROOF_RT, lenNeg, p, rise / 2, (-half + c) / 2, -angleNeg, 0, 0, info)
  }
  // Ridge board.
  addRoofBox(g, mat, ridgeLen, ROOF_RT, ROOF_RW, (xA + xB) / 2, rise, c, 0, 0, 0, 'Ridge board')

  // Ceiling / rafter ties across the span at each common rafter. Bearing on the
  // top plate, not floating above it — see buildGableRoof for why: a tie that
  // spans wall to wall while sitting 300mm up comes out through the roof at the
  // eaves, where the rafter is only ~103mm deep.
  const TIE_T = 0.089
  const tieY = TIE_T / 2
  for (const p of ps) addRoofBox(g, mat, ROOF_RW, TIE_T, W, p, tieY, 0, 0, 0, 0, 'Ceiling/rafter tie')

  // Hip rafters for any inset (hipped) end: the two eave corners up to the ridge
  // end, plus a couple of jack rafters landing on each hip.
  const hipRafter = (corner: THREE.Vector3, ridgeEnd: THREE.Vector3, lbl: string) => {
    const dir = new THREE.Vector3().subVectors(ridgeEnd, corner)
    const len = dir.length()
    if (len < 1e-3) return
    // 50 mm deeper than the commons (BCBC 9.23.14.6).
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, HIP_RT, ROOF_RW), mat)
    m.position.copy(corner).addScaledVector(dir, 0.5)
    m.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.clone().normalize())
    m.castShadow = true; m.receiveShadow = true
    m.userData.layer = 'roof'; m.userData.info = lbl
    g.add(m)
  }
  const ends: Array<{ inset: number; wallX: number; ridgeX: number }> = [
    { inset: insetA, wallX: -L / 2, ridgeX: xA },
    { inset: insetB, wallX: L / 2, ridgeX: xB },
  ]
  for (const end of ends) {
    if (end.inset > 0) {
      // Hipped end → two hip rafters fanning to the ridge end.
      hipRafter(new THREE.Vector3(end.wallX, 0, half), new THREE.Vector3(end.ridgeX, rise, c), 'Hip rafter')
      hipRafter(new THREE.Vector3(end.wallX, 0, -half), new THREE.Vector3(end.ridgeX, rise, c), 'Hip rafter')
    } else {
      // Flush gable end → studs filling the triangle up to the ridge.
      const studOC = 0.4064
      for (let s = -half + studOC; s < half; s += studOC) {
        // Slope height at across-position s: linear from each eave up to ridge z=c.
        const h = s <= c
          ? rise * (s + half) / Math.max(0.1, c + half)
          : rise * (half - s) / Math.max(0.1, half - c)
        const hAt = Math.max(0.05, h)
        addRoofBox(g, mat, GABLE_STUD_D, hAt, ROOF_RW, end.wallX, hAt / 2, s, 0, 0, 0, 'Gable stud')
      }
    }
  }

  if (!ridgeAlongX) g.rotation.y = Math.PI / 2

  // Boxed eave overhang (four-side) — a freely-shaped ridge can have a hip or an
  // off-centre gable end, so the simple sloped rake of a plain gable no longer
  // applies; the boxed soffit wraps every edge cleanly.
  const overhangM = opts.overhangM ?? 0.4
  if (overhangM > 0) {
    const wrapper = new THREE.Group()
    wrapper.add(g)
    const eave = new THREE.Group()
    buildEaveOverhang(eave, { lenX, lenZ, overhang: overhangM, opacity })
    wrapper.add(eave)
    return wrapper
  }
  return g
}

/** True when a ridge override actually changes the roof shape (not just pitch). */
export function ridgeIsShaped(r?: { crossFrac?: number; insetA?: number; insetB?: number }): boolean {
  if (!r) return false
  return Math.abs(r.crossFrac ?? 0) > 0.02 || (r.insetA ?? 0) > 0.02 || (r.insetB ?? 0) > 0.02
}

/**
 * Boxed-eave overhang: soffit panels, fascia around the outer edge, and
 * lookouts framing back to the wall (the "framing back to the wall" + blocking
 * in the overhang). Built axis-aligned to the footprint so it's added as a
 * sibling of the roof — never spun by a roof type's own internal rotation.
 * Spec: eave overhang ~16" (12–24" typical); fascia from 2× stock; lookouts
 * 2×6 ~4 ft at 24" OC; soffit captured under the fascia (see research notes).
 */
function buildEaveOverhang(
  g: THREE.Group,
  opts: {
    lenX: number; lenZ: number; overhang: number; opacity: number
    /** Ridge axis for gable-type roofs. Set → the two ends ALONG this axis are
     *  gable ends and get a sloped RAKE (barge) instead of a flat boxed soffit;
     *  the sides parallel to the ridge stay true (low, horizontal) eaves.
     *  Unset → all four sides boxed (hip / flat / shed / gambrel / saltbox). */
    ridgeAxis?: 'x' | 'z'
    /** Roof pitch (rise/run) — needed to slope the rake to match the ridge. */
    pitch?: number
    /** Per-edge overhang, so the two eaves need not match. */
    spec?: OverhangSpec
    /** The roof builder ran its own tails out, so the fascia drops to meet them. */
    coversOwnEaves?: boolean
    /** How far the rafters reach below the roof line (perpendicular), metres.
     *  Left out, a 2x8's lower half. Sizes the rake board and the fascia. */
    rafterBelowM?: number
  },
): void {
  const { lenX, lenZ, overhang, opacity, ridgeAxis, pitch = 0.5, spec, coversOwnEaves } = opts
  const rafterBelowM = opts.rafterBelowM ?? 0.092
  if (overhang <= 0 || lenX < 0.2 || lenZ < 0.2) return
  const wood = roofMat(opacity)
  const soffitMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d9d3c6'), roughness: 0.9, metalness: 0,
    transparent: opacity < 1, opacity,
  })
  // The fascia covers the rafter tail's plumb cut: a 2x10 once a deeper
  // rafter's tail hangs past a 2x8.
  const tailBelow = rafterBelowM / Math.cos(Math.atan(Math.max(0, pitch)))
  const FAS = tailBelow > 0.180 ? 0.235 : 0.184, FW = 0.038, SOF = 0.018, LOOK = 0.089
  const hx = lenX / 2, hz = lenZ / 2
  const ox = hx + overhang, oz = hz + overhang
  const soffitY = -FAS + SOF / 2
  const fasciaY = -FAS / 2

  if (ridgeAxis) {
    buildGableEaveAndRake(g, wood, soffitMat, {
      lenX, lenZ, overhang, ridgeAxis, pitch,
      FAS, FW, SOF, LOOK, hx, hz, soffitY, fasciaY,
      spec, coversOwnEaves: !!coversOwnEaves, rafterBelowM,
    })
    return
  }

  // Soffit panels — X sides span lenZ; Z sides span the full outer width so the
  // four corners are covered.
  addRoofBox(g, soffitMat, overhang, SOF, lenZ, hx + overhang / 2, soffitY, 0, 0, 0, 0, 'Soffit')
  addRoofBox(g, soffitMat, overhang, SOF, lenZ, -hx - overhang / 2, soffitY, 0, 0, 0, 0, 'Soffit')
  addRoofBox(g, soffitMat, lenX + 2 * overhang, SOF, overhang, 0, soffitY, hz + overhang / 2, 0, 0, 0, 'Soffit')
  addRoofBox(g, soffitMat, lenX + 2 * overhang, SOF, overhang, 0, soffitY, -hz - overhang / 2, 0, 0, 0, 'Soffit')
  // Fascia around the outer edge.
  addRoofBox(g, wood, FW, FAS, lenZ + 2 * overhang, ox, fasciaY, 0, 0, 0, 0, 'Fascia')
  addRoofBox(g, wood, FW, FAS, lenZ + 2 * overhang, -ox, fasciaY, 0, 0, 0, 0, 'Fascia')
  addRoofBox(g, wood, lenX + 2 * overhang, FAS, FW, 0, fasciaY, oz, 0, 0, 0, 'Fascia')
  addRoofBox(g, wood, lenX + 2 * overhang, FAS, FW, 0, fasciaY, -oz, 0, 0, 0, 'Fascia')
  // Lookouts — outriggers that cantilever from INSIDE the wall out to the
  // sub-fascia, so the framing visibly ties back to the house instead of
  // floating in the overhang. Each reaches back over the plate by `tie`.
  const OC = 0.6096
  const tie = 0.3
  const lkLen = overhang + tie
  for (let z = -hz + 0.2; z <= hz; z += OC) {
    addRoofBox(g, wood, lkLen, LOOK, FW, hx - tie / 2 + overhang / 2, -LOOK / 2, z, 0, 0, 0, 'Lookout')
    addRoofBox(g, wood, lkLen, LOOK, FW, -(hx - tie / 2 + overhang / 2), -LOOK / 2, z, 0, 0, 0, 'Lookout')
  }
  for (let x = -hx + 0.2; x <= hx; x += OC) {
    addRoofBox(g, wood, FW, LOOK, lkLen, x, -LOOK / 2, hz - tie / 2 + overhang / 2, 0, 0, 0, 'Lookout')
    addRoofBox(g, wood, FW, LOOK, lkLen, x, -LOOK / 2, -(hz - tie / 2 + overhang / 2), 0, 0, 0, 'Lookout')
  }
  // Frieze / ledger where the soffit returns to the house — closes the joint to
  // the wall and gives the lookouts something to bear on at the top plate.
  addRoofBox(g, wood, FW, FAS, lenZ, hx, fasciaY, 0, 0, 0, 0, 'Frieze')
  addRoofBox(g, wood, FW, FAS, lenZ, -hx, fasciaY, 0, 0, 0, 0, 'Frieze')
  addRoofBox(g, wood, lenX, FAS, FW, 0, fasciaY, hz, 0, 0, 0, 'Frieze')
  addRoofBox(g, wood, lenX, FAS, FW, 0, fasciaY, -hz, 0, 0, 0, 'Frieze')
}

/**
 * Gable-type overhang: a boxed soffit/fascia on the two true eaves (the low
 * sides parallel to the ridge) and a sloped RAKE (barge board + rake soffit
 * flying out past the gable wall) on the two gable ends. This is the "default
 * gable + small rake" termination — the roof's sheathing flies past the gable
 * by `overhang` and the barge caps it, following the roof slope up to the ridge.
 */
function buildGableEaveAndRake(
  g: THREE.Group,
  wood: THREE.Material,
  soffitMat: THREE.Material,
  o: {
    lenX: number; lenZ: number; overhang: number; ridgeAxis: 'x' | 'z'; pitch: number
    FAS: number; FW: number; SOF: number; LOOK: number
    hx: number; hz: number; soffitY: number; fasciaY: number
    spec?: OverhangSpec
    coversOwnEaves: boolean
    rafterBelowM: number
  },
): void {
  const { lenX, lenZ, overhang, ridgeAxis, pitch, FAS, FW, SOF, LOOK, hx, hz, soffitY, fasciaY, spec, coversOwnEaves, rafterBelowM } = o
  const rakeOnZ = ridgeAxis === 'z'   // ridge along Z → gable ends at ±z, eaves at ±x
  const OC = 0.6096
  const tie = 0.3

  /**
   * THE FASCIA BELONGS AT THE TAIL, NOT AT THE WALL.
   *
   * This used to hang the soffit and fascia at a flat height just under the
   * eave line, `overhang` out from the footprint — while the roof itself
   * stopped at the wall. Two edges, disagreeing: bare soffit projecting past
   * the last shingle with open sky above it.
   *
   * The rafter tail keeps descending past the plate, so its end — and the
   * fascia closing it — sits `overhang × slope` BELOW the wall top. The soffit
   * then runs level from the wall back to the bottom of that fascia, which is
   * what a boxed (level) soffit is.
   *
   * Each eave takes its own overhang and therefore its own drop, so a house
   * with 36" one side and 12" the other comes out right on both.
   */
  const eaveOvh = (positiveSide: boolean) =>
    resolveOverhang(spec ?? overhang, positiveSide ? 'eaveA' : 'eaveB')
  const dropFor = (positiveSide: boolean) => (coversOwnEaves ? eaveOvh(positiveSide) * pitch : 0)

  // ── True eaves (the two low sides parallel to the ridge) ──
  // Span the eave members the FULL outer length so they tuck under the rake and
  // cover the corners.
  /**
   * THE EAVE FASCIA RUNS PAST THE RAKE AND IS CUT PLUMB.
   *
   * It used to stop flush with the rake plane, so the two boards met edge to
   * edge and the corner had nothing terminating it — the exposed end the user
   * circled. On site the eave board carries past the rake and its plumb end is
   * what closes that corner. Far enough to clear the rake board's own face,
   * plus a little, because it is meant to read as running past rather than
   * dying into it.
   */
  const RUN_PAST_RAKE = FW / 2 + 0.03
  if (rakeOnZ) {
    const zSpan = lenZ + 2 * overhang + 2 * RUN_PAST_RAKE
    for (const sx of [1, -1]) {
      const ovh = eaveOvh(sx > 0)
      const drop = dropFor(sx > 0)
      const lkLen = ovh + tie
      // THE SOFFIT STOPS AT THE WALL. The roof keeps going past it — that is
      // the whole point of a projection — but the flat soffit underneath dies
      // at the perpendicular wall line, which is where its end has to be
      // closed. It used to run the full outer length, straight out under the
      // rake, which is not how a flat soffit resolves at a gable.
      addRoofBox(g, soffitMat, ovh, SOF, lenZ, sx * (hx + ovh / 2), soffitY - drop, 0, 0, 0, 0, 'Soffit')
      addRoofBox(g, wood, FW, FAS, zSpan, sx * (hx + ovh), fasciaY - drop, 0, 0, 0, 0, 'Fascia')
      addRoofBox(g, wood, FW, FAS, lenZ, sx * hx, fasciaY - drop, 0, 0, 0, 0, 'Frieze')
      for (let z = -hz + 0.2; z <= hz; z += OC) {
        addRoofBox(g, wood, lkLen, LOOK, FW, sx * (hx - tie / 2 + ovh / 2), -LOOK / 2 - drop, z, 0, 0, 0, 'Lookout')
      }
    }
  } else {
    const xSpan = lenX + 2 * overhang + 2 * RUN_PAST_RAKE
    for (const sz of [1, -1]) {
      const ovh = eaveOvh(sz > 0)
      const drop = dropFor(sz > 0)
      const lkLen = ovh + tie
      // The soffit stops at the wall; the roof carries on past it. See above.
      addRoofBox(g, soffitMat, lenX, SOF, ovh, 0, soffitY - drop, sz * (hz + ovh / 2), 0, 0, 0, 'Soffit')
      addRoofBox(g, wood, xSpan, FAS, FW, 0, fasciaY - drop, sz * (hz + ovh), 0, 0, 0, 'Fascia')
      addRoofBox(g, wood, lenX, FAS, FW, 0, fasciaY - drop, sz * hz, 0, 0, 0, 'Frieze')
      for (let x = -hx + 0.2; x <= hx; x += OC) {
        addRoofBox(g, wood, FW, LOOK, lkLen, x, -LOOK / 2 - drop, sz * (hz - tie / 2 + ovh / 2), 0, 0, 0, 'Lookout')
      }
    }
  }

  /**
   * PORK CHOP — closing the open end of the boxed eave at the gable.
   *
   * The boxed eave is a long box: soffit underneath, fascia on the face, and
   * NOTHING on its ends. Where it runs out at the gable the whole section was
   * left open — you could see straight into the eave and out the end of the
   * rafter tails. That is the exposed end the user circled.
   *
   * It closes at the WALL LINE, because that is where the flat soffit dies —
   * the roof itself carries on past, which is what a projection is.
   *
   * The trade name is a pork chop (also eave return, cornice return): "the
   * result of connecting the geometry of a flat soffit on the side eave with
   * the angle of the gable end… a triangular piece that covers up the end of
   * the rafters and merges with the soffit below." Widely disliked to look at,
   * and exactly right for what this roof is — a FLAT soffit meeting a gable has
   * to resolve somewhere, and this is where. (The way to avoid one is to angle
   * the soffit up the rafters instead, which is a different eave and worth
   * offering as a choice later.)
   */
  const chopThick = FW
  for (const endSign of [1, -1]) {
    for (const eaveSign of [1, -1]) {
      const ovh = eaveOvh(eaveSign > 0)
      const drop = dropFor(eaveSign > 0)
      const chopY = fasciaY - drop + FAS / 2 - FAS / 2   // face centre, as the fascia
      if (rakeOnZ) {
        // Eaves run along Z at ±x; the open ends face ±z.
        addRoofBox(g, wood, ovh, FAS, chopThick,
          eaveSign * (hx + ovh / 2), chopY, endSign * hz,
          0, 0, 0, 'Eave return · pork chop')
      } else {
        // Eaves run along X at ±z; the open ends face ±x.
        addRoofBox(g, wood, chopThick, FAS, ovh,
          endSign * hx, chopY, eaveSign * (hz + ovh / 2),
          0, 0, 0, 'Eave return · pork chop')
      }
    }
  }

  // ── Gable-end rakes (barge board + sloped rake soffit, flying past the wall) ──
  // RAKE BOARD, not fascia. They are different members and the trade keeps them
  // apart: the fascia is the trim on the face of the EAVE and it is what the
  // eavestrough hangs on; the rake board is the trim on the face of the gable
  // and carries no gutter. Calling both "fascia" hid that the two sides of this
  // roof do different jobs.
  const half = rakeOnZ ? hx : hz              // across-slope half-span (peak at centre)
  const rise = Math.max(0.1, half * pitch)
  const angle = Math.atan2(rise, half)
  const BUILDUP_ABOVE = 0.112             // rafter top over the line + deck + felt + shingles
  const BUILDUP_BELOW = rafterBelowM      // the rafter's depth below the line
  const BELOW_MARGIN = 0.05               // laps down over the siding
  const grade = rise / half                   // the built gradient (rise is clamped)
  // A board cut to the pitch shows a taller face than the same board level.
  const rakeTop = BUILDUP_ABOVE / Math.cos(angle)
  const rakeBottom = BUILDUP_BELOW / Math.cos(angle) + BELOW_MARGIN
  // Outboard plane of the barge, per END, clamped to what an outlooker can
  // actually carry — so the trim lands on the deck rather than out past it.
  const rakeOut = (end: number) =>
    (rakeOnZ ? hz : hx) + limitedRakeOverhang(spec ?? overhang, end > 0 ? 'rakeA' : 'rakeB').m
  for (const end of [1, -1]) {                // each gable end
    for (const side of [1, -1]) {             // each slope (left / right of ridge)
      // The barge caps the roof EDGE, so when that slope's tail runs out past
      // the wall the rake has to run out with it — otherwise the deck it is
      // supposed to be capping carries on past the end of the board.
      const out = rakeOut(end)
      const ovh = coversOwnEaves ? eaveOvh(side > 0) : 0
      const run = half + ovh
      /**
       * THE TWO RAKE BOARDS MEET IN A PLUMB JOINT AT THE PEAK.
       *
       * Each board used to stop dead on the centreline, and a box's end face is
       * cut square to its OWN slope — so two of them arriving at a point left a
       * V-notch at the apex that you could see daylight through. On site the
       * pair are cut to the half-angle and butt in one straight plumb line.
       *
       * A box cannot hold a mitre, so each board runs PAST the centreline
       * instead and the two overlap through it. Same result to look at: solid
       * to the peak, with the joint on the centreline where it belongs.
       */
      /**
   * THE BOARD COVERS THE LAYERS. That is what it is for.
   *
   * It was centred half its own depth below the rafter line, which put its TOP
   * EDGE on the rafter's centreline — so the upper half of the rafter, the
   * deck, the felt and the shingles were all left showing as a layered edge.
   * A fascia exists precisely to hide that; you should see one board, not a
   * sandwich.
   *
   * Two consequences, both from the trade:
   *   · its top must reach the ROOF SURFACE, not the rafter centre;
   *   · on a rake it must be TALLER than the same board at an eave, because a
   *     board cut to the pitch presents a taller face — divide by cos(pitch).
   *
   * So the face is sized from the real build-up (rafter + deck + felt +
   * shingles), converted to vertical, with a margin below to land over the
   * siding rather than stopping level with it.
   */
      /**
       * A REAL MITRE, not two boxes crossing.
       *
       * Crossing them shut the notch but each board kept climbing on its OWN
       * slope past the centreline, so it horned up above the opposite plane —
       * a spike on the peak. On site the pair are mitre cut and butt in one
       * plumb line, leaving a smooth inverted V, and a box cannot hold a mitre.
       *
       * So the board is built as its own PROFILE instead: a quadrilateral in
       * the vertical plane the rake lives in — top edge on the roof surface,
       * bottom edge below it, and both ends cut PLUMB — then extruded by the
       * board thickness. The plumb cut at the centreline is the mitre; the two
       * meet on it exactly, with nothing above the roof line.
       */
      const yc = (a: number) => rise - a * grade          // rafter line at across a
      const prof = new THREE.Shape()
      prof.moveTo(0, yc(0) + rakeTop)                     // apex, top — the mitre
      prof.lineTo(run, yc(run) + rakeTop)                 // tail, top
      prof.lineTo(run, yc(run) - rakeBottom)              // tail, bottom
      prof.lineTo(0, yc(0) - rakeBottom)                  // apex, bottom
      prof.closePath()
      const rakeGeo = new THREE.ExtrudeGeometry(prof, { depth: FW, bevelEnabled: false })
      rakeGeo.translate(0, 0, -FW / 2)
      const rake = new THREE.Mesh(rakeGeo, wood)
      // The profile is drawn with x = across and y = height. Mirror it for the
      // far slope, then stand it in the rake plane.
      if (rakeOnZ) {
        rake.scale.x = side
        rake.position.set(0, 0, end * out)
      } else {
        rake.rotation.y = -Math.PI / 2                    // profile x → world z
        rake.scale.x = side
        rake.position.set(end * out, 0, 0)
      }
      rake.castShadow = true; rake.receiveShadow = true
      rake.userData.layer = 'roof'; rake.userData.info = 'Rake board · mitred at the peak'
      g.add(rake)

      const acrossMid = run / 2
      const slopeLen = run * Math.hypot(1, grade)
      const mid = side * acrossMid
      const slopeY = rise - acrossMid * grade
      if (rakeOnZ) {
        addRoofBox(g, soffitMat, slopeLen, SOF, overhang, mid, slopeY + soffitY, end * (out - overhang / 2), 0, 0, -side * angle, 'Rake soffit')
      } else {
        addRoofBox(g, soffitMat, overhang, SOF, slopeLen, end * (out - overhang / 2), slopeY + soffitY, mid, side * angle, 0, 0, 'Rake soffit')
      }
    }
  }
}

/** Dispatch to the right roof builder by type name (defaults to gable), then add
 *  the boxed-eave overhang (soffit/fascia/lookouts) as an axis-aligned sibling. */
export function buildRoofByType(
  type: string,
  opts: {
    lenX: number; lenZ: number; pitch: number; ocM: number; opacity?: number
    overhangM?: OverhangSpec
    /** Wall cladding, so gable ends match the walls (gable builder only). */
    cladding?: CladdingSpec | null
    /** Envelope sheathing visibility (gable builder only). */
    sheathingVisible?: boolean
    /** Which way the ridge runs (gable and truss). Left out, along the longer side. */
    ridgeAxis?: 'x' | 'z'
    /** Specified roof snow load, kPa: sizes the gable rafters. Left out, 2.0. */
    snowKPa?: number
    /** Top plate width the gable rafters seat on, metres. Left out, 2x6. */
    plateWidthM?: number
  },
): THREE.Group {
  const t = (type || '').trim().toLowerCase()
  // Only the gable builder runs its rafter tails, deck and shingles out over
  // the overhang. Every other profile still stops at the wall, so their boxed
  // eave must stay where it is — dropping it to a tail that is not there would
  // hang the soffit in mid-air. They get the same treatment when they are
  // converted; this is the first one.
  let coversOwnEaves = false
  const roof = (() => {
    switch (t) {
      case 'truss':
      case 'trusses': return buildFinkTrussRoof(opts)
      case 'gambrel': return buildGambrelRoof(opts)
      case 'saltbox': return buildSaltboxRoof(opts)
      case 'hip': return buildHipRoof(opts)
      case 'shed':
      case 'lean-to':
      case 'mono':
      case 'mono-pitch': return buildShedRoof(opts)
      case 'flat': return buildFlatRoof(opts)
      default:
        if (isSteelDeckRoof(t)) return buildSteelDeckRoof(opts)
        coversOwnEaves = true; return buildGableRoof(opts)
    }
  })()
  // A steel deck roof stops at the wall: no boxed eave round it.
  if (isSteelDeckRoof(t)) return roof
  // A birdsmouthed rafter stands its seat on the plate, which lifts the roof
  // line off the wall top (buildGableRoof). The eave hangs off the same tails,
  // so it goes up with it. The caller positions the returned group itself, so
  // the lift goes on the children.
  const lift = Number(roof.userData.plateLiftM) || 0
  const spec: OverhangSpec = opts.overhangM ?? 0.4 // ~16" boxed eave
  const overhangM = Math.max(
    resolveOverhang(spec, 'eaveA'), resolveOverhang(spec, 'eaveB'),
    resolveOverhang(spec, 'rakeA'), resolveOverhang(spec, 'rakeB'),
  )
  if (overhangM > 0) {
    const wrapper = new THREE.Group()
    wrapper.add(roof)
    const eave = new THREE.Group()
    // Gable & truss roofs have two true eaves + two gable ends (sloped rakes).
    // Every other type stays a four-side boxed eave (no ridgeAxis).
    const ridged = t === 'truss' || t === 'trusses' || t === 'gable' || t === ''
      || (!['gambrel', 'saltbox', 'hip', 'shed', 'lean-to', 'mono', 'mono-pitch', 'flat'].includes(t) && !isSteelDeckRoof(t))
    const ridgeAxis = ridged ? (opts.ridgeAxis ?? (opts.lenX <= opts.lenZ ? 'z' : 'x')) : undefined
    buildEaveOverhang(eave, {
      lenX: opts.lenX, lenZ: opts.lenZ, overhang: overhangM, opacity: opts.opacity ?? 1,
      ridgeAxis, pitch: opts.pitch, spec, coversOwnEaves,
      rafterBelowM: roof.userData.rafterBelowM != null ? Number(roof.userData.rafterBelowM) : undefined,
    })
    wrapper.add(eave)
    roof.position.y = lift
    eave.position.y = lift
    wrapper.userData = { ...roof.userData }
    return wrapper
  }
  if (lift) {
    const wrapper = new THREE.Group()
    roof.position.y = lift
    wrapper.add(roof)
    wrapper.userData = { ...roof.userData }
    return wrapper
  }
  return roof
}

export interface WallDrywallOpts {
  length: number
  height: number
  thickness: number
  /** Sheet orientation: 'vertical' (4'w × 8'h) or 'horizontal' (8'w × 4'h). */
  orientation?: 'vertical' | 'horizontal'
  /** Openings to leave unboarded (centreM from wall start, widthM, type). */
  openings?: WallOpening[]
  /** Board both faces (interior partitions), or a single face (exterior walls,
   *  whose outside gets SHEATHING instead — see `inward`). Default both. */
  bothSides?: boolean
  /** When single-sided, which face to board: the INSIDE one. */
  inward?: 1 | -1
  /** Board product: sets the real thickness, colour and nameplate. */
  board?: BoardSpec
  opacity?: number
}

const SHEET_LONG = 2.438   // 8'
const SHEET_SHORT = 1.219  // 4'
const DRYWALL_T = 0.0127   // 1/2"
const SHEET_GAP = 0.004    // visible joint between sheets

/**
 * Board a wall with real 4×8 drywall sheets, tiled in the chosen orientation so
 * the joints read, with sheets that overlap a door/window opening left off (the
 * opening stays open). Centred on origin along X like buildWallFraming.
 */
export function buildWallDrywall(opts: WallDrywallOpts): THREE.Group {
  const { length, height, thickness, orientation = 'vertical', openings = [], bothSides = true, inward = 1, board, opacity = 1 } = opts
  const boardT = board?.thicknessM ?? DRYWALL_T
  const group = new THREE.Group()
  if (length < 0.05 || height < 0.05) return group

  const cellW = orientation === 'horizontal' ? SHEET_LONG : SHEET_SHORT
  const cellH = orientation === 'horizontal' ? SHEET_SHORT : SHEET_LONG
  const depth = Math.max(STUD_WIDTH_M, thickness)
  const half = length / 2
  const faceZ = depth / 2 + boardT / 2

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(board?.color ?? '#e8e6e1'), roughness: 0.95, metalness: 0,
    transparent: opacity < 1, opacity,
  })
  const boardInfo = board
    ? (board.brand ? `${board.label} · ${board.brand}` : board.label)
    : 'Drywall · 1/2"'

  // Opening rectangles in local (x, y): x from start − half; sill/height by type.
  const rects = openings.map((o) => {
    const cx = o.centerM - half
    const isDoor = o.type === 'door'
    const sill = isDoor ? 0 : (o.sillM ?? 0.9)
    const oh = o.heightM ?? (isDoor ? 2.06 : 1.13)
    const yLo = isDoor ? 0 : Math.min(sill, height - 0.3)
    const yHi = Math.min(yLo + oh, height)
    return { x0: cx - o.widthM / 2, x1: cx + o.widthM / 2, y0: yLo, y1: yHi }
  })
  const overlapsOpening = (x0: number, x1: number, y0: number, y1: number) =>
    rects.some((r) => x0 < r.x1 && x1 > r.x0 && y0 < r.y1 && y1 > r.y0)

  // An exterior wall is boarded on the INSIDE only. Its outside face takes
  // sheathing and the rest of the envelope; drywall out there would be nonsense.
  const zs = bothSides ? [faceZ, -faceZ] : [inward * faceZ]

  // RUNNING BOND. Every course used to start at the same x, so all the vertical
  // joints stacked into one continuous seam from floor to ceiling. Nobody
  // boards a wall that way: a joint running the full height is the weakest line
  // you can build and the first place a crack shows, which is exactly why the
  // trade staggers them. It also looked wrong — a flat grid rather than a
  // boarded wall.
  //
  // Rows are the outer loop now, because the offset is per ROW. Alternate rows
  // start half a sheet over, so each vertical joint lands mid-sheet on the
  // course above and below it.
  let row = 0
  for (let y = 0; y < height - 0.02; y += cellH + SHEET_GAP) {
    const h = Math.min(cellH, height - y)
    if (h < 0.05) { row++; continue }
    const stagger = row % 2 === 1 ? -(cellW + SHEET_GAP) / 2 : 0
    for (let x = -half + stagger; x < half - 0.02; x += cellW + SHEET_GAP) {
      // Clamp the leftmost sheet of an offset row — it starts off the end of
      // the wall and arrives as a narrow cut piece, which is what really
      // happens on site.
      const x0 = Math.max(x, -half)
      const w = Math.min(x + cellW, half) - x0
      if (w < 0.05) continue
      if (overlapsOpening(x0, x0 + w, y, y + h)) continue   // leave the opening open
      for (const z of zs) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w - SHEET_GAP, h - SHEET_GAP, boardT), mat)
        m.position.set(x0 + w / 2, y + h / 2, z)
        m.castShadow = true
        m.receiveShadow = true
        m.userData.layer = 'drywall'
        m.userData.info = boardInfo
        group.add(m)
      }
    }
    row++
  }
  return group
}

/**
 * What a masonry veneer STANDS ON, and how the cavity behind it drains.
 *
 * Brick and stone veneer do not hang off the wall. They stand on a shelf cast
 * into the foundation and are only TIED back for stability — which is why the
 * cladding spec carries `needsLedge`, and why that flag sat unread while the
 * veneer floated at the wall base with nothing beneath it.
 *
 * Four parts, and they only work together:
 *   LEDGE     the foundation stepped out to carry the veneer's full thickness
 *   FLASHING  sitting on the ledge and turned UP the sheathing behind, so water
 *             running down the back of the brick is caught rather than soaking in
 *   WEEPS     open head joints in the first course above the flashing, letting
 *             that water back out
 *   TIES      corrugated metal back to the studs, holding the veneer upright
 *
 * Leave the weeps out and the flashing turns the cavity into a bucket, which is
 * worse than having neither. So they are built as one assembly rather than as
 * options.
 */
export function buildVeneerSupport(opts: {
  length: number
  height: number
  /** Distance from wall centre to the BACK of the veneer (its cavity face). */
  standoff: number
  outward: 1 | -1
  spec: CladdingSpec
  opacity?: number
}): THREE.Group {
  const { length, height, standoff, outward, spec, opacity = 1 } = opts
  const g = new THREE.Group()
  if (length < 0.05 || !spec.needsLedge) return g

  const half = length / 2
  const cavity = spec.gapM
  const veneer = spec.thicknessM
  // The shelf carries the veneer AND the cavity, plus a margin so the brick is
  // not perched on the lip.
  const bearing = cavity + veneer + LEDGE_BEARING_EXTRA_M

  const add = (
    w: number, h: number, d: number, x: number, y: number, z: number,
    color: string, info: string, rough = 0.9, metal = 0,
  ) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(color), roughness: rough, metalness: metal,
        transparent: opacity < 1, opacity,
      }),
    )
    m.position.set(x, y, z)
    m.castShadow = true; m.receiveShadow = true
    m.userData.layer = 'foundation'
    m.userData.info = info
    g.add(m)
  }

  // LEDGE — concrete, top flush with the wall base so the veneer bears on it.
  const ledgeZ = outward * (standoff + bearing / 2)
  add(length, LEDGE_DROP_M, bearing, 0, -LEDGE_DROP_M / 2, ledgeZ,
      '#b9bcc2', `Brick ledge · ${(bearing * 39.37).toFixed(1)}" bearing`)

  // FLASHING — on the ledge, turned up the sheathing behind the veneer.
  const FLASH_T = 0.002
  add(length, FLASH_T, bearing, 0, FLASH_T / 2, ledgeZ,
      '#3f4650', 'Through-wall flashing', 0.5, 0.4)
  add(length, FLASHING_UPTURN_M, FLASH_T, 0, FLASHING_UPTURN_M / 2, outward * (standoff - FLASH_T),
      '#3f4650', 'Flashing upturn', 0.5, 0.4)

  // WEEPS — open head joints in the first course above the flashing.
  const weepY = FLASH_T + 0.04
  const weepZ = outward * (standoff + cavity + veneer / 2)
  for (let x = -half + WEEP_SPACING_M / 2; x < half; x += WEEP_SPACING_M) {
    add(0.012, 0.05, veneer * 1.02, x, weepY, weepZ,
        '#241a16', 'Weep (open head joint)', 1)
  }

  // TIES — corrugated metal back to the studs, both ways at 24".
  const tieZ = outward * (standoff - cavity / 2)
  for (let y = 0.4; y < height - 0.1; y += TIE_SPACING_M) {
    for (let x = -half + TIE_SPACING_M / 2; x < half; x += TIE_SPACING_M) {
      add(0.022, 0.002, cavity + 0.02, x, y, tieZ,
          '#cdd2d9', 'Veneer tie (corrugated)', 0.3, 0.85)
    }
  }
  return g
}

/**
 * Cladding for one wall — the finish that goes over the WRB.
 *
 * Three shapes, because these materials genuinely differ:
 *
 *  COURSED (lap siding, brick)  Laid in horizontal courses with a real exposure,
 *      each course lapping the one below. Drawn as separate courses rather than
 *      one textured slab, so the shadow lines read as siding and a takeoff can
 *      count them.
 *  CONTINUOUS (stucco, adhered stone, panel)  One surface over the whole wall.
 *  NONE  the wall is left as it is.
 *
 * `standoff` is how far the BACK of the cladding sits off the wall's stud face —
 * the caller works it out from the sheathing and WRB already on the wall, plus
 * the cladding's own cavity. Brick's cavity is why a brick house's outside face
 * is a good 4" further out than a sided one, and it has to be modelled, not
 * approximated: it is the difference between a wall that fits its footprint and
 * one that does not.
 */
export function buildWallCladding(opts: {
  length: number
  height: number
  /** Distance from wall centre to the BACK of the cladding. */
  standoff: number
  outward: 1 | -1
  spec: CladdingSpec
  openings?: WallOpening[]
  opacity?: number
  /** Draw the casing and corner boards. Off leaves the field alone, so trim
   *  can be its own layer. Default on. */
  trim?: boolean
}): THREE.Group {
  const { length, height, standoff, outward, spec, openings = [], opacity = 1, trim = true } = opts
  const g = new THREE.Group()
  g.userData.courseCount = 0
  if (length < 0.05 || height < 0.05) return g

  const half = length / 2
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.color),
    roughness: spec.exposureM ? 0.8 : 0.92,
    metalness: 0,
    transparent: opacity < 1, opacity,
  })
  const info = spec.brand ? `${spec.label} · ${spec.brand}` : spec.label
  const z = outward * (standoff + spec.thicknessM / 2)
  // Laid masonry shows its units and mortar joints, in running bond.
  const unit = spec.unit
  if (unit) {
    mat.map = veneerTexture(spec)
    mat.color.set('#ffffff')
    mat.roughness = 0.95
  }

  const rects = openings.map((o) => {
    const cx = o.centerM - half
    const isDoor = o.type === 'door'
    const sill = isDoor ? 0 : (o.sillM ?? 0.9)
    const oh = o.heightM ?? (isDoor ? 2.06 : 1.13)
    const yLo = isDoor ? 0 : Math.min(sill, height - 0.3)
    return { x0: cx - o.widthM / 2, x1: cx + o.widthM / 2, y0: yLo, y1: Math.min(yLo + oh, height) }
  })
  /** Horizontal runs of a course left after the openings are cut out of it. */
  const spansAt = (y0: number, y1: number): Array<[number, number]> => {
    let spans: Array<[number, number]> = [[-half, half]]
    for (const r of rects) {
      if (r.y1 <= y0 || r.y0 >= y1) continue
      const next: Array<[number, number]> = []
      for (const [a, b] of spans) {
        if (r.x1 <= a || r.x0 >= b) { next.push([a, b]); continue }
        if (r.x0 > a) next.push([a, r.x0])
        if (r.x1 < b) next.push([r.x1, b])
      }
      spans = next
    }
    return spans.filter(([a, b]) => b - a > 0.02)
  }

  const add = (w: number, h: number, x: number, y: number) => {
    const geo = new THREE.BoxGeometry(w, h, spec.thicknessM)
    // Masonry: lay the bond off the wall's own corner, so every piece round an
    // opening keeps its courses and joints in line with the next.
    if (unit) {
      const pos = geo.getAttribute('position'), uv = geo.getAttribute('uv')
      for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + x + half) / unit.w, (pos.getY(i) + y) / (2 * unit.h))
      uv.needsUpdate = true
    }
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = true; m.receiveShadow = true
    m.userData.layer = 'cladding'
    m.userData.info = info
    g.add(m)
  }

  if (spec.exposureM) {
    /**
     * Coursed siding, as boards rather than as a striped skin.
     *
     * It used to draw one flat box per course across the whole wall, 4% shorter
     * than its exposure for a hairline reveal. From any distance that is a
     * painted surface with faint lines on it: no butt joints, and no shadow,
     * because every course sat at exactly the same depth.
     *
     * Two things make siding look like siding:
     *
     *   BUTT JOINTS. A plank is a finite length — 12ft is the common one — so a
     *   long wall has vertical joints, and they are staggered course to course
     *   for the same reason drywall joints are.
     *
     *   THE LAP SHADOW. Each course laps over the one beneath, so its butt edge
     *   stands slightly proud and throws a line of shadow across the course
     *   below. That shadow IS the texture of a sided wall. Tilting each board a
     *   couple of degrees gets it honestly, from the light, rather than by
     *   painting a dark stripe on a flat face.
     */
    const PLANK_M = 12 * 0.3048          // 12ft board, the common stock length
    const BUTT_GAP = 0.004               // the joint itself
    const LAP_TILT = 0.045               // ~2.6°, enough to catch the light
    let courses = 0
    for (let y = 0; y < height - 0.005; y += spec.exposureM) {
      const h = Math.min(spec.exposureM, height - y)
      if (h < 0.01) break
      // Half-plank offset on alternate courses so joints never stack.
      const stagger = courses % 2 === 1 ? PLANK_M / 2 : 0
      for (const [a, b] of spansAt(y, y + h)) {
        // Cut this run into planks, starting from a staggered origin.
        let x = a - ((a + stagger) % PLANK_M + PLANK_M) % PLANK_M
        while (x < b - 0.01) {
          const x0 = Math.max(x, a)
          const x1 = Math.min(x + PLANK_M, b)
          const w = x1 - x0 - BUTT_GAP
          x += PLANK_M
          if (w < 0.03) continue
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.98, spec.thicknessM), mat)
          m.position.set((x0 + x1) / 2, y + h / 2, z)
          // Tip the board so its lower (butt) edge stands proud of the one
          // below and casts a real shadow line.
          m.rotation.x = outward > 0 ? LAP_TILT : -LAP_TILT
          m.castShadow = true; m.receiveShadow = true
          m.userData.layer = 'cladding'
          m.userData.info = info
          g.add(m)
        }
      }
      courses++
    }
    g.userData.courseCount = courses
  } else {
    // Continuous: one surface, minus the openings.
    for (const [a, b] of spansAt(0, height)) {
      // Vertical splits only happen at openings, so re-cut per opening band.
      add(b - a, height, (a + b) / 2, height / 2)
    }
    // Openings leave a hole that the single full-height piece above cannot
    // express, so add the strips over and under each opening.
    for (const r of rects) {
      const w = Math.min(r.x1, half) - Math.max(r.x0, -half)
      if (w <= 0.02) continue
      const cx = (Math.max(r.x0, -half) + Math.min(r.x1, half)) / 2
      if (r.y0 > 0.02) add(w, r.y0, cx, r.y0 / 2)                       // below
      if (height - r.y1 > 0.02) add(w, height - r.y1, cx, (height + r.y1) / 2)  // above
    }
  }

  if (!trim) return g
  /**
   * CASING AND CORNER BOARDS — the difference between clad and finished.
   *
   * Siding stopped dead at every opening and at every corner, leaving raw cut
   * edges: a wall that has been covered rather than trimmed. On a real house
   * the casing goes on first and the siding butts INTO it, which is why an
   * untrimmed opening reads as unfinished from across the street even when
   * every other layer is right.
   *
   * Cheap in geometry and worth more than almost anything else on the exterior:
   * four boards round each opening, one at each end of the wall.
   */
  const TRIM_W = 0.089                     // 1x4 casing
  const trimT = spec.thicknessM * 1.35     // stands proud of the siding
  const trimZ = outward * (standoff + trimT / 2)
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f2f0ea'),     // painted trim, lighter than the field
    roughness: 0.7, metalness: 0,
    transparent: opacity < 1, opacity,
  })
  const board = (w: number, h: number, x: number, y: number, info: string) => {
    if (w < 0.02 || h < 0.02) return
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, trimT), trimMat)
    m.position.set(x, y, trimZ)
    m.castShadow = true; m.receiveShadow = true
    m.userData.layer = 'trim'
    m.userData.info = info
    g.add(m)
  }
  for (const r of rects) {
    const w = r.x1 - r.x0
    const cx = (r.x0 + r.x1) / 2
    const cy = (r.y0 + r.y1) / 2
    const hh = r.y1 - r.y0
    board(w + TRIM_W * 2, TRIM_W, cx, r.y1 + TRIM_W / 2, 'Head casing · 1x4')
    if (r.y0 > 0.02) board(w + TRIM_W * 2, TRIM_W, cx, r.y0 - TRIM_W / 2, 'Sill / apron · 1x4')
    board(TRIM_W, hh, r.x0 - TRIM_W / 2, cy, 'Side casing · 1x4')
    board(TRIM_W, hh, r.x1 + TRIM_W / 2, cy, 'Side casing · 1x4')
  }
  // Corner boards, where the siding would otherwise show its cut end.
  board(TRIM_W, height, -half + TRIM_W / 2, height / 2, 'Corner board · 1x4')
  board(TRIM_W, height, half - TRIM_W / 2, height / 2, 'Corner board · 1x4')

  return g
}

/**
 * The face of a laid masonry veneer as a texture: one unit wide, two courses
 * high (the running-bond repeat), units in the cladding's colour with a little
 * unit-to-unit variation, mortar joints between. Built from numbers, so it
 * needs no image and no page. One per cladding kind.
 */
const VENEER_TEXTURES = new Map<string, THREE.DataTexture>()
export function veneerTexture(spec: CladdingSpec): THREE.DataTexture | null {
  const unit = spec.unit
  if (!unit) return null
  const key = `${spec.label}|${spec.color}`
  const hit = VENEER_TEXTURES.get(key)
  if (hit) return hit
  const PX_PER_M = 400
  const W = Math.max(16, Math.round(unit.w * PX_PER_M))
  const H = Math.max(16, Math.round(2 * unit.h * PX_PER_M))
  const joint = Math.max(2, Math.round(unit.mortar * PX_PER_M))
  const face = new THREE.Color(spec.color), mortar = new THREE.Color(unit.mortarColor)
  const data = new Uint8Array(W * H * 4)
  // Four units show in one tile (two whole, two halves); each gets its own shade.
  const shade = [1, 0.93, 1.05, 0.97]
  for (let py = 0; py < H; py++) {
    const course = py < H / 2 ? 0 : 1
    const inCourse = py % Math.round(H / 2)
    const shift = course === 1 ? W / 2 : 0
    for (let px = 0; px < W; px++) {
      const along = (px + shift) % W
      const isMortar = inCourse < joint || along < joint
      const unitIx = course * 2 + (px + shift >= W ? 1 : 0)
      const c = isMortar ? mortar : face.clone().multiplyScalar(shade[unitIx])
      const k = (py * W + px) * 4
      data[k] = Math.min(255, Math.round(c.r * 255))
      data[k + 1] = Math.min(255, Math.round(c.g * 255))
      data[k + 2] = Math.min(255, Math.round(c.b * 255))
      data[k + 3] = 255
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.magFilter = THREE.LinearFilter
  t.needsUpdate = true
  VENEER_TEXTURES.set(key, t)
  return t
}

/**
 * FLASHING — the sheet metal that turns water out of the wall.
 *
 * Drawn on the face of the cladding, in the same local wall space as the
 * cladding itself, each piece named for the takeoff:
 *
 *   head flashing   a drip cap over every door and window, 1" past the casing
 *                   each side, its leg turned down over the face
 *   floor line      a Z-flashing across the whole wall where the next storey's
 *                   cladding starts (wood shrinks at every floor; the joint has
 *                   to shed water), and where a masonry veneer stops under
 *                   siding above
 *   base            a starter / base flashing along the bottom of a wall clad
 *                   without a ledge, over the foundation
 *
 * Prefinished aluminium, so it reads as a bright line against the field.
 */
export function buildWallFlashing(opts: {
  length: number
  height: number
  /** Distance from wall centre to the FACE of the cladding (or sheathing). */
  face: number
  outward: 1 | -1
  openings?: WallOpening[]
  /** A floor-line Z-flashing across the top of this storey's skin. */
  floorLine?: boolean
  /** A base flashing along the bottom. */
  base?: boolean
  opacity?: number
}): THREE.Group {
  const { length, height, face, outward, openings = [], floorLine = false, base = false, opacity = 1 } = opts
  const g = new THREE.Group()
  if (length < 0.05 || height < 0.05) return g
  const half = length / 2
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#e6e8ea'), roughness: 0.35, metalness: 0.6,
    transparent: opacity < 1, opacity,
  })
  const T = 0.0016                       // 0.019" prefinished aluminium, drawn a hair heavier
  const LEG = 0.019                      // 3/4" drip leg
  const PROJ = 0.032                     // stands 1-1/4" off the face
  const piece = (w: number, x: number, y: number, info: string) => {
    if (w < 0.02) return
    // The top run back to the wall, and the leg turned down at its outer edge.
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, T * 3, PROJ), mat)
    top.position.set(x, y, outward * (face + PROJ / 2))
    const leg = new THREE.Mesh(new THREE.BoxGeometry(w, LEG, T * 3), mat)
    leg.position.set(x, y - LEG / 2, outward * (face + PROJ))
    for (const m of [top, leg]) {
      m.castShadow = true; m.receiveShadow = true
      m.userData.layer = 'flashing'
      m.userData.info = info
      g.add(m)
    }
    g.userData.runM = (g.userData.runM ?? 0) + w
  }
  const CASING = 0.089
  for (const o of openings) {
    const isDoor = o.type === 'door'
    const sill = isDoor ? 0 : (o.sillM ?? 0.9)
    const oh = o.heightM ?? (isDoor ? 2.06 : 1.13)
    const top = Math.min(sill + oh, height) + CASING
    if (top > height - 0.01) continue
    piece(o.widthM + 2 * CASING + 0.05, o.centerM - half, top, isDoor ? 'Head flashing (drip cap) over door' : 'Head flashing (drip cap) over window')
  }
  if (floorLine) piece(length, 0, height, 'Floor-line Z-flashing')
  if (base) piece(length, 0, 0.01, 'Base flashing')
  return g
}

// ── Exterior envelope: sheathing + WRB ───────────────────────────────────────

export interface WallEnvelopeOpts {
  length: number
  height: number
  /** Framing thickness (stud depth) — the envelope sits outboard of this. */
  thickness: number
  /** Which face is OUTSIDE: +1 for the +Z face, -1 for the -Z face. */
  outward: 1 | -1
  /** Null on a cast or block wall: nothing is sheathed onto concrete, and the
   *  barrier goes straight on its face. */
  sheathing: EnvelopeLayer | null
  wrb: EnvelopeLayer | null
  openings?: WallOpening[]
  opacity?: number
}

/**
 * The exterior skin for one wall: sheathing panels, then housewrap over them.
 *
 * Sheathing is modelled as real 4×8 panels with visible joints, like the drywall
 * and the subfloor — a sheet count is what a takeoff needs, and the joint pattern
 * is how you tell sheathing from a solid slab at a glance. Panels run VERTICALLY
 * (the long side up), which is how they go on a stud wall so each edge lands on a
 * stud.
 *
 * The housewrap is ONE continuous skin, not panels, because that is exactly what
 * it is — a roll lapped over the whole wall. It crosses window openings in reality
 * and is cut afterwards, but here it is cut with the openings so you can see
 * through a window.
 *
 * `outward` matters: sheathing on the inside face of an exterior wall would be
 * both wrong and invisible from outside, so the caller has to say which way the
 * wall faces. Sheet count lands on `group.userData.sheetCount`.
 */
export function buildWallEnvelope(opts: WallEnvelopeOpts): THREE.Group {
  const { length, height, thickness, outward, sheathing, wrb, openings = [], opacity = 1 } = opts
  const group = new THREE.Group()
  group.userData.sheetCount = 0
  if (length < 0.05 || height < 0.05) return group

  const depth = Math.max(STUD_WIDTH_M, thickness)
  const half = length / 2
  // Stack outward from the stud face: sheathing first, then the wrap on top of it.
  const sheathT = sheathing?.thicknessM ?? 0
  const sheathZ = outward * (depth / 2 + sheathT / 2)
  const wrbZ = outward * (depth / 2 + sheathT + (wrb?.thicknessM ?? 0) / 2)

  const sheathMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(sheathing?.color ?? '#000000'), roughness: 0.9, metalness: 0,
    transparent: opacity < 1, opacity,
  })

  const rects = openings.map((o) => {
    const cx = o.centerM - half
    const isDoor = o.type === 'door'
    const sill = isDoor ? 0 : (o.sillM ?? 0.9)
    const oh = o.heightM ?? (isDoor ? 2.06 : 1.13)
    const yLo = isDoor ? 0 : Math.min(sill, height - 0.3)
    return { x0: cx - o.widthM / 2, x1: cx + o.widthM / 2, y0: yLo, y1: Math.min(yLo + oh, height) }
  })
  const overlapsOpening = (x0: number, x1: number, y0: number, y1: number) =>
    rects.some((r) => x0 < r.x1 && x1 > r.x0 && y0 < r.y1 && y1 > r.y0)

  // Vertical panels: 4' wide, 8' tall.
  let count = 0
  if (sheathing) for (let x = -half; x < half - 0.02; x += SHEET_SHORT + SHEET_GAP) {
    const w = Math.min(SHEET_SHORT, half - x)
    if (w < 0.05) continue
    for (let y = 0; y < height - 0.02; y += SHEET_LONG + SHEET_GAP) {
      const h = Math.min(SHEET_LONG, height - y)
      if (h < 0.05) continue
      if (overlapsOpening(x, x + w, y, y + h)) continue
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(w - SHEET_GAP, h - SHEET_GAP, sheathing.thicknessM),
        sheathMat,
      )
      m.position.set(x + w / 2, y + h / 2, sheathZ)
      m.castShadow = true; m.receiveShadow = true
      m.userData.layer = 'sheathing'
      m.userData.info = sheathing.brand
        ? `${sheathing.label} · ${sheathing.brand}`
        : sheathing.label
      group.add(m)
      count++
    }
  }
  group.userData.sheetCount = count

  if (wrb) {
    // One continuous membrane, minus the openings so you can see through them.
    const wrbMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(wrb.color), roughness: 0.65, metalness: 0,
      transparent: true, opacity: Math.min(opacity, 0.97),
    })
    const info = wrb.brand ? `${wrb.label} · ${wrb.brand}` : wrb.label
    // Split the wall into horizontal courses and drop the pieces that fall in an
    // opening — a cheap way to get "wrapped, with the windows cut out".
    const COURSE = 1.5   // ~5' roll width
    const courseTops: number[] = []
    for (let y = 0; y < height - 0.01; y += COURSE) {
      const h = Math.min(COURSE, height - y)
      const spans: Array<[number, number]> = [[-half, half]]
      for (const r of rects) {
        if (r.y1 <= y || r.y0 >= y + h) continue
        for (let i = spans.length - 1; i >= 0; i--) {
          const [a, b] = spans[i]
          if (r.x1 <= a || r.x0 >= b) continue
          spans.splice(i, 1, ...([[a, Math.min(b, r.x0)], [Math.max(a, r.x1), b]]
            .filter(([p, q]) => q - p > 0.02) as Array<[number, number]>))
        }
      }
      for (const [a, b] of spans) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(b - a, h, wrb.thicknessM), wrbMat)
        m.position.set((a + b) / 2, y + h / 2, wrbZ)
        m.userData.layer = 'sheathing'
        m.userData.info = info
        group.add(m)
      }
      courseTops.push(y + h)
    }

    /**
     * TAPE. A housewrap is not weathertight because it is stapled up — it is
     * weathertight because every seam and every penetration is taped. Untaped,
     * water tracks straight in behind it at the first horizontal lap, which is
     * why an inspector looks at the tape and not at the wrap.
     *
     * So the model draws it: a strip along each course lap, and a frame around
     * every opening. Only for a housewrap — a fluid-applied barrier is
     * monolithic and has no seams to tape, and an integrated sheathing carries
     * its own, so taping those would be showing work nobody does.
     */
    if (/housewrap|tyvek/i.test(wrb.label)) {
      const TAPE_W = 0.075                       // 3" sheathing tape
      const tapeT = wrb.thicknessM * 1.4
      const tapeZ = outward * (depth / 2 + sheathT + wrb.thicknessM + tapeT / 2)
      const tapeMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#c0392b'),        // red sheathing tape
        roughness: 0.55,
        transparent: opacity < 1, opacity,
      })
      const tape = (w: number, hh: number, x: number, y: number) => {
        if (w < 0.02 || hh < 0.005) return
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, tapeT), tapeMat)
        m.position.set(x, y, tapeZ)
        m.userData.layer = 'sheathing'
        m.userData.info = 'Sheathing tape — seams + penetrations'
        group.add(m)
      }

      // Every horizontal lap between courses (not the very top edge).
      for (const ct of courseTops) {
        if (ct >= height - 0.01) continue
        tape(length, TAPE_W, 0, ct)
      }

      // A frame round each opening — the penetrations, which is where it
      // matters most.
      for (const r of rects) {
        const w = r.x1 - r.x0
        const hh = r.y1 - r.y0
        const cx = (r.x0 + r.x1) / 2
        tape(w + TAPE_W * 2, TAPE_W, cx, r.y1)                       // head
        if (r.y0 > 0.02) tape(w + TAPE_W * 2, TAPE_W, cx, r.y0)      // sill
        const jamb = (x: number) => {
          const m = new THREE.Mesh(new THREE.BoxGeometry(TAPE_W, hh, tapeT), tapeMat)
          m.position.set(x, (r.y0 + r.y1) / 2, tapeZ)
          m.userData.layer = 'sheathing'
          m.userData.info = 'Sheathing tape — seams + penetrations'
          group.add(m)
        }
        jamb(r.x0 - TAPE_W / 2)
        jamb(r.x1 + TAPE_W / 2)
      }
    }
  }
  return group
}

/**
 * HEADER DEPTH BY SPAN — an LVL deep enough for the opening under it.
 *
 * Every opening used to get a 9-1/4" header, the closet door and the 16-ft
 * garage door alike. These are the rule-of-thumb depths for a 1-3/4" LVL
 * header in a bearing wall carrying a roof — a starting point to frame and
 * price from, NOT an engineered size. Snow load, a floor above or a girder
 * landing on it all change the answer, and the LVL supplier's span table (or
 * the engineer) wins.
 *
 *   up to 4'-2"   9-1/4"    doors, most windows (a 4-ft unit frames 48-1/2")
 *   up to 6'-6"   11-7/8"   a 6-ft patio slider, a wide window
 *   up to 10'-0"  14"       an 8-ft slider, a 9-ft garage door
 *   past that     16"       a 16-ft garage door
 */
export function lvlHeaderFor(spanM: number): { depthM: number; label: string } {
  const IN = 0.0254
  if (spanM <= 50 * IN) return { depthM: 9.25 * IN, label: '9-1/4' }
  if (spanM <= 78 * IN) return { depthM: 11.875 * IN, label: '11-7/8' }
  if (spanM <= 120 * IN) return { depthM: 14 * IN, label: '14' }
  return { depthM: 16 * IN, label: '16' }
}
