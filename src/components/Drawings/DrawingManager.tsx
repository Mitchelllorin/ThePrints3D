import { useState, useRef } from 'react'
import { useAppStore } from '../../store/useAppStore'
import type { Drawing, DrawingType } from '../../types'
import ScaleCalibrator from './ScaleCalibrator'
import WallTracer, { WALL_LEGEND_AUTO, WALL_LEGEND_LOW_CONFIDENCE, WALL_COLOR_USER } from './WallTracer'
import WallTypeLegend from '../WallTypeLegend'
import { buildPilotSnapshot, downloadPilotMetricsCsv } from '../../services/pilotMetrics'
import { logEvent } from '../../services/logger'
import styles from './DrawingManager.module.css'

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

export default function DrawingManager() {
  const drawings = useAppStore((s) => s.drawings)
  const removeDrawing = useAppStore((s) => s.removeDrawing)
  const setDrawingType = useAppStore((s) => s.setDrawingType)
  const selectDrawing = useAppStore((s) => s.selectDrawing)
  const selectedDrawingId = useAppStore((s) => s.selectedDrawingId)
  const buildModel = useAppStore((s) => s.buildModel)
  const processDrawing = useAppStore((s) => s.processDrawing)
  const setDrawingScale = useAppStore((s) => s.setDrawingScale)
  const addUserTracedWall = useAppStore((s) => s.addUserTracedWall)
  const clearUserTracedWalls = useAppStore((s) => s.clearUserTracedWalls)

  const [calibratingId, setCalibratingId] = useState<string | null>(null)
  const selected = drawings.find((d) => d.id === selectedDrawingId) ?? null
  const calibrating = drawings.find((d) => d.id === calibratingId) ?? null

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
            {anyPending && !anyProcessing && (
              <button className={styles.processBtn} onClick={processAll} title="Process all unprocessed drawings">
                ⚙ Analyse All
              </button>
            )}
            {anyProcessing && (
              <span className={styles.processingBadge}>⚙ Analysing…</span>
            )}
            <button className={styles.buildBtn} onClick={buildModel}>
              ⬡ Build 3D
            </button>
            <button className={styles.processBtn} onClick={exportPilotMetrics} title="Export pilot metrics CSV">
              ⬇ Export Pilot CSV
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
            onAddUserWall={(wall) => addUserTracedWall(selected.id, wall)}
            onClearUserWalls={() => clearUserTracedWalls(selected.id)}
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
          imageWidth={calibrating.rasterWidth ?? 800}
          imageHeight={calibrating.rasterHeight ?? 600}
          existingMmPerPx={calibrating.scaleMmPerPx}
          onCalibrate={(mmPerPx, notation) => {
            setDrawingScale(calibrating.id, mmPerPx, notation)
            setCalibratingId(null)
          }}
          onClose={() => setCalibratingId(null)}
        />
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
  onAddUserWall: (wall: Drawing['parsedWalls'][number]) => void
  onClearUserWalls: () => void
}

function DrawingPreview({ drawing, onProcess, onCalibrate, onAddUserWall, onClearUserWalls }: PreviewProps) {
  const [scale, setScale] = useState(1)
  const [traceMode, setTraceMode] = useState(false)
  const previewSrc = drawing.rasterUrl ?? drawing.previewUrl
  const lowConfidenceCount = drawing.parsedWalls.filter((w) => (w.detectionConfidence ?? 1) < 0.75).length
  const userTraceCount = drawing.parsedWalls.filter((w) => w.source === 'user').length

  const userTraces = useAppStore((s) => s.userTraces)
  const tracesRedoStack = useAppStore((s) => s.tracesRedoStack)
  const startTraceMode = useAppStore((s) => s.startTraceMode)
  const addTrace = useAppStore((s) => s.addTrace)
  const clearTraces = useAppStore((s) => s.clearTraces)
  const processWithSeeds = useAppStore((s) => s.processWithSeeds)
  const undoTrace = useAppStore((s) => s.undoTrace)
  const redoTrace = useAppStore((s) => s.redoTrace)

  const [smartTrace, setSmartTrace] = useState(false)
  const [activeTrace, setActiveTrace] = useState<[number, number][]>([])
  const [seedsProcessing, setSeedsProcessing] = useState(false)
  const [configOpen, setConfigOpen] = useState(false)
  const [freeform, setFreeform] = useState(false)
  const [imgNatural, setImgNatural] = useState({ w: 800, h: 600 })
  const imgRef = useRef<HTMLImageElement>(null)
  const activeTraceRef = useRef<[number, number][]>([])
  const traceAnchorRef = useRef<[number, number] | null>(null)
  const drawingGuard = useRef(false)
  const lastTapRef = useRef(0)
  const projectWallTypes = useAppStore((s) => s.projectWallTypes)
  const setProjectWallTypes = useAppStore((s) => s.setProjectWallTypes)
  const detectedWallTypes = useAppStore((s) => s.detectedWallTypes)

  const snapSegment = (from: [number, number], to: [number, number]): [number, number] => {
    const dx = to[0] - from[0]
    const dy = to[1] - from[1]
    const angle = Math.abs(Math.atan2(dy, dx) * 180 / Math.PI)
    if (angle >= 45 && angle <= 135) return [from[0], to[1]]
    return [to[0], from[1]]
  }

  const getImgCoords = (e: React.PointerEvent<SVGSVGElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect()
    return [
      ((e.clientX - rect.left) / rect.width) * imgNatural.w,
      ((e.clientY - rect.top) / rect.height) * imgNatural.h,
    ]
  }

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const pt = getImgCoords(e)
    if (freeform) {
      activeTraceRef.current = [pt]
      setActiveTrace([pt])
    } else {
      traceAnchorRef.current = pt
      activeTraceRef.current = [pt, pt]
      setActiveTrace([pt, pt])
    }
    drawingGuard.current = true
    const now = Date.now()
    if (now - lastTapRef.current < 300) {
      setFreeform((v) => !v)
      lastTapRef.current = 0
    } else {
      lastTapRef.current = now
    }
  }

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawingGuard.current) return
    const pt = getImgCoords(e)
    if (freeform) {
      activeTraceRef.current = [...activeTraceRef.current, pt]
      setActiveTrace(activeTraceRef.current)
    } else if (traceAnchorRef.current) {
      activeTraceRef.current = [traceAnchorRef.current, pt]
      setActiveTrace([traceAnchorRef.current, pt])
    }
  }

  const handlePointerUp = () => {
    if (!drawingGuard.current) return
    drawingGuard.current = false
    if (activeTraceRef.current.length >= 2) {
      const pts = activeTraceRef.current
      if (!freeform && traceAnchorRef.current) {
        const snapped = snapSegment(traceAnchorRef.current, pts[pts.length - 1])
        addTrace({ points: [traceAnchorRef.current, snapped], timestamp: Date.now() })
      } else {
        addTrace({ points: pts, timestamp: Date.now() })
      }
    }
    activeTraceRef.current = []
    traceAnchorRef.current = null
    setActiveTrace([])
  }

  const toggleSmartTrace = () => {
    if (smartTrace) {
      clearTraces()
      setSmartTrace(false)
    } else {
      startTraceMode()
      setSmartTrace(true)
    }
  }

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
              <button className={styles.actionBtn} onClick={onCalibrate}>
                📏 Calibrate Scale
              </button>
              <button
                className={`${styles.actionBtn} ${traceMode ? styles.actionBtnActive : ''}`}
                onClick={() => { setTraceMode((v) => !v); if (smartTrace) toggleSmartTrace() }}
              >
                ✍️ Trace Walls
              </button>
              <button
                className={`${styles.traceBtn} ${smartTrace ? styles.traceBtnActive : ''}`}
                onClick={toggleSmartTrace}
              >
                👆 Smart Trace
              </button>
              {userTraceCount > 0 && (
                <button className={styles.actionBtn} onClick={onClearUserWalls}>
                  🧹 Clear Traces ({userTraceCount})
                </button>
              )}
              <button
                className={`${styles.actionBtn} ${configOpen ? styles.actionBtnActive : ''}`}
                onClick={() => setConfigOpen((v) => !v)}
                title="Detection config"
              >
                ⚙ Config
              </button>
              {(smartTrace || userTraces.length > 0) && (
                <span className={styles.traceInfo}>{userTraces.length} trace{userTraces.length !== 1 ? 's' : ''}</span>
              )}
              {(smartTrace || userTraces.length > 0) && (
                <>
                  <button className={styles.traceBtn} onClick={undoTrace} disabled={userTraces.length === 0} title="Undo last trace">
                    ↩
                  </button>
                  <button className={styles.traceBtn} onClick={redoTrace} disabled={tracesRedoStack.length === 0} title="Redo last undone trace">
                    ↪
                  </button>
                </>
              )}
              {smartTrace && userTraces.length >= 2 && (
                <button
                  className={styles.processSeedsBtn}
                  onClick={handleProcessSeeds}
                  disabled={seedsProcessing}
                >
                  {seedsProcessing ? '⚙ Detecting…' : `🔍 Detect (${userTraces.length})`}
                </button>
              )}
            </>
          )}
        </div>

        {drawing.status === 'ready' && drawing.parsedWalls.length > 0 && (
          <div style={{ display: 'flex', gap: 12, marginTop: 6, fontSize: 12, flexWrap: 'wrap' }}>
            <span style={{ color: WALL_LEGEND_AUTO, fontWeight: 500 }}>━ Auto-detected wall</span>
            <span style={{ color: WALL_LEGEND_LOW_CONFIDENCE, fontWeight: 500 }}>╌ Low-confidence wall</span>
            <span style={{ color: WALL_COLOR_USER, fontWeight: 500 }}>━ User-traced wall</span>
          </div>
        )}

        <div className={styles.zoomControls}>
          <button onClick={() => setScale((s) => Math.max(0.25, s - 0.25))}>−</button>
          <span>{Math.round(scale * 100)}%</span>
          <button onClick={() => setScale((s) => Math.min(4, s + 0.25))}>+</button>
          <button onClick={() => setScale(1)}>Reset</button>
        </div>
      </div>

      {drawing.status === 'processing' && (
        <div className={styles.processingBar}>
          <div className={styles.processingFill} style={{ width: `${drawing.parseProgress}%` }} />
          <span className={styles.processingLabel}>Analysing… {drawing.parseProgress}%</span>
        </div>
      )}

      <div className={styles.previewCanvas} style={smartTrace ? { overflow: 'hidden' } : undefined}>
        <div style={{ transform: `scale(${scale})`, transformOrigin: 'top left', transition: 'transform 0.15s', position: 'relative' }}>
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
              <div className={styles.imgZoomOverlay}>
                <button className={styles.zoomBtn} onClick={() => setScale((s) => Math.min(4, s + 0.25))} title="Zoom in">+</button>
                <span className={styles.zoomLabel}>{Math.round(scale * 100)}%</span>
                <button className={styles.zoomBtn} onClick={() => setScale((s) => Math.max(0.25, s - 0.25))} title="Zoom out">−</button>
              </div>
              {drawing.status === 'ready' && !smartTrace && (
                <WallTracer
                  active={traceMode}
                  imageWidth={drawing.rasterWidth ?? 800}
                  imageHeight={drawing.rasterHeight ?? 600}
                  walls={drawing.parsedWalls}
                  onAddWall={onAddUserWall}
                />
              )}
              {smartTrace && imgNatural.w > 0 && (
                <svg
                  viewBox={`0 0 ${imgNatural.w} ${imgNatural.h}`}
                  style={{
                    position: 'absolute', top: 0, left: 0,
                    width: '100%', height: '100%',
                    pointerEvents: 'auto', cursor: 'crosshair',
                    touchAction: 'none',
                    zIndex: 10,
                  }}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onTouchStart={(e) => e.preventDefault()}
                >
                  {!freeform && (
                    <text x={10} y={24} fill="#ffd700" fontSize={14} fontWeight={700} opacity={0.7}>
                      ⬟ Snapping to grid
                    </text>
                  )}
                  {freeform && (
                    <text x={10} y={24} fill="#ff6b6b" fontSize={14} fontWeight={700} opacity={0.7}>
                      ✦ Freeform (double-tap to snap)
                    </text>
                  )}
                  {userTraces.map((trace, i) => {
                    const isSnapped = trace.points.length === 2
                    if (isSnapped) {
                      const [p1, p2] = trace.points
                      return (
                        <line key={i} x1={p1[0]} y1={p1[1]} x2={p2[0]} y2={p2[1]}
                          stroke="#ffd700" strokeWidth={3} strokeLinecap="round" opacity={0.85} />
                      )
                    }
                    return (
                      <polyline key={i} points={trace.points.map(p => `${p[0]},${p[1]}`).join(' ')}
                        fill="none" stroke="#ff6b6b" strokeWidth={3}
                        strokeLinecap="round" strokeLinejoin="round" opacity={0.7} />
                    )
                  })}
                  {!freeform && activeTrace.length === 2 && (
                    <line x1={activeTrace[0][0]} y1={activeTrace[0][1]} x2={activeTrace[1][0]} y2={activeTrace[1][1]}
                      stroke="#ff6b6b" strokeWidth={3} strokeLinecap="round" strokeDasharray="6 3" />
                  )}
                  {freeform && activeTrace.length > 1 && (
                    <polyline points={activeTrace.map(p => `${p[0]},${p[1]}`).join(' ')}
                      fill="none" stroke="#ff6b6b" strokeWidth={3}
                      strokeLinecap="round" strokeLinejoin="round" strokeDasharray="6 3" />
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
      </div>

      {configOpen && (
        <div className={styles.configDrawer}>
          <div className={styles.section}>
            <h4>Wall Types</h4>
            <WallTypeLegend
              types={projectWallTypes}
              onUpdateTypes={setProjectWallTypes}
              detectedIds={detectedWallTypes.map((d) => d.wallType.id)}
            />
          </div>
          <div className={styles.section}>
            <h4>Scale</h4>
            {drawing.scaleMmPerPx ? (
              <label>{drawing.scaleMmPerPx.toFixed(3)} mm/px{drawing.scaleNotation ? ` (${drawing.scaleNotation})` : ''}</label>
            ) : (
              <label>
                Not calibrated
                <button className={styles.actionBtn} onClick={onCalibrate} style={{ marginTop: 4 }}>
                  📏 Calibrate
                </button>
              </label>
            )}
          </div>
          <div className={styles.section}>
            <h4>Detection</h4>
            <label>Edge threshold: {drawing.parseProgress > 0 ? `${drawing.parsedWalls.length} walls` : 'run Analyse'}</label>
          </div>
        </div>
      )}
    </div>
  )
}
