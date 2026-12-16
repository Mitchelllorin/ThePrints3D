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
 * Free pictures carry the corner mark, Pro pictures do not. See watermark.ts
 * for why the mark is small: a shared picture is how other trades find the app.
 */
import { Capacitor } from '@capacitor/core'
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { watermarkedPng } from './watermark'
import { currentJobId, exportCurrentJob, flushJob } from './currentJob'
import { clearShareNote, leaveShareNote } from './resumeAfterShare'
import { useFloorplanLocalStore } from '../store/useFloorplanLocalStore'
import { PLAY_STORE_URL } from './jobFile'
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
        `.prints3d.json file to open it in the app. Get the app free: ${PLAY_STORE_URL}`
    : `${what} in ThePrints3D.${see} Get the app free: ${PLAY_STORE_URL}`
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

/** A share sheet closed without picking anything is not an error. */
function isCancel(e: unknown): boolean {
  const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e)
  return /abort|cancel/i.test(msg)
}

export async function sharePicture(isPro: boolean): Promise<ShareOutcome> {
  const canvas = modelCanvas()
  if (!canvas) return 'failed'

  let dataUrl: string
  try {
    dataUrl = isPro ? canvas.toDataURL('image/png') : watermarkedPng(canvas)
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
