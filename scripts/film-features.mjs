// Film ThePrints3D's features promo and its parts showcase (film branch, not for main).
//   node scripts/film-features.mjs probe film
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const MODE = process.argv[2] || 'probe'
const OUT = process.argv[3] || 'film'
const URL = 'http://127.0.0.1:5173/'
mkdirSync(OUT, { recursive: true })
const log = []
const note = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); log.push(s) }

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 360, height: 640 }, deviceScaleFactor: MODE === 'probe' ? 2 : 3 })
p.setDefaultTimeout(300000)
p.on('pageerror', (e) => note('pageerror', e.message))
let consoleErrors = 0
p.on('console', (m) => { if (m.type() === 'error') { consoleErrors++; if (consoleErrors < 15) note('console.error', m.text().slice(0, 300)) } })
const CLOCK = () => {
  const realNow = performance.now.bind(performance)
  const realRaf = window.requestAnimationFrame.bind(window)
  const realCancel = window.cancelAnimationFrame.bind(window)
  let manual = false, t = 0, q = [], id = 1
  performance.now = () => (manual ? t : realNow())
  window.requestAnimationFrame = (cb) => { if (!manual) return realRaf(cb); const i = id++; q.push([i, cb]); return i }
  window.cancelAnimationFrame = (i) => { if (!manual) return realCancel(i); q = q.filter((x) => x[0] !== i) }
  window.__filmStart = () => { t = realNow(); manual = true }
  window.__filmQ = () => q.length
  window.__filmStep = (ms) => {
    t += ms
    const run = q; q = []
    for (const [, cb] of run) { try { cb(t) } catch (e) { console.error(e) } }
  }
}
if (MODE !== 'probe') await p.addInitScript(CLOCK)
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForTimeout(20000)
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForFunction(() => !!window.__appStore, null, { timeout: 300000 })
await p.waitForTimeout(6000)

let shot = 0
const snap = async (name) => {
  const f = `${String(++shot).padStart(2, '0')}-${name}`
  await p.screenshot({ path: join(OUT, `${f}.png`) })
  const ctl = await p.evaluate(() => [...document.querySelectorAll('button, [role="button"], a, input, select, [role="switch"]')]
    .map((el) => { const r = el.getBoundingClientRect(); return { t: (el.innerText || el.value || '').trim().slice(0, 40), a: el.getAttribute('aria-label') || '', ti: (el.getAttribute('title') || '').slice(0, 60), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } })
    .filter((c) => c.w > 0 && c.h > 0))
  writeFileSync(join(OUT, `${f}.json`), JSON.stringify(ctl, null, 1))
  note('snap', f, ctl.length, 'controls')
}
const click = async (re, scope = p) => {
  const l = scope.getByRole('button', { name: re }).first()
  if (!(await l.count())) { note('no button', String(re)); return false }
  await l.click({ timeout: 30000 }); await p.waitForTimeout(2500); return true
}

const tap = async (x, y, hold = 40) => { await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(hold); await p.mouse.up(); await p.waitForTimeout(700) }
const railBtn = (label) => p.locator(`button[title="${label}"]`).first()
const strong = async () => {
  const dock = p.locator('section[aria-label="Describe it"]')
  if (!(await dock.count())) return null
  const btns = dock.locator('button')
  const n = await btns.count()
  const texts = []
  for (let i = 0; i < n; i++) texts.push((await btns.nth(i).innerText()).trim())
  const q = (await dock.innerText()).replace(/\s+/g, ' ').slice(0, 300)
  return { texts, q }
}
const kindCounts = async () => p.evaluate(async () => {
  const { memberKind } = await import('/src/services/memberColours.ts')
  const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('@react-three_fiber'))
  const fiber = await import(url)
  const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
  const st = fiber._roots.get(canvas).store.getState()
  const out = {}
  st.scene.traverse((o) => {
    if (!o.isMesh || !o.visible) return
    let u = null
    for (let n = o; n; n = n.parent) { if (n.userData && (n.userData.member || n.userData.info || n.userData.componentType)) { u = n.userData; break } }
    const k = u ? memberKind(u) : null
    const key = k ?? (u ? `other:${String(u.info ?? u.componentType ?? u.member).slice(0, 30)}` : 'untagged')
    out[key] = (out[key] || 0) + 1
  })
  return out
})
if (MODE === 'probe') {
  await click(/^Launch$/i)
  await click(/Draw it/i)
  const P = [[70, 120], [300, 120], [300, 330], [200, 330], [200, 240], [70, 240]]
  for (const [x, y] of P) await tap(x, y)
  await tap(P[0][0], P[0][1])
  await railBtn('Place').click(); await p.waitForTimeout(2000)
  await snap('place-open')
  await p.locator('button[title="Window"]').first().click(); await p.waitForTimeout(1500)
  await snap('window-armed')
  await tap(185, 120); await p.waitForTimeout(1500)
  await snap('window-dropped')
  if (!(await p.locator('button[title="Door"]').first().isVisible())) { await railBtn('Place').click(); await p.waitForTimeout(1500) }
  await p.locator('button[title="Door"]').first().click(); await p.waitForTimeout(1500)
  await tap(135, 240); await p.waitForTimeout(1500)
  await snap('door-dropped')
  note('openings', await p.evaluate(() => { const st = window.__appStore.getState(); return Object.keys(st).filter((k) => /object|opening|door|window/i.test(k)).slice(0, 20) }))
  const fr = p.getByRole('button', { name: /Frame it/i }).first()
  if (!(await fr.isVisible())) { await railBtn('Place').click(); await p.waitForTimeout(1500) }
  await snap('before-frame')
  await p.getByRole('button', { name: /Frame it/i }).first().click()
  await p.waitForTimeout(8000)
  await snap('framed')
  note('kinds-drawn', await kindCounts())
  await railBtn('Studs').click(); await p.waitForTimeout(2000)
  await p.getByRole('button', { name: /Name the framing/i }).first().click(); await p.waitForTimeout(5000)
  await snap('named')
  await railBtn('Studs').click(); await p.waitForTimeout(2000)
  await snap('named-closed')
  const ex = p.locator('[aria-label="Explode separation"]').first()
  const bb = await ex.boundingBox()
  note('explode box', bb)
  if (bb) { await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height - 6); await p.mouse.down(); for (let i = 1; i <= 10; i++) { await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height - 6 - (bb.height - 12) * i / 10); await p.waitForTimeout(80) } await p.mouse.up(); await p.waitForTimeout(4000); await snap('exploded') }
  const rs = p.locator('[aria-label="Reset explode"]').first(); if (await rs.count()) { await rs.click(); await p.waitForTimeout(3000) }
  await p.locator('button[aria-label="Walk"]').first().click(); await p.waitForTimeout(6000)
  await snap('walk-0')
  await p.keyboard.down('w'); await p.waitForTimeout(1500); await p.keyboard.up('w'); await p.waitForTimeout(2000)
  await snap('walk-1')
  await p.keyboard.press('Escape'); await p.waitForTimeout(2000)
  await p.locator('button[aria-label="Walk"]').first().click().catch(() => {}); await p.waitForTimeout(3000)
  await snap('after-walk')
  await p.locator('button[title^="Share a picture"]').first().click().catch((e) => note('share', e.message)); await p.waitForTimeout(4000)
  await snap('share')
  await p.goto(URL, { waitUntil: 'load' }); await p.waitForTimeout(8000)
  await click(/^Launch$/i)
  await click(/Show me a finished one/i)
  await p.waitForTimeout(15000)
  await snap('finished')
  note('kinds-finished', await kindCounts())
}


// ── Filming helpers ─────────────────────────────────────────────
const FPS = 24
let frameNo = 0
let finger = null // { x, y, at, drag }
const FR = join(OUT, '.frames')
mkdirSync(FR, { recursive: true })
const marks = []
const mark = (name) => { marks.push({ name, t: frameNo / FPS }); note('mark', name, (frameNo / FPS).toFixed(2)) }
async function setupFilm() {
  await p.evaluate(async () => {
    const { cinema } = await import('/src/cinema/cinemaRuntime.ts')
    window.__cinema = cinema
    const f = document.createElement('div')
    f.id = '__finger'
    f.style.cssText = 'position:fixed;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:rgba(255,255,255,.35);border:2px solid rgba(255,255,255,.9);box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 8px rgba(0,0,0,.45);pointer-events:none;z-index:2147483647;opacity:0;transition:none'
    document.body.appendChild(f)
    window.__setFinger = (x, y, o, sc) => { f.style.left = x + 'px'; f.style.top = y + 'px'; f.style.opacity = String(o); f.style.transform = `scale(${sc})` }
  })
}
async function r3fHelpers() {
  await p.evaluate(async () => {
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('@react-three_fiber'))
    const fiber = await import(url)
    window.__r3f = () => {
      const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
      const root = fiber._roots.get(canvas)
      return root && root.store.getState()
    }
    window.__pose = () => {
      const st = window.__r3f(); const c = st.controls
      const t = c && c.target ? c.target.clone() : st.camera.position.clone().set(0, 0, 0)
      const d = st.camera.position.clone().sub(t)
      const dist = d.length()
      return { target: t.toArray(), dist, az: Math.atan2(d.x, d.z), el: Math.asin(d.y / dist) }
    }
    window.__setPose = (pose) => {
      const st = window.__r3f(); const c = st.controls
      const T = st.camera.position.constructor
      const t = new T(...pose.target)
      const dir = new T(Math.sin(pose.az) * Math.cos(pose.el), Math.sin(pose.el), Math.cos(pose.az) * Math.cos(pose.el))
      st.camera.position.copy(t).addScaledVector(dir, pose.dist)
      st.camera.lookAt(t)
      if (c && c.target) { c.target.copy(t); c.update() }
      if (st.invalidate) st.invalidate()
    }
    window.__modelBox = () => {
      const st = window.__r3f(); const B = new (st.camera.position.constructor)()
      let min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9]
      st.scene.traverse((o) => {
        if (!o.isMesh || !o.visible || !o.geometry) return
        let u = null
        for (let n = o; n; n = n.parent) if (n.userData && (n.userData.info || n.userData.member || n.userData.componentType)) { u = n.userData; break }
        if (!u) return
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox()
        const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)
        for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], bb.min.getComponent(i)); max[i] = Math.max(max[i], bb.max.getComponent(i)) }
      })
      return { min, max }
    }
  })
}
async function frame(n = 1, each) {
  for (let i = 0; i < n; i++) {
    if (each) await each(i, n)
    const f = finger
    let o = 0, sc = 1
    if (f) {
      const age = (frameNo - f.at) / FPS
      if (f.drag) { o = 1; sc = 0.85 }
      else { o = age < 0.3 ? 1 : Math.max(0, 1 - (age - 0.3) / 0.35); sc = age < 0.12 ? 0.8 : 1 }
      if (o <= 0 && !f.drag) finger = null
    }
    await p.evaluate(([x, y, o, sc]) => { window.__setFinger(x, y, o, sc); window.__filmStep(1000 / 24) }, [f ? f.x : 0, f ? f.y : 0, o, sc])
    await p.screenshot({ path: join(FR, `${String(frameNo).padStart(5, '0')}.png`) })
    frameNo++
  }
}
async function fingerTap(x, y, after = 12) {
  finger = { x, y, at: frameNo }
  await frame(2)
  await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(40); await p.mouse.up()
  await p.waitForTimeout(400)
  await frame(after)
}
const centre = async (loc) => { const bb = await loc.boundingBox(); return [bb.x + bb.width / 2, bb.y + bb.height / 2] }
const lerp = (a, b, k) => a + (b - a) * k
const ease = (k) => k * k * (3 - 2 * k)
const angLerp = (a, b, k) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * k }
async function orbitTo(to, n) {
  const from = await p.evaluate(() => window.__pose())
  await frame(n, async (i) => {
    const k = ease((i + 1) / n)
    const pose = {
      target: from.target.map((v, j) => lerp(v, to.target ? to.target[j] : v, k)),
      dist: lerp(from.dist, to.dist ?? from.dist, k),
      az: angLerp(from.az, to.az ?? from.az, k),
      el: lerp(from.el, to.el ?? from.el, k),
    }
    await p.evaluate((pp) => window.__setPose(pp), pose)
  })
}
async function encode(name) {
  const { execFileSync } = await import('node:child_process')
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(FR, '%05d.png'),
    '-vf', 'scale=1080:1920:flags=lanczos', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '14', join(OUT, `${name}.mp4`)])
  const { copyFileSync, readdirSync } = await import('node:fs')
  const all = readdirSync(FR).sort()
  for (const k of [0.1, 0.3, 0.5, 0.7, 0.9]) copyFileSync(join(FR, all[Math.floor(k * all.length)]), join(OUT, `still-${name}-${Math.round(k * 100)}.png`))
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify(marks, null, 1))
}

if (MODE === 'features') {
  await click(/^Launch$/i)
  await p.waitForTimeout(3000)
  await setupFilm()
  await p.evaluate(() => { window.__uiSettingsStore.getState().set({ nameFraming: false }); window.__cinema.active = true; window.__filmStart() })
  mark('start')
  await frame(14)
  await fingerTap(...(await centre(p.getByRole('button', { name: /Draw it/i }).first())), 16)
  mark('drawing')
  const P = [[70, 120], [300, 120], [300, 330], [200, 330], [200, 240], [70, 240], [70, 120]]
  for (const [x, y] of P) await fingerTap(x, y, 12)
  await frame(8)
  mark('place')
  await fingerTap(...(await centre(railBtn('Place'))), 10)
  await fingerTap(...(await centre(p.locator('button[title="Window"]').first())), 10)
  await fingerTap(185, 120, 14)
  if (!(await p.locator('button[title="Door"]').first().isVisible())) await fingerTap(...(await centre(railBtn('Place'))), 10)
  await fingerTap(...(await centre(p.locator('button[title="Door"]').first())), 10)
  await fingerTap(135, 240, 16)
  if (!(await p.getByRole('button', { name: /Frame it/i }).first().isVisible())) await fingerTap(...(await centre(railBtn('Place'))), 8)
  mark('frame-it-tap')
  const fi = await centre(p.getByRole('button', { name: /Frame it/i }).first())
  finger = { x: fi[0], y: fi[1], at: frameNo }
  await frame(3)
  await p.mouse.move(...fi); await p.mouse.down(); await p.waitForTimeout(40); await p.mouse.up()
  await p.waitForTimeout(9000)
  await r3fHelpers()
  mark('framed')
  await frame(10)
  const box = await p.evaluate(() => window.__modelBox())
  note('box', box)
  const c = box.min.map((v, i) => (v + box.max[i]) / 2)
  const size = Math.max(box.max[0] - box.min[0], box.max[2] - box.min[2])
  const pose0 = await p.evaluate(() => window.__pose())
  note('pose0', pose0)
  mark('orbit')
  await orbitTo({ target: [c[0], box.min[1] + (box.max[1] - box.min[1]) * 0.35, c[2]], dist: size * 2.3, az: pose0.az + 0.9, el: 0.62 }, 84)
  mark('names')
  // Nameplates stay off (Mitchell, Dec 25): the Studs panel's colour key instead.
  await p.evaluate(() => window.__uiSettingsStore.getState().set({ nameFraming: false }))
  await fingerTap(...(await centre(railBtn('Studs'))), 30)
  await fingerTap(...(await centre(railBtn('Studs'))), 6)
  const pose1 = await p.evaluate(() => window.__pose())
  await orbitTo({ az: pose1.az + 0.35, dist: pose1.dist * 0.8, el: 0.5 }, 48)
  mark('explode')
  const ex = p.locator('[aria-label="Explode separation"]').first()
  const bb = await ex.boundingBox()
  const x = bb.x + bb.width / 2, y0 = bb.y + bb.height - 8, y1 = bb.y + 8
  finger = { x, y: y0, at: frameNo, drag: true }
  await frame(2)
  await p.mouse.move(x, y0); await p.mouse.down()
  await frame(24, async (i, n) => { const y = lerp(y0, y1, ease((i + 1) / n)); finger.y = y; await p.mouse.move(x, y) })
  await p.mouse.up(); finger.drag = false; finger.at = frameNo
  const pose2 = await p.evaluate(() => window.__pose())
  await orbitTo({ az: pose2.az + 0.3, dist: pose2.dist * 2.0, el: 0.8 }, 36)
  mark('reset')
  await fingerTap(...(await centre(p.locator('[aria-label="Reset explode"]').first())), 6)
  const pose3 = await p.evaluate(() => window.__pose())
  await orbitTo({ az: pose3.az + 0.45, el: 0.55, dist: pose3.dist * 0.85 }, 72)
  mark('end')
  await encode('features')
}

if (MODE === 'parts') {
  await click(/^Launch$/i)
  await click(/Show me a finished one/i)
  await p.waitForTimeout(20000)
  await setupFilm()
  await r3fHelpers()
  await p.evaluate(() => { window.__cinema.active = true; window.__cinema.cleanPlate = true; window.__uiSettingsStore.getState().set({ nameFraming: false }) })
  await p.addStyleTag({ content: 'body * { visibility: hidden !important } canvas { visibility: visible !important }' })
  await p.waitForTimeout(3000)
  await p.evaluate(() => window.__filmStart())
  await frame(2)
  // Every tagged mesh, sorted into the showcase groups by what the app calls it.
  const SHOW = [
    ['slab', 'Concrete slab', 'info', 'Concrete slab'],
    ['bolt', 'Anchor bolt', 'info', 'anchor bolt'],
    ['gasket', 'Sill gasket', 'info', 'Sill gasket'],
    ['plate', 'Plates', 'kind', 'plate'],
    ['stud', 'Stud', 'kind', 'stud'],
    ['pack', 'Stud packs · L · T', 'kind', 'pack'],
    ['blocking', 'Blocking', 'kind', 'blocking'],
    ['king', 'King stud', 'kind', 'king'],
    ['jack', 'Jack stud', 'kind', 'jack'],
    ['header', 'Header', 'kind', 'header'],
    ['sill', 'Sill', 'kind', 'sill'],
    ['cripple', 'Short stud', 'kind', 'cripple'],
    ['joist', 'Floor joist', 'kind', 'joist'],
    ['hanger', 'Joist hanger', 'info', 'Joist hanger'],
    ['beam', 'Beam (LVL)', 'kind', 'beam'],
    ['subfloor', 'Subfloor · 3/4" ply', 'info', 'Subfloor'],
    ['stairs', 'Stairs', 'info', 'Stairs'],
    ['ctie', 'Ceiling / rafter tie', 'info', 'Ceiling/rafter tie'],
    ['rafter', 'Rafter · 2x8 · 6:12', 'info', 'Rafter'],
    ['collar', 'Collar tie', 'info', 'Collar tie'],
    ['ridge', 'Ridge board · 2x10', 'info', 'Ridge board'],
    ['lookout', 'Lookout', 'info', 'Lookout'],
    ['sheathing', 'Roof sheathing · 1/2" OSB', 'info', 'Roof sheathing'],
    ['felt', 'Underlayment · #15 felt', 'info', 'Underlayment'],
    ['shingles', 'Asphalt shingles', 'info', 'shingle'],
    ['siding', 'Fiber-cement lap siding', 'info', 'siding'],
    ['trim', 'Trim and flashing', 'info', 'casing|Corner board|Fascia|Soffit|Frieze|Rake|Eave return|flashing'],
    ['window', 'Window', 'info', '^Window'],
    ['door', 'Door', 'info', '^Door'],
  ]
  const counts = await p.evaluate(async (SHOW) => {
    const { memberKind } = await import('/src/services/memberColours.ts')
    const st = window.__r3f()
    const T = st.camera.position.constructor
    let G = null
    const groups = {}
    const all = []
    st.scene.traverse((o) => {
      if (!o.isMesh || !o.visible) return
      let u = null
      for (let n = o; n; n = n.parent) if (n.userData && (n.userData.info || n.userData.member || n.userData.componentType)) { u = n.userData; break }
      const info = u ? String(u.info ?? u.componentType ?? '') : ''
      const kind = u ? memberKind(u) : null
      let g = null
      for (const [id, , by, m] of SHOW) {
        if (by === 'kind' && kind === m) { g = id; break }
        if (by === 'info' && info && new RegExp(m, 'i').test(info) && !kind) { g = id; break }
      }
      o.userData.__orig = o.material
      o.userData.__group = g
      if (!G && o.material && !Array.isArray(o.material) && o.material.color && !o.material.map) {
        G = o.material.clone(); G.map = null; G.color.set(0x9fb4d0); G.emissive && G.emissive.set(0x000000)
        G.transparent = true; G.opacity = 0.06; G.depthWrite = false; G.needsUpdate = true
      }
      all.push(o)
      if (g) groups[g] = (groups[g] || 0) + 1
    })
    window.__showAll = all
    window.__ghostType = G ? G.type : 'none'
    window.__ghostMat = G
    const ghosts = new Map()
    const ghostOf = (m) => {
      if (Array.isArray(m)) return m.map(ghostOf)
      if (!m) return m
      let g = ghosts.get(m)
      if (!g) { g = m.clone(); g.transparent = true; g.opacity = 0.07; g.depthWrite = false; g.needsUpdate = true; ghosts.set(m, g) }
      return g
    }
    window.__mode = 'ghost'
    window.__show = (id) => {
      for (const o of window.__showAll) {
        const on = id === '*' || o.userData.__group === id
        if (window.__mode === 'ghost') { o.visible = true; o.material = on ? o.userData.__orig : ghostOf(o.userData.__orig) }
        else { o.material = o.userData.__orig; o.visible = on }
      }
      if (st.invalidate) st.invalidate()
    }
    return groups
  }, SHOW)
  note('groups', counts, await p.evaluate(() => window.__ghostType))
  const box = await p.evaluate(() => window.__modelBox())
  const c = box.min.map((v, i) => (v + box.max[i]) / 2)
  const r = Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]) / 2
  const fit = await p.evaluate((r) => { const st = window.__r3f(); const v = st.camera.fov * Math.PI / 180; const h = 2 * Math.atan(Math.tan(v / 2) * st.camera.aspect); return r / Math.sin(Math.min(v, h) / 2) }, r)
  note('fit', { c, r, fit })
  let az = 0.6
  const EL = 0.42, AZS = (6 * Math.PI / 180) / FPS
  const cam = async () => { az += AZS; await p.evaluate((pp) => window.__setPose(pp), { target: c, dist: fit * 1.02, az, el: EL }) }
  await p.evaluate(() => window.__show('*'))
  mark('whole')
  await frame(36, cam)
  let checked = false
  for (const [id, label] of SHOW) {
    if (!counts[id]) continue
    await p.evaluate((id) => window.__show(id), id)
    if (!checked) {
      checked = true
      const before = consoleErrors
      await frame(1, cam)
      await p.screenshot({ path: join(OUT, 'dbg-first-show.png') })
      if (consoleErrors > before) { note('ghost failed, using visibility'); await p.evaluate((id) => { window.__mode = 'vis'; window.__show(id) }, id) }
    }
    mark(`part:${label}`)
    await frame(26, cam)
  }
  await p.evaluate(() => window.__show('*'))
  mark('all')
  await frame(72, cam)
  mark('end')
  await encode('parts')
}
writeFileSync(join(OUT, 'log.txt'), log.join('\n'))
await b.close()
