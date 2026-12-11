/**
 * The champions board — the same in every app in the family.
 *
 * Who wins most, who is toughest, who goes first, who wins under each set of
 * conditions and how parts fail, from the arena standings (standings.js). The
 * app hands in the standings and how to write a point on its ramp ("2.35×",
 * "74%"). Plain text: whatever panel or sheet it sits in is the container.
 */
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { boards, MIN_BATTLES_FOR_RATE, topCause, type Ranked, type StandingsData } from './standings';
import './arena-champions.css';

const MEDALS = ['🥇', '🥈', '🥉', '4.', '5.'];
const pct = (v: number) => `${Math.round(v * 100)}%`;
const n = (v: number | null | undefined) => Number(v ?? 0).toLocaleString('en-US');

function fmtDate(iso: string) {
  try {
    return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(new Date(iso));
  } catch {
    return String(iso).slice(0, 10);
  }
}

type Part = { label: string; failures?: Record<string, number>; causes?: Record<string, number>; wins?: number; battles?: number };

function Board<T extends Part>({ title, measure, rows, value, detail, worst = false }: {
  title: string;
  measure?: string;
  rows: Array<Ranked<T>>;
  value: (r: Ranked<T>) => ReactNode;
  detail?: (r: Ranked<T>) => ReactNode;
  worst?: boolean;
}) {
  if (!rows?.length) return null;
  const [first, ...rest] = rows;
  return (
    <section className="ac-block">
      <h3 className="ac-title">{title}</h3>
      {measure ? <p className="ac-measure">{measure}</p> : null}
      {worst ? null : (
        <p className="ac-winner">
          <span aria-hidden>🥇</span>
          <span className="ac-name">{first.part.label}</span>
          <b className="ac-value">{value(first)}</b>
        </p>
      )}
      {worst ? null : detail ? <p className="ac-line">{detail(first)}</p> : null}
      <ol className={`ac-rest${worst ? ' ac-rest--worst' : ''}`}>
        {(worst ? rows : rest).map((r, i) => (
          <li key={r.key}>
            {worst ? null : <span aria-hidden>{MEDALS[i + 1]} </span>}
            {r.part.label} <b>{value(r)}</b>
            {detail && (worst || i >= 0) ? <em> {detail(r)}</em> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

export interface YourBench {
  runs: number;
  lines: Array<{ label: string; items: Array<[string, number]> }>;
}

export default function ArenaChampions({ data, formatAt = (at: number) => String(at), yourBench = null, noun = 'parts' }: {
  data: StandingsData | null;
  formatAt?: (at: number) => string;
  yourBench?: YourBench | null;
  /** What the app calls the things on its ramp: parts, members. */
  noun?: string;
}) {
  const b = useMemo(() => (data ? boards(data) : null), [data]);
  if (!data || !b) return <p className="ac-measure">The standings load with the next update.</p>;
  const partCount = Math.max(Object.keys(data.grid ?? {}).length, Object.keys(data.parts ?? {}).length);

  return (
    <div className="ac">
      <p className="ac-note">
        {n(data.totals.runs)} arena runs · {partCount} {noun} · updated {fmtDate(data.generatedAt)}
      </p>

      <Board
        title="🏆 Arena champion"
        measure={`outright wins as a share of the battles it was in (at least ${MIN_BATTLES_FOR_RATE} battles; a tie for first is a draw)`}
        rows={b.winRate}
        value={(r) => pct(r.value)}
        detail={(r) => `${n(r.part.wins)} wins in ${n(r.part.battles)} battles`}
      />
      <Board title="Most battle wins" measure="outlasted every other part in the battle, counted" rows={b.mostWins} value={(r) => `${n(r.value)} wins`} />
      <Board
        title="Toughest"
        measure="furthest up the ramp before it failed, averaged over every condition"
        rows={b.toughest}
        value={(r) => formatAt(r.value)}
      />
      <Board
        title="Held to the top"
        measure="came through the whole ramp, as a share of its runs"
        rows={b.mostHeld}
        value={(r) => pct(r.value)}
      />
      <Board
        title="Weakest"
        measure="fails lowest on the ramp, in its worst conditions"
        rows={b.weakest}
        value={(r) => formatAt(r.value)}
        detail={(r) => topCause(r.part) ?? ''}
        worst
      />
      <Board
        title="First out"
        measure="most often the first part in its battle to fail"
        rows={b.firstOut}
        value={(r) => pct(r.value)}
        detail={(r) => `of ${n(r.part.battles)} battles`}
        worst
      />

      {b.conditions.length ? (
        <section className="ac-block">
          <h3 className="ac-title">By conditions</h3>
          <ul className="ac-list">
            {b.conditions.map((c) => (
              <li key={c.id}>
                <span className="ac-row-head">{c.name}</span>
                {c.champion ? (
                  <span>
                    Champion <b>{c.champion.label}</b> {n(c.wins)} wins in {n(c.battles)} battles
                  </span>
                ) : c.best ? (
                  <span>
                    Toughest <b>{c.best.label}</b> {formatAt(c.best.at)}
                  </span>
                ) : null}
                {c.firstOut ? (
                  <span>
                    First out <b>{c.firstOut.label}</b> {formatAt(c.firstOut.at)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {b.causes.length ? (
        <section className="ac-block">
          <h3 className="ac-title">How parts fail</h3>
          <ul className="ac-causes">
            {b.causes.map((c) => (
              <li key={c.name}>
                <span>{c.name}</span>
                <b>{pct(c.share)}</b>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {yourBench ? (
        <section className="ac-block">
          <h3 className="ac-title">Your bench</h3>
          {yourBench.runs === 0 ? (
            <p className="ac-measure">Run a part and your results show up here.</p>
          ) : (
            <>
              <p className="ac-measure">{n(yourBench.runs)} runs on this phone</p>
              {yourBench.lines.filter((l) => l.items.length).map((l) => (
                <p key={l.label} className="ac-line">
                  {l.label}:{' '}
                  {l.items.map(([name, count], i) => (
                    <span key={name}>
                      {i > 0 ? ', ' : ''}
                      <b>{name}</b> {count}
                    </span>
                  ))}
                </p>
              ))}
            </>
          )}
        </section>
      ) : null}
    </div>
  );
}
