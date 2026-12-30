// ─── Construction Engine ────────────────────────────────────────────────────────

export type {
  ConstructionLayer,
  Decision,
  DecisionOption,
  BuildResult,
  PlacedComponent,
  FramingComponentType,
} from '../services/decisions'

// ─── Drawing Set ───────────────────────────────────────────────────────────────

import type { LineClassificationStats as _LineClassificationStats } from '../symbols/types'

export type DrawingType =
  | 'floor-plan'
  | 'rcp'          // Reflected Ceiling Plan
  | 'architectural'
  | 'structural'
  | 'electrical'
  | 'plumbing'
  | 'mechanical'
  | 'civil'
  | 'other'

export type DrawingStatus = 'pending' | 'processing' | 'ready' | 'error'

/**
 * How the scale value was determined:
 * - 'parsed'   — extracted directly from the PDF text layer (title block)
 * - 'inferred' — carried over from a previous run or user calibration
 * - 'fallback' — no scale information found; manual calibration needed
 */
export type ScaleConfidence = 'parsed' | 'inferred' | 'fallback'

export interface ParsedWall {
  /** TYP. — the wall type mark (WT1…). Members keep the same framing, role and
   *  finishes; see services/typical. */
  typId?: string
  /** True when this wall was inferred from a room's boundary rather than read
   *  off the ink — see `wallsFromRooms`. An estimate the user can correct, not
   *  a measurement, and worth telling apart from a wall the detector saw. */
  roomDerived?: boolean

  /** Pixel coordinates on the rasterized image */
  x1: number
  y1: number
  x2: number
  y2: number
  /** Estimated wall thickness in pixels */
  thickness: number
  /** Detection source: auto pipeline vs user-traced override */
  source?: 'auto' | 'user'
  /** 0..1 confidence from detection/classification stage */
  detectionConfidence?: number
  /**
   * Found by the returns sweep rather than the main ladder — the short leg
   * where a wall turns back on itself, beside a window or an entry recess.
   * Every other wall is found by being long enough to be obvious; these are
   * found by being attached to one that was, so it is worth being able to tell
   * them apart when measuring what a print gave up (see `wallReturns`).
   */
  isReturn?: boolean
  /** Structural classification (filled by wallTypeClassifier, may be 'unknown' before scale calibration) */
  wallType?: import('../services/wallTypeClassifier').WallType
  /**
   * A fire separation this wall is, as the code names it: "1 h suite
   * separation (BCBC 3.3.4.2)". Set on the walls a multi-family layout lays
   * out between suites, round the corridor and round the exit stairs.
   */
  fireSeparation?: string
  /** Laid out by ▦ Suite: which suite it belongs to. A suite's own walls are
   *  not where its space ends, and tapping it again lays them out fresh. */
  suiteKey?: string
  /** Estimated structural framing thickness in mm */
  framingMm?: number
  /** Measured finished thickness in mm */
  finishedMm?: number
  /** 0..1 — how cleanly this wall fits its assigned bucket */
  typeConfidence?: number
  /** Framing material/size chosen in the wall-type picker, e.g. 'wood-2x6' */
  framingType?: string
  /** Structural role chosen in the wall-type picker, e.g. 'exterior-bearing' */
  wallRole?: string
  /** Which kind of wall it is (data/wallKinds): which list of sizes it draws
   *  from. Left out, read off the role. A suite, corridor, shaft, garage or
   *  parapet wall says so here; its role still says what it carries. */
  wallKind?: string
  /** Height of the wall itself, metres, when it is not a storey's: a parapet
   *  standing above the roof deck. Left out, the storey's height. */
  heightM?: number
  /** The role was picked by hand in the wall-type picker, not read off the
   *  plan: Frame it leaves it alone when it re-reads inside from outside. */
  roleByHand?: boolean
  /** The stud size was picked by hand: it does not follow the role. */
  sizeByHand?: boolean
  /** What this wall was before the building's Ground made it podium (cast
   *  concrete or steel stud): picking another ground puts it back, and the
   *  storey above is stacked from it as the wood it was. */
  groundWas?: Pick<ParsedWall, 'framingType' | 'wallType' | 'exteriorMaterial' | 'interiorMaterial' | 'fireSeparation' | 'roleByHand' | 'sizeByHand'>
  /** A parkade wall the building's Ground cast below grade: picking another
   *  ground takes it away again. */
  fromGround?: boolean
  /** Stud spacing on centre for THIS wall, in inches (8, 16 or 24). Unset
   *  follows the job's spacing in Settings. Some walls call for 8" o.c. —
   *  a shear wall, a wall under a heavy load — while the rest stay at 16. */
  studSpacingIn?: number
  /**
   * A facet of a CURVED WALL rather than a straight run. The next facet carries
   * on round the arc instead of arriving at right angles, so it frames as a
   * bend: full length break to break, no corner post, no plate lap.
   */
  bend?: boolean
  /** The stud at this facet's START break is the one the facet before it stood
   *  up, so this end adds none — a break gets one stud, not one each side. */
  sharedStartStud?: boolean
  /**
   * Built-up stud packs under point loads — a 3-pack or a 5-pack where a beam
   * or girder bears on the wall. Position is a fraction along the traced line
   * (0 = start, 1 = end), so it stays put on the plan if the scale is corrected.
   */
  studPacks?: Array<{
    atFrac: number; studs: number
    /** What it carries, when the carry-down put it in ('End of the flush
     *  beam on level 2 …'). Absent for one placed by hand. */
    load?: string
    /** A SHEAR WALL END POST (services/shearWallEnds): framed from this end
     *  of the wall in, the studs split round a tie-down rod or a holdown,
     *  rather than centred on atFrac. */
    end?: 'start' | 'end'
    tie?: 'rods' | 'holdowns'
    /** The rod's diameter, inches. */
    tieIn?: number
    /** Solid blocking under it in the floor it stands on (a framed floor),
     *  so the load crosses the floor on wood end grain, not the joists. */
    squash?: boolean
  }>
  /** Interior face finish preset key (see WALL_MATERIALS), e.g. 'drywall' */
  interiorMaterial?: string
  /** Exterior face cladding preset key (see WALL_MATERIALS), e.g. 'stucco' */
  exteriorMaterial?: string
  /** This wall's own cladding (a CladdingKind: 'brick-veneer', 'fiber-cement-lap'
   *  …), over the building's. Brick on the ground floor and siding above is a
   *  wall-by-wall choice. Undefined takes the building's. */
  cladding?: string
  /** Storey this wall stands on (0 = ground, 1 = 2nd floor, …). Drives its 3D
   *  base elevation so upper-floor walls stack on the floor below. */
  level?: number
  /** Interior board for THIS wall, overriding the building-wide default.
   *
   *  Board is not one choice for a whole house. The wall behind a tub wants a
   *  tile backer, the garage side of a separation wall wants 5/8" Type X, and the
   *  bedroom next to both is happy with 1/2" gypsum. A single global setting
   *  cannot express a bathroom, which is most of what makes a plan a plan. */
  boardKind?: string
  /** How many storeys this wall runs THROUGH, starting at `level`. Default 1.
   *
   *  A stairwell wall, a two-storey foyer, a vaulted great-room wall, a shaft or
   *  a flue does not stop at the next floor — there is no floor there to stop on.
   *  Those are BALLOON framed: continuous studs the whole way up, rather than two
   *  platform-framed walls stacked with a top plate and a rim band through the
   *  middle of the opening.
   *
   *  Because the framing builder already puts plates only at the true top and
   *  bottom with studs running the full height between them, a wall given its
   *  real span comes out balloon framed for free — the span is the whole feature. */
  spanLevels?: number
  /** X-ray this wall — render it see-through so you can see what's behind/inside
   *  (studs, MEP) without deleting it. Toggled from the edit rail. */
  transparent?: boolean
}

/**
 * A furniture/fixture item placed by the user into the 3D scene.
 * Position is in world metres (X/Z ground plane); dimensions come from the
 * catalog default and may be tweaked via the per-axis scale factors.
 */
export interface PlacedObject {
  id: string
  /** Catalog type key, e.g. 'sofa' | 'door' */
  type: string
  /** World position on the ground plane (metres) */
  x: number
  z: number
  /** Rotation about the vertical (Y) axis, radians */
  rotationY: number
  /** Per-axis scale factors applied to the catalog default dimensions */
  scaleX: number
  scaleZ: number
  scaleY: number
  /** Human-readable label shown in the UI */
  label: string
  /** Sub-type (e.g. door 'pocket', window 'casement'); furniture leaves blank */
  subtype?: string
  /** Free-text brand/model (placeholder for product matching later) */
  brand?: string
  /** For electrical fixtures: the circuit this fixture auto-connected to. */
  circuitId?: string
  /** Image-pixel position (captured at placement) so doors/windows can be fed
   *  to the framing engine as wall openings. */
  pxX?: number
  pxY?: number
  /** A parkade entrance's gate and its ramp share this, so they move, turn
   *  and go as one piece. */
  entranceId?: string
  /** Window sill height (metres above finished floor). Windows default to ~0.9m;
   *  doors ignore this (they start at the floor). Adjustable per window. */
  sillM?: number
  /** ── Door swing ──────────────────────────────────────────────────────────
   *  A door takes TWO facts to describe, and the trade says them together:
   *  which jamb it hinges on, and which way it opens. "Left hand" on its own
   *  does not tell a framer, a supplier or anyone reading the print whether the
   *  leaf comes at them or goes away from them, and ordering the wrong one is a
   *  return, not an adjustment.
   *
   *  Hand — 'left' (LH) or 'right' (RH) hinge. Defaults to 'left'. */
  swing?: 'left' | 'right'
  /** Which side of the wall the leaf sweeps into. 'in' opens into the room the
   *  door faces (the +z side of its own frame), 'out' the other way. Defaults
   *  to 'in'. Together with `swing` this gives the four real configurations —
   *  LH in, LH out, RH in, RH out — and it is what the plan arc is drawn from,
   *  so the print shows the door actually ordered. */
  swingSide?: 'in' | 'out'
  /** TYP. — the mark of the typical this belongs to (D1, W2, T1). Members keep
   *  the same size and type; see services/typical. */
  typId?: string
  /** X-ray this object — render it see-through (same as the wall flag), so you
   *  can see past/into it without deleting it. Toggled from the object panel. */
  transparent?: boolean
  /** Storey this object belongs to (0 = ground), captured at placement. Objects
   *  render lifted by level, and doors/windows only cut openings in walls on
   *  their OWN level — exterior walls stack plumb, so a level-blind match let a
   *  ground-floor door cut the wall directly above it and leave itself buried
   *  inside the solid wall ("the door disappeared"). Legacy objects have no
   *  level and read as 0, which is what they already were. */
  level?: number
  /** ── Stairs ──────────────────────────────────────────────────────────────
   *  Configurator settings for a stair. All optional: an unconfigured stair
   *  falls back to the code minimums via solveStair, so an existing stair keeps
   *  working and simply becomes code-correct rather than eyeballed. `subtype`
   *  already carries the SHAPE (Straight / L-shaped / U-shaped / Switchback).
   *
   *  Rise is deliberately NOT stored: a stair climbs a storey, so the rise comes
   *  from the building. Storing it would let the two disagree. */
  /** Tread depth (going) in metres. Defaults to the 10" minimum. */
  treadM?: number
  /** What it is built of. Unset: concrete below grade, wood above (stairMaterialOf). */
  stairMaterial?: 'wood' | 'steel' | 'concrete'
  /** Clear stair width in metres. Defaults to the 36" minimum. */
  stairWidthM?: number
  /** Riser height to aim for; the solver still caps at the 7-3/4" maximum. */
  targetRiserM?: number
  /** Landing length in the direction of travel. `null` means "no landing" on a
   *  straight run; turned stairs always get one, because a turn IS a landing. */
  landingM?: number | null
}

export type CircuitType = 'general' | 'dedicated' | 'gfci' | 'afci' | 'gfci+afci'

/** An electrical branch circuit — a breaker feeding a set of traced lines. */
export interface Circuit {
  id: string
  label: string
  amperage: 15 | 20 | 30 | 50
  /** Panel slot number */
  breaker: number
  /** electricalLine ids belonging to this circuit */
  lineIds: string[]
  type: CircuitType
  /** True when generated from room requirements but not yet traced. */
  suggested?: boolean
}

/**
 * A traced line for a trade discipline (plumbing/electrical). Endpoints are in
 * image-pixel space like walls. `size`/`material` meaning depends on the trade
 * (e.g. electrical reuses size=amperage, material=wire gauge).
 */
export interface TracedLine {
  id: string
  x1: number
  y1: number
  x2: number
  y2: number
  elementType: string
  size: string
  material: string
  /** A floor the building's Ground made a cast slab: what it was before, so
   *  picking another ground puts it back. */
  groundWas?: { elementType: string; size: string; material: string }
  /** Plumbing supply lines: hot vs cold (drives red vs blue). */
  tempType?: 'hot' | 'cold'
  /** Electrical conductor role (Hot (Black)/Hot (Red)/Neutral/Ground). */
  wireRole?: string
  /** Height band the run lives in — drives its 3D elevation; risers connect
   *  bands and drop open ends to the floor. */
  band?: 'under-floor' | 'in-wall' | 'ceiling'
  /** Metres added to the band's height at the (x1,y1) / (x2,y2) end: a drain's
   *  fall toward the stack, a cable run through the studs below mid-wall. */
  y1OffM?: number
  y2OffM?: number
  /** Height (m above the floor) of the part this end connects to: the box, the
   *  fixture's drain, the register. The riser at that end goes to it instead of
   *  the floor. A run with both ends on one spot and an h2M is a straight riser,
   *  like a vent stack up through the roof. */
  h1M?: number
  h2M?: number
  /** The fall it was laid at, said in trade terms ("1/4\" per ft"). */
  slope?: string
  /** Laid by "Run it for me" (services/mepWorkflow). Running it again replaces
   *  these and never touches a run drawn by hand. */
  auto?: boolean
  /**
   * A floor that is not a rectangle: its corners, as fractions (0..1) of the
   * x1→x2 / y1→y2 box, so moving or resizing the box carries the shape with
   * it. Left out, the floor is the box.
   */
  shape?: Array<[number, number]>
  /** Storey this area belongs to (0 = ground, 1 = 2nd floor, …). Floors/roofs
   *  use it to sit at the right elevation on top of the walls below. */
  level?: number
  /** Roof ridge override, set by dragging the ridge handle in 3D. Absent → the
   *  roof's pitch comes from `size` (auto). Stage 1 carries `pitch` (rise/run);
   *  later stages add cross-offset (saltbox) and end insets (hip). */
  ridge?: RoofRidge
  /** A flat roof's parapet: the short wall round its outside edge
   *  (services/parapet). Roofs only. */
  parapet?: import('../services/parapet').Parapet
  /** X-ray this area — see-through, so you can look at what it covers without
   *  deleting it. Same flag and same meaning as a wall's, so ONE control on the
   *  edit rail serves floors, roofs and walls alike. */
  transparent?: boolean
}

/** Editable roof ridge — the line the user drags to shape the roof. All values
 *  are roof-relative so they survive moving/resizing the roof area. */
export interface RoofRidge {
  /** Pitch as rise/run (e.g. 0.5 = 6:12). Overrides the `size`-derived pitch. */
  pitch: number
  /** Ridge cross-offset as a fraction of the half-span, -0.9..0.9 (0 = centred;
   *  ± slides it sideways → a saltbox / asymmetric gable). */
  crossFrac?: number
  /** Ridge end insets as a fraction of the run, 0..0.45 each (>0 = hipped end). */
  insetA?: number
  insetB?: number
  /** Per-roof eave overhang (metres). Overrides the global Settings default so
   *  each roof can pull its own overhang. Undefined → use the global setting. */
  overhangM?: number
  /** Which way the ridge runs: 'x' or 'z' in the roof's own frame (print +x,
   *  print +y). Left out, along the longer side. A garage's ridge runs out from
   *  the house whatever its own shape (Mitchell, 16 Dec 2026). */
  axis?: 'x' | 'z'
  /** Per-edge overhang (metres) where one edge differs from the rest. A = the
   *  positive side. Zero on the edge that meets another roof or wall. */
  edgeOverhangM?: { eaveA?: number; eaveB?: number; rakeA?: number; rakeB?: number }
}

/** A bulkhead along one wall of a room: the wall's line in print px, the box
 *  hung on the room's side of it. */
export interface RoomBulkhead {
  x1: number; y1: number; x2: number; y2: number
  /** Drop below the room's ceiling and depth off the wall, metres. Absent =
   *  Settings → Bulkhead drop / depth. */
  dropM?: number
  depthM?: number
}

/**
 * One room's ceiling, set by hand. The walls all frame to the building height
 * (the storey has to stack); a room's own height is its FINISHED ceiling — a
 * drop ceiling framed below the joists — and its bulkheads. The room is not
 * stored: it is whatever the walls enclose around `x, y`, so it follows the
 * walls when they are moved.
 */
export interface RoomCeiling {
  id: string
  level: number
  /** A point inside the room, print px. */
  x: number
  y: number
  /** Finished ceiling above this floor, metres. Absent = the building height. */
  heightM?: number
  bulkheads?: RoomBulkhead[]
  /** What the drop ceiling and its bulkheads are framed with. 'steel': hung
   *  on wire, 1-1/2" carrying channel and 7/8" hat track, steel stud
   *  bulkheads. 'wood': a 2x ledger round the walls with joists across, wood
   *  bulkheads. Absent: a drop is hung steel, a bulkhead is wood (steel on a
   *  steel job), the way they went before there was a choice. */
  framing?: 'steel' | 'wood'
}

/** A balcony off an outside wall (▱ Balcony). See services/balconies.ts. */
export interface Balcony {
  id: string
  level: number
  /** The stretch of the wall it comes off, on the wall's centre line, print px. */
  x1: number; y1: number; x2: number; y2: number
  /** How far out it comes, metres. */
  depthM: number
  /** A concrete slab (tower) or a framed deck (wood). */
  kind: 'concrete' | 'wood'
  guard: 'glass' | 'picket'
  /** The same balcony on every floor above, to the top of the building. */
  stack?: boolean
}

/** A room (enclosed region) detected by flood-filling the rasterized image. */
export interface ParsedRoom {
  id: string
  /** What the plan calls it — 'BATH', 'KITCHEN', 'BED 1'. Present on preset and
   *  labelled plans; absent when a room was found purely by geometry. It is what
   *  lets the app know a bathroom is a bathroom, and therefore that the walls
   *  around it want tile backer rather than gypsum. */
  name?: string
  /** Centroid in pixel coordinates */
  cx: number
  cy: number
  /** Bounding box in pixel coordinates */
  x1: number
  y1: number
  x2: number
  y2: number
  /** Area in square pixels */
  areaPx: number
  /** Area in square metres (null if scale unknown) */
  areaSqM: number | null
}

/** A door or window opening detected as a gap between co-linear wall segments. */
export interface ParsedOpening {
  /** Gap midpoint in pixel coordinates */
  x: number
  y: number
  /** Width of the gap in pixels */
  widthPx: number
  /** Width in mm (null if scale unknown) */
  widthMm: number | null
  /**
   * Orientation of the wall containing this opening.
   *
   * A TWO-STATE APPROXIMATION, kept because plenty of code reads it. It cannot
   * describe a doorway in a wall that runs at 30 degrees — both answers are
   * wrong — so anything that needs the real direction should read `angle` and
   * treat this as the nearest axis.
   */
  orientation: 'horizontal' | 'vertical'
  /**
   * Direction of the wall line this opening sits in, in radians, in PIXEL
   * space, normalised to [0, PI). 0 is a wall running left-to-right; PI/2 is
   * one running top-to-bottom.
   *
   * Optional only for backwards compatibility with openings persisted before
   * this existed; everything the detector produces now carries it.
   */
  angle?: number
  /** Best guess at opening type based on gap width */
  type: 'door' | 'window' | 'unknown'
}

/** Parsed text entity detected from drawing text layers (or future OCR). */
export interface ParsedTextEntity {
  id: string
  text: string
  x: number
  y: number
  kind: 'room_tag' | 'dimension' | 'callout' | 'note'
  confidence: number
  source: 'pdf_text' | 'ocr'
}

/** Symbol candidate mapped to a glossary symbol entry. */
export interface ParsedSymbol {
  id: string
  symbolId: string
  category: import('../symbols/types').SymbolCategory
  label: string
  x: number
  y: number
  confidence: number
  source: 'line_classifier' | 'opening_detector' | 'room_extractor' | 'wall_detector'
}

/** Annotation candidate inferred from parsed text/symbol context on the sheet. */
export interface ParsedAnnotationCandidate {
  id: string
  x: number
  y: number
  text?: string
  kind: 'room_tag' | 'dimension' | 'callout' | 'note'
  confidence: number
  source: 'text' | 'room' | 'symbol'
}

// Re-export so the Drawing type can reference it without circular imports.
export type { LineClassificationStats, ClassifiedLine, LineClass } from '../symbols/types'

export interface Drawing {
  id: string
  name: string
  /** Where the sheet came from. 'drawn' is Draw it's blank gridded sheet —
   *  no print on it, so nothing on it can be DETECTED. */
  source?: 'upload' | 'preset' | 'drawn'
  presetDifficulty?: 'easy' | 'medium' | 'hard'
  /**
   * TRACE THIS ONE MYSELF — the answer given when the sheet was opened.
   *
   * Set when the user picks "I'll trace them" instead of letting the detector
   * find the walls. Detection still runs (the lines are useful as suggestions
   * you can tap to adopt), but nothing detected is built: the model holds only
   * what is drawn on it. Per sheet rather than per app, because one job can be
   * a clean CAD export and the next a photo, and the answer belongs to the
   * drawing. See `modelWalls`.
   */
  manualWalls?: boolean
  type: DrawingType
  file: File
  pageCount: number
  /** Ceiling and floor-to-floor heights read off the whole set's text — the
   *  sections and elevations, not just this sheet. Absent on older drawings
   *  and images. See services/setHeights. */
  setHeights?: import('../services/setHeights').SetHeights
  currentPage: number
  /** URL created via URL.createObjectURL for preview */
  previewUrl: string | null
  /** URL of the rasterized canvas image (may differ from previewUrl for PDFs) */
  rasterUrl: string | null
  /** Pixel dimensions of the rasterized image */
  rasterWidth: number | null
  rasterHeight: number | null
  /** Wall segments detected from the rasterized image */
  parsedWalls: ParsedWall[]
  /** Enclosed room regions detected by flood-filling the rasterized image */
  parsedRooms: ParsedRoom[]
  /** Names a described building gave its rooms and suites, each on its own
   *  level ("Suite 201", "Parkade P1"), at the room's middle in print px.
   *  Kept apart from parsedRooms, which is one floor's rooms read off the print. */
  planRooms?: Array<{ name: string; level: number; cx: number; cy: number }>
  /** What goes between a wood wall's sill plate and the concrete it stands on
   *  (services/sillSeal). Left out, a sill gasket. */
  sillSeal?: 'gasket' | 'poly' | 'none'
  /** How a described mid-rise holds its shear walls down: an end post at each
   *  end of every outside, corridor and party wall, round a tie-down rod or a
   *  holdown (services/shearWallEnds). Left out, none are put in. */
  shearTies?: 'rods' | 'holdowns' | 'none'
  /** A described house: its outside walls are the shear walls, each end a 2-ply
   *  post with a holdown (services/shearWallEnds, kind 'house'). */
  shearWallsHouse?: boolean
  /** Door/window openings detected as gaps between co-linear wall segments */
  parsedOpenings: ParsedOpening[]
  /** Text entities detected from the source document */
  parsedText: ParsedTextEntity[]
  /** Symbol detections mapped against the canonical symbol glossary */
  parsedSymbols: ParsedSymbol[]
  /** Inferred annotation candidates detected on the sheet */
  parsedAnnotationCandidates: ParsedAnnotationCandidate[]
  /** Breakdown of every candidate line by class — surfaces what was filtered out. */
  lineClassificationStats?: _LineClassificationStats
  /** 0–100 processing progress */
  parseProgress: number
  /** Floor level inferred from sheet numbering (0 = ground) */
  floorNumber: number | null
  status: DrawingStatus
  errorMessage?: string
  /** Scale factor: real-world mm per pixel on the rasterized image */
  scaleMmPerPx: number | null
  /** Parsed scale notation from title block, e.g. "1:100" */
  scaleNotation: string | null
  /** How the scale value was determined */
  scaleConfidence: ScaleConfidence | null
  uploadedAt: number
}

// ─── Layers ────────────────────────────────────────────────────────────────────

export type LayerId =
  | 'structure'
  | 'walls'
  | 'floors'
  | 'ceiling'
  | 'doors-windows'
  | 'framing'
  | 'electrical'
  | 'plumbing'
  | 'mechanical'
  | 'furniture'
  | 'annotations'

export interface Layer {
  id: LayerId
  label: string
  color: string
  visible: boolean
  opacity: number
  /** Which drawing types feed this layer */
  sourceTypes: DrawingType[]
  icon: string
}

// ─── 3D Model ──────────────────────────────────────────────────────────────────

export type ModelStatus = 'idle' | 'building' | 'ready' | 'error'

export interface FloorLevel {
  id: string
  label: string
  /** Elevation in metres above ground floor */
  elevation: number
  height: number
  drawingIds: string[]
}

export interface Model3D {
  status: ModelStatus
  floorLevels: FloorLevel[]
  boundingBox: { width: number; depth: number; height: number } | null
  /** Metres per model unit */
  scale: number
  generatedAt: number | null
}

// ─── App State ─────────────────────────────────────────────────────────────────

export type AppView = 'upload' | 'drawings' | 'model' | 'tools'

export interface ScaleCalibration {
  /** px distance measured on canvas */
  pixelDistance: number
  /** real-world distance entered by user (mm) */
  realDistance: number
}

// ─── Measurements ──────────────────────────────────────────────────────────────

export interface Measurement {
  id: string
  label: string | null
  /** World-space coordinates [x,y,z] */
  pointA: [number, number, number]
  pointB: [number, number, number]
  /** Distance in metres */
  distanceM: number
  /** Unix timestamp (ms) when this measurement was created */
  createdAt: number
}

// ─── Smart Processing / Seed-Guided Detection ────────────────────────────────

export interface WallLayer {
  name: string
  thicknessMm: number
  material: string
}

export interface WallType {
  id: string
  name: string
  thicknessMm: number
  layers: WallLayer[]
  loadBearing: boolean
  usage: 'interior' | 'exterior' | 'partition'
  markupTag: string
  color: string
}

export interface UserTrace {
  points: [number, number][]
  timestamp: number
}

export interface SeedWall {
  x1: number
  y1: number
  x2: number
  y2: number
  thicknessPx: number
  confidence: number
}

export interface DetectedWallType {
  wallId: string
  wallType: WallType
  confidence: number
  fromSeed: boolean
}

// ─── Annotations ──────────────────────────────────────────────────────────────

export interface Annotation {
  id: string
  /** World-space anchor [x, y, z] */
  position: [number, number, number]
  /** Display text */
  text: string
  /** Emoji icon */
  icon: string
  /** Hex colour string e.g. "#f87171" */
  color: string
  createdAt: number
}

// ─── Unified 2D→3D Wizard Context ─────────────────────────────────────────────

export type WizardGroupId = 'group1' | 'group2' | 'group3'

export interface WorkspaceWizardInputs {
  set1BuildingBasics: string
  set1Clarifications: string
  set2StructuralDetails: string
  set2Clarifications: string
  set3FinishingDetails: string
  set3Clarifications: string
  completedGroup: WizardGroupId
  completedAt: number
}

export interface FloorplanOverlayState {
  drawingId: string | null
  visible: boolean
  locked: boolean
  snapToGrid: boolean
  calibrationMode: boolean
  traceModeActive: boolean
  /** True only while a gesture must own the pointer (dragging an overlay handle
      or freehand-drawing) — disables OrbitControls. Otherwise the camera is
      free to orbit/pan even mid-trace/calibration. */
  orbitLocked: boolean
  guidedStep: number
  position: [number, number]
  scale: [number, number]
  rotationDeg: number
  opacity: number
  /** Keep the print IMAGE pinned at ground even when tracing an upper storey,
   *  so an unrelated upper floor isn't confused with the ground-floor plan
   *  floating up at it. Tracing still happens on the lifted plane. */
  printAtGround: boolean
}
