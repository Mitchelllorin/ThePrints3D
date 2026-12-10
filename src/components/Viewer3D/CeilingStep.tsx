/**
 * THE CEILING STEP — Build → Framing, beside the roof.
 *
 * Choose what it is framed with (or Auto, by span), the spacing and the board,
 * see what each ceiling will be and whether the member reaches, then put it on.
 * Put on again after a change and it replaces the one it put on before; a
 * ceiling pulled by hand is left alone. See services/ceilingPlan.
 */
import { useMemo } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { useConfigStore } from '../../store/useConfigStore'
import { CEILING_SPACINGS, FRAMED_CEILING_MEMBERS, type CeilingMemberSetting, type CeilingSpacing } from '../../data/ceilingMembers'
import { planCeilings, reportLine } from '../../services/ceilingPlan'
import base from './AmbientGuide.module.css'
import styles from './CeilingStep.module.css'

export default function CeilingStep() {
  const member = useConfigStore((s) => s.ceilingMember)
  const spacing = useConfigStore((s) => s.ceilingSpacingIn)
  const board = useConfigStore((s) => s.ceilingBoard)
  const setCfg = useConfigStore((s) => s.set)
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const floorsAreas = useAppStore((s) => s.floorsAreas)
  const roofAreas = useAppStore((s) => s.roofAreas)
  const putCeilingOn = useAppStore((s) => s.putCeilingOn)

  const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0]
  const hasCeiling = floorsAreas.some((a) => a.id.startsWith('ceiling-'))

  // What it WOULD put on with these settings, live, so the span check is read
  // before anything is built.
  const levelNaming = useAppStore((s) => s.levelNaming)
  const preview = useMemo(() => {
    if (!drawing) return []
    return planCeilings({
      floors: floorsAreas.filter((a) => !a.id.startsWith('ceiling-')),
      walls: drawings.flatMap((d) => d.parsedWalls),
      mmPerPx: drawing.scaleMmPerPx ?? 10,
      settings: { member, spacingIn: spacing },
      roofIsTruss: roofAreas.some((r) => /truss/i.test(r.elementType)),
      makeId: (i) => `preview-${i}`,
    }).reports
  }, [drawing, drawings, floorsAreas, roofAreas, member, spacing])

  if (!drawing || drawing.parsedWalls.length === 0) return null
  const chosen = FRAMED_CEILING_MEMBERS.find((m) => m.key === member)

  return (
    <div className={base.step}>
      <span className={base.stepLabel}>Ceiling</span>
      <label className={base.stepHint} htmlFor="ceiling-member">Framed with</label>
      <select
        id="ceiling-member"
        className={styles.select}
        value={member}
        onChange={(e) => setCfg({ ceilingMember: e.target.value as CeilingMemberSetting })}
      >
        <option value="auto">Auto: lightest that spans</option>
        {FRAMED_CEILING_MEMBERS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
      </select>
      {chosen?.note && <span className={base.stepHint}>{chosen.note}</span>}

      <span className={base.stepHint}>Spacing</span>
      <div className={styles.group} role="group" aria-label="Ceiling joist spacing">
        {CEILING_SPACINGS.map((s) => (
          <button
            key={s}
            className={s === spacing ? `${styles.choice} ${styles.choiceOn}` : styles.choice}
            aria-pressed={s === spacing}
            onClick={() => setCfg({ ceilingSpacingIn: s as CeilingSpacing })}
          >{s}"</button>
        ))}
      </div>

      <span className={base.stepHint}>Board</span>
      <div className={styles.group} role="group" aria-label="Ceiling board">
        {(['1/2', '5/8'] as const).map((b) => (
          <button
            key={b}
            className={b === board ? `${styles.choice} ${styles.choiceOn}` : styles.choice}
            aria-pressed={b === board}
            onClick={() => setCfg({ ceilingBoard: b })}
          >{b}"</button>
        ))}
      </div>
      {board === '1/2' && spacing === 24 && (
        <span className={base.stepHint}>At 24" on centre, 5/8" board is the usual choice for a ceiling.</span>
      )}

      {preview.map((r, i) => (
        <span key={i} className={r.ok ? styles.line : styles.warn}>{reportLine(r, levelNaming)}</span>
      ))}
      <span className={base.stepHint}>Spans are a guide. Check the span table for your species, grade and load.</span>
      <div className={styles.group}>
        <button className={styles.go} onClick={() => { putCeilingOn() }}>
          {hasCeiling ? 'Update ceiling' : 'Add ceiling'}
        </button>
      </div>
    </div>
  )
}
