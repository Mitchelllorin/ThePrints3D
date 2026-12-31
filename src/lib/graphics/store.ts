/** The Graphics level's store. What the levels mean is in ./levels. */
import { create } from 'zustand'
import { GRAPHICS_KEY, IDS, readSaved, type GraphicsLevel } from './levels'

export const useGraphics = create<{ level: GraphicsLevel; setLevel: (level: GraphicsLevel) => void }>((set) => ({
  level: readSaved(),
  setLevel: (level) => {
    if (!IDS.includes(level)) return
    try {
      window.localStorage.setItem(GRAPHICS_KEY, level)
    } catch {
      /* non-fatal */
    }
    set({ level })
  },
}))
