/**
 * Put the ceiling a drawing set states onto the model.
 *
 * Watches for drawings that finish reading. When the set's sections or notes
 * gave a ceiling height and the user has not set their own, that height goes
 * on, so walls stand as tall as the drawings say rather than at the 8 ft
 * default. Only ever watches; every failure is swallowed.
 */
import { useAppStore } from '../store/useAppStore'
import { useConfigStore } from '../store/useConfigStore'
import { ceilingToApply } from './setHeights'

const LAST_KEY = 'tp3d.ceilingFromSet.v1'

function lastFromSet(): number | null {
  try {
    const v = Number(localStorage.getItem(LAST_KEY))
    return Number.isFinite(v) && v > 0 ? v : null
  } catch {
    return null
  }
}

let started = false

export function startSetHeights(): () => void {
  if (started) return () => {}
  started = true
  const seen = new Set<string>()
  const unsub = useAppStore.subscribe((state, prev) => {
    if (state.drawings === prev.drawings) return
    for (const d of state.drawings) {
      if (d.status !== 'ready' || seen.has(d.id)) continue
      seen.add(d.id)
      const read = d.setHeights?.ceilingM ?? null
      const cfg = useConfigStore.getState()
      const apply = ceilingToApply(read, cfg.ceilingHeightM, lastFromSet())
      if (apply === null) continue
      cfg.set({ ceilingHeightM: apply })
      try { localStorage.setItem(LAST_KEY, String(apply)) } catch { /* a courtesy */ }
    }
  })
  return () => {
    unsub()
    started = false
  }
}
