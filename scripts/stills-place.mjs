// Before-and-after stills of Draw It's Place picker at 360x640 (stills branch, not for main).
//   node scripts/stills-place.mjs <url> <out> <before|after>
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const URL = process.argv[2]
const OUT = process.argv[3]
const KIND = process.argv[4]
mkdirSync(OUT, { recursive: true })
const log = []
const note = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); log.push(s) }

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, hasTouch: false })
p.setDefaultTimeout(300000)
p.on('pageerror', (e) => note('pageerror', e.message))
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForTimeout(20000)
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForFunction(() => !!window.__appStore, null, { timeout: 300000 })
await p.waitForTimeout(6000)

let shot = 0
const snap = async (name) => {
  const f = `${KIND}-${String(++shot).padStart(2, '0')}-${name}`
  await p.screenshot({ path: join(OUT, `${f}.png`) })
  // Every visible control's box, to check sizes and overlaps.
  const ctl = await p.evaluate(() => [...document.querySelectorAll('button, [role="button"], a, input, select')]
    .map((el) => { const r = el.getBoundingClientRect(); return { t: (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } })
    .filter((c) => c.w > 0 && c.h > 0 && c.x < 360 && c.y < 640))
  writeFileSync(join(OUT, `${f}.json`), JSON.stringify(ctl, null, 1))
  note('snap', f)
}
const click = async (re) => {
  const l = p.getByRole('button', { name: re }).first()
  if (!(await l.count())) { note('no button', String(re)); return false }
  await l.click({ timeout: 30000 }); await p.waitForTimeout(2500); return true
}
const tap = async (x, y) => { await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(40); await p.mouse.up(); await p.waitForTimeout(700) }
const placed = () => p.evaluate(() => {
  const s = window.__appStore.getState()
  let n = Array.isArray(s.placedObjects) ? s.placedObjects.length : 0
  for (const d of s.drawings ?? []) if (Array.isArray(d.placedObjects)) n += d.placedObjects.length
  return n
})
const railPlace = () => p.locator('button[title="Place"]').first()

await click(/^Launch$/i)
await click(/Draw it/i)
// Three walls and the open side closed off: the space Mitchell is filming.
const P = [[90, 140], [300, 140], [300, 380], [90, 380]]
for (const [x, y] of P) await tap(x, y)
await tap(P[0][0], P[0][1])
await p.waitForTimeout(1500)
await snap('drawn')

await railPlace().click(); await p.waitForTimeout(2000)
await snap('place-open')

const before = await placed()
if (KIND === 'after') {
  // Drag the door straight out of the column onto the bottom wall.
  const door = p.locator('button[title="Door"]').first()
  const bb = await door.boundingBox()
  note('door row', bb)
  const sx = bb.x + 30, sy = bb.y + bb.height / 2
  const tx = 200, ty = 380
  await p.mouse.move(sx, sy); await p.mouse.down()
  for (let i = 1; i <= 4; i++) { await p.mouse.move(sx + 10 * i, sy); await p.waitForTimeout(50) }
  for (let i = 1; i <= 16; i++) { await p.mouse.move(sx + (tx - sx) * i / 16, sy + (ty - sy) * i / 16); await p.waitForTimeout(60) }
  await snap('door-dragging')
  await p.mouse.up(); await p.waitForTimeout(2000)
  note('placed by drag', before, '->', await placed())
  await snap('door-dropped')
  // Tap still works: arm the window, see the hint, tap the top wall.
  await railPlace().click(); await p.waitForTimeout(1500)
  await p.locator('button[title="Window"]').first().click(); await p.waitForTimeout(1500)
  await snap('window-armed')
  await tap(195, 140); await p.waitForTimeout(1500)
  note('placed by tap', await placed())
  await snap('window-dropped')
  // Another group open.
  await railPlace().click(); await p.waitForTimeout(1500)
  await p.getByRole('button', { name: /^Kitchen/i }).first().click(); await p.waitForTimeout(1200)
  await snap('kitchen-open')
} else {
  await p.locator('button[title="Door"]').first().click(); await p.waitForTimeout(1500)
  await tap(200, 380); await p.waitForTimeout(1500)
  note('placed by tap', before, '->', await placed())
  await snap('door-dropped')
  await railPlace().click(); await p.waitForTimeout(1500)
  await p.locator('button[title="Window"]').first().click(); await p.waitForTimeout(1500)
  await snap('window-armed')
  await tap(195, 140); await p.waitForTimeout(1500)
  note('placed by tap', await placed())
  await snap('window-dropped')
}
writeFileSync(join(OUT, `${KIND}-log.txt`), log.join('\n'))
await b.close()
