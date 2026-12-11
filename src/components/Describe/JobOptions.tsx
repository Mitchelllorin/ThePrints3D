/**
 * BUILDING OPTIONS — every answer the building was described with, in the
 * workspace, where you build: in Build and in Settings.
 *
 * A described building used to be fixed once it went up: to make a four-storey
 * building three, or put it over a parkade, you started again. Now the job keeps
 * its answers (useAppStore.jobSpec), and each is a row here. Tap one, pick or
 * type the new answer, and the building is laid out again with it — one undo
 * step, the view and the storey you were on kept.
 *
 * Laying it out again replaces what the description built. If anything in the
 * building has been changed by hand since, that would go too, so it asks first,
 * here in the panel, and Undo still brings it all back.
 */
import { useState } from 'react'
import { useAppStore, jobFingerprint } from '../../store/useAppStore'
import {
  answerQuestion, questionFor, summarize, type DescribeQuestion,
} from '../../services/describe/describePlan'
import type { DescribeSpec } from '../../services/describe/parseDescription'
import styles from './JobOptions.module.css'

const same = (a: DescribeSpec, b: DescribeSpec) => JSON.stringify(a) === JSON.stringify(b)

export default function JobOptions() {
  const spec = useAppStore((s) => s.jobSpec)
  const [open, setOpen] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [bad, setBad] = useState(false)
  /** A change waiting for a yes, because hand changes would go with it. */
  const [pending, setPending] = useState<{ next: DescribeSpec; key: string } | null>(null)
  /** What the last change did, said under its row. */
  const [said, setSaid] = useState<{ key: string; text: string } | null>(null)
  if (!spec) return null

  // A shape still to be drawn is not an answer that can be changed here.
  const items = summarize(spec).filter((i) => i.filled || i.key !== 'footprint')

  const lay = (next: DescribeSpec, key: string) => {
    const { unplaced } = useAppStore.getState().rebuildJob(next)
    const now = summarize(next).find((i) => i.key === key)?.text
    setSaid({
      key,
      text: unplaced.length
        ? `No room on the wall for: ${unplaced.join(', ')}. Add ${unplaced.length === 1 ? 'it' : 'them'} from Place.`
        : `Laid out again${now ? `: ${now}` : ''}. Undo goes back.`,
    })
  }

  const answer = (q: DescribeQuestion, value: string) => {
    const next = answerQuestion(spec, q.id, value)
    if (same(next, spec)) {
      // A typed answer that could not be read leaves the field open, marked.
      if (q.kind === 'text' && value.trim() && value.trim() !== (q.current ?? '')) { setBad(true); return }
      setOpen(null)
      return
    }
    setOpen(null); setDraft(''); setBad(false)
    const st = useAppStore.getState()
    const byHand = st.jobMark != null && jobFingerprint(st) !== st.jobMark
    if (byHand) { setPending({ next, key: q.id }); setSaid(null); return }
    setPending(null)
    lay(next, q.id)
  }

  const toggle = (key: string) => {
    setSaid(null)
    setPending(null)
    setBad(false)
    if (open === key) { setOpen(null); return }
    const q = questionFor(spec, key)
    setDraft(q?.current ?? '')
    setOpen(key)
  }

  return (
    <div className={styles.wrap} role="group" aria-label="Building options">
      <p className={styles.note}>What the building was described as. Tap one to change it: the building is laid out again, and Undo goes back.</p>
      <ul className={styles.list}>
        {items.map((i) => {
          const q = open === i.key ? questionFor(spec, i.key) : null
          return (
            <li key={i.key}>
              <button type="button" className={styles.row} aria-expanded={open === i.key}
                onClick={() => toggle(i.key)}>
                <span>{i.filled ? i.text : `${i.text}: not given`}</span>
                <span className={styles.chev} aria-hidden="true">{open === i.key ? '▴' : '▾'}</span>
              </button>
              {q && q.kind !== 'draw' && (
                <div className={styles.q}>
                  <p className={styles.prompt}>{q.prompt}</p>
                  <p className={styles.because}>{q.because}</p>
                  {q.kind === 'text' ? (
                    <form className={styles.inputRow} onSubmit={(e) => { e.preventDefault(); answer(q, draft) }}>
                      <input className={`${styles.field} ${bad ? styles.bad : ''}`} value={draft} autoFocus
                        enterKeyHint="done" placeholder={q.suggested || ''}
                        aria-label={q.prompt} aria-invalid={bad}
                        onChange={(e) => { setDraft(e.target.value); setBad(false) }}
                        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(null) }} />
                      <button type="submit" className={`${styles.act} ${styles.actStrong}`} disabled={!draft.trim()}>Set</button>
                    </form>
                  ) : (
                    <div className={styles.opts} role="radiogroup" aria-label={q.prompt}>
                      {q.options?.map((o) => {
                        const on = o.value === (q.current ?? q.suggested)
                        return (
                          <button key={o.value} type="button" role="radio" aria-checked={on}
                            className={on ? `${styles.opt} ${styles.on}` : styles.opt}
                            onClick={() => answer(q, o.value)}>
                            {o.label}
                          </button>
                        )
                      })}
                    </div>
                  )}
                  {bad && <p className={styles.warn}>Could not read that. Try it the way you would say it, e.g. 24 x 30 or 9 ft.</p>}
                </div>
              )}
              {/* Under the row that was changed, where the eye already is. */}
              {pending?.key === i.key && (
                <div className={styles.q} role="alert">
                  <p className={styles.warn}>
                    This lays the building out again ({summarize(pending.next).find((x) => x.key === pending.key)?.text ?? 'changed'}).
                    Changes you made to it by hand are replaced; Undo brings them back.
                  </p>
                  <div className={styles.actions}>
                    <button type="button" className={styles.act} onClick={() => setPending(null)}>Keep my changes</button>
                    <button type="button" className={`${styles.act} ${styles.actStrong}`}
                      onClick={() => { const p = pending; setPending(null); lay(p.next, p.key) }}>
                      Lay it out again
                    </button>
                  </div>
                </div>
              )}
              {said?.key === i.key && <p className={`${styles.q} ${styles.said}`} aria-live="polite">{said.text}</p>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
