/** Typicals in the store: change one and the rest follow. */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(), rasterizeImage: vi.fn(), rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'
import type { PlacedObject } from '../types'

const door = (id: string, x: number, subtype = 'hinged'): PlacedObject =>
  ({ id, type: 'door', subtype, x, z: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1 }) as unknown as PlacedObject

beforeEach(() => {
  useAppStore.setState({ placedObjects: [door('a', 0), door('b', 2), door('c', 4), door('p', 6, 'pocket')] })
})

describe('typical objects', () => {
  it('gives a mark and takes it away', () => {
    expect(useAppStore.getState().setObjectTypical('a', true)).toBe('D1')
    expect(useAppStore.getState().placedObjects[0].typId).toBe('D1')
    useAppStore.getState().setObjectTypical('a', false)
    expect(useAppStore.getState().placedObjects[0].typId).toBeUndefined()
  })

  it('pulls every one like it into the mark, with its size', () => {
    useAppStore.getState().updatePlacedObject('a', { scaleX: 1.25 })
    expect(useAppStore.getState().objectsAllLikeThis('a')).toBe(2)
    const objs = useAppStore.getState().placedObjects
    expect(objs.filter((o) => o.typId === 'D1').map((o) => o.id)).toEqual(['a', 'b', 'c'])
    expect(objs.find((o) => o.id === 'b')!.scaleX).toBe(1.25)
    expect(objs.find((o) => o.id === 'p')!.typId).toBeUndefined()
  })

  it('changes the rest when one changes, but not where each one sits', () => {
    useAppStore.getState().objectsAllLikeThis('a')
    useAppStore.getState().updatePlacedObject('b', { scaleX: 0.9, x: 10 })
    const objs = useAppStore.getState().placedObjects
    expect(objs.find((o) => o.id === 'a')!.scaleX).toBe(0.9)
    expect(objs.find((o) => o.id === 'c')!.scaleX).toBe(0.9)
    expect(objs.find((o) => o.id === 'a')!.x).toBe(0)
    expect(objs.find((o) => o.id === 'p')!.scaleX).toBe(1)
  })
})
