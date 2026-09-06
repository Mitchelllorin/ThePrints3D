/**
 * WHERE IS THE BUILDING ON THIS PAGE?
 *
 * The engine has never asked. It runs detection across the whole sheet — title
 * block, general notes, the door schedule, the stair section, and the three
 * other drawings on sheet 3 of 7 — and then spends the rest of the pipeline
 * filtering out ink it should never have looked at.
 *
 * That is not a guess. Measured across the corpus, `noiseRatio` runs 0.766 to
 * 0.856: roughly FOUR FIFTHS of the ink on a real permit sheet is not the
 * building. Several separate-looking failures are that one fact:
 *
 *   - portland derives 57 rooms and rejects 46 of them. Paragraphs of body
 *     text enclose white space, so a flood fill calls them rooms.
 *   - the studio sheet's largest "room" covers 86.9% of the page.
 *   - roughly half the final walls are inferred from rooms rather than read
 *     from ink, because the ink that WAS read is mostly not walls.
 *
 * So: find the drawing before reading it.
 *
 * The signal is stroke length, not ink density. A wall is a long straight run
 * of dark pixels. Body text is the same darkness — often darker — but made of
 * strokes a few pixels long. Density alone would pick the general notes, which
 * are the densest ink on the sheet; density of LONG RUNS picks the plan.
 */

/** A rectangle in the source image's own pixel coordinates. */
export interface PlanRegion {
  x1: number
  y1: number
  x2: number
  y2: number
  /** Share of the sheet's long-run ink that fell inside this rectangle. */
  inkShare: number
  /** Share of the sheet's area this rectangle covers. */
  areaShare: number
}

/**
 * Why the step did or did not commit.
 *
 * A guard that silently returns null is untunable — the first run of this on
 * the real corpus masked NOTHING on all six prints, and the log said only
 * `masked: false`, which does not tell you which threshold to move. The reason
 * is part of the answer.
 */
export type PlanRegionReason =
  | 'ok'
  | 'image-too-small'
  | 'no-structural-ink'
  | 'ink-not-dominant'
  | 'rival-plan'
  | 'region-too-small'
  | 'region-too-thin'
  | 'covers-page'

export interface PlanRegionResult {
  region: PlanRegion | null
  reason: PlanRegionReason
  /** Share of structural ink held by the best block, whether or not it won. */
  inkShare: number
  /** Share of the page that block covers, whether or not it won. */
  areaShare: number
}

/** Analysed at a quarter scale: this is looking for walls, not for detail. */
const DOWNSAMPLE = 4

/** Dark enough to be ink. Deliberately generous — a faint scan is still ink. */
const INK_THRESHOLD = 160

/**
 * How long a run of ink has to be before it counts as structure rather than
 * lettering, as a fraction of the image's short side.
 *
 * Relative, never an absolute pixel count: a threshold that separates a wall
 * from a word on a 3888px sheet is longer than an entire wall on a 732px
 * screenshot, and a fixed number silently turns one of the two into noise.
 */
const MIN_RUN_FRACTION = 0.05
const MIN_RUN_FLOOR = 6

/**
 * WHAT A BORDER IS, EXACTLY.
 *
 * The sheet border is a single stroke down the full height and across the full
 * width of the page. It is the longest run on the drawing, so a length-based
 * signal scores it highest of all — and because it touches everything, an
 * 8-connected search welds the plan, the notes and the schedules into one blob
 * covering the page. Measured on bungalow-ukiah-adu with no border handling at
 * all: one region, inkShare 0.958, areaShare 1.0, declined as `covers-page`.
 *
 * The first attempt at this said "too long to be a wall" and filtered any long
 * run anywhere. That is true of a border and FALSE of the exterior wall of a
 * plan cropped to its own edges, so it ate the building: the 71sqm screenshot
 * lost 43% of its walls (51 → 29) and flipped from correctly declining to
 * wrongly masking.
 *
 * So a border is defined as what it actually is — a run that spans nearly the
 * WHOLE page AND lies along one of its EDGES. Both conditions. An exterior wall
 * can satisfy either one on its own; page furniture satisfies both.
 */
const BORDER_RUN_FRACTION = 0.9
const BORDER_EDGE_MARGIN = 0.06

/** Cells across the short side of the image. Coarse on purpose. */
const GRID = 24

/**
 * A region has to hold this much of the sheet's structural ink before it is
 * allowed to speak for the drawing.
 *
 * The rule is a RATIO, not a taste: the winner must hold more structural ink
 * than everything else on the sheet put together, with room to spare.
 *
 * Above one half is the part that matters, and it is not arbitrary. Two
 * equally-sized plans on one sheet — a first floor beside a second floor, which
 * is how permit sets are actually drawn — split the structural ink about 50/50,
 * so any bar at or below half lets one win and silently discards the other.
 *
 * WHAT THIS BAR IS FOR. The region is used to decide which extracted regions
 * are rooms and which are paragraphs of notes, and getting that wrong drops a
 * room. It is NOT used to erase pixels before detection: that was measured
 * costing 35% of portland's walls and 43% of the 71sqm screenshot's, because
 * anything a mask gets wrong is building deleted before the detector sees it.
 *
 * Those are different stakes and would want different bars. Masking would need
 * to be near-certain that what it removes contains no structure at all —
 * something like 0.9, since inkShare 0.659 means throwing away a third of the
 * drawing. Sorting rooms only has to beat an even split. If masking is ever
 * switched on, it needs its own, much stricter threshold; do not reuse this.
 */
const MIN_INK_SHARE = 0.5

/**
 * AND NO COMPARABLE RIVAL.
 *
 * A share alone cannot tell "one plan beside its equal" from "one plan beside
 * scattered notes" — measured, two equal synthetic plans split 0.552 / 0.448,
 * which is a hair off an even split and sits right on top of any threshold
 * tuned to admit a real sheet. Tuning between those two numbers would be
 * fitting the constant to the corpus, not stating a rule.
 *
 * The rule that actually separates them is whether a RIVAL exists. Two floor
 * plans on a sheet are near equals; a plan and its notes are not. So the
 * winner must also be at least twice its nearest competitor, which a 50/50
 * sheet can never be no matter how the ink rounds.
 */
const MIN_RIVAL_RATIO = 2

/**
 * Below this share of the page, a "plan" is more likely a title block or a
 * detail callout that happens to be made of long lines.
 */
const MIN_AREA_SHARE = 0.02

/**
 * Above this, there is nothing worth masking — the drawing already fills the
 * page, and cropping would only risk shaving a wall off the edge.
 */
const MAX_AREA_SHARE = 0.85

/**
 * A FLOOR PLAN IS NOT A STRIP.
 *
 * When a plan is cropped so tightly that its exterior walls sit along the page
 * edge, those walls match the border definition and are filtered out — leaving
 * only the interior partitions, whose bounding box can be a tall thin sliver.
 * Measured on a synthetic full-bleed plan: an 18 x 400 region holding 100% of
 * the surviving ink, which every other guard was happy to accept.
 *
 * Footprints are blocky. A long narrow one is real — a corridor building, a row
 * house — but 1:6 is already generous, and past it the box is far more likely
 * to be a column of notes or the remains of a filtered boundary than a plan.
 */
const MAX_ASPECT = 6

/** Padding added around the found region, as a share of its own size. */
const PAD = 0.04

/**
 * Locate the floor plan on a drawing sheet.
 *
 * @returns The plan's bounding box, or `null` when the sheet should be left
 *          alone — either nothing plan-like stood out, or the drawing already
 *          covers the page. Returning `null` is a normal outcome, not an error.
 */
export function findPlanRegion(image: ImageData): PlanRegionResult {
  const { data, width, height } = image
  const decline = (reason: PlanRegionReason, inkShare = 0, areaShare = 0): PlanRegionResult =>
    ({ region: null, reason, inkShare, areaShare })
  if (width < 16 || height < 16) return decline('image-too-small')

  const dw = Math.ceil(width / DOWNSAMPLE)
  const dh = Math.ceil(height / DOWNSAMPLE)

  // ── Ink mask at quarter scale ─────────────────────────────────────────────
  const ink = new Uint8Array(dw * dh)
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(x * DOWNSAMPLE, width - 1)
      const sy = Math.min(y * DOWNSAMPLE, height - 1)
      const i = (sy * width + sx) * 4
      const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      ink[y * dw + x] = gray < INK_THRESHOLD ? 1 : 0
    }
  }

  /**
   * Keep only ink that belongs to a long straight run.
   *
   * Two passes, horizontal and vertical, each marking every pixel of any run at
   * least `minRun` long. A pixel in either pass survives — walls run both ways,
   * and a corner belongs to both.
   */
  const minRun = Math.max(MIN_RUN_FLOOR, Math.round(Math.min(dw, dh) * MIN_RUN_FRACTION))
  const structural = new Uint8Array(dw * dh)

  const marginX = dw * BORDER_EDGE_MARGIN
  const marginY = dh * BORDER_EDGE_MARGIN

  /**
   * @param across  How far the run reaches along its own axis.
   * @param span    The page's length on that axis.
   * @param offset  Where the run sits on the OTHER axis — its distance from the
   *                top for a horizontal run, from the left for a vertical one.
   * @param depth   The page's length on that other axis.
   */
  const isBorder = (across: number, span: number, offset: number, depth: number, margin: number) =>
    across >= span * BORDER_RUN_FRACTION && (offset <= margin || offset >= depth - margin)

  const markRun = (start: number, end: number, step: number, border: boolean) => {
    if (border) return
    if ((end - start) / step < minRun) return
    for (let i = start; i < end; i += step) structural[i] = 1
  }

  for (let y = 0; y < dh; y++) {
    let run = -1
    for (let x = 0; x <= dw; x++) {
      const on = x < dw && ink[y * dw + x] === 1
      if (on && run < 0) run = x
      else if (!on && run >= 0) {
        markRun(y * dw + run, y * dw + x, 1, isBorder(x - run, dw, y, dh, marginY))
        run = -1
      }
    }
  }
  for (let x = 0; x < dw; x++) {
    let run = -1
    for (let y = 0; y <= dh; y++) {
      const on = y < dh && ink[y * dw + x] === 1
      if (on && run < 0) run = y
      else if (!on && run >= 0) {
        markRun(run * dw + x, y * dw + x, dw, isBorder(y - run, dh, x, dw, marginX))
        run = -1
      }
    }
  }

  // ── Score a coarse grid by how much structural ink each cell holds ─────────
  const cell = Math.max(1, Math.floor(Math.min(dw, dh) / GRID))
  const gw = Math.ceil(dw / cell)
  const gh = Math.ceil(dh / cell)
  const cellInk = new Int32Array(gw * gh)
  let totalStructural = 0
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      if (!structural[y * dw + x]) continue
      totalStructural++
      cellInk[Math.floor(y / cell) * gw + Math.floor(x / cell)]++
    }
  }
  if (totalStructural === 0) return decline('no-structural-ink')

  /**
   * A cell counts as part of a drawing when it carries a real share of the
   * structural ink. The threshold is relative to this sheet's own busiest cell,
   * so a faint scan and a heavy blackline are judged the same way.
   */
  let busiest = 0
  for (const v of cellInk) if (v > busiest) busiest = v
  const cellFloor = Math.max(1, busiest * 0.08)
  const isPlan = new Uint8Array(gw * gh)
  for (let i = 0; i < cellInk.length; i++) isPlan[i] = cellInk[i] >= cellFloor ? 1 : 0

  // ── Largest connected block of plan cells ─────────────────────────────────
  const seen = new Uint8Array(gw * gh)
  let best: { ink: number; x1: number; y1: number; x2: number; y2: number } | null = null
  /** The largest block that is NOT the winner — is there a rival plan here? */
  let runnerUp = 0
  for (let start = 0; start < isPlan.length; start++) {
    if (!isPlan[start] || seen[start]) continue
    const queue = [start]
    seen[start] = 1
    let head = 0
    let inkSum = 0
    let x1 = gw, y1 = gh, x2 = -1, y2 = -1
    while (head < queue.length) {
      const cur = queue[head++]
      const cx = cur % gw
      const cy = (cur - cx) / gw
      inkSum += cellInk[cur]
      if (cx < x1) x1 = cx
      if (cx > x2) x2 = cx
      if (cy < y1) y1 = cy
      if (cy > y2) y2 = cy
      // 8-connected: a plan's rooms meet at corners as well as edges, and
      // 4-connectivity splits an L-shaped footprint into two regions.
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx
          const ny = cy + dy
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue
          const n = ny * gw + nx
          if (isPlan[n] && !seen[n]) { seen[n] = 1; queue.push(n) }
        }
      }
    }
    if (!best || inkSum > best.ink) {
      runnerUp = best ? best.ink : runnerUp
      best = { ink: inkSum, x1, y1, x2, y2 }
    } else if (inkSum > runnerUp) {
      runnerUp = inkSum
    }
  }
  if (!best) return decline('no-structural-ink')

  const inkShare = best.ink / totalStructural
  const rivalRatio = runnerUp > 0 ? best.ink / runnerUp : Infinity

  // Back to source pixels, with a little padding so a wall on the boundary
  // keeps its thickness.
  const toX = (g: number) => g * cell * DOWNSAMPLE
  const toY = (g: number) => g * cell * DOWNSAMPLE
  let rx1 = toX(best.x1)
  let ry1 = toY(best.y1)
  let rx2 = Math.min(width, toX(best.x2 + 1))
  let ry2 = Math.min(height, toY(best.y2 + 1))
  const padX = (rx2 - rx1) * PAD
  const padY = (ry2 - ry1) * PAD
  rx1 = Math.max(0, Math.floor(rx1 - padX))
  ry1 = Math.max(0, Math.floor(ry1 - padY))
  rx2 = Math.min(width, Math.ceil(rx2 + padX))
  ry2 = Math.min(height, Math.ceil(ry2 + padY))

  const areaShare = ((rx2 - rx1) * (ry2 - ry1)) / (width * height)

  /**
   * REFUSE RATHER THAN GUESS.
   *
   * A step that cannot help is not allowed to do harm. If the winning block
   * does not hold most of the structural ink, the sheet's drawings are spread
   * out and picking one would throw away the others. If it is tiny, we found a
   * title block. If it already fills the page, there is nothing to remove.
   */
  if (inkShare < MIN_INK_SHARE) return decline('ink-not-dominant', inkShare, areaShare)
  if (rivalRatio < MIN_RIVAL_RATIO) return decline('rival-plan', inkShare, areaShare)
  if (areaShare < MIN_AREA_SHARE) return decline('region-too-small', inkShare, areaShare)
  const w = rx2 - rx1
  const h = ry2 - ry1
  if (w <= 0 || h <= 0) return decline('region-too-small', inkShare, areaShare)
  if (Math.max(w / h, h / w) > MAX_ASPECT) return decline('region-too-thin', inkShare, areaShare)
  if (areaShare > MAX_AREA_SHARE) return decline('covers-page', inkShare, areaShare)

  return {
    region: { x1: rx1, y1: ry1, x2: rx2, y2: ry2, inkShare, areaShare },
    reason: 'ok',
    inkShare,
    areaShare,
  }
}

/**
 * Blank everything outside the region to white.
 *
 * MASK, NOT CROP. Every coordinate downstream — walls, rooms, openings, the
 * print overlay the user sees behind the model — lives in this image's pixel
 * space. Returning a smaller image would shift all of it by the crop origin,
 * and a silent constant offset in wall positions is a bug this project has
 * paid for before. Same dimensions in, same dimensions out, nothing to remap.
 *
 * The speed that a real crop would buy is worth having, but it is a separate
 * change with its own coordinate mapping to verify.
 */
export function maskToPlanRegion(image: ImageData, region: PlanRegion): ImageData {
  const { data, width, height } = image
  const out = new Uint8ClampedArray(data.length)
  out.set(data)
  for (let y = 0; y < height; y++) {
    const inRows = y >= region.y1 && y < region.y2
    for (let x = 0; x < width; x++) {
      if (inRows && x >= region.x1 && x < region.x2) continue
      const i = (y * width + x) * 4
      out[i] = 255
      out[i + 1] = 255
      out[i + 2] = 255
      out[i + 3] = 255
    }
  }
  /**
   * `ImageData` is a browser constructor and does not exist under the test
   * runner, so build one only where one can be built. The shape is identical
   * either way, and every consumer here reads `data`/`width`/`height`.
   */
  if (typeof ImageData !== 'undefined') return new ImageData(out, width, height)
  return { data: out, width, height, colorSpace: 'srgb' } as ImageData
}
