// Corner framing stills at phone size (360x640): an L corner, a T and an
// angled corner, close up. Run on GitHub's runners by edit-pass-shots.yml
// with the dev server on 5173. Writes PNGs to SHOT_DIR.
import { chromium } from 'playwright'
const OUT = process.env.SHOT_DIR ?? 'shots'
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
await p.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded', timeout: 90000 })
await p.waitForFunction(() => !!window.__appStore, null, { timeout: 180000 })
await p.waitForTimeout(3000)
const launch = p.locator('button', { hasText: /^Launch$/ }).first()
if (await launch.count()) { await launch.click(); await p.waitForTimeout(4000) }

const setup = await p.evaluate(() => {
  const s = window.__appStore.getState()
  s.startDrawnProject({ widthMm: 9000, depthMm: 7000, wallTypeKey: 'wood-2x6', floor: 'slab', name: 'Corners' })
  const st = window.__appStore.getState()
  const d = st.drawings[0]
  const users = d.parsedWalls.filter((w) => w.source === 'user')
  const xs = users.flatMap((w) => [w.x1, w.x2]), ys = users.flatMap((w) => [w.y1, w.y2])
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
  const t = users[0].thickness
  const mm = d.scaleMmPerPx ?? 23.5
  const px = (m) => (m * 1000) / mm
  // A T: a 2x4 partition from the middle of the bottom wall up 2.5 m.
  const midX = (minX + maxX) / 2
  // An angled corner: two 2x4 walls meeting at 40 degrees, standing free in the room.
  const ax = minX + px(1.5), ay = minY + px(2)
  const ang = (40 * Math.PI) / 180
  const wall = (x1, y1, x2, y2) => ({ x1, y1, x2, y2, thickness: t * (3.5 / 5.5), source: 'user', detectionConfidence: 1, level: 0, wallRole: 'interior-non-bearing' })
  st.addUserWalls(d.id, [
    wall(midX, maxY, midX, maxY - px(2.5)),
    wall(ax, ay, ax + px(2.2), ay),
    wall(ax, ay, ax + Math.cos(ang) * px(2.2), ay + Math.sin(ang) * px(2.2)),
  ])
  window.__appStore.getState().standWalls()
  return { corner: [minX, minY], tee: [midX, maxY], angled: [ax, ay] }
})
await p.waitForTimeout(8000)

const look = async (name, at, from) => {
  await p.evaluate(([at, from]) => {
    const s = window.__appStore.getState()
    const d = s.drawings[0], ov = s.floorplanOverlay
    const W = ov.scale[0], D = ov.scale[1]
    const iw = d.rasterWidth ?? 1400, ih = d.rasterHeight ?? 900
    const r = (ov.rotationDeg * Math.PI) / 180, c = Math.cos(r), sn = Math.sin(r)
    const lx = (at[0] / iw - 0.5) * W, lz = (at[1] / ih - 0.5) * D
    const x = ov.position[0] + lx * c + lz * sn, z = ov.position[1] - lx * sn + lz * c
    const ctrl = window.__controls?.current
    const cam = window.__camera
    ctrl.target.set(x, 1.1, z)
    cam.position.set(x + from[0], 1.1 + from[1], z + from[2])
    ctrl.update()
  }, [at, from])
  await p.waitForTimeout(2500)
  await p.screenshot({ path: `${OUT}/${name}.png` })
}
await look('Corner L, inside', setup.corner, [2.4, 1.0, 2.4])
// From straight above with the plates, blocking and slab hidden, so each stud
// and nailer reads as its own piece of wood, the way a plate layout does.
await p.evaluate(() => {
  window.__scene.traverse((o) => {
    const info = String(o.userData?.info ?? '')
    if (o.isMesh && /plate|track|blocking|sheath|wrap|board|slab|deck|gasket|poly|anchor|grade|floor/i.test(info)) o.visible = false
  })
})
await p.waitForTimeout(800)
const top = async (name, at) => {
  await p.evaluate((at) => {
    const s = window.__appStore.getState()
    const d = s.drawings[0], ov = s.floorplanOverlay
    const W = ov.scale[0], D = ov.scale[1]
    const iw = d.rasterWidth ?? 1400, ih = d.rasterHeight ?? 900
    const r = (ov.rotationDeg * Math.PI) / 180, c = Math.cos(r), sn = Math.sin(r)
    const lx = (at[0] / iw - 0.5) * W, lz = (at[1] / ih - 0.5) * D
    const x = ov.position[0] + lx * c + lz * sn, z = ov.position[1] - lx * sn + lz * c
    const ctrl = window.__controls?.current
    const cam = window.__camera
    // A long lens from high up, so it reads like a plan and not a fisheye.
    cam.fov = 8
    cam.updateProjectionMatrix()
    ctrl.target.set(x, 1.0, z)
    cam.position.set(x + 0.001, 14.0, z + 0.002)
    ctrl.update()
    window.__scene.traverse((o) => {
      const info = String(o.userData?.info ?? '')
      if (o.isMesh && /plate|track|blocking|sheath|wrap|board|slab|deck|gasket|poly|anchor|grade|floor/i.test(info)) o.visible = false
    })
  }, at)
  await p.waitForTimeout(2500)
  await p.screenshot({ path: `${OUT}/${name}.png` })
}
await top('Corner L, from above', setup.corner)
await top('Corner T, from above', setup.tee)
await top('Corner angled, from above', setup.angled)
console.log('corner shots page errors:', errors.slice(0, 5).join(' | ') || 'none')
await b.close()
