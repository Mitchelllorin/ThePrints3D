import { useState, useRef, useCallback, useEffect } from 'react'
import { useAppStore } from '../../store/useAppStore'
import {
  wizardGroups,
  getStepsInGroup,
  getGroupProgress,
  getOverallProgress,
} from '../../wizard/wizardGroups'
import {
  createInitialWizardState,
  getCurrentStep,
  isLastStepInGroup,
  isFirstStep,
  isLastGroup,
  goNext,
  goBack,
} from '../../wizard/wizardState'
import { flattenVisibleSubQuestions, isQuestionVisible, type SubQuestion, type WizardStep } from '../../services/wizardFlow'
import styles from './Wizard.module.css'

export default function Wizard() {
  const wizardOpen = useAppStore((s) => s.wizardOpen)
  const activeTool = useAppStore((s) => s.activeTool)
  const walls = useAppStore((s) => s.walls)
  const wizardAnswers = useAppStore((s) => s.wizardAnswers)
  const constructionDecisions = useAppStore((s) => s.constructionDecisions)
  const decisionBlockers = useAppStore((s) => s.decisionBlockers)
  const setWizardAnswer = useAppStore((s) => s.setWizardAnswer)
  const setWizardDecisionMode = useAppStore((s) => s.setWizardDecisionMode)
  const setWizardOpen = useAppStore((s) => s.setWizardOpen)
  const updateModelFromWizard = useAppStore((s) => s.updateModelFromWizard)

  const [nav, setNav] = useState(createInitialWizardState)
  const [detailMode, setDetailMode] = useState<'guided' | 'technical'>('guided')
  const traceModePrev = useRef(false)

  const currentStep = getCurrentStep(nav)
  const group = wizardGroups[nav.currentGroupIndex]
  const groupSteps = getStepsInGroup(group)
  const overallProgress = getOverallProgress(wizardAnswers)
  const isTraceMode = activeTool === 'draw-wall'

  useEffect(() => {
    if (isTraceMode && !traceModePrev.current) {
      const framingIndex = wizardGroups.findIndex((g) => g.id === 'framing')
      if (framingIndex >= 0) {
        setNav({ currentGroupIndex: framingIndex, currentStepIndexInGroup: 0 })
      }
      setDetailMode('guided')
    }
    traceModePrev.current = isTraceMode
  }, [isTraceMode])

  // Auto-apply defaults on first mount + build initial model
  const defaultsApplied = useRef(false)
  useEffect(() => {
    if (!defaultsApplied.current) {
      defaultsApplied.current = true
      updateModelFromWizard()
    }
  }, [updateModelFromWizard])

  // Instant model update after each answer change
  const prevLen = useRef(Object.keys(wizardAnswers).length)
  useEffect(() => {
    const curLen = Object.keys(wizardAnswers).length
    if (defaultsApplied.current && curLen !== prevLen.current) {
      prevLen.current = curLen
      updateModelFromWizard()
    }
  }, [wizardAnswers, updateModelFromWizard])

  // ─── Dragging ───
  const [position, setPosition] = useState(() => {
    const x = Math.max(20, window.innerWidth - 520)
    const y = 60
    return { x, y }
  })
  const dragRef = useRef<{ startX: number; startY: number; elX: number; elY: number; dragging: boolean }>({
    startX: 0, startY: 0, elX: 0, elY: 0, dragging: false,
  })
  const panelRef = useRef<HTMLDivElement>(null)

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const el = panelRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      elX: rect.left,
      elY: rect.top,
      dragging: true,
    }
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  }, [])

  const onMouseMove = useCallback((e: MouseEvent) => {
    const d = dragRef.current
    if (!d.dragging) return
    const dx = e.clientX - d.startX
    const dy = e.clientY - d.startY
    const panel = panelRef.current
    if (!panel) return
    const pw = panel.offsetWidth
    const ph = panel.offsetHeight
    const mw = window.innerWidth
    const mh = window.innerHeight
    const nx = Math.max(0, Math.min(d.elX + dx, mw - pw))
    const ny = Math.max(0, Math.min(d.elY + dy, mh - ph))
    setPosition({ x: nx, y: ny })
  }, [])

  const onMouseUp = useCallback(() => {
    dragRef.current.dragging = false
    document.removeEventListener('mousemove', onMouseMove)
    document.removeEventListener('mouseup', onMouseUp)
  }, [onMouseMove])

  useEffect(() => {
    return () => {
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }
  }, [onMouseMove])

  // ─── Handlers ───
  const handleAnswer = (qId: string, value: string | boolean) => {
    setWizardAnswer(qId, String(value))
  }

  const handleNext = () => {
    setNav(goNext(nav))
  }

  const handleBack = () => {
    setNav(goBack(nav))
  }

  const handleBuildNow = () => {
    if (decisionBlockers.length > 0) return
    updateModelFromWizard()
  }

  const handleDecisionForStep = (mode: 'inferred' | 'skipped' | 'deferred') => {
    if (!currentStep) return
    for (const sq of currentStep.subQuestions) {
      if (wizardAnswers[sq.id] === undefined || mode === 'inferred') {
        setWizardDecisionMode(sq.id, mode)
      }
    }
    updateModelFromWizard()
  }

  const handleJumpToStep = (stepIdx: number) => {
    setNav((prev) => ({ ...prev, currentStepIndexInGroup: stepIdx }))
  }

  const handleJumpToGroup = (groupIdx: number) => {
    setNav({ currentGroupIndex: groupIdx, currentStepIndexInGroup: 0 })
  }

  const getStepState = (step: WizardStep) => {
    const visible = flattenVisibleSubQuestions(step.subQuestions, wizardAnswers)
    const answered = visible.filter((sq) => wizardAnswers[sq.id] !== undefined).length
    return {
      total: visible.length,
      answered,
      done: answered === visible.length && visible.length > 0,
    }
  }

  const renderQuestionTree = (questions: SubQuestion[], depth = 0): JSX.Element[] => {
    const rendered: JSX.Element[] = []
    for (const sq of questions) {
      if (!isQuestionVisible(sq, wizardAnswers)) continue
      if (detailMode === 'guided' && depth > 0) continue
      rendered.push(
        <div key={sq.id} className={styles.questionCard} style={{ marginLeft: depth * 12 }}>
          <div className={styles.qHeader}>
            <label className={styles.qLabel}>{sq.label}</label>
            {sq.hint && <p className={styles.qHint}>{sq.hint}</p>}
          </div>
          <div className={styles.qControls}>
            {sq.type === 'boolean' && (
              <div className={styles.toggleGroup}>
                <button
                  className={`${styles.toggleBtn} ${wizardAnswers[sq.id] === 'true' ? styles.toggleOn : ''}`}
                  onClick={() => handleAnswer(sq.id, 'true')}
                >Yes</button>
                <button
                  className={`${styles.toggleBtn} ${wizardAnswers[sq.id] === 'false' ? styles.toggleOff : ''}`}
                  onClick={() => handleAnswer(sq.id, 'false')}
                >No</button>
              </div>
            )}
            {sq.type === 'select' && sq.options && (
              <div className={styles.optionsGroup}>
                {sq.options.map((opt) => {
                  const isActive = wizardAnswers[sq.id] === opt.value
                  return (
                    <button
                      key={opt.value}
                      className={`${styles.optionBtn} ${isActive ? styles.optionActive : ''}`}
                      onClick={() => handleAnswer(sq.id, opt.value)}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            )}
            {sq.type === 'number' && (
              <div className={styles.numberRow}>
                <input
                  className={styles.numberInput}
                  type="number"
                  min={0}
                  value={wizardAnswers[sq.id] !== undefined ? String(wizardAnswers[sq.id]) : ''}
                  placeholder={sq.defaultValue !== undefined ? String(sq.defaultValue) : ''}
                  onChange={(e) => handleAnswer(sq.id, e.target.value)}
                />
                <span className={styles.numberUnit}>inches</span>
              </div>
            )}
          </div>
        </div>
      )
      if (detailMode === 'guided' && depth === 0 && sq.followUps && sq.followUps.length > 0) {
        rendered.push(
          <div key={`${sq.id}-advanced-hint`} className={styles.advancedHint}>
            More technical options are available for this item in Technical mode.
          </div>
        )
      }
      if (sq.followUps && sq.followUps.length > 0) {
        rendered.push(...renderQuestionTree(sq.followUps, depth + 1))
      }
    }
    return rendered
  }

  const requiredMissing = constructionDecisions.filter((decision) =>
    decision.mode === 'required' && decision.status !== 'applied'
  )
  const deferred = constructionDecisions.filter((decision) => decision.status === 'deferred')
  const inferredCount = constructionDecisions.filter((decision) => decision.status === 'inferred').length
  const skippedCount = constructionDecisions.filter((decision) => decision.status === 'skipped').length
  const queue = [...requiredMissing, ...deferred.filter((decision) => decision.mode !== 'required')]
  const traceQueue = isTraceMode
    ? queue.filter((decision) => decision.stepId === 'wall-structure' || decision.stepId === 'openings' || decision.stepId === 'roof')
    : queue

  const jumpToDecision = (stepId: string) => {
    for (let groupIdx = 0; groupIdx < wizardGroups.length; groupIdx++) {
      const steps = getStepsInGroup(wizardGroups[groupIdx])
      const stepIdx = steps.findIndex((step) => step.id === stepId)
      if (stepIdx >= 0) {
        setNav({ currentGroupIndex: groupIdx, currentStepIndexInGroup: stepIdx })
        return
      }
    }
  }

  const applyDecisionToKey = (key: string, mode: 'inferred' | 'skipped' | 'deferred') => {
    setWizardDecisionMode(key, mode)
    updateModelFromWizard()
  }

  if (!wizardOpen) return null

  return (
    <div
      ref={panelRef}
      className={styles.overlay}
      style={{ left: position.x, top: position.y }}
    >
      {/* Title bar */}
      <div className={styles.titleBar} onMouseDown={onMouseDown}>
        <span className={styles.titleText}>{group.title}</span>
        <span className={styles.titleSub}>{isTraceMode ? 'Trace Assistant' : 'Build Assistant'}</span>
        <div className={styles.titleActions}>
          <button
            className={styles.buildNowBtn}
            onClick={handleBuildNow}
            title={decisionBlockers.length > 0 ? 'Resolve required blockers first' : 'Update 3D model now'}
            disabled={decisionBlockers.length > 0}
          >
            Update 3D
          </button>
          <button className={styles.closeBtn} onClick={() => setWizardOpen(false)} title="Close wizard">✕</button>
        </div>
      </div>

      {/* Group tabs */}
      <div className={styles.groupNav}>
        {wizardGroups.map((g, i) => {
          const isActive = i === nav.currentGroupIndex
          const progress = getGroupProgress(wizardAnswers, g)
          return (
            <button
              key={g.id}
              className={`${styles.groupNavItem} ${isActive ? styles.groupNavActive : ''} ${progress.done ? styles.groupNavDone : ''}`}
              onClick={() => handleJumpToGroup(i)}
              title={g.description}
            >
              <span className={styles.groupNavTitle}>{g.title}</span>
              {progress.done && <span className={styles.groupNavCheck}>✓</span>}
            </button>
          )
        })}
      </div>

      <div className={styles.modeRow}>
        <button
          className={`${styles.modeBtn} ${detailMode === 'guided' ? styles.modeBtnActive : ''}`}
          onClick={() => setDetailMode('guided')}
        >
          Guided
        </button>
        <button
          className={`${styles.modeBtn} ${detailMode === 'technical' ? styles.modeBtnActive : ''}`}
          onClick={() => setDetailMode('technical')}
        >
          Technical
        </button>
      </div>

      {/* Progress bar */}
      <div className={styles.progressRow}>
        <div className={styles.progressTrack}>
          <div className={styles.progressFill} style={{ width: `${overallProgress.pct}%` }} />
        </div>
        <span className={styles.progressLabel}>{overallProgress.pct}%</span>
      </div>

      {/* Step nav within current group */}
      <div className={styles.stepNav}>
        {groupSteps.map((step, i) => {
          const state = getStepState(step)
          const isActive = i === nav.currentStepIndexInGroup
          return (
            <button
              key={step.id}
              className={`${styles.stepNavItem} ${isActive ? styles.stepNavActive : ''} ${state.done ? styles.stepNavDone : ''}`}
              onClick={() => handleJumpToStep(i)}
              title={step.question}
            >
              <span className={styles.stepNavLabel}>Step {i + 1}</span>
              {state.done && <span className={styles.stepNavCheck}>✓</span>}
            </button>
          )
        })}
      </div>

      {/* Question area */}
      <div className={styles.body}>
        {decisionBlockers.length > 0 && (
          <div className={styles.blockerBanner}>
            <div className={styles.blockerTitle}>Build blockers detected ({decisionBlockers.length})</div>
            <div className={styles.blockerText}>Resolve required decisions before final build update.</div>
            <button
              className={styles.blockerBtn}
              onClick={() => jumpToDecision(decisionBlockers[0].stepId)}
            >
              Go to first blocker
            </button>
          </div>
        )}

        {isTraceMode && (
          <div className={styles.traceModeBanner}>
            {walls.length === 0
              ? 'Trace mode: start with your primary perimeter wall, then refine structure decisions as you go.'
              : 'Trace mode: framing and opening decisions stay visible while you draw for continuous workflow.'}
          </div>
        )}

        <div className={styles.queueWrap}>
          <div className={styles.queueHeader}>
            <span className={styles.queueTitle}>Decision Queue</span>
            <span className={styles.queueSubtitle}>{traceQueue.length} unresolved</span>
          </div>
          {detailMode === 'technical' && (
            <div className={styles.queueBadges}>
              <span className={`${styles.queueBadge} ${styles.queueRequired}`}>Required {requiredMissing.length}</span>
              <span className={`${styles.queueBadge} ${styles.queueDeferred}`}>Deferred {deferred.length}</span>
              <span className={`${styles.queueBadge} ${styles.queueInferred}`}>Inferred {inferredCount}</span>
              <span className={`${styles.queueBadge} ${styles.queueSkipped}`}>Skipped {skippedCount}</span>
            </div>
          )}
          {traceQueue.length > 0 && (
            <div className={styles.queueList}>
              {traceQueue.slice(0, detailMode === 'guided' ? 3 : 6).map((decision) => (
                <div key={decision.key} className={styles.queueRow}>
                  <div className={styles.queueMeta}>
                    <div className={styles.queueLabel}>{decision.label}</div>
                    <div className={styles.queueStep}>{decision.question}</div>
                  </div>
                  <div className={styles.queueActions}>
                    <button className={styles.queueBtn} onClick={() => jumpToDecision(decision.stepId)}>Answer</button>
                    <button className={styles.queueBtn} onClick={() => applyDecisionToKey(decision.key, 'inferred')}>Infer</button>
                    <button className={styles.queueBtn} onClick={() => applyDecisionToKey(decision.key, 'deferred')}>Defer</button>
                    {decision.mode !== 'required' && (
                      <button className={styles.queueBtn} onClick={() => applyDecisionToKey(decision.key, 'skipped')}>Skip</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={styles.qMeta}>
          Stage {nav.currentGroupIndex + 1}/{wizardGroups.length}
          <span className={styles.qStepLabel}>
            {' '}· Step {nav.currentStepIndexInGroup + 1}/{groupSteps.length}
          </span>
          <span className={styles.qLiveBadge}>{isTraceMode ? 'Tracing Sync' : 'Live 3D'}</span>
        </div>

        {currentStep && renderQuestionTree(currentStep.subQuestions)}
      </div>

      {/* Footer */}
      <div className={styles.footer}>
        <button className={styles.footBtn} onClick={handleBack} disabled={isFirstStep(nav)}>
          ← Back
        </button>
        <div className={styles.footerRight}>
          <button className={styles.footBtn} onClick={() => handleDecisionForStep('deferred')} title="Leave this step unresolved for later">
            Defer
          </button>
          <button className={styles.footBtn} onClick={() => handleDecisionForStep('skipped')} title="Skip unanswered questions in this step">
            Skip
          </button>
          <button className={styles.footBtn} onClick={() => handleDecisionForStep('inferred')} title="Let the system infer safe defaults for this step">
            Infer
          </button>
          {isLastGroup(nav) && isLastStepInGroup(nav) ? (
            <button className={styles.buildBtn} onClick={handleBuildNow} disabled={decisionBlockers.length > 0}>
              Update 3D Model
            </button>
          ) : (
            <button className={styles.nextBtn} onClick={handleNext}>
              Next →
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
