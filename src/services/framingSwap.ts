/**
 * ONE FLOOR'S FRAMING, WOOD OR STEEL, IN ONE GO.
 *
 * Mitchell, 14 Dec 2026: "often the first floor of these lo-rises ... are
 * steel stud framed then the 4 lvls or 5 of wood ... that is what I mean about
 * it all being editable". A wall's member could already be changed one wall at
 * a time; a floor of forty suites is hundreds of walls. So a floor's framing
 * can be swapped as a whole, keeping each wall's depth: a 2x4 partition becomes
 * a 3-5/8" steel stud and back, a 2x6 a 6" steel stud, a 2x8 an 8".
 * Concrete and block are left as they are.
 */
export type FramingFamily = 'wood' | 'steel'

const WOOD_TO_STEEL: Readonly<Record<string, string>> = {
  'wood-2x4': 'steel-3-5-8',
  'wood-2x6': 'steel-6',
  'wood-2x8': 'steel-8',
  'wood-2x10': 'steel-8',
  'wood-2x12': 'steel-8',
  // A party wall stays a party wall: two rows and the gap, in the other metal.
  'wood-2x4-double': 'steel-3-5-8-double',
}
const STEEL_TO_WOOD: Readonly<Record<string, string>> = {
  'steel-1-5-8': 'wood-2x4',
  'steel-2-1-2': 'wood-2x4',
  'steel-3-5-8': 'wood-2x4',
  'steel-6': 'wood-2x6',
  'steel-8': 'wood-2x8',
  'steel-3-5-8-double': 'wood-2x4-double',
}

/** What a wall's member becomes in the other family, or null if it stays. */
export function swapFraming(framingType: string | undefined, to: FramingFamily): string | null {
  const ft = framingType ?? 'wood-2x4'
  const map = to === 'steel' ? WOOD_TO_STEEL : STEEL_TO_WOOD
  return map[ft] ?? null
}

/** What a floor's framed (not concrete or block) walls are: all wood, all steel, mixed, or none. */
export function floorFramingFamily(
  walls: ReadonlyArray<{ framingType?: string; level?: number }>,
  level: number,
): FramingFamily | 'mixed' | null {
  let wood = 0, steel = 0
  for (const w of walls) {
    if ((w.level ?? 0) !== level) continue
    const ft = w.framingType ?? 'wood-2x4'
    if (ft.startsWith('wood-')) wood++
    else if (ft.startsWith('steel-')) steel++
  }
  if (!wood && !steel) return null
  return wood && steel ? 'mixed' : wood ? 'wood' : 'steel'
}
