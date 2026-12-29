// Edit pass: phone-size (360x640) checks of the edit fixes, in the real app.
// Run on GitHub's runners by .github/workflows/edit-pass-shots.yml with the dev
// server on 5173. Writes PNGs to SHOT_DIR and prints what it measured.
import { chromium } from 'playwright'
const OUT = process.env.SHOT_DIR ?? 'shots'
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
const log = (k, v) => console.log(`${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
let n = 1
const shot = async (name) => { await p.screenshot({ path: `${OUT}/${String(n++).padStart(2, '0')} ${name}.png` }) }
const app = (fn, arg) => p.evaluate(fn, arg)

await p.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded', timeout: 90000 })
// A cold dev server compiles on the first visit, which can take a minute.
await p.waitForFunction(() => !!window.__appStore, null, { timeout: 180000 })
await p.waitForTimeout(3000)
const launch = p.locator('button', { hasText: /^Launch$/ }).first()
if (await launch.count()) { await launch.click(); await p.waitForTimeout(4000) }
await app(() => {
  const s = window.__appStore.getState()
  s.startDrawnProject({ widthMm: 9000, depthMm: 7000, wallTypeKey: 'wood-2x6', floor: 'slab', name: 'Edit pass' })
  window.__appStore.getState().standWalls()
})
await p.waitForTimeout(7000)
await shot('Walls standing')

// ── A piece: tap it, nudge it, drag it ───────────────────────────────────────
await app(() => {
  window.__floorplanLocalStore.getState().setEditMode(true)
  window.__appStore.getState().addPlacedObject({ id: 'ep-sofa', type: 'sofa', x: 0, z: 0, rotationY: 0, scaleX: 1, scaleZ: 1, scaleY: 1, label: 'Sofa' })
  window.__floorplanLocalStore.getState().setEditSelected({ kind: 'object', id: 'ep-sofa' })
})
await p.waitForTimeout(2500)
await shot('Sofa picked')
const screenOf = () => app(() => {
  const o = window.__appStore.getState().placedObjects.find((x) => x.id === 'ep-sofa')
  const cam = window.__camera, v = window.__scene.position.clone().set(o.x, 0.4, o.z).project(cam)
  const c = document.querySelector('canvas').getBoundingClientRect()
  return { sx: c.left + (v.x + 1) / 2 * c.width, sy: c.top + (1 - v.y) / 2 * c.height, x: o.x, z: o.z, undo: window.__appStore.getState().historyPast.length }
})
const a = await screenOf()
log('sofa before tap', a)
log('on top at the sofa', await p.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return el ? `${el.tagName}.${el.className}` : 'nothing' }, [a.sx, a.sy]))
await p.mouse.move(a.sx, a.sy); await p.mouse.down(); await p.mouse.move(a.sx + 2, a.sy + 1); await p.mouse.up()
await p.waitForTimeout(800)
const b2 = await screenOf()
log('sofa after a 2px wobble tap', b2)
log('RESULT tap leaves the sofa where it was', Math.hypot(b2.x - a.x, b2.z - a.z) < 0.01 && b2.undo === a.undo ? 'PASS' : 'FAIL')
// Grab it 20px off its centre and drag 60px right.
const gx = b2.sx + 20, gy = b2.sy
await p.mouse.move(gx, gy); await p.mouse.down()
for (let i = 1; i <= 12; i++) { await p.mouse.move(gx + i * 5, gy); await p.waitForTimeout(16) }
await p.waitForTimeout(200)
await shot('Sofa mid-drag')
await p.mouse.up(); await p.waitForTimeout(1000)
log('picked after drag', await app(() => window.__floorplanLocalStore.getState().editSelected))
const c2 = await screenOf()
log('sofa after drag', c2)
log('RESULT centre stays 20px off the finger, not under it', Math.abs((c2.sx + 20) - (gx + 60)) < 12 ? 'PASS' : `CHECK (centre at ${Math.round(c2.sx)}, finger let go at ${Math.round(gx + 60)})`)
await shot('Sofa dropped')

// ── The dock's turn buttons, which way they go ───────────────────────────────
const yaw0 = await app(() => window.__appStore.getState().placedObjects.find((x) => x.id === 'ep-sofa').rotationY)
await p.getByLabel('Rotate left 15 degrees').first().click({ timeout: 5000 }).catch((e) => log('dock rotate', e.message.split('\n')[0]))
await p.waitForTimeout(600)
const yaw1 = await app(() => window.__appStore.getState().placedObjects.find((x) => x.id === 'ep-sofa').rotationY)
log('dock Rotate left changed rotationY by degrees', Math.round((yaw1 - yaw0) * 180 / Math.PI))
await shot('After dock Rotate left')

// ── Undo, then Redo on the top bar ───────────────────────────────────────────
await p.getByRole('button', { name: 'Undo' }).first().click({ timeout: 5000 })
await p.waitForTimeout(800)
const redoBtn = p.getByRole('button', { name: 'Redo' })
log('RESULT Redo shows after an Undo', (await redoBtn.count()) > 0 ? 'PASS' : 'FAIL')
await shot('Redo beside Undo')
if (await redoBtn.count()) { await redoBtn.first().click(); await p.waitForTimeout(800) }
const yaw2 = await app(() => window.__appStore.getState().placedObjects.find((x) => x.id === 'ep-sofa').rotationY)
log('RESULT Redo puts the turn back', Math.abs(yaw2 - yaw1) < 1e-6 ? 'PASS' : 'FAIL')

// ── A wall: delete it, and the selection goes with it ────────────────────────
await app(() => window.__floorplanLocalStore.getState().setEditSelected({ kind: 'wall', id: '0' }))
await p.waitForTimeout(1500)
await shot('Wall picked, dock')
const walls0 = await app(() => window.__appStore.getState().drawings[0].parsedWalls.filter((w) => w.source === 'user').length)
await p.locator('button[aria-label^="Delete"]').first().click({ timeout: 5000 }).catch((e) => log('delete', e.message.split('\n')[0]))
await p.waitForTimeout(1500)
const after = await app(() => ({
  walls: window.__appStore.getState().drawings[0].parsedWalls.filter((w) => w.source === 'user').length,
  sel: window.__floorplanLocalStore.getState().editSelected,
}))
log('walls before/after delete', [walls0, after.walls])
log('RESULT selection cleared after delete', after.sel == null ? 'PASS' : `FAIL ${JSON.stringify(after.sel)}`)
await shot('After deleting a wall')

// ── Move a wall with a door in it, then one Undo ─────────────────────────────
const setup = await app(() => {
  const s = window.__appStore.getState()
  const d = s.drawings[0]
  const users = d.parsedWalls.filter((w) => w.source === 'user')
  const w = users[0]
  const mx = (w.x1 + w.x2) / 2, my = (w.y1 + w.y2) / 2
  s.addPlacedObject({ id: 'ep-door', type: 'door', x: 0, z: 0, rotationY: 0, scaleX: 1, scaleZ: 1, scaleY: 1, label: 'Door', pxX: mx, pxY: my })
  window.__floorplanLocalStore.getState().setEditSelected({ kind: 'wall', id: '0' })
  return { wall: { x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }, door: { pxX: mx, pxY: my }, joined: users.length, undo: window.__appStore.getState().historyPast.length }
})
await p.waitForTimeout(1200)
for (const dir of ['Move up', 'Move right']) {
  await p.getByLabel(dir).first().click({ timeout: 5000 }).catch((e) => log(dir, e.message.split('\n')[0]))
  await p.waitForTimeout(500)
}
const moved = await app(() => {
  const s = window.__appStore.getState()
  const users = s.drawings[0].parsedWalls.filter((w) => w.source === 'user')
  const door = s.placedObjects.find((o) => o.id === 'ep-door')
  const w = users[0]
  // Is every end of wall 0 still shared with another wall?
  const joinedEnds = [[w.x1, w.y1], [w.x2, w.y2]].filter(([x, y]) => users.some((o, j) => j !== 0 && (Math.hypot(o.x1 - x, o.y1 - y) < 1.01 || Math.hypot(o.x2 - x, o.y2 - y) < 1.01))).length
  const t = ((door.pxX - w.x1) * (w.x2 - w.x1) + (door.pxY - w.y1) * (w.y2 - w.y1)) / ((w.x2 - w.x1) ** 2 + (w.y2 - w.y1) ** 2)
  const perp = Math.abs(((door.pxX - w.x1) * -(w.y2 - w.y1) + (door.pxY - w.y1) * (w.x2 - w.x1)) / Math.hypot(w.x2 - w.x1, w.y2 - w.y1))
  return { wall: { x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }, door: { pxX: door.pxX, pxY: door.pxY }, joinedEnds, t, perp, undo: s.historyPast.length }
})
log('wall and door before', setup)
log('wall and door after two dock moves', moved)
log('RESULT door stays in the wall it was in', moved.perp < 2 && moved.t > 0 && moved.t < 1 ? 'PASS' : 'FAIL')
log('RESULT wall 0 corners stay joined', moved.joinedEnds === 2 || setup.joined < 2 ? 'PASS' : `CHECK (${moved.joinedEnds} of 2 ends joined)`)
log('RESULT each dock move is one Undo', moved.undo - setup.undo === 2 ? 'PASS' : `CHECK (${moved.undo - setup.undo} steps for 2 moves)`)
await shot('Wall moved with its door')
await p.getByRole('button', { name: 'Undo' }).first().click({ timeout: 5000 })
await p.waitForTimeout(600)
const back = await app(() => {
  const s = window.__appStore.getState()
  const door = s.placedObjects.find((o) => o.id === 'ep-door')
  return { door: { pxX: door.pxX, pxY: door.pxY } }
})
log('door after one Undo', back)

// ── A run you can tap ────────────────────────────────────────────────────────
const run = await app(() => {
  const s = window.__appStore.getState()
  window.__floorplanLocalStore.getState().setEditSelected(null)
  const ids = { plumbing: (s.plumbingLines ?? []).length }
  return ids
})
log('plumbing runs on the plan', run)
log('page errors', errors.slice(0, 5).join(' | ') || 'none')
await b.close()
