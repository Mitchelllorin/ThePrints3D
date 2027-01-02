// Film ThePrints3D's details promo: detail bubbles, a header detail, Section A and a
// tapped spot, on the Three-Bed Ranch (film branch only, never for main).
//   node scripts/film-details.mjs probe film   stills and a log of every step
//   node scripts/film-details.mjs film film    the 24 fps clip, frame by frame
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const MODE = process.argv[2] || 'probe'
const OUT = process.argv[3] || 'film'
const FILM = MODE === 'film'
const URL = 'http://127.0.0.1:5173/'
mkdirSync(OUT, { recursive: true })
const log = []
const note = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); log.push(s) }
const done = () => writeFileSync(join(OUT, 'log.txt'), log.join('\n'))

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 360, height: 640 }, deviceScaleFactor: FILM ? 3 : 2 })
p.setDefaultTimeout(300000)
p.on('pageerror', (e) => note('pageerror', e.message))
let consoleErrors = 0
p.on('console', (m) => { if (m.type() === 'error') { consoleErrors++; if (consoleErrors < 15) note('console.error', m.text().slice(0, 300)) } })

// A clock the film owns: requestAnimationFrame only runs when a frame is shot.
const CLOCK = () => {
  const realNow = performance.now.bind(performance)
  const realRaf = window.requestAnimationFrame.bind(window)
  const realCancel = window.cancelAnimationFrame.bind(window)
  let manual = false, t = 0, q = [], id = 1
  performance.now = () => (manual ? t : realNow())
  window.requestAnimationFrame = (cb) => { if (!manual) return realRaf(cb); const i = id++; q.push([i, cb]); return i }
  window.cancelAnimationFrame = (i) => { if (!manual) return realCancel(i); q = q.filter((x) => x[0] !== i) }
  window.__filmStart = () => { t = realNow(); manual = true }
  window.__filmStep = (ms) => { t += ms; const run = q; q = []; for (const [, cb] of run) { try { cb(t) } catch (e) { console.error(e) } } }
}
if (FILM) await p.addInitScript(CLOCK)
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForTimeout(20000)
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForFunction(() => !!window.__appStore, null, { timeout: 300000 })
await p.waitForTimeout(6000)

// ── Frames and the finger ──────────────────────────────────────
const FPS = 24
let frameNo = 0
let finger = null
const FR = join(OUT, '.frames')
mkdirSync(FR, { recursive: true })
const marks = []
const mark = (name) => { marks.push({ name, t: frameNo / FPS }); note('mark', name, (frameNo / FPS).toFixed(2)) }
let shot = 0
const snap = async (name) => {
  if (FILM) return
  const f = `${String(++shot).padStart(2, '0')}-${name}`
  await p.screenshot({ path: join(OUT, `${f}.png`) })
  note('snap', f)
}
async function setupFinger() {
  await p.evaluate(() => {
    const f = document.createElement('div')
    f.id = '__finger'
    f.style.cssText = 'position:fixed;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:rgba(255,255,255,.35);border:2px solid rgba(255,255,255,.9);box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 8px rgba(0,0,0,.45);pointer-events:none;z-index:2147483647;opacity:0;transition:none'
    document.body.appendChild(f)
    window.__setFinger = (x, y, o, sc) => { f.style.left = x + 'px'; f.style.top = y + 'px'; f.style.opacity = String(o); f.style.transform = `scale(${sc})` }
  })
}
async function frame(n = 1, each) {
  if (!FILM) { for (let i = 0; i < n; i++) { if (each) await each(i, n) } await p.waitForTimeout(Math.min(2500, 40 * n + 200)); return }
  for (let i = 0; i < n; i++) {
    if (each) await each(i, n)
    const f = finger
    let o = 0, sc = 1
    if (f) {
      const age = (frameNo - f.at) / FPS
      if (f.drag) { o = 1; sc = 0.85 } else { o = age < 0.3 ? 1 : Math.max(0, 1 - (age - 0.3) / 0.35); sc = age < 0.12 ? 0.8 : 1 }
      if (o <= 0 && !f.drag) finger = null
    }
    await p.evaluate(([x, y, o, sc]) => { window.__setFinger(x, y, o, sc); window.__filmStep(1000 / 24) }, [f ? f.x : 0, f ? f.y : 0, o, sc])
    await p.screenshot({ path: join(FR, `${String(frameNo).padStart(5, '0')}.png`) })
    frameNo++
  }
}
async function tap(x, y, after = 12) {
  finger = { x, y, at: frameNo }
  await frame(2)
  await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(40); await p.mouse.up()
  await p.waitForTimeout(500)
  await frame(after)
}
const lerp = (a, b, k) => a + (b - a) * k
const ease = (k) => k * k * (3 - 2 * k)
// A drag through points, one leg at a time, the finger shown pressed the whole way.
async function drag(pts, legFrames = 12, hold = 4, after = 10, beforeUp) {
  const [x0, y0] = pts[0]
  finger = { x: x0, y: y0, at: frameNo, drag: true }
  await frame(2)
  await p.mouse.move(x0, y0); await p.mouse.down()
  await frame(hold)
  for (let j = 1; j < pts.length; j++) {
    const [ax, ay] = pts[j - 1], [bx, by] = pts[j]
    const n = Array.isArray(legFrames) ? legFrames[j - 1] : legFrames
    await frame(n, async (i) => { const k = ease((i + 1) / n); const x = lerp(ax, bx, k), y = lerp(ay, by, k); finger.x = x; finger.y = y; await p.mouse.move(x, y); if (!FILM) await p.waitForTimeout(30) })
  }
  await frame(hold)
  if (beforeUp) await beforeUp()
  await p.mouse.up(); finger.drag = false; finger.at = frameNo
  await p.waitForTimeout(600)
  await frame(after)
}
const centre = async (loc) => { const bb = await loc.boundingBox(); return [bb.x + bb.width / 2, bb.y + bb.height / 2] }
// ── The scene's own camera, for world and screen points ─────────
await p.evaluate(async () => {
  window.__r3f = async () => {
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('@react-three_fiber'))
    const fiber = await import(url)
    const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
    return { st: fiber._roots.get(canvas).store.getState(), canvas }
  }
})

// ── Open the Three-Bed Ranch, shown built, in real time ─────────
const byText = (re) => p.locator('button').filter({ hasText: re }).first()
async function clickText(re, timeout = 60000) {
  const l = byText(re)
  await l.waitFor({ state: 'visible', timeout }).catch(() => {})
  if (await l.isVisible().catch(() => false)) { await l.evaluate((e) => e.click()); return true }
  note('not found', String(re)); return false
}
await clickText(/^Launch$/)
await p.waitForTimeout(3000)
await clickText(/Other ways to start/)
await clickText(/Three-Bed Ranch/)
await clickText(/Show it built/)
await p.waitForTimeout(30000)
await snap('built')

const poseNow = () => p.evaluate(async () => {
  const { st } = await window.__r3f(); const c = st.controls
  const t = c && c.target ? c.target.clone() : st.camera.position.clone().set(0, 0, 0)
  const d = st.camera.position.clone().sub(t); const dist = d.length()
  return { target: t.toArray(), dist, az: Math.atan2(d.x, d.z), el: Math.asin(d.y / dist) }
})
const setPose = (q) => p.evaluate(async (q) => {
  const { st } = await window.__r3f(); const c = st.controls; const T = st.camera.position.constructor
  const t = new T(...q.target); const dir = new T(Math.sin(q.az) * Math.cos(q.el), Math.sin(q.el), Math.cos(q.az) * Math.cos(q.el))
  st.camera.position.copy(t).addScaledVector(dir, q.dist); st.camera.lookAt(t)
  if (c && c.target) { c.target.copy(t); c.update() }
  if (st.invalidate) st.invalidate()
}, q)
const drift = async (n, daz) => { const q = await poseNow(); await frame(n, async (i) => { await setPose({ ...q, az: q.az + daz * ease((i + 1) / n) }) }) }
const button = (label) => p.locator(`button[aria-label^="${label}"]`).first()
const tapButton = async (label, after) => {
  const l = button(label)
  if (!(await l.count())) { note('no button', label); return false }
  const [x, y] = await centre(l)
  await tap(x, y, after)
  return true
}
const opened = () => p.evaluate(() => { const d = window.__floorplanLocalStore.getState().printDetail; return d && { kind: d.kind, mark: d.mark, title: d.title, keynotes: d.keynotes.map((k) => k.n + ' ' + k.text) } })

await setupFinger()
if (FILM) await p.evaluate(() => window.__filmStart())

// 1. The house, turning slowly.
mark('house')
await drift(48, 0.25)
// 2. Details on: the bubbles and the section lines.
mark('details-on')
await tapButton('Show detail bubbles', 10)
await drift(40, 0.15)
await snap('bubbles')
// 3. A header detail.
const header = await p.evaluate(() => [...document.querySelectorAll('button[aria-label^="Detail "]')].map((e) => e.getAttribute('aria-label')).find((l) => /header/i.test(l)))
note('header bubble', header)
mark('header')
if (header) await tapButton(header.slice(0, 20), 36)
note('opened', await opened())
await drift(60, 0.35)
await snap('header-detail')
// 4. Back, then Section A.
mark('back-1')
await tapButton('Close ', 30)
mark('section')
await tapButton('Section A', 40)
note('opened', await opened())
await drift(56, -0.12)
await snap('section-a')
// 5. Back, then any spot on a wall.
mark('back-2')
await tapButton('Close ', 30)
const spot = await p.evaluate(async () => {
  const { st, canvas } = await window.__r3f()
  const r = canvas.getBoundingClientRect()
  const rc = st.raycaster
  for (const fy of [0.55, 0.5, 0.6, 0.45, 0.65]) for (const fx of [0.5, 0.42, 0.58, 0.35, 0.65]) {
    const ndc = { x: fx * 2 - 1, y: -(fy * 2 - 1) }
    rc.setFromCamera(ndc, st.camera)
    const h = rc.intersectObjects(st.scene.children, true).find((h) => {
      let n = h.object; for (let i = 0; n && i < 4; i++) { if (n.userData?.noPick) return false; if (typeof n.userData?.info === 'string') return /stud|plate|header/i.test(n.userData.info); n = n.parent } return false
    })
    if (h) {
      // Not on a bubble.
      const sx = r.left + fx * r.width, sy = r.top + fy * r.height
      const el = document.elementFromPoint(sx, sy)
      const clear = [...document.querySelectorAll('button')].every((b) => { const q = b.getBoundingClientRect(); return q.width < 1 || sx < q.left - 30 || sx > q.right + 30 || sy < q.top - 30 || sy > q.bottom + 30 })
      if (el && el.tagName === 'CANVAS' && clear) return [sx, sy]
    }
  }
  return null
})
note('spot', spot)
mark('spot')
if (spot) await tap(spot[0], spot[1], 36)
note('opened', await opened())
await drift(60, 0.3)
await snap('spot-detail')
mark('end')
await frame(12)

note('page errors', consoleErrors)
writeFileSync(join(OUT, 'marks.json'), JSON.stringify(marks, null, 1))
if (FILM) {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(FR, '%05d.png'),
    '-vf', 'scale=1080:1920:flags=lanczos', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '14', join(OUT, 'details.mp4')])
  const all = readdirSync(FR).sort()
  for (const k of [0.1, 0.3, 0.5, 0.7, 0.9]) copyFileSync(join(FR, all[Math.floor(k * all.length)]), join(OUT, `still-${Math.round(k * 100)}.png`))
}
done()
await b.close()
