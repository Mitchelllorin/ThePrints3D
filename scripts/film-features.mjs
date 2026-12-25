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
if (MODE === 'probe') {
  await click(/^Launch$/i)
  await click(/Draw it/i)
  const P = [[70, 120], [300, 120], [300, 330], [200, 330], [200, 240], [70, 240]]
  for (const [x, y] of P) await tap(x, y)
  await tap(P[0][0], P[0][1])
  await snap('outline')
  const fr = p.getByRole('button', { name: /Frame it/i }).first()
  await fr.click()
  for (let i = 0; i < 6; i++) { await p.waitForTimeout(i < 3 ? 1500 : 5000); await snap(`framing-${i}`) }
  if (await railBtn('Studs').count()) { await railBtn('Studs').click(); await p.waitForTimeout(2500); await snap('studs') }
  const nf = p.getByRole('button', { name: /Name the framing/i }).first()
  if (await nf.count()) { await nf.click(); await p.waitForTimeout(5000); await snap('named-on') }
  if (await railBtn('Studs').count()) { await railBtn('Studs').click(); await p.waitForTimeout(1500) }
  if (await railBtn('Place').count()) { await railBtn('Place').click(); await p.waitForTimeout(2500); await snap('place') }
  if (await railBtn('Layers').count()) { await railBtn('Layers').click(); await p.waitForTimeout(2500); await snap('layers') }
  note('ui', await p.evaluate(() => { const u = window.__uiSettingsStore.getState(); return { memberColours: u.memberColours, nameFraming: u.nameFraming } }))
  // Describe it.
  await p.goto(URL, { waitUntil: 'load' }); await p.waitForTimeout(8000)
  await click(/^Launch$/i)
  await click(/^Describe it$/i)
  await snap('describe-open')
  await p.locator('#describe-text').fill('two storey three bedroom house with a garage')
  await snap('describe-typed')
  await click(/^Read it$/i)
  for (let i = 0; i < 16; i++) {
    const st = await strong()
    if (!st) break
    note('dock', i, st)
    await snap(`describe-${i}`)
    const last = p.locator('section[aria-label="Describe it"] button').last()
    await last.click(); await p.waitForTimeout(2500)
  }
  for (let i = 0; i < 3; i++) { await p.waitForTimeout(6000); await snap(`described-${i}`) }
}

writeFileSync(join(OUT, 'log.txt'), log.join('\n'))
await b.close()
