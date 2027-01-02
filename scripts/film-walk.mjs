// Film ThePrints3D's "walk the build" promo: the Three-Bed Ranch framed, the camera
// comes in through the front door, then Walk mode walks the job at eye height with
// the app's own thumbstick (film branch only, never for main).
//   node scripts/film-walk.mjs probe film   small frames, quick look at the route
//   node scripts/film-walk.mjs film film    the 24 fps clip, 1080x1920, frame by frame
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const MODE = process.argv[2] || 'probe'
const OUT = process.argv[3] || 'film'
const PROBE = MODE !== 'film'
const URL = 'http://127.0.0.1:5173/'
mkdirSync(OUT, { recursive: true })
const log = []
const note = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); log.push(s) }
const done = () => writeFileSync(join(OUT, 'log.txt'), log.join('\n'))

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await b.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: PROBE ? 1 : 3, hasTouch: true })
const p = await ctx.newPage()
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
await p.addInitScript(CLOCK)
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForTimeout(20000)
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForFunction(() => !!window.__appStore, null, { timeout: 300000 })
await p.waitForTimeout(6000)

// ── Frames and fingers ─────────────────────────────────────────
const FPS = 24
let frameNo = 0
const FR = join(OUT, '.frames')
mkdirSync(FR, { recursive: true })
const marks = []
const mark = (name) => { marks.push({ name, t: frameNo / FPS }); note('mark', name, (frameNo / FPS).toFixed(2)) }
// Two thumbs on screen: each { x, y, down, at } (at = frame it went down or up).
const thumbs = { L: null, R: null, T: null }
async function setupFingers() {
  await p.evaluate(() => {
    const mk = (id) => {
      const f = document.createElement('div')
      f.id = id
      f.style.cssText = 'position:fixed;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:rgba(255,255,255,.35);border:2px solid rgba(255,255,255,.9);box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 8px rgba(0,0,0,.45);pointer-events:none;z-index:2147483647;opacity:0;transition:none'
      document.body.appendChild(f)
      return f
    }
    const els = { L: mk('__fL'), R: mk('__fR'), T: mk('__fT') }
    window.__setFingers = (list) => { for (const [k, x, y, o, sc] of list) { const f = els[k]; f.style.left = x + 'px'; f.style.top = y + 'px'; f.style.opacity = String(o); f.style.transform = `scale(${sc})` } }
  })
}
const fingerState = () => Object.entries(thumbs).map(([k, f]) => {
  if (!f) return [k, 0, 0, 0, 1]
  const age = (frameNo - f.at) / FPS
  if (f.down) return [k, f.x, f.y, 1, age < 0.12 ? 0.8 : 0.9]
  const o = Math.max(0, 1 - age / 0.3)
  if (o <= 0) thumbs[k] = null
  return [k, f.x, f.y, o, 1]
})
async function frame(n = 1, each) {
  for (let i = 0; i < n; i++) {
    if (each) await each(i, n)
    await p.evaluate((list) => { window.__setFingers(list); window.__filmStep(1000 / 24) }, fingerState())
    await p.screenshot({ path: join(FR, `${String(frameNo).padStart(5, '0')}.png`) })
    frameNo++
  }
}
async function tap(x, y, after = 12) {
  thumbs.T = { x, y, down: true, at: frameNo }
  await frame(3)
  await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(40); await p.mouse.up()
  thumbs.T = { x, y, down: false, at: frameNo }
  await p.waitForTimeout(500)
  await frame(after)
}
const centre = async (loc) => { const bb = await loc.boundingBox(); return [bb.x + bb.width / 2, bb.y + bb.height / 2] }
const lerp = (a, b, k) => a + (b - a) * k
const ease = (k) => k * k * (3 - 2 * k)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))

// Real touches through the browser, so Walk mode reads them as thumbs.
const cdp = await ctx.newCDPSession(p)
const touching = new Map()
const touchIds = { L: 1, R: 2 }
const points = () => [...touching.entries()].map(([k, t]) => ({ x: t.x, y: t.y, id: touchIds[k], radiusX: 12, radiusY: 12, force: 1 }))
async function thumbDown(k, x, y) { touching.set(k, { x, y }); thumbs[k] = { x, y, down: true, at: frameNo }; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points() }) }
async function thumbMove(k, x, y) { touching.set(k, { x, y }); thumbs[k].x = x; thumbs[k].y = y; await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points() }) }
async function thumbsUp() {
  touching.clear()
  for (const k of ['L', 'R']) if (thumbs[k]?.down) thumbs[k] = { ...thumbs[k], down: false, at: frameNo }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

// ── The scene's own camera ─────────────────────────────────────
await p.evaluate(async () => {
  window.__r3f = async () => {
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('@react-three_fiber'))
    const fiber = await import(url)
    const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
    return { st: fiber._roots.get(canvas).store.getState(), canvas }
  }
})
const cam = () => p.evaluate(async () => {
  const { st } = await window.__r3f()
  const c = st.camera
  const q = c.quaternion
  // Yaw and pitch in the YXZ order Walk mode uses.
  const sinp = 2 * (q.w * q.x - q.y * q.z)
  const pitch = Math.asin(Math.max(-1, Math.min(1, sinp)))
  const yaw = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y))
  return { x: c.position.x, y: c.position.y, z: c.position.z, yaw, pitch }
})
const setCam = (pos, look) => p.evaluate(async ([pos, look]) => {
  const { st } = await window.__r3f(); const c = st.controls; const T = st.camera.position.constructor
  st.camera.position.set(...pos); st.camera.lookAt(new T(...look))
  if (c && c.target) { c.target.set(...look); c.update() }
  st.camera.lookAt(new T(...look))
  if (st.invalidate) st.invalidate()
}, [pos, look])

// ── Open the Three-Bed Ranch, shown built ───────────────────────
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
await p.screenshot({ path: join(OUT, 'a-built.png') })

// Walk needs a framed model in the 3D view (model ready, not the plan, not tracing).
const walkState = () => p.evaluate(async () => {
  const w = (await import('/src/store/useWalkStore.ts')).useWalkStore.getState()
  const fp = window.__floorplanLocalStore?.getState()
  const app = window.__appStore.getState()
  return { status: app.model.status, planView: fp?.planView, traceMode: fp?.traceMode, walking: w.walking, top: [...document.querySelectorAll('button[aria-label]')].map((e) => e.getAttribute('aria-label')).slice(0, 40) }
})
note('walk state', await walkState())
if (!(await p.locator('button[aria-label="Walk"]').count())) {
  // Frame it, the way a user ends drawing, if the sample is still in draw mode.
  if (await byText(/Frame it/).isVisible().catch(() => false)) { await byText(/Frame it/).evaluate((e) => e.click()); await p.waitForTimeout(20000); note('pressed Frame it') }
  note('walk state after', await walkState())
}
if (!(await p.locator('button[aria-label="Walk"]').count())) {
  await p.keyboard.press('Escape'); await p.waitForTimeout(3000)
  note('walk state after Escape', await walkState())
}

// Where the plan sits in the world: the wall framing's footprint is the plan's
// 44' x 28' rectangle (plan x = world x, plan y = world z).
const FT = 0.3048
const geo = await p.evaluate(async () => {
  const { st } = await window.__r3f()
  const T = st.camera.position.constructor
  const box = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, maxY: -Infinity }
  const layers = {}
  st.scene.updateMatrixWorld(true)
  st.scene.traverse((o) => {
    const ud = o.userData || {}
    if (ud.layer) layers[ud.layer] = (layers[ud.layer] || 0) + 1
    if (!(o.isMesh || o.isInstancedMesh) || !o.visible) return
    let n = o, framing = false
    for (let i = 0; n && i < 5; i++) { if (n.userData?.layer === 'framing' || /wall framing/i.test(n.userData?.info || '')) { framing = true; break } n = n.parent }
    if (!framing) return
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox()
    const bb = o.geometry.boundingBox.clone()
    if (o.isInstancedMesh) {
      const m = new o.matrixWorld.constructor(), tmp = bb.clone()
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); m.premultiply(o.matrixWorld); const w = tmp.copy(bb).applyMatrix4(m); box.minX = Math.min(box.minX, w.min.x); box.maxX = Math.max(box.maxX, w.max.x); box.minZ = Math.min(box.minZ, w.min.z); box.maxZ = Math.max(box.maxZ, w.max.z); box.maxY = Math.max(box.maxY, w.max.y) }
    } else {
      const w = bb.applyMatrix4(o.matrixWorld)
      box.minX = Math.min(box.minX, w.min.x); box.maxX = Math.max(box.maxX, w.max.x); box.minZ = Math.min(box.minZ, w.min.z); box.maxZ = Math.max(box.maxZ, w.max.z); box.maxY = Math.max(box.maxY, w.max.y)
    }
  })
  return { box, layers }
})
note('layers', geo.layers)
note('framing box', geo.box, 'size', +(geo.box.maxX - geo.box.minX).toFixed(2), +(geo.box.maxZ - geo.box.minZ).toFixed(2), 'want', +(44 * FT).toFixed(2), +(28 * FT).toFixed(2))
const B = geo.box
const CX = (B.minX + B.maxX) / 2, CZ = (B.minZ + B.maxZ) / 2
const W = (xFt, yFt) => [CX + (xFt - 22) * FT, CZ + (yFt - 14) * FT]
const floorY = await p.evaluate(async ([x, z]) => {
  const { st } = await window.__r3f()
  const T = st.camera.position.constructor
  const rc = new st.raycaster.constructor()
  rc.set(new T(x, 2.2, z), new T(0, -1, 0))
  rc.camera = st.camera
  const meshes = []
  st.scene.traverse((o) => { if ((o.isMesh || o.isInstancedMesh) && o.visible && !o.isLine2 && !o.isLineSegments2) meshes.push(o) })
  const h = rc.intersectObjects(meshes, false)
  return h.map((h) => [+h.point.y.toFixed(3), h.object.userData?.info || h.object.parent?.userData?.info || h.object.type])
}, W(6, 22))
note('ray down in the living room', floorY.slice(0, 6))
const FLOOR = floorY.length ? floorY[0][0] : 0
const EYE = FLOOR + 1.6

await setupFingers()
await p.evaluate(() => window.__filmStart())

// 1. The house from outside, turning a little.
mark('house')
const c0 = await cam()
const tgt0 = await p.evaluate(async () => { const { st } = await window.__r3f(); const c = st.controls; return c && c.target ? c.target.toArray() : [0, 0, 0] })
note('start camera', c0, 'target', tgt0)
{
  const d = [c0.x - tgt0[0], c0.y - tgt0[1], c0.z - tgt0[2]]
  const r = Math.hypot(d[0], d[2]), a0 = Math.atan2(d[0], d[2])
  // Swing round to the front of the house (plan y = 28 is the front, +z).
  const front = Math.atan2(W(6, 40)[0] - tgt0[0], W(6, 40)[1] - tgt0[2])
  const N = 36
  await frame(N, async (i) => {
    const k = ease((i + 1) / N)
    const a = lerp(a0, a0 + wrap(front - a0), k)
    await setCam([tgt0[0] + Math.sin(a) * r, c0.y, tgt0[2] + Math.cos(a) * r], tgt0)
  })
}
await p.screenshot({ path: join(OUT, 'b-front.png') })
// 2. In through the front door, down to eye height.
mark('in-the-door')
{
  const s = await cam()
  const P0 = [s.x, s.y, s.z]
  const [ox, oz] = W(6, 35)
  const P1 = [ox, EYE + 0.7, oz]
  const [ex, ez] = W(6, 26.4)
  const P2 = [ex, EYE, ez]
  const [ax, az] = W(6, 25.4)
  const L0 = tgt0
  const [lx, lz] = W(6, 18)
  const L1 = [lx, EYE - 0.1, lz]
  const N = 72
  await frame(N, async (i) => {
    const k = ease((i + 1) / N)
    const bz = (j) => (1 - k) * (1 - k) * P0[j] + 2 * (1 - k) * k * P1[j] + k * k * P2[j]
    const kl = ease(Math.min(1, (i + 1) / (N * 0.6)))
    await setCam([bz(0), bz(1), bz(2)], [lerp(L0[0], L1[0], kl), lerp(L0[1], L1[1], kl), lerp(L0[2], L1[2], kl)])
  })
  // Stand just inside, looking down the living room.
  await setCam(P2, [ax, EYE, az])
}
await frame(4)
await p.screenshot({ path: join(OUT, 'c-inside.png') })
// 3. Walk.
mark('walk-on')
const walkBtn = p.locator('button[aria-label="Walk"]').first()
note('walk button', await walkBtn.count())
if (!(await walkBtn.count())) { note('no Walk button, stopping'); done(); await b.close(); process.exit(1) }
await tap(...(await centre(walkBtn)), 10)
note('walking', await p.evaluate(async () => (await import('/src/store/useWalkStore.ts')).useWalkStore.getState().walking))
note('camera in walk', await cam())
await p.screenshot({ path: join(OUT, 'd-walk.png') })

// The stick: left thumb down low on the left; push it by (F, T) = forward and turn.
const STICK = 56, TH = 1.6, TURN = 1.75
const SL = [92, 500]
async function stick(F, Tn) {
  const P = Math.hypot(F, Tn)
  let dx = 0, dy = 0
  if (P > 1e-3) { const mag = Math.pow(Math.min(P, 1), 1 / TH); dx = (Tn / P) * mag * STICK; dy = (-F / P) * mag * STICK }
  if (!touching.has('L')) await thumbDown('L', SL[0], SL[1])
  await thumbMove('L', SL[0] + dx, SL[1] + dy)
}
let stuck = 0
// Walk to each point in turn, steering with the stick like a thumb would.
async function walkTo(pts, { pace = 0.55, stopAtEnd = true, name = '' } = {}) {
  let i = 0, last = null, frames = 0
  const world = pts.map(([x, y]) => W(x, y))
  while (i < world.length && frames < 24 * 30) {
    const c = await cam()
    const [wx, wz] = world[i]
    const dist = Math.hypot(wx - c.x, wz - c.z)
    const final = i === world.length - 1
    if (dist < (final ? 0.25 : 0.4)) { i++; continue }
    const want = Math.atan2(-(wx - c.x), -(wz - c.z))
    const e = wrap(want - c.yaw)
    const Tn = -clamp(2.2 * e, -0.75, 0.75)
    let F = pace * Math.max(0, 1 - Math.abs(e) / 0.9)
    if (final && stopAtEnd) F *= clamp(dist / 1.2, 0.3, 1)
    await stick(F, Tn)
    await frame(1)
    frames++
    if (last && Math.hypot(c.x - last.x, c.z - last.z) < 0.004 && F > 0.2) stuck++
    if (frames % 12 === 0) note('walk', name, i, 'at', +c.x.toFixed(2), +c.z.toFixed(2), 'yaw', +c.yaw.toFixed(2), 'to', +wx.toFixed(2), +wz.toFixed(2), 'd', +dist.toFixed(2), 'stuck', stuck)
    last = c
  }
  note('reached', name, i, 'of', world.length, 'in', frames, 'frames')
}
// Lift the left thumb, look up with the right, and back down.
async function lookUp(rad, holdFrames, inFrames = 20, outFrames = 18) {
  await thumbsUp()
  await frame(6)
  const LOOK = 0.0037
  const R0 = [262, 470]
  await thumbDown('R', ...R0)
  await frame(2)
  const dy = -rad / LOOK
  await frame(inFrames, async (i) => { const k = ease((i + 1) / inFrames); await thumbMove('R', R0[0], R0[1] + dy * k) })
  await frame(holdFrames)
  if (outFrames) await frame(outFrames, async (i) => { const k = ease((i + 1) / outFrames); await thumbMove('R', R0[0], R0[1] + dy * (1 - k)) })
  await thumbsUp()
  await frame(4)
}

// The route, in plan feet: down the living room, into the hall, along it, into bed 3.
mark('living')
await walkTo([[6, 22], [6, 18.6]], { name: 'living' })
mark('hall-header')
await lookUp(0.38, 20)
await p.screenshot({ path: join(OUT, 'e-hall-header.png') })
mark('hall')
await walkTo([[6, 15.5], [10, 15.5], [22.6, 15.5], [24, 15.5]], { name: 'hall', pace: 0.55 })
mark('bed3-turn')
await walkTo([[24, 13.6], [24, 11]], { name: 'bed3-door', pace: 0.45 })
mark('bed3')
await walkTo([[24, 6]], { name: 'bed3', pace: 0.45 })
await p.screenshot({ path: join(OUT, 'f-bed3.png') })
mark('look-up')
await lookUp(0.75, 30, 30, 0)
await p.screenshot({ path: join(OUT, 'g-ceiling.png') })
mark('end')
await frame(16)
note('stuck frames', stuck, 'page errors', consoleErrors)
writeFileSync(join(OUT, 'marks.json'), JSON.stringify(marks, null, 1))
const vf = PROBE ? 'scale=360:640' : 'scale=1080:1920:flags=lanczos'
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(FR, '%05d.png'),
  '-vf', vf, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', PROBE ? '26' : '14', join(OUT, 'walk.mp4')])
const all = readdirSync(FR).sort()
for (const k of [0.1, 0.3, 0.5, 0.7, 0.9]) copyFileSync(join(FR, all[Math.floor(k * all.length)]), join(OUT, `still-${Math.round(k * 100)}.png`))
done()
await b.close()
