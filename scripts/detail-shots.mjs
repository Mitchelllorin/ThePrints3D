// Details like a set of prints (services/printDetails): stills at phone size
// (360x640) and computer size (1280x800), in the real app, on the Three-Bed
// Ranch shown built. Run on GitHub's runners by detail-callout-shots.yml with
// the dev server on 5173. Writes PNGs to SHOT_DIR and prints what it measured.
import { chromium } from 'playwright'
const OUT = process.env.SHOT_DIR ?? 'shots'
const b = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const log = (k, v) => console.log(`${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)

const onScreen = (page, src, by) => page.evaluateHandle(([src, by]) => {
  const rx = new RegExp(src)
  for (const el of document.querySelectorAll('button,[role=button]')) {
    const t = by === 'label' ? (el.getAttribute('aria-label') || '') : (el.innerText || el.getAttribute('aria-label') || '').trim()
    if (!rx.test(t)) continue
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) continue
    if (!(r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight)) continue
    return el
  }
  return null
}, [src, by])
async function click(page, re, by = 'text', timeout = 20000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const el = (await onScreen(page, re.source, by)).asElement()
    if (el) { await el.evaluate((e) => e.click()); return true }
    await page.waitForTimeout(300)
  }
  return false
}

async function run(tag, viewport, mobile) {
  const ctx = await b.newContext({ viewport, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile })
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(String(e).split('\n')[0]))
  let n = 1
  const shot = async (name) => { await p.screenshot({ path: `${OUT}/${tag} ${String(n++).padStart(2, '0')} ${name}.png` }) }
  const state = () => p.evaluate(() => {
    const s = window.__floorplanLocalStore.getState()
    return { detailsOn: s.detailsOn, detail: s.printDetail && { kind: s.printDetail.kind, mark: s.printDetail.mark, sheet: s.printDetail.sheet, title: s.printDetail.title, count: s.printDetail.count, keynotes: s.printDetail.keynotes.map((k) => `${k.n} ${k.text}`) } }
  })

  await p.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded', timeout: 90000 })
  await p.waitForFunction(() => !!window.__appStore, null, { timeout: 180000 })
  await click(p, /^Launch$/, 'text', 60000)
  await click(p, /Other ways to start/, 'text', 30000)
  if (!(await click(p, /Three-Bed Ranch/, 'text', 45000))) log(`${tag} RESULT plan offered`, 'FAIL')
  if (!(await click(p, /Show it built/, 'text', 20000))) log(`${tag} RESULT Show it built offered`, 'FAIL')
  await p.waitForTimeout(20000)
  await shot('Before, the house built')

  log(`${tag} RESULT Details button on the floor bar`, (await click(p, /Show detail bubbles/, 'label', 15000)) ? 'PASS' : 'FAIL')
  await p.waitForTimeout(5000)
  const bubbles = await p.evaluate(() => [...document.querySelectorAll('button[aria-label^="Detail "], button[aria-label^="Section "]')].map((e) => e.getAttribute('aria-label')))
  log(`${tag} bubbles`, bubbles)
  log(`${tag} RESULT header bubble shows`, bubbles.some((l) => /header/i.test(l)) ? 'PASS' : 'FAIL')
  log(`${tag} RESULT section marks show`, bubbles.some((l) => /^Section A/.test(l)) ? 'PASS' : 'FAIL')
  await shot('Details on, bubbles and section lines')

  // A header detail.
  if (await click(p, /^Detail \d+ on sheet D\d+: .*header/i, 'label', 8000)) {
    await p.waitForTimeout(3500)
    const s = await state()
    log(`${tag} header detail`, s.detail)
    log(`${tag} RESULT header detail has keynotes`, s.detail && s.detail.keynotes.length >= 3 ? 'PASS' : 'FAIL')
    await shot('Header detail open')
    await click(p, /^Close detail/, 'label', 5000)
    await p.waitForTimeout(2500)
  } else log(`${tag} RESULT header detail opens`, 'FAIL')

  // The eave, if there is one.
  if (await click(p, /^Detail \d+ on sheet D\d+: Eave/, 'label', 4000)) {
    await p.waitForTimeout(3500)
    log(`${tag} eave detail`, (await state()).detail)
    await shot('Eave detail open')
    await click(p, /^Close detail/, 'label', 5000)
    await p.waitForTimeout(2500)
  }

  // The sill.
  if (await click(p, /^Detail \d+ on sheet D\d+: Sill/, 'label', 4000)) {
    await p.waitForTimeout(3500)
    log(`${tag} sill detail`, (await state()).detail)
    await shot('Sill detail open')
    await click(p, /^Close detail/, 'label', 5000)
    await p.waitForTimeout(2500)
  }

  // Section A.
  if (await click(p, /^Section A/, 'label', 8000)) {
    await p.waitForTimeout(3500)
    const s = await state()
    log(`${tag} section A`, s.detail)
    log(`${tag} RESULT section A opens`, s.detail?.kind === 'section' ? 'PASS' : 'FAIL')
    await shot('Section A open')
    await click(p, /^Close Section A/, 'label', 5000)
    await p.waitForTimeout(3000)
  } else log(`${tag} RESULT section A opens`, 'FAIL')

  // Any spot: tap the model a little off the middle.
  const c = await p.evaluate(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return { x: r.left + r.width * 0.45, y: r.top + r.height * 0.55 } })
  let spot = null
  // Spots on a grid over the middle of the model, nearest the middle first.
  const grid = []
  for (let gx = -4; gx <= 4; gx++) for (let gy = -5; gy <= 5; gy++) grid.push([gx * 25, gy * 25])
  grid.sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
  let tried = 0
  for (const [dx, dy] of grid) {
    if (tried >= 12) break
    // Only on the model itself, not on a bubble.
    // A phone's tap snaps to a control near the finger, so keep clear of every bubble.
    const clear = await p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName === 'CANVAS'
      && [...document.querySelectorAll('button')].every((b) => { const r = b.getBoundingClientRect(); return r.width < 1 || x < r.left - 30 || x > r.right + 30 || y < r.top - 30 || y > r.bottom + 30 }), [c.x + dx, c.y + dy])
    if (!clear) continue
    tried++
    if (mobile) await p.touchscreen.tap(c.x + dx, c.y + dy)
    else await p.mouse.click(c.x + dx, c.y + dy)
    await p.waitForTimeout(3000)
    spot = (await state()).detail
    if (spot) break
  }
  log(`${tag} spot detail`, spot)
  log(`${tag} spot taps tried`, String(tried))
  log(`${tag} RESULT tap any spot opens a detail`, spot?.kind === 'spot' ? 'PASS' : 'FAIL')
  await shot('Tapped spot, its own detail')

  // Nothing overlapping: the keynote list against every other control on screen.
  const overlap = await p.evaluate(() => {
    const list = document.querySelector('ol[aria-label="Keynotes"]')
    if (!list) return 'no list'
    const a = list.getBoundingClientRect()
    const hits = []
    for (const el of document.querySelectorAll('button, a, input, [role=slider]')) {
      if (list.contains(el) || el.closest('ol[aria-label="Keynotes"]')) continue
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) continue
      if (r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top) hits.push((el.getAttribute('aria-label') || el.innerText || el.tagName).slice(0, 40))
    }
    return { list: [Math.round(a.left), Math.round(a.top), Math.round(a.right), Math.round(a.bottom)], hits }
  })
  log(`${tag} keynote list`, overlap)
  log(`${tag} RESULT keynote list overlaps no control`, typeof overlap === 'object' && overlap.hits.length === 0 ? 'PASS' : 'CHECK')
  log(`${tag} page errors`, errors.slice(0, 5))
  await ctx.close()
}

await run('Phone', { width: 360, height: 640 }, true)
await run('Computer', { width: 1280, height: 800 }, false)
await b.close()
