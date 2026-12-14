import { describe, it, expect, beforeEach } from 'vitest'
import { useFloorplanLocalStore } from './useFloorplanLocalStore'

const room = { id: '1:120,150', level: 1, rect: [10, 10, 240, 290] as [number, number, number, number], label: 'Room 1' }
const st = () => useFloorplanLocalStore.getState()

describe('one floor, then one room on it', () => {
  beforeEach(() => useFloorplanLocalStore.setState({ isolatedFloor: null, isolatedRoom: null, ghostedLevels: [] }))

  it('cutting a room out shows its floor on its own, unfaded', () => {
    useFloorplanLocalStore.setState({ ghostedLevels: [1, 2] })
    st().setIsolatedRoom(room)
    expect(st().isolatedRoom).toEqual(room)
    expect(st().isolatedFloor).toBe(1)
    expect(st().ghostedLevels).toEqual([2])
  })
  it('back from a room leaves you on its floor', () => {
    st().setIsolatedRoom(room)
    st().setIsolatedRoom(null)
    expect(st().isolatedRoom).toBeNull()
    expect(st().isolatedFloor).toBe(1)
  })
  it('going to another floor, or to all of them, drops the room', () => {
    st().setIsolatedRoom(room)
    st().setIsolatedFloor(2)
    expect(st().isolatedRoom).toBeNull()
    expect(st().isolatedFloor).toBe(2)
    st().setIsolatedRoom(room)
    st().setIsolatedFloor(null)
    expect(st().isolatedRoom).toBeNull()
    expect(st().isolatedFloor).toBeNull()
  })
  it('a room in a suite steps back to the suite, then the floor', () => {
    const suite = { ...room, id: '1:200,200', label: 'Suite 201', kind: 'suite' as const }
    st().setIsolatedRoom(suite)
    st().setIsolatedRoom({ ...room, kind: 'room', parent: suite })
    expect(st().isolatedRoom?.parent?.label).toBe('Suite 201')
    st().setIsolatedRoom(st().isolatedRoom?.parent ?? null)
    expect(st().isolatedRoom?.label).toBe('Suite 201')
    st().setIsolatedRoom(st().isolatedRoom?.parent ?? null)
    expect(st().isolatedRoom).toBeNull()
    expect(st().isolatedFloor).toBe(1)
  })
  it('a part in a suite steps back to the suite', () => {
    const suite = { ...room, id: '1:200,200', label: 'Suite 201', kind: 'suite' as const }
    st().setIsolatedRoom(suite)
    st().setIsolatedRoom({ ...suite, id: 'part:tub', label: 'Bathtub', kind: 'part', objectId: 'tub', parent: suite })
    expect(st().isolatedRoom?.kind).toBe('part')
    expect(st().isolatedFloor).toBe(1)
    st().setIsolatedRoom(st().isolatedRoom?.parent ?? null)
    expect(st().isolatedRoom?.label).toBe('Suite 201')
  })
})
