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
const p = await b.newPage({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2 })
p.setDefaultTimeout(300000)
p.on('pageerror', (e) => note('pageerror', e.message))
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

writeFileSync(join(OUT, 'log.txt'), log.join('\n'))
await b.close()
