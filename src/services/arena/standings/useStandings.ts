import { useEffect, useState } from 'react';
import { isStandingsData, type StandingsData } from './standings';

const CACHE_KEY = 'arena.standings.v1';

const newer = (a: StandingsData | null, b: StandingsData): boolean => !a || b.generatedAt > a.generatedAt || (b.generatedAt === a.generatedAt && b.totals.runs > a.totals.runs);

function readCache(): StandingsData | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(CACHE_KEY) ?? 'null');
    return isStandingsData(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function load(url: string, timeoutMs: number): Promise<StandingsData | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-cache' });
    if (!res.ok) return null;
    const parsed: unknown = await res.json();
    return isStandingsData(parsed) ? parsed : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The newest arena standings available: the copy saved on this phone, the copy
 * the app shipped with, and (where the app has one) the published copy online.
 */
export default function useStandings(liveUrl: string | null = null): StandingsData | null {
  const [data, setData] = useState<StandingsData | null>(readCache);
  useEffect(() => {
    let alive = true;
    const offer = (next: StandingsData | null, save: boolean) => {
      if (!alive || !next) return;
      setData((cur) => {
        if (!newer(cur, next)) return cur;
        if (save) {
          try {
            window.localStorage.setItem(CACHE_KEY, JSON.stringify(next));
          } catch {
            /* storage full or private: fetched again next time */
          }
        }
        return next;
      });
    };
    const base = import.meta.env?.BASE_URL ?? '/';
    load(`${base}arena-standings.json`, 4000).then((d) => offer(d, true));
    if (liveUrl) load(liveUrl, 8000).then((d) => offer(d, true));
    return () => {
      alive = false;
    };
  }, [liveUrl]);
  return data;
}
