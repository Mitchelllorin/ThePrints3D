/**
 * How a big building's fixtures are drawn as blocks (Viewer3D/FixtureBlocks):
 * a floor at a time, then a kind at a time. Pure.
 */
import type { PlacedObject } from '../types'

/** Fixtures grouped a floor at a time, then a kind at a time. */
export function blocksByLevel(objs: readonly PlacedObject[]): Array<{ level: number; cx: number; cz: number; types: PlacedObject[][] }> {
  const levels = new Map<number, Map<string, PlacedObject[]>>()
  for (const o of objs) {
    const lv = o.level ?? 0
    let byType = levels.get(lv)
    if (!byType) levels.set(lv, (byType = new Map()))
    const list = byType.get(o.type)
    if (list) list.push(o)
    else byType.set(o.type, [o])
  }
  return [...levels.entries()].sort((a, b) => a[0] - b[0]).map(([level, byType]) => {
    const all = [...byType.values()].flat()
    const cx = all.reduce((t, o) => t + o.x, 0) / all.length
    const cz = all.reduce((t, o) => t + o.z, 0) / all.length
    return { level, cx, cz, types: [...byType.values()] }
  })
}
