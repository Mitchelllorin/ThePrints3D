/**
 * A JOB FILE OPENED FROM OUTSIDE THE APP (Mitchell, 9 Dec 2026).
 *
 * The other half of sharing a job (sharePicture.ts): someone taps the
 * .prints3d.json they were sent, Android starts ThePrints3D with it, and the
 * native IncomingJobPlugin holds the file until this asks for it. It loads as a
 * job of its own (a new id, so it never writes over one on the phone) and
 * opens on the workspace.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { importJobFile } from './currentJob'

interface IncomingJobPlugin {
  take(): Promise<{ text?: string; name?: string; error?: string }>
  addListener(event: 'jobFile', cb: () => void): Promise<PluginListenerHandle>
}

const IncomingJob = registerPlugin<IncomingJobPlugin>('IncomingJob')

/** Fired on window when a sent job has been opened, so the front door steps aside. */
export const INCOMING_JOB_OPENED = 'prints3d:incoming-job-opened'

export type IncomingOutcome = { ok: true; name: string } | { ok: false; message: string }

/** Load whatever file the app was opened with, if any. */
export async function takeIncomingJob(
  load: (text: string) => Promise<{ ok: true; name: string } | { ok: false; message: string }> = importJobFile,
): Promise<IncomingOutcome | null> {
  if (!Capacitor.isNativePlatform()) return null
  let got: { text?: string; name?: string; error?: string }
  try {
    got = await IncomingJob.take()
  } catch {
    return null // an older build without the plugin: nothing was handed in
  }
  if (got.error) return { ok: false, message: got.error }
  if (!got.text) return null
  const r = await load(got.text)
  return r.ok ? { ok: true, name: r.name } : { ok: false, message: r.message }
}

/** Every time a file is handed in, opened cold or while the app is running. */
export function watchIncomingJobs(onOutcome: (o: IncomingOutcome) => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => {}
  let stopped = false
  const run = async () => {
    const o = await takeIncomingJob()
    if (!o || stopped) return
    if (o.ok) window.dispatchEvent(new Event(INCOMING_JOB_OPENED))
    onOutcome(o)
  }
  void run()
  let handle: PluginListenerHandle | null = null
  IncomingJob.addListener('jobFile', () => { void run() })
    .then((h) => { if (stopped) void h.remove(); else handle = h })
    .catch(() => { /* no plugin in this build */ })
  return () => {
    stopped = true
    void handle?.remove()
  }
}
