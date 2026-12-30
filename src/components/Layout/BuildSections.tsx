/**
 * CEILINGS & BULKHEADS and BALCONIES, each a step of its own in Build.
 *
 * Mitchell, 30 Dec 2026: "I'm having trouble locating the balconies ... and
 * the bulkheads. There's no clear section for them." Both were only chips on
 * the trace bar, which shows only while drawing walls. Each now has a step
 * here that says what it does, starts it in one tap and lists what is set.
 * The work itself is still done on the plan (ceilingsWorkflow), the one way
 * it has always been done, so nothing is duplicated.
 */
import { useState } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { useConfigStore } from '../../store/useConfigStore'
import { formatMeasureMm } from '../../services/unitConverter'
import { parseSizeMm } from '../../services/drawnProject'
import { levelLabel } from '../../data/traceLayers'
import { isSteelJob } from '../../services/suspendedCeiling'
import { dropFramingOf, roomFramingNow } from '../../services/dropCeiling'
import { startCeilingsWorkflow, startBalconyWorkflow, hasWallsForCeilings } from './ceilingsWorkflow'
import base from '../Viewer3D/AmbientGuide.module.css'

const SUMMARY: React.CSSProperties = { cursor: 'pointer', minHeight: 48, display: 'flex', alignItems: 'center' }
const ROW: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minHeight: 48 }

export function CeilingsSection({ children }: { children?: React.ReactNode }) {
  const rooms = useAppStore((s) => s.roomCeilings)
  const drawings = useAppStore((s) => s.drawings)
  const overlay = useAppStore((s) => s.floorplanOverlay)
  const clearRoom = useAppStore((s) => s.clearRoom)
  const setRoomFraming = useAppStore((s) => s.setRoomFraming)
  const wallM = useConfigStore((s) => s.ceilingHeightM) ?? 2.44
  const unit = useConfigStore((s) => s.activeUnit)
  const fmt = useConfigStore((s) => s.lengthFormat)
  const framingMaterial = useConfigStore((s) => s.framingMaterial)
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState('')
  const [bad, setBad] = useState(false)
  const drawing = drawings.find((d) => d.id === overlay.drawingId) ?? drawings[0]
  if (!drawing || !hasWallsForCeilings()) return null
  const steelJob = framingMaterial === 'steel' || isSteelJob(drawing.parsedWalls)
  const set = rooms.filter((r) => r.heightM != null || (r.bulkheads?.length ?? 0) > 0)
  const len = (m: number) => formatMeasureMm(m * 1000, unit, fmt)

  return (
    <details className={base.step}>
      <summary className={base.stepLabel} style={SUMMARY}>Ceilings &amp; bulkheads</summary>
      <div style={ROW}>
        <span className={base.stepHint}>Walls framed to</span>
        {typing ? (
          <form style={{ display: 'flex', gap: 6 }} onSubmit={(e) => {
            e.preventDefault()
            const mm = parseSizeMm(draft)
            if (mm == null || mm < 1800 || mm > 6100) { setBad(true); return }
            useConfigStore.getState().set({ ceilingHeightM: mm / 1000 })
            setTyping(false); setDraft(''); setBad(false)
          }}>
            <input autoFocus inputMode="decimal" aria-label="Wall height" placeholder={len(wallM)} value={draft}
              onChange={(e) => { setDraft(e.target.value); setBad(false) }}
              style={{ width: 80, minHeight: 40, background: 'transparent', color: 'inherit', font: 'inherit', borderRadius: 6, padding: '2px 8px', border: `1px solid ${bad ? '#ef4444' : 'currentColor'}` }} />
            <button type="submit" className={base.action} style={{ minHeight: 48 }}>Set</button>
          </form>
        ) : (
          <button className={base.secondary} style={{ minHeight: 48 }} onClick={() => setTyping(true)}
            aria-label={`Walls framed to ${len(wallM)}. Tap to type a height`}>{len(wallM)}</button>
        )}
      </div>
      <span className={base.stepHint}>
        Drop a room's ceiling below that (8' or 9' in a 10' storey: a bathroom, a hall, under ducts),
        or hang a bulkhead along a wall. Steel hung on wire, or wood on a ledger.
      </span>
      <div style={ROW}>
        <button className={base.action} style={{ minHeight: 48 }} onClick={() => { startCeilingsWorkflow() }}>
          Drop a ceiling or add a bulkhead
        </button>
      </div>
      {set.map((r) => {
        const fr = dropFramingOf(r, steelJob)
        const now = roomFramingNow(r, steelJob)
        const n = r.bulkheads?.length ?? 0
        const parts = [
          r.heightM != null ? `Ceiling dropped to ${len(r.heightM)}` : '',
          n ? `${n} bulkhead${n > 1 ? 's' : ''}` : '',
        ].filter(Boolean).join(', ')
        return (
          <div key={r.id} style={ROW}>
            <span className={base.stepHint} style={{ flex: '1 1 140px' }}>{levelLabel(r.level ?? 0)}: {parts}</span>
            <button className={base.secondary} style={{ minHeight: 48 }}
              aria-label={`Framed in ${now}. Tap for ${now === 'steel' ? 'wood' : 'steel'}`}
              title={r.heightM != null ? (fr.ceiling === 'steel' ? 'Hung on wire: carrying channel and hat track' : '2x ledger and joists') : 'Bulkheads'}
              onClick={() => setRoomFraming(r.id, now === 'steel' ? 'wood' : 'steel')}>
              {now === 'steel' ? 'Steel' : 'Wood'}
            </button>
            <button className={base.secondary} style={{ minHeight: 48 }} onClick={() => clearRoom(r.id)}
              aria-label="Back to the wall height, no bulkheads">Remove</button>
          </div>
        )
      })}
      {children}
    </details>
  )
}

export function BalconiesSection() {
  const balconies = useAppStore((s) => s.balconies)
  const removeBalcony = useAppStore((s) => s.removeBalcony)
  // Subscribed so the step appears the moment the first wall is drawn.
  useAppStore((s) => s.drawings)
  const unit = useConfigStore((s) => s.activeUnit)
  const fmt = useConfigStore((s) => s.lengthFormat)
  if (!hasWallsForCeilings()) return null
  return (
    <details className={base.step}>
      <summary className={base.stepLabel} style={SUMMARY}>Balconies</summary>
      <span className={base.stepHint}>
        Tap an outside wall where the balcony starts, then where it ends. Tap it after to set how
        far out it comes, concrete or wood, glass or picket guard, and every floor above.
      </span>
      <div style={ROW}>
        <button className={base.action} style={{ minHeight: 48 }} onClick={() => { startBalconyWorkflow() }}>
          Add a balcony
        </button>
      </div>
      {balconies.map((b) => (
        <div key={b.id} style={ROW}>
          <span className={base.stepHint} style={{ flex: '1 1 140px' }}>
            {levelLabel(b.level)}: {b.kind === 'concrete' ? 'concrete' : 'wood'}, {formatMeasureMm(b.depthM * 1000, unit, fmt)} out, {b.guard} guard{b.stack ? ', every floor above' : ''}
          </span>
          <button className={base.secondary} style={{ minHeight: 48 }} onClick={() => removeBalcony(b.id)}>Remove</button>
        </div>
      ))}
    </details>
  )
}
