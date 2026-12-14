/**
 * contribute — a user who CHOOSES to can send their fixed prints to teach the app.
 *
 * WHY
 * ---
 * On one phone the app can only learn so much: `detectorTuning` turns a couple
 * of knobs from that user's fixes. The wall model itself only gets smarter when
 * it is retrained on real prints with real corrections, and one phone's worth is
 * not enough. Prints from many users, each paired with the walls a tradesperson
 * ended up with, are.
 *
 * SWITCHED OFF TWICE
 * ------------------
 * The store listing and the privacy policy say drawings never leave the device.
 * So nothing here runs unless BOTH:
 *   1. the build names a place to send to (`VITE_TEACH_URL`), which only happens
 *      once the listing and policy have been changed to say so, and
 *   2. the user has turned sharing on themselves. Off by default, off again in
 *      one tap, and "Forget everything" turns it off too.
 *
 * WHAT GOES, AND WHAT NEVER DOES
 * ------------------------------
 * Goes: the picture of the print at reading size, what the app read off it
 *   (walls, openings), the walls the user ended up with, and the fixes.
 * Never: the file name, the original file, any text read off the sheet (room
 *   names can be a client's name), room labels, or anything about the user.
 *   The device id is a random string made for this alone.
 *
 * Only prints the user actually fixed are sent: an untouched print's walls are
 * the app's own guess and would teach the model nothing.
 */
import { truthIsUseful, type CorpusSheet, type CorpusCorrection } from './corpus'

const TEACH_URL = ((import.meta.env?.VITE_TEACH_URL as string | undefined) ?? '').trim()

const CONSENT_KEY = 'tp3d.shareToTeach.v1'
const SENT_KEY = 'tp3d.shareToTeach.sent.v1'
const DEVICE_KEY = 'tp3d.shareToTeach.device.v1'

/** Biggest payload the app will try to send, so a huge sheet never stalls a job. */
export const MAX_PAYLOAD_BYTES = 6 * 1024 * 1024

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

/** Is there anywhere to send to at all in this build? */
export function sharingAvailable(url: string = TEACH_URL): boolean {
  return /^https:\/\//.test(url)
}

export function sharingConsent(): boolean {
  return storage()?.getItem(CONSENT_KEY) === 'yes'
}

export function setSharingConsent(on: boolean): void {
  const s = storage()
  if (!s) return
  if (on) s.setItem(CONSENT_KEY, 'yes')
  else s.removeItem(CONSENT_KEY)
}

export function sharingOn(url: string = TEACH_URL): boolean {
  return sharingAvailable(url) && sharingConsent()
}

/** Turn sharing off and forget what was sent — called by "Forget everything". */
export function resetSharing(): void {
  const s = storage()
  s?.removeItem(CONSENT_KEY)
  s?.removeItem(SENT_KEY)
}

function deviceId(): string {
  const s = storage()
  let id = s?.getItem(DEVICE_KEY) ?? ''
  if (!id) {
    const bytes = new Uint8Array(12)
    try {
      crypto.getRandomValues(bytes)
    } catch {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
    }
    id = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
    s?.setItem(DEVICE_KEY, id)
  }
  return id
}

/** sheetId -> the truth timestamp last sent, so a print is resent only when re-fixed. */
function sentMap(): Record<string, number> {
  try {
    return JSON.parse(storage()?.getItem(SENT_KEY) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

function markSent(sheetId: string, at: number): void {
  const m = sentMap()
  m[sheetId] = at
  try {
    storage()?.setItem(SENT_KEY, JSON.stringify(m))
  } catch {
    /* worst case it is sent again, and the store keeps the newest */
  }
}

/** Has this print been fixed since it was last sent? */
export function needsSending(sheet: CorpusSheet, sent: Record<string, number> = sentMap()): boolean {
  const t = sheet.truth
  if (!t || !truthIsUseful(t) || !sheet.raster) return false
  return (sent[sheet.id] ?? -1) < t.at
}

/** Keep only the geometry of a wall or opening: numbers, and short enum strings. */
function geometryOnly(items: unknown[] | undefined): Record<string, number | string | boolean>[] {
  const KEEP = new Set([
    'x1', 'y1', 'x2', 'y2', 'thickness', 'confidence', 'source', 'isReturn',
    'x', 'y', 'width', 'widthPx', 'height', 'kind', 'type', 'angle', 'wallId', 'offset',
  ])
  const out: Record<string, number | string | boolean>[] = []
  for (const it of items ?? []) {
    if (!it || typeof it !== 'object') continue
    const row: Record<string, number | string | boolean> = {}
    for (const [k, v] of Object.entries(it as Record<string, unknown>)) {
      if (!KEEP.has(k)) continue
      if (typeof v === 'number' && Number.isFinite(v)) row[k] = v
      else if (typeof v === 'boolean') row[k] = v
      // Short enum-like strings only ('user', 'door'); never free text.
      else if (typeof v === 'string' && /^[a-z0-9-]{1,24}$/i.test(v)) row[k] = v
    }
    out.push(row)
  }
  return out
}

export interface Contribution {
  version: 1
  deviceId: string
  /** Same shape as the app's training export, so `corpus_import.py` reads it. */
  sheets: Record<string, unknown>[]
  corrections: Record<string, unknown>[]
}

/**
 * Build what would be sent for one print. Pure apart from the device id, and
 * the place to read to see exactly what leaves the phone.
 */
export function buildContribution(
  sheet: CorpusSheet,
  rasterDataUrl: string,
  corrections: readonly CorpusCorrection[],
  device: string = deviceId(),
): Contribution {
  return {
    version: 1,
    deviceId: device,
    sheets: [{
      id: sheet.id,
      width: sheet.width,
      height: sheet.height,
      rasterWidth: sheet.rasterWidth,
      rasterHeight: sheet.rasterHeight,
      read: {
        scaleMmPerPx: sheet.read?.scaleMmPerPx ?? null,
        scaleConfidence: sheet.read?.scaleConfidence ?? null,
      },
      detected: {
        walls: geometryOnly(sheet.detected?.walls),
        openings: geometryOnly(sheet.detected?.openings),
      },
      truth: sheet.truth
        ? {
            walls: geometryOnly(sheet.truth.walls),
            userWallCount: sheet.truth.userWallCount,
            removedCount: sheet.truth.removedCount ?? 0,
            openings: geometryOnly(sheet.truth.openings),
            at: sheet.truth.at,
          }
        : null,
      rasterDataUrl,
    }],
    corrections: corrections.map((c) => ({
      sheetId: c.sheetId,
      kind: c.kind,
      // Predicted and actual are short keys ('stud-2x4', 'door'); a room-name
      // fix is free text off the sheet, so it keeps its kind and nothing else.
      predicted: c.kind === 'room-name' ? null : c.predicted,
      actual: c.kind === 'room-name' ? '' : c.actual,
      confidence: c.confidence ?? null,
      evidence: c.evidence
        ? {
            thicknessPx: c.evidence.thicknessPx ?? null,
            measuredMm: c.evidence.measuredMm ?? null,
            actualFinishedMm: c.evidence.actualFinishedMm ?? null,
            scaleMmPerPx: c.evidence.scaleMmPerPx ?? null,
            x: c.evidence.x ?? null,
            y: c.evidence.y ?? null,
          }
        : null,
    })),
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

/**
 * Send every fixed print that has not gone yet. Quiet on failure: a print that
 * did not go is tried again next time, and the job in front of the user never
 * waits on it.
 */
export async function sendPending(
  sheets: readonly CorpusSheet[],
  correctionsFor: (sheetId: string) => Promise<CorpusCorrection[]>,
  url: string = TEACH_URL,
  doFetch: typeof fetch = fetch,
): Promise<number> {
  if (!sharingOn(url)) return 0
  const sent = sentMap()
  let count = 0
  for (const sheet of sheets) {
    if (!needsSending(sheet, sent) || !sheet.raster || !sheet.truth) continue
    try {
      const body = JSON.stringify(
        buildContribution(sheet, await blobToDataUrl(sheet.raster), await correctionsFor(sheet.id)),
      )
      if (body.length > MAX_PAYLOAD_BYTES) continue
      const res = await doFetch(`${url.replace(/\/$/, '')}/contribute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      })
      if (!res.ok) continue
      markSent(sheet.id, sheet.truth.at)
      count += 1
    } catch {
      /* offline, or the store is down: next time */
    }
  }
  return count
}
