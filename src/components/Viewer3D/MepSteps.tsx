/**
 * THE MEP BAR — the same three steps for every trade (services/mepWorkflow):
 *
 *   ① what it serves → ② where it comes from → ③ run it
 *
 * Mitchell, 27 Dec 2026: plumbing, electrical and mechanical have to be easier,
 * better, actually work, and be one standard system. These steps used to be a
 * card in the Build drawer that covered three quarters of a phone's screen, so
 * nothing "do it for me" did could be seen until the drawer was shut. They are
 * a bar along the bottom edge now, the same one-row bar drawing walls uses
 * (traceBar), and the model stays in view the whole time:
 *
 *   ●  ✓  2  3  Stack
 *   Plumbing. Needs the drain stack and water heater.
 *   Place for me   By hand   …                              ✓ Done
 *
 * The trade's colour, its three step numbers and the step's name on one line,
 * the trade and the step's one line of what it needs (or what the last tap
 * did) under it as plain text on the
 * model, and the bar of actions along the bottom edge. All of it kept to the
 * left and the bottom, so the middle of the screen stays on the model. At 360
 * wide the step's action, By hand and Done all show; the rest scrolls. "By hand" opens the Place column on the
 * trade's own tab, so a part is placed and turned the same way as everything
 * else in the app. Step 3 adds "Draw a run" and, once there are runs,
 * "Another route", which lays them out the other way across the building.
 */
import { useState } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { TRADE_SPECS, TRADE_LINES, stepStatus, runInputsKey, type Trade } from '../../services/mepWorkflow'
import { getCatalogItem } from '../../data/objectCatalog'
import { LAYER_COLORS } from '../../data/traceLayers'
import { openPlaceOn, type PlaceGroupId } from '../../data/placeGroups'
import styles from './AmbientGuide.module.css'

type Step = 0 | 1 | 2

/** The Place tab each step's parts are on. Plumbing's fixtures are in Bath. */
const PLACE_TAB: Record<Trade, [PlaceGroupId, PlaceGroupId]> = {
  plumbing: ['bath', 'plumbing'],
  electrical: ['electrical', 'electrical'],
  hvac: ['hvac', 'hvac'],
}

interface Props {
  trade: Trade
  level: number
  /** Start the by-hand tracer for this trade. */
  onDrawRun: () => void
  /** Electrical only: the panel board (circuits). */
  onPanelBoard?: () => void
  /** Open Build, to pick another trade. */
  onPickTrade: () => void
  /** Put the trade away. */
  onDone: () => void
}

export default function MepSteps({ trade, level, onDrawRun, onPanelBoard, onPickTrade, onDone }: Props) {
  const spec = TRADE_SPECS[trade]
  const objects = useAppStore((s) => s.placedObjects)
  const lines = useAppStore((s) => s[TRADE_LINES[trade]])
  const mepPlaceServes = useAppStore((s) => s.mepPlaceServes)
  const mepPlaceSource = useAppStore((s) => s.mepPlaceSource)
  const mepRun = useAppStore((s) => s.mepRun)
  const status = stepStatus(trade, objects, lines, level)
  // RUNS THAT NO LONGER FIT. A run stays where it was laid; when a wall or a
  // part has moved since "Run it for me", the bar says so instead of leaving
  // pipes running to where a wall used to be.
  const walls = useAppStore((s) => (s.drawings.find((d) => d.id === s.floorplanOverlay.drawingId) ?? s.drawings[0])?.parsedWalls)
  const laidFrom = useAppStore((s) => s.mepRunKeys[`${trade}:${level}`])
  const stale = status.runs > 0 && !!laidFrom && !!walls && laidFrom !== runInputsKey(trade, walls, objects, level)
  const done = [status.serves > 0, status.sourceMissing.length === 0, status.runs > 0 && !stale]
  // Open on the first step not yet done; the steps move freely after that.
  const [picked, setPicked] = useState<Step | null>(null)
  const firstOpen = (done.findIndex((d) => !d) === -1 ? 2 : done.findIndex((d) => !d)) as Step
  const step = picked ?? firstOpen
  const [note, setNote] = useState<string | null>(null)
  const [variant, setVariant] = useState(0)

  const go = (n: number, what: string, none: string) => {
    setNote(n > 0 ? `${what.replace('{n}', String(n))}. Tap one to move or delete it, or Undo.` : none)
    setPicked(null)
  }
  const missingNames = status.sourceMissing.map((t) => (getCatalogItem(t)?.label ?? t).toLowerCase()).join(' and ')

  const stepName = [spec.serves.label, spec.source.label, spec.run.label][step]
  const hint = step === 0
    ? (status.serves ? `${status.serves} placed. ${spec.serves.hint}.` : `${spec.serves.hint}.`)
    : step === 1
      ? (status.sourceMissing.length ? `Needs the ${missingNames}.` : 'In place. Drag it to move it.')
      : status.serves === 0
        ? `Place the ${spec.serves.label.toLowerCase()} first (step 1).`
        : status.sourceMissing.length
          ? `Place the ${missingNames} first (step 2).`
          : stale ? 'Walls or parts moved since the last run. Run it again.'
            : status.runs ? `${status.runs} lengths in. ${spec.run.hint}.` : `${spec.run.hint}.`

  const stepBtn = (i: Step, label: string) => (
    <button
      key={i}
      className={`${styles.traceBarBtn} ${styles.mepStep} ${step === i ? styles.angleOn : ''}`}
      onClick={() => { setPicked(i); setNote(null) }}
      aria-pressed={step === i}
      aria-label={`Step ${i + 1}, ${label}${done[i] ? ', done' : ''}`}
      title={label}
    >
      {done[i] ? '✓' : i + 1}
    </button>
  )

  const canRun = status.serves > 0 && status.sourceMissing.length === 0
  const run = (v: number) => {
    setVariant(v)
    go(mepRun(trade, level, v), v === variant || status.runs === 0 ? 'Ran {n} lengths' : 'Ran {n} lengths the other way', 'Nothing to run on this storey')
  }

  return (
    <>
      <div className={styles.mepHint}>
        <div className={styles.mepWhere}>
          <span className={styles.traceBarDot} style={{ background: LAYER_COLORS[trade] }} title={spec.label} />
          {stepBtn(0, spec.serves.label)}
          {stepBtn(1, spec.source.label)}
          {stepBtn(2, spec.run.label)}
          <span>{stepName}</span>
        </div>
        {/* One line under it: what the last tap did, or what this step needs. */}
        <span aria-live="polite"><b>{spec.label}.</b> {note ? <span className={styles.mepNote}>{note}</span> : hint}</span>
      </div>
      <div className={`${styles.traceBar} ${styles.mepBar}`} data-trace-bar role="group" aria-label={`${spec.label} steps`}>
        <div className={styles.traceBarScroll}>

          {step === 0 && trade !== 'plumbing' && (
            <button className={`${styles.traceBarBtn} ${styles.traceBarBuild}`} onClick={() => go(
              mepPlaceServes(trade, level),
              trade === 'electrical' ? 'Placed {n} receptacles' : 'Placed {n} registers',
              'Nothing placed. This storey needs walls first.',
            )}>Place for me</button>
          )}
          {step === 1 && status.sourceMissing.length > 0 && (
            <button className={`${styles.traceBarBtn} ${styles.traceBarBuild}`} onClick={() => go(
              mepPlaceSource(trade, level),
              'Placed {n}',
              'Nothing placed. This storey needs walls first.',
            )}>Place for me</button>
          )}
          {step < 2 && (
            <button className={`${styles.traceBarBtn} ${trade === 'plumbing' && step === 0 ? styles.traceBarBuild : ''}`}
              onClick={() => openPlaceOn(step === 0 ? PLACE_TAB[trade][0] : PLACE_TAB[trade][1])}
              title="Open Place on this trade's parts">
              {trade === 'plumbing' && step === 0 ? 'Add fixtures' : 'By hand'}
            </button>
          )}
          {step === 1 && trade === 'electrical' && onPanelBoard && (
            <button className={styles.traceBarBtn} onClick={onPanelBoard}>Circuits</button>
          )}
          {step === 2 && canRun && (
            <button className={`${styles.traceBarBtn} ${styles.traceBarBuild}`} onClick={() => run(variant)}>
              {status.runs > 0 ? 'Run it again' : 'Run it for me'}
            </button>
          )}
          {step === 2 && canRun && status.runs > 0 && (
            <button className={styles.traceBarBtn} onClick={() => run(variant + 1)} title="Lay the main line the other way across the building">
              Another route
            </button>
          )}
          {step === 2 && (
            <button className={styles.traceBarBtn} onClick={onDrawRun}>Draw a run</button>
          )}
          <button className={styles.traceBarBtn} onClick={onPickTrade} title="Pick another trade">Trades</button>
        </div>
        <button className={styles.traceBarBtn} onClick={onDone} title="Put this trade away">✓ Done</button>
      </div>
    </>
  )
}
