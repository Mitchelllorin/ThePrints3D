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
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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

// New jobs per member per night, on top of the grid. See FRESH_RANGE.
const FRESH_PER_PART = Number(process.env.BENCH_FRESH_PER_PART ?? 1000)
const night = new Date().toISOString().slice(0, 10)

let result, fresh, partMarkdown, SET_NAME
try {
  const core = await server.ssrLoadModule('/scripts/bench-sweep-core.ts')
  partMarkdown = core.partMarkdown
  SET_NAME = core.SET_NAME
  const t0 = Date.now()
  result = core.runSweep({ modelRev })
  fresh = core.runFresh({ modelRev, seed: night, perPart: FRESH_PER_PART })
  console.log(`grid: ${result.maps.length} parts, ${result.runCount} runs (${result.failedCount} reached factored resistance, ${result.heldCount} held)`)
  console.log(`fresh: ${fresh.runCount} new jobs for ${night} (${fresh.failedCount} reached factored resistance), ${Date.now() - t0} ms`)
} finally {
  await server.close()
}

mkdirSync(SQL_DIR, { recursive: true })
for (const m of result.maps) {
  const json = { generatedAt: result.generatedAt, modelRev: result.modelRev, rampMax: result.rampMax, rampStep: result.rampStep, ...m }
  writeFileSync(join(OUT, `${m.part}.json`), JSON.stringify(json, null, 1) + '\n')
  writeFileSync(join(OUT, `${m.part}.md`), partMarkdown(m, result))
}

// The night's new jobs, kept: one compact file per night. A rerun on the same
// night replaces that night's file (same seed, same jobs), so it never counts twice.
const RUNS = join(OUT, 'runs')
mkdirSync(RUNS, { recursive: true })
const nightFile = join(RUNS, `${night}.json`)
const rerun = existsSync(nightFile)
writeFileSync(nightFile, JSON.stringify({
  night, modelRev, perPart: fresh.perPart,
  columns: ['span_in', 'tributary_in', 'live_psf', 'dead_psf', 'failed_at_x', 'limit', 'over_L360_at_x'],
  parts: fresh.parts,
}) + '\n')
const freshTotal = readdirSync(RUNS).filter((f) => f.endsWith('.json'))
  .reduce((n, f) => n + Object.values(JSON.parse(readFileSync(join(RUNS, f), 'utf8')).parts).reduce((k, l) => k + l.length, 0), 0)

// The running total: runs the bench has made, night after night, to quote as
// bench runs. Never users, never user runs. `distinctJobs` is the new-data part:
// the grid once, plus every night's fresh jobs.
const countFile = join(OUT, 'bench-count.json')
const prev = existsSync(countFile) ? JSON.parse(readFileSync(countFile, 'utf8')) : null
const tonight = result.runCount + fresh.runCount
const count = {
  what: "Bench runs: every branded member on the bench run to failure, in the app model, on the maker's own figures. Not users. Not user runs.",
  totalBenchRuns: rerun ? (prev?.totalBenchRuns ?? tonight) : (prev?.totalBenchRuns ?? 0) + tonight,
  distinctJobs: result.runCount + freshTotal,
  runsPerNight: tonight,
  gridRunsPerNight: result.runCount,
  freshJobsPerNight: fresh.runCount,
  nights: rerun ? (prev?.nights ?? 1) : (prev?.nights ?? 0) + 1,
  partsSwept: result.maps.length,
  parts: result.maps.map((m) => m.part),
  lastRun: result.generatedAt,
  modelRev: result.modelRev,
}
writeFileSync(countFile, JSON.stringify(count, null, 2) + '\n')

// The collector's reference rows. The grid set is replaced whole each night;
// the fresh set is added to and kept, keyed by the job itself.
const COLS = ['id', 'v', 'app', 'domain', 'at', 'received_at', 'subject', 'family', 'level', 'severity',
  'severity_scale', 'failure', 'metrics', 'basis', 'manufacturer', 'part_number', 'set_name', 'model_rev']
const lit = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`)
const rowOf = (set) => (r) => ({
  ...r,
  received_at: r.at,
  severity_scale: r.severityScale ?? r.severity_scale ?? null,
  part_number: r.partNumber ?? r.part_number ?? null,
  set_name: set,
  model_rev: result.modelRev,
})
const lines = [`DELETE FROM reference_records WHERE set_name = ${lit(SET_NAME)};`]
const insert = (rows, set) => {
  for (let i = 0; i < rows.length; i += 50) {
    const chunk = rows.slice(i, i + 50).map(rowOf(set)).map((r) => `(${COLS.map((c) => lit(r[c])).join(',')})`)
    lines.push(`INSERT OR REPLACE INTO reference_records (${COLS.join(',')}) VALUES\n${chunk.join(',\n')};`)
  }
}
insert(result.rows, SET_NAME)
insert(fresh.rows, `${SET_NAME}-fresh`)
writeFileSync(join(SQL_DIR, `${SET_NAME}.sql`), lines.join('\n') + '\n')

console.log(`maps in docs/failure-maps; ${count.distinctJobs} distinct jobs, ${count.totalBenchRuns} bench runs over ${count.nights} nights`)
