interface CCStats {
  area: number
  minX: number
  maxX: number
  minY: number
  maxY: number
}

function unionFind(size: number) {
  const parent = new Int32Array(size)
  for (let i = 0; i < size; i++) parent[i] = i
  function find(x: number): number {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x] }
    return x
  }
  function union(a: number, b: number) { parent[find(a)] = find(b) }
  return { find, union }
}

export function filterText(imageData: ImageData): ImageData {
  const { data, width, height } = imageData
  const len = width * height

  const gray = new Uint8Array(len)
  let sum = 0
  for (let i = 0; i < len; i++) {
    const v = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2])
    gray[i] = v
    sum += v
  }

  const threshold = (sum / len) * 0.75
  const binary = new Uint8Array(len)
  for (let i = 0; i < len; i++) binary[i] = gray[i] < threshold ? 1 : 0

  const uf = unionFind(len)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x
      if (!binary[idx]) continue
      if (x > 0 && binary[idx - 1]) uf.union(idx, idx - 1)
      if (y > 0 && binary[idx - width]) uf.union(idx, idx - width)
    }
  }

  const roots: Map<number, CCStats> = new Map()
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x
      if (!binary[idx]) continue
      const r = uf.find(idx)
      let s = roots.get(r)
      if (!s) { s = { area: 0, minX: x, maxX: x, minY: y, maxY: y }; roots.set(r, s) }
      s.area++
      if (x < s.minX) s.minX = x
      if (x > s.maxX) s.maxX = x
      if (y < s.minY) s.minY = y
      if (y > s.maxY) s.maxY = y
    }
  }

  const erodeSet = new Set<number>()
  const textComponents: { cx: number; cy: number; minX: number; maxX: number; minY: number; maxY: number }[] = []

  for (const [root, s] of roots) {
    const w = s.maxX - s.minX + 1
    const h = s.maxY - s.minY + 1
    const aspect = w / h
    const extent = s.area / (w * h)
    const isCharacter = s.area > 8 && s.area < 350 && aspect > 0.25 && aspect < 5 && extent > 0.15
    const isDimLine = (h <= 3 && w >= 25) || (w <= 3 && h >= 25)
    const isSymbol = extent < 0.3 && s.area < 600 && s.area > 12
    const isNoise = s.area <= 8
    if (isCharacter || isDimLine || isSymbol || isNoise) {
      erodeSet.add(root)
      textComponents.push({ cx: (s.minX + s.maxX) / 2, cy: (s.minY + s.maxY) / 2, minX: s.minX, maxX: s.maxX, minY: s.minY, maxY: s.maxY })
    }
  }

  const clusterErase = new Set<number>()
  const CLUSTER_DIST = 40
  for (let i = 0; i < textComponents.length; i++) {
    let clusterCount = 1
    const ci = textComponents[i]
    for (let j = 0; j < textComponents.length; j++) {
      if (i === j) continue
      const cj = textComponents[j]
      if (Math.abs(ci.cx - cj.cx) < CLUSTER_DIST && Math.abs(ci.cy - cj.cy) < CLUSTER_DIST) {
        clusterCount++
      }
    }
    if (clusterCount >= 3) {
      clusterErase.add(i)
    }
  }

  const output = new Uint8ClampedArray(data)
  const DILATE = 3
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x
      let erase = false
      const r = uf.find(idx)
      if (binary[idx] && erodeSet.has(r)) { erase = true }
      if (!erase) {
        for (let dy = -DILATE; dy <= DILATE && !erase; dy++) {
          for (let dx = -DILATE; dx <= DILATE && !erase; dx++) {
            const nx = x + dx; const ny = y + dy
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue
            const ni = ny * width + nx
            if (binary[ni]) {
              const nr = uf.find(ni)
              if (erodeSet.has(nr)) erase = true
            }
          }
        }
      }
      if (erase) {
        const pi = idx * 4
        output[pi] = 255; output[pi + 1] = 255; output[pi + 2] = 255; output[pi + 3] = 255
      }
    }
  }

  return new ImageData(output, width, height)
}
