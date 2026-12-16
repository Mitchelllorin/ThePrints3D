/**
 * BACK TO THE DRAWING AFTER SHARING (Mitchell, 16 Dec 2026: "the app isn't
 * bringing me back to it after sharing").
 *
 * Share hands the picture to another app (Messages, email). While that app is
 * in front, Android is free to close ThePrints3D to get its memory back, and a
 * 3D WebView is the first thing it closes. Coming back is then a cold start:
 * the front door and a clean sheet, with the job sitting in Jobs. Nothing was
 * lost, but to him the app threw his drawing away.
 *
 * So Share leaves a note just before the share sheet opens: which job, and
 * whether he was in plan view. If the app is still alive when the sheet
 * returns, the note is wiped and nothing changes. If Android closed it, the
 * next start finds the note, reopens that job past the front door and puts the
 * view back. The note only counts for a few hours: a cold start the next day is
 * the usual clean sheet.
 */

const KEY = 'p3d-resume-after-share'
/** Long enough to text the crew and come back; short enough that tomorrow is a clean sheet. */
export const RESUME_WINDOW_MS = 3 * 60 * 60 * 1000

export interface ShareResumeNote {
  jobId: string
  planView: boolean
  at: number
}

type NoteStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function store(): NoteStore | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

/** Leave the note before the share sheet opens. No job, no note. */
export function leaveShareNote(jobId: string | null, planView: boolean, now = Date.now(), s = store()): void {
  if (!s || !jobId) return
  try { s.setItem(KEY, JSON.stringify({ jobId, planView, at: now } satisfies ShareResumeNote)) } catch { /* storage full: nothing to come back to */ }
}

/** The share sheet came back with the app still running: nothing to restore. */
export function clearShareNote(s = store()): void {
  try { s?.removeItem(KEY) } catch { /* nothing to clear */ }
}

/** The note, if there is one still worth acting on. Does not remove it. */
export function readShareNote(now = Date.now(), s = store()): ShareResumeNote | null {
  if (!s) return null
  let raw: string | null
  try { raw = s.getItem(KEY) } catch { return null }
  if (!raw) return null
  try {
    const n = JSON.parse(raw) as Partial<ShareResumeNote>
    if (typeof n.jobId !== 'string' || !n.jobId || typeof n.at !== 'number') return null
    const age = now - n.at
    if (age < 0 || age > RESUME_WINDOW_MS) return null
    return { jobId: n.jobId, planView: n.planView === true, at: n.at }
  } catch {
    return null
  }
}

/** Read the note once and wipe it, so it can never reopen a job twice. */
export function takeShareNote(now = Date.now(), s = store()): ShareResumeNote | null {
  const n = readShareNote(now, s)
  clearShareNote(s)
  return n
}

let resumed: ShareResumeNote | null = null

/** Taken at startup: the note this start is coming back to, or null. The front
 *  door reads it, so a return from sharing lands on the drawing, not on it. */
export function startTakeShareNote(now = Date.now(), s = store()): ShareResumeNote | null {
  resumed = takeShareNote(now, s)
  return resumed
}

export function isResumingAfterShare(): boolean {
  return resumed !== null
}
