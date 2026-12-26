import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({ on: false }))
const vibrate = vi.hoisted(() => vi.fn(() => Promise.resolve()))

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.on } }))
vi.mock('@capacitor/haptics', () => ({ Haptics: { vibrate } }))

import { BREAK_PATTERN, buzzBreak } from '../src/lib/haptics'

describe('the buzz at a break', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vibrate.mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    native.on = false
  })

  it('on the phone, goes through the haptics plugin: a knock, then the long buzz', () => {
    native.on = true
    const web = vi.fn()
    vi.stubGlobal('navigator', { vibrate: web })
    buzzBreak()
    expect(vibrate).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenLastCalledWith({ duration: BREAK_PATTERN[0] })
    vi.advanceTimersByTime(BREAK_PATTERN[0] + BREAK_PATTERN[1])
    expect(vibrate).toHaveBeenCalledTimes(2)
    expect(vibrate).toHaveBeenLastCalledWith({ duration: BREAK_PATTERN[2] })
    // Never the WebView's own vibrate, which does nothing in the app.
    expect(web).not.toHaveBeenCalled()
  })

  it('in a browser, falls back to navigator.vibrate with the same pattern', () => {
    const web = vi.fn()
    vi.stubGlobal('navigator', { vibrate: web })
    buzzBreak()
    expect(web).toHaveBeenCalledWith([...BREAK_PATTERN])
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('with no motor, or the plugin refusing, nothing throws', () => {
    vi.stubGlobal('navigator', {})
    expect(() => buzzBreak()).not.toThrow()
    native.on = true
    vibrate.mockImplementationOnce(() => Promise.reject(new Error('no vibrator')))
    expect(() => buzzBreak()).not.toThrow()
  })

  it('the Android app holds the vibrate permission', () => {
    const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8')
    expect(manifest).toContain('android:name="android.permission.VIBRATE"')
  })

  it('the strip no longer buzzes ahead of the picture; the bench buzzes as the member lets go', () => {
    const strip = readFileSync('src/components/Layout/ramp-strip/RampStrip.tsx', 'utf8')
    expect(strip).not.toMatch(/navigator\.vibrate\(/)
    const viz = readFileSync('src/components/Viewer3D/BenchViz.tsx', 'utf8')
    expect(viz).toContain('buzzBreak()')
  })
})
