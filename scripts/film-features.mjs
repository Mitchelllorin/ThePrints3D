// Film ThePrints3D's features promo and its parts showcase (film branch, not for main).
//   node scripts/film-features.mjs probe film
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const MODE = process.argv[2] || 'probe'
const OUT = process.argv[3] || 'film'
const URL = 'http://127.0.0.1:5173/'
mkdirSync(OUT, { recursive: true })
const log = []
const note = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); log.push(s) }

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2 })
p.setDefaultTimeout(300000)
p.on('pageerror', (e) => note('pageerror', e.message))
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForTimeout(20000)
await p.goto(URL, { waitUntil: 'load', timeout: 300000 })
await p.waitForFunction(() => !!window.__appStore, null, { timeout: 300000 })
await p.waitForTimeout(6000)

let shot = 0
const snap = async (name) => {
  const f = `${String(++shot).padStart(2, '0')}-${name}`
  await p.screenshot({ path: join(OUT, `${f}.png`) })
  const ctl = await p.evaluate(() => [...document.querySelectorAll('button, [role="button"], a, input, select, [role="switch"]')]
    .map((el) => { const r = el.getBoundingClientRect(); return { t: (el.innerText || el.value || '').trim().slice(0, 40), a: el.getAttribute('aria-label') || '', ti: (el.getAttribute('title') || '').slice(0, 60), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } })
    .filter((c) => c.w > 0 && c.h > 0))
  writeFileSync(join(OUT, `${f}.json`), JSON.stringify(ctl, null, 1))
  note('snap', f, ctl.length, 'controls')
}
const click = async (re, scope = p) => {
  const l = scope.getByRole('button', { name: re }).first()
  if (!(await l.count())) { note('no button', String(re)); return false }
  await l.click({ timeout: 30000 }); await p.waitForTimeout(2500); return true
}

if (MODE === 'probe') {
  await snap('launch')
  await click(/^Launch$/i)
  await snap('start')
  await click(/Draw it/i)
  await snap('draw-blank')
  // An L-shaped house, then one inside wall.
  const P = [[60, 110], [300, 110], [300, 330], [190, 330], [190, 250], [60, 250]]
  const tap = async (x, y) => { await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(40); await p.mouse.up(); await p.waitForTimeout(600) }
  for (const [x, y] of P) await tap(x, y)
  await tap(P[0][0], P[0][1])
  await snap('draw-outside')
  await tap(190, 110); await tap(190, 250); await tap(190, 250); await p.waitForTimeout(800)
  await snap('draw-inside')
  note('walls', await p.evaluate(() => { const st = window.__appStore.getState(); const d = st.drawings.find((x) => x.id === st.floorplanOverlay?.drawingId) ?? st.drawings[0]; return d ? d.parsedWalls.length : -1 }))
  await click(/Frame it/i)
  await p.waitForTimeout(15000)
  await snap('framed')
  note('ui', await p.evaluate(() => { const u = window.__uiSettingsStore.getState(); return { memberColours: u.memberColours, nameFraming: u.nameFraming } }))
  // What the rail offers.
  for (const re of [/Framing/i, /Studs/i, /Layers/i, /Share/i]) {
    if (await click(re)) await snap(`rail-${String(re).replace(/[^a-z]/gi, '')}`)
  }
  await p.evaluate(() => window.__uiSettingsStore.getState().setUI?.({ nameFraming: true }))
  await p.waitForTimeout(6000)
  await snap('named')
  const kinds = await p.evaluate(async () => {
    const { memberKind } = await import('/src/services/memberColours.ts')
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('@react-three_fiber'))
    const fiber = await import(url)
    const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
    const st = fiber._roots.get(canvas).store.getState()
    const out = {}
    st.scene.traverse((o) => {
      if (!o.isMesh) return
      let u = null
      for (let n = o; n; n = n.parent) { if (n.userData && (n.userData.member || n.userData.info || n.userData.componentType)) { u = n.userData; break } }
      const k = u ? memberKind(u) : null
      const key = k ?? (u ? `other:${String(u.info ?? u.componentType ?? u.member).slice(0, 30)}` : 'untagged')
      out[key] = (out[key] || 0) + 1
    })
    return out
  })
  note('kinds', kinds)
  // Describe a building.
  await p.goto(URL, { waitUntil: 'load' }); await p.waitForTimeout(8000)
  await click(/^Launch$/i)
  await click(/Other ways to start/i)
  await snap('other-ways')
}

writeFileSync(join(OUT, 'log.txt'), log.join('\n'))
await b.close()
