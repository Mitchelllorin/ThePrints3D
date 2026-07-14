import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Drawing, TracedLine } from '../types'
import { useConfigStore } from './useConfigStore'

vi.mock('../services/pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
}))

import { useAppStore } from './useAppStore'

function makeDrawing(): Drawing {
  return {
    id: 'test-plan',
    name: 'A-101 Floor Plan.pdf',
    type: 'floor-plan',
    file: new File([], 'test.pdf', { type: 'application/pdf' }),
    pageCount: 1,
    currentPage: 1,
    previewUrl: null,
    rasterUrl: null,
    rasterWidth: 1200,
    rasterHeight: 900,
    parsedWalls: [
      { x1: 100, y1: 100, x2: 1100, y2: 100, thickness: 6, source: 'user' },
      { x1: 1100, y1: 100, x2: 1100, y2: 800, thickness: 6, source: 'user' },
      { x1: 1100, y1: 800, x2: 100, y2: 800, thickness: 6, source: 'user' },
      { x1: 100, y1: 800, x2: 100, y2: 100, thickness: 6, source: 'user' },
    ],
    parsedRooms: [],
    parsedOpenings: [],
    parsedText: [],
    parsedSymbols: [],
    parsedAnnotationCandidates: [],
    parseProgress: 100,
    floorNumber: 0,
    status: 'ready',
    scaleMmPerPx: 5,
    scaleNotation: '1:100',
    scaleConfidence: 'parsed',
    uploadedAt: Date.now(),
  }
}

const woodFloor: TracedLine = {
  id: 'wood-floor',
  x1: 100,
  y1: 100,
  x2: 1100,
  y2: 800,
  material: '',
  elementType: 'I-Joist',
  size: '16"',
  level: 0,
}

const originalConfig = { ...useConfigStore.getState() }

afterEach(() => {
  useConfigStore.getState().set(originalConfig)
})

describe('construction build actions', () => {
  it('normal Build 3D leaves the floor shell entirely user-defined', () => {
    useAppStore.setState({
      drawings: [makeDrawing()],
      floorsAreas: [],
      roofAreas: [],
      placedObjects: [],
      buildResult: null,
      constructionDecisions: [],
    })

    useAppStore.getState().buildModel()

    expect(useAppStore.getState().floorsAreas).toEqual([])
    expect(useAppStore.getState().roofAreas).toEqual([])
  })

  it('Build for me preserves a user-selected wood floor instead of adding a slab', () => {
    useConfigStore.getState().set({ buildAutoShell: true })
    useAppStore.setState({
      drawings: [makeDrawing()],
      floorsAreas: [woodFloor],
      roofAreas: [],
      placedObjects: [],
      buildResult: null,
      constructionDecisions: [],
    })

    useAppStore.getState().buildForMe()

    expect(useAppStore.getState().floorsAreas).toEqual([woodFloor])
  })
})
