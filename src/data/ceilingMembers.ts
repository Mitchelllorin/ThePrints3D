/**
 * WHAT A CEILING IS FRAMED WITH — the choices, and how far each one goes.
 *
 * A ceiling used to be one hidden "floor type" with a single, fixed 2x8. There
 * was no way to say 2x6 at 24, I-joists, or "the trusses carry it", and no way
 * to know whether what you picked would span the room. This is that list.
 *
 * SPANS ARE A GUIDE, NOT AN ENGINEER. Sawn lumber follows the shape of the
 * ceiling-joist tables builders use (IRC Table R802.5.1(1): attic without
 * storage, 10 psf live, 5 psf dead, L/240), rounded down, for a common
 * species and grade (#2). I-joists and LVL depend on the maker: those figures
 * are typical, and the label says to check the maker's table. Nothing here
 * replaces the table for your species, grade, load and code.
 */

export type CeilingSpacing = 12 | 16 | 19.2 | 24

export type CeilingMemberKey =
  | '2x4' | '2x6' | '2x8' | '2x10' | '2x12'
  | 'ij-9.5' | 'ij-11.875'
  | 'lvl-9.25' | 'lvl-11.875'
  /** The roof trusses' bottom chords are the ceiling: board only. */
  | 'truss'
  /** Under a floor above: the floor joists are the ceiling, board only. */
  | 'board'

/** What the settings hold: a member, or let the span pick it. */
export type CeilingMemberSetting = CeilingMemberKey | 'auto'

export interface CeilingMember {
  key: CeilingMemberKey
  label: string
  /** Short, for a line of text: "2x6", "I-joist 9-1/2"". */
  short: string
  kind: 'sawn' | 'i-joist' | 'lvl' | 'board'
  /** Section, metres. Zero for board only. */
  width: number
  depth: number
  color: string
  /** Longest clear span in feet at each spacing. Null: carried by something else. */
  maxSpanFt: Record<CeilingSpacing, number> | null
  /** Said under the choice. */
  note?: string
}

const IN = 0.0254

export const CEILING_MEMBERS: CeilingMember[] = [
  { key: '2x4', label: '2x4', short: '2x4', kind: 'sawn', width: 1.5 * IN, depth: 3.5 * IN, color: '#dcc590',
    maxSpanFt: { 12: 12, 16: 11, 19.2: 10, 24: 9 } },
  { key: '2x6', label: '2x6', short: '2x6', kind: 'sawn', width: 1.5 * IN, depth: 5.5 * IN, color: '#d9c18c',
    maxSpanFt: { 12: 19, 16: 17, 19.2: 16, 24: 14 } },
  { key: '2x8', label: '2x8', short: '2x8', kind: 'sawn', width: 1.5 * IN, depth: 7.25 * IN, color: '#d8c08a',
    maxSpanFt: { 12: 24, 16: 22, 19.2: 20, 24: 18 } },
  { key: '2x10', label: '2x10', short: '2x10', kind: 'sawn', width: 1.5 * IN, depth: 9.25 * IN, color: '#d2b780',
    maxSpanFt: { 12: 26, 16: 26, 19.2: 25, 24: 23 } },
  { key: '2x12', label: '2x12', short: '2x12', kind: 'sawn', width: 1.5 * IN, depth: 11.25 * IN, color: '#ccb078',
    maxSpanFt: { 12: 26, 16: 26, 19.2: 26, 24: 26 }, note: 'The tables stop at 26 ft.' },
  { key: 'ij-9.5', label: 'I-joist 9-1/2"', short: 'I-joist 9-1/2"', kind: 'i-joist', width: 1.75 * IN, depth: 9.5 * IN, color: '#d8c490',
    maxSpanFt: { 12: 22, 16: 20, 19.2: 19, 24: 17 }, note: 'Typical; check the maker\'s span table.' },
  { key: 'ij-11.875', label: 'I-joist 11-7/8"', short: 'I-joist 11-7/8"', kind: 'i-joist', width: 1.75 * IN, depth: 11.875 * IN, color: '#d8c490',
    maxSpanFt: { 12: 26, 16: 24, 19.2: 23, 24: 21 }, note: 'Typical; check the maker\'s span table.' },
  { key: 'lvl-9.25', label: 'LVL 1-3/4 x 9-1/4', short: 'LVL 9-1/4"', kind: 'lvl', width: 1.75 * IN, depth: 9.25 * IN, color: '#b9925a',
    maxSpanFt: { 12: 24, 16: 22, 19.2: 21, 24: 19 }, note: 'Typical; check the maker\'s span table.' },
  { key: 'lvl-11.875', label: 'LVL 1-3/4 x 11-7/8', short: 'LVL 11-7/8"', kind: 'lvl', width: 1.75 * IN, depth: 11.875 * IN, color: '#b9925a',
    maxSpanFt: { 12: 28, 16: 26, 19.2: 25, 24: 23 }, note: 'Typical; check the maker\'s span table.' },
  { key: 'truss', label: 'Trusses carry it', short: 'truss bottom chords', kind: 'board', width: 0, depth: 0, color: '#d8c08a',
    maxSpanFt: null, note: 'Board straight onto the truss bottom chords.' },
  { key: 'board', label: 'Board only', short: 'board on the joists above', kind: 'board', width: 0, depth: 0, color: '#d8c08a',
    maxSpanFt: null, note: 'Under a floor above: the floor joists carry the board.' },
]

/** The members you can choose for a ceiling that frames its own joists. */
export const FRAMED_CEILING_MEMBERS = CEILING_MEMBERS.filter((m) => m.kind !== 'board')

export const CEILING_SPACINGS: CeilingSpacing[] = [12, 16, 19.2, 24]

/** The member a ceiling area was built with. Old ceilings carry none: they were 2x8. */
export function ceilingMember(key: string | undefined | null): CeilingMember {
  return CEILING_MEMBERS.find((m) => m.key === key) ?? CEILING_MEMBERS.find((m) => m.key === '2x8')!
}

/** "16\"" → 16; anything unreadable is 16. */
export function spacingOf(size: string | undefined | null): CeilingSpacing {
  const n = parseFloat(String(size ?? ''))
  return (CEILING_SPACINGS.find((s) => Math.abs(s - n) < 0.05) ?? 16)
}

/**
 * The lightest SAWN member that spans it at this spacing. Engineered members
 * are never picked for you: they are a choice, priced and ordered differently.
 * Starts at 2x6: a 2x4 ceiling joist is legal on a short span but leaves no
 * room for insulation or a light box, so it is a choice, not a default.
 * Null when no sawn member reaches — the caller says so.
 */
export function autoCeilingMember(spanFt: number, spacing: CeilingSpacing): CeilingMember | null {
  for (const m of CEILING_MEMBERS) {
    if (m.kind !== 'sawn' || !m.maxSpanFt || m.key === '2x4') continue
    if (m.maxSpanFt[spacing] + 1e-6 >= spanFt) return m
  }
  return null
}
