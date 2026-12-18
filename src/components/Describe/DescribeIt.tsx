/**
 * DESCRIBE IT — say or type the job, and the General takes it from there.
 *
 *   type / say → "Here's what I got" → Confirm → the General asks what is
 *   still missing, in build order → the model goes up, fully editable.
 *
 * Docked on the bottom edge as one strip of translucent glass, never over the
 * middle of the screen: the model is what the user is looking at. Every item in
 * the summary is a 48px row that opens the question that edits it. Nothing is
 * built until the user confirms, and nothing the description did not say is
 * filled in for them — the General asks.
 */
import { useEffect, useRef, useState } from 'react'
import { parseDescription, type DescribeSpec } from '../../services/describe/parseDescription'
import {
  answerQuestion, nextQuestion, questionFor, remainingCount, summarize, toBuild, type DescribeQuestion,
} from '../../services/describe/describePlan'
import { rememberAnswer, withLearnedSuggestion } from '../../services/describe/describeMemory'
import WallSizePicker from '../Framing/WallSizePicker'
import type { WallSizes } from '../../data/wallKinds'

/** The wall sizes step keeps its answer as JSON in the draft. */
function readSizes(draft: string): WallSizes | undefined {
  try { const v = JSON.parse(draft); return v && typeof v === 'object' ? v as WallSizes : undefined } catch { return undefined }
}
import { listen, voiceAvailable, type Listening } from '../../services/describe/voice'
import { useAppStore } from '../../store/useAppStore'
import { newJob } from '../../services/currentJob'
import styles from './DescribeIt.module.css'

type Phase = 'input' | 'summary' | 'ask' | 'edit' | 'done'

interface Props {
  onClose: () => void
  /** The shape is not a rectangle: open the drawing tools on the new sheet. */
  onDrawOutline: () => void
}

export default function DescribeIt({ onClose, onDrawOutline }: Props) {
  const [phase, setPhase] = useState<Phase>('input')
  const [text, setText] = useState('')
  const [spec, setSpec] = useState<DescribeSpec | null>(null)
  const [question, setQuestion] = useState<DescribeQuestion | null>(null)
  const [draft, setDraft] = useState('')
  const [voiceOk, setVoiceOk] = useState(false)
  const [listening, setListening] = useState<Listening | null>(null)
  const [message, setMessage] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    let live = true
    void voiceAvailable().then((ok) => { if (live) setVoiceOk(ok) })
    return () => { live = false }
  }, [])

  useEffect(() => () => { void listening?.stop() }, [listening])

  const read = (t = text) => {
    if (!t.trim()) return
    setSpec(parseDescription(t))
    setPhase('summary')
  }

  const mic = async () => {
    if (listening) { await listening.stop(); return }
    setMessage('')
    const h = await listen({
      onText: (t) => setText(t),
      onDone: (t) => {
        setListening(null)
        if (t.trim()) { setText(t); read(t) }
      },
      onError: (m) => { setListening(null); setMessage(m) },
    })
    setListening(h)
  }

  const ask = (asked: DescribeQuestion | null, mode: 'ask' | 'edit', s: DescribeSpec | null = spec) => {
    // Pre-fill what this user usually answers for this kind of building.
    const q = withLearnedSuggestion(asked, s?.buildingType)
    setQuestion(q)
    setDraft(q?.current ?? q?.suggested ?? '')
    setPhase(q ? mode : 'summary')
  }

  const build = async (s: DescribeSpec) => {
    const plan = toBuild(s)
    // A described building is a new job. Building it on top of whatever was
    // open wrote it into that saved job, and the last build's floors and doors
    // came along with it. The open one is saved first and stays in Jobs.
    await newJob()
    const { unplaced } = useAppStore.getState().buildFromDescription(plan)
    if (plan.drawOutline) { onDrawOutline(); onClose(); return }
    if (unplaced.length) {
      setMessage(`No room on the wall for: ${unplaced.join(', ')}. Add ${unplaced.length === 1 ? 'it' : 'them'} from Place.`)
      setPhase('done')
      return
    }
    onClose()
  }

  /** Confirm: the General asks what is missing, or builds if nothing is. */
  const carryOn = (s: DescribeSpec) => {
    const q = nextQuestion(s)
    if (q) ask(q, 'ask', s)
    else void build(s)
  }

  const answer = (value: string) => {
    if (!spec || !question) return
    // "Draw it last" no longer builds on the spot: that stranded the user on a
    // bare outline with every other answer thrown away. It settles the
    // footprint step and the General carries on; the outline is drawn at the
    // end and everything else goes on when it is framed.
    const next = answerQuestion(spec, question.id, value)
    // Kept against the kind of building, so the next one of these starts there.
    if (question.kind !== 'draw') rememberAnswer(next.buildingType ?? spec.buildingType, question.id, value)
    setSpec(next)
    if (phase === 'edit') { setPhase('summary'); setQuestion(null); return }
    carryOn(next)
  }

  // ── Input ──
  if (phase === 'input') {
    return (
      <section className={styles.dock} aria-label="Describe it">
        <label className={styles.prompt} htmlFor="describe-text">Describe the job</label>
        <div className={styles.inputRow}>
          <textarea
            id="describe-text"
            ref={inputRef}
            className={styles.text}
            rows={2}
            value={text}
            placeholder="24 x 30 garage, 9 ft walls, 2x6 at 16, 4/12 gable, overhead door front, man door left"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); read() } }}
          />
          {voiceOk && (
            <button
              className={listening ? `${styles.icon} ${styles.iconOn}` : styles.icon}
              onClick={() => void mic()}
              aria-label={listening ? 'Stop listening' : 'Say it'}
              title={listening ? 'Stop listening' : 'Say it'}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              </svg>
            </button>
          )}
        </div>
        {listening && <p className={styles.note}>Listening… tap the mic when you are done.</p>}
        {message && <p className={styles.note}>{message}</p>}
        <div className={styles.actions}>
          <button className={styles.textBtn} onClick={onClose}>Cancel</button>
          <button className={styles.textBtnStrong} onClick={() => read()} disabled={!text.trim()}>Read it</button>
        </div>
      </section>
    )
  }

  // ── Done, with something to say ──
  if (phase === 'done') {
    return (
      <section className={styles.dock} aria-label="Describe it">
        <p className={styles.note}>{message}</p>
        <div className={styles.actions}>
          <button className={styles.textBtnStrong} onClick={onClose}>OK</button>
        </div>
      </section>
    )
  }

  if (!spec) return null

  // ── A question from the General (or an edit from the summary) ──
  if ((phase === 'ask' || phase === 'edit') && question) {
    const left = remainingCount(spec)
    return (
      <section className={styles.dock} aria-label="Describe it">
        <p className={styles.prompt}>{question.prompt}</p>
        <p className={styles.because}>{question.because}</p>
        {question.kind === 'walls' && question.walls ? (
          <WallSizePicker
            kinds={question.walls.kinds}
            sizes={readSizes(draft)}
            material={question.walls.material}
            onChange={(next) => setDraft(JSON.stringify(next))}
          />
        ) : question.kind === 'text' ? (
          <div className={styles.inputRow}>
            <input
              className={styles.field}
              value={draft}
              autoFocus
              placeholder={question.suggested || 'e.g. 24 x 30'}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && draft.trim()) answer(draft) }}
            />
          </div>
        ) : (
          <div className={styles.options}>
            {question.options?.map((o) => (
              <button
                key={o.value}
                className={o.value === (question.current ?? question.suggested) ? `${styles.option} ${styles.optionOn}` : styles.option}
                onClick={() => answer(o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
        )}
        <div className={styles.actions}>
          <button className={styles.textBtn} onClick={() => { setPhase('summary'); setQuestion(null) }}>
            {phase === 'edit' ? 'Cancel' : 'Back to summary'}
          </button>
          {phase === 'ask' && <span className={styles.count}>{left} to go</span>}
          {(question.kind === 'text' || question.kind === 'walls') && (
            <button className={styles.textBtnStrong} disabled={!draft.trim()} onClick={() => answer(draft)}>
              {phase === 'edit' ? 'Done' : 'Next'}
            </button>
          )}
        </div>
      </section>
    )
  }

  // ── Here's what I got ──
  const items = summarize(spec)
  const missing = items.filter((i) => !i.filled).length
  return (
    <section className={styles.dock} aria-label="Describe it">
      <p className={styles.prompt}>Here's what I got</p>
      <p className={styles.because}>Tap any item to change it. Items with a ? get asked next.</p>
      <ul className={styles.items}>
        {items.map((i) => (
          <li key={i.key}>
            <button
              className={i.filled ? styles.item : `${styles.item} ${styles.itemMissing}`}
              onClick={() => ask(questionFor(spec, i.key), 'edit')}
              aria-label={i.filled ? `${i.text}. Change` : `${i.text}. Not given yet`}
            >
              {i.filled ? i.text : `${i.text} ?`}
            </button>
          </li>
        ))}
      </ul>
      {spec.unclear.length > 0 && (
        <div className={styles.unclear}>
          <p className={styles.because}>Didn't catch</p>
          <p className={styles.unclearList}>{spec.unclear.join(' · ')}</p>
        </div>
      )}
      <div className={styles.actions}>
        <button className={styles.textBtn} onClick={() => setPhase('input')}>Change text</button>
        <button className={styles.textBtnStrong} onClick={() => carryOn(spec)}>
          {missing ? `Confirm · ${missing} to ask` : spec.shape && spec.outlineByHand ? 'Confirm, then draw it' : 'Confirm and build'}
        </button>
      </div>
    </section>
  )
}

/**
 * What Describe it still has to say after a drawn outline was framed (a door
 * that did not fit, say). Same bottom strip as Describe it; one OK clears it.
 */
export function DescribeNote() {
  const note = useAppStore((s) => s.describeNote)
  const clear = useAppStore((s) => s.clearDescribeNote)
  if (!note) return null
  return (
    <section className={styles.dock} aria-label="Describe it">
      <p className={styles.note}>{note}</p>
      <div className={styles.actions}>
        <button className={styles.textBtnStrong} onClick={clear}>OK</button>
      </div>
    </section>
  )
}
