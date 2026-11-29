#!/usr/bin/env node
/**
 * The bench bot, run headless: `node scripts/bench-sweep.mjs`.
 *
 * Loads scripts/bench-sweep-core.ts through vite's SSR loader with no app
 * config (no plugins, no dev server, no browser), runs every branded member on
 * the bench across the job grid, and writes:
 *
 *   docs/failure-maps/<part>.json   every run for that member
 *   docs/failure-maps/<part>.md     where it holds, where it breaks, sim vs maker
 *   docs/failure-maps/bench-count.json   the running total of bench runs
 *   docs/failure-maps/out/theprints3d-bench.sql   (not committed) the
 *       collector's reference_records rows, replacing this set
 *
 * With CLOUDFLARE_API_TOKEN set (the nightly workflow), the workflow loads that
 * SQL into the collector's D1 database. Without it, the maps are the result.
 *
 * Bench runs are the model's own predictions on the maker's numbers. They are
 * never users and never user runs, and they never go to the records table.
 */
import { createServer } from 'vite'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'docs', 'failure-maps')
const SQL_DIR = join(OUT, 'out')

const git = (...args) => execFileSync('git', ['-C', ROOT, ...args]).toString().trim()
const modelRev = process.env.GITHUB_SHA ? process.env.GITHUB_SHA.slice(0, 7) : git('rev-parse', '--short', 'HEAD')

const server = await createServer({
  root: ROOT,
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: 'custom',
})

let result, partMarkdown, SET_NAME
try {
  const core = await server.ssrLoadModule('/scripts/bench-sweep-core.ts')
  partMarkdown = core.partMarkdown
  SET_NAME = core.SET_NAME
  const t0 = Date.now()
  result = core.runSweep({ modelRev })
  console.log(`swept ${result.maps.length} parts, ${result.runCount} runs (${result.failedCount} reached factored resistance, ${result.heldCount} held) in ${Date.now() - t0} ms`)
} finally {
  await server.close()
}

mkdirSync(SQL_DIR, { recursive: true })
for (const m of result.maps) {
  const json = { generatedAt: result.generatedAt, modelRev: result.modelRev, rampMax: result.rampMax, rampStep: result.rampStep, ...m }
  writeFileSync(join(OUT, `${m.part}.json`), JSON.stringify(json, null, 1) + '\n')
  writeFileSync(join(OUT, `${m.part}.md`), partMarkdown(m, result))
}

// The running total. It counts runs the bench has made, night after night: the
// number to quote as bench runs. Never users, never user runs.
const countFile = join(OUT, 'bench-count.json')
const prev = existsSync(countFile) ? JSON.parse(readFileSync(countFile, 'utf8')) : null
const count = {
  what: 'Bench runs: every branded member on the bench run to failure across a grid of jobs, in the app model, on the maker\'s own figures. Not users. Not user runs.',
  totalBenchRuns: (prev?.totalBenchRuns ?? 0) + result.runCount,
  runsPerSweep: result.runCount,
  sweeps: (prev?.sweeps ?? 0) + 1,
  partsSwept: result.maps.length,
  parts: result.maps.map((m) => m.part),
  lastRun: result.generatedAt,
  modelRev: result.modelRev,
}
writeFileSync(countFile, JSON.stringify(count, null, 2) + '\n')

// The collector's reference set: replaced whole, every sweep.
const COLS = ['id', 'v', 'app', 'domain', 'at', 'received_at', 'subject', 'family', 'level', 'severity',
  'severity_scale', 'failure', 'metrics', 'basis', 'manufacturer', 'part_number', 'set_name', 'model_rev']
const lit = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`)
const rowOf = (r) => ({
  ...r,
  received_at: r.at,
  severity_scale: r.severityScale ?? r.severity_scale ?? null,
  part_number: r.partNumber ?? r.part_number ?? null,
  set_name: SET_NAME,
  model_rev: result.modelRev,
})
const lines = [`DELETE FROM reference_records WHERE set_name = ${lit(SET_NAME)};`]
for (let i = 0; i < result.rows.length; i += 50) {
  const chunk = result.rows.slice(i, i + 50).map(rowOf).map((r) => `(${COLS.map((c) => lit(r[c])).join(',')})`)
  lines.push(`INSERT OR REPLACE INTO reference_records (${COLS.join(',')}) VALUES\n${chunk.join(',\n')};`)
}
writeFileSync(join(SQL_DIR, `${SET_NAME}.sql`), lines.join('\n') + '\n')

console.log(`maps in docs/failure-maps; total bench runs ${count.totalBenchRuns} over ${count.sweeps} sweeps`)
