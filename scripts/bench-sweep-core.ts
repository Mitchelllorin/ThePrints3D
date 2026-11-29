/**
 * THE BENCH BOT — every branded member on the bench, run to failure across a
 * grid of jobs, in the app's own model. No browser, no WebGL: it calls the same
 * stress engine the Arena does (src/services/arena), so a number here is the
 * number the Ramp would print for that member on that job.
 *
 * One RUN = one member on one job (span, tributary width, live and dead load),
 * ramped from 0 to RAMP_MAX in the Ramp's own steps. It ends where bending or
 * shear reaches the maker's factored resistance, or it holds to RAMP_MAX.
 * L/360 is recorded on the way and is never a failure.
 *
 * These are bench runs: the model's predictions for the maker's numbers. They
 * are never users and never user runs. Their records go to the collector's
 * reference_records table (set_name theprints3d-bench), never to records.
 *
 * Driven by scripts/bench-sweep.mjs; tested by bench-sweep-core.test.ts.
 */
import { rateableSpecimens, type ArenaSpecimen } from '../src/services/arena/specimen'
import { envelopeOf, verdictAt, capacityOf, RAMP_MAX, RAMP_STEP, type BenchSetup } from '../src/services/arena/stress'
import { breakFor } from '../src/services/arena/bench'
import { benchRecordInput } from '../src/services/arena/history'
import { makeRecord } from '../src/lib/fuseRecord'

export const SET_NAME = 'theprints3d-bench'

/**
 * THE JOBS. Spans a beam or header is actually asked to carry, the tributary
 * widths a floor hands it, and live loads from a house floor to an assembly
 * floor. Dead load: a light floor and a floor with a topping on it.
 */
export const GRID = {
  spanFt: Array.from({ length: 27 }, (_, i) => 6 + i),           // 6 … 32 ft, every foot
  spacingFt: [16 / 12, 2, 4, 6, 8],                               // tributary width, ft
  liveLoadPsf: [40, 50, 60, 100],
  deadLoadPsf: [15, 20],
} as const

/**
 * The maker's own printed factored resistance, where the guide prints one for
 * this exact size, so the bench can be held against it. Only what was read off
 * the maker's page goes here — a member with no entry says so in its map; no
 * comparison is invented.
 */
export const PUBLISHED: Record<string, { mrFtLb: number; vrLb: number; source: string }> = {
  'weyerhaeuser-parallam-2_2e-3_1_2x19': {
    mrFtLb: 80445,
    vrLb: 21545,
    source: 'Weyerhaeuser TJ-9505 (Canada), page 4, factored resistance, 3-1/2 × 19 Parallam PSL 2.2E',
  },
}

export interface SweepRun {
  spanFt: number
  spacingFt: number
  liveLoadPsf: number
  deadLoadPsf: number
  /** Ramp multiple where bending or shear reached factored resistance; null = held. */
  failedAt: number | null
  check: 'bending' | 'shear' | null
  mode: string | null
  /** Ramp multiple where it first sagged past L/360 (serviceability, not a failure). */
  exceedsL360At: number | null
  /** At 1.0× (the job as entered): does it carry it, and does it sag past L/360? */
  carriesJob: boolean
  sagsAtJob: boolean
}

export interface PartMap {
  part: string
  label: string
  manufacturer: string
  product: string
  designation: string
  basis: string
  basisNote: string
  source: { label: string; url: string }
  /** Factored resistance on the section, from the maker's figures and CSA O86 factors. */
  capacity: { mrFtLb: number; vrLb: number; factorLine: string }
  /** Sim vs the maker's printed factored resistance, or null where none was entered. */
  published: null | {
    source: string
    mrFtLb: number
    vrLb: number
    mrDiffPct: number
    vrDiffPct: number
  }
  runs: SweepRun[]
}

export interface SweepResult {
  generatedAt: string
  modelRev: string
  rampMax: number
  rampStep: number
  maps: PartMap[]
  /** One spine record per run, already in the collector's row shape. */
  rows: Array<Record<string, unknown>>
  runCount: number
  failedCount: number
  heldCount: number
}

const pct = (sim: number, maker: number) => Math.round(((sim - maker) / maker) * 10000) / 100

function factorLine(s: ArenaSpecimen, setup: BenchSetup): string {
  const f = capacityOf(s, setup).factors
  const n = (x: number) => (Number.isInteger(x) ? String(x) : String(x))
  return `φ ${n(f.phi)} · KD ${n(f.kd)} · KH ${n(f.kh)} · KS ${n(f.ks)} · KT ${n(f.kt)} · KL ${n(f.kl)} · depth ×${f.depth.toFixed(4)}`
}

function jobKey(s: ArenaSpecimen, j: BenchSetup): string {
  return `bench:${s.id}:${Math.round(j.spanFt * 12)}in:${Math.round(j.spacingFt * 12)}in:${j.liveLoadPsf}L:${j.deadLoadPsf}D`
}

/** Run one member on one job, the way the Ramp does. */
export function runJob(s: ArenaSpecimen, setup: BenchSetup, at: number) {
  const env = envelopeOf(s, setup)
  const atJob = verdictAt(s, setup, 1)
  let run: SweepRun = {
    spanFt: setup.spanFt,
    spacingFt: setup.spacingFt,
    liveLoadPsf: setup.liveLoadPsf,
    deadLoadPsf: setup.deadLoadPsf,
    failedAt: env.failedAt != null ? Math.round(env.failedAt * 100) / 100 : null,
    check: null,
    mode: null,
    exceedsL360At: env.exceedsL360At != null ? Math.round(env.exceedsL360At * 100) / 100 : null,
    carriesJob: !atJob.strengthFailed,
    sagsAtJob: atJob.exceedsL360,
  }
  const id = jobKey(s, setup)
  let record
  if (env.failedAt != null) {
    const b = breakFor(verdictAt(s, setup, env.failedAt), at)
    if (b) {
      run = { ...run, check: b.check, mode: b.mode }
      record = makeRecord({ ...benchRecordInput(b, { spanFt: setup.spanFt }), id, runId: id, source: 'bench' })
    }
  }
  if (!record) {
    const v = verdictAt(s, setup, RAMP_MAX)
    record = makeRecord({
      app: 'theprints3d',
      domain: 'structural',
      subject: s.label,
      family: v.strengthGoverning ?? v.governing,
      level: v.phase === 'nominal' ? 'safe' : v.phase === 'stressed' ? 'stressed' : 'critical',
      severity: v.severity,
      metrics: [
        { key: 'multiple', rated: null, actual: RAMP_MAX, unit: '×' },
        { key: 'span', rated: null, actual: setup.spanFt, unit: 'ft' },
        { key: 'load', rated: null, actual: v.demand.loadPlf, unit: 'plf' },
      ],
      basis: 'simulated',
      note: `held to ${RAMP_MAX}× in strength`,
      id,
      runId: id,
      manufacturer: s.manufacturer,
      partNumber: s.designation,
      at,
      source: 'bench',
    })
  }
  return { run, record }
}

export function runSweep(opts: { modelRev: string; at?: number; grid?: typeof GRID }): SweepResult {
  const at = opts.at ?? Date.now()
  const grid = opts.grid ?? GRID
  const maps: PartMap[] = []
  const rows: Array<Record<string, unknown>> = []
  let failedCount = 0
  let heldCount = 0

  for (const s of rateableSpecimens()) {
    const runs: SweepRun[] = []
    for (const spanFt of grid.spanFt)
      for (const spacingFt of grid.spacingFt)
        for (const liveLoadPsf of grid.liveLoadPsf)
          for (const deadLoadPsf of grid.deadLoadPsf) {
            const { run, record } = runJob(s, { spanFt, spacingFt, liveLoadPsf, deadLoadPsf }, at)
            runs.push(run)
            rows.push({ ...record, metrics: JSON.stringify(record.metrics) })
            if (run.failedAt != null) failedCount++
            else heldCount++
          }

    // Resistance does not depend on the job except through the section; read it
    // once on the first job.
    const first = { spanFt: grid.spanFt[0], spacingFt: grid.spacingFt[0], liveLoadPsf: grid.liveLoadPsf[0], deadLoadPsf: grid.deadLoadPsf[0] }
    const cap = capacityOf(s, first)
    const mrFtLb = cap.momentLbIn / 12
    const vrLb = cap.shearLb
    const pub = PUBLISHED[s.id]
    maps.push({
      part: s.id,
      label: s.label,
      manufacturer: s.manufacturer,
      product: s.product,
      designation: s.designation,
      basis: s.basis,
      basisNote: s.basisNote,
      source: s.source,
      capacity: { mrFtLb: Math.round(mrFtLb), vrLb: Math.round(vrLb), factorLine: factorLine(s, first) },
      published: pub
        ? { source: pub.source, mrFtLb: pub.mrFtLb, vrLb: pub.vrLb, mrDiffPct: pct(mrFtLb, pub.mrFtLb), vrDiffPct: pct(vrLb, pub.vrLb) }
        : null,
      runs,
    })
  }

  return {
    generatedAt: new Date(at).toISOString(),
    modelRev: opts.modelRev,
    rampMax: RAMP_MAX,
    rampStep: RAMP_STEP,
    maps,
    rows,
    runCount: failedCount + heldCount,
    failedCount,
    heldCount,
  }
}

/* ── The short read-out per part ─────────────────────────────────────────── */

const ft = (n: number) => (Number.isInteger(n) ? `${n}` : n.toFixed(2))

/** Where it holds and where it breaks, on the ordinary floor and in general. */
export function partMarkdown(m: PartMap, r: Pick<SweepResult, 'generatedAt' | 'modelRev' | 'rampMax'>): string {
  const L: string[] = []
  L.push(m.designation && !m.label.includes(m.designation) ? `# ${m.label} — ${m.designation}` : `# ${m.label}`)
  L.push('')
  L.push(`Bench runs in the app's model, on the maker's own figures (${m.basisNote}). Not users, not user runs.`)
  L.push(`Generated ${r.generatedAt.slice(0, 10)} from commit \`${r.modelRev}\`. Source: [${m.source.label}](${m.source.url}).`)
  L.push('')
  L.push('## Sim vs the maker')
  L.push('')
  L.push(`Factored resistance on the section: Mr ${m.capacity.mrFtLb.toLocaleString('en-CA')} ft-lb, Vr ${m.capacity.vrLb.toLocaleString('en-CA')} lb (${m.capacity.factorLine}).`)
  L.push('')
  if (m.published) {
    L.push(`${m.published.source}: Mr ${m.published.mrFtLb.toLocaleString('en-CA')} ft-lb, Vr ${m.published.vrLb.toLocaleString('en-CA')} lb.`)
    L.push(`Difference: Mr ${m.published.mrDiffPct >= 0 ? '+' : ''}${m.published.mrDiffPct}%, Vr ${m.published.vrDiffPct >= 0 ? '+' : ''}${m.published.vrDiffPct}%.`)
  } else {
    L.push("No printed factored resistance entered for this size, so there is nothing to hold the bench against yet. None is invented.")
  }
  L.push('')
  const floor = m.runs.filter((x) => x.spacingFt === 4 && x.liveLoadPsf === 40 && x.deadLoadPsf === 15)
  L.push('## The ordinary floor: 4 ft tributary, 40 psf live, 15 psf dead')
  L.push('')
  L.push('| Span | Carries the job | Over L/360 from | Factored resistance at | Limit |')
  L.push('| ---: | :---: | ---: | ---: | --- |')
  for (const x of floor) {
    L.push(`| ${ft(x.spanFt)} ft | ${x.carriesJob ? 'yes' : '**no**'} | ${x.exceedsL360At != null ? `${x.exceedsL360At.toFixed(2)}×` : '—'} | ${x.failedAt != null ? `${x.failedAt.toFixed(2)}×` : `holds to ${r.rampMax}×`} | ${x.mode ?? '—'} |`)
  }
  L.push('')
  const all = m.runs
  const broke = all.filter((x) => x.failedAt != null)
  const carriesAll = all.filter((x) => x.carriesJob)
  const longest = (rows: SweepRun[]) => (rows.length ? Math.max(...rows.map((x) => x.spanFt)) : null)
  L.push('## Across every job')
  L.push('')
  L.push(`- ${all.length} runs: ${broke.length} reached factored resistance by ${r.rampMax}×, ${all.length - broke.length} held.`)
  L.push(`- Shear governed ${broke.filter((x) => x.check === 'shear').length}, bending ${broke.filter((x) => x.check === 'bending').length}.`)
  L.push(`- Carries the job as entered (1.0×) in ${carriesAll.length} of ${all.length}.`)
  const sag = all.filter((x) => x.sagsAtJob)
  L.push(`- Sags past L/360 at the job as entered in ${sag.length} of ${all.length}.`)
  const heavy = all.filter((x) => x.spacingFt === 8 && x.liveLoadPsf === 100 && x.deadLoadPsf === 20 && x.carriesJob)
  L.push(`- Longest span that carries the heaviest job (8 ft, 100 psf live, 20 psf dead): ${longest(heavy) != null ? `${longest(heavy)} ft` : 'none on this grid'}.`)
  L.push('')
  return L.join('\n')
}

/* ── Fresh jobs: new ground every night ──────────────────────────────────── */

/**
 * The grid gives the same answers every night: the model is deterministic, so
 * the 24 ft PSL breaks at 3.55× every time it is asked. To add something each
 * night, the bot also runs jobs it has not tried, drawn from the whole range a
 * member can be asked to carry, to the inch and the pound:
 *
 *   span 4–40 ft (1" steps) · tributary 1–12 ft (1" steps)
 *   live 30–150 psf · dead 10–35 psf
 *
 * About 180 million combinations per member, so nights do not repeat. Seeded
 * from the date, so a night can be rerun and gives the same set.
 */
export const FRESH_RANGE = { spanIn: [48, 480], tributaryIn: [12, 144], livePsf: [30, 150], deadPsf: [10, 35] } as const

function seedOf(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}
function rng(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = (r: () => number, [lo, hi]: readonly [number, number]) => lo + Math.floor(r() * (hi - lo + 1))

/** The night's new jobs, the same list for the same seed. */
export function freshJobs(seed: string, n: number): BenchSetup[] {
  const r = rng(seedOf(seed))
  const jobs: BenchSetup[] = []
  for (let i = 0; i < n; i++) {
    jobs.push({
      spanFt: pick(r, FRESH_RANGE.spanIn) / 12,
      spacingFt: pick(r, FRESH_RANGE.tributaryIn) / 12,
      liveLoadPsf: pick(r, FRESH_RANGE.livePsf),
      deadLoadPsf: pick(r, FRESH_RANGE.deadPsf),
    })
  }
  return jobs
}

/** One fresh run, compact: [span in, tributary in, live psf, dead psf, failedAt|null, check, L/360 at|null]. */
export type FreshRow = [number, number, number, number, number | null, 'bending' | 'shear' | null, number | null]

export interface FreshResult {
  seed: string
  modelRev: string
  perPart: number
  parts: Record<string, FreshRow[]>
  rows: Array<Record<string, unknown>>
  runCount: number
  failedCount: number
}

export function runFresh(opts: { modelRev: string; seed: string; perPart: number; at?: number }): FreshResult {
  const at = opts.at ?? Date.now()
  const parts: Record<string, FreshRow[]> = {}
  const rows: Array<Record<string, unknown>> = []
  let failedCount = 0
  for (const s of rateableSpecimens()) {
    // Each member gets its own draw, so two members are not run on one list.
    const list: FreshRow[] = []
    for (const job of freshJobs(`${opts.seed}:${s.id}`, opts.perPart)) {
      const { run, record } = runJob(s, job, at)
      list.push([Math.round(job.spanFt * 12), Math.round(job.spacingFt * 12), job.liveLoadPsf, job.deadLoadPsf, run.failedAt, run.check, run.exceedsL360At])
      rows.push({ ...record, metrics: JSON.stringify(record.metrics) })
      if (run.failedAt != null) failedCount++
    }
    parts[s.id] = list
  }
  return { seed: opts.seed, modelRev: opts.modelRev, perPart: opts.perPart, parts, rows, runCount: rows.length, failedCount }
}
