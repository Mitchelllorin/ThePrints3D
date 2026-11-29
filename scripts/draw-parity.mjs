/**
 * draw-parity — the drawing tool driven the same way with a MOUSE (which is
 * also what a laptop touchpad reports) and with a FINGER, at 360×640, and the
 * results compared step by step. Walls are counted from the store, not guessed
 * from pixels. Needs the dev server: APP_URL (default http://localhost:5173/).
 *
 *   node scripts/draw-parity.mjs
 */
import { chromium } from 'playwright'

const URL = process.env.APP_URL ?? 'http://localhost:5173/'
const SHOTS = process.env.SHOT_DIR ?? 'ui-shots/parity'

const browser = await chromium.launch({ timeout: 90000 })

async function session(kind) {
  const touch = kind === 'touch'
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: touch,
    hasTouch: touch,
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.waitForFunction(() => !!window.__appStore, null, { timeout: 90000 })
  await page.waitForTimeout(2500)
  // The launch screen first, then Draw it on the start menu.
  const launch = page.getByRole('dialog').getByRole('button', { name: /^Launch$/i })
  if (await launch.count()) { await launch.first().click({ timeout: 30000 }); await page.waitForTimeout(2000) }
  await page.getByRole('button', { name: /Draw it/i }).first().click({ timeout: 30000 })
  await page.waitForTimeout(2500)
  const cdp = touch ? await ctx.newCDPSession(page) : null

  const walls = () => page.evaluate(() => {
    const st = window.__appStore.getState()
    const id = st.floorplanOverlay.drawingId
    const d = st.drawings.find((x) => x.id === id) ?? st.drawings[0]
    return d ? d.parsedWalls.filter((w) => w.source === 'user').length : -1
  })
  const loupe = () => page.evaluate(() => window.__floorplanLocalStore?.getState().traceTouchDown ?? null)
  const runOpen = () => page.evaluate(() => !!window.__floorplanLocalStore?.getState().traceStart)

  const down = async (x, y) => touch
    ? cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    : (await page.mouse.move(x, y), await page.mouse.down())
  const move = async (x, y) => touch
    ? cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
    : page.mouse.move(x, y)
  const up = async (x, y) => touch
    ? cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    : page.mouse.up()
  const tap = async (x, y) => { await down(x, y); await page.waitForTimeout(40); await up(x, y); await page.waitForTimeout(450) }
  const slide = async (x0, y0, x1, y1) => {
    await down(x0, y0)
    for (let i = 1; i <= 12; i++) { await move(x0 + ((x1 - x0) * i) / 12, y0 + ((y1 - y0) * i) / 12); await page.waitForTimeout(25) }
    const during = await loupe()
    await up(x1, y1)
    await page.waitForTimeout(450)
    return during
  }
  return { page, ctx, errors, walls, loupe, runOpen, down, up, tap, slide }
}

// Everything above the trace bar, which takes the bottom third at 360×640.
const P = [[120, 120], [310, 120], [310, 250], [120, 250]]

async function drive(kind) {
  const s = await session(kind)
  const out = {}
  try {
    // 1. Tap the four corners and the first again: a closed room of four walls.
    for (const [x, y] of P) await s.tap(x, y)
    await s.tap(P[0][0], P[0][1])
    out['tap 4 corners + close → walls'] = await s.walls()
    out['run open after close'] = await s.runOpen()
    await s.page.screenshot({ path: `${SHOTS}/${kind}-1-room.png` })

    // 2. A quick tap: the loupe never comes up.
    await s.down(130, 300); await s.page.waitForTimeout(40)
    out['loupe on a quick tap'] = await s.loupe()
    await s.up(130, 300); await s.page.waitForTimeout(450)
    out['walls after starting a run'] = await s.walls()

    // 3. Hold still: the loupe comes up.
    await s.down(310, 300); await s.page.waitForTimeout(400)
    out['loupe on a held press'] = await s.loupe()
    await s.page.screenshot({ path: `${SHOTS}/${kind}-2-held.png` })
    await s.up(310, 300); await s.page.waitForTimeout(450)
    out['walls after the held press'] = await s.walls()

    // 4. Slide to aim, not from the dot: lifting places the corner there.
    out['loupe while sliding'] = await s.slide(220, 340, 310, 380)
    out['walls after slide-to-aim'] = await s.walls()
    await s.page.screenshot({ path: `${SHOTS}/${kind}-3-aimed.png` })

    // 5. Drag from the run's dot draws the next wall.
    await s.slide(310, 380, 140, 380)
    out['walls after drag from the dot'] = await s.walls()

    // 6. Tap the last point again (not quickly): ends the run.
    await s.tap(140, 380); await s.page.waitForTimeout(400)
    out['run open after tapping last point'] = await s.runOpen()
    out['walls after tapping last point'] = await s.walls()

    // 7. A new run, then a quick double tap ends it.
    await s.tap(200, 330)
    // 6b. Double tap ends the run.
    await s.down(140, 400); await s.page.waitForTimeout(30); await s.up(140, 400); await s.page.waitForTimeout(90)
    await s.down(140, 400); await s.page.waitForTimeout(30); await s.up(140, 400); await s.page.waitForTimeout(500)
    out['walls after double tap'] = await s.walls()
    out['run open after double tap'] = await s.runOpen()
    out['page errors'] = s.errors.length
  } catch (e) {
    out.error = String(e.message ?? e).slice(0, 200)
  }
  await s.ctx.close()
  return out
}

const { mkdirSync } = await import('node:fs')
mkdirSync(SHOTS, { recursive: true })
const mouse = await drive('mouse')
const touch = await drive('touch')
await browser.close()

const keys = [...new Set([...Object.keys(mouse), ...Object.keys(touch)])]
let diffs = 0
console.log('step'.padEnd(36), 'mouse/touchpad'.padEnd(16), 'touch')
for (const k of keys) {
  const same = JSON.stringify(mouse[k]) === JSON.stringify(touch[k])
  if (!same) diffs++
  console.log(`${same ? '  ' : '≠ '}${k.padEnd(34)} ${String(mouse[k]).padEnd(16)} ${String(touch[k])}`)
}
console.log(diffs === 0 ? '\nSAME on every step.' : `\n${diffs} step(s) differ.`)
