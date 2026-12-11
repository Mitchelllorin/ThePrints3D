/**
 * NEW BUILDING — a multi-family job set up in one place.
 *
 * How many wood storeys (Level 1 up), how many parkade levels under them (P1
 * down), sprinklered, suites per floor. The BC Building Code size check runs
 * as you change them (BCBC 2024 3.2.2.51: 6 storeys, 18 m, building area by
 * storeys), and one button stacks Level 1's exterior walls up through every
 * storey, so a five-storey shell is one trace and one tap instead of five.
 *
 * The parkade count belongs to the job (useAppStore.levelNaming): changing it
 * adds or takes away levels under Level 1 and every storey keeps its name.
 */
import { useAppStore } from '../../store/useAppStore'
import { useConfigStore } from '../../store/useConfigStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { FLOOR_ASSEMBLY_H } from '../../services/framingGeometry'
import { checkGroupC6Storey, PODIUM, PARKADE, SUITE_SEPARATION, GROUP_C_6_STOREY_ASSEMBLIES } from '../../services/bcbc/multiFamily'
import { MAX_WOOD, MAX_PARKADE, levelLabel, gradeLevel } from '../../data/traceLayers'
import styles from './WorkspaceLayout.module.css'

/** Footprint of Level 1 from its walls, m², or null without a scale. */
function footprintM2(): number | null {
  const app = useAppStore.getState()
  const d = app.drawings.find((x) => x.id === app.floorplanOverlay.drawingId) ?? app.drawings[0]
  if (!d?.scaleMmPerPx) return null
  const g = gradeLevel(app.levelNaming)
  const ground = d.parsedWalls.filter((w) => (w.level ?? 0) === g)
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
  const naming = useAppStore((s) => s.levelNaming)
  const setParkadeLevels = useAppStore((s) => s.setParkadeLevels)
  const parkade = naming.belowGrade
  // A described building: its storeys, parkade and suites are Building options,
  // which lay it out again. Here they would only change the numbers.
  const described = useAppStore((s) => !!s.jobSpec?.aptStoreys || s.jobSpec?.parkadeLevels !== undefined || !!s.jobSpec?.suitesPerFloor)
  const named = { ...naming, style: 'levels' as const }
  const g = gradeLevel(naming)
  // Read so the check re-runs when the walls or the scale change.
  useAppStore((s) => s.drawings)
  const area = footprintM2()
  const storeyH = (cfg.ceilingHeightM ?? 2.44) + FLOOR_ASSEMBLY_H
  // 3.2.2.51.(1)(c) measures from the floor of the first storey to the
  // uppermost floor level: a basement parkade is a separate building under
  // 3.2.1.2, so the count starts at Level 1.
  const heightM = (cfg.mfStoreys - 1) * storeyH
  const findings = checkGroupC6Storey({
    storeys: cfg.mfStoreys, heightM, buildingAreaM2: area ?? 0, sprinklered: cfg.mfSprinklered,
  }).filter((f) => area != null || !f.ref.endsWith('(d)'))
  const top = g + cfg.mfStoreys - 1
  const hasWalls = useAppStore((s) => {
    const d = s.drawings.find((x) => x.id === s.floorplanOverlay.drawingId) ?? s.drawings[0]
    const at = gradeLevel(s.levelNaming)
    return (d?.parsedWalls ?? []).some((w) => (w.level ?? 0) === at)
  })

  /** Stack Level 1's exterior walls up through every wood storey. */
  const setUpFloors = () => {
    const app = useAppStore.getState()
    const d = app.drawings.find((x) => x.id === app.floorplanOverlay.drawingId) ?? app.drawings[0]
    if (!d) return
    set({ buildType: 'residential-multi' })
    app.setLevelStyle('levels')
    for (let lv = g; lv < top; lv++) {
      useAppStore.getState().carryWallsUp(d.id, lv)
      useAppStore.getState().carryFloorUp?.(lv)
    }
    useFloorplanLocalStore.getState().setActiveLevel(g)
  }

  return (
    <>
      {!described && (
        <>
          <Stepper label="Wood storeys (Level 1 up)" val={cfg.mfStoreys} min={1} max={MAX_WOOD} onChange={(v) => set({ mfStoreys: v })} />
          <Stepper label={parkade ? `Parkade levels (P1${parkade > 1 ? ` to P${parkade}` : ''})` : 'Parkade levels'} val={parkade} min={0} max={MAX_PARKADE}
            onChange={(v) => { setParkadeLevels(v); set({ mfPodium: v > 0 }) }} />
        </>
      )}
      <Check label="Sprinklered throughout" val={cfg.mfSprinklered} onChange={(v) => set({ mfSprinklered: v })} />
      {!described && (
        <Stepper label="Suites per floor" val={cfg.mfSuitesPerFloor} min={1} max={60} onChange={(v) => set({ mfSuitesPerFloor: v })} />
      )}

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
      {parkade > 0 && (
        <>
          <p className={styles.sectionNote}>
            Level 1 stands on the podium slab over P1. Podium: {PODIUM.rules[0].text} ({PODIUM.rules[0].ref})
          </p>
          <ul style={{ listStyle: 'none', margin: '2px 0 6px', padding: 0, fontSize: 12, lineHeight: 1.45 }}>
            {PARKADE.rules.map((r) => (
              <li key={r.ref}>Parkade: {r.text} <span style={{ opacity: 0.65 }}>({r.ref})</span></li>
            ))}
          </ul>
        </>
      )}
      <p className={styles.sectionNote}>
        {GROUP_C_6_STOREY_ASSEMBLIES[1].text}; {GROUP_C_6_STOREY_ASSEMBLIES[3].text.toLowerCase()} ({GROUP_C_6_STOREY_ASSEMBLIES[1].ref}, {GROUP_C_6_STOREY_ASSEMBLIES[3].ref})
      </p>

      {!described && (
        <>
          <button className={styles.specBtn} onClick={setUpFloors} disabled={!hasWalls}>
            Stack the walls up: {levelLabel(g, named)} to {levelLabel(top, named)}
          </button>
          {!hasWalls && <p className={styles.sectionNote}>Draw {levelLabel(g, named)}'s outside walls first; this stacks them up through every storey.</p>}
        </>
      )}
    </>
  )
}
