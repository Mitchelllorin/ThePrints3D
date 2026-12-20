/**
 * SHARE OUT — hand text, or a text file, to the phone's own share sheet.
 *
 * The same three ways out as the picture (services/sharePicture) and the job
 * file (services/jobFile): the Android app writes the file to the cache and
 * opens the native sheet, a browser uses the Web Share API, and anything that
 * can do neither gets a download (a file) or the clipboard (text).
 *
 * Why it matters: inside the Android app a WebView ignores <a download>. The
 * takeoff CSV went out that way and did nothing on a phone, which is where it
 * is used: the cut list and the buy list are what goes to the yard.
 */
import { Capacitor } from '@capacitor/core'

export type ShareOutOutcome = 'shared' | 'downloaded' | 'copied' | 'cancelled' | 'failed'

/** A share sheet closed without picking anything is not an error. */
function isCancel(e: unknown): boolean {
  const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e)
  return /abort|cancel/i.test(msg)
}

/**
 * A text file and a message, together. The message is what shows in the text
 * or the email body, so it should make sense without opening the file.
 */
export async function shareTextFile(opts: {
  fileName: string
  fileText: string
  mime: string
  title: string
  message: string
}): Promise<ShareOutOutcome> {
  const { fileName, fileText, mime, title, message } = opts
  if (Capacitor.isNativePlatform()) {
    try {
      const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
      const { Share } = await import('@capacitor/share')
      const { uri } = await Filesystem.writeFile({
        path: fileName, data: fileText, directory: Directory.Cache, encoding: Encoding.UTF8,
      })
      await Share.share({ title, text: message, files: [uri] })
      return 'shared'
    } catch (e) {
      if (isCancel(e)) return 'cancelled'
      console.error('Share out: native share failed', e)
      return 'failed'
    }
  }
  const file = new File([fileText], fileName, { type: mime })
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title, text: message })
      return 'shared'
    }
  } catch (e) {
    if (isCancel(e)) return 'cancelled'
    console.error('Share out: web share failed, downloading instead', e)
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
    console.error('Share out: download failed', e)
    return 'failed'
  }
}

/** Words only: no file. Falls back to the clipboard where there is no sheet. */
export async function shareText(opts: { title: string; message: string }): Promise<ShareOutOutcome> {
  const { title, message } = opts
  if (Capacitor.isNativePlatform()) {
    try {
      const { Share } = await import('@capacitor/share')
      await Share.share({ title, text: message, dialogTitle: title })
      return 'shared'
    } catch (e) {
      if (isCancel(e)) return 'cancelled'
      console.error('Share out: native share failed', e)
      return 'failed'
    }
  }
  try {
    if (typeof navigator.share === 'function') {
      await navigator.share({ title, text: message })
      return 'shared'
    }
  } catch (e) {
    if (isCancel(e)) return 'cancelled'
  }
  try {
    await navigator.clipboard.writeText(message)
    return 'copied'
  } catch {
    return 'failed'
  }
}
