import { afterEach, describe, expect, it, vi } from 'vitest'
import { BASS, CHORDS, KICK, SNARE, SHOW_MUSIC_KEY, createShowBeat, showMusicVolume } from './showBeat'

// A stand-in for the Web Audio API that records what gets played and when.
function fakeAudio() {
  const played: { kind: string; at: number }[] = []
  const param = () => ({
    value: 0,
    setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {},
    setTargetAtTime() {}, cancelScheduledValues() {},
  })
  const node = (kind: string) => ({
    kind, gain: param(), frequency: param(), Q: param(), detune: param(),
    threshold: param(), ratio: param(), attack: param(), release: param(),
    type: '', buffer: null as unknown,
    connect(next: unknown) { return next }, disconnect() {},
    start(at: number) { played.push({ kind, at }) }, stop() {},
  })
  const ctx = {
    currentTime: 0, sampleRate: 8000, state: 'running', destination: node('out'),
    resume: () => Promise.resolve(),
    createGain: () => node('gain'), createOscillator: () => node('osc'),
    createBiquadFilter: () => node('filter'), createDynamicsCompressor: () => node('comp'),
    createBufferSource: () => node('noise'),
    createBuffer: (_c: number, n: number) => ({ getChannelData: () => new Float32Array(n) }),
  }
  return { ctx, played }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the music for the dancing print', () => {
  it('puts the kick on 1 and the snare on 2 and 4 of every bar', () => {
    expect(KICK[0]).toBe(1)
    expect(SNARE[4]).toBe(1)
    expect(SNARE[12]).toBe(1)
    expect(BASS).toHaveLength(4)
    expect(CHORDS).toHaveLength(4)
  })

  it('stays silent when switched off on this device', () => {
    const store: Record<string, string> = {}
    vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null })
    expect(showMusicVolume()).toBeCloseTo(0.7)
    store[SHOW_MUSIC_KEY] = 'off'
    expect(showMusicVolume()).toBe(0)
    const music = createShowBeat({ beatNow: () => 0, volume: () => 0 })
    expect(music.start()).toBe(false)
    expect(music.playing).toBe(false)
  })

  it("books each sound on the dance's own beat", () => {
    const { ctx, played } = fakeAudio()
    vi.stubGlobal('window', { AudioContext: function () { return ctx } })
    vi.useFakeTimers()
    let now = 0
    const music = createShowBeat({ beatNow: () => now / 0.5, volume: () => 0.7, beatSeconds: 0.5 })
    expect(music.start()).toBe(true)
    for (let i = 0; i < 40; i++) {
      now += 0.025
      ctx.currentTime = now
      vi.advanceTimersByTime(25)
    }
    music.stop()
    const kicks = played.filter((p) => p.kind === 'osc').map((p) => p.at)
    expect(kicks[0]).toBeCloseTo(0, 3)
    expect(played.some((p) => p.kind === 'noise' && Math.abs(p.at - 0.5) < 0.001)).toBe(true)
    expect(music.playing).toBe(false)
  })
})
