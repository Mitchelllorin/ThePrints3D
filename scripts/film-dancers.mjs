// Film the dancing print, frame by frame, for the promo (film branch, not main).
// The page runs on a film clock: time only moves when a frame is taken.
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const OUT = process.argv[2] || 'film'
const URL = 'http://127.0.0.1:5173/'
const FPS = 24
mkdirSync(OUT, { recursive: true })

const CLOCK = () => {
  const realNow = performance.now.bind(performance)
  const realRaf = window.requestAnimationFrame.bind(window)
  const realCancel = window.cancelAnimationFrame.bind(window)
  let manual = false, t = 0, q = [], id = 1
  performance.now = () => (manual ? t : realNow())
  window.requestAnimationFrame = (cb) => { if (!manual) return realRaf(cb); const i = id++; q.push([i, cb]); return i }
  window.cancelAnimationFrame = (i) => { if (!manual) return realCancel(i); q = q.filter((x) => x[0] !== i) }
  window.__filmStart = () => { t = realNow(); manual = true }
  window.__filmStep = (ms) => {
    t += ms
    const run = q; q = []
    for (const [, cb] of run) { try { cb(t) } catch (e) { console.error(e) } }
  }
}

// Each clip is one idle: the routine, and the stretch of it to keep, in seconds
// from when the print starts to get up.
const ROUTINES = ['shuffle', 'walk', 'twist', 'jacks']
const CLIPS = [
  { id: 'a-shuffle', routine: 'shuffle', from: 0.0, to: 6.6 },
  { id: 'b-jacks', routine: 'jacks', from: 2.4, to: 7.2 },
  { id: 'c-twist', routine: 'twist', from: 2.0, to: 8.8 },
  { id: 'd-walk', routine: 'walk', from: 0.2, to: 7.4 },
]

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 720, height: 1280 }, deviceScaleFactor: 1.5 })
p.setDefaultTimeout(300000)
p.on('pageerror', (e) => console.log('pageerror', e.message))
await p.addInitScript(CLOCK)
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForTimeout(20000)
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForTimeout(8000)
await p.screenshot({ path: join(OUT, 'debug-0-start.png') })
const launch = p.locator('button', { hasText: /^\s*Launch\s*$/ }).first()
if (await launch.count()) { await launch.click(); await p.waitForTimeout(6000) }
await p.evaluate(async () => {
  const { useAppStore } = await import('/src/store/useAppStore.ts')
  useAppStore.getState().loadPresetDrawing('easy', true)
})
await p.waitForTimeout(8000)
await p.evaluate(async () => {
  const { useFloorplanLocalStore } = await import('/src/store/useFloorplanLocalStore.ts')
  const s = useFloorplanLocalStore.getState()
  if (s.setTraceMode) s.setTraceMode(false)
  if (s.exitTutorial) s.exitTutorial()
  window.__printIdle = (await import('/src/lib/idle/printIdle.ts')).printIdle
})
await p.waitForTimeout(4000)
await p.screenshot({ path: join(OUT, 'debug-1-loaded.png') })
// Only the 3D canvas on screen.
await p.addStyleTag({ content: 'body * { visibility: hidden !important } canvas { visibility: visible !important }' })
await p.evaluate(() => window.__filmStart())

const grab = async (file) => {
  const url = await p.evaluate(() => {
    window.__filmStep(1000 / 24)
    const cs = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)
    return cs[0].toDataURL('image/png')
  })
  if (file) writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'))
}

for (const clip of CLIPS) {
  const dir = join(OUT, `.frames-${clip.id}`)
  mkdirSync(dir, { recursive: true })
  // A touch sends it home; then the next idle takes this clip's routine.
  await p.evaluate((next) => {
    const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
    c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    c.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    window.__printIdle.next = next
  }, ROUTINES.indexOf(clip.routine))
  for (let i = 0; i < 12; i++) await grab(null)
  await p.evaluate(() => window.__walkNow && window.__walkNow())
  const total = Math.round(clip.to * FPS)
  let n = 0
  for (let i = 0; i < total; i++) {
    const keep = i / FPS >= clip.from
    await grab(keep ? join(dir, `${String(n).padStart(5, '0')}.png`) : null)
    if (keep) n++
    if (keep && n === 48) writeFileSync(join(OUT, `debug-${clip.id}.txt`), JSON.stringify(await p.evaluate(() => ({ ...window.__printIdle, said: undefined }))))
  }
  const mp4 = join(OUT, `${clip.id}.mp4`)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(dir, '%05d.png'),
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', mp4])
  rmSync(dir, { recursive: true, force: true })
  console.log('wrote', mp4)
}
await b.close()
