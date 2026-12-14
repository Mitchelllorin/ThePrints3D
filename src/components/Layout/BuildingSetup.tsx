/**
 * NEW BUILDING — a multi-family job set up in one place.
 *
 * How many wood storeys, a podium under them or not (cast concrete, or a
 * steel stud ground floor with suites at grade, as Describe it builds), sprinklered,
 * suites per floor. The BC Building Code size check runs as you change them
 * (BCBC 2024 3.2.2.51: 6 storeys, 18 m, building area by storeys), and one
 * button stacks the ground floor's exterior walls up through every storey, so
 * a five-storey shell is one trace and one tap instead of five.
 *
 * The podium and the rated walls between suites are noted here with their
 * articles; framing them in 3D is the next step of this workflow.
 */
import { useAppStore } from '../../store/useAppStore'
import { useConfigStore } from '../../store/useConfigStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { FLOOR_ASSEMBLY_H } from '../../services/framingGeometry'
import { checkGroupC6Storey, PODIUM, SUITE_SEPARATION, GROUP_C_6_STOREY_ASSEMBLIES } from '../../services/bcbc/multiFamily'
import { MAX_LEVELS, levelLabel } from '../../data/traceLayers'
import { MAX_BELOW_GRADE } from '../../services/levels'
import styles from './WorkspaceLayout.module.css'

/** Footprint of the ground floor from its walls, m², or null without a scale. */
function footprintM2(): number | null {
  const app = useAppStore.getState()
  const d = app.drawings.find((x) => x.id === app.floorplanOverlay.drawingId) ?? app.drawings[0]
  if (!d?.scaleMmPerPx) return null
  const ground = d.parsedWalls.filter((w) => (w.level ?? 0) === 0)
  if (ground.length < 3) return null
  const xs = ground.flatMap((w) => [w.x1, w.x2]), ys = ground.flatMap((w) => [w.y1, w.y2])
  const wMm = (Math.max(...xs) - Math.min(...xs)) * d.scaleMmPerPx
  const dMm = (Math.max(...ys) - Math.min(...ys)) * d.scaleMmPerPx
  return (wMm * dMm) / 1e6
}

function Stepper({ label, val, min, max, onChange }: {
  label: string; val: number; min: number; max: number; onChange: (v: number) => void
}) {
  return (
    <div className={styles.settingRow}>
      <span className={styles.settingLabel}>{label}</span>
      <span style={{ display: 'inline-flex', alignItems: 'center', marginLeft: 'auto' }}>
        <button type="button" className={styles.stepBtn} onClick={() => onChange(Math.max(min, val - 1))} aria-label={`${label} one less`}>−</button>
        <span className={styles.settingVal} style={{ minWidth: 28, textAlign: 'center' }} aria-live="polite">{val}</span>
        <button type="button" className={styles.stepBtn} onClick={() => onChange(Math.min(max, val + 1))} aria-label={`${label} one more`}>+</button>
      </span>
    </div>
  )
}

function Check({ label, val, onChange }: { label: string; val: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={styles.settingRow} style={{ cursor: 'pointer' }}>
      <span className={styles.settingLabel}>{label}</span>
      <input type="checkbox" checked={val} onChange={(e) => onChange(e.target.checked)} style={{ accentColor: 'var(--bp-accent, #38bdf8)', width: 20, height: 20 }} />
    </label>
  )
}

export default function BuildingSetup() {
  const cfg = useConfigStore()
  const set = useConfigStore((s) => s.set)
  // Read so the check re-runs when the walls or the scale change.
  useAppStore((s) => s.drawings)
  const area = footprintM2()
  const storeyH = (cfg.ceilingHeightM ?? 2.44) + FLOOR_ASSEMBLY_H
  // 3.2.2.51.(1)(c) measures from the floor of the first storey to the
  // uppermost floor level: the podium is a separate building under 3.2.1.2,
  // so the count starts at the first wood floor.
  const heightM = (cfg.mfStoreys - 1) * storeyH
  const findings = checkGroupC6Storey({
    storeys: cfg.mfStoreys, heightM, buildingAreaM2: area ?? 0, sprinklered: cfg.mfSprinklered,
  }).filter((f) => area != null || !f.ref.endsWith('(d)'))
  const levels = cfg.mfStoreys + (cfg.mfPodium ? 1 : 0)
  const below = cfg.mfPodium ? cfg.mfParkadeLevels ?? 0 : 0
  const hasWalls = useAppStore((s) => {
    const d = s.drawings.find((x) => x.id === s.floorplanOverlay.drawingId) ?? s.drawings[0]
    return (d?.parsedWalls ?? []).some((w) => (w.level ?? 0) === 0)
  })

  /** Stack the ground floor's exterior walls up through every storey. */
  const setUpFloors = () => {
    const app = useAppStore.getState()
    const d = app.drawings.find((x) => x.id === app.floorplanOverlay.drawingId) ?? app.drawings[0]
    if (!d) return
    set({ buildType: 'residential-multi' })
    for (let lv = 0; lv < levels - 1; lv++) {
      useAppStore.getState().carryWallsUp(d.id, lv)
      useAppStore.getState().carryFloorUp?.(lv)
    }
    // Over a podium: the ground storey made concrete or steel stud, and the
    // outline cast as foundation walls down through each parkade level. The
    // same step Describe it takes, so a building drawn by hand comes out the same.
    if (cfg.mfPodium) {
      useAppStore.getState().standDrawnMultiFamily(d.id, {
        podium: true, parkadeLevels: below, woodStoreys: cfg.mfStoreys, ground: cfg.mfGround,
      })
    }
    useFloorplanLocalStore.getState().setActiveLevel(0)
  }

  return (
    <>
      <Stepper label="Wood storeys" val={cfg.mfStoreys} min={1} max={MAX_LEVELS - (cfg.mfPodium ? 1 : 0)} onChange={(v) => set({ mfStoreys: v })} />
      <Check label="Podium under them (not wood)" val={cfg.mfPodium} onChange={(v) => set({ mfPodium: v, mfStoreys: Math.min(cfg.mfStoreys, MAX_LEVELS - (v ? 1 : 0)) })} />
      {cfg.mfPodium && (
        <div className={styles.choiceRow} role="radiogroup" aria-label="Ground floor">
          <span className={styles.settingLabel}>Ground floor</span>
          <span className={styles.choiceOpts}>
            {([['concrete', 'Cast concrete'], ['steel', 'Steel stud, suites']] as const).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={cfg.mfGround === v}
                className={`${styles.choiceBtn} ${cfg.mfGround === v ? styles.choiceBtnOn : ''}`}
                onClick={() => set({ mfGround: v })}
              >
                {label}
              </button>
            ))}
          </span>
        </div>
      )}
      {cfg.mfPodium && (
        <Stepper label="Parkade levels below grade" val={below} min={0} max={MAX_BELOW_GRADE} onChange={(v) => set({ mfParkadeLevels: v })} />
      )}
      <Check label="Sprinklered throughout" val={cfg.mfSprinklered} onChange={(v) => set({ mfSprinklered: v })} />
      <Stepper label="Suites per floor" val={cfg.mfSuitesPerFloor} min={1} max={60} onChange={(v) => set({ mfSuitesPerFloor: v })} />

      <p className={styles.sectionNote} style={{ marginTop: 8 }}>
        Wood frame, BCBC 2024 3.2.2.51:
      </p>
      <ul style={{ listStyle: 'none', margin: '2px 0 6px', padding: 0, fontSize: 12, lineHeight: 1.45 }}>
        {findings.map((f) => (
          <li key={f.ref} style={{ color: f.ok ? 'var(--bp-text, #f1f5f9)' : '#fca5a5' }}>
            {f.ok ? '✓' : '✕'} {f.text} <span style={{ opacity: 0.65 }}>({f.ref})</span>
          </li>
        ))}
        {area == null && <li style={{ opacity: 0.75 }}>Building area: set the scale and draw the ground floor to check it.</li>}
      </ul>
      <p className={styles.sectionNote}>
        {cfg.mfStoreys * cfg.mfSuitesPerFloor} suites. {SUITE_SEPARATION.text} ({SUITE_SEPARATION.ref})
      </p>
      {cfg.mfPodium && cfg.mfGround === 'concrete' && (
        <p className={styles.sectionNote}>
          Podium: {PODIUM.rules[0].text} ({PODIUM.rules[0].ref})
        </p>
      )}
      <p className={styles.sectionNote}>
        {GROUP_C_6_STOREY_ASSEMBLIES[1].text}; {GROUP_C_6_STOREY_ASSEMBLIES[3].text.toLowerCase()} ({GROUP_C_6_STOREY_ASSEMBLIES[1].ref}, {GROUP_C_6_STOREY_ASSEMBLIES[3].ref})
      </p>

      <button className={styles.specBtn} onClick={setUpFloors} disabled={!hasWalls}>
        Stack the walls up: {levelLabel(0)} to {levelLabel(levels - 1)}{below > 0 ? `, and down to P${below}` : ''}
      </button>
      {!hasWalls && <p className={styles.sectionNote}>Draw the ground floor's outside walls first; this stacks them up through every storey.</p>}
    </>
  )
}
