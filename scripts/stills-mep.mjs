// Stills of plumbing, electrical and HVAC as they work today, at 360x640 (stills branch, not for main).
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
const state = async (label) => note('STATE', label, await p.evaluate(() => { const s = window.__appStore.getState(); const c = {}; for (const o of s.placedObjects) c[o.type] = (c[o.type] || 0) + 1; return { objects: c, plumbing: s.plumbingLines?.length, electrical: s.electricalLines?.length, hvac: s.hvacLines?.length, sample: { p: s.plumbingLines?.slice(0, 3), e: s.electricalLines?.slice(0, 3), h: s.hvacLines?.slice(0, 2) } } }))
const drag = async (sx, sy, tx, ty, steps = 16) => {
  await p.mouse.move(sx, sy); await p.mouse.down()
  for (let i = 1; i <= 4; i++) { await p.mouse.move(sx + 10 * i, sy); await p.waitForTimeout(50) }
  for (let i = 1; i <= steps; i++) { await p.mouse.move(sx + 40 + (tx - sx - 40) * i / steps, sy + (ty - sy) * i / steps); await p.waitForTimeout(60) }
  await p.mouse.up(); await p.waitForTimeout(1800)
}
const placeFrom = async (tab, title, tx, ty) => {
  await p.locator('button[title="Place"]').first().click(); await p.waitForTimeout(1500)
  const t = p.getByRole('tab', { name: tab }).first()
  if (await t.count()) { await t.click(); await p.waitForTimeout(800) }
  const btn = p.locator(`button[title="${title}"]`).first()
  if (!(await btn.count())) { note('no place item', title); await p.locator('button[title="Place"]').first().click(); await p.waitForTimeout(800); return }
  const bb = await btn.boundingBox()
  await drag(bb.x + 30, bb.y + bb.height / 2, tx, ty)
}

try {
  await click(/^Launch$/i)
  await click(/Draw it/i)
  // A small house drawn on the plan: one box, the fixtures a bathroom and kitchen have.
  const P = [[70, 130], [300, 130], [300, 440], [70, 440]]
  for (const [x, y] of P) await tap(x, y)
  await tap(P[0][0], P[0][1])
  await p.waitForTimeout(1500)
  await placeFrom('Bath', 'Bathtub', 180, 158)
  await placeFrom('Bath', 'Toilet', 282, 200)
  await placeFrom('Bath', 'Bathroom Sink', 282, 250)
  await placeFrom('Kitchen', 'Kitchen Sink', 160, 412)
  await placeFrom('Kitchen', 'Stove', 230, 412)
  await state('drawn')
  await snap('plan-with-fixtures')
  await dump('plan')

  // Frame it, then open Build to reach the trade tabs.
  await click(/Frame it/i)
  await p.waitForTimeout(6000)
  await snap('framed-3d')
  await p.locator('button[title="Build"]').first().click(); await p.waitForTimeout(2000)
  await snap('build-drawer')
  await dump('build drawer')

  const trade = async (tab, chips, extraName) => {
    if (!(await click(new RegExp(`^${tab}( PRO)?$`)))) return
    await snap(`${tab}-step1`)
    await dump(`${tab} step1`)
    if (await click(/Place them for me/i)) { await snap(`${tab}-placed-for-me`) }
    await click(chips[0]); await snap(`${tab}-step2`)
    if (await click(/in for me/i)) await snap(`${tab}-source-for-me`)
    await click(chips[1]); await snap(`${tab}-step3`)
    if (await click(/Run it( again)? for me/i)) { await snap(`${tab}-ran`); await state(`${tab} ran`) }
    // Close the drawer to see the model.
    await p.locator('button[title="Build"]').first().click(); await p.waitForTimeout(2500)
    await snap(`${tab}-model`)
    await p.locator('button[title="Build"]').first().click(); await p.waitForTimeout(2000)
    if (extraName) await extraName()
  }
  await trade('Plumbing', [/^(✓ |2 )Stack/, /^(✓ |3 )Pipe/])
  await trade('Electrical', [/^(✓ |2 )Panel$/, /^(✓ |3 )Wire/], async () => {
    if (await click(/Panel board/i)) { await snap('Electrical-panel-board'); await dump('panel board'); await p.keyboard.press('Escape'); await p.waitForTimeout(1200); await click(/^(Close|Done|×|✕)$/) }
  })
  await trade('HVAC', [/^(✓ |2 )Furnace/, /^(✓ |3 )Ducts/], async () => {
    if (await click(/Draw a run/i)) { await snap('HVAC-draw-a-run'); await dump('trace card'); await click(/^Done$/) }
  })
  // Everything on, drawer shut, the plan view if it has one.
  await p.locator('button[title="Build"]').first().click(); await p.waitForTimeout(2500)
  await snap('all-trades-model')
  await dump('model')
  await p.locator('button[title="Layers"]').first().click(); await p.waitForTimeout(2000)
  await snap('layers-panel')
  await dump('layers')
  // Pick one run in the model: what does a tap on a pipe show?
  await p.locator('button[title="Layers"]').first().click(); await p.waitForTimeout(1500)
  await tap(180, 300); await p.waitForTimeout(1500)
  await snap('tap-in-model')
  await dump('after tap')
} catch (e) { note('error', e.message) }
save()
await b.close()
