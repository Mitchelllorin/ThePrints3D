import { fireSeparationOf } from '../../services/isolateView'
import { undoLastWallOfRun } from '../../services/runUndo'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import FloorBar from './FloorBar'
import { ROOF_SNOW_OPTIONS, DEFAULT_ROOF_SNOW_KPA } from '../../services/rafterSizing'
import ArenaMark from './ArenaMark'
import { readTesterUnlock } from '../../services/testerCodes'
import { useIsPro } from '../Pro/usePro'
import CameraCapture from '../Upload/CameraCapture'
import WallCalibrationPanel from '../Drawings/WallCalibrationPanel'
import DetectedWallsPanel from './DetectedWallsPanel'
import ProjectLibrary from '../Projects/ProjectLibrary'
import SaveStatus from './SaveStatus'
import IncomingJobNote from './IncomingJobNote'
import { startCeilingsWorkflow } from './ceilingsWorkflow'
import WallSizePicker from '../Framing/WallSizePicker'
import { wallKindsFor } from '../../data/wallKinds'
import { listPresetDefinitions, presetStair, type PresetDifficulty } from '../../services/presetDrawings'
import { overlayPixelToWorld } from '../../services/wallFramingPlan'
import { skipReading } from '../../services/drawingProcessor'
import type { BuildingType } from '../../onboarding/types'
import { convertValue, convertLength, type ConverterKind, type ConverterUnit, type LengthFormat } from '../../services/unitConverter'
import ModelViewer from '../Viewer3D/ModelViewer'
import TakeoffContent from '../Viewer3D/TakeoffPanel'
import InferencePrompt from '../Viewer3D/InferencePrompt'
import TopIcons from './TopIcons'
import EdgeDrawer from './EdgeDrawer'
import RailCascade from './RailCascade'
import { FAMILY_ARENA_TOGGLE } from './arenaToggle'
import TutorialCoach from './TutorialCoach'
import Logo3DBadge from './Logo3DBadge'
import AnnotationPanel from '../Annotations/AnnotationPanel'
import AskAI from './AskAI'
import DescribeIt, { DescribeNote } from '../Describe/DescribeIt'
import StudioCredit from './StudioCredit'
import { versionLabel } from '../../services/appVersion'
import { useSelectionEdit } from '../Viewer3D/selectionEdit'
import { planViewCamera } from '../../services/builtScene'
import UpgradeSheet from '../Pro/UpgradeSheet'
import ProSection from '../Pro/ProSection'
import { markToured } from '../../onboarding/firstRun'
import { sharePicture } from '../../services/sharePicture'
import { solveStair, stairIssues, stairMaterialOf, stairShapeFromSubtype, STAIR_MATERIALS } from '../../services/stairs'
import { getCatalogItem } from '../../data/objectCatalog'
import { objectsLikeThis, wallsLikeThis } from '../../services/typical'
import { doorStyle, isHinged } from '../../services/doorStyle'
import { handLabel } from '../../services/doorSwing'
import { sheetSizeText } from '../../services/calibrationCheck'
import { useAppStore } from '../../store/useAppStore'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import { HEATING_SYSTEMS, type HeatingType } from '../../services/tradeRules'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { useConfigStore, type ActiveUnit, type StudSpacingIn } from '../../store/useConfigStore'
import styles from './WorkspaceLayout.module.css'
import { GRAPHICS_LEVELS, resolveLevel, type GraphicsLevel } from '../../lib/graphics/levels'
import { useGraphics } from '../../lib/graphics/store'

/** Edit rail steps. One tap = one of these, and one undo entry. */
const ROT_STEP = Math.PI / 12   // 15°
const STRETCH_STEP = 1.05       // ±5% per tap

// ── Reusable setting controls (module scope: stable component identities) ─────
function Slider({ label, val, min, max, step, unit = '', onChange }: {
  label: string; val: number; min: number; max: number; step: number; unit?: string
  onChange: (v: number) => void
}) {
  return (
    <label className={styles.settingRow}>
      <span className={styles.settingLabel}>{label}</span>
      <input type="range" min={min} max={max} step={step} value={val}
        onChange={(e) => onChange(Number(e.target.value))} className={styles.settingSlider} />
      <span className={styles.settingVal}>{val}{unit}</span>
    </label>
  )
}


function Toggle({ label, val, onChange }: { label: string; val: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={styles.settingRow} style={{ cursor: 'pointer' }}>
      <span className={styles.settingLabel}>{label}</span>
      <input type="checkbox" checked={val} onChange={(e) => onChange(e.target.checked)} style={{ accentColor: 'var(--bp-accent, #38bdf8)', width: 22, height: 22, flexShrink: 0 }} />
      <span className={styles.settingVal}>{val ? 'On' : 'Off'}</span>
    </label>
  )
}

/** Three-or-so mutually exclusive options in the same row idiom as Toggle.
 *  The label sits on its own line and the options share the full width under
 *  it, each a 48px target: four of them in a row beside a 90px label came out
 *  as 11px words in 20px boxes. */
function Choice<T extends string>({ label, val, opts, onChange }: {
  label: string; val: T; opts: { v: T; text: string }[]; onChange: (v: T) => void
}) {
  return (
    <div className={styles.choiceRow} role="group" aria-label={label}>
      <span className={styles.settingLabel}>{label}</span>
      <div className={styles.choiceOpts}>
        {opts.map((o) => (
          <button
            key={o.v}
            type="button"
            onClick={() => onChange(o.v)}
            aria-pressed={val === o.v}
            className={`${styles.choiceBtn} ${val === o.v ? styles.choiceBtnOn : ''}`}
          >
            {o.text}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * Settings → Graphics: the same four choices, in the same words, as
 * CircuiTry3D and AutoMotive3D (lib/graphics/levels). Takes effect at once.
 */
function GraphicsChoice() {
  const level = useGraphics((s) => s.level)
  const setLevel = useGraphics((s) => s.setLevel)
  const autoName = GRAPHICS_LEVELS.find((l) => l.id === resolveLevel('auto'))?.label ?? ''
  const hint = GRAPHICS_LEVELS.find((l) => l.id === level)?.hint ?? ''
  return (
    <>
      <Choice<GraphicsLevel>
        label="Picture"
        val={level}
        opts={GRAPHICS_LEVELS.map((l) => ({ v: l.id, text: l.label }))}
        onChange={setLevel}
      />
      <p className={styles.sectionNote}>{hint}. On this device Auto means {autoName}.</p>
    </>
  )
}

function ColorRow({ label, val, onChange }: { label: string; val: string; onChange: (v: string) => void }) {
  return (
    <label className={styles.settingRow}>
      <span className={styles.settingLabel}>{label}</span>
      <input type="color" value={val} onChange={(e) => onChange(e.target.value)} className={styles.settingColor} />
      <span className={styles.settingVal}>{val}</span>
    </label>
  )
}

function Select({ label, val, options, onChange }: {
  label: string; val: string; options: Array<{ value: string; label: string }>
  onChange: (v: string) => void
}) {
  return (
    <label className={styles.settingRow}>
      <span className={styles.settingLabel}>{label}</span>
      <select className={styles.settingSelect} value={val} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )
}

/**
 * CollapsibleSection — the standard retractable toggle-tab pattern (the same
 * single-open toggle the Settings/Presets tab strip uses): click the header to
 * expand the section, click again (or open another) to retract it. Every
 * settings category is rendered through this so the panel stays uniform.
 */
function CollapsibleSection({ id, title, openId, setOpenId, children }: {
  id: string; title: string; openId: string | null
  setOpenId: (id: string | null) => void; children: ReactNode
}) {
  const open = openId === id
  return (
    <div className={styles.collapsible}>
      <button
        type="button"
        className={`${styles.collapsibleHeader} ${open ? styles.collapsibleHeaderOpen : ''}`}
        onClick={() => setOpenId(open ? null : id)}
      >
        <span className={styles.collapsibleCaret}>{open ? '▾' : '▸'}</span>
        <span className={styles.collapsibleTitle}>{title}</span>
      </button>
      {open && <div className={styles.collapsibleBody}>{children}</div>}
    </div>
  )
}

const LENGTH_FORMAT_OPTIONS: Array<{ value: LengthFormat; label: string }> = [
  { value: 'ft-in',      label: 'Feet-inches (4\' 5")' },
  { value: 'ft-in-frac', label: 'Feet-inches 1/16"' },
  { value: 'decimal',    label: 'Decimal (active unit)' },
]

const UNIT_OPTIONS: Array<{ value: ActiveUnit; label: string }> = [
  { value: 'mm', label: 'Millimetres (mm)' },
  { value: 'cm', label: 'Centimetres (cm)' },
  { value: 'm', label: 'Metres (m)' },
  { value: 'in', label: 'Inches (in)' },
  { value: 'ft', label: 'Feet (ft)' },
]

// Systems exposed in the Explode section's per-system offset multipliers.
const EXPLODE_SYSTEMS: Array<{ key: string; label: string }> = [
  { key: 'framing', label: 'Framing' },
  { key: 'walls', label: 'Walls' },
  { key: 'floors', label: 'Floors' },
  { key: 'roof', label: 'Roof' },
  { key: 'doors-windows', label: 'Openings' },
  { key: 'structure', label: 'Structure' },
  { key: 'mep', label: 'MEP' },
  { key: 'ceiling', label: 'Ceiling' },
  { key: 'foundation', label: 'Foundation' },
]

const STEEL_WIDTH_OPTIONS = [
  { value: '1-5/8', label: '1-5/8"' },
  { value: '2-1/2', label: '2-1/2"' },
  { value: '3-1/2', label: '3-1/2"' },
  { value: '3-5/8', label: '3-5/8" (interior)' },
  { value: '6', label: '6"' },
  { value: '8', label: '8"' },
]

const STEEL_GAUGE_OPTIONS = [
  { value: '25', label: '25 ga (interior)' },
  { value: '20', label: '20 ga' },
  { value: '18', label: '18 ga (load-bearing)' },
  { value: '16', label: '16 ga' },
  { value: '12', label: '12 ga (heavy)' },
]

const STEEL_TRACK_OPTIONS = [
  { value: 'shallow', label: 'Shallow' },
  { value: 'deep', label: 'Deep' },
  { value: 'slotted', label: 'Slotted / deflection' },
  { value: 'double', label: 'Legacy double-track' },
]

const BUILD_TYPE_OPTIONS: Array<{ value: BuildingType; label: string }> = [
  { value: 'residential-single', label: 'Residential (single)' },
  { value: 'residential-multi', label: 'Residential (multi)' },
  { value: 'commercial', label: 'Commercial' },
  { value: 'industrial', label: 'Industrial' },
  { value: 'institutional', label: 'Institutional' },
  { value: 'unknown', label: 'Unknown' },
]

// ── Settings panel content ───────────────────────────────────────────────────
function SettingsContent() {
  const ui = useUISettingsStore()
  const setUI = useUISettingsStore((x) => x.set)
  const cfg = useConfigStore()
  const setCfg = useConfigStore((x) => x.set)
  const previewMode = useAppStore((x) => x.previewMode)
  const setPreviewMode = useAppStore((x) => x.setPreviewMode)
  const isPro = useAppStore((x) => x.isPro)   // titles the Pro section

  // Single-open accordion, matching the panel tab strip's toggle behaviour.
  const [openId, setOpenId] = useState<string | null>(null)
  const hasWalls = useAppStore((x) => {
    const d = x.drawings.find((dr) => dr.id === x.floorplanOverlay.drawingId) ?? x.drawings[0]
    return (d?.parsedWalls?.length ?? 0) > 0
  })

  return (
    <div className={styles.settingsBody}>
      {/* FOUR GROUPS, NOT TWENTY LOOSE ROWS. Decisions about the building come
          first, then how much the app does for you, then how it looks, then the
          account. Each setting has one home: the old top-bar Display Settings
          modal (a second copy of the colours and grid) was never mounted and is
          gone, and Steel now shows inside Framing only on a steel job. */}
      {/* ON THE MODEL — first, open, never folded away. Mitchell, 12 Dec 2026:
          could not find how to turn the nameplates off with his boss watching;
          the dial was four taps deep under Look → Model labels. The part you
          pick still reads out in full, so Off still names what you are
          working on. */}
      <p className={styles.settingsGroup}>On the model</p>
      <Choice
        label="Nameplates"
        val={String(ui.nameplateTier) as '0' | '1' | '2' | '3'}
        opts={[
          { v: '0' as const, text: 'Off' },
          { v: '1' as const, text: 'Name' },
          { v: '2' as const, text: 'Name + size' },
          { v: '3' as const, text: 'Full' },
        ]}
        onChange={(v) => setUI({ nameplateTier: Number(v) as 0 | 1 | 2 | 3 })}
      />

      <p className={styles.settingsGroup}>This job</p>
      <CollapsibleSection id="units" title="Units & calibration" openId={openId} setOpenId={setOpenId}>
        <Select label="Active unit" val={cfg.activeUnit} options={UNIT_OPTIONS} onChange={(v) => setCfg({ activeUnit: v as ActiveUnit })} />
        <Select label="Format" val={cfg.lengthFormat} options={LENGTH_FORMAT_OPTIONS} onChange={(v) => setCfg({ lengthFormat: v as LengthFormat })} />
      </CollapsibleSection>

      <CollapsibleSection id="framing" title="Framing" openId={openId} setOpenId={setOpenId}>
        <Select label="Material" val={cfg.framingMaterial} options={[{ value: 'wood', label: 'Wood' }, { value: 'steel', label: 'Steel (CFS)' }]} onChange={(v) => setCfg({ framingMaterial: v as 'wood' | 'steel' })} />
        <Select label="Stud spacing" val={String(cfg.studSpacingIn)} options={[{ value: '16', label: '16" OC' }, { value: '24', label: '24" OC' }, { value: '8', label: '8" OC' }]} onChange={(v) => setCfg({ studSpacingIn: Number(v) as StudSpacingIn })} />
        {/* WALL SIZES, a row per kind of wall, each with as many sizes as
            the job uses (Mitchell, 16 Dec 2026). The first is what a new wall
            of that kind gets; the rest swap in with one tap on the wall.
            Replaces Wall depth, Outside walls and Inside walls. Describe It
            sets these too. Only the kinds the job has show. */}
        <WallSizePicker
          kinds={wallKindsFor(cfg.buildType === 'residential-multi' ? 'multi' : cfg.buildType === 'residential-single' ? 'house' : 'other', { garage: true })}
          sizes={cfg.wallSizes}
          material={cfg.framingMaterial}
          onChange={(wallSizes) => setCfg({ wallSizes })}
        />
        <Select label="Corner" val={cfg.cornerType} options={[{ value: 'three-stud', label: 'Three-stud' }, { value: 'california', label: 'California (2-stud)' }]} onChange={(v) => setCfg({ cornerType: v as 'three-stud' | 'california' })} />
        {/* STEEL. Its own section used to show on every wood job too: five
            settings that did nothing unless the material was steel. They show
            here, under Material, only when it is. */}
        {cfg.framingMaterial === 'steel' && (
          <>
          <Select label="Width" val={cfg.steelWidth} options={STEEL_WIDTH_OPTIONS} onChange={(v) => setCfg({ steelWidth: v as typeof cfg.steelWidth })} />
          <Select label="Gauge" val={cfg.steelGauge} options={STEEL_GAUGE_OPTIONS} onChange={(v) => setCfg({ steelGauge: v as typeof cfg.steelGauge })} />
          <Select label="Top track" val={cfg.steelTrackTop} options={STEEL_TRACK_OPTIONS} onChange={(v) => setCfg({ steelTrackTop: v as typeof cfg.steelTrackTop })} />
          <Select label="Bottom track" val={cfg.steelTrackBottom} options={STEEL_TRACK_OPTIONS} onChange={(v) => setCfg({ steelTrackBottom: v as typeof cfg.steelTrackBottom })} />
          <Slider label="Deflection gap" val={cfg.steelDeflectionGapMm} min={0} max={40} step={1} unit="mm" onChange={(v) => setCfg({ steelDeflectionGapMm: v })} />
          </>
        )}
      </CollapsibleSection>

      {/* CEILINGS & BULKHEADS. The heights a new room and a new bulkhead start
          at, and the one button that opens the workflow: plan view, tap a room,
          set its ceiling, hang a bulkhead along a wall, Done. A room's own
          height and its bulkheads' size are then set on the room itself. */}
      <CollapsibleSection id="ceilings" title="Ceilings & bulkheads" openId={openId} setOpenId={setOpenId}>
        {/* Ceiling height, not "floor height": it is the height walls frame to,
            and it drives the model (see useSceneConfig). 7ft to 13ft — a
            residential 8ft default sits near the bottom. */}
        <Slider label="Ceiling height" val={cfg.ceilingHeightM ?? 2.44} min={1.8} max={6.1} step={0.05} unit="m" onChange={(v) => setCfg({ ceilingHeightM: v })} />
        <Slider label="New bulkhead drop" val={cfg.bulkheadDropIn} min={4} max={24} step={1} unit={'"'} onChange={(v) => setCfg({ bulkheadDropIn: v })} />
        <Slider label="New bulkhead depth" val={cfg.bulkheadDepthIn} min={12} max={48} step={1} unit={'"'} onChange={(v) => setCfg({ bulkheadDepthIn: v })} />
        <button className={styles.specBtn} onClick={() => { startCeilingsWorkflow() }} disabled={!hasWalls}>
          ▭ Frame a ceiling or bulkhead
        </button>
        {!hasWalls && <p className={styles.sectionNote}>Draw or open a plan with walls first. Ceilings hang off the walls of a room.</p>}
      </CollapsibleSection>

      <CollapsibleSection id="roof" title="Roof" openId={openId} setOpenId={setOpenId}>
        <Slider label="Eave / soffit overhang" val={cfg.roofOverhangIn} min={0} max={36} step={1} unit={'"'} onChange={(v) => setCfg({ roofOverhangIn: v })} />
        {/* ROOF SNOW LOAD sizes the rafters: each value is a column of the NBC
            rafter span table (services/rafterSizing). */}
        <Select label="Roof snow load" val={(cfg.roofSnowKPa ?? DEFAULT_ROOF_SNOW_KPA).toFixed(1)} options={ROOF_SNOW_OPTIONS} onChange={(v) => setCfg({ roofSnowKPa: Number(v) })} />
        <p className={styles.sectionNote}>Sizes the rafters. Surrey is 1.6 kPa (ground snow 2.4 plus rain 0.3), framed to 2.0.</p>
      </CollapsibleSection>

      {/* HEATING DECIDES WHICH TRADE OWNS THE WORK, so it belongs with the
          build decisions and not buried in an HVAC panel. Only forced air has
          ducts; baseboard is electrical, in-floor is plumbing. It also has to
          be answered BEFORE devices are placed — a baseboard under a window
          displaces the receptacle that would otherwise go there. */}
      <CollapsibleSection id="heating" title="Heating" openId={openId} setOpenId={setOpenId}>
        {(Object.keys(HEATING_SYSTEMS) as HeatingType[]).map((key) => (
          <button
            key={key}
            className={`${styles.specBtn} ${ui.heatingType === key ? styles.specBtnOn : ''}`}
            onClick={() => setUI({ heatingType: key })}
            aria-pressed={ui.heatingType === key}
          >
            {HEATING_SYSTEMS[key].label}
          </button>
        ))}
        <p className={styles.sectionNote}>{HEATING_SYSTEMS[ui.heatingType].note}</p>
      </CollapsibleSection>

      <CollapsibleSection id="trades" title="Plumbing / Electrical" openId={openId} setOpenId={setOpenId}>
        <Select label="Pipe length" val={String(cfg.pipeStickLengthFt)} options={[{ value: '10', label: "10 ft" }, { value: '12', label: "12 ft" }]} onChange={(v) => setCfg({ pipeStickLengthFt: Number(v) as 10 | 12 })} />
      </CollapsibleSection>

      <CollapsibleSection id="build" title="Build & build help" openId={openId} setOpenId={setOpenId}>
        <Select label="Type" val={cfg.buildType} options={BUILD_TYPE_OPTIONS} onChange={(v) => setCfg({ buildType: v as BuildingType })} />
        <Toggle label="Auto framing" val={cfg.buildAutoEnableFraming} onChange={(v) => setCfg({ buildAutoEnableFraming: v })} />
        <Toggle label="Auto shell (slab → fascia)" val={cfg.buildAutoShell} onChange={(v) => setCfg({ buildAutoShell: v })} />
        <Toggle label="Graph paper when drawing" val={cfg.graphPaper} onChange={(v) => setCfg({ graphPaper: v })} />

        {/* HOW MUCH THE BUILD DOES FOR YOU.
            These are settings rather than one baked-in behaviour because there is
            no single right answer: tracing every wall is the point of the app for
            one person and busywork for the next, and which one you are changes
            with the job. Defaults are the helpful end; both switches turn off. */}
        <Toggle
          label="Presets: trace it yourself"
          val={ui.presetMode === 'practice'}
          onChange={(v) => setUI({ presetMode: v ? 'practice' : 'ready' })}
        />
        {/* The same question, for the sheet somebody actually opened. Detection
            on a photo or a marked-up print comes back wrong often enough that
            the walls in the way are worse than none — and with no way to say so,
            tracing over them means fighting them on every tap. On, nothing
            detected is framed and the model is only what you draw. */}
        <Toggle
          label="Imports: trace it yourself"
          val={ui.traceOwnWalls}
          onChange={(v) => setUI({ traceOwnWalls: v })}
        />
      </CollapsibleSection>

      <p className={styles.settingsGroup}>Helpers</p>
      {/* WALL DETECTION — the dial for "it is picking up everything, not just
          walls". The panel was written, wired to the store, given six sliders
          with real hints and reset buttons — and imported by nothing, so the
          one control that answers the commonest complaint about the detector
          had no door. Inline here rather than as its own modal: it is a tool
          you use WHILE looking at the plan it tunes, and a centred dialog
          covers the very thing you are judging. */}
      <CollapsibleSection id="detect" title="Wall detection" openId={openId} setOpenId={setOpenId}>
        <WallCalibrationPanel inline />
      </CollapsibleSection>

      <CollapsibleSection id="preview" title="Preview" openId={openId} setOpenId={setOpenId}>
        <Toggle label="Sample room" val={previewMode} onChange={setPreviewMode} />
      </CollapsibleSection>

      <CollapsibleSection id="explode" title="Explode" openId={openId} setOpenId={setOpenId}>
        <Slider label="Speed" val={cfg.explodeSpeed} min={0.5} max={12} step={0.5} onChange={(v) => setCfg({ explodeSpeed: v })} />
        {/* Ceiling raised 3× → 8×. The old top end was not enough separation to
            read a wall assembly apart at full explode — layers still overlapped
            at the point they were meant to be most legible. The default is
            unchanged, so this only adds room at the far end for anyone who
            wants it. */}
        <Slider label="Spread" val={cfg.explodeSpread} min={0} max={8} step={0.1} unit="×" onChange={(v) => setCfg({ explodeSpread: v })} />
        {EXPLODE_SYSTEMS.map((sys) => (
          <Slider
            key={sys.key}
            label={sys.label}
            val={cfg.explodeSystemMultipliers[sys.key] ?? 1}
            min={0}
            max={3}
            step={0.1}
            unit="×"
            onChange={(v) => setCfg({ explodeSystemMultipliers: { ...cfg.explodeSystemMultipliers, [sys.key]: v } })}
          />
        ))}
      </CollapsibleSection>

      <p className={styles.settingsGroup}>Look</p>
      <CollapsibleSection id="graphics" title="Graphics" openId={openId} setOpenId={setOpenId}>
        <GraphicsChoice />
      </CollapsibleSection>
      <CollapsibleSection id="appearance" title="Panels & text" openId={openId} setOpenId={setOpenId}>
        <Slider label="Panel opacity" val={Math.round(ui.panelOpacity * 100)} min={0} max={100} step={1} unit="%"
          onChange={(v) => setUI({ topbarOpacity: v / 100, sidebarOpacity: v / 100, panelOpacity: v / 100 })} />
        <ColorRow label="Panel background" val={ui.panelColor} onChange={(v) => setUI({ panelColor: v })} />
        <ColorRow label="Text — normal" val={ui.textColor} onChange={(v) => setUI({ textColor: v })} />
        <ColorRow label="Text — dim / hints" val={ui.textColorDim} onChange={(v) => setUI({ textColorDim: v })} />
        <ColorRow label="Selected / highlight" val={ui.accentColor} onChange={(v) => setUI({ accentColor: v })} />
      </CollapsibleSection>

      <CollapsibleSection id="labels" title="Model labels" openId={openId} setOpenId={setOpenId}>
        <ColorRow label="Label colour" val={ui.labelColor} onChange={(v) => setUI({ labelColor: v })} />
        <Slider label="Label size" val={Math.round(ui.labelScale * 100)} min={50} max={200} step={5} unit="%"
          onChange={(v) => setUI({ labelScale: v / 100 })} />
        <p className={styles.sectionNote}>Nameplates on or off: top of Settings, or Names on the rail.</p>
      </CollapsibleSection>

      <CollapsibleSection id="lighting" title="Lighting & background" openId={openId} setOpenId={setOpenId}>
        <ColorRow label="Background" val={ui.bgColor} onChange={(v) => setUI({ bgColor: v })} />
        <Slider label="Brightness" val={Math.round(ui.dirIntensity * 100)} min={0} max={300} step={5} unit="%"
          onChange={(v) => setUI({ dirIntensity: v / 100 })} />
        <Slider label="Ambient fill" val={Math.round(ui.ambientIntensity * 100)} min={0} max={300} step={5} unit="%"
          onChange={(v) => setUI({ ambientIntensity: v / 100 })} />
        <ColorRow label="Light colour" val={ui.lightColor} onChange={(v) => setUI({ lightColor: v })} />
      </CollapsibleSection>

      <CollapsibleSection id="grid" title="3D grid" openId={openId} setOpenId={setOpenId}>
        <Toggle label="Visible" val={ui.gridVisible} onChange={(v) => setUI({ gridVisible: v })} />
        <ColorRow label="Color" val={ui.gridColor} onChange={(v) => setUI({ gridColor: v })} />
        <Slider label="Opacity" val={Math.round(ui.gridOpacity * 100)} min={0} max={100} step={1} unit="%" onChange={(v) => setUI({ gridOpacity: v / 100 })} />
        <Slider label="Cell size" val={ui.gridCellSize} min={0.5} max={10} step={0.5} unit="m" onChange={(v) => setUI({ gridCellSize: v })} />
      </CollapsibleSection>

      <CollapsibleSection id="wordmark" title="3D wordmark" openId={openId} setOpenId={setOpenId}>
        <Toggle label="Visible" val={ui.logo3DVisible} onChange={(v) => setUI({ logo3DVisible: v })} />
        <Toggle label="Motion" val={ui.logo3DAnimated} onChange={(v) => setUI({ logo3DAnimated: v })} />
        <Slider label="Opacity" val={Math.round(ui.logo3DOpacity * 100)} min={0} max={100} step={1} unit="%" onChange={(v) => setUI({ logo3DOpacity: v / 100 })} />
        <Slider label="Speed" val={ui.logo3DFloatSpeed} min={0} max={5} step={0.1} onChange={(v) => setUI({ logo3DFloatSpeed: v })} />
        <Slider label="Bounce" val={ui.logo3DFloatHeight} min={0} max={2} step={0.05} unit="m" onChange={(v) => setUI({ logo3DFloatHeight: v })} />
      </CollapsibleSection>

      <p className={styles.settingsGroup}>Account</p>
      {/* PROJECTS — saving a job, which was not possible at all. projectStorage
          persists the drawings INCLUDING the raw file blobs to IndexedDB, and
          ProjectLibrary is a complete save/list/load UI for it — imported by
          nothing, so an uploaded print died on reload. On a job site that is not
          a missing feature, it is losing your work. */}
      <CollapsibleSection id="projects" title="Jobs — save & load" openId={openId} setOpenId={setOpenId}>
        <ProjectLibrary inline />
      </CollapsibleSection>

      {/* PRO — the state of the unlock, and the way back to it after a reinstall
          or a new phone. Restore has to be findable without buying anything to
          find it, which is why it sits here rather than only inside the upgrade
          sheet: someone who has already paid should never be shown a price. */}
      <CollapsibleSection id="pro" title={isPro || readTesterUnlock() ? 'Pro — unlocked' : 'Pro'} openId={openId} setOpenId={setOpenId}>
        <ProSection />
      </CollapsibleSection>

      {/* Sheathing, barrier, cladding and board USED to live here. They are not
          settings — they are decisions about the building, and they belong in the
          Build drawer with Floors, Framing and Roof. See FinishesPanel. */}
    </div>
  )
}

// ── Preset panel content ───────────────────────────────────────────────────
/**
 * THE CHOICE COMES AFTER THE PICK, NOT BEFORE IT.
 *
 * A preset used to be one button whose behaviour came from a switch buried in
 * Settings, so tapping "Two-Bed Bungalow" did one of two completely different
 * things depending on a setting almost nobody had found. Putting both verbs on
 * every chip fixed that and created a worse problem: three presets x two verbs
 * is six buttons offering two distinct actions, stacked in a column, on the
 * first screen anybody sees. Six buttons that are really two.
 *
 * So the panel asks one question at a time. Three names — the actual choice,
 * which plan. Pick one and it asks the only remaining question, once: do you
 * want it built, or do you want to trace it. Two buttons instead of six, and
 * nobody has to read the same pair of words three times to find the difference
 * between the rows.
 *
 * The Settings toggle stays as the default for the entry points that cannot
 * ask (the drawer's Load Preset, the empty-workspace auto-load), so this is
 * still a choice added rather than one moved.
 */
function PresetPanel({ onLoad }: { onLoad: (presetId: PresetDifficulty, practice: boolean) => void }) {
  const [picked, setPicked] = useState<PresetDifficulty | null>(null)
  const presets = listPresetDefinitions()
  const chosen = presets.find((p) => p.id === picked)

  if (chosen) {
    return (
      <div className={styles.presetList}>
        <div className={styles.presetCard}>
          <span className={styles.presetName}>{chosen.name}</span>
          <span className={styles.presetActions}>
            <button
              className={styles.presetBtn}
              onClick={() => onLoad(chosen.id, false)}
              title="Load it already built — walls, openings and shell in place"
            >
              Show it built
            </button>
            <button
              className={styles.presetBtn}
              onClick={() => onLoad(chosen.id, true)}
              title="Load the plan only, and trace the walls over it yourself"
            >
              Trace it
            </button>
            {/* A way back out. Picking the wrong plan should not be a commitment. */}
            <button
              className={styles.presetBack}
              onClick={() => setPicked(null)}
              aria-label="Pick a different plan"
              title="Pick a different plan"
            >
              ←
            </button>
          </span>
        </div>
      </div>
    )
  }

  return (
    <div className={styles.presetList}>
      {presets.map((preset) => (
        <button
          key={preset.id}
          className={styles.presetBtn}
          onClick={() => setPicked(preset.id)}
        >
          {preset.name}
        </button>
      ))}
    </div>
  )
}

// ── Unit converter panel ─────────────────────────────────────────────────────
// Every unit in every combination, in one place. The main flows never make the
// user pick a unit (they read the active unit); this is the on-demand tool for
// the times a tradesperson just needs a quick conversion.
const CONVERTER_CATEGORIES: Array<{
  kind: ConverterKind; label: string; units: Array<{ value: ConverterUnit; label: string }>
}> = [
  { kind: 'length', label: 'Length', units: [
    { value: 'mm', label: 'mm' }, { value: 'cm', label: 'cm' }, { value: 'm', label: 'm' },
    { value: 'in', label: 'in' }, { value: 'ft', label: 'ft' }, { value: 'yd', label: 'yd' },
  ] },
  { kind: 'area', label: 'Area', units: [
    { value: 'mm2', label: 'mm²' }, { value: 'm2', label: 'm²' }, { value: 'ft2', label: 'ft²' }, { value: 'yd2', label: 'yd²' },
  ] },
  { kind: 'volume', label: 'Volume', units: [
    { value: 'm3', label: 'm³' }, { value: 'ft3', label: 'ft³' }, { value: 'yd3', label: 'yd³' },
  ] },
  { kind: 'weight', label: 'Weight', units: [
    { value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' },
  ] },
  { kind: 'temperature', label: 'Temperature', units: [
    { value: 'c', label: '°C' }, { value: 'f', label: '°F' },
  ] },
  { kind: 'pressure', label: 'Pressure', units: [
    { value: 'kpa', label: 'kPa' }, { value: 'psi', label: 'psi' },
  ] },
]

function formatConverted(n: number): string {
  if (!Number.isFinite(n)) return '—'
  return parseFloat(n.toFixed(4)).toString()
}

function ConverterPanel() {
  const activeUnit = useConfigStore((s) => s.activeUnit)
  const [kind, setKind] = useState<ConverterKind>('length')
  const [value, setValue] = useState('1')
  const [from, setFrom] = useState<ConverterUnit>(activeUnit)
  const [to, setTo] = useState<ConverterUnit>('ft')

  const cat = CONVERTER_CATEGORIES.find((c) => c.kind === kind) ?? CONVERTER_CATEGORIES[0]
  const unitValues = cat.units.map((u) => u.value)

  // Derive the effective units during render (no setState-in-effect): if the
  // stored unit isn't valid for the chosen category, fall back. Length defaults
  // its "from" to the app's active unit, so the common case needs no picking.
  const fromEff: ConverterUnit = unitValues.includes(from)
    ? from
    : (kind === 'length' && unitValues.includes(activeUnit) ? activeUnit : cat.units[0].value)
  const toEff: ConverterUnit = unitValues.includes(to) && to !== fromEff
    ? to
    : (cat.units.find((u) => u.value !== fromEff) ?? cat.units[0]).value

  const numeric = Number.parseFloat(value)
  const hasValue = Number.isFinite(numeric)
  const result = hasValue ? convertValue(kind, numeric, fromEff, toEff) : NaN

  return (
    <div className={styles.settingsBody}>
      <label className={styles.settingRow}>
        <span className={styles.settingLabel}>Measure</span>
        <select className={styles.settingSelect} value={kind} onChange={(e) => setKind(e.target.value as ConverterKind)}>
          {CONVERTER_CATEGORIES.map((c) => <option key={c.kind} value={c.kind}>{c.label}</option>)}
        </select>
      </label>

      <label className={styles.settingRow}>
        <span className={styles.settingLabel}>Value</span>
        <input className={styles.convInput} type="number" step="any" value={value} onChange={(e) => setValue(e.target.value)} />
        <select className={styles.settingSelect} value={fromEff} onChange={(e) => setFrom(e.target.value as ConverterUnit)}>
          {cat.units.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
        </select>
      </label>

      <div className={styles.convSwapRow}>
        <button className={styles.convSwap} onClick={() => { setFrom(toEff); setTo(fromEff) }} title="Swap units">⇅</button>
      </div>

      <label className={styles.settingRow}>
        <span className={styles.settingLabel}>Result</span>
        <span className={styles.convResult}>{formatConverted(result)}</span>
        <select className={styles.settingSelect} value={toEff} onChange={(e) => setTo(e.target.value as ConverterUnit)}>
          {cat.units.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
        </select>
      </label>

      <p className={styles.settingGroup}>All units</p>
      <div className={styles.convList}>
        {cat.units.map((u) => (
          <div key={u.value} className={styles.convListRow}>
            <span className={styles.convListUnit}>{u.label}</span>
            <span className={styles.convListVal}>{hasValue ? formatConverted(convertValue(kind, numeric, fromEff, u.value)) : '—'}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Layout ───────────────────────────────────────────────────────────────────
export default function WorkspaceLayout() {
  const fileInputRef = useRef<HTMLInputElement>(null)
  // SCAN means the camera. It called the same file picker as Browse, so the two
  // chips were the same button wearing different words — and the one thing a
  // tradesperson actually does on site, photograph the print on the tailgate,
  // took as many taps as digging through the gallery. CameraCapture already
  // existed and was already wired into DrawingUploader; the workspace chip just
  // never reached it.
  const [scanOpen, setScanOpen] = useState(false)
  // Save & load, from the top bar (TopIcons): the job list as its own sheet.
  const [jobsOpen, setJobsOpen] = useState(false)
  /** The tour and the sample plans, folded away until asked for. */
  const [moreWays, setMoreWays] = useState(false)
  /** Describe it: the job typed or said, read into the General's answers. */
  const [describeOpen, setDescribeOpen] = useState(false)
  /** Sheets picked and waiting on the one question asked before anything runs:
   *  who finds the walls? Mirrored from the floorplan store so the drop on the
   *  canvas and the camera ask through the same surface as the file picker. */
  const pendingImport = useFloorplanLocalStore((s) => s.pendingImport)
  const setPendingImport = useFloorplanLocalStore((s) => s.setPendingImport)
  /** The walls the detector found on the open sheet — see the edit dock. */
  const detectedWallCount = useAppStore((st) => {
    const d = st.drawings.find((x) => x.id === st.floorplanOverlay.drawingId) ?? st.drawings[0]
    return d ? d.parsedWalls.filter((w) => (w.source ?? 'auto') !== 'user').length : 0
  })
  const [detectedWallsOpen, setDetectedWallsOpen] = useState(false)

  // Auto-build DISABLED — the user builds by tracing (this "model builds itself"
  // behaviour was deliberately reverted; re-enabling it auto-laid slabs coplanar
  // with existing floors, causing z-fighting/flashing as the camera moved).
  // useAutoBuild()

  const drawings            = useAppStore((s) => s.drawings)
  const selectedDrawingId   = useAppStore((s) => s.selectedDrawingId)
  const reprocessDrawing    = useAppStore((s) => s.processDrawing)
  const addDrawings         = useAppStore((s) => s.addDrawings)
  const loadPresetDrawing   = useAppStore((s) => s.loadPresetDrawing)
  const presetMode          = useUISettingsStore((s) => s.presetMode)
  const setUI               = useUISettingsStore((s) => s.set)
  const showcaseCladding    = useUISettingsStore((s) => s.cladding)
  const hasHistory = useAppStore((s) => s.historyPast.length > 0)
  const canRedo = useAppStore((s) => s.historyFuture.length > 0)
  const selectedMemberLabel = useFloorplanLocalStore((s) => s.selectedMemberLabel)
  const isolatedMemberId = useFloorplanLocalStore((s) => s.isolatedMemberId)
  const setIsolatedMember = useFloorplanLocalStore((s) => s.setIsolatedMember)
  const traceModeActive = useFloorplanLocalStore((s) => s.traceMode)
  const traceStartPt = useFloorplanLocalStore((s) => s.traceStart)
  const pendingTrace = useFloorplanLocalStore((s) => s.pendingWalls)
  // Enabled when there's real history OR a trace step in progress to back out of.
  const canUndo = hasHistory || (traceModeActive && (!!traceStartPt || !!pendingTrace))

  // Undo, trace-aware: during an active trace, undo the last TRACE STEP (discard
  // pending walls, else clear a dangling start point) instead of a coarse history
  // undo that pops you out of tracing back to the type-picker menu. Matches Esc.
  // Only falls through to the real history undo once there's no in-progress point.
  const smartUndo = useCallback(() => {
    const fp = useFloorplanLocalStore.getState()
    if (fp.traceMode) {
      if (fp.pendingWalls) { fp.setPendingWalls(null); return }
      // Mid-run: the last wall goes and the run keeps drawing from its start,
      // the same as the Undo beside the corner.
      if (undoLastWallOfRun()) return
      if (fp.traceStart) { fp.setTraceStart(null); return }
    }
    useAppStore.getState().undo()
  }, [])
  const annotateMode = useAppStore((s) => s.annotateMode)
  const setAnnotateMode = useAppStore((s) => s.setAnnotateMode)
  const explodeAmount = useAppStore((s) => s.explodeAmount)
  const setExplodeAmount = useAppStore((s) => s.setExplodeAmount)
  const updateOverlay = useAppStore((s) => s.updateFloorplanOverlay)
  const calibrationMode = useAppStore((s) => s.floorplanOverlay.calibrationMode)

  // Edit-everything mode (post-build direct manipulation). The toggle only shows
  // once there's a standing model to grab.
  const editMode = useFloorplanLocalStore((s) => s.editMode)
  const setEditMode = useFloorplanLocalStore((s) => s.setEditMode)
  /** The one-time unlock — decides the export watermark and the gated verbs. */
  const isPro = useIsPro()   // the one Pro rule — see Pro/usePro
  // Happy-place invariant: no drawer over the workspace while tracing.
  const traceMode = useFloorplanLocalStore((s) => s.traceMode)
  const placeObjectType = useFloorplanLocalStore((s) => s.placeObjectType)
  // Duplicate a placed object — the card has had Clone for a while, but the
  // card is the surface you have to go and find. Same verb, on the dock.
  const clonePlacedObject = useAppStore((s) => s.clonePlacedObject)
  const setEditSelected = useFloorplanLocalStore((s) => s.setEditSelected)
  // Lock-driven edit: an ACTION owns the workspace. Any active action (tracing,
  // calibrating, arming a placement) locks it — edit/select is NOT available and
  // auto-disarms. Only when IDLE is edit offered. (User: edit "can't be on all
  // the time — it needs to be smart".)
  const actionActive = traceMode || calibrationMode || placeObjectType != null
  useEffect(() => {
    if (editMode && actionActive) setEditMode(false)
  }, [editMode, actionActive, setEditMode])
  // Floors the user actually HAS, from what they've traced/placed — not from
  // model.floorLevels, which only exists after a build. The floor bar (fade +
  // isolate) was gated on the built model, so on an unbuilt plan it never
  // appeared even though the floors were plainly there and double-tap could
  // already fade them. Gating on real content keeps fade reachable everywhere
  // the gesture reaches, which is what lets the gesture be rebound later.
  // Returns a joined STRING so the selector stays referentially stable and does
  // not re-render this layout on every unrelated store write.
  const floorKey = useAppStore((s) => {
    const set = new Set<number>()
    for (const d of s.drawings) for (const w of d.parsedWalls) if (w.source === 'user') set.add(w.level ?? 0)
    for (const a of s.floorsAreas) set.add(a.level ?? 0)
    for (const a of s.roofAreas) set.add(a.level ?? 0)
    for (const o of s.placedObjects) set.add(o.level ?? 0)
    s.model.floorLevels.forEach((_, i) => set.add(i))
    return [...set].sort((a, b) => a - b).join(',')
  })
  const availableFloors = useMemo(
    () => (floorKey ? floorKey.split(',').map(Number) : []),
    [floorKey],
  )
  /**
   * THE NEXT STEP, ON THE PERIMETER, ONE AT A TIME.
   *
   * After an import the app knew two things the user needed to do and said
   * neither: the scale was a guess, and nothing had been built yet. Both lived
   * in the Build drawer, which is shut by default — on a 360px screen the build
   * button sat at left:-242px. The G.C. bubble used to paper over that seam by
   * speaking up unasked, which is why it was removed, and removing it left the
   * seam bare.
   *
   * ONE chip, not two stacked: there is one next step at a time. Scale comes
   * first and deliberately so — a wall in the wrong place is visible and can be
   * dragged, but a drawing at the wrong scale looks right and is wrong in every
   * number that comes out of it, and building first bakes that in.
   *
   * Selected as PRIMITIVES, one call each. A selector returning an object makes
   * a new one every render and zustand compares by reference, so the component
   * would re-render on every unrelated store write.
   */
  const planWalls = useAppStore((st) => {
    const d = st.drawings.find((x) => x.id === st.floorplanOverlay.drawingId) ?? st.drawings[0]
    return d && d.status === 'ready' ? (d.parsedWalls?.length ?? 0) : 0
  })
  const planReady = useAppStore((st) => {
    const d = st.drawings.find((x) => x.id === st.floorplanOverlay.drawingId) ?? st.drawings[0]
    return !!d && d.status === 'ready'
  })
  // Only a scale READ off the sheet counts — see FloorplanPanel's isCalibrated.
  const scaleIsRead = useAppStore((st) => {
    const d = st.drawings.find((x) => x.id === st.floorplanOverlay.drawingId) ?? st.drawings[0]
    return !!d && d.scaleMmPerPx !== null && d.scaleConfidence === 'parsed'
  })
  /**
   * READING THE PRINT — the feedback an upload never had.
   *
   * Processing a sheet takes several seconds on a phone and the better part of
   * half a minute on a tired laptop: raster, detect, OCR, scale. The only
   * progress bar in the app lives in DrawingManager, which is mounted NOWHERE,
   * so browsing for a file and picking one looked like nothing happening at
   * all — and the natural response to that is to press something else.
   */
  const readingPct = useAppStore((st) => {
    const d = st.drawings.find((x) => x.id === st.floorplanOverlay.drawingId) ?? st.drawings[0]
    return d && d.status === 'processing' ? Math.min(99, Math.max(1, Math.round(d.parseProgress ?? 0))) : null
  })
  const activeDrawingId = useAppStore((st) => {
    const d = st.drawings.find((x) => x.id === st.floorplanOverlay.drawingId) ?? st.drawings[0]
    return d?.id ?? null
  })
  const modelIdle = useAppStore((st) => st.model.status === 'idle')
  const calibrationHandled = useFloorplanLocalStore(
    (st) => !!activeDrawingId && st.calibrationHandledIds.includes(activeDrawingId),
  )
  const inCalibration = useAppStore((st) => st.floorplanOverlay.calibrationMode)

  const setScale = useCallback(() => {
    const fp = useFloorplanLocalStore.getState()
    fp.setTraceMode(false); fp.setTraceStroke([])
    fp.setCalibrationA(null); fp.setCalibrationB(null)
    fp.setHoverPixel(null); fp.setDistanceInput('')
    // The drawer carries the step-by-step prompts, so open it with the mode.
    fp.setDrawerOpen('build', true)
    useAppStore.getState().updateFloorplanOverlay({ calibrationMode: true, guidedStep: 1, locked: false }, false)
  }, [])

  const standThemUp = useCallback(() => { useAppStore.getState().standWalls() }, [])
  const putRoofOn = useCallback(() => { useAppStore.getState().putRoofOn() }, [])
  /** A ceiling light went in with no ceiling over it (see FloorplanOverlay). */
  const ceilingNotice = useFloorplanLocalStore((st) => st.ceilingNotice)
  const scaleNotice = useFloorplanLocalStore((st) => st.scaleNotice)
  const setScaleNotice = useFloorplanLocalStore((st) => st.setScaleNotice)
  const unitForScale = useConfigStore((st) => st.activeUnit)
  const setCeilingNotice = useFloorplanLocalStore((st) => st.setCeilingNotice)

  /**
   * ONE STEP AT A TIME, ALL THE WAY TO THE CUT LIST.
   *
   * This said two things and then went quiet: set the scale, stand the walls up,
   * and after that you were on your own in a workspace with eight drawers. The
   * route through the app is not hard, but it was never shown — so it is shown,
   * one chip at a time, in build order. Each step knows when it is done and
   * hands over to the next.
   *
   * It is a SUGGESTION, not a wizard: nothing is locked, every step can be done
   * in any order from the rails, and doing one out of turn simply retires it.
   */
  const openPlace = useCallback(() => {
    useFloorplanLocalStore.getState().setDrawerOpen('place', true)
  }, [])
  const openCutList = useCallback(() => {
    const fp = useFloorplanLocalStore.getState()
    fp.markCutListSeen()
    fp.setDrawerOpen('settings', true)
  }, [])
  /**
   * DRAW THE INSIDE WALLS — with a finger, not a form.
   *
   * The tool was always here: trace works on a Draw it sheet the same as on a
   * print, a wall drawn across the middle is framed as an interior partition by
   * itself, and the length reads out as you go. It was just buried — Build
   * drawer, wall-type picker, then trace — and the route never mentioned it, so
   * a drawn box went straight from its four outside walls to doors. Drawing is
   * the easy way; this makes it the next step. Straight down onto the plan,
   * because that is where a wall is drawn.
   */
  const drawInsideWalls = useCallback(() => {
    const fp = useFloorplanLocalStore.getState()
    fp.markInsideWallsSeen()
    for (const d of ['build', 'settings', 'place', 'ask'] as const) fp.setDrawerOpen(d, false)
    fp.setActiveTraceLayer('framing')
    fp.setTraceStyle('line')
    fp.setPlanView(true)
    const aspect = window.innerWidth / Math.max(1, window.innerHeight)
    useAppStore.getState().setCameraPreset(planViewCamera(useAppStore.getState().floorplanOverlay, aspect))
    fp.setTraceMode(true)
  }, [])
  /** Any partition in, drawn or read off the print, and the step is behind us. */
  const hasInsideWalls = useAppStore((st) => st.drawings.some((d) =>
    d.parsedWalls.some((w) => w.source === 'user' && (w.wallRole ?? '').startsWith('interior'))))
  const insideWallsSeen = useFloorplanLocalStore((st) => st.insideWallsSeen)
  /** A door or a window is in, so the openings step is behind us. */
  const hasOpenings = useAppStore((st) => st.placedObjects.some((o) => o.type === 'door' || o.type === 'window'))
  const cutListSeen = useFloorplanLocalStore((st) => st.cutListSeen)
  /** A roof is on — drawn, traced, or put on from the step. */
  const hasRoof = useAppStore((st) => st.roofAreas.length > 0)

  /**
   * OFF — Mitchell, 24 Sep 2026. Once the walls stand, the chip used to name the
   * next thing to build: inside walls, doors & windows, roof, cut list. The
   * people using this know what comes next, so the chip stops at the two app
   * actions (Set the scale, Stand them up). The roof has its own button in
   * Build → Framing. The chain below is kept, switched off, not deleted.
   */
  const BUILD_ORDER_PROMPTS = false
  /**
   * "STAND THEM UP" IS OFF THE CHIP — Mitchell, 25 Oct 2026. It sat at the foot
   * of the screen saying "Stand them up · 9 walls" over walls already standing,
   * and it was in the very screenshot he sent his boss. Standing walls is one
   * button in Build (FloorplanPanel), where it was all along.
   */
  const STAND_THEM_UP_CHIP = false
  const nextStep = !planReady || traceMode || inCalibration
    ? null
    : !scaleIsRead && !calibrationHandled
      ? { label: 'Set the scale', note: "couldn't read it", run: setScale }
      : STAND_THEM_UP_CHIP && planWalls > 0 && modelIdle
        ? { label: 'Stand them up', note: `${planWalls} wall${planWalls === 1 ? '' : 's'}`, run: standThemUp }
        : modelIdle || !BUILD_ORDER_PROMPTS
          ? null
          : !hasInsideWalls && !insideWallsSeen && !hasOpenings
            ? { label: 'Draw the inside walls', note: 'tap one end, then the other', run: drawInsideWalls }
            : !hasOpenings
              ? { label: 'Add doors & windows', note: 'tap a wall to place', run: openPlace }
              // THE ROOF IS A STEP, AND IT IS LAST. It used to land the moment the
              // walls stood, with the rooms still empty and no second floor. Now
              // it waits here, after the openings, as a suggestion — nothing puts
              // it on for you, and every step before it stays open underneath.
              : !hasRoof
                ? { label: 'Put the roof on', note: '', run: putRoofOn }
                : !cutListSeen
                ? { label: 'See the cut list', note: 'every stick, per wall', run: openCutList }
                : null

  // What the selection can be told to do. Buttons, not handles — see selectionEdit.
  const selectionEdit = useSelectionEdit()

  // Stair settings for the rail, when the selection IS a stair. Solved live so
  // the riser count follows the tread the moment you change it.
  const placedObjects = useAppStore((s) => s.placedObjects)
  const updatePlacedObject = useAppStore((s) => s.updatePlacedObject)
  const editSelected = useFloorplanLocalStore((s) => s.editSelected)

  /**
   * AUTO-LANDING IN PLAN IS PULLED for now — the manual toggle stays.
   *
   * Opening a new drawing straight into plan is right, and the flow is what the
   * user asked for. But on load it raced the build: the print ended up hidden
   * along with the model (4 meshes visible, 1471 hidden) and plan came up
   * blank. The PLAN button in the rail works reliably because by then
   * everything has settled, so that is what ships tonight rather than a broken
   * first impression. Re-land this once entering plan waits for the overlay and
   * the build to be ready, instead of firing on the status flag.
   */
  const wallDetailExplode = useFloorplanLocalStore((s) => s.wallDetailExplode)
  const setWallDetailExplode = useFloorplanLocalStore((s) => s.setWallDetailExplode)
  const detailExplodeId = useFloorplanLocalStore((s) => s.detailExplodeId)
  const setDetailExplodeId = useFloorplanLocalStore((s) => s.setDetailExplodeId)
  const activePanel = useFloorplanLocalStore((s) => s.activePanel)
  const openSelectionPanel = useFloorplanLocalStore((s) => s.openSelectionPanel)
  const stairEdit = useMemo(() => {
    if (editSelected?.kind !== 'object') return null
    const o = placedObjects.find((x) => x.id === editSelected.id)
    if (!o || o.type !== 'stairs') return null
    const item = getCatalogItem(o.type)
    const rise = (item?.defaultH ?? 2.9) * o.scaleY
    const sol = solveStair({
      totalRiseM: rise,
      shape: stairShapeFromSubtype(o.subtype),
      treadM: o.treadM,
      widthM: o.stairWidthM,
      targetRiserM: o.targetRiserM,
      landingM: o.landingM,
    })
    const inches = (m: number) => Math.round(m / 0.0254)
    return {
      material: stairMaterialOf(o),
      riserCount: sol.riserCount,
      riserIn: (sol.riserM / 0.0254).toFixed(2),
      treadIn: inches(sol.treadM),
      widthIn: inches(sol.widthM),
      landingIn: o.landingM === null ? 0 : (o.landingM != null ? inches(o.landingM) : inches(sol.landingsM[0] ?? 0)),
      straight: sol.shape === 'straight',
      problems: stairIssues(sol, Math.max(0, rise - 0.32)).map((p) => `${p.message} (${p.code})`),
      set: (patch: Parameters<typeof updatePlacedObject>[1]) => updatePlacedObject(o.id, patch),
    }
  }, [editSelected, placedObjects, updatePlacedObject])
  /** TYP. for the selection: its mark, how many share it, how many more are like it. */
  const typDrawing = useAppStore((st) => st.drawings.find((d) => d.id === st.floorplanOverlay.drawingId) ?? st.drawings[0])
  const typEdit = useMemo(() => {
    const app = useAppStore.getState
    if (editSelected?.kind === 'object') {
      const o = placedObjects.find((x) => x.id === editSelected.id)
      if (!o || o.type === 'stairs') return null
      return {
        mark: o.typId ?? null,
        count: o.typId ? placedObjects.filter((x) => x.typId === o.typId).length : 1,
        like: objectsLikeThis(o, placedObjects).length,
        toggle: () => { app().setObjectTypical(o.id, !o.typId) },
        all: () => { app().objectsAllLikeThis(o.id) },
      }
    }
    if (editSelected?.kind === 'wall' && typDrawing) {
      const users = typDrawing.parsedWalls.filter((w) => w.source === 'user')
      const i = Number(editSelected.id)
      const w = users[i]
      if (!w) return null
      return {
        mark: w.typId ?? null,
        count: w.typId ? users.filter((x) => x.typId === w.typId).length : 1,
        like: wallsLikeThis(w, users).length,
        toggle: () => { app().setWallTypical(typDrawing.id, i, !w.typId) },
        all: () => { app().wallsAllLikeThis(typDrawing.id, i) },
      }
    }
    return null
  }, [editSelected, placedObjects, typDrawing])
  /**
   * HAND AND SWING for a picked hinged door, on the rail beside Rotate. They
   * were only in the Specs card, behind ⋯, so every door went in as a left
   * hand opening in. Two taps: LH ↔ RH, In ↔ Out. A pair has no hand.
   */
  const doorSwingEdit = useMemo(() => {
    if (editSelected?.kind !== 'object') return null
    const o = placedObjects.find((x) => x.id === editSelected.id)
    if (!o) return null
    const style = doorStyle(o)
    if (!isHinged(style)) return null
    const right = o.swing === 'right'
    const out = o.swingSide === 'out'
    return {
      hand: style === 'double' ? null : handLabel(o),
      out,
      flipHand: () => updatePlacedObject(o.id, { swing: right ? 'left' : 'right' }),
      flipSide: () => updatePlacedObject(o.id, { swingSide: out ? 'in' : 'out' }),
    }
  }, [editSelected, placedObjects, updatePlacedObject])
  /**
   * TYP., ASKED — change a door's size or type, or a wall's framing, and the
   * rail asks about the others like it, at the top where you are already
   * looking. It used to say nothing: the TYP button was below the fold of the
   * dock, and "change one and the rest follow" only happened to someone who
   * had found it first.
   */
  const typicalAsk = useAppStore((s) => s.typicalAsk)
  const selectedTypKey = editSelected?.kind === 'object' ? editSelected.id
    : editSelected?.kind === 'wall' && typDrawing ? `${typDrawing.id}:${editSelected.id}` : null
  const askNow = typicalAsk && typicalAsk.key === selectedTypKey ? typicalAsk : null
  // A question about something no longer picked is stale.
  useEffect(() => {
    if (typicalAsk && typicalAsk.key !== selectedTypKey) useAppStore.getState().dismissTypicalAsk()
  }, [typicalAsk, selectedTypKey])
  const editRailRef = useRef<HTMLDivElement>(null)
  // It opens at the top of the dock, which may be scrolled down to Size.
  useEffect(() => {
    if (askNow) editRailRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [askNow?.key, askNow?.mark]) // eslint-disable-line react-hooks/exhaustive-deps
  const askNoun = (() => {
    if (!askNow) return ''
    const n = askNow.mark ? askNow.others.length + 1 : askNow.others.length
    const t = askNow.kind === 'wall' ? 'wall' : placedObjects.find((o) => o.id === askNow.key)?.type
    const noun = t === 'door' || t === 'window' || t === 'wall' ? t : 'item'
    return n === 1 ? noun : `${noun}s`
  })()
  /** The fire separation the selected wall is, if any (multi-family layouts set it). */
  const wallRating = useMemo(() => {
    if (editSelected?.kind !== 'wall' || !typDrawing) return null
    const w = typDrawing.parsedWalls.filter((x) => x.source === 'user')[Number(editSelected.id)]
    return w ? fireSeparationOf(w) : null
  }, [editSelected, typDrawing])
  // Move step, in the active unit. Mirrors the wall D-pad's 1/6/12 so a step
  // means the same thing wherever you nudge from.
  const [editStep, setEditStep] = useState(1)
  const activeUnit = useConfigStore((s) => s.activeUnit)
  const stepM = convertLength(editStep, activeUnit, 'mm') / 1000

  // Single source of truth: the chrome panels are driven by the store's
  // activePanel gate, the same gate every other overlay UI checks.
  const closePanels = useFloorplanLocalStore((s) => s.closeAllPanels)
  const settingsDrawerOpen = useFloorplanLocalStore((s) => s.settingsDrawerOpen)
  const buildDrawerOpenForHint = useFloorplanLocalStore((s) => s.buildDrawerOpen)
  const askDrawerOpen = useFloorplanLocalStore((s) => s.askDrawerOpen)
  const placeDrawerOpen = useFloorplanLocalStore((s) => s.placeDrawerOpen)
  const arenaOpen = useFloorplanLocalStore((s) => s.arenaOpen)
  const setDrawerOpen = useFloorplanLocalStore((s) => s.setDrawerOpen)
  const startTutorial = useFloorplanLocalStore((s) => s.startTutorial)

  // Re-enter calibration: reset picked points and let the ambient guide drive.
  const recalibrate = () => {
    const fp = useFloorplanLocalStore.getState()
    fp.setTraceMode(false)
    fp.setTraceStroke([])
    fp.setCalibrationA(null)
    fp.setCalibrationB(null)
    fp.setHoverPixel(null)
    fp.setDistanceInput('')
    updateOverlay({ calibrationMode: true, guidedStep: 1, locked: false }, false)
    closePanels()
  }

  /**
   * DRAW IT — ONE DRAWING TOOL. Drawing from nothing and drawing over a plan
   * are the same job, so they are the same tool: the workspace's own, looking
   * straight down. With no plan open, the paper is a blank squared sheet at a
   * known scale (40 x 30 ft, or 12 x 9 m); with a plan open, the plan is the
   * paper. There used to be a separate Draw it sheet with its own editor, and
   * every fix landed in one and not the other.
   */
  const drawIt = () => {
    const app = useAppStore.getState()
    const fp = useFloorplanLocalStore.getState()
    const open = app.drawings.find((d) => d.id === app.selectedDrawingId) ?? app.drawings[0]
    if (!open) {
      const { activeUnit: u, lengthFormat } = useConfigStore.getState()
      const metric = lengthFormat === 'decimal' && (u === 'mm' || u === 'cm' || u === 'm')
      const FT = 304.8
      const w = metric ? 12000 : 40 * FT, d = metric ? 9000 : 30 * FT
      app.startDrawnProject({
        widthMm: w, depthMm: d, wallTypeKey: 'wood-2x6', floor: 'none', name: 'New project',
        page: { originMm: { x: 0, y: 0 }, wMm: w, dMm: d }, blank: true,
      })
    } else if (!(open.scaleMmPerPx && open.scaleConfidence === 'parsed')) {
      // A plan with no scale yet: set it first, or every wall is the wrong
      // length. The drawing tool opens the moment the scale is in.
      fp.setActiveTraceLayer('framing')
      fp.setTraceStyle('line')
      fp.setTraceShape('wall')
      fp.setPendingTraceAfterCalibration(true)
      if (!useAppStore.getState().floorplanOverlay.calibrationMode) recalibrate()
      return
    }
    for (const k of ['build', 'settings', 'place', 'ask'] as const) fp.setDrawerOpen(k, false)
    fp.setActiveTraceLayer('framing')
    fp.setTraceStyle('line')
    fp.setTraceShape('wall')
    fp.setPlanView(true)
    const aspect = window.innerWidth / Math.max(1, window.innerHeight)
    useAppStore.getState().setCameraPreset(planViewCamera(useAppStore.getState().floorplanOverlay, aspect))
    fp.setTraceMode(true)
  }

  // Free exports carry a corner mark; Pro exports the canvas untouched. The
  // export itself is never blocked — a share is how other trades find the app,
  // so the free tier keeps it and simply signs it. Same path as the rail's
  // Share button — see services/sharePicture.
  const sharePng = () => { void sharePicture(isPro) }

  // Re-run Wizard — ensure a build (so decisions exist), then open the wizard
  // panel (mounted by ModelViewer) and close the chrome panel.
  const reRunWizard = () => {
    const app = useAppStore.getState()
    if (!app.buildResult) app.buildForMe()
    useFloorplanLocalStore.getState().setWizardOpen(true)
    closePanels()
  }

  const handleLoadPreset = (presetId: PresetDifficulty, practice = presetMode === 'practice') => {
    try {
      // PRACTICE IS A CHOICE, NOT THE ONLY OPTION.
      //
      // This passed a hard-coded `true` — practice mode — which strips
      // parsedWalls to []. The walls then exist only as ink on the image, and
      // everything that reasons about walls has nothing to reason about: doors
      // have nothing to orient to or seat into, "Find the rest" has no seed, the
      // envelope has no perimeter. And there was no UI anywhere to turn it off,
      // so it was not a choice anyone could make.
      //
      // Practice is right for someone learning to read a plan, which is who a
      // preset is for, so it is the DEFAULT again — a preset that arrives as a
      // finished house leaves nothing to practise on. 'ready' is one switch
      // away for when you want the shell handed to you. See Settings → Build
      // help.
      // The caller decides. Entry points that ask (the preset chips) pass it
      // explicitly; the ones that cannot ask fall back to the Settings default.
      loadPresetDrawing(presetId, practice)
      // UX convention: a one-shot pick (preset, file, etc.) retracts the panel.
      closePanels()
    } catch (error) {
      console.error('Failed to load preset:', presetId, error)
    }
  }
  /**
   * A FINISHED HOUSE, STANDING, IN ONE TAP.
   *
   * Every other way in gives you a job to do: a preset is a print to trace, an
   * upload is a print to build. Nothing in the app ever just SHOWED you the
   * thing the app makes. That left no way to see what you were working towards
   * before doing the work — and no way to hand someone the phone and let them
   * turn a building over in their hands.
   *
   * Not a special mode and not a canned scene: it is the ordinary preset path
   * with the switches set the way they would be at the END of a build — walls
   * in the data rather than stripped out, and finishes applied instead of
   * waiting to be asked for. So everything works on it exactly as it works on
   * a model you built: explode, x-ray, layers, edit, inspect, measure.
   */
  const loadShowcaseModel = () => {
    try {
      // 'hard' is Two-Storey with Garage. 'medium' is the Three-Bed Ranch —
      // a single storey that merely SHIPS a second-floor sheet, so it loads as
      // one level with an empty floor above and shows none of the stacking.
      loadPresetDrawing('hard', false)
      /**
       * THE SHOWCASE MUST NOT REWRITE YOUR SETTINGS.
       *
       * Turning the finish layers on is right HERE — the whole point of this
       * model is to be looked at, and a dried-in shell is not that. But these
       * writes persist, so pressing Practice model once switched sheathing and
       * board on for every project afterwards, including a real print uploaded
       * later. The user found exactly that: walls popping out with sheathing
       * and board on despite both being off by default.
       *
       * Sheathing and board stay OFF. They are interior/structural layers you
       * turn on to inspect, and a showcase does not need them to look finished
       * — what makes it read as a house is the cladding and the wrap, which is
       * all this now enables. Anyone who wants to see the sheathing has a
       * toggle for it, and it is no longer decided for them behind their back.
       */
      setUI({
        finishesApplied: true,
        wrapVisible: true,
        claddingVisible: true,
        // Default cladding is 'none' — a dried-in shell. A showcase should be
        // clad, or the exterior reads as unfinished.
        cladding: showcaseCladding === 'none' ? 'fiber-cement-lap' : showcaseCladding,
      })
      // Stand the upper storey up too. Carrying the shell up normally happens
      // the moment you MOVE to floor 2 — nobody has moved anywhere here, so a
      // showcase would otherwise be a two-storey house with an empty second
      // floor, which is the one thing it must not be.
      // NO CARRY-UP HERE, deliberately, having tried it.
      //
      // Carrying the shell up adds level-1 walls to the SAME drawing, but the
      // storey list is computed from drawings — so the building never learns it
      // has two floors. The shell then gets derived for one storey and the ROOF
      // lands at level 0, underneath the second storey's walls. A house with
      // its roof in the middle of it.
      //
      // The upper storey is its own drawing (see loadPresetDrawing), and its
      // windows carry up from the plan; doors stay downstairs.
      // ORDER MATTERS, and getting it wrong is what put studs through the
      // doorways. The framing engine reads its openings from PLACED OBJECTS —
      // that is how it knows to skip studs and add king/jack/header. Build
      // first and it frames a wall with no openings in it, and the doors that
      // arrive afterwards are just holes with sticks across them.
      //
      // So: hang the doors and windows FIRST, then frame around them. Then run
      // it once more for the roof, because buildForMe derives one and throws it
      // away (tracing a roof is meant to be an act). The second pass cannot
      // duplicate anything — openings dedupe on position.
      // The stair goes in with the doors and windows, before the framing, so
      // the deck upstairs is framed with its stairwell already cut.
      const stair = presetStair('hard')
      if (stair) {
        const st = useAppStore.getState()
        const ref = st.drawings.find((d) => d.id === st.floorplanOverlay.drawingId) ?? st.drawings[0]
        const { x, z } = overlayPixelToWorld(st.floorplanOverlay, ref?.rasterWidth ?? 1400, ref?.rasterHeight ?? 900)(stair.pxX, stair.pxY)
        const item = getCatalogItem('stairs')
        st.addPlacedObject({
          id: `showcase-stair-${Date.now()}`,
          type: 'stairs', x, z, rotationY: stair.rotationY,
          scaleX: 1, scaleY: 1, scaleZ: 1,
          label: item?.label ?? 'Stairs',
          pxX: stair.pxX, pxY: stair.pxY, level: 0,
        })
      }
      useAppStore.getState().finishShell()
      useAppStore.getState().buildForMe()
      useAppStore.getState().finishShell()
      closePanels()
    } catch (error) {
      console.error('Failed to load showcase model:', error)
    }
  }

  // Start the guided "build a whole house" walkthrough. Drops a starter plan
  // first if the workspace is empty so step 1 (the plan) is already satisfied.
  const startGuidedTour = () => {
    if (drawings.length === 0) handleLoadPreset('easy')
    // Marked on START, not on finish — see onboarding/firstRun.ts. Someone who
    // bails three steps in has answered the question.
    markToured()
    startTutorial()
  }
  const hasDrawings = drawings.length > 0
  // Onboarding card persists until a plan is actually loaded — no dismiss.
  // Not while the import question is up: the start menu's text showed through
  // it and read as one muddle (Mitchell, 18 Nov).
  // Not while a drawer is open: the start chips are centred and sat on top of
  // the drawer's own buttons (the drawer has Start buttons of its own).
  const anyDrawerOpen = settingsDrawerOpen || buildDrawerOpenForHint || askDrawerOpen
  const showUploadHint = !hasDrawings && !arenaOpen && !pendingImport && !describeOpen && !anyDrawerOpen

  /**
   * A FILE IS NOT AN ANSWER TO "WHO FINDS THE WALLS?" — SO ASK.
   *
   * Picking a sheet used to run the detector immediately and stand up whatever
   * it found. On a clean architectural PDF that is the right answer; on a photo
   * of a print taken on a tailgate it is a guess, and once those walls are
   * standing the only move left is to fight them on every tap while tracing over
   * the print. So the choice is asked ONCE, BEFORE anything runs: find them, or
   * leave the sheet bare and trace it. The Setting of the same name is the
   * answer for the paths that cannot ask.
   */
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    if (files.length) setPendingImport(files)
    e.target.value = ''
  }

  /** The answer. Only now does the sheet go in, tagged with how its walls are
   *  meant to arrive — see Drawing.manualWalls. */
  const acceptImport = (manualWalls: boolean) => {
    const files = pendingImport
    if (!files) return
    setPendingImport(null)
    const ids = addDrawings(files, { manualWalls })
    // THE PLAN YOU JUST OPENED IS THE ONE ON SCREEN. A new drawing only took
    // the workspace when nothing was showing, so after Draw it the blank sheet
    // stayed up and the plan loaded out of sight. Put the drawing tool down
    // too: it belonged to the sheet you were on, not this one.
    if (ids[0]) {
      useFloorplanLocalStore.getState().setTraceMode(false)
      updateOverlay({ drawingId: ids[0] }, false)
    }
    // "I'll trace them" means: put me in the drawing tool on this plan.
    if (manualWalls && ids[0]) setTraceOnReady(ids[0])
  }
  /** A plan imported to trace: open the drawing tool on it once it has loaded. */
  const [traceOnReady, setTraceOnReady] = useState<string | null>(null)
  const traceSheetStatus = useAppStore((s) => (traceOnReady ? s.drawings.find((d) => d.id === traceOnReady)?.status ?? null : null))
  useEffect(() => {
    if (!traceOnReady) return
    if (traceSheetStatus === 'error' || traceSheetStatus == null) { setTraceOnReady(null); return }
    if (traceSheetStatus !== 'ready') return
    setTraceOnReady(null)
    drawIt()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [traceOnReady, traceSheetStatus])

  // ─── THE Escape owner ──────────────────────────────────────────────────────
  //
  // Exactly ONE window-level Escape handler for the whole app, dismissing ONE
  // thing per press, most specific first.
  //
  // There used to be three, none aware of the others: this one closed the
  // Settings AND Ask drawers, FloorplanPanel closed panels/placement and stepped
  // back through a trace, and FloorplanOverlay separately disarmed placement. A
  // single Escape while placing with Settings open fired all three — disarming
  // the tool, closing Settings and closing Ask in one keystroke. Nobody decided
  // that; it accreted, exactly like the gesture map (docs/INTERACTIONS.md).
  //
  // Escape means "back out of the innermost thing", so the order is by depth:
  // the tool you're holding, then the action you're in, then a card, then a
  // drawer, then any selection. Each branch RETURNS — one press, one dismissal.
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Text fields own their own Escape (cancel the edit); those handlers are
      // scoped to the field and must win over anything global.
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return

      const st = useFloorplanLocalStore.getState()

      // 0. A STUCK GESTURE LOCK IS NOT A STATE, SO IT NEVER COSTS A PRESS.
      //
      // gestureLock freezes the camera while a layer owns the pointer. It is
      // released on pointer-up now wherever that happens (see ModelViewer), so
      // it should never still be up by the time anyone reaches for Escape — but
      // if it somehow is, the workspace is frozen with nothing on screen to
      // explain why, and Escape is the one thing everybody tries. Cleared
      // WITHOUT returning, so this cannot swallow the press that was meant to
      // close a panel.
      if (st.gestureLock) st.setGestureLock(false)

      // 0.5. A file was picked and the question it asks is still unanswered.
      if (st.pendingImport) { st.setPendingImport(null); return }

      // 1. A tool is in your hand — put it down.
      if (st.placeObjectType) { st.setPlaceObjectType(null); return }
      if (st.wallTrimArmed) { st.setWallTrimArmed(false); return }

      // 2. Mid-action — step back one stage at a time, don't dump the whole run.
      if (st.traceMode) {
        if (st.pendingWalls) { st.setPendingWalls(null); return }
        if (st.traceStart) { st.setTraceStart(null); return }
        st.setTraceMode(false); st.setTraceStroke([]); st.setHoverPixel(null); st.setPlumbNudge(null)
        return
      }

      // 2.5. The edit dock's wall list — the sheet opened from the dock.
      if (detectedWallsOpen) { setDetectedWallsOpen(false); return }

      // 3. A card or picker is open.
      if (st.activePanel) { st.closeAllPanels(); return }

      // 4. A drawer is open (they're mutually exclusive, so at most one hits).
      if (st.buildDrawerOpen) { st.setDrawerOpen('build', false); return }
      if (st.placeDrawerOpen) { st.setDrawerOpen('place', false); return }
      if (st.askDrawerOpen) { st.setDrawerOpen('ask', false); return }
      if (st.settingsDrawerOpen) { st.setDrawerOpen('settings', false); return }

      // 5. Nothing open — clear any lingering selection.
      st.closeAllPanels()
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [detectedWallsOpen])

  // Global undo/redo shortcuts: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y.
  // Skipped while typing so text fields keep their native undo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      const target = e.target as HTMLElement | null
      if (target && (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
      )) return
      const key = e.key.toLowerCase()
      if (key === 'z') {
        e.preventDefault()
        if (e.shiftKey) useAppStore.getState().redo()
        else smartUndo()
      } else if (key === 'y') {
        e.preventDefault()
        useAppStore.getState().redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [smartUndo])

  /**
   * DETECTED WALLS BELONGS IN EDIT, NOT IN SETTINGS.
   *
   * It lived in Settings → Wall detection for an hour, next to the calibration
   * tool, on the reasoning that it is about the detector. It is not: it is a
   * wall verb. Deciding a wall the app found is wrong and taking it off the
   * model is the same job as moving, stretching or deleting one — so it sits in
   * the edit dock with the other verbs, one tap from the model it acts on,
   * instead of three taps away behind a gear.
   *
   * The dock is one row and scrolls sideways on a phone, so the entry is one
   * chip with the count on it; tapping it replaces the dock with the list.
   */
  const detectedWallsEntry = (
    <button
      className={`${styles.editRailBtn} ${detectedWallsOpen ? styles.editRailBtnOn : ''}`}
      onClick={() => setDetectedWallsOpen((v) => !v)}
      aria-pressed={detectedWallsOpen}
      aria-label={`Detected walls — ${detectedWallCount} found`}
      title="The walls the app found on this sheet — pick the wrong ones and remove them"
      style={{ width: 'auto', padding: '0 10px', fontSize: 11, fontWeight: 700 }}
    >
      Walls {detectedWallCount}
    </button>
  )

  return (
    <div className={styles.root}>
      {/* Hidden file input */}
      <input ref={fileInputRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.tif,.tiff,.webp"
        multiple style={{ display: 'none' }} onChange={handleFileChange} />

      {scanOpen && (
        <CameraCapture
          onCapture={(file) => { setScanOpen(false); setPendingImport([file]) }}
          onClose={() => setScanOpen(false)}
          /* getUserMedia needs a secure context; over plain LAN http on a phone
             it is blocked, so fall back to the input, which still opens the
             rear camera on mobile. */
          onFallback={() => { setScanOpen(false); fileInputRef.current?.click() }}
        />
      )}

      {/* WHO FINDS THE WALLS? — the one question asked between picking a sheet
          and anything running on it.

          Two answers, equally weighted, because neither is the "real" way in:
          a CAD export is best read by the detector, and a photograph or a marked
          -up print is best read by eye. It is transient — the user just chose a
          file — so it may sit over the model and be as solid as it likes; one
          tap answers it, Cancel and Escape put it away. */}
      {pendingImport && (
        <div className={styles.importScrim}>
        <div
          className={styles.importChoice}
          role="dialog"
          aria-modal="true"
          aria-label="Who finds the walls?"
        >
          <p className={styles.importChoiceLead} title={pendingImport[0]?.name}>
            {pendingImport.length > 1 ? `${pendingImport.length} sheets` : pendingImport[0]?.name}
          </p>
          <p className={styles.importChoiceAsk}>Who finds the walls?</p>
          <div className={styles.importChoiceRow}>
            <button className={styles.importChoiceBtn} onClick={() => acceptImport(false)}>
              Find them
            </button>
            <button
              className={`${styles.importChoiceBtn} ${styles.importChoiceQuiet}`}
              onClick={() => acceptImport(true)}
            >
              I&rsquo;ll trace them
            </button>
          </div>
          <button className={styles.importChoiceCancel} onClick={() => setPendingImport(null)}>
            Cancel
          </button>
        </div>
        </div>
      )}

      {/* 3D Viewport — fills the whole screen at all times.
          It briefly shrank while the tour was running, to hand the tutorial coach its
          own band. That was the wrong trade: the print ended up small and shoved
          to the top of the screen, which is a bigger insult to the drawing than
          a line of text near its bottom edge ever was. The answer was to make
          the tutorial coach small, not to make the workspace smaller. */}
      <div className={styles.viewport}>
        <ModelViewer />
      </div>

      {/* Brand mark — the SAME 3D extruded wordmark twice: a large floating
          watermark over the workspace, and a small crisp replica top-left. Both
          obey Settings → 3D wordmark (Visible off / Motion off) so promo footage
          can be fully logo-free or frozen. */}
      {/* The big watermark belongs to an EMPTY workspace. It is pinned dead
          centre, which is exactly where the plan lands and where the onboarding
          card sits, so once there is a drawing it stops being a watermark and
          becomes coloured text printed across the middle of the user's own
          sheet. It decorates the empty room; it does not decorate the work. */}
      {!hasDrawings && <Logo3DBadge />}
      <Logo3DBadge variant="mark" />

      {/* Persistent global actions, top-right. Build / Settings / Place each
          have their own always-visible edge tab, so they're not icons here. */}
      <TopIcons
        onUndo={smartUndo}
        canUndo={canUndo}
        onRedo={() => useAppStore.getState().redo()}
        canRedo={canRedo}
        onOpenPlan={() => setJobsOpen(true)}
        onOpenJobs={() => setJobsOpen(true)}
      />
      {jobsOpen && <ProjectLibrary onClose={() => setJobsOpen(false)} onOpenPlan={() => fileInputRef.current?.click()} />}

      {/* A FAILED SAVE SAYS SO. SaveStatus was only ever mounted in AppShell,
          and AppShell was imported by nothing, so a device out of room looked
          exactly like a saved job. It lives here now, under the top icons,
          and renders nothing while the autosave works. */}
      <div className={styles.saveStatusSlot}>
        <SaveStatus onOpenJobs={() => setJobsOpen(true)} />
        {/* A job file someone sent, opened from Messages, Files or an email. */}
        <IncomingJobNote />
      </div>

      {/* RIGHT drawer — Settings & view. Always mounted so its tab stays on the
          edge; the body retracts off-screen until opened. The Explode control
          folds in here (single home — no separate floating bar). */}
      {/* SPIKE: the whole UI as a slim persistent rail with cascading sub-columns
          (RailCascade). Representative content for now — feeling out the pattern
          before real menus migrate in. Temporarily stands in for the tabbed
          drawers below. */}
      <RailCascade />

      <EdgeDrawer
        side="left"
        inRail
        title="Settings"
        tabLabel="Settings"
        tabIcon="⚙"
        tourTab="settings-tab"
        className={styles.settingsDrawer}
        open={settingsDrawerOpen && !traceMode}
        onToggle={() => setDrawerOpen('settings', !settingsDrawerOpen)}
      >
        {/* START SOMETHING first: the jobs you open Settings to begin. They
            sat under twenty settings sections, past the "last thing in the
            drawer" credit. */}
        <p className={styles.settingsGroup}>Start</p>
        <button className={styles.specBtn} onClick={() => fileInputRef.current?.click()}>Open a plan</button>
        {/* DRAW IT, WITH A PLAN ALREADY OPEN: the same drawing tool, on the plan. */}
        <button className={styles.specBtn} onClick={drawIt}>✏ Draw walls</button>
        {/* DESCRIBE IT: a new job from a typed or spoken description. */}
        <button className={styles.specBtn} onClick={() => { setDrawerOpen('settings', false); setDescribeOpen(true) }}>Describe a new job</button>
        <PresetPanel onLoad={handleLoadPreset} />
        <button className={styles.specBtn} onClick={() => { setDrawerOpen('settings', false); startGuidedTour() }}>🎓 Guided tutorial</button>
        <div className={styles.specDivider} />
        <SettingsContent />
        <div className={styles.specDivider} />
        <p className={styles.settingsGroup}>Tools</p>
        <button className={styles.specBtn} onClick={recalibrate}>
          {calibrationMode ? 'Calibrating…' : 'Recalibrate the scale'}
        </button>
        <button className={styles.specBtn} onClick={reRunWizard}>Re-run Wizard</button>
        <p className={styles.sectionTitle}>Annotate &amp; share</p>
        <button className={styles.specBtn} onClick={() => setAnnotateMode(!annotateMode)}>
          {annotateMode ? 'Stop annotating' : 'Annotate'}
        </button>
        {/* One share. "Export" beside it opened the file picker, i.e. Open a
            plan under another name: a button that did not do what it said. */}
        <button className={styles.specBtn} onClick={sharePng}>Share picture</button>
        <AnnotationPanel />
        <p className={styles.sectionTitle}>Material takeoff</p>
        <TakeoffContent />
        <p className={styles.sectionTitle}>Unit converter</p>
        <ConverterPanel />
        <div className={styles.specDivider} />
        <button className={styles.resetBtn} onClick={() => { useUISettingsStore.getState().reset(); useConfigStore.getState().reset() }}>Reset settings to defaults</button>
        {/* The website. Last thing in the drawer on purpose: in the Play build
            there is no URL bar, so this is the only route out to the site, but it
            must never sit above the controls people came for. Under it, the
            way to send the app to someone. */}
        <StudioCredit invite />
        {/* Which build this is: the same number the Play Store shows. */}
        <p className={styles.appVersion}>{versionLabel()}</p>
      </EdgeDrawer>

      {/* Ask is panel-less: a floating bottom overlay (AskAI positions itself),
          mounted only while open so it never leaks over the workspace. */}
      {askDrawerOpen && !traceMode && <AskAI />}

      {describeOpen && <DescribeIt onClose={() => setDescribeOpen(false)} onDrawOutline={drawIt} />}
      {!describeOpen && !traceMode && <DescribeNote />}

      {/* Onboarding hint — near-invisible, only when no drawings are loaded. The
          grid itself is the drop target, so this is just a whisper + a few chips. */}
      {showUploadHint && (
        <div className={styles.uploadHint}>
          {/* THREE DOORS, RANKED — not eight, side by side.
              This handed a first-time user seven equal chips (Browse, Scan,
              Tour, Practice and three presets) and left them to rank it. There
              are only three things anybody actually wants on this screen: draw
              a building, open a plan they already have, or look at a finished
              one. Everything else is still here, one line down, for the person
              who goes looking. */}
          <button className={styles.drawItChip} onClick={drawIt}>
            ✏ Draw it
          </button>
          {/* Say or type the job; the General asks for whatever it left out. */}
          <button className={styles.describeLink} onClick={() => setDescribeOpen(true)}>Describe it</button>
          <div className={styles.uploadHintActions}>
            <button className={styles.uploadHintChip} onClick={() => fileInputRef.current?.click()}>Open a plan</button>
            <button className={styles.uploadHintChip} onClick={() => setScanOpen(true)}>Scan</button>
          </div>
          {/* The only door into a FINISHED house. Everything else here hands
              you a job; this hands you the result, to turn over and pull
              apart before deciding whether the work is worth it. */}
          <button className={styles.showcaseChip} onClick={loadShowcaseModel}>
            Show me a finished one
          </button>
          {/* The rest, for whoever wants it: the tour and the three sample
              plans. Behind one line, because they are not the point. */}
          <button className={styles.moreWays} onClick={() => setMoreWays((v) => !v)} aria-expanded={moreWays}>
            {moreWays ? '▾' : '▸'} Other ways to start
          </button>
          {moreWays && (
            <>
              <button className={styles.uploadHintChip} onClick={startGuidedTour}>🎓 Show me how</button>
              <PresetPanel onLoad={handleLoadPreset} />
            </>
          )}
        </div>
      )}

      {/* WHICH SHEET THIS CAME FROM. Say it out loud.
          A multi-page PDF gets ONE of its sheets picked automatically, and
          until now the app never mentioned which — you were shown a building
          with no way of knowing it came from sheet 3 of 6, or that the pick
          could be wrong. On an instructional brochure it once chose a section
          drawing and looked simply broken.
          Only appears when there was a choice to make. Ambient text on the
          perimeter, not a card: a line you can read and ignore. */}
      {(() => {
        const d = drawings.find((x) => x.id === selectedDrawingId) ?? drawings[0]
        if (!d || d.pageCount <= 1 || d.status === 'processing') return null
        const go = (page: number) => {
          if (page >= 1 && page <= d.pageCount) reprocessDrawing(d.id, page)
        }
        return (
          <div className={styles.sheetNote}>
            <button
              className={styles.sheetStep}
              onClick={() => go(d.currentPage - 1)}
              disabled={d.currentPage <= 1}
              aria-label="Previous sheet"
            >‹</button>
            <span>Sheet {d.currentPage} of {d.pageCount}</span>
            <button
              className={styles.sheetStep}
              onClick={() => go(d.currentPage + 1)}
              disabled={d.currentPage >= d.pageCount}
              aria-label="Next sheet"
            >›</button>
          </div>
        )
      })()}

      {/* Edit lives in the RAIL now (RailCascade), with the other verbs.
          It floated here at bottom-left, which sat it right beside CLEAR —
          the adjacency Clear was pushed to the rail foot to avoid. */}

      {/* Persistent Explode slider — a narrow VERTICAL column on the right edge,
          pulled up rather than dragged sideways, so it takes a strip of chrome
          instead of a bar across the middle of the bottom. RETAINED on mobile
          even with the Place sheet open (Android parity) — it just lifts above the
          sheet so it never overlaps. Hidden only during calibration. */}
      {hasDrawings && !calibrationMode && !traceMode && !arenaOpen && (
        <div className={`${styles.explodeBar} ${placeDrawerOpen ? styles.explodeBarLifted : ''}`}>
          {/* A little bomb — but DRAWN, not an emoji. Every other icon in this
              chrome is a thin monochrome glyph taking its colour from the theme;
              a colour emoji is a filled multi-colour blob and stays one however
              much you desaturate it. This inherits currentColor, so it dims,
              highlights and re-themes exactly like the rail does. */}
          <svg
            className={styles.explodeIcon}
            viewBox="0 0 24 24"
            width="19"
            height="19"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <title>Explode</title>
            {/* Comic-book burst: eight spikes, alternating long and short radii
                about the centre. Drawn rather than typed so it takes
                currentColor like every other glyph in the chrome. */}
            <path d="M23 12 18.3 14.6 19.8 19.8 14.6 18.3 12 23 9.4 18.3 4.2 19.8 5.7 14.6 1 12 5.7 9.4 4.2 4.2 9.4 5.7 12 1 14.6 5.7 19.8 4.2 18.3 9.4 Z" />
            {/* The bomb inside it, with a stub of fuse. */}
            <circle cx="11.4" cy="12.6" r="3.1" />
            <path d="M13.6 10.4 15.2 8.8" />
          </svg>
          <span className={styles.explodeLabel}>Explode</span>
          <input
            className={styles.explodeSlider}
            type="range" min={0} max={1} step={0.01} value={explodeAmount}
            onChange={(e) => setExplodeAmount(Number(e.target.value))}
            aria-label="Explode separation"
            title="Explode"
          />
          {/* Reserved even at 0 so the slider never shifts down the moment you
              touch it — a control that moves under your finger. */}
          <button
            className={styles.explodeReset}
            style={{ visibility: explodeAmount > 0 ? 'visible' : 'hidden' }}
            onClick={() => setExplodeAmount(0)}
            aria-label="Reset explode"
            aria-hidden={explodeAmount === 0}
          >
            ×
          </button>
        </div>
      )}

      {/* THE RIGHT EDGE, as one column: Select, the picked member, the edit
          rail, the floor ladder. They each used to be pinned at their own
          guessed `top`, and the guesses drifted into each other and into Undo
          above them. Stacked in one flex column that starts under the top
          icons, they cannot overlap by construction. */}
      <div className={styles.rightStack}>
        {/* THE ARENA — top of the right edge, under the family's shield mark,
            the same place and the same mark in every app (Mitchell, 3 Dec
            2026). One tap in; in the Arena it reads Exit in the same spot. The
            rail cascade still owns opening it, so it asks by event. */}
        <button
          className={`${styles.arenaBtn} ${arenaOpen ? styles.arenaBtnOn : ''}`}
          onClick={() => window.dispatchEvent(new Event(FAMILY_ARENA_TOGGLE))}
          aria-pressed={arenaOpen}
          aria-label={arenaOpen ? 'Exit the Arena' : 'Open the Arena'}
          title={arenaOpen ? 'Exit the Arena' : 'Arena'}
          data-tour="rail-arena"
        >
          {arenaOpen ? <span className={styles.arenaExit} aria-hidden>✕</span> : <ArenaMark />}
          <span className={styles.arenaLabel} aria-hidden>{arenaOpen ? 'Exit' : 'Arena'}</span>
        </button>
        {/* EDIT RAIL — what you can do to the selection, as buttons that do the
            thing they are named after. This replaced a 3D gizmo (drei
            TransformControls arrows/rings on the model): the handles were hard to
            hit on a phone, they covered the component being edited, and they were
            forever buried in geometry. A tap here is unambiguous and lands one
            undo step.

            Only the verbs the selection can honestly express are shown — a floor
            is an axis-aligned rect with no rotation field, so it gets Move ·
            Stretch and no Rotate button that would spin nothing.

            Docked along the bottom edge on its own glass strip (26 Oct 2026) —
            it used to float down this right edge as dim marks nobody could see.
            The markup stays here; .editRail positions it. */}
        {/* TAP AGAIN TO GO DEEPER. There used to be a Whole / Member switch
            here; tapping the same spot again now steps through everything
            under the finger — wall, stud, floor, joist — and round again
            (see Viewer3D/tapCycle). All that is left to say is that it does. */}

        {/* A PICKED MEMBER, named, with the one verb that matters for it.
            The generic edit rail below is built around assemblies — move, stretch,
            rotate a wall — and none of that is what you want from a single stud.
            What you want is to SEE it, so this offers exactly that and says which
            stick you are holding. */}
        {/* NEVER STRANDED ON ONE STUD. Show all only lived on this rail while
            the stud was still picked, so a tap anywhere else, Esc, or leaving
            edit mode left the whole model hidden with no way back. While a
            member is isolated, the way back stays on screen. */}
        {isolatedMemberId && !(editMode && editSelected?.kind === 'member' && !traceMode && !calibrationMode) && (
          <div className={styles.memberRail}>
            <button className={`${styles.grainBtn} ${styles.grainBtnOn}`} onClick={() => setIsolatedMember(null)}>
              Show all
            </button>
          </div>
        )}
        {editMode && editSelected?.kind === 'member' && !traceMode && !calibrationMode && (
          <div className={styles.memberRail}>
            <span className={styles.editRailLabel}>{selectedMemberLabel ?? 'Member'}</span>
            <button
              className={`${styles.grainBtn} ${isolatedMemberId ? styles.grainBtnOn : ''}`}
              onClick={() => setIsolatedMember(isolatedMemberId ? null : editSelected.id)}
              aria-pressed={!!isolatedMemberId}
            >
              {isolatedMemberId ? 'Show all' : 'Isolate'}
            </button>
          </div>
        )}

        {/* EDITING WITH NOTHING SELECTED — the list of walls the app found is
            still the thing you came for, so it is offered without a selection. */}
        {editMode && !selectionEdit && !traceMode && !calibrationMode && !detectedWallsOpen && (
          <div className={styles.editRail}>
            <span className={styles.editRailLabel}>Edit</span>
            {detectedWallsEntry}
          </div>
        )}

        {/* The list itself. Transient — opened from the dock, closed with Done or
            Escape — and it takes the dock's place rather than stacking on top of
            it, so nothing overlaps on a 360px screen. */}
        {editMode && !traceMode && !calibrationMode && detectedWallsOpen && (
          <div className={styles.wallSheet}>
            <DetectedWallsPanel onClose={() => setDetectedWallsOpen(false)} />
          </div>
        )}

        {editMode && selectionEdit && !traceMode && !calibrationMode && !detectedWallsOpen && (
          <div className={styles.editRail} ref={editRailRef}>
            <span className={styles.editRailLabel}>{selectionEdit.label}</span>
            {askNow && (
              <div className={styles.editRailAsk} role="group" aria-label="Change the others like it?">
                <span className={styles.editRailAskText}>
                  {askNow.mark
                    ? `${askNow.mark}: all ${askNow.others.length + 1} ${askNoun} changed`
                    : `Change the ${askNow.others.length} ${askNoun} like this?`}
                </span>
                <div className={styles.editRailPair}>
                  <button className={`${styles.editRailBtn} ${styles.editRailBtnOn}`}
                    onClick={() => useAppStore.getState().answerTypicalAsk(true)}
                    aria-label={askNow.mark ? `Keep the change on all ${askNow.others.length + 1}` : `Change all ${askNow.others.length} the same, and mark them typical`}>
                    {askNow.mark ? 'OK' : `All ${askNow.others.length}`}
                  </button>
                  <button className={styles.editRailBtn}
                    onClick={() => useAppStore.getState().answerTypicalAsk(false)}
                    aria-label={askNow.mark ? `Just this one: put the other ${askNow.others.length} back and take this one out of ${askNow.mark}` : 'Just this one'}>
                    Just this one
                  </button>
                </div>
              </div>
            )}
            {/* A fire separation says so: "1 h rated", the code clause on hold. */}
            {wallRating && (
              <span className={styles.editRailCaption} title={wallRating}>{wallRating.match(/^\d+\s*h/)?.[0] ?? 'Rated'} rated</span>
            )}
            {detectedWallsEntry}

            {selectionEdit.verbs.includes('move') && (
              <>
                {/* Step size — same 1/6/12 ladder as the wall D-pad, so a "step"
                    means one thing everywhere. Tap to cycle. */}
                <button
                  className={styles.editRailStep}
                  onClick={() => setEditStep((s) => (s === 1 ? 6 : s === 6 ? 12 : 1))}
                  title="Change step size"
                >
                  {editStep} {activeUnit}
                </button>
                <div className={styles.editRailPad}>
                  <button style={{ gridArea: 'up' }} className={styles.editRailBtn}
                    onClick={() => selectionEdit.apply({ dz: -stepM })} aria-label="Move up">↑</button>
                  <button style={{ gridArea: 'left' }} className={styles.editRailBtn}
                    onClick={() => selectionEdit.apply({ dx: -stepM })} aria-label="Move left">←</button>
                  <button style={{ gridArea: 'right' }} className={styles.editRailBtn}
                    onClick={() => selectionEdit.apply({ dx: stepM })} aria-label="Move right">→</button>
                  <button style={{ gridArea: 'down' }} className={styles.editRailBtn}
                    onClick={() => selectionEdit.apply({ dz: stepM })} aria-label="Move down">↓</button>
                </div>
              </>
            )}

            {/* SIZE, BY AXIS — Mitchell, 31 Oct 2026: a countertop could only be
                stretched uniformly, so it could never be fitted to a run. These
                are the object's real Width and Depth, stepped in 6" — the same
                six inches a cabinet is sold in — and read back on the caption
                so you can see what the thing actually is while you size it.
                The card (⋯) still has the exact ft/in fields for a typed size. */}
            {selectionEdit.size && (() => {
              /* THE STEP MATCHES THE THING. Six inches is how a cabinet is sold
                 and the right nudge for a counter — on a 4" recessed can it is
                 not a nudge, it is a different fixture. So the step is roughly a
                 tenth of what is selected, rounded to a number a person would
                 say out loud: 1", 2", 3", 6", 12". A can moves in inches, a
                 sofa in feet, one control. */
              const stepFor = (metres: number) => {
                const raw = (metres / 0.0254) * 0.1
                const inches = raw <= 1 ? 1 : raw <= 2 ? 2 : raw <= 4 ? 3 : raw <= 8 ? 6 : 12
                return inches * 0.0254
              }
              const size = selectionEdit.size
              const sw = stepFor(size.w)
              const sd = stepFor(size.d)
              return (
                <>
                  <div className={styles.editRailGroup}>
                    <span className={styles.editRailCaption}>
                      Size W {Math.round(size.w / 0.0254)}″
                    </span>
                    <div className={styles.editRailPair}>
                      <button className={styles.editRailBtn} aria-label={`Narrower by ${Math.round(sw / 0.0254)} inches`}
                        onClick={() => size.set('W', size.w - sw)}>−</button>
                      <button className={styles.editRailBtn} aria-label={`Wider by ${Math.round(sw / 0.0254)} inches`}
                        onClick={() => size.set('W', size.w + sw)}>+</button>
                    </div>
                  </div>
                  <div className={styles.editRailGroup}>
                    <span className={styles.editRailCaption}>
                      Size D {Math.round(size.d / 0.0254)}″
                    </span>
                    <div className={styles.editRailPair}>
                      <button className={styles.editRailBtn} aria-label={`Shallower by ${Math.round(sd / 0.0254)} inches`}
                        onClick={() => size.set('D', size.d - sd)}>−</button>
                      <button className={styles.editRailBtn} aria-label={`Deeper by ${Math.round(sd / 0.0254)} inches`}
                        onClick={() => size.set('D', size.d + sd)}>+</button>
                    </div>
                  </div>
                </>
              )
            })()}

            {selectionEdit.verbs.includes('rotate') && (
              <div className={styles.editRailGroup}>
                <span className={styles.editRailCaption}>Rotate</span>
                <div className={styles.editRailPair}>
                  <button className={styles.editRailBtn} aria-label="Rotate left 15 degrees"
                    onClick={() => selectionEdit.apply({ rot: -ROT_STEP })}>↺</button>
                  <button className={styles.editRailBtn} aria-label="Rotate right 15 degrees"
                    onClick={() => selectionEdit.apply({ rot: ROT_STEP })}>↻</button>
                  {selectionEdit.size && (
                    /* QUARTER TURN — for the things that are not square.
                       A tub, a counter run, a bed: whether it fits is mostly
                       which way it lies, and the only way to find out was six
                       taps of 15°. One tap stands it along the other wall. */
                    <button
                      className={styles.editRailBtn}
                      aria-label="Turn 90 degrees"
                      title="Turn 90° — stand it along the other wall"
                      onClick={() => selectionEdit.apply({ rot: Math.PI / 2 })}
                    >
                      <span style={{ fontSize: 12, fontWeight: 700 }}>90°</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {doorSwingEdit && (
              <div className={styles.editRailGroup}>
                <span className={styles.editRailCaption}>Swing</span>
                <div className={styles.editRailPair}>
                  {doorSwingEdit.hand && (
                    <button className={styles.editRailBtn}
                      aria-label={`${doorSwingEdit.hand === 'LH' ? 'Left' : 'Right'} hand. Tap for ${doorSwingEdit.hand === 'LH' ? 'right' : 'left'} hand`}
                      title="Hand: from the side it opens toward, which side the hinges are on"
                      onClick={doorSwingEdit.flipHand}>
                      <span style={{ fontSize: 13, fontWeight: 700 }}>{doorSwingEdit.hand}</span>
                    </button>
                  )}
                  <button className={styles.editRailBtn}
                    aria-label={`Swings ${doorSwingEdit.out ? 'out' : 'in'}. Tap to swing ${doorSwingEdit.out ? 'in' : 'out'}`}
                    title="Which side of the wall it opens to"
                    onClick={doorSwingEdit.flipSide}>
                    <span style={{ fontSize: 13, fontWeight: 700 }}>{doorSwingEdit.out ? 'Out' : 'In'}</span>
                  </button>
                </div>
              </div>
            )}

            {editSelected?.kind === 'object' && (
              <div className={styles.editRailGroup}>
                <span className={styles.editRailCaption}>Copy</span>
                <button
                  className={styles.editRailBtn}
                  aria-label="Duplicate this object"
                  title="Duplicate — drops a copy beside it"
                  onClick={() => {
                    const id = clonePlacedObject(editSelected.id)
                    if (id) setEditSelected({ kind: 'object', id })
                  }}
                >⧉</button>
              </div>
            )}
            {/* TYP. — this one stands for every one like it. Tap TYP to give it
                a mark (D1, W1, WT1); "All" pulls every door, window or wall of
                the same type into the mark and gives them this one's size and
                framing. After that, change one and the rest follow. */}
            {typEdit && (
              <div className={styles.editRailGroup}>
                <span className={styles.editRailCaption}>
                  {typEdit.mark ? `${typEdit.mark} · ${typEdit.count}` : 'Typical'}
                </span>
                <div className={styles.editRailPair}>
                  <button
                    className={`${styles.editRailBtn} ${typEdit.mark ? styles.editRailBtnOn : ''}`}
                    aria-pressed={!!typEdit.mark}
                    aria-label={typEdit.mark ? `Typical ${typEdit.mark}: tap to take this one out` : `Make this ${selectionEdit.label.toLowerCase()} typical`}
                    title={typEdit.mark ? `${typEdit.mark}: change one and the rest follow. Tap to take this one out.` : 'Typical: give it a mark, like D1 on a door schedule'}
                    onClick={typEdit.toggle}
                  ><span style={{ fontSize: 11, fontWeight: 700 }}>TYP</span></button>
                  {typEdit.like > 0 && (
                    <button
                      className={styles.editRailBtn}
                      aria-label={`Make all ${typEdit.like} like this ${selectionEdit.label.toLowerCase()} the same`}
                      title={`Make the other ${typEdit.like} like this match it, and join ${typEdit.mark ?? 'its typical'}`}
                      onClick={typEdit.all}
                    ><span style={{ fontSize: 11, fontWeight: 700 }}>All {typEdit.like}</span></button>
                  )}
                </div>
              </div>
            )}
            {selectionEdit.verbs.includes('stretch') && (
              <div className={styles.editRailGroup}>
                <span className={styles.editRailCaption}>Stretch</span>
                <div className={styles.editRailPair}>
                  <button className={styles.editRailBtn} aria-label="Shrink"
                    onClick={() => selectionEdit.apply({ factor: 1 / STRETCH_STEP })}>−</button>
                  <button className={styles.editRailBtn} aria-label="Grow"
                    onClick={() => selectionEdit.apply({ factor: STRETCH_STEP })}>+</button>
                </div>
              </div>
            )}

            {/* SPECS — the property card, on request only.
                Selecting something used to raise the card by itself, so you could
                not tap a thing to nudge it without a panel landing in front of the
                model. The rail already does move/rotate/stretch/X-ray/delete; this
                is only for what the rail cannot say — a door's swing, a board type.
                Tap again to put it away. */}
            <div className={styles.editRailGroup}>
              <span className={styles.editRailCaption}>Specs</span>
              <button
                className={`${styles.editRailBtn} ${activePanel ? styles.editRailBtnOn : ''}`}
                aria-pressed={!!activePanel}
                aria-label={`Specs for this ${selectionEdit.label.toLowerCase()}`}
                title={activePanel ? 'Hide specs' : `Specs for this ${selectionEdit.label.toLowerCase()}`}
                onClick={() => openSelectionPanel()}
              >⋯</button>
            </div>

            {/* X-RAY — the answer to "how do I make this see-through?".
                Captioned, not just an icon, because the whole problem was that
                nobody could find it: it lived inside the wall panel AND the object
                panel, worded differently in each, and floors and roofs had no way
                to do it at all. One mark, one word, same place for everything you
                can select. Accent when it is on, so the rail tells you the state
                of the thing you are looking at. */}
            {selectionEdit.xray && (
              <div className={styles.editRailGroup}>
                <span className={styles.editRailCaption}>X-ray</span>
                <button
                  className={`${styles.editRailBtn} ${selectionEdit.xray.on ? styles.editRailBtnOn : ''}`}
                  aria-pressed={selectionEdit.xray.on}
                  aria-label={`X-ray this ${selectionEdit.label.toLowerCase()}`}
                  title={selectionEdit.xray.on
                    ? 'X-ray on — tap to make solid again'
                    : `See through this ${selectionEdit.label.toLowerCase()}`}
                  onClick={() => selectionEdit.xray!.toggle()}
                >◐</button>
              </div>
            )}

            {/* EXPLODE PARTS — the second explode, which edit mode had locked out.
                There have always been two: the slider, which lifts the whole model
                apart by layer, and this one, which blows a SINGLE thing into its
                pieces — the studs out of a wall, the parts out of a fixture. But
                its only buttons lived inside the wall panel and the object panel,
                and selecting something in edit mode deliberately suppresses those
                panels (`activePanel: s.editMode ? null : 'wall'`). So the mode was
                still there and had no door: you could not reach it the new way of
                working at all.
                Same remedy as X-ray directly above — one mark, one word, same
                place, for everything that can express it. */}
            {(editSelected?.kind === 'wall' || editSelected?.kind === 'object') && (() => {
              const isWall = editSelected.kind === 'wall'
              const on = isWall ? wallDetailExplode : detailExplodeId === editSelected.id
              return (
                <div className={styles.editRailGroup}>
                  <span className={styles.editRailCaption}>Explode</span>
                  <button
                    className={`${styles.editRailBtn} ${on ? styles.editRailBtnOn : ''}`}
                    aria-pressed={on}
                    aria-label={`Explode this ${selectionEdit.label.toLowerCase()} into its parts`}
                    title={on
                      ? 'Collapse back together'
                      : `Explode this ${selectionEdit.label.toLowerCase()} into its parts`}
                    onClick={() => {
                      if (isWall) setWallDetailExplode(!wallDetailExplode)
                      else setDetailExplodeId(on ? null : editSelected.id)
                    }}
                  >✳</button>
                </div>
              )
            })()}

            {/* DELETE. The one verb every selection has, and it was the one the
                rail could not do — each type's delete lived in its own panel, so
                selecting something in edit mode meant leaving edit mode to remove
                it. Last in the rail, away from the movement controls, because it
                is the destructive one. */}
            <div className={styles.editRailGroup}>
              <button
                className={`${styles.editRailBtn} ${styles.editRailDanger}`}
                aria-label={`Delete ${selectionEdit.label.toLowerCase()}`}
                title={`Delete this ${selectionEdit.label.toLowerCase()}`}
                onClick={() => selectionEdit.remove()}
              >🗑</button>
            </div>

            {/* STAIR CONFIGURATOR — in the rail, not in a panel.
                It started life inside the object property card, which covers the
                model the moment it opens: you cannot watch a stair relay while the
                thing telling you about it is sitting on top of it. The rail is the
                established idiom for "what you can do to the selection" — marks on
                the chrome edge, no container, nothing over the workspace — so the
                configurator belongs here with the rest of them. */}
            {stairEdit && (
              <>
                <div className={styles.editRailGroup}>
                  <span className={styles.editRailCaption}>Built of</span>
                  <div className={styles.editRailPair}>
                    {STAIR_MATERIALS.map(({ key: m, label, short }) => (
                      <button key={m}
                        className={`${styles.editRailBtn} ${stairEdit.material === m ? styles.editRailBtnOn : ''}`}
                        // A word, not a number: as wide as it needs, 48px to tap.
                        style={{ width: 'auto', minWidth: 48, height: 48, padding: '0 6px', fontSize: 13 }}
                        aria-pressed={stairEdit.material === m}
                        aria-label={`${label} stair`}
                        onClick={() => stairEdit.set({ stairMaterial: m })}
                      >{short}</button>
                    ))}
                  </div>
                </div>
                <div className={styles.editRailGroup}>
                  <span className={styles.editRailCaption}>Tread</span>
                  <div className={styles.editRailPair}>
                    {[10, 11, 12].map((inches) => (
                      <button key={inches}
                        className={`${styles.editRailBtn} ${stairEdit.treadIn === inches ? styles.editRailBtnOn : ''}`}
                        onClick={() => stairEdit.set({ treadM: inches * 0.0254 })}
                      >{inches}</button>
                    ))}
                  </div>
                </div>
                <div className={styles.editRailGroup}>
                  <span className={styles.editRailCaption}>Width</span>
                  <div className={styles.editRailPair}>
                    {[36, 42, 48].map((inches) => (
                      <button key={inches}
                        className={`${styles.editRailBtn} ${stairEdit.widthIn === inches ? styles.editRailBtnOn : ''}`}
                        onClick={() => stairEdit.set({ stairWidthM: inches * 0.0254 })}
                      >{inches}</button>
                    ))}
                  </div>
                </div>
                <div className={styles.editRailGroup}>
                  <span className={styles.editRailCaption}>Landing</span>
                  <div className={styles.editRailPair}>
                    {/* A turn IS a landing, so "none" only appears on a straight run. */}
                    {stairEdit.straight && (
                      <button
                        className={`${styles.editRailBtn} ${stairEdit.landingIn === 0 ? styles.editRailBtnOn : ''}`}
                        onClick={() => stairEdit.set({ landingM: null })}
                      >∅</button>
                    )}
                    {[36, 48].map((inches) => (
                      <button key={inches}
                        className={`${styles.editRailBtn} ${stairEdit.landingIn === inches ? styles.editRailBtnOn : ''}`}
                        onClick={() => stairEdit.set({ landingM: inches * 0.0254 })}
                      >{inches}</button>
                    ))}
                  </div>
                </div>
                {/* The solve, as a mark rather than a read-out panel. */}
                <span className={styles.editRailNote}>
                  {stairEdit.riserCount}R @ {stairEdit.riserIn}"
                </span>
                {stairEdit.problems.length > 0 && (
                  <span className={styles.editRailWarn} title={stairEdit.problems.join('\n')}>
                    ⚠ {stairEdit.problems.length}
                  </span>
                )}
              </>
            )}
          </div>
        )}

        {/* Floor bar — one floor on its own, then one room on it (FloorBar.tsx,
            docs/INTERACTIONS.md). Tap a floor to show it alone, hold it to fade it.
            Shown for a one-storey building too: the floor is the way into its
            rooms. */}
        {/* Stays hidden mid-trace on purpose — you're placing points, not
            inspecting floors, and the workspace stays clear while you tap. */}
        {/* Hidden while the EDIT RAIL is using this slot — the two share the right
            edge and take turns rather than competing for it. */}
        {hasDrawings && !calibrationMode && !traceMode && availableFloors.length > 0
          && !(editMode && selectionEdit) && (
          // More than three floors go two to a row: a 5- or 6-storey column of
          // 48px buttons ran down into the brightness slider.
          <FloorBar floors={availableFloors} />
        )}
      </div>

      {/* Ambient inference nudge — gentle "snap flush?" prompt, bottom-centre. */}
      <InferencePrompt />

      {/* STAND THEM UP — the next step, on the perimeter where it can be seen.
          See .standUpChip. Shown only while there is something read off a plan
          and nothing built from it yet, so it is a step rather than chrome. */}
      {/* Reading a print: same place the next step appears, because it IS the
          step in progress. A readout, except for Skip. */}
      {readingPct !== null && (
        <div className={styles.readingChip}>
          <span role="status" aria-live="polite">
            Reading the print <span className={styles.readingChipPct}>{readingPct}%</span>
          </span>
          {/* THE WAY OUT. On a phone a big sheet could sit here for minutes.
              The print is what you draw on; what is read off it is extra. */}
          {activeDrawingId && (
            <button type="button" className={styles.readingSkip}
              onClick={() => skipReading(activeDrawingId)}
              aria-label="Skip reading and show the print">
              Skip
            </button>
          )}
        </div>
      )}

      {/* THE SCALE, CHECKED BY EYE. One slipped tap used to give a wrong scale
          that only showed later, as huge walls, with the way back buried in
          Settings. Now the sheet's size under the new scale is said straight
          away, with Redo right beside it. Walls already drawn re-measure when
          the scale is redone: they are kept in print pixels. */}
      {scaleNotice && !calibrationMode && (
        <div className={styles.scaleNotice} role="status">
          <span className={styles.ceilingNoticeText}>
            Scale set: this sheet is about {sheetSizeText(scaleNotice.widthMm, scaleNotice.heightMm, unitForScale)}. Look right?
          </span>
          <button
            className={styles.ceilingNoticeBtn}
            onClick={() => {
              const fp = useFloorplanLocalStore.getState()
              const wasTracing = fp.traceMode
              setScaleNotice(null)
              recalibrate()
              if (wasTracing) fp.setPendingTraceAfterCalibration(true)
              fp.setDrawerOpen('build', true)
            }}
          >Redo scale</button>
          <button className={styles.ceilingNoticeBtn} onClick={() => setScaleNotice(null)}>Looks right</button>
        </div>
      )}
      {ceilingNotice !== null && (
        <div className={styles.ceilingNotice} style={nextStep ? { bottom: 'calc(env(safe-area-inset-bottom, 0px) + 76px)' } : undefined} role="status">
          <span className={styles.ceilingNoticeText}>
            No ceiling over that light{ceilingNotice > 0 ? ` on floor ${ceilingNotice + 1}` : ''} yet.
          </span>
          <button
            className={styles.ceilingNoticeBtn}
            onClick={() => { useAppStore.getState().putCeilingOn(); setCeilingNotice(null) }}
          >Add ceiling</button>
          <button className={styles.ceilingNoticeBtn} onClick={() => setCeilingNotice(null)}>Not now</button>
        </div>
      )}
      {nextStep && (
        <button className={styles.standUpChip} onClick={nextStep.run}>
          {nextStep.label}
          {nextStep.note && <span className={styles.standUpChipCount}>{nextStep.note}</span>}
        </button>
      )}

      {/* THE G.C. IS OUT.
          It was an ambient assistant that spoke up when the workspace went
          quiet: one suggestion at a time, with a button that did the step. Two
          things retired it. It talked over the work — it arrived unasked across
          the top of the frame, including in the footage, offering to stand up
          walls that were already standing. And the one action it alone could
          reach, "Stand them up", was the end of the whole intake workflow
          hanging off a bubble that dismissed itself after fifteen seconds. That
          action is now a step in the Build drawer, where it can be found twice.
          `generalContractor.ts` and its tests are left in place: the suggestion
          ladder is sound work and the next thing that needs to know "what is
          the next step here" should read it rather than write it again. */}

      {/* The guided "build a whole house" walkthrough (its own persistent card). */}
      <TutorialCoach />

      {/* Shown only when a locked feature was reached for — it names what, and
          renders nothing at all until then. */}
      <UpgradeSheet />
    </div>
  )
}
