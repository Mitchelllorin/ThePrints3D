/**
 * SHARE THE PICTURE — one tap from the model to a text message.
 *
 * Mitchell, 25 Oct 2026: on a real job he drew an angled wall layout, framed
 * it, screenshotted the app and texted it to his boss. It worked, and the
 * screenshot was the workaround. The old "Share PNG" sat in Settings and only
 * downloaded a file — which on a phone means finding it again, and inside the
 * Android app does nothing at all, because a WebView ignores <a download>.
 *
 * So this hands the picture to the phone's own share sheet: Messages,
 * WhatsApp, email, whatever they use. The Android app goes through the native
 * Share plugin (the file is written to the cache first; the sheet needs a
 * path). A browser uses the Web Share API with the file. Anything that can do
 * neither — a desktop browser, mostly — falls back to the download.
 *
 * SHARE THE JOB, NOT JUST THE PICTURE (Mitchell, 9 Dec 2026). The picture alone
 * is a dead end: whoever gets it can look, and that is all. So the share now
 * carries the job itself as a file beside the picture, and a line saying how to
 * open it. Tapping the file on an Android phone opens it in ThePrints3D (see
 * IncomingJobPlugin.java / incomingJob.ts); a phone without the app gets the
 * Play Store link, which is how a shared job turns into a download.
 *
 * AND A LINK ANYONE CAN OPEN (Mitchell, 12 Dec 2026: the crew at work, most of
 * them without the app). The message carries a theprints3d.com/view link with
 * the building inside it, which opens in 3D in any phone's browser with no
 * install (services/shareLink). The job file still goes for anyone with the app.
 *
 * A DIMENSIONED PLAN FROM PLAN VIEW (Mitchell, 11 Dec 2026: sharing is what
 * spreads the app, so the picture has to be worth forwarding). The wall lengths
 * are page text over the 3D canvas, not part of it, so a copy of the canvas
 * went out as bare lines. Shared from Plan view, every wall's length is put on
 * the screen for a moment (the store's shareCapture flag), read off the page,
 * and drawn into the picture where it sits: the picture is the plan with its
 * numbers, the way a print reads. Shared from 3D, it is the model as you see it.
 *
 * Free pictures carry the corner mark, Pro pictures do not. See watermark.ts
 * for why the mark is small: a shared picture is how other trades find the app.
 */
import { Capacitor } from '@capacitor/core'
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { watermarkedPng, stampMark } from './watermark'
import { currentJobId, exportCurrentJob, flushJob } from './currentJob'
import { clearShareNote, leaveShareNote } from './resumeAfterShare'
import { useFloorplanLocalStore } from '../store/useFloorplanLocalStore'
import { PLAY_STORE_URL, playLink } from './jobFile'
import { currentSharePayload, shareLinkFor } from './shareLink'

export type ShareOutcome = 'shared' | 'downloaded' | 'cancelled' | 'failed'

const TITLE = 'ThePrints3D'

export { PLAY_STORE_URL }

/** The message that travels with a shared job. `link` opens it in a browser. */
export function shareMessage(jobName: string | null, withFile: boolean, link?: string | null): string {
  const what = jobName ? `"${jobName}", built` : 'Built'
  const see = link ? ` See it in 3D in your browser, no app needed: ${link}` : ''
  return withFile
    ? `${what} in ThePrints3D.${see} With ThePrints3D installed, tap the attached ` +
        `.prints3d.json file to open it in the app. Get the app free: ${playLink('job')}`
    : `${what} in ThePrints3D.${see} Get the app free: ${playLink('picture')}`
}

/** Longer than this a link is cut off by some apps; the file still goes. */
const MAX_LINK_CHARS = 30_000

/** The link to the browser viewer, or null if it could not be made or is too long. */
async function linkForShare(): Promise<string | null> {
  try {
    const link = await shareLinkFor(await currentSharePayload())
    return link.length <= MAX_LINK_CHARS ? link : null
  } catch (e) {
    console.error('Share: could not make the link, sharing without it', e)
    return null
  }
}

/** A job file this big would not send by text or email; the picture still goes. */
const MAX_JOB_FILE_CHARS = 20 * 1024 * 1024

async function jobForShare(): Promise<{ text: string; fileName: string } | null> {
  try {
    const job = await exportCurrentJob()
    if (!job || job.text.length > MAX_JOB_FILE_CHARS) return null
    return job
  } catch (e) {
    console.error('Share: could not pack the job, sharing the picture only', e)
    return null
  }
}

/** "Smith-Reno.prints3d.json" → "Smith Reno". */
export function jobNameFromFileName(fileName: string | undefined): string | null {
  if (!fileName) return null
  return fileName.replace(/\.prints3d\.json$/, '').replace(/-/g, ' ').trim() || null
}

/** The 3D view. The workspace has one WebGL canvas; the plan editor is SVG. */
function modelCanvas(): HTMLCanvasElement | null {
  return document.querySelector('canvas')
}

interface Box { left: number; top: number; width: number; height: number }

/** A number to draw into the picture: its text, and its centre in the picture's pixels. */
export interface PictureLabel { text: string; x: number; y: number; sizePx: number }

/**
 * Where a label on the screen lands in the picture. The canvas is drawn at the
 * device's pixel ratio, so a CSS pixel on the page is `scale` pixels in the
 * picture. A label whose centre is off the canvas is left out.
 */
export function labelInPicture(
  label: Box, canvas: Box, picWidth: number, picHeight: number,
): { x: number; y: number; scale: number } | null {
  if (canvas.width <= 0 || canvas.height <= 0) return null
  const cx = label.left + label.width / 2 - canvas.left
  const cy = label.top + label.height / 2 - canvas.top
  if (cx < 0 || cy < 0 || cx > canvas.width || cy > canvas.height) return null
  const scale = picWidth / canvas.width
  return { x: cx * scale, y: cy * (picHeight / canvas.height), scale }
}

/** Every wall length on the screen just now, placed in the picture. */
function readLabels(canvas: HTMLCanvasElement): PictureLabel[] {
  const rect = canvas.getBoundingClientRect()
  const out: PictureLabel[] = []
  document.querySelectorAll<HTMLElement>('[data-share-label]').forEach((el) => {
    const text = el.textContent?.trim()
    if (!text) return
    const at = labelInPicture(el.getBoundingClientRect(), rect, canvas.width, canvas.height)
    if (!at) return
    const css = parseFloat(getComputedStyle(el).fontSize) || 12
    out.push({ text, x: at.x, y: at.y, sizePx: Math.round(css * at.scale) })
  })
  return out
}

/** A few frames for the numbers to mount and take their places, and a beat more. */
function settle(): Promise<void> {
  return new Promise((done) => {
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 80))))
  })
}

/**
 * The picture: the view, any wall lengths drawn where they sat, and the corner
 * mark on a free one. Plain text with a dark outline, the same as on screen,
 * no plate behind a number.
 */
function picturePng(canvas: HTMLCanvasElement, labels: PictureLabel[], isPro: boolean): string {
  if (labels.length === 0) return isPro ? canvas.toDataURL('image/png') : watermarkedPng(canvas)
  const out = document.createElement('canvas')
  out.width = canvas.width
  out.height = canvas.height
  const ctx = out.getContext('2d')
  if (!ctx) return isPro ? canvas.toDataURL('image/png') : watermarkedPng(canvas)
  ctx.drawImage(canvas, 0, 0)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  for (const l of labels) {
    ctx.font = `600 ${l.sizePx}px system-ui, -apple-system, "Segoe UI", sans-serif`
    ctx.lineWidth = Math.max(3, l.sizePx * 0.28)
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.95)'
    ctx.strokeText(l.text, l.x, l.y)
    ctx.fillStyle = '#e2e8f0'
    ctx.fillText(l.text, l.x, l.y)
  }
  if (!isPro) stampMark(ctx, out.width, out.height)
  return out.toDataURL('image/png')
}

/** A share sheet closed without picking anything is not an error. */
function isCancel(e: unknown): boolean {
  const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e)
  return /abort|cancel/i.test(msg)
}

export async function sharePicture(isPro: boolean): Promise<ShareOutcome> {
  const canvas = modelCanvas()
  if (!canvas) return 'failed'

  // From Plan view, put every wall's length up for the moment the picture is taken.
  let labels: PictureLabel[] = []
  const local = useFloorplanLocalStore.getState()
  if (local.planView) {
    local.setShareCapture(true)
    try {
      await settle()
      labels = readLabels(canvas)
    } catch (e) {
      console.error('Share: could not read the wall lengths, sharing the view as it is', e)
    } finally {
      useFloorplanLocalStore.getState().setShareCapture(false)
    }
  }

  let dataUrl: string
  try {
    dataUrl = picturePng(canvas, labels, isPro)
  } catch (e) {
    console.error('Share: could not read the view', e)
    return 'failed'
  }
  const fileName = `theprints3d-${Date.now()}.png`
  const job = await jobForShare()
  const jobName = jobNameFromFileName(job?.fileName)
  const link = await linkForShare()

  if (Capacitor.isNativePlatform()) {
    try {
      const { uri } = await Filesystem.writeFile({
        path: fileName,
        data: dataUrl.slice(dataUrl.indexOf(',') + 1),
        directory: Directory.Cache,
      })
      const files = [uri]
      if (job) {
        try {
          const written = await Filesystem.writeFile({
            path: job.fileName,
            data: job.text,
            directory: Directory.Cache,
            encoding: Encoding.UTF8,
          })
          files.push(written.uri)
        } catch (e) {
          console.error('Share: could not write the job file, sharing the picture only', e)
        }
      }
      // Android may close the app while the other app is in front. Save the
      // job and leave a note, so a cold start comes back to this drawing
      // (services/resumeAfterShare). The note goes once the sheet returns.
      await flushJob()
      leaveShareNote(currentJobId(), useFloorplanLocalStore.getState().planView)
      try {
        await Share.share({ title: TITLE, text: shareMessage(jobName, files.length > 1, link), files })
      } finally {
        clearShareNote()
      }
      return 'shared'
    } catch (e) {
      if (isCancel(e)) return 'cancelled'
      console.error('Share: native share failed', e)
      return 'failed'
    }
  }

  try {
    const blob = await (await fetch(dataUrl)).blob()
    const file = new File([blob], fileName, { type: 'image/png' })
    // Browsers only share some file types; the job file goes along where allowed.
    const jobFile = job ? new File([job.text], job.fileName, { type: 'application/json' }) : null
    if (jobFile && navigator.canShare?.({ files: [file, jobFile] })) {
      await navigator.share({ files: [file, jobFile], title: TITLE, text: shareMessage(jobName, true, link) })
      return 'shared'
    }
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: TITLE, text: shareMessage(jobName, false, link) })
      return 'shared'
    }
  } catch (e) {
    if (isCancel(e)) return 'cancelled'
    console.error('Share: web share failed, downloading instead', e)
  }

  const a = document.createElement('a')
  a.href = dataUrl
  a.download = fileName
  a.click()
  return 'downloaded'
}
