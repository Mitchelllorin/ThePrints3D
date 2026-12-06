/**
 * THE MARK, FROM ONE PLAN.
 *
 * The house in the mark is modelled from the print under it. Both come out of
 * the same numbers below — the footprint, the wall thickness, the door and the
 * window — so the print is the house's own plan and cannot drift from it:
 * move the door here and it moves in the walls AND on the print.
 *
 * Then the model is exploded and the print is not:
 *   - each wall panel slides straight out along its own face and lifts up,
 *   - each roof slope slides out along its own pitch and lifts up,
 *   - the slab lifts clear of the print.
 * You explode the model. You do not explode the drawing.
 *
 * Writes every brand SVG: mark (transparent), icon (navy tile), maskable,
 * adaptive foreground + background, splash. Then run brand-assets.mjs for the
 * PNGs.
 *
 *   node scripts/brand-mark.mjs && node scripts/brand-assets.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CAP_FIT, DIGIT_ADVANCE, contours } from '../src/brand/flatTop.ts'

const root = resolve(import.meta.dirname, '..')
const out = (f, s) => { writeFileSync(resolve(root, 'public/brand', f), s); console.log('wrote public/brand/' + f) }

// ── THE PLAN (world units; u runs to the lower right, v to the lower left) ──
const A = 56          // half the footprint
const T = 10          // wall thickness
const H = 56          // wall height
const DOOR = { v0: 8, v1: 30, h: 40 }            // in the front-right wall (u = +A)
const WIN = { u0: -38, u1: -14, z0: 22, z1: 42 } // in the front-left wall (v = +A)

// ── THE EXPLODE ─────────────────────────────────────────────────────────────
const SLAB = { z0: 54, z1: 62 }   // the slab, lifted clear of the print
const WALL_OUT = 22               // each wall slides out along its face...
const WALL_Z = SLAB.z1 + 30       // ...and lifts clear of the slab
const ROOF_Z = WALL_Z + H + 26    // eave height once the roof is lifted
const RISE = 40                   // ridge above the eave
const OVER = 6                    // eave overhang
const ROOF_OUT = 10               // each slope slides out along its pitch

// Isometric 2:1. The print is the ground plane z = 0, centred on (CX, CY).
const CX = 256, CY = 350
const P = (u, v, z = 0) => [CX + (u - v), CY + (u + v) / 2 - z]
const f = (n) => Math.round(n * 10) / 10
const pts = (list) => list.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L')
const poly = (list, attrs) => `<path d="M${pts(list)} Z" ${attrs}/>`
const line = (list, attrs) => `<path d="M${pts(list)}" ${attrs}/>`

/** A box's three visible faces: top (+z), the +u face, the +v face. */
function box({ u0, u1, v0, v1, z0, z1 }, c) {
  const top = [P(u0, v0, z1), P(u1, v0, z1), P(u1, v1, z1), P(u0, v1, z1)]
  const fu = [P(u1, v0, z1), P(u1, v1, z1), P(u1, v1, z0), P(u1, v0, z0)]
  const fv = [P(u0, v1, z1), P(u1, v1, z1), P(u1, v1, z0), P(u0, v1, z0)]
  return [poly(fu, `fill="${c.u}"`), poly(fv, `fill="${c.v}"`), poly(top, `fill="${c.top}"`)].join('\n    ')
}

function house({ grid = true, gridStroke = '#9fbdea', gridOpacity = 0.85, mask = true } = {}) {
  const g = []

  // the blueprint grid everything sits on
  if (grid) {
    const G = 112, s = 28, lines = []
    for (let k = -G; k <= G; k += s) {
      lines.push(line([P(k, -G), P(k, G)], ''))
      lines.push(line([P(-G, k), P(G, k)], ''))
    }
    g.push(`<g ${mask ? 'mask="url(#gridMask)" ' : ''}stroke="${gridStroke}" stroke-width="2" fill="none" opacity="${gridOpacity}">\n    ${lines.join('\n    ')}\n  </g>`)
  }

  // ── THE PRINT: the sheet, then the house's own plan on it ──
  const S = A + 22
  g.push(poly([P(-S, -S), P(S, -S), P(S, S), P(-S, S)], 'fill="#14294c" fill-opacity=".92" stroke="#5b8ac7" stroke-width="2"'))
  const I = A - T
  // Outer face, broken where the door and the window are.
  const outer = [
    [P(-A, -A), P(A, -A)],
    [P(-A, -A), P(-A, A)],
    [P(A, -A), P(A, DOOR.v0)], [P(A, DOOR.v1), P(A, A)],
    [P(-A, A), P(WIN.u0, A)], [P(WIN.u1, A), P(A, A)],
  ]
  g.push(`<g stroke="#cfe0fa" stroke-width="3.2" fill="none" stroke-linecap="round">\n    ${outer.map((l) => line(l, '')).join('\n    ')}\n  </g>`)
  // Inner face — the wall's thickness, with the same two breaks.
  const inner = [
    [P(-I, -I), P(I, -I)],
    [P(-I, -I), P(-I, I)],
    [P(I, -I), P(I, DOOR.v0)], [P(I, DOOR.v1), P(I, I)],
    [P(-I, I), P(WIN.u0, I)], [P(WIN.u1, I), P(I, I)],
  ]
  g.push(`<g stroke="#8fb3e8" stroke-width="2.2" fill="none" stroke-linecap="round">\n    ${inner.map((l) => line(l, '')).join('\n    ')}\n  </g>`)
  // Jambs, the window's glass line, the door leaf and its swing.
  const r = DOOR.v1 - DOOR.v0
  const arc = []
  for (let i = 0; i <= 16; i++) {
    const t = (i / 16) * (Math.PI / 2)
    arc.push(P(I - r * Math.sin(t), DOOR.v1 - r * Math.cos(t)))
  }
  const detail = [
    line([P(A, DOOR.v0), P(I, DOOR.v0)], ''), line([P(A, DOOR.v1), P(I, DOOR.v1)], ''),
    line([P(WIN.u0, A), P(WIN.u0, I)], ''), line([P(WIN.u1, A), P(WIN.u1, I)], ''),
    // the window: sill lines on both faces and the glass between, all thin
    line([P(WIN.u0, A), P(WIN.u1, A)], 'stroke-width="1.4"'),
    line([P(WIN.u0, I), P(WIN.u1, I)], 'stroke-width="1.4"'),
    line([P(WIN.u0, A - T / 2), P(WIN.u1, A - T / 2)], 'stroke-width="1.4"'),
    line([P(I, DOOR.v1), P(I - r, DOOR.v1)], ''),
    line(arc.reverse(), 'stroke-width="2" stroke-dasharray="0"'),
  ]
  g.push(`<g stroke="#cfe0fa" stroke-width="2.4" fill="none" stroke-linecap="round">\n    ${detail.join('\n    ')}\n  </g>`)

  // ── FLOOR SLAB ──
  g.push(box({ u0: -A, u1: A, v0: -A, v1: A, ...SLAB }, { top: '#b4c6e6', u: '#8da5cc', v: '#9fb4d6' }))

  // ── WALLS — four panels, each out along its own face and up ──
  const z0 = WALL_Z, z1 = WALL_Z + H, e = WALL_OUT
  const backLeft = { u0: -A - e, u1: -A + T - e, v0: -A, v1: A, z0, z1 }
  const backRight = { u0: -A + T, u1: A - T, v0: -A - e, v1: -A + T - e, z0, z1 }
  const frontLeft = { u0: -A + T, u1: A - T, v0: A - T + e, v1: A + e, z0, z1 }
  const frontRight = { u0: A - T + e, u1: A + e, v0: -A, v1: A, z0, z1 }
  g.push(box(backLeft, { top: '#e8effb', u: '#b9cae7', v: '#c3d2ec' }))
  g.push(box(backRight, { top: '#e8effb', u: '#c3d2ec', v: '#a7bbdc' }))
  g.push(box(frontLeft, { top: '#e8effb', u: '#c3d2ec', v: '#3f5f9e' }))
  // the window, on the front-left wall's outer face
  const wv = A + e
  g.push(poly([P(WIN.u0, wv, z0 + WIN.z1), P(WIN.u1, wv, z0 + WIN.z1), P(WIN.u1, wv, z0 + WIN.z0), P(WIN.u0, wv, z0 + WIN.z0)], 'fill="#dce7f8"'))
  g.push(box(frontRight, { top: '#e8effb', u: '#4d72b8', v: '#c3d2ec' }))
  // the door, on the front-right wall's outer face
  const du = A + e
  g.push(poly([P(du, DOOR.v0, z0 + DOOR.h), P(du, DOOR.v1, z0 + DOOR.h), P(du, DOOR.v1, z0), P(du, DOOR.v0, z0)], 'fill="#2b4478"'))

  // ── ROOF — two slopes, each out along its own pitch and up ──
  const R = A + OVER
  const run = R, len = Math.hypot(run, RISE)
  const nv = (run === 0 ? 0 : RISE / len) * ROOF_OUT, nz = (run / len) * ROOF_OUT
  // Each half is a wedge: its slope, and its half of the gable on the +u end.
  const half = (sv, fill) => {
    const dv = sv * nv, dz = nz
    const eave = [P(-R, sv * R + dv, ROOF_Z + dz), P(R, sv * R + dv, ROOF_Z + dz)]
    const ridge = [P(R, dv, ROOF_Z + RISE + dz), P(-R, dv, ROOF_Z + RISE + dz)]
    const gable = [P(R, sv * R + dv, ROOF_Z + dz), P(R, dv, ROOF_Z + RISE + dz), P(R, dv, ROOF_Z + dz)]
    return [
      poly(gable, 'fill="#3f5f9e" stroke="#5b83c9" stroke-width="2.4" stroke-linejoin="round"'),
      poly([...eave, ...ridge], `fill="${fill}" stroke="#5b83c9" stroke-width="3" stroke-linejoin="round"`),
    ].join('\n  ')
  }
  g.push(half(-1, 'url(#roofBack)'))
  g.push(half(+1, 'url(#roofFront)'))

  return g.join('\n  ')
}

const DEFS = `<defs>
    <linearGradient id="roofFront" x1="0.1" y1="0" x2="0.8" y2="1">
      <stop offset="0" stop-color="#b3cdf8" stop-opacity=".94"/>
      <stop offset="1" stop-color="#6d97dd" stop-opacity=".86"/>
    </linearGradient>
    <linearGradient id="roofBack" x1="0.1" y1="0" x2="0.8" y2="1">
      <stop offset="0" stop-color="#9dbbef" stop-opacity=".95"/>
      <stop offset="1" stop-color="#5f86cf" stop-opacity=".9"/>
    </linearGradient>
    <radialGradient id="gridFalloff" cx="0.5" cy="0.66" r="0.5">
      <stop offset="0.45" stop-color="#fff" stop-opacity="1"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <mask id="gridMask"><rect width="512" height="512" fill="url(#gridFalloff)"/></mask>
  </defs>`

const NOTE = `<!-- GENERATED by scripts/brand-mark.mjs — edit the plan there, not these points.
       The house is modelled from the print under it: one footprint, one wall
       thickness, one door, one window. The model explodes (slab up; each wall
       out along its face and up; each roof slope out along its pitch and up).
       The print does not. -->`

const svg = (size, body, label = true) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"${label ? ' role="img" aria-label="ThePrints3D"' : ''}>\n  ${label ? '<title>ThePrints3D</title>\n  ' : ''}${NOTE}\n  ${DEFS}\n  ${body}\n</svg>\n`

// Without the grid the art spans y ~92 (top of the roof) to 428 (front of the sheet).
const ART_CY = 260
const fit = (scale, cy = 256) => `transform="translate(256 ${cy}) scale(${scale}) translate(-256 -${ART_CY})"`

// mark — transparent, for any surface
out('mark.svg', svg(512, house()))

// icon — the app tile on brand navy
out('icon.svg', svg(512, `<rect width="512" height="512" fill="#0f172a"/>\n  <g ${fit(1.2)}>\n  ${house({ grid: false })}\n  </g>`))

// maskable — farthest point 189 from centre x 1.05, inside the 205 safe circle
out('maskable.svg', svg(512, `<rect width="512" height="512" fill="#0f172a"/>\n  <g ${fit(1.05)}>\n  ${house({ grid: false })}\n  </g>`))

// Android adaptive icon: foreground x 0.8 keeps it inside the 156 px safe circle (66 of 108 dp), background navy
out('adaptive-foreground.svg', svg(512, `<g ${fit(0.8)}>\n  ${house({ grid: false })}\n  </g>`, false))
out('adaptive-background.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0f172a"/></svg>\n`)

// ── THE SPLASH WORDMARK ─────────────────────────────────────────────────────
// Drawn as paths, not <text>: the same typeface the in-app 3D wordmark uses
// (Helvetiker bold) and the same DRAWN flat-top 3 at the letters' full height
// (src/brand/flatTop.ts), so the splash cannot fall back to a system font's
// round 3 or set the 3 smaller than the letters.
const font = JSON.parse(readFileSync(resolve(root, 'public/fonts/helvetiker_bold.typeface.json'), 'utf8'))

/** One typeface glyph as an SVG path at (x0, baseline), scale k (font units -> px, y flipped). */
function glyphPath(ch, x0, base, k) {
  const g = font.glyphs[ch]
  if (!g?.o) return ''
  const t = g.o.trim().split(/\s+/)
  const X = (v) => f(x0 + Number(v) * k), Y = (v) => f(base - Number(v) * k)
  let d = '', i = 0
  while (i < t.length) {
    const c = t[i++]
    if (c === 'm') d += `M${X(t[i++])} ${Y(t[i++])}`
    else if (c === 'l') d += `L${X(t[i++])} ${Y(t[i++])}`
    else if (c === 'q') { const x = t[i++], y = t[i++], cx = t[i++], cy = t[i++]; d += `Q${X(cx)} ${Y(cy)} ${X(x)} ${Y(y)}` }
    else if (c === 'b') { const x = t[i++], y = t[i++], c1x = t[i++], c1y = t[i++], c2x = t[i++], c2y = t[i++]; d += `C${X(c1x)} ${Y(c1y)} ${X(c2x)} ${Y(c2y)} ${X(x)} ${Y(y)}` }
  }
  return d
}

function wordmark({ cx, base, cap }) {
  const k = cap / 1013 // Helvetiker bold capitals stand 1013 units
  const SHEAR = 0.26   // the italic lean, as in the 3D wordmark
  const GAP = 60 * k
  const words = [
    { text: 'The', color: '#2f80ff', shear: 0 },
    { text: 'Prints', color: '#ffa033', shear: SHEAR },
    { text: '3D', color: '#2fe070', shear: 0 },
  ]
  const adv = (ch) => (ch === '3' ? DIGIT_ADVANCE : font.glyphs[ch].ha) * k
  const widths = words.map((w) => [...w.text].reduce((a, ch) => a + adv(ch), 0))
  // a leaning word pushes the next one on by its lean, so nothing touches
  // (Prints ends in a lowercase s, so the lean that matters is at x-height.)
  const lean = words.map((w) => w.shear * cap * 0.6)
  const total = widths.reduce((a, b) => a + b, 0) + GAP * 2 + lean[1]
  let x = cx - total / 2
  const parts = []
  words.forEach((w, wi) => {
    const shapes = []
    let gx = x
    for (const ch of w.text) {
      if (ch === '3') {
        const s3 = k * CAP_FIT
        for (const c of contours('3')) shapes.push(`M${c.map(([px, py]) => `${f(gx + px * s3)} ${f(base - py * s3)}`).join(' L')} Z`)
      } else shapes.push(glyphPath(ch, gx, base, k))
      gx += adv(ch)
    }
    // shear about the baseline: x' = x - shear * (y - base)
    const tf = w.shear ? ` transform="matrix(1 0 ${-w.shear} 1 ${f(w.shear * base)} 0)"` : ''
    parts.push(`<g fill="${w.color}"${tf}>${shapes.map((d) => `<path d="${d}"/>`).join('')}</g>`)
    x += widths[wi] + GAP + lean[wi]
  })
  return `<g aria-label="ThePrints3D">\n    ${parts.join('\n    ')}\n  </g>`
}

// cap 126 keeps the wordmark ~1030 px wide: a portrait phone's CENTER_CROP
// shows only the middle ~1230 px of this 2732 square.
// splash — replace the house group and the wordmark; keep the ground and notes
const splashPath = resolve(root, 'public/brand/splash.svg')
const splash = readFileSync(splashPath, 'utf8')
const start = splash.indexOf('<g transform="translate(1366,1180)')
const end = splash.indexOf('<!-- wordmark')
if (start < 0 || end < 0) throw new Error('splash.svg: could not find the house group to replace')
const splashHouse = `<g transform="translate(1366,1180) scale(1.7) translate(-256,-${ART_CY})">\n  ${DEFS.replace(/id="(\w+)"/g, 'id="s$1"').replace(/url\(#(\w+)\)/g, 'url(#s$1)')}\n  ${house({ gridStroke: '#31507f', gridOpacity: 0.8, mask: false }).replace(/url\(#(\w+)\)/g, 'url(#s$1)')}\n  </g>\n\n  `
const splashWord = `<!-- wordmark: The (blue) · Prints (orange, italic) · 3D (green), drawn from
       Helvetiker bold with the flat-top 3 at full cap height (scripts/brand-mark.mjs) -->\n  ${wordmark({ cx: 1366, base: 1700, cap: 126 })}\n</svg>\n`
writeFileSync(splashPath, splash.slice(0, start) + splashHouse + splashWord)
console.log('wrote public/brand/splash.svg')
