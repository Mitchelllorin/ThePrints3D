import { useState } from 'react'
import type { ParsedWall, WallTypePreset } from '../../types'
import { getWallMemory, setWallMemory } from '../../wizard/wallMemory'
import {
  WALL_FRAMING_SYSTEMS,
  WALL_GAUGE_OPTIONS,
  WALL_HEIGHT_OPTIONS,
  WALL_SIZE_OPTIONS,
  WALL_TRACK_OPTIONS,
} from '../../data/wallSpecLibrary'
import styles from './WallTypePicker.module.css'

const STORAGE_KEY = 'blueprint3d-wall-preset'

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

interface WallTypePickerProps {
  wall: ParsedWall
  position: { x: number; y: number }
  onConfirm: (wall: ParsedWall) => void
  onDismiss: () => void
  onContinueDrawing?: (wall: ParsedWall) => void
}

const CATEGORY_LABELS: Record<string, string> = {
  stud: 'Timber Stud',
  steel: 'Steel',
  block: 'Block / Masonry',
  other: 'Other',
}

export default function WallTypePicker({ wall, position, onConfirm, onDismiss, onContinueDrawing }: WallTypePickerProps) {
  const memory = getWallMemory()
  const lastPresetId = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : memory.presetId
  const defaultPreset = WALL_PRESETS.find((p) => p.id === lastPresetId) ?? WALL_PRESETS[0]
  const [selectedPreset, setSelectedPreset] = useState<WallTypePreset>(defaultPreset)
  const [customMm, setCustomMm] = useState('')
  const [showCustom, setShowCustom] = useState(false)
  const [loadBearing, setLoadBearing] = useState(memory.loadBearing)
  const [isInternal, setIsInternal] = useState(memory.isInternal)
  const [showFullList, setShowFullList] = useState(false)
  const [wallHeightMm, setWallHeightMm] = useState(String(memory.wallHeightMm))
  const [framingSystem, setFramingSystem] = useState<ParsedWall['framingSystem']>(memory.framingSystem)
  const [studSize, setStudSize] = useState(memory.studSize)
  const [studGauge, setStudGauge] = useState(memory.studGauge)
  const [trackType, setTrackType] = useState(memory.trackType)
  const [topPlateCount, setTopPlateCount] = useState(memory.topPlateCount)
  const [bottomPlateCount, setBottomPlateCount] = useState(memory.bottomPlateCount)

  const handlePresetSelect = (p: WallTypePreset) => {
    setSelectedPreset(p)
    setLoadBearing(p.defaultLoadBearing)
    setIsInternal(p.defaultInternal)
    setShowCustom(false)
    localStorage.setItem(STORAGE_KEY, p.id)
  }

  const wallThicknessMm = showCustom ? parseFloat(customMm) || selectedPreset.thicknessMm : selectedPreset.thicknessMm
  const resolvedWallHeightMm = parseFloat(wallHeightMm) || 2743
  const filteredSizes = WALL_SIZE_OPTIONS.filter((o) => o.family === framingSystem || o.family === 'other')
  const filteredGauges = WALL_GAUGE_OPTIONS.filter((o) => o.family === framingSystem || o.family === 'other')
  const filteredTracks = WALL_TRACK_OPTIONS.filter((o) => o.family === framingSystem || o.family === 'other')

  const buildEnrichedWall = (): ParsedWall => ({
    ...wall,
    framingMm: wallThicknessMm,
    finishedMm: wallThicknessMm + (isInternal ? 25 : 50),
    wallType: selectedPreset.id as any,
    isLoadBearing: loadBearing,
    isInternal,
    wallHeightMm: resolvedWallHeightMm,
    framingSystem,
    studSize,
    studGauge,
    trackType,
    topPlateCount,
    bottomPlateCount,
  })

  const persistWallSpec = () => {
    setWallMemory({
      thicknessMm: wallThicknessMm,
      presetId: selectedPreset.id,
      loadBearing,
      isInternal,
      wallHeightMm: resolvedWallHeightMm,
      framingSystem: framingSystem ?? 'other',
      studSize,
      studGauge,
      trackType,
      topPlateCount,
      bottomPlateCount,
    })
  }

  const handleConfirm = () => {
    persistWallSpec()
    onConfirm(buildEnrichedWall())
  }

  const categories = [...new Set(WALL_PRESETS.map(p => p.category))] as string[]

  const quickPresets = WALL_PRESETS.slice(0, 5)

  return (
    <div className={styles.overlay} onClick={onDismiss}>
      <div
        className={styles.picker}
        style={{ left: Math.min(position.x, window.innerWidth - 340), top: Math.min(position.y, window.innerHeight - 420) }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.header}>
          <span className={styles.title}>Wall Type</span>
          <div className={styles.toggles}>
            <button
              className={`${styles.toggle} ${loadBearing ? styles.toggleActive : ''}`}
              onClick={() => setLoadBearing(!loadBearing)}
            >
              {loadBearing ? '⬛' : '⬜'} Load-bearing
            </button>
            <button
              className={`${styles.toggle} ${isInternal ? styles.toggleActive : ''}`}
              onClick={() => setIsInternal(!isInternal)}
            >
              {isInternal ? '⬛' : '⬜'} Internal
            </button>
          </div>
        </div>

        {/* Quick picks — top 5 most common */}
        <div className={styles.quickRow}>
          {quickPresets.map((p) => (
            <button
              key={p.id}
              className={`${styles.quickBtn} ${selectedPreset.id === p.id && !showCustom ? styles.quickBtnActive : ''}`}
              style={{ '--accent': p.color } as React.CSSProperties}
              onClick={() => handlePresetSelect(p)}
              title={p.description}
            >
              {p.label}
            </button>
          ))}
        </div>

        {showFullList && (
          <div className={styles.fullList}>
            {categories.map((cat) => (
              <div key={cat} className={styles.categoryGroup}>
                <div className={styles.categoryLabel}>{CATEGORY_LABELS[cat]}</div>
                <div className={styles.categoryRow}>
                  {WALL_PRESETS.filter(p => p.category === cat).map((p) => (
                    <button
                      key={p.id}
                      className={`${styles.presetBtn} ${selectedPreset.id === p.id && !showCustom ? styles.presetBtnActive : ''}`}
                      style={{ '--accent': p.color } as React.CSSProperties}
                      onClick={() => handlePresetSelect(p)}
                    >
                      <span className={styles.presetLabel}>{p.label}</span>
                      <span className={styles.presetDesc}>{p.description}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        <button className={styles.showMoreBtn} onClick={() => setShowFullList(!showFullList)}>
          {showFullList ? '▲ Show less' : '▼ Show all types'}
        </button>

        {/* Custom thickness */}
        <div className={styles.customRow}>
          <label className={styles.customLabel}>
            <input type="checkbox" checked={showCustom} onChange={() => setShowCustom(!showCustom)} />
            Custom thickness
          </label>
          {showCustom && (
            <div className={styles.customInputRow}>
              <input
                className={styles.customInput}
                type="number"
                value={customMm}
                placeholder={String(selectedPreset.thicknessMm)}
                onChange={(e) => setCustomMm(e.target.value)}
                min={10}
                max={600}
              />
              <span className={styles.customUnit}>mm</span>
            </div>
          )}
        </div>

        <div className={styles.customRow}>
          <label className={styles.customLabel}>Wall Height (mm)</label>
          <div className={styles.customInputRow}>
            <select className={styles.customInput} value={wallHeightMm} onChange={(e) => setWallHeightMm(e.target.value)}>
              {WALL_HEIGHT_OPTIONS.map((o) => (
                <option key={o.id} value={o.mm}>{o.label}</option>
              ))}
              <option value={wallHeightMm}>Custom: {resolvedWallHeightMm} mm</option>
            </select>
            <span className={styles.customUnit}>mm</span>
          </div>
        </div>

        <div className={styles.customRow}>
          <label className={styles.customLabel}>Framing System</label>
          <select className={styles.customInput} value={framingSystem ?? 'other'} onChange={(e) => setFramingSystem(e.target.value as ParsedWall['framingSystem'])}>
            {WALL_FRAMING_SYSTEMS.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </div>

        <div className={styles.customRow}>
          <label className={styles.customLabel}>Stud Size</label>
          <select className={styles.customInput} value={studSize} onChange={(e) => setStudSize(e.target.value)}>
            {filteredSizes.map((o) => (
              <option key={o.id} value={o.label}>{o.label}</option>
            ))}
          </select>
        </div>

        <div className={styles.customRow}>
          <label className={styles.customLabel}>Stud Gauge</label>
          <select className={styles.customInput} value={studGauge} onChange={(e) => setStudGauge(e.target.value)}>
            {filteredGauges.map((o) => (
              <option key={o.id} value={o.label}>{o.label}</option>
            ))}
          </select>
        </div>

        <div className={styles.customRow}>
          <label className={styles.customLabel}>Track Type</label>
          <select className={styles.customInput} value={trackType} onChange={(e) => setTrackType(e.target.value)}>
            {filteredTracks.map((o) => (
              <option key={o.id} value={o.label}>{o.label}</option>
            ))}
          </select>
        </div>

        <div className={styles.customRow}>
          <label className={styles.customLabel}>Top / Bottom Plates</label>
          <div className={styles.customInputRow}>
            <select className={styles.customInput} value={topPlateCount} onChange={(e) => setTopPlateCount(parseInt(e.target.value, 10))}>
              <option value={1}>Top: 1</option>
              <option value={2}>Top: 2</option>
            </select>
            <select className={styles.customInput} value={bottomPlateCount} onChange={(e) => setBottomPlateCount(parseInt(e.target.value, 10))}>
              <option value={1}>Bottom: 1</option>
              <option value={2}>Bottom: 2</option>
            </select>
          </div>
        </div>

        {showCustom && customMm && (
          <div className={styles.preview}>
            {customMm}mm wall • {loadBearing ? 'Load-bearing' : 'Non-load-bearing'} • {isInternal ? 'Internal' : 'External'}
          </div>
        )}

        <div className={styles.actions}>
          <button className={styles.confirmBtn} onClick={handleConfirm}>
            ✓ Apply
          </button>
          <button className={styles.continueBtn} onClick={() => {
            persistWallSpec()
            onContinueDrawing?.(buildEnrichedWall())
          }}>
            ✓ Apply & Continue Drawing
          </button>
          <button className={styles.dismissBtn} onClick={onDismiss}>
            ✕ Skip
          </button>
        </div>
      </div>
    </div>
  )
}
