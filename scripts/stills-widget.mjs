// Stills of the piece widget and back-to-the-wall placing at 360x640 (stills branch, not for main).
//   node scripts/stills-widget.mjs <url> <out> <before|after>
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [URL, OUT, KIND] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const log = []
const note = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); log.push(s) }

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2 })
p.setDefaultTimeout(300000)
p.on('pageerror', (e) => note('pageerror', e.message))
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForTimeout(20000)
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForFunction(() => !!window.__appStore, null, { timeout: 300000 })
await p.waitForTimeout(6000)

let shot = 0
const snap = async (name) => { const f = `${KIND}-${String(++shot).padStart(2, '0')}-${name}`; await p.screenshot({ path: join(OUT, `${f}.png`) }); note('snap', f) }
const click = async (re) => { const l = p.getByRole('button', { name: re }).first(); if (!(await l.count())) { note('no button', String(re)); return false } await l.click({ timeout: 30000 }); await p.waitForTimeout(2500); return true }
const tap = async (x, y) => { await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(40); await p.mouse.up(); await p.waitForTimeout(700) }
const objs = () => p.evaluate(() => window.__appStore.getState().placedObjects.map((o) => ({ id: o.id, type: o.type, x: o.x, z: o.z, rot: Math.round(o.rotationY * 180 / Math.PI), sx: o.scaleX, sz: o.scaleZ, level: o.level ?? 0 })))
// World point to screen point, through the scene's own camera.
const toScreen = (wx, wy, wz) => p.evaluate(async ([wx, wy, wz]) => {
  const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('@react-three_fiber'))
  const fiber = await import(url)
  const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
  const st = fiber._roots.get(canvas).store.getState()
  const v = new st.camera.position.constructor(wx, wy, wz).project(st.camera)
  const r = canvas.getBoundingClientRect()
  return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height }
}, [wx, wy, wz])
const screenToWorld = (sx, sy) => p.evaluate(async ([sx, sy]) => {
  const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('@react-three_fiber'))
  const fiber = await import(url)
  const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
  const st = fiber._roots.get(canvas).store.getState()
  const r = canvas.getBoundingClientRect()
  const V = st.camera.position.constructor
  const ndc = new V(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1, 0.5).unproject(st.camera)
  const dir = ndc.sub(st.camera.position).normalize()
  const t = -st.camera.position.y / dir.y
  return { x: st.camera.position.x + dir.x * t, z: st.camera.position.z + dir.z * t }
}, [sx, sy])
const railPlace = () => p.locator('button[title="Place"]').first()
const drag = async (sx, sy, tx, ty, steps = 16, out = true) => {
  await p.mouse.move(sx, sy); await p.mouse.down()
  if (out) for (let i = 1; i <= 4; i++) { await p.mouse.move(sx + 10 * i, sy); await p.waitForTimeout(50) }
  const ox = out ? 40 : 0
  for (let i = 1; i <= steps; i++) { await p.mouse.move(sx + ox + (tx - sx - ox) * i / steps, sy + (ty - sy) * i / steps); await p.waitForTimeout(60) }
}
const placeFrom = async (tab, title, tx, ty) => {
  await railPlace().click(); await p.waitForTimeout(1500)
  if (KIND === 'after') {
    await p.getByRole('tab', { name: tab }).first().click(); await p.waitForTimeout(800)
    const bb = await p.locator(`button[title="${title}"]`).first().boundingBox()
    await drag(bb.x + 30, bb.y + bb.height / 2, tx, ty)
    await p.mouse.up(); await p.waitForTimeout(1800)
  } else {
    // Main has one long list; scroll the item into view and tap it, then tap the plan.
    const row = p.locator(`button[title="${title}"]`).first()
    await row.scrollIntoViewIfNeeded(); await row.click(); await p.waitForTimeout(1500)
    await tap(tx, ty); await p.waitForTimeout(1500)
  }
}

await click(/^Launch$/i)
await click(/Draw it/i)
// Drawn the other way round (anticlockwise), the way that used to turn pieces backwards.
const P = [[90, 140], [90, 420], [300, 420], [300, 140]]
for (const [x, y] of P) await tap(x, y)
await tap(P[0][0], P[0][1])
await p.waitForTimeout(1500)
// Dropped a little way in from each wall, where a hand lets go.
await placeFrom('Bath', 'Bathtub', 200, 168)
await placeFrom('Bath', 'Toilet', 282, 300)
await placeFrom('Kitchen', 'Kitchen Counter', 190, 392)
note('placed', await objs())
await snap('three-pieces-dropped')

if (KIND === 'after') {
  const list = await objs()
  const byType = (t) => list.find((o) => o.type === t)
  const sizeOf = (o) => p.evaluate(async ([type, sx, sz]) => { const { getCatalogItem } = await import('/src/data/objectCatalog.ts'); const i = getCatalogItem(type); return { w: i.defaultW * sx, d: i.defaultD * sz } }, [o.type, o.sx, o.sz])
  // Pick a piece the way a finger does: tap it on the plan. The store pick is
  // only a fallback so the rest of the stills still come.
  const sel = async (o) => {
    const at = await toScreen(o.x, 0.4, o.z)
    await tap(at.x, at.y); await p.waitForTimeout(900)
    const got = await p.evaluate(() => window.__floorplanLocalStore.getState().selectedObjectId)
    note('tap pick', o.type, got === o.id)
    if (got !== o.id) await p.evaluate((id) => window.__floorplanLocalStore.getState().selectObjectExclusive(id), o.id)
  }
  // The toilet, picked: ring, handles, bar.
  const toilet = byType('toilet')
  await sel(toilet); await p.waitForTimeout(1500)
  await snap('toilet-widget')
  const turnBtn = p.locator('button[aria-label="Turn 90 degrees right"]')
  note('turn buttons', await turnBtn.count())
  if (await turnBtn.count()) { await turnBtn.first().click({ timeout: 20000 }); await p.waitForTimeout(1500) }
  note('toilet after turn', (await objs()).find((o) => o.id === toilet.id))
  await snap('toilet-turned-90')
  // The tub: pull its right-hand side out.
  const tub = byType('bathtub')
  await sel(tub); await p.waitForTimeout(1200)
  const ts = await sizeOf(tub)
  // Pixels per metre on screen, so the handle is found where the widget draws it.
  const o0 = await toScreen(tub.x, 0.03, tub.z), o1 = await toScreen(tub.x + 1, 0.03, tub.z)
  const k = Math.hypot(o1.x - o0.x, o1.y - o0.y)
  const th = tub.rot * Math.PI / 180, hx = ts.w / 2 + Math.max(0.14, 20 / k)
  note('px per m', k)
  const hw = { x: tub.x + hx * Math.cos(th), z: tub.z - hx * Math.sin(th) }
  const hs = await toScreen(hw.x, 0.03, hw.z)
  const far = await toScreen(tub.x + (hx + 0.4) * Math.cos(th), 0.03, tub.z - (hx + 0.4) * Math.sin(th))
  note('tub handle', hs, far)
  await drag(hs.x, hs.y, far.x, far.y, 12, false)
  await snap('tub-stretching')
  await p.mouse.up(); await p.waitForTimeout(1800)
  note('tub after stretch', (await objs()).find((o) => o.id === tub.id), await sizeOf((await objs()).find((o) => o.id === tub.id)))
  await snap('tub-stretched')
  // The counter: turn it by its ring.
  const ct = byType('kitchen-counter')
  await sel(ct); await p.waitForTimeout(1200)
  const cs = await sizeOf(ct)
  const c0 = await toScreen(ct.x, 0.03, ct.z), c1 = await toScreen(ct.x + 1, 0.03, ct.z)
  const kc = Math.hypot(c1.x - c0.x, c1.y - c0.y), gc = Math.max(0.14, 20 / kc), hitc = Math.max(0.2, 22 / kc)
  const R = Math.max(Math.hypot(cs.w, cs.d) / 2 + 0.45, Math.hypot(cs.w / 2 + gc, cs.d / 2 + gc) + hitc + 14 / kc), cth = ct.rot * Math.PI / 180
  const a = await toScreen(ct.x + R * Math.sin(cth), 0.03, ct.z + R * Math.cos(cth))
  const bpt = await toScreen(ct.x + R * Math.sin(cth + 0.6), 0.03, ct.z + R * Math.cos(cth + 0.6))
  await drag(a.x, a.y, bpt.x, bpt.y, 12, false)
  await snap('counter-turning')
  await p.mouse.up(); await p.waitForTimeout(1500)
  note('counter after turn', (await objs()).find((o) => o.id === ct.id))
  await snap('counter-turned')
}
writeFileSync(join(OUT, `${KIND}-log.txt`), log.join('\n'))
await b.close()
