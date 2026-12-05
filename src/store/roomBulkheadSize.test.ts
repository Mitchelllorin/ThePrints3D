/**
 * A bulkhead's drop and depth are set on the room, in the Ceilings & bulkheads
 * workflow, not only as a Settings default. This drives the real store actions
 * the room chip calls.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { useAppStore } from './useAppStore'

describe('setRoomBulkheadSize', () => {
  it('sets drop and depth on every bulkhead in the room, one at a time', () => {
    const s = useAppStore.getState()
    const id = s.toggleRoomBulkhead(0, { x: 50, y: 50 }, null, { x1: 0, y1: 0, x2: 100, y2: 0 })
    useAppStore.getState().toggleRoomBulkhead(0, { x: 50, y: 50 }, id, { x1: 0, y1: 0, x2: 0, y2: 100 })
    useAppStore.getState().setRoomBulkheadSize(id, { dropM: 0.3 })
    let room = useAppStore.getState().roomCeilings.find((r) => r.id === id)!
    expect(room.bulkheads).toHaveLength(2)
    expect(room.bulkheads!.every((b) => b.dropM === 0.3 && b.depthM === undefined)).toBe(true)
    useAppStore.getState().setRoomBulkheadSize(id, { depthM: 0.6 })
    room = useAppStore.getState().roomCeilings.find((r) => r.id === id)!
    expect(room.bulkheads!.every((b) => b.dropM === 0.3 && b.depthM === 0.6)).toBe(true)
  })

  it('does nothing to a room with no bulkheads', () => {
    const id = useAppStore.getState().setRoomHeight(0, { x: 500, y: 500 }, null, 2.3)
    useAppStore.getState().setRoomBulkheadSize(id, { dropM: 0.3 })
    const room = useAppStore.getState().roomCeilings.find((r) => r.id === id)!
    expect(room.bulkheads).toBeUndefined()
    expect(room.heightM).toBe(2.3)
  })
})
