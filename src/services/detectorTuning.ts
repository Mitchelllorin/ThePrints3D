/**
 * detectorTuning — the wall reader gets better at THIS user's prints, every print.
 *
 * WHY THIS EXISTS
 * ---------------
 * The detector-bias lesson in `correctionLedger` has always said "I'll be
 * stricter next sheet" or "I'll look harder next sheet", and nothing ever was.
 * `applyTopLesson` returns null for it, the calibration sliders in the store are
 * not wired to detection, and the next print was read with exactly the same
 * thresholds as the first. The app promised to learn and then didn't.
 *
 * This keeps that promise. Every wall a user deletes says "you read too much";
 * every wall they trace in says "you missed one". Pooled across every print on
 * the phone, those two counts set how strict the wall reader is on the NEXT
 * print — the model's confidence cut-off and the shortest line it will call a
 * wall. One print nudges it. Ten prints that all say the same thing move it.
 *
 * WHAT THIS IS NOT
 * ----------------
 * It is not retraining. The wall model's weights do not change on the phone;
 * that happens in `ops/train` from corrected prints, and ships in an update.
 * This is the part that can change between one print and the next, today, with
 * nothing leaving the device.
 *
 * BOUNDED ON PURPOSE
 * ------------------
 * A user who deletes forty walls on one bad scan should not leave the reader
 * blind for every print after it. So: each print's say is capped, a prior pulls
 * the answer back toward the shipped defaults until several prints agree, and
 * the result can only move the thresholds inside a narrow band.
 *
 * Pure apart from the small cache at the bottom, which the detector reads.
 */

/** What one print has taught: how much we read, and what the user changed. */
export interface SheetEvidence {
  /** Walls the detector produced on this print. */
  detected: number
  /** Walls the user traced in that we missed. */
  added: number
  /** Walls we produced that the user deleted. */
  removed: number
}

export interface DetectorTuning {
  /**
   * -1..1. Positive: we have been inventing walls, read stricter. Negative: we
   * have been missing walls, read looser. Zero is the shipped behaviour.
   */
  strictness: number
  /** Cut-off on the wall model's per-pixel probability. Shipped: 0.5. */
  aiThreshold: number
  /** Multiplier on every "shortest line that counts as a wall". Shipped: 1. */
  lengthScale: number
  /** Prints that contributed — the honest size of what was learned. */
  prints: number
  /** Corrections behind it, added + removed. */
  corrections: number
}

export const SHIPPED_TUNING: DetectorTuning = {
  strictness: 0,
  aiThreshold: 0.5,
  lengthScale: 1,
  prints: 0,
  corrections: 0,
}

/**
 * How many prints' worth of "no change" the answer starts from. With two, one
 * corrected print moves the reader a third of the way its evidence points; four
 * prints that agree move it two thirds. Enough to feel it learn, not enough for
 * one bad scan to decide everything.
 */
export const PRIOR_PRINTS = 2

/** Corrections at which one print's vote counts in full. */
export const FULL_VOTE_AT = 5

/** How far the model's cut-off may move either way from 0.5. */
export const MAX_THRESHOLD_SHIFT = 0.1

/** How far the shortest-wall length may stretch (stricter) or shrink (looser). */
export const MAX_LENGTH_STRETCH = 0.25
export const MAX_LENGTH_SHRINK = 0.2

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * One print's vote, -1..1, and how much it counts, 0..1.
 *
 * The vote is deletions minus additions over the size of the job, so ten
 * deletions on a 200-wall commercial sheet say less than ten on a 12-wall shed.
 */
export function sheetVote(e: SheetEvidence): { vote: number; weight: number } {
  const added = Math.max(0, e.added | 0)
  const removed = Math.max(0, e.removed | 0)
  const touched = added + removed
  if (touched === 0) return { vote: 0, weight: 0 }
  const size = Math.max(Math.max(0, e.detected | 0), touched, 1)
  return {
    vote: clamp((removed - added) / size, -1, 1),
    weight: Math.min(1, touched / FULL_VOTE_AT),
  }
}

/** Pool every print's vote into the thresholds the next print is read with. */
export function deriveTuning(sheets: readonly SheetEvidence[]): DetectorTuning {
  let sum = 0
  let weight = 0
  let prints = 0
  let corrections = 0
  for (const s of sheets) {
    const { vote, weight: w } = sheetVote(s)
    if (w === 0) continue
    sum += vote * w
    weight += w
    prints += 1
    corrections += Math.max(0, s.added | 0) + Math.max(0, s.removed | 0)
  }
  if (prints === 0) return { ...SHIPPED_TUNING }

  // A single-print vote of ±1 means "everything we read was wrong one way",
  // which in practice is a ratio of about a half. Scale so a consistent half
  // reaches the edge of the band rather than a quarter of it.
  const strictness = clamp((sum * 2) / (weight + PRIOR_PRINTS), -1, 1)
  return {
    strictness,
    aiThreshold: 0.5 + MAX_THRESHOLD_SHIFT * strictness,
    lengthScale: 1 + (strictness >= 0 ? MAX_LENGTH_STRETCH : MAX_LENGTH_SHRINK) * strictness,
    prints,
    corrections,
  }
}

/**
 * Group raw corrections into per-print evidence.
 *
 * `detectedBySheet` is the detector's wall count for each print, from the
 * corpus reading. A correction whose print has no reading still counts, sized
 * by its own corrections.
 */
export function evidenceFromCorrections(
  corrections: readonly { sheetId: string; kind: string }[],
  detectedBySheet: ReadonlyMap<string, number>,
): SheetEvidence[] {
  const by = new Map<string, SheetEvidence>()
  for (const c of corrections) {
    if (c.kind !== 'wall-added' && c.kind !== 'wall-removed') continue
    const e = by.get(c.sheetId) ?? {
      detected: detectedBySheet.get(c.sheetId) ?? 0,
      added: 0,
      removed: 0,
    }
    if (c.kind === 'wall-added') e.added += 1
    else e.removed += 1
    by.set(c.sheetId, e)
  }
  return [...by.values()]
}

/** One plain sentence for the panel that shows what the phone keeps. */
export function describeTuning(t: DetectorTuning): string {
  if (t.prints === 0) return 'Nothing yet. Fix walls on a print and the next one reads better.'
  const pct = Math.round(Math.abs(t.strictness) * 100)
  const from = `${t.corrections} wall fix${t.corrections === 1 ? '' : 'es'} on ${t.prints} print${t.prints === 1 ? '' : 's'}`
  if (pct < 5) return `Learned from ${from}. Reading walls as shipped.`
  return t.strictness > 0
    ? `Learned from ${from}. Reading walls ${pct}% stricter, so fewer false walls.`
    : `Learned from ${from}. Reading walls ${pct}% looser, so fewer missed walls.`
}

// ─── the tuning in force ─────────────────────────────────────────────────────

const STORAGE_KEY = 'tp3d.detectorTuning.v1'
let current: DetectorTuning | null = null

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

/** The tuning the next print will be read with. Shipped defaults until taught. */
export function getDetectorTuning(): DetectorTuning {
  if (current) return current
  try {
    const raw = storage()?.getItem(STORAGE_KEY)
    if (raw) {
      const t = JSON.parse(raw) as Partial<DetectorTuning>
      if (typeof t.strictness === 'number' && Number.isFinite(t.strictness)) {
        // Re-derive the thresholds from strictness rather than trusting stored
        // numbers, so a change to the band in an update applies to old phones.
        const s = clamp(t.strictness, -1, 1)
        current = {
          strictness: s,
          aiThreshold: 0.5 + MAX_THRESHOLD_SHIFT * s,
          lengthScale: 1 + (s >= 0 ? MAX_LENGTH_STRETCH : MAX_LENGTH_SHRINK) * s,
          prints: Math.max(0, t.prints ?? 0),
          corrections: Math.max(0, t.corrections ?? 0),
        }
        return current
      }
    }
  } catch {
    /* a bad stored value is the same as none */
  }
  current = { ...SHIPPED_TUNING }
  return current
}

export function setDetectorTuning(t: DetectorTuning): void {
  current = t
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(t))
  } catch {
    /* storage is a courtesy */
  }
}

/** Back to the shipped reader — called when the user forgets everything. */
export function resetDetectorTuning(): void {
  current = { ...SHIPPED_TUNING }
  try {
    storage()?.removeItem(STORAGE_KEY)
  } catch {
    /* nothing to undo */
  }
}

/** Scale a pixel length by the tuning, never below a floor the detector needs. */
export function tunedLength(px: number, t: DetectorTuning = getDetectorTuning()): number {
  return Math.max(4, Math.round(px * t.lengthScale))
}
