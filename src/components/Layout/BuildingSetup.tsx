/**
 * BUILDING OPTIONS FOR A BUILDING YOU DREW OR TRACED — storeys and parkade
 * levels that change the building as you set them, the same way a described
 * building's answers do (Describe/JobOptions).
 *
 * Storeys: Level 1 up. Set four and Levels 2 to 4 go on: Level 1's outside
 * walls and windows, then each storey above repeated whole, the stairs carrying
 * on up and the roof on top (useAppStore.setStoreys). Set two and the top
 * storeys come off. There used to be a "Stack the walls up" button for this,
 * and the storeys number only fed the code check; now the number IS the
 * building.
 *
 * Parkade levels: under Level 1, P1 down (useAppStore.setParkadeLevels): cast
 * walls under Level 1's outside walls and a slab each; every storey keeps its
 * name.
 *
 * On a multi-family job the BC Building Code size check runs as they change
 * (BCBC 2024 3.2.2.51: 6 storeys, 18 m, building area by storeys).
 *
 * A described building's storeys, parkade and suites are its own answers
 * (JobOptions lays it out again from them), so those steppers step aside there.
 */
import type { CSSProperties } from 'react'
import { useAppStore, storeysOf } from '../../store/useAppStore'
import { useConfigStore } from '../../store/useConfigStore'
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

function Stepper({ label, val, min, max, onChange, disabled }: {
  label: string; val: number; min: number; max: number; onChange: (v: number) => void; disabled?: boolean
}) {
  return (
    <div className={styles.settingRow}>
      <span className={styles.settingLabel}>{label}</span>
      <span style={{ display: 'inline-flex', alignItems: 'center', marginLeft: 'auto' }}>
        <button type="button" className={styles.stepBtn} disabled={disabled || val <= min}
          onClick={() => onChange(Math.max(min, val - 1))} aria-label={`${label} one less`}>−</button>
        {/* The number is the building: it reads as plainly as the label. */}
        <span style={VALUE} aria-live="polite">{val}</span>
        <button type="button" className={styles.stepBtn} disabled={disabled || val >= max}
          onClick={() => onChange(Math.min(max, val + 1))} aria-label={`${label} one more`}>+</button>
      </span>
    </div>
  )
}

const VALUE: CSSProperties = {
  minWidth: 28, textAlign: 'center', fontSize: 15, fontWeight: 700,
  color: 'var(--bp-text, #f1f5f9)', fontVariantNumeric: 'tabular-nums',
}

/** Yes / No as two text buttons, the one in use bold and underlined: no
 *  filled box (a checkbox came out as a big solid block in the Build panel). */
function YesNo({ label, val, onChange }: { label: string; val: boolean; onChange: (v: boolean) => void }) {
  const opt = (on: boolean): CSSProperties => ({
    minWidth: 48, minHeight: 48, padding: '0 8px', background: 'none', border: 0, font: 'inherit', fontSize: 13.5,
    cursor: 'pointer', color: on ? '#fff' : '#cbd5e1', fontWeight: on ? 700 : 400,
    textDecoration: on ? 'underline' : 'none', textUnderlineOffset: 4,
  })
  return (
    <div className={styles.settingRow} role="radiogroup" aria-label={label}>
      <span className={styles.settingLabel}>{label}</span>
      <span style={{ display: 'inline-flex', marginLeft: 'auto' }}>
        <button type="button" role="radio" aria-checked={val} style={opt(val)} onClick={() => onChange(true)}>Yes</button>
        <button type="button" role="radio" aria-checked={!val} style={opt(!val)} onClick={() => onChange(false)}>No</button>
      </span>
    </div>
  )
}

export default function BuildingSetup() {
  const cfg = useConfigStore()
  const set = useConfigStore((s) => s.set)
  const naming = useAppStore((s) => s.levelNaming)
  const setParkadeLevels = useAppStore((s) => s.setParkadeLevels)
  const setStoreys = useAppStore((s) => s.setStoreys)
  const parkade = naming.belowGrade
  // A described building: its storeys, parkade and suites are Building options,
  // which lay it out again. Here they would only change the numbers.
  const described = useAppStore((s) => !!s.jobSpec?.aptStoreys || s.jobSpec?.parkadeLevels !== undefined
    || !!s.jobSpec?.suitesPerFloor || !!s.jobSpec?.storeys)
  // Read off the walls, so the number is what the building has. The store hands
  // back a new object each time, so select the numbers, not the object.
  const top = useAppStore((s) => storeysOf(s)?.top ?? -1)
  const g = gradeLevel(naming)
  const have = top >= g
  const storeys = have ? top - g + 1 : 0
  const multi = cfg.buildType === 'residential-multi' || parkade > 0
  const named = { ...naming, style: multi ? 'levels' as const : naming.style }
  // Read so the check re-runs when the walls or the scale change.
  useAppStore((s) => s.drawings)
  const area = footprintM2()
  const storeyH = (cfg.ceilingHeightM ?? 2.44) + FLOOR_ASSEMBLY_H
  const counted = have ? storeys : cfg.mfStoreys
  // 3.2.2.51.(1)(c) measures from the floor of the first storey to the
  // uppermost floor level: a basement parkade is a separate building under
  // 3.2.1.2, so the count starts at Level 1.
  const heightM = (counted - 1) * storeyH
  const findings = checkGroupC6Storey({
    storeys: counted, heightM, buildingAreaM2: area ?? 0, sprinklered: cfg.mfSprinklered,
  }).filter((f) => area != null || !f.ref.endsWith('(d)'))

  return (
    <>
      {!described && (
        <>
          <Stepper
            label={have ? `Storeys (${levelLabel(g, named)}${storeys > 1 ? ` to ${levelLabel(g + storeys - 1, named)}` : ''})` : 'Storeys'}
            val={Math.max(1, storeys)} min={1} max={MAX_WOOD} disabled={!have}
            onChange={(v) => setStoreys(v)} />
          {!have && (
            <p className={styles.sectionNote}>
              Draw {levelLabel(g, named)}'s walls; then set the storeys and the ones above go on with them.
            </p>
          )}
          <Stepper label={parkade ? `Parkade levels (P1${parkade > 1 ? ` to P${parkade}` : ''})` : 'Parkade levels'} val={parkade} min={0} max={MAX_PARKADE}
            onChange={(v) => { setParkadeLevels(v); set({ mfPodium: v > 0 }) }} />
        </>
      )}

      {multi && (
        <>
          <YesNo label="Sprinklered throughout" val={cfg.mfSprinklered} onChange={(v) => set({ mfSprinklered: v })} />
          {!described && (
            <Stepper label="Suites per floor (for the count)" val={cfg.mfSuitesPerFloor} min={1} max={60} onChange={(v) => set({ mfSuitesPerFloor: v })} />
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
            {counted * cfg.mfSuitesPerFloor} suites. {SUITE_SEPARATION.text} ({SUITE_SEPARATION.ref})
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
        </>
      )}
    </>
  )
}
