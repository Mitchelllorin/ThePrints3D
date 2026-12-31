// Roof split stills: a 9 m x 7 m house with a 6:12 gable, assembled, halfway
// pulled apart and fully pulled apart, at phone size (360x640) and in a PC
// window (1366x768). Dev server on SHOT_URL (default 127.0.0.1:5173).
// Writes PNGs to SHOT_DIR with SHOT_TAG in front ("Before" or "After").
import { chromium } from 'playwright'
const OUT = process.env.SHOT_DIR ?? 'shots'
const TAG = process.env.SHOT_TAG ?? 'After'
const URL = process.env.SHOT_URL ?? 'http://127.0.0.1:5173/'
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] })

async function run(view, phone) {
  const p = await b.newPage({ viewport: view, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(URL, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await p.waitForFunction(() => !!window.__appStore, null, { timeout: 180000 })
  await p.waitForTimeout(3000)
  const launch = p.locator('button', { hasText: /^Launch$/ }).first()
  if (await launch.count()) { await launch.click(); await p.waitForTimeout(4000) }
  await p.evaluate(() => {
    const s = window.__appStore.getState()
    s.startDrawnProject({ widthMm: 9000, depthMm: 7000, wallTypeKey: 'wood-2x6', floor: 'slab', name: 'Roof split' })
    window.__appStore.getState().standWalls()
    window.__appStore.getState().putRoofOn({ element: 'gable', pitch: '6:12' })
  })
  await p.waitForTimeout(8000)
  const aim = async () => p.evaluate(() => {
    const ov = window.__appStore.getState().floorplanOverlay
    const W = ov.scale[0], D = ov.scale[1]
    const x = ov.position[0], z = ov.position[1]
    const dist = Math.max(W, D) * 1.55
    const ctrl = window.__controls?.current
    const cam = window.__camera
    ctrl.target.set(x, 3.4, z)
    cam.position.set(x + dist * 0.75, 3.4 + dist * 0.7, z + dist * 0.95)
    ctrl.update()
  })
  const shot = async (amount, name) => {
    await p.evaluate((a) => window.__appStore.getState().setExplodeAmount(a), amount)
    await aim()
    await p.waitForTimeout(5000)
    await p.screenshot({ path: `${OUT}/${TAG} ${name}.png` })
  }
  const label = phone ? 'phone' : 'PC'
  await shot(0, `${label}, together`)
  if (phone) await shot(0.5, `${label}, halfway apart`)
  await shot(1, `${label}, pulled apart`)
  const slopes = await p.evaluate(() => {
    let n = 0
    window.__scene?.traverse((o) => { if (/^roof-slope-/.test(o.name)) n++ })
    return n
  })
  console.log(`${TAG} ${label}: roofs ${await p.evaluate(() => window.__appStore.getState().roofAreas.length)}, slope groups ${slopes}, page errors ${errors.length}${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`)
  await p.close()
}

await run({ width: 360, height: 640 }, true)
await run({ width: 1366, height: 768 }, false)
await b.close()
