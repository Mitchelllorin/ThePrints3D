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
  useAppStore.setState({ placedObjects: [door('a', 0), door('b', 2), door('c', 4), door('p', 6, 'pocket')], typicalAsk: null })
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

describe('it asks', () => {
  const st = () => useAppStore.getState()
  const obj = (id: string) => st().placedObjects.find((o) => o.id === id)!

  it('asks about the others like it when one changes size, and All brings them along', () => {
    st().updatePlacedObject('a', { scaleX: 1.1 })
    st().updatePlacedObject('a', { scaleX: 1.2 })
    expect(st().typicalAsk).toMatchObject({ kind: 'object', key: 'a', mark: null, others: ['b', 'c'] })
    st().answerTypicalAsk(true)
    expect(st().typicalAsk).toBeNull()
    expect(['a', 'b', 'c'].map((id) => obj(id).typId)).toEqual(['D1', 'D1', 'D1'])
    expect(obj('b').scaleX).toBe(1.2)
    expect(obj('p').typId).toBeUndefined()
  })

  it('Just this one leaves the others alone', () => {
    st().updatePlacedObject('a', { scaleX: 1.2 })
    st().answerTypicalAsk(false)
    expect(obj('a').scaleX).toBe(1.2)
    expect(obj('b').scaleX).toBe(1)
    expect(obj('a').typId).toBeUndefined()
  })

  it('does not ask when only the place changes, or when nothing is like it', () => {
    st().updatePlacedObject('a', { x: 3, scaleX: 1 })
    expect(st().typicalAsk).toBeNull()
    st().updatePlacedObject('p', { scaleX: 1.3 })
    expect(st().typicalAsk).toBeNull()
  })

  it('a changed type still asks about the ones that were like it', () => {
    st().updatePlacedObject('a', { subtype: 'pocket' })
    expect(st().typicalAsk?.others).toEqual(['b', 'c'])
    st().answerTypicalAsk(true)
    expect(obj('b').subtype).toBe('pocket')
    expect(obj('p').typId).toBeUndefined()
  })

  it('in a mark the rest follow; Just this one puts them back and takes this one out', () => {
    st().objectsAllLikeThis('a')
    st().updatePlacedObject('b', { scaleX: 1.1 })
    st().updatePlacedObject('b', { scaleX: 1.2 })
    expect(obj('a').scaleX).toBe(1.2)
    expect(st().typicalAsk).toMatchObject({ key: 'b', mark: 'D1', others: ['a', 'c'] })
    st().answerTypicalAsk(false)
    expect(obj('b').scaleX).toBe(1.2)
    expect(obj('b').typId).toBeUndefined()
    expect(obj('a').scaleX).toBe(1)
    expect(obj('c').scaleX).toBe(1)
    expect(obj('a').typId).toBe('D1')
  })

  it('undo drops the question', () => {
    st().updatePlacedObject('a', { scaleX: 1.2 })
    st().undo()
    expect(st().typicalAsk).toBeNull()
  })
})

describe('it asks about walls too', () => {
  const st = () => useAppStore.getState()
  const wall = (x: number, framingType = 'wood-2x4') =>
    ({ x1: x, y1: 0, x2: x, y2: 100, source: 'user', wallRole: 'interior-partition', framingType })
  const walls = () => st().drawings[0].parsedWalls
  beforeEach(() => {
    useAppStore.setState({
      drawings: [{ id: 'd', parsedWalls: [wall(0), wall(50), wall(100), wall(150, 'wood-2x6')] }] as never,
      typicalAsk: null,
    })
  })

  it('a partition changed to 2x6 asks about the other 2x4 partitions; All makes them one wall type', () => {
    st().updateUserWall('d', 0, { framingType: 'wood-2x6' })
    expect(st().typicalAsk).toMatchObject({ kind: 'wall', key: 'd:0', mark: null, others: ['d:1', 'd:2'] })
    st().answerTypicalAsk(true)
    expect(walls().map((w) => w.framingType)).toEqual(['wood-2x6', 'wood-2x6', 'wood-2x6', 'wood-2x6'])
    expect(walls().map((w) => w.typId)).toEqual(['WT1', 'WT1', 'WT1', undefined])
  })
})
