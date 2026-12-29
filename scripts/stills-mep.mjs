// Stills of the one MEP system at 360x640 (stills branch, not for main).
//   node scripts/stills-mep.mjs <url> <out> <tag>
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [URL, OUT, KIND] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const log = []
const note = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); log.push(s) }
const save = () => writeFileSync(join(OUT, `${KIND}-log.txt`), log.join('\n'))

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
const snap = async (name) => { const f = `${KIND}-${String(++shot).padStart(2, '0')}-${name}`; await p.screenshot({ path: join(OUT, `${f}.png`) }); note('snap', f); save() }
const click = async (re) => { const l = p.getByRole('button', { name: re }).first(); if (!(await l.count())) { note('no button', String(re)); return false } try { await l.click({ timeout: 20000 }) } catch (e) { note('click failed', String(re), e.message.slice(0, 120)); return false } await p.waitForTimeout(2500); return true }
const tap = async (x, y) => { await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(40); await p.mouse.up(); await p.waitForTimeout(700) }
const dump = async (label) => {
  const items = await p.evaluate(() => [...document.querySelectorAll('button,[role=tab]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight }).map((e) => { const r = e.getBoundingClientRect(); return `${(e.innerText || e.getAttribute('aria-label') || e.title || '').replace(/\s+/g, ' ').trim().slice(0, 40)} [${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}]` }))
  note('BUTTONS', label, items)
}
const state = async (label) => note('STATE', label, await p.evaluate(() => {
  const s = window.__appStore.getState(); const c = {}
  for (const o of s.placedObjects) c[o.type] = (c[o.type] || 0) + 1
  const d = s.drawings.find((x) => x.id === s.floorplanOverlay.drawingId) ?? s.drawings[0]
  const short = (l) => `${l.elementType} ${l.size} ${l.x1},${l.y1}>${l.x2},${l.y2} ${l.band ?? ''} off ${l.y1OffM ?? ''}/${l.y2OffM ?? ''} h ${l.h1M ?? ''}/${l.h2M ?? ''}`
  return { objects: c, px: s.placedObjects.map((o) => `${o.type}@${Math.round(o.pxX ?? -1)},${Math.round(o.pxY ?? -1)}`), walls: d?.parsedWalls?.map((w) => `${Math.round(w.x1)},${Math.round(w.y1)}>${Math.round(w.x2)},${Math.round(w.y2)}`), plumbing: s.plumbingLines.map(short), electrical: s.electricalLines.slice(0, 12).map(short), electricalCount: s.electricalLines.length, hvac: s.hvacLines.map(short) }
}))
const drag = async (sx, sy, tx, ty, steps = 16) => {
  await p.mouse.move(sx, sy); await p.mouse.down()
  for (let i = 1; i <= 4; i++) { await p.mouse.move(sx + 10 * i, sy); await p.waitForTimeout(50) }
  for (let i = 1; i <= steps; i++) { await p.mouse.move(sx + 40 + (tx - sx - 40) * i / steps, sy + (ty - sy) * i / steps); await p.waitForTimeout(60) }
  await p.mouse.up(); await p.waitForTimeout(1800)
}
const railPlace = () => p.locator('button[title="Place"]').first()
const placeOpen = async () => (await p.locator('[role=tablist][aria-label="What to place"]').count()) > 0
const openPlace = async () => { for (let i = 0; i < 3 && !(await placeOpen()); i++) { await railPlace().click(); await p.waitForTimeout(1500) } }
const closePlace = async () => { for (let i = 0; i < 3 && (await placeOpen()); i++) { await railPlace().click(); await p.waitForTimeout(1200) } }
const placeFrom = async (tab, title, tx, ty) => {
  await openPlace()
  const t = p.getByRole('tab', { name: tab }).first()
  if (await t.count()) { await t.click(); await p.waitForTimeout(800) }
  const btn = p.locator(`button[title="${title}"]`).first()
  if (!(await btn.count())) { note('no place item', title, await p.evaluate(() => [...document.querySelectorAll('[role=tabpanel] button')].map((b) => b.title))); await closePlace(); return }
  const bb = await btn.boundingBox()
  await drag(bb.x + 30, bb.y + bb.height / 2, tx, ty)
}
// What is the floor made of, and is it see-through? Large flat meshes near y = 0.
const floors = (label) => p.evaluate(async () => {
  const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('@react-three_fiber'))
  const fiber = await import(url)
  const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
  const st = fiber._roots.get(canvas).store.getState()
  const out = []
  let trade = null
  st.scene.traverse((o) => {
    if (o.name === 'trade-layers') trade = { children: o.children.length, visible: o.visible }
    if (!o.isMesh || !o.geometry) return
    o.geometry.computeBoundingBox?.()
    const bb = o.geometry.boundingBox; if (!bb) return
    const sx = (bb.max.x - bb.min.x) * o.scale.x, sz = (bb.max.z - bb.min.z) * o.scale.z, sy = (bb.max.y - bb.min.y) * o.scale.y
    const wp = o.getWorldPosition(new o.position.constructor())
    if (sx > 2.5 && sz > 2.5 && sy < 0.5 && wp.y > -0.6 && wp.y < 0.3 && o.type !== 'Line2') {
      const chain = []; for (let a = o, i = 0; a && i < 7; a = a.parent, i++) chain.push((a.name || a.type) + (Object.keys(a.userData || {}).length ? '{' + Object.keys(a.userData).join(',') + '}' : ''))
      const m = Array.isArray(o.material) ? o.material[0] : o.material
      out.push({ y: +wp.y.toFixed(3), size: [+sx.toFixed(1), +sy.toFixed(2), +sz.toFixed(1)], color: m?.color?.getHexString?.(), opacity: m?.opacity, transparent: m?.transparent, visible: o.visible, chain: chain.join(' < ') })
    }
  })
  return { trade, floors: out.slice(0, 25) }
}).then((r) => note('FLOORS', label, r)).catch((e) => note('floors failed', e.message))
const build = () => p.locator('button[title="Build"]').first()
const crop = async (name) => { const f = `${KIND}-${String(++shot).padStart(2, '0')}-${name}`; await p.screenshot({ path: join(OUT, `${f}.png`), clip: { x: 40, y: 90, width: 300, height: 450 } }); note('snap', f) }

try {
  await click(/^Launch$/i)
  await click(/Draw it/i)
  const P = [[70, 130], [300, 130], [300, 440], [70, 440]]
  for (const [x, y] of P) await tap(x, y)
  await tap(P[0][0], P[0][1])
  await p.waitForTimeout(1500)
  await placeFrom('Bath', 'Bathtub', 180, 158)
  await placeFrom('Bath', 'Toilet', 282, 200)
  await placeFrom('Bath', 'Bathroom Vanity', 282, 260)
  await placeFrom('Kitchen', 'Kitchen Sink', 160, 412)
  await placeFrom('Kitchen', 'Range / Stove', 230, 412)
  // The Place column's new tabs, on the plan.
  await openPlace()
  const et = p.getByRole('tab', { name: 'Electrical' }).first()
  if (await et.count()) { await et.click(); await p.waitForTimeout(1000) }
  await snap('place-electrical-tab')
  const pt = p.getByRole('tab', { name: 'Plumbing' }).first()
  if (await pt.count()) { await pt.click(); await p.waitForTimeout(1000) }
  await snap('place-plumbing-tab')
  const ht = p.getByRole('tab', { name: 'HVAC' }).first()
  if (await ht.count()) { await ht.click(); await p.waitForTimeout(1000) }
  await snap('place-hvac-tab')
  await closePlace()
  await state('drawn')

  await click(/Frame it/i)
  await p.waitForTimeout(6000)
  await build().click(); await p.waitForTimeout(2000)

  const trade = async (tab) => {
    if (!(await click(new RegExp(`^${tab}( PRO)?$`)))) { await build().click(); await p.waitForTimeout(1500); if (!(await click(new RegExp(`^${tab}( PRO)?$`)))) return }
    await p.waitForTimeout(1500)
    await snap(`${tab}-bar-step1`)
    await dump(`${tab} bar`)
    if (tab === 'Electrical') { if (await click(/^By hand$/)) { await p.waitForTimeout(1500); await snap('Electrical-by-hand-opens-place'); await closePlace() } }
    if (tab !== 'Plumbing') { if (await click(/^Place for me$/)) await snap(`${tab}-placed-for-me`) }
    await click(/^Step 2,/); await p.waitForTimeout(800)
    if (await click(/^Place for me$/)) await snap(`${tab}-source-placed`)
    await click(/^Step 3,/); await p.waitForTimeout(800)
    if (await click(/^Run it for me$/)) { await p.waitForTimeout(2500); await snap(`${tab}-ran`); await crop(`${tab}-ran-close`); await state(`${tab} ran`); await floors(tab) }
    if (await click(/^Another route$/)) { await p.waitForTimeout(2500); await crop(`${tab}-another-route-close`) }
    // Back to the first route for the pictures after.
    await click(/^Another route$/)
  }
  await trade('Plumbing')
  await p.locator('button[title="Pick another trade"]').first().click().catch(() => {}); await p.waitForTimeout(1500)
  await trade('Electrical')
  await p.locator('button[title="Pick another trade"]').first().click().catch(() => {}); await p.waitForTimeout(1500)
  await trade('HVAC')
  await click(/^✓ Done$/)
  await p.waitForTimeout(2500)
  await snap('all-trades-done')
  await crop('all-trades-close')
} catch (e) { note('error', e.message) }
save()
await b.close()
