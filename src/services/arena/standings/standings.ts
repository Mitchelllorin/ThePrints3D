/**
 * Arena standings — the family's champions board, one file in every app.
 *
 * Every night each app runs its arena on its own engine: every part to failure
 * under every set of conditions (the grid), and thousands of random battles
 * (two to five parts on one ramp, under random conditions). The results are
 * added up here, night over night, into one small JSON file the app ships with
 * and the Leaderboard reads.
 *
 * The app supplies only what is its own: the conditions, and for each one the
 * parts with where each one breaks. Everything else (the battles, the counting,
 * the boards) is the same in every app.
 *
 * A part's `at` is how far up the ramp it got before it failed, in the app's
 * own ramp units (a load multiple, a percentage). Higher is better. `null`
 * means it held to the top.
 */

export interface Contender {
  key: string
  label: string
  family?: string
  /** How far up the ramp it got before it failed; null = held to the top. */
  at: number | null
  cause?: string | null
}
export interface Condition {
  id: string
  name: string
}
export interface NightInput {
  conditions: Condition[]
  contenders: (conditionId: string) => Contender[]
  maxPicked?: number
  dealBattle?: (rng: () => number) => { conditionId: string; field: Contender[] }
}
export interface Placing {
  key: string
  label: string
  family: string
  cause: string | null
}
export interface Battle {
  conditionId: string
  placings: Placing[]
  winnerKey: string | null
  firstOutKey: string | null
}
export interface Night {
  grid: Array<Contender & { conditionId: string }>
  battles: Battle[]
}
export interface PartStanding {
  label: string
  family: string
  battles: number
  wins: number
  podiums: number
  firstOut: number
  placeSum: number
  failures: Record<string, number>
}
export interface GridStanding {
  label: string
  family: string
  runs: number
  held: number
  sumAt: number
  broke: number
  minAt: number | null
  maxAt: number | null
  causes: Record<string, number>
  byCondition: Record<string, number | null>
}
export interface StandingsData {
  version: number
  epoch: number
  generatedAt: string
  modelRev: string
  nights: number
  unit: string
  top?: number
  totals: { runs: number; battles: number; soloRuns: number }
  lastNight: { battles: number; soloRuns: number }
  conditionNames: Record<string, string>
  parts: Record<string, PartStanding>
  conditions: Record<string, { battles: number; wins: Record<string, number> }>
  grid: Record<string, GridStanding>
}
export interface MergeMeta {
  modelRev: string
  at: Date
  unit?: string
  top?: number
  conditionNames?: Record<string, string>
}
export interface Ranked<T> {
  key: string
  part: T
  value: number
}

export const STANDINGS_VERSION = 1;
/** Bump when the physics changes enough that old results no longer apply. */
export const STANDINGS_EPOCH = 1;
/** Battles a part must have been in before its win rate counts. */
export const MIN_BATTLES_FOR_RATE = 20;

/** Small, fast, seedable. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seed for a night: its date, so a night can be run again. */
export function seedFor(date: Date): number {
  return Number(date.toISOString().slice(0, 10).replace(/-/g, ''));
}

export function emptyStandings(modelRev = ''): StandingsData {
  return {
    version: STANDINGS_VERSION,
    epoch: STANDINGS_EPOCH,
    generatedAt: new Date(0).toISOString(),
    modelRev,
    nights: 0,
    unit: '',
    totals: { runs: 0, battles: 0, soloRuns: 0 },
    lastNight: { battles: 0, soloRuns: 0 },
    conditionNames: {},
    parts: {},
    conditions: {},
    grid: {},
  };
}

export function isStandingsData(v: unknown): v is StandingsData {
  const d = v as StandingsData | null
  return (
    !!d &&
    typeof d === 'object' &&
    d.version === STANDINGS_VERSION &&
    typeof d.generatedAt === 'string' &&
    !!d.totals &&
    typeof d.totals.runs === 'number' &&
    !!d.parts &&
    typeof d.parts === 'object' &&
    !!d.conditions &&
    typeof d.conditions === 'object'
  );
}

const better = (a: number | null, b: number | null): number => (a == null ? Infinity : a) - (b == null ? Infinity : b);

/**
 * Rank a field best first: a part that held beats any that failed, then the
 * one that got furthest up the ramp. Ties keep the key order, so a board is
 * stable.
 */
export function rankField<T extends { key: string; at: number | null }>(field: T[]): T[] {
  return [...field].sort((a, b) => better(b.at, a.at) || a.key.localeCompare(b.key));
}

function pickDistinct<T>(items: T[], n: number, rng: () => number): T[] {
  const pool = [...items];
  const out: T[] = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return out;
}

/**
 * One night.
 *
 * input.conditions   [{ id, name }]
 * input.contenders   (conditionId) => [{ key, label, family, at, cause }]
 * input.maxPicked    most parts in one battle (the strip allows 5)
 * input.dealBattle   optional (rng) => { conditionId, field }: a fresh job for
 *                    each battle, for an app whose jobs are a range rather than
 *                    a list. Without it a battle is dealt one of the conditions.
 *
 * A battle has a winner only when one part outlasts every other: parts that
 * tie for first (two that both held) draw, and none of them is given the win.
 * Likewise first out is only a part that failed strictly lowest.
 */
export function runNight(input: NightInput, { seed, battles }: { seed: number; battles: number }): Night {
  const rng = mulberry32(seed);
  const fields = new Map<string, Contender[]>();
  const fieldFor = (id: string): Contender[] => {
    if (!fields.has(id)) fields.set(id, input.contenders(id).filter((c) => c && c.key));
    return fields.get(id) ?? [];
  };

  // The grid: every part, every condition.
  const grid: Night['grid'] = [];
  for (const condition of input.conditions) {
    for (const c of fieldFor(condition.id)) grid.push({ ...c, conditionId: condition.id });
  }

  // The battles.
  const maxPicked = Math.max(2, input.maxPicked ?? 5);
  const results: Battle[] = [];
  for (let i = 0; i < battles; i += 1) {
    let conditionId: string;
    let field: Contender[];
    if (input.dealBattle) {
      const dealt = input.dealBattle(rng);
      conditionId = dealt.conditionId;
      field = dealt.field.filter((c) => c && c.key);
    } else {
      conditionId = input.conditions[Math.floor(rng() * input.conditions.length)].id;
      field = fieldFor(conditionId);
    }
    if (field.length < 2) continue;
    const size = 2 + Math.floor(rng() * (Math.min(maxPicked, field.length) - 1));
    // Parts that tie keep the random order they were dealt in, so no name is favoured.
    const ranked = pickDistinct(field, size, rng).sort((a, b) => better(b.at, a.at));
    const outright = ranked[0].at !== ranked[1].at;
    const broke = ranked.filter((c) => c.at != null);
    const last = broke[broke.length - 1];
    const lastAlone = !!last && !(broke.length > 1 && broke[broke.length - 2].at === last.at);
    results.push({
      conditionId,
      placings: ranked.map((c) => ({ key: c.key, label: c.label, family: c.family ?? '', cause: c.at != null ? c.cause ?? null : null })),
      winnerKey: outright ? ranked[0].key : null,
      firstOutKey: lastAlone && last.key !== ranked[0].key ? last.key : null,
    });
  }
  return { grid, battles: results };
}

/** Add one night to the running standings. A new epoch starts over. */
export function mergeNight(previous: unknown, night: Night, meta: MergeMeta): StandingsData {
  const base: StandingsData =
    isStandingsData(previous) && previous.epoch === STANDINGS_EPOCH
      ? (JSON.parse(JSON.stringify(previous)) as StandingsData)
      : emptyStandings(meta.modelRev);

  for (const battle of night.battles) {
    const condition = (base.conditions[battle.conditionId] ??= { battles: 0, wins: {} });
    condition.battles += 1;
    battle.placings.forEach((p, index) => {
      const part = (base.parts[p.key] ??= {
        label: p.label, family: p.family, battles: 0, wins: 0, podiums: 0, firstOut: 0, placeSum: 0, failures: {},
      });
      part.label = p.label;
      part.battles += 1;
      part.placeSum += index + 1;
      if (battle.winnerKey === p.key) {
        part.wins += 1;
        condition.wins[p.key] = (condition.wins[p.key] ?? 0) + 1;
      }
      if (index < 3) part.podiums += 1;
      if (p.cause) part.failures[p.cause] = (part.failures[p.cause] ?? 0) + 1;
    });
    if (battle.firstOutKey && base.parts[battle.firstOutKey]) base.parts[battle.firstOutKey].firstOut += 1;
  }

  // The grid is tonight's, whole: it describes the parts as the engine has them now.
  const grid: Record<string, GridStanding> = {};
  for (const r of night.grid) {
    const g: GridStanding = (grid[r.key] ??= { label: r.label, family: r.family ?? '', runs: 0, held: 0, sumAt: 0, broke: 0, minAt: null, maxAt: null, causes: {}, byCondition: {} });
    g.runs += 1;
    g.byCondition[r.conditionId] = r.at;
    if (r.at == null) {
      g.held += 1;
    } else {
      g.broke += 1;
      g.sumAt += r.at;
      g.minAt = g.minAt == null ? r.at : Math.min(g.minAt, r.at);
      g.maxAt = g.maxAt == null ? r.at : Math.max(g.maxAt, r.at);
      if (r.cause) g.causes[r.cause] = (g.causes[r.cause] ?? 0) + 1;
    }
  }
  base.grid = grid;

  base.version = STANDINGS_VERSION;
  base.epoch = STANDINGS_EPOCH;
  base.generatedAt = meta.at.toISOString();
  base.modelRev = meta.modelRev;
  base.unit = meta.unit ?? base.unit ?? '';
  // What a part that held counts as on the Toughest board: the end of the ramp.
  if (typeof meta.top === 'number' && Number.isFinite(meta.top)) base.top = meta.top;
  base.conditionNames = { ...(base.conditionNames ?? {}), ...(meta.conditionNames ?? {}) };
  base.nights += 1;
  base.totals.battles += night.battles.length;
  base.totals.soloRuns += night.grid.length;
  base.totals.runs = base.totals.battles + base.totals.soloRuns;
  base.lastNight = { battles: night.battles.length, soloRuns: night.grid.length };
  return base;
}

/** Everything the champions board shows, worked out from the standings. */
export function boards(data: StandingsData) {
  const parts = Object.entries(data.parts ?? {}).map(([key, part]) => ({ key, part }));
  const sortBy = <T extends { label: string }>(
    list: Array<{ key: string; part: T }>,
    value: (p: T) => number | null,
    n: number,
    lowest = false,
  ): Array<Ranked<T>> =>
    list
      .map((x) => ({ ...x, value: value(x.part) as number }))
      .filter((x) => Number.isFinite(x.value))
      .sort((a, b) => (lowest ? a.value - b.value : b.value - a.value) || a.part.label.localeCompare(b.part.label))
      .slice(0, n);
  const qualified = parts.filter(({ part }) => part.battles >= MIN_BATTLES_FOR_RATE);

  const grid = Object.entries(data.grid ?? {}).map(([key, part]) => ({ key, part }));
  // Toughest: held counts as reaching the top of the ramp; average over every condition.
  const top = typeof data.top === 'number' && Number.isFinite(data.top) ? data.top : Math.max(1, ...grid.map(({ part }) => part.maxAt ?? 0));
  const avgAt = (g: GridStanding): number => (g.sumAt + g.held * top) / Math.max(1, g.runs);

  const causes: Record<string, number> = {};
  for (const { part } of grid) for (const [name, n] of Object.entries(part.causes ?? {})) causes[name] = (causes[name] ?? 0) + n;
  const gridRuns = grid.reduce((n, { part }) => n + part.runs, 0);

  // Every condition the app named, in its order, then any battles were counted under.
  const conditionIds = [...new Set([...Object.keys(data.conditionNames ?? {}), ...Object.keys(data.conditions ?? {})])];
  const conditions = conditionIds.map((id) => {
    const c: { battles: number; wins: Record<string, number> } = data.conditions?.[id] ?? { battles: 0, wins: {} };
    const [key, wins] = Object.entries(c.wins).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? [null, 0];
    // On the grid under these conditions: the one part that got furthest (if
    // one did, alone) and the one that failed lowest.
    let best: { key: string; label: string; at: number } | null = null;
    let bestTied = false;
    let firstOut: { key: string; label: string; at: number } | null = null;
    for (const { key: k, part } of grid) {
      if (!(id in (part.byCondition ?? {}))) continue;
      const raw = part.byCondition[id] ?? null;
      const at = raw == null ? top : raw;
      if (!best || at > best.at) {
        best = { key: k, label: part.label, at };
        bestTied = false;
      } else if (at === best.at) bestTied = true;
      if (raw != null && (!firstOut || raw < firstOut.at)) firstOut = { key: k, label: part.label, at: raw };
    }
    return {
      id,
      name: data.conditionNames?.[id] ?? id,
      battles: c.battles,
      championKey: key,
      champion: key ? data.parts[key] : null,
      wins,
      best: best && !bestTied ? best : null,
      firstOut,
    };
  });

  return {
    winRate: sortBy(qualified, (p) => p.wins / p.battles, 5),
    mostWins: sortBy(parts, (p) => p.wins, 5),
    firstOut: sortBy(qualified, (p) => p.firstOut / p.battles, 3),
    toughest: sortBy(grid, avgAt, 5),
    weakest: sortBy(grid.filter(({ part }) => part.broke > 0), (g) => g.minAt, 3, true),
    mostHeld: sortBy(grid.filter(({ part }) => part.held > 0), (g) => g.held / g.runs, 3),
    conditions,
    causes: Object.entries(causes)
      .map(([name, count]) => ({ name, share: gridRuns ? count / gridRuns : 0 }))
      .sort((a, b) => b.share - a.share)
      .slice(0, 6),
  };
}

export function topCause(part: { failures?: Record<string, number>; causes?: Record<string, number> }): string | null {
  return Object.entries(part.failures ?? part.causes ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
