// Graphics upgrade stills (31 Dec 2026): the same house before (main) and after
// (graphics-upgrade), at phone size (360x640, a 3x screen) and in a PC window
// (1366x768). A wood house with a 6:12 gable, then a steel-stud box up close,
// because steel had nothing to reflect before. Dev server on SHOT_URL.
// `?gfxhold=1` pins the resolution at its ceiling: this runner has no graphics
// card, so every frame is slow and the stepping would take it down to 1x.
import { chromium } from 'playwright'
const OUT = process.env.SHOT_DIR ?? 'shots'
const TAG = process.env.SHOT_TAG ?? 'After'
const URL = (process.env.SHOT_URL ?? 'http://127.0.0.1:5173/') + '?gfxhold=1'
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] })

async function run(view, phone) {
  const p = await b.newPage({ viewport: view, deviceScaleFactor: phone ? 3 : 1, isMobile: phone, hasTouch: phone })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(URL, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await p.waitForFunction(() => !!window.__appStore, null, { timeout: 180000 })
  await p.waitForTimeout(3000)
  const launch = p.locator('button', { hasText: /^Launch$/ }).first()
  if (await launch.count()) { await launch.click(); await p.waitForTimeout(4000) }
  const label = phone ? 'phone' : 'PC'
  const build = async (wallTypeKey, roof) => {
    await p.evaluate(([w, r]) => {
      const s = window.__appStore.getState()
      s.startDrawnProject({ widthMm: 9000, depthMm: 7000, wallTypeKey: w, floor: 'slab', name: 'Graphics' })
      window.__appStore.getState().standWalls()
      if (r) window.__appStore.getState().putRoofOn({ element: 'gable', pitch: '6:12' })
    }, [wallTypeKey, roof])
    await p.waitForTimeout(9000)
  }
  const aim = async (k, h) => p.evaluate(([k, h]) => {
    const ov = window.__appStore.getState().floorplanOverlay
    const W = ov.scale[0], D = ov.scale[1]
    const x = ov.position[0], z = ov.position[1]
    const dist = Math.max(W, D) * k
    const ctrl = window.__controls?.current
    const cam = window.__camera
    ctrl.target.set(x, h, z)
    cam.position.set(x + dist * 0.85, h + dist * 0.8, z + dist * 0.6)
    ctrl.update()
  }, [k, h])
  const shot = async (name) => {
    await p.waitForTimeout(5000)
    await p.screenshot({ path: `${OUT}/${TAG} ${label}, ${name}.png` })
  }
  await build('wood-2x6', true)
  await aim(2.1, 3.4); await shot('wood house')
  await aim(0.5, 1.4); await shot('wood framing up close')
  await build('steel-3-5-8', false)
  await aim(0.5, 1.4); await shot('steel studs up close')
  const info = await p.evaluate(() => {
    const gl = window.__scene && document.querySelector('canvas')
    return { canvas: gl ? [gl.width, gl.height] : null, dpr: window.devicePixelRatio }
  })
  console.log(`${TAG} ${label}: canvas ${JSON.stringify(info)}, page errors ${errors.length}${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`)
  await p.close()
}

await run({ width: 360, height: 640 }, true)
await run({ width: 1366, height: 768 }, false)
await b.close()
