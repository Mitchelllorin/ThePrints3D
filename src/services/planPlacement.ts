/**
 * Where a placed thing lands, and which way it faces.
 *
 * This is the arithmetic that decides whether a door sits IN a wall or half a
 * metre off it, pointing north. It used to live as three closures inside
 * FloorplanOverlay, which had two consequences and both of them bit:
 *
 *   1. NOTHING ELSE COULD USE IT. Placement snapped and oriented; dragging did
 *      not, because the drag lives in PlacedObjectsLayer and could not reach
 *      into another component's closures. So a door placed correctly could be
 *      dragged into a wall and simply stay at whatever angle it already had.
 *   2. NOTHING COULD TEST IT. Component-body helpers are not exported and not
 *      callable from a test, so the whole question of "does a door line up with
 *      its wall" was only ever answered by looking at the screen.
 *
 * So it is a module: pure functions over plain numbers, no React and no THREE.
 *
 * ── Two coordinate systems ──────────────────────────────────────────────────
 *
 * PLAN PIXELS  the print's own coordinates. Walls are stored in these, and so
 *              is an opening's cached `pxX`/`pxY`. Y grows DOWNWARD, as in any
 *              image.
 * WORLD METRES the 3D scene. The plan plane can be moved, scaled and rotated
 *              inside it, so the two are related by a similarity transform.
 *
 * Angles are computed in WORLD, never in pixels. A plan scaled differently on
 * its two axes does not preserve angle, so a yaw derived from pixel deltas
 * would be subtly wrong on exactly the plans that are hardest to eyeball.
 */

/** How the print plane sits in the world. Mirrors the overlay store fields. */
export interface PlanTransform {
  /** Overlay centre in world XZ. */
  position: [number, number]
  /** Plane size in metres: [width, depth]. */
  scale: [number, number]
  rotationDeg: number
  /** Raster size in pixels. */
  imageWidth: number
  imageHeight: number
}

/** A wall as stored on the drawing — plan pixels. */
export interface PlanWall { x1: number; y1: number; x2: number; y2: number }

/** A point in the world, on the ground plane. */
export interface WorldPoint { x: number; z: number }

const deg2rad = (d: number) => (d * Math.PI) / 180

/** Plan pixel → world XZ. */
export function planPixelToWorld(t: PlanTransform, px: number, py: number): WorldPoint {
  const localX = (px / t.imageWidth - 0.5) * t.scale[0]
  const localZ = (py / t.imageHeight - 0.5) * t.scale[1]
  const r = deg2rad(t.rotationDeg)
  const cos = Math.cos(r), sin = Math.sin(r)
  // Rotation about +Y. Matches THREE's applyAxisAngle(Vector3(0,1,0), r) for a
  // vector in the XZ plane, which is what the overlay uses to place the print.
  return {
    x: t.position[0] + localX * cos + localZ * sin,
    z: t.position[1] - localX * sin + localZ * cos,
  }
}

/** World XZ → plan pixel. The inverse of planPixelToWorld, unclamped. */
export function worldToPlanPixel(t: PlanTransform, x: number, z: number): { px: number; py: number } {
  const dx = x - t.position[0]
  const dz = z - t.position[1]
  const r = deg2rad(t.rotationDeg)
  const cos = Math.cos(-r), sin = Math.sin(-r)
  const localX = dx * cos + dz * sin
  const localZ = -dx * sin + dz * cos
  return {
    px: (localX / t.scale[0] + 0.5) * t.imageWidth,
    py: (localZ / t.scale[1] + 0.5) * t.imageHeight,
  }
}

/**
 * The four edges of a room, as walls you can snap to.
 *
 * A PRACTICE PRESET SHIPS NO WALLS. `parsedWalls` is stripped to [] on purpose
 * — tracing them is the exercise — so the walls exist only as ink on the
 * image. Everything that reasons about walls then has nothing: a door dropped
 * on a preset has nothing to seat into and nothing to line up with, so it
 * lands flat at zero degrees in the middle of a room, which is exactly what
 * "doors don't line up" looks like from the outside.
 *
 * Rooms deliberately SURVIVE practice mode, and a room rectangle's edges are
 * the wall lines — the same preset definition drew both. So this invents
 * nothing: it reads geometry the plan already carries. Used only as the last
 * tier, behind anything traced or detected, so on a real drawing it never
 * competes with a wall that actually exists.
 */
export function roomEdgeWalls(
  rooms: { x1: number; y1: number; x2: number; y2: number }[],
): PlanWall[] {
  const out: PlanWall[] = []
  for (const r of rooms) {
    const x1 = Math.min(r.x1, r.x2), x2 = Math.max(r.x1, r.x2)
    const y1 = Math.min(r.y1, r.y2), y2 = Math.max(r.y1, r.y2)
    if (x2 - x1 < 1e-6 || y2 - y1 < 1e-6) continue
    out.push(
      { x1, y1, x2, y2: y1 },   // top
      { x1, y1: y2, x2, y2 },   // bottom
      { x1, y1, x2: x1, y2 },   // left
      { x1: x2, y1, x2, y2 },   // right
    )
  }
  return out
}

/** Distance from a point to a segment, and the closest point on it. */
function nearestOnSeg(
  x: number, z: number, ax: number, az: number, bx: number, bz: number,
): { d: number; x: number; z: number } {
  const dx = bx - ax, dz = bz - az
  const len2 = dx * dx + dz * dz
  if (len2 < 1e-9) return { d: Math.hypot(x - ax, z - az), x: ax, z: az }
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2))
  const px = ax + t * dx, pz = az + t * dz
  return { d: Math.hypot(x - px, z - pz), x: px, z: pz }
}

/** A wall in world space, plus the yaw that lies along it. */
interface WorldWall { ax: number; az: number; bx: number; bz: number; yaw: number }

export function toWorldWalls(t: PlanTransform, walls: PlanWall[]): WorldWall[] {
  return walls.map((w) => {
    const a = planPixelToWorld(t, w.x1, w.y1)
    const b = planPixelToWorld(t, w.x2, w.y2)
    // Yaw convention, shared with placement and rendering: local +X runs along
    // the wall, local +Z is the facing direction. Hence the negation.
    return { ax: a.x, az: a.z, bx: b.x, bz: b.z, yaw: -Math.atan2(b.z - a.z, b.x - a.x) }
  })
}

/**
 * Which transform a sheet's pixels use — the rule the 3D already renders by.
 *
 * Geometry from a drawing is only in the right place if it is mapped with the
 * SAME transform the drawing is. There are two, and the choice between them is
 * not obvious: the sheet bound to the floorplan overlay uses the overlay's own
 * position/scale/rotation, so traced walls land exactly on the print the user
 * calibrated, and every OTHER sheet falls back to a centred transform built
 * from its pixel scale.
 *
 * This exists so the panel that jumps the camera to a wall and the layer that
 * draws that wall cannot disagree about where the wall is — "take me to the
 * problem" is worthless if it flies somewhere else. BuildingModel still carries
 * its own private copy of this rule (`makeOverlayTransform` /
 * `makeCenteredTransform`); they are the same two branches, and this one is the
 * shared one to reach for.
 */
export interface PlanSheet {
  /** Raster size in pixels. Without it there is no overlay transform to build. */
  rasterWidth: number | null
  rasterHeight: number | null
  /** The sheet's own walls, in plan pixels — the centred fallback needs their centroid. */
  walls: PlanWall[]
  /** Millimetres per pixel, once the sheet has been calibrated. */
  scaleMmPerPx: number | null
}

/**
 * Pixel scale assumed when a sheet was never calibrated.
 *
 * 23.5 mm/px is the value this app has always fallen back to — BuildingModel,
 * FloorplanPanel and MeasureTool each declare their own copy of it. Declared
 * here as well because a shared helper cannot borrow a private constant, and
 * left at the same number so all four agree.
 */
export const DRAWING_DEFAULT_MM_PER_PX = 23.5

/**
 * The transform that places a sheet in the world.
 *
 * `overlay` is the app's floorplan overlay and `isOverlaySheet` says whether
 * THIS sheet is the one bound to it. The centred case is expressed as a
 * PlanTransform rather than a separate closure so that every caller goes
 * through planPixelToWorld — one mapping, not two that drift.
 */
export function drawingTransformFor(
  sheet: PlanSheet,
  overlay: Omit<PlanTransform, 'imageWidth' | 'imageHeight'>,
  isOverlaySheet: boolean,
): PlanTransform {
  if (isOverlaySheet && sheet.rasterWidth && sheet.rasterHeight) {
    return {
      ...overlay,
      imageWidth: sheet.rasterWidth,
      imageHeight: sheet.rasterHeight,
    }
  }
  // Centred on the sheet's own wall centroid: world = (pixel - centroid) × s.
  // planPixelToWorld on a 1×1 image with scale [s, s] gives (pixel - 0.5) × s,
  // so shifting the origin by (0.5 - centroid) × s reproduces the same thing.
  const [cx, cy] = centroidOf(sheet.walls)
  const s = (sheet.scaleMmPerPx ?? DRAWING_DEFAULT_MM_PER_PX) / 1000
  return {
    imageWidth: 1,
    imageHeight: 1,
    scale: [s, s],
    rotationDeg: 0,
    position: [(0.5 - cx) * s, (0.5 - cy) * s],
  }
}

/** Average wall midpoint — the fallback transform's origin. */
function centroidOf(walls: PlanWall[]): [number, number] {
  if (walls.length === 0) return [0.5, 0.5]
  let sx = 0, sy = 0
  for (const w of walls) { sx += (w.x1 + w.x2) / 2; sy += (w.y1 + w.y2) / 2 }
  return [sx / walls.length, sy / walls.length]
}

function nearestWall(walls: WorldWall[], x: number, z: number) {
  let best = Infinity, hit: (WorldWall & { cx: number; cz: number }) | null = null
  for (const w of walls) {
    const n = nearestOnSeg(x, z, w.ax, w.az, w.bx, w.bz)
    if (n.d < best) { best = n.d; hit = { ...w, cx: n.x, cz: n.z } }
  }
  return { dist: best, wall: hit }
}

/**
 * ORIENTING REACHES FURTHER THAN SNAPPING, deliberately.
 *
 * They shared a 1.2 m cutoff once — about four feet. Drop a window a hand's
 * width past that and it came down at 0 degrees, square to the world instead of
 * square to the wall it was obviously meant for. Turning is free and
 * reversible: nothing moves, the thing just faces the right way, and facing a
 * wall 2 m off is right far more often than facing due north is. MOVING is the
 * part that has to stay tight, because a snap that reaches too far teleports
 * what you are placing out from under your hand.
 */
export const SNAP_REACH_M = 1.2
export const ORIENT_REACH_M = 3.0

export interface PoseInput {
  /** Where the pointer let go, in world XZ. */
  x: number
  z: number
  transform: PlanTransform
  /** Walls the user drew. Consulted first. */
  tracedWalls: PlanWall[]
  /** Walls the detector found. Consulted where no traced wall is in reach. */
  detectedWalls: PlanWall[]
  /** Doors, windows and wall devices snap onto the wall; furniture does not. */
  wallMounted: boolean
  /** Kept when nothing is near enough to have an opinion. */
  fallbackYaw?: number
}

export interface Pose {
  x: number
  z: number
  rotationY: number
  /** Cached plan-pixel position. Kept in step with x/z — see the note below. */
  pxX: number
  pxY: number
  snapped: boolean
  oriented: boolean
}

/**
 * The pose for a thing dropped (or dragged) to a world point.
 *
 * TRACED WALLS WIN, BUT PER PLACEMENT — not per storey. Preferring the whole
 * traced SET the moment one exists deletes every detected wall from placement's
 * view, so a door dropped anywhere else on the plan has nothing in reach and
 * lands unsnapped at yaw 0 while the hole is still cut at the wall's real
 * angle. Reach decides instead: your line first, the detector's only where you
 * have not drawn one.
 *
 * `pxX`/`pxY` come back with every pose because they are not decoration — the
 * framing, drywall and envelope layers all locate an opening by its pixel
 * position, so a pose that updated x/z alone would move the door on screen and
 * leave the hole behind.
 */
export function placementPose(input: PoseInput): Pose {
  const { x, z, transform, wallMounted, fallbackYaw = 0 } = input
  const traced = toWorldWalls(transform, input.tracedWalls)
  const detected = toWorldWalls(transform, input.detectedWalls)

  const pick = (reach: number) => {
    const t = nearestWall(traced, x, z)
    if (t.wall && t.dist < reach) return t
    const d = nearestWall(detected, x, z)
    return d.wall && d.dist < reach ? d : null
  }

  const orient = pick(ORIENT_REACH_M)
  const rotationY = orient?.wall ? orient.wall.yaw : fallbackYaw

  let px = x, pz = z, snapped = false
  if (wallMounted) {
    const snap = pick(SNAP_REACH_M)
    if (snap?.wall) { px = snap.wall.cx; pz = snap.wall.cz; snapped = true }
  }

  const pixel = worldToPlanPixel(transform, px, pz)
  return {
    x: px, z: pz, rotationY,
    pxX: pixel.px, pxY: pixel.py,
    snapped, oriented: orient != null,
  }
}

/**
 * DOORS FIRST, WALLS AFTER.
 *
 * Doors and windows can go down on the print before any wall is drawn — on the
 * door symbols, while you can still see them. A wall drawn over the top hides
 * the print underneath, so this is the order that keeps the symbols in view.
 *
 * Drawn first, a door has nothing to line up with: it lands where it was
 * dropped, at whatever angle it had. When a wall is then drawn straight through
 * it, the door has to come onto that wall — onto its line, turned to run with
 * it — or it sits a few inches off and crooked, and the hole is framed where the
 * wall is while the door hangs beside it.
 *
 * So, after walls are added: every wall-mounted thing on the same storey that
 * a NEW wall passes over (within `reachM`, inside the wall's length, and with no
 * older wall nearer) is moved onto that wall and turned to it. It keeps the
 * side it faced — the wall gives two angles half a turn apart and the one
 * nearer the door's own is kept, so a door opening in still opens in.
 *
 * Things nowhere near a new wall are not touched, and nothing is moved along
 * the wall: the door stays where you put it on the print, just on the line.
 */
export interface SeatableObject {
  id: string
  type: string
  x: number
  z: number
  rotationY: number
  level?: number
}

export interface LeveledPlanWall extends PlanWall { level?: number }

/** How close a new wall must pass to take a door: about a wall's width either side. */
export const SEAT_REACH_M = 0.6

export function seatOnNewWalls(
  objects: readonly SeatableObject[],
  newWalls: readonly LeveledPlanWall[],
  olderWalls: readonly LeveledPlanWall[],
  transform: PlanTransform,
  isWallMounted: (type: string) => boolean,
  reachM = SEAT_REACH_M,
  /** Everything that is not wall-mounted — a cabinet, a tub, a sofa — is
   *  TURNED to a new wall it stands within reach of, and not moved: where it
   *  sits in the room is yours. This gives its half-depth (the reach is
   *  measured from its back edge, not its middle); null leaves it alone. */
  halfDepthOf?: (o: SeatableObject) => number | null,
): Array<{ id: string; x: number; z: number; rotationY: number; pxX?: number; pxY?: number }> {
  if (newWalls.length === 0) return []
  const out: Array<{ id: string; x: number; z: number; rotationY: number; pxX?: number; pxY?: number }> = []
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
  for (const o of objects) {
    const mounted = isWallMounted(o.type)
    const halfDepth = mounted ? 0 : halfDepthOf?.(o) ?? null
    if (halfDepth == null) continue
    const level = o.level ?? 0
    const onLevel = (w: LeveledPlanWall) => (w.level ?? 0) === level
    const fresh = toWorldWalls(transform, newWalls.filter(onLevel))
    let best: { d: number; x: number; z: number; yaw: number } | null = null
    for (const w of fresh) {
      const dx = w.bx - w.ax, dz = w.bz - w.az
      const len2 = dx * dx + dz * dz
      if (len2 < 1e-9) continue
      // Inside the wall's own length only. A door past the end of a wall is
      // not in it, and clamping would drag it to the end.
      const t = ((o.x - w.ax) * dx + (o.z - w.az) * dz) / len2
      if (t < 0 || t > 1) continue
      const px = w.ax + t * dx, pz = w.az + t * dz
      const d = Math.max(0, Math.hypot(o.x - px, o.z - pz) - halfDepth)
      if (d < reachM && (!best || d < best.d)) best = { d, x: px, z: pz, yaw: w.yaw }
    }
    if (!best) continue
    // An older wall nearer still keeps it: a new wall teeing in beside a door
    // must not pull the door out of the wall it is already in.
    const old = nearestWall(toWorldWalls(transform, olderWalls.filter(onLevel)), o.x, o.z)
    if (old.wall && Math.max(0, old.dist - halfDepth) < best.d) continue
    const flip = wrap(best.yaw + Math.PI)
    const rotationY = Math.abs(wrap(best.yaw - o.rotationY)) <= Math.abs(wrap(flip - o.rotationY)) ? best.yaw : flip
    if (!mounted) { out.push({ id: o.id, x: o.x, z: o.z, rotationY }); continue }
    const pixel = worldToPlanPixel(transform, best.x, best.z)
    out.push({ id: o.id, x: best.x, z: best.z, rotationY, pxX: pixel.px, pxY: pixel.py })
  }
  return out
}

/**
 * BACK TO THE WALL (Mitchell, 26 Dec 2026: turning furniture and fixtures is
 * hard, and the automatic placing gets it wrong).
 *
 * Orientation used to come from the wall's direction alone, and a wall has two
 * directions: whichever end was drawn first decided it, so a toilet, a tub or
 * a sofa set beside a wall faced INTO it about half the time. The fix is the
 * side of the wall the piece is on: its back goes to the wall and its front
 * (local +Z, the yaw convention above) faces into the room.
 *
 * Things that stand against a wall in real life also slide flush to it when
 * they are dropped near it, the way the plan apps people know do it (Houzz
 * Pro, RoomSketcher, Archisketch). Things that stand in the room (a table, a
 * chair) are only turned to face away from the nearest wall, never pulled.
 */
export const WALL_BACKED = new Set([
  'sofa', 'tv', 'bookshelf', 'desk',
  'bed-double', 'bed-single', 'nightstand', 'dresser', 'wardrobe',
  'kitchen-counter', 'base-cabinet', 'upper-cabinet', 'tall-cabinet', 'refrigerator', 'stove', 'range-hood', 'dishwasher', 'kitchen-sink',
  'toilet', 'bathtub', 'bathroom-sink', 'washer', 'dryer', 'stacked-washer-dryer', 'water-heater',
])

/** Half a finished stud wall, so a flush piece sits on the drywall, not in the studs. */
export const WALL_FACE_M = 0.075
/** How far past touching a wall-backed piece is still pulled flush when dropped.
 *  About 2 1/2 ft: a finger on a phone plan lands well short of the wall line. */
export const FLUSH_REACH_M = 0.75

export interface GroundSeg { ax: number; az: number; bx: number; bz: number }

/** The yaw that puts a piece's back to this wall, facing the side it stands on. */
export function faceAwayYaw(seg: GroundSeg, x: number, z: number): number {
  const n = nearestOnSeg(x, z, seg.ax, seg.az, seg.bx, seg.bz)
  let nx = x - n.x, nz = z - n.z
  const len = Math.hypot(nx, nz)
  if (len < 1e-6) {
    // Standing on the line itself: take the wall's left-hand side.
    const dx = seg.bx - seg.ax, dz = seg.bz - seg.az
    const l = Math.hypot(dx, dz) || 1
    nx = -dz / l; nz = dx / l
  } else { nx /= len; nz /= len }
  // Local +Z turned by yaw θ points at (sin θ, cos θ).
  return Math.atan2(nx, nz)
}

/**
 * Where a piece of depth `d` comes to rest near walls: its back to the nearest
 * wall within `reach` of its back edge, slid flush onto the wall face. Null when
 * no wall is that close, so the caller keeps the piece where it was dropped.
 */
export function backToWall(
  x: number, z: number, d: number, walls: GroundSeg[], reach = FLUSH_REACH_M,
): { x: number; z: number; rotationY: number } | null {
  let best: { seg: GroundSeg; dist: number; px: number; pz: number } | null = null
  for (const s of walls) {
    const n = nearestOnSeg(x, z, s.ax, s.az, s.bx, s.bz)
    if (!best || n.d < best.dist) best = { seg: s, dist: n.d, px: n.x, pz: n.z }
  }
  if (!best || best.dist - d / 2 - WALL_FACE_M > reach) return null
  const yaw = faceAwayYaw(best.seg, x, z)
  const off = WALL_FACE_M + d / 2
  return { x: best.px + Math.sin(yaw) * off, z: best.pz + Math.cos(yaw) * off, rotationY: yaw }
}

/** The nearest wall within `reach` of a point, or null. */
export function nearestSeg(x: number, z: number, walls: GroundSeg[], reach: number): GroundSeg | null {
  let best: GroundSeg | null = null, bd = reach
  for (const s of walls) {
    const n = nearestOnSeg(x, z, s.ax, s.az, s.bx, s.bz)
    if (n.d < bd) { bd = n.d; best = s }
  }
  return best
}

/**
 * A hand turn, snapped: to the nearest 15 degrees, or to square with a nearby
 * wall when that is within 5 degrees. A free spin left furniture a few degrees
 * crooked on every turn; nobody sets a sofa at 87 degrees on purpose.
 */
export function snapTurn(yaw: number, wallYaws: number[] = []): number {
  const step = Math.PI / 12
  let out = Math.round(yaw / step) * step
  const tol = (5 * Math.PI) / 180
  for (const wy of wallYaws) {
    for (let k = 0; k < 4; k++) {
      const a = wy + (k * Math.PI) / 2
      const diff = Math.atan2(Math.sin(yaw - a), Math.cos(yaw - a))
      if (Math.abs(diff) < tol) { out = yaw - diff; return out }
    }
  }
  return out
}
