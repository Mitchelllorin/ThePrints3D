/**
 * RampStrip — the family Arena strip. ONE FILE, copied byte-for-byte into every
 * app (canonical copy: C:\Dev\_tools\ramp-strip). Do not edit it inside an app;
 * change the canonical copy and run _tools/ramp-strip/sync.mjs.
 *
 *   [ Solo ][ Battle ]   [ part ▾ ]   [ Slow ][ Fast ]
 *   ●━━━━━━━━━━━━━━━━━━━━━━━━│limit━━━━━│breaks━━━━━━   ← fill coloured by level
 *   [ − ]  1.25× · 31 V  [ + ]   [ Run | Pause | Resume ]  [ ↺ ]
 *
 * Behaviour every app shares:
 *  - Run starts climbing at once, from wherever the slider is.
 *  - The slider and − / + move the load any time; a climb carries on from there.
 *  - − / + held down repeat.
 *  - Pause parks the load where it is and lets the heat build; Resume climbs on.
 *  - The fill and the readout turn colour with the part's F.U.S.E. level.
 *  - Two ticks on the track: where the part reaches its rating, and where it breaks.
 *  - At the break the phone buzzes and the readout says where it broke.
 *  - The part is picked from the family PartPicker (PartPicker.tsx): one search
 *    box, the whole catalogue grouped by type, branded parts first. Random sits
 *    beside it (Mitchell, 28 Nov 2026) and only picks parts that can fail.
 *  - Battle picks 2 to 5 parts in the same picker; Random fills the line-up.
 *    Every part gets its break tick; the first to break ends the run.
 *
 * Presentational only: every app keeps its own engine and passes plain values in.
 * Positions are 0..1 along the track; the app maps them to its own units.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import "./ramp-strip.css";
import { PartPicker, PickerRow, canFail, type PickPart } from "./PartPicker";

export type RampLevel = "safe" | "stressed" | "warning" | "critical" | "failed";
export type RampState = "idle" | "running" | "paused" | "failed" | "done";
export type RampRate = "slow" | "fast";
export type RampTick = { at: number; kind: "limit" | "break"; label: string };
export type RampOption = { id: string; label: string; disabled?: boolean } & Partial<Omit<PickPart, "id" | "label" | "disabled">>;

/**
 * One of the four chips (Mitchell, 29 Nov): Environment, Driving, Build,
 * Condition. The chip shows its setting; tapping it opens its short list above
 * the strip. Untouched, every chip is at its default and Run is still one tap.
 */
export type RampChip = {
  id: string;
  label: string;
  value: string;
  defaultId: string;
  options: { id: string; label: string }[];
};

export type RampStripProps = {
  modes: RampOption[];
  mode: string;
  onMode: (id: string) => void;
  /** The part being broken. Omit to hide the picker. */
  parts?: RampOption[];
  part?: string;
  onPart?: (id: string) => void;
  /** What the picker row reads, when the part id alone does not say it ("SBC 350 · Pistons"). */
  partLabel?: string;
  /** Rows the picker ticks, when more than `part` is on the bench (a motor and its make). */
  selected?: string[];
  /** Battle: the line-up. Given, the picker becomes a multi-pick of 2..maxPicked. */
  picked?: string[];
  onPicked?: (ids: string[]) => void;
  maxPicked?: number;
  /** Random, beside the picker. randomPart / randomSet below do the picking. */
  onShuffle?: () => void;
  rate: RampRate;
  onRate: (rate: RampRate) => void;
  /** Load position along the track, 0..1. */
  value: number;
  onValue: (value: number) => void;
  /** One tap of − / +, as a fraction of the track. */
  step?: number;
  /** The number the incrementer moves, already formatted ("1.25× · 31 V"). */
  readout: string;
  level: RampLevel;
  ticks?: RampTick[];
  state: RampState;
  onRun: () => void;
  onPause: () => void;
  onResume: () => void;
  onReset: () => void;
  /** After a break: "Broke at 2.35×". Shown in place of the readout. */
  result?: string | null;
  /** Optional way to the app's own dashboard; a ⋯ at the end of the top row. */
  /** The four chips, in strip order (Environment, Driving, Build, Condition). */
  chips?: RampChip[];
  onChip?: (axis: string, id: string) => void;
  onMore?: () => void;
  /** Reports the strip's measured height so the scene can sit clear of it. */
  onHeight?: (px: number) => void;
  className?: string;
  /** Extra attributes for the root, e.g. { "data-occlude": "bottom" } for a camera that frames around it. */
  attrs?: Record<string, string>;
};

/** Most parts in one Battle. */
export const RAMP_BATTLE_MAX = 5;

/** Parts Random may choose: not disabled, and with a real limit to fail against. */
const usable = (parts: RampOption[]) => parts.filter((p) => !p.disabled && !p.holds);
const asPick = (p: RampOption): PickPart => ({ ...p, group: p.group ?? "Parts" });

/** A different part at random (the same one only if there is no other). */
export function randomPart(parts: RampOption[], current?: string): string | undefined {
  const pool = usable(parts);
  const others = pool.filter((p) => p.id !== current);
  const from = others.length ? others : pool;
  return from[Math.floor(Math.random() * from.length)]?.id;
}

/** A random line-up of n different parts, never the same line-up as `last`. */
export function randomSet(parts: RampOption[], n: number, last: string[] = []): string[] {
  const ids = usable(parts).map((p) => p.id);
  const size = Math.max(1, Math.min(n, ids.length));
  const same = (a: string[]) => a.length === last.length && a.every((id) => last.includes(id));
  let pick: string[] = [];
  for (let tries = 0; tries < 8; tries++) {
    const pool = [...ids];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    pick = pool.slice(0, size);
    if (!same(pick) || ids.length <= size) break;
  }
  return pick;
}

/** A Battle's starting line-up: the current part and the next ones along. */
export function defaultSet(parts: RampOption[], current?: string, n = 3): string[] {
  const pool = usable(parts).map((p) => p.id);
  const at = Math.max(0, pool.indexOf(current ?? ""));
  return [...pool.slice(at), ...pool.slice(0, at)].slice(0, n);
}

/** One part in a Battle: where on the track (0..1) it breaks, or null if it holds. */
export type RampContender = { id: string; label: string; breaksAt: number | null };

/** The first word of a part's name, for a tick that has to share the track. */
export const shortLabel = (label: string) => label.split(/[\s·,(]+/).filter(Boolean)[0] ?? label;

/** Battle: one break tick per part, in its short name. */
export function battleTicks(contenders: RampContender[]): RampTick[] {
  return contenders
    .filter((c) => c.breaksAt != null && c.breaksAt > 0 && c.breaksAt <= 1)
    .map((c) => ({ at: c.breaksAt as number, kind: "break" as const, label: shortLabel(c.label) }));
}

/** Battle: who goes first, and the order the rest follow in. Parts that hold come last. */
export function breakOrder(contenders: RampContender[]): RampContender[] {
  return [...contenders].sort((a, b) => (a.breaksAt ?? Infinity) - (b.breaksAt ?? Infinity));
}

/** Where a tick's label leans: inward near either end, centred elsewhere. */
const leanOf = (at: number) => (at > 0.85 ? "end" : at < 0.15 ? "start" : "mid");

/**
 * Which tick labels to print: breaks first, then limits, skipping any that
 * would print over one already placed. Five parts' ticks can sit close.
 * Widths are estimated as a share of a phone-width track (9px capitals).
 */
function labelled(ticks: RampTick[]): Set<number> {
  const keep = new Set<number>();
  const placed: [number, number][] = [];
  const span = (t: RampTick): [number, number] => {
    const w = t.label.length * 0.022 + 0.01;
    const lean = leanOf(t.at);
    return lean === "end" ? [t.at - w, t.at] : lean === "start" ? [t.at, t.at + w] : [t.at - w / 2, t.at + w / 2];
  };
  for (const kind of ["break", "limit"] as const) {
    ticks
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => t.kind === kind)
      .sort((a, b) => a.t.at - b.t.at)
      .forEach(({ t, i }) => {
        const [a, b] = span(t);
        if (placed.every(([c, d]) => b + 0.015 < c || a > d + 0.015)) {
          keep.add(i);
          placed.push([a, b]);
        }
      });
  }
  return keep;
}

const HOLD_MS = 380;
const REPEAT_MS = 90;
const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

function Nudge({ dir, onStep, disabled }: { dir: 1 | -1; onStep: (dir: 1 | -1) => void; disabled: boolean }) {
  const wait = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rep = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => {
    if (wait.current) clearTimeout(wait.current);
    if (rep.current) clearInterval(rep.current);
    wait.current = null;
    rep.current = null;
  };
  useEffect(() => stop, []);
  useEffect(() => {
    if (disabled) stop();
  }, [disabled]);
  return (
    <button
      type="button"
      className="rs-nudge"
      disabled={disabled}
      onPointerDown={(e) => {
        if (disabled) return;
        e.preventDefault();
        stop();
        onStep(dir);
        wait.current = setTimeout(() => {
          rep.current = setInterval(() => onStep(dir), REPEAT_MS);
        }, HOLD_MS);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      // Keyboard: Enter / Space arrive as a click with no pointer behind them.
      onClick={(e) => e.detail === 0 && !disabled && onStep(dir)}
      aria-label={dir > 0 ? "Load up" : "Load down"}
    >
      {dir > 0 ? "+" : "−"}
    </button>
  );
}

/**
 * The chips row. Each chip is the plain name of its setting; one at a default
 * reads dim, one that has been changed is outlined and marked with a bar under
 * it — a change of shape as well as colour. Its list opens above the strip, on
 * the bottom edge, and goes on a pick, Escape or a tap anywhere else.
 */
function ChipRow({ chips, onChip, disabled }: { chips: RampChip[]; onChip: (axis: string, id: string) => void; disabled: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (disabled) setOpen(null);
  }, [disabled]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e: PointerEvent) => {
      if (rowRef.current && !rowRef.current.contains(e.target as Node)) setOpen(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  const axis = chips.find((c) => c.id === open) ?? null;
  return (
    <div className="rs-chips" ref={rowRef} role="group" aria-label="Run conditions">
      {chips.map((c) => {
        const opt = c.options.find((o) => o.id === c.value) ?? c.options[0];
        const set = c.value !== c.defaultId;
        return (
          <button
            key={c.id}
            type="button"
            className={`rs-cond${set ? " is-set" : ""}${open === c.id ? " is-open" : ""}`}
            aria-haspopup="listbox"
            aria-expanded={open === c.id}
            aria-label={`${c.label}: ${opt?.label ?? c.value}`}
            title={c.label}
            disabled={disabled}
            onClick={() => setOpen((o) => (o === c.id ? null : c.id))}
          >
            <span>{opt?.label ?? c.value}</span>
          </button>
        );
      })}
      {axis ? (
        <div className="rs-pick rs-cond-list" role="listbox" aria-label={axis.label}>
          <div className="rs-pick-head">
            <span>{axis.label}</span>
          </div>
          {axis.options.map((o) => (
            <button
              key={o.id}
              type="button"
              role="option"
              aria-selected={o.id === axis.value}
              className={`rs-pick-item${o.id === axis.value ? " is-on" : ""}`}
              onClick={() => {
                onChip(axis.id, o.id);
                setOpen(null);
              }}
            >
              <i aria-hidden>{o.id === axis.value ? "✓" : ""}</i>
              {o.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function RampStrip(props: RampStripProps) {
  const {
    modes, mode, onMode, parts, part, onPart, partLabel, selected, picked, onPicked, maxPicked = RAMP_BATTLE_MAX,
    onShuffle, rate, onRate, value, onValue,
    step = 0.02, readout, level, ticks = [], state, onRun, onPause, onResume,
    onReset, result, onMore, onHeight, className, attrs, chips, onChip,
  } = props;
  const rootRef = useRef<HTMLElement | null>(null);
  const [picking, setPicking] = useState(false);
  // Read fresh on every repeat: a held button steps faster than the strip repaints.
  const valueRef = useRef(value);
  useLayoutEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || !onHeight) return;
    const report = () => onHeight(el.offsetHeight);
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onHeight]);

  // The break is felt as well as seen.
  const prevState = useRef(state);
  useEffect(() => {
    if (state === "failed" && prevState.current !== "failed") {
      try {
        navigator.vibrate?.([60, 40, 140]);
      } catch {
        /* no vibration motor, or blocked: the card still says it */
      }
    }
    prevState.current = state;
  }, [state]);

  const battle = !!(picked && onPicked);
  const pickList = parts && parts.length > 0 && (battle || onPart) ? parts.map(asPick) : null;
  const pickLabel = battle
    ? partLabel ?? `${picked!.length} parts`
    : partLabel ?? parts?.find((p) => p.id === part)?.label ?? "Pick a part";
  // A run starts clean: the picker goes the moment the load climbs.
  useEffect(() => {
    if (state === "running") setPicking(false);
  }, [state]);

  const ended = state === "failed" || state === "done";
  const v = clamp01(value);
  const shown = labelled(ticks);
  const nudge = (dir: 1 | -1) => onValue(clamp01(valueRef.current + dir * step));
  const action =
    state === "running"
      ? { label: "Pause", go: onPause }
      : state === "paused"
        ? { label: "Resume", go: onResume }
        : { label: ended ? "Run again" : "Run", go: onRun };

  return (
    <section
      ref={rootRef}
      className={`rs rs--${level} rs-state--${state}${className ? ` ${className}` : ""}`}
      style={{ "--rs-v": v } as CSSProperties}
      aria-label="The Ramp"
      {...attrs}
    >
      {pickList ? (
        <div className="rs-pickrow">
          <PickerRow
            label={pickLabel}
            open={picking}
            onOpen={() => setPicking((o) => !o)}
            onRandom={onShuffle}
            disabled={state === "running"}
            randomDisabled={pickList.filter(canFail).length < (battle ? 2 : 1)}
          />
          <PartPicker
            open={picking && state !== "running"}
            parts={pickList}
            selected={battle ? picked ?? [] : selected ?? (part ? [part] : [])}
            many={battle}
            min={2}
            max={maxPicked}
            onPick={(id) => onPart?.(id)}
            onChange={(ids) => onPicked?.(ids)}
            onClose={() => setPicking(false)}
          />
        </div>
      ) : null}
      {chips && chips.length > 0 && onChip ? (
        <ChipRow chips={chips} onChip={onChip} disabled={state === "running"} />
      ) : null}
      <div className="rs-top">
        <div className="rs-group" role="group" aria-label="Arena mode">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`rs-chip${mode === m.id ? " is-on" : ""}`}
              aria-pressed={mode === m.id}
              title={m.note}
              aria-label={m.note ? `${m.label}: ${m.note}` : undefined}
              disabled={m.disabled}
              onClick={() => mode !== m.id && onMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <span className="rs-spacer" />
        <div className="rs-group" role="group" aria-label="Ramp speed">
          {(["slow", "fast"] as const).map((r) => (
            <button
              key={r}
              type="button"
              className={`rs-chip${rate === r ? " is-on" : ""}`}
              aria-pressed={rate === r}
              onClick={() => onRate(r)}
            >
              {r === "slow" ? "Slow" : "Fast"}
            </button>
          ))}
        </div>
        {onMore ? (
          <button type="button" className="rs-chip rs-more" onClick={onMore} aria-label="Arena dashboard">
            ⋯
          </button>
        ) : null}
      </div>

      <div className="rs-track">
        <input
          type="range"
          min={0}
          max={1}
          step={0.001}
          value={v}
          disabled={ended}
          onChange={(e) => onValue(Number(e.target.value))}
          aria-label="Ramp the load past the part's limit"
        />
        {ticks.map((t, i) => (
          <span
            key={`${t.kind}-${t.at}-${i}`}
            className={`rs-tick rs-tick--${t.kind}${leanOf(t.at) === "mid" ? "" : ` rs-tick--${leanOf(t.at)}`}`}
            style={{ "--rs-at": clamp01(t.at) } as CSSProperties}
            title={t.label}
            aria-hidden
          >
            {/* Ticks this close would print over each other: the first break keeps its word. */}
            {shown.has(i) ? <i>{t.label}</i> : null}
          </span>
        ))}
      </div>

      <div className="rs-bottom">
        <div className="rs-step" role="group" aria-label="Nudge the load">
          <Nudge dir={-1} onStep={nudge} disabled={ended || v <= 0} />
          <b className="rs-readout" aria-live="polite">
            {ended && result ? result : readout}
          </b>
          <Nudge dir={1} onStep={nudge} disabled={ended || v >= 1} />
        </div>
        <button type="button" className="rs-run" onClick={action.go}>
          {action.label}
        </button>
        {/* Only mid-run. Once a run has ended, Run again already resets, and a
            second reset button beside it was the same action twice. */}
        {state === "running" || state === "paused" ? (
          <button type="button" className="rs-reset" onClick={onReset} aria-label="Reset" title="Reset">
            ↺
          </button>
        ) : null}
      </div>
    </section>
  );
}

export default RampStrip;
