/**
 * A JOB AS A FILE — save a copy off the phone, and load it back.
 *
 * Mitchell, 7 Dec 2026: "it saves easily but there's nowhere to load the save
 * files from". Jobs saved themselves into the phone's own storage, the list
 * was behind the Save button, and Open only opened a plan. Nothing could be
 * kept somewhere else (Files, Drive, a text to the boss) or brought back.
 *
 * A job file is the saved job as JSON, with the plan sheets (PDF, picture)
 * written in as base64 so the one file carries everything. Loading one gives
 * it a new id, so it never overwrites a job already on the phone.
 *
 * Pure apart from the save hand-off at the bottom (share sheet / download).
 */
import type { SavedProject } from './projectStorage'

export const JOB_FILE_KIND = 'theprints3d-job'
export const JOB_FILE_VERSION = 1
export const JOB_FILE_EXT = '.prints3d.json'

/** Where a phone without the app gets it: a shared job file links here. */
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.theprints3d.app'

/** Which share a Play link went out in. */
export type ShareMedium = 'job' | 'picture' | 'jobfile' | 'takeoff' | 'invite' | 'viewer'

/**
 * THE PLAY LINK, MARKED WITH WHERE IT CAME FROM.
 *
 * Every share carries the Play link, so every share is a way to a download.
 * Marked, Play Console can say which ones worked: Store analysis, acquisition
 * by UTM campaign, lists installs by source and campaign. A shared job that
 * turns into installs is the number worth putting in front of a manufacturer.
 *
 * `referrer` is Google's own parameter (Play Install Referrer); the store page
 * opens exactly the same with it.
 */
export function playLink(medium: ShareMedium): string {
  const referrer = `utm_source=theprints3d&utm_medium=share&utm_campaign=${medium}`
  return `${PLAY_STORE_URL}&referrer=${encodeURIComponent(referrer)}`
}

/** What goes out when the app itself is sent to someone (Settings). */
export function inviteMessage(): string {
  return `ThePrints3D turns a floor plan into a framed 3D model, stud by stud. Free on Google Play: ${playLink('invite')}`
}

interface PackedBlob { __blob: true; type: string; base64: string }

function isPacked(v: unknown): v is PackedBlob {
  return !!v && typeof v === 'object' && (v as PackedBlob).__blob === true && typeof (v as PackedBlob).base64 === 'string'
}

function toBase64(bytes: Uint8Array): string {
  let s = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) s += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  return btoa(s)
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

/** Every Blob anywhere in the value, swapped for its bytes as text. */
async function pack(v: unknown): Promise<unknown> {
  if (v instanceof Blob) {
    return { __blob: true, type: v.type, base64: toBase64(new Uint8Array(await v.arrayBuffer())) } satisfies PackedBlob
  }
  if (Array.isArray(v)) return Promise.all(v.map(pack))
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v)) out[k] = await pack(x)
    return out
  }
  return v
}

function unpack(v: unknown): unknown {
  if (isPacked(v)) return new Blob([fromBase64(v.base64) as BlobPart], { type: v.type })
  if (Array.isArray(v)) return v.map(unpack)
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v)) out[k] = unpack(x)
    return out
  }
  return v
}

/** The job, as the text of a file. */
export async function jobToFileText(p: SavedProject): Promise<string> {
  const job = await pack(p)
  return JSON.stringify({ kind: JOB_FILE_KIND, version: JOB_FILE_VERSION, savedAt: Date.now(), job })
}

export type ReadJobFile =
  | { ok: true; project: SavedProject }
  | { ok: false; message: string }

/**
 * A file back into a job, under a new id. Says plainly what is wrong with a
 * file that is not one.
 */
export function jobFromFileText(text: string, newId: string, now = Date.now()): ReadJobFile {
  let data: unknown
  try { data = JSON.parse(text) } catch {
    return { ok: false, message: 'That file is not a saved job. Pick a file saved from Save & open (it ends in .prints3d.json).' }
  }
  const d = data as { kind?: string; version?: number; job?: unknown }
  if (!d || d.kind !== JOB_FILE_KIND || !d.job || typeof d.job !== 'object') {
    return { ok: false, message: 'That file is not a saved job. Pick a file saved from Save & open (it ends in .prints3d.json).' }
  }
  if (typeof d.version === 'number' && d.version > JOB_FILE_VERSION) {
    return { ok: false, message: 'That job was saved by a newer version of the app. Update the app, then load it again.' }
  }
  const job = unpack(d.job) as SavedProject
  if (!Array.isArray(job.drawings)) {
    return { ok: false, message: 'That saved job is incomplete: it has no plan sheets in it.' }
  }
  return {
    ok: true,
    project: { ...job, id: newId, name: job.name || 'Loaded job', updatedAt: now, createdAt: job.createdAt || now },
  }
}

/** A file name a phone will keep: the job name, plain, with the extension. */
export function jobFileName(name: string): string {
  const base = name.trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').slice(0, 60) || 'job'
  return `${base}${JOB_FILE_EXT}`
}

export type SaveFileOutcome = 'shared' | 'downloaded' | 'cancelled' | 'failed'

/**
 * Hand the file to the phone. The Android app writes it to the cache and opens
 * the share sheet (Save to Files, Drive, Messages…); a WebView ignores
 * <a download>, so that is the only way out there. A browser shares if it
 * can, else downloads.
 */
export async function saveJobFile(text: string, fileName: string): Promise<SaveFileOutcome> {
  const isCancel = (e: unknown) => /abort|cancel/i.test(e instanceof Error ? `${e.name} ${e.message}` : String(e))
  const { Capacitor } = await import('@capacitor/core')
  if (Capacitor.isNativePlatform()) {
    try {
      const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
      const { Share } = await import('@capacitor/share')
      const { uri } = await Filesystem.writeFile({ path: fileName, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 })
      await Share.share({
        title: fileName,
        text: `A ThePrints3D job. Open this file with ThePrints3D to see it in 3D. Get the app free: ${playLink('jobfile')}`,
        files: [uri],
      })
      return 'shared'
    } catch (e) {
      if (isCancel(e)) return 'cancelled'
      console.error('Job file: share failed', e)
      return 'failed'
    }
  }
  const file = new File([text], fileName, { type: 'application/json' })
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: fileName })
      return 'shared'
    }
  } catch (e) {
    if (isCancel(e)) return 'cancelled'
  }
  try {
    const url = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return 'downloaded'
  } catch (e) {
    console.error('Job file: download failed', e)
    return 'failed'
  }
}
