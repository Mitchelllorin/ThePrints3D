/**
 * THE SILL — where a wood wall meets the concrete under it.
 *
 * Mitchell, 20 Dec 2026: "here we use sill gasket it's a white foam roll ...
 * multi family". On a slab, a podium or a foundation wall, the wood wall's
 * bottom plate is the sill plate: treated lumber, on a seal, bolted down.
 *
 * Looked up, not assumed:
 *  - BCBC 9.23.7: a sill plate is at least 38 x 89 mm, levelled on a full bed
 *    of mortar or laid on a level foundation, and the joint between an
 *    exterior sill plate and the foundation is sealed (9.25.3, air barrier).
 *  - BCBC 9.23.2.3: untreated wood on concrete in contact with the ground is
 *    separated from it by at least 0.05 mm polyethylene or Type S roll
 *    roofing, unless it is 150 mm or more above the ground.
 *  - BCBC 9.23.6.1: 12.7 mm (1/2") anchor bolts at no more than 2.4 m,
 *    embedded at least 100 mm, with nuts and washers; within 0.5 m of each
 *    end where 9.23.6.1(3) and (4) apply.
 *  - The product: sill gasket, a roll of white closed-cell polyethylene foam
 *    3/16" thick and 3-1/2" or 5-1/2" wide, 82 ft to a roll, laid on the
 *    concrete under the plate to seal against air leakage, moisture and
 *    insects (IVEX Sill Gasket, BMR 081-7783; Home Hardware 2611221).
 */

export type SillSeal = 'gasket' | 'poly' | 'none'

export const SILL_SEAL_OPTIONS: ReadonlyArray<{ value: SillSeal; label: string }> = [
  { value: 'gasket', label: 'Sill gasket (foam roll)' },
  { value: 'poly', label: 'Poly and caulking' },
  { value: 'none', label: 'Leave out' },
]

export function sillSealText(s: SillSeal | undefined): string {
  return s === 'poly' ? 'Poly and caulking under the sill plates'
    : s === 'none' ? 'Nothing under the sill plates'
    : 'Sill gasket under the sill plates'
}

/** Sill gasket: 3/16" foam, compressed to about half under the wall. */
export const GASKET_T_M = 0.0024
/** Gasket rolls come 3-1/2" and 5-1/2" wide; the one that covers the plate. */
export function gasketWidthIn(plateDepthM: number): number {
  return plateDepthM <= 0.095 ? 3.5 : 5.5
}
export const GASKET_ROLL_FT = 82

/** BCBC 9.23.6.1(2)(b): anchor bolts no more than 2.4 m apart. */
export const ANCHOR_OC_M = 2.4
/** One within this of each end of the plate (9.23.6.1(3), (4)). */
export const ANCHOR_END_M = 0.5
export const ANCHOR_DIA_M = 0.0127

/**
 * Where the anchor bolts go along a sill plate from lo to hi (metres): one
 * within 0.5 m of each end, then evenly between, none more than 2.4 m apart.
 * A bolt that would land in a doorway (`clear`) is left out; the bolts either
 * side of a doorway already hold the plate on each side of it.
 */
export function anchorBoltsAlong(lo: number, hi: number, clear: (x: number) => boolean = () => false): number[] {
  const len = hi - lo
  if (len < 0.3) return []
  const a = lo + Math.min(ANCHOR_END_M * 0.6, len / 2)
  const b = hi - Math.min(ANCHOR_END_M * 0.6, len / 2)
  const gaps = Math.max(1, Math.ceil((b - a) / ANCHOR_OC_M - 1e-9))
  const out: number[] = []
  for (let i = 0; i <= gaps; i++) {
    const x = a + ((b - a) * i) / gaps
    if (!out.some((y) => Math.abs(y - x) < 0.05)) out.push(x)
  }
  return out.filter((x) => !clear(x))
}
