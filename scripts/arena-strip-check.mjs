// The Arena's Ramp strip, driven the way a thumb would, against a dev server
// that is already up. Outside requests are blocked: a check is not a real run.
//   node scripts/arena-strip-check.mjs [width] [height] [shotPrefix]
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
const { chromium } = createRequire('C:/Dev/CircuiTry3D/package.json')('playwright')
const CHROME = 'C:/Users/mitch/AppData/Local/ms-playwright/chromium-1228/chrome-win64/chrome.exe'
const [w = 360, h = 640] = process.argv.slice(2, 4).map(Number), pre = process.argv[4]
const R = [], check = (n, ok, d = '') => { R.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n} - ${d}`) }
const browser = await chromium.launch({ headless: true, ...(existsSync(CHROME) ? { executablePath: CHROME } : {}), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'] })
const page = await (await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true })).newPage()
await page.route((u) => u.hostname !== 'localhost' && /^http/.test(u.protocol), (r) => r.abort())
const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)))
const wait = (ms) => page.waitForTimeout(ms), shot = (n) => pre && page.screenshot({ path: `${pre}-${w}-${n}.png` })
const click = (sel, t) => page.evaluate(([s, t]) => [...document.querySelectorAll(s)].find((b) => !t || b.textContent.trim().toLowerCase().startsWith(t.toLowerCase()))?.click(), [sel, t])
const read = () => page.evaluate(() => ({ v: Number(document.querySelector('.rs-track input').value), text: document.querySelector('.rs-readout').textContent, run: document.querySelector('.rs-run').textContent, state: [...document.querySelector('.rs').classList].find((c) => c.startsWith('rs-state')), part: document.querySelector('.pp-open-label').textContent, ticks: [...document.querySelectorAll('.rs-tick')].map((t) => t.textContent) }))
const layout = async (n) => { const l = await page.evaluate(() => {
  const s = document.querySelector('.rs'), b = s.getBoundingClientRect()
  const els = [...s.querySelectorAll('button, .rs-track, .rs-readout')].map((e) => ({ e, n: e.textContent.slice(0, 14) || e.className, r: e.getBoundingClientRect() })).filter((x) => x.r.width)
  const off = els.filter(({ r }) => r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.top < b.top - 1).map((x) => x.n), over = []
  els.forEach((a, i) => els.slice(i + 1).forEach((c) => { if (Math.min(a.r.right, c.r.right) - Math.max(a.r.left, c.r.left) > 1 && Math.min(a.r.bottom, c.r.bottom) - Math.max(a.r.top, c.r.top) > 1) over.push(`${a.n} / ${c.n}`) }))
  const under = els.filter(({ e, r }) => { const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !(t && (e.contains(t) || t.contains(e))) }).map((x) => x.n)
  return { share: Math.round(b.height / innerHeight * 100), clipped: s.scrollHeight - s.clientHeight, off, over, under } })
  check(`${n} layout`, l.clipped <= 1 && !l.off.length && !l.over.length && !l.under.length && l.share <= 40, JSON.stringify(l)) }
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await wait(4000); await click('button', 'launch'); await page.waitForSelector('[data-tour="rail-arena"]', { state: 'attached', timeout: 40000 }); await wait(2000)
await click('[data-tour="rail-arena"]'); await page.waitForSelector('.rs', { timeout: 40000 }); await wait(1500)
await layout('solo'); await shot('solo')
const a = await read(); check('idle', a.run === 'Run' && a.ticks.length >= 1, JSON.stringify(a))
await click('.pp-open'); await wait(400)
const list = await page.evaluate(() => ({ rows: [...document.querySelectorAll('.pp-row')].map((r) => (r.disabled ? '(off) ' : '') + r.innerText.replace(/\s+/g, ' ')), box: document.querySelector('.pp').getBoundingClientRect().toJSON(), search: (() => { const q = document.querySelector('.pp-search'), r = q.getBoundingClientRect(); return document.elementFromPoint(r.left + 20, r.top + r.height / 2) === q })() }))
check('picker opens whole', list.search && list.rows.length === 3 && list.box.top >= h * 0.4, `${list.rows.join(' || ')} top ${Math.round(list.box.top)}`); await shot('picker')
await page.keyboard.press('Escape'); await wait(300); check('escape closes only the picker', await page.evaluate(() => !document.querySelector('.pp') && !!document.querySelector('.rs')))
await click('.pp-random'); await wait(400); const rnd = await read(); check('random changes the part', rnd.part !== a.part, `${a.part} -> ${rnd.part}`)
await click('.pp-random'); await wait(400)
await page.locator('.rs-nudge[aria-label="Load up"]').click(); await wait(200); const up = await read(); check('plus', up.v > 0, up.text)
await page.locator('.rs-nudge[aria-label="Load down"]').click(); await wait(200); check('minus', (await read()).v < up.v)
await click('.rs-run'); await wait(900); const r = await read(); check('run climbs', r.v > up.v && r.run === 'Pause', r.text)
await click('.rs-run'); await wait(200); const p = await read(); await wait(700); check('pause holds', (await read()).v === p.v && p.run === 'Resume', p.text)
await page.locator('.rs-nudge[aria-label="Load up"]').click(); await wait(200); const pn = await read(); check('nudge stays paused', pn.v > p.v && pn.run === 'Resume', pn.text)
await click('.rs-chip', 'Fast'); await click('.rs-run'); await wait(400); check('resume climbs', (await read()).v > pn.v)
const ended = () => page.waitForSelector('.rs-state--failed, .rs-state--done', { timeout: 20000 }).catch(() => null)
await ended(); const e = await read(); check('breaks', /failed/.test(e.state) && /Broke at/.test(e.text) && e.run === 'Run again', JSON.stringify(e))
await wait(1300); await shot('broke')
const gap = await page.evaluate(() => { const c = document.getElementById('bench-fail-card')?.getBoundingClientRect(), s = document.querySelector('.rs').getBoundingClientRect(); return c && { cardTop: Math.round(c.top), gap: Math.round(s.top - c.bottom) } })
check('fail card clear of the strip', gap && gap.gap >= 0, JSON.stringify(gap))
await click('.rs-run'); await wait(500); const again = await read(); check('run again', again.v < e.v && again.run === 'Pause', again.text)
await click('.rs-reset'); await wait(300); const z = await read(); check('reset', z.v === 0 && z.run === 'Run', z.text)
await click('.rs-chip', 'Battle'); await wait(700); await layout('battle'); const b = await read(); check('battle', /Which goes first/.test(b.part), JSON.stringify(b)); await shot('battle')
await click('.rs-run'); await ended(); const be = await read(); check('battle names who went first', /first/.test(be.text), be.text)
check('no page errors', !errs.length, errs[0])
await browser.close(); console.log(`${R.filter(Boolean).length}/${R.length} passed`); process.exit(R.every(Boolean) ? 0 : 1)
