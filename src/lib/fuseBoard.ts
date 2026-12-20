/**
 * fuseBoard — the worldwide leaderboard, read from the family collector.
 *
 * The same code in every app (beside fuseSync and fuseShare). It asks the
 * collector's public board (GET /v1/board) for everyone's runs on this app's
 * parts and keeps the last answer on the device, so the Everyone view still
 * shows something offline and says how old it is.
 *
 * THE ORDER RULE, in one line: EVERYONE_ORDER. 'runs' lists the makes under
 * each part by how many runs they have had, never by who did best, so the
 * board does not rank one maker's product against another's. 'best' would
 * rank them. One line, the same in every app.
 */
export const EVERYONE_ORDER: 'runs' | 'best' = 'runs';

export type BoardRow = {
  part: string;
  manufacturer: string | null;
  partNumber: string | null;
  unit: string;
  runs: number;
  failed: number;
  best: number | null;
  typical: number | null;
};
export type Board = {
  app: string;
  metric: string;
  flag: string | null;
  at: number;
  runs: number;
  parts: BoardRow[];
};
export type BoardRead = { state: 'live' | 'cached' | 'none' | 'off'; board: Board | null };

const CACHE_PREFIX = 'fuse:board:v1:';
const FRESH_MS = 5 * 60 * 1000;

function readCache(storage: Storage | undefined, key: string): Board | null {
  try {
    const v = JSON.parse(storage?.getItem(key) || 'null');
    return v && Array.isArray(v.parts) ? (v as Board) : null;
  } catch {
    return null;
  }
}

/**
 * live: just read. cached: the last copy on this device (offline or the
 * collector down). none: never read and nothing on the device. off: this
 * build has no collector address.
 */
export async function fetchBoard({
  endpoint,
  app,
  metric,
  flag = null,
  by = null,
  storage = globalThis.localStorage,
  fetch: f = globalThis.fetch,
  now = Date.now(),
}: {
  endpoint: string;
  app: string;
  metric: 'ramp' | 'multiple';
  flag?: string | null;
  by?: string | null;
  storage?: Storage;
  fetch?: typeof fetch;
  now?: number;
}): Promise<BoardRead> {
  if (!endpoint) return { state: 'off', board: null };
  const key = `${CACHE_PREFIX}${app}:${metric}:${flag || ''}:${by || ''}`;
  const cached = readCache(storage, key);
  if (cached && now - (cached.at ?? 0) < FRESH_MS) return { state: 'live', board: cached };
  try {
    const q = new URLSearchParams({ app, metric, ...(flag ? { flag } : {}), ...(by ? { by } : {}) });
    const res = await f(`${endpoint.replace(/\/$/, '')}/v1/board?${q}`);
    if (!res.ok) throw new Error(String(res.status));
    const board = (await res.json()) as Board;
    if (!board || !Array.isArray(board.parts)) throw new Error('shape');
    try {
      storage?.setItem(key, JSON.stringify(board));
    } catch {
      /* quota: still show it */
    }
    return { state: 'live', board };
  } catch {
    return cached ? { state: 'cached', board: cached } : { state: 'none', board: null };
  }
}

/**
 * Group the board's rows by part, parts in the app's own catalogue order
 * (`partOrder(part)` gives its place, -1 for one this build does not know,
 * which go last), and order the makes under each part by EVERYONE_ORDER.
 */
export function groupBoard(
  parts: BoardRow[] = [],
  partOrder: (part: string) => number = () => -1,
  order: 'runs' | 'best' = EVERYONE_ORDER,
): { part: string; rows: BoardRow[] }[] {
  const place = (p: string) => {
    const i = partOrder(p);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const within =
    order === 'best'
      ? (a: BoardRow, b: BoardRow) => (b.best ?? -1) - (a.best ?? -1) || b.runs - a.runs
      : (a: BoardRow, b: BoardRow) =>
          b.runs - a.runs || String(a.manufacturer ?? '').localeCompare(String(b.manufacturer ?? ''));
  const groups = new Map<string, BoardRow[]>();
  for (const row of parts) {
    if (!row || typeof row.part !== 'string') continue;
    if (!groups.has(row.part)) groups.set(row.part, []);
    groups.get(row.part)!.push(row);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => place(a) - place(b) || a.localeCompare(b))
    .map(([part, rows]) => ({ part, rows: rows.sort(within) }));
}

/** '3 min ago', '2 h ago', 'Dec 18': how old the copy on screen is. */
export function boardAge(at: number, now = Date.now()): string {
  if (!Number.isFinite(at)) return '';
  const min = Math.max(0, Math.round((now - at) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
