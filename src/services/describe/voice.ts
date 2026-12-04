/**
 * Speech to text for Describe it — the phone's own recogniser, through the
 * Capacitor speech-recognition plugin. No key, no account, nothing of ours on
 * a server.
 *
 * NATIVE ONLY. In a browser the plugin falls back to the Web Speech API, and
 * Chrome's implementation sends the audio to a cloud service. Describe it is
 * meant to work with no network at all, so on the web the mic is simply not
 * offered and the text field does the job on its own.
 *
 * Whether Android recognises on the device or over the network is the phone's
 * call: recent phones with the offline language pack installed do it on the
 * device. The text that comes back goes through the same offline parser either
 * way.
 */
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'

type Plugin = typeof import('@capacitor-community/speech-recognition').SpeechRecognition

let plugin: Plugin | null = null
async function load(): Promise<Plugin | null> {
  if (!Capacitor.isNativePlatform()) return null
  if (plugin) return plugin
  try {
    plugin = (await import('@capacitor-community/speech-recognition')).SpeechRecognition
    return plugin
  } catch {
    return null
  }
}

/** True when there is a recogniser on this phone we can use. */
export async function voiceAvailable(): Promise<boolean> {
  const p = await load()
  if (!p) return false
  try {
    return (await p.available()).available
  } catch {
    return false
  }
}

export interface Listening {
  /** Stop listening; the last text heard is delivered through onDone. */
  stop: () => Promise<void>
}

/**
 * Listen once. `onText` gets the running transcript while the user talks;
 * `onDone` gets the final text (or '' if nothing was heard). `onError` gets a
 * plain sentence the UI can show as is.
 */
export async function listen(handlers: {
  onText: (text: string) => void
  onDone: (text: string) => void
  onError: (message: string) => void
}): Promise<Listening | null> {
  const p = await load()
  if (!p) { handlers.onError('Voice input is not available here. Type it instead.'); return null }
  try {
    const perm = await p.checkPermissions()
    if (perm.speechRecognition !== 'granted') {
      const asked = await p.requestPermissions()
      if (asked.speechRecognition !== 'granted') {
        handlers.onError('Microphone permission was not given. Type it instead, or allow it in the phone settings.')
        return null
      }
    }
  } catch {
    handlers.onError('Voice input failed to start. Type it instead.')
    return null
  }

  let last = ''
  let finished = false
  const subs: PluginListenerHandle[] = []
  const finish = async () => {
    if (finished) return
    finished = true
    for (const s of subs) await s.remove().catch(() => undefined)
    handlers.onDone(last)
  }
  subs.push(await p.addListener('partialResults', (d) => {
    const t = d.matches?.[0]
    if (t) { last = t; handlers.onText(t) }
  }))
  subs.push(await p.addListener('listeningState', (d) => {
    if (d.status === 'stopped') void finish()
  }))
  try {
    await p.start({
      language: typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US',
      maxResults: 1,
      partialResults: true,
      popup: false,
    })
  } catch {
    handlers.onError('Voice input failed. Type it instead.')
    await finish()
    return null
  }
  return {
    stop: async () => {
      try { await p.stop() } catch { /* already stopped */ }
      await finish()
    },
  }
}
