/**
 * PartPicker — the family Arena's part picker. ONE FILE, copied byte-for-byte
 * into every app with the strip (canonical copy: C:\Dev\_tools\ramp-strip; run
 * sync.mjs). Do not edit it inside an app.
 *
 *   [ Search parts…              ][ Done ]
 *   FUSES                                       ← one group per type
 *   ✓ 218 series cartridge fuse     Littelfuse · 0218.250MXP
 *     Fast-blow glass fuse 1 A      generic
 *   RESISTORS
 *     …
 *
 * Mitchell, 28 Nov 2026: every component in the Arena, one search box, grouped
 * by type, branded parts first in each group and then the generic ones, the
 * maker and part number on the row where there is one, no ranking of one maker
 * against another, 48 px rows, no solid panels.
 *
 * Presentational only. The app passes its whole catalogue as PickPart rows, in
 * the order it wants the groups; the picker sorts branded first inside each
 * group and keeps the app's order otherwise.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import "./part-picker.css";

export type PickPart = {
  id: string;
  /** The part's name, as the app names it. */
  label: string;
  /** The type it is grouped under: "Fuses", "Beams", "Engines". */
  group: string;
  /** The maker, only where the part is a real maker's product. */
  maker?: string;
  /** The maker's part number, where there is one. */
  partNo?: string;
  /** No limit to fail against: it can be picked, says it holds, and Random skips it. */
  holds?: boolean;
  /** One plain line under the name, e.g. whose figures it runs on. */
  note?: string;
  disabled?: boolean;
};

/** True when Random may choose it: a real limit to fail against. */
export const canFail = (p: PickPart) => !p.disabled && !p.holds;

/** Every word of the query, anywhere in the name, maker, part number or group. */
export function matches(p: PickPart, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${p.label} ${p.maker ?? ""} ${p.partNo ?? ""} ${p.group}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** The list as shown: groups in the app's order, branded first inside each. */
export function groupParts(parts: PickPart[], query = ""): { group: string; parts: PickPart[] }[] {
  const order: string[] = [];
  const by = new Map<string, PickPart[]>();
  for (const p of parts) {
    if (!by.has(p.group)) {
      by.set(p.group, []);
      order.push(p.group);
    }
    if (matches(p, query)) by.get(p.group)!.push(p);
  }
  return order
    .map((group) => {
      const list = by.get(group)!;
      // Stable: branded before generic, the app's order inside each.
      const branded = list.filter((p) => !!p.maker);
      const generic = list.filter((p) => !p.maker);
      return { group, parts: [...branded, ...generic] };
    })
    .filter((g) => g.parts.length > 0);
}

/** A random part that can fail, never the one given (unless it is the only one). */
export function randomPick(parts: PickPart[], current?: string): string | undefined {
  const pool = parts.filter(canFail);
  const others = pool.filter((p) => p.id !== current);
  const from = others.length ? others : pool;
  return from[Math.floor(Math.random() * from.length)]?.id;
}

/** A random line-up of n parts that can fail, never the same line-up as the last. */
export function randomLineup(parts: PickPart[], n: number, last: string[] = []): string[] {
  const pool = parts.filter(canFail).map((p) => p.id);
  const size = Math.max(1, Math.min(n, pool.length));
  const same = (a: string[]) => a.length === last.length && a.every((id) => last.includes(id));
  let pick: string[] = [];
  for (let tries = 0; tries < 8; tries++) {
    const deck = [...pool];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    pick = deck.slice(0, size);
    if (!same(pick) || pool.length <= size) break;
  }
  return pick;
}

/** The second line of a row: maker and part number, or the app's note. */
function subLine(p: PickPart): string | null {
  const plate = [p.maker, p.partNo].filter(Boolean).join(" · ");
  const parts = [plate, p.holds ? "No limit to fail against — it holds" : p.note].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export type PartPickerProps = {
  open: boolean;
  parts: PickPart[];
  /** The part on the bench (one), or the line-up (many). */
  selected: string[];
  /** One: tap a row to put it on the bench. Many: tap to add or take off. */
  many?: boolean;
  min?: number;
  max?: number;
  onPick: (id: string) => void;
  onChange?: (ids: string[]) => void;
  /** Omitted only when inline: the host sheet owns closing. */
  onClose?: () => void;
  title?: string;
  /** Sit inside a sheet the app already has, instead of opening its own. */
  inline?: boolean;
};

export function PartPicker({
  open, parts, selected, many = false, min = 2, max = 5, onPick, onChange, onClose, title, inline = false,
}: PartPickerProps) {
  const close = () => onClose?.();
  const [query, setQuery] = useState("");
  const boxRef = useRef<HTMLDivElement | null>(null);
  const groups = useMemo(() => groupParts(parts, query), [parts, query]);
  const count = useMemo(() => groups.reduce((n, g) => n + g.parts.length, 0), [groups]);

  useEffect(() => {
    if (!open || inline) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!boxRef.current || boxRef.current.contains(t as Node)) return;
      // The button that opened it toggles it itself.
      if (t?.closest?.("[data-pp-opener]")) return;
      close();
    };
    // Escape closes the picker and nothing else: apps close the whole Arena on it.
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      close();
    };
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", esc, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, inline, onClose]);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  if (!open) return null;

  const tap = (p: PickPart) => {
    if (!many) {
      onPick(p.id);
      if (!inline) close();
      return;
    }
    const on = selected.includes(p.id);
    if (on) {
      if (selected.length > min) onChange?.(selected.filter((x) => x !== p.id));
    } else if (selected.length < max) {
      onChange?.([...selected, p.id]);
    }
  };

  return (
    <div
      ref={boxRef}
      className={`pp${inline ? " pp--inline" : ""}`}
      role={inline ? "group" : "dialog"}
      aria-label={title ?? (many ? "Parts in the battle" : "Pick a part")}
      data-testid="part-picker"
      id={inline ? undefined : "part-picker"}
    >
      <div className="pp-head">
        <input
          className="pp-search"
          type="search"
          inputMode="search"
          placeholder={`Search ${parts.length} parts`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search parts"
        />
        {many ? <span className="pp-count">{`${selected.length} of ${max}`}</span> : null}
        {onClose ? (
          <button type="button" className="pp-done" onClick={close}>
            {many ? "Done" : "Close"}
          </button>
        ) : null}
      </div>
      <div className="pp-list" role="listbox" aria-multiselectable={many || undefined}>
        {count === 0 ? <p className="pp-empty">{`No part matches "${query}".`}</p> : null}
        {groups.map((g) => (
          <div key={g.group} className="pp-group" role="group" aria-label={g.group}>
            <div className="pp-group-head">{g.group}</div>
            {g.parts.map((p) => {
              const on = selected.includes(p.id);
              const full = many && !on && selected.length >= max;
              const sub = subLine(p);
              return (
                <button
                  key={p.id}
                  type="button"
                  role="option"
                  aria-selected={on}
                  className={`pp-row${on ? " is-on" : ""}${p.holds ? " is-holds" : ""}`}
                  disabled={p.disabled || full}
                  onClick={() => tap(p)}
                >
                  <i aria-hidden>{on ? "✓" : ""}</i>
                  <span className="pp-text">
                    <span className="pp-name">{p.label}</span>
                    {sub ? <span className="pp-sub">{sub}</span> : null}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The control that sits on the strip: the part on the bench (tap to open the
 * picker) and Random beside it. In Battle it reads "3 parts" and Random fills
 * the line-up.
 */
export function PickerRow({
  label, open, onOpen, onRandom, disabled, randomDisabled,
}: {
  label: string;
  open: boolean;
  onOpen: () => void;
  onRandom?: () => void;
  disabled?: boolean;
  randomDisabled?: boolean;
}) {
  return (
    <div className="pp-bar">
      <button
        type="button"
        className="pp-open"
        data-pp-opener
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={onOpen}
        aria-label={`Part: ${label}. Change part`}
      >
        <span className="pp-open-label">{label}</span>
        <span aria-hidden className="pp-caret">▾</span>
      </button>
      {onRandom ? (
        <button
          type="button"
          className="pp-random"
          disabled={disabled || randomDisabled}
          onClick={onRandom}
        >
          Random
        </button>
      ) : null}
    </div>
  );
}

export default PartPicker;
