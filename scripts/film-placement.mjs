// Film ThePrints3D's placement promo: a kitchen placed with the Place picker and
// the piece widget (film branch only, never for main).
//   node scripts/film-placement.mjs probe film   stills and a log of every step
//   node scripts/film-placement.mjs film film    the 24 fps clip, frame by frame
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const MODE = process.argv[2] || 'probe'
const OUT = process.argv[3] || 'film'
const FILM = MODE === 'film'
const ZOOMS = Number(process.argv[4] ?? 3)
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
const toScreen = (wx, wz, wy = 0.03) => p.evaluate(async ([wx, wy, wz]) => {
  const { st, canvas } = await window.__r3f()
  const v = new st.camera.position.constructor(wx, wy, wz).project(st.camera)
  const r = canvas.getBoundingClientRect()
  return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height]
}, [wx, wy, wz])
const toWorld = (sx, sy) => p.evaluate(async ([sx, sy]) => {
  const { st, canvas } = await window.__r3f()
  const r = canvas.getBoundingClientRect()
  const V = st.camera.position.constructor
  const ndc = new V(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1, 0.5).unproject(st.camera)
  const dir = ndc.sub(st.camera.position).normalize()
  const t = -st.camera.position.y / dir.y
  return { x: st.camera.position.x + dir.x * t, z: st.camera.position.z + dir.z * t }
}, [sx, sy])
const objs = () => p.evaluate(async () => {
  const { getCatalogItem } = await import('/src/data/objectCatalog.ts')
  return window.__appStore.getState().placedObjects.map((o) => { const i = getCatalogItem(o.type); return { id: o.id, type: o.type, x: +o.x.toFixed(3), z: +o.z.toFixed(3), rot: Math.round((o.rotationY ?? 0) * 180 / Math.PI), w: +((i?.defaultW ?? 1) * (o.scaleX ?? 1)).toFixed(3), d: +((i?.defaultD ?? 1) * (o.scaleZ ?? 1)).toFixed(3) } })
})
const picked = () => p.evaluate(() => { const s = window.__floorplanLocalStore?.getState(); return s ? { sel: s.selectedObjectId ?? null, edit: s.editSelected ?? null } : null })
const pxPerM = async (x, z) => { const a = await toScreen(x, z), c = await toScreen(x + 1, z); return Math.hypot(c[0] - a[0], c[1] - a[1]) }

// ── The Place column ──────────────────────────────────────────
const railPlace = () => p.locator('button[title="Place"]').first()
async function placeOpen(tab) {
  if (!(await p.getByRole('tab', { name: tab }).first().isVisible().catch(() => false))) await tap(...(await centre(railPlace())), 8)
  const t = p.getByRole('tab', { name: tab }).first()
  if ((await t.getAttribute('aria-selected')) !== 'true') await tap(...(await centre(t)), 8)
}
// Press an item and pull it out sideways onto the plan, the way a thumb does it.
async function dragIn(tab, title, tx, ty, legs = [6, 16]) {
  await placeOpen(tab)
  const bb = await p.locator(`button[title="${title}"]`).first().boundingBox()
  const sx = bb.x + 34, sy = bb.y + bb.height / 2
  await drag([[sx, sy], [sx + 44, sy], [tx, ty]], legs, 3, 12)
  const list = await objs()
  note('dropped', title, list[list.length - 1], 'picked', await picked())
  return list[list.length - 1]
}
// Tap a piece on the plan to pick it.
async function pick(o, after = 10) {
  const at = await toScreen(o.x, o.z, 0.4)
  await tap(at[0], at[1], after)
  const got = await picked()
  note('pick', o.type, got)
  if (got?.sel !== o.id) await p.evaluate((id) => window.__floorplanLocalStore.getState().selectObjectExclusive(id), o.id)
}
// Where the widget draws its parts, from the same sums as PlacedObjectsLayer's widgetGeom.
async function geom(o) {
  const k = await pxPerM(o.x, o.z)
  const px = (n) => n / Math.max(k, 1e-3)
  const gap = Math.max(0.14, px(20)), hit = Math.max(0.2, px(22))
  const hx = o.w / 2 + gap, hz = o.d / 2 + gap
  const reach = Math.hypot(hx, hz)
  const R = Math.max(Math.hypot(o.w, o.d) / 2 + 0.45, reach + hit + px(14))
  const th = o.rot * Math.PI / 180
  // Local x (the width) runs (cos, -sin) in world x/z; the front (local z) runs (sin, cos).
  const at = (lx, lz) => [o.x + lx * Math.cos(th) + lz * Math.sin(th), o.z - lx * Math.sin(th) + lz * Math.cos(th)]
  return { k, hx, hz, R, th, at }
}

// ════════════════════════════════════════════════════════════════
const launch = p.getByRole('button', { name: /^Launch$/i }).first()
if (await launch.count()) { await launch.click(); await p.waitForTimeout(3000) }
await setupFinger()
if (FILM) await p.evaluate(() => window.__filmStart())
mark('start')
await frame(10)
await tap(...(await centre(p.getByRole('button', { name: /Draw it/i }).first())), 14)
await snap('draw-it')
mark('draw')
// Closer in first, so a kitchen-sized room fills the screen.
const zoomIn = p.locator('button[aria-label="Zoom in"], button[title="Zoom in"]').first()
note('zoom button', await zoomIn.count())
note('px per m before zoom', await pxPerM(0, 0))
for (let i = 0; i < ZOOMS; i++) {
  if (await zoomIn.count()) await tap(...(await centre(zoomIn)), 6)
  else { const plus = p.getByRole('button', { name: /^\+$|zoom in/i }).first(); if (await plus.count()) await tap(...(await centre(plus)), 6) }
  note('px per m after zoom', i + 1, await pxPerM(0, 0))
}
await snap('zoomed')
// One room, drawn by its corners.
const C = [[96, 168], [302, 168], [302, 456], [96, 456]]
for (const [x, y] of C) await tap(x, y, 7)
await tap(C[0][0], C[0][1], 14)
await snap('room-drawn')
const W = []
for (const c of C) W.push(await toWorld(...c))
note('room corners in metres', W.map((w) => [+w.x.toFixed(2), +w.z.toFixed(2)]))
const left = Math.min(...W.map((w) => w.x)), right = Math.max(...W.map((w) => w.x))
const top = Math.min(...W.map((w) => w.z)), bottom = Math.max(...W.map((w) => w.z))
note('room', { width: +(right - left).toFixed(2), depth: +(bottom - top).toFixed(2) })
const ext = (o) => { const t = o.rot * Math.PI / 180; return { ex: Math.abs(o.w * Math.cos(t)) + Math.abs(o.d * Math.sin(t)), ez: Math.abs(o.w * Math.sin(t)) + Math.abs(o.d * Math.cos(t)) } }
// A tap on open floor puts the piece down. The tap is shown; the store is told
// as well, because a tap on the plan in Draw It can start a wall.
const clearPick = async (after = 8) => {
  const [x, y] = await toScreen((left + right) / 2 + 0.9, bottom - 0.7)
  finger = { x, y, at: frameNo }
  await frame(2)
  await p.evaluate(() => {
    const s = window.__floorplanLocalStore.getState()
    s.setDrawEditing?.(false); s.setEditSelected?.(null); s.setSelectedObjectId?.(null); s.closeAllPanels?.()
  })
  await frame(after)
  note('after clear', await picked(), 'Frame it visible', await p.getByRole('button', { name: /Frame it/i }).first().isVisible().catch(() => false))
}

// 1. The counter, dropped short of the back wall: it goes flush.
mark('counter')
const counter = await dragIn('Kitchen', 'Kitchen Counter', ...(await toScreen(left + 0.985 + 1.2, top + 0.7)))
await snap('counter-dropped')
// 2. The fridge, into the corner beside it.
mark('fridge')
const fridge = await dragIn('Kitchen', 'Refrigerator', ...(await toScreen(left + 0.53, top + 0.25)))
await snap('fridge-dropped')
note('fridge now', (await objs()).find((o) => o.id === fridge.id))
// 3. Stretch the counter along the run, leaving room for the range.
mark('stretch')
let c1 = (await objs()).find((o) => o.id === counter.id)
await pick(c1, 8)
await snap('counter-picked')
let g = await geom(c1)
const want = right - 0.075 - 0.76 - 0.01
const hR = await toScreen(...g.at(g.hx, 0)), hRto = await toScreen(...g.at(g.hx + (want - (c1.x + c1.w / 2)), 0))
const wantW = want - (c1.x - c1.w / 2)
// The bar's live readout ("9' 5" × 2' 0""), so the finger keeps going until the run is filled.
const readW = () => p.evaluate(() => {
  const el = [...document.querySelectorAll('*')].find((n) => n.childElementCount === 0 && /^\s*\d+' ?\d*"?\s*×/.test(n.textContent || ''))
  if (!el) return null
  const m = el.textContent.match(/(\d+)'\s*(\d+)?/)
  return m ? (Number(m[1]) * 12 + Number(m[2] || 0)) * 0.0254 : null
})
await drag([hR, hRto], [18], 4, 10, async () => {
  const dx = hRto[0] - hR[0], dy = hRto[1] - hR[1], L = Math.hypot(dx, dy) || 1
  let at = [...hRto]
  for (let i = 0; i < 40; i++) {
    const w = await readW()
    if (i === 0) note('readout at end of path', w, 'want', wantW)
    if (w != null && w >= wantW - 0.03) break
    at = [at[0] + 3 * dx / L, at[1] + 3 * dy / L]
    finger.x = at[0]; finger.y = at[1]
    await p.mouse.move(...at)
    await frame(1)
  }
  note('readout before letting go', await readW())
  await snap('counter-stretching')
})
c1 = (await objs()).find((o) => o.id === counter.id)
note('counter after stretch', c1, 'right end', c1.x + c1.w / 2, 'wanted', want)
await snap('counter-stretched')
await clearPick()
await snap('cleared')
// 4. The range, at the end of the run.
mark('stove')
const stove = await dragIn('Kitchen', 'Range / Stove', ...(await toScreen(Math.max(c1.x + c1.w / 2 + 0.39, right - 0.47), top + 0.25)))
await snap('stove-dropped')
note('stove now', (await objs()).find((o) => o.id === stove.id))
// 5. A counter near the side wall: it turns its back to the wall by itself.
mark('side')
const side = await dragIn('Kitchen', 'Kitchen Counter', ...(await toScreen(right - 0.5, top + 2.0)))
await snap('side-dropped')
// 6. The island, in the open floor, then turned by its ring.
mark('island')
const island = await dragIn('Kitchen', 'Kitchen Counter', ...(await toScreen((left + right) / 2 - 0.1, top + (bottom - top) * 0.6)))
await snap('island-dropped')
let is = (await objs()).find((o) => o.id === island.id)
await pick(is, 8)
g = await geom(is)
mark('turn')
const ring = []
for (let a = 0; a <= 90; a += 15) ring.push(await toScreen(...g.at(g.R * Math.sin(-a * Math.PI / 180), g.R * Math.cos(-a * Math.PI / 180))))
await drag(ring, ring.slice(1).map(() => 5), 4, 10, () => snap('island-turning'))
is = (await objs()).find((o) => o.id === island.id)
note('island after turn', is)
await snap('island-turned')
mark('pieces-done')
note('all pieces', await objs())
await clearPick(16)
await snap('before-frame-it')
// 7. Frame it, and look at the kitchen in 3D.
mark('frame-it')
const fi = p.getByRole('button', { name: /Frame it/i }).first()
if (!(await fi.isVisible().catch(() => false))) { note('Frame it not visible'); await snap('no-frame-it') }
else {
  const [fx, fy] = await centre(fi)
  finger = { x: fx, y: fy, at: frameNo }
  await frame(3)
  await p.mouse.move(fx, fy); await p.mouse.down(); await p.waitForTimeout(40); await p.mouse.up()
  await p.waitForTimeout(9000)
  mark('framed')
  await frame(10)
  await snap('framed')
  // Swing round the kitchen.
  const pose = () => p.evaluate(async () => {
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
  const p0 = await pose()
  note('pose after framing', p0)
  const mid = [(left + right) / 2, 0.5, (top + bottom) / 2]
  const to = { target: mid, dist: Math.max(right - left, bottom - top) * 1.75, az: p0.az + 0.6, el: 1.0 }
  const N = 96
  await frame(N, async (i) => {
    const k = ease((i + 1) / N)
    await setPose({ target: p0.target.map((v, j) => lerp(v, to.target[j], k)), dist: lerp(p0.dist, to.dist, k), az: lerp(p0.az, to.az, k), el: lerp(p0.el, to.el, k) })
  })
  await snap('kitchen-3d')
  const M = 60
  await frame(M, async (i) => { await setPose({ ...to, az: to.az + 0.35 * ease((i + 1) / M) }) })
  await snap('kitchen-3d-end')
  mark('end')
}
note('page errors', consoleErrors)
writeFileSync(join(OUT, 'marks.json'), JSON.stringify(marks, null, 1))
if (FILM) {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(FR, '%05d.png'),
    '-vf', 'scale=1080:1920:flags=lanczos', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '14', join(OUT, 'placement.mp4')])
  const all = readdirSync(FR).sort()
  for (const k of [0.1, 0.3, 0.5, 0.7, 0.9]) copyFileSync(join(FR, all[Math.floor(k * all.length)]), join(OUT, `still-${Math.round(k * 100)}.png`))
}
done()
await b.close()
