#!/usr/bin/env node
/**
 * The nightly arena runs: `node scripts/arena-standings.mjs [previous.json] [out.json]`.
 *
 * Loads scripts/arena-standings-core.ts through vite's SSR loader with no app
 * config (as bench-sweep.mjs does), runs every member on the bench under every
 * job and tonight's random battles, and adds them to the previous standings.
 * With no previous file it starts from nothing.
 *
 *   ARENA_BATTLES  battles to run tonight (default 10000)
 *   ARENA_SEED     seed for tonight's deal (default: today's date)
 */
import { createServer } from 'vite'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [prevPath, outPath = resolve(ROOT, 'public', 'arena-standings.json')] = process.argv.slice(2)
const battles = Number(process.env.ARENA_BATTLES ?? 10000)
const today = new Date()
const seed = Number(process.env.ARENA_SEED ?? Number(today.toISOString().slice(0, 10).replace(/-/g, '')))

let modelRev = 'local'
try {
  modelRev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }).toString().trim()
} catch {}

const previous = prevPath && existsSync(prevPath) ? JSON.parse(readFileSync(prevPath, 'utf8')) : null

const server = await createServer({
  root: ROOT,
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: 'custom',
})
let data
try {
  const core = await server.ssrLoadModule('/scripts/arena-standings-core.ts')
  const t0 = Date.now()
  data = core.nightInto(previous, { seed, battles, modelRev, at: today })
  console.log(
    `tonight: ${data.lastNight.battles} battles + ${data.lastNight.soloRuns} grid runs in ${((Date.now() - t0) / 1000).toFixed(1)} s; ` +
      `total ${data.totals.runs} runs over ${data.nights} night(s), ${Object.keys(data.grid).length} members`,
  )
} finally {
  await server.close()
}
mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, JSON.stringify(data) + '\n')
console.log(`wrote ${outPath}`)
