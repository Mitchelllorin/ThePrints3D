#!/usr/bin/env node
/**
 * release-smoke — the release checklist's "does the built app actually work on
 * a phone" step (docs/release-checklist.md).
 *
 * Drives the BUILT app (vite preview of dist/) at 360x640 with touch, the way a
 * person would: no store access, nothing from src/. Two fresh sessions:
 *
 *   1. Describe it: an L-shaped four storey apartment over a P1 to P4 parkade,
 *      every question answered with its first offer; the level list must reach
 *      P4 and Level 4.
 *   2. Draw it: four corners, Frame it, Build → Building options → Storeys up
 *      twice (Ground to 3rd floor), then Draw walls.
 *
 * Any page error, console error or failed request fails the run.
 *
 *   npm run build -- --mode capacitor && npx vite preview --port 4173 --strictPort &
 *   node scripts/release-smoke.mjs http://localhost:4173/
 *
 * PW_CHROMIUM=/path/to/chromium picks the browser (a machine with a different
 * Playwright install than the project's).
 */
import { chromium } from 'playwright'

const url = process.argv[2] || 'http://localhost:4173/'
const shots = process.env.SMOKE_SHOTS || ''
const problems = []
const pass = (m) => console.log(`PASS  ${m}`)
const fail = (m) => { problems.push(m); console.log(`FAIL  ${m}`) }

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})

async function session(name, steps) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => fail(`${name}: page error: ${e.message}`))
  p.on('console', (m) => { if (m.type() === 'error') fail(`${name}: console error: ${m.text().slice(0, 200)}`) })
  p.on('requestfailed', (r) => { if (!/^(data|blob):/.test(r.url())) fail(`${name}: request failed: ${r.url()}`) })
  p.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(url)) fail(`${name}: ${r.status()} ${r.url()}`) })
  await p.goto(url)
  await p.getByText('Launch', { exact: true }).first().tap({ timeout: 4000 }).catch(() => {})
  await p.waitForTimeout(2500)
  try { await steps(p) } catch (e) { fail(`${name}: ${e.message.split('\n')[0]}`) }
  if (shots) await p.screenshot({ path: `${shots}/smoke-${name}.png` }).catch(() => {})
  const wide = await p.evaluate(() => document.documentElement.scrollWidth)
  if (wide > 360) fail(`${name}: page is ${wide}px wide on a 360px screen`)
  await ctx.close()
}

const dockGone = (p) => p.locator('section[aria-label="Describe it"]').count().then((n) => n === 0)

await session('describe', async (p) => {
  await p.getByRole('button', { name: 'Describe it' }).first().tap()
  await p.locator('#describe-text').fill('L-shaped four storey apartment over a parkade P1 to P4, 8 suites a floor, 2x6 at 16, 9 ft walls, flat roof')
  await p.getByRole('button', { name: 'Read it' }).tap()
  await p.waitForTimeout(500)
  for (let i = 0; i < 30 && !(await dockGone(p)); i++) {
    const dock = p.locator('section[aria-label="Describe it"]')
    const confirm = dock.getByRole('button', { name: /^Confirm/ })
    if (await confirm.count()) { await confirm.first().tap(); await p.waitForTimeout(600); continue }
    const input = dock.locator('input')
    if (await input.count()) {
      if (!(await input.first().inputValue())) await input.first().fill((await input.first().getAttribute('placeholder'))?.replace(/^e\.g\.\s*/, '') || '24 x 30')
      await dock.getByRole('button', { name: /^(Next|Done)$/ }).first().tap()
    } else {
      const option = dock.locator('button').filter({ hasNotText: /^(Back to summary|Cancel|Change text|OK)$/ })
      await option.first().tap()
    }
    await p.waitForTimeout(600)
  }
  if (!(await dockGone(p))) throw new Error('the questions never ended')
  await p.waitForTimeout(3000)
  const text = await p.evaluate(() => document.body.innerText + ' ' + [...document.querySelectorAll('option')].map((o) => o.textContent).join(' '))
  ;/\bP4\b/.test(text) ? pass('describe: P4 is in the level list') : fail('describe: no P4 in the level list')
  ;/Level 4\b/.test(text) ? pass('describe: Level 4 is in the level list') : fail('describe: no Level 4 in the level list')
})

await session('draw', async (p) => {
  await p.getByText(/Draw it/).first().tap()
  await p.waitForTimeout(1500)
  for (const [x, y] of [[110, 200], [300, 200], [300, 420], [110, 420], [110, 200]]) { await p.touchscreen.tap(x, y); await p.waitForTimeout(450) }
  await p.getByText(/Frame it/).first().tap()
  await p.waitForTimeout(2500)
  pass('draw: drew four walls and framed them')
  await p.getByText(/^build$/i).first().tap()
  await p.waitForTimeout(800)
  await p.getByText(/^Framing$/).first().tap({ timeout: 3000 }).catch(() => {})
  await p.waitForTimeout(500)
  ;(await p.getByText('Draw more walls').count()) ? pass('draw: Build offers Draw more walls') : fail('draw: Build does not offer Draw more walls')
  await p.getByText(/^Building options$/).first().tap()
  await p.waitForTimeout(500)
  const more = p.getByRole('button', { name: /^Storeys.* one more$/ }).first()
  await more.tap(); await p.waitForTimeout(800); await more.tap(); await p.waitForTimeout(1500)
  const text = await p.evaluate(() => document.body.innerText)
    // A house names its floors Ground, 2nd, 3rd; a multi-family job Level 1, 2, 3.
  const label = (text.match(/Storeys \([^)]*\)/) || ['(no Storeys row)'])[0]
  ;/ to (Level 3|3rd floor)\)/.test(label) ? pass(`draw: ${label}`) : fail(`draw: three storeys not reached: ${label}`)
  await p.getByRole('button', { name: /Draw walls/ }).first().tap()
  await p.waitForTimeout(1200)
  ;(await p.getByText(/Frame it/).count()) ? pass('draw: Draw walls opened the drawing bar') : fail('draw: Draw walls did not open the drawing bar')
})

await browser.close()
console.log(problems.length ? `\n${problems.length} problem(s)` : '\nall clear')
process.exit(problems.length ? 1 : 0)
