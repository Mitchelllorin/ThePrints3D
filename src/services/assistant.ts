/**
 * The assistant — a deterministic, on-device "coach" that watches the workspace
 * and surfaces ONE friendly next-step suggestion at a time. Pure + side-effect
 * free so it's trivially testable; the UI (AssistantBubble) feeds it a context
 * snapshot and dispatches the chosen action. This is the substrate a future
 * LLM/vision layer plugs into — for now it's rules, instant and free.
 *
 * Tone: omnipresent but never pushy — helpful, friendly, professional. One CTA
 * at a time, and it goes quiet the moment the user is actually working.
 */

export type AssistantTone = 'idle' | 'progress' | 'success'

/** Maps 1:1 to a real action the bubble can run on the user's behalf. */
export type AssistantActionKind =
  | 'calibrate'
  | 'useDetectedScale'
  | 'layFloor'
  | 'layRoof'
  | 'autoBuild'
  | 'build'
  | 'trace'

export interface Suggestion {
  /** Stable per logical step — drives "don't nag the same step" dismiss memory. */
  id: string
  message: string
  actionLabel?: string
  actionKind?: AssistantActionKind
  tone: AssistantTone
}

export interface AssistantContext {
  hasPlan: boolean
  status: 'pending' | 'processing' | 'ready' | 'error' | null
  calibrationCleared: boolean
  calibrationMode: boolean
  hasFloor: boolean
  hasRoof: boolean
  hasWalls: boolean
  userWallCount: number
  detectedScaleAvailable: boolean
  detectedWallCount: number
  built: boolean
  traceMode: boolean
  tracePaused: boolean
  activePanel: string | null
}

/** Panels that mean "the user is mid-action" — stay silent so we're not pushy. */
const BUSY_PANELS = new Set(['picker', 'object', 'wall', 'line', 'panelBoard'])

/**
 * The next thing worth saying — or null to stay quiet. First match wins, so the
 * order encodes the build sequence (calibrate → walls → floor → roof → build).
 */
export function nextSuggestion(ctx: AssistantContext): Suggestion | null {
  // No plan yet — the onboarding card already guides this; don't double up.
  if (!ctx.hasPlan) return null

  // Quiet while the user is actively working (tracing, calibrating, editing).
  if (ctx.traceMode && !ctx.tracePaused) return null
  if (ctx.calibrationMode) return null
  if (ctx.activePanel && BUSY_PANELS.has(ctx.activePanel)) return null

  if (ctx.status === 'pending' || ctx.status === 'processing') {
    return {
      id: 'processing',
      message: 'Reading your drawing… pulling out the walls and rooms.',
      tone: 'progress',
    }
  }

  if (ctx.status !== 'ready') return null

  if (!ctx.calibrationCleared) {
    if (ctx.detectedScaleAvailable) {
      return {
        id: 'useDetected',
        message: 'I picked up a scale from the drawing — want me to use it and skip ahead?',
        actionLabel: 'Use detected scale',
        actionKind: 'useDetectedScale',
        tone: 'idle',
      }
    }
    return {
      id: 'calibrate',
      message: "Let's lock in the scale first so every measurement is right — tap two points you know the distance between.",
      actionLabel: 'Set the scale',
      actionKind: 'calibrate',
      tone: 'idle',
    }
  }

  if (ctx.userWallCount > 0 && !ctx.hasFloor) {
    return {
      id: 'floor',
      message: 'Walls are traced. Next, choose a floor type and trace each floor area.',
      actionLabel: 'Choose floor',
      actionKind: 'layFloor',
      tone: 'idle',
    }
  }

  if (ctx.userWallCount > 0 && !ctx.hasRoof) {
    return {
      id: 'roof',
      message: 'Floor areas are set. Next, choose a roof type and trace the roof footprint.',
      actionLabel: 'Choose roof',
      actionKind: 'layRoof',
      tone: 'idle',
    }
  }

  // "Model's standing" is terminal only after the same inputs the tutorial
  // teaches: user-traced walls, floor areas, and a roof.
  if (ctx.built && ctx.userWallCount > 0 && ctx.hasFloor && ctx.hasRoof) {
    return {
      id: 'built',
      message: "Your model's standing. Tap a wall to tweak it, or add doors, windows and fixtures from Place.",
      tone: 'success',
    }
  }

  if (ctx.userWallCount > 0) {
    return {
      id: 'build',
      message: `Nice — ${ctx.userWallCount} wall${ctx.userWallCount === 1 ? '' : 's'} traced, with floor and roof areas chosen. Frame it up?`,
      actionLabel: 'Done',
      actionKind: 'build',
      tone: 'idle',
    }
  }
  return {
    id: 'trace',
    message: "First, trace the walls over the plan — or pick a type and I'll guide you.",
    actionLabel: 'Start tracing',
    actionKind: 'trace',
    tone: 'idle',
  }
}
