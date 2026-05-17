import { detectSymbols, type SymbolMatch } from './symbolMatcher'

export interface SymbolTemplate {
  id: string
  label: string
  category: string
  imageData: ImageData
}

const TEMPLATE_MANIFEST: { file: string; label: string; category: string }[] = [
  // Drop template PNGs into src/assets/symbols/ and register them here.
  // Example:
  // { file: 'door_single.png', label: 'Single Door', category: 'door' },
  // { file: 'window_casement.png', label: 'Casement Window', category: 'window' },
  // { file: 'electrical_outlet.png', label: 'Outlet', category: 'electrical' },
]

export async function loadTemplates(): Promise<SymbolTemplate[]> {
  const templates: SymbolTemplate[] = []
  for (const entry of TEMPLATE_MANIFEST) {
    try {
      const mod = await import(/* @vite-ignore */ `../assets/symbols/${entry.file}`)
      const img = new Image()
      img.src = mod.default
      await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject })
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      templates.push({ id: entry.file.replace(/\.[^.]+$/, ''), label: entry.label, category: entry.category, imageData })
    } catch { /* template not yet available */ }
  }
  return templates
}

export async function detectAllSymbols(
  imageData: ImageData,
  templates?: SymbolTemplate[],
): Promise<SymbolMatch[]> {
  const tpls = templates ?? await loadTemplates()
  if (tpls.length === 0) return []
  return detectSymbols(imageData, tpls.map((t) => ({ data: t.imageData, label: t.label, category: t.category })), {
    threshold: 0.55,
    overlapThresh: 0.25,
  })
}
