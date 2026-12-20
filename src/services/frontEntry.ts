/**
 * THE FRONT ENTRY, PART BY PART.
 *
 * What a described house puts outside its front door (housePlan's entry) and
 * what the Front Entry in the tray draws: a cast landing level with the
 * finished floor, steps down to grade, and on a porch a shed roof on posts.
 * Every size here is one the BC Building Code (Part 9) or a span table gives,
 * so the model is a porch a framer would recognise, not a box with a lid.
 *
 *   Landing   level with the floor it serves where there are steps below it
 *             (BCAB #1452 on 9.8.6.2), at least as long as the lesser of the
 *             stair width or 1100 mm (9.8.6.3).
 *   Steps     risers 125 to 200 mm, treads 255 to 355 mm (9.8.4, private
 *             stairs). Grade here is where the app draws its grid, 340 mm
 *             below the finished floor: two 170 mm risers and one 280 mm tread.
 *             Three risers or fewer serving one dwelling need no handrail
 *             (9.8.7.1) and a drop under 600 mm needs no guard (9.8.8.1).
 *   Posts     6x6 (140 x 140), the smallest square wood column 9.17.4.1 allows.
 *   Beam      two-ply 2x10. Table A-15 (SPF, roof only) spans a 2-2x10 lintel
 *             2.88 m at 1.0 kPa snow and 2.20 m at 2.0 kPa, for a lintel
 *             carrying a house's roof; a porch beam carries a strip of porch
 *             roof half its depth wide. Check it for the site's snow load.
 *   Headroom  beam underside 2134 mm (7'), over the 2050 mm 9.8.6.4 wants.
 *   Roof      2x6 rafters at 16" on a ledger on the house wall, 4/12: the
 *             least slope asphalt shingles take in the normal application
 *             (Table 9.26.3.1).
 *
 * Local space as ObjectModels draws it: x along the house wall, z out from it
 * (+z is the street side, the house face at z = -d/2), y up from the finished
 * floor at y = 0.
 *
 * Pure: no React, no three.
 */

/** Where the app draws grade: its grid sits this far below the finished floor (ModelViewer). */
export const ENTRY_GRADE_DROP_M = 0.34
export const ENTRY_MAX_RISER_M = 0.2
export const ENTRY_TREAD_M = 0.28
export const ENTRY_STEP_W_M = 1.2192
export const PORCH_POST_M = 0.14
export const PORCH_BEAM = { w: 0.076, d: 0.235 }
export const PORCH_BEAM_UNDERSIDE_M = 2.134
export const PORCH_RAFTER = { w: 0.038, d: 0.14, spacing: 0.4064 }
export const PORCH_PITCH = 4 / 12
const POST_INSET = 0.1
const OVERHANG = 0.3

export type EntryPartKind = 'landing' | 'step' | 'post' | 'beam' | 'ledger' | 'rafter' | 'roof'

export interface EntryPart {
  kind: EntryPartKind
  /** Box size, x y z, metres. */
  size: [number, number, number]
  /** Box centre. */
  pos: [number, number, number]
  /** Turned about x (a sloped rafter or the roof deck), radians. */
  rotX?: number
}

export interface EntrySteps {
  risers: number
  riserM: number
  treads: number
  landingM: number
}

/** The steps from the landing to grade for an entry `d` deep. */
export function entrySteps(d: number, drop = ENTRY_GRADE_DROP_M): EntrySteps {
  const risers = Math.max(1, Math.ceil(drop / ENTRY_MAX_RISER_M - 1e-9))
  const treads = risers - 1
  return { risers, riserM: drop / risers, treads, landingM: Math.max(0.3, d - treads * ENTRY_TREAD_M) }
}

/** Every part of a porch (`roofed`) or a stoop `w` wide and `d` deep. */
export function frontEntryParts(w: number, d: number, roofed: boolean, drop = ENTRY_GRADE_DROP_M): EntryPart[] {
  const parts: EntryPart[] = []
  const st = entrySteps(d, drop)
  const z0 = -d / 2
  // The landing, cast down to grade.
  parts.push({ kind: 'landing', size: [w, drop, st.landingM], pos: [0, -drop / 2, z0 + st.landingM / 2] })
  // The steps, centred on the landing's outer edge: a stoop's run its full width.
  const stepW = roofed ? Math.min(ENTRY_STEP_W_M, w) : w
  for (let i = 1; i <= st.treads; i++) {
    const top = -i * st.riserM
    const hgt = drop - i * st.riserM
    parts.push({ kind: 'step', size: [stepW, hgt, ENTRY_TREAD_M], pos: [0, top - hgt / 2, z0 + st.landingM + (i - 0.5) * ENTRY_TREAD_M] })
  }
  if (!roofed) return parts

  // Posts at the landing's outer corners, the beam across them.
  const postZ = z0 + st.landingM - POST_INSET - PORCH_POST_M / 2
  const postX = w / 2 - POST_INSET - PORCH_POST_M / 2
  for (const sx of [-1, 1]) {
    parts.push({ kind: 'post', size: [PORCH_POST_M, PORCH_BEAM_UNDERSIDE_M, PORCH_POST_M], pos: [sx * postX, PORCH_BEAM_UNDERSIDE_M / 2, postZ] })
  }
  const beamTop = PORCH_BEAM_UNDERSIDE_M + PORCH_BEAM.d
  parts.push({ kind: 'beam', size: [w, PORCH_BEAM.d, PORCH_BEAM.w], pos: [0, PORCH_BEAM_UNDERSIDE_M + PORCH_BEAM.d / 2, postZ] })
  // The ledger on the house wall, where the rafters bear at the high end.
  const run = postZ - z0
  const seat = beamTop + run * PORCH_PITCH
  parts.push({ kind: 'ledger', size: [w, PORCH_BEAM.d, 0.038], pos: [0, seat - PORCH_BEAM.d / 2, z0 + 0.019] })
  // Rafters from the ledger down over the beam and out past it.
  const slope = Math.atan(PORCH_PITCH)
  const horiz = run + OVERHANG
  const len = horiz / Math.cos(slope)
  // A point on the rafter's underside line, halfway along it.
  const midZ = z0 + horiz / 2
  const midUnder = seat - (horiz / 2) * PORCH_PITCH
  const up = { y: Math.cos(slope), z: Math.sin(slope) }
  const n = Math.max(2, Math.floor((w - PORCH_RAFTER.w) / PORCH_RAFTER.spacing) + 1)
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + PORCH_RAFTER.w / 2 + (i * (w - PORCH_RAFTER.w)) / (n - 1)
    parts.push({
      kind: 'rafter', size: [PORCH_RAFTER.w, PORCH_RAFTER.d, len],
      pos: [x, midUnder + up.y * PORCH_RAFTER.d / 2, midZ + up.z * PORCH_RAFTER.d / 2], rotX: slope,
    })
  }
  // Sheathing and shingles over the rafters, a little past the ends.
  const deck = 0.03
  const off = PORCH_RAFTER.d + deck / 2
  parts.push({
    kind: 'roof', size: [w + 0.15, deck, len + 0.05],
    pos: [0, midUnder + up.y * off, midZ + up.z * off], rotX: slope,
  })
  return parts
}
