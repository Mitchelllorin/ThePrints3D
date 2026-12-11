/**
 * WHAT THE LENGTH IS TO, where you type it. Centre, Outside, Framing,
 * Finished: plain text buttons under the field, the one in use lit. A tap
 * changes it for every length on the plan, not just this one, and keeps the
 * field you are typing in (the press does not take the focus, so the keyboard
 * stays up and nothing you typed is put down early).
 */
import type { CSSProperties } from 'react'
import { useConfigStore } from '../../store/useConfigStore'
import { MEASURE_TO_OPTIONS } from '../../services/wallMeasure'

const ROW: CSSProperties = { display: 'flex', gap: 2, justifyContent: 'center', flexWrap: 'nowrap' }
const BTN: CSSProperties = {
  minHeight: 48, minWidth: 48, padding: '0 6px', background: 'none', border: 0,
  color: '#cbd5e1', textShadow: 'var(--ink-on-model)', font: 'inherit', fontSize: 12,
  cursor: 'pointer', whiteSpace: 'nowrap',
}
const ON: CSSProperties = { color: '#fff', fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 4 }

export default function MeasureToPicker() {
  const measureTo = useConfigStore((s) => s.measureTo)
  const set = useConfigStore((s) => s.set)
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()
  return (
    <div style={ROW} role="radiogroup" aria-label="Measure the length to">
      {MEASURE_TO_OPTIONS.map((m) => (
        <button key={m.value} type="button" role="radio" aria-checked={measureTo === m.value}
          title={m.label} aria-label={m.label}
          style={measureTo === m.value ? { ...BTN, ...ON } : BTN}
          onPointerDown={keepFocus} onMouseDown={keepFocus}
          onClick={() => set({ measureTo: m.value })}>
          {m.short}
        </button>
      ))}
    </div>
  )
}
