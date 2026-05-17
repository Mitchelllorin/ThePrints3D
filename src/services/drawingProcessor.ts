import { rasterizeFile } from './pdfRasterizer'
import { inferFloorNumber } from './sheetParser'
import { deriveScaleFromNotation } from './scaleParser'
import { inferDiscipline, shouldDetectWalls } from './sheetDiscipline'
import { extractRooms } from './roomExtractor'
import { detectOpenings } from './openingDetector'
import { detectWallsIntegrated } from './integratedDetector'
import type { Drawing, UserTrace, WallType } from '../types'
import type { DrywallConfig } from './wallTypeClassifier'

export type DrawingPatch = Partial<Drawing>

/**
 * Full processing pipeline for a single drawing.
 * Resolves with a patch to apply to the Drawing in the store.
 *
 * @param drywall Drywall configuration assumed when converting finished →
 *                framing thickness.
 * @param userTraces Optional user-drawn traces to guide detection.
 * @param wallTypes Optional project wall types for classification.
 */
export async function processDrawing(
  drawing: Drawing,
  onProgress: (pct: number) => void,
  drywall: DrywallConfig = 'single-layer',
  userTraces: UserTrace[] = [],
  wallTypes: WallType[] = [],
): Promise<DrawingPatch> {
  try {
    let lastProgress = 0
    const setProgress = (pct: number) => {
      const next = Math.max(lastProgress, Math.min(100, Math.round(pct)))
      lastProgress = next
      onProgress(next)
    }

    // 1. Rasterize
    const raster = await rasterizeFile(drawing.file, (p) => setProgress(p * 0.8))

    // 2. Discipline gate — skip wall detection on M/E/P/C/L/F/T sheets where
    //    "thick parallels" are ducts/pipes/conduit, not walls.
    const discipline = inferDiscipline(drawing.name)
    if (!shouldDetectWalls(discipline)) {
      setProgress(100)
      return {
        status: 'ready',
        rasterUrl: raster.blobUrl,
        rasterWidth: raster.width,
        rasterHeight: raster.height,
        pageCount: raster.pageCount,
        parsedWalls: [],
        parsedRooms: [],
        parsedOpenings: [],
        parseProgress: 100,
        scaleNotation: raster.scaleNotation ?? drawing.scaleNotation,
        scaleMmPerPx: drawing.scaleMmPerPx,
        floorNumber: inferFloorNumber(drawing.name) ?? drawing.floorNumber,
      }
    }

    // 3. Derive scale from notation if available
    setProgress(80)
    let scaleMmPerPx: number | null = null
    if (raster.scaleNotation) {
      scaleMmPerPx = deriveScaleFromNotation(raster.scaleNotation)
    }
    const effectiveScale = scaleMmPerPx ?? drawing.scaleMmPerPx

    // 4. Integrated detection: ensemble of heuristic + AI + seed-guided
    setProgress(82)
    const integrated = await detectWallsIntegrated(raster.imageData, {
      drywall,
      userTraces,
      wallTypes,
      scaleMmPerPx: effectiveScale,
    })
    const walls = integrated.walls
    setProgress(92)

    // 5. Extract enclosed room regions from the rasterized image
    const rooms = extractRooms(raster.imageData, {
      scaleMmPerPx: effectiveScale,
    })

    // 6. Detect door/window openings as gaps between co-linear wall segments
    const openings = detectOpenings(walls, {
      scaleMmPerPx: effectiveScale,
    })

    // 7. Floor number from filename
    const floorNumber = inferFloorNumber(drawing.name)

    setProgress(100)

    return {
      status: 'ready',
      rasterUrl: raster.blobUrl,
      rasterWidth: raster.width,
      rasterHeight: raster.height,
      pageCount: raster.pageCount,
      parsedWalls: walls,
      parsedRooms: rooms,
      parsedOpenings: openings,
      parseProgress: 100,
      scaleNotation: raster.scaleNotation ?? drawing.scaleNotation,
      scaleMmPerPx: effectiveScale,
      floorNumber: floorNumber ?? drawing.floorNumber,
    }
  } catch (err) {
    return {
      status: 'error',
      errorMessage: err instanceof Error ? err.message : 'Processing failed',
      parseProgress: 0,
    }
  }
}
