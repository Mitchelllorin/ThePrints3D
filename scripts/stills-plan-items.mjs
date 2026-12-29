// Places every Place item on the Draw It plan and reports which ones draw (stills branch, not for main).
//   node scripts/stills-plan-items.mjs <url> <out> <before|after>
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
const tap = async (x, y) => { await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(60); await p.mouse.up(); await p.waitForTimeout(700) }

await click(/^Launch$/i)
await click(/Draw it/i)
const P = [[60, 120], [330, 120], [330, 560], [60, 560]]
for (const [x, y] of P) await tap(x, y)
await tap(P[0][0], P[0][1])
await p.waitForTimeout(1500)
note('state', await p.evaluate(() => { const f = window.__floorplanLocalStore.getState(); return { planView: f.planView, traceMode: f.traceMode, layer: f.activeTraceLayer } }))

const groups = await p.evaluate(async () => (await import('/src/data/placeGroups.ts')).PLACE_GROUPS.map((g) => ({ tab: g.tab, types: g.types })))
const types = groups.flatMap((g) => g.types)
// Furniture on a grid inside the room; doors and windows on the walls.
const wallSpots = [[120, 120], [200, 120], [280, 120], [60, 250], [330, 250]]
let wi = 0, gi = 0
for (const t of types) {
  const opening = groups[0].types.includes(t)
  let x, y
  if (opening) { [x, y] = wallSpots[wi++ % wallSpots.length] } else { const c = gi % 5, r = Math.floor(gi / 5); x = 95 + c * 52; y = 165 + r * 50; gi++ }
  const before = await p.evaluate(() => window.__appStore.getState().placedObjects.length)
  await p.evaluate((t) => window.__floorplanLocalStore.getState().armPlaceExclusive(t), t)
  await p.waitForTimeout(300)
  await tap(x, y)
  await p.waitForTimeout(500)
  // A stair or ramp may ask more; let go of anything still armed.
  await p.evaluate(() => window.__floorplanLocalStore.getState().armPlaceExclusive(null))
  const after = await p.evaluate(() => window.__appStore.getState().placedObjects.length)
  if (after === before) note('not placed', t)
}
await p.waitForTimeout(2500)
await snap('all-placed')

// For each placed object: is it in a visible group in the scene, and is it on top at its own centre?
const report = await p.evaluate(async () => {
  const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('@react-three_fiber'))
  const fiber = await import(url)
  const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
  const st = fiber._roots.get(canvas).store.getState()
  const THREE = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/three\.js|three_build|node_modules\/\.vite\/deps\/three\.js/.test(n)) ?? '/node_modules/.vite/deps/three.js')
  const objs = window.__appStore.getState().placedObjects
  const visibleChain = (o) => { for (let n = o; n; n = n.parent) if (!n.visible) return false; return true }
  const nodes = []
  st.scene.traverse((n) => { const k = n.userData?.pick?.key; if (k) nodes.push(n) })
  const rc = new THREE.Raycaster()
  const out = []
  for (const o of objs) {
    const mine = nodes.filter((n) => n.userData.pick.key === `object:${o.id}`)
    const shown = mine.filter(visibleChain)
    let meshes = 0
    const box = new THREE.Box3()
    for (const n of shown) n.traverse((m) => { if (m.isMesh && visibleChain(m)) { meshes++; box.expandByObject(m) } })
    let top = null, screen = null
    if (!box.isEmpty()) {
      const c = box.getCenter(new THREE.Vector3())
      const v = c.clone().project(st.camera)
      screen = { x: Math.round((v.x + 1) / 2 * 360), y: Math.round((1 - v.y) / 2 * 640), z: +v.z.toFixed(3) }
      rc.setFromCamera(new THREE.Vector2(v.x, v.y), st.camera)
      const hits = rc.intersectObjects(st.scene.children, true).filter((h) => visibleChain(h.object) && h.object.material && (h.object.material.opacity ?? 1) > 0.05 && h.object.material.visible !== false)
      const h = hits[0]
      if (h) { let k = null; for (let n = h.object; n; n = n.parent) if (n.userData?.pick?.key) { k = n.userData.pick.key; break } top = { mine: k === `object:${o.id}`, name: h.object.name || h.object.type, key: k, y: +h.point.y.toFixed(3), layer: h.object.userData?.layer } }
      out.push({ type: o.type, nodes: mine.length, shown: shown.length, meshes, boxY: [+box.min.y.toFixed(2), +box.max.y.toFixed(2)], screen, top })
    } else out.push({ type: o.type, nodes: mine.length, shown: shown.length, meshes })
  }
  return { camera: { type: st.camera.type, y: +st.camera.position.y.toFixed(2), near: st.camera.near, far: st.camera.far }, out }
})
note('camera', report.camera)
for (const r of report.out) note('obj', r)
writeFileSync(join(OUT, `${KIND}-log.txt`), log.join('\n'))
await b.close()
