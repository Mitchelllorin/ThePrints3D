export interface SymbolMatch {
  x: number
  y: number
  width: number
  height: number
  confidence: number
  label: string
  category: string
}

function toGray(data: Uint8ClampedArray, w: number, h: number): Float32Array {
  const g = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++)
    g[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
  return g
}

function ncc(
  src: Float32Array, sW: number, sH: number,
  tmpl: Float32Array, tW: number, tH: number,
): Float32Array {
  const rW = sW - tW + 1
  const rH = sH - tH + 1
  const result = new Float32Array(rW * rH)
  const n = tW * tH

  let tSum = 0, tSumSq = 0
  for (let i = 0; i < n; i++) { tSum += tmpl[i]; tSumSq += tmpl[i] * tmpl[i] }
  const tMean = tSum / n
  const tNorm = Math.sqrt(tSumSq - tSum * tSum / n)

  for (let y = 0; y < rH; y++) {
    for (let x = 0; x < rW; x++) {
      let sSum = 0, sSumSq = 0, prod = 0
      for (let ty = 0; ty < tH; ty++) {
        const row = src.subarray((y + ty) * sW + x, (y + ty) * sW + x + tW)
        const tRow = tmpl.subarray(ty * tW, ty * tW + tW)
        for (let tx = 0; tx < tW; tx++) {
          const sv = row[tx]; const tv = tRow[tx]
          sSum += sv; sSumSq += sv * sv; prod += sv * tv
        }
      }
      const sNorm = Math.sqrt(sSumSq - sSum * sSum / n)
      const numer = prod - sSum * tSum / n
      result[y * rW + x] = numer === 0 ? 0 : numer / (sNorm * tNorm)
    }
  }
  return result
}

function nonMaxSuppression(matches: SymbolMatch[], overlapThresh: number): SymbolMatch[] {
  const sorted = [...matches].sort((a, b) => b.confidence - a.confidence)
  const kept: SymbolMatch[] = []
  for (const m of sorted) {
    const overlap = kept.some((k) => {
      const ix = Math.max(0, Math.min(m.x + m.width, k.x + k.width) - Math.max(m.x, k.x))
      const iy = Math.max(0, Math.min(m.y + m.height, k.y + k.height) - Math.max(m.y, k.y))
      if (ix <= 0 || iy <= 0) return false
      const inter = ix * iy
      const union = m.width * m.height + k.width * k.height - inter
      return inter / union > overlapThresh
    })
    if (!overlap) kept.push(m)
  }
  return kept
}

export function detectSymbols(
  imageData: ImageData,
  templates: { data: ImageData; label: string; category: string }[],
  options: { threshold?: number; overlapThresh?: number } = {},
): SymbolMatch[] {
  const { threshold = 0.6, overlapThresh = 0.3 } = options
  const { data, width, height } = imageData
  const srcGray = toGray(data, width, height)
  const all: SymbolMatch[] = []

  for (const tmpl of templates) {
    const tGray = toGray(tmpl.data.data, tmpl.data.width, tmpl.data.height)
    const tW = tmpl.data.width
    const tH = tmpl.data.height
    if (tW > width || tH > height) continue

    const result = ncc(srcGray, width, height, tGray, tW, tH)
    const rW = width - tW + 1

    for (let y = 0; y < height - tH + 1; y++) {
      for (let x = 0; x < width - tW + 1; x++) {
        const conf = result[y * rW + x]
        if (conf >= threshold) {
          all.push({ x, y, width: tW, height: tH, confidence: conf, label: tmpl.label, category: tmpl.category })
        }
      }
    }
  }

  return nonMaxSuppression(all, overlapThresh)
}
