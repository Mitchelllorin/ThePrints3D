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
const P = [[90, 140], [300, 140], [300, 420], [90, 420]]
for (const [x, y] of P) await tap(x, y)
await tap(P[0][0], P[0][1])
await p.waitForTimeout(1500)
note('state', await p.evaluate(() => { const f = window.__floorplanLocalStore.getState(); return { planView: f.planView, traceMode: f.traceMode, layer: f.activeTraceLayer } }))
await snap('room')

const groups = await p.evaluate(async () => (await import('/src/data/placeGroups.ts')).PLACE_GROUPS.map((g) => ({ tab: g.tab, types: g.types })))
const extra = { tab: 'Ceiling and wall', types: ['ceiling-light', 'recessed-light', 'exhaust-fan', 'duplex-outlet', 'switch', 'supply-register'] }
const railPlace = () => p.locator('button[title="Place"]').first()
const wallSpots = [[150, 142], [250, 142], [298, 250], [92, 250], [200, 418]]
const report = async () => p.evaluate(async () => {
  const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('@react-three_fiber'))
  const fiber = await import(url)
  const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
  const st = fiber._roots.get(canvas).store.getState()
  const V = st.camera.position.constructor
  const objs = window.__appStore.getState().placedObjects
  const visibleChain = (o) => { for (let n = o; n; n = n.parent) if (!n.visible) return false; return true }
  const nodes = []
  st.scene.traverse((n) => { if (n.userData?.pick?.key) nodes.push(n) })
  return objs.map((o) => {
    const mine = nodes.filter((n) => n.userData.pick.key === `object:${o.id}`)
    const shown = mine.filter(visibleChain)
    let meshes = 0, maxY = -1e9, minY = 1e9
    const v = new V()
    for (const n of shown) n.traverse((m) => { if (m.isMesh && visibleChain(m) && m.geometry) { meshes++; m.geometry.computeBoundingBox?.(); const bb = m.geometry.boundingBox; if (bb) { v.set(0, bb.max.y, 0).applyMatrix4(m.matrixWorld); maxY = Math.max(maxY, v.y); v.set(0, bb.min.y, 0).applyMatrix4(m.matrixWorld); minY = Math.min(minY, v.y) } } })
    const c = new V(o.x, 0, o.z).project(st.camera)
    return { type: o.type, level: o.level ?? 0, inScene: mine.length, shown: shown.length, meshes, y: meshes ? [+minY.toFixed(2), +maxY.toFixed(2)] : null, screen: [Math.round((c.x + 1) / 2 * 360), Math.round((1 - c.y) / 2 * 640)] }
  })
})
for (const g of [...groups, extra]) {
  await p.evaluate(() => window.__appStore.setState({ placedObjects: [] }))
  let wi = 0, gi = 0
  for (const t of g.types) {
    const opening = g.tab === 'Doors'
    let x, y
    if (opening) { [x, y] = wallSpots[wi++ % wallSpots.length] } else { const c = gi % 3, r = Math.floor(gi / 3); x = 130 + c * 65; y = 190 + r * 65; gi++ }
    const before = await p.evaluate(() => window.__appStore.getState().placedObjects.length)
    await p.evaluate((t) => window.__floorplanLocalStore.getState().armPlaceExclusive(t), t)
    await p.waitForTimeout(400)
    await tap(x, y)
    await p.waitForTimeout(600)
    await p.evaluate(() => window.__floorplanLocalStore.getState().armPlaceExclusive(null))
    const after = await p.evaluate(() => window.__appStore.getState().placedObjects.length)
    if (after === before) note('not placed', t, x, y)
  }
  await p.keyboard.press('Escape').catch(() => {})
  await p.waitForTimeout(1500)
  note('tab', g.tab, await p.evaluate(() => { const f = window.__floorplanLocalStore.getState(); return { planView: f.planView, traceMode: f.traceMode } }))
  for (const r of await report()) note('obj', r)
  await snap(`tab-${g.tab.replace(/\W+/g, '-')}`)
}
writeFileSync(join(OUT, `${KIND}-log.txt`), log.join('\n'))
await b.close()
