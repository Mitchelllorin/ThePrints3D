import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
const out = process.argv[2] || 'idle-stills'
mkdirSync(out, { recursive: true })
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2 })
p.on('pageerror', (e) => console.log('pageerror', e.message))
await p.goto('http://127.0.0.1:5173/idle-stage.html', { waitUntil: 'load', timeout: 120000 })
await p.waitForTimeout(15000)
await p.goto('http://127.0.0.1:5173/idle-stage.html', { waitUntil: 'load', timeout: 120000 })
await p.waitForTimeout(8000)
for (let round = 0; round < 3; round++) {
  await p.evaluate(() => window.__walkNow && window.__walkNow())
  const t0 = Date.now()
  for (const at of [2.5, 4.5, 6.5, 9.5]) {
    const wait = at * 1000 - (Date.now() - t0)
    if (wait > 0) await p.waitForTimeout(wait)
    const file = `${out}/r${round}-${String(at).replace('.', '_')}.png`
    await p.screenshot({ path: file })
    console.log(file)
  }
  // Wake it, as a touch would, and let the next idle take the next routine.
  await p.mouse.move(200, 400); await p.mouse.down(); await p.mouse.up()
  await p.waitForTimeout(1500)
}
await b.close()
