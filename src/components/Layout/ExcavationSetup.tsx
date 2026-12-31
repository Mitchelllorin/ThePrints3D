/**
 * EXCAVATION — what a house is dug for, picked in Build like every other
 * system: the dig (full basement, crawlspace, slab on grade or none), how the
 * sides of a deep dig are held, and whether the model shows it open or
 * backfilled. Under the pickers, the dig's depth and its volumes as plain
 * text, and the code lines each size comes from (services/excavation).
 *
 * Describe it asks the same first question; this is where it is changed
 * after. Shown on a house job; a multi-family building has its own ground.
 */
import { useAppStore } from '../../store/useAppStore'
import { useConfigStore } from '../../store/useConfigStore'
import { CEILING_TYPES } from '../../data/traceLayers'
import { FLOOR_ASSEMBLY_H } from '../../services/framingGeometry'
import { overlayPixelToWorld } from '../../services/wallFramingPlan'
import { formatMeasureMm } from '../../services/unitConverter'
import { DIG_LABEL, SIDES_LABEL, STAGE_LABEL, EXCAVATION, digNotes, type DigKind, type DigSides, type DigStage } from '../../services/excavation'
import { excavationScene } from '../../services/excavationScene'
import styles from './WorkspaceLayout.module.css'

/** The same segmented picker Settings uses: label on top, 48px options under it. */
export function Choice<T extends string>({ label, val, opts, onChange }: {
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

const DIGS: DigKind[] = ['basement', 'crawlspace', 'slab', 'none']
const SIDES: DigSides[] = ['sloped', 'shored']
const STAGES: DigStage[] = ['open', 'backfilled']

const isFloor = (f: { elementType?: string }) => !CEILING_TYPES.has(f.elementType ?? '')

export default function ExcavationSetup() {
  const dig = useConfigStore((s) => s.houseDig)
  const sides = useConfigStore((s) => s.digSides)
  const stage = useConfigStore((s) => s.digStage)
  const activeUnit = useConfigStore((s) => s.activeUnit)
  const lengthFormat = useConfigStore((s) => s.lengthFormat)
  const set = useConfigStore((s) => s.set)
  const floorsAreas = useAppStore((s) => s.floorsAreas)
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)

  const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0] ?? null
  const toPx = overlayPixelToWorld(overlay, drawing?.rasterWidth ?? 1400, drawing?.rasterHeight ?? 900)
  const a = toPx(0, 0), b = toPx(100, 0)
  const mPerPx = Math.hypot(b.x - a.x, b.z - a.z) / 100
  const scene = excavationScene(floorsAreas, mPerPx, { dig, sides, stage, floorDepthM: FLOOR_ASSEMBLY_H, isFloor })
  const mm = (m: number) => formatMeasureMm(m * 1000, activeUnit, lengthFormat)
  const m3 = (v: number) => (activeUnit === 'ft' || activeUnit === 'in'
    ? `${Math.round(v * 1.30795)} cu yd`
    : `${Math.round(v)} m³`)

  // The ground floor as drawn: joists over a basement or crawlspace, a slab on grade.
  const ground = floorsAreas.filter((f) => (f.level ?? 0) === 0 && isFloor(f))
  const main = ground.reduce<(typeof ground)[number] | null>((best, f) => {
    const ar = Math.abs((f.x2 - f.x1) * (f.y2 - f.y1))
    return !best || ar > Math.abs((best.x2 - best.x1) * (best.y2 - best.y1)) ? f : best
  }, null)
  const mainIsSlab = /slab/i.test(main?.elementType ?? '')
  const mismatch = main && dig !== 'none' && (dig === 'slab') !== mainIsSlab

  return (
    <>
      <Choice label="Dig" val={dig} opts={DIGS.map((v) => ({ v, text: DIG_LABEL[v] }))} onChange={(v) => set({ houseDig: v })} />
      {dig === 'basement' && (
        <Choice label="Sides of the dig" val={sides} opts={SIDES.map((v) => ({ v, text: SIDES_LABEL[v] }))} onChange={(v) => set({ digSides: v })} />
      )}
      {dig !== 'none' && (
        <Choice label="Show" val={stage} opts={STAGES.map((v) => ({ v, text: STAGE_LABEL[v] }))} onChange={(v) => set({ digStage: v })} />
      )}

      {dig !== 'none' && !scene && (
        <p className={styles.sectionNote}>Draw the ground floor to see the dig.</p>
      )}
      {scene && (
        <>
          <p className={styles.sectionNote} style={{ marginTop: 8 }}>
            {mm(scene.depthM)} deep from grade to the bottom of the footings. About {m3(scene.digM3)} to dig and {m3(scene.backfillM3)} to backfill.
          </p>
          {mismatch && (
            <p className={styles.sectionNote}>
              {dig === 'slab'
                ? 'The ground floor is drawn with joists. A slab on grade has none, so change the floor to a concrete slab.'
                : `The ground floor is drawn as a slab. A ${dig === 'basement' ? 'basement' : 'crawlspace'} has joists over it, so change the floor to joists.`}
            </p>
          )}
          <ul style={{ listStyle: 'none', margin: '2px 0 6px', padding: 0, fontSize: 12, lineHeight: 1.45 }}>
            {digNotes(dig as Exclude<DigKind, 'none'>, sides, scene.depthM).map((n) => <li key={n}>{n}</li>)}
          </ul>
          <p className={styles.sectionNote}>
            Footings drawn at the code's minimum for the storeys drawn; your engineer or your usual sizes can go bigger. {EXCAVATION.workingRoomRef}.
          </p>
        </>
      )}
    </>
  )
}
