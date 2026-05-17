import { describe, it, expect } from 'vitest'

if (typeof ImageData === 'undefined') {
  class ImageDataPolyfill {
    data: Uint8ClampedArray
    width: number
    height: number
    constructor(data: Uint8ClampedArray, width: number, height: number) {
      this.data = data; this.width = width; this.height = height
    }
  }
  // @ts-expect-error — ImageData not available in Node test env
  globalThis.ImageData = ImageDataPolyfill
}
import { filterText } from './textFilter'

function makeImageData(width: number, height: number, draw: (data: Uint8ClampedArray) => void): ImageData {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = 255; data[i * 4 + 1] = 255; data[i * 4 + 2] = 255; data[i * 4 + 3] = 255
  }
  draw(data)
  return new ImageData(data, width, height)
}

function pixelAt(img: ImageData, x: number, y: number) {
  const i = (y * img.width + x) * 4
  return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2], a: img.data[i + 3] }
}

function isWhite(p: { r: number; g: number; b: number }) {
  return p.r === 255 && p.g === 255 && p.b === 255
}

function setPixel(data: Uint8ClampedArray, x: number, y: number, w: number) {
  const i = (y * w + x) * 4
  data[i] = 0; data[i + 1] = 0; data[i + 2] = 0; data[i + 3] = 255
}

describe('filterText', () => {
  it('returns an ImageData with same dimensions', () => {
    const img = makeImageData(100, 80, () => {})
    const result = filterText(img)
    expect(result.width).toBe(100)
    expect(result.height).toBe(80)
    expect(result.data).toBeInstanceOf(Uint8ClampedArray)
    expect(result.data.length).toBe(100 * 80 * 4)
  })

  it('preserves long thick wall lines and erases small text blobs', () => {
    const img = makeImageData(200, 200, (data) => {
      for (let x = 20; x < 180; x++) {
        for (let dy = 0; dy < 6; dy++) setPixel(data, x, 50 + dy, 200)
      }
      for (let cy = 80; cy < 120; cy += 6) {
        for (let dy = 0; dy < 4; dy++) {
          for (let dx = 0; dx < 3; dx++) setPixel(data, 30 + dx, cy + dy, 200)
        }
      }
    })
    const result = filterText(img)
    for (let x = 30; x < 180; x++) {
      expect(isWhite(pixelAt(result, x, 52))).toBe(false)
    }
    for (let cy = 80; cy < 120; cy += 6) {
      for (let dx = 0; dx < 3; dx++) {
        expect(isWhite(pixelAt(result, 30 + dx, cy + 2))).toBe(true)
      }
    }
  })

  it('handles empty white image without error', () => {
    const img = makeImageData(50, 50, () => {})
    const result = filterText(img)
    expect(result.width).toBe(50)
    expect(result.height).toBe(50)
  })

  it('handles fully black image without error', () => {
    const img = makeImageData(30, 30, (data) => {
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 0; data[i + 1] = 0; data[i + 2] = 0; data[i + 3] = 255
      }
    })
    const result = filterText(img)
    expect(result.width).toBe(30)
    expect(result.height).toBe(30)
  })
})
