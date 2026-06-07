import { useState, useRef, useEffect, useCallback } from 'react'
import { useAppStore } from '../../store/useAppStore'
import type { Drawing, DrawingType, ScaleConfidence, ParsedWall } from '../../types'
import ScaleCalibrator from './ScaleCalibrator'
import WallTracer, { WALL_LEGEND_AUTO, WALL_LEGEND_LOW_CONFIDENCE, WALL_COLOR_USER } from './WallTracer'
import WallTypePicker from './WallTypePicker'
import ConfirmBubble from './ConfirmBubble'
import SampleDrawingGallery from './SampleDrawingGallery'
import SymbolReferencePanel from './SymbolReferencePanel'
import { buildPilotSnapshot, downloadPilotMetricsCsv } from '../../services/pilotMetrics'
import { logEvent } from '../../services/logger'
import { getWallMemory, setWallFromPreset } from '../../wizard/wallMemory'
import type { WallTypePreset } from '../../types'
import styles from './DrawingManager.module.css'

const WALL_PRESETS: WallTypePreset[] = [
  { id: 'stud-2x4',    label: 'Stud 2×4',    description: 'Timber stud, 90mm', thicknessMm: 90,   category: 'stud',   defaultLoadBearing: false, defaultInternal: true,  color: '#fbbf24' },
  { id: 'stud-2x6',    label: 'Stud 2×6',    description: 'Timber stud, 140mm', thicknessMm: 140,  category: 'stud',   defaultLoadBearing: true,  defaultInternal: false, color: '#f59e0b' },
  { id: 'steel-stud',  label: 'Steel Stud',  description: 'Light-gauge steel', thicknessMm: 92,    category: 'steel',  defaultLoadBearing: false, defaultInternal: true,  color: '#94a3b8' },
  { id: 'steel-ls',    label: 'Steel L/S',   description: 'Heavy-gauge load-bearing steel stud', thicknessMm: 150, category: 'steel', defaultLoadBearing: true,  defaultInternal: false, color: '#64748b' },
  { id: 'block-4',     label: 'Block 4″',    description: 'Concrete block, 100mm', thicknessMm: 100, category: 'block',  defaultLoadBearing: true,  defaultInternal: false, color: '#a78bfa' },
  { id: 'block-6',     label: 'Block 6″',    description: 'Concrete block, 150mm', thicknessMm: 150, category: 'block',  defaultLoadBearing: true,  defaultInternal: false, color: '#8b5cf6' },
  { id: 'block-8',     label: 'Block 8″',    description: 'Concrete block, 200mm', thicknessMm: 200, category: 'block',  defaultLoadBearing: true,  defaultInternal: false, color: '#7c3aed' },
  { id: 'cavity',      label: 'Cavity Wall', description: 'Brick/block cavity, ~300mm', thicknessMm: 300, category: 'other', defaultLoadBearing: true,  defaultInternal: false, color: '#fb923c' },
  { id: 'partition-2', label: 'Partition 2½″', description: 'Light timber, 63mm', thicknessMm: 63,  category: 'stud',   defaultLoadBearing: false, defaultInternal: true,  color: '#fde68a' },
  { id: 'slab-conc',   label: 'Concrete Slab', description: 'Cast in-situ concrete', thicknessMm: 200, category: 'other', defaultLoadBearing: true,  defaultInternal: false, color: '#d4d4d8' },
]

const DRAWING_TYPES: { value: DrawingType; label: string }[] = [
  { value: 'floor-plan', label: 'Floor Plan' },
  { value: 'rcp', label: 'RCP' },
  { value: 'architectural', label: 'Architectural' },
  { value: 'structural', label: 'Structural' },
  { value: 'electrical', label: 'Electrical' },
  { value: 'plumbing', label: 'Plumbing' },
  { value: 'mechanical', label: 'Mechanical / HVAC' },
  { value: 'civil', label: 'Civil' },
  { value: 'other', label: 'Other' },
]

const TYPE_COLORS: Record<DrawingType, string> = {
  'floor-plan': '#38bdf8',
  rcp: '#a78bfa',
  architectural: '#34d399',
  structural: '#94a3b8',
  electrical: '#fbbf24',
  plumbing: '#60a5fa',
  mechanical: '#c084fc',
  civil: '#f97316',
  other: '#64748b',
}

const STATUS_ICON: Record<string, string> = {
  pending: '⏳',
  processing: '⚙',
  ready: '✓',
  error: '✗',
}

const CONFIDENCE_LABEL: Record<ScaleConfidence, string> = {
  parsed: '✓ auto-detected',
  inferred: '~ inferred',
  fallback: '⚠ needs calibration',
}

const CONFIDENCE_CSS: Record<ScaleConfidence, string> = {
  parsed: styles.scaleConfParsed,
  inferred: styles.scaleConfInferred,
  fallback: styles.scaleConfFallback,
}

function ScaleConfBadge({ confidence }: { confidence: ScaleConfidence }) {
  return (
    <span className={`${styles.scaleConfBadge} ${CONFIDENCE_CSS[confidence]}`}>
      {CONFIDENCE_LABEL[confidence]}
    </span>
  )
}

export default function DrawingManager() {
  const drawings = useAppStore((s) => s.drawings)
  const removeDrawing = useAppStore((s) => s.removeDrawing)
  const setDrawingType = useAppStore((s) => s.setDrawingType)
  const selectDrawing = useAppStore((s) => s.selectDrawing)
  const selectedDrawingId = useAppStore((s) => s.selectedDrawingId)
  const buildModel = useAppStore((s) => s.buildModel)
  const processDrawing = useAppStore((s) => s.processDrawing)
  const setDrawingScale = useAppStore((s) => s.setDrawingScale)
  const undoScaleCalibration = useAppStore((s) => s.undoScaleCalibration)
  const addUserTracedWall = useAppStore((s) => s.addUserTracedWall)
  const removeLastUserTracedWall = useAppStore((s) => s.removeLastUserTracedWall)
  const clearUserTracedWalls = useAppStore((s) => s.clearUserTracedWalls)

  const [calibratingId, setCalibratingId] = useState<string | null>(null)
  const [symbolRefOpen, setSymbolRefOpen] = useState(false)
  const [pendingWall, setPendingWall] = useState<{ wall: ParsedWall; drawingId: string; screenPos: { x: number; y: number } } | null>(null)
  const [adjustingWall, setAdjustingWall] = useState<{ wall: ParsedWall; drawingId: string; fromFirstPoint?: boolean } | null>(null)
  const [firstPointSpecArmed, setFirstPointSpecArmed] = useState(false)
  const [continueTraceTick, setContinueTraceTick] = useState(0)
  const selected = drawings.find((d) => d.id === selectedDrawingId) ?? null
  const calibrating = drawings.find((d) => d.id === calibratingId) ?? null

  useEffect(() => {
    setFirstPointSpecArmed(false)
  }, [selectedDrawingId])

  const handleFirstPointPlaced = (pt: { x: number; y: number }) => {
    if (!selected) return
    const userWalls = selected.parsedWalls.filter((w) => w.source === 'user')
    if (userWalls.length > 0 || firstPointSpecArmed) return

    setFirstPointSpecArmed(true)
    setAdjustingWall({
      drawingId: selected.id,
      fromFirstPoint: true,
      wall: {
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
        thickness: 8,
        source: 'user',
        detectionConfidence: 1,
      },
    })
  }

  const getScreenPosForWall = useCallback((midX: number, midY: number, drawing: Drawing): { x: number; y: number } => {
    const el = document.getElementById('preview-canvas-area')
    if (!el) return { x: window.innerWidth / 2 - 100, y: window.innerHeight / 2 - 60 }
    const rect = el.getBoundingClientRect()
    const scaleX = rect.width / (drawing.rasterWidth ?? 800)
    const scaleY = rect.height / (drawing.rasterHeight ?? 600)
    return {
      x: rect.left + midX * scaleX,
      y: rect.top + midY * scaleY - 40,
    }
  }, [])

  const handleRequestConfirm = (wall: ParsedWall, midPoint: { x: number; y: number }) => {
    if (!selected) return
    const userWalls = selected.parsedWalls.filter((w) => w.source === 'user')
    if (userWalls.length === 0 && firstPointSpecArmed) {
      const mem = getWallMemory()
      addUserTracedWall(selected.id, {
        ...wall,
        framingMm: mem.thicknessMm,
        finishedMm: mem.thicknessMm + (mem.isInternal ? 25 : 50),
        wallType: mem.presetId as any,
        isLoadBearing: mem.loadBearing,
        isInternal: mem.isInternal,
        wallHeightMm: mem.wallHeightMm,
        framingSystem: mem.framingSystem,
        studSize: mem.studSize,
        studGauge: mem.studGauge,
        trackType: mem.trackType,
        topPlateCount: mem.topPlateCount,
        bottomPlateCount: mem.bottomPlateCount,
      })
      return
    }

    if (userWalls.length === 0) {
      // First wall — open WallTypePicker directly
      setAdjustingWall({ wall, drawingId: selected.id })
    } else {
      // Subsequent wall — ask "Use same wall type?"
      const screenPos = getScreenPosForWall(midPoint.x, midPoint.y, selected)
      setPendingWall({ wall, drawingId: selected.id, screenPos })
    }
  }

  const handleBubbleConfirm = (wall: ParsedWall) => {
    if (!pendingWall) return
    const mem = getWallMemory()
    addUserTracedWall(pendingWall.drawingId, {
      ...wall,
      framingMm: mem.thicknessMm,
      finishedMm: mem.thicknessMm + (mem.isInternal ? 25 : 50),
      wallType: mem.presetId as any,
      isLoadBearing: mem.loadBearing,
      isInternal: mem.isInternal,
      wallHeightMm: mem.wallHeightMm,
      framingSystem: mem.framingSystem,
      studSize: mem.studSize,
      studGauge: mem.studGauge,
      trackType: mem.trackType,
      topPlateCount: mem.topPlateCount,
      bottomPlateCount: mem.bottomPlateCount,
    })
    setPendingWall(null)
  }

  const handleBubbleAdjust = (wall: ParsedWall) => {
    if (!pendingWall) return
    setAdjustingWall({ wall, drawingId: pendingWall.drawingId })
    setPendingWall(null)
  }

  const handleBubbleCancel = () => {
    setPendingWall(null)
  }

  const handleWallTypeConfirm = (enriched: ParsedWall) => {
    if (adjustingWall) {
      if (adjustingWall.fromFirstPoint) {
        setAdjustingWall(null)
        return
      }
      if (enriched.wallType) {
        const preset = WALL_PRESETS.find((p) => p.id === enriched.wallType)
        if (preset) {
          setWallFromPreset(preset, enriched.isLoadBearing ?? false, enriched.isInternal ?? true)
        }
      }
      addUserTracedWall(adjustingWall.drawingId, enriched)
      setAdjustingWall(null)
    }
  }

  const handleWallTypeContinue = (enriched: ParsedWall) => {
    handleWallTypeConfirm(enriched)
    setContinueTraceTick((t) => t + 1)
  }

  const handleWallTypeDismiss = () => {
    setAdjustingWall(null)
  }

  const processAll = () => {
    for (const d of drawings) {
      if (d.status === 'pending') processDrawing(d.id)
    }
  }

  const exportPilotMetrics = () => {
    const snapshot = buildPilotSnapshot(drawings)
    downloadPilotMetricsCsv([snapshot])
    logEvent('pilot.metrics.exported', {
      drawingCount: drawings.length,
      readyCount: drawings.filter((d) => d.status === 'ready').length,
    })
  }

  const anyPending = drawings.some((d) => d.status === 'pending')
  const anyProcessing = drawings.some((d) => d.status === 'processing')
  const readyCount = drawings.filter((d) => d.status === 'ready').length
  const uncalibrated = drawings.filter((d) => d.scaleMmPerPx == null)
  const firstUncalibrated = uncalibrated[0] ?? null

  return (
    <div className={styles.page}>
      <div className={styles.list}>
        <div className={styles.listHeader}>
          <h2 className={styles.listTitle}>Drawing Set ({drawings.length})</h2>
          <div className={styles.listActions}>
            <SampleDrawingGallery />
            {anyPending && !anyProcessing && (
              <button className={styles.processBtn} onClick={processAll} title="Process all unprocessed drawings">
                ⚙ Analyse All
              </button>
            )}
            {anyProcessing && (
              <span className={styles.processingBadge}>⚙ Analysing…</span>
            )}
            <button className={styles.buildBtn} onClick={buildModel} disabled={readyCount === 0} title={readyCount === 0 ? 'Analyse drawings first' : 'Build 3D model from analysed drawings'}>
              ⬡ Build 3D
            </button>
            <button className={styles.processBtn} onClick={exportPilotMetrics} title="Export pilot metrics CSV">
              ⬇ Export Pilot CSV
            </button>
            <button
              className={styles.processBtn}
              onClick={() => setSymbolRefOpen(true)}
              title="View floor plan symbol reference"
            >
              📐 Symbols
            </button>
          </div>
        </div>

        {firstUncalibrated && (
          <div
            style={{
              margin: '12px 0',
              padding: '12px 14px',
              borderRadius: 10,
              background: 'linear-gradient(90deg, rgba(251,191,36,0.12), rgba(251,191,36,0.04))',
              border: '1px solid rgba(251,191,36,0.35)',
              color: '#fde68a',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              fontSize: 14,
            }}
          >
            <span>
              <strong>⚠️ {uncalibrated.length} drawing{uncalibrated.length !== 1 ? 's' : ''} need scale calibration</strong>
              <span style={{ opacity: 0.8 }}> — measurements & 3D dimensions will be wrong without it.</span>
            </span>
            <button
              onClick={() => {
                if (firstUncalibrated.id !== selectedDrawingId) selectDrawing(firstUncalibrated.id)
                setCalibratingId(firstUncalibrated.id)
              }}
              style={{
                background: '#fbbf24',
                color: '#0b0f1a',
                border: 'none',
                padding: '8px 14px',
                borderRadius: 8,
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                fontSize: 13,
              }}
            >
              📏 Calibrate now →
            </button>
          </div>
        )}

        {readyCount > 0 && (
          <div className={styles.readySummary}>
            {readyCount} drawing{readyCount !== 1 ? 's' : ''} analysed — {drawings.reduce((n, d) => n + d.parsedWalls.length, 0)} wall segments detected
            {(() => {
              const totals = drawings.reduce(
                (acc, d) => {
                  const s = d.lineClassificationStats
                  if (!s) return acc
                  acc.dimension += s.dimension
                  acc.dashed += s.dashed
                  acc.dotted += s.dotted
                  acc.leader += s.leader
                  acc.unknown += s.unknown
                  return acc
                },
                { dimension: 0, dashed: 0, dotted: 0, leader: 0, unknown: 0 },
              )
              const filteredTotal = totals.dimension + totals.dashed + totals.dotted + totals.leader + totals.unknown
              if (filteredTotal === 0) return null
              return (
                <span style={{ display: 'block', marginTop: 6, fontSize: 12, opacity: 0.85 }}>
                  Filtered out:{' '}
                  {totals.dimension > 0 && <span style={{ marginRight: 8 }}>{totals.dimension} dimension</span>}
                  {totals.dashed > 0 && <span style={{ marginRight: 8 }}>{totals.dashed} dashed</span>}
                  {totals.dotted > 0 && <span style={{ marginRight: 8 }}>{totals.dotted} dotted/overhead</span>}
                  {totals.leader > 0 && <span style={{ marginRight: 8 }}>{totals.leader} leader/short</span>}
                  {totals.unknown > 0 && <span style={{ marginRight: 8 }}>{totals.unknown} unclassified</span>}
                </span>
              )
            })()}
          </div>
        )}

        <div className={styles.cards}>
          {drawings.map((d) => (
            <DrawingCard
              key={d.id}
              drawing={d}
              isSelected={d.id === selectedDrawingId}
              onSelect={() => selectDrawing(d.id === selectedDrawingId ? null : d.id)}
              onRemove={() => removeDrawing(d.id)}
              onTypeChange={(type) => setDrawingType(d.id, type)}
              onProcess={() => processDrawing(d.id)}
            />
          ))}
        </div>
      </div>

      <div className={styles.preview}>
        {selected ? (
          <DrawingPreview
            drawing={selected}
            onProcess={() => processDrawing(selected.id)}
            onCalibrate={() => setCalibratingId(selected.id)}
            onAddUserWall={() => {}}
            onFirstPointPlaced={handleFirstPointPlaced}
            onRequestConfirm={handleRequestConfirm}
            onClearUserWalls={() => clearUserTracedWalls(selected.id)}
            onUndoUserWall={() => removeLastUserTracedWall(selected.id)}
            onUndoScale={() => undoScaleCalibration(selected.id)}
            continueTraceTick={continueTraceTick}
          />
        ) : (
          <div className={styles.noSelection}>
            <span>👆</span>
            <p>Select a drawing to preview it</p>
          </div>
        )}
      </div>

      {calibrating && (
        <ScaleCalibrator
          imageUrl={calibrating.rasterUrl ?? calibrating.previewUrl ?? ''}
          imageWidth={calibrating.rasterWidth ?? 1200}
          imageHeight={calibrating.rasterHeight ?? 900}
          existingMmPerPx={calibrating.scaleMmPerPx}
          onCalibrate={(mmPerPx, notation) => {
            setDrawingScale(calibrating.id, mmPerPx, notation, 'parsed')
            setCalibratingId(null)
          }}
          onClose={() => setCalibratingId(null)}
        />
      )}

      {pendingWall && (
        <ConfirmBubble
          wall={pendingWall.wall}
          position={pendingWall.screenPos}
          onConfirm={handleBubbleConfirm}
          onAdjust={handleBubbleAdjust}
          onCancel={handleBubbleCancel}
        />
      )}

      {adjustingWall && (
        <WallTypePicker
          wall={adjustingWall.wall}
          position={{ x: window.innerWidth / 2 - 160, y: window.innerHeight / 2 - 180 }}
          onConfirm={handleWallTypeConfirm}
          onDismiss={handleWallTypeDismiss}
          onContinueDrawing={handleWallTypeContinue}
        />
      )}

      {symbolRefOpen && (
        <SymbolReferencePanel onClose={() => setSymbolRefOpen(false)} />
      )}
    </div>
  )
}

interface CardProps {
  drawing: Drawing
  isSelected: boolean
  onSelect: () => void
  onRemove: () => void
  onTypeChange: (type: DrawingType) => void
  onProcess: () => void
}

function DrawingCard({ drawing, isSelected, onSelect, onRemove, onTypeChange, onProcess }: CardProps) {
  return (
    <div
      className={`${styles.card} ${isSelected ? styles.cardSelected : ''}`}
      onClick={onSelect}
    >
      <div
        className={styles.cardThumb}
        style={{ borderLeftColor: TYPE_COLORS[drawing.type] }}
      >
        {(drawing.rasterUrl ?? drawing.previewUrl) && (
          <img src={drawing.rasterUrl ?? drawing.previewUrl!} alt={drawing.name} className={styles.thumb} />
        )}
        <span
          className={`${styles.statusDot} ${styles['status_' + drawing.status]}`}
          title={drawing.status}
        >
          {STATUS_ICON[drawing.status]}
        </span>
      </div>

      <div className={styles.cardBody}>
        <p className={styles.cardName} title={drawing.name}>
          {drawing.name}
        </p>

        <select
          className={styles.typeSelect}
          value={drawing.type}
          onChange={(e) => {
            e.stopPropagation()
            onTypeChange(e.target.value as DrawingType)
          }}
          onClick={(e) => e.stopPropagation()}
          style={{ borderColor: TYPE_COLORS[drawing.type] + '66' }}
        >
          {DRAWING_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>

        {drawing.status === 'processing' && (
          <div className={styles.progressBar}>
            <div className={styles.progressFill} style={{ width: `${drawing.parseProgress}%` }} />
          </div>
        )}

        {drawing.status === 'ready' && drawing.parsedWalls.length > 0 && (
          <p className={styles.wallCount}>{drawing.parsedWalls.length} walls · {drawing.scaleNotation ?? 'uncalibrated'}</p>
        )}
        {drawing.status === 'ready' && drawing.scaleConfidence === 'fallback' && (
          <p className={styles.cardFallbackWarn}>⚠ Scale unknown</p>
        )}
      </div>

      <div className={styles.cardActions}>
        {drawing.status === 'pending' && (
          <button
            className={styles.processBtn2}
            onClick={(e) => { e.stopPropagation(); onProcess() }}
            title="Analyse drawing"
          >
            ⚙
          </button>
        )}
        <button
          className={styles.removeBtn}
          onClick={(e) => { e.stopPropagation(); onRemove() }}
          title="Remove drawing"
        >
          ✕
        </button>
      </div>
    </div>
  )
}

interface PreviewProps {
  drawing: Drawing
  onProcess: () => void
  onCalibrate: () => void
  onAddUserWall: (wall: ParsedWall) => void
  onFirstPointPlaced?: (point: { x: number; y: number }) => void
  onRequestConfirm?: (wall: ParsedWall, midPoint: { x: number; y: number }) => void
  onClearUserWalls: () => void
  onUndoUserWall: () => void
  onUndoScale: () => void
  continueTraceTick?: number
}

function DrawingPreview({ drawing, onProcess, onCalibrate, onAddUserWall, onFirstPointPlaced, onRequestConfirm, onClearUserWalls, onUndoUserWall, onUndoScale, continueTraceTick }: PreviewProps) {
  const [scale, setScale] = useState(1)
  const [panX, setPanX] = useState(0)
  const [panY, setPanY] = useState(0)
  const [traceMode, setTraceMode] = useState(false)
  const [traceSnapToAngles, setTraceSnapToAngles] = useState(true)
  const previewSrc = drawing.rasterUrl ?? drawing.previewUrl
  const lowConfidenceCount = drawing.parsedWalls.filter((w) => (w.detectionConfidence ?? 1) < 0.75).length
  const userTraceCount = drawing.parsedWalls.filter((w) => w.source === 'user').length
  const doorCount = drawing.parsedOpenings.filter((o) => o.type === 'door').length
  const windowCount = drawing.parsedOpenings.filter((o) => o.type === 'window').length
  const unknownOpeningCount = drawing.parsedOpenings.filter((o) => o.type === 'unknown').length

  const userTraces = useAppStore((s) => s.userTraces)
  const startTraceMode = useAppStore((s) => s.startTraceMode)
  const addTrace = useAppStore((s) => s.addTrace)
  const clearTraces = useAppStore((s) => s.clearTraces)
  const processWithSeeds = useAppStore((s) => s.processWithSeeds)

  const [smartTrace, setSmartTrace] = useState(false)
  const [activeTrace, setActiveTrace] = useState<[number, number][]>([])
  const [seedsProcessing, setSeedsProcessing] = useState(false)
  const [imgNatural, setImgNatural] = useState({ w: 800, h: 600 })
  const imgRef = useRef<HTMLImageElement>(null)
  const activeTraceRef = useRef<[number, number][]>([])
  const drawingGuard = useRef(false)
  const hasUsableSeedTrace = userTraces.some((t) => t.points.length >= 8)
  const touchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map())
  const pinchRef = useRef<{ dist: number; cx: number; cy: number; scale: number; px: number; py: number } | null>(null)

  const getImgCoords = (e: React.PointerEvent<SVGSVGElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect()
    return [
      ((e.clientX - rect.left) / rect.width) * imgNatural.w,
      ((e.clientY - rect.top) / rect.height) * imgNatural.h,
    ]
  }

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const pt = getImgCoords(e)
    activeTraceRef.current = [pt]
    setActiveTrace([pt])
    drawingGuard.current = true
  }

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawingGuard.current) return
    const pt = getImgCoords(e)
    activeTraceRef.current = [...activeTraceRef.current, pt]
    setActiveTrace(activeTraceRef.current)
  }

  const handlePointerUp = () => {
    if (!drawingGuard.current) return
    drawingGuard.current = false
    if (activeTraceRef.current.length >= 2) {
      addTrace({ points: activeTraceRef.current, timestamp: Date.now() })
    }
    activeTraceRef.current = []
    setActiveTrace([])
  }

  const disableSmartTrace = () => {
    clearTraces()
    setSmartTrace(false)
    drawingGuard.current = false
    activeTraceRef.current = []
    setActiveTrace([])
  }

  const toggleSmartTrace = () => {
    if (smartTrace) {
      disableSmartTrace()
      return
    }
    startTraceMode()
    setTraceMode(false)
    setSmartTrace(true)
  }

  const toggleManualTrace = () => {
    setTraceMode((v) => {
      const next = !v
      if (next && smartTrace) disableSmartTrace()
      return next
    })
  }

  const prevContinueTickRef = useRef(0)
  useEffect(() => {
    if (continueTraceTick !== undefined && continueTraceTick !== prevContinueTickRef.current && continueTraceTick > 0) {
      prevContinueTickRef.current = continueTraceTick
      setTraceMode(true)
    }
  }, [continueTraceTick])

  // Multi-touch gesture handling for pinch-to-zoom and two-finger pan
  const scaleRef = useRef(scale)
  scaleRef.current = scale
  const panRef = useRef({ x: panX, y: panY })
  panRef.current = { x: panX, y: panY }
  useEffect(() => {
    const el = document.getElementById('preview-canvas-area')
    if (!el) return
    const onTouchStart = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i]
        touchPointsRef.current.set(t.identifier, { x: t.clientX, y: t.clientY })
      }
      if (touchPointsRef.current.size >= 2) {
        e.preventDefault()
        const pts = Array.from(touchPointsRef.current.values())
        const dx = pts[0].x - pts[1].x, dy = pts[0].y - pts[1].y
        const dist = Math.sqrt(dx * dx + dy * dy)
        pinchRef.current = { dist, cx: (pts[0].x + pts[1].x) / 2, cy: (pts[0].y + pts[1].y) / 2, scale: scaleRef.current, px: panRef.current.x, py: panRef.current.y }
      }
    }
    const onTouchMove = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i]
        touchPointsRef.current.set(t.identifier, { x: t.clientX, y: t.clientY })
      }
      if (touchPointsRef.current.size >= 2) {
        e.preventDefault()
        const p = pinchRef.current
        if (!p) return
        const pts = Array.from(touchPointsRef.current.values())
        const dx = pts[0].x - pts[1].x, dy = pts[0].y - pts[1].y
        const dist = Math.sqrt(dx * dx + dy * dy)
        const ratio = dist / p.dist
        const mx = (pts[0].x + pts[1].x) / 2
        const my = (pts[0].y + pts[1].y) / 2
        setScale(() => Math.max(0.25, Math.min(6, p.scale * ratio)))
        setPanX(() => p.px + (mx - p.cx))
        setPanY(() => p.py + (my - p.cy))
      }
    }
    const onTouchEnd = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        touchPointsRef.current.delete(e.changedTouches[i].identifier)
      }
      if (touchPointsRef.current.size < 2) pinchRef.current = null
    }
    el.addEventListener('touchstart', onTouchStart, { passive: false })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    el.addEventListener('touchcancel', onTouchEnd)
    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [])

  const handleProcessSeeds = async () => {
    setSeedsProcessing(true)
    await processWithSeeds(drawing.id)
    setSeedsProcessing(false)
  }

  return (
    <div className={styles.previewInner}>
      <div className={styles.previewHeader}>
        <h3 className={styles.previewTitle}>{drawing.name}</h3>
        <div className={styles.previewMeta}>
          <span
            className={styles.typeBadge}
            style={{ background: TYPE_COLORS[drawing.type] + '22', color: TYPE_COLORS[drawing.type] }}
          >
            {DRAWING_TYPES.find((t) => t.value === drawing.type)?.label}
          </span>
          {drawing.floorNumber !== null && (
            <span className={styles.floorBadge}>
              {drawing.floorNumber === 0 ? 'Ground' : drawing.floorNumber < 0 ? 'Basement' : `Level ${drawing.floorNumber}`}
            </span>
          )}
        </div>

        <div className={styles.previewActions}>
          {drawing.status === 'pending' && (
            <button className={styles.actionBtn} onClick={onProcess}>
              ⚙ Analyse
            </button>
          )}
          {drawing.status === 'ready' && (
            <>
              <button className={styles.actionBtn} onClick={() => { setTraceMode(false); onCalibrate() }}>
                📏 Calibrate Scale
              </button>
              {drawing.scaleConfidence === 'fallback' && (
                <span className={`${styles.scaleConfBadge} ${styles.scaleConfFallback}`}>
                  ⚠ scale needed
                </span>
              )}
              <button
                className={`${styles.actionBtn} ${traceMode ? styles.actionBtnActive : ''}`}
                onClick={toggleManualTrace}
              >
                ✍️ Trace Walls
              </button>
              <button
                className={`${styles.actionBtn} ${traceMode && !traceSnapToAngles ? styles.actionBtnActive : ''}`}
                onClick={() => setTraceSnapToAngles((v) => !v)}
                title={traceSnapToAngles ? 'Angle snap is ON (45°/90°). Click for free-angle drawing.' : 'Free-angle drawing is ON. Click to re-enable angle snap.'}
              >
                {traceSnapToAngles ? '🧲 Snap' : '〰️ Free Angle'}
              </button>
              <button
                className={`${styles.traceBtn} ${smartTrace ? styles.traceBtnActive : ''}`}
                onClick={toggleSmartTrace}
              >
                👆 SMART Trace
              </button>
              {userTraceCount > 0 && (
                <button className={styles.actionBtn} onClick={onClearUserWalls}>
                  🧹 Clear Traces ({userTraceCount})
                </button>
              )}
              {smartTrace && (
                <span className={styles.traceInfo}>{userTraces.length} trace{userTraces.length !== 1 ? 's' : ''}</span>
              )}
              {smartTrace && hasUsableSeedTrace && (
                <button
                  className={styles.processSeedsBtn}
                  onClick={handleProcessSeeds}
                  disabled={seedsProcessing}
                >
                  {seedsProcessing ? '⚙ Detecting…' : `🔍 Smart Refine (${userTraces.length})`}
                </button>
              )}
            </>
          )}
        </div>
        {smartTrace && (
          <div style={{ marginTop: 6, fontSize: 12, color: '#cbd5e1' }}>
            Draw at least one clear trace over a key wall run, then use Smart Refine to re-run seeded detection.
            {!hasUsableSeedTrace && ' Keep tracing until at least one stroke is long enough.'}
          </div>
        )}

        {drawing.status === 'ready' && drawing.parsedWalls.length > 0 && (
          <div style={{ display: 'flex', gap: 12, marginTop: 6, fontSize: 12, flexWrap: 'wrap' }}>
            <span style={{ color: WALL_LEGEND_AUTO, fontWeight: 500 }}>━ Auto-detected wall</span>
            <span style={{ color: WALL_LEGEND_LOW_CONFIDENCE, fontWeight: 500 }}>╌ Low-confidence wall</span>
            <span style={{ color: WALL_COLOR_USER, fontWeight: 500 }}>━ User-traced wall</span>
          </div>
        )}

        <div className={styles.zoomControls}>
          <button onClick={() => setScale((s) => Math.max(0.25, s - 0.25))} title="Zoom out">−</button>
          <input
            type="range"
            min={25}
            max={400}
            value={Math.round(scale * 100)}
            onChange={(e) => setScale(parseInt(e.target.value) / 100)}
            style={{ width: 80, accentColor: '#38bdf8' }}
          />
          <span>{Math.round(scale * 100)}%</span>
          <button onClick={() => setScale((s) => Math.min(4, s + 0.25))} title="Zoom in">+</button>
          <button onClick={() => { setScale(1); setPanX(0); setPanY(0) }} title="Reset view">⟲</button>
          {drawing._prevScaleMmPerPx !== undefined && (
            <button onClick={onUndoScale} className={styles.undoBtn} title="Undo scale calibration">
              ↩ Scale
            </button>
          )}
          {userTraceCount > 0 && (
            <button onClick={onUndoUserWall} className={styles.undoBtn} title="Undo last traced wall">
              ↩ Undo Trace
            </button>
          )}
        </div>
      </div>

      {drawing.status === 'processing' && (
        <div className={styles.processingBar}>
          <div className={styles.processingFill} style={{ width: `${drawing.parseProgress}%` }} />
          <span className={styles.processingLabel}>Analysing… {drawing.parseProgress}%</span>
        </div>
      )}

      <div
        id="preview-canvas-area"
        className={styles.previewCanvas}
        style={{ touchAction: 'none' }}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault()
            const delta = -e.deltaY * 0.002
            setScale((s) => Math.max(0.25, Math.min(6, s * (1 + delta))))
          }
        }}
      >
        <div style={{ transform: `translate(${panX}px, ${panY}px) scale(${scale})`, transformOrigin: 'top left', transition: 'transform 0.15s', position: 'relative' }}>
          {previewSrc ? (
            <div className={styles.previewImgWrap}>
              <img
                ref={imgRef}
                src={previewSrc}
                alt={drawing.name}
                className={styles.previewImg}
                draggable={false}
                onLoad={(e) => setImgNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              />
              {drawing.status === 'ready' && !smartTrace && (
                <WallTracer
                  active={traceMode}
                  imageWidth={drawing.rasterWidth ?? 800}
                  imageHeight={drawing.rasterHeight ?? 600}
                  walls={drawing.parsedWalls}
                  snapToAngles={traceSnapToAngles}
                  onFirstPointPlaced={onFirstPointPlaced}
                  onAddWall={onAddUserWall}
                  onRequestConfirm={onRequestConfirm}
                />
              )}
              {smartTrace && imgNatural.w > 0 && (
                <svg
                  viewBox={`0 0 ${imgNatural.w} ${imgNatural.h}`}
                  className={styles.smartTraceOverlay}
                  style={{
                    position: 'absolute', top: 0, left: 0,
                    width: '100%', height: '100%',
                    pointerEvents: 'auto', cursor: 'crosshair',
                    zIndex: 10,
                  }}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                >
                  {userTraces.map((trace, i) => (
                    <polyline
                      key={i}
                      points={trace.points.map(p => `${p[0]},${p[1]}`).join(' ')}
                      fill="none" stroke="#ffd700" strokeWidth={5}
                      strokeLinecap="round" strokeLinejoin="round" opacity={0.8}
                    />
                  ))}
                  {activeTrace.length > 1 && (
                    <polyline
                      points={activeTrace.map(p => `${p[0]},${p[1]}`).join(' ')}
                      fill="none" stroke="#ff6b6b" strokeWidth={5}
                      strokeLinecap="round" strokeLinejoin="round" strokeDasharray="8 4"
                    />
                  )}
                </svg>
              )}
            </div>
          ) : (
            <div className={styles.noPreview}>
              <p>Preview loading…</p>
            </div>
          )}
        </div>
      </div>

      <div className={styles.scaleInfo}>
        <span>📏</span>
        {drawing.scaleNotation ? (
          <>
            <span>Scale: <strong>{drawing.scaleNotation}</strong></span>
            {drawing.scaleMmPerPx && (
              <span className={styles.hint}> · {drawing.scaleMmPerPx.toFixed(3)} mm/px</span>
            )}
            {drawing.scaleConfidence && (
              <ScaleConfBadge confidence={drawing.scaleConfidence} />
            )}
          </>
        ) : (
          <span className={styles.hint}>
            Scale not detected — {drawing.status === 'ready'
              ? 'click "Calibrate Scale" to set it manually'
              : 'analyse the drawing first'}
          </span>
        )}
        {drawing.parsedWalls.length > 0 && (
          <span className={styles.wallBadge}>{drawing.parsedWalls.length} walls detected</span>
        )}
        {lowConfidenceCount > 0 && (
          <span className={styles.confidenceBadge}>
            ⚠ {lowConfidenceCount} low-confidence wall{lowConfidenceCount !== 1 ? 's' : ''}
          </span>
        )}
        {drawing.status === 'ready' && (
          <>
            <span className={styles.wallBadge}>
              🧠 Semantic: {drawing.parsedRooms.length} room{drawing.parsedRooms.length !== 1 ? 's' : ''}, {drawing.parsedOpenings.length} opening{drawing.parsedOpenings.length !== 1 ? 's' : ''}
            </span>
            {(doorCount + windowCount + unknownOpeningCount) > 0 && (
              <span className={styles.wallBadge}>
                🚪 {doorCount} door{doorCount !== 1 ? 's' : ''} · 🪟 {windowCount} window{windowCount !== 1 ? 's' : ''}
                {unknownOpeningCount > 0 ? ` · ❓ ${unknownOpeningCount} unknown` : ''}
              </span>
            )}
          </>
        )}
      </div>
    </div>
  )
}
