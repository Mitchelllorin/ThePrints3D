/**
 * The buzz at a break: the phone shakes the moment the part lets go on camera.
 * The same file, and the same pattern, in CircuiTry3D, ThePrints3D and
 * AutoMotive3D.
 *
 * Why this is not just navigator.vibrate (26 Dec 2026). Every app already called
 * navigator.vibrate on a break, and no phone ever buzzed. In the Android app the
 * page runs inside a WebView, and the WebView's vibrate does nothing unless the
 * app itself holds android.permission.VIBRATE, which none of the three did. So on
 * the phone the call went nowhere, silently, and the catch hid it.
 *
 * On the phone the buzz now goes through @capacitor/haptics, which drives the
 * phone's own vibrator and brings the VIBRATE permission into the app with it.
 * In a browser it falls back to navigator.vibrate, which Chrome on Android
 * honours once the page has been tapped (the Run tap counts). A laptop has no
 * motor, so there it does nothing, and nothing fails.
 */
import { Capacitor } from '@capacitor/core'
import { Haptics } from '@capacitor/haptics'

/** A knock, a gap, then the long buzz of the part letting go (milliseconds). */
export const BREAK_PATTERN: readonly [number, number, number] = [80, 50, 200]

function quietly(p: Promise<unknown> | undefined): void {
  p?.catch(() => undefined)
}

/** Buzz for one break. Safe to call anywhere: no motor, or blocked, is a no-op. */
export function buzzBreak(): void {
  const [knock, gap, buzz] = BREAK_PATTERN
  try {
    if (Capacitor.isNativePlatform()) {
      // The plugin takes one duration per call, so the pattern is two calls.
      quietly(Haptics.vibrate({ duration: knock }))
      setTimeout(() => {
        try {
          quietly(Haptics.vibrate({ duration: buzz }))
        } catch {
          /* no motor */
        }
      }, knock + gap)
      return
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([knock, gap, buzz])
    }
  } catch {
    /* no vibration motor, or blocked: the card still says it */
  }
}
