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
})
