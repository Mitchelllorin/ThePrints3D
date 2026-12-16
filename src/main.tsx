import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { openJob, startJobAutosave } from './services/currentJob'
import { extend } from '@react-three/fiber'
import * as THREE from 'three'
import './index.css'
import './styles/mobile.css'
import App from './App.tsx'
import AppErrorBoundary from './components/AppErrorBoundary'
import { useAppStore } from './store/useAppStore'
import { useFloorplanLocalStore } from './store/useFloorplanLocalStore'
import { useUISettingsStore } from './store/useUISettingsStore'
import { useConfigStore } from './store/useConfigStore'
import { startCorpusCapture } from './services/corpusWiring'
import { startSetHeights } from './services/setHeightsWiring'
import { planViewCamera } from './services/builtScene'
import { startTakeShareNote } from './services/resumeAfterShare'

// Dev-only: expose the stores so verification scripts can inject state (e.g. a
// roof area) and read it back without driving the full trace UI. Stripped in prod.
if (import.meta.env.DEV) {
  ;(window as unknown as Record<string, unknown>).__appStore = useAppStore
  ;(window as unknown as Record<string, unknown>).__floorplanLocalStore = useFloorplanLocalStore
  // The finishes live here — sheathing, cladding, board, X-ray timing. Half of
  // what is worth measuring only exists once finishes are on, so verifying it
  // meant hand-driving the Settings drawer first. Now it does not.
  ;(window as unknown as Record<string, unknown>).__uiSettingsStore = useUISettingsStore
  // Build settings — ceiling height, build type, overhang, framing. Exposed for
  // the same reason: the ceiling height drives every layer's storey maths, so a
  // change to it has to be measurable in the scene without hand-driving Settings.
  ;(window as unknown as Record<string, unknown>).__configStore = useConfigStore
  // A ruler for the detector. Run `__scorePrints()` in the console to put all
  // four real drawing sets through the whole pipeline and print the numbers —
  // so a change to detection can be measured instead of squinted at. Loaded
  // lazily so the corpus code never reaches a production bundle.
  // Stroke-width normalisation, exposed so it can be measured against the real
  // corpus rather than only against synthetic test images.
  ;(window as unknown as Record<string, unknown>).__measureStroke = async (img: unknown) => {
    const { measureStroke, normalizeStrokeScale } = await import('./services/spatialNormalize')
    return { measured: measureStroke(img as never), normalized: normalizeStrokeScale(img as never) }
  }
  // Threshold sweep in canonical (stroke-normalised) space. The point is to find
  // ONE pass that matches the hand-tuned three-pass ladder, so the ladder can be
  // deleted rather than extended.
  ;(window as unknown as Record<string, unknown>).__sweep = async (img: unknown, configs: unknown[], target?: number) => {
    const { normalizeStrokeScale } = await import('./services/spatialNormalize')
    const { normalizeForDetection } = await import('./services/rasterNormalize')
    const { detectWalls } = await import('./services/wallDetector')
    const { joinDetectedWalls } = await import('./services/joinDetectedWalls')
    const toned = normalizeForDetection(img as never)
    const base = toned.adjusted ? toned.image : (img as never)
    const norm = normalizeStrokeScale(base as never, target)
    const src = norm.image
    const image = new ImageData(
      new Uint8ClampedArray(src.data), src.width, src.height,
    )
    /**
     * Do these walls actually enclose rooms?
     *
     * Wall COUNT cannot answer that — it rewards noise, and a sweep scored on
     * it tuned straight into 164 walls on a five-room studio. Rasterising the
     * walls and counting the regions they enclose is two-sided: too few walls
     * and rooms merge into one, too many and the plan shatters into slivers.
     * truth.json states the real number, so this can be scored honestly.
     */
    const regionCount = (walls: { x1: number; y1: number; x2: number; y2: number; thickness: number }[]) => {
      const W = 420
      const k = W / image.width
      const H = Math.max(1, Math.round(image.height * k))
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H
      const g = cv.getContext('2d')!
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H)
      g.strokeStyle = '#000'; g.lineCap = 'round'
      for (const wl of walls) {
        g.lineWidth = Math.max(1.5, wl.thickness * k)
        g.beginPath(); g.moveTo(wl.x1 * k, wl.y1 * k); g.lineTo(wl.x2 * k, wl.y2 * k); g.stroke()
      }
      const d = g.getImageData(0, 0, W, H).data
      const open = new Uint8Array(W * H)
      for (let i = 0; i < W * H; i++) open[i] = d[i * 4] > 128 ? 1 : 0
      const seen = new Uint8Array(W * H)
      const minArea = Math.max(80, W * H * 0.004)
      const stack: number[] = []
      let rooms = 0
      for (let start = 0; start < W * H; start++) {
        if (!open[start] || seen[start]) continue
        let area = 0; let edge = false
        stack.length = 0; stack.push(start); seen[start] = 1
        while (stack.length) {
          const q = stack.pop()!; area++
          const x = q % W; const y = (q - x) / W
          if (x === 0 || y === 0 || x === W - 1 || y === H - 1) edge = true
          if (x > 0 && open[q - 1] && !seen[q - 1]) { seen[q - 1] = 1; stack.push(q - 1) }
          if (x < W - 1 && open[q + 1] && !seen[q + 1]) { seen[q + 1] = 1; stack.push(q + 1) }
          if (y > 0 && open[q - W] && !seen[q - W]) { seen[q - W] = 1; stack.push(q - W) }
          if (y < H - 1 && open[q + W] && !seen[q + W]) { seen[q + W] = 1; stack.push(q + W) }
        }
        // Edge-touching is the paper around the plan, not a room.
        if (area >= minArea && !edge) rooms++
      }
      return rooms
    }

    const rows = (configs as Record<string, number | boolean>[]).map((c) => {
      const r = detectWalls(image, c as never)
      const j = joinDetectedWalls(r.walls as never)
      return { cfg: c, walls: r.walls.length,
               regions: regionCount(r.walls as never),
               joinedRegions: regionCount(j.walls as never), joined: j.joined }
    })
    return { stroke: norm.measured.strokePx, adjusted: norm.adjusted,
             size: [image.width, image.height], inv: norm.inverseFactor, rows }
  }
  ;(window as unknown as Record<string, unknown>).__scorePrints = async (only?: string[]) => {
    const { scorePrints } = await import('./dev/scorePrints')
    return scorePrints(only)
  }
}

// Dev self-heal: the production build ships a PWA service worker that precaches
// the app shell. If a built/preview version was ever served on this origin, that
// service worker keeps serving the OLD cached app over the dev server — so live
// code edits (e.g. new Settings) never appear. In dev we proactively unregister
// any service worker and drop its caches so the dev server is always authoritative.
if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()))
  if ('caches' in window) caches.keys().then((keys) => keys.forEach((k) => caches.delete(k)))
}

// R3F v9 requires explicit registration of Three.js classes for JSX usage.
// This registers the entire THREE namespace so elements like <mesh>,
// <boxGeometry>, <meshStandardMaterial>, etc. are recognised by the reconciler.
extend(THREE as any) // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * KEEP EVERY PRINT AND EVERY CORRECTION.
 *
 * Started before render, so a drawing that is already on screen when the app
 * comes back — or one dropped in the first second — is captured too. It only
 * ever watches the store; it changes nothing, and every failure inside it is
 * swallowed, so it cannot delay or break the workspace. See `corpus`.
 */
startCorpusCapture()

/**
 * HEIGHTS FROM THE WHOLE SET. A drawing set's sections and notes say how tall
 * the walls are; when the user has not set a height, that one goes on. See
 * services/setHeights.
 */
startSetHeights()

/**
 * THE JOB LIST AND THE AUTOSAVE BEHIND IT. Reopens nothing: a cold start is a
 * clean sheet, and the job you were on last is in Jobs with everything still on
 * it. From here every change to what is open saves itself. See
 * services/currentJob.
 */
startJobAutosave()

/**
 * BACK TO THE DRAWING AFTER SHARING. If Android closed the app while a share
 * was out, reopen that job past the front door, in the view it was in. See
 * services/resumeAfterShare. App reads the same note to skip the front door.
 */
const shareNote = startTakeShareNote()
if (shareNote) {
  void openJob(shareNote.jobId, { flushFirst: false }).then((ok) => {
    if (!ok || !shareNote.planView) return
    // Plan view as the Plan button sets it: the mode, and the camera straight down.
    useFloorplanLocalStore.getState().setPlanView(true)
    const aspect = window.innerWidth / Math.max(1, window.innerHeight)
    useAppStore.getState().setCameraPreset(planViewCamera(useAppStore.getState().floorplanOverlay, aspect))
  })
}

// The boundary wraps everything, including the front door: a throw during render
// used to take the whole tree down to a blank page with nothing to tap. The
// autosave above lives outside React, so it keeps saving while this screen is up.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>,
)

// The one-time Pro unlock, reconciled with the Play Store once the app is up.
// Deliberately after render and deliberately unawaited: the store already opened
// with the cached answer, so this can only ever improve what we know, and a slow
// or missing network must never hold up the workspace. refreshEntitlement()
// returns null when it could not ask — on the web build, or offline — and null
// leaves the cached entitlement exactly where it was.
// Every later answer from Play (a purchase finishing, a restore) arrives through
// onBillingChange, so the gates follow it without waiting for a relaunch.
void (async () => {
  const { refreshEntitlement, onBillingChange } = await import('./services/billing')
  onBillingChange(({ live, owned }) => {
    const s = useAppStore.getState()
    s.setBillingLive(live)
    if (owned !== null) s.setPro(owned)
  })
  const isPro = await refreshEntitlement()
  if (isPro !== null) useAppStore.getState().setPro(isPro)
})()
